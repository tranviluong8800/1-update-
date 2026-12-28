package com.viluong.ai.business;

import android.content.Context;
import android.database.Cursor;
import android.util.Log;
import androidx.room.Database;
import androidx.room.Room;
import androidx.room.RoomDatabase;
import androidx.room.migration.Migration;
import androidx.sqlite.db.SupportSQLiteDatabase;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.List;

@Database(
    entities = {
        NativeRecordEntity.class,
        NativeStagingRecordEntity.class,
        NativeOrderEntity.class,
        NativeCustomerEntity.class,
        NativeInventoryEntity.class,
        NativeMigrationStateEntity.class,
        NativeBrowserStateEntity.class
    },
    version = 3,
    exportSchema = false
)
public abstract class NativeBusinessDatabase extends RoomDatabase {
    private static final String TAG = "NativeBusinessDatabase";
    private static volatile NativeBusinessDatabase INSTANCE;
    private static volatile Context APP_CONTEXT;

    public static Context applicationContext() { return APP_CONTEXT; }

    public abstract NativeMigrationDao migrationDao();
    public abstract NativeBrowserStateDao browserStateDao();

    /** Inspection failure blocks creation of a replacement key. */
    public synchronized boolean hasEncryptedPayloadRows() {
        try {
            return hasAnyEncryptedPayload(getOpenHelper().getWritableDatabase());
        } catch (Throwable error) {
            Log.w(TAG, "Could not inspect Room encryption state; blocking new-key initialization.", error);
            return true;
        }
    }

    private static final Migration MIGRATION_1_2 = new Migration(1, 2) {
        @Override
        public void migrate(SupportSQLiteDatabase db) {
            rebuildRecords(db);
            rebuildStaging(db);
            rebuildOrders(db);
            rebuildCustomers(db);
            rebuildInventory(db);
            db.execSQL("UPDATE native_migration_state SET schemaVersion = 2");
        }
    };

    private static final Migration MIGRATION_2_3 = new Migration(2, 3) {
        @Override
        public void migrate(SupportSQLiteDatabase db) {
            db.execSQL("CREATE TABLE IF NOT EXISTS native_browser_state (uid TEXT NOT NULL, stateKey TEXT NOT NULL, payloadJson TEXT NOT NULL DEFAULT '', payloadIv TEXT NOT NULL DEFAULT '', payloadCiphertext TEXT NOT NULL DEFAULT '', updatedAt INTEGER NOT NULL, PRIMARY KEY(uid, stateKey))");
            db.execSQL("UPDATE native_migration_state SET schemaVersion = 3");
        }
    };

    public static NativeBusinessDatabase getInstance(Context context) {
        if (context != null) APP_CONTEXT = context.getApplicationContext();
        NativeBusinessDatabase instance = INSTANCE;
        if (instance == null) {
            synchronized (NativeBusinessDatabase.class) {
                instance = INSTANCE;
                if (instance == null) {
                    instance = Room.databaseBuilder(
                        context.getApplicationContext(),
                        NativeBusinessDatabase.class,
                        "viluong_business_native.db"
                    ).addMigrations(MIGRATION_1_2, MIGRATION_2_3)
                        .addCallback(new RoomDatabase.Callback() {
                            @Override
                            public void onOpen(SupportSQLiteDatabase database) {
                                super.onOpen(database);
                                encryptLegacyPayloadCopies(database);
                                redactVerifiedPiiSummaries(database);
                            }
                        }).build();
                    INSTANCE = instance;
                }
            }
        }
        return instance;
    }


    private static final class LegacyPayloadUpdate {
        final String[] keys;
        final String plaintext;
        final String oldIv;
        final String oldCiphertext;
        final String nextIv;
        final String nextCiphertext;

        LegacyPayloadUpdate(
            String[] keys, String plaintext, String oldIv, String oldCiphertext,
            String nextIv, String nextCiphertext
        ) {
            this.keys = keys;
            this.plaintext = plaintext;
            this.oldIv = oldIv;
            this.oldCiphertext = oldCiphertext;
            this.nextIv = nextIv;
            this.nextCiphertext = nextCiphertext;
        }
    }

