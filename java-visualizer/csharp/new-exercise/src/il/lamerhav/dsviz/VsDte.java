package il.lamerhav.dsviz;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;

/**
 * Visual Studio שכבר פתוח עם הפתרון: "שליחת תרגיל" מוסיפה את הפרויקט החדש דרך האוטומציה של Visual Studio (DTE), ופותחת בו את הקובץ —
 * בלי לגעת בקובץ ה-.sln מבחוץ (אז אין "File Modification Detected" / Reload) ובלי לפתוח את ה-.sln שוב (אז אין Visual Studio שני).
 * אותו מנגנון כמו מאגר התרגילים (BankVs.inOpenVs / openInRunningVs). ה-Visual Studio הנכון נמצא לפי נתיב הפתרון שפתוח בו
 * (טבלת האובייקטים הרצים של Windows — לא סתם "ה-Visual Studio הראשון"). לא Windows / לא נמצא — false, והקורא חוזר להתנהגות הרגילה.
 */
public final class VsDte {
    private VsDte() {}

    static boolean windows() {
        return System.getProperty("os.name", "").startsWith("Windows");
    }

    /** פועל רק ב-Windows, ולא בבדיקות שמבקשות לא לפתוח כלום (-Ddsviz.noOpen=true) */
    public static boolean enabled() {
        return windows() && !Boolean.getBoolean("dsviz.noOpen");
    }

    /** Add-Type של DsRot: Dtes() — כל מופעי Visual Studio הפתוחים (Running Object Table); Pids() — מספרי התהליכים שלהם, באותו סדר */
    static final String ROT = "$ErrorActionPreference='Stop'; "
            + "Add-Type -TypeDefinition 'using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Runtime.InteropServices.ComTypes; "
            + "public static class DsRot { "
            + "[DllImport(\"ole32.dll\")] static extern int GetRunningObjectTable(int r, out IRunningObjectTable t); "
            + "[DllImport(\"ole32.dll\")] static extern int CreateBindCtx(int r, out IBindCtx c); static List<int> pids = new List<int>(); "
            + "public static List<int> Pids() { return pids; } "
            + "public static List<object> Dtes() { List<object> res = new List<object>(); pids = new List<int>(); IRunningObjectTable rot; "
            + "if (GetRunningObjectTable(0, out rot) != 0) return res; IEnumMoniker en; rot.EnumRunning(out en); en.Reset(); IMoniker[] m = new IMoniker[1]; "
            + "while (en.Next(1, m, IntPtr.Zero) == 0) { IBindCtx c; CreateBindCtx(0, out c); string n; m[0].GetDisplayName(c, null, out n); "
            + "if (n != null && n.StartsWith(\"!VisualStudio.DTE\")) { object o; if (rot.GetObject(m[0], out o) == 0 && o != null) { int k; int.TryParse(n.Substring(n.LastIndexOf((char)58) + 1), out k); "
            + "pids.Add(k); res.Add(o); } } } return res; } }'; ";

    /** מחפש ב-Running Object Table את כל מופעי Visual Studio ($d = זה שהפתרון שלו הוא DSVIZ_SLN) */
    static final String FIND = ROT
            + "$sln=[IO.Path]::GetFullPath($env:DSVIZ_SLN); $d=$null; "
            // כש-Visual Studio עסוק ("Working on it") הוא דוחה את הקריאה — מנסים שוב; אין אף Visual Studio פתוח — מיד
            + "for($i=0; $i -lt 6 -and -not $d; $i++){ $all=@([DsRot]::Dtes()); if($all.Count -eq 0){ break }; $busy=$false; "
            + "foreach($o in $all){ try { if($o.Solution.IsOpen -and $o.Solution.FullName -and ([IO.Path]::GetFullPath($o.Solution.FullName) -eq $sln)){ $d=$o; break } } catch { $busy=$true } }; "
            + "if(-not $d){ if(-not $busy){ break }; Start-Sleep -Milliseconds 1500 } }; "
            + "if(-not $d){ Write-Output 'NO-VS-WITH-SOLUTION'; exit 3 }; ";

