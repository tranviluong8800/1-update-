package com.viluong.ai.business;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.util.Log;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Locale;

/**
 * Resolves a local Android document URI into a seekable file owned by this app.
 *
 * SAF/Gallery grants belong to the receiving app process. Media3 playback is
 * owned by NativeVideoPlaybackService, so copying the document here removes
 * any dependency on forwarding a temporary provider grant across components.
 */
public final class LocalVideoSourceResolver {
    private static final String TAG = "VLLocalVideoResolver";
    private static final String CACHE_FOLDER = "incoming-videos";
    private static final long OLD_CACHE_AGE_MS = 7L * 24L * 60L * 60L * 1000L;

    private LocalVideoSourceResolver() {}

    public static final class ResolvedSource {
        public final Uri uri;
        public final String title;
        public final String mimeType;
        public final long sizeBytes;
        public final boolean copiedToCache;

        private ResolvedSource(Uri uri, String title, String mimeType,
                               long sizeBytes, boolean copiedToCache) {
            this.uri = uri;
            this.title = title;
            this.mimeType = mimeType;
            this.sizeBytes = sizeBytes;
            this.copiedToCache = copiedToCache;
        }
    }

    public static ResolvedSource resolve(Context context, Uri source,
                                         String suggestedTitle, String suppliedMime)
            throws IOException {
        if (context == null || source == null) {
            throw new IOException("Không nhận được URI video từ bộ nhớ điện thoại.");
        }

        String scheme = source.getScheme() == null ? "" : source.getScheme().toLowerCase(Locale.ROOT);
        if ("file".equals(scheme)) {
            File file = new File(source.getPath() == null ? "" : source.getPath());
            if (!file.isFile() || !file.canRead() || file.length() <= 0L) {
                throw new IOException("Tệp video không tồn tại hoặc ứng dụng không đọc được tệp này.");
            }
            String title = hasText(suggestedTitle) ? suggestedTitle : file.getName();
            String mime = normalizeMediaMime(suppliedMime, title, false);
            return new ResolvedSource(Uri.fromFile(file), title, mime, file.length(), false);
        }

        if ("http".equals(scheme) || "https".equals(scheme)) {
            String title = hasText(suggestedTitle) ? suggestedTitle : "Video trực tuyến";
            // Remote HLS/DASH playlists use application/* MIME types rather than
            // video/*. Keep those explicit streaming types; discard generic values.
            String remoteMime = normalizeMediaMime(suppliedMime, title, true);
            return new ResolvedSource(source, title, remoteMime, -1L, false);
        }

        if (!"content".equals(scheme)) {
            throw new IOException("Loại đường dẫn video không được hỗ trợ: " + scheme);
        }

        ContentResolver resolver = context.getContentResolver();
        String displayName = queryDisplayName(resolver, source);
        if (!hasText(displayName)) displayName = suggestedTitle;
        if (!hasText(displayName)) displayName = "video";

        String mimeType = suppliedMime;
        if (!hasText(mimeType) || isGenericMime(mimeType) || "video/*".equalsIgnoreCase(mimeType.trim())) {
            try {
                String providerMime = resolver.getType(source);
                if (hasText(providerMime) && !isGenericMime(providerMime)) mimeType = providerMime;
            } catch (SecurityException | IllegalArgumentException error) {
                Log.w(TAG, "Provider did not disclose MIME type for " + source, error);
            }
        }
        mimeType = normalizeMediaMime(mimeType, displayName, false);

        File cacheDirectory = new File(context.getCacheDir(), CACHE_FOLDER);
        if (!cacheDirectory.exists() && !cacheDirectory.mkdirs()) {
            throw new IOException("Không tạo được thư mục cache để đọc video.");
        }
        pruneOldCacheFiles(cacheDirectory);

        String extension = safeExtension(displayName);
        if (extension.isEmpty() && hasText(mimeType)) {
            String inferred = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType);
            if (hasText(inferred)) extension = "." + inferred.toLowerCase(Locale.ROOT);
        }
        if (extension.isEmpty()) extension = ".media";

        File stagedFile = File.createTempFile("vl-local-video-", extension, cacheDirectory);
        long copiedBytes;
        try {
            copiedBytes = copyFromProvider(resolver, source, stagedFile);
            if (copiedBytes <= 0L || !stagedFile.isFile() || !stagedFile.canRead()) {
                throw new IOException("Video rỗng hoặc nhà cung cấp tệp không trả dữ liệu.");
            }
        } catch (Exception error) {
            //noinspection ResultOfMethodCallIgnored
            stagedFile.delete();
            if (error instanceof IOException) throw (IOException) error;
            if (error instanceof SecurityException) {
                throw new IOException("Không có quyền đọc video đã chọn. Hãy chọn lại tệp trong bộ nhớ máy.", error);
            }
            throw new IOException("Không đọc được dữ liệu video: " + error.getMessage(), error);
        }

