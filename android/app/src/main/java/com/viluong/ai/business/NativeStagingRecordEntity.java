package com.viluong.ai.business;
import androidx.annotation.NonNull;
import androidx.room.ColumnInfo;
import androidx.room.Entity;
import androidx.room.Index;
@Entity(tableName = "native_staging_records", primaryKeys = {"uid", "recordKey", "chunkIndex"}, indices = {@Index(value = {"uid", "recordKey"})})
public class NativeStagingRecordEntity {
 @NonNull public String uid = "";
 @NonNull public String recordKey = "";
 @NonNull @ColumnInfo(defaultValue = "''") public String payloadJson = "";
 @ColumnInfo(defaultValue = "0") public int chunkIndex;
 @ColumnInfo(defaultValue = "1") public int chunkCount;
 @NonNull @ColumnInfo(defaultValue = "''") public String payloadIv = "";
 @NonNull @ColumnInfo(defaultValue = "''") public String payloadCiphertext = "";
}
