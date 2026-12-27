package unit4.collectionsLib;

import java.io.File;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * "סרטון" של ההרצה הוויזואלית: קובץ SVG אחד שמתנגן לבד בכל דפדפן (Chrome, Edge, Firefox, Safari) — כל צעד הוא פריים
 * (הקוד והתצוגה הוויזואלית, כמו בחלון), והפריימים מתחלפים לפי הזמן (אנימציה של SVG, בלי סקריפט ובלי וידאו). כשהקובץ נפתח
 * ישירות בדפדפן מופיעים גם כפתורים: הקודם / עצירה-הפעלה / הבא (וגם מקשים: רווח, חצים, Home / End). בתוכנה שמציגה SVG כתמונה
 * סטטית (למשל PowerPoint) — רואים את הצעד הראשון.
 *
 * אלמנט שמופיע בכמה פריימים (שורות הקוד, המסגרות, האותיות) נשמר פעם אחת ב-defs, והפריימים רק מפנים אליו — כך שגם הרצה ארוכה
 * נשארת קובץ קטן.
 */
final class SvgVideo {
    /** גובה הפס העליון של הסרטון (מספר הצעד והכפתורים) */
    static final int HEAD = 46;

    final SvgGraphics.Defs defs = new SvgGraphics.Defs();
    private final List<List<String>> frames = new ArrayList<List<String>>();
    private final List<Double> secs = new ArrayList<Double>();
    final int width, height;
    private final String title;

    SvgVideo(int width, int height, String title) {
        this.width = width;
        this.height = height;
        this.title = title;
    }

    /** פריים חדש שמוצג seconds שניות: מציירים עליו (כל החלון — גם הפס העליון) */
    SvgGraphics frame(double seconds) {
        List<String> l = new ArrayList<String>();
        frames.add(l);
        secs.add(seconds);
        return new SvgGraphics(defs, l, width, height);
    }

    int frameCount() {
        return frames.size();
    }

    /** מאריך את הפריים האחרון (בסוף ההרצה — רואים את המצב הסופי לפני שהסרטון מתחיל מחדש) */
    void holdLast(double extra) {
        if (!secs.isEmpty()) secs.set(secs.size() - 1, secs.get(secs.size() - 1) + extra);
    }

    private static String t(double v) {   // זמן / יחס בדיוק של מילישנייה
        String s = String.format(java.util.Locale.ROOT, "%.6f", v);
        s = s.replaceAll("0+$", "");
        return s.endsWith(".") ? s.substring(0, s.length() - 1) : s;
    }

