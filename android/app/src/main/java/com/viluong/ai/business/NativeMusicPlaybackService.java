package com.viluong.ai.business;

import android.content.Intent;
import android.content.Context;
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
import androidx.media3.common.text.CueGroup;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * The one native Media3 playback owner for direct audio/video streams.
 *
 * Authorized full-track audio URLs and direct MP4/HLS/DASH video URLs enter this service.
 * Preview URLs and YouTube watch IDs are never accepted as full-song audio sources.
 * The separate video UI may still use YouTube's official IFrame for video playback.
 *
 * No queue is auto-resumed after process death. A stale persisted queue must
 * never resurrect audio behind the user's back ("ghost music").
 */
@UnstableApi
public final class NativeMusicPlaybackService extends MediaSessionService {
    private static final String TAG = "VLMedia3Service";
    private static final String PREFS = "vl_native_music_state";
    private static final String ACTION_START = "vl.music.START";
    private static final String ACTION_START_VIDEO = "vl.media.START_VIDEO";
    private static final String ACTION_TRANSLATION_SETTINGS = "vl.media.TRANSLATION_SETTINGS";
    private static final String TRANSLATION_PREFS = "vl_video_translation";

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
    private String channel = "music";
    private String lastError = "";
    private String lastStoppedTrackId = "";
    private boolean explicitlyStopped = false;
    private boolean userPaused = false;
    private boolean appDucked = false;
    private boolean publishByUser = false;
    private NativeVideoTranslationEngine videoTranslationEngine;
    private NativeVideoPcmTapAudioProcessor videoPcmTap;
    private boolean subtitleTranslationEnabled = false;
    private float originalVideoVolume = 1f;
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
            lastError = "Playback error: " + String.valueOf(error.getMessage());
            userPaused = true;
            Log.e(TAG, "Media3 playback failed: " + lastError, error);
            publish(false);
        }

        @Override public void onCues(CueGroup cueGroup) {
            if (!"video".equals(channel) || !subtitleTranslationEnabled || videoTranslationEngine == null) return;
            boolean receivedText = false;
            for (androidx.media3.common.text.Cue cue : cueGroup.cues) {
                if (cue.text != null && !cue.text.toString().trim().isEmpty()) {
                    receivedText = true;
                    videoTranslationEngine.onSubtitleCue(cue.text.toString());
                }
            }
            if (receivedText) videoTranslationEngine.setAsrEnabled(false);
        }

        @Override public void onTracksChanged(androidx.media3.common.Tracks tracks) {
            if (videoTranslationEngine == null || !"video".equals(channel) || !subtitleTranslationEnabled) return;
            boolean hasSelectedTextTrack = false;
            for (androidx.media3.common.Tracks.Group group : tracks.getGroups()) {
                if (group.getType() != C.TRACK_TYPE_TEXT) continue;
                for (int i = 0; i < group.length; i++) {
                    if (group.isTrackSupported(i) && group.isTrackSelected(i)) {
                        hasSelectedTextTrack = true;
                        break;
                    }
                }
                if (hasSelectedTextTrack) break;
            }
            videoTranslationEngine.setAsrEnabled(!hasSelectedTextTrack);
        }

        @Override public void onIsPlayingChanged(boolean isPlaying) {
            if (!isPlaying && "video".equals(channel) && videoTranslationEngine != null) {
                videoTranslationEngine.flushAsrAudio();
            }
        }

        @Override public void onEvents(Player ignored, Player.Events events) {
            publish(false);
        }
    };

    @Override public void onCreate() {
        super.onCreate();
        // Media3 is the exclusive system MediaSession owner for native direct streams.
        AiForegroundService.setMedia3SessionOwner(this, true);
        android.content.SharedPreferences translationPrefs = getSharedPreferences(TRANSLATION_PREFS, MODE_PRIVATE);
        subtitleTranslationEnabled = translationPrefs.getBoolean("enabled", false);
        originalVideoVolume = Math.max(0f, Math.min(1f, translationPrefs.getFloat("original_volume", 1f)));
        videoTranslationEngine = new NativeVideoTranslationEngine(this);
        videoTranslationEngine.configure(subtitleTranslationEnabled, translationPrefs.getFloat("translated_volume", 1f));
        trackSelector = new DefaultTrackSelector(this);
        trackSelector.setParameters(trackSelector.buildUponParameters()
            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
            .setSelectUndeterminedTextLanguage(true));
        videoPcmTap = new NativeVideoPcmTapAudioProcessor(pcm16 -> {
            NativeVideoTranslationEngine engine = videoTranslationEngine;
            if (engine != null && "video".equals(channel)) engine.onAudioPcm16Mono(pcm16);
        });
        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(this) {
            @Override
            protected AudioSink buildAudioSink(
                Context context,
                boolean enableFloatOutput,
                boolean enableAudioTrackPlaybackParams,
                boolean enableOffload
            ) {
                return new DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioOutputPlaybackParameters(enableAudioTrackPlaybackParams)
                    .setOffloadMode(DefaultAudioSink.OFFLOAD_MODE_DISABLED)
                    .setAudioProcessors(new AudioProcessor[] { videoPcmTap })
                    .build();
            }
        };
        player = new ExoPlayer.Builder(this, renderersFactory)
            .setTrackSelector(trackSelector)
            .build();

        // ExoPlayer owns Android Audio Focus. Pause/Stop clears playWhenReady,
        // which releases focus; focus loss/ducking is handled by Media3 itself.
        AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build();
        player.setAudioAttributes(attributes, true);
        player.setHandleAudioBecomingNoisy(true);
        player.addListener(playerListener);

        androidx.media3.session.SessionCommand stopCommand =
            new androidx.media3.session.SessionCommand("vl.media.STOP", new android.os.Bundle());
        androidx.media3.session.CommandButton stopButton =
            new androidx.media3.session.CommandButton.Builder(androidx.media3.session.CommandButton.ICON_STOP)
                .setDisplayName("Dừng")
                .setSessionCommand(stopCommand)
                .setSlots(new int[] { androidx.media3.session.CommandButton.SLOT_BACK })
                .build();
        mediaSession = new MediaSession.Builder(this, player)
            .setCallback(new MediaSession.Callback() {
                @Override public com.google.common.util.concurrent.ListenableFuture<MediaSession.ConnectionResult>
                onConnectAsync(MediaSession session, MediaSession.ControllerInfo controller) {
                    androidx.media3.session.SessionCommands commands =
                        MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS.buildUpon()
                            .add(stopCommand)
                            .build();
                    Player.Commands playerCommands =
                        MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS.buildUpon()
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
                    if ("vl.media.STOP".equals(command.customAction)) {
                        stopAndClear(true);
                        return com.google.common.util.concurrent.Futures.immediateFuture(
                            new androidx.media3.session.SessionResult(androidx.media3.session.SessionResult.RESULT_SUCCESS));
                    }
                    return com.google.common.util.concurrent.Futures.immediateFuture(
                        new androidx.media3.session.SessionResult(androidx.media3.session.SessionResult.RESULT_ERROR_NOT_SUPPORTED));
                }
            })
            .setMediaButtonPreferences(java.util.Collections.singletonList(stopButton))
            .setSessionActivity(PendingIntent.getActivity(
                this,
                701,
                NativeWakeRouter.appIntent(this),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
            .build();
        mainHandler.postDelayed(progressTicker, 1000L);
    }

    @Nullable
    @Override public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        if (intent == null) {
            // Do not restore or auto-play a stale queue after Android recreates
            // this process. MediaSessionService may reconnect an empty session.
            Log.i(TAG, "Null restart intent; refusing to resurrect saved playback.");
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        // The superclass must receive media-button intents before our custom
        // service commands so notification/headset actions are never mistaken for Pause.
        if (Intent.ACTION_MEDIA_BUTTON.equals(action)) {
            return super.onStartCommand(intent, flags, startId);
        }

        try {
            if ("vl.media.OPEN_LOCAL".equals(action)) {
                startLocalMedia(intent);
            } else if (ACTION_START.equals(action)) {
                startMusicQueue(intent);
            } else if (ACTION_START_VIDEO.equals(action)) {
                startDirectVideo(intent);
            } else if (ACTION_TRANSLATION_SETTINGS.equals(action)) {
                applyTranslationSettings(intent);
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
            stopAndClear(false);
            publish(false);
        }

        // Keep MediaSessionService's notification/foreground lifecycle active.
        // We choose START_NOT_STICKY only for a null restart intent above so a
        // process death cannot resurrect a previous track.
        return super.onStartCommand(intent, flags, startId);
    }

    private void applyTranslationSettings(Intent intent) {
        subtitleTranslationEnabled = intent.getBooleanExtra("enabled", subtitleTranslationEnabled);
        originalVideoVolume = Math.max(0f, Math.min(1f,
            intent.getFloatExtra("originalVolume", originalVideoVolume)));
        float translatedVolume = Math.max(0f, Math.min(1f,
            intent.getFloatExtra("translatedVolume", 1f)));
        getSharedPreferences(TRANSLATION_PREFS, MODE_PRIVATE).edit()
            .putBoolean("enabled", subtitleTranslationEnabled)
            .putFloat("original_volume", originalVideoVolume)
            .putFloat("translated_volume", translatedVolume)
            .apply();
        if (player != null && "video".equals(channel)) {
            player.setVolume(appDucked ? originalVideoVolume * 0.2f : originalVideoVolume);
        }
        if (videoPcmTap != null) videoPcmTap.setCaptureEnabled(subtitleTranslationEnabled && "video".equals(channel));
        if (videoTranslationEngine != null) {
            videoTranslationEngine.configure(subtitleTranslationEnabled, translatedVolume);
            if (player != null && "video".equals(channel)) playerListener.onTracksChanged(player.getCurrentTracks());
        }
        if (!subtitleTranslationEnabled && videoTranslationEngine != null) {
            videoTranslationEngine.stopVoice();
        }
    }

    private void startMusicQueue(Intent intent) throws Exception {
        JSONArray incoming = new JSONArray(intent.getStringExtra("tracksJson") == null
            ? "[]" : intent.getStringExtra("tracksJson"));
        List<MediaItem> mediaItems = new ArrayList<>();
        JSONArray accepted = new JSONArray();

        for (int i = 0; i < incoming.length(); i++) {
            JSONObject item = incoming.optJSONObject(i);
            if (item == null) continue;
            String fullTrackUrl = item.optString("fullTrackAudioUrl", "").trim();
            String previewUrl = item.optString("audioPreviewUrl", "").trim();
            long durationSec = item.optLong("durationSec", 0L);
            // Full tracks require the explicit full-track field and plausible duration.
            // Preview URLs are accepted only as previews and are never promoted to full tracks.
            boolean isFullTrack = isHttpUrl(fullTrackUrl) && durationSec >= 60L;
            boolean isPreview = !isFullTrack && isHttpUrl(previewUrl);
            if (!isFullTrack && !isPreview) continue;
            String url = isFullTrack ? fullTrackUrl : previewUrl;

            String id = item.optString("id", "track-" + i);
            String title = item.optString("title", "Âm thanh");
            String artist = item.optString("artist", "Vĩ Lương Business");
            MediaMetadata.Builder metadataBuilder = new MediaMetadata.Builder()
                .setTitle(title)
                .setArtist(artist)
                .setAlbumTitle("Vĩ Lương Business");
            if (isPreview) metadataBuilder.setSubtitle("Bản nghe thử");
            MediaMetadata metadata = metadataBuilder.build();

            mediaItems.add(new MediaItem.Builder()
                .setMediaId(id)
                .setUri(Uri.parse(url))
                .setMediaMetadata(metadata)
                .build());
            accepted.put(new JSONObject(item.toString()));
        }

        if (mediaItems.isEmpty()) {
            throw new IllegalArgumentException("Danh sách không có URL âm thanh HTTP/HTTPS hợp lệ.");
        }

        int requestedIndex = intent.getIntExtra("startIndex", 0);
        queueIndex = Math.max(0, Math.min(mediaItems.size() - 1, requestedIndex));
        float requestedVolumePercent = intent.getFloatExtra("volume", 100f);
        replaceQueue(accepted, mediaItems, queueIndex, "music", true);
        player.setVolume(normalizeVolumePercent(requestedVolumePercent));
        originalVideoVolume = player.getVolume();
        saveState();
        publish(false);
    }

    /**
     * Plays an audio/video document selected in Android's file manager.
     * Access is limited to the content URI permission granted by the caller.
     */
    private void startLocalMedia(Intent intent) throws Exception {
        Uri uri = intent.getData();
        if (uri == null) throw new IllegalArgumentException("Không nhận được đường dẫn tệp.");

        String mimeType = intent.getType();
        if (mimeType == null || mimeType.trim().isEmpty()) {
            mimeType = getContentResolver().getType(uri);
        }
        if (mimeType == null || (!mimeType.startsWith("video/") && !mimeType.startsWith("audio/"))) {
            throw new IllegalArgumentException("Định dạng tệp không được hỗ trợ.");
        }

        String displayName = "Tệp trên điện thoại";
        android.database.Cursor cursor = null;
        try {
            cursor = getContentResolver().query(
                uri,
                new String[] { android.provider.OpenableColumns.DISPLAY_NAME },
                null, null, null
            );
            if (cursor != null && cursor.moveToFirst()) {
                int nameIndex = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                if (nameIndex >= 0) {
                    String queriedName = cursor.getString(nameIndex);
                    if (queriedName != null && !queriedName.trim().isEmpty()) displayName = queriedName;
                }
            }
        } catch (Throwable error) {
            Log.w(TAG, "Could not read local media display name", error);
        } finally {
            if (cursor != null) cursor.close();
        }

        MediaMetadata metadata = new MediaMetadata.Builder()
            .setTitle(displayName)
            .setArtist("Bộ nhớ điện thoại")
            .setAlbumTitle("Vĩ Lương Business")
            .build();
        MediaItem mediaItem = new MediaItem.Builder()
            .setMediaId("local-" + android.os.SystemClock.elapsedRealtime())
            .setUri(uri)
            .setMimeType(mimeType)
            .setMediaMetadata(metadata)
            .build();

        JSONArray localQueue = new JSONArray();
        JSONObject queueEntry = new JSONObject();
        queueEntry.put("id", mediaItem.mediaId);
        queueEntry.put("title", displayName);
        queueEntry.put("mimeType", mimeType);
        queueEntry.put("localUri", uri.toString());
        localQueue.put(queueEntry);

        replaceQueue(
            localQueue,
            java.util.Collections.singletonList(mediaItem),
            0,
            mimeType.startsWith("video/") ? "video" : "music",
            true
        );
    }

    private void startDirectVideo(Intent intent) throws Exception {
        String url = intent.getStringExtra("url");
        if (!NativeDirectVideoSource.isAllowedHttpUrl(url)) {
            throw new IllegalArgumentException("Video cần URL HTTP/HTTPS trực tiếp hợp lệ (MP4, HLS hoặc DASH).");
        }
        String title = intent.getStringExtra("title");
        String artist = intent.getStringExtra("artist");
        String mimeType = NativeDirectVideoSource.resolveMimeType(url, intent.getStringExtra("mimeType"));

        JSONObject item = new JSONObject();
        item.put("id", "direct-video-" + android.os.SystemClock.elapsedRealtime());
        item.put("title", title == null ? "Video" : title);
        item.put("artist", artist == null ? "Vĩ Lương Business" : artist);
        item.put("audioPreviewUrl", url);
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
            .setUri(Uri.parse(url))
            .setMediaMetadata(metadata);
        if (mimeType != null && !mimeType.trim().isEmpty()) {
            mediaItem.setMimeType(mimeType.trim());
        }

        List<MediaItem> items = new ArrayList<>();
        items.add(mediaItem.build());
        if (videoTranslationEngine != null) videoTranslationEngine.resetForNewVideo();
        replaceQueue(singleQueue, items, 0, "video", true);
        player.setVolume(appDucked ? originalVideoVolume * 0.2f : originalVideoVolume);
        if (subtitleTranslationEnabled && videoTranslationEngine != null) {
            playerListener.onTracksChanged(player.getCurrentTracks());
        }
    }

    private void replaceQueue(JSONArray newQueue, List<MediaItem> mediaItems,
                              int startIndex, String newChannel, boolean play) {
        explicitlyStopped = false;
        userPaused = false;
        appDucked = false;
        publishByUser = false;
        lastError = "";
        lastStoppedTrackId = "";
        channel = newChannel;
        if (videoPcmTap != null) videoPcmTap.setCaptureEnabled(subtitleTranslationEnabled && "video".equals(newChannel));
        queueIndex = startIndex;

        while (queue.length() > 0) queue.remove(queue.length() - 1);
        for (int i = 0; i < newQueue.length(); i++) {
            queue.put(newQueue.opt(i));
        }

        // Release the previous source before attaching the new one. Each
        // teardown step is isolated so an OEM state exception cannot skip clear.
        clearPlayerSafely(false);
        AudioAttributes sourceAttributes = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType("video".equals(newChannel)
                ? C.AUDIO_CONTENT_TYPE_MOVIE : C.AUDIO_CONTENT_TYPE_MUSIC)
            .build();
        player.setAudioAttributes(sourceAttributes, true);
        player.setVolume(1f);
        player.setMediaItems(mediaItems, startIndex, 0L);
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
        if (player == null) return;
        if (action == null) action = "pause";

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
                float nextVolume = normalizeVolumePercent(requestedVolume);
                if ("video".equals(channel)) originalVideoVolume = nextVolume;
                player.setVolume(appDucked ? nextVolume * 0.2f : nextVolume);
                break;
            case "duck":
                appDucked = true;
                player.setVolume(("video".equals(channel) ? originalVideoVolume : 1f) * 0.2f);
                break;
            case "unduck":
                appDucked = false;
                player.setVolume("video".equals(channel) ? originalVideoVolume : 1f);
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
        if (videoPcmTap != null) videoPcmTap.setCaptureEnabled(false);
        if (videoTranslationEngine != null) {
            videoTranslationEngine.setAsrEnabled(false);
            videoTranslationEngine.stopVoice();
        }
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

    private static boolean isHttpUrl(String url) {
        return NativeDirectVideoSource.isAllowedHttpUrl(url);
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

            payload.put("active", active);
            payload.put("channel", channel);
            payload.put("trackId", active ? item.optString("id", "") : "");
            payload.put("title", active ? item.optString("title", "") : "");
            payload.put("artist", active ? item.optString("artist", "") : "");
            payload.put("audioPreviewUrl", active ? (item.optString("fullTrackAudioUrl", "").isEmpty() ? item.optString("audioPreviewUrl", "") : item.optString("fullTrackAudioUrl", "")) : "");
            payload.put("playing", active && player.isPlaying());
            payload.put("loading", active && player.getPlaybackState() == Player.STATE_BUFFERING);
            payload.put("wantsPlay", active && player.getPlayWhenReady());
            payload.put("positionMs", position);
            payload.put("durationMs", duration);
            payload.put("volume", player.getVolume() * 100f);
            payload.put("index", queueIndex);
            payload.put("queueJson", queue.toString());
            payload.put("error", lastError);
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
                .putString(KEY_CHANNEL, channel);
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
                .putString(KEY_CHANNEL, "music")
                .commit();
        } catch (Throwable error) {
            Log.w(TAG, "Could not save explicit Stop tombstone", error);
        }
    }

    @Override public void onTaskRemoved(@Nullable Intent rootIntent) {
        // Keep both music and direct-video playback owned by MediaSessionService
        // when the task is swiped from Recents. The Activity surface is already
        // detached by onStop(); the active MediaSession remains controllable from
        // the system media notification/lock screen. Explicit Stop still clears it.
        super.onTaskRemoved(rootIntent);
    }

    @Override public void onDestroy() {
        mainHandler.removeCallbacks(progressTicker);
        if (videoTranslationEngine != null) {
            videoTranslationEngine.release();
            videoTranslationEngine = null;
        }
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
        // Release exclusive ownership so browser/YouTube playback may publish its legacy session.
        AiForegroundService.setMedia3SessionOwner(this, false);
        super.onDestroy();
    }

}
