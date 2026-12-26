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
 * Independent Quick Settings control for the notification reader.
 * It never toggles the voice assistant or Assistant Work.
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

            tile.setLabel("Đọc thông báo");
            tile.setIcon(Icon.createWithResource(
                    this,
                    R.drawable.ic_tile_notification
            ));

            boolean active =
                    permissionGranted && listenerConnected && readerEnabled;

            tile.setState(active ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                if (!permissionGranted) {
                    tile.setSubtitle("Chạm để cấp quyền Notification Access");
                } else if (!listenerConnected) {
                    tile.setSubtitle("Đang chờ kết nối dịch vụ");
                } else if (!readerEnabled) {
                    tile.setSubtitle("Đang tắt đọc thông báo");
                } else {
                    tile.setSubtitle("Đang đọc thông báo");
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

        boolean permissionGranted =
                NotificationReaderService.isNotificationAccessGranted(this);

        if (!permissionGranted) {
            // Preserve the user's intent to enable the reader after permission grant.
            NotificationReaderService.setReaderEnabled(
                    this,
                    true,
                    REASON_PERMISSION
            );
            openNotificationAccessSettings();
            syncTileState();
            return;
        }

        boolean nextEnabled =
                !NotificationReaderService.isReaderEnabled(this);

        NotificationReaderService.setReaderEnabled(
                this,
                nextEnabled,
                REASON_TILE
        );

        if (nextEnabled && !NotificationReaderService.isListenerConnected()) {
            NotificationReaderService.ensureRebindIfPermitted(this);
        }

        Log.i(TAG, "Notification reader changed: "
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
