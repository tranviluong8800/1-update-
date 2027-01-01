package com.viluong.ai.business;

import java.util.List;

/** Regression checks for Native catalogue parity and the existing combo definitions. */
public final class NativeMachineCatalogTest {
    private static void contains(String expected, String actual, String message) {
        if (actual == null || !actual.contains(expected)) {
            throw new AssertionError(message + ": missing [" + expected + "] in [" + actual + "]");
        }
    }

    public static void main(String[] args) {
        if (NativeMachineCatalog.count() != 11) {
            throw new AssertionError("Native catalogue item count must match the 11 existing React entries.");
        }
        List<String> shoe = NativeMachineCatalog.matchingNames("máy may giày da");
        if (shoe.size() != 7) throw new AssertionError("Expected seven matching shoe/leather machines, got " + shoe.size());
        contains("Máy chặt da thủy lực 20 tấn", NativeMachineCatalog.answer("máy chặt da"), "Catalog search");
        contains("Máy gò mũi giày chuyên dụng", NativeMachineCatalog.answer("Tìm máy gò mũi giày"), "Explicit product lookup");
        contains("3.000.000 đ", NativeMachineCatalog.answer("máy gò mũi giày"), "Catalog price formatting");
        if (NativeMachineCatalog.answer("Anh đang làm giày da, giúp anh soạn tin nhắn") != null) {
            throw new AssertionError("A business conversation that only mentions a product category must not be intercepted.");
        }
        if (NativeMachineCatalog.answer("Cách may giày da như thế nào?") != null) {
            throw new AssertionError("A sewing-method question must stay on the existing assistant route.");
        }
        if (NativeMachineCatalog.answer("Cập nhật giá máy chặt da") != null) {
            throw new AssertionError("A request to update product pricing must never be intercepted as a catalogue lookup.");
        }
        if (NativeMachineCatalog.answer("Thêm combo máy vào kho") != null) {
            throw new AssertionError("A command that may mutate inventory must stay on the existing assistant route.");
        }

        String shoeCombo = NativeMachineCatalog.answer("Gợi ý combo xưởng giày da");
        contains("Gợi ý Combo Xưởng Giày Da", shoeCombo, "Shoe combo heading");
        contains("24.500.000 đ", shoeCombo, "Shoe combo total");
        contains("Máy gò mũi giày chuyên dụng: 3.000.000 đ (Gò ôm phom", shoeCombo, "Shoe combo item formatting");
        String beltCombo = NativeMachineCatalog.answer("Combo dây nịt");
        contains("Gợi ý Combo Làm Dây Nịt / Ví Da", beltCombo, "Belt combo heading");
        contains("Máy dập lỗ & ép viền dây nịt: 4.800.000 đ", beltCombo, "Belt combo item formatting");
        String bagCombo = NativeMachineCatalog.answer("Combo ba lô túi xách");
        contains("Gợi ý Combo Xưởng Ba Lô / Túi Xách", bagCombo, "Bag combo heading");
        contains("Máy may trụ 1 kim cào bơi may ba lô túi xách: 7.500.000 đ", bagCombo, "Bag combo item formatting");
        if (bagCombo.contains("Tổng combo tham khảo")) {
            throw new AssertionError("The existing backpack combo does not append a total line.");
        }
        if (NativeMachineCatalog.answer("Gọi điện cho khách") != null) {
            throw new AssertionError("Unrelated commands must stay on the existing assistant route.");
        }
        System.out.println("Native machine catalogue: 11 items and 11 checks passed.");
    }
}
