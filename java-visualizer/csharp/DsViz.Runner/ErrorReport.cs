using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using Microsoft.CodeAnalysis;

namespace DsViz
{
    /// <summary>שגיאה אחת שמוצגת בחלון "שגיאות בקוד": איפה (קובץ, שורה, עמודות), ההסבר בעברית, וההודעה של המהדר</summary>
    internal sealed class ErrItem
    {
        public string Path;            // הנתיב המלא של הקובץ (או null)
        public int Line, Col, EndCol;  // מ-1; 0 — לא ידוע (EndCol — אחרי התו האחרון)
        public int RefLine;            // שורה נוספת שקשורה לשגיאה (ה-{ של הבלוק שלא נסגר), או 0
        public string RefLabel;        // "כאן נפתח הבלוק שלא נסגר"
        public string Id = "";         // CS1002 (או ריק)
        public string Message = "";    // ההודעה של המהדר, באנגלית (או ריק)
        public string Hebrew;          // ההסבר (או null — אין)
    }

    /// <summary>
    /// הקוד לא מתקמפל / אין מה להריץ, ולכן החלון של ההרצה הוויזואלית לא נפתח: במקום שורות באנגלית בחלון הודעה — חלון "שגיאות בקוד"
    /// (Java, ErrorsWindow ב-dsviz.jar): כרטיס לכל שגיאה עם הקובץ והשורה, ההסבר בעברית, שורת הקוד עצמה עם סימון המקום, וכפתור שמעביר
    /// לשורה ב-Visual Studio. כאן: בחירת השגיאות להצגה (שגיאות כתיבה לפני השגיאות שנובעות מהן; סוגר מסולסל — כרטיס אחד עם הבלוק שלא נסגר),
    /// כתיבת הקובץ שהחלון קורא, והפעלת החלון.
    /// </summary>
    static class ErrorReport
    {
        const int MaxShown = 10;

        /// <summary>ההסבר בעברית לשגיאה אחת: הורשה ופולימורפיזם (PolyHints), ואחרת הכללי (CsExplain)</summary>
        public static string Hebrew(Diagnostic d, Compilation comp)
        {
            return PolyHints.One(d, comp) ?? CsExplain.For(d, comp);
        }

        /// <summary>
        /// השגיאות להצגה, לפי הסדר: הקובץ שמריצים קודם, ואז לפי שורה. בקובץ שיש בו שגיאות כתיבה — רק הן (השאר בדרך כלל נובעות מהן);
        /// שגיאות של סוגר מסולסל — כרטיס אחד, עם הניחוש איזה בלוק לא נסגר. hidden — כמה שגיאות לא מוצגות.
        /// </summary>
        public static List<ErrItem> Build(List<Diagnostic> errors, Compilation comp, string startFile, out int hidden)
        {
            var items = new List<ErrItem>();
            hidden = 0;
            var located = errors.Where(e => e.Location.IsInSource).ToList();
            foreach (var file in located.GroupBy(e => e.Location.GetLineSpan().Path ?? "", StringComparer.OrdinalIgnoreCase)
                .OrderBy(g => startFile != null && string.Equals(SafeFull(g.Key), startFile, StringComparison.OrdinalIgnoreCase) ? 0 : 1)
                .ThenBy(g => g.Key, StringComparer.OrdinalIgnoreCase))
            {
                var list = file.OrderBy(e => e.Location.SourceSpan.Start).ToList();
                // שורה של System.out.println — שגיאות הכתיבה שעליה לא אמיתיות (ראו CsExplain); הן לא נחשבות "סוגר חסר"
                Func<Diagnostic, bool> javaPrint = e => CsExplain.JavaPrint(CsExplain.LineText(e.Location.SourceTree, e.Location.GetLineSpan().StartLinePosition.Line));
                // המבנה של הקובץ שבור (סוגר מסולסל חסר / מיותר): שאר השגיאות בו בדרך כלל נובעות מזה — מציגים רק את שגיאות הכתיבה
                bool syntax = list.Any(e => CsExplain.IsBrace(e.Id) && CsExplain.IsSyntax(e.Id) && !javaPrint(e));
                BraceCheck.Guess guess = syntax ? BraceCheck.Find(list[0].Location.SourceTree) : null;
                bool braceDone = false;
                var seen = new HashSet<string>();
                foreach (Diagnostic e in list)
                {
                    if (syntax && !CsExplain.IsSyntax(e.Id) && !(guess == null && CsExplain.IsBrace(e.Id))) { hidden++; continue; }
                    var span = e.Location.GetLineSpan();
                    int line = span.StartLinePosition.Line + 1;
                    if (!seen.Add(e.Id + ":" + line)) { hidden++; continue; }
                    string he = Hebrew(e, comp);
                    if (he != null && !seen.Add(line + ":" + he)) continue;   // אותו הסבר לאותה שורה (System.out.println: שלוש שגיאות — כרטיס אחד)
                    var item = new ErrItem
                    {
                        Path = SafeFull(span.Path), Line = line, Col = span.StartLinePosition.Character + 1,
                        EndCol = span.EndLinePosition.Line == span.StartLinePosition.Line ? span.EndLinePosition.Character + 1 : 0,
                        Id = e.Id, Message = e.GetMessage(System.Globalization.CultureInfo.InvariantCulture), Hebrew = he
                    };
                    if (guess != null && CsExplain.IsBrace(e.Id) && !javaPrint(e))
                    {
                        if (braceDone) { hidden++; continue; }   // כל שגיאות הסוגריים בקובץ — אותה בעיה: כרטיס אחד
                        braceDone = true;
                        if (guess.Extra)
                        {
                            item.Hebrew = "יש כאן } מיותרת — היא לא סוגרת שום בלוק. " + BraceCheck.Sentence(guess);
                            item.Line = guess.Line; item.Col = 0; item.EndCol = 0;
                        }
                        else
                        {
                            // הכרטיס מצביע על הבלוק שלא נסגר (שם מתקנים) — ולא על סוף הקובץ, שבו המהדר גילה שחסרה }
                            item.Hebrew = "חסרה סוגרת }. " + BraceCheck.Sentence(guess) + " לכל { צריכה להיות } שסוגרת אותה — מוסיפים את ה-} בסוף "
                                + (guess.What ?? "הבלוק") + ".";
                            item.RefLine = item.Line != guess.Line ? item.Line : 0;
                            item.RefLabel = "כאן המהדר גילה שחסרה }";
                            item.Line = guess.Line; item.Col = 0; item.EndCol = 0;
                        }
                    }
                    items.Add(item);
                }
            }
            foreach (Diagnostic e in errors.Where(e => !e.Location.IsInSource))
            {
                // שגיאה בלי מקום בקוד (למשל "אין Main") — רק אם אין שגיאות אחרות, או שהיא לא נובעת מהן
                if (items.Count > 0 && (e.Id == "CS5001" || e.Id == "CS8805")) { hidden++; continue; }
                items.Add(new ErrItem { Id = e.Id, Message = e.GetMessage(System.Globalization.CultureInfo.InvariantCulture), Hebrew = Hebrew(e, comp) });
            }
            if (items.Count > MaxShown)
            {
                hidden += items.Count - MaxShown;
                items.RemoveRange(MaxShown, items.Count - MaxShown);
            }
            return items;
        }

