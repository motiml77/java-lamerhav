# (UTF-8 עם BOM) פתיחת תרגיל מהמאגר ב-Visual Studio 2026 אמיתי — "רואים רק את Cat.cs, בלי Animal ו-Dog" (דיווח של מורה, 12/2026).
# בכל מצב: בסוף הפתרון DataStructures-CS פתוח, הפרויקט של התרגיל בתוכו, כל המחלקות פתוחות, Cat.cs פעיל, והוא פרויקט ההרצה.
#   none   — Visual Studio פתוח על קובץ בודד בלי פתרון (כמו אצל המורה): הפתרון נפתח באותו חלון, ומה שלא נשמר נשמר;
#            ואז: סוגרים את הקבצים, מוחקים את Animal.cs — "פתח את התרגיל" משלים ופותח הכול
#   other  — פתוח פתרון אחר: לא נוגעים בו, חלון נוסף; ואז הכול סגור, ובתרגיל חסרים Animal.cs וה-csproj — "פתח את התרגיל"
#   closed — Visual Studio סגור (הפעלה ראשונה): נפתח עם התרגיל; ואז חלון ריק (בלי פתרון, בלי קובץ) — "פתח את התרגיל"
param([Parameter(Mandatory = $true)][string]$Scenario, [Parameter(Mandatory = $true)][string]$Setup, [Parameter(Mandatory = $true)][string]$Jars, [Parameter(Mandatory = $true)][string]$Out)
. (Join-Path $PSScriptRoot '..\windows-vs-toolbar\vs-helpers.ps1')
Add-Type -TypeDefinition 'using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Runtime.InteropServices.ComTypes;
public static class Rot { [DllImport("ole32.dll")] static extern int GetRunningObjectTable(int r, out IRunningObjectTable t); [DllImport("ole32.dll")] static extern int CreateBindCtx(int r, out IBindCtx c);
public static Dictionary<int, object> All() { var res = new Dictionary<int, object>(); IRunningObjectTable rot; GetRunningObjectTable(0, out rot); IEnumMoniker en; rot.EnumRunning(out en); en.Reset(); var m = new IMoniker[1];
while (en.Next(1, m, IntPtr.Zero) == 0) { IBindCtx c; CreateBindCtx(0, out c); string n; m[0].GetDisplayName(c, null, out n); if (n != null && n.StartsWith("!VisualStudio.DTE")) { object o; int k; int.TryParse(n.Substring(n.LastIndexOf((char)58) + 1), out k); if (rot.GetObject(m[0], out o) == 0 && o != null) res[k] = o; } } return res; } }'
$docs = [Environment]::GetFolderPath('MyDocuments'); $root = Join-Path $docs 'DataStructures-CS'; $sln = Join-Path $root 'DataStructures-CS.sln'
$dsviz = Join-Path $env:LOCALAPPDATA 'DSViz'; $q = 'inheritance-override-say'
$null = PickVs ''
$pa = Join-Path $script:vsInst.installationPath 'Common7\IDE\PublicAssemblies'
foreach ($a in 'Microsoft.VisualStudio.Interop.dll', 'envdte.dll') { if (-not ('EnvDTE.Project' -as [type]) -and (Test-Path "$pa\$a")) { try { Add-Type -Path "$pa\$a" } catch { Info "${a}: $_" } } }
Info "EnvDTE.Project: $(('EnvDTE.Project' -as [type]).Assembly.FullName)"
Log "== $Scenario · $script:vsLabel"
$code = InstallDsviz $Setup '/S /LANG=cs' 'ההתקנה'
Check 'install' ($code -eq 0 -and (Test-Path $sln)) 'DSViz הותקן, ויש פתרון DataStructures-CS'
New-Item -ItemType Directory -Force (Join-Path $dsviz 'lab') | Out-Null
Copy-Item (Join-Path $Jars 'dsviz-bank-vs.jar') (Join-Path $dsviz 'lab') -Force
$cp = "$(Join-Path $dsviz 'lab\dsviz-bank-vs.jar');$(Join-Path $dsviz 'dsviz.jar');$(Join-Path $Jars 'cls')"