    /**
     * Visual Studio פתוח עם הפתרון sln: הוא עצמו מוסיף את csproj ושומר את הפתרון. true — הפרויקט נוסף ונשמר (בדקנו בקובץ ה-.sln).
     * false — אין Visual Studio עם הפתרון הזה / לא הצליח: אז הקורא רושם את הפרויקט בקובץ ה-.sln כרגיל.
     */
    public static boolean add(Path sln, Path csproj) {
        if (!enabled() || sln == null) return false;
        String name = csproj.getFileName().toString().replaceFirst("\\.csproj$", "");
        String ps = FIND
                + "for($i=0; $i -lt 20; $i++){ try { $null=$d.Solution.AddFromFile($env:DSVIZ_ARG, $false); break } catch { Write-Output ('RETRY ' + $_); Start-Sleep -Milliseconds 1500 } }; "
                + "if($i -ge 20){ exit 4 }; "
                // שומרים, ובודקים בקובץ ה-.sln עצמו שהפרויקט נרשם (לא — קוד 6, והקורא רושם בקובץ)
                + "for($k=0; $k -lt 10; $k++){ try { $d.Solution.SaveAs($d.Solution.FullName) } catch { Write-Output ('SAVE ' + $_) }; Start-Sleep -Milliseconds 700; "
                + "if(([IO.File]::ReadAllText($sln)).Contains($env:DSVIZ_WANT)){ Write-Output ('OK add ' + $env:DSVIZ_NAME); exit 0 }; Start-Sleep -Milliseconds 800 }; "
                + "Write-Output 'NOT-SAVED'; exit 6";
        int code = powershell(ps, 90, "DSVIZ_SLN", sln.toAbsolutePath().toString(), "DSVIZ_ARG", csproj.toAbsolutePath().toString(),
                "DSVIZ_NAME", name, "DSVIZ_WANT", "\"" + name + "\"");
        return code == 0;
    }

    private static String devenv;

    /** devenv.exe של Visual Studio (vswhere), או null */
    static synchronized String devenv() {
        if (devenv != null) return devenv.isEmpty() ? null : devenv;
        devenv = "";
        String pf = System.getenv("ProgramFiles(x86)");
        if (pf == null) return null;
        File vswhere = new File(pf, "Microsoft Visual Studio\\Installer\\vswhere.exe");
        if (!vswhere.isFile()) return null;
        String[] out = ExercisePipeline.exec(java.util.Arrays.asList(vswhere.getPath(), "-latest", "-products", "*", "-property", "productPath"), null, 20);
        if (out != null && new File(out[0].trim()).isFile()) devenv = out[0].trim();
        return devenv.isEmpty() ? null : devenv;
    }

    /**
     * פתיחה מלאה של תרגיל: Visual Studio עם הפתרון של התרגילים, הפרויקט בתוכו, וכל הקבצים (מחלקת הבסיס, היורשות, Main) פתוחים —
     * לא רק הקובץ של הסעיף. בוחרים את Visual Studio לפי מה שפתוח בו:
     *   - הפתרון של התרגילים כבר פתוח — בו.
     *   - Visual Studio בלי שום פתרון (רק קובץ בודד / מסך ריק) — הפתרון נפתח בו (קודם זה שממנו לחצו על הכפתור — DSVIZ_VS_PID).
     *     קודם נשמרים בו קבצים ששונו, כדי שלא תקפוץ שאלה.
     *   - פתוח פתרון אחר — לא נוגעים בעבודה הזאת: חלון Visual Studio נוסף, עם הפתרון של התרגילים.
     *   - Visual Studio סגור — נפתח עם הפתרון.
     * בלי זה הקובץ היה נפתח לבד (Miscellaneous Files) — בלי הפרויקט, ולא רואים את שאר המחלקות.
     * אחר כך: הפרויקט חסר בפתרון / לא נטען (unloaded) — נוסף; נפתחים הקבצים files, ואחרון focus עם הסמן בשורה line (מ-1);
     * הפרויקט הוא ה-Startup Project; showTree — Solution Explorer נפתח על הפרויקט, עם כל הקבצים שלו.
     * ארוך (עד כמה דקות כש-Visual Studio עולה) — קוראים ברקע. מחזיר true אם הקובץ נפתח בתוך הפתרון.
     */
    public static boolean openExercise(Path sln, Path csproj, java.util.List<File> files, File focus, int line, boolean showTree) {
        if (!enabled() || sln == null || focus == null) return false;
        StringBuilder all = new StringBuilder();
        if (files != null) for (File f : files) if (!f.equals(focus) && f.isFile()) all.append(all.length() == 0 ? "" : "|").append(f.getAbsolutePath());   // | — לא יכול להיות בשם קובץ
        String project = csproj.getFileName().toString().replaceFirst("\\.csproj$", "");
        String dv = devenv();
        int code = powershell(OPEN, 480, "DSVIZ_ACTION", "open", "DSVIZ_SLN", sln.toAbsolutePath().toString(), "DSVIZ_CSPROJ", csproj.toAbsolutePath().toString(),
                "DSVIZ_PROJECT", project, "DSVIZ_REL", relative(sln, csproj), "DSVIZ_FILES", all.toString(), "DSVIZ_FILE", focus.getAbsolutePath(),
                "DSVIZ_LINE", String.valueOf(line), "DSVIZ_SHOW", showTree ? "1" : "0", "DSVIZ_DEVENV", dv == null ? "" : dv);
        return code == 0;
    }

