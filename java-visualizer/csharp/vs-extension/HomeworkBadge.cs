using System;
using System.ComponentModel.Design;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Shell.Interop;

namespace DsViz.VsExtension
{
    /// <summary>
    /// העיגול הקטן על "מאגר שאלות": המורה שלח לתלמיד (או למחשב המעבדה) שאלות שעוד לא הוגשו. כל עוד Visual Studio פתוח רץ לידו, בלי חלון,
    /// il.lamerhav.dsviz.HomeworkCheck watch — הוא מקבל מהשרת את מה שהמורה שלח (HomeworkLive: מחשב מעבדה — מיד, תלמיד — פעם בחצי שעה), וכותב ל-%USERPROFILE%\.dsviz\homework-badge.json:
    /// {"count":2,"text":"...","until":ms}. גם חלון המאגר מעדכן את הקובץ, ולכן העיגול נעלם מיד אחרי "שלח תשובה". until — רק במחשב מעבדה:
    /// אחרי הרגע הזה אין עיגול.
    /// </summary>
    public sealed partial class DsVizPackage
    {
        /// <summary>סימן כיוון (RLM) שלא רואים: שני הכפתורים נקראים "מאגר שאלות"</summary>
        internal const string HomeworkMark = "\u200F";
        internal const string HomeworkCaption = "מאגר שאלות" + HomeworkMark;
        const int HomeworkTickMs = 5000;
        /// <summary>התהליך יצא (אין תלמיד או מחשב מעבדה מחובר): מנסים שוב אחרי זה</summary>
        static readonly TimeSpan HomeworkEvery = TimeSpan.FromMinutes(5);
        Process _homeworkProc;

        /// <summary>כמה שאלות מחכות להגשה (מהקובץ)</summary>
        volatile int _homework;
        FileSystemWatcher _homeworkWatch;

        bool HomeworkPending { get { return _homework > 0; } }

        static string HomeworkDir
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".dsviz"); }
        }

        static string HomeworkFile { get { return Path.Combine(HomeworkDir, "homework-badge.json"); } }

        void AddBankHomework(OleMenuCommandService mcs)
        {
            ThreadHelper.ThrowIfNotOnUIThread();
            _homework = ReadHomework();
            var cmd = new OleMenuCommand((s, e) =>
            {
                try { if (Power.On && BankReady()) Tool("bank"); }
                catch (Exception ex) { Say("DSViz: " + ex.Message); }
            }, new CommandID(CmdSet, 0x010C));
            cmd.BeforeQueryStatus += (s, e) =>
            {
                var c = (OleMenuCommand)s;
                c.Visible = Power.On && HomeworkPending;
                c.Enabled = Power.On;
            };
            mcs.AddCommand(cmd);
            SyncBankControl(Power.On);
            Directory.CreateDirectory(HomeworkDir);
            _homeworkWatch = new FileSystemWatcher(HomeworkDir, "homework-badge.json") { NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite };
            _homeworkWatch.Created += (s, e) => HomeworkChanged();
            _homeworkWatch.Changed += (s, e) => HomeworkChanged();
            _homeworkWatch.Renamed += (s, e) => HomeworkChanged();
            _homeworkWatch.Deleted += (s, e) => HomeworkChanged();
            _homeworkWatch.EnableRaisingEvents = true;
            _ = Task.Run(HomeworkLoopAsync);
        }

        static int ReadHomework()
        {
            try
            {
                if (!File.Exists(HomeworkFile)) return 0;
                string json = File.ReadAllText(HomeworkFile, Encoding.UTF8);
                Match m = Regex.Match(json, "\"count\"\\s*:\\s*(\\d+)"), u = Regex.Match(json, "\"until\"\\s*:\\s*([0-9.eE+]+)");
                if (u.Success && double.Parse(u.Groups[1].Value, CultureInfo.InvariantCulture) < DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) return 0;
                return m.Success ? int.Parse(m.Groups[1].Value) : 0;
            }
            catch (Exception) { return 0; }
        }

        void HomeworkChanged()
        {
            _ = JoinableTaskFactory.RunAsync(async delegate
            {
                await Task.Delay(200);   // הקובץ מוחלף (כתיבה לקובץ זמני והעברה)
                int now = ReadHomework();
                await JoinableTaskFactory.SwitchToMainThreadAsync();
                if (now == _homework) return;
                bool was = HomeworkPending;
                _homework = now;
                if (was == HomeworkPending) return;
                SolutionHints.Log("homework badge: " + (HomeworkPending ? "shown" : "hidden"));
                Safe("homework badge", () =>
                {
                    ThreadHelper.ThrowIfNotOnUIThread();
                    SyncBankControl(Power.On);
                    var shell = GetService(typeof(SVsUIShell)) as IVsUIShell;
                    if (shell != null) shell.UpdateCommandUI(0);
                });
            });
        }

        async Task HomeworkLoopAsync()
        {
            DateTime last = DateTime.MinValue;
            try { await Task.Delay(4000, DisposalToken); }
            catch (OperationCanceledException) { return; }
            while (!DisposalToken.IsCancellationRequested)
            {
                try
                {
                    if (!Power.On) StopHomeworkWatch();
                    else if ((_homeworkProc == null || _homeworkProc.HasExited) && DateTime.UtcNow - last >= HomeworkEvery)
                    {
                        last = DateTime.UtcNow;
                        StartHomeworkWatch();
                    }
                    if (HomeworkPending && ReadHomework() == 0) HomeworkChanged();   // במחשב מעבדה: הזמן עבר
                }
                catch (Exception ex) { SolutionHints.Log("homework watch failed: " + ex.Message); }
                try { await Task.Delay(HomeworkTickMs, DisposalToken); }
                catch (OperationCanceledException) { break; }
            }
            StopHomeworkWatch();
        }

        /// <summary>
        /// java.exe בלי חלון (CreateNoWindow). הקלט שלו מחובר ל-Visual Studio: כש-Visual Studio נסגר (גם אם נפל) הוא יוצא לבד. מאגר ישן בלי
        /// המחלקה — יוצא מיד עם שגיאה, ולא קורה כלום (javaw היה מציג הודעה)
        /// </summary>
        void StartHomeworkWatch()
        {
            StopHomeworkWatch();
            if (!File.Exists(BankJar)) return;
            string java = Path.Combine(InstallDir, "jdk", "bin", "java.exe");
            if (!File.Exists(java)) return;
            // נתיבים יחסיים מתוך תיקיית ההתקנה — כמו ב-Teacher()
            var psi = new ProcessStartInfo(DsVizTool.AsciiJava(java)) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, WorkingDirectory = InstallDir };
            psi.Arguments = "-Xmx64m -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -cp \"" + BankJarRelative + ";dsviz.jar\" il.lamerhav.dsviz.HomeworkCheck cs watch";
            _homeworkProc = Process.Start(psi);
        }

        void StopHomeworkWatch()
        {
            Process p = _homeworkProc;
            _homeworkProc = null;
            if (p == null) return;
            try { p.StandardInput.Close(); }
            catch (Exception) { /* כבר יצא */ }
            p.Dispose();
        }
    }
}
