package il.lamerhav.dsviz;

import java.awt.BasicStroke;
import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.ComponentOrientation;
import java.awt.Dimension;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import javax.swing.BorderFactory;
import javax.swing.Box;
import javax.swing.BoxLayout;
import javax.swing.JComponent;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.JTextArea;
import javax.swing.Scrollable;
import javax.swing.SwingConstants;
import javax.swing.SwingUtilities;

/**
 * שאלה מהמאגר בעמדת הניהול (שיעורי בית חדשים) — כמו שהתלמיד רואה אותה בחלון "מאגר תרגילים": הכותרת והרמה, כרטיס פתיחה,
 * כרטיס לכל סעיף ("סעיף א'" בולט), והציורים של המבנים (מערך, שרשרת, מחסנית, תור, עץ, מטריצה, פלט). הטקסט מימין לשמאל, וקטעי
 * הקוד, הרשימות והחשבון בתוכו — משמאל לימין כיחידה אחת (RtlText, כמו בחלונות של התלמיד), כך שסוגריים ומספרים לא קופצים.
 * הנוסח מגיע מהעותק של המאגר שבשרת (bank-preview.json — question: intro, sections[label, text, figures], figures).
 */
final class DeskQuestionView extends JPanel implements Scrollable {
    private static final long serialVersionUID = 1L;
    private static final Color INK = AccessGate.INK, MUTED = AccessGate.MUTED, LINE = AccessGate.LINE, ACCENT = AccessGate.BLUE,
            CELL = new Color(0xF3F6FC), CELL_LINE = new Color(0x8FA3C7);
    private static final String RLM = "\u200F";
    /** הרווח מימין ומשמאל בתוך כרטיס (ביחד) */
    private static final int CARD_PAD = 28;
    private final StringBuilder plain = new StringBuilder();

    DeskQuestionView() {
        setLayout(new BoxLayout(this, BoxLayout.Y_AXIS));
        setBackground(AccessGate.PAGE);
        setBorder(BorderFactory.createEmptyBorder(10, 10, 10, 10));
        setComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        // הטקסט עוטף את עצמו לפי הרוחב: כשהרוחב משתנה — מחשבים מחדש את הגובה של כל קטע
        addComponentListener(new java.awt.event.ComponentAdapter() {
            private int last = -1;
            @Override
            public void componentResized(java.awt.event.ComponentEvent e) {
                if (getWidth() != last) {
                    last = getWidth();
                    revalidate();
                }
            }
        });
    }

    /** הטקסט שמוצג (בלי תווי הכיווניות) — לבדיקות ולקריאה */
    String getText() {
        return plain.toString();
    }

    /** הודעה במקום שאלה ("בוחרים נושא...", "טוען...", שגיאה) */
    void message(String text) {
        reset();
        add(block(text, 14, Font.PLAIN, MUTED, 0));
        plain.append(text);
        done();
    }

    /** שאלה בלי מבנה (רק טקסט — כשהעותק המלא של המאגר לא נטען) */
    void showText(String title, String level, String text) {
        reset();
        add(head(title, level));
        add(Box.createVerticalStrut(8));
        add(card(null, text, null));
        plain.append(title).append("\n\n").append(text);
        done();
    }

    /** שאלה מלאה: question של המאגר — intro, figures, sections[label, text, figures] */
    void show(String title, String level, Map<String, Object> q) {
        reset();
        add(head(title, level));
        plain.append(title);
        boolean math = automata(q);
        String intro = math ? markMath(Json.str(q.get("intro"))) : Json.str(q.get("intro"));
        List<Object> figs = Json.arr(q.get("figures"));
        if (!intro.isEmpty() || !figs.isEmpty()) {
            add(Box.createVerticalStrut(8));
            add(card(null, intro, figs));
            plain.append("\n\n").append(intro);
        }
        for (Object o : Json.arr(q.get("sections"))) {
            Map<String, Object> s = Json.obj(o);
            String label = Json.str(s.get("label")).replaceAll("['׳]+$", "");
            add(Box.createVerticalStrut(8));
            String text = math ? markMath(sectionText(s)) : sectionText(s);
            add(card(label.isEmpty() ? "סעיף" : "סעיף " + label + "'", text, Json.arr(s.get("figures"))));
            plain.append("\n\n").append(label.isEmpty() ? "" : label + ". ").append(text);
        }
        done();
    }

