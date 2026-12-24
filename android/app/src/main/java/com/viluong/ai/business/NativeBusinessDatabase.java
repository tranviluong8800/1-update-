package com.viluong.ai.business;
import android.content.Context;
import androidx.room.Database;
import androidx.room.Room;
import androidx.room.RoomDatabase;
@Database(entities = {NativeRecordEntity.class, NativeStagingRecordEntity.class, NativeOrderEntity.class, NativeCustomerEntity.class, NativeInventoryEntity.class, NativeMigrationStateEntity.class}, version = 1, exportSchema = false)
public abstract class NativeBusinessDatabase extends RoomDatabase {
 private static volatile NativeBusinessDatabase INSTANCE;
 public abstract NativeMigrationDao migrationDao();
 public static NativeBusinessDatabase getInstance(Context context) {
  NativeBusinessDatabase instance = INSTANCE;
  if (instance == null) synchronized (NativeBusinessDatabase.class) {
   instance = INSTANCE;
   if (instance == null) {
    instance = Room.databaseBuilder(context.getApplicationContext(), NativeBusinessDatabase.class, "viluong_business_native.db").build();
    INSTANCE = instance;
   }
  }
  return instance;
 }
}
