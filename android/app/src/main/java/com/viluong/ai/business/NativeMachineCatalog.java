package com.viluong.ai.business;

import java.text.NumberFormat;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Native mirror of the existing offline VĨ LƯƠNG machine catalogue and combo rules. */
public final class NativeMachineCatalog {
    private static final class Entry {
        final String id;
        final String name;
        final String category;
        final long price;
        final String warranty;
        final String description;
        final String[] keywords;

        Entry(String id, String name, String category, long price, String warranty,
              String description, String[] keywords) {
            this.id = id;
            this.name = name;
            this.category = category;
            this.price = price;
            this.warranty = warranty;
            this.description = description;
            this.keywords = keywords;
        }
    }

    private static final Entry[] ITEMS = new Entry[] {
        new Entry("mc-may-ba-lo", "Máy may trụ 1 kim cào bơi may ba lô túi xách", "ba lô", 7500000L, "12 tháng", "Chuyên may góc cong ba lô, cặp da, túi xách, vải bố dày, đường chỉ đều đẹp.", new String[] { "ba lô", "balo", "túi xách", "may trụ", "máy may", "cào bơi" }),
        new Entry("mc-go-mui-giay", "Máy gò mũi giày chuyên dụng", "giày da", 3000000L, "12 tháng", "Gò ôm phom mũi giày tây, giày nữ, chỉnh nhiệt chuẩn không nhăn da.", new String[] { "gò mũi", "go mui", "giày da", "giay da", "mũi giày", "máy gò" }),
        new Entry("mc-chat-da", "Máy chặt da thủy lực 20 tấn", "chặt", 5000000L, "12 tháng", "Chuyên chặt rập giày da, ba lô, túi xách, dây nịt, lực ép ổn định, tiết kiệm điện.", new String[] { "chặt", "chat", "chặt da", "máy chặt", "thủy lực" }),
        new Entry("mc-dap-logo", "Máy in ép logo nhiệt lên da & túi xách", "dập", 3200000L, "12 tháng", "In nhũ vàng/bạc và dập nổi/lún logo thương hiệu lên da bò, ví, ba lô, túi xách.", new String[] { "in logo", "máy in logo", "dập logo", "ép logo", "dap", "ép nhiệt" }),
        new Entry("mc-may-giay-da", "Máy may 1 kim cào bơi chân vịt bước may giày da", "giày da", 6800000L, "12 tháng", "Chuyên may quai giày da, đường chỉ dày dặn, mô tơ liền trục chạy êm.", new String[] { "máy may giày", "may giay da", "chân vịt bước", "cào bơi", "máy may" }),
        new Entry("mc-go-got-giay", "Máy gò gót giày nóng lạnh", "giày da", 2000000L, "12 tháng", "Định hình gót giày nhanh, ép sát đế, phù hợp xưởng giày da vừa và nhỏ.", new String[] { "gò gót", "go got", "gót giày", "giay" }),
        new Entry("mc-lang-da", "Máy lạng mép da công nghiệp", "ba lô", 5600000L, "12 tháng", "Lạng mỏng mép da trước khi gập viền may túi xách, ví da và quai giày.", new String[] { "lạng da", "lang da", "bào da", "mép da", "ba lô", "giày da" }),
        new Entry("mc-mai-de-giay", "Máy mài đế giày công nghiệp", "giày da", 3500000L, "12 tháng", "Mài nhám bề mặt đế cao su/da giúp bám keo siêu chắc, có hút bụi.", new String[] { "mài đế", "mai de", "mài giày", "đế giày" }),
        new Entry("mc-lan-keo", "Máy lăn keo sữa / keo vàng", "giày da", 4200000L, "12 tháng", "Lăn keo đều mặt da giày, dây nịt và quai ba lô, không hao keo.", new String[] { "lăn keo", "lan keo", "bôi keo", "quét keo" }),
        new Entry("mc-ep-day-nit", "Máy dập lỗ & ép viền dây nịt", "dây nịt", 4800000L, "12 tháng", "Dập hàng loạt lỗ dây nịt, bo viền dây da sắc nét, thay khuôn nhanh.", new String[] { "dây nịt", "day nit", "thắt lưng", "đục lỗ", "dập" }),
        new Entry("mc-in-nhiet", "Máy in nhiệt đơn hàng Bluetooth 80mm / 100x150mm", "in nhiệt", 1450000L, "12 tháng", "In phiếu bán hàng & tem vận chuyển không cần mực, kết nối Bluetooth không dây.", new String[] { "in nhiệt", "in nhiet", "máy in", "bluetooth", "xprinter" })
    };

    private NativeMachineCatalog() {}

