package unit4.collectionsLib;

import java.util.ArrayList;
import java.util.List;

/**
 * if / for / while שנסגרים מיד ב-";" — למשל  if (x > 0);  או  for (int i = 0; i < n; i++);
 * הקוד מתקמפל ורץ, אבל התנאי / הלולאה ריקים: השורה שאחריהם מתבצעת תמיד (או רק פעם אחת, אחרי הלולאה). טעות נפוצה של תלמידים,
 * שקשה לראות. מוצאים אותה בקוד המקור (Java ו-C#), והחלון מתריע עליה מההתחלה (Viewer — הפס הצהוב, והסימון ליד מספר השורה).
 * do { ... } while (תנאי);  — לא אזהרה.
 */
final class EmptyBody {
    private EmptyBody() {}

    static final class Warn {
        final int line;        // מ-1 — השורה של ה-";"
        final String word;     // if / for / while / foreach

        Warn(int line, String word) {
            this.line = line;
            this.word = word;
        }

        boolean loop() {
            return !word.equals("if");
        }

        /** המשפט של האזהרה (בלי מספר השורה) */
        String text() {
            String w = "‪" + word + " (...)‬";
            if (word.equals("if"))
                return "יש ; מיד אחרי " + w + " — התנאי נגמר שם, ומה שאחריו מתבצע תמיד. אם זו לא הכוונה — מוחקים את ה-;";
            if (word.equals("while"))
                return "יש ; מיד אחרי " + w + " — הלולאה ריקה (ואם התנאי נכון, היא לא נגמרת). אם זו לא הכוונה — מוחקים את ה-;";
            return "יש ; מיד אחרי " + w + " — הלולאה ריקה, ומה שאחריה מתבצע רק פעם אחת. אם זו לא הכוונה — מוחקים את ה-;";
        }
    }

    private static final class Tok {
        final String text;
        final int line;

        Tok(String text, int line) {
            this.text = text;
            this.line = line;
        }
    }

    static List<Warn> find(List<String> lines) {
        return lines == null ? new ArrayList<Warn>() : find(String.join("\n", lines));
    }

    static List<Warn> find(String src) {
        List<Warn> out = new ArrayList<Warn>();
        if (src == null) return out;
        List<Tok> t = tokens(src);
        for (int i = 0; i + 2 < t.size(); i++) {
            String w = t.get(i).text;
            if (!(w.equals("if") || w.equals("for") || w.equals("while") || w.equals("foreach"))) continue;
            if (!t.get(i + 1).text.equals("(")) continue;
            int depth = 0, j = i + 1;
            for (; j < t.size(); j++) {
                String s = t.get(j).text;
                if (s.equals("(")) depth++;
                else if (s.equals(")") && --depth == 0) break;
            }
            if (j + 1 >= t.size() || !t.get(j + 1).text.equals(";")) continue;
            if (w.equals("while") && doWhile(t, i)) continue;
            out.add(new Warn(t.get(j + 1).line, w));
        }
        return out;
    }

    /** ה-while שבמקום i סוגר do { ... } (או do פקודה;) */
    private static boolean doWhile(List<Tok> t, int i) {
        if (i == 0) return false;
        String prev = t.get(i - 1).text;
        if (prev.equals("}")) {
            int depth = 0;
            for (int k = i - 1; k >= 0; k--) {
                String s = t.get(k).text;
                if (s.equals("}")) depth++;
                else if (s.equals("{") && --depth == 0) return k > 0 && t.get(k - 1).text.equals("do");
            }
            return false;
        }
        if (prev.equals(";")) {   // do x++; while (x < 5);
            int depth = 0;
            for (int k = i - 2; k >= 0; k--) {
                String s = t.get(k).text;
                if (s.equals(")")) depth++;
                else if (s.equals("(")) depth--;
                else if (depth == 0 && (s.equals(";") || s.equals("{") || s.equals("}"))) return k + 1 < i && t.get(k + 1).text.equals("do");
                else if (depth == 0 && s.equals("do")) return true;
            }
        }
        return false;
    }

    /** מילים וסימנים, בלי מחרוזות, תווים והערות */
    private static List<Tok> tokens(String s) {
        List<Tok> out = new ArrayList<Tok>();
        int n = s.length(), line = 1;
        for (int i = 0; i < n; ) {
            char c = s.charAt(i);
            if (c == '\n') { line++; i++; continue; }
            if (Character.isWhitespace(c)) { i++; continue; }
            if (c == '/' && i + 1 < n && s.charAt(i + 1) == '/') {
                while (i < n && s.charAt(i) != '\n') i++;
                continue;
            }
            if (c == '/' && i + 1 < n && s.charAt(i + 1) == '*') {
                i += 2;
                while (i < n && !(s.charAt(i) == '*' && i + 1 < n && s.charAt(i + 1) == '/')) {
                    if (s.charAt(i) == '\n') line++;
                    i++;
                }
                i += 2;
                continue;
            }
            if (c == '@' && i + 1 < n && s.charAt(i + 1) == '"') {   // C#: @"..." — "" הוא מירכאות בתוך המחרוזת
                i += 2;
                while (i < n) {
                    if (s.charAt(i) == '"') {
                        if (i + 1 < n && s.charAt(i + 1) == '"') { i += 2; continue; }
                        break;
                    }
                    if (s.charAt(i) == '\n') line++;
                    i++;
                }
                i++;
                out.add(new Tok("\"\"", line));
                continue;
            }
            if (c == '"' || c == '\'') {
                char q = c;
                i++;
                while (i < n && s.charAt(i) != q && s.charAt(i) != '\n') i += s.charAt(i) == '\\' ? 2 : 1;
                i++;
                out.add(new Tok("\"\"", line));
                continue;
            }
            if (Character.isJavaIdentifierStart(c)) {
                int st = i;
                while (i < n && Character.isJavaIdentifierPart(s.charAt(i))) i++;
                out.add(new Tok(s.substring(st, i), line));
                continue;
            }
            out.add(new Tok(String.valueOf(c), line));
            i++;
        }
        return out;
    }
}