    private static String esc(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    /** מוסיף id לאלמנט (אחרי שם התגית) */
    private static String withId(String e, String id) {
        int k = 1;
        while (k < e.length() && " />".indexOf(e.charAt(k)) < 0) k++;
        return e.substring(0, k) + " id=\"" + id + "\"" + e.substring(k);
    }

    void write(File f) throws IOException {
        // אלמנט שמופיע יותר מפעם אחת — פעם אחת ב-defs, ובפריימים הפניה אליו
        Map<String, Integer> count = new HashMap<String, Integer>();
        for (List<String> l : frames) for (String e : l) { Integer c = count.get(e); count.put(e, c == null ? 1 : c + 1); }
        Map<String, String> shared = new HashMap<String, String>();
        StringBuilder sharedDefs = new StringBuilder();
        for (Map.Entry<String, Integer> en : count.entrySet()) {
            String e = en.getKey();
            if (en.getValue() < 2 || e.length() < 48) continue;
            String id = defs.id("e");
            shared.put(e, id);
            sharedDefs.append(withId(e, id)).append('\n');
        }
        // רצף של אלמנטים שהופיע בדיוק כך גם בפריים הקודם (למשל כל שורות הקוד, כשהקוד לא נגלל) — קבוצה אחת ב-defs, ובפריים הפניה
        // אחת אליה במקום הפניה לכל אלמנט
        List<List<String>> body = new ArrayList<List<String>>();
        Map<String, String> runs = new HashMap<String, String>();
        List<String> prev = null;
        for (List<String> l : frames) {
            List<String> cur = new ArrayList<String>(l.size());
            for (String e : l) { String id = shared.get(e); cur.add(id != null ? "<use xlink:href=\"#" + id + "\"/>" : e); }
            Map<String, List<Integer>> at = new HashMap<String, List<Integer>>();
            if (prev != null) for (int i = 0; i < prev.size(); i++) {
                String e = prev.get(i);
                if (!e.startsWith("<use ")) continue;
                List<Integer> ps = at.get(e);
                if (ps == null) at.put(e, ps = new ArrayList<Integer>());
                if (ps.size() < 12) ps.add(i);
            }
            List<String> outl = new ArrayList<String>();
            for (int j = 0; j < cur.size(); ) {
                int best = 0;
                List<Integer> ps = at.get(cur.get(j));
                if (ps != null) for (int p0 : ps) {
                    int k = 0;
                    while (j + k < cur.size() && p0 + k < prev.size() && cur.get(j + k).equals(prev.get(p0 + k)) && cur.get(j + k).startsWith("<use ")) k++;
                    best = Math.max(best, k);
                }
                if (best >= 3) {
                    StringBuilder rb = new StringBuilder();
                    for (int k = 0; k < best; k++) rb.append(cur.get(j + k));
                    String key = rb.toString(), id = runs.get(key);
                    if (id == null) {
                        id = defs.id("s");
                        runs.put(key, id);
                        sharedDefs.append("<g id=\"").append(id).append("\">").append(key).append("</g>\n");
                    }
                    outl.add("<use xlink:href=\"#" + id + "\"/>");
                    j += best;
                } else {
                    outl.add(cur.get(j));
                    j++;
                }
            }
            body.add(outl);
            prev = cur;
        }
        double total = 0;
        for (double s : secs) total += s;
        File tmp = new File(f.getPath() + ".part");
        try (Writer w = new java.io.BufferedWriter(new OutputStreamWriter(new java.io.FileOutputStream(tmp), StandardCharsets.UTF_8))) {
            w.write("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
            w.write("<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" width=\"" + width + "\" height=\"" + height
                    + "\" viewBox=\"0 0 " + width + " " + height + "\">\n");
            w.write("<title>" + esc(title) + "</title>\n");
            w.write("<desc>DSViz — " + esc("הרצה ויזואלית: " + frames.size() + " צעדים") + "</desc>\n");
            w.write("<defs>\n");
            w.write(defs.out.toString());
            w.write(sharedDefs.toString());
            w.write("</defs>\n");
            w.write("<rect width=\"" + width + "\" height=\"" + height + "\" fill=\"#" + rgb(Theme.BG) + "\"/>\n");
            w.write("<rect width=\"" + width + "\" height=\"" + HEAD + "\" fill=\"#ffffff\"/>\n");
            w.write("<rect y=\"" + (HEAD - 1) + "\" width=\"" + width + "\" height=\"1\" fill=\"#" + rgb(Theme.BORDER) + "\"/>\n");
            double at = 0;
            for (int i = 0; i < frames.size(); i++) {
                double a = at / total, b = (at + secs.get(i)) / total;
                at += secs.get(i);
                boolean first = i == 0, last = i == frames.size() - 1;
                w.write("<g visibility=\"" + (first ? "visible" : "hidden") + "\">");
                if (frames.size() > 1) {
                    String values = first ? "visible;hidden" : last ? "hidden;visible" : "hidden;visible;hidden";
                    String keys = first ? "0;" + t(b) : last ? "0;" + t(a) : "0;" + t(a) + ";" + t(b);
                    w.write("<animate attributeName=\"visibility\" calcMode=\"discrete\" dur=\"" + t(total) + "s\" repeatCount=\"indefinite\" values=\""
                            + values + "\" keyTimes=\"" + keys + "\"/>");
                }
                w.write('\n');
                for (String e : body.get(i)) {
                    w.write(e);
                    w.write('\n');
                }
                w.write("</g>\n");
            }
            // פס ההתקדמות בתחתית הפס העליון
            if (frames.size() > 1)
                w.write("<rect y=\"" + (HEAD - 3) + "\" height=\"3\" width=\"0\" fill=\"#" + rgb(Theme.ACCENT) + "\" fill-opacity=\"0.55\"><animate attributeName=\"width\" values=\"0;"
                        + width + "\" dur=\"" + t(total) + "s\" repeatCount=\"indefinite\"/></rect>\n");
            controls(w, total);
            w.write("</svg>\n");
        }
        if (f.exists() && !f.delete()) throw new IOException("לא ניתן להחליף את הקובץ " + f);
        if (!tmp.renameTo(f)) throw new IOException("לא ניתן לשמור את הקובץ " + f);
    }

    private static String rgb(java.awt.Color c) {
        String h = Integer.toHexString(c.getRGB() & 0xFFFFFF);
        while (h.length() < 6) h = "0" + h;
        return h;
    }

    /** הכפתורים (מוסתרים עד שהסקריפט רץ — כלומר רק כשהקובץ נפתח ישירות בדפדפן) והסקריפט שמפעיל אותם */
    private void controls(Writer w, double total) throws IOException {
        if (frames.size() < 2) return;
        String accent = "#" + rgb(Theme.ACCENT), border = "#" + rgb(Theme.BORDER);
        int y = 9, s = 28;
        w.write("<g id=\"ctl\" display=\"none\" style=\"cursor:pointer\">\n");
        // משמאל לימין, כמו בנגן וידאו: הקודם (◀), עצירה / הפעלה, הבא (▶ — באותו כיוון כמו "הפעלה")
        w.write(button("prev", 12, y, s, border, "<path d=\"M" + (12 + 18) + " " + (y + 8) + " L" + (12 + 10) + " " + (y + 14) + " L" + (12 + 18) + " " + (y + 20) + " Z\" fill=\"" + accent + "\"/>", "הקודם (חץ שמאלה)"));
        w.write(button("play", 12 + s + 6, y, s, border,
                "<g id=\"ico-pause\"><rect x=\"" + (12 + s + 6 + 9) + "\" y=\"" + (y + 8) + "\" width=\"4\" height=\"12\" rx=\"1\" fill=\"" + accent + "\"/><rect x=\"" + (12 + s + 6 + 15) + "\" y=\"" + (y + 8)
                        + "\" width=\"4\" height=\"12\" rx=\"1\" fill=\"" + accent + "\"/></g><path id=\"ico-play\" display=\"none\" d=\"M" + (12 + s + 6 + 10) + " " + (y + 8) + " L" + (12 + s + 6 + 20) + " " + (y + 14)
                        + " L" + (12 + s + 6 + 10) + " " + (y + 20) + " Z\" fill=\"" + accent + "\"/>", "עצירה / הפעלה (רווח)"));
        int px = 12 + 2 * (s + 6);
        w.write(button("next", px, y, s, border, "<path d=\"M" + (px + 10) + " " + (y + 8) + " L" + (px + 18) + " " + (y + 14) + " L" + (px + 10) + " " + (y + 20) + " Z\" fill=\"" + accent + "\"/>", "הבא (חץ ימינה)"));
        w.write("</g>\n");
        StringBuilder starts = new StringBuilder();
        double at = 0;
        for (int i = 0; i < secs.size(); i++) {
            starts.append(i > 0 ? "," : "").append(t(at));
            at += secs.get(i);
        }
        w.write("<script type=\"text/javascript\"><![CDATA[\n");
        w.write("(function(){var svg=document.documentElement;if(!svg.pauseAnimations||!svg.setCurrentTime)return;\n");
        w.write("var T=[" + starts + "],D=" + t(total) + ",paused=false;\n");
        w.write("var ctl=document.getElementById('ctl');ctl.setAttribute('display','inline');\n");
        w.write("function cur(){var t=svg.getCurrentTime()%D,k=0;for(var i=0;i<T.length;i++)if(T[i]<=t+0.001)k=i;return k;}\n");
        w.write("function icons(){document.getElementById('ico-pause').setAttribute('display',paused?'none':'inline');document.getElementById('ico-play').setAttribute('display',paused?'inline':'none');}\n");
        w.write("function pause(p){paused=p;if(p)svg.pauseAnimations();else svg.unpauseAnimations();icons();}\n");
        w.write("function go(k){k=Math.max(0,Math.min(T.length-1,k));var base=Math.floor(svg.getCurrentTime()/D)*D;svg.setCurrentTime(base+T[k]+0.002);pause(true);}\n");
        w.write("document.getElementById('b-next').addEventListener('click',function(){go(cur()+1);});\n");
        w.write("document.getElementById('b-prev').addEventListener('click',function(){go(cur()-1);});\n");
        w.write("document.getElementById('b-play').addEventListener('click',function(){pause(!paused);});\n");
        w.write("window.addEventListener('keydown',function(e){var k=e.key;");
        w.write("if(k===' '||k==='Spacebar'||k==='p'||k==='P'){pause(!paused);}else if(k==='ArrowRight'||k==='ArrowDown'||k==='PageDown'){go(cur()+1);}");
        w.write("else if(k==='ArrowLeft'||k==='ArrowUp'||k==='PageUp'){go(cur()-1);}else if(k==='Home'){go(0);}else if(k==='End'){go(T.length-1);}else return;e.preventDefault();});\n");
        w.write("})();\n]]></script>\n");
    }

    private static String button(String id, int x, int y, int s, String border, String icon, String tip) {
        return "<g id=\"b-" + id + "\"><title>" + esc(tip) + "</title><rect x=\"" + x + "\" y=\"" + y + "\" width=\"" + s + "\" height=\"" + s
                + "\" rx=\"7\" fill=\"#ffffff\" stroke=\"" + border + "\"/>" + icon + "</g>\n";
    }
}
