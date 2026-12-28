package com.viluong.ai.business;

import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URL;
import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Native-first intent resolver for the existing Assistant Mini Browser action contract. */
public final class NativeBrowserCommandRouter {
    private static final Pattern DOMAIN = Pattern.compile("(?i)^(?:https?://)?([a-z0-9-]+(?:\\.[a-z0-9-]+)+(?:/[^\\s]*)?)$");
    private static final Pattern PRICE = Pattern.compile("(?i)([0-9][0-9.,]*)\\s*(trieu|tr|cu|nghin|ngan|k|dong|vnd|d)?");
    private static final String[] EXCLUDED = {
        "don hang", "tao don", "len don", "xoa don", "doanh thu", "loi nhuan",
        "so quy", "cong no", "ton kho", "khach hang", "thong bao", "chuyen khoan",
        "so du", "chi duong", "dan duong", "duong di", "gan day", "thoi tiet",
        "nhac nho", "lich hen", "goi dien", "goi cho", "nhan tin", "bat nhac",
        "mo nhac", "phat nhac", "mo bai", "hat bai", "tat nhac", "dung nhac"
    };

    private NativeBrowserCommandRouter() {}

    private static String norm(String value) {
        if (value == null) return "";
        String result = Normalizer.normalize(value.trim().toLowerCase(Locale.ROOT), Normalizer.Form.NFD)
            .replaceAll("\\p{M}+", "").replace('đ', 'd');
        return result.replaceAll("\\s+", " ").trim();
    }

    private static JSONObject action(String type, String speech, String label) throws Exception {
        JSONObject value = new JSONObject();
        value.put("type", type);
        value.put("speechReply", speech);
        value.put("actionLabel", label);
        return value;
    }

    private static String cleanQuery(String raw) {
        String q = raw == null ? "" : raw.trim();
        q = q.replaceFirst(
            "(?i)^(?:ok\\s+trợ\\s+lý|ok\\s+tro\\s+ly|hey\\s+vĩ\\s+lương|hey\\s+vi\\s+luong|trợ\\s+lý\\s+ơi|tro\\s+ly\\s+oi|em\\s+ơi|vi\\s+luong)[,\\s]*", ""
        );
        q = q.replaceFirst(
            "(?i)^(?:hãy|hay|vui lòng|vui long|làm ơn|lam on)?\\s*(?:tìm kiếm|tim kiem|tìm giúp anh|tim giup anh|tìm giùm anh|tim gium anh|tìm giúp em|tim giup em|tìm giúp tôi|tim giup toi|tìm giúp|tim giup|tìm giùm|tim gium|tìm hiểu|tim hieu|tra cứu|tra cuu|so sánh giá|so sanh gia|tìm xem|tim xem|tìm|tim|search|kiếm|kiem)\\s+", ""
        );
        q = q.replaceFirst(
            "(?i)^(?:những nơi bán|nhung noi ban|nơi bán|noi ban|chỗ bán|cho ban|cửa hàng bán|cua hang ban|shop bán|shop ban|website bán|website ban|trang web bán|trang web ban|web bán|web ban|mua|xem)\\s+", ""
        );
        q = q.replaceFirst(
            "(?i)\\s+(?:trên|tren|ở|o|tại|tai)\\s+(?:shopee|lazada|tiktok\\s*shop|tiktok|sendo|youtube|google|tiki|chợ\\s*tốt|cho\\s*tot|web|website|mạng|mang|các\\s*sàn|cac\\s*san)$", ""
        );
        q = q.replaceFirst(
            "(?i)\\s+(?:cho anh lương|cho anh|cho em|cho tôi|cho mình|giúp anh|giúp em|giúp tôi|nhé|nha|đi|với)$", ""
        );
        return q.replaceAll("[?.!,]+$", "").trim();
    }

