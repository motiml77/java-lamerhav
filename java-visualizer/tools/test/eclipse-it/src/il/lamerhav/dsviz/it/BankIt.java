package il.lamerhav.dsviz.it;

import java.io.File;
import java.io.PrintStream;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;


import org.eclipse.core.resources.IFile;
import org.eclipse.core.resources.ResourcesPlugin;
import org.eclipse.core.runtime.Path;
import org.eclipse.core.runtime.Platform;
import org.eclipse.core.runtime.preferences.IEclipsePreferences;
import org.eclipse.core.runtime.preferences.InstanceScope;
import org.eclipse.equinox.app.IApplication;
import org.eclipse.equinox.app.IApplicationContext;
import org.eclipse.swt.SWT;
import org.eclipse.swt.graphics.GC;
import org.eclipse.swt.graphics.Image;
import org.eclipse.swt.graphics.ImageLoader;
import org.eclipse.swt.graphics.Rectangle;
import org.eclipse.swt.widgets.Composite;
import org.eclipse.swt.widgets.Control;
import org.eclipse.swt.widgets.Display;
import org.eclipse.swt.widgets.Label;
import org.eclipse.swt.widgets.Event;
import org.eclipse.swt.widgets.Shell;
import org.eclipse.swt.widgets.ToolBar;
import org.eclipse.swt.widgets.ToolItem;
import org.eclipse.ui.IWorkbenchPage;
import org.eclipse.ui.PlatformUI;
import org.eclipse.ui.application.WorkbenchAdvisor;
import org.eclipse.ui.commands.ICommandService;

/**
 * "מאגר תרגילים" (ההרחבה il.lamerhav.dsviz.bank) בתוך Eclipse אמיתי: ההרחבה נטענת ליד התוסף, הכפתור בסרגל של DSViz, החלון
 * (נושאים, שאלות עם נקודת קושי, V), יצירת תרגיל משאלה (קבצים, "כאן עונים", הפלט הרצוי מעל main, הצעות לפתרון נשמרו),
 * "פתח את התרגיל" על אותה עבודה, וחלון הצד "השאלה" (סעיפים, כפתורים, הפלט הרצוי, "סיימתי"). + צילומי מסך.
 * המחלקות של ההרחבה — דרך reflection (כדי ש-run.sh יתקמפל גם בלי ההרחבה).
 *   java -Ddsviz.bankProgress=<קובץ> -jar launcher.jar -application il.lamerhav.dsviz.it.bank <out.txt> <shots-dir>
 */
@SuppressWarnings({ "unchecked", "rawtypes" })
public class BankIt implements IApplication {
    private static final String STACK = "stack-sum-size", LOOPS = "loops-sum-factorial";
    private PrintStream out;
    private Display display;
    private File shots;
    private Class<?> handler;

    @Override
    public Object start(IApplicationContext context) throws Exception {
        final String[] a = (String[]) context.getArguments().get(IApplicationContext.APPLICATION_ARGS);
        out = new PrintStream(new File(a[0]), "UTF-8");
        shots = new File(a[1]);
        shots.mkdirs();
        IEclipsePreferences p = InstanceScope.INSTANCE.getNode("il.lamerhav.dsviz");
        p.putBoolean("setupDone", true);
        p.flush();
        display = PlatformUI.createDisplay();
        PlatformUI.createAndRunWorkbench(display, new WorkbenchAdvisor() {
            @Override
            public String getInitialWindowPerspectiveId() {
                return "org.eclipse.jdt.ui.JavaPerspective";
            }

            @Override
            public void postStartup() {
                Thread t = new Thread(() -> {
                    try {
                        sleep(2500);
                        run();
                    } catch (Throwable e) {
                        e.printStackTrace(out);
                    }
                    out.println("DONE");
                    out.close();
                    display.asyncExec(() -> PlatformUI.getWorkbench().close());
                }, "bank-it");
                t.setDaemon(true);
                t.start();
            }
        });
        return IApplication.EXIT_OK;
    }

