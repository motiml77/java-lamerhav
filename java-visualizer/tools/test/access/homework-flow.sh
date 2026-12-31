#!/bin/sh
# תרחיש שלם של שיעורי הבית (worker/test/homework-e2e.mjs): המורה בדף האמיתי (Chromium), התלמידים בקוד האמיתי של הלקוח
# (HomeworkFlowIt — Account / Submit / BankHomework / חלון המאגר ב-Swing, ב-xvfb), מול השרת המקומי והאמולטור.
# בונה את הלקוח מהמקור כמו run.sh (בלי release/), ועם FlatLaf והגופנים — כמו ב-dsviz.jar של ההתקנה (כך נראה החלון אצל התלמיד).
# מריצים מתוך worker:  npm run test:homework   (מפעיל את האמולטור)
# צילומי מסך: $HW_SHOTS (ברירת מחדל: תיקייה זמנית). HW_WORK — תיקיית העבודה (לא נמחקת).
set -e
cd "$(dirname "$0")/../../.."
R="$(pwd)"
W="${HW_WORK:-$(mktemp -d)}"
LIB="$W/lib"
CLS="$W/cls"
VSB="$W/vsb"
mkdir -p "$LIB" "$CLS" "$VSB"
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
javac -encoding UTF-8 -nowarn -cp "$LIB:$VSB" -d "$CLS" tools/test/access/*.java tools/test/bank/BankHomeworkTest.java
rc=0
HW_JAVA_CP="$CLS:$VSB:$LIB" HW_LIB="$LIB" HW_BANK="$R/bank" HW_WORK_DIR="$W/run" node worker/test/homework-e2e.mjs || rc=1
[ -n "$HW_WORK" ] || rm -rf "$W"
exit $rc