        Log.i(TAG, "LOCAL_VIDEO_READY bytes=" + copiedBytes
            + " name=" + displayName + " mime=" + (mimeType.isEmpty() ? "sniff" : mimeType)
            + " staged=" + stagedFile.getAbsolutePath());
        return new ResolvedSource(
            Uri.fromFile(stagedFile),
            displayName,
            mimeType,
            copiedBytes,
            true
        );
    }

    private static long copyFromProvider(ContentResolver resolver, Uri source, File target)
            throws IOException {
        IOException streamFailure = null;
        try (InputStream input = resolver.openInputStream(source)) {
            if (input == null) throw new IOException("Content provider returned a null stream.");
            return copyStream(input, target);
        } catch (IOException error) {
            streamFailure = error;
            // Retry through an explicit file descriptor. Some OEM providers expose
            // a descriptor but fail the higher-level openInputStream wrapper.
            if (!target.delete()) Log.w(TAG, "Could not remove partial input-stream copy.");
        } catch (SecurityException error) {
            // Gallery providers on vendor ROMs sometimes deny the stream wrapper
            // while still allowing a descriptor for the same granted document URI.
            streamFailure = new IOException("Content provider denied openInputStream access.", error);
            if (!target.delete()) Log.w(TAG, "Could not remove partial input-stream copy.");
        }

        try (ParcelFileDescriptor descriptor = resolver.openFileDescriptor(source, "r")) {
            if (descriptor == null) throw new IOException("Content provider returned a null file descriptor.");
            try (InputStream input = new FileInputStream(descriptor.getFileDescriptor())) {
                return copyStream(input, target);
            }
        } catch (Exception descriptorFailure) {
            IOException result = new IOException("Không mở được luồng dữ liệu từ bộ nhớ máy.",
                descriptorFailure);
            if (streamFailure != null) result.addSuppressed(streamFailure);
            throw result;
        }
    }

    private static long copyStream(InputStream input, File target) throws IOException {
        long total = 0L;
        byte[] buffer = new byte[64 * 1024];
        try (FileOutputStream output = new FileOutputStream(target, false)) {
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (count == 0) continue;
                output.write(buffer, 0, count);
                total += count;
            }
            output.flush();
            output.getFD().sync();
        }
        return total;
    }

    private static String queryDisplayName(ContentResolver resolver, Uri uri) {
        try (Cursor cursor = resolver.query(uri,
                new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (column >= 0) return cursor.getString(column);
            }
        } catch (Throwable error) {
            Log.w(TAG, "Could not query display name for " + uri, error);
        }
        return null;
    }

    private static String safeExtension(String name) {
        if (!hasText(name)) return "";
        int dot = name.lastIndexOf('.');
        if (dot < 0 || dot == name.length() - 1) return "";
        String extension = name.substring(dot).toLowerCase(Locale.ROOT);
        return extension.matches("\\.[a-z0-9]{1,8}") ? extension : "";
    }

    private static String normalizeMediaMime(String mime, String name, boolean allowStreamingMime) {
        String value = hasText(mime) ? mime.trim().toLowerCase(Locale.ROOT) : "";
        if (isGenericMime(value) || "video/*".equals(value)) value = "";
        if (value.startsWith("video/")) return value;
        if (allowStreamingMime && ("application/vnd.apple.mpegurl".equals(value)
                || "application/x-mpegurl".equals(value)
                || "application/dash+xml".equals(value))) {
            return value;
        }
        String extension = safeExtension(name);
        if (!extension.isEmpty()) {
            String inferred = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension.substring(1));
            if (hasText(inferred)) {
                String normalized = inferred.trim().toLowerCase(Locale.ROOT);
                if (normalized.startsWith("video/")) return normalized;
                if (allowStreamingMime && ("application/vnd.apple.mpegurl".equals(normalized)
                        || "application/x-mpegurl".equals(normalized)
                        || "application/dash+xml".equals(normalized))) return normalized;
            }
        }
        // Empty is intentional for opaque containers: Media3 must sniff the file
        // instead of parsing application/octet-stream as a forced media type.
        return "";
    }

    private static boolean isGenericMime(String mime) {
        if (!hasText(mime)) return true;
        String value = mime.trim().toLowerCase(Locale.ROOT);
        return "*/*".equals(value)
            || "application/octet-stream".equals(value)
            || "binary/octet-stream".equals(value)
            || "application/unknown".equals(value);
    }

    private static boolean hasText(String value) {
        return value != null && !value.trim().isEmpty();
    }

    private static void pruneOldCacheFiles(File directory) {
        File[] files = directory.listFiles();
        if (files == null) return;
        long cutoff = System.currentTimeMillis() - OLD_CACHE_AGE_MS;
        for (File file : files) {
            if (file.isFile() && file.getName().startsWith("vl-local-video-")
                    && file.lastModified() < cutoff) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }
    }
}
