# (UTF-8 עם BOM) צילומים אמיתיים לסרטון "תרגיל עם כמה מחלקות" ב-Visual Studio (help/teacher/b.mp4) — שתי השאלות של מורה (12/2026):
#   א. תרגיל מהמאגר עם מחלקת בסיס ויורשות — איך רואים את כל הקבצים (לשוניות, Solution Explorer), גם בתרגיל שכבר נוצר
#   ב. דוגמה משלי על הלוח: פרויקט חדש, Add -> Class, כמה קבצים שרצים יחד
# הפונקציות (לחיצות, TutShot, RunStage...) — מ-toolbar-e2e.ps1 עצמו. הפלט: tutorial\tut-*.png ו-steps.json, ואז: node tutorials/screens.js <תיקייה> teacher/b
param([Parameter(Mandatory = $true)][string]$Setup, [Parameter(Mandatory = $true)][string]$Out, [Parameter(Mandatory = $true)][string]$Harness, [Parameter(Mandatory = $true)][string]$BankJar)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8; $OutputEncoding = [Text.Encoding]::UTF8
New-Item -ItemType Directory -Force $Out | Out-Null; $Out = (Resolve-Path $Out).Path
$Here = $PSScriptRoot
$script:fails = 0; $script:lines = New-Object System.Collections.Generic.List[string]
$src = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $Here 'toolbar-e2e.ps1'), [ref]$null, [ref]$null)
foreach ($st in $src.EndBlock.Statements) {
    if ($st -is [System.Management.Automation.Language.FunctionDefinitionAst] -or $st.Extent.Text -match '^Add-Type') { . ([scriptblock]::Create($st.Extent.Text)) }
}
foreach ($res in @(@(1920, 1080), @(1680, 1050), @(1600, 900))) { if ([Screen2]::Set($res[0], $res[1]) -eq 0) { break } }
Start-Sleep 3
$docs = [Environment]::GetFolderPath('MyDocuments'); $dsviz = Join-Path $env:LOCALAPPDATA 'DSViz'
$sln = Join-Path $docs 'DataStructures-CS\DataStructures-CS.sln'; $repos = Join-Path $env:USERPROFILE 'source\repos'
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$vs = & $vswhere -latest -products * -property installationPath
$vsName = & $vswhere -latest -products * -property displayName; $vsVer = & $vswhere -latest -products * -property catalog_productDisplayVersion
$devenv = Join-Path $vs 'Common7\IDE\devenv.exe'
$bankNames = @('מאגר שאלות', 'מאגר תרגילים')
$p = Start-Process $Setup -ArgumentList '/S', '/LANG=cs' -PassThru -Wait
Check 'install' ($p.ExitCode -eq 0 -and (Test-Path $sln)) "DSViz הותקן ($vsName $vsVer)"
New-Item -ItemType Directory -Force (Join-Path $dsviz 'lab') | Out-Null
foreach ($d in 'lab', 'bank') { if (Test-Path (Join-Path $dsviz $d)) { Copy-Item $BankJar (Join-Path $dsviz "$d\dsviz-bank-vs.jar") -Force } }
# ה-agent שלוחץ בחלונות של DSViz (כמו ב-toolbar-e2e.ps1)
$ctl = 'C:\dsagent'; $cls = "$ctl\cls"; New-Item -ItemType Directory -Force $cls | Out-Null
& javac --release 11 -encoding UTF-8 -nowarn -d $cls (Join-Path $Harness 'SwingScript.java') (Join-Path $Here 'ToolbarAgent.java') 2>&1 | ForEach-Object { Info "javac: $_" }
[IO.File]::WriteAllText("$ctl\manifest.txt", "Premain-Class: ToolbarAgent`r`n", (New-Object Text.UTF8Encoding($false)))
& jar --create --file "$ctl\agent.jar" --manifest "$ctl\manifest.txt" -C $cls . 2>&1 | Out-Null
$env:JAVA_TOOL_OPTIONS = "-javaagent:$ctl\agent.jar=$ctl"
$script:tut = New-Object System.Collections.Generic.List[object]; $script:tutOn = $true
function Front() { $script:vsP.Refresh(); [Screen2]::SetForegroundWindow($script:vsP.MainWindowHandle) | Out-Null; Start-Sleep 1 }
function Tree([string]$pattern) { return @(Elements $vsP.Id $pattern 'TreeItem' | Where-Object { -not $_.Current.IsOffscreen }) }
function MouseEl($el, [int]$down = 2, [int]$up = 4, [int]$times = 1) {
    $r = $el.Current.BoundingRectangle; [Win.Mouse]::SetCursorPos([int]($r.X + [Math]::Min(60, $r.Width / 2)), [int]($r.Y + $r.Height / 2)) | Out-Null; Start-Sleep -Milliseconds 300
    for ($i = 0; $i -lt $times; $i++) { [Win.Mouse]::mouse_event($down, 0, 0, 0, 0); [Win.Mouse]::mouse_event($up, 0, 0, 0, 0); Start-Sleep -Milliseconds 80 }
}
# עץ: המלבן של השורה עצמה (בלי הילדים שלה, שנכללים במלבן של פרויקט פתוח)
function RowRect($el) { $r = RectOf $el; if ($r -and $r.h -gt 30) { $r.h = 22 }; if ($r -and $r.w -gt 260) { $r.w = 260 }; return $r }
# בלי הדף "What's new" (לשונית מסמך) ובלי החלון Chat מעל Solution Explorer
function CleanStart() {
    for ($i = 0; $i -lt 3; $i++) {
        $w = @(Elements $vsP.Id "^What.s new" 'TabItem')[0]; if (-not $w) { break }
        try { $w.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select() } catch { MouseEl $w }; Start-Sleep 1
        try { (GetDte).ExecuteCommand('Window.CloseDocumentWindow') } catch { Info "What's new: $_" }; Start-Sleep 2
    }
    try { (GetDte).ExecuteCommand('View.SolutionExplorer') } catch { }; Start-Sleep 2
}
function HideFloat() { Get-Process javaw, java -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -match 'השאלה' } | ForEach-Object { [Screen2]::ShowWindow($_.MainWindowHandle, 6) | Out-Null }; Start-Sleep 1 }

