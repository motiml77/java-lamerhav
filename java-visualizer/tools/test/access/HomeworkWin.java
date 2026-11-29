package il.lamerhav.dsviz;

import java.awt.Font;
import java.awt.Window;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import unit4.collectionsLib.Theme;

/**
 * שיעורי בית והגשה בלי אינטרנט ב-Windows, כמו אצל תלמידה ששם המשתמש שלה ב-Windows בעברית — מה ש-HomeworkIt / OutboxIt
 * (שרצות בתיקיות בדיקה: dsviz.home / dsviz.submits) לא רואות:
 *   המקומות האמיתיים במחשב — הכניסה ותיבת היוצא ב-%LOCALAPPDATA%\Lamerhav\.cache (submits), קובץ ההתקדמות ב-%USERPROFILE%\.dsviz,
 *   בתיקיות עם שמות בעברית; הגשה בלי אינטרנט נשמרת שם, ונשלחת לבד ברקע כשהשרת חוזר (בלי לפתוח כלום); תהליך חדש (התוכנה
 *   נפתחת) מוצא אותה לפי אותם משתני סביבה ושולח;
 *   חלון המאגר האמיתי על שולחן העבודה של Windows: הכפתור הזוהר, הרשימה, "נשמר במחשב", "שיעורי הבית הוגשו ✓" — צילום מסך
 *   אמיתי (Robot), ובדיקה שכל תו בטקסטים (עברית, ✓, ״, ·, —) מוצג בגופן שהחלון מצייר בו (Heebo + הגופנים החלופיים של Windows),
 *   כלומר בלי ריבועים במקום תווים.
 * הדרייבר (homework-win.ps1) מריץ את התהליך עם LOCALAPPDATA / APPDATA / ProgramData / USERPROFILE בתיקיות עם שמות בעברית.
 * הנתיבים העבריים מגיעים רק דרך משתני הסביבה (כמו ב-Windows אמיתי) — לא בשורת הפקודה: java ב-Windows שהקידוד שלו לא עברי
 * מפענח את שורת הפקודה בקידוד של Windows (ראו installer/automata.ps1 -JavaPath).
 *   java ... HomeworkWin <שרת> <אמולטור auth> <תיקיית עבודה> <צילומים> <dsviz.jar / תיקיית המחלקות> <תיקיית bank>
 *   (ותהליך הבן: HomeworkWin --child <אלפיות שנייה>)
 */
public class HomeworkWin {
    static int pass, fail;
    static final String OFFLINE = "http://127.0.0.1:9";

    static void check(String name, boolean ok, Object got) {
        if (ok) pass++; else fail++;
        System.out.println((ok ? "  ok   " : "  FAIL ") + name + (ok ? "" : "  ← " + got));
    }

    static boolean hebrew(String s) {
        return s != null && s.matches("(?s).*[\\u0590-\\u05FF].*");
    }