    static final String OPEN = ROT
            + "$sln=[IO.Path]::GetFullPath($env:DSVIZ_SLN); $rel=$env:DSVIZ_REL; $base=[IO.Path]::GetFileNameWithoutExtension($sln); "
            // Rt: מנסה שוב ושוב — Visual Studio עסוק ("Working on it", טוען פתרון) דוחה קריאות
            + "function Rt($n, [scriptblock]$b){ for($i=0; ; $i++){ try { return (& $b) } catch { if($i -ge $n){ Write-Host ('FAILED ' + $_); throw }; Start-Sleep -Milliseconds 1500 } } }; "
            + "function Prop($x, $n){ try { return [string][System.__ComObject].InvokeMember($n, [Reflection.BindingFlags]::GetProperty, $null, $x, $null) } catch { return '' } }; "
            // מה פתוח במופע: הנתיב של הפתרון; '' — כלום (או רק קבצים בודדים); '?' — משהו אחר (פרויקט בלי פתרון שמור)
            + "function SlnOf($o){ if(-not $o.Solution.IsOpen){ return '' }; $f=[string]$o.Solution.FullName; if($f){ return [IO.Path]::GetFullPath($f) }; "
            + "$c=$o.Solution.Projects.Count; for($q=1; $q -le $c; $q++){ if((Prop ($o.Solution.Projects.Item($q)) 'Kind') -ne '{66A2671D-8FB5-11D2-AA7E-00C04F688DDE}'){ return '?' } }; return '' }; "
            + "function Ours(){ foreach($o in @([DsRot]::Dtes())){ try { if((SlnOf $o) -eq $sln){ return $o } } catch {} }; return $null }; "
            + "function Titles(){ @(Get-Process devenv -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like ('*' + $base + '*') }).Count -gt 0 }; "
            + "$d=$null; $empty=$null; $state=''; "
            + "for($t=0; $t -lt 40 -and -not $d; $t++){ $all=@([DsRot]::Dtes()); $pids=@([DsRot]::Pids()); $busy=$false; $empty=$null; "
            + "for($k=0; $k -lt $all.Count; $k++){ try { $s=SlnOf $all[$k]; if($s -eq $sln){ $d=$all[$k]; $state='OURS'; break }; "
            + "if($s -eq '' -and (-not $empty -or ([string]$pids[$k]) -eq $env:DSVIZ_VS_PID)){ $empty=$all[$k] } } catch { $busy=$true } }; "
            + "if($d){ break }; $run=@(Get-Process devenv -ErrorAction SilentlyContinue).Count; "
            // עסוק / עוד עולה: מחכים קצת. כשבכותרת של חלון כבר רואים את הפתרון שלנו — מחכים יותר (לא פותחים אותו פעמיים)
            + "if((Titles) -or ($t -lt 8 -and ($busy -or $run -gt $all.Count))){ Start-Sleep -Milliseconds 1500; continue }; break }; "
            + "if(-not $d -and $empty){ try { "
            + "foreach($x in @($empty.Documents)){ try { if(-not $x.Saved -and [IO.File]::Exists($x.FullName)){ $null=$x.Save() } } catch {} }; "
            + "Rt 5 { $empty.Solution.Open($sln) }; Rt 40 { if((SlnOf $empty) -ne $sln){ throw 'loading' } }; $d=$empty; $state='EMPTY' } catch { Write-Output ('OPEN-IN-EMPTY ' + $_) } }; "
            + "if(-not $d){ $state='NEW'; if($env:DSVIZ_DEVENV){ $null=Start-Process -FilePath $env:DSVIZ_DEVENV -ArgumentList ('\"' + $sln + '\"') } else { Invoke-Item -LiteralPath $sln }; "
            + "for($t=0; $t -lt 150 -and -not $d; $t++){ Start-Sleep -Milliseconds 2000; $d=Ours } }; "
            + "if(-not $d){ Write-Output 'NO-VS'; exit 3 }; Write-Output ('STATE ' + $state); "
            // הפרויקט בתוך הפתרון? לא (נוסף לקובץ אחרי ש-Visual Studio טען אותו), או שלא נטען (הקובץ שלו היה חסר) — מוסיפים
            + "function Proj(){ try { $x=$d.Solution.Item($rel); if($x){ return $x } } catch {}; $c=$d.Solution.Projects.Count; "
            + "for($q=1; $q -le $c; $q++){ $x=$d.Solution.Projects.Item($q); if((Prop $x 'UniqueName') -eq $rel){ return $x } }; return $null }; "
            + "$p=$null; for($t=0; $t -lt 8 -and -not $p; $t++){ try { $p=Proj } catch {}; if(-not $p){ Start-Sleep -Milliseconds 1000 } }; "
            // לאיזה פרויקט שייך הקובץ. המאפיינים של פרויקט לא נקראים מ-PowerShell ישירות (ריקים) — רק דרך ההגדרות של EnvDTE שבאות עם Visual
            // Studio. בלי ההגדרות — מסתפקים בכך שהקובץ מוכר לפתרון
            + "$vsExe=$env:DSVIZ_DEVENV; if(-not $vsExe){ try { $vsExe=@(Get-Process devenv)[0].Path } catch {} }; "
            + "if($vsExe){ foreach($a in 'Microsoft.VisualStudio.Interop.dll','envdte.dll'){ $f=Join-Path (Split-Path $vsExe) ('PublicAssemblies\\' + $a); "
            + "if(-not ('EnvDTE.Project' -as [type]) -and (Test-Path -LiteralPath $f)){ try { Add-Type -Path $f } catch { Write-Output ('INTEROP ' + $_) } } } }; "
            + "$get=[Reflection.BindingFlags]::GetProperty; "
            + "function Loaded($n){ for($t=0; $t -lt $n; $t++){ try { $it=$d.Solution.FindProjectItem($env:DSVIZ_FILE); if($it){ if(-not ('EnvDTE.Project' -as [type])){ return $true }; "
            + "$o=[EnvDTE.ProjectItem].InvokeMember('ContainingProject', $get, $null, $it, $null); if([string][EnvDTE.Project].InvokeMember('UniqueName', $get, $null, $o, $null) -eq $rel){ return $true } } } catch {}; "
            + "Start-Sleep -Milliseconds 1000 }; return $false }; "
            + "function SaveDocs($o){ foreach($x in @($o.Documents)){ try { if(-not $x.Saved -and [IO.File]::Exists($x.FullName)){ $null=$x.Save() } } catch {} } }; "
            + "if(-not $p){ try { Rt 5 { $null=$d.Solution.AddFromFile($env:DSVIZ_CSPROJ, $false) }; Rt 5 { $d.Solution.SaveAs($d.Solution.FullName) }; Write-Output 'ADDED' } catch { Write-Output ('ADD ' + $_) } }; "
            // הפתרון היה פתוח לפני שהשלמנו את ה-‎.csproj‎: הפרויקט "not found", והקבצים שלו פתוחים כקבצים בודדים — טוענים את הפתרון מחדש
            // (קודם נשמר מה ששונה). כשהפתרון נפתח עכשיו — הפרויקט שלם, ורק מחכים שיסיים להיטען
            + "$in=Loaded $(if($state -eq 'OURS'){ 20 } else { 60 }); "
            + "if(-not $in -and $state -eq 'OURS'){ Write-Output 'RELOAD'; try { SaveDocs $d; Rt 5 { $d.Solution.Close($true) }; Rt 5 { $d.Solution.Open($sln) }; Rt 40 { if((SlnOf $d) -ne $sln){ throw 'loading' } }; $in=Loaded 60 } "
            + "catch { Write-Output ('RELOAD-FAILED ' + $_) } }; Write-Output ('LOADED ' + $in); "
            // הקבצים: קודם כל המחלקות, ובסוף הקובץ של הסעיף — הוא הפעיל
            // תרגיל של קובץ אחד: אין קבצים נוספים, ומשתנה סביבה ריק לא קיים ב-Windows ($null) — לכן [string]
            + "$n=0; foreach($f in ([string]$env:DSVIZ_FILES).Split('|')){ if($f){ try { Rt 5 { $null=$d.ItemOperations.OpenFile($f) }; $n++ } catch {} } }; "
            + "$focus={ $null=$d.ItemOperations.OpenFile($env:DSVIZ_FILE); if([int]$env:DSVIZ_LINE -gt 0){ $d.ActiveDocument.Selection.GotoLine([int]$env:DSVIZ_LINE, $true) } }; "
            + "try { Rt 20 $focus } catch { exit 4 }; Write-Output ('FILES ' + ($n + 1)); "
            + "for($j=0; $j -lt 20; $j++){ try { try { $d.Solution.SolutionBuild.StartupProjects=$rel } catch {}; "
            + "$now=(@($d.Solution.SolutionBuild.StartupProjects) -join ','); "
            + "if($now -ne $rel){ try { $d.Solution.Properties.Item('StartupProject').Value=$env:DSVIZ_PROJECT } catch {}; $now=(@($d.Solution.SolutionBuild.StartupProjects) -join ',') }; "
            + "if($now -eq $rel){ Write-Output ('STARTUP ' + $now); break } } catch {}; Start-Sleep -Milliseconds 1500 }; "
            // Solution Explorer על התרגיל — רואים את כל הקבצים שלו; ואז חוזרים לקוד
            + "if($env:DSVIZ_SHOW -eq '1'){ try { $d.ExecuteCommand('View.SolutionExplorer') } catch {}; try { $d.ExecuteCommand('SolutionExplorer.SyncWithActiveDocument'); Write-Output 'TREE' } catch { Write-Output ('SYNC ' + $_) }; "
            + "try { Rt 5 $focus } catch {} }; "
            + "try { $d.MainWindow.Activate() } catch {}; "
            // Visual Studio שעלה עכשיו פותח לפעמים באיחור את הדף "What's new" מעל הקוד (המסמך הפעיל נשאר הקובץ, אבל לא רואים אותו): כמה
            // פעמים בשניות הראשונות מחזירים את הקובץ לחזית — רק אם הוא עדיין המסמך הפעיל (עבר לקובץ אחר — לא נוגעים). הסמן לא זז
            + "if($state -eq 'NEW'){ for($j=0; $j -lt 6; $j++){ Start-Sleep -Milliseconds 2500; try { if([string]$d.ActiveDocument.FullName -eq $env:DSVIZ_FILE){ $d.ActiveDocument.Activate() } else { break } } catch {} }; Write-Output 'FRONT' }; exit 0";