        static string SafeFull(string path)
        {
            if (string.IsNullOrEmpty(path)) return null;
            try { return Path.GetFullPath(path); } catch (Exception) { return path; }
        }

        /// <summary>שורות ההסבר לקונסול / לחלון ההודעה הישן: "← Program.cs, שורה 3: חסר ; בסוף הפקודה." — לשגיאות ש-PolyHints לא הסביר</summary>
        public static IEnumerable<string> HintLines(List<Diagnostic> errors, Compilation comp)
        {
            var seen = new HashSet<string>();
            foreach (Diagnostic d in errors)
            {
                if (!d.Location.IsInSource || PolyHints.One(d, comp) != null) continue;
                string he = CsExplain.For(d, comp);
                if (he == null) continue;
                var span = d.Location.GetLineSpan();
                string line = "← " + Path.GetFileName(span.Path) + ", שורה " + (span.StartLinePosition.Line + 1) + ": " + he;
                if (seen.Add(line)) yield return line;
            }
        }

        // ------------------------------------------------------------ הקובץ לחלון

        /// <summary>
        /// כותב את הקובץ שהחלון קורא (UTF-8, שורות עם טאבים, כמו קובץ ההרצה):
        ///   DSVIZ-ERRORS 1 cs · NAME שם · HEAD כותרת · EDITOR vs|vscode|none מזהה-תהליך · HIDDEN כמה ·
        ///   ERR נתיב שורה עמודה עמודת-סוף קוד הודעה הסבר שורה-קשורה תווית · SRC מספר-שורה טקסט (אחרי ה-ERR שלו) · NOTE טקסט
        /// </summary>
        public static void Write(string file, string name, string headline, List<ErrItem> items, int hidden, IEnumerable<string> notes)
        {
            var cache = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase);
            using (var w = new StreamWriter(file, false, new UTF8Encoding(false)))
            {
                TraceWriter.Row(w, "DSVIZ-ERRORS", "1", "cs");
                TraceWriter.Row(w, "NAME", name ?? "");
                TraceWriter.Row(w, "HEAD", headline ?? "");
                string vsPid = Environment.GetEnvironmentVariable("DSVIZ_VS_PID");
                bool underVs = Environment.GetEnvironmentVariable("VSAPPIDNAME") != null || Environment.GetEnvironmentVariable("VisualStudioVersion") != null;
                bool vscode = string.Equals(Environment.GetEnvironmentVariable("TERM_PROGRAM"), "vscode", StringComparison.OrdinalIgnoreCase);
                TraceWriter.Row(w, "EDITOR", !string.IsNullOrEmpty(vsPid) ? "vs" : vscode ? "vscode" : underVs ? "vs" : "none", string.IsNullOrEmpty(vsPid) ? "0" : vsPid);
                TraceWriter.Row(w, "HIDDEN", hidden.ToString());
                foreach (ErrItem e in items)
                {
                    TraceWriter.Row(w, "ERR", e.Path ?? "", e.Line.ToString(), e.Col.ToString(), e.EndCol.ToString(), e.Id ?? "", e.Message ?? "",
                        e.Hebrew ?? "", e.RefLine.ToString(), e.RefLabel ?? "");
                    if (e.Path == null || e.Line <= 0) continue;
                    string[] lines;
                    if (!cache.TryGetValue(e.Path, out lines))
                    {
                        try { lines = SourceReader.Read(e.Path).Replace("\r\n", "\n").Replace('\r', '\n').Split('\n'); }
                        catch (Exception) { lines = new string[0]; }
                        cache[e.Path] = lines;
                    }
                    var wanted = new SortedSet<int>();
                    for (int l = e.Line - 2; l <= e.Line + 1; l++) wanted.Add(l);
                    if (e.RefLine > 0) for (int l = e.RefLine - 1; l <= e.RefLine + 1; l++) wanted.Add(l);
                    foreach (int l in wanted)
                        if (l >= 1 && l <= lines.Length) TraceWriter.Row(w, "SRC", l.ToString(), lines[l - 1].Replace("\t", "    "));
                }
                foreach (string n in notes ?? Enumerable.Empty<string>()) TraceWriter.Row(w, "NOTE", n);
            }
        }

