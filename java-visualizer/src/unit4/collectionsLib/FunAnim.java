package unit4.collectionsLib;

import java.awt.AlphaComposite;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Component;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.GraphicsEnvironment;
import java.awt.Point;
import java.awt.RenderingHints;
import java.awt.event.ActionEvent;
import java.awt.event.ActionListener;
import java.awt.geom.AffineTransform;
import java.awt.geom.RoundRectangle2D;
import java.util.regex.Pattern;

import javax.swing.JComponent;
import javax.swing.JFrame;
import javax.swing.JLayeredPane;
import javax.swing.SwingUtilities;
import javax.swing.Timer;

/**
 * הנפשות קטנות ומשעשעות — "הפתעות" שמופיעות לרגע בכרטיס קטן בפינה של התצוגה הוויזואלית ונעלמות לבד, בלי לעצור את ההרצה,
 * בלי להסתיר את המבנים ובלי לתפוס עכבר. כל אחת פעם אחת בלבד בכל הרצה (גם אם התנאי שלה מתקיים שוב, וגם אם חוזרים אחורה וקדימה):
 *   "6-7"          — המספר 67 בשורה שרצה עכשיו (לא בהערה), או שהוקלד מהמקלדת: שתי ידיים עולות ויורדות לסירוגין
 *   Car / Dog / Cat — נוצר אובייקט של המחלקה (new Car(...)), או שרצה פעולה שלה: מכונית נוסעת / כלב / חתול
 * שתיים שמגיעות יחד — אחת אחרי השנייה.
 *
 * כיבוי: -Ddsviz.fun=false או DSVIZ_FUN=0 (בבדיקות שמצלמות את החלון). להוסיף הנפשה: ערך ב-Kind, תנאי ב-onStep, וציור ב-scene.
 */
final class FunAnim extends JComponent {
    private static final long serialVersionUID = 1L;

    static final boolean ENABLED = enabled();
    /** כמה זמן ההנפשה על המסך (אלפיות שנייה) */
    static final int MILLIS = 2000;
    /** גודל הכרטיס והמרחק שלו מהפינה */
    static final int W = 148, H = 100, PAD = 14, MARGIN = 12;

    enum Kind { SIX_SEVEN, CAR, DOG, CAT }

    /** 67 כמספר שלם בפני עצמו: לא 167, לא 670, לא 6.7 / 67.5 ולא חלק משם (x67) */
    private static final Pattern SIX_SEVEN = Pattern.compile("(?<![\\w.])67(?![\\w.])");

    private static final Pattern NEW = Pattern.compile("\\bnew\\s+(?:\\w+\\s*\\.\\s*)*(Car|Dog|Cat)\\b", Pattern.CASE_INSENSITIVE);

    /** מה שכבר הוצג בהרצה הזו */
    private static final java.util.EnumSet<Kind> PLAYED = java.util.EnumSet.noneOf(Kind.class);
    /** מחכות לסוף ההנפשה שמוצגת עכשיו */
    private static final java.util.ArrayDeque<FunAnim> WAITING = new java.util.ArrayDeque<FunAnim>();
    /** לבדיקות: ההנפשה שרצה עכשיו (או null) */
    static FunAnim current;

    private static boolean enabled() {
        String p = System.getProperty("dsviz.fun");
        if (p != null) return !p.trim().equalsIgnoreCase("false") && !p.trim().equals("0");
        String e = System.getenv("DSVIZ_FUN");
        return e == null || !(e.trim().equals("0") || e.trim().equalsIgnoreCase("false"));
    }

    /** הטקסט כולל את המספר 67 (כמספר בפני עצמו) */
    static boolean has67(String text) {
        return text != null && SIX_SEVEN.matcher(text).find();
    }

