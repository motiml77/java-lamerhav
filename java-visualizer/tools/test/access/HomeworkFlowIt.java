package il.lamerhav.dsviz;

import java.awt.Component;
import java.awt.Graphics2D;
import java.awt.KeyboardFocusManager;
import java.awt.Window;
import java.awt.image.BufferedImage;
import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import javax.imageio.ImageIO;
import javax.swing.JFrame;
import javax.swing.JPopupMenu;
import javax.swing.JTextField;
import javax.swing.SwingUtilities;
import javax.swing.UIManager;

/**
 * "התלמיד" בתרחיש של שיעורי הבית (worker/test/homework-e2e.mjs): הקוד האמיתי של הלקוח — Account (כניסה עם Google דרך הדפדפן
 * המדומה של AccountIt, עמדת מחשב), Submit (הגשה למורה, תיבת היוצא, ניסיון חוזר), BankSubmit / BankProgress / BankHomework
 * (הציונים ושיעורי הבית מהשרת), חלון המאגר (BankVsWindow, Swing) וחלון השאלה (BankVsFloat).
 * התרחיש עצמו (המורה בדפדפן, מה מצופה) — בצד של node: כאן רק פקודות. שורה אחת של JSON בכל פקודה ב-stdin, והתשובה בשורה
 * שמתחילה ב-"@@ " ב-stdout. כל מחשב (pc) ומשתמש במחשב (user) — תיקייה משלו (הכניסה, תיבת היוצא, קובץ ההתקדמות).
 *   java ... HomeworkFlowIt <שרת> <אמולטור auth> <תיקיית עבודה> <צילומים> <dsviz.jar / תיקיית המחלקות> <תיקיית bank>
 */
public class HomeworkFlowIt {
    static final String OFFLINE = "http://127.0.0.1:9";
    static String real;
    static File work, shots;
    static PrintStream out;

    public static void main(String[] a) throws Exception {
        BankVsWindow.goToExerciseDry = true;   // שיעורי הבית שולחים ישר לתרגיל — בבדיקה רק בודקים לאן (lastGoTo), בלי ליצור באמת
        out = new PrintStream(new java.io.FileOutputStream(java.io.FileDescriptor.out), true, "UTF-8");
        real = a[0];
        AccountIt.server = a[0];
        AccountIt.auth = a[1];
        work = new File(a[2]);
        shots = new File(a[3]);
        shots.mkdirs();
        File lib = new File(a[4]);
        System.setProperty("dsviz.worker", real);
        System.setProperty("dsviz.passKey", Json.str(Json.obj(Json.parse(AccountIt.get(real + "/v1/access/key"))).get("spki")));
        System.setProperty("dsviz.noOpen", "true");
        System.setProperty("dsviz.bank", a[5]);
        System.setProperty("user.home", new File(work, "home").getPath());
        System.setProperty("dsviz.bankProgress", new File(work, "boot/progress.json").getPath());
        Account.browser = AccountIt::fakeBrowser;
        File src = new File(work, "project/src");
        src.mkdirs();
        BankVs.configure(new String[] { "bank", src.getPath(), "--ij", "--lib", lib.getPath(), "--java", SolutionCheck.javaOf(System.getProperty("java.home")), "--project", "Demo",
            "--store", new File(work, "solutions.json").getPath() });
        reply(0, ok("ready", true, "laf", UIManager.getLookAndFeel().getName()));
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        String line;
        while ((line = in.readLine()) != null) {
            if (line.trim().isEmpty()) continue;
            Map<String, Object> m = Json.obj(Json.parse(line));
            int id = ((Number) m.get("id")).intValue();
            String cmd = Json.str(m.get("cmd"));
            if ("quit".equals(cmd)) break;
            Map<String, Object> r;
            try {
                r = handle(cmd, m);
            } catch (Throwable e) {
                java.io.StringWriter sw = new java.io.StringWriter();
                e.printStackTrace(new java.io.PrintWriter(sw));
                r = new LinkedHashMap<String, Object>();
                r.put("ok", Boolean.FALSE);
                r.put("error", sw.toString());
            }
            reply(id, r);
        }
        for (Window w : Window.getWindows()) w.dispose();
        System.exit(0);
    }

