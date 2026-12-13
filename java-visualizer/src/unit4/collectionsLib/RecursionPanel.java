package unit4.collectionsLib;

import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Dimension;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.Shape;
import java.awt.geom.Path2D;
import java.awt.geom.RoundRectangle2D;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.swing.JPanel;
import javax.swing.SwingUtilities;

import unit4.collectionsLib.Model.Frame;
import unit4.collectionsLib.Model.Kind;
import unit4.collectionsLib.Model.Step;

/**
 * מעקב רקורסיה: כל קריאה לפעולה היא "מסך" (כרטיס) נפרד, במדרגות —
 * מה היא קיבלה, המשתנים שלה, השורות שבוצעו בה (תנאי if → true/false, קריאות, return → הערך),
 * ומה המצב שלה (פועלת / מחכה לתשובה / החזירה ערך).
 * חץ כחול למטה = קריאה לפעולה, חץ ירוק חזרה למעלה = הערך שהוחזר.
 */
final class RecursionPanel extends JPanel {

    /** שורה שבוצעה בתוך קריאה */
    static final class Entry {
        int line;
        String code;
        int depth;                                    // עומק הסקופ של השורה בקובץ (Scope) — להזחה בכרטיס: מה שבתוך if / לולאה מוזח פנימה
        Boolean cond;                                 // תנאי if / while: התוצאה (null = לא ידוע)
        String returned;                              // שורת return: הערך שהוחזר
        boolean returnedVoid;
        final List<Call> calls = new ArrayList<Call>();   // הקריאות שהשורה הזו פתחה
    }

    /** קריאה אחת לפעולה */
    static final class Call {
        int id;
        String method, cls;
        int depth;
        Call parent;
        final List<Call> children = new ArrayList<Call>();
        final List<Entry> trail = new ArrayList<Entry>();
        List<String[]> params;   // המשתנים בשורה הראשונה של הקריאה = מה שהיא קיבלה
        List<String[]> vars;     // המשתנים בצעד האחרון שלה
        int line = -1;
        boolean done;
        boolean viaReturn;       // הסתיימה בחזרה רגילה מהפעולה (צעד RETURN) — לא בחריגה ולא בסוף ההרצה
        String returned;         // null = void (או שעוד לא החזירה)
        int x, y, h;             // מיקום בציור
        boolean shown;           // main לא מוצג (הוא המעטפת), אלא אם ביקשו "גם main"
    }

    private static final int INDENT = 38, GAP = 22, PAD = 18, HEAD = 32, VARS = 22, ROW = 20, FOOT = 28, ARC = 14;
    private static final int MAX_TRAIL = 6;
    /**
     * רוחב הכרטיסים (אחד לכולם — כך המדרגות והחצים נשארים מסודרים): מספיק כדי שכל שורה תיראה שלמה, בלי "…" — בין MIN_W ל-MAX_W.
     * המשתמש יכול לגרור את השפה הימנית של כרטיס (userW; לחיצה כפולה — חזרה לרוחב האוטומטי)
     */
    static final int MIN_W = 300, MAX_W = 760, USER_MIN_W = 220, USER_MAX_W = 1400, TAG_MAX = 260;
    private int cardW = MIN_W, autoW = MIN_W, userW;
    /** כמה שורות מוצגות בכרטיס שהמשתמש שינה את הגובה שלו (גרירה של השפה התחתונה), לפי מספר הקריאה; בלי — MAX_TRAIL */
    private final java.util.Map<Integer, Integer> userRows = new java.util.HashMap<Integer, Integer>();
    /** מספר הצעדים שלפיו חושב autoW (מחשבים מחדש רק כשמגיעים צעדים חדשים) */
    private int autoSteps = -1;

    private static final Color ACTIVE = new Color(0x2F6FED), ACTIVE_BG = new Color(0xE8F0FE);
    private static final Color WAIT = new Color(0xA9B4C6), WAIT_BG = new Color(0xF3F5F9);
    private static final Color DONE = new Color(0x2E9E5B), DONE_BG = new Color(0xE3F5E9);
    private static final Color FALSE = new Color(0xD14343), CALL = new Color(0x6B87C9), CALL_BG = new Color(0xF0F4FD);
    private static final Color INK = new Color(0x1D2433), MUTED = new Color(0x6B7385), CUR_ROW = new Color(0xFFF0B3);

    private static final Pattern COND = Pattern.compile("^\\s*(?:\\}\\s*)?(?:else\\s+)?(?:if|while)\\s*\\(");

    private final Font mono = Theme.mono.deriveFont(12.5f), monoBold = Theme.mono.deriveFont(Font.BOLD, 13f);
    private final Font small = Theme.mono.deriveFont(11.5f), smallBold = Theme.mono.deriveFont(Font.BOLD, 11.5f);
    private final Font ui = Theme.font(Theme.family, Font.PLAIN, 12), uiBold = Theme.font(Theme.boldFamily, Theme.boldStyle, 13);

    private final List<Call> order = new ArrayList<Call>();   // לפי סדר הקריאות
    private List<Call> all = new ArrayList<Call>();            // כל הקריאות עד הצעד הנוכחי (גם main)
    private final List<Call> cards = new ArrayList<Call>();   // הכרטיסים שמצוירים (ברקורסיה כפולה — רק הדרך אל הקריאה הנוכחית)
    private final java.util.Set<Call> cardSet = new java.util.HashSet<Call>();   // אותם כרטיסים, לבדיקה מהירה
    /** המסגרת סביב הקריאה בכרטיס של הקורא, לכל קריאה שמצוירת: card() ממלאת בזמן הציור, והחצים (שמצוירים אחריה) מתחברים אליה */
    private final java.util.Map<Call, RoundRectangle2D.Double> frames = new java.util.HashMap<Call, RoundRectangle2D.Double>();
    private RecursionKind kind;
    /** הפס שמעל המעקב: איזו רקורסיה זו, הסבר קצר, ואיפה אנחנו עכשיו */
    final Banner banner = new Banner();
    /** עץ הקריאות (רקורסיה כפולה / מרובה) — מתחת לפס, קבוע (לא נגלל עם הכרטיסים) */
    final TreeView tree = new TreeView();
    private int treeH, treeW;
    private static final Color[] METHOD_COLORS = { new Color(0x2F6FED), new Color(0x7C3AED), new Color(0x0E9F9A), new Color(0xD97706) };
    private Call active;
    private boolean hideMain = true;
    private double zoom = 1;
    private int contentW, contentH;

    RecursionPanel() {
        setBackground(Color.WHITE);
        resizing();
    }

    /** true = בלי הכרטיס של main (בניית המבנים היא מעטפת) — המעקב מתחיל בפעולה שהתלמיד כתב */
    void setHideMain(boolean hide) {
        hideMain = hide;
    }

    /** האם בצעד הזה יש רקורסיה (אותה פעולה פעמיים במחסנית) */
    static boolean recursive(Step s) {
        for (int i = 0; i < s.calls.size(); i++)
            for (int j = i + 1; j < s.calls.size(); j++)
                if (s.calls.get(i).method.equals(s.calls.get(j).method)
                        && s.calls.get(i).className.equals(s.calls.get(j).className)) return true;
        return false;
    }

    // ------------------------------------------------------------ בניית עץ הקריאות

    /** בונה את עץ הקריאות מכל הצעדים עד הצעד הנוכחי */
    void setStep(int upTo) {
        order.clear();
        Call[] act = new Call[1];
        all = build(upTo, act);
        active = act[0];
        for (Call c : all) {
            c.shown = !(hideMain && c.depth == 0);
            if (c.shown) order.add(c);
        }
        kind = RecursionKind.of();
        int n = Recorder.stepCount();
        if (n != autoSteps) {
            autoSteps = n;
            autoW = neededWidth();
        }
        layoutCalls();
        banner.revalidate();
        banner.repaint();
        tree.revalidate();
        tree.repaint();
        revalidate();
        repaint();
        final Call a = active;
        if (a != null) {
            SwingUtilities.invokeLater(new Runnable() {
                public void run() {
                    scrollRectToVisible(new Rectangle((int) (a.x * zoom) - 10, (int) (a.y * zoom) - 30,
                            (int) (cardW * zoom) + 20, (int) (a.h * zoom) + 60));
                }
            });
        }
    }

