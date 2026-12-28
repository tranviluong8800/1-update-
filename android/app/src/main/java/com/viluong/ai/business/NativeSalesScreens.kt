package com.viluong.ai.business

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.ContactsContract
import android.provider.CalendarContract
import android.os.Handler
import android.os.Looper
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.webkit.WebView
import android.webkit.WebViewClient
import android.util.Base64
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items as gridItems
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Inventory2
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

internal data class NativeCustomerPrefill(
    val name: String,
    val phone: String,
    val address: String,
    val productName: String = "",
    val depositAmount: Double? = null,
    val depositMethod: String = "",
    val bankName: String = "",
    val deliveryDate: String = "",
    val notes: String = "",
    val totalPrice: Double? = null,
    val shippingFee: Double? = null,
    val warranty: String = "",
    val quantity: Int? = null
)
internal data class NativeInventoryPrefill(
    val inventoryId: String,
    val name: String,
    val price: Double,
    val imageUrls: List<String>,
    val warranty: String
)
private data class NativeBankOption(
    val id: String,
    val shortName: String,
    val fullName: String,
    val bin: String,
    val color: String,
    val code: String,
    val logo: String
)

private val nativeBankOptions = listOf(
    NativeBankOption("vcb", "Vietcombank", "Ngân hàng TMCP Ngoại thương Việt Nam", "970436", "#006B3E", "VCB", "https://api.vietqr.io/img/VCB.png"),
    NativeBankOption("icb", "VietinBank", "Ngân hàng TMCP Công thương Việt Nam", "970415", "#005993", "CTG", "https://api.vietqr.io/img/ICB.png"),
    NativeBankOption("bidv", "BIDV", "Ngân hàng TMCP Đầu tư và Phát triển Việt Nam", "970418", "#005A9C", "BIDV", "https://api.vietqr.io/img/BIDV.png"),
    NativeBankOption("vba", "Agribank", "Ngân hàng Nông nghiệp và Phát triển Nông thôn VN", "970405", "#9C1C23", "AGR", "https://api.vietqr.io/img/VBA.png"),
    NativeBankOption("tcb", "Techcombank", "Ngân hàng TMCP Kỹ thương Việt Nam", "970407", "#C8102E", "TCB", "https://api.vietqr.io/img/TCB.png"),
    NativeBankOption("mb", "MB Bank", "Ngân hàng TMCP Quân đội", "970422", "#141ED2", "MB", "https://api.vietqr.io/img/MB.png"),
    NativeBankOption("acb", "ACB", "Ngân hàng TMCP Á Châu", "970416", "#0066B3", "ACB", "https://api.vietqr.io/img/ACB.png"),
    NativeBankOption("vpb", "VPBank", "Ngân hàng TMCP Việt Nam Thịnh Vượng", "970432", "#009E49", "VPB", "https://api.vietqr.io/img/VPB.png"),
    NativeBankOption("stb", "Sacombank", "Ngân hàng TMCP Sài Gòn Thương Tín", "970403", "#004B91", "STB", "https://api.vietqr.io/img/STB.png"),
    NativeBankOption("tpb", "TPBank", "Ngân hàng TMCP Tiên Phong", "970423", "#632A7B", "TPB", "https://api.vietqr.io/img/TPB.png"),
    NativeBankOption("hdb", "HDBank", "Ngân hàng TMCP Phát triển TP.HCM", "970437", "#D71920", "HDB", "https://api.vietqr.io/img/HDB.png"),
    NativeBankOption("shb", "SHB", "Ngân hàng TMCP Sài Gòn - Hà Nội", "970443", "#F37021", "SHB", "https://api.vietqr.io/img/SHB.png"),
    NativeBankOption("vib", "VIB", "Ngân hàng TMCP Quốc tế Việt Nam", "970441", "#00529B", "VIB", "https://api.vietqr.io/img/VIB.png"),
    NativeBankOption("seab", "SeABank", "Ngân hàng TMCP Đông Nam Á", "970440", "#D31E25", "SSB", "https://api.vietqr.io/img/SEAB.png"),
    NativeBankOption("msb", "MSB", "Ngân hàng TMCP Hàng Hải Việt Nam", "970426", "#E31837", "MSB", "https://api.vietqr.io/img/MSB.png"),
    NativeBankOption("lpb", "LienVietPostBank", "Ngân hàng TMCP Lộc Phát Việt Nam (LPBank)", "970449", "#F4A900", "LPB", "https://api.vietqr.io/img/LPB.png"),
    NativeBankOption("ocb", "OCB", "Ngân hàng TMCP Phương Đông", "970448", "#008C45", "OCB", "https://api.vietqr.io/img/OCB.png"),
    NativeBankOption("eib", "Eximbank", "Ngân hàng TMCP Xuất Nhập Khẩu Việt Nam", "970431", "#0055A5", "EIB", "https://api.vietqr.io/img/EIB.png"),
    NativeBankOption("scb", "SCB", "Ngân hàng TMCP Sài Gòn", "970429", "#00558F", "SCB", "https://api.vietqr.io/img/SCB.png"),
    NativeBankOption("ncb", "NCB", "Ngân hàng TMCP Quốc Dân", "970419", "#0056A6", "NCB", "https://api.vietqr.io/img/NCB.png"),
    NativeBankOption("abb", "ABBANK", "Ngân hàng TMCP An Bình", "970425", "#009688", "ABB", "https://api.vietqr.io/img/ABB.png"),
    NativeBankOption("bab", "Bac A Bank", "Ngân hàng TMCP Bắc Á", "970409", "#D99B00", "BAB", "https://api.vietqr.io/img/BAB.png"),
    NativeBankOption("bvb", "BaoVietBank", "Ngân hàng TMCP Bảo Việt", "970438", "#0062AD", "BVB", "https://api.vietqr.io/img/BVB.png"),
    NativeBankOption("vccb", "BVBank", "Ngân hàng TMCP Bản Việt", "970454", "#1E40AF", "VCCB", "https://api.vietqr.io/img/VCCB.png"),
    NativeBankOption("vietbank", "VietBank", "Ngân hàng TMCP Việt Nam Thương Tín", "970433", "#005B9A", "VIETBANK", "https://api.vietqr.io/img/VIETBANK.png"),
    NativeBankOption("klb", "KienLongBank", "Ngân hàng TMCP Kiên Long", "970452", "#0072BC", "KLB", "https://api.vietqr.io/img/KLB.png"),
    NativeBankOption("pgb", "PGBank", "Ngân hàng TMCP Thịnh vượng và Phát triển", "970430", "#E11D48", "PGB", "https://api.vietqr.io/img/PGB.png"),
    NativeBankOption("sgicb", "Saigonbank", "Ngân hàng TMCP Sài Gòn Công Thương", "970400", "#006838", "SGB", "https://api.vietqr.io/img/SGICB.png"),
    NativeBankOption("nab", "Nam A Bank", "Ngân hàng TMCP Nam Á", "970428", "#0054A6", "NAB", "https://api.vietqr.io/img/NAB.png"),
    NativeBankOption("vab", "Viet A Bank", "Ngân hàng TMCP Việt Á", "970427", "#0062A8", "VAB", "https://api.vietqr.io/img/VAB.png"),
    NativeBankOption("gpb", "GPBank", "Ngân hàng TM TNHH MTV Dầu Khí Toàn Cầu", "970408", "#0284C7", "GPB", "https://api.vietqr.io/img/GPB.png"),
    NativeBankOption("cbb", "CBBank", "Ngân hàng TM TNHH MTV Xây dựng Việt Nam", "970444", "#0369A1", "CBB", "https://api.vietqr.io/img/CBB.png"),
    NativeBankOption("oceanbank", "OceanBank", "Ngân hàng TM TNHH MTV Đại Dương", "970414", "#0EA5E9", "OCEANBANK", "https://api.vietqr.io/img/OCEANBANK.png"),
    NativeBankOption("dob", "Dong A Bank", "Ngân hàng TMCP Đông Á", "970406", "#004A99", "DOB", "https://api.vietqr.io/img/DOB.png"),
    NativeBankOption("pvcb", "PVcomBank", "Ngân hàng TMCP Đại Chúng Việt Nam", "970412", "#F59E0B", "PVCB", "https://api.vietqr.io/img/PVCB.png"),
    NativeBankOption("uob", "UOB", "Ngân hàng United Overseas Bank Việt Nam", "970458", "#00377B", "UOB", "https://api.vietqr.io/img/UOB.png"),
    NativeBankOption("hsbc", "HSBC", "Ngân hàng TNHH MTV HSBC Việt Nam", "458761", "#DB0011", "HSBC", "https://api.vietqr.io/img/HSBC.png"),
    NativeBankOption("scvn", "Standard Chartered", "Ngân hàng TNHH MTV Standard Chartered VN", "970410", "#0072AA", "SCVN", "https://api.vietqr.io/img/SCVN.png"),
    NativeBankOption("citibank", "Citibank", "Ngân hàng Citibank N.A. Việt Nam", "533948", "#003B70", "CITIBANK", "https://api.vietqr.io/img/CITIBANK.png"),
    NativeBankOption("shbv", "Shinhan", "Ngân hàng TNHH MTV Shinhan Việt Nam", "970424", "#0046FF", "SHBVN", "https://api.vietqr.io/img/SHBVN.png"),
    NativeBankOption("wvn", "Woori", "Ngân hàng TNHH MTV Woori Việt Nam", "970457", "#0067AC", "WVN", "https://api.vietqr.io/img/WVN.png"),
    NativeBankOption("kbank", "KBank", "Ngân hàng Đại chúng TNHH Kasikornbank", "668888", "#138F2D", "KBANK", "https://api.vietqr.io/img/KBANK.png"),
    NativeBankOption("cimb", "CIMB", "Ngân hàng TNHH MTV CIMB Việt Nam", "422589", "#790008", "CIMB", "https://api.vietqr.io/img/CIMB.png"),
    NativeBankOption("jcb", "JCB", "Thẻ thanh toán quốc tế JCB", "356000", "#0F4C81", "JCB", "https://api.vietqr.io/img/VRB.png"),
    NativeBankOption("cake", "CAKE", "Ngân hàng số CAKE by VPBank", "546034", "#FF2D87", "CAKE", "https://api.vietqr.io/img/CAKE.png"),
    NativeBankOption("timo", "Timo", "Ngân hàng số Timo by BVBank", "963388", "#4B286D", "TIMO", "https://api.vietqr.io/img/TIMO.png"),
    NativeBankOption("momo", "Ví MoMo", "Ví điện tử MoMo (M_Service)", "971005", "#A50064", "MOMO", "https://cdn.haitrieu.com/wp-content/uploads/2022/10/Logo-MoMo-Circle.png"),
    NativeBankOption("zalopay", "ZaloPay", "Ví điện tử ZaloPay (Zion)", "971011", "#0068FF", "ZALOPAY", "https://cdn.haitrieu.com/wp-content/uploads/2022/10/Logo-ZaloPay-Square.png"),
    NativeBankOption("viettelmoney", "Viettel Money", "Hệ sinh thái tài chính số Viettel Money", "971005", "#EE0033", "VTMONEY", "https://api.vietqr.io/img/VTLMONEY.png")
)

private fun nativeBankSearchKey(value: String): String =
    java.text.Normalizer.normalize(value, java.text.Normalizer.Form.NFD)
        .replace(Regex("\\p{Mn}+"), "")
        .lowercase(Locale.ROOT)
        .trim()


private fun matchesNativeCustomerPhone(customer: JSONObject, phone: String): Boolean {
    if (NativeCustomerPhoneMatcher.matches(customer.optString("phone", ""), phone)) return true
    val aliases = customer.optJSONArray("phoneAliases") ?: return false
    for (index in 0 until aliases.length()) {
        if (NativeCustomerPhoneMatcher.matches(aliases.optString(index, ""), phone)) return true
    }
    return false
}

private fun moneyText(value: Double): String = NativeMoneyFormatter.formatVnd(value)
private fun stockText(value: Double): String =
    if (value.isFinite()) java.math.BigDecimal.valueOf(value).stripTrailingZeros().toPlainString() else "0"

private fun sanitizeStockInput(raw: String): String {
    val output = StringBuilder()
    var decimalSeen = false
    raw.forEach { character ->
        when {
            character.isDigit() -> output.append(character)
            (character == '.' || character == ',') && !decimalSeen -> {
                output.append('.')
                decimalSeen = true
            }
        }
    }
    return output.toString()
}

private fun parseStockInput(raw: String): Double? =
    raw.replace(',', '.').toDoubleOrNull()?.takeIf { it.isFinite() && it >= 0.0 && it <= 999999.0 }

private fun moneyValue(value: String): Double = value.replace(".", "").replace(",", "").replace("[^0-9]".toRegex(), "").toDoubleOrNull() ?: 0.0
private fun isValidNativeVietnamesePhone(value: String): Boolean =
    NativeCustomerPhoneMatcher.isValidVietnameseNumber(value)
private fun currentOrderDate(): String = java.time.LocalDate.now().toString()

private fun openNativeCustomerDialer(context: Context, phone: String) {
    val clean = phone.trim().filter { it.isDigit() || it == '+' }
    if (clean.isBlank()) return
    try { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:$clean"))) } catch (_: Throwable) { }
}

private fun openNativeCustomerZalo(context: Context, phone: String) {
    val digits = phone.filter(Char::isDigit)
    if (digits.isBlank()) return
    try { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://zalo.me/$digits"))) } catch (_: Throwable) { }
}

private fun openNativeCustomerMap(context: Context, address: String) {
    val clean = address.trim()
    if (clean.isBlank()) return
    try { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(clean)))) } catch (_: Throwable) { }
}

private fun openNativeContactEditor(context: Context, name: String, phone: String, address: String) {
    try {
        val intent = Intent(Intent.ACTION_INSERT, ContactsContract.Contacts.CONTENT_URI).apply {
            putExtra(ContactsContract.Intents.Insert.NAME, name)
            putExtra(ContactsContract.Intents.Insert.PHONE, phone)
            putExtra(ContactsContract.Intents.Insert.PHONE_TYPE, ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE)
            putExtra(ContactsContract.Intents.Insert.POSTAL, address)
            putExtra(ContactsContract.Intents.Insert.POSTAL_TYPE, ContactsContract.CommonDataKinds.StructuredPostal.TYPE_HOME)
        }
        context.startActivity(intent)
    } catch (_: Throwable) {
    }
}

private fun nativeCustomerCalendarDate(raw: String): java.time.LocalDate? {
    val value = raw.trim()
    val iso = Regex("^(\\d{4})-(\\d{2})-(\\d{2})").find(value)
    if (iso != null) return runCatching {
        java.time.LocalDate.of(iso.groupValues[1].toInt(), iso.groupValues[2].toInt(), iso.groupValues[3].toInt())
    }.getOrNull()
    val dmy = Regex("^(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4})$").find(value)
    if (dmy != null) return runCatching {
        java.time.LocalDate.of(dmy.groupValues[3].toInt(), dmy.groupValues[2].toInt(), dmy.groupValues[1].toInt())
    }.getOrNull()
    return runCatching {
        java.time.Instant.parse(value).atZone(java.time.ZoneId.systemDefault()).toLocalDate()
    }.getOrNull()
}

