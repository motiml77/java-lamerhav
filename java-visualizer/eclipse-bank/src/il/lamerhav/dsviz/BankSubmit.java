package il.lamerhav.dsviz;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * "שלח תשובה" של תרגיל ממאגר השאלות — מה שמשותף לחלון "השאלה" של Eclipse (BankFloat, SWT) ולזה של Visual Studio / VS Code /
 * IntelliJ (BankVsFloat, Swing): אילו קבצים נשלחים, בדיקת ההרצה (RunCheck) מול הפלט הרצוי של השאלה, והנוסחים.
 * השליחה עצמה, מי מקבל, ותיבת היוצא כשאין אינטרנט — Submit (בכניסה המשותפת).
 */
final class BankSubmit {
    private BankSubmit() {}

    private static volatile long gradesAt;

    /**
     * הציונים מהמורה: ברקע (בלי לעכב את החלון) שואלים את השרת, ושומרים לכל שאלה (BankProgress.syncGrades) — חלון השאלה מתעדכן
     * לבד. רק לתלמיד שמשויך למורה, לכל היותר פעם בחצי דקה; בלי אינטרנט — נשאר מה ששמור
     */
    static void syncGradesLater() {
        if (Submit.mode().isEmpty()) return;   // תלמיד שמשויך למורה, או מחשב מעבדה (גם אליו המורה שולח שיעורי בית)
        if (System.currentTimeMillis() - gradesAt < 30000) return;
        gradesAt = System.currentTimeMillis();
        Thread t = new Thread(BankSubmit::syncGrades, "dsviz-grades");
        t.setDaemon(true);
        t.start();
    }

    static void syncGrades() {
        sync("");
    }

    /** בדיקה מלאה לפחות פעם בשעה, גם כשהחותמת לא השתנתה */
    private static final long FULL_MS = 60 * 60 * 1000L;

    /**
     * הבדיקה הקלה לעיגול על הכפתור "מאגר שאלות" (HomeworkBadge), כל כמה דקות: אם מהבדיקה הקודמת המורה לא שינה כלום (החותמת אותה
     * אחת) — השרת עונה "אותו דבר" ולא קורא את שיעורי הבית. חוסם (לא בחוט של המסך)
     */
    static void syncBadge() {
        Map<String, Object> h = BankProgress.get().homeworkData();
        double at = h.get("syncedAt") instanceof Number ? ((Number) h.get("syncedAt")).doubleValue() : 0;
        double age = System.currentTimeMillis() - at;
        sync(age >= 0 && age < FULL_MS ? Json.str(h.get("stamp")) : "");
    }

    /** @return השרת ענה */
    private static boolean sync(String stamp) {
        try {
            String mode = Submit.mode();
            if (mode.isEmpty()) return false;
            Account.Result r = "station".equals(mode) ? Account.stationHomework(stamp) : Account.studentWork(stamp);
            if ("station".equals(mode)) applyStation(r, Submit.teacher()); else applyWork(r);
            return r.ok() || "none".equals(r.status);
        } catch (Throwable ignored) {
            return false;   // בפעם הבאה
        }
    }

    static final String REFRESH = "שאלות מהמורה — רענון", REFRESHING = "בודק מול השרת…";

    /** מי רואה את "רענון": תלמיד שמשויך למורה, ומחשב מעבדה */
    static boolean canRefresh() {
        return BankHomework.teacherForTest != null || Submit.available();
    }

    /** הכפתור "רענון" שבתוך המאגר: שואל את השרת עכשיו, ומחזיר מה לכתוב במקומו לכמה שניות. חוסם (לא בחוט של המסך) */
    static String refreshNow() {
        LabHomework.opened();
        gradesAt = System.currentTimeMillis();
        if (!sync("")) return "אין חיבור לשרת — נסו שוב";
        int n = HomeworkBadge.count();
        return n == 0 ? "אין שאלות חדשות מהמורה" : n == 1 ? "שאלה אחת להגשה" : n + " שאלות להגשה";
    }

