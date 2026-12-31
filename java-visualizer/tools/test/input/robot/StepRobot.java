import java.awt.Component;
import java.awt.Frame;
import java.awt.image.BufferedImage;
import java.io.File;
import java.lang.instrument.Instrumentation;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.List;
import javax.imageio.ImageIO;
import javax.swing.SwingUtilities;
import javax.swing.Timer;

/**
 * בודק את חלון "הרצה ויזואלית" האמיתי בתוכנית עם קלט מהמקלדת (input/ListInput.java) — כ-javaagent בתהליך של התוכנית:
 *   JAVA_TOOL_OPTIONS=-javaagent:step-robot.jar  STEP_ROBOT_OUT=<תיקייה לצילומים>  java ... LineByLine ListInput
 * - כשהתוכנית מחכה לקלט החלון לא קופץ לשם: נשארים בצעד שמוצג, והפס עם שדה ההקלדה מופיע רק בשורה שמחכה.
 * - אחרי הקלדה ממשיכים שורה אחר שורה (בלולאה: 17, 18, 19, 20, 21, 22) — ולא ישר לקלט הבא.
 * - ההפעלה האוטומטית עוצרת בקלט, וממשיכה לבד אחרי ההקלדה.
 * - ההנפשה "6-7" (FunAnim): כשמוקלד 67 — פעם אחת בלבד בהרצה.
 * מדפיס "  ok ..." / "  FAIL ..." ובסוף MARK-END (ל-stderr, כדי לא להתערבב בפלט של התוכנית).
 */
public class StepRobot {
    static Frame v;
    static int fails;
    /** stderr ב-UTF-8 (עברית), בלי תלות בקידוד של המערכת */
    static java.io.PrintStream err = System.err;

    public static void premain(String args, Instrumentation inst) {
        final String out = System.getenv("STEP_ROBOT_OUT");
        if (out == null) return;
        Thread t = new Thread(() -> {
            try {
                for (int i = 0; i < 600 && v == null; i++) {
                    Thread.sleep(200);
                    for (Frame f : Frame.getFrames()) if (f.getClass().getName().endsWith(".Viewer") && f.isShowing()) v = f;
                }
                if (v == null) return;   // התהליך של ה"אב" (בלי חלון)
                err = new java.io.PrintStream(new java.io.FileOutputStream(java.io.FileDescriptor.err), true, "UTF-8");
                run(new File(out));
            } catch (Throwable e) {
                e.printStackTrace();
                err.println("  FAIL חריגה: " + e);
            }
            err.println("MARK-END");
            err.flush();
            Runtime.getRuntime().halt(fails == 0 ? 0 : 1);
        }, "step-robot");
        t.setDaemon(true);
        t.start();
    }

