package com.viluong.ai.business;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;

import java.util.List;

@Dao
public interface NativeMigrationDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void insertStaging(List<NativeStagingRecordEntity> rows);

    @Query("DELETE FROM native_staging_records WHERE uid = :uid")
    void clearStaging(String uid);

    @Query("SELECT * FROM native_staging_records WHERE uid = :uid ORDER BY recordKey ASC")
    List<NativeStagingRecordEntity> getStaging(String uid);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void insertRecords(List<NativeRecordEntity> rows);

    @Query("SELECT * FROM native_records WHERE uid = :uid ORDER BY recordKey ASC")
    List<NativeRecordEntity> getRecords(String uid);

    @Query("DELETE FROM native_records WHERE uid = :uid")
    void clearRecords(String uid);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void insertOrders(List<NativeOrderEntity> rows);

    @Query("DELETE FROM native_orders WHERE uid = :uid")
    void clearOrders(String uid);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void insertCustomers(List<NativeCustomerEntity> rows);

    @Query("DELETE FROM native_customers WHERE uid = :uid")
    void clearCustomers(String uid);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void insertInventory(List<NativeInventoryEntity> rows);

    @Query("DELETE FROM native_inventory WHERE uid = :uid")
    void clearInventory(String uid);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void saveMigrationState(NativeMigrationStateEntity state);

    @Query("SELECT * FROM native_migration_state WHERE uid = :uid LIMIT 1")
    NativeMigrationStateEntity getMigrationState(String uid);

    @Query("SELECT COUNT(*) FROM native_records WHERE uid = :uid")
    int countRecords(String uid);

    @Query("SELECT COUNT(*) FROM native_orders WHERE uid = :uid")
    int countOrders(String uid);

    @Query("SELECT COUNT(*) FROM native_customers WHERE uid = :uid")
    int countCustomers(String uid);

    @Query("SELECT COUNT(*) FROM native_inventory WHERE uid = :uid")
    int countInventory(String uid);
}