    static void reply(int id, Map<String, Object> r) {
        r.put("id", (double) id);
        out.println("@@ " + Json.write(r));
    }

    static Map<String, Object> ok(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("ok", Boolean.TRUE);
        for (int i = 0; i + 1 < kv.length; i += 2) m.put((String) kv[i], norm(kv[i + 1]));
        return m;
    }

    /** ערכים ש-Json.write יודע לכתוב */
    static Object norm(Object v) {
        if (v instanceof Integer || v instanceof Long) return ((Number) v).doubleValue();
        if (v instanceof java.util.Collection) {
            List<Object> l = new ArrayList<Object>();
            for (Object o : (java.util.Collection<?>) v) l.add(norm(o));
            return l;
        }
        return v;
    }

    static String s(Map<String, Object> m, String k) {
        return Json.str(m.get(k));
    }

    static <T> T ui(java.util.concurrent.Callable<T> c) throws Exception {
        return SubmitIt.ui(c);
    }

    static Map<String, Object> handle(String cmd, Map<String, Object> m) throws Exception {
        switch (cmd) {
            case "use": {   // מחשב + משתמש של מערכת ההפעלה: הכניסה, תיבת היוצא (dsviz.home/submits) וקובץ ההתקדמות — שלהם
                ui(() -> { for (Window w : Window.getWindows()) w.dispose(); return null; });
                AccountIt.use(work, s(m, "pc"), s(m, "user"));
                System.setProperty("dsviz.bankProgress", new File(work, s(m, "pc") + "/" + s(m, "user") + "/progress.json").getPath());
                return ok("mode", Submit.mode());
            }
            case "signin": {
                AccountIt.browserEmail = s(m, "email");
                Account.Result r = Account.signIn("student", null, null, 30000);
                ui(() -> { AccessGate.changed(); return null; });
                return ok("status", r.status, "mode", Submit.mode(), "teacher", Submit.teacher());
            }
            case "refresh": {   // בדיקת הכרטיס מול השרת (כמו בפתיחה של התוכנה): המורה, features
                Account.Result r = Account.refresh();
                return ok("status", r.status, "mode", Submit.mode(), "teacher", Submit.teacher(), "homeworkFeature", Account.serverHas(false, "homework"));
            }
            case "station": {
                Account.Result r = Account.claimStation(s(m, "code"), s(m, "name"));
                return ok("status", r.status, "mode", Submit.mode());
            }
            case "server": {   // לאן התוסף פונה: השרת המקומי / "בלי אינטרנט" / שרת ישן (proxy)
                String u = s(m, "url");
                System.setProperty("dsviz.worker", u.equals("offline") ? OFFLINE : u.equals("real") ? real : u);
                return ok();
            }
            case "retryMs":
                System.setProperty("dsviz.submitRetryMs", s(m, "ms"));
                return ok();
            case "sync": {   // מה שחלון המאגר / חלון השאלה עושים ברקע: הציונים ושיעורי הבית מהשרת
                BankSubmit.resetGradesClock();
                BankSubmit.syncGrades();
                return hwState();
            }
            case "hw":
                return hwState();
            case "work": {   // מה שהשרת מחזיר ללקוח (Account.studentWork)
                Account.Result r = Account.studentWork();
                return ok("status", r.status, "body", r.body);
            }
            case "submit": {   // כמו "הגשה" בחלון השאלה (BankVsFloat.send): Submit.send, ואחר כך flushAsync והרישום במחשב
                BankStore.Question q = BankVs.store.find(s(m, "q"));
                Map<String, String> files = new LinkedHashMap<String, String>();
                files.put("Targil.java", "public class Targil {\n    // " + q.id + " · " + s(m, "tag") + "\n    public static void main(String[] args) {\n        System.out.println(1);\n    }\n}\n");
                Submit.Work w = BankSubmit.work(q, BankVs.topicTitle(q.topic), files, "Targil", BankVs.ext(), BankVs.ide());
                Account.Result r = Submit.send(w);
                if (r.ok() || "queued".equals(r.status)) {
                    Submit.flushAsync();
                    if ("student".equals(Submit.mode())) BankProgress.get().submitted(q.id, Submit.teacher(), "queued".equals(r.status));
                }
                return ok("status", r.status, "message", r.message, "waiting", Submit.waiting(), "at", r.body == null ? "" : Json.str(r.body.get("at")),
                        "topic", w.topic, "title", w.title, "level", w.level);
            }
            case "outbox":
                return ok("waiting", Submit.waiting(), "ids", new ArrayList<String>(Submit.waitingIds()), "retrying", Submit.retrying());
            case "flush":
                return ok("sent", Submit.flush(), "waiting", Submit.waiting());
            case "flushAsync":
                Submit.flushAsync();
                return ok();
            case "note": {   // מה שחלון השאלה כותב מתחת ל"שלח תשובה" (BankProgress — גם בלי אינטרנט)
                String q = s(m, "q");
                return ok("submitted", BankProgress.get().submittedNote(q, Submit.teacher()), "grade", BankProgress.get().gradeNote(q));
            }
            case "child": {   // תהליך חדש — כמו כשהתוכנה נפתחת (UpdateCheck.start)
                List<String> c = new ArrayList<String>();
                c.add(new File(System.getProperty("java.home"), "bin/java").getPath());
                for (String k : new String[] { "dsviz.passKey", "dsviz.noOpen", "dsviz.bank", "dsviz.bankProgress", "user.home", "dsviz.machine", "dsviz.machineDir", "dsviz.home" })
                    c.add("-D" + k + "=" + System.getProperty(k));
                c.add("-Ddsviz.worker=" + real);
                c.add("-Djava.awt.headless=true");
                c.add("-Dstdout.encoding=UTF-8");
                c.add("-cp");
                c.add(System.getProperty("java.class.path"));
                c.add(OutboxIt.class.getName());
                c.add("--child");
                c.add("15000");
                Process p = new ProcessBuilder(c).redirectErrorStream(true).start();
                String o = new String(OutboxIt.readAll(p.getInputStream()), StandardCharsets.UTF_8).trim();
                return ok("exit", p.waitFor(), "out", o, "waiting", Submit.waiting());
            }
            // ---------------------------------------------------------------- חלון המאגר (Swing)
            case "win.open":
                ui(() -> { BankVsWindow.open(null, null); return null; });
                Thread.sleep(600);
                return winState();
            case "win.state":
                return winState();
            case "win.refresh":
                ui(() -> { BankVsWindow.current.refreshHomework(); BankVsWindow.current.rebuildTree(); return null; });
                return winState();
            case "win.toggle":
                ui(() -> { BankVsWindow.current.toggle(s(m, "topic")); return null; });
                return winState();
            case "win.search": {   // מקלידים בחיפוש (או מנקים), כמו המשתמש
                ui(() -> { ((JTextField) SubmitIt.byId(BankVsWindow.current.frame, "search")).setText(s(m, "text")); return null; });
                Thread.sleep(200);
                return winState();
            }
            case "win.focus": {   // הפוקוס: על החיפוש / על משהו אחר (רשימת הנושאים)
                ui(() -> {
                    Component f = SubmitIt.byId(BankVsWindow.current.frame, "search");
                    if ("search".equals(s(m, "on"))) f.requestFocusInWindow();
                    else BankVsWindow.current.tree.requestFocusInWindow();
                    return null;
                });
                Thread.sleep(300);
                return winState();
            }
            case "win.click":   // לחיצה על הכפתור של שיעורי הבית
                SwingUtilities.invokeAndWait(() -> BankVsWindow.current.hwButton.doClick());
                Thread.sleep(500);
                return winState();
            case "win.pick": {   // בחירה ברשימה שנפתחה
                final String q = s(m, "q");
                ui(() -> {
                    for (Component c : ((java.awt.Container) HomeworkIt.listScroll().getViewport().getView()).getComponents())
                        if (c instanceof BankVsHomework.Row && ((BankVsHomework.Row) c).item.bankId.equals(q)) ((BankVsHomework.Row) c).pick();
                    return null;
                });
                Thread.sleep(400);
                return winState();
            }
            case "win.popupClose":
                ui(() -> { if (BankVsHomework.list != null) BankVsHomework.list.setVisible(false); return null; });
                return ok();
            case "win.shot":
                return ok("file", shot(s(m, "name")));
            case "win.close":
                ui(() -> { if (BankVsWindow.current != null) BankVsWindow.current.frame.dispose(); return null; });
                Thread.sleep(200);
                return ok();
            // ---------------------------------------------------------------- חלון השאלה (Swing): "שלח תשובה" האמיתית
            case "float.open": {
                BankStore.Question q = BankVs.store.find(s(m, "q"));
                if (BankVs.projects(q).isEmpty()) BankVs.create(q, new ExercisePipeline.Progress() {
                    @Override public void say(String text) { }
                    @Override public boolean cancelled() { return false; }
                });
                SubmitIt.openFloat(q);
                return ok("shown", SubmitIt.shown());
            }
            case "float.submit": {   // "שלח תשובה" → בדיקת ההרצה → "הגשה"
                boolean page = SubmitIt.openSubmitPage();
                String r = page ? SubmitIt.sendAndWait() : "";
                Thread.sleep(500);
                return ok("page", page, "result", r, "shown", SubmitIt.shown());
            }
            case "float.shown":
                return ok("shown", SubmitIt.shown());
            case "float.render":
                ui(() -> { BankVsFloat.render(); return null; });
                Thread.sleep(300);
                return ok("shown", SubmitIt.shown());
            case "float.shot": {
                SubmitIt.shots = shots;
                SubmitIt.shot(s(m, "name"));
                return ok();
            }
            case "float.close":
                ui(() -> { if (BankVsFloat.current != null) BankVsFloat.current.dispose(); return null; });
                return ok();
            default:
                throw new IllegalArgumentException("פקודה לא מוכרת: " + cmd);
        }
    }

