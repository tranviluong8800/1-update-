package com.viluong.ai.business;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** Regression tests for the installed-pack search and ambiguity rules. */
public final class NativeOfflineKnowledgeMatcherTest {
    private static void expect(String expected, String query, List<NativeOfflineKnowledgeMatcher.Entry> entries) {
        NativeOfflineKnowledgeMatcher.Match result = NativeOfflineKnowledgeMatcher.search(query, entries);
        if (result == null || !expected.equals(result.answer)) {
            throw new AssertionError("Expected answer [" + expected + "] for [" + query + "] but got [" +
                    (result == null ? "null" : result.answer) + "]");
        }
    }

    private static void expectNull(String query, List<NativeOfflineKnowledgeMatcher.Entry> entries) {
        NativeOfflineKnowledgeMatcher.Match result = NativeOfflineKnowledgeMatcher.search(query, entries);
        if (result != null) throw new AssertionError("Expected no match for [" + query + "] but got [" + result.answer + "]");
    }

    public static void main(String[] args) {
        NativeOfflineKnowledgeMatcher.Entry maintenance = new NativeOfflineKnowledgeMatcher.Entry(
                "Cách bảo dưỡng máy may công nghiệp?",
                "Vệ sinh ổ chao, tra dầu đúng điểm và kiểm tra dây curoa.",
                Arrays.asList("bảo dưỡng máy may", "vệ sinh máy", "tra dầu")
        );
        NativeOfflineKnowledgeMatcher.Entry cutter = new NativeOfflineKnowledgeMatcher.Entry(
                "Cách bảo trì máy chặt da thủy lực?",
                "Kiểm tra dầu thủy lực, lọc dầu và hệ thống an toàn.",
                Arrays.asList("máy chặt da", "bảo trì máy chặt")
        );
        expect(maintenance.answer, "cách bảo dưỡng máy may công nghiệp?", Collections.singletonList(maintenance));
        expect(maintenance.answer, "Hướng dẫn bảo dưỡng máy may công nghiệp", Collections.singletonList(maintenance));
        NativeOfflineKnowledgeMatcher.Match attributed = NativeOfflineKnowledgeMatcher.search(
                "Cách bảo dưỡng máy may công nghiệp?",
                Collections.singletonList(maintenance)
        );
        if (attributed == null || !maintenance.question.equals(attributed.title)) {
            throw new AssertionError("Native offline answer must retain its source question/title.");
        }
        expect(cutter.answer, "bảo trì máy chặt da thủy lực", Collections.singletonList(cutter));
        expectNull("keo", Collections.singletonList(maintenance));
        expectNull("máy", Collections.singletonList(maintenance));
        expectNull("gọi điện cho khách", Collections.singletonList(maintenance));
        expectNull("bảo dưỡng máy may công nghiệp", Arrays.asList(
                maintenance,
                new NativeOfflineKnowledgeMatcher.Entry(
                        "Quy trình bảo dưỡng máy may công nghiệp?",
                        "Một đáp án khác.",
                        Arrays.asList("bảo dưỡng máy may", "kiểm tra máy")
                )
        ));
        expectNull("bảo dưỡng máy may", Collections.emptyList());
        System.out.println("Native offline knowledge matcher: 8 cases passed.");
    }
}
