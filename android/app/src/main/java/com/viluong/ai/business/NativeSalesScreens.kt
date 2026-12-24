package com.viluong.ai.business

import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

internal data class NativeCustomerPrefill(val name: String, val phone: String, val address: String)

private fun moneyText(value: Double): String = NumberFormat.getNumberInstance(Locale("vi", "VN")).format(value) + " đ"
private fun moneyValue(value: String): Double = value.replace(".", "").replace(",", "").replace("[^0-9]".toRegex(), "").toDoubleOrNull() ?: 0.0
private fun isValidNativeVietnamesePhone(value: String): Boolean =
    Regex("^(0\\d{9}|\\+84\\d{9}|84\\d{9})$").matches(value.trim().replace("\\s+".toRegex(), ""))
private fun currentOrderDate(): String = java.time.LocalDate.now().toString()
private fun JSONObject.string(key: String): String = optString(key, "")
private fun JSONObject.number(key: String): Double = optDouble(key, 0.0)

@Composable
internal fun NativeCreateOrderScreen(uid: String, prefill: NativeCustomerPrefill?, onPrefillConsumed: () -> Unit) {
    val context = LocalContext.current
    val repo = remember { NativeSalesRepository(NativeBusinessDatabase.getInstance(context)) }
    val executor = remember { NativeSalesRepository.sharedExecutor() }
    val main = remember { Handler(Looper.getMainLooper()) }
    var orders by remember { mutableStateOf(listOf<JSONObject>()) }
    var inventory by remember { mutableStateOf(listOf<JSONObject>()) }
    var customers by remember { mutableStateOf(listOf<JSONObject>()) }
    var customerSearch by remember { mutableStateOf("") }
    var editingId by remember { mutableStateOf("") }
    var customerName by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var productName by remember { mutableStateOf("") }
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
    var bankAccountNumber by remember { mutableStateOf("") }
    var bankAccountOwner by remember { mutableStateOf("") }
    var warranty by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    fun load() {
        executor.execute {
            try {
                val o=repo.orders(uid); val i=repo.inventory(uid); val c=repo.customers(uid)
                main.post { orders=o; inventory=i; customers=c }
            } catch (e: Exception) { main.post { error=e.message ?: "Không đọc được dữ liệu Room." } }
        }
    }
    fun clearForm() {
        editingId=""; customerSearch=""; customerName=""; phone=""; address=""; productName=""; inventoryId=""
        price=""; deposit="0"; shipping="0"; quantity="1"; deliveryDate=currentOrderDate(); shippingPaidBy="customer"
        depositMethod=""; remainingMethod=""; shippingPaymentMethod=""; bankName=""; bankCode=""; bankAccountNumber=""; bankAccountOwner=""
        warranty=""; notes=""
    }
    LaunchedEffect(uid) { load() }
    LaunchedEffect(prefill) {
        if (prefill != null) {
            customerSearch=""
            customerName=prefill.name; phone=prefill.phone; address=prefill.address
            editingId=""; productName=""; inventoryId=""; price=""; deposit="0"; shipping="0"; quantity="1"; deliveryDate=currentOrderDate()
            depositMethod=""; remainingMethod=""; shippingPaymentMethod=""; bankName=""; bankCode=""; bankAccountNumber=""; bankAccountOwner=""
            onPrefillConsumed()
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
            if(customers.isNotEmpty()) {
                OutlinedTextField(customerSearch,{customerSearch=it},label={Text("Tìm khách cũ theo tên / SĐT")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                val search=customerSearch.trim()
                val customerMatches=customers.filter { c ->
                    search.isBlank() ||
                        c.string("name").contains(search,true) ||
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
                    inventoryId=item.string("id"); productName=item.string("name"); price=item.number("price").toLong().toString()
                }.padding(10.dp),verticalAlignment=Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(item.string("name"),color=TextPrimary,fontSize=12.sp,fontWeight=FontWeight.SemiBold)
                        Text("Tồn: ${item.optInt("stock",0)} · ${moneyText(item.number("price"))}",color=TextMuted,fontSize=10.sp)
                    }
                    RadioButton(selected=inventoryId==item.string("id"),onClick={
                        inventoryId=item.string("id");productName=item.string("name");price=item.number("price").toLong().toString()
                    })
                }
            }
            OutlinedTextField(productName,{productName=it},label={Text("Sản phẩm / Máy")},modifier=Modifier.fillMaxWidth(),singleLine=true)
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
            val remaining=(total+(if(shippingPaidBy=="customer") ship else 0.0)-dep).coerceAtLeast(0.0)
            Text("Thanh toán còn lại: ${moneyText(remaining)}",color=GlassCyan,fontWeight=FontWeight.Bold,fontSize=14.sp)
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
                Text("Thông tin tài khoản nhận chuyển khoản",color=TextMuted,fontSize=11.sp)
                OutlinedTextField(bankName,{bankName=it},label={Text("Ngân hàng")},modifier=Modifier.fillMaxWidth(),singleLine=true)
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(bankCode,{bankCode=it},label={Text("Mã ngân hàng")},modifier=Modifier.weight(1f),singleLine=true)
                    OutlinedTextField(bankAccountNumber,{bankAccountNumber=it.filter(Char::isDigit)},label={Text("Số tài khoản")},modifier=Modifier.weight(1f),singleLine=true)
                }
                OutlinedTextField(bankAccountOwner,{bankAccountOwner=it},label={Text("Chủ tài khoản")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            }
            Button(onClick={
                if(customerName.isBlank()||phone.isBlank()||productName.isBlank()||total<=0) { error="Vui lòng nhập khách hàng, SĐT, máy và giá bán."; return@Button }
                if(!isValidNativeVietnamesePhone(phone)) { error="SĐT phải hợp lệ dạng 0xxxxxxxxx hoặc +84xxxxxxxxx."; return@Button }
                val parsedDeliveryDate=runCatching { java.time.LocalDate.parse(deliveryDate) }.getOrNull()
                if(parsedDeliveryDate==null) { error="Ngày giao không hợp lệ. Dùng định dạng YYYY-MM-DD."; return@Button }
                if(parsedDeliveryDate.isBefore(java.time.LocalDate.now()) && editingId.isEmpty()) { error="Ngày giao đã qua. Hãy chọn ngày hôm nay hoặc ngày tương lai."; return@Button }
                val expectedTotal=total+(if(shippingPaidBy=="customer") ship else 0.0)
                if(dep>expectedTotal) { error="Tiền cọc không được lớn hơn tổng thanh toán."; return@Button }
                if(inventoryId.isNotEmpty() && (inventory.firstOrNull{it.string("id")==inventoryId}?.optInt("stock",0) ?: 0) + (orders.firstOrNull{it.string("id")==editingId && it.string("inventoryId")==inventoryId}?.optInt("quantity",1) ?: 0) < (quantity.toIntOrNull()?:1)) { error="Số lượng tồn kho không đủ."; return@Button }
                busy=true; error=""
                val id=editingId.ifEmpty{"ord-"+UUID.randomUUID().toString()}
                val old=orders.firstOrNull{it.string("id")==id}
                val order=JSONObject(old?.toString() ?: "{}")
                try {
                    order.put("id",id)
                    order.put("orderCode",old?.string("orderCode")?.takeIf{it.isNotBlank()} ?: "VL-"+SimpleDateFormat("yyMMdd-HHmmss",Locale.US).format(Date()))
                    order.put("customerName",customerName.trim());order.put("phone",phone.trim());order.put("address",address.trim())
                    order.put("productName",productName.trim());order.put("inventoryId",inventoryId);order.put("quantity",(quantity.toIntOrNull()?:1).coerceAtLeast(1))
                    order.put("totalPrice",total);order.put("depositAmount",dep);order.put("shippingFee",ship)
                    order.put("shippingPaidBy",shippingPaidBy);order.put("remainingAmount",remaining);order.put("warranty",warranty)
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
                            if (bankCode.isNotBlank()) detail.put("bankCode",bankCode.trim().lowercase(Locale.ROOT))
                            if (bankAccountNumber.isNotBlank()) detail.put("accountNumber",bankAccountNumber.trim())
                            if (bankAccountOwner.isNotBlank()) detail.put("accountName",bankAccountOwner.trim())
                        } else {
                            detail.remove("bankName");detail.remove("bankCode");detail.remove("accountNumber");detail.remove("accountName")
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
                    executor.execute { try { repo.saveOrder(uid,order); main.post { busy=false;clearForm();load() } } catch(e:Exception) { main.post { busy=false;error=e.message ?: "Không lưu được đơn." } } }
                } catch(e:Exception) { busy=false;error=e.message ?: "Dữ liệu đơn không hợp lệ." }
            },enabled=!busy,modifier=Modifier.fillMaxWidth()) { Text(if(busy) "Đang lưu..." else if(editingId.isEmpty()) "Lưu đơn & Đọc lại đơn" else "Lưu thay đổi") }
            if(error.isNotBlank()) Text(error,color=Color(0xFFB3261E),fontSize=12.sp)
            }
        }
        item {
            GlassPanel {
                Text("Đơn đã lưu (${orders.size})",color=TextPrimary,fontSize=15.sp,fontWeight=FontWeight.Bold)
            }
        }
        itemsIndexed(orders, key = { index, order ->
            (order.string("id").takeIf { it.isNotBlank() } ?: "order") + "-" + index
        }) { _, order ->
            GlassPanel {
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(13.dp)).background(Color.White.copy(alpha=.58f)).padding(10.dp),verticalArrangement=Arrangement.spacedBy(4.dp)) {
                    Text("${order.string("orderCode")} · ${order.string("customerName")}",color=TextPrimary,fontWeight=FontWeight.Bold,fontSize=12.sp)
                    Text("${order.string("productName")} · ${moneyText(order.number("totalPrice"))}",color=TextMuted,fontSize=11.sp)
                    Text("Đã cọc ${moneyText(order.number("depositAmount"))} · Còn ${moneyText(order.number("remainingAmount"))}",color=Color(0xFFB3261E),fontSize=11.sp)
                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                        TextButton(onClick={
                            editingId=order.string("id");customerName=order.string("customerName");phone=order.string("phone");address=order.string("address")
                            productName=order.string("productName");inventoryId=order.string("inventoryId");price=(order.number("totalPrice") / order.optInt("quantity",1).coerceAtLeast(1)).toLong().toString()
                            quantity=order.optInt("quantity",1).toString();deposit=order.number("depositAmount").toLong().toString()
                            shipping=order.number("shippingFee").toLong().toString();deliveryDate=order.string("deliveryDate");shippingPaidBy=order.optString("shippingPaidBy","customer")
                            val depositDetail=order.optJSONObject("paymentDeposit")
                            val remainingDetail=order.optJSONObject("paymentRemaining")
                            val shippingDetail=order.optJSONObject("shippingPayment")
                            depositMethod=depositDetail?.optString("method")?.takeIf{it.isNotBlank()} ?: order.optString("depositMethod","")
                            remainingMethod=order.optString("remainingMethod",remainingDetail?.optString("method") ?: "").ifBlank{remainingDetail?.optString("method") ?: ""}
                            shippingPaymentMethod=shippingDetail?.optString("method")?.takeIf{it.isNotBlank()} ?: ""
                            bankName=depositDetail?.optString("bankName")?.takeIf{it.isNotBlank()} ?: remainingDetail?.optString("bankName")?.takeIf{it.isNotBlank()} ?: shippingDetail?.optString("bankName")?.takeIf{it.isNotBlank()} ?: order.string("bankName")
                            bankCode=depositDetail?.optString("bankCode")?.takeIf{it.isNotBlank()} ?: remainingDetail?.optString("bankCode")?.takeIf{it.isNotBlank()} ?: shippingDetail?.optString("bankCode")?.takeIf{it.isNotBlank()} ?: order.string("bankId")
                            bankAccountNumber=depositDetail?.optString("accountNumber")?.takeIf{it.isNotBlank()} ?: remainingDetail?.optString("accountNumber")?.takeIf{it.isNotBlank()} ?: shippingDetail?.optString("accountNumber")?.takeIf{it.isNotBlank()} ?: order.string("bankAccountNumber")
                            bankAccountOwner=depositDetail?.optString("accountName")?.takeIf{it.isNotBlank()} ?: remainingDetail?.optString("accountName")?.takeIf{it.isNotBlank()} ?: shippingDetail?.optString("accountName")?.takeIf{it.isNotBlank()} ?: order.string("bankAccountOwner")
                            warranty=order.string("warranty");notes=order.string("notes")
                        }) { Text("Sửa") }
                        TextButton(onClick={executor.execute{try{repo.deleteOrder(uid,order.string("id"));load()}catch(e:Exception){main.post{error=e.message?:"Không xóa được đơn."}}}}) { Text("Xóa",color=Color(0xFFB3261E)) }
                    }
                }
            }
        }
    }
}