    /**
     * מחשב מעבדה: שיעורי הבית שהמורה שלח למחשבי המעבדה (Account.stationHomework). שרת שלא מכיר ("none") — אין; בלי אינטרנט —
     * נשאר מה ששמור. נשמרים על BankHomework.STATION (לא על תלמיד)
     */
    static void applyStation(Account.Result r, String teacher) {
        if ("none".equals(r.status)) {
            // רק מה שנשמר למחשב המעבדה — לא שיעורי בית של תלמיד שהתחבר כאן קודם (הם נעלמים לבד: התלמיד השמור שונה)
            if (BankHomework.STATION.equals(Json.str(BankProgress.get().homeworkData().get("student")))) BankProgress.get().clearHomework();
            return;
        }
        if (!r.ok() || Boolean.TRUE.equals(r.body.get("same"))) return;
        if (r.body.get("homework") instanceof List) {
            String t = teacher == null || teacher.isEmpty() ? Json.str(Json.obj(r.body.get("teacher")).get("name")) : teacher;
            BankProgress.get().syncHomework(t, BankHomework.STATION, Json.str(r.body.get("stamp")), Json.arr(r.body.get("homework")));
        }
    }

    /** התשובה של השרת (Account.studentWork): הציונים, ושיעורי הבית (גם לבדיקות — תשובה של שרת ישן, בלי homework) */
    static void applyWork(Account.Result r) {
        // השרת אומר שאין למי (לא משויך יותר / שרת בלי ציונים) — גם אין שיעורי בית
        if ("none".equals(r.status)) { BankProgress.get().clearHomework(); return; }
        if (!r.ok() || Boolean.TRUE.equals(r.body.get("same"))) return;
        Map<String, Object[]> grades = new LinkedHashMap<String, Object[]>();
        for (Object o : Json.arr(r.body.get("work"))) {
            Map<String, Object> w = Json.obj(o);
            String id = Json.str(w.get("bankId"));
            if (!id.isEmpty() && w.get("grade") instanceof Number) grades.put(id, new Object[] { w.get("grade"), Boolean.TRUE.equals(w.get("again")) });
        }
        BankProgress.get().syncGrades(grades);
        // שיעורי הבית — באותה תשובה (BankHomework). שרת ישן בלי השדה הזה: אין שיעורי בית, ואין כפתור
        if (r.body.get("homework") instanceof List) {
            // המורה כמו שנשמר בכניסה (Submit.teacher — מולו BankHomework בודק שזה עדיין אותו מורה); אם אין — מהתשובה
            String teacher = Submit.teacher();
            if (teacher.isEmpty()) teacher = Json.str(Json.obj(r.body.get("teacher")).get("name"));
            // והתלמיד שהשרת ענה לו: באותו מחשב יכול להיכנס אחר כך תלמיד אחר (אותו קובץ התקדמות)
            String student = "";
            try {
                Account.Access a = Account.current();
                if (a != null && a.isStudent()) student = a.email;
            } catch (Throwable ignored) {
                // בלי הכניסה — בלי בדיקה
            }
            BankProgress.get().syncHomework(teacher, student, Json.str(r.body.get("stamp")), Json.arr(r.body.get("homework")));
        } else {
            BankProgress.get().clearHomework();
        }
    }

    /**
     * הגשה ממחשב מעבדה נשלחה: היא לא נרשמת במחשב (כמה תלמידים עובדים עליו), ולכן שואלים את השרת מיד — השאלה מסומנת "הוגש", והעיגול
     * על "מאגר שאלות" יורד. החותמת נמחקת קודם: גם אם התוכנה נסגרת עכשיו, הבדיקה הבאה (HomeworkBadge) תהיה מלאה
     */
    static void stationSent() {
        BankProgress.get().forgetStamp();
        resetGradesClock();
        syncGradesLater();
    }

    /** לשאול שוב מיד (אחרי הגשה; וגם לבדיקות) */
    static void resetGradesClock() {
        gradesAt = 0;
    }

    /**
     * קובצי הקוד של התרגיל: כל קובץ עם הסיומת הזו שנמצא ישירות בתיקיית התרגיל (גם קבצים שהתלמיד הוסיף שם) — שם → תוכן,
     * והקובץ של main ראשון. קובץ שאי אפשר לקרוא מדלגים עליו.
     */
    static Map<String, String> files(File dir, String ext, String mainClass) {
        Map<String, String> out = new LinkedHashMap<String, String>();
        File[] all = dir == null ? null : dir.listFiles();
        if (all == null) return out;
        Arrays.sort(all);
        File main = new File(dir, mainClass + ext);
        if (main.isFile()) put(out, main);
        for (File f : all) if (f.isFile() && f.getName().toLowerCase().endsWith(ext) && !f.equals(main)) put(out, f);
        return out;
    }