    /** הנתיב של הפרויקט ביחס לתיקיית הפתרון, עם \ — כמו ש-Visual Studio מזהה אותו (UniqueName / StartupProjects) */
    static String relative(Path sln, Path csproj) {
        try {
            return sln.toAbsolutePath().getParent().relativize(csproj.toAbsolutePath()).toString().replace('/', '\\');
        } catch (IllegalArgumentException e) {
            return csproj.toString();
        }
    }

    /**
     * "צור מחלקה": הקובץ החדש file ב-Visual Studio שפתוח עם הפתרון sln. add — פרויקט ישן (‎.NET Framework‎): קודם מוסיפים את הקובץ
     * לפרויקט של near (הקובץ שעבדו עליו — FindProjectItem) ושומרים את הפרויקט; בפרויקט SDK הוא נכלל לבד. אחר כך פותחים אותו
     * בשורה line (מ-1). 0 — הצליח; 3 — אין Visual Studio עם הפתרון; 5 — near לא בפרויקט; אחר — לא הצליח
     */
    public static int addAndOpen(Path sln, File near, File file, int line, boolean add) {
        if (!enabled() || sln == null) return 3;
        String ps = FIND
                + "$f=[IO.Path]::GetFullPath($env:DSVIZ_FILE); "
                + "if($env:DSVIZ_ADD -eq '1'){ for($i=0; $i -lt 10; $i++){ try { "
                + "$it=$d.Solution.FindProjectItem($env:DSVIZ_NEAR); if(-not $it){ Write-Output 'NO-ITEM'; exit 5 }; "
                + "$p=$it.ContainingProject; $null=$p.ProjectItems.AddFromFile($f); try { $p.Save() } catch { Write-Output ('SAVE ' + $_) }; break "
                + "} catch { Write-Output ('RETRY ' + $_); Start-Sleep -Milliseconds 1200 } }; if($i -ge 10){ exit 4 } }; "
                + "for($i=0; $i -lt 10; $i++){ try { $null=$d.ItemOperations.OpenFile($f); "
                + "if([int]$env:DSVIZ_LINE -gt 0){ $d.ActiveDocument.Selection.GotoLine([int]$env:DSVIZ_LINE, $true) }; "
                + "$d.MainWindow.Activate(); Write-Output 'OK class'; exit 0 } catch { Write-Output ('RETRY ' + $_); Start-Sleep -Milliseconds 1200 } }; exit 4";
        return powershell(ps, 90, "DSVIZ_SLN", sln.toAbsolutePath().toString(), "DSVIZ_FILE", file.getAbsolutePath(), "DSVIZ_NEAR",
                near == null ? "" : near.getAbsolutePath(), "DSVIZ_LINE", String.valueOf(line), "DSVIZ_ADD", add ? "1" : "0");
    }

