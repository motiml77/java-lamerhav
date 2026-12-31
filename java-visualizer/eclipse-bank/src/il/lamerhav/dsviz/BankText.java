package il.lamerhav.dsviz;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * העימוד של נוסח שאלה במאגר — אותו עימוד בדיוק ב-Eclipse ‏(SWT, BankQuestionPanel) וב-Visual Studio / IntelliJ / VS Code ‏(Swing, BankVsPanel),
 * ב-Java וב-C#. כאן מחליטים מה כל שורה (blocks) ואיפה כל מילה (layout); החלונות רק מציירים את התוצאה (Page).
 * <ul>
 * <li>פסקה בעברית מיושרת לשני הצדדים: הרווחים בין המילים גדלים, והשורה האחרונה (וגם שורה קצרה מדי) נשארת צמודה לימין.</li>
 * <li>קטע משמאל לימין — שם, קוד, רשימת ערכים, זוג, חשבון, מחרוזת בגרשיים (RtlText.segments) — הוא יחידה אחת: לא נמתח ולא נשבר משורה לשורה
 * (רק אם הוא לבדו רחב מכל השורה), והאות שלפני המקף ("ל-other") נשארת צמודה אליו.</li>
 * <li>השורות נחלקות כך שהן מאוזנות (לא לפי "כמה שנכנס"): בלי מילה בודדת בשורה האחרונה, ובלי קו מפריד בתחילת שורה.</li>
 * <li>"לדוגמה" — תיבה משלה, עובדה בכל שורה; קוד — בלוק משמאל לימין עם ההזחה שלו; תכונות ותנאים — רשימה עם נקודה; "הערה:", "רמז:" — מודגשים.</li>
 * </ul>
 * בלי תלות ב-SWT או ב-Swing (Fonts — המדידה של הגופן של החלון), ולכן נבדק לבד: tools/test/bank/BankTextTest.java.
 */
final class BankText {
    private BankText() {}

    enum Kind { PARA, ITEM, VALUES, CODE }

    /** סגנון של קטע: טקסט, מודגש, קוד (mono), ערכים משמאל לימין בגופן של הטקסט, הערה קטנה */
    static final int TEXT = 0, BOLD = 1, CODE = 2, LTR = 3, NOTE = 4, CODE_BOLD = 5;

    /** שורה אחת של הנוסח (או בלוק של שורות קוד) */
    static final class Block {
        final Kind kind;
        final boolean example;
        String mark = "";      // "•", "1.", "(2)" — לפני פריט ברשימה
        String lead = "";      // "לדוגמה:", "הערה:", "kilo:" — מודגש
        String text = "";
        boolean note;          // "(בשאלה המקורית: ...)" — קטן ואפור
        final List<String> code = new ArrayList<String>();

        Block(Kind kind, boolean example) {
            this.kind = kind;
            this.example = example;
        }

        @Override
        public String toString() {
            return (example ? "דוגמה " : "") + kind + (note ? " הערה" : "") + " " + (mark.isEmpty() ? "" : "[" + mark + "] ") + (lead.isEmpty() ? "" : "<" + lead + "> ")
                    + (kind == Kind.CODE ? code.toString() : text);
        }
    }

    // ------------------------------------------------------------------ מה כל שורה

