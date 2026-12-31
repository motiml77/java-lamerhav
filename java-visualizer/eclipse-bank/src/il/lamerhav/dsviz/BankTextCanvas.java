package il.lamerhav.dsviz;

import org.eclipse.swt.SWT;
import org.eclipse.swt.accessibility.ACC;
import org.eclipse.swt.accessibility.AccessibleAdapter;
import org.eclipse.swt.accessibility.AccessibleControlAdapter;
import org.eclipse.swt.accessibility.AccessibleControlEvent;
import org.eclipse.swt.accessibility.AccessibleEvent;
import org.eclipse.swt.graphics.Font;
import org.eclipse.swt.graphics.FontData;
import org.eclipse.swt.graphics.FontMetrics;
import org.eclipse.swt.graphics.GC;
import org.eclipse.swt.graphics.Point;
import org.eclipse.swt.graphics.TextLayout;
import org.eclipse.swt.widgets.Canvas;
import org.eclipse.swt.widgets.Composite;

/**
 * הנוסח של פתיחה או של סעיף, מיושר לשני הצדדים, ב-Eclipse ‏(SWT): BankText קובע מה כל שורה ואיפה כל מילה (אותו עימוד כמו ב-Visual Studio —
 * BankVsText), וכאן רק הגופנים והציור. החלון משנה רוחב — השורות נחלקות מחדש, והגובה לפיו (computeSize).
 */
final class BankTextCanvas extends Canvas implements BankText.Fonts {
    private static final int EXAMPLE_BG = 0xF4F7FE, EXAMPLE_BAR = 0x9DBAF6, CODE_BG = 0xF2F3F6, CODE_INK = 0x1B3F7A;

    final String text;
    private final int ink;
    private final Font[] fonts = new Font[6];
    private final int[] ascent = new int[6], height = new int[6];
    private final TextLayout measure;
    private final float line, codeLine, space;
    private BankText.Page page;
    private int pageWidth = -1;

    BankTextCanvas(Composite parent, String text, int ink) {
        super(parent, SWT.DOUBLE_BUFFERED | SWT.LEFT_TO_RIGHT | SWT.NO_FOCUS);   // המקומות כבר מחושבים מימין לשמאל — בלי שהחלון יהפוך אותם שוב
        this.text = text;
        this.ink = ink;
        fonts[BankText.TEXT] = fonts[BankText.LTR] = Look.font(getDisplay(), 1, SWT.NORMAL);   // נקודה אחת יותר מהטקסט של החלון — זה מה שקוראים כאן
        fonts[BankText.BOLD] = Look.font(getDisplay(), 1, SWT.BOLD);
        fonts[BankText.NOTE] = Look.font(getDisplay(), -1, SWT.NORMAL);
        fonts[BankText.CODE] = Look.mono(getDisplay(), 0);
        FontData fd = fonts[BankText.CODE].getFontData()[0];
        final Font bold = fonts[BankText.CODE_BOLD] = new Font(getDisplay(), fd.getName(), fd.getHeight(), SWT.BOLD);
        GC gc = new GC(this);
        for (int i = 0; i < fonts.length; i++) {
            gc.setFont(fonts[i]);
            FontMetrics m = gc.getFontMetrics();
            ascent[i] = m.getAscent() + m.getLeading();
            height[i] = m.getHeight();
        }
        gc.dispose();
        measure = new TextLayout(getDisplay());
        line = Math.round(height[BankText.TEXT] * 1.2f);
        codeLine = Math.round(height[BankText.CODE] * 1.2f);
        space = Math.max(3, width("\u05D0 \u05D0", BankText.TEXT, false) - 2 * width("\u05D0", BankText.TEXT, false));
        addDisposeListener(e -> {
            measure.dispose();
            bold.dispose();
        });
        addListener(SWT.Paint, e -> paint(e.gc));
        getAccessible().addAccessibleListener(new AccessibleAdapter() {   // קורא מסך: הנוסח עצמו
            @Override
            public void getName(AccessibleEvent e) {
                e.result = BankTextCanvas.this.text;
            }
        });
        getAccessible().addAccessibleControlListener(new AccessibleControlAdapter() {
            @Override
            public void getRole(AccessibleControlEvent e) {
                e.detail = ACC.ROLE_LABEL;
            }
        });
    }

    private BankText.Page page(int w) {
        if (page == null || pageWidth != w) {
            page = BankText.layout(text, w, this);
            pageWidth = w;
        }
        return page;
    }

    @Override
    public Point computeSize(int wHint, int hHint, boolean changed) {
        int w = wHint == SWT.DEFAULT ? 480 : Math.max(60, wHint);
        return new Point(wHint == SWT.DEFAULT ? w : wHint, hHint == SWT.DEFAULT ? (int) Math.ceil(page(w).height) : hHint);
    }

    // ------------------------------------------------------------------ BankText.Fonts

    /** הכיוון של כל קטע נקבע בהטבעה (כמו RtlText), ולא לפי האות הראשונה שלו */
    private static String directed(String s, boolean ltr) {
        return (ltr ? RtlText.LRE : RtlText.RLE) + s + RtlText.PDF;
    }

    @Override
    public float width(String s, int style, boolean ltr) {
        if (s.isEmpty()) return 0;
        measure.setFont(fonts[style]);
        measure.setText(directed(s, ltr));
        return measure.getBounds().width;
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

    private void paint(GC gc) {
        BankText.Page p = page(Math.max(60, getClientArea().width));
        gc.setAntialias(SWT.ON);
        gc.setTextAntialias(SWT.DEFAULT);
        for (BankText.Panel b : p.panels) {
            int x = Math.round(b.x), y = Math.round(b.y), w = Math.round(b.w), h = Math.round(b.h);
            gc.setBackground(Look.color(getDisplay(), b.example ? EXAMPLE_BG : CODE_BG));
            gc.fillRoundRectangle(x, y, w, h, 8, 8);
            if (b.example) {
                gc.setBackground(Look.color(getDisplay(), EXAMPLE_BAR));
                gc.fillRoundRectangle(x + w - 3, y, 3, h, 3, 3);
            }
        }
        org.eclipse.swt.graphics.Rectangle clip = gc.getClipping();
        TextLayout t = new TextLayout(getDisplay());
        for (BankText.Placed r : p.runs) {
            if (r.y > clip.y + clip.height || r.y + r.h < clip.y) continue;
            boolean block = r.h == codeLine && r.h != line;
            int f = r.run.style;
            // כל הקטעים בשורה על אותו קו בסיס (של גופן הטקסט), גם כשהגופן של הקוד קטן ממנו
            float base = block ? r.y + (r.h - height[f]) / 2 + ascent[f] : r.y + (r.h - height[BankText.TEXT]) / 2 + ascent[BankText.TEXT];
            t.setFont(fonts[f]);
            t.setText(directed(r.run.text, r.run.ltr));
            gc.setForeground(Look.color(getDisplay(), block ? Look.TEXT : color(f)));
            t.draw(gc, Math.round(r.x), Math.round(base) - t.getLineMetrics(0).getAscent() - t.getLineMetrics(0).getLeading());
        }
        t.dispose();
    }

    private int color(int style) {
        switch (style) {
            case BankText.CODE: return CODE_INK;
            case BankText.BOLD: case BankText.CODE_BOLD: return Look.ACCENT_DARK;
            case BankText.NOTE: return Look.MUTED;
            default: return ink;
        }
    }
}