    /** שיעורי הבית כמו שהלקוח רואה אותם עכשיו (BankHomework.current — מה שהכפתור והרשימה מציגים) */
    static Map<String, Object> hwState() {
        BankHomework h = BankHomework.current();
        Map<String, Object> r = ok("mode", Submit.mode(), "teacher", Submit.teacher());
        if (h == null) {
            r.put("hw", null);
            return r;
        }
        Map<String, Object> o = new LinkedHashMap<String, Object>();
        o.put("teacher", h.teacher);
        o.put("label", h.label());
        o.put("headline", h.headline());
        o.put("detail", h.detail());
        o.put("glowing", h.glowing());
        o.put("allDone", h.allDone());
        List<Object> pend = new ArrayList<Object>(), wait = new ArrayList<Object>(), sheets = new ArrayList<Object>();
        for (BankHomework.Item i : h.pending()) pend.add(i.bankId);
        for (BankHomework.Item i : h.waiting()) wait.add(i.bankId);
        for (BankHomework.Sheet s : h.sheets) {
            Map<String, Object> sm = new LinkedHashMap<String, Object>();
            sm.put("id", s.id);
            sm.put("title", s.title);
            sm.put("due", s.due);
            sm.put("dueLine", h.dueLine(s));
            List<Object> items = new ArrayList<Object>();
            for (BankHomework.Item i : s.items) {
                Map<String, Object> im = new LinkedHashMap<String, Object>();
                im.put("bankId", i.bankId);
                im.put("title", i.title);
                im.put("topic", i.topic);
                im.put("level", i.level);
                im.put("done", i.done);
                im.put("waiting", i.waiting);
                im.put("grade", i.grade == null ? null : (Object) (double) i.grade);
                im.put("status", BankHomework.status(i));
                items.add(im);
            }
            sm.put("items", items);
            sheets.add(sm);
        }
        o.put("pending", pend);
        o.put("waiting", wait);
        o.put("sheets", sheets);
        r.put("hw", o);
        return r;
    }