    private void run() throws Exception {
        ui(() -> {
            IWorkbenchPage page = page();
            page.getWorkbenchWindow().getShell().setBounds(0, 0, 1500, 950);
            org.eclipse.ui.intro.IIntroPart intro = PlatformUI.getWorkbench().getIntroManager().getIntro();
            if (intro != null) PlatformUI.getWorkbench().getIntroManager().closeIntro(intro);
            return null;
        });
        sleep(1000);
        // 1. ההרחבה נטענה, הפקודה והכפתור
        org.osgi.framework.Bundle frag = Platform.getBundle("il.lamerhav.dsviz.bank");
        out.println("FRAGMENT found=" + (frag != null) + " resolved=" + (frag != null && (frag.getState() & (org.osgi.framework.Bundle.RESOLVED | org.osgi.framework.Bundle.ACTIVE)) != 0));
        handler = Class.forName("il.lamerhav.dsviz.BankHandler");
        out.println("COMMAND " + ui(() -> {
            ICommandService cs = PlatformUI.getWorkbench().getService(ICommandService.class);
            org.eclipse.core.commands.Command c = cs.getCommand("il.lamerhav.dsviz.bank");
            return "defined=" + c.isDefined() + " handled=" + c.isHandled();
        }));
        out.println("TOOLBAR " + ui(() -> {
            StringBuilder b = new StringBuilder();
            for (Control c : all(page().getWorkbenchWindow().getShell())) {
                if (!(c instanceof ToolBar)) continue;
                for (ToolItem it : ((ToolBar) c).getItems()) if (!it.getText().isEmpty()) b.append(it.getText()).append(" | ");
            }
            return b.toString();
        }));
        shotWindow("bank-workbench.png");

        // 2. השאלות במאגר — לפי הנושא ומהקלה לקשה
        for (Object q : (List<?>) handler.getMethod("questionsForTest").invoke(null)) out.println("QUESTION " + q);

        // 3. החלון: נושא מחסנית, השאלה הבינונית
        Shell dlg = ui(() -> (Shell) handler.getMethod("openDialogForTest", Shell.class, String.class, String.class)
                .invoke(null, page().getWorkbenchWindow().getShell(), "stack", STACK));
        sleep(1200);
        out.println("DIALOG title=" + ui(() -> dlg.getText()) + " rtl=" + ui(() -> dlg.getOrientation() == SWT.RIGHT_TO_LEFT));
        out.println("DIALOG-LABELS " + ui(() -> labels(dlg)));
        out.println("DIALOG-BUTTONS " + ui(() -> buttons(dlg)));
        out.println("TOPICS " + ui(() -> {
            StringBuilder b = new StringBuilder();
            for (Object r : (List<?>) field(dlg.getData(), "topicRows")) b.append(field(((Control) r).getData(), "title")).append(" | ");
            return b.toString();
        }));
        out.println("DIALOG-PREVIEW " + ui(() -> preview(dlg)));
        out.println("TREE " + ui(() -> tree(dlg)));
        // חיפוש וסינון לפי קושי
        out.println("SEARCH-QUEUE " + ui(() -> { set(dlg, "search", "תור"); call(dlg, "rebuildTree"); return tree(dlg); }));
        ui(() -> { set(dlg, "search", ""); return null; });
        out.println("FILTER-HARD " + ui(() -> {
            Object hard = Enum.valueOf((Class) Class.forName("il.lamerhav.dsviz.BankStore$Level"), "HARD");
            set(dlg, "levelFilter", hard);
            call(dlg, "rebuildTree");
            return tree(dlg);
        }));
        shot(dlg, "bank-dialog-hard.png");
        ui(() -> { set(dlg, "levelFilter", null); call(dlg, "rebuildTree"); return null; });
        shot(dlg, "bank-dialog.png");
        // V על שאלת הלולאות — ואז הנושא לולאות
        handler.getMethod("setDoneForTest", String.class, boolean.class).invoke(null, LOOPS, true);
        ui(() -> { select(dlg, "loops", LOOPS); return null; });
        sleep(800);
        out.println("DONE-LOOPS " + handler.getMethod("doneForTest", String.class).invoke(null, LOOPS));
        shot(dlg, "bank-dialog-done.png");
        ui(() -> { select(dlg, "tree", "tree-count-sum"); return null; });
        sleep(800);
        out.println("PREVIEW-TREE " + ui(() -> preview(dlg)));
        shot(dlg, "bank-dialog-tree.png");
        ui(() -> { select(dlg, "queue", "queue-sum-even"); return null; });
        sleep(800);
        out.println("PREVIEW-QUEUE " + ui(() -> preview(dlg)));
        shot(dlg, "bank-dialog-queue.png");
        // נוסח עם ערבוב מספרים ועברית (מימין לשמאל): התור הבינוני, והנוסחה של הנקודות
        ui(() -> { select(dlg, "queue", "queue-last-min"); return null; });
        sleep(800);
        shot(dlg, "bank-dialog-queue-medium.png");
        ui(() -> { select(dlg, "classes", "classes-points"); return null; });
        sleep(800);
        shot(dlg, "bank-dialog-points.png");
        // הורשה: תרשים המחלקות (BankClassCanvas) מתחת לנוסח — מהקוד של המחלקות בתרגיל
        ui(() -> { select(dlg, "inheritance", "inheritance-zoo-owners"); return null; });
        sleep(900);
        out.println("PREVIEW-INHERITANCE " + ui(() -> preview(dlg)));
        shot(dlg, "bank-dialog-inheritance.png");
        ui(() -> { select(dlg, "list", "list-length-sum"); return null; });
        sleep(800);
        out.println("PREVIEW-LIST " + ui(() -> preview(dlg)));
        shot(dlg, "bank-dialog-list.png");
        ui(() -> { set(dlg, "search", "אין-כזאת-שאלה"); call(dlg, "rebuildTree"); return null; });
        sleep(500);
        out.println("EMPTY-TOPIC " + ui(() -> labels(dlg)).contains("לא נמצאו שאלות"));
        ui(() -> { set(dlg, "search", ""); call(dlg, "rebuildTree"); return null; });
        shot(dlg, "bank-dialog-empty.png");
        ui(() -> { dlg.close(); return null; });

        // 4. יצירת התרגיל מהשאלה
        @SuppressWarnings("unchecked")
        List<String> files = (List<String>) handler.getMethod("createForTest", String.class, String.class).invoke(null, STACK, "Students");
        out.println("CREATED " + files);
        String main = null;
        for (String f : files) {
            if (f.startsWith("ERROR")) continue;
            String text = read(f);
            out.println("FILE " + f + " answer-marks=" + count(text, "כאן עונים סעיף") + " expected-comment=" + text.contains("אם פתרת נכון")
                    + " todo-free=" + !text.contains("return count;"));
            if (text.contains("static void main")) main = f;
            out.println("SOLUTIONS " + f + " " + handler.getMethod("solutionsForTest", String.class).invoke(null, f));
        }
        out.println("MAIN " + main);

        // 5. "פתח את התרגיל" + החלון הצף "השאלה"
        ui(() -> { handler.getMethod("openExistingForTest", IWorkbenchPage.class, String.class).invoke(null, page(), STACK); return null; });
        sleep(1500);
        out.println("ACTIVE-EDITOR " + ui(() -> page().getActiveEditor() == null ? "none" : page().getActiveEditor().getEditorInput().getName()));
        Shell fl = ui(() -> (Shell) handler.getMethod("floatShellForTest").invoke(null));
        out.println("FLOAT open=" + (fl != null) + " question=" + handler.getMethod("floatQuestionForTest").invoke(null)
                + (fl == null ? "" : " rtl=" + ui(() -> fl.getOrientation() == SWT.RIGHT_TO_LEFT) + " title=" + ui(() -> fl.getText())));
        out.println("FLOAT-MIN " + (fl != null && ui(() -> (fl.getStyle() & SWT.MIN) != 0)));
        for (Object s : (List<?>) handler.getMethod("floatShownForTest").invoke(null)) out.println("FLOAT-SHOWN " + s);
        shot(fl, "bank-float.png");
        shotWindow("bank-float-workbench.png");
        // 5א. "הכן סעיף ב": הפעולה והבדיקות שלו נכנסות לקוד (גם כשהקובץ פתוח בעורך, והסמן במקום אחר), וההצעה לפתרון נשמרת
        ui(() -> {
            org.eclipse.ui.IEditorPart ed = page().getActiveEditor();
            if (ed instanceof org.eclipse.ui.texteditor.ITextEditor) ((org.eclipse.ui.texteditor.ITextEditor) ed).selectAndReveal(0, 0);   // הסמן בתחילת הקובץ
            return null;
        });
        out.println("PREPARED-BEFORE " + handler.getMethod("preparedForTest", String.class).invoke(null, STACK));
        out.println("PREPARE " + ui(() -> handler.getMethod("prepareForTest", IWorkbenchPage.class, String.class, String.class).invoke(null, page(), STACK, "ב")));
        sleep(800);
        out.println("PREPARED-AFTER " + handler.getMethod("preparedForTest", String.class).invoke(null, STACK));
        for (String f : files) {
            if (f.startsWith("ERROR")) continue;
            String text = read(f);
            int mainAt = text.indexOf("static void main");
            out.println("FILE2 " + f + " answer-marks=" + count(text, "כאן עונים סעיף") + " second-method=" + text.contains("sizeOf(Stack")
                    + " method-before-main=" + (text.indexOf("sizeOf(Stack") >= 0 && text.indexOf("sizeOf(Stack") < mainAt)
                    + " main-has-b=" + (mainAt >= 0 && text.indexOf("סעיף ב", mainAt) > 0) + " expected-b=" + text.contains("סעיף ב: 4"));
            out.println("SOLUTIONS2 " + f + " " + handler.getMethod("solutionsForTest", String.class).invoke(null, f));
        }
        out.println("ACTIVE-LINE " + ui(() -> {
            org.eclipse.ui.IEditorPart ed = page().getActiveEditor();
            if (!(ed instanceof org.eclipse.ui.texteditor.ITextEditor)) return "none";
            org.eclipse.ui.texteditor.ITextEditor te = (org.eclipse.ui.texteditor.ITextEditor) ed;
            org.eclipse.jface.text.IDocument doc = te.getDocumentProvider().getDocument(te.getEditorInput());
            int line = doc.getLineOfOffset(((org.eclipse.jface.text.ITextSelection) te.getSelectionProvider().getSelection()).getOffset());
            return "dirty=" + te.isDirty() + " prev=" + doc.get(doc.getLineOffset(line - 1), doc.getLineLength(line - 1)).trim();
        }));
        ui(() -> { BankIt.this.build(); return null; });
        out.println("PROBLEMS2 " + ui(() -> problems(files)));
        ui(() -> { handler.getMethod("openExistingForTest", IWorkbenchPage.class, String.class).invoke(null, page(), STACK); return null; });
        sleep(800);
        for (Object s : (List<?>) handler.getMethod("floatShownForTest").invoke(null)) out.println("FLOAT2-SHOWN " + s);
        shot(ui(() -> (Shell) handler.getMethod("floatShellForTest").invoke(null)), "bank-float-after-prepare.png");
        shotWindow("bank-after-prepare-workbench.png");
        // 5ב. כותבים קוד בעורך (הקלדה אמיתית) בזמן שהחלון הצף פתוח: הוא נשאר מקדימה ולא לוקח את המיקוד
        ui(() -> {
            org.eclipse.ui.IEditorPart ed = page().getActiveEditor();
            org.eclipse.swt.custom.StyledText st = (org.eclipse.swt.custom.StyledText) ed.getAdapter(Control.class);
            page().activate(ed);
            st.setFocus();
            st.setCaretOffset(st.getText().indexOf("{", st.getText().indexOf("sumStack(")) + 1);
            return null;
        });
        sleep(300);
        // הקלדה דרך מטפל המקשים של העורך (כמו מקלדת אמיתית: עובר דרך ההזחה האוטומטית וכל המאזינים של העורך)
        for (char ch : "\nint typed = 42;".toCharArray()) {
            final char c = ch;
            ui(() -> {
                org.eclipse.swt.custom.StyledText st = (org.eclipse.swt.custom.StyledText) page().getActiveEditor().getAdapter(Control.class);
                Event e = new Event();
                e.character = c == '\n' ? '\r' : c;
                e.keyCode = c == '\n' ? SWT.CR : c;
                e.doit = true;
                st.notifyListeners(SWT.KeyDown, e);
                st.notifyListeners(SWT.KeyUp, e);
                return null;
            });
            sleep(30);
        }
        sleep(800);
        out.println("TYPING typed=" + ui(() -> ((org.eclipse.swt.custom.StyledText) page().getActiveEditor().getAdapter(Control.class)).getText().contains("int typed = 42;"))
                + " editor-focus=" + ui(() -> display.getFocusControl() == page().getActiveEditor().getAdapter(Control.class))
                + " float-visible=" + ui(() -> !fl.isDisposed() && fl.isVisible() && !fl.getMinimized())
                + " float-owned=" + ui(() -> fl.getParent() == page().getWorkbenchWindow().getShell()));
        ui(() -> {   // כל המסך: העורך עם השורה החדשה, והחלון הצף מעליו
            capture(display.getBounds(), new File(shots, "bank-float-typing.png"));
            return null;
        });
        ui(() -> {   // מחזירים את הקובץ כמו שהיה (בלי לשמור)
            ((org.eclipse.ui.texteditor.ITextEditor) page().getActiveEditor()).doRevertToSaved();
            return null;
        });
        // סוגרים ופותחים שוב בכפתור "השאלה" (הפקודה) — עם השאלה של הקובץ שבעורך
        ui(() -> { fl.close(); return null; });
        sleep(400);
        ui(() -> {
            PlatformUI.getWorkbench().getService(org.eclipse.ui.handlers.IHandlerService.class).executeCommand("il.lamerhav.dsviz.bankQuestion", null);
            return null;
        });
        sleep(800);
        out.println("FLOAT-REOPEN question=" + handler.getMethod("floatQuestionForTest").invoke(null));
        // חלון שהמשתמש מיזער / שהמערכת העבירה למקום לא אמיתי: "השאלה" מחזיר אותו פתוח, בתוך המסך, בצד ימין
        ui(() -> {
            Shell s = (Shell) handler.getMethod("floatShellForTest").invoke(null);
            s.setMinimized(true);
            s.setBounds(-32000, -32000, 160, 28);
            PlatformUI.getWorkbench().getService(org.eclipse.ui.handlers.IHandlerService.class).executeCommand("il.lamerhav.dsviz.bankQuestion", null);
            return null;
        });
        sleep(800);
        out.println("FLOAT-REVEAL " + ui(() -> {
            Shell s = (Shell) handler.getMethod("floatShellForTest").invoke(null);
            org.eclipse.swt.graphics.Rectangle b = s.getBounds(), a = s.getDisplay().getClientArea();
            return "minimized=" + s.getMinimized() + " visible=" + s.isVisible() + " onscreen=" + (a.intersection(b).width >= 300 && a.intersection(b).height >= 300)
                    + " right=" + (b.x + b.width / 2 > a.x + a.width / 2);
        }));

        // 6. "סיימתי את התרגיל" — כמו תלמיד: לחיצה על הכפתור בחלון הצף, אישור — והתרגיל נמחק עם כל המעטפת שלו
        // לפני: קבצי המקור, הקבצים המקומפלים (bin), הלשוניות בעורך וההצעות לפתרון השמורות
        ui(() -> { BankIt.this.build(); return null; });
        out.println("BEFORE-DONE " + ui(() -> leftovers(files)));
        ui(() -> { handler.getMethod("openExistingForTest", IWorkbenchPage.class, String.class).invoke(null, page(), STACK); return null; });
        sleep(800);
        Shell fl3 = ui(() -> (Shell) handler.getMethod("floatShellForTest").invoke(null));
        Control doneBtn = ui(() -> {
            for (Control c : all(fl3)) if (c.getClass().getName().endsWith("BankFloat$DoneButton")) return c;
            return null;
        });
        out.println("DONE-BUTTON " + (doneBtn != null));
        // קודם "ביטול": חוזרים לשאלה, ושום דבר לא נמחק
        ui(() -> { click(doneBtn); return null; });
        sleep(600);
        ui(() -> { click(find(fl3, "cancel")); return null; });
        sleep(600);
        out.println("CANCEL confirm=" + (ui(() -> find(fl3, "primary")) != null) + " " + ui(() -> leftovers(files)));
        // "סיימתי": האישור מופיע בתוך החלון הצף עצמו (במקום השאלה) — בלי חלון נוסף שמכסה אותו
        Control doneBtn2 = ui(() -> {
            for (Control c : all(fl3)) if (c.getClass().getName().endsWith("BankFloat$DoneButton")) return c;
            return null;
        });
        ui(() -> { click(doneBtn2); return null; });
        sleep(800);
        boolean extraShell = ui(() -> {
            for (Shell sh : display.getShells()) if (sh != fl3 && sh.isVisible() && sh.getData("dsviz.say") != null) return true;
            return false;
        });
        out.println("ASK " + (ui(() -> find(fl3, "primary")) != null) + " inline=" + !extraShell + " text=" + ui(() -> labels(fl3)));
        shot(fl3, "bank-done-ask.png");
        ui(() -> { click(find(fl3, "primary")); return null; });
        sleep(1500);
        out.println("AFTER-DONE done=" + handler.getMethod("doneForTest", String.class).invoke(null, STACK) + " float-closed=" + ui(() -> fl3.isDisposed()));
        out.println("AFTER-DONE " + ui(() -> leftovers(files)));
        shotWindow("bank-after-done.png");

        // 7. החלון שוב: התרגיל נמחק — "צור תרגיל" מחדש, ו-V בעץ
        Shell dlg2 = ui(() -> (Shell) handler.getMethod("openDialogForTest", Shell.class, String.class, String.class)
                .invoke(null, page().getWorkbenchWindow().getShell(), "stack", STACK));
        sleep(1000);
        out.println("DIALOG2-BUTTONS " + ui(() -> buttons(dlg2)));
        out.println("DIALOG2-TREE " + ui(() -> tree(dlg2)));
        shot(dlg2, "bank-dialog-existing.png");
        ui(() -> { select(dlg2, "list", "test-long-list"); return null; });
        sleep(800);
        out.println("PREVIEW-LONG " + ui(() -> preview(dlg2)));
        shot(dlg2, "bank-dialog-long.png");
        ui(() -> { dlg2.close(); return null; });
        // 8. קבצים אחרים של התלמיד לא נמחקים: תרגיל נוסף, והתלמיד הוסיף קובץ משלו לאותה חבילה ועוד קובץ בפרויקט
        @SuppressWarnings("unchecked")
        List<String> made2 = ui(() -> (List<String>) handler.getMethod("createForTest", String.class, String.class).invoke(null, "stack-max-contains", "Students"));
        String pkg2 = made2.get(0).substring(0, made2.get(0).lastIndexOf('/'));
        ui(() -> {
            ResourcesPlugin.getWorkspace().getRoot().getFile(new Path(pkg2 + "/MyHelper.java")).create(
                    new java.io.ByteArrayInputStream(("package " + pkg2.substring(pkg2.lastIndexOf('/') + 1) + ";\npublic class MyHelper { }\n").getBytes(StandardCharsets.UTF_8)), true, null);
            ResourcesPlugin.getWorkspace().getRoot().getFile(new Path("/Students/src/Mine.java")).create(
                    new java.io.ByteArrayInputStream("public class Mine { }\n".getBytes(StandardCharsets.UTF_8)), true, null);
            BankIt.this.build();
            return null;
        });
        sleep(500);
        out.println("KEEP-DONE " + ui(() -> handler.getMethod("completeForTest", String.class).invoke(null, "stack-max-contains")));
        int left2 = 0;
        for (String f : made2) if (ResourcesPlugin.getWorkspace().getRoot().getFile(new Path(f)).exists()) left2++;
        out.println("KEEP created-left=" + left2 + " helper=" + ResourcesPlugin.getWorkspace().getRoot().getFile(new Path(pkg2 + "/MyHelper.java")).exists()
                + " folder=" + ResourcesPlugin.getWorkspace().getRoot().getFolder(new Path(pkg2)).exists()
                + " mine=" + ResourcesPlugin.getWorkspace().getRoot().getFile(new Path("/Students/src/Mine.java")).exists());
        // 9. שאלות בינוניות ב-Eclipse (Java): מחלקה עם toString, ומחסנית — הקבצים, מקום תשובה לכל סעיף, check שנתון בתרגיל, ו-main שבודק
        for (String mid : new String[] { "stack-split-sorted", "classes-fraction", "tree-equal-mirror" }) {
            @SuppressWarnings("unchecked")
            List<String> mf = (List<String>) handler.getMethod("createForTest", String.class, String.class).invoke(null, mid, "Students");
            int marks = 0, checks = 0, files3 = 0;
            boolean helper = false, expected = false;
            for (String f : mf) {
                if (f.startsWith("ERROR")) continue;
                files3++;
                String text = read(f);
                marks += count(text, "כאן עונים סעיף");
                checks += count(text, "+ check(");
                helper |= text.contains("public static String check(Object got, Object expected)") && text.contains("נתון בתרגיל");
                expected |= text.contains("סעיף א, בדיקה 1: נכון");
            }
            out.println("MEDIUM " + mid + " files=" + files3 + " marks=" + marks + " checks=" + checks + " helper=" + helper + " expected=" + expected);
        }
        // הבסיס של תרגיל בכל פתיחה: מחלקת הבסיס נמחקה — "פתח את התרגיל" יוצר אותה שוב, מה שהתלמיד כתב נשאר, וכל המחלקות נפתחות
        List<String> inh = ui(() -> (List<String>) handler.getMethod("createForTest", String.class, String.class).invoke(null, "inheritance-override-say", "Students"));
        String animal = null, cat = null;
        for (String f : inh) { if (f.endsWith("/Animal.java")) animal = f; if (f.endsWith("/Cat.java")) cat = f; }
        final String fa = animal, fc = cat;
        String animalText = read(fa), catText = read(fc).replaceFirst("\\}\\s*$", "    // mine\n}\n");
        ui(() -> {
            page().closeAllEditors(false);
            ResourcesPlugin.getWorkspace().getRoot().getFile(new Path(fc)).setContents(new java.io.ByteArrayInputStream(catText.getBytes(StandardCharsets.UTF_8)), true, false, null);
            ResourcesPlugin.getWorkspace().getRoot().getFile(new Path(fa)).delete(true, null);
            handler.getMethod("openExistingForTest", IWorkbenchPage.class, String.class).invoke(null, page(), "inheritance-override-say");
            return null;
        });
        sleep(1500);
        IFile back = ResourcesPlugin.getWorkspace().getRoot().getFile(new Path(fa));
        out.println("RESTORE base=" + (back.exists() && read(fa).equals(animalText)) + " mine=" + read(fc).equals(catText) + " tabs=" + ui(() -> {
            java.util.TreeSet<String> t = new java.util.TreeSet<String>();
            for (org.eclipse.ui.IEditorReference r : page().getEditorReferences()) t.add(r.getEditorInput().getName());
            return String.join(",", t) + " active=" + page().getActiveEditor().getEditorInput().getName();
        }));
        shotWindow("bank-restore-workbench.png");
        out.println("PROGRESS-FILE " + new String(java.nio.file.Files.readAllBytes(new File(System.getProperty("dsviz.bankProgress")).toPath()), StandardCharsets.UTF_8).length());
    }

