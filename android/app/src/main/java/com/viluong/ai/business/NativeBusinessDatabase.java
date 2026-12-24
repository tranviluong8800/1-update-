package com.viluong.ai.business;

import android.content.Context;
import androidx.room.Database;
import androidx.room.Room;
import androidx.room.RoomDatabase;
import androidx.room.migration.Migration;
import androidx.sqlite.db.SupportSQLiteDatabase;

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
                    ).addMigrations(MIGRATION_1_2).build();
                    INSTANCE = instance;
                }
            }
        }
        return instance;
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
