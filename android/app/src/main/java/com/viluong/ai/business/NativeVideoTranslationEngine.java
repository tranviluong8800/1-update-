package com.viluong.ai.business;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Locale;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Background subtitle-to-Vietnamese voice pipeline for the Media3 service.
 * It translates timed subtitle cues, then synthesizes separate speech audio so
 * original video audio and Vietnamese narration can be mixed independently.
 */
final class NativeVideoTranslationEngine {
    private static final String TAG = "VLVideoTranslate";
    private static final int MAX_CUE_CHARS = 420;
    private static final int ASR_CHUNK_BYTES = 32000 * 10;

    private final Context appContext;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService translator = Executors.newSingleThreadExecutor();
    private final ExecutorService asrExecutor = Executors.newSingleThreadExecutor();
    private final AtomicInteger pendingAsrChunks = new AtomicInteger(0);
    private final Object asrAudioLock = new Object();
    private final ByteArrayOutputStream asrAudioBuffer = new ByteArrayOutputStream(320000);
    private volatile boolean asrEnabled = false;
    private final ConcurrentLinkedQueue<String> pendingCues = new ConcurrentLinkedQueue<>();
    private final ConcurrentLinkedQueue<String> pendingSpeechTexts = new ConcurrentLinkedQueue<>();
    private final ConcurrentLinkedQueue<File> readySynthesizedFiles = new ConcurrentLinkedQueue<>();
    private final Map<String, File> pendingSynthesizedFiles = new ConcurrentHashMap<>();
    private final AtomicLong utteranceIds = new AtomicLong(0L);

    private TextToSpeech tts;
    private MediaPlayer voicePlayer;
    private boolean ttsReady = false;
    private volatile boolean enabled = false;
    private volatile boolean destroyed = false;
    private volatile float voiceVolume = 1f;
    private String lastCue = "";
    private boolean translating = false;
    private boolean synthesizing = false;