    static String read(File f) {
        try { return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8); } catch (Exception e) { return ""; }
    }

    /** התווים בטקסט שהגופן לא יכול להציג (בלי רווחים ותווי כיווניות) — ריבוע על המסך */
    static String missing(Font f, String s) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < s.length(); ) {
            int cp = s.codePointAt(i);
            i += Character.charCount(cp);
            if (Character.isWhitespace(cp) || Character.getType(cp) == Character.FORMAT) continue;
            if (!f.canDisplay(cp)) b.append(String.format("U+%04X '%s' ", cp, new String(Character.toChars(cp))));
        }
        return b.toString();
    }

    static void glyphs(String where, Font f, String text) {
        String m = missing(f, text);
        check(where + ": כל התווים מוצגים (" + f.getFontName() + ")", m.isEmpty(), m + "ב-'" + text + "'");
    }

    /** הגופנים שהכפתור מצייר בהם (BankVsHomework.paintComponent) */
    static void buttonGlyphs(String where) throws Exception {
        final BankHomework h = SubmitIt.ui(() -> BankVsWindow.current.homework);
        glyphs(where + " — השורה הראשונה", Theme.z(RtlDialog.bold().deriveFont(13.5f)), h.headline());
        glyphs(where + " — השורה השנייה", Theme.z(RtlDialog.small().deriveFont(12f)), h.detail());
    }

    /** הגופנים של שורות הרשימה (BankVsHomework.Row.paintComponent): התגית, השם, הנושא */
    static void listGlyphs(String where) throws Exception {
        final BankHomework h = SubmitIt.ui(() -> BankVsWindow.current.homework);
        for (BankHomework.Sheet s : h.sheets) {
            glyphs(where + " — כותרת " + s.title, Theme.z(RtlDialog.bold().deriveFont(12.5f)), s.title + " " + h.dueLine(s));
            for (BankHomework.Item i : s.items) {
                glyphs(where + " — תגית " + i.bankId, Theme.z(RtlDialog.bold().deriveFont(11.5f)), BankHomework.status(i));
                glyphs(where + " — " + i.bankId, Theme.z(RtlDialog.bold().deriveFont(13f)), i.title + "  ·  " + i.topic);
            }
        }
    }

    static Account.Result submit(String id, String topic, String title) throws Exception {
        return OutboxIt.submit(id, topic, title);
    }

    static boolean waitFor(java.util.concurrent.Callable<Boolean> c, long ms) throws Exception {
        return OutboxIt.waitFor(c, ms);
    }

    static void screen(String name) throws Exception {
        HomeworkIt.screen(name);
    }

    public static void main(String[] a) throws Exception {
        BankVsWindow.goToExerciseDry = true;   // שיעורי הבית שולחים ישר לתרגיל — בבדיקה רק בודקים לאן (lastGoTo), בלי ליצור באמת
        if (a.length > 0 && a[0].equals("--child")) { child(a); return; }
        if (!System.getProperty("os.name", "").toLowerCase().contains("win")) { System.out.println("HomeworkWin — רק ב-Windows"); System.exit(2); }
        AccountIt.server = a[0];
        AccountIt.auth = a[1];
        File shots = new File(a[3]);
        shots.mkdirs();
        HomeworkIt.shots = shots;
        File lib = new File(a[4]);
        final String real = a[0];
        // שם המשתמש בעברית: התיקיות של Windows מגיעות ממשתני הסביבה (homework-win.ps1)
        String local = System.getenv("LOCALAPPDATA"), roaming = System.getenv("APPDATA"), profile = System.getenv("USERPROFILE");
        System.setProperty("user.home", profile);
        File home = new File(profile);
        check("LOCALAPPDATA, APPDATA ו-USERPROFILE — בתיקיות עם שמות בעברית (שם משתמש בעברית)", hebrew(local) && hebrew(roaming) && hebrew(profile) && home.isDirectory(),
                local + " | " + roaming + " | " + profile);
        System.setProperty("dsviz.worker", real);
        System.setProperty("dsviz.passKey", Json.str(Json.obj(Json.parse(AccountIt.get(real + "/v1/access/key"))).get("spki")));
        System.setProperty("dsviz.noOpen", "true");
        System.setProperty("dsviz.bank", a[5]);
        System.setProperty("dsviz.submitRetryMs", "1500");
        // בלי dsviz.home / dsviz.machineDir / dsviz.submits / dsviz.bankProgress — המקומות האמיתיים של התוכנה ב-Windows
        for (String k : new String[] { "dsviz.home", "dsviz.machineDir", "dsviz.submits", "dsviz.bankProgress", "dsviz.machine" }) System.clearProperty(k);
        Account.resetForTest();
        Account.browser = AccountIt::fakeBrowser;

        String admin = AccountIt.idToken("motiml77@gmail.com");
        String teacher = "win.teacher" + System.nanoTime() + "@test.dev";
        AccountIt.api("POST", "/v1/admin/teacher", admin, "{\"create\":true,\"email\":\"" + teacher + "\",\"name\":\"רינה אברהם\",\"school\":\"תיכון לדוגמה\",\"seats\":2}");
        String code = Json.str(Json.obj(Json.obj(Json.parse(AccountIt.api("GET", "/v1/admin/teacher?email=" + teacher, admin, null))).get("teacher")).get("code"));
        final String tt = AccountIt.idToken(teacher);
        String due = LocalDate.now(ZoneId.of("Asia/Jerusalem")).plusDays(3).toString();
        AccountIt.api("POST", "/v1/me/homework", tt, "{\"op\":\"save\",\"classId\":\"\",\"items\":[\"stack-sum-size\",\"queue-sum-even\",\"tree-count-sum\"],\"title\":\"חזרה לבוחן — מחסנית ותור\",\"due\":\"" + due + "\"}");

        final String st = "win.pupil" + System.nanoTime() + "@test.dev";
        AccountIt.browserEmail = st;
        check("התלמידה נכנסת ומצטרפת למורה", Account.signIn("student", null, null, 30000).ok() && Account.studentJoin(code, false).ok() && "student".equals(Submit.mode()), Submit.mode());
        File secure = new File(new File(local, "Lamerhav"), ".cache");
        String[] inSecure = secure.list();
        check("הכניסה נשמרה במקום של Windows: %LOCALAPPDATA%\\Lamerhav\\.cache (בתיקייה העברית)", Account.secureUserDir().getAbsoluteFile().equals(secure.getAbsoluteFile())
                && inSecure != null && inSecure.length > 0, Account.secureUserDir() + " " + Arrays.toString(inSecure));
        final File outbox = new File(secure, "submits");
        check("תיבת היוצא: %LOCALAPPDATA%\\Lamerhav\\.cache\\submits", Submit.outbox().getAbsoluteFile().equals(outbox.getAbsoluteFile()), Submit.outbox());

        File src = new File(home, "Documents\\מבני נתונים\\src");
        src.mkdirs();
        BankVs.configure(new String[] { "bank", src.getPath(), "--ij", "--lib", lib.getPath(), "--java", SolutionCheck.javaOf(System.getProperty("java.home")), "--project", "Demo",
            "--store", new File(home, ".dsviz\\solutions.json").getPath() });
        BankSubmit.resetGradesClock();
        BankSubmit.syncGrades();
        check("שיעורי הבית הגיעו (3 שאלות להגשה)", BankHomework.current() != null && BankHomework.current().pending().size() == 3, BankHomework.current() == null ? "" : BankHomework.current().label());
        // חלון המאגר של IntelliJ (--ij): ההתקדמות ב-~/.dsviz/bank-progress-ij.json (BankVs.init)
        final File progress = new File(System.getProperty("dsviz.bankProgress"));
        check("קובץ ההתקדמות (עם שיעורי הבית) — %USERPROFILE%\\.dsviz\\bank-progress-ij.json, בתיקייה העברית",
                progress.getAbsoluteFile().equals(new File(home, ".dsviz\\bank-progress-ij.json").getAbsoluteFile()) && read(progress).contains("stack-sum-size"), progress + " (" + progress.length() + ")");

        // ---------------------------------------------------------------- החלון האמיתי על שולחן העבודה של Windows
        SubmitIt.ui(() -> { BankVsWindow.open(null, null); return null; });
        check("חלון המאגר: הכפתור 'שיעורי בית מהמורה' זוהר", HomeworkIt.waitUi(() -> BankVsWindow.current != null && BankVsWindow.current.hwButton.isShowing()
                && BankVsWindow.current.hwButton.glowing(), 10000), HomeworkIt.buttonText());
        check("הטקסט: '3 שאלות להגשה · להגשה עד " + BankHomework.dueText(due) + "'", HomeworkIt.buttonText().endsWith("3 שאלות להגשה · להגשה עד " + BankHomework.dueText(due)), HomeworkIt.buttonText());
        String fam = SubmitIt.ui(() -> Theme.ui.getFamily() + " / " + RtlDialog.bold().getFontName());
        System.out.println("  ..   הגופן של החלון: " + fam + " · Look and Feel: " + javax.swing.UIManager.getLookAndFeel().getName());
        buttonGlyphs("הכפתור הזוהר");
        screen("w1-glowing");
        HomeworkIt.clickButton();
        check("לחיצה — הרשימה נפתחת", HomeworkIt.popupShown(), "");
        listGlyphs("הרשימה");
        screen("w2-list");
        SubmitIt.ui(() -> { BankVsHomework.list.setVisible(false); return null; });

        // ---------------------------------------------------------------- בלי אינטרנט: נשמרת בתיקייה העברית, ונשלחת לבד ברקע
        System.setProperty("dsviz.worker", OFFLINE);
        check("בלי אינטרנט: ההגשה נשמרה במחשב (queued)", "queued".equals(submit("stack-sum-size", "מחסנית", "סכום וגודל של מחסנית").status) && Submit.waiting() == 1, Submit.waiting());
        File[] q = outbox.listFiles();
        check("הקובץ נמצא בתיבת היוצא (בתיקייה עם השם העברי)", q != null && q.length >= 1, q == null ? "אין תיקייה" : Arrays.toString(q));
        check("חוט הרקע מנסה שוב", Submit.retrying(), "");
        check("בקובץ ההתקדמות: 'נשמרה במחשב'", read(progress).matches("(?s).*\"stack-sum-size\":\\{[^}]*submitQueued.*"), "");
        check("החלון: שתי שאלות להגשה, אחת נשמרה במחשב", HomeworkIt.waitUi(() -> BankVsWindow.current.homework != null && BankVsWindow.current.homework.pending().size() == 2, 5000), HomeworkIt.buttonText());
        SubmitIt.ui(() -> { BankVsWindow.current.homeworkClicked(); return null; });
        Thread.sleep(400);
        check("ברשימה: 'נשמר במחשב — יישלח כשיהיה אינטרנט'", BankVsHomework.listShown.contains("ITEM stack-sum-size סכום וגודל של מחסנית · מחסנית · " + BankHomework.WAITING), BankVsHomework.listShown);
        listGlyphs("הרשימה (נשמר במחשב)");
        screen("w3-waiting-list");
        SubmitIt.ui(() -> { BankVsHomework.list.setVisible(false); return null; });
        Thread.sleep(2500);
        check("כל עוד אין אינטרנט — ממשיכה לחכות", Submit.waiting() == 1, Submit.waiting());
        System.setProperty("dsviz.worker", real);
        long t0 = System.currentTimeMillis();
        check("השרת חזר — נשלחה לבד ברקע (בלי שום פעולה)", waitFor(() -> Submit.waiting() == 0, 12000), Submit.waiting());
        System.out.println("  ..   נשלחה אחרי " + (System.currentTimeMillis() - t0) + " אלפיות שנייה");
        check("אצל המורה: ההגשה הגיעה", waitFor(() -> OutboxIt.atTeacher(tt, st).contains("stack-sum-size"), 6000), OutboxIt.atTeacher(tt, st));
        File[] left = outbox.listFiles();
        check("תיבת היוצא ריקה (הקובץ נמחק)", left == null || left.length == 0 || Submit.waiting() == 0, left == null ? "" : Arrays.toString(left));
        check("החלון הפתוח התעדכן: שתי שאלות להגשה, בלי 'נשמר במחשב'", HomeworkIt.waitUi(() -> BankVsWindow.current.homework != null
                && BankVsWindow.current.homework.pending().size() == 2 && BankVsWindow.current.homework.waiting().isEmpty(), 6000), HomeworkIt.buttonText());

        // ---------------------------------------------------------------- תהליך חדש (התוכנה נפתחת) — אותם משתני סביבה, אותה תיבת יוצא
        System.setProperty("dsviz.submitRetryMs", "600000");
        System.setProperty("dsviz.worker", OFFLINE);
        check("בלי אינטרנט: עוד הגשה נשמרה (queue-sum-even)", "queued".equals(submit("queue-sum-even", "תור", "סכום תור וזוגיים").status) && Submit.waiting() == 1, Submit.waiting());
        SubmitIt.ui(() -> { BankVsWindow.current.frame.dispose(); return null; });
        List<String> cmd = new ArrayList<String>();
        cmd.add(new File(System.getProperty("java.home"), "bin\\java.exe").getPath());
        for (String k : new String[] { "dsviz.passKey", "dsviz.noOpen", "dsviz.bank" }) cmd.add("-D" + k + "=" + System.getProperty(k));
        cmd.add("-Ddsviz.worker=" + real);
        cmd.add("-Djava.awt.headless=true");
        cmd.add("-Dstdout.encoding=UTF-8");
        cmd.add("-cp");
        cmd.add(System.getProperty("java.class.path"));
        cmd.add(HomeworkWin.class.getName());
        cmd.add("--child");
        cmd.add("20000");
        Process child = new ProcessBuilder(cmd).redirectErrorStream(true).start();   // יורש את משתני הסביבה (התיקיות העבריות)
        String out = new String(OutboxIt.readAll(child.getInputStream()), StandardCharsets.UTF_8).trim();
        int rc = child.waitFor();
        System.out.println("  ..   " + out.replace("\n", "\n  ..   "));
        check("תהליך חדש: מצא את תיבת היוצא בתיקייה העברית ושלח את מה שחיכה", rc == 0 && out.contains("CHILD before=1 after=0") && out.contains("CHILD outbox=" + outbox.getAbsolutePath()), out);
        check("אצל המורה: ההגשה הגיעה", waitFor(() -> OutboxIt.atTeacher(tt, st).contains("queue-sum-even"), 6000), OutboxIt.atTeacher(tt, st));

        // ---------------------------------------------------------------- הכול הוגש: רגוע, "שיעורי הבית הוגשו ✓"
        System.setProperty("dsviz.worker", real);
        check("הגשה אחרונה (tree-count-sum)", "ok".equals(submit("tree-count-sum", "עץ בינארי", "מספר הצמתים וסכום העץ").status), "");
        BankSubmit.resetGradesClock();
        BankSubmit.syncGrades();
        SubmitIt.ui(() -> { BankVsWindow.open(null, null); return null; });
        check("הכול הוגש: 'שיעורי הבית הוגשו ✓', בלי זוהר", HomeworkIt.waitUi(() -> BankVsWindow.current != null && BankVsWindow.current.homework != null
                && BankVsWindow.current.homework.allDone() && !BankVsWindow.current.hwButton.glowing(), 8000) && HomeworkIt.buttonText().startsWith("שיעורי הבית הוגשו ✓"), HomeworkIt.buttonText());
        buttonGlyphs("הכפתור הרגוע");
        screen("w4-calm");
        HomeworkIt.clickButton();
        check("ברשימה: '✓ הוגש' לכל השאלות", BankVsHomework.listShown.contains("ITEM tree-count-sum מספר הצמתים וסכום העץ · עץ בינארי · ✓ הוגש"), BankVsHomework.listShown);
        listGlyphs("הרשימה (הכול הוגש)");
        screen("w5-calm-list");
        SubmitIt.ui(() -> { BankVsHomework.list.setVisible(false); return null; });

        for (Window w : Window.getWindows()) w.dispose();
        System.out.println("\n" + pass + " עברו, " + fail + " נכשלו");
        System.exit(fail == 0 ? 0 : 1);
    }

    /** תהליך הבן: מה שהתוכנה עושה כשהיא נפתחת (UpdateCheck.start) — עם התיקיות מאותם משתני סביבה */
    static void child(String[] a) throws Exception {
        System.setProperty("user.home", System.getenv("USERPROFILE"));
        long end = System.currentTimeMillis() + Long.parseLong(a[1]);
        int before = Submit.waiting();
        System.out.println("CHILD outbox=" + Submit.outbox().getAbsolutePath());
        UpdateCheck.start("-FromIde");
        while (System.currentTimeMillis() < end && Submit.waiting() > 0) Thread.sleep(200);
        System.out.println("CHILD before=" + before + " after=" + Submit.waiting());
        System.exit(before > 0 && Submit.waiting() == 0 ? 0 : 3);
    }
}
