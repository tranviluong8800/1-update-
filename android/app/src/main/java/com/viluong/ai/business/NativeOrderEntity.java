package com.viluong.ai.business;
import androidx.annotation.NonNull;
import androidx.room.ColumnInfo;
import androidx.room.Entity;
import androidx.room.Index;
@Entity(tableName = "native_orders", primaryKeys = {"uid", "id"}, indices = {@Index(value = {"uid", "orderCode"}), @Index(value = {"uid", "phone"}), @Index(value = {"uid", "createdAt"})})
public class NativeOrderEntity {
 @NonNull public String uid = "";
 @NonNull public String id = "";
 public String orderCode = "";
 public String customerName = "";
 public String phone = "";
 public String productName = "";
 public double totalPrice;
 public double depositAmount;
 public double remainingAmount;
 public String status = "";
 public String deliveryDate = "";
 public String createdAt = "";
 @NonNull @ColumnInfo(defaultValue = "''") public String payloadJson = "";
 @NonNull @ColumnInfo(defaultValue = "''") public String payloadIv = "";
 @NonNull @ColumnInfo(defaultValue = "''") public String payloadCiphertext = "";
}
