#!/bin/sh
# הלקוח מהמקור (בלי release/) לבדיקות שיעורי הבית וההגשה בלי אינטרנט במחשב אחר (Windows — homework-win.ps1):
# אותה בנייה כמו homework-flow.sh — הספרייה עם FlatLaf והגופנים (כמו release/dsviz.jar, כך נראה החלון אצל התלמיד), המאגר של
# Visual Studio / IntelliJ (vs-bank + BankHomework / BankSubmit / BankProgress ...), הכניסה המשותפת, והבדיקות עצמן.
#   build-client.sh <תיקיית פלט>   →   <פלט>/lib  <פלט>/vsb  <פלט>/cls   (ה-classpath: cls;vsb;lib)
set -e
OUT=$1
[ -n "$OUT" ] || { echo "build-client.sh <תיקיית פלט>"; exit 2; }
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
cd "$(dirname "$0")/../../.."
R="$(pwd)"
LIB="$OUT/lib"
VSB="$OUT/vsb"
CLS="$OUT/cls"
rm -rf "$LIB" "$VSB" "$CLS"
mkdir -p "$LIB" "$VSB" "$CLS"
export JAVA_TOOL_OPTIONS=
E=eclipse-plugin/src/il/lamerhav/dsviz
FORCE=1 sh tools/build-access.sh > /dev/null
ACC="$R/build/access/dsviz-access.jar"
javac --release 8 -Xlint:-options -encoding UTF-8 -nowarn -d "$LIB" $(find src/unit4 -name '*.java' ! -name JdiTracer.java)
(cd "$LIB" && unzip -qo "$ACC" -x 'META-INF/*')
javac --release 8 -Xlint:-options -encoding UTF-8 -nowarn -cp "$LIB" -d "$LIB" $E/Scaffold.java $E/NameCheck.java $E/CsSolution.java $E/ClassGen.java $E/PolyPanels.java \
    $E/WorkerClient.java $E/ExerciseFiles.java $E/AiScaffold.java $E/SolutionCheck.java $E/RunCheck.java \
    $E/SolutionStore.java $E/ExercisePipeline.java $E/SubmitCli.java $(find csharp/new-exercise/src -name '*.java')
# כמו release/dsviz.jar (tools/build-lib.sh): FlatLaf והגופנים בתוך הספרייה
mkdir -p "$LIB/unit4/collectionsLib/fonts"
cp third-party/fonts/*.ttf "$LIB/unit4/collectionsLib/fonts/"
(cd "$LIB" && unzip -qo "$R/third-party/flatlaf-3.5.4.jar" -x 'META-INF/MANIFEST.MF' 'META-INF/LICENSE' 'module-info.class')
javac --release 8 -Xlint:-options -encoding UTF-8 -nowarn -cp "$LIB" -d "$VSB" $(find vs-bank/src -name '*.java') \
    eclipse-bank/src/il/lamerhav/dsviz/BankStore.java eclipse-bank/src/il/lamerhav/dsviz/BankClasses.java eclipse-bank/src/il/lamerhav/dsviz/BankText.java eclipse-bank/src/il/lamerhav/dsviz/BankSubmit.java eclipse-bank/src/il/lamerhav/dsviz/BankProgress.java eclipse-bank/src/il/lamerhav/dsviz/BankSections.java eclipse-bank/src/il/lamerhav/dsviz/BankHomework.java eclipse-bank/src/il/lamerhav/dsviz/HomeworkBadge.java \
    $E/CsSolution.java
(cd "$VSB" && unzip -qo "$ACC" -x 'META-INF/*')
sh tools/check-jre-modules.sh "$VSB" "$LIB"
javac -encoding UTF-8 -nowarn -cp "$LIB:$VSB" -d "$CLS" tools/test/access/*.java tools/test/bank/BankHomeworkTest.java
echo "$OUT (cls:vsb:lib)"
