package com.viluong.ai.business;
import androidx.annotation.NonNull;
import androidx.room.Entity;
@Entity(tableName = "native_migration_state", primaryKeys = {"uid"})
public class NativeMigrationStateEntity {
 @NonNull public String uid = "";
 public int schemaVersion;
 public int recordCount;
 public int orderCount;
 public int customerCount;
 public int inventoryCount;
 @NonNull public String checksum = "";
 public long updatedAt;
 public boolean verified;
}
