package com.viluong.ai.business

import android.content.Context
import android.net.Uri
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Drive API client for the standalone Native Shell.
 * It uses the existing account-bound Keystore token used by NativeGoogleDrivePlugin.
 */
internal object NativeGoogleDriveClient {
    private const val TAG = "ViluongNativeDrive"
    private const val FILES_API = "https://www.googleapis.com/drive/v3/files"
    private const val UPLOAD_API = "https://www.googleapis.com/upload/drive/v3/files"
    private const val FOLDER_PATH = "ViLuongBUSINESS/Backup"
    private const val LEGACY_FOLDER = "VĨ LƯƠNG BUSINESS Backups"
    private const val MAX_JSON_BYTES = 24 * 1024 * 1024
    private const val MAX_RESPONSE_BYTES = 24 * 1024 * 1024
    private const val MAX_LIST_PAGES = 20

    data class BackupFile(
        val id: String,
        val name: String,
        val mimeType: String,
        val size: String,
        val modifiedTime: String,
        val webViewLink: String
    ) {
        fun toJson() = JSONObject()
            .put("id", id).put("name", name).put("mimeType", mimeType)
            .put("size", size).put("modifiedTime", modifiedTime).put("webViewLink", webViewLink)
    }

    data class Folder(val id: String, val name: String)

    fun listBackups(context: Context): JSONObject {
        val token = requireToken(context)
        val folder = ensureBackupFolder(token)
        var files = listFolderFiles(token, folder.id)
        if (files.length() == 0) {
            try {
                val legacy = ensureSingleFolder(token, LEGACY_FOLDER, null)
                files = listFolderFiles(token, legacy.id)
            } catch (error: Throwable) {
                Log.i(TAG, "Legacy backup folder was not available.", error)
            }
        }
        return JSONObject()
            .put("folderId", folder.id)
            .put("folderName", folder.name)
            .put("files", files)
            .put("count", files.length())
    }

    fun uploadBackup(context: Context, jsonContent: String, preferredName: String? = null): JSONObject {
        val token = requireToken(context)
        val bytes = jsonContent.toByteArray(StandardCharsets.UTF_8)
        require(bytes.isNotEmpty() && bytes.size <= MAX_JSON_BYTES) {
            "Bản sao JSON rỗng hoặc vượt giới hạn 24 MB."
        }
        // Validate before sending; a malformed backup must never overwrite a good file.
        val snapshot = JSONObject(jsonContent)
        require(snapshot.has("app") && (snapshot.has("orders") || snapshot.has("customers") || snapshot.has("inventory"))) {
            "Dữ liệu không có cấu trúc bản sao VĨ LƯƠNG BUSINESS."
        }

        val folder = ensureBackupFolder(token)
        val fileName = preferredName?.trim()?.takeIf { it.isNotBlank() } ?: defaultBackupName()
        val existingId = findFileByName(token, folder.id, fileName)
        val saved = if (existingId.isNotBlank()) {
            val url = "$UPLOAD_API/${Uri.encode(existingId)}?uploadType=media&fields=id,name,mimeType,size,modifiedTime,webViewLink"
            val response = request(token, url, "PATCH", "application/json; charset=utf-8", bytes)
            BackupFile(
                response.optString("id"), response.optString("name"), response.optString("mimeType"),
                response.optString("size"), response.optString("modifiedTime"), response.optString("webViewLink")
            )
        } else {
            val metadata = JSONObject()
                .put("name", fileName)
                .put("mimeType", "application/json")
                .put("parents", JSONArray().put(folder.id))
            val boundary = "viluong_native_${System.currentTimeMillis()}"
            val prefix = (
                "--$boundary\r\n" +
                "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
                metadata.toString() + "\r\n" +
                "--$boundary\r\n" +
                "Content-Type: application/json; charset=UTF-8\r\n\r\n"
            ).toByteArray(StandardCharsets.UTF_8)
            val suffix = "\r\n--$boundary--\r\n".toByteArray(StandardCharsets.UTF_8)
            require(prefix.size + bytes.size + suffix.size <= MAX_JSON_BYTES + 128 * 1024) {
                "Bản sao Google Drive vượt giới hạn kích thước gửi."
            }
            val body = ByteArray(prefix.size + bytes.size + suffix.size)
            System.arraycopy(prefix, 0, body, 0, prefix.size)
            System.arraycopy(bytes, 0, body, prefix.size, bytes.size)
            System.arraycopy(suffix, 0, body, prefix.size + bytes.size, suffix.size)
            val response = request(
                token,
                "$UPLOAD_API?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink",
                "POST",
                "multipart/related; boundary=$boundary",
                body
            )
            BackupFile(
                response.optString("id"), response.optString("name"), response.optString("mimeType"),
                response.optString("size"), response.optString("modifiedTime"), response.optString("webViewLink")
            )
        }
        return JSONObject()
            .put("file", saved.toJson())
            .put("folderId", folder.id)
            .put("folderName", folder.name)
            .put("overwritten", existingId.isNotBlank())
    }

