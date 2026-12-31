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
 * העיגול הקטן על הכפתור "מאגר תרגילים": המורה שלח שאלות שעוד לא הוגשו. כשפרויקט נפתח ואחר כך כל חמש דקות (רק כש-IntelliJ הוא החלון
 * הפעיל) רצה בדיקה שקטה — il.lamerhav.dsviz.HomeworkCheck בתהליך נפרד — והתוצאה נקראת מ-‎~/.dsviz/homework-badge.json‎. גם חלון
 * המאגר מעדכן את הקובץ, ולכן העיגול נעלם מיד אחרי "שלח תשובה".
 */
public final class HomeworkBadge implements StartupActivity.DumbAware {
    static final String MAIN = "il.lamerhav.dsviz.HomeworkCheck";
    private static final long EVERY_MS = 5 * 60 * 1000L;
    private static final AtomicBoolean STARTED = new AtomicBoolean(), RUNNING = new AtomicBoolean();
    private static volatile long checkedAt, fileAt = -1;
    private static volatile int count;
    private static volatile String text = "";

    static int count() {
        return count;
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
            if (Dsviz.on() && System.currentTimeMillis() - checkedAt >= EVERY_MS && ApplicationManager.getApplication().isActive()) check();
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
    }

    /** הבדיקה מול השרת — תהליך קצר, בלי חלון */
    private static void check() throws Exception {
        File lib = BankLauncher.libJar(), bank = BankLauncher.bankJar();
        JdkFinder.Found jdk = JdkFinder.find(null, 0);
        checkedAt = System.currentTimeMillis();
        if (lib == null || bank == null || jdk == null || !RUNNING.compareAndSet(false, true)) return;
        try {
            Process p = new ProcessBuilder(jdk.java(), "-Xmx96m", "-XX:TieredStopAtLevel=1", "-Dfile.encoding=UTF-8", "-cp",
                    lib.getPath() + File.pathSeparator + bank.getPath(), MAIN, "ij")
                    .redirectErrorStream(true).redirectOutput(new File(System.getProperty("java.io.tmpdir"), "dsviz-homework-ij.log")).start();
            p.getOutputStream().close();
            if (!p.waitFor(60, TimeUnit.SECONDS)) p.destroyForcibly();
        } finally {
            RUNNING.set(false);
        }
        read();
    }
}
