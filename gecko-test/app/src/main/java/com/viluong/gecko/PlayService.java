package com.viluong.gecko;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import org.mozilla.geckoview.MediaSession as GeckoMediaSession;

public final class PlayService extends Service {
    private static final String CHANNEL_ID = "gecko_media_probe";
    private static final int NOTIFICATION_ID = 41;
    private static volatile PlayService instance;

    private static volatile org.mozilla.geckoview.MediaSession geckoSession;
    private static volatile String title = "Đang phát media";
    private static volatile String artist = "";
    private static volatile String album = "";
    private static volatile boolean playing;
    private static volatile long positionMs;
    private static volatile long durationMs;

    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;

    public interface MediaObserver { void onMediaStateChanged(); }

    public static void setMediaSession(org.mozilla.geckoview.MediaSession media) {
        geckoSession = media;
        refresh();
    }

    public static void clearMediaSession(org.mozilla.geckoview.MediaSession media) {
        if (geckoSession == media) {
            geckoSession = null;
            playing = false;
            refresh();
        }
    }

    public static void setPlayback(boolean isPlaying) {
        playing = isPlaying;
        refresh();
    }

    public static void updateMetadata(String newTitle, String newArtist, String newAlbum) {
        if (newTitle != null && !newTitle.trim().isEmpty()) title = newTitle;
        artist = newArtist == null ? "" : newArtist;
        album = newAlbum == null ? "" : newAlbum;
        refresh();
    }

    public static void updatePosition(long position, long duration) {
        positionMs = Math.max(0L, position);
        durationMs = Math.max(0L, duration);
        refresh();
    }

    private static void refresh() {
        PlayService current = instance;
        if (current != null) current.updateNotificationAndSession();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL_ID, "Gecko phát media", NotificationManager.IMPORTANCE_LOW));

        PowerManager power = getSystemService(PowerManager.class);
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "GeckoProbe:MediaPlayback");
        wakeLock.setReferenceCounted(false);

        mediaSession = new MediaSession(this, "GeckoMediaProbe");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() {
                org.mozilla.geckoview.MediaSession media = geckoSession;
                if (media != null) media.play();
            }
            @Override public void onPause() {
                org.mozilla.geckoview.MediaSession media = geckoSession;
                if (media != null) media.pause();
            }
            @Override public void onSeekTo(long ms) {
                org.mozilla.geckoview.MediaSession media = geckoSession;
                if (media != null) media.seekTo(ms / 1000.0, false);
            }
        });
        mediaSession.setActive(true);
        instance = this;
    }

    private void updateNotificationAndSession() {
        if (mediaSession == null) return;

        mediaSession.setMetadata(new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, album)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs)
                .build());

        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SEEK_TO;
        mediaSession.setPlaybackState(new PlaybackState.Builder()
                .setActions(actions)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        positionMs, playing ? 1.0f : 0.0f)
                .build());

        if (playing) {
            if (!wakeLock.isHeld()) wakeLock.acquire(4L * 60L * 60L * 1000L);
        } else if (wakeLock.isHeld()) {
            wakeLock.release();
        }

        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Notification notification = new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(title)
                .setContentText(artist.isEmpty() ? "GeckoView đang phát" : artist)
                .setContentIntent(contentIntent)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setOngoing(playing)
                .setStyle(new Notification.MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1))
                .addAction(new Notification.Action.Builder(
                        android.R.drawable.ic_media_pause, "Tạm dừng",
                        commandIntent("pause")).build())
                .addAction(new Notification.Action.Builder(
                        android.R.drawable.ic_media_play, "Phát",
                        commandIntent("play")).build())
                .build();

        startForeground(NOTIFICATION_ID, notification);
    }

    private PendingIntent commandIntent(String action) {
        Intent intent = new Intent(this, PlayService.class).setAction(action);
        return PendingIntent.getService(this, action.hashCode(), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && intent.getAction() != null) {
            org.mozilla.geckoview.MediaSession media = geckoSession;
            if (media != null) {
                if ("play".equals(intent.getAction())) media.play();
                else if ("pause".equals(intent.getAction())) media.pause();
            }
        }
        updateNotificationAndSession();
        return START_NOT_STICKY;
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        instance = null;
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        super.onDestroy();
    }
}