    /** כל הקריאות (גם main) מהצעד הראשון עד upTo, לפי סדר הקריאות; active[0] = הקריאה של הצעד upTo */
    static List<Call> build(int upTo, Call[] active) {
        List<Call> res = new ArrayList<Call>();
        List<Call> stack = new ArrayList<Call>();
        int ids = 0;
        for (int i = 0; i <= upTo; i++) {
            Step s = Recorder.step(i);
            int d = s.calls.size();
            if (s.kind == Kind.END) {   // התוכנית הסתיימה — כל הקריאות שנשארו הסתיימו
                for (Call c : stack) c.done = true;
                stack.clear();
                continue;
            }
            if (d == 0) continue;
            // המחסנית של הצעד (מלמטה למעלה) מול הקריאות הפעילות שלנו
            int k = 0;
            while (k < stack.size() && k < d && s.calls.get(d - 1 - k).method.equals(stack.get(k).method)) k++;
            while (stack.size() > k) stack.remove(stack.size() - 1).done = true;   // יצאה בלי "חזרה" (חריגה; וב-C# — החלון של 60 המסגרות הפנימיות זז)
            while (stack.size() < d) {
                Frame f = s.calls.get(d - 1 - stack.size());
                Call c = new Call();
                c.id = ++ids;
                c.method = f.method;
                c.cls = f.className;
                c.depth = stack.size();
                c.parent = stack.isEmpty() ? null : stack.get(stack.size() - 1);
                if (c.parent != null) {
                    c.parent.children.add(c);
                    Entry at = last(c.parent);
                    if (at != null) at.calls.add(c);   // השורה בקורא שפתחה את הקריאה הזו
                }
                stack.add(c);
                res.add(c);
            }
            Call top = stack.get(stack.size() - 1);
            if (s.where != null) top.line = s.where.line;
            if (s.kind == Kind.LINE) {
                if (s.vars != null) {
                    if (top.params == null) top.params = s.vars;
                    top.vars = s.vars;
                }
                addLine(top, s.where);
            }
            if (i == upTo && active != null) active[0] = top;   // בצעד "חזרה" — הקריאה שמחזירה עכשיו
            if (s.kind == Kind.RETURN) {
                if (s.vars != null) top.vars = s.vars;
                top.done = true;
                top.viaReturn = true;
                top.returned = s.returned;
                Entry e = last(top);
                if (e != null && s.where != null && e.line == s.where.line) {
                    if (e.cond != null || COND.matcher(e.code).find()) e.cond = Boolean.TRUE;   // if (...) return x;
                    e.returned = s.returned;
                    e.returnedVoid = s.returned == null;
                }
                stack.remove(stack.size() - 1);
            }
        }
        return res;
    }

    private static Entry last(Call c) {
        return c.trail.isEmpty() ? null : c.trail.get(c.trail.size() - 1);
    }

    /** שורה חדשה בקריאה. אם השורה הקודמת הייתה תנאי — לפי השורה הזו יודעים אם הוא התקיים */
    private static void addLine(Call c, Frame where) {
        if (where == null) return;
        Entry prev = last(c);
        if (prev != null && prev.line == where.line) return;   // אותה שורה שוב (למשל חזרה מקריאה באמצע השורה)
        if (prev != null && prev.cond == null && COND.matcher(prev.code).find()) {
            String after = afterCondition(prev.code);
            if (after.isEmpty() || after.equals("{")) prev.cond = where.line == bodyStart(where, prev.line);   // הגוף בשורות הבאות
            else if (after.startsWith("return")) prev.cond = Boolean.FALSE;   // אם היה מתקיים — הפעולה הייתה מחזירה כאן
        }
        Entry e = new Entry();
        e.line = where.line;
        String code = SourceFiles.line(where);
        e.code = code == null ? "" : code.trim();
        e.depth = Scope.depth(SourceFiles.lines(where), where.line);
        c.trail.add(e);
    }

    /** השורה הראשונה של הגוף אחרי תנאי: מדלגים על "{" לבד בשורה (סגנון C#), שורות ריקות והערות */
    private static int bodyStart(Frame where, int condLine) {
        List<String> lines = SourceFiles.lines(where);
        int n = condLine + 1;
        while (lines != null && n - 1 < lines.size()) {
            String t = lines.get(n - 1).trim();
            if (!(t.isEmpty() || t.equals("{") || t.startsWith("//"))) break;
            n++;
        }
        return n;
    }

    /** מה שבא אחרי ה-) שסוגר את התנאי: "if (n <= 1) return 1;" → "return 1;" */
    private static String afterCondition(String code) {
        Matcher m = COND.matcher(code);
        if (!m.find()) return "";
        int depth = 1, i = m.end();
        for (; i < code.length() && depth > 0; i++) {
            char ch = code.charAt(i);
            if (ch == '(') depth++;
            else if (ch == ')') depth--;
        }
        return code.substring(Math.min(i, code.length())).trim();
    }

    /** ברקורסיה כפולה / מרובה: עץ קריאות קטן למעלה, ומתחתיו הכרטיסים של הדרך אל הקריאה הנוכחית בלבד */
    private boolean treeMode() {
        return kind != null && (kind.type == RecursionKind.Type.BRANCHING || kind.type == RecursionKind.Type.MUTUAL && kind.mutualBranching);
    }

    private void layoutCalls() {
        cards.clear();
        treeH = 0;
        contentW = 0;
        if (treeMode()) {
            layoutTree();
            java.util.Set<Call> path = new java.util.HashSet<Call>();
            for (Call b = active; b != null; b = b.parent) path.add(b);
            for (Call c : order) if (path.contains(c)) cards.add(c);
        } else {
            cards.addAll(order);
        }
        cardSet.clear();
        cardSet.addAll(cards);
        cardW = userW > 0 ? userW : autoW;
        int y = PAD;
        fitW = 0;
        for (Call c : cards) {
            c.x = PAD + (c.depth - (hideMain ? 1 : 0)) * INDENT;
            c.y = y;
            int max = maxRows(c);
            int rows = Math.min(max, c.trail.size()) + (c.trail.size() > max ? 1 : 0);
            c.h = HEAD + VARS + Math.max(1, rows) * ROW + FOOT + 8;
            y += c.h + GAP;
            contentW = Math.max(contentW, c.x + cardW + 60);
            fitW = Math.max(fitW, c.x + Math.min(cardW, autoW) + 60);
        }
        contentH = y + PAD;
    }

    /** הרוחב שלפיו מקטינים את הכול כדי להיכנס לחלון: בלי מה שהמשתמש הרחיב בגרירה (הרחבה ביד — גלילה לצדדים, לא הקטנה) */
    private int fitW;

    /** כמה שורות לכל היותר מוצגות בכרטיס (האחרונות); לפניהן — "(ועוד N שורות לפני)" */
    private int maxRows(Call c) {
        Integer u = userRows.get(c.id);
        return u == null ? MAX_TRAIL : Math.max(1, u);
    }

    // ------------------------------------------------------------ רוחב הכרטיסים

