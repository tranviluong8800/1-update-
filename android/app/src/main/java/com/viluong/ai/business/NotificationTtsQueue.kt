package com.viluong.ai.business

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Log
import java.util.concurrent.ConcurrentLinkedDeque
import java.util.Locale
import java.util.UUID

/**
 * Owns notification speech independently from AudioCoordinator / Assistant Work.
 *
 * All queue, TTS and AudioFocus operations are serialized on the main thread.
 * The queue never calls order detection, Assistant Work, History prompts or
 * any React bridge callback.
 */
object NotificationTtsQueue {

    private const val TAG = "NotificationTtsQueue"
    private const val MAX_QUEUE_SIZE = 40
    private const val FOCUS_RETRY_MS = 1200L

    private val mainHandler = Handler(Looper.getMainLooper())
    private val pending = ConcurrentLinkedDeque<String>()

    // Match AudioCoordinator exactly: notification speech uses the same
    // Android media stream as assistant speech and ordinary media playback.
    // USAGE_ASSISTANCE_ACCESSIBILITY can be routed to a separate accessibility
    // gain path on some OEM builds, making notification speech unexpectedly quiet.
    private val audioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    private var appContext: Context? = null
    private var engine: TextToSpeech? = null
    private var initializing = false
    private var initialized = false
    private var defaultEngineFallbackAttempted = false

    private var audioManager: AudioManager? = null
    private var focusRequest: AudioFocusRequest? = null
    private var hasAudioFocus = false

    private var currentText: String? = null
    private var currentUtteranceId: String? = null
    @Volatile private var speaking = false
    @Volatile private var lastFinishedAtMs = 0L

    private val focusChangeListener = AudioManager.OnAudioFocusChangeListener { change ->
        mainHandler.post { handleAudioFocusChange(change) }
    }

    @JvmStatic
    fun enqueue(context: Context, text: String) {
        enqueue(context, text, false)
    }

    @JvmStatic
    fun enqueue(context: Context, text: String, interruptReplayBatch: Boolean) {
        val clean = text.trim()
        if (clean.isEmpty()) return

        mainHandler.post {
            val app = context.applicationContext
            if (!isReaderReady(app)) {
                Log.d(TAG, "Drop notification speech: reader permission/service/toggle is not ready")
                return@post
            }

            appContext = app

            if (interruptReplayBatch) {
                // Stop only the legacy notification replay channel, never Assistant TTS.
                AudioCoordinator.getExistingInstance()?.stopNotificationTtsOnly()
            }

            while (pending.size >= MAX_QUEUE_SIZE) {
                pending.pollFirst()
            }
            pending.addLast(clean)

            ensureEngine()
        }
    }

    @JvmStatic
    fun stop(context: Context?) {
        mainHandler.post {
            pending.clear()
            currentText = null
            currentUtteranceId = null
            speaking = false

            try {
                engine?.stop()
            } catch (error: Throwable) {
                Log.w(TAG, "TTS stop failed", error)
            }

            abandonAudioFocus()
            Log.i(TAG, "Notification queue stopped and cleared")
        }
    }

    @JvmStatic
    fun shutdown() {
        mainHandler.post {
            pending.clear()
            currentText = null
            currentUtteranceId = null
            speaking = false

            try {
                engine?.stop()
                engine?.shutdown()
            } catch (error: Throwable) {
                Log.w(TAG, "TTS shutdown failed", error)
            }

            engine = null
            initialized = false
            initializing = false
            defaultEngineFallbackAttempted = false
            abandonAudioFocus()
            appContext = null

            Log.i(TAG, "Dedicated notification TTS engine shut down")
        }
    }

    @JvmStatic
    fun getQueueSize(): Int = pending.size

    @JvmStatic
    fun isSpeaking(): Boolean = speaking

    @JvmStatic
    fun isInitialized(): Boolean = initialized

    @JvmStatic
    fun isInitializing(): Boolean = initializing