    private static final Pattern HEB = Pattern.compile("[\\u0590-\\u05FF]");
    private static final Pattern EXAMPLE = Pattern.compile("^(לדוגמה|דוגמה|דוגמאות|שתי דוגמאות)(?=[ :,])");
    /** שורה שמסיימת את הדוגמה: דרישה, תנאי, הערה או נושא חדש. כל שורה אחרת אחרי "לדוגמה" היא עוד עובדה של הדוגמה */
    private static final Pattern AFTER_EXAMPLE = Pattern.compile("^(כתוב|כתבו|ממש|הוסף|הסביר|בנו|הערה|הערות|רמז|טיפ|שים לב|שימו לב|הנח|הניחו|חובה|יש ל|אפשר ל|מותר|אין ל|אין צורך|אין חשיבות|"
            + "בסיום|השתמש|נתונ|נגדיר|נסמן|לפניך|לפניכם|המחלקה|המכונה|האוטובוס|השאלה על פי|\\(בשאלה|\\(על |\\(בבדיקות|במבחן|בתרגיל|בכלי|אחרי שפתר|גם כאן|כותרת הפעולה|"
            + "רישא|פעולה (?:בונה |ה?מקבלת|ש)|\\(\\d\\) )");
    private static final Pattern LEAD = Pattern.compile("^((?:לדוגמה|דוגמה נוספת|דוגמאות|שתי דוגמאות|הסבר|הערה|הערות|רמז|טיפ|שים לב|שימו לב)(?: *[:,]))\\s*(.*)$");
    private static final Pattern LEAD_OF = Pattern.compile("^(דוגמ(?:ה|אות)(?: נוספ(?:ת|ות))? ל[^:0-9A-Za-z\"]{3,60}:)\\s*(.*)$");
    private static final Pattern FIELD = Pattern.compile("^([A-Za-z_]\\w*(?::| [\\u2014\\u2013-]))\\s+(.*)$");
    private static final Pattern MARK = Pattern.compile("^(\\u2022|\\d{1,2}\\.|i{1,3}\\.|iv\\.|\\((?:\\d|i{1,3}|iv|v)\\))\\s+(.*)$");
    private static final Pattern NOTE_LINE = Pattern.compile("^(\\((?:בשאלה המקורית|על (?:תת-)?סעיף זה עונים|בבדיקות שב-main)|השאלה על פי שאלה).*$");
    private static final Pattern KEYWORD = Pattern.compile("^\\s*(public|private|protected|static|final|abstract|class|interface|return|if|else|for|while|do|switch|int|double|char|boolean|bool|void|String|string)\\b.*");
    private static final Pattern CALL = Pattern.compile("^[\\w<>\\[\\],. ]+\\([^\\u0590-\\u05FF]*\\)\\s*[;{]?$");

    /** שורת קוד: פקודה, כותרת של פעולה, סוגר מסולסל — גם עם הערה בעברית אחרי // */
    static boolean codeLine(String l) {
        int c = l.indexOf("//");
        String s = (c >= 0 ? l.substring(0, c) : l).trim();
        if (s.isEmpty() || HEB.matcher(s).find()) return false;
        if (c >= 0) return true;
        if (s.matches("[{}]+;?") || s.endsWith(";")) return true;
        if (!s.matches(".*[A-Za-z].*")) return false;
        if (KEYWORD.matcher(s).matches()) return true;
        if (s.matches("[A-Za-z_]\\w*\\s*=\\s*\\{.*")) return false;   // a = {1, 3, 5} — ערכים
        return CALL.matcher(s).matches() || s.matches("[A-Za-z_]\\w*\\s*=\\s*[A-Za-z_][\\w.]*.*");   // i = arr.length - 1
    }