    NativeVideoTranslationEngine(Context context) {
        appContext = context.getApplicationContext();
        tts = new TextToSpeech(appContext, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int languageStatus = tts.setLanguage(new Locale("vi", "VN"));
                ttsReady = languageStatus != TextToSpeech.LANG_MISSING_DATA
                    && languageStatus != TextToSpeech.LANG_NOT_SUPPORTED;
                if (ttsReady) {
                    tts.setSpeechRate(1.0f);
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override public void onStart(String utteranceId) { }
                        @Override public void onDone(String utteranceId) {
                            main.post(() -> onSynthesisCompleted(utteranceId, true));
                        }
                        @Override public void onError(String utteranceId) {
                            main.post(() -> onSynthesisCompleted(utteranceId, false));
                        }
                    });
                    main.post(this::drainPendingSpeechTexts);
                }
            } else {
                Log.w(TAG, "Vietnamese TextToSpeech initialization failed: " + status);
            }
        });
    }

    void configure(boolean isEnabled, float volume) {
        enabled = isEnabled;
        setVoiceVolume(volume);
        if (!enabled) {
            pendingCues.clear();
            pendingSpeechTexts.clear();
            setAsrEnabled(false);
            stopVoice();
        }
    }

    void resetForNewVideo() {
        lastCue = "";
        pendingCues.clear();
        pendingSpeechTexts.clear();
        synchronized (asrAudioLock) { asrAudioBuffer.reset(); }
        setAsrEnabled(false);
        stopVoice();
    }

    void onSubtitleCue(String sourceText) {
        if (!enabled || destroyed || sourceText == null) return;
        String clean = sourceText.replace('\n', ' ').replaceAll("\\s+", " ").trim();
        if (clean.isEmpty() || clean.length() > MAX_CUE_CHARS || clean.equals(lastCue)) return;
        lastCue = clean;
        if (pendingCues.size() >= 12) pendingCues.poll();
        pendingCues.offer(clean);
        main.post(this::drainCueQueue);
    }

    void setAsrEnabled(boolean enabled) {
        asrEnabled = enabled;
        if (!enabled) {
            synchronized (asrAudioLock) { asrAudioBuffer.reset(); }
        }
    }

    void onAudioPcm16Mono(byte[] pcm16) {
        if (!enabled || !asrEnabled || destroyed || pcm16 == null || pcm16.length == 0) return;
        byte[] chunk = null;
        synchronized (asrAudioLock) {
            asrAudioBuffer.write(pcm16, 0, pcm16.length);
            if (asrAudioBuffer.size() >= ASR_CHUNK_BYTES) {
                chunk = asrAudioBuffer.toByteArray();
                asrAudioBuffer.reset();
            }
        }
        if (chunk != null) submitAsrChunk(chunk);
    }

    void flushAsrAudio() {
        if (!enabled || !asrEnabled || destroyed) return;
        byte[] chunk = null;
        synchronized (asrAudioLock) {
            if (asrAudioBuffer.size() >= 16000) {
                chunk = asrAudioBuffer.toByteArray();
                asrAudioBuffer.reset();
            }
        }
        if (chunk != null) submitAsrChunk(chunk);
    }

    private void submitAsrChunk(byte[] chunk) {
        if (chunk == null || chunk.length < 16000 || destroyed || !enabled || !asrEnabled) return;
        if (pendingAsrChunks.incrementAndGet() > 2) {
            pendingAsrChunks.decrementAndGet();
            return;
        }
        final byte[] audioChunk = chunk;
        asrExecutor.execute(() -> {
            try {
                String wavBase64 = Base64.encodeToString(buildWav(audioChunk), Base64.NO_WRAP);
                JSONObject request = new JSONObject()
                    .put("audioBase64", wavBase64)
                    .put("mimeType", "audio/wav")
                    .put("timeoutMs", 35000);
                JSONObject result = NativeAssistantEngine.transcribeConfiguredAudio(appContext, request);
                String transcript = result.optString("text", "").trim();
                if (result.optBoolean("ok") && !transcript.isEmpty() && enabled && asrEnabled && !destroyed) {
                    main.post(() -> onSubtitleCue(transcript));
                } else if (!result.optBoolean("ok")) {
                    Log.w(TAG, "ASR chunk skipped: " + result.optString("message", "No transcription result."));
                }
            } catch (Throwable error) {
                Log.w(TAG, "Video speech recognition failed.", error);
            } finally {
                pendingAsrChunks.decrementAndGet();
            }
        });
    }

    private static byte[] buildWav(byte[] pcm16Mono) {
        ByteBuffer header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
        header.put(new byte[] {'R','I','F','F'});
        header.putInt(36 + pcm16Mono.length);
        header.put(new byte[] {'W','A','V','E','f','m','t',' '});
        header.putInt(16);
        header.putShort((short) 1);
        header.putShort((short) 1);
        header.putInt(16000);
        header.putInt(32000);
        header.putShort((short) 2);
        header.putShort((short) 16);
        header.put(new byte[] {'d','a','t','a'});
        header.putInt(pcm16Mono.length);
        byte[] wav = new byte[44 + pcm16Mono.length];
        System.arraycopy(header.array(), 0, wav, 0, 44);
        System.arraycopy(pcm16Mono, 0, wav, 44, pcm16Mono.length);
        return wav;
    }

    private void drainCueQueue() {
        if (destroyed || !enabled || translating) return;
        String source = pendingCues.poll();
        if (source == null) return;
        translating = true;
        translator.execute(() -> {
            String translated = translateToVietnamese(source);
            main.post(() -> {
                translating = false;
                if (enabled && !destroyed && translated != null && !translated.trim().isEmpty()) {
                    synthesizeVietnamese(translated.trim());
                }
                drainCueQueue();
            });
        });
    }

    private String translateToVietnamese(String source) {
        try {
            JSONObject config = NativeApiKeyVault.readConfig(appContext);
            JSONArray slots = config.optJSONArray("slots");
            if (slots != null) {
                for (int i = 0; i < slots.length(); i++) {
                    JSONObject slot = slots.optJSONObject(i);
                    if (slot == null || !slot.optBoolean("enabled", true)
                            || "disabled".equalsIgnoreCase(slot.optString("status"))) continue;
                    String slotId = slot.optString("id", "").trim();
                    if (slotId.isEmpty()) continue;
                    JSONObject request = new JSONObject()
                        .put("slotId", slotId)
                        .put("systemPrompt", "Bạn là bộ dịch phụ đề phim. Dịch chính xác câu thoại sang tiếng Việt tự nhiên, giữ nguyên tên riêng và sắc thái. Chỉ trả về câu dịch, không giải thích, không thêm dấu ngoặc kép.")
                        .put("userPrompt", source)
                        .put("temperature", 0.1)
                        .put("timeoutMs", 12000);
                    JSONObject result = NativeAssistantEngine.completeConfiguredSlot(appContext, request);
                    if (result.optBoolean("ok")) {
                        String text = result.optString("text", "").trim();
                        if (!text.isEmpty()) return text;
                    }
                }
            }
        } catch (Throwable error) {
            Log.w(TAG, "Configured AI translation unavailable; trying public translation fallback.", error);
        }
        try {
            return ViLuongBridgePlugin.translateWebTextToVietnamese(source);
        } catch (Throwable error) {
            Log.w(TAG, "Subtitle translation failed.", error);
            return "";
        }
    }

    private void drainPendingSpeechTexts() {
        if (!ttsReady || !enabled || destroyed) return;
        String text;
        while ((text = pendingSpeechTexts.poll()) != null) {
            synthesizeVietnamese(text);
        }
    }

    private void synthesizeVietnamese(String text) {
        if (destroyed || !enabled) return;
        if (!ttsReady || tts == null) {
            if (pendingSpeechTexts.size() < 20) pendingSpeechTexts.offer(text);
            return;
        }
        long sequence = utteranceIds.incrementAndGet();
        String utteranceId = "vl-video-vi-" + sequence;
        File output = new File(appContext.getCacheDir(), utteranceId + ".wav");
        try {
            if (output.exists()) output.delete();
            pendingSynthesizedFiles.put(utteranceId, output);
            int result = tts.synthesizeToFile(text, new Bundle(), output, utteranceId);
            if (result != TextToSpeech.SUCCESS) {
                pendingSynthesizedFiles.remove(utteranceId);
                try { output.delete(); } catch (Throwable ignored) { }
                Log.w(TAG, "Could not synthesize Vietnamese subtitle cue.");
            }
        } catch (Throwable error) {
            pendingSynthesizedFiles.remove(utteranceId);
            try { output.delete(); } catch (Throwable ignored) { }
            Log.w(TAG, "Vietnamese TTS synthesis request failed.", error);
        }
    }

    private void onSynthesisCompleted(String utteranceId, boolean success) {
        File output = pendingSynthesizedFiles.remove(utteranceId);
        if (output == null) return;
        if (!success || destroyed || !enabled || !output.isFile() || output.length() <= 44L) {
            try { output.delete(); } catch (Throwable ignored) { }
            return;
        }
        readySynthesizedFiles.offer(output);
        playNextSynthesizedFile();
    }

    private void playNextSynthesizedFile() {
        if (destroyed || !enabled) {
            cleanupSynthesizedFiles();
            cleanupPendingSyntheses();
            if (tts != null) { try { tts.stop(); } catch (Throwable ignored) { } }
            synthesizing = false;
            return;
        }
        // Do not start a second speech track while the current one is preparing or playing.
        if (voicePlayer != null) return;
        File file = readySynthesizedFiles.poll();
        if (file == null) {
            synthesizing = false;
            return;
        }
        try {
            MediaPlayer player = new MediaPlayer();
            voicePlayer = player;
            synthesizing = true;
            player.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build());
            player.setDataSource(file.getAbsolutePath());
            player.setVolume(voiceVolume, voiceVolume);
            player.setOnCompletionListener(mp -> {
                releaseVoicePlayer();
                try { file.delete(); } catch (Throwable ignored) { }
                playNextSynthesizedFile();
            });
            player.setOnErrorListener((mp, what, extra) -> {
                releaseVoicePlayer();
                try { file.delete(); } catch (Throwable ignored) { }
                playNextSynthesizedFile();
                return true;
            });
            player.setOnPreparedListener(mp -> {
                try { mp.start(); }
                catch (Throwable error) {
                    Log.w(TAG, "Could not start translated speech audio.", error);
                    releaseVoicePlayer();
                    try { file.delete(); } catch (Throwable ignored) { }
                    playNextSynthesizedFile();
                }
            });
            player.prepareAsync();
        } catch (Throwable error) {
            Log.w(TAG, "Could not play translated subtitle audio.", error);
            releaseVoicePlayer();
            try { file.delete(); } catch (Throwable ignored) { }
            playNextSynthesizedFile();
        }
    }

    void setVoiceVolume(float volume) {
        voiceVolume = clamp(volume);
        main.post(() -> {
            if (voicePlayer != null) {
                try { voicePlayer.setVolume(voiceVolume, voiceVolume); }
                catch (Throwable ignored) { }
            }
        });
    }

    void stopVoice() {
        main.post(() -> {
            if (tts != null) {
                try { tts.stop(); } catch (Throwable ignored) { }
            }
            releaseVoicePlayer();
            cleanupSynthesizedFiles();
            cleanupPendingSyntheses();
            synthesizing = false;
        });
    }

    private void releaseVoicePlayer() {
        MediaPlayer current = voicePlayer;
        voicePlayer = null;
        if (current != null) {
            try { current.setOnCompletionListener(null); } catch (Throwable ignored) { }
            try { current.setOnErrorListener(null); } catch (Throwable ignored) { }
            try { current.release(); } catch (Throwable ignored) { }
        }
    }

    private void cleanupSynthesizedFiles() {
        File file;
        while ((file = readySynthesizedFiles.poll()) != null) {
            try { file.delete(); } catch (Throwable ignored) { }
        }
    }

    private void cleanupPendingSyntheses() {
        for (File file : pendingSynthesizedFiles.values()) {
            try { file.delete(); } catch (Throwable ignored) { }
        }
        pendingSynthesizedFiles.clear();
    }

    void release() {
        destroyed = true;
        enabled = false;
        pendingCues.clear();
        pendingSpeechTexts.clear();
        translator.shutdownNow();
        asrExecutor.shutdownNow();
        synchronized (asrAudioLock) { asrAudioBuffer.reset(); }
        main.post(() -> {
            releaseVoicePlayer();
            cleanupSynthesizedFiles();
            cleanupPendingSyntheses();
            if (tts != null) {
                try { tts.stop(); } catch (Throwable ignored) { }
                try { tts.shutdown(); } catch (Throwable ignored) { }
                tts = null;
            }
        });
    }

    private static float clamp(float value) {
        return Math.max(0f, Math.min(1f, value));
    }
}
