package com.viluong.ai.business;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.app.AlertDialog;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.media.AudioManager;
import android.os.Bundle;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.util.Rational;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.TextView;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;

import androidx.annotation.Nullable;
import androidx.core.view.ViewCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import androidx.media3.session.SessionCommand;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.PlayerView;

import com.google.common.util.concurrent.ListenableFuture;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * PlayerView is only a surface/controller. The sole ExoPlayer lives in
 * NativeMusicPlaybackService and is shared with background music playback.
 */
public final class NativeVideoPlayerActivity extends Activity {
    private static final long CONTROLS_HIDE_MS = 3500L;
    private static final long LONG_PRESS_MS = 480L;
    private static final float FALLBACK_SEEK_SECONDS = 240f;

    private FrameLayout root;
    private PlayerView playerView;
    private View gestureLayer;
    private LinearLayout topBar;
    private LinearLayout bottomPanel;
    private TextView titleView;
    private TextView playButton;
    private TextView clockView;
    private TextView gestureHint;
    private TextView speedBadge;
    private SeekBar seekBar;
    private Switch translationSwitch;
    private int originalVolumePercent = 100;
    private int translatedVolumePercent = 100;
    private boolean subtitleTranslationEnabled = false;

    private MediaController controller;
    private ListenableFuture<MediaController> controllerFuture;
    private AudioManager audioManager;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private int touchSlop;
    private boolean controlsVisible = true;
    private boolean scrubbing = false;
    private boolean immersive = true;
    private boolean zoomMode = false;
    private boolean longPressActive = false;
    private boolean stopRequested = false;
    private int gestureMode = 0; // 0 tap, 1 horizontal seek, 2 brightness, 3 volume, 4 long press
    private float downX;
    private float downY;
    private long downPositionMs;
    private long previewPositionMs;
    private float downBrightness;
    private int downVolume;
    private float initialScreenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;

    private final Runnable hideControls = () -> setControlsVisible(false);
    private final Runnable longPress = () -> {
        if (gestureMode != 0 || controller == null || !controller.isPlaying()) return;
        gestureMode = 4;
        longPressActive = true;
        try {
            if (controller.isCommandAvailable(Player.COMMAND_SET_SPEED_AND_PITCH)) {
                controller.setPlaybackSpeed(2f);
            }
        } catch (Throwable error) {
            android.util.Log.w("VLNativeVideo", "2x speed unavailable", error);
        }
        if (speedBadge != null) speedBadge.setVisibility(View.VISIBLE);
        showGestureHint("Giữ để phát nhanh 2×");
    };

    private final Player.Listener playerListener = new Player.Listener() {
        @Override public void onIsPlayingChanged(boolean isPlaying) {
            updatePlayButton();
            refreshPictureInPictureParams();
            scheduleHideControls();
        }
        @Override public void onPlaybackStateChanged(int state) {
            updateProgress();
            updatePlayButton();
        }
        @Override public void onMediaMetadataChanged(androidx.media3.common.MediaMetadata metadata) {
            if (metadata.title != null && titleView != null) titleView.setText(metadata.title);
        }
    };

