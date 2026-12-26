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
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.content.SharedPreferences;
import android.media.MediaPlayer;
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
    // Invalidates callbacks posted by a MediaPlayer instance after it is released or replaced.
    private long playerGeneration = 0L;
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
    private static final String KEY_IS_PLAYING = "is_playing";
    private static final String KEY_EXPLICITLY_STOPPED = "explicitly_stopped";
    private static final String KEY_USER_PAUSED = "user_paused";
    private static final String KEY_STOPPED_TRACK_ID = "stopped_track_id";
    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private MediaSession mediaSession;
    private boolean hasAudioFocus = false;
    private int lastAudioFocusRequestResult = AudioManager.AUDIOFOCUS_REQUEST_FAILED;
    private boolean resumeOnFocusGain = false;
    private boolean explicitlyStopped = false;
    private String lastStoppedTrackId = "";
    private boolean userPaused = false;
    // Keep app-level speech ducking independent from Android Audio Focus ducking.
    private boolean appDucked = false;
    private boolean focusDucked = false;
    private long resumePositionMs = 0L;
    private final Handler progressHandler = new Handler(Looper.getMainLooper());
    private long lastPersistAtMs = 0L;
    private final Runnable progressTicker = new Runnable() {
        @Override public void run() {
            if (prepared && player != null) {
                try {
                    // Keep the system MediaSession's playback position fresh for
                    // lock-screen, headset and Bluetooth transport clients.
                    updateMediaSession();
                    ViLuongBridgePlugin.emitNativeMusicState(snapshot());
                    long now = android.os.SystemClock.elapsedRealtime();
                    if (now - lastPersistAtMs >= 5000L) { saveState(); lastPersistAtMs = now; }
                } catch (Throwable e) { Log.w(TAG, "Background progress update failed", e); }
            }
            progressHandler.postDelayed(this, 1000L);
        }
    };
    private final AudioManager.OnAudioFocusChangeListener focusChangeListener =
        change -> handleAudioFocusChange(change);

    private void handleAudioFocusChange(int change) {
        try {
        if (change == AudioManager.AUDIOFOCUS_GAIN) {
            hasAudioFocus = true;
            focusDucked = false;
            applyPlayerGain();
            if (resumeOnFocusGain && wantsPlay && prepared && player != null) {
                resumeOnFocusGain = false;
                try {
                    player.start();
                    error = "";
                    userPaused = false;
                } catch (IllegalStateException startError) {
                    error = "Không thể tiếp tục phát sau khi nhận Audio Focus: " + startError.getMessage();
                    wantsPlay = false;
                    abandonAudioFocus();
                    releasePlayer();
                }
            }
            publish();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            hasAudioFocus = false;
            focusDucked = true;
            applyPlayerGain();
            publish();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            hasAudioFocus = false;
            focusDucked = false;
            resumeOnFocusGain = wantsPlay;
            pausePlayerSafely();
            publish();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS) {
            focusDucked = false;
            hasAudioFocus = false;
            resumeOnFocusGain = false;
            wantsPlay = false;
            pausePlayerSafely();
            saveState();
            publish();
        }

        } catch (Throwable callbackError) {
            // OEM AudioFocus callbacks can race MediaPlayer teardown. Never let an
            // invalid player state escape this callback and terminate the app process.
            Log.e(TAG, "Audio focus callback failed; releasing the active player", callbackError);
            resumeOnFocusGain = false;
            wantsPlay = false;
            releasePlayer();
            abandonAudioFocus();
            try { publish(); } catch (Throwable publishError) {
                Log.w(TAG, "Could not publish state after AudioFocus failure", publishError);
            }
        }
    }

    @Override public void onCreate() {
        super.onCreate();
        createChannel();
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        createMediaSession();
        progressHandler.postDelayed(progressTicker, 1000L);
    }

    private void createMediaSession() {
        try {
            mediaSession = new MediaSession(this, "ViluongBusinessMusic");
            mediaSession.setFlags(
                MediaSession.FLAG_HANDLES_MEDIA_BUTTONS
                    | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
            );
            mediaSession.setPlaybackToLocal(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build());
            mediaSession.setCallback(new MediaSession.Callback() {
                @Override public void onPlay() { handleControl("play", 0L, volume, true); }
                @Override public void onPause() { handleControl("pause", 0L, volume, true); }
                @Override public void onStop() { handleControl("stop", 0L, volume, true); }
                @Override public void onSkipToNext() { handleControl("next", 0L, volume, true); }
                @Override public void onSkipToPrevious() { handleControl("previous", 0L, volume, true); }
                @Override public void onSeekTo(long position) { handleControl("seek", position, volume, true); }
            }, progressHandler);
            Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
            if (launch != null) {
                PendingIntent content = PendingIntent.getActivity(
                    this, 7303, launch,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                mediaSession.setSessionActivity(content);
            }
        } catch (Throwable error) {
            Log.w(TAG, "Could not initialize Android MediaSession", error);
            if (mediaSession != null) {
                try { mediaSession.release(); } catch (Throwable ignored) {}
                mediaSession = null;
            }
        }
    }

    private void updateMediaSession() {
        if (mediaSession == null) return;
        try {
            JSONObject item = queue.optJSONObject(index);
            if (item == null) {
                mediaSession.setMetadata(new MediaMetadata.Builder().build());
                mediaSession.setPlaybackState(new PlaybackState.Builder()
                    .setState(PlaybackState.STATE_STOPPED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 0f)
                    .setActions(PlaybackState.ACTION_PLAY)
                    .build());
                mediaSession.setActive(false);
                return;
            }

            long durationMs = item.optLong("durationMs", 0L);
            long positionMs = Math.max(0L, resumePositionMs);
            boolean playing = isPlayerPlayingSafely();
            if (prepared && player != null) {
                try {
                    positionMs = Math.max(0L, player.getCurrentPosition());
                    durationMs = Math.max(0L, player.getDuration());
                } catch (IllegalStateException ignored) {}
            }

            MediaMetadata.Builder metadata = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_MEDIA_ID, item.optString("id", String.valueOf(index)))
                .putString(MediaMetadata.METADATA_KEY_TITLE, item.optString("title", ""))
                .putString(MediaMetadata.METADATA_KEY_ARTIST, item.optString("artist", ""))
                .putString(MediaMetadata.METADATA_KEY_ALBUM, item.optString("album", "Vĩ Lương Business"));
            if (durationMs > 0L) metadata.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
            mediaSession.setMetadata(metadata.build());

            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_STOP | PlaybackState.ACTION_PLAY_PAUSE;
            if (index > 0) actions |= PlaybackState.ACTION_SKIP_TO_PREVIOUS;
            if (index + 1 < queue.length()) actions |= PlaybackState.ACTION_SKIP_TO_NEXT;
            if (prepared && durationMs > 0L) actions |= PlaybackState.ACTION_SEEK_TO;
            int state = !error.isEmpty() ? PlaybackState.STATE_ERROR
                : playing ? PlaybackState.STATE_PLAYING
                : wantsPlay ? PlaybackState.STATE_BUFFERING
                : PlaybackState.STATE_PAUSED;
            float speed = playing ? 1f : 0f;
            mediaSession.setPlaybackState(new PlaybackState.Builder()
                .setActions(actions)
                .setState(state, positionMs, speed)
                .build());
            // Do not publish a live-media surface while the stream is merely
            // preparing. Keep the session active once prepared, including pause.
            mediaSession.setActive(prepared);
        } catch (Throwable error) {
            Log.w(TAG, "Could not update Android MediaSession", error);
        }
    }

    private PendingIntent serviceAction(String action, int requestCode) {
        Intent intent = new Intent(this, NativeMusicPlaybackService.class);
        intent.setAction(action);
        intent.putExtra("byUser", true);
        return PendingIntent.getService(
            this, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            restoreState();
            if (queue.length() > 0) {
                startForeground(NOTIFICATION_ID, buildNotification());
                // prepareCurrent preserves wantsPlay restored from the previous process;
                // a user-paused track must never resume just because Android recreated us.
                prepareCurrent();
            } else stopSelf();
            return START_STICKY;
        }
        String action = intent.getAction();
        if (A_START.equals(action)) {
            try {
                queue = new JSONArray(intent.getStringExtra("tracksJson"));
                index = Math.max(0, Math.min(queue.length() - 1, intent.getIntExtra("startIndex", 0)));
                // STREAM_MUSIC is the single user-volume control on Android.
                // Keep MediaPlayer gain at unity; Audio Focus ducking remains separate.
                volume = 1f;
                explicitlyStopped = false;
                lastStoppedTrackId = "";
                userPaused = false;
                appDucked = false;
                focusDucked = false;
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
            if (queue.length() == 0 && !"stop".equals(ctl)) {
                // Ignore stale transport/duck commands after an explicit Stop.
                // In particular, never leave an empty service running after
                // startForegroundService() without promoting it to foreground.
                stopSelf();
                return START_NOT_STICKY;
            }
            handleControl(ctl, intent.getLongExtra("positionMs", 0L),
                intent.getFloatExtra("volume", volume), intent.getBooleanExtra("byUser", false));
        }
        return START_STICKY;
    }

    private void prepareCurrent() {
        releasePlayer();
        if (index < 0 || index >= queue.length()) { error = "Không có bài nhạc."; publish(); return; }
        JSONObject item = queue.optJSONObject(index);
        String url = item != null ? item.optString("audioPreviewUrl", "") : "";
        if (url.isEmpty()) { error = "Nguồn này không có luồng âm thanh trực tiếp."; publish(); return; }

        // Preserve the requested play/pause state. This method is also called
        // when changing tracks and after sticky service restoration.
        prepared = false;
        error = "";
        publish();

        MediaPlayer nextPlayer = null;
        try {
            nextPlayer = new MediaPlayer();
            player = nextPlayer;
            final MediaPlayer managedPlayer = nextPlayer;
            final long generation = playerGeneration;

            managedPlayer.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
            managedPlayer.setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build());
            applyPlayerGain();

            managedPlayer.setOnPreparedListener(mp -> {
                if (player != mp || generation != playerGeneration) return;
                try {
                    prepared = true;
                    applyPlayerGain();
                    if (resumePositionMs > 0L) {
                        try {
                            mp.seekTo((int) Math.min(resumePositionMs, Math.max(0, mp.getDuration() - 1000)));
                        } catch (IllegalStateException ignored) {}
                        resumePositionMs = 0L;
                    }
                    if (wantsPlay) {
                        if (requestAudioFocus()) {
                            resumeOnFocusGain = false;
                            error = "";
                            mp.start();
                            userPaused = false;
                        } else if (lastAudioFocusRequestResult == AudioManager.AUDIOFOCUS_REQUEST_DELAYED) {
                            resumeOnFocusGain = true;
                            error = "Đang chờ ứng dụng khác nhường quyền ưu tiên âm thanh.";
                        } else {
                            resumeOnFocusGain = false;
                            wantsPlay = false;
                            error = "Android không cấp Audio Focus; hãy thử phát lại.";
                        }
                    }
                    publish();
                } catch (Throwable callbackError) {
                    Log.e(TAG, "MediaPlayer prepared callback failed", callbackError);
                    error = "Không thể hoàn tất khởi tạo âm thanh: " + callbackError.getMessage();
                    wantsPlay = false;
                    resumeOnFocusGain = false;
                    abandonAudioFocus();
                    if (player == mp && generation == playerGeneration) releasePlayer();
                    publish();
                }
            });

            managedPlayer.setOnCompletionListener(mp -> {
                if (player != mp || generation != playerGeneration) return;
                try {
                    if (index + 1 < queue.length()) {
                        index++;
                        resumePositionMs = 0L;
                        prepareCurrent();
                    } else {
                        wantsPlay = false;
                        resumeOnFocusGain = false;
                        abandonAudioFocus();
                        publish();
                    }
                } catch (Throwable callbackError) {
                    Log.e(TAG, "MediaPlayer completion callback failed", callbackError);
                    error = "Lỗi chuyển bài nhạc: " + callbackError.getMessage();
                    wantsPlay = false;
                    resumeOnFocusGain = false;
                    releasePlayer();
                    abandonAudioFocus();
                    publish();
                }
            });

            managedPlayer.setOnErrorListener((mp, what, extra) -> {
                if (player != mp || generation != playerGeneration) return true;
                try {
                    error = "Lỗi giải mã/phát luồng âm thanh (" + what + "/" + extra + ")";
                    wantsPlay = false;
                    resumeOnFocusGain = false;
                    abandonAudioFocus();
                    releasePlayer();
                    publish();
                } catch (Throwable callbackError) {
                    Log.e(TAG, "MediaPlayer error callback failed", callbackError);
                }
                return true;
            });

            managedPlayer.setDataSource(url);
            managedPlayer.prepareAsync();
        } catch (IOException | RuntimeException e) {
            error = "Không mở được luồng âm thanh: " + e.getMessage();
            if (nextPlayer != null && player == nextPlayer) releasePlayer();
            publish();
        }
    }

    private void handle(String action, long pos) { handleControl(action, pos, volume, false); }
    private void handleControl(String action, long pos, float vol) { handleControl(action, pos, vol, false); }
    private void handleControl(String action, long pos, float vol, boolean byUser) {
        if (byUser && "pause".equals(action)) userPaused = true;
        if ("play".equals(action)) {
            wantsPlay = true;
            if (prepared && player != null) {
                if (requestAudioFocus()) {
                    try {
                        resumeOnFocusGain = false;
                        error = "";
                        player.start();
                        userPaused = false;
                    } catch (Throwable e) {
                        error = "Không thể tiếp tục phát: " + e.getMessage();
                        wantsPlay = false;
                        resumeOnFocusGain = false;
                        abandonAudioFocus();
                        releasePlayer();
                    }
                } else if (lastAudioFocusRequestResult == AudioManager.AUDIOFOCUS_REQUEST_DELAYED) {
                    resumeOnFocusGain = true;
                    error = "Đang chờ ứng dụng khác nhường quyền ưu tiên âm thanh.";
                } else {
                    resumeOnFocusGain = false;
                    wantsPlay = false;
                    error = "Android không cấp Audio Focus; hãy thử phát lại.";
                }
            } else if (player == null) prepareCurrent();
        }
        else if ("pause".equals(action)) {
            wantsPlay = false; resumeOnFocusGain = false;
            pausePlayerSafely();
            abandonAudioFocus();
        }
        else if ("next".equals(action)) {
            if (index + 1 < queue.length()) {
                index++;
                resumePositionMs = 0L;
                prepareCurrent();
            }
        }
        else if ("previous".equals(action)) {
            if (index > 0) {
                index--;
                resumePositionMs = 0L;
                prepareCurrent();
            } else if (prepared && player != null) {
                seekPlayerSafely(0L);
            }
        }
        else if ("seek".equals(action)) { seekPlayerSafely(pos); }
        else if ("volume".equals(action)) { volume = Math.max(0f, Math.min(1f, vol)); applyPlayerGain(); }
        else if ("duck".equals(action)) {
            appDucked = true;
            if (player == null && queue.length() > 0) prepareCurrent();
            else applyPlayerGain();
        }
        else if ("unduck".equals(action)) {
            appDucked = false;
            if (player == null && queue.length() > 0) prepareCurrent();
            else applyPlayerGain();
        }
        else if ("stop".equals(action)) {
            explicitlyStopped = true;
            userPaused = false;
            wantsPlay = false;
            resumeOnFocusGain = false;
            JSONObject stoppedItem = queue.optJSONObject(index);
            lastStoppedTrackId = stoppedItem != null ? stoppedItem.optString("id", "") : "";
            releasePlayer();
            queue = new JSONArray();
            index = 0;
            resumePositionMs = 0L;
            error = "";
            abandonAudioFocus();
            // Publish an explicit empty state before stopping so a lock-screen
            // Stop command also clears the foreground app's stale music UI.
            publish(byUser);
            clearSavedState();
            if (mediaSession != null) {
                try { mediaSession.setActive(false); } catch (Throwable ignored) {}
            }
            stopForeground(true);
            stopSelf();
            return;
        }
        saveState();
        publish(byUser);
    }

    private boolean isPlayerPlayingSafely() {
        MediaPlayer current = player;
        if (!prepared || current == null) return false;
        try { return current.isPlaying(); }
        catch (Throwable error) {
            Log.w(TAG, "MediaPlayer state query failed", error);
            return false;
        }
    }

    private void pausePlayerSafely() {
        MediaPlayer current = player;
        if (current == null) return;
        try {
            if (current.isPlaying()) current.pause();
        } catch (Throwable error) {
            Log.w(TAG, "MediaPlayer pause failed", error);
        }
    }

    private void seekPlayerSafely(long positionMs) {
        MediaPlayer current = player;
        if (!prepared || current == null) return;
        try {
            current.seekTo((int) Math.min(Integer.MAX_VALUE, Math.max(0L, positionMs)));
        } catch (Throwable error) {
            Log.w(TAG, "MediaPlayer seek failed", error);
        }
    }

    private void applyPlayerGain() {
        MediaPlayer current = player;
        if (current == null) return;
        float gain = volume * ((appDucked || focusDucked) ? 0.2f : 1f);
        try { current.setVolume(gain, gain); }
        catch (Throwable error) { Log.w(TAG, "Could not apply native player gain", error); }
    }

    private boolean requestAudioFocus() {
        if (audioManager == null) audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        if (audioManager == null) {
            lastAudioFocusRequestResult = AudioManager.AUDIOFOCUS_REQUEST_FAILED;
            hasAudioFocus = false;
            return false;
        }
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
                        .setWillPauseWhenDucked(true)
                        .setAcceptsDelayedFocusGain(true)
                        .setOnAudioFocusChangeListener(focusChangeListener)
                        .build();
                }
                result = audioManager.requestAudioFocus(audioFocusRequest);
            } else {
                result = audioManager.requestAudioFocus(
                    focusChangeListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN
                );
            }
            lastAudioFocusRequestResult = result;
            hasAudioFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            if (hasAudioFocus) {
                // A newly granted request supersedes any stale duck state from
                // a previous transient focus loss; app speech ducking stays intact.
                focusDucked = false;
                applyPlayerGain();
            }
            return hasAudioFocus;
        } catch (Throwable e) {
            lastAudioFocusRequestResult = AudioManager.AUDIOFOCUS_REQUEST_FAILED;
            hasAudioFocus = false;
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
        focusDucked = false;
        applyPlayerGain();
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
                .putBoolean(KEY_IS_PLAYING, prepared && player != null && player.isPlaying())
                .putBoolean(KEY_EXPLICITLY_STOPPED, explicitlyStopped)
                .putBoolean(KEY_USER_PAUSED, userPaused)
                .putString(KEY_STOPPED_TRACK_ID, lastStoppedTrackId)
                .apply();
        } catch (Throwable e) { Log.w(TAG, "Could not persist playback state", e); }
    }

    private void restoreState() {
        try {
            SharedPreferences prefs = statePrefs();
            if (prefs.getBoolean(KEY_EXPLICITLY_STOPPED, false)) {
                explicitlyStopped = true;
                lastStoppedTrackId = prefs.getString(KEY_STOPPED_TRACK_ID, "");
                userPaused = false;
                queue = new JSONArray(); index = 0; resumePositionMs = 0L; wantsPlay = false;
                return;
            }
            userPaused = prefs.getBoolean(KEY_USER_PAUSED, false);
            lastStoppedTrackId = prefs.getString(KEY_STOPPED_TRACK_ID, "");
            queue = new JSONArray(prefs.getString(KEY_QUEUE, "[]"));
            index = Math.max(0, Math.min(Math.max(0, queue.length() - 1), prefs.getInt(KEY_INDEX, 0)));
            resumePositionMs = Math.max(0L, prefs.getLong(KEY_POSITION, 0L));
            // Migrate older saved software gain to unity. User volume is persisted
            // by AudioTaskManager and applied to STREAM_MUSIC, not duplicated here.
            volume = 1f;
            wantsPlay = prefs.getBoolean(KEY_WANTS_PLAY, false);
        } catch (Throwable e) {
            queue = new JSONArray(); index = 0; wantsPlay = false;
            error = "Không khôi phục được phiên phát nhạc: " + e.getMessage();
            Log.e(TAG, error, e);
        }
    }

    private void clearSavedState() {
        try {
            // Persist a tombstone synchronously: Android must not resurrect an old
            // queue if the process is killed immediately after the user's Stop command.
            boolean saved = statePrefs().edit().clear()
                .putBoolean(KEY_EXPLICITLY_STOPPED, true)
                .putString(KEY_STOPPED_TRACK_ID, lastStoppedTrackId)
                .putBoolean(KEY_USER_PAUSED, false)
                .commit();
            if (!saved) Log.w(TAG, "Could not persist explicit stopped marker");
        } catch (Throwable error) { Log.w(TAG, "Could not clear saved playback state", error); }
    }

    private void releasePlayer() {
        prepared = false;
        // Invalidate queued callbacks before detaching and releasing the player.
        playerGeneration++;
        MediaPlayer previous = player;
        player = null;
        if (previous != null) {
            try { previous.setOnPreparedListener(null); } catch (Throwable ignored) {}
            try { previous.setOnCompletionListener(null); } catch (Throwable ignored) {}
            try { previous.setOnErrorListener(null); } catch (Throwable ignored) {}
            try { previous.reset(); } catch (Throwable ignored) {}
            try { previous.release(); } catch (Throwable ignored) {}
        }
    }

    private JSONObject snapshot() { return snapshot(false); }

    private JSONObject snapshot(boolean byUser) {
        JSONObject item = queue.optJSONObject(index);
        JSONObject out = new JSONObject();
        try {
            out.put("active", item != null);
            out.put("trackId", item != null ? item.optString("id", "") : "");
            out.put("title", item != null ? item.optString("title", "") : "");
            out.put("artist", item != null ? item.optString("artist", "") : "");
            out.put("audioPreviewUrl", item != null ? item.optString("audioPreviewUrl", "") : "");
            out.put("playing", isPlayerPlayingSafely());
            out.put("loading", item != null && !prepared && error.isEmpty());
            out.put("positionMs", prepared && player != null ? player.getCurrentPosition() : 0);
            out.put("durationMs", prepared && player != null ? player.getDuration() : 0);
            out.put("index", index); out.put("queueJson", queue.toString()); out.put("error", error);
            out.put("hasAudioFocus", hasAudioFocus);
            out.put("byUser", byUser);
            out.put("stoppedTrackId", byUser ? lastStoppedTrackId : "");
        } catch (Throwable ignored) {}
        return out;
    }

    private void publish() { publish(false); }

    private void publish(boolean byUser) {
        JSONObject snap = snapshot(byUser);
        updateMediaSession();
        try {
            JSONObject item = queue.optJSONObject(index);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null && item != null) nm.notify(NOTIFICATION_ID, buildNotification());
        } catch (Throwable e) { Log.w(TAG, "Media notification update failed", e); }
        saveState();
        ViLuongBridgePlugin.emitNativeMusicState(snap);
    }

    private Notification buildNotification() {
        updateMediaSession();
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent content = launch != null
            ? PendingIntent.getActivity(this, 7303, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
            : null;
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(this, CHANNEL)
            : new Notification.Builder(this);
        JSONObject item = queue.optJSONObject(index);
        boolean playing = prepared && player != null && player.isPlaying();
        boolean showPause = wantsPlay;
        String title = item != null ? item.optString("title", "Âm thanh nền Vĩ Lương Business") : "Âm thanh nền Vĩ Lương Business";
        String artist = item != null ? item.optString("artist", "Đang hoạt động") : "Dịch vụ phát âm thanh nền";

        b.setSmallIcon(getApplicationInfo().icon)
            .setContentTitle(title)
            .setContentText(artist)
            .setSubText("Vĩ Lương Business")
            .setOngoing(playing || wantsPlay)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_previous, "Bài trước", serviceAction(A_PREV, 7304)
            ).build())
            .addAction(new Notification.Action.Builder(
                showPause ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                showPause ? "Tạm dừng" : "Phát",
                serviceAction(showPause ? A_PAUSE : A_PLAY, 7305)
            ).build())
            .addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_next, "Bài tiếp", serviceAction(A_NEXT, 7306)
            ).build());

        if (mediaSession != null) {
            b.setStyle(new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));
        }
        if (content != null) b.setContentIntent(content);
        return b.build();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Nhạc nền Vĩ Lương", NotificationManager.IMPORTANCE_LOW);
            ch.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            ch.setShowBadge(false);
            getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }

    @Override public void onTaskRemoved(Intent rootIntent) {
        if (!explicitlyStopped) saveState();
        super.onTaskRemoved(rootIntent);
    }

    @Override public void onDestroy() {
        if (explicitlyStopped) clearSavedState();
        else saveState();
        releasePlayer();
        abandonAudioFocus();
        progressHandler.removeCallbacks(progressTicker);
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Throwable ignored) {}
            mediaSession = null;
        }
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