    // ------------------------------------------------------------------ עזרים

    private static void select(Shell dlg, String topic, String q) throws Exception {
        Object d = dlg.getData();
        Method m = d.getClass().getDeclaredMethod("select", String.class, String.class);
        m.setAccessible(true);
        m.invoke(d, topic, q);
    }

    /** שגיאות הקומפילציה בקבצים (בלי "missing return" — הפעולות הריקות): "0" או רשימה */
    private String problems(List<String> files) throws Exception {
        List<String> out = new java.util.ArrayList<String>();
        for (String f : files) {
            if (f.startsWith("ERROR")) continue;
            org.eclipse.core.resources.IFile file = ResourcesPlugin.getWorkspace().getRoot().getFile(new Path(f));
            for (org.eclipse.core.resources.IMarker m : file.findMarkers(org.eclipse.core.resources.IMarker.PROBLEM, true, 0)) {
                if (m.getAttribute(org.eclipse.core.resources.IMarker.SEVERITY, 0) != org.eclipse.core.resources.IMarker.SEVERITY_ERROR) continue;
                String msg = m.getAttribute(org.eclipse.core.resources.IMarker.MESSAGE, "");
                if (!msg.contains("return") && !msg.contains("החזרה") && !msg.contains("return")) out.add(msg);
            }
        }
        return out.isEmpty() ? "0" : out.toString();
    }

