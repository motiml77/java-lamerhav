package il.lamerhav.dsviz;

import java.io.File;

import org.eclipse.swt.SWT;
import org.eclipse.swt.graphics.GC;
import org.eclipse.swt.graphics.Image;
import org.eclipse.swt.graphics.ImageData;
import org.eclipse.swt.graphics.ImageLoader;
import org.eclipse.swt.graphics.Point;
import org.eclipse.swt.layout.GridLayout;
import org.eclipse.swt.widgets.Composite;
import org.eclipse.swt.widgets.Display;
import org.eclipse.swt.widgets.Shell;

/**
 * צילומים של נוסח השאלות בחלון של Eclipse ‏(BankQuestionPanel, SWT), בלי Eclipse, ב-xvfb.
 *   java ... il.lamerhav.dsviz.BankViewSwt <תיקיית צילומים> <שאלה>[:cs][:רוחב] ...
 */
public class BankViewSwt {
    static Display d;

    static void pump(long ms) throws Exception {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) if (!d.readAndDispatch()) Thread.sleep(5);
    }

    public static void main(String[] a) throws Exception {
        File out = new File(a[0]);
        out.mkdirs();
        d = new Display();
        for (int i = 1; i < a.length; i++) {
            String[] p = a[i].split(":");
            boolean cs = p.length > 1 && p[1].equals("cs");
            int width = p.length > 2 && !p[2].isEmpty() ? Integer.parseInt(p[2]) : 640;
            BankStore.Question q = BankStore.load(cs).find(p[0]);
            if (q == null) throw new IllegalArgumentException("אין שאלה " + p[0]);
            Shell s = new Shell(d, SWT.NO_TRIM);
            s.setLayout(new org.eclipse.swt.layout.FillLayout());
            Composite body = new Composite(s, SWT.RIGHT_TO_LEFT);
            GridLayout l = new GridLayout(1, false);
            l.marginWidth = 16;
            l.marginHeight = 12;
            l.verticalSpacing = 10;
            body.setLayout(l);
            BankQuestionPanel.titleRow(body, q, q.topic, null);
            BankQuestionPanel.build(body, q, null, null);
            body.setBackground(Look.color(d, Look.BG));
            Point z = body.computeSize(width, SWT.DEFAULT);
            s.setBounds(0, 0, width, z.y);
            s.open();
            pump(500);
            Image img = new Image(d, width, z.y);
            GC gc = new GC(s);
            gc.copyArea(img, 0, 0);
            gc.dispose();
            ImageLoader il = new ImageLoader();
            il.data = new ImageData[] { img.getImageData() };
            String name = p[0] + (cs ? "-cs" : "") + (width == 640 ? "" : "-w" + width);
            il.save(new File(out, name + ".png").getPath(), SWT.IMAGE_PNG);
            img.dispose();
            s.dispose();
            System.out.println(name + " " + width + "x" + z.y);
        }
        d.dispose();
        System.exit(0);
    }
}
