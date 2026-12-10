package unit4.collectionsLib;

import java.awt.AlphaComposite;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Composite;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.GradientPaint;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.GraphicsConfiguration;
import java.awt.Image;
import java.awt.LinearGradientPaint;
import java.awt.MultipleGradientPaint;
import java.awt.Paint;
import java.awt.Polygon;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.Shape;
import java.awt.Stroke;
import java.awt.font.FontRenderContext;
import java.awt.font.GlyphVector;
import java.awt.font.TextLayout;
import java.awt.geom.AffineTransform;
import java.awt.geom.Arc2D;
import java.awt.geom.Area;
import java.awt.geom.Ellipse2D;
import java.awt.geom.Line2D;
import java.awt.geom.NoninvertibleTransformException;
import java.awt.geom.PathIterator;
import java.awt.geom.Point2D;
import java.awt.geom.Rectangle2D;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import java.awt.image.BufferedImageOp;
import java.awt.image.ImageObserver;
import java.awt.image.RenderedImage;
import java.awt.image.renderable.RenderableImage;
import java.text.AttributedCharacterIterator;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;

/**
 * Graphics2D שכותב SVG במקום לצייר על המסך — כדי שהחלון של ההרצה הוויזואלית יצייר את עצמו (אותו קוד ציור בדיוק) לתוך קובץ
 * הסרטון (SvgVideo). כל פעולת ציור הופכת לאלמנט אחד בקואורדינטות של הקובץ (עם הטרנספורמציה והחיתוך שלה), והאלמנטים של כל
 * תמונה ("פריים") נאספים ברשימה — כך שאלמנט שחוזר בכמה פריימים (שורות הקוד, המסגרות) נשמר בקובץ פעם אחת בלבד.
 *
 * טקסט: כל אות היא צורה (path) שמוגדרת פעם אחת ב-defs, והטקסט עצמו הוא שורה של הפניות אליה — אותו מראה בדיוק כמו בחלון
 * (אותו גופן, אותו סדר מימין לשמאל, אותם מרווחים) בלי לדרוש שהגופן יהיה מותקן במחשב שפותח את הקובץ.
 */
final class SvgGraphics extends Graphics2D {

    /** ההגדרות המשותפות לכל הפריימים: אותיות, אזורי חיתוך, מעברי צבע ותמונות — כל אחד פעם אחת */
    static final class Defs {
        final StringBuilder out = new StringBuilder();
        private final Map<String, String> glyphs = new HashMap<String, String>();
        private final Map<String, String> texts = new HashMap<String, String>();
        private final Map<String, String> clips = new HashMap<String, String>();
        private final Map<String, String> grads = new HashMap<String, String>();
        private final Map<String, String> images = new HashMap<String, String>();
        private final Map<Image, String> imageIds = new IdentityHashMap<Image, String>();
        private int next;

        String id(String prefix) {
            return prefix + Integer.toString(next++, 36);
        }
    }

    private static final BufferedImage SCRATCH = new BufferedImage(1, 1, BufferedImage.TYPE_INT_ARGB);

    private final Defs defs;
    private final List<String> out;
    private AffineTransform tx;
    /** אזור החיתוך בקואורדינטות של הקובץ (null = בלי חיתוך) */
    private Shape clip;
    private Color color = Color.BLACK, background = Color.WHITE;
    private Paint paint = Color.BLACK;
    private Font font = new Font(Font.DIALOG, Font.PLAIN, 12);
    private Stroke stroke = new BasicStroke(1f);
    private Composite composite = AlphaComposite.SrcOver;
    private final RenderingHints hints;

