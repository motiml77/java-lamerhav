package unit4.collectionsLib;

import java.awt.Frame;
import java.awt.Point;
import java.awt.Rectangle;
import java.awt.Robot;
import java.awt.event.InputEvent;
import java.io.File;

import javax.imageio.ImageIO;
import javax.swing.SwingUtilities;

/**
 * הכרטיסים של מעקב הרקורסיה (RecursionPanel), בחלון האמיתי (TraceViewer על קובץ צעדים, ב-xvfb), עם עכבר אמיתי (Robot):
 * - מערך שהפעולה מקבלת נכתב בכרטיס רק בשם שלו (rec(arr, index = 5)) — לא כל התוכן שלו, שתפס את כל הכותרת ושורת המשתנים;
 * - הכרטיסים רחבים בדיוק כמו שצריך כדי שכל שורה (עם התגית שלה) תיראה שלמה, בלי "…" ובלי מקום ריק, בכל צעד;
 * - גרירה של השפה הימנית של כרטיס מרחיבה / מצרה את הכרטיסים, של השפה התחתונה — משנה כמה שורות מוצגות בו, ולחיצה כפולה מחזירה.
 *   java -Duser.home=<תיקייה זמנית> unit4.collectionsLib.RecCardsCheck <recarr.trace> <תיקייה לצילומים>
 * ועם fact כארגומנט שלישי (recursion.trace — Fact(5), שורות קצרות): הכרטיסים נשארים צרים.
 */
public class RecCardsCheck {
    static int fails = 0;
    static Robot robot;
    static File shots;
    static Viewer v;
    static RecursionPanel rp;

    static void check(boolean ok, String what) {
        System.out.println((ok ? "  ok  " : "  FAIL ") + what);
        if (!ok) fails++;
    }

