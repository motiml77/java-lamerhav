package il.lamerhav.dsviz;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import javax.swing.JDialog;
import javax.swing.SwingUtilities;

/**
 * כל פתיחה של תרגיל: הבסיס שלם, ומה שחסר מושלם — ושום דבר שהתלמיד כתב לא נדרס.
 *   1. כל השאלות במאגר (Java ו-C#): מוחקים כל מחלקה בנפרד — מה שמושלם הוא בדיוק הקובץ שנוצר מהשאלה, ורק הוא.
 *   2. C# על תיקייה אמיתית (inheritance-override-say — Animal, Cat, Dog, Program): "צור תרגיל" פותח את כל הקבצים; ואחרי שמחקו את
 *      מחלקת הבסיס, ה-csproj, הפרופילים, הרישום בפתרון, הפתרון עצמו והספרייה — "פתח את התרגיל" מחזיר הכול.
 *   java -cp dsviz-bank-vs.jar:dsviz.jar:<זה> il.lamerhav.dsviz.BankOpenIt <תבנית DataStructures-CS> <תיקיית עבודה>
 */
public final class BankOpenIt {
    static int fails, oks;

    static void check(String id, boolean ok, String text, Object got) {
        if (ok) oks++; else fails++;
        System.out.println((ok ? "  ok   " : "  FAIL ") + id + "  " + text + (ok ? "" : " — " + got));
    }

    static String text(Path p) throws Exception {
        return new String(Files.readAllBytes(p), StandardCharsets.UTF_8).replace("\uFEFF", "");
    }

    public static void main(String[] a) throws Exception {
        System.setProperty("dsviz.noOpen", "true");
        for (boolean cs : new boolean[] { false, true }) all(cs);
        folder(new File(a[0]).toPath(), new File(a[1]).toPath());
        System.out.println("SUMMARY " + oks + " ok / " + fails + " FAIL");
        System.exit(fails == 0 ? 0 : 1);
    }

    static void all(boolean cs) {
        BankStore store = BankStore.load(cs);
        int files = 0;
        List<String> bad = new ArrayList<String>();
        for (BankStore.Question q : store.questions) {
            int sections = Json.arr(q.exercise.get("tasks")).size();
            for (int n : new int[] { 1, sections }) {
                AiScaffold.Exercise ex = AiScaffold.read(Json.obj(Json.parse(Json.write(BankSections.firstSections(q.exercise, n)))));
                Map<String, String> now = new LinkedHashMap<String, String>();
                for (AiScaffold.GeneratedFile g : AiScaffold.build(ex, "ex01_x", new ArrayList<String>()))
                    now.put(g.className, sections > 1 ? BankSections.markSections(g.code, ex.tasks.get(0), cs) : g.code);
                if (!BankSections.missing(q.exercise, "ex01_x", now, cs).isEmpty()) bad.add(q.id + ": שלם, ובכל זאת הושלם משהו");
                for (String k : now.keySet()) {
                    Map<String, String> left = new LinkedHashMap<String, String>(now);
                    left.remove(k);
                    Map<String, String> made = BankSections.missing(q.exercise, "ex01_x", left, cs);
                    files++;
                    if (!made.keySet().equals(java.util.Collections.singleton(k))) bad.add(q.id + "/" + k + ": " + made.keySet());
                    // הסעיף האחרון נמחק עם הקובץ — מחזירים עד הסעיף שנשאר בקוד; אחרת בדיוק אותו קובץ
                    else if (n == 1 && !made.get(k).equals(now.get(k))) bad.add(q.id + "/" + k + ": תוכן שונה");
                }
            }
        }
        check(cs ? "all-cs" : "all-java", bad.isEmpty() && files > 300, (cs ? "C#" : "Java") + ": " + store.questions.size() + " שאלות, " + files + " מחיקות של קובץ — כל אחת הושלמה בדיוק", bad.stream().limit(8).collect(Collectors.toList()));
        // התלמיד העביר מחלקה לקובץ אחר — לא חסרה
        for (BankStore.Question q : store.questions) if (q.id.equals("inheritance-override-say")) {
            Map<String, String> t = new LinkedHashMap<String, String>();
            t.put("Program", "public class Program { }\nclass Animal { }\n// class Dog");
            t.put("Cat", "class Cat : Animal { }");
            check("moved" + (cs ? "-cs" : ""), BankSections.missing(q.exercise, "x", t, cs).keySet().toString().equals("[Dog]"), "מחלקה שהועברה לקובץ אחר לא נוצרת פעמיים (והערה לא נחשבת מחלקה)", BankSections.missing(q.exercise, "x", t, cs).keySet());
        }
    }

    static void copy(Path from, Path to) throws Exception {
        try (java.util.stream.Stream<Path> s = Files.walk(from)) {
            for (Path p : s.collect(Collectors.toList())) {
                Path d = to.resolve(from.relativize(p).toString());
                if (Files.isDirectory(p)) Files.createDirectories(d); else Files.copy(p, d);
            }
        }
    }

