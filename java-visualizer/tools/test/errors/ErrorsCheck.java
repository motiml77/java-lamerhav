package unit4.collectionsLib;

import java.awt.Frame;
import java.awt.Rectangle;
import java.awt.Robot;
import java.awt.event.InputEvent;
import java.awt.event.KeyEvent;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

import javax.imageio.ImageIO;
import javax.swing.SwingUtilities;

/**
 * "קשה להבין כשיש בעיה בקוד" (דיווח של מורה) — שני החלונות האמיתיים, ב-xvfb, עם עכבר ומקלדת אמיתיים (Robot):
 *
 *   ErrorsCheck viewer <crash.trace> <ok.trace> <תיקייה לצילומים>
 *     התוכנית נעצרה בשגיאה (p.GetValue() כש-p הוא null): כבר בצעד הראשון יש פס אדום "התוכנית נעצרה בשגיאה בשורה 7, בפעולה Sum()"
 *     עם "מעבר לשגיאה"; הכפתור מעביר לצעד השגיאה — השורה מסומנת באדום, ובכרטיס כתוב איפה; צעד השגיאה הוא האחרון (אין אחריו
 *     "התוכנית הסתיימה" שמסתיר אותו). בהרצה בלי שגיאה — אין פס.
 *
 *   ErrorsCheck window <sample.errors> <nomain.errors> <תיקייה לצילומים> <יומן המעברים> <תיבת הדיווחים>
 *     חלון "שגיאות בקוד" (הקוד לא מתקמפל → חלון ההרצה לא נפתח): כרטיס לכל שגיאה; לחיצה על "מעבר לשורה" ו-Enter מעבירים לקובץ
 *     ולשורה של השגיאה; "דיווח על הבעיה" שומר דיווח בלי שורות הקוד.
 */
public class ErrorsCheck {
    static int fails = 0;
    static Robot robot;

    static void check(boolean ok, String what) {
        System.out.println((ok ? "  ok  " : "  FAIL ") + what);
        if (!ok) fails++;
    }