    /**
     * הרוחב שצריך כדי שבכל הכרטיסים של ההרצה (כל הצעדים שכבר ידועים, לא רק עד הצעד המוצג — כדי שהרוחב לא יקפוץ מצעד לצעד)
     * הכותרת, המשתנים וכל שורה עם התגית שלה ייראו שלמים
     */
    private int neededWidth() {
        int n = Recorder.stepCount();
        if (n <= 0) return MIN_W;
        List<Call> full;
        try {
            full = build(n - 1, null);
        } catch (RuntimeException e) {
            return MIN_W;
        }
        FontMetrics title = getFontMetrics(monoBold), sm = getFontMetrics(small), tagM = getFontMetrics(smallBold), st = getFontMetrics(uiBold);
        int baseW = getFontMetrics(Theme.font(Theme.boldFamily, Theme.boldStyle, 11)).stringWidth("תנאי עצירה") + 20;
        int w = MIN_W;
        for (Call c : full) {
            if (hideMain && c.depth == 0) continue;
            int badgeW = tagM.stringWidth("#" + c.id) + 12;
            boolean base = c.done && c.children.isEmpty();   // אולי תנאי העצירה — מקום גם לתווית שלו
            w = Math.max(w, 28 + badgeW + (base ? baseW : 0) + title.stringWidth(c.method + "(" + params(c) + ")") + 4);
            w = Math.max(w, 20 + sm.stringWidth(varsLine(c)) + 4);
            for (Entry e : c.trail) {
                String tag = tagText(e, true);
                int tagW = tag == null ? 0 : Math.min(TAG_MAX, tagM.stringWidth(tag)) + 12 + 6;
                w = Math.max(w, 46 + indent(c, e) + sm.stringWidth(e.code) + tagW + 4);
            }
            if (c.returned != null) w = Math.max(w, 20 + st.stringWidth("מחזירה עכשיו  " + c.returned) + 4);
        }
        return Math.min(MAX_W, w);
    }

    // ------------------------------------------------------------ שינוי גודל של כרטיס בגרירה

    private static final int EDGE = 6;
    /** מה נגרר עכשיו: הכרטיס (מספר הקריאה), איזו שפה (1 = ימין, 2 = למטה, 3 = הפינה), ומאיפה התחילה הגרירה */
    private int dragId = -1, dragEdge, dragX, dragY, dragW, dragRows;
    private double dragZoom = 1;

    private void resizing() {
        java.awt.event.MouseAdapter m = new java.awt.event.MouseAdapter() {
            @Override
            public void mouseMoved(java.awt.event.MouseEvent e) {
                int[] hit = edgeAt(e.getX(), e.getY());
                setCursor(java.awt.Cursor.getPredefinedCursor(hit == null ? java.awt.Cursor.DEFAULT_CURSOR : hit[1] == 1 ? java.awt.Cursor.E_RESIZE_CURSOR
                        : hit[1] == 2 ? java.awt.Cursor.S_RESIZE_CURSOR : java.awt.Cursor.SE_RESIZE_CURSOR));
                setToolTipText(hit == null ? null : "גרירה — שינוי גודל הכרטיס (רוחב: עוד מהשורה · גובה: עוד שורות) · לחיצה כפולה — הגודל הרגיל");
            }

            @Override
            public void mousePressed(java.awt.event.MouseEvent e) {
                int[] hit = SwingUtilities.isLeftMouseButton(e) ? edgeAt(e.getX(), e.getY()) : null;
                dragId = -1;
                if (hit == null) return;
                if (e.getClickCount() == 2) {   // חזרה לגודל הרגיל
                    if ((hit[1] & 1) != 0) userW = 0;
                    if ((hit[1] & 2) != 0) userRows.remove(hit[0]);
                    relayout();
                    return;
                }
                Call c = byId(hit[0]);
                if (c == null) return;
                dragZoom = zoom;
                dragId = hit[0];
                dragEdge = hit[1];
                dragX = e.getX();
                dragY = e.getY();
                dragW = cardW;
                dragRows = Math.min(maxRows(c), Math.max(1, c.trail.size()));
            }

            @Override
            public void mouseDragged(java.awt.event.MouseEvent e) {
                Call c = dragId < 0 ? null : byId(dragId);
                if (c == null) return;
                if ((dragEdge & 1) != 0) userW = Math.max(USER_MIN_W, Math.min(USER_MAX_W, dragW + (int) Math.round((e.getX() - dragX) / zoom)));
                if ((dragEdge & 2) != 0) {
                    int rows = dragRows + (int) Math.round((e.getY() - dragY) / zoom / ROW);
                    userRows.put(dragId, Math.max(1, Math.min(Math.max(1, c.trail.size()), rows)));
                }
                relayout();
            }

            @Override
            public void mouseReleased(java.awt.event.MouseEvent e) {
                if (dragId < 0) return;
                dragId = -1;
                revalidate();
                repaint();
            }

            @Override
            public void mouseExited(java.awt.event.MouseEvent e) {
                if (dragId < 0) setCursor(java.awt.Cursor.getDefaultCursor());
            }
        };
        addMouseListener(m);
        addMouseMotionListener(m);
    }

    private void relayout() {
        layoutCalls();
        revalidate();
        repaint();
    }

    private Call byId(int id) {
        for (Call c : cards) if (c.id == id) return c;
        return null;
    }

    /** השפה של כרטיס שמתחת לעכבר: { מספר הקריאה, 1 = ימין / 2 = למטה / 3 = הפינה }, או null */
    private int[] edgeAt(int mx, int my) {
        double x = mx / zoom, y = my / zoom;
        for (int i = cards.size() - 1; i >= 0; i--) {
            Call c = cards.get(i);
            boolean right = Math.abs(x - (c.x + cardW)) <= EDGE && y >= c.y - EDGE && y <= c.y + c.h + EDGE;
            boolean bottom = Math.abs(y - (c.y + c.h)) <= EDGE && x >= c.x - EDGE && x <= c.x + cardW + EDGE;
            if (right || bottom) return new int[] { c.id, (right ? 1 : 0) | (bottom ? 2 : 0) };
        }
        return null;
    }

    /** הרוחב של הכרטיסים עכשיו, והמקום של כרטיס על המסך (לבדיקות) */
    int cardWidth() {
        return cardW;
    }

    Rectangle cardBounds(int id) {
        Call c = byId(id);
        return c == null ? null : new Rectangle((int) Math.round(c.x * zoom), (int) Math.round(c.y * zoom), (int) Math.round(cardW * zoom), (int) Math.round(c.h * zoom));
    }

    /** כמה כרטיסים מצוירים, וכמה שורות מוצגות בכרטיס (לבדיקות) */
    int cardCount() {
        return cards.size();
    }

    int shownRows(int id) {
        Call c = byId(id);
        return c == null ? -1 : Math.min(maxRows(c), c.trail.size());
    }

    /** הכותרת ושורת המשתנים של כרטיס, כמו שהן נכתבות (לבדיקות) */
    String cardTitle(int id) {
        Call c = byId(id);
        return c == null ? null : c.method + "(" + params(c) + ")";
    }

    String cardVars(int id) {
        Call c = byId(id);
        return c == null ? null : varsLine(c);
    }

    /** יש בכרטיסים שמצוירים שורה (או כותרת / משתנים) שנחתכה ב-"…" (לבדיקות) */
    boolean anyCut() {
        FontMetrics title = getFontMetrics(monoBold), sm = getFontMetrics(small), tagM = getFontMetrics(smallBold);
        for (Call c : cards) {
            int badgeW = tagM.stringWidth("#" + c.id) + 12;
            int baseW = kind != null && kind.base(c) ? getFontMetrics(Theme.font(Theme.boldFamily, Theme.boldStyle, 11)).stringWidth("תנאי עצירה") + 20 : 0;
            if (title.stringWidth(c.method + "(" + params(c) + ")") > cardW - 28 - badgeW - baseW) return true;
            if (sm.stringWidth(varsLine(c)) > cardW - 20) return true;
            int from = Math.max(0, c.trail.size() - maxRows(c));
            for (int i = from; i < c.trail.size(); i++) {
                Entry e = c.trail.get(i);
                String tag = tagText(e, false);
                int tagW = tag == null ? 0 : Math.min(TAG_MAX, tagM.stringWidth(tag)) + 12 + 6;
                if (sm.stringWidth(e.code) > cardW - 46 - indent(c, e) - tagW) return true;
            }
        }
        return false;
    }