    /** הנוסח — שורה אחרי שורה */
    static List<Block> blocks(String text) {
        List<Block> out = new ArrayList<Block>();
        boolean example = false;
        Block code = null;
        for (String raw : String.valueOf(text).replace("\r", "").split("\n", -1)) {
            String l = raw.trim();
            if (l.isEmpty()) {
                code = null;
                continue;
            }
            if (EXAMPLE.matcher(l).find()) example = true;
            else if (example && AFTER_EXAMPLE.matcher(l).find()) example = false;
            if (codeLine(raw)) {
                if (example && KEYWORD.matcher(l).matches()) example = false;   // "public static ..." אחרי דוגמה — לא חלק ממנה
                if (code == null || code.example != example) out.add(code = new Block(Kind.CODE, example));
                code.code.add(raw.replace("\t", "    ").replaceAll("\\s+$", ""));
                continue;
            }
            code = null;
            boolean heb = HEB.matcher(l).find();
            Matcher mark = MARK.matcher(l), field = FIELD.matcher(l);
            Block b;
            if (!heb) {
                b = new Block(Kind.VALUES, example);
                b.text = l;
                if (mark.matches()) {   // "(i) aaba"
                    b = new Block(Kind.ITEM, example);
                    b.mark = mark.group(1);
                    b.text = mark.group(2);
                }
            } else if (mark.matches()) {
                b = new Block(Kind.ITEM, example);
                b.mark = mark.group(1);
                b.text = mark.group(2);
            } else if (field.matches()) {   // "kilo: מספר הקילוגרמים" — תכונה של מחלקה
                b = new Block(Kind.ITEM, example);
                b.mark = "\u2022";
                b.lead = field.group(1);
                b.text = field.group(2);
            } else {
                b = new Block(Kind.PARA, example);
                b.text = l;
                b.note = NOTE_LINE.matcher(l).matches();
                Matcher lead = LEAD.matcher(l), of = LEAD_OF.matcher(l);
                if (lead.matches()) {
                    b.lead = lead.group(1);
                    b.text = lead.group(2);
                } else if (of.matches()) {
                    b.lead = of.group(1);
                    b.text = of.group(2);
                }
            }
            out.add(b);
        }
        for (int i = 0; i < out.size(); i++) {
            Block b = out.get(i);
            if (b.kind == Kind.CODE) trimIndent(b.code);
            // "לדוגמה:" ואחריו עובדה אחת בלבד — באותה שורה
            if (b.example && b.text.isEmpty() && EXAMPLE.matcher(b.lead).find() && i + 1 < out.size() && out.get(i + 1).example && out.get(i + 1).kind == Kind.PARA
                    && out.get(i + 1).lead.isEmpty() && (i + 2 == out.size() || !out.get(i + 2).example || !out.get(i + 2).lead.isEmpty())) {
                b.text = out.get(i + 1).text;
                out.remove(i + 1);
            }
        }
        return out;
    }

    private static void trimIndent(List<String> code) {
        int pad = Integer.MAX_VALUE;
        for (String l : code) pad = Math.min(pad, l.length() - l.replaceAll("^\\s+", "").length());
        for (int i = 0; i < code.size(); i++) code.set(i, code.get(i).substring(pad));
    }

    // ------------------------------------------------------------------ מילים

    /** קטע רצוף באותו סגנון ובאותו כיוון */
    static final class Run {
        final String text;
        final int style;
        final boolean ltr;
        float w;

        Run(String text, int style, boolean ltr) {
            this.text = text;
            this.style = style;
            this.ltr = ltr;
        }
    }

    /** מה שלא נשבר משורה לשורה: מילה, או קטע משמאל לימין עם מה שצמוד אליו ("ל-other", "(num)", "x,") */
    static final class Word {
        final List<Run> runs = new ArrayList<Run>();
        boolean stay;   // לא מתחיל שורה (קו מפריד)
        float w;
    }

    /** המידות של הגופן בחלון */
    interface Fonts {
        float width(String text, int style, boolean ltr);

        /** גובה שורה (עם הרווח בין השורות) */
        float line();

        /** גובה של שורת קוד בבלוק */
        float codeLine();

        /** רוחב של רווח בין מילים */
        float space();
    }

