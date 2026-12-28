package com.viluong.liveupdateprobe;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public final class ProbeActivity extends Activity {
    private static final String CHANNEL_ID = "live_update_probe";
    private static final int NOTIFICATION_ID = 7301;
    private static final int REQUEST_NOTIFICATIONS = 7302;
    private NotificationManager notificationManager;
    private int progress = 15;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        notificationManager = getSystemService(NotificationManager.class);
        createChannel();
        buildScreen();
    }

    private void buildScreen() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(28, 36, 28, 28);
        root.setGravity(Gravity.CENTER_HORIZONTAL);

        TextView title = new TextView(this);
        title.setText("LIVE UPDATE — KIỂM TRA HONOR");
        title.setTextSize(20);
        title.setTextColor(Color.BLACK);
        root.addView(title);

        TextView note = new TextView(this);
        note.setPadding(0, 18, 0, 22);
        note.setText("Ứng dụng thử nghiệm độc lập. Chỉ gửi thông báo tiến trình chuẩn Android; không vẽ giao diện Capsule, không dùng MediaSession và không can thiệp app chính.");
        root.addView(note);

        addButton(root, "1. Bắt đầu Live Update", this::startUpdate);
        addButton(root, "2. Cập nhật tiến trình", this::advanceUpdate);
        addButton(root, "3. Kết thúc / thu hồi", this::endUpdate);
        addButton(root, "Mở cài đặt quyền Live Updates", this::openPromotionSettings);

        setContentView(root);
    }

    private void addButton(LinearLayout root, String label, Runnable action) {
        Button button = new Button(this);
        button.setText(label);
        button.setOnClickListener(v -> action.run());
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = 10;
        root.addView(button, lp);
    }

    private void createChannel() {
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, "Live Update thử nghiệm", NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("Thông báo tiến trình để kiểm tra khả năng HONOR hiển thị Live Updates.");
        notificationManager.createNotificationChannel(channel);
    }

    private boolean ensurePermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS);
            return false;
        }
        return true;
    }

    private void startUpdate() {
        if (!ensurePermission()) return;
        progress = 15;
        postProgress("Đang di chuyển", "Đã bắt đầu hành trình thử nghiệm");
    }

    private void advanceUpdate() {
        if (!ensurePermission()) return;
        progress = Math.min(100, progress + 20);
        postProgress(progress >= 100 ? "Sắp đến nơi" : "Đang di chuyển",
            "Tiến trình thử nghiệm: " + progress + "%");
    }

    private void postProgress(String title, String text) {
        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_map)
            .setContentTitle(title)
            .setContentText(text)
            .setCategory(Notification.CATEGORY_PROGRESS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setColorized(false)
            .setContentIntent(PendingIntent.getActivity(this, 0,
                new Intent(this, ProbeActivity.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));

        if (Build.VERSION.SDK_INT >= 36) {
            Notification.ProgressStyle style = new Notification.ProgressStyle()
                .addProgressSegment(new Notification.ProgressStyle.Segment(100).setColor(Color.rgb(35, 110, 220)))
                .setProgress(progress)
                .setStyledByProgress(true);
            builder.setStyle(style);
            builder.setRequestPromotedOngoing(true);
        } else {
            builder.setProgress(100, progress, false);
        }
        notificationManager.notify(NOTIFICATION_ID, builder.build());
    }

    private void openPromotionSettings() {
        // Android exposes app notification settings consistently. Promoted/Live
        // Update eligibility is system- and device-controlled; do not rely on
        // a non-public or unavailable Settings action.
        openAppNotificationSettings();
    }

    private void openAppNotificationSettings() {
        Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
        try {
            startActivity(intent);
        } catch (Exception ignored) {
            startActivity(new Intent(Settings.ACTION_SETTINGS));
        }
    }

    private void endUpdate() {
        notificationManager.cancel(NOTIFICATION_ID);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQUEST_NOTIFICATIONS && results.length > 0 &&
            results[0] == PackageManager.PERMISSION_GRANTED) {
            startUpdate();
        }
    }
}