    /** מה נשאר מהתרגיל: קבצים, תיקיית החבילה, תיקייה ב-bin, לשוניות פתוחות, הצעות לפתרון שמורות, ורישום "נוצר" */
    private String leftovers(List<String> files) throws Exception {
        int src = 0, sols = 0, tabs = 0;
        for (String f : files) {
            if (f.startsWith("ERROR")) continue;
            if (ResourcesPlugin.getWorkspace().getRoot().getFile(new Path(f)).exists()) src++;
            sols += ((List<?>) handler.getMethod("solutionsForTest", String.class).invoke(null, f)).size();
        }
        for (org.eclipse.ui.IEditorReference r : page().getEditorReferences()) if (r.getName().startsWith("StackTargil1")) tabs++;
        boolean folder = ResourcesPlugin.getWorkspace().getRoot().getFolder(new Path("/Students/src/ex01_stacks")).exists();
        boolean bin = ResourcesPlugin.getWorkspace().getRoot().getFolder(new Path("/Students/bin/ex01_stacks")).exists();
        String owner = (String) Class.forName("il.lamerhav.dsviz.BankHandler").getMethod("questionOfForTest", String.class).invoke(null, "/Students/src/ex01_stacks/X.java");
        return "src-files=" + src + " folder=" + folder + " bin=" + bin + " tabs=" + tabs + " solutions=" + sols + " owner=" + owner;
    }