    private static final String IN = "[^()\\u0590-\\u05FF]*", NUMBER = "-?\\d+(?:\\.\\d+)?", SUM = "\\([-+*/·\\d. ()]*\\)";
    /**
     * קטעים שהם יחידה אחת אף שיש בהם רווח, פסיק או סוגריים: קריאה או כותרת עם הסוגריים שלה — ‎Range(int low, int high)‎; זוג או שלשה —
     * ‎(digit,count)‎, ‎[low,high]‎; השמה או השוואה — ‎n1 = 5‎, ‎str = "21c12"‎, ‎a ≤ b‎; חשבון עם סוגריים — ‎(3-2)+(2-(-5)) = 8‎
     */
    private static final Pattern UNIT = Pattern.compile("[A-Za-z_][\\w.]*(?:<[^\\s\\u0590-\\u05FF]*>)?\\(" + IN + "(?:\\(" + IN + "\\)" + IN + ")*\\)"
            + "|\\([^\\s()\\u0590-\\u05FF,][^()\\u0590-\\u05FF,]*(?:,[^()\\u0590-\\u05FF,]+)+\\)|\\[[^\\[\\]\\u0590-\\u05FF,]+(?:,[^\\[\\]\\u0590-\\u05FF,]+)+\\]"
            + "|(?<![\\w·*/+]|\\w-)[A-Za-z_]\\w*(?:\\[\\w+\\])? (?:[<>=≤≥≠]|==|!=) (?:" + NUMBER + "|\"[^\"\\u0590-\\u05FF]*\"|'[^'\\u0590-\\u05FF]+'|[A-Za-z_]\\w*)(?![\\w(\\[·*/+]| [-+*/])"
            + "|(?<![\\d:])\\d{1,2}:\\d{2}(?![\\d:])"   // 10:05
            + "|[(\\[{] [)\\]}](?: [(\\[{] [)\\]}])+"
            + "|" + SUM + "(?:\\s*[-+*/·=]\\s*(?:" + SUM + "|" + NUMBER + "))+");
    private static final Pattern NAME = Pattern.compile("[A-Za-z_]\\w*"), WITH_PAREN = Pattern.compile("^([\\w.]+) (\\(.*\\))$"), SENTENCE = Pattern.compile("^(\\w+)(\\. )(\\w.*)$");

    /** החלקים של שורה, לפי הסדר: {קטע, "ltr"} — יחידה אחת משמאל לימין, או {טקסט, null} — עברית ופיסוק */
    static List<String[]> segments(String text) {
        List<String[]> out = new ArrayList<String[]>();
        String t = RtlText.strip(text);
        if (!HEB.matcher(t).find()) {   // שורה בלי עברית — כולה משמאל לימין
            if (!t.trim().isEmpty()) out.add(new String[] { t.trim(), "ltr" });
            return out;
        }
        // הגרשיים בזוגות, לפי הסדר: "abc" — יחידה אחת; "תקין", "שגיאת הידור" — סימן של העברית (ולא המחרוזת ‎", "‎ שביניהן)
        int at = 0, open = -1;
        for (int i = 0; i < t.length(); i++) {
            if (t.charAt(i) != '"' || i > 0 && i + 1 < t.length() && letter(t.charAt(i - 1)) && letter(t.charAt(i + 1))) continue;   // קמ"ש, י"ב
            if (open < 0) {
                open = i;
                continue;
            }
            String in = t.substring(open + 1, i);
            boolean assigned = t.substring(at, open).matches("(?s).*[A-Za-z_]\\w* = ");   // str = "21c12" — יחידה אחת עם השם
            if (HEB.matcher(in).find()) {
                plain(out, t.substring(at, open));
                out.add(new String[] { "\"", null });
                plain(out, in);
                out.add(new String[] { "\"", null });
                at = i + 1;
            } else if (!assigned) {
                plain(out, t.substring(at, open));
                out.add(new String[] { "\"" + in + "\"", "ltr" });
                at = i + 1;
            }
            open = -1;
        }
        plain(out, t.substring(at));
        return out;
    }

    private static boolean letter(char c) {
        return c >= '\u05D0' && c <= '\u05EA';
    }

    /** טקסט בלי מחרוזות בגרשיים */
    private static void plain(List<String[]> out, String t) {
        Matcher m = UNIT.matcher(t);
        int at = 0;
        while (m.find()) {
            rest(out, t.substring(at, m.start()));
            out.add(new String[] { m.group(), "ltr" });
            at = m.end();
        }
        rest(out, t.substring(at));
    }

    /** שאר הטקסט — RtlText (רשימות, חשבון, שמות), ותיקונים בקצוות: סימן פיסוק או מקף שאחריו עברית אינם חלק מהקטע משמאל לימין */
    private static void rest(List<String[]> out, String t) {
        if (!t.matches("(?s).*[A-Za-z0-9%/*+=<>'].*")) {
            if (!t.isEmpty()) out.add(new String[] { t, null });
            return;
        }
        boolean heb = HEB.matcher(t).find();   // בלי עברית RtlText מוריד את הרווחים שבקצוות — מחזירים אותם
        if (!heb && Character.isWhitespace(t.charAt(0))) out.add(new String[] { t.replaceAll("(?s)\\S.*$", ""), null });
        for (String[] s : RtlText.segments(t)) {
            if (s[0] == null) out.add(new String[] { s[1].replace('\u2011', '-'), null });   // המקף ממילא לא נשבר — המילה היא יחידה אחת
            else unit(out, s[0].replace('\u00A0', ' '));
        }
        if (!heb && Character.isWhitespace(t.charAt(t.length() - 1))) out.add(new String[] { t.replaceAll("(?s)^.*\\S", ""), null });
    }

