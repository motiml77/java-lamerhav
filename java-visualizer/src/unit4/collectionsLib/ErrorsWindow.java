package unit4.collectionsLib;

import java.awt.BasicStroke;
import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.ComponentOrientation;
import java.awt.Cursor;
import java.awt.Dimension;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.GraphicsEnvironment;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.Shape;
import java.awt.event.ActionEvent;
import java.awt.event.ActionListener;
import java.awt.event.KeyEvent;
import java.awt.event.MouseAdapter;
import java.awt.event.MouseEvent;
import java.awt.font.FontRenderContext;
import java.awt.font.LineBreakMeasurer;
import java.awt.font.TextAttribute;
import java.awt.font.TextLayout;
import java.awt.geom.Path2D;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.text.AttributedString;
import java.util.ArrayList;
import java.util.List;

import javax.swing.AbstractAction;
import javax.swing.BorderFactory;
import javax.swing.JButton;
import javax.swing.JComponent;
import javax.swing.JFrame;
import javax.swing.JPanel;
import javax.swing.JScrollPane;
import javax.swing.KeyStroke;
import javax.swing.Scrollable;
import javax.swing.SwingUtilities;
import javax.swing.Timer;

/**
 * "שגיאות בקוד": הקוד לא מתקמפל (או שאין בו מה להריץ), ולכן חלון ההרצה הוויזואלית לא נפתח — במקומו נפתח החלון הזה, שאומר בדיוק
 * מה הבעיה ואיפה: כרטיס לכל שגיאה עם הקובץ והשורה, הסבר בעברית, השורות מהקוד עם סימון המקום, ההודעה המקורית של המהדר, וכפתור
 * "מעבר לשורה" שפותח את הקובץ בשורה הזאת ב-Visual Studio / VS Code. את הקובץ כותב dsviz-cs (ErrorReport):
 *   java unit4.collectionsLib.ErrorsWindow <קובץ השגיאות> [<קובץ "הרצה אחרונה"> [--delete]]
 * הרצה חדשה (עוד חלון שגיאות, או הרצה שהצליחה) משנה את קובץ "הרצה אחרונה" — והחלון הישן נסגר לבד.
 * נבדק ב-Visual Studio אמיתי: tools/test/windows-vs-matrix/e2e.ps1 (CheckErrorsWindow) — כולל "מעבר לשורה" (Enter).
 */
public final class ErrorsWindow extends JFrame {

    /** שגיאה אחת */
    static final class Err {
        String path = "", id = "", msg = "", he = "", refLabel = "";
        int line, col, endCol, refLine;
        final List<int[]> srcNo = new ArrayList<int[]>();
        final List<String> src = new ArrayList<String>();

        String file() {
            // שם הקובץ בלבד — גם נתיב של Windows כשהחלון רץ במערכת אחרת (בדיקות)
            return path.substring(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
        }

        String text(int lineNo) {
            for (int i = 0; i < src.size(); i++) if (srcNo.get(i)[0] == lineNo) return src.get(i);
            return null;
        }
    }

    final List<Err> errs = new ArrayList<Err>();
    final List<String> notes = new ArrayList<String>();
    String name = "", head = "", editor = "none";
    long editorPid;
    int hidden;
    private final ErrList list;
    private String token;
    private final JButton report = new JButton("דיווח על הבעיה");

    // ------------------------------------------------------------ קריאה

    static ErrorsWindow load(String file) throws IOException {
        ErrorsWindow w = new ErrorsWindow();
        Err cur = null;
        try (BufferedReader r = Files.newBufferedReader(Paths.get(file), StandardCharsets.UTF_8)) {
            for (String line; (line = r.readLine()) != null; ) {
                if (line.isEmpty()) continue;
                String[] f = line.split("\t", -1);
                for (int i = 0; i < f.length; i++) f[i] = unescape(f[i]);
                switch (f[0]) {
                    case "NAME": w.name = f.length > 1 ? f[1] : ""; break;
                    case "HEAD": w.head = f.length > 1 ? f[1] : ""; break;
                    case "EDITOR":
                        w.editor = f.length > 1 ? f[1] : "none";
                        w.editorPid = f.length > 2 ? num(f[2]) : 0;
                        break;
                    case "HIDDEN": w.hidden = f.length > 1 ? num(f[1]) : 0; break;
                    case "ERR":
                        cur = new Err();
                        cur.path = at(f, 1);
                        cur.line = num(at(f, 2));
                        cur.col = num(at(f, 3));
                        cur.endCol = num(at(f, 4));
                        cur.id = at(f, 5);
                        cur.msg = at(f, 6);
                        cur.he = at(f, 7);
                        cur.refLine = num(at(f, 8));
                        cur.refLabel = at(f, 9);
                        w.errs.add(cur);
                        break;
                    case "SRC":
                        if (cur != null && f.length > 2) {
                            cur.srcNo.add(new int[] { num(f[1]) });
                            cur.src.add(f[2]);
                        }
                        break;
                    case "NOTE": if (f.length > 1) w.notes.add(f[1].replaceFirst("^←\\s*", "")); break;
                    default: break;
                }
            }
        }
        w.build();
        return w;
    }

    private static String at(String[] f, int i) {
        return i < f.length ? f[i] : "";
    }

