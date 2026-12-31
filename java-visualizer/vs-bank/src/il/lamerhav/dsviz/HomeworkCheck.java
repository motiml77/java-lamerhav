package il.lamerhav.dsviz;

import java.nio.file.Paths;

/**
 * בלי שום חלון: יש שיעורי בית שמחכים להגשה? התוצאה נכתבת ל-‎~/.dsviz/homework-badge.json‎ (HomeworkBadge) — לפי הקובץ הזה Visual Studio,
 * IntelliJ ו-VS Code מציגים את העיגול על הכפתור "מאגר שאלות".
 *   java -cp dsviz-bank-vs.jar;dsviz.jar il.lamerhav.dsviz.HomeworkCheck cs|ij|vscode|vscode-cs [watch]
 * watch — נשאר לרוץ ליד התוכנה (HomeworkTimer: מתי הוא שואל את השרת), ונסגר כשהיא נסגרת (הקלט שלו נגמר). אין למי לחכות (לא תלמיד
 * של מורה ולא מחשב מעבדה) — יוצא מיד, והתוכנה מנסה שוב אחרי כמה דקות. בלי watch — בדיקה אחת.
 * מחלקה נפרדת (ולא מצב של BankVs): תוספת חדשה עם מאגר ישן — הבדיקה פשוט לא רצה, ולא נפתח חלון.
 */
public final class HomeworkCheck {
    private HomeworkCheck() {}

    public static void main(String[] a) {
        System.setProperty("java.awt.headless", "true");
        int code = 0;
        try {
            String key = a.length > 0 && a[0].matches("cs|ij|vscode|vscode-cs") ? a[0] : "cs";
            if (System.getProperty("dsviz.bankProgress") == null)
                System.setProperty("dsviz.bankProgress", Paths.get(System.getProperty("user.home"), ".dsviz", "bank-progress-" + key + ".json").toString());
            boolean watch = a.length > 1 && a[1].equals("watch");
            if (!watch) BankSubmit.syncBadge();
            HomeworkBadge.publish();
            if (watch && Submit.available()) {
                HomeworkBadge.follow();
                while (System.in.read() >= 0) { /* עד שהתוכנה נסגרת */ }
            }
        } catch (Throwable e) {
            System.err.println("homework check: " + e);
            code = 1;
        }
        System.exit(code);
    }
}