    private static String detectSource(String normalized, JSONArray customSources) {
        if (normalized.contains("shopee")) return "shopee";
        if (normalized.contains("lazada")) return "lazada";
        if (normalized.contains("tiktok shop") || normalized.contains("tiktok")) return "tiktok";
        if (normalized.contains("tiki")) return "tiki";
        if (normalized.contains("sendo")) return "sendo";
        if (normalized.contains("youtube")) return "youtube";
        if (normalized.contains("google") || normalized.contains("web") || normalized.contains("website")) return "web";
        if (customSources != null) {
            for (int i = 0; i < customSources.length(); i++) {
                JSONObject source = customSources.optJSONObject(i);
                if (source == null || !source.optBoolean("enabled", true)) continue;
                String id = source.optString("id", "");
                String name = norm(source.optString("name", ""));
                String domain = norm(source.optString("domain", ""));
                if (!id.startsWith("custom:")) continue;
                if ((!name.isEmpty() && normalized.contains(name)) || (!domain.isEmpty() && normalized.contains(domain))) return id;
            }
        }
        return null;
    }

    private static double money(String raw, String unit) {
        if (raw == null) return 0;
        String cleaned = raw.replace(".", "").replace(",", ".").trim();
        try {
            double value = Double.parseDouble(cleaned);
            String u = unit == null ? "" : norm(unit);
            if (u.startsWith("tr") || u.equals("cu")) value *= 1_000_000d;
            else if (u.equals("k") || u.startsWith("ngh") || u.startsWith("ngan")) value *= 1_000d;
            else if (value < 1000 && !raw.contains(".")) value *= 1000d;
            return value;
        } catch (Exception ignored) { return 0; }
    }

    private static JSONObject parseFilters(String raw) throws Exception {
        String n = norm(raw);
        JSONObject filters = new JSONObject();
        String sort = "relevance";
        if (n.contains("re nhat") || n.contains("gia thap") || n.contains("gia re")) sort = "price_asc";
        else if (n.contains("dat nhat") || n.contains("gia cao")) sort = "price_desc";
        else if (n.contains("ban chay")) sort = "sales";
        filters.put("sort", sort);
        filters.put("mallOnly", n.contains("chinh hang") || n.contains("mall"));
        Matcher range = Pattern.compile("(?i)(?:tu|khoang)\\s+([0-9][0-9.,]*)\\s*(trieu|tr|cu|nghin|ngan|k|dong|vnd|d)?\\s*(?:den|toi|-)\\s*([0-9][0-9.,]*)\\s*(trieu|tr|cu|nghin|ngan|k|dong|vnd|d)?").matcher(n);
        if (range.find()) {
            String rightUnit = range.group(4);
            filters.put("minPrice", money(range.group(1), range.group(2) == null ? rightUnit : range.group(2)));
            filters.put("maxPrice", money(range.group(3), rightUnit));
        } else {
            Matcher under = Pattern.compile("(?i)(?:duoi|khong qua|toi da)\\s+([0-9][0-9.,]*)\\s*(trieu|tr|cu|nghin|ngan|k|dong|vnd|d)?").matcher(n);
            Matcher above = Pattern.compile("(?i)(?:tren|tu|toi thieu)\\s+([0-9][0-9.,]*)\\s*(trieu|tr|cu|nghin|ngan|k|dong|vnd|d)?").matcher(n);
            if (under.find()) filters.put("maxPrice", money(under.group(1), under.group(2)));
            if (above.find()) filters.put("minPrice", money(above.group(1), above.group(2)));
        }
        return filters;
    }

    private static boolean hasFilter(JSONObject filters) {
        return !"relevance".equals(filters.optString("sort", "relevance"))
            || filters.optDouble("minPrice", 0) > 0 || filters.optDouble("maxPrice", 0) > 0;
    }