    /**
     * הנוסח של סעיף. בשאלה של "מודלים חישוביים" — גם השפה (language) והמילים לדוגמה (examples.in / examples.out; ε — המילה הריקה),
     * כמו בחלון השאלה של התוכנה
     */
    /** שאלה של "מודלים חישוביים" (יש בה שפה או סוג סעיף של אוטומטים) */
    static boolean automata(Map<String, Object> q) {
        for (Object o : Json.arr(q.get("sections"))) {
            Map<String, Object> s = Json.obj(o);
            if (!Json.str(s.get("language")).isEmpty() || !Json.str(s.get("machine")).isEmpty()) return true;
        }
        return false;
    }

    /** קטע מתמטי בתוך העברית (Σ = {a, b}, w ∈ {a,b}*, aⁿbⁿ, ε, #a(w)): יחידה אחת משמאל לימין — כמו בחלון השאלה של "מודלים חישוביים" */
    private static final java.util.regex.Pattern MATH = java.util.regex.Pattern.compile(
            "[A-Za-z0-9ΣεδΔ∈∉∪∩∅⊢$#^*+=≠≤≥<>|{}\\[\\]()'·−ⁿᵐᵏᴿ²³ⁱʲ₀₁₂₃₄₅₆₇₈₉ₖₙ_]+(?:[ ,]+[A-Za-z0-9ΣεδΔ∈∉∪∩∅⊢$#^*+=≠≤≥<>|{}\\[\\]()'·−ⁿᵐᵏᴿ²³ⁱʲ₀₁₂₃₄₅₆₇₈₉ₖₙ_]+)*");

    static String markMath(String t) {
        StringBuilder b = new StringBuilder();
        for (String line : t.split("\n", -1)) {
            if (b.length() > 0) b.append('\n');
            if (line.matches("[^\\u0590-\\u05FF]*")) { b.append(line); continue; }   // שורה בלי עברית — RtlText מציג אותה כולה משמאל לימין
            String[] parts = line.split("`", -1);   // מה שכבר מסומן ב-`...` (המילים לדוגמה) נשאר כמו שהוא
            for (int i = 0; i < parts.length; i++) {
                if (i > 0) b.append('`');
                if (i % 2 == 1) { b.append(parts[i]); continue; }
                java.util.regex.Matcher m = MATH.matcher(parts[i]);
                int last = 0;
                while (m.find()) {
                    String run = m.group();
                    if (!run.matches(".*[ΣεδΔ∈∉∪∩∅⊢{}|*^=#ⁿᵐᵏᴿ²³ⁱʲ₀₁₂₃₄₅₆₇₈₉].*")) continue;   // רק מתמטיקה
                    b.append(parts[i], last, m.start()).append('`').append(run).append('`');
                    last = m.end();
                }
                b.append(parts[i].substring(last));
            }
        }
        return b.toString();
    }

    static String sectionText(Map<String, Object> s) {
        StringBuilder b = new StringBuilder(Json.str(s.get("text")));
        String lang = Json.str(s.get("language"));
        if (!lang.isEmpty()) b.append("\nהשפה:\n").append(lang);
        Map<String, Object> ex = s.get("examples") instanceof Map ? Json.obj(s.get("examples")) : null;
        if (ex != null) {
            String in = words(Json.arr(ex.get("in"))), out = words(Json.arr(ex.get("out")));
            if (!in.isEmpty()) b.append("\nמילים בשפה: `").append(in).append('`');      // יחידה אחת משמאל לימין, באותו סדר כמו בשאלה
            if (!out.isEmpty()) b.append("\nמילים שאינן בשפה: `").append(out).append('`');
        }
        return b.toString();
    }

    private static String words(List<Object> list) {
        StringBuilder b = new StringBuilder();
        for (Object o : list) b.append(b.length() > 0 ? ", " : "").append(Json.str(o).isEmpty() ? "ε" : Json.str(o));
        return b.toString();
    }

    private void reset() {
        removeAll();
        plain.setLength(0);
    }

    private void done() {
        add(Box.createVerticalGlue());
        applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        revalidate();
        repaint();
        scrollRectToVisible(new Rectangle(0, 0, 1, 1));
    }