    static void folder(Path template, Path work) throws Exception {
        Path home = work.resolve("home"), root = work.resolve("DataStructures-CS");
        System.setProperty("user.home", home.toString());
        // ההתקנה שממנה משלימים: בבדיקה — דרך המיקום של ה-Mac (project-cs), כי LOCALAPPDATA קיים רק ב-Windows
        copy(template, home.resolve("Library/Application Support/DSViz/project-cs"));
        copy(template, root);
        BankVs.init(root);
        BankStore.Question q0 = null;
        for (BankStore.Question x : BankVs.store.questions) if (x.id.equals("inheritance-override-say")) q0 = x;
        final BankStore.Question q = q0;
        ExercisePipeline.Result r = BankVs.create(q, new ExercisePipeline.Progress() {
            public void say(String text) { }

            public boolean cancelled() { return false; }
        });
        Path dir = CsSolution.exercisesDir(root).resolve(r.folderName);
        Path sln = CsSolution.solution(root);
        BankVs.opened.clear();
        BankVs.openExercise(null, q, r.focus, r.line + 1);
        String op = BankVs.opened.toString();
        check("create-all", op.contains("FILE Animal.cs") && op.contains("FILE Dog.cs") && op.contains("FILE Program.cs") && op.matches(".*FILE Cat\\.cs:[1-9]\\d*\\]"),
                "\"צור תרגיל\": נפתחים Animal, Dog, Program — ואחרון Cat, עם הסמן בסעיף", op);
        check("create-clean", !op.contains("RESTORED") && !op.contains("PROJECT"), "תרגיל שלם: לא הושלם ולא השתנה כלום", op);

        String animal = text(dir.resolve("Animal.cs"));
        Files.write(dir.resolve("Cat.cs"), text(dir.resolve("Cat.cs")).replaceFirst("\\}\\s*$", "    // שלי\n}\n").getBytes(StandardCharsets.UTF_8));
        String mine = text(dir.resolve("Cat.cs"));
        for (String f : new String[] { "Animal.cs", r.folderName + ".csproj", "Properties/launchSettings.json" }) Files.delete(dir.resolve(f));
        Files.delete(sln);
        Files.delete(root.resolve("Directory.Build.props"));
        Files.delete(root.resolve("lib").resolve(CsSolution.LIB));
        BankVs.opened.clear();
        final boolean[] seen = { false };
        Thread closer = new Thread(() -> {
            for (int i = 0; i < 100 && !seen[0]; i++) {
                BankVs.sleep(100);
                for (java.awt.Window w : java.awt.Window.getWindows())
                    if (w instanceof JDialog && w.isShowing()) SwingUtilities.invokeLater(() -> { seen[0] = true; w.dispose(); });
            }
        });
        closer.start();
        SwingUtilities.invokeAndWait(() -> BankVs.openExercise(null, q, null, 0));
        closer.join();
        op = BankVs.opened.toString();
        check("restore-base", text(dir.resolve("Animal.cs")).equals(animal), "\"פתח את התרגיל\": מחלקת הבסיס שנמחקה חזרה, בדיוק כמו שהייתה", op);
        check("restore-mine", text(dir.resolve("Cat.cs")).equals(mine), "מה שהתלמיד כתב ב-Cat.cs לא השתנה", "");
        check("restore-project", Files.isRegularFile(dir.resolve(r.folderName + ".csproj")) && Files.isRegularFile(dir.resolve("Properties/launchSettings.json")), "ה-csproj והפרופילים חזרו", op);
        String s = CsSolution.solution(root) == null ? "" : text(CsSolution.solution(root));
        check("restore-sln", s.contains("\"" + r.folderName + "\"") && s.contains("\"StackExamples\"") && s.split("= \"" + r.folderName + "\"").length == 2, "הפתרון שנמחק חזר, והתרגיל רשום בו פעם אחת", s.length());
        check("restore-root", CsSolution.check(root) == null, "הספרייה ו-Directory.Build.props חזרו", CsSolution.check(root));
        check("restore-open", op.contains("RESTORED Animal.cs") && op.contains("FILE Animal.cs") && op.contains("FILE Dog.cs") && op.matches("(?s).*FILE Cat\\.cs:[1-9]\\d*.*"), "ונפתחו כל הקבצים", op);
        final int at = Integer.parseInt(op.replaceAll("(?s).*FILE Cat\\.cs:(\\d+).*", "$1"));
        check("open-line", text(dir.resolve("Cat.cs")).split("\n")[at - 2].contains("כאן עונים"), "\"פתח את התרגיל\": הסמן בשורה שמתחת ל\"כאן עונים\"", at);
        check("restore-say", seen[0], "הודעה: אילו קבצים הושלמו", "");

        // הפתרון קיים אבל התרגיל לא רשום בו — נרשם; בלי תבנית של ההתקנה ובלי פתרון — פתרון חדש
        BankVs.unregister(CsSolution.solution(root), r.folderName);
        List<String> made = CsSolution.ensureProject(root, r.folderName);
        check("register", made.equals(java.util.Collections.singletonList("DataStructures-CS.sln")) && text(CsSolution.solution(root)).contains("\"" + r.folderName + "\""), "תרגיל שיצא מהפתרון חוזר אליו", made);
        check("again", CsSolution.ensureProject(root, r.folderName).isEmpty(), "פעם שנייה: אין מה להשלים", "");
        System.setProperty("user.home", work.resolve("nohome").toString());
        Files.delete(CsSolution.solution(root));
        CsSolution.repair(root);
        CsSolution.ensureProject(root, r.folderName);
        check("new-sln", CsSolution.solution(root) != null && text(CsSolution.solution(root)).contains(".Debug|Any CPU.Build.0"), "אין פתרון ואין תבנית: נוצר פתרון חדש עם התרגיל", "");
        Files.delete(dir.resolve("Dog.cs"));
        BankVs.opened.clear();
        BankVs.restore(q, dir.toFile());
        check("jump-restore", Files.isRegularFile(dir.resolve("Dog.cs")), "גם \"לפעולה של סעיף\" ו\"הכן סעיף\" משלימים קודם", BankVs.opened);
    }
}
