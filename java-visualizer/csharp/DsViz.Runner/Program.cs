using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Xml.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Unit4.CollectionsLib;

namespace DsViz
{
    /// <summary>
    /// dsviz-cs — הרצה ויזואלית לפרויקט C#. עובד מכל סביבה (Visual Studio, VS Code, Rider, שורת פקודה):
    ///   dsviz-cs &lt;תיקיית פרויקט | קובץ .csproj | קובץ .cs&gt; [--trace קובץ] [--input קובץ] [-- ארגומנטים לתוכנית]
    /// 1. מקמפל את הקוד של התלמיד (Roslyn) — שגיאות מוצגות כמו ב-Visual Studio.
    /// 2. מכניס לפני כל שורה דיווח על המשתנים והמבנים (Instrumenter), ומריץ את התוכנית.
    /// 3. פותח את אותו חלון ויזואלי של Eclipse / VS Code (Java, TraceViewer) עם ההרצה — בסוף, או כבר כשהתוכנית
    ///    מחכה לקלט מהמקלדת (Keyboard / LiveViewer), כדי שאפשר יהיה להקליד בו.
    /// </summary>
    internal static class Program
    {
        /// <summary>
        /// בלי חריגה שלא נתפסה: ב-Visual Studio הפרופיל "הרצה ויזואלית" רץ תחת הדיבאגר, וחריגה כזו עוצרת אותו בתוך הקוד של .NET.
        /// במקום זה — הודעה קצרה בעברית בחלון, ויציאה.
        /// </summary>
        /// <summary>הרצה רגילה (נפתח חלון) — לא ‎--trace / --errors של הבדיקות: אז גם "שגיאות בקוד" נפתח בחלון</summary>
        internal static bool Interactive;
        internal static string ErrorsOut, ProjectName;

        /// <summary>
        /// "אין מה להריץ" (אין Main, Main ריקה, Main בתוך פעולה אחרת...) עם מקום בקוד: אותו חלון "שגיאות בקוד", עם כרטיס אחד.
        /// true — החלון נפתח (ואז מהסרגל של Visual Studio לא כותבים ל-stderr — שלא ייפתח גם חלון הודעה).
        /// </summary>
        static bool ShowUserError(UserError e)
        {
            if (e.File == null) return false;
            var item = new ErrItem { Path = e.File, Line = e.Line, RefLine = e.RefLine, RefLabel = e.RefLabel, Hebrew = e.Message };
            var items = new List<ErrItem> { item };
            const string head = "ההרצה הוויזואלית לא התחילה";
            try { if (ErrorsOut != null) ErrorReport.Write(ErrorsOut, ProjectName, head, items, 0, null); } catch (Exception) { }
            return Interactive && ErrorReport.Show(ProjectName, head, items, 0, null);
        }

        static int Main(string[] args)
        {
            try { Console.OutputEncoding = new UTF8Encoding(false); } catch (Exception) { }
            try
            {
                return Run(NormalizeArgs(args));
            }
            catch (UserError e)
            {
                bool window = false;
                try { window = ShowUserError(e); } catch (Exception) { }
                (window && Environment.GetEnvironmentVariable("DSVIZ_VS_PID") != null ? Console.Out : Console.Error).WriteLine(e.Message);
                return 2;
            }
            catch (Exception e)
            {
                Console.Error.WriteLine("הרצה ויזואלית: משהו השתבש (" + e.GetType().Name + ": " + e.Message + ").");
                Console.Error.WriteLine("נסו שוב. אם זה חוזר — מתקינים מחדש את DSViz מ-https://is.gd/dsjava");
                return 3;
            }
        }

        /// <summary>
        /// ארגומנט נקי: Windows הופך "C:\dir\" (לוכסן לפני המרכאה הסוגרת) ל-C:\dir" — עם מרכאה בסוף.
        /// כך עברו נתיבים מהפרופיל הישן ("$(ProjectDir)" כש-ProjectDir נגמר בלוכסן). מסירים מרכאות ורווחים מהקצוות.
        /// </summary>
        internal static string CleanArg(string a)
        {
            if (a == null) return a;
            string t = a.Trim().Trim('"').Trim();
            return t.Length == 0 ? a : t;
        }

        /// <summary>
        /// הארגומנטים אחרי ניקוי. ב-Windows ‎"C:\dir\" arg2‎ לא נגמר במרכאה: ה-\" נקרא כמרכאה בתוך הנתיב, ההמשך נשאר "בתוך מרכאות",
        /// וכל מה שאחריו נבלע לארגומנט אחד: ‎C:\dir" arg2‎. מפצלים אותו בחזרה: מה שלפני המרכאה — הנתיב, ומה שאחריה — ארגומנטים
        /// נפרדים (לפי הכללים של שורת הפקודה ב-Windows). מה שאחרי "--" (ארגומנטים לתוכנית של התלמיד) לא נוגעים בו.
        /// </summary>
        internal static string[] NormalizeArgs(string[] args)
        {
            var result = new List<string>();
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--") { result.AddRange(args.Skip(i)); break; }
                result.AddRange(SplitSwallowed(args[i], 0));
            }
            return result.ToArray();
        }

        static IEnumerable<string> SplitSwallowed(string a, int depth)
        {
            if (a == null) return new[] { a };
            string t = a.Trim().TrimStart('"');
            int q = t.IndexOf('"');
            // בלי מרכאה באמצע (או שזה באמת שם של קובץ / תיקייה קיימים — ב-Mac / Linux מרכאה מותרת בשם)
            if (q < 0 || q == t.TrimEnd('"', ' ').Length || depth > 8 || File.Exists(a) || Directory.Exists(a)) return new[] { CleanArg(a) };
            var parts = new List<string>();
            string head = t.Substring(0, q).Trim();
            if (head.Length > 0) parts.Add(head);
            foreach (string rest in SplitCommandLine(t.Substring(q + 1)))
                parts.AddRange(SplitSwallowed(rest, depth + 1));
            return parts;
        }

