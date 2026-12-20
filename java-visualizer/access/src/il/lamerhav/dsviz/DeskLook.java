package il.lamerhav.dsviz;

import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Component;
import java.awt.Container;
import java.awt.Cursor;
import java.awt.Dimension;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.GraphicsEnvironment;
import java.awt.Insets;
import java.awt.RenderingHints;
import java.io.InputStream;

import javax.swing.AbstractButton;
import javax.swing.BorderFactory;
import javax.swing.ButtonModel;
import javax.swing.JButton;
import javax.swing.JComboBox;
import javax.swing.JComponent;
import javax.swing.JScrollBar;
import javax.swing.JScrollPane;
import javax.swing.JTextField;
import javax.swing.JToggleButton;
import javax.swing.border.AbstractBorder;
import javax.swing.plaf.basic.BasicComboBoxUI;
import javax.swing.plaf.basic.BasicScrollBarUI;
import javax.swing.text.StyleContext;

/**
 * המראה של החלונות שבכניסה המשותפת (עמדת הניהול, מסך הכניסה): גופנים עבריים מ-Google Fonts שבתוך ה-jar — Heebo לטקסט ו-Rubik
 * לכותרות ולכפתורים (OFL) — וכפתורים, לשוניות, שדות, רשימות נפתחות ופסי גלילה שמצוירים כאן, כך שהם נראים אותו דבר בכל תוכנה
 * (Eclipse, IntelliJ, Visual Studio) ובכל מראה של המערכת, בלי לסמוך על FlatLaf.
 * הגופנים דרך StyleContext — גופן "מורכב": תו שאין ב-Heebo (✓, ←, ≠) נלקח מגופן של המערכת, ולא מוצג כריבוע.
 */
final class DeskLook {
    private DeskLook() {}

    private static final Color BLUE = AccessGate.BLUE, INK = AccessGate.INK, FIELD = AccessGate.FIELD;
    private static String textFamily, headFamily;
    private static boolean loaded;

    private static synchronized void load() {
        if (loaded) return;
        loaded = true;
        textFamily = register("Heebo-Regular.ttf");
        if (textFamily != null) register("Heebo-Bold.ttf");
        headFamily = register("Rubik-Medium.ttf");
    }

    private static String register(String file) {
        if ("false".equals(System.getProperty("dsviz.fonts"))) return null;
        try (InputStream in = DeskLook.class.getResourceAsStream("fonts/" + file)) {
            if (in == null) return null;
            Font f = Font.createFont(Font.TRUETYPE_FONT, in);
            GraphicsEnvironment.getLocalGraphicsEnvironment().registerFont(f);
            return f.getFamily();
        } catch (Exception e) {
            return null;
        }
    }

    /** טקסט: Heebo (רגיל / מודגש) */
    static Font text(int style, int size) {
        load();
        return StyleContext.getDefaultStyleContext().getFont(textFamily != null ? textFamily : Font.DIALOG, style, size);
    }

    /** כותרות וכפתורים: Rubik (Medium); בלעדיו — Heebo מודגש */
    static Font head(int size) {
        load();
        if (headFamily != null) return StyleContext.getDefaultStyleContext().getFont(headFamily, Font.PLAIN, size);
        return text(Font.BOLD, size);
    }

    /** כל רכיב בחלון שעוד בגופן של המערכת (Dialog / SansSerif) — לגופן שלנו, באותו משקל וגודל; קוד (Monospaced) נשאר */
    static void fonts(Component c) {
        load();
        if (textFamily == null) return;
        Font f = c.getFont();
        if (f != null) {
            String fam = f.getFamily();
            if (!fam.equals(textFamily) && !fam.equals(headFamily) && !fam.toLowerCase(java.util.Locale.ROOT).contains("mono")) c.setFont(text(f.getStyle(), f.getSize()));
        }
        if (c instanceof Container) for (Component k : ((Container) c).getComponents()) fonts(k);
    }

    // ------------------------------------------------------------------ כפתורים