    private static void unit(List<String[]> out, String u) {
        Matcher p = WITH_PAREN.matcher(u), q = SENTENCE.matcher(u);
        if (p.matches()) {   // "q1 (6)", "b (a ≤ b)" — שתי מילים
            unit(out, p.group(1));
            out.add(new String[] { " ", null });
            unit(out, p.group(2));
        } else if (q.matches()) {   // "x. left" — סוף משפט
            unit(out, q.group(1));
            out.add(new String[] { q.group(2), null });
            unit(out, q.group(3));
        } else {
            int e = u.length();
            while (e > 1 && "-?!,.:".indexOf(u.charAt(e - 1)) >= 0) e--;   // "m-מחובר", "מ-a?"
            out.add(new String[] { u.substring(0, e), "ltr" });
            if (e < u.length()) out.add(new String[] { u.substring(e), null });
        }
    }

    static List<Word> words(String text, int base, Fonts f) {
        List<Word> out = new ArrayList<Word>();
        Word cur = null;
        for (String[] s : segments(text)) {
            String t = s[0];
            if (s[1] != null) {
                if (cur == null) out.add(cur = new Word());
                boolean letters = t.matches("(?s).*[A-Za-z].*");
                cur.runs.add(new Run(t, base == NOTE ? NOTE : base == BOLD ? (letters ? CODE_BOLD : BOLD) : letters || t.startsWith("\"") || t.startsWith("'") ? CODE : LTR, true));
                continue;
            }
            int i = 0;
            while (i < t.length()) {
                if (Character.isWhitespace(t.charAt(i))) {
                    cur = null;
                    i++;
                    continue;
                }
                int j = i;
                while (j < t.length() && !Character.isWhitespace(t.charAt(j))) j++;
                if (cur == null) out.add(cur = new Word());
                text(cur, t.substring(i, j), base);
                i = j;
            }
        }
        for (Word w : out) {
            for (Run r : w.runs) w.w += r.w = f.width(r.text, r.style, r.ltr);
            if (w.runs.size() == 1 && w.runs.get(0).text.matches("[\\u2014\\u2013-]")) w.stay = true;
        }
        return out;
    }

    /** שם של תכונה והנקודתיים (או הקו) שאחריו: "kilo:" — השם משמאל לימין, והנקודתיים אחריו, משמאל לו */
    private static List<Word> fieldName(String lead, Fonts f) {
        String name = lead.replaceAll("\\W+$", ""), sign = lead.substring(name.length());
        List<Word> out = new ArrayList<Word>();
        Word w = new Word();
        w.runs.add(new Run(name, CODE_BOLD, true));
        if (sign.startsWith(" ")) {
            out.add(w);
            w = new Word();
            w.stay = true;
        }
        w.runs.add(new Run(sign.trim(), BOLD, false));
        out.add(w);
        for (Word x : out) for (Run r : x.runs) x.w += r.w = f.width(r.text, r.style, r.ltr);
        return out;
    }

    /** מילה בעברית; שם באנגלית שנשאר בתוכה ("(max") — קטע קוד משלו */
    private static void text(Word w, String t, int base) {
        Matcher m = NAME.matcher(t);
        int at = 0;
        while (m.find()) {
            if (m.start() > at) w.runs.add(new Run(t.substring(at, m.start()), base, false));
            w.runs.add(new Run(m.group(), base == NOTE ? NOTE : base == BOLD ? CODE_BOLD : CODE, true));
            at = m.end();
        }
        if (at < t.length()) w.runs.add(new Run(t.substring(at), base, false));
    }