    private JComponent head(String title, String level) {
        JPanel p = new JPanel();
        p.setLayout(new BoxLayout(p, BoxLayout.Y_AXIS));
        p.setOpaque(false);
        p.add(block(title, 17, Font.BOLD, INK, 0));
        if (level != null && !level.isEmpty()) {
            JPanel r = new JPanel(new java.awt.FlowLayout(java.awt.FlowLayout.RIGHT, 0, 2));
            r.setOpaque(false);
            r.add(new Chip(level));
            r.setAlignmentX(RIGHT_ALIGNMENT);
            r.setMaximumSize(new Dimension(Integer.MAX_VALUE, 28));
            p.add(r);
        }
        p.setAlignmentX(RIGHT_ALIGNMENT);
        return p;
    }

    private JComponent card(String label, String text, List<Object> figs) {
        AccessGate.Rounded c = new AccessGate.Rounded(Color.WHITE, LINE, 14);
        c.setLayout(new BoxLayout(c, BoxLayout.Y_AXIS));
        c.setBorder(BorderFactory.createEmptyBorder(10, CARD_PAD / 2, 10, CARD_PAD / 2));
        if (label != null) {
            JComponent l = block(label, 15, Font.BOLD, ACCENT, CARD_PAD);
            c.add(l);
            c.add(Box.createVerticalStrut(2));
        }
        if (text != null && !text.isEmpty()) c.add(block(text, 14, Font.PLAIN, INK, CARD_PAD));
        if (figs != null) for (Object o : figs) {
            Map<String, Object> f = Json.obj(o);
            c.add(Box.createVerticalStrut(8));
            Figure fig = new Figure(f);
            fig.setAlignmentX(RIGHT_ALIGNMENT);
            c.add(fig);
            String cap = Json.str(f.get("caption"));
            if (!cap.isEmpty()) {
                JLabel l = new JLabel(RtlText.rtl(cap), SwingConstants.CENTER);
                l.setFont(DeskLook.text(Font.PLAIN, 12));
                l.setForeground(MUTED);
                JPanel row = new JPanel(new java.awt.FlowLayout(java.awt.FlowLayout.CENTER, 0, 2));
                row.setOpaque(false);
                row.add(l);
                row.setAlignmentX(RIGHT_ALIGNMENT);
                row.setMaximumSize(new Dimension(Integer.MAX_VALUE, l.getPreferredSize().height + 6));
                c.add(row);
            }
        }
        c.setAlignmentX(RIGHT_ALIGNMENT);
        return c;
    }

    /** טקסט עם ירידות שורה, מימין לשמאל, שעוטף את עצמו לרוחב (הרוחב של התצוגה, פחות inset — הרווחים של הכרטיס) */
    private static JComponent block(String text, int size, int style, Color color, final int inset) {
        JTextArea a = new JTextArea(RtlText.rtl(text)) {
            private static final long serialVersionUID = 1L;

            /** הגובה לפי הרוחב של הכרטיס (כדי שכל השורות העטופות ייראו) */
            @Override
            public Dimension getPreferredSize() {
                // הרוחב — מהתצוגה עצמה (הרוחב שלה נקבע לפני שהכרטיסים מסודרים), כך שהגובה נכון כבר בסידור הראשון
                java.awt.Container v = SwingUtilities.getAncestorOfClass(DeskQuestionView.class, this);
                if (v != null && v.getWidth() > 0) {
                    java.awt.Insets in = v.getInsets();
                    int w = v.getWidth() - in.left - in.right - inset;
                    if (w > 20 && getWidth() != w) setSize(w, Short.MAX_VALUE);
                }
                return super.getPreferredSize();
            }

            @Override
            public Dimension getMaximumSize() {
                return new Dimension(Integer.MAX_VALUE, getPreferredSize().height);
            }
        };
        a.setEditable(false);
        a.setFocusable(false);
        a.setOpaque(false);
        a.setLineWrap(true);
        a.setWrapStyleWord(true);
        a.setFont(DeskLook.text(style, size));
        a.setForeground(color);
        a.setBorder(BorderFactory.createEmptyBorder());
        a.setComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        a.setAlignmentX(RIGHT_ALIGNMENT);
        return a;
    }

    // ------------------------------------------------------------------ Scrollable: הרוחב של החלון, וגלילה רק למעלה ולמטה

