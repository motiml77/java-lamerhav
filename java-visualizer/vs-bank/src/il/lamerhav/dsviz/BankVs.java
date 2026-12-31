package il.lamerhav.dsviz;

import java.awt.Component;
import java.io.File;
import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.swing.SwingUtilities;
import javax.swing.UIManager;

import unit4.collectionsLib.Theme;

/**
 * "מאגר תרגילים" ל-Visual Studio (C#) — לבדיקה בלבד (לא בהתקנה לתלמידים): jar נפרד שרץ ליד dsviz.jar של ההתקנה.
 *   javaw -cp "dsviz.jar;dsviz-bank-vs.jar" il.lamerhav.dsviz.BankVs bank|question <תיקיית DataStructures-CS>
 * bank — חלון המאגר (BankVsWindow): נושאים, שאלות לפי קושי, ובחירה יוצרת פרויקט Exercises\Ex01_... בפתרון, עם פעולה לכל סעיף,
 *        Main שמריץ ומדפיס, והצעה לפתרון לכל סעיף (אותו מנוע כמו "שליחת תרגיל ב-C#", בלי Gemini: ExercisePipeline.csharp).
 * question — החלון הצף "השאלה" (BankVsFloat) של התרגיל האחרון שנוצר.
 * "סיימתי את התרגיל" (בחלון הצף): סימון ירוק, והפרויקט נמחק עם כל המעטפת שלו — התיקייה (כולל bin / obj), הרישום בפתרון (.sln),
 * ההצעות לפתרון השמורות, והשיוך לשאלה.
 * ההתקדמות נשמרת ב-~/.dsviz/bank-progress-cs.json (נפרד מ-Eclipse).
 * IntelliJ (--ij) ו-VS Code (--vscode, ול-C# גם --cs): אותם חלונות; הסביבה מקבלת בקשות בגשר מקומי (--port, --token): פתיחת קובץ,
 * רענון, שמירה. ההתקדמות של כל סביבה בקובץ משלה (key()).
 */
public final class BankVs {
    private BankVs() {}

    static final String TITLE = "מאגר תרגילים — C#";
    static Path root;

    // ---- מצב IntelliJ (Java): התוסף dsviz-bank מפעיל את הכלי עם --ij, ומקבל ממנו בקשות בגשר מקומי (פתיחת קובץ, הרצה ויזואלית, רענון)
    /** IntelliJ (Java) — root היא תיקיית הקוד (src) של הפרויקט, והתרגיל הוא חבילה ex01_... בתוכה */
    static boolean ij;
    static File lib, solutionsFile;
    static String javaExe, token = "", projectName = "";
    static int port;
    /** תיקיות הפלט של הקומפילציה (IntelliJ: out/production/<מודול>) — מוחקים משם רק את ה-class של קבצי התרגיל */
    static final List<File> outDirs = new ArrayList<File>();

    // ---- מצב VS Code (--vscode): אותו גשר כמו של IntelliJ (OPEN / REFRESH / DIALOG, ועוד SAVE). Java — גם ij=true (חבילה ex01_...
    // בתיקיית הקוד, כמו ב-IntelliJ); C# (--vscode --cs) — csBridge=true: פרויקט Exercises\Ex01_... כמו ב-Visual Studio, אבל בלי
    // האוטומציה של Visual Studio (DTE / devenv) — הקובץ נפתח, והקבצים שנמחקו נסגרים, דרך הגשר
    /** הכלי הופעל מ-VS Code (vscode-extension/bank.js) */
    static boolean vscode;
    /** C# דרך הגשר (VS Code), ולא דרך Visual Studio */
    static boolean csBridge;

    /** הסביבה מקבלת בקשות בגשר (IntelliJ, VS Code) — ולא Visual Studio */
    static boolean bridged() {
        return ij || csBridge;
    }

    /** המפתח של הסביבה לשמות הקבצים ב-~/.dsviz (ההתקדמות, השאלה האחרונה, מיקום החלון הצף): כל סביבה בנפרד */
    static String key() {
        return vscode ? (ij ? "vscode" : "vscode-cs") : ij ? "ij" : "cs";
    }

    static String title() {
        return vscode ? (ij ? "מאגר תרגילים — VS Code" : "מאגר תרגילים — C# · VS Code") : ij ? "מאגר תרגילים — IntelliJ" : TITLE;
    }

    static String ide() {
        return vscode ? "VS Code" : ij ? "IntelliJ" : "Visual Studio";
    }

    /** איפה התרגיל נוצר — לטקסט בחלונות */
    static String where() {
        return vscode ? "בתיקייה " + projectName + " ב-VS Code" : ij ? "בפרויקט " + projectName : "ב-Visual Studio";
    }

    static String ext() {
        return ij ? ".java" : ".cs";
    }

    static File storeFile() {
        return bridged() && solutionsFile != null ? solutionsFile : VsSubmit.storeFile();
    }
    static BankStore store;
    /** בדיקות: מה היה נפתח ב-Visual Studio (עם -Ddsviz.noOpen=true לא נפתח כלום) */
    static final List<String> opened = java.util.Collections.synchronizedList(new ArrayList<String>());

    public static void main(String[] args) throws Exception {
        UpdateCheck.start("-FromIde");   // עדכון אוטומטי — רק כשמשתמשים ב-DSViz
        consumeHiddenStart();
        String[] a = envArgs(args);
        if (a.length == 1 && !a[0].equals("teacher")) a = new String[] { a[0], defaultCsRoot() };   // קיצור דרך בלי נתיב
        // "עמדת ניהול" מסרגל הכלים של Visual Studio: רק חלון המורה (בלי המאגר)
        if (a.length >= 1 && a[0].equals("teacher")) {
            teacher();
            return;
        }
        if (a.length < 2) {
            System.err.println("שימוש: BankVs bank|question <תיקיית DataStructures-CS>");
            System.exit(2);
        }
        configure(a);
        HomeworkBadge.follow();   // העיגול על הכפתור "מאגר שאלות" בתוכנה שפתחה את הכלי
        final String[] fa = a;
        SwingUtilities.invokeAndWait(() -> {
            // הכניסה (מורה / עמדת מחשב / תלמיד) — אחרי כניסה אחת במחשב נפתח מיד, גם בלי אינטרנט
            if (fa[0].equals("question")) AccessGate.require(null, () -> BankVsFloat.showLast(null));
            else AccessGate.require(null, () -> BankVsWindow.open(null, null));
        });
    }

    /**
     * Windows: תוכנה שמפעילה את הכלי עם "חלון מוסתר" (STARTUPINFO עם SW_HIDE — למשל spawn של Node עם windowsHide, כמו שהיה ב-VS Code)
     * גורמת ל-Windows להסתיר את החלון הראשון שהכלי מציג — מסך הכניסה או חלון המאגר — והלחיצה על הכפתור נראית כאילו לא קרה כלום.
     * ההוראה הזאת חלה רק על ההצגה הראשונה בתהליך, ולכן מציגים קודם חלון זעיר מחוץ למסך ומיד סוגרים אותו: הוא "נבלע", וכל החלונות
     * האמיתיים מוצגים כרגיל — לא משנה מי הפעיל את הכלי ואיך.
     */
    static void consumeHiddenStart() {
        if (!System.getProperty("os.name", "").toLowerCase().contains("win") || java.awt.GraphicsEnvironment.isHeadless()) return;
        try {
            // חלון מאותו סוג כמו מסך הכניסה (JDialog רגיל, שמוצג עם SW_SHOW): Windows מחליף רק הצגה "רגילה" — חלון שמוצג בלי
            // להפעיל אותו (JWindow שלא מקבל פוקוס, SW_SHOWNA) לא "בולע" את ההוראה
            SwingUtilities.invokeAndWait(() -> {
                javax.swing.JDialog w = new javax.swing.JDialog((java.awt.Frame) null);
                w.setUndecorated(true);
                w.setBounds(-32000, -32000, 1, 1);
                w.setVisible(true);
                w.dispose();
            });
        } catch (Exception e) {
            // לא קריטי: בלי זה החלון עדיין נפתח כשהכלי מופעל רגיל
        }
    }

    /**
     * עמדת הניהול של המורה (הקוד, העמדות, הדף בדפדפן, התנתקות) — אותו חלון כמו ב-Eclipse. לא מורה מחובר (הסימון בסרגל ישן) —
     * הסבר, והסימון מתעדכן כך שהכפתור נעלם מהסרגל.
     */
    static void teacher() throws Exception {
        Account.syncTeacherFlag();
        SwingUtilities.invokeAndWait(() -> {
            Theme.install();
            try { Theme.useRounded(); } catch (LinkageError oldLibrary) { /* הגופן הקודם */ }
            if (AccessGate.openTeacherDesk(null)) return;
            AccessGate.tell(null, "עמדת ניהול", "עמדת הניהול פתוחה רק למורה שמחובר במחשב הזה.\nנכנסים דרך \"מאגר שאלות\" ← \"מורה\" ← \"כניסה עם Google\".");
        });
    }