    static void run(File shots) throws Exception {
        shots.mkdirs();
        check("התוכנית מחכה לקלט כבר בהתחלה", until(() -> waiting() && vis() == 4, 20000));
        Thread.sleep(600);
        check("...אבל החלון נשאר בצעד הראשון (לא קופץ לשורת הקלט), והפס עם שדה ההקלדה עוד לא מוצג: צעד " + (pos() + 1) + " מתוך " + vis(), pos() == 0 && !bar());
        check("במקום שדה ההקלדה: פס צר שאומר איפה מחכים (" + hint() + ")", hint().contains("מחכה לקלט מהמקלדת בשורה 11"));
        shot(shots, "1-start");
        call("next"); call("next");
        check("שורה אחר שורה עד לפני הקלט — הפס עוד מוסתר (שורה " + line() + ")", line() == 10 && !bar());
        call("next");
        check("בשורה שמחכה לקלט (11) — הפס מופיע", line() == 11 && pos() == vis() - 1 && until(StepRobot::bar, 3000));
        shot(shots, "2-wait");
        call("prev");
        check("חזרה אחורה — הפס נעלם; \"הבא\" — חוזר", !bar() && line() == 10);
        call("next");
        check("...ושוב בשורת הקלט", until(StepRobot::bar, 3000));
        type("5");
        check("אחרי ההקלדה: צעד הקלט (שורה 11), והפס נעלם", until(() -> pos() == 4 && line() == 11 && !bar(), 5000));
        check("התוכנית כבר מחכה לקלט הבא (שורה 16) — והחלון לא קפץ לשם", until(() -> waiting() && vis() == 9, 8000) && pos() == 4 && !bar());
        check("הפס הצר מעודכן לקלט הבא (" + hint() + ")", until(() -> hint().contains("בשורה 16"), 3000));
        int[] want = { 12, 13, 15, 16 };
        StringBuilder got = new StringBuilder();
        for (int w : want) { call("next"); got.append(line()).append(' '); }
        check("\"הבא\" עובר על כל שורה בדרך: 12 13 15 16 (" + got.toString().trim() + ")", got.toString().trim().equals("12 13 15 16"));
        check("בשורה 16 — הפס מופיע", until(StepRobot::bar, 3000));
        // השורה המסומנת מול הציור: curr = lst (13) — curr מצויר כבר בה (ולא רק בשורה הבאה)
        call("prev"); call("prev");
        check("בשורה 13 (curr = lst) curr כבר מצויר על החוליה 5 (" + at("curr") + ")", line() == 13 && at("curr").equals("5"));
        call("next"); call("next");
        check("לפני 67: אין הנפשה", fun() == null);
        type("67");
        check("הוקלד 67 — ההנפשה \"6-7\" מופיעה", until(() -> fun() != null, 3000));
        Thread.sleep(700);
        shot(shots, "3-six-seven");
        check("...ונעלמת לבד", until(() -> fun() == null, 6000));
        check("התוכנית מחכה לקלט שבתוך הלולאה (שורה 22) — והחלון נשאר בצעד הקלט", until(() -> waiting() && vis() == 16, 8000) && pos() == 9 && line() == 16);
        got.setLength(0);
        String on19 = "", on20 = "";
        for (int i = 0; i < 6; i++) {
            call("next");
            got.append(line()).append(' ');
            if (line() == 19) on19 = at("curr");
            if (line() == 20) on20 = at("curr");
        }
        check("curr = curr.getNext() (שורה 20): curr עובר ל-67 בשורה עצמה (" + on19 + " ← " + on20 + ")", on19.equals("5") && on20.equals("67"));
        check("בלולאה רואים כל שורה: 17 18 19 20 21 22 (" + got.toString().trim() + ")", got.toString().trim().equals("17 18 19 20 21 22"));
        shot(shots, "4-loop-wait");
        check("בשורה 22 — הפס מופיע", until(StepRobot::bar, 3000));
        type("67");
        Thread.sleep(900);
        check("67 בפעם השנייה — בלי הנפשה (פעם אחת בהרצה)", fun() == null);
        // הסיבוב השני: צעד הקלט, סוף הלולאה (23), ושוב 17-22
        check("מחכה לקלט הבא; נשארים בצעד הקלט", until(() -> waiting() && vis() == 24, 8000) && line() == 22 && !bar());
        // הסימן שליד מונה הצעדים: קפיצה לשורה שמחכה
        call("goToWait");
        check("לחיצה על סימן המקלדת קופצת לשורה שמחכה", pos() == vis() - 1 && until(StepRobot::bar, 3000));
        // הפעלה אוטומטית: עוצרת בקלט, וממשיכה לבד אחרי ההקלדה — עד הסוף
        for (int i = 0; i < 4; i++) call("prev");
        setSpeed();
        call("togglePlay");
        check("הפעלה אוטומטית: מתקדמת ועוצרת בשורה שמחכה לקלט, עם הפס", until(() -> pos() == vis() - 1 && bar() && !playing(), 20000));
        type("999");
        check("אחרי ההקלדה ההפעלה ממשיכה לבד, עד סוף התוכנית", until(() -> finished() && pos() == vis() - 1 && !playing(), 30000));
        check("בסוף: שורת הסיום (הלולאה נגמרה, return, ההדפסה ב-main)", vis() >= 27);
        shot(shots, "5-end");
    }

    interface Cond { boolean ok() throws Exception; }

