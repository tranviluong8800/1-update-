package com.viluong.ai.business;

import android.content.Intent;
import android.app.PendingIntent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.mediacodec.MediaCodecInfo;
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * Independent native Media3 playback owner for direct local/network video.
 *
 * Direct MP4/HLS/DASH sources use this ExoPlayer and MediaSession only.
 * Music remains isolated in NativeMusicPlaybackService. YouTube watch IDs
 * continue to use the official native/web IFrame path.
 *
 * No queue is auto-resumed after process death.
 */
@UnstableApi
public final class NativeVideoPlaybackService extends MediaSessionService {
    private static final String TAG = "VLVideoMedia3Service";
    private static final String PREFS = "vl_native_video_state";
    private static volatile boolean serviceRunning = false;

    public static boolean isServiceRunning() {
        return serviceRunning;
    }
    public static final String ACTION_START_VIDEO = "vl.video.START";

    private static final String KEY_QUEUE = "queue_json";
    private static final String KEY_INDEX = "track_index";
    private static final String KEY_POSITION = "position_ms";
    private static final String KEY_VOLUME = "volume";
    private static final String KEY_WANTS_PLAY = "wants_play";
    private static final String KEY_IS_PLAYING = "is_playing";
    private static final String KEY_EXPLICITLY_STOPPED = "explicitly_stopped";
    private static final String KEY_USER_PAUSED = "user_paused";
    private static final String KEY_STOPPED_TRACK_ID = "stopped_track_id";
    private static final String KEY_CHANNEL = "channel";

    private ExoPlayer player;
    private DefaultTrackSelector trackSelector;
    private MediaSession mediaSession;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final JSONArray queue = new JSONArray();
    private int queueIndex = 0;
    private String channel = "video";
    private String lastError = "";
    private String lastStoppedTrackId = "";
    private boolean explicitlyStopped = false;
    private boolean userPaused = false;
    private boolean appDucked = false;
    private boolean microphoneMuted = false;
    private float userVolume = 1f;
    private boolean publishByUser = false;
    private long lastPersistAtMs = 0L;

    private final Runnable progressTicker = new Runnable() {
        @Override public void run() {
            try {
                if (player != null && player.getMediaItemCount() > 0) {
                    publish(false);
                    long now = android.os.SystemClock.elapsedRealtime();
                    if (now - lastPersistAtMs >= 5000L) {
                        saveState();
                        lastPersistAtMs = now;
                    }
                }
            } catch (Throwable error) {
                Log.w(TAG, "Progress snapshot failed", error);
            } finally {
                mainHandler.postDelayed(this, 1000L);
            }
        }
    };

    private final Player.Listener playerListener = new Player.Listener() {
        @Override public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
            syncQueueIndex();
            lastError = "";
            publish(false);
        }

        @Override public void onPlayerError(PlaybackException error) {
            lastError = "Media3 error " + error.errorCode + " (" + error.getErrorCodeName()
                + "): " + String.valueOf(error.getMessage());
            userPaused = true;
            Log.e(TAG, "MEDIA3_DIAGNOSTIC channel=" + channel + " code=" + error.errorCode
                + " codeName=" + error.getErrorCodeName() + " cause=" + String.valueOf(error.getCause()), error);
            publish(false);
        }

        @Override public void onPlaybackStateChanged(int playbackState) {
            Log.i(TAG, "MEDIA3_STATE channel=" + channel + " state=" + playbackStateName(playbackState)
                + " playWhenReady=" + (player != null && player.getPlayWhenReady())
                + " isPlaying=" + (player != null && player.isPlaying())
                + " positionMs=" + (player == null ? 0L : player.getCurrentPosition()));
            publish(false);
        }

        @Override public void onIsPlayingChanged(boolean isPlaying) {
            Log.i(TAG, "MEDIA3_IS_PLAYING channel=" + channel + " isPlaying=" + isPlaying
                + " playWhenReady=" + (player != null && player.getPlayWhenReady()));
            publish(false);
        }

