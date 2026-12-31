package unit4.collectionsLib;

import java.awt.BasicStroke;
import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.Component;
import java.awt.ComponentOrientation;
import java.awt.Dimension;
import java.awt.FlowLayout;
import java.awt.Font;
import java.awt.FontMetrics;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.GraphicsEnvironment;
import java.awt.KeyboardFocusManager;
import java.awt.Point;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.Shape;
import java.awt.event.ActionEvent;
import java.awt.event.ActionListener;
import java.awt.event.KeyEvent;
import java.io.File;
import java.awt.geom.Path2D;
import java.awt.image.BufferedImage;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import javax.swing.AbstractAction;
import javax.swing.BorderFactory;
import javax.swing.BoxLayout;
import javax.swing.ButtonGroup;
import javax.swing.Icon;
import javax.swing.InputMap;
import javax.swing.JButton;
import javax.swing.JComponent;
import javax.swing.JFrame;
import javax.swing.JLabel;
import javax.swing.JPanel;
import javax.swing.JScrollPane;
import javax.swing.JSlider;
import javax.swing.JTextField;
import javax.swing.JToggleButton;
import javax.swing.KeyStroke;
import javax.swing.ScrollPaneConstants;
import javax.swing.SwingConstants;
import javax.swing.SwingUtilities;
import javax.swing.Timer;
import javax.swing.event.ChangeEvent;
import javax.swing.event.ChangeListener;
import javax.swing.text.BadLocationException;
import javax.swing.text.DefaultHighlighter;
import javax.swing.text.Highlighter;
import javax.swing.text.JTextComponent;

import unit4.collectionsLib.Model.Frame;
import unit4.collectionsLib.Model.Kind;
import unit4.collectionsLib.Model.Step;

/**
 * החלון של "הרצה ויזואלית":
 * משמאל — הקוד, ומתחתיו מעקב המשתנים והפלט; מימין, בכל הגובה — התצוגה הוויזואלית
 * (ובתרגיל רקורסיה גם לשונית "רקורסיה"). מתקדמים צעד אחר צעד.
 */
final class Viewer extends JFrame {

    static void open() {
        Timing.mark("Viewer.open התחיל");
        Theme.install();
        Timing.mark("Theme.install הסתיים");
        if (!License.allowViewer()) {   // נעילה לתשלום (כבויה כל עוד השרת לא הפעיל אותה): התוכנית ממשיכה לרוץ כרגיל, בלי החלון
            Recorder.stopVisual();
            Keyboard.noViewer();   // קלט רק מהקונסול, כמו בהרצה רגילה
            Recorder.viewerReady.countDown();
            String ready = System.getProperty(Splash.READY_PROPERTY);
            if (ready != null) {
                try { new java.io.File(ready).createNewFile(); } catch (java.io.IOException ignored) {}
            }
            return;
        }
        Viewer v = new Viewer();
        Timing.mark("Viewer נבנה");
        v.setVisible(true);
        Timing.mark("החלון גלוי");
        Recorder.viewerReady.countDown();
        String ready = System.getProperty(Splash.READY_PROPERTY);
        if (ready != null) {   // מסמן לחלון ה"טוען" (בתהליך האב) שאפשר לסגור אותו
            try { new java.io.File(ready).createNewFile(); } catch (java.io.IOException ignored) {}
        }
    }

    // ------------------------------------------------------------ מצב

    /** האינדקסים (ב-Recorder) של הצעדים שמוצגים — כולם, או ("לדלג על פונקציות") רק השורות של main */
    private final List<Integer> vis = new ArrayList<Integer>();
    private int known = 0, pos = -1;
    private boolean hasLines, adjusting;
    /** "לדלג על פונקציות": רק השורות של main; שורה שקוראת לפעולה של התלמיד מוצגת אחרי שהפעולה הסתיימה (בלי השורות שבתוכה) */
    private boolean skipCalls;
    /** inFunction = התוכנית כבר נכנסה לפעולה (לא main); mainOnly = הסתיימה בלי פעולות; showMain = "גם main" */
    private boolean inFunction, mainOnly, showMain;
    /** לשונית "רקורסיה" רק בתרגיל ברקורסיה: בקובץ התרגיל כתוב "רקורסיה" (בהערה — כך נוצר תרגיל ברקורסיה) */
    private final JToggleButton mainBtn = new SwitchButton("להציג גם main");
    private int angle;
    private boolean finished;
    private final Spin busy = new Spin(true);
    private final Spin overlay = new Spin(false);

    // ------------------------------------------------------------ רכיבים

    private final JSlider timeline = new JSlider(0, 0, 0);
    private final StepBadge counter = new StepBadge();
    private final JButton prevBtn, nextBtn, playBtn;
    private final JSlider speed = new JSlider(1, 10, 6);
    private final JPanel modePanel;
    private final JToggleButton allBtn = new SegButton("שורה שורה"), skipBtn = new SegButton("לדלג על פונקציות");
    private final Timer player;


    private final CodePane code = new CodePane();
    private final Gutter gutter = new Gutter();
    private final JLabel codeSub = new JLabel(" ");
    private final CallPaint.Strip callStrip = new CallPaint.Strip();
    private String codeKey;
    private Object codeHighlight;
    private int codeLine = -1;
    /** "כל שורה": השורה שתרוץ בצעד הבא (חץ עדין ליד המספר), או -1 */
    private int nextLine = -1;
    /** מה שמצויר עכשיו (unitSig) — ציור מחדש כשמגיעה הפעולה של השורה / הצעד שאחריה */
    private String shownSig = "";

    private final StructPanel structs = new StructPanel();
    private final ObjDock objDock = new ObjDock();
    /** תרשים המחלקות (הורשה / הכלה בין מחלקות של התלמיד) — קטן בתחתית, והתרשים המלא בבועה (Poly) */
    private final ClassDiagram classDiagram = new ClassDiagram();
    private final RecursionPanel recursion = new RecursionPanel();
    private final StructPanel miniStructs = new StructPanel();
    private final JPanel miniBox = new JPanel(new BorderLayout());
    private final JPanel viewPages = new JPanel(new java.awt.CardLayout());
    private boolean recursionShown;
    private final JLabel zoomLabel = new JLabel("100%");

    private final JLabel varsSub = new JLabel(" ");
    /** מעקב המשתנים: הפעולה שרצה — ורשימה לבחירת פעולה שמחכה (VarsPanel / FrameViz) */
    private final VarsPanel varsPanel = new VarsPanel(varsSub, code);


    private final ConsolePane console = new ConsolePane();

    // ------------------------------------------------------------ קלט מהמקלדת (Keyboard)

    private final InputBar inputBar = new InputBar();
    private final JPanel leftBox = new JPanel(new BorderLayout(0, 8));
    /** הצעדים שבהם התוכנית חיכתה לקלט (השורה שקוראת) — מוצגים תמיד, כמו צעדי הקלט עצמם */
    private final Set<Integer> waitPoints = new HashSet<Integer>();
    /** האינדקסים (ב-Recorder) של צעדי הקלט — בשביל הצבע של מה שהוקלד, בפלט */
    private final List<Integer> inputSteps = new ArrayList<Integer>();
    private boolean inputShown, inputFocused, followEnd;
    private int shownWait = -1, shownWaitStep = -1, pulse, blinkTick, errorAt = -1;
    /** הצעד שמוצג הוא צעד השגיאה: השורה בקוד מסומנת באדום (ולא בצהוב של "השורה הנוכחית") */
    private boolean errorShown;
    private final ErrorBar errorBar = new ErrorBar();
    private final WarnBar warnBar = new WarnBar();
    private final JPanel alerts = new JPanel(new BorderLayout(0, 6));
    /** if / for / while שנסגרים מיד ב-";": הקבצים שכבר נסרקו, האזהרות לפי הסדר { קובץ, שורה, המשפט }, והשורות המסומנות בכל קובץ */
    private final java.util.Set<String> warnScanned = new java.util.HashSet<String>();
    private final List<String[]> emptyWarns = new ArrayList<String[]>();
    private final java.util.Map<String, java.util.Set<Integer>> warnLines = new java.util.HashMap<String, java.util.Set<Integer>>();

    /**
     * סידור החלקים: המשתמש גורר חלק מהכותרת שלו למקום אחר, גורר את הקווים לגודל שהוא רוצה — והכול נשמר לפעם הבאה.
     * על המסך: כל צומת בעץ הוא DockSplit (שני צדדים וקו גרירה), והגדלים נקבעים רק מה-ratio שבעץ
     */
    private Dock dock;
    private final Map<String, Card> cards = new java.util.LinkedHashMap<String, Card>();
    private final JPanel dockHolder = new JPanel(new BorderLayout());
    private final DropHint dropHint = new DropHint();
    /** הסידור ("split") או חלק אחד מוגדל לכל החלון ("max") */
    private final JPanel stage = new JPanel(new java.awt.CardLayout());
    private final JPanel maxHolder = new JPanel(new BorderLayout());
    private Card maximized;

    private static final String TITLE = "הרצה ויזואלית — מבני נתונים";

    /** סרגל השליטה (למעלה) קטן ב-20% מהגודל הרגיל — שיתפוס פחות מקום */
    static final float BAR = 0.8f;

    static Font barFont(Font f) {
        return f.deriveFont(f.getSize2D() * BAR);
    }