    static void settle() throws Exception {
        robot.waitForIdle();
        Thread.sleep(350);
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { } });
    }

    public static void main(String[] a) throws Exception {
        robot = new Robot();
        robot.setAutoDelay(30);
        if (a[0].equals("viewer")) viewer(a);
        else if (a[0].equals("empty")) empty(a);
        else window(a);
        System.out.println(fails == 0 ? "MARK-END" : "FAILED " + fails);
        System.exit(fails == 0 ? 0 : 1);
    }

    // ------------------------------------------------------------ חלון ההרצה

    static Viewer v;

    static Viewer open(String trace) throws Exception {
        TraceViewer.load(trace);
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { Viewer.open(); } });
        Viewer found = null;
        for (Frame f : Frame.getFrames()) if (f instanceof Viewer && f.isShowing()) found = (Viewer) f;
        final Viewer w = found;
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { w.setBounds(20, 10, 1360, 800); w.validate(); } });
        settle();
        Thread.sleep(800);
        return w;
    }

    static void show(final int step) throws Exception {
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { v.showStep(step); } });
        settle();
    }

    static void shot(Frame f, File dir, String name) throws Exception {
        dir.mkdirs();
        ImageIO.write(robot.createScreenCapture(f.getBounds()), "png", new File(dir, name + ".png"));
    }

    static void viewer(String[] a) throws Exception {
        File shots = new File(a[3]);
        if (a[1].equals("-")) {   // הרצה בלי שגיאה: אין פס
            v = open(a[2]);
            show(v.shownSteps() - 1);
            check(v.errorBarText() == null && !v.errorLineShown(), "הרצה שהסתיימה בלי שגיאה: אין פס אדום, והשורה לא מסומנת באדום");
            return;
        }
        v = open(a[1]);
        int n = v.shownSteps();
        String bar = v.errorBarText();
        String plain = bar == null ? "" : bar.replaceAll("[\u202A\u202C\u200F]", "");
        check(bar != null, "כבר בצעד הראשון (לפני שמגיעים לבעיה) מוצג הפס האדום: " + plain);
        check(plain.contains("התוכנית נעצרה בשגיאה") && plain.contains("שורה 7") && plain.contains("Sum()"), "בפס כתוב איפה: שורה 7, בפעולה Sum()");
        check(plain.contains("p.GetValue()") && plain.contains("null"), "...ומה קרה: p.GetValue() כש-p הוא null");
        check(v.errorBarJump() && !v.errorLineShown(), "בצעד הראשון יש בפס \"מעבר לשגיאה\", והשורה הנוכחית (צהובה) היא לא שורת השגיאה");
        shot(v, shots, "viewer-first-step");
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { v.errorBarClick(); } });
        settle();
        check(v.shownLine() == 7 && v.errorLineShown(), "\"מעבר לשגיאה\": מוצג צעד השגיאה — שורה 7 מסומנת באדום (שורה " + v.shownLine() + ")");
        check(!v.errorBarJump(), "בצעד השגיאה הכפתור \"מעבר לשגיאה\" נעלם (הפס נשאר)");
        shot(v, shots, "viewer-error-step");
        show(n - 1);
        check(v.errorLineShown() && v.shownLine() == 7, "צעד השגיאה הוא הצעד האחרון (" + n + ") — אין אחריו \"התוכנית הסתיימה\" שמסתיר אותו");
        Model.ProblemView card = null;
        Model.Step last = Recorder.step(Recorder.stepCount() - 1);
        for (Model.View w : last.views) if (w instanceof Model.ProblemView) card = (Model.ProblemView) w;
        String at = card == null || card.at == null ? "" : card.at.replaceAll("[\u202A\u202C]", "");
        check(last.kind == Model.Kind.ERROR && at.contains("שורה 7") && at.contains("Sum()"), "בכרטיס השגיאה כתוב איפה התוכנית נעצרה: " + at);
        show(0);
        check(v.errorBarText() != null && v.errorBarJump(), "חזרה לצעד הראשון: הפס והכפתור שוב מוצגים");
    }

    // ------------------------------------------------------------ if / for שנסגרים מיד ב-";"

    static String lines(java.util.List<EmptyBody.Warn> ws) {
        StringBuilder b = new StringBuilder();
        for (EmptyBody.Warn w : ws) b.append(b.length() > 0 ? "," : "").append(w.word).append('@').append(w.line);
        return b.toString();
    }

    /** ErrorsCheck empty <empty.trace> <תיקייה לצילומים>: הפס הצהוב מהצעד הראשון, השורות מסומנות — ובלי התראות שווא */
    static void empty(String[] a) throws Exception {
        // קודם המנתח עצמו, על קוד Java ו-C#: מה כן אזהרה ומה לא
        String java = "class A {\n  void f(int x) {\n    if (x > 0);\n      x++;\n    for (int i = 0; i < 3; i++);\n    while (x < 5) ;\n"
                + "    do { x++; } while (x < 9);\n    do x++; while (x < 12);\n    String s = \"if (a); for(;;);\"; // if (b);\n    /* while (c); */\n"
                + "    if (g(x, (x + 1))) { }\n    for (;;) { break; }\n    if (x == 1) x++;\n  }\n}\n";
        check(lines(EmptyBody.find(java)).equals("if@3,for@5,while@6"), "Java: if (...); / for (...); / while (...); — אזהרה; do-while, מחרוזות, הערות ו-if רגיל — לא (" + lines(EmptyBody.find(java)) + ")");
        String cs = "class A {\n  void F(int[] arr) {\n    foreach (int v in arr);\n    if (arr.Length > 0)\n      ;\n    string p = @\"c:\\dir; if (x);\";\n    char c = ';';\n  }\n}\n";
        check(lines(EmptyBody.find(cs)).equals("foreach@3,if@5"), "C#: foreach (...); וגם ; בשורה שאחרי ה-if — אזהרה; מחרוזת @\"...\" ותו ';' — לא (" + lines(EmptyBody.find(cs)) + ")");
        check(EmptyBody.find("class A { void f() { int x = 0; if (x > 0) { x++; } for (int i = 0; i < 3; i++) x++; } }").isEmpty(), "קוד תקין: בלי אזהרות");
        // ובחלון: CountBig עם for (...); ו-Main עם if (...); (וגם do-while ומחרוזת, שלא מסומנים)
        v = open(a[1]);
        String bar = v.warnBarText();
        String plain = bar == null ? "" : bar.replaceAll("[\u202A\u202C\u200F]", "");
        check(bar != null && plain.contains("שימו לב") && plain.contains("שורה 6") && plain.contains("for (...)") && plain.contains("הלולאה ריקה"), "כבר בצעד הראשון פס צהוב: " + plain);
        check(plain.contains("ועוד: שורה 16"), "...וגם השורה השנייה (if (x > 2); בשורה 16) מוזכרת בו");
        java.util.Set<Integer> marks = v.warnMarks();
        check(marks != null && marks.size() == 2 && marks.contains(6) && marks.contains(16), "בקוד מסומנות בדיוק שתי השורות (6, 16) — לא ה-do-while ולא המחרוזת: " + marks);
        check(v.errorBarText() == null, "התוכנית רצה עד הסוף — אין פס אדום של שגיאה");
        shot(v, new File(a[2]), "viewer-empty-body");
    }

    // ------------------------------------------------------------ חלון "שגיאות בקוד"

    static ErrorsWindow openErrors(String file) throws Exception {
        ErrorsWindow.main(new String[] { file });
        ErrorsWindow w = null;
        for (int i = 0; i < 40 && w == null; i++) {
            Thread.sleep(200);
            for (Frame f : Frame.getFrames()) if (f instanceof ErrorsWindow && f.isShowing()) w = (ErrorsWindow) f;
        }
        settle();
        Thread.sleep(600);
        return w;
    }

    static java.util.List<java.awt.Component> allComponents(java.awt.Container c) {
        java.util.List<java.awt.Component> out = new java.util.ArrayList<java.awt.Component>();
        for (java.awt.Component k : c.getComponents()) {
            out.add(k);
            if (k instanceof java.awt.Container) out.addAll(allComponents((java.awt.Container) k));
        }
        return out;
    }

    static String read(File f) throws Exception {
        return f.isFile() ? new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8) : "";
    }

    static void window(String[] a) throws Exception {
        File shots = new File(a[3]), log = new File(a[4]), reports = new File(a[5]);
        log.delete();
        boolean noMain = a[1].equals("-");
        final ErrorsWindow w = openErrors(noMain ? a[2] : a[1]);
        check(w != null, "חלון \"שגיאות בקוד\" נפתח: " + (w == null ? "" : w.head));
        if (w == null) return;
        if (noMain) {   // המקרה מהדיווח: Main כתובה בקובץ אבל נבלעה בפעולה שלפניה (חסרה })
            check(w.cardCount() == 1 && w.errs.get(0).line == 14 && w.errs.get(0).refLine == 5, "כרטיס אחד: Main בשורה 14, והשורה שבה נפתחה הפעולה שלא נסגרה (5)");
            check(w.errs.get(0).he.contains("נמצאת בתוך הפעולה Count") && w.errs.get(0).he.contains("חסרה סוגרת }"), "ההסבר: Main נמצאת בתוך הפעולה Count — חסרה סוגרת }");
            check(w.errs.get(0).text(14) != null && w.errs.get(0).text(14).contains("Main(") && w.errs.get(0).text(5) != null, "בכרטיס מוצגות שורות הקוד: שורת ה-Main, והשורה שבה נפתחה הפעולה");
            shot(w, shots, "errors-no-main");
            return;
        }
        check(w.head.contains("5 שגיאות") && w.cardCount() == 5, "בכותרת מספר השגיאות (5), וכרטיס לכל אחת: " + w.cardCount());
        ErrorsWindow.Err first = w.errs.get(0), second = w.errs.get(1);
        check(first.line == 6 && first.id.equals("CS1002") && first.he.contains("חסר ;"), "כרטיס 1: שורה 6 — \"חסר ; (נקודה-פסיק) בסוף הפקודה\"");
        check(second.line == 9 && second.he.replaceAll("[\u202A\u202C]", "").contains("אולי הכוונה ל-GetValue"), "כרטיס 2: שורה 9 — getValue: \"אולי הכוונה ל-GetValue?\"");
        check(first.text(6) != null && first.text(6).contains("int sum = 0") && first.text(5) != null && first.text(7) != null, "בכרטיס מוצגת שורת הקוד של השגיאה, עם השורות שלפניה ואחריה");
        shot(w, shots, "errors-window");
        // "מעבר לשורה" של השגיאה השנייה — בלחיצת עכבר אמיתית
        Rectangle jb = w.jumpBounds(1);
        check(jb != null, "בכל כרטיס יש כפתור \"מעבר לשורה\"");
        if (jb != null) {
            java.awt.Point o = w.getLocationOnScreen();
            robot.mouseMove(o.x + jb.x + jb.width / 2, o.y + jb.y + jb.height / 2);
            robot.mousePress(InputEvent.BUTTON1_DOWN_MASK);
            robot.mouseRelease(InputEvent.BUTTON1_DOWN_MASK);
            for (int i = 0; i < 30 && !read(log).contains("\t9\t"); i++) Thread.sleep(150);
            String got = read(log).trim();
            check(got.startsWith("JUMP\t") && got.contains("Program.cs\t9\t22"), "לחיצה על הכפתור של כרטיס 2: מעבר ל-Program.cs, שורה 9, עמודה 22 — " + got.replace('\t', ' '));
        }
        // הכפתורים לא לוקחים את הפוקוס: ב-Windows, Enter על כפתור עם פוקוס לוחץ עליו — כך Enter סגר את החלון ב-Visual Studio אמיתי
        final boolean[] focusable = new boolean[1];
        SwingUtilities.invokeAndWait(new Runnable() { public void run() {
            for (java.awt.Component c : allComponents(w.getContentPane())) if (c instanceof javax.swing.JButton && c.isFocusable()) focusable[0] = true;
        } });
        check(!focusable[0], "אף כפתור בחלון לא מקבל פוקוס (Enter תמיד = מעבר לשורה, ולא סגירה)");
        // Enter — השגיאה הראשונה
        log.delete();
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { w.toFront(); w.requestFocus(); } });
        settle();
        robot.keyPress(KeyEvent.VK_ENTER);
        robot.keyRelease(KeyEvent.VK_ENTER);
        for (int i = 0; i < 30 && !read(log).contains("\t6\t"); i++) Thread.sleep(150);
        check(read(log).contains("Program.cs\t6\t20"), "Enter: מעבר לשגיאה הראשונה (שורה 6) — " + read(log).trim().replace('\t', ' '));
        // "דיווח על הבעיה": נשמר בתיבת היוצא, עם ההסברים — ובלי שורות הקוד של התלמיד
        SwingUtilities.invokeAndWait(new Runnable() { public void run() { w.reportButton().doClick(); } });
        File saved = null;
        for (int i = 0; i < 60 && saved == null; i++) {
            Thread.sleep(200);
            File[] fs = reports.listFiles();
            if (fs != null) for (File f : fs) if (f.getName().endsWith(".json")) saved = f;
        }
        String json = saved == null ? "" : read(saved);
        check(saved != null && json.contains("visual-run") && json.contains("errors-window") && json.contains("CS1002"), "\"דיווח על הבעיה\": הדיווח נשמר בתיבת היוצא (visual-run, עם הודעות השגיאה)");
        check(saved != null && !json.contains("int sum = 0") && !json.contains("C:\\\\Users\\\\student"), "...בלי שורות הקוד ובלי תיקיית המשתמש");
        settle();
        check(!w.reportButton().isEnabled(), "אחרי הדיווח: הכפתור כבוי, ומוצגת תודה");
        shot(w, shots, "errors-reported");
    }
}