    private static Integer resultIndex(String n) {
        String[][] words = {{"dau tien","thu nhat","thu 1","so 1"},{"thu hai","thu 2","so 2"},{"thu ba","thu 3","so 3"},{"thu tu","thu 4","so 4"},{"thu nam","thu 5","so 5"}};
        for (int i = 0; i < words.length; i++) for (String word : words[i]) if (n.contains(word)) return i;
        Matcher m = Pattern.compile("(?:ket qua|san pham|link|trang|video)\\s*(?:so|thu)?\\s*(\\d+)").matcher(n);
        if (m.find()) {
            try { int index = Integer.parseInt(m.group(1)) - 1; if (index >= 0 && index < 20) return index; }
            catch (Exception ignored) {}
        }
        return null;
    }

    private static String safeUrl(String raw) {
        if (raw == null || raw.trim().isEmpty()) return "";
        String candidate = raw.trim();
        if (!candidate.matches("(?i)^https?://.*")) candidate = "https://" + candidate;
        try {
            URL url = new URL(candidate);
            String scheme = url.getProtocol().toLowerCase(Locale.ROOT);
            String host = url.getHost();
            if (!("http".equals(scheme) || "https".equals(scheme)) || host == null || host.isEmpty()) return "";
            return url.toString();
        } catch (Exception ignored) { return ""; }
    }

    private static boolean excluded(String n) {
        for (String keyword : EXCLUDED) if (n.contains(keyword)) return true;
        return false;
    }