    /** חלון המאגר: הכפתור (מוצג / זוהר / פועם / הטקסט), העץ, החיפוש (הרמז מצויר?), הרשימה שנפתחה, השאלה שנבחרה */
    static Map<String, Object> winState() throws Exception {
        return ui(() -> {
            BankVsWindow w = BankVsWindow.current;
            if (w == null || !w.frame.isDisplayable()) return ok("open", false);
            JTextField f = (JTextField) SubmitIt.byId(w.frame, "search");
            Component owner = KeyboardFocusManager.getCurrentKeyboardFocusManager().getFocusOwner();
            return ok("open", true, "button", w.hwHolder.isVisible() && w.hwButton.isShowing(), "label", w.homework == null ? "" : w.homework.label(),
                    "buttonText", w.hwButton.getText(), "glowing", w.hwButton.glowing(), "animating", w.hwButton.animating(),
                    "tooltip", w.hwButton.getToolTipText() == null ? "" : w.hwButton.getToolTipText(),
                    "tree", new ArrayList<String>(w.treeShown), "selected", w.selected == null ? "" : w.selected.id,
                    "searchText", f == null ? null : f.getText(), "searchHint", f == null ? null : String.valueOf(f.getClientProperty("JTextField.placeholderText")),
                    "searchFocused", f != null && f.isFocusOwner(), "focusOwner", owner == null ? "" : owner.getClass().getSimpleName(),
                    "searchInk", f == null ? -1 : inkPixels(f),
                    "popup", BankVsHomework.list != null && BankVsHomework.list.isVisible(), "list", new ArrayList<String>(BankVsHomework.listShown),
                    "buttonAboveSearch", f != null && w.hwButton.isShowing() && w.hwButton.getLocationOnScreen().y < f.getLocationOnScreen().y,
                    "laf", UIManager.getLookAndFeel().getName());
        });
    }

