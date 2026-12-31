package il.lamerhav.dsviz;

import java.awt.BorderLayout;
import java.awt.CardLayout;
import java.awt.Color;
import java.awt.Component;
import java.awt.ComponentOrientation;
import java.awt.Dimension;
import java.awt.FlowLayout;
import java.awt.Font;
import java.awt.GridLayout;
import java.awt.Window;
import java.awt.event.MouseAdapter;
import java.awt.event.MouseEvent;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import javax.swing.BorderFactory;
import javax.swing.Box;
import javax.swing.BoxLayout;
import javax.swing.ButtonGroup;
import javax.swing.DefaultListCellRenderer;
import javax.swing.DefaultListModel;
import javax.swing.JButton;
import javax.swing.JCheckBox;
import javax.swing.JComboBox;
import javax.swing.JComponent;
import javax.swing.JDialog;
import javax.swing.JLabel;
import javax.swing.JList;
import javax.swing.JPanel;
import javax.swing.JScrollPane;
import javax.swing.JSplitPane;
import javax.swing.JTabbedPane;
import javax.swing.JTable;
import javax.swing.JTextArea;
import javax.swing.JTextField;
import javax.swing.JToggleButton;
import javax.swing.ListSelectionModel;
import javax.swing.SwingConstants;
import javax.swing.SwingUtilities;
import javax.swing.table.DefaultTableCellRenderer;
import javax.swing.table.DefaultTableModel;

/**
 * "עבודות התלמידים" — עמדת הניהול של המורה בתוך התוכנה, בלי דפדפן (נפתח מהחלון "עמדת ניהול": הכפתורים "הגשות" ו"שיעורי בית").
 *
 *   הגשות      — מי הגיש (התלמידים שהצטרפו בקוד המורה, ומחשבי המעבדה), ההגשות של מי שנבחר, והגשה פתוחה: הקוד (לשונית לכל קובץ),
 *                תוצאת בדיקת ההרצה (שגיאות / הפלט מול הפלט הרצוי), וציון 0–100 (רק לתלמיד — הגשה ממחשב מעבדה נשמרת עד סוף היום).
 *   שיעורי בית — "+ שיעורי בית חדשים": למי (תלמידים — כולם או כיתה; או מחשבי המעבדה), עד מתי, ובחירה של עד 10 שאלות מהמאגר לפי נושא
 *                (עם הנוסח של השאלה); ולכל שיעורי בית — טבלה של מי הגיש מה. לחיצה כפולה על תא פותחת את ההגשה עם הקוד.
 *
 * הכול דרך אותן כתובות של הדף בדפדפן (/v1/me/*), עם כרטיס הכניסה של המורה במחשב (Account.desk*) — רק כשהשרת יודע ("desk").
 * התלמיד רואה את שיעורי הבית בחלון מאגר התרגילים (BankHomework), ומגיש ב"שלח תשובה" — וההגשה מופיעה כאן.
 */
final class TeacherDesk extends JDialog {
    private static final long serialVersionUID = 1L;
    private static final String RLM = "\u200F";
    private static final Color INK = AccessGate.INK, MUTED = AccessGate.MUTED, BLUE = AccessGate.BLUE, GREEN = AccessGate.GREEN, WARN = AccessGate.WARN,
            LINE = AccessGate.LINE, SEL = AccessGate.BLUE_SOFT, RED = new Color(0xB42318);
    static final int MAX_ITEMS = 10;

    /** לבדיקות: החלון הפתוח */
    static volatile TeacherDesk current;

    /** מי שמוצג ברשימה של "הגשות": תלמיד (id = המייל) או מחשב מעבדה (id = מזהה העמדה) */
    static final class Person {
        boolean station;
        String id = "", name = "", sub = "";
        int fresh, total;

        @Override
        public String toString() {
            return name;
        }
    }

    private final CardLayout cards = new CardLayout();
    private final JPanel center = new JPanel(cards);
    private final JToggleButton tabSubs = tab("הגשות", "desk-tab-subs"), tabHw = tab("שיעורי בית", "desk-tab-hw");
    private final JLabel status = AccessGate.text(" ", 13, false, MUTED);

    // --- הנתונים (Account.deskData)
    volatile Map<String, Object> data;
    private final Map<String, String> bankTitles = new LinkedHashMap<String, String>();
    /** נפתח מ"מודלים חישוביים": שיעורי הבית כאן — שאלות האוטומטים (והמאגר שבוחרים ממנו); ב-DSViz — שאלות מבני הנתונים */
    final boolean automata = Account.automataApp();
    private List<Object> bankTopics, bankQuestions;

    // --- הגשות
    final DefaultListModel<Person> people = new DefaultListModel<Person>();
    final JList<Person> peopleList = new JList<Person>(people);
    final DefaultListModel<Map<String, Object>> subs = new DefaultListModel<Map<String, Object>>();
    final JList<Map<String, Object>> subsList = new JList<Map<String, Object>>(subs);
    private final JLabel subHead = AccessGate.text(" ", 15, true, INK), subResult = AccessGate.text(" ", 13, true, MUTED);
    final JTabbedPane files = new JTabbedPane();
    final JTextArea check = area(false);
    final JTextField gradeField = new JTextField(4);
    final JButton gradeSave = AccessGate.primary("שמירת ציון"), gradeClear = AccessGate.secondary("הסרת הציון");
    private final JLabel gradeNote = AccessGate.text(" ", 13, false, MUTED);
    private final JPanel gradeRow = new JPanel(new FlowLayout(FlowLayout.LEADING, 8, 0));
    private final JPanel viewer = new JPanel(new BorderLayout(0, 8));
    private final JLabel viewerEmpty = AccessGate.text("בוחרים מימין תלמיד או מחשב מעבדה, ואז הגשה — והקוד מוצג כאן.", 14, false, MUTED);
    volatile Map<String, Object> openSub;
    private String wantSub;

    // --- שיעורי בית
    final DefaultListModel<Map<String, Object>> hws = new DefaultListModel<Map<String, Object>>();
    final JList<Map<String, Object>> hwList = new JList<Map<String, Object>>(hws);
    final JTable hwTable = new JTable();
    private final JLabel hwHead = AccessGate.text(" ", 14, true, INK), hwHint = AccessGate.text(" ", 12, false, MUTED);
    final JButton hwNew = AccessGate.primary("+ שיעורי בית חדשים"), hwDelete = AccessGate.secondary("מחיקה");
    /** לכל תא בטבלה: { "su" / "st", המזהה של התלמיד / העמדה, מזהה ההגשה } — או null */
    private String[][][] cellSub = new String[0][][];

    static TeacherDesk open(Component parent, String tab) {
        TeacherDesk d = current;
        if (d == null || !d.isDisplayable()) {
            d = new TeacherDesk(parent);
            current = d;
            d.setVisible(true);
        }
        d.showTab(tab);
        AccessGate.front(d);
        return d;
    }

    private TeacherDesk(Component parent) {
        super(parent == null ? null : parent instanceof Window ? (Window) parent : SwingUtilities.getWindowAncestor(parent), "עבודות התלמידים — DSViz", ModalityType.MODELESS);
        setDefaultCloseOperation(DISPOSE_ON_CLOSE);
        JPanel root = new JPanel(new BorderLayout(0, 12));
        root.setBackground(AccessGate.PAGE);
        root.setBorder(BorderFactory.createEmptyBorder(16, 20, 14, 20));

        JPanel top = new JPanel(new BorderLayout(12, 0));
        top.setOpaque(false);
        JPanel tabs = new JPanel(new FlowLayout(FlowLayout.LEADING, 6, 0));
        tabs.setOpaque(false);
        ButtonGroup g = new ButtonGroup();
        g.add(tabSubs);
        g.add(tabHw);
        tabs.add(AccessGate.text("עבודות התלמידים", 19, true, INK));
        tabs.add(Box.createHorizontalStrut(14));
        tabs.add(tabSubs);
        tabs.add(tabHw);
        tabSubs.addActionListener(e -> showTab("subs"));
        tabHw.addActionListener(e -> showTab("hw"));
        top.add(tabs, BorderLayout.CENTER);
        JPanel right = new JPanel(new FlowLayout(FlowLayout.TRAILING, 8, 0));
        right.setOpaque(false);
        status.putClientProperty("dsviz.id", "desk-status");
        right.add(status);
        JButton refresh = AccessGate.secondary("רענון");
        refresh.putClientProperty("dsviz.id", "desk-refresh");
        refresh.addActionListener(e -> reload(null));
        right.add(refresh);
        top.add(right, BorderLayout.LINE_END);
        root.add(top, BorderLayout.NORTH);

        center.setOpaque(false);
        center.add(subsPane(), "subs");
        center.add(hwPane(), "hw");
        root.add(center, BorderLayout.CENTER);

        setContentPane(root);
        root.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        DeskLook.style(gradeField);
        DeskLook.fonts(root);
        DeskLook.scrolls(root);
        ltr(check);
        java.awt.Rectangle scr = java.awt.GraphicsEnvironment.getLocalGraphicsEnvironment().getMaximumWindowBounds();
        setSize(Math.min(1120, scr.width - 40), Math.min(720, scr.height - 40));
        setLocationRelativeTo(parent);
        addWindowListener(new java.awt.event.WindowAdapter() {
            @Override
            public void windowClosed(java.awt.event.WindowEvent e) { if (current == TeacherDesk.this) current = null; }
        });
        reload(null);
    }