    /**
     * ארגומנטים בלי תלות בקידוד של Windows: java מפענח את שורת הפקודה בקידוד של המערכת (ANSI), ונתיב עם שם משתמש בעברית (או תו
     * אחר שלא בקידוד) הופך ל-"?". dsviz-cs.exe מעביר אז "--args-env" והארגומנטים במשתנה הסביבה DSVIZ_ARGS (שורה לכל ארגומנט) —
     * Java קוראת את הסביבה ב-Unicode. אחרת — הארגומנטים כמו שהם.
     */
    static String[] envArgs(String[] a) {
        if (a.length == 1 && "--args-env".equals(a[0])) {
            String v = System.getenv("DSVIZ_ARGS");
            if (v != null) return v.split("\n", -1);
        }
        return a;
    }

    /**
     * תיקיית התרגילים של C# כשלא הועברה (קיצורי הדרך של ההתקנה לא מעבירים נתיב — הוא עלול להכיל עברית): מה שההתקנה כתבה
     * ב-‎~/.dsviz/project-cs-path.txt‎ (UTF-16), ואחרת "מסמכים"\DataStructures-CS
     */
    static String defaultCsRoot() {
        try {
            java.io.File f = new java.io.File(System.getProperty("user.home"), ".dsviz/project-cs-path.txt");
            if (f.isFile()) {
                byte[] b = java.nio.file.Files.readAllBytes(f.toPath());
                String s = b.length >= 2 && (b[0] & 0xff) == 0xFF && (b[1] & 0xff) == 0xFE ? new String(b, 2, b.length - 2, java.nio.charset.StandardCharsets.UTF_16LE)
                        : new String(b, java.nio.charset.StandardCharsets.UTF_8);
                s = s.replace("\uFEFF", "").trim();
                if (!s.isEmpty()) return s;
            }
        } catch (Exception ignored) {
            // ננסה את "מסמכים"
        }
        java.io.File docs = javax.swing.filechooser.FileSystemView.getFileSystemView().getDefaultDirectory();
        return new java.io.File(docs, "DataStructures-CS").getPath();
    }

    /** הארגומנטים (גם לתסריטי הבדיקה): <מצב> <תיקייה> [--ij --lib --java --store --port --token --project --out], ואז init */
    static void configure(String[] a) throws Exception {
        for (int i = 2; i < a.length; i++) {
            String k = a[i], v = i + 1 < a.length ? a[i + 1] : "";
            switch (k) {
                case "--ij": ij = true; continue;
                case "--vscode": vscode = true; continue;
                case "--cs": csBridge = true; continue;
                case "--lib": lib = new File(v); break;
                case "--java": javaExe = v; break;
                case "--store": solutionsFile = new File(v); break;
                case "--port": port = Integer.parseInt(v); break;
                case "--token": token = v; break;
                case "--project": projectName = v; break;
                case "--out": for (String o : v.split(java.util.regex.Pattern.quote(File.pathSeparator))) if (!o.isEmpty()) outDirs.add(new File(o)); break;
                default: continue;
            }
            i++;
        }
        if (vscode && !csBridge) ij = true;   // VS Code עם Java: בדיוק כמו IntelliJ (חבילה בתיקיית הקוד), רק הטקסטים אחרים
        if (vscode) AiScaffold.bidiMarks = false;   // VS Code: בלי סימוני כיוון בהערות (מוצגים שם כ-[U+202B] באדום)
        if (csBridge) ij = false;
        init(Paths.get(a[1]));
    }

    /** הכנה (גם לבדיקות): ההתקדמות של C#, העיצוב, והמאגר */
    static void init(Path r) throws Exception {
        if (System.getProperty("dsviz.bankProgress") == null)
            System.setProperty("dsviz.bankProgress", Paths.get(System.getProperty("user.home"), ".dsviz", "bank-progress-" + key() + ".json").toString());
        root = r.toAbsolutePath();
        RunCheck.explainer = RtlDialog::explain;   // "שלח תשובה": שגיאות הקומפילציה עם ההסבר בעברית
        if (!bridged()) CsSolution.openIde = (sln, csproj) -> inOpenVs("add", sln, csproj.toString());
        cleanPending();
        SwingUtilities.invokeAndWait(() -> {
            Theme.install();
            // Rubik בחלונות של Visual Studio (השאלה, הצעה לפתרון). התוספת יכולה לרוץ גם עם dsviz.jar ישן יותר של ההתקנה
            // (למשל אחרי עדכון של הגרסה הציבורית) — אז בלי Rubik, ולא נופלים
            try { Theme.useRounded(); } catch (LinkageError oldLibrary) { /* הגופן הקודם */ }
            compactFonts();
            BankZoom.init();   // הגודל שנבחר בפעם הקודמת (Ctrl + / Ctrl −)
            BankZoom.listen(BankVs::zoomChanged);
            store = BankStore.load(!ij);
        });
    }

    /** גודל התצוגה השתנה: החלון הצף נבנה מחדש, והחלון הראשי נפתח מחדש באותו מקום ועל אותה שאלה */
    static void zoomChanged() {
        BankVsFloat.render();
        BankVsWindow w = BankVsWindow.current;
        if (w != null && w.frame.isDisplayable()) {
            java.awt.Rectangle b = w.frame.getBounds();
            int state = w.frame.getExtendedState();
            String id = w.selected != null ? w.selected.id : null;
            java.util.Set<String> open = new java.util.HashSet<String>(w.open);
            w.frame.dispose();
            BankVsWindow.current = null;
            BankVsWindow.open(null, id);
            BankVsWindow n = BankVsWindow.current;
            if (n != null) {
                n.frame.setBounds(b);
                n.frame.setExtendedState(state);
                n.open.addAll(open);
                n.rebuildTree();
            }
        }
    }

    /** גופנים כמו בשאר החלונות של C# (CsTool) */
    /** הסגנון של הגופן המודגש (Rubik Medium בלי הדגשה מלאכותית); עם dsviz.jar ישן — BOLD */
    private static int boldStyle() {
        try { return Theme.boldStyle(); } catch (LinkageError oldLibrary) { return java.awt.Font.BOLD; }
    }

    static void compactFonts() {
        Theme.ui = Theme.ui.deriveFont(java.awt.Font.PLAIN, 13f);
        int strong = boldStyle();
        Theme.uiBold = Theme.uiBold.deriveFont(strong, 13f);   // Rubik Medium — בלי הדגשה מלאכותית
        Theme.small = Theme.small.deriveFont(java.awt.Font.PLAIN, 11.5f);
        Theme.big = Theme.big.deriveFont(strong, 17f);
        if (Theme.mono != null) Theme.mono = Theme.mono.deriveFont(java.awt.Font.PLAIN, 12.5f);
        javax.swing.plaf.FontUIResource ui = new javax.swing.plaf.FontUIResource(Theme.ui);
        UIManager.put("defaultFont", ui);
        for (String k : new String[] { "Label.font", "Button.font", "ToggleButton.font", "CheckBox.font", "TextField.font", "ComboBox.font",
                "List.font", "OptionPane.messageFont", "OptionPane.buttonFont" })
            UIManager.put(k, ui);
        UIManager.put("ToolTip.font", new javax.swing.plaf.FontUIResource(Theme.small));
    }

    static String topicTitle(String id) {
        for (BankStore.Topic t : store.topics) if (t.id.equals(id)) return t.title;
        return id;
    }

    // ------------------------------------------------------------------ יצירת התרגיל

