package com.viluong.ai.business;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.AudioFocusRequest;
import android.content.SharedPreferences;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.IOException;

/** Independent audio-only player. It never depends on the Capacitor WebView lifecycle. */
public final class NativeMusicPlaybackService extends Service {
    private static final String TAG = "VLNativeMusic";
    private static final String CHANNEL = "viluong_native_music";
    private static final int NOTIFICATION_ID = 7302;
    private static final String A_START = "vl.music.START";
    private static final String A_CONTROL = "vl.music.CONTROL";
    private static final String A_PLAY = "vl.music.PLAY";
    private static final String A_PAUSE = "vl.music.PAUSE";
    private static final String A_NEXT = "vl.music.NEXT";
    private static final String A_PREV = "vl.music.PREV";
    private static final String A_STOP = "vl.music.STOP";
    private JSONArray queue = new JSONArray();
    private int index = 0;
    private MediaPlayer player;
    private MediaSession session;
    private boolean prepared = false;
    private boolean wantsPlay = true;
    private float volume = 1f;
    private String error = "";
    private static final String STATE_PREFS = "vl_native_music_state";
    private static final String KEY_QUEUE = "queue_json";
    private static final String KEY_INDEX = "track_index";
    private static final String KEY_POSITION = "position_ms";
    private static final String KEY_VOLUME = "volume";
    private static final String KEY_WANTS_PLAY = "wants_play";
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private boolean hasAudioFocus = false;
    private boolean resumeOnFocusGain = false;
    private long resumePositionMs = 0L;
    private final Handler progressHandler = new Handler(Looper.getMainLooper());
    private long lastPersistAtMs = 0L;
    private final Runnable progressTicker = new Runnable() {
        @Override public void run() {
            if (prepared && player != null) {
                try {
                    if (session != null) {
                        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE |
                            PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_STOP;
                        if (index + 1 < queue.length()) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
                        if (index > 0) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
                        session.setPlaybackState(new PlaybackState.Builder().setActions(actions)
                            .setState(player.isPlaying() ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                                player.getCurrentPosition(), player.isPlaying() ? 1f : 0f).build());
                    }
                    ViLuongBridgePlugin.emitNativeMusicState(snapshot());
                    long now = android.os.SystemClock.elapsedRealtime();
                    if (now - lastPersistAtMs >= 5000L) { saveState(); lastPersistAtMs = now; }
                } catch (Throwable e) { Log.w(TAG, "Background progress update failed", e); }
            }
            progressHandler.postDelayed(this, 1000L);
        }
    };
    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = change -> {
        if (change == AudioManager.AUDIOFOCUS_GAIN) {
            hasAudioFocus = true;
            if (player != null) player.setVolume(volume, volume);
            if (resumeOnFocusGain && wantsPlay && prepared && player != null) {
                resumeOnFocusGain = false;
                try { player.start(); } catch (IllegalStateException ignored) {}
            }
            publish();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            if (player != null) player.setVolume(volume * 0.2f, volume * 0.2f);
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            resumeOnFocusGain = wantsPlay;
            if (player != null && player.isPlaying()) {
                try { player.pause(); } catch (IllegalStateException ignored) {}
            }
            publish();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS) {
            hasAudioFocus = false;
            resumeOnFocusGain = false;
            wantsPlay = false;
            if (player != null && player.isPlaying()) {
                try { player.pause(); } catch (IllegalStateException ignored) {}
            }
            saveState();
            publish();
        }
    };

