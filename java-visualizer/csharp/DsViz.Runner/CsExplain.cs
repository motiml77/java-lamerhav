using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace DsViz
{
    /// <summary>
    /// הסבר בעברית לשגיאת קומפילציה של C#: מה לא בסדר ומה עושים, עם השמות מהקוד של התלמיד — ובמקום שאפשר, גם הצעה
    /// ("אולי התכוונתם ל-count", "ב-C# כותבים GetValue"). ההודעה המקורית של המהדר נשארת לידו. null — אין הסבר (מציגים את ההודעה כמו שהיא).
    /// הורשה ופולימורפיזם — ב-PolyHints (הוא נשאל קודם).
    /// </summary>
    static class CsExplain
    {
        static readonly Regex Quoted = new Regex("'([^']*)'");

        /// <summary>הקטע ה-n (מ-1) שבין גרשיים בהודעה של המהדר, או null</summary>
        static string Q(string msg, int n)
        {
            MatchCollection m = Quoted.Matches(msg);
            return m.Count >= n ? m[n - 1].Groups[1].Value : null;
        }

        /// <summary>קוד בתוך משפט בעברית — משמאל לימין, כדי שהסוגריים לא יתהפכו</summary>
        internal static string C(string code)
        {
            return "‪" + code + "‬";
        }

        /// <summary>שגיאות שנובעות מסוגר מסולסל חסר / מיותר — להן מוסיפים את הניחוש של BraceCheck (איזה בלוק לא נסגר)</summary>
        internal static bool IsBrace(string id)
        {
            return id == "CS1513" || id == "CS1022" || id == "CS8803" || id == "CS1519" || id == "CS0116" || id == "CS1514" || id == "CS8802"
                || id == "CS1529" || id == "CS0106" || id == "CS8805";
        }

        /// <summary>שגיאת כתיבה (תחביר) — מספרי השגיאות של המנתח התחבירי</summary>
        internal static bool IsSyntax(string id)
        {
            int n;
            if (!int.TryParse(id.Substring(2), out n)) return false;
            return (n >= 1001 && n <= 1057) || n == 1513 || n == 1514 || n == 1519 || n == 1525 || n == 1528 || n == 1529 || n == 1585 || n == 1586
                || n == 1733 || n == 8803 || n == 116 || n == 650 || n == 270 || n == 443 || n == 8124;
        }

        public static string For(Diagnostic d, Compilation comp)
        {
            try { return Explain(d, comp); }
            catch (Exception) { return null; }
        }

        static string Explain(Diagnostic d, Compilation comp)
        {
            string msg = d.GetMessage(System.Globalization.CultureInfo.InvariantCulture);
            string a = Q(msg, 1), b = Q(msg, 2), c = Q(msg, 3);
            SyntaxTree tree = d.Location.IsInSource ? d.Location.SourceTree : null;
            string line = tree == null ? "" : LineText(tree, d.Location.GetLineSpan().StartLinePosition.Line);
            // System.out.println(...) של Java: out היא מילה שמורה ב-C#, והמהדר מדווח על שלוש שגיאות כתיבה מבלבלות — מסבירים את הסיבה האמיתית
            if (JavaPrint(line)) return "ב-C# מדפיסים עם " + C("Console.WriteLine(...)") + " (ולא System.out.println).";
            switch (d.Id)
            {
                // ---------------------------------------------------------------- כתיבה (תחביר)
                case "CS1002": return "חסר ; (נקודה-פסיק) בסוף הפקודה.";
                case "CS1003":
                    if (a == ",") return "חסר פסיק , בין שני חלקים בשורה (או שיש כאן משהו מיותר).";
                    if (a == "(") return "חסר סוגר פותח ( — אחרי if / while / for התנאי נכתב בתוך סוגריים.";
                    if (a == ":") return "חסרות נקודתיים : (אחרי case, או בתנאי מקוצר ? :).";
                    return "חסר " + C(a ?? "סימן") + " בשורה הזאת.";
                case "CS1513": return "חסרה סוגרת } — לכל { צריכה להיות } שסוגרת אותה.";
                case "CS1514": return "חסרה סוגרת פותחת { — אחרי כותרת של מחלקה / פעולה בא בלוק בין { ל-}.";
                case "CS1026": return "חסר סוגר סוגר ) — לכל ( צריך להיות ) שסוגר אותו.";
                case "CS1525":
                    if (a == ")") return "בין הסוגריים חסר משהו (ערך או תנאי), או שיש פסיק מיותר לפני ה-).";
                    if (a == "}") return "השורה שלפני ה-} לא שלמה — חסר בה ערך או ;.";
                    if (a == ";") return "הפקודה לא שלמה — חסר ערך לפני ה-; (למשל אחרי = או אחרי return של פעולה שמחזירה ערך).";
                    if (a == "else") return "else בלי if לפניו. בודקים שה-if שמעליו נסגר נכון: בלי ; אחרי התנאי, ועם } לפני ה-else.";
                    return "ביטוי לא חוקי ליד " + C(a ?? "?") + ". בדרך כלל חסר משהו לפניו: ערך, סוגר או ;.";
                case "CS1001": return "חסר כאן שם (של משתנה, פעולה או פרמטר).";
                case "CS1010": case "CS1039": return "חסרות מירכאות \" שסוגרות את המחרוזת.";
                case "CS1022": return "יש כאן } מיותרת — היא לא סוגרת שום בלוק (או שחסרה { לפניה).";
                case "CS1519": return "הקוד בשורה הזאת נמצא מחוץ לפעולה. פקודות כותבים רק בתוך פעולה, בין ה-{ ל-} שלה — כנראה יש } מיותרת לפני השורה הזאת.";
                case "CS8803": return "יש קוד אחרי ה-} שסוגרת את המחלקה. כנראה יש } מיותרת לפניו, או שהקוד נכתב מחוץ למחלקה.";
                case "CS0116": return "הפעולה / המשתנה בשורה הזאת נמצאים מחוץ למחלקה. כנראה יש } מיותרת לפני השורה הזאת.";
                case "CS1012": return "בין גרשיים בודדים ' ' כותבים תו אחד בלבד. למחרוזת משתמשים במירכאות כפולות \" \".";
                case "CS1011": return "בין הגרשיים הבודדים ' ' חסר תו.";
                case "CS1031": return "חסר כאן שם של טיפוס (למשל int, string, " + C("Node<int>") + ").";
                case "CS1041": return C(a ?? "?") + " היא מילה שמורה של השפה — אי אפשר להשתמש בה כשם. בוחרים שם אחר.";
                case "CS1023": return "אחרי if / while / for בלי { } אי אפשר להגדיר משתנה. מוסיפים { } סביב הפקודות.";
                case "CS1056": return "יש בשורה תו שלא שייך לקוד: " + C(a ?? "?") + " (אולי אות בעברית, או סימן שהודבק ממקום אחר).";
                case "CS1035": return "הערה שנפתחה ב-/* ולא נסגרה ב-*/.";
                case "CS1733": return "חסר כאן ערך או ביטוי.";
                case "CS1520": return "לפעולה חסר טיפוס החזרה. כותבים לפני השם שלה void (לא מחזירה ערך) או את טיפוס הערך (int, bool...).";
                case "CS1585": case "CS0106":
                    return "המילה " + C(a ?? "public") + " לא במקום הנכון. אם זו כותרת של פעולה — כנראה הפעולה שלפניה לא נסגרה ב-}.";
                case "CS0650": return "ב-C# הסוגריים המרובעים באים אחרי הטיפוס: " + C("int[] arr") + " (ולא " + C("int arr[]") + ").";
                case "CS0270": return "את גודל המערך כותבים ביצירה שלו: " + C("int[] arr = new int[5];");
                case "CS1586": return "ביצירת מערך חסר הגודל: " + C("new int[5]") + " — או רשימת ערכים בין { }.";
                case "CS0443": return "בין הסוגריים המרובעים [ ] חסר האינדקס.";
                case "CS1528": return "הגדרת משתנה לא נכונה: אחרי השם בא = וערך, או ;.";
                case "CS1529": return "שורות using כותבים רק בראש הקובץ, לפני המחלקה.";
                case "CS8124": return "יש כאן סוגריים ( ) שלא ברור מה הם. אם זו המרה — כותבים את הטיפוס בסוגריים ומיד אחריו את הערך: " + C("(int) x") + ".";
                case "CS1646": case "CS1009": return "יש בשורה סימן לא חוקי (\\ או @ במקום לא נכון).";

                // ---------------------------------------------------------------- שמות
                case "CS0103": return Name(d, comp, a, line);
                case "CS0246": return TypeName(d, comp, a);
                case "CS0234": return line.Contains("System.out") ? "ב-C# מדפיסים עם " + C("Console.WriteLine(...)") + " (ולא System.out.println)."
                    : "אין " + C(a ?? "?") + " בתוך " + C(b ?? "?") + ". בודקים את האיות.";
                case "CS1061": case "CS0117": return Member(d, comp, a, b, line);
                case "CS0841": return "משתמשים במשתנה " + C(a ?? "?") + " לפני השורה שבה הוא מוגדר. מעבירים את ההגדרה שלו למעלה.";
                case "CS0128": case "CS0136":
                    return "כבר יש משתנה בשם " + C(a ?? "?") + " בפעולה הזאת. אם זה אותו משתנה — מוחקים את הטיפוס שלפניו (רק " + C((a ?? "x") + " = ...;") + "); אחרת בוחרים שם אחר.";
                case "CS0100": return "לשני פרמטרים של הפעולה יש אותו שם: " + C(a ?? "?") + ".";
                case "CS0101": return "יש בפרויקט שתי מחלקות בשם " + C(b ?? a ?? "?") + " (אולי בקובץ אחר באותה תיקייה). משנים את השם של אחת מהן.";
                case "CS0111": return "במחלקה " + C(a ?? "?") + " כבר יש פעולה בשם " + C(b ?? "?") + " עם אותם פרמטרים.";
                case "CS0102": return "במחלקה " + C(a ?? "?") + " כבר יש תכונה / פעולה בשם " + C(b ?? "?") + ".";
                case "CS0542": return "לפעולה יש אותו שם כמו למחלקה (" + C(a ?? "?") + "). רק לפעולה הבונה מותר — והיא נכתבת בלי טיפוס החזרה (בלי void).";

                // ---------------------------------------------------------------- טיפוסים
                case "CS0029": return Convert(a, b, false);
                case "CS0266": return Convert(a, b, true);
                case "CS0030": return "אי אפשר להמיר ערך מטיפוס " + C(a ?? "?") + " לטיפוס " + C(b ?? "?") + ".";
                case "CS0037": return "אי אפשר לשים null במשתנה מטיפוס " + C(a ?? "?") + ". null מתאים רק להפניות (Node, Stack, string...).";
                case "CS0019":
                    if (a == "==" || a == "!=") return "אי אפשר להשוות בין " + C(b ?? "?") + " ל-" + C(c ?? "?") + " — אלה טיפוסים שונים.";
                    if ((a == "&&" || a == "||") && (b == "int" || c == "int")) return "ל-" + C(a) + " צריך תנאים (אמת / שקר) משני הצדדים. אולי חסרה השוואה, למשל " + C("x > 0") + ".";
                    return "אי אפשר להפעיל " + C(a ?? "?") + " בין " + C(b ?? "?") + " ל-" + C(c ?? "?") + ".";
                case "CS0023": return "אי אפשר להפעיל " + C(a ?? "?") + " על ערך מטיפוס " + C(b ?? "?") + ".";
                case "CS0031": return "הערך " + C(a ?? "?") + " לא מתאים לטיפוס " + C(b ?? "?") + ".";
                case "CS0664": return "מספר עם נקודה הוא double. כדי לשים אותו ב-float מוסיפים f בסוף (" + C("3.5f") + "), או משתמשים ב-double.";
                case "CS0021": return "אי אפשר לכתוב [ ] על ערך מטיפוס " + C(a ?? "?") + " — זה לא מערך.";
                case "CS0022": return "מספר האינדקסים בתוך [ ] לא מתאים למערך.";
                case "CS1579": return "אי אפשר לעבור עם foreach על " + C(a ?? "?") + ". על רשימה מקושרת עוברים עם " + C("while (p != null)") + " ו-" + C("p = p.GetNext();") + ".";
                case "CS0305": return "חסר הטיפוס בתוך < >: כותבים למשל " + C((a ?? "Node<T>").Replace("<T>", "<int>")) + ".";
                case "CS0308": return C(a ?? "?") + " נכתב עם < >, אבל הוא לא מקבל טיפוס בסוגריים משולשים.";
                case "CS0118": case "CS0119": return C(a ?? "?") + " הוא " + Kind(b) + ", ואי אפשר להשתמש בו כאן כמו ב" + Kind(c) + ".";
                case "CS0173": return "בתנאי המקוצר ? : שני הערכים צריכים להיות מאותו טיפוס.";
                case "CS0815": case "CS0818": return "משתנה שמוגדר עם var חייב לקבל ערך כבר בהגדרה.";

                // ---------------------------------------------------------------- פעולות
                case "CS0161": return "הפעולה " + C(Short(a)) + " צריכה להחזיר ערך בכל מסלול. חסר return בסוף הפעולה (או בתוך ה-else).";
                case "CS0127": return "הפעולה " + C(Short(a)) + " היא void — היא לא מחזירה ערך. כותבים return; בלי ערך, או משנים את void לטיפוס של הערך.";
                case "CS0126": return "return בלי ערך — אבל הפעולה צריכה להחזיר ערך מטיפוס " + C(a ?? "?") + ".";
                case "CS0165": return "המשתנה " + C(a ?? "?") + " עוד לא קיבל ערך. נותנים לו ערך התחלתי בהגדרה, למשל " + C("int " + (a ?? "x") + " = 0;") + ".";
                case "CS0120": return C(Short(a)) + " לא static, ולכן אי אפשר להשתמש בה מתוך Main (או מפעולה static אחרת). מוסיפים static לכותרת שלה.";
                case "CS0176": return C(Short(a)) + " היא static — קוראים לה דרך שם המחלקה, ולא דרך אובייקט.";
                case "CS1501":
                {
                    Match m = Regex.Match(msg, @"takes (\d+) arguments");
                    return "לפעולה " + C(a ?? "?") + " נשלחו " + (m.Success ? m.Groups[1].Value : "כמה") + " ערכים — מספר שלא מתאים לכותרת שלה.";
                }
                case "CS7036": return "בקריאה חסר ערך לפרמטר " + C(a ?? "?") + " (הכותרת: " + C(Short(b)) + ").";
                case "CS1503":
                {
                    Match m = Regex.Match(msg, @"Argument (\d+)");
                    return "הערך ה-" + (m.Success ? m.Groups[1].Value : "?") + " שנשלח לפעולה הוא מטיפוס " + C(a ?? "?") + ", אבל הפעולה מצפה ל-" + C(b ?? "?") + ".";
                }
                case "CS1729":
                {
                    Match m = Regex.Match(msg, @"takes (\d+) arguments");
                    return "למחלקה " + C(a ?? "?") + " אין פעולה בונה שמקבלת " + (m.Success ? m.Groups[1].Value : "כמה") + " ערכים.";
                }
                case "CS1955": return C(a ?? "?") + " היא תכונה ולא פעולה — כותבים אותה בלי סוגריים ( ).";
                case "CS0428": return "חסרים סוגריים ( ) אחרי " + C(a ?? "?") + " — כדי לקרוא לפעולה כותבים " + C((a ?? "F") + "()") + ".";
                case "CS0149": return "חסר שם של פעולה לפני הסוגריים ( ).";
                case "CS0501": return "אחרי הכותרת של " + C(Short(a)) + " יש ; במקום גוף הפעולה. מוחקים את ה-; וכותבים את הפקודות בין { ל-}.";
                case "CS0122": return C(Short(a)) + " לא נגיש מכאן (private, או בלי public). ניגשים דרך פעולה ציבורית, או מוסיפים public.";
                case "CS0200": return "אי אפשר לשנות את " + C(Short(a)) + " — אפשר רק לקרוא אותו.";
                case "CS1620": { Match m = Regex.Match(msg, @"Argument (\d+)"); return "לערך ה-" + (m.Success ? m.Groups[1].Value : "?") + " בקריאה צריך להוסיף " + C(a ?? "ref") + " לפניו."; }
                case "CS1615": { Match m = Regex.Match(msg, @"Argument (\d+)"); return "לערך ה-" + (m.Success ? m.Groups[1].Value : "?") + " בקריאה לא כותבים " + C(a ?? "ref") + "."; }
                case "CS0050": case "CS0051": case "CS0052": case "CS0053": case "CS0054": case "CS0055": case "CS0056": case "CS0057": case "CS0058": case "CS0059":
                    return "המחלקה " + C(a ?? "?") + " לא public, אבל משתמשים בה בפעולה / תכונה שהיא public. מוסיפים public לפני " + C("class " + (a ?? "X")) + ".";

                // ---------------------------------------------------------------- פקודות
                case "CS0201": return "השורה הזאת היא לא פקודה: היא רק מחשבת ערך ולא עושה איתו כלום. אולי חסרה השמה (=), או קריאה לפעולה.";
                case "CS0131": return "בצד שמאל של = צריך להיות משתנה. (להשוואה משתמשים ב-==.)";
                case "CS1656": return "אי אפשר לשנות את " + C(a ?? "?") + " — זה המשתנה של ה-foreach.";
                case "CS0139": return "break / continue אפשר לכתוב רק בתוך לולאה (או break בתוך switch).";
                case "CS0163": case "CS8070": return "חסר break; בסוף ה-case.";
                case "CS0152": return "אותו ערך מופיע פעמיים ב-case של ה-switch.";
                case "CS0150": return "כאן צריך ערך קבוע (מספר / תו), לא משתנה.";
                case "CS0020": return "חלוקה ב-0.";
                case "CS0017": return "בפרויקט יש יותר מפעולת Main אחת.";
                case "CS5001": return "בתוכנית אין פעולת Main. כותבים: " + C("static void Main(string[] args)") + ".";
                case "CS0144": return "אי אפשר ליצור עם new אובייקט מ-" + C(a ?? "?") + " (מחלקה מופשטת / ממשק).";
                case "CS0712": return "אי אפשר ליצור עם new אובייקט מ-" + C(a ?? "?") + " — זו מחלקה static.";
                case "CS8370": case "CS8773": case "CS8652": case "CS8400":
                    return "הקוד משתמש באפשרות חדשה של השפה (" + C(a ?? "?") + ") שלא זמינה בגרסת C# של הפרויקט.";
                case "CS4032": case "CS4033": return "await אפשר לכתוב רק בפעולה שמסומנת async.";
            }
            return null;
        }

        internal static bool JavaPrint(string line)
        {
            return line != null && Regex.IsMatch(line, @"\bSystem\s*\.\s*out\s*\.");
        }

        internal static string LineText(SyntaxTree tree, int line)
        {
            var lines = tree.GetText().Lines;
            return line >= 0 && line < lines.Count ? lines[line].ToString() : "";
        }

        /// <summary>Program.Sum(Node&lt;int&gt;) → Sum</summary>
        static string Short(string member)
        {
            if (member == null) return "?";
            string s = member;
            int paren = s.IndexOf('(');
            if (paren > 0) s = s.Substring(0, paren);
            int depth = 0, cut = -1;
            for (int i = 0; i < s.Length; i++)
            {
                if (s[i] == '<') depth++;
                else if (s[i] == '>') depth--;
                else if (s[i] == '.' && depth == 0) cut = i;
            }
            return cut >= 0 ? s.Substring(cut + 1) : s;
        }

        static string Kind(string k)
        {
            switch ((k ?? "").Trim())
            {
                case "type": return "טיפוס";
                case "variable": return "משתנה";
                case "method": case "method group": return "פעולה";
                case "namespace": return "namespace";
                case "property": return "תכונה";
                case "field": return "תכונה";
            }
            return k ?? "משהו אחר";
        }

        static string Convert(string from, string to, bool castExists)
        {
            from = from ?? "?";
            to = to ?? "?";
            if (to == "bool" && from != "bool")
                return "כאן צריך תנאי (אמת / שקר), אבל כתוב ערך מטיפוס " + C(from) + ". אולי כתוב = (השמה) במקום == (השוואה), או שחסרה השוואה.";
            if (from == "bool") return "תנאי (אמת / שקר) אי אפשר לשים ב-" + C(to) + ".";
            if (from == "string" && (to == "int" || to == "double")) return "מחרוזת אי אפשר לשים ישר ב-" + C(to) + ". ממירים: " + C(to + ".Parse(...)") + ".";
            if (to == "string") return "ערך מטיפוס " + C(from) + " אי אפשר לשים ישר במחרוזת. ממירים עם " + C(".ToString()") + ", או מחברים למחרוזת: " + C("\"\" + x") + ".";
            if (from == "void") return "הפעולה שנקראה היא void — היא לא מחזירה ערך, ולכן אין מה לשים במשתנה.";
            if (castExists && from == "double" && to == "int") return "מספר עם נקודה (double) לא נכנס ל-int בלי המרה — החלק שאחרי הנקודה הולך לאיבוד. אם זו הכוונה: " + C("(int)") + " לפני הערך.";
            if (castExists) return "ערך מטיפוס " + C(from) + " לא נכנס אוטומטית ל-" + C(to) + ". אם זו הכוונה — כותבים המרה: " + C("(" + to + ")") + " לפני הערך.";
            return "אי התאמה בטיפוסים: ערך מטיפוס " + C(from) + " לא יכול להיכנס למקום שמצפה ל-" + C(to) + ".";
        }

        // ---------------------------------------------------------------- הצעות לשם קרוב

        static readonly Dictionary<string, string> JavaTypes = new Dictionary<string, string>
        {
            { "boolean", "bool" }, { "Boolean", "bool" }, { "Integer", "int" }, { "integer", "int" }, { "Double", "double" }, { "Character", "char" },
            { "String", "string" }, { "Scanner", null }, { "ArrayList", "List" }, { "final", "const" },
        };

        static string Name(Diagnostic d, Compilation comp, string name, string line)
        {
            if (name == null) return "יש כאן שם שלא מוכר.";
            if (name == "System" && line.Contains("System.out")) return "ב-C# מדפיסים עם " + C("Console.WriteLine(...)") + " (ולא System.out.println).";
            if (name == "Console") return "כדי להשתמש ב-Console צריך " + C("using System;") + " בראש הקובץ.";
            if (name == "Scanner" || line.Contains("new Scanner")) return "ב-C# אין Scanner. קוראים קלט עם " + C("Console.ReadLine()") + ", ומספר: " + C("int.Parse(Console.ReadLine())") + ".";
            if (name == "length" || name == "size") return "ב-C# אורך של מערך / מחרוזת הוא " + C("Length") + " (באות גדולה, בלי סוגריים).";
            string near = null;
            try
            {
                SemanticModel model = comp.GetSemanticModel(d.Location.SourceTree);
                var names = model.LookupSymbols(d.Location.SourceSpan.Start).Where(s => s.CanBeReferencedByName && !s.IsImplicitlyDeclared).Select(s => s.Name);
                near = Nearest(name, names);
            }
            catch (Exception) { }
            string head = "השם " + C(name) + " לא מוכר כאן.";
            if (near != null) return head + " אולי הכוונה ל-" + C(near) + "? (ב-C# אות גדולה ואות קטנה הן אותיות שונות.)";
            return head + " בודקים את האיות (אותיות גדולות / קטנות), ושהמשתנה הוגדר לפני השורה הזאת — ובתוך אותה פעולה.";
        }

        static string TypeName(Diagnostic d, Compilation comp, string name)
        {
            if (name == null) return "יש כאן טיפוס שלא מוכר.";
            string bare = name.Replace("<>", "");
            string java;
            if (JavaTypes.TryGetValue(bare, out java))
            {
                if (bare == "Scanner") return "ב-C# אין Scanner. קוראים קלט עם " + C("Console.ReadLine()") + ".";
                if (bare == "String") return "כדי לכתוב String (באות גדולה) צריך " + C("using System;") + " — או כותבים string באות קטנה.";
                if (bare == "ArrayList") return "ב-C# משתמשים ב-" + C("List<int>") + " (עם " + C("using System.Collections.Generic;") + ").";
                return "ב-C# כותבים " + C(java) + " (ולא " + bare + ").";
            }
            if (bare == "Node" || bare == "Stack" || bare == "Queue" || bare == "BinNode")
                return "הטיפוס " + C(bare) + " לא מוכר: חסרה בראש הקובץ השורה " + C("using Unit4.CollectionsLib;") + ".";
            string near = null;
            try
            {
                SemanticModel model = comp.GetSemanticModel(d.Location.SourceTree);
                near = Nearest(bare, model.LookupNamespacesAndTypes(d.Location.SourceSpan.Start).Where(s => s.Kind == SymbolKind.NamedType).Select(s => s.Name));
            }
            catch (Exception) { }
            string head = "הטיפוס " + C(bare) + " לא מוכר.";
            if (near != null) return head + " אולי הכוונה ל-" + C(near) + "? (שמות של טיפוסים מתחילים באות גדולה.)";
            return head + " בודקים את האיות (אות גדולה בהתחלה), ושהמחלקה קיימת בפרויקט — או שיש using מתאים בראש הקובץ.";
        }

        static string Member(Diagnostic d, Compilation comp, string type, string member, string line)
        {
            if (type == null || member == null) return null;
            string shortType = Short(type);
            string near = null;
            bool arrayOrString = type.EndsWith("[]") || type == "string";
            if (arrayOrString && (member == "length" || member == "size" || member == "Size" || member == "Count" || member == "count"))
                return "האורך של " + (type == "string" ? "מחרוזת" : "מערך") + " ב-C# הוא " + C("Length") + " — באות גדולה ובלי סוגריים.";
            if (type == "string" && member == "charAt") return "ב-C# ניגשים לתו במחרוזת עם סוגריים מרובעים: " + C("s[i]") + " (ולא charAt).";
            if (type == "string" && member == "equals") return "ב-C# משווים מחרוזות עם " + C("==") + " (או " + C("Equals") + " באות גדולה).";
            try
            {
                SemanticModel model = comp.GetSemanticModel(d.Location.SourceTree);
                SyntaxNode node = d.Location.SourceTree.GetRoot().FindNode(d.Location.SourceSpan, getInnermostNodeForTie: true);
                var ma = node.AncestorsAndSelf().OfType<MemberAccessExpressionSyntax>().FirstOrDefault();
                ITypeSymbol t = ma == null ? null : model.GetTypeInfo(ma.Expression).Type;
                if (t == null && ma != null) t = model.GetSymbolInfo(ma.Expression).Symbol as ITypeSymbol;   // Math.sqrt — גישה דרך שם של מחלקה
                var names = new List<string>();
                for (ITypeSymbol x = t; x != null; x = x.BaseType)
                    names.AddRange(x.GetMembers().Where(m => m.CanBeReferencedByName && !m.IsImplicitlyDeclared && m.DeclaredAccessibility != Accessibility.Private).Select(m => m.Name));
                near = Nearest(member, names);
            }
            catch (Exception) { }
            string head = "ל-" + C(shortType) + " אין פעולה או תכונה בשם " + C(member) + ".";
            if (near != null)
                return head + " אולי הכוונה ל-" + C(near) + "?" + (string.Equals(near, member, StringComparison.OrdinalIgnoreCase) ? " (ב-C# שמות הפעולות מתחילים באות גדולה.)" : "");
            return head + " בודקים את האיות — ב-C# שמות הפעולות מתחילים באות גדולה (GetValue, GetNext, Push, Pop, IsEmpty).";
        }

        /// <summary>השם הכי קרוב ל-name מתוך names: אותו שם באותיות אחרות (count / Count), או מרחק עריכה קטן. null — אין קרוב מספיק</summary>
        internal static string Nearest(string name, IEnumerable<string> names)
        {
            string best = null;
            int bestD = int.MaxValue;
            foreach (string n in names.Distinct())
            {
                if (n == name || n.Length == 0 || n.StartsWith("<")) continue;
                if (string.Equals(n, name, StringComparison.OrdinalIgnoreCase)) return n;
                int limit = name.Length <= 3 ? 1 : name.Length <= 6 ? 2 : 3;
                if (Math.Abs(n.Length - name.Length) > limit) continue;
                int dist = Distance(n.ToLowerInvariant(), name.ToLowerInvariant());
                if (dist <= limit && dist < bestD) { bestD = dist; best = n; }
            }
            return best;
        }

        static int Distance(string a, string b)
        {
            var prev = new int[b.Length + 1];
            var cur = new int[b.Length + 1];
            for (int j = 0; j <= b.Length; j++) prev[j] = j;
            for (int i = 1; i <= a.Length; i++)
            {
                cur[0] = i;
                for (int j = 1; j <= b.Length; j++)
                {
                    int cost = a[i - 1] == b[j - 1] ? 0 : 1;
                    cur[j] = Math.Min(Math.Min(cur[j - 1] + 1, prev[j] + 1), prev[j - 1] + cost);
                }
                var t = prev; prev = cur; cur = t;
            }
            return prev[b.Length];
        }
    }

    /// <summary>
    /// סוגר מסולסל חסר / מיותר: המהדר מודיע על זה בדרך כלל רחוק מהמקום (בסוף הקובץ). לפי ההזחה של הקוד מנחשים איזה בלוק לא נסגר
    /// (ה-{ שלו וה-} שאמורה לסגור אותו באותה עמודה), או איזו } מיותרת.
    /// </summary>
    static class BraceCheck
    {
        internal sealed class Guess
        {
            public bool Extra;       // true: ה-} בשורה Line מיותרת; false: הבלוק שנפתח בשורה Line לא נסגר
            public int Line;         // מ-1
            public string What;      // "הפעולה Count" / "הלולאה while" / null
        }

        sealed class Open { public int Line, Indent; public SyntaxToken Token; }

        public static Guess Find(SyntaxTree tree)
        {
            try { return FindCore(tree); }
            catch (Exception) { return null; }
        }

        static Guess FindCore(SyntaxTree tree)
        {
            var text = tree.GetText();
            var braces = tree.GetRoot().DescendantTokens(descendIntoTrivia: true)
                .Where(t => !t.IsMissing && t.Span.Length > 0 && (t.IsKind(SyntaxKind.OpenBraceToken) || t.IsKind(SyntaxKind.CloseBraceToken)) && !(t.Parent is InterpolationSyntax))
                .ToList();
            int opens = braces.Count(t => t.IsKind(SyntaxKind.OpenBraceToken)), closes = braces.Count - opens;
            if (opens == closes) return null;
            bool missingClose = opens > closes;
            var stack = new List<Open>();
            foreach (SyntaxToken t in braces)
            {
                int line = text.Lines.GetLineFromPosition(t.SpanStart).LineNumber;
                string lineText = text.Lines[line].ToString();
                int indent = Indent(lineText);
                if (t.IsKind(SyntaxKind.OpenBraceToken)) { stack.Add(new Open { Line = line, Indent = indent, Token = t }); continue; }
                if (stack.Count == 0) return missingClose ? null : new Guess { Extra = true, Line = line + 1 };
                Open top = stack[stack.Count - 1];
                bool first = lineText.TrimStart().StartsWith("}");
                if (top.Line == line || !first || indent == top.Indent) { stack.RemoveAt(stack.Count - 1); continue; }
                if (indent < top.Indent)
                {
                    int idx = stack.FindLastIndex(o => o.Indent == indent);
                    if (missingClose && idx >= 0)
                    {
                        Open lost = stack[stack.Count - 1];   // הפנימי ביותר שנשאר פתוח
                        return new Guess { Line = lost.Line + 1, What = Describe(lost.Token) };
                    }
                    stack.RemoveAt(stack.Count - 1);
                }
                else
                {
                    if (!missingClose) return new Guess { Extra = true, Line = line + 1 };
                    stack.RemoveAt(stack.Count - 1);
                }
            }
            if (missingClose && stack.Count > 0)
            {
                Open lost = stack[stack.Count - 1];
                return new Guess { Line = lost.Line + 1, What = Describe(lost.Token) };
            }
            return null;
        }

        static int Indent(string line)
        {
            int n = 0;
            foreach (char ch in line)
            {
                if (ch == ' ') n++;
                else if (ch == '\t') n += 4 - n % 4;
                else break;
            }
            return n;
        }

        static string Describe(SyntaxToken open)
        {
            SyntaxNode p = open.Parent;
            if (p is BlockSyntax && p.Parent != null) p = p.Parent;
            if (p is MethodDeclarationSyntax m) return "הפעולה " + m.Identifier.Text;
            if (p is LocalFunctionStatementSyntax lf) return "הפעולה " + lf.Identifier.Text;
            if (p is ConstructorDeclarationSyntax c) return "הפעולה הבונה " + c.Identifier.Text;
            if (p is ClassDeclarationSyntax cl) return "המחלקה " + cl.Identifier.Text;
            if (p is NamespaceDeclarationSyntax) return "ה-namespace";
            if (p is WhileStatementSyntax) return "הלולאה while";
            if (p is ForStatementSyntax) return "הלולאה for";
            if (p is ForEachStatementSyntax) return "הלולאה foreach";
            if (p is DoStatementSyntax) return "הלולאה do";
            if (p is IfStatementSyntax) return "ה-if";
            if (p is ElseClauseSyntax) return "ה-else";
            if (p is SwitchStatementSyntax) return "ה-switch";
            return null;
        }

        /// <summary>המשפט שמתווסף להסבר של שגיאת סוגריים</summary>
        public static string Sentence(Guess g)
        {
            if (g == null) return null;
            if (g.Extra) return "לפי ההזחה של הקוד, ה-} שבשורה " + g.Line + " כנראה מיותרת (אין { שמתאימה לה).";
            return "לפי ההזחה של הקוד, כנראה " + (g.What ?? "הבלוק") + " שנפתח בשורה " + g.Line + " לא נסגר.";
        }
    }
}
