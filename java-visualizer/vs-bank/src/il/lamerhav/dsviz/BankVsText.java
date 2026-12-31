package il.lamerhav.dsviz;

import java.awt.Color;
import java.awt.Dimension;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.Toolkit;
import java.awt.font.FontRenderContext;
import java.awt.font.TextAttribute;
import java.awt.font.TextLayout;
import java.awt.geom.RoundRectangle2D;
import java.text.AttributedString;
import java.util.Map;

import javax.accessibility.AccessibleContext;
import javax.accessibility.AccessibleRole;
import javax.swing.JComponent;
import javax.swing.text.StyleContext;

import unit4.collectionsLib.Theme;

/**
 * הנוסח של פתיחה או של סעיף, מיושר לשני הצדדים (Visual Studio, IntelliJ, VS Code): BankText קובע מה כל שורה ואיפה כל מילה, וכאן רק
 * הגופנים והציור. הרוחב — של החלון, והגובה — לפיו; אחרי הגדלה (Ctrl +) החלון נבנה מחדש, והגופנים כאן כבר בגודל החדש.
 */
final class BankVsText extends JComponent implements BankText.Fonts {
    static final Color EXAMPLE_BG = new Color(0xF4F7FE), EXAMPLE_BAR = new Color(0x9DBAF6), CODE_INK = new Color(0x1B3F7A);

    private final String text;
    private final Color color;
    private final int width;
    private final Font[] fonts = new Font[6];
    private final FontRenderContext frc;
    private final float line, codeLine, space, ascent;
    private BankText.Page page;
    private int pageWidth = -1;

    BankVsText(String text, int width, Color color) {
        this.text = text;
        this.width = Math.max(160, width);
        this.color = color;
        Font ui = RtlDialog.ui();
        float size = ui.getSize2D() + (float) Theme.zoom;   // נקודה אחת יותר מהטקסט של החלון — זה מה שקוראים כאן
        fonts[BankText.TEXT] = fonts[BankText.LTR] = font(ui.getFamily(), Font.PLAIN, size);
        fonts[BankText.BOLD] = font(ui.getFamily(), Font.BOLD, size);
        fonts[BankText.NOTE] = font(ui.getFamily(), Font.PLAIN, RtlDialog.small().getSize2D());
        String mono = RtlDialog.mono(12f).getFamily();
        fonts[BankText.CODE] = font(mono, Font.PLAIN, size - (float) Theme.zoom);
        fonts[BankText.CODE_BOLD] = font(mono, Font.BOLD, size - (float) Theme.zoom);
        setFont(fonts[BankText.TEXT]);
        FontMetrics fm = getFontMetrics(fonts[BankText.TEXT]), cm = getFontMetrics(fonts[BankText.CODE]);
        frc = new FontRenderContext(null, textHint(), RenderingHints.VALUE_FRACTIONALMETRICS_ON);
        ascent = fm.getAscent();
        line = Math.round((fm.getAscent() + fm.getDescent()) * 1.2f);
        codeLine = Math.round((cm.getAscent() + cm.getDescent()) * 1.2f);
        space = width(" ", BankText.TEXT, false);
        putClientProperty("dsviz.text", text);
        putClientProperty("dsviz.label", Boolean.TRUE);
        setAlignmentX(RIGHT_ALIGNMENT);
        height(this.width);
    }

    /** הגובה לפי הרוחב */
    private boolean height(int w) {
        Dimension d = new Dimension(width, (int) Math.ceil(page(w).height));
        if (d.equals(getPreferredSize())) return false;
        setPreferredSize(d);
        setMinimumSize(new Dimension(100, d.height));
        setMaximumSize(new Dimension(Integer.MAX_VALUE, d.height));
        return true;
    }

    /** הרוחב השתנה (החלון הורחב או הוצר) — השורות נחלקות מחדש, והגובה מתעדכן */
    @Override
    public void setBounds(int x, int y, int w, int h) {
        super.setBounds(x, y, w, h);
        if (w > 0 && height(w)) javax.swing.SwingUtilities.invokeLater(this::revalidate);
    }

    /** כמו JTextPane: גופן שמשלים לבד תווים שאין בו (≤, ², →) */
    private static Font font(String family, int style, float size) {
        return StyleContext.getDefaultStyleContext().getFont(family, style, Math.round(size)).deriveFont(size);
    }