        static string TokenFile { get { return Path.Combine(Path.GetTempPath(), "dsviz-errors.latest"); } }

        /// <summary>הרצה חדשה התחילה: חלון שגיאות של הרצה קודמת (שעוד פתוח) נסגר לבד — הוא רואה שהקובץ הזה השתנה</summary>
        public static void Dismiss()
        {
            try { if (File.Exists(TokenFile)) File.WriteAllText(TokenFile, "run " + DateTime.UtcNow.Ticks); }
            catch (Exception) { }
        }

        /// <summary>
        /// פותח את החלון "שגיאות בקוד" ולא מחכה לו (dsviz-cs מסתיים מיד — החלון נשאר פתוח עד שסוגרים אותו / מריצים שוב).
        /// false — אין Java / dsviz.jar, או שהחלון לא עלה: הקורא מדפיס את השגיאות כמו קודם.
        /// </summary>
        public static bool Show(string name, string headline, List<ErrItem> items, int hidden, IEnumerable<string> notes)
        {
            try
            {
                // העתק של מה שהוצג בפעם האחרונה נשאר בתיקייה הזמנית (dsviz-errors-last.txt) — לבדיקה המעמיקה ולבדיקות
                string last = Path.Combine(Path.GetTempPath(), "dsviz-errors-last.txt");
                try { Write(last, name, headline, items, hidden, notes); } catch (Exception) { }
                // כיבוי החלון (חוזרים להדפסה / לחלון ההודעה של Visual Studio): משתנה סביבה, או הקובץ dsviz-errors-window.off בתיקייה הזמנית (בדיקות)
                if (Environment.GetEnvironmentVariable("DSVIZ_NO_ERROR_WINDOW") == "1" || File.Exists(Path.Combine(Path.GetTempPath(), "dsviz-errors-window.off"))) return false;
                string java = ViewerLauncher.FindJava(), jar = ViewerLauncher.FindJar();
                if (java == null || jar == null) return false;
                string file = Path.Combine(Path.GetTempPath(), "dsviz-errors-" + Process.GetCurrentProcess().Id + ".txt");
                Write(file, name, headline, items, hidden, notes);
                var psi = new ProcessStartInfo(java) { UseShellExecute = false, CreateNoWindow = true };
                SafeJava.Fill(psi, ViewerLauncher.JvmOptions(), new[] { jar }, "unit4.collectionsLib.ErrorsWindow", new[] { file, TokenFile, "--delete" });
                using (Process p = Process.Start(psi))
                {
                    // נפילה מיידית (Java שבור, מחלקה חסרה ב-dsviz.jar ישן) — חוזרים להדפסה הרגילה
                    if (p == null) return false;
                    if (p.WaitForExit(1500) && p.ExitCode != 0) return false;
                }
                return true;
            }
            catch (Exception)
            {
                return false;
            }
        }
    }
}