    // ------------------------------------------------------------ עץ הקריאות (רקורסיה כפולה)

    private static final int NODE_H = 24, LEVEL = 50, NODE_GAP = 10;
    private final java.util.Map<Call, Rectangle> nodes = new java.util.LinkedHashMap<Call, Rectangle>();

    /** "fib(3)" — הערכים בלבד, בלי שמות הפרמטרים (כדי שהעץ יישאר צר) */
    private static String nodeText(Call c) {
        StringBuilder b = new StringBuilder();
        if (c.params != null) for (String[] p : c.params) {
            if (p[0].equals("this")) continue;
            String v = nameOnly(p[1]) ? p[0] : shortValue(p[1]);
            if (v.length() > 10) v = v.substring(0, 9) + "…";
            b.append(b.length() == 0 ? "" : ",").append(v);
        }
        return c.method + "(" + b + ")";
    }

    private void layoutTree() {
        nodes.clear();
        List<Call> roots = new ArrayList<Call>();
        for (Call c : all) if (kind.in(c) && !kind.in(c.parent)) roots.add(c);
        if (roots.isEmpty()) return;
        FontMetrics fm = getFontMetrics(small);
        int[] next = { PAD };
        int levels = 0;
        for (Call r : roots) levels = Math.max(levels, placeNode(r, 0, next, fm));
        treeH = 34 + levels * LEVEL + 14;
        treeW = next[0] + PAD;
    }

    /** מיקום צומת: עלים משמאל לימין לפי הסדר, הורה באמצע הילדים. מחזיר כמה רמות יש מתחתיו */
    private int placeNode(Call c, int level, int[] next, FontMetrics fm) {
        int w = Math.max(44, fm.stringWidth(nodeText(c)) + 16);
        List<Call> kids = kind.kids(c);
        int levels = 1;
        int cx;
        if (kids.isEmpty()) {
            cx = next[0] + w / 2;
            next[0] += w + NODE_GAP;
        } else {
            for (Call k : kids) levels = Math.max(levels, 1 + placeNode(k, level + 1, next, fm));
            Rectangle a = nodes.get(kids.get(0)), b = nodes.get(kids.get(kids.size() - 1));
            cx = (a.x + a.width / 2 + b.x + b.width / 2) / 2;
            if (cx - w / 2 < PAD) cx = PAD + w / 2;
            next[0] = Math.max(next[0], cx + w / 2 + NODE_GAP);
        }
        nodes.put(c, new Rectangle(cx - w / 2, PAD + 26 + level * LEVEL, w, NODE_H));
        return levels;
    }

    private void drawTree(Graphics2D g) {
        if (nodes.isEmpty()) return;
        g.setFont(uiBold);
        g.setColor(MUTED);
        String t = "עץ הקריאות";
        g.drawString(t, PAD, PAD + 12);
        java.util.Set<Call> path = new java.util.HashSet<Call>();
        for (Call b = active; b != null; b = b.parent) path.add(b);
        for (java.util.Map.Entry<Call, Rectangle> e : nodes.entrySet()) {
            Call c = e.getKey();
            Rectangle r = e.getValue(), pr = nodes.get(c.parent);
            if (pr == null) continue;
            boolean onPath = path.contains(c);
            g.setColor(onPath ? ACTIVE : new Color(0xC9D1DE));
            g.setStroke(new BasicStroke(onPath ? 2.2f : 1.3f));
            g.drawLine(pr.x + pr.width / 2, pr.y + pr.height + (c.parent.done ? 0 : 0), r.x + r.width / 2, r.y);
        }
        for (java.util.Map.Entry<Call, Rectangle> e : nodes.entrySet()) {
            Call c = e.getKey();
            Rectangle r = e.getValue();
            boolean isActive = c == active, done = c.done && !isActive;
            Color line = isActive ? ACTIVE : done ? DONE : path.contains(c) ? ACTIVE : WAIT;
            Color fill = isActive ? ACTIVE_BG : done ? DONE_BG : WAIT_BG;
            g.setColor(fill);
            g.fillRoundRect(r.x, r.y, r.width, r.height, r.height, r.height);
            g.setColor(line);
            g.setStroke(new BasicStroke(isActive ? 2.4f : 1.3f));
            g.drawRoundRect(r.x, r.y, r.width, r.height, r.height, r.height);
            Color mc = methodColor(c);
            g.setColor(mc != null ? mc : INK);
            center(g, nodeText(c), small, r.x + r.width / 2, r.y + r.height / 2);
            if (c.done && c.returned != null) {   // הערך שהקריאה החזירה — מתחת לצומת
                g.setFont(smallBold);
                FontMetrics fm = g.getFontMetrics();
                String v = fit("= " + c.returned, fm, Math.max(r.width, 70));
                g.setColor(DONE);
                g.drawString(v, r.x + r.width / 2 - fm.stringWidth(v) / 2, r.y + r.height + 13);
            }
        }
    }

    /** ברקורסיה הדדית: צבע לכל פעולה (null — לא צריך) */
    private Color methodColor(Call c) {
        if (kind == null || kind.type != RecursionKind.Type.MUTUAL || !kind.in(c)) return null;
        int i = 0;
        for (String m : kind.methods) {
            if (m.equals(RecursionKind.key(c))) return METHOD_COLORS[i % METHOD_COLORS.length];
            i++;
        }
        return null;
    }

    @Override
    public Dimension getPreferredSize() {
        zoom = computeZoom();
        return new Dimension((int) Math.ceil(Math.max(contentW, 300) * zoom), (int) Math.ceil(Math.max(contentH, 120) * zoom));
    }

    /** כמה לכל היותר מקטינים את הכרטיסים כדי שייכנסו לרוחב החלון; מעבר לזה — גלילה לצדדים (הכרטיס הפעיל נגלל לתוך החלון), כדי שהכתוב יישאר קריא */
    private static final double MIN_FIT = 0.8;

    private double computeZoom() {
        if (dragId >= 0) return dragZoom;   // תוך כדי גרירה של שפת כרטיס — אותה הגדלה, כדי שהשפה תישאר מתחת לעכבר
        int avail = getParent() != null && getParent().getWidth() > 100 ? getParent().getWidth() - 4 : 600;
        // כמו המבנים: התאמה לרוחב, ומעליה ההגדלה של כל החלון (Theme.visZoom)
        return (fitW <= 0 ? 1 : Math.max(MIN_FIT, Math.min(1, avail / (double) fitW))) * Theme.visZoom;
    }

    // ------------------------------------------------------------ ציור

    @Override
    protected void paintComponent(Graphics g0) {
        super.paintComponent(g0);
        Graphics2D g = (Graphics2D) g0.create();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
        zoom = computeZoom();
        g.scale(zoom, zoom);
        if (order.isEmpty()) {
            g.setColor(MUTED);
            g.setFont(uiBold);
            g.drawString("עוד אין קריאות לפעולות", PAD, PAD + 20);
            g.dispose();
            return;
        }
        frames.clear();
        for (Call c : cards) card(g, c);
        // החצים מעל הכרטיסים: חץ הקריאה יוצא מהמסגרת של שורת הקריאה, וחץ התשובה חוזר אליה — שניהם נוגעים בתוך הכרטיס
        for (Call c : cards) if (c.parent != null && c.parent.shown && cardSet.contains(c.parent)) callArrow(g, c.parent, c);
        for (Call c : cards) if (c.parent != null && c.parent.shown && cardSet.contains(c.parent) && c.done) returnArrow(g, c.parent, c);
        g.dispose();
    }

