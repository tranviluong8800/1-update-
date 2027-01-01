package com.viluong.ai.business;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.net.Uri;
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
import android.view.GestureDetector;
import android.view.ScaleGestureDetector;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.provider.Settings;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.ScrollView;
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
import androidx.media3.common.PlaybackException;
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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/**
 * PlayerView is only a surface/controller. The sole ExoPlayer lives in
 * NativeVideoPlaybackService owns its own Media3 session, independent of background music playback.
 */
public final class NativeVideoPlayerActivity extends Activity {
    public static final String EXTRA_ENTER_PIP_ON_CONNECT = "vl_enter_pip_on_connect";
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
    private LinearLayout accessRecoveryPanel;
    private TextView accessRecoveryMessage;
    private TextView accessRecoverySettingsButton;
    private Uri pendingVideoUri;
    private String pendingVideoTitle;
    private String pendingVideoMime;
    private boolean resumeAfterPermissionSettings;
    private static final int REQUEST_VIDEO_ACCESS_PERMISSION = 7412;
    private static final int REQUEST_VIDEO_DOCUMENT_PICKER = 7413;
    private SeekBar seekBar;
    private View settingsOverlay;

    private MediaController controller;
    private ListenableFuture<MediaController> controllerFuture;
    private final ExecutorService incomingVideoExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread thread = new Thread(r, "VLLocalVideoResolver");
        thread.setDaemon(true);
        return thread;
    });
    private final AtomicLong incomingVideoRequestGeneration = new AtomicLong(0L);

    private AudioManager audioManager;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private int touchSlop;
    private GestureDetector gestureDetector;
    private ScaleGestureDetector scaleGestureDetector;
    private boolean pinchInProgress = false;
    private float pinchScale = 1f;
    private float downPlaybackSpeed = 1f;
    private boolean suppressNextTap = false;
    private boolean controlsVisible = true;
    private boolean scrubbing = false;
    private boolean immersive = false;
    private boolean zoomMode = false;
    private boolean longPressActive = false;
    private boolean stopRequested = false;
    private boolean handingOffToFloatingOverlay = false;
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
        suppressNextTap = true;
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
            if (state == Player.STATE_ENDED
                    && getSharedPreferences("vl_native_player_settings", MODE_PRIVATE)
                        .getBoolean("repeat_video", false)
                    && controller != null) {
                controller.seekTo(0L);
                controller.play();
            }
        }
        @Override public void onMediaMetadataChanged(androidx.media3.common.MediaMetadata metadata) {
            if (metadata.title != null && titleView != null) titleView.setText(metadata.title);
        }
        @Override public void onPlayerError(PlaybackException error) {
            android.util.Log.e("VLNativeVideo", "MEDIA3_EXTERNAL_VIDEO_ERROR code="
                + error.errorCode + " name=" + error.getErrorCodeName(), error);
            if (clockView != null) clockView.setText("Không đọc được video");
            showGestureHint("Media3 không đọc được tệp: " + error.getErrorCodeName());
        }
    };

    @Override protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        touchSlop = ViewConfiguration.get(this).getScaledTouchSlop();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        gestureDetector = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onDoubleTap(MotionEvent event) {
                if (controller == null || !controller.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM)) {
                    return true;
                }
                long current = Math.max(0L, controller.getCurrentPosition());
                long duration = safeDuration();
                long offset = event.getX() < root.getWidth() / 2f ? -10_000L : 10_000L;
                long target = Math.max(0L, current + offset);
                if (duration > 0L) target = Math.min(duration, target);
                controller.seekTo(target);
                showGestureHint(offset < 0L ? "Lùi 10 giây" : "Tiến 10 giây");
                setControlsVisible(true);
                return true;
            }
            @Override public boolean onSingleTapConfirmed(MotionEvent event) {
                if (suppressNextTap) {
                    suppressNextTap = false;
                    return true;
                }
                if (gestureMode == 0 && !longPressActive) setControlsVisible(!controlsVisible);
                return true;
            }
        });
        gestureDetector.setIsLongpressEnabled(false);
        scaleGestureDetector = new ScaleGestureDetector(this,
            new ScaleGestureDetector.SimpleOnScaleGestureListener() {
                @Override public boolean onScaleBegin(ScaleGestureDetector detector) {
                    pinchInProgress = true;
                    handler.removeCallbacks(longPress);
                    if (longPressActive) {
                        try {
                            if (controller != null && controller.isCommandAvailable(Player.COMMAND_SET_SPEED_AND_PITCH)) {
                                controller.setPlaybackSpeed(downPlaybackSpeed);
                            }
                        } catch (Throwable ignored) {}
                        longPressActive = false;
                        if (speedBadge != null) speedBadge.setVisibility(View.GONE);
                    }
                    gestureMode = 5;
                    handler.removeCallbacks(hideControls);
                    return true;
                }
                @Override public boolean onScale(ScaleGestureDetector detector) {
                    if (playerView == null) return false;
                    pinchScale = clampFloat(pinchScale * detector.getScaleFactor(), 0.5f, 3f);
                    playerView.setScaleX(pinchScale);
                    playerView.setScaleY(pinchScale);
                    showGestureHint("ZOOM  " + Math.round(pinchScale * 100f) + "%");
                    return true;
                }
                @Override public void onScaleEnd(ScaleGestureDetector detector) {
                    // Keep the gesture claimed until the final pointer is lifted.
                }
            });
        // Ensure hardware volume buttons adjust the active Media3 music stream on
        // vendor ROMs that otherwise attach them to the notification/ring stream.
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        initialScreenBrightness = getWindow().getAttributes().screenBrightness;
        if (getSharedPreferences("vl_native_player_settings", MODE_PRIVATE)
                .getBoolean("keep_screen_on", true)) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        buildPlayerUi();
        // A video opened from Android (Gallery/Files) arrives with a URI read grant.
        // Start the one shared Media3 service with that URI before binding the player UI.
        startIncomingVideoPlayback(getIntent());
        refreshPictureInPictureParams();
        connectSession();
        // Start with system bars visible. Fullscreen is an explicit, independent action.
        immersive = false;
        handler.postDelayed(this::updateProgress, 400L);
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
        gestureHint.setGravity(Gravity.CENTER);
        gestureHint.setPadding(dp(22), dp(14), dp(22), dp(14));
        gestureHint.setMinWidth(dp(176));
        gestureHint.setBackground(panelBackground());
        gestureHint.setElevation(dp(12));
        gestureHint.setVisibility(View.GONE);
        root.addView(gestureHint, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        buildAccessRecoveryPanel();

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
        // Keep the glass frame full-width while the controls row can scroll as a
        // safety net on narrow portrait windows and after orientation changes.
        topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.VERTICAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(6), dp(6), dp(6), dp(6));
        topBar.setBackground(panelBackground());

        android.widget.HorizontalScrollView controlsScroller =
            new android.widget.HorizontalScrollView(this);
        controlsScroller.setHorizontalScrollBarEnabled(false);
        controlsScroller.setFillViewport(true);
        controlsScroller.setClipToPadding(false);
        controlsScroller.setOverScrollMode(View.OVER_SCROLL_NEVER);

        LinearLayout controlsRow = new LinearLayout(this);
        controlsRow.setOrientation(LinearLayout.HORIZONTAL);
        controlsRow.setGravity(Gravity.CENTER_VERTICAL);
        controlsRow.setPadding(dp(2), 0, dp(2), 0);

        TextView close = button("‹");
        close.setOnClickListener(v -> stopAndClose());
        controlsRow.addView(close, new LinearLayout.LayoutParams(dp(34), dp(38)));

        // Keep the title metadata for accessibility/player updates, but do not
        // let a long filename steal width from the visible control buttons.
        titleView = label("Đang phát video", 12);
        titleView.setMaxLines(1);
        titleView.setEllipsize(android.text.TextUtils.TruncateAt.END);
        titleView.setContentDescription("Tên video đang phát");

        TextView floating = button("Nổi");
        floating.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9);
        floating.setPadding(dp(2), dp(4), dp(2), dp(4));
        floating.setOnClickListener(v -> {
            if (!FloatingBubbleService.showVideoOverlay(this)) {
                showGestureHint("Cần cấp quyền hiển thị trên ứng dụng khác để mở video nổi");
                return;
            }
            handingOffToFloatingOverlay = true;
            finish();
        });
        controlsRow.addView(floating, new LinearLayout.LayoutParams(dp(36), dp(38)));

        TextView quality = button("Chất lượng");
        quality.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9);
        quality.setPadding(dp(2), dp(4), dp(2), dp(4));
        quality.setOnClickListener(v -> showQualityMenu());
        controlsRow.addView(quality, new LinearLayout.LayoutParams(dp(62), dp(38)));

        TextView fit = button("Vừa khung");
        fit.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9);
        fit.setPadding(dp(2), dp(4), dp(2), dp(4));
        fit.setOnClickListener(v -> toggleResizeMode(fit));
        controlsRow.addView(fit, new LinearLayout.LayoutParams(dp(58), dp(38)));

        TextView fullscreen = button("Toàn màn");
        fullscreen.setTextSize(TypedValue.COMPLEX_UNIT_SP, 9);
        fullscreen.setPadding(dp(2), dp(4), dp(2), dp(4));
        fullscreen.setOnClickListener(v -> toggleImmersive());
        controlsRow.addView(fullscreen, new LinearLayout.LayoutParams(dp(60), dp(38)));

        TextView rotate = button("↻");
        rotate.setTextSize(TypedValue.COMPLEX_UNIT_SP, 21);
        rotate.setContentDescription("Xoay video 90 độ");
        rotate.setOnClickListener(v -> rotateVideoManually());
        rotate.setOnLongClickListener(v -> {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            showGestureHint("Đã bật xoay theo cài đặt điện thoại");
            setControlsVisible(true);
            return true;
        });
        controlsRow.addView(rotate, new LinearLayout.LayoutParams(dp(34), dp(38)));

        ImageView settings = new ImageView(this);
        settings.setImageResource(R.drawable.ic_player_settings);
        settings.setScaleType(ImageView.ScaleType.FIT_CENTER);
        settings.setPadding(dp(8), dp(8), dp(8), dp(8));
        settings.setContentDescription("Cài đặt trình phát");
        settings.setBackground(rubySettingsBackground());
        settings.setClickable(true);
        settings.setFocusable(true);
        settings.setOnClickListener(v -> showPlayerSettings());
        controlsRow.addView(settings, new LinearLayout.LayoutParams(dp(36), dp(38)));

        controlsScroller.addView(controlsRow,
            new android.widget.HorizontalScrollView.LayoutParams(-2, -1));
        topBar.addView(controlsScroller, new LinearLayout.LayoutParams(-1, dp(42)));
        root.addView(topBar, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
    }

    private void buildBottomPanel() {
        bottomPanel = new LinearLayout(this);
        bottomPanel.setOrientation(LinearLayout.VERTICAL);
        bottomPanel.setPadding(dp(14), dp(10), dp(14), dp(14));
        bottomPanel.setBackground(panelBackground());

        seekBar = new SeekBar(this);
        seekBar.setMax(1000);
        seekBar.setProgressTintList(android.content.res.ColorStateList.valueOf(0xFFFF174F));
        seekBar.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(0x667B8794));
        seekBar.setThumbTintList(android.content.res.ColorStateList.valueOf(0xFFFF4770));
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

        TextView tracks = button("Âm thanh / phụ đề");
        tracks.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        tracks.setOnClickListener(v -> showAudioSubtitleMenu());
        row.addView(tracks);

        bottomPanel.addView(row, new LinearLayout.LayoutParams(-1, -2));
        root.addView(bottomPanel, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
    }

    private void startIncomingVideoPlayback(@Nullable Intent incoming) {
        if (incoming == null) {
            android.util.Log.w("VLNativeVideo", "EXT_VIDEO intent=null");
            showGestureHint("Không nhận được tệp video");
            return;
        }
        String action = incoming.getAction();
        android.content.ClipData diagnosticClip = incoming.getClipData();
        android.util.Log.i("VLNativeVideo", "EXT_VIDEO received action=" + action
            + " type=" + incoming.getType()
            + " flags=0x" + Integer.toHexString(incoming.getFlags())
            + " dataPresent=" + (incoming.getData() != null)
            + " clipCount=" + (diagnosticClip == null ? 0 : diagnosticClip.getItemCount())
            + " streamExtra=" + incoming.hasExtra(Intent.EXTRA_STREAM));
        if (!Intent.ACTION_VIEW.equals(action)
                && !Intent.ACTION_SEND.equals(action)
                && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return;
        }

        Uri videoUri = incoming.getData();
        if (videoUri == null && (Intent.ACTION_SEND.equals(action)
                || Intent.ACTION_SEND_MULTIPLE.equals(action))) {
            try {
                if (Build.VERSION.SDK_INT >= 33) {
                    if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                        java.util.ArrayList<Uri> streams = incoming.getParcelableArrayListExtra(
                            Intent.EXTRA_STREAM, Uri.class);
                        if (streams != null && !streams.isEmpty()) videoUri = streams.get(0);
                    } else {
                        videoUri = incoming.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
                    }
                } else {
                    //noinspection deprecation
                    if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                        java.util.ArrayList<Uri> streams = incoming.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                        if (streams != null && !streams.isEmpty()) videoUri = streams.get(0);
                    } else {
                        //noinspection deprecation
                        videoUri = (Uri) incoming.getParcelableExtra(Intent.EXTRA_STREAM);
                    }
                }
            } catch (Throwable extractionError) {
                android.util.Log.w("VLNativeVideo", "Could not extract shared video URI", extractionError);
            }
        }
        if (videoUri == null && incoming.getClipData() != null
                && incoming.getClipData().getItemCount() > 0) {
            videoUri = incoming.getClipData().getItemAt(0).getUri();
        }
        if (videoUri == null) {
            android.util.Log.w("VLNativeVideo", "External video intent did not contain a URI.");
            showGestureHint("Ứng dụng nguồn không gửi đường dẫn video");
            return;
        }
        // A newly opened local file starts at the natural fit scale.
        pinchScale = 1f;
        if (playerView != null) {
            playerView.setScaleX(1f);
            playerView.setScaleY(1f);
        }

        String requestedTitle = videoUri.getLastPathSegment();
        if (requestedTitle == null || requestedTitle.trim().isEmpty()) requestedTitle = "Video";
        resolveIncomingVideoUri(videoUri, requestedTitle, incoming.getType(), incoming.getFlags());
    }

    private void buildAccessRecoveryPanel() {
        accessRecoveryPanel = new LinearLayout(this);
        accessRecoveryPanel.setOrientation(LinearLayout.VERTICAL);
        accessRecoveryPanel.setGravity(Gravity.CENTER_HORIZONTAL);
        accessRecoveryPanel.setPadding(dp(18), dp(16), dp(18), dp(16));
        GradientDrawable glass = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{0xF02B4770, 0xED242C61, 0xF016183D}
        );
        glass.setCornerRadius(dp(24));
        glass.setStroke(dp(1), 0xBBAEDBFF);
        accessRecoveryPanel.setBackground(glass);
        accessRecoveryPanel.setElevation(dp(24));
        accessRecoveryPanel.setVisibility(View.GONE);
        accessRecoveryPanel.setClickable(true);
        accessRecoveryPanel.setFocusable(true);

        TextView heading = label("CẦN QUYỀN TRUY CẬP VIDEO", 16);
        heading.setTypeface(null, android.graphics.Typeface.BOLD);
        heading.setGravity(Gravity.CENTER);
        accessRecoveryPanel.addView(heading, new LinearLayout.LayoutParams(-1, -2));

        accessRecoveryMessage = label(
            "Vĩ Lương BUSINESS chưa đọc được tệp video này. Hãy cấp quyền video hoặc chọn lại tệp.",
            12
        );
        accessRecoveryMessage.setTextColor(0xFFDDEBFF);
        accessRecoveryMessage.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams messageParams = new LinearLayout.LayoutParams(-1, -2);
        messageParams.setMargins(0, dp(8), 0, dp(12));
        accessRecoveryPanel.addView(accessRecoveryMessage, messageParams);

        TextView grant = button("CẤP QUYỀN VIDEO");
        grant.setTypeface(null, android.graphics.Typeface.BOLD);
        grant.setBackground(rubySettingsBackground());
        grant.setOnClickListener(v -> requestVideoMediaPermission());
        LinearLayout.LayoutParams actionParams = new LinearLayout.LayoutParams(-1, dp(46));
        actionParams.setMargins(0, dp(3), 0, dp(5));
        accessRecoveryPanel.addView(grant, actionParams);

        TextView chooseAgain = button("CHỌN LẠI VIDEO");
        chooseAgain.setTypeface(null, android.graphics.Typeface.BOLD);
        chooseAgain.setBackground(panelBackground());
        chooseAgain.setOnClickListener(v -> openVideoDocumentPicker());
        LinearLayout.LayoutParams chooseParams = new LinearLayout.LayoutParams(-1, dp(44));
        chooseParams.setMargins(0, dp(3), 0, dp(5));
        accessRecoveryPanel.addView(chooseAgain, chooseParams);

        accessRecoverySettingsButton = button("MỞ CÀI ĐẶT QUYỀN ỨNG DỤNG");
        accessRecoverySettingsButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        accessRecoverySettingsButton.setOnClickListener(v -> openApplicationPermissionSettings());
        accessRecoverySettingsButton.setVisibility(View.GONE);
        LinearLayout.LayoutParams settingsParams = new LinearLayout.LayoutParams(-1, dp(40));
        settingsParams.setMargins(0, dp(3), 0, 0);
        accessRecoveryPanel.addView(accessRecoverySettingsButton, settingsParams);

        FrameLayout.LayoutParams panelParams = new FrameLayout.LayoutParams(-1, -2, Gravity.CENTER);
        panelParams.setMargins(dp(20), dp(20), dp(20), dp(20));
        root.addView(accessRecoveryPanel, panelParams);
    }

    private void resolveIncomingVideoUri(Uri uri, String title, String mimeType, int intentFlags) {
        if (uri == null) {
            showGestureHint("Không nhận được đường dẫn video");
            return;
        }
        pendingVideoUri = uri;
        pendingVideoTitle = title;
        pendingVideoMime = mimeType;
        if (accessRecoveryPanel != null) accessRecoveryPanel.setVisibility(View.GONE);
        if (gestureHint != null) gestureHint.setVisibility(View.GONE);

        int readFlags = intentFlags
            & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        if ((intentFlags & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0
                && (readFlags & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0
                && "content".equalsIgnoreCase(uri.getScheme())) {
            try {
                getContentResolver().takePersistableUriPermission(
                    uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                android.util.Log.i("VLNativeVideo", "Persisted read grant for " + uri);
            } catch (SecurityException | IllegalArgumentException persistError) {
                // Temporary Activity grants are still usable while this Activity is open.
                android.util.Log.w("VLNativeVideo", "Provider did not allow a persistent video grant.", persistError);
            }
        }

        final long requestGeneration = incomingVideoRequestGeneration.incrementAndGet();
        // Successful local-video loading stays silent; do not cover the video with status text.
        android.util.Log.i("VLNativeVideo", "EXT_VIDEO resolving uri=" + uri
            + " readGrant=" + ((readFlags & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0)
            + " persistedFlag=" + ((intentFlags & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0)
            + " videoPermission=" + hasVideoMediaPermission());

        incomingVideoExecutor.execute(() -> {
            try {
                LocalVideoSourceResolver.ResolvedSource source = LocalVideoSourceResolver.resolve(
                    getApplicationContext(), uri, title, mimeType);
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()
                            || requestGeneration != incomingVideoRequestGeneration.get()) return;
                    if (accessRecoveryPanel != null) accessRecoveryPanel.setVisibility(View.GONE);
                    launchResolvedVideoInMedia3(source);
                });
            } catch (Throwable error) {
                android.util.Log.e("VLNativeVideo", "LOCAL_VIDEO_RESOLVE_FAILED uri="
                    + uri + " grantFlags=0x" + Integer.toHexString(readFlags), error);
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()
                            || requestGeneration != incomingVideoRequestGeneration.get()) return;
                    if (clockView != null) clockView.setText("Không đọc được tệp video");
                    if (isAccessDeniedError(error)) {
                        showAccessRecoveryPanel("Không có quyền đọc video đã chọn. Cấp quyền video hoặc chọn lại tệp trong bộ nhớ máy.", false);
                    } else {
                        showGestureHint("Không mở được video: "
                            + (error.getMessage() == null || error.getMessage().trim().isEmpty()
                                ? "Không đọc được dữ liệu tệp." : error.getMessage()));
                    }
                });
            }
        });
    }

    private boolean isAccessDeniedError(Throwable error) {
        Throwable current = error;
        for (int depth = 0; current != null && depth < 8; depth++, current = current.getCause()) {
            if (current instanceof SecurityException) return true;
            String message = current.getMessage();
            if (message != null) {
                String normalized = message.toLowerCase(Locale.ROOT);
                if (normalized.contains("permission denied")
                        || normalized.contains("access denied")
                        || normalized.contains("không có quyền")
                        || normalized.contains("no permission")
                        || normalized.contains("not allowed")) return true;
            }
        }
        return false;
    }

    private void showAccessRecoveryPanel(String message, boolean showSettings) {
        if (accessRecoveryPanel == null) {
            showGestureHint(message);
            return;
        }
        if (accessRecoveryMessage != null) accessRecoveryMessage.setText(message);
        if (accessRecoverySettingsButton != null) {
            accessRecoverySettingsButton.setVisibility(showSettings ? View.VISIBLE : View.GONE);
        }
        if (gestureHint != null) gestureHint.setVisibility(View.GONE);
        accessRecoveryPanel.setVisibility(View.VISIBLE);
        setControlsVisible(true);
    }

    private boolean hasVideoMediaPermission() {
        if (Build.VERSION.SDK_INT >= 34) {
            return checkSelfPermission(android.Manifest.permission.READ_MEDIA_VIDEO)
                    == android.content.pm.PackageManager.PERMISSION_GRANTED
                || checkSelfPermission("android.permission.READ_MEDIA_VISUAL_USER_SELECTED")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            return checkSelfPermission(android.Manifest.permission.READ_MEDIA_VIDEO)
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }
        if (Build.VERSION.SDK_INT >= 23) {
            return checkSelfPermission(android.Manifest.permission.READ_EXTERNAL_STORAGE)
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private void requestVideoMediaPermission() {
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                boolean fullAccess = checkSelfPermission(android.Manifest.permission.READ_MEDIA_VIDEO)
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
                boolean selectedAccess = checkSelfPermission(
                    "android.permission.READ_MEDIA_VISUAL_USER_SELECTED")
                    == android.content.pm.PackageManager.PERMISSION_GRANTED;
                if (fullAccess) {
                    retryPendingVideoResolution();
                    return;
                }
                // If Android 14 granted selected-only access, request again from this
                // explicit button so the user can reselect/add the video URI.
                if (selectedAccess || !fullAccess) {
                    requestPermissions(new String[]{
                        android.Manifest.permission.READ_MEDIA_VIDEO,
                        "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"
                    }, REQUEST_VIDEO_ACCESS_PERMISSION);
                }
            } else if (Build.VERSION.SDK_INT >= 33) {
                if (hasVideoMediaPermission()) {
                    retryPendingVideoResolution();
                    return;
                }
                requestPermissions(new String[]{
                    android.Manifest.permission.READ_MEDIA_VIDEO
                }, REQUEST_VIDEO_ACCESS_PERMISSION);
            } else if (Build.VERSION.SDK_INT >= 23) {
                if (hasVideoMediaPermission()) {
                    retryPendingVideoResolution();
                    return;
                }
                requestPermissions(new String[]{
                    android.Manifest.permission.READ_EXTERNAL_STORAGE
                }, REQUEST_VIDEO_ACCESS_PERMISSION);
            } else {
                retryPendingVideoResolution();
            }
        } catch (Throwable error) {
            android.util.Log.e("VLNativeVideo", "Could not request video media permission.", error);
            showAccessRecoveryPanel("Không mở được hộp thoại cấp quyền video. Hãy chọn lại video bằng trình chọn Android.", true);
        }
    }

    private void retryPendingVideoResolution() {
        if (pendingVideoUri == null) {
            openVideoDocumentPicker();
            return;
        }
        int grantedFlags = checkUriPermission(
            pendingVideoUri, android.os.Process.myPid(), android.os.Process.myUid(),
            Intent.FLAG_GRANT_READ_URI_PERMISSION);
        android.util.Log.i("VLNativeVideo", "Retry selected URI permission flags=0x"
            + Integer.toHexString(grantedFlags) + " mediaPermission=" + hasVideoMediaPermission());
        resolveIncomingVideoUri(pendingVideoUri, pendingVideoTitle, pendingVideoMime,
            (grantedFlags & android.content.pm.PackageManager.PERMISSION_GRANTED) != 0
                ? Intent.FLAG_GRANT_READ_URI_PERMISSION : 0);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_VIDEO_ACCESS_PERMISSION) return;
        if (hasVideoMediaPermission()) {
            retryPendingVideoResolution();
        } else {
            showAccessRecoveryPanel(
                "Bạn chưa cấp quyền truy cập video. Hãy cho phép quyền Video hoặc chọn lại tệp bằng trình chọn Android.",
                true
            );
        }
    }

    private void openVideoDocumentPicker() {
        try {
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            picker.addCategory(Intent.CATEGORY_OPENABLE);
            picker.setType("*/*");
            picker.putExtra(Intent.EXTRA_MIME_TYPES,
                new String[]{"video/*", "application/octet-stream"});
            picker.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            startActivityForResult(picker, REQUEST_VIDEO_DOCUMENT_PICKER);
        } catch (Throwable error) {
            android.util.Log.e("VLNativeVideo", "Could not launch Android video document picker.", error);
            showAccessRecoveryPanel("Không mở được trình chọn video của Android: "
                + (error.getMessage() == null ? "Lỗi không xác định." : error.getMessage()), true);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, @Nullable Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_VIDEO_DOCUMENT_PICKER) return;
        if (resultCode != Activity.RESULT_OK || data == null) {
            showAccessRecoveryPanel("Chưa chọn lại video. Hãy thử cấp quyền hoặc chọn một tệp khác.", false);
            return;
        }
        Uri selectedUri = data.getData();
        if (selectedUri == null && data.getClipData() != null
                && data.getClipData().getItemCount() > 0) {
            selectedUri = data.getClipData().getItemAt(0).getUri();
        }
        if (selectedUri == null) {
            showAccessRecoveryPanel("Trình chọn Android không trả về tệp video.", false);
            return;
        }
        String title = selectedUri.getLastPathSegment();
        if (title == null || title.trim().isEmpty()) title = "Video";
        resolveIncomingVideoUri(selectedUri, title, data.getType(), data.getFlags());
    }

    private void openApplicationPermissionSettings() {
        try {
            Intent settings = new Intent(
                android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + getPackageName())
            );
            resumeAfterPermissionSettings = true;
            startActivity(settings);
        } catch (Throwable error) {
            resumeAfterPermissionSettings = false;
            showGestureHint("Không mở được cài đặt quyền ứng dụng.");
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!resumeAfterPermissionSettings) return;
        resumeAfterPermissionSettings = false;
        if (hasVideoMediaPermission()) {
            retryPendingVideoResolution();
        } else {
            showAccessRecoveryPanel(
                "Quyền truy cập video vẫn chưa được bật. Hãy cấp quyền hoặc chọn lại video.",
                true
            );
        }
    }

    private void launchResolvedVideoInMedia3(LocalVideoSourceResolver.ResolvedSource source) {
        if (source == null || source.uri == null) {
            showGestureHint("Không xác định được tệp video");
            return;
        }
        if (titleView != null) titleView.setText(source.title);
        Intent serviceIntent = new Intent(this, NativeVideoPlaybackService.class);
        serviceIntent.setAction(NativeVideoPlaybackService.ACTION_START_VIDEO);
        serviceIntent.putExtra("uri", source.uri.toString());
        serviceIntent.putExtra("title", source.title);
        if (source.mimeType != null && !source.mimeType.trim().isEmpty()) {
            serviceIntent.putExtra("mimeType", source.mimeType);
        }
        try {
            // All content:// sources have already been staged to app-private cache.
            // Keep the data URI for service diagnostics, but there is no temporary
            // Gallery/Files permission to forward across the service boundary.
            serviceIntent.setData(source.uri);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent);
            } else {
                startService(serviceIntent);
            }
            android.util.Log.i("VLNativeVideo", "EXT_VIDEO forwarded_to_media3"
                + " scheme=" + source.uri.getScheme()
                + " staged=" + source.copiedToCache
                + " bytes=" + source.sizeBytes
                + " mimeType=" + (source.mimeType == null || source.mimeType.isEmpty() ? "sniff" : source.mimeType));
            // Do not show a success toast over the video; playback should stay unobstructed.
        } catch (Throwable error) {
            android.util.Log.e("VLNativeVideo", "Could not start Media3 for resolved video.", error);
            if (clockView != null) clockView.setText("Không khởi chạy được Media3");
            showGestureHint("Không khởi chạy được Media3: " + String.valueOf(error.getMessage()));
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        startIncomingVideoPlayback(intent);
    }

    private void connectSession() {
        SessionToken token = new SessionToken(
            this, new ComponentName(this, NativeVideoPlaybackService.class)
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
                if (getIntent().getBooleanExtra(EXTRA_ENTER_PIP_ON_CONNECT, false)) {
                    handler.postDelayed(this::enterRequestedPictureInPicture, 250L);
                }
            } catch (Throwable error) {
                android.util.Log.e("VLNativeVideo", "Media3 session connection failed", error);
                showGestureHint("Không kết nối được Media3");
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private boolean onGesture(View view, MotionEvent event) {
        if (scaleGestureDetector != null) scaleGestureDetector.onTouchEvent(event);
        if (pinchInProgress || event.getPointerCount() > 1) {
            handler.removeCallbacks(longPress);
            if (event.getActionMasked() == MotionEvent.ACTION_UP
                    || event.getActionMasked() == MotionEvent.ACTION_CANCEL) {
                pinchInProgress = false;
                gestureMode = 0;
                handler.postDelayed(() -> {
                    if (gestureHint != null) gestureHint.setVisibility(View.GONE);
                }, 900L);
                scheduleHideControls();
            }
            return true;
        }
        boolean gesturesEnabled = getSharedPreferences("vl_native_player_settings", MODE_PRIVATE)
            .getBoolean("gesture_controls", true);
        if (!gesturesEnabled) {
            if (event.getActionMasked() == MotionEvent.ACTION_UP) {
                setControlsVisible(!controlsVisible);
            }
            return true;
        }
        if (gestureDetector != null) gestureDetector.onTouchEvent(event);
        float x = event.getX();
        float y = event.getY();
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN: {
                downX = x;
                downY = y;
                gestureMode = 0;
                longPressActive = false;
                downPositionMs = controller == null ? 0L : Math.max(0L, controller.getCurrentPosition());
                downPlaybackSpeed = controller == null ? 1f : controller.getPlaybackParameters().speed;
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
                    long deltaSeconds = Math.round((previewPositionMs - downPositionMs) / 1000f);
                    String deltaLabel = (deltaSeconds >= 0 ? "+" : "−")
                        + Math.abs(deltaSeconds) + " giây";
                    showGestureHint("⏩  " + deltaLabel + "\\n" + formatTime(previewPositionMs)
                        + " / " + formatTime(duration > 0L ? duration : previewPositionMs));
                } else if (gestureMode == 2) {
                    float value = clampFloat(downBrightness - dy / Math.max(1f, view.getHeight()), 0.03f, 1f);
                    setWindowBrightness(value);
                    showGestureHint("☀  ĐỘ SÁNG\\n" + Math.round(value * 100f) + "%");
                } else if (gestureMode == 3 && audioManager != null) {
                    int max = Math.max(1, audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
                    int value = Math.round(downVolume - dy / Math.max(1f, view.getHeight()) * max);
                    value = Math.max(0, Math.min(max, value));
                    audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, value, 0);
                    showGestureHint("🔊  ÂM LƯỢNG\\n" + Math.round(value * 100f / max) + "%");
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
                            controller.setPlaybackSpeed(downPlaybackSpeed);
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
                    showGestureHint("⏩  ĐÃ TUA ĐẾN\\n" + formatTime(previewPositionMs));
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

    private void showAudioSubtitleMenu() {
        if (controller == null) return;
        new AlertDialog.Builder(this)
            .setTitle("Âm thanh và phụ đề")
            .setItems(new String[]{"Chọn âm thanh", "Chọn phụ đề"}, (dialog, which) -> {
                if (which == 0) showTrackTypeMenu(C.TRACK_TYPE_AUDIO, "Chọn âm thanh");
                else showTrackTypeMenu(C.TRACK_TYPE_TEXT, "Chọn phụ đề");
            })
            .setNegativeButton("Đóng", null)
            .show();
    }

    private void showTrackTypeMenu(int trackType, String title) {
        if (controller == null) return;
        List<TrackChoice> choices = new ArrayList<>();
        for (Tracks.Group group : controller.getCurrentTracks().getGroups()) {
            if (group.getType() != trackType) continue;
            for (int i = 0; i < group.length; i++) {
                if (!group.isTrackSupported(i)) continue;
                Format format = group.getTrackFormat(i);
                String label = format.label;
                if (label == null || label.trim().isEmpty()) label = format.language;
                if (label == null || label.trim().isEmpty()) {
                    label = (trackType == C.TRACK_TYPE_AUDIO ? "Âm thanh " : "Phụ đề ") + (choices.size() + 1);
                }
                if (trackType == C.TRACK_TYPE_AUDIO && format.channelCount > 0) {
                    label += " · " + format.channelCount + " kênh";
                }
                if (group.isTrackSelected(i)) label += " · Đang chọn";
                choices.add(new TrackChoice(group, i, label));
            }
        }
        if (choices.isEmpty()) {
            new AlertDialog.Builder(this)
                .setTitle(title)
                .setMessage(trackType == C.TRACK_TYPE_AUDIO
                    ? "Nguồn video không cung cấp lựa chọn âm thanh riêng."
                    : "Nguồn video không có phụ đề tích hợp. Bạn vẫn có thể dùng phụ đề ngoài nếu nguồn hỗ trợ.")
                .setPositiveButton("Đóng", null)
                .show();
            return;
        }

        boolean subtitles = trackType == C.TRACK_TYPE_TEXT;
        String[] labels = new String[choices.size() + 1];
        labels[0] = subtitles ? "Tắt phụ đề" : "Tự động";
        for (int i = 0; i < choices.size(); i++) labels[i + 1] = choices.get(i).label;

        new AlertDialog.Builder(this)
            .setTitle(title)
            .setItems(labels, (dialog, which) -> {
                if (controller == null) return;
                androidx.media3.common.TrackSelectionParameters.Builder builder =
                    controller.getTrackSelectionParameters().buildUpon()
                        .clearOverridesOfType(trackType)
                        .setTrackTypeDisabled(trackType, subtitles && which == 0);
                if (which > 0) {
                    TrackChoice selected = choices.get(which - 1);
                    builder.setTrackTypeDisabled(trackType, false);
                    builder.addOverride(new TrackSelectionOverride(
                        selected.group.getMediaTrackGroup(), Collections.singletonList(selected.trackIndex)
                    ));
                }
                controller.setTrackSelectionParameters(builder.build());
                setControlsVisible(true);
            })
            .setNegativeButton("Hủy", null)
            .show();
    }

    private void toggleResizeMode(TextView button) {
        zoomMode = !zoomMode;
        playerView.setResizeMode(zoomMode
            ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM
            : AspectRatioFrameLayout.RESIZE_MODE_FIT);
        button.setText(zoomMode ? "Vừa khung" : "Phóng đầy");
        setControlsVisible(true);
    }

    private void rotateVideoManually() {
        int orientation = getResources().getConfiguration().orientation;
        int next = orientation == Configuration.ORIENTATION_LANDSCAPE
            ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            : ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE;
        setRequestedOrientation(next);
        try {
            int autoRotate = Settings.System.getInt(
                getContentResolver(), Settings.System.ACCELEROMETER_ROTATION, 0);
            if (autoRotate == 0) {
                showGestureHint("Đã xoay thủ công. Muốn tự xoay, bật Tự động xoay trên thanh trạng thái.");
            } else {
                showGestureHint("Đã xoay video 90°");
            }
        } catch (Throwable ignored) {
            showGestureHint("Đã xoay video 90°");
        }
        setControlsVisible(true);
    }

    private void toggleImmersive() {
        immersive = !immersive;
        if (immersive) enterImmersiveMode();
        else exitImmersiveMode();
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
            if (getSharedPreferences("vl_native_player_settings", MODE_PRIVATE)
                    .getBoolean("auto_hide_controls", true)) {
                handler.postDelayed(hideControls, CONTROLS_HIDE_MS);
            }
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
            Intent stopIntent = new Intent(this, NativeVideoPlaybackService.class);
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

    private int pipLaunchAttempts = 0;

    private void enterRequestedPictureInPicture() {
        if (isFinishing() || isDestroyed() || isInPictureInPictureMode()) return;
        if (controller == null || !controller.isPlaying()) {
            if (++pipLaunchAttempts < 20) handler.postDelayed(this::enterRequestedPictureInPicture, 250L);
            else showGestureHint("Video chưa sẵn sàng để phát nổi");
            return;
        }
        try {
            refreshPictureInPictureParams();
            boolean entered = enterPictureInPictureMode(buildPictureInPictureParams());
            if (!entered) showGestureHint("HONOR chưa cho phép mở PiP lúc này");
        } catch (Throwable error) {
            android.util.Log.e("VLNativeVideo", "Requested Media3 PiP failed", error);
            showGestureHint("Không mở được cửa sổ Media3 nổi");
        }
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
        ViLuongBridgePlugin.emitVideoPipModeChanged(inPictureInPictureMode);
        if (inPictureInPictureMode) {
            setControlsVisible(false);
            if (gestureLayer != null) gestureLayer.setVisibility(View.GONE);
        } else {
            if (gestureLayer != null) gestureLayer.setVisibility(View.VISIBLE);
            setControlsVisible(true);
            refreshPictureInPictureParams();
        }
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // HONOR/MagicOS can restore system bars when the Activity regains focus
        // after a video surface/rotation transition. Reapply only while immersive
        // mode is enabled; explicit user exit remains respected.
        if (hasFocus && immersive && root != null) {
            handler.removeCallbacks(reapplyImmersiveMode);
            handler.postDelayed(reapplyImmersiveMode, 120L);
        }
    }

    private final Runnable reapplyImmersiveMode = this::enterImmersiveMode;

    @Override protected void onStart() {
        super.onStart();
        // This Activity owns the shared Media3 output while visible. Detach the
        // MainActivity TextureView before attaching this Activity's PlayerView.
        ViLuongBridgePlugin.emitNativeVideoActivityActive(true);
        // Reattach the Activity surface when returning from background. The
        // Media3 service retains ownership of playback while the surface is absent.
        if (playerView != null && controller != null && !isInPictureInPictureMode()) {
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
            if (isFinishing() && !handingOffToFloatingOverlay) {
                stopSharedSession();
            }
            if (playerView != null) playerView.setPlayer(null);
        }
        super.onStop();
    }
    @Override protected void onDestroy() {
        incomingVideoRequestGeneration.incrementAndGet();
        incomingVideoExecutor.shutdownNow();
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
        if (playerView != null) {
            playerView.setScaleX(1f);
            playerView.setScaleY(1f);
        }
        // Notify TabWeb to restore the MainActivity Media3 TextureView after this
        // Activity relinquishes the shared MediaSession output (including PiP close).
        ViLuongBridgePlugin.emitVideoPipModeChanged(false);
        ViLuongBridgePlugin.emitNativeVideoActivityActive(false);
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
        view.setPadding(dp(7), dp(6), dp(7), dp(6));
        view.setBackground(rubySettingsBackground());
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

    private void showPlayerSettings() {
        if (settingsOverlay != null) {
            settingsOverlay.setVisibility(View.VISIBLE);
            return;
        }
        final android.content.SharedPreferences prefs =
            getSharedPreferences("vl_native_player_settings", MODE_PRIVATE);

        FrameLayout scrim = new FrameLayout(this);
        scrim.setBackgroundColor(0x66030A18);
        scrim.setClickable(true);
        scrim.setOnClickListener(v -> closePlayerSettings());

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(18), dp(16), dp(18), dp(16));
        GradientDrawable glass = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{0xD9F3F5F7, 0xC78A929B, 0xD9DCE1E6}
        );
        glass.setCornerRadius(dp(26));
        glass.setStroke(dp(1), 0xF2FFFFFF);
        panel.setBackground(glass);
        panel.setElevation(dp(24));
        panel.setOnClickListener(v -> {});

        LinearLayout header = new LinearLayout(this);
        header.setGravity(Gravity.CENTER_VERTICAL);
        TextView gear = label("⚙", 27);
        gear.setTextColor(0xFFFF496B);
        header.addView(gear, new LinearLayout.LayoutParams(dp(42), dp(44)));
        TextView heading = label("CÀI ĐẶT TRÌNH PHÁT", 16);
        heading.setTypeface(null, android.graphics.Typeface.BOLD);
        header.addView(heading, new LinearLayout.LayoutParams(0, -2, 1f));
        TextView close = button("✕");
        close.setBackground(rubySettingsBackground());
        close.setOnClickListener(v -> closePlayerSettings());
        header.addView(close, new LinearLayout.LayoutParams(dp(42), dp(42)));
        panel.addView(header);

        TextView sub = label("LIQUID GLASS  ·  RUBY EDITION", 10);
        sub.setTextColor(0xFFB9C9E8);
        sub.setPadding(dp(4), dp(2), 0, dp(12));
        panel.addView(sub);

        ScrollView scroll = new ScrollView(this);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(0, dp(4), 0, dp(8));
        addSettingsSection(content, "PHÁT VIDEO");
        addRubySetting(content, prefs, "Tự ẩn thanh điều khiển", "auto_hide_controls", true,
            enabled -> { if (enabled) scheduleHideControls(); else handler.removeCallbacks(hideControls); });
        addRubySetting(content, prefs, "Giữ màn hình sáng", "keep_screen_on", true,
            enabled -> { if (enabled) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
        addRubySetting(content, prefs, "Tự động phát lại video", "repeat_video", false, null);
        addSettingsSection(content, "ĐIỀU KHIỂN");
        addRubySetting(content, prefs, "Điều khiển bằng cử chỉ", "gesture_controls", true, null);
        addSettingsSection(content, "TIỆN ÍCH");
        addSettingsAction(content, "Hẹn giờ tắt phát", "Chọn thời gian  ›", this::showSleepTimerMenu);
        addSettingsAction(content, "Âm thanh và phụ đề", "Thiết lập  ›", this::showAudioSubtitleMenu);
        addSettingsAction(content, "Thông tin video", "Xem chi tiết  ›", this::showVideoInfo);
        scroll.addView(content);
        panel.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1f));

        int availableWidth = getResources().getDisplayMetrics().widthPixels;
        int settingsWidth = Math.min(dp(430), Math.round(availableWidth * 0.88f));
        FrameLayout.LayoutParams panelParams = new FrameLayout.LayoutParams(
            settingsWidth, -1, Gravity.CENTER);
        panelParams.setMargins(dp(8), dp(8), dp(8), dp(8));
        scrim.addView(panel, panelParams);
        settingsOverlay = scrim;
        root.addView(settingsOverlay, new FrameLayout.LayoutParams(-1, -1));
        handler.removeCallbacks(hideControls);
    }

    private interface SettingChanged { void onChanged(boolean enabled); }

    private void addSettingsSection(LinearLayout parent, String title) {
        TextView section = label(title, 11);
        section.setTextColor(0xFF424A53);
        section.setTypeface(null, android.graphics.Typeface.BOLD);
        section.setPadding(dp(4), dp(14), 0, dp(5));
        parent.addView(section);
    }

    private void addRubySetting(LinearLayout parent,
            android.content.SharedPreferences prefs, String title, String key,
            boolean defaultValue, @Nullable SettingChanged callback) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(10), dp(8), dp(8), dp(8));
        GradientDrawable rowBg = settingsRowBackground();
        row.setBackground(rowBg);
        TextView name = label(title, 13);
        row.addView(name, new LinearLayout.LayoutParams(0, -2, 1f));
        TextView toggle = button("");
        LinearLayout.LayoutParams toggleParams = new LinearLayout.LayoutParams(dp(66), dp(34));
        toggleParams.setMargins(dp(8), 0, 0, 0);
        row.addView(toggle, toggleParams);
        Runnable render = () -> {
            boolean enabled = prefs.getBoolean(key, defaultValue);
            toggle.setText(enabled ? "BẬT" : "TẮT");
            toggle.setTextColor(Color.WHITE);
            toggle.setBackground(enabled ? rubySettingsBackground() : inactiveToggleBackground());
        };
        toggle.setOnClickListener(v -> {
            boolean enabled = !prefs.getBoolean(key, defaultValue);
            prefs.edit().putBoolean(key, enabled).apply();
            render.run();
            if (callback != null) callback.onChanged(enabled);
        });
        render.run();
        LinearLayout.LayoutParams rowParams = new LinearLayout.LayoutParams(-1, -2);
        rowParams.bottomMargin = dp(6);
        parent.addView(row, rowParams);
    }

    private void addSettingsAction(LinearLayout parent, String title, String value, Runnable action) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(10), dp(12), dp(10), dp(12));
        row.setBackground(settingsRowBackground());
        TextView name = label(title, 13);
        row.addView(name, new LinearLayout.LayoutParams(0, -2, 1f));
        TextView detail = label(value, 11);
        detail.setTextColor(0xFF4A535D);
        row.addView(detail);
        row.setClickable(true);
        row.setOnClickListener(v -> action.run());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.bottomMargin = dp(6);
        parent.addView(row, params);
    }

    private void closePlayerSettings() {
        if (settingsOverlay != null) {
            root.removeView(settingsOverlay);
            settingsOverlay = null;
        }
        setControlsVisible(true);
    }

    private GradientDrawable inactiveToggleBackground() {
        GradientDrawable shape = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{0xD9E8EBEF, 0xB9AAB2BB, 0xD9DDE2E7}
        );
        shape.setCornerRadius(dp(12));
        shape.setStroke(dp(1), 0xF2FFFFFF);
        return shape;
    }

    private GradientDrawable settingsRowBackground() {
        GradientDrawable shape = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{0x9EF7F8FA, 0x7F929BA5, 0xA8D9DEE3}
        );
        shape.setCornerRadius(dp(14));
        shape.setStroke(dp(1), 0xD9FFFFFF);
        return shape;
    }

    private void showMorePlayerSettings() {
        new AlertDialog.Builder(this)
            .setTitle("Tính năng trình phát")
            .setItems(new String[]{"Hẹn giờ tắt phát", "Âm thanh và phụ đề", "Thông tin video"}, (d, which) -> {
                if (which == 0) showSleepTimerMenu();
                else if (which == 1) showAudioSubtitleMenu();
                else showVideoInfo();
            })
            .setNegativeButton("Đóng", null)
            .show();
    }

    private void showSleepTimerMenu() {
        final String[] labels = {"15 phút", "30 phút", "45 phút", "60 phút", "90 phút"};
        final long[] delays = {15L, 30L, 45L, 60L, 90L};
        new AlertDialog.Builder(this).setTitle("Hẹn giờ dừng phát")
            .setItems(labels, (d, which) -> {
                handler.removeCallbacks(sleepTimer);
                handler.postDelayed(sleepTimer, delays[which] * 60_000L);
                showGestureHint("Đã hẹn dừng sau " + labels[which]);
            })
            .setNeutralButton("Hủy hẹn giờ", (d, which) -> {
                handler.removeCallbacks(sleepTimer);
                showGestureHint("Đã hủy hẹn giờ");
            }).setNegativeButton("Đóng", null).show();
    }

    private final Runnable sleepTimer = () -> {
        if (controller != null) controller.pause();
        showGestureHint("Đã dừng phát theo hẹn giờ");
    };

    private void showVideoInfo() {
        if (controller == null) return;
        String info = "Thời lượng: " + formatTime(safeDuration())
            + "\\nTốc độ phát: " + controller.getPlaybackParameters().speed + "×"
            + "\\nTrạng thái: " + (controller.isPlaying() ? "Đang phát" : "Đang tạm dừng");
        new AlertDialog.Builder(this).setTitle("Thông tin video")
            .setMessage(info).setPositiveButton("Đóng", null).show();
    }

    private GradientDrawable rubySettingsBackground() {
        GradientDrawable shape = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{0xE8FF9AAC, 0xE8FF174F, 0xD9C9003A}
        );
        shape.setCornerRadius(dp(15));
        shape.setStroke(dp(1), 0xF5FFE5EB);
        return shape;
    }

    private GradientDrawable panelBackground() {
        GradientDrawable shape = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{0xB8F4F6F8, 0x9A858E98, 0xB8DCE1E6}
        );
        shape.setCornerRadius(dp(18));
        shape.setStroke(dp(1), 0xE6FFFFFF);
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
