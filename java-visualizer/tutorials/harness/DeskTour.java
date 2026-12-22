package il.lamerhav.dsviz;

import java.awt.Color;
import java.awt.Component;
import java.awt.GradientPaint;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.Point;
import java.awt.Rectangle;
import java.awt.Robot;
import java.awt.Window;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import javax.imageio.ImageIO;
import javax.swing.JComponent;
import javax.swing.JDialog;
import javax.swing.JFrame;
import javax.swing.JList;
import javax.swing.JPanel;
import javax.swing.JTable;
import javax.swing.SwingUtilities;

/**
 * סרטון ההדרכה למורה "שיעורי בית מהמאגר: שולחים, ורואים מה התלמידים הגישו" — צילומי מסך אמיתיים של החלונות (עמדת ניהול →
 * עבודות התלמידים → שיעורי בית חדשים → ההגשות), מול השרת המקומי והאמולטור. לכל צילום נרשם ב-steps.json המלבן של מה שלוחצים
 * עליו (המיקום האמיתי על המסך), ו-screens.js בונה ממנו את הסרטון.
 *   xvfb-run -s "-screen 0 1920x1080x24" java -cp <classes> il.lamerhav.dsviz.DeskTour http://127.0.0.1:8787 127.0.0.1:9099 <work> <shots>
 */
public class DeskTour {
    static File shots;
    static final List<String> steps = new ArrayList<String>();
    static Robot robot;

    static <T> T ui(java.util.concurrent.Callable<T> c) throws Exception {
        return TeacherDeskIt.ui(c);
    }

    /** המיקום של רכיב על המסך */
    static Rectangle rect(Component c) throws Exception {
        return ui(() -> {
            Point p = c.getLocationOnScreen();
            return new Rectangle(p.x, p.y, c.getWidth(), c.getHeight());
        });
    }

    /** תא ברשימה */
    static Rectangle cell(JList<?> l, int i) throws Exception {
        return ui(() -> {
            Rectangle b = l.getCellBounds(i, i);
            Point p = l.getLocationOnScreen();
            return new Rectangle(p.x + b.x, p.y + b.y, b.width, b.height);
        });
    }

    /** תא בטבלה */
    static Rectangle cell(JTable t, int row, int col) throws Exception {
        return ui(() -> {
            Rectangle b = t.getCellRect(row, col, true);
            Point p = t.getLocationOnScreen();
            return new Rectangle(p.x + b.x, p.y + b.y, b.width, b.height);
        });
    }

    /** צילום מסך מלא + הצעד: kind (click / type / look) והמלבן של מה שלוחצים עליו */
    static void shot(String name, String kind, Rectangle target) throws Exception {
        Thread.sleep(700);
        SwingUtilities.invokeAndWait(() -> { for (Window w : Window.getWindows()) if (w.isShowing()) w.repaint(); });
        Thread.sleep(500);
        java.awt.image.BufferedImage img = robot.createScreenCapture(new Rectangle(0, 0, 1920, 1080));
        ImageIO.write(img, "png", new File(shots, name + ".png"));
        StringBuilder s = new StringBuilder("{\"shot\":\"" + name + ".png\",\"kind\":\"" + kind + "\"");
        if (target != null) s.append(",\"target\":{\"x\":").append(target.x).append(",\"y\":").append(target.y).append(",\"w\":").append(target.width)
                .append(",\"h\":").append(target.height).append("}");
        steps.add(s.append("}").toString());
        System.out.println("shot " + name + " " + kind + " " + target);
    }

    static void save() throws Exception {
        try (FileOutputStream o = new FileOutputStream(new File(shots, "steps.json"))) {
            o.write(("{\"steps\":[\n" + String.join(",\n", steps) + "\n]}\n").getBytes(StandardCharsets.UTF_8));
        }
    }

    static String student(String email, String name, String code, String pc) throws Exception {
        String web = AccountIt.idToken(email);
        AccountIt.api("POST", "/v1/student/register", web, "{\"fullName\":\"" + name + "\",\"phone\":\"050-1234567\"}");
        AccountIt.api("POST", "/v1/student/join", web, "{\"code\":\"" + code + "\"}");
        AccountIt.use(TeacherDeskIt.work, pc, "kid");
        AccountIt.browserEmail = email;
        Account.signIn("student", null, null, 30000);
        Account.refresh();
        java.util.Map<String, String> h = Account.headersOf(false);
        return h.get("X-DSViz-Access") + "\n" + h.get("X-DSViz-Machine");
    }

    static final String COUNT_OK = "import unit4.collectionsLib.*;\n\npublic class TreeTargil1 {\n"
            + "    public static int countNodes(BinNode<Integer> t) {\n        if (t == null) {\n            return 0;\n        }\n"
            + "        return 1 + countNodes(t.getLeft()) + countNodes(t.getRight());\n    }\n\n"
            + "    public static void main(String[] args) {\n        BinNode<Integer> t = new BinNode<Integer>(new BinNode<Integer>(3), 8, new BinNode<Integer>(10));\n"
            + "        System.out.println(countNodes(t));\n    }\n}\n";
    static final String COUNT_BAD = COUNT_OK.replace("return 1 + countNodes(t.getLeft()) + countNodes(t.getRight());", "return countNodes(t.getLeft()) + countNodes(t.getRight());");

