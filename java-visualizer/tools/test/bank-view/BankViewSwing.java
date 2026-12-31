package il.lamerhav.dsviz;

import java.awt.BorderLayout;
import java.awt.Color;
import java.awt.Dimension;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.File;

import javax.imageio.ImageIO;
import javax.swing.BorderFactory;
import javax.swing.JFrame;
import javax.swing.JPanel;
import javax.swing.SwingUtilities;

import unit4.collectionsLib.Theme;

/**
 * צילומים של נוסח השאלות בחלון של Visual Studio / IntelliJ / VS Code ‏(BankVsPanel, Swing), בלי לפתוח את החלון עצמו.
 *   java ... il.lamerhav.dsviz.BankViewSwing <תיקיית צילומים> <שאלה>[:cs][:רוחב][:הגדלה][:HiDPI] ...
 */
public class BankViewSwing {
    /** הטקסט קובע את הגובה שלו לפי הרוחב שקיבל (בחלון זה קורה לבד) — מסדרים שוב עד שהגובה יציב */
    static Dimension resize(JFrame f, JPanel root) {
        Dimension s = root.getSize();
        for (int k = 0; k < 4; k++) {
            invalidate(root);
            s = new Dimension(s.width, root.getPreferredSize().height);
            f.setSize(s);
            f.validate();
        }
        return s;
    }

    static void invalidate(java.awt.Container c) {
        for (java.awt.Component k : c.getComponents()) if (k instanceof java.awt.Container) invalidate((java.awt.Container) k);
        c.invalidate();
    }

    public static void main(String[] a) throws Exception {
        final File out = new File(a[0]);
        out.mkdirs();
        SwingUtilities.invokeAndWait(() -> {
            Theme.install();
            BankVs.compactFonts();
            BankZoom.init();
        });
        for (int i = 1; i < a.length; i++) {
            String[] p = a[i].split(":");
            boolean cs = p.length > 1 && p[1].equals("cs");
            int width = p.length > 2 && !p[2].isEmpty() ? Integer.parseInt(p[2]) : 640;
            double zoom = p.length > 3 && !p[3].isEmpty() ? Double.parseDouble(p[3]) : 1;
            double dpi = p.length > 4 && !p[4].isEmpty() ? Double.parseDouble(p[4]) : 1;
            final BankStore store = BankStore.load(cs);
            final BankStore.Question q = store.find(p[0]);
            if (q == null) throw new IllegalArgumentException("אין שאלה " + p[0]);
            String name = p[0] + (cs ? "-cs" : "") + (width == 640 ? "" : "-w" + width) + (zoom == 1 ? "" : "-z" + zoom) + (dpi == 1 ? "" : "-x" + dpi);
            SwingUtilities.invokeAndWait(() -> {
                BankZoom.set(zoom);
                JPanel col = BankVsPanel.column();
                col.setBorder(BorderFactory.createEmptyBorder(6, 20, 20, 20));
                col.add(BankVsPanel.titleRow(q, q.topic));
                col.add(RtlDialog.gap(12));
                col.add(BankVsPanel.build(q, width, null));
                JPanel root = new JPanel(new BorderLayout());
                root.setBackground(RtlDialog.PAGE);
                root.add(col, BorderLayout.NORTH);
                RtlDialog.rtl(root);
                JFrame f = new JFrame();
                f.setUndecorated(true);
                f.setContentPane(root);
                f.pack();
                Dimension s = root.getPreferredSize();
                f.setSize(s);
                f.validate();
                s = resize(f, root);
                BufferedImage img = new BufferedImage((int) Math.ceil(s.width * dpi), (int) Math.ceil(s.height * dpi), BufferedImage.TYPE_INT_RGB);
                Graphics2D g = img.createGraphics();
                g.setColor(Color.WHITE);
                g.fillRect(0, 0, img.getWidth(), img.getHeight());
                g.scale(dpi, dpi);
                root.printAll(g);
                g.dispose();
                f.dispose();
                try {
                    ImageIO.write(img, "png", new File(out, name + ".png"));
                } catch (java.io.IOException e) {
                    throw new RuntimeException(e);
                }
                System.out.println(name + " " + img.getWidth() + "x" + img.getHeight());
            });
        }
        System.exit(0);
    }
}
