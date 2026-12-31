package il.lamerhav.dsviz;

import java.nio.file.Paths;

/**
 * בדיקה שקטה, בלי שום חלון: יש שיעורי בית שמחכים להגשה? Visual Studio, IntelliJ ו-VS Code מפעילים אותה כל כמה דקות, והתוצאה
 * נכתבת ל-‎~/.dsviz/homework-badge.json‎ (HomeworkBadge) — לפי הקובץ הזה הם מציגים את העיגול על הכפתור "מאגר שאלות".
 *   java -cp dsviz-bank-vs.jar;dsviz.jar il.lamerhav.dsviz.HomeworkCheck cs|ij|vscode|vscode-cs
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
            BankSubmit.syncBadge();
            HomeworkBadge.publish();
        } catch (Throwable e) {
            System.err.println("homework check: " + e);
            code = 1;
        }
        System.exit(code);
    }
}