    public static JSONObject resolve(String rawText, boolean browserOpen, String currentQuery,
                                      String currentSource, JSONArray customSources) {
        String raw = rawText == null ? "" : rawText.trim();
        if (raw.isEmpty()) return null;
        String n = norm(raw);
        try {
            String direct = safeUrl(raw);
            if (!direct.isEmpty() && (raw.matches("(?i)^https?://.*") || DOMAIN.matcher(raw).matches())) {
                String host = Uri.parse(direct).getHost();
                JSONObject out = action("open_url", "Đang mở trang " + host + " ngay trong trình duyệt trợ lý.", "Mở " + host);
                out.put("url", direct); out.put("label", host);
                return out;
            }
            Matcher openDomain = Pattern.compile("(?i)^(?:mo|vao|truy cap)\\s+(?:trang web\\s+|website\\s+|trang\\s+|web\\s+)?([a-z0-9-]+(?:\\.[a-z0-9-]+)+(?:/[^\\s]*)?)$").matcher(raw);
            if (openDomain.matches()) {
                String url = safeUrl(openDomain.group(1));
                if (!url.isEmpty()) {
                    String host = Uri.parse(url).getHost();
                    JSONObject out = action("open_url", "Đang mở " + host + " trong trình duyệt nội bộ.", "Mở " + host);
                    out.put("url", url); out.put("label", host);
                    return out;
                }
            }

            if (browserOpen) {
                if (n.equals("dong trinh duyet") || n.equals("tat trinh duyet") || n.equals("an trinh duyet") || n.contains("dong cua so tim kiem"))
                    return action("close_browser", "Đã đóng trình duyệt thu nhỏ.", "Đóng trình duyệt");
                if (n.equals("quay lai") || n.contains("quay lai ket qua") || n.contains("trang truoc") || n.equals("lui lai"))
                    return action("go_back", "Đang quay lại trang trước.", "Quay lại");
                if (n.equals("tien toi") || n.equals("trang sau") || n.equals("di tiep"))
                    return action("go_forward", "Đang tiến tới trang sau.", "Tiến tới");
                if (n.equals("tai lai") || n.contains("tai lai trang") || n.equals("lam moi"))
                    return action("reload", "Đang tải lại trang hiện tại.", "Tải lại");
                if (n.equals("ve trang chu") || n.equals("trang chu trinh duyet"))
                    return action("go_home", "Đã đưa trình duyệt về trang chủ.", "Trang chủ");
                if ((n.startsWith("mo ") || n.startsWith("xem ") || n.startsWith("chon "))
                    && (n.contains("ket qua") || n.contains("san pham") || n.contains("link") || n.contains("video") || n.contains("dau tien") || n.contains("thu "))) {
                    Integer index = resultIndex(n);
                    if (index != null) {
                        JSONObject out = action("open_result", "Đang mở kết quả số " + (index + 1) + " cho anh.", "Mở kết quả #" + (index + 1));
                        out.put("index", index);
                        return out;
                    }
                }
                if (n.contains("so sanh gia") || n.contains("so sanh giua cac san") || n.contains("so sanh cac san")) {
                    String query = cleanQuery(raw);
                    if (query.isEmpty() || query.equals("san pham") || query.equals("cac san") || query.equals("gia")) query = currentQuery == null ? "" : currentQuery;
                    JSONObject out = action("compare_platforms", "Đang mở bảng đối chiếu nhanh đa sàn cho anh.", "So sánh đa sàn");
                    if (!query.isEmpty()) out.put("query", query);
                    return out;
                }
                if (n.contains("tim them website khac") || n.contains("xem them website") || n.contains("trang web khac"))
                    return switchAction("web", "Đang chuyển sang tab Web để xem thêm website khác.", "Chuyển tab Web");
                if (n.startsWith("chuyen sang ") || n.startsWith("sang tab ") || n.startsWith("mo tab ") || n.startsWith("xem ben ") || n.startsWith("xem tren ") || n.startsWith("doi sang ")) {
                    String source = detectSource(n, customSources);
                    if (source != null) return switchAction(source, "Đang chuyển sang tab " + sourceLabel(source, customSources) + " với từ khóa hiện tại.", "Tab " + sourceLabel(source, customSources));
                }
                if ((n.contains("chinh hang") || n.contains("mall")) && raw.split("\\s+").length <= 8 && !n.startsWith("tim ")) {
                    boolean enabled = !(n.contains("tat ") || n.contains("bo "));
                    JSONObject out = action("toggle_mall", enabled
                        ? "Đã bật lọc chỉ xem hàng chính hãng Mall trên các sàn hỗ trợ."
                        : "Đã tắt bộ lọc hàng chính hãng Mall và cập nhật lại link tìm kiếm.", enabled ? "Chỉ xem Mall" : "Tắt lọc Mall");
                    out.put("mallOnly", enabled);
                    return out;
                }
                JSONObject filters = parseFilters(raw);
                if (hasFilter(filters) && (n.startsWith("loc ") || n.startsWith("sap xep") || n.startsWith("gia ")
                    || n.startsWith("duoi ") || n.startsWith("tren ") || n.startsWith("tu ") || n.startsWith("re nhat")
                    || n.startsWith("ban chay") || raw.split("\\s+").length <= 6)) {
                    JSONObject out = action("filter_price", "Đã áp dụng bộ lọc và tải lại nguồn tìm kiếm cho anh.", "Lọc kết quả");
                    if (filters.has("minPrice")) out.put("minPrice", filters.getDouble("minPrice"));
                    if (filters.has("maxPrice")) out.put("maxPrice", filters.getDouble("maxPrice"));
                    if (!"relevance".equals(filters.optString("sort", "relevance"))) out.put("sort", filters.getString("sort"));
                    return out;
                }
                if (n.contains("dep hon") || n.contains("chat luong hon") || n.contains("cao cap hon")) {
                    String term = n.contains("cao cap") ? "cao cấp" : n.contains("chat luong") ? "chất lượng tốt" : "đẹp cao cấp";
                    JSONObject out = action("refine_query", "Đang mở rộng tìm kiếm thêm tiêu chí \"" + term + "\" cho anh.", "Thêm \"" + term + "\"");
                    out.put("appendTerms", term); return out;
                }
                Matcher add = Pattern.compile("(?i)^(?:them tu khoa|bo sung)\\s+(.+)$").matcher(raw);
                if (add.matches()) {
                    String term = add.group(1).trim();
                    JSONObject out = action("refine_query", "Đang tìm lại kèm từ khóa \"" + term + "\".", "Thêm \"" + term + "\"");
                    out.put("appendTerms", term); return out;
                }
            }

            if (excluded(n)) return null;
            if (n.equals("mo trinh duyet") || n.equals("trinh duyet web") || n.equals("mo trinh duyet web") || n.equals("trung tam tim kiem"))
                return switchAction("all", "Đã mở trình duyệt web thu nhỏ ngay trong tab Trợ lý.", "Mở trình duyệt");

            if (n.contains("so sanh gia")) {
                String query = cleanQuery(raw);
                if (!query.isEmpty()) {
                    JSONObject filters = parseFilters(raw);
                    JSONObject out = searchAction(query, "all", filters, "Đang mở tìm kiếm đa sàn cho \"" + query + "\" để anh đối chiếu trực tiếp giữa các sàn.", "Tìm đa sàn: " + query, false);
                    return out;
                }
                JSONObject out = action("compare_platforms", "Đang mở trung tâm đối chiếu giá đa sàn. Anh nhập hoặc đọc tên sản phẩm muốn so sánh nhé.", "So sánh đa sàn");
                if (currentQuery != null && !currentQuery.isEmpty()) out.put("query", currentQuery);
                return out;
            }

            String source = detectSource(n, customSources);
            boolean wantsRead = n.startsWith("doc ") && (n.contains("tin") || n.contains("ket qua") || n.contains("thong tin"));
            boolean startsSearch = n.matches("^(?:ok tro ly[, ]+|hey vi luong[, ]+)?(?:hay |vui long )?(?:tim kiem|tim giup|tim gium|tim xem|tim |tra cuu|tra ket qua|xem ket qua|search |kiem ).+");
            boolean shopping = n.contains("noi ban") || n.contains("cho ban") || n.contains("cua hang ban")
                || n.contains("shop ban") || n.contains("website ban") || n.contains("trang web ban")
                || n.contains("web ban") || n.contains("mua o dau") || (source != null && (startsSearch || n.contains("mua ") || n.contains("xem ")));
            if (startsSearch || shopping || wantsRead) {
                JSONObject filters = parseFilters(raw);
                String query = cleanQuery(raw);
                if (query.length() < 2) return null;
                boolean informational = source == null && !shopping && (n.contains("tin tuc") || n.contains("gia vang")
                    || n.contains("ty gia") || n.contains("gia usd") || n.contains("thoi su") || n.contains("bong da")
                    || n.contains("lich thi dau") || n.contains("la gi") || n.contains("cach lam") || n.contains("huong dan"));
                String target = source != null ? source : (informational ? "web" : "all");
                return searchAction(query, target, filters,
                    informational ? "Đang tra cứu Web cho \"" + query + "\"." : "Đang tìm \"" + query + "\" trên " + sourceLabel(target, customSources) + ".",
                    "Tìm \"" + query + "\" · " + sourceLabel(target, customSources), wantsRead);
            }
        } catch (Throwable ignored) { }
        return null;
    }

    private static JSONObject switchAction(String source, String speech, String label) throws Exception {
        JSONObject out = action("switch_source", speech, label);
        out.put("source", source);
        return out;
    }

    private static JSONObject searchAction(String query, String source, JSONObject filters,
                                           String speech, String label, boolean autoSpeak) throws Exception {
        JSONObject out = action("search", speech, label);
        out.put("query", query);
        out.put("source", source);
        out.put("filters", filters == null ? new JSONObject() : filters);
        if (autoSpeak) out.put("autoSpeak", true);
        return out;
    }

    private static String sourceLabel(String source, JSONArray customSources) {
        if (source != null && source.startsWith("custom:") && customSources != null) {
            for (int i = 0; i < customSources.length(); i++) {
                JSONObject item = customSources.optJSONObject(i);
                if (item != null && source.equals(item.optString("id", ""))) return item.optString("name", "Nguồn mở rộng");
            }
        }
        switch (source == null ? "" : source) {
            case "shopee": return "Shopee";
            case "lazada": return "Lazada";
            case "tiktok": return "TikTok Shop";
            case "tiki": return "Tiki";
            case "sendo": return "Sendo";
            case "youtube": return "YouTube";
            case "web": return "Web";
            default: return "đa sàn";
        }
    }
}
