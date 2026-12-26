package com.viluong.ai.business

/** Deterministic, read-only navigation commands for the standalone native assistant. */
internal object NativeAssistantNavigationCommands {
    data class Route(val destination: String, val spokenReply: String)

    fun match(rawCommand: String): Route? {
        val command = normalize(rawCommand)
        if (command.isBlank()) return null

        return when {
            containsAny(command, "tao don", "len don", "lap don", "them don", "mo tao don", "mo len don") ->
                Route("sales_create", "Đã mở màn hình Tạo đơn. Anh nhập thông tin đơn hàng tại đây.")
            containsAny(command, "mo khach hang", "danh sach khach hang", "xem khach hang", "quan ly khach hang") ->
                Route("sales_customers", "Đã mở danh sách Khách hàng.")
            containsAny(command, "mo kho", "mo kho hang", "kho hang", "ton kho", "hang ton", "danh sach kho", "quan ly kho", "san pham trong kho") ->
                Route("sales_inventory", "Đã mở Kho hàng.")
            containsAny(command, "mo hoa don", "in hoa don", "danh sach hoa don") ->
                Route("sales_invoice", "Đã mở Hóa đơn.")
            containsAny(command, "mo ban hang", "mo don hang", "xem don hang", "danh sach don hang", "quan ly don hang") ->
                Route("sales_create", "Đã mở phân hệ Bán hàng.")
            containsAny(command, "mo tong quan", "trang chu", "bang dieu khien") ->
                Route("overview", "Đã mở màn hình Tổng quan.")
            containsAny(command, "mo web", "trinh duyet", "duyet web") ->
                Route("web", "Đã mở trình duyệt.")
            containsAny(command, "mo doc tin", "mo thong bao", "doc thong bao") ->
                Route("notifications", "Đã mở mục Đọc tin.")
            containsAny(command, "mo lich su", "lich su thong bao") ->
                Route("history", "Đã mở Lịch sử.")
            containsAny(command, "mo cai dat", "cai dat ung dung") ->
                Route("settings", "Đã mở Cài đặt.")
            containsAny(command, "mo tro ly", "mo tro ly ai") ->
                Route("assistant", "Trợ lý AI Vĩ Lương Business xin nghe")
            else -> null
        }
    }

    private fun containsAny(command: String, vararg phrases: String): Boolean =
        phrases.any { phrase -> command.contains(phrase) }

    private fun normalize(value: String): String {
        val decomposed = java.text.Normalizer.normalize(
            value.lowercase(java.util.Locale.ROOT),
            java.text.Normalizer.Form.NFD
        )
        val output = StringBuilder()
        var pendingSpace = false
        for (character in decomposed) {
            val current = if (character == 'đ') 'd' else character
            if (Character.getType(current) == Character.NON_SPACING_MARK.toInt()) continue
            when {
                current.isLetterOrDigit() -> {
                    if (pendingSpace && output.isNotEmpty()) output.append(' ')
                    output.append(current)
                    pendingSpace = false
                }
                current.isWhitespace() -> pendingSpace = output.isNotEmpty()
                else -> pendingSpace = output.isNotEmpty()
            }
        }
        return output.toString().trim()
    }
}
