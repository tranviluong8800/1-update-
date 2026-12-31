package com.viluong.ai.business;

/** Dependency-free arithmetic parser regression tests for the Native Data Guard workflow. */
public final class NativeOfflineMathSolverTest {
    private static void expectContains(String expected, String input) {
        String result = NativeOfflineMathSolver.solve(input);
        if (result == null || !result.contains(expected)) {
            throw new AssertionError("Expected [" + expected + "] for [" + input + "] but got [" + result + "]");
        }
    }

    private static void expectNull(String input) {
        String result = NativeOfflineMathSolver.solve(input);
        if (result != null) throw new AssertionError("Expected no math result for [" + input + "] but got [" + result + "]");
    }

    public static void main(String[] args) {
        expectContains("= 300.", "Tính giúp 100 + 200");
        expectContains("= 5.015.", "5000 cộng 15");
        expectContains("= 750.", "1000 trừ 250");
        expectContains("= 60.", "20 nhân 3");
        expectContains("= 25.", "100 chia 4");
        expectContains("= 300.", "(100 + 50) nhân 2");
        expectContains("= 160.", "100 + (20 * 3)");
        expectContains("= 10.", "4 + 2 * 3");
        expectContains("= 4.", "2,5 + 1,5 bằng mấy?");
        expectContains("= -5.", "-2 - 3");
        expectNull("100 chia 0");
        expectNull("10 / (2 - 2)");
        expectNull("2 + (3 * 4");
        expectNull("Mở YouTube phát nhạc");
        expectNull("Cập nhật doanh thu hôm nay");
        System.out.println("Native offline math solver: 15 cases passed.");
    }
}