    private void build() throws Exception {
        ResourcesPlugin.getWorkspace().build(org.eclipse.core.resources.IncrementalProjectBuilder.INCREMENTAL_BUILD, null);
    }

    private Shell waitSay(long ms) throws Exception {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) {
            Shell s = ui(() -> {
                for (Shell x : display.getShells()) if (!x.isDisposed() && x.isVisible() && x.getData("dsviz.say") != null) return x;
                return null;
            });
            if (s != null) return s;
            sleep(200);
        }
        return null;
    }

    private static Control find(Composite c, String sayData) {
        for (Control k : all(c)) if (sayData.equals(k.getData("dsviz.say"))) return k;
        return null;
    }

    private static void click(Control c) {
        if (c == null) return;
        for (int type : new int[] { SWT.MouseDown, SWT.MouseUp }) {
            org.eclipse.swt.widgets.Event e = new org.eclipse.swt.widgets.Event();
            e.x = 2;
            e.y = 2;
            e.button = 1;
            e.widget = c;
            c.notifyListeners(type, e);
        }
    }

    private static String tree(Shell dlg) throws Exception {
        return String.join(" | ", (List<String>) field(dlg.getData(), "treeShown"));
    }

    private static void set(Shell dlg, String name, Object v) throws Exception {
        Object o = dlg.getData();
        Field f = o.getClass().getDeclaredField(name);
        f.setAccessible(true);
        f.set(o, v);
    }

    private static void call(Shell dlg, String name) throws Exception {
        Object o = dlg.getData();
        Method m = o.getClass().getDeclaredMethod(name);
        m.setAccessible(true);
        m.invoke(o);
    }

    /** מה מוצג בנוסח השאלה בחלון (שורה לכל רכיב: TEXT / FIGURE / EXPECTED) */
    private static String preview(Shell dlg) throws Exception {
        return String.join(" ⏎ ", (List<String>) field(dlg.getData(), "previewShown"));
    }

    /** הטקסט של הכפתורים המצוירים (Look.Round) */
    private static String buttons(Shell dlg) throws Exception {
        StringBuilder b = new StringBuilder();
        for (Control c : all(dlg)) {
            if (!c.getClass().getName().endsWith("Look$Round") || !c.isVisible()) continue;
            b.append(field(c, "text")).append(" | ");
        }
        return b.toString();
    }

    private static String labels(Composite c) {
        StringBuilder b = new StringBuilder();
        for (Control k : all(c)) {
            if (!k.isVisible() || !(k instanceof Label)) continue;
            String t = ((Label) k).getText();
            if (t == null || t.trim().isEmpty()) continue;
            b.append(b.length() > 0 ? " / " : "").append(t.replaceAll("[‎‏‪-‮⁦-⁩]", "").replace("\n", " | "));
        }
        return b.toString();
    }

    private static List<Control> all(Composite c) {
        List<Control> l = new ArrayList<Control>();
        for (Control k : c.getChildren()) {
            l.add(k);
            if (k instanceof Composite) l.addAll(all((Composite) k));
        }
        return l;
    }

    private static Object field(Object o, String name) throws Exception {
        for (Class<?> k = o.getClass(); k != null; k = k.getSuperclass()) {
            try {
                Field f = k.getDeclaredField(name);
                f.setAccessible(true);
                return f.get(o);
            } catch (NoSuchFieldException ignored) {
                // במחלקת האב
            }
        }
        throw new NoSuchFieldException(name);
    }

    private static String read(String path) throws Exception {
        IFile f = ResourcesPlugin.getWorkspace().getRoot().getFile(new Path(path));
        try (java.io.InputStream in = f.getContents()) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private static int count(String s, String what) {
        int n = 0;
        for (int i = s.indexOf(what); i >= 0; i = s.indexOf(what, i + 1)) n++;
        return n;
    }

    private IWorkbenchPage page() {
        return PlatformUI.getWorkbench().getWorkbenchWindows()[0].getActivePage();
    }

    private <T> T ui(Callable<T> c) throws Exception {
        final Object[] r = new Object[1];
        final Exception[] err = new Exception[1];
        display.syncExec(() -> {
            try {
                r[0] = c.call();
            } catch (Exception e) {
                err[0] = e;
            }
        });
        if (err[0] != null) throw err[0];
        @SuppressWarnings("unchecked")
        T t = (T) r[0];
        return t;
    }

    private void shot(Shell s, String name) throws Exception {
        if (s == null) return;
        ui(() -> {
            if (s.isDisposed()) return null;
            // קודם מציירים את מה שהשתנה (rebuildTree וכו'): בלי זה הצילום מהמסך מראה את המצב של הצעד הקודם
            for (int i = 0; i < 50 && s.getDisplay().readAndDispatch(); i++) { }
            s.update();
            Rectangle ca = s.getClientArea();
            org.eclipse.swt.graphics.Point o = s.toDisplay(0, 0), e = s.toDisplay(ca.width, 0);
            capture(new Rectangle(Math.min(o.x, e.x), o.y, ca.width, ca.height), new File(shots, name));
            return null;
        });
    }

    private void shotWindow(String name) throws Exception {
        ui(() -> {
            capture(page().getWorkbenchWindow().getShell().getBounds(), new File(shots, name));
            return null;
        });
    }

    private void capture(Rectangle b, File file) {
        Image img = new Image(display, b.width, b.height);
        GC gc = new GC(display);
        gc.copyArea(img, b.x, b.y);
        gc.dispose();
        ImageLoader l = new ImageLoader();
        l.data = new org.eclipse.swt.graphics.ImageData[] { img.getImageData() };
        l.save(file.getAbsolutePath(), SWT.IMAGE_PNG);
        img.dispose();
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    @Override
    public void stop() {
    }
}
