package com.viluong.ai.business;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

@CapacitorPlugin(name = "NativeDataMigration")
public class NativeDataMigrationPlugin extends Plugin {
    private static final String KEY_ALIAS = "viluong_native_data_v1";
    private Vault vault;

    private Vault vault() {
        if (vault == null) vault = new Vault(getContext());
        return vault;
    }

    @PluginMethod
    public void saveLegacySnapshot(PluginCall call) {
        String uid = call.getString("uid");
        JSObject records = call.getObject("records");
        if (uid == null || uid.trim().isEmpty() || records == null) {
            call.reject("Thiếu UID Google hoặc dữ liệu cần chuyển.");
            return;
        }
        try {
            JSObject result = vault().save(uid.trim(), records);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Không thể lưu bản sao dữ liệu vào kho Native: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void beginLegacySnapshot(PluginCall call) {
        String uid = call.getString("uid");
        if (uid == null || uid.trim().isEmpty()) {
            call.reject("Thiếu UID Google.");
            return;
        }
        vault().begin(uid.trim());
        JSObject result = new JSObject();
        result.put("started", true);
        call.resolve(result);
    }

    @PluginMethod
    public void appendLegacySnapshot(PluginCall call) {
        String uid = call.getString("uid");
        JSObject records = call.getObject("records");
        if (uid == null || uid.trim().isEmpty() || records == null) {
            call.reject("Thiếu UID Google hoặc lô dữ liệu.");
            return;
        }
        try {
            JSObject result = new JSObject();
            result.put("appended", vault().append(uid.trim(), records));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Không thể ghi lô dữ liệu Native: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void finishLegacySnapshot(PluginCall call) {
        String uid = call.getString("uid");
        if (uid == null || uid.trim().isEmpty()) {
            call.reject("Thiếu UID Google.");
            return;
        }
        try {
            call.resolve(vault().finish(uid.trim()));
        } catch (Exception error) {
            call.reject("Không thể hoàn tất chuyển dữ liệu Native: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void readLegacySnapshot(PluginCall call) {
        String uid = call.getString("uid");
        if (uid == null || uid.trim().isEmpty()) {
            call.reject("Thiếu UID Google.");
            return;
        }
        try {
            JSObject result = vault().read(uid.trim());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Không thể đọc dữ liệu Native: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void getLegacySnapshotStatus(PluginCall call) {
        String uid = call.getString("uid");
        if (uid == null || uid.trim().isEmpty()) {
            call.reject("Thiếu UID Google.");
            return;
        }
        call.resolve(vault().status(uid.trim()));
    }

    private static final class Vault extends SQLiteOpenHelper {
        private static final String DB_NAME = "viluong_native_vault.db";
        private static final int DB_VERSION = 1;
        private static final String RECORDS = "legacy_records";
        private static final String STAGING = "legacy_records_staging";
        private static final String META = "legacy_snapshot_meta";

        Vault(Context context) {
            super(context, DB_NAME, null, DB_VERSION);
        }

        @Override
        public void onCreate(SQLiteDatabase db) {
            db.execSQL("CREATE TABLE " + RECORDS + " (uid TEXT NOT NULL, record_key TEXT NOT NULL, iv TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(uid, record_key))");
            db.execSQL("CREATE TABLE " + STAGING + " (uid TEXT NOT NULL, record_key TEXT NOT NULL, iv TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(uid, record_key))");
            db.execSQL("CREATE TABLE " + META + " (uid TEXT PRIMARY KEY NOT NULL, record_count INTEGER NOT NULL, checksum TEXT NOT NULL, updated_at INTEGER NOT NULL)");
        }

        @Override
        public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
            // Versioned migrations are added here. Never drop the legacy snapshot implicitly.
        }

        synchronized void begin(String uid) {
            getWritableDatabase().delete(STAGING, "uid=?", new String[]{uid});
        }

        synchronized int append(String uid, JSObject records) throws Exception {
            SQLiteDatabase db = getWritableDatabase();
            db.beginTransaction();
            int count = 0;
            try {
                Iterator<String> iterator = records.keys();
                while (iterator.hasNext()) {
                    String key = iterator.next();
                    Encrypted encrypted = encrypt(records.optString(key, ""));
                    ContentValues row = new ContentValues();
                    row.put("uid", uid);
                    row.put("record_key", key);
                    row.put("iv", encrypted.iv);
                    row.put("payload", encrypted.payload);
                    db.insertWithOnConflict(STAGING, null, row, SQLiteDatabase.CONFLICT_REPLACE);
                    count++;
                }
                db.setTransactionSuccessful();
                return count;
            } finally {
                db.endTransaction();
            }
        }

        synchronized JSObject finish(String uid) throws Exception {
            SQLiteDatabase db = getWritableDatabase();
            db.beginTransaction();
            try {
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                int count = 0;
                try (Cursor cursor = db.query(STAGING, new String[]{"record_key", "iv", "payload"}, "uid=?", new String[]{uid}, null, null, "record_key ASC")) {
                    while (cursor.moveToNext()) {
                        String key = cursor.getString(0);
                        String value = decrypt(cursor.getString(1), cursor.getString(2));
                        digest.update(key.getBytes(StandardCharsets.UTF_8));
                        digest.update((byte) 0);
                        digest.update(value.getBytes(StandardCharsets.UTF_8));
                        digest.update((byte) 0);
                        count++;
                    }
                }
                String checksum = toHex(digest.digest());
                db.delete(RECORDS, "uid=?", new String[]{uid});
                db.execSQL("INSERT INTO " + RECORDS + " (uid, record_key, iv, payload) SELECT uid, record_key, iv, payload FROM " + STAGING + " WHERE uid=?", new Object[]{uid});
                db.delete(STAGING, "uid=?", new String[]{uid});
                ContentValues meta = new ContentValues();
                meta.put("uid", uid);
                meta.put("record_count", count);
                meta.put("checksum", checksum);
                meta.put("updated_at", System.currentTimeMillis());
                db.insertWithOnConflict(META, null, meta, SQLiteDatabase.CONFLICT_REPLACE);
                db.setTransactionSuccessful();

                JSObject result = new JSObject();
                result.put("saved", true);
                result.put("count", count);
                result.put("checksum", checksum);
                result.put("updatedAt", System.currentTimeMillis());
                return result;
            } finally {
                db.endTransaction();
            }
        }

        synchronized JSObject save(String uid, JSObject records) throws Exception {
            List<String> keys = new ArrayList<>();
            Iterator<String> iterator = records.keys();
            while (iterator.hasNext()) keys.add(iterator.next());
            Collections.sort(keys);

            SQLiteDatabase db = getWritableDatabase();
            db.beginTransaction();
            try {
                db.delete(RECORDS, "uid=?", new String[]{uid});
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                for (String key : keys) {
                    String value = records.optString(key, "");
                    Encrypted encrypted = encrypt(value);
                    ContentValues row = new ContentValues();
                    row.put("uid", uid);
                    row.put("record_key", key);
                    row.put("iv", encrypted.iv);
                    row.put("payload", encrypted.payload);
                    db.insertOrThrow(RECORDS, null, row);
                    digest.update(key.getBytes(StandardCharsets.UTF_8));
                    digest.update((byte) 0);
                    digest.update(value.getBytes(StandardCharsets.UTF_8));
                    digest.update((byte) 0);
                }
                String checksum = toHex(digest.digest());
                ContentValues meta = new ContentValues();
                meta.put("uid", uid);
                meta.put("record_count", keys.size());
                meta.put("checksum", checksum);
                meta.put("updated_at", System.currentTimeMillis());
                db.insertWithOnConflict(META, null, meta, SQLiteDatabase.CONFLICT_REPLACE);
                db.setTransactionSuccessful();

                JSObject result = new JSObject();
                result.put("saved", true);
                result.put("count", keys.size());
                result.put("checksum", checksum);
                result.put("updatedAt", System.currentTimeMillis());
                return result;
            } finally {
                db.endTransaction();
            }
        }

        synchronized JSObject read(String uid) throws Exception {
            JSObject records = new JSObject();
            SQLiteDatabase db = getReadableDatabase();
            try (Cursor cursor = db.query(RECORDS, new String[]{"record_key", "iv", "payload"}, "uid=?", new String[]{uid}, null, null, "record_key ASC")) {
                while (cursor.moveToNext()) {
                    String key = cursor.getString(0);
                    String value = decrypt(cursor.getString(1), cursor.getString(2));
                    records.put(key, value);
                }
            }
            JSObject result = new JSObject();
            result.put("records", records);
            result.put("count", records.length());
            result.put("checksum", checksum(records));
            return result;
        }

        synchronized JSObject status(String uid) {
            JSObject result = new JSObject();
            try (Cursor cursor = getReadableDatabase().query(META, new String[]{"record_count", "checksum", "updated_at"}, "uid=?", new String[]{uid}, null, null, null)) {
                if (cursor.moveToFirst()) {
                    result.put("found", true);
                    result.put("count", cursor.getInt(0));
                    result.put("checksum", cursor.getString(1));
                    result.put("updatedAt", cursor.getLong(2));
                } else {
                    result.put("found", false);
                    result.put("count", 0);
                }
            }
            return result;
        }

        private static String checksum(JSObject records) throws Exception {
            List<String> keys = new ArrayList<>();
            Iterator<String> iterator = records.keys();
            while (iterator.hasNext()) keys.add(iterator.next());
            Collections.sort(keys);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            for (String key : keys) {
                digest.update(key.getBytes(StandardCharsets.UTF_8));
                digest.update((byte) 0);
                digest.update(records.optString(key, "").getBytes(StandardCharsets.UTF_8));
                digest.update((byte) 0);
            }
            return toHex(digest.digest());
        }

        private static Encrypted encrypt(String value) throws Exception {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
            byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            return new Encrypted(
                Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP),
                Base64.encodeToString(encrypted, Base64.NO_WRAP)
            );
        }

        private static String decrypt(String iv, String payload) throws Exception {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(
                Cipher.DECRYPT_MODE,
                getOrCreateKey(),
                new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP))
            );
            return new String(cipher.doFinal(Base64.decode(payload, Base64.NO_WRAP)), StandardCharsets.UTF_8);
        }

        private static SecretKey getOrCreateKey() throws Exception {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            Key existing = store.getKey(KEY_ALIAS, null);
            if (existing instanceof SecretKey) return (SecretKey) existing;

            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
             .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
             .setRandomizedEncryptionRequired(true)
             .build());
            return generator.generateKey();
        }

        private static String toHex(byte[] bytes) {
            StringBuilder out = new StringBuilder(bytes.length * 2);
            for (byte value : bytes) out.append(String.format(Locale.US, "%02x", value & 0xff));
            return out.toString();
        }
    }

    private static final class Encrypted {
        final String iv;
        final String payload;
        Encrypted(String iv, String payload) {
            this.iv = iv;
            this.payload = payload;
        }
    }
}
