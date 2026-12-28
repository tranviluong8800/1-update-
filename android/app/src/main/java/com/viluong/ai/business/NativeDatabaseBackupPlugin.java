package com.viluong.ai.business;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.util.Log;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * Captures the existing SQLite database before Capacitor/Room startup.
 * The source database is never opened for writing, checkpointed, or migrated here.
 */
@CapacitorPlugin(name = "NativeDatabaseBackup")
public class NativeDatabaseBackupPlugin extends Plugin {
    private static final String TAG = "VLDatabaseBackup";
    private static final String DATABASE_NAME = "viluong_business_native.db";
    private static final String PREFS = "vl_pre_room_database_backup";
    private static final AtomicBoolean CAPTURE_ATTEMPTED = new AtomicBoolean(false);

    public static void captureBeforeRoomOpen(Context context) {
        if (context == null || !CAPTURE_ATTEMPTED.compareAndSet(false, true)) return;
        Context app = context.getApplicationContext();
        SharedPreferences prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (!NativeDatabaseBackupCaptureGuard.shouldCapture(
            prefs.getBoolean("captureAttempted", false),
            prefs.getBoolean("captured", false)
        )) {
            Log.i(TAG, "A pre-Room capture was already completed or attempted; preserving the original snapshot.");
            return;
        }
        File sourceDb = app.getDatabasePath(DATABASE_NAME);
        if (!sourceDb.isFile() || sourceDb.length() <= 0L) {
            prefs.edit().putBoolean("captureAttempted", true)
                .putBoolean("captured", false)
                .putString("error", "Không tìm thấy DB hiện có tại thời điểm khởi động trước Room.")
                .apply();
            Log.i(TAG, "No existing native database found before Room startup.");
            return;
        }

        // Keep the raw pre-Room database archive in app-private internal storage.
        // Sharing remains available through FileProvider's <files-path> grant.
        // Existing archives at older external-files locations are never moved or deleted.
        File outputRoot = new File(app.getFilesDir(), "VILUONG_BUSINESS_DB_BACKUP");
        File staging = new File(app.getNoBackupFilesDir(), "vl_db_pre_room_capture");
        try {
            deleteRecursively(staging);
            if (!staging.mkdirs() && !staging.isDirectory()) {
                throw new IllegalStateException("Không tạo được thư mục chụp DB tạm.");
            }
            if (!outputRoot.exists() && !outputRoot.mkdirs()) {
                throw new IllegalStateException("Không tạo được thư mục lưu bản sao DB.");
            }

            List<File> sourceFiles = new ArrayList<>();
            sourceFiles.add(sourceDb);
            sourceFiles.add(new File(sourceDb.getAbsolutePath() + "-wal"));
            sourceFiles.add(new File(sourceDb.getAbsolutePath() + "-shm"));
            sourceFiles.add(new File(sourceDb.getAbsolutePath() + "-journal"));

            List<String> names = new ArrayList<>();
            List<String> beforeHashes = new ArrayList<>();
            List<File> copiedFiles = new ArrayList<>();
            for (File source : sourceFiles) {
                if (!source.isFile()) continue;
                String beforeHash = sha256(source);
                File target = new File(staging, source.getName());
                copyFile(source, target);
                String copiedHash = sha256(target);
                if (!beforeHash.equals(copiedHash)) {
                    throw new IllegalStateException("Bản sao không khớp SHA-256: " + source.getName());
                }
                names.add(source.getName());
                beforeHashes.add(beforeHash);
                copiedFiles.add(source);
            }

            // Re-hash every source component after copying. If SQLite changed any
            // source file during capture, discard the snapshot rather than exporting
            // a potentially inconsistent database.
            for (int i = 0; i < copiedFiles.size(); i++) {
                if (!beforeHashes.get(i).equals(sha256(copiedFiles.get(i)))) {
                    throw new IllegalStateException("DB gốc thay đổi trong lúc chụp; đã hủy bản sao để tránh dữ liệu không nhất quán.");
                }
            }

            File copiedDb = new File(staging, DATABASE_NAME);
            if (!copiedDb.isFile() || copiedDb.length() <= 0L) {
                throw new IllegalStateException("Bản sao DB chính không hợp lệ.");
            }

            int schemaVersion = -1;
            String roomIdentity = "unavailable";
            List<String> tables = new ArrayList<>();
            SQLiteDatabase readOnlyCopy = null;
            try {
                readOnlyCopy = SQLiteDatabase.openDatabase(
                    copiedDb.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY
                );
                try (Cursor cursor = readOnlyCopy.rawQuery("PRAGMA user_version", null)) {
                    if (cursor.moveToFirst()) schemaVersion = cursor.getInt(0);
                }
                try (Cursor cursor = readOnlyCopy.rawQuery(
                    "SELECT identity_hash FROM room_master_table WHERE id = 42", null
                )) {
                    if (cursor.moveToFirst()) roomIdentity = cursor.getString(0);
                } catch (Exception ignored) {
                    roomIdentity = "room_master_table_missing";
                }
                try (Cursor cursor = readOnlyCopy.rawQuery(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name", null
                )) {
                    while (cursor.moveToNext()) tables.add(cursor.getString(0));
                }
            } finally {
                if (readOnlyCopy != null) readOnlyCopy.close();
            }

            String timestamp = new SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(new Date());
            String archiveName = "VILUONG_BUSINESS_DB_PRE_ROOM_" + timestamp + ".zip";
            StringBuilder manifest = new StringBuilder();
            manifest.append("VILUONG BUSINESS PRE-ROOM DATABASE SNAPSHOT\n")
                .append("Package: ").append(app.getPackageName()).append('\n')
                .append("Captured: ").append(new Date().toString()).append('\n')
                .append("Capture point: MainActivity.onCreate before BridgeActivity/Room startup\n")
                .append("Database file: ").append(DATABASE_NAME).append('\n')
                .append("SQLite user_version: ").append(schemaVersion).append('\n')
                .append("Room identity hash: ").append(roomIdentity).append('\n')
                .append("Tables: ").append(tables.toString()).append("\n")
                .append("Source database was copied only; this utility does not call Room, write to the source DB, or run migrations.\n")
                .append("\nSHA-256 files:\n");
            for (int i = 0; i < names.size(); i++) {
                manifest.append(names.get(i)).append("  ").append(beforeHashes.get(i)).append('\n');
            }

            File manifestFile = new File(staging, "manifest.txt");
            try (OutputStream out = new FileOutputStream(manifestFile)) {
                out.write(manifest.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
                out.flush();
            }

            File archive = new File(outputRoot, archiveName);
            File tempArchive = new File(outputRoot, archiveName + ".tmp");
            try (ZipOutputStream zip = new ZipOutputStream(
                new BufferedOutputStream(new FileOutputStream(tempArchive)))) {
                for (String name : names) addZipEntry(zip, new File(staging, name), name);
                addZipEntry(zip, manifestFile, "manifest.txt");
                zip.finish();
            }
            // Never delete or replace a previously captured database archive.
            // A collision is treated as a failed new capture so the older backup survives.
            if (archive.exists()) {
                throw new IllegalStateException("Tên bản sao DB đã tồn tại; giữ nguyên bản sao cũ.");
            }
            if (!tempArchive.renameTo(archive)) {
                throw new IllegalStateException("Không hoàn tất được gói ZIP bản sao DB.");
            }

            String archiveHash = sha256(archive);
            prefs.edit()
                .putBoolean("captureAttempted", true)
                .putBoolean("captured", true)
                .putString("fileName", archiveName)
                .putString("archivePath", archive.getAbsolutePath())
                .putString("archiveSha256", archiveHash)
                .putInt("schemaVersion", schemaVersion)
                .putString("roomIdentity", roomIdentity)
                .putString("tables", tables.toString())
                .putString("error", "")
                .apply();
            Log.i(TAG, "Pre-Room DB snapshot captured: " + archiveName
                + ", schemaVersion=" + schemaVersion + ", sha256=" + archiveHash);
        } catch (Throwable error) {
            prefs.edit().putBoolean("captureAttempted", true)
                .putBoolean("captured", false)
                .putString("error", error.getMessage() != null ? error.getMessage() : error.getClass().getSimpleName())
                .apply();
            Log.e(TAG, "Pre-Room DB snapshot failed; source DB was not intentionally modified.", error);
            deleteRecursively(staging);
        }
    }

    @PluginMethod
    public void sharePreMigrationDatabaseBackup(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSObject result = new JSObject();
        boolean captured = prefs.getBoolean("captured", false);
        result.put("captured", captured);
        result.put("schemaVersion", prefs.getInt("schemaVersion", -1));
        result.put("fileName", prefs.getString("fileName", ""));
        result.put("archiveSha256", prefs.getString("archiveSha256", ""));
        result.put("tables", prefs.getString("tables", ""));
        if (!captured) {
            result.put("shared", false);
            result.put("error", prefs.getString("error", "Chưa có bản sao DB được chụp trước Room."));
            call.resolve(result);
            return;
        }

        try {
            String path = prefs.getString("archivePath", "");
            File archive = path == null || path.isEmpty() ? null : new File(path);
            if (archive == null || !archive.isFile() || archive.length() <= 0L) {
                throw new IllegalStateException("Không tìm thấy gói ZIP bản sao DB.");
            }
            Uri uri = FileProvider.getUriForFile(
                getContext(), getContext().getPackageName() + ".fileprovider", archive
            );
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/zip");
            send.putExtra(Intent.EXTRA_SUBJECT, "VĨ LƯƠNG BUSINESS - Bản sao DB trước Room");
            send.putExtra(Intent.EXTRA_TEXT,
                "Bản sao DB được chụp trước khi Room khởi động.\n"
                    + "Schema version: " + prefs.getInt("schemaVersion", -1) + "\n"
                    + "SHA-256: " + prefs.getString("archiveSha256", ""));
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.setClipData(ClipData.newUri(getContext().getContentResolver(), "Vĩ Lương DB backup", uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "Chia sẻ bản sao DB Vĩ Lương");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getContext().startActivity(chooser);
            result.put("shared", true);
        } catch (Throwable error) {
            result.put("shared", false);
            result.put("error", error.getMessage() != null ? error.getMessage() : error.getClass().getSimpleName());
        }
        call.resolve(result);
    }

    private static void addZipEntry(ZipOutputStream zip, File file, String entryName) throws Exception {
        zip.putNextEntry(new ZipEntry(entryName));
        try (InputStream in = new BufferedInputStream(new FileInputStream(file))) {
            byte[] buffer = new byte[32 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) zip.write(buffer, 0, read);
        }
        zip.closeEntry();
    }

    private static void copyFile(File source, File target) throws Exception {
        try (InputStream in = new BufferedInputStream(new FileInputStream(source));
             OutputStream out = new BufferedOutputStream(new FileOutputStream(target))) {
            byte[] buffer = new byte[32 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) out.write(buffer, 0, read);
            out.flush();
        }
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new BufferedInputStream(new FileInputStream(file))) {
            byte[] buffer = new byte[32 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) digest.update(buffer, 0, read);
        }
        StringBuilder hex = new StringBuilder();
        for (byte value : digest.digest()) hex.append(String.format(Locale.US, "%02x", value & 0xff));
        return hex.toString();
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) for (File child : children) deleteRecursively(child);
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }
}