private fun nativeCustomerWarrantyDate(order: JSONObject): java.time.LocalDate? {
    val base = nativeCustomerCalendarDate(order.string("deliveryDate").ifBlank { order.string("createdAt") }) ?: return null
    val raw = order.string("warranty").ifBlank { order.string("notes") }.trim()
    val lower = raw.lowercase(java.util.Locale.ROOT)
    if (raw.isBlank() && !order.string("notes").contains("bảo hành",true)) return null

    val ymd = Regex("(\\d{4})[/-](\\d{1,2})[/-](\\d{1,2})").find(raw)
    if (ymd != null) return runCatching {
        java.time.LocalDate.of(ymd.groupValues[1].toInt(),ymd.groupValues[2].toInt(),ymd.groupValues[3].toInt())
    }.getOrNull()
    val dmy = Regex("(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4})").find(raw)
    if (dmy != null) return runCatching {
        java.time.LocalDate.of(dmy.groupValues[3].toInt(),dmy.groupValues[2].toInt(),dmy.groupValues[1].toInt())
    }.getOrNull()
    val dm = Regex("(?:^|\\s)(\\d{1,2})[/-](\\d{1,2})(?:\\s|$)").find(raw)
    if (dm != null) {
        val day=dm.groupValues[1].toInt()
        val month=dm.groupValues[2].toInt()
        val candidate=runCatching { java.time.LocalDate.of(base.year,month,day) }.getOrNull() ?: return null
        return if(candidate.isBefore(base)) runCatching { candidate.plusYears(1) }.getOrNull() else candidate
    }
    Regex("(\\d+)\\s*năm").find(lower)?.let { return runCatching { base.plusYears(it.groupValues[1].toLong()) }.getOrNull() }
    Regex("(\\d+)\\s*tháng").find(lower)?.let { return runCatching { base.plusMonths(it.groupValues[1].toLong()) }.getOrNull() }
    Regex("(\\d+)\\s*tuần").find(lower)?.let { return runCatching { base.plusWeeks(it.groupValues[1].toLong()) }.getOrNull() }
    Regex("(\\d+)\\s*ngày").find(lower)?.let { return runCatching { base.plusDays(it.groupValues[1].toLong()) }.getOrNull() }
    return runCatching { base.plusMonths(12) }.getOrNull()
}

private fun openNativeCustomerCalendarEvent(
    context: Context,
    title: String,
    description: String,
    location: String,
    date: java.time.LocalDate,
    hour: Int,
    minute: Int,
    durationMinutes: Int
): Boolean {
    return try {
        val zone = java.time.ZoneId.systemDefault()
        val start = date.atTime(hour,minute).atZone(zone).toInstant().toEpochMilli()
        val end = date.atTime(hour,minute).plusMinutes(durationMinutes.toLong()).atZone(zone).toInstant().toEpochMilli()
        val intent = Intent(Intent.ACTION_INSERT).setData(CalendarContract.Events.CONTENT_URI).apply {
            putExtra(CalendarContract.Events.TITLE,title)
            putExtra(CalendarContract.Events.DESCRIPTION,description)
            putExtra(CalendarContract.Events.EVENT_LOCATION,location)
            putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME,start)
            putExtra(CalendarContract.EXTRA_EVENT_END_TIME,end)
        }
        context.startActivity(intent)
        true
    } catch (_: Throwable) {
        false
    }
}


private class NativeCustomerPrintAdapter(
    private val webView: WebView,
    private val delegate: PrintDocumentAdapter
) : PrintDocumentAdapter() {
    override fun onLayout(
        oldAttributes: PrintAttributes?,
        newAttributes: PrintAttributes,
        cancellationSignal: CancellationSignal,
        callback: LayoutResultCallback,
        extras: Bundle?
    ) {
        delegate.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras)
    }

    override fun onWrite(
        pages: Array<out PageRange>,
        destination: ParcelFileDescriptor,
        cancellationSignal: CancellationSignal,
        callback: WriteResultCallback
    ) {
        delegate.onWrite(pages, destination, cancellationSignal, callback)
    }

    override fun onFinish() {
        try { delegate.onFinish() } finally {
            try { webView.stopLoading(); webView.destroy() } catch (_: Throwable) { }
        }
    }
}

private fun nativeCustomerHtml(value: String): String = value
    .replace("&", "&amp;")
    .replace("<", "&lt;")
    .replace(">", "&gt;")
    .replace("\"", "&quot;")
    .replace("'", "&#39;")

private fun printNativeCustomerProfile(context: Context, customer: JSONObject, orders: List<JSONObject>): Boolean {
    return try {
        val printManager = context.getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return false
        val customerName = customer.string("name").ifBlank { "Khách hàng" }
        val title = "Ho so khach hang - " + customerName.take(45)
        val rows = orders.joinToString("") { order ->
            val code = nativeCustomerHtml(order.string("orderCode"))
            val product = nativeCustomerHtml(order.string("productName"))
            val delivery = nativeCustomerHtml(order.string("deliveryDate"))
            val total = nativeCustomerHtml(moneyText(order.number("totalPrice")))
            val deposit = nativeCustomerHtml(moneyText(order.number("depositAmount")))
            val remaining = nativeCustomerHtml(moneyText(order.number("remainingAmount")))
            "<tr><td>$code</td><td>$product</td><td>$delivery</td><td>$total</td><td>$deposit</td><td>$remaining</td></tr>"
        }.ifBlank { "<tr><td colspan=\"6\">Chưa có đơn hàng.</td></tr>" }
        val html = """
            <!doctype html><html lang="vi"><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <style>
              body{font-family:Arial,sans-serif;color:#172033;padding:24px;font-size:12px}
              h1{font-size:21px;margin:0 0 6px} .muted{color:#52627a}
              .summary{border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin:14px 0}
              table{width:100%;border-collapse:collapse;margin-top:10px}
              th,td{border:1px solid #cbd5e1;padding:7px 5px;text-align:left;vertical-align:top}
              th{background:#eaf2fb;font-size:10px}
              h2{font-size:15px;margin:20px 0 6px}
              @page{size:A4;margin:12mm}
            </style></head><body>
            <h1>HỒ SƠ KHÁCH HÀNG</h1><div class="muted">VĨ LƯƠNG BUSINESS</div>
            <div class="summary">
              <strong>${nativeCustomerHtml(customerName)}</strong><br>
              Số điện thoại: ${nativeCustomerHtml(customer.string("phone"))}<br>
              Địa chỉ: ${nativeCustomerHtml(customer.string("address"))}<br>
              Tổng mua: ${nativeCustomerHtml(moneyText(customer.number("totalSpent")))}<br>
              Công nợ: ${nativeCustomerHtml(moneyText(customer.number("totalDebt")))}<br>
              Số đơn: ${customer.optInt("orderCount",0)}
            </div>
            <h2>LỊCH SỬ ĐƠN HÀNG</h2>
            <table><thead><tr><th>Mã đơn</th><th>Sản phẩm / máy</th><th>Ngày giao</th><th>Tổng</th><th>Đã cọc</th><th>Còn nợ</th></tr></thead>
            <tbody>$rows</tbody></table>
            <p class="muted" style="margin-top:24px">In từ VĨ LƯƠNG BUSINESS</p>
            </body></html>
        """.trimIndent()
        val webView = WebView(context)
        webView.settings.javaScriptEnabled = false
        webView.setBackgroundColor(android.graphics.Color.WHITE)
        var submitted = false
        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String?) {
                if (submitted) return
                submitted = true
                try {
                    val delegate = webView.createPrintDocumentAdapter(title)
                    val adapter = NativeCustomerPrintAdapter(webView, delegate)
                    val attributes = PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .setResolution(PrintAttributes.Resolution("vl_customer_profile", "Vĩ Lương 300 DPI", 300, 300))
                        .setMinMargins(PrintAttributes.Margins(250, 250, 250, 250))
                        .build()
                    printManager.print(title, adapter, attributes)
                } catch (_: Throwable) {
                    try { webView.destroy() } catch (_: Throwable) { }
                }
            }
        }
        webView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
        true
    } catch (_: Throwable) {
        false
    }
}

private fun JSONObject.string(key: String): String = optString(key, "")
private fun JSONObject.number(key: String): Double = optDouble(key, 0.0)

private fun openNativeInventoryVideo(context: Context, videoUrl: String) {
    try {
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(Uri.parse(videoUrl), "video/*")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        context.startActivity(intent)
    } catch (_: Throwable) {
    }
}

private fun compressNativeInventoryImage(context: Context, uri: Uri): String? {
    return try {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sampleSize = 1
        while (bounds.outWidth / sampleSize > 960 || bounds.outHeight / sampleSize > 960) sampleSize *= 2
        val options = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        val bitmap = context.contentResolver.openInputStream(uri)?.use {
            BitmapFactory.decodeStream(it, null, options)
        } ?: return null
        val output = ByteArrayOutputStream()
        bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG, 82, output)
        bitmap.recycle()
        "data:image/jpeg;base64," + Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP)
    } catch (_: Throwable) {
        null
    }
}

