package com.viluong.ai.business

import org.json.JSONObject

/** Strict scalar-only parser for AI order extraction; the React order form remains the UI owner. */
internal object NativeAssistantOrderParser {
    private val allowedFields = listOf(
        "customerName",
        "phone",
        "address",
        "productName",
        "quantity",
        "totalPrice",
        "depositAmount",
        "shippingFee",
        "paymentType",
        "bankName",
        "warranty",
        "notes"
    )

    @JvmStatic
    fun parse(raw: String): JSONObject {
        val cleaned = raw.trim()
            .removePrefix("```json")
            .removePrefix("```")
            .removeSuffix("```")
            .trim()
        val first = cleaned.indexOf('{')
        val last = cleaned.lastIndexOf('}')
        require(first >= 0 && last > first) { "AI không trả về JSON đơn hàng hợp lệ." }

        val source = JSONObject(cleaned.substring(first, last + 1))
        val result = JSONObject()
        for (field in allowedFields) {
            if (!source.has(field) || source.isNull(field)) continue
            val value = source.opt(field)
            when (value) {
                is String -> result.put(field, value.trim().take(2_000))
                is Number -> result.put(field, value)
                is Boolean -> result.put(field, value)
                else -> throw IllegalArgumentException("Trường đơn hàng '$field' phải là dữ liệu đơn.")
            }
        }
        require(result.length() > 0) { "JSON AI không có trường đơn hàng được hỗ trợ." }
        return result
    }
}
