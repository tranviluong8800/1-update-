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
        contains("3.000.000 đ", NativeMachineCatalog.answer("máy gò mũi giày"), "Catalog price formatting");

        String shoeCombo = NativeMachineCatalog.answer("Gợi ý combo xưởng giày da");
        contains("Gợi ý Combo Xưởng Giày Da", shoeCombo, "Shoe combo heading");
        contains("24.500.000 đ", shoeCombo, "Shoe combo total");
        String beltCombo = NativeMachineCatalog.answer("Combo dây nịt");
        contains("Gợi ý Combo Làm Dây Nịt / Ví Da", beltCombo, "Belt combo heading");
        contains("Máy dập lỗ & ép viền dây nịt", beltCombo, "Belt combo membership");
        String bagCombo = NativeMachineCatalog.answer("Combo ba lô túi xách");
        contains("Gợi ý Combo Xưởng Ba Lô / Túi Xách", bagCombo, "Bag combo heading");
        contains("19.550.000 đ", bagCombo, "Bag combo total");
        if (NativeMachineCatalog.answer("Gọi điện cho khách") != null) {
            throw new AssertionError("Unrelated commands must stay on the existing assistant route.");
        }
        System.out.println("Native machine catalogue: 11 items and 11 checks passed.");
    }
}
