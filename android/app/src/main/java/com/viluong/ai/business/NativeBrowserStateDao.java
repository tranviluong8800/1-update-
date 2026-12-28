package com.viluong.ai.business;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;

@Dao
public interface NativeBrowserStateDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsert(NativeBrowserStateEntity state);

    @Query("SELECT * FROM native_browser_state WHERE uid = :uid AND stateKey = :stateKey LIMIT 1")
    NativeBrowserStateEntity get(String uid, String stateKey);

    @Query("DELETE FROM native_browser_state WHERE uid = :uid AND stateKey = :stateKey")
    int delete(String uid, String stateKey);
}