    /** קטע משמאל לימין שלבדו רחב מהשורה (רשימה ארוכה, כותרת של פעולה בחלון צר) — נחלק במקום שיש בו רווח */
    private static List<Word> fit(List<Word> words, float width, Fonts f) {
        List<Word> out = new ArrayList<Word>();
        for (Word w : words) {
            if (w.w <= width) {
                out.add(w);
                continue;
            }
            Word cur = new Word();
            for (Run r : w.runs) {
                if (!r.ltr || r.text.indexOf(' ') < 0) {
                    if (cur.w > 0 && cur.w + r.w > width) {
                        out.add(cur);
                        cur = new Word();
                    }
                    cur.runs.add(r);
                    cur.w += r.w;
                    continue;
                }
                StringBuilder part = new StringBuilder();
                for (String p : r.text.split("(?<= )")) {
                    String next = part + p;
                    if (part.length() > 0 && cur.w + f.width(next.trim(), r.style, true) > width) {
                        add(cur, part.toString().trim(), r.style, f);
                        out.add(cur);
                        cur = new Word();
                        part.setLength(0);
                    }
                    part.append(p);
                }
                add(cur, part.toString().trim(), r.style, f);
            }
            if (!cur.runs.isEmpty()) out.add(cur);
        }
        return out;
    }

    private static void add(Word w, String text, int style, Fonts f) {
        if (text.isEmpty()) return;
        Run r = new Run(text, style, true);
        r.w = f.width(text, style, true);
        w.runs.add(r);
        w.w += r.w;
    }

    /**
     * כיתוב של ציור ("המחסנית s (4 בראש)", "[low,high]") לתווית רגילה: כל השורה מימין לשמאל; כל קטע באנגלית (שם, קריאה עם הסוגריים שלה,
     * זוג בסוגריים) — יחידה אחת משמאל לימין, ו-RLM אחריו: בלעדיו מספר שבא אחריו נדבק לאנגלית ועובר לצד השני.
     */
    static String caption(String s) {
        Matcher m = Pattern.compile("[A-Za-z_][A-Za-z0-9_.]*(\\([^()]*\\))?|\\([^()\\s\\u0590-\\u05FF]+,[^()\\u0590-\\u05FF]+\\)|\\[[^\\[\\]\\u0590-\\u05FF]+,[^\\[\\]\\u0590-\\u05FF]+\\]").matcher(s);
        StringBuilder b = new StringBuilder("\u200F\u202B");
        int last = 0;
        while (m.find()) {
            b.append(s, last, m.start()).append('\u202A').append(m.group()).append("\u202C\u200F");
            last = m.end();
        }
        return b.append(s.substring(last)).append('\u202C').toString();
    }

    // ------------------------------------------------------------------ שורות

    /** עד כמה רווח בין מילים יכול לגדול בשורה מיושרת לשני הצדדים; שורה שצריכה יותר — נשארת צמודה לימין */
    static final float MAX_STRETCH = 1.5f;
    private static final float SHRINK = 0.08f;

    /** חלוקה לשורות: האינדקס של המילה הראשונה בכל שורה. מאוזנת על כל הפסקה (כמו ב-TeX), ולא שורה-שורה */
    static List<Integer> breaks(List<Word> w, float width, float space) {
        int n = w.size();
        double[] best = new double[n + 1];
        int[] from = new int[n + 1];
        Arrays.fill(best, Double.MAX_VALUE);
        best[0] = 0;
        for (int end = 1; end <= n; end++) {
            float sum = 0;
            for (int start = end - 1; start >= 0; start--) {
                sum += w.get(start).w + (start < end - 1 ? space : 0);
                int gaps = end - 1 - start;
                if (gaps > 0 && sum > width + SHRINK * space * gaps) break;
                if (best[start] == Double.MAX_VALUE || w.get(start).stay && start > 0) continue;
                double slack = Math.max(0, width - sum), cost;
                if (end == n) {
                    // השורה האחרונה: בלי מילה בודדת או שורה קצרצרה, אם יש לפניה עוד שורות
                    cost = start == 0 ? 0 : sum < width * 0.12 ? (gaps == 0 ? 60 : 25) : gaps == 0 ? 8 : 0;
                } else {
                    double part = slack / width;
                    cost = 5 + 400 * part * part + (gaps == 0 || slack / gaps > MAX_STRETCH * space ? 40 : 0);
                }
                if (best[start] + cost < best[end]) {
                    best[end] = best[start] + cost;
                    from[end] = start;
                }
            }
        }
        List<Integer> out = new ArrayList<Integer>();
        for (int e = n; e > 0; e = from[e]) out.add(0, from[e]);
        return out;
    }

