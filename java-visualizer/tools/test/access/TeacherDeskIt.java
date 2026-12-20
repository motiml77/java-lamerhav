package il.lamerhav.dsviz;

import java.awt.Window;
import java.io.File;
import java.util.List;
import java.util.Map;

import javax.swing.JDialog;
import javax.swing.JLabel;
import javax.swing.JTextArea;
import javax.swing.SwingUtilities;

/**
 * "עבודות התלמידים" — עמדת הניהול של המורה בתוך התוכנה, בלי דפדפן (TeacherDesk; נפתח מהחלון "עמדת ניהול"), מול השרת המקומי והאמולטור:
 * המורה שולח שיעורי בית מהחלון — פעם לתלמידים ופעם למחשבי המעבדה — התלמיד והמחשב במעבדה רואים אותם (הלקוח האמיתי: BankSubmit /
 * BankHomework) ומגישים ("הגשה למורה"), והמורה רואה בחלון מי הגיש, את הקוד ואת בדיקת ההרצה, ונותן ציון — שהתלמיד מקבל.
 *   java -cp <classes>:<vs-bank>:<lib> il.lamerhav.dsviz.TeacherDeskIt http://127.0.0.1:8787 127.0.0.1:9099 <work> <shots>
 */
public class TeacherDeskIt {
    static int pass, fail;
    static String admin;
    static File work;

    static void check(String name, boolean ok) {
        if (ok) { pass++; System.out.println("  ok   " + name); } else { fail++; System.out.println("  FAIL " + name); }
    }

    static <T> T ui(java.util.concurrent.Callable<T> c) throws Exception {
        final Object[] out = new Object[1];
        final Exception[] err = new Exception[1];
        SwingUtilities.invokeAndWait(() -> { try { out[0] = c.call(); } catch (Exception e) { err[0] = e; } });
        if (err[0] != null) throw err[0];
        @SuppressWarnings("unchecked")
        T t = (T) out[0];
        return t;
    }

    /** הגשה מהתוסף (כמו Submit): כרטיס + מזהה המחשב */
    static int submit(String token, String machine, String who, String bankId, String title, String code, boolean ok) throws Exception {
        java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(AccountIt.server + "/v1/submit").openConnection();
        c.setRequestMethod("POST");
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        c.setRequestProperty("X-DSViz-Access", token);
        c.setRequestProperty("X-DSViz-Machine", machine);
        Map<String, Object> b = new java.util.LinkedHashMap<String, Object>();
        if (who != null) b.put("who", who);
        Map<String, Object> ex = new java.util.LinkedHashMap<String, Object>();
        ex.put("source", "bank");
        ex.put("bankId", bankId);
        ex.put("title", title);
        b.put("exercise", ex);
        Map<String, Object> f = new java.util.LinkedHashMap<String, Object>();
        f.put("path", "Targil.java");
        f.put("text", code);
        b.put("files", java.util.Arrays.asList((Object) f));
        b.put("main", "Targil.java");
        Map<String, Object> ch = new java.util.LinkedHashMap<String, Object>();
        ch.put("ran", Boolean.TRUE);
        ch.put("compiles", Boolean.TRUE);
        ch.put("output", ok ? "7\n" : "9\n");
        ch.put("expected", "7\n");
        ch.put("outputMatch", ok);
        b.put("check", ch);
        c.getOutputStream().write(Json.write(b).getBytes("UTF-8"));
        return c.getResponseCode();
    }

    static List<Object> homeworkOf(Account.Result r) {
        return r.ok() ? Json.arr(r.body.get("homework")) : new java.util.ArrayList<Object>();
    }