    private static int num(String s) {
        try {
            return Integer.parseInt(s.trim());
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static String unescape(String s) {
        if (s.indexOf('\\') < 0) return s;
        StringBuilder b = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c != '\\' || i + 1 >= s.length()) { b.append(c); continue; }
            char n = s.charAt(++i);
            b.append(n == 't' ? '\t' : n == 'n' ? '\n' : n == 'r' ? '\r' : n == '0' ? '\0' : n);
        }
        return b.toString();
    }

    // ------------------------------------------------------------ החלון

    private static final Color INK = Theme.TEXT, RED = new Color(0xC62828), RED_BG = new Color(0xFFD6D6), RED_SOFT = new Color(0xFDECEC),
            AMBER_BG = new Color(0xFFF7E0), AMBER_LINE = new Color(0xFFE9A8), CODE_BG = new Color(0xFAFBFC);
    private Font fTitle, fHead, fText, fSmall, fSmallBold, fMono, fMonoSmall;

    private ErrorsWindow() {
        super("DSViz — שגיאות בקוד");
        list = new ErrList();
    }

    private void build() {
        fTitle = Theme.font(Theme.boldFamily(), Theme.boldStyle(), 19);
        fHead = Theme.font(Theme.boldFamily(), Theme.boldStyle(), 14);
        fText = Theme.font(Theme.family(), Font.PLAIN, 15);
        fSmall = Theme.small;
        fSmallBold = Theme.smallBold;
        fMono = Theme.mono;
        fMonoSmall = Theme.mono.deriveFont(12f);
        setDefaultCloseOperation(JFrame.DISPOSE_ON_CLOSE);
        try {
            setIconImage(Viewer.appIcon());
        } catch (RuntimeException ignored) {
            // בלי סמל
        }

        JPanel root = new JPanel(new BorderLayout(0, 10));
        root.setBackground(Theme.BG);
        root.setBorder(BorderFactory.createEmptyBorder(14, 16, 12, 16));
        root.add(new Header(), BorderLayout.NORTH);
        JScrollPane sp = new JScrollPane(list);
        sp.setBorder(BorderFactory.createEmptyBorder());
        sp.getViewport().setBackground(Theme.BG);
        sp.getVerticalScrollBar().setUnitIncrement(24);
        sp.setHorizontalScrollBarPolicy(JScrollPane.HORIZONTAL_SCROLLBAR_NEVER);
        root.add(sp, BorderLayout.CENTER);

        JButton close = new JButton("סגירה");
        close.setFont(Theme.uiBold);
        close.setFocusPainted(false);
        // הכפתורים לא מקבלים פוקוס: ב-Windows, Enter על כפתור שיש לו פוקוס לוחץ עליו (כך Enter סגר את החלון במקום "מעבר לשורה")
        close.setFocusable(false);
        close.addActionListener(new ActionListener() {
            public void actionPerformed(ActionEvent e) { dispose(); }
        });
        JPanel south = new JPanel(new BorderLayout());
        south.setOpaque(false);
        final javax.swing.JLabel tip = new javax.swing.JLabel("מתקנים בקוד, שומרים, ולוחצים שוב על \"הרצה ויזואלית\".");
        tip.setFont(fSmall);
        tip.setForeground(Theme.MUTED);
        south.add(tip, BorderLayout.CENTER);
        // "דיווח על הבעיה": כשההסבר לא עוזר / נראה שגוי — הדיווח (בלי הקוד) נשמר ונשלח לצוות, כמו מחלון ההודעה של Visual Studio
        report.setFont(fSmall);
        report.setFocusPainted(false);
        report.setFocusable(false);
        report.setToolTipText("שולח לצוות DSViz את הודעות השגיאה ופרטים טכניים — בלי הקוד שלך");
        report.addActionListener(new ActionListener() {
            public void actionPerformed(ActionEvent e) { sendReport(tip); }
        });
        JPanel buttons = new JPanel(new java.awt.FlowLayout(java.awt.FlowLayout.TRAILING, 8, 0));
        buttons.setOpaque(false);
        buttons.add(report);
        buttons.add(close);
        south.add(buttons, BorderLayout.LINE_END);
        root.add(south, BorderLayout.SOUTH);
        setContentPane(root);
        root.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        sp.applyComponentOrientation(ComponentOrientation.LEFT_TO_RIGHT);
        // Enter: מעבר לשורה של השגיאה הראשונה (כשאפשר); אחרת — סגירה
        if (canJump() && !errs.isEmpty() && !errs.get(0).path.isEmpty()) {
            getRootPane().getInputMap(JComponent.WHEN_IN_FOCUSED_WINDOW).put(KeyStroke.getKeyStroke(KeyEvent.VK_ENTER, 0), "jumpFirst");
            getRootPane().getActionMap().put("jumpFirst", new AbstractAction() {
                public void actionPerformed(ActionEvent e) { jump(errs.get(0), errs.get(0).line); }
            });
        } else {
            getRootPane().setDefaultButton(close);
        }
        getRootPane().getInputMap(JComponent.WHEN_IN_FOCUSED_WINDOW).put(KeyStroke.getKeyStroke(KeyEvent.VK_ESCAPE, 0), "close");
        getRootPane().getActionMap().put("close", new AbstractAction() {
            public void actionPerformed(ActionEvent e) { dispose(); }
        });

        int w = 860;
        Rectangle screen = GraphicsEnvironment.getLocalGraphicsEnvironment().getMaximumWindowBounds();
        w = Math.min(w, screen.width - 40);
        int listH = list.layoutFor(w - 32 - 18);
        int h = Math.min(screen.height - 60, Math.max(300, listH + 190));
        setSize(w, h);
        setLocation(screen.x + (screen.width - w) / 2, screen.y + Math.max(10, (screen.height - h) / 3));
    }