    // ------------------------------------------------------------------ הדף

    /** קטע במקום שלו: x — הצד השמאלי, y — ראש השורה, h — גובה השורה */
    static final class Placed {
        final Run run;
        final float x, y, h;

        Placed(Run run, float x, float y, float h) {
            this.run = run;
            this.x = x;
            this.y = y;
            this.h = h;
        }
    }

    /** תיבה מאחורי הטקסט: של דוגמה, או של בלוק קוד */
    static final class Panel {
        final boolean example;
        float x, y, w, h;

        Panel(boolean example) {
            this.example = example;
        }
    }

    static final class Page {
        final List<Panel> panels = new ArrayList<Panel>();
        final List<Placed> runs = new ArrayList<Placed>();
        /** לבדיקות: לכל שורה מיושרת [שמאל, ימין, הרווח בין המילים] */
        final List<float[]> justified = new ArrayList<float[]>();
        float width, height;
    }

    /** הרווחים, יחסית לגובה השורה */
    private static final float PARA_GAP = 0.24f, ITEM_GAP = 0.08f, BOX_GAP = 0.42f;
    static final float PAD_X = 12, PAD_Y = 7, MAX_LINE = 38;

    static Page layout(String text, float width, Fonts f) {
        Page p = new Page();
        p.width = width;
        // שורה נוחה לקריאה גם בחלון רחב מאוד: לכל היותר MAX_LINE גבהים של שורה (כ-110 תווים), צמוד לימין
        float left = Math.max(0, width - MAX_LINE * f.line()), y = 0;
        List<Block> blocks = blocks(text);
        for (int i = 0; i < blocks.size(); ) {
            Block b = blocks.get(i);
            if (b.example) {
                if (i > 0) y += BOX_GAP * f.line();
                Panel box = new Panel(true);
                box.x = left;
                box.w = width - left;
                box.y = y;
                p.panels.add(box);
                y += PAD_Y;
                Block prev = null;
                for (; i < blocks.size() && blocks.get(i).example; i++) {
                    Block e = blocks.get(i);
                    if (prev != null) y += (e.lead.isEmpty() ? ITEM_GAP : PARA_GAP) * f.line();
                    y = block(p, e, left + PAD_X, width - PAD_X - 4, y, f);
                    prev = e;
                }
                y += PAD_Y;
                box.h = y - box.y;
                if (i < blocks.size()) y += BOX_GAP * f.line();
                continue;
            }
            if (i > 0 && !blocks.get(i - 1).example) {
                Block a = blocks.get(i - 1);
                boolean opens = (a.lead + a.text).endsWith(":");   // "כותרת הפעולה:" — מה שאחריו שייך אליו
                boolean tight = b.kind == Kind.VALUES || b.kind == Kind.ITEM && (a.kind == Kind.ITEM || opens);
                y += (b.kind == Kind.CODE ? (opens ? 0.2f : 0.35f) : a.kind == Kind.CODE ? 0.42f : tight ? ITEM_GAP : PARA_GAP) * f.line();
            }
            y = block(p, b, left, width, y, f);
            i++;
        }
        p.height = y;
        return p;
    }