    private static void put(Map<String, String> out, File f) {
        try {
            String text = new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
            if (text.startsWith("﻿")) text = text.substring(1);
            out.put(f.getName(), text);
        } catch (IOException e) {
            // קובץ תפוס / בלי הרשאה — לא נשלח
        }
    }

    /** ההגשה של השאלה: הפרטים שהמורה רואה (נושא, שם השאלה, רמה, התוכנה) והקבצים */
    static Submit.Work work(BankStore.Question q, String topicTitle, Map<String, String> files, String mainClass, String ext, String app) {
        Submit.Work w = new Submit.Work();
        w.source = "bank";
        w.bankId = q.id;
        w.topic = topicTitle == null ? "" : topicTitle;
        w.title = q.title;
        w.level = q.level.title;
        w.app = app;
        w.main = files.containsKey(mainClass + ext) ? mainClass + ext : files.isEmpty() ? "" : files.keySet().iterator().next();
        w.files.putAll(files);
        return w;
    }

    /**
     * בדיקת ההרצה לפני ההגשה: הקוד של התלמיד נבנה ורץ (עד 10 שניות), והפלט מושווה לפלט הרצוי של השאלה.
     * cs — C# (dsvizCs: הפקודה של dsviz-cs); אחרת Java (lib — dsviz.jar, javaExe — ה-java של הסביבה או null)
     */
    static RunCheck.Result check(BankStore.Question q, Map<String, String> files, String mainClass, boolean cs, File lib, String javaExe, List<String> dsvizCs) {
        try {
            String expected = expectedFor(q, files);
            return cs ? RunCheck.cs(files, dsvizCs, expected) : RunCheck.java(files, mainClass, lib, javaExe, expected);
        } catch (Throwable t) {
            return new RunCheck.Result();   // לא נבדק — ההגשה נשלחת בלי בדיקת הרצה
        }
    }

    /**
     * הפלט הרצוי לבדיקת ההרצה של ההגשה: רק הסעיפים שכבר בקוד (סעיף אחרי סעיף — "הכן סעיף ב"). תלמיד שהכין ופתר רק את סעיף א
     * מקבל "הפלט תואם" ולא "הפלט שונה" בגלל השורות של סעיף ב שעוד לא בקוד. כמו בחלון השאלה (BankQuestionPanel).
     * files — שם קובץ → הקוד (כמו שנשלח); המחלקה היא שם הקובץ בלי הסיומת.
     */
    static String expectedFor(BankStore.Question q, Map<String, String> files) {
        String full = q.expectedOutput();
        try {
            AiScaffold.Exercise ex = AiScaffold.read(Json.obj(Json.parse(Json.write(q.exercise))));
            Map<String, String> texts = new LinkedHashMap<String, String>();
            for (Map.Entry<String, String> f : files.entrySet()) {
                String n = f.getKey();
                int dot = n.lastIndexOf('.');
                texts.put(dot > 0 ? n.substring(0, dot) : n, f.getValue());
            }
            int ready = BankSections.prepared(ex, texts);
            if (ready <= 0 || ready >= ex.tasks.size()) return full;
            return BankSections.expectedUpTo(full, BankSections.labels(q.exercise), ready);
        } catch (Throwable t) {
            return full;
        }
    }

    // ------------------------------------------------------------------ "שלח תשובה": מה רואים מעל הכפתור, ומתי שולחים מיד

    /** השורות שמעל הכפתור "שלח תשובה" בחלון השאלה */
    static final class Strip {
        static final int NONE = 0, TODO = 1, QUEUED = 2, SENT = 3;
        /** TODO — שיעורי בית שעוד לא נשלחו; QUEUED — נשמר במחשב (אין אינטרנט); SENT — התקבל אצל המורה */
        int kind = NONE;
        String title = "", detail = "";
    }