    /** Returns null when the prompt is not a catalogue lookup/combo request. */
    public static String answer(String rawQuery) {
        if (rawQuery == null || rawQuery.trim().isEmpty()) return null;
        String normalized = normalize(rawQuery);
        if (containsAny(normalized, "sua ", "cap nhat ", "them ", "xoa ", "nhap ",
                "dieu chinh ", "tang ", "giam ", "tao don", "lap don", "chot don")) {
            return null;
        }
        if (normalized.contains("combo") || normalized.contains("bang gia may")) {
            return combo(normalized);
        }
        boolean explicitMachineRequest = normalized.startsWith("may ")
                || normalized.contains("tim may")
                || normalized.contains("mua may")
                || normalized.contains("can may")
                || normalized.contains("gia may")
                || normalized.contains("bao gia")
                || normalized.contains("danh muc may")
                || normalized.contains("thiet bi may");
        if (!explicitMachineRequest) return null;
        List<Entry> hits = search(rawQuery);
        if (hits.isEmpty()) return null;
        StringBuilder out = new StringBuilder();
        for (Entry item : hits) {
            if (out.length() > 0) out.append("\n");
            out.append("• ").append(item.name).append(": ").append(formatMoney(item.price));
        }
        return out.toString();
    }

    public static int count() {
        return ITEMS.length;
    }

    public static List<String> matchingNames(String rawQuery) {
        List<String> names = new ArrayList<>();
        for (Entry item : search(rawQuery)) names.add(item.name);
        return names;
    }

    public static String combo(String normalizedQuery) {
        List<Entry> selected = new ArrayList<>();
        String heading;
        boolean includeDescriptions = false;
        boolean includeTotal = false;
        boolean includeCategories = true;
        if (normalizedQuery.contains("giay")) {
            heading = "Gợi ý Combo Xưởng Giày Da (dữ liệu nội bộ, không tốn API Key):";
            for (Entry item : ITEMS) {
                if ("giày da".equals(item.category) || "chặt".equals(item.category)) selected.add(item);
            }
            includeDescriptions = true;
            includeTotal = true;
            includeCategories = false;
        } else if (normalizedQuery.contains("day nit") || normalizedQuery.contains("that lung")) {
            heading = "Gợi ý Combo Làm Dây Nịt / Ví Da:";
            includeCategories = false;
            for (Entry item : ITEMS) {
                if ("dây nịt".equals(item.category) || "chặt".equals(item.category) || "dập".equals(item.category)) selected.add(item);
            }
        } else if (normalizedQuery.contains("ba lo") || normalizedQuery.contains("balo") || normalizedQuery.contains("tui")) {
            heading = "Gợi ý Combo Xưởng Ba Lô / Túi Xách:";
            includeCategories = false;
            for (Entry item : ITEMS) {
                if ("ba lô".equals(item.category) || "chặt".equals(item.category) || "in nhiệt".equals(item.category)) selected.add(item);
            }
        } else {
            heading = "Danh mục máy có sẵn tại VĨ LƯƠNG BUSINESS:";
            for (Entry item : ITEMS) selected.add(item);
        }

        StringBuilder out = new StringBuilder(heading);
        long total = 0L;
        for (Entry item : selected) {
            out.append("\n• ").append(item.name);
            if (includeCategories) out.append(" (").append(item.category).append(")");
            out.append(": ").append(formatMoney(item.price));
            if (includeDescriptions) out.append(" (").append(item.description).append(")");
            total += item.price;
        }
        if (includeTotal) {
            out.append("\n→ Tổng combo tham khảo: ").append(formatMoney(total))
                    .append(" (bảo hành 12 tháng).");
        }
        return out.toString();
    }

    private static List<Entry> search(String rawQuery) {
        String normalized = normalize(rawQuery);
        List<Entry> hits = new ArrayList<>();
        for (Entry item : ITEMS) {
            boolean match = normalized.contains(normalize(item.category));
            if (!match) {
                for (String keyword : item.keywords) {
                    if (normalized.contains(normalize(keyword))) {
                        match = true;
                        break;
                    }
                }
            }
            if (match) hits.add(item);
        }
        return hits;
    }

    private static boolean containsAny(String value, String... terms) {
        for (String term : terms) if (value.contains(term)) return true;
        return false;
    }

    private static String normalize(String value) {
        String lower = value.toLowerCase(Locale.ROOT).replace('đ', 'd');
        return Normalizer.normalize(lower, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replaceAll("\\s+", " ")
                .trim();
    }

    private static String formatMoney(long value) {
        return NumberFormat.getIntegerInstance(new Locale("vi", "VN")).format(value) + " đ";
    }
}
