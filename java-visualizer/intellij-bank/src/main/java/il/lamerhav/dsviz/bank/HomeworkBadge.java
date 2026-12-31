package il.lamerhav.dsviz.bank;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.intellij.ide.ActivityTracker;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.startup.StartupActivity;
import com.intellij.util.concurrency.AppExecutorUtil;

import il.lamerhav.dsviz.intellij.Dsviz;
import il.lamerhav.dsviz.intellij.JdkFinder;

/**
 * העיגול הקטן על הכפתור "מאגר תרגילים": המורה שלח שאלות שעוד לא הוגשו. כל עוד IntelliJ פתוח רץ לידו, בלי חלון, il.lamerhav.dsviz.HomeworkCheck
 * watch — הוא מקבל מהשרת את מה שהמורה שלח (HomeworkTimer), והתוצאה נקראת מ-‎~/.dsviz/homework-badge.json‎. גם חלון המאגר מעדכן את הקובץ, ולכן העיגול נעלם מיד אחרי
 * "שלח תשובה". until בקובץ — רק במחשב מעבדה: אחרי הרגע הזה אין עיגול.
 */
public final class HomeworkBadge implements StartupActivity.DumbAware {
    static final String MAIN = "il.lamerhav.dsviz.HomeworkCheck";
    /** התהליך יצא (אין תלמיד או מחשב מעבדה מחובר) — מנסים שוב אחרי זה */
    private static final long EVERY_MS = 5 * 60 * 1000L;
    private static final AtomicBoolean STARTED = new AtomicBoolean();
    private static Process process;
    private static volatile double until;
    private static volatile long checkedAt, fileAt = -1;
    private static volatile int count;
    private static volatile String text = "";

    static int count() {
        return until > 0 && System.currentTimeMillis() > until ? 0 : count;
    }

    /** "שיעורי בית מהמורה דנה כהן: 2 שאלות להגשה" */
    static String text() {
        return text;
    }

    static File file() {
        return new File(System.getProperty("user.home"), ".dsviz/homework-badge.json");
    }

    @Override
    public void runActivity(Project project) {
        if (ApplicationManager.getApplication().isUnitTestMode() || !STARTED.compareAndSet(false, true)) return;
        AppExecutorUtil.getAppScheduledExecutorService().scheduleWithFixedDelay(HomeworkBadge::tick, 5, 3, TimeUnit.SECONDS);
    }

    private static void tick() {
        try {
            read();
            boolean on = Dsviz.on(), alive = process != null && process.isAlive();
            if (alive && !on) process.destroy();
            if (on && !alive && System.currentTimeMillis() - checkedAt >= EVERY_MS) watch();
            if (until > 0 && System.currentTimeMillis() > until) { until = 0; count = 0; text = ""; ActivityTracker.getInstance().inc(); }
        } catch (Throwable ignored) {
            // בפעם הבאה
        }
    }

    /** הקובץ השתנה — קוראים, והכפתורים בסרגל מתעדכנים */
    static void read() throws Exception {
        File f = file();
        long at = f.isFile() ? f.lastModified() : 0;
        if (at == fileAt) return;
        fileAt = at;
        String s = at == 0 ? "" : new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8);
        parse(s);
        ActivityTracker.getInstance().inc();
    }

    static void parse(String json) {
        Matcher n = Pattern.compile("\"count\"\\s*:\\s*(\\d+)").matcher(json), t = Pattern.compile("\"text\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"").matcher(json);
        text = t.find() ? t.group(1).replaceAll("\\\\(.)", "$1") : "";
        count = n.find() ? Integer.parseInt(n.group(1)) : 0;
        Matcher u = Pattern.compile("\"until\"\\s*:\\s*([0-9.eE+]+)").matcher(json);
        until = u.find() ? Double.parseDouble(u.group(1)) : 0;
    }

    /** בלי חלון. הקלט שלו נשאר מחובר ל-IntelliJ: כש-IntelliJ נסגר (גם אם נפל) הוא יוצא לבד */
    private static void watch() throws Exception {
        checkedAt = System.currentTimeMillis();
        File lib = BankLauncher.libJar(), bank = BankLauncher.bankJar();
        JdkFinder.Found jdk = JdkFinder.find(null, 0);
        if (lib == null || bank == null || jdk == null) return;
        process = new ProcessBuilder(jdk.java(), "-Xmx64m", "-XX:+UseSerialGC", "-XX:TieredStopAtLevel=1", "-Dfile.encoding=UTF-8", "-cp",
                lib.getPath() + File.pathSeparator + bank.getPath(), MAIN, "ij", "watch")
                .redirectErrorStream(true).redirectOutput(new File(System.getProperty("java.io.tmpdir"), "dsviz-homework-ij.log")).start();
    }
}