    /** השורה בלי הערה שבסופה (// ...) — 67 בתוך הערה לא נחשב. מחרוזת עם "//" בתוכה נשארת שלמה */
    static String code(String line) {
        if (line == null) return "";
        boolean str = false;
        for (int i = 0; i + 1 < line.length(); i++) {
            char c = line.charAt(i);
            if (c == '"' && (i == 0 || line.charAt(i - 1) != '\\')) str = !str;
            if (!str && c == '/' && line.charAt(i + 1) == '/') return line.substring(0, i);
        }
        return line;
    }

    /** השורה בלי מה שבתוך מרכאות (הדפסה של "new Car" היא לא מכונית) */
    private static String noStrings(String line) {
        return line.replaceAll("\"(?:\\\\.|[^\"\\\\])*\"", "\"\"");
    }

    private static Kind byClass(String name) {
        if (name == null) return null;
        String n = name.substring(Math.max(name.lastIndexOf('.'), name.lastIndexOf('$')) + 1);
        return n.equalsIgnoreCase("Car") ? Kind.CAR : n.equalsIgnoreCase("Dog") ? Kind.DOG : n.equalsIgnoreCase("Cat") ? Kind.CAT : null;
    }

    /** אילו הנפשות מתאימות לצעד (בלי קשר למה שכבר הוצג). line — השורה שרצה, className — המחלקה שהשורה בה, typed — מה שהוקלד */
    static java.util.EnumSet<Kind> match(String line, String className, String typed) {
        java.util.EnumSet<Kind> r = java.util.EnumSet.noneOf(Kind.class);
        String c = code(line);
        if (has67(c) || typed != null && has67(typed.trim())) r.add(Kind.SIX_SEVEN);
        java.util.regex.Matcher m = NEW.matcher(noStrings(c));
        while (m.find()) r.add(byClass(m.group(1)));
        // פעולה של המחלקה שרצה — אבל לא main שנמצא בתוכה (שם התוכנית רק מתחילה)
        Kind k = line == null ? null : byClass(className);
        if (k != null) r.add(k);
        return r;
    }

    /**
     * נקרא כשצעד מוצג. line — השורה המסומנת בקוד (רק כשהתקדמו אליה; אחרת null); className — המחלקה שהשורה בה (null — לא לבדוק);
     * typed — מה שהוקלד מהמקלדת בצעד הזה (או null). over — הרכיב שבפינה שלו ההנפשה מופיעה (התצוגה הוויזואלית)
     */
    static void onStep(JFrame frame, Component over, String line, String className, String typed) {
        if (!ENABLED || frame == null || over == null || PLAYED.size() == Kind.values().length || GraphicsEnvironment.isHeadless()) return;
        if (!over.isShowing() || over.getWidth() < 2 * W || over.getHeight() < 2 * H) return;
        for (Kind k : match(line, className, typed)) {
            if (!PLAYED.add(k)) continue;
            FunAnim a = new FunAnim(k, frame, over);
            if (current == null) a.start();
            else WAITING.add(a);
        }
    }

    /** לבדיקות: כאילו ההרצה התחילה מחדש */
    static void reset() {
        PLAYED.clear();
        WAITING.clear();
        if (current != null) current.finish();
    }

    final Kind kind;
    private final JFrame frame;
    private final Component over;
    private long t0;
    private final Timer timer;
    /** לבדיקות: מיקום קבוע בזמן (0..1), במקום השעון; שלילי — לפי השעון */
    double fixed = -1;

    private FunAnim(Kind kind, JFrame frame, Component over) {
        this.kind = kind;
        this.frame = frame;
        this.over = over;
        setOpaque(false);
        timer = new Timer(28, new ActionListener() {
            public void actionPerformed(ActionEvent e) {
                if (fixed < 0 && System.currentTimeMillis() - t0 >= MILLIS) finish();
                else {
                    place(FunAnim.this.frame.getLayeredPane());   // החלון / הפסים השתנו — נשארים בפינה
                    repaint();
                }
            }
        });
    }

