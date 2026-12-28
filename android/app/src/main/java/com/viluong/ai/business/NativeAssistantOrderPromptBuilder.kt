package com.viluong.ai.business

import org.json.JSONObject

/** Builds the existing order-extraction prompt in Native Android without changing the order form. */
internal object NativeAssistantOrderPromptBuilder {
    private const val MAX_ORDER_TEXT_CHARS = 24_000

    @JvmStatic
    fun build(request: JSONObject): JSONObject {
        val sourceText = request.optString("text").trim()
        val hasImage = request.optBoolean("hasImage", false)
        require(sourceText.length <= MAX_ORDER_TEXT_CHARS) {
            "Nội dung đơn hàng vượt giới hạn 24.000 ký tự."
        }
        require(sourceText.isNotBlank() || hasImage) {
            "Chưa có nội dung hoặc hình ảnh để trích xuất đơn hàng."
        }

        val systemPrompt = "Bạn là API trích xuất đơn hàng cho VĨ LƯƠNG BUSINESS. Quy đổi giá tiền sang số nguyên VNĐ (ví dụ 5tr = 5000000). CHỈ trả về 1 JSON object hợp lệ (không markdown) với các khóa: customerName, phone, address, productName, quantity (number), totalPrice (number — giá bán cho một sản phẩm, chưa nhân số lượng), depositAmount (number), shippingFee (number), paymentType (\"cash\" hoặc \"transfer\"), bankName, warranty, notes."
        val userPrompt = if (sourceText.isNotBlank()) {
            "Phân tích đơn hàng sau thành JSON:\n$sourceText"
        } else {
            "Trích xuất thông tin đơn hàng từ hình ảnh đính kèm thành JSON."
        }

        return JSONObject()
            .put("systemPrompt", systemPrompt)
            .put("userPrompt", userPrompt)
    }
}
