package il.lamerhav.dsviz;

import java.util.ArrayList;
import java.util.List;

/**
 * העימוד של נוסח השאלות (BankText — אותו עימוד ב-Eclipse וב-Visual Studio / IntelliJ / VS Code), בלי חלונות: מה כל שורה, אילו קטעים הם יחידה
 * אחת משמאל לימין, ולכל שאלה במאגר (Java ו-C#), בכמה רוחבים — היישור לשני הצדדים והחלוקה לשורות.
 *   java -cp ... il.lamerhav.dsviz.BankTextTest <תיקיית bank>
 */
public class BankTextTest {
    static int pass;
    static final List<String> failures = new ArrayList<String>();

    static void check(String name, boolean ok, Object got) {
        if (ok) pass++;
        else failures.add(name + "  ← " + got);
    }

    /** גופן מדומה: רוחב קבוע לכל תו (קוד — רחב קצת יותר) */
    static final class Mono implements BankText.Fonts {
        final float k;

        Mono(float k) {
            this.k = k;
        }

        public float width(String s, int style, boolean ltr) {
            return s.length() * (style == BankText.CODE || style == BankText.CODE_BOLD ? 7.5f : style == BankText.NOTE ? 5.6f : 6.4f) * k;
        }

        public float line() { return 22 * k; }

        public float codeLine() { return 19 * k; }

        public float space() { return 3.8f * k; }
    }

    static String units(String text) {
        StringBuilder b = new StringBuilder();
        for (String[] s : BankText.segments(text)) if (s[1] != null) b.append(b.length() > 0 ? "|" : "").append(s[0]);
        return b.toString();
    }

    static void unit(String text, String want) {
        check("יחידות: " + text, units(text).equals(want), units(text));
        StringBuilder all = new StringBuilder();
        for (String[] s : BankText.segments(text)) all.append(s[0]);
        check("שום תו לא נעלם: " + text, all.toString().trim().equals(text.trim()), all);
    }

    static void kinds(String text, String want) {
        StringBuilder b = new StringBuilder();
        for (BankText.Block x : BankText.blocks(text)) b.append(b.length() > 0 ? " " : "").append(x.example ? "*" : "").append(x.kind);
        check("שורות: " + text.replace("\n", " | "), b.toString().equals(want), b);
    }

    static String plain(String s) {
        return s.replaceAll("[\\s\\u200E\\u200F\\u202A-\\u202E\\u2022]", "").replace('\u2011', '-');
    }

    /** דף אחד: הכול בתוך הרוחב, בלי חפיפות, שורה מיושרת מגיעה בדיוק לשני הצדדים, ושום תו לא נעלם */
    static void page(String where, String text, float width, Mono f) {
        BankText.Page p = BankText.layout(text, width, f);
        int n = p.runs.size();
        StringBuilder all = new StringBuilder();
        for (BankText.Placed r : p.runs) {
            all.append(r.run.text);
            if (r.x < -0.6f || r.x + r.run.w > width + 0.6f) check(where + " — מחוץ לרוחב", r.run.w > width * 0.8f && !r.run.text.contains(" "), r.run.text + " x=" + r.x);
            if (r.y + r.h > p.height + 0.6f) check(where + " — מתחת לסוף", false, r.run.text);
        }
        for (int i = 0; i + 1 < n; i++) {
            BankText.Placed a = p.runs.get(i), b = p.runs.get(i + 1);
            if (a.y == b.y && b.x + b.run.w > a.x + 0.6f) check(where + " — חפיפה", false, a.run.text + " / " + b.run.text);
            if (a.y != b.y && b.run.text.matches("[\u2014\u2013]")) check(where + " — קו מפריד בתחילת שורה", false, a.run.text);
        }
        for (float[] j : p.justified) {
            if (j[2] > f.space() * (1.01f + BankText.MAX_STRETCH)) check(where + " — רווח גדול מדי", false, j[2]);
        }
        // השמאל של שורה מיושרת — בדיוק בקצה
        java.util.Map<Float, Float> left = new java.util.HashMap<Float, Float>();
        for (BankText.Placed r : p.runs) left.merge(r.y, r.x, Math::min);
        int exact = 0;
        for (float[] j : p.justified) for (float x : left.values()) if (Math.abs(x - j[0]) < 0.7f) { exact++; break; }
        check(where + " — שורות מיושרות עד הקצה", exact == p.justified.size(), exact + "/" + p.justified.size());
        String want = plain(text), got = plain(all.toString());
        // הסימן "•" שלפני שם של תכונה נוסף בעימוד, ולכן לא נספר
        check(where + " — כל התווים", sorted(want).equals(sorted(got)), want.length() + " / " + got.length());
        pass++;
    }

    static String sorted(String s) {
        char[] c = s.toCharArray();
        java.util.Arrays.sort(c);
        return new String(c);
    }

