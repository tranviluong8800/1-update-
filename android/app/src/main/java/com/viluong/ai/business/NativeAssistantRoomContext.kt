package com.viluong.ai.business

import android.content.Context
import com.google.firebase.auth.FirebaseAuth
import org.json.JSONArray
import org.json.JSONObject

/** UID-verified, read-only business context for the standalone Native assistant. */
internal object NativeAssistantRoomContext {
    fun build(context: Context, requestedUid: String, message: String): JSONObject? {
        val uid = requestedUid.trim()
        if (uid.isBlank() || message.isBlank()) return null
        val authUid = try { FirebaseAuth.getInstance().currentUser?.uid.orEmpty().trim() }
            catch (_: Throwable) { "" }
        if (authUid.isBlank() || authUid != uid) return null

        return try {
            val db = NativeBusinessDatabase.getInstance(context.applicationContext)
            val dao = db.migrationDao()
            val migration = dao.getMigrationState(uid)
            val repository = NativeSalesRepository(db)
            val verifiedMigration = migration != null && migration.verified && dao.countStaging(uid) == 0
            val verifiedMirror = !verifiedMigration && dao.countStaging(uid) == 0 &&
                matchesSnapshot(uid, "vl_orders", dao.getRecordByKey(uid, "vl_orders"),
                    repository.orders(uid), arrayOf("createdAt", "customerName", "productName", "status"), arrayOf("totalPrice", "remainingAmount", "quantity")) &&
                matchesSnapshot(uid, "vl_customers", dao.getRecordByKey(uid, "vl_customers"),
                    repository.customers(uid), arrayOf("name", "phone"), emptyArray()) &&
                matchesSnapshot(uid, "vl_inventory", dao.getRecordByKey(uid, "vl_inventory"),
                    repository.inventory(uid), arrayOf("name"), arrayOf("stock"))
            if (!verifiedMigration && !verifiedMirror) return null
            if (FirebaseAuth.getInstance().currentUser?.uid.orEmpty().trim() != uid) return null

            val orders = repository.orders(uid)
            val customers = repository.customers(uid)
            val inventory = repository.inventory(uid)
            val today = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).apply {
                timeZone = java.util.TimeZone.getTimeZone("UTC")
            }.format(java.util.Date())
            var revenueToday = 0.0
            var debt = 0.0
            orders.forEach { order ->
                val created = order.optString("createdAt")
                if (created.startsWith(today)) revenueToday += order.optDouble("totalPrice", 0.0)
                debt += order.optDouble("remainingAmount", 0.0).coerceAtLeast(0.0)
            }
            val stock = inventory.sumOf { it.optDouble("stock", 0.0).coerceAtLeast(0.0) }
            val customerRows = JSONArray()
            customers.take(30).forEach { customer ->
                customerRows.put(JSONObject()
                    .put("name", safeField(customer.optString("name"), 120))
                    .put("phone", safeField(customer.optString("phone"), 40)))
            }
            val prompt = NativeAssistantTurnPromptBuilder.build(JSONObject()
                .put("message", message)
                .put("totalRevenueToday", revenueToday)
                .put("totalDebt", debt)
                .put("stockCount", stock)
                .put("customers", customerRows))
            val orderLines = orders.take(15).joinToString("\n") { order ->
                "- ${safeField(order.optString("createdAt"), 32)} | " +
                    "${safeField(order.optString("customerName"), 100)} | " +
                    "${safeField(order.optString("productName"), 120)} | " +
                    "SL ${order.optDouble("quantity", 1.0)} | " +
                    "Tổng ${order.optDouble("totalPrice", 0.0)} | " +
                    "Còn nợ ${order.optDouble("remainingAmount", 0.0)} | " +
                    safeField(order.optString("status"), 48)
            }.take(12_000)
            val inventoryLines = inventory.take(20).joinToString("\n") { item ->
                "- ${safeField(item.optString("name"), 120)} | Tồn ${item.optDouble("stock", 0.0)}"
            }.take(6_000)
            prompt.put("systemPrompt", prompt.optString("systemPrompt") +
                "\n\nĐƠN HÀNG GẦN ĐÂY (tối đa 15 dòng):\n" + orderLines.ifBlank { "Chưa có dữ liệu đơn hàng." } +
                "\n\nTỒN KHO (tối đa 20 dòng):\n" + inventoryLines.ifBlank { "Chưa có dữ liệu kho." } +
                "\nChỉ phân tích dữ liệu được cung cấp; không suy diễn phần còn thiếu.")
            if (FirebaseAuth.getInstance().currentUser?.uid.orEmpty().trim() != uid) return null
            prompt
        } catch (error: Throwable) {
            android.util.Log.w("ViluongNativeAI", "Room context unavailable (${error.javaClass.simpleName}).")
            null
        }
    }

    private fun safeField(value: String, maxLength: Int): String =
        value.replace(Regex("[\\u0000-\\u001F\\u007F]"), " ").trim().take(maxLength)

    private fun matchesSnapshot(
        uid: String,
        key: String,
        snapshot: NativeRecordEntity?,
        roomRows: List<JSONObject>,
        textFields: Array<String>,
        numericFields: Array<String>
    ): Boolean {
        if (snapshot == null || snapshot.uid != uid || snapshot.recordKey != key) return false
        return try {
            val raw = if (!snapshot.payloadIv.isNullOrEmpty()) {
                if (snapshot.payloadCiphertext.isNullOrEmpty()) return false
                NativePayloadCipher.decrypt(snapshot.payloadIv, snapshot.payloadCiphertext)
            } else snapshot.payloadJson.orEmpty()
            if (raw.isBlank()) return false
            val source = JSONArray(raw)
            if (source.length() != roomRows.size) return false
            val byId = HashMap<String, JSONObject>()
            for (index in 0 until source.length()) {
                val row = source.optJSONObject(index) ?: return false
                val id = row.optString("id").trim()
                if (id.isBlank() || byId.put(id, row) != null) return false
            }
            val matched = HashSet<String>()
            for (row in roomRows) {
                val id = row.optString("id").trim()
                val original = byId[id] ?: return false
                if (id.isBlank() || !matched.add(id)) return false
                for (field in textFields) {
                    if (original.optString(field, "") != row.optString(field, "")) return false
                }
                for (field in numericFields) {
                    val a = original.has(field) && !original.isNull(field)
                    val b = row.has(field) && !row.isNull(field)
                    if (a != b) return false
                    if (a) {
                        val av = original.optDouble(field, Double.NaN)
                        val bv = row.optDouble(field, Double.NaN)
                        if (!av.isFinite() || !bv.isFinite() || av != bv) return false
                    }
                }
            }
            matched.size == byId.size
        } catch (_: Throwable) { false }
    }
}