    /** הפינה התחתונה הימנית של התצוגה: המבנים מתחילים למעלה, ושם כמעט תמיד ריק */
    private void place(JLayeredPane lp) {
        if (!over.isShowing()) return;
        Point at = SwingUtilities.convertPoint(over, over.getWidth(), over.getHeight(), lp);
        int w = W + 2 * PAD, h = H + 2 * PAD, x = at.x - MARGIN - W - PAD, y = at.y - MARGIN - H - PAD;
        if (getX() != x || getY() != y || getWidth() != w || getHeight() != h) setBounds(x, y, w, h);
    }

    private void start() {
        t0 = System.currentTimeMillis();
        JLayeredPane lp = frame.getLayeredPane();
        place(lp);
        lp.add(this, JLayeredPane.POPUP_LAYER);
        current = this;
        timer.start();
        repaint();
    }

    void finish() {
        timer.stop();
        if (current == this) current = null;
        java.awt.Container p = getParent();
        if (p != null) {
            p.remove(this);
            p.repaint(getX(), getY(), getWidth(), getHeight());
        }
        FunAnim next = WAITING.poll();
        if (next != null) next.start();
    }

    /** לא תופס עכבר — הלחיצות עוברות לחלון שמתחת */
    @Override
    public boolean contains(int x, int y) {
        return false;
    }

    @Override
    protected void paintComponent(Graphics g0) {
        if (!over.isShowing()) return;
        double t = fixed >= 0 ? fixed : Math.min(1, (System.currentTimeMillis() - t0) / (double) MILLIS);
        Graphics2D g = (Graphics2D) g0.create();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
        card(g, kind, getWidth() / 2.0, getHeight() / 2.0, t);
        g.dispose();
    }

    private static final Color CARD = Color.WHITE, CARD_LINE = new Color(0xD9E2F3),
            SKIN = new Color(0xFFCF5C), SKIN_LINE = new Color(0xD9982B), CUFF = new Color(0x2F6FED), CUFF_LINE = new Color(0x1E4FB8),
            SIX = new Color(0x2F6FED), SEVEN = new Color(0xF2811D), SWOOSH = new Color(0xB9C6DE), DARK = new Color(0x2B3550);

