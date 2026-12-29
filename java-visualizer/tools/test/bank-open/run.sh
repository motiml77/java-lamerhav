#!/bin/sh
# כל פתיחה של תרגיל מהמאגר — הבסיס שלם (BankOpenIt). אחרי tools/build-lib.sh ו-tools/build-bank-vs.sh. שימוש: run.sh [תיקיית עבודה]
cd "$(dirname "$0")/../../.."
W=${1:-$(mktemp -d)}; mkdir -p "$W/cls" "$W/work"
unset _JAVA_OPTIONS JAVA_TOOL_OPTIONS
CP="build/lab-vs/dsviz-bank-vs.jar:release/dsviz.jar"
javac -encoding UTF-8 -nowarn -cp "$CP" -d "$W/cls" tools/test/bank-open/BankOpenIt.java || exit 1
mkdir -p "$W/template/lib" && cp -r csharp/project/. "$W/template/"
[ -f "$W/template/lib/Unit4.CollectionsLib.dll" ] || echo dll > "$W/template/lib/Unit4.CollectionsLib.dll"   # רק הקובץ — לא מקמפלים כאן
run() { if [ -n "$DISPLAY" ]; then "$@"; else xvfb-run -a "$@"; fi; }
run java -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "$CP:$W/cls" il.lamerhav.dsviz.BankOpenIt "$W/template" "$W/work"
