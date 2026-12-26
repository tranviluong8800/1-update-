package com.viluong.ai.business;

import android.net.Uri;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import java.util.function.Consumer;

/** Android-host callbacks required by the embedded native browser. */
public interface NativeEmbeddedBrowserHost {
    void requestEmbeddedBrowserPermissions(String[] permissions, Consumer<Boolean> callback);
    boolean launchEmbeddedBrowserFileChooser(
        ValueCallback<Uri[]> callback,
        WebChromeClient.FileChooserParams params
    );
    void setVideoOrientationMode(String mode);
}