    /** הכותרת: עיגול אדום עם "!", "יש 2 שגיאות בקוד — ההרצה הוויזואלית לא התחילה", ומה עושים */
    private final class Header extends JComponent {
        @Override
        public Dimension getPreferredSize() {
            return new Dimension(100, 62);
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            hints(g);
            int right = getWidth() - 2;
            g.setColor(RED);
            g.fillOval(right - 40, 6, 40, 40);
            g.setColor(Color.WHITE);
            g.fillRoundRect(right - 23, 15, 6, 15, 4, 4);
            g.fillOval(right - 23, 33, 6, 6);
            int tx = right - 54;
            paragraph(g, head, fTitle, INK, tx, 4, tx - 4);
            String sub = errs.size() > 1 ? "כדאי להתחיל מהשגיאה הראשונה — לפעמים היא גורמת גם לאלה שאחריה."
                    : "כאן כתוב מה הבעיה ובאיזו שורה. מתקנים, שומרים ומריצים שוב.";
            paragraph(g, sub, fSmall, Theme.MUTED, tx, 34, tx - 4);
            g.dispose();
        }
    }

    private static void hints(Graphics2D g) {
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
    }

    /** פסקה בעברית (מימין לשמאל) שנשברת לרוחב width, מהקצה הימני right. מחזיר את הגובה; g == null — רק מדידה */
    static int paragraph(Graphics2D g, String text, Font f, Color c, int right, int y, int width) {
        if (text == null || text.isEmpty() || width < 20) return 0;
        int h = 0;
        FontRenderContext frc = g != null ? g.getFontRenderContext() : new FontRenderContext(null, true, true);
        for (String para : text.split("\n")) {
            if (para.trim().isEmpty()) { h += 8; continue; }
            AttributedString as = new AttributedString(para);
            as.addAttribute(TextAttribute.FONT, f);
            as.addAttribute(TextAttribute.RUN_DIRECTION, TextAttribute.RUN_DIRECTION_RTL);
            LineBreakMeasurer lbm = new LineBreakMeasurer(as.getIterator(), frc);
            while (lbm.getPosition() < para.length()) {
                TextLayout tl = lbm.nextLayout(width);
                h += (int) Math.ceil(tl.getAscent());
                if (g != null) {
                    g.setColor(c);
                    tl.draw(g, right - tl.getAdvance(), y + h);
                }
                h += (int) Math.ceil(tl.getDescent() + tl.getLeading()) + 3;
            }
        }
        return h;
    }

    // ------------------------------------------------------------ הרשימה

    /** כפתור מצויר בתוך כרטיס */
    private static final class Hit {
        final Rectangle r;
        final Err e;
        final int line;
        Hit(Rectangle r, Err e, int line) { this.r = r; this.e = e; this.line = line; }
    }

    private final class ErrList extends JComponent implements Scrollable {
        private int width = 800, height = 100;
        private final List<Hit> hits = new ArrayList<Hit>();
        private final List<Rectangle> cards = new ArrayList<Rectangle>();
        private Hit hover;
        private Err busy;
        private String status;   // "עוברים לשורה..." / "לא הצלחתי..."
        private Err statusFor;

        ErrList() {
            MouseAdapter m = new MouseAdapter() {
                @Override public void mouseMoved(MouseEvent e) {
                    Hit h = hitAt(e.getX(), e.getY());
                    if (h != hover) {
                        hover = h;
                        setCursor(Cursor.getPredefinedCursor(h != null ? Cursor.HAND_CURSOR : Cursor.DEFAULT_CURSOR));
                        repaint();
                    }
                }
                @Override public void mouseExited(MouseEvent e) {
                    if (hover != null) { hover = null; setCursor(Cursor.getDefaultCursor()); repaint(); }
                }
                @Override public void mouseClicked(MouseEvent e) {
                    Hit h = hitAt(e.getX(), e.getY());
                    if (h != null) jump(h.e, h.line);
                }
            };
            addMouseListener(m);
            addMouseMotionListener(m);
        }

        Hit hitAt(int x, int y) {
            for (Hit h : hits) if (h.r.contains(x, y)) return h;
            return null;
        }

        int layoutFor(int w) {
            width = w;
            height = draw(null);
            return height;
        }

        @Override public Dimension getPreferredSize() { return new Dimension(width, height); }
        @Override public Dimension getPreferredScrollableViewportSize() { return getPreferredSize(); }
        @Override public int getScrollableUnitIncrement(Rectangle r, int o, int d) { return 24; }
        @Override public int getScrollableBlockIncrement(Rectangle r, int o, int d) { return Math.max(60, r.height - 60); }
        @Override public boolean getScrollableTracksViewportWidth() { return true; }
        @Override public boolean getScrollableTracksViewportHeight() { return false; }

