using System;
using System.ComponentModel.Design;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.VisualStudio.Shell;
using Microsoft.VisualStudio.Shell.Interop;

namespace DsViz.VsExtension
{
    /// <summary>
    /// העיגול הקטן על "מאגר שאלות": המורה שלח לתלמיד (או למחשב המעבדה) שאלות שעוד לא הוגשו. בפתיחת Visual Studio ואחר כך כל חמש דקות (רק
    /// כש-Visual Studio הוא החלון הפעיל) רצה בדיקה שקטה — il.lamerhav.dsviz.HomeworkCheck, בלי חלון — והתוצאה נכתבת ל-
    /// %USERPROFILE%\.dsviz\homework-badge.json: {"count":2,"text":"..."}. גם חלון המאגר מעדכן את הקובץ, ולכן העיגול נעלם מיד אחרי "שלח תשובה".
    /// </summary>
    public sealed partial class DsVizPackage
    {
        internal const string HomeworkCaption = "מאגר · שיעורי בית";
        const int HomeworkTickMs = 30000;
        static readonly TimeSpan HomeworkEvery = TimeSpan.FromMinutes(5);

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
                Match m = Regex.Match(File.ReadAllText(HomeworkFile, Encoding.UTF8), "\"count\"\\s*:\\s*(\\d+)");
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
            await Task.Delay(8000);
            while (!DisposalToken.IsCancellationRequested)
            {
                try
                {
                    if (Power.On && DateTime.UtcNow - last >= HomeworkEvery && (last == DateTime.MinValue || InFront()))
                    {
                        last = DateTime.UtcNow;
                        RunHomeworkCheck();
                    }
                }
                catch (Exception ex) { SolutionHints.Log("homework check failed: " + ex.Message); }
                try { await Task.Delay(HomeworkTickMs, DisposalToken); }
                catch (OperationCanceledException) { return; }
            }
        }

        /// <summary>java.exe בלי חלון (CreateNoWindow). מאגר ישן בלי המחלקה — יוצא מיד עם שגיאה, ולא קורה כלום (javaw היה מציג הודעה)</summary>
        static void RunHomeworkCheck()
        {
            if (!File.Exists(BankJar)) return;
            string java = Path.Combine(InstallDir, "jdk", "bin", "java.exe");
            if (!File.Exists(java)) return;
            // נתיבים יחסיים מתוך תיקיית ההתקנה — כמו ב-Teacher()
            var psi = new ProcessStartInfo(DsVizTool.AsciiJava(java)) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = InstallDir };
            psi.Arguments = "-Xmx96m -XX:TieredStopAtLevel=1 -cp \"" + BankJarRelative + ";dsviz.jar\" il.lamerhav.dsviz.HomeworkCheck cs";
            using (Process p = Process.Start(psi))
            {
                if (p != null && !p.WaitForExit(60000)) p.Kill();
            }
        }

        [DllImport("user32.dll")]
        static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);

        static bool InFront()
        {
            uint pid;
            GetWindowThreadProcessId(GetForegroundWindow(), out pid);
            using (Process me = Process.GetCurrentProcess()) return pid == (uint)me.Id;
        }
    }
}