@Composable
internal fun NativeCustomersScreen(uid: String, onSellMore: (NativeCustomerPrefill) -> Unit) {
    val context=LocalContext.current; val repo=remember{NativeSalesRepository(NativeBusinessDatabase.getInstance(context))}
    val executor=remember{NativeSalesRepository.sharedExecutor()}; val main=remember{Handler(Looper.getMainLooper())}
    var customers by remember{mutableStateOf(listOf<JSONObject>())}; var query by remember{mutableStateOf("")}
    var editing by remember{mutableStateOf<JSONObject?>(null)}; var name by remember{mutableStateOf("")}; var phone by remember{mutableStateOf("")}; var address by remember{mutableStateOf("")}
    var error by remember{mutableStateOf("")}
    fun load(){executor.execute{try{val data=repo.customers(uid);main.post{customers=data}}catch(e:Exception){main.post{error=e.message?:"Không đọc được khách hàng."}}}}
    LaunchedEffect(uid){load()}
    val filtered=customers.filter { customer ->
        customer.string("name").contains(query, true) ||
            customer.string("phone").contains(query, true) ||
            customer.string("lastProduct").contains(query, true) ||
            (customer.optJSONArray("phoneAliases")?.let { aliases ->
                (0 until aliases.length()).any { index ->
                    aliases.optString(index, "").contains(query, true)
                }
            } ?: false)
    }
    Column(Modifier.fillMaxSize().padding(16.dp),verticalArrangement=Arrangement.spacedBy(9.dp)) {
        GlassPanel {
            Text("Khách hàng tự động lưu (${customers.size})",color=TextPrimary,fontSize=15.sp,fontWeight=FontWeight.Bold)
            OutlinedTextField(query,{query=it},label={Text("Tìm tên, SĐT, máy...")},modifier=Modifier.fillMaxWidth(),singleLine=true)
            Button(onClick={editing=JSONObject();name="";phone="";address=""},modifier=Modifier.fillMaxWidth()) { Icon(Icons.Rounded.Add,null);Text("Thêm khách hàng") }
        }
        LazyColumn(verticalArrangement=Arrangement.spacedBy(9.dp),modifier=Modifier.weight(1f)) {
            itemsIndexed(filtered,key={index,customer ->
                (customer.string("id").takeIf { it.isNotBlank() } ?: "customer") + "-" + index
            }) { _, customer ->
                GlassPanel {
                    Text(customer.string("name"),color=TextPrimary,fontSize=15.sp,fontWeight=FontWeight.Bold)
                    Text(customer.string("phone"),color=TextMuted,fontSize=12.sp)
                    Text("Tổng mua ${moneyText(customer.number("totalSpent"))}",color=TextPrimary,fontSize=12.sp)
                    Text("Còn nợ ${moneyText(customer.number("totalDebt"))}",color=Color(0xFFB3261E),fontSize=13.sp,fontWeight=FontWeight.Bold)
                    Text("${customer.optInt("orderCount",0)} đơn hàng · Máy gần nhất: ${customer.string("lastProduct")}",color=TextMuted,fontSize=11.sp)
                    Text(customer.string("address"),color=TextMuted,fontSize=11.sp)
                    Row(horizontalArrangement=Arrangement.spacedBy(7.dp)) {
                        Button(onClick={onSellMore(NativeCustomerPrefill(customer.string("name"),customer.string("phone"),customer.string("address")))}) { Text("Bán thêm") }
                        OutlinedButton(onClick={editing=customer;name=customer.string("name");phone=customer.string("phone");address=customer.string("address")}) { Text("Sửa") }
                        TextButton(onClick={executor.execute{try{repo.deleteCustomer(uid,customer.string("id"));load()}catch(e:Exception){main.post{error=e.message?:"Không xóa được khách hàng."}}}}) { Text("Xóa",color=Color(0xFFB3261E)) }
                    }
                }
            }
        }
        if(error.isNotBlank()) Text(error,color=Color(0xFFB3261E),fontSize=12.sp)
    }
    if(editing!=null) AlertDialog(onDismissRequest={editing=null},title={Text(if(editing?.string("id").isNullOrBlank()) "Thêm khách hàng" else "Sửa khách hàng")},text={
        Column(verticalArrangement=Arrangement.spacedBy(7.dp)) {
            OutlinedTextField(name,{name=it},label={Text("Tên khách hàng")},singleLine=true)
            OutlinedTextField(phone,{phone=it},label={Text("Số điện thoại")},singleLine=true)
            OutlinedTextField(address,{address=it},label={Text("Địa chỉ")},minLines=2)
        }
    },confirmButton={TextButton(onClick={
        if(name.isBlank()||phone.isBlank()){error="Cần nhập tên và số điện thoại.";return@TextButton}
        if(!isValidNativeVietnamesePhone(phone)){error="SĐT phải hợp lệ dạng 0xxxxxxxxx hoặc +84xxxxxxxxx.";return@TextButton}
        val row=JSONObject(editing?.toString()?:"{}")
        try { if(row.optString("id").isBlank()) row.put("id","cus-"+UUID.randomUUID());row.put("name",name);row.put("phone",phone);row.put("address",address)
            executor.execute{try{repo.saveCustomer(uid,row);main.post{editing=null;load()}}catch(e:Exception){main.post{error=e.message?:"Không lưu được khách hàng."}}}
        }catch(e:Exception){error=e.message?:"Dữ liệu không hợp lệ."}
    }){Text("Lưu")}},dismissButton={TextButton(onClick={editing=null}){Text("Hủy")}})
}

