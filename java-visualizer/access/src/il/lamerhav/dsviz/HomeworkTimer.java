package il.lamerhav.dsviz;

import java.util.function.BooleanSupplier;

/**
 * מתי התוכנה שואלת את השרת אם המורה שלח שאלות (check): כשהיא נפתחת (או כשמישהו מתחבר), ופעם בחצי שעה — תלמיד עם מייל ומחשב מעבדה
 * אותו דבר. באמצע — פתיחת המאגר, והכפתור "רענון" שבתוכו (BankSubmit.refreshNow). אין בדיקות צפופות יותר, ואין חיבור שנשאר פתוח.
 */
public final class HomeworkTimer {
    private HomeworkTimer() {}

    /** מי מחובר — נקרא מהמחשב בלבד, כל כמה שניות */
    private static final long LOCAL_MS = 5000;
    private static final long EVERY_MS = Long.getLong("dsviz.homeworkEveryMs", 30 * 60 * 1000L);
    private static boolean started;

    /** פעם אחת בתהליך; check — חוסם (לא בחוט של המסך); on — DSViz פועל */
    public static synchronized void start(final Runnable check, final BooleanSupplier on) {
        if (started) return;
        started = true;
        Thread t = new Thread(() -> loop(check, on), "dsviz-homework-timer");
        t.setDaemon(true);
        t.start();
    }

    private static void loop(Runnable check, BooleanSupplier on) {
        String last = "";
        long at = 0;
        while (true) {
            try {
                String who = on.getAsBoolean() ? who() : "";
                long now = System.currentTimeMillis();
                if (!who.isEmpty() && (!who.equals(last) || now - at >= EVERY_MS || now < at)) {
                    last = who;
                    at = now;
                    check.run();
                }
            } catch (Throwable ignored) {
                // בפעם הבאה
            }
            try {
                Thread.sleep(Math.min(LOCAL_MS, EVERY_MS));
            } catch (InterruptedException e) {
                return;
            }
        }
    }

    /** תלמיד / מחשב מעבדה והמורה שלו; "" — אין למי לשאול */
    private static String who() {
        String mode = Submit.mode();
        return mode.isEmpty() ? "" : mode + "|" + Submit.teacher() + "|" + Account.headersOf("station".equals(mode)).hashCode();
    }
}