Log '== א. תרגיל מהמאגר: כל הקבצים'
$vsP = Start-Process $devenv -PassThru
for ($i = 0; $i -lt 100; $i++) { Start-Sleep 3; SkipFirstRun $vsP.Id | Out-Null; $vsP.Refresh(); if ($vsP.MainWindowTitle -like '*Microsoft Visual Studio*' -and (ToolbarButton $vsP.Id $bankNames)) { break } }
[Screen2]::ShowWindow($vsP.MainWindowHandle, 3) | Out-Null; Front; Start-Sleep 8; TutClean; CleanStart
$bankBtn = ToolbarButton $vsP.Id $bankNames
Check 'bank-button' ($null -ne $bankBtn) 'הכפתור "מאגר שאלות" בסרגל — גם בלי פתרון פתוח'
TutShot 'tut-01-bank-button' $bankBtn 'click'
$st = RunStage 'bank' 'tut-02' @('#access=off', 'waitwin מאגר', 'wait 3000', 'bankselect inheritance-override-say', 'wait 1500', 'target צור תרגיל', 'mark selected', 'clicktarget צור תרגיל', 'waitwin השאלה', 'wait 1000') { ClickBank } 420
Check 'bank-stage' ($st -eq 'done') 'המאגר: בחירת השאלה ו"צור תרגיל"' $st
$want = 'Animal.cs', 'Cat.cs', 'Dog.cs', 'Program.cs'; $docsNow = @()
for ($i = 0; $i -lt 60; $i++) { Start-Sleep 3; try { $d = GetDte; $docsNow = @($d.Documents | ForEach-Object { [IO.Path]::GetFileName($_.FullName) }) } catch { }; if (@($want | Where-Object { $docsNow -notcontains $_ }).Count -eq 0) { break } }
Check 'all-open' (@($want | Where-Object { $docsNow -notcontains $_ }).Count -eq 0) 'כל המחלקות נפתחו' ($docsNow -join ',')
Start-Sleep 12; Front
TutShot 'tut-03-opened' $null 'look'
$tabs = @(Elements $vsP.Id '^(Animal|Cat|Dog|Program)\.cs' 'TabItem')
TutShot 'tut-04-tabs' $null 'look' (UnionRect $tabs)
HideFloat; Front
$items = @(Tree '^(Animal|Cat|Dog|Program)\.cs')
Check 'tree' ($items.Count -ge 4) 'ב-Solution Explorer רואים את ארבעת הקבצים' (($items | ForEach-Object { ElName $_ }) -join ';')
TutShot 'tut-05-tree' $null 'look' (UnionRect $items)
$an = @(Tree '^Animal\.cs')[0]
if ($an) { TutShot 'tut-06-animal-click' $null 'click' (RowRect $an); MouseEl $an 2 4 2; Start-Sleep 4 }
TutShot 'tut-07-animal' $null 'look'
# תרגיל שכבר נוצר: "פתח את התרגיל"
KillJava; try { (GetDte).Documents.CloseAll(1) } catch { }; Start-Sleep 2; Front
$bankBtn = ToolbarButton $vsP.Id $bankNames
TutShot 'tut-08-bank-again' $bankBtn 'click'
$st = RunStage 'bank' 'tut-09' @('#access=off', 'waitwin מאגר', 'wait 3000', 'bankselect inheritance-override-say', 'wait 1500', 'target פתח את התרגיל', 'mark existing', 'clicktarget פתח את התרגיל', 'waitwin השאלה', 'wait 1000') { ClickBank } 420
Check 'reopen-stage' ($st -eq 'done') '"פתח את התרגיל"' $st
for ($i = 0; $i -lt 40; $i++) { Start-Sleep 3; $docsNow = @(); try { $docsNow = @((GetDte).Documents | ForEach-Object { [IO.Path]::GetFileName($_.FullName) }) } catch { }; if (@($want | Where-Object { $docsNow -notcontains $_ }).Count -eq 0) { break } }
Check 'reopen-all' (@($want | Where-Object { $docsNow -notcontains $_ }).Count -eq 0) 'שוב כל המחלקות פתוחות' ($docsNow -join ',')
Start-Sleep 8; HideFloat; Front
TutShot 'tut-10-reopened' $null 'look' (UnionRect @(Elements $vsP.Id '^(Animal|Cat|Dog|Program)\.cs' 'TabItem'))