    /** כפתור מעוגל שמצויר כאן: מילוי, מסגרת, ריחוף ולחיצה; הטקסט באמצע */
    static class Pill extends JButton {
        private static final long serialVersionUID = 1L;
        Color fill, hover, press, line, ink, off = new Color(0xE6EAF2), offInk = new Color(0x9AA4B8);
        int arc = 14;

        Pill(String text, Color fill, Color hover, Color press, Color line, Color ink) {
            super(text);
            this.fill = fill; this.hover = hover; this.press = press; this.line = line; this.ink = ink;
            setContentAreaFilled(false);
            setBorderPainted(false);
            setFocusPainted(false);
            setOpaque(false);
            setRolloverEnabled(true);
            setForeground(ink);
            setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            ButtonModel m = getModel();
            int w = getWidth(), h = getHeight();
            Color bg = !isEnabled() ? off : m.isPressed() ? press : m.isRollover() ? hover : fill;
            g.setColor(bg);
            g.fillRoundRect(0, 0, w - 1, h - 1, arc, arc);
            if (line != null && isEnabled()) {
                g.setColor(line);
                g.setStroke(new BasicStroke(1f));
                g.drawRoundRect(0, 0, w - 1, h - 1, arc, arc);
            }
            if (isFocusOwner()) {   // מקלדת: טבעת דקה
                g.setColor(new Color(BLUE.getRed(), BLUE.getGreen(), BLUE.getBlue(), 110));
                g.setStroke(new BasicStroke(2f));
                g.drawRoundRect(1, 1, w - 3, h - 3, arc, arc);
            }
            label(g, this, isEnabled() ? getForeground() : offInk);
            g.dispose();
        }
    }

    /** הטקסט של כפתור — באמצע */
    static void label(Graphics2D g, AbstractButton b, Color c) {
        g.setFont(b.getFont());
        FontMetrics fm = g.getFontMetrics();
        String s = b.getText() == null ? "" : b.getText();
        g.setColor(c);
        g.drawString(s, (b.getWidth() - fm.stringWidth(s)) / 2, (b.getHeight() + fm.getAscent() - fm.getDescent()) / 2);
    }

    static JButton primary(String text) {
        Pill b = new Pill(text, BLUE, new Color(0x2559C9), new Color(0x1E4FB8), null, Color.WHITE);
        b.setFont(head(15));
        b.setBorder(BorderFactory.createEmptyBorder(10, 22, 10, 22));
        return b;
    }

    static JButton secondary(String text) {
        Pill b = new Pill(text, Color.WHITE, new Color(0xF1F5FD), new Color(0xE3EAF8), FIELD, INK);
        b.setFont(text(Font.PLAIN, 15));
        b.setBorder(BorderFactory.createEmptyBorder(9, 18, 9, 18));
        return b;
    }

    /** תווית קטנה עם ✕ (למשל שאלה שנבחרה) */
    static JButton chip(String text) {
        Pill b = new Pill(text, AccessGate.BLUE_SOFT, new Color(0xD8E4FC), new Color(0xC9D9FA), null, BLUE);
        b.arc = 999;
        b.setFont(text(Font.PLAIN, 12));
        b.setBorder(BorderFactory.createEmptyBorder(4, 12, 4, 12));
        return b;
    }

    /**
     * לשונית / בחירה אחת מכמה ("תלמידים" / "מחשבי המעבדה", "הגשות" / "שיעורי בית", רמות): הנבחרת — כחולה מלאה, האחרות — לבנות עם מסגרת
     */
    static class Seg extends JToggleButton {
        private static final long serialVersionUID = 1L;
        boolean small;

