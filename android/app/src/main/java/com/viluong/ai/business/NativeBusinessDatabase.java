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
        NativeMigrationStateEntity.class
    },
    version = 2,
    exportSchema = false
)
public abstract class NativeBusinessDatabase extends RoomDatabase {
    private static final String TAG = "NativeBusinessDatabase";
    private static volatile NativeBusinessDatabase INSTANCE;

    public abstract NativeMigrationDao migrationDao();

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

    public static NativeBusinessDatabase getInstance(Context context) {
        NativeBusinessDatabase instance = INSTANCE;
        if (instance == null) {
            synchronized (NativeBusinessDatabase.class) {
                instance = INSTANCE;
                if (instance == null) {
                    instance = Room.databaseBuilder(
                        context.getApplicationContext(),
                        NativeBusinessDatabase.class,
                        "viluong_business_native.db"
                    ).addMigrations(MIGRATION_1_2)
                        .addCallback(new RoomDatabase.Callback() {
                            @Override
                            public void onOpen(SupportSQLiteDatabase database) {
                                super.onOpen(database);
                                redactVerifiedPiiSummaries(database);
                            }
                        }).build();
                    INSTANCE = instance;
                }
            }
        }
        return instance;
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