    /**
     * Encrypt legacy payloadJson copies in-place. Data is removed from the plaintext
     * column only after an existing-key AES-GCM write/read-back matches exactly, or
     * an existing ciphertext is decrypted and verified to match the plaintext mirror.
     * Rows with partial crypto metadata, missing keys, oversized values or any mismatch
     * remain untouched for recovery. The existing Room key is never regenerated here.
     */
    private static void encryptLegacyPayloadCopies(SupportSQLiteDatabase db) {
        boolean transactionStarted = false;
        int migrated = 0;
        try {
            db.beginTransaction();
            transactionStarted = true;
            // Creating the Room alias is safe only when no existing ciphertext in any
            // Room payload table can depend on it. If any ciphertext exists, use the
            // existing-only path and preserve legacy plaintext when the alias is absent.
            boolean allowKeyInitialization = !hasAnyEncryptedPayload(db);
            migrated += migrateLegacyPayloadTable(db, "native_records", new String[] {"uid", "recordKey"}, allowKeyInitialization);
            migrated += migrateLegacyPayloadTable(db, "native_staging_records", new String[] {"uid", "recordKey", "chunkIndex"}, allowKeyInitialization);
            migrated += migrateLegacyPayloadTable(db, "native_orders", new String[] {"uid", "id"}, allowKeyInitialization);
            migrated += migrateLegacyPayloadTable(db, "native_customers", new String[] {"uid", "id"}, allowKeyInitialization);
            migrated += migrateLegacyPayloadTable(db, "native_inventory", new String[] {"uid", "id"}, allowKeyInitialization);
            migrated += migrateLegacyPayloadTable(db, "native_browser_state", new String[] {"uid", "stateKey"}, allowKeyInitialization);
            db.setTransactionSuccessful();
        } catch (Throwable error) {
            Log.w(TAG, "Unable to encrypt verified legacy Room payload copies; original values were retained.", error);
        } finally {
            if (transactionStarted) {
                try {
                    db.endTransaction();
                } catch (Throwable error) {
                    Log.w(TAG, "Unable to finish legacy Room payload encryption transaction.", error);
                }
            }
        }
        if (migrated > 0) {
            Log.i(TAG, "Encrypted verified legacy Room payload copies: " + migrated);
        }
    }

    private static boolean hasAnyEncryptedPayload(SupportSQLiteDatabase db) {
        for (String table : new String[] {
            "native_records", "native_staging_records", "native_orders", "native_customers", "native_inventory", "native_browser_state"
        }) {
            String sql = "SELECT 1 FROM " + table
                + " WHERE IFNULL(payloadIv, '') <> '' OR IFNULL(payloadCiphertext, '') <> '' LIMIT 1";
            try (Cursor cursor = db.query(sql)) {
                if (cursor.moveToFirst()) return true;
            }
        }
        return false;
    }

