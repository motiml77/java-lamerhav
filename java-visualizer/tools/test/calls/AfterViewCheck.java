package unit4.collectionsLib;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import unit4.collectionsLib.Model.Cell;
import unit4.collectionsLib.Model.ChainView;
import unit4.collectionsLib.Model.Mark;
import unit4.collectionsLib.Model.Step;
import unit4.collectionsLib.Model.View;

/**
 * השורה המסומנת וציור המבנים (AfterView), בלי חלון, על קובץ צעדים: בכל שורה שמשימה חוליה למשתנה (p = p.GetNext(); list = n;)
 * המשתנה מצויר כבר בשורה הזו על החוליה החדשה — ולא רק בשורה הבאה (בלבול שדווח, 12/2026: "השורה המסומנת היא הצעד הבא"),
 * הצבעים של מה שהשורה עשתה נשמרים, והצעדים שהוקלטו לא משתנים.
 *   AfterViewCheck <trace> <כמה שורות השמה לפחות>
 */
public class AfterViewCheck {
    static int fails, moved;
    static final Pattern ASSIGN = Pattern.compile("^\\s*(?:Node<\\w+>\\s+)?(\\w+)\\s*=\\s*[^=].*;.*$");

    /** איפה המשתנה מצויר: "מבנה/חוליה" (null — לא מצויר) */
    static String at(Step s, String var) {
        int v = 0;
        for (View x : s.views) {
            if (!(x instanceof ChainView)) continue;
            int c = 0;
            for (Cell cell : cells((ChainView) x)) {
                if (cell.labels.contains(var)) return v + "/" + c + "=" + cell.value;
                c++;
            }
            v++;
        }
        return null;
    }

    static List<Cell> cells(ChainView c) {
        List<Cell> r = new ArrayList<Cell>(c.cells);
        for (ChainView b : c.branches) r.addAll(cells(b));
        return r;
    }

    static String marks(Step s) {
        StringBuilder b = new StringBuilder();
        for (View x : s.views) if (x instanceof ChainView) for (Cell c : cells((ChainView) x)) if (c.mark != Mark.NONE) b.append(c.value).append(':').append(c.mark).append(' ');
        return b.toString();
    }

    static void check(boolean ok, String what) {
        System.out.println((ok ? "  ok  " : "  FAIL ") + what);
        if (!ok) fails++;
    }

    public static void main(String[] a) throws Exception {
        TraceViewer.load(a[0]);
        int n = Recorder.stepCount();
        for (int i = 0; i < n; i++) {
            Step s = Recorder.step(i);
            if (s.kind != Model.Kind.LINE || s.where == null) continue;
            String line = SourceFiles.line(s.where);
            Matcher m = line == null ? null : ASSIGN.matcher(line);
            int next = LineAfter.after(i, n);
            if (m == null || !m.matches() || next < 0) continue;
            Step d = Recorder.step(LineAfter.data(i, n)), t = Recorder.step(next);
            String var = m.group(1), before = at(s, var), op = marks(d), dv = at(d, var);
            String want = at(t, var);
            if (want == null) continue;
            Step shown = AfterView.of(d, t);
            String got = at(shown, var);
            if (!want.equals(before)) moved++;
            check(want.equals(got), "שורה " + s.where.line + ": " + line.trim() + "   →  " + var + " על " + got + (want.equals(got) ? "" : "  (צריך " + want + ")"));
            if (!op.isEmpty()) check(marks(shown).equals(op), "   הצבעים של השורה נשארו: " + op + (marks(shown).equals(op) ? "" : " — " + marks(shown)));
            check(op.equals(marks(d)) && String.valueOf(dv).equals(String.valueOf(at(d, var))), "   הצעד שהוקלט לא השתנה");
        }
        check(moved >= Integer.parseInt(a[1]), moved + " שורות שהזיזו מצביע — כולן מצוירות בשורה עצמה");
        System.out.println(fails == 0 ? "MARK-END" : "נכשל: " + fails);
        System.exit(fails == 0 ? 0 : 1);
    }
}