        Seg(String text, boolean small) {
            super(text);
            this.small = small;
            setContentAreaFilled(false);
            setBorderPainted(false);
            setFocusPainted(false);
            setOpaque(false);
            setRolloverEnabled(true);
            setFont(small ? text(Font.PLAIN, 13) : head(14));
            setBorder(small ? BorderFactory.createEmptyBorder(4, 12, 4, 12) : BorderFactory.createEmptyBorder(8, 18, 8, 18));
            setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            int w = getWidth(), h = getHeight(), arc = small ? h : 14;
            boolean on = isSelected();
            g.setColor(on ? BLUE : getModel().isRollover() ? new Color(0xF1F5FD) : Color.WHITE);
            g.fillRoundRect(0, 0, w - 1, h - 1, arc, arc);
            if (!on) {
                g.setColor(FIELD);
                g.drawRoundRect(0, 0, w - 1, h - 1, arc, arc);
            }
            if (isFocusOwner()) {
                g.setColor(new Color(BLUE.getRed(), BLUE.getGreen(), BLUE.getBlue(), 110));
                g.setStroke(new BasicStroke(2f));
                g.drawRoundRect(1, 1, w - 3, h - 3, arc, arc);
            }
            label(g, this, on ? Color.WHITE : INK);
            g.dispose();
        }
    }