    public Dimension getPreferredScrollableViewportSize() { return getPreferredSize(); }
    public int getScrollableUnitIncrement(Rectangle r, int o, int d) { return 18; }
    public int getScrollableBlockIncrement(Rectangle r, int o, int d) { return Math.max(18, r.height - 40); }
    public boolean getScrollableTracksViewportWidth() { return true; }
    public boolean getScrollableTracksViewportHeight() { return false; }

    /** תווית הרמה: קל (ירוק), בינוני (כתום), קשה (אדום) */
    static final class Chip extends JLabel {
        private static final long serialVersionUID = 1L;
        private final Color fill;

        Chip(String level) {
            super(RLM + level, SwingConstants.CENTER);
            Color[] c = colors(level);
            fill = c[1];
            setForeground(c[0]);
            setFont(DeskLook.text(Font.BOLD, 12));
            setBorder(BorderFactory.createEmptyBorder(2, 10, 2, 10));
            setOpaque(false);
        }

        static Color[] colors(String level) {
            if ("קל".equals(level)) return new Color[] { AccessGate.GREEN, AccessGate.GREEN_SOFT };
            if ("בינוני".equals(level)) return new Color[] { new Color(0x8A5A00), new Color(0xFFF4D6) };
            if ("קשה".equals(level)) return new Color[] { new Color(0xB42318), new Color(0xFDECEA) };
            return new Color[] { MUTED, LINE };
        }