@Composable
internal fun NativeInventoryScreen(uid: String) {
    val context=LocalContext.current;val repo=remember{NativeSalesRepository(NativeBusinessDatabase.getInstance(context))}
    val executor=remember{NativeSalesRepository.sharedExecutor()};val main=remember{Handler(Looper.getMainLooper())}
    var inventory by remember{mutableStateOf(listOf<JSONObject>())};var category by remember{mutableStateOf("Tất cả")}
    var editing by remember{mutableStateOf<JSONObject?>(null)};var name by remember{mutableStateOf("")};var price by remember{mutableStateOf("")};var stock by remember{mutableStateOf("")};var condition by remember{mutableStateOf("")};var error by remember{mutableStateOf("")}
    fun load(){executor.execute{try{val data=repo.inventory(uid);main.post{inventory=data}}catch(e:Exception){main.post{error=e.message?:"Không đọc được kho hàng."}}}}
    LaunchedEffect(uid){load()}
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
    val filtered=if(category=="Tất cả") ordered else ordered.filter{categoryOf(it)==category}
    val totalMachines=inventory.sumOf{it.optInt("stock",0).coerceAtLeast(0)}
    Column(Modifier.fillMaxSize().padding(horizontal=16.dp,vertical=8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
        GlassPanel {
            Row(verticalAlignment=Alignment.CenterVertically) {
                Text("Kho máy",color=TextPrimary,fontSize=15.sp,fontWeight=FontWeight.Bold,modifier=Modifier.weight(1f))
                Button(onClick={editing=JSONObject();name="";price="";stock="1";condition=""}){Text("+ Thêm máy")}
            }
            Row(Modifier.fillMaxWidth().horizontalScroll(androidx.compose.foundation.rememberScrollState()),horizontalArrangement=Arrangement.spacedBy(5.dp)) {
                listOf("Tất cả","ba lô","giày da","chặt","dập","Khác").forEach { item -> FilterChip(selected=category==item,onClick={category=item},label={Text(item)}) }
            }
            Text("Đang có ${inventory.size} loại · $totalMachines máy (hiển thị đầy đủ)",color=TextMuted,fontSize=11.sp)
        }
        LazyColumn(verticalArrangement=Arrangement.spacedBy(9.dp),modifier=Modifier.weight(1f)) {
            itemsIndexed(filtered,key={index,item ->
                (item.string("id").takeIf { it.isNotBlank() } ?: "inventory") + "-" + index
            }) { _, item ->
                GlassPanel {
                    Text(item.string("name"),color=TextPrimary,fontSize=13.sp,fontWeight=FontWeight.Bold)
                    Text(moneyText(item.number("price")),color=GlassCyan,fontSize=15.sp,fontWeight=FontWeight.Bold)
                    Text("Tồn kho: ${item.optInt("stock",0)} máy · ${categoryOf(item)}",color=TextMuted,fontSize=11.sp)
                    Text(item.string("condition"),color=TextMuted,fontSize=11.sp)
                    Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick={editing=item;name=item.string("name");price=item.number("price").toLong().toString();stock=item.optInt("stock",0).toString();condition=item.string("condition")}){Text("Sửa")}
                        TextButton(onClick={executor.execute{try{repo.deleteInventory(uid,item.string("id"));load()}catch(e:Exception){main.post{error=e.message?:"Không xóa được máy."}}}}){Text("Xóa",color=Color(0xFFB3261E))}
                    }
                }
            }
            if(filtered.isEmpty()) item { Text("Không tìm thấy máy nào phù hợp trong kho.",color=TextMuted,modifier=Modifier.padding(18.dp)) }
        }
        if(error.isNotBlank()) Text(error,color=Color(0xFFB3261E),fontSize=12.sp)
    }
    if(editing!=null) AlertDialog(onDismissRequest={editing=null},title={Text(if(editing?.string("id").isNullOrBlank()) "Thêm máy vào kho" else "Sửa máy trong kho")},text={
        Column(verticalArrangement=Arrangement.spacedBy(7.dp)) {
            OutlinedTextField(name,{name=it},label={Text("Tên máy")},singleLine=true)
            OutlinedTextField(price,{price=it},label={Text("Giá bán")},singleLine=true)
            OutlinedTextField(stock,{stock=it.filter(Char::isDigit)},label={Text("Số lượng")},singleLine=true)
            OutlinedTextField(condition,{condition=it},label={Text("Tình trạng / Ghi chú")},minLines=2)
        }
    },confirmButton={TextButton(onClick={
        if(name.isBlank()||moneyValue(price)<=0){error="Cần nhập tên máy và giá bán.";return@TextButton}
        val row=JSONObject(editing?.toString()?:"{}")
        try { if(row.optString("id").isBlank()) {row.put("id","inv-"+UUID.randomUUID());row.put("createdAt",java.time.Instant.now().toString())}
            row.put("name",name);row.put("price",moneyValue(price));row.put("stock",stock.toIntOrNull()?:0);row.put("condition",condition)
            executor.execute{try{repo.saveInventory(uid,row);main.post{editing=null;load()}}catch(e:Exception){main.post{error=e.message?:"Không lưu được máy."}}}
        }catch(e:Exception){error=e.message?:"Dữ liệu không hợp lệ."}
    }){Text("Lưu")}},dismissButton={TextButton(onClick={editing=null}){Text("Hủy")}})
}
