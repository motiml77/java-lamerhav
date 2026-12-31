package il.lamerhav.dsviz;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * שאלות שהמורה שלח למחשבי המעבדה: בכל שיעור יושבים שם תלמידים אחרים, ולכן הן לא נשארות. מהרגע שהופיעו במחשב יש OPEN_MS לפתוח את
 * המאגר; לא פתחו — הנקודה והשאלות נעלמות מהמחשב. פתחו — הן נשארות עד שמגישים, ולכל היותר WORK_MS (שיעור כפול).
 * המורה שלח שוב (שמר את אותן שאלות) — "at" חדש, והכול מתחיל מהתחלה. תלמיד שמחובר בעצמו (מייל) — לא עובר כאן.
 *
 * נשמר פעם אחת לכל המחשב, לכל התוכנות ולכל המשתמשים של Windows: lab-homework.json — {"<מזהה>@<at>": {"seen": ms, "opened": ms}}
 */
public final class LabHomework {
    private LabHomework() {}

    static final long OPEN_MS = Long.getLong("dsviz.labOpenMs", 5 * 60 * 1000L), WORK_MS = Long.getLong("dsviz.labWorkMs", 90 * 60 * 1000L);
    /** שאלות שהגיעו עד דקה אחרי שפתחו את המאגר (הבדיקה מול השרת עוד רצה) — נחשבות "פתחו" */
    private static final long JUST_OPENED_MS = 60 * 1000L;
    private static final long KEEP_MS = 30L * 24 * 60 * 60 * 1000;
    private static final Object LOCK = new Object();
    private static volatile long openedAt;

    private static File[] files() {
        String p = System.getProperty("dsviz.labFile");
        if (p != null && !p.isEmpty()) return new File[] { new File(p) };
        return new File[] { new File(Account.secureMachineDir(), "lab-homework.json"), new File(Account.secureUserDir(), "lab-homework.json") };
    }

    /** מתי השאלות נעלמות מהמחשב (מילישניות). 0 — כבר נעלמו. בפעם הראשונה שהשאלות מגיעות — מתחיל לספור */
    public static long until(String id, String at) {
        long now = System.currentTimeMillis();
        synchronized (LOCK) {
            Map<String, Object> all = read();
            String key = id + "@" + at;
            Map<String, Object> m = all.get(key) instanceof Map ? Json.obj(all.get(key)) : null;
            boolean save = false;
            if (m == null) {
                m = new LinkedHashMap<String, Object>();
                m.put("seen", (double) now);
                all.put(key, m);
                save = true;
            }
            long seen = num(m, "seen"), opened = num(m, "opened");
            if (opened == 0 && openedAt > 0 && now - openedAt < JUST_OPENED_MS && fresh(now, seen, OPEN_MS)) {
                opened = now;
                m.put("opened", (double) now);
                save = true;
            }
            if (save) write(all, now);
            long end = opened > 0 ? opened + WORK_MS : seen + OPEN_MS, start = opened > 0 ? opened : seen;
            return now < start || now >= end ? 0 : end;   // now < start — השעון של המחשב הוחזר אחורה
        }
    }

    /** פתחו את המאגר (או לחצו על השאלות שהמורה שלח): מה שמוצג עכשיו נשאר עד שמגישים */
    public static void opened() {
        long now = System.currentTimeMillis();
        openedAt = now;
        synchronized (LOCK) {
            Map<String, Object> all = read();
            boolean save = false;
            for (Object o : all.values()) {
                Map<String, Object> m = Json.obj(o);
                if (num(m, "opened") > 0 || !fresh(now, num(m, "seen"), OPEN_MS)) continue;
                m.put("opened", (double) now);
                save = true;
            }
            if (save) write(all, now);
        }
    }

    private static boolean fresh(long now, long since, long ms) {
        return now >= since && now - since < ms;
    }

    private static long num(Map<String, Object> m, String key) {
        return m.get(key) instanceof Number ? ((Number) m.get(key)).longValue() : 0;
    }

    /** מכל המקומות ביחד: כשאין הרשאה לכתוב בתיקייה של כל המחשב — הקובץ של המשתמש */
    private static Map<String, Object> read() {
        Map<String, Object> all = new LinkedHashMap<String, Object>();
        for (File f : files()) {
            try {
                if (!f.isFile()) continue;
                for (Map.Entry<String, Object> e : Json.obj(Json.parse(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8))).entrySet()) {
                    if (!(e.getValue() instanceof Map)) continue;
                    Map<String, Object> now = Json.obj(e.getValue()), was = all.get(e.getKey()) instanceof Map ? Json.obj(all.get(e.getKey())) : null;
                    if (was == null || num(now, "seen") < num(was, "seen") || num(now, "opened") > num(was, "opened")) all.put(e.getKey(), now);
                }
            } catch (Exception e) {
                // קובץ פגום — כאילו אין
            }
        }
        return all;
    }

    private static void write(Map<String, Object> all, long now) {
        for (java.util.Iterator<Object> i = all.values().iterator(); i.hasNext();) if (now - num(Json.obj(i.next()), "seen") > KEEP_MS) i.remove();
        for (File f : files()) {
            File tmp = new File(f.getPath() + "." + System.nanoTime() + ".tmp");
            try {
                if (f.getParentFile() != null) f.getParentFile().mkdirs();
                Files.write(tmp.toPath(), Json.write(all).getBytes(StandardCharsets.UTF_8));
                Files.move(tmp.toPath(), f.toPath(), StandardCopyOption.REPLACE_EXISTING);
                f.setReadable(true, false);
                f.setWritable(true, false);
                return;
            } catch (Exception e) {
                tmp.delete();   // אין הרשאה — המקום הבא
            }
        }
    }
}