    /** note — ההודעה על ההגשה של השאלה הזו ("" — לא הוגשה מהמחשב הזה); queued — היא עוד מחכה לאינטרנט */
    static Strip strip(BankStore.Question q, String note, boolean queued) {
        Strip s = new Strip();
        if (note != null && !note.isEmpty()) {
            s.kind = queued ? Strip.QUEUED : Strip.SENT;
            s.title = note;
            return s;
        }
        BankHomework hw = BankHomework.current();
        BankHomework.Sheet sheet = hw == null ? null : hw.sheetOf(q.id);
        if (sheet == null) return s;
        for (BankHomework.Item i : sheet.items) {
            if (!i.bankId.equals(q.id)) continue;
            if (i.waiting) {
                s.kind = Strip.QUEUED;
                s.title = "התשובה נשמרה במחשב, ותישלח למורה לבד כשיהיה אינטרנט.";
            } else if (i.done && "student".equals(Submit.mode())) {   // הוגש ממחשב אחר (בעמדת מחשב — אולי תלמיד אחר, אז לא כותבים)
                s.kind = Strip.SENT;
                s.title = "התשובה התקבלה אצל המורה" + (hw.teacher.isEmpty() ? "." : " " + hw.teacher + ".");
            } else {
                s.kind = Strip.TODO;
                s.title = "שיעורי בית מהמורה" + (hw.teacher.isEmpty() ? "" : " " + hw.teacher);
                String due = hw.dueLine(sheet);
                s.detail = due.isEmpty() ? "כשהתשובה מוכנה — שולחים אותה מכאן."
                        : due.startsWith("עד ") ? "להגשה " + due + ". כשהתשובה מוכנה — שולחים אותה מכאן." : due + ", ועדיין אפשר לשלוח.";
            }
            break;
        }
        return s;
    }

    /** כמה סעיפים עוד לא בקוד ("הכן סעיף ב") — 0: הכול בקוד */
    static int missing(BankStore.Question q, Map<String, String> files) {
        try {
            AiScaffold.Exercise ex = AiScaffold.read(Json.obj(Json.parse(Json.write(q.exercise))));
            Map<String, String> texts = new LinkedHashMap<String, String>();
            for (Map.Entry<String, String> f : files.entrySet()) {
                int dot = f.getKey().lastIndexOf('.');
                texts.put(dot > 0 ? f.getKey().substring(0, dot) : f.getKey(), f.getValue());
            }
            return Math.max(0, ex.tasks.size() - BankSections.prepared(ex, texts));
        } catch (Throwable t) {
            return 0;   // לא הצלחנו לבדוק — לא מזהירים
        }
    }

    /** הסעיפים שעוד לא בקוד, כהודעה לתלמיד לפני השליחה ("" — הכול בקוד) */
    static String missingText(BankStore.Question q, Map<String, String> files) {
        int m = missing(q, files), all = BankSections.labels(q.exercise).size();
        if (m <= 0 || files.isEmpty()) return "";
        if (m >= all) return "";   // לא זיהינו אף פעולה (התלמיד שינה שמות) — בדיקת ההרצה תגיד מה קרה
        return "בקוד יש עכשיו " + (all - m == 1 ? "סעיף אחד" : (all - m) + " סעיפים") + " מתוך " + all + ". אפשר לחזור ולהוסיף את הסעיף הבא (\"הכן סעיף\"), או לשלוח את מה שיש.";
    }

    /**
     * לחיצה אחת על "שלח תשובה": הקוד רץ, הפלט נכון וכל הסעיפים בקוד — נשלח מיד, בלי עוד שאלה. בכל מצב אחר (לא מתקמפל, פלט שונה,
     * חסר סעיף, לא נבדק) — הדף מסביר, והתלמיד בוחר "שלח בכל זאת" או חוזר לתקן. בעמדת מחשב — תמיד הדף ("שם המגיש" חובה)
     */
    static boolean sendNow(BankStore.Question q, RunCheck.Result check, Map<String, String> files) {
        return "student".equals(Submit.mode()) && check != null && "good".equals(check.tone()) && !files.isEmpty() && missing(q, files) == 0;
    }

    /** מה נשלח — שורה לדף ההגשה */
    static String filesLine(Map<String, String> files) {
        if (files.isEmpty()) return "לא נמצאו קובצי קוד של התרגיל.";
        return (files.size() == 1 ? "הקובץ שיישלח: " : "הקבצים שיישלחו: ") + String.join(", ", files.keySet());
    }
}