    private Viewer() {
        super(TITLE);
        // גודל אחד לכל החלון (קוד, תצוגה, משתנים, פלט) — כמו שנבחר בפעם הקודמת
        double z0 = Theme.savedZoom("viewer");
        Theme.zoom = z0;
        Theme.visZoom = z0;
        Theme.varsZoom = z0;
        Theme.outZoom = z0;
        varsPanel.zoomChanged();
        setDefaultCloseOperation(EXIT_ON_CLOSE);
        setIconImage(appIcon());

        // --- סרגל השליטה
        prevBtn = button("הקודם", new Glyph(Glyph.PREV), false, "צעד קודם  (חץ ימינה)");
        nextBtn = button("הבא", new Glyph(Glyph.NEXT), true, "הצעד הבא  (חץ שמאלה / רווח)");
        nextBtn.setHorizontalTextPosition(SwingConstants.LEADING);
        playBtn = button("הפעלה", new Glyph(Glyph.PLAY), false, "התקדמות אוטומטית  (P)");
        playBtn.setHorizontalTextPosition(SwingConstants.LEADING);
        prevBtn.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { prev(); } });
        nextBtn.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { next(); } });
        playBtn.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { togglePlay(); } });

        speed.setFocusable(false);
        speed.setOpaque(false);
        speed.setPreferredSize(new Dimension(72, 20));
        speed.setToolTipText("מהירות ההפעלה האוטומטית");
        JLabel speedLabel = label("מהירות", barFont(Theme.small), Theme.MUTED);

        JPanel nav = row(8);
        nav.add(prevBtn);
        nav.add(nextBtn);
        nav.add(Box(10));
        nav.add(playBtn);
        nav.add(speedLabel);
        nav.add(speed);
        nav.add(Box(10));
        nav.add(zoomTools());
        nav.add(Box(4));
        nav.add(videoButton());

        timeline.setFocusable(false);
        timeline.setOpaque(false);
        timeline.setToolTipText("גוררים כדי לעבור לכל צעד");
        timeline.addChangeListener(new ChangeListener() {
            public void stateChanged(ChangeEvent e) {
                if (!adjusting && timeline.getValue() != pos) showPos(timeline.getValue());
            }
        });

        ButtonGroup g = new ButtonGroup();
        for (JToggleButton b : new JToggleButton[] { allBtn, skipBtn }) g.add(b);
        allBtn.setSelected(true);
        allBtn.setToolTipText("כל שורה בקוד היא צעד — גם השורות בתוך הפעולות, עם המשתנים");
        skipBtn.setToolTipText("רק השורות של main: קריאה לפעולה — צעד אחד, שמראה את המצב אחרי שהפעולה הסתיימה");
        allBtn.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { setSkipCalls(false); } });
        skipBtn.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { setSkipCalls(true); } });
        modePanel = new Pill(new Color(0xEDF0F5), Theme.BORDER);
        modePanel.setLayout(new FlowLayout(FlowLayout.CENTER, 0, 0));
        modePanel.setBorder(BorderFactory.createEmptyBorder(2, 2, 2, 2));
        modePanel.add(allBtn);
        modePanel.add(skipBtn);
        modePanel.setVisible(false);   // רק כשיש בתוכנית פעולות של התלמיד (ושורות)

        // פס המידע: מספר הצעד, "שורה שורה / לדלג על פונקציות", ומתג "להציג גם main" — בתוך מסגרת לבנה אחת
        JPanel info = new Pill(Color.WHITE, Theme.BORDER);
        info.setLayout(new FlowLayout(FlowLayout.LEADING, 0, 0));
        info.setBorder(BorderFactory.createEmptyBorder(2, 5, 2, 5));
        info.add(busy);
        info.add(counter);
        info.add(new Divider(modePanel));
        info.add(modePanel);
        info.add(new Divider(mainBtn));
        mainBtn.setToolTipText("להציג גם את הצעדים של main (בניית המבנים — המעטפת). בלי זה המעקב מתחיל בפעולה שכתבתם");
        mainBtn.addActionListener(new ActionListener() {
            public void actionPerformed(ActionEvent e) {
                showMain = mainBtn.isSelected();
                Theme.saveBool("viewer.showMain", showMain);   // נשאר כמו שהמשתמש בחר גם בהרצות הבאות
                recursion.setHideMain(!showMain);
                rebuildVisible();
            }
        });
        mainBtn.setVisible(false);
        // "להציג גם main" — דלוק כברירת מחדל; רק אם המשתמש כיבה, הוא נשאר כבוי
        showMain = Theme.savedBool("viewer.showMain", true);
        mainBtn.setSelected(showMain);
        recursion.setHideMain(!showMain);
        info.add(mainBtn);

        // בקצה הסרגל, אחרי פס המידע: "תמכו בפרויקט" — כפתור שקט באותו גובה (BorderLayout — שניהם נמתחים לאותו גובה)
        Donate donate = new Donate();
        JPanel end = new JPanel(new BorderLayout(10, 0));
        end.setOpaque(false);
        end.add(info, BorderLayout.CENTER);
        end.add(donate, BorderLayout.LINE_END);

        // שורה אחת כשיש מקום; בחלון צר (מסך קטן / Mac) — פס המידע יורד לשורה שנייה, במקום שהרכיבים יעלו זה על זה
        final JPanel bar = new JPanel(new BarLayout(13, 6));
        bar.setOpaque(false);
        bar.add(nav);
        bar.add(timeline);
        bar.add(end);
        bar.addComponentListener(new java.awt.event.ComponentAdapter() {
            private Boolean last;
            public void componentResized(java.awt.event.ComponentEvent e) {
                boolean two = BarLayout.twoRows(bar);
                if (last == null || two != last) {
                    last = two;
                    bar.revalidate();
                    bar.repaint();
                }
            }
        });

        JPanel north = new JPanel(new BorderLayout(0, 10));
        north.setOpaque(false);
        north.add(bar, BorderLayout.NORTH);
        // התוכנית נעצרה בשגיאה: פס אדום מתחת לסרגל — מהרגע שזה ידוע (גם בצעד הראשון), עם השורה ועם "מעבר לשגיאה"
        // ומעליו פס צהוב: if / for / while שנסגרים מיד ב-";" (EmptyBody) — הקוד רץ, אבל כנראה לא עושה את מה שהתכוונו
        errorBar.setVisible(false);
        warnBar.setVisible(false);
        alerts.setOpaque(false);
        alerts.add(warnBar, BorderLayout.NORTH);
        alerts.add(errorBar, BorderLayout.SOUTH);
        alerts.setVisible(false);
        north.add(alerts, BorderLayout.SOUTH);

        // --- הקוד
        code.setEditable(false);
        code.setBackground(Color.WHITE);
        code.setFont(Theme.z(Theme.mono));
        code.setForeground(Theme.TEXT);
        code.setFocusable(false);
        code.setMargin(new java.awt.Insets(6, 10, 6, 10));
        code.setHighlighter(new DefaultHighlighter());
        JScrollPane codeScroll = scroll(code);
        codeScroll.setRowHeaderView(gutter);
        // מעל הקוד: הפס של הקריאות לפעולות עזר (רק בהרצה שיש בה כאלה)
        JPanel codeBody = new JPanel(new BorderLayout());
        codeBody.setOpaque(false);
        callStrip.setVisible(false);
        codeBody.add(callStrip, BorderLayout.NORTH);
        codeBody.add(codeScroll, BorderLayout.CENTER);
        Card codeCard = new Card("code", "הקוד", codeSub, null, codeBody);

        // --- התצוגה הוויזואלית
        JScrollPane structScroll = scroll(structs);
        structScroll.setHorizontalScrollBarPolicy(ScrollPaneConstants.HORIZONTAL_SCROLLBAR_AS_NEEDED);
        // שתי לשוניות: המבנים, ומעקב הרקורסיה (כל קריאה = כרטיס)
        JScrollPane recScroll = scroll(recursion);
        JPanel structPage = new JPanel(new BorderLayout());
        structPage.setOpaque(false);
        structPage.add(structScroll, BorderLayout.CENTER);
        JPanel structSouth = new JPanel(new BorderLayout());
        structSouth.setOpaque(false);
        JPanel southTop = new JPanel(new BorderLayout());
        southTop.setOpaque(false);
        southTop.add(objDock, BorderLayout.NORTH);
        JPanel diagramRow = new JPanel(new BorderLayout());   // תרשים המחלקות — בצד ימין, מתחת למבנים
        diagramRow.setOpaque(false);
        diagramRow.setBorder(BorderFactory.createEmptyBorder(4, 8, 6, 12));
        diagramRow.add(classDiagram, BorderLayout.EAST);
        southTop.add(diagramRow, BorderLayout.CENTER);
        structSouth.add(southTop, BorderLayout.NORTH);
        structSouth.add(legend(), BorderLayout.CENTER);
        structPage.add(structSouth, BorderLayout.SOUTH);
        JPanel recPage = new JPanel(new BorderLayout());
        recPage.setOpaque(false);
        recPage.add(recursion.header(), BorderLayout.NORTH);   // איזו רקורסיה זו, ואיפה אנחנו (וברקורסיה כפולה — עץ הקריאות)
        recPage.add(recScroll, BorderLayout.CENTER);
        // מתחת לכרטיסים: המבנים (מערך, מחסנית...) כמו שהם בשלב הזה — בקטן
        JPanel south = new JPanel(new BorderLayout());
        south.setOpaque(false);
        miniStructs.setFitHeight(true);
        JScrollPane miniScroll = scroll(miniStructs);
        miniScroll.applyComponentOrientation(ComponentOrientation.LEFT_TO_RIGHT);
        miniBox.setOpaque(false);
        miniBox.setBorder(BorderFactory.createMatteBorder(1, 0, 0, 0, Theme.BORDER));
        JLabel miniTitle = label("המבנים בשלב הזה", Theme.smallBold, Theme.MUTED);
        miniTitle.setBorder(BorderFactory.createEmptyBorder(4, 10, 0, 10));
        miniBox.add(miniTitle, BorderLayout.NORTH);
        miniBox.add(miniScroll, BorderLayout.CENTER);
        miniBox.setPreferredSize(new Dimension(100, 200));
        miniBox.setVisible(false);
        south.add(miniBox, BorderLayout.CENTER);
        recPage.add(south, BorderLayout.SOUTH);
        viewPages.setOpaque(false);
        viewPages.add(structPage, "structs");
        viewPages.add(recPage, "recursion");
        Card structCard = new Card("view", "התצוגה הוויזואלית", null, null, viewPages);
        recScroll.applyComponentOrientation(ComponentOrientation.LEFT_TO_RIGHT);

        // --- מעקב משתנים
        Card varsCard = new Card("vars", "מעקב משתנים", varsSub, null, varsPanel);

        // --- פלט
        console.setEditable(false);
        console.setBackground(Color.WHITE);
        console.setFont(Theme.zo(Theme.mono));
        console.setForeground(Theme.TEXT);
        console.setMargin(new java.awt.Insets(6, 10, 6, 10));
        JScrollPane consoleScroll = scroll(console);
        Card outCard = new Card("out", "פלט", label("\u200ESystem.out\u200E עד הצעד הזה", Theme.small, Theme.MUTED), null, consoleScroll);

        // --- סידור (על המסך). הרגיל: מימין — התצוגה הוויזואלית, הכי גדולה ולכל הגובה; משמאל למעלה — הקוד, ומתחתיו מעקב
        // המשתנים והפלט. המשתמש משנה: גורר חלק מהכותרת שלו אל צד של חלק אחר (או אל האמצע — החלפת מקומות), וגורר את הקווים
        // לגודל שהוא רוצה; הסידור נשמר לפעם הבאה ("פריסה רגילה" בסרגל מחזיר). הסידור עצמו פיזי — שמאל / ימין כמו בעץ,
        // גם כשהחלון מימין לשמאל (DockSplit).
        cards.put("code", codeCard);
        if (Recorder.lineMode) cards.put("vars", varsCard);
        cards.put("out", outCard);
        cards.put("view", structCard);
        dock = Dock.parse(Theme.savedText(dockKey()), cards.keySet());
        if (dock == null) dock = defaultDock(true);
        // הסידור, או חלק אחד מוגדל לכל החלון (הכפתור בכותרת שלו / לחיצה כפולה על הכותרת; Esc חוזר)
        stage.setOpaque(false);
        maxHolder.setOpaque(false);
        dockHolder.setOpaque(false);
        stage.add(dockHolder, "split");
        stage.add(maxHolder, "max");
        buildDock();   // לפני שקובעים את כיוון החלון (מימין לשמאל) — כדי שגם החלקים יקבלו אותו
        // מתחת לכול: הפס "התוכנית מחכה לקלט" (רק כשהיא מחכה)
        leftBox.setOpaque(false);
        leftBox.add(stage, BorderLayout.CENTER);
        inputBar.setVisible(false);
        leftBox.add(inputBar, BorderLayout.SOUTH);
        JComponent main = leftBox;

        JPanel root = new JPanel(new BorderLayout(0, 10));
        root.setBackground(Theme.BG);
        root.setBorder(BorderFactory.createEmptyBorder(12, 14, 12, 14));
        root.add(north, BorderLayout.NORTH);
        root.add(main, BorderLayout.CENTER);
        setContentPane(root);

        root.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        // הקוד, הפלט והמבנים — משמאל לימין (מספרי השורות משמאל לקוד)
        for (JComponent c : new JComponent[] { codeScroll, consoleScroll, structScroll, inputBar.field })
            c.applyComponentOrientation(ComponentOrientation.LEFT_TO_RIGHT);
        varsPanel.leftToRight();   // מעקב המשתנים: שמות המשתנים בצד שמאל
        getLayeredPane().add(dropHint, javax.swing.JLayeredPane.DRAG_LAYER);

        keys();
        player = new Timer(600, new ActionListener() {
            public void actionPerformed(ActionEvent e) {
                // בסוף הצעדים: עוצרים — חוץ מכשהתוכנית עוד רצה (אחרי קלט: הצעדים הבאים בדרך), אז מחכים להם
                if (pos < vis.size() - 1) next();
                else if (finished || inputShown || !playWaits) togglePlay();
                player.setDelay(delay());
            }
        });
        new Timer(200, new ActionListener() {
            public void actionPerformed(ActionEvent e) { poll(); }
        }).start();
        // ספינר טעינה: על כל החלון עד שמגיע הצעד הראשון, וקטן ליד המונה כל עוד התוכנית עוד רצה
        setGlassPane(overlay);
        overlay.setVisible(true);
        new Timer(40, new ActionListener() {
            public void actionPerformed(ActionEvent e) {
                angle = (angle + 12) % 360;
                if (overlay.isVisible()) overlay.repaint();
                if (busy.isVisible()) busy.repaint();
                if (inputShown && code.inputWait > 0 && ++pulse % 2 == 0) {   // התגית "מחכה לקלט" נושמת
                    Rectangle r = CondPaint.lineRect(code, code.inputWait);
                    if (r != null) code.repaint(0, r.y - 6, code.getWidth(), r.height + 12);
                }
                if (recursionShown && recursion.warning() && ++blinkTick % 2 == 0) recursion.banner.repaint();   // הנורה של "הרקורסיה לא נעצרת" מהבהבת
                if (code.skipLine > 0 && ++blinkTick % 2 == 0) {   // הנורה של "הלולאה לא רצה" מהבהבת
                    Rectangle r = CondPaint.lineRect(code, code.skipLine);
                    if (r != null) code.repaint(0, r.y - 8, code.getWidth(), r.height + 16);
                }
            }
        }).start();

        // גודל החלון לפי המסך (גם במסכים קטנים ובהגדלת תצוגה של Windows)
        Rectangle scr = GraphicsEnvironment.getLocalGraphicsEnvironment().getMaximumWindowBounds();
        int w = Math.min(1440, scr.width * 92 / 100), h = Math.min(900, scr.height * 92 / 100);
        setMinimumSize(new Dimension(Math.min(760, scr.width), Math.min(520, scr.height)));
        setSize(Math.max(w, Math.min(900, scr.width)), Math.max(h, Math.min(600, scr.height)));
        setLocationRelativeTo(null);
        // התוכנית מתחילה / מפסיקה לחכות לקלט מהמקלדת — מיד (ולא רק בבדיקה התקופתית)
        Keyboard.listen(new Runnable() {
            public void run() { poll(); }
        });
        poll();
    }

    // ------------------------------------------------------------ בניית רכיבים

    private static JPanel row(int gap) {
        JPanel p = new JPanel(new FlowLayout(FlowLayout.LEADING, gap, 0));
        p.setOpaque(false);
        return p;
    }

    private static Component Box(int w) {
        return javax.swing.Box.createHorizontalStrut(w);
    }

    private static JLabel label(String text, Font f, Color c) {
        JLabel l = new JLabel(text);
        l.setFont(f);
        l.setForeground(c);
        return l;
    }

    private static JButton button(String text, Icon icon, boolean primary, String tip) {
        JButton b = new JButton(text, icon);
        b.setFont(barFont(Theme.uiBold));
        b.setFocusable(false);
        b.setIconTextGap(6);
        b.setToolTipText(tip);
        b.putClientProperty("FlatLaf.style", primary
                ? "background: #2F6FED; foreground: #FFFFFF; hoverBackground: #2457C5; pressedBackground: #1E4AA8;"
                  + " borderWidth: 0; arc: 10; margin: 4,12,4,12"
                : "background: #FFFFFF; hoverBackground: #F0F3F8; borderColor: #D5DBE5; arc: 10; margin: 4,11,4,11");
        return b;
    }

    private static JScrollPane scroll(JComponent c) {
        JScrollPane s = new JScrollPane(c) {
            @Override
            protected void processMouseWheelEvent(java.awt.event.MouseWheelEvent e) {
                if (!e.isControlDown()) super.processMouseWheelEvent(e);   // Ctrl + גלגלת = הגדלה / הקטנה, לא גלילה
            }
        };
        s.setBorder(BorderFactory.createEmptyBorder());
        s.setViewportBorder(null);
        s.getViewport().setBackground(Color.WHITE);
        s.getVerticalScrollBar().setUnitIncrement(16);
        s.getHorizontalScrollBar().setUnitIncrement(16);
        return s;
    }

    // ------------------------------------------------------------ סרטון של ההרצה (SVG)

    /** כמה צעדים לכל היותר בסרטון אחד (הרצה ארוכה מאוד — רק ההתחלה) */
    static final int VIDEO_MAX = 1500;
    /** בזמן הכנת הסרטון: החלון עובר צעד-צעד בעצמו — בלי ניווט, בלי צעדים חדשים */
    private boolean exporting, videoCancel;
    private final VideoVeil veil = new VideoVeil();

    /** הכפתור "סרטון" בסרגל: שומר את כל ההרצה כקובץ SVG שמתנגן בדפדפן (הקוד והתצוגה הוויזואלית זה לצד זה) */
    private JComponent videoButton() {
        JButton b = small("סרטון", "הורדת ההרצה כסרטון — קובץ SVG שמתנגן בכל דפדפן: הקוד והתצוגה הוויזואלית זה לצד זה, צעד אחר צעד");
        b.setIcon(new DownloadIcon());
        b.setIconTextGap(5);
        b.setFont(barFont(Theme.smallBold));
        b.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { askVideo(); } });
        JPanel p = new Pill(Color.WHITE, Theme.BORDER);
        p.setLayout(new FlowLayout(FlowLayout.CENTER, 0, 0));
        p.setBorder(BorderFactory.createEmptyBorder(1, 2, 1, 2));
        p.add(b);
        return p;
    }

    /** כמה צעדים יש בסרטון במצב skip (בלי לשנות את מה שמוצג בחלון) */
    private int videoSteps(boolean skip) {
        boolean was = skipCalls;
        skipCalls = skip;
        int n = 0;
        try {
            for (int i = 0; i < known; i++) if (visible(Recorder.step(i))) n++;
        } finally {
            skipCalls = was;
        }
        return n;
    }

    /** שם הקובץ של הקוד (בלי הסיומת) — לשם הסרטון ולכותרת שלו */
    private String videoBase() {
        for (int i : vis) {
            Step s = Recorder.step(i);
            if (s != null && s.where != null && s.where.file != null) {
                String f = s.where.file;
                int dot = f.lastIndexOf('.');
                return dot > 0 ? f.substring(0, dot) : f;
            }
        }
        return "DSViz";
    }

    private static String videoMode(boolean skip) {
        return skip ? "לדלג על פונקציות" : "שורה שורה";
    }

    /** "סרטון": בחירת מה להציג (כשיש פעולות), איפה לשמור — ואז הכנת הקובץ */
    private void askVideo() {
        if (exporting || vis.isEmpty()) return;
        if (player.isRunning()) togglePlay();
        final boolean choose = modePanel.isVisible();
        JPanel msg = new JPanel();
        msg.setLayout(new BoxLayout(msg, BoxLayout.Y_AXIS));
        msg.setOpaque(false);
        JLabel head = label("סרטון של ההרצה", Theme.big, Theme.TEXT);
        JLabel text = label("<html><div style='width:390px'>קובץ שמתנגן בכל דפדפן — הקוד והתצוגה הוויזואלית זה לצד זה, צעד אחר צעד."
                + " בדפדפן אפשר לעצור ולעבור בין הצעדים: רווח, חצים. הסרטון כולל את כל ההרצה, גם צעדים שעוד לא הגעתם אליהם בחלון.</div></html>", Theme.ui, Theme.TEXT);
        for (JComponent c : new JComponent[] { head, text }) { c.setAlignmentX(Component.RIGHT_ALIGNMENT); msg.add(c); msg.add(javax.swing.Box.createVerticalStrut(8)); }
        final javax.swing.JRadioButton all = new javax.swing.JRadioButton("שורה שורה — כל השורות, גם אלה שבתוך הפעולות");
        final javax.swing.JRadioButton skip = new javax.swing.JRadioButton("לדלג על פונקציות — רק השורות של main (קריאה לפעולה = צעד אחד)");
        final JLabel count = label(" ", Theme.small, Theme.MUTED);
        final Runnable recount = new Runnable() {
            public void run() {
                int n = videoSteps(choose && skip.isSelected());
                String t = "בסרטון: " + Math.min(n, VIDEO_MAX) + " צעדים";
                if (n > VIDEO_MAX) t += " (ההרצה ארוכה — " + VIDEO_MAX + " הצעדים הראשונים מתוך " + n + ")";
                if (!finished) t += " · התוכנית עוד לא הסתיימה — רק הצעדים שכבר רצו";
                count.setText(t);
            }
        };
        if (choose) {
            JLabel q = label("מה להציג בסרטון:", Theme.uiBold, Theme.TEXT);
            q.setAlignmentX(Component.RIGHT_ALIGNMENT);
            msg.add(q);
            ButtonGroup g = new ButtonGroup();
            for (javax.swing.JRadioButton r : new javax.swing.JRadioButton[] { all, skip }) {
                g.add(r);
                r.setFont(Theme.ui);
                r.setOpaque(false);
                r.setAlignmentX(Component.RIGHT_ALIGNMENT);
                r.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { recount.run(); } });
                msg.add(r);
            }
            (skipCalls ? skip : all).setSelected(true);
            msg.add(javax.swing.Box.createVerticalStrut(6));
        }
        count.setAlignmentX(Component.RIGHT_ALIGNMENT);
        msg.add(count);
        recount.run();
        JLabel linkNote = label("<html><div style='width:390px'>\"קישור להורדה\": הסרטון עולה לשרת של DSViz, ומקבלים קישור (מועתק לבד) שאפשר לשלוח —"
                + " מי שלוחץ עליו רואה את הסרטון בדפדפן (בכל מחשב או טלפון), ויכול גם להוריד אותו. הקישור פעיל " + SHARE_DAYS + " יום. צריך להיות מחובר במחשב.</div></html>", Theme.small, Theme.MUTED);
        linkNote.setAlignmentX(Component.RIGHT_ALIGNMENT);
        msg.add(javax.swing.Box.createVerticalStrut(8));
        msg.add(linkNote);
        Object[] opts = { "שמירה…", "קישור להורדה", "ביטול" };
        javax.swing.JOptionPane pane = new javax.swing.JOptionPane(msg, javax.swing.JOptionPane.PLAIN_MESSAGE, javax.swing.JOptionPane.DEFAULT_OPTION, null, opts, opts[0]);
        pane.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        javax.swing.JDialog d = pane.createDialog(this, "הורדת סרטון");
        d.setVisible(true);
        if (pane.getValue() != opts[0] && pane.getValue() != opts[1]) return;
        boolean sk = choose && skip.isSelected();
        if (pane.getValue() == opts[1]) {   // קישור להורדה: הסרטון לקובץ זמני, ומשם לשרת
            final String name = videoFileName(videoBase(), choose ? sk : null);
            final File tmp;
            try {
                tmp = File.createTempFile("dsviz-video-", ".svg");
            } catch (java.io.IOException e) {
                videoDone("לא הצלחתי ליצור קובץ זמני: " + e.getMessage());
                return;
            }
            makeVideo(sk, tmp, new java.util.function.Consumer<String>() {
                public void accept(String err) {
                    if (err != null) { tmp.delete(); videoDone(err); return; }
                    shareVideo(tmp, name);
                }
            });
            return;
        }
        File f = chooseVideoFile(videoFileName(videoBase(), choose ? sk : null));
        if (f == null) return;
        makeVideo(sk, f, new java.util.function.Consumer<String>() {
            public void accept(String err) { videoDone(err); }
        });
    }

    /** כמה ימים הקישור להורדה פעיל (כמו בשרת: SHARE_DAYS ב-worker/src/access/classroom.js) */
    static final int SHARE_DAYS = 30;

    /**
     * "קישור להורדה": מעלה את הסרטון לשרת של DSViz (il.lamerhav.dsviz.Account.shareVideo — הכניסה המשותפת, באותו jar) ומציג את
     * הקישור — מועתק לבד, ואפשר לפתוח אותו בדפדפן. בלי כניסה במחשב / בלי אינטרנט — הסבר, ואפשר לשמור כקובץ.
     */
    private void shareVideo(final File tmp, final String name) {
        final javax.swing.JDialog wait = new javax.swing.JOptionPane("יוצר קישור להורדה…", javax.swing.JOptionPane.PLAIN_MESSAGE,
                javax.swing.JOptionPane.DEFAULT_OPTION, null, new Object[0]).createDialog(this, "קישור להורדה");
        wait.setModal(false);
        wait.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        wait.setVisible(true);
        new Thread(new Runnable() {
            public void run() {
                String[] r;
                try {
                    String svg = new String(java.nio.file.Files.readAllBytes(tmp.toPath()), java.nio.charset.StandardCharsets.UTF_8);
                    Object o = Class.forName("il.lamerhav.dsviz.Account").getMethod("shareVideo", String.class, String.class).invoke(null, name, svg);
                    r = (String[]) o;
                } catch (ClassNotFoundException e) {
                    r = new String[] { "error", "בגרסה הזו אין יצירת קישור. שומרים את הסרטון כקובץ." };
                } catch (Throwable e) {
                    r = new String[] { "error", "לא הצלחתי ליצור קישור: " + e };
                } finally {
                    tmp.delete();
                }
                final String[] res = r;
                SwingUtilities.invokeLater(new Runnable() {
                    public void run() {
                        wait.dispose();
                        shareDone(res);
                    }
                });
            }
        }, "dsviz-video-share").start();
    }

    /** הקישור מוכן (res = {"ok", url}) — מועתק ללוח, עם "פתיחה בדפדפן"; או הסבר מה השתבש */
    private void shareDone(String[] res) {
        if (!"ok".equals(res[0])) {
            javax.swing.JOptionPane p = new javax.swing.JOptionPane("לא נוצר קישור:\n" + res[1], javax.swing.JOptionPane.WARNING_MESSAGE);
            p.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
            p.createDialog(this, "קישור להורדה").setVisible(true);
            return;
        }
        final String url = res[1];
        try {
            java.awt.Toolkit.getDefaultToolkit().getSystemClipboard().setContents(new java.awt.datatransfer.StringSelection(url), null);
        } catch (Exception ignored) { /* בלי לוח (בלי מסך) — הקישור מוצג בכל מקרה */ }
        System.out.println("VIDEO-LINK " + url);
        javax.swing.JTextField field = new javax.swing.JTextField(url, 34);
        field.setEditable(false);
        field.setFont(Theme.mono);
        field.applyComponentOrientation(ComponentOrientation.LEFT_TO_RIGHT);
        JPanel box = new JPanel(new BorderLayout(0, 8));
        box.setOpaque(false);
        box.add(label("<html><b>הקישור הועתק</b> — אפשר להדביק אותו בהודעה, במייל או בקבוצה. מי שלוחץ עליו רואה את הסרטון בדפדפן, ויכול גם להוריד אותו"
                + " (פעיל " + SHARE_DAYS + " יום).</html>", Theme.ui, Theme.TEXT), BorderLayout.NORTH);
        box.add(field, BorderLayout.CENTER);
        Object[] o = { "העתקה שוב", "פתיחה בדפדפן", "סגירה" };
        javax.swing.JOptionPane p = new javax.swing.JOptionPane(box, javax.swing.JOptionPane.INFORMATION_MESSAGE, javax.swing.JOptionPane.DEFAULT_OPTION, null, o, o[2]);
        p.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        field.applyComponentOrientation(ComponentOrientation.LEFT_TO_RIGHT);
        p.createDialog(this, "קישור להורדה").setVisible(true);
        try {
            if (p.getValue() == o[0]) java.awt.Toolkit.getDefaultToolkit().getSystemClipboard().setContents(new java.awt.datatransfer.StringSelection(url), null);
            else if (p.getValue() == o[1]) java.awt.Desktop.getDesktop().browse(new java.net.URI(url));
        } catch (Exception e) {
            Donate.open(url);
        }
    }

    /** שם הקובץ: בעברית — אם מערכת הקבצים יכולה לשמור שם בעברית (אחרת "???"), ואם לא — באנגלית */
    static String videoFileName(String base, Boolean skip) {
        boolean hebrew = true;
        try {
            String enc = System.getProperty("sun.jnu.encoding");
            boolean win = System.getProperty("os.name", "").toLowerCase(java.util.Locale.ROOT).startsWith("win");   // ב-Windows שמות הקבצים תמיד ב-Unicode
            if (!win && enc != null) hebrew = java.nio.charset.Charset.forName(enc).newEncoder().canEncode("הרצה");
        } catch (RuntimeException e) {
            hebrew = false;
        }
        if (hebrew) return base + " - הרצה ויזואלית" + (skip == null ? "" : " (" + videoMode(skip) + ")") + ".svg";
        return base + "-video" + (skip != null && skip ? "-main" : "") + ".svg";
    }

    /** הקובץ שבו נשמר הסרטון (התיקייה הרגילה: הורדות); null — ביטול */
    private File chooseVideoFile(String name) {
        File home = new File(System.getProperty("user.home"));
        File dir = new File(home, "Downloads");
        if (!dir.isDirectory()) dir = new File(home, "Desktop");
        if (!dir.isDirectory()) dir = home;
        String last = Theme.savedText("viewer.videoDir");
        if (last != null && new File(last).isDirectory()) dir = new File(last);
        javax.swing.JFileChooser fc = new javax.swing.JFileChooser(dir);
        fc.setDialogTitle("שמירת הסרטון");
        fc.setFileFilter(new javax.swing.filechooser.FileNameExtensionFilter("סרטון (SVG — נפתח בדפדפן)", "svg"));
        fc.setSelectedFile(new File(dir, name.replaceAll("[\\\\/:*?\"<>|]", "_")));
        fc.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        while (true) {
            if (fc.showSaveDialog(this) != javax.swing.JFileChooser.APPROVE_OPTION) return null;
            File f = fc.getSelectedFile();
            if (!f.getName().toLowerCase(java.util.Locale.ROOT).endsWith(".svg")) f = new File(f.getParentFile(), f.getName() + ".svg");
            if (f.exists()) {
                Object[] o = { "להחליף", "ביטול" };
                javax.swing.JOptionPane p = new javax.swing.JOptionPane("כבר יש קובץ בשם \"" + f.getName() + "\". להחליף אותו?",
                        javax.swing.JOptionPane.QUESTION_MESSAGE, javax.swing.JOptionPane.DEFAULT_OPTION, null, o, o[1]);
                p.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
                p.createDialog(this, "שמירת הסרטון").setVisible(true);
                if (p.getValue() != o[0]) continue;
            }
            if (f.getParentFile() != null) Theme.saveText("viewer.videoDir", f.getParentFile().getPath());
            return f;
        }
    }

    private File videoFile;

    /** הסרטון נשמר (err == null) — פתיחה בדפדפן / בתיקייה; או הודעה מה השתבש */
    private void videoDone(String err) {
        if ("cancel".equals(err)) return;
        if (err != null) {
            javax.swing.JOptionPane p = new javax.swing.JOptionPane("לא הצלחתי לשמור את הסרטון:\n" + err, javax.swing.JOptionPane.ERROR_MESSAGE);
            p.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
            p.createDialog(this, "סרטון").setVisible(true);
            return;
        }
        final File f = videoFile;
        Object[] o = { "פתיחה בדפדפן", "פתיחת התיקייה", "סגירה" };
        javax.swing.JOptionPane p = new javax.swing.JOptionPane("<html><b>הסרטון נשמר בתיקייה:</b>"
                + "<br><span style='color:#667085'>\u200E" + f.getParent().replace("&", "&amp;").replace("<", "&lt;") + "\u200E</span><br><br>"
                + "פותחים בדפדפן. רווח — עצירה / המשך, חצים — צעד קודם / הבא.</html>",
                javax.swing.JOptionPane.INFORMATION_MESSAGE, javax.swing.JOptionPane.DEFAULT_OPTION, null, o, o[0]);
        p.applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        p.createDialog(this, "סרטון").setVisible(true);
        try {
            if (p.getValue() == o[0]) java.awt.Desktop.getDesktop().browse(f.toURI());
            else if (p.getValue() == o[1]) java.awt.Desktop.getDesktop().open(f.getParentFile());
        } catch (Exception e) {
            Donate.open(f.toURI().toString());
        }
    }

    /**
     * מכין את הסרטון: החלון עובר בעצמו על כל הצעדים (במצב skip), ובכל צעד מצייר את הקוד ואת התצוגה הוויזואלית — זה לצד זה —
     * לתוך הקובץ (SvgGraphics). כל צעד באירוע נפרד של Swing (כדי שהשכבה עם ההתקדמות תתעדכן, ושהגלילה של הקוד למרכז — שקורית
     * ב-invokeLater — תספיק לקרות לפני הציור). בסוף החלון חוזר בדיוק למה שהיה (סידור, מצב, צעד), והקובץ נכתב ברקע.
     * done מקבל null (נשמר), "cancel", או הודעת שגיאה.
     */
    void makeVideo(final boolean skip, final File f, final java.util.function.Consumer<String> done) {
        if (exporting || vis.isEmpty()) { done.accept("אין צעדים להציג"); return; }
        if (player.isRunning()) togglePlay();
        exporting = true;
        videoCancel = false;
        videoFile = f;
        final Dock savedDock = dock;
        final boolean savedSkip = skipCalls;
        final int savedIdx = pos >= 0 && pos < vis.size() ? vis.get(pos) : -1;
        final Component savedGlass = getGlassPane();
        final Card savedMax = maximized;
        restoreLayout();
        // בסרטון: הקוד משמאל והתצוגה מימין, באותו גובה (בלי המשתנים והפלט) — רק לזמן ההכנה, לא נשמר
        dock = Dock.split(true, 0.47, Dock.leaf("code"), Dock.leaf("view"));
        buildDock();
        for (Card c : cards.values()) c.maxBtn.setVisible(false);
        code.loopAnim.still(true);
        if (skip != skipCalls) setSkipCalls(skip);
        final List<Integer> steps = new ArrayList<Integer>(vis.subList(0, Math.min(vis.size(), VIDEO_MAX)));
        final String base = videoBase(), mode = videoMode(skip);
        final boolean modes = modePanel.isVisible();
        veil.set(0, steps.size(), false);
        setGlassPane(veil);
        veil.setVisible(true);
        final SvgVideo[] video = new SvgVideo[1];
        final Runnable[] finish = new Runnable[1];
        finish[0] = new Runnable() {
            public void run() {
                // החלון חוזר למה שהיה
                code.loopAnim.still(false);
                for (Card c : cards.values()) c.maxBtn.setVisible(true);
                dock = savedDock;
                buildDock();
                if (skipCalls != savedSkip) setSkipCalls(savedSkip);
                int back = savedIdx >= 0 ? vis.indexOf(savedIdx) : -1;
                if (back < 0 && savedIdx >= 0) for (int i = 0; i < vis.size(); i++) if (vis.get(i) <= savedIdx) back = i;
                if (back >= 0) showPos(back);
                if (savedMax != null) toggleMax(savedMax);   // החלק שהיה מוגדל — שוב מוגדל
                exporting = false;
                poll();   // צעדים שהגיעו בזמן ההכנה
            }
        };
        final java.util.function.IntConsumer[] tick = new java.util.function.IntConsumer[1];
        tick[0] = new java.util.function.IntConsumer() {
            public void accept(final int k) {
                if (videoCancel) {
                    finish[0].run();
                    veil.setVisible(false);
                    setGlassPane(savedGlass);
                    done.accept("cancel");
                    return;
                }
                showPos(vis.indexOf(steps.get(k)));
                SwingUtilities.invokeLater(new Runnable() {   // אחרי הגלילה של הקוד (invokeLater בתוך showPos)
                    public void run() {
                        getRootPane().validate();
                        // הקוד מתחילת השורה (בחלון אפשר היה לגלול הצידה — בסרטון רואים תמיד את תחילת השורות)
                        javax.swing.JViewport vp = (javax.swing.JViewport) SwingUtilities.getAncestorOfClass(javax.swing.JViewport.class, code);
                        if (vp != null && vp.getViewPosition().x != 0) vp.setViewPosition(new java.awt.Point(0, vp.getViewPosition().y));
                        if (video[0] == null) {
                            String t = base + " — הרצה ויזואלית" + (modes ? " (" + mode + ")" : "");
                            video[0] = new SvgVideo(dockHolder.getWidth(), SvgVideo.HEAD + dockHolder.getHeight(), t);
                        }
                        Step s = Recorder.step(steps.get(k));
                        double sec = s.kind == Kind.ERROR || s.kind == Kind.END ? 3.5 : s.kind == Kind.INPUT ? 2.2 : 1.5;
                        SvgGraphics g = video[0].frame(sec);
                        try {
                            videoHeader(g, video[0].width, k + 1, steps.size(), base, modes ? mode : null);
                            Graphics2D cg = (Graphics2D) g.create();
                            cg.translate(0, SvgVideo.HEAD);
                            cg.clipRect(0, 0, dockHolder.getWidth(), dockHolder.getHeight());
                            dockHolder.printAll(cg);
                        } catch (RuntimeException e) {
                            // פריים חלקי — עדיף על סרטון שנעצר באמצע
                        }
                        veil.set(k + 1, steps.size(), false);
                        if (k + 1 < steps.size()) {
                            SwingUtilities.invokeLater(new Runnable() { public void run() { tick[0].accept(k + 1); } });
                            return;
                        }
                        video[0].holdLast(2.5);
                        finish[0].run();
                        veil.set(steps.size(), steps.size(), true);
                        new Thread(new Runnable() {   // כתיבת הקובץ — ברקע
                            public void run() {
                                String err = null;
                                try {
                                    video[0].write(f);
                                } catch (Exception e) {
                                    err = String.valueOf(e.getMessage() != null ? e.getMessage() : e);
                                }
                                final String result = err;
                                SwingUtilities.invokeLater(new Runnable() {
                                    public void run() {
                                        veil.setVisible(false);
                                        setGlassPane(savedGlass);
                                        savedGlass.setVisible(overlay == savedGlass && vis.isEmpty());
                                        done.accept(result);
                                    }
                                });
                            }
                        }, "dsviz-video").start();
                    }
                });
            }
        };
        tick[0].accept(0);
    }

    private boolean videoTested;

    /**
     * לבדיקות ולצילומים: -Ddsviz.videoOut=<קובץ.svg> (ו-dsviz.videoSkip=true ל"לדלג על פונקציות") — כשהתוכנית מסתיימת, הסרטון
     * נשמר לשם בלי לשאול, והתהליך יוצא (0 = נשמר)
     */
    private void videoTest() {
        final String out = System.getProperty("dsviz.videoOut");
        if (out == null || videoTested || !finished || vis.isEmpty()) return;
        videoTested = true;
        final boolean skip = Boolean.getBoolean("dsviz.videoSkip");
        SwingUtilities.invokeLater(new Runnable() {
            public void run() {
                makeVideo(skip && modePanel.isVisible(), new File(out), new java.util.function.Consumer<String>() {
                    public void accept(String err) {
                        System.out.println(err == null ? "VIDEO-SAVED " + out : "VIDEO-FAILED " + err);
                        System.out.flush();
                        Runtime.getRuntime().halt(err == null ? 0 : 3);
                    }
                });
            }
        });
    }

    /** הפס העליון של כל פריים: מימין — שם הקובץ; משמאל (אחרי הכפתורים שבדפדפן) — מספר הצעד והמצב */
    private static void videoHeader(Graphics2D g, int w, int k, int n, String base, String mode) {
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        String title = base + "  ·  הרצה ויזואלית";
        Font tf = Theme.title;
        g.setFont(tf);
        g.setColor(Theme.TEXT);
        FontMetrics fm = g.getFontMetrics(tf);
        int y = (SvgVideo.HEAD - fm.getHeight()) / 2 + fm.getAscent();
        g.drawString(title, w - 16 - fm.stringWidth(title), y);
        int x = 126;
        String st = "צעד " + k + " מתוך " + n;
        g.setFont(Theme.uiBold);
        g.setColor(Theme.ACCENT_DARK);
        g.drawString(st, x, y);
        if (mode != null) {   // "·" לבד — בתוך טקסט בעברית הוא היה עובר לצד השני
            int sx = x + g.getFontMetrics(Theme.uiBold).stringWidth(st) + 10;
            g.setFont(Theme.ui);
            g.setColor(Theme.MUTED);
            g.drawString("·", sx, y);
            g.drawString(mode, sx + g.getFontMetrics(Theme.ui).stringWidth("·") + 8, y);
        }
    }

    /** שכבה על החלון בזמן הכנת הסרטון: "מכין את הסרטון…", כמה צעדים כבר, וביטול */
    private final class VideoVeil extends JComponent {
        private int done, total;
        private boolean saving;
        private final JButton cancel = new JButton("ביטול");

        VideoVeil() {
            setOpaque(false);
            setLayout(null);
            cancel.setFont(Theme.ui);
            cancel.setFocusable(false);
            cancel.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { videoCancel = true; } });
            add(cancel);
            java.awt.event.MouseAdapter block = new java.awt.event.MouseAdapter() { };
            addMouseListener(block);   // העכבר לא מגיע לחלון שמתחת
            addMouseMotionListener(block);
            addMouseWheelListener(block);
        }

        void set(int done, int total, boolean saving) {
            this.done = done;
            this.total = total;
            this.saving = saving;
            cancel.setVisible(!saving);
            repaint();
        }

        private Rectangle box() {
            int bw = 360, bh = 132;
            return new Rectangle((getWidth() - bw) / 2, (getHeight() - bh) / 2, bw, bh);
        }

        @Override
        public void doLayout() {
            Rectangle b = box();
            Dimension d = cancel.getPreferredSize();
            cancel.setBounds(b.x + (b.width - d.width) / 2, b.y + b.height - d.height - 12, d.width, d.height);
        }

        @Override
        public void setBounds(int x, int y, int w, int h) {
            super.setBounds(x, y, w, h);
            doLayout();
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            g.setColor(new Color(241, 243, 247, 225));
            g.fillRect(0, 0, getWidth(), getHeight());
            Rectangle b = box();
            g.setColor(Color.WHITE);
            g.fillRoundRect(b.x, b.y, b.width, b.height, 16, 16);
            g.setColor(Theme.BORDER);
            g.drawRoundRect(b.x, b.y, b.width, b.height, 16, 16);
            String t = saving ? "שומר את הסרטון…" : "מכין את הסרטון…";
            g.setFont(Theme.big);
            g.setColor(Theme.TEXT);
            FontMetrics fm = g.getFontMetrics();
            g.drawString(t, b.x + (b.width - fm.stringWidth(t)) / 2, b.y + 34);
            String c = "צעד " + done + " מתוך " + total;
            g.setFont(Theme.small);
            g.setColor(Theme.MUTED);
            fm = g.getFontMetrics();
            g.drawString(c, b.x + (b.width - fm.stringWidth(c)) / 2, b.y + 58);
            int bx = b.x + 30, bw = b.width - 60, by = b.y + 68;
            g.setColor(Theme.ACCENT_SOFT);
            g.fillRoundRect(bx, by, bw, 8, 8, 8);
            g.setColor(Theme.ACCENT);
            g.fillRoundRect(bx, by, total <= 0 ? 0 : bw * done / total, 8, 8, 8);
            g.dispose();
        }
    }

    /** חץ למטה אל מגש — "הורדה" */
    private static final class DownloadIcon implements Icon {
        public int getIconWidth() { return 13; }

        public int getIconHeight() { return 13; }

        public void paintIcon(Component c, Graphics g0, int x, int y) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(c != null && !c.isEnabled() ? Theme.BORDER : Theme.ACCENT);
            g.setStroke(new BasicStroke(1.7f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
            g.drawLine(x + 6, y + 1, x + 6, y + 8);
            g.drawLine(x + 3, y + 5, x + 6, y + 8);
            g.drawLine(x + 9, y + 5, x + 6, y + 8);
            g.drawLine(x + 1, y + 9, x + 1, y + 12);
            g.drawLine(x + 1, y + 12, x + 11, y + 12);
            g.drawLine(x + 11, y + 12, x + 11, y + 9);
            g.dispose();
        }
    }

    // ------------------------------------------------------------ סידור החלקים (Dock)

    /** הסידור נשמר בנפרד למצב "שורה-שורה" (ארבעה חלקים) ולמצב בלי מעקב משתנים (שלושה) */
    private static String dockKey() {
        return Recorder.lineMode ? "viewer.dock" : "viewer.dock.noline";
    }

    /**
     * הסידור הרגיל: מימין התצוגה הוויזואלית לכל הגובה; משמאל למעלה הקוד, ומתחתיו מעקב המשתנים והפלט.
     * saved — עם הגדלים שנשמרו בשיטה הקודמת (לפני שאפשר היה להזיז חלקים), כדי שמי שכבר סידר גדלים לא יאבד אותם
     */
    private static Dock defaultDock(boolean saved) {
        Dock under = Recorder.lineMode ? node(true, 0.5, "viewer.pane.bottom", saved, Dock.leaf("vars"), Dock.leaf("out")) : Dock.leaf("out");
        Dock left = node(false, 0.64, "viewer.pane.left", saved, Dock.leaf("code"), under);
        return node(true, 0.42, "viewer.pane.main", saved, left, Dock.leaf("view"));
    }

    private static Dock node(boolean across, double def, String oldKey, boolean saved, Dock a, Dock b) {
        Dock d = Dock.split(across, def, a, b);
        if (saved) d.ratio = Theme.savedRatio(oldKey, def);
        return d;
    }

    /**
     * בונה את החלקים וקווי הגרירה מחדש לפי dock (אחרי הזזת חלק, "פריסה רגילה", חזרה מחלק מוגדל).
     * כל קו גרירה (DockSplit) קובע את הגודל לבד מה-ratio של הצומת שלו — אין מה "להחיל" אחרי הבנייה
     */
    private void buildDock() {
        dockHolder.removeAll();
        dockHolder.add(build(dock), BorderLayout.CENTER);
        dockHolder.revalidate();
        dockHolder.repaint();
    }

    private Component build(Dock n) {
        if (n.isLeaf()) return cards.get(n.card);
        // המשתמש גרר את הקו / לחץ עליו פעמיים: הגודל כבר בעץ (n.ratio) — שומרים לפעם הבאה
        return new DockSplit(n, build(n.a), build(n.b), new Runnable() {
            public void run() { saveDock(); }
        });
    }

    /** קווי הגרירה שעל המסך — קודם הראשי, ואחריו אלה שבצד הראשון שלו ואלה שבצד השני (לבדיקות) */
    List<DockSplit> dockSplits() {
        List<DockSplit> out = new ArrayList<DockSplit>();
        if (dockHolder.getComponentCount() > 0) collectSplits(dockHolder.getComponent(0), out);
        return out;
    }

    private static void collectSplits(Component c, List<DockSplit> out) {
        if (!(c instanceof DockSplit)) return;
        DockSplit s = (DockSplit) c;
        out.add(s);
        collectSplits(s.first, out);
        collectSplits(s.second, out);
    }

    /** כמה צעדים מוצגים, ומעקב הרקורסיה (לבדיקות) */
    int shownSteps() {
        return vis.size();
    }

    RecursionPanel recursionPanel() {
        return recursion;
    }

    /** מעבר לצעד p בהרצה (לבדיקות) */
    void showStep(int p) {
        showPos(p);
    }

    private void saveDock() {
        Theme.saveText(dockKey(), dock.format());
    }

    /** הטקסט של הסידור (לבדיקות) */
    String dockText() {
        return dock.format();
    }

    /** המקום של חלק על המסך (לבדיקות); null — החלק לא מוצג */
    Rectangle cardOnScreen(String id) {
        Card c = cards.get(id);
        return c == null || !c.isShowing() ? null : new Rectangle(c.getLocationOnScreen(), c.getSize());
    }

    /** המקום של הכותרת של חלק על המסך (לבדיקות) */
    Rectangle titleOnScreen(String id) {
        Card c = cards.get(id);
        return c == null || !c.titleLabel.isShowing() ? null : new Rectangle(c.titleLabel.getLocationOnScreen(), c.titleLabel.getSize());
    }

    /** הגדלה / חזרה של חלק לפי השם שלו (לבדיקות) */
    void toggleMaxOf(String id) {
        if (cards.containsKey(id)) toggleMax(cards.get(id));
    }

    /** מעבירים חלק אל הצד side של חלק אחר (Dock.LEFT / RIGHT / TOP / BOTTOM), או Dock.CENTER — החלפת מקומות */
    boolean dockMove(String from, String to, int side) {
        if (maximized != null || !dock.move(from, to, side)) return false;
        saveDock();
        buildDock();
        return true;
    }

    /** "פריסה רגילה": כל החלקים במקום ובגודל הרגילים (ואם חלק מוגדל — חוזרים לסידור) */
    void resetLayout() {
        Card c = maximized;
        if (c != null) {
            maximized = null;
            maxHolder.remove(c);
            c.setMaximized(false);
            ((java.awt.CardLayout) stage.getLayout()).show(stage, "split");
        }
        dock = defaultDock(false);
        saveDock();
        buildDock();
    }

    /** חלק אחד לכל החלון (כמו "Maximize" ב-IntelliJ / VS Code), ושוב — חזרה לסידור */
    void toggleMax(Card c) {
        if (maximized == c) { restoreLayout(); return; }
        restoreLayout();
        if (!cards.containsValue(c)) return;
        maxHolder.add(c, BorderLayout.CENTER);   // יוצא מהסידור; restoreLayout בונה אותו מחדש באותם מקומות וגדלים
        maximized = c;
        c.setMaximized(true);
        ((java.awt.CardLayout) stage.getLayout()).show(stage, "max");
        stage.revalidate();
        stage.repaint();
    }

    /** חזרה מחלק מוגדל לסידור — באותם מקומות וגדלים */
    void restoreLayout() {
        if (maximized == null) return;
        Card c = maximized;
        maximized = null;
        maxHolder.remove(c);
        c.setMaximized(false);
        ((java.awt.CardLayout) stage.getLayout()).show(stage, "split");
        buildDock();
        stage.revalidate();
        stage.repaint();
    }

    // ------------------------------------------------------------ גרירת חלק למקום אחר

    private Card dragCard, dropCard;
    private int dropSide = -1;

    /** תוך כדי גרירה: איזה חלק מתחת לעכבר, ובאיזה צד שלו (או האמצע) — והסימון הכחול של המקום החדש */
    private void dragOver(Card from, Component src, Point at) {
        dragCard = from;
        dropCard = null;
        dropSide = -1;
        Rectangle zone = null;
        String text = null;
        for (Card c : cards.values()) {
            if (c == from || !c.isShowing()) continue;
            Point p = SwingUtilities.convertPoint(src, at, c);
            if (!c.contains(p)) continue;
            double fx = p.x / (double) Math.max(1, c.getWidth()), fy = p.y / (double) Math.max(1, c.getHeight());
            int side;
            if (fx > 0.3 && fx < 0.7 && fy > 0.3 && fy < 0.7) side = Dock.CENTER;
            else {
                double[] d = { fx, 1 - fx, fy, 1 - fy };   // LEFT, RIGHT, TOP, BOTTOM
                side = 0;
                for (int i = 1; i < 4; i++) if (d[i] < d[side]) side = i;
            }
            int w = c.getWidth(), h = c.getHeight();
            Rectangle r = side == Dock.LEFT ? new Rectangle(0, 0, w / 2, h) : side == Dock.RIGHT ? new Rectangle(w - w / 2, 0, w / 2, h)
                    : side == Dock.TOP ? new Rectangle(0, 0, w, h / 2) : side == Dock.BOTTOM ? new Rectangle(0, h - h / 2, w, h / 2) : new Rectangle(0, 0, w, h);
            zone = SwingUtilities.convertRectangle(c, r, getLayeredPane());
            text = side == Dock.CENTER ? "החלפת מקומות עם ״" + c.title + "״" : "״" + from.title + "״ — כאן";
            dropCard = c;
            dropSide = side;
            break;
        }
        dropHint.show(zone, text, from.title, SwingUtilities.convertPoint(src, at, getLayeredPane()));
    }

    private void dragEnd(boolean drop) {
        Card from = dragCard, to = dropCard;
        int side = dropSide;
        dragCard = dropCard = null;
        dropSide = -1;
        dropHint.clear();
        if (drop && from != null && to != null && side >= 0) dockMove(from.id, to.id, side);
    }

    /** הסימון בזמן גרירה: המקום החדש בכחול שקוף, ושם החלק הנגרר ליד העכבר. שכבה מעל החלון, בלי לתפוס עכבר */
    private final class DropHint extends JComponent {
        private static final long serialVersionUID = 1L;
        private Rectangle zone;
        private String text, chip;
        private Point at;

        void show(Rectangle zone, String text, String chip, Point at) {
            this.zone = zone;
            this.text = text;
            this.chip = chip;
            this.at = at;
            setBounds(0, 0, getParent().getWidth(), getParent().getHeight());
            setVisible(true);
            repaint();
        }

        void clear() {
            zone = null;
            at = null;
            setVisible(false);
            repaint();
        }

        @Override
        public boolean contains(int x, int y) {
            return false;   // לא תופס עכבר
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            Font f = Theme.z(Theme.smallBold != null ? Theme.smallBold : Theme.small);
            if (zone != null) {
                g.setColor(new Color(Theme.ACCENT.getRed(), Theme.ACCENT.getGreen(), Theme.ACCENT.getBlue(), 46));
                g.fillRoundRect(zone.x + 3, zone.y + 3, zone.width - 6, zone.height - 6, 14, 14);
                g.setColor(Theme.ACCENT);
                g.setStroke(new BasicStroke(2f));
                g.drawRoundRect(zone.x + 3, zone.y + 3, zone.width - 6, zone.height - 6, 14, 14);
                if (text != null) pill(g, f, text, zone.x + zone.width / 2, zone.y + zone.height / 2, Theme.ACCENT, Color.WHITE);
            }
            if (at != null && chip != null && zone == null) pill(g, f, chip, at.x, at.y + 26, new Color(0x334155), Color.WHITE);
            g.dispose();
        }

        private void pill(Graphics2D g, Font f, String s, int cx, int cy, Color bg, Color fg) {
            java.awt.font.TextLayout tl = CondPaint.rtl(s, f, g.getFontRenderContext());
            int w = (int) Math.ceil(tl.getAdvance()) + 22, h = (int) Math.ceil(tl.getAscent() + tl.getDescent()) + 10;
            int x = Math.max(4, Math.min(getWidth() - w - 4, cx - w / 2)), y = Math.max(4, Math.min(getHeight() - h - 4, cy - h / 2));
            g.setColor(bg);
            g.fillRoundRect(x, y, w, h, h, h);
            g.setColor(fg);
            tl.draw(g, x + 11, y + 5 + tl.getAscent());
        }
    }

    /** המתג "מבנים / רקורסיה" */
    /**
     * האם הצעד בתוך קריאה לפעולה רקורסיבית (פעולה שקוראת לעצמה, או כמה פעולות שקוראות זו לזו) —
     * מזהים לבד, לפי ההרצה (RecursionKind), בלי שהתלמיד צריך לסמן משהו
     */
    private static boolean inRecursion(Step s) {
        RecursionKind k = RecursionKind.of();
        if (k.type == RecursionKind.Type.NONE || s == null) return false;
        for (Frame f : s.calls) if (k.methods.contains(f.className + "#" + f.method)) return true;
        return false;
    }

    private void showView(boolean rec) {
        recursionShown = rec;
        ((java.awt.CardLayout) viewPages.getLayout()).show(viewPages, rec ? "recursion" : "structs");
    }

    /**
     * גודל אחד לכל החלון (קוד, תצוגה, משתנים, פלט) — גם Ctrl + / Ctrl − / Ctrl 0 ו-Ctrl + גלגלת בכל מקום בחלון;
     * ולידו "פריסה רגילה" (כל החלקים בגודל הרגיל)
     */
    private JComponent zoomTools() {
        JPanel box = row(6);
        JButton layout = small("", "פריסה רגילה — כל החלקים במקום ובגודל הרגילים  (לחיצה כפולה על קו גרירה — רק אותו קו)");
        layout.setIcon(new LayoutIcon());
        layout.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { resetLayout(); } });
        JPanel p = new Pill(Color.WHITE, Theme.BORDER);
        p.setLayout(new FlowLayout(FlowLayout.CENTER, 2, 0));
        p.setBorder(BorderFactory.createEmptyBorder(1, 6, 1, 4));
        JLabel mag = new JLabel(new MagIcon());
        mag.setToolTipText("גודל כל החלון — Ctrl + גלגלת העכבר, Ctrl + / Ctrl −, Ctrl 0");
        mag.setBorder(BorderFactory.createEmptyBorder(0, 2, 0, 2));
        p.add(mag);
        JButton out = small("−", "הקטנת התצוגה  (Ctrl −)"), in = small("+", "הגדלת התצוגה  (Ctrl +)");
        out.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { zoomStep(-1); } });
        in.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { zoomStep(1); } });
        zoomLabel.setFont(barFont(Theme.small));
        zoomLabel.setForeground(Theme.MUTED);
        zoomLabel.setPreferredSize(new Dimension(37, 16));
        out.setFont(barFont(Theme.smallBold));
        in.setFont(barFont(Theme.smallBold));
        zoomLabel.setHorizontalAlignment(SwingConstants.CENTER);
        zoomLabel.setToolTipText("גודל התצוגה — לחיצה מחזירה ל-100%  (Ctrl 0)");
        zoomLabel.setCursor(java.awt.Cursor.getPredefinedCursor(java.awt.Cursor.HAND_CURSOR));
        zoomLabel.addMouseListener(new java.awt.event.MouseAdapter() {
            @Override public void mouseClicked(java.awt.event.MouseEvent e) { setZoom(1); }
        });
        zoomLabel.setText(Math.round(Theme.zoom * 100) + "%");
        p.add(in);
        p.add(zoomLabel);
        p.add(out);
        box.add(p);
        box.add(layout);
        return box;
    }

    private void zoomStep(int dir) {
        setZoom(Theme.stepZoom(Theme.zoom, dir));
    }

    /** כל החלקים בבת אחת (הסרגל העליון, Ctrl + / − / 0, Ctrl + גלגלת) */
    void setZoom(double z) {
        for (int part = 0; part < 4; part++) setPartZoom(part, z);
    }

    static final int PART_CODE = 0, PART_VIS = 1, PART_VARS = 2, PART_OUT = 3;
    private static final String[] PART_KEY = { "viewer", "viewer.vis", "viewer.vars", "viewer.out" };

    private static double partZoom(int part) {
        switch (part) {
            case PART_VIS: return Theme.visZoom;
            case PART_VARS: return Theme.varsZoom;
            case PART_OUT: return Theme.outZoom;
            default: return Theme.zoom;
        }
    }

    /** גודל חדש לחלק אחד: גופנים, גובה שורות והציורים שלו — ונשמר לפעם הבאה */
    void setPartZoom(int part, double z) {
        if (Math.abs(z - partZoom(part)) < 1e-6) return;
        Theme.saveZoom(PART_KEY[part], z);
        JComponent[] repaint;
        switch (part) {
            case PART_VIS:
                Theme.visZoom = z;
                repaint = new JComponent[] { structs, miniStructs, recursion, objDock };
                break;
            case PART_VARS:
                Theme.varsZoom = z;
                varsPanel.zoomChanged();
                repaint = new JComponent[] { varsPanel };
                break;
            case PART_OUT:
                Theme.outZoom = z;
                console.setFont(Theme.zo(Theme.mono));
                repaint = new JComponent[] { console };
                break;
            default:
                Theme.zoom = z;
                zoomLabel.setText(Math.round(z * 100) + "%");
                code.setFont(Theme.z(Theme.mono));
                inputBar.field.setFont(Theme.z(Theme.monoBig));
                repaint = new JComponent[] { gutter, code, callStrip };
        }
        for (JComponent c : repaint) {
            c.revalidate();
            c.repaint();
        }
        getContentPane().revalidate();
        getContentPane().repaint();
    }

    private static JButton small(String text, String tip) {
        JButton b = new JButton(text);
        b.setFont(Theme.smallBold);
        b.setFocusable(false);
        b.setToolTipText(tip);
        b.putClientProperty("JButton.buttonType", "toolBarButton");
        b.putClientProperty("FlatLaf.style", "margin: 2,8,2,8; arc: 8");
        return b;
    }

    private JPanel legend() {
        JPanel p = new JPanel(new FlowLayout(FlowLayout.LEADING, 12, 6));
        p.setOpaque(false);
        p.add(swatch(StructPanel.NEW_C, null, "נוסף / נוצר"));
        p.add(swatch(StructPanel.READ_C, null, "נקרא"));
        p.add(swatch(StructPanel.CHANGED_C, null, "שונה"));
        p.add(swatch(StructPanel.GHOST_BG, StructPanel.GHOST, "הוצא"));
        p.add(swatch(Color.WHITE, StructPanel.CURRENT, "החוליה / הצומת הנוכחיים"));
        // זכויות יוצרים — שורה דקה מתחת למקרא, בקצה השני
        JPanel box = new JPanel(new BorderLayout());
        box.setOpaque(false);
        box.setBorder(BorderFactory.createMatteBorder(1, 0, 0, 0, Theme.BORDER));
        box.add(p, BorderLayout.CENTER);
        JLabel c = label(Theme.COPYRIGHT, Theme.small.deriveFont(10.5f), new Color(0xA0A8B8));
        c.setBorder(BorderFactory.createEmptyBorder(0, 10, 3, 10));
        JPanel line = new JPanel(new BorderLayout());
        line.setOpaque(false);
        line.add(c, BorderLayout.LINE_END);
        box.add(line, BorderLayout.SOUTH);
        return box;
    }

    private static JLabel swatch(final Color fill, final Color line, String text) {
        JLabel l = label(text, Theme.small, Theme.MUTED);
        l.setIconTextGap(6);
        l.setIcon(new Icon() {
            public void paintIcon(Component c, Graphics g0, int x, int y) {
                Graphics2D g = (Graphics2D) g0.create();
                g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
                g.setColor(fill);
                g.fillRoundRect(x, y + 1, 14, 14, 5, 5);
                g.setColor(line != null ? line : StructPanel.BOX_LINE);
                g.setStroke(new BasicStroke(line != null ? 2f : 1f));
                g.drawRoundRect(x, y + 1, 14, 14, 5, 5);
                g.dispose();
            }
            public int getIconWidth() { return 15; }
            public int getIconHeight() { return 16; }
        });
        return l;
    }

    private void keys() {
        JComponent root = getRootPane();
        InputMap im = root.getInputMap(JComponent.WHEN_IN_FOCUSED_WINDOW);
        bind(root, im, "next", new Runnable() { public void run() { next(); } },
                KeyEvent.VK_LEFT, KeyEvent.VK_DOWN, KeyEvent.VK_PAGE_DOWN, KeyEvent.VK_ENTER, KeyEvent.VK_SPACE);
        bind(root, im, "prev", new Runnable() { public void run() { prev(); } },
                KeyEvent.VK_RIGHT, KeyEvent.VK_UP, KeyEvent.VK_PAGE_UP, KeyEvent.VK_BACK_SPACE);
        bind(root, im, "first", new Runnable() { public void run() { showPos(0); } }, KeyEvent.VK_HOME);
        bind(root, im, "last", new Runnable() { public void run() { showPos(vis.size() - 1); } }, KeyEvent.VK_END);
        bind(root, im, "play", new Runnable() { public void run() { togglePlay(); } }, KeyEvent.VK_P);
        // Esc: חלק מוגדל חוזר לסידור הרגיל
        im.put(KeyStroke.getKeyStroke(KeyEvent.VK_ESCAPE, 0), "restoreLayout");
        root.getActionMap().put("restoreLayout", new AbstractAction() {
            public void actionPerformed(ActionEvent e) { restoreLayout(); }
            @Override public boolean isEnabled() { return maximized != null; }
        });
        // הגדלה / הקטנה: Ctrl (ב-Mac גם Cmd) + / − / 0
        int[] mods = { java.awt.event.InputEvent.CTRL_DOWN_MASK, java.awt.event.InputEvent.META_DOWN_MASK };
        for (int m : mods) {
            for (int k : new int[] { KeyEvent.VK_EQUALS, KeyEvent.VK_PLUS, KeyEvent.VK_ADD }) {
                im.put(KeyStroke.getKeyStroke(k, m), "zoomIn");
                im.put(KeyStroke.getKeyStroke(k, m | java.awt.event.InputEvent.SHIFT_DOWN_MASK), "zoomIn");
            }
            for (int k : new int[] { KeyEvent.VK_MINUS, KeyEvent.VK_SUBTRACT }) im.put(KeyStroke.getKeyStroke(k, m), "zoomOut");
            for (int k : new int[] { KeyEvent.VK_0, KeyEvent.VK_NUMPAD0 }) im.put(KeyStroke.getKeyStroke(k, m), "zoomReset");
        }
        root.getActionMap().put("zoomIn", new AbstractAction() { public void actionPerformed(ActionEvent e) { zoomStep(1); } });
        root.getActionMap().put("zoomOut", new AbstractAction() { public void actionPerformed(ActionEvent e) { zoomStep(-1); } });
        root.getActionMap().put("zoomReset", new AbstractAction() { public void actionPerformed(ActionEvent e) { setZoom(1); } });
        // Ctrl + גלגלת העכבר — בכל מקום בחלון (ובלי לגלול באותו רגע)
        java.awt.Toolkit.getDefaultToolkit().addAWTEventListener(new java.awt.event.AWTEventListener() {
            private long last;
            public void eventDispatched(java.awt.AWTEvent ev) {
                if (!(ev instanceof java.awt.event.MouseWheelEvent)) return;
                java.awt.event.MouseWheelEvent w = (java.awt.event.MouseWheelEvent) ev;
                if (!w.isControlDown() || javax.swing.SwingUtilities.getWindowAncestor(w.getComponent()) != Viewer.this) return;
                w.consume();
                long now = System.currentTimeMillis();
                if (now - last < 120 || w.getWheelRotation() == 0) return;   // גלגלת מהירה / משטח מגע — צעד אחד בכל פעם
                last = now;
                zoomStep(w.getWheelRotation() < 0 ? 1 : -1);
            }
        }, java.awt.AWTEvent.MOUSE_WHEEL_EVENT_MASK);
    }

    private void bind(JComponent root, InputMap im, String name, final Runnable r, int... codes) {
        for (int k : codes) im.put(KeyStroke.getKeyStroke(k, 0), name);
        root.getActionMap().put(name, new AbstractAction() {
            public void actionPerformed(ActionEvent e) { r.run(); }

            /** בזמן הקלדה בשדה הקלט — המקשים (רווח, Enter, P, חצים) שייכים לשדה ולא לניווט */
            @Override
            public boolean isEnabled() {
                if (exporting) return false;
                Component f = KeyboardFocusManager.getCurrentKeyboardFocusManager().getFocusOwner();
                return !(f instanceof JTextComponent && ((JTextComponent) f).isEditable());
            }
        });
    }

    // ------------------------------------------------------------ ניווט

    /** צעדים חדשים מהתוכנית, ומצב הקלט מהמקלדת (מתחילה / מפסיקה לחכות) */
    private void poll() {
        if (exporting) return;   // בזמן הכנת הסרטון — הצעדים החדשים יחכו (אחר כך הכול מתעדכן)
        boolean atEnd = pos >= vis.size() - 1;
        pollSteps();
        boolean w = Keyboard.waiting();
        if (w && (!inputShown || Keyboard.waitId() != shownWait)) startWaiting();
        else if (!w && inputShown) stopWaiting(atEnd);
        videoTest();
    }

    private void pollSteps() {
        int n = Recorder.stepCount();
        if (n == known) return;
        boolean rebuild = false, error = false;
        for (int i = known; i < n; i++) {
            Step s = Recorder.step(i);
            if (s.kind == Kind.END || s.kind == Kind.ERROR) {   // התוכנית הסתיימה — נעלם הספינר
                finished = true;
                if (s.kind == Kind.ERROR) {
                    error = true;
                    errorAt = i;
                }
                busy.setVisible(false);
                overlay.setVisible(false);
            }
            if (s.kind == Kind.LINE && !hasLines) {
                hasLines = true;
                modePanel.setVisible(inFunction);
            }
            if (s.calls.size() >= 2 && !inFunction) {
                inFunction = true;
                mainBtn.setVisible(!skipCalls);
                modePanel.setVisible(hasLines);   // "שורה שורה / לדלג על פונקציות" — רק כשיש פעולות של התלמיד
            }
            // תוכנית שכולה ב-main (בלי פעולות) — מציגים את main
            // (וגם לולאה שלא נגמרת ב-main — רואים את הסיבובים שלפני העצירה, לא רק את הכרטיס)
            if ((s.kind == Kind.END || LoopCard.isStop(s)) && !inFunction && !mainOnly) {
                mainOnly = true;
                rebuild = true;
            }
            if (s.kind == Kind.INPUT) inputSteps.add(i);
            if (visible(s)) vis.add(i);
            scanEmptyBodies(s.where);
        }
        known = n;
        if (error) errorBar.set(Recorder.step(errorAt));
        if (rebuild) {
            rebuildVisible();
            return;
        }
        updateTimeline();
        if (pos < 0 && !vis.isEmpty()) showPos(0);
        else if (pos >= 0 && pos < vis.size() && !unitSig(vis.get(pos)).equals(shownSig)) {
            // הצעד שמוצג קיבל עכשיו את הפעולה של השורה / את המשתנים שאחריה (הם הגיעו אחריו) — מציירים אותו שוב, עם הנפשה
            int p0 = pos;
            pos = p0 - 1;
            showPos(p0, true);
        }
        if (!vis.isEmpty()) overlay.setVisible(false);
        if (followEnd && finished && !vis.isEmpty()) {   // אחרי "סיום הקלט": רואים איך התוכנית הסתיימה
            followEnd = false;
            showPos(vis.size() - 1);
        }
        // הקלט שהוקלד הרגע עצר את התוכנית בשגיאה (למשל אותיות ל-nextInt) — רואים מיד את כרטיס השגיאה
        if (error && !inputSteps.isEmpty() && pos >= 0 && pos < vis.size() && vis.get(pos).equals(inputSteps.get(inputSteps.size() - 1)))
            showPos(vis.size() - 1);
    }

    /**
     * המעקב מתמקד בפעולות שהתלמיד כתב: הצעדים של main עצמו (בניית המבנים — המעטפת) לא מוצגים,
     * אלא אם לוחצים "גם main" או שאין בתוכנית פעולות בכלל. המבנים שנבנו ב-main מופיעים מוכנים.
     */
    private boolean visible(Step s) {
        if (s.kind == Kind.INPUT || waitPoints.contains(s.index)) return true;   // קלט מהמקלדת — תמיד (גם בלי main)
        if (lineAfter() && LineAfter.folded(s.index)) return false;   // הפעולה הראשונה של השורה — מוצגת בתוך צעד השורה (LineAfter)
        boolean always = s.kind == Kind.END || s.kind == Kind.ERROR;
        if (skipCalls) return SkipCalls.shown(s, known);   // "לדלג על פונקציות": רק main (השגיאה והסוף — תמיד)
        return always || showMain || mainOnly || s.calls.size() >= 2;
    }

    /** "שורה שורה": השורה המסומנת מראה את מה שהיא כבר עשתה (LineAfter) */
    private boolean lineAfter() {
        return LineAfter.ENABLED && Recorder.lineMode;
    }

    /** מה שמצויר בצעד vis[p] — כדי לדעת אם צריך לצייר אותו מחדש כשמגיעים עוד צעדים (הפעולה של השורה, המשתנים שאחריה) */
    private String unitSig(int idx) {
        if (!lineAfter()) return "";
        return dataIdx(idx) + ":" + afterIdx(idx);
    }

    /** מאיזה צעד מציירים את המבנים והפלט כשהצעד idx מוצג (LineAfter; ב"לדלג על פונקציות" — אחרי הפעולה שהשורה קראה לה) */
    private int dataIdx(int idx) {
        return skipCalls ? SkipCalls.data(idx, known) : LineAfter.data(idx, known);
    }

    /** הצעד שהמשתנים שלו הם המצב "אחרי השורה" של idx, או -1 */
    private int afterIdx(int idx) {
        return skipCalls ? SkipCalls.after(idx, known) : LineAfter.after(idx, known);
    }

    /** המשתנים שהוצגו בצעד idx (לפעולה שרצה): אחרי השורה, אם ידוע — אחרת של הצעד עצמו */
    private List<String[]> shownVars(int idx) {
        int a = afterIdx(idx);
        Step t = Recorder.step(a >= 0 ? a : idx);
        return t == null ? null : t.vars;
    }

    /**
     * למעקב המשתנים: המשתנים שהוצגו בפעם האחרונה לאותה הפעלה של הפעולה (הצעד המוצג הקודם שלה) — מולם מסמנים מה השתנה.
     * הצעד הראשון של הקריאה — מול המשתנים שלפני השורה.
     */
    private List<String[]> baselineVars(int p, Step s) {
        for (int q = p - 1, lim = 0; q >= 0 && lim < 5000; q--, lim++) {
            Step t = Recorder.step(vis.get(q));
            if (t == null) continue;
            if (t.calls.size() > s.calls.size()) continue;   // בתוך פעולה שהיא קראה לה
            if (t.calls.size() < s.calls.size() || !FrameViz.sameCall(s, 0, t, 0)) break;
            return shownVars(vis.get(q));
        }
        return s.vars;
    }

    /** מעבר בין "שורה שורה" ל"לדלג על פונקציות" — נשארים בערך באותו מקום בהרצה */
    private void setSkipCalls(boolean skip) {
        if (skip == skipCalls) return;
        skipCalls = skip;
        mainBtn.setVisible(inFunction && !skip);   // ב"לדלג על פונקציות" רואים תמיד את main
        rebuildVisible();
    }

    /** בונה מחדש את רשימת הצעדים שמוצגים — ונשארים בערך באותו מקום בהרצה */
    private void rebuildVisible() {
        int cur = pos >= 0 && pos < vis.size() ? vis.get(pos) : 0;
        vis.clear();
        for (int i = 0; i < known; i++) if (visible(Recorder.step(i))) vis.add(i);
        int p = 0;
        for (int i = 0; i < vis.size(); i++) if (vis.get(i) <= cur) p = i;
        pos = -1;
        updateTimeline();
        showPos(p);
    }

    private void updateTimeline() {
        adjusting = true;
        timeline.setMaximum(Math.max(0, vis.size() - 1));
        if (pos >= 0) timeline.setValue(pos);
        adjusting = false;
        updateCounter();
    }

    /** "הבא" / הפעלה אוטומטית: צעד אחד קדימה — עם הנפשה של מה שנוסף / הוצא במבנים (StructAnim) */
    private void next() {
        if (pos < vis.size() - 1) showPos(pos + 1, true);
    }

    private void prev() {
        if (pos > 0) showPos(pos - 1);
    }

    private int delay() {
        return 1700 - speed.getValue() * 160;
    }

    private void togglePlay() {
        if (player.isRunning()) {
            player.stop();
            playWaits = false;
            playBtn.setText("הפעלה");
            playBtn.setIcon(new Glyph(Glyph.PLAY));
        } else {
            if (pos >= vis.size() - 1) showPos(0);
            player.setDelay(delay());
            player.start();
            playBtn.setText("עצירה");
            playBtn.setIcon(new Glyph(Glyph.PAUSE));
        }
    }

    private void updateCounter() {
        counter.set(vis.isEmpty() ? -1 : pos + 1, vis.size());
        prevBtn.setEnabled(pos > 0);
        nextBtn.setEnabled(pos < vis.size() - 1);
    }

    private void showPos(int p) {
        showPos(p, false);
    }

    /**
     * מציגים את הצעד p. forward — הגענו אליו ב"הבא" (או בהפעלה האוטומטית): אם זה בדיוק הצעד שאחרי מה שמוצג —
     * המבנים מונפשים (איבר נכנס / יוצא). אחורה, קפיצה (סרגל הזמן, Home / End, לחיצה על צעד) — בלי הנפשה
     */
    private void showPos(int p, boolean forward) {
        if (p < 0 || p >= vis.size()) return;
        boolean animate = forward && p == pos + 1;
        boolean first = pos < 0;   // הצעד הראשון של ההרצה (לא הגיעו אליו ב"הבא")
        int interval = player.isRunning() ? delay() : 0;
        pos = p;
        int idx = vis.get(p);
        Step s = Recorder.step(idx);
        // "כל שורה": המבנים, הפלט והמשתנים — אחרי שהשורה רצה (LineAfter); הצעד s נשאר הצעד המייצג (הסימונים בקוד)
        boolean after = lineAfter() && (s.kind == Kind.LINE || s.kind == Kind.INPUT || LineAfter.op(s));
        Step d = after ? Recorder.step(dataIdx(idx)) : s;
        if (d == null) d = s;
        // המבנים והשמות שמצביעים עליהם — אחרי ההשמה של השורה (curr = curr.getNext()), ולא רק אחרי הפעולה שבה (AfterView)
        int next = after ? afterIdx(idx) : -1;
        Step drawn = AfterView.of(d, next >= 0 ? Recorder.step(next) : null);
        shownSig = unitSig(idx);
        errorShown = s.kind == Kind.ERROR;
        errorBar.atError(idx == errorAt);
        adjusting = true;
        timeline.setValue(p);
        adjusting = false;
        updateCounter();

        structs.setStep(drawn, animate, interval);
        objDock.setStep(d);
        classDiagram.setStep(d);
        // רקורסיה: כל עוד הצעד בתוך הרקורסיה — מעקב הרקורסיה (כרטיס לכל קריאה, והמבנים בקטן מתחת); אחר כך — חזרה למבנים
        boolean rec;
        try {
            rec = inRecursion(s);
        } catch (RuntimeException e) {
            rec = false;
        }
        boolean switched = rec != recursionShown;
        if (switched) showView(rec);
        if (recursionShown) {
            recursion.setStep(vis.get(p));
            miniStructs.setStep(drawn, animate && !switched, interval);
            boolean show = !drawn.views.isEmpty();
            if (miniBox.isVisible() != show) {
                miniBox.setVisible(show);
                miniBox.getParent().revalidate();
            }
        }
        // התוכנית מחכה לקלט, ואנחנו בצעד האחרון: השורה שקוראת מסומנת (גם אם הצעד האחרון הוא פעולה בשורה אחרת)
        Frame wait = inputShown && p == vis.size() - 1 ? Keyboard.waitFrame() : null;
        boolean waitHere = wait != null && wait.line > 0 && (s.where == null || !sameFile(s.where, wait) || s.where.line != wait.line);
        updateCode(waitHere ? wait : s.where);
        String inside = SelfViz.where(s);   // פעולה של אובייקט: "בתוך d1.birthday()"
        if (inside != null && s.where != null && codeSub.getText().contains("בתוך")) codeSub.setText(lrm(s.where.file) + "   ·   בתוך " + lrm(inside));
        CondViz.Marks marks = null;
        if (Recorder.lineMode && codeLine > 0) {
            try {
                marks = CondViz.marks(vis.get(p));
            } catch (RuntimeException e) {
                marks = null;   // בלי סימון התנאים
            }
        }
        code.marks = marks;
        // פעולה שקוראת לפעולת עזר: היציאה אליה והחזרה (לא מ-main)
        CallViz.State call = null;
        if (Recorder.lineMode && CallViz.any()) {
            if (!callStrip.isVisible()) {
                callStrip.setVisible(true);
                callStrip.getParent().revalidate();
            }
            try {
                call = CallViz.state(vis.get(p));
            } catch (RuntimeException e) {
                call = null;   // בלי סימון הקריאות
            }
            callStrip.set(call, s.calls);
        }
        code.call = call;
        code.fileKey = codeKey;
        // הלולאה חוזרת להתחלה: חץ מונפש מהסוף של הלולאה אל השורה שחוזרים אליה (ונעלם)
        LoopArrow.Jump jump = null;
        if (Recorder.lineMode && codeLine > 0) {
            try {
                jump = LoopArrow.at(vis.get(p));
            } catch (RuntimeException e) {
                jump = null;   // בלי החץ
            }
            if (jump != null && !jump.fileKey.equals(codeKey)) jump = null;
        }
        code.loopAnim.start(jump, player.isRunning() ? delay() : 0);
        code.inputWait = wait != null && codeLine == wait.line ? wait.line : -1;
        code.inputStep = s.kind == Kind.INPUT && s.where != null && !waitHere;
        code.inputTyped = code.inputStep ? typedOf(s) : null;
        code.inputLine = s.where == null ? -1 : s.where.line;
        code.loopLine = Recorder.lineMode ? LoopCard.tagLine(s) : -1;
        // לולאה שלא רצה אף לא פעם אחת: נורה צהובה מהבהבת ליד שורת הלולאה (LoopSkip)
        code.skipLine = -1;
        if (Recorder.lineMode && codeLine > 0) {
            try {
                code.skipLine = LoopSkip.at(vis.get(p));
            } catch (RuntimeException e) {
                code.skipLine = -1;   // בלי האזהרה
            }
        }
        code.repaint();
        nextLine = -1;
        if (after && p + 1 < vis.size() && s.where != null) {   // השורה שתרוץ בצעד הבא — חץ קטן ועדין ליד מספר השורה
            Step nx = Recorder.step(vis.get(p + 1));
            if (nx != null && nx.where != null && sameFile(nx.where, s.where) && nx.where.line != s.where.line) nextLine = nx.where.line;
        }
        gutter.repaint();
        if (Recorder.lineMode) {
            VarsPanel.After va = null;
            if (after) {
                int a = afterIdx(idx);
                Step as = a >= 0 ? Recorder.step(a) : null;
                va = new VarsPanel.After(as != null ? as.vars : s.vars, baselineVars(p, s));
            }
            varsPanel.set(s, codeKey, call, va);
        }
        showOutput(d);
        syncInputBar();
        // הנפשות קטנות בפינה (FunAnim), כל אחת פעם אחת בהרצה: 67 בשורה שרצה / שהוקלד, ואובייקט של Car / Dog / Cat
        if (!exporting && (forward || first || s.kind == Kind.INPUT)) {
            String line = null;
            if ((forward || first) && codeText != null && codeLine >= 1) {
                String[] ls = codeText.split("\n", -1);
                if (codeLine <= ls.length) line = ls[codeLine - 1];
            }
            boolean inMain = s.where == null || "main".equalsIgnoreCase(s.where.method);
            FunAnim.onStep(this, structs, line, inMain ? null : s.where.className, s.kind == Kind.INPUT ? typedOf(s) : null);
        }
    }

    private static boolean sameFile(Frame a, Frame b) {
        return (a.packagePath() + a.file).equals(b.packagePath() + b.file);
    }

    // ------------------------------------------------------------ קלט מהמקלדת

    /**
     * התוכנית מחכה לקלט. לא קופצים לשם: נשארים בצעד שמוצג, וממשיכים שורה אחר שורה ("הבא" / הפעלה) — כך רואים מה כל שורה
     * עשתה בדרך (למשל בלולאה: החוליה שנוצרה, החיבור, הקידום), ולא ישר את המצב שלפני הקלט הבא. שדה ההקלדה מופיע
     * כשמגיעים לשורה שמחכה (syncInputBar); עד אז — פס צר שאומר באיזו שורה מחכים, עם "קפיצה לשורה" (וגם הסימן שליד מונה הצעדים).
     */
    private void startWaiting() {
        shownWait = Keyboard.waitId();
        followEnd = false;
        boolean rebuild = false;
        int ws = Keyboard.waitStep();
        shownWaitStep = ws;
        if (ws >= 0 && ws < known && waitPoints.add(ws)) rebuild = true;
        // תוכנית שעד עכשיו כולה ב-main (כמו רוב התוכניות עם Scanner): מראים את main — רואים את השאלות ואת הקלט
        if (!inFunction && !showMain && !mainOnly) {
            showMain = true;
            mainBtn.setSelected(true);
            recursion.setHideMain(false);
            rebuild = true;
        }
        if (rebuild) rebuildVisible();
        else updateTimeline();
        overlay.setVisible(false);
        inputShown = true;
        inputBarWait = -1;   // קלט חדש — הפס נפתח מחדש (עם השאלה והשורה שלו)
        if (!vis.isEmpty()) {
            // בלי "שורה שורה" (רק פעולות על מבנים) אין שורות לעבור עליהן — כמו קודם, ישר למקום שמחכה
            if (pos < 0) showPos(Recorder.lineMode ? 0 : vis.size() - 1);
            else if (!Recorder.lineMode) showPos(vis.size() - 1);
            else if (pos >= vis.size() - 1) showPos(vis.size() - 1);   // כבר בשורה שמחכה — עכשיו עם התגית "מחכה לקלט"
            else syncInputBar();
        } else if (Keyboard.waitFrame() != null) {   // עוד אין אף צעד (הרצה בלי שורות) — לפחות השורה שקוראת
            updateCode(Keyboard.waitFrame());
            code.inputWait = codeLine;
            code.repaint();
            syncInputBar();
        } else {
            syncInputBar();
        }
        setTitle(TITLE + "  —  מחכה לקלט מהמקלדת");   // רואים גם בשורת המשימות
        busy.repaint();
        if (!inputFocused && !isActive()) toFront();   // בפעם הראשונה: החלון קדימה, כדי שאפשר יהיה להקליד מיד
        inputFocused = true;
    }

    /** הקלט (waitId) שהפס פתוח בשבילו; -1 — הפס סגור */
    private int inputBarWait = -1;

    /** התוכנית מחכה לקלט, והצעד שמוצג הוא השורה שמחכה (האחרון) — או שאין עדיין צעדים */
    private boolean atWait() {
        return inputShown && (vis.isEmpty() || pos >= vis.size() - 1);
    }

    /**
     * הפס עם שדה ההקלדה מוצג רק כשהשורה שמחכה לקלט היא זו שמוצגת: מי שעוד בשורות שלפניה רואה אותן אחת אחת, ורק כשמגיע
     * לשורה שקוראת מהמקלדת — מקליד. נקרא אחרי כל מעבר בין צעדים, וכשהתוכנית מתחילה / מפסיקה לחכות.
     */
    private void syncInputBar() {
        boolean here = atWait(), ahead = inputShown && !here;
        if (here && !(inputBarWait == Keyboard.waitId() && !inputBarPending)) {
            inputBarWait = Keyboard.waitId();
            inputBarPending = false;
            inputBar.open(Keyboard.waitFrame(), Keyboard.waitWhat(), Keyboard.waitCall(), promptText());
            showInputBar(true);
            if (player.isRunning()) {   // ההפעלה האוטומטית הגיעה לקלט: עוצרת כאן, וממשיכה לבד אחרי שמקלידים
                togglePlay();
                resumePlay = true;
            }
            SwingUtilities.invokeLater(new Runnable() {
                public void run() { inputBar.field.requestFocusInWindow(); }
            });
        } else if (ahead && !(inputBarWait == Keyboard.waitId() && inputBarPending)) {
            // מחכה לקלט בשורה שעוד לא הגענו אליה: פס צר שאומר איפה, עם "קפיצה לשורה" — בלי שדה ההקלדה
            boolean hadField = inputBarWait != -1 && !inputBarPending;
            inputBarWait = Keyboard.waitId();
            inputBarPending = true;
            inputBar.pending(Keyboard.waitFrame());
            showInputBar(true);
            if (hadField) getRootPane().requestFocusInWindow();   // המקשים חוזרים לניווט
        } else if (!here && !ahead && inputBarWait != -1) {
            inputBarWait = -1;
            inputBarPending = false;
            showInputBar(false);
            getRootPane().requestFocusInWindow();
        }
        busy.repaint();
    }

    /** הפס פתוח במצב "מחכה בהמשך" (בלי שדה ההקלדה) */
    private boolean inputBarPending;

    private void showInputBar(boolean show) {
        if (inputBar.isVisible() == show) return;
        inputBar.setVisible(show);
        leftBox.revalidate();
    }

    /** ההפעלה האוטומטית נעצרה בשביל קלט — אחרי ההקלדה היא ממשיכה */
    private boolean resumePlay;
    /** ההפעלה האוטומטית ממשיכה אחרי קלט: בסוף הצעדים היא מחכה לצעדים הבאים של התוכנית (ולא נעצרת) */
    private boolean playWaits;

    /** קפיצה לשורה שמחכה לקלט (לחיצה על הסימן שליד מונה הצעדים) */
    private void goToWait() {
        if (inputShown && !vis.isEmpty() && pos < vis.size() - 1) showPos(vis.size() - 1);
    }

    /**
     * הקלט הגיע: הפס נעלם; אם היינו בסוף — רואים את צעד הקלט ("⌨ הוקלד: 5"), והתוכנית ממשיכה.
     * בלי קלט חדש ("סיום הקלט") — כשהתוכנית מסתיימת (או נעצרת בשגיאה, כי אין קלט) קופצים לסוף.
     */
    private void stopWaiting(boolean atEnd) {
        inputShown = false;
        inputBarWait = -1;
        inputBarPending = false;
        inputBar.setVisible(false);
        leftBox.revalidate();
        setTitle(TITLE);
        busy.repaint();
        int last = inputSteps.isEmpty() ? -1 : inputSteps.get(inputSteps.size() - 1);
        int vi = atEnd && last > shownWaitStep ? vis.indexOf(last) : -1;
        if (vi >= 0 && errorAt > last) vi = vis.size() - 1;   // הקלט עצר את התוכנית בשגיאה — כרטיס השגיאה
        if (vi >= 0) showPos(vi);
        else if (pos >= 0 && pos < vis.size()) showPos(pos);   // בלי התגית "מחכה"
        followEnd = atEnd && vi < 0;
        if (followEnd && finished) {
            followEnd = false;
            showPos(vis.size() - 1);
        }
        getRootPane().requestFocusInWindow();   // המקשים חוזרים לניווט
        if (resumePlay) {   // ההפעלה האוטומטית עצרה בשביל הקלט — ממשיכה מהשורה שאחריו (בלי לחזור להתחלה)
            resumePlay = false;
            if (!player.isRunning() && vi >= 0) {
                playWaits = true;
                player.setDelay(delay());
                player.start();
                playBtn.setText("עצירה");
                playBtn.setIcon(new Glyph(Glyph.PAUSE));
            }
        }
    }

    /** מה שהוקלד בצעד הקלט (גם מצעד שנטען מקובץ — מתוך הטקסט "קלט מהמקלדת: 5"); null = "סוף הקלט" */
    private static String typedOf(Step s) {
        if (s.input != null) return s.input;
        String t = s.text == null ? "" : s.text.replace("\u200F", "");
        if (!t.startsWith("קלט מהמקלדת:")) return null;
        return t.substring("קלט מהמקלדת:".length()).trim().replace("\u200E", "");
    }

    /**
     * השאלה שהתוכנית הדפיסה לפני שהיא מחכה (השורה האחרונה בפלט; ואם היא ריקה — זו שלפניה),
     * אבל לא מה שכבר הוקלד קודם (אם אחרי הקלט הקודם לא הודפס כלום — אין שאלה).
     */
    private String promptText() {
        String out = Recorder.outputUpTo(Integer.MAX_VALUE);
        if (!inputSteps.isEmpty()) {
            Step last = Recorder.step(inputSteps.get(inputSteps.size() - 1));
            if (last.outLen >= out.length()) return "";
        }
        String[] lines = out.replace("\r", "").split("\n", -1);
        for (int i = lines.length - 1; i >= 0 && i >= lines.length - 2; i--) {
            String l = lines[i].trim();
            if (!l.isEmpty()) return l.length() > 50 ? "…" + l.substring(l.length() - 49) : l;
        }
        return "";
    }

    /** הפלט עד הצעד הזה — ומה שהוקלד מהמקלדת מודגש בצבע של קלט */
    private void showOutput(Step s) {
        String raw = Recorder.outputUpTo(s.outLen);
        List<int[]> typed = new ArrayList<int[]>();
        for (int idx : inputSteps) {
            if (idx > s.index) break;
            Step t = Recorder.step(idx);
            String in = typedOf(t);
            if (in == null || in.isEmpty()) continue;
            int at = -1;
            // ב-Java: הקלט ואחריו ירידת שורה — בדיוק לפני outLen של צעד הקלט (מקובץ צעדים — אולי מעט אחריו)
            for (int e : new int[] { t.outLen - 1, t.outLen - 2, t.outLen }) {
                int b = e - in.length();
                if (b >= 0 && e <= raw.length() && raw.startsWith(in, b)) { at = b; break; }
            }
            if (at < 0) {
                int b = raw.indexOf(in, Math.max(0, t.outLen - in.length() - 2));
                if (b >= 0 && b <= t.outLen + 2) at = b;
            }
            if (at >= 0) typed.add(new int[] { at, at + in.length() });
        }
        console.show(raw, typed);
    }

    // ------------------------------------------------------------ קוד

    private void updateCode(Frame f) {
        if (f == null) return;
        String key = f.packagePath() + f.file;
        if (!key.equals(codeKey)) {
            codeKey = key;
            code.getHighlighter().removeAllHighlights();   // הסימון של הקובץ הקודם — אחרת הוא נשאר על השורה הראשונה
            codeHighlight = null;
            List<String> lines = SourceFiles.lines(f);
            codeText = lines == null ? null : String.join("\n", lines);
            if (lines == null) {
                code.setText("קובץ המקור " + key + " לא נמצא.\n(צריך להריץ מתוך תיקיית הפרויקט כדי לראות את הקוד)");
                codeSub.setText(f.file);
                codeLine = -1;
                gutter.revalidate();
                return;
            }
            StringBuilder b = new StringBuilder();
            // כל שורה "משמאל לימין" — כדי שמחרוזות בעברית לא יהפכו את סדר השורה
            for (int i = 0; i < lines.size(); i++) b.append(ltr(lines.get(i))).append(i < lines.size() - 1 ? "\n" : "");
            code.showCode(b.toString());
            gutter.revalidate();
        }
        codeSub.setText(lrm(f.file) + "   ·   בתוך " + method(f));
        codeLine = f.line;
        gutter.repaint();
        try {
            Highlighter h = code.getHighlighter();
            if (codeHighlight != null) h.removeHighlight(codeHighlight);
            codeHighlight = null;
            if (f.line < 1 || f.line > code.getLineCount()) return;
            final int start = code.getLineStartOffset(f.line - 1);
            codeHighlight = h.addHighlight(start, code.getLineEndOffset(f.line - 1), new LinePainter());
            code.repaint();
            SwingUtilities.invokeLater(new Runnable() {
                public void run() { scrollToCenter(start); }
            });
        } catch (BadLocationException ignored) {}
    }

    @SuppressWarnings("deprecation")
    private void scrollToCenter(int offset) {
        try {
            Rectangle r = code.modelToView(offset);
            if (r == null) return;
            Rectangle vis = code.getVisibleRect();
            int y = Math.max(0, r.y - vis.height / 2 + r.height / 2);
            code.scrollRectToVisible(new Rectangle(vis.x, y, 1, vis.height));
        } catch (BadLocationException ignored) {}
    }

    /** אזור הקוד: טקסט צבעוני (מילים שמורות, טיפוסים, פעולות, משתנים, מחרוזות, הערות), בלי גלישת שורות */
    private static final class CodePane extends javax.swing.JTextPane {
        private final javax.swing.text.SimpleAttributeSet[] styles = new javax.swing.text.SimpleAttributeSet[9];
        /** התנאים בצעד הנוכחי (CondViz): התגית בשורת התנאי, והענף שרץ / שמדלגים עליו */
        CondViz.Marks marks;
        /** הקריאה לפעולת עזר בצעד הנוכחי (CallViz) — או null; fileKey = הקובץ שמוצג */
        CallViz.State call;
        String fileKey;
        /** החץ של "חוזרים לראש הלולאה" (LoopArrow) — מופיע לרגע בצעד שבו הלולאה חוזרת להתחלה */
        final LoopArrow.Anim loopAnim = new LoopArrow.Anim(this);
        /** קלט מהמקלדת: השורה שמחכה עכשיו לקלט (או -1); בצעד קלט — מה שהוקלד (או null) והשורה שלו */
        int inputWait = -1, inputLine = -1;
        boolean inputStep;
        String inputTyped;
        /** הטבעת "הנושמת" סביב התגית "מחכה לקלט" (0..1) */
        float pulse() {
            return (float) (0.5 + 0.5 * Math.sin(System.currentTimeMillis() / 260.0));
        }
        /** לולאה שלא נגמרת בצעד הזה: השורה שמסמנים בה "∞ הלולאה לא נגמרת" (או -1) — LoopCard */
        int loopLine = -1;
        /** לולאה שלא רצה אף לא פעם אחת בצעד הזה: שורת הלולאה שמסמנים בנורה צהובה מהבהבת (או -1) — LoopSkip */
        int skipLine = -1;

        @Override
        protected void paintComponent(Graphics g0) {
            if (call != null) {   // הרקע של השורה שמחכה — מתחת לטקסט
                Graphics2D g = (Graphics2D) g0.create();
                try {
                    g.setColor(getBackground());
                    g.fillRect(0, 0, getWidth(), getHeight());
                    CallPaint.background(g, this, call, fileKey);
                } catch (RuntimeException e) {
                    // בלי
                }
                g.dispose();
                setOpaque(false);
                super.paintComponent(g0);
                setOpaque(true);
            } else {
                super.paintComponent(g0);
            }
            if (marks == null && call == null && !loopAnim.active() && inputWait < 0 && !inputStep && loopLine < 0 && skipLine < 0) return;
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            java.util.Map<Integer, Integer> used = new java.util.HashMap<Integer, Integer>();
            try {
                CondPaint.paint(g, this, marks, used);
            } catch (RuntimeException e) {
                // בלי סימון התנאים — הקוד עצמו מוצג כרגיל
            }
            try {
                CallPaint.foreground(g, this, call, fileKey, used);
            } catch (RuntimeException e) {
                // בלי סימון הקריאות
            }
            try {
                loopAnim.paint(g, this, CallPaint.arrowLines(call, fileKey));
            } catch (RuntimeException e) {
                // בלי החץ של הלולאה
            }
            try {
                if (inputWait > 0) InputPaint.waiting(g, this, inputWait, used, pulse());
                else if (inputStep && inputLine > 0 && inputTyped != null) InputPaint.typed(g, this, inputLine, inputTyped, used);
                else if (inputStep && inputLine > 0) InputPaint.ended(g, this, inputLine, used);
            } catch (RuntimeException e) {
                // בלי סימון הקלט
            }
            if (loopLine > 0) {
                try {
                    LoopCard.paintTag(g, this, loopLine, used);
                } catch (RuntimeException e) {
                    // בלי תגית הלולאה
                }
            }
            if (skipLine > 0) {
                try {
                    LoopSkip.paint(g, this, skipLine, used, LoopSkip.blink(System.currentTimeMillis()));
                } catch (RuntimeException e) {
                    // בלי האזהרה של הלולאה
                }
            }
            g.dispose();
        }

        CodePane() {
            for (int k = 0; k < styles.length; k++) {
                styles[k] = new javax.swing.text.SimpleAttributeSet();
                javax.swing.text.StyleConstants.setForeground(styles[k], Syntax.color(k));
                javax.swing.text.StyleConstants.setItalic(styles[k], k == Syntax.COMMENT);
            }
        }

        @Override
        public boolean getScrollableTracksViewportWidth() {
            // בלי גלישה — גוללים לצדדים (אבל כשהקוד צר מהחלון — ממלאים את כל הרוחב)
            return getParent() == null || getUI().getPreferredSize(this).width <= getParent().getWidth();
        }

        void showCode(String text) {
            setText(text);
            javax.swing.text.StyledDocument doc = getStyledDocument();
            doc.setCharacterAttributes(0, doc.getLength(), styles[Syntax.PLAIN], true);
            for (int[] t : Syntax.tokens(text)) doc.setCharacterAttributes(t[0], t[1] - t[0], styles[t[2]], false);
            setCaretPosition(0);
        }

        int getLineCount() {
            return getDocument().getDefaultRootElement().getElementCount();
        }

        int getLineStartOffset(int line) throws BadLocationException {
            return getDocument().getDefaultRootElement().getElement(line).getStartOffset();
        }

        int getLineEndOffset(int line) throws BadLocationException {
            return getDocument().getDefaultRootElement().getElement(line).getEndOffset();
        }
    }

    /** צובע את כל רוחב השורה הנוכחית */
    private final class LinePainter implements Highlighter.HighlightPainter {
        @SuppressWarnings("deprecation")
        public void paint(Graphics g, int p0, int p1, Shape bounds, JTextComponent c) {
            try {
                Rectangle r = c.modelToView(p0);
                g.setColor(errorShown ? ERROR_LINE : Theme.CODE_LINE);
                g.fillRect(0, r.y, c.getWidth(), r.height);
            } catch (BadLocationException ignored) {}
        }
    }

    /** מספרי השורות משמאל לקוד, עם חץ בשורה הנוכחית */
    private final class Gutter extends JComponent {
        @Override
        public Dimension getPreferredSize() {
            FontMetrics fm = getFontMetrics(code.getFont());
            int digits = Math.max(2, String.valueOf(code.getLineCount()).length());
            return new Dimension(fm.charWidth('0') * digits + 30, code.getPreferredSize().height);
        }

        @Override
        @SuppressWarnings("deprecation")
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            Rectangle clip = g.getClipBounds();
            g.setColor(Theme.GUTTER);
            g.fillRect(clip.x, clip.y, clip.width, clip.height);
            g.setColor(Theme.BORDER);
            g.drawLine(getWidth() - 1, clip.y, getWidth() - 1, clip.y + clip.height);
            FontMetrics fm = g.getFontMetrics(code.getFont());
            int n = code.getLineCount();
            for (int i = 0; i < n; i++) {
                Rectangle r;
                try { r = code.modelToView(code.getLineStartOffset(i)); } catch (BadLocationException e) { continue; }
                if (r == null || r.y + r.height < clip.y) continue;
                if (r.y > clip.y + clip.height) break;
                boolean cur = i + 1 == codeLine;
                java.util.Set<Integer> warned = warnLines.get(codeKey);
                if (warned != null && warned.contains(i + 1) && !cur) {   // if / for שנסגר מיד ב-";" — מספר השורה על רקע צהוב
                    g.setColor(WARN_BG);
                    g.fillRect(0, r.y, getWidth() - 1, r.height);
                    g.setColor(WARN_INK);
                    g.fillRect(0, r.y, 3, r.height);
                }
                if (cur) {
                    g.setColor(errorShown ? ERROR_LINE : Theme.CODE_LINE);
                    g.fillRect(0, r.y, getWidth() - 1, r.height);
                    g.setColor(errorShown ? ERROR_INK : Theme.CODE_BAR);
                    Path2D.Double a = new Path2D.Double();
                    int cy = r.y + r.height / 2;
                    a.moveTo(4, cy - 5);
                    a.lineTo(10, cy);
                    a.lineTo(4, cy + 5);
                    a.closePath();
                    g.fill(a);
                }
                if (!cur && i + 1 == nextLine) {   // השורה הבאה בתור — משולש חלול ועדין
                    g.setColor(new Color(0x9AA4B2));
                    g.setStroke(new BasicStroke(1.3f));
                    Path2D.Double a = new Path2D.Double();
                    int cy = r.y + r.height / 2;
                    a.moveTo(4.5, cy - 4);
                    a.lineTo(9.5, cy);
                    a.lineTo(4.5, cy + 4);
                    a.closePath();
                    g.draw(a);
                }
                Color stripe = stripe(i + 1);
                if (stripe != null) {   // הורשה (Poly): פס בצבע המחלקה לאורך הקוד שלה
                    g.setColor(stripe);
                    g.fillRect(getWidth() - 7, r.y, 5, r.height);
                }
                String s = String.valueOf(i + 1);
                g.setFont(cur ? code.getFont().deriveFont(Font.BOLD) : code.getFont());
                g.setColor(cur ? Theme.TEXT : new Color(0xA0A7B4));
                g.drawString(s, getWidth() - 10 - fm.stringWidth(s), r.y + fm.getAscent() + (r.height - fm.getHeight()) / 2);
            }
            g.dispose();
        }
    }

    // ------------------------------------------------------------ הפס של המחלקות בחלון הקוד (Poly)

    private String codeText, stripeKey;
    private String[] stripeOf;
    private java.util.Set<String> diagramNames = new java.util.HashSet<String>();

    /** הצבע של הפס בשורה (מחלקה בעץ הורשה — הצבע שלה; מחלקה אחרת שבתרשים המחלקות — אפור), או null */
    private Color stripe(int line) {
        try {
            String key = codeKey + "|" + Poly.all().size() + "|" + Poly.usedCount();   // גם כשההרצה מתחילה להשתמש במחלקה נוספת
            if (!key.equals(stripeKey)) {
                stripeKey = key;
                stripeOf = Poly.classLines(codeText);
                diagramNames = new java.util.HashSet<String>();
                for (Model.ClassInfo c : Poly.diagramClasses()) diagramNames.add(c.name);
            }
            String cls = stripeOf == null || line >= stripeOf.length ? null : stripeOf[line];
            if (cls == null) return null;
            if (Poly.inHierarchy(cls)) return Poly.ink(cls);
            return diagramNames.contains(cls) ? Poly.GRAY : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    /** "solve()" — מוקף בסימני כיוון כדי שהסוגריים לא יקפצו בתוך טקסט בעברית */
    private static String method(Frame f) {
        return f.method.equals("<init>") ? "בנאי" : lrm(f.method + "()");
    }

    private static String lrm(String s) {
        return "\u200E" + s + "\u200E";
    }

    /**
     * שורת קוד משמאל לימין גם כשיש בה מחרוזות בעברית: סימן כיוון (LRM) משני צידי כל מרכאה,
     * כדי שמספרים שאחרי "מחרוזת בעברית" לא "יימשכו" לתוכה ויהפכו את סדר השורה.
     */
    private static String ltr(String line) {
        String s = "\u200E" + line.replace("\"", "\u200E\"\u200E").replace("'", "\u200E'\u200E");
        // רצף של מילים בעברית (הערה / מחרוזת) נקרא מימין לשמאל, בלי להפוך את שאר השורה
        return HEBREW_RUN.matcher(s).replaceAll("\u202B$0\u202C\u200E");
    }

    private static final java.util.regex.Pattern HEBREW_RUN = java.util.regex.Pattern.compile(
            "[\u0590-\u05FF](?:[\u0590-\u05FF \\-.,:;!?()0-9]*[\u0590-\u05FF])?");

    /** הפלט: מה שהתוכנית הדפיסה, ומה שהוקלד מהמקלדת — מודגש בצבע של קלט (על רקע עדין), כמו בקונסול של Eclipse */
    private static final class ConsolePane extends javax.swing.JTextPane {
        private final javax.swing.text.SimpleAttributeSet plain = new javax.swing.text.SimpleAttributeSet();
        private final javax.swing.text.SimpleAttributeSet typed = new javax.swing.text.SimpleAttributeSet();
        private String shown;
        private String shownRanges;

        ConsolePane() {
            javax.swing.text.StyleConstants.setForeground(typed, InputPaint.INPUT);
            javax.swing.text.StyleConstants.setBold(typed, true);
            javax.swing.text.StyleConstants.setBackground(typed, InputPaint.SOFT);
        }

        @Override
        public boolean getScrollableTracksViewportWidth() {
            // בלי גלישת שורות, כמו בקונסול (כשהפלט צר מהחלון — ממלאים את כל הרוחב)
            return getParent() == null || getUI().getPreferredSize(this).width <= getParent().getWidth();
        }

        /** raw = הפלט כמו שהוא (אולי עם \r\n); ranges = מה שהוקלד, כמקומות ב-raw */
        void show(String raw, List<int[]> ranges) {
            StringBuilder key = new StringBuilder();
            for (int[] r : ranges) key.append(r[0]).append('-').append(r[1]).append(',');
            if (raw.equals(shown) && key.toString().equals(shownRanges)) return;
            shown = raw;
            shownRanges = key.toString();
            // המסמך לא שומר \r — מתרגמים את המקומות בהתאם
            int[] map = new int[raw.length() + 1];
            StringBuilder text = new StringBuilder(raw.length());
            for (int i = 0; i < raw.length(); i++) {
                map[i] = text.length();
                if (raw.charAt(i) != '\r') text.append(raw.charAt(i));
            }
            map[raw.length()] = text.length();
            setText(text.toString());
            javax.swing.text.StyledDocument doc = getStyledDocument();
            doc.setCharacterAttributes(0, doc.getLength(), plain, true);
            for (int[] r : ranges) {
                int a = map[Math.min(r[0], raw.length())], b = map[Math.min(r[1], raw.length())];
                if (b > a && b <= doc.getLength()) doc.setCharacterAttributes(a, b - a, typed, false);
            }
            // שורה שמתחילה בעברית — מימין לשמאל (כך "הכנס מספר: " ואחריה הקלט נקראות נכון); שאר השורות משמאל לימין.
            // שורות עבריות רצופות — בפעולה אחת (פלט ארוך)
            doc.setParagraphAttributes(0, doc.getLength(), ltr, false);   // בלי שארית מהטקסט הקודם
            javax.swing.text.Element root = doc.getDefaultRootElement();
            int from = -1;
            for (int i = 0; i <= root.getElementCount(); i++) {
                javax.swing.text.Element e = i < root.getElementCount() ? root.getElement(i) : null;
                boolean r = e != null && rtlLine(text, e.getStartOffset(), Math.min(e.getEndOffset(), text.length()));
                if (r && from < 0) from = e.getStartOffset();
                if (!r && from >= 0) {
                    int to = e == null ? doc.getLength() : e.getStartOffset();
                    doc.setParagraphAttributes(from, Math.max(1, to - from), rtl, false);
                    from = -1;
                }
            }
            setCaretPosition(doc.getLength());
        }

        private final javax.swing.text.SimpleAttributeSet rtl = new javax.swing.text.SimpleAttributeSet();
        private final javax.swing.text.SimpleAttributeSet ltr = new javax.swing.text.SimpleAttributeSet();
        {
            rtl.addAttribute(java.awt.font.TextAttribute.RUN_DIRECTION, java.awt.font.TextAttribute.RUN_DIRECTION_RTL);
            ltr.addAttribute(java.awt.font.TextAttribute.RUN_DIRECTION, java.awt.font.TextAttribute.RUN_DIRECTION_LTR);
            javax.swing.text.StyleConstants.setAlignment(rtl, javax.swing.text.StyleConstants.ALIGN_LEFT);
            javax.swing.text.StyleConstants.setAlignment(ltr, javax.swing.text.StyleConstants.ALIGN_LEFT);
        }

        /** האות "החזקה" הראשונה בשורה (עברית / לטינית) קובעת את הכיוון, כמו dir=auto */
        private static boolean rtlLine(CharSequence t, int from, int to) {
            for (int i = from; i < to; i++) {
                byte d = Character.getDirectionality(t.charAt(i));
                if (d == Character.DIRECTIONALITY_LEFT_TO_RIGHT) return false;
                if (d == Character.DIRECTIONALITY_RIGHT_TO_LEFT || d == Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC) return true;
            }
            return false;
        }
    }

    /**
     * הפס שמופיע כשהתוכנית מחכה לקלט: מה היא מחכה לו ואיפה ("שורה 7: in.nextInt()"), השאלה שהיא הדפיסה,
     * שדה הקלדה (מקבל את המקלדת מיד), "שליחה" (או Enter) ו"סיום הקלט" (אין עוד קלט — כמו Ctrl+D / Ctrl+Z בקונסול).
     */
    private final class InputBar extends JPanel {
        final JTextField field = new JTextField();
        private final JLabel title = label("", Theme.title, InputPaint.INPUT_DARK);
        private final JLabel where = label("", Theme.small, Theme.MUTED);
        private final JLabel prompt = label("", Theme.mono, Theme.TEXT);
        private final JButton send = new JButton("שליחה");
        private final JButton end = small("סיום הקלט", "אין עוד קלט: התוכנית מקבלת \"סוף הקלט\" (כמו Ctrl+D / Ctrl+Z בקונסול)");
        /** כשהשורה שמחכה לקלט עוד לא מוצגת: במקום שדה ההקלדה — לאן ממשיכים, וקפיצה לשם */
        private final JButton jump = small("קפיצה לשורה", "מדלגים ישר לשורה שמחכה לקלט (בלי לעבור על השורות שבדרך)");
        private JPanel row;

        InputBar() {
            super(new BorderLayout(0, 8));
            setOpaque(false);
            setBorder(BorderFactory.createEmptyBorder(10, 16, 12, 16));
            JPanel head = new JPanel(new FlowLayout(FlowLayout.LEADING, 8, 0));
            head.setOpaque(false);
            JLabel icon = new JLabel(InputPaint.icon(1.6f, InputPaint.INPUT));
            head.add(icon);
            head.add(title);
            head.add(where);
            jump.setForeground(InputPaint.INPUT_DARK);
            jump.addActionListener(new ActionListener() {
                public void actionPerformed(ActionEvent e) { goToWait(); }
            });
            head.add(jump);
            add(head, BorderLayout.NORTH);

            field.setFont(Theme.z(Theme.monoBig));
            field.setForeground(Theme.TEXT);
            field.setToolTipText(Syntax.csharp ? "אפשר להקליד גם בחלון הקונסול / בטרמינל של VS Code"
                    : "אפשר להקליד גם בקונסול של Eclipse / בטרמינל של VS Code");
            field.putClientProperty("JTextField.placeholderText", "מקלידים כאן ולוחצים אנטר");
            field.putClientProperty("FlatLaf.style", "arc: 10; borderColor: #9FDCD2; focusedBorderColor: #0F766E;"
                    + " borderWidth: 1; focusWidth: 2; focusColor: #CDEFE8; margin: 4,10,4,10");
            send.setFont(Theme.uiBold);
            send.setFocusable(false);
            send.setToolTipText("שולחים את מה שהוקלד לתוכנית  (Enter)");
            send.putClientProperty("FlatLaf.style", "background: #0F766E; foreground: #FFFFFF; hoverBackground: #115E59;"
                    + " pressedBackground: #134E4A; borderWidth: 0; arc: 12; margin: 5,18,5,18");
            ActionListener go = new ActionListener() {
                public void actionPerformed(ActionEvent e) {
                    String t = field.getText();
                    field.setText("");
                    Keyboard.submit(t);
                }
            };
            field.addActionListener(go);
            send.addActionListener(go);
            end.setForeground(Theme.MUTED);
            end.addActionListener(new ActionListener() {
                public void actionPerformed(ActionEvent e) { Keyboard.endInput(); }
            });

            row = new JPanel(new BorderLayout(10, 0));
            row.setOpaque(false);
            prompt.setBorder(BorderFactory.createEmptyBorder(0, 2, 0, 2));
            row.add(prompt, BorderLayout.LINE_START);
            row.add(field, BorderLayout.CENTER);
            JPanel btns = row(6);
            btns.add(send);
            btns.add(end);
            row.add(btns, BorderLayout.LINE_END);
            add(row, BorderLayout.CENTER);
        }

        /** f = השורה שקוראת; what = "מספר שלם"...; call = "in.nextInt()"; ask = השאלה שהתוכנית הדפיסה (או "") */
        void open(Frame f, String what, String call, String ask) {
            title.setText("התוכנית מחכה שתקלידו " + (what == null ? "ערך" : what));
            String w = f == null ? "" : "שורה " + f.line;
            if (call != null) w += (w.isEmpty() ? "" : ":  ") + lrm(call);
            where.setText(w.isEmpty() ? "" : "—  " + w);
            prompt.setText(ask == null || ask.isEmpty() ? "" : ask);
            prompt.setVisible(ask != null && !ask.isEmpty());
            prompt.setToolTipText(ask == null || ask.isEmpty() ? null : "מה שהתוכנית הדפיסה לפני הקריאה");
            row.setVisible(true);
            jump.setVisible(false);
            revalidate();
            repaint();
        }

        /**
         * התוכנית מחכה לקלט בשורה שעוד לא הגענו אליה: פס צר — באיזו שורה, ואיך מגיעים ("הבא" שורה אחר שורה, או קפיצה).
         * שדה ההקלדה מופיע כשהשורה הזו מוצגת (open)
         */
        void pending(Frame f) {
            title.setText("התוכנית מחכה לקלט מהמקלדת" + (f == null ? "" : " בשורה " + f.line));
            where.setText("—  ממשיכים ב\"הבא\" עד השורה הזו, ושם מקלידים");
            row.setVisible(false);
            jump.setVisible(true);
            revalidate();
            repaint();
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = smooth(g0);
            int w = getWidth(), h = getHeight();
            g.setColor(InputPaint.BAR_BG);
            g.fillRoundRect(1, 1, w - 3, h - 3, 16, 16);
            g.setColor(InputPaint.BAR_LINE);
            g.setStroke(new BasicStroke(2f));
            g.drawRoundRect(1, 1, w - 3, h - 3, 16, 16);
            g.dispose();
        }
    }

    // ------------------------------------------------------------ רכיבים מצוירים

    /** כרטיס לבן עם פינות מעוגלות: כותרת, תת-כותרת, כלים, ותוכן */
    private final class Card extends JPanel {
        private static final long serialVersionUID = 1L;
        private final JButton maxBtn;
        final String id, title;
        private final JLabel titleLabel;

        Card(String id, String title, JLabel sub, JComponent tools, JComponent content) {
            super(new BorderLayout());
            this.id = id;
            this.title = title;
            setOpaque(false);
            setBorder(BorderFactory.createEmptyBorder(1, 1, 6, 1));
            JPanel head = new JPanel(new BorderLayout(10, 0));
            head.setOpaque(false);
            head.setBorder(BorderFactory.createCompoundBorder(
                    BorderFactory.createMatteBorder(0, 0, 1, 0, Theme.BORDER),
                    BorderFactory.createEmptyBorder(3, 12, 3, 8)));
            JPanel titles = new JPanel(new FlowLayout(FlowLayout.LEADING, 8, 0));
            titles.setOpaque(false);
            JLabel grip = new JLabel(new GripIcon());   // "ידית": רמז שאפשר לגרור את החלק מהכותרת למקום אחר
            titles.add(grip);
            // כותרות קטנות — שיתפסו פחות מקום ויישאר יותר לתוכן הכרטיס
            titleLabel = label(title, Theme.title.deriveFont(Theme.title.getSize2D() - 2f), Theme.TEXT);
            titles.add(titleLabel);
            if (sub != null) {
                sub.setFont(Theme.small.deriveFont(Theme.small.getSize2D() - 2f));
                sub.setForeground(Theme.MUTED);
                titles.add(sub);
            }
            head.add(titles, BorderLayout.CENTER);   // במרכז: כשהכרטיס צר הכותרת נחתכת, ולא עולה על הכפתורים
            // בקצה הכותרת: הגדלה לכל החלון / חזרה (כמו IntelliJ, VS Code); גם בלחיצה כפולה על הכותרת
            maxBtn = small("", MAX_TIP);
            maxBtn.setIcon(new CornerIcon(true));
            maxBtn.addActionListener(new ActionListener() { public void actionPerformed(ActionEvent e) { toggleMax(Card.this); } });
            JPanel end = new JPanel(new FlowLayout(FlowLayout.TRAILING, 2, 0));
            end.setOpaque(false);
            if (tools != null) end.add(tools);
            end.add(maxBtn);
            head.add(end, BorderLayout.LINE_END);
            java.awt.event.MouseAdapter twice = new java.awt.event.MouseAdapter() {
                @Override
                public void mouseClicked(java.awt.event.MouseEvent e) {
                    if (e.getClickCount() == 2 && SwingUtilities.isLeftMouseButton(e)) toggleMax(Card.this);
                }
            };
            head.addMouseListener(twice);
            for (Component k : titles.getComponents()) k.addMouseListener(twice);
            // גרירה מהכותרת: העברת החלק למקום אחר בחלון (אל צד של חלק אחר, או אל האמצע שלו — החלפת מקומות)
            java.awt.event.MouseAdapter drag = new java.awt.event.MouseAdapter() {
                private Point from;
                private boolean dragging;

                @Override
                public void mousePressed(java.awt.event.MouseEvent e) {
                    from = SwingUtilities.isLeftMouseButton(e) ? e.getPoint() : null;
                    dragging = false;
                }

                @Override
                public void mouseDragged(java.awt.event.MouseEvent e) {
                    if (from == null || maximized != null || cards.size() < 2) return;
                    if (!dragging && from.distance(e.getPoint()) < 8) return;
                    dragging = true;
                    dragOver(Card.this, e.getComponent(), e.getPoint());
                }

                @Override
                public void mouseReleased(java.awt.event.MouseEvent e) {
                    if (dragging) dragEnd(true);
                    dragging = false;
                    from = null;
                }
            };
            for (Component k : titles.getComponents()) { k.addMouseListener(drag); k.addMouseMotionListener(drag); }
            head.addMouseListener(drag);
            head.addMouseMotionListener(drag);
            titles.addMouseListener(drag);
            titles.addMouseMotionListener(drag);
            titles.addMouseListener(twice);
            head.setCursor(java.awt.Cursor.getPredefinedCursor(java.awt.Cursor.MOVE_CURSOR));
            end.setCursor(java.awt.Cursor.getDefaultCursor());
            head.setToolTipText("גרירה — העברת החלק למקום אחר בחלון · לחיצה כפולה — הגדלה לכל החלון / חזרה");
            add(head, BorderLayout.NORTH);
            JPanel body = new JPanel(new BorderLayout());
            body.setOpaque(false);
            body.setBorder(BorderFactory.createEmptyBorder(2, 4, 0, 4));
            body.add(content, BorderLayout.CENTER);
            add(body, BorderLayout.CENTER);
            // הגודל הקטן ביותר של חלק (קווי הגרירה לא מכווצים אותו מעבר לזה, כך שהוא לא נעלם). רוחב: הידית, הכותרת (בלי
            // תת-הכותרת) וכפתור ההגדלה — שהכותרת לא תישבר לשורה שנייה ותיעלם; גובה: הכותרת ועוד שורה-שתיים של תוכן
            java.awt.Insets hi = head.getInsets();
            int headW = 2 + hi.left + hi.right + 3 * 8 + grip.getPreferredSize().width + titleLabel.getPreferredSize().width + 10 + end.getPreferredSize().width;
            setMinimumSize(new Dimension(Math.max(DockSplit.MIN_W, headW), DockSplit.MIN_H));
        }

        void setMaximized(boolean m) {
            maxBtn.setIcon(new CornerIcon(!m));
            maxBtn.setToolTipText(m ? "חזרה לסידור הרגיל  (Esc)" : MAX_TIP);
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(Theme.CARD);
            g.fillRoundRect(0, 0, getWidth() - 1, getHeight() - 1, 14, 14);
            g.setColor(Theme.BORDER);
            g.drawRoundRect(0, 0, getWidth() - 1, getHeight() - 1, 14, 14);
            g.dispose();
        }
    }

    private static final String MAX_TIP = "הגדלה לכל החלון  (גם לחיצה כפולה על הכותרת; Esc — חזרה)";

    /** שש נקודות — "ידית הגרירה" בתחילת הכותרת של כל חלק */
    private static final class GripIcon implements Icon {
        public int getIconWidth() { return 8; }

        public int getIconHeight() { return 12; }

        public void paintIcon(Component c, Graphics g0, int x, int y) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(new Color(0xA3ADBD));
            for (int r = 0; r < 3; r++) for (int k = 0; k < 2; k++) g.fillOval(x + 1 + k * 4, y + 1 + r * 4, 2, 2);
            g.dispose();
        }
    }

    /** הגדלה (פינות כלפי חוץ) / חזרה (פינות כלפי פנים) */
    private static final class CornerIcon implements Icon {
        private final boolean expand;

        CornerIcon(boolean expand) { this.expand = expand; }

        public int getIconWidth() { return 12; }

        public int getIconHeight() { return 12; }

        public void paintIcon(Component c, Graphics g0, int x, int y) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(Theme.MUTED);
            g.setStroke(new BasicStroke(1.6f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
            int s = 11, k = 4;
            if (expand) {
                int[][] p = { { 0, k, 0, 0, k, 0 }, { s - k, 0, s, 0, s, k }, { s, s - k, s, s, s - k, s }, { k, s, 0, s, 0, s - k } };
                for (int[] q : p) g.drawPolyline(new int[] { x + q[0], x + q[2], x + q[4] }, new int[] { y + q[1], y + q[3], y + q[5] }, 3);
            } else {
                int a = 4, b = s - 4;
                int[][] p = { { a, 0, a, a, 0, a }, { b, 0, b, a, s, a }, { s, b, b, b, b, s }, { 0, b, a, b, a, s } };
                for (int[] q : p) g.drawPolyline(new int[] { x + q[0], x + q[2], x + q[4] }, new int[] { y + q[1], y + q[3], y + q[5] }, 3);
            }
            g.dispose();
        }
    }

    /** זכוכית מגדלת — לפני הגודל בסרגל העליון */
    private static final class MagIcon implements Icon {
        public int getIconWidth() { return 13; }

        public int getIconHeight() { return 13; }

        public void paintIcon(Component c, Graphics g0, int x, int y) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(Theme.MUTED);
            g.setStroke(new BasicStroke(1.6f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
            g.drawOval(x + 1, y + 1, 8, 8);
            g.drawLine(x + 8, y + 8, x + 12, y + 12);
            g.dispose();
        }
    }

    /** "פריסה רגילה": שלושה חלקים כמו בחלון (קוד משמאל, תצוגה מימין, פלט מתחת) */
    private static final class LayoutIcon implements Icon {
        public int getIconWidth() { return 14; }

        public int getIconHeight() { return 12; }

        public void paintIcon(Component c, Graphics g0, int x, int y) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(Theme.MUTED);
            g.setStroke(new BasicStroke(1.4f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
            g.drawRoundRect(x, y, 13, 11, 3, 3);
            g.drawLine(x + 5, y, x + 5, y + 11);
            g.drawLine(x + 5, y + 7, x + 13, y + 7);
            g.dispose();
        }
    }

    /**
     * ספינר מסתובב. small = סימן קטן ליד המונה ("התוכנית עוד רצה");
     * אחרת — שכבה שקופה על כל החלון עם ספינר גדול וטקסט (לפני הצעד הראשון). לא חוסם עכבר.
     */
    private final class Spin extends JComponent {
        private final boolean small;

        Spin(boolean small) {
            this.small = small;
            setOpaque(false);
            if (small) setPreferredSize(new Dimension(20, 20));
            if (small) javax.swing.ToolTipManager.sharedInstance().registerComponent(this);   // הטקסט — getToolTipText
            if (small) addMouseListener(new java.awt.event.MouseAdapter() {   // מחכה לקלט בשורה שעוד לא הגענו אליה — לחיצה קופצת לשם
                @Override
                public void mousePressed(java.awt.event.MouseEvent e) { goToWait(); }
            });
        }

        @Override
        public String getToolTipText(java.awt.event.MouseEvent e) {
            if (!small) return null;
            if (inputShown && !atWait()) return "התוכנית מחכה לקלט מהמקלדת בהמשך — ממשיכים ב\"הבא\" עד השורה שקוראת, או לוחצים כאן כדי לקפוץ אליה";
            return inputShown ? "התוכנית מחכה לקלט מהמקלדת" : "התוכנית עוד רצה — צעדים חדשים ממשיכים להתווסף";
        }

        @Override
        public boolean contains(int x, int y) {
            return small && super.contains(x, y);   // השכבה הגדולה לא תופסת עכבר
        }

        @Override
        protected void paintComponent(Graphics g0) {
            if (small && inputShown) {   // התוכנית לא "רצה" — היא מחכה לקלט: מקלדת במקום הספינר
                InputPaint.keyboard((Graphics2D) g0, (getWidth() - 18) / 2.0, (getHeight() - 12) / 2.0, 1.2f, InputPaint.INPUT);
                return;
            }
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            int d = small ? 16 : 46, x, y;
            if (small) {
                x = (getWidth() - d) / 2;
                y = (getHeight() - d) / 2;
            } else {
                g.setColor(new Color(255, 255, 255, 215));
                g.fillRect(0, 0, getWidth(), getHeight());
                x = (getWidth() - d) / 2;
                y = getHeight() / 2 - d - 6;
            }
            g.setStroke(new BasicStroke(small ? 2.4f : 5f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
            g.setColor(new Color(0xDCE3F0));
            g.drawOval(x, y, d, d);
            g.setColor(Theme.ACCENT);
            g.draw(new java.awt.geom.Arc2D.Double(x, y, d, d, -angle, 100, java.awt.geom.Arc2D.OPEN));
            if (!small) {
                g.setFont(Theme.big);
                g.setColor(Theme.TEXT);
                String t = "מריץ את התוכנית...";
                g.drawString(t, (getWidth() - g.getFontMetrics().stringWidth(t)) / 2, y + d + 34);
            }
            g.dispose();
        }
    }

    /** רקע מעוגל (עם מסגרת דקה) — לפס המידע ולמתג "שורה שורה / לדלג על פונקציות" */
    static final Color ERROR_LINE = new Color(0xFFD6D6), ERROR_INK = new Color(0xC62828), ERROR_BG = new Color(0xFDECEC), ERROR_EDGE = new Color(0xF19A9A);

    /** "שורה 7, בפעולה Sum()" — איפה התוכנית נעצרה (מהצעד של השגיאה); null — לא ידוע */
    static String errorWhere(Step s) {
        Frame f = s == null ? null : s.where != null ? s.where : s.calls.isEmpty() ? null : s.calls.get(0);
        if (f == null || f.line <= 0) return null;
        String m = f.method == null ? "" : f.method;
        boolean main = m.equalsIgnoreCase("main") || m.isEmpty() || m.startsWith("<");
        return "שורה " + f.line + (main ? "" : ", בפעולה \u202A" + m + "()\u202C");
    }

    /** המשפט של הפס: "התוכנית נעצרה בשגיאה בשורה 7, בפעולה Sum():  p.GetValue() — אבל p הוא null" */
    static String errorSentence(Step s) {
        String where = errorWhere(s), what = null;
        for (Model.View v : s.views) if (v instanceof Model.ProblemView) { what = ((Model.ProblemView) v).what; break; }
        if (what == null || what.isEmpty() || what.equals("התוכנית נעצרה בשגיאה"))
            what = s.text == null ? "" : s.text.replaceFirst("^\u200F?שגיאה:\\s*", "").replaceAll("\\s+\\(.*\\)\\s*$", "");
        return "התוכנית נעצרה בשגיאה" + (where == null ? "" : " ב" + where) + (what.isEmpty() ? "" : "\u200F:\u200F   " + what);
    }

    /** הפס האדום "התוכנית נעצרה בשגיאה בשורה N" — מוצג מהרגע שהשגיאה ידועה, בכל צעד; הכפתור מעביר לצעד השגיאה (ושם הוא נעלם) */
    private final class ErrorBar extends Pill {
        private final JLabel text = new JLabel();
        private final JButton go;
        private String sentence = "";

        ErrorBar() {
            super(ERROR_BG, ERROR_EDGE);
            setLayout(new BorderLayout(12, 0));
            setBorder(BorderFactory.createEmptyBorder(5, 12, 5, 8));
            text.setFont(barFont(Theme.uiBold));
            text.setForeground(ERROR_INK);
            text.setIcon(new WarnIcon());
            text.setIconTextGap(8);
            go = button("מעבר לשגיאה", null, true, "מציג את הצעד שבו התוכנית נעצרה — עם ההסבר");
            go.addActionListener(new ActionListener() {
                public void actionPerformed(ActionEvent e) { showError(); }
            });
            add(text, BorderLayout.CENTER);
            add(go, BorderLayout.LINE_END);
            applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        }

        void set(Step s) {
            sentence = errorSentence(s);
            text.setText(sentence);
            text.setToolTipText(sentence);
            if (!isVisible()) setVisible(true);
            refreshAlerts();
        }

        void atError(boolean here) {
            if (go.isVisible() == here) go.setVisible(!here);
        }

        String sentence() { return sentence; }
        boolean hasJump() { return go.isVisible(); }
    }

    /** עיגול אדום עם "!" */
    private static final class WarnIcon implements Icon {
        public int getIconWidth() { return 18; }
        public int getIconHeight() { return 18; }
        public void paintIcon(Component c, Graphics g0, int x, int y) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(ERROR_INK);
            g.fillOval(x, y, 18, 18);
            g.setColor(Color.WHITE);
            g.fillRoundRect(x + 8, y + 4, 3, 7, 2, 2);
            g.fillOval(x + 8, y + 12, 3, 3);
            g.dispose();
        }
    }

    static final Color WARN_BG = new Color(0xFFF3CD), WARN_INK = new Color(0xB7791F), WARN_EDGE = new Color(0xF0C36D);

    /** קובץ מקור שעוד לא נסרק: מחפשים בו if / for / while שנסגרים מיד ב-";" (EmptyBody), ומעדכנים את הפס הצהוב */
    private void scanEmptyBodies(Frame f) {
        if (f == null || f.file == null) return;
        String key = f.packagePath() + f.file;
        if (!warnScanned.add(key)) return;
        List<EmptyBody.Warn> found;
        try {
            found = EmptyBody.find(SourceFiles.lines(f));
        } catch (RuntimeException e) {
            return;   // בלי האזהרה
        }
        if (found.isEmpty()) return;
        java.util.Set<Integer> lines = new java.util.HashSet<Integer>();
        for (EmptyBody.Warn w : found) {
            lines.add(w.line);
            emptyWarns.add(new String[] { f.file, String.valueOf(w.line), w.text() });
        }
        warnLines.put(key, lines);
        warnBar.set(emptyWarns, warnScanned.size() > 1);
        gutter.repaint();
    }

    private void refreshAlerts() {
        boolean any = errorBar.isVisible() || warnBar.isVisible();
        if (alerts.isVisible() != any) alerts.setVisible(any);
        if (alerts.getParent() != null) alerts.getParent().revalidate();
    }

    /** הפס הצהוב "שימו לב — שורה N: יש ; מיד אחרי if (...)" — מההתחלה, עד שלוחצים "הבנתי" */
    private final class WarnBar extends Pill {
        private final JLabel text = new JLabel();
        private String sentence = "";
        private boolean dismissed;

        WarnBar() {
            super(WARN_BG, WARN_EDGE);
            setLayout(new BorderLayout(12, 0));
            setBorder(BorderFactory.createEmptyBorder(5, 12, 5, 8));
            text.setFont(barFont(Theme.uiBold));
            text.setForeground(new Color(0x7A4D00));
            text.setIcon(new WarnTriangle());
            text.setIconTextGap(8);
            JButton ok = button("הבנתי", null, false, "מסתיר את האזהרה (השורה נשארת מסומנת ליד מספר השורה)");
            ok.addActionListener(new ActionListener() {
                public void actionPerformed(ActionEvent e) {
                    dismissed = true;
                    setVisible(false);
                    refreshAlerts();
                }
            });
            add(text, BorderLayout.CENTER);
            add(ok, BorderLayout.LINE_END);
            applyComponentOrientation(ComponentOrientation.RIGHT_TO_LEFT);
        }

        void set(List<String[]> warns, boolean files) {
            if (warns.isEmpty()) return;
            String[] w = warns.get(0);
            StringBuilder b = new StringBuilder("שימו לב — ");
            if (files) b.append("\u202A").append(w[0]).append("\u202C, ");
            b.append("שורה ").append(w[1]).append("\u200F:\u200F  ").append(w[2]);
            if (warns.size() > 1) {
                b.append("   (ועוד: ");
                for (int i = 1; i < warns.size() && i < 5; i++) b.append(i > 1 ? ", " : "").append("שורה ").append(warns.get(i)[1]);
                b.append(warns.size() > 5 ? "..." : "").append(")");
            }
            sentence = b.toString();
            text.setText(sentence);
            text.setToolTipText(sentence);
            if (!dismissed && !isVisible()) setVisible(true);
            refreshAlerts();
        }

        String sentence() { return sentence; }
    }

    /** משולש צהוב עם "!" */
    private static final class WarnTriangle implements Icon {
        public int getIconWidth() { return 20; }
        public int getIconHeight() { return 18; }
        public void paintIcon(Component c, Graphics g0, int x, int y) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            Path2D.Double t = new Path2D.Double();
            t.moveTo(x + 10, y + 1);
            t.lineTo(x + 19, y + 17);
            t.lineTo(x + 1, y + 17);
            t.closePath();
            g.setColor(new Color(0xF0A500));
            g.fill(t);
            g.setColor(Color.WHITE);
            g.fillRoundRect(x + 9, y + 6, 2, 6, 2, 2);
            g.fillOval(x + 9, y + 13, 2, 2);
            g.dispose();
        }
    }

    /** קופצים לצעד השגיאה (הוא תמיד מוצג, בכל מצב תצוגה) */
    private void showError() {
        int at = vis.indexOf(errorAt);
        if (at < 0) return;
        if (player.isRunning()) togglePlay();
        showPos(at);
    }

    /** לבדיקות: המשפט של פס השגיאה (null — הפס לא מוצג), והאם יש בו עכשיו "מעבר לשגיאה" */
    String errorBarText() { return errorBar.isVisible() ? errorBar.sentence() : null; }
    boolean errorBarJump() { return errorBar.isVisible() && errorBar.hasJump(); }
    void errorBarClick() { showError(); }
    boolean errorLineShown() { return errorShown; }
    /** לבדיקות: המשפט של הפס הצהוב (null — לא מוצג), והשורות המסומנות בקובץ שמוצג */
    String warnBarText() { return warnBar.isVisible() ? warnBar.sentence() : null; }
    java.util.Set<Integer> warnMarks() { return warnLines.get(codeKey); }
    int shownLine() { return codeLine; }

    private static class Pill extends JPanel {
        private final Color bg, line;

        Pill(Color bg, Color line) {
            this.bg = bg;
            this.line = line;
            setOpaque(false);
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            int arc = Math.min(getHeight(), 16);
            g.setColor(bg);
            g.fillRoundRect(0, 0, getWidth() - 1, getHeight() - 1, arc, arc);
            if (line != null) {
                g.setColor(line);
                g.drawRoundRect(0, 0, getWidth() - 1, getHeight() - 1, arc, arc);
            }
            g.dispose();
        }
    }

    /** קו אנכי דק בין חלקי פס המידע — מוצג רק כשהחלק שאחריו מוצג */
    private static final class Divider extends JComponent {
        private final Component next;

        Divider(Component next) {
            this.next = next;
        }

        @Override
        public boolean isVisible() {
            return next.isVisible();
        }

        @Override
        public Dimension getPreferredSize() {
            return new Dimension(17, 21);
        }

        @Override
        protected void paintComponent(Graphics g) {
            g.setColor(Theme.BORDER);
            g.fillRect(10, 4, 1, getHeight() - 8);
        }
    }

    private static Graphics2D smooth(Graphics g0) {
        Graphics2D g = (Graphics2D) g0.create();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        return g;
    }

    /**
     * סרגל השליטה: [ניווט] [ציר הזמן] [פס המידע]. כשאין מקום לשלושה בשורה אחת (ציר הזמן היה נדחס מתחת ל-MIN_CENTER
     * והרכיבים היו עולים זה על זה) — פס המידע עובר לשורה שנייה, בקצה. מכבד כיוון (מימין לשמאל).
     */
    static final class BarLayout implements java.awt.LayoutManager {
        static final int MIN_CENTER = 90;
        private final int gap, rowGap;

        BarLayout(int gap, int rowGap) {
            this.gap = gap;
            this.rowGap = rowGap;
        }

        static boolean twoRows(java.awt.Container c) {
            if (c.getComponentCount() < 3) return false;
            java.awt.Insets in = c.getInsets();
            int w = c.getWidth() - in.left - in.right;
            Dimension s = c.getComponent(0).getPreferredSize(), e = c.getComponent(2).getPreferredSize();
            return w > 0 && s.width + e.width + 2 * ((BarLayout) c.getLayout()).gap + MIN_CENTER > w;
        }

        public void addLayoutComponent(String name, Component comp) {}

        public void removeLayoutComponent(Component comp) {}

        public Dimension minimumLayoutSize(java.awt.Container c) {
            return preferredLayoutSize(c);
        }

        public Dimension preferredLayoutSize(java.awt.Container c) {
            java.awt.Insets in = c.getInsets();
            Dimension s = c.getComponent(0).getPreferredSize(), m = c.getComponent(1).getPreferredSize(), e = c.getComponent(2).getPreferredSize();
            int h = twoRows(c) ? Math.max(s.height, m.height) + rowGap + e.height : Math.max(s.height, Math.max(m.height, e.height));
            return new Dimension(s.width + m.width + e.width + 2 * gap + in.left + in.right, h + in.top + in.bottom);
        }

        public void layoutContainer(java.awt.Container c) {
            java.awt.Insets in = c.getInsets();
            int W = c.getWidth() - in.left - in.right;
            boolean ltr = c.getComponentOrientation().isLeftToRight();
            Component sc = c.getComponent(0), mc = c.getComponent(1), ec = c.getComponent(2);
            Dimension s = sc.getPreferredSize(), m = mc.getPreferredSize(), e = ec.getPreferredSize();
            if (!twoRows(c)) {
                int h = Math.max(s.height, Math.max(m.height, e.height));
                place(sc, in, W, ltr, 0, s.width, (h - s.height) / 2, s.height);
                place(ec, in, W, ltr, W - e.width, e.width, (h - e.height) / 2, e.height);
                place(mc, in, W, ltr, s.width + gap, Math.max(0, W - s.width - e.width - 2 * gap), (h - m.height) / 2, m.height);
            } else {
                int h1 = Math.max(s.height, m.height);
                int sw = Math.min(s.width, W);
                place(sc, in, W, ltr, 0, sw, (h1 - s.height) / 2, s.height);
                place(mc, in, W, ltr, sw + gap, Math.max(0, W - sw - gap), (h1 - m.height) / 2, m.height);
                int ew = Math.min(e.width, W);
                place(ec, in, W, ltr, W - ew, ew, h1 + rowGap, e.height);
            }
        }

        /** lead = המרחק מתחילת השורה (מימין בעברית) */
        private static void place(Component comp, java.awt.Insets in, int W, boolean ltr, int lead, int w, int y, int h) {
            int x = ltr ? in.left + lead : in.left + W - lead - w;
            comp.setBounds(x, in.top + y, w, h);
        }
    }

    /** "צעד 27 מתוך 50": המספר הנוכחי מודגש בכחול. כל חלק מצויר לבד (מימין לשמאל) — כדי שהמספרים לא יקפצו */
    private static final class StepBadge extends JComponent {
        private int pos = -1, total;

        void set(int pos, int total) {
            this.pos = pos;
            this.total = total;
            revalidate();
            repaint();
        }

        private String[] parts() {
            return pos < 0 ? new String[] { "מחכה להרצה..." } : new String[] { "צעד", String.valueOf(pos), "מתוך", String.valueOf(total) };
        }

        private Font fontOf(int i) {
            return barFont(pos >= 0 && i == 1 ? Theme.uiBold.deriveFont(Theme.uiBold.getSize2D() + 2f) : Theme.small);
        }

        @Override
        public Dimension getPreferredSize() {
            String[] p = parts();
            int w = 16;
            for (int i = 0; i < p.length; i++) w += getFontMetrics(fontOf(i)).stringWidth(p[i]) + (i > 0 ? 6 : 0);
            // רוחב קבוע לפי המספר הגדול ביותר — כדי שהפס לא "יקפוץ" בכל צעד
            if (pos >= 0) w += Math.max(0, getFontMetrics(fontOf(1)).stringWidth(String.valueOf(total)) - getFontMetrics(fontOf(1)).stringWidth(p[1]));
            return new Dimension(w, 24);
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = smooth(g0);
            String[] p = parts();
            int x = getWidth() - 8, base = getHeight() / 2 + 5;
            for (int i = 0; i < p.length; i++) {
                Font f = fontOf(i);
                g.setFont(f);
                g.setColor(pos >= 0 && i == 1 ? Theme.ACCENT : pos >= 0 && i == 3 ? Theme.TEXT : Theme.MUTED);
                int w = g.getFontMetrics().stringWidth(p[i]);
                x -= w;
                g.drawString(p[i], x, base);
                x -= 6;
            }
            g.dispose();
        }
    }

    /** כפתור במתג מקטעים: הנבחר — לבן עם טקסט כחול ומסגרת; האחר — טקסט אפור (כהה במעבר עכבר) */
    private static final class SegButton extends JToggleButton {
        SegButton(String text) {
            super(text);
            setFocusable(false);
            setContentAreaFilled(false);
            setBorderPainted(false);
            setFocusPainted(false);
            setRolloverEnabled(true);
            setOpaque(false);
            setFont(barFont(Theme.small));
            setCursor(java.awt.Cursor.getPredefinedCursor(java.awt.Cursor.HAND_CURSOR));
        }

        @Override
        public Dimension getPreferredSize() {
            return new Dimension(getFontMetrics(barFont(Theme.smallBold)).stringWidth(getText()) + 22, 21);
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = smooth(g0);
            int w = getWidth(), h = getHeight();
            boolean sel = isSelected();
            if (sel) {
                g.setColor(new Color(0, 0, 0, 18));   // צל עדין
                g.fillRoundRect(1, 2, w - 2, h - 2, 12, 12);
                g.setColor(Color.WHITE);
                g.fillRoundRect(0, 0, w - 1, h - 2, 12, 12);
                g.setColor(new Color(0xD3DAE6));
                g.drawRoundRect(0, 0, w - 1, h - 2, 12, 12);
            } else if (getModel().isRollover()) {
                g.setColor(new Color(0xE2E6EE));
                g.fillRoundRect(0, 0, w - 1, h - 2, 12, 12);
            }
            Font f = barFont(sel ? Theme.smallBold : Theme.small);
            g.setFont(f);
            g.setColor(sel ? Theme.ACCENT : getModel().isRollover() ? Theme.TEXT : Theme.MUTED);
            java.awt.FontMetrics fm = g.getFontMetrics();
            g.drawString(getText(), (w - fm.stringWidth(getText())) / 2, (h - 2 + fm.getAscent() - fm.getDescent()) / 2);
            g.dispose();
        }
    }

    /** מתג הפעלה (כמו בטלפון) עם תווית: כבוי — אפור; פועל — כחול. בעברית המתג מימין לתווית */
    private static final class SwitchButton extends JToggleButton {
        private static final int TW = 27, TH = 14;

        SwitchButton(String text) {
            super(text);
            setFocusable(false);
            setContentAreaFilled(false);
            setBorderPainted(false);
            setFocusPainted(false);
            setRolloverEnabled(true);
            setOpaque(false);
            setFont(barFont(Theme.small));
            setCursor(java.awt.Cursor.getPredefinedCursor(java.awt.Cursor.HAND_CURSOR));
        }

        @Override
        public Dimension getPreferredSize() {
            return new Dimension(TW + 8 + getFontMetrics(barFont(Theme.small)).stringWidth(getText()) + 6, 22);
        }

        @Override
        protected void paintComponent(Graphics g0) {
            Graphics2D g = smooth(g0);
            int w = getWidth(), h = getHeight(), tx = w - TW - 2, ty = (h - TH) / 2;
            boolean on = isSelected();
            g.setColor(on ? Theme.ACCENT : getModel().isRollover() ? new Color(0xB8C0CC) : new Color(0xCBD2DC));
            g.fillRoundRect(tx, ty, TW, TH, TH, TH);
            int k = TH - 4, kx = on ? tx + 2 : tx + TW - k - 2;   // פועל: העיגול זז שמאלה (בכיוון הקריאה)
            g.setColor(new Color(0, 0, 0, 30));
            g.fillOval(kx, ty + 3, k, k);
            g.setColor(Color.WHITE);
            g.fillOval(kx, ty + 2, k, k);
            g.setFont(barFont(Theme.small));
            g.setColor(on ? Theme.TEXT : Theme.MUTED);
            java.awt.FontMetrics fm = g.getFontMetrics();
            g.drawString(getText(), tx - 10 - fm.stringWidth(getText()), (h + fm.getAscent() - fm.getDescent()) / 2);
            g.dispose();
        }
    }

    /** סמלים מצוירים לכפתורים (חדים בכל הגדלה של המסך). בעברית "הבא" פונה שמאלה */
    private static final class Glyph implements Icon {
        static final int PREV = 0, NEXT = 1, PLAY = 2, PAUSE = 3;
        private final int kind;

        Glyph(int kind) { this.kind = kind; }

        public int getIconWidth() { return 11; }
        public int getIconHeight() { return 11; }

        public void paintIcon(Component c, Graphics g0, int x, int y) {
            Graphics2D g = (Graphics2D) g0.create();
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.setColor(c.isEnabled() ? c.getForeground() : new Color(0xB0B6C0));
            g.translate(x, y);
            g.scale(BAR, BAR);   // הסמלים מצוירים ב-14 פיקסלים — בסרגל הקטן ב-20%
            switch (kind) {
                case PREV: case NEXT: {
                    g.setStroke(new BasicStroke(2.4f, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
                    if (kind == NEXT) g.drawPolyline(new int[] { 9, 4, 9 }, new int[] { 2, 7, 12 }, 3);
                    else g.drawPolyline(new int[] { 5, 10, 5 }, new int[] { 2, 7, 12 }, 3);
                    break;
                }
                case PLAY: {
                    Path2D.Double p = new Path2D.Double();
                    p.moveTo(12, 1.5);
                    p.lineTo(2, 7);
                    p.lineTo(12, 12.5);
                    p.closePath();
                    g.fill(p);
                    break;
                }
                default:
                    g.fillRoundRect(2, 1, 4, 12, 2, 2);
                    g.fillRoundRect(8, 1, 4, 12, 2, 2);
            }
            g.dispose();
        }
    }

    /** סמל החלון: ריבוע כחול מעוגל עם שלושה תאים של מבנה */
    static java.awt.Image appIcon() {
        BufferedImage img = new BufferedImage(64, 64, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setColor(Theme.ACCENT);
        g.fillRoundRect(0, 0, 64, 64, 18, 18);
        g.setColor(Color.WHITE);
        for (int i = 0; i < 3; i++) g.fillRoundRect(9 + i * 16, 24, 13, 16, 4, 4);
        g.dispose();
        return img;
    }
}
