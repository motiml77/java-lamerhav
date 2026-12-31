#!/bin/sh
# צילומים של נוסח השאלות מהמאגר, בלי לפתוח את התוכנות (ב-xvfb): Swing ‏(Visual Studio / IntelliJ / VS Code) או SWT ‏(Eclipse).
#   sh tools/test/bank-view/run.sh swing <תיקיית צילומים> <שאלה>[:cs][:רוחב][:הגדלה][:HiDPI] ...
#   sh tools/test/bank-view/run.sh swt   <תיקיית צילומים> <שאלה>[:cs][:רוחב] ...
# למשל: run.sh swing /tmp/shots tree-range-order loops-class-grades:cs list-store-games::410 loops-kaprekar:::1.5
# צריך release/ (dsviz.jar, ול-SWT גם התוסף של Eclipse ו-build/eclipse-deps — tools/eclipse-deps.py)
set -e
cd "$(dirname "$0")/../../.."
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS
KIND=$1; OUT=$2; shift 2
C=build/test/bank-view-$KIND; rm -rf "$C"; mkdir -p "$C" "$OUT"
EB=eclipse-bank/src/il/lamerhav/dsviz; EP=eclipse-plugin/src/il/lamerhav/dsviz
if [ "$KIND" = swing ]; then
    CP="$C:release/dsviz.jar"
    javac -encoding UTF-8 -nowarn -cp release/dsviz.jar -sourcepath access/src -d "$C" $(find vs-bank/src -name '*.java') \
        $EB/BankStore.java $EB/BankClasses.java $EB/BankText.java $EB/BankSubmit.java $EB/BankProgress.java $EB/BankSections.java $EB/BankHomework.java $EB/HomeworkBadge.java \
        $EP/CsSolution.java $EP/RunCheck.java csharp/new-exercise/src/il/lamerhav/dsviz/VsDte.java access/src/il/lamerhav/dsviz/RtlText.java tools/test/bank-view/BankViewSwing.java
    MAIN=BankViewSwing
else
    DEPS="$(ls build/eclipse-deps/*.jar | tr '\n' ':')release/il.lamerhav.dsviz_1.0.1.jar"
    CP="$C:$DEPS"
    javac -encoding UTF-8 -nowarn -cp "$DEPS" -d "$C" $(find eclipse-bank/src -name '*.java') tools/test/bank-view/BankViewSwt.java
    MAIN=BankViewSwt
fi
cp -r eclipse-bank/icons "$C/"
LC_ALL=C.UTF-8 xvfb-run -a -s "-screen 0 1600x4000x24" java -Duser.home="$PWD/$C/home" -Ddsviz.home="$PWD/$C/home" -Ddsviz.bank="$PWD/bank" \
    -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "$CP" il.lamerhav.dsviz.$MAIN "$OUT" "$@"
