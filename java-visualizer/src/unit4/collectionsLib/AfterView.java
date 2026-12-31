package unit4.collectionsLib;

import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;

import unit4.collectionsLib.Model.Cell;
import unit4.collectionsLib.Model.ChainView;
import unit4.collectionsLib.Model.LinearView;
import unit4.collectionsLib.Model.LoopCountersView;
import unit4.collectionsLib.Model.LoopGridView;
import unit4.collectionsLib.Model.LoopView;
import unit4.collectionsLib.Model.Mark;
import unit4.collectionsLib.Model.ProblemView;
import unit4.collectionsLib.Model.Step;
import unit4.collectionsLib.Model.StringView;
import unit4.collectionsLib.Model.TreeCell;
import unit4.collectionsLib.Model.TreeView;
import unit4.collectionsLib.Model.View;

/**
 * הציור של שורה <b>אחרי</b> שהיא רצה (LineAfter): המבנים, האובייקטים, המערכים ובעיקר השמות של המשתנים שמצביעים עליהם.
 *
 * הפעולה על המבנה (setNext, push...) מוקלטת באמצע השורה — לפני ההשמה. לכן ב-curr = curr.getNext() או ב-curr = tmp הציור של הצעד
 * עצמו עדיין מראה את curr במקום הישן, והוא זז רק בצעד הבא: נראה כאילו השורה המסומנת עוד לא רצה. כאן מציירים את המצב מתחילת השורה
 * הבאה (באותה הפעלה של אותה פעולה) — זה בדיוק המצב אחרי השורה — עם הצבעים של מה שהשורה עשתה (נוסף / נקרא / שונה / הוצא) מהצעד שלה,
 * ועם הלולאה והפעולות על מחרוזות של השורה עצמה (ולא של השורה הבאה).
 *
 * הצעדים שהוקלטו לא משתנים: התוצאה היא עותק.
 */
final class AfterView {
    private AfterView() {}