    /** בלוק אחד בין x0 ל-x1; מחזיר את ה-y שאחריו */
    private static float block(Page p, Block b, float x0, float x1, float y, Fonts f) {
        if (b.kind == Kind.CODE) return code(p, b, x0, x1, y, f);
        float indent = 0;
        if (!b.mark.isEmpty()) {
            Run m = new Run(b.mark, b.mark.equals("\u2022") ? BOLD : TEXT, false);   // "1." מימין לשמאל: הנקודה משמאל למספר
            m.w = f.width(m.text, m.style, false);
            indent = Math.max(f.space() * 3.6f, m.w + f.space() * 1.6f);
            p.runs.add(new Placed(m, x1 - m.w - (b.mark.equals("\u2022") ? f.space() * 0.8f : 0), y, f.line()));
        } else if (b.kind == Kind.VALUES) indent = f.space() * 3.6f;
        int base = b.note ? NOTE : TEXT;
        List<Word> words = new ArrayList<Word>();
        if (!b.lead.isEmpty()) words.addAll(b.kind == Kind.ITEM ? fieldName(b.lead, f) : words(b.lead, BOLD, f));
        words.addAll(words(b.text, base, f));
        float right = x1 - indent, room = Math.max(40, right - x0);
        words = fit(words, room, f);
        List<Integer> br = breaks(words, room, f.space());
        for (int k = 0; k < br.size(); k++) {
            int start = br.get(k), end = k + 1 < br.size() ? br.get(k + 1) : words.size(), gaps = end - start - 1;
            float sum = 0;
            for (int i = start; i < end; i++) sum += words.get(i).w;
            float gap = f.space(), slack = room - sum - gap * gaps;
            boolean last = end == words.size();
            if (gaps > 0 && (slack < 0 || !last && slack / gaps <= MAX_STRETCH * gap)) {
                gap += slack / gaps;   // לשני הצדדים
                if (!last) p.justified.add(new float[] { x0, right, gap });
            }
            float x = right;
            for (int i = start; i < end; i++) {
                for (Run r : words.get(i).runs) {
                    x -= r.w;
                    p.runs.add(new Placed(r, x, y, f.line()));
                }
                x -= gap;
            }
            y += f.line();
        }
        return y;
    }

    /** בלוק קוד: משמאל לימין, בהזחה שלו; שורה שרחבה מהבלוק ממשיכה בשורה הבאה בהזחה */
    private static float code(Page p, Block b, float x0, float x1, float y, Fonts f) {
        Panel box = new Panel(false);
        box.x = x0;
        box.w = x1 - x0;
        box.y = y;
        p.panels.add(box);
        float pad = 10, room = Math.max(40, box.w - 2 * pad);
        y += 6;
        for (String l : b.code) {
            String ind = l.replaceAll("\\S.*$", "");
            StringBuilder line = new StringBuilder(ind);
            for (String part : l.substring(ind.length()).split("(?<= )")) {
                if (line.toString().trim().length() > 0 && !fits(line + part, room, f)) {
                    y = codeRun(p, line.toString(), x0 + pad, y, f);
                    line = new StringBuilder(fits(ind + "    " + part, room, f) ? ind + "    " : "    ");
                }
                while (!fits(line + part, room, f) && part.trim().length() > 1) {   // חלק אחד רחב מהבלוק (חלון צר מאוד) — נשבר אחרי סוגר או נקודה
                    int last = 1, sign = 0;
                    for (int i = 1; i < part.length() && fits(line + part.substring(0, i), room, f); i++) {
                        last = i;
                        if ("(.,<".indexOf(part.charAt(i - 1)) >= 0) sign = i;
                    }
                    int cut = sign > 0 ? sign : last;
                    y = codeRun(p, line + part.substring(0, cut), x0 + pad, y, f);
                    part = part.substring(cut);
                    line = new StringBuilder("    ");
                }
                line.append(part);
            }
            y = codeRun(p, line.toString(), x0 + pad, y, f);
        }
        y += 6;
        box.h = y - box.y;
        return y;
    }

    private static boolean fits(String line, float room, Fonts f) {
        return f.width(line.replaceAll("\\s+$", ""), CODE, true) <= room;
    }

    private static float codeRun(Page p, String text, float x, float y, Fonts f) {
        Run r = new Run(text.replaceAll("\\s+$", ""), CODE, true);
        r.w = f.width(r.text, CODE, true);
        p.runs.add(new Placed(r, x, y, f.codeLine()));
        return y + f.codeLine();
    }
}
