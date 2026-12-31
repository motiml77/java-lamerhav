package il.lamerhav.dsviz;

import java.net.URL;
import java.util.Map;

import org.eclipse.core.runtime.FileLocator;
import org.eclipse.core.runtime.Path;
import org.eclipse.jface.resource.ImageDescriptor;
import org.eclipse.swt.widgets.Display;
import org.eclipse.ui.PlatformUI;
import org.eclipse.ui.commands.ICommandService;
import org.eclipse.ui.menus.UIElement;
import org.osgi.framework.Bundle;
import org.osgi.framework.FrameworkUtil;

/**
 * העיגול הקטן על הכפתור "מאגר תרגילים" בסרגל של Eclipse (HomeworkBadge): המורה שלח שאלות שעוד לא הוגשו. בדיקה קלה מול השרת כמה
 * שניות אחרי שנפתח Eclipse, אחרי כניסה, ואחר כך כל חמש דקות — רק כש-Eclipse הוא החלון הפעיל.
 */
final class BankBadge {
    private BankBadge() {}

    static final String COMMAND = "il.lamerhav.dsviz.bank";
    private static final int TICK_MS = 30000;
    private static final long EVERY_MS = 5 * 60 * 1000L;
    static final String PLAIN_TIP = "מאגר תרגילים: בוחרים נושא ושאלה (קל / בינוני / קשה) — ונוצר תרגיל מוכן, עם הצעה לפתרון לכל סעיף";
    private static boolean started;
    private static volatile boolean checking;
    private static volatile long checkedAt;
    /** מה שמוצג עכשיו ("" — בלי עיגול) */
    private static volatile String shown = "";

    /** פעם אחת, מ-TeacherSource (נטען כשנפתח Eclipse) */
    static void start() {
        if (started || !PlatformUI.isWorkbenchRunning()) return;
        started = true;
        Display d = PlatformUI.getWorkbench().getDisplay();
        BankProgress.get().listen(BankBadge::refresh);
        AccessGate.onChange(() -> { refresh(); check(); });
        d.asyncExec(() -> { refresh(); d.timerExec(4000, () -> { check(); tick(d); }); });
    }

    private static void tick(Display d) {
        if (d.isDisposed()) return;
        d.timerExec(TICK_MS, () -> {
            if (d.getActiveShell() != null && System.currentTimeMillis() - checkedAt >= EVERY_MS) check();
            tick(d);
        });
    }

    /** מול השרת, ברקע */
    static void check() {
        if (checking || !Power.on()) return;
        checking = true;
        checkedAt = System.currentTimeMillis();
        Thread t = new Thread(() -> {
            try {
                BankSubmit.syncBadge();
            } catch (Throwable ignored) {
                // בפעם הבאה
            } finally {
                checking = false;
            }
            refresh();
        }, "dsviz-homework-badge");
        t.setDaemon(true);
        t.start();
    }

    /** מחשב מחדש ממה ששמור, ומחליף את הסמל אם השתנה */
    static void refresh() {
        String now;
        try {
            now = HomeworkBadge.text(BankHomework.current());
        } catch (Throwable e) {
            now = "";
        }
        if (now.equals(shown) || !PlatformUI.isWorkbenchRunning()) return;
        shown = now;
        Display d = PlatformUI.getWorkbench().getDisplay();
        if (d == null || d.isDisposed()) return;
        d.asyncExec(() -> {
            ICommandService s = PlatformUI.getWorkbench().getService(ICommandService.class);
            if (s != null) s.refreshElements(COMMAND, null);
        });
    }

    /** BankHandler.updateElement: הסמל וההסבר של הכפתור (גם בתפריט) */
    static void update(UIElement e) {
        boolean on = !shown.isEmpty();
        ImageDescriptor icon = icon(on ? "icons/bank-new.png" : "icons/bank.png");
        if (icon != null) e.setIcon(icon);
        e.setTooltip(on ? shown + " — לחיצה פותחת את המאגר" : PLAIN_TIP);
    }

    private static ImageDescriptor icon(String path) {
        Bundle b = FrameworkUtil.getBundle(BankBadge.class);
        URL u = b == null ? null : FileLocator.find(b, new Path(path), null);
        return u == null ? null : ImageDescriptor.createFromURL(u);
    }
}