    fun downloadBackup(context: Context, fileId: String): String {
        require(fileId.isNotBlank()) { "Thiếu mã bản sao Google Drive." }
        val token = requireToken(context)
        val body = requestBytes(token, "$FILES_API/${Uri.encode(fileId)}?alt=media", "GET", null, null)
        require(body.isNotEmpty() && body.size <= MAX_JSON_BYTES) { "Tệp bản sao Google Drive rỗng hoặc vượt giới hạn 24 MB." }
        val text = String(body, StandardCharsets.UTF_8)
        val parsed = JSONObject(text)
        require(parsed.has("app") && (parsed.has("orders") || parsed.has("customers") || parsed.has("inventory"))) {
            "Tệp Drive không phải bản sao hợp lệ của VĨ LƯƠNG BUSINESS."
        }
        return text
    }

    fun deleteBackup(context: Context, fileId: String) {
        require(fileId.isNotBlank()) { "Thiếu mã bản sao Google Drive." }
        val token = requireToken(context)
        request(token, "$FILES_API/${Uri.encode(fileId)}", "DELETE", null, null, allowEmpty = true)
    }

    private fun requireToken(context: Context): String {
        val snapshot = NativeGoogleDriveTokenVault.get(context)
        val token = snapshot.optString("token")
        if (!snapshot.optBoolean("valid", false) || token.isBlank()) {
            throw IllegalStateException("Google Drive chưa được cấp quyền hoặc token đã hết hạn. Vào Cài đặt → Kết nối Google Drive.")
        }
        return token
    }

    private fun ensureBackupFolder(token: String): Folder {
        val segments = FOLDER_PATH.split('/').map { it.trim() }.filter { it.isNotBlank() }
        var parentId: String? = null
        var current: Folder? = null
        for (segment in segments) {
            current = ensureSingleFolder(token, segment, parentId)
            parentId = current.id
        }
        return current ?: throw IllegalStateException("Không tạo được thư mục bản sao Google Drive.")
    }

    private fun ensureSingleFolder(token: String, name: String, parentId: String?): Folder {
        val query = buildString {
            append("name = '").append(escapeQuery(name)).append("'")
            append(" and mimeType = 'application/vnd.google-apps.folder' and trashed = false")
            if (!parentId.isNullOrBlank()) append(" and '").append(escapeQuery(parentId)).append("' in parents")
        }
        val queryUrl = "$FILES_API?q=${Uri.encode(query)}&fields=files(id,name)&spaces=drive&pageSize=100"
        val found = request(token, queryUrl, "GET", null, null).optJSONArray("files") ?: JSONArray()
        if (found.length() > 0) {
            val file = found.optJSONObject(0) ?: JSONObject()
            return Folder(file.optString("id"), file.optString("name", name))
        }
        val body = JSONObject().put("name", name).put("mimeType", "application/vnd.google-apps.folder")
        if (!parentId.isNullOrBlank()) body.put("parents", JSONArray().put(parentId))
        val created = request(token, FILES_API + "?fields=id,name", "POST", "application/json; charset=utf-8",
            body.toString().toByteArray(StandardCharsets.UTF_8))
        val id = created.optString("id")
        if (id.isBlank()) throw IllegalStateException("Google Drive không trả mã thư mục.")
        return Folder(id, created.optString("name", name))
    }

