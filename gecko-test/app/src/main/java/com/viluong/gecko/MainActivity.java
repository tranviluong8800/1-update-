package com.viluong.gecko;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Toast;

import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoView;
import org.mozilla.geckoview.MediaSession;

public final class MainActivity extends Activity {
    private static GeckoRuntime runtime;
    private GeckoSession session;
    private PlayService.MediaObserver mediaObserver;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestNotificationPermissionIfNeeded();

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(12, 8, 12, 0);

        EditText address = new EditText(this);
        address.setSingleLine(true);
        address.setHint("Nhập URL để thử media");
        address.setText("https://www.youtube.com");
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        root.addView(address, new LinearLayout.LayoutParams(-1, -2));

        GeckoView view = new GeckoView(this);
        root.addView(view, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);

        if (runtime == null) runtime = GeckoRuntime.create(getApplicationContext());
        session = new GeckoSession();
        session.setMediaSessionDelegate(new MediaSession.Delegate() {
            @Override
            public void onActivated(GeckoSession s, MediaSession m) {
                PlayService.setMediaSession(m);
            }

            @Override
            public void onMetadata(GeckoSession s, MediaSession m, MediaSession.Metadata data) {
                PlayService.updateMetadata(data.title, data.artist, data.album);
            }

            @Override
            public void onPlay(GeckoSession s, MediaSession m) {
                PlayService.setMediaSession(m);
                PlayService.setPlayback(true);
                startPlaybackService();
                s.setPriorityHint(GeckoSession.PRIORITY_HIGH);
            }

            @Override
            public void onPause(GeckoSession s, MediaSession m) {
                PlayService.setPlayback(false);
            }

            @Override
            public void onPositionState(GeckoSession s, MediaSession m, MediaSession.PositionState p) {
                PlayService.updatePosition((long) (p.position * 1000L), (long) (p.duration * 1000L));
            }

            @Override
            public void onDeactivated(GeckoSession s, MediaSession m) {
                PlayService.clearMediaSession(m);
            }
        });

        session.open(runtime);
        view.setSession(session);

        address.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO) {
                String url = address.getText().toString().trim();
                if (!url.isEmpty()) {
                    if (!url.matches("^[a-zA-Z][a-zA-Z0-9+.-]*://.*")) url = "https://" + url;
                    session.loadUri(url);
                }
                return true;
            }
            return false;
        });

        session.loadUri("https://www.youtube.com");
        Toast.makeText(this, "Bản thử nghiệm GeckoView độc lập", Toast.LENGTH_LONG).show();
    }

    private void startPlaybackService() {
        Intent intent = new Intent(this, PlayService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent);
        else startService(intent);
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 101);
        }
    }

    @Override
    public void onBackPressed() {
        if (session != null && session.getNavigationDelegate() != null) {
            session.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        // Do not stop the playback service just because the Activity is recreated.
        // Close the browser session only when the user actually finishes this probe.
        if (isFinishing() && session != null) {
            session.close();
            stopService(new Intent(this, PlayService.class));
        }
        super.onDestroy();
    }
}