        @Override
        public void setBounds(int x, int y, int w, int h) {
            if (w != width && w > 200) {
                width = w;
                height = draw(null);
                SwingUtilities.invokeLater(new Runnable() { public void run() { revalidate(); } });
            }
            super.setBounds(x, y, w, h);
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            hints(g);
            draw(g);
            g.dispose();
        }

        /** מצייר (או רק מודד, כש-g == null) את כל הכרטיסים; מחזיר את הגובה הכולל */
        private int draw(Graphics2D g) {
            if (g != null) { hits.clear(); cards.clear(); }
            int y = 2, w = width - 4, x = 2;
            for (int i = 0; i < errs.size(); i++) {
                int h = card(g, errs.get(i), i + 1, x, y, w);
                if (g != null) cards.add(new Rectangle(x, y, w, h));
                y += h + 12;
            }
            if (hidden > 0) {
                String t = hidden == 1 ? "יש בקוד עוד שגיאה אחת, שכנראה נובעת מאלה. אחרי התיקון מריצים שוב — אם היא נשארת, היא תוצג כאן."
                        : "יש בקוד עוד " + hidden + " שגיאות, שכנראה נובעות מאלה. אחרי התיקון מריצים שוב — מה שנשאר יוצג כאן.";
                y += paragraph(g, t, fSmall, Theme.MUTED, x + w - 6, y, w - 12) + 10;
            }
            if (!notes.isEmpty()) {
                int nh = 12;
                for (String n : notes) nh += paragraph(null, n, fSmall, INK, 0, 0, w - 36) + 6;
                if (g != null) {
                    g.setColor(AMBER_BG);
                    g.fillRoundRect(x, y, w, nh, 12, 12);
                    g.setColor(AMBER_LINE);
                    g.drawRoundRect(x, y, w - 1, nh - 1, 12, 12);
                }
                int ny = y + 8;
                for (String n : notes) ny += paragraph(g, n, fSmall, INK, x + w - 18, ny, w - 36) + 6;
                y += nh + 12;
            }
            return y + 4;
        }

        /** כרטיס של שגיאה אחת. מחזיר את הגובה */
        private int card(Graphics2D g, Err e, int number, int x, int y, int w) {
            int pad = 16, right = x + w - pad, inner = w - 2 * pad;
            // מודדים קודם (כדי לצייר את הרקע)
            int h = measureOrDraw(null, e, number, x, y, w);
            if (g != null) {
                g.setColor(Color.WHITE);
                g.fillRoundRect(x, y, w, h, 14, 14);
                g.setColor(Theme.BORDER);
                g.setStroke(new BasicStroke(1f));
                g.drawRoundRect(x, y, w - 1, h - 1, 14, 14);
                // פס אדום בצד ימין
                Shape clip = g.getClip();
                g.clipRect(x + w - 6, y, 6, h);
                g.setColor(RED);
                g.fillRoundRect(x + w - 14, y, 14, h, 14, 14);
                g.setClip(clip);
                measureOrDraw(g, e, number, x, y, w);
            }
            return h;
        }

        private int measureOrDraw(Graphics2D g, Err e, int number, int x, int y, int w) {
            int pad = 18, right = x + w - pad - 4, inner = w - 2 * pad - 4;
            int ty = y + 14;
            // "1" בעיגול + "Program.cs · שורה 12"
            String where = e.file().isEmpty() ? "" : "‪" + e.file() + "‬" + (e.line > 0 ? "  ·  שורה " + e.line : "");
            if (errs.size() > 1 || !where.isEmpty()) {
                int bx = right;
                if (errs.size() > 1) {
                    if (g != null) {
                        g.setColor(RED);
                        g.fillOval(right - 22, ty, 22, 22);
                        g.setColor(Color.WHITE);
                        g.setFont(fSmallBold);
                        FontMetrics fm = g.getFontMetrics();
                        String s = String.valueOf(number);
                        g.drawString(s, right - 11 - fm.stringWidth(s) / 2f, ty + 11 + (fm.getAscent() - fm.getDescent()) / 2f);
                    }
                    bx = right - 30;
                }
                if (!where.isEmpty()) paragraph(g, where, fHead, RED, bx, ty + 1, inner - 40);
                ty += 30;
            }
            // ההסבר
            String he = e.he.isEmpty() ? (e.msg.isEmpty() ? "שגיאה בקוד." : "שגיאת קומפילציה — ההודעה של המהדר למטה.") : e.he;
            ty += paragraph(g, he, fText, INK, right, ty, inner) + 8;
            // הקוד: השורות שמסביב לשגיאה (ולשורה הקשורה), עם סימון
            if (!e.src.isEmpty() && e.line > 0) {
                ty += code(g, e, x + pad, ty, inner) + 8;
            }
            // ההודעה המקורית
            if (!e.msg.isEmpty()) {
                String m = (e.id.isEmpty() ? "" : e.id + ": ") + e.msg;
                if (g != null) {
                    g.setFont(fMonoSmall);
                    g.setColor(Theme.MUTED);
                    FontMetrics fm = g.getFontMetrics();
                    String shown = m;
                    while (shown.length() > 20 && fm.stringWidth(shown) > inner) shown = shown.substring(0, shown.length() - 8) + "…";
                    g.drawString(shown, x + pad, ty + fm.getAscent());
                }
                ty += 20;
            }
            // "מעבר לשורה"
            if (canJump() && !e.path.isEmpty()) {
                String label = statusFor == e && status != null ? status : "מעבר לשורה" + (e.line > 0 ? " " + e.line : "") + " ב-" + editorName();
                FontRenderContext frc = g != null ? g.getFontRenderContext() : new FontRenderContext(null, true, true);
                TextLayout tl = new TextLayout(label, fSmallBold, frc);
                int bw = (int) Math.ceil(tl.getAdvance()) + 28, bh = 28;
                Rectangle r = new Rectangle(x + pad, ty + 2, bw, bh);
                if (g != null) {
                    boolean over = hover != null && hover.e == e;
                    g.setColor(busy == e ? Theme.MUTED : over ? Theme.ACCENT_DARK : Theme.ACCENT);
                    g.fillRoundRect(r.x, r.y, r.width, r.height, 10, 10);
                    g.setColor(Color.WHITE);
                    tl.draw(g, r.x + (r.width - tl.getAdvance()) / 2f, r.y + (bh + tl.getAscent() - tl.getDescent()) / 2f);
                    hits.add(new Hit(r, e, e.line));
                }
                ty += bh + 6;
            }
            return ty + 10 - y;
        }