    private static int migrateLegacyPayloadTable(
        SupportSQLiteDatabase db, String table, String[] keyColumns, boolean allowKeyInitialization
    ) throws Exception {
        StringBuilder selectColumns = new StringBuilder();
        for (String column : keyColumns) {
            if (selectColumns.length() > 0) selectColumns.append(", ");
            selectColumns.append(column);
        }
        String sql = "SELECT " + selectColumns
            + ", payloadJson, payloadIv, payloadCiphertext FROM " + table
            + " WHERE IFNULL(payloadJson, '') <> ''";
        List<LegacyPayloadUpdate> updates = new ArrayList<>();
        try (Cursor cursor = db.query(sql)) {
            while (cursor.moveToNext()) {
                String[] keys = new String[keyColumns.length];
                for (int i = 0; i < keyColumns.length; i++) {
                    keys[i] = cursor.isNull(i) ? "" : cursor.getString(i);
                }
                int jsonIndex = keyColumns.length;
                String legacyJson = cursor.isNull(jsonIndex) ? "" : cursor.getString(jsonIndex);
                String oldIv = cursor.isNull(jsonIndex + 1) ? "" : cursor.getString(jsonIndex + 1);
                String oldCiphertext = cursor.isNull(jsonIndex + 2) ? "" : cursor.getString(jsonIndex + 2);
                if (legacyJson.isEmpty() || legacyJson.length() > 24 * 1024 * 1024) continue;

                String nextIv = oldIv;
                String nextCiphertext = oldCiphertext;
                try {
                    if (oldIv.isEmpty() && oldCiphertext.isEmpty()) {
                        String[] encrypted = NativePayloadCipher.encryptForStore(
                            legacyJson, allowKeyInitialization
                        );
                        if (encrypted.length != 2
                            || !legacyJson.equals(NativePayloadCipher.decrypt(encrypted[0], encrypted[1]))) {
                            continue;
                        }
                        nextIv = encrypted[0];
                        nextCiphertext = encrypted[1];
                    } else if (!oldIv.isEmpty() && !oldCiphertext.isEmpty()) {
                        if (!legacyJson.equals(NativePayloadCipher.decrypt(oldIv, oldCiphertext))) continue;
                    } else {
                        // Partial metadata is ambiguous; keep the original plaintext for recovery.
                        continue;
                    }
                } catch (Exception ignored) {
                    // Missing Keystore aliases, malformed ciphertext and failed read-back are fail-closed.
                    continue;
                }
                updates.add(new LegacyPayloadUpdate(
                    keys, legacyJson, oldIv, oldCiphertext, nextIv, nextCiphertext
                ));
            }
        }

        StringBuilder where = new StringBuilder(" WHERE ");
        for (int i = 0; i < keyColumns.length; i++) {
            if (i > 0) where.append(" AND ");
            where.append(keyColumns[i]).append("=?");
        }
        where.append(" AND payloadJson=? AND IFNULL(payloadIv, '')=? AND IFNULL(payloadCiphertext, '')=?");
        String updateSql = "UPDATE " + table
            + " SET payloadJson='', payloadIv=?, payloadCiphertext=? " + where;
        for (LegacyPayloadUpdate update : updates) {
            Object[] args = new Object[2 + update.keys.length + 3];
            args[0] = update.nextIv;
            args[1] = update.nextCiphertext;
            for (int i = 0; i < update.keys.length; i++) args[2 + i] = update.keys[i];
            args[2 + update.keys.length] = update.plaintext;
            args[3 + update.keys.length] = update.oldIv;
            args[4 + update.keys.length] = update.oldCiphertext;
            db.execSQL(updateSql, args);
        }
        return updates.size();
    }

    /**
     * Remove legacy plaintext customer identifiers from Room's typed summary/index
     * columns only after the encrypted payload decrypts and reproduces every value
     * being removed. Missing/invalid Keystore keys or mismatched ciphertext leave
     * the original row untouched. The encrypted payload remains the source of truth.
     */
    private static void redactVerifiedPiiSummaries(SupportSQLiteDatabase db) {
        boolean transactionStarted = false;
        int redactedOrders = 0;
        int redactedCustomers = 0;
        try {
            db.beginTransaction();
            transactionStarted = true;
            redactedOrders = redactVerifiedOrderPii(db);
            redactedCustomers = redactVerifiedCustomerPii(db);
            db.setTransactionSuccessful();
        } catch (Throwable error) {
            Log.w(TAG, "Unable to redact verified Room PII summaries; original values were retained.", error);
        } finally {
            if (transactionStarted) {
                try {
                    db.endTransaction();
                } catch (Throwable error) {
                    Log.w(TAG, "Unable to finish Room PII summary cleanup transaction.", error);
                }
            }
        }
        if (redactedOrders + redactedCustomers > 0) {
            Log.i(TAG, "Redacted verified Room PII summary fields: orders="
                + redactedOrders + ", customers=" + redactedCustomers);
        }
    }