    public static void main(String[] a) throws Exception {
        AccountIt.server = a[0];
        AccountIt.auth = a[1];
        work = new File(a[2]);
        GateUi.shots = new File(a[3]);
        GateUi.shots.mkdirs();
        System.setProperty("dsviz.worker", a[0]);
        System.setProperty("dsviz.passKey", Json.str(Json.obj(Json.parse(AccountIt.get(a[0] + "/v1/access/key"))).get("spki")));
        System.setProperty("dsviz.noOpen", "true");
        admin = AccountIt.idToken("motiml77@gmail.com");
        TeacherPanelIt.admin = admin;
        Account.browser = AccountIt::fakeBrowser;

        String t = "desk.t." + System.nanoTime() + "@test.dev", kid = "desk.kid." + System.nanoTime() + "@test.dev";
        AccountIt.api("POST", "/v1/admin/teacher", admin, "{\"create\":true,\"email\":\"" + t + "\",\"name\":\"רונית אברהם\",\"seats\":3}");
        String code = TeacherPanelIt.serverCode(t);

        // ---- התלמיד: נרשם, מצטרף בקוד המורה, ומתחבר במחשב שלו
        String kidWeb = AccountIt.idToken(kid);
        AccountIt.register(kidWeb);
        AccountIt.api("POST", "/v1/student/join", kidWeb, "{\"code\":\"" + code + "\"}");
        AccountIt.use(work, "pcKid", "kid");
        System.setProperty("dsviz.bankProgress", new File(work, "pcKid/kid/progress.json").getPath());
        AccountIt.browserEmail = kid;
        Account.Result in = Account.signIn("student", null, null, 30000);
        Account.refresh();
        Map<String, String> kidHeaders = Account.headersOf(false);
        check("התלמיד מחובר במחשב שלו ומשויך למורה (" + in.status + " · " + Submit.mode() + ")", "student".equals(Submit.mode()) && !kidHeaders.isEmpty());

        // ---- מחשב מעבדה: מתחבר בקוד המורה (הלקוח האמיתי)
        AccountIt.use(work, "pcLab", "pupil");
        System.setProperty("dsviz.bankProgress", new File(work, "pcLab/pupil/progress.json").getPath());
        Account.Result cl = Account.claimStation(code, "מעבדה 1 · עמדה 3");
        Map<String, String> labHeaders = Account.headersOf(true);
        check("מחשב המעבדה מחובר כעמדה של המורה (" + cl.status + " · " + Submit.mode() + ")", "station".equals(Submit.mode()) && !labHeaders.isEmpty());
        check("השרת מכיר שיעורי בית למחשבי המעבדה ועמדת ניהול בתוכנה (features)", Account.serverHas(true, "stationHomework"));
        check("מחשב מעבדה: עוד אין שיעורי בית", homeworkOf(Account.stationHomework()).isEmpty() && BankHomework.current() == null);

        // ---- המורה נכנס במחשב שלו, ופותח את "עמדת ניהול"
        AccountIt.use(work, "pcT", "teacher");
        AccountIt.browserEmail = t;
        final java.util.concurrent.atomic.AtomicInteger opened = new java.util.concurrent.atomic.AtomicInteger();
        SwingUtilities.invokeLater(() -> AccessGate.require(null, opened::incrementAndGet));
        Window gate = GateUi.waitWindow();
        GateUi.click(gate, "כניסה עם Google");
        GateUi.waitUntil(() -> opened.get() > 0, 20000);
        gate.dispose();
        check("המורה מחובר, והשרת יודע לענות לעמדת הניהול שבתוכנה", AccessGate.isTeacher() && Account.deskAvailable());
        JDialog p = TeacherPanelIt.openPanel();
        check("בחלון \"עמדת ניהול\": הכפתורים \"שיעורי בית\" ו\"הגשות התלמידים\"", TeacherPanelIt.byId(p, "open-hw") != null && TeacherPanelIt.byId(p, "open-hw").isShowing()
                && TeacherPanelIt.byId(p, "open-subs") != null && TeacherPanelIt.byId(p, "open-subs").isShowing());
        check("...ועדיין אפשר לפתוח את עמדת הניהול בדפדפן", GateUi.find(p, "פתח עמדת ניהול בדפדפן") != null);
        GateUi.shot(p, "desk-0-panel-buttons");

        // ---- שיעורי בית: עוד אין → "+ שיעורי בית חדשים" → לתלמידים, שתי שאלות
        TeacherPanelIt.clickId(p, "open-hw");
        GateUi.waitUntil(() -> TeacherDesk.current != null && TeacherDesk.current.data != null, 15000);
        final TeacherDesk d = TeacherDesk.current;
        check("\"שיעורי בית\" פותח את החלון \"עבודות התלמידים\" על הלשונית של שיעורי הבית", d != null && d.isShowing() && d.hwNew.isShowing());
        check("עוד אין שיעורי בית: הסבר מה עושים", GateUi.visibleText(d).contains("עוד לא שלחת שיעורי בית"));
        GateUi.shot(d, "desk-1-homework-empty");
        TeacherPanelIt.clickId(d, "desk-hw-new");
        GateUi.waitUntil(() -> d.composer != null && d.composer.isShowing(), 15000);
        final TeacherDesk.Composer c1 = d.composer;
        check("\"שיעורי בית חדשים\": בוחרים למי — תלמידים (1) או מחשבי המעבדה (1)", c1 != null && c1.toStudents.isSelected()
                && c1.toStudents.getText().contains("תלמידים (1)") && c1.toStations.getText().contains("מחשבי המעבדה (1)"));
        check("...נושאים מהמאגר, ושאלות של הנושא הראשון", c1.topics.size() >= 5 && c1.questions.size() >= 2 && !c1.send.isEnabled());
        final String q1 = Json.str(c1.questions.get(0).get("id")), q2 = Json.str(c1.questions.get(1).get("id"));
        final String q1Title = Json.str(c1.questions.get(0).get("title"));
        ui(() -> { c1.questionList.setSelectedIndex(0); c1.toggle(q1); c1.toggle(q2); c1.due.setText("8.1"); c1.title.setText("חזרה למבחן"); return null; });
        GateUi.waitUntil(() -> c1.preview.getText().contains(q1Title), 10000);
        check("השאלה שנבחרה מוצגת כמו שהתלמיד רואה אותה (הנוסח מהמאגר)", c1.preview.getText().contains(q1Title) && c1.preview.getText().length() > q1Title.length() + 20);
        GateUi.waitUntil(() -> TeacherDesk.bankFull != null, 15000);
        ui(() -> { c1.questionList.clearSelection(); c1.questionList.setSelectedIndex(0); return null; });
        GateUi.waitUntil(() -> c1.preview.getText().contains("\n\nא. "), 10000);
        check("העותק המלא של המאגר נטען פעם אחת — השאלה מוצגת מיד, עם הסעיפים (כרטיס לכל סעיף, והציורים)",
                TeacherDesk.bankFull != null && c1.preview.getText().contains("\n\nא. ") && c1.preview.getComponentCount() >= 3);
        ui(() -> { c1.search.setText("עץ"); return null; });
        boolean allTrees = c1.questions.size() > 0;
        for (int i = 0; i < c1.questions.size(); i++) allTrees &= Json.str(c1.questions.get(i).get("title")).contains("עץ");
        check("חיפוש בכל המאגר: רק שאלות שבשם שלהן \"עץ\" (" + c1.questions.size() + ")", allTrees && c1.topicList.getSelectedIndex() < 0);
        ui(() -> { c1.search.setText(""); c1.topicList.setSelectedIndex(0); c1.levelFilter.setSelectedIndex(1); return null; });
        boolean allEasy = c1.questions.size() > 0;
        for (int i = 0; i < c1.questions.size(); i++) allEasy &= "easy".equals(Json.str(c1.questions.get(i).get("level")));
        check("סינון לפי רמה: רק השאלות הקלות של הנושא", allEasy);
        ui(() -> { c1.levelFilter.setSelectedIndex(0); return null; });
        check("נבחרו שתי שאלות — הכפתור \"שליחה לתלמידים (2 שאלות)\"", c1.send.isEnabled() && c1.send.getText().contains("שליחה לתלמידים (2 שאלות)"));
        GateUi.shot(c1, "desk-2-compose-students");
        TeacherPanelIt.clickId(c1, "hw-send");
        GateUi.waitUntil(() -> d.composer == null && d.hws.size() == 1, 15000);
        check("נשלחו: מופיעים ברשימה \"שיעורי הבית ששלחת\" (" + TeacherPanelIt.label(d, "desk-status") + ")", d.hws.size() == 1
                && TeacherPanelIt.label(d, "desk-status").contains("נשלחו לתלמידים (2 שאלות)") && "חזרה למבחן".equals(TeacherDesk.hwTitle(d.hws.get(0))));
        check("הטבלה: שורה לתלמיד, עמודה לכל שאלה, עוד לא הגיש (0/2)", d.hwTable.getRowCount() == 1 && d.hwTable.getColumnCount() == 4
                && "0/2".equals(d.hwTable.getValueAt(0, 1)) && "–".equals(d.hwTable.getValueAt(0, 2)));

        // ---- עוד שיעורי בית — למחשבי המעבדה
        TeacherPanelIt.clickId(d, "desk-hw-new");
        GateUi.waitUntil(() -> d.composer != null && d.composer.isShowing(), 15000);
        final TeacherDesk.Composer c2 = d.composer;
        TeacherPanelIt.clickId(c2, "hw-to-stations");
        ui(() -> { c2.toggle(q2); return null; });
        check("למחשבי המעבדה: בלי בחירת כיתה, והכפתור \"שליחה למחשבי המעבדה (שאלה אחת)\"", c2.toStations.isSelected() && !c2.cls.isShowing()
                && c2.send.getText().contains("שליחה למחשבי המעבדה (שאלה אחת)") && GateUi.visibleText(c2).contains("ההגשות נשמרות עד סוף היום"));
        GateUi.shot(c2, "desk-3-compose-lab-computers");
        TeacherPanelIt.clickId(c2, "hw-send");
        GateUi.waitUntil(() -> d.composer == null && d.hws.size() == 2, 15000);
        check("שני שיעורי בית ברשימה: אחד לתלמידים ואחד למחשבי המעבדה", d.hws.size() == 2 && TeacherDesk.forStations(d.hws.get(0)) && !TeacherDesk.forStations(d.hws.get(1)));

        // ---- התלמיד (הלקוח האמיתי): רואה רק את מה שנשלח לתלמידים
        AccountIt.use(work, "pcKid", "kid");
        System.setProperty("dsviz.bankProgress", new File(work, "pcKid/kid/progress.json").getPath());
        BankSubmit.syncGrades();
        BankHomework kh = BankHomework.current();
        check("התלמיד רואה במאגר את שיעורי הבית של המורה: \"חזרה למבחן\", 2 שאלות להגשה — ולא את אלה של מחשבי המעבדה",
                kh != null && kh.sheets.size() == 1 && "חזרה למבחן".equals(kh.sheets.get(0).title) && kh.sheets.get(0).items.size() == 2 && kh.pending().size() == 2
                        && !kh.sheets.get(0).due.isEmpty());
        check("התלמיד מגיש את השאלה הראשונה (\"הגשה למורה\")", submit(kidHeaders.get("X-DSViz-Access"), kidHeaders.get("X-DSViz-Machine"), null, q1, q1Title,
                "public class Targil {\n    public static void main(String[] args) {\n        System.out.println(3 + 4);\n    }\n}\n", true) == 200);
        BankSubmit.resetGradesClock();
        BankSubmit.syncGrades();
        kh = BankHomework.current();
        check("אצל התלמיד: השאלה מסומנת \"הוגשה\", נשארה אחת להגשה", kh != null && kh.pending().size() == 1 && kh.sheets.get(0).items.get(0).done);

        // ---- מחשב המעבדה (הלקוח האמיתי): רואה את מה שנשלח למחשבי המעבדה, ומגיש עם שם
        AccountIt.use(work, "pcLab", "pupil");
        System.setProperty("dsviz.bankProgress", new File(work, "pcLab/pupil/progress.json").getPath());
        BankSubmit.resetGradesClock();
        BankSubmit.syncGrades();
        BankHomework lh = BankHomework.current();
        check("מחשב המעבדה רואה במאגר את שיעורי הבית שנשלחו למחשבי המעבדה (שאלה אחת) — ולא את אלה של התלמידים",
                lh != null && lh.sheets.size() == 1 && lh.sheets.get(0).items.size() == 1 && q2.equals(lh.sheets.get(0).items.get(0).bankId) && lh.pending().size() == 1);
        check("מהמחשב במעבדה מגישים עם \"שם המגיש\"", submit(labHeaders.get("X-DSViz-Access"), labHeaders.get("X-DSViz-Machine"), "נועם לוי", q2, "שאלה",
                "public class Targil {\n    public static void main(String[] args) {\n        System.out.println(9);\n    }\n}\n", false) == 200);
        BankSubmit.resetGradesClock();
        BankSubmit.syncGrades();
        lh = BankHomework.current();
        check("במחשב המעבדה: השאלה מסומנת \"הוגשה\"", lh != null && lh.pending().isEmpty());

        // ---- המורה: רענון → רואה מי הגיש, פותח את הקוד, נותן ציון
        AccountIt.use(work, "pcT", "teacher");
        TeacherPanelIt.clickId(d, "desk-refresh");
        GateUi.waitUntil(() -> d.hws.size() == 2 && d.hwTable.getRowCount() == 1 && "נועם לוי".equals(d.hwTable.getValueAt(0, 0)), 15000);
        check("שיעורי הבית של מחשבי המעבדה: \"נועם לוי\", המחשב שלו, 1/1, והסימן ≠ (הפלט שונה)", d.hwTable.getRowCount() == 1 && "נועם לוי".equals(d.hwTable.getValueAt(0, 0))
                && "מעבדה 1 · עמדה 3".equals(d.hwTable.getValueAt(0, 1)) && "1/1".equals(d.hwTable.getValueAt(0, 2)) && "≠".equals(d.hwTable.getValueAt(0, 3)));
        GateUi.shot(d, "desk-4-homework-lab-computers");
        ui(() -> { d.hwList.setSelectedIndex(1); return null; });
        check("שיעורי הבית של התלמידים: הגיש 1/2 — ✓ בשאלה הראשונה, – בשנייה; ברשימה \"הגישו הכול: 0 מתוך 1 · בחלקן: 1\"", d.hwTable.getRowCount() == 1 && "1/2".equals(d.hwTable.getValueAt(0, 1)) && GateUi.visibleText(d).contains("הגישו הכול: 0 מתוך 1 · בחלקן: 1")
                && "✓".equals(d.hwTable.getValueAt(0, 2)) && "–".equals(d.hwTable.getValueAt(0, 3)));
        GateUi.shot(d, "desk-5-homework-students");
        // Enter על התא (כמו לחיצה כפולה): ההגשה נפתחת ב"הגשות", עם הקוד
        ui(() -> { d.hwTable.changeSelection(0, 2, false, false); d.hwTable.getActionMap().get("open").actionPerformed(null); return null; });
        GateUi.waitUntil(() -> d.openSub != null && d.files.getTabCount() == 1, 15000);
        JTextArea codeArea = (JTextArea) ((javax.swing.JScrollPane) d.files.getComponentAt(0)).getViewport().getView();
        check("לחיצה על הסימן פותחת את ההגשה של התלמיד: הלשונית \"הגשות\", הקובץ Targil.java והקוד", d.subsList.isShowing() && "Targil.java".equals(d.files.getTitleAt(0))
                && codeArea.getText().contains("System.out.println(3 + 4)"));
        check("...ובדיקת ההרצה: הפלט של התוכנית מול הפלט הרצוי (\"רץ — הפלט תואם\")", d.check.getText().contains("הפלט של התוכנית") && d.check.getText().contains("הפלט הרצוי")
                && GateUi.visibleText(d).contains("רץ — הפלט תואם"));
        check("ברשימה \"מי הגיש\": התלמיד והמחשב במעבדה", d.people.size() == 2 && !d.people.get(0).station && d.people.get(1).station && d.subs.size() == 1);
        check("אפשר לתת ציון (שדה + \"שמירת ציון\")", d.gradeField.isShowing() && d.gradeSave.isShowing());
        ui(() -> { d.gradeField.setText("95"); return null; });
        TeacherPanelIt.clickId(d, "desk-grade-save");
        GateUi.waitUntil(() -> GateUi.visibleText(d).contains("הציון נשמר"), 15000);
        check("הציון נשמר — \"התלמיד רואה אותו בחלון השאלה\"", GateUi.visibleText(d).contains("הציון נשמר") && Integer.valueOf(95).equals(d.openSub.get("grade")));
        GateUi.shot(d, "desk-6-submission-code-grade");
        ui(() -> { d.gradeField.setText("150"); return null; });
        TeacherPanelIt.clickId(d, "desk-grade-save");
        Thread.sleep(400);
        check("ציון לא חוקי (150) — הסבר, והציון הקודם נשאר", GateUi.visibleText(d).contains("מספר שלם בין 0 ל-100") && Integer.valueOf(95).equals(d.openSub.get("grade")));
        // ההגשה מהמחשב במעבדה: נפתחת, בלי ציון
        ui(() -> { d.peopleList.setSelectedIndex(1); return null; });
        GateUi.waitUntil(() -> d.openSub != null && "station".equals(Json.str(d.openSub.get("from"))), 15000);
        check("ההגשה מהמחשב במעבדה: השם של המגיש, הקוד — ובלי ציון (נשמרת עד סוף היום)", GateUi.visibleText(d).contains("נועם לוי") && !d.gradeField.isShowing()
                && GateUi.visibleText(d).contains("רץ — הפלט שונה מהרצוי") && GateUi.visibleText(d).contains("נשמרת עד סוף היום"));
        GateUi.shot(d, "desk-7-lab-computer-submission");
        // הטבלה של שיעורי הבית התעדכנה עם הציון
        TeacherPanelIt.clickId(d, "desk-tab-hw");
        ui(() -> { d.hwList.setSelectedIndex(1); return null; });
        GateUi.waitUntil(() -> d.hwTable.getRowCount() == 1 && "✓ 95".equals(d.hwTable.getValueAt(0, 2)), 15000);
        check("בטבלה של שיעורי הבית: הציון ליד הסימן (✓ 95)", "✓ 95".equals(d.hwTable.getValueAt(0, 2)));

        // ---- התלמיד מקבל את הציון
        AccountIt.use(work, "pcKid", "kid");
        System.setProperty("dsviz.bankProgress", new File(work, "pcKid/kid/progress.json").getPath());
        BankSubmit.resetGradesClock();
        BankSubmit.syncGrades();
        kh = BankHomework.current();
        check("התלמיד רואה את הציון שהמורה נתן (95)", kh != null && Integer.valueOf(95).equals(kh.sheets.get(0).items.get(0).grade));

        // ---- מחיקה של שיעורי הבית של מחשבי המעבדה: שאלה, ואז הם נעלמים גם במחשב במעבדה
        AccountIt.use(work, "pcT", "teacher");
        ui(() -> { d.hwList.setSelectedIndex(0); return null; });
        TeacherPanelIt.clickId(d, "desk-hw-delete");
        Window ask = TeacherPanelIt.waitDialog("למחוק את שיעורי הבית?", null);
        check("שאלה לפני מחיקה: \"ההגשות והציונים נשארים\"", ask != null && GateUi.visibleText(ask).contains("ההגשות והציונים נשארים"));
        if (ask != null) GateUi.click(ask, "מחיקה");
        GateUi.waitUntil(() -> d.hws.size() == 1, 15000);
        check("נמחקו: נשארו רק שיעורי הבית של התלמידים", d.hws.size() == 1 && !TeacherDesk.forStations(d.hws.get(0)));
        AccountIt.use(work, "pcLab", "pupil");
        System.setProperty("dsviz.bankProgress", new File(work, "pcLab/pupil/progress.json").getPath());
        BankSubmit.resetGradesClock();
        BankSubmit.syncGrades();
        check("במחשב המעבדה שיעורי הבית נעלמו", BankHomework.current() == null);

        // ---- בלי כניסה של מורה: הפעולות של עמדת הניהול נדחות (כרטיס של תלמיד / בלי כרטיס)
        AccountIt.use(work, "pcKid", "kid");
        Account.Result bad = Account.get("/v1/me/console", Account.headersOf(false));
        check("תלמיד לא יכול לקרוא את עמדת הניהול של המורה (" + bad.status + ")", !bad.ok());
        check("תאריך ההגשה: 8.1 / 8.1.2027 / 2027-01-08 / ריק / שטויות", "2027-01-08".equals(TeacherDesk.parseDue("8.1", java.time.LocalDate.of(2026, 12, 17)))
                && "2027-01-08".equals(TeacherDesk.parseDue("8.1.2027", java.time.LocalDate.of(2026, 12, 17))) && "2026-12-20".equals(TeacherDesk.parseDue("20/12", java.time.LocalDate.of(2026, 12, 17)))
                && "2027-01-08".equals(TeacherDesk.parseDue("2027-01-08", java.time.LocalDate.of(2026, 12, 17))) && "".equals(TeacherDesk.parseDue(" ", java.time.LocalDate.of(2026, 12, 17)))
                && TeacherDesk.parseDue("מחר", java.time.LocalDate.of(2026, 12, 17)) == null && TeacherDesk.parseDue("31.2", java.time.LocalDate.of(2026, 12, 17)) == null);

        for (Window w : Window.getWindows()) w.dispose();
        System.out.println("TeacherDeskIt: " + pass + " עברו, " + fail + " נכשלו");
        System.exit(fail == 0 ? 0 : 1);
    }

    @SuppressWarnings("unused")
    private static String text(JLabel l) {
        return l.getText();
    }
}
