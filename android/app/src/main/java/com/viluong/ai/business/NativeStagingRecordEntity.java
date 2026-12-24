package com.viluong.ai.business;
import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
@Entity(tableName = "native_staging_records", primaryKeys = {"uid", "recordKey", "chunkIndex"}, indices = {@Index(value = {"uid", "recordKey"})})
public class NativeStagingRecordEntity {
 @NonNull public String uid = "";
 @NonNull public String recordKey = "";
 public int chunkIndex;
 public int chunkCount;
 @NonNull public String payloadIv = "";
 @NonNull public String payloadCiphertext = "";
}