    void showTab(String t) {
        boolean hw = "hw".equals(t);
        tabHw.setSelected(hw);
        tabSubs.setSelected(!hw);
        cards.show(center, hw ? "hw" : "subs");
        if (hw && bankQuestions == null) loadBank(null);
    }

    // ------------------------------------------------------------------ טעינה

    /** פעולה מול השרת ברקע, ואז done על החוט של החלון */
    private void bg(final java.util.concurrent.Callable<Account.Result> call, final java.util.function.Consumer<Account.Result> done) {
        Thread t = new Thread(() -> {
            Account.Result r;
            try { r = call.call(); } catch (Exception e) { r = new Account.Result("error", String.valueOf(e.getMessage()), null); }
            final Account.Result res = r;
            SwingUtilities.invokeLater(() -> { if (isDisplayable()) done.accept(res); });
        }, "dsviz-teacher-desk");
        t.setDaemon(true);
        t.start();
    }

    private void say(String s, Color c) {
        status.setText(RLM + (s == null || s.isEmpty() ? " " : s));
        status.setForeground(c);
    }

    private static String fail(Account.Result r) {
        return r.message == null || r.message.isEmpty() ? "אין תשובה מהשרת — בודקים את החיבור לאינטרנט ומנסים שוב." : r.message;
    }

    /** טוען הכול מחדש; then — אחרי שהרשימות עודכנו (או null) */
    void reload(final Runnable then) {
        say("טוען…", MUTED);
        bg(Account::deskData, r -> {
            if (!r.ok()) {
                say("none".equals(r.status) ? "הפעולה הזו למורה שמחובר במחשב." : fail(r), RED);
                return;
            }
            data = r.body;
            say("", MUTED);
            fillPeople();
            fillHomework();
            if (then != null) then.run();
        });
    }

    /** העותק המלא של המאגר (הנוסח והציורים) — פעם אחת לכל התוכנה, ברקע (Account.bankPreview); null — עוד לא / לא נטען */
    static volatile Map<String, Object> bankFull;
    private static volatile boolean bankFullLoading;

    private static void loadBankFull(final Runnable then) {
        if (bankFull != null || bankFullLoading) return;
        bankFullLoading = true;
        Thread t = new Thread(() -> {
            Map<String, Object> m = Account.bankPreview();
            if (m != null) bankFull = m;
            bankFullLoading = false;
            if (m != null && then != null) SwingUtilities.invokeLater(then);
        }, "dsviz-teacher-bank");
        t.setDaemon(true);
        t.start();
    }

    private void loadBank(final Runnable then) {
        loadBankFull(() -> { if (composer != null) composer.showQuestion(); });
        bg(Account::deskBank, r -> {
            if (!r.ok()) return;
            bankTopics = Json.arr(r.body.get("topics"));
            bankQuestions = Json.arr(r.body.get("questions"));
            for (Object o : bankQuestions) bankTitles.put(Json.str(Json.obj(o).get("id")), Json.str(Json.obj(o).get("title")));
            fillHomework();
            if (then != null) then.run();
        });
    }