    private static int redactVerifiedOrderPii(SupportSQLiteDatabase db) throws Exception {
        List<String[]> verifiedRows = new ArrayList<>();
        String sql = "SELECT uid, id, customerName, phone, payloadIv, payloadCiphertext "
            + "FROM native_orders WHERE IFNULL(payloadIv, '') <> '' "
            + "AND IFNULL(payloadCiphertext, '') <> '' "
            + "AND (IFNULL(customerName, '') <> '' OR IFNULL(phone, '') <> '')";
        try (Cursor cursor = db.query(sql)) {
            while (cursor.moveToNext()) {
                String uid = cursor.getString(0);
                String id = cursor.getString(1);
                String customerName = cursor.isNull(2) ? "" : cursor.getString(2);
                String phone = cursor.isNull(3) ? "" : cursor.getString(3);
                String iv = cursor.getString(4);
                String ciphertext = cursor.getString(5);
                try {
                    JSONObject payload = new JSONObject(NativePayloadCipher.decrypt(iv, ciphertext));
                    if (matchesOrderPiiPayload(payload, id, customerName, phone)) {
                        verifiedRows.add(new String[] {uid, id});
                    }
                } catch (Exception ignored) {
                    // Preserve the entire row if its existing key or ciphertext is unavailable.
                }
            }
        }
        for (String[] row : verifiedRows) {
            db.execSQL(
                "UPDATE native_orders SET customerName='', phone='' WHERE uid=? AND id=?",
                new Object[] {row[0], row[1]}
            );
        }
        return verifiedRows.size();
    }

    private static int redactVerifiedCustomerPii(SupportSQLiteDatabase db) throws Exception {
        List<String[]> verifiedRows = new ArrayList<>();
        String sql = "SELECT uid, id, name, phone, address, payloadIv, payloadCiphertext "
            + "FROM native_customers WHERE IFNULL(payloadIv, '') <> '' "
            + "AND IFNULL(payloadCiphertext, '') <> '' "
            + "AND (IFNULL(name, '') <> '' OR IFNULL(phone, '') <> '' OR IFNULL(address, '') <> '')";
        try (Cursor cursor = db.query(sql)) {
            while (cursor.moveToNext()) {
                String uid = cursor.getString(0);
                String id = cursor.getString(1);
                String name = cursor.isNull(2) ? "" : cursor.getString(2);
                String phone = cursor.isNull(3) ? "" : cursor.getString(3);
                String address = cursor.isNull(4) ? "" : cursor.getString(4);
                String iv = cursor.getString(5);
                String ciphertext = cursor.getString(6);
                try {
                    JSONObject payload = new JSONObject(NativePayloadCipher.decrypt(iv, ciphertext));
                    if (matchesCustomerPiiPayload(payload, id, name, phone, address)) {
                        verifiedRows.add(new String[] {uid, id});
                    }
                } catch (Exception ignored) {
                    // Preserve the entire row if its existing key or ciphertext is unavailable.
                }
            }
        }
        for (String[] row : verifiedRows) {
            db.execSQL(
                "UPDATE native_customers SET name='', phone='', address='' WHERE uid=? AND id=?",
                new Object[] {row[0], row[1]}
            );
        }
        return verifiedRows.size();
    }

    private static boolean matchesOrderPiiPayload(
        JSONObject payload, String id, String customerName, String phone
    ) {
        return id != null && id.equals(payload.optString("id", ""))
            && customerName.equals(payload.optString("customerName", ""))
            && phone.equals(payload.optString("phone", ""));
    }

    private static boolean matchesCustomerPiiPayload(
        JSONObject payload, String id, String name, String phone, String address
    ) {
        return id != null && id.equals(payload.optString("id", ""))
            && name.equals(payload.optString("name", ""))
            && phone.equals(payload.optString("phone", ""))
            && address.equals(payload.optString("address", ""));
    }

