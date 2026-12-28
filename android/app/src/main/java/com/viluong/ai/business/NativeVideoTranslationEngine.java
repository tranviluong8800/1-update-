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

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.Locale;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Background subtitle-to-Vietnamese voice pipeline for the Media3 service.
 * It translates timed subtitle cues, then synthesizes separate speech audio so
 * original video audio and Vietnamese narration can be mixed independently.
 */
final class NativeVideoTranslationEngine {
    private static final String TAG = "VLVideoTranslate";
    private static final int MAX_CUE_CHARS = 420;

    private final Context appContext;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService translator = Executors.newSingleThreadExecutor();
    private final ConcurrentLinkedQueue<String> pendingCues = new ConcurrentLinkedQueue<>();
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
                }
            } else {
                Log.w(TAG, "Vietnamese TextToSpeech initialization failed: " + status);
            }
        });
    }

    void configure(boolean isEnabled, float volume) {
        enabled = isEnabled;
        voiceVolume = clamp(volume);
        if (!enabled) {
            pendingCues.clear();
            stopVoice();
        }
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

    private void synthesizeVietnamese(String text) {
        if (!ttsReady || tts == null || destroyed || !enabled) return;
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
            releaseVoicePlayer();
            cleanupSynthesizedFiles();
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
        translator.shutdownNow();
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