        /** קטע הקוד של שגיאה: מספרי שורות, השורה של השגיאה על רקע אדום עם קו גלי מתחת למקום, והשורה הקשורה על רקע צהוב */
        private int code(Graphics2D g, Err e, int x, int y, int w) {
            FontMetrics fm = getFontMetrics(fMono);
            int lh = fm.getHeight() + 3, cw = fm.charWidth('0');
            int maxNo = 0;
            for (int[] n : e.srcNo) maxNo = Math.max(maxNo, n[0]);
            int gutter = cw * Math.max(2, String.valueOf(maxNo).length()) + 18;
            int rows = 0, prev = -1;
            boolean refInside = false;
            for (int[] n : e.srcNo) {
                if (prev >= 0 && n[0] != prev + 1) rows++;   // רווח בין שני קטעים
                rows++;
                prev = n[0];
                if (n[0] == e.refLine) refInside = true;
            }
            int labelH = refInside && !e.refLabel.isEmpty() ? 0 : 0;
            int h = rows * lh + 10 + labelH;
            if (g == null) return h;
            g.setColor(CODE_BG);
            g.fillRoundRect(x, y, w, h, 10, 10);
            g.setColor(Theme.BORDER);
            g.drawRoundRect(x, y, w - 1, h - 1, 10, 10);
            Shape clip = g.getClip();
            g.clipRect(x + 1, y + 1, w - 2, h - 2);
            int ly = y + 5;
            prev = -1;
            // ההזחה המשותפת — מורידים אותה, כדי שהקוד לא יברח ימינה
            int common = Integer.MAX_VALUE;
            for (String s : e.src) {
                if (s.trim().isEmpty()) continue;
                int k = 0;
                while (k < s.length() && s.charAt(k) == ' ') k++;
                common = Math.min(common, k);
            }
            if (common == Integer.MAX_VALUE) common = 0;
            for (int i = 0; i < e.src.size(); i++) {
                int no = e.srcNo.get(i)[0];
                if (prev >= 0 && no != prev + 1) {
                    g.setColor(Theme.MUTED);
                    g.setFont(fMonoSmall);
                    g.drawString("⋮", x + gutter / 2 - 3, ly + lh - 8);
                    ly += lh;
                }
                prev = no;
                String full = e.src.get(i);
                String s = full.length() >= common ? full.substring(common) : full.trim();
                boolean err = no == e.line, ref = no == e.refLine && !err;
                if (err || ref) {
                    g.setColor(err ? RED_BG : AMBER_BG);
                    g.fillRect(x + 1, ly, w - 2, lh);
                }
                g.setFont(fMono);
                g.setColor(err ? RED : Theme.MUTED);
                String ns = String.valueOf(no);
                g.drawString(ns, x + gutter - 10 - fm.stringWidth(ns), ly + fm.getAscent() + 1);
                int cx = x + gutter;
                drawCode(g, s, cx, ly + fm.getAscent() + 1);
                if (err && e.col > 0) {
                    int from = Math.max(0, e.col - 1 - common), to = e.endCol > e.col ? e.endCol - 1 - common : from + 1;
                    from = Math.min(from, s.length());
                    to = Math.max(from + 1, Math.min(to, Math.max(s.length(), from + 1)));
                    int sx = cx + fm.stringWidth(pad(s, from).substring(0, from)), ex = sx + Math.max(cw, (to - from) * cw);
                    squiggle(g, sx, ex, ly + fm.getAscent() + 4);
                }
                if (ref && !e.refLabel.isEmpty()) {
                    // התווית של השורה הקשורה — בקצה הימני של השורה
                    TextLayout tl = new TextLayout(e.refLabel, fSmallBold, g.getFontRenderContext());
                    int tw = (int) Math.ceil(tl.getAdvance());
                    int lx = x + w - tw - 14;
                    if (lx > cx + fm.stringWidth(s) + 12) {
                        g.setColor(new Color(0x8A5A00));
                        tl.draw(g, lx, ly + (lh + tl.getAscent() - tl.getDescent()) / 2f);
                    }
                }
                ly += lh;
            }
            g.setClip(clip);
            g.setColor(Theme.BORDER);
            g.drawLine(x + gutter - 6, y + 1, x + gutter - 6, y + h - 2);
            return h;
        }