    /** יוצר את הפרויקט מהשאלה (בלי Gemini), שומר את ההצעות לפתרון בצד, ורושם אותו כשייך לשאלה */
    static ExercisePipeline.Result create(BankStore.Question q, ExercisePipeline.Progress p) throws Exception {
        // רק סעיף א נכנס לקוד (והבדיקות שלו ב-main); כל סעיף נוסף — "הכן סעיף ב" בחלון "השאלה" (BankSections). עותק: המנוע משנה את המפה
        Map<String, Object> raw = BankSections.firstSections(q.exercise, 1);
        boolean several = Json.arr(q.exercise.get("tasks")).size() > 1;
        AiScaffold.Task firstTask = several ? AiScaffold.read(Json.obj(Json.parse(Json.write(raw)))).tasks.get(0) : null;
        ExercisePipeline.Result r;
        if (ij) {
            // IntelliJ: חבילה ex01_... בתיקיית הקוד, קומפילציה ובדיקת ההצעות מול dsviz.jar (בלי Gemini)
            List<String> taken = new ArrayList<String>();
            String[] names = root.toFile().list();
            if (names != null) for (String n : names) if (new File(root.toFile(), n).isDirectory()) taken.add(n);
            r = ExercisePipeline.java(null, raw, new ArrayList<String>(), root.toFile(), lib, javaExe, p, taken);
        } else {
            r = VsSubmit.build(null, raw, new ArrayList<String>(), root, VsSubmit.dsvizCs(), p, VsSubmit.takenNames(root));
        }
        if (r.files.isEmpty()) throw new IOException(r.writeError != null ? r.writeError : "הקבצים לא נכתבו");
        for (File f : r.files) {
            if (firstTask != null) rewrite(f, BankSections::markSections, firstTask);   // "כאן עונים סעיף א'" — יש עוד סעיפים
            stripMarks(f);
        }
        for (SolutionStore.Entry e : r.entries) e.code = e.code.replaceAll("[\\u202A-\\u202E\\u2066-\\u2069]", "");
        if (!r.entries.isEmpty()) new SolutionStore(storeFile()).add(r.entries);
        BankProgress.Created c = new BankProgress.Created();
        c.project = root.getFileName().toString();
        c.folder = slash((ij ? root : CsSolution.exercisesDir(root)).resolve(r.folderName).toString());
        c.focus = r.focus == null ? "" : slash(r.focus.getPath());
        for (File f : r.files) c.files.add(slash(f.getPath()));
        BankProgress.get().created(q.id, c);
        return r;
    }

    interface Rewrite {
        String apply(String text, AiScaffold.Task first, boolean cs);
    }

