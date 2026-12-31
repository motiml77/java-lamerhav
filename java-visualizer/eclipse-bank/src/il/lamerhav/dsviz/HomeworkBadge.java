package il.lamerhav.dsviz;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/**
 * העיגול הקטן על הכפתור "מאגר שאלות": המורה שלח לתלמיד (או למחשב המעבדה) שאלות שעוד לא הוגשו. לוחצים — המאגר נפתח, ובראש הרשימה
 * הכפתור של שיעורי הבית מוביל ישר לשאלה (BankHomework).
 *
 * ב-Eclipse הכפתור נבדק באותו תהליך (BankBadge). ב-Visual Studio, ב-IntelliJ וב-VS Code המאגר הוא תהליך נפרד: הם מפעילים כל כמה
 * דקות את HomeworkCheck, והתוצאה נכתבת ל-‎~/.dsviz/homework-badge.json‎: {"count": 2, "text": "..."} — גם חלון המאגר הפתוח מעדכן
 * את הקובץ (follow), ולכן העיגול נעלם מיד אחרי "שלח תשובה".
 */
final class HomeworkBadge {
    private HomeworkBadge() {}

    /** כמה שאלות מחכות להגשה (כל שאלה פעם אחת). שיעורי בית שהמועד שלהם עבר — לא: אחרת העיגול היה נשאר לתמיד */
    static int count() {
        return count(BankHomework.current());
    }

    static int count(BankHomework h) {
        if (h == null) return 0;
        Set<String> ids = new LinkedHashSet<String>();
        for (BankHomework.Sheet s : h.sheets) {
            if (s.past(h.now)) continue;
            for (BankHomework.Item i : s.items) if (!i.done && !i.waiting) ids.add(i.bankId);
        }
        return ids.size();
    }

    /** ההסבר ליד הכפתור: "שיעורי בית מהמורה דנה כהן: 2 שאלות להגשה", או "" כשאין */
    static String text(BankHomework h) {
        int n = count(h);
        if (n == 0) return "";
        return "שיעורי בית" + (h.teacher.isEmpty() ? "" : " מהמורה " + h.teacher) + ": " + (n == 1 ? "שאלה אחת" : n + " שאלות") + " להגשה";
    }

    /** ‎-Ddsviz.badgeFile=<קובץ>‎ — לבדיקות */
    static File file() {
        String p = System.getProperty("dsviz.badgeFile");
        return p != null && !p.isEmpty() ? new File(p) : new File(System.getProperty("user.home"), ".dsviz/homework-badge.json");
    }

    /** כותב את המצב לקובץ — רק אם הוא השתנה (התוכנות עוקבות אחרי הקובץ) */
    static synchronized void publish() {
        try {
            BankHomework h = BankHomework.current();
            Map<String, Object> m = new LinkedHashMap<String, Object>();
            m.put("count", (double) count(h));
            m.put("text", text(h));
            byte[] now = Json.write(m).getBytes(StandardCharsets.UTF_8);
            File f = file();
            if (f.isFile() && java.util.Arrays.equals(Files.readAllBytes(f.toPath()), now)) return;
            if (f.getParentFile() != null) f.getParentFile().mkdirs();
            File tmp = new File(f.getPath() + "." + System.nanoTime() + ".tmp");
            Files.write(tmp.toPath(), now);
            try {
                Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
            } finally {
                Files.deleteIfExists(tmp.toPath());
            }
        } catch (Exception e) {
            // אי אפשר לכתוב — העיגול יתעדכן בבדיקה הבאה
        }
    }

    /** חלון המאגר פתוח (תהליך נפרד): הקובץ מתעדכן מיד אחרי הגשה, אחרי בדיקה מול השרת, ואחרי כניסה / התנתקות */
    static void follow() {
        BankProgress.get().listen(HomeworkBadge::publish);
        AccessGate.onChange(() -> {
            publish();
            Thread t = new Thread(() -> { BankSubmit.syncBadge(); publish(); }, "dsviz-homework-badge");
            t.setDaemon(true);
            t.start();
        });
        publish();
    }
}