@Composable
internal fun NativeCreateOrderScreen(
    uid: String,
    prefill: NativeCustomerPrefill?,
    onPrefillConsumed: () -> Unit,
    editOrderPrefill: JSONObject?,
    onEditOrderPrefillConsumed: () -> Unit,
    inventoryPrefill: NativeInventoryPrefill?,
    onInventoryPrefillConsumed: () -> Unit
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val repo = remember { NativeSalesRepository(NativeBusinessDatabase.getInstance(context)) }
    val executor = remember { NativeSalesRepository.sharedExecutor() }
    val main = remember { Handler(Looper.getMainLooper()) }
    var orders by remember { mutableStateOf(listOf<JSONObject>()) }
    var inventory by remember { mutableStateOf(listOf<JSONObject>()) }
    var customers by remember { mutableStateOf(listOf<JSONObject>()) }
    var customerSearch by remember { mutableStateOf("") }
    var orderSearch by remember { mutableStateOf("") }
    var selectedOrderDetailId by remember { mutableStateOf("") }
    var editingId by remember { mutableStateOf("") }
    var editingSnapshot by remember { mutableStateOf<JSONObject?>(null) }
    var customerName by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var productName by remember { mutableStateOf("") }
    var productImage by remember { mutableStateOf("") }
    var inventoryId by remember { mutableStateOf("") }
    var price by remember { mutableStateOf("") }
    var deposit by remember { mutableStateOf("0") }
    var shipping by remember { mutableStateOf("0") }
    var quantity by remember { mutableStateOf("1") }
    var deliveryDate by remember { mutableStateOf(currentOrderDate()) }
    var shippingPaidBy by remember { mutableStateOf("customer") }
    var depositMethod by remember { mutableStateOf("") }
    var remainingMethod by remember { mutableStateOf("") }
    var shippingPaymentMethod by remember { mutableStateOf("") }
    var bankName by remember { mutableStateOf("") }
    var bankCode by remember { mutableStateOf("") }
    var bankLogo by remember { mutableStateOf("") }
    var bankSearch by remember { mutableStateOf("") }
    var bankPickerOpen by remember { mutableStateOf(false) }
    var bankAccountNumber by remember { mutableStateOf("") }
    var bankAccountOwner by remember { mutableStateOf("") }
    var paymentTransactions by remember { mutableStateOf(listOf<JSONObject>()) }
    var transactionAmount by remember { mutableStateOf("") }
    var transactionMethod by remember { mutableStateOf("cash") }
    var editingTransactionId by remember { mutableStateOf("") }
    var transactionError by remember { mutableStateOf("") }
    var savedBankAccount by remember { mutableStateOf<JSONObject?>(null) }
    var warranty by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var productImageProcessing by remember { mutableStateOf(false) }
    val orderImageScope = rememberCoroutineScope()

    val orderImagePicker = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null && !productImageProcessing) {
            try { context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Throwable) { }
            productImageProcessing = true
            orderImageScope.launch {
                try {
                    val encoded = withContext(Dispatchers.IO) {
                        compressNativeInventoryImage(context, uri)
                    }
                    if (encoded != null) productImage = encoded
                    else error = "Không đọc được ảnh máy đã chọn."
                } catch (exception: Exception) {
                    error = exception.message ?: "Không xử lý được ảnh máy."
                } finally {
                    productImageProcessing = false
                }
            }
        }
    }

    fun load() {
        executor.execute {
            try {
                val o=repo.orders(uid); val i=repo.inventory(uid); val c=repo.customers(uid)
                main.post { orders=o; inventory=i; customers=c }
            } catch (e: Exception) { main.post { error=e.message ?: "Không đọc được dữ liệu Room." } }
        }
    }
    fun clearForm() {
        editingId=""; editingSnapshot=null; customerSearch=""; customerName=""; phone=""; address=""; productName=""; productImage=""; inventoryId=""
        price=""; deposit="0"; shipping="0"; quantity="1"; deliveryDate=currentOrderDate(); shippingPaidBy="customer"
        depositMethod=""; remainingMethod=""; shippingPaymentMethod=""; bankName=""; bankCode=""; bankLogo=""; bankAccountNumber=""; bankAccountOwner=""
        savedBankAccount?.let { saved ->
            bankName=saved.optString("bankName","")
            val savedBankId=saved.optString("bankId","").lowercase(Locale.ROOT)
            val known=nativeBankOptions.firstOrNull { it.id.equals(savedBankId,true) || it.code.equals(savedBankId,true) || it.shortName.equals(bankName,true) }
            bankCode=known?.code ?: savedBankId.uppercase(Locale.ROOT)
            bankLogo=known?.logo.orEmpty()
            bankAccountNumber=saved.optString("accountNumber","").filter(Char::isDigit)
            bankAccountOwner=saved.optString("accountOwner","").uppercase(Locale.ROOT)
        }
        warranty=""; notes=""
        paymentTransactions = emptyList(); transactionAmount = ""; transactionMethod = "cash"; editingTransactionId = ""; transactionError = ""
    }
    fun applySavedBankAccount() {
        val saved = savedBankAccount ?: return
        bankName = saved.optString("bankName", "")
        val savedBankId = saved.optString("bankId", "").lowercase(Locale.ROOT)
        val known = nativeBankOptions.firstOrNull { it.id.equals(savedBankId,true) || it.code.equals(savedBankId,true) || it.shortName.equals(bankName,true) }
        bankCode = known?.code ?: savedBankId.uppercase(Locale.ROOT)
        bankLogo = known?.logo.orEmpty()
        bankAccountNumber = saved.optString("accountNumber", "").filter(Char::isDigit)
        bankAccountOwner = saved.optString("accountOwner", "").uppercase(Locale.ROOT)
    }
    fun loadSavedBankAccount() {
        readNativeWebStorage(activity, "vl_saved_bank") { raw ->
            val saved = runCatching { JSONObject(raw) }.getOrNull()
            savedBankAccount = saved?.takeIf {
                it.optString("bankName").isNotBlank() &&
                    it.optString("bankId").isNotBlank() &&
                    it.optString("accountNumber").isNotBlank()
            }
            if (bankName.isBlank() && bankCode.isBlank() && bankAccountNumber.isBlank() && bankAccountOwner.isBlank()) {
                applySavedBankAccount()
            }
        }
    }
    fun beginEditOrder(order: JSONObject) {
        editingSnapshot = JSONObject(order.toString())
        editingId=order.string("id")
        customerName=order.string("customerName");phone=order.string("phone");address=order.string("address")
        productName=order.string("productName");productImage=order.string("productImage");inventoryId=order.string("inventoryId")
        price=(order.number("totalPrice") / order.optInt("quantity",1).coerceAtLeast(1)).toLong().toString()
        quantity=order.optInt("quantity",1).toString();deposit=order.number("depositAmount").toLong().toString()
        shipping=order.number("shippingFee").toLong().toString();deliveryDate=order.string("deliveryDate")
        shippingPaidBy=order.optString("shippingPaidBy","customer")
        val depositDetail=order.optJSONObject("paymentDeposit")
        val remainingDetail=order.optJSONObject("paymentRemaining")
        val shippingDetail=order.optJSONObject("shippingPayment")
        depositMethod=depositDetail?.optString("method")?.takeIf{it.isNotBlank()} ?: order.optString("depositMethod","")
        remainingMethod=order.optString("remainingMethod",remainingDetail?.optString("method") ?: "").ifBlank{remainingDetail?.optString("method") ?: ""}
        shippingPaymentMethod=shippingDetail?.optString("method")?.takeIf{it.isNotBlank()} ?: ""
        bankName=depositDetail?.optString("bankName")?.takeIf{it.isNotBlank()} ?: remainingDetail?.optString("bankName")?.takeIf{it.isNotBlank()} ?: shippingDetail?.optString("bankName")?.takeIf{it.isNotBlank()} ?: order.string("bankName")
        bankCode=(depositDetail?.optString("bankCode")?.takeIf{it.isNotBlank()} ?: remainingDetail?.optString("bankCode")?.takeIf{it.isNotBlank()} ?: shippingDetail?.optString("bankCode")?.takeIf{it.isNotBlank()} ?: order.string("bankId")).uppercase(Locale.ROOT)
        bankLogo=depositDetail?.optString("bankLogo")?.takeIf{it.isNotBlank()} ?: remainingDetail?.optString("bankLogo")?.takeIf{it.isNotBlank()} ?: shippingDetail?.optString("bankLogo")?.takeIf{it.isNotBlank()} ?: nativeBankOptions.firstOrNull { it.code.equals(bankCode,true) || it.id.equals(bankCode,true) || it.shortName.equals(bankName,true) }?.logo.orEmpty()
        bankAccountNumber=depositDetail?.optString("accountNumber")?.takeIf{it.isNotBlank()} ?: remainingDetail?.optString("accountNumber")?.takeIf{it.isNotBlank()} ?: shippingDetail?.optString("accountNumber")?.takeIf{it.isNotBlank()} ?: order.string("bankAccountNumber")
        bankAccountOwner=depositDetail?.optString("accountName")?.takeIf{it.isNotBlank()} ?: remainingDetail?.optString("accountName")?.takeIf{it.isNotBlank()} ?: shippingDetail?.optString("accountName")?.takeIf{it.isNotBlank()} ?: order.string("bankAccountOwner")
        warranty=order.string("warranty");notes=order.string("notes")
        paymentTransactions = order.optJSONArray("paymentTransactions")?.let { rows ->
            (0 until rows.length()).mapNotNull { index -> rows.optJSONObject(index)?.let { JSONObject(it.toString()) } }
        }.orEmpty()
        transactionAmount = ""; transactionMethod = "cash"; editingTransactionId = ""; transactionError = ""
    }
    LaunchedEffect(uid) {
        load()
        loadSavedBankAccount()
    }
    LaunchedEffect(editOrderPrefill) {
        val order = editOrderPrefill
        if (order != null) {
            beginEditOrder(order)
            customerSearch = ""
            onEditOrderPrefillConsumed()
        }
    }
    LaunchedEffect(prefill) {
        if (prefill != null) {
            customerSearch = ""
            customerName = prefill.name
            phone = prefill.phone
            address = prefill.address
            editingId = ""; editingSnapshot = null
            productName = prefill.productName
            productImage = ""; inventoryId = ""
            price = prefill.totalPrice?.takeIf { it > 0.0 && it.isFinite() }?.let {
                java.math.BigDecimal.valueOf(it).stripTrailingZeros().toPlainString()
            } ?: ""
            deposit = prefill.depositAmount?.takeIf { it > 0.0 && it.isFinite() }?.let {
                java.math.BigDecimal.valueOf(it).stripTrailingZeros().toPlainString()
            } ?: "0"
            shipping = prefill.shippingFee?.takeIf { it > 0.0 && it.isFinite() }?.let {
                java.math.BigDecimal.valueOf(it).stripTrailingZeros().toPlainString()
            } ?: "0"
            quantity = prefill.quantity?.coerceIn(1, 9999)?.toString() ?: "1"; shippingPaidBy = "customer"
            deliveryDate = prefill.deliveryDate.ifBlank { currentOrderDate() }
            depositMethod = prefill.depositMethod
            remainingMethod = ""; shippingPaymentMethod = ""
            val detectedBankKey = nativeBankSearchKey(prefill.bankName)
            val detectedBank = if (detectedBankKey.isBlank()) null else nativeBankOptions.firstOrNull { option ->
                listOf(option.id, option.shortName, option.fullName, option.code, option.bin).any { candidate ->
                    val candidateKey = nativeBankSearchKey(candidate)
                    candidateKey == detectedBankKey ||
                        candidateKey.contains(detectedBankKey) ||
                        detectedBankKey.contains(candidateKey)
                }
            }
            bankName = detectedBank?.shortName ?: prefill.bankName
            bankCode = detectedBank?.code.orEmpty()
            bankLogo = detectedBank?.logo.orEmpty()
            bankSearch = ""; bankPickerOpen = false
            bankAccountNumber = ""; bankAccountOwner = ""
            warranty = prefill.warranty
            notes = prefill.notes
            onPrefillConsumed()
        }
    }
    LaunchedEffect(inventoryPrefill) {
        val selected = inventoryPrefill
        if (selected != null) {
            editingId = ""
            editingSnapshot = null
            inventoryId = selected.inventoryId
            productName = selected.name
            price = selected.price.toLong().toString()
            productImage = selected.imageUrls.firstOrNull().orEmpty()
            warranty = selected.warranty
            quantity = "1"
            onInventoryPrefillConsumed()
        }
    }
    val filteredNativeBanks = remember(bankSearch) {
        val key = nativeBankSearchKey(bankSearch)
        if (key.isBlank()) nativeBankOptions else nativeBankOptions.filter { bank ->
            listOf(bank.shortName, bank.fullName, bank.code, bank.bin).any {
                nativeBankSearchKey(it).contains(key)
            }
        }
    }
    val filteredOrders = remember(orders, orderSearch) {
        val key = NativeInventoryNameMatcher.normalize(orderSearch)
        if (key.isBlank()) orders else orders.filter { order ->
            listOf(
                order.string("orderCode"),
                order.string("customerName"),
                order.string("phone"),
                order.string("productName"),
                order.string("address")
            ).any { NativeInventoryNameMatcher.normalize(it).contains(key) }
        }
    }

    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal=16.dp, vertical=8.dp),
        verticalArrangement=Arrangement.spacedBy(10.dp),
        contentPadding=PaddingValues(bottom=12.dp)
    ) {
        item {
            GlassPanel {
            Row(verticalAlignment=Alignment.CenterVertically) {
                Text(if(editingId.isEmpty()) "Thông tin đơn hàng mới" else "Sửa đơn hàng", color=TextPrimary, fontSize=16.sp, fontWeight=FontWeight.Bold, modifier=Modifier.weight(1f))
                if(editingId.isNotEmpty()) TextButton(onClick={clearForm()}) { Text("Hủy sửa") }
            }
            OutlinedTextField(customerName,{customerName=it},label={Text("Khách hàng")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            OutlinedTextField(phone,{phone=it},label={Text("Số điện thoại")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            OutlinedTextField(address,{address=it},label={Text("Địa chỉ giao hàng")},modifier=Modifier.fillMaxWidth(),minLines=2)
            OutlinedButton(onClick = { openNativeCustomerMap(context, address) }, enabled = address.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
                Text("Mở địa chỉ giao hàng trên Maps")
            }
            if(customers.isNotEmpty()) {
                OutlinedTextField(customerSearch,{customerSearch=it},label={Text("Tìm khách cũ theo tên / SĐT")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                val search=customerSearch.trim()
                val customerMatches=customers.filter { c ->
                    search.isBlank() ||
                        NativeCustomerPhoneMatcher.containsName(c.string("name"), search) ||
                        c.string("phone").contains(search,true) ||
                        c.string("lastProduct").contains(search,true) ||
                        (c.optJSONArray("phoneAliases")?.let { aliases ->
                            (0 until aliases.length()).any { index -> aliases.optString(index,"").contains(search,true) }
                        } ?: false)
                }.let { matches -> if(search.isBlank()) matches.take(8) else matches }
                Text(if(search.isBlank()) "Khách hàng đã lưu" else "Kết quả tìm khách ("+customerMatches.size+")", color=TextMuted, fontSize=11.sp)
                if(customerMatches.isEmpty()) {
                    Text("Không tìm thấy khách cũ. Có thể nhập khách hàng mới.",color=TextMuted,fontSize=11.sp)
                } else {
                    Row(Modifier.fillMaxWidth().horizontalScroll(androidx.compose.foundation.rememberScrollState()), horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                        customerMatches.forEach { c ->
                            AssistChip(onClick={
                                customerName=c.string("name");phone=c.string("phone");address=c.string("address")
                                customerSearch=""
                            },label={Text(c.string("name"),maxLines=1)})
                        }
                    }
                }
            }
            Row(verticalAlignment=Alignment.CenterVertically) {
                Icon(Icons.Rounded.Inventory2,null,tint=GlassCyan)
                Text("Chọn nhanh từ Kho (${inventory.size})",color=TextPrimary,fontSize=13.sp,fontWeight=FontWeight.Bold,modifier=Modifier.padding(start=7.dp))
            }
            val quick = inventory
            quick.forEach { item ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(if(inventoryId==item.string("id")) Color(0x337B65E8) else Color.White.copy(alpha=.55f)).clickable {
                    inventoryId=item.string("id"); productName=item.string("name"); price=item.number("price").toLong().toString(); productImage=item.optJSONArray("imageUrls")?.optString(0)?.takeIf { it.isNotBlank() } ?: item.string("imageUrl")
                }.padding(10.dp),verticalAlignment=Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(item.string("name"),color=TextPrimary,fontSize=12.sp,fontWeight=FontWeight.SemiBold)
                        Text("Tồn: ${stockText(item.optDouble("stock",0.0))} · ${moneyText(item.number("price"))}",color=TextMuted,fontSize=10.sp)
                    }
                    RadioButton(selected=inventoryId==item.string("id"),onClick={
                        inventoryId=item.string("id");productName=item.string("name");price=item.number("price").toLong().toString();productImage=item.optJSONArray("imageUrls")?.optString(0)?.takeIf { it.isNotBlank() } ?: item.string("imageUrl")
                    })
                }
            }
            OutlinedTextField(productName,{productName=it},label={Text("Sản phẩm / Máy")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            Row(verticalAlignment=Alignment.CenterVertically, horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { orderImagePicker.launch(arrayOf("image/*")) }, enabled=!productImageProcessing, modifier = Modifier.weight(1f)) {
                    Text(if (productImageProcessing) "Đang xử lý ảnh..." else if (productImage.isBlank()) "Thêm ảnh máy" else "Đổi ảnh máy")
                }
                if (productImage.isNotBlank()) TextButton(onClick = { productImage = "" }) { Text("Bỏ ảnh") }
            }
            if (productImage.isNotBlank()) Text("Ảnh máy sẽ được gắn vào phiếu bán hàng.", color=TextMuted, fontSize=10.sp)
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(price,{price=it},label={Text("Giá bán")},modifier=Modifier.weight(1f),singleLine=true)
                OutlinedTextField(quantity,{quantity=it.filter(Char::isDigit)},label={Text("Số lượng")},modifier=Modifier.weight(1f),singleLine=true)
            }
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(deposit,{deposit=it},label={Text("Tiền cọc")},modifier=Modifier.weight(1f),singleLine=true)
                OutlinedTextField(shipping,{shipping=it},label={Text("Phí ship")},modifier=Modifier.weight(1f),singleLine=true)
            }
            val total=moneyValue(price)*((quantity.toIntOrNull()?:1).coerceAtLeast(1))
            val dep=moneyValue(deposit)
            val ship=moneyValue(shipping)
            Text("Hình thức nhận tiền cọc",color=TextMuted,fontSize=11.sp)
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                FilterChip(selected=depositMethod=="",onClick={depositMethod=""},label={Text("Chưa chọn")})
                FilterChip(selected=depositMethod=="cash",onClick={depositMethod="cash"},label={Text("Tiền mặt")})
                FilterChip(selected=depositMethod=="transfer",onClick={depositMethod="transfer"},label={Text("Chuyển khoản")})
            }
            OutlinedTextField(deliveryDate,{deliveryDate=it},label={Text("Ngày giao (YYYY-MM-DD)")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            Text("Bên trả phí ship",color=TextMuted,fontSize=11.sp)
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) { FilterChip(selected=shippingPaidBy=="customer",onClick={shippingPaidBy="customer"},label={Text("Khách trả")}); FilterChip(selected=shippingPaidBy=="owner",onClick={shippingPaidBy="owner"},label={Text("Vĩ Lương trả")}) }
            OutlinedTextField(warranty,{warranty=it},label={Text("Thời gian bảo hành")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            OutlinedTextField(notes,{notes=it},label={Text("Ghi chú")},modifier=Modifier.fillMaxWidth(),minLines=2)

            if (ship > 0) {
                Text("Hình thức thanh toán phí ship",color=TextMuted,fontSize=11.sp)
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected=shippingPaymentMethod=="",onClick={shippingPaymentMethod=""},label={Text("Chưa chọn")})
                    FilterChip(selected=shippingPaymentMethod=="cash",onClick={shippingPaymentMethod="cash"},label={Text("Tiền mặt")})
                    FilterChip(selected=shippingPaymentMethod=="transfer",onClick={shippingPaymentMethod="transfer"},label={Text("Chuyển khoản")})
                }
            }
            val expectedTotal = total + (if (shippingPaidBy == "customer") ship else 0.0)
            val collectedFromHistory = paymentTransactions.sumOf { it.optDouble("amount", 0.0).coerceAtLeast(0.0) }
            val remaining = (expectedTotal - dep - collectedFromHistory).coerceAtLeast(0.0)
            Text("Đã thu thêm: ${moneyText(collectedFromHistory)} · Còn nợ: ${moneyText(remaining)}",color=GlassCyan,fontWeight=FontWeight.Bold,fontSize=14.sp)
            Text("Lịch sử thu tiền", color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(transactionAmount, { transactionAmount = it; transactionError = "" }, label = { Text("Số tiền thu") }, modifier = Modifier.weight(1f), singleLine = true)
                FilterChip(selected = transactionMethod == "cash", onClick = { transactionMethod = "cash" }, label = { Text("Tiền mặt") })
                FilterChip(selected = transactionMethod == "transfer", onClick = { transactionMethod = "transfer" }, label = { Text("Chuyển khoản") })
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = {
                    val amount = moneyValue(transactionAmount)
                    val editingEntry = paymentTransactions.firstOrNull { it.optString("id") == editingTransactionId }
                    val replacedAmount = editingEntry?.optDouble("amount", 0.0)?.coerceAtLeast(0.0) ?: 0.0
                    val available = (expectedTotal - dep - (collectedFromHistory - replacedAmount)).coerceAtLeast(0.0)
                    if (amount <= 0.0) transactionError = "Nhập số tiền thu lớn hơn 0."
                    else if (amount > available) transactionError = "Số tiền thu vượt quá khoản còn nợ ${moneyText(available)}."
                    else {
                        val entry = JSONObject(editingEntry?.toString() ?: "{}")
                            .put("id", editingTransactionId.ifBlank { "pay-" + UUID.randomUUID().toString() })
                            .put("amount", amount)
                            .put("method", transactionMethod)
                            .put("date", editingEntry?.optString("date").orEmpty().ifBlank { java.time.Instant.now().toString() })
                        paymentTransactions = if (editingTransactionId.isBlank()) paymentTransactions + entry
                            else paymentTransactions.map { if (it.optString("id") == editingTransactionId) entry else it }
                        transactionAmount = ""; editingTransactionId = ""; transactionError = ""
                    }
                }) { Text(if (editingTransactionId.isBlank()) "Ghi nhận thu" else "Lưu lần thu") }
                if (editingTransactionId.isNotBlank()) TextButton(onClick = { editingTransactionId = ""; transactionAmount = ""; transactionError = "" }) { Text("Hủy sửa") }
            }
            if (transactionError.isNotBlank()) Text(transactionError, color = Color(0xFFB3261E), fontSize = 10.sp)
            if (paymentTransactions.isEmpty()) Text("Chưa có lần thu thêm.", color = TextMuted, fontSize = 10.sp)
            paymentTransactions.forEach { entry ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(moneyText(entry.optDouble("amount", 0.0)), color = TextPrimary, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                        Text((if (entry.optString("method") == "transfer") "Chuyển khoản" else "Tiền mặt") + " · " + entry.optString("date").take(16).replace("T", " "), color = TextMuted, fontSize = 9.sp)
                    }
                    TextButton(onClick = { editingTransactionId = entry.optString("id"); transactionAmount = entry.optDouble("amount", 0.0).toLong().toString(); transactionMethod = entry.optString("method", "cash") }) { Text("Sửa") }
                    TextButton(onClick = { paymentTransactions = paymentTransactions.filterNot { it.optString("id") == entry.optString("id") }; if (editingTransactionId == entry.optString("id")) { editingTransactionId = ""; transactionAmount = "" } }) { Text("Xóa", color = Color(0xFFB3261E)) }
                }
            }
            if (remaining > 0) {
                Text("Hình thức thu khoản còn lại",color=TextMuted,fontSize=11.sp)
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected=remainingMethod=="",onClick={remainingMethod=""},label={Text("Chưa chọn")})
                    FilterChip(selected=remainingMethod=="cash",onClick={remainingMethod="cash"},label={Text("Tiền mặt")})
                    FilterChip(selected=remainingMethod=="transfer",onClick={remainingMethod="transfer"},label={Text("Chuyển khoản")})
                    FilterChip(selected=remainingMethod=="cod",onClick={remainingMethod="cod"},label={Text("COD")})
                }
            }
            if ((depositMethod=="transfer" && dep > 0) || (remainingMethod=="transfer" && remaining > 0) || (shippingPaymentMethod=="transfer" && ship > 0)) {
                Row(verticalAlignment=Alignment.CenterVertically) {
                    Text("Thông tin tài khoản nhận chuyển khoản",color=TextMuted,fontSize=11.sp,modifier=Modifier.weight(1f))
                    if (savedBankAccount != null) {
                        TextButton(onClick={applySavedBankAccount()}) { Text("Dùng tài khoản đã lưu") }
                    }
                    TextButton(onClick={loadSavedBankAccount()}) { Text("Tải lại") }
                }
                OutlinedButton(
                    onClick={bankSearch="";bankPickerOpen=true},
                    modifier=Modifier.fillMaxWidth()
                ) {
                    Text(if(bankName.isBlank()) "Chọn ngân hàng / ví" else "$bankName · $bankCode")
                }
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(bankCode,{bankCode=it.uppercase(Locale.ROOT)},label={Text("Mã ngân hàng")},modifier=Modifier.weight(1f),singleLine=true)
                    OutlinedTextField(bankAccountNumber,{bankAccountNumber=it.filter(Char::isDigit)},label={Text("Số tài khoản")},modifier=Modifier.weight(1f),singleLine=true)
                }
                OutlinedTextField(bankAccountOwner,{bankAccountOwner=it},label={Text("Chủ tài khoản")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            }
            Button(onClick={
                if(customerName.isBlank()||phone.isBlank()||productName.isBlank()||total<=0) { error="Vui lòng nhập khách hàng, SĐT, máy và giá bán."; return@Button }
                if(!isValidNativeVietnamesePhone(phone)) { error="SĐT Việt Nam chưa hợp lệ. Hỗ trợ 0..., +84..., 84..., 0084...; có thể nhập khoảng trắng hoặc dấu gạch nối."; return@Button }
                val parsedDeliveryDate=runCatching { java.time.LocalDate.parse(deliveryDate) }.getOrNull()
                if(parsedDeliveryDate==null) { error="Ngày giao không hợp lệ. Dùng định dạng YYYY-MM-DD."; return@Button }
                if(parsedDeliveryDate.isBefore(java.time.LocalDate.now()) && editingId.isEmpty()) { error="Ngày giao đã qua. Hãy chọn ngày hôm nay hoặc ngày tương lai."; return@Button }
                val expectedTotal=total+(if(shippingPaidBy=="customer") ship else 0.0)
                if(dep>expectedTotal) { error="Tiền cọc không được lớn hơn tổng thanh toán."; return@Button }
                val existingStockOrder = orders.firstOrNull { it.string("id") == editingId }
                val returnedStock = if (existingStockOrder != null && inventoryId.isNotEmpty()) {
                    NativeInventoryNameMatcher.getReturnedQuantity(
                        inventoryId,
                        existingStockOrder.optString("inventoryId", "").trim(),
                        existingStockOrder.optString("productName", ""),
                        existingStockOrder.has("stockDeducted"),
                        existingStockOrder.optBoolean("stockDeducted", false),
                        existingStockOrder.optInt("quantity", 1),
                        inventory.map { it.optString("id", "") },
                        inventory.map { it.optString("name", "") }
                    )
                } else 0
                val availableStock = (inventory.firstOrNull { it.string("id") == inventoryId }?.optDouble("stock", 0.0) ?: 0.0) + returnedStock
                if (inventoryId.isNotEmpty() && availableStock < (quantity.toIntOrNull() ?: 1)) { error="Số lượng tồn kho không đủ."; return@Button }
                busy=true; error=""
                val id=editingId.ifEmpty{"ord-"+UUID.randomUUID().toString()}
                val old=orders.firstOrNull{it.string("id")==id} ?: editingSnapshot?.takeIf { it.string("id") == id }
                val order=JSONObject(old?.toString() ?: "{}")
                try {
                    order.put("id",id)
                    order.put("orderCode",old?.string("orderCode")?.takeIf{it.isNotBlank()} ?: "VL-"+SimpleDateFormat("yyMMdd-HHmmss",Locale.US).format(Date()))
                    order.put("customerName",customerName.trim());order.put("phone",phone.trim());order.put("address",address.trim())
                    val hasRealCustomerPhone = NativeCustomerPhoneMatcher.isRealVietnameseNumber(phone)
                    val existingCustomerId = order.optString("customerId", "").trim()
                    val existingLinkedCustomer = customers.firstOrNull {
                        it.string("id").trim() == existingCustomerId
                    }
                    val matchedCustomer = if (hasRealCustomerPhone) {
                        customers.filter { matchesNativeCustomerPhone(it, phone) }.singleOrNull()
                    } else if (
                        existingLinkedCustomer != null
                            && NativeCustomerPhoneMatcher.matchesName(existingLinkedCustomer.string("name"), customerName)
                    ) {
                        existingLinkedCustomer
                    } else {
                        val sameNameCustomers = customers.filter {
                            NativeCustomerPhoneMatcher.matchesName(it.string("name"), customerName)
                        }
                        sameNameCustomers.singleOrNull()
                    }
                    if (matchedCustomer != null) {
                        order.put("customerId", matchedCustomer.string("id"))
                    }
                    order.put("productName",productName.trim())
                    if (productImage.isNotBlank()) order.put("productImage",productImage) else order.remove("productImage")
                    order.put("inventoryId",inventoryId);order.put("quantity",(quantity.toIntOrNull()?:1).coerceAtLeast(1))
                    order.put("totalPrice",total);order.put("depositAmount",dep);order.put("shippingFee",ship)
                    order.put("shippingPaidBy",shippingPaidBy);order.put("remainingAmount",remaining);order.put("warranty",warranty)
                    order.put("paymentTransactions", JSONArray().apply { paymentTransactions.forEach { put(JSONObject(it.toString())) } })
                    order.put("deliveryDate",deliveryDate);order.put("notes",notes)
                    if (depositMethod.isBlank()) order.remove("depositMethod") else order.put("depositMethod",depositMethod)
                    if (remainingMethod.isBlank()) order.remove("remainingMethod") else order.put("remainingMethod",remainingMethod)
                    fun putPaymentDetail(key:String, method:String, amount:Double) {
                        if (method.isBlank()) { order.remove(key); return }
                        val previous=old?.optJSONObject(key)
                        val detail=if(amount<=0.0 && previous!=null) JSONObject(previous.toString()) else JSONObject()
                        detail.put("method",if(method=="cod") "cash" else method).put("amount",amount.coerceAtLeast(0.0))
                        if (method=="transfer") {
                            if (bankName.isNotBlank()) detail.put("bankName",bankName.trim())
                            if (bankCode.isNotBlank()) detail.put("bankCode",bankCode.trim().uppercase(Locale.ROOT))
                            if (bankLogo.isNotBlank()) detail.put("bankLogo",bankLogo)
                            if (bankAccountNumber.isNotBlank()) detail.put("accountNumber",bankAccountNumber.trim())
                            if (bankAccountOwner.isNotBlank()) detail.put("accountName",bankAccountOwner.trim())
                        } else {
                            detail.remove("bankName");detail.remove("bankCode");detail.remove("bankLogo");detail.remove("accountNumber");detail.remove("accountName")
                        }
                        order.put(key,detail)
                    }
                    putPaymentDetail("paymentDeposit",depositMethod,dep)
                    putPaymentDetail("paymentRemaining",remainingMethod,remaining)
                    if (ship<=0.0) {
                        order.remove("shippingPayment")
                        shippingPaymentMethod=""
                    } else {
                        putPaymentDetail("shippingPayment",shippingPaymentMethod,ship)
                    }
                    val transferUsed=order.optJSONObject("paymentDeposit")?.optString("method")=="transfer" ||
                        order.optJSONObject("paymentRemaining")?.optString("method")=="transfer" ||
                        order.optJSONObject("shippingPayment")?.optString("method")=="transfer"
                    if (transferUsed) {
                        if (bankName.isNotBlank()) order.put("bankName",bankName.trim())
                        if (bankCode.isNotBlank()) order.put("bankId",bankCode.trim().lowercase(Locale.ROOT))
                        if (bankAccountNumber.isNotBlank()) order.put("bankAccountNumber",bankAccountNumber.trim())
                        if (bankAccountOwner.isNotBlank()) order.put("bankAccountOwner",bankAccountOwner.trim())
                    } else {
                        order.remove("bankName");order.remove("bankId");order.remove("bankAccountNumber");order.remove("bankAccountOwner")
                    }
                    order.put("createdAt",old?.string("createdAt")?.takeIf{it.isNotBlank()} ?: java.time.Instant.now().toString())
                    order.put("status",if(remaining<=0) "paid" else if(dep>0) "partial" else "pending")
                    val isEdit=old!=null
                    val savedOrder=JSONObject(order.toString())
                    executor.execute {
                        try {
                            repo.saveOrder(uid,savedOrder)
                            main.post {
                                val transferUsedForSavedBank =
                                    savedOrder.optJSONObject("paymentDeposit")?.optString("method") == "transfer" ||
                                    savedOrder.optJSONObject("paymentRemaining")?.optString("method") == "transfer" ||
                                    savedOrder.optJSONObject("shippingPayment")?.optString("method") == "transfer"
                                if (
                                    transferUsedForSavedBank &&
                                    bankName.isNotBlank() &&
                                    bankCode.isNotBlank() &&
                                    bankAccountNumber.filter(Char::isDigit).isNotBlank()
                                ) {
                                    savedBankAccount = JSONObject()
                                        .put("bankId",bankCode.trim().lowercase(Locale.ROOT))
                                        .put("bankName",bankName.trim())
                                        .put("accountNumber",bankAccountNumber.filter(Char::isDigit))
                                        .put("accountOwner",bankAccountOwner.trim())
                                    dispatchNativeWebEvent(
                                        activity,
                                        "vl-native-shell-action",
                                        JSONObject()
                                            .put("action","orders:saveBankAccount")
                                            .put("payload",JSONObject()
                                                .put("bankId",bankCode.trim().lowercase(Locale.ROOT))
                                                .put("bankName",bankName.trim())
                                                .put("accountNumber",bankAccountNumber.filter(Char::isDigit))
                                                .put("accountOwner",bankAccountOwner.trim())
                                            )
                                    )
                                }
                                dispatchNativeWebEvent(
                                    activity,
                                    "vl-native-shell-action",
                                    JSONObject()
                                        .put("action","orders:syncCalendarReminders")
                                        .put("payload",JSONObject()
                                            .put("order",JSONObject(savedOrder.toString()))
                                            .put("isEdit",isEdit)
                                        )
                                )
                                busy=false
                                clearForm()
                                load()
                            }
                        } catch(e:Exception) {
                            main.post { busy=false;error=e.message ?: "Không lưu được đơn." }
                        }
                    }
                } catch(e:Exception) { busy=false;error=e.message ?: "Dữ liệu đơn không hợp lệ." }
            },enabled=!busy,modifier=Modifier.fillMaxWidth()) { Text(if(busy) "Đang lưu..." else if(editingId.isEmpty()) "Lưu đơn & Đọc lại đơn" else "Lưu thay đổi") }
            if(error.isNotBlank()) Text(error,color=Color(0xFFB3261E),fontSize=12.sp)
            }
        }
        item {
            GlassPanel {
                Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
                    Text("Đơn đã lưu (${orders.size})",color=TextPrimary,fontSize=15.sp,fontWeight=FontWeight.Bold)
                    OutlinedTextField(
                        value=orderSearch,
                        onValueChange={orderSearch=it},
                        modifier=Modifier.fillMaxWidth(),
                        label={Text("Tìm mã đơn, khách hàng, SĐT, máy")},
                        singleLine=true
                    )
                }
            }
        }
        itemsIndexed(filteredOrders, key = { index, order ->
            (order.string("id").takeIf { it.isNotBlank() } ?: "order") + "-" + index
        }) { _, order ->
            GlassPanel {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(13.dp)).background(Color.White.copy(alpha=.58f)).padding(10.dp),verticalArrangement=Arrangement.spacedBy(4.dp)) {
                    Text("${order.string("orderCode")} · ${order.string("customerName")}",color=TextPrimary,fontWeight=FontWeight.Bold,fontSize=12.sp)
                    Text("${order.string("productName")} · ${moneyText(order.number("totalPrice"))}",color=TextMuted,fontSize=11.sp)
                    Text("Đã cọc ${moneyText(order.number("depositAmount"))} · Còn ${moneyText(order.number("remainingAmount"))}",color=Color(0xFFB3261E),fontSize=11.sp)
                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                        TextButton(onClick={selectedOrderDetailId=order.string("id")}) { Text("Chi tiết") }
                        TextButton(onClick={beginEditOrder(order)}) { Text("Sửa") }
                        TextButton(onClick={
                            val orderId=order.string("id")
                            executor.execute {
                                try {
                                    repo.deleteOrder(uid,orderId)
                                    main.post {
                                        dispatchNativeWebEvent(
                                            activity,
                                            "vl-native-shell-action",
                                            JSONObject()
                                                .put("action","orders:removeCalendarReminders")
                                                .put("payload",JSONObject().put("orderId",orderId))
                                        )
                                        load()
                                    }
                                } catch(e:Exception) {
                                    main.post { error=e.message ?: "Không xóa được đơn." }
                                }
                            }
                        }) { Text("Xóa",color=Color(0xFFB3261E)) }
                    }
                }
            }
        }
        if (filteredOrders.isEmpty()) {
            item {
                Text(
                    if (orders.isEmpty()) "Chưa có đơn hàng." else "Không tìm thấy đơn phù hợp.",
                    color=TextMuted,
                    modifier=Modifier.padding(18.dp)
                )
            }
        }
    }
    if (bankPickerOpen) {
        AlertDialog(
            onDismissRequest = { bankPickerOpen = false },
            title = { Text("Chọn ngân hàng") },
            text = {
                Column(
                    modifier = Modifier.heightIn(max = 480.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedTextField(
                        value = bankSearch,
                        onValueChange = { bankSearch = it },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text("Tìm tên, mã hoặc BIN ngân hàng") },
                        singleLine = true
                    )
                    LazyColumn(
                        modifier = Modifier.heightIn(max = 370.dp),
                        verticalArrangement = Arrangement.spacedBy(5.dp)
                    ) {
                        items(filteredNativeBanks, key = { it.id }) { bank ->
                            Row(
                                modifier = Modifier.fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(Color.White.copy(alpha = 0.55f))
                                    .clickable {
                                        bankName = bank.shortName
                                        bankCode = bank.code
                                        bankLogo = bank.logo
                                        bankPickerOpen = false
                                        bankSearch = ""
                                    }
                                    .padding(9.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(9.dp)
                            ) {
                                Box(
                                    modifier = Modifier.size(38.dp)
                                        .clip(RoundedCornerShape(11.dp))
                                        .background(runCatching {
                                            Color(android.graphics.Color.parseColor(bank.color))
                                        }.getOrDefault(Color(0xFF8B55E8))),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(bank.code.take(4), color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                }
                                Column(Modifier.weight(1f)) {
                                    Text(bank.shortName, color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                    Text(bank.fullName, color = TextMuted, fontSize = 10.sp, maxLines = 2)
                                }
                                Text(bank.bin, color = TextMuted, fontSize = 9.sp)
                            }
                        }
                        if (filteredNativeBanks.isEmpty()) {
                            item { Text("Không tìm thấy ngân hàng.", color = TextMuted, modifier = Modifier.padding(10.dp)) }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { bankPickerOpen = false }) { Text("Đóng") }
            }
        )
    }
    val selectedOrderDetail = orders.firstOrNull { it.string("id") == selectedOrderDetailId }
    if (selectedOrderDetail != null) {
        val detail = selectedOrderDetail
        val image = detail.string("productImage")
        val depositDetail = detail.optJSONObject("paymentDeposit")
        val remainingDetail = detail.optJSONObject("paymentRemaining")
        val shippingDetail = detail.optJSONObject("shippingPayment")
        fun paymentLabel(value: String): String = when(value.lowercase(Locale.ROOT)) {
            "cash" -> "Tiền mặt"
            "transfer" -> "Chuyển khoản"
            "cod" -> "Thu hộ COD"
            else -> value.ifBlank { "Chưa chọn" }
        }
        AlertDialog(
            onDismissRequest = { selectedOrderDetailId = "" },
            title = { Text("Chi tiết đơn hàng") },
            text = {
                Column(
                    modifier = Modifier.heightIn(max = 510.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    Text(detail.string("orderCode"), color = GlassCyan, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    Text(detail.string("customerName"), color = TextPrimary, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    Text("Điện thoại: " + detail.string("phone"), color = TextMuted, fontSize = 11.sp)
                    if (detail.string("address").isNotBlank()) Text("Địa chỉ: " + detail.string("address"), color = TextMuted, fontSize = 11.sp)
                    if (image.isNotBlank()) {
                        NativeInventoryImagePreview(
                            image,
                            modifier = Modifier.fillMaxWidth().height(150.dp),
                            description = detail.string("productName")
                        )
                    }
                    Text("Máy: " + detail.string("productName"), color = TextPrimary, fontWeight = FontWeight.SemiBold)
                    Text("Số lượng: " + detail.optInt("quantity", 1), color = TextMuted, fontSize = 11.sp)
                    if (detail.string("inventoryId").isNotBlank()) {
                        val linkedInventory = inventory.firstOrNull { it.string("id") == detail.string("inventoryId") }
                        Text(
                            "Liên kết kho: " + (linkedInventory?.string("name")?.ifBlank { detail.string("inventoryId") } ?: detail.string("inventoryId")),
                            color = TextMuted,
                            fontSize = 11.sp
                        )
                    }
                    Divider(color = Color.White.copy(alpha = 0.45f))
                    Text("Tổng tiền: " + moneyText(detail.number("totalPrice")), color = TextPrimary, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                    Text("Tiền cọc: " + moneyText(detail.number("depositAmount")), color = TextMuted, fontSize = 11.sp)
                    Text("Còn lại: " + moneyText(detail.number("remainingAmount")), color = Color(0xFFB3261E), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    val collectionHistory = detail.optJSONArray("paymentTransactions")
                    if (collectionHistory != null && collectionHistory.length() > 0) {
                        Text("Lịch sử thu tiền", color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        for (index in 0 until collectionHistory.length()) {
                            val payment = collectionHistory.optJSONObject(index) ?: continue
                            Text(moneyText(payment.optDouble("amount", 0.0)) + " · " + (if (payment.optString("method") == "transfer") "Chuyển khoản" else "Tiền mặt") + " · " + payment.optString("date").take(16).replace("T", " "), color = TextMuted, fontSize = 10.sp)
                        }
                    }
                    if (detail.number("shippingFee") > 0.0) {
                        Text("Phí vận chuyển: " + moneyText(detail.number("shippingFee")), color = TextMuted, fontSize = 11.sp)
                        Text("Người trả phí: " + if (detail.optString("shippingPaidBy") == "shop") "Cửa hàng" else "Khách hàng", color = TextMuted, fontSize = 11.sp)
                    }
                    Text("Thanh toán tiền cọc: " + paymentLabel(depositDetail?.optString("method") ?: detail.string("depositMethod")), color = TextMuted, fontSize = 11.sp)
                    Text("Thanh toán còn lại: " + paymentLabel(detail.string("remainingMethod").ifBlank { remainingDetail?.optString("method").orEmpty() }), color = TextMuted, fontSize = 11.sp)
                    if (shippingDetail != null) Text("Thanh toán vận chuyển: " + paymentLabel(shippingDetail.optString("method")), color = TextMuted, fontSize = 11.sp)
                    val bankDetail = listOfNotNull(depositDetail, remainingDetail, shippingDetail).firstOrNull {
                        it.optString("bankName").isNotBlank() || it.optString("accountNumber").isNotBlank()
                    }
                    if (bankDetail != null) {
                        Text("Ngân hàng: " + bankDetail.optString("bankName"), color = TextMuted, fontSize = 11.sp)
                        Text("Số tài khoản: " + bankDetail.optString("accountNumber"), color = TextMuted, fontSize = 11.sp)
                        Text("Chủ tài khoản: " + bankDetail.optString("accountName"), color = TextMuted, fontSize = 11.sp)
                    }
                    if (detail.string("deliveryDate").isNotBlank()) Text("Ngày giao: " + detail.string("deliveryDate"), color = TextMuted, fontSize = 11.sp)
                    if (detail.string("warranty").isNotBlank()) Text("Bảo hành: " + detail.string("warranty"), color = TextMuted, fontSize = 11.sp)
                    if (detail.string("status").isNotBlank()) Text("Trạng thái: " + when(detail.string("status")) {
                        "paid" -> "Đã thanh toán"
                        "partial" -> "Đã đặt cọc"
                        "pending" -> "Chưa thanh toán"
                        else -> detail.string("status")
                    }, color = TextMuted, fontSize = 11.sp)
                    if (detail.string("notes").isNotBlank()) Text("Ghi chú: " + detail.string("notes"), color = TextMuted, fontSize = 11.sp)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    selectedOrderDetailId = ""
                    beginEditOrder(detail)
                }) { Text("Sửa đơn") }
            },
            dismissButton = {
                TextButton(onClick = { selectedOrderDetailId = "" }) { Text("Đóng") }
            }
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun NativeCustomersScreen(
    uid: String,
    onSellMore: (NativeCustomerPrefill) -> Unit,
    onEditOrder: (JSONObject) -> Unit
) {
    val context=LocalContext.current
    val activity=context as? Activity
    val repo=remember{NativeSalesRepository(NativeBusinessDatabase.getInstance(context))}
    val executor=remember{NativeSalesRepository.sharedExecutor()}
    val main=remember{Handler(Looper.getMainLooper())}
    var customers by remember{mutableStateOf(listOf<JSONObject>())}
    var orders by remember{mutableStateOf(listOf<JSONObject>())}
    var query by remember{mutableStateOf("")}
    var editing by remember{mutableStateOf<JSONObject?>(null)}
    var name by remember{mutableStateOf("")}
    var phone by remember{mutableStateOf("")}
    var address by remember{mutableStateOf("")}
    var selectedCustomerId by remember{mutableStateOf("")}
    var pendingDeleteCustomerId by remember{mutableStateOf("")}
    var heldCustomerId by remember{mutableStateOf("")}
    var customerColumns by remember{mutableStateOf(1)}
    var mapCustomer by remember{mutableStateOf<JSONObject?>(null)}
    var shopAddress by remember{mutableStateOf("")}
    var shopLatitude by remember{mutableStateOf<Double?>(null)}
    var shopLongitude by remember{mutableStateOf<Double?>(null)}
    var error by remember{mutableStateOf("")}
    var printStatus by remember{mutableStateOf("")}
    var googleContactsBusy by remember{mutableStateOf(false)}
    var googleContactsStatus by remember{mutableStateOf("")}
    var activeGoogleContactsRequestId by remember{mutableStateOf("")}
    var googleCalendarBusy by remember{mutableStateOf(false)}
    var googleCalendarStatus by remember{mutableStateOf("")}
    var googleCalendarNeedsConfirmCount by remember{mutableStateOf(0)}
    var activeGoogleCalendarRequestId by remember{mutableStateOf("")}
    var googleCalendarProgressTick by remember{mutableStateOf(0)}
    var lastGoogleCalendarResultUpdatedAt by remember{mutableStateOf("")}
    val contactsPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        googleContactsStatus = if (grants.values.all { it }) {
            "Đã cấp quyền Danh bạ. Bấm lại Google Contacts để đồng bộ."
        } else {
            "Chưa được cấp đủ quyền đọc và ghi Danh bạ."
        }
    }
    val calendarPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        googleCalendarStatus = if (grants.values.all { it }) {
            "Đã cấp quyền Lịch. Bấm lại Google Lịch để đồng bộ."
        } else {
            "Chưa được cấp đủ quyền đọc và ghi Lịch."
        }
    }

    fun syncCustomerToGoogleContacts(customer: JSONObject) {
        if(googleContactsBusy || googleCalendarBusy) return
        if(customer.string("phone").isBlank()) {
            googleContactsStatus = "Khách hàng chưa có số điện thoại."
            return
        }
        if (android.os.Build.VERSION.SDK_INT >= 23 &&
            (context.checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED ||
             context.checkSelfPermission(Manifest.permission.WRITE_CONTACTS) != PackageManager.PERMISSION_GRANTED)
        ) {
            googleContactsStatus = "Đang yêu cầu quyền Danh bạ Android..."
            contactsPermissionLauncher.launch(arrayOf(Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS))
            return
        }
        if(activity == null || activity.isFinishing || activity.isDestroyed) {
            googleContactsStatus = "Màn hình Native không còn hoạt động."
            return
        }
        googleContactsBusy = true
        googleContactsStatus = "Đang kiểm tra và đồng bộ Google Contacts..."
        val requestId=java.util.UUID.randomUUID().toString()
        activeGoogleContactsRequestId=requestId
        val payload=JSONObject()
            .put("name",customer.string("name"))
            .put("phone",customer.string("phone"))
            .put("requestId",requestId)
        dispatchNativeWebEvent(
            activity,
            "vl-native-shell-action",
            JSONObject()
                .put("action","customers:syncGoogleContacts")
                .put("payload",payload)
        )
    }
    fun syncCustomerCalendar(customerOrders: List<JSONObject>, allowPatchExisting: Boolean = false) {
        if(googleCalendarBusy || googleContactsBusy) return
        if(customerOrders.isEmpty()) {
            googleCalendarStatus = "Khách hàng chưa có đơn để đồng bộ lịch."
            googleCalendarNeedsConfirmCount = 0
            return
        }
        if (android.os.Build.VERSION.SDK_INT >= 23 &&
            (context.checkSelfPermission(Manifest.permission.READ_CALENDAR) != PackageManager.PERMISSION_GRANTED ||
             context.checkSelfPermission(Manifest.permission.WRITE_CALENDAR) != PackageManager.PERMISSION_GRANTED)
        ) {
            googleCalendarStatus = "Đang yêu cầu quyền Lịch Android..."
            calendarPermissionLauncher.launch(arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR))
            return
        }
        if(activity==null || activity.isFinishing || activity.isDestroyed) {
            googleCalendarStatus = "Màn hình Native không còn hoạt động."
            return
        }
        googleCalendarBusy = true
        googleCalendarStatus = if(allowPatchExisting) "Đang cập nhật các sự kiện đã xác nhận..."
            else "Đang đồng bộ lịch giao máy và bảo hành..."
        val orderArray=org.json.JSONArray()
        customerOrders.forEach { orderArray.put(JSONObject(it.toString())) }
        val requestId=java.util.UUID.randomUUID().toString()
        activeGoogleCalendarRequestId=requestId
        googleCalendarProgressTick=0
        lastGoogleCalendarResultUpdatedAt=""
        val payload=JSONObject()
            .put("orders",orderArray)
            .put("allowPatchExisting",allowPatchExisting)
            .put("requestId",requestId)
        dispatchNativeWebEvent(
            activity,
            "vl-native-shell-action",
            JSONObject().put("action","customers:syncGoogleCalendar").put("payload",payload)
        )
    }

    fun load() {
        executor.execute {
            try {
                val customerData=repo.customers(uid)
                val orderData=repo.orders(uid)
                main.post { customers=customerData;orders=orderData }
            } catch(e:Exception) {
                main.post { error=e.message ?: "Không đọc được khách hàng." }
            }
        }
    }
    LaunchedEffect(uid){load()}
    LaunchedEffect(activity) {
        readNativeWebStorage(activity,"vl_settings") { raw ->
            if(raw.isNotBlank()) {
                val saved=runCatching { JSONObject(raw) }.getOrNull()
                if(saved!=null) {
                    shopAddress=saved.optString("shopAddress","")
                    shopLatitude=saved.optDouble("shopLat",Double.NaN).takeIf { it.isFinite() }
                    shopLongitude=saved.optDouble("shopLon",Double.NaN).takeIf { it.isFinite() }
                }
            }
        }
        while(true) {
            readNativeWebStorage(activity,"vl_native_settings_action_result") { raw ->
                if(raw.isNotBlank()) {
                    val result=runCatching { JSONObject(raw) }.getOrNull()
                    if(result!=null) {
                        val action=result.optString("action")
                        val payload=result.optJSONObject("payload")
                        val requestId=payload?.optString("requestId","").orEmpty()
                        val updatedAt=result.optString("updatedAt","")
                        if(action=="customers:syncGoogleContacts" &&
                            requestId.isNotBlank() &&
                            requestId==activeGoogleContactsRequestId
                        ) {
                            googleContactsStatus=payload?.optString("message","")
                                ?: "Đã nhận phản hồi Google Contacts."
                            googleContactsBusy=false
                            activeGoogleContactsRequestId=""
                        } else if(action=="customers:syncGoogleCalendar" &&
                            requestId.isNotBlank() &&
                            requestId==activeGoogleCalendarRequestId &&
                            (updatedAt.isBlank() || updatedAt!=lastGoogleCalendarResultUpdatedAt)
                        ) {
                            if(updatedAt.isNotBlank()) lastGoogleCalendarResultUpdatedAt=updatedAt
                            googleCalendarStatus=payload?.optString("message","")
                                ?: "Đã nhận phản hồi Google Calendar."
                            payload?.takeIf { it.has("needsConfirmCount") }?.let {
                                googleCalendarNeedsConfirmCount=it.optInt("needsConfirmCount",0)
                            }
                            val complete=payload?.optBoolean("complete",true) ?: true
                            if(complete) {
                                googleCalendarBusy=false
                                activeGoogleCalendarRequestId=""
                            } else {
                                googleCalendarProgressTick+=1
                            }
                        }
                    }
                }
            }
            delay(650L)
        }
    }
    LaunchedEffect(activeGoogleContactsRequestId) {
        val requestId=activeGoogleContactsRequestId
        if(requestId.isNotBlank()) {
            delay(300_000L)
            if(googleContactsBusy && activeGoogleContactsRequestId==requestId) {
                googleContactsBusy=false
                activeGoogleContactsRequestId=""
                googleContactsStatus="Hết thời gian chờ phản hồi Google Contacts. Kiểm tra kết nối rồi thử lại."
            }
        }
    }
    LaunchedEffect(activeGoogleCalendarRequestId,googleCalendarProgressTick) {
        val requestId=activeGoogleCalendarRequestId
        if(requestId.isNotBlank()) {
            delay(150_000L)
            if(googleCalendarBusy && activeGoogleCalendarRequestId==requestId) {
                googleCalendarBusy=false
                activeGoogleCalendarRequestId=""
                googleCalendarStatus="Hết thời gian chờ phản hồi Google Calendar. Kiểm tra kết nối rồi thử lại."
                googleCalendarNeedsConfirmCount=0
            }
        }
    }

    fun belongsToCustomer(order:JSONObject, customer:JSONObject):Boolean {
        val orderId=order.string("customerId").trim()
        val customerId=customer.string("id").trim()
        if(orderId.isNotEmpty() && customerId.isNotEmpty()) return orderId==customerId
        val orderPhone=order.string("phone").trim()
        val hasRealPhone = NativeCustomerPhoneMatcher.isRealVietnameseNumber(orderPhone)
        if(hasRealPhone) {
            val phoneMatches = customers.filter { candidate ->
                val candidatePhones = mutableListOf(candidate.string("phone"))
                candidate.optJSONArray("phoneAliases")?.let { aliases ->
                    for(index in 0 until aliases.length()) candidatePhones.add(aliases.optString(index, ""))
                }
                candidatePhones.any { known -> NativeCustomerPhoneMatcher.matches(known, orderPhone) }
            }
            return phoneMatches.size == 1 && phoneMatches.first().string("id").trim() == customerId
        }
        val orderName = order.string("customerName").trim()
        val customerName = customer.string("name").trim()
        if(orderName.isEmpty() || !NativeCustomerPhoneMatcher.matchesName(orderName, customerName)) return false
        return customers.count { NativeCustomerPhoneMatcher.matchesName(it.string("name"), orderName) } == 1
    }
    val filtered=customers.filter { customer ->
        NativeCustomerPhoneMatcher.containsName(customer.string("name"), query) ||
            customer.string("phone").contains(query,true) ||
            customer.string("lastProduct").contains(query,true) ||
            (customer.optJSONArray("phoneAliases")?.let { aliases ->
                (0 until aliases.length()).any { index -> aliases.optString(index,"").contains(query,true) }
            } ?: false)
    }
    val selectedCustomer=customers.firstOrNull { it.string("id")==selectedCustomerId }
    val selectedOrders=selectedCustomer?.let { customer ->
        orders.filter { order -> belongsToCustomer(order,customer) }.sortedByDescending { it.string("createdAt") }
    }.orEmpty()
    val selectedDebt=if(selectedOrders.isEmpty()) selectedCustomer?.number("totalDebt")?.coerceAtLeast(0.0) ?: 0.0
        else selectedOrders.sumOf { it.number("remainingAmount").coerceAtLeast(0.0) }
    val selectedSpent=if(selectedOrders.isEmpty()) selectedCustomer?.number("totalSpent") ?: 0.0
        else selectedOrders.sumOf { it.number("totalPrice").coerceAtLeast(0.0) }

    Column(Modifier.fillMaxSize().padding(16.dp),verticalArrangement=Arrangement.spacedBy(9.dp)) {
        GlassPanel {
            Text("Khách hàng tự động lưu (${customers.size})",color=TextPrimary,fontSize=15.sp,fontWeight=FontWeight.Bold)
            OutlinedTextField(query,{query=it},label={Text("Tìm tên, SĐT, máy...")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            Button(onClick={editing=JSONObject();name="";phone="";address="";error=""},modifier=Modifier.fillMaxWidth()) {
                Icon(Icons.Rounded.Add,null);Text("Thêm khách hàng")
            }
        }
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.End,verticalAlignment=Alignment.CenterVertically) {
            Text("Bố cục:",color=TextMuted,fontSize=11.sp)
            (1..3).forEach { columns ->
                val selected=customerColumns==columns
                TextButton(onClick={customerColumns=columns;heldCustomerId=""},contentPadding=PaddingValues(horizontal=9.dp,vertical=3.dp)) {
                    Text("$columns cột",color=if(selected) Color(0xFF8E9EF0) else TextMuted,fontSize=11.sp,fontWeight=if(selected) FontWeight.Bold else FontWeight.Medium,maxLines=1,softWrap=false)
                }
            }
        }
        LazyVerticalGrid(
            columns=GridCells.Fixed(customerColumns),
            verticalArrangement=Arrangement.spacedBy(9.dp),
            horizontalArrangement=Arrangement.spacedBy(9.dp),
            modifier=Modifier.weight(1f),
            contentPadding=PaddingValues(bottom=12.dp)
        ) {
            gridItems(filtered,key={customer -> customer.string("id").ifBlank { "customer-${filtered.indexOf(customer)}" }}) { customer ->
                val compact=customerColumns>1
                val valueText=if(compact) NativeMoneyFormatter.formatShortVnd(customer.number("totalSpent")) else moneyText(customer.number("totalSpent"))
                val debtText=if(compact) NativeMoneyFormatter.formatShortVnd(customer.number("totalDebt")) else moneyText(customer.number("totalDebt"))
                GlassPanel(
                    Modifier.combinedClickable(
                        onClick={
                            heldCustomerId=""
                            selectedCustomerId=customer.string("id")
                            printStatus=""
                            googleContactsStatus=""
                            googleCalendarStatus=""
                            googleCalendarNeedsConfirmCount=0
                        },
                        onLongClick={heldCustomerId=customer.string("id")}
                    )
                ) {
                    if(heldCustomerId==customer.string("id")) {
                        Row(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color(0x1A8B5CF6)).padding(horizontal=5.dp,vertical=3.dp),
                            verticalAlignment=Alignment.CenterVertically,
                            horizontalArrangement=Arrangement.spacedBy(4.dp)
                        ) {
                            Text("THAO TÁC",color=Color(0xFF8E9EF0),fontSize=9.sp,fontWeight=FontWeight.Bold,modifier=Modifier.weight(1f),maxLines=1)
                            TextButton(onClick={pendingDeleteCustomerId=customer.string("id");heldCustomerId=""},contentPadding=PaddingValues(horizontal=5.dp,vertical=1.dp)) {
                                Text("Xóa",color=Color(0xFFB3261E),fontSize=10.sp,maxLines=1)
                            }
                            TextButton(onClick={heldCustomerId=""},contentPadding=PaddingValues(horizontal=4.dp,vertical=1.dp)) {
                                Text("Đóng",fontSize=10.sp,maxLines=1)
                            }
                        }
                    }
                    Text(customer.string("name"),color=TextPrimary,fontSize=if(customerColumns==1) 15.sp else if(customerColumns==2) 12.sp else 10.sp,fontWeight=FontWeight.Bold,maxLines=if(customerColumns==3) 2 else 1,overflow=TextOverflow.Ellipsis)
                    Text(customer.string("phone"),color=TextMuted,fontSize=if(compact) 9.sp else 12.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                    Text("Tổng mua $valueText",color=TextPrimary,fontSize=if(compact) 10.sp else 12.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                    Text("Còn nợ $debtText",color=Color(0xFFB3261E),fontSize=if(compact) 10.sp else 13.sp,fontWeight=FontWeight.Bold,maxLines=1,overflow=TextOverflow.Ellipsis)
                    Text("${customer.optInt("orderCount",0)} đơn · ${customer.string("lastProduct")}",color=TextMuted,fontSize=if(compact) 9.sp else 11.sp,maxLines=2,overflow=TextOverflow.Ellipsis)
                    if(customer.string("address").isNotBlank()) Text(customer.string("address"),color=TextMuted,fontSize=9.sp,maxLines=if(compact) 2 else 3,overflow=TextOverflow.Ellipsis)
                    if(!compact) {
                        Row(horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                            Button(onClick={onSellMore(NativeCustomerPrefill(customer.string("name"),customer.string("phone"),customer.string("address")))}) { Text("Bán thêm") }
                            OutlinedButton(onClick={editing=customer;name=customer.string("name");phone=customer.string("phone");address=customer.string("address");error=""}) { Text("Sửa") }
                            TextButton(onClick={selectedCustomerId=customer.string("id");printStatus="";googleContactsStatus="";googleCalendarStatus="";googleCalendarNeedsConfirmCount=0}) { Text("Chi tiết") }
                        }
                        Row(horizontalArrangement=Arrangement.spacedBy(3.dp)) {
                            TextButton(onClick={openNativeCustomerDialer(context,customer.string("phone"))}) { Text("Gọi") }
                            TextButton(onClick={openNativeCustomerZalo(context,customer.string("phone"))}) { Text("Zalo") }
                            TextButton(onClick={mapCustomer=customer},enabled=customer.string("address").isNotBlank()) { Text("Bản đồ") }
                            TextButton(onClick={openNativeContactEditor(context,customer.string("name"),customer.string("phone"),customer.string("address"))}) { Text("Lưu danh bạ") }
                        }
                        TextButton(onClick={pendingDeleteCustomerId=customer.string("id")}) { Text("Xóa khách hàng",color=Color(0xFFB3261E),fontSize=11.sp) }
                    } else {
                        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(4.dp)) {
                            OutlinedButton(onClick={selectedCustomerId=customer.string("id");printStatus="";googleContactsStatus="";googleCalendarStatus="";googleCalendarNeedsConfirmCount=0},modifier=Modifier.weight(1f),contentPadding=PaddingValues(horizontal=3.dp,vertical=3.dp)) {
                                Text("Chi tiết",fontSize=9.sp,maxLines=1,softWrap=false)
                            }
                            OutlinedButton(onClick={onSellMore(NativeCustomerPrefill(customer.string("name"),customer.string("phone"),customer.string("address")))},modifier=Modifier.weight(1f),contentPadding=PaddingValues(horizontal=3.dp,vertical=3.dp)) {
                                Text("Bán thêm",fontSize=9.sp,maxLines=1,softWrap=false)
                            }
                        }
                    }
                }
            }
        }
        if(error.isNotBlank()) Text(error,color=Color(0xFFB3261E),fontSize=12.sp)
    }

    if(selectedCustomer!=null) AlertDialog(
        onDismissRequest={selectedCustomerId="";printStatus=""},
        title={Text("Hồ sơ khách hàng · ${selectedCustomer.string("name")}")},
        text={
            Column(
                Modifier.fillMaxWidth().heightIn(max=520.dp).verticalScroll(rememberScrollState()),
                verticalArrangement=Arrangement.spacedBy(9.dp)
            ) {
                GlassPanel {
                    Text(selectedCustomer.string("phone"),color=TextPrimary,fontSize=13.sp,fontWeight=FontWeight.Bold)
                    if(selectedCustomer.string("address").isNotBlank()) Text(selectedCustomer.string("address"),color=TextMuted,fontSize=11.sp)
                    Text("Tổng mua: ${moneyText(selectedSpent)}",color=TextPrimary,fontSize=13.sp,fontWeight=FontWeight.Bold)
                    Text("Công nợ: ${moneyText(selectedDebt)}",color=if(selectedDebt>0) Color(0xFFB3261E) else TextMuted,fontSize=13.sp,fontWeight=FontWeight.Bold)
                    Text("${selectedOrders.size} đơn liên kết · Máy gần nhất: ${selectedCustomer.string("lastProduct")}",color=TextMuted,fontSize=11.sp)
                }
                Text("THAO TÁC KHÁCH HÀNG",color=GlassCyan,fontSize=11.sp,fontWeight=FontWeight.Bold)
                Row(horizontalArrangement=Arrangement.spacedBy(5.dp)) {
                    OutlinedButton(onClick={openNativeCustomerDialer(context,selectedCustomer.string("phone"))},modifier=Modifier.weight(1f)) { Text("Gọi") }
                    OutlinedButton(onClick={openNativeCustomerZalo(context,selectedCustomer.string("phone"))},modifier=Modifier.weight(1f)) { Text("Zalo") }
                    OutlinedButton(onClick={mapCustomer=selectedCustomer},enabled=selectedCustomer.string("address").isNotBlank(),modifier=Modifier.weight(1f)) { Text("Bản đồ OSM") }
                }
                Row(horizontalArrangement=Arrangement.spacedBy(5.dp)) {
                    OutlinedButton(onClick={
                        openNativeContactEditor(context,selectedCustomer.string("name"),selectedCustomer.string("phone"),selectedCustomer.string("address"))
                    },modifier=Modifier.weight(1f)) { Text("Lưu vào máy") }
                    OutlinedButton(
                        onClick={syncCustomerToGoogleContacts(selectedCustomer)},
                        enabled=!googleContactsBusy && !googleCalendarBusy && selectedCustomer.string("phone").isNotBlank(),
                        modifier=Modifier.weight(1f)
                    ) { Text(if(googleContactsBusy) "Đang đồng bộ..." else "Google Contacts") }
                }
                Button(
                    onClick={syncCustomerCalendar(selectedOrders,false)},
                    enabled=!googleCalendarBusy && !googleContactsBusy && selectedOrders.isNotEmpty(),
                    modifier=Modifier.fillMaxWidth()
                ) { Text(if(googleCalendarBusy) "Đang đồng bộ..." else "Đồng bộ Google Lịch") }
                if(googleCalendarNeedsConfirmCount>0) {
                    OutlinedButton(
                        onClick={syncCustomerCalendar(selectedOrders,true)},
                        enabled=!googleCalendarBusy && !googleContactsBusy,
                        modifier=Modifier.fillMaxWidth()
                    ) { Text("Xác nhận cập nhật $googleCalendarNeedsConfirmCount sự kiện cũ") }
                }
                if(googleCalendarStatus.isNotBlank()) Text(googleCalendarStatus,color=GlassCyan,fontSize=11.sp)
                Button(onClick={
                    val printable=JSONObject(selectedCustomer.toString())
                        .put("totalSpent",selectedSpent)
                        .put("totalDebt",selectedDebt)
                        .put("orderCount",selectedOrders.size)
                    printStatus=if(printNativeCustomerProfile(context,printable,selectedOrders))
                        "Đã mở hàng đợi in hồ sơ khách hàng." else "Không mở được Android Print Manager."
                },modifier=Modifier.fillMaxWidth()) { Text("In hồ sơ") }
                if(googleContactsStatus.isNotBlank()) Text(googleContactsStatus,color=GlassCyan,fontSize=11.sp)
                Button(onClick={
                    selectedCustomerId=""
                    onSellMore(NativeCustomerPrefill(selectedCustomer.string("name"),selectedCustomer.string("phone"),selectedCustomer.string("address")))
                },modifier=Modifier.fillMaxWidth()) { Text("Bán thêm cho khách này") }
                if(printStatus.isNotBlank()) Text(printStatus,color=GlassCyan,fontSize=11.sp)
                Text("LỊCH SỬ ĐƠN HÀNG (${selectedOrders.size})",color=GlassCyan,fontSize=11.sp,fontWeight=FontWeight.Bold)
                if(selectedOrders.isEmpty()) {
                    Text("Chưa có đơn hàng liên kết với hồ sơ này.",color=TextMuted,fontSize=11.sp)
                } else {
                    selectedOrders.forEach { order ->
                        Column(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(13.dp))
                                .background(Color.White.copy(alpha=.56f)).padding(10.dp),
                            verticalArrangement=Arrangement.spacedBy(4.dp)
                        ) {
                            Text("${order.string("orderCode")} · ${order.string("productName")}",color=TextPrimary,fontSize=12.sp,fontWeight=FontWeight.Bold)
                            Text("Ngày giao: ${order.string("deliveryDate")} · Số lượng: ${order.optInt("quantity",1)}",color=TextMuted,fontSize=10.sp)
                            Text("Tổng: ${moneyText(order.number("totalPrice"))} · Đã cọc: ${moneyText(order.number("depositAmount"))}",color=TextPrimary,fontSize=11.sp)
                            val debt=order.number("remainingAmount").coerceAtLeast(0.0)
                            Text("Còn nợ: ${moneyText(debt)}",color=if(debt>0) Color(0xFFB3261E) else TextMuted,fontSize=11.sp,fontWeight=FontWeight.Bold)
                            Row(horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(onClick={
                                    val snapshot=JSONObject(order.toString())
                                    selectedCustomerId=""
                                    onEditOrder(snapshot)
                                }) { Text(if(debt>0) "Thu nợ / sửa" else "Sửa đơn") }
                                TextButton(onClick={
                                    selectedCustomerId=""
                                    onSellMore(NativeCustomerPrefill(selectedCustomer.string("name"),selectedCustomer.string("phone"),selectedCustomer.string("address")))
                                }) { Text("Bán thêm") }
                            }
                            val deliveryDate = nativeCustomerCalendarDate(order.string("deliveryDate").ifBlank { order.string("createdAt") })
                            if(deliveryDate!=null) {
                                TextButton(onClick={
                                    val title="Giao máy - ${order.string("customerName")} - ${order.string("productName")} (#${order.string("orderCode")})"
                                    val description=listOf(
                                        "Mã đơn: #${order.string("orderCode")}",
                                        "Khách hàng: ${order.string("customerName")} (${order.string("phone")})",
                                        order.string("address").takeIf { it.isNotBlank() }?.let { "Địa chỉ giao: $it" }.orEmpty(),
                                        "Máy: ${order.string("productName")}",
                                        "Tổng đơn: ${moneyText(order.number("totalPrice"))}",
                                        "Còn nợ: ${moneyText(order.number("remainingAmount"))}",
                                        order.string("warranty").takeIf { it.isNotBlank() }?.let { "Bảo hành: $it" }.orEmpty(),
                                        order.string("notes")
                                    ).filter { it.isNotBlank() }.joinToString("\\n")
                                    printStatus=if(openNativeCustomerCalendarEvent(context,title,description,order.string("address"),deliveryDate,8,30,30))
                                        "Đã mở Lịch để xác nhận sự kiện giao máy." else "Không mở được ứng dụng Lịch."
                                }) { Text("Thêm lịch giao máy") }
                            }
                            val warrantyDate=nativeCustomerWarrantyDate(order)
                            if(warrantyDate!=null) {
                                TextButton(onClick={
                                    val formatted=warrantyDate.format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy"))
                                    val title="Bảo hành - ${order.string("customerName")} - ${order.string("productName")} - $formatted"
                                    val description=listOf(
                                        "Mã đơn: #${order.string("orderCode")}",
                                        "Khách hàng: ${order.string("customerName")} (${order.string("phone")})",
                                        "Máy: ${order.string("productName")}",
                                        "Thông tin bảo hành: ${order.string("warranty")}",
                                        "Ngày giao máy: ${order.string("deliveryDate")}",
                                        order.string("notes")
                                    ).filter { it.isNotBlank() }.joinToString("\\n")
                                    printStatus=if(openNativeCustomerCalendarEvent(context,title,description,order.string("address"),warrantyDate,9,0,30))
                                        "Đã mở Lịch để xác nhận sự kiện bảo hành." else "Không mở được ứng dụng Lịch."
                                }) { Text("Thêm lịch bảo hành") }
                            }
                        }
                    }
                }
            }
        },
        confirmButton={TextButton(onClick={selectedCustomerId="";printStatus=""}){Text("Đóng")}}
    )

    if(editing!=null) AlertDialog(
        onDismissRequest={editing=null},
        title={Text(if(editing?.string("id").isNullOrBlank()) "Thêm khách hàng" else "Sửa khách hàng")},
        text={
            Column(verticalArrangement=Arrangement.spacedBy(7.dp)) {
                OutlinedTextField(name,{name=it},label={Text("Tên khách hàng")},singleLine=true)
                OutlinedTextField(phone,{phone=it},label={Text("Số điện thoại")},singleLine=true)
                OutlinedTextField(address,{address=it},label={Text("Địa chỉ")},minLines=2)
            }
        },
        confirmButton={TextButton(onClick={
            if(name.isBlank()||phone.isBlank()){error="Cần nhập tên và số điện thoại.";return@TextButton}
            if(!isValidNativeVietnamesePhone(phone)){error="SĐT Việt Nam chưa hợp lệ. Hỗ trợ 0..., +84..., 84..., 0084...; có thể nhập khoảng trắng hoặc dấu gạch nối.";return@TextButton}
            val row=JSONObject(editing?.toString() ?: "{}")
            try {
                if(row.optString("id").isBlank()) row.put("id","cus-"+UUID.randomUUID())
                row.put("name",name);row.put("phone",phone);row.put("address",address)
                executor.execute {
                    try {
                        repo.saveCustomer(uid,row)
                        val settings = try { NativeSettingsStore.getJson(context, "vl_settings") } catch (_: Throwable) { JSONObject() }
                        val autoSync = settings.optBoolean("autoSyncCustomersToContacts", false)
                        if (autoSync &&
                            ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED &&
                            ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_CONTACTS) == PackageManager.PERMISSION_GRANTED
                        ) {
                            val contactResult = NativeGoogleContactsCalendar.syncContact(
                                context,
                                JSONObject().put("name", row.optString("name")).put("phone", row.optString("phone")).put("address", row.optString("address"))
                            )
                            val status = JSONObject()
                                .put("enabled", true)
                                .put("message", contactResult.optString("message", "Đã xử lý tự đồng bộ Danh bạ."))
                                .put("updatedAt", java.time.Instant.now().toString())
                            NativeSettingsStore.put(context, "vl_native_settings_contact_sync_result", status.toString())
                        }
                        main.post { editing = null; load() }
                    } catch (e: Exception) {
                        main.post { error = e.message ?: "Không lưu được khách hàng." }
                    }
                }
            } catch(e:Exception){error=e.message ?: "Dữ liệu không hợp lệ."}
        }){Text("Lưu")}},
        dismissButton={TextButton(onClick={editing=null}){Text("Hủy")}}
    )

    if(mapCustomer!=null) {
        NativeCustomerMapDialog(
            customerName=mapCustomer!!.string("name"),
            destinationAddress=mapCustomer!!.string("address"),
            shopAddress=shopAddress,
            shopLatitude=shopLatitude,
            shopLongitude=shopLongitude,
            onDismiss={mapCustomer=null}
        )
    }

    if(pendingDeleteCustomerId.isNotBlank()) {
        val target=customers.firstOrNull { it.string("id")==pendingDeleteCustomerId }
        if(target!=null) AlertDialog(
            onDismissRequest={pendingDeleteCustomerId=""},
            title={Text("Xóa hồ sơ khách hàng?")},
            text={Text("Hồ sơ ${target.string("name")} sẽ bị xóa. Nếu khách còn đơn hàng liên kết, hệ thống sẽ giữ hồ sơ để bảo toàn lịch sử.")},
            confirmButton={TextButton(onClick={
                val id=pendingDeleteCustomerId
                executor.execute {
                    try { repo.deleteCustomer(uid,id);main.post{pendingDeleteCustomerId="";load()} }
                    catch(e:Exception){main.post{pendingDeleteCustomerId="";error=e.message ?: "Không thể xóa hồ sơ khách hàng."}}
                }
            }){Text("Xác nhận xóa",color=Color(0xFFB3261E))}},
            dismissButton={TextButton(onClick={pendingDeleteCustomerId=""}){Text("Hủy")}}
        )
    }
}

private data class NativeInventoryTemplate(
    val id: String,
    val source: String,
    val name: String,
    val price: Double,
    val condition: String,
    val imageUrls: List<String>,
    val videoUrl: String,
    val productionYear: String,
    val warranty: String
) 

private fun decodeNativeInventoryBitmap(context: Context, rawValue: String): android.graphics.Bitmap? {
    val value = rawValue.trim()
    if (value.isBlank()) return null
    return try {
        val encoded = if (value.startsWith("data:image/", ignoreCase = true)) {
            val comma = value.indexOf(',')
            if (comma < 0) return null
            Base64.decode(value.substring(comma + 1), Base64.DEFAULT)
        } else null

        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        if (encoded != null) {
            BitmapFactory.decodeByteArray(encoded, 0, encoded.size, bounds)
        } else {
            context.contentResolver.openInputStream(Uri.parse(value))?.use {
                BitmapFactory.decodeStream(it, null, bounds)
            }
        }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        var sampleSize = 1
        while (bounds.outWidth / sampleSize > 960 || bounds.outHeight / sampleSize > 960) {
            sampleSize *= 2
        }
        val options = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        if (encoded != null) {
            BitmapFactory.decodeByteArray(encoded, 0, encoded.size, options)
        } else {
            context.contentResolver.openInputStream(Uri.parse(value))?.use {
                BitmapFactory.decodeStream(it, null, options)
            }
        }
    } catch (_: Throwable) {
        null
    }
}

@Composable
private fun NativeInventoryImagePreview(
    imageUrl: String,
    modifier: Modifier = Modifier,
    description: String = "Ảnh máy trong kho"
) {
    val context = LocalContext.current
    val bitmap by produceState<android.graphics.Bitmap?>(initialValue = null, key1 = imageUrl) {
        value = withContext(Dispatchers.IO) {
            decodeNativeInventoryBitmap(context, imageUrl)
        }
    }
    val decodedBitmap = bitmap
    if (decodedBitmap != null) {
        Image(
            bitmap = decodedBitmap.asImageBitmap(),
            contentDescription = description,
            contentScale = ContentScale.Crop,
            modifier = modifier.clip(RoundedCornerShape(12.dp))
        )
    } else {
        Box(
            modifier = modifier
                .clip(RoundedCornerShape(12.dp))
                .background(Color.White.copy(alpha = 0.55f)),
            contentAlignment = Alignment.Center
        ) {
            Text("Ảnh chưa thể xem trong Native", color = TextMuted, fontSize = 10.sp)
        }
    }
}

@Composable
internal fun NativeInventoryScreen(uid: String, onQuickCreateOrder: (NativeInventoryPrefill) -> Unit) {
    val context=LocalContext.current;val repo=remember{NativeSalesRepository(NativeBusinessDatabase.getInstance(context))}
    val executor=remember{NativeSalesRepository.sharedExecutor()};val main=remember{Handler(Looper.getMainLooper())}
    var inventory by remember{mutableStateOf(listOf<JSONObject>())};var orders by remember{mutableStateOf(listOf<JSONObject>())}
    var category by remember{mutableStateOf("Tất cả")};var search by remember{mutableStateOf("")}
    var templateMenuExpanded by remember{mutableStateOf(false)};var selectedInventoryDetailId by remember{mutableStateOf("")}
    var editing by remember{mutableStateOf<JSONObject?>(null)};var name by remember{mutableStateOf("")};var price by remember{mutableStateOf("")};var stock by remember{mutableStateOf("")};var condition by remember{mutableStateOf("")}
    var productionYear by remember{mutableStateOf("")};var warranty by remember{mutableStateOf("")}
    var imageUrls by remember{mutableStateOf(emptyList<String>())};var videoUrl by remember{mutableStateOf("")};var error by remember{mutableStateOf("")}
    var imageProcessing by remember { mutableStateOf(false) }
    val imageScope = rememberCoroutineScope()
    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty() && !imageProcessing) {
            uris.forEach { uri ->
                try { context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Throwable) { }
            }
            imageProcessing = true
            imageScope.launch {
                try {
                    val converted = withContext(Dispatchers.IO) {
                        uris.mapNotNull { uri -> compressNativeInventoryImage(context, uri) }
                    }
                    if (converted.isNotEmpty()) {
                        imageUrls = (imageUrls + converted).distinct().take(8)
                    } else {
                        error = "Không đọc được ảnh máy đã chọn."
                    }
                } catch (exception: Exception) {
                    error = exception.message ?: "Không xử lý được ảnh máy."
                } finally {
                    imageProcessing = false
                }
            }
        }
    }
    val videoPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            try { context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Throwable) { }
            videoUrl = uri.toString()
        }
    }
    fun resetInventoryForm() {
        editing = JSONObject(); name = ""; price = ""; stock = "1"; condition = "Máy mới 100%, mô tơ liền trục"
        productionYear = ""; warranty = ""; imageUrls = emptyList(); videoUrl = ""
    }
    fun inventoryImages(item: JSONObject): List<String> {
        return item.optJSONArray("imageUrls")?.let { array ->
            (0 until array.length()).map { index -> array.optString(index) }.filter { it.isNotBlank() }
        }.orEmpty().ifEmpty {
            item.string("imageUrl").takeIf { it.isNotBlank() }?.let { listOf(it) }.orEmpty()
        }
    }
    fun beginEditInventory(item: JSONObject) {
        editing = JSONObject(item.toString())
        name = item.string("name")
        price = item.number("price").toLong().toString()
        stock = stockText(item.optDouble("stock", 0.0))
        condition = item.string("condition")
        productionYear = item.string("productionYear")
        warranty = item.string("warranty")
        imageUrls = inventoryImages(item)
        videoUrl = item.string("videoUrl")
    }
    fun load(){executor.execute{try{val data=repo.inventory(uid);val orderData=repo.orders(uid);main.post{inventory=data;orders=orderData}}catch(e:Exception){main.post{error=e.message?:"Không đọc được kho hàng."}}}}
    fun adjustInventoryStock(itemId: String, delta: Int) {
        executor.execute {
            try {
                val current = repo.inventory(uid).firstOrNull { it.string("id") == itemId }
                    ?: throw IllegalStateException("Không tìm thấy máy trong kho.")
                val currentStock = current.optDouble("stock", 0.0)
                if (!currentStock.isFinite() || currentStock < 0.0) {
                    throw IllegalStateException("Số lượng tồn kho hiện tại không hợp lệ.")
                }
                val nextStock = (currentStock + delta).coerceIn(0.0, 999999.0)
                current.put("stock", nextStock)
                repo.saveInventory(uid, current)
                val refreshed = repo.inventory(uid)
                main.post { inventory = refreshed; error = "" }
            } catch (exception: Exception) {
                main.post { error = exception.message ?: "Không cập nhật được tồn kho." }
            }
        }
    }
    LaunchedEffect(uid){load()}
    val learnedTemplates = remember(inventory, orders) {
        val templates = LinkedHashMap<String, NativeInventoryTemplate>()
        inventory.forEach { item ->
            val cleanName = item.string("name").trim()
            val key = NativeInventoryNameMatcher.normalize(cleanName)
            if (cleanName.isNotEmpty() && key.isNotEmpty() && !templates.containsKey(key)) {
                val images = item.optJSONArray("imageUrls")?.let { array ->
                    (0 until array.length()).map { index -> array.optString(index) }.filter { it.isNotBlank() }
                }.orEmpty().ifEmpty { item.string("imageUrl").takeIf { it.isNotBlank() }?.let { listOf(it) }.orEmpty() }
                templates[key] = NativeInventoryTemplate(
                    id = "inv:" + item.string("id"),
                    source = "Kho",
                    name = cleanName,
                    price = item.number("price"),
                    condition = item.string("condition"),
                    imageUrls = images,
                    videoUrl = item.string("videoUrl"),
                    productionYear = item.string("productionYear"),
                    warranty = item.string("warranty")
                )
            }
        }
        orders.forEach { order ->
            val cleanName = order.string("productName").trim()
            val key = NativeInventoryNameMatcher.normalize(cleanName)
            if (cleanName.isEmpty() || key.isEmpty()) return@forEach
            val orderImage = order.string("productImage")
            val orderWarranty = order.string("warranty")
            val existing = templates[key]
            if (existing == null) {
                templates[key] = NativeInventoryTemplate(
                    id = "ord:" + order.string("id"),
                    source = "Đơn hàng",
                    name = cleanName,
                    price = order.number("totalPrice"),
                    condition = if (orderWarranty.isNotBlank()) "Bảo hành $orderWarranty" else "Máy mới 100%, mô tơ liền trục",
                    imageUrls = orderImage.takeIf { it.isNotBlank() }?.let { listOf(it) }.orEmpty(),
                    videoUrl = "",
                    productionYear = "",
                    warranty = orderWarranty
                )
            } else if ((existing.imageUrls.isEmpty() && orderImage.isNotBlank()) || (existing.price <= 0.0 && order.number("totalPrice") > 0.0)) {
                templates[key] = existing.copy(
                    price = if (existing.price <= 0.0) order.number("totalPrice") else existing.price,
                    imageUrls = if (existing.imageUrls.isEmpty() && orderImage.isNotBlank()) listOf(orderImage) else existing.imageUrls
                )
            }
        }
        templates.values.toList()
    }
    fun applyInventoryTemplate(template: NativeInventoryTemplate) {
        name = template.name
        if (template.price > 0.0) price = template.price.toLong().toString()
        if (template.condition.isNotBlank()) condition = template.condition
        imageUrls = template.imageUrls.take(8)
        videoUrl = template.videoUrl
        productionYear = template.productionYear
        warranty = template.warranty
        templateMenuExpanded = false
    }
    fun categoryOf(item:JSONObject):String {
        val n=item.string("name").lowercase()
        return when {
            "gò" in n || "giày" in n -> "giày da"
            "chặt" in n -> "chặt"
            "logo" in n || "dập" in n || "ép" in n -> "dập"
            "ba lô" in n || "balo" in n || "túi" in n || "backpack" in n -> "ba lô"
            else -> "Khác"
        }
    }
    val ordered=inventory.sortedBy { when(it.string("id")){"inv-1"->0;"inv-2"->1;"inv-3"->2;"inv-4"->3;else->4} }
    val searchKey = NativeInventoryNameMatcher.normalize(search)
    val filtered=ordered.filter { item ->
        val categoryMatches = category == "Tất cả" || categoryOf(item) == category
        val searchMatches = searchKey.isBlank() || listOf(
            item.string("name"), item.string("condition"), item.string("productionYear"), item.string("warranty")
        ).any { NativeInventoryNameMatcher.normalize(it).contains(searchKey) }
        categoryMatches && searchMatches
    }
    val totalMachines=inventory.sumOf{it.optDouble("stock",0.0).coerceAtLeast(0.0)}
    Column(Modifier.fillMaxSize().padding(horizontal=16.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
        GlassPanel {
            Row(verticalAlignment=Alignment.CenterVertically) {
                Text("Kho máy",color=TextPrimary,fontSize=15.sp,fontWeight=FontWeight.Bold,modifier=Modifier.weight(1f))
                Button(onClick={resetInventoryForm()}){Text("+ Thêm máy")}
            }
            Row(Modifier.fillMaxWidth().horizontalScroll(androidx.compose.foundation.rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(5.dp)) {
                listOf("Tất cả","ba lô","giày da","chặt","dập","Khác").forEach { item -> FilterChip(selected=category==item,onClick={category=item},label={Text(item)}) }
            }
            Text("Đang có ${inventory.size} loại · ${stockText(totalMachines)} máy (hiển thị đầy đủ)",color=TextMuted,fontSize=11.sp)
            OutlinedButton(
                onClick={templateMenuExpanded=true},
                enabled=learnedTemplates.isNotEmpty(),
                modifier=Modifier.fillMaxWidth()
            ) { Text("Gợi ý từ Kho & Đơn đã tạo (${learnedTemplates.size})") }
            DropdownMenu(expanded=templateMenuExpanded,onDismissRequest={templateMenuExpanded=false}) {
                learnedTemplates.forEach { template ->
                    DropdownMenuItem(
                        text={Text("[${template.source}] ${template.name} · ${moneyText(template.price)}",maxLines=1)},
                        onClick={applyInventoryTemplate(template)}
                    )
                }
            }
        }
        OutlinedTextField(
            value=search,
            onValueChange={search=it},
            modifier=Modifier.fillMaxWidth(),
            label={Text("Tìm máy theo tên, tình trạng, năm sản xuất hoặc bảo hành")},
            singleLine=true
        )
        LazyColumn(verticalArrangement=Arrangement.spacedBy(9.dp),modifier=Modifier.weight(1f)) {
            itemsIndexed(filtered,key={index,item ->
                (item.string("id").takeIf { it.isNotBlank() } ?: "inventory") + "-" + index
            }) { _, item ->
                val previewImage = inventoryImages(item).firstOrNull().orEmpty()
                GlassPanel {
                    if (previewImage.isNotBlank()) {
                        NativeInventoryImagePreview(
                            previewImage,
                            modifier = Modifier.fillMaxWidth().height(132.dp),
                            description = item.string("name")
                        )
                    }
                    Text(item.string("name"),color=TextPrimary,fontSize=13.sp,fontWeight=FontWeight.Bold)
                    Text(moneyText(item.number("price")),color=GlassCyan,fontSize=15.sp,fontWeight=FontWeight.Bold)
                    Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                        Text("Tồn: ${stockText(item.optDouble("stock",0.0))} máy · ${categoryOf(item)}",color=TextMuted,fontSize=11.sp,modifier=Modifier.weight(1f))
                        OutlinedButton(
                            onClick={adjustInventoryStock(item.string("id"),-1)},
                            enabled=item.optDouble("stock",0.0)>0.0,
                            contentPadding=PaddingValues(horizontal=10.dp,vertical=4.dp)
                        ) { Text("−1") }
                        OutlinedButton(
                            onClick={adjustInventoryStock(item.string("id"),1)},
                            enabled=item.optDouble("stock",0.0)<999999.0,
                            contentPadding=PaddingValues(horizontal=10.dp,vertical=4.dp)
                        ) { Text("+1") }
                    }
                    Text(item.string("condition"),color=TextMuted,fontSize=11.sp)
                    if (item.string("productionYear").isNotBlank()) Text("Năm SX: " + item.string("productionYear"),color=TextMuted,fontSize=10.sp)
                    if (item.string("warranty").isNotBlank()) Text("Bảo hành: " + item.string("warranty"),color=TextMuted,fontSize=10.sp)
                    if (inventoryImages(item).isNotEmpty()) Text("${inventoryImages(item).size} ảnh máy",color=GlassCyan,fontSize=10.sp)
                    if (item.string("videoUrl").isNotBlank()) {
                        Row(verticalAlignment=Alignment.CenterVertically) {
                            Text("Có video giới thiệu",color=GlassCyan,fontSize=10.sp,modifier=Modifier.weight(1f))
                            TextButton(onClick={openNativeInventoryVideo(context,item.string("videoUrl"))}) { Text("Phát") }
                        }
                    }
                    Row(horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                        TextButton(onClick={selectedInventoryDetailId=item.string("id")}){Text("Chi tiết")}
                        Button(onClick={
                            onQuickCreateOrder(NativeInventoryPrefill(
                                inventoryId=item.string("id"),
                                name=item.string("name"),
                                price=item.number("price"),
                                imageUrls=inventoryImages(item),
                                warranty=item.string("warranty")
                            ))
                        },modifier=Modifier.weight(1f)){Text("Tạo đơn")}
                        OutlinedButton(onClick={beginEditInventory(item)}){Text("Sửa")}
                        TextButton(onClick={executor.execute{try{repo.deleteInventory(uid,item.string("id"));load()}catch(e:Exception){main.post{error=e.message?:"Không xóa được máy."}}}}){Text("Xóa",color=Color(0xFFB3261E))}
                    }
                }
            }
            if(filtered.isEmpty()) item { Text("Không tìm thấy máy nào phù hợp trong kho.",color=TextMuted,modifier=Modifier.padding(18.dp)) }
        }
        if(error.isNotBlank()) Text(error,color=Color(0xFFB3261E),fontSize=12.sp)
    }
    val selectedInventoryDetail = inventory.firstOrNull { it.string("id") == selectedInventoryDetailId }
    if (selectedInventoryDetail != null) {
        val detailImages = inventoryImages(selectedInventoryDetail)
        AlertDialog(
            onDismissRequest = { selectedInventoryDetailId = "" },
            title = { Text("Chi tiết máy trong kho") },
            text = {
                Column(
                    modifier = Modifier.heightIn(max = 430.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(selectedInventoryDetail.string("name"), color = TextPrimary, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    if (detailImages.isNotEmpty()) {
                        Row(
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            detailImages.take(8).forEachIndexed { index, image ->
                                NativeInventoryImagePreview(
                                    image,
                                    modifier = Modifier.size(width = 190.dp, height = 142.dp),
                                    description = selectedInventoryDetail.string("name") + " " + (index + 1)
                                )
                            }
                        }
                        Text("${detailImages.size} ảnh đã lưu", color = GlassCyan, fontSize = 10.sp)
                    }
                    Text(moneyText(selectedInventoryDetail.number("price")), color = Color(0xFF8B55E8), fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                        Text("Tồn: ${stockText(selectedInventoryDetail.optDouble("stock", 0.0))}", color = TextPrimary, modifier = Modifier.weight(1f))
                        OutlinedButton(
                            onClick = { adjustInventoryStock(selectedInventoryDetail.string("id"), -1) },
                            enabled = selectedInventoryDetail.optDouble("stock", 0.0) > 0.0
                        ) { Text("−") }
                        OutlinedButton(
                            onClick = { adjustInventoryStock(selectedInventoryDetail.string("id"), 1) },
                            enabled = selectedInventoryDetail.optDouble("stock", 0.0) < 999999.0
                        ) { Text("+") }
                    }
                    if (selectedInventoryDetail.string("condition").isNotBlank()) Text("Tình trạng: " + selectedInventoryDetail.string("condition"), color = TextMuted)
                    if (selectedInventoryDetail.string("productionYear").isNotBlank()) Text("Năm sản xuất: " + selectedInventoryDetail.string("productionYear"), color = TextMuted)
                    if (selectedInventoryDetail.string("warranty").isNotBlank()) Text("Bảo hành: " + selectedInventoryDetail.string("warranty"), color = TextMuted)
                    if (selectedInventoryDetail.string("videoUrl").isNotBlank()) {
                        OutlinedButton(
                            onClick = { openNativeInventoryVideo(context, selectedInventoryDetail.string("videoUrl")) },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Phát video giới thiệu") }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    selectedInventoryDetailId = ""
                    onQuickCreateOrder(NativeInventoryPrefill(
                        inventoryId = selectedInventoryDetail.string("id"),
                        name = selectedInventoryDetail.string("name"),
                        price = selectedInventoryDetail.number("price"),
                        imageUrls = detailImages,
                        warranty = selectedInventoryDetail.string("warranty")
                    ))
                }) { Text("Tạo đơn nhanh") }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton(onClick = {
                        selectedInventoryDetailId = ""
                        beginEditInventory(selectedInventoryDetail)
                    }) { Text("Sửa") }
                    TextButton(onClick = {
                        val itemId = selectedInventoryDetail.string("id")
                        selectedInventoryDetailId = ""
                        executor.execute {
                            try {
                                repo.deleteInventory(uid, itemId)
                                load()
                            } catch (exception: Exception) {
                                main.post { error = exception.message ?: "Không xóa được máy." }
                            }
                        }
                    }) { Text("Xóa", color = Color(0xFFB3261E)) }
                    TextButton(onClick = { selectedInventoryDetailId = "" }) { Text("Đóng") }
                }
            }
        )
    }
    if(editing!=null) AlertDialog(onDismissRequest={editing=null},title={Text(if(editing?.string("id").isNullOrBlank()) "Thêm máy vào kho" else "Sửa máy trong kho")},text={
        Column(verticalArrangement=Arrangement.spacedBy(7.dp)) {
            OutlinedTextField(name,{name=it},label={Text("Tên máy")},singleLine=true)
            OutlinedTextField(price,{price=it},label={Text("Giá bán")},singleLine=true)
            OutlinedTextField(stock,{stock=sanitizeStockInput(it)},label={Text("Số lượng")},singleLine=true)
            OutlinedTextField(condition,{condition=it},label={Text("Tình trạng / Ghi chú")},minLines=2)
            OutlinedTextField(productionYear,{productionYear=it.filter(Char::isDigit).take(4)},label={Text("Năm sản xuất")},singleLine=true)
            OutlinedTextField(warranty,{warranty=it},label={Text("Thời gian bảo hành")},singleLine=true)
            Row(verticalAlignment=Alignment.CenterVertically, horizontalArrangement=Arrangement.spacedBy(7.dp)) {
                OutlinedButton(onClick={imagePicker.launch(arrayOf("image/*"))}, enabled=!imageProcessing, modifier=Modifier.weight(1f)) {
                    Text(if(imageProcessing) "Đang xử lý ảnh..." else "Thêm ảnh (${imageUrls.size}/8)")
                }
                TextButton(onClick={imageUrls=emptyList()}, enabled=imageUrls.isNotEmpty()) { Text("Xóa ảnh") }
            }
            if (imageUrls.isNotEmpty()) {
                Text("${imageUrls.size} ảnh đã nén và lưu trong dữ liệu kho.",color=GlassCyan,fontSize=10.sp)
                Row(Modifier.fillMaxWidth().horizontalScroll(androidx.compose.foundation.rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(5.dp)) {
                    imageUrls.forEachIndexed { index, _ ->
                        AssistChip(
                            onClick={imageUrls=imageUrls.filterIndexed { imageIndex, _ -> imageIndex != index }},
                            label={Text("Ảnh ${index + 1} ×")}
                        )
                    }
                }
            }
            Row(verticalAlignment=Alignment.CenterVertically, horizontalArrangement=Arrangement.spacedBy(7.dp)) {
                OutlinedButton(onClick={videoPicker.launch(arrayOf("video/*"))}, modifier=Modifier.weight(1f)) {
                    Text(if(videoUrl.isBlank()) "Chọn video" else "Đổi video")
                }
                if(videoUrl.isNotBlank()) TextButton(onClick={videoUrl=""}) { Text("Bỏ") }
            }
            if(videoUrl.isNotBlank()) {
                Text("Video đã liên kết với mục kho.",color=GlassCyan,fontSize=10.sp)
                TextButton(onClick={openNativeInventoryVideo(context,videoUrl)}) { Text("Phát video") }
            }
        }
    },confirmButton={TextButton(onClick={
        if(name.isBlank()||moneyValue(price)<=0){error="Cần nhập tên máy và giá bán.";return@TextButton}
        val stockValue = parseStockInput(stock)
        if (stockValue == null) { error="Số lượng tồn kho phải từ 0 đến 999999."; return@TextButton }
        val row=JSONObject(editing?.toString()?:"{}")
        try { if(row.optString("id").isBlank()) {row.put("id","inv-"+UUID.randomUUID());row.put("createdAt",java.time.Instant.now().toString())}
            row.put("name",name);row.put("price",moneyValue(price));row.put("stock",stockValue);row.put("condition",condition)
            row.put("productionYear",productionYear.trim())
            row.put("warranty",warranty.trim())
            val savedImages = org.json.JSONArray()
            imageUrls.take(8).forEach { savedImages.put(it) }
            row.put("imageUrls", savedImages)
            if (imageUrls.isNotEmpty()) row.put("imageUrl", imageUrls.first()) else row.remove("imageUrl")
            if (videoUrl.isNotBlank()) row.put("videoUrl", videoUrl) else row.remove("videoUrl")
            executor.execute{try{repo.saveInventory(uid,row);main.post{editing=null;load()}}catch(e:Exception){main.post{error=e.message?:"Không lưu được máy."}}}
        }catch(e:Exception){error=e.message?:"Dữ liệu không hợp lệ."}
    }){Text("Lưu")}},dismissButton={TextButton(onClick={editing=null}){Text("Hủy")}})
}
