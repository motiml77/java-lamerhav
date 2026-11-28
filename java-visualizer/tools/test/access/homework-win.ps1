# (UTF-8 עם BOM — אחרת PowerShell של Windows קורא את העברית לא נכון)
# שיעורי בית והגשה בלי אינטרנט — הלקוח האמיתי (Java, Swing) על Windows אמיתי, מול השרת המקומי (worker/tools/dev-server.mjs)
# והאמולטור של Firebase — כמו tools/test/access/run.sh ב-Linux, בלי xvfb: החלונות נפתחים על שולחן העבודה של המחשב (כמו בשאר
# הבדיקות של Windows), ומצולמים גם מהמסך עצמו (Robot — הגופנים והרינדור של Windows).
#   BankHomeworkTest — הלוגיקה המשותפת (BankHomework / BankProgress / BankSubmit.applyWork)
#   HomeworkIt       — שיעורי בית בחלון המאגר (BankVsWindow): בלי / זוהר / רגוע, הרשימה, בחירה, C#, עמדה
#   OutboxIt         — הגשה בלי אינטרנט נשלחת לבד: פתיחת המאגר, ניסיון חוזר ברקע, תהליך חדש, רק בשם מי שהגיש, סירוב של השרת
#   SubmitIt         — "הגשה למורה" מחלון השאלה (בדיקת ההרצה, השליחה, מה שהמורה רואה, בלי אינטרנט)
#   HomeworkWin      — רק ב-Windows: שם משתמש בעברית — הכניסה ותיבת היוצא ב-%LOCALAPPDATA%\Lamerhav\.cache, קובץ ההתקדמות
#                      ב-%USERPROFILE%\.dsviz (תיקיות עם שמות בעברית), שליחה ברקע ומתהליך חדש, וכל תו בכפתור וברשימה מוצג
#   homework-win.ps1 -Root <java-visualizer> -Client <התיקייה מ-build-client.sh: cls, vsb, lib> -Out <תיקייה> [-Only "HomeworkIt OutboxIt"]
param([Parameter(Mandatory = $true)][string]$Root, [Parameter(Mandatory = $true)][string]$Client, [Parameter(Mandatory = $true)][string]$Out,
      [string]$Only = 'BankHomeworkTest HomeworkIt OutboxIt SubmitIt HomeworkWin')
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$OutputEncoding = [Text.Encoding]::UTF8
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
$logs = Join-Path $Out 'logs'
$shots = Join-Path $Out 'shots'
$work = Join-Path $Out 'work'
New-Item -ItemType Directory -Force $logs, $shots, $work | Out-Null
$server = 'http://127.0.0.1:8787'
$cp = "$Client\cls;$Client\vsb;$Client\lib"
$java = Join-Path $env:JAVA_HOME 'bin\java.exe'
if (-not (Test-Path $java)) { $java = (Get-Command java).Source }
$summary = @()
function Say([string]$m) { Write-Host $m }
function Port([int]$p) { try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', $p); $c.Close(); return $true } catch { return $false } }
function KillTree($p) { if ($p -and -not $p.HasExited) { & taskkill.exe /T /F /PID $p.Id 2>&1 | Out-Null } }

Add-Type -AssemblyName System.Windows.Forms
Say "java: $java ($((& $java -version 2>&1 | Select-Object -First 1)))"
Say "Windows: $([Environment]::OSVersion.VersionString) · ANSI codepage: $([Text.Encoding]::Default.CodePage) · מסך: $([Windows.Forms.Screen]::PrimaryScreen.Bounds.Size)"

# ---------------------------------------------------------------- האמולטור של Firebase (firestore + auth) והשרת המקומי
$emuLog = Join-Path $logs 'emulator.log'
$emu = Start-Process cmd.exe -ArgumentList '/c', "npx --yes firebase-tools@13.29.1 emulators:start --config `"$Root\worker\test\firebase.json`" --only firestore,auth --project demo-dsviz > `"$emuLog`" 2>&1" `
    -WorkingDirectory "$Root\worker\test" -WindowStyle Hidden -PassThru
$t = Get-Date
while (-not ((Port 9099) -and (Port 8181)) -and ((Get-Date) - $t).TotalSeconds -lt 300) { Start-Sleep 2 }
if (-not ((Port 9099) -and (Port 8181))) { Say 'FAIL האמולטור לא עלה תוך 5 דקות'; Get-Content $emuLog -Tail 40 -ErrorAction SilentlyContinue | ForEach-Object { Say "   $_" }; KillTree $emu; exit 1 }
Say ("האמולטור עלה ({0:N0} שניות)" -f ((Get-Date) - $t).TotalSeconds)
$env:PORT = '8787'
$env:ADMIN_EMAILS = 'motiml77@gmail.com'
$dev = Start-Process node -ArgumentList "`"$Root\worker\tools\dev-server.mjs`"" -RedirectStandardOutput (Join-Path $logs 'dev-server.log') -RedirectStandardError (Join-Path $logs 'dev-server.err.log') `
    -NoNewWindow -PassThru
$t = Get-Date; $up = $false
while (-not $up -and ((Get-Date) - $t).TotalSeconds -lt 60) { try { $null = Invoke-WebRequest "$server/v1/access/config" -UseBasicParsing -TimeoutSec 3; $up = $true } catch { Start-Sleep 1 } }
if (-not $up) { Say 'FAIL השרת המקומי לא עלה'; Get-Content (Join-Path $logs 'dev-server.err.log') -Tail 30 -ErrorAction SilentlyContinue | ForEach-Object { Say "   $_" }; KillTree $dev; KillTree $emu; exit 1 }
Say 'השרת המקומי עלה'

# ---------------------------------------------------------------- שם משתמש בעברית (רק ל-HomeworkWin): התיקיות של Windows ממשתני הסביבה
$heUser = Join-Path $work 'משתמשים\נועה כהן'
$heEnv = @{ USERPROFILE = $heUser; LOCALAPPDATA = "$heUser\AppData\Local"; APPDATA = "$heUser\AppData\Roaming"; ProgramData = (Join-Path $work 'נתוני תוכניות') }
foreach ($d in $heEnv.Values) { New-Item -ItemType Directory -Force $d | Out-Null }

$rc = 0
foreach ($t in ($Only -split '\s+' | Where-Object { $_ })) {
    Say ""
    Say "=== $t"
    $tw = Join-Path $work $t
    $ts = Join-Path $shots $t
    New-Item -ItemType Directory -Force $tw, $ts | Out-Null
    $jargs = @('-Dstdout.encoding=UTF-8', '-Dstderr.encoding=UTF-8', '-Dfile.encoding=UTF-8', '-Dhw.screen=true', '-cp', $cp)
    switch ($t) {
        'BankHomeworkTest' { $jargs += @('-Djava.awt.headless=true', "il.lamerhav.dsviz.$t") }
        default { $jargs += @("il.lamerhav.dsviz.$t", $server, '127.0.0.1:9099', $tw, $ts, "$Client\lib", "$Root\bank") }
    }
    $saved = @{}
    if ($t -eq 'HomeworkWin') { foreach ($k in $heEnv.Keys) { $saved[$k] = [Environment]::GetEnvironmentVariable($k); [Environment]::SetEnvironmentVariable($k, $heEnv[$k]) } }
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $o = & $java @jargs 2>&1 | ForEach-Object { "$_" }
    $code = $LASTEXITCODE
    foreach ($k in $saved.Keys) { [Environment]::SetEnvironmentVariable($k, $saved[$k]) }
    $o | Set-Content -LiteralPath (Join-Path $logs "$t.txt") -Encoding UTF8
    $o | ForEach-Object { Say $_ }
    $fails = @($o | Where-Object { $_ -match '^\s*FAIL ' }).Count
    $res = @($o | Where-Object { $_ -match '\d+ עברו, \d+ נכשלו' }) | Select-Object -Last 1
    Say ("--- {0}: קוד {1}, {2:N0} שניות, {3}" -f $t, $code, $sw.Elapsed.TotalSeconds, $(if ($res) { $res.Trim() } else { "$fails FAIL" }))
    $summary += ("{0}: {1} (קוד {2})" -f $t, $(if ($res) { $res.Trim() } else { "$fails FAIL" }), $code)
    if ($code -ne 0) { $rc = 1 }
}

# תיבת היוצא של HomeworkWin (בתיקייה העברית) — מה נשאר בה (צריכה להיות ריקה)
$ob = Join-Path $heEnv.LOCALAPPDATA 'Lamerhav\.cache\submits'
Say ""
Say "תיבת היוצא (HomeworkWin): $ob — $(@(Get-ChildItem -LiteralPath $ob -ErrorAction SilentlyContinue).Count) קבצים"
KillTree $dev
KillTree $emu
$summary | Set-Content -LiteralPath (Join-Path $Out 'summary.txt') -Encoding UTF8
Say ""
Say "סיכום:"
$summary | ForEach-Object { Say "  $_" }
exit $rc
