package com.viluong.ai.business;
import androidx.annotation.NonNull;
import androidx.room.ColumnInfo;
import androidx.room.Entity;
import androidx.room.Index;
@Entity(tableName = "native_customers", primaryKeys = {"uid", "id"}, indices = {@Index(value = {"uid", "phone"}), @Index(value = {"uid", "name"})})
public class NativeCustomerEntity {
 @NonNull public String uid = "";
 @NonNull public String id = "";
 public String name = "";
 public String phone = "";
 public String address = "";
 public double totalSpent;
 public double totalDebt;
 public int orderCount;
 @NonNull @ColumnInfo(defaultValue = "''") public String payloadJson = "";
 @NonNull @ColumnInfo(defaultValue = "''") public String payloadIv = "";
 @NonNull @ColumnInfo(defaultValue = "''") public String payloadCiphertext = "";
}
