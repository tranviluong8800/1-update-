package com.viluong.ai.business

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/** Durable local Downloads backup vault with same-day overwrite and bounded retention. */
internal object NativeLocalBackupArchive {
    data class SavedFile(
        val fileName: String,
        val sizeBytes: Long,
        val deletedDates: List<String>
    )

    private const val FOLDER = "ViLuongBUSINESS/Backup"
    private const val RELATIVE_PATH = "Download/${FOLDER}"
    private val VIETNAM = TimeZone.getTimeZone("Asia/Ho_Chi_Minh")

    fun save(context: Context, snapshot: JSONObject): SavedFile {
        val now = java.util.Date()
        val fileName = "ViLuongBUSINESS backup " +
            SimpleDateFormat("ddMMyyyy", Locale.US).apply { timeZone = VIETNAM }.format(now) + ".json"
        val bytes = snapshot.toString().toByteArray(Charsets.UTF_8)
        require(bytes.isNotEmpty() && bytes.size <= 24 * 1024 * 1024) {
            "Bản sao cục bộ rỗng hoặc vượt giới hạn 24 MB."
        }
        val deleted = if (Build.VERSION.SDK_INT >= 29) {
            saveMediaStore(context, fileName, bytes)
        } else {
            saveAppSpecific(context, fileName, bytes)
        }
        return SavedFile(fileName, bytes.size.toLong(), deleted)
    }

    private fun saveMediaStore(context: Context, fileName: String, bytes: ByteArray): List<String> {
        val resolver = context.contentResolver
        val collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
            put(MediaStore.MediaColumns.MIME_TYPE, "application/json")
            put(MediaStore.MediaColumns.RELATIVE_PATH, "${RELATIVE_PATH}/")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = resolver.insert(collection, values)
            ?: throw IllegalStateException("Không tạo được bản sao trong Download/ViLuongBUSINESS/Backup.")
        try {
            resolver.openOutputStream(uri, "w")?.use { output ->
                output.write(bytes)
                output.flush()
            } ?: throw IllegalStateException("Không mở được tệp sao lưu cục bộ.")
            val published = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
            check(resolver.update(uri, published, null, null) > 0) { "Không công bố được tệp sao lưu cục bộ." }
            queryFiles(context).filter { it.name == fileName && it.uri != uri }
                .forEach { resolver.delete(it.uri, null, null) }
        } catch (error: Throwable) {
            resolver.delete(uri, null, null)
            throw error
        }
        return pruneMediaStore(context)
    }

    private data class StoredFile(val uri: Uri, val name: String, val dateKey: String, val firstOfMonth: Boolean)

    private fun queryFiles(context: Context): List<StoredFile> {
        val output = ArrayList<StoredFile>()
        val projection = arrayOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME
        )
        context.contentResolver.query(
            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
            projection,
            "${MediaStore.MediaColumns.RELATIVE_PATH}=?",
            arrayOf("${RELATIVE_PATH}/"),
            "${MediaStore.MediaColumns.DATE_MODIFIED} DESC"
        )?.use { cursor ->
            val idIndex = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID)
            val nameIndex = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
            while (cursor.moveToNext()) {
                val name = cursor.getString(nameIndex).orEmpty()
                val parsed = parseDate(name) ?: continue
                val id = cursor.getLong(idIndex)
                output.add(StoredFile(
                    Uri.withAppendedPath(MediaStore.Downloads.EXTERNAL_CONTENT_URI, id.toString()),
                    name, parsed.first, parsed.second
                ))
            }
        }
        return output
    }

    private fun pruneMediaStore(context: Context): List<String> {
        val files = queryFiles(context).sortedByDescending { it.dateKey }
        val keep = files.take(7).map { it.name }.toMutableSet()
        files.firstOrNull { it.firstOfMonth && it.name !in keep }?.let { keep.add(it.name) }
        val deleted = ArrayList<String>()
        files.filter { it.name !in keep }.forEach { file ->
            context.contentResolver.delete(file.uri, null, null)
            deleted.add(displayDate(file.name))
        }
        return deleted
    }

    private fun saveAppSpecific(context: Context, fileName: String, bytes: ByteArray): List<String> {
        val base = context.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS) ?: context.filesDir
        val directory = File(base, FOLDER)
        check(directory.exists() || directory.mkdirs()) { "Không tạo được thư mục sao lưu cục bộ." }
        val target = File(directory, fileName)
        val temp = File(directory, "${fileName}.tmp")
        temp.writeBytes(bytes)
        val previous = File(directory, "$fileName.previous")
        if (previous.exists()) previous.delete()
        if (target.exists() && !target.renameTo(previous)) {
            temp.delete()
            throw IllegalStateException("Không bảo toàn được bản sao cục bộ cũ trước khi thay thế.")
        }
        if (!temp.renameTo(target)) {
            temp.delete()
            if (previous.exists()) previous.renameTo(target)
            throw IllegalStateException("Không hoàn tất được tệp sao lưu cục bộ.")
        }
        if (previous.exists()) previous.delete()
        val files = directory.listFiles()?.filter { it.isFile && parseDate(it.name) != null }
            ?.sortedByDescending { parseDate(it.name)?.first ?: "" }.orEmpty()
        val keep = files.take(7).map { it.name }.toMutableSet()
        files.firstOrNull { parseDate(it.name)?.second == true && it.name !in keep }?.let { keep.add(it.name) }
        val deleted = ArrayList<String>()
        files.filter { it.name !in keep }.forEach {
            if (it.delete()) deleted.add(displayDate(it.name))
        }
        return deleted
    }

    private fun parseDate(name: String): Pair<String, Boolean>? {
        val match = Regex("^ViLuongBUSINESS backup (\\d{2})(\\d{2})(\\d{4})\\.json$").matchEntire(name)
            ?: return null
        val day = match.groupValues[1]
        val month = match.groupValues[2]
        val year = match.groupValues[3]
        val date = try {
            SimpleDateFormat("ddMMyyyy", Locale.US).apply {
                isLenient = false
                timeZone = VIETNAM
            }.parse("${day}${month}${year}") ?: return null
        } catch (_: Throwable) { return null }
        val canonical = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = VIETNAM }.format(date)
        return canonical to (day == "01")
    }

    private fun displayDate(name: String): String {
        val parsed = Regex("backup (\\d{2})(\\d{2})(\\d{4})").find(name) ?: return name
        return parsed.groupValues[1] + "/" + parsed.groupValues[2]
    }
}