    /** הכרטיס הקטן: נכנס בקפיצה קלה, הציור לפי הסוג, ונעלם. (cx, cy) — המרכז; t בין 0 ל-1 */
    static void card(Graphics2D g, Kind kind, double cx, double cy, double t) {
        float alpha = (float) Math.max(0, Math.min(1, Math.min(t / 0.10, (1 - t) / 0.14)));
        double k = Math.min(1, t / 0.18), back = 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2), pop = 0.86 + 0.14 * back;
        AffineTransform keep = g.getTransform();
        // לשכבה נפרדת (בחדות של המסך), ואותה בשקיפות אחת — הצל והכרטיס נעלמים יחד
        double dpi = Math.max(1, Math.max(keep.getScaleX(), keep.getScaleY()));
        int lw = W + 2 * PAD, lh = H + 2 * PAD;
        java.awt.image.BufferedImage layer = new java.awt.image.BufferedImage((int) Math.ceil(lw * dpi), (int) Math.ceil(lh * dpi), java.awt.image.BufferedImage.TYPE_INT_ARGB);
        Graphics2D c = layer.createGraphics();
        c.setRenderingHints(g.getRenderingHints());
        c.scale(dpi, dpi);
        c.translate(lw / 2.0, lh / 2.0);
        for (int i = 4; i >= 1; i--) {   // צל רך
            c.setColor(new Color(23, 33, 58, 10));
            c.fill(new RoundRectangle2D.Double(-W / 2.0 - i, -H / 2.0 - i + 3, W + i * 2, H + i * 2, 20 + i * 2, 20 + i * 2));
        }
        RoundRectangle2D box = new RoundRectangle2D.Double(-W / 2.0, -H / 2.0, W, H, 18, 18);
        c.setColor(CARD);
        c.fill(box);
        c.setColor(CARD_LINE);
        c.setStroke(new BasicStroke(1.2f));
        c.draw(box);
        c.clip(box);
        scene(c, kind, t);
        c.dispose();
        g.setComposite(AlphaComposite.getInstance(AlphaComposite.SRC_OVER, alpha));
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.translate(cx, cy);
        g.scale(pop, pop);
        AffineTransform fit = AffineTransform.getTranslateInstance(-lw / 2.0, -lh / 2.0);
        fit.scale(1 / dpi, 1 / dpi);
        g.drawImage(layer, fit, null);
        g.setTransform(keep);
        g.setComposite(AlphaComposite.SrcOver);
    }

    private static void scene(Graphics2D g, Kind kind, double t) {
        switch (kind) {
        case SIX_SEVEN: sixSeven(g, t); break;
        case CAR: car(g, t); break;
        case DOG: dog(g, t); break;
        default: cat(g, t); break;
        }
    }

    private static void say(Graphics2D g, String text, double x, double y, Color color) {
        g.setFont(Theme.title.deriveFont(Font.BOLD, 14f));
        g.setColor(color);
        g.drawString(text, (float) (x - g.getFontMetrics().stringWidth(text) / 2.0), (float) y);
    }

    /** "6-7": שתי ידיים (כפות למעלה) שעולות ויורדות לסירוגין — על כל אחת ספרה */
    private static void sixSeven(Graphics2D g, double t) {
        double swing = Math.sin(t * Math.PI * 2 * 3) * 20 * Math.min(1, (1 - t) / 0.2);
        AffineTransform keep = g.getTransform();
        g.scale(0.42, 0.42);
        Font digits = Theme.title.deriveFont(Font.BOLD, 84f);
        side(g, -82, 46 + swing, false, "6", SIX, digits);
        side(g, 82, 46 - swing, true, "7", SEVEN, digits);
        g.setTransform(keep);
    }

    /** מכונית שנוסעת מצד לצד, עם גלגלים שמסתובבים */
    private static void car(Graphics2D g, double t) {
        g.setColor(new Color(0xE7ECF5));
        g.fill(new java.awt.geom.Rectangle2D.Double(-W / 2.0, 29, W, H));
        g.setColor(SWOOSH);
        g.setStroke(new BasicStroke(2f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        for (int i = -1; i < 5; i++) {   // פסי הכביש זזים לאחור
            double x = -W / 2.0 + i * 34 - (t * 300) % 34 + 34;
            g.draw(new java.awt.geom.Line2D.Double(x, 38, x + 15, 38));
        }
        double x = -100 + 100 * Math.min(1, t / 0.3) + (t > 0.78 ? Math.pow((t - 0.78) / 0.22, 2) * 130 : 0);   // נכנסת, רגע במרכז, ויוצאת
        AffineTransform keep = g.getTransform();
        g.translate(x, Math.sin(t * 60) * 0.8);
        g.setStroke(new BasicStroke(1.8f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        java.awt.geom.Path2D roof = new java.awt.geom.Path2D.Double();
        roof.moveTo(-23, 4); roof.quadTo(-17, -17, -8, -17); roof.lineTo(8, -17); roof.quadTo(16, -17, 25, 4); roof.closePath();
        shape(g, roof, new Color(0xDDEBFF), new Color(0xB3372F));
        g.draw(new java.awt.geom.Line2D.Double(1, -17, 1, 4));
        shape(g, new RoundRectangle2D.Double(-40, 2, 82, 21, 14, 14), new Color(0xF0544A), new Color(0xB3372F));
        shape(g, new java.awt.geom.Ellipse2D.Double(35, 7, 7, 7), new Color(0xFFE08A), new Color(0xD9982B));
        for (int wx : new int[] { -22, 23 }) {
            shape(g, new java.awt.geom.Ellipse2D.Double(wx - 9, 13, 18, 18), DARK, DARK);
            shape(g, new java.awt.geom.Ellipse2D.Double(wx - 4, 18, 8, 8), new Color(0xDCE3F0), new Color(0xDCE3F0));
            double a = t * 40;
            g.setColor(DARK);
            g.draw(new java.awt.geom.Line2D.Double(wx - 3 * Math.cos(a), 22 - 3 * Math.sin(a), wx + 3 * Math.cos(a), 22 + 3 * Math.sin(a)));
        }
        g.setTransform(keep);
        if (t > 0.3 && t < 0.8) say(g, "ביפ ביפ!", 0, -29, new Color(0xB3372F));
    }

    /** כלב: אוזניים שמתנפנפות, לשון בחוץ */
    private static void dog(Graphics2D g, double t) {
        Color fur = new Color(0xE3A869), dark = new Color(0x9A6233), line = new Color(0x7A4B25);
        double wag = Math.sin(t * Math.PI * 2 * 4);
        AffineTransform keep = g.getTransform();
        g.translate(0, 10 - Math.abs(wag) * 3);
        g.setStroke(new BasicStroke(1.8f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        for (int d : new int[] { -1, 1 }) {
            AffineTransform k = g.getTransform();
            g.translate(d * 20, -17);
            g.rotate(d * Math.toRadians(-22 - 14 * wag));
            shape(g, new java.awt.geom.Ellipse2D.Double(-7.5, -3, 15, 33), dark, line);
            g.setTransform(k);
        }
        shape(g, new java.awt.geom.Ellipse2D.Double(-24, -26, 48, 50), fur, line);
        shape(g, new RoundRectangle2D.Double(-5, 13, 10, 13 + 2 * wag, 9, 9), new Color(0xF58CA0), new Color(0xC85A70));
        shape(g, new java.awt.geom.Ellipse2D.Double(-14, -1, 28, 19), new Color(0xFFF1DD), line);
        shape(g, new java.awt.geom.Ellipse2D.Double(-5, -1, 10, 7), DARK, DARK);
        eyes(g, 10, -9, t);
        g.setTransform(keep);
        say(g, "הב!", 52, -22 - Math.abs(wag) * 2, line);
    }

    /** חתול: אוזניים מחודדות, שפם וזנב שמתנועע */
    private static void cat(Graphics2D g, double t) {
        Color fur = new Color(0xAEB9CE), line = new Color(0x5C6A86), pink = new Color(0xF7A8B8);
        double sway = Math.sin(t * Math.PI * 2 * 2);
        AffineTransform keep = g.getTransform();
        g.translate(0, 10);
        g.setColor(line);
        g.setStroke(new BasicStroke(9f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        java.awt.geom.QuadCurve2D tail = new java.awt.geom.QuadCurve2D.Double(-18, 24, -56, 26, -46 + 8 * sway, -10);
        g.draw(tail);
        g.setColor(fur);
        g.setStroke(new BasicStroke(5.6f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        g.draw(tail);
        g.rotate(Math.toRadians(5 * sway));
        g.setStroke(new BasicStroke(1.8f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        for (int d : new int[] { -1, 1 }) {
            shape(g, triangle(d * 24, -6, d * 21, -34, d * 4, -22), fur, line);
            shape(g, triangle(d * 20, -14, d * 19, -28, d * 10, -21), pink, pink);
        }
        shape(g, new java.awt.geom.Ellipse2D.Double(-25, -25, 50, 47), fur, line);
        eyes(g, 10, -6, t);
        shape(g, triangle(-3.5, 3, 3.5, 3, 0, 7), pink, new Color(0xC85A70));
        g.setColor(line);
        g.draw(new java.awt.geom.Arc2D.Double(-8, 4, 8, 7, 180, 180, java.awt.geom.Arc2D.OPEN));
        g.draw(new java.awt.geom.Arc2D.Double(0, 4, 8, 7, 180, 180, java.awt.geom.Arc2D.OPEN));
        for (int d : new int[] { -1, 1 }) {
            g.draw(new java.awt.geom.Line2D.Double(d * 13, 5, d * 32, 2));
            g.draw(new java.awt.geom.Line2D.Double(d * 13, 9, d * 32, 11));
        }
        g.setTransform(keep);
        say(g, "מיאו!", 49, -26, line);
    }

    /** שתי עיניים עם נצנוץ, וקריצה באמצע */
    private static void eyes(Graphics2D g, double dx, double y, double t) {
        boolean blink = t > 0.46 && t < 0.54;
        for (int d : new int[] { -1, 1 }) {
            g.setColor(DARK);
            if (blink) {
                g.draw(new java.awt.geom.Line2D.Double(d * dx - 3.5, y, d * dx + 3.5, y));
                continue;
            }
            g.fill(new java.awt.geom.Ellipse2D.Double(d * dx - 3.5, y - 4, 7, 8));
            g.setColor(Color.WHITE);
            g.fill(new java.awt.geom.Ellipse2D.Double(d * dx - 0.6, y - 2.8, 2.6, 2.6));
        }
    }

    private static java.awt.Shape triangle(double x1, double y1, double x2, double y2, double x3, double y3) {
        java.awt.geom.Path2D p = new java.awt.geom.Path2D.Double();
        p.moveTo(x1, y1);
        p.lineTo(x2, y2);
        p.lineTo(x3, y3);
        p.closePath();
        return p;
    }

    /** יד אחת (כף למעלה) והספרה שמעליה. (x, y) — מרכז כף היד; right — היד הימנית (האצבעות פונות ימינה) */
    private static void side(Graphics2D g, double x, double y, boolean right, String digit, Color color, Font font) {
        AffineTransform keep = g.getTransform();
        g.translate(x, y);
        // קווי תנועה קטנים מעל ומתחת
        g.setColor(SWOOSH);
        g.setStroke(new BasicStroke(2.2f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        int out = right ? 1 : -1;
        g.draw(new java.awt.geom.Line2D.Double(out * 74, -2, out * 74, 14));
        g.draw(new java.awt.geom.Line2D.Double(out * 82, 3, out * 82, 9));
        // הספרה "יושבת" על כף היד
        g.setFont(font);
        FontMetrics fm = g.getFontMetrics();
        g.setColor(color);
        g.drawString(digit, (float) (-fm.stringWidth(digit) / 2.0), -30f);
        g.scale(right ? 1.4 : -1.4, 1.4);   // יד שמאל — תמונת ראי
        hand(g);
        g.setTransform(keep);
    }

    /** יד מצוירת, כף למעלה, האצבעות פונות ימינה: שרוול, כף, ארבע אצבעות ואגודל. מרכז הכף ב-(0, 0) */
    private static void hand(Graphics2D g) {
        BasicStroke line = new BasicStroke(2f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND);
        g.setStroke(line);
        // שרוול
        shape(g, new RoundRectangle2D.Double(-50, -9, 22, 30, 8, 8), CUFF, CUFF_LINE);
        // אצבעות (מאחורי הכף, יוצאות ממנה ימינה ומעט למעלה)
        for (int i = 0; i < 4; i++) {
            AffineTransform keep = g.getTransform();
            g.translate(14, -6 + i * 7.6);
            g.rotate(Math.toRadians(-9 + i * 5));
            shape(g, new RoundRectangle2D.Double(0, 0, 30 - (i == 3 ? 6 : i == 0 ? 3 : 0), 8.6, 8.6, 8.6), SKIN, SKIN_LINE);
            g.setTransform(keep);
        }
        // כף היד
        shape(g, new RoundRectangle2D.Double(-32, -8, 52, 30, 20, 20), SKIN, SKIN_LINE);
        // אגודל — מעל הכף, נוטה פנימה
        AffineTransform keep = g.getTransform();
        g.translate(-12, -9);
        g.rotate(Math.toRadians(-28));
        shape(g, new RoundRectangle2D.Double(0, -5, 24, 10, 10, 10), SKIN, SKIN_LINE);
        g.setTransform(keep);
    }

    private static void shape(Graphics2D g, java.awt.Shape s, Color fill, Color line) {
        g.setColor(fill);
        g.fill(s);
        g.setColor(line);
        g.draw(s);
    }
}