# ממתין לחלון של Visual Studio, ומדלג על מסכי ההפעלה הראשונה בכל החלונות
function SkipAll() { foreach ($p in @(Get-Process devenv -ErrorAction SilentlyContinue)) { SkipFirstRun $p.Id | Out-Null } }
function OpenVs([string]$what, [string]$title) {
    $a = @{ FilePath = $script:devenv; PassThru = $true }; if ($what) { $a.ArgumentList = "`"$what`"" }
    $p = Start-Process @a
    for ($i = 0; $i -lt 100; $i++) { Start-Sleep 3; SkipAll; $p.Refresh(); if ($p.MainWindowTitle -like "*$title*Microsoft Visual Studio*" -and [Rot]::All().ContainsKey($p.Id)) { break } }
    Start-Sleep 15; SkipAll
    Info "Visual Studio [$($p.Id)]: $($p.MainWindowTitle)"
    return $p
}
function Tool([string]$mode, [int]$fromPid = 0) {
    $res = Join-Path $Out "tool-$mode-$([DateTime]::Now.Ticks).txt"
    if ($fromPid) { $env:DSVIZ_VS_PID = "$fromPid" } else { $env:DSVIZ_VS_PID = '' }
    $j = Start-Process (Join-Path $dsviz 'jdk\bin\java.exe') -PassThru -NoNewWindow -RedirectStandardOutput "$res.out" -RedirectStandardError "$res.err" `
        -ArgumentList "-Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp `"$cp`" il.lamerhav.dsviz.VsOpenIt `"$root`" $mode $q `"$res`""
    for ($i = 0; $i -lt 280 -and -not $j.HasExited; $i++) { Start-Sleep 2; if ($i % 3 -eq 0) { SkipAll } }
    if (-not $j.HasExited) { Stop-Process -Id $j.Id -Force }
    $r = if (Test-Path $res) { @(Get-Content $res -Encoding utf8) } else { @('', '', '') }
    $script:lastTool = $r
    Info "הכלי ($mode): $($r -join ' · ')"
    if (Test-Path "$res.out") { Get-Content "$res.out" -Encoding utf8 | Select-Object -Last 5 | ForEach-Object { Info "   $_" } }
    if (Test-Path "$res.err") { Get-Content "$res.err" -Encoding utf8 | Select-Object -Last 8 | ForEach-Object { Info "   $_" } }
    foreach ($f in 'dsviz-vs-dte.txt', 'dsviz-bank-dte.txt') { $l = Join-Path $env:TEMP $f; if (Test-Path $l) { Get-Content $l -Encoding utf8 | ForEach-Object { Info "   [$f] $_" }; Remove-Item $l -Force -ErrorAction SilentlyContinue } }
    return $r[0]
}
function State() {
    $all = [Rot]::All(); $res = @()
    foreach ($k in $all.Keys) {
        for ($t = 0; $t -lt 20; $t++) {
            try {
                $d = $all[$k]
                $res += [pscustomobject]@{ pid = $k; dte = $d; sln = [string]$d.Solution.FullName; docs = @($d.Documents | ForEach-Object { [IO.Path]::GetFileName($_.FullName) } | Sort-Object)
                    active = $(if ($d.ActiveDocument) { [IO.Path]::GetFileName($d.ActiveDocument.FullName) } else { '' }); startup = (@($d.Solution.SolutionBuild.StartupProjects) -join ',') }
                break
            } catch { Start-Sleep 1 }
        }
    }
    foreach ($x in $res) { Info ("   VS[{0}] sln={1} docs={2} active={3} startup={4}" -f $x.pid, $x.sln, ($x.docs -join ','), $x.active, $x.startup) }
    return $res
}
# הבדיקה המשותפת: מה המורה רואה בסוף
function Good([string]$id, [string]$dir) {
    Start-Sleep 5; Shot $id
    $name = if ($dir) { Split-Path $dir -Leaf } else { '?' }
    $st = @(State); $o = @($st | Where-Object { $_.sln -eq $sln })
    Check "$id-solution" ($o.Count -eq 1) 'הפתרון DataStructures-CS פתוח — בחלון אחד בדיוק' "$($o.Count)"
    if ($o.Count -eq 0) { return $null }
    $o = $o[0]
    $want = 'Animal.cs', 'Cat.cs', 'Dog.cs', 'Program.cs'
    Check "$id-files" (@($want | Where-Object { $o.docs -notcontains $_ }).Count -eq 0) 'כל המחלקות פתוחות: Animal, Cat, Dog, Program' ($o.docs -join ',')
    Check "$id-active" ($o.active -eq 'Cat.cs') 'הקובץ של הסעיף (Cat.cs) הוא הפעיל' $o.active
    # מה באמת מוצג: הלשונית הפעילה (הדף What's new של Visual Studio לא מסתיר את הקוד)
    $sel = @(); for ($t = 0; $t -lt 8; $t++) {
        $sel = @(VsElements $o.pid | Where-Object { (ElType $_) -match 'TabItem' } | Where-Object { try { $_.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Current.IsSelected } catch { $false } } | ForEach-Object { ElName $_ })
        if ($sel -match '^Cat\.cs') { break }; Start-Sleep 2 }
    Check "$id-front" (@($sel -match '^Cat\.cs').Count -gt 0 -and @($sel -match "What.s new").Count -eq 0) 'הקוד של Cat.cs הוא מה שרואים על המסך' ($sel -join ' ; ')
    Check "$id-startup" ($o.startup -eq "Exercises\$name\$name.csproj") "פרויקט ההרצה הוא $name" $o.startup
    # הקובץ שייך לפרויקט (ולא Miscellaneous Files), וב-Solution Explorer רואים את כל המחלקות
    # (מאפיינים של פרויקט C# לא נקראים ב-PowerShell — דרך ההגדרות של EnvDTE שבאות עם Visual Studio)
    $owner = ''
    for ($t = 0; $t -lt 10 -and -not $owner; $t++) { try { $err = ''; $it = $o.dte.Solution.FindProjectItem((Join-Path $dir 'Animal.cs')); $pr = [EnvDTE.ProjectItem].InvokeMember('ContainingProject', [Reflection.BindingFlags]::GetProperty, $null, $it, $null); $owner = [string][EnvDTE.Project].InvokeMember('UniqueName', [Reflection.BindingFlags]::GetProperty, $null, $pr, $null) } catch { $err = "$_" }; if (-not $owner) { Start-Sleep 2 } }
    Check "$id-project" ($owner -eq "Exercises\$name\$name.csproj") 'Animal.cs הוא חלק מהפרויקט (לא Miscellaneous Files)' "'$owner' $err"
    $tree = @()
    for ($t = 0; $t -lt 8; $t++) { $tree = @(VsElements $o.pid | Where-Object { (ElType $_) -match 'TreeItem' } | ForEach-Object { ElName $_ }); if (@($want | Where-Object { $w = $_; -not ($tree -match [regex]::Escape($w)) }).Count -eq 0) { break }; Start-Sleep 3 }
    Check "$id-tree" (@($want | Where-Object { $w = $_; -not ($tree -match [regex]::Escape($w)) }).Count -eq 0) 'ב-Solution Explorer רואים את כל קובצי התרגיל' (($tree | Select-Object -First 40) -join ' ; ')
    $dlg = @(VsElements $o.pid | Where-Object { (ElName $_) -match 'File Modification Detected|Save changes to|inconsistent line endings' })
    Check "$id-quiet" ($dlg.Count -eq 0) 'בלי שום שאלה של Visual Studio (Reload / שמירה)' (($dlg | ForEach-Object { ElName $_ }) -join ' ; ')
    Shot "$id-end"
    return $o
}
function Build([string]$id, [string]$dir) {
    $name = Split-Path $dir -Leaf
    $b = & (Join-Path $script:vsInst.installationPath 'MSBuild\Current\Bin\amd64\MSBuild.exe') (Join-Path $dir "$name.csproj") /restore /nologo /v:m 2>&1
    $err = @($b | Where-Object { $_ -match 'error (CS|NETSDK|MSB)' -and $_ -notmatch 'CS0161' })   # הפעולה של הסעיף עוד ריקה — "לא כל הנתיבים מחזירים ערך"
    Check "$id-build" ($err.Count -eq 0) 'הפרויקט נבנה עם כל המחלקות (חוץ מהפעולה שהתלמיד עוד לא כתב)' ($err | Select-Object -First 3)
}
function CloseAll() { foreach ($p in @(Get-Process devenv -ErrorAction SilentlyContinue)) { $p.CloseMainWindow() | Out-Null }; Start-Sleep 12; Get-Process devenv -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 4 }

$mine = Join-Path $docs 'Lesson'; New-Item -ItemType Directory -Force $mine | Out-Null
if ($Scenario -eq 'none') {
    $loose = Join-Path $mine 'Loose.cs'; "class Loose { }" | Set-Content $loose -Encoding utf8
    $vsP = OpenVs $loose 'Loose'
    try { $d = [Rot]::All()[$vsP.Id]; $d.ActiveDocument.Selection.EndOfDocument($false); $d.ActiveDocument.Selection.Insert("// not saved yet`r`n") } catch { Info "הקלדה: $_" }
    Shot 'none-before'
    $dir = Tool 'create' $vsP.Id
    $o = Good 'none' $dir
    Check 'none-same-window' ($o -and $o.pid -eq $vsP.Id -and @(Get-Process devenv).Count -eq 1) 'באותו Visual Studio — לא נפתח עוד חלון' "$(@(Get-Process devenv).Count)"
    Check 'none-saved' ((Get-Content $loose -Raw) -match 'not saved yet') 'מה שלא נשמר בקובץ הבודד — נשמר'
    if ($o) {
        Build 'none' $dir
        $before = Get-Content (Join-Path $dir 'Animal.cs') -Raw
        try { $o.dte.Documents.CloseAll(2) } catch { Info "CloseAll: $_" }
        Remove-Item (Join-Path $dir 'Animal.cs'); Start-Sleep 4
        $null = Tool 'open' $vsP.Id
        $null = Good 'again' $dir
        Check 'again-restored' ((Test-Path (Join-Path $dir 'Animal.cs')) -and (Get-Content (Join-Path $dir 'Animal.cs') -Raw) -eq $before) 'מחלקת הבסיס שנמחקה חזרה בדיוק כמו שהייתה'
        Build 'again' $dir
        # תרגיל של קובץ אחד (רוב המאגר, וכל "שליחת תרגיל" קצרה): אין קבצים נוספים לפתוח — הקובץ נפתח בתוך הפתרון, פעיל, עם הסמן,
        # והפרויקט שלו הוא פרויקט ההרצה (12/2026: רשימת קבצים ריקה הפילה את הפתיחה, והקובץ לא נפתח)
        $q = 'stack-sum-size'
        $dir1 = Tool 'create' $vsP.Id
        Start-Sleep 5; Shot 'single'
        $name1 = if ($dir1) { Split-Path $dir1 -Leaf } else { '?' }
        $cs1 = @(Get-ChildItem $dir1 -Filter '*.cs' -ErrorAction SilentlyContinue | ForEach-Object Name)
        Info "תרגיל של קובץ אחד: $name1 · $($cs1 -join ',')"
        Check 'single-dte' ("$($script:lastTool[1])" -match 'DTE 0') 'תרגיל של קובץ אחד: הפתיחה ב-Visual Studio הצליחה (בלי נפילה לפתיחה של קובץ בודד)' "$($script:lastTool[1])"
        $s1 = @(State | Where-Object { $_.sln -eq $sln })
        Check 'single-solution' ($s1.Count -eq 1 -and $s1[0].pid -eq $vsP.Id) 'באותו חלון, בתוך הפתרון' "$($s1.Count)"
        if ($s1.Count -ge 1) {
            Check 'single-active' ($cs1 -contains $s1[0].active) 'הקובץ של התרגיל הוא הפעיל' $s1[0].active
            Check 'single-startup' ($s1[0].startup -eq "Exercises\$name1\$name1.csproj") "פרויקט ההרצה הוא $name1" $s1[0].startup
            $line1 = 0; try { $line1 = [int]$s1[0].dte.ActiveDocument.Selection.CurrentLine } catch { Info "שורה: $_" }
            Check 'single-cursor' ($line1 -gt 1) 'הסמן בשורה של הסעיף (לא בראש הקובץ)' "$line1"
        }
    }
} elseif ($Scenario -eq 'other') {
    Push-Location $mine; & dotnet new console -n MyLesson --no-restore 2>&1 | Out-Null; & dotnet new sln -n MyLesson --format sln 2>&1 | Out-Null
    if (-not (Test-Path 'MyLesson.sln')) { & dotnet new sln -n MyLesson 2>&1 | Out-Null }
    & dotnet sln MyLesson.sln add MyLesson 2>&1 | Out-Null; Pop-Location
    $vsP = OpenVs (Join-Path $mine 'MyLesson.sln') 'MyLesson'
    $dir = Tool 'create' $vsP.Id
    $o = Good 'other' $dir
    $first = @(State | Where-Object { $_.pid -eq $vsP.Id })
    Check 'other-untouched' ($first.Count -eq 1 -and $first[0].sln -like '*MyLesson.sln') 'הפתרון של המורה נשאר פתוח בחלון שלו, בלי שינוי' "$($first.sln)"
    if ($dir) {
        Build 'other' $dir
        CloseAll
        Remove-Item (Join-Path $dir 'Animal.cs'), (Join-Path $dir "$(Split-Path $dir -Leaf).csproj")
        $null = Tool 'open'
        $null = Good 'missing' $dir
        Build 'missing' $dir
    }
} else {
    $dir = Tool 'create'
    $null = Good 'closed' $dir
    if ($dir) {
        Build 'closed' $dir
        CloseAll
        $vsP = OpenVs '' ''
        Shot 'empty-before'
        $null = Tool 'open' $vsP.Id
        $o = Good 'empty' $dir
        Check 'empty-same-window' ($o -and $o.pid -eq $vsP.Id) 'חלון ריק של Visual Studio: התרגיל נפתח בו'
        # הפתרון פתוח אבל הפרויקט לא נטען (ה-csproj נמחק לפני ש-Visual Studio עלה) — הפרויקט חוזר ונטען
        CloseAll
        Remove-Item (Join-Path $dir "$(Split-Path $dir -Leaf).csproj")
        $vsP = OpenVs $sln 'DataStructures-CS'
        Shot 'unloaded-before'
        $null = Tool 'open' $vsP.Id
        $o = Good 'unloaded' $dir
        Check 'unloaded-same-window' ($o -and $o.pid -eq $vsP.Id) 'באותו חלון'
        Build 'unloaded' $dir
    }
}
Log "== סיכום ($Scenario): $script:fails כישלונות"
Save-Summary
exit $script:fails