    public static void main(String[] a) throws Exception {
        try {
            run(a);
        } catch (Throwable e) {
            e.printStackTrace();
            System.exit(1);
        }
    }

    static void run(String[] a) throws Exception {
        AccountIt.server = a[0];
        AccountIt.auth = a[1];
        TeacherDeskIt.work = new File(a[2]);
        shots = new File(a[3]);
        shots.mkdirs();
        for (File f : shots.listFiles()) f.delete();
        System.setProperty("dsviz.worker", a[0]);
        System.setProperty("dsviz.passKey", Json.str(Json.obj(Json.parse(AccountIt.get(a[0] + "/v1/access/key"))).get("spki")));
        System.setProperty("dsviz.noOpen", "true");
        String admin = AccountIt.idToken("motiml77@gmail.com");
        TeacherPanelIt.admin = admin;
        Account.browser = AccountIt::fakeBrowser;
        robot = new Robot();

        // רקע למסך (בלי מנהל חלונות המסך שחור)
        JFrame back = ui(() -> {
            JFrame f = new JFrame();
            f.setUndecorated(true);
            f.setContentPane(new JPanel() {
                private static final long serialVersionUID = 1L;
                @Override
                protected void paintComponent(Graphics g0) {
                    Graphics2D g = (Graphics2D) g0;
                    g.setPaint(new GradientPaint(0, 0, new Color(0xE9EEF8), 0, getHeight(), new Color(0xD5DEEE)));
                    g.fillRect(0, 0, getWidth(), getHeight());
                }
            });
            f.setBounds(0, 0, 1920, 1080);
            f.setVisible(true);
            return f;
        });

        String t = "ronit.avraham@example.com";
        AccountIt.api("POST", "/v1/admin/teacher", admin, "{\"create\":true,\"email\":\"" + t + "\",\"name\":\"רונית אברהם\",\"seats\":30}");
        String code = TeacherPanelIt.serverCode(t);
        String[] noa = student("noa.cohen@example.com", "נועה כהן", code, "pcNoa").split("\n");
        String[] itay = student("itay.levi@example.com", "איתי לוי", code, "pcItay").split("\n");
        student("maya.peretz@example.com", "מאיה פרץ", code, "pcMaya");

        // ---- המורה: נכנס ופותח את "עמדת ניהול"
        AccountIt.use(TeacherDeskIt.work, "pcT", "teacher");
        AccountIt.browserEmail = t;
        final java.util.concurrent.atomic.AtomicInteger opened = new java.util.concurrent.atomic.AtomicInteger();
        SwingUtilities.invokeLater(() -> AccessGate.require(null, opened::incrementAndGet));
        Window gate = null;
        for (long end = System.currentTimeMillis() + 15000; gate == null && System.currentTimeMillis() < end; Thread.sleep(100))
            for (Window x : Window.getWindows()) if (x.isShowing() && x != back) gate = x;
        Thread.sleep(500);
        GateUi.click(gate, "כניסה עם Google");
        GateUi.waitUntil(() -> opened.get() > 0, 20000);
        gate.dispose();
        final JDialog p = TeacherPanelIt.openPanel();
        ui(() -> { p.setLocation((1920 - p.getWidth()) / 2, (1080 - p.getHeight()) / 2 - 20); p.toFront(); return null; });
        shot("tut-01-panel", "click", rect(TeacherPanelIt.byId(p, "open-hw")));

        // ---- "שיעורי בית" → "עבודות התלמידים"
        TeacherPanelIt.clickId(p, "open-hw");
        GateUi.waitUntil(() -> TeacherDesk.current != null && TeacherDesk.current.data != null && TeacherDesk.current.isShowing(), 15000);
        final TeacherDesk d = TeacherDesk.current;
        ui(() -> { p.setLocation(40, 1200); d.setBounds(260, 140, 1400, 820); d.validate(); d.toFront(); return null; });
        GateUi.waitUntil(() -> d.hwNew.isShowing(), 10000);
        shot("tut-02-desk-empty", "click", rect(d.hwNew));

        // ---- "+ שיעורי בית חדשים"
        TeacherPanelIt.clickId(d, "desk-hw-new");
        GateUi.waitUntil(() -> d.composer != null && d.composer.isShowing(), 15000);
        final TeacherDesk.Composer c = d.composer;
        ui(() -> { c.setBounds(200, 110, 1520, 880); c.validate(); return null; });
        GateUi.waitUntil(() -> TeacherDesk.bankFull != null, 15000);
        Rectangle who = rect(c.toStudents).union(rect(c.toStations));
        shot("tut-03-composer-who", "look", who);
        int tree = -1;
        for (int i = 0; i < c.topics.size(); i++) if ("tree".equals(Json.str(c.topics.get(i).get("id")))) tree = i;
        final int treeAt = tree;
        shot("tut-04-topic", "click", cell(c.topicList, treeAt));
        ui(() -> { c.topicList.setSelectedIndex(treeAt); return null; });
        GateUi.waitUntil(() -> c.questions.size() > 0, 5000);
        int q1 = -1, q2 = -1;
        for (int i = 0; i < c.questions.size(); i++) {
            String id = Json.str(c.questions.get(i).get("id"));
            if ("tree-count-sum".equals(id)) q1 = i;
            if ("tree-level-sum-height".equals(id)) q2 = i;
        }
        final int a1 = q1, a2 = q2;
        final String id1 = Json.str(c.questions.get(a1).get("id")), id2 = Json.str(c.questions.get(a2).get("id"));
        final String title1 = Json.str(c.questions.get(a1).get("title"));
        Rectangle row1 = cell(c.questionList, a1);
        shot("tut-05-question-name", "click", new Rectangle(row1.x + 90, row1.y, row1.width - 140, row1.height));
        ui(() -> { c.questionList.setSelectedIndex(a1); return null; });
        GateUi.waitUntil(() -> c.preview.getText().contains("\n\nא. "), 10000);
        Rectangle box1 = cell(c.questionList, a1);
        shot("tut-06-preview-check", "click", new Rectangle(box1.x + box1.width - 36, box1.y + 6, 26, box1.height - 12));
        ui(() -> { c.toggle(id1); return null; });
        Rectangle box2 = cell(c.questionList, a2);
        shot("tut-07-second", "click", new Rectangle(box2.x + box2.width - 36, box2.y + 6, 26, box2.height - 12));
        ui(() -> { c.toggle(id2); c.questionList.setSelectedIndex(a2); return null; });
        Thread.sleep(500);
        ui(() -> { c.due.setText("25.12"); c.title.setText("עצים — שיעורי בית"); return null; });
        shot("tut-08-due", "type", rect(c.due).union(rect(c.title)));
        shot("tut-09-send", "click", rect(c.send));

        // ---- שליחה
        TeacherPanelIt.clickId(c, "hw-send");
        GateUi.waitUntil(() -> d.composer == null && d.hws.size() == 1 && d.hwTable.getRowCount() == 3, 15000);
        shot("tut-10-sent", "look", rect(d.hwTable));

        // ---- התלמידים מגישים (מהמחשבים שלהם — "הגשה למורה")
        TeacherDeskIt.submit(noa[0], noa[1], null, id1, title1, COUNT_OK, true);
        TeacherDeskIt.submit(noa[0], noa[1], null, id2, "סכום הצמתים ברמה, וגובה העץ", COUNT_OK, true);
        TeacherDeskIt.submit(itay[0], itay[1], null, id1, title1, COUNT_BAD, false);
        AccountIt.use(TeacherDeskIt.work, "pcT", "teacher");
        JComponent refresh = (JComponent) TeacherPanelIt.byId(d, "desk-refresh");
        shot("tut-11-refresh", "click", rect(refresh));
        TeacherPanelIt.clickId(d, "desk-refresh");
        GateUi.waitUntil(() -> d.hwTable.getRowCount() == 3 && countMarks(d.hwTable) >= 3, 15000);
        int noaRow = rowOf(d.hwTable, "נועה כהן"), itayRow = rowOf(d.hwTable, "איתי לוי");
        shot("tut-12-table", "look", rect(d.hwTable));
        final int r = itayRow;
        shot("tut-13-open-cell", "click", cell(d.hwTable, r, 2));
        ui(() -> { d.hwTable.changeSelection(r, 2, false, false); d.hwTable.getActionMap().get("open").actionPerformed(null); return null; });
        GateUi.waitUntil(() -> d.openSub != null && d.gradeField.isShowing(), 15000);
        shot("tut-14-submission", "look", rect(d.files));
        ui(() -> { d.gradeField.setText("70"); return null; });
        shot("tut-15-grade", "type", rect(d.gradeField));
        JComponent save = (JComponent) TeacherPanelIt.byId(d, "desk-grade-save");
        shot("tut-16-save", "click", rect(save));
        TeacherPanelIt.clickId(d, "desk-grade-save");
        GateUi.waitUntil(() -> GateUi.visibleText(d).contains("הציון נשמר"), 15000);
        shot("tut-17-saved", "look", null);
        System.out.println("rows: noa=" + noaRow + " itay=" + itayRow);
        save();
        System.out.println("DONE " + steps.size() + " shots");
        back.dispose();
        System.exit(0);
    }

    static int countMarks(JTable t) {
        int n = 0;
        for (int i = 0; i < t.getRowCount(); i++) for (int j = 2; j < t.getColumnCount(); j++) {
            String v = String.valueOf(t.getValueAt(i, j));
            if (v.startsWith("✓") || v.startsWith("≠") || v.startsWith("×")) n++;
        }
        return n;
    }

    static int rowOf(JTable t, String name) {
        for (int i = 0; i < t.getRowCount(); i++) if (name.equals(String.valueOf(t.getValueAt(i, 0)))) return i;
        return -1;
    }
}