    private static boolean hasColumn(SupportSQLiteDatabase db, String table, String column) {
        try (android.database.Cursor cursor = db.query("PRAGMA table_info(" + table + ")")) {
            int nameIndex = cursor.getColumnIndex("name");
            while (cursor.moveToNext()) {
                if (column.equals(cursor.getString(nameIndex))) return true;
            }
        }
        return false;
    }

    private static String source(SupportSQLiteDatabase db, String table, String column, String fallback) {
        return hasColumn(db, table, column) ? column : fallback;
    }

    private static void rebuildRecords(SupportSQLiteDatabase db) {
        db.execSQL("DROP TABLE IF EXISTS native_records_new");
        db.execSQL("CREATE TABLE native_records_new (uid TEXT NOT NULL, recordKey TEXT NOT NULL, payloadJson TEXT NOT NULL DEFAULT '', payloadIv TEXT NOT NULL DEFAULT '', payloadCiphertext TEXT NOT NULL DEFAULT '', updatedAt INTEGER NOT NULL, PRIMARY KEY(uid, recordKey))");
        db.execSQL("INSERT INTO native_records_new (uid, recordKey, payloadJson, payloadIv, payloadCiphertext, updatedAt) SELECT uid, recordKey, "
            + source(db, "native_records", "payloadJson", "''") + ", "
            + source(db, "native_records", "payloadIv", "''") + ", "
            + source(db, "native_records", "payloadCiphertext", "''") + ", updatedAt FROM native_records");
        db.execSQL("DROP TABLE native_records");
        db.execSQL("ALTER TABLE native_records_new RENAME TO native_records");
        db.execSQL("CREATE INDEX IF NOT EXISTS index_native_records_uid_recordKey ON native_records(uid, recordKey)");
    }

    private static void rebuildStaging(SupportSQLiteDatabase db) {
        db.execSQL("DROP TABLE IF EXISTS native_staging_records_new");
        db.execSQL("CREATE TABLE native_staging_records_new (uid TEXT NOT NULL, recordKey TEXT NOT NULL, payloadJson TEXT NOT NULL DEFAULT '', chunkIndex INTEGER NOT NULL DEFAULT 0, chunkCount INTEGER NOT NULL DEFAULT 1, payloadIv TEXT NOT NULL DEFAULT '', payloadCiphertext TEXT NOT NULL DEFAULT '', PRIMARY KEY(uid, recordKey, chunkIndex))");
        db.execSQL("INSERT INTO native_staging_records_new (uid, recordKey, payloadJson, chunkIndex, chunkCount, payloadIv, payloadCiphertext) SELECT uid, recordKey, "
            + source(db, "native_staging_records", "payloadJson", "''") + ", "
            + source(db, "native_staging_records", "chunkIndex", "0") + ", "
            + source(db, "native_staging_records", "chunkCount", "1") + ", "
            + source(db, "native_staging_records", "payloadIv", "''") + ", "
            + source(db, "native_staging_records", "payloadCiphertext", "''")
            + " FROM native_staging_records");
        db.execSQL("DROP TABLE native_staging_records");
        db.execSQL("ALTER TABLE native_staging_records_new RENAME TO native_staging_records");
        db.execSQL("CREATE INDEX IF NOT EXISTS index_native_staging_records_uid_recordKey ON native_staging_records(uid, recordKey)");
    }