    /** base — הצעד של השורה (או הפעולה שלה); next — הצעד שהמצב שלו הוא "אחרי השורה" (LineAfter.after), או null — אז base עצמו */
    static Step of(Step base, Step next) {
        if (base == null || next == null || base == next || base.views == null || next.views == null) return base;
        try {
            Step m = new Step();
            for (Field f : Step.class.getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers()) || f.isSynthetic()) continue;
                f.setAccessible(true);
                f.set(m, f.get(base));
            }
            Map<Object, Object> done = new IdentityHashMap<Object, Object>();
            List<View> views = new ArrayList<View>();
            for (View v : base.views) if (ofLine(v)) views.add(v);
            for (View v : next.views) {
                if (ofLine(v)) continue;
                View b = pair(v, base, next);
                if (v instanceof StringView && b != null && !((StringView) b).ops.isEmpty()) {
                    views.add(b);   // charAt / substring... של השורה הזו
                    continue;
                }
                View c = (View) copy(v, done);
                if (c instanceof StringView) plain((StringView) c);
                if (b != null) {
                    c.focus = b.focus || v instanceof StringView && ((StringView) v).changed;
                    marks(b, c);
                } else {
                    c.focus = false;
                }
                views.add(c);
            }
            byId(base.views, views);
            m.views = views;
            return m;
        } catch (ReflectiveOperationException e) {
            return base;
        } catch (RuntimeException e) {
            return base;   // הציור של הצעד עצמו, כמו קודם
        }
    }

    /** מה ששייך לשורה עצמה ולא למצב: כרטיס הלולאה, המונים, והשגיאה */
    private static boolean ofLine(View v) {
        return v instanceof LoopView || v instanceof LoopCountersView || v instanceof LoopGridView || v instanceof ProblemView;
    }

    /** מחרוזת בלי מה שהשורה הבאה עושה בה */
    private static void plain(StringView s) {
        s.ops.clear();
        s.arrows.clear();
        s.from = s.to = -1;
        s.found = s.error = false;
    }

    /** אותו מבנה בצעד של השורה: אותו סוג ואותו שם; אחרת — אותו מקום, אם יש אותו מספר מבנים מהסוג הזה */
    private static View pair(View v, Step base, Step next) {
        List<View> b = same(base, v), n = same(next, v);
        if (v.src != null) for (View x : b) if (x.src == v.src) return x;
        for (View x : b) if (v.title != null && v.title.equals(x.title)) return x;
        return b.size() == n.size() && !(v instanceof StringView) ? b.get(n.indexOf(v)) : null;
    }

    private static List<View> same(Step s, View v) {
        List<View> r = new ArrayList<View>();
        for (View x : s.views)
            if (x.getClass() == v.getClass() && (!(v instanceof LinearView) || ((LinearView) v).stack == ((LinearView) x).stack)) r.add(x);
        return r;
    }

    /** הצבעים של מה שהשורה עשתה — כשהמבנה אחרי השורה הוא בדיוק מה שהיה אחרי הפעולה שלה */
    private static void marks(View b, View c) {
        if (b instanceof LinearView) {
            LinearView x = (LinearView) b, y = (LinearView) c;
            if (!x.items.equals(y.items)) return;
            y.markIndex = x.markIndex;
            y.mark = x.mark;
            y.ghost = x.ghost;
            y.error = x.error;
        } else if (b instanceof ChainView) {
            row((ChainView) b, (ChainView) c);
        } else if (b instanceof TreeView) {
            tree(((TreeView) b).root, ((TreeView) c).root);
        }
    }

    /** בלי זהות של חוליות (C#): אותם ערכים באותו סדר — חוליה מול חוליה */
    private static void row(ChainView x, ChainView y) {
        if (x.cells.size() != y.cells.size()) return;
        for (int i = 0; i < x.cells.size(); i++) if (!eq(x.cells.get(i).value, y.cells.get(i).value)) return;
        for (int i = 0; i < x.cells.size(); i++) mark(x.cells.get(i), y.cells.get(i));
        for (int i = 0; i < Math.min(x.branches.size(), y.branches.size()); i++) row(x.branches.get(i), y.branches.get(i));
    }

    private static void tree(TreeCell x, TreeCell y) {
        if (x == null || y == null || !eq(x.value, y.value)) return;
        mark(x, y);
        tree(x.left, y.left);
        tree(x.right, y.right);
    }

    private static void mark(Cell x, Cell y) {
        if (x.id != 0 && y.id != 0) return;   // יש זהות — byId
        y.mark = x.mark;
        y.current = x.current;
    }

    /** לפי הזהות של החוליה / הצומת (Java): גם כשהיא עברה למבנה אחר (חוליה חדשה שחוברה לשרשרת) */
    private static void byId(List<View> base, List<View> views) {
        Map<Integer, Cell> old = new HashMap<Integer, Cell>();
        for (Cell c : cells(base)) if (c.id != 0 && (!old.containsKey(c.id) || c.mark != Mark.NONE)) old.put(c.id, c);
        for (Cell c : cells(views)) {
            Cell o = c.id == 0 ? null : old.get(c.id);
            if (o == null) continue;
            c.mark = o.mark;
            c.current = o.current;
        }
    }

    private static List<Cell> cells(List<View> views) {
        List<Cell> r = new ArrayList<Cell>();
        for (View v : views) {
            if (v instanceof ChainView) chain((ChainView) v, r);
            else if (v instanceof TreeView) nodes(((TreeView) v).root, r);
        }
        return r;
    }

    private static void chain(ChainView c, List<Cell> r) {
        r.addAll(c.cells);
        for (ChainView b : c.branches) chain(b, r);
    }

    private static void nodes(TreeCell c, List<Cell> r) {
        if (c == null) return;
        r.add(c);
        nodes(c.left, r);
        nodes(c.right, r);
    }

    private static boolean eq(Object a, Object b) {
        return a == null ? b == null : a.equals(b);
    }

    // ------------------------------------------------------------ עותק של המודל (View / Cell / Obj, והאוספים שבהם)

    private static Object copy(Object o, Map<Object, Object> done) throws ReflectiveOperationException {
        if (!(o instanceof View || o instanceof Cell || o instanceof Model.Obj)) return o;
        Object had = done.get(o);
        if (had != null) return had;
        Constructor<?> k = o.getClass().getDeclaredConstructor();
        k.setAccessible(true);
        Object c = k.newInstance();
        done.put(o, c);
        for (Class<?> t = o.getClass(); t != null && t != Object.class; t = t.getSuperclass())
            for (Field f : t.getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers()) || f.isSynthetic()) continue;
                f.setAccessible(true);
                Object v = f.get(o);
                if (Modifier.isFinal(f.getModifiers())) fillFrom(f.get(c), v, done);
                else f.set(c, f.getName().equals("src") ? v : copy(v, done));
            }
        return c;
    }

    @SuppressWarnings("unchecked")
    private static void fillFrom(Object to, Object from, Map<Object, Object> done) throws ReflectiveOperationException {
        if (to instanceof Map) {
            for (Map.Entry<Object, Object> e : ((Map<Object, Object>) from).entrySet()) ((Map<Object, Object>) to).put(e.getKey(), copy(e.getValue(), done));
        } else if (to instanceof Collection) {
            for (Object x : (Collection<Object>) from) ((Collection<Object>) to).add(copy(x, done));
        }
    }
}