    /** True while notification TTS is audible or its final audio tail may still reach the mic. */
    @JvmStatic
    fun isSpeakingOrEchoCooldown(): Boolean =
        speaking || (lastFinishedAtMs > 0L && System.currentTimeMillis() - lastFinishedAtMs < 1400L)

    private fun isReaderReady(context: Context): Boolean {
        if (!NotificationReaderService.isNotificationAccessGranted(context)) return false
        if (!NotificationReaderService.isListenerConnected()) return false
        if (!NotificationReaderService.isReaderEnabled(context)) return false

        val prefs = context.getSharedPreferences(
            NotificationReaderService.PREFS_NAME,
            Context.MODE_PRIVATE
        )

        return prefs.getBoolean(NotificationReaderService.KEY_TTS_ENABLED, true)
            && !prefs.getString(NotificationReaderService.KEY_READ_MODE, "selected")
                .equals("off", ignoreCase = true)
    }

    private fun ensureEngine() {
        if (initialized || initializing) {
            drainQueue()
            return
        }

        val context = appContext ?: return
        val prefs = context.getSharedPreferences(
            NotificationReaderService.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        val preferredEngine = prefs.getString(
            NotificationReaderService.KEY_TTS_ENGINE,
            ""
        )?.trim().orEmpty().takeIf {
            it.isNotEmpty() && !defaultEngineFallbackAttempted
        }

        initializing = true

        val listener = TextToSpeech.OnInitListener { status ->
            mainHandler.post {
                initializing = false
                val readyEngine = engine

                if (status != TextToSpeech.SUCCESS || readyEngine == null) {
                    try {
                        readyEngine?.shutdown()
                    } catch (_: Throwable) {
                    }
                    engine = null

                    if (preferredEngine != null && !defaultEngineFallbackAttempted) {
                        defaultEngineFallbackAttempted = true
                        Log.w(TAG, "Preferred TTS engine failed; retrying system default")
                        ensureEngine()
                    } else {
                        Log.e(TAG, "No usable Android TTS engine; clearing pending speech")
                        pending.clear()
                        abandonAudioFocus()
                    }
                    return@post
                }

                configureEngine(readyEngine)
                initialized = true
                Log.i(TAG, "Dedicated notification TTS engine ready")
                drainQueue()
            }
        }

        try {
            engine = if (preferredEngine != null) {
                TextToSpeech(context, listener, preferredEngine)
            } else {
                TextToSpeech(context, listener)
            }
        } catch (error: Throwable) {
            initializing = false
            engine = null
            if (preferredEngine != null && !defaultEngineFallbackAttempted) {
                defaultEngineFallbackAttempted = true
                Log.w(TAG, "Preferred TTS engine construction failed; retrying default", error)
                ensureEngine()
            } else {
                Log.e(TAG, "Cannot construct Android TTS engine", error)
                pending.clear()
                abandonAudioFocus()
            }
        }
    }

    private fun configureEngine(target: TextToSpeech) {
        try {
            target.setAudioAttributes(audioAttributes)
        } catch (error: Throwable) {
            Log.w(TAG, "Could not set notification TTS audio attributes", error)
        }

        val context = appContext ?: return
        val prefs = context.getSharedPreferences(
            NotificationReaderService.PREFS_NAME,
            Context.MODE_PRIVATE
        )

        try {
            val languageResult = target.setLanguage(Locale.forLanguageTag("vi-VN"))
            if (languageResult == TextToSpeech.LANG_MISSING_DATA
                || languageResult == TextToSpeech.LANG_NOT_SUPPORTED
            ) {
                target.setLanguage(Locale("vi"))
            }
        } catch (error: Throwable) {
            Log.w(TAG, "Vietnamese TTS language selection failed", error)
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            try {
                val requestedVoice = prefs.getString(
                    NotificationReaderService.KEY_TTS_NATIVE_VOICE,
                    ""
                )?.trim().orEmpty()

                val availableVoices = target.voices.orEmpty()
                val selectedVoice = availableVoices.firstOrNull {
                    requestedVoice.isNotEmpty() && it.name == requestedVoice
                } ?: availableVoices.firstOrNull {
                    it.locale.language.equals("vi", ignoreCase = true)
                        && !it.isNetworkConnectionRequired
                } ?: availableVoices.firstOrNull {
                    it.locale.language.equals("vi", ignoreCase = true)
                }

                if (selectedVoice != null) target.voice = selectedVoice
            } catch (error: Throwable) {
                Log.w(TAG, "Vietnamese TTS voice selection failed", error)
            }
        }

        try {
            val shareRate = prefs.getBoolean(
                NotificationReaderService.KEY_TTS_SHARE_RATE_NOTIF,
                true
            )
            val savedRate = prefs.getFloat(
                NotificationReaderService.KEY_TTS_SPEECH_RATE,
                1.0f
            )
            val rate = if (shareRate) savedRate.coerceIn(0.6f, 1.6f) else 1.0f

            val savedPitch = prefs.getFloat(
                NotificationReaderService.KEY_TTS_CUSTOM_PITCH,
                0.0f
            )
            val pitch = if (savedPitch > 0.1f) {
                savedPitch.coerceIn(0.6f, 1.6f)
            } else {
                1.0f
            }

            target.setSpeechRate(rate)
            target.setPitch(pitch)
        } catch (error: Throwable) {
            Log.w(TAG, "Notification TTS rate/pitch configuration failed", error)
        }

        target.setOnUtteranceProgressListener(
            object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) {
                    Log.d(TAG, "TTS_START id=$utteranceId")
                }

                override fun onDone(utteranceId: String?) {
                    mainHandler.post { finishUtterance(utteranceId) }
                }

                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) {
                    mainHandler.post { finishUtterance(utteranceId) }
                }

                override fun onError(utteranceId: String?, errorCode: Int) {
                    Log.w(TAG, "TTS_ERROR code=$errorCode id=$utteranceId")
                    mainHandler.post { finishUtterance(utteranceId) }
                }

                override fun onStop(utteranceId: String?, interrupted: Boolean) {
                    mainHandler.post { finishUtterance(utteranceId) }
                }
            }
        )
    }

    private fun drainQueue() {
        if (!initialized || speaking) return

        // Share the speech-output turn with Assistant Work. This queue remains
        // independent, but waits while Assistant TTS or command recognition is
        // active instead of overlapping speech or contaminating the microphone.
        val coordinator = AudioCoordinator.getExistingInstance()
        if (coordinator != null
            && (coordinator.isAssistantSpeechActive() || coordinator.isCommandMicBusy())
        ) {
            mainHandler.removeCallbacks(focusRetryRunnable)
            mainHandler.postDelayed(focusRetryRunnable, FOCUS_RETRY_MS)
            return
        }

        if (pending.isEmpty()) {
            abandonAudioFocus()
            return
        }

        val context = appContext ?: return
        if (!isReaderReady(context)) {
            pending.clear()
            abandonAudioFocus()
            return
        }

        if (!requestAudioFocus()) {
            mainHandler.removeCallbacks(focusRetryRunnable)
            mainHandler.postDelayed(focusRetryRunnable, FOCUS_RETRY_MS)
            return
        }

        val text = pending.pollFirst() ?: return
        val target = engine
        if (target == null) {
            pending.addFirst(text)
            initialized = false
            ensureEngine()
            return
        }

        val utteranceId = UUID.randomUUID().toString()
        currentText = text
        currentUtteranceId = utteranceId
        speaking = true

        val volumePercent = context.getSharedPreferences(
            NotificationReaderService.PREFS_NAME,
            Context.MODE_PRIVATE
        ).getInt(NotificationReaderService.KEY_TTS_VOLUME, 90).coerceIn(0, 100)

        val params = Bundle().apply {
            putFloat(
                TextToSpeech.Engine.KEY_PARAM_VOLUME,
                volumePercent / 100f
            )
            putInt(
                TextToSpeech.Engine.KEY_PARAM_STREAM,
                AudioManager.STREAM_MUSIC
            )
        }

        val result = try {
            target.speak(
                text,
                TextToSpeech.QUEUE_FLUSH,
                params,
                utteranceId
            )
        } catch (error: Throwable) {
            Log.e(TAG, "TTS speak failed", error)
            TextToSpeech.ERROR
        }

        if (result == TextToSpeech.ERROR) {
            currentText = null
            currentUtteranceId = null
            speaking = false
            abandonAudioFocus()
            if (pending.isNotEmpty()) {
                mainHandler.postDelayed(focusRetryRunnable, FOCUS_RETRY_MS)
            }
        }
    }

    private val focusRetryRunnable = Runnable {
        val context = appContext
        if (context != null && pending.isNotEmpty() && isReaderReady(context)) {
            ensureEngine()
            drainQueue()
        } else {
            pending.clear()
            abandonAudioFocus()
        }
    }

    private fun finishUtterance(utteranceId: String?) {
        if (utteranceId == null || utteranceId != currentUtteranceId) return

        currentText = null
        currentUtteranceId = null
        speaking = false
        lastFinishedAtMs = System.currentTimeMillis()

        if (pending.isEmpty()) {
            abandonAudioFocus()
        } else {
            drainQueue()
        }
    }

    private fun handleAudioFocusChange(change: Int) {
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> {
                hasAudioFocus = true
                drainQueue()
            }

            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                pauseCurrentAndRequeue()
                // Keep the focus request; Android will send AUDIOFOCUS_GAIN on resume.
                hasAudioFocus = false
            }

            AudioManager.AUDIOFOCUS_LOSS -> {
                pauseCurrentAndRequeue()
                abandonAudioFocus()
                if (pending.isNotEmpty()) {
                    mainHandler.postDelayed(focusRetryRunnable, FOCUS_RETRY_MS)
                }
            }

            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                // Let Android duck the notification speech according to the focus request.
            }
        }
    }

    private fun pauseCurrentAndRequeue() {
        val interruptedText = currentText
        if (interruptedText != null) pending.addFirst(interruptedText)

        currentText = null
        currentUtteranceId = null
        speaking = false

        try {
            engine?.stop()
        } catch (error: Throwable) {
            Log.w(TAG, "TTS pause after AudioFocus loss failed", error)
        }
    }

    private fun requestAudioFocus(): Boolean {
        if (hasAudioFocus) return true

        val context = appContext ?: return false
        val manager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            ?: return false
        audioManager = manager

        val result = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val request = AudioFocusRequest.Builder(
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
                )
                    .setAudioAttributes(audioAttributes)
                    .setOnAudioFocusChangeListener(focusChangeListener, mainHandler)
                    .setAcceptsDelayedFocusGain(false)
                    .setWillPauseWhenDucked(false)
                    .build()

                focusRequest = request
                manager.requestAudioFocus(request)
            } else {
                @Suppress("DEPRECATION")
                manager.requestAudioFocus(
                    focusChangeListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
                )
            }
        } catch (error: Throwable) {
            Log.w(TAG, "AudioFocus request failed", error)
            AudioManager.AUDIOFOCUS_REQUEST_FAILED
        }

        hasAudioFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        return hasAudioFocus
    }

    private fun abandonAudioFocus() {
        val manager = audioManager
        try {
            if (manager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    focusRequest?.let { manager.abandonAudioFocusRequest(it) }
                } else {
                    @Suppress("DEPRECATION")
                    manager.abandonAudioFocus(focusChangeListener)
                }
            }
        } catch (error: Throwable) {
            Log.w(TAG, "AudioFocus abandon failed", error)
        } finally {
            hasAudioFocus = false
            focusRequest = null
        }
    }
}
