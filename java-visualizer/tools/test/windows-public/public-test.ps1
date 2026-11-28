# (UTF-8 עם BOM)
# בדיקת ההתקנה הציבורית (DSViz-Setup.exe — כולל את מאגר התרגילים והכניסה) על Windows אמיתי של GitHub.
#   -Scenario fresh    התקנה חדשה (/S) ואז עדכון שני (/S /UPDATE) — בלי כפילות; ואז הסרה
#   -Scenario upgrade  קודם ההתקנה הציבורית הנוכחית מ-master (בלי מאגר), ואז החדשה כמו שהעדכון האוטומטי מריץ: /S /UPDATE
#   -Scenario lab      קודם DSViz-Lab-Setup.exe הישן (הוצאה lab-test — מתקין את המאגר בדרך הישנה), ואז החדשה: /S /UPDATE
#   -Scenario labwrap  DSViz-Lab-Setup.exe החדש (עטיפה דקה, נבנית כאן עם NSIS) על מחשב נקי
#   -Scenario vsbusy   עדכון בזמן ש-Visual Studio "עסוק": devenv /updateconfiguration ברקע (מושלם) / Visual Studio פתוח (לא הושלם, עם הסיבה)
# מה אמיתי: ההתקנות עצמן, Visual Studio (הקיצורים, ה-jar, חלון הכניסה של המאגר), ההסרה. מה מדומה: Eclipse (תיקייה עם eclipse.exe ו-JDT מדומים
# בתיקיית המשתמש) ו-IntelliJ (תיקיית הגדרות IdeaIC2024.2 ב-APPDATA) — אין אותם על המחשב של GitHub, ולכן נבדק רק שהקבצים הגיעו למקום הנכון.
param([string]$Scenario = 'fresh', [string]$Setup, [string]$Out, [int64]$Build = 0,
      [string]$OldUrl = 'https://raw.githubusercontent.com/motiml77/java-lamerhav/master/java-visualizer/release/DSViz-Setup.exe',
      [string]$LabUrl = 'https://github.com/motiml77/java-lamerhav/releases/download/lab-test/DSViz-Lab-Setup.exe',
      [string]$LabNsi,
      # גרסת בדיקה עם ערוץ עדכון משלה (CHANNEL ב-build-all.sh): הכתובת שצריכה להיות ב-channel.txt; ריק — הגרסה הרגילה (בלי הקובץ)
      [string]$Channel = '')
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
New-Item -ItemType Directory -Force $Out | Out-Null
$script:fails = 0
function Check([string]$s, [bool]$c) { if ($c) { Write-Host "  ok   $s" } else { $script:fails++; Write-Host "  FAIL $s" } }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function WaitTitle([scriptblock]$ok, [int]$sec) {
    $end = (Get-Date).AddSeconds($sec)
    do {
        $script:titles = @(Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.MainWindowTitle })
        if (& $ok) { Start-Sleep 2; return $true }
        Start-Sleep 1
    } while ((Get-Date) -lt $end)
    return $false
}
function Shot([string]$name) {
    $b = [Windows.Forms.SystemInformation]::VirtualScreen
    $bmp = New-Object Drawing.Bitmap $b.Width, $b.Height
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
    $bmp.Save((Join-Path $Out "$name.png"), [Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
}
function Download([string]$url, [string]$to) {
    for ($i = 1; $i -le 3; $i++) {
        try { Invoke-WebRequest -Uri $url -OutFile $to -UseBasicParsing -TimeoutSec 900; if ((Get-Item $to).Length -gt 50MB) { return } } catch { Write-Host "  הורדה נכשלה ($i): $($_.Exception.Message)" }
    }
    throw "לא ירד: $url"
}
# אבחון: מה רץ במחשב בזמן התקנה — כל 3 שניות, רק שינויים (תהליך שהופיע / נעלם), עם הזמן מתחילת ההתקנה. אלה התהליכים שההתקנה
# מחכה להם או מתנגשת בהם: Visual Studio (devenv — "פתוח" ⇒ העדכון "לא הושלם"), VSIXInstaller, Eclipse, התקנה אחרת של DSViz, PowerShell של DSViz
$script:traceNo = 0
function StartTrace([string]$file) {
    return Start-Job -ArgumentList $file -ScriptBlock {
        param($f)
        $t0 = Get-Date; $prev = @{}
        while ($true) {
            $now = @{}
            Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
                $_.Name -match '^(devenv|VSIXInstaller|eclipse|DSViz[\w.-]*|old-setup|Microsoft\.ServiceHub[\w.]*|ServiceHub[\w.]*|Code|msiexec|vs_installer\w*|setup|idea64|javaw?)\.exe$|^ns\w+\.tmp$' -or
                ($_.Name -eq 'powershell.exe' -and [string]$_.CommandLine -match 'dsviz|DSViz')
            } | ForEach-Object {
                $c = [string]$_.CommandLine
                $now[[string]$_.ProcessId] = ('[{0}<{1}] {2}  {3}' -f $_.ProcessId, $_.ParentProcessId, $_.Name, $c.Substring(0, [Math]::Min(170, $c.Length)))
            }
            $s = [int]((Get-Date) - $t0).TotalSeconds
            foreach ($k in $now.Keys) { if (-not $prev.ContainsKey($k)) { Add-Content -LiteralPath $f -Value ('{0,4}s + {1}' -f $s, $now[$k]) -Encoding UTF8 } }
            foreach ($k in $prev.Keys) { if (-not $now.ContainsKey($k)) { Add-Content -LiteralPath $f -Value ('{0,4}s - {1}' -f $s, $prev[$k]) -Encoding UTF8 } }
            $prev = $now
            Start-Sleep 3
        }
    }
}
function Run([string]$exe, [string]$a) {
    # מחכים להתקנה עצמה, לא לתהליכי המשנה שלה (כמו update.ps1 אצל משתמשים): "-Wait" מחכה גם לכל צאצא, והמתקין של Visual Studio
    # (VSIXInstaller) משאיר לפעמים שירות רקע (Microsoft.ServiceHub.Controller) שחי עוד דקות ארוכות — והבדיקה נתקעה עד גבול הזמן.
    # גבול: 25 דקות להתקנה אחת; התקנה שלא נגמרת — כישלון, עם רשימת התהליכים שרצים
    $script:traceNo++
    $trace = Join-Path $Out ("trace-{0}-{1}.txt" -f $script:traceNo, ((Split-Path $exe -Leaf) -replace '\.exe$', ''))
    Set-Content -LiteralPath $trace -Value "$(Split-Path $exe -Leaf) $a — $(Get-Date -Format 'HH:mm:ss')" -Encoding UTF8
    $tj = StartTrace $trace
    Start-Sleep 2   # שהדגימה הראשונה (מה רץ לפני ההתקנה) תיכנס
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $script:p = Start-Process $exe -ArgumentList $a -PassThru
    $null = $script:p.Handle   # בלי זה ExitCode ריק אחרי WaitForExit
    if (-not $script:p.WaitForExit(25 * 60 * 1000)) {
        Write-Host "  FAIL $(Split-Path $exe -Leaf) $a — לא הסתיים תוך 25 דקות. תהליכים:"
        Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'DSViz|setup|powershell|devenv|VSIX|ServiceHub|java|tasklist|cmd' } |
            ForEach-Object { Write-Host ("     [{0}] {1}  {2}" -f $_.ProcessId, $_.Name, ([string]$_.CommandLine).Substring(0, [Math]::Min(160, ([string]$_.CommandLine).Length))) }
        try { $script:p.Kill() } catch { }
        Stop-Job $tj -ErrorAction SilentlyContinue; Remove-Job $tj -Force -ErrorAction SilentlyContinue
        $script:fails++
        return -1
    }
    Start-Sleep 3
    Stop-Job $tj -ErrorAction SilentlyContinue; Remove-Job $tj -Force -ErrorAction SilentlyContinue
    Write-Host "  $(Split-Path $exe -Leaf) $a — $([int]$sw.Elapsed.TotalSeconds) שניות, קוד $($script:p.ExitCode)"
    # מה רץ בזמן ההתקנה (תהליכים שהופיעו / נעלמו); Visual Studio פתוח בזמן עדכון — הסיבה הנפוצה ל"לא הושלם"
    $tl = @(Get-Content -LiteralPath $trace -Encoding UTF8 | Select-Object -Skip 1)
    $hot = @($tl | Where-Object { $_ -match '\] (devenv|VSIXInstaller|eclipse|DSViz-Setup-\d+|vs_installer\w*)\.exe' })
    Write-Host "     תהליכים בזמן ההתקנה: $($tl.Count) שינויים (trace-$($script:traceNo)); devenv / VSIXInstaller / Eclipse / התקנה אחרת: $($hot.Count)"
    $hot | Select-Object -First 16 | ForEach-Object { Write-Host "       $_" }
    return $script:p.ExitCode
}
# אבחון אחרי התקנה: האם העדכון סומן "לא הושלם" ולמה (update-incomplete.txt), מה קרה בהתקנת סרגל הכלים, ומה עוד רץ
$script:vsixLines = 0
function InstallState([string]$when) {
    $inc = Join-Path $d 'update-incomplete.txt'
    $why = if (Test-Path $inc) { ((Get-Content $inc -Raw) -replace "`r?`n", ' | ').Trim() } else { '(אין)' }
    Write-Host "     [$when] update-incomplete.txt: $why"
    $vl = Join-Path $d 'vsix-install.log'
    if (Test-Path $vl) {
        $all = @(Get-Content $vl -Encoding UTF8)
        $all | Select-Object -Skip ([Math]::Min($script:vsixLines, $all.Count)) | Select-Object -Last 10 | ForEach-Object { Write-Host "     vsix-install.log: $_" }
        $script:vsixLines = $all.Count
    }
    $run = @(Get-Process -Name devenv, VSIXInstaller, eclipse -ErrorAction SilentlyContinue | ForEach-Object { "$($_.ProcessName)[$($_.Id)]" })
    Write-Host "     פתוחים עכשיו (devenv / VSIXInstaller / eclipse): $(if ($run.Count) { $run -join ', ' } else { 'אין' })"
}
function SaveLogs {
    foreach ($f in 'vsix-install.log', 'update.log', 'update-incomplete.txt', 'build.txt') {
        $p = Join-Path $d $f
        if (Test-Path $p) { Copy-Item $p (Join-Path $Out "dsviz-$f") -Force -ErrorAction SilentlyContinue }
    }
    $ld = Join-Path $Out 'vsix-logs'
    New-Item -ItemType Directory -Force $ld | Out-Null
    Get-ChildItem (Join-Path $d 'logs') -Filter '*.log' -ErrorAction SilentlyContinue | Copy-Item -Destination $ld -Force -ErrorAction SilentlyContinue
    Get-ChildItem $env:TEMP -Filter 'dd_VSIXInstaller*.log' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime | Select-Object -Last 8 |
        Copy-Item -Destination $ld -Force -ErrorAction SilentlyContinue
}
function TreeHash([string]$d) {
    if (-not (Test-Path -LiteralPath $d)) { return '' }
    $d = (Resolve-Path -LiteralPath $d).Path.TrimEnd('\')
    return ((Get-ChildItem -LiteralPath $d -Recurse -File | ForEach-Object { $_.FullName.Substring($d.Length) + '|' + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash } | Sort-Object) -join "`n")
}

$d = Join-Path $env:LOCALAPPDATA 'DSViz'
$desk = [Environment]::GetFolderPath('Desktop')
$ecl = Join-Path $env:USERPROFILE 'eclipse-sim'
$ijCfg = Join-Path $env:APPDATA 'JetBrains\IdeaIC2024.2'
$lnk1 = Join-Path $desk 'מאגר תרגילים C#.lnk'
$lnk2 = Join-Path $desk 'השאלה — מאגר תרגילים C#.lnk'
# מהגרסה עם "מודלים חישוביים": המאגר ל-Visual Studio נפתח מהסרגל של DSViz, והקיצורים עברו לתפריט התחלה (בשביל Rider)
$menuDir = Join-Path ([Environment]::GetFolderPath('Programs')) 'מבני נתונים'
$mnu1 = Join-Path $menuDir 'מאגר תרגילים C#.lnk'
$mnu2 = Join-Path $menuDir 'השאלה — מאגר תרגילים C#.lnk'
$labKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\DSViz-Lab'
$lnkAut = Join-Path $desk 'מודלים חישוביים.lnk'
$script:autData = $false

# "מודלים חישוביים": הקיצור היחיד של DSViz בשולחן העבודה, והוא מפעיל את המשגר המקומי (שרת על 127.0.0.1 + חלון)
function CheckAutomata([string]$shot) {
    Check 'הקיצור "מודלים חישוביים" נוצר בשולחן העבודה' (Test-Path $lnkAut)
    $known = @('מודלים חישוביים.lnk')
    $others = @(Get-ChildItem $desk -Filter '*.lnk' -ErrorAction SilentlyContinue | Where-Object {
        $_.Name -notin $known -and ((New-Object -ComObject WScript.Shell).CreateShortcut($_.FullName).TargetPath + ' ' +
            (New-Object -ComObject WScript.Shell).CreateShortcut($_.FullName).Arguments) -match 'DSViz|dsviz' })
    Check "אין קיצורים אחרים של DSViz בשולחן העבודה ($(($others | ForEach-Object Name) -join ', '))" ($others.Count -eq 0)
    if (-not (Test-Path $lnkAut)) { return }
    $sc = (New-Object -ComObject WScript.Shell).CreateShortcut($lnkAut)
    Write-Host "  קיצור (WScript): '$($sc.TargetPath)' '$($sc.Arguments)' (תיקייה: '$($sc.WorkingDirectory)')"
    try {
        $fi = (New-Object -ComObject Shell.Application).NameSpace($desk).ParseName('מודלים חישוביים.lnk')
        $gl = $fi.GetLink
        Write-Host "  קיצור (Shell): '$($gl.Path)' '$($gl.Arguments)' (תיקייה: '$($gl.WorkingDirectory)')"
        Check "יעד הקיצור הוא javaw.exe קיים ($($gl.Path))" (($gl.Path -match 'javaw\.exe$') -and (Test-Path -LiteralPath $gl.Path))
    } catch { Write-Host "  קיצור (Shell): $($_.Exception.Message)" }
    # אבחון: אותה פקודה כמו בקיצור, עם java.exe ופלט לקובץ (20 שניות), ואז סוגרים
    $dbgOut = Join-Path $Out 'automata-direct.txt'
    $pj = Start-Process (Join-Path $d 'jdk\bin\java.exe') -ArgumentList '-cp', '"automata\dsviz-automata.jar;dsviz.jar"', 'il.lamerhav.dsviz.AutomataLauncher' `
        -WorkingDirectory $d -RedirectStandardOutput $dbgOut -RedirectStandardError "$dbgOut.err" -PassThru
    Start-Sleep 20
    Write-Host "  הפעלה ישירה (java.exe): יצא=$($pj.HasExited) קוד=$(if ($pj.HasExited) { $pj.ExitCode })"
    Get-Content $dbgOut, "$dbgOut.err" -ErrorAction SilentlyContinue | Select-Object -First 30 | ForEach-Object { Write-Host "    | $_" }
    Write-Host "  automata-data: $((Get-ChildItem (Join-Path $d 'automata-data') -ErrorAction SilentlyContinue | ForEach-Object Name) -join ', ')"
    Get-CimInstance Win32_Process -Filter "Name='javaw.exe' OR Name='java.exe'" | Where-Object { $_.CommandLine -match 'AutomataLauncher' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep 3
    Start-Process $lnkAut
    $portFile = Join-Path $d 'automata-data\port'
    $end = (Get-Date).AddSeconds(60); $code = 0; $port = ''
    do {
        Start-Sleep 2
        if (Test-Path $portFile) {
            $port = (Get-Content $portFile -Raw).Trim()
            try { $code = (Invoke-WebRequest "http://127.0.0.1:$port/" -UseBasicParsing -TimeoutSec 5).StatusCode } catch { $code = 0 }
        }
    } while ($code -ne 200 -and (Get-Date) -lt $end)
    Check "הקיצור הפעיל את המשגר: http://127.0.0.1:$port/ עונה (קוד $code)" ($code -eq 200)
    try { $api = Invoke-WebRequest "http://127.0.0.1:$port/api/access" -UseBasicParsing -TimeoutSec 5; $apiCode = $api.StatusCode } catch { $apiCode = [int]$_.Exception.Response.StatusCode }
    Check "ה-API המקומי דורש מפתח (בלי X-DSViz-Token: קוד $apiCode)" ($apiCode -ge 400 -and $apiCode -lt 500)
    $win = WaitTitle { $script:titles -match 'מודלים חישוביים' } 40
    Write-Host "  חלונות: $($script:titles -join ' ; ')"
    Check 'נפתח חלון "מודלים חישוביים"' $win
    Shot $shot
    $script:autData = Test-Path (Join-Path $d 'automata-data')
    Get-CimInstance Win32_Process -Filter "Name='javaw.exe' OR Name='java.exe'" | Where-Object { $_.CommandLine -match 'AutomataLauncher' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}

# --- מדמים Eclipse (ל-Java, עם JDT) ו-IntelliJ IDEA 2024.2
New-Item -ItemType Directory -Force "$ecl\plugins", "$ecl\dropins", "$ecl\configuration" | Out-Null
Copy-Item "$env:WINDIR\System32\find.exe" "$ecl\eclipse.exe" -Force
Set-Content "$ecl\plugins\org.eclipse.jdt.core_3.38.0.jar" 'sim'
Set-Content "$ecl\eclipse.ini" "-vmargs`r`n-Xmx512m"
New-Item -ItemType Directory -Force "$ijCfg\plugins" | Out-Null
Write-Host "מדומים: Eclipse ב-$ecl, IntelliJ ב-$ijCfg"

function BankState {
    $ecb = @(Get-ChildItem "$ecl\dropins" -Filter 'il.lamerhav.dsviz.bank_*.jar' -ErrorAction SilentlyContinue)
    return [pscustomobject]@{
        EclBank = $ecb.Count
        EclBankHash = $(if ($ecb.Count) { (Get-FileHash $ecb[0].FullName).Hash } else { '' })
        EclMain = @(Get-ChildItem "$ecl\dropins" -Filter 'il.lamerhav.dsviz_*.jar' -ErrorAction SilentlyContinue).Count
        IjBank = TreeHash "$ijCfg\plugins\dsviz-bank-intellij"
        IjMain = Test-Path "$ijCfg\plugins\dsviz-intellij\lib"
        VsJar = $(if (Test-Path "$d\lab\dsviz-bank-vs.jar") { (Get-FileHash "$d\lab\dsviz-bank-vs.jar").Hash } else { '' })
    }
}
function CheckBank([string]$when, $st) {
    Check "$when — Eclipse: מאגר אחד ב-dropins (בלי כפילות)" ($st.EclBank -eq 1)
    Check "$when — Eclipse: גם התוסף הראשי (אחד)" ($st.EclMain -eq 1)
    Check "$when — IntelliJ: התוסף הראשי והמאגר (dsviz-bank-intellij\lib\*.jar)" ($st.IjMain -and ((Get-ChildItem "$ijCfg\plugins\dsviz-bank-intellij\lib" -Filter *.jar -ErrorAction SilentlyContinue).Count -ge 1))
    Check "$when — Visual Studio: lab\dsviz-bank-vs.jar" ($st.VsJar -ne '')
    Check "$when — Visual Studio: אין קיצורי מאגר בשולחן העבודה" (-not (Test-Path $lnk1) -and -not (Test-Path $lnk2))
    Check "$when — קיצורי המאגר בתפריט התחלה (מבני נתונים)" ((Test-Path $mnu1) -and (Test-Path $mnu2))
    $pj = Get-ChildItem "$d\bank" -Filter 'il.lamerhav.dsviz.bank_*.jar' -ErrorAction SilentlyContinue | Select-Object -First 1
    Check "$when — מה שב-dropins הוא המאגר של ההתקנה הנוכחית" ($pj -and $st.EclBankHash -eq (Get-FileHash $pj.FullName).Hash)
}
function CheckBuild([string]$when) {
    $b = if (Test-Path "$d\build.txt") { (Get-Content "$d\build.txt" -Raw).Trim() } else { '' }
    Write-Host "     build.txt = $b (צפוי $Build)"
    Check "$when — build.txt = הבנייה החדשה" ($Build -gt 0 -and $b -eq "$Build")
    $ch = if (Test-Path "$d\channel.txt") { (Get-Content "$d\channel.txt" -Raw).Trim() } else { '' }
    if ($Channel) { Check "$when — ערוץ העדכון של גרסת הבדיקה (channel.txt = $ch)" ($ch -eq $Channel) }
    else { Check "$when — הגרסה הרגילה: בלי channel.txt (מתעדכנת מ-master)" ($ch -eq '') }
}
function OpenBankGate([string]$shot) {
    $csDir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'DataStructures-CS'
    $p = Start-Process "$d\jdk\bin\javaw.exe" -ArgumentList "-cp `"$d\lab\dsviz-bank-vs.jar;$d\dsviz.jar`" il.lamerhav.dsviz.BankVs bank `"$csDir`"" -PassThru
    $ok = WaitTitle { $script:titles -contains 'כניסה למאגר התרגילים' } 90
    Write-Host "     חלונות: $($script:titles -join ' | ')"
    Shot $shot
    Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
    Check 'Visual Studio: המאגר מהתקנה הציבורית נפתח ובלי כניסה מציג "כניסה למאגר התרגילים"' $ok
}

$tmpOld = Join-Path $env:RUNNER_TEMP 'old-setup.exe'
switch ($Scenario) {
    'fresh' {
        $c = Run $Setup '/S /LANG=both'
        InstallState 'חדשה'
        Check 'התקנה חדשה הסתיימה (קוד 0)' ($c -eq 0)
        Check 'DSViz הותקן (dsviz.jar, jdk)' ((Test-Path "$d\dsviz.jar") -and (Test-Path "$d\jdk\bin\javaw.exe"))
        CheckBuild 'חדשה'
        $s1 = BankState; CheckBank 'חדשה' $s1
        OpenBankGate 'fresh-bank-gate'
        CheckAutomata 'fresh-automata'
        $c = Run $Setup '/S /UPDATE'
        InstallState 'עדכון שני'
        Check 'עדכון שני (/S /UPDATE) הסתיים (קוד 0)' ($c -eq 0)
        Check 'אחרי עדכון: הקיצור "מודלים חישוביים" עדיין בשולחן העבודה' (Test-Path $lnkAut)
        $s2 = BankState; CheckBank 'עדכון חוזר' $s2
        Check 'אידמפוטנטי: אותם קבצים אחרי עדכון חוזר' (($s1.EclBankHash -eq $s2.EclBankHash) -and ($s1.IjBank -eq $s2.IjBank) -and ($s1.VsJar -eq $s2.VsJar))
        # עדכון כשאי אפשר לגשת לתיקיית התרגילים (Documents חסום בהגנת תיקיות של Windows / OneDrive): המאגר של Visual Studio חייב להגיע בכל זאת —
        # בלעדיו הכפתורים "מאגר שאלות" / "השאלה" בסרגל של Visual Studio אפורים
        $csDir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'DataStructures-CS'
        $csAside = "$csDir-aside"
        Remove-Item "$d\lab" -Recurse -Force -ErrorAction SilentlyContinue
        if (Test-Path $csDir) { Move-Item $csDir $csAside -Force }
        Set-Content $csDir 'blocked'   # קובץ במקום התיקייה: אי אפשר ליצור אותה
        $c = Run $Setup '/S /UPDATE'
        Check 'עדכון בלי תיקיית התרגילים הסתיים (קוד 0)' ($c -eq 0)
        Check 'בלי תיקיית התרגילים: lab\dsviz-bank-vs.jar הותקן בכל זאת (הכפתור "מאגר שאלות" פעיל)' (Test-Path "$d\lab\dsviz-bank-vs.jar")
        Check 'ויש עותק גם ב-bank\ (הסרגל מחפש גם שם)' (Test-Path "$d\bank\dsviz-bank-vs.jar")
        Remove-Item $csDir -Force
        if (Test-Path $csAside) { Move-Item $csAside $csDir -Force }
        $c = Run "$d\uninstall.exe" "/S _?=$d"
        $s3 = BankState
        Check 'הסרה: המאגר הוסר מ-Eclipse' ($s3.EclBank -eq 0 -and $s3.EclMain -eq 0)
        Check 'הסרה: המאגר הוסר מ-IntelliJ' ($s3.IjBank -eq '' -and -not $s3.IjMain)
        Check 'הסרה: הקיצורים וה-jar של Visual Studio הוסרו' (-not (Test-Path $lnk1) -and -not (Test-Path $lnk2) -and -not (Test-Path $mnu1) -and -not (Test-Path $mnu2) -and -not (Test-Path "$d\lab"))
        Check 'הסרה: הקיצור "מודלים חישוביים" הוסר' (-not (Test-Path $lnkAut))
        Check 'הסרה: עבודות התלמידים באוטומטים נשמרו (automata-data)' (-not $script:autData -or (Test-Path (Join-Path $d 'automata-data')))
    }
    'upgrade' {
        Download $OldUrl $tmpOld
        $c = Run $tmpOld '/S /LANG=both'
        InstallState 'master'
        Check 'ההתקנה הציבורית הנוכחית (master) הותקנה' ($c -eq 0 -and (Test-Path "$d\dsviz.jar"))
        $before = BankState
        # ההתקנה שב-master כבר כוללת את המאגר (מאז build 202611080427) — רק רושמים מה היה; הבדיקות שאחרי העדכון הן העיקר (מאגר אחד, בלי כפילות)
        Write-Host "     לפני: מאגר ב-Eclipse=$($before.EclBank), IntelliJ='$($before.IjBank)', Visual Studio='$($before.VsJar)'"
        Check 'לפני: התוסף הראשי ב-Eclipse וב-IntelliJ' ($before.EclMain -eq 1 -and $before.IjMain)
        $oldBuild = (Get-Content "$d\build.txt" -Raw).Trim(); Write-Host "     build לפני: $oldBuild"
        $c = Run $Setup '/S /UPDATE'
        InstallState 'אחרי עדכון'
        Check 'עדכון (/S /UPDATE) הסתיים (קוד 0)' ($c -eq 0)
        CheckBuild 'אחרי עדכון'
        Check 'ה-build עלה' ([int64]$oldBuild -lt $Build)
        $s1 = BankState; CheckBank 'אחרי עדכון' $s1
        Check 'lang.txt נשאר both (השפות לא השתנו)' ((Get-Content "$d\lang.txt" -Raw).Trim() -eq 'both')
        OpenBankGate 'upgrade-bank-gate'
        $c = Run $Setup '/S /UPDATE'
        InstallState 'עדכון חוזר'
        $s2 = BankState; CheckBank 'עדכון חוזר' $s2
        Check 'אידמפוטנטי: אותם קבצים אחרי עדכון חוזר' (($s1.EclBankHash -eq $s2.EclBankHash) -and ($s1.IjBank -eq $s2.IjBank) -and ($s1.VsJar -eq $s2.VsJar))
    }
    'lab' {
        Download $LabUrl $tmpOld
        $c = Run $tmpOld '/S'
        InstallState 'מעבדה ישנה'
        Check 'DSViz-Lab-Setup.exe הישן הותקן' ($c -eq 0 -and (Test-Path "$d\dsviz.jar"))
        $labDir = Join-Path $env:LOCALAPPDATA 'DSViz-Lab'
        $before = BankState
        Write-Host "     לפני: Eclipse bank=$($before.EclBank) main=$($before.EclMain), IJ main=$($before.IjMain), VS jar=$([bool]$before.VsJar)"
        Check 'לפני (מעבדה): המאגר מותקן (Eclipse, IntelliJ, Visual Studio)' ($before.EclBank -eq 1 -and $before.IjBank -ne '' -and $before.VsJar -ne '' -and (Test-Path $lnk1))
        Check 'לפני (מעבדה): DSViz-Lab רשום ויש לו תיקייה' ((Test-Path $labKey) -and (Test-Path $labDir))
        $c = Run $Setup '/S /UPDATE'
        InstallState 'עדכון מעל מעבדה'
        Check 'עדכון (/S /UPDATE) מעל מעבדה הסתיים (קוד 0)' ($c -eq 0)
        CheckBuild 'אחרי עדכון מעל מעבדה'
        $s1 = BankState; CheckBank 'אחרי עדכון מעל מעבדה' $s1
        Check 'המאגר נשאר (לא נמחק) ועודכן לגרסה החדשה' (($s1.EclBank -eq 1) -and ($s1.VsJar -ne ''))
        Check 'DSViz-Lab הוחלף: אין רישום ואין תיקייה (ההסרה שלו לא תמחק את המאגר)' (-not (Test-Path $labKey) -and -not (Test-Path $labDir))
        OpenBankGate 'lab-bank-gate'
        $c = Run $Setup '/S /UPDATE'
        InstallState 'עדכון חוזר'
        $s2 = BankState; CheckBank 'עדכון חוזר' $s2
        Check 'אידמפוטנטי: אותם קבצים אחרי עדכון חוזר' (($s1.EclBankHash -eq $s2.EclBankHash) -and ($s1.IjBank -eq $s2.IjBank) -and ($s1.VsJar -eq $s2.VsJar))
    }
    'vsbusy' {
        # Visual Studio "עסוק" בזמן עדכון אוטומטי — באופן קבוע, מה שקרה במקרה בתרחיש lab (ההתקנה הישנה התקינה את סרגל הכלים,
        # ו-VSIXInstaller השאיר devenv /updateconfiguration רץ ברקע כשהעדכון התחיל):
        #   1. devenv /updateconfiguration ברקע — זה לא "Visual Studio פתוח": העדכון מושלם (build.txt = הבנייה החדשה, בלי update-incomplete.txt)
        #   2. Visual Studio אמיתי (devenv בלי מתג) — העדכון "לא הושלם": build.txt נשאר הישן, ו-update-incomplete.txt אומר למה
        #   3. ושוב כשהכול סגור — מושלם, ו-update-incomplete.txt נמחק
        # devenv.exe מדומה: עותק של cmd.exe בשם הזה — תהליך בשם devenv עם שורת הפקודה המתאימה, כמו האמיתיים
        $c = Run $Setup '/S /LANG=both'
        Check 'התקנה חדשה הסתיימה (קוד 0)' ($c -eq 0)
        $fake = Join-Path $env:RUNNER_TEMP 'fake-vs\devenv.exe'
        New-Item -ItemType Directory -Force (Split-Path $fake) | Out-Null
        Copy-Item "$env:WINDIR\System32\cmd.exe" $fake -Force
        $old = '202001010000'
        Set-Content "$d\build.txt" $old -NoNewline
        Remove-Item "$d\update-incomplete.txt" -Force -ErrorAction SilentlyContinue
        # כמו האמיתי אחרי התקנה של סרגל הכלים (85–248 שניות בתרחיש lab): יותר מהדקה שהתקנה ישנה (עד 1.0.7) חיכתה לפני "לא הושלם",
        # ופחות מ-5 הדקות שההתקנה מחכה עכשיו ל-devenv שרץ ברקע
        $bg = Start-Process $fake -ArgumentList '/c', 'ping -n 150 127.0.0.1 >nul & rem /updateconfiguration' -WindowStyle Hidden -PassThru
        Start-Sleep 2
        Write-Host "     devenv ברקע: [$($bg.Id)] $((Get-CimInstance Win32_Process -Filter "ProcessId=$($bg.Id)").CommandLine)"
        $c = Run $Setup '/S /UPDATE'
        InstallState 'devenv /updateconfiguration ברקע'
        Stop-Process -Id $bg.Id -Force -ErrorAction SilentlyContinue
        Check 'devenv /updateconfiguration ברקע: העדכון הסתיים (קוד 0)' ($c -eq 0)
        CheckBuild 'devenv /updateconfiguration ברקע (לא "Visual Studio פתוח")'
        Check 'devenv /updateconfiguration ברקע: העדכון לא סומן "לא הושלם" (אין update-incomplete.txt)' (-not (Test-Path "$d\update-incomplete.txt"))
        Set-Content "$d\build.txt" $old -NoNewline
        $ui = Start-Process $fake -ArgumentList '/c', 'ping -n 400 127.0.0.1 >nul' -WindowStyle Hidden -PassThru
        Start-Sleep 2
        $c = Run $Setup '/S /UPDATE'
        InstallState 'Visual Studio פתוח'
        Stop-Process -Id $ui.Id -Force -ErrorAction SilentlyContinue
        $b = (Get-Content "$d\build.txt" -Raw).Trim()
        $inc = if (Test-Path "$d\update-incomplete.txt") { (Get-Content "$d\update-incomplete.txt" -Raw) -replace "`r?`n", ' | ' } else { '' }
        Check "Visual Studio פתוח: העדכון לא סומן כמותקן (build.txt נשאר $old — $b)" ($b -eq $old)
        Check "Visual Studio פתוח: update-incomplete.txt — הבנייה והסיבה ($inc)" (($inc -match "$Build") -and ($inc -match 'Visual Studio open'))
        Get-Process -Name devenv -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $fake } | Stop-Process -Force -ErrorAction SilentlyContinue
        $c = Run $Setup '/S /UPDATE'
        InstallState 'אחרי שנסגר'
        CheckBuild 'אחרי ש-Visual Studio נסגר'
        Check 'אחרי ש-Visual Studio נסגר: update-incomplete.txt נמחק' (-not (Test-Path "$d\update-incomplete.txt"))
    }
    'labwrap' {
        $mk = "${env:ProgramFiles(x86)}\NSIS\makensis.exe"
        if (-not (Test-Path $mk)) { $mk = "$env:ProgramFiles\NSIS\makensis.exe" }
        $parts = Join-Path $env:RUNNER_TEMP 'lab-parts'; $outd = Join-Path $env:RUNNER_TEMP 'lab-out'
        New-Item -ItemType Directory -Force $parts, $outd | Out-Null
        Copy-Item $Setup "$parts\DSViz-Setup.exe" -Force
        Push-Location (Split-Path $LabNsi -Parent)
        & $mk /V2 "/DBUILDNO=1" "/DNOAMD64=1" "/DOUTDIR=$outd" "/DPARTS=$parts" (Split-Path $LabNsi -Leaf)
        Pop-Location
        Check 'העטיפה (DSViz-Lab-Setup.exe) נבנתה' (Test-Path "$outd\DSViz-Lab-Setup.exe")
        Write-Host "     גודל העטיפה: $([int]((Get-Item "$outd\DSViz-Lab-Setup.exe").Length / 1MB)) MB"
        $c = Run "$outd\DSViz-Lab-Setup.exe" '/S'
        InstallState 'עטיפה'
        Check 'העטיפה הותקנה בשקט (קוד 0)' ($c -eq 0)
        CheckBuild 'עטיפה'
        $s1 = BankState; CheckBank 'עטיפה' $s1
        Check 'אין תיקיית DSViz-Lab חדשה' (-not (Test-Path (Join-Path $env:LOCALAPPDATA 'DSViz-Lab')))
        OpenBankGate 'labwrap-bank-gate'
    }
}
SaveLogs
Write-Host ""
Write-Host "$(if ($script:fails) { "$($script:fails) נכשלו" } else { 'הכול עבר' })"
exit $script:fails