    SvgGraphics(Defs defs, List<String> out, int width, int height) {
        this.defs = defs;
        this.out = out;
        this.tx = new AffineTransform();
        this.clip = new Rectangle2D.Double(0, 0, width, height);
        this.hints = new RenderingHints(null);
        hints.put(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        hints.put(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
    }

    private SvgGraphics(SvgGraphics o) {
        defs = o.defs;
        out = o.out;
        tx = new AffineTransform(o.tx);
        clip = o.clip;
        color = o.color;
        background = o.background;
        paint = o.paint;
        font = o.font;
        stroke = o.stroke;
        composite = o.composite;
        hints = (RenderingHints) o.hints.clone();
    }

    // ------------------------------------------------------------ מספרים וצבעים

    static String num(double v) {
        long r = Math.round(v * 100);
        if (r == 0) return "0";
        StringBuilder b = new StringBuilder();
        if (r < 0) { b.append('-'); r = -r; }
        b.append(r / 100);
        long f = r % 100;
        if (f != 0) {
            b.append('.');
            if (f < 10) b.append('0').append(f);
            else if (f % 10 == 0) b.append(f / 10);
            else b.append(f);
        }
        return b.toString();
    }

    private static String hex(Color c) {
        String h = Integer.toHexString(c.getRGB() & 0xFFFFFF);
        while (h.length() < 6) h = "0" + h;
        return "#" + h;
    }

    private float alpha() {
        return composite instanceof AlphaComposite ? ((AlphaComposite) composite).getAlpha() : 1f;
    }

    /** fill="..." (או stroke) עם השקיפות; null = אין מה לצייר (שקוף לגמרי) */
    private String paintAttr(String what) {
        float a = alpha();
        Paint p = paint;
        if (p instanceof Color || p == null) {
            Color c = p == null ? color : (Color) p;
            double op = c.getAlpha() / 255.0 * a;
            if (op <= 0.002) return null;
            return " " + what + "=\"" + hex(c) + "\"" + (op < 0.998 ? " " + what + "-opacity=\"" + num(op) + "\"" : "");
        }
        String g = gradient(p);
        if (g == null) return " " + what + "=\"" + hex(color) + "\"";
        return " " + what + "=\"url(#" + g + ")\"" + (a < 0.998 ? " " + what + "-opacity=\"" + num(a) + "\"" : "");
    }

    private String gradient(Paint p) {
        StringBuilder b = new StringBuilder();
        Point2D s, e;
        float[] fr;
        Color[] cs;
        if (p instanceof GradientPaint) {
            GradientPaint g = (GradientPaint) p;
            s = g.getPoint1();
            e = g.getPoint2();
            fr = new float[] { 0f, 1f };
            cs = new Color[] { g.getColor1(), g.getColor2() };
        } else if (p instanceof LinearGradientPaint) {
            LinearGradientPaint g = (LinearGradientPaint) p;
            s = g.getStartPoint();
            e = g.getEndPoint();
            fr = g.getFractions();
            cs = g.getColors();
        } else if (p instanceof MultipleGradientPaint) {   // עיגולי צבע (RadialGradientPaint) — הצבע האמצעי
            Color[] all = ((MultipleGradientPaint) p).getColors();
            color = all[all.length / 2];
            return null;
        } else {
            return null;
        }
        Point2D a = tx.transform(s, null), z = tx.transform(e, null);
        b.append("<linearGradient gradientUnits=\"userSpaceOnUse\" x1=\"").append(num(a.getX())).append("\" y1=\"").append(num(a.getY()))
                .append("\" x2=\"").append(num(z.getX())).append("\" y2=\"").append(num(z.getY())).append("\">");
        for (int i = 0; i < fr.length; i++) {
            b.append("<stop offset=\"").append(num(fr[i])).append("\" stop-color=\"").append(hex(cs[i])).append('"');
            if (cs[i].getAlpha() < 255) b.append(" stop-opacity=\"").append(num(cs[i].getAlpha() / 255.0)).append('"');
            b.append("/>");
        }
        b.append("</linearGradient>");
        String key = b.toString();
        String id = defs.grads.get(key);
        if (id == null) {
            id = defs.id("l");
            defs.grads.put(key, id);
            defs.out.append(key.replaceFirst("<linearGradient ", "<linearGradient id=\"" + id + "\" ")).append('\n');
        }
        return id;
    }

    // ------------------------------------------------------------ צורות

    private static String path(Shape s) {
        StringBuilder b = new StringBuilder();
        double[] c = new double[6];
        for (PathIterator it = s.getPathIterator(null); !it.isDone(); it.next()) {
            switch (it.currentSegment(c)) {
                case PathIterator.SEG_MOVETO: b.append('M').append(num(c[0])).append(' ').append(num(c[1])); break;
                case PathIterator.SEG_LINETO: b.append('L').append(num(c[0])).append(' ').append(num(c[1])); break;
                case PathIterator.SEG_QUADTO: b.append('Q').append(num(c[0])).append(' ').append(num(c[1])).append(' ')
                        .append(num(c[2])).append(' ').append(num(c[3])); break;
                case PathIterator.SEG_CUBICTO: b.append('C').append(num(c[0])).append(' ').append(num(c[1])).append(' ')
                        .append(num(c[2])).append(' ').append(num(c[3])).append(' ').append(num(c[4])).append(' ').append(num(c[5])); break;
                default: b.append('Z');
            }
        }
        return b.toString();
    }

    private boolean simple() {   // רק הזזה והגדלה (בלי סיבוב) — אפשר לכתוב מלבנים וקווים כמו שהם
        int t = tx.getType();
        return (t & (AffineTransform.TYPE_GENERAL_ROTATION | AffineTransform.TYPE_QUADRANT_ROTATION | AffineTransform.TYPE_GENERAL_TRANSFORM)) == 0
                && tx.getScaleX() > 0 && tx.getScaleY() > 0;
    }

    /** מוסיף אלמנט — עם חיתוך רק אם הוא באמת חותך אותו; אלמנט שכולו מחוץ לאזור החיתוך לא נכתב בכלל */
    private void emit(String elem, Rectangle2D bounds) {
        if (clip != null && bounds != null) {
            Rectangle2D cb = clip.getBounds2D();
            if (!cb.intersects(bounds.getX() - 0.5, bounds.getY() - 0.5, bounds.getWidth() + 1, bounds.getHeight() + 1)) return;
            boolean inside = clip instanceof Rectangle2D ? cb.contains(bounds) : clip.contains(bounds);
            if (!inside) {
                out.add("<g clip-path=\"url(#" + clipId() + ")\">" + elem + "</g>");
                return;
            }
        }
        out.add(elem);
    }

    private String clipId() {
        String d;
        if (clip instanceof Rectangle2D) {
            Rectangle2D r = (Rectangle2D) clip;
            d = "<rect x=\"" + num(r.getX()) + "\" y=\"" + num(r.getY()) + "\" width=\"" + num(r.getWidth()) + "\" height=\"" + num(r.getHeight()) + "\"/>";
        } else {
            d = "<path d=\"" + path(clip) + "\"/>";
        }
        String id = defs.clips.get(d);
        if (id == null) {
            id = defs.id("c");
            defs.clips.put(d, id);
            defs.out.append("<clipPath id=\"").append(id).append("\">").append(d).append("</clipPath>\n");
        }
        return id;
    }

    @Override
    public void fill(Shape s) {
        String f = paintAttr("fill");
        if (f == null) return;
        if (s instanceof Rectangle2D && simple()) {
            Rectangle2D r = tx.createTransformedShape(s).getBounds2D();
            if (r.getWidth() <= 0 || r.getHeight() <= 0) return;
            emit("<rect x=\"" + num(r.getX()) + "\" y=\"" + num(r.getY()) + "\" width=\"" + num(r.getWidth()) + "\" height=\"" + num(r.getHeight()) + "\"" + f + "/>", r);
            return;
        }
        Shape d = tx.createTransformedShape(s);
        Rectangle2D b = d.getBounds2D();
        if (b.isEmpty() && b.getWidth() == 0 && b.getHeight() == 0) return;
        emit("<path d=\"" + path(d) + "\"" + f + "/>", b);
    }

    @Override
    public void draw(Shape s) {
        if (!(stroke instanceof BasicStroke) || !simple() || Math.abs(tx.getScaleX() - tx.getScaleY()) > 1e-6) {
            fill(stroke.createStrokedShape(s));
            return;
        }
        String f = paintAttr("stroke");
        if (f == null) return;
        BasicStroke bs = (BasicStroke) stroke;
        double sc = tx.getScaleX();
        double w = Math.max(bs.getLineWidth(), 0.01f) * sc;   // רוחב 0 ב-Java = הקו הדק ביותר
        if (bs.getLineWidth() == 0) w = 1;
        StringBuilder a = new StringBuilder(f);
        a.append(" fill=\"none\" stroke-width=\"").append(num(w)).append('"');
        if (bs.getEndCap() == BasicStroke.CAP_ROUND) a.append(" stroke-linecap=\"round\"");
        else if (bs.getEndCap() == BasicStroke.CAP_SQUARE) a.append(" stroke-linecap=\"square\"");
        if (bs.getLineJoin() == BasicStroke.JOIN_ROUND) a.append(" stroke-linejoin=\"round\"");
        else if (bs.getLineJoin() == BasicStroke.JOIN_BEVEL) a.append(" stroke-linejoin=\"bevel\"");
        else if (bs.getMiterLimit() != 4f) a.append(" stroke-miterlimit=\"").append(num(bs.getMiterLimit())).append('"');
        float[] dash = bs.getDashArray();
        if (dash != null && dash.length > 0) {
            a.append(" stroke-dasharray=\"");
            for (int i = 0; i < dash.length; i++) a.append(i > 0 ? " " : "").append(num(dash[i] * sc));
            a.append('"');
            if (bs.getDashPhase() != 0) a.append(" stroke-dashoffset=\"").append(num(bs.getDashPhase() * sc)).append('"');
        }
        Shape d = tx.createTransformedShape(s);
        Rectangle2D b = d.getBounds2D();
        double h = w / 2 + 1;
        b = new Rectangle2D.Double(b.getX() - h, b.getY() - h, b.getWidth() + 2 * h, b.getHeight() + 2 * h);
        String e;
        if (s instanceof Line2D) {
            Point2D p1 = tx.transform(((Line2D) s).getP1(), null), p2 = tx.transform(((Line2D) s).getP2(), null);
            e = "<line x1=\"" + num(p1.getX()) + "\" y1=\"" + num(p1.getY()) + "\" x2=\"" + num(p2.getX()) + "\" y2=\"" + num(p2.getY()) + "\"" + a + "/>";
        } else if (s instanceof Rectangle2D) {
            Rectangle2D r = d.getBounds2D();
            e = "<rect x=\"" + num(r.getX()) + "\" y=\"" + num(r.getY()) + "\" width=\"" + num(r.getWidth()) + "\" height=\"" + num(r.getHeight()) + "\"" + a + "/>";
        } else {
            e = "<path d=\"" + path(d) + "\"" + a + "/>";
        }
        emit(e, b);
    }

    // ------------------------------------------------------------ טקסט

    private static boolean rtlOrComplex(String s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= 0x0590 || (c >= 0x200E && c <= 0x202E)) return true;
        }
        return false;
    }

