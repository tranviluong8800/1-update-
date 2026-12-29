package com.viluong.ai.business

import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import org.json.JSONObject

private data class NativeInvoiceTemplateOption(val id: String, val label: String)

private val nativeInvoiceTemplateOptions = listOf(
    NativeInvoiceTemplateOption("standard", "Mẫu 1 · Chuẩn Vĩ Lương"),
    NativeInvoiceTemplateOption("classic_table", "Mẫu 2 · Bảng đóng khung"),
    NativeInvoiceTemplateOption("thermal_k80", "Mẫu 3 · Bill nhiệt K80"),
    NativeInvoiceTemplateOption("warranty_handover", "Mẫu 4 · Bàn giao & bảo hành"),
    NativeInvoiceTemplateOption("minimal_vip", "Mẫu 5 · Tối giản VIP"),
    NativeInvoiceTemplateOption("thermal_k58", "Mẫu 6 · Bill nhiệt K58"),
    NativeInvoiceTemplateOption("thermal_k58_bold", "Mẫu 7 · K58 chữ đậm rõ"),
    NativeInvoiceTemplateOption("thermal_k58_photo", "Mẫu 8 · K58 có hình máy"),
    NativeInvoiceTemplateOption("thermal_k110_photo", "Mẫu 9 · K110 hình máy lớn"),
    NativeInvoiceTemplateOption("corporate_vat", "Mẫu 10 · Doanh nghiệp"),
    NativeInvoiceTemplateOption("a5_compact", "Mẫu 11 · Phiếu A5"),
    NativeInvoiceTemplateOption("shipping_cod_label", "Mẫu 9 · Tem giao COD"),
    NativeInvoiceTemplateOption("deposit_receipt", "Mẫu 10 · Biên nhận cọc"),
    NativeInvoiceTemplateOption("installment_ledger", "Mẫu 11 · Công nợ / trả góp"),
    NativeInvoiceTemplateOption("tech_service_ticket", "Mẫu 12 · Phiếu kỹ thuật"),
    NativeInvoiceTemplateOption("showroom_luxury", "Mẫu 13 · Showroom sang trọng"),
    NativeInvoiceTemplateOption("modern_gradient", "Mẫu 14 · Hiện đại Sapphire"),
    NativeInvoiceTemplateOption("factory_wholesale", "Mẫu 15 · Xuất xưởng giá sỉ"),
    NativeInvoiceTemplateOption("qr_banking_focus", "Mẫu 16 · Chuyển khoản"),
    NativeInvoiceTemplateOption("two_copy_carbon", "Mẫu 17 · Hóa đơn 2 liên"),
    NativeInvoiceTemplateOption("dark_monochrome", "Mẫu 18 · Đen trắng"),
    NativeInvoiceTemplateOption("gift_vip_care", "Mẫu 19 · Tri ân VIP"),
    NativeInvoiceTemplateOption("bilingual_en_vi", "Mẫu 23 · Song ngữ Việt - Anh")
)

private fun nativeInvoiceMoney(value: Double): String =
    java.text.NumberFormat.getNumberInstance(java.util.Locale("vi", "VN")).format(value) + " đ"