        private String pad(String s, int n) {
            StringBuilder b = new StringBuilder(s);
            while (b.length() < n) b.append(' ');
            return b.toString();
        }

        private void drawCode(Graphics2D g, String s, int x, int base) {
            FontMetrics fm = g.getFontMetrics(fMono);
            g.setFont(fMono);
            int pos = 0, cx = x;
            List<int[]> toks;
            try {
                toks = Syntax.tokens(s);
            } catch (RuntimeException ex) {
                toks = new ArrayList<int[]>();
            }
            for (int[] t : toks) {
                if (t[0] > pos) {
                    g.setColor(INK);
                    String p = s.substring(pos, t[0]);
                    g.drawString(p, cx, base);
                    cx += fm.stringWidth(p);
                }
                if (t[1] <= t[0] || t[1] > s.length()) continue;
                g.setColor(Syntax.color(t[2]));
                String p = s.substring(t[0], t[1]);
                g.drawString(p, cx, base);
                cx += fm.stringWidth(p);
                pos = t[1];
            }
            if (pos < s.length()) {
                g.setColor(INK);
                g.drawString(s.substring(pos), cx, base);
            }
        }

        private void squiggle(Graphics2D g, int x1, int x2, int y) {
            g.setColor(RED);
            g.setStroke(new BasicStroke(1.6f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
            Path2D.Double p = new Path2D.Double();
            p.moveTo(x1, y);
            boolean up = true;
            for (int x = x1; x < x2; x += 4) {
                p.quadTo(x + 2, y + (up ? -3 : 3), Math.min(x + 4, x2), y);
                up = !up;
            }
            g.draw(p);
        }
    }

    // ------------------------------------------------------------ מעבר לשורה

    private boolean canJump() {
        if (System.getProperty("dsviz.errorsJumpLog") != null) return true;
        if (editor.equals("vscode")) return true;
        return editor.equals("vs") && System.getProperty("os.name", "").startsWith("Windows");
    }

    private String editorName() {
        return editor.equals("vscode") ? "VS Code" : "Visual Studio";
    }

    private void jump(final Err e, final int line) {
        if (list.busy != null) return;
        list.busy = e;
        list.statusFor = e;
        list.status = "עוברים לשורה...";
        list.repaint();
        new Thread(new Runnable() {
            public void run() {
                boolean ok;
                try {
                    ok = doJump(e.path, Math.max(1, line), Math.max(1, e.col));
                } catch (Exception ex) {
                    ok = false;
                }
                final boolean done = ok;
                SwingUtilities.invokeLater(new Runnable() {
                    public void run() {
                        list.busy = null;
                        list.status = done ? null : "לא הצלחתי לעבור — פותחים את " + e.file() + ", שורה " + line;
                        list.repaint();
                    }
                });
            }
        }, "dsviz-jump").start();
    }

    /** מוצאים את Visual Studio (לפי מזהה התהליך; אחרת זה שהקובץ שייך לפתרון שלו; אחרת היחיד שפתוח), פותחים בו את הקובץ בשורה, ומביאים אותו קדימה */
    private static final String VS_SCRIPT = "$ErrorActionPreference='Stop'; "
            + "Add-Type -TypeDefinition 'using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Runtime.InteropServices.ComTypes; "
            + "public static class DsRotE { "
            + "[DllImport(\"ole32.dll\")] static extern int GetRunningObjectTable(int r, out IRunningObjectTable t); "
            + "[DllImport(\"ole32.dll\")] static extern int CreateBindCtx(int r, out IBindCtx c); "
            + "[DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h); "
            + "[DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int c); "
            + "[DllImport(\"user32.dll\")] public static extern bool IsIconic(IntPtr h); "
            + "public static List<object[]> Dtes() { List<object[]> res = new List<object[]>(); IRunningObjectTable rot; "
            + "if (GetRunningObjectTable(0, out rot) != 0) return res; IEnumMoniker en; rot.EnumRunning(out en); en.Reset(); IMoniker[] m = new IMoniker[1]; "
            + "while (en.Next(1, m, IntPtr.Zero) == 0) { IBindCtx c; CreateBindCtx(0, out c); string n; m[0].GetDisplayName(c, null, out n); "
            + "if (n != null && n.StartsWith(\"!VisualStudio.DTE\")) { object o; if (rot.GetObject(m[0], out o) == 0 && o != null) res.Add(new object[] { n, o }); } } return res; } }'; "
            + "$file=[IO.Path]::GetFullPath($env:DSVIZ_FILE); $vspid=$env:DSVIZ_VS_PID; $d=$null; "
            + "for($i=0; $i -lt 4 -and -not $d; $i++){ $all=@([DsRotE]::Dtes()); if($all.Count -eq 0){ break }; "
            + "if($vspid -and $vspid -ne '0'){ foreach($p in $all){ if($p[0].EndsWith(':' + $vspid)){ $d=$p[1]; break } } }; "
            + "if(-not $d){ foreach($p in $all){ try { if($p[1].Solution.FindProjectItem($file)){ $d=$p[1]; break } } catch {} } }; "
            + "if(-not $d){ foreach($p in $all){ try { foreach($doc in $p[1].Documents){ if([IO.Path]::GetFullPath($doc.FullName) -eq $file){ $d=$p[1]; break } } } catch {}; if($d){ break } } }; "
            + "if(-not $d -and $all.Count -eq 1){ $d=$all[0][1] }; "
            + "if(-not $d){ Start-Sleep -Milliseconds 700 } }; "
            + "if(-not $d){ Write-Output 'NO-VS'; exit 3 }; "
            + "for($i=0; $i -lt 8; $i++){ try { $null=$d.ItemOperations.OpenFile($file); "
            + "try { $d.ActiveDocument.Selection.MoveToLineAndOffset([int]$env:DSVIZ_LINE, [int]$env:DSVIZ_COL, $false) } catch { $d.ActiveDocument.Selection.GotoLine([int]$env:DSVIZ_LINE, $false) }; "
            + "try { $d.MainWindow.Activate() } catch {}; "
            + "try { $h=[IntPtr]([int64]$d.MainWindow.HWnd); if([DsRotE]::IsIconic($h)){ $null=[DsRotE]::ShowWindow($h, 9) }; $null=[DsRotE]::SetForegroundWindow($h) } catch {}; "
            + "Write-Output 'OK jump'; exit 0 } catch { Write-Output ('RETRY ' + $_); Start-Sleep -Milliseconds 900 } }; exit 4";

    private boolean doJump(String path, int line, int col) throws Exception {
        String log = System.getProperty("dsviz.errorsJumpLog");
        if (log != null) {   // בדיקות: רק רושמים לאן היינו עוברים
            Files.write(Paths.get(log), ("JUMP\t" + path + "\t" + line + "\t" + col + "\n").getBytes(StandardCharsets.UTF_8),
                    java.nio.file.StandardOpenOption.CREATE, java.nio.file.StandardOpenOption.APPEND);
            return true;
        }
        boolean win = System.getProperty("os.name", "").startsWith("Windows");
        ProcessBuilder pb;
        if (editor.equals("vscode")) {
            String target = path + ":" + line + ":" + col;
            pb = win ? new ProcessBuilder("cmd", "/c", "code", "-g", target) : new ProcessBuilder("code", "-g", target);
        } else {
            String enc = java.util.Base64.getEncoder().encodeToString(("$ProgressPreference='SilentlyContinue'; " + VS_SCRIPT).getBytes(StandardCharsets.UTF_16LE));
            pb = new ProcessBuilder("powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc);
            pb.environment().put("DSVIZ_FILE", path);
            pb.environment().put("DSVIZ_LINE", String.valueOf(line));
            pb.environment().put("DSVIZ_COL", String.valueOf(col));
            pb.environment().put("DSVIZ_VS_PID", String.valueOf(editorPid));
        }
        File out = new File(System.getProperty("java.io.tmpdir"), "dsviz-errors-jump.txt");
        pb.redirectErrorStream(true).redirectOutput(out);
        Process p = pb.start();
        p.getOutputStream().close();
        if (!p.waitFor(40, java.util.concurrent.TimeUnit.SECONDS)) {
            p.destroyForcibly();
            return false;
        }
        return p.exitValue() == 0;
    }

    // ------------------------------------------------------------ דיווח על הבעיה

    /** מה שנשלח בדיווח: הכותרת, ולכל שגיאה — הקובץ, השורה, ההסבר וההודעה של המהדר (בלי שורות הקוד) */
    String reportText() {
        StringBuilder b = new StringBuilder(head).append('\n');
        for (Err e : errs) {
            b.append('\n').append(e.file()).append(e.line > 0 ? " שורה " + e.line : "").append(": ").append(e.he.replaceAll("[\u202A\u202C]", ""));
            if (!e.msg.isEmpty()) b.append("\n    ").append(e.id.isEmpty() ? "" : e.id + ": ").append(e.msg);
        }
        for (String n : notes) b.append("\n").append(n);
        if (hidden > 0) b.append("\n(ועוד ").append(hidden).append(" שגיאות שלא הוצגו)");
        return b.toString();
    }

    private void sendReport(final javax.swing.JLabel tip) {
        report.setEnabled(false);
        tip.setText("שולחים את הדיווח...");
        new Thread(new Runnable() {
            public void run() {
                boolean ok = false;
                try {
                    java.util.Map<String, Object> r = new java.util.LinkedHashMap<String, Object>();
                    r.put("kind", "visual-run");
                    r.put("auto", Boolean.FALSE);
                    String first = errs.isEmpty() ? "" : errs.get(0).he.replaceAll("[\u202A\u202C]", "").split("\n")[0];
                    r.put("title", head + (first.isEmpty() ? "" : ": " + (first.length() > 120 ? first.substring(0, 120) + "…" : first)));
                    r.put("message", reportText());
                    r.put("note", "");
                    r.put("app", editor.equals("vscode") ? "VS Code (C#)" : editor.equals("vs") ? "Visual Studio (C#)" : "dsviz-cs");
                    java.util.Map<String, Object> ctx = new java.util.LinkedHashMap<String, Object>();
                    ctx.put("file", errs.isEmpty() ? "" : errs.get(0).file());
                    ctx.put("source", "errors-window");
                    ctx.put("errors", String.valueOf(errs.size() + hidden));
                    r.put("context", ctx);
                    r.put("diag", diagnose(errs.isEmpty() ? "" : errs.get(0).path));
                    Class<?> reports = Class.forName("il.lamerhav.dsviz.Reports");
                    reports.getMethod("queue", java.util.Map.class).invoke(null, r);
                    ok = true;
                } catch (Throwable t) {
                    ok = false;
                }
                final boolean done = ok;
                SwingUtilities.invokeLater(new Runnable() {
                    public void run() {
                        tip.setText(done ? "תודה! הדיווח יישלח לצוות DSViz (בלי הקוד שלך). אם אין עכשיו אינטרנט — כשיהיה חיבור."
                                : "הדיווח לא נשמר. אפשר לשלוח צילום של החלון הזה.");
                        report.setEnabled(!done);
                    }
                });
            }
        }, "dsviz-report").start();
    }

    /** הבדיקה המעמיקה של ההתקנה (DSViz-Diagnose.bat, בשקט) — מצורפת לדיווח. רק ב-Windows; בלי הקובץ — ריק */
    private static String diagnose(String target) {
        if (!System.getProperty("os.name", "").startsWith("Windows")) return "";
        try {
            File jar = new File(ErrorsWindow.class.getProtectionDomain().getCodeSource().getLocation().toURI());
            File bat = new File(jar.getParentFile(), "DSViz-Diagnose.bat");
            if (!bat.isFile()) return "";
            File out = File.createTempFile("dsviz-diag-", ".txt");
            ProcessBuilder pb = new ProcessBuilder("cmd.exe", "/c", bat.getAbsolutePath());
            pb.environment().put("DSVIZ_DIAG_QUIET", "1");
            pb.environment().put("DSVIZ_DIAG_OUT", out.getAbsolutePath());
            if (target != null && !target.isEmpty()) pb.environment().put("DSVIZ_DIAG_TARGET", target);
            pb.redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.appendTo(new File(System.getProperty("java.io.tmpdir"), "dsviz-errors-jump.txt")));
            Process p = pb.start();
            p.getOutputStream().close();
            if (!p.waitFor(90, java.util.concurrent.TimeUnit.SECONDS)) p.destroyForcibly();
            String text = out.isFile() ? new String(Files.readAllBytes(out.toPath()), StandardCharsets.UTF_8) : "";
            out.delete();
            return text;
        } catch (Exception e) {
            return "(הבדיקה המעמיקה נכשלה: " + e + ")";
        }
    }

    // ------------------------------------------------------------ הרצה חדשה סוגרת את החלון

    private void watch(final File tokenFile) {
        token = "errors " + System.nanoTime();
        try {
            Files.write(tokenFile.toPath(), token.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            return;
        }
        Timer t = new Timer(500, new ActionListener() {
            public void actionPerformed(ActionEvent e) {
                try {
                    String now = new String(Files.readAllBytes(tokenFile.toPath()), StandardCharsets.UTF_8);
                    if (!now.equals(token)) {
                        dispose();
                        System.exit(0);
                    }
                } catch (IOException ignored) {
                    // הקובץ נמחק / נעול לרגע — ממשיכים
                }
            }
        });
        t.start();
    }

    // ------------------------------------------------------------ לבדיקות

    int cardCount() { return errs.size(); }
    Rectangle cardBounds(int i) { return i < list.cards.size() ? SwingUtilities.convertRectangle(list, list.cards.get(i), getContentPane()) : null; }
    Rectangle jumpBounds(int i) {
        for (Hit h : list.hits) if (h.e == errs.get(i)) return SwingUtilities.convertRectangle(list, h.r, this);
        return null;
    }
    JComponent listComponent() { return list; }
    JButton reportButton() { return report; }

    public static void main(final String[] a) throws Exception {
        if (a.length == 0) {
            System.err.println("שימוש: ErrorsWindow <קובץ השגיאות> [<קובץ הרצה אחרונה> [--delete]]");
            System.exit(2);
        }
        Syntax.csharp = true;
        Theme.install();
        final String file = a[0];
        SwingUtilities.invokeAndWait(new Runnable() {
            public void run() {
                try {
                    ErrorsWindow w = load(file);
                    if (a.length > 2 && a[2].equals("--delete")) new File(file).delete();
                    w.addWindowListener(new java.awt.event.WindowAdapter() {
                        @Override public void windowClosed(java.awt.event.WindowEvent e) { System.exit(0); }
                    });
                    if (a.length > 1) w.watch(new File(a[1]));
                    w.setVisible(true);
                    w.toFront();
                    w.list.setFocusable(true);
                    w.list.requestFocusInWindow();   // Enter / Esc מגיעים לחלון (ולא לכפתור)
                    w.setAlwaysOnTop(true);    // קופץ מעל Visual Studio (שבו לחצו על הכפתור)...
                    w.setAlwaysOnTop(false);   // ...אבל לא נשאר מעליו כשחוזרים לתקן
                } catch (IOException e) {
                    System.err.println("ErrorsWindow: " + e);
                    System.exit(1);
                }
            }
        });
    }
}