    public static void main(String[] a) throws Exception {
        shots = new File(a[1]);
        shots.mkdirs();
        TraceViewer.load(a[0]);
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { Viewer.open(); } });
        for (Frame f : Frame.getFrames()) if (f instanceof Viewer && f.isShowing()) v = (Viewer) f;
        robot = new Robot();
        robot.setAutoDelay(25);
        settle();
        final Rectangle want = new Rectangle(40, 20, 1400, 860);
        for (int i = 0; i < 6 && (i == 0 || !want.equals(v.getBounds())); i++) {
            SwingUtilities.invokeAndWait(new Runnable() { public void run() { v.setBounds(want); v.validate(); } });
            settle();
        }
        rp = v.recursionPanel();
        if (a.length > 2 && a[2].equals("fact")) fact();
        else array();
        System.out.println(fails == 0 ? "MARK-END" : "FAILED " + fails);
        System.exit(fails == 0 ? 0 : 1);
    }

    static void fact() throws Exception {
        boolean cut = false;
        int wMin = Integer.MAX_VALUE, wMax = 0;
        for (int i = 0; i < v.shownSteps(); i++) {
            show(i);
            if (!rp.isShowing() || rp.cardCount() == 0) continue;
            if (rp.anyCut()) cut = true;
            wMin = Math.min(wMin, rp.cardWidth());
            wMax = Math.max(wMax, rp.cardWidth());
        }
        // "return n * Fact(n - 1);" עם התגית "#3→6 ⇒ 24" צריכה קצת יותר מ-300 — לא יותר מזה
        check(!cut && wMin == RecursionPanel.MIN_W && wMax <= RecursionPanel.MIN_W + 40,
                "רקורסיה עם שורות קצרות (Fact): הכרטיסים ברוחב הקטן ביותר (" + wMin + "; " + wMax + " כשהתגית ארוכה), ושום שורה לא נחתכת");
    }

    static void array() throws Exception {
        // --- בכל צעד: שם המערך בלבד, שום שורה לא נחתכת, ואותו רוחב
        boolean cut = false, arrayText = false;
        int wMin = Integer.MAX_VALUE, wMax = 0, steps = 0;
        String title = null, vars = null;
        for (int i = 0; i < v.shownSteps(); i++) {
            show(i);
            if (!rp.isShowing() || rp.cardCount() == 0) continue;
            steps++;
            if (rp.anyCut()) cut = true;
            wMin = Math.min(wMin, rp.cardWidth());
            wMax = Math.max(wMax, rp.cardWidth());
            for (int id = 2; id <= 7; id++) {
                String t = rp.cardTitle(id), vr = rp.cardVars(id);
                if (t == null) continue;
                if (t.contains("[") || t.contains("90") || vr.contains("[")) arrayText = true;
                if (id == 2) { title = t; vars = vr; }
            }
        }
        check(steps > 10, "מעקב הרקורסיה מוצג ב-" + steps + " צעדים");
        check("Rec(arr, index = 5)".equals(title), "הכותרת של הכרטיס: שם המערך בלבד — " + title);
        check(vars != null && vars.startsWith("arr ") && vars.contains("index = 5") && !arrayText, "שורת המשתנים: שם המערך בלבד — \"" + vars + "\" (התוכן שלו מצויר מתחת, במבנים)");
        check(!cut, "בכל הצעדים: שום כותרת / שורה / שורת משתנים לא נחתכת ב-\"…\"");
        check(wMin > RecursionPanel.MIN_W && wMax <= RecursionPanel.MAX_W && wMin < wMax,
                "הכרטיסים רחבים בדיוק כמו שצריך: " + wMin + " כשהתגית קצרה (\"#3 …\"), " + wMax + " כשהיא ארוכה (\"#7→90 ⇒ 104\") — לא " + RecursionPanel.MIN_W + " שחותך, ולא רחב מדי");

        // --- גרירה: הצעד שבו כל הקריאות פתוחות (תנאי העצירה)
        int mid = v.shownSteps() / 2;
        show(mid);
        int id = 0;
        for (int k = 7; k >= 2 && id == 0; k--) if (visibleEdge(k)) id = k;
        check(id != 0, "יש כרטיס שהשפה הימנית והתחתונה שלו נראות בחלון (#" + id + ")");
        shot("1-auto");
        final int auto = rp.cardWidth();
        Rectangle b = onScreen(id);
        double zoom = b.width / (double) auto;
        // בלי מקום ריק: מספיק לגרור את השפה 14 נקודות שמאלה כדי שהשורה הארוכה כבר לא תיכנס
        drag(b.x + b.width, b.y + b.height / 2, -14, 0);
        check(rp.cardWidth() < auto && rp.anyCut(), "הרוחב האוטומטי צמוד לשורה הארוכה (בלי מקום ריק): 14 נקודות פחות — והיא כבר נחתכת");
        b = onScreen(id);
        twice(b.x + b.width, b.y + b.height / 2);
        check(rp.cardWidth() == auto && !rp.anyCut(), "לחיצה כפולה — חזרה לרוחב האוטומטי");
        b = onScreen(id);
        int edge = b.x + b.width;
        drag(edge, b.y + b.height / 2, 90, 0);
        int wide = rp.cardWidth();
        Rectangle b2 = onScreen(id);
        check(wide > auto + 70 && wide < auto + 130, "גרירת השפה הימנית 90 נקודות ימינה: הכרטיסים התרחבו (" + auto + " ← " + wide + ")");
        check(Math.abs(b2.x + b2.width - (edge + 90)) <= 3, "והשפה נשארה מתחת לעכבר — בלי שהכול יוקטן (" + (b2.x + b2.width) + " על המסך, העכבר ב-" + (edge + 90) + ")");
        shot("2-wider");
        b = onScreen(id);
        drag(b.x + b.width, b.y + b.height / 2, -260, 0);
        check(rp.cardWidth() < auto && rp.cardWidth() >= RecursionPanel.USER_MIN_W && rp.anyCut(), "גרירה שמאלה: הכרטיסים צרים יותר (" + rp.cardWidth() + ") — והשורה הארוכה נחתכת (כמו שהמשתמש בחר)");
        shot("3-narrow");
        b = onScreen(id);
        twice(b.x + b.width, b.y + b.height / 2);
        check(rp.cardWidth() == auto && !rp.anyCut(), "לחיצה כפולה על השפה הימנית: חזרה לרוחב האוטומטי (" + rp.cardWidth() + ")");

        // --- גובה: בכרטיס שתי שורות (if, return) — גרירה למעלה מראה רק את האחרונה, גרירה למטה / לחיצה כפולה מחזירה
        b = onScreen(id);
        int rows0 = rp.shownRows(id), h0 = b.height;
        drag(b.x + b.width / 2, b.y + b.height, 0, -(int) Math.round(20 * zoom));
        Rectangle b1 = onScreen(id);
        check(rows0 == 2 && rp.shownRows(id) == 1, "גרירת השפה התחתונה למעלה: מוצגת שורה אחת במקום " + rows0 + " (והשאר — \"ועוד שורה אחת לפני\")");
        shot("4-one-row");
        drag(b1.x + b1.width / 2, b1.y + b1.height, 0, (int) Math.round(60 * zoom));
        check(rp.shownRows(id) == 2 && onScreen(id).height == h0, "גרירה למטה: שוב כל השורות (לא יותר ממה שיש), ואותו גובה כמו בהתחלה");
        b = onScreen(id);
        drag(b.x + b.width / 2, b.y + b.height, 0, -(int) Math.round(20 * zoom));
        b = onScreen(id);
        twice(b.x + b.width / 2, b.y + b.height);
        check(rp.shownRows(id) == 2, "לחיצה כפולה על השפה התחתונה: חזרה לגובה הרגיל");
        // הגודל שנבחר נשאר כשעוברים צעד
        b = onScreen(id);
        drag(b.x + b.width, b.y + b.height / 2, 60, 0);
        int kept = rp.cardWidth();
        show(mid + 1);
        show(mid);
        check(kept > auto && rp.cardWidth() == kept, "הרוחב שהמשתמש בחר נשאר גם בצעדים הבאים (" + kept + ")");
        shot("5-kept");
    }

    /** השפה הימנית והתחתונה של הכרטיס נמצאות בתוך החלק שנראה (לא נגללו החוצה) */
    static boolean visibleEdge(int id) {
        Rectangle b = rp.cardBounds(id);
        if (b == null) return false;
        Rectangle vr = rp.getVisibleRect();
        return vr.contains(b.x + b.width, b.y + b.height / 2) && vr.contains(b.x + b.width / 2, b.y + b.height)
                && vr.contains(b.x + b.width + 100, b.y + b.height + 70);
    }

    static Rectangle onScreen(int id) {
        Rectangle b = rp.cardBounds(id);
        Point p = rp.getLocationOnScreen();
        return new Rectangle(p.x + b.x, p.y + b.y, b.width, b.height);
    }

    static void show(final int i) throws Exception {
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { v.showStep(i); } });
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { v.getRootPane().validate(); } });
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { } });
    }

    static void drag(int x, int y, int dx, int dy) throws Exception {
        robot.mouseMove(x, y);
        settle();
        robot.mousePress(InputEvent.BUTTON1_DOWN_MASK);
        int n = Math.max(Math.abs(dx), Math.abs(dy)) / 6 + 1;
        for (int i = 1; i <= n; i++) robot.mouseMove(x + dx * i / n, y + dy * i / n);
        settle();
        robot.mouseRelease(InputEvent.BUTTON1_DOWN_MASK);
        settle();
    }

    static void twice(int x, int y) throws Exception {
        robot.mouseMove(x, y);
        settle();
        for (int i = 0; i < 2; i++) {
            robot.mousePress(InputEvent.BUTTON1_DOWN_MASK);
            robot.mouseRelease(InputEvent.BUTTON1_DOWN_MASK);
        }
        settle();
    }

    static void settle() throws Exception {
        for (int i = 0; i < 3; i++) {
            Thread.sleep(120);
            SwingUtilities.invokeAndWait(new Runnable() { public void run() { } });
        }
    }

    static void shot(String name) throws Exception {
        settle();
        ImageIO.write(robot.createScreenCapture(v.getBounds()), "png", new File(shots, name + ".png"));
    }
}
