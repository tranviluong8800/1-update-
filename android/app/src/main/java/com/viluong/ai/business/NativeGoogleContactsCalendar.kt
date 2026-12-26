package com.viluong.ai.business

import android.Manifest
import android.accounts.Account
import android.accounts.AccountManager
import android.content.ContentProviderOperation
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.database.Cursor
import android.provider.CalendarContract
import android.provider.ContactsContract
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.LinkedHashMap
import java.util.Locale
import java.util.TimeZone

/**
 * Uses the device's Google account sync adapters. Contact and Calendar records
 * are created directly in Android's Google account data providers, not in React.
 */
internal object NativeGoogleContactsCalendar {
    private const val GOOGLE_ACCOUNT_TYPE = "com.google"
    private const val TIME_ZONE = "Asia/Ho_Chi_Minh"
    private const val REMINDER_KEY = "vl_calendar_reminders"
    private const val TAG_PREFIX = "VILUONG_ORDER_ID:"

    fun syncContact(context: Context, payload: JSONObject): JSONObject {
        val name = payload.optString("name").trim()
        val phone = payload.optString("phone").trim()
        val requestId = payload.optString("requestId")
        if (name.isBlank() || normalizePhone(phone).length < 8) {
            return result(false, requestId, "Thiếu tên hoặc số điện thoại hợp lệ.")
        }
        if (!hasPermission(context, Manifest.permission.READ_CONTACTS) ||
            !hasPermission(context, Manifest.permission.WRITE_CONTACTS)
        ) {
            return result(false, requestId, "Android cần quyền Danh bạ để kiểm tra trùng và đồng bộ.")
                .put("requiresPermission", true)
                .put("permissions", JSONArray().put(Manifest.permission.READ_CONTACTS).put(Manifest.permission.WRITE_CONTACTS))
        }

        val account = chooseGoogleAccount(context)
            ?: return result(false, requestId, "Thiết bị chưa có tài khoản Google trong Android. Thêm tài khoản Google rồi thử lại.")
        return try {
            val existing = findContactByPhone(context, phone)
            if (existing != null) {
                result(true, requestId, "Danh bạ trên máy đã có số $phone; giữ nguyên liên hệ hiện có, không tạo trùng.")
                    .put("created", false)
                    .put("alreadyExists", true)
                    .put("account", account.name)
                    .put("contactId", existing)
            } else {
                val operations = ArrayList<ContentProviderOperation>()
                operations.add(
                    ContentProviderOperation.newInsert(ContactsContract.RawContacts.CONTENT_URI)
                        .withValue(ContactsContract.RawContacts.ACCOUNT_NAME, account.name)
                        .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, account.type)
                        .build()
                )
                operations.add(
                    ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, name)
                        .build()
                )
                operations.add(
                    ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, phone)
                        .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE)
                        .build()
                )
                val results = context.contentResolver.applyBatch(ContactsContract.AUTHORITY, operations)
                val rawUri = results.firstOrNull()?.uri
                val rawId = rawUri?.lastPathSegment.orEmpty()
                result(true, requestId, "Đã thêm $name vào Danh bạ Google (${account.name}).")
                    .put("created", true)
                    .put("alreadyExists", false)
                    .put("account", account.name)
                    .put("rawContactId", rawId)
            }
        } catch (error: Throwable) {
            result(false, requestId, "Không đồng bộ được Danh bạ Google: ${error.message ?: "lỗi Android Contacts"}.")
        }
    }

    fun syncCalendar(context: Context, payload: JSONObject): JSONObject {
        val requestId = payload.optString("requestId")
        val orders = payload.optJSONArray("orders") ?: JSONArray()
        val allowPatchExisting = payload.optBoolean("allowPatchExisting", false)
        if (orders.length() == 0) return result(false, requestId, "Không có đơn hàng cần đồng bộ.")

        if (!hasPermission(context, Manifest.permission.READ_CALENDAR) ||
            !hasPermission(context, Manifest.permission.WRITE_CALENDAR)
        ) {
            return result(false, requestId, "Android cần quyền Lịch để tìm sự kiện cũ và đồng bộ Google Calendar.")
                .put("requiresPermission", true)
                .put("permissions", JSONArray().put(Manifest.permission.READ_CALENDAR).put(Manifest.permission.WRITE_CALENDAR))
        }

        return try {
            val calendar = chooseWritableGoogleCalendar(context)
                ?: return result(false, requestId, "Không tìm thấy lịch Google có quyền ghi. Kiểm tra tài khoản Google và bật đồng bộ Lịch trên Android.")
            val reminders = readReminderSnapshot(context)
            var synced = 0
            var needsConfirm = 0
            val summaries = ArrayList<String>()
            val updatedReminders = ArrayList<JSONObject>()
            for (index in 0 until orders.length()) {
                val order = orders.optJSONObject(index) ?: continue
                val orderId = order.optString("id").trim()
                if (orderId.isBlank()) continue
                val events = buildOrderEvents(order)
                for (event in events) {
                    val marker = "$TAG_PREFIX$orderId;TYPE:${event.type}"
                    val existing = findExistingEvent(context, calendar.id, marker)
                    val stored = reminders.firstOrNull {
                        it.optString("orderId") == orderId && it.optString("type") == event.type
                    }
                    if (existing != null) {
                        val same = existing.title == event.title &&
                            existing.description == event.description &&
                            existing.location == event.location &&
                            existing.startAt == event.startAt
                        if (!same && !allowPatchExisting) {
                            needsConfirm++
                            updatedReminders.add(
                                reminderRecord(orderId, event, existing.id, "pending_confirmation")
                                    .put("lastError", "Sự kiện Google Calendar đã tồn tại và nội dung thay đổi; cần xác nhận cập nhật.")
                            )
                            continue
                        }
                        if (!same && allowPatchExisting) {
                            updateEvent(context, existing.id, calendar.id, event)
                            synced++
                            summaries.add("Đã cập nhật: ${event.title}")
                        } else {
                            updatedReminders.add(reminderRecord(orderId, event, existing.id, "synced"))
                            continue
                        }
                        updatedReminders.add(reminderRecord(orderId, event, existing.id, "synced"))
                    } else {
                        val knownId = stored?.optString("googleEventId").orEmpty()
                        if (knownId.isNotBlank() && eventExists(context, knownId)) {
                            val known = readEvent(context, knownId)
                            if (known != null && !allowPatchExisting &&
                                (known.title != event.title || known.description != event.description ||
                                    known.location != event.location || known.startAt != event.startAt)
                            ) {
                                needsConfirm++
                                val pendingRecord = reminderRecord(orderId, event, known.id, "pending_confirmation")
                                    .put("lastError", "Sự kiện đã liên kết có thay đổi; cần xác nhận cập nhật.")
                                updatedReminders.add(pendingRecord)
                                continue
                            }
                            if (known != null && allowPatchExisting) {
                                updateEvent(context, known.id, calendar.id, event)
                            }
                            updatedReminders.add(reminderRecord(orderId, event, knownId, "synced"))
                            continue
                        }
                        val eventId = insertEvent(context, calendar.id, event)
                        synced++
                        summaries.add("Đã tạo: ${event.title}")
                        updatedReminders.add(reminderRecord(orderId, event, eventId, "synced"))
                    }
                }
            }

            val merged = mergeReminderRecords(reminders, updatedReminders)
            NativeSettingsStore.put(context, REMINDER_KEY, merged.toString())
            result(needsConfirm == 0, requestId,
                if (needsConfirm > 0) "Có $needsConfirm sự kiện Google Calendar đã đổi nội dung. Bấm xác nhận cập nhật để ghi thay đổi."
                else if (synced > 0) "Đã đồng bộ $synced sự kiện vào lịch Google trên thiết bị."
                else "Các lịch giao máy và bảo hành đã được đồng bộ; không tạo sự kiện trùng.")
                .put("syncedCount", synced)
                .put("needsConfirmCount", needsConfirm)
                .put("complete", true)
                .put("calendarAccount", calendar.accountName)
                .put("summaries", JSONArray(summaries))
        } catch (_: SecurityException) {
            result(false, requestId, "Chưa được cấp quyền truy cập Lịch Android.")
                .put("requiresPermission", true)
                .put("permissions", JSONArray().put(Manifest.permission.READ_CALENDAR).put(Manifest.permission.WRITE_CALENDAR))
        } catch (error: Throwable) {
            result(false, requestId, "Không đồng bộ được Google Calendar: ${error.message ?: "lỗi Android Calendar"}.")
        }
    }

    private data class CalendarChoice(val id: Long, val accountName: String, val displayName: String)
    private data class ExistingEvent(
        val id: String, val title: String, val description: String,
        val location: String, val startAt: Long
    )
    private data class OrderEvent(
        val type: String, val title: String, val description: String,
        val location: String, val startAt: Long, val endAt: Long
    )

    private fun result(ok: Boolean, requestId: String, message: String) =
        JSONObject().put("ok", ok).put("requestId", requestId).put("message", message)

    private fun hasPermission(context: Context, permission: String) =
        ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

    private fun chooseGoogleAccount(context: Context): Account? {
        val all = AccountManager.get(context).getAccountsByType(GOOGLE_ACCOUNT_TYPE)
        if (all.isEmpty()) return null
        val saved = try { NativeSettingsStore.getJson(context, "vl_settings").optString("googleEmail") } catch (_: Throwable) { "" }
        return all.firstOrNull { it.name.equals(saved, true) } ?: all.first()
    }

    private fun findContactByPhone(context: Context, target: String): String? {
        val uri = android.net.Uri.withAppendedPath(
            ContactsContract.CommonDataKinds.Phone.CONTENT_FILTER_URI,
            android.net.Uri.encode(target)
        )
        context.contentResolver.query(
            uri,
            arrayOf(ContactsContract.CommonDataKinds.Phone.CONTACT_ID, ContactsContract.CommonDataKinds.Phone.NUMBER),
            null, null, null
        )?.use { cursor ->
            while (cursor.moveToNext()) {
                val value = cursor.getString(1).orEmpty()
                if (samePhone(value, target)) return cursor.getString(0)
            }
        }
        return null
    }

    private fun normalizePhone(value: String): String {
        var digits = value.filter { it.isDigit() }
        if (digits.startsWith("0084")) digits = "0" + digits.substring(4)
        else if (digits.startsWith("84") && digits.length >= 10) digits = "0" + digits.substring(2)
        return digits
    }

    private fun samePhone(left: String, right: String): Boolean {
        val a = normalizePhone(left)
        val b = normalizePhone(right)
        return a.isNotBlank() && b.isNotBlank() &&
            (a == b || (a.length >= 9 && b.length >= 9 && a.takeLast(9) == b.takeLast(9)))
    }

    private fun chooseWritableGoogleCalendar(context: Context): CalendarChoice? {
        val columns = arrayOf(
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.ACCOUNT_NAME,
            CalendarContract.Calendars.ACCOUNT_TYPE,
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL,
            CalendarContract.Calendars.VISIBLE
        )
        val candidates = ArrayList<CalendarChoice>()
        context.contentResolver.query(
            CalendarContract.Calendars.CONTENT_URI,
            columns,
            "${CalendarContract.Calendars.ACCOUNT_TYPE}=? AND ${CalendarContract.Calendars.VISIBLE}=1",
            arrayOf(GOOGLE_ACCOUNT_TYPE),
            null
        )?.use { cursor ->
            val idCol = cursor.getColumnIndexOrThrow(CalendarContract.Calendars._ID)
            val nameCol = cursor.getColumnIndexOrThrow(CalendarContract.Calendars.ACCOUNT_NAME)
            val accessCol = cursor.getColumnIndexOrThrow(CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL)
            val displayCol = cursor.getColumnIndexOrThrow(CalendarContract.Calendars.CALENDAR_DISPLAY_NAME)
            while (cursor.moveToNext()) {
                val access = cursor.getInt(accessCol)
                if (access < CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR) continue
                candidates.add(CalendarChoice(
                    cursor.getLong(idCol),
                    cursor.getString(nameCol).orEmpty(),
                    cursor.getString(displayCol).orEmpty()
                ))
            }
        }
        if (candidates.isEmpty()) return null
        val savedEmail = try { NativeSettingsStore.getJson(context, "vl_settings").optString("googleEmail") } catch (_: Throwable) { "" }
        return candidates.firstOrNull { it.accountName.equals(savedEmail, true) } ?: candidates.first()
    }

    private fun buildOrderEvents(order: JSONObject): List<OrderEvent> {
        val orderId = order.optString("id").trim()
        val delivery = parseDate(order.optString("deliveryDate")) ?: return emptyList()
        val orderCode = order.optString("orderCode").ifBlank { orderId.take(8) }
        val customer = order.optString("customerName").ifBlank { order.optString("customer", "Khách hàng") }
        val product = order.optString("productName").ifBlank { order.optString("machineName") }
        val phone = order.optString("phone")
        val location = order.optString("address")
        val notes = order.optString("notes")
        val deliveryTitle = "Giao máy · $orderCode · $customer"
        val deliveryDescription = buildString {
            append("$TAG_PREFIX$orderId;TYPE:delivery")
            if (product.isNotBlank()) append("\nMáy: $product")
            if (phone.isNotBlank()) append("\nSĐT: $phone")
            if (notes.isNotBlank()) append("\nGhi chú: $notes")
        }
        val events = ArrayList<OrderEvent>()
        events.add(OrderEvent("delivery", deliveryTitle, deliveryDescription, location, atTime(delivery, 8, 30), atTime(delivery, 9, 0)))

        val warranty = order.optString("warranty").ifBlank { order.optString("warrantyPeriod") }
        if (warranty.isNotBlank() || notes.contains("bảo hành", true)) {
            val expiry = computeWarrantyExpiry(delivery, warranty)
            val title = "Bảo hành · $orderCode · $customer"
            val description = "$TAG_PREFIX$orderId;TYPE:warranty\nMáy: $product\nSĐT: $phone\nBảo hành: ${warranty.ifBlank { "12 tháng" }}"
            events.add(OrderEvent("warranty", title, description, location, atTime(expiry, 9, 0), atTime(expiry, 9, 30)))
        }
        return events
    }

    private fun parseDate(rawValue: String): Date? {
        val raw = rawValue.trim()
        if (raw.isBlank()) return null
        val formats = listOf("yyyy-MM-dd", "dd/MM/yyyy", "d/M/yyyy", "dd-MM-yyyy", "d-M-yyyy")
        formats.forEach { format ->
            try {
                val parser = SimpleDateFormat(format, Locale.US).apply {
                    isLenient = false
                    timeZone = TimeZone.getTimeZone(TIME_ZONE)
                }
                parser.parse(raw)?.let { return it }
            } catch (_: Throwable) { }
        }
        return null
    }

    private fun computeWarrantyExpiry(delivery: Date, rawWarranty: String): Date {
        val raw = rawWarranty.trim().lowercase(Locale.ROOT)
        parseDate(rawWarranty)?.let { return it }
        val calendar = Calendar.getInstance(TimeZone.getTimeZone(TIME_ZONE)).apply { time = delivery }
        val yearMatch = Regex("(\\d+)\\s*năm").find(raw)
        val monthMatch = Regex("(\\d+)\\s*tháng").find(raw)
        val weekMatch = Regex("(\\d+)\\s*tuần").find(raw)
        val dayMatch = Regex("(\\d+)\\s*ngày").find(raw)
        when {
            yearMatch != null -> calendar.add(Calendar.YEAR, yearMatch.groupValues[1].toInt())
            monthMatch != null -> calendar.add(Calendar.MONTH, monthMatch.groupValues[1].toInt())
            weekMatch != null -> calendar.add(Calendar.DAY_OF_YEAR, weekMatch.groupValues[1].toInt() * 7)
            dayMatch != null -> calendar.add(Calendar.DAY_OF_YEAR, dayMatch.groupValues[1].toInt())
            else -> calendar.add(Calendar.MONTH, 12)
        }
        return calendar.time
    }

    private fun atTime(date: Date, hour: Int, minute: Int): Long {
        return Calendar.getInstance(TimeZone.getTimeZone(TIME_ZONE)).apply {
            time = date
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    private fun findExistingEvent(context: Context, calendarId: Long, marker: String): ExistingEvent? {
        val selection = "${CalendarContract.Events.CALENDAR_ID}=? AND ${CalendarContract.Events.DESCRIPTION} LIKE ?"
        val cursor = context.contentResolver.query(
            CalendarContract.Events.CONTENT_URI,
            arrayOf(CalendarContract.Events._ID, CalendarContract.Events.TITLE, CalendarContract.Events.DESCRIPTION,
                CalendarContract.Events.EVENT_LOCATION, CalendarContract.Events.DTSTART),
            selection, arrayOf(calendarId.toString(), "%$marker%"), null
        )
        return cursor?.use { if (it.moveToFirst()) existingFromCursor(it) else null }
    }

    private fun readEvent(context: Context, eventId: String): ExistingEvent? {
        val cursor = context.contentResolver.query(
            CalendarContract.Events.CONTENT_URI,
            arrayOf(CalendarContract.Events._ID, CalendarContract.Events.TITLE, CalendarContract.Events.DESCRIPTION,
                CalendarContract.Events.EVENT_LOCATION, CalendarContract.Events.DTSTART),
            "${CalendarContract.Events._ID}=?",
            arrayOf(eventId), null
        )
        return cursor?.use { if (it.moveToFirst()) existingFromCursor(it) else null }
    }

    private fun existingFromCursor(cursor: Cursor): ExistingEvent = ExistingEvent(
        cursor.getString(0), cursor.getString(1).orEmpty(), cursor.getString(2).orEmpty(),
        cursor.getString(3).orEmpty(), cursor.getLong(4)
    )

    private fun eventExists(context: Context, eventId: String): Boolean = readEvent(context, eventId) != null

    private fun insertEvent(context: Context, calendarId: Long, event: OrderEvent): String {
        val values = eventValues(calendarId, event)
        val uri = context.contentResolver.insert(CalendarContract.Events.CONTENT_URI, values)
            ?: throw IllegalStateException("Android không tạo được sự kiện Lịch.")
        return uri.lastPathSegment ?: throw IllegalStateException("Không đọc được mã sự kiện vừa tạo.")
    }

    private fun updateEvent(context: Context, eventId: String, calendarId: Long, event: OrderEvent) {
        val updated = context.contentResolver.update(
            CalendarContract.Events.CONTENT_URI,
            eventValues(calendarId, event),
            "${CalendarContract.Events._ID}=?",
            arrayOf(eventId)
        )
        if (updated != 1) throw IllegalStateException("Không cập nhật được sự kiện Google Calendar cũ.")
    }

    private fun eventValues(calendarId: Long, event: OrderEvent) = ContentValues().apply {
        put(CalendarContract.Events.CALENDAR_ID, calendarId)
        put(CalendarContract.Events.TITLE, event.title)
        put(CalendarContract.Events.DESCRIPTION, event.description)
        put(CalendarContract.Events.EVENT_LOCATION, event.location)
        put(CalendarContract.Events.DTSTART, event.startAt)
        put(CalendarContract.Events.DTEND, event.endAt)
        put(CalendarContract.Events.EVENT_TIMEZONE, TIME_ZONE)
        put(CalendarContract.Events.AVAILABILITY, CalendarContract.Events.AVAILABILITY_BUSY)
        put(CalendarContract.Events.HAS_ALARM, 0)
    }

    private fun readReminderSnapshot(context: Context): List<JSONObject> {
        val raw = try { NativeSettingsStore.get(context, REMINDER_KEY) } catch (_: Throwable) { "" }
        if (raw.isBlank()) return emptyList()
        val array = try { JSONArray(raw) } catch (_: Throwable) { JSONArray() }
        return (0 until array.length()).mapNotNull { array.optJSONObject(it)?.let { item -> JSONObject(item.toString()) } }
    }

    private fun reminderRecord(orderId: String, event: OrderEvent, eventId: String, status: String) = JSONObject()
        .put("id", "$orderId-${event.type}")
        .put("orderId", orderId)
        .put("type", event.type)
        .put("title", event.title)
        .put("description", event.description)
        .put("location", event.location)
        .put("targetDateIso", SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = TimeZone.getTimeZone(TIME_ZONE) }.format(Date(event.startAt)))
        .put("googleEventId", eventId)
        .put("syncStatus", status)
        .put("updatedAt", java.time.Instant.now().toString())

    private fun mergeReminderRecords(existing: List<JSONObject>, updates: List<JSONObject>): JSONArray {
        val map = LinkedHashMap<String, JSONObject>()
        existing.forEach { item -> map[item.optString("id")] = JSONObject(item.toString()) }
        updates.forEach { item -> map[item.optString("id")] = JSONObject(item.toString()) }
        return JSONArray(map.values.toList())
    }
}