    @Override
    public void drawString(String s, float x, float y) {
        if (s == null || s.isEmpty()) return;
        if (rtlOrComplex(s) || font.hasLayoutAttributes()) {
            new TextLayout(s, font, getFontRenderContext()).draw(this, x, y);   // סדר מימין לשמאל, כמו בחלון — חוזר לכאן כ-GlyphVector
            return;
        }
        drawGlyphVector(font.createGlyphVector(getFontRenderContext(), s), x, y);
    }

    @Override
    public void drawString(String s, int x, int y) {
        drawString(s, (float) x, (float) y);
    }

    @Override
    public void drawString(AttributedCharacterIterator it, float x, float y) {
        if (it.getEndIndex() <= it.getBeginIndex()) return;
        new TextLayout(it, getFontRenderContext()).draw(this, x, y);
    }

    @Override
    public void drawString(AttributedCharacterIterator it, int x, int y) {
        drawString(it, (float) x, (float) y);
    }

    @Override
    public void drawChars(char[] data, int offset, int length, int x, int y) {
        drawString(new String(data, offset, length), x, y);
    }

    @Override
    public void drawGlyphVector(GlyphVector gv, float x, float y) {
        String f = paintAttr("fill");
        if (f == null) return;
        int n = gv.getNumGlyphs();
        if (n == 0) return;
        Font gf = gv.getFont();
        String fk = gf.getFontName() + "|" + gf.getStyle() + "|" + num(gf.getSize2D()) + "|" + gf.getTransform().hashCode() + "|";
        boolean plain = (tx.getType() & ~AffineTransform.TYPE_TRANSLATION) == 0;
        // האותיות במקומות שלהן ביחס לתחילת הטקסט — קבוצה אחת ב-defs לכל טקסט (אותה מילה במקום אחר / אחרי גלילה = אותה קבוצה)
        StringBuilder inner = new StringBuilder();
        for (int i = 0; i < n; i++) {
            Point2D p = gv.getGlyphPosition(i);
            String key = fk + gv.getGlyphCode(i) + (gv.getGlyphTransform(i) == null ? "" : "|" + gv.getGlyphTransform(i));
            String id = defs.glyphs.get(key);
            if (id == null) {
                Shape rel = AffineTransform.getTranslateInstance(-p.getX(), -p.getY()).createTransformedShape(gv.getGlyphOutline(i));
                if (rel.getBounds2D().isEmpty()) {
                    defs.glyphs.put(key, "");   // רווח
                    continue;
                }
                id = defs.id("g");
                defs.glyphs.put(key, id);
                defs.out.append("<path id=\"").append(id).append("\" d=\"").append(path(rel)).append("\"/>\n");
            }
            if (id.isEmpty()) continue;
            inner.append("<use xlink:href=\"#").append(id).append('"');
            if (Math.abs(p.getX()) >= 0.005) inner.append(" x=\"").append(num(p.getX())).append('"');
            if (Math.abs(p.getY()) >= 0.005) inner.append(" y=\"").append(num(p.getY())).append('"');
            inner.append("/>");
        }
        if (inner.length() == 0) return;
        String tk = inner.toString(), tid = defs.texts.get(tk);
        if (tid == null) {
            tid = defs.id("t");
            defs.texts.put(tk, tid);
            defs.out.append("<g id=\"").append(tid).append("\">").append(tk).append("</g>\n");
        }
        StringBuilder b = new StringBuilder();
        if (plain) {
            b.append("<use xlink:href=\"#").append(tid).append("\" x=\"").append(num(tx.getTranslateX() + x)).append("\" y=\"")
                    .append(num(tx.getTranslateY() + y)).append('"').append(f).append("/>");
        } else {
            double[] m = new double[6];
            tx.getMatrix(m);
            b.append("<g").append(f).append(" transform=\"matrix(").append(num(m[0])).append(' ').append(num(m[1])).append(' ').append(num(m[2])).append(' ')
                    .append(num(m[3])).append(' ').append(num(m[4])).append(' ').append(num(m[5])).append(")\"><use xlink:href=\"#").append(tid)
                    .append("\" x=\"").append(num(x)).append("\" y=\"").append(num(y)).append("\"/></g>");
        }
        Rectangle2D vb = gv.getVisualBounds();
        Rectangle2D bounds = tx.createTransformedShape(new Rectangle2D.Double(vb.getX() + x, vb.getY() + y, vb.getWidth(), vb.getHeight())).getBounds2D();
        emit(b.toString(), bounds);
    }

