package com.viluong.ai.business;
import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
@Entity(tableName = "native_records", primaryKeys = {"uid", "recordKey"}, indices = {@Index(value = {"uid", "recordKey"})})
public class NativeRecordEntity {
 @NonNull public String uid = "";
 @NonNull public String recordKey = "";
 @NonNull public String payloadIv = "";
 @NonNull public String payloadCiphertext = "";
 public long updatedAt;
}
