#!/bin/sh
# "מאגר תרגילים" ל-Visual Studio (C#) — גרסת בדיקה (לא חלק מההתקנה לתלמידים):
#   build/lab-vs/dsviz-bank-vs.jar   — החלונות (Swing) + המאגר (גרסת C# של כל שאלה) + הסמלים; רץ ליד dsviz.jar של ההתקנה
#   build/lab-vs/install.cmd         — מעתיק ל-%LOCALAPPDATA%\DSViz\lab (בלי קיצורים בשולחן העבודה — הכפתורים בסרגל של Visual Studio; uninstall.cmd — מסיר)
# לפני הבנייה כל שאלה נבדקת (tools/test/bank-check.sh — גם גרסת C#, אם יש dotnet).
set -e
cd "$(dirname "$0")/.."
. tools/unz.sh   # unz: כמו unzip -qo ... -x ..., גם כשאין unzip (Git Bash של GitHub)
[ -f release/dsviz.jar ] || sh tools/build-lib.sh
[ "$SKIP_BANK_CHECK" = 1 ] || sh tools/test/bank-check.sh
OUT=build/bank-vs
rm -rf "$OUT" && mkdir -p "$OUT/bank" "$OUT/icons/topics"
# נגד dsviz.jar של ההתקנה (VsSubmit, ExercisePipeline, RtlDialog, NestedDiagram...); BankStore ו-BankProgress — מ-eclipse-bank (בלי Eclipse)
# הכניסה (dsviz-access.jar) בתוך התוספת, כמו CsSolution: גם כשה-dsviz.jar של ההתקנה ישן
sh tools/build-access.sh > /dev/null
(cd "$OUT" && unz ../access/dsviz-access.jar 'META-INF/*')
# מפריד ה-classpath: ב-Windows (Git Bash — javac של Windows, ב-CI של dsviz-vs-matrix.yml) נקודה-פסיק, אחרת נקודתיים
S=:; case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) S=';' ;; esac
javac ${JAVAC_FLAGS:---release 8} -encoding UTF-8 -nowarn -cp "$OUT${S}release/dsviz.jar" -d "$OUT" \
    $(find vs-bank/src -name '*.java') eclipse-bank/src/il/lamerhav/dsviz/BankStore.java eclipse-bank/src/il/lamerhav/dsviz/BankClasses.java eclipse-bank/src/il/lamerhav/dsviz/BankText.java eclipse-bank/src/il/lamerhav/dsviz/BankSubmit.java eclipse-bank/src/il/lamerhav/dsviz/BankProgress.java eclipse-bank/src/il/lamerhav/dsviz/BankSections.java eclipse-bank/src/il/lamerhav/dsviz/BankHomework.java eclipse-bank/src/il/lamerhav/dsviz/HomeworkBadge.java \
    eclipse-plugin/src/il/lamerhav/dsviz/CsSolution.java eclipse-plugin/src/il/lamerhav/dsviz/RunCheck.java csharp/new-exercise/src/il/lamerhav/dsviz/VsDte.java
# המאגר של Visual Studio רץ ב-Java של ההתקנה (jlink) — כולל הכניסה (Account / AccessGate): בלי מודול שלא נכנס אליה
sh tools/check-jre-modules.sh "$OUT" release/dsviz.jar
# CsSolution בתוך התוספת (והיא קודם ב-classpath): Visual Studio פתוח מוסיף / מוציא את הפרויקט בעצמו — גם כשה-dsviz.jar של ההתקנה ישן
# וגם RunCheck (בדיקת ההרצה של "הגשה למורה") — dsviz.jar ישן עוד לא כולל אותה
cp eclipse-bank/icons/bank.png eclipse-bank/icons/question.png "$OUT/icons/"
cp eclipse-bank/icons/topics/*.png "$OUT/icons/topics/"
cp bank/topics.json "$OUT/bank/"
LIST=""
for f in $(cd bank && find . -mindepth 2 -name '*.json' | sed 's|^\./||' | sort); do
    mkdir -p "$OUT/bank/$(dirname "$f")" && cp "bank/$f" "$OUT/bank/$f"
    LIST="$LIST${LIST:+, }\"$f\""
done
printf '{ "questions": [%s] }\n' "$LIST" > "$OUT/bank/index.json"
# הגרסה בחלון המאגר ("גרסה 1.0.3") — BankStore.version(); SHORTVER מגיע מ-build-all.sh
[ -z "${SHORTVER:-}" ] || printf 'version=%s\nbuild=%s\n' "$SHORTVER" "${BUILDNO:-}" > "$OUT/bank/version.properties"
mkdir -p build/lab-vs
rm -f build/lab-vs/*
jar --create --file build/lab-vs/dsviz-bank-vs.jar -C "$OUT" .
cp vs-bank/install/install-bank-vs.ps1 vs-bank/install/install.cmd vs-bank/install/uninstall.cmd build/lab-vs/
cat > build/lab-vs/התקנה.txt <<'TXT'
מאגר תרגילים — גרסת בדיקה ל-Visual Studio / C# (רק לך, לא לתלמידים)

צריך: DSViz מותקן עם חבילת C# (DSViz-Setup.exe), ותיקיית התרגילים מסמכים\DataStructures-CS.

התקנה: לחיצה כפולה על install.cmd.
  בסרגל של DSViz ב-Visual Studio (וב-Rider: תפריט התחלה ← מבני נתונים):
    "מאגר שאלות"                — בוחרים נושא ושאלה (קל / בינוני / קשה) ולוחצים "צור תרגיל":
                                    נוצר פרויקט בפתרון DataStructures-CS, עם פעולה לכל סעיף ו-Main שמריץ ומדפיס.
    "השאלה"                     — החלון הצף של השאלה האחרונה (נוסח, ציורים, "לפעולה של סעיף א", הצעה לפתרון, הפלט הרצוי).
  ב-Visual Studio: מאשרים Reload, קליק ימני על הפרויקט החדש ← Set as Startup Project, ומריצים ב"הרצה ויזואלית".
  "סיימתי את התרגיל" (בחלון הצף): סימון ירוק, והפרויקט נמחק מהפתרון עם כל הקבצים שלו.

הסרה: לחיצה כפולה על uninstall.cmd.
ההתקדמות נשמרת בקובץ bank-progress-cs.json בתיקייה .dsviz שבתיקיית המשתמש.
TXT
echo "build/lab-vs/dsviz-bank-vs.jar ($(echo "$LIST" | tr ',' '\n' | grep -c json) שאלות)"