@Composable
internal fun NativeInvoiceScreen(uid: String, initialOrderId: String = "") {
    val context = LocalContext.current
    val activity = context as? MainActivity
    val repository = remember { NativeSalesRepository(NativeBusinessDatabase.getInstance(context)) }
    val executor = remember { NativeSalesRepository.sharedExecutor() }
    val main = remember { Handler(Looper.getMainLooper()) }

    var orders by remember { mutableStateOf(emptyList<JSONObject>()) }
    var selectedOrderId by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf("") }
    var search by remember { mutableStateOf("") }
    var templateId by remember { mutableStateOf("standard") }
    var paperSize by remember { mutableStateOf("80mm") }
    var copies by remember { mutableStateOf(1) }
    var showWarranty by remember { mutableStateOf(true) }
    var showMachinePrice by remember { mutableStateOf(true) }
    var showDeposit by remember { mutableStateOf(true) }
    var showRemaining by remember { mutableStateOf(true) }
    var showSalesHeader by remember { mutableStateOf(true) }
    var showBusinessLogo by remember { mutableStateOf(true) }
    var showFragileNotice by remember { mutableStateOf(true) }
    var includeSignature by remember { mutableStateOf(true) }
    var includeImage by remember { mutableStateOf(true) }
    var productImageOverride by remember { mutableStateOf("") }
    var includeBankLogo by remember { mutableStateOf(true) }
    var wifiPrinterName by remember { mutableStateOf("") }
    var wifiPrinterIp by remember { mutableStateOf("") }
    var wifiPrinterPort by remember { mutableStateOf("9100") }
    var wifiPrinters by remember { mutableStateOf(emptyList<JSONObject>()) }
    var wifiPrinterMenuOpen by remember { mutableStateOf(false) }
    var printStatus by remember { mutableStateOf("") }
    var templateMenuOpen by remember { mutableStateOf(false) }
    var lastResultToken by remember { mutableStateOf("") }
    val productImagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            executor.execute {
                try {
                    val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                        ?: throw IllegalStateException("Không đọc được ảnh đã chọn.")
                    val mimeType = context.contentResolver.getType(uri)?.takeIf { it.startsWith("image/") } ?: "image/jpeg"
                    val encoded = "data:$mimeType;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP)
                    main.post {
                        productImageOverride = encoded
                        includeImage = true
                        printStatus = "Đã chọn ảnh máy thay thế cho đơn này."
                    }
                } catch (failure: Exception) {
                    main.post { printStatus = failure.message ?: "Không đọc được ảnh đã chọn." }
                }
            }
        }
    }

    fun loadOrders() {
        loading = true
        error = ""
        executor.execute {
            try {
                val loaded = repository.orders(uid).sortedByDescending { it.optString("createdAt", "") }
                main.post {
                    orders = loaded
                    if (loaded.none { it.optString("id") == selectedOrderId }) {
                        selectedOrderId = loaded.firstOrNull()?.optString("id").orEmpty()
                    }
                    loading = false
                }
            } catch (failure: Exception) {
                main.post {
                    error = failure.message ?: "Không đọc được đơn hàng."
                    loading = false
                }
            }
        }
    }

    fun sendInvoiceAction(action: String, payload: JSONObject) {
        dispatchNativeWebEvent(
            activity,
            "vl-native-shell-action",
            JSONObject().put("action", action).put("payload", payload)
        )
    }

    LaunchedEffect(initialOrderId) {
        if (initialOrderId.isNotBlank()) selectedOrderId = initialOrderId
    }

    LaunchedEffect(uid) {
        loadOrders()
        readNativeWebStorage(activity, "vl_invoice_template_v1") { raw ->
            templateId = raw.ifBlank { "standard" }
            paperSize = when (templateId) {
                "thermal_k58", "thermal_k58_bold", "thermal_k58_photo" -> "58mm"
                "thermal_k80" -> "80mm"
                "thermal_k110_photo" -> "110mm"
                "a5_compact" -> "A5"
                else -> "A4"
            }
        }
        readNativeWebStorage(activity, "vl_invoice_fields_v1") { raw ->
            val saved = try { JSONObject(raw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
            showWarranty = saved.optBoolean("showWarranty", true)
            showMachinePrice = saved.optBoolean("showMachinePrice", true)
            showDeposit = saved.optBoolean("showDeposit", true)
            showRemaining = saved.optBoolean("showRemaining", true)
            showSalesHeader = saved.optBoolean("showSalesHeader", true)
            showBusinessLogo = saved.optBoolean("showBusinessLogo", true)
            showFragileNotice = saved.optBoolean("showFragileNotice", true)
        }
        readNativeWebStorage(activity, "vl_invoice_media_options_v1") { raw ->
            val saved = try { JSONObject(raw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
            includeImage = saved.optBoolean("includeImage", true)
            includeBankLogo = saved.optBoolean("includeBankLogo", true)
        }
        readNativeWebStorage(activity, "vl_settings") { raw ->
            val saved = try { JSONObject(raw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
            val array = saved.optJSONArray("wifiPrinters")
            wifiPrinters = if (array == null) emptyList() else
                (0 until array.length()).mapNotNull { index ->
                    array.optJSONObject(index)?.let { JSONObject(it.toString()) }
                }.take(6)
            val defaultPrinter = saved.optJSONObject("defaultWifiPrinter")
            if (defaultPrinter != null && defaultPrinter.optString("ip").isNotBlank()) {
                wifiPrinterName = defaultPrinter.optString("name", "")
                wifiPrinterIp = defaultPrinter.optString("ip", "")
                wifiPrinterPort = defaultPrinter.optInt("port", 9100).coerceIn(1, 65535).toString()
            } else {
                readNativeWebStorage(activity, "vl_saved_wifi_printer_v1") { legacyRaw ->
                    val legacy = try { JSONObject(legacyRaw.ifBlank { "{}" }) } catch (_: Throwable) { JSONObject() }
                    val fallback = if (legacy.optString("ip").isNotBlank()) legacy else wifiPrinters.firstOrNull()
                    if (fallback != null) {
                        wifiPrinterName = fallback.optString("name", "")
                        wifiPrinterIp = fallback.optString("ip", "")
                        wifiPrinterPort = fallback.optInt("port", 9100).coerceIn(1, 65535).toString()
                    }
                }
            }
        }
    }

    LaunchedEffect(activity) {
        while (true) {
            readNativeWebStorage(activity, "vl_native_settings_action_result") { raw ->
                if (raw.isNotBlank()) {
                    val result = try { JSONObject(raw) } catch (_: Throwable) { JSONObject() }
                    val token = result.optString("updatedAt", "")
                    if (token.isNotBlank() && token != lastResultToken) {
                        lastResultToken = token
                        val action = result.optString("action", "")
                        if (action.startsWith("invoice:")) {
                            printStatus = result.optJSONObject("payload")?.optString("message", "Đã nhận phản hồi máy in.")
                                ?: "Đã nhận phản hồi máy in."
                        }
                    }
                }
            }
            delay(800L)
        }
    }

    val filtered = orders.filter { order ->
        val term = search.trim()
        term.isBlank() ||
            order.optString("orderCode").contains(term, true) ||
            order.optString("customerName").contains(term, true) ||
            order.optString("phone").contains(term, true) ||
            order.optString("productName").contains(term, true)
    }
    val selected = orders.firstOrNull { it.optString("id") == selectedOrderId }

    fun printSelected(action: String) {
        val order = selected
        if (order == null) {
            printStatus = "Chọn một đơn hàng trước khi in."
            return
        }
        val fields = JSONObject()
            .put("showWarranty", showWarranty)
            .put("showMachinePrice", showMachinePrice)
            .put("showDeposit", showDeposit)
            .put("showRemaining", showRemaining)
            .put("showSalesHeader", showSalesHeader)
            .put("showBusinessLogo", showBusinessLogo)
            .put("showFragileNotice", showFragileNotice)
        val options = JSONObject()
            .put("templateId", templateId)
            .put("paperSize", paperSize)
            .put("customWidthMm", when (paperSize) { "58mm" -> 58; "110mm" -> 110; else -> 80 })
            .put("copies", copies)
            .put("includeImage", includeImage)
            .put("productImageOverride", productImageOverride)
            .put("includeSignature", includeSignature)
            .put("includeBankLogo", includeBankLogo)
            .put("fields", fields)
        val printer = JSONObject()
            .put("name", wifiPrinterName)
            .put("ip", wifiPrinterIp)
            .put("port", wifiPrinterPort.toIntOrNull()?.takeIf { it in 1..65535 } ?: 9100)
        sendInvoiceAction(
            action,
            JSONObject()
                .put("order", JSONObject(order.toString()))
                .put("options", options)
                .put("printer", printer)
        )
        printStatus = if (action == "invoice:preview") "Đang mở xem trước hóa đơn..." else "Đang gửi lệnh in..."
    }

    fun saveFields() {
        val fields = JSONObject()
            .put("showWarranty", showWarranty)
            .put("showMachinePrice", showMachinePrice)
            .put("showDeposit", showDeposit)
            .put("showRemaining", showRemaining)
            .put("showSalesHeader", showSalesHeader)
            .put("showBusinessLogo", showBusinessLogo)
            .put("showFragileNotice", showFragileNotice)
        sendInvoiceAction("invoice:savePrintFields", fields)
    }

    Column(
        Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().padding(horizontal = 15.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Hóa đơn & máy in", color = TextPrimary, fontSize = 23.sp, fontWeight = FontWeight.Bold)
                Text("Chọn đơn đã lưu để xem trước và in.", color = TextMuted, fontSize = 11.sp)
            }
            OutlinedButton(onClick = { loadOrders() }) { Text("Tải lại") }
        }
        OutlinedTextField(
            value = search,
            onValueChange = { search = it },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Tìm mã đơn, khách hàng, SĐT, máy...") },
            singleLine = true
        )
        if (loading) {
            GlassPanel { Text("Đang tải đơn hàng...", color = TextMuted, fontSize = 12.sp) }
        } else if (error.isNotBlank()) {
            GlassPanel {
                Text("Không tải được đơn hàng", color = Color(0xFFB3261E), fontWeight = FontWeight.Bold)
                Text(error, color = TextMuted, fontSize = 11.sp)
            }
        } else {
            LazyColumn(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(bottom = 18.dp)
            ) {
                item(key = "invoice-orders") {
                    GlassPanel {
                        Text("ĐƠN HÀNG (${filtered.size})", color = GlassCyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        if (filtered.isEmpty()) {
                            Text("Chưa có đơn phù hợp để in.", color = TextMuted, fontSize = 12.sp)
                        } else {
                            filtered.take(50).forEach { order ->
                                val active = order.optString("id") == selectedOrderId
                                Column(
                                    Modifier.fillMaxWidth()
                                        .background(if (active) Color(0x337B65E8) else Color.White.copy(alpha = .35f), RoundedCornerShape(12.dp))
                                        .clickable { selectedOrderId = order.optString("id") }
                                        .padding(10.dp)
                                ) {
                                    Text(
                                        order.optString("orderCode", "Chưa có mã") + " · " + order.optString("customerName", ""),
                                        color = TextPrimary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold
                                    )
                                    Text(
                                        order.optString("productName", "") + " · " + nativeInvoiceMoney(order.optDouble("totalPrice", 0.0)),
                                        color = TextMuted, fontSize = 10.sp
                                    )
                                }
                            }
                        }
                    }
                }
                if (selected != null) {
                    item(key = "invoice-options") {
                        GlassPanel {
                            Text("MẪU HÓA ĐƠN", color = TextPrimary, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                            OutlinedButton(onClick = { templateMenuOpen = true }, modifier = Modifier.fillMaxWidth()) {
                                Text(nativeInvoiceTemplateOptions.firstOrNull { it.id == templateId }?.label ?: "Chọn mẫu")
                            }
                            DropdownMenu(expanded = templateMenuOpen, onDismissRequest = { templateMenuOpen = false }) {
                                nativeInvoiceTemplateOptions.forEach { template ->
                                    DropdownMenuItem(text = { Text(template.label) }, onClick = {
                                        templateId = template.id
                                        paperSize = when (template.id) {
                                            "thermal_k58", "thermal_k58_bold", "thermal_k58_photo" -> "58mm"
                                            "thermal_k80" -> "80mm"
                                            "thermal_k110_photo" -> "110mm"
                                            "a5_compact" -> "A5"
                                            else -> paperSize
                                        }
                                        templateMenuOpen = false
                                        sendInvoiceAction("settings:saveInvoiceTemplate", JSONObject().put("templateId", template.id))
                                    })
                                }
                            }
                            Text("Khổ giấy", color = TextMuted, fontSize = 11.sp)
                            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                listOf("58mm", "80mm", "110mm", "A4", "A5", "A6", "A7").forEach { size ->
                                    FilterChip(selected = paperSize == size, onClick = {
                                        paperSize = size
                                        templateId = when (size) {
                                            "58mm" -> "thermal_k58_bold"
                                            "80mm" -> "thermal_k80"
                                            "110mm" -> "thermal_k110_photo"
                                            "A5" -> "a5_compact"
                                            else -> "standard"
                                        }
                                    }, label = { Text(size) })
                                }
                            }
                            Text("Số liên", color = TextMuted, fontSize = 11.sp)
                            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                listOf(1, 2).forEach { count ->
                                    FilterChip(selected = copies == count, onClick = { copies = count }, label = { Text("$count") })
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Hiện giá máy", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 11.sp)
                                Switch(showMachinePrice, onCheckedChange = { showMachinePrice = it; saveFields() })
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Hiện tiền cọc", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 11.sp)
                                Switch(showDeposit, onCheckedChange = { showDeposit = it; saveFields() })
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Hiện tiền còn lại", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 11.sp)
                                Switch(showRemaining, onCheckedChange = { showRemaining = it; saveFields() })
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Hiện bảo hành", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 11.sp)
                                Switch(showWarranty, onCheckedChange = { showWarranty = it; saveFields() })
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Đầu phiếu Vĩ Lương", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 11.sp)
                                Switch(showSalesHeader, onCheckedChange = { showSalesHeader = it; saveFields() })
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Logo Business", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 11.sp)
                                Switch(showBusinessLogo, onCheckedChange = { showBusinessLogo = it; saveFields() })
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Cảnh báo hàng dễ vỡ", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 11.sp)
                                Switch(showFragileNotice, onCheckedChange = { showFragileNotice = it; saveFields() })
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Chữ ký", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 11.sp)
                                Switch(includeSignature, onCheckedChange = { includeSignature = it })
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Ảnh máy", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 11.sp)
                                Switch(includeImage, onCheckedChange = {
                                    includeImage = it
                                    sendInvoiceAction("invoice:saveMediaOptions", JSONObject()
                                        .put("includeImage", includeImage)
                                        .put("includeBankLogo", includeBankLogo))
                                })
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                OutlinedButton(onClick = { productImagePicker.launch("image/*") }) {
                                    Text("Chọn ảnh máy khác")
                                }
                                if (productImageOverride.isNotBlank()) {
                                    OutlinedButton(onClick = { productImageOverride = "" }) {
                                        Text("Dùng ảnh trong đơn")
                                    }
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Logo ngân hàng", modifier = Modifier.weight(1f), color = TextPrimary, fontSize = 11.sp)
                                Switch(includeBankLogo, onCheckedChange = {
                                    includeBankLogo = it
                                    sendInvoiceAction("invoice:saveMediaOptions", JSONObject()
                                        .put("includeImage", includeImage)
                                        .put("includeBankLogo", includeBankLogo))
                                })
                            }
                            Text("Ảnh máy áp dụng với Android Print Manager và mẫu ESC/POS có ảnh (K58/K110), tùy khả năng máy in.", color = TextMuted, fontSize = 10.sp)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("XEM TRƯỚC", color = GlassCyan, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                OutlinedButton(onClick = { printSelected("invoice:preview") }) {
                                    Text("Xem trước phiếu đầy đủ")
                                }
                            }
                            Text("Mã đơn: ${selected.optString("orderCode")}", color = TextPrimary, fontSize = 12.sp)
                            Text("Khách: ${selected.optString("customerName")} · ${selected.optString("phone")}", color = TextMuted, fontSize = 11.sp)
                            Text("Máy: ${selected.optString("productName")}", color = TextMuted, fontSize = 11.sp)
                            if (showMachinePrice) Text("Tổng: ${nativeInvoiceMoney(selected.optDouble("totalPrice", 0.0))}", color = TextPrimary, fontSize = 12.sp)
                            if (showDeposit) Text("Đã cọc: ${nativeInvoiceMoney(selected.optDouble("depositAmount", 0.0))}", color = TextMuted, fontSize = 11.sp)
                            if (showRemaining) Text("Còn lại: ${nativeInvoiceMoney(selected.optDouble("remainingAmount", 0.0))}", color = Color(0xFFB3261E), fontSize = 12.sp)
                            if (showWarranty && selected.optString("warranty").isNotBlank()) Text("Bảo hành: ${selected.optString("warranty")}", color = TextMuted, fontSize = 11.sp)
                            if (selected.optString("notes").isNotBlank()) Text("Ghi chú: ${selected.optString("notes")}", color = TextMuted, fontSize = 11.sp)
                        }
                    }
                    item(key = "invoice-printer") {
                        GlassPanel {
                            Text("MÁY IN ĐÃ LƯU", color = GlassCyan, fontWeight = FontWeight.Bold, fontSize = 11.sp)
                            Text(
                                if (wifiPrinterIp.isNotBlank()) "$wifiPrinterName · $wifiPrinterIp:$wifiPrinterPort"
                                else "Chưa lưu máy in Wi-Fi. Có thể cài trong Cài đặt.",
                                color = TextMuted, fontSize = 11.sp
                            )
                            OutlinedTextField(
                                value = wifiPrinterName,
                                onValueChange = { wifiPrinterName = it },
                                modifier = Modifier.fillMaxWidth(),
                                singleLine = true,
                                label = { Text("Tên máy in Wi-Fi") }
                            )
                            OutlinedTextField(
                                value = wifiPrinterIp,
                                onValueChange = { wifiPrinterIp = it.trim() },
                                modifier = Modifier.fillMaxWidth(),
                                singleLine = true,
                                label = { Text("Địa chỉ IP máy in") },
                                placeholder = { Text("Ví dụ: 192.168.1.100") }
                            )
                            OutlinedTextField(
                                value = wifiPrinterPort,
                                onValueChange = { value ->
                                    wifiPrinterPort = value.filter(Char::isDigit).take(5)
                                },
                                modifier = Modifier.fillMaxWidth(),
                                singleLine = true,
                                label = { Text("Cổng TCP (mặc định 9100)") }
                            )
                            if (wifiPrinters.isNotEmpty()) {
                                Box {
                                    OutlinedButton(onClick = { wifiPrinterMenuOpen = true }, modifier = Modifier.fillMaxWidth()) {
                                        Text("Chọn trong " + wifiPrinters.size + " máy in đã lưu")
                                    }
                                    DropdownMenu(
                                        expanded = wifiPrinterMenuOpen,
                                        onDismissRequest = { wifiPrinterMenuOpen = false }
                                    ) {
                                        wifiPrinters.forEach { printer ->
                                            DropdownMenuItem(
                                                text = {
                                                    Text(
                                                        printer.optString("name", "Máy in") + " · " +
                                                            printer.optString("ip") + ":" + printer.optInt("port", 9100)
                                                    )
                                                },
                                                onClick = {
                                                    wifiPrinterName = printer.optString("name", "")
                                                    wifiPrinterIp = printer.optString("ip", "")
                                                    wifiPrinterPort = printer.optInt("port", 9100).coerceIn(1, 65535).toString()
                                                    wifiPrinterMenuOpen = false
                                                }
                                            )
                                        }
                                    }
                                }
                            }
                            OutlinedButton(
                                onClick = {
                                    sendInvoiceAction(
                                        "invoice:saveWifiPrinter",
                                        JSONObject().put("name", wifiPrinterName)
                                            .put("ip", wifiPrinterIp).put("port", wifiPrinterPort.toIntOrNull()?.takeIf { it in 1..65535 } ?: 9100)
                                    )
                                    printStatus = "Đang lưu máy in Wi-Fi mặc định..."
                                },
                                enabled = wifiPrinterIp.isNotBlank(),
                                modifier = Modifier.fillMaxWidth()
                            ) { Text("Lưu máy in đang chọn làm mặc định") }
                            OutlinedButton(
                                onClick = {
                                    sendInvoiceAction(
                                        "invoice:testWifi",
                                        JSONObject().put("ip", wifiPrinterIp).put("port", wifiPrinterPort.toIntOrNull()?.takeIf { it in 1..65535 } ?: 9100)
                                    )
                                    printStatus = "Đang kiểm tra kết nối TCP..."
                                },
                                enabled = wifiPrinterIp.isNotBlank(),
                                modifier = Modifier.fillMaxWidth()
                            ) { Text("Kiểm tra kết nối TCP") }
                            OutlinedButton(
                                onClick = {
                                    sendInvoiceAction(
                                        "invoice:testPrintWifi",
                                        JSONObject().put("name", wifiPrinterName)
                                            .put("ip", wifiPrinterIp).put("port", wifiPrinterPort.toIntOrNull()?.takeIf { it in 1..65535 } ?: 9100)
                                    )
                                    printStatus = "Đang gửi trang in thử..."
                                },
                                enabled = wifiPrinterIp.isNotBlank(),
                                modifier = Modifier.fillMaxWidth()
                            ) { Text("In thử máy in Wi-Fi") }
                            OutlinedButton(onClick = { printSelected("invoice:printBluetooth") }, modifier = Modifier.fillMaxWidth()) {
                                Text("In qua Bluetooth đã ghép nối")
                            }
                            Button(onClick = { printSelected("invoice:printWifi") }, enabled = wifiPrinterIp.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
                                Text("In máy nhiệt Wi-Fi")
                            }
                            OutlinedButton(onClick = { printSelected("invoice:printAndroid") }, modifier = Modifier.fillMaxWidth()) {
                                Text("In qua Android Print Manager")
                            }
                            OutlinedButton(onClick = { printSelected("invoice:exportPdf") }, modifier = Modifier.fillMaxWidth()) {
                                Text("Xuất hóa đơn PDF")
                            }
                            OutlinedButton(onClick = { printSelected("invoice:exportJpg") }, modifier = Modifier.fillMaxWidth()) {
                                Text("Lưu hóa đơn JPG")
                            }
                            if (printStatus.isNotBlank()) Text(printStatus, color = GlassCyan, fontSize = 11.sp)
                        }
                    }
                }
            }
        }
    }
}