    /** כמה נקודות "דיו" (כהות מהרקע) בתוך תיבת החיפוש — ריקה עם רמז מצויר: יותר מכמה עשרות; בלי רמז: כמעט אפס */
    static int inkPixels(JTextField f) {
        int w = f.getWidth(), h = f.getHeight();
        if (w <= 0 || h <= 0) return -1;
        BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        f.paint(g);
        g.dispose();
        int bg = img.getRGB(w / 2, 3), n = 0;
        java.awt.Insets in = f.getInsets();
        for (int y = in.top; y < h - in.bottom; y++)
            for (int x = in.left; x < w - in.right; x++) {
                int p = img.getRGB(x, y);
                int d = Math.abs(((p >> 16) & 255) - ((bg >> 16) & 255)) + Math.abs(((p >> 8) & 255) - ((bg >> 8) & 255)) + Math.abs((p & 255) - (bg & 255));
                if (d > 90) n++;
            }
        return n;
    }

    /** צילום של חלון המאגר בהגדלה פי 2 (כמו deviceScaleFactor בדפדפן), עם הרשימה אם היא פתוחה */
    static String shot(String name) throws Exception {
        Thread.sleep(500);
        final JFrame f = ui(() -> BankVsWindow.current == null ? null : BankVsWindow.current.frame);
        if (f == null) return "";
        final BufferedImage[] img = new BufferedImage[1];
        SwingUtilities.invokeAndWait(() -> {
            img[0] = new BufferedImage(f.getWidth() * 2, f.getHeight() * 2, BufferedImage.TYPE_INT_RGB);
            Graphics2D g = img[0].createGraphics();
            g.scale(2, 2);
            f.paint(g);
            JPopupMenu p = BankVsHomework.list;
            if (p != null && p.isVisible()) {
                Window pw = SwingUtilities.getWindowAncestor(p);
                if (pw != null && pw != f) {
                    java.awt.Point at = SwingUtilities.convertPoint(p, 0, 0, f.getRootPane());
                    Graphics2D pg = (Graphics2D) g.create(at.x + f.getRootPane().getX() + f.getInsets().left, at.y + f.getRootPane().getY() + f.getInsets().top, p.getWidth(), p.getHeight());
                    p.paint(pg);
                    pg.dispose();
                }
            }
            g.dispose();
        });
        File file = new File(shots, name + ".png");
        ImageIO.write(img[0], "png", file);
        return file.getPath();
    }
}