    @Override public void onCreate() {
        super.onCreate();
        createChannel();
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        session = new MediaSession(this, "ViluongNativeMusic");
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { handle(A_PLAY, 0); }
            @Override public void onPause() { handle(A_PAUSE, 0); }
            @Override public void onSkipToNext() { handle(A_NEXT, 0); }
            @Override public void onSkipToPrevious() { handle(A_PREV, 0); }
            @Override public void onStop() { handle(A_STOP, 0); }
            @Override public void onSeekTo(long pos) { if (prepared && player != null) { player.seekTo((int)pos); publish(); } }
        });
        session.setActive(true);
        progressHandler.postDelayed(progressTicker, 1000L);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            restoreState();
            if (queue.length() > 0) {
                startForeground(NOTIFICATION_ID, buildNotification());
                prepareCurrent();
            } else stopSelf();
            return START_STICKY;
        }
        String action = intent.getAction();
        if (A_START.equals(action)) {
            try {
                queue = new JSONArray(intent.getStringExtra("tracksJson"));
                index = Math.max(0, Math.min(queue.length() - 1, intent.getIntExtra("startIndex", 0)));
                volume = Math.max(0f, Math.min(1f, intent.getFloatExtra("volume", 1f)));
                wantsPlay = true; error = ""; resumePositionMs = 0L;
                saveState();
                startForeground(NOTIFICATION_ID, buildNotification());
                prepareCurrent();
            } catch (Throwable e) { error = "Danh sách nhạc không hợp lệ: " + e.getMessage(); publish(); stopSelf(); }
        } else {
            if (queue.length() == 0) {
                restoreState();
                if (queue.length() > 0 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForeground(NOTIFICATION_ID, buildNotification());
                }
            }
            String ctl = intent.getStringExtra("control");
            if (A_PLAY.equals(action)) ctl = "play";
            else if (A_PAUSE.equals(action)) ctl = "pause";
            else if (A_NEXT.equals(action)) ctl = "next";
            else if (A_PREV.equals(action)) ctl = "previous";
            else if (A_STOP.equals(action)) ctl = "stop";
            handleControl(ctl, intent.getLongExtra("positionMs", 0L), intent.getFloatExtra("volume", volume));
        }
        return START_STICKY;
    }

    private void prepareCurrent() {
        releasePlayer();
        if (index < 0 || index >= queue.length()) { error = "Không có bài nhạc."; publish(); return; }
        JSONObject item = queue.optJSONObject(index);
        String url = item != null ? item.optString("audioPreviewUrl", "") : "";
        if (url.isEmpty()) { error = "Nguồn này không có luồng âm thanh trực tiếp."; publish(); return; }
        wantsPlay = true; prepared = false; error = "";
        publish();
        try {
            player = new MediaPlayer();
            player.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
            player.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
            player.setVolume(volume, volume);
            player.setOnPreparedListener(mp -> {
                prepared = true;
                if (resumePositionMs > 0L) {
                    try { mp.seekTo((int) Math.min(resumePositionMs, Math.max(0, mp.getDuration() - 1000))); }
                    catch (IllegalStateException ignored) {}
                    resumePositionMs = 0L;
                }
                if (wantsPlay && requestAudioFocus()) {
                    try { mp.start(); } catch (IllegalStateException startError) {
                        error = "Không thể bắt đầu phát sau khi nhận Audio Focus: " + startError.getMessage();
                        wantsPlay = false;
                    }
                }
                publish();
            });
            player.setOnCompletionListener(mp -> { if (index + 1 < queue.length()) { index++; prepareCurrent(); } else { wantsPlay = false; publish(); } });
            player.setOnErrorListener((mp, what, extra) -> { error = "Lỗi giải mã/phát luồng âm thanh (" + what + "/" + extra + ")"; wantsPlay = false; publish(); return true; });
            player.setDataSource(url);
            player.prepareAsync();
        } catch (IOException | RuntimeException e) { error = "Không mở được luồng âm thanh: " + e.getMessage(); releasePlayer(); publish(); }
    }

    private void handle(String action, long pos) { handleControl(action, pos, volume); }
    private void handleControl(String action, long pos, float vol) {
        if ("play".equals(action)) {
            wantsPlay = true;
            if (prepared && player != null) {
                if (requestAudioFocus()) {
                    try { player.start(); } catch (IllegalStateException e) { error = "Không thể tiếp tục phát: " + e.getMessage(); }
                } else error = "Âm thanh đang được ứng dụng khác ưu tiên.";
            } else if (player == null) prepareCurrent();
        }
        else if ("pause".equals(action)) {
            wantsPlay = false; resumeOnFocusGain = false;
            if (prepared && player != null && player.isPlaying()) player.pause();
            abandonAudioFocus();
        }
        else if ("next".equals(action)) { if (index + 1 < queue.length()) { index++; prepareCurrent(); } }
        else if ("previous".equals(action)) { if (index > 0) { index--; prepareCurrent(); } else if (prepared && player != null) player.seekTo(0); }
        else if ("seek".equals(action)) { if (prepared && player != null) player.seekTo((int)Math.max(0L, pos)); }
        else if ("volume".equals(action)) { volume = Math.max(0f, Math.min(1f, vol)); if (player != null) player.setVolume(volume, volume); }
        else if ("stop".equals(action)) {
            wantsPlay = false; resumeOnFocusGain = false; releasePlayer();
            clearSavedState();
            abandonAudioFocus();
            if (session != null) session.setActive(false);
            stopForeground(true); stopSelf(); return;
        }
        saveState();
        publish();
    }

    private boolean requestAudioFocus() {
        if (audioManager == null) audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        if (audioManager == null) return false;
        try {
            int result;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (audioFocusRequest == null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build();
                    audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setWillPauseWhenDucked(false)
                        .setOnAudioFocusChangeListener(focusChangeListener)
                        .build();
                }
                result = audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                result = audioManager.requestAudioFocus(
                    focusChangeListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN
                );
            }
            hasAudioFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            return hasAudioFocus;
        } catch (Throwable e) {
            Log.w(TAG, "Audio focus request failed", e);
            return false;
        }
    }

    private void abandonAudioFocus() {
        try {
            if (audioManager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null)
                    audioManager.abandonAudioFocusRequest(audioFocusRequest);
                else audioManager.abandonAudioFocus(focusChangeListener);
            }
        } catch (Throwable ignored) {}
        hasAudioFocus = false;
    }

    private SharedPreferences statePrefs() {
        return getSharedPreferences(STATE_PREFS, MODE_PRIVATE);
    }

    private void saveState() {
        try {
            long position = prepared && player != null ? Math.max(0, player.getCurrentPosition()) : resumePositionMs;
            statePrefs().edit()
                .putString(KEY_QUEUE, queue.toString())
                .putInt(KEY_INDEX, index)
                .putLong(KEY_POSITION, position)
                .putFloat(KEY_VOLUME, volume)
                .putBoolean(KEY_WANTS_PLAY, wantsPlay)
                .apply();
        } catch (Throwable e) { Log.w(TAG, "Could not persist playback state", e); }
    }

    private void restoreState() {
        try {
            SharedPreferences prefs = statePrefs();
            queue = new JSONArray(prefs.getString(KEY_QUEUE, "[]"));
            index = Math.max(0, Math.min(Math.max(0, queue.length() - 1), prefs.getInt(KEY_INDEX, 0)));
            resumePositionMs = Math.max(0L, prefs.getLong(KEY_POSITION, 0L));
            volume = Math.max(0f, Math.min(1f, prefs.getFloat(KEY_VOLUME, 1f)));
            wantsPlay = prefs.getBoolean(KEY_WANTS_PLAY, false);
        } catch (Throwable e) {
            queue = new JSONArray(); index = 0; wantsPlay = false;
            error = "Không khôi phục được phiên phát nhạc: " + e.getMessage();
            Log.e(TAG, error, e);
        }
    }

    private void clearSavedState() {
        try { statePrefs().edit().clear().apply(); } catch (Throwable ignored) {}
    }

    private void releasePlayer() {
        prepared = false;
        if (player != null) { try { player.reset(); player.release(); } catch (Throwable ignored) {} player = null; }
    }

    private JSONObject snapshot() {
        JSONObject item = queue.optJSONObject(index);
        JSONObject out = new JSONObject();
        try {
            out.put("active", item != null);
            out.put("trackId", item != null ? item.optString("id", "") : "");
            out.put("title", item != null ? item.optString("title", "") : "");
            out.put("artist", item != null ? item.optString("artist", "") : "");
            out.put("audioPreviewUrl", item != null ? item.optString("audioPreviewUrl", "") : "");
            out.put("playing", prepared && player != null && player.isPlaying());
            out.put("loading", item != null && !prepared && error.isEmpty());
            out.put("positionMs", prepared && player != null ? player.getCurrentPosition() : 0);
            out.put("durationMs", prepared && player != null ? player.getDuration() : 0);
            out.put("index", index); out.put("queueJson", queue.toString()); out.put("error", error);
            out.put("hasAudioFocus", hasAudioFocus);
        } catch (Throwable ignored) {}
        return out;
    }

    private void publish() {
        JSONObject snap = snapshot();
        try {
            JSONObject item = queue.optJSONObject(index);
            if (session != null) {
                MediaMetadata.Builder meta = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, item != null ? item.optString("title", "Nhạc") : "Nhạc")
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, item != null ? item.optString("artist", "VĨ LƯƠNG BUSINESS") : "VĨ LƯƠNG BUSINESS");
                if (prepared && player != null) meta.putLong(MediaMetadata.METADATA_KEY_DURATION, player.getDuration());
                session.setMetadata(meta.build());
                long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_STOP;
                if (index + 1 < queue.length()) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
                if (index > 0) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
                session.setPlaybackState(new PlaybackState.Builder().setActions(actions)
                    .setState(!prepared ? PlaybackState.STATE_BUFFERING : (player != null && player.isPlaying() ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED),
                        prepared && player != null ? player.getCurrentPosition() : 0, 1f).build());
                session.setActive(item != null);
            }
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null && item != null) nm.notify(NOTIFICATION_ID, buildNotification());
        } catch (Throwable e) { Log.w(TAG, "Media session update failed", e); }
        saveState();
        ViLuongBridgePlugin.emitNativeMusicState(snap);
    }

    private Notification buildNotification() {
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent content = launch != null ? PendingIntent.getActivity(this, 7303, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE) : null;
        JSONObject item = queue.optJSONObject(index);
        String title = item != null ? item.optString("title", "Đang phát nhạc") : "Đang phát nhạc";
        String artist = item != null ? item.optString("artist", "VĨ LƯƠNG BUSINESS") : "VĨ LƯƠNG BUSINESS";
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        b.setSmallIcon(getApplicationInfo().icon).setContentTitle(title).setContentText(artist).setOngoing(wantsPlay).setVisibility(Notification.VISIBILITY_PUBLIC);
        if (content != null) b.setContentIntent(content);
        if (session != null) b.setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0,1,2));
        b.addAction(new Notification.Action.Builder(android.R.drawable.ic_media_previous, "Trước", actionIntent(A_PREV, 1)).build());
        b.addAction(new Notification.Action.Builder(wantsPlay ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, wantsPlay ? "Tạm dừng" : "Phát", actionIntent(wantsPlay ? A_PAUSE : A_PLAY, 2)).build());
        b.addAction(new Notification.Action.Builder(android.R.drawable.ic_media_next, "Tiếp", actionIntent(A_NEXT, 3)).build());
        return b.build();
    }

    private PendingIntent actionIntent(String action, int request) {
        Intent i = new Intent(this, NativeMusicPlaybackService.class).setAction(action);
        return PendingIntent.getService(this, request, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Nhạc nền Vĩ Lương", NotificationManager.IMPORTANCE_LOW);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }

    @Override public void onTaskRemoved(Intent rootIntent) {
        saveState();
        super.onTaskRemoved(rootIntent);
    }

    @Override public void onDestroy() {
        saveState();
        releasePlayer();
        abandonAudioFocus();
        progressHandler.removeCallbacks(progressTicker);
        if (session != null) { session.setActive(false); session.release(); session = null; }
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