    BankText.Page page(int w) {
        if (page == null || pageWidth != w) {
            page = BankText.layout(text, w, this);
            pageWidth = w;
        }
        return page;
    }

    String text() {
        return text;
    }

    /** ההחלקה של הטקסט — כמו בשאר החלון (ClearType כשהמחשב מוגדר כך) */
    private static Object textHint() {
        Object hints = Toolkit.getDefaultToolkit().getDesktopProperty("awt.font.desktophints");
        Object v = hints instanceof Map ? ((Map<?, ?>) hints).get(RenderingHints.KEY_TEXT_ANTIALIASING) : null;
        return v == null || v == RenderingHints.VALUE_TEXT_ANTIALIAS_OFF || v == RenderingHints.VALUE_TEXT_ANTIALIAS_DEFAULT ? RenderingHints.VALUE_TEXT_ANTIALIAS_ON : v;
    }

    private TextLayout layout(String s, int style, boolean ltr) {
        AttributedString a = new AttributedString(s);
        a.addAttribute(TextAttribute.FONT, fonts[style]);
        a.addAttribute(TextAttribute.RUN_DIRECTION, ltr ? TextAttribute.RUN_DIRECTION_LTR : TextAttribute.RUN_DIRECTION_RTL);
        return new TextLayout(a.getIterator(), frc);
    }

    // ------------------------------------------------------------------ BankText.Fonts

    @Override
    public float width(String s, int style, boolean ltr) {
        return s.isEmpty() ? 0 : layout(s, style, ltr).getAdvance();
    }

    @Override
    public float line() {
        return line;
    }

    @Override
    public float codeLine() {
        return codeLine;
    }

    @Override
    public float space() {
        return space;
    }

    // ------------------------------------------------------------------ ציור

    @Override
    protected void paintComponent(Graphics g0) {
        Graphics2D g = (Graphics2D) g0.create();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, textHint());
        g.setRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS, RenderingHints.VALUE_FRACTIONALMETRICS_ON);
        BankText.Page p = page(getWidth());
        for (BankText.Panel b : p.panels) {
            RoundRectangle2D r = new RoundRectangle2D.Float(b.x, b.y, b.w - 1, b.h - 1, 8, 8);
            g.setColor(b.example ? EXAMPLE_BG : RtlDialog.SUNK);
            g.fill(r);
            if (b.example) {
                g.setColor(EXAMPLE_BAR);
                g.fill(new RoundRectangle2D.Float(b.x + b.w - 4, b.y, 3, b.h - 1, 3, 3));
            }
        }
        java.awt.Rectangle clip = g.getClipBounds();
        for (BankText.Placed r : p.runs) {
            if (clip != null && (r.y > clip.y + clip.height || r.y + r.h < clip.y)) continue;
            float h = getFontMetrics(fonts[r.run.style]).getAscent() + getFontMetrics(fonts[r.run.style]).getDescent();
            boolean block = r.h == codeLine && r.h != line;
            g.setColor(block ? RtlDialog.INK : ink(r.run.style));
            // כל הקטעים בשורה על אותו קו בסיס (של גופן הטקסט), גם כשהגופן של הקוד קטן ממנו
            float base = block ? r.y + (r.h - h) / 2 + getFontMetrics(fonts[r.run.style]).getAscent()
                    : r.y + (r.h - ascent - getFontMetrics(fonts[BankText.TEXT]).getDescent()) / 2 + ascent;
            layout(r.run.text, r.run.style, r.run.ltr).draw(g, r.x, Math.round(base));
        }
        g.dispose();
    }

    private Color ink(int style) {
        switch (style) {
            case BankText.CODE: return CODE_INK;
            case BankText.BOLD: return RtlDialog.ACCENT_2;
            case BankText.CODE_BOLD: return RtlDialog.ACCENT_2;
            case BankText.NOTE: return RtlDialog.MUTED;
            default: return color;
        }
    }

    /** קורא מסך: הנוסח עצמו */
    @Override
    public AccessibleContext getAccessibleContext() {
        if (accessibleContext == null) {
            accessibleContext = new AccessibleJComponent() {
                @Override
                public AccessibleRole getAccessibleRole() {
                    return AccessibleRole.LABEL;
                }

                @Override
                public String getAccessibleName() {
                    return text;
                }
            };
        }
        return accessibleContext;
    }
}
