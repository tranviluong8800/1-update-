package com.viluong.ai.business;
import androidx.annotation.NonNull;
import androidx.room.Entity;
@Entity(tableName = "native_staging_records", primaryKeys = {"uid", "recordKey"})
public class NativeStagingRecordEntity {
 @NonNull public String uid = "";
 @NonNull public String recordKey = "";
 @NonNull public String payloadIv = "";
 @NonNull public String payloadCiphertext = "";
}