        @Override public void onEvents(Player ignored, Player.Events events) {
            publish(false);
        }
    };

    @Override public void onCreate() {
        super.onCreate();
        serviceRunning = true;
        Log.i(TAG, "MEDIA3_DIAG service_onCreate pid=" + android.os.Process.myPid());
        trackSelector = new DefaultTrackSelector(this);
        String decoderMode = getSharedPreferences("vl_native_media3_settings", MODE_PRIVATE)
            .getString("video_decoder_mode", "auto");
        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(this)
            .setEnableDecoderFallback(true)
            .setMediaCodecSelector((mimeType, requiresSecureDecoder, requiresTunnelingDecoder) -> {
                List<MediaCodecInfo> available = MediaCodecSelector.DEFAULT.getDecoderInfos(
                    mimeType, requiresSecureDecoder, requiresTunnelingDecoder);
                if (mimeType == null || !mimeType.startsWith("video/")
                        || "auto".equals(decoderMode)) return available;
                List<MediaCodecInfo> preferred = new ArrayList<>();
                for (MediaCodecInfo decoder : available) {
                    if ("hardware".equals(decoderMode) && decoder.hardwareAccelerated) preferred.add(decoder);
                    else if ("software".equals(decoderMode) && decoder.softwareOnly) preferred.add(decoder);
                }
                // Do not make a video unplayable just because the requested decoder
                // class is not available on this device; prefer it, then safely fall back.
                return preferred.isEmpty() ? available : preferred;
            });
        Log.i(TAG, "MEDIA3_DECODER requestedMode=" + decoderMode);
        player = new ExoPlayer.Builder(this, renderersFactory)
            .setTrackSelector(trackSelector)
            // Keep the CPU awake while Media3 is actively rendering audio.
            // The mediaPlayback foreground service protects process priority;
            // this wake mode prevents deep sleep from suspending audio output
            // after the screen turns off on aggressive OEM ROMs (including HONOR).
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build();

        // ExoPlayer owns Android Audio Focus. Pause/Stop clears playWhenReady,
        // which releases focus; focus loss/ducking is handled by Media3 itself.
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
            .build();
        player.setAudioAttributes(attributes, true);
        player.setHandleAudioBecomingNoisy(true);
        player.addListener(playerListener);

        androidx.media3.session.SessionCommand stopCommand =
            new androidx.media3.session.SessionCommand("vl.video.STOP", new android.os.Bundle());
        androidx.media3.session.CommandButton playPauseButton =
            new androidx.media3.session.CommandButton.Builder(androidx.media3.session.CommandButton.ICON_PLAY)
                .setDisplayName("Phát / Tạm dừng")
                .setPlayerCommand(Player.COMMAND_PLAY_PAUSE)
                .setSlots(new int[] { androidx.media3.session.CommandButton.SLOT_CENTRAL })
                .build();
        androidx.media3.session.CommandButton stopButton =
            new androidx.media3.session.CommandButton.Builder(androidx.media3.session.CommandButton.ICON_STOP)
                .setDisplayName("Dừng")
                .setSessionCommand(stopCommand)
                .setSlots(new int[] { androidx.media3.session.CommandButton.SLOT_OVERFLOW })
                .build();
        mediaSession = new MediaSession.Builder(this, player)
            .setId("viluong-video-" + java.util.UUID.randomUUID().toString())
            .setCallback(new MediaSession.Callback() {
                @Override public com.google.common.util.concurrent.ListenableFuture<MediaSession.ConnectionResult>
                onConnectAsync(MediaSession session, MediaSession.ControllerInfo controller) {
                    androidx.media3.session.SessionCommands commands =
                        MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon()
                            .add(stopCommand)
                            .build();
                    // Explicitly expose Play/Pause to lock-screen and OEM media
                    // controllers while direct video audio continues in the background.
                    Player.Commands playerCommands =
                        MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
                            .add(Player.COMMAND_PLAY_PAUSE)
                            .add(Player.COMMAND_SET_VIDEO_SURFACE)
                            .add(Player.COMMAND_GET_TRACKS)
                            .add(Player.COMMAND_SET_TRACK_SELECTION_PARAMETERS)
                            .add(Player.COMMAND_SET_SPEED_AND_PITCH)
                            .build();
                    return com.google.common.util.concurrent.Futures.immediateFuture(
                        new MediaSession.ConnectionResult.AcceptedResultBuilder(session, controller)
                            .setAvailableSessionCommands(commands)
                            .setAvailablePlayerCommands(playerCommands)
                            .build());
                }

                @Override public com.google.common.util.concurrent.ListenableFuture<androidx.media3.session.SessionResult>
                onCustomCommand(MediaSession session, MediaSession.ControllerInfo controller,
                                androidx.media3.session.SessionCommand command, android.os.Bundle args) {
                    if ("vl.video.STOP".equals(command.customAction)) {
                        stopAndClear(true);
                        return com.google.common.util.concurrent.Futures.immediateFuture(
                            new androidx.media3.session.SessionResult(androidx.media3.session.SessionResult.RESULT_SUCCESS));
                    }
                    return com.google.common.util.concurrent.Futures.immediateFuture(
                        new androidx.media3.session.SessionResult(androidx.media3.session.SessionResult.RESULT_ERROR_NOT_SUPPORTED));
                }
            })
            .setMediaButtonPreferences(java.util.Arrays.asList(playPauseButton, stopButton))
            .setSessionActivity(PendingIntent.getActivity(
                this,
                702,
                new Intent(this, NativeVideoPlayerActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .build();
        mainHandler.postDelayed(progressTicker, 1000L);
    }

    @Nullable
    @Override public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        boolean recoveredAfterProcessDeath = false;
        if (intent == null) {
            intent = createRecoveryIntent();
            if (intent == null) {
                Log.i(TAG, "Null restart intent; no user-authorized active video session to restore.");
                return START_NOT_STICKY;
            }
            recoveredAfterProcessDeath = true;
            Log.w(TAG, "MEDIA3_LIFECYCLE restoring active direct video after process recreation.");
        }

        String action = intent.getAction();
        Log.w(TAG, "MEDIA3_DIAG service_intent startId=" + startId
            + " action=" + action
            + " control=" + intent.getStringExtra("control")
            + " byUser=" + intent.getBooleanExtra("byUser", false)
            + " channel=" + channel
            + " state=" + (player == null ? "null" : playbackStateName(player.getPlaybackState()))
            + " playWhenReady=" + (player != null && player.getPlayWhenReady())
            + " isPlaying=" + (player != null && player.isPlaying()));
        // The superclass must receive media-button intents before our custom
        // service commands so notification/headset actions are never mistaken for Pause.
        if (Intent.ACTION_MEDIA_BUTTON.equals(action)) {
            return super.onStartCommand(intent, flags, startId);
        }

        try {
            if (ACTION_START_VIDEO.equals(action)) {
                startDirectVideo(intent);
            } else if (intent.hasExtra("control")) {
                handleControl(
                    intent.getStringExtra("control"),
                    intent.getLongExtra("positionMs", 0L),
                    intent.getFloatExtra("volume", 1f),
                    intent.getBooleanExtra("byUser", false)
                );
            } else {
                Log.w(TAG, "Ignoring unrecognized service intent: " + action);
            }
        } catch (Throwable error) {
            lastError = "Media3 service: " + String.valueOf(error.getMessage());
            Log.e(TAG, lastError, error);
            if (ACTION_START_VIDEO.equals(action)) {
                rememberFailedVideoStart(intent);
            } else {
                stopAndClear(false);
                publish(false);
            }
        }

        // MediaSessionService owns the transport notification. Request sticky
        // recreation only while the current direct-video session is user-started
        // and intended to play; pause and Stop tombstones never auto-resume.
        int mediaSessionResult = super.onStartCommand(intent, flags, startId);
        boolean activePlayback = player != null && player.getMediaItemCount() > 0
            && player.getPlayWhenReady() && !userPaused && !explicitlyStopped;
        return activePlayback ? START_STICKY
            : (recoveredAfterProcessDeath ? START_NOT_STICKY : mediaSessionResult);
    }

    private Intent createRecoveryIntent() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
            if (!prefs.getBoolean(KEY_WANTS_PLAY, false)
                    || prefs.getBoolean(KEY_EXPLICITLY_STOPPED, false)
                    || prefs.getBoolean(KEY_USER_PAUSED, false)
                    || !"video".equalsIgnoreCase(prefs.getString(KEY_CHANNEL, "video"))
                    || prefs.getInt("playback_state", Player.STATE_IDLE) == Player.STATE_ENDED) {
                return null;
            }
            String savedQueue = prefs.getString(KEY_QUEUE, "[]");
            JSONArray restored = new JSONArray(savedQueue == null ? "[]" : savedQueue);
            int savedIndex = Math.max(0, Math.min(restored.length() - 1,
                prefs.getInt(KEY_INDEX, 0)));
            JSONObject current = restored.optJSONObject(savedIndex);
            if (restored.length() == 0 || current == null) return null;
            String source = current.optString("fullTrackAudioUrl", "").trim();
            if (!isSupportedVideoUri(source)) return null;
            Uri sourceUri = Uri.parse(source);
            if ("file".equalsIgnoreCase(sourceUri.getScheme())) {
                File savedFile = new File(sourceUri.getPath() == null ? "" : sourceUri.getPath());
                if (!savedFile.isFile() || savedFile.length() <= 0L) return null;
            }
            return new Intent(this, NativeVideoPlaybackService.class)
                .setAction(ACTION_START_VIDEO)
                .putExtra("url", source)
                .putExtra("title", current.optString("title", "Video"))
                .putExtra("artist", current.optString("artist", "Vĩ Lương Business"))
                .putExtra("mimeType", current.optString("mimeType", ""))
                .putExtra("positionMs", Math.max(0L, prefs.getLong(KEY_POSITION, 0L)))
                .putExtra("volume", prefs.getFloat(KEY_VOLUME, 100f));
        } catch (Throwable error) {
            Log.w(TAG, "Could not restore saved direct video after process recreation", error);
            return null;
        }
    }

    /**
     * Preserve a failed direct-video start long enough for the Web/native bridge
     * to read the real Media3 error. A generic stop tombstone would erase the URI
     * and lastError before waitForNativeMediaReady() can report why it failed.
     */
    private void rememberFailedVideoStart(Intent intent) {
        String source = intent == null ? "" : intent.getStringExtra("uri");
        if (source == null || source.trim().isEmpty()) {
            Uri data = intent == null ? null : intent.getData();
            source = data == null ? "" : data.toString();
        }
        if (source == null || source.trim().isEmpty()) {
            source = intent == null ? "" : intent.getStringExtra("url");
        }
        String title = intent == null ? "Video" : intent.getStringExtra("title");
        String artist = intent == null ? "Vĩ Lương Business" : intent.getStringExtra("artist");
        try {
            while (queue.length() > 0) queue.remove(queue.length() - 1);
            JSONObject failedItem = new JSONObject();
            failedItem.put("id", "direct-video-failed-" + android.os.SystemClock.elapsedRealtime());
            failedItem.put("title", title == null ? "Video" : title);
            failedItem.put("artist", artist == null ? "Vĩ Lương Business" : artist);
            failedItem.put("fullTrackAudioUrl", source);
            failedItem.put("audioPreviewUrl", source);
            failedItem.put("mimeType", intent == null ? "" : intent.getStringExtra("mimeType"));
            queue.put(failedItem);
            queueIndex = 0;
            channel = "video";
            explicitlyStopped = false;
            userPaused = true;
            publishByUser = false;
            if (player != null) clearPlayerSafely(true);
            saveState();
            publish(false);
        } catch (Throwable stateError) {
            Log.e(TAG, "Could not preserve failed direct-video start state.", stateError);
            stopAndClear(false);
            publish(false);
        }
    }

    private void startDirectVideo(Intent intent) throws Exception {
        // External Gallery/File Manager launches hand the app a content:// URI.
        // Existing in-app direct streams continue to use the "url" extra.
        String source = intent.getStringExtra("uri");
        Log.i(TAG, "MEDIA3_DIAG direct_video_intent dataPresent=" + (intent.getData() != null)
            + " extraUriPresent=" + (source != null && !source.trim().isEmpty())
            + " readGrant=" + ((intent.getFlags() & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0)
            + " clipCount=" + (intent.getClipData() == null ? 0 : intent.getClipData().getItemCount()));
        if (source == null || source.trim().isEmpty()) {
            Uri dataUri = intent.getData();
            source = dataUri == null ? "" : dataUri.toString();
        }
        if (source == null || source.trim().isEmpty()) {
            source = intent.getStringExtra("url");
        }
        if (!isSupportedVideoUri(source)) {
            throw new IllegalArgumentException(
                "Video cần URI content://, file:// hoặc URL HTTP/HTTPS trực tiếp.");
        }
        Uri sourceUri = Uri.parse(source.trim());
        String title = intent.getStringExtra("title");
        String artist = intent.getStringExtra("artist");
        String mimeType = intent.getStringExtra("mimeType");
        Log.i(TAG, "MEDIA3_SOURCE channel=video scheme=" + sourceUri.getScheme()
            + " authority=" + sourceUri.getAuthority()
            + " host=" + sourceUri.getHost()
            + " mimeType=" + (mimeType == null || mimeType.trim().isEmpty() ? "auto" : mimeType.trim()));
        if ("content".equalsIgnoreCase(sourceUri.getScheme())) {
            // SAF/Gallery providers can expose virtual or pipe-backed documents that
            // openFileDescriptor/Media3 cannot reliably seek. Stage the granted stream
            // into app-private cache, then let Media3 read a normal seekable local file.
            File stagedFile = stageContentUriForPlayback(sourceUri);
            sourceUri = Uri.fromFile(stagedFile);
            Log.i(TAG, "MEDIA3_DIAG content_uri_staged bytes=" + stagedFile.length()
                + " cacheFileReady=" + stagedFile.isFile());
        }

        JSONObject item = new JSONObject();
        item.put("id", "direct-video-" + android.os.SystemClock.elapsedRealtime());
        item.put("title", title == null ? "Video" : title);
        item.put("artist", artist == null ? "Vĩ Lương Business" : artist);
        // Both the persisted state reader and live event publisher use this
        // canonical source field. Keep audioPreviewUrl for legacy UI compatibility.
        item.put("fullTrackAudioUrl", sourceUri.toString());
        item.put("audioPreviewUrl", sourceUri.toString());
        item.put("mimeType", mimeType == null ? "" : mimeType);
        JSONArray singleQueue = new JSONArray();
        singleQueue.put(item);

        MediaMetadata metadata = new MediaMetadata.Builder()
            .setTitle(item.optString("title"))
            .setArtist(item.optString("artist"))
            .setAlbumTitle("Vĩ Lương Business")
            .build();
        MediaItem.Builder mediaItem = new MediaItem.Builder()
            .setMediaId(item.optString("id"))
            .setUri(sourceUri)
            .setMediaMetadata(metadata);
        if (isUsableVideoMimeType(mimeType)) {
            mediaItem.setMimeType(mimeType.trim());
        } else if (mimeType != null && !mimeType.trim().isEmpty()) {
            Log.i(TAG, "MEDIA3_SOURCE ignoring non-specific video MIME=" + mimeType
                + "; Media3 will sniff the actual container.");
        }

        List<MediaItem> items = new ArrayList<>();
        items.add(mediaItem.build());
        // Preserve single-active-source playback while using a distinct player.
        stopOtherMediaServiceIfActive("vl_native_music_state", NativeMusicPlaybackService.class);
        long startPositionMs = Math.max(0L, intent.getLongExtra("positionMs", 0L));
        float requestedVolumePercent = intent.getFloatExtra("volume", 100f);
        replaceQueue(singleQueue, items, 0, "video", true, startPositionMs);
        userVolume = normalizeVolumePercent(requestedVolumePercent);
        player.setVolume(microphoneMuted ? 0f : (appDucked ? userVolume * 0.2f : userVolume));
        saveState();
        publish(false);
    }

    private static boolean isUsableVideoMimeType(String mimeType) {
        if (mimeType == null) return false;
        String value = mimeType.trim().toLowerCase(java.util.Locale.ROOT);
        return value.startsWith("video/")
            || "application/vnd.apple.mpegurl".equals(value)
            || "application/x-mpegurl".equals(value)
            || "application/dash+xml".equals(value);
    }

    private File stageContentUriForPlayback(Uri sourceUri) throws Exception {
        File cacheDir = new File(getCacheDir(), "incoming-videos");
        if (!cacheDir.exists() && !cacheDir.mkdirs()) {
            throw new java.io.IOException("Cannot create private video cache directory.");
        }

        String suffix = ".media";
        String displayName = sourceUri.getLastPathSegment();
        if (displayName != null) {
            int dot = displayName.lastIndexOf('.');
            if (dot >= 0 && dot < displayName.length() - 1) {
                String candidate = displayName.substring(dot);
                if (candidate.matches("\\.[A-Za-z0-9]{1,8}")) suffix = candidate;
            }
        }
        File staged = File.createTempFile("vl-video-", suffix, cacheDir);
        long totalBytes = 0L;
        byte[] buffer = new byte[64 * 1024];
        try (InputStream input = getContentResolver().openInputStream(sourceUri)) {
            if (input == null) throw new java.io.IOException("Content provider returned an empty video stream.");
            try (FileOutputStream output = new FileOutputStream(staged)) {
                int count;
                while ((count = input.read(buffer)) != -1) {
                    output.write(buffer, 0, count);
                    totalBytes += count;
                }
                output.flush();
                output.getFD().sync();
            }
        } catch (Exception error) {
            // Do not leave a partial file that could be mistaken for a valid video.
            //noinspection ResultOfMethodCallIgnored
            staged.delete();
            throw error;
        }
        if (totalBytes <= 0L) {
            //noinspection ResultOfMethodCallIgnored
            staged.delete();
            throw new java.io.IOException("The selected video file is empty or unreadable.");
        }
        Log.i(TAG, "MEDIA3_DIAG content_copy_complete bytes=" + totalBytes);
        return staged;
    }

    private void replaceQueue(JSONArray newQueue, List<MediaItem> mediaItems,
                              int startIndex, String newChannel, boolean play) {
        replaceQueue(newQueue, mediaItems, startIndex, newChannel, play, 0L);
    }

    private void replaceQueue(JSONArray newQueue, List<MediaItem> mediaItems,
                              int startIndex, String newChannel, boolean play, long startPositionMs) {
        explicitlyStopped = false;
        userPaused = false;
        appDucked = false;
        publishByUser = false;
        lastError = "";
        lastStoppedTrackId = "";
        channel = newChannel;
        queueIndex = startIndex;

        while (queue.length() > 0) queue.remove(queue.length() - 1);
        for (int i = 0; i < newQueue.length(); i++) {
            queue.put(newQueue.opt(i));
        }

        // Release the previous source before attaching the new one. Each
        // teardown step is isolated so an OEM state exception cannot skip clear.
        clearPlayerSafely(false);
        // Network video needs both the CPU and Wi-Fi locks while background
        // playback buffers/plays. Staged content:// and file:// sources stay on
        // LOCAL mode so local playback never holds an unnecessary Wi-Fi lock.
        JSONObject activeItem = newQueue.optJSONObject(
            Math.max(0, Math.min(startIndex, newQueue.length() - 1)));
        String activeSource = activeItem == null
            ? "" : activeItem.optString("fullTrackAudioUrl", "").trim();
        String activeScheme = Uri.parse(activeSource).getScheme();
        boolean networkSource = "http".equalsIgnoreCase(activeScheme)
            || "https".equalsIgnoreCase(activeScheme);
        int wakeMode = networkSource ? C.WAKE_MODE_NETWORK : C.WAKE_MODE_LOCAL;
        player.setWakeMode(wakeMode);
        Log.i(TAG, "MEDIA3_WAKE_MODE channel=" + newChannel
            + " source=" + (networkSource ? "NETWORK" : "LOCAL")
            + " mode=" + wakeMode);
        AudioAttributes sourceAttributes = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType("video".equals(newChannel)
                ? C.AUDIO_CONTENT_TYPE_MOVIE : C.AUDIO_CONTENT_TYPE_MUSIC)
            .build();
        player.setAudioAttributes(sourceAttributes, true);
        // Never leak a prior video-repeat preference into a newly opened music queue.
        player.setRepeatMode(Player.REPEAT_MODE_OFF);
        userVolume = 1f;
        player.setVolume(microphoneMuted ? 0f : (appDucked ? userVolume * 0.2f : userVolume));
        player.setMediaItems(mediaItems, startIndex, Math.max(0L, startPositionMs));
        player.prepare();
        player.setPlayWhenReady(play);
        saveState();
        publish(false);
    }

    private static float normalizeVolumePercent(float volumePercent) {
        if (Float.isNaN(volumePercent) || Float.isInfinite(volumePercent)) return 1f;
        return Math.max(0f, Math.min(100f, volumePercent)) / 100f;
    }

    private void handleControl(String action, long positionMs, float requestedVolume, boolean byUser) {
        if (player == null) {
            Log.w(TAG, "MEDIA3_DIAG control_ignored player=null action=" + action);
            return;
        }
        if (action == null) action = "pause";
        Log.w(TAG, "MEDIA3_DIAG control_received action=" + action
            + " byUser=" + byUser + " channel=" + channel
            + " state=" + playbackStateName(player.getPlaybackState())
            + " playWhenReady=" + player.getPlayWhenReady()
            + " isPlaying=" + player.isPlaying()
            + " positionMs=" + player.getCurrentPosition());

        switch (action) {
            case "play":
                if (player.getMediaItemCount() > 0) {
                    userPaused = false;
                    explicitlyStopped = false;
                    player.play();
                }
                break;
            case "pause":
                userPaused = byUser || userPaused;
                player.pause();
                break;
            case "next":
                if (player.hasNextMediaItem()) player.seekToNextMediaItem();
                break;
            case "previous":
                if (player.hasPreviousMediaItem()) player.seekToPreviousMediaItem();
                else player.seekTo(0L);
                break;
            case "seek":
                if (player.getMediaItemCount() > 0) {
                    long duration = player.getDuration();
                    long safePosition = Math.max(0L, positionMs);
                    if (duration > 0L && duration != C.TIME_UNSET) safePosition = Math.min(safePosition, duration);
                    player.seekTo(safePosition);
                }
                break;
            case "volume":
                userVolume = normalizeVolumePercent(requestedVolume);
                player.setVolume(microphoneMuted ? 0f : (appDucked ? userVolume * 0.2f : userVolume));
                break;
            case "speed":
                if (player.isCommandAvailable(Player.COMMAND_SET_SPEED_AND_PITCH)) {
                    player.setPlaybackSpeed(Math.max(0.25f, Math.min(4.0f, requestedVolume)));
                } else {
                    Log.w(TAG, "Playback speed change is not available for the current session.");
                }
                break;
            case "repeatVideo":
                if ("video".equals(channel)) {
                    player.setRepeatMode(requestedVolume >= 0.5f
                        ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
                }
                break;
            case "duck":
                appDucked = true;
                player.setVolume(microphoneMuted ? 0f : (appDucked ? userVolume * 0.2f : userVolume));
                break;
            case "unduck":
                appDucked = false;
                player.setVolume(microphoneMuted ? 0f : (appDucked ? userVolume * 0.2f : userVolume));
                break;
            case "micmute":
                microphoneMuted = true;
                player.setVolume(microphoneMuted ? 0f : (appDucked ? userVolume * 0.2f : userVolume));
                Log.i(TAG, "AUDIO_COORDINATOR microphone muted media output");
                break;
            case "micunmute":
                microphoneMuted = false;
                player.setVolume(microphoneMuted ? 0f : (appDucked ? userVolume * 0.2f : userVolume));
                Log.i(TAG, "AUDIO_COORDINATOR microphone released; media volume restored");
                break;
            case "stop":
                stopAndClear(byUser);
                return;
            default:
                Log.w(TAG, "Ignoring unsupported transport command: " + action);
                return;
        }
        publishByUser = byUser;
        saveState();
        publish(byUser);
    }

    private void stopAndClear(boolean byUser) {
        Log.e(TAG, "MEDIA3_DIAG stopAndClear byUser=" + byUser + " channel=" + channel
            + " state=" + (player == null ? "null" : playbackStateName(player.getPlaybackState()))
            + " isPlaying=" + (player != null && player.isPlaying()));
        MediaItem current = player == null ? null : player.getCurrentMediaItem();
        if (current != null) lastStoppedTrackId = current.mediaId;
        explicitlyStopped = true;
        userPaused = false;
        publishByUser = byUser;
        clearPlayerSafely(true);
        while (queue.length() > 0) queue.remove(queue.length() - 1);
        queueIndex = 0;
        saveStoppedTombstone();
        publish(byUser);
        stopSelf();
        // MediaSessionService removes its notification when the player has no
        // active item and is not playing. Do not force-stop while a controller
        // is still bound; Media3 owns that lifecycle.
    }

    /**
     * Teardown each player stage independently. Some OEM Media3/AudioTrack
     * transitions can throw while changing state; one failed call must never
     * prevent clearMediaItems() or leave the previous source attached.
     * All calls are made on the service main thread.
     */
    private void clearPlayerSafely(boolean resetVolume) {
        ExoPlayer active = player;
        if (active == null) return;
        try { active.pause(); }
        catch (Throwable error) { Log.w(TAG, "Player pause during teardown failed", error); }
        try { active.setPlayWhenReady(false); }
        catch (Throwable error) { Log.w(TAG, "playWhenReady reset failed", error); }
        try { active.stop(); }
        catch (Throwable error) { Log.w(TAG, "Player stop during teardown failed", error); }
        try { active.clearMediaItems(); }
        catch (Throwable error) { Log.w(TAG, "Media item clear failed", error); }
        if (resetVolume) {
            try { active.setVolume(1f); }
            catch (Throwable error) { Log.w(TAG, "Player volume reset failed", error); }
        }
    }

    private static boolean isSupportedVideoUri(String source) {
        if (source == null || source.trim().isEmpty()) return false;
        Uri uri = Uri.parse(source.trim());
        String scheme = uri.getScheme();
        return "https".equalsIgnoreCase(scheme)
            || "http".equalsIgnoreCase(scheme)
            || "content".equalsIgnoreCase(scheme)
            || "file".equalsIgnoreCase(scheme);
    }

    private static String playbackStateName(int state) {
        switch (state) {
            case Player.STATE_IDLE: return "IDLE";
            case Player.STATE_BUFFERING: return "BUFFERING";
            case Player.STATE_READY: return "READY";
            case Player.STATE_ENDED: return "ENDED";
            default: return "UNKNOWN(" + state + ")";
        }
    }

    private void syncQueueIndex() {
        if (player == null || player.getCurrentMediaItem() == null) return;
        String currentId = player.getCurrentMediaItem().mediaId;
        for (int i = 0; i < queue.length(); i++) {
            JSONObject item = queue.optJSONObject(i);
            if (item != null && currentId.equals(item.optString("id", ""))) {
                queueIndex = i;
                return;
            }
        }
    }

    private boolean isOtherMediaServicePlaying() {
        try {
            return getSharedPreferences("vl_native_music_state", MODE_PRIVATE)
                .getBoolean(KEY_IS_PLAYING, false);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void stopOtherMediaServiceIfActive(String preferencesName, Class<?> serviceClass) {
        try {
            android.content.SharedPreferences otherPrefs = getSharedPreferences(preferencesName, MODE_PRIVATE);
            JSONArray otherQueue = new JSONArray(otherPrefs.getString(KEY_QUEUE, "[]"));
            if (otherQueue.length() == 0) return;

            boolean otherRunning = serviceClass == NativeVideoPlaybackService.class
                ? NativeVideoPlaybackService.isServiceRunning()
                : NativeMusicPlaybackService.isServiceRunning();
            if (!otherRunning) {
                // The saved queue can outlive the Service. Never create a new,
                // empty MediaSessionService just to pause it: that would overwrite
                // the persisted queue with this new instance's empty JSONArray.
                otherPrefs.edit()
                    .putBoolean(KEY_WANTS_PLAY, false)
                    .putBoolean(KEY_IS_PLAYING, false)
                    .apply();
                return;
            }

            Intent pauseIntent = new Intent(this, serviceClass);
            pauseIntent.putExtra("control", "pause");
            pauseIntent.putExtra("byUser", false);
            startService(pauseIntent);
        } catch (Throwable error) {
            Log.w(TAG, "Could not pause previous music session before starting video.", error);
        }
    }

    private void publish(boolean byUser) {
        if (player == null) return;
        syncQueueIndex();
        JSONObject item = queue.optJSONObject(queueIndex);
        JSONObject payload = new JSONObject();
        try {
            boolean active = item != null && player.getMediaItemCount() > 0;
            long position = active ? Math.max(0L, player.getCurrentPosition()) : 0L;
            long duration = active ? player.getDuration() : 0L;
            if (duration == C.TIME_UNSET || duration < 0L) duration = 0L;

            boolean mediaIsPlaying = active && player.isPlaying();
            AudioCoordinator coordinator = AudioCoordinator.getExistingInstance();
            if (coordinator != null) {
                coordinator.setMediaPlayingState(mediaIsPlaying || isOtherMediaServicePlaying());
            }

            payload.put("active", active);
            payload.put("channel", channel);
            payload.put("trackId", active ? item.optString("id", "") : "");
            payload.put("title", active ? item.optString("title", "") : "");
            payload.put("artist", active ? item.optString("artist", "") : "");
            payload.put("audioPreviewUrl", active
                ? item.optString("fullTrackAudioUrl", item.optString("audioPreviewUrl", "")) : "");
            payload.put("playing", active && player.isPlaying());
            payload.put("loading", active && player.getPlaybackState() == Player.STATE_BUFFERING);
            payload.put("wantsPlay", active && player.getPlayWhenReady());
            payload.put("positionMs", position);
            payload.put("durationMs", duration);
            payload.put("volume", player.getVolume() * 100f);
            payload.put("index", queueIndex);
            payload.put("queueJson", queue.toString());
            payload.put("error", lastError);
            payload.put("playbackState", player.getPlaybackState());
            payload.put("playbackStateName", playbackStateName(player.getPlaybackState()));
            payload.put("errorCode", lastError.startsWith("Media3 error ") ? lastError : "");
            payload.put("hasAudioFocus", player.getPlayWhenReady() && player.getPlaybackState() != Player.STATE_IDLE);
            payload.put("byUser", byUser);
            payload.put("stoppedTrackId", byUser ? lastStoppedTrackId : "");
            payload.put("explicitlyStopped", explicitlyStopped);
        } catch (Throwable ignored) {}

        saveState();
        ViLuongBridgePlugin.emitNativeMediaState(payload);
    }

    private void saveState() {
        try {
            boolean active = player != null && player.getMediaItemCount() > 0;
            long position = active ? Math.max(0L, player.getCurrentPosition()) : 0L;
            SharedPreferences.Editor editor = getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putString(KEY_QUEUE, queue.toString())
                .putInt(KEY_INDEX, queueIndex)
                .putLong(KEY_POSITION, position)
                .putFloat(KEY_VOLUME, player == null ? 100f : player.getVolume() * 100f)
                .putBoolean(KEY_WANTS_PLAY, active && player.getPlayWhenReady() && !userPaused)
                .putBoolean(KEY_IS_PLAYING, active && player.isPlaying())
                .putBoolean(KEY_EXPLICITLY_STOPPED, explicitlyStopped)
                .putBoolean(KEY_USER_PAUSED, userPaused)
                .putString(KEY_STOPPED_TRACK_ID, lastStoppedTrackId)
                .putString(KEY_CHANNEL, channel)
                .putInt("playback_state", player == null ? Player.STATE_IDLE : player.getPlaybackState())
                .putString("playback_state_name", player == null ? "IDLE" : playbackStateName(player.getPlaybackState()))
                .putString("last_error", lastError)
                .putLong("duration_ms", player == null ? 0L : Math.max(0L, player.getDuration()));
            editor.apply();
        } catch (Throwable error) {
            Log.w(TAG, "Could not persist Media3 state", error);
        }
    }

    private void saveStoppedTombstone() {
        try {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().clear()
                .putBoolean(KEY_EXPLICITLY_STOPPED, true)
                .putBoolean(KEY_WANTS_PLAY, false)
                .putBoolean(KEY_IS_PLAYING, false)
                .putBoolean(KEY_USER_PAUSED, false)
                .putString(KEY_STOPPED_TRACK_ID, lastStoppedTrackId)
                .putString(KEY_CHANNEL, "video")
                .commit();
        } catch (Throwable error) {
            Log.w(TAG, "Could not save explicit Stop tombstone", error);
        }
    }

    @Override public void onTaskRemoved(@Nullable Intent rootIntent) {
        Log.w(TAG, "MEDIA3_LIFECYCLE onTaskRemoved channel=" + channel
            + " state=" + (player == null ? "null" : playbackStateName(player.getPlaybackState()))
            + " isPlaying=" + (player != null && player.isPlaying()));
        // Keep the single Media3 session alive when the app task is dismissed.
        // This is required for direct-video audio to continue in the background
        // and for Android's lock-screen media controls to remain attached to the
        // active session. Explicit Stop/Back still clears playback through the
        // normal transport-control path; process-death policy remains non-sticky.
        super.onTaskRemoved(rootIntent);
    }

    @Override public void onDestroy() {
        Log.w(TAG, "MEDIA3_LIFECYCLE onDestroy channel=" + channel
            + " state=" + (player == null ? "null" : playbackStateName(player.getPlaybackState()))
            + " isPlaying=" + (player != null && player.isPlaying()));
        mainHandler.removeCallbacks(progressTicker);
        AudioCoordinator coordinator = AudioCoordinator.getExistingInstance();
        ExoPlayer oldPlayer = player;
        player = null;
        if (oldPlayer != null) {
            try { oldPlayer.pause(); }
            catch (Throwable error) { Log.w(TAG, "Media3 pause during destroy failed", error); }
            try { oldPlayer.setPlayWhenReady(false); }
            catch (Throwable error) { Log.w(TAG, "Media3 playWhenReady reset during destroy failed", error); }
            try { oldPlayer.removeListener(playerListener); }
            catch (Throwable error) { Log.w(TAG, "Media3 listener removal failed", error); }
            try { oldPlayer.release(); }
            catch (Throwable error) { Log.w(TAG, "Media3 release failed", error); }
        }
        if (mediaSession != null) {
            try { mediaSession.release(); } catch (Throwable ignored) {}
            mediaSession = null;
        }
        // Destroyed services never persist an autoplay request for the next boot.
        try {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putBoolean(KEY_WANTS_PLAY, false)
                .putBoolean(KEY_IS_PLAYING, false)
                .apply();
        } catch (Throwable ignored) {}
        if (coordinator != null) coordinator.setMediaPlayingState(isOtherMediaServicePlaying());
        serviceRunning = false;
        super.onDestroy();
    }

}
