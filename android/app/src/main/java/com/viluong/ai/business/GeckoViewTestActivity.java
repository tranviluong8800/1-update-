package com.viluong.ai.business;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Temporary, isolated GeckoView diagnostic surface.
 * It displays discovered HTTP(S) HTML media URLs only; it does not start playback.
 */
public final class GeckoViewTestActivity extends Activity {
    private GeckoViewEngine engine;
    private EditText addressInput;
    private TextView statusText;
    private TextView candidatesText;
    private FrameLayout browserContainer;
    private final Set<String> candidates = new LinkedHashSet<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(12), dp(12), dp(12), dp(8));
        root.setBackgroundColor(Color.rgb(12, 20, 38));

        TextView heading = new TextView(this);
        heading.setText("GECKOVIEW · KIỂM TRA NGUỒN MEDIA");
        heading.setTextColor(Color.WHITE);
        heading.setTextSize(17);
        heading.setGravity(Gravity.CENTER_VERTICAL);
        heading.setPadding(0, 0, 0, dp(8));
        root.addView(heading, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        addressInput = new EditText(this);
        addressInput.setSingleLine(true);
        addressInput.setTextColor(Color.WHITE);
        addressInput.setHintTextColor(Color.LTGRAY);
        addressInput.setHint("Nhập địa chỉ website https://...");
        addressInput.setTextSize(14);
        root.addView(addressInput, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        Button openButton = new Button(this);
        openButton.setText("MỞ WEBSITE");
        openButton.setOnClickListener(v -> loadAddress());
        actions.addView(openButton, new LinearLayout.LayoutParams(0, dp(48), 1f));

        Button clearButton = new Button(this);
        clearButton.setText("XÓA URL");
        clearButton.setOnClickListener(v -> {
            candidates.clear();
            candidatesText.setText("Chưa phát hiện URL media.");
            statusText.setText("Đã xóa danh sách URL.");
        });
        actions.addView(clearButton, new LinearLayout.LayoutParams(0, dp(48), 1f));
        root.addView(actions);

        statusText = new TextView(this);
        statusText.setTextColor(Color.rgb(130, 210, 255));
        statusText.setTextSize(12);
        statusText.setText("Đang khởi tạo GeckoView...");
        statusText.setPadding(0, dp(6), 0, dp(6));
        root.addView(statusText);

        browserContainer = new FrameLayout(this);
        browserContainer.setBackgroundColor(Color.BLACK);
        LinearLayout.LayoutParams browserParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
        root.addView(browserContainer, browserParams);

        TextView resultHeading = new TextView(this);
        resultHeading.setText("URL MEDIA PHÁT HIỆN ĐƯỢC (chỉ audio/video HTML5)");
        resultHeading.setTextColor(Color.WHITE);
        resultHeading.setTextSize(12);
        resultHeading.setPadding(0, dp(8), 0, dp(4));
        root.addView(resultHeading);

        ScrollView resultScroll = new ScrollView(this);
        candidatesText = new TextView(this);
        candidatesText.setTextColor(Color.rgb(220, 230, 245));
        candidatesText.setTextSize(12);
        candidatesText.setTextIsSelectable(true);
        candidatesText.setText("Chưa phát hiện URL media.");
        resultScroll.addView(candidatesText);
        root.addView(resultScroll, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, dp(130)));

        setContentView(root);

        engine = new GeckoViewEngine(this);
        engine.setMediaCandidateListener(candidate -> runOnUiThread(() -> addCandidate(candidate)));
        engine.attachTo(browserContainer);
        statusText.setText("GeckoView đã mở. Mở website rồi nhấn phát audio/video để dò URL.");
        addressInput.setText("https://");
    }

    private void loadAddress() {
        String raw = addressInput.getText() == null ? "" : addressInput.getText().toString().trim();
        if (raw.isEmpty()) {
            addressInput.setError("Nhập địa chỉ website");
            return;
        }
        if (!raw.matches("(?i)^https?://.*")) raw = "https://" + raw;
        Uri uri = Uri.parse(raw);
        if (uri.getHost() == null || uri.getHost().trim().isEmpty()
                || !("http".equalsIgnoreCase(uri.getScheme())
                    || "https".equalsIgnoreCase(uri.getScheme()))) {
            addressInput.setError("Chỉ hỗ trợ địa chỉ HTTP/HTTPS hợp lệ");
            return;
        }
        addressInput.setText(raw);
        statusText.setText("Đang mở: " + raw);
        engine.loadUri(raw);
    }

    private void addCandidate(GeckoViewEngine.MediaCandidate candidate) {
        if (candidate == null || candidate.url == null || !candidates.add(candidate.url)) return;
        StringBuilder out = new StringBuilder();
        int index = 1;
        for (String url : candidates) {
            if (out.length() > 0) out.append("\n\n");
            out.append(index++).append(". ").append(url);
        }
        candidatesText.setText(out.toString());
        statusText.setText("Đã phát hiện " + candidates.size()
            + " URL media. Chạm giữ URL để sao chép; chưa tự động phát.");
        candidatesText.setOnLongClickListener(v -> {
            ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (clipboard != null) {
                String allUrls = String.join("\n", candidates);
                clipboard.setPrimaryClip(ClipData.newPlainText("Vĩ Lương media URLs", allUrls));
                Toast.makeText(this, "Đã sao chép danh sách URL media", Toast.LENGTH_SHORT).show();
            }
            return true;
        });
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    public void onBackPressed() {
        finish();
    }

    @Override
    protected void onDestroy() {
        if (engine != null) {
            engine.setMediaCandidateListener(null);
            engine.close();
            engine = null;
        }
        super.onDestroy();
    }
}
