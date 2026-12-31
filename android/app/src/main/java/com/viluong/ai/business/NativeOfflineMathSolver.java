package com.viluong.ai.business;

import java.text.Normalizer;
import java.text.NumberFormat;
import java.util.Locale;

/** Small, side-effect-free arithmetic parser. It never evaluates source code. */
public final class NativeOfflineMathSolver {
    private NativeOfflineMathSolver() {}

    public static String solve(String rawText) {
        if (rawText == null || rawText.trim().isEmpty()) return null;
        String expression = normalize(rawText)
                .replaceAll("tinh\\s*(?:giup|gium|ho|cho\\s*anh)?\\s*", "")
                .replaceAll("bao nhieu|bang may|la may|\\?", "")
                .replaceAll("cong", "+")
                .replaceAll("tru", "-")
                .replaceAll("nhan|x", "*")
                .replaceAll("chia", "/")
                .replace(',', '.')
                .trim();
        if (!expression.matches("[0-9\\s+\\-*/().]+")
                || !expression.matches(".*[+\\-*/].*")) {
            return null;
        }
        try {
            Parser parser = new Parser(expression);
            double result = parser.parse();
            if (!Double.isFinite(result)) return null;
            NumberFormat numberFormat = NumberFormat.getNumberInstance(new Locale("vi", "VN"));
            numberFormat.setMaximumFractionDigits(3);
            numberFormat.setGroupingUsed(true);
            return "Kết quả phép tính " + expression + " = " + numberFormat.format(result) + ".";
        } catch (RuntimeException error) {
            return null;
        }
    }

    private static String normalize(String value) {
        String lower = value.toLowerCase(Locale.ROOT).replace('đ', 'd');
        return Normalizer.normalize(lower, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replaceAll("\\s+", " ")
                .trim();
    }

    private static final class Parser {
        private final String input;
        private int position;

        Parser(String input) {
            this.input = input;
        }

        double parse() {
            double value = parseExpression();
            skipWhitespace();
            if (position != input.length()) throw new IllegalArgumentException("Trailing input");
            return value;
        }

        private double parseExpression() {
            double value = parseTerm();
            while (true) {
                skipWhitespace();
                if (consume('+')) {
                    value += parseTerm();
                } else if (consume('-')) {
                    value -= parseTerm();
                } else {
                    return value;
                }
            }
        }

        private double parseTerm() {
            double value = parseFactor();
            while (true) {
                skipWhitespace();
                if (consume('*')) {
                    value *= parseFactor();
                } else if (consume('/')) {
                    double divisor = parseFactor();
                    if (divisor == 0.0d) throw new ArithmeticException("Division by zero");
                    value /= divisor;
                } else {
                    return value;
                }
            }
        }

        private double parseFactor() {
            skipWhitespace();
            if (consume('+')) return parseFactor();
            if (consume('-')) return -parseFactor();
            if (consume('(')) {
                double value = parseExpression();
                skipWhitespace();
                if (!consume(')')) throw new IllegalArgumentException("Missing closing parenthesis");
                return value;
            }
            return parseNumber();
        }

        private double parseNumber() {
            skipWhitespace();
            int start = position;
            boolean decimalSeen = false;
            while (position < input.length()) {
                char c = input.charAt(position);
                if (Character.isDigit(c)) {
                    position++;
                } else if (c == '.' && !decimalSeen) {
                    decimalSeen = true;
                    position++;
                } else {
                    break;
                }
            }
            if (start == position || input.substring(start, position).equals(".")) {
                throw new IllegalArgumentException("Expected number");
            }
            return Double.parseDouble(input.substring(start, position));
        }

        private void skipWhitespace() {
            while (position < input.length() && Character.isWhitespace(input.charAt(position))) position++;
        }

        private boolean consume(char expected) {
            if (position < input.length() && input.charAt(position) == expected) {
                position++;
                return true;
            }
            return false;
        }
    }
}