        /// <summary>פיצול שורת פקודה לפי הכללים של Windows (CommandLineToArgvW): רווחים מפרידים, מרכאות מקבצות, \" — מרכאה בתוך ארגומנט</summary>
        internal static List<string> SplitCommandLine(string s)
        {
            var args = new List<string>();
            var cur = new StringBuilder();
            bool inQuotes = false, have = false;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                if (c == '\\')
                {
                    int n = 0;
                    while (i < s.Length && s[i] == '\\') { n++; i++; }
                    if (i < s.Length && s[i] == '"')
                    {
                        cur.Append('\\', n / 2);
                        if (n % 2 == 1) cur.Append('"'); else i--;   // מספר זוגי: המרכאה פותחת / סוגרת (נקראת שוב בסיבוב הבא)
                    }
                    else { cur.Append('\\', n); i--; }
                    have = true;
                }
                else if (c == '"')
                {
                    if (inQuotes && i + 1 < s.Length && s[i + 1] == '"') { cur.Append('"'); i++; }
                    else inQuotes = !inQuotes;
                    have = true;
                }
                else if ((c == ' ' || c == '\t') && !inQuotes)
                {
                    if (have) { args.Add(cur.ToString()); cur.Clear(); have = false; }
                }
                else { cur.Append(c); have = true; }
            }
            if (have) args.Add(cur.ToString());
            return args;
        }

        static int Run(string[] args)
        {
            if (args.Length > 0 && args[0] == "--check") return Check(args.Skip(1).ToArray());
            if (args.Length > 1 && args[0] == "--check-project") return CheckProject(args[1]);
            if (args.Length > 1 && args[0] == "--ensure-profile") return EnsureProfile(args[1]);
            if (args.Length > 0 && args[0] == "--school-graphics") { foreach (string t in SchoolUsings.GraphicTypeNames()) Console.WriteLine(t); return 0; }
            if (args.Length > 1 && args[0] == "--tool") return LaunchTool(args[1], args.Length > 2 ? args[2] : "", args.Skip(3).ToArray());
            string target = null, traceOut = null, inputFile = null, errorsOut = null;
            var progArgs = new List<string>();
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--") { progArgs.AddRange(args.Skip(i + 1)); break; }
                if (args[i] == "--trace" && i + 1 < args.Length) traceOut = args[++i];
                else if (args[i] == "--errors" && i + 1 < args.Length) errorsOut = args[++i];   // הקובץ של חלון "שגיאות בקוד" — לכאן, בלי לפתוח חלון (בדיקות)
                else if (args[i] == "--input" && i + 1 < args.Length) inputFile = args[++i];   // קלט מהמקלדת מקובץ (בדיקות): שורה בכל פעם שהתוכנית מחכה
                else if (args[i] == "--version") { Console.WriteLine("dsviz-cs 1.0.1"); return 0; }
                else if (target == null) target = args[i];
            }
            if (target == null)
            {
                Console.Error.WriteLine("שימוש: dsviz-cs <תיקיית פרויקט | קובץ .csproj | קובץ .cs> [--trace קובץ] [--input קובץ] [-- ארגומנטים]");
                return 2;
            }

            Interactive = traceOut == null && errorsOut == null;
            ErrorsOut = errorsOut;
            var project = ProjectInfo.Load(target);
            ProjectName = project.Name;
            if (project.Files.Count == 0)
            {
                Console.Error.WriteLine("לא נמצאו קובצי .cs ב-" + target);
                return 2;
            }
            Console.WriteLine("הרצה ויזואלית: מקמפל את " + project.Name + "...");

            // --- 1. קומפילציה של הקוד המקורי (שגיאות מוצגות בלי הכנסת ההוקים)
            var parse = new CSharpParseOptions(project.LangVersion);
            var trees = new List<SyntaxTree>();
            var plain = new Dictionary<SyntaxTree, SyntaxTree>();   // קובץ עם top-level שעטפנו ב-Main — והמקור, אם העטיפה לא מתקמפלת
            bool topLevel = false;
            foreach (string f in project.Files)
            {
                string text = SourceReader.Read(f);
                Recorder.Sources[Path.GetFileName(f)] = text;
                SyntaxTree tree = CSharpSyntaxTree.ParseText(text, parse, f);
                string wrapped = TopLevel.Wrap(tree);
                if (wrapped != null)
                {
                    SyntaxTree w = CSharpSyntaxTree.ParseText(wrapped, parse, f);
                    plain[w] = tree;
                    tree = w;
                    topLevel = true;
                }
                trees.Add(tree);
            }
            // כמו Directory.Build.props של תיקיית התרגילים: פעולות העזר מהספרייה (Size / Duplicate) בלי Helpers. — תמיד
            // כמו DSViz.targets: כשהקוד משתמש בספרייה — System.Collections.Generic לא ברשימה המוסתרת (אחרת Stack / Queue דו-משמעיים, CS0104)
            bool usesLib = trees.Any(t => t.GetText().ToString().Contains("Unit4.CollectionsLib"));
            // וכמו DSViz.targets: קוד שלא נוגע באוספים של ‎.NET — הספרייה לבד (Queue / Stack / Node בלי using בראש הקובץ)
            bool autoLib = !usesLib && !trees.Any(t => BclCollections.IsMatch(t.GetText().ToString()));
            SyntaxTree Globals(bool auto)
            {
                bool dropGeneric = usesLib || auto;
                return CSharpSyntaxTree.ParseText("global using static global::Unit4.CollectionsLib.Helpers; " + (auto ? "global using global::Unit4.CollectionsLib; " : "") + (project.ImplicitUsings ?
                    "global using global::System; " + (dropGeneric ? "" : "global using global::System.Collections.Generic; ") + "global using global::System.IO; " +
                    "global using global::System.Linq; global using global::System.Net.Http; global using global::System.Threading; " +
                    "global using global::System.Threading.Tasks;" : ""), parse, "GlobalUsings.g.cs");
            }
            trees.Add(Globals(autoLib));

            // איזה Main מריצים: קובץ מסוים מתוך פרויקט — ה-Main שבו (ושאר הקבצים בפרויקט נכללים);
            // אחרת ה-StartupObject של הפרויקט, ואם אין — מה שהמהדר בוחר (כמו ב-Visual Studio)
            string mainType = project.StartupObject ?? (topLevel ? "Program" : null);   // כמו ב-Visual Studio: ה-top-level הוא ה-Main
            if (project.StartFile != null)
            {
                SyntaxTree start = trees.FirstOrDefault(t => string.Equals(Path.GetFullPath(t.FilePath), project.StartFile, StringComparison.OrdinalIgnoreCase));
                string inFile = start == null ? null : MainTypeIn(start);
                if (inFile != null)
                {
                    mainType = inFile;
                    // קובץ אחר עם "top-level statements" (כמו Program.cs של תבנית חדשה: Console.WriteLine("Hello, World!");) היה דורס את ה-Main הזה
                    trees.RemoveAll(t => t != start && t.GetRoot() is CompilationUnitSyntax cu && cu.Members.OfType<GlobalStatementSyntax>().Any());
                }
                else if (start != null && !(start.GetRoot() is CompilationUnitSyntax scu && scu.Members.OfType<GlobalStatementSyntax>().Any()))
                {
                    // בקובץ שביקשו להריץ אין Main. לא מריצים בשקט Main של קובץ אחר בפרויקט (למשל המחסנית של התבנית) —
                    // התלמיד היה רואה תוכנית שהוא לא כתב. מסבירים מה חסר.
                    // אבל קודם: Main כתובה בקובץ, ורק לא נחשבת (חסרה } לפניה, בלי static, בתוך הערה) — אומרים בדיוק את זה
                    UserError why = WhyNoMain(start, Path.GetFileName(project.StartFile));
                    if (why != null) throw why;
                    // שגיאת כתיבה אחרת בקובץ: שגיאות הקומפילציה (למטה) מסבירות אותה טוב יותר מ"אין Main"
                    bool broken = start.GetDiagnostics().Any(d => d.Severity == DiagnosticSeverity.Error);
                    if (!broken)
                    {
                    string nl = Environment.NewLine;
                    string msg = "בקובץ " + Path.GetFileName(project.StartFile) + " אין פעולת Main, ולכן אין מה להריץ ויזואלית." + nl
                        + "כותבים בו: static void Main(string[] args) — כמו בתבנית.";
                    var others = trees.Where(t => t != start && t.FilePath != "GlobalUsings.g.cs" && MainTypeIn(t) != null).Select(t => Path.GetFileName(t.FilePath)).ToList();
                    if (others.Count > 0)
                        msg += nl + "(בפרויקט יש Main בקובץ " + string.Join(", ", others) + " — לא מריצים אותו בשקט, כדי שלא תראו תוכנית אחרת.)";
                    throw new UserError(msg, project.StartFile, 0);
                    }
                }
            }

            var refs = MetadataReferences();
            var options = new CSharpCompilationOptions(OutputKind.ConsoleApplication, optimizationLevel: OptimizationLevel.Debug,
                allowUnsafe: project.AllowUnsafe, nullableContextOptions: NullableContextOptions.Disable, mainTypeName: mainType);
            var original = CSharpCompilation.Create("StudentProgram", trees, refs, options);
            var errors = original.GetDiagnostics().Where(d => d.Severity == DiagnosticSeverity.Error).ToList();
            // using לספריות של בית הספר שאין אצלנו (using Unit4.GridLib; של התבנית, גם כשלא משתמשים בה): בלי השורה הזו — SchoolUsings
            var droppedUsings = SchoolUsings.Missing(errors, project.SchoolLibPath, project.SchoolLib != null);
            if (droppedUsings.Count > 0)
            {
                trees = trees.Select(t =>
                {
                    SyntaxTree b = SchoolUsings.Blank(t, droppedUsings);
                    if (plain.TryGetValue(t, out SyntaxTree o)) { plain.Remove(t); plain[b] = SchoolUsings.Blank(o, droppedUsings); }
                    return b;
                }).ToList();
                original = CSharpCompilation.Create("StudentProgram", trees, refs, options);
                errors = original.GetDiagnostics().Where(d => d.Severity == DiagnosticSeverity.Error).ToList();
            }
            // פרויקט רגיל שמשתמש ב-Stack / Queue של ‎.NET (Count, Contains, foreach...) בלי אף אוסף אחר: הספרייה "לבד" לא מתאימה לו.
            // מקמפלים כמו Visual Studio (עם System.Collections.Generic המוסתר) — ההרצה הוויזואלית לא שוברת קוד שנבנה בהרצה רגילה
            void WithoutAutoLib()
            {
                if (errors.Count == 0 || !autoLib) return;
                var alt = trees.Select(t => t.FilePath == "GlobalUsings.g.cs" ? Globals(false) : t).ToList();
                var c2 = CSharpCompilation.Create("StudentProgram", alt, refs, options);
                if (c2.GetDiagnostics().Any(d => d.Severity == DiagnosticSeverity.Error)) return;
                trees = alt;
                original = c2;
                errors.Clear();
                autoLib = false;
            }
            WithoutAutoLib();
            if (errors.Count > 0 && plain.Count > 0)
            {
                // העטיפה של ה-top-level לא הצליחה (למשל פעולה מקומית שמשתמשת במשתנה של התוכנית) — מריצים כמו שהוא, בלי שורה-שורה שם
                trees = trees.Select(t => plain.TryGetValue(t, out SyntaxTree o) ? o : t).ToList();
                if (mainType == "Program" && project.StartupObject == null) mainType = null;
                options = options.WithMainTypeName(mainType);
                original = CSharpCompilation.Create("StudentProgram", trees, refs, options);
                errors = original.GetDiagnostics().Where(d => d.Severity == DiagnosticSeverity.Error).ToList();
                WithoutAutoLib();
            }
            if (errors.Count > 0)
            {
                // כל מה שמודפס — קודם לרשימה: אם נפתח החלון "שגיאות בקוד" מהסרגל של Visual Studio, התוסף לא צריך להציג גם חלון הודעה
                var lines = new List<string>();
                var notes = new List<string>();
                foreach (Diagnostic d in errors) lines.Add(Format(d));
                foreach (string hint in Hints(errors, project)) notes.Add(hint);
                // הורשה ופולימורפיזם: הסבר לכל שגיאה (וגם לאזהרות CS0114 / CS0108 — פעולה שמסתירה במקום לדרוס, תכונה שחוזרת)
                var polyWarnings = original.GetDiagnostics().Where(w => w.Id == "CS0114" || w.Id == "CS0108").ToList();
                foreach (string hint in PolyHints.For(errors, original)) lines.Add(hint);
                foreach (string hint in PolyHints.For(polyWarnings, original)) notes.Add(hint);
                // כל שאר השגיאות: הסבר בעברית — מה לא בסדר ומה עושים (CsExplain)
                foreach (string hint in ErrorReport.HintLines(errors, original)) lines.Add(hint);
                // if / for / while שנסגרים מיד ב-";" (אזהרה CS0642 — הקוד מתקמפל, אבל התנאי / הלולאה ריקים): כבר עכשיו, ליד השגיאות
                foreach (Diagnostic w in original.GetDiagnostics().Where(w => w.Id == "CS0642" && w.Location.IsInSource))
                {
                    var ws = w.Location.GetLineSpan();
                    notes.Add("← " + Path.GetFileName(ws.Path) + ", שורה " + (ws.StartLinePosition.Line + 1)
                        + ": (אזהרה) יש ; מיד אחרי if / for / while — התנאי או הלולאה ריקים, ומה שכתוב אחריהם מתבצע בכל מקרה. אם זו לא הכוונה, מוחקים את ה-;");
                }
                var schoolUsings = new HashSet<string>(droppedUsings, StringComparer.Ordinal);
                schoolUsings.UnionWith(SchoolUsings.GraphicUsings(trees));   // אצלנו ה-namespaces הגרפיים קיימים ריקים — ה-using נבנה, והסוג עצמו חסר
                foreach (string hint in SchoolUsings.Hints(errors, schoolUsings, project.SchoolLibPath)) notes.Add(hint);
                // קוד שמשתמש במשהו שאין בספרייה של DSViz (למשל פעולה שקיימת רק בספרייה של בית הספר): ההסבר — מה חסר, ושההרצה הרגילה לא מושפעת
                int gaps;
                foreach (string gap in LibraryGaps(errors, original, project, out gaps)) notes.Add(gap);
                bool libraryGap = gaps > 0 && gaps == errors.Count && project.SchoolLib != null;
                lines.AddRange(notes);
                if (libraryGap)
                {
                    lines.Add("ההרצה הוויזואלית לא יכולה להריץ את הקוד הזה עם הספרייה של DSViz. ההרצה הרגילה (הכפתור הירוק) לא מושפעת — היא בונה עם " + project.SchoolLib + ".");
                    // סימון לתוסף (לא מוצג לתלמיד): זו תקלה אצלנו — חסר בספרייה של DSViz משהו שיש בספרייה של בית הספר → דיווח אוטומטי לצוות
                    if (Environment.GetEnvironmentVariable("DSVIZ_VS_PID") != null) lines.Add(ReportMarker + " library-gap");   // רק מהסרגל של Visual Studio (שם התוסף מוריד את השורה)
                }
                else
                    lines.Add("הקומפילציה נכשלה — " + errors.Count + " שגיאות. מתקנים ומריצים שוב.");

                // החלון "שגיאות בקוד": כרטיס לכל שגיאה — הקובץ והשורה, ההסבר, שורת הקוד עם סימון המקום, ומעבר לשורה ב-Visual Studio
                int hidden;
                var items = ErrorReport.Build(errors, original, project.StartFile, out hidden);
                string head = items.Count == 1 ? "יש שגיאה בקוד — ההרצה הוויזואלית לא התחילה" : "יש " + items.Count + " שגיאות בקוד — ההרצה הוויזואלית לא התחילה";
                if (errorsOut != null) ErrorReport.Write(errorsOut, project.Name, head, items, hidden, notes);
                bool window = Interactive && !libraryGap && ErrorReport.Show(project.Name, head, items, hidden, notes);
                // מהסרגל של Visual Studio התוסף מציג את stderr בחלון הודעה — כשהחלון שלנו נפתח, הפירוט הולך ל-stdout (בלי חלון כפול)
                TextWriter to = window && Environment.GetEnvironmentVariable("DSVIZ_VS_PID") != null ? Console.Out : Console.Error;
                foreach (string l in lines) to.WriteLine(l);
                return 1;
            }
            if (Interactive) ErrorReport.Dismiss();   // חלון שגיאות של הרצה קודמת נסגר — הקוד כבר מתקמפל

            // פרויקט של Visual Studio: מוסיפים לו (פעם אחת) את "הרצה ויזואלית" לתפריט שליד כפתור ההפעלה
            if (traceOut == null && LaunchProfile.Ensure(project))
                Console.WriteLine("נוסף לפרויקט \"הרצה ויזואלית\": מעכשיו אפשר להריץ ישר מ-Visual Studio — בחץ שליד כפתור ההפעלה הירוק בוחרים \"הרצה ויזואלית\".");

            // Main ריקה (רק פעולות שלא נקראות משום מקום): ההרצה נגמרת מיד, והחלון היה מראה "התוכנית הסתיימה" ותו לא — מסבירים מה חסר
            try
            {
                var entrySym = original.GetEntryPoint(System.Threading.CancellationToken.None);
                var entrySyntax = entrySym?.DeclaringSyntaxReferences.Select(r => r.GetSyntax()).OfType<MethodDeclarationSyntax>().FirstOrDefault();
                if (entrySyntax != null && entrySyntax.ExpressionBody == null && entrySyntax.Body != null && entrySyntax.Body.Statements.Count == 0)
                    throw new UserError(entrySyntax.SyntaxTree.FilePath, entrySyntax.SyntaxTree.GetLineSpan(entrySyntax.Identifier.Span).StartLinePosition.Line + 1,
                        "הפעולה Main ריקה — אין בה שום קוד, ולכן אין מה להציג בהרצה ויזואלית." + Environment.NewLine
                        + "כותבים בתוך Main את מה שרוצים לראות: יוצרים מבנה, וקוראים לפעולה שכתבתם (למשל: Console.WriteLine(findNum(tree, 5));).");
            }
            catch (UserError) { throw; }
            catch (Exception) { }

            ClassTable.Build(original);   // המחלקות של התלמיד, ההורשה והפעולות (virtual / override) — לחלון (Poly)

            // --- 2. הכנסת ההוקים
            var instrumented = new List<SyntaxTree>();
            foreach (SyntaxTree t in trees)
            {
                if (t.FilePath == "GlobalUsings.g.cs") { instrumented.Add(t); continue; }
                SyntaxNode root = new Instrumenter(original.GetSemanticModel(t), Path.GetFileName(t.FilePath)).Visit(t.GetRoot());
                instrumented.Add(CSharpSyntaxTree.Create((Microsoft.CodeAnalysis.CSharp.CSharpSyntaxNode)root, parse, t.FilePath, Encoding.UTF8));
            }
            var compilation = CSharpCompilation.Create("StudentProgram", instrumented, refs, options);
            Assembly assembly;
            using (var ms = new MemoryStream())
            {
                var result = compilation.Emit(ms);
                if (!result.Success)
                {
                    Console.Error.WriteLine("שגיאה פנימית בהכנת ההרצה הוויזואלית (נא לדווח):");
                    foreach (Diagnostic d in result.Diagnostics.Where(d => d.Severity == DiagnosticSeverity.Error).Take(10))
                        Console.Error.WriteLine("  " + d);
                    return 3;
                }
                assembly = Assembly.Load(ms.ToArray());
            }
            MethodInfo entry = assembly.EntryPoint;
            if (entry == null)
            {
                Console.Error.WriteLine("לא נמצאה הפעולה Main. כותבים: static void Main(string[] args) — כמו בתבנית.");
                return 2;
            }

            // --- 3. הרצה
            Recorder.Active = true;
            Recorder.SchoolText = project.SchoolLib != null;   // הדפסה כמו בספרייה של בית הספר — כמו בהרצה הרגילה של הפרויקט הזה
            TextWriter console = Console.Out;
            var tee = new TeeWriter(console);
            Console.SetOut(tee);
            // קלט מהמקלדת: Console.In מתחלף בקורא שמחכה גם להקלדה בחלון (שנפתח כשהתוכנית מחכה) — רק בלי --trace
            Keyboard keyboard = Keyboard.Install(console, traceOut == null ? (Func<Keyboard, LiveViewer>)(k => LiveViewer.Open(k, console)) : null, inputFile);
            int exit = 0;
            var thread = new Thread(() => exit = RunProgram(entry, progArgs.ToArray()), 256 * 1024 * 1024);
            thread.IsBackground = true;   // לולאה שלא נגמרת: החוט של התלמיד נשאר תקוע — והתהליך עדיין יכול להסתיים
            thread.Start();
            // מחכים לסוף התוכנית — או לעצירה בלולאה שלא נגמרת (Recorder.LoopLine / LoopGuard)
            while (!thread.Join(50))
                if (Recorder.LoopStop.WaitOne(0)) break;
            Console.Out.Flush();
            if (Recorder.LoopStopped) exit = 1;
            else Recorder.Finish();

            // החלון כבר פתוח (התוכנית חיכתה לקלט): מקבל את שאר הצעדים, ומחכים שייסגר
            if (keyboard.Viewer != null && keyboard.Viewer.Alive)
            {
                keyboard.Viewer.Finish();
                return exit;
            }

            // --- 4. החלון
            string trace = traceOut ?? Path.Combine(Path.GetTempPath(), "dsviz-" + Process.GetCurrentProcess().Id + ".trace");
            TraceWriter.Write(trace);
            if (traceOut != null) return exit;
            try { ViewerLauncher.Show(trace); }
            finally { try { File.Delete(trace); } catch (Exception) { } }
            return exit;
        }

        /// <summary>קוד שמשתמש באוספים של ‎.NET (ואז לא מוסיפים את הספרייה לבד) — אותו ביטוי כמו _DSVizBclPattern ב-DSViz.targets</summary>
        /// <summary>שורה ב-stderr שהתוסף מזהה (ומוריד מההודעה): ההרצה לא התחילה בגלל תקלה אצלנו — לשלוח דיווח אוטומטי (Reporter ב-vs-extension)</summary>
        internal const string ReportMarker = "##dsviz-report";

        internal static readonly System.Text.RegularExpressions.Regex BclCollections = new System.Text.RegularExpressions.Regex(
            @"\b(List|Dictionary|HashSet|SortedSet|SortedDictionary|SortedList|LinkedList|KeyValuePair|IEnumerable|ICollection|IList|IDictionary|IReadOnlyList|IReadOnlyCollection|IReadOnlyDictionary|Comparer|EqualityComparer)\s*<|\.(Enqueue|Dequeue|Peek|TryPeek|TryPop|TryDequeue|EnsureCapacity)\s*\(|System\.Collections\.Generic");

        /// <summary>כמו ב-Directory.Build.props: Size(x) / Duplicate(x) מהספרייה בלי Helpers.</summary>
        static SyntaxTree HelpersUsing(CSharpParseOptions parse)
        {
            return CSharpSyntaxTree.ParseText("global using static global::Unit4.CollectionsLib.Helpers;", parse, "HelpersUsing.g.cs");
        }

        /// <summary>בדיקה (לבדיקות אוטומטיות): מקמפל כל קובץ .cs בנפרד מול הספרייה ומדפיס שגיאות. קוד יציאה 1 אם יש</summary>
        static int Check(string[] files)
        {
            var refs = MetadataReferences();
            var parse = new CSharpParseOptions(LanguageVersion.Latest);
            var options = new CSharpCompilationOptions(OutputKind.ConsoleApplication, nullableContextOptions: NullableContextOptions.Disable);
            int bad = 0;
            foreach (string f in files)
            {
                var tree = CSharpSyntaxTree.ParseText(SourceReader.Read(f), parse, f);
                var errors = CSharpCompilation.Create("Check", new[] { tree, HelpersUsing(parse) }, refs, options)
                    .GetDiagnostics().Where(d => d.Severity == DiagnosticSeverity.Error).ToList();
                if (errors.Count == 0) continue;
                bad++;
                Console.Error.WriteLine(f);
                foreach (Diagnostic d in errors.Take(3)) Console.Error.WriteLine("  " + Format(d));
            }
            Console.WriteLine("נבדקו " + files.Length + " קבצים, " + bad + " עם שגיאות");
            return bad == 0 ? 0 : 1;
        }

        /// בדיקת קומפילציה של פרויקט שלם (כל הקבצים יחד) — בשביל "שליחת תרגיל" ב-Eclipse:
        /// מדפיס כל שגיאה בשורה "קובץ(שורה,עמודה): error CSxxxx: הודעה", ובסוף "errors: N"
        static int CheckProject(string target)
        {
            var project = ProjectInfo.Load(target);
            var parse = new CSharpParseOptions(project.LangVersion);
            var trees = project.Files.Select(f => CSharpSyntaxTree.ParseText(SourceReader.Read(f), parse, f)).ToList();
            trees.Add(HelpersUsing(parse));
            var options = new CSharpCompilationOptions(OutputKind.ConsoleApplication, nullableContextOptions: NullableContextOptions.Disable);
            var errors = CSharpCompilation.Create(project.Name, trees, MetadataReferences(), options)
                .GetDiagnostics().Where(d => d.Severity == DiagnosticSeverity.Error).ToList();
            var dropped = SchoolUsings.Missing(errors, project.SchoolLibPath, project.SchoolLib != null);   // using לספריות של בית הספר שאין אצלנו — כמו בהרצה הוויזואלית
            if (dropped.Count > 0)
                errors = CSharpCompilation.Create(project.Name, trees.Select(t => SchoolUsings.Blank(t, dropped)), MetadataReferences(), options)
                    .GetDiagnostics().Where(d => d.Severity == DiagnosticSeverity.Error).ToList();
            foreach (Diagnostic d in errors.Take(30)) Console.WriteLine(Format(d));
            Console.WriteLine("errors: " + errors.Count);
            return errors.Count == 0 ? 0 : 1;
        }

        /// <summary>
        /// מצב קטן בשביל DSViz.targets (MSBuild ImportBefore/ImportAfter ברמת המשתמש — ראו installer/DSViz.targets):
        /// מוסיף את פרופיל "הרצה ויזואלית" לפרויקט אם חסר, בלי לסרוק את כל קבצי ה-.cs (ProjectInfo.LoadProjectOnly —
        /// מהיר, כדי שגם ירוץ בבנייה של עיצוב-זמן ב-Visual Studio בלי לעכב את פתיחת הפרויקט). לא נכשל אף פעם.
        /// </summary>
        static int EnsureProfile(string dir)
        {
            try { LaunchProfile.Ensure(ProjectInfo.LoadProjectOnly(dir)); } catch (Exception) { }
            return 0;
        }

        /// <summary>
        /// כפתורי DSViz בתוך Visual Studio: פרופילי הרצה ("תרגיל חדש", "הוספת מבנה נתונים", "שליחת תרגיל", "הצעה לפתרון") בתפריט שליד
        /// הכפתור הירוק. כל אחד מפעיל כאן את אותו חלון Swing שבקיצורים של ההתקנה (CsTool): java -cp dsviz.jar ...CsTool &lt;מצב&gt; &lt;תיקיית התרגילים&gt;.
        /// תיקיית התרגילים: זו שמעל הפרויקט הנוכחי (DataStructures-CS.sln), ואם הפרויקט במקום אחר — DataStructures-CS שבמסמכים.
        /// </summary>
        static int LaunchTool(string mode, string projectDir, string[] extra)
        {
            try
            {
                string install = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, ".."));
                string jar = Path.Combine(install, "dsviz.jar");
                string java = Path.Combine(install, "jdk", "bin", OperatingSystem.IsWindows() ? "javaw.exe" : "java");
                if (!File.Exists(java)) java = OperatingSystem.IsWindows() ? "javaw" : "java";
                string root = null;
                for (string d = string.IsNullOrWhiteSpace(projectDir) ? null : Path.GetFullPath(projectDir.Trim('"')); !string.IsNullOrEmpty(d); d = Path.GetDirectoryName(d))
                    if (File.Exists(Path.Combine(d, "DataStructures-CS.sln"))) { root = d; break; }
                if (root == null) root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "DataStructures-CS");
                var psi = new ProcessStartInfo(java) { UseShellExecute = false, CreateNoWindow = true };
                var cp = new List<string>();
                string main;
                if (mode == "bank" || mode == "question" || mode == "teacher")
                {
                    // מאגר שאלות (גרסת המעבדה): dsviz-bank-vs.jar שליד ההתקנה, לפני dsviz.jar (יש בו חלקים עדכניים יותר)
                    string bank = Path.Combine(install, "lab", "dsviz-bank-vs.jar");
                    if (!File.Exists(bank)) bank = Path.Combine(install, "bank", "dsviz-bank-vs.jar");   // ההתקנה שמה אותו גם כאן
                    if (!File.Exists(bank)) { Console.Error.WriteLine("DSViz: מאגר השאלות לא מותקן"); return 0; }
                    cp.Add(bank);
                    cp.Add(jar);
                    main = "il.lamerhav.dsviz.BankVs";
                }
                else
                {
                    cp.Add(jar);
                    main = "il.lamerhav.dsviz.cs.CsTool";
                }
                var toolArgs = mode == "teacher" ? new List<string> { mode } : new List<string> { mode, root };   // עמדת הניהול — בלי תיקייה
                // "הצעה לפתרון" מהמנורה שליד הפעולה בעורך: --file קובץ --method פעולה --params מספר-פרמטרים (החלון נפתח ממוקד בה)
                if (mode == "solution") toolArgs.AddRange(extra);
                // שם משתמש / פרויקט בעברית: classpath יחסי והנתיבים בסביבה — לא בשורת הפקודה של java (SafeJava)
                SafeJava.Fill(psi, new string[0], cp, main, toolArgs);
                Process.Start(psi);
            }
            catch (Exception e)
            {
                Console.Error.WriteLine("DSViz: " + e.Message);
            }
            return 0;
        }

        /// <summary>השם המלא של המחלקה בקובץ שיש בה static Main (או null)</summary>
        /// <summary>Main כתובה בקובץ אבל לא נחשבת פעולת Main — למה (ובאיזו שורה). null: באמת אין Main בקובץ</summary>
        internal static UserError WhyNoMain(SyntaxTree tree, string fileName)
        {
            string nl = Environment.NewLine;
            int Line(SyntaxNode n) => tree.GetLineSpan(n.Span).StartLinePosition.Line + 1;
            var root = tree.GetRoot();
            // חסרה } לפני Main: Main נבלעת בתוך הפעולה שלפניה (פעולה מקומית) — הטעות הנפוצה ביותר
            var local = root.DescendantNodes().OfType<LocalFunctionStatementSyntax>().FirstOrDefault(f => f.Identifier.Text == "Main");
            if (local != null)
            {
                SyntaxNode outer = local.Parent;
                while (outer != null && !(outer is BaseMethodDeclarationSyntax) && !(outer is LocalFunctionStatementSyntax)
                       && !(outer is AccessorDeclarationSyntax) && !(outer is GlobalStatementSyntax)) outer = outer.Parent;
                string name = outer is MethodDeclarationSyntax md ? md.Identifier.Text
                    : outer is ConstructorDeclarationSyntax cd ? cd.Identifier.Text
                    : outer is LocalFunctionStatementSyntax lf ? lf.Identifier.Text
                    : outer is AccessorDeclarationSyntax ad && ad.Parent?.Parent is PropertyDeclarationSyntax pd ? pd.Identifier.Text : null;
                if (name != null && !(outer is GlobalStatementSyntax))
                {
                    var err = new UserError("בקובץ " + fileName + " הפעולה Main (שורה " + Line(local) + ") נמצאת בתוך הפעולה " + name + " (שורה " + Line(outer) + ")," + nl
                        + "ולכן היא לא נחשבת פעולת Main של התוכנית. כנראה חסרה סוגרת } ב-" + name + ": בסוף הפעולה, או של if / while / for בתוכה." + nl
                        + "לכל { צריכה להיות } משלה. מוסיפים את ה-} החסרה ומריצים שוב.", tree.FilePath, Line(local));
                    // איזה בלוק לא נסגר — לפי ההזחה (ה-if שבתוך הפעולה, או הפעולה עצמה)
                    BraceCheck.Guess guess = BraceCheck.Find(tree);
                    err.RefLine = guess != null && !guess.Extra ? guess.Line : Line(outer);
                    err.RefLabel = "כאן נפתח " + (guess != null && !guess.Extra && guess.What != null ? guess.What : "הפעולה " + name) + " — ה-} שסוגרת חסרה";
                    return err;
                }
            }
            // Main בלי static
            var inst = root.DescendantNodes().OfType<MethodDeclarationSyntax>().FirstOrDefault(m => m.Identifier.Text == "Main" && !m.Modifiers.Any(SyntaxKind.StaticKeyword));
            if (inst != null)
                return new UserError("בקובץ " + fileName + " בפעולה Main (שורה " + Line(inst) + ") חסרה המילה static, ולכן היא לא נחשבת פעולת Main של התוכנית." + nl
                    + "כותבים: static void Main(string[] args) — כמו בתבנית.", tree.FilePath, tree.GetLineSpan(inst.Identifier.Span).StartLinePosition.Line + 1);
            // Main בתוך הערה (/* ... */ או //)
            var rx = new System.Text.RegularExpressions.Regex(@"\bvoid\s+Main\s*\(");
            var comment = root.DescendantTrivia().FirstOrDefault(t => (t.IsKind(SyntaxKind.MultiLineCommentTrivia) || t.IsKind(SyntaxKind.SingleLineCommentTrivia)
                || t.IsKind(SyntaxKind.MultiLineDocumentationCommentTrivia) || t.IsKind(SyntaxKind.SingleLineDocumentationCommentTrivia)) && rx.IsMatch(t.ToFullString()));
            if (comment != default(SyntaxTrivia))
            {
                var text = comment.ToFullString();
                int at = rx.Match(text).Index;
                int line = tree.GetLineSpan(new Microsoft.CodeAnalysis.Text.TextSpan(comment.SpanStart + at, 0)).StartLinePosition.Line + 1;
                return new UserError("בקובץ " + fileName + " הפעולה Main (שורה " + line + ") נמצאת בתוך הערה (" + (comment.IsKind(SyntaxKind.MultiLineCommentTrivia) ? "בין /* ל-*/" : "אחרי //") + ")," + nl
                    + "ולכן היא לא חלק מהתוכנית. מוציאים אותה מההערה ומריצים שוב.", tree.FilePath, line);
            }
            return null;
        }

        static string MainTypeIn(SyntaxTree tree)
        {
            foreach (var m in tree.GetRoot().DescendantNodes().OfType<MethodDeclarationSyntax>())
            {
                if (m.Identifier.Text != "Main" || !m.Modifiers.Any(SyntaxKind.StaticKeyword)) continue;
                var names = new List<string>();
                for (SyntaxNode n = m.Parent; n != null; n = n.Parent)
                {
                    if (n is BaseTypeDeclarationSyntax t) names.Insert(0, t.Identifier.Text);
                    else if (n is BaseNamespaceDeclarationSyntax ns) names.Insert(0, ns.Name.ToString());
                }
                if (names.Count > 0) return string.Join(".", names);
            }
            return null;
        }

        /// <summary>הסבר בעברית לשגיאות שקורות כשמריצים פרויקט רגיל של Visual Studio</summary>
        static IEnumerable<string> Hints(List<Diagnostic> errors, ProjectInfo project)
        {
            var ids = new HashSet<string>(errors.Select(e => e.Id));
            if (ids.Contains("CS0017"))
                yield return "← בפרויקט יש יותר מפעולת Main אחת. מריצים את הקובץ שרוצים: dsviz-cs \"<הקובץ>.cs\" — ירוץ ה-Main שבו (ושאר הקבצים בפרויקט נכללים).";
            if (errors.Any(e => e.Id == "CS0104" && e.GetMessage().Contains("Unit4.CollectionsLib") && e.GetMessage().Contains("System.Collections.Generic")))
                yield return "← Stack / Queue קיימים גם ב-‎.NET (System.Collections.Generic) וגם בספרייה. מוחקים את השורה using System.Collections.Generic; מראש הקובץ"
                    + " (אותה שגיאה מופיעה גם ב-Visual Studio). אם צריך גם List — כותבים בשם המלא: System.Collections.Generic.List<int>.";
            // מחלקה של התלמיד/ה באותו שם כמו סוג של Unit4 (Stack, Queue, Node...) ב-namespace אחר שיש עליו using
            var mine = errors.Where(e => e.Id == "CS0104" && e.GetMessage().Contains("Unit4.CollectionsLib") && !e.GetMessage().Contains("System.Collections.Generic"))
                .Select(e => System.Text.RegularExpressions.Regex.Match(e.GetMessage(), "'([^']+)'[^']*'([^']+)'[^']*'([^']+)'"))
                .Where(m => m.Success).Select(m => new { Name = m.Groups[1].Value.Replace("<>", ""), Other = m.Groups[2].Value.StartsWith("Unit4.") ? m.Groups[3].Value : m.Groups[2].Value })
                .GroupBy(x => x.Name).Select(g => g.First()).ToList();
            foreach (var m in mine)
                yield return "← השם " + m.Name + " קיים גם בספרייה (Unit4.CollectionsLib." + m.Name + ") וגם בקוד שלכם (" + m.Other.Replace("<T>", "") + ")."
                    + " משנים את השם של המחלקה שלכם (למשל My" + m.Name + "), או כותבים בשם המלא. אותה שגיאה מופיעה גם ב-Visual Studio.";
            if (errors.Any(e => e.Id == "CS0103" && e.GetMessage().Contains("'Console'")))
                yield return "← חסרה בראש הקובץ השורה: using System;";
            if (ids.Contains("CS0246") && errors.Any(e => e.GetMessage().Contains("'Unit4'")))
                yield return "← הספרייה נקראת Unit4.CollectionsLib: בראש הקובץ — using Unit4.CollectionsLib;";
        }

        /// <summary>
        /// שגיאות שנובעות מכך שבספרייה של DSViz (Unit4.CollectionsLib) אין חבר שהקוד משתמש בו: פעולה / מאפיין שאין בסוג של הספרייה
        /// (CS1061, CS0117), או בנאי / פעולה עם מספר פרמטרים אחר (CS1729, CS1501, CS7036). ההרצה הוויזואלית מקמפלת תמיד מול הספרייה של
        /// DSViz — גם כשהפרויקט מפנה לספרייה של בית הספר (Unit4) — ולכן קוד שמשתמש בחבר שקיים רק שם נבנה בהרצה הרגילה ולא כאן.
        /// לכל שגיאה כזו: הסבר בעברית — מה חסר, ומה יש בסוג הזה בספרייה של DSViz.
        /// </summary>
        static List<string> LibraryGaps(List<Diagnostic> errors, Compilation comp, ProjectInfo project, out int covered)
        {
            var lines = new List<string>();
            covered = 0;   // כמה מהשגיאות הן מהסוג הזה (גם כשההסבר עליהן כבר נכתב)
            var seen = new HashSet<string>();
            foreach (Diagnostic e in errors)
            {
                // סוג שאין בספרייה של DSViz (למשל BinTreeNode של גרסה ישנה), בפרויקט שמפנה לספרייה של בית הספר
                if (e.Id == "CS0246" && project.SchoolLib != null)
                {
                    var tm = System.Text.RegularExpressions.Regex.Match(e.GetMessage(), "'([^']+)'");
                    string tn = tm.Success ? tm.Groups[1].Value.Replace("<>", "") : "?";
                    covered++;
                    if (seen.Add(tn))
                        lines.Add("← הסוג '" + tn + "' לא קיים בספרייה של DSViz (Unit4.CollectionsLib). אם הוא מהספרייה שהפרויקט מפנה אליה (" + project.SchoolLib
                            + ") — ההרצה הרגילה בונה איתה ועובדת כרגיל, אבל ההרצה הוויזואלית משתמשת תמיד בספרייה של DSViz (Node, BinNode, Stack, Queue).");
                    continue;
                }
                if (e.Id != "CS1061" && e.Id != "CS0117" && e.Id != "CS1729" && e.Id != "CS1501" && e.Id != "CS7036") continue;
                if (!e.Location.IsInSource) continue;
                INamedTypeSymbol type = null;
                string member = null;
                try
                {
                    SyntaxTree tree = e.Location.SourceTree;
                    SemanticModel model = comp.GetSemanticModel(tree);
                    SyntaxNode node = tree.GetRoot().FindNode(e.Location.SourceSpan, getInnermostNodeForTie: true);
                    for (SyntaxNode n = node; n != null && type == null; n = n.Parent)
                    {
                        if (n is MemberAccessExpressionSyntax ma)
                        {
                            type = model.GetTypeInfo(ma.Expression).Type as INamedTypeSymbol ?? model.GetSymbolInfo(ma.Expression).Symbol as INamedTypeSymbol;
                            member = ma.Name.Identifier.ValueText;
                        }
                        else if (n is ObjectCreationExpressionSyntax oc)
                        {
                            type = model.GetTypeInfo(oc).Type as INamedTypeSymbol;
                            member = "new " + (type == null ? "" : type.Name) + "(" + (oc.ArgumentList == null ? 0 : oc.ArgumentList.Arguments.Count) + " פרמטרים)";
                        }
                        else if (n is StatementSyntax) break;
                    }
                }
                catch (Exception) { }
                if (type == null || type.ContainingNamespace == null || type.ContainingNamespace.ToDisplayString() != "Unit4.CollectionsLib") continue;
                if (type.ContainingAssembly == null || type.ContainingAssembly.Name != "Unit4.CollectionsLib") continue;
                covered++;
                string typeName = type.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat);
                if (!seen.Add(typeName + "." + member)) continue;
                var have = type.GetMembers().OfType<IMethodSymbol>()
                    .Where(m => m.DeclaredAccessibility == Accessibility.Public && m.MethodKind == MethodKind.Ordinary && !m.IsStatic && m.Name != "ToString" && m.Name != "Equals" && m.Name != "GetHashCode")
                    .Select(m => m.Name).Distinct().ToList();
                string where = project.SchoolLib != null
                    ? " הוא כנראה קיים בספרייה שהפרויקט מפנה אליה (" + project.SchoolLib + ") — ההרצה הרגילה בונה איתה ועובדת כרגיל, אבל ההרצה הוויזואלית משתמשת תמיד בספרייה של DSViz."
                    : "";
                lines.Add("← ב-" + typeName + " של הספרייה של DSViz (Unit4.CollectionsLib) אין '" + member + "'." + where
                    + (have.Count > 0 ? " יש בה: " + string.Join(", ", have) + "." : ""));
            }
            return lines;
        }

        static int RunProgram(MethodInfo entry, string[] args)
        {
            try
            {
                object r = entry.Invoke(null, entry.GetParameters().Length == 0 ? null : new object[] { args });
                var task = r as System.Threading.Tasks.Task;
                if (task != null) task.GetAwaiter().GetResult();
                return r is int ? (int)r : 0;
            }
            catch (TargetInvocationException e)
            {
                Recorder.Fault(e.InnerException);
                Console.Error.WriteLine("Unhandled exception. " + e.InnerException);
                return 1;
            }
        }

        static string Format(Diagnostic d)
        {
            var span = d.Location.GetLineSpan();
            string where = d.Location.IsInSource
                ? Path.GetFileName(span.Path) + "(" + (span.StartLinePosition.Line + 1) + "," + (span.StartLinePosition.Character + 1) + ")"
                : "";
            return where + ": error " + d.Id + ": " + d.GetMessage();
        }

        static List<MetadataReference> MetadataReferences()
        {
            var paths = ((string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")).Split(Path.PathSeparator);
            var list = new List<MetadataReference>();
            foreach (string p in paths)
            {
                string name = Path.GetFileName(p);
                // לא מוסיפים את ה-Roslyn וה-runner עצמם (הספרייה Unit4.CollectionsLib כן נשארת)
                if (name.StartsWith("Microsoft.CodeAnalysis") || name == "dsviz-cs.dll") continue;
                list.Add(MetadataReference.CreateFromFile(p));
            }
            return list;
        }
    }

    /// <summary>מעתיק כל הדפסה גם לקונסול וגם להקלטה</summary>
    internal sealed class TeeWriter : TextWriter
    {
        readonly TextWriter original;
        public TeeWriter(TextWriter original) { this.original = original; }
        public override Encoding Encoding { get { return original.Encoding; } }
        public override void Write(char value) { original.Write(value); Recorder.OnOutput(value.ToString()); }
        public override void Write(string value) { original.Write(value); if (value != null) Recorder.OnOutput(value); }
        public override void Write(char[] buffer, int index, int count)
        {
            original.Write(buffer, index, count);
            Recorder.OnOutput(new string(buffer, index, count));
        }
        public override void WriteLine(string value) { original.WriteLine(value); Recorder.OnOutput((value ?? "") + "\n"); }
        public override void WriteLine() { original.WriteLine(); Recorder.OnOutput("\n"); }
        public override void Flush() { original.Flush(); }
    }

    internal static class SourceReader
    {
        /// <summary>UTF-8 (עם או בלי BOM), ואם זה לא UTF-8 תקין — windows-1255 (עברית ישנה)</summary>
        public static string Read(string path)
        {
            byte[] b = File.ReadAllBytes(path);
            try
            {
                string t = new UTF8Encoding(false, true).GetString(b);
                return t.Length > 0 && t[0] == '﻿' ? t.Substring(1) : t;
            }
            catch (Exception)
            {
                try { return Encoding.GetEncoding(1255).GetString(b); }
                catch (Exception) { return Encoding.UTF8.GetString(b); }
            }
        }
    }

    /// <summary>שגיאה של מי שמריץ (נתיב שלא קיים וכו') — מודפסת כמו שהיא, בעברית, בלי שם של חריגה</summary>
    internal sealed class UserError : Exception
    {
        /// <summary>המקום בקוד שההודעה מדברת עליו (לחלון "שגיאות בקוד"): הקובץ, השורה (מ-1; 0 — כל הקובץ), ושורה קשורה</summary>
        public string File, RefLabel;
        public int Line, RefLine;
        public UserError(string message) : base(message) { }
        public UserError(string message, string file, int line) : base(message) { File = file; Line = line; }
        public UserError(string file, int line, string message) : base(message) { File = file; Line = line; }
    }

    internal sealed class ProjectInfo
    {
        public string Name, Dir;
        public List<string> Files = new List<string>();
        public bool ImplicitUsings, AllowUnsafe;
        public string StartFile;       // הקובץ שביקשו להריץ (כשהוא חלק מפרויקט) — ה-Main שבו
        public string StartupObject;   // <StartupObject> מה-csproj
        public string Csproj;          // קובץ הפרויקט (או null)
        public bool SdkStyle;          // פרויקט ‎.NET חדש (<Project Sdk=...>) — יש לו launchSettings.json
        public LanguageVersion LangVersion = LanguageVersion.Latest;
        /// <summary>
        /// הספרייה של בית הספר שהפרויקט מפנה אליה (assembly ששמו מתחיל ב-Unit4 ואינו Unit4.CollectionsLib של DSViz — Reference / HintPath,
        /// או ProjectReference לפרויקט שה-AssemblyName שלו כזה), או null. ההרצה הוויזואלית לא משתמשת בה — רק מסבירה כשחסר משהו בספרייה של DSViz
        /// </summary>
        public string SchoolLib;
        /// <summary>הנתיב המלא של ה-DLL של בית הספר (מ-HintPath), אם הוא קיים במחשב — ממנו יודעים אילו namespaces יש בו (SchoolUsings)</summary>
        public string SchoolLibPath;

        /// <summary>
        /// הנתיב שביקשו להריץ, מנורמל: בלי מרכאות / רווחים בקצוות, נתיב מלא. קובץ שאינו .cs / .csproj (למשל .sln) — התיקייה שלו.
        /// נתיב שלא קיים — UserError עם הסבר בעברית (ולא חריגה של .NET מתוך Directory.EnumerateFiles).
        /// </summary>
        internal static string ResolveTarget(string target)
        {
            string t = (target ?? "").Trim().Trim('"').Trim();
            string full = null;
            if (t.Length > 0)
            {
                try { full = Path.GetFullPath(t); } catch (Exception) { }
            }
            if (full != null && File.Exists(full))
            {
                if (full.EndsWith(".cs", StringComparison.OrdinalIgnoreCase) || full.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase)) return full;
                return Path.GetDirectoryName(full);
            }
            if (full != null && Directory.Exists(full))
            {
                // C:\dir\ — בלי הלוכסן בסוף (GetFullPath כבר הוריד את ה-"." של C:\dir\.); השם של הפרויקט נלקח מהתיקייה
                string root = Path.GetPathRoot(full) ?? "";
                return full.Length > root.Length ? Path.TrimEndingDirectorySeparator(full) : full;
            }
            throw new UserError("הרצה ויזואלית: לא נמצאו תיקייה או קובץ בשם \"" + (t.Length > 0 ? t : target) + "\"." + Environment.NewLine
                + "ב-Visual Studio: בקובץ Properties\\launchSettings.json של הפרויקט, בפרופיל \"הרצה ויזואלית\", צריך להיות:" + Environment.NewLine
                + "    \"commandLineArgs\": \"\\\"$(ProjectDir).\\\"\"," + Environment.NewLine
                + "משורת הפקודה: dsviz-cs <תיקיית פרויקט | קובץ .csproj | קובץ .cs>");
        }

        public static ProjectInfo Load(string target)
        {
            target = ResolveTarget(target);
            var p = new ProjectInfo();
            string csproj = null;
            if (File.Exists(target) && target.EndsWith(".cs", StringComparison.OrdinalIgnoreCase))
            {
                // קובץ בתוך פרויקט (למשל מ-Visual Studio): כל הפרויקט עם ההגדרות שלו, ומריצים את ה-Main שבקובץ
                string owner = FindProject(Path.GetDirectoryName(Path.GetFullPath(target)));
                if (owner != null)
                {
                    ProjectInfo whole = Load(owner);
                    whole.StartFile = Path.GetFullPath(target);
                    if (!whole.Files.Any(f => string.Equals(f, whole.StartFile, StringComparison.OrdinalIgnoreCase))) whole.Files.Add(whole.StartFile);
                    return whole;
                }
                p.Dir = Path.GetDirectoryName(Path.GetFullPath(target));
                p.Name = Path.GetFileName(target);
                p.Files.Add(Path.GetFullPath(target));
                return p;
            }
            if (File.Exists(target) && target.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase)) csproj = Path.GetFullPath(target);
            else if (Directory.Exists(target))
                csproj = Directory.GetFiles(target, "*.csproj").FirstOrDefault();
            p.Dir = csproj != null ? Path.GetDirectoryName(csproj) : Path.GetFullPath(target);
            p.Name = csproj != null ? Path.GetFileNameWithoutExtension(csproj) : Path.GetFileName(p.Dir.TrimEnd(Path.DirectorySeparatorChar));
            if (csproj != null)
            {
                try
                {
                    XDocument x = XDocument.Load(csproj);
                    p.Csproj = csproj;
                    p.SdkStyle = x.Root != null && x.Root.Attribute("Sdk") != null;
                    string V(string n) { return x.Descendants().Where(e => e.Name.LocalName == n).Select(e => e.Value.Trim()).FirstOrDefault(); }
                    string iu = V("ImplicitUsings"), un = V("AllowUnsafeBlocks"), lv = V("LangVersion"), so = V("StartupObject");
                    if (!string.IsNullOrEmpty(so)) p.StartupObject = so;
                    p.ImplicitUsings = iu != null && (iu.Equals("enable", StringComparison.OrdinalIgnoreCase) || iu.Equals("true", StringComparison.OrdinalIgnoreCase));
                    p.AllowUnsafe = un != null && un.Equals("true", StringComparison.OrdinalIgnoreCase);
                    LanguageVersion parsed;
                    if (lv != null && LanguageVersionFacts.TryParse(lv, out parsed)) p.LangVersion = parsed;
                    // פרויקט שמגדיר גרסת שפה ישנה (LangVersion 7.3 — ברירת המחדל של ‎.NET Framework, שפרויקט קלאסי כותב לעיתים במפורש):
                    // ההרצה הוויזואלית מוסיפה קובץ global using משלה (C# 10), ובגרסה ישנה הוא לא מתקמפל (CS8773) — "ההרצה לא התחילה"
                    // בלי שהתלמיד עשה משהו לא נכון. קוד שנכתב לגרסה ישנה מתקמפל גם בחדשה; את גרסת השפה של הפרויקט אוכפת הבנייה הרגילה
                    if (p.LangVersion.MapSpecifiedToEffectiveVersion() < LanguageVersion.CSharp10) p.LangVersion = LanguageVersion.Latest;
                    p.SchoolLib = SchoolLibrary(x, csproj, out p.SchoolLibPath);
                }
                catch (Exception) { }
            }
            string[] skip = { "bin", "obj", "node_modules" };
            // IgnoreInaccessible: תיקייה בלי הרשאה בתוך הפרויקט (למשל פרויקט שנמצא ישר ב"מסמכים") לא עוצרת את ההרצה
            var walk = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = 0 };
            foreach (string f in Directory.EnumerateFiles(p.Dir, "*.cs", walk))
            {
                if (!f.EndsWith(".cs", StringComparison.OrdinalIgnoreCase)) continue;
                string rel = f.Substring(p.Dir.Length).TrimStart(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                string[] parts = rel.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                if (parts.Take(parts.Length - 1).Any(d => skip.Contains(d) || d.StartsWith("."))) continue;
                if (f.EndsWith(".g.cs") || f.EndsWith(".designer.cs", StringComparison.OrdinalIgnoreCase) || f.EndsWith("AssemblyInfo.cs")) continue;
                p.Files.Add(f);
            }
            p.Files.Sort(StringComparer.OrdinalIgnoreCase);
            return p;
        }

        /// <summary>שם ה-assembly של הספרייה של בית הספר שהפרויקט מפנה אליה (ראו SchoolLib), או null</summary>
        static string SchoolLibrary(XDocument x, string csproj, out string path)
        {
            path = null;
            bool School(string n) { return n != null && n.StartsWith("Unit4", StringComparison.OrdinalIgnoreCase) && !n.Equals("Unit4.CollectionsLib", StringComparison.OrdinalIgnoreCase); }
            foreach (XElement e in x.Descendants().Where(e => e.Name.LocalName == "Reference"))
            {
                string inc = ((string)e.Attribute("Include") ?? "").Split(',')[0].Trim();
                string hint = e.Elements().Where(h => h.Name.LocalName == "HintPath").Select(h => h.Value.Trim()).FirstOrDefault();
                string file = hint == null ? null : Path.GetFileNameWithoutExtension(hint.Replace('\\', '/').Split('/').Last());
                if (School(inc) || School(file))
                {
                    if (hint != null)
                    {
                        try
                        {
                            string full = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(csproj), hint.Replace('\\', Path.DirectorySeparatorChar)));
                            if (File.Exists(full)) path = full;
                        }
                        catch (Exception) { }
                    }
                    return School(inc) ? inc : file;
                }
            }
            foreach (XElement e in x.Descendants().Where(e => e.Name.LocalName == "ProjectReference"))
            {
                try
                {
                    string inc = ((string)e.Attribute("Include") ?? "").Replace('\\', Path.DirectorySeparatorChar);
                    string other = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(csproj), inc));
                    string name = Path.GetFileNameWithoutExtension(other);
                    if (File.Exists(other))
                    {
                        string an = XDocument.Load(other).Descendants().Where(a => a.Name.LocalName == "AssemblyName").Select(a => a.Value.Trim()).FirstOrDefault();
                        if (!string.IsNullOrEmpty(an)) name = an;
                    }
                    if (School(name)) return name;
                }
                catch (Exception) { }
            }
            return null;
        }

        /// <summary>הפרויקט (.csproj) שהתיקייה שייכת אליו — בתיקייה עצמה או עד 4 תיקיות למעלה</summary>
        static string FindProject(string dir)
        {
            for (int i = 0; dir != null && i < 5; i++, dir = Path.GetDirectoryName(dir))
            {
                string[] found;
                try { found = Directory.GetFiles(dir, "*.csproj"); }
                catch (Exception) { return null; }
                if (found.Length == 1) return found[0];
                if (found.Length > 1) return null;   // כמה פרויקטים באותה תיקייה — רק הקובץ
            }
            return null;
        }

        /// <summary>
        /// רק קריאת ה-csproj של תיקייה (Dir, Csproj, SdkStyle) — בלי לסרוק את כל קבצי ה-.cs שבפרויקט.
        /// בשביל --ensure-profile (DSViz.targets): רץ בכל פתיחה/בנייה של פרויקט ב-Visual Studio, וצריך להיות מהיר.
        /// </summary>
        public static ProjectInfo LoadProjectOnly(string dir)
        {
            var p = new ProjectInfo { Dir = ResolveTarget(dir) };
            if (File.Exists(p.Dir)) p.Dir = Path.GetDirectoryName(p.Dir);   // נתנו קובץ .csproj / .cs — התיקייה שלו
            string csproj = null;
            try { csproj = Directory.GetFiles(p.Dir, "*.csproj").FirstOrDefault(); } catch (Exception) { }
            if (csproj == null) return p;
            p.Csproj = csproj;
            p.Name = Path.GetFileNameWithoutExtension(csproj);
            try
            {
                XDocument x = XDocument.Load(csproj);
                p.SdkStyle = x.Root != null && x.Root.Attribute("Sdk") != null;
            }
            catch (Exception) { }
            return p;
        }
    }

    /// <summary>
    /// "top-level statements" (תבנית חדשה של Visual Studio: הקוד ישר בקובץ, בלי class ו-Main) — עוטפים ב-Main רגיל,
    /// והפעולות שכתובות אחרי הקוד הופכות לפעולות של המחלקה. בלי לשנות את מספרי השורות (מוסיפים רק בתוך שורות קיימות),
    /// כך שההרצה הוויזואלית עוקבת אחרי הקוד והפעולות שורה-שורה כמו בכל תוכנית.
    /// </summary>
    internal static class TopLevel
    {
        public static string Wrap(SyntaxTree tree)
        {
            if (!(tree.GetRoot() is CompilationUnitSyntax root)) return null;
            var globals = root.Members.OfType<GlobalStatementSyntax>().ToList();
            if (globals.Count == 0) return null;
            var funcs = globals.Where(g => g.Statement is LocalFunctionStatementSyntax).ToList();
            var stmts = globals.Where(g => !(g.Statement is LocalFunctionStatementSyntax)).ToList();
            if (stmts.Count == 0) return null;
            // רק כשהפעולות אחרי הקוד (כך בדרך כלל) — אחרת אי אפשר בלי להזיז שורות
            if (funcs.Count > 0 && funcs.Min(g => g.SpanStart) < stmts.Max(g => g.Span.End)) return null;
            bool isAsync = stmts.Any(g => Body(g).OfType<AwaitExpressionSyntax>().Any());
            bool returnsInt = stmts.Any(g => Body(g).OfType<ReturnStatementSyntax>().Any(r => r.Expression != null));
            string sig = "static " + (isAsync ? "async System.Threading.Tasks.Task" + (returnsInt ? "<int>" : "") : returnsInt ? "int" : "void")
                + " Main(string[] args) { ";
            string text = tree.GetText().ToString();
            var inserts = new List<KeyValuePair<int, string>>();
            inserts.Add(new KeyValuePair<int, string>(stmts[0].SpanStart, "partial class Program { " + sig));
            inserts.Add(new KeyValuePair<int, string>(stmts[stmts.Count - 1].Span.End, " }"));
            foreach (var g in funcs)
            {
                var lf = (LocalFunctionStatementSyntax)g.Statement;
                if (!lf.Modifiers.Any(SyntaxKind.StaticKeyword)) inserts.Add(new KeyValuePair<int, string>(g.SpanStart, "static "));
            }
            inserts.Add(new KeyValuePair<int, string>(globals[globals.Count - 1].Span.End, " }"));
            var b = new StringBuilder(text);
            foreach (var ins in inserts.OrderByDescending(i => i.Key)) b.Insert(ins.Key, ins.Value);
            return b.ToString();
        }

        /// <summary>הצמתים של משפט — בלי מה שבתוך למדות ופעולות מקומיות (שם return / await שייכים להן)</summary>
        static IEnumerable<SyntaxNode> Body(GlobalStatementSyntax g)
        {
            return g.DescendantNodes(n => !(n is LambdaExpressionSyntax) && !(n is AnonymousMethodExpressionSyntax) && !(n is LocalFunctionStatementSyntax));
        }
    }

    /// <summary>פרופיל "הרצה ויזואלית" ב-Properties\launchSettings.json של פרויקט — כמו בפרויקטים של התבנית</summary>
    internal static class LaunchProfile
    {
        const string Name = "הרצה ויזואלית";
        /// <summary>הנקודה בסוף: ProjectDir נגמר בלוכסן, ו-"...\" לפני מרכאה סוגרת נקרא ב-Windows כמרכאה בתוך הנתיב</summary>
        internal const string Args = "\"$(ProjectDir).\"";
        internal const string OldArgs = "\"$(ProjectDir)\"";

        /// <summary>
        /// commandLineArgs מתוקן לפרופיל קיים, או null אם אין מה לתקן. הצורות הישנות: "$(ProjectDir)" (ב-Windows הנתיב מגיע
        /// עם מרכאה בסוף, וכל מה שאחריו נבלע לאותו ארגומנט) ו-$(ProjectDir) בלי מרכאות (נשבר בנתיב עם רווחים). מה שבא אחריהן נשמר.
        /// </summary>
        internal static string Migrate(string args)
        {
            if (args == null) return null;
            string t = args.TrimStart();
            foreach (string old in new[] { OldArgs, "$(ProjectDir)" })
            {
                if (!t.StartsWith(old, StringComparison.Ordinal)) continue;
                string rest = t.Substring(old.Length);
                if (rest.Length > 0 && rest[0] != ' ' && rest[0] != '\t') continue;   // למשל "$(ProjectDir)." — כבר תקין
                return Args + rest;
            }
            return null;
        }

        static void Write(string file, System.Text.Json.Nodes.JsonNode root)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllText(file, root.ToJsonString(new System.Text.Json.JsonSerializerOptions
            {
                WriteIndented = true,
                Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
            }), new UTF8Encoding(false));
        }

        /// <summary>כפתורי הכלים בתוך Visual Studio (Windows): שם הפרופיל ← מצב של CsTool</summary>
        static readonly KeyValuePair<string, string>[] Tools =
        {
            new KeyValuePair<string, string>("תרגיל חדש", "new"),
            new KeyValuePair<string, string>("הוספת מבנה נתונים", "insert"),
            new KeyValuePair<string, string>("שליחת תרגיל", "submit"),
        };

        static string RunnerPath()
        {
            return OperatingSystem.IsWindows() || string.IsNullOrEmpty(Environment.ProcessPath) || Path.GetFileName(Environment.ProcessPath) != "dsviz-cs"
                ? "%LOCALAPPDATA%\\DSViz\\cs\\dsviz-cs.exe" : Environment.ProcessPath;
        }

        /// <summary>מוסיף את פרופילי הכלים החסרים. true — נוסף משהו</summary>
        static bool AddTools(System.Text.Json.Nodes.JsonObject profiles)
        {
            if (!OperatingSystem.IsWindows()) return false;   // החלונות האלה מותקנים רק ב-Windows
            bool added = false;
            foreach (var t in Tools)
            {
                if (profiles.ContainsKey(t.Key)) continue;
                profiles.Add(t.Key, new System.Text.Json.Nodes.JsonObject
                {
                    ["commandName"] = "Executable",
                    ["executablePath"] = RunnerPath(),
                    ["commandLineArgs"] = "--tool " + t.Value + " " + Args,
                    ["workingDirectory"] = "$(ProjectDir)"
                });
                added = true;
            }
            return added;
        }

        const string NormalName = "הרצה רגילה";

        static string Command(System.Text.Json.Nodes.JsonNode profile)
        {
            try { return profile?["commandName"] is System.Text.Json.Nodes.JsonValue v && v.TryGetValue(out string s) ? s : null; }
            catch (Exception) { return null; }
        }

        /// <summary>
        /// ההרצה הרגילה ראשונה: ב-Visual Studio הפרופיל הראשון בקובץ הוא ברירת המחדל של הכפתור הירוק / F5 / Ctrl+F5 — והם צריכים להריץ
        /// כרגיל (קונסול), בדיוק כמו בלי DSViz. בקבצים שנוצרו בגרסאות ישנות "הרצה ויזואלית" הייתה ראשונה: מעבירים את ההרצה הרגילה
        /// (פרופיל commandName=Project) לראש הרשימה, ואם אין כזו — מוסיפים "הרצה רגילה". רק כשהפרופיל הראשון הוא שלנו; קובץ שהפרופיל
        /// הראשון בו הוא של המשתמש — הסדר נשאר. (מי שבחר "הרצה ויזואלית" בתפריט שליד הכפתור: הבחירה שמורה ב-‎.csproj.user‎ ונשארת.)
        /// </summary>
        internal static bool NormalFirst(System.Text.Json.Nodes.JsonObject profiles)
        {
            var keys = profiles.Select(kv => kv.Key).ToList();
            if (keys.Count == 0) return false;
            if (keys[0] != Name && !Tools.Any(t => t.Key == keys[0])) return false;
            string normal = keys.FirstOrDefault(k => Command(profiles[k]) == "Project");
            var all = new List<KeyValuePair<string, System.Text.Json.Nodes.JsonNode>>();
            foreach (string k in keys)
            {
                System.Text.Json.Nodes.JsonNode node = profiles[k];
                profiles.Remove(k);   // מנתק את הצומת — אפשר להוסיף אותו שוב במקום אחר
                all.Add(new KeyValuePair<string, System.Text.Json.Nodes.JsonNode>(k, node));
            }
            if (normal == null) profiles.Add(NormalName, new System.Text.Json.Nodes.JsonObject { ["commandName"] = "Project" });
            else profiles.Add(normal, all.First(kv => kv.Key == normal).Value);
            foreach (var kv in all) if (kv.Key != normal) profiles.Add(kv.Key, kv.Value);
            return true;
        }

        public static bool Ensure(ProjectInfo p)
        {
            if (p.Csproj == null || !p.SdkStyle) return false;
            try
            {
                string file = Path.Combine(p.Dir, "Properties", "launchSettings.json");
                var root = File.Exists(file)
                    ? System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(file), null,
                        new System.Text.Json.JsonDocumentOptions { CommentHandling = System.Text.Json.JsonCommentHandling.Skip, AllowTrailingCommas = true }) as System.Text.Json.Nodes.JsonObject
                    : new System.Text.Json.Nodes.JsonObject();
                if (root == null) return false;
                var profiles = root["profiles"] as System.Text.Json.Nodes.JsonObject;
                if (profiles == null) { profiles = new System.Text.Json.Nodes.JsonObject(); root["profiles"] = profiles; }
                bool changed = false;
                if (profiles.ContainsKey(Name))
                {
                    // פרופיל מגרסה ישנה: "$(ProjectDir)" — הנתיב הגיע עם מרכאה בסוף. מתקנים אותו במקום, בלי לגעת בשאר
                    var old = profiles[Name] as System.Text.Json.Nodes.JsonObject;
                    string fixedArgs = old == null ? null : Migrate(old["commandLineArgs"] is System.Text.Json.Nodes.JsonValue v && v.TryGetValue(out string s) ? s : null);
                    if (fixedArgs != null) { old["commandLineArgs"] = fixedArgs; changed = true; }
                }
                else
                {
                    // ההרצה הרגילה ראשונה (F5 / הכפתור הירוק כמו קודם); אם לתלמיד כבר יש פרופיל רגיל משלו — לא מוסיפים עוד אחד
                    if (!profiles.Any(kv => Command(kv.Value) == "Project"))
                        profiles.Add(NormalName, new System.Text.Json.Nodes.JsonObject { ["commandName"] = "Project" });
                    profiles.Add(Name, new System.Text.Json.Nodes.JsonObject
                    {
                        ["commandName"] = "Executable",
                        // Mac (Rider): הנתיב המלא של dsviz-cs שרץ עכשיו (~/Library/Application Support/DSViz/cs/dsviz-cs)
                        ["executablePath"] = RunnerPath(),
                        ["commandLineArgs"] = Args,
                        ["workingDirectory"] = "$(ProjectDir)"
                    });
                    changed = true;
                }
                if (AddTools(profiles)) changed = true;   // פרויקט שכבר יש בו הרצה ויזואלית — מקבל גם את כפתורי הכלים
                if (NormalFirst(profiles)) changed = true;   // קובץ מגרסה ישנה: "הרצה ויזואלית" הייתה ראשונה, והכפתור הירוק הריץ ויזואלית
                if (changed) Write(file, root);
                return changed;
            }
            catch (Exception)
            {
                return false;   // לא חשוב — מריצים בכל מקרה
            }
        }
    }
}