Log '== ב. דוגמה משלי: פרויקט עם כמה קבצים'
KillJava; Remove-Item -Recurse -Force (Join-Path $repos 'Lesson') -ErrorAction SilentlyContinue
Front
$file = @(Elements $vsP.Id '^File$' 'MenuItem')[0]
TutShot 'tut-20-file-menu' $file 'click'
if ($file) { MouseEl $file; Start-Sleep 2; $new = @(Elements $vsP.Id '^New$' 'MenuItem' | Where-Object { -not $_.Current.IsOffscreen })[0]
    if ($new) { TutShot 'tut-21-new' $new 'click'; try { $new.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern).Expand() } catch { MouseEl $new }; Start-Sleep 2
        $prj = @(Elements $vsP.Id '^Project' 'MenuItem' | Where-Object { -not $_.Current.IsOffscreen })[0]
        if ($prj) { TutShot 'tut-22-project' $prj 'click'; MouseEl $prj } } }
$search = WaitEl $vsP.Id '^Search for templates' 'Edit|ComboBox|Custom|Text' 12
if (-not $search -and -not @(Elements $vsP.Id '^Next$' 'Button')) { [Windows.Forms.SendKeys]::SendWait('{ESC}{ESC}{ESC}'); Front; [Windows.Forms.SendKeys]::SendWait('^+n'); $search = WaitEl $vsP.Id '^Search for templates' 'Edit|ComboBox|Custom|Text' 20 }
Start-Sleep 3
if (-not $search) { [Windows.Forms.SendKeys]::SendWait('%s'); Start-Sleep 1; try { $search = [Windows.Automation.AutomationElement]::FocusedElement } catch { } }
if ($search) { try { $search.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue('Console App') } catch { [void](ClickEl $search); [Windows.Forms.SendKeys]::SendWait('^aConsole App') } }
Start-Sleep 5
$item = @(Elements $vsP.Id '^Console App' 'ListItem' | Where-Object { (ElName $_) -match 'C#' -and (ElName $_) -notmatch 'Framework' })[0]
if (-not $item) { $item = @(Elements $vsP.Id '^Console App' 'ListItem' | Where-Object { (ElName $_) -notmatch 'Framework' })[0] }
TutShot 'tut-23-console-app' $item 'click'
if ($item) { try { $item.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select() } catch { [void](ClickEl $item) } }
Start-Sleep 2; $next = WaitEl $vsP.Id '^Next$' 'Button' 10; if ($next) { [void](ClickEl $next) }
$nameBox = WaitEl $vsP.Id '^Project name' 'Edit' 30; Start-Sleep 2
if ($nameBox) { try { $nameBox.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue('Lesson') } catch { } }
Start-Sleep 2; TutShot 'tut-24-name' $nameBox 'type'
$next = WaitEl $vsP.Id '^Next$' 'Button' 10; if ($next) { [void](ClickEl $next) }
Start-Sleep 4; $create = WaitEl $vsP.Id '^Create$' 'Button' 20
TutShot 'tut-25-create' $create 'click'; if ($create) { [void](ClickEl $create) }
$ok = $false; for ($i = 0; $i -lt 60 -and -not $ok; $i++) { Start-Sleep 2; $vsP.Refresh(); $ok = $vsP.MainWindowTitle -like '*Lesson*' }
if (-not $ok) { Info 'יצירה דרך המסך לא הסתיימה — dotnet new console'; $tp = Join-Path $repos 'Lesson\Lesson'; & dotnet new console -n Lesson -o $tp --force | Out-Null; $ts = NewSln 'Lesson' (Split-Path $tp); & dotnet sln $ts add "$tp\Lesson.csproj" | Out-Null; try { (GetDte).Solution.Open($ts) } catch { }; Start-Sleep 10; $vsP.Refresh(); $ok = $vsP.MainWindowTitle -like '*Lesson*' }
Check 'project' $ok 'פרויקט Lesson נוצר ונפתח' $vsP.MainWindowTitle
Start-Sleep 15; Front
$prog = @(Get-ChildItem $repos -Recurse -Filter Program.cs | Where-Object { $_.FullName -like '*Lesson*' })[0]; $pd = $prog.DirectoryName
function AddClass([string]$file, [string]$pre) {
    try { $d = GetDte; $d.ExecuteCommand('View.SolutionExplorer') } catch { }; Start-Sleep 2
    $node = @(Tree '^Lesson$' | Select-Object -Last 1)[0]; if (-not $node) { $node = @(Tree 'Lesson' | Select-Object -Last 1)[0] }
    if ($node) {
        # קליק ימני בלבד: קליק שמאלי על שורה שכבר נבחרה פותח שינוי שם
        [Windows.Forms.SendKeys]::SendWait('{ESC}'); Start-Sleep 1
        if ($pre) { TutShot "$pre-1-node" $null 'click' (RowRect $node) }
        MouseEl $node 8 16; Start-Sleep 3
        Info "תפריט: $((@(Elements $vsP.Id '.' 'MenuItem' | Where-Object { -not $_.Current.IsOffscreen } | ForEach-Object { ElName $_ }) | Select-Object -Last 40) -join ' | ')"
        $add = @(Elements $vsP.Id '^Add$' 'MenuItem' | Where-Object { -not $_.Current.IsOffscreen })[0]
        if ($add) { if ($pre) { TutShot "$pre-2-add" $add 'click' }; try { $add.GetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern).Expand() } catch { MouseEl $add }; Start-Sleep 2
            $c = @(Elements $vsP.Id '^Class' 'MenuItem' | Where-Object { -not $_.Current.IsOffscreen })[0]
            if ($c) { if ($pre) { TutShot "$pre-3-class" $c 'click' }; MouseEl $c } }
    }
    $btn = $null; for ($i = 0; $i -lt 10 -and -not $btn; $i++) { Start-Sleep 1; $btn = @(Elements $vsP.Id '^Add$' 'Button' | Where-Object { -not $_.Current.IsOffscreen })[0] }
    if (-not $btn) { [Windows.Forms.SendKeys]::SendWait('{ESC}{ESC}'); Front; [Windows.Forms.SendKeys]::SendWait('+%c'); for ($i = 0; $i -lt 15 -and -not $btn; $i++) { Start-Sleep 1; $btn = @(Elements $vsP.Id '^Add$' 'Button' | Where-Object { -not $_.Current.IsOffscreen })[0] } }
    if ($btn) {
        $box = @(Elements $vsP.Id '^Name' 'Edit' | Where-Object { -not $_.Current.IsOffscreen })[0]
        if (-not $box) { try { $f = [Windows.Automation.AutomationElement]::FocusedElement; if ((ElType $f) -match 'Edit') { $box = $f } } catch { } }
        $set = $false; if ($box) { try { $box.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($file); $set = $true } catch { } }
        if (-not $set) { [Windows.Forms.SendKeys]::SendWait('^a' + $file) }
        Start-Sleep 2; if ($pre) { TutShot "$pre-4-name" $box 'type'; TutShot "$pre-5-ok" $btn 'click' }
        [void](ClickEl $btn); Start-Sleep 6
    }
    $made = Test-Path (Join-Path $pd $file); Check "add-$file" $made "Add -> Class יצר את $file"
    if (-not $made) { [Windows.Forms.SendKeys]::SendWait('{ESC}{ESC}'); [IO.File]::WriteAllText((Join-Path $pd $file), ''); Start-Sleep 3 }
}
function Code([string]$file, [string]$code, [string]$shot) {
    for ($t = 0; $t -lt 6; $t++) { try { $d = GetDte; $null = $d.ItemOperations.OpenFile((Join-Path $pd $file)); $td = $d.ActiveDocument.Object('TextDocument'); $td.StartPoint.CreateEditPoint().ReplaceText($td.EndPoint, $code, 0); $d.ActiveDocument.Selection.StartOfDocument($false); $d.ActiveDocument.Save(); break } catch { Info "קוד ${file}: $_"; Start-Sleep 2 } }
    Start-Sleep 5; TutShot $shot $null 'type'
}
AddClass 'Animal.cs' 'tut-30'
Code 'Animal.cs' "public class Animal`r`n{`r`n    private string name;`r`n`r`n    public Animal(string name)`r`n    {`r`n        this.name = name;`r`n    }`r`n`r`n    public virtual string Say()`r`n    {`r`n        return name + `": ...`";`r`n    }`r`n}`r`n" 'tut-31-animal-code'
AddClass 'Dog.cs' ''
Code 'Dog.cs' "public class Dog : Animal`r`n{`r`n    public Dog(string name) : base(name)`r`n    {`r`n    }`r`n`r`n    public override string Say()`r`n    {`r`n        return `"Hav!`";`r`n    }`r`n}`r`n" 'tut-32-dog-code'
Code 'Program.cs' "Animal[] zoo = { new Animal(`"Bubu`"), new Dog(`"Rex`") };`r`n`r`nfor (int i = 0; i < zoo.Length; i++)`r`n{`r`n    Animal a = zoo[i];`r`n    Console.WriteLine(a.Say());`r`n}`r`n" 'tut-33-program-code'
Front; $items = @(Tree '^(Animal|Dog|Program)\.cs')
Check 'lesson-tree' ($items.Count -ge 3) 'שלושת הקבצים בפרויקט אחד' (($items | ForEach-Object { ElName $_ }) -join ';')
TutShot 'tut-34-three-files' $null 'look' (UnionRect $items)
$runBtn = ToolbarButton $vsP.Id @('הרצה ויזואלית')
TutShot 'tut-35-run' $runBtn 'click'
$v = @('waitwin הרצה ויזואלית', 'wait 3500', 'target הבא', 'mark v00'); for ($k = 1; $k -le 14; $k++) { $v += @('click הבא', 'wait 1500', 'target הבא', ('mark v{0:D2}' -f $k)) }; $v += 'mark v-end'
$st = RunStage 'viewer' 'tut-36' $v { if ($runBtn) { ClickEl $runBtn } else { 'אין כפתור' } } 200
Check 'run' ($st -eq 'done') '"הרצה ויזואלית": כל הקבצים רצים יחד' $st
KillDsviz; Start-Sleep 2; Front
$insBtn = ToolbarButton $vsP.Id @('הוספת מבנה נתונים')
TutShot 'tut-40-dsviz-class' $insBtn 'click'

New-Item -ItemType Directory -Force (Join-Path $Out 'tutorial') | Out-Null
$steps = @($script:tut | Where-Object { Test-Path (Join-Path $Out $_.shot) })
$steps | ForEach-Object { Move-Item (Join-Path $Out $_.shot) (Join-Path $Out 'tutorial') -Force }
$info = [ordered]@{ vs = "$vsName $vsVer"; screen = [ordered]@{ w = [Windows.Forms.SystemInformation]::VirtualScreen.Width; h = [Windows.Forms.SystemInformation]::VirtualScreen.Height }; steps = $steps }
[IO.File]::WriteAllText((Join-Path $Out 'tutorial\steps.json'), ($info | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding($false)))
Log "== $($steps.Count) צעדים, $script:fails כישלונות"
Save-Summary; KillJava
exit $script:fails