    public static void main(String[] a) throws Exception {
        // ---------------------------------------------------------------- קטעים משמאל לימין
        unit("עבור num1 = 3, op = '+' ו-num2 = 4 הפעולה תחזיר \"3 + 4\"", "num1 = 3|op = '+'|num2 = 4|\"3 + 4\"");
        unit("עבור str = \"21c12\" הפעולה תחזיר true", "str = \"21c12\"|true");
        unit("את התשובה: \"תקין\", \"שגיאת הידור\" או \"שגיאת ריצה\".", "");
        unit("הוא m-מחובר ל-q2 בעבור m", "m|q2|m");
        unit("הם \"M-מחוברים\" אם", "M");
        unit("כי האיבר האחרון ב-q1 (6) שונה", "q1|(6)");
        unit("את b מ-a?", "b|a");
        unit("פעולה בונה Range(int low, int high), ופעולה toString", "Range(int low, int high)|toString");
        unit("בכל צומת: [low,high]", "[low,high]");
        unit("סכום ההפרשים החיוביים: (3-2)+(2-(-5)) = 1 + 7 = 8", "(3-2)+(2-(-5)) = 1 + 7 = 8");
        unit("הסבר: 1, 2, 3, 4", "1, 2, 3, 4");
        unit("שני מספרים (a ≤ b), ומחזירה", "a ≤ b");
        unit("תלמידי שכבת י\"ב (5 כיתות), עד 10 קמ\"ש", "5|10");
        unit("בדיוק כאשר a·d = b·c", "a·d = b·c");
        unit("{9, 4, 7, 1}", "{9, 4, 7, 1}");
        unit("שיעור שמתחיל ב-10:05 (00:00)", "10:05|00:00");
        unit("ממוצע שמסתיים ב-.5 מעוגל כלפי מעלה", ".5");
        // ---------------------------------------------------------------- מה כל שורה
        kinds("ממש את הפעולה:\npublic static int f(int a)\nהפעולה מחזירה מספר.\nלדוגמה: עבור 3 הפעולה תחזיר 4\nהסבר: 3 + 1 = 4\nהערה: אין לשנות את המערך.", "PARA CODE PARA *PARA *PARA PARA");
        kinds("נתונה המחלקה Car, ולה שתי תכונות:\nname: שם\nprice — מחיר\nהנח שיש get.", "PARA ITEM ITEM PARA");
        kinds("לדוגמה, עבור המערכים:\na = {1, 3, 5}\nb = {2, 3}\nהפעולה תחזיר 1\nכתוב פעולה", "*PARA *VALUES *VALUES *PARA PARA");
        kinds("public A(int m)\n{\n    this.m = m;\n}", "CODE");
        kinds("private int small;   // המספר החד-ספרתי", "CODE");
        kinds("i = arr.length - 1", "CODE");
        kinds("לדוגמה:\nעבור 3 הפעולה תחזיר 4", "*PARA");
        BankText.Block code = BankText.blocks("    if (x)\n        y = 1;").get(0);
        check("ההזחה של הקוד נשמרת", code.code.toString().equals("[if (x),     y = 1;]"), code.code);
        // ---------------------------------------------------------------- כל המאגר
        System.setProperty("dsviz.bank", a[0]);
        int texts = 0, lines = 0, justified = 0;
        for (boolean cs : new boolean[] { false, true }) {
            for (BankStore.Question q : BankStore.load(cs).questions) {
                List<String[]> all = new ArrayList<String[]>();
                if (!q.intro.isEmpty()) all.add(new String[] { "פתיחה", q.intro });
                for (BankStore.Section s : q.sections) all.add(new String[] { s.label, s.text });
                for (String[] t : all) {
                    texts++;
                    String where = q.id + (cs ? " C# " : " ") + t[0];
                    for (BankText.Block b : BankText.blocks(t[1])) {
                        if (b.example && b.text.matches("(?s)^(כתוב|ממש|הוסף|הנח) .*")) check(where + " — דרישה בתוך תיבת הדוגמה", false, b.text);
                        if (b.kind == BankText.Kind.PARA && b.text.matches("(?s).*\\b(public|private) .*[;)]$")) check(where + " — שורת קוד בתוך פסקה", false, b.text);
                    }
                    for (float w : new float[] { 240, 330, 378, 608, 900, 1500 }) page(where + " @" + w, t[1], w, new Mono(1));
                    page(where + " ×1.75", t[1], 608, new Mono(1.75f));
                    BankText.Page p = BankText.layout(t[1], 608, new Mono(1));
                    justified += p.justified.size();
                    java.util.Set<Float> ys = new java.util.HashSet<Float>();
                    for (BankText.Placed r : p.runs) ys.add(r.y);
                    lines += ys.size();
                }
            }
        }
        for (String s : failures) System.out.println("  FAIL " + s);
        System.out.println("עימוד הנוסח (BankText): " + texts + " נוסחים, " + lines + " שורות, " + justified + " מיושרות לשני הצדדים — "
                + (failures.isEmpty() ? "תקין (" + pass + ")" : failures.size() + " כשלים"));
        System.exit(failures.isEmpty() ? 0 : 1);
    }
}