    private static void rebuildOrders(SupportSQLiteDatabase db) {
        db.execSQL("DROP TABLE IF EXISTS native_orders_new");
        db.execSQL("CREATE TABLE native_orders_new (uid TEXT NOT NULL, id TEXT NOT NULL, orderCode TEXT, customerName TEXT, phone TEXT, productName TEXT, totalPrice REAL NOT NULL, depositAmount REAL NOT NULL, remainingAmount REAL NOT NULL, status TEXT, deliveryDate TEXT, createdAt TEXT, payloadJson TEXT NOT NULL DEFAULT '', payloadIv TEXT NOT NULL DEFAULT '', payloadCiphertext TEXT NOT NULL DEFAULT '', PRIMARY KEY(uid, id))");
        db.execSQL("INSERT INTO native_orders_new (uid, id, orderCode, customerName, phone, productName, totalPrice, depositAmount, remainingAmount, status, deliveryDate, createdAt, payloadJson, payloadIv, payloadCiphertext) SELECT uid, id, orderCode, customerName, phone, productName, totalPrice, depositAmount, remainingAmount, status, deliveryDate, createdAt, "
            + source(db, "native_orders", "payloadJson", "''") + ", "
            + source(db, "native_orders", "payloadIv", "''") + ", "
            + source(db, "native_orders", "payloadCiphertext", "''") + " FROM native_orders");
        db.execSQL("DROP TABLE native_orders");
        db.execSQL("ALTER TABLE native_orders_new RENAME TO native_orders");
        db.execSQL("CREATE INDEX IF NOT EXISTS index_native_orders_uid_orderCode ON native_orders(uid, orderCode)");
        db.execSQL("CREATE INDEX IF NOT EXISTS index_native_orders_uid_phone ON native_orders(uid, phone)");
        db.execSQL("CREATE INDEX IF NOT EXISTS index_native_orders_uid_createdAt ON native_orders(uid, createdAt)");
    }

    private static void rebuildCustomers(SupportSQLiteDatabase db) {
        db.execSQL("DROP TABLE IF EXISTS native_customers_new");
        db.execSQL("CREATE TABLE native_customers_new (uid TEXT NOT NULL, id TEXT NOT NULL, name TEXT, phone TEXT, address TEXT, totalSpent REAL NOT NULL, totalDebt REAL NOT NULL, orderCount INTEGER NOT NULL, payloadJson TEXT NOT NULL DEFAULT '', payloadIv TEXT NOT NULL DEFAULT '', payloadCiphertext TEXT NOT NULL DEFAULT '', PRIMARY KEY(uid, id))");
        db.execSQL("INSERT INTO native_customers_new (uid, id, name, phone, address, totalSpent, totalDebt, orderCount, payloadJson, payloadIv, payloadCiphertext) SELECT uid, id, name, phone, address, totalSpent, totalDebt, orderCount, "
            + source(db, "native_customers", "payloadJson", "''") + ", "
            + source(db, "native_customers", "payloadIv", "''") + ", "
            + source(db, "native_customers", "payloadCiphertext", "''") + " FROM native_customers");
        db.execSQL("DROP TABLE native_customers");
        db.execSQL("ALTER TABLE native_customers_new RENAME TO native_customers");
        db.execSQL("CREATE INDEX IF NOT EXISTS index_native_customers_uid_phone ON native_customers(uid, phone)");
        db.execSQL("CREATE INDEX IF NOT EXISTS index_native_customers_uid_name ON native_customers(uid, name)");
    }

    private static void rebuildInventory(SupportSQLiteDatabase db) {
        db.execSQL("DROP TABLE IF EXISTS native_inventory_new");
        db.execSQL("CREATE TABLE native_inventory_new (uid TEXT NOT NULL, id TEXT NOT NULL, name TEXT, price REAL NOT NULL, stock REAL NOT NULL, createdAt TEXT, payloadJson TEXT NOT NULL DEFAULT '', payloadIv TEXT NOT NULL DEFAULT '', payloadCiphertext TEXT NOT NULL DEFAULT '', PRIMARY KEY(uid, id))");
        db.execSQL("INSERT INTO native_inventory_new (uid, id, name, price, stock, createdAt, payloadJson, payloadIv, payloadCiphertext) SELECT uid, id, name, price, stock, createdAt, "
            + source(db, "native_inventory", "payloadJson", "''") + ", "
            + source(db, "native_inventory", "payloadIv", "''") + ", "
            + source(db, "native_inventory", "payloadCiphertext", "''") + " FROM native_inventory");
        db.execSQL("DROP TABLE native_inventory");
        db.execSQL("ALTER TABLE native_inventory_new RENAME TO native_inventory");
        db.execSQL("CREATE INDEX IF NOT EXISTS index_native_inventory_uid_name ON native_inventory(uid, name)");
    }
}