    /** תיבת סימון: ריבוע מעוגל; מסומנת — כחולה עם ✓ לבן */
    static javax.swing.Icon box(final boolean on) {
        return new javax.swing.Icon() {
            public int getIconWidth() { return 18; }
            public int getIconHeight() { return 18; }
            public void paintIcon(Component c, Graphics g0, int x, int y) {
                Graphics2D g = (Graphics2D) g0.create();
                g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
                g.setColor(on ? BLUE : Color.WHITE);
                g.fillRoundRect(x, y, 17, 17, 6, 6);
                g.setColor(on ? BLUE : FIELD);
                g.setStroke(new BasicStroke(1.4f));
                g.drawRoundRect(x, y, 17, 17, 6, 6);
                if (on) {
                    g.setColor(Color.WHITE);
                    g.setStroke(new BasicStroke(2.2f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
                    g.drawLine(x + 4, y + 9, x + 7, y + 12);
                    g.drawLine(x + 7, y + 12, x + 13, y + 5);
                }
                g.dispose();
            }
        };
    }

    // ------------------------------------------------------------------ שדות, רשימה נפתחת, גלילה

    /** מסגרת מעוגלת לשדה (כחולה כשהשדה בפוקוס) */
    static final class Round extends AbstractBorder {
        private static final long serialVersionUID = 1L;
        private final int pad;

        Round(int pad) { this.pad = pad; }

        @Override
        public void paintBorder(Component c, Graphics g0, int x, int y, int w, int h) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            boolean focus = c.isFocusOwner();
            g.setColor(focus ? BLUE : FIELD);
            g.setStroke(new BasicStroke(focus ? 1.6f : 1f));
            g.drawRoundRect(x, y, w - 1, h - 1, 12, 12);
            g.dispose();
        }

        @Override
        public Insets getBorderInsets(Component c) { return new Insets(6, pad, 6, pad); }

        @Override
        public Insets getBorderInsets(Component c, Insets in) {
            in.set(6, pad, 6, pad);
            return in;
        }
    }

    /** שדה טקסט עם מסגרת מעוגלת, וטקסט עזר אפור כשהוא ריק */
    static JTextField field(int columns, final String hint) {
        JTextField f = new JTextField(columns) {
            private static final long serialVersionUID = 1L;

            @Override
            protected void paintComponent(Graphics g0) {
                super.paintComponent(g0);
                if (hint == null || !getText().isEmpty() || isFocusOwner()) return;
                Graphics2D g = (Graphics2D) g0.create();
                g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
                g.setFont(getFont());
                g.setColor(new Color(0x9AA4B8));
                FontMetrics fm = g.getFontMetrics();
                Insets in = getInsets();
                String s = "\u200F" + hint;
                int x = getComponentOrientation().isLeftToRight() ? in.left : getWidth() - in.right - fm.stringWidth(s);
                g.drawString(s, x, (getHeight() + fm.getAscent() - fm.getDescent()) / 2);
                g.dispose();
            }
        };
        style(f);
        return f;
    }

    static void style(JTextField f) {
        f.setFont(text(Font.PLAIN, 14));
        f.setBorder(new Round(10));
        f.setBackground(Color.WHITE);
        f.setForeground(INK);
        f.addFocusListener(new java.awt.event.FocusAdapter() {
            @Override public void focusGained(java.awt.event.FocusEvent e) { f.repaint(); }
            @Override public void focusLost(java.awt.event.FocusEvent e) { f.repaint(); }
        });
    }

    /** רשימה נפתחת שטוחה: מסגרת מעוגלת וחץ קטן במקום הכפתור של המערכת */
    static void style(JComboBox<?> c) {
        c.setUI(new BasicComboBoxUI() {
            @Override
            protected JButton createArrowButton() {
                JButton b = new JButton() {
                    private static final long serialVersionUID = 1L;

                    @Override
                    protected void paintComponent(Graphics g0) {
                        Graphics2D g = (Graphics2D) g0.create();
                        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
                        g.setColor(AccessGate.MUTED);
                        g.setStroke(new BasicStroke(1.6f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
                        int cx = getWidth() / 2, cy = getHeight() / 2;
                        g.drawLine(cx - 4, cy - 2, cx, cy + 2);
                        g.drawLine(cx, cy + 2, cx + 4, cy - 2);
                        g.dispose();
                    }
                };
                b.setContentAreaFilled(false);
                b.setBorderPainted(false);
                b.setFocusPainted(false);
                b.setOpaque(false);
                b.setPreferredSize(new Dimension(24, 24));
                return b;
            }
        });
        c.setFont(text(Font.PLAIN, 14));
        c.setBackground(Color.WHITE);
        c.setForeground(INK);
        c.setBorder(new Round(6));
        c.setCursor(Cursor.getPredefinedCursor(Cursor.HAND_CURSOR));
    }

    /** פסי גלילה דקים ומעוגלים, בלי חצים */
    static void style(JScrollPane sp) {
        sp.getVerticalScrollBar().setUI(new Thin());
        sp.getHorizontalScrollBar().setUI(new Thin());
        sp.getVerticalScrollBar().setPreferredSize(new Dimension(10, 10));
        sp.getHorizontalScrollBar().setPreferredSize(new Dimension(10, 10));
        sp.getVerticalScrollBar().setUnitIncrement(18);
    }

    static final class Thin extends BasicScrollBarUI {
        @Override
        protected void configureScrollBarColors() {
            thumbColor = new Color(0xC3CBDA);
            trackColor = new Color(0, 0, 0, 0);
        }

        @Override
        protected JButton createDecreaseButton(int o) { return zero(); }

        @Override
        protected JButton createIncreaseButton(int o) { return zero(); }

        private static JButton zero() {
            JButton b = new JButton();
            b.setPreferredSize(new Dimension(0, 0));
            b.setMinimumSize(new Dimension(0, 0));
            b.setMaximumSize(new Dimension(0, 0));
            return b;
        }

        @Override
        protected void paintTrack(Graphics g, JComponent c, java.awt.Rectangle r) {}

        @Override
        protected void paintThumb(Graphics g0, JComponent c, java.awt.Rectangle r) {
            if (r.isEmpty() || !scrollbar.isEnabled()) return;
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(isThumbRollover() ? new Color(0x9EAAC0) : thumbColor);
            boolean v = scrollbar.getOrientation() == JScrollBar.VERTICAL;
            int a = v ? r.width - 4 : r.height - 4;
            g.fillRoundRect(r.x + 2, r.y + 2, r.width - 4, r.height - 4, a, a);
            g.dispose();
        }
    }

    /** כל פסי הגלילה בחלון */
    static void scrolls(Component c) {
        if (c instanceof JScrollPane) style((JScrollPane) c);
        if (c instanceof Container) for (Component k : ((Container) c).getComponents()) scrolls(k);
    }
}