    @Override protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        touchSlop = ViewConfiguration.get(this).getScaledTouchSlop();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);\n        android.content.SharedPreferences translationPrefs = getSharedPreferences("vl_video_translation", MODE_PRIVATE);\n        subtitleTranslationEnabled = translationPrefs.getBoolean("enabled", false);\n        originalVolumePercent = Math.round(translationPrefs.getFloat("original_volume", 1f) * 100f);\n        translatedVolumePercent = Math.round(translationPrefs.getFloat("translated_volume", 1f) * 100f);
        initialScreenBrightness = getWindow().getAttributes().screenBrightness;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        buildPlayerUi();
        openIncomingDirectMedia(getIntent());
        openIncomingLocalMedia(getIntent());
        refreshPictureInPictureParams();
        connectSession();
        enterImmersiveMode();
        handler.postDelayed(this::updateProgress, 400L);
    }

    private void openIncomingDirectMedia(@Nullable Intent incoming) {
        if (incoming == null || !incoming.hasExtra("vl.media.URL")) return;
        String url = incoming.getStringExtra("vl.media.URL");
        if (!NativeDirectVideoSource.isAllowedHttpUrl(url)) {
            showGestureHint("Đường dẫn video không hợp lệ");
            return;
        }
        String title = incoming.getStringExtra("vl.media.TITLE");
        String artist = incoming.getStringExtra("vl.media.ARTIST");
        String mimeType = NativeDirectVideoSource.resolveMimeType(
            url, incoming.getStringExtra("vl.media.MIME_TYPE"));
        try {
            Intent serviceIntent = new Intent(this, NativeMusicPlaybackService.class);
            serviceIntent.setAction("vl.media.START_VIDEO");
            serviceIntent.putExtra("url", url);
            serviceIntent.putExtra("title", title == null ? "Video" : title);
            serviceIntent.putExtra("artist", artist == null ? "Vĩ Lương Business" : artist);
            serviceIntent.putExtra("mimeType", mimeType);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(serviceIntent);
            else startService(serviceIntent);
        } catch (Throwable error) {
            android.util.Log.e("VLNativeVideo", "Could not start direct Media3 video", error);
            showGestureHint("Không khởi chạy được Media3");
        }
    }

    private void openIncomingLocalMedia(@Nullable Intent incoming) {
        if (incoming == null) return;
        String action = incoming.getAction();
        if (!Intent.ACTION_VIEW.equals(action) && !Intent.ACTION_SEND.equals(action)) return;

        android.net.Uri uri = incoming.getData();
        if (uri == null && Intent.ACTION_SEND.equals(action)) {
            android.os.Parcelable shared = incoming.getParcelableExtra(Intent.EXTRA_STREAM);
            if (shared instanceof android.net.Uri) uri = (android.net.Uri) shared;
        }
        if (uri == null) return;

        String mimeType = incoming.getType();
        if (mimeType == null || mimeType.trim().isEmpty()) {
            mimeType = getContentResolver().getType(uri);
        }
        if (mimeType == null || (!mimeType.startsWith("video/") && !mimeType.startsWith("audio/"))) {
            showGestureHint("Định dạng tệp không được hỗ trợ");
            return;
        }

        try {
            Intent serviceIntent = new Intent(this, NativeMusicPlaybackService.class);
            serviceIntent.setAction("vl.media.OPEN_LOCAL");
            serviceIntent.setDataAndType(uri, mimeType);
            serviceIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent);
            } else {
                startService(serviceIntent);
            }
        } catch (Throwable error) {
            android.util.Log.e("VLNativeVideo", "Could not open local media", error);
            showGestureHint("Không mở được tệp trên điện thoại");
        }
    }

    private void buildPlayerUi() {
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        playerView = new PlayerView(this);
        playerView.setUseController(false);
        playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        playerView.setKeepContentOnPlayerReset(true);
        root.addView(playerView, new FrameLayout.LayoutParams(-1, -1));

        gestureLayer = new View(this);
        gestureLayer.setBackgroundColor(Color.TRANSPARENT);
        gestureLayer.setClickable(true);
        gestureLayer.setOnTouchListener(this::onGesture);
        root.addView(gestureLayer, new FrameLayout.LayoutParams(-1, -1));

        buildTopBar();
        buildBottomPanel();

        speedBadge = label("2×", 30);
        speedBadge.setPadding(dp(22), dp(12), dp(22), dp(12));
        speedBadge.setBackground(panelBackground());
        speedBadge.setVisibility(View.GONE);
        root.addView(speedBadge, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));

        gestureHint = label("", 17);
        gestureHint.setPadding(dp(18), dp(10), dp(18), dp(10));
        gestureHint.setBackground(panelBackground());
        gestureHint.setVisibility(View.GONE);
        root.addView(gestureHint, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));

        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            androidx.core.graphics.Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            topBar.setPadding(dp(12), bars.top + dp(8), dp(12), dp(8));
            bottomPanel.setPadding(dp(14), dp(10), dp(14), bars.bottom + dp(10));
            return insets;
        });
        setContentView(root);
        ViewCompat.requestApplyInsets(root);
    }

    private void buildTopBar() {
        topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(12), dp(12), dp(12), dp(8));
        topBar.setBackground(panelBackground());

        TextView close = button("‹");
        close.setOnClickListener(v -> stopAndClose());
        topBar.addView(close, new LinearLayout.LayoutParams(dp(42), dp(42)));

        titleView = label("Đang phát video", 15);
        titleView.setMaxLines(1);
        titleView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(0, -2, 1f);
        titleParams.setMargins(dp(8), 0, dp(6), 0);
        topBar.addView(titleView, titleParams);

        TextView quality = button("Chất lượng");
        quality.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        quality.setOnClickListener(v -> showQualityMenu());
        topBar.addView(quality);

        TextView fit = button("Vừa khung");
        fit.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        fit.setOnClickListener(v -> toggleResizeMode(fit));
        topBar.addView(fit);

        TextView captions = button("CC");
        captions.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        captions.setOnClickListener(v -> showSubtitleMenu());
        topBar.addView(captions);

        TextView fullscreen = button("Toàn màn");
        fullscreen.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        fullscreen.setOnClickListener(v -> toggleImmersive());
        topBar.addView(fullscreen);

        root.addView(topBar, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
    }

    private void buildBottomPanel() {
        bottomPanel = new LinearLayout(this);
        bottomPanel.setOrientation(LinearLayout.VERTICAL);
        bottomPanel.setPadding(dp(14), dp(10), dp(14), dp(14));
        bottomPanel.setBackground(panelBackground());

        seekBar = new SeekBar(this);
        seekBar.setMax(1000);
        seekBar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar bar, int value, boolean fromUser) {
                if (fromUser && controller != null) {
                    long duration = safeDuration();
                    clockView.setText(formatTime(duration * value / 1000L) + " / " + formatTime(duration));
                }
            }
            @Override public void onStartTrackingTouch(SeekBar bar) {
                scrubbing = true;
                handler.removeCallbacks(hideControls);
            }
            @Override public void onStopTrackingTouch(SeekBar bar) {
                if (controller != null) {
                    long duration = safeDuration();
                    if (duration > 0L) controller.seekTo(duration * bar.getProgress() / 1000L);
                }
                scrubbing = false;
                updateProgress();
                scheduleHideControls();
            }
        });
        bottomPanel.addView(seekBar, new LinearLayout.LayoutParams(-1, dp(34)));

        translationSwitch = new Switch(this);
        translationSwitch.setText("Dịch phụ đề sang tiếng Việt");
        translationSwitch.setTextColor(Color.WHITE);
        translationSwitch.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        translationSwitch.setChecked(subtitleTranslationEnabled);
        translationSwitch.setOnCheckedChangeListener((button, checked) -> {
            subtitleTranslationEnabled = checked;
            sendTranslationSettings();
        });
        bottomPanel.addView(translationSwitch, new LinearLayout.LayoutParams(-1, dp(42)));

        addMixVolumeControl("Tiếng gốc", originalVolumePercent, true);
        addMixVolumeControl("Giọng dịch", translatedVolumePercent, false);


        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);

        clockView = label("00:00 / 00:00", 12);
        row.addView(clockView, new LinearLayout.LayoutParams(0, -2, 1f));

        playButton = button("▶");
        playButton.setOnClickListener(v -> togglePlayback());
        row.addView(playButton);

        TextView stop = button("■");
        stop.setOnClickListener(v -> stopAndClose());
        row.addView(stop);

        TextView quality = button("HD");
        quality.setOnClickListener(v -> showQualityMenu());
        row.addView(quality);

        bottomPanel.addView(row, new LinearLayout.LayoutParams(-1, -2));
        root.addView(bottomPanel, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
    }

    private void addMixVolumeControl(String title, int initialValue, boolean original) {
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        TextView label = label(title, 11);
        label.setTextColor(0xFFE2E8F0);
        row.addView(label, new LinearLayout.LayoutParams(dp(72), -2));
        SeekBar bar = new SeekBar(this);
        bar.setMax(100);
        bar.setProgress(Math.max(0, Math.min(100, initialValue)));
        row.addView(bar, new LinearLayout.LayoutParams(0, dp(30), 1f));
        TextView value = label(initialValue + "%", 11);
        value.setGravity(Gravity.CENTER);
        row.addView(value, new LinearLayout.LayoutParams(dp(42), -2));
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                if (!fromUser) return;
                value.setText(progress + "%");
                if (original) originalVolumePercent = progress;
                else translatedVolumePercent = progress;
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {
                handler.removeCallbacks(hideControls);
            }
            @Override public void onStopTrackingTouch(SeekBar seekBar) {
                sendTranslationSettings();
                scheduleHideControls();
            }
        });
        bottomPanel.addView(row, new LinearLayout.LayoutParams(-1, dp(30)));
    }

    private void sendTranslationSettings() {
        try {
            Intent settings = new Intent(this, NativeMusicPlaybackService.class);
            settings.setAction("vl.media.TRANSLATION_SETTINGS");
            settings.putExtra("enabled", subtitleTranslationEnabled);
            settings.putExtra("originalVolume", originalVolumePercent / 100f);
            settings.putExtra("translatedVolume", translatedVolumePercent / 100f);
            startService(settings);
        } catch (Throwable error) {
            android.util.Log.w("VLNativeVideo", "Could not update subtitle translation settings", error);
        }
    }

    private void showSubtitleMenu() {
        if (controller == null) return;
        List<TrackChoice> choices = new ArrayList<>();
        for (Tracks.Group group : controller.getCurrentTracks().getGroups()) {
            if (group.getType() != C.TRACK_TYPE_TEXT) continue;
            for (int i = 0; i < group.length; i++) {
                if (!group.isTrackSupported(i)) continue;
                Format format = group.getTrackFormat(i);
                String language = format.language == null ? "Không rõ ngôn ngữ" : format.language;
                String label = format.label == null ? language : format.label + " · " + language;
                choices.add(new TrackChoice(group, i, label));
            }
        }
        if (choices.isEmpty()) {
            new AlertDialog.Builder(this)
                .setTitle("Phụ đề video")
                .setMessage("Nguồn video chưa có phụ đề tích hợp. Dịch giọng nói trực tiếp từ âm thanh sẽ cần mô-đun nhận dạng lời nói riêng.")
                .setPositiveButton("Đóng", null).show();
            return;
        }
        String[] labels = new String[choices.size() + 1];
        labels[0] = "Tự động";
        for (int i = 0; i < choices.size(); i++) labels[i + 1] = choices.get(i).label;
        new AlertDialog.Builder(this)
            .setTitle("Chọn phụ đề để dịch")
            .setItems(labels, (dialog, which) -> {
                if (controller == null) return;
                androidx.media3.common.TrackSelectionParameters.Builder builder =
                    controller.getTrackSelectionParameters().buildUpon()
                        .clearOverridesOfType(C.TRACK_TYPE_TEXT);
                if (which > 0) {
                    TrackChoice selected = choices.get(which - 1);
                    builder.addOverride(new TrackSelectionOverride(
                        selected.group.getMediaTrackGroup(), Collections.singletonList(selected.trackIndex)
                    ));
                }
                controller.setTrackSelectionParameters(builder.build());
                setControlsVisible(true);
            })
            .setNegativeButton("Hủy", null).show();
    }

    private void connectSession() {
        SessionToken token = new SessionToken(
            this, new ComponentName(this, NativeMusicPlaybackService.class)
        );
        controllerFuture = new MediaController.Builder(this, token).buildAsync();
        controllerFuture.addListener(() -> {
            if (isFinishing() || isDestroyed()) {
                MediaController.releaseFuture(controllerFuture);
                controllerFuture = null;
                return;
            }
            try {
                controller = controllerFuture.get();
                playerView.setPlayer(controller);
                controller.addListener(playerListener);
                if (controller.getMediaMetadata().title != null) {
                    titleView.setText(controller.getMediaMetadata().title);
                }
                updatePlayButton();
                refreshPictureInPictureParams();
                updateProgress();
                scheduleHideControls();
            } catch (Throwable error) {
                android.util.Log.e("VLNativeVideo", "Media3 session connection failed", error);
                showGestureHint("Không kết nối được Media3");
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private boolean onGesture(View view, MotionEvent event) {
        float x = event.getX();
        float y = event.getY();
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: {
                downX = x;
                downY = y;
                gestureMode = 0;
                longPressActive = false;
                downPositionMs = controller == null ? 0L : Math.max(0L, controller.getCurrentPosition());
                previewPositionMs = downPositionMs;
                float brightness = getWindow().getAttributes().screenBrightness;
                downBrightness = brightness < 0f ? 0.5f : brightness;
                downVolume = audioManager == null ? 0
                    : audioManager.getStreamVolume(AudioManager.STREAM_MUSIC);
                handler.removeCallbacks(hideControls);
                handler.removeCallbacks(longPress);
                handler.postDelayed(longPress, LONG_PRESS_MS);
                return true;
            }
            case MotionEvent.ACTION_MOVE: {
                float dx = x - downX;
                float dy = y - downY;
                if (gestureMode == 4) return true;
                if (gestureMode == 0 && (Math.abs(dx) > touchSlop || Math.abs(dy) > touchSlop)) {
                    handler.removeCallbacks(longPress);
                    gestureMode = Math.abs(dx) > Math.abs(dy)
                        ? 1 : (downX < view.getWidth() / 2f ? 2 : 3);
                }
                if (gestureMode == 1) {
                    long duration = safeDuration();
                    long scale = duration > 0L ? duration : (long) (FALLBACK_SEEK_SECONDS * 1000f);
                    previewPositionMs = clamp(downPositionMs
                        + (long) (dx / Math.max(1f, view.getWidth()) * scale),
                        0L, duration > 0L ? duration : Long.MAX_VALUE);
                    showGestureHint((dx >= 0 ? "+ " : "− ") + formatTime(previewPositionMs));
                } else if (gestureMode == 2) {
                    float value = clampFloat(downBrightness - dy / Math.max(1f, view.getHeight()), 0.03f, 1f);
                    setWindowBrightness(value);
                    showGestureHint("Độ sáng " + Math.round(value * 100f) + "%");
                } else if (gestureMode == 3 && audioManager != null) {
                    int max = Math.max(1, audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
                    int value = Math.round(downVolume - dy / Math.max(1f, view.getHeight()) * max);
                    value = Math.max(0, Math.min(max, value));
                    audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, value, 0);
                    showGestureHint("Âm lượng " + Math.round(value * 100f / max) + "%");
                }
                return true;
            }
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL: {
                handler.removeCallbacks(longPress);
                if (gestureMode == 4 || longPressActive) {
                    try {
                        if (controller != null
                            && controller.isCommandAvailable(Player.COMMAND_SET_SPEED_AND_PITCH)) {
                            controller.setPlaybackSpeed(1f);
                        }
                    } catch (Throwable ignored) {}
                    speedBadge.setVisibility(View.GONE);
                    longPressActive = false;
                    gestureMode = 0;
                    scheduleHideControls();
                    return true;
                }
                if (gestureMode == 1 && event.getActionMasked() == MotionEvent.ACTION_UP && controller != null) {
                    controller.seekTo(previewPositionMs);
                    showGestureHint("Đã tua đến " + formatTime(previewPositionMs));
                } else if (gestureMode == 0) {
                    setControlsVisible(!controlsVisible);
                }
                gestureMode = 0;
                handler.postDelayed(() -> gestureHint.setVisibility(View.GONE), 900L);
                scheduleHideControls();
                return true;
            }
            default:
                return true;
        }
    }

    private void togglePlayback() {
        if (controller == null) return;
        if (controller.isPlaying() || controller.getPlayWhenReady()) controller.pause();
        else controller.play();
        updatePlayButton();
        setControlsVisible(true);
    }

    private void updatePlayButton() {
        if (playButton != null && controller != null) {
            playButton.setText(controller.isPlaying() || controller.getPlayWhenReady() ? "Ⅱ" : "▶");
        }
    }

    private void updateProgress() {
        if (controller == null || isFinishing()) return;
        long position = Math.max(0L, controller.getCurrentPosition());
        long duration = safeDuration();
        if (!scrubbing && seekBar != null) {
            seekBar.setProgress(duration > 0L ? (int) Math.min(1000L, position * 1000L / duration) : 0);
        }
        if (!scrubbing && clockView != null) {
            clockView.setText(formatTime(position) + " / " + formatTime(duration));
        }
        handler.postDelayed(this::updateProgress, 500L);
    }

    private void showQualityMenu() {
        if (controller == null) return;
        List<TrackChoice> choices = new ArrayList<>();
        for (Tracks.Group group : controller.getCurrentTracks().getGroups()) {
            if (group.getType() != C.TRACK_TYPE_VIDEO) continue;
            for (int i = 0; i < group.length; i++) {
                if (!group.isTrackSupported(i)) continue;
                Format format = group.getTrackFormat(i);
                String resolution = format.height > 0 ? format.height + "p"
                    : (format.width > 0 ? format.width + "w" : "Video");
                String bitrate = format.bitrate > 0
                    ? String.format(Locale.getDefault(), " · %.1f Mbps", format.bitrate / 1_000_000f) : "";
                choices.add(new TrackChoice(group, i, resolution + bitrate));
            }
        }
        if (choices.isEmpty()) {
            new AlertDialog.Builder(this)
                .setTitle("Chất lượng video")
                .setMessage("Nguồn hiện tại không có nhiều mức chất lượng. MP4 một luồng chỉ có một chất lượng; cần HLS (.m3u8) hoặc DASH (.mpd) có nhiều variant để chọn độ phân giải.")
                .setPositiveButton("Đóng", null).show();
            return;
        }
        String[] labels = new String[choices.size() + 1];
        labels[0] = "Tự động (Adaptive)";
        for (int i = 0; i < choices.size(); i++) labels[i + 1] = choices.get(i).label;

        new AlertDialog.Builder(this)
            .setTitle("Chọn chất lượng")
            .setItems(labels, (dialog, which) -> {
                if (controller == null) return;
                androidx.media3.common.TrackSelectionParameters.Builder builder =
                    controller.getTrackSelectionParameters().buildUpon()
                        .clearOverridesOfType(C.TRACK_TYPE_VIDEO);
                if (which > 0) {
                    TrackChoice selected = choices.get(which - 1);
                    builder.addOverride(new TrackSelectionOverride(
                        selected.group.getMediaTrackGroup(), Collections.singletonList(selected.trackIndex)
                    ));
                }
                controller.setTrackSelectionParameters(builder.build());
                setControlsVisible(true);
            })
            .setNegativeButton("Hủy", null).show();
    }

    private void toggleResizeMode(TextView button) {
        zoomMode = !zoomMode;
        playerView.setResizeMode(zoomMode
            ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM
            : AspectRatioFrameLayout.RESIZE_MODE_FIT);
        button.setText(zoomMode ? "Vừa khung" : "Phóng đầy");
        setControlsVisible(true);
    }

    private void toggleImmersive() {
        if (immersive) exitImmersiveMode();
        else enterImmersiveMode();
        immersive = !immersive;
        setControlsVisible(true);
    }

    private void enterImmersiveMode() {
        WindowInsetsControllerCompat controllerCompat =
            WindowCompat.getInsetsController(getWindow(), root);
        if (controllerCompat != null) {
            controllerCompat.hide(WindowInsetsCompat.Type.systemBars());
            controllerCompat.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        }
    }

    private void exitImmersiveMode() {
        WindowInsetsControllerCompat controllerCompat =
            WindowCompat.getInsetsController(getWindow(), root);
        if (controllerCompat != null) controllerCompat.show(WindowInsetsCompat.Type.systemBars());
    }

    private void setWindowBrightness(float brightness) {
        WindowManager.LayoutParams params = getWindow().getAttributes();
        params.screenBrightness = clampFloat(brightness, 0.03f, 1f);
        getWindow().setAttributes(params);
    }

    private void setControlsVisible(boolean visible) {
        controlsVisible = visible;
        int value = visible ? View.VISIBLE : View.GONE;
        topBar.setVisibility(value);
        bottomPanel.setVisibility(value);
        if (visible) scheduleHideControls();
        else handler.removeCallbacks(hideControls);
    }

    private void scheduleHideControls() {
        handler.removeCallbacks(hideControls);
        if (controlsVisible && !scrubbing) {
            handler.postDelayed(hideControls, CONTROLS_HIDE_MS);
        }
    }

    private void showGestureHint(String text) {
        if (gestureHint != null) {
            gestureHint.setText(text);
            gestureHint.setVisibility(View.VISIBLE);
        }
    }

    private void stopSharedSession() {
        if (stopRequested) return;
        stopRequested = true;
        try {
            // Deliver STOP directly to the service before this Activity releases
            // its MediaController. A fire-and-forget session future can be lost
            // during Activity teardown on some OEM builds.
            Intent stopIntent = new Intent(this, NativeMusicPlaybackService.class);
            stopIntent.putExtra("control", "stop");
            stopIntent.putExtra("byUser", true);
            startService(stopIntent);
        } catch (Throwable error) {
            android.util.Log.e("VLNativeVideo", "Could not stop native media service", error);
        }
    }

    private void stopAndClose() {
        stopSharedSession();
        finish();
    }
    @Override public void onBackPressed() {
        stopAndClose();
    }

    private PictureInPictureParams buildPictureInPictureParams() {
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(16, 9));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(controller != null && controller.isPlaying());
        }
        return builder.build();
    }

    private void refreshPictureInPictureParams() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                setPictureInPictureParams(buildPictureInPictureParams());
            } catch (Throwable error) {
                android.util.Log.w("VLNativeVideo", "Could not update PiP parameters", error);
            }
        }
    }

    @Override public void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Android 8–11 need an explicit PiP request. Android 12+ uses the
        // auto-enter flag refreshed with the current playing state.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                && controller != null && controller.isPlaying() && !isFinishing()) {
            try {
                enterPictureInPictureMode(buildPictureInPictureParams());
            } catch (Throwable error) {
                android.util.Log.w("VLNativeVideo", "Could not enter PiP", error);
            }
        }
    }

    @Override public void onPictureInPictureModeChanged(
            boolean inPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(inPictureInPictureMode, newConfig);
        if (inPictureInPictureMode) {
            setControlsVisible(false);
            if (gestureLayer != null) gestureLayer.setVisibility(View.GONE);
        } else {
            if (gestureLayer != null) gestureLayer.setVisibility(View.VISIBLE);
            setControlsVisible(true);
            refreshPictureInPictureParams();
        }
    }

    @Override protected void onStart() {
        super.onStart();
        // Reattach the Activity surface when returning from background. The
        // Media3 service retains ownership of playback while the surface is absent.
        if (playerView != null && controller != null && !isInPictureInPictureMode()) {
            playerView.setPlayer(controller);
        }
        refreshPictureInPictureParams();
    }

    @Override public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // The manifest handles orientation/screen-size changes without recreating
        // this Activity. Reattach the existing service-owned controller so the
        // video surface cannot remain detached after an OEM rotation transition.
        if (playerView != null && controller != null
                && !isInPictureInPictureMode()
                && playerView.getPlayer() != controller) {
            playerView.setPlayer(controller);
        }
        refreshPictureInPictureParams();
    }

    @Override protected void onStop() {
        // The MediaSessionService keeps direct-stream audio alive when this
        // Activity is backgrounded or the screen locks. PiP keeps the video
        // surface visible; otherwise detach only the surface to avoid rendering
        // video frames in the background. Explicit close and Recents removal
        // still stop the shared session.
        if (!isChangingConfigurations() && !isInPictureInPictureMode()) {
            if (isFinishing()) {
                stopSharedSession();
            }
            if (playerView != null) playerView.setPlayer(null);
        }
        super.onStop();
    }
    @Override protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (controller != null) {
            controller.removeListener(playerListener);
            playerView.setPlayer(null);
            controller = null;
        }
        if (controllerFuture != null) {
            MediaController.releaseFuture(controllerFuture);
            controllerFuture = null;
        }
        WindowManager.LayoutParams params = getWindow().getAttributes();
        params.screenBrightness = initialScreenBrightness;
        getWindow().setAttributes(params);
        super.onDestroy();
    }

    private long safeDuration() {
        if (controller == null) return 0L;
        long duration = controller.getDuration();
        return duration == C.TIME_UNSET || duration < 0L ? 0L : duration;
    }

    private TextView button(String text) {
        TextView view = label(text, 14);
        view.setGravity(Gravity.CENTER);
        view.setPadding(dp(10), dp(8), dp(10), dp(8));
        view.setBackground(panelBackground());
        view.setClickable(true);
        return view;
    }

    private TextView label(String text, int sizeSp) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextColor(Color.WHITE);
        view.setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp);
        view.setGravity(Gravity.CENTER_VERTICAL);
        return view;
    }

    private GradientDrawable panelBackground() {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(0xCC121722);
        shape.setCornerRadius(dp(14));
        shape.setStroke(dp(1), 0x554F6F92);
        return shape;
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private static long clamp(long value, long min, long max) {
        return Math.max(min, Math.min(max, value));
    }

    private static float clampFloat(float value, float min, float max) {
        return Math.max(min, Math.min(max, value));
    }

    private static String formatTime(long milliseconds) {
        if (milliseconds < 0L) return "--:--";
        long seconds = milliseconds / 1000L;
        long hours = seconds / 3600L;
        long minutes = (seconds % 3600L) / 60L;
        long remain = seconds % 60L;
        if (hours > 0L) return String.format(Locale.getDefault(), "%d:%02d:%02d", hours, minutes, remain);
        return String.format(Locale.getDefault(), "%02d:%02d", minutes, remain);
    }

    private static final class TrackChoice {
        final Tracks.Group group;
        final int trackIndex;
        final String label;
        TrackChoice(Tracks.Group group, int index, String text) {
            this.group = group;
            this.trackIndex = index;
            this.label = text;
        }
    }
}
