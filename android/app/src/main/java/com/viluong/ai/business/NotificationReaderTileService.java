package com.viluong.ai.business;

import android.annotation.TargetApi;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.provider.Settings;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import android.util.Log;
import android.os.Handler;
import android.os.Looper;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Shared Quick Settings control for notification reading and hourly announcements.
 * It never toggles the independent voice assistant or Assistant Work.
 */
@TargetApi(Build.VERSION_CODES.N)
public class NotificationReaderTileService extends TileService {

    private static final String TAG = "NotifReaderTile";
    private static final ExecutorService TILE_EXECUTOR = Executors.newSingleThreadExecutor();
    private static volatile Boolean pendingTileState;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static final int REQUEST_SETTINGS = 3022;

    private static final String REASON_PERMISSION =
            "quick_tile_notification_permission_requested";
    private static final String REASON_TILE =
            "quick_tile_notification_reader";

    public static void requestTileSync(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            return;
        }

        try {
            Context app = context.getApplicationContext();
            if (app == null) app = context;

            TileService.requestListeningState(
                    app,
                    new ComponentName(app, NotificationReaderTileService.class)
            );
        } catch (Throwable error) {
            Log.w(TAG, "requestListeningState failed", error);
        }
    }

    private void syncTileState() {
        try {
            Tile tile = getQsTile();
            if (tile == null) return;

            boolean permissionGranted =
                    NotificationReaderService.isNotificationAccessGranted(this);
            boolean listenerConnected =
                    NotificationReaderService.isListenerConnected();
            boolean readerEnabled =
                    NotificationReaderService.isReaderEnabled(this);

            tile.setLabel("Đọc tin + giờ");
            tile.setIcon(Icon.createWithResource(
                    this,
                    R.drawable.ic_tile_notification
            ));

            // The shared switch also controls the hourly clock, which does not
            // require Notification Access or a connected NotificationListener.
            boolean active = readerEnabled;

            tile.setState(active ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                if (!permissionGranted) {
                    tile.setSubtitle("Bật giờ tự động · chạm để cấp quyền đọc thông báo");
                } else if (!listenerConnected) {
                    tile.setSubtitle("Đọc giờ đang bật · chờ kết nối thông báo");
                } else if (!readerEnabled) {
                    tile.setSubtitle("Đang tắt đọc thông báo và đọc giờ");
                } else {
                    tile.setSubtitle("Đang bật đọc thông báo và đọc giờ");
                }
            }

            tile.updateTile();

            Log.i(TAG, "TILE_SYNC permission=" + permissionGranted
                    + " connected=" + listenerConnected
                    + " enabled=" + readerEnabled
                    + " active=" + active);
        } catch (Throwable error) {
            Log.e(TAG, "syncTileState failed", error);
        }
    }

    @Override
    public void onTileAdded() {
        super.onTileAdded();
        syncTileState();
    }

    @Override
    public void onStartListening() {
        super.onStartListening();

        if (NotificationReaderService.isNotificationAccessGranted(this)
                && NotificationReaderService.isReaderEnabled(this)
                && !NotificationReaderService.isListenerConnected()) {
            NotificationReaderService.ensureRebindIfPermitted(this);
        }

        syncTileState();
    }

    private void showOptimisticState(boolean enabled, String subtitle) {
        Tile tile = getQsTile();
        if (tile == null) return;
        tile.setState(enabled ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) tile.setSubtitle(subtitle);
        tile.updateTile();
    }

    @Override
    public void onClick() {
        super.onClick();

        boolean current = pendingTileState != null
                ? pendingTileState
                : NotificationReaderService.isReaderEnabled(this);
        boolean nextEnabled = !current;
        pendingTileState = nextEnabled;

        boolean permissionGranted =
                NotificationReaderService.isNotificationAccessGranted(this);

        showOptimisticState(
                nextEnabled,
                nextEnabled
                        ? (permissionGranted ? "Đang bật đọc thông báo..." : "Đang bật giờ · cần cấp quyền đọc tin")
                        : "Đang tắt đọc thông báo..."
        );

        TILE_EXECUTOR.execute(() -> {
            if (!nextEnabled) {
                NotificationReaderService.setReaderEnabled(this, false, REASON_TILE);
            } else if (!permissionGranted) {
                NotificationReaderService.setReaderEnabled(this, true, REASON_PERMISSION);
                mainHandler.post(this::openNotificationAccessSettings);
            } else {
                NotificationReaderService.setReaderEnabled(this, true, REASON_TILE);
                if (!NotificationReaderService.isListenerConnected()) {
                    NotificationReaderService.ensureRebindIfPermitted(this);
                }
            }

            synchronized (NotificationReaderTileService.class) {
                if (pendingTileState != null && pendingTileState == nextEnabled) {
                    pendingTileState = null;
                }
            }
            NotificationReaderTileService.requestTileSync(getApplicationContext());
            Log.i(TAG, "Shared notification + hourly reader changed: " + (nextEnabled ? "ON" : "OFF"));
        });
    }

    private void openNotificationAccessSettings() {
        Intent intent = new Intent(
                Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                PendingIntent pendingIntent = PendingIntent.getActivity(
                        this,
                        REQUEST_SETTINGS,
                        intent,
                        PendingIntent.FLAG_UPDATE_CURRENT
                                | PendingIntent.FLAG_IMMUTABLE
                );
                startActivityAndCollapse(pendingIntent);
            } else {
                startActivityAndCollapse(intent);
            }
        } catch (Throwable error) {
            Log.w(TAG, "startActivityAndCollapse failed; opening Settings directly", error);
            try {
                startActivity(new Intent(
                        Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (Throwable fallbackError) {
                Log.e(TAG, "Cannot open Notification Access settings", fallbackError);
            }
        }
    }
}
