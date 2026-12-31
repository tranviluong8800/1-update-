package com.viluong.ai.business

import android.content.Context
import org.json.JSONObject
import java.text.Normalizer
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
internal object NativeAssistantLocalQueryEngine {
    private enum class QueryKind { ORDER_COUNT, ORDER_VALUE, CUSTOMER_COUNT, INVENTORY_SUMMARY }

    fun tryHandle(
        context: Context,
        uid: String,
        rawCommand: String,
        onResult: (String) -> Unit
    ): Boolean {
        val kind = classify(rawCommand)
        val accountUid = uid.trim()
        if (kind == null || accountUid.isEmpty()) return false

        NativeSalesRepository.sharedExecutor().execute {
            val reply = try {
                val repository = NativeSalesRepository(
                    NativeBusinessDatabase.getInstance(context.applicationContext)
                )
                when (kind) {
                    QueryKind.ORDER_COUNT -> {
                        val rows = repository.orders(accountUid)
                        "Hiện có ${rows.size} đơn hàng được lưu trong cơ sở dữ liệu Native Room."
                    }
                    QueryKind.ORDER_VALUE -> {
                        val rows = repository.orders(accountUid)
                        val total = rows.sumOf { it.optDouble("totalPrice", 0.0) }
                        "Tổng giá trị các đơn hàng đang lưu trong Room là ${formatMoney(total)}. Đây là tổng giá trị đơn, không phải số tiền đã thu."
                    }
                    QueryKind.CUSTOMER_COUNT -> {
                        val rows = repository.customers(accountUid)
                        "Hiện có ${rows.size} khách hàng được lưu trong cơ sở dữ liệu Native Room."
                    }
                    QueryKind.INVENTORY_SUMMARY -> {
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
        return true
    }

    private fun classify(rawCommand: String): QueryKind? {
        val query = normalize(rawCommand)
        if (query.isEmpty()) return null

        val countRequest = listOf(
            "bao nhieu", "tong so", "tong don", "so don", "thong ke",
            "so luong", "dem ", "hien co", "dang co bao nhieu"
        ).any { query.contains(it) }

        val hasOrders = query.contains("don hang") ||
            query.contains("so don") || query.contains("bao nhieu don") ||
            query.contains("dem don") || query.contains("tong don") ||
            query.split(' ').contains("don")
        if (hasOrders && (query.contains("tong gia tri") || query.contains("tong tien don"))) {
            return QueryKind.ORDER_VALUE
        }
        if (hasOrders && countRequest) return QueryKind.ORDER_COUNT

        val hasCustomers = query.contains("khach hang") || query.contains("so khach") ||
            query.contains("bao nhieu khach") || query.contains("dem khach") ||
            query.contains("tong khach")
        if (hasCustomers && countRequest) return QueryKind.CUSTOMER_COUNT

        val hasInventory = query.contains("ton kho") || query.contains("hang ton") || query.contains("kho hang")
        val inventoryRequest = countRequest ||
            query.contains("kiem tra") || query.startsWith("xem ") ||
            query.contains("tong ton") || query.contains("con ton")
        if (hasInventory && inventoryRequest) return QueryKind.INVENTORY_SUMMARY

        return null
    }

    private fun normalize(value: String): String {
        val lower = value.lowercase(Locale.ROOT).replace('đ', 'd')
        return Normalizer.normalize(lower, Normalizer.Form.NFD)
            .replace("\\p{M}+".toRegex(), "")
            .replace("[^a-z0-9 ]".toRegex(), " ")
            .replace("\\s+".toRegex(), " ")
            .trim()
    }

    private fun formatMoney(value: Double): String =
        NumberFormat.getIntegerInstance(Locale("vi", "VN")).format(value.roundToLong()) + " đ"

    private fun formatQuantity(value: Double): String =
        NumberFormat.getNumberInstance(Locale("vi", "VN")).apply {
            maximumFractionDigits = 2
            minimumFractionDigits = 0
        }.format(value)
}
