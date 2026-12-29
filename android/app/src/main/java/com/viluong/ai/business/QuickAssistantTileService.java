package com.viluong.ai.business;

import android.Manifest;
import android.annotation.TargetApi;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;
import android.util.Log;
import android.os.Handler;
import android.os.Looper;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Android System Quick Settings Tile ("OK Trợ lý AI").
 * Two-way synchronized with AiForegroundService and the WebView UI:
 *  - Tapping when active turns Background Assistant OFF immediately (stops wake AudioRecord/KWS,
 *    downgrades FGS away from microphone, keeps NotificationReaderService 100% independent).
 *  - Tapping when inactive turns Background Assistant ON immediately (or opens MainActivity only
 *    when mic permission is missing or Android 14+ blocks FGS microphone from background).
 *  - Reflecting real status: STATE_ACTIVE, STATE_INACTIVE, or STATE_UNAVAILABLE if RECORD_AUDIO
 *    is missing or assistant master switch is disabled.
 */
@TargetApi(Build.VERSION_CODES.N)
public class QuickAssistantTileService extends TileService {
    private static final String TAG = "QuickAssistantTile";
    private static final ExecutorService TILE_EXECUTOR = Executors.newSingleThreadExecutor();
    private static volatile Boolean pendingTileState;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    public static void requestTileSync(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        try {
            Context appCtx = context.getApplicationContext();
            TileService.requestListeningState(
                appCtx,
                new ComponentName(appCtx, QuickAssistantTileService.class)
            );
        } catch (Throwable t) {
            Log.w(TAG, "requestListeningState warning: " + t.getMessage());
        }
    }

    private void syncTileState() {
        Tile tile = getQsTile();
        if (tile == null) return;

        AiForegroundService.loadConfig(this);
        boolean hasMic = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        boolean masterOn = AiForegroundService.assistantMasterEnabled;
        boolean bgWakeToggle = AiForegroundService.isBackgroundAssistantToggleActive();
        boolean waitingActually = AiForegroundService.isWaitingForWakeWordNow(this);

        tile.setLabel(getString(R.string.quick_tile_label));
        tile.setIcon(Icon.createWithResource(this, android.R.drawable.ic_btn_speak_now));

        if (!masterOn) {
            tile.setState(Tile.STATE_UNAVAILABLE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                tile.setSubtitle("Trợ lý đang tắt");
            }
        } else if (!hasMic) {
            tile.setState(bgWakeToggle ? Tile.STATE_UNAVAILABLE : Tile.STATE_INACTIVE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                tile.setSubtitle("Cần cấp quyền Mic");
            }
        } else if (bgWakeToggle) {
            tile.setState(Tile.STATE_ACTIVE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                if (AiForegroundService.inPocketPaused) {
                    tile.setSubtitle("Nghỉ trong túi");
                } else if (waitingActually) {
                    tile.setSubtitle("Đang chờ câu gọi");
                } else {
                    tile.setSubtitle("Đang bật nền");
                }
            }
        } else {
            tile.setState(Tile.STATE_INACTIVE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                tile.setSubtitle("Mic nền đang tắt");
            }
        }
        tile.updateTile();
    }

    @Override
    public void onTileAdded() {
        super.onTileAdded();
        syncTileState();
    }

    @Override
    public void onStartListening() {
        super.onStartListening();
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
        AiForegroundService.loadConfig(this);
        boolean hasMic = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;

        if (!hasMic) {
            pendingTileState = true;
            Tile tile = getQsTile();
            if (tile != null) {
                tile.setState(Tile.STATE_UNAVAILABLE);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) tile.setSubtitle("Cần cấp quyền Mic");
                tile.updateTile();
            }
            TILE_EXECUTOR.execute(() -> {
                AiForegroundService.setBackgroundAssistantEnabled(getApplicationContext(), true, "quick_tile_need_mic_perm");
                pendingTileState = null;
                QuickAssistantTileService.requestTileSync(getApplicationContext());
            });
            launchMainForTileAction(false, "quick_tile_need_mic");
            return;
        }

        boolean current = pendingTileState != null
                ? pendingTileState
                : AiForegroundService.isBackgroundAssistantToggleActive();
        boolean nextEnabled = !current;
        pendingTileState = nextEnabled;
        showOptimisticState(nextEnabled, nextEnabled ? "Đang khởi động trợ lý..." : "Đang tắt micro nền...");

        TILE_EXECUTOR.execute(() -> {
            boolean startedOk = AiForegroundService.setBackgroundAssistantEnabled(
                getApplicationContext(),
                nextEnabled,
                nextEnabled ? "quick_tile_toggle_on" : "quick_tile_toggle_off"
            );
            synchronized (QuickAssistantTileService.class) {
                if (pendingTileState != null && pendingTileState == nextEnabled) pendingTileState = null;
            }
            QuickAssistantTileService.requestTileSync(getApplicationContext());
            if (nextEnabled && !startedOk && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                mainHandler.post(() -> launchMainForTileAction(false, "quick_tile_enable_bg"));
            }
        });
    }

    private void launchMainForTileAction(boolean openVoiceImmediately, String trigger) {
        try {
            Intent wakeIntent = new Intent(this, MainActivity.class);
            wakeIntent.putExtra(MainActivity.EXTRA_LOCK_SCREEN_WAKE, true);
            wakeIntent.putExtra(MainActivity.EXTRA_WAKE_WORD_DETECTED, openVoiceImmediately);
            wakeIntent.putExtra(MainActivity.EXTRA_SKIP_AUTO_LISTEN, !openVoiceImmediately);
            wakeIntent.putExtra(MainActivity.EXTRA_ASSISTANT_TRIGGER, trigger);
            wakeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                PendingIntent pendingIntent = PendingIntent.getActivity(
                    this,
                    3021,
                    wakeIntent,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                );
                startActivityAndCollapse(pendingIntent);
            } else {
                startActivityAndCollapse(wakeIntent);
            }
        } catch (Exception e) {
            Log.w(TAG, "launchMainForTileAction failed: " + e.getMessage());
        }
    }
}