        @Override
        public Dimension getMaximumSize() { return getPreferredSize(); }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(fill);
            int h = Math.min(getHeight() - 2, 22);
            g.fillRoundRect(0, (getHeight() - h) / 2, getWidth() - 1, h, h, h);
            g.dispose();
            super.paintComponent(g0);
        }
    }

    // ------------------------------------------------------------------ הציורים

    /**
     * ציור של מבנה מהמאגר. values כמו בקובץ השאלה: במחסנית — הראשון בראש; בתור — הראשון בראש (משמאל); בשרשרת ובמערך —
     * לפי הסדר; בעץ — לפי רמות (הבנים של המקום i במקומות 2i+1 ו-2i+2, null — אין צומת). בתוך תא (inner) — רשימה; מחסנית
     * בתוך תא — לפי סדר ההכנסה (הראש אחרון, ומצויר למעלה). ציור רחב מהשורה מוקטן לרוחב שלה.
     */
    static final class Figure extends JComponent {
        private static final long serialVersionUID = 1L;
        private static final int CH = 26, PAD = 6;
        private final String type, inner;
        private final List<Object> values;
        private final Font font = DeskLook.text(Font.BOLD, 13), small = DeskLook.text(Font.PLAIN, 11);
        private Dimension natural;

        Figure(Map<String, Object> f) {
            type = Json.str(f.get("type"));
            String in = Json.str(f.get("inner"));
            inner = in.isEmpty() ? "cell" : in;
            values = Json.arr(f.get("values"));
            setComponentOrientation(ComponentOrientation.LEFT_TO_RIGHT);
        }

        private Dimension natural() {
            if (natural == null) {
                java.awt.image.BufferedImage img = new java.awt.image.BufferedImage(1, 1, java.awt.image.BufferedImage.TYPE_INT_ARGB);
                Graphics2D g = img.createGraphics();
                natural = draw(g, false);
                g.dispose();
            }
            return natural;
        }

        private double scale() {
            int w = getParent() == null ? 0 : getParent().getWidth() - 30;
            Dimension n = natural();
            return w > 40 && n.width > w ? (double) w / n.width : 1;
        }

        @Override
        public Dimension getPreferredSize() {
            Dimension n = natural();
            double s = scale();
            return new Dimension((int) Math.ceil(n.width * s), (int) Math.ceil(n.height * s));
        }

        @Override
        public Dimension getMaximumSize() {
            return new Dimension(Integer.MAX_VALUE, getPreferredSize().height);
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            double s = scale();
            Dimension n = natural();
            int x0 = (int) Math.max(0, (getWidth() - n.width * s) / 2);   // באמצע השורה
            g.translate(x0, 0);
            g.scale(s, s);
            draw(g, true);
            g.dispose();
        }

        /** מצייר (paint) או רק מודד, ומחזיר את הגודל */
        private Dimension draw(Graphics2D g, boolean paint) {
            g.setFont(font);
            switch (type) {
                case "array": return row(g, paint, false, false, true);
                case "list": return row(g, paint, true, false, false);
                case "queue": return row(g, paint, false, true, false);
                case "stack": return stack(g, paint);
                case "tree": return tree(g, paint);
                case "matrix": return matrix(g, paint);
                default: return text(g, paint);
            }
        }

        private static String str(Object v) {
            if (v == null) return "null";
            if (v instanceof Double && ((Double) v) == Math.rint((Double) v)) return String.valueOf(((Double) v).longValue());
            return String.valueOf(v);
        }

        /** הערכים שבתא: רשימה (inner) או ערך אחד */
        private static List<String> cellValues(Object v) {
            List<String> out = new ArrayList<String>();
            if (v instanceof List) for (Object o : (List<?>) v) out.add(str(o));
            else out.add(str(v));
            return out;
        }

        /** גודל של תא: ערך אחד — מלבן; מחסנית — עמודה (הראש למעלה); תור / שרשרת — שורה */
        private Dimension cellSize(Graphics2D g, Object v) {
            FontMetrics fm = g.getFontMetrics(font);
            List<String> vs = cellValues(v);
            int w = 0;
            for (String s : vs) w = Math.max(w, fm.stringWidth(s));
            int cw = Math.max(30, w + 14);
            if (!(v instanceof List) || inner.equals("cell")) return new Dimension(cw, CH + 4);
            int k = Math.max(1, vs.size());
            if (inner.equals("stack")) return new Dimension(cw, k * CH + 2 * PAD);
            return new Dimension(k * cw + 2 * PAD, CH + 2 * PAD);
        }

        private void cell(Graphics2D g, Object v, int x, int y, Dimension d, boolean paint) {
            if (!paint) return;
            FontMetrics fm = g.getFontMetrics(font);
            if (!(v instanceof List) || inner.equals("cell")) {
                box(g, x, y, d.width, d.height, str(v instanceof List && ((List<?>) v).size() == 1 ? ((List<?>) v).get(0) : v), fm);
                return;
            }
            List<String> vs = cellValues(v);
            g.setColor(Color.WHITE);
            g.fillRoundRect(x, y, d.width, d.height, 8, 8);
            g.setColor(CELL_LINE);
            g.setStroke(new BasicStroke(1.3f));
            if (inner.equals("stack")) {   // פתוחה למעלה, הראש (האחרון שנכנס) למעלה
                g.drawLine(x, y, x, y + d.height);
                g.drawLine(x + d.width, y, x + d.width, y + d.height);
                g.drawLine(x, y + d.height, x + d.width, y + d.height);
                for (int i = 0; i < vs.size(); i++) {
                    int yy = y + PAD + (vs.size() - 1 - i) * CH;
                    box(g, x + 3, yy, d.width - 6, CH - 2, vs.get(i), fm);
                }
            } else {
                g.drawRoundRect(x, y, d.width, d.height, 8, 8);
                int cw = (d.width - 2 * PAD) / Math.max(1, vs.size());
                for (int i = 0; i < vs.size(); i++) box(g, x + PAD + i * cw, y + PAD, cw - 2, CH - 2, vs.get(i), fm);
            }
        }

        private void box(Graphics2D g, int x, int y, int w, int h, String s, FontMetrics fm) {
            g.setColor(CELL);
            g.fillRoundRect(x, y, w, h, 8, 8);
            g.setColor(CELL_LINE);
            g.setStroke(new BasicStroke(1.3f));
            g.drawRoundRect(x, y, w, h, 8, 8);
            g.setColor(INK);
            g.setFont(font);
            g.drawString(s, x + (w - fm.stringWidth(s)) / 2, y + (h + fm.getAscent() - fm.getDescent()) / 2);
        }

        /** מערך (עם מקומות מתחת), שרשרת (חיצים ו-null) או תור (צינור, הראש משמאל) */
        private Dimension row(Graphics2D g, boolean paint, boolean arrows, boolean queue, boolean index) {
            FontMetrics fm = g.getFontMetrics(font), sm = g.getFontMetrics(small);
            int x = queue ? 22 : 4, y = 6, h = 0, gap = arrows ? 30 : queue ? 6 : 0;
            for (Object v : values) h = Math.max(h, cellSize(g, v).height);
            for (int i = 0; i < values.size(); i++) {
                Dimension d = cellSize(g, values.get(i));
                cell(g, values.get(i), x, y + (h - d.height) / 2, d, paint);
                if (paint && index) {
                    g.setFont(small);
                    g.setColor(MUTED);
                    String s = "[" + i + "]";
                    g.drawString(s, x + (d.width - sm.stringWidth(s)) / 2, y + h + 14);
                }
                if (paint && arrows) arrow(g, x + d.width + 3, x + d.width + gap - 3, y + h / 2);
                x += d.width + gap;
            }
            if (arrows) {
                if (values.isEmpty()) x += 4;
                if (paint) {
                    g.setFont(font);
                    g.setColor(MUTED);
                    g.drawString("null", x - (values.isEmpty() ? 0 : 0), y + (h + fm.getAscent() - fm.getDescent()) / 2);
                }
                x += fm.stringWidth("null") + 6;
            }
            if (queue) {
                if (values.isEmpty()) { x += 40; h = Math.max(h, CH + 4); }
                if (paint) {
                    g.setColor(CELL_LINE);
                    g.setStroke(new BasicStroke(1.6f));
                    g.drawLine(14, y - 4, x + 8, y - 4);
                    g.drawLine(14, y + h + 4, x + 8, y + h + 4);
                    g.setFont(small);
                    g.setColor(MUTED);
                    g.drawString("ראש", 14, y + h + 18);
                }
                x += 22;
                return new Dimension(x, y + h + 24);
            }
            return new Dimension(Math.max(x, 40), y + h + (index ? 22 : 8));
        }

        private void arrow(Graphics2D g, int x1, int x2, int y) {
            g.setColor(MUTED);
            g.setStroke(new BasicStroke(1.5f));
            g.drawLine(x1, y, x2, y);
            g.drawLine(x2, y, x2 - 6, y - 4);
            g.drawLine(x2, y, x2 - 6, y + 4);
        }

        /** מחסנית: פתוחה למעלה, הראש (הערך הראשון בשאלה) למעלה */
        private Dimension stack(Graphics2D g, boolean paint) {
            int w = 0;
            for (Object v : values) w = Math.max(w, cellSize(g, v).width);
            w = Math.max(w, 40) + 12;
            int y = 8, x = 30;
            for (Object v : values) {
                Dimension d = cellSize(g, v);
                cell(g, v, x + (w - d.width) / 2, y, d, paint);
                y += d.height + 2;
            }
            if (values.isEmpty()) y += CH;
            if (paint) {
                g.setColor(CELL_LINE);
                g.setStroke(new BasicStroke(1.8f));
                g.drawLine(x - 4, 2, x - 4, y + 4);
                g.drawLine(x + w + 4, 2, x + w + 4, y + 4);
                g.drawLine(x - 4, y + 4, x + w + 4, y + 4);
                if (!values.isEmpty()) {
                    g.setFont(small);
                    g.setColor(MUTED);
                    g.drawString("ראש ←", x + w + 10, 8 + CH / 2 + 4);
                }
            }
            return new Dimension(x + w + 60, y + 10);
        }

        /** עץ: כל צומת במקום שלו לפי הסדר התוכי (inorder), ושורה לכל רמה */
        private Dimension tree(Graphics2D g, boolean paint) {
            int n = values.size();
            if (n == 0 || values.get(0) == null) return new Dimension(60, 30);
            int[] order = new int[n];
            int[] depth = new int[n];
            java.util.Arrays.fill(order, -1);
            int[] counter = { 0 };
            inorder(0, 0, order, depth, counter);
            int maxDepth = 0, cw = 0, chh = 0;
            for (int i = 0; i < n; i++) if (order[i] >= 0) {
                maxDepth = Math.max(maxDepth, depth[i]);
                Dimension d = nodeSize(g, values.get(i));
                cw = Math.max(cw, d.width);
                chh = Math.max(chh, d.height);
            }
            int colW = cw + 12, rowH = chh + 26;
            int[] cx = new int[n], cy = new int[n];
            for (int i = 0; i < n; i++) if (order[i] >= 0) {
                cx[i] = 8 + order[i] * colW + colW / 2;
                cy[i] = 8 + depth[i] * rowH;
            }
            if (paint) {
                g.setColor(CELL_LINE);
                g.setStroke(new BasicStroke(1.5f));
                for (int i = 0; i < n; i++) if (order[i] >= 0) for (int c = 2 * i + 1; c <= 2 * i + 2; c++)
                    if (c < n && order[c] >= 0) g.drawLine(cx[i], cy[i] + nodeSize(g, values.get(i)).height / 2, cx[c], cy[c] + nodeSize(g, values.get(c)).height / 2);
                for (int i = 0; i < n; i++) if (order[i] >= 0) node(g, values.get(i), cx[i], cy[i]);
            }
            return new Dimension(16 + counter[0] * colW, 16 + maxDepth * rowH + chh);
        }

        private void inorder(int i, int d, int[] order, int[] depth, int[] counter) {
            if (i >= values.size() || values.get(i) == null) return;
            inorder(2 * i + 1, d + 1, order, depth, counter);
            order[i] = counter[0]++;
            depth[i] = d;
            inorder(2 * i + 2, d + 1, order, depth, counter);
        }

        private Dimension nodeSize(Graphics2D g, Object v) {
            if (v instanceof List && !inner.equals("cell")) {
                Dimension d = cellSize(g, v);
                return new Dimension(d.width + 8, d.height + 8);
            }
            int w = g.getFontMetrics(font).stringWidth(str(v));
            int r = Math.max(30, w + 14);
            return new Dimension(r, 30);
        }

        private void node(Graphics2D g, Object v, int cx, int y) {
            Dimension d = nodeSize(g, v);
            int x = cx - d.width / 2;
            if (v instanceof List && !inner.equals("cell")) {
                g.setColor(Color.WHITE);
                g.fillOval(x - 6, y - 4, d.width + 12, d.height + 8);
                g.setColor(CELL_LINE);
                g.setStroke(new BasicStroke(1.4f));
                g.drawOval(x - 6, y - 4, d.width + 12, d.height + 8);
                Dimension c = cellSize(g, v);
                cell(g, v, cx - c.width / 2, y + (d.height - c.height) / 2, c, true);
                return;
            }
            g.setColor(CELL);
            g.fillOval(x, y, d.width, d.height);
            g.setColor(CELL_LINE);
            g.setStroke(new BasicStroke(1.5f));
            g.drawOval(x, y, d.width, d.height);
            FontMetrics fm = g.getFontMetrics(font);
            String s = str(v);
            g.setColor(INK);
            g.setFont(font);
            g.drawString(s, cx - fm.stringWidth(s) / 2, y + (d.height + fm.getAscent() - fm.getDescent()) / 2);
        }

        /** מטריצה: שורות של תאים, עם מספר השורה משמאל */
        private Dimension matrix(Graphics2D g, boolean paint) {
            FontMetrics fm = g.getFontMetrics(font), sm = g.getFontMetrics(small);
            int cw = 30;
            for (Object r : values) for (String s : cellValues(r)) cw = Math.max(cw, fm.stringWidth(s) + 14);
            int cols = 0, y = 6, left = 30;
            for (Object r : values) {
                List<String> vs = cellValues(r);
                cols = Math.max(cols, vs.size());
                if (paint) {
                    g.setFont(small);
                    g.setColor(MUTED);
                    g.drawString("[" + (y / CH) + "]", 2, y + CH / 2 + sm.getAscent() / 2 - 1);
                    for (int j = 0; j < vs.size(); j++) box(g, left + j * cw, y, cw - 2, CH - 2, vs.get(j), fm);
                }
                y += CH;
            }
            return new Dimension(left + cols * cw + 8, y + 8);
        }

        /** פלט של תוכנית: מסגרת כמו מסך, כל שורה משמאל לימין בגופן קבוע */
        private Dimension text(Graphics2D g, boolean paint) {
            Font mono = new Font(Font.MONOSPACED, Font.PLAIN, 13);
            FontMetrics fm = g.getFontMetrics(mono);
            int w = 60, y = 10;
            List<String> lines = new ArrayList<String>();
            for (Object v : values) for (String s : str(v).split("\n", -1)) lines.add(s);
            for (String s : lines) w = Math.max(w, fm.stringWidth(s) + 20);
            int h = lines.size() * (fm.getHeight() + 2) + 14;
            if (paint) {
                g.setColor(new Color(0x1E2433));
                g.fillRoundRect(0, 0, w, h, 10, 10);
                g.setColor(new Color(0xE8ECF4));
                g.setFont(mono);
                for (String s : lines) {
                    g.drawString(s, 10, y + fm.getAscent());
                    y += fm.getHeight() + 2;
                }
            }
            return new Dimension(w + 2, h + 2);
        }
    }
}