    static void rewrite(File f, Rewrite how, AiScaffold.Task first) {
        try {
            String t = new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
            String c = how.apply(t, first, !ij);
            if (!c.equals(t)) Files.write(f.toPath(), c.getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // נשאר כמו שהוא
        }
    }

    // ------------------------------------------------------------------ "הכן סעיף ב"

    /** הקבצים של התרגיל האחרון מהשאלה: שם מחלקה → קובץ (רק מה שקיים) */
    static Map<String, File> classFiles(BankStore.Question q) {
        Map<String, File> out = new java.util.LinkedHashMap<String, File>();
        List<File> projects = projects(q);
        if (projects.isEmpty()) return out;
        File dir = projects.get(projects.size() - 1);
        AiScaffold.Exercise ex = AiScaffold.read(Json.obj(Json.parse(Json.write(q.exercise))));
        java.util.Set<String> names = new java.util.LinkedHashSet<String>();
        names.add(ex.mainClass);
        names.addAll(ex.classes.keySet());
        for (AiScaffold.Task t : ex.tasks) names.add(t.className);
        for (String n : names) {
            File f = new File(dir, n + ext());
            if (f.isFile()) out.put(n, f);
        }
        return out;
    }

    /** כמה סעיפים כבר בקוד של התרגיל האחרון (בלי תרגיל — כולם: אין מה להכין) */
    static int prepared(BankStore.Question q) {
        Map<String, File> files = classFiles(q);
        AiScaffold.Exercise ex = AiScaffold.read(Json.obj(Json.parse(Json.write(q.exercise))));
        if (files.isEmpty()) return ex.tasks.size();
        Map<String, String> texts = new java.util.LinkedHashMap<String, String>();
        for (Map.Entry<String, File> f : files.entrySet()) texts.put(f.getKey(), read(f.getValue()));
        return BankSections.prepared(ex, texts);
    }

    /**
     * תוכן הקובץ, או "" אם אי אפשר לקרוא אותו. ב-Windows קובץ "תפוס" לרגע כש-Visual Studio שומר אותו (או כשאנטי-וירוס בודק
     * אותו) — מנסים שוב עד כ-3 שניות, ולא מחזירים "" על קובץ שקיים רק בגלל הרגע הזה.
     */
    static String read(File f) {
        for (int i = 0; ; i++) {
            try {
                return new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
            } catch (IOException e) {
                if (i >= 15 || !f.isFile()) return "";
                try {
                    Thread.sleep(200);
                } catch (InterruptedException stop) {
                    Thread.currentThread().interrupt();
                    return "";
                }
            }
        }
    }

    /**
     * "הכן סעיף ב": מוסיף לקוד של התרגיל את הפעולה של הסעיף (אחרי הפעולה של הסעיף הקודם) ואת הבדיקות שלו בסוף main — לפי מבנה
     * הקוד, לא לפי הסמן. ב-Visual Studio, קובץ פתוח נשמר קודם, והשינוי נעשה בתוך העורך עצמו (בלי "הקובץ השתנה מבחוץ");
     * ב-IntelliJ — בקובץ, ואז רענון. אחר כך הקובץ נפתח בשורה שמתחת ל"כאן עונים סעיף ב'". מחזיר הודעה למשתמש אם משהו לא הצליח, או null.
     */
    static String prepare(BankStore.Question q, AiScaffold.Task t) {
        List<File> made = projects(q);
        if (!made.isEmpty()) restore(q, made.get(made.size() - 1));
        Map<String, File> files = classFiles(q);
        if (files.isEmpty()) return "עוד אין תרגיל מהשאלה — יוצרים אותו בחלון \"מאגר תרגילים\" (\"צור תרגיל\").";
        AiScaffold.Exercise full = AiScaffold.read(Json.obj(Json.parse(Json.write(q.exercise))));
        AiScaffold.Task task = null;
        for (AiScaffold.Task x : full.tasks) if (BankSections.norm(x.label).equals(BankSections.norm(t.label))) task = x;
        if (task == null) return "הסעיף לא נמצא בשאלה.";
        boolean vs = !bridged() && windows() && !Boolean.getBoolean("dsviz.noOpen") && vsRunning();
        List<String> problems = new ArrayList<String>();
        File focus = null;
        int line = -1;
        for (Map.Entry<String, File> fe : files.entrySet()) {
            File f = fe.getValue();
            if (vs) vsDocument("save", f, null);   // שינויים שלא נשמרו בעורך — קודם נשמרים, כדי שההוספה תהיה על הקוד העדכני
            if (vscode) bridge("SAVE", f.getAbsolutePath());   // VS Code: אותו דבר — העורך שומר קודם (אחרת "הקובץ השתנה בדיסק" כשהתלמיד ישמור)
            String text = read(f);
            if (text.isEmpty() && f.length() > 0) {   // \u05E2\u05D3\u05D9\u05D9\u05DF \u05EA\u05E4\u05D5\u05E1 (Visual Studio / \u05D0\u05E0\u05D8\u05D9-\u05D5\u05D9\u05E8\u05D5\u05E1) \u2014 \u05DC\u05D0 "\u05DE\u05D5\u05E1\u05D9\u05E4\u05D9\u05DD" \u05DC\u05E7\u05D5\u05D1\u05E5 \u05E8\u05D9\u05E7
                problems.add("\u05D4\u05E7\u05D5\u05D1\u05E5 " + f.getName() + " \u05EA\u05E4\u05D5\u05E1 \u05DB\u05E8\u05D2\u05E2 \u2014 \u05E0\u05E1\u05D5 \u05E9\u05D5\u05D1 \u05D1\u05E2\u05D5\u05D3 \u05E8\u05D2\u05E2.");
                continue;
            }
            boolean bom = text.startsWith("\uFEFF");
            if (bom) text = text.substring(1);
            BankSections.Edit e = BankSections.add(text, full, task, fe.getKey(), false);
            if (e.problem != null && !e.problem.startsWith("המחלקה")) problems.add(e.problem);
            if (!e.changed()) continue;
            boolean done = vs && vsDocument("insert", f, inserts(text, e)) == 0;
            if (!done) {
                try {
                    Files.write(f.toPath(), ((bom ? "\uFEFF" : "") + e.text).getBytes(StandardCharsets.UTF_8));
                } catch (IOException ex) {
                    problems.add("לא הצלחתי לכתוב את " + f.getName() + ": " + ex.getMessage());
                    continue;
                }
            }
            opened.add("PREPARE " + task.label + " " + f.getName() + " method=" + e.method + " main=" + e.main + (done ? " vs" : " file"));
            if (e.method) {
                focus = f;
                line = e.cursorLine;
            }
        }
        // ההצעה לפתרון של הסעיף — כמו לסעיפים שנוצרו עם התרגיל (המנורה בעורך)
        File own = files.get(task.className);
        if (own != null && !task.solution.isEmpty()) {
            SolutionStore.Entry se = new SolutionStore.Entry();
            se.path = own.getAbsolutePath().replace('\\', '/');
            se.cls = task.className;
            se.method = task.methodName;
            for (String[] prm : task.params) se.params.add(prm[0]);
            se.label = task.label;
            se.code = task.solution.replaceAll("[\\u202A-\\u202E\\u2066-\\u2069]", "");
            se.status = "ok";
            new SolutionStore(storeFile()).add(java.util.Collections.singletonList(se));
        }
        if (bridged()) bridge("REFRESH", root.toString());
        if (focus != null) openFile(focus, line);
        return problems.isEmpty() ? null : String.join("\n", problems);
    }

    /** ההוספות כשורה:עמודה:טקסט (base64) — מהסוף להתחלה, כמו שהעורך של Visual Studio מקבל אותן (EditPoint) */
    static String inserts(String text, BankSections.Edit e) {
        List<BankSections.Insert> order = new ArrayList<BankSections.Insert>(e.inserts);
        order.sort((x, y) -> Integer.compare(y.offset, x.offset));
        StringBuilder b = new StringBuilder();
        for (BankSections.Insert in : order) {
            int line = 1, col = 1;
            for (int i = 0; i < in.offset; i++) {
                if (text.charAt(i) == '\n') { line++; col = 1; }
                else col++;
            }
            b.append(line).append(':').append(col).append(':')
                    .append(java.util.Base64.getEncoder().encodeToString(in.text.getBytes(StandardCharsets.UTF_8))).append('\n');
        }
        return b.toString();
    }

    /**
     * הקובץ פתוח ב-Visual Studio? "save" — שומר אותו (אם יש בו שינויים); "insert" — מוסיף את הטקסטים בתוך העורך ושומר.
     * 0 — נעשה; 2 — הקובץ לא פתוח ב-Visual Studio; אחר — לא הצליח (ואז כותבים את הקובץ עצמו).
     */
    static int vsDocument(String action, File f, String edits) {
        String ps = VsDte.ROT   // הקובץ יכול להיות פתוח בכל אחד מחלונות Visual Studio
                + "$want=[IO.Path]::GetFullPath($env:DSVIZ_FILE); $doc=$null; "
                + "for($i=0; $i -lt 10 -and -not $doc; $i++){ $all=@([DsRot]::Dtes()); if($all.Count -eq 0){ exit 3 }; $busy=$false; "
                + "foreach($d in $all){ try { foreach($x in $d.Documents){ if([IO.Path]::GetFullPath($x.FullName) -ieq $want){ $doc=$x } } } catch { $busy=$true } }; "
                + "if($doc -or -not $busy){ break }; Start-Sleep -Milliseconds 1000 }; "
                + "if(-not $doc){ exit 2 }; "
                + "if($env:DSVIZ_ACTION -eq 'save'){ if(-not $doc.Saved){ $doc.Save() }; exit 0 }; "
                + "$td=$doc.Object('TextDocument'); "
                + "foreach($l in ($env:DSVIZ_EDITS -split \"`n\")){ if(-not $l){ continue }; $p=$l.Split(':'); "
                + "$t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[2])); "
                + "$ep=$td.StartPoint.CreateEditPoint(); $ep.MoveToLineAndOffset([int]$p[0], [int]$p[1]); $ep.Insert($t) }; "
                + "$doc.Save(); Write-Output 'INSERTED'; exit 0";
        int code = powershell(ps, 60, "DSVIZ_ACTION", action, "DSVIZ_FILE", f.getAbsolutePath(), "DSVIZ_EDITS", edits == null ? "" : edits);
        opened.add("VS-DOC " + action + " " + f.getName() + " " + code);
        return code;
    }

    /**
     * Visual Studio מציג את סימוני הכיוון הבלתי נראים (RLE / PDF שבהערות בעברית) כתוויות "u+202B" בתוך הקוד — מוחקים אותם מהקבצים
     * שנוצרו (בעורך של Visual Studio ההערות בעברית מוצגות טוב גם בלעדיהם)
     */
    static void stripMarks(File f) {
        try {
            String t = new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
            String c = t.replaceAll("[\u202A-\u202E\u2066-\u2069]", "");
            if (!c.equals(t)) Files.write(f.toPath(), c.getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // נשאר כמו שהוא
        }
    }

    static String slash(String p) {
        return p.replace('\\', '/');
    }

    /**
     * לפני "שלח תשובה": שינויים שעוד לא נשמרו בעורך נשמרים (Visual Studio — דרך האוטומציה שלו; VS Code — דרך הגשר; IntelliJ שומר
     * לבד כשעוברים לחלון אחר) — כדי שמה שנבדק ונשלח יהיה הקוד שהתלמיד רואה. רץ ברקע (ב-Visual Studio זה לוקח רגע לכל קובץ)
     */
    static void saveOpen(File dir) {
        File[] all = dir == null ? null : dir.listFiles((d, n) -> n.toLowerCase().endsWith(ext()));
        if (all == null) return;
        boolean vs = !bridged() && windows() && !Boolean.getBoolean("dsviz.noOpen") && vsRunning();
        for (File f : all) {
            try {
                if (vs) vsDocument("save", f, null);
                if (vscode) bridge("SAVE", f.getAbsolutePath());
            } catch (RuntimeException e) {
                // לא נשמר מהעורך — נשלח מה שבדיסק
            }
        }
    }

    /** הפרויקטים של השאלה שעוד קיימים (החדש בסוף) */
    static List<File> projects(BankStore.Question q) {
        List<File> out = new ArrayList<File>();
        for (BankProgress.Created c : BankProgress.get().createdOf(q.id)) {
            File d = new File(c.folder);
            if (d.isDirectory() && !out.contains(d)) out.add(d);
        }
        return out;
    }

    // ------------------------------------------------------------------ "סיימתי"

    /** מה נמחק מתרגיל אחד: רק מה שנוצר ממנו — ולא שום קובץ אחר של התלמיד */
    static final class Removal {
        final File dir;
        /** קבצי ה-.cs שנוצרו מהתרגיל (רק ישירות בתיקיית הפרויקט) */
        final List<File> files = new ArrayList<File>();
        /** קבצים / תיקיות אחרים בתיקייה שלא נוצרו מהתרגיל — אם יש, הפרויקט נשאר (רק קבצי התרגיל נמחקים) */
        final List<String> others = new ArrayList<String>();
        /** הפרויקט בתוך Exercises של תיקיית התרגילים (אחרת — לא מוחקים תיקייה בכלל) */
        boolean inExercises;

        Removal(File dir) {
            this.dir = dir;
        }

        /** אין בתיקייה שום דבר של התלמיד — מוחקים את הפרויקט כולו (תיקייה + רישום בפתרון) */
        boolean wholeProject() {
            return inExercises && others.isEmpty();
        }

        /** התיקייה כבר לא קיימת (נמחקה ידנית), אבל הפרויקט עוד רשום בפתרון — רק מוציאים אותו מהפתרון */
        boolean missingButRegistered() {
            if (ij || dir.exists() || !inExercises) return false;
            Path sln = CsSolution.solution(root);
            try {
                return sln != null && new String(Files.readAllBytes(sln), StandardCharsets.UTF_8).contains("\"" + dir.getName() + "\",");
            } catch (IOException e) {
                return false;
            }
        }
    }

    /** מה נוצר מהתרגיל בתיקייה, ומה עוד יש בה. מה שנוצר: קבצי ה-.cs שלו, ‎<שם>.csproj(.user)‎, Properties\launchSettings.json, bin, obj */
    static Removal plan(BankProgress.Created c) {
        File dir = new File(c.folder);
        Removal r = new Removal(dir);
        try {
            File ex = (ij ? root : CsSolution.exercisesDir(root)).toFile().getCanonicalFile();
            File parent = dir.getAbsoluteFile().getParentFile();
            r.inExercises = parent != null && parent.getCanonicalFile().equals(ex);
        } catch (IOException e) {
            r.inExercises = false;
        }
        java.util.Set<String> made = new java.util.HashSet<String>();
        for (String p : c.files) {
            File f = new File(p);
            if (f.isFile() && f.getParentFile() != null && f.getParentFile().getAbsoluteFile().equals(dir.getAbsoluteFile())) {
                r.files.add(f);
                made.add(f.getName().toLowerCase());
            }
        }
        String[] names = dir.list();
        if (names != null) {
            for (String n : names) {
                String l = n.toLowerCase();
                if (made.contains(l)) continue;
                if (ij) {   // IntelliJ: בחבילה יש רק את קבצי התרגיל; כל דבר אחר — של התלמיד
                    r.others.add(n);
                    continue;
                }
                if (l.equals(dir.getName().toLowerCase() + ".csproj") || l.equals(dir.getName().toLowerCase() + ".csproj.user")
                        || l.equals("bin") || l.equals("obj")) continue;
                if (l.equals("properties")) {
                    String[] p = new File(dir, n).list();
                    boolean onlyLaunch = p != null && (p.length == 0 || p.length == 1 && p[0].equalsIgnoreCase("launchSettings.json"));
                    if (onlyLaunch) continue;
                }
                r.others.add(n);
            }
        }
        return r;
    }

    /** מה יימחק מהשאלה (רק מה שנוצר ממנה) */
    static List<Removal> plans(BankStore.Question q) {
        List<Removal> plans = new ArrayList<Removal>();
        for (BankProgress.Created c : BankProgress.get().createdOf(q.id)) {
            Removal r = plan(c);
            if (!r.files.isEmpty() || r.dir.isDirectory() && r.wholeProject() || r.missingButRegistered()) plans.add(r);
        }
        return plans;
    }

    /** הנוסח של "סיימתי את התרגיל" (מה יקרה ומה יימחק), או null אם אין מה למחוק */
    static String doneText(BankStore.Question q) {
        List<Removal> plans = plans(q);
        if (plans.isEmpty()) return null;
        StringBuilder what = new StringBuilder();
        for (Removal r : plans) {
            List<String> n = new ArrayList<String>();
            for (File f : r.files) n.add(f.getName());
            what.append(what.length() == 0 ? "" : "\n");
            if (ij) {
                what.append(n.size() == 1 ? "הקובץ שיימחק: " : "הקבצים שיימחקו: ").append(String.join(", ", n));
                if (!r.others.isEmpty()) what.append("\nהחבילה ").append(r.dir.getName()).append(" נשארת — יש בה עוד קבצים שלך: ").append(String.join(", ", r.others));
            } else if (!r.dir.exists()) what.append("הפרויקט ").append(r.dir.getName()).append(" כבר נמחק מהמחשב — הוא יוצא גם מ-" + ide());
            else if (r.wholeProject()) what.append("התרגיל שיימחק: ").append(r.dir.getName()).append(n.isEmpty() ? "" : " (" + String.join(", ", n) + ")");
            else what.append("קבצי התרגיל שיימחקו: ").append(String.join(", ", n)).append("\nהתרגיל ").append(r.dir.getName())
                    .append(" נשאר ב-" + ide() + " — יש בו עוד קבצים שלך: ").append(String.join(", ", r.others));
        }
        return "קבצי התרגיל יימחקו — כדי שלא יצטברו תרגילים ישנים.\n\n"
                + "אפשר תמיד לפתוח את השאלה שוב מ\"מאגר תרגילים\" ולהתחיל מחדש.\n\n"
                + what + "\nרק מה שנוצר מהתרגיל נמחק — קבצים אחרים לא נמחקים.";
    }

    /**
     * סימון ירוק, ומחיקה של מה שנוצר מהשאלה — ורק של זה: אם בתיקיית הפרויקט אין שום דבר אחר, הפרויקט נמחק כולו (התיקייה והרישום
     * בפתרון); אם התלמיד הוסיף שם קבצים משלו — נמחקים רק קבצי התרגיל, והפרויקט עם הקבצים שלו נשאר. גם ההצעות לפתרון השמורות
     * והשיוך לשאלה נמחקים. ask — שואלים קודם (בחלון בעברית, עם הרשימה). מחזיר false אם התלמיד ביטל.
     */
    static boolean complete(Component parent, BankStore.Question q, boolean ask) {
        return complete(parent, q, ask, false);
    }

    /** keep — התלמיד בחר לשמור את הקבצים: רק הסימון הירוק; הפרויקט, הקבצים והשיוך לשאלה ("פתח את התרגיל") נשארים */
    static boolean complete(Component parent, BankStore.Question q, boolean ask, boolean keep) {
        String text = ask && !keep ? doneText(q) : null;
        if (text != null && RtlDialog.ask(parent, "סיימתי את התרגיל", RtlDialog.Kind.OK, "סיימתי את התרגיל", "השאלה תסומן בסימן ירוק. " + text, "סיום ומחיקה", "ביטול") != 0) return false;
        BankVsFloat.forgetLast(q.id);   // "השאלה" בסרגל לא פותח שוב שאלה שסיימו
        if (keep) {
            BankProgress.get().setDone(q.id, true);
            return true;
        }
        List<Removal> plans = plans(q);
        BankProgress.get().setDone(q.id, true);
        List<String> left = new ArrayList<String>();
        for (Removal r : plans) left.addAll(remove(r));
        BankProgress.get().forgetCreated(q.id);
        laterClean();
        if (!left.isEmpty() && parent != null)
            RtlDialog.show(parent, "סיימתי את התרגיל", RtlDialog.Kind.WARN, "חלק מהקבצים לא נמחקו",
                    String.join("\n", left) + "\n\nכנראה שהתוכנית עדיין רצה, או שקובץ פתוח בתוכנה אחרת. אפשר למחוק אותם ידנית.");
        return true;
    }

    /** מוחק לפי התוכנית. מחזיר מה שלא הצליח להימחק. VS Code עם C#: אחר כך רענון — הלשוניות של הקבצים שנמחקו נסגרות */
    static List<String> remove(Removal r) {
        List<String> left = removeNow(r);
        if (csBridge) bridge("REFRESH", root.toString());
        return left;
    }

    static List<String> removeNow(Removal r) {
        List<String> left = new ArrayList<String>();
        // Visual Studio פתוח עם הפתרון: קודם הוא מוציא את הפרויקט בעצמו (ושומר) — בלי "File Modification Detected", ולפני שהקבצים נמחקים
        Path vsSln = ij || !(r.missingButRegistered() || (r.wholeProject() && r.dir.isDirectory())) ? null : CsSolution.solution(root);
        boolean byVs = vsSln != null && inOpenVs("remove", vsSln, r.dir.getName());
        if (r.missingButRegistered()) {
            if (byVs) return left;
            try {
                unregister(CsSolution.solution(root), r.dir.getName());
            } catch (IOException e) {
                left.add(r.dir.getName());
            }
            return left;
        }
        forgetSolutions(r.files);
        for (File f : r.files) {
            for (int i = 0; i < 6 && f.exists(); i++) {
                f.delete();
                if (f.exists()) sleep(500);
            }
            if (f.exists()) left.add(f.getPath());
        }
        if (ij) {
            deleteClasses(r);
            if (r.wholeProject() && r.dir.isDirectory()) {
                String[] rest = r.dir.list();
                if (rest != null && rest.length == 0 && !r.dir.delete()) left.add(r.dir.getPath());
            }
            bridge("REFRESH", root.toString());
            return left;
        }
        if (!r.wholeProject() || !r.dir.isDirectory()) return left;
        Path sln = CsSolution.solution(root);
        try {
            if (sln != null && !byVs) unregister(sln, r.dir.getName());
        } catch (IOException e) {
            // הפתרון לא עודכן — Visual Studio יראה פרויקט חסר
        }
        // רק מה שהתוכנית מצאה: ‎.csproj(.user)‎, Properties\launchSettings.json, bin, obj — ואז התיקייה (ריקה)
        for (String n : new String[] { r.dir.getName() + ".csproj", r.dir.getName() + ".csproj.user", "Properties" + File.separator + "launchSettings.json" })
            new File(r.dir, n).delete();
        new File(r.dir, "Properties").delete();
        for (String n : new String[] { "bin", "obj" }) {
            File b = new File(r.dir, n);
            for (int i = 0; i < 6 && b.exists(); i++) {
                delete(b);
                if (b.exists()) sleep(500);   // קובץ שנעול לרגע (הבנייה של Visual Studio) — מנסים שוב
            }
        }
        // Visual Studio (שהפרויקט עוד טעון בו עד ה-Reload) יכול ליצור מחדש את obj אחרי המחיקה — בודקים שוב אחר כך (cleanPending
        // מוחק רק תיקייה שיש בה bin / obj בלבד, ושוכח תיקייה שכבר לא קיימת)
        addPending(r.dir);
        if (!r.dir.delete() && r.dir.exists()) {
            // נשארו רק קבצי בנייה (bin / obj) ש-Visual Studio עוד מחזיק — נמחקים בפעם הבאה שהכלי נפתח (pending), ולא נוגעים בשום דבר אחר
            List<String> rest = list(r.dir);
            boolean onlyBuild = true;
            for (String p : rest) onlyBuild &= p.startsWith("bin" + File.separator) || p.startsWith("obj" + File.separator) || p.equals("bin") || p.equals("obj");
            if (!onlyBuild) left.add(r.dir.getPath());
        }
        return left;
    }

    /**
     * IntelliJ: הקבצים המקומפלים של קבצי התרגיל בכל תיקיית פלט (out/production/<מודול>/ex01_.../Name.class ו-Name$...class) —
     * רק הם; תיקיית החבילה שם נמחקת רק אם נשארה ריקה
     */
    static void deleteClasses(Removal r) {
        for (File out : outDirs) {
            File pkg = new File(out, r.dir.getName());
            File[] k = pkg.listFiles();
            if (k == null) continue;
            for (File f : r.files) {
                String base = f.getName().replaceAll("\\.java$", "");
                for (File c : k) {
                    String n = c.getName();
                    if (c.isFile() && (n.equals(base + ".class") || n.startsWith(base + "$") && n.endsWith(".class"))) c.delete();
                }
            }
            String[] rest = pkg.list();
            if (rest != null && rest.length == 0) pkg.delete();
        }
    }

    /** כל מה שבתיקייה (נתיבים יחסיים) — להודעות ולבדיקות */
    static List<String> list(File dir) {
        List<String> out = new ArrayList<String>();
        list(dir, "", out);
        return out;
    }

    private static void list(File d, String pre, List<String> out) {
        File[] k = d.listFiles();
        if (k == null) return;
        for (File f : k) {
            out.add(pre + f.getName());
            if (f.isDirectory()) list(f, pre + f.getName() + File.separator, out);
        }
    }

    /** בדיקה חוזרת ברקע (אחרי 30 ו-90 שניות, כל עוד הכלי פתוח) — אחרי ש-Visual Studio טען מחדש את הפתרון ושחרר את obj */
    static void laterClean() {
        Thread t = new Thread(() -> {
            for (long ms : new long[] { 30000, 60000 }) {
                sleep(ms);
                cleanPending();
            }
        }, "dsviz-bank-clean");
        t.setDaemon(true);
        t.start();
    }

    static File pendingFile() {
        return Paths.get(System.getProperty("user.home"), ".dsviz", "bank-cs-pending.txt").toFile();
    }

    /** נרשם לבדיקה חוזרת: "נתיב|זמן" */
    static synchronized void addPending(File dir) {
        try {
            List<String> l = pendingFile().isFile() ? new ArrayList<String>(Files.readAllLines(pendingFile().toPath(), StandardCharsets.UTF_8)) : new ArrayList<String>();
            l.removeIf(x -> x.split("\\|")[0].equals(dir.getAbsolutePath()));
            l.add(dir.getAbsolutePath() + "|" + System.currentTimeMillis());
            pendingFile().getParentFile().mkdirs();
            Files.write(pendingFile().toPath(), String.join("\n", l).getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // לא נרשם — התיקייה (רק bin / obj) נשארת
        }
    }

    /**
     * תרגילים שנמחקו אבל Visual Studio החזיק את קבצי הבנייה שלהם: מוחקים את bin / obj ואת התיקייה — רק אם עדיין אין בה שום דבר אחר
     * (אם בינתיים נוסף שם קובץ — לא נוגעים). נקרא כשהכלי נפתח.
     */
    static synchronized void cleanPending() {
        if (!pendingFile().isFile()) return;
        List<String> keep = new ArrayList<String>();
        try {
            for (String p : Files.readAllLines(pendingFile().toPath(), StandardCharsets.UTF_8)) {
                if (p.trim().isEmpty()) continue;
                String[] parts = p.trim().split("\\|");
                long at = 0;
                try {
                    at = parts.length > 1 ? Long.parseLong(parts[1]) : 0;
                } catch (NumberFormatException ignored) {
                    // שורה ישנה בלי זמן
                }
                File d = new File(parts[0]);
                if (!d.isDirectory()) {
                    // עוד לא נוצרה מחדש (או נמחקה לגמרי) — שומרים 10 דקות, אולי Visual Studio עוד יכתוב שם obj
                    if (System.currentTimeMillis() - at < 10 * 60000) keep.add(p.trim());
                    continue;
                }
                String[] names = d.list();
                boolean onlyBuild = names != null;
                if (names != null) for (String n : names) onlyBuild &= n.equalsIgnoreCase("bin") || n.equalsIgnoreCase("obj");
                if (!onlyBuild) continue;   // יש שם משהו אחר — לא שלנו למחוק
                delete(new File(d, "bin"));
                delete(new File(d, "obj"));
                if (!d.delete()) keep.add(p.trim());
            }
            if (keep.isEmpty()) pendingFile().delete();
            else Files.write(pendingFile().toPath(), String.join("\n", keep).getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // בפעם הבאה
        }
    }

    /** מוציא את הפרויקט מקובץ ה-.sln: Project ... EndProject, וכל השורות עם ה-GUID שלו (Debug / Release, תיקיות) */
    static void unregister(Path sln, String name) throws IOException {
        byte[] raw = Files.readAllBytes(sln);
        boolean bom = raw.length >= 3 && (raw[0] & 0xFF) == 0xEF && (raw[1] & 0xFF) == 0xBB && (raw[2] & 0xFF) == 0xBF;
        String text = new String(raw, bom ? 3 : 0, raw.length - (bom ? 3 : 0), StandardCharsets.UTF_8);
        String nl = text.contains("\r\n") ? "\r\n" : "\n";
        Matcher m = Pattern.compile("(?m)^Project\\(\"[^\"]*\"\\)\\s*=\\s*\"" + Pattern.quote(name) + "\",\\s*\"[^\"]*\",\\s*\"(\\{[^}]+\\})\"\\s*$").matcher(text);
        if (!m.find()) return;
        String guid = m.group(1);
        List<String> out = new ArrayList<String>();
        String[] lines = text.split("\r?\n", -1);
        for (int i = 0; i < lines.length; i++) {
            String l = lines[i];
            if (l.startsWith("Project(") && l.contains("\"" + guid + "\"")) {
                while (i < lines.length && !lines[i].trim().equals("EndProject")) i++;   // עד EndProject (כולל)
                continue;
            }
            if (l.contains(guid)) continue;
            out.add(l);
        }
        Files.write(sln, ((bom ? "\uFEFF" : "") + String.join(nl, out)).getBytes(StandardCharsets.UTF_8));
    }

    /** מוחק מ-~/.dsviz/solutions.json את ההצעות של הקבצים האלה (שלא יופיעו ב"הצעה לפתרון ב-C#" אחרי שהתרגיל נמחק) */
    @SuppressWarnings("unchecked")
    static void forgetSolutions(List<File> files) {
        java.util.Set<String> paths = new java.util.HashSet<String>();
        for (File f : files) paths.add(slash(f.getAbsolutePath()).toLowerCase());
        try {
            SolutionStore s = new SolutionStore(storeFile());
            Method load = SolutionStore.class.getDeclaredMethod("load"), save = SolutionStore.class.getDeclaredMethod("save");
            Field f = SolutionStore.class.getDeclaredField("entries");
            load.setAccessible(true);
            save.setAccessible(true);
            f.setAccessible(true);
            synchronized (s) {
                load.invoke(s);
                boolean changed = false;
                for (Iterator<SolutionStore.Entry> it = ((List<SolutionStore.Entry>) f.get(s)).iterator(); it.hasNext();) {
                    if (paths.contains(slash(it.next().path).toLowerCase())) {
                        it.remove();
                        changed = true;
                    }
                }
                if (changed) save.invoke(s);
            }
        } catch (ReflectiveOperationException | RuntimeException e) {
            // גרסה אחרת של SolutionStore — ההצעות נשארות (לא מזיק)
        }
    }

    /** כמה הצעות שמורות לקבצים שבתיקייה (לבדיקות) */
    static int solutionsUnder(File dir) {
        String prefix = slash(dir.getAbsolutePath()).toLowerCase() + "/";
        int n = 0;
        for (SolutionStore.Entry e : new SolutionStore(storeFile()).all()) if (slash(e.path).toLowerCase().startsWith(prefix)) n++;
        return n;
    }

    static void delete(File f) {
        File[] k = f.listFiles();
        if (k != null) for (File c : k) delete(c);
        f.delete();
    }

    static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    // ------------------------------------------------------------------ Visual Studio

    static boolean vsRunning() {
        String[] out = ExercisePipeline.exec(java.util.Arrays.asList("tasklist", "/FI", "IMAGENAME eq devenv.exe", "/NH"), null, 15);
        return out != null && out[0].toLowerCase().contains("devenv.exe");
    }

    /**
     * פתיחה של תרגיל — אחרי "צור תרגיל", וגם "פתח את התרגיל": קודם משלימים מה שחסר (restore), ואז נפתחים כל הקבצים של התרגיל — מחלקת
     * הבסיס, היורשות ו-Main — והקובץ של הסעיף אחרון, פעיל, עם הסמן בשורה line. focus == null — הקובץ של הסעיף הראשון.
     * ב-Visual Studio: בתוך הפתרון של התרגילים (VsDte.openExercise), גם כשהוא סגור / פתוח על משהו אחר.
     */
    static void openExercise(java.awt.Component parent, BankStore.Question q, File focus, int line) {
        List<File> projects = projects(q);
        if (projects.isEmpty()) return;
        File dir = projects.get(projects.size() - 1);
        List<String> made = restore(q, dir);
        List<File> files = new ArrayList<File>(classFiles(q).values());
        if (focus == null || !focus.isFile()) {
            focus = null;
            AiScaffold.Exercise ex = AiScaffold.read(Json.obj(Json.parse(Json.write(q.exercise))));
            for (AiScaffold.Task t : ex.tasks) {
                File f = new File(dir, t.className + ext());
                if (focus == null && f.isFile() && methodLine(f, t.methodName) > 0) {
                    focus = f;
                    line = answerLine(f, methodLine(f, t.methodName));
                }
            }
            if (focus == null && !files.isEmpty()) {
                focus = files.get(0);
                line = 1;
            }
        }
        if (focus == null) return;
        // הסדר: שאר המחלקות, Main ליד הקובץ של הסעיף, ובסוף הקובץ של הסעיף
        java.util.Collections.reverse(files);
        files.remove(focus);
        open(dir, files, focus, line, true);
        if (!made.isEmpty())
            RtlDialog.show(parent, title(), RtlDialog.Kind.OK, "השלמנו קבצים שהיו חסרים בתרגיל", String.join(", ", made) + "\nמה שכתבת בשאר הקבצים לא השתנה.");
    }

    /**
     * הבסיס של התרגיל, לפני כל פתיחה: כל המחלקות שהשאלה נותנת (קובץ שנמחק / לא נוצר — נוצר שוב, רק הוא), וב-C# גם תיקיית התרגילים (הספרייה,
     * Directory.Build.props, הפתרון) והפרויקט (‎.csproj‎, הפרופילים). הרישום בפתרון — ב-open, ברקע. מחזיר את שמות קובצי הקוד שהושלמו.
     */
    static List<String> restore(BankStore.Question q, File dir) {
        List<String> made = new ArrayList<String>();
        Map<String, String> texts = new java.util.LinkedHashMap<String, String>();
        File[] now = dir.listFiles((d, n) -> n.endsWith(ext()));
        if (now == null) return made;
        for (File f : now) if (f.length() > 0) texts.put(f.getName().substring(0, f.getName().length() - ext().length()), read(f));
        for (Map.Entry<String, String> m : BankSections.missing(q.exercise, dir.getName(), texts, !ij).entrySet()) {
            File f = new File(dir, m.getKey() + ext());
            try {
                String code = !ij ? "\uFEFF" + BankSections.noMarks(m.getValue()) : BankSections.noMarks(m.getValue());
                Files.write(f.toPath(), code.getBytes(StandardCharsets.UTF_8));
                made.add(f.getName());
            } catch (IOException e) {
                opened.add("RESTORE-FAILED " + f.getName() + " " + e.getMessage());
            }
        }
        if (!ij) CsSolution.repair(root);
        if (!made.isEmpty()) opened.add("RESTORED " + String.join(",", made));
        return made;
    }

    /** השורה שבה עונים: מתחת ל"כאן עונים" שבתוך הפעולה, ואם התלמיד מחק אותה — הפעולה עצמה */
    static int answerLine(File f, int method) {
        String[] ls = read(f).split("\n", -1);
        for (int i = Math.max(0, method - 1); i < ls.length && i < method + 12; i++)
            if (ls[i].contains("כאן עונים") || ls[i].contains("כאן כותבים את התשובה")) return i + 2;
        return method;
    }

    /** פותח קובץ אחד של תרגיל ("לפעולה של סעיף א", "הכן סעיף ב") — באותה דרך, בתוך הפתרון — והסמן בשורה (מ-1) */
    static void openFile(File f, int line) {
        open(f.getAbsoluteFile().getParentFile(), new ArrayList<File>(), f, line, false);
    }

    private static void open(File dir, List<File> others, File focus, int line, boolean showTree) {
        for (File f : others) opened.add("FILE " + f.getName());
        opened.add("FILE " + focus.getName() + ":" + line);
        if (csBridge) ensureProject(dir);   // VS Code: בלי Visual Studio — הרישום ישר בקובץ
        if (bridged()) {
            if (showTree) bridge("REFRESH", root.toString());
            for (File f : others) bridge("OPEN", f.getAbsolutePath(), "0");
            bridge("OPEN", focus.getAbsolutePath(), String.valueOf(line));
            return;
        }
        if (Boolean.getBoolean("dsviz.noOpen") || !windows()) {
            ensureProject(dir);
            return;
        }
        // ברקע, בתור — כדי שהחלונות לא ייתקעו בזמן ש-Visual Studio עולה או עסוק, ושתי פתיחות לא יפתחו שני Visual Studio
        OPENER.execute(() -> {
            ensureProject(dir);
            Path sln = CsSolution.solution(root);
            Path csproj = dir.toPath().resolve(dir.getName() + ".csproj");
            boolean ok = sln != null && VsDte.openExercise(sln, csproj, others, focus, line, showTree);
            opened.add("DTE " + (ok ? 0 : 1));
            if (ok) return;
            // בלי האוטומציה (חסומה במחשב): לפחות הפתרון, ולא קובץ בודד בלי הפרויקט
            try {
                String dv = VsDte.devenv();
                if (dv != null && sln != null && !vsRunning()) new ProcessBuilder(dv, sln.toString()).start();
                else if (dv != null) new ProcessBuilder(dv, "/edit", focus.getPath()).start();
                else if (java.awt.Desktop.isDesktopSupported()) java.awt.Desktop.getDesktop().open((sln != null ? sln.toFile() : focus));
            } catch (IOException ignored) {
                // לא נפתח
            }
        });
    }

    private static final java.util.concurrent.ExecutorService OPENER = java.util.concurrent.Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "dsviz-open");
        t.setDaemon(true);
        return t;
    });

    /** ‎.csproj‎, הפרופילים והרישום בפתרון של פרויקט שבתוך Exercises — מה שחסר נוצר */
    private static void ensureProject(File dir) {
        try {
            if (!dir.getAbsoluteFile().getParentFile().equals(CsSolution.exercisesDir(root).toFile().getAbsoluteFile())) return;
            List<String> made = CsSolution.ensureProject(root, dir.getName());
            if (!made.isEmpty()) opened.add("PROJECT " + String.join(",", made));
        } catch (IOException e) {
            opened.add("PROJECT-FAILED " + e.getMessage());
        }
    }

    /**
     * גשר ל-IntelliJ: שורה אחת ל-127.0.0.1:port — "token\tפקודה\tארגומנטים". התוסף פותח קובץ (OPEN) או מרענן (REFRESH).
     * בלי גשר (בדיקות) — רק נרשם ב-opened. מחזיר את התשובה ("OK ..."), או null.
     */
    static String bridge(String cmd, String... args) {
        opened.add("BRIDGE " + cmd + " " + String.join(" ", args));
        return send(cmd, args);
    }

    /**
     * Visual Studio פתוח עם הפתרון הזה: הוא עצמו מוסיף את הפרויקט ("add", ‏arg = ה-.csproj) או מוציא אותו ("remove", ‏arg = השם),
     * דרך האוטומציה שלו (DTE), ושומר את הפתרון. כך אין "File Modification Detected" (שינוי של ה-.sln מבחוץ), והפרויקט מופיע מיד.
     * false — Visual Studio לא פתוח / פתוח עם פתרון אחר / לא הצליח: ואז משנים את קובץ ה-.sln עצמו.
     */
    static boolean inOpenVs(String action, Path sln, String arg) {
        if (bridged() || Boolean.getBoolean("dsviz.noOpen") || !windows() || sln == null || !vsRunning()) return false;
        String name = action.equals("add") ? new File(arg).getName().replaceFirst("\\.csproj$", "") : arg;
        // אחרי השמירה בודקים את קובץ ה-.sln עצמו: הפרויקט באמת נוסף / יצא. לא — קוד 6, ואז משנים את הקובץ בעצמנו
        String ps = VsDte.FIND   // בכל חלונות Visual Studio הפתוחים — זה שהפתרון פתוח בו
                + "for($i=0; $i -lt 20; $i++){ try { "
                + "if(-not $d.Solution.IsOpen){ Write-Output 'NOT-OPEN'; exit 5 }; "
                + "if([IO.Path]::GetFullPath($d.Solution.FullName) -ne $sln){ Write-Output ('OTHER ' + $d.Solution.FullName); exit 5 }; "
                + "if($env:DSVIZ_ACTION -eq 'add'){ $null=$d.Solution.AddFromFile($env:DSVIZ_ARG, $false) } "
                // הפרויקט לפי הנתיב שלו בפתרון — Solution.Item(נתיב) (ב-PowerShell לפרויקטי C# אין Name); ואם לא — UniqueName דרך IDispatch
                + "else { $n=0; try { $x=$d.Solution.Item($env:DSVIZ_REL); if($x){ $d.Solution.Remove($x); $n++ } } catch { Write-Output ('ITEM ' + $_) }; "
                + "if($n -eq 0){ $c=$d.Solution.Projects.Count; for($q=1; $q -le $c; $q++){ $x=$d.Solution.Projects.Item($q); $un=''; "
                + "try { $un=[string][System.__ComObject].InvokeMember('UniqueName', [Reflection.BindingFlags]::GetProperty, $null, $x, $null) } catch {}; "
                + "Write-Output ('PROJ ' + $un); if($un -eq $env:DSVIZ_REL){ $d.Solution.Remove($x); $n++ } } }; "
                + "Write-Output ('REMOVED ' + $n) }; "
                + "break } catch { Write-Output ('RETRY ' + $_); Start-Sleep -Milliseconds 1500 } }; if($i -ge 20){ exit 4 }; "
                + "for($k=0; $k -lt 10; $k++){ try { $d.Solution.SaveAs($d.Solution.FullName) } catch { Write-Output ('SAVE ' + $_) }; Start-Sleep -Milliseconds 700; "
                + "$has=([IO.File]::ReadAllText($sln)).Contains($env:DSVIZ_WANT); "
                + "if(($env:DSVIZ_ACTION -eq 'add') -eq $has){ Write-Output ('OK ' + $env:DSVIZ_ACTION + ' ' + $env:DSVIZ_NAME); exit 0 }; Start-Sleep -Milliseconds 800 }; "
                + "Write-Output ('NOT-SAVED ' + $env:DSVIZ_ACTION); exit 6";
        Path csproj = action.equals("add") ? Paths.get(arg) : CsSolution.exercisesDir(root).resolve(name).resolve(name + ".csproj");
        int code = powershell(ps, 70, "DSVIZ_ACTION", action, "DSVIZ_SLN", sln.toAbsolutePath().toString(), "DSVIZ_ARG", arg,
                "DSVIZ_NAME", name, "DSVIZ_WANT", "\"" + name + "\"", "DSVIZ_REL", slnRelative(sln, csproj));
        opened.add("VS-" + action.toUpperCase(java.util.Locale.ROOT) + " " + code);
        return code == 0;
    }

    /**
     * PowerShell עם התסריט מקודד (‎-EncodedCommand‎ — בלי בעיות של מרכאות בשורת הפקודה של Windows), ומשתני סביבה (שם, ערך, ...).
     * הפלט נכתב ליומן dsviz-bank-dte.txt בתיקייה הזמנית. מחזיר את קוד היציאה, או ‎-1‎ אם לא נגמר בזמן / לא רץ.
     */
    static int powershell(String script, int timeoutSec, String... env) {
        try {
            String enc = java.util.Base64.getEncoder().encodeToString(("$ProgressPreference='SilentlyContinue'; " + script).getBytes(StandardCharsets.UTF_16LE));
            ProcessBuilder pb = new ProcessBuilder("powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc);
            for (int i = 0; i + 1 < env.length; i += 2) pb.environment().put(env[i], env[i + 1]);
            File log = new File(System.getProperty("java.io.tmpdir"), "dsviz-bank-dte.txt");
            try (java.io.Writer w = new java.io.OutputStreamWriter(new java.io.FileOutputStream(log, true), StandardCharsets.UTF_8)) {
                w.write("--- " + new java.util.Date() + " " + (env.length > 1 ? env[1] : "") + "\n");
            }
            pb.redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.appendTo(log));
            Process p = pb.start();
            p.getOutputStream().close();
            if (!p.waitFor(timeoutSec, java.util.concurrent.TimeUnit.SECONDS)) {
                p.destroyForcibly();
                return -1;
            }
            return p.exitValue();
        } catch (Exception e) {
            return -1;
        }
    }

    /** הנתיב של הפרויקט ביחס לתיקיית הפתרון, עם \\ — כמו ש-Visual Studio מזהה אותו (UniqueName / StartupProjects) */
    static String slnRelative(Path sln, Path csproj) {
        try {
            return sln.toAbsolutePath().getParent().relativize(csproj.toAbsolutePath()).toString().replace('/', '\\');
        } catch (IllegalArgumentException e) {
            return csproj.toString();
        }
    }

    static boolean windows() {
        return System.getProperty("os.name", "").startsWith("Windows");
    }

    /** IntelliJ / Visual Studio מציג עכשיו חלון דו-שיח (למשל שגיאות בהרצה, או "פתיחת קובץ") — שהחלון הצף לא יסתיר אותו */
    static boolean ideDialog() {
        return bridged() ? "1".equals(send("DIALOG")) : vsDialog;
    }

    private static volatile boolean vsDialog;
    private static boolean vsWatching;

    /**
     * Visual Studio: תהליך PowerShell אחד ברקע בודק כל ‎0.6‎ שניות אם החלון שמקדימה הוא חלון דו-שיח של Visual Studio (חלון של devenv
     * שיש לו חלון-אב — הדו-שיחים; לחלון הראשי אין), ומדפיס 1 / 0 כשזה משתנה. נסגר לבד כשהכלי נסגר.
     */
    static synchronized void watchVsDialogs() {
        if (bridged() || vsWatching || Boolean.getBoolean("dsviz.noOpen") || !windows()) return;
        vsWatching = true;
        String pid = java.lang.management.ManagementFactory.getRuntimeMXBean().getName().split("@")[0];
        String ps = "Add-Type -Namespace DsViz -Name W -MemberDefinition '"
                + "[DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow(); "
                + "[DllImport(\"user32.dll\")] public static extern IntPtr GetWindow(IntPtr h, uint c); "
                + "[DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);'; "
                + "$last=''; while($true){ "
                + "if(-not (Get-Process -Id ([int]$env:DSVIZ_PARENT) -ErrorAction SilentlyContinue)){ exit 0 }; "
                + "$s='0'; $h=[DsViz.W]::GetForegroundWindow(); "
                + "if($h -ne [IntPtr]::Zero -and [DsViz.W]::GetWindow($h, 4) -ne [IntPtr]::Zero){ "
                + "$p=[uint32]0; [void][DsViz.W]::GetWindowThreadProcessId($h, [ref]$p); "
                + "if((Get-Process -Id ([int]$p) -ErrorAction SilentlyContinue).ProcessName -eq 'devenv'){ $s='1' } }; "
                + "if($s -ne $last){ [Console]::Out.WriteLine($s); [Console]::Out.Flush(); $last=$s }; "
                + "Start-Sleep -Milliseconds 600 }";
        String enc = java.util.Base64.getEncoder().encodeToString(ps.getBytes(StandardCharsets.UTF_16LE));
        try {
            ProcessBuilder pb = new ProcessBuilder("powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc);
            pb.environment().put("DSVIZ_PARENT", pid);
            pb.redirectErrorStream(true);
            final Process p = pb.start();
            p.getOutputStream().close();
            Runtime.getRuntime().addShutdownHook(new Thread(p::destroy));
            Thread t = new Thread(() -> {
                try (java.io.BufferedReader in = new java.io.BufferedReader(new java.io.InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
                    for (String l; (l = in.readLine()) != null;) {
                        l = l.trim();
                        if (l.equals("1") || l.equals("0")) vsDialog = l.equals("1");
                    }
                } catch (IOException ignored) {
                    // התהליך נסגר
                }
                vsDialog = false;
            }, "dsviz-vs-dialogs");
            t.setDaemon(true);
            t.start();
        } catch (IOException e) {
            vsWatching = false;
        }
    }

    static String send(String cmd, String... args) {
        if (port <= 0 || Boolean.getBoolean("dsviz.noOpen")) return null;
        try (java.net.Socket so = new java.net.Socket()) {
            so.connect(new java.net.InetSocketAddress(java.net.InetAddress.getLoopbackAddress(), port), 3000);
            so.setSoTimeout(15000);
            java.io.Writer w = new java.io.OutputStreamWriter(so.getOutputStream(), StandardCharsets.UTF_8);
            w.write(token + "\t" + cmd + (args.length == 0 ? "" : "\t" + String.join("\t", args)) + "\n");
            w.flush();
            return new java.io.BufferedReader(new java.io.InputStreamReader(so.getInputStream(), StandardCharsets.UTF_8)).readLine();
        } catch (IOException e) {
            return null;   // IntelliJ נסגר — לא נופלים
        }
    }

    /** השורה (מ-1) של הכותרת של הפעולה בקובץ, או 0 */
    static int methodLine(File f, String method) {
        try {
            List<String> lines = Files.readAllLines(f.toPath(), StandardCharsets.UTF_8);
            Pattern p = Pattern.compile("^\\s*(public|private|protected|internal|static)\\b.*\\b" + Pattern.quote(method) + "\\s*\\(");
            for (int i = 0; i < lines.size(); i++) if (p.matcher(lines.get(i)).find()) return i + 1;
        } catch (IOException ignored) {
            // אין קובץ
        }
        return 0;
    }
}