    private void card(Graphics2D g, Call c) {
        boolean isActive = c == active, waiting = !c.done && !isActive;
        Color line = isActive ? ACTIVE : c.done ? DONE : WAIT, head = isActive ? ACTIVE_BG : c.done ? DONE_BG : WAIT_BG;
        RoundRectangle2D box = new RoundRectangle2D.Double(c.x, c.y, cardW, c.h, ARC, ARC);
        g.setColor(Color.WHITE);
        g.fill(box);
        Shape clip = g.getClip();
        g.clip(box);
        g.setColor(head);
        g.fillRect(c.x, c.y, cardW, HEAD);
        g.setClip(clip);
        Color mc = methodColor(c);
        if (mc != null) {   // רקורסיה הדדית: פס בצבע של הפעולה
            Shape cl = g.getClip();
            g.clip(box);
            g.setColor(mc);
            g.fillRect(c.x, c.y, 6, c.h);
            g.setClip(cl);
        }
        g.setColor(line);
        g.setStroke(new BasicStroke(isActive ? 2.6f : 1.4f));
        g.draw(box);

        // מספר הקריאה בתווית "#3" (כמו בהפניות מהכרטיסים האחרים), ואחריו "solve(n = 3)"
        g.setFont(smallBold);
        int badgeW = g.getFontMetrics().stringWidth("#" + c.id) + 12;
        g.setColor(line);
        g.fillRoundRect(c.x + 8, c.y + 7, badgeW, 19, 19, 19);
        g.setColor(Color.WHITE);
        center(g, "#" + c.id, smallBold, c.x + 8 + badgeW / 2, c.y + 16);
        int baseW = 0;
        if (kind != null && kind.base(c)) {   // תנאי העצירה: הקריאה שלא קראה שוב
            g.setFont(Theme.font(Theme.boldFamily, Theme.boldStyle, 11));
            FontMetrics bm = g.getFontMetrics();
            String bt = "תנאי עצירה";
            baseW = bm.stringWidth(bt) + 14;
            int bx = c.x + cardW - 8 - baseW;
            g.setColor(new Color(0xFFF4D6));
            g.fillRoundRect(bx, c.y + 7, baseW, 19, 19, 19);
            g.setColor(new Color(0xB7791F));
            g.drawRoundRect(bx, c.y + 7, baseW, 19, 19, 19);
            g.drawString(bt, bx + 7, c.y + 21);
            baseW += 6;
        }
        g.setColor(mc != null ? mc : INK);
        g.setFont(monoBold);
        g.drawString(fit(c.method + "(" + params(c) + ")", g.getFontMetrics(), cardW - 28 - badgeW - baseW), c.x + 16 + badgeW, c.y + 21);

        // המשתנים — בשורה אחת
        int y = c.y + HEAD + 15;
        g.setFont(small);
        g.setColor(MUTED);
        g.drawString(fit(varsLine(c), g.getFontMetrics(), cardW - 20), c.x + 10, y);
        g.setColor(new Color(0xEEF0F4));
        g.drawLine(c.x + 8, c.y + HEAD + VARS, c.x + cardW - 8, c.y + HEAD + VARS);

        // השורות שבוצעו בקריאה הזו
        y = c.y + HEAD + VARS + 15;
        int from = Math.max(0, c.trail.size() - maxRows(c));
        if (from > 0) {
            g.setFont(ui);
            g.setColor(MUTED);
            String more = from == 1 ? "(ועוד שורה אחת לפני)" : "(ועוד " + from + " שורות לפני)";
            g.drawString(more, c.x + cardW - 10 - g.getFontMetrics().stringWidth(more), y);
            y += ROW;
        }
        if (c.trail.isEmpty()) {
            g.setFont(ui);
            g.setColor(MUTED);
            String t = "עוד לא בוצעה אף שורה";
            g.drawString(t, c.x + cardW - 10 - g.getFontMetrics().stringWidth(t), y);
        }
        for (int i = from; i < c.trail.size(); i++, y += ROW) {
            Entry e = c.trail.get(i);
            boolean current = isActive && !c.done && i == c.trail.size() - 1;
            if (current) {
                g.setColor(CUR_ROW);
                g.fillRect(c.x + 3, y - 14, cardW - 6, ROW - 1);
            }
            trailRow(g, c, e, y, current);
        }

        // מצב הקריאה — בעברית, מיושר לימין
        int fy = c.y + c.h - 10;
        g.setColor(new Color(0xEEF0F4));
        g.drawLine(c.x + 8, c.y + c.h - FOOT, c.x + cardW - 8, c.y + c.h - FOOT);
        String status;
        Color sc;
        if (c.done && isActive) {
            status = c.returned != null ? "מחזירה עכשיו  " + c.returned : "מסתיימת עכשיו";
            sc = DONE;
        } else if (isActive) {
            status = "פועלת עכשיו" + (c.line > 0 ? "  ·  שורה " + c.line : "");
            sc = ACTIVE;
        } else if (waiting) {
            Call next = c.children.isEmpty() ? null : c.children.get(c.children.size() - 1);
            status = next != null ? "מחכה לתשובה מקריאה \u200E#" + next.id : "מחכה";
            sc = MUTED;
        } else if (c.returned != null) {
            status = "החזירה  " + c.returned;
            sc = DONE;
        } else {
            status = "הסתיימה";
            sc = DONE;
        }
        g.setFont(uiBold);
        g.setColor(sc);
        FontMetrics sm = g.getFontMetrics();
        String st = fit(status, sm, cardW - 30);
        g.drawString(st, c.x + cardW - 18 - sm.stringWidth(st), fy);
        // "ידית" קטנה בפינה: אפשר לגרור את השפות של הכרטיס ולשנות את הגודל שלו
        g.setColor(new Color(0xC3CAD6));
        g.setStroke(new BasicStroke(1.3f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        int gx = c.x + cardW - 5, gy = c.y + c.h - 5;
        g.draw(new java.awt.geom.Line2D.Double(gx - 7, gy, gx, gy - 7));
        g.draw(new java.awt.geom.Line2D.Double(gx - 3, gy, gx, gy - 3));
    }

    /** שורה אחת ביומן: "7  if (n <= 1)" ומימין תגית: true / false / #3 → 6 / מחזירה 24 */
    private void trailRow(Graphics2D g, Call c, Entry e, int y, boolean current) {
        String tag = tagText(e, false);
        Color tagColor = e.returned != null || e.returnedVoid ? DONE : e.cond != null ? (e.cond ? DONE : FALSE) : CALL;
        int tagW = 0;
        if (tag != null) {
            g.setFont(smallBold);
            FontMetrics tm = g.getFontMetrics();
            tag = fit(tag, tm, TAG_MAX);
            tagW = tm.stringWidth(tag) + 12;
        }
        g.setFont(small);
        FontMetrics fm = g.getFontMetrics();
        int in = indent(c, e);
        String shown = fit(e.code, fm, cardW - 46 - in - tagW - (tag != null ? 6 : 0));
        callFrames(g, c, e, y, shown, fm, current);   // המסגרת סביב הקריאה (מתחת לטקסט)
        if (tag != null) {
            g.setFont(smallBold);
            int tx = c.x + cardW - 8 - tagW;
            g.setColor(tagColor);
            g.fillRoundRect(tx, y - 13, tagW, 17, 17, 17);
            g.setColor(Color.WHITE);
            g.drawString(tag, tx + 6, y);
        }
        g.setFont(small);
        g.setColor(MUTED);
        String num = String.valueOf(e.line);
        g.drawString(num, c.x + 28 - fm.stringWidth(num), y);
        drawCode(g, shown, c.x + 34 + in, y, fm);
    }

    /**
     * התגית שמימין לשורה: true / false, "→ 24" (מה שהוחזר), "#3 → 6" (הקריאה שהשורה פתחה ומה שחזר ממנה); null — בלי תגית.
     * widest — כמו שהיא תהיה כשהיא הכי רחבה (למדידת הרוחב של הכרטיסים): קריאה שעוד לא חזרה נמדדת כאילו כבר החזירה
     */
    private static String tagText(Entry e, boolean widest) {
        if (e.returned != null || e.returnedVoid) {
            String tag = e.returned != null ? "→ " + e.returned : "סיום";
            if (Boolean.TRUE.equals(e.cond)) tag = "true " + tag;
            // return n * fact(n - 1): מה הקריאה החזירה, ומה השורה מחזירה בעזרתו — העבודה שנעשית בדרך חזרה
            if (!e.calls.isEmpty() && e.returned != null) {
                StringBuilder b = new StringBuilder();
                for (Call k : e.calls) if (k.done && k.returned != null) b.append(b.length() > 0 ? " " : "").append("#").append(k.id).append("→").append(k.returned);
                if (b.length() > 0) tag = b + " ⇒ " + e.returned;
            }
            return tag;
        }
        if (e.cond != null) return e.cond ? "true" : "false";
        if (e.calls.isEmpty()) return null;
        StringBuilder b = new StringBuilder();
        for (Call k : e.calls) {
            if (b.length() > 0) b.append("  ");
            b.append("#").append(k.id).append(k.done && k.returned != null ? " → " + k.returned : k.done ? "" : " …");
        }
        return b.toString();
    }

    /** כמה פיקסלים להזיח שורה בכרטיס: לפי עומק הסקופ שלה מעל השורה הכי "חיצונית" שרצה בקריאה (גוף הפעולה) */
    static final int CODE_INDENT = 14, MAX_CODE_INDENT = 4;

    static int indent(Call c, Entry e) {
        int base = e.depth;
        for (Entry o : c.trail) base = Math.min(base, o.depth);
        return Math.max(0, Math.min(MAX_CODE_INDENT, e.depth - base)) * CODE_INDENT;
    }

    /** שורת קוד צבעונית: כל מקטע בצבע שלו (הגופן ברוחב קבוע, אז מתקדמים לפי מדידה) */
    private static void drawCode(Graphics2D g, String code, int x, int y, FontMetrics fm) {
        int pos = 0;
        g.setColor(Syntax.color(Syntax.PLAIN));
        for (int[] t : Syntax.tokens(code)) {
            if (t[0] > pos) { g.setColor(Syntax.color(Syntax.PLAIN)); g.drawString(code.substring(pos, t[0]), x + fm.stringWidth(code.substring(0, pos)), y); }
            g.setColor(Syntax.color(t[2]));
            g.drawString(code.substring(t[0], t[1]), x + fm.stringWidth(code.substring(0, t[0])), y);
            pos = t[1];
        }
        if (pos < code.length()) {
            g.setColor(Syntax.color(Syntax.PLAIN));
            g.drawString(code.substring(pos), x + fm.stringWidth(code.substring(0, pos)), y);
        }
    }

    /** מה הקריאה קיבלה: המשתנים בשורה הראשונה שלה (בלי this) */
    private static String params(Call c) {
        if (c.params == null) return "";
        StringBuilder b = new StringBuilder();
        for (String[] p : c.params) {
            if (p[0].equals("this")) continue;
            b.append(b.length() == 0 ? "" : ", ").append(p[0]);
            if (!nameOnly(p[1])) b.append(" = ").append(shortValue(p[1]));
        }
        return b.toString();
    }

    /** כל המשתנים של הקריאה עכשיו, בשורה אחת: "n = 3   rest = 2" */
    private static String varsLine(Call c) {
        if (c.vars == null || c.vars.isEmpty()) return "(אין משתנים)";
        StringBuilder b = new StringBuilder();
        for (String[] v : c.vars) {
            if (v[0].equals("this")) continue;
            b.append(b.length() == 0 ? "" : "   ").append(v[0]);
            if (!nameOnly(v[1])) b.append(" = ").append(shortValue(v[1]));
        }
        return b.length() == 0 ? "(אין משתנים)" : b.toString();
    }

    /**
     * משתנה שבכרטיס נכתב רק השם שלו, בלי הערך: מערך (גם דו-ממדי) — תמיד, ומחסנית / תור / רשימה שהתוכן שלהם ארוך.
     * המבנה עצמו מצויר מתחת לכרטיסים ("המבנים בשלב הזה"), עם הסימון של מה שנקרא / השתנה — בכרטיס הוא רק תופס את כל המקום
     */
    static boolean nameOnly(String v) {
        if (v == null) return false;
        if (v.startsWith("[")) return true;
        if (v.startsWith("\"") || v.startsWith("'")) return false;
        return v.length() > 18 && (v.startsWith("Stack") || v.startsWith("Queue") || v.indexOf('[') >= 0 && v.endsWith("]"));
    }

    /** "BinNode [5]" → "[5]" (החוליה / הצומת שהערך שלהם 5) — כדי שהכתוב יהיה קצר */
    private static String shortValue(String v) {
        if (v.startsWith("BinNode ")) return v.substring(8);
        if (v.startsWith("Node ")) return v.substring(5);
        return v;
    }

    // ------------------------------------------------------------ חיצים

    /**
     * מסגרת סביב הקריאה עצמה בשורת הקוד (rec(n-1), לא כל השורה), לכל קריאה שהשורה פתחה והכרטיס שלה מצויר.
     * המסגרת נרשמת ב-frames — ממנה יוצא חץ הקריאה, ואליה חוזר חץ התשובה. נחתכה השורה או שלא נמצא מקום לקריאה — מסגרת סביב כל השורה
     */
    private void callFrames(Graphics2D g, Call c, Entry e, int y, String shown, FontMetrics fm, boolean current) {
        List<RoundRectangle2D.Double> rects = new ArrayList<RoundRectangle2D.Double>();
        for (Call k : e.calls) {
            if (k.parent != c || !k.shown || !cardSet.contains(k)) continue;
            int idx = 0;   // הקריאה ה-idx-ית לאותה פעולה באותה שורה (fib(n-1) + fib(n-2))
            for (Call o : e.calls) {
                if (o == k) break;
                if (o.method.equals(k.method)) idx++;
            }
            int[] span = callSpan(e.code, k.method, idx);
            double x0, x1;
            if (span != null && span[1] <= shown.length() && shown.regionMatches(0, e.code, 0, span[1])) {
                int in = indent(c, e);
                x0 = c.x + 34 + in + fm.stringWidth(shown.substring(0, span[0])) - 1.5;
                x1 = c.x + 34 + in + fm.stringWidth(shown.substring(0, span[1])) + 1.5;
            } else {
                x0 = c.x + 3;
                x1 = c.x + cardW - 3;
            }
            RoundRectangle2D.Double r = new RoundRectangle2D.Double(x0, y - 12, x1 - x0, 17, 8, 8);
            frames.put(k, r);
            rects.add(r);
        }
        if (!current) {   // קודם כל הרקעים, ואז הקווים — מסגרת של שורה שלמה לא מכסה מסגרת של קריאה
            g.setColor(CALL_BG);
            for (RoundRectangle2D.Double r : rects) g.fill(r);
        }
        g.setColor(CALL);
        g.setStroke(new BasicStroke(1.8f));
        for (RoundRectangle2D.Double r : rects) g.draw(r);
    }

    /** [התחלה, סוף) של הקריאה ה-idx-ית (0 = הראשונה) ל-method בשורת קוד: השם והסוגריים עד הסוגר המתאים. null — לא נמצאה */
    static int[] callSpan(String code, String method, int idx) {
        int from = 0, found = -1;
        while (method != null && !method.isEmpty()) {
            int i = code.indexOf(method, from);
            if (i < 0) return null;
            from = i + 1;
            if (i > 0 && Character.isJavaIdentifierPart(code.charAt(i - 1))) continue;   // סוף של שם ארוך יותר (myrec)
            int p = i + method.length();
            while (p < code.length() && code.charAt(p) == ' ') p++;
            if (p >= code.length() || code.charAt(p) != '(') continue;
            if (++found < idx) continue;
            int depth = 0, q = p;
            for (; q < code.length(); q++) {
                char ch = code.charAt(q);
                if (ch == '(') depth++;
                else if (ch == ')' && --depth == 0) {
                    q++;
                    break;
                }
            }
            return new int[] { i, Math.min(q, code.length()) };
        }
        return null;
    }

    /** קריאה: יוצאת מתחתית המסגרת של הקריאה (בצד שמאל שלה), שמאלה מתחת לשורה אל שפת הכרטיס, למטה לאורך הכרטיס, ואל הכרטיס החדש */
    private void callArrow(Graphics2D g, Call from, Call to) {
        int y2 = to.y + 18;
        RoundRectangle2D.Double r = frames.get(to);
        g.setColor(CALL);
        g.setStroke(new BasicStroke(2f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
        Path2D.Double p = new Path2D.Double();
        if (r != null) {
            double lane = Math.min(r.x + 7, r.x + r.width / 2 - 5), ys = r.getMaxY() + 6;   // ys: הרצועה הריקה שבין השורה לשורה שאחריה
            p.moveTo(lane, r.getMaxY());
            p.lineTo(lane, ys);
            p.lineTo(from.x - 10, ys);
            p.lineTo(from.x - 10, y2);
        } else {   // השורה כבר גללה מהכרטיס (יותר מ-MAX_TRAIL שורות): כמו קודם, מתחתית הכרטיס
            int x = from.x + 18;
            p.moveTo(x, from.y + from.h);
            p.lineTo(x, y2);
        }
        p.lineTo(to.x - 4, y2);
        g.draw(p);
        head(g, to.x - 2, y2, 0);
    }

    /** חזרה: מהכרטיס שסיים, ימינה ולמעלה, פנימה מתחת לשורה ועד תחתית אותה מסגרת (בצד הימני שלה) — עם הערך שהוחזר */
    private void returnArrow(Graphics2D g, Call to, Call from) {
        int sx = from.x + cardW, sy = from.y + from.h - 14;
        int rx = sx + 22;
        RoundRectangle2D.Double r = frames.get(from);
        double ty = r != null ? r.getMaxY() + 6 : to.y + to.h - 14;
        if (r != null) {   // הקו האופקי חוצה את קו החזרה של הקריאה שמעל — רווח לבן קטן בקו שנחצה, כדי שלא ייראו מחוברים
            Path2D.Double gap = new Path2D.Double();
            gap.moveTo(rx - 6, ty);
            gap.lineTo(to.x + cardW + 3, ty);
            g.setColor(Color.WHITE);
            g.setStroke(new BasicStroke(7f, BasicStroke.CAP_BUTT, BasicStroke.JOIN_BEVEL));
            g.draw(gap);
        }
        g.setColor(DONE);
        g.setStroke(new BasicStroke(2f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND, 1f, new float[] { 6f, 4f }, 0f));
        Path2D.Double p = new Path2D.Double();
        p.moveTo(sx, sy);
        p.lineTo(rx, sy);
        p.lineTo(rx, ty);
        double lane = 0;
        if (r != null) {
            lane = Math.max(r.getMaxX() - 7, r.x + r.width / 2 + 5);
            p.lineTo(lane, ty);
        } else {
            p.lineTo(to.x + cardW + 4, ty);
        }
        g.draw(p);
        g.setStroke(new BasicStroke(2f));
        if (r != null) head(g, lane, r.getMaxY(), -Math.PI / 2, 6);   // החץ נכנס מלמטה אל המסגרת
        else head(g, to.x + cardW + 2, ty, Math.PI);
        if (from.returned != null) {
            g.setFont(monoBold);
            FontMetrics fm = g.getFontMetrics();
            String v = fit(from.returned, fm, 120);
            // הערך באמצע הקו האנכי של החזרה (ולא בפינה שלו), כדי שיהיה ברור שזה מה שעובר בקו הזה
            int w = fm.stringWidth(v) + 14, h = 20, px = rx - w / 2, py = (int) ((sy + ty) / 2) - h / 2;
            g.setColor(DONE);
            g.fillRoundRect(px, py, w, h, h, h);
            g.setColor(Color.WHITE);
            g.drawString(v, px + 7, py + 15);
            if (kind != null && kind.type == RecursionKind.Type.TAIL) {   // רקורסיית זנב: הערך עולה בלי שינוי
                g.setFont(ui);
                g.setColor(DONE);
                g.drawString("אותו ערך", px + w + 4, py + 15);
            }
        }
    }

    private static void head(Graphics2D g, double x, double y, double angle) {
        head(g, x, y, angle, 9);
    }

    /** ראש חץ שהקצה שלו ב-(x, y), באורך len (ברירת מחדל 9), בכיוון angle (0 = ימינה, π = שמאלה, ‎-π/2‎ = למעלה) */
    private static void head(Graphics2D g, double x, double y, double angle, double len) {
        Path2D.Double a = new Path2D.Double();
        a.moveTo(0, 0);
        a.lineTo(-len, -len * 5 / 9);
        a.lineTo(-len, len * 5 / 9);
        a.closePath();
        Graphics2D h = (Graphics2D) g.create();
        h.translate(x, y);
        h.rotate(angle);
        h.fill(a);
        h.dispose();
    }

    /** יש אזהרה בפס ("הרקורסיה לא נעצרת") — הנורה בה מהבהבת, אז הפס מתרענן כל כמה עשרות מילישניות */
    boolean warning() {
        return kind != null && kind.stuckDepth() > 0;
    }

    /** הכותרת מעל הכרטיסים: הפס (סוג הרקורסיה) ועץ הקריאות */
    javax.swing.JComponent header() {
        JPanel p = new JPanel(new java.awt.BorderLayout());
        p.setOpaque(false);
        p.add(banner, java.awt.BorderLayout.NORTH);
        p.add(tree, java.awt.BorderLayout.CENTER);
        return p;
    }

    /** עץ הקריאות, מוקטן כך שייכנס לרוחב (ולגובה של עד 300 נקודות) */
    final class TreeView extends JPanel {
        TreeView() {
            setOpaque(true);
            setBackground(Color.WHITE);
        }

        private double scale() {
            int w = getParent() != null && getParent().getWidth() > 100 ? getParent().getWidth() : 600;
            return treeW <= 0 ? 1 : Math.max(0.45, Math.min(1, Math.min((w - 8) / (double) treeW, 300.0 / Math.max(1, treeH))));
        }

        @Override
        public Dimension getPreferredSize() {
            if (!treeMode() || nodes.isEmpty()) return new Dimension(10, 0);
            return new Dimension(300, (int) Math.ceil(treeH * scale()) + 2);
        }

        @Override
        protected void paintComponent(Graphics g0) {
            super.paintComponent(g0);
            if (!treeMode() || nodes.isEmpty()) return;
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            double sc = scale();
            int ox = (int) Math.max(0, (getWidth() - treeW * sc) / 2);   // באמצע
            g.translate(ox, 0);
            g.scale(sc, sc);
            drawTree(g);
            g.dispose();
            g0.setColor(new Color(0xE3E7EE));
            g0.drawLine(0, getHeight() - 1, getWidth(), getHeight() - 1);
        }
    }

    // ------------------------------------------------------------ הפס העליון

    /** איזו רקורסיה, הסבר במשפט, ואיפה אנחנו (ירידה / תנאי העצירה / חזרה) — מעל הכרטיסים, לא זז בגלילה */
    final class Banner extends JPanel {
        Banner() {
            setOpaque(true);
            setBackground(new Color(0xFBFCFE));
        }

        @Override
        public Dimension getPreferredSize() {
            if (kind == null || kind.type == RecursionKind.Type.NONE) return new Dimension(10, 0);
            return new Dimension(300, 58 + 17 * explainLines().size() + warnHeight());
        }

        /** אזהרה "הרקורסיה לא נעצרת": הגובה שהיא מוסיפה לפס (0 = אין אזהרה) */
        private int warnHeight() {
            return kind == null || kind.stuckDepth() == 0 ? 0 : 30 + 17 * warnLines().size();
        }

        private String warnTitle() {
            return kind.stuckDepth() >= RecursionKind.LIKELY_DEPTH ? "כנראה שהרקורסיה לא נעצרת" : "ייתכן שהרקורסיה לא נעצרת";
        }

        /** ההסבר מתחת לאזהרה, בשורות לפי הרוחב (עד שתיים) */
        private List<String> warnLines() {
            String text = "בהרצה הזו הקריאות ירדו כבר ל-" + kind.stuckDepth() + " רמות מקוננות, ואף קריאה לא הגיעה לתנאי עצירה וחזרה. בודקים שתנאי העצירה נכון, ושכל קריאה מתקרבת אליו.";
            FontMetrics fm = getFontMetrics(RecursionPanel.this.ui);
            int width = Math.max(200, (getWidth() > 0 ? getWidth() : 520) - 24);
            List<String> res = new ArrayList<String>();
            StringBuilder line = new StringBuilder();
            for (String w : text.split(" ")) {
                String t = line.length() == 0 ? w : line + " " + w;
                if (fm.stringWidth(t) > width && line.length() > 0) {
                    res.add(line.toString());
                    line = new StringBuilder(w);
                } else {
                    line = new StringBuilder(t);
                }
            }
            if (line.length() > 0) res.add(line.toString());
            if (res.size() > 2) {
                String two = res.get(1);
                for (int i = 2; i < res.size(); i++) two += " " + res.get(i);
                res = new ArrayList<String>(res.subList(0, 1));
                res.add(fit(two, fm, width));
            }
            return res;
        }

        @Override
        protected void paintComponent(Graphics g0) {
            super.paintComponent(g0);
            if (kind == null || kind.type == RecursionKind.Type.NONE) return;
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            int right = getWidth() - 12;
            // שורה 1: הסוג (תג), המבנה, ובהדדית — תג בצבע לכל פעולה
            int x = chip(g, kind.title(), new Color(0x1D2433), Color.WHITE, right, 8, uiBold);
            if (kind.structure != null) x = chip(g, "על " + kind.structure, new Color(0xEEF0F4), INK, x - 8, 8, RecursionPanel.this.ui);
            if (kind.type == RecursionKind.Type.MUTUAL) {
                int i = 0;
                for (String m : kind.methods) {
                    Color mc = METHOD_COLORS[i++ % METHOD_COLORS.length];
                    x = chip(g, "\u200E" + m.substring(m.indexOf('#') + 1) + "\u200E", mc, Color.WHITE, x - 8, 8, smallBold);
                }
            }
            // ההסבר (עד שתי שורות)
            g.setFont(RecursionPanel.this.ui);
            g.setColor(MUTED);
            FontMetrics fm = g.getFontMetrics();
            int y = 47;
            for (String ex : explainLines()) {
                g.drawString(ex, right - fm.stringWidth(ex), y);
                y += 17;
            }
            // איפה אנחנו עכשיו
            String ph = kind.phase(all, active);
            if (!ph.isEmpty()) {
                g.setFont(uiBold);
                fm = g.getFontMetrics();
                ph = fit(ph, fm, getWidth() - 24);
                g.setColor(ph.startsWith("■") ? new Color(0xB7791F) : ph.startsWith("↑") ? DONE : ACTIVE);
                g.drawString(ph, right - fm.stringWidth(ph), y + 2);
            }
            // אף קריאה רקורסיבית לא חזרה, והעומק כבר גדול: נורה צהובה מהבהבת — אולי תנאי העצירה לא נכון (RecursionKind.stuckDepth)
            if (kind.stuckDepth() > 0) {
                float bl = WarnLight.blink(System.currentTimeMillis());
                int top = 54 + 17 * explainLines().size();
                java.awt.font.TextLayout tl = CondPaint.rtl(warnTitle(), RecursionPanel.this.uiBold, g.getFontRenderContext());
                int h = 24, lamp = 14, w = (int) Math.ceil(tl.getAdvance()) + lamp + 26, wx = right - w;
                WarnLight.pill(g, wx, top, w, h, bl);
                float cx = wx + w - 10 - lamp / 2f, cy = top + h / 2f;
                WarnLight.lamp(g, cx, cy, lamp, bl, new java.awt.Rectangle(0, top - 2, getWidth(), h + 4));
                g.setColor(WarnLight.TEXT);
                tl.draw(g, cx - lamp / 2f - 8 - tl.getAdvance(), top + (h + tl.getAscent() - tl.getDescent()) / 2f);
                g.setFont(RecursionPanel.this.ui);
                g.setColor(MUTED);
                FontMetrics wm = g.getFontMetrics();
                int dy = top + h + 16;
                for (String ln : warnLines()) {
                    g.drawString(ln, right - wm.stringWidth(ln), dy);
                    dy += 17;
                }
            }
            g.setColor(new Color(0xE3E7EE));
            g.drawLine(0, getHeight() - 1, getWidth(), getHeight() - 1);
            g.dispose();
        }

        /** ההסבר מחולק לשורות לפי הרוחב (עד שתיים) */
        private List<String> explainLines() {
            FontMetrics fm = getFontMetrics(RecursionPanel.this.ui);
            int width = Math.max(200, (getWidth() > 0 ? getWidth() : 520) - 24);
            List<String> res = new ArrayList<String>();
            StringBuilder line = new StringBuilder();
            for (String w : kind.explain().split(" ")) {
                String t = line.length() == 0 ? w : line + " " + w;
                if (fm.stringWidth(t) > width && line.length() > 0) {
                    res.add(line.toString());
                    line = new StringBuilder(w);
                } else {
                    line = new StringBuilder(t);
                }
            }
            if (line.length() > 0) res.add(line.toString());
            if (res.size() > 2) {
                String two = res.get(1);
                for (int i = 2; i < res.size(); i++) two += " " + res.get(i);
                res = new ArrayList<String>(res.subList(0, 1));
                res.add(fit(two, fm, width));
            }
            return res;
        }

        /** תג מעוגל שהקצה הימני שלו ב-right; מחזיר את הקצה השמאלי */
        private int chip(Graphics2D g, String text, Color bg, Color fg, int right, int y, Font f) {
            g.setFont(f);
            FontMetrics fm = g.getFontMetrics();
            int w = fm.stringWidth(text) + 18, h = 22;
            g.setColor(bg);
            g.fillRoundRect(right - w, y, w, h, h, h);
            g.setColor(fg);
            g.drawString(text, right - w + 9, y + 16);
            return right - w;
        }
    }

    // ------------------------------------------------------------ עזרים

    private static String fit(String s, FontMetrics fm, int width) {
        if (fm.stringWidth(s) <= width) return s;
        while (s.length() > 1 && fm.stringWidth(s + "…") > width) s = s.substring(0, s.length() - 1);
        return s + "…";
    }

    private static void center(Graphics2D g, String s, Font f, int cx, int cy) {
        g.setFont(f);
        FontMetrics fm = g.getFontMetrics();
        g.drawString(s, cx - fm.stringWidth(s) / 2, cy + (fm.getAscent() - fm.getDescent()) / 2);
    }
}
