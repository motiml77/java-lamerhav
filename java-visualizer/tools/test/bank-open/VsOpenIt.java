package il.lamerhav.dsviz;

import java.awt.Window;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;

import javax.swing.JDialog;
import javax.swing.SwingUtilities;

/**
 * צד החלונות של vs-open.ps1: פותח את "מאגר תרגילים" על השאלה, "צור תרגיל" / "פתח את התרגיל" — אותן פעולות כמו הכפתורים — ומחכה
 * ש-Visual Studio יסיים לפתוח. כותב <פלט>: שורה עם תיקיית התרגיל, ושורה עם מה שנפתח.
 *   VsOpenIt <DataStructures-CS> <create|open> <שאלה> <קובץ פלט>
 */
public final class VsOpenIt {
    public static void main(String[] a) throws Exception {
        BankVs.init(Paths.get(a[0]));
        BankStore.Question q0 = null;
        for (BankStore.Question x : BankVs.store.questions) if (x.id.equals(a[2])) q0 = x;
        final BankStore.Question q = q0;
        Thread closer = new Thread(() -> {   // ההודעה "השלמנו קבצים": כמו לחיצה על "אישור", אחרי רגע
            for (;;) {
                BankVs.sleep(500);
                for (Window w : Window.getWindows())
                    if (w instanceof JDialog && ((JDialog) w).isModal() && w.isShowing()) {
                        System.out.println("DIALOG " + BankVsIt.texts(w).replace('\n', ' '));
                        BankVs.sleep(1500);
                        SwingUtilities.invokeLater(w::dispose);
                    }
            }
        });
        closer.setDaemon(true);
        closer.start();
        SwingUtilities.invokeAndWait(() -> BankVsWindow.open(null, q.id));
        BankVs.sleep(1500);
        long t0 = System.currentTimeMillis();
        SwingUtilities.invokeLater(() -> {
            if (a[1].equals("create")) BankVsWindow.current.create(q);
            else BankVsWindow.current.openExisting(q);
        });
        while (System.currentTimeMillis() - t0 < 540000 && !BankVs.opened.toString().contains("DTE ")) BankVs.sleep(500);
        java.util.List<File> p = BankVs.projects(q);
        Files.write(Paths.get(a[3]), ((p.isEmpty() ? "" : p.get(p.size() - 1).getAbsolutePath()) + "\n" + BankVs.opened + "\n" + (System.currentTimeMillis() - t0) / 1000 + " s\n")
                .getBytes(StandardCharsets.UTF_8));
        BankVs.sleep(3000);
        System.exit(0);
    }
}
