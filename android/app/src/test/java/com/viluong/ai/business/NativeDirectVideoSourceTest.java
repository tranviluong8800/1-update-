package com.viluong.ai.business;

/** Plain-JVM regression tests for direct native video source validation. */
public final class NativeDirectVideoSourceTest {
    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    public static void main(String[] args) {
        check(NativeDirectVideoSource.isAllowedHttpUrl("https://cdn.example.com/video.mp4"), "HTTPS MP4 must pass");
        check(NativeDirectVideoSource.isAllowedHttpUrl("http://cdn.example.com/watch?id=7"), "HTTP URL with query must pass");
        check(NativeDirectVideoSource.isAllowedHttpUrl("https://cdn.example.com/live.m3u8?token=a"), "HLS URL with query must pass");
        check(!NativeDirectVideoSource.isAllowedHttpUrl("javascript:alert(1)"), "JavaScript URL must fail");
        check(!NativeDirectVideoSource.isAllowedHttpUrl("file:///sdcard/video.mp4"), "File URL must fail");
        check(!NativeDirectVideoSource.isAllowedHttpUrl("https:///missing-host.mp4"), "Hostless URL must fail");
        check(!NativeDirectVideoSource.isAllowedHttpUrl("https://user:pass@cdn.example.com/video.mp4"), "Credential URL must fail");
        check(!NativeDirectVideoSource.isAllowedHttpUrl("https://cdn.example.com/video with spaces.mp4"), "Malformed URL must fail");
        check(!NativeDirectVideoSource.isAllowedHttpUrl("  "), "Blank URL must fail");
        check("application/vnd.apple.mpegurl".equals(
            NativeDirectVideoSource.mimeTypeForUrl("https://cdn.example.com/LIVE.M3U8?token=1")), "HLS MIME");
        check("application/dash+xml".equals(
            NativeDirectVideoSource.mimeTypeForUrl("https://cdn.example.com/live.mpd")), "DASH MIME");
        check("video/mp4".equals(
            NativeDirectVideoSource.mimeTypeForUrl("https://cdn.example.com/clip.MP4?download=1")), "MP4 MIME");
        check("video/webm".equals(
            NativeDirectVideoSource.mimeTypeForUrl("https://cdn.example.com/clip.webm")), "WebM MIME");
        check("".equals(
            NativeDirectVideoSource.mimeTypeForUrl("https://cdn.example.com/stream?id=1")), "Unknown MIME must use sniffing");
        check("".equals(NativeDirectVideoSource.mimeTypeForUrl("javascript:alert(1)")), "Invalid URL MIME must be empty");
        check("video/mp4".equals(NativeDirectVideoSource.resolveMimeType(
            "https://cdn.example.com/clip.mp4", "text/html")), "Untrusted MIME falls back to URL type");
        check("video/mp4".equals(NativeDirectVideoSource.resolveMimeType(
            "https://cdn.example.com/clip.mp4", "video/webm")), "Conflicting MIME cannot override a known URL extension");
        check("application/x-mpegurl".equals(NativeDirectVideoSource.resolveMimeType(
            "https://cdn.example.com/live", "Application/X-MpegURL; charset=utf-8")), "Known HLS MIME is normalized");
        check("application/dash+xml".equals(NativeDirectVideoSource.resolveMimeType(
            "https://cdn.example.com/live.mpd", "audio/mpeg")), "Mismatched audio MIME cannot override DASH URL");
        check("".equals(NativeDirectVideoSource.resolveMimeType(
            "javascript:alert(1)", "video/mp4")), "Invalid URL cannot be rescued by a MIME value");
        System.out.println("Native direct video source tests passed.");
    }
}