    private fun listFolderFiles(token: String, folderId: String): JSONArray {
        val query = "'${escapeQuery(folderId)}' in parents and trashed = false"
        val files = JSONArray()
        val seenIds = LinkedHashSet<String>()
        var pageToken: String? = null
        var pageCount = 0
        do {
            val url = buildString {
                append("$FILES_API?q=${Uri.encode(query)}")
                append("&orderBy=modifiedTime%20desc&pageSize=100")
                append("&fields=nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink)")
                if (!pageToken.isNullOrBlank()) append("&pageToken=${Uri.encode(pageToken)}")
            }
            val response = request(token, url, "GET", null, null)
            val pageFiles = response.optJSONArray("files") ?: JSONArray()
            for (index in 0 until pageFiles.length()) {
                val file = pageFiles.optJSONObject(index) ?: continue
                val id = file.optString("id")
                if (id.isNotBlank() && seenIds.add(id)) files.put(file)
            }
            pageToken = response.optString("nextPageToken").takeIf { it.isNotBlank() }
            pageCount += 1
        } while (!pageToken.isNullOrBlank() && pageCount < MAX_LIST_PAGES)

        check(pageToken.isNullOrBlank()) {
            "Danh sách bản sao Google Drive quá lớn; chưa tải hết các trang. Hãy thử lại."
        }
        return files
    }

    private fun findFileByName(token: String, folderId: String, name: String): String {
        val query = "'${escapeQuery(folderId)}' in parents and name = '${escapeQuery(name)}' and trashed = false"
        val response = request(token, "$FILES_API?q=${Uri.encode(query)}&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime)&pageSize=10", "GET", null, null)
        return response.optJSONArray("files")?.optJSONObject(0)?.optString("id").orEmpty()
    }

    private fun escapeQuery(value: String): String = value.replace("\\", "\\\\").replace("'", "\\'")

    private fun defaultBackupName(): String {
        val format = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("Asia/Ho_Chi_Minh")
        }
        return "ViLuongBUSINESS backup ${format.format(Date())}.json"
    }

    private fun request(
        token: String,
        endpoint: String,
        method: String,
        contentType: String?,
        body: ByteArray?,
        allowEmpty: Boolean = false
    ): JSONObject {
        val bytes = requestBytes(token, endpoint, method, contentType, body, allowEmpty)
        if (bytes.isEmpty()) return JSONObject()
        return try { JSONObject(String(bytes, StandardCharsets.UTF_8)) }
        catch (_: Throwable) { JSONObject().put("raw", String(bytes, StandardCharsets.UTF_8)) }
    }

    private fun requestBytes(
        token: String,
        endpoint: String,
        method: String,
        contentType: String?,
        body: ByteArray?,
        allowEmpty: Boolean = false
    ): ByteArray {
        val uri = Uri.parse(endpoint)
        require(
            "https".equals(uri.scheme, true) &&
                "www.googleapis.com".equals(uri.host, true) &&
                (uri.port == -1 || uri.port == 443) &&
                uri.userInfo == null &&
                uri.fragment == null
        ) {
            "Từ chối gửi token Google đến URL không an toàn hoặc không nằm trong danh sách cho phép."
        }
        var connection: HttpURLConnection? = null
        try {
            connection = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 15000
                readTimeout = 55000
                useCaches = false
                // Google API calls must never forward a bearer token through an HTTP redirect.
                instanceFollowRedirects = false
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Authorization", "Bearer $token")
                if (contentType != null) setRequestProperty("Content-Type", contentType)
                if (body != null) doOutput = true
            }
            if (body != null) connection.outputStream.use { it.write(body) }
            val code = connection.responseCode
            if (allowEmpty && code == 204) return ByteArray(0)
            val stream: InputStream? = if (code in 200..299) connection.inputStream else connection.errorStream
            val response = stream?.use(::readLimited) ?: ByteArray(0)
            if (code !in 200..299) {
                val details = try {
                    JSONObject(String(response, StandardCharsets.UTF_8))
                        .optJSONObject("error")?.optString("message").orEmpty()
                } catch (_: Throwable) { "" }
                throw IllegalStateException("Google Drive HTTP $code: ${details.ifBlank { "Không thực hiện được yêu cầu." }}")
            }
            return response
        } finally {
            connection?.disconnect()
        }
    }

    private fun readLimited(stream: InputStream): ByteArray {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        var total = 0
        while (true) {
            val count = stream.read(buffer)
            if (count < 0) break
            total += count
            if (total > MAX_RESPONSE_BYTES) throw IllegalStateException("Google Drive trả dữ liệu vượt giới hạn 24 MB.")
            output.write(buffer, 0, count)
        }
        return output.toByteArray()
    }
}