    // ------------------------------------------------------------ תמונות

    private String imageId(BufferedImage img) {
        String id = defs.imageIds.get(img);
        if (id != null) return id;
        java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
        try {
            javax.imageio.ImageIO.write(img, "png", bytes);
        } catch (java.io.IOException e) {
            return null;
        }
        String data = java.util.Base64.getEncoder().encodeToString(bytes.toByteArray());
        id = defs.images.get(data);
        if (id == null) {
            id = defs.id("i");
            defs.images.put(data, id);
            defs.out.append("<image id=\"").append(id).append("\" width=\"").append(img.getWidth()).append("\" height=\"").append(img.getHeight())
                    .append("\" xlink:href=\"data:image/png;base64,").append(data).append("\"/>\n");
        }
        defs.imageIds.put(img, id);
        return id;
    }

    private static BufferedImage buffered(Image img) {
        if (img instanceof BufferedImage) return (BufferedImage) img;
        int w = img.getWidth(null), h = img.getHeight(null);
        if (w <= 0 || h <= 0) return null;
        BufferedImage b = new BufferedImage(w, h, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = b.createGraphics();
        g.drawImage(img, 0, 0, null);
        g.dispose();
        return b;
    }

    /** התמונה img (בגודל הטבעי שלה) עם הטרנספורמציה at — בנוסף לזו של ה-Graphics */
    private boolean image(Image img0, AffineTransform at) {
        BufferedImage img = img0 == null ? null : buffered(img0);
        if (img == null) return true;
        String id = imageId(img);
        if (id == null) return true;
        AffineTransform t = new AffineTransform(tx);
        if (at != null) t.concatenate(at);
        double[] m = new double[6];
        t.getMatrix(m);
        float a = alpha();
        String e = "<use xlink:href=\"#" + id + "\" transform=\"matrix(" + num(m[0]) + " " + num(m[1]) + " " + num(m[2]) + " " + num(m[3]) + " "
                + num(m[4]) + " " + num(m[5]) + ")\"" + (a < 0.998 ? " opacity=\"" + num(a) + "\"" : "") + "/>";
        emit(e, t.createTransformedShape(new Rectangle2D.Double(0, 0, img.getWidth(), img.getHeight())).getBounds2D());
        return true;
    }

    @Override
    public boolean drawImage(Image img, AffineTransform xform, ImageObserver obs) {
        return image(img, xform);
    }

    @Override
    public void drawImage(BufferedImage img, BufferedImageOp op, int x, int y) {
        BufferedImage r = op == null ? img : op.filter(img, null);
        image(r, AffineTransform.getTranslateInstance(x + (op == null ? 0 : op.getBounds2D(img).getX()), y + (op == null ? 0 : op.getBounds2D(img).getY())));
    }

    @Override
    public void drawRenderedImage(RenderedImage img, AffineTransform xform) {
        if (img instanceof BufferedImage) image((BufferedImage) img, xform);
    }

    @Override
    public void drawRenderableImage(RenderableImage img, AffineTransform xform) {
        drawRenderedImage(img.createDefaultRendering(), xform);
    }

    @Override
    public boolean drawImage(Image img, int x, int y, ImageObserver observer) {
        return image(img, AffineTransform.getTranslateInstance(x, y));
    }

    @Override
    public boolean drawImage(Image img, int x, int y, int width, int height, ImageObserver observer) {
        BufferedImage b = img == null ? null : buffered(img);
        if (b == null) return true;
        AffineTransform at = AffineTransform.getTranslateInstance(x, y);
        at.scale(width / (double) b.getWidth(), height / (double) b.getHeight());
        return image(b, at);
    }

    @Override
    public boolean drawImage(Image img, int x, int y, Color bgcolor, ImageObserver observer) {
        return drawImage(img, x, y, observer);
    }

    @Override
    public boolean drawImage(Image img, int x, int y, int width, int height, Color bgcolor, ImageObserver observer) {
        return drawImage(img, x, y, width, height, observer);
    }

    @Override
    public boolean drawImage(Image img, int dx1, int dy1, int dx2, int dy2, int sx1, int sy1, int sx2, int sy2, ImageObserver observer) {
        BufferedImage b = img == null ? null : buffered(img);
        if (b == null) return true;
        int x0 = Math.max(0, Math.min(sx1, sx2)), y0 = Math.max(0, Math.min(sy1, sy2));
        int w = Math.min(b.getWidth(), Math.max(sx1, sx2)) - x0, h = Math.min(b.getHeight(), Math.max(sy1, sy2)) - y0;
        if (w <= 0 || h <= 0) return true;
        return drawImage(b.getSubimage(x0, y0, w, h), Math.min(dx1, dx2), Math.min(dy1, dy2), Math.abs(dx2 - dx1), Math.abs(dy2 - dy1), observer);
    }

    @Override
    public boolean drawImage(Image img, int dx1, int dy1, int dx2, int dy2, int sx1, int sy1, int sx2, int sy2, Color bgcolor, ImageObserver observer) {
        return drawImage(img, dx1, dy1, dx2, dy2, sx1, sy1, sx2, sy2, observer);
    }

    // ------------------------------------------------------------ מצב

    @Override
    public boolean hit(Rectangle rect, Shape s, boolean onStroke) {
        if (onStroke) s = stroke.createStrokedShape(s);
        return tx.createTransformedShape(s).intersects(rect);
    }

    @Override
    public GraphicsConfiguration getDeviceConfiguration() {
        Graphics2D g = SCRATCH.createGraphics();
        try {
            return g.getDeviceConfiguration();
        } finally {
            g.dispose();
        }
    }

    @Override public void setComposite(Composite comp) { if (comp != null) composite = comp; }

    @Override
    public void setPaint(Paint p) {
        if (p == null) return;
        paint = p;
        if (p instanceof Color) color = (Color) p;
    }

    @Override public void setStroke(Stroke s) { if (s != null) stroke = s; }
    @Override public void setRenderingHint(RenderingHints.Key k, Object v) { if (v == null) hints.remove(k); else hints.put(k, v); }
    @Override public Object getRenderingHint(RenderingHints.Key k) { return hints.get(k); }
    @Override public void setRenderingHints(Map<?, ?> m) { hints.clear(); hints.putAll(m); }
    @Override public void addRenderingHints(Map<?, ?> m) { hints.putAll(m); }
    @Override public RenderingHints getRenderingHints() { return (RenderingHints) hints.clone(); }
    @Override public void translate(int x, int y) { tx.translate(x, y); }
    @Override public void translate(double x, double y) { tx.translate(x, y); }
    @Override public void rotate(double t) { tx.rotate(t); }
    @Override public void rotate(double t, double x, double y) { tx.rotate(t, x, y); }
    @Override public void scale(double sx, double sy) { tx.scale(sx, sy); }
    @Override public void shear(double shx, double shy) { tx.shear(shx, shy); }
    @Override public void transform(AffineTransform t) { tx.concatenate(t); }
    @Override public void setTransform(AffineTransform t) { tx = new AffineTransform(t); }
    @Override public AffineTransform getTransform() { return new AffineTransform(tx); }
    @Override public Paint getPaint() { return paint; }
    @Override public Composite getComposite() { return composite; }
    @Override public void setBackground(Color c) { background = c; }
    @Override public Color getBackground() { return background; }
    @Override public Stroke getStroke() { return stroke; }

    @Override
    public FontRenderContext getFontRenderContext() {
        Object aa = hints.get(RenderingHints.KEY_TEXT_ANTIALIASING), fm = hints.get(RenderingHints.KEY_FRACTIONALMETRICS);
        return new FontRenderContext(null, aa == null ? RenderingHints.VALUE_TEXT_ANTIALIAS_DEFAULT : aa,
                fm == null ? RenderingHints.VALUE_FRACTIONALMETRICS_DEFAULT : fm);
    }

    @Override public Graphics create() { return new SvgGraphics(this); }
    @Override public Color getColor() { return color; }

    @Override
    public void setColor(Color c) {
        if (c == null) return;
        color = c;
        paint = c;
    }

    @Override public void setPaintMode() { composite = AlphaComposite.SrcOver; }
    @Override public void setXORMode(Color c) { }
    @Override public Font getFont() { return font; }
    @Override public void setFont(Font f) { if (f != null) font = f; }

    @Override
    public FontMetrics getFontMetrics(Font f) {
        Graphics2D g = SCRATCH.createGraphics();
        try {
            g.setRenderingHints(hints);
            return g.getFontMetrics(f);
        } finally {
            g.dispose();
        }
    }

    // ------------------------------------------------------------ חיתוך

    @Override
    public Shape getClip() {
        if (clip == null) return null;
        try {
            AffineTransform inv = tx.createInverse();
            if (clip instanceof Rectangle2D && simple()) return inv.createTransformedShape(clip).getBounds2D();
            return inv.createTransformedShape(clip);
        } catch (NoninvertibleTransformException e) {
            return null;
        }
    }

    @Override
    public Rectangle getClipBounds() {
        Shape c = getClip();
        return c == null ? null : c.getBounds();
    }

    @Override
    public void clip(Shape s) {
        if (s == null) { clip = null; return; }
        Shape d = tx.createTransformedShape(s);
        if (s instanceof Rectangle2D && simple()) d = d.getBounds2D();
        if (clip == null) { clip = d; return; }
        if (clip instanceof Rectangle2D && d instanceof Rectangle2D) {
            Rectangle2D r = ((Rectangle2D) clip).createIntersection((Rectangle2D) d);
            if (r.getWidth() < 0 || r.getHeight() < 0) r = new Rectangle2D.Double(r.getX(), r.getY(), 0, 0);
            clip = r;
            return;
        }
        Area a = new Area(clip);
        a.intersect(new Area(d));
        clip = a.isRectangular() ? a.getBounds2D() : a;
    }

    @Override public void clipRect(int x, int y, int w, int h) { clip(new Rectangle(x, y, w, h)); }

    @Override
    public void setClip(int x, int y, int w, int h) {
        setClip(new Rectangle(x, y, w, h));
    }

    @Override
    public void setClip(Shape s) {
        if (s == null) { clip = null; return; }
        Shape d = tx.createTransformedShape(s);
        clip = s instanceof Rectangle2D && simple() ? d.getBounds2D() : d;
    }

    // ------------------------------------------------------------ Graphics (הצורות הבסיסיות)

    @Override public void copyArea(int x, int y, int w, int h, int dx, int dy) { }
    @Override public void drawLine(int x1, int y1, int x2, int y2) { draw(new Line2D.Float(x1 + 0.5f, y1 + 0.5f, x2 + 0.5f, y2 + 0.5f)); }
    @Override public void fillRect(int x, int y, int w, int h) { if (w > 0 && h > 0) fill(new Rectangle(x, y, w, h)); }

    @Override
    public void clearRect(int x, int y, int w, int h) {
        Paint p = paint;
        Composite c = composite;
        setPaint(background);
        composite = AlphaComposite.SrcOver;
        fillRect(x, y, w, h);
        setPaint(p);
        composite = c;
    }

    @Override public void drawRect(int x, int y, int w, int h) { if (w >= 0 && h >= 0) draw(new Rectangle2D.Float(x + 0.5f, y + 0.5f, w, h)); }
    @Override public void drawRoundRect(int x, int y, int w, int h, int aw, int ah) { draw(new RoundRectangle2D.Float(x + 0.5f, y + 0.5f, w, h, aw, ah)); }
    @Override public void fillRoundRect(int x, int y, int w, int h, int aw, int ah) { fill(new RoundRectangle2D.Float(x, y, w, h, aw, ah)); }
    @Override public void drawOval(int x, int y, int w, int h) { draw(new Ellipse2D.Float(x + 0.5f, y + 0.5f, w, h)); }
    @Override public void fillOval(int x, int y, int w, int h) { fill(new Ellipse2D.Float(x, y, w, h)); }
    @Override public void drawArc(int x, int y, int w, int h, int s, int a) { draw(new Arc2D.Float(x + 0.5f, y + 0.5f, w, h, s, a, Arc2D.OPEN)); }
    @Override public void fillArc(int x, int y, int w, int h, int s, int a) { fill(new Arc2D.Float(x, y, w, h, s, a, Arc2D.PIE)); }

    @Override
    public void drawPolyline(int[] xs, int[] ys, int n) {
        if (n < 2) return;
        java.awt.geom.Path2D.Float p = new java.awt.geom.Path2D.Float();
        p.moveTo(xs[0] + 0.5f, ys[0] + 0.5f);
        for (int i = 1; i < n; i++) p.lineTo(xs[i] + 0.5f, ys[i] + 0.5f);
        draw(p);
    }

    @Override public void drawPolygon(int[] xs, int[] ys, int n) { draw(new Polygon(xs, ys, n)); }
    @Override public void fillPolygon(int[] xs, int[] ys, int n) { fill(new Polygon(xs, ys, n)); }
    @Override public void dispose() { }
}