    private List<Map<String, Object>> maps(String key) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        Map<String, Object> d = data;
        if (d != null) for (Object o : Json.arr(d.get(key))) out.add(Json.obj(o));
        return out;
    }

    private static int num(Object o) {
        return o instanceof Number ? ((Number) o).intValue() : 0;
    }

    private String className(String id) {
        for (Map<String, Object> c : maps("classes")) if (Json.str(c.get("id")).equals(id)) return Json.str(c.get("name"));
        return "";
    }

    /** שם השאלה: מהמאגר; אם עוד לא נטען — כמו שהגיע עם הגשה של תלמיד */
    String qTitle(String id) {
        String t = bankTitles.get(id);
        if (t != null && !t.isEmpty()) return t;
        for (Map<String, Object> s : maps("students"))
            for (Object o : Json.arr(s.get("work"))) if (id.equals(Json.str(Json.obj(o).get("bankId")))) return Json.str(Json.obj(o).get("title"));
        return id;
    }

    // ------------------------------------------------------------------ הגשות

    private JComponent subsPane() {
        peopleList.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
        peopleList.putClientProperty("dsviz.id", "desk-people");
        peopleList.setFixedCellHeight(46);
        peopleList.setCellRenderer(new DefaultListCellRenderer() {
            private static final long serialVersionUID = 1L;
            @Override
            public Component getListCellRendererComponent(JList<?> l, Object v, int i, boolean sel, boolean focus) {
                Person p = (Person) v;
                String badge = p.fresh > 0 ? " &nbsp;<b style='color:#2F6FED'>" + p.fresh + " חדשות</b>" : "";
                JLabel c = (JLabel) super.getListCellRendererComponent(l, "<html><div dir='rtl'><b>" + esc(p.name) + "</b>" + badge + "<br><span style='color:#5A6478'>"
                        + esc(p.sub) + "</span></div></html>", i, sel, false);
                return row(c, sel);
            }
        });
        peopleList.addListSelectionListener(e -> { if (!e.getValueIsAdjusting()) loadSubs(); });

        subsList.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
        subsList.putClientProperty("dsviz.id", "desk-subs");
        subsList.setFixedCellHeight(44);
        subsList.setCellRenderer(new DefaultListCellRenderer() {
            private static final long serialVersionUID = 1L;
            @Override
            public Component getListCellRendererComponent(JList<?> l, Object v, int i, boolean sel, boolean focus) {
                @SuppressWarnings("unchecked")
                Map<String, Object> s = (Map<String, Object>) v;
                String who = "station".equals(Json.str(s.get("from"))) ? esc(Json.str(s.get("who"))) + " · " : "";
                String grade = s.get("grade") instanceof Number ? " · <b>ציון " + num(s.get("grade")) + "</b>" : "";
                String fresh = Boolean.TRUE.equals(s.get("seen")) ? "" : " &nbsp;<b style='color:#2F6FED'>חדש</b>";
                JLabel c = (JLabel) super.getListCellRendererComponent(l, "<html><div dir='rtl'><b>" + who + esc(Json.str(Json.obj(s.get("exercise")).get("title"))) + "</b>" + fresh
                        + "<br><span style='color:#5A6478'>" + esc(resultText(Json.obj(s.get("check")), Json.str(s.get("lang")))) + " · " + esc(Roster.ago(Json.str(s.get("createdAt")))) + grade
                        + (num(s.get("n")) > 1 ? " · הוגש " + num(s.get("n")) + " פעמים" : "") + "</span></div></html>", i, sel, false);
                return row(c, sel);
            }
        });
        subsList.addListSelectionListener(e -> {
            if (e.getValueIsAdjusting()) return;
            Map<String, Object> s = subsList.getSelectedValue();
            if (s != null) openSubmission(Json.str(s.get("id")));
        });

        // ההגשה הפתוחה
        files.putClientProperty("dsviz.id", "desk-files");
        check.putClientProperty("dsviz.id", "desk-check");
        check.setRows(5);
        gradeField.putClientProperty("dsviz.id", "desk-grade");
        gradeField.setFont(DeskLook.text(Font.BOLD, 16));
        gradeField.setHorizontalAlignment(SwingConstants.CENTER);
        gradeSave.putClientProperty("dsviz.id", "desk-grade-save");
        gradeClear.putClientProperty("dsviz.id", "desk-grade-clear");
        gradeSave.addActionListener(e -> saveGrade(false));
        gradeClear.addActionListener(e -> saveGrade(true));
        gradeField.addActionListener(e -> saveGrade(false));
        gradeRow.setOpaque(false);
        gradeRow.add(AccessGate.text("ציון (0–100):", 14, true, INK));
        gradeRow.add(gradeField);
        gradeRow.add(gradeSave);
        gradeRow.add(gradeClear);
        gradeRow.add(gradeNote);
        JPanel head = AccessGate.column();
        head.add(subHead);
        head.add(Box.createVerticalStrut(2));
        head.add(subResult);
        viewer.setOpaque(false);
        viewer.add(head, BorderLayout.NORTH);
        JSplitPane code = new JSplitPane(JSplitPane.VERTICAL_SPLIT, files, titled("בדיקת ההרצה (במחשב של התלמיד)", new JScrollPane(check)));
        code.setResizeWeight(0.72);
        code.setBorder(null);
        viewer.add(code, BorderLayout.CENTER);
        viewer.add(gradeRow, BorderLayout.SOUTH);
        final JPanel viewHolder = new JPanel(new CardLayout());
        viewHolder.setOpaque(false);
        JPanel empty = new JPanel(new BorderLayout());
        empty.setOpaque(false);
        viewerEmpty.setHorizontalAlignment(SwingConstants.CENTER);
        empty.add(viewerEmpty, BorderLayout.CENTER);
        viewHolder.add(empty, "empty");
        viewHolder.add(viewer, "view");
        viewer.putClientProperty("dsviz.holder", viewHolder);

        JPanel lists = new JPanel(new GridLayout(2, 1, 0, 10));
        lists.setOpaque(false);
        lists.add(titled("מי הגיש", new JScrollPane(peopleList)));
        lists.add(titled("ההגשות", new JScrollPane(subsList)));
        lists.setPreferredSize(new Dimension(330, 100));
        JPanel p = new JPanel(new BorderLayout(12, 0));
        p.setOpaque(false);
        p.add(lists, BorderLayout.LINE_START);
        p.add(viewHolder, BorderLayout.CENTER);
        return p;
    }

    private void showViewer(boolean on) {
        JPanel holder = (JPanel) viewer.getClientProperty("dsviz.holder");
        ((CardLayout) holder.getLayout()).show(holder, on ? "view" : "empty");
    }

    private void fillPeople() {
        Person keep = peopleList.getSelectedValue();
        people.clear();
        for (Map<String, Object> s : maps("students")) {
            Person p = new Person();
            p.id = Json.str(s.get("email"));
            p.name = Json.str(s.get("name")).isEmpty() ? p.id : Json.str(s.get("name"));
            p.total = Json.arr(s.get("work")).size();
            p.fresh = num(s.get("unseen"));
            String cls = className(Json.str(s.get("classId")));
            p.sub = (cls.isEmpty() ? "תלמיד" : cls) + " · " + (p.total == 0 ? "עוד לא הגיש" : p.total == 1 ? "הגשה אחת" : p.total + " הגשות")
                    + (Boolean.TRUE.equals(s.get("left")) ? " · עזב" : "");
            if (Boolean.TRUE.equals(s.get("left")) && p.total == 0) continue;
            people.addElement(p);
        }
        for (Map<String, Object> s : maps("stations")) {
            Person p = new Person();
            p.station = true;
            p.id = Json.str(s.get("id"));
            p.name = Json.str(s.get("name")).isEmpty() ? "מחשב בלי שם" : Json.str(s.get("name"));
            p.total = num(s.get("pending"));
            p.fresh = num(s.get("unseen"));
            p.sub = "מחשב מעבדה · " + (p.total == 0 ? "אין הגשות היום" : p.total == 1 ? "הגשה אחת היום" : p.total + " הגשות היום");
            people.addElement(p);
        }
        if (people.isEmpty()) viewerEmpty.setText(RLM + "עוד אין תלמידים או מחשבי מעבדה שמחוברים אליך. נותנים להם את הקוד שלך (בחלון \"עמדת ניהול\").");
        if (keep != null) select(keep.station, keep.id);
    }

    private boolean select(boolean station, String id) {
        for (int i = 0; i < people.size(); i++) {
            Person p = people.get(i);
            if (p.station == station && p.id.equals(id)) {
                if (peopleList.getSelectedIndex() != i) peopleList.setSelectedIndex(i);
                peopleList.ensureIndexIsVisible(i);
                return true;
            }
        }
        return false;
    }

    private void loadSubs() {
        final Person p = peopleList.getSelectedValue();
        if (p == null) return;
        bg(() -> Account.deskSubmissions(p.station ? "" : p.id, p.station ? p.id : ""), r -> {
            if (peopleList.getSelectedValue() != p) return;
            subs.clear();
            if (!r.ok()) { say(fail(r), RED); return; }
            for (Object o : Json.arr(r.body.get("submissions"))) subs.addElement(Json.obj(o));
            if (subs.isEmpty()) {
                openSub = null;
                viewerEmpty.setText(RLM + (p.station ? "אין היום הגשות מהמחשב הזה (הגשה ממחשב מעבדה נשמרת עד סוף היום)." : p.name + " עוד לא הגיש תרגילים."));
                showViewer(false);
                return;
            }
            int pick = 0;
            for (int i = 0; i < subs.size(); i++) if (Json.str(subs.get(i).get("id")).equals(wantSub)) pick = i;
            wantSub = null;
            subsList.setSelectedIndex(pick);
        });
    }

    /** פותח תלמיד / מחשב מעבדה ב"הגשות", ואת ההגשה subId שלו (מהטבלה של שיעורי הבית) */
    void openPerson(boolean station, String id, String subId) {
        showTab("subs");
        wantSub = subId;
        Person cur = peopleList.getSelectedValue();
        if (cur != null && cur.station == station && cur.id.equals(id)) loadSubs();
        else select(station, id);
    }

    static String resultText(Map<String, Object> c, String lang) {
        if ("automata".equals(lang)) {   // "מודלים חישוביים": הבדיקה של הסעיפים במחשב של התלמיד
            if (c == null || !Boolean.TRUE.equals(c.get("ran"))) return "בלי בדיקה";
            return Boolean.TRUE.equals(c.get("outputMatch")) ? "כל הסעיפים עברו בדיקה" : "יש סעיפים שלא עברו בדיקה";
        }
        if (c == null || !Boolean.TRUE.equals(c.get("ran"))) return Boolean.TRUE.equals(c == null ? null : c.get("needsInput")) ? "לא נבדק (התוכנית מחכה לקלט)" : "בלי בדיקת הרצה";
        if (Boolean.FALSE.equals(c.get("compiles"))) return "לא מתקמפל";
        if (Boolean.TRUE.equals(c.get("timedOut"))) return "נעצר (לא הסתיים בזמן)";
        if (Boolean.FALSE.equals(c.get("outputMatch"))) return "רץ — הפלט שונה מהרצוי";
        if (Boolean.TRUE.equals(c.get("outputMatch"))) return "רץ — הפלט תואם";
        return "רץ";
    }

    private static Color resultColor(Map<String, Object> c) {
        if (c == null || !Boolean.TRUE.equals(c.get("ran"))) return MUTED;
        if (Boolean.FALSE.equals(c.get("compiles"))) return RED;
        if (Boolean.TRUE.equals(c.get("timedOut")) || Boolean.FALSE.equals(c.get("outputMatch"))) return WARN;
        return GREEN;
    }

    void openSubmission(final String id) {
        bg(() -> Account.deskSubmission(id), r -> {
            if (!r.ok()) { say(fail(r), RED); return; }
            Map<String, Object> s = Json.obj(r.body.get("submission"));
            openSub = s;
            boolean station = "station".equals(Json.str(s.get("from")));
            Map<String, Object> ex = Json.obj(s.get("exercise")), c = Json.obj(s.get("check"));
            subHead.setText(RLM + Json.str(s.get("who")) + "  ·  " + Json.str(ex.get("title")));
            boolean auto = "automata".equals(Json.str(s.get("lang")));
            subResult.setText(RLM + resultText(c, Json.str(s.get("lang"))) + "  ·  הוגש " + Roster.ago(Json.str(s.get("createdAt"))) + (num(s.get("n")) > 1 ? "  ·  הגשה מספר " + num(s.get("n")) : "")
                    + (station ? "  ·  ממחשב מעבדה (נשמרת עד סוף היום)" : ""));
            subResult.setForeground(resultColor(c));
            files.removeAll();
            String main = Json.str(r.body.get("main"));
            int at = 0, k = 0;
            for (Object o : Json.arr(r.body.get("files"))) {
                Map<String, Object> f = Json.obj(o);
                JTextArea a = area(true);
                a.setText(Json.str(f.get("text")));
                a.setCaretPosition(0);
                JScrollPane sp = new JScrollPane(a);
                ltr(sp);
                String path = Json.str(f.get("path"));
                files.addTab(path.substring(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1), sp);
                if (path.equals(main)) at = k;
                k++;
            }
            if (k > 0) files.setSelectedIndex(at);
            StringBuilder b = new StringBuilder();
            String err = Json.str(c.get("error")), out = Json.str(c.get("output")), exp = Json.str(c.get("expected"));
            if (auto) b.append("הבדיקה של הסעיפים (במחשב של התלמיד):\u200F\n").append(out.isEmpty() ? "(בלי בדיקה)" : out).append('\n');
            else if (!Boolean.TRUE.equals(c.get("ran"))) b.append("לא נעשתה בדיקת הרצה.");
            if (!auto && !err.isEmpty()) b.append(err).append('\n');
            if (!auto && (!out.isEmpty() || Boolean.TRUE.equals(c.get("ran")))) b.append(b.length() > 0 ? "\n" : "").append("הפלט של התוכנית:\u200F\n").append(out.isEmpty() ? "(אין פלט)" : out).append('\n');
            if (!auto && !exp.isEmpty()) b.append("\nהפלט הרצוי:\u200F\n").append(exp).append('\n');
            check.setText(b.toString());
            check.setCaretPosition(0);
            gradeRow.setVisible(!station);
            if (!station) {
                gradeField.setText(s.get("grade") instanceof Number ? String.valueOf(num(s.get("grade"))) : "");
                gradeClear.setEnabled(s.get("grade") instanceof Number);
                gradeNote.setText(RLM + (s.get("grade") instanceof Number && num(s.get("gradedN")) < num(s.get("n")) ? "הוגש שוב מאז הציון" : " "));
                gradeNote.setForeground(WARN);
            }
            showViewer(true);
            // נפתחה — כבר לא "חדשה": ברשימת ההגשות, ובמונה של מי שהגיש
            Map<String, Object> row = subsList.getSelectedValue();
            if (row != null && id.equals(Json.str(row.get("id"))) && !Boolean.TRUE.equals(row.get("seen"))) {
                row.put("seen", Boolean.TRUE);
                Person p = peopleList.getSelectedValue();
                if (p != null && p.fresh > 0) p.fresh--;
                subsList.repaint();
                peopleList.repaint();
            }
        });
    }

    private void saveGrade(boolean clear) {
        final Map<String, Object> s = openSub;
        if (s == null) return;
        Integer g = null;
        if (!clear) {
            String t = gradeField.getText().trim();
            if (!t.matches("\\d{1,3}") || Integer.parseInt(t) > 100) {
                gradeNote.setText(RLM + "הציון הוא מספר שלם בין 0 ל-100.");
                gradeNote.setForeground(RED);
                return;
            }
            g = Integer.valueOf(t);
        }
        final Integer grade = g;
        final String id = Json.str(s.get("id"));
        gradeSave.setEnabled(false);
        bg(() -> Account.deskGrade(id, grade), r -> {
            gradeSave.setEnabled(true);
            if (!r.ok()) {
                gradeNote.setText(RLM + fail(r));
                gradeNote.setForeground(RED);
                return;
            }
            s.put("grade", grade);
            s.put("gradedN", s.get("n"));
            gradeClear.setEnabled(grade != null);
            if (grade == null) gradeField.setText("");
            gradeNote.setText(RLM + (grade == null ? "הציון הוסר" : "הציון נשמר — התלמיד רואה אותו בחלון השאלה"));
            gradeNote.setForeground(GREEN);
            Map<String, Object> row = subsList.getSelectedValue();
            if (row != null && id.equals(Json.str(row.get("id")))) { row.put("grade", grade); subsList.repaint(); }
            // התקציר (הטבלה של שיעורי הבית) — מהשרת, ברקע
            bg(Account::deskData, d -> { if (d.ok()) { data = d.body; fillHomework(); } });
        });
    }

    // ------------------------------------------------------------------ שיעורי בית

    private JComponent hwPane() {
        hwNew.putClientProperty("dsviz.id", "desk-hw-new");
        hwNew.addActionListener(e -> compose());
        hwDelete.putClientProperty("dsviz.id", "desk-hw-delete");
        hwDelete.addActionListener(e -> deleteHomework());
        hwDelete.setEnabled(false);
        JPanel bar = new JPanel(new BorderLayout(10, 0));
        bar.setOpaque(false);
        JPanel left = new JPanel(new FlowLayout(FlowLayout.LEADING, 8, 0));
        left.setOpaque(false);
        left.add(hwNew);
        left.add(AccessGate.text(automata
                ? "בוחרים שאלות ממאגר המודלים החישוביים (אס\"ד, אסל\"ד, אוטומט מחסנית, מכונת טיורינג) ושולחים — לתלמידים, או למחשבי המעבדה. הם רואים אותן במאגר השאלות של \"מודלים חישוביים\" ומגישים ב\"שלח תשובה\"."
                : "בוחרים שאלות מהמאגר ושולחים — לתלמידים, או למחשבי המעבדה. הם רואים אותן בחלון מאגר התרגילים ומגישים ב\"שלח תשובה\".", 12, false, MUTED));
        bar.add(left, BorderLayout.CENTER);

        hwList.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
        hwList.putClientProperty("dsviz.id", "desk-hw-list");
        hwList.setFixedCellHeight(62);
        hwList.setCellRenderer(new DefaultListCellRenderer() {
            private static final long serialVersionUID = 1L;
            @Override
            public Component getListCellRendererComponent(JList<?> l, Object v, int i, boolean sel, boolean focus) {
                @SuppressWarnings("unchecked")
                Map<String, Object> h = (Map<String, Object>) v;
                int n = Json.arr(h.get("items")).size();
                JLabel c = (JLabel) super.getListCellRendererComponent(l, "<html><div dir='rtl'><b>" + esc(hwTitle(h)) + "</b><br><span style='color:#5A6478'>"
                        + esc(hwTo(h)) + " · " + (n == 1 ? "שאלה אחת" : n + " שאלות") + (Json.str(h.get("due")).isEmpty() ? "" : " · עד " + esc(dayMonth(Json.str(h.get("due")))))
                        + "<br>" + esc(hwProgress(h)) + "</span></div></html>", i, sel, false);
                return row(c, sel);
            }
        });
        hwList.addListSelectionListener(e -> { if (!e.getValueIsAdjusting()) fillTable(); });

        hwTable.putClientProperty("dsviz.id", "desk-hw-table");
        hwTable.setRowHeight(30);
        hwTable.setFillsViewportHeight(true);
        hwTable.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
        hwTable.setCellSelectionEnabled(true);
        hwTable.getTableHeader().setReorderingAllowed(false);
        hwTable.setDefaultRenderer(Object.class, new DefaultTableCellRenderer() {
            private static final long serialVersionUID = 1L;
            @Override
            public Component getTableCellRendererComponent(JTable t, Object v, boolean sel, boolean focus, int r, int col) {
                JLabel c = (JLabel) super.getTableCellRendererComponent(t, RLM + v, sel, false, r, col);
                boolean cell = cellAt(r, col) != null;
                c.setHorizontalAlignment(col == 0 ? SwingConstants.RIGHT : SwingConstants.CENTER);
                c.setFont(c.getFont().deriveFont(cell || col == 0 ? Font.BOLD : Font.PLAIN));
                String s = String.valueOf(v);
                if (!sel) c.setForeground(!cell ? (col == 0 ? INK : MUTED) : s.startsWith("✗") ? RED : s.startsWith("≠") || s.startsWith("⏱") ? WARN : GREEN);
                c.setToolTipText(cell ? "לחיצה כפולה פותחת את ההגשה עם הקוד" : null);
                return c;
            }
        });
        hwTable.addMouseListener(new MouseAdapter() {
            @Override
            public void mouseClicked(MouseEvent e) {
                if (e.getClickCount() < 2) return;
                openCell(hwTable.rowAtPoint(e.getPoint()), hwTable.columnAtPoint(e.getPoint()));
            }
        });
        hwTable.getInputMap().put(javax.swing.KeyStroke.getKeyStroke(java.awt.event.KeyEvent.VK_ENTER, 0), "open");
        hwTable.getActionMap().put("open", new javax.swing.AbstractAction() {
            private static final long serialVersionUID = 1L;
            public void actionPerformed(java.awt.event.ActionEvent e) { openCell(hwTable.getSelectedRow(), hwTable.getSelectedColumn()); }
        });

        JPanel tableHead = new JPanel(new BorderLayout(10, 0));
        tableHead.setOpaque(false);
        JPanel th = AccessGate.column();
        th.add(hwHead);
        th.add(hwHint);
        tableHead.add(th, BorderLayout.CENTER);
        tableHead.add(hwDelete, BorderLayout.LINE_END);
        JPanel track = new JPanel(new BorderLayout(0, 8));
        track.setOpaque(false);
        track.add(tableHead, BorderLayout.NORTH);
        track.add(new JScrollPane(hwTable), BorderLayout.CENTER);

        JScrollPane hl = new JScrollPane(hwList, JScrollPane.VERTICAL_SCROLLBAR_AS_NEEDED, JScrollPane.HORIZONTAL_SCROLLBAR_NEVER);
        hl.setPreferredSize(new Dimension(330, 100));
        JPanel mid = new JPanel(new BorderLayout(12, 0));
        mid.setOpaque(false);
        mid.add(titled("שיעורי הבית ששלחת", hl), BorderLayout.LINE_START);
        mid.add(track, BorderLayout.CENTER);
        JPanel p = new JPanel(new BorderLayout(0, 12));
        p.setOpaque(false);
        p.add(bar, BorderLayout.NORTH);
        p.add(mid, BorderLayout.CENTER);
        return p;
    }

    static boolean forStations(Map<String, Object> h) {
        return "stations".equals(Json.str(h.get("to")));
    }

    static String hwTitle(Map<String, Object> h) {
        String t = Json.str(h.get("title"));
        if (!t.isEmpty()) return t;
        String at = Json.str(h.get("createdAt"));
        try {
            java.time.ZonedDateTime z = java.time.Instant.parse(at).atZone(java.time.ZoneId.of("Asia/Jerusalem"));
            return "שיעורי בית " + z.getDayOfMonth() + "." + z.getMonthValue();
        } catch (Exception e) {
            return "שיעורי בית";
        }
    }

    /** "2027-01-08" → "8.1" */
    private static String dayMonth(String ymd) {
        String[] p = ymd.split("-");
        try {
            return p.length == 3 ? Integer.parseInt(p[2]) + "." + Integer.parseInt(p[1]) : ymd;
        } catch (NumberFormatException e) {
            return ymd;
        }
    }

    private String hwTo(Map<String, Object> h) {
        if (forStations(h)) return "למחשבי המעבדה";
        String c = Json.str(h.get("classId"));
        return c.isEmpty() ? "לכל התלמידים" : "לכיתה " + className(c);
    }

    /** התלמידים הפעילים ששיעורי הבית ניתנו להם */
    private List<Map<String, Object>> hwStudents(Map<String, Object> h) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        String c = Json.str(h.get("classId"));
        for (Map<String, Object> s : maps("students"))
            if (!Boolean.TRUE.equals(s.get("left")) && (c.isEmpty() || c.equals(Json.str(s.get("classId"))))) out.add(s);
        return out;
    }

    /** ההגשה האחרונה של התלמיד לשאלה מהמאגר (work ממוין מהחדש לישן), או null */
    private static Map<String, Object> workOf(Map<String, Object> student, String bankId) {
        for (Object o : Json.arr(student.get("work"))) if (bankId.equals(Json.str(Json.obj(o).get("bankId")))) return Json.obj(o);
        return null;
    }

    /** מי הגיש היום ממחשבי המעבדה שאלות משיעורי הבית: מפתח (עמדה|שם) → { who, station, stationName, work: bankId → ההגשה } */
    private Map<String, Map<String, Object>> stationSubmitters(Map<String, Object> h) {
        Map<String, Map<String, Object>> by = new LinkedHashMap<String, Map<String, Object>>();
        List<Object> items = Json.arr(h.get("items"));
        for (Map<String, Object> w : maps("stationWork")) {
            String b = Json.str(w.get("bankId"));
            if (b.isEmpty() || !items.contains(b)) continue;
            String key = Json.str(w.get("station")) + "|" + Json.str(w.get("who")).trim().toLowerCase();
            Map<String, Object> x = by.get(key);
            if (x == null) {
                x = new LinkedHashMap<String, Object>();
                x.put("who", Json.str(w.get("who")));
                x.put("station", Json.str(w.get("station")));
                x.put("stationName", Json.str(w.get("stationName")));
                x.put("work", new LinkedHashMap<String, Object>());
                by.put(key, x);
            }
            Map<String, Object> m = Json.obj(x.get("work"));
            if (!m.containsKey(b)) m.put(b, w);
        }
        return by;
    }

    private String hwProgress(Map<String, Object> h) {
        List<Object> items = Json.arr(h.get("items"));
        if (forStations(h)) {
            int n = stationSubmitters(h).size();
            return n == 0 ? "עוד לא הגישו היום" : "הגישו היום " + n;
        }
        List<Map<String, Object>> list = hwStudents(h);
        int full = 0, part = 0;
        for (Map<String, Object> s : list) {
            int k = 0;
            for (Object id : items) if (workOf(s, Json.str(id)) != null) k++;
            if (k == items.size()) full++;
            else if (k > 0) part++;
        }
        return "הגישו הכול: " + full + " מתוך " + list.size() + (part > 0 ? " · בחלקן: " + part : "");
    }

    private void fillHomework() {
        Map<String, Object> keep = hwList.getSelectedValue();
        String keepId = keep == null ? "" : Json.str(keep.get("id"));
        hws.clear();
        // רק שיעורי הבית של התוכנה הזו: ב"מודלים חישוביים" — של האוטומטים, וב-DSViz — של מבני הנתונים
        for (Map<String, Object> h : maps("homework")) if ("automata".equals(Json.str(h.get("app"))) == automata) hws.addElement(h);
        int at = -1;
        for (int i = 0; i < hws.size(); i++) if (Json.str(hws.get(i).get("id")).equals(keepId)) at = i;
        if (at < 0 && !hws.isEmpty()) at = 0;
        if (at >= 0) hwList.setSelectedIndex(at);
        fillTable();
    }

    private static String mark(Map<String, Object> w) {
        String r = Json.str(w.get("result"));
        String m = "ok".equals(r) ? "✓" : "diff".equals(r) ? "≠" : "err".equals(r) ? "✗" : "time".equals(r) ? "⏱" : "•";
        return w.get("grade") instanceof Number ? m + " " + num(w.get("grade")) : m;
    }

    private String[] cellAt(int r, int c) {
        return r >= 0 && r < cellSub.length && c >= 0 && c < cellSub[r].length ? cellSub[r][c] : null;
    }

    private void openCell(int r, int c) {
        String[] x = cellAt(r, c);
        if (x != null) openPerson("st".equals(x[0]), x[1], x[2]);
    }

    /** הטבלה של שיעורי הבית שנבחרו: שורה לכל תלמיד (או לכל מי שהגיש ממחשב מעבדה), עמודה לכל שאלה */
    private void fillTable() {
        Map<String, Object> h = hwList.getSelectedValue();
        hwDelete.setEnabled(h != null);
        if (h == null) {
            hwHead.setText(RLM + (data == null ? " " : "עוד לא שלחת שיעורי בית"));
            hwHint.setText(RLM + (data == null ? " " : "לוחצים על \"+ שיעורי בית חדשים\", בוחרים למי ואילו שאלות — ושולחים."));
            hwTable.setModel(new DefaultTableModel());
            cellSub = new String[0][][];
            return;
        }
        List<Object> items = Json.arr(h.get("items"));
        boolean st = forStations(h);
        List<String> cols = new ArrayList<String>();
        cols.add(st ? "מי הגיש" : "תלמיד");
        if (st) cols.add("מחשב");
        cols.add("הגיש");
        int first = cols.size();
        for (Object id : items) cols.add(qTitle(Json.str(id)));
        List<Object[]> rows = new ArrayList<Object[]>();
        List<String[][]> ids = new ArrayList<String[][]>();
        if (st) {
            for (Map<String, Object> x : stationSubmitters(h).values()) {
                Object[] row = new Object[cols.size()];
                String[][] rid = new String[cols.size()][];
                Map<String, Object> work = Json.obj(x.get("work"));
                row[0] = Json.str(x.get("who"));
                row[1] = Json.str(x.get("stationName"));
                row[2] = work.size() + "/" + items.size();
                for (int i = 0; i < items.size(); i++) {
                    Map<String, Object> w = work.get(Json.str(items.get(i))) == null ? null : Json.obj(work.get(Json.str(items.get(i))));
                    row[first + i] = w == null ? "–" : mark(w);
                    if (w != null) rid[first + i] = new String[] { "st", Json.str(x.get("station")), Json.str(w.get("id")) };
                }
                rows.add(row);
                ids.add(rid);
            }
        } else {
            for (Map<String, Object> s : hwStudents(h)) {
                Object[] row = new Object[cols.size()];
                String[][] rid = new String[cols.size()][];
                row[0] = Json.str(s.get("name")).isEmpty() ? Json.str(s.get("email")) : Json.str(s.get("name"));
                int k = 0;
                for (int i = 0; i < items.size(); i++) {
                    Map<String, Object> w = workOf(s, Json.str(items.get(i)));
                    row[first + i] = w == null ? "–" : mark(w);
                    if (w != null) {
                        k++;
                        rid[first + i] = new String[] { "su", Json.str(s.get("email")), Json.str(w.get("id")) };
                    }
                }
                row[1] = k + "/" + items.size();
                rows.add(row);
                ids.add(rid);
            }
        }
        DefaultTableModel m = new DefaultTableModel(rows.toArray(new Object[0][]), cols.toArray()) {
            private static final long serialVersionUID = 1L;
            @Override
            public boolean isCellEditable(int r, int c) { return false; }
        };
        cellSub = ids.toArray(new String[0][][]);
        hwTable.setModel(m);
        hwTable.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        if (hwTable.getColumnCount() > 0) hwTable.getColumnModel().getColumn(0).setPreferredWidth(170);
        hwHead.setText(RLM + hwTitle(h) + "  ·  " + hwTo(h) + "  ·  " + hwProgress(h));
        hwHint.setText(RLM + (rows.isEmpty()
                ? (st ? "עוד לא הגישו היום ממחשבי המעבדה. במחשב במעבדה רואים את השאלות בחלון מאגר התרגילים, ומגישים ב\"שלח תשובה\" עם השם."
                        : "עוד אין תלמידים שמחוברים אליך" + (Json.str(h.get("classId")).isEmpty() ? "" : " בכיתה הזו") + ". תלמיד מצטרף עם הקוד שלך.")
                : "✓ תואם · ≠ פלט שונה · ✗ לא מתקמפל · • בלי בדיקה · מספר = ציון · – לא הוגש.  לחיצה כפולה על סימן פותחת את הקוד."
                        + (st ? "  (נשמר עד סוף היום.)" : "")));
    }

    private void deleteHomework() {
        final Map<String, Object> h = hwList.getSelectedValue();
        if (h == null) return;
        if (!AccessGate.ask(this, "למחוק את שיעורי הבית?", "\"" + hwTitle(h) + "\" יימחקו — התלמידים לא יראו אותם יותר. ההגשות והציונים נשארים.", "מחיקה", "ביטול")) return;
        Map<String, Object> b = new LinkedHashMap<String, Object>();
        b.put("op", "delete");
        b.put("id", Json.str(h.get("id")));
        bg(() -> Account.deskHomework(b), r -> {
            if (!r.ok()) { say(fail(r), RED); return; }
            reload(() -> say("שיעורי הבית נמחקו (ההגשות והציונים נשארו)", GREEN));
        });
    }

    // ------------------------------------------------------------------ שיעורי בית חדשים

    /** לבדיקות: החלון של "שיעורי בית חדשים" שפתוח עכשיו */
    volatile Composer composer;

    private void compose() {
        if (data == null) return;
        if (bankQuestions == null) {
            say("טוען את המאגר…", MUTED);
            loadBank(() -> { say("", MUTED); compose(); });
            return;
        }
        composer = new Composer();
        composer.setVisible(true);
    }

    /** "8.1" / "8.1.2027" / "8/1/27" / "2027-01-08" → "2027-01-08"; ריק → ""; לא תאריך → null */
    static String parseDue(String text, java.time.LocalDate today) {
        String t = text == null ? "" : text.trim();
        if (t.isEmpty()) return "";
        try {
            if (t.matches("\\d{4}-\\d{2}-\\d{2}")) return java.time.LocalDate.parse(t).toString();
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("(\\d{1,2})[./](\\d{1,2})(?:[./](\\d{2}|\\d{4}))?").matcher(t);
            if (!m.matches()) return null;
            int d = Integer.parseInt(m.group(1)), mo = Integer.parseInt(m.group(2));
            int y = m.group(3) == null ? today.getYear() : m.group(3).length() == 2 ? 2000 + Integer.parseInt(m.group(3)) : Integer.parseInt(m.group(3));
            java.time.LocalDate date = java.time.LocalDate.of(y, mo, d);
            if (m.group(3) == null && date.isBefore(today)) date = date.plusYears(1);   // "8.1" בדצמבר — ינואר הבא
            return date.toString();
        } catch (RuntimeException e) {
            return null;
        }
    }

    final class Composer extends JDialog {
        private static final long serialVersionUID = 1L;
        final JToggleButton toStudents = tab("תלמידים", "hw-to-students"), toStations = tab("מחשבי המעבדה", "hw-to-stations");
        final JComboBox<String> cls = new JComboBox<String>();
        private final List<String> classIds = new ArrayList<String>();
        final JTextField due = DeskLook.field(8, "למשל 8.1"), title = DeskLook.field(18, "שיעורי בית והתאריך של היום"), search = DeskLook.field(14, "חיפוש בכל המאגר…");
        /** סינון לפי רמה: הכול / קל / בינוני / קשה */
        final JToggleButton[] levels = { new DeskLook.Seg(RLM + "הכול", true), new DeskLook.Seg(RLM + "קל", true), new DeskLook.Seg(RLM + "בינוני", true),
                new DeskLook.Seg(RLM + "קשה", true) };
        private int levelIndex;
        final DefaultListModel<Map<String, Object>> topics = new DefaultListModel<Map<String, Object>>();
        /** הרשימות ברוחב החלון (בלי גלילה הצידה — שם ארוך מקוצר עם …, ולא נחתך מחוץ לתצוגה) */
        final JList<Map<String, Object>> topicList = new JList<Map<String, Object>>(topics) {
            private static final long serialVersionUID = 1L;
            @Override
            public boolean getScrollableTracksViewportWidth() { return true; }
        };
        final DefaultListModel<Map<String, Object>> questions = new DefaultListModel<Map<String, Object>>();
        final JList<Map<String, Object>> questionList = new JList<Map<String, Object>>(questions) {
            private static final long serialVersionUID = 1L;
            @Override
            public boolean getScrollableTracksViewportWidth() { return true; }

            @Override
            public String getToolTipText(MouseEvent e) {   // השם המלא כשהוא מקוצר
                int i = locationToIndex(e.getPoint());
                return i < 0 ? null : Json.str(questions.get(i).get("title"));
            }
        };
        /** הנוסח של השאלה שנבחרה, כמו אצל התלמיד (DeskQuestionView) */
        final DeskQuestionView preview = new DeskQuestionView();
        private final JScrollPane previewScroll = new JScrollPane(preview);
        final Set<String> chosen = new LinkedHashSet<String>();
        /** הנוסח שכבר הגיע מהשרת (כשהעותק המלא של המאגר לא נטען): מזהה → {title, text} */
        private final Map<String, Map<String, Object>> fetched = new java.util.HashMap<String, Map<String, Object>>();
        private final JLabel error = AccessGate.text(" ", 13, true, RED), toNote = AccessGate.text(" ", 12, false, MUTED),
                listNote = AccessGate.text(" ", 12, false, MUTED);
        /** "נבחרו": תווית לכל שאלה שנבחרה, עם ✕ להסרה */
        private final JPanel pickedRow = new JPanel(new FlowLayout(FlowLayout.LEADING, 6, 4));
        private final JLabel picked = AccessGate.text(" ", 13, true, INK);
        final JButton send = AccessGate.primary("שליחה");
        private final JLabel clsLabel = AccessGate.text("לכיתה:", 14, true, INK);

        Composer() {
            super(TeacherDesk.this, "שיעורי בית חדשים", ModalityType.APPLICATION_MODAL);
            setDefaultCloseOperation(DISPOSE_ON_CLOSE);
            loadBankFull(this::showQuestion);
            JPanel root = new JPanel(new BorderLayout(0, 12));
            root.setBackground(AccessGate.PAGE);
            root.setBorder(BorderFactory.createEmptyBorder(16, 20, 14, 20));

            // ---- הכותרת, ומי מקבל / עד מתי / כותרת — בכרטיס אחד
            int kids = 0;
            for (Map<String, Object> s : maps("students")) if (!Boolean.TRUE.equals(s.get("left"))) kids++;
            toStudents.setText(RLM + "תלמידים (" + kids + ")");
            toStations.setText(RLM + "מחשבי המעבדה (" + maps("stations").size() + ")");
            ButtonGroup g = new ButtonGroup();
            g.add(toStudents);
            g.add(toStations);
            toStudents.setSelected(true);
            toStudents.addActionListener(e -> target());
            toStations.addActionListener(e -> target());
            cls.addItem(RLM + "כל התלמידים שלי");
            classIds.add("");
            for (Map<String, Object> c : maps("classes")) {
                cls.addItem(RLM + Json.str(c.get("name")));
                classIds.add(Json.str(c.get("id")));
            }
            cls.putClientProperty("dsviz.id", "hw-class");
            due.putClientProperty("dsviz.id", "hw-due");
            due.setToolTipText("לא חובה. למשל 8.1 או 8.1.2027");
            title.putClientProperty("dsviz.id", "hw-title");
            title.setToolTipText("לא חובה. בלי כותרת: \"שיעורי בית\" והתאריך של היום");
            JPanel row1 = new JPanel(new FlowLayout(FlowLayout.LEADING, 8, 0));
            row1.setOpaque(false);
            row1.add(label("למי שולחים"));
            row1.add(toStudents);
            row1.add(toStations);
            row1.add(Box.createHorizontalStrut(14));
            row1.add(clsLabel);
            row1.add(cls);
            JPanel row2 = new JPanel(new FlowLayout(FlowLayout.LEADING, 8, 0));
            row2.setOpaque(false);
            row2.add(label("להגשה עד"));
            row2.add(due);
            row2.add(AccessGate.text("(לא חובה)", 12, false, MUTED));
            row2.add(Box.createHorizontalStrut(14));
            row2.add(label("כותרת"));
            row2.add(title);
            row2.add(AccessGate.text("(לא חובה)", 12, false, MUTED));
            AccessGate.Rounded settings = new AccessGate.Rounded(Color.WHITE, LINE, 16);
            settings.setLayout(new BoxLayout(settings, BoxLayout.Y_AXIS));
            settings.setBorder(BorderFactory.createEmptyBorder(12, 14, 12, 14));
            for (JComponent c : new JComponent[] { row1, toNote, row2 }) c.setAlignmentX(Component.RIGHT_ALIGNMENT);
            settings.add(row1);
            settings.add(Box.createVerticalStrut(4));
            settings.add(indent(toNote));
            settings.add(Box.createVerticalStrut(10));
            settings.add(row2);
            JPanel head = AccessGate.column();
            JLabel h1 = AccessGate.text("שיעורי בית חדשים", 21, true, INK);
            head.add(h1);
            head.add(AccessGate.text("בוחרים למי לשלוח, ומסמנים עד " + MAX_ITEMS + " שאלות מהמאגר. בצד שמאל — השאלה בדיוק כמו שהתלמיד יראה אותה.", 13, false, MUTED));
            head.add(Box.createVerticalStrut(10));
            head.add(settings);
            root.add(head, BorderLayout.NORTH);

            // ---- נושאים | שאלות (חיפוש, רמה, סימון) | השאלה כמו אצל התלמיד
            for (Object o : bankTopics) topics.addElement(Json.obj(o));
            topicList.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
            topicList.putClientProperty("dsviz.id", "hw-topics");
            topicList.setFixedCellHeight(36);
            topicList.setCellRenderer(new DefaultListCellRenderer() {
                private static final long serialVersionUID = 1L;
                @Override
                public Component getListCellRendererComponent(JList<?> l, Object v, int i, boolean sel, boolean focus) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> t = (Map<String, Object>) v;
                    int n = chosenIn(Json.str(t.get("id")));
                    JLabel c = (JLabel) super.getListCellRendererComponent(l, RLM + Json.str(t.get("title")) + (n > 0 ? "  · " + n : ""), i, sel, false);
                    c.setFont(c.getFont().deriveFont(n > 0 || sel ? Font.BOLD : Font.PLAIN, 14f));
                    Component r = row(c, sel);
                    if (n > 0 && !sel) c.setForeground(BLUE);
                    return r;
                }
            });
            topicList.addListSelectionListener(e -> {
                if (e.getValueIsAdjusting()) return;
                if (topicList.getSelectedIndex() >= 0 && !search.getText().trim().isEmpty()) search.setText("");
                fillQuestions();
            });
            questionList.setSelectionMode(ListSelectionModel.SINGLE_SELECTION);
            questionList.putClientProperty("dsviz.id", "hw-questions");
            questionList.setFixedCellHeight(40);
            questionList.setToolTipText("");   // השם המלא בריחוף (getToolTipText)
            questionList.setCellRenderer(new QuestionRow());
            questionList.addMouseListener(new MouseAdapter() {
                @Override
                public void mousePressed(MouseEvent e) {
                    int i = questionList.locationToIndex(e.getPoint());
                    if (i < 0 || !questionList.getCellBounds(i, i).contains(e.getPoint())) return;
                    // לחיצה על תיבת הסימון (בצד ימין) מסמנת; לחיצה על השם — מציגה, ולחיצה כפולה מסמנת
                    java.awt.Rectangle b = questionList.getCellBounds(i, i);
                    boolean onBox = b.x + b.width - e.getX() < 40;
                    if (onBox ? e.getClickCount() == 1 : e.getClickCount() == 2) toggle(Json.str(questions.get(i).get("id")));
                }
            });
            questionList.getInputMap().put(javax.swing.KeyStroke.getKeyStroke(java.awt.event.KeyEvent.VK_SPACE, 0), "toggle");
            questionList.getActionMap().put("toggle", new javax.swing.AbstractAction() {
                private static final long serialVersionUID = 1L;
                public void actionPerformed(java.awt.event.ActionEvent e) {
                    Map<String, Object> q = questionList.getSelectedValue();
                    if (q != null) toggle(Json.str(q.get("id")));
                }
            });
            questionList.addListSelectionListener(e -> { if (!e.getValueIsAdjusting()) showQuestion(); });
            search.putClientProperty("dsviz.id", "hw-search");
            search.getDocument().addDocumentListener(new javax.swing.event.DocumentListener() {
                public void insertUpdate(javax.swing.event.DocumentEvent e) { fillQuestions(); }
                public void removeUpdate(javax.swing.event.DocumentEvent e) { fillQuestions(); }
                public void changedUpdate(javax.swing.event.DocumentEvent e) { fillQuestions(); }
            });
            ButtonGroup lg = new ButtonGroup();
            JPanel levelRow = new JPanel(new FlowLayout(FlowLayout.LEADING, 4, 0));
            levelRow.setOpaque(false);
            for (int i = 0; i < levels.length; i++) {
                final int k = i;
                lg.add(levels[i]);
                levels[i].putClientProperty("dsviz.id", "hw-level-" + i);
                levels[i].addActionListener(e -> level(k));
                levelRow.add(levels[i]);
            }
            levels[0].setSelected(true);
            DeskLook.style(cls);
            preview.message("בוחרים נושא, ואז מסמנים שאלות (עד " + MAX_ITEMS + ").\nכאן מוצגת השאלה בדיוק כמו שהתלמיד רואה אותה.");
            preview.putClientProperty("dsviz.id", "hw-preview");
            previewScroll.setBorder(BorderFactory.createEmptyBorder());
            previewScroll.getVerticalScrollBar().setUnitIncrement(18);
            previewScroll.getViewport().setBackground(AccessGate.PAGE);
            JScrollPane tl = new JScrollPane(topicList, JScrollPane.VERTICAL_SCROLLBAR_AS_NEEDED, JScrollPane.HORIZONTAL_SCROLLBAR_NEVER);
            tl.setBorder(BorderFactory.createEmptyBorder());
            JScrollPane ql = new JScrollPane(questionList, JScrollPane.VERTICAL_SCROLLBAR_AS_NEEDED, JScrollPane.HORIZONTAL_SCROLLBAR_NEVER);
            ql.setBorder(BorderFactory.createEmptyBorder());
            JPanel filters = new JPanel(new BorderLayout(0, 6));
            filters.setOpaque(false);
            filters.setBorder(BorderFactory.createEmptyBorder(0, 0, 6, 0));
            filters.add(search, BorderLayout.NORTH);
            filters.add(levelRow, BorderLayout.CENTER);
            JPanel qBody = new JPanel(new BorderLayout());
            qBody.setOpaque(false);
            qBody.add(filters, BorderLayout.NORTH);
            qBody.add(ql, BorderLayout.CENTER);
            qBody.add(indent(listNote), BorderLayout.SOUTH);
            JPanel left = new JPanel(new BorderLayout(10, 0));
            left.setOpaque(false);
            JComponent topicsCard = pane("נושא", tl);
            topicsCard.setPreferredSize(new Dimension(190, 100));
            left.add(topicsCard, BorderLayout.LINE_START);
            JComponent qCard = pane("השאלות — מסמנים בתיבה (או רווח / לחיצה כפולה)", qBody);
            qCard.setPreferredSize(new Dimension(400, 100));
            left.add(qCard, BorderLayout.CENTER);
            JPanel mid = new JPanel(new BorderLayout(10, 0));
            mid.setOpaque(false);
            mid.add(left, BorderLayout.LINE_START);
            mid.add(pane("השאלה, כמו שהתלמיד רואה אותה", previewScroll), BorderLayout.CENTER);
            root.add(mid, BorderLayout.CENTER);

            // ---- נבחרו (עם ✕), שגיאה, ושליחה
            send.putClientProperty("dsviz.id", "hw-send");
            send.addActionListener(e -> send());
            JButton cancel = AccessGate.secondary("ביטול");
            cancel.addActionListener(e -> dispose());
            picked.putClientProperty("dsviz.id", "hw-picked");
            error.putClientProperty("dsviz.id", "hw-error");
            pickedRow.setOpaque(false);
            JPanel notes = AccessGate.column();
            JPanel pr = new JPanel(new BorderLayout(6, 0));
            pr.setOpaque(false);
            pr.add(picked, BorderLayout.LINE_START);
            pr.add(pickedRow, BorderLayout.CENTER);
            pr.setAlignmentX(Component.RIGHT_ALIGNMENT);
            notes.add(pr);
            notes.add(error);
            JPanel south = new JPanel(new BorderLayout(10, 0));
            south.setOpaque(false);
            south.add(notes, BorderLayout.CENTER);
            JPanel btns = new JPanel(new FlowLayout(FlowLayout.TRAILING, 8, 0));
            btns.setOpaque(false);
            btns.add(send);
            btns.add(cancel);
            south.add(btns, BorderLayout.LINE_END);
            root.add(south, BorderLayout.SOUTH);

            setContentPane(root);
            root.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
            DeskLook.fonts(root);
            DeskLook.scrolls(root);
            java.awt.Rectangle scr = java.awt.GraphicsEnvironment.getLocalGraphicsEnvironment().getMaximumWindowBounds();
            setSize(Math.min(1240, scr.width - 60), Math.min(760, scr.height - 60));
            setLocationRelativeTo(TeacherDesk.this);
            if (!topics.isEmpty()) topicList.setSelectedIndex(0);
            target();
            count();
            addWindowListener(new java.awt.event.WindowAdapter() {
                @Override
                public void windowClosed(java.awt.event.WindowEvent e) { if (composer == Composer.this) composer = null; }
            });
        }

        private JLabel label(String s) {
            return AccessGate.text(s + ":", 14, true, INK);
        }

        private JComponent indent(JComponent c) {
            c.setBorder(BorderFactory.createEmptyBorder(0, 8, 0, 8));
            return c;
        }

        /** כרטיס לבן עם כותרת קטנה — לכל אחת משלוש העמודות */
        private JComponent pane(String head, JComponent body) {
            AccessGate.Rounded card = new AccessGate.Rounded(Color.WHITE, LINE, 16);
            card.setLayout(new BorderLayout(0, 6));
            card.setBorder(BorderFactory.createEmptyBorder(10, 10, 10, 10));
            card.add(AccessGate.text(head, 13, true, MUTED), BorderLayout.NORTH);
            body.setOpaque(false);
            card.add(body, BorderLayout.CENTER);
            return card;
        }

        private int chosenIn(String topic) {
            int n = 0;
            for (Object q : bankQuestions) if (chosen.contains(Json.str(Json.obj(q).get("id"))) && Json.str(Json.obj(q).get("topic")).equals(topic)) n++;
            return n;
        }

        /** סינון לפי רמה: 0 — הכול, 1 — קל, 2 — בינוני, 3 — קשה */
        void level(int i) {
            levelIndex = i;
            levels[i].setSelected(true);
            fillQuestions();
        }

        private String level(String l) {
            return "easy".equals(l) ? "קל" : "medium".equals(l) ? "בינוני" : "hard".equals(l) ? "קשה" : l;
        }

        /** שורה ברשימת השאלות: תיבת סימון, השם, ותווית הרמה בצבע */
        private final class QuestionRow extends JPanel implements javax.swing.ListCellRenderer<Map<String, Object>> {
            private static final long serialVersionUID = 1L;
            private final JCheckBox box = new JCheckBox();
            private final JLabel name = new JLabel();
            private DeskQuestionView.Chip chip;
            private final JPanel chipBox = new JPanel(new BorderLayout());

            QuestionRow() {
                super(new BorderLayout(6, 0));
                box.setOpaque(false);
                box.setFocusable(false);
                box.setIcon(DeskLook.box(false));
                box.setSelectedIcon(DeskLook.box(true));
                chipBox.setOpaque(false);
                add(box, BorderLayout.LINE_START);
                add(name, BorderLayout.CENTER);
                add(chipBox, BorderLayout.LINE_END);
                setBorder(BorderFactory.createCompoundBorder(BorderFactory.createMatteBorder(0, 0, 1, 0, LINE), BorderFactory.createEmptyBorder(0, 8, 0, 8)));
                applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
            }

            @Override
            public Component getListCellRendererComponent(JList<? extends Map<String, Object>> l, Map<String, Object> v, int i, boolean sel, boolean focus) {
                boolean on = chosen.contains(Json.str(v.get("id")));
                box.setSelected(on);
                name.setText(RLM + Json.str(v.get("title")));
                name.setFont(DeskLook.text(on ? Font.BOLD : Font.PLAIN, 14));
                name.setForeground(INK);
                chipBox.removeAll();
                chip = new DeskQuestionView.Chip(level(Json.str(v.get("level"))));
                chipBox.add(chip, BorderLayout.CENTER);
                setBackground(sel ? SEL : on ? new Color(0xF5F8FF) : Color.WHITE);
                return this;
            }
        }

        private void target() {
            boolean st = toStations.isSelected();
            clsLabel.setVisible(!st && classIds.size() > 1);
            cls.setVisible(!st && classIds.size() > 1);
            toNote.setText(RLM + (st
                    ? "כל מחשבי המעבדה שמחוברים אליך: מי שיושב ליד המחשב רואה את השאלות ומגיש עם השם שלו. השאלות מופיעות כשפותחים את התוכנה או את המאגר, ובלחיצה על \"רענון\" שבתוך המאגר. מחשב שלא פתחו בו את המאגר תוך 5 דקות מרגע שהן הופיעו — הן יורדות ממנו, ואפשר לשלוח שוב. ההגשות נשמרות עד סוף היום."
                    : "התלמידים שהצטרפו אליך בקוד המורה: רואים את שיעורי הבית בכל מחשב שבו הם מחוברים, וההגשות והציונים נשמרים."));
            count();
        }

        /** השאלות של הנושא (או, כשמחפשים — מכל המאגר), לפי הרמה שנבחרה; קודם הקלות */
        private void fillQuestions() {
            Map<String, Object> keep = questionList.getSelectedValue();
            String q = search.getText().trim().toLowerCase(java.util.Locale.ROOT);
            Map<String, Object> t = topicList.getSelectedValue();
            int lv = levelIndex;
            String wantLevel = lv == 1 ? "easy" : lv == 2 ? "medium" : lv == 3 ? "hard" : "";
            questions.clear();
            List<Map<String, Object>> list = new ArrayList<Map<String, Object>>();
            for (Object o : bankQuestions) {
                Map<String, Object> m = Json.obj(o);
                if (!wantLevel.isEmpty() && !wantLevel.equals(Json.str(m.get("level")))) continue;
                if (!q.isEmpty()) {
                    String hay = (Json.str(m.get("title")) + " " + Json.str(m.get("id"))).toLowerCase(java.util.Locale.ROOT);
                    boolean all = true;
                    for (String w : q.split("\\s+")) if (!hay.contains(w)) { all = false; break; }
                    if (all) list.add(m);
                } else if (t != null && Json.str(m.get("topic")).equals(Json.str(t.get("id")))) list.add(m);
            }
            final List<String> order = java.util.Arrays.asList("easy", "medium", "hard");
            java.util.Collections.sort(list, (a, b) -> {
                int d = order.indexOf(Json.str(a.get("level"))) - order.indexOf(Json.str(b.get("level")));
                return d != 0 ? d : Json.str(a.get("title")).compareTo(Json.str(b.get("title")));
            });
            for (Map<String, Object> m : list) questions.addElement(m);
            if (!q.isEmpty() && topicList.getSelectedIndex() >= 0) topicList.clearSelection();
            listNote.setText(RLM + (list.isEmpty() ? (q.isEmpty() ? "אין שאלות ברמה הזו בנושא." : "לא נמצאו שאלות.")
                    : (list.size() == 1 ? "שאלה אחת" : list.size() + " שאלות") + (q.isEmpty() ? "" : " מכל המאגר")));
            if (keep != null && questions.contains(keep)) questionList.setSelectedValue(keep, true);
        }

        void toggle(String id) {
            if (chosen.contains(id)) chosen.remove(id);
            else if (chosen.size() >= MAX_ITEMS) { error.setText(RLM + "עד " + MAX_ITEMS + " שאלות בשיעורי בית אחד."); return; }
            else chosen.add(id);
            error.setText(" ");
            questionList.repaint();
            topicList.repaint();
            count();
        }

        private void count() {
            int n = chosen.size();
            String word = n == 1 ? "שאלה אחת" : n + " שאלות";
            picked.setText(RLM + (n == 0 ? "עוד לא נבחרו שאלות." : "נבחרו " + word + ":"));
            pickedRow.removeAll();
            for (final String id : chosen) {
                String t = qTitle(id);
                JButton b = DeskLook.chip(RLM + (t.length() > 28 ? t.substring(0, 28) + "…" : t) + "  ×");
                b.setToolTipText("להוריד מהרשימה: " + t);
                b.setFocusable(false);
                b.addActionListener(e -> toggle(id));
                pickedRow.add(b);
            }
            pickedRow.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
            pickedRow.revalidate();
            pickedRow.repaint();
            send.setText(RLM + (toStations.isSelected() ? "שליחה למחשבי המעבדה" : "שליחה לתלמידים") + (n > 0 ? " (" + word + ")" : ""));
            send.setEnabled(n > 0);
        }

        /** מציג את השאלה שנבחרה: מיד מהעותק המלא של המאגר; בלעדיו — מהשרת (פעם אחת לכל שאלה) */
        void showQuestion() {
            final Map<String, Object> q = questionList.getSelectedValue();
            if (q == null) return;
            final String id = Json.str(q.get("id")), title = Json.str(q.get("title")), lv = level(Json.str(q.get("level")));
            final boolean cs = Account.client.get().contains("-vs");
            Map<String, Object> full = bankFull;
            if (full != null && full.get(id) instanceof Map) {
                Map<String, Object> e = Json.obj(full.get(id));
                Object v = cs && e.get("cs") instanceof Map ? e.get("cs") : e.get("java");
                if (v instanceof Map && Json.obj(v).get("q") instanceof Map) {
                    preview.show(title, lv, Json.obj(Json.obj(v).get("q")));
                    previewScroll.getVerticalScrollBar().setValue(0);
                    return;
                }
            }
            Map<String, Object> got = fetched.get(id);
            if (got != null) {
                preview.showText(title, lv, Json.str(got.get("text")));
                return;
            }
            preview.showText(title, lv, "טוען את השאלה…");
            bg(() -> Account.deskQuestion(id, cs), r -> {
                if (r.ok()) fetched.put(id, r.body);
                if (questionList.getSelectedValue() != q || !isDisplayable()) return;
                if (r.ok()) preview.showText(title, lv, Json.str(r.body.get("text")));
                else preview.message(fail(r));
            });
        }

        void send() {
            String d = parseDue(due.getText(), java.time.LocalDate.now(java.time.ZoneId.of("Asia/Jerusalem")));
            if (d == null) { error.setText(RLM + "תאריך ההגשה לא ברור. כותבים יום וחודש, למשל 8.1 — או משאירים ריק."); return; }
            final boolean st = toStations.isSelected();
            final Map<String, Object> b = new LinkedHashMap<String, Object>();
            b.put("op", "save");
            b.put("to", st ? "stations" : "students");
            b.put("classId", st || cls.getSelectedIndex() < 0 ? "" : classIds.get(cls.getSelectedIndex()));
            b.put("items", new ArrayList<Object>(chosen));
            b.put("title", title.getText().trim());
            b.put("due", d);
            send.setEnabled(false);
            error.setText(" ");
            bg(() -> Account.deskHomework(b), r -> {
                if (!r.ok()) {
                    send.setEnabled(true);
                    error.setText(RLM + fail(r));
                    return;
                }
                final String id = Json.str(r.body.get("id"));
                final int n = chosen.size();
                dispose();
                reload(() -> {
                    for (int i = 0; i < hws.size(); i++) if (Json.str(hws.get(i).get("id")).equals(id)) hwList.setSelectedIndex(i);
                    say("שיעורי הבית נשלחו " + (st ? "למחשבי המעבדה" : "לתלמידים") + " (" + (n == 1 ? "שאלה אחת" : n + " שאלות") + ")", GREEN);
                });
            });
        }
    }

    // ------------------------------------------------------------------ רכיבים קטנים

    private static String esc(String s) {
        return s == null ? "" : s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    /** לשונית / בחירה: הנבחרת כחולה מלאה (DeskLook.Seg) */
    private static JToggleButton tab(String text, String id) {
        JToggleButton b = new DeskLook.Seg(RLM + text, false);
        b.putClientProperty("dsviz.id", id);
        return b;
    }

    private static Component row(JLabel c, boolean sel) {
        c.setHorizontalAlignment(SwingConstants.RIGHT);
        c.setBorder(BorderFactory.createCompoundBorder(BorderFactory.createMatteBorder(0, 0, 1, 0, LINE), BorderFactory.createEmptyBorder(2, 10, 2, 10)));
        c.setBackground(sel ? SEL : Color.WHITE);
        c.setForeground(INK);
        c.setOpaque(true);
        return c;
    }

    private static JTextArea area(boolean code) {
        JTextArea a = new JTextArea();
        a.setEditable(false);
        a.setFont(new Font(code ? Font.MONOSPACED : Font.DIALOG, Font.PLAIN, 14));
        a.setLineWrap(!code);
        a.setWrapStyleWord(true);
        a.setBorder(BorderFactory.createEmptyBorder(8, 10, 8, 10));
        if (code) a.setComponentOrientation(ComponentOrientation.LEFT_TO_RIGHT);
        return a;
    }

    private static void ltr(JComponent c) {
        c.applyComponentOrientation(ComponentOrientation.LEFT_TO_RIGHT);
    }

    private static JPanel titled(String title, JComponent body) {
        JPanel p = new JPanel(new BorderLayout(0, 4));
        p.setOpaque(false);
        JLabel l = AccessGate.text(title, 13, true, MUTED);
        p.add(l, BorderLayout.NORTH);
        p.add(body, BorderLayout.CENTER);
        return p;
    }
}
