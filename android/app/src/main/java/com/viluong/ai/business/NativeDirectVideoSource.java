package com.viluong.ai.business;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Strict URL and MIME checks shared by the native direct-video launch path. */
public final class NativeDirectVideoSource {
    private NativeDirectVideoSource() {}

    public static boolean isAllowedHttpUrl(String rawUrl) {
        if (rawUrl == null) return false;
        String value = rawUrl.trim();
        if (value.isEmpty()) return false;
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (Character.isWhitespace(c) || Character.isISOControl(c)) return false;
        }
        try {
            URI uri = new URI(value);
            String scheme = uri.getScheme();
            return ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme))
                && uri.getHost() != null
                && !uri.getHost().trim().isEmpty()
                && uri.getUserInfo() == null;
        } catch (URISyntaxException | IllegalArgumentException error) {
            return false;
        }
    }

    /** Returns an explicit MIME type for common direct streams, or empty for Media3 sniffing. */
    public static String mimeTypeForUrl(String rawUrl) {
        if (!isAllowedHttpUrl(rawUrl)) return "";
        try {
            String path = new URI(rawUrl.trim()).getPath();
            if (path == null) return "";
            String lower = path.toLowerCase(Locale.ROOT);
            if (lower.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
            if (lower.endsWith(".mpd")) return "application/dash+xml";
            if (lower.endsWith(".mp4") || lower.endsWith(".m4v")) return "video/mp4";
            if (lower.endsWith(".webm")) return "video/webm";
            if (lower.endsWith(".mov")) return "video/quicktime";
            if (lower.endsWith(".mkv")) return "video/x-matroska";
            return "";
        } catch (URISyntaxException | IllegalArgumentException error) {
            return "";
        }
    }
}
