package com.viluong.ai.business;

import androidx.annotation.NonNull;
import androidx.room.ColumnInfo;
import androidx.room.Entity;

@Entity(tableName = "native_browser_state", primaryKeys = {"uid", "stateKey"})
public class NativeBrowserStateEntity {
    @NonNull public String uid = "";
    @NonNull public String stateKey = "";
    @NonNull @ColumnInfo(defaultValue = "''") public String payloadJson = "";
    @NonNull @ColumnInfo(defaultValue = "''") public String payloadIv = "";
    @NonNull @ColumnInfo(defaultValue = "''") public String payloadCiphertext = "";
    public long updatedAt;
}
