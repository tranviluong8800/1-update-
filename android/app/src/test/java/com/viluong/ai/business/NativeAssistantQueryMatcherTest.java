package com.viluong.ai.business;

/** Dependency-free regression tests run by the Native Data Guard workflow. */
public final class NativeAssistantQueryMatcherTest {
    private static void expectKnowledge(boolean expected, String input) {
        boolean actual = NativeAssistantQueryMatcher.isKnowledgeQuestion(input);
        if (actual != expected) {
            throw new AssertionError("Expected knowledge-question=" + expected + " for [" + input + "] but got " + actual);
        }
    }

    private static void expect(NativeAssistantQueryMatcher.QueryKind expected, String input) {
        NativeAssistantQueryMatcher.QueryKind actual = NativeAssistantQueryMatcher.classify(input);
        if (actual != expected) {
            throw new AssertionError("Expected " + expected + " for [" + input + "] but got " + actual);
        }
    }

    public static void main(String[] args) {
        expectKnowledge(true, "Cách bảo dưỡng máy may công nghiệp?");
        expectKnowledge(true, "Máy chặt da thủy lực hoạt động như thế nào?");
        expectKnowledge(true, "Vì sao da bị nhăn khi gò mũi giày?");
        expectKnowledge(true, "Hướng dẫn phân biệt da thật và giả da");
        expectKnowledge(false, "Mở YouTube phát nhạc thần thoại");
        expectKnowledge(false, "Gọi điện cho khách Nguyễn Văn A");
        expectKnowledge(false, "Tạo đơn cho khách mới");
        expectKnowledge(false, "Tra cứu kiến thức về da thật trên Wikipedia");
        expectKnowledge(false, "Dự báo thời tiết ngày mai khi nào mưa?");
        expectKnowledge(false, "So sánh giá máy may để mua");
        expectKnowledge(false, "Chỉ đường đến sân bay Tân Sơn Nhất");
        expectKnowledge(false, "Đặt báo thức lúc nào?");
        expect(NativeAssistantQueryMatcher.QueryKind.TODAY_REVENUE_SUMMARY, "Hôm nay doanh thu bao nhiêu?");
        expect(NativeAssistantQueryMatcher.QueryKind.TODAY_REVENUE_SUMMARY, "Bán được bao nhiêu máy hôm nay?");
        expect(null, "Máy này bán được ở đâu?");
        expect(null, "Bán được cho ai thì hợp?");
        expect(NativeAssistantQueryMatcher.QueryKind.ORDER_COUNT, "Cho anh biết có bao nhiêu đơn?");
        expect(NativeAssistantQueryMatcher.QueryKind.ORDER_COUNT, "Tổng số đơn hàng hiện có");
        expect(NativeAssistantQueryMatcher.QueryKind.ORDER_COUNT, "Thống kê số đơn");
        expect(NativeAssistantQueryMatcher.QueryKind.ORDER_VALUE, "Tổng giá trị đơn hàng");
        expect(NativeAssistantQueryMatcher.QueryKind.ORDER_VALUE, "Tổng tiền đơn hàng đang lưu");
        expect(NativeAssistantQueryMatcher.QueryKind.ORDER_OUTSTANDING, "Tổng tiền còn nợ đơn hàng");
        expect(NativeAssistantQueryMatcher.QueryKind.UNPAID_ORDER_COUNT, "Có bao nhiêu đơn chưa thanh toán?");
        expect(NativeAssistantQueryMatcher.QueryKind.UNPAID_ORDER_COUNT, "Có bao nhiêu đơn còn nợ?");
        expect(NativeAssistantQueryMatcher.QueryKind.UNPAID_ORDER_COUNT, "Đơn nào còn nợ?");
        expect(NativeAssistantQueryMatcher.QueryKind.UNPAID_ORDER_COUNT, "Liệt kê các đơn chưa thanh toán.");
        expect(NativeAssistantQueryMatcher.QueryKind.ORDER_OUTSTANDING, "Tổng công nợ hiện tại");
        expect(NativeAssistantQueryMatcher.QueryKind.ORDER_OUTSTANDING, "Còn phải thu bao nhiêu tiền?");
        expect(NativeAssistantQueryMatcher.QueryKind.CUSTOMER_COUNT, "Có bao nhiêu khách hàng?");
        expect(NativeAssistantQueryMatcher.QueryKind.CUSTOMER_DEBT, "Tổng công nợ khách hàng");
        expect(NativeAssistantQueryMatcher.QueryKind.CUSTOMER_COUNT, "Thống kê tổng khách");
        expect(NativeAssistantQueryMatcher.QueryKind.CUSTOMERS_WITH_DEBT, "Ai còn nợ?");
        expect(NativeAssistantQueryMatcher.QueryKind.CUSTOMERS_WITH_DEBT, "Danh sách khách nợ");
        expect(NativeAssistantQueryMatcher.QueryKind.MISSING_DEPOSIT_ORDER_COUNT, "Đơn nào chưa cọc?");
        expect(NativeAssistantQueryMatcher.QueryKind.MISSING_DEPOSIT_ORDER_COUNT, "Có bao nhiêu đơn chưa đặt cọc?");
        expect(NativeAssistantQueryMatcher.QueryKind.CUSTOMER_PURCHASE_COUNT, "Nguyễn Văn A mua máy mấy lần?");
        expect(NativeAssistantQueryMatcher.QueryKind.SOLD_MACHINE_CUSTOMER_LIST, "Máy gì cho ai?");
        expect(NativeAssistantQueryMatcher.QueryKind.SOLD_MACHINE_CUSTOMER_LIST, "Danh sách máy đã bán cho ai");
        expect(NativeAssistantQueryMatcher.QueryKind.INVENTORY_SUMMARY, "Kiểm tra tồn kho");
        expect(NativeAssistantQueryMatcher.QueryKind.INVENTORY_SUMMARY, "Kho còn bao nhiêu máy?");
        expect(NativeAssistantQueryMatcher.QueryKind.INVENTORY_SUMMARY, "Tồn kho");
        expect(NativeAssistantQueryMatcher.QueryKind.INVENTORY_SUMMARY, "Xem kho hàng");
        expect(NativeAssistantQueryMatcher.QueryKind.INVENTORY_SUMMARY, "Có bao nhiêu mặt hàng trong kho?");
        expect(null, "Tạo đơn cho khách Nguyễn Văn A");
        expect(null, "Gọi điện cho khách");
        expect(null, "Mở YouTube phát nhạc");
        expect(null, "Sửa số lượng tồn kho của máy");
        expect(null, "Nhập thêm máy vào kho");
        System.out.println("Native Assistant query matcher: 51 cases passed.");
    }
}
