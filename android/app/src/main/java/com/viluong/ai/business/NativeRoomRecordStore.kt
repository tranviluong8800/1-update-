package com.viluong.ai.business

import android.content.Context
import com.google.firebase.auth.FirebaseAuth
import org.json.JSONArray
import org.json.JSONObject

/** Safe, UID-scoped access to encrypted generic Room records used by History. */
internal object NativeRoomRecordStore {
    fun currentUid(): String = FirebaseAuth.getInstance().currentUser?.uid.orEmpty().trim()

    fun readArray(context: Context, uid: String, key: String): JSONArray {
        require(uid.isNotBlank()) { "Không có phiên Firebase hợp lệ để đọc dữ liệu lịch sử." }
        val dao = NativeBusinessDatabase.getInstance(context).migrationDao()
        val row = dao.getRecordByKey(uid, key) ?: return JSONArray()
        val raw = if (row.payloadIv.isNullOrBlank()) row.payloadJson
            else NativePayloadCipher.decrypt(row.payloadIv, row.payloadCiphertext)
        return JSONArray(raw.ifBlank { "[]" })
    }

    fun writeArray(context: Context, uid: String, key: String, array: JSONArray) {
        require(uid.isNotBlank()) { "Không có phiên Firebase hợp lệ để lưu dữ liệu lịch sử." }
        val database = NativeBusinessDatabase.getInstance(context)
        val row = NativeRecordEntity().apply {
            this.uid = uid
            recordKey = key
            payloadJson = ""
            val encrypted = NativePayloadCipher.encrypt(array.toString())
            payloadIv = encrypted[0]
            payloadCiphertext = encrypted[1]
            updatedAt = System.currentTimeMillis()
        }
        database.runInTransaction {
            database.migrationDao().insertRecords(listOf(row))
        }
    }

    fun updateSuggestionStatus(
        context: Context,
        suggestionId: String,
        status: String,
        deferReason: String? = null
    ): Boolean {
        if (suggestionId.isBlank()) return false
        val uid = currentUid()
        val suggestions = readArray(context, uid, "vl_proactive_notifs_v1")
        var changed = false
        for (index in 0 until suggestions.length()) {
            val item = suggestions.optJSONObject(index) ?: continue
            if (item.optString("id") != suggestionId) continue
            item.put("status", status)
            if (!deferReason.isNullOrBlank()) item.put("deferReason", deferReason)
            item.put("updatedAt", java.time.Instant.now().toString())
            changed = true
            break
        }
        if (changed) {
            writeArray(context, uid, "vl_proactive_notifs_v1", suggestions)
            NativeSettingsStore.put(context, "vl_proactive_notifs_v1", suggestions.toString())
        }
        return changed
    }

    fun clearHistory(context: Context, clearSuggestions: Boolean) {
        val uid = currentUid()
        if (uid.isBlank()) throw IllegalStateException("Không có phiên Firebase hợp lệ.")
        if (clearSuggestions) {
            writeArray(context, uid, "vl_proactive_notifs_v1", JSONArray())
            NativeSettingsStore.put(context, "vl_proactive_notifs_v1", "[]")
        } else {
            writeArray(context, uid, "vl_notification_logs", JSONArray())
            NativeSettingsStore.put(context, "vl_notification_logs", "[]")
        }
    }

    fun getSuggestion(context: Context, id: String): JSONObject? {
        if (id.isBlank()) return null
        val array = readArray(context, currentUid(), "vl_proactive_notifs_v1")
        for (index in 0 until array.length()) {
            val item = array.optJSONObject(index) ?: continue
            if (item.optString("id") == id) return JSONObject(item.toString())
        }
        return null
    }
}
