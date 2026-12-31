package com.viluong.ai.business

import android.content.Context
import org.json.JSONObject
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.roundToLong

/**
 * First Native-owned assistant slice.
 *
 * Only deterministic, read-only business summaries are handled here. Every other
 * command returns false to preserve the complete existing assistant workflow.
 * The source of truth is the encrypted Room payload exposed by NativeSalesRepository.
 */
object NativeAssistantLocalQueryEngine {
    @JvmStatic
    fun tryHandle(
        context: Context,
        uid: String,
        rawCommand: String,
        onResult: (String?) -> Unit
    ): Boolean {
        val mathReply = NativeOfflineMathSolver.solve(rawCommand)
        if (mathReply != null) {
            onResult(mathReply)
            return true
        }
        val machineCatalogReply = NativeMachineCatalog.answer(rawCommand)
        if (machineCatalogReply != null) {
            onResult(machineCatalogReply)
            return true
        }
        val kind = NativeAssistantQueryMatcher.classify(rawCommand)
        val accountUid = uid.trim()
        if (kind == null || accountUid.isEmpty()) {
            // Search installed offline packs off the UI thread. A null result
            // deliberately asks the caller to continue through the existing AI route.
            return try {
                NativeSalesRepository.sharedExecutor().execute {
                    val knowledgeReply = try {
                        NativeOfflineKnowledgeEngine.answer(context.applicationContext, rawCommand)
                    } catch (_: Throwable) {
                        null
                    }
                    onResult(knowledgeReply)
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        return try {
            NativeSalesRepository.sharedExecutor().execute {
            val reply = try {
                val repository = NativeSalesRepository(
                    NativeBusinessDatabase.getInstance(context.applicationContext)
                )
                when (kind) {
                    NativeAssistantQueryMatcher.QueryKind.TODAY_REVENUE_SUMMARY -> {
                        val orders = repository.orders(accountUid)
                        val inventory = repository.inventory(accountUid)
                        // Match the existing React offline assistant: createdAt is ISO UTC,
                        // and its reporting day is new Date().toISOString().slice(0, 10).
                        val todayUtc = java.time.Instant.now().toString().take(10)
                        val todayOrders = orders.filter { it.optString("createdAt", "").take(10) == todayUtc }
                        val todayRevenue = todayOrders.sumOf { it.optDouble("totalPrice", 0.0) }
                        val totalDebt = orders.sumOf { it.optDouble("remainingAmount", 0.0).coerceAtLeast(0.0) }
                        val totalStock = inventory.sumOf { it.optDouble("stock", 0.0) }
                        "Hôm nay ($todayUtc): bán ${todayOrders.size} máy, doanh thu ${formatMoney(todayRevenue)}, tổng công nợ ${formatMoney(totalDebt)}, kho còn ${formatQuantity(totalStock)} máy."
                    }
                    NativeAssistantQueryMatcher.QueryKind.ORDER_OUTSTANDING -> {
                        val rows = repository.orders(accountUid)
                        val outstanding = rows.sumOf { it.optDouble("remainingAmount", 0.0).coerceAtLeast(0.0) }
                        "Tổng tiền còn phải thu theo các đơn hàng đang lưu là ${formatMoney(outstanding)}."
                    }
                    NativeAssistantQueryMatcher.QueryKind.UNPAID_ORDER_COUNT -> {
                        val rows = repository.orders(accountUid)
                        val unpaid = rows.filter { row ->
                            row.optDouble("remainingAmount", 0.0) > 0.0 ||
                                row.optString("status", "").equals("pending", true) ||
                                row.optString("status", "").equals("partial", true)
                        }
                        val outstanding = unpaid.sumOf { it.optDouble("remainingAmount", 0.0).coerceAtLeast(0.0) }
                        "Có ${unpaid.size} đơn chưa thanh toán đủ; tổng số tiền còn phải thu là ${formatMoney(outstanding)}."
                    }
                    NativeAssistantQueryMatcher.QueryKind.CUSTOMER_DEBT -> {
                        val rows = repository.customers(accountUid)
                        val outstanding = rows.sumOf { it.optDouble("totalDebt", 0.0).coerceAtLeast(0.0) }
                        "Tổng công nợ theo hồ sơ khách hàng đang lưu là ${formatMoney(outstanding)}."
                    }
                    NativeAssistantQueryMatcher.QueryKind.CUSTOMERS_WITH_DEBT -> {
                        val debtors = repository.customers(accountUid)
                            .filter { it.optDouble("totalDebt", 0.0) > 0.0 }
                            .sortedByDescending { it.optDouble("totalDebt", 0.0) }
                        if (debtors.isEmpty()) {
                            "Hiện không có khách hàng nào còn công nợ trong dữ liệu đang lưu."
                        } else {
                            buildString {
                                append("Có ${debtors.size} khách hàng còn công nợ:")
                                debtors.take(10).forEach { customer ->
                                    val name = customer.optString("name", "Khách hàng").ifBlank { "Khách hàng" }
                                    append("\n• ").append(name).append(": ")
                                        .append(formatMoney(customer.optDouble("totalDebt", 0.0)))
                                }
                                if (debtors.size > 10) append("\nCòn ").append(debtors.size - 10).append(" khách khác.")
                            }
                        }
                    }
                    NativeAssistantQueryMatcher.QueryKind.MISSING_DEPOSIT_ORDER_COUNT -> {
                        val rows = repository.orders(accountUid)
                        val withoutDeposit = rows.filter {
                            it.optDouble("depositAmount", 0.0) <= 0.0 &&
                                it.optDouble("remainingAmount", 0.0) > 0.0 &&
                                !it.optString("status", "").equals("paid", true)
                        }.sortedByDescending { it.optString("createdAt", "") }
                        buildString {
                            append("Có ${withoutDeposit.size} đơn chưa ghi nhận tiền cọc.")
                            withoutDeposit.take(8).forEach { order ->
                                append("\n• #").append(order.optString("orderCode", order.optString("id", "")))
                                    .append(" — ").append(order.optString("customerName", "Khách"))
                                    .append(" — ").append(order.optString("productName", "Máy"))
                                    .append(": còn ").append(formatMoney(order.optDouble("remainingAmount", 0.0)))
                            }
                            if (withoutDeposit.size > 8) append("\nCòn ").append(withoutDeposit.size - 8).append(" đơn khác.")
                        }
                    }
                    NativeAssistantQueryMatcher.QueryKind.SOLD_MACHINE_CUSTOMER_LIST -> {
                        val soldOrders = repository.orders(accountUid)
                            .filter { it.optString("productName", "").isNotBlank() }
                            .sortedByDescending { it.optString("createdAt", "") }
                        if (soldOrders.isEmpty()) {
                            "Chưa có lịch sử đơn hàng để đối chiếu máy đã bán cho khách nào."
                        } else {
                            buildString {
                                append("Lịch sử máy đã bán và khách hàng tương ứng:")
                                soldOrders.take(10).forEach { order ->
                                    append("\n• ").append(order.optString("productName", "Máy"))
                                        .append(" → ").append(order.optString("customerName", "Khách"))
                                        .append(" (#").append(order.optString("orderCode", "")).append(")")
                                }
                                if (soldOrders.size > 10) append("\nCòn ").append(soldOrders.size - 10).append(" đơn cũ hơn.")
                            }
                        }
                    }
                    NativeAssistantQueryMatcher.QueryKind.CUSTOMER_PURCHASE_COUNT -> {
                        val customers = repository.customers(accountUid)
                        val matched = customers.filter { customer ->
                            val savedName = customer.optString("name", "").trim()
                            savedName.isNotEmpty() && NativeCustomerPhoneMatcher.containsName(rawCommand, savedName)
                        }
                        if (matched.size != 1) {
                            if (matched.isEmpty()) {
                                "Anh cho em tên khách hàng cần kiểm tra số lần mua máy nhé."
                            } else {
                                "Có nhiều khách trùng tên. Anh cho em số điện thoại hoặc tên đầy đủ để tránh nhầm hồ sơ."
                            }
                        } else {
                            val customer = matched.first()
                            val customerId = customer.optString("id", "")
                            val customerName = customer.optString("name", "Khách hàng")
                            val phoneValues = mutableListOf<String>()
                            customer.optString("phone").takeIf { it.isNotBlank() }?.let(phoneValues::add)
                            val aliases = customer.optJSONArray("phoneAliases")
                            if (aliases != null) {
                                for (index in 0 until aliases.length()) {
                                    aliases.optString(index).takeIf { it.isNotBlank() }?.let(phoneValues::add)
                                }
                            }
                            val purchases = repository.orders(accountUid).filter { order ->
                                val sameId = customerId.isNotBlank() && order.optString("customerId", "") == customerId
                                val samePhone = phoneValues.any { phone ->
                                    NativeCustomerPhoneMatcher.matches(order.optString("phone", ""), phone)
                                }
                                val sameName = NativeCustomerPhoneMatcher.matchesName(
                                    order.optString("customerName", ""), customerName
                                )
                                sameId || samePhone || sameName
                            }.sortedByDescending { it.optString("createdAt", "") }
                            buildString {
                                append(customerName).append(" đã mua ").append(purchases.size).append(" đơn/máy.")
                                purchases.take(5).forEach { order ->
                                    append("\n• ").append(order.optString("productName", "Máy"))
                                        .append(" (#").append(order.optString("orderCode", "")).append(")")
                                }
                                if (purchases.size > 5) append("\nCòn ").append(purchases.size - 5).append(" đơn cũ hơn.")
                            }
                        }
                    }
                    NativeAssistantQueryMatcher.QueryKind.ORDER_COUNT -> {
                        val rows = repository.orders(accountUid)
                        "Hiện có ${rows.size} đơn hàng được lưu trong cơ sở dữ liệu Native Room."
                    }
                    NativeAssistantQueryMatcher.QueryKind.ORDER_VALUE -> {
                        val rows = repository.orders(accountUid)
                        val total = rows.sumOf { it.optDouble("totalPrice", 0.0) }
                        "Tổng giá trị các đơn hàng đang lưu trong Room là ${formatMoney(total)}. Đây là tổng giá trị đơn, không phải số tiền đã thu."
                    }
                    NativeAssistantQueryMatcher.QueryKind.CUSTOMER_COUNT -> {
                        val rows = repository.customers(accountUid)
                        "Hiện có ${rows.size} khách hàng được lưu trong cơ sở dữ liệu Native Room."
                    }
                    NativeAssistantQueryMatcher.QueryKind.INVENTORY_SUMMARY -> {
                        val rows = repository.inventory(accountUid)
                        val totalUnits = rows.sumOf { it.optDouble("stock", it.optDouble("quantity", 0.0)) }
                        val inStock = rows.filter {
                            it.optDouble("stock", it.optDouble("quantity", 0.0)) > 0.0
                        }
                        val lines = inStock.take(8).map { item ->
                            val name = item.optString("name", "Mặt hàng").ifBlank { "Mặt hàng" }
                            val qty = formatQuantity(item.optDouble("stock", item.optDouble("quantity", 0.0)))
                            "$name: $qty"
                        }
                        buildString {
                            append("Kho Native Room đang có ${rows.size} mặt hàng trong danh mục, tổng số lượng tồn là ${formatQuantity(totalUnits)}.")
                            if (lines.isNotEmpty()) {
                                append("\nCác mặt hàng còn tồn:")
                                lines.forEach { append("\n• ").append(it) }
                            } else {
                                append("\nHiện không có mặt hàng nào có số lượng tồn lớn hơn 0.")
                            }
                            if (inStock.size > lines.size) append("\nCòn ${inStock.size - lines.size} mặt hàng khác.")
                        }
                    }
                }
            } catch (error: Throwable) {
                "Em chưa đọc được dữ liệu Native Room lúc này. Dữ liệu chưa bị thay đổi; anh thử lại sau nhé."
            }
            onResult(reply)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    private fun formatMoney(value: Double): String =
        NumberFormat.getIntegerInstance(Locale("vi", "VN")).format(value.roundToLong()) + " đ"

    private fun formatQuantity(value: Double): String =
        NumberFormat.getNumberInstance(Locale("vi", "VN")).apply {
            maximumFractionDigits = 2
            minimumFractionDigits = 0
        }.format(value)
}
