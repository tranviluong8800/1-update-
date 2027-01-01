package com.viluong.ai.business;

import java.text.Normalizer;
import java.util.Locale;

/** Pure-Java, deterministic classifier for safe read-only Native assistant queries. */
public final class NativeAssistantQueryMatcher {
    public enum QueryKind {
        TODAY_REVENUE_SUMMARY, ORDER_COUNT, ORDER_VALUE, ORDER_OUTSTANDING,
        UNPAID_ORDER_COUNT, MISSING_DEPOSIT_ORDER_COUNT, CUSTOMER_COUNT,
        CUSTOMER_DEBT, CUSTOMERS_WITH_DEBT, CUSTOMER_PURCHASE_COUNT,
        SOLD_MACHINE_CUSTOMER_LIST, INVENTORY_SUMMARY
    }

    private NativeAssistantQueryMatcher() {}

    public static QueryKind classify(String rawCommand) {
        String query = normalize(rawCommand);
        if (query.isEmpty()) return null;
        // A read-only Native query must never consume commands that can mutate records.
        if (containsAny(query, "sua ", "cap nhat ", "them ", "xoa ", "nhap ",
                "dieu chinh ", "tang ", "giam ", "tao don", "lap don", "chot don")) {
            return null;
        }
        if (query.contains("doanh thu") || query.contains("ban duoc bao nhieu")) {
            return QueryKind.TODAY_REVENUE_SUMMARY;
        }

        boolean countRequest = containsAny(query,
                "bao nhieu", "tong so", "tong don", "so don", "thong ke",
                "so luong", "dem ", "dem don", "hien co", "dang co bao nhieu");

        if (containsAny(query, "ai con no", "khach nao con no", "cac khach con no",
                "danh sach khach no", "liet ke khach no")) {
            return QueryKind.CUSTOMERS_WITH_DEBT;
        }
        if (containsAny(query, "chua coc", "chua dat coc", "don chua coc",
                "chua thanh toan coc", "chua co tien coc")) {
            return QueryKind.MISSING_DEPOSIT_ORDER_COUNT;
        }
        if (containsAny(query, "may gi cho ai", "may nao ban cho ai",
                "ban may gi cho ai", "danh sach may da ban", "may da ban cho ai")) {
            return QueryKind.SOLD_MACHINE_CUSTOMER_LIST;
        }
        if (containsAny(query, "mua may may lan", "mua may lan", "khach mua may lan",
                "mua may bao nhieu lan", "mua may may bao nhieu lan")) {
            return QueryKind.CUSTOMER_PURCHASE_COUNT;
        }

        boolean hasOrders = containsAny(query,
                "don hang", "so don", "bao nhieu don", "dem don", "tong don")
                || containsWord(query, "don");
        boolean debtQuestion = containsAny(query,
                "con no", "con lai", "chua thu", "chua thanh toan",
                "con phai thu", "tong no", "tong cong no");
        boolean asksForOrderList = containsAny(query,
                "don nao", "nhung don", "cac don", "liet ke", "danh sach");
        if (hasOrders && debtQuestion && asksForOrderList) {
            return QueryKind.UNPAID_ORDER_COUNT;
        }
        if (hasOrders && countRequest && debtQuestion) {
            return QueryKind.UNPAID_ORDER_COUNT;
        }
        if (hasOrders && debtQuestion && !asksForOrderList && !countRequest) {
            return QueryKind.ORDER_OUTSTANDING;
        }
        if (!containsAny(query, "khach hang", "so khach", "ai con no", "khach nao con no")
                && containsAny(query, "tong no", "tong cong no", "con phai thu", "bao nhieu tien")) {
            return QueryKind.ORDER_OUTSTANDING;
        }
        if (hasOrders && containsAny(query, "tong gia tri", "tong tien don")) {
            return QueryKind.ORDER_VALUE;
        }
        if (hasOrders && countRequest) return QueryKind.ORDER_COUNT;

        boolean hasCustomers = containsAny(query,
                "khach hang", "so khach", "bao nhieu khach", "dem khach", "tong khach");
        if (hasCustomers && containsAny(query, "cong no", "no khach", "tong no", "con phai thu")) {
            return QueryKind.CUSTOMER_DEBT;
        }
        if (hasCustomers && countRequest) return QueryKind.CUSTOMER_COUNT;

        boolean hasInventory = containsAny(query,
                "ton kho", "hang ton", "kho hang", "trong kho", "mat hang trong kho",
                "kho con", "kho hien con");
        boolean inventoryRequest = countRequest
                || containsAny(query, "kiem tra", "xem ", "tong ton", "con ton", "kho con", "ton kho");
        if (hasInventory && inventoryRequest) return QueryKind.INVENTORY_SUMMARY;

        return null;
    }

    /** Recognizes plain-language questions that may match user-installed offline knowledge packs. */
    public static boolean isKnowledgeQuestion(String rawCommand) {
        String query = normalize(rawCommand);
        if (query.isEmpty()) return false;
        if (containsAny(query, "tao don", "lap don", "chot don", "gui tin nhan",
                "nhan tin cho", "goi dien", "goi cho", "mo youtube", "mo phim",
                "phat nhac", "dung nhac", "tat nhac", "tang am luong", "giam am luong",
                "mo tab", "chuyen tab", "bat den pin", "tat den pin",
                "wikipedia", "wikidata", "tra cuu kien thuc", "kien thuc ve", "bach khoa",
                "thoi tiet", "du bao", "co mua khong", "troi mua", "nhiet do", "tin tuc",
                "tin moi", "bao moi", "thoi su", "rss",
                "bao thuc", "hen lich", "dat lich", "tao lich", "nhac nho", "nhac toi",
                "ban do", "chi duong", "duong den", "di den", "san bay", "nha hang",
                "quan an", "tim mua", "muon mua", "can mua", "so sanh gia", "noi ban",
                "cho nao ban", "tim san pham")) {
            return false;
        }
        return containsAny(query, "la gi", "la the nao", "tai sao", "vi sao",
                "nhu the nao", "lam sao", "cach ", "huong dan", "quy trinh",
                "nguyen ly", "phan biet", "so sanh", "cong dung", "tac dung",
                "bao lau", "khi nao", "o dau", "ai la", "khac phuc",
                "bao tri", "bao duong", "su dung nhu the nao");
    }

    private static boolean containsAny(String value, String... terms) {
        for (String term : terms) if (value.contains(term)) return true;
        return false;
    }

    private static boolean containsWord(String value, String word) {
        return (" " + value + " ").contains(" " + word + " ");
    }

    private static String normalize(String value) {
        if (value == null) return "";
        String lower = value.toLowerCase(Locale.ROOT).replace('đ', 'd');
        return Normalizer.normalize(lower, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replaceAll("[^a-z0-9 ]", " ")
                .replaceAll("\\s+", " ")
                .trim();
    }
}