    static boolean until(Cond c, long ms) throws Exception {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) {
            if (c.ok()) return true;
            Thread.sleep(100);
        }
        return c.ok();
    }

    static void check(String name, boolean ok) {
        if (!ok) fails++;
        err.println((ok ? "  ok  " : "  FAIL ") + name + (ok ? "" : "   [צעד " + safe(() -> pos() + 1) + "/" + safe(StepRobot::vis) + ", שורה " + safe(StepRobot::line) + "]"));
    }

    interface Val { Object get() throws Exception; }
    static Object safe(Val v) { try { return v.get(); } catch (Exception e) { return "?"; } }

    static Object field(String name) throws Exception {
        Field f = v.getClass().getDeclaredField(name);
        f.setAccessible(true);
        return f.get(v);
    }

    static int pos() throws Exception { return (Integer) field("pos"); }
    static int vis() throws Exception { return ((List<?>) field("vis")).size(); }
    static int line() throws Exception { return (Integer) field("codeLine"); }
    static boolean finished() throws Exception { return (Boolean) field("finished"); }
    /** שדה ההקלדה מוצג */
    static boolean bar() throws Exception {
        Object b = field("inputBar");
        Field f = b.getClass().getDeclaredField("field");
        f.setAccessible(true);
        return ((Component) f.get(b)).isShowing();
    }
    /** הפס הצר "מחכה לקלט בשורה N" (בלי שדה ההקלדה), והטקסט שלו */
    static String hint() throws Exception {
        Object b = field("inputBar");
        if (!((Component) b).isShowing() || bar()) return "";
        Field f = b.getClass().getDeclaredField("title");
        f.setAccessible(true);
        return ((javax.swing.JLabel) f.get(b)).getText();
    }
    static boolean playing() throws Exception { return ((Timer) field("player")).isRunning(); }

    /** הערך של החוליה שהמשתנה מצויר עליה עכשיו ("" — לא מצויר) */
    static String at(String var) throws Exception {
        Object panel = field("structs");
        Object step = get(panel, "step");
        for (Object view : (List<?>) get(step, "views")) {
            if (!view.getClass().getSimpleName().equals("ChainView")) continue;
            for (Object c : (List<?>) get(view, "cells")) if (((List<?>) get(c, "labels")).contains(var)) return String.valueOf(get(c, "value"));
        }
        return "";
    }

    static Object get(Object o, String name) throws Exception {
        for (Class<?> k = o.getClass(); k != null; k = k.getSuperclass())
            for (Field f : k.getDeclaredFields()) if (f.getName().equals(name)) { f.setAccessible(true); return f.get(o); }
        throw new NoSuchFieldException(name);
    }

    static boolean waiting() throws Exception {
        Method m = Class.forName("unit4.collectionsLib.Keyboard").getDeclaredMethod("waiting");
        m.setAccessible(true);
        return (Boolean) m.invoke(null);
    }

    static Object fun() throws Exception {
        Field f = Class.forName("unit4.collectionsLib.FunAnim").getDeclaredField("current");
        f.setAccessible(true);
        return f.get(null);
    }

    /** פעולה של החלון (next / prev / togglePlay / goToWait) — בחוט של Swing, כמו לחיצה */
    static void call(String name) throws Exception {
        final Method m = v.getClass().getDeclaredMethod(name);
        m.setAccessible(true);
        SwingUtilities.invokeAndWait(() -> { try { m.invoke(v); } catch (Exception e) { e.printStackTrace(); } });
        Thread.sleep(350);
    }

    static void setSpeed() throws Exception {
        final javax.swing.JSlider s = (javax.swing.JSlider) field("speed");
        SwingUtilities.invokeAndWait(() -> s.setValue(s.getMaximum()));
    }

    static void type(String text) throws Exception {
        Method m = Class.forName("unit4.collectionsLib.Keyboard").getDeclaredMethod("submit", String.class);
        m.setAccessible(true);
        m.invoke(null, text);
    }

    static void shot(File dir, String name) throws Exception {
        final BufferedImage img = new BufferedImage(v.getWidth(), v.getHeight(), BufferedImage.TYPE_INT_RGB);
        SwingUtilities.invokeAndWait(() -> v.paintAll(img.getGraphics()));
        ImageIO.write(img, "png", new File(dir, name + ".png"));
    }
}
