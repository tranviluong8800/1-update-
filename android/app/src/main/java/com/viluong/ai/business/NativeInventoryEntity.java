package com.viluong.ai.business;
import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.Index;
@Entity(tableName = "native_inventory", primaryKeys = {"uid", "id"}, indices = {@Index(value = {"uid", "name"})})
public class NativeInventoryEntity {
 @NonNull public String uid = "";
 @NonNull public String id = "";
 public String name = "";
 public double price;
 public double stock;
 public String createdAt = "";
 @NonNull public String payloadIv = "";
 @NonNull public String payloadCiphertext = "";
}
