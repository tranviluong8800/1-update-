package com.viluong.ai.business;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Pure-Java implementation of the existing offline knowledge pack ranking rules. */
public final class NativeOfflineKnowledgeMatcher {
    public static final class Entry {
        public final String question;
        public final String answer;
        public final List<String> keywords;

        public Entry(String question, String answer, List<String> keywords) {
            this.question = question == null ? "" : question;
            this.answer = answer == null ? "" : answer;
            this.keywords = keywords == null ? Collections.emptyList() : new ArrayList<>(keywords);
        }
    }

    public static final class Match {
        public final String answer;
        public final String title;
        public final double score;

        private Match(String answer, String title, double score) {
            this.answer = answer;
            this.title = title;
            this.score = score;
        }
    }

    private NativeOfflineKnowledgeMatcher() {}

    public static Match search(String rawQuery, List<Entry> entries) {
        String normalized = normalize(rawQuery);
        Set<String> queryTokens = tokens(normalized);
        if (queryTokens.size() < 2 || entries == null || entries.isEmpty()) return null;

        List<Match> matches = new ArrayList<>();
        for (Entry entry : entries) {
            if (entry == null || entry.question.trim().isEmpty() || entry.answer.trim().isEmpty()) continue;
            String question = normalize(entry.question);
            Set<String> questionTokens = tokens(question);
            List<String> keywords = new ArrayList<>();
            for (String keyword : entry.keywords) {
                String normalizedKeyword = normalize(keyword);
                if (!normalizedKeyword.isEmpty()) keywords.add(normalizedKeyword);
            }

            boolean exactQuestionMatch = normalized.equals(question) || normalized.contains(question);
            int matchedQuestionTokens = 0;
            for (String token : questionTokens) if (queryTokens.contains(token)) matchedQuestionTokens++;
            int matchedKeywordPhrases = 0;
            for (String keyword : keywords) {
                if (keyword.length() >= 4 && (normalized.contains(keyword) || keyword.contains(normalized))) {
                    matchedKeywordPhrases++;
                }
            }

            if (!exactQuestionMatch && matchedQuestionTokens < 2 && matchedKeywordPhrases == 0) continue;
            double score = exactQuestionMatch ? 20.0 : matchedQuestionTokens * 4.0;
            score += matchedKeywordPhrases * 3.0;
            if (!questionTokens.isEmpty()) score += (double) matchedQuestionTokens / questionTokens.size();
            if (score >= 9.0) matches.add(new Match(entry.answer, entry.question, score));
        }

        if (matches.isEmpty()) return null;
        matches.sort((left, right) -> Double.compare(right.score, left.score));
        Match best = matches.get(0);
        if (matches.size() > 1) {
            Match second = matches.get(1);
            if (!second.title.equals(best.title) && second.score >= best.score * 0.85) return null;
        }
        return best;
    }

    private static Set<String> tokens(String value) {
        Set<String> result = new HashSet<>();
        for (String token : value.split(" ")) if (token.length() >= 2) result.add(token);
        return result;
    }

    private static String normalize(String value) {
        if (value == null) return "";
        String normalized = Normalizer.normalize(value, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd')
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9\\s]", " ")
                .replaceAll("\\s+", " ")
                .trim();
        return normalized;
    }
}
