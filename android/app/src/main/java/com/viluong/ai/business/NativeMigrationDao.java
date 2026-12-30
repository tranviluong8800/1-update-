package com.viluong.ai.business;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;
import java.util.List;

@Dao
public interface NativeMigrationDao {
    @Insert(onConflict = OnConflictStrategy.ABORT) void insertStaging(List<NativeStagingRecordEntity> rows);
    @Query("DELETE FROM native_staging_records WHERE uid = :uid") void clearStaging(String uid);
    @Query("SELECT * FROM native_staging_records WHERE uid = :uid ORDER BY recordKey ASC, chunkIndex ASC") List<NativeStagingRecordEntity> getStaging(String uid);
    @Insert(onConflict = OnConflictStrategy.REPLACE) void insertRecords(List<NativeRecordEntity> rows);
    @Query("SELECT * FROM native_records WHERE uid = :uid ORDER BY recordKey ASC") List<NativeRecordEntity> getRecords(String uid);
    @Query("SELECT * FROM native_records WHERE uid = :uid AND recordKey = :recordKey LIMIT 1") NativeRecordEntity getRecordByKey(String uid, String recordKey);
    @Query("DELETE FROM native_records WHERE uid = :uid") void clearRecords(String uid);

    @Insert(onConflict = OnConflictStrategy.REPLACE) void insertOrders(List<NativeOrderEntity> rows);
    @Insert(onConflict = OnConflictStrategy.REPLACE) void upsertOrder(NativeOrderEntity row);
    @Query("SELECT * FROM native_orders WHERE uid = :uid ORDER BY createdAt DESC, id ASC") List<NativeOrderEntity> getOrders(String uid);
    @Query("SELECT * FROM native_orders WHERE uid = :uid AND id = :id LIMIT 1") NativeOrderEntity getOrderById(String uid, String id);
    @Query("DELETE FROM native_orders WHERE uid = :uid") void clearOrders(String uid);
    @Query("DELETE FROM native_orders WHERE uid = :uid AND id = :id") int deleteOrderById(String uid, String id);

    @Insert(onConflict = OnConflictStrategy.REPLACE) void insertCustomers(List<NativeCustomerEntity> rows);
    @Insert(onConflict = OnConflictStrategy.REPLACE) void upsertCustomer(NativeCustomerEntity row);
    @Query("SELECT * FROM native_customers WHERE uid = :uid ORDER BY id ASC") List<NativeCustomerEntity> getCustomers(String uid);
    @Query("SELECT * FROM native_customers WHERE uid = :uid AND id = :id LIMIT 1") NativeCustomerEntity getCustomerById(String uid, String id);
    @Query("DELETE FROM native_customers WHERE uid = :uid") void clearCustomers(String uid);
    @Query("DELETE FROM native_customers WHERE uid = :uid AND id = :id") int deleteCustomerById(String uid, String id);

    @Insert(onConflict = OnConflictStrategy.REPLACE) void insertInventory(List<NativeInventoryEntity> rows);
    @Insert(onConflict = OnConflictStrategy.REPLACE) void upsertInventoryItem(NativeInventoryEntity row);
    @Query("SELECT * FROM native_inventory WHERE uid = :uid ORDER BY name COLLATE NOCASE ASC, id ASC") List<NativeInventoryEntity> getInventory(String uid);
    @Query("SELECT * FROM native_inventory WHERE uid = :uid AND id = :id LIMIT 1") NativeInventoryEntity getInventoryById(String uid, String id);
    @Query("DELETE FROM native_inventory WHERE uid = :uid") void clearInventory(String uid);
    @Query("DELETE FROM native_inventory WHERE uid = :uid AND id = :id") int deleteInventoryById(String uid, String id);

    @Insert(onConflict = OnConflictStrategy.REPLACE) void saveMigrationState(NativeMigrationStateEntity state);
    @Query("SELECT * FROM native_migration_state WHERE uid = :uid LIMIT 1") NativeMigrationStateEntity getMigrationState(String uid);
    @Query("SELECT COUNT(*) FROM native_staging_records WHERE uid = :uid") int countStaging(String uid);
    @Query("SELECT COUNT(*) FROM native_records WHERE uid = :uid") int countRecords(String uid);
    @Query("SELECT COUNT(*) FROM native_records WHERE uid = :uid AND recordKey NOT IN ('vl_notifications', 'vl_notification_logs', 'vl_proactive_notifs_v1', 'vl_proactive_suggestions', 'vl_recent_notifications')") int countMigrationRecords(String uid);
    @Query("SELECT COUNT(*) FROM native_orders WHERE uid = :uid") int countOrders(String uid);
    @Query("SELECT COUNT(*) FROM native_customers WHERE uid = :uid") int countCustomers(String uid);
    @Query("SELECT COUNT(*) FROM native_inventory WHERE uid = :uid") int countInventory(String uid);
}
