package com.viluong.ai.business

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.google.android.gms.tasks.Tasks
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * UID-scoped Room <-> Firestore snapshot sync.
 *
 * It deliberately stops on a two-sided change instead of silently overwriting either device.
 * Firestore Security Rules must restrict users/{uid}/native_sync/{doc} to request.auth.uid == uid.
 */
internal class NativeFirebaseSyncWorker(
    context: Context,
    params: WorkerParameters
) : Worker(context, params) {
    override fun doWork(): Result {
        var uid = ""
        return try {
            // Keep Firebase initialization/auth lookup inside the retry boundary too;
            // a transient startup/configuration race must not strand queued sync work.
            uid = FirebaseAuth.getInstance().currentUser?.uid?.trim().orEmpty()
            if (uid.isBlank()) return Result.success()
            // Serialize cloud reconciliation with every native Room CRUD task. This
            // prevents a restore/upload snapshot from racing a local transaction.
            NativeSalesRepository.sharedExecutor()
                .submit { synchronized(SYNC_LOCK) { reconcile(uid) } }
                .get(120, TimeUnit.SECONDS)
            Result.success()
        } catch (error: Throwable) {
            Log.w(TAG, "Native Firebase sync will retry.", error)
            if (uid.isNotBlank()) {
                try {
                    publishStatus(uid, false, "Đồng bộ Firebase chưa thành công: ${error.message ?: "Lỗi kết nối"}.")
                } catch (statusError: Throwable) {
                    Log.w(TAG, "Could not persist native sync error status.", statusError)
                }
            }
            // Keep retrying with WorkManager backoff. Temporary outages must not
            // permanently strand a user's pending business changes after five attempts.
            Result.retry()
        }
    }

    private fun reconcile(uid: String) {
        if (FirebaseAuth.getInstance().currentUser?.uid != uid) {
            throw IllegalStateException("Tài khoản Firebase đã thay đổi; hủy lượt đồng bộ.")
        }
        val repository = NativeSalesRepository(NativeBusinessDatabase.getInstance(applicationContext))
        val dao = NativeBusinessDatabase.getInstance(applicationContext).migrationDao()
        val localOrders = repository.orders(uid)
        val localCustomers = repository.customers(uid)
        val localInventory = repository.inventory(uid)
        val localHasData = localOrders.isNotEmpty() || localCustomers.isNotEmpty() || localInventory.isNotEmpty()
        val localUpdatedAt = dao.getRecords(uid)
            .filter { it.recordKey in SYNC_KEYS }
            .maxOfOrNull { it.updatedAt } ?: 0L

        val document = FirebaseFirestore.getInstance()
            .collection("users").document(uid)
            .collection("native_sync").document("business_snapshot")
        val remote = Tasks.await(document.get(), 60, TimeUnit.SECONDS)
        if (FirebaseAuth.getInstance().currentUser?.uid != uid) {
            throw IllegalStateException("Tài khoản Firebase đổi trong lúc đọc dữ liệu.")
        }

        val prefs = applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val lastSyncAt = prefs.getLong("last_sync_$uid", 0L)
        if (!remote.exists()) {
            val uploadedAt = if (localHasData) {
                upload(document, uid, localOrders, localCustomers, localInventory, null)
            } else {
                System.currentTimeMillis()
            }
            markSynced(uid, uploadedAt, "Đã hoàn tất lượt đồng bộ Firebase đầu tiên.")
            return
        }

        require(remote.getString("uid") == uid) {
            "Snapshot Firebase không thuộc tài khoản đang đăng nhập."
        }
        require((remote.get("schemaVersion") as? Number)?.toInt() == 1) {
            "Phiên bản snapshot Firebase không được hỗ trợ."
        }
        require(remote.get("orders") is List<*> &&
            remote.get("customers") is List<*> &&
            remote.get("inventory") is List<*>) {
            "Snapshot Firebase thiếu danh sách dữ liệu bắt buộc; Room không bị thay đổi."
        }
        val remoteUpdatedAt = (remote.get("updatedAt") as? Number)?.toLong() ?: 0L
        val localChanged = localUpdatedAt > lastSyncAt
        val remoteChanged = remoteUpdatedAt > lastSyncAt
        if (lastSyncAt == 0L && localHasData) {
            publishStatus(uid, false, "Phát hiện dữ liệu trên thiết bị và Firebase. Cần đối chiếu trước khi đồng bộ để tránh ghi đè.")
            return
        }
        if (localChanged && remoteChanged) {
            publishStatus(uid, false, "Có thay đổi trên cả thiết bị này và Firebase. Đã tạm dừng để tránh mất dữ liệu.")
            return
        }
        if (localChanged) {
            val uploadedAt = upload(document, uid, localOrders, localCustomers, localInventory, remoteUpdatedAt)
            // Record Firestore's exact version timestamp. Using the older Room write
            // time would make our own upload look like a remote-only change next run.
            markSynced(uid, uploadedAt, "Đã tải dữ liệu Room lên Firebase.")
        } else if (remoteChanged || !localHasData) {
            val orders = readArray(remote.get("orders"))
            val customers = readArray(remote.get("customers"))
            val inventory = readArray(remote.get("inventory"))
            if (FirebaseAuth.getInstance().currentUser?.uid != uid) {
                throw IllegalStateException("Tài khoản Firebase đổi trước khi ghi Room.")
            }
            repository.restoreSnapshot(uid, orders, customers, inventory)
            // Restore and local CRUD share one serial executor, so the timestamp
            // after the atomic restore cannot mask a later queued local edit.
            markSynced(uid, System.currentTimeMillis(), "Đã tải dữ liệu Firebase về Room.")
        } else {
            publishStatus(uid, true, "Room và Firebase đã đồng bộ.")
        }
    }

    private fun upload(
        document: com.google.firebase.firestore.DocumentReference,
        uid: String,
        orders: List<JSONObject>,
        customers: List<JSONObject>,
        inventory: List<JSONObject>,
        expectedRemoteUpdatedAt: Long?
    ): Long {
        val uploadedAt = System.currentTimeMillis()
        val payload = hashMapOf<String, Any?>(
            "schemaVersion" to 1,
            "uid" to uid,
            "updatedAt" to uploadedAt,
            "orders" to orders.map { jsonObjectToMap(it) },
            "customers" to customers.map { jsonObjectToMap(it) },
            "inventory" to inventory.map { jsonObjectToMap(it) }
        )
        val encodedSize = JSONObject(payload).toString().toByteArray(Charsets.UTF_8).size
        require(encodedSize <= MAX_DOCUMENT_BYTES) {
            "Dữ liệu kinh doanh vượt giới hạn an toàn 700 KB cho một gói đồng bộ. Dữ liệu Room vẫn được giữ nguyên."
        }
        if (FirebaseAuth.getInstance().currentUser?.uid != uid) {
            throw IllegalStateException("Tài khoản Firebase đổi trước khi tải dữ liệu lên.")
        }
        val transaction = document.firestore.runTransaction { tx ->
            val current = tx.get(document)
            val actualRemoteUpdatedAt = if (current.exists()) {
                (current.get("updatedAt") as? Number)?.toLong()
            } else null
            check(actualRemoteUpdatedAt == expectedRemoteUpdatedAt) {
                "Firebase vừa được thiết bị khác cập nhật. Đã hủy ghi đè để bảo vệ dữ liệu."
            }
            tx.set(document, payload)
            null
        }
        Tasks.await(transaction, 60, TimeUnit.SECONDS)
        return uploadedAt
    }

    private fun readArray(value: Any?): JSONArray {
        val result = JSONArray()
        val rows = value as? List<*>
            ?: throw IllegalStateException("Danh sách dữ liệu Firebase không hợp lệ.")
        rows.forEach { row ->
            val source = row as? Map<*, *>
                ?: throw IllegalStateException("Bản ghi Firebase không đúng cấu trúc JSON.")
            val safe = LinkedHashMap<String, Any?>()
            source.forEach { (key, item) ->
                require(key is String) { "Bản ghi Firebase có khóa không hợp lệ." }
                safe[key] = item
            }
            result.put(JSONObject(safe))
        }
        return result
    }

    private fun jsonObjectToMap(value: JSONObject): Map<String, Any?> {
        val result = LinkedHashMap<String, Any?>()
        val keys = value.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            val item = value.get(key)
            result[key] = when (item) {
                JSONObject.NULL -> null
                is JSONObject -> jsonObjectToMap(item)
                is JSONArray -> jsonArrayToList(item)
                else -> item
            }
        }
        return result
    }

    private fun jsonArrayToList(value: JSONArray): List<Any?> =
        (0 until value.length()).map { index ->
            when (val item = value.get(index)) {
                JSONObject.NULL -> null
                is JSONObject -> jsonObjectToMap(item)
                is JSONArray -> jsonArrayToList(item)
                else -> item
            }
        }

    private fun markSynced(uid: String, timestamp: Long, message: String) {
        applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putLong("last_sync_$uid", timestamp).commit()
        publishStatus(uid, true, message)
    }

    private fun publishStatus(uid: String, ok: Boolean, message: String) {
        if (FirebaseAuth.getInstance().currentUser?.uid != uid) return
        NativeSettingsStore.putJson(applicationContext, "vl_native_firebase_sync_status",
            JSONObject().put("ok", ok).put("uid", uid)
                .put("message", message).put("updatedAt", System.currentTimeMillis()))
    }

    companion object {
        private const val TAG = "ViluongFirebaseSync"
        private const val PREFS = "vl_native_firebase_sync_v1"
        private const val MAX_DOCUMENT_BYTES = 700 * 1024
        private val SYNC_LOCK = Any()
        private val SYNC_KEYS = setOf(
            "vl_orders", "vl_customers", "vl_inventory",
            "vl_deleted_orders", "vl_deleted_customers", "vl_deleted_inventory"
        )
    }
}

internal object NativeCloudSyncScheduler {
    private const val UNIQUE_PERIODIC = "viluong-native-firestore-periodic"
    private const val UNIQUE_NOW = "viluong-native-firestore-now"

    @JvmStatic
    fun schedule(context: Context) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()
        val periodic = PeriodicWorkRequestBuilder<NativeFirebaseSyncWorker>(15, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
            UNIQUE_PERIODIC, ExistingPeriodicWorkPolicy.KEEP, periodic
        )
        syncNow(context)
    }

    @JvmStatic
    fun syncNow(context: Context) {
        val request = OneTimeWorkRequestBuilder<NativeFirebaseSyncWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(androidx.work.BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()
        WorkManager.getInstance(context.applicationContext)
            .enqueueUniqueWork(UNIQUE_NOW, ExistingWorkPolicy.APPEND_OR_REPLACE, request)
    }
}
