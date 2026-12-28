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

/**
 * Shared Quick Settings control for notification reading and hourly announcements.
 * It never toggles the independent voice assistant or Assistant Work.
 */
@TargetApi(Build.VERSION_CODES.N)
public class NotificationReaderTileService extends TileService {

    private static final String TAG = "NotifReaderTile";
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

    @Override
    public void onClick() {
        super.onClick();

        boolean nextEnabled =
                !NotificationReaderService.isReaderEnabled(this);

        // OFF must always be available, even if Notification Access was revoked.
        if (!nextEnabled) {
            NotificationReaderService.setReaderEnabled(
                    this,
                    false,
                    REASON_TILE
            );
            Log.i(TAG, "Shared notification + hourly reader changed: OFF");
            syncTileState();
            return;
        }

        boolean permissionGranted =
                NotificationReaderService.isNotificationAccessGranted(this);

        if (!permissionGranted) {
            // Preserve the user's intent: hourly announcements turn ON now;
            // Notification Access is requested separately for incoming messages.
            NotificationReaderService.setReaderEnabled(
                    this,
                    true,
                    REASON_PERMISSION
            );
            openNotificationAccessSettings();
            syncTileState();
            return;
        }

        NotificationReaderService.setReaderEnabled(
                this,
                nextEnabled,
                REASON_TILE
        );

        if (nextEnabled && !NotificationReaderService.isListenerConnected()) {
            NotificationReaderService.ensureRebindIfPermitted(this);
        }

        Log.i(TAG, "Shared notification + hourly reader changed: "
                + (nextEnabled ? "ON" : "OFF"));

        syncTileState();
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
