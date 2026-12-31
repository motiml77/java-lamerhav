package il.lamerhav.dsviz;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.BooleanSupplier;

/**
 * המורה שלח שאלות — מתי התוכנה יודעת (check — הבדיקה מול השרת):
 *   תלמיד שמחובר עם מייל — כשהתוכנה נפתחת, ופעם בחצי שעה. באמצע — הכפתור "רענון" שבתוך המאגר.
 *   מחשב מעבדה — מיד, כי השיעור קצר: חיבור אחד שנשאר פתוח לשרת (POST ‎/v1/access/live‎), והשרת כותב בו שורה כשמשהו השתנה. אין חיבור
 *   כזה (שרת ישן, סינון אינטרנט שמחזיק את התשובה עד סופה, המכסה היומית נגמרה) — בדיקה כל חמש דקות.
 */
public final class HomeworkLive {
    private HomeworkLive() {}

    private static final int BEAT_TIMEOUT_MS = 60000;   // השרת כותב שורה כל 25 שניות
    private static final long POLL_MS = Long.getLong("dsviz.livePollMs", 5 * 60 * 1000L), STUDENT_MS = Long.getLong("dsviz.studentPollMs", 30 * 60 * 1000L), IDLE_MS = 5000, STABLE_MS = 90000;
    private static boolean started;
    /** לבדיקות: החיבור פתוח עכשיו */
    static volatile boolean connected;

    /** פעם אחת בתהליך; check — חוסם (לא בחוט של המסך); on — DSViz פועל */
    public static synchronized void start(final Runnable check, final BooleanSupplier on) {
        if (started) return;
        started = true;
        Thread t = new Thread(() -> loop(check, on), "dsviz-homework-live");
        t.setDaemon(true);
        t.start();
    }

    private static void loop(Runnable check, BooleanSupplier on) {
        while (true) {
            try {
                String who = on.getAsBoolean() ? who() : "";
                if (who.isEmpty()) { Thread.sleep(IDLE_MS); continue; }
                long from = System.currentTimeMillis();
                if (!who.startsWith("station|")) {
                    run(check);
                    while (System.currentTimeMillis() - from < STUDENT_MS && who.equals(who())) Thread.sleep(Math.min(IDLE_MS, STUDENT_MS));
                    continue;
                }
                boolean live = listen(who, check, on);
                if (!live) run(check);
                // כיתה שלמה מתנתקת ביחד (עדכון של השרת) — לא חוזרים כולם באותה שנייה
                boolean stable = live && (System.currentTimeMillis() - from > STABLE_MS || !who.equals(who()));
                Thread.sleep(stable ? ThreadLocalRandom.current().nextLong(500, 4000) : (long) (POLL_MS * ThreadLocalRandom.current().nextDouble(0.8, 1.2)));
            } catch (InterruptedException e) {
                return;
            } catch (Throwable e) {
                try { Thread.sleep(POLL_MS); } catch (InterruptedException x) { return; }
            }
        }
    }

    /** מי מחובר, כדי להתחבר שוב כשזה משתנה. "" — אין למי לחכות */
    private static String who() {
        String mode = Submit.mode();
        return mode.isEmpty() ? "" : mode + "|" + Submit.teacher() + "|" + Account.headersOf("station".equals(mode)).hashCode();
    }

    private static void run(Runnable check) {
        try {
            check.run();
        } catch (Throwable ignored) {
            // בפעם הבאה
        }
    }

    /** @return true — החיבור נפתח (וכבר נסגר) */
    private static boolean listen(String who, Runnable check, BooleanSupplier on) {
        HttpURLConnection c = null;
        boolean ready = false;
        try {
            c = Account.openLive(BEAT_TIMEOUT_MS);
            if (c.getResponseCode() != 200 || !String.valueOf(c.getContentType()).startsWith("text/event-stream")) return false;
            BufferedReader in = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
            for (String line; (line = in.readLine()) != null;) {
                if (line.startsWith("data:")) {   // "ready" — גם כאן בודקים: אולי נשלח משהו לפני שהתחברנו
                    ready = connected = true;
                    run(check);
                } else if (line.startsWith(":") && (!on.getAsBoolean() || !who.equals(who()))) {
                    return ready;
                }
            }
        } catch (IOException | RuntimeException e) {
            // נותק
        } finally {
            connected = false;
            if (c != null) c.disconnect();
        }
        return ready;
    }
}