    /** PowerShell עם התסריט מקודד (-EncodedCommand) ומשתני סביבה (שם, ערך, ...). הפלט — ביומן dsviz-vs-dte.txt בתיקייה הזמנית. קוד היציאה, או -1 */
    static int powershell(String script, int timeoutSec, String... env) {
        try {
            String enc = java.util.Base64.getEncoder().encodeToString(("$ProgressPreference='SilentlyContinue'; " + script).getBytes(StandardCharsets.UTF_16LE));
            ProcessBuilder pb = new ProcessBuilder("powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc);
            for (int i = 0; i + 1 < env.length; i += 2) pb.environment().put(env[i], env[i + 1]);
            File log = new File(System.getProperty("java.io.tmpdir"), "dsviz-vs-dte.txt");
            try (java.io.Writer w = new java.io.OutputStreamWriter(new java.io.FileOutputStream(log, true), StandardCharsets.UTF_8)) {
                w.write("--- " + new java.util.Date() + " " + (env.length > 1 ? env[1] + " " : "") + (env.length > 3 ? env[3] : "") + "\n");
            }
            pb.redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.appendTo(log));
            Process p = pb.start();
            p.getOutputStream().close();
            if (!p.waitFor(timeoutSec, java.util.concurrent.TimeUnit.SECONDS)) {
                p.destroyForcibly();
                return -1;
            }
            int code = p.exitValue();
            try (java.io.Writer w = new java.io.OutputStreamWriter(new java.io.FileOutputStream(log, true), StandardCharsets.UTF_8)) {
                w.write("exit " + code + "\n");
            }
            return code;
        } catch (Exception e) {
            return -1;
        }
    }
}
