#!/bin/sh
# כל הבדיקות. להריץ אחרי tools/build-all.sh
set -e
cd "$(dirname "$0")"
W=../../build/test
JAR="$(cd ../../release && pwd)/dsviz.jar"
rm -rf "$W" && mkdir -p "$W"
# מריץ פקודה ומציג רק את N השורות האחרונות — אבל אם היא נכשלה: כל הפלט, והבדיקות נעצרות (בלי "| tail" שמסתיר כישלון)
LAST_OUT="$(cd "$W" && pwd)/.last-output"
last() {
    n=$1; shift
    if "$@" > "$LAST_OUT" 2>&1; then tail -n "$n" "$LAST_OUT"; else
        st=$?; cat "$LAST_OUT"; echo "נכשל ($st): $*"; exit 1; fi
}
echo "== 1. התבניות של VS Code ושל Eclipse מפיקות קוד זהה (תרגילים + הוספה לקוד)"
last 1 node combos.js "$W/js"
javac -encoding UTF-8 -d "$W/cls" ../../eclipse-plugin/src/il/lamerhav/dsviz/Scaffold.java ScaffoldAll.java
java -cp "$W/cls" ScaffoldAll "$W/combos.txt" "$W/java" >/dev/null
diff -r "$W/js" "$W/java" && echo "זהה"
javac -encoding UTF-8 -cp "$W/cls" -d "$W/cls" RandomCheck.java
echo "== 1ב. בדיקת שם למשתנה חדש (לא מתנגש בקוד) — אותן תשובות ב-JS וב-Java"
node names-test.js
javac -encoding UTF-8 -cp "$W/cls" -d "$W/cls" ../../eclipse-plugin/src/il/lamerhav/dsviz/NameCheck.java ../../csharp/new-exercise/src/il/lamerhav/dsviz/cs/ScaffoldCs.java NameCheckTest.java
java -Dstdout.encoding=UTF-8 -cp "$W/cls" NameCheckTest names-cases.txt
java -cp "$W/cls" RandomCheck "$W/randoms.txt"
echo "== 2. כל התרגילים וכל קטעי הקוד מתקמפלים מול הספרייה"
mkdir -p "$W/compile"
for f in "$W"/js/C*.java; do grep -q '^ERROR' "$f" || cp "$f" "$W/compile/"; done
n=0
for f in "$W"/js/S*.snippet; do
    grep -q '^ERROR' "$f" && continue
    n=$((n+1)); c="Snip$n"
    { echo "import unit4.collectionsLib.*;"; echo "public class $c { public static void main(String[] args) {"; cat "$f"; echo "} }"; } > "$W/compile/$c.java"
done
javac -encoding UTF-8 -nowarn -cp "$JAR" -d "$W/run" "$W"/compile/*.java
echo "$(ls "$W/compile" | wc -l) קבצים התקמפלו"
for c in C1 C200 C500 C800 C1000 Snip1 Snip40 Snip80; do
    [ -f "$W/run/$c.class" ] && java -Djava.awt.headless=true -cp "$W/run:$JAR" $c > "$W/run/$c.out" 2>&1 \
        && ! grep -q Exception "$W/run/$c.out" || { echo "נכשל: $c"; cat "$W/run/$c.out"; exit 1; }
done
echo "הרצת דוגמאות: תקין"
# מחלקות שהתלמיד כתב בעצמו (בלי שדה שם, רשימה מקושרת משלו עם מעגל, toString משלו) ומחרוזות — בהרצה שורה-שורה
mkdir -p "$W/userclass"
javac -g -encoding UTF-8 -nowarn -cp "$JAR" -d "$W/userclass" userclass/shapes/*.java
(cd "$W/userclass" && cp -r "$OLDPWD/userclass/shapes" . && timeout 120 java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -Ddsviz.visual=true \
    -cp ".:$JAR" unit4.collectionsLib.LineByLine shapes.Main > out.txt 2>&1)
U="$W/userclass/out.txt"
! grep -q "5000 צעדים" "$U" && grep -q "p=Point {x=3 · y=4}" "$U" && grep -q "st=Stack \[{x=3 · y=4}\]" "$U" \
    && grep -q "word.charAt(last)  →  'f'" "$U" && grep -q 'word.substring(1, last)  →  "bcde"' "$U" \
    && grep -q "השוני הראשון במקום 2" "$U" && grep -q "הפעולה toString מחזירה" "$U" \
    && echo "מחלקות של התלמיד ומחרוזות: כרטיסים, ותיאור הפעולות על מחרוזות (charAt / substring / compareTo) — בלי לולאה בגלל toString" \
    || { echo "נכשל: מחלקות של התלמיד / מחרוזות"; tail -30 "$U"; exit 1; }
# לולאות: for, מקוננות (גם j < i), while, do-while, for-each, ולולאות שעוברות על מערך / תור / מחסנית / רשימה
mkdir -p "$W/loops"
javac -g -encoding UTF-8 -nowarn -cp "$JAR" -d "$W/loops" loops/loops/*.java
(cd "$W/loops" && cp -r "$OLDPWD/loops/loops" . && timeout 120 java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -Ddsviz.visual=true \
    -cp ".:$JAR" unit4.collectionsLib.LineByLine loops.Main > out.txt 2>&1 \
    && timeout 120 java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -Ddsviz.visual=true -cp ".:$JAR" unit4.collectionsLib.LineByLine loops.Data > data.txt 2>&1)
L2="$W/loops/out.txt"
L3="$W/loops/data.txt"
grep -qF "for (int i = 0; i < 4; i++) סיבוב 2, i=1 [0,(1),2,3], תנאי: 1 < 4 → true" "$L2" \
    && grep -qF "לולאה פנימית: for (int j = 0; j < i; j++) סיבוב 2, j=1 [0,(1)]" "$L2" \
    && grep -qF "הזוגות (i, j): ../x./xO" "$L2" \
    && grep -qF "while (n > 1) סיבוב 3, n: 20 → 10 → 5, תנאי: 5 > 1 → true" "$L2" \
    && grep -qF "do { ... } while (k > 0) סיבוב 3, k: 3 → 2 → 1, תנאי: 0 > 0 → false" "$L2" \
    && grep -qF "for (int x : arr) סיבוב 2 [0,(1)], על מערך arr [5, 6], x = 6" "$L2" \
    && grep -qF "for (int i = 1; i < arr.length; i++) סיבוב 2, i=2 [0,1,(2)], על מערך arr [7, 3, 9], תנאי: 2 < 3 → true" "$L3" \
    && grep -qF "while (!q.isEmpty()) סיבוב 1, על תור q [4, 5], בתור q יש עוד 2 איברים, תנאי: !q.isEmpty() → true" "$L3" \
    && grep -qF "while (!st.isEmpty()) סיבוב 2, על מחסנית st, המחסנית st ריקה, תנאי: !st.isEmpty() → false" "$L3" \
    && grep -qF "p מצביע על חוליה עם הערך 2, תנאי: p != null → true" "$L3" \
    && grep -qF "הלולאה הפנימית מתחילה מחדש — כי i התקדם ל-1" "$L3" \
    && echo "לולאות: סיבובים, תנאי עם ערכים, סרגל ערכים / מערך, תור / מחסנית / רשימה, היסטוריה ב-while, ולולאות מקוננות" \
    || { echo "נכשל: לולאות"; grep -h "לולאה\|הזוגות" "$L2" "$L3" | head -30; exit 1; }
echo "== 3. התוסף של VS Code (מול חיקוי של ה-API)"
last 2 node vscode-test.js
last 1 node javac-poly-test.js "$W/javac-poly"
echo "== 3ב. החלון \"הוסף מבנה נתונים\" של VS Code בדפדפן (Chromium): לחיצות, ערכים אקראיים, בדיקת שם, ציור"
last 1 node addstructure-test.js "$W"
echo "== 3ג. \"צור מחלקה\": אותו קוד ב-Java (Eclipse / IntelliJ / Visual Studio) וב-VS Code, סריקת הפרויקט, והמחלקות מתקמפלות ורצות (Java ו-C#)"
last 8 sh classgen-tests.sh "$W/classgen"
echo "== 4. הרצה שורה אחר שורה (JDI) — כל שורה מתועדת עם המשתנים"
L="$W/lines"
mkdir -p "$L"
cp ../../src/Main.java "$L/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$L" "$L/Main.java"
# שורת "התוכנית הסתיימה" נכתבת מחוט רקע — בלי חלון (כמו כאן) היא לפעמים נאבדת כשהתהליך נסגר מהר; מנסים עד 3 פעמים
ok=0
for try in 1 2 3; do
    (cd "$L" && java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Main > out.txt 2>&1)
    if grep -q 'שורה [0-9]*:.*total += x;.*total=0, x=9' "$L/out.txt" && grep -q 'הסכום: 21' "$L/out.txt" && grep -q 'התוכנית הסתיימה' "$L/out.txt"; then ok=1; break; fi
done
[ $ok = 1 ] && echo "עובד: $(grep -c 'שורה ' "$L/out.txt") שורות" || { echo "נכשל"; cat "$L/out.txt"; exit 1; }
echo "== 5. הרצה רגילה (Run) — רק פלט לקונסול, בלי חלון ובלי תיעוד צעדים"
(cd "$L" && java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" Main > plain.txt 2>&1)
grep -q 'הסכום: 21' "$L/plain.txt" && ! grep -q '#1 ' "$L/plain.txt" && [ "$(wc -l < "$L/plain.txt")" -le 3 ] \
    && echo "עובד: $(wc -l < "$L/plain.txt") שורות פלט בלבד" || { echo "נכשל"; cat "$L/plain.txt"; exit 1; }
(cd "$L" && java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -Ddsviz.visual=true -cp ".:$JAR" Main > visual.txt 2>&1)
grep -q '#1 ' "$L/visual.txt" && echo "הרצה ויזואלית (טקסט כשאין מסך): מתועדת" || { echo "נכשל"; cat "$L/visual.txt"; exit 1; }

echo "== 5א. שגיאות שהתלמיד רואה בציור: מבנה ריק, null, מערך, וחוליות שאבדו (אין מצביע)"
P="$W/problems"
mkdir -p "$P"
javac -g -encoding UTF-8 -cp "$JAR" -d "$P" $(find problems -name "*.java")
card() {  # card <class> <expected text>
    (cd "$P" && java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine "$1" > "$1.txt" 2>&1) || true
    grep -qF "$2" "$P/$1.txt" && echo "  ok  $1: $2" || { echo "  FAIL $1: חסר $2"; cat "$P/$1.txt"; exit 1; }
}
card bugs.EmptyPop '[כרטיס empty-stack s pop()]'
card bugs.EmptyQueue '[כרטיס empty-queue q head()]'
card bugs.NullNode '[כרטיס null p getValue()]'
card bugs.TreeNull '[כרטיס null t getValue()]'
card bugs.Index '[כרטיס index]'
card lost.LostCheck 'MARK-NO-LOSS-ABOVE'
sed '/MARK-NO-LOSS-ABOVE/q' "$P/lost.LostCheck.txt" | grep -q 'אבד' && { echo "  FAIL חוליה סומנה כאבודה בלי סיבה"; cat "$P/lost.LostCheck.txt"; exit 1; }
sed '1,/MARK-NO-LOSS-ABOVE/d' "$P/lost.LostCheck.txt" | grep -q 'אבד' && echo "  ok  ראש הרשימה שאבד מסומן (ורק הוא)" || { echo "  FAIL ראש שאבד לא סומן"; cat "$P/lost.LostCheck.txt"; exit 1; }

echo "== 5ג. פעולות העזר מהספרייה: Helpers.size / Helpers.duplicate — לא משנות את המבנה, ומעתיקות גם מבנים פנימיים"
H="$W/helpers"
mkdir -p "$H"
cp helpers/HelpersCheck.java "$H/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$H" "$H/HelpersCheck.java"
java -Dstdout.encoding=UTF-8 -cp "$H:$JAR" HelpersCheck > "$H/out.txt" 2>&1 && grep -q MARK-END "$H/out.txt" && grep '^  ok' "$H/out.txt" || { cat "$H/out.txt"; exit 1; }
(cd "$H" && java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine HelpersCheck > lines.txt 2>&1) || true
# שורה 14 (sc = Helpers.duplicate(s)): השורה עצמה וצעד אחד של העותק — בלי ה-pop/push שבפנים, והעותק נקרא sc
grep -q '  size(s)  →  3' "$H/lines.txt" && grep -q '  duplicate(s)  →  עותק חדש' "$H/lines.txt" \
    && [ "$(grep -c '(HelpersCheck.java:14)' "$H/lines.txt")" = 2 ] && grep -q ' sc.pop()  →  3' "$H/lines.txt" \
    && echo "  ok  בהרצה הוויזואלית: כל קריאה היא צעד אחד, והעותק נקרא בשם המשתנה" || { echo "  FAIL צעדים של Helpers"; grep 'Helpers\|java:1[46])' "$H/lines.txt"; exit 1; }
# בלי "Helpers.": שורת import static אחת, וקוראים ל-size(q) / duplicate(q) ישירות
cp helpers/BareCalls.java "$H/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$H" "$H/BareCalls.java"
java -Dstdout.encoding=UTF-8 -cp "$H:$JAR" BareCalls > "$H/bare.txt" 2>&1 && grep -q 'size 2 1' "$H/bare.txt" \
    && (cd "$H" && java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine BareCalls > bare-lines.txt 2>&1; true) \
    && grep -q '  duplicate(q)  →  עותק חדש      copy' "$H/bare-lines.txt" \
    && echo "  ok  size(q) / duplicate(q) בלי Helpers. (import static)" || { echo "  FAIL קריאה בלי Helpers."; cat "$H/bare.txt"; grep 'size\|duplicate' "$H/bare-lines.txt"; exit 1; }

echo "== 5ד. תנאים בהרצה הוויזואלית: המשתנים בקטן, האם התנאי מתקיים, ואיזה ענף רץ (if / else / else if, while, for, do-while)"
C="$W/conds"
mkdir -p "$C"
cp conds/Conds.java "$C/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$C" "$C/Conds.java"
(cd "$C" && java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Conds > out.txt 2>&1) || true
conds() {   # $1 = הקובץ, ואחריו השורות שחייבות להופיע
    f=$1; shift
    for want in "$@"; do
        grep -qF -- "$want" "$f" && echo "  ok  $want" || { echo "  FAIL חסר: $want"; grep '^  \[' "$f"; exit 1; }
    done
}
conds "$C/out.txt" \
    'שורה 23 if: x % 2 == 0 | 7 % 2 == 0 | x=7 | false עוברים ל-else]' 'שורה 27: else של שורה 23]' \
    'שורה 30 if: x > 5 | 7 > 5 | x=7 | true נכנסים ל-if]' 'שורה 31: if של שורה 30]' \
    'while: !s.isEmpty() | !false | s=Stack [8,3] | true ממשיכים לסיבוב]' 'while: !s.isEmpty() | !true | s=Stack [] | false יוצאים מהלולאה]' \
    'שורה 41 if: v > 5 | 3 > 5 | v=3 | false מדלגים על ה-if]' \
    'for: i < 2 | 0 < 2 | i=0 | true ממשיכים לסיבוב]' 'for: i < 2 | 2 < 2 | i=2 | false יוצאים מהלולאה]' \
    'do: k > 1 | 2 > 1 | k=2 | true חוזרים לסיבוב נוסף]' 'do: k > 1 | 1 > 1 | k=1 | false יוצאים מהלולאה]' \
    'שורה 6 if: x < 0 | 0 < 0 | x=0 | false עוברים ל-else if]' 'שורה 11: else של שורה 8]' \
    'שורה 16 if: n <= 1 | 1 <= 1 | n=1 | true נכנסים ל-if]' \
    'שורה 8 if: x == 0 | 0 == 0 | x=0 | true נכנסים ל-else if]' \
    'רץ ה-else if — התנאי בשורה 6 לא התקיים, והתנאי בשורה 8 התקיים]' 'רץ ה-else — אף תנאי לא התקיים (שורות 6, 8)]' \
    'רץ ה-else if — התנאים בשורות 55, 57 לא התקיימו, והתנאי בשורה 59 התקיים]' 'רץ ה-else — אף תנאי לא התקיים (שורות 55, 57, 59)]' \
    'רץ ה-else — כי התנאי בשורה 23 לא התקיים]' 'רץ ה-if — כי התנאי בשורה 30 התקיים]'
echo "== 5ד2. תנאים מורכבים (&&, ||, !, סוגריים): כל חלק בנפרד עם הערכים שלו, קיצור (short-circuit), ו'?' כשאי אפשר לחשב"
conds "$C/out.txt" \
    'שורה 71 if: x > 5 && y > 4 | 7 > 5 && 3 > 4 | x=7 y=3 | חלקים: x > 5 ✓, y > 4 ✗ | false מדלגים על ה-if]' \
    'x > 5 מתקיים (7 > 5), אבל y > 4 לא מתקיים (3 > 4) — וב-&& צריך ששניהם יתקיימו]' \
    'שורה 72 if: x > 5 || y > 4 | 7 > 5 || y > 4 | x=7 y=3 | חלקים: x > 5 ✓, y > 4 לא נבדק | true נכנסים ל-if]' \
    'x > 5 מתקיים (7 > 5) — וזה מספיק ב-||, אז את y > 4 לא בודקים בכלל]' \
    'שורה 73 if: x % 2 == 0 && y != 0 || s.length() == 3 | 7 % 2 == 0 && y != 0 || 3 == 3 | x=7 y=3 s="abc" | חלקים: x % 2 == 0 ✗, y != 0 לא נבדק, s.length() == 3 ✓ | true נכנסים ל-if]' \
    'החלק הראשון לא מתקיים, אבל s.length() == 3 מתקיים (3 == 3) — וזה מספיק ב-||]' \
    'שורה 74 if: !(x < 0) && (y == 3 || y == 9) | !(7 < 0) && (3 == 3 || y == 9) | x=7 y=3 | חלקים: !(x < 0) ✓, y == 3 ✓, y == 9 לא נבדק | true נכנסים ל-if]' \
    '!(x < 0) מתקיים (!(7 < 0)), וגם (y == 3 || y == 9) מתקיים]' \
    'שורה 75 if: y > 4 && x / (y - 3) > 1 | 3 > 4 && x / (y - 3) > 1 | y=3 x=7 | חלקים: y > 4 ✗, x / (y - 3) > 1 לא נבדק | false מדלגים על ה-if]' \
    'y > 4 לא מתקיים (3 > 4), ולכן את x / (y - 3) > 1 לא בודקים בכלל]' \
    'שורה 79 while: !st.isEmpty() && st.top() > 0 | !false && 5 > 0 | st=Stack [5,2] | חלקים: !st.isEmpty() ✓, st.top() > 0 ✓ | true ממשיכים לסיבוב]' \
    'שורה 79 while: !st.isEmpty() && st.top() > 0 | !true && st.top() > 0 | st=Stack [] | חלקים: !st.isEmpty() ✗, st.top() > 0 לא נבדק | false יוצאים מהלולאה]' \
    '!st.isEmpty() לא מתקיים (!true), ולכן את st.top() > 0 לא בודקים בכלל]' \
    'שורה 82 if: s.indexOf("z") >= 0 || y > 1 | s.indexOf("z") >= 0 || 3 > 1 | s="abc" y=3 | חלקים: s.indexOf("z") >= 0 ?, y > 1 ? | true נכנסים ל-if]' \
    'לא ידוע מה יצא ב-s.indexOf("z") >= 0 (אי אפשר לחשב את זה כאן), אבל התנאי כולו התקיים]'
! grep -q 'for: i < 2 | 1 < 2 | i=1 | false' "$C/out.txt" || { echo "  FAIL ב-for מוצג הערך מלפני ה-i++"; exit 1; }
# הציור של תנאי מורכב בקוד (בלי חלון): קו בצבע של כל חלק מתחת לקוד שלו, גם כשהתנאי ממשיך לשורה הבאה; השבב וההסבר לא מכסים את הקוד
CP="$W/condpaint"
mkdir -p "$CP"
javac -encoding UTF-8 -cp "$JAR" -d "$CP" conds/CondPartsPaint.java
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$CP:$JAR" unit4.collectionsLib.CondPartsPaint "$CP/shot.png" > "$CP/paint.txt" 2>&1 \
    && grep -q MARK-END "$CP/paint.txt" && grep '^  ok' "$CP/paint.txt" || { cat "$CP/paint.txt"; exit 1; }

echo "== 5ה. פעולה שקוראת לפעולת עזר: יוצאים אליה, מי מחכה, מה היא מחזירה, וחוזרים (לא מ-main, ולא רקורסיה)"
K="$W/calls"
mkdir -p "$K"
cp calls/Calls.java "$K/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$K" "$K/Calls.java"
(cd "$K" && java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Calls > out.txt 2>&1) || true
conds "$K/out.txt" \
    'CALLING שורה 29: sumEven() > isEven() | בשורה 29 sumEven() קוראת לפעולת העזר isEven() — יוצאים אליה עם x = 8 | כותרת 9]' \
    'ENTERED שורה 10: sumEven() > isEven() | יצאנו מ-sumEven() (שורה 29) לפעולת העזר isEven() עם x = 8 | כותרת 9]' \
    'ENTERED שורה 6: sumEven() > isEven() > rem() | יצאנו מ-isEven() (שורה 10) לפעולת העזר rem() עם x = 8, d = 2 | כותרת 5]' \
    'RETURNING שורה 6: sumEven() > isEven() > rem() | rem() מחזירה 0 — חוזרים ל-isEven() בשורה 10' \
    'RETURNING שורה 10: sumEven() > isEven() | isEven() מחזירה false — חוזרים ל-sumEven() בשורה 29' \
    'RETURNED שורה 29: sumEven() | חזרנו ל-sumEven() בשורה 29 — isEven() החזירה true, ממשיכים מאותה נקודה' \
    'INSIDE שורה 17: maxOf() > bigger() | בתוך פעולת העזר bigger() · maxOf() מחכה בשורה 43 לתשובה' \
    'RETURNING שורה 22: maxOf() > report() | report() הסתיימה — חוזרים ל-maxOf() בשורה 45' \
    'RETURNED שורה 46: maxOf() | חזרנו ל-maxOf() מהקריאה בשורה 45 — report() הסתיימה, ממשיכים בשורה 46'
! grep -q 'קריאה #[0-9]* [A-Z]* שורה [0-9]*: main()' "$K/out.txt" || { echo "  FAIL קריאה מ-main סומנה"; exit 1; }
! grep -q 'קריאה #[0-9]* [A-Z]* שורה 5[0-9]:' "$K/out.txt" || { echo "  FAIL שורה ב-main סומנה"; exit 1; }

echo "== 5ו. פעולה שרצה בתוך אובייקט (d1.birthday()): מי this, מאפיינים שהשורה קוראת / משנה, וערכים נכונים בכל רגע"
O="$W/self"
mkdir -p "$O"
cp objects/Pets.java "$O/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$O" "$O/Pets.java"
(cd "$O" && java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Pets > out.txt 2>&1) || true
conds "$O/out.txt" \
    'שורה 16: this=d1 ב-הבנאי Dog() {name=null, age=0} this.name=שינוי]' \
    'שורה 17: this=d1 ב-הבנאי Dog() {name="רקס", age=0} this.age=שינוי]' \
    'שורה 5: נכנסים ל-d1.birthday()]' \
    'שורה 21: this=d1 ב-birthday() {name="רקס", age=3} this.age=שינוי]' \
    'שורה 26: this=d1 ב-bark() {name="רקס", age=4} this.name=קריאה]' \
    'שורה 30: this=d2 ב-isOlderThan() {name="לאסי", age=5} other←d1 this.age=קריאה other.age=קריאה]' \
    'שורה 34: this=d1 ב-getName() {name="רקס", age=4} this.name=קריאה]'

echo "== 5ו2. אובייקט בתוך אובייקט ומערך בתוך אובייקט: כרטיס קטן / תאים קטנים בתוך הכרטיס, עם הערכים של אותו רגע"
# [טבלה ...] = מה מצויר בכרטיס (ObjCard.dump): סוג(תגים){...} לאובייקט פנימי, [..] למערך — * תא שהשתנה, i→1 תווית אינדקס, … נקטע
ON="$W/objnest"
mkdir -p "$ON"
cp objects/Nested.java "$ON/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$ON" "$ON/Nested.java"
(cd "$ON" && timeout 120 java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Nested > out.txt 2>&1) || true
conds "$ON/out.txt" \
    'שורה 44: this: Team(this){name="אלפא", leader=Student(leader){name="נועה", grade=90, team=null}, scores=[0, 0, 0]}]' \
    'שורה 6: t: Team(t){name="אלפא", leader=Student(s){name="נועה", grade=90, team=null}, scores=[0, 0, 0]}]' \
    'שורה 47: this: Team(this){name="אלפא", leader=Student{name="נועה", grade=90, team=null}, scores=[0, 0, 0] i→1}]' \
    'שורה 48: this: Team(this){name="אלפא", leader=Student{name="נועה", grade=90, team=null}, scores=[0, 7*, 0]}]' \
    'שורה 47: this=t ב-setScore() {name="אלפא", leader=→ נועה, scores=[0, 0, 0]} this.scores=שינוי]' \
    'שורה 51: this=t ב-boost() {name="אלפא", leader=→ נועה, scores=[0, 7, 0]} this.leader=קריאה this.leader.grade=שינוי]' \
    'שורה 52: this: Team(this){name="אלפא", leader=Student{name="נועה", grade=95, team=null}, scores=[0, 7, 0]}]' \
    'שורה 57: this: Team(this){name="אלפא", leader=Student{name="נועה", grade=95, team=→ Team}, scores=[0, 7, 0] i→2}]' \
    'שורה 9: s: Student(s){name="נועה", grade=95, team=Team(t){name="אלפא", leader=→ Student, scores=[0, 7, 0]}}]' \
    '[שרשרת #39: b: 2(b)→1(a)→מעגל:0]' \
    'many=[0, 0, 0, 4*, 0, 0, 0, 0, 0, 0, 0, 0, …], people=[null, null]' \
    'people=[דן*, null], grid=[[0, 0, 0], [0, 0, 0]], big=[[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], …], words=[אב, גד]}]' \
    'grid=[[0, 0, 0], [0, 0, 0]] r→r1 c→c2, big=' \
    'grid=[[0, 0, 0], [0, 0, 9*]], big=' \
    'שורה 16: deep: L1(deep){in=L2{in=L3{in=L4{x=4, in=→ {y=5}}}}}]'
# האובייקט שמצויר בתוך כרטיס לא מצויר שוב לבד (s בתוך t — אין כרטיס של s באותו צעד), ומערך-מאפיין לא מקדים את השורה
! grep -qF 'שורה 6: s: Student' "$ON/out.txt" && ! grep -qF 'שורה 7: s: Student' "$ON/out.txt" \
    && ! grep -qF 'שורה 44: this: Team(this){name="אלפא", leader=Student(leader){name="נועה", grade=90, team=null}, scores=[0, 7' "$ON/out.txt" \
    && grep -q '^7 2 20 4$' "$ON/out.txt" \
    && echo "  ok  s מצויר רק בתוך t (בלי כרטיס כפול), scores בבנאי עוד [0, 0, 0], והתוכנית הדפיסה 7 2 20 4" \
    || { echo "  FAIL כרטיס כפול / ערך של רגע אחר / פלט"; grep 'טבלה' "$ON/out.txt" | head -40; exit 1; }
# הציור עצמו (בלי חלון): הכרטיס הפנימי בתוך החיצוני, התאים הקטנים, תא שהשתנה, התגים — והגדלים הגיוניים
javac -encoding UTF-8 -cp "$JAR" -d "$ON" objects/ObjNestPaint.java
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$ON:$JAR" unit4.collectionsLib.ObjNestPaint "$ON/frames" > "$ON/paint.txt" 2>&1 \
    && grep -q MARK-END "$ON/paint.txt" && grep '^  ok' "$ON/paint.txt" || { cat "$ON/paint.txt"; exit 1; }

echo "== 5ו3. הורשה ופולימורפיזם: קופסאות זו בתוך זו, הפניה כחלון, מותר? / מה רץ?, בנאים, super, המרות, instanceof ותרשים המחלקות"
# [מחלקות ...] הצבעים לפי העץ; [קופסאות ...] = Poly.text: הקופסאות מבחוץ פנימה, ~ פעולה שנדרסת, ◀ רצה עכשיו, תגים שם:טיפוס (^ = מעל הכול),
# פסים מ-X (ההפניה), הכיתוב; [דריסה ...] רץ = מה שהחיפוש מצא, בפועל = המחלקה שהקוד שלה באמת רץ; [בדיקה ...] instanceof; [תרשים ...]
PO="$W/poly"
mkdir -p "$PO"
for p in pets zoo valid; do
    mkdir -p "$PO/$p" && cp objects/poly/$p/*.java "$PO/$p/"
    javac -g -encoding UTF-8 -nowarn -cp "$JAR" -d "$PO/$p" "$PO/$p"/*.java
done
(cd "$PO/pets" && timeout 120 java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Pets > out.txt 2>&1) || true
(cd "$PO/zoo" && timeout 120 java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Zoo > out.txt 2>&1) || true
(cd "$PO/valid" && timeout 120 java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Valid > out.txt 2>&1) || true
conds "$PO/pets/out.txt" \
    '[מחלקות: Pets Animal=#c0392b Dog<Animal=#7b3fb0 Cat<Animal=#0c8583 Person Collar]' \
    '[תרשים: Dog ▷ Animal; Cat ▷ Animal; Dog ◇owner Person; Cat ◆collar Collar;]' \
    'שורה 32: this: Animal{name=null, age=0}(Animal(…) getName() ~say())·לא-נבנתה > Dog{breed=null, owner=null}(Dog(…)◀ say() bark() fetch())·נבנית | תגים this:Dog | בבנייה: הבנאי Dog() ממלא את הקופסה של Dog — Animal עוד לא נבנתה]' \
    'שורה 33: this: Animal{name="Rexy", age=5}(Animal(…) getName() ~say()) > Dog{breed=null, owner=null}(Dog(…)◀ say() bark() fetch())·נבנית' \
    'שורה 7: d: Animal{name="Rexy", age=5}(Animal(…) getName() ~say()) > Dog{breed="Boxer", owner=→ Hila}(Dog(…) say() bark() fetch()) | תגים d:Dog]' \
    'שורה 7: a: Animal{name="Bob", age=3}(Animal(…) getName() say()) | תגים a:Animal]' \
    'שורה 8: d, pet: Animal{name="Rexy", age=5}(Animal(…) getName() ~say()) > Dog{breed="Boxer", owner=→ Hila}(Dog(…) say() bark() fetch()) | תגים pet:Animal d:Dog | פסים מ-Dog (pet) | העצם של d ושל pet הוא אותו עצם. Animal pet = d; לא יצר עצם חדש ולא שינה אותו.]' \
    'שורה 37: this: Animal{name="Rexy", age=5}(Animal(…) getName() ~say()) > Dog{breed="Boxer", owner=→ Hila}(Dog(…) say()◀ bark() fetch()) | תגים this:Dog]' \
    'שורה 37: pet.say() מותר=Animal(Animal) רץ=Dog בפועל=Dog | pet.say() | מותר? pet היא הפניה מסוג Animal, ול-Animal יש say() ✓ | מה רץ? מחפשים מהקופסה הפנימית החוצה. בקופסה הפנימית Dog יש say(), ולכן רצה Dog.say() |]' \
    'שורה 24: super.say() מותר=Animal(Animal) רץ=Animal בפועל=Animal super | super.say() | מה רץ? super.say() ממשיך לחפש מהקופסה שמחוץ ל-Dog. ב-Animal יש say(), ולכן רצה Animal.say() |]' \
    'שורה 8: pet : Animal → Dog]' 'שורה 37: this : Dog → Dog רצה Dog.say()]'
conds "$PO/zoo/out.txt" \
    '[מחלקות: Zoo Animal=#c0392b Mammal<Animal=#7b3fb0 Dog<Mammal=#0c8583 Boxer<Dog=#1f6fb5 Labrador<Dog=#1f8a4c Person]' \
    '[תרשים: Mammal ▷ Animal; Dog ▷ Mammal; Boxer ▷ Dog; Labrador ▷ Dog; Labrador ◇person Person;]' \
    'zoo : Animal[] [{Animal}animal, {Dog}Dasty, {Boxer}Rexy, {Labrador}Toto]' \
    'שורה 54: this: Animal{name=null, gender=null}(Animal(…) getName() getGender() ~say())·לא-נבנתה > Mammal{milk=0.0}(Mammal(…)◀ getMilk() ~say())·נבנית > Dog{bonesToEat=0}(Dog(…) say())·לא-נבנתה' \
    'שורה 76: zoo[i].say() מותר=Animal(Animal) רץ=Dog בפועל=Dog | zoo[i].say() | מותר? zoo[i] היא הפניה מסוג Animal, ול-Animal יש say() ✓ | מה רץ? מחפשים מהקופסה הפנימית החוצה. בקופסה הפנימית Dog יש say(), ולכן רצה Dog.say() |]' \
    'שורה 89: zoo[i].say() מותר=Animal(Animal) רץ=Boxer בפועל=Boxer' \
    'מה רץ? מחפשים מהקופסה הפנימית החוצה. בקופסה הפנימית Labrador אין say(); בקופסה Dog יש say(), ולכן רצה Dog.say() |]' \
    'תגים myAnimal:Animal mom:Mammal | פסים מ-Mammal (myAnimal) | העצם של mom ושל myAnimal הוא אותו עצם. Animal myAnimal = mom; לא יצר עצם חדש ולא שינה אותו.]' \
    'שורה 13: (Mammal) myAnimal → חוקית (Mammal)]' \
    'תגים myAnimal:Animal mom:Mammal m1:Mammal | בעצם יש חלק של Mammal — ההמרה חוקית. דרך m1 רואים את Mammal ואת מה שמסביב.]' \
    'zoo[i] instanceof Mammal → false (Animal)]' 'zoo[i] instanceof Mammal → true (Dog)]' 'zoo[i] instanceof Mammal → true (Boxer)]' 'zoo[i] instanceof Mammal → true (Labrador)]' \
    '[כרטיס cast a2 Boxer]' 'שגיאת ריצה: ההמרה לא חוקית — a2 מצביע על עצם מסוג Labrador. בעצם הזה אין חלק של Boxer.' \
    'num of Mammal is: 3'
conds "$PO/valid/out.txt" \
    'שורה 6: (Animal) obj → חוקית (Mammal)]' \
    'תגים obj:Object^ ann:Animal goofy:Mammal | פסים מ-Mammal (ann) | בעצם יש חלק של Animal — ההמרה חוקית. דרך ann רואים רק את החלק של Animal.]' \
    '[כרטיס cast obj Bird]' 'שגיאת ריצה: ההמרה לא חוקית — obj מצביע על עצם מסוג Mammal. בעצם הזה אין חלק של Bird.'
# תרשים המחלקות — רק המחלקות ש-main משתמש בהן (דיווח של משתמש: הופיעו מחלקות של תרגיל אחר מאותה תיקייה, BusRoute ו-Station):
#   (בתיקייה נפרדת, לא ב-objects/poly: כל מחלקה בקובץ משלה, כמו בפרויקט של התלמיד — בדיקת "קוד תקין" של המורה בודקת קובץ-קובץ)
#   mixed — Dog יורשת מ-Animal, ו-BusRoute ◇ Station בקבצים אחרים בתיקייה, בלי שימוש → רק "Dog ▷ Animal"
#   single — מערך של Object עם Person1 (כמו בצילום), ו-BusRoute / Station בתיקייה → אין תרשים (ל-Person1 אין הורשה / הכלה)
for p in mixed single; do
    mkdir -p "$PO/$p" && cp objects/diagram/$p/*.java "$PO/$p/"
    javac -g -encoding UTF-8 -nowarn -cp "$JAR" -d "$PO/$p" "$PO/$p"/*.java
done
(cd "$PO/mixed" && timeout 120 java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Mixed > out.txt 2>&1) || true
(cd "$PO/single" && timeout 120 java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Single > out.txt 2>&1) || true
grep -qxF '  [תרשים: Dog ▷ Animal;]' "$PO/mixed/out.txt" && ! grep -q '^  \[תרשים:.*\(BusRoute\|Station\)' "$PO/mixed/out.txt" \
    && ! grep -q '^  \[תרשים:' "$PO/single/out.txt" && grep -q 'naor 123' "$PO/single/out.txt" \
    && echo "  ok  תרשים המחלקות — רק מה ש-main משתמש בו: Dog ▷ Animal בלי BusRoute / Station; מערך של Person1 בלבד — בלי תרשים" \
    || { echo "  FAIL תרשים המחלקות: מחלקות שלא בשימוש"; grep '\[מחלקות\|\[תרשים:' "$PO/mixed/out.txt" "$PO/single/out.txt"; exit 1; }
# "מה רץ" לפי החיפוש = מה שבאמת רץ, בכל קריאה; בלי "להפוך" בכרטיס של המרה; ותוכנית בלי הורשה — בלי קופסאות (Pets.java של 5ו)
n=$(cat "$PO"/*/out.txt | grep -c '\[דריסה') && bad=$(cat "$PO"/*/out.txt | grep '\[דריסה' | sed -n 's/.* רץ=\([A-Za-z]*\) בפועל=\([A-Za-z]*\).*/\1 \2/p' | awk '$1 != $2' | wc -l) \
    && [ "$n" -ge 10 ] && [ "$bad" -eq 0 ] && ! grep -q 'להפוך' "$PO/zoo/out.txt" "$PO/valid/out.txt" && ! grep -q '\[קופסאות' "$O/out.txt" && ! grep -q '\[מחלקות' "$O/out.txt" \
    && ! grep -q 'פסים מ-[A-Za-z]* (this)' "$PO"/*/out.txt \
    && echo "  ok  $n קריאות: מה שהחלונית אומרת שרץ = מה שבאמת רץ; בלי \"להפוך\"; בלי הורשה — הכרטיס הרגיל; בלי פסים על this" \
    || { echo "  FAIL מה רץ / להפוך / קופסאות בלי הורשה ($n, $bad)"; grep '\[דריסה' "$PO"/*/out.txt | head; exit 1; }
# בתוך package (Eclipse / IntelliJ / VS Code — פרויקט עם חבילה): אותה תצוגה; רק הודעת השגיאה של Java עצמה כוללת את שם החבילה
for p in pets zoo valid; do
    f=$(ls objects/poly/$p/*.java) && b=$(basename "$f" .java) && mkdir -p "$PO/pk-$p/zz" && sed '1s/^/package zz; /' "$f" > "$PO/pk-$p/zz/$b.java"
    javac -g -encoding UTF-8 -nowarn -cp "$JAR" -d "$PO/pk-$p" "$PO/pk-$p/zz/$b.java"
    (cd "$PO/pk-$p" && timeout 120 java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine zz.$b > out.txt 2>&1) || true
    grep -v 'ClassCastException\|^\s*at ' "$PO/$p/out.txt" > "$PO/pk-$p/a.txt"; grep -v 'ClassCastException\|^\s*at ' "$PO/pk-$p/out.txt" > "$PO/pk-$p/b.txt"
    if cmp -s "$PO/pk-$p/a.txt" "$PO/pk-$p/b.txt" \
        && [ "$(grep -c '\[דריסה' "$PO/pk-$p/out.txt")" = "$(grep -c '\[דריסה' "$PO/$p/out.txt")" ]; then :; else
        echo "  FAIL הורשה בתוך package ($p): התצוגה שונה"; diff "$PO/$p/out.txt" "$PO/pk-$p/out.txt" | head; exit 1; fi
done
echo "  ok  הורשה בתוך package: אותה תצוגה כמו בלי package"
# מחלקה בכל קובץ (כמו פרויקט של תלמיד): אותן קריאות, ו-super.say() ב-Dog — "מחוץ ל-Dog" (קודם: מחלקה אחרת שיורשת מ-Animal — Cat)
mkdir -p "$PO/split" && python3 helpers/split-classes.py objects/poly/pets/Pets.java "$PO/split" && javac -g -encoding UTF-8 -nowarn -cp "$JAR" -d "$PO/split" "$PO/split"/*.java
(cd "$PO/split" && timeout 120 java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine Pets > out.txt 2>&1) || true
[ "$(ls "$PO/split"/*.java | wc -l)" -eq 6 ] && [ "$(grep -c '\[דריסה' "$PO/split/out.txt")" = "$(grep -c '\[דריסה' "$PO/pets/out.txt")" ] \
    && grep -q 'super.say() ממשיך לחפש מהקופסה שמחוץ ל-Dog' "$PO/split/out.txt" && ! grep -q 'שמחוץ ל-Cat' "$PO/split/out.txt" \
    && echo "  ok  הורשה, מחלקה בכל קובץ: אותן קריאות, super.say() — מחוץ ל-Dog" \
    || { echo "  FAIL הורשה, מחלקה בכל קובץ"; grep '\[דריסה' "$PO/split/out.txt" | head; exit 1; }
# הציור (בלי חלון): Dog בתוך Animal, צבע אחד למחלקה בקופסה / בתגית / בתא, פסים רק כשהטיפוסים שונים, תגיות קטנות בתאים, תרשים המחלקות
javac -encoding UTF-8 -cp "$JAR" -d "$PO" objects/PolyPaintCheck.java objects/GenericSigCheck.java
# הכותרת של מבנה ב-Java עם הפרמטרים (st : Stack<Animal>, כמו ב-C#): החתימה הגנרית של המשתנה → שם קצר
java -Dstdout.encoding=UTF-8 -cp "$PO:$JAR" unit4.collectionsLib.GenericSigCheck > "$PO/sig.txt" 2>&1 && grep -q MARK-END "$PO/sig.txt" \
    && echo "  ok  הטיפוס המוצהר עם הפרמטרים ב-Java: $(grep -c '^  ok' "$PO/sig.txt") חתימות" || { echo "  FAIL GenericSigCheck"; cat "$PO/sig.txt"; exit 1; }
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$PO:$JAR" unit4.collectionsLib.PolyPaintCheck "$PO/frames" > "$PO/paint.txt" 2>&1 \
    && grep -q MARK-END "$PO/paint.txt" && grep '^  ok' "$PO/paint.txt" || { cat "$PO/paint.txt"; exit 1; }

echo "== 5ז. סוגי רקורסיה: פשוטה, זנב (גם void), כפולה, הדדית, על עץ / על שרשרת — והקריאות של תנאי העצירה"
R="$W/reckinds"
mkdir -p "$R"
cp recursion/*.java "$R/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$R" "$R"/*.java
for spec in 'Fact:רקורסיה פשוטה | פעולות fact | עומק 4 | קריאות 4 | עצירה [#5→1]' \
    'SumTail:רקורסיית זנב | פעולות sum | עומק 5 | קריאות 5 | עצירה [#6→10]' \
    'PrintDown:רקורסיית זנב | פעולות down' \
    'Fib:רקורסיה כפולה | פעולות fib | עומק 4 | קריאות 9 | עצירה [#5→1, #6→0, #7→1, #9→1, #10→0]' \
    'EvenOdd:רקורסיה הדדית | פעולות isEven, isOdd | עומק 4' \
    'TreeCount:רקורסיה כפולה | פעולות count | עומק 3 | קריאות 7 | על עץ בינארי' \
    'ListLen:רקורסיה פשוטה | פעולות length | עומק 4 | קריאות 4 | על שרשרת חוליות'; do
    c=${spec%%:*}; want=${spec#*:}
    (cd "$R" && java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine $c > $c.txt 2>&1) || true
    grep -qF -- "[רקורסיה: $want" "$R/$c.txt" && echo "  ok  $c: $want" || { echo "  FAIL $c: $want"; grep 'רקורסיה:' "$R/$c.txt"; exit 1; }
done

echo "== 5ז1. \"הרקורסיה לא נעצרת\": תנאי עצירה שגוי (sum(n - 2) מדלג על 0) מזוהה כבר מהצעדים, לפני שהתוכנית מתרסקת; רקורסיה עמוקה שחוזרת — בלי אזהרה"
for c in BadBase DeepOk; do
    (cd "$R" && java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine $c > $c.txt 2>&1) || true
done
grep -qF -- 'פעולות sum | עומק ' "$R/BadBase.txt" && grep -qF -- 'עצירה [] | ⚠ אף קריאה לא חזרה — כנראה לא נעצרת (עומק' "$R/BadBase.txt" \
    && echo "  ok  BadBase: אף קריאה לא חזרה, ולכן אזהרה (ובלי \"תנאי עצירה\" על הקריאה שהתרסקה)" \
    || { echo "  FAIL BadBase: חסרה האזהרה"; grep 'רקורסיה:' "$R/BadBase.txt"; exit 1; }
grep -qF -- '[רקורסיה: רקורסיה פשוטה | פעולות sum | עומק 61 | קריאות 61 | עצירה [#62→0]]' "$R/DeepOk.txt" && ! grep -q '⚠' "$R/DeepOk.txt" \
    && echo "  ok  DeepOk: 61 קריאות מקוננות שחוזרות — בלי אזהרה" \
    || { echo "  FAIL DeepOk: אזהרה על רקורסיה עמוקה שחוזרת"; grep 'רקורסיה:' "$R/DeepOk.txt"; exit 1; }
! grep -q '⚠' "$R"/Fact.txt "$R"/Fib.txt "$R"/SumTail.txt "$R"/EvenOdd.txt "$R"/ListLen.txt "$R"/TreeCount.txt "$R"/PrintDown.txt \
    && echo "  ok  אף רקורסיה תקינה לא קיבלה אזהרה" || { echo "  FAIL אזהרה על רקורסיה תקינה"; grep -l '⚠' "$R"/*.txt; exit 1; }
javac -encoding UTF-8 -cp "$JAR" -d "$R" recursion/paint/RecursionWarnPaint.java
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$R:$JAR" unit4.collectionsLib.RecursionWarnPaint "$R/pics" > "$R/paint.txt" 2>&1 \
    && grep -q MARK-END "$R/paint.txt" && grep '^  ok' "$R/paint.txt" || { cat "$R/paint.txt"; exit 1; }
# ההזחה בכרטיסי הרקורסיה: מה שבתוך if / else / לולאה מוזח פנימה — לפי מבנה הקוד, לא לפי הרווחים
javac -encoding UTF-8 -cp "$JAR" -d "$R" recursion/ScopeCheck.java
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$R:$JAR" unit4.collectionsLib.ScopeCheck > "$R/scope.txt" 2>&1 \
    && grep -q MARK-END "$R/scope.txt" && grep '^  ok' "$R/scope.txt" || { cat "$R/scope.txt"; exit 1; }

echo "== 5ז1ב. כרטיסי הרקורסיה: מערך נכתב רק בשם שלו, הכרטיסים רחבים בדיוק כמו השורה הארוכה (בלי \"…\" ובלי מקום ריק), וגרירה של שפת כרטיס משנה את הגודל שלו"
# החלון האמיתי (TraceViewer על קובץ צעדים, xvfb) עם עכבר אמיתי (Robot). recarr.trace: Rec(int[] arr, int index) ב-C#, נכתב ביד בפורמט
# של קובץ הצעדים — כמו בדיווח של משתמש: המערך מילא את הכותרת ואת שורת המשתנים, ושורת ה-return נחתכה ב-"…"
if command -v xvfb-run >/dev/null 2>&1; then
    RC="$W/reccards"
    mkdir -p "$RC/cls"
    javac --release 8 -Xlint:-options -encoding UTF-8 -cp "$JAR" -d "$RC/cls" recursion/cards/RecCardsCheck.java
    for spec in 'array:recursion/cards/recarr.trace:' 'fact:dock/recursion.trace:fact'; do
        rn=${spec%%:*}; rest=${spec#*:}; rt=${rest%%:*}; ra=${rest#*:}
        rm -rf "$RC/home-$rn" && mkdir -p "$RC/home-$rn"
        xvfb-run -a -s "-screen 0 1600x1000x24" java -Duser.home="$RC/home-$rn" -Dstdout.encoding=UTF-8 -cp "$RC/cls:$JAR" unit4.collectionsLib.RecCardsCheck "$rt" "$RC/shots-$rn" $ra > "$RC/out-$rn.txt" 2>&1 \
            && grep -q MARK-END "$RC/out-$rn.txt" && grep '^  ok' "$RC/out-$rn.txt" || { cat "$RC/out-$rn.txt"; exit 1; }
    done
else
    echo "  (אין xvfb — בלי בדיקת הכרטיסים בחלון)"
fi

echo "== 5ז1ג. שגיאות: פס אדום \"התוכנית נעצרה בשגיאה בשורה N\" כבר בצעד הראשון, וחלון \"שגיאות בקוד\" כשהקוד לא מתקמפל (הסבר, שורה, מעבר לשורה, דיווח); אזהרה על if / for שנסגרים מיד ב-;"
# דיווח של מורה: "קשה להבין כשיש בעיה בקוד — צריך הכוונה מדויקת באיזו שורה". שני החלונות האמיתיים (xvfb), עם עכבר ומקלדת אמיתיים:
# crash.trace — p.GetValue() כש-p הוא null (C#, בתוך Sum); sample.errors / nomain.errors — הקובץ ש-dsviz-cs כותב לחלון (ErrorReport)
if command -v xvfb-run >/dev/null 2>&1; then
    EC="$W/errors"
    mkdir -p "$EC/cls"
    javac --release 8 -Xlint:-options -encoding UTF-8 -cp "$JAR" -d "$EC/cls" errors/ErrorsCheck.java
    err_run() {   # $1 = שם, ואחריו הארגומנטים
        en=$1; shift
        rm -rf "$EC/home-$en" && mkdir -p "$EC/home-$en"
        DSVIZ_REPORTS_OFF=1 xvfb-run -a -s "-screen 0 1500x1000x24" java -Duser.home="$EC/home-$en" -Dstdout.encoding=UTF-8 -Ddsviz.errorsJumpLog="$EC/jump-$en.log" \
            -Ddsviz.reports="$EC/reports-$en" -cp "$EC/cls:$JAR" unit4.collectionsLib.ErrorsCheck "$@" > "$EC/out-$en.txt" 2>&1 \
            && grep -q MARK-END "$EC/out-$en.txt" && grep '^  ok' "$EC/out-$en.txt" || { cat "$EC/out-$en.txt"; exit 1; }
    }
    err_run crash viewer errors/crash.trace - "$EC/shots"
    err_run fine viewer - dock/sample.trace "$EC/shots"
    # if / for / while שנסגרים מיד ב-";" (הקוד רץ, אבל התנאי / הלולאה ריקים): פס צהוב מההתחלה, והשורות מסומנות
    err_run empty empty errors/empty.trace "$EC/shots"
    rm -rf "$EC/reports-window"
    err_run window window errors/sample.errors - "$EC/shots" "$EC/jump-window.log" "$EC/reports-window"
    err_run nomain window - errors/nomain.errors "$EC/shots" "$EC/jump-nomain.log" "$EC/reports-nomain"
else
    echo "  (אין xvfb — בלי בדיקת חלונות השגיאה)"
fi

echo "== 5ז2. מעקב המשתנים לכל פעולה פעילה: הפעולה שרצה, ולכל פעולה שמחכה (גם ברקורסיה) — המשתנים שלה ברגע הזה"
# [מסגרות #צעד: הפנימית{משתנים} ← מי שקרא לה{...} ← ... ← main{...} | המשפט] — מה שהרשימה במעקב המשתנים מציגה לכל פעולה
FV="$W/framevars"
mkdir -p "$FV"
cp calls/Calls.java calls/Deep.java recursion/Fact.java "$FV/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$FV" "$FV"/*.java
for c in Calls Deep Fact; do
    (cd "$FV" && java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine $c > $c.txt 2>&1) || true
done
conds "$FV/Calls.txt" \
    '[מסגרות #9: sumEven{s=Stack [8,3], sum=0} ← main{s=Stack [8,3]}]' \
    '[מסגרות #17: rem{x=8, d=2} ← isEven{x=8} ← sumEven{s=Stack [3], sum=0, tmp=Stack [], v=8} ← main{s=Stack [3]}]' \
    '[מסגרות #18: rem{x=8, d=2} ← isEven{x=8} ← sumEven{s=Stack [3], sum=0, tmp=Stack [], v=8} ← main{s=Stack [3]} | rem() מחזירה 0 — חוזרים ל-isEven() בשורה 10]' \
    '[מסגרות #23: sumEven{s=Stack [3], sum=8, tmp=Stack [], v=8} ← main{s=Stack [3]}]' \
    '[מסגרות #77: report{title="max", value=9} ← maxOf{q=Queue [], m=9} ← main{s=Stack [8,3], total=8, q=Queue []}]' \
    '[סיום #86: main{s=Stack [8,3], total=8, q=Queue []}]'
conds "$FV/Fact.txt" \
    '[מסגרות #8: fact{n=1} ← fact{n=2} ← fact{n=3} ← fact{n=4} ← main{}]' \
    '[מסגרות #9: fact{n=1} ← fact{n=2} ← fact{n=3} ← fact{n=4} ← main{} | fact(n = 1) מחזירה 1 — חוזרים ל-fact(n = 2) בשורה 5]' \
    '[מסגרות #15: fact{n=4} ← main{} | fact(n = 4) מחזירה 24 — חוזרים ל-main() בשורה 9]'
# רקורסיה עמוקה (15 פעולות): 11 הפנימיות, "…" במקום האמצעיות, ו-main למטה עם המשתנים שלו
conds "$FV/Deep.txt" \
    '[מסגרות #27: sum{n=1} ← sum{n=2} ← sum{n=3} ← sum{n=4} ← sum{n=5} ← sum{n=6} ← sum{n=7} ← sum{n=8} ← sum{n=9} ← sum{n=10} ← sum{n=11} ← … ← main{start=13}]' \
    '[סיום #61: main{start=13, total=91}]'
! grep -q '^  \[מסגרות.*{?}' "$FV/Calls.txt" "$FV/Fact.txt" || { echo "  FAIL פעולה שמחכה בלי משתנים"; grep '{?}' "$FV"/*.txt | head; exit 1; }

echo "== 5ח. חץ \"חוזרים לראש הלולאה\" בקוד: for, while, do-while, מקוננות (החץ של החיצונית), for-each, continue — והציור עצמו"
LB="$W/loopback"
mkdir -p "$LB"
cp loops/LoopBack.java "$LB/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$LB" "$LB/LoopBack.java"
(cd "$LB" && java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine LoopBack > out.txt 2>&1) || true
conds "$LB/out.txt" \
    'שורה 10 for: מ-11, החץ מ-12 | for (int i = 0; i < n; i++)]' \
    'שורה 14 while: מ-16, החץ מ-17 | while (k > 0)]' \
    'שורה 20 do: מ-21, החץ מ-21 | do { ... } while (d > 0)]' \
    'שורה 23 for: מ-24, החץ מ-25 | for (int b = 0; b < 2; b++)]' \
    'שורה 22 for: מ-23, החץ מ-26 | for (int a = 0; a < 2; a++)]' \
    'שורה 28 foreach: מ-30, החץ מ-32 | for (int x : arr)]' \
    'שורה 33 for: מ-34, החץ מ-36 | for (int c = 0; c < 3; c++)]'
# בלי חץ: כניסה ראשונה ללולאה הפנימית, for בשורה אחת, ובתוך פעולת העזר; ובסך הכול 16 חזרות
! grep -q 'שורה 23 for: מ-22\|\[חזרה #[0-9]* שורה 37 \|\[חזרה #[0-9]* שורה 5 ' "$LB/out.txt" && [ "$(grep -c '^  \[חזרה #' "$LB/out.txt")" = 16 ] \
    && echo "  ok  בלי חץ כשלא חוזרים להתחלה (כניסה ללולאה, שורה אחת, פעולת עזר) — 16 חזרות" \
    || { echo "  FAIL חץ במקום שאין בו חזרה"; grep 'חזרה' "$LB/out.txt"; exit 1; }
javac -encoding UTF-8 -cp "$JAR" -d "$LB" loops/LoopArrowPaint.java
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$LB:$JAR" unit4.collectionsLib.LoopArrowPaint > "$LB/paint.txt" 2>&1 \
    && grep -q MARK-END "$LB/paint.txt" && grep '^  ok' "$LB/paint.txt" || { cat "$LB/paint.txt"; exit 1; }

echo "== 5ח1. \"הלולאה לא רצה אף לא פעם אחת\": while / for / for-each שהתנאי שלהם לא התקיים, לולאה פנימית בסיבוב אחד, פעולה שנקראת פעמיים — והציור (נורה צהובה מהבהבת)"
LS="$W/loopskip"
mkdir -p "$LS"
cp loops/LoopSkipSample.java "$LS/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$LS" "$LS/LoopSkipSample.java"
(cd "$LS" && java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine LoopSkipSample > out.txt 2>&1) || true
conds "$LS/out.txt" \
    'שורה 15 while | while (k > 5)]' \
    'שורה 19 for | for (int i = 0; i < n; i++)]' \
    'שורה 23 foreach | for (int x : empty)]' \
    'שורה 27 for | for (int b = 0; b < a; b++)]' \
    'שורה 6 for | for (int i = 0; i < n; i++)]'
# רק חמש לולאות שלא רצו: לא החיצונית (26), לא do-while (32), לא הלולאה שרצה (35), לא גוף באותה שורה (38), ולא count(2)
[ "$(grep -c '^  \[לולאה לא רצה' "$LS/out.txt")" = 5 ] && ! grep -q 'לולאה לא רצה #[0-9]* שורה \(26\|32\|35\|38\) ' "$LS/out.txt" \
    && echo "  ok  לולאה שרצה / do-while / גוף בשורה אחת / החיצונית — לא מסומנות (5 סימונים בלבד)" \
    || { echo "  FAIL סימון לולאה שלא רצה: מקומות שגויים"; grep 'לולאה לא רצה' "$LS/out.txt"; exit 1; }
javac -encoding UTF-8 -cp "$JAR" -d "$LS" loops/LoopSkipPaint.java
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$LS:$JAR" unit4.collectionsLib.LoopSkipPaint "$LS/pics" > "$LS/paint.txt" 2>&1 \
    && grep -q MARK-END "$LS/paint.txt" && grep '^  ok' "$LS/paint.txt" || { cat "$LS/paint.txt"; exit 1; }

echo "== 5ח2. הנפשה של הכנסה / הוצאה: push / pop, insert / remove בתור, חוליה שנכנסת לרשימה / יוצאת ממנה — כמה רגעים מכל הנפשה, בלי חלון"
# האיבר זז בכיוון הנכון מרגע לרגע, מה שהוצא נמחק, ובסוף — בדיוק הציור הרגיל (התמונות נשמרות ב-structanim/frames)
SA="$W/structanim"
mkdir -p "$SA"
javac -encoding UTF-8 -cp "$JAR" -d "$SA" anim/StructAnimPaint.java
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$SA:$JAR" unit4.collectionsLib.StructAnimPaint "$SA/frames" > "$SA/paint.txt" 2>&1 \
    && grep -q MARK-END "$SA/paint.txt" && grep '^  ok' "$SA/paint.txt" || { cat "$SA/paint.txt"; exit 1; }

echo "== 5ח3. סידור החלקים בחלון ההרצה: גרירת חלק מהכותרת אל צד של חלק אחר / החלפת מקומות, גרירת כל קו (יחסים, גודל קטן ביותר), שמירה לפעם הבאה, \"פריסה רגילה\""
# הלוגיקה של העץ (Dock) — בלי חלון; ואם יש xvfb: החלון האמיתי (TraceViewer על קובץ צעדים) עם גרירות עכבר אמיתיות (Robot) —
# פעם על sample.trace (כל התרחישים) ופעם על recursion.trace (כשבחלק "התצוגה הוויזואלית" מוצג מעקב הרקורסיה).
# ושוב ב-Java חדש יותר, אם יש (DSVIZ_JAVA_NEW=<java>, או ה-Java של ה-Eclipse של הבדיקות — Java 25): מ-Java 24 ‏JSplitPane מחליף
# צדדים בחלון מימין לשמאל, ובגלל זה אצל מי שמריץ ב-Java 25 החלון נפתח הפוך וקווי הגרירה לא זזו — אף שב-Java 21 הכול עבר.
DK="$W/dock"
mkdir -p "$DK/cls"
javac --release 8 -Xlint:-options -encoding UTF-8 -cp "$JAR" -d "$DK/cls" dock/DockCheck.java
dock_run() {   # $1 = java, $2 = שם ההרצה, $3 = קובץ הצעדים, ואחריו עוד ארגומנטים ל-DockCheck
    dj=$1; dn=$2; dt=$3; shift 3
    rm -rf "$DK/home-$dn" && mkdir -p "$DK/home-$dn"
    xvfb-run -a -s "-screen 0 1600x1000x24" "$dj" -Duser.home="$DK/home-$dn" -Dstdout.encoding=UTF-8 -cp "$DK/cls:$JAR" unit4.collectionsLib.DockCheck "$dt" "$DK/shots-$dn" "$@" > "$DK/out-$dn.txt" 2>&1 \
        && grep -q MARK-END "$DK/out-$dn.txt" && echo "  ok  $dn: $(grep -c '^  ok' "$DK/out-$dn.txt") בדיקות$(grep -m1 '(Java ' "$DK/out-$dn.txt") — לוגיקה + גרירות אמיתיות בחלון; צילומים: $DK/shots-$dn" || { cat "$DK/out-$dn.txt"; exit 1; }
}
if command -v xvfb-run >/dev/null 2>&1; then
    dock_run java window dock/sample.trace
    dock_run java recursion dock/recursion.trace recursion
    NEWJ="${DSVIZ_JAVA_NEW:-$(ls ../../build/eclipse-it/eclipse/plugins/org.eclipse.justj.openjdk.hotspot.jre.full.*/jre/bin/java 2>/dev/null | head -1)}"
    if [ -n "$NEWJ" ] && [ -x "$NEWJ" ]; then
        dock_run "$NEWJ" window-newer-java dock/sample.trace
        dock_run "$NEWJ" recursion-newer-java dock/recursion.trace recursion
    else
        echo "  (אין Java חדש יותר לבדוק בו את החלון — DSVIZ_JAVA_NEW=<java>, או ה-Eclipse של הבדיקות ב-build/eclipse-it)"
    fi
else
    mkdir -p "$DK/home"
    java -Djava.awt.headless=true -Duser.home="$DK/home" -Dstdout.encoding=UTF-8 -cp "$DK/cls:$JAR" unit4.collectionsLib.DockCheck > "$DK/out.txt" 2>&1 \
        && grep -q MARK-END "$DK/out.txt" && echo "  ok  $(grep -c '^  ok' "$DK/out.txt") בדיקות לוגיקה (אין xvfb — בלי החלון)" || { cat "$DK/out.txt"; exit 1; }
fi

echo "== 5ח5. סרטון של ההרצה (כפתור \"סרטון\"): קובץ SVG שמתנגן בדפדפן — הקוד והתצוגה זה לצד זה, \"שורה שורה\" / \"לדלג על פונקציות\", Java ו-C#"
# החלון האמיתי (xvfb) מכין את הסרטון בעצמו כשהתוכנית מסתיימת (-Ddsviz.videoOut — כמו לחיצה על "שמירה" בחלון), ואז Chromium אמיתי
# פותח את הקובץ: בכל רגע מוצג בדיוק הפריים של הזמן הזה, הוא מתנגן לבד, והכפתורים והמקשים (הבא / הקודם / עצירה, Home / End) עובדים
if command -v xvfb-run >/dev/null 2>&1; then
    mkdir -p "$W/video/home"
    V="$(cd "$W/video" && pwd)"   # נתיב מלא: ההרצה עצמה היא מתוך התיקייה הזאת
    cp calls/Calls.java "$V/"
    javac -g -encoding UTF-8 -cp "$JAR" -d "$V" "$V/Calls.java"
    video_run() {   # $1 = שם, ואחריו הפקודה (בלי java)
        vn=$1; shift
        (cd "$V" && timeout 300 xvfb-run -a -s "-screen 0 1500x900x24" java -Duser.home="$V/home" -Dstdout.encoding=UTF-8 -Ddsviz.videoOut="$V/$vn.svg" "$@" > "$V/$vn.log" 2>&1) \
            && grep -q VIDEO-SAVED "$V/$vn.log" && [ -s "$V/$vn.svg" ] || { cat "$V/$vn.log"; echo "הסרטון $vn לא נשמר"; exit 1; }
        node video/video-check.js "$V/$vn.svg" "$vn" "$V/$vn.png" > "$V/$vn-check.txt" 2>&1 && grep -q MARK-END "$V/$vn-check.txt" \
            && echo "  ok  $vn: $(grep -c '^  ok' "$V/$vn-check.txt") בדיקות בדפדפן, $(sed -n 's/^FRAMES=//p' "$V/$vn-check.txt") צעדים, $(($(wc -c < "$V/$vn.svg") / 1024)) KB" \
            || { cat "$V/$vn-check.txt"; exit 1; }
    }
    video_run cs -cp "$JAR" unit4.collectionsLib.TraceViewer "$(pwd)/dock/sample.trace"
    video_run java-lines -cp ".:$JAR" unit4.collectionsLib.LineByLine Calls
    video_run java-skip -Ddsviz.videoSkip=true -cp ".:$JAR" unit4.collectionsLib.LineByLine Calls
    nl=$(sed -n 's/^FRAMES=//p' "$V/java-lines-check.txt"); ns=$(sed -n 's/^FRAMES=//p' "$V/java-skip-check.txt")
    [ -n "$nl" ] && [ -n "$ns" ] && [ "$ns" -ge 5 ] && [ "$ns" -lt "$nl" ] && echo "  ok  \"לדלג על פונקציות\": $ns צעדים (רק main) — פחות מ-\"שורה שורה\" ($nl)" || { echo "  FAIL מספר הצעדים: שורה שורה=$nl, לדלג=$ns"; exit 1; }
else
    echo "  (אין xvfb — בלי בדיקת הסרטון)"
fi

echo "== 5ט. קלט מהמקלדת (Scanner / BufferedReader / System.in.read): השורה שמחכה, מה שהוקלד כצעד INPUT, והפלט"
# בלי חלון: dsviz.input "מקליד" את השורות כשהתוכנית מחכה (מקובץ UTF-8 — עברית בלי תלות בקידוד של שורת הפקודה)
I="$W/input"
mkdir -p "$I"
cp input/*.java "$I/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$I" "$I"/*.java
printf '3\n4 5\n6\nדני כהן\n' > "$I/scan.in"
printf 'y\nתל אביב\n' > "$I/read.in"
printf 'abc\n' > "$I/bad.in"
printf '1 2\n3\n' > "$I/sum.in"
for run in ScanInput:scan ReadInput:read ScanInput:bad SumUntil:sum; do
    (cd "$I" && timeout 120 java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -Ddsviz.input=@${run#*:}.in -cp ".:$JAR" \
        unit4.collectionsLib.LineByLine ${run%%:*} < /dev/null 2>&1 | sed 's/\xE2\x80\x8E//g' > ${run#*:}.out) || true
done
conds "$I/scan.out" \
    '⌨ מחכה לקלט מהמקלדת — שורה 10:  in.nextInt()' '(ScanInput.java:10)  קלט מהמקלדת: 3' \
    '⌨ מחכה לקלט מהמקלדת — שורה 14:  in.nextInt()' '(ScanInput.java:14)  קלט מהמקלדת: 4 5' '(ScanInput.java:14)  s.push(5)' \
    '(ScanInput.java:14)  קלט מהמקלדת: 6' '⌨ מחכה לקלט מהמקלדת — שורה 18:  in.nextLine()' '(ScanInput.java:18)  קלט מהמקלדת: דני כהן' \
    'name="דני כהן"' 'שלום דני כהן, הסכום: 15'
[ "$(grep -c 'קלט מהמקלדת: ' "$I/scan.out")" = 4 ] && echo "  ok  4 צעדי קלט (\"4 5\" לשתי קריאות בשורה אחת — צעד אחד)" \
    || { echo "  FAIL מספר צעדי הקלט"; grep 'קלט מהמקלדת' "$I/scan.out"; exit 1; }
grep -A1 'מחכה לקלט מהמקלדת — שורה 18' "$I/scan.out" | grep -qx 'דני כהן' && echo "  ok  מה שהוקלד מודפס גם לקונסול" \
    || { echo "  FAIL ההקלדה לא הודפסה לקונסול"; exit 1; }
conds "$I/read.out" '⌨ מחכה לקלט מהמקלדת — שורה 9:  System.in.read()' '⌨ מחכה לקלט מהמקלדת — שורה 14:  br.readLine()' \
    '(ReadInput.java:14)  קלט מהמקלדת: תל אביב' 'קיבלתי y ו-תל אביב (7 תווים)'
conds "$I/bad.out" '(ScanInput.java:10)  קלט מהמקלדת: abc' 'שגיאה: InputMismatchException'
# while (in.hasNextInt()) עד שהקלט נגמר — צעד אחד "סוף הקלט" (בחלון: אחרי "סיום הקלט")
conds "$I/sum.out" '⌨ מחכה לקלט מהמקלדת — שורה 8:  in.hasNextInt()' '(SumUntil.java:8)  קלט מהמקלדת: 1 2' \
    '(SumUntil.java:8)  סוף הקלט — אין עוד מה לקרוא' 'סכום: 6'
# בלי חלון ובלי dsviz.input — כמו קודם: System.in הרגיל. קלט מצינור עובד (בלי צעדי קלט), ובסוף הקלט — NoSuchElementException
(cd "$I" && printf '2\n7 8\nרון\n' | timeout 120 java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" \
    unit4.collectionsLib.LineByLine ScanInput > piped.out 2>&1) || true
grep -q 'שלום רון, הסכום: 15' "$I/piped.out" && ! grep -q 'קלט מהמקלדת\|מחכה לקלט' "$I/piped.out" \
    && echo "  ok  בלי חלון: קלט מצינור כמו קודם" || { echo "  FAIL קלט מצינור בלי חלון"; tail -5 "$I/piped.out"; exit 1; }
(cd "$I" && timeout 120 java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" \
    unit4.collectionsLib.LineByLine ScanInput < /dev/null > eof.out 2>&1) || true
grep -q 'שגיאה: NoSuchElementException' "$I/eof.out" && ! grep -q 'קלט מהמקלדת\|מחכה לקלט' "$I/eof.out" \
    && echo "  ok  בלי חלון ובלי קלט: NoSuchElementException כמו קודם" || { echo "  FAIL בלי קלט"; tail -5 "$I/eof.out"; exit 1; }

# החלון האמיתי (xvfb): כשהתוכנית מחכה לקלט לא קופצים לשם — ממשיכים שורה אחר שורה, והפס עם שדה ההקלדה מופיע בשורה שמחכה
# (דיווח של מורה, 12/2026: אחרי קלט בלולאה לא רואים את השורות 18-20, רק את המצב שלפני הקלט הבא); ההפעלה האוטומטית ממשיכה
# אחרי הקלדה; וההנפשה "6-7" כשמוקלד 67 — פעם אחת בהרצה. הבודק רץ כ-javaagent בתהליך של התוכנית (input/robot/StepRobot.java)
if command -v xvfb-run >/dev/null 2>&1; then
    mkdir -p "$I/robot"
    javac -encoding UTF-8 -d "$I/robot" input/robot/StepRobot.java
    printf 'Premain-Class: StepRobot\n' > "$I/robot/m.txt"
    (cd "$I/robot" && jar cfm ../step-robot.jar m.txt StepRobot*.class)
    rm -rf "$I/home" && mkdir -p "$I/home"
    (cd "$I" && JAVA_TOOL_OPTIONS="-javaagent:$PWD/step-robot.jar" STEP_ROBOT_OUT="$PWD/shots" timeout 240 xvfb-run -a -s "-screen 0 1400x820x24" \
        java -Duser.home="$PWD/home" -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine ListInput < /dev/null > steps.out 2>&1) || true
    grep -q MARK-END "$I/steps.out" && ! grep -q '^  FAIL' "$I/steps.out" && grep '^  ok' "$I/steps.out" || { cat "$I/steps.out"; exit 1; }
else
    echo "  (אין xvfb — בלי בדיקת הקלט בחלון)"
fi

echo "== 5י. לולאה שלא נגמרת: התוכנית נעצרת, והכרטיס אומר מה קרה, למה (איזה משתנה לא מתקדם) ומה עושים — ולולאות תקינות וארוכות לא נעצרות"
LP="$W/loopguard"
mkdir -p "$LP/loops"
cp problems/loops/*.java "$LP/loops/"   # הכרטיס נבנה מהקוד — הקבצים ליד המחלקות
javac -g -encoding UTF-8 -cp "$JAR" -d "$LP" "$LP"/loops/*.java
# שלוש במקביל בכל פעם (כל אחת היא שני תהליכי Java עם debugger — יותר מזה במחשב עם מעט ליבות והזיהוי, שתלוי גם בזמן,
# לא מספיק לפני ה-timeout); בלי ‪...‬ שעוטפים קוד בתוך עברית — כדי לחפש טקסט פשוט
n=0
for c in CounterStuck WrongWay NodeStuck StackStuck SameState Semicolon EmptyTrue FineLoops LongSum; do
    (cd "$LP" && timeout 150 java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine loops.$c 2>&1 \
        | sed 's/\xE2\x80[\xAA\xAC\x8E\x8F]//g' > $c.txt) &
    n=$((n + 1)); [ $((n % 3)) = 0 ] && wait
done
wait
stuck() {   # stuck <class> <השורות שחייבות להופיע...> — וצעד העצירה הוא האחרון (בלי "התוכנית הסתיימה")
    c=$1; shift
    conds "$LP/$c.txt" "$@"
    grep '^  #' "$LP/$c.txt" | tail -1 | grep -q 'הלולאה לא נגמרת — התוכנית נעצרה' && ! grep -q 'התוכנית הסתיימה' "$LP/$c.txt" \
        && echo "  ok  $c: נעצרה, וצעד העצירה הוא האחרון" || { echo "  FAIL $c: לא נעצרה בלולאה"; tail -5 "$LP/$c.txt"; exit 1; }
}
stuck CounterStuck '[כרטיס loop x x > 0]' '[לולאה x שורה 7 הלולאה בשורה 7 לא נגמרת' 'x נשאר 5 בכל הסיבובים — אף פקודה בלולאה לא משנה אותו' \
    'בסוף כל סיבוב מקטינים את x — כך הוא יתקרב ל-0 והלולאה תיגמר:  x--;'
stuck WrongWay '[כרטיס loop i i < 10]' 'i רק הולך וקטן (0, -1, -2, …' 'בחלק השלישי של ה-for כתוב i-- — הוא מקטין את i. צריך i++.'
stuck NodeStuck '[כרטיס loop p p != null]' 'p לא מתקדם — הוא מצביע כל הזמן על החוליה עם הערך 3' 'מתקדמים לחוליה הבאה:  p = p.getNext();'
stuck StackStuck '[כרטיס loop s !s.isEmpty()]' 'לא מוציאים מ-s — יש בה כל הזמן 3 איברים' 's.top() רק מציץ בראש המחסנית בלי להוציא — מוציאים באמת:  s.pop()'
stuck SameState '[כרטיס loop n n >= 1]' 'אותו מצב חוזר שוב ושוב: בכל סיבוב n = 3' 'n--;'
stuck Semicolon '[כרטיס loop n n > 0]' 'יש ; מיד אחרי while (n > 0): זה הגוף של הלולאה — פקודה ריקה, והבלוק { ... } שאחריו בכלל לא שייך ללולאה' \
    'מוחקים את ה-; שבסוף שורה 7 — ואז הבלוק שאחריו יהיה הגוף של הלולאה.'
# while (true); בשורה אחת: אין צעדים חדשים בכלל — מזהים לפי דגימות של התוכנית
stuck EmptyTrue '[כרטיס loop true]' 'התנאי true תמיד מתקיים, ואין בתוך הלולאה break שיוציא ממנה' 'if (...) break;'
# לולאות תקינות: while (true) עם break, מאפיין שמשתנה בפעולה, משתנה שמשתנה רק לפעמים, מקוננות, רשימה — ולולאה ארוכה (אחרי שהתיעוד נעצר)
for c in FineLoops:'100 50 150 64 6' LongSum:'סכום: 2001000'; do
    f=${c%%:*}; want=${c#*:}
    grep -qF "$want" "$LP/$f.txt" && grep -q 'התוכנית הסתיימה' "$LP/$f.txt" && ! grep -q 'כרטיס loop\|הלולאה לא נגמרת' "$LP/$f.txt" \
        && echo "  ok  $f: רצה עד הסוף ולא נעצרה" || { echo "  FAIL $f נעצרה בלי סיבה"; grep 'כרטיס\|לולאה' "$LP/$f.txt" | tail -3; tail -3 "$LP/$f.txt"; exit 1; }
done

echo "== 5ב. כרטיסי אובייקטים: תוכן המחלקה בתוך כל מבנה, וגישה למאפיין (getName / setGrade / drive)"
mkdir -p "$W/obj"
javac -encoding UTF-8 -cp "$JAR" -d "$W/obj" objcards/ObjCheck.java
java -Djava.awt.headless=true -Ddsviz.visual=true -Dfile.encoding=UTF-8 -Dstdout.encoding=UTF-8 -cp "$W/obj:$JAR" unit4.collectionsLib.ObjCheck > "$W/obj/out.txt" 2>&1 \
    && grep -E '^  (ok|FAIL)' "$W/obj/out.txt" || { grep -E '^  (ok|FAIL)' "$W/obj/out.txt"; exit 1; }
javac -g -encoding UTF-8 -cp "$JAR" -d "$W/obj" objcards/ObjMatrix.java
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$W/obj:$JAR" unit4.collectionsLib.LineByLine ObjMatrix > "$W/obj/matrix.txt" 2>&1
grep -q 'getAverage()  →  84.0' "$W/obj/matrix.txt" && grep -q 'setGrade(0, 100)' "$W/obj/matrix.txt" && grep -q 'Student מאיה פרץ (95)' "$W/obj/matrix.txt" \
    && echo "  ok  מטריצה של Student (שורה-שורה): נרשמת, והגישות מתועדות" || { echo "  FAIL מטריצה של Student"; cat "$W/obj/matrix.txt"; exit 1; }
javac -g -encoding UTF-8 -nowarn -cp "$JAR" -d "$W/obj" objcards/NestMix.java 2>&1 | grep -v "^Note" || true
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$W/obj:$JAR" unit4.collectionsLib.LineByLine NestMix > "$W/obj/nest.txt" 2>&1
grep -q 'arr=\[\[4\], \[9,8\], \[\]\]' "$W/obj/nest.txt" && grep -q 'deep=Stack \[\[\[9,8\]\]\]' "$W/obj/nest.txt" && grep -q 'qn=Queue \[1 -> 2 -> 3 -> null,7 -> null\]' "$W/obj/nest.txt" \
    && echo "  ok  מבנים בתוך מבנים (מערך של מחסניות, מחסנית של מחסניות של מחסניות, תור של רשימות, עץ של מחסניות): נרשמים" \
    || { echo "  FAIL מבנים בתוך מבנים"; cat "$W/obj/nest.txt"; exit 1; }
mkdir -p "$W/ne"
javac -encoding UTF-8 -cp "$JAR" -d "$W/ne" ../../src/examples/NestedExamples.java
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$W/ne:$JAR" examples.NestedExamples > "$W/ne/out.txt" 2>&1
grep -q 'סכום: 25' "$W/ne/out.txt" && grep -q 'כמה מספרים בתורים: 3' "$W/ne/out.txt" && grep -q 'אחרי שיטוח' "$W/ne/out.txt" \
    && echo "  ok  דוגמאות מבנה בתוך מבנה (NestedExamples): רצות ומחשבות נכון" || { echo "  FAIL NestedExamples"; cat "$W/ne/out.txt"; exit 1; }

echo "== 9. שליחת תרגיל: השרת (Worker), הכנת הקבצים, ובניית המעטפת מהתשובה — מתקמפלת ורצה"
(cd ../../worker && last 1 node test/worker-test.mjs)
mkdir -p "$W/ai/cls" "$W/ai/src" "$W/ai/bin"
javac -encoding UTF-8 -sourcepath ../../eclipse-plugin/src:../../access/src -d "$W/ai/cls" ../../access/src/il/lamerhav/dsviz/Json.java ../../eclipse-plugin/src/il/lamerhav/dsviz/AiScaffold.java \
    ../../eclipse-plugin/src/il/lamerhav/dsviz/ExerciseFiles.java ../../eclipse-plugin/src/il/lamerhav/dsviz/WorkerClient.java AiScaffoldTest.java ExerciseFilesTest.java
java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$W/ai/cls" il.lamerhav.dsviz.ExerciseFilesTest ai/files
java -Dstdout.encoding=UTF-8 -cp "$W/ai/cls" il.lamerhav.dsviz.AiScaffoldTest ai "$W/ai/src"
javac -encoding UTF-8 -cp "$JAR" -d "$W/ai/bin" $(find "$W/ai/src" -name '*.java')
for m in $(cat "$W/ai/src/mains.txt"); do
    java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$W/ai/bin:$JAR" "$m" > "$W/ai/run.txt" 2>&1 || { echo "  FAIL $m"; cat "$W/ai/run.txt"; exit 1; }
    grep -q 'סעיף' "$W/ai/run.txt" || { echo "  FAIL $m (אין פלט של סעיפים)"; cat "$W/ai/run.txt"; exit 1; }
done
echo "  ok  כל המעטפות מתקמפלות ורצות (main קורא לכל הסעיפים)"
# "הצעה לפתרון": ההצעות מתאימות לכותרת, לא נכנסות לקוד של התלמיד, ובאמת נותנות את הפלט הצפוי;
# פעם עם javac ופעם עם ecj (הקומפיילר של Eclipse — מה שרץ בתוך Eclipse)
mkdir -p "$W/sol/cls"
javac -encoding UTF-8 -d "$W/sol/cls" ../../access/src/il/lamerhav/dsviz/Json.java ../../eclipse-plugin/src/il/lamerhav/dsviz/AiScaffold.java \
    ../../eclipse-plugin/src/il/lamerhav/dsviz/SolutionCheck.java ../../eclipse-plugin/src/il/lamerhav/dsviz/SolutionStore.java SolutionCheckTest.java
for cp in "$W/sol/cls" "$W/sol/cls:../../build/eclipse-deps/ecj.jar"; do
    rm -rf "$W/sol/work" && mkdir -p "$W/sol/work"
    java -Djava.awt.headless=true -Dstdout.encoding=UTF-8 -cp "$cp" il.lamerhav.dsviz.SolutionCheckTest ai "$JAR" "$W/sol/work" > "$W/sol/out.txt" 2>&1 \
        || { echo "  FAIL הצעה לפתרון ($cp)"; cat "$W/sol/out.txt"; exit 1; }
done
sed 's/^/  /' "$W/sol/out.txt"

echo "== 9א. האתר בונה את הקוד כמו Eclipse: site/assets/scaffold.js מול AiScaffold.java — אותם קבצים בדיוק"
node scaffold-parity.js "$W/parity" > "$W/parity.txt" 2>&1 && echo "  ok  $(grep -c '^ *ok' "$W/parity.txt") השוואות זהות" || { cat "$W/parity.txt"; exit 1; }
echo "== 9ב. האתר: שאלת בגרות לקוד (בדפדפן, מול קוד השרת) ומונה ההורדות"
node site-bagrut-test.js "$W" > "$W/site.txt" 2>&1 && grep -E '^  (ok|FAIL)|עברו' "$W/site.txt" || { cat "$W/site.txt"; exit 1; }
echo "== 9ג. האתר: כל העמודים — קישורים, alt / meta / og, בלי גלילה הצידה (1366 ו-390), בלי שגיאות, כפתור ההורדה לפי מערכת ההפעלה, ספירה ותרומה"
node site-check.js "$W/site-check" > "$W/site-check.txt" 2>&1 && grep -E '^  (ok|FAIL)|עברו|מדלגים' "$W/site-check.txt" || { cat "$W/site-check.txt"; exit 1; }
echo "== 9ד. ההתקנות: VS Code Insiders / VSCodium / Cursor ב-Mac (אפליקציות מדומות) וב-Windows, ו-setup.nsi מתקמפל (makensis)"
bash installer-test.sh "$W" || exit 1

echo "== 10. המורה בעברית (Eclipse): תרגום כל הודעות הקומפיילר, מיקום מדויק של הבעיה, ואזהרות על טעויות נפוצות"
DEPS="$(cd ../../build/eclipse-deps && pwd)"
mkdir -p "$W/mentor/cls"
javac -encoding UTF-8 -nowarn -cp "$(ls "$DEPS"/*.jar | tr '\n' ':')" -d "$W/mentor/cls" ../../eclipse-plugin/src/il/lamerhav/dsviz/Mentor.java \
    ../../eclipse-plugin/src/il/lamerhav/dsviz/MentorRules.java ../../eclipse-plugin/src/il/lamerhav/dsviz/MentorSource.java \
    ../../eclipse-plugin/src/il/lamerhav/dsviz/HebrewErrors.java ../../access/src/il/lamerhav/dsviz/RtlText.java RtlTextTest.java MentorTest.java
cp ../../eclipse-plugin/src/il/lamerhav/dsviz/problems_he.properties "$W/mentor/cls/il/lamerhav/dsviz/"
(cd "$W/mentor" && jar xf "$DEPS/ecj.jar" org/eclipse/jdt/internal/compiler/problem/messages.properties)
java -Dstdout.encoding=UTF-8 -Dclean=../../src/examples:../../src/Main.java -Dmessages="$W/mentor/org/eclipse/jdt/internal/compiler/problem/messages.properties" \
    -cp "$W/mentor/cls:$(ls "$DEPS"/*.jar | tr '\n' ':')" il.lamerhav.dsviz.MentorTest "$JAR" mentor-cases.txt
# הורשה ופולימורפיזם: הסברים לשגיאות (pet.bark() כשהפעולה רק ב-Dog, המרות, super, פעולה מופשטת, דריסה) ואזהרות (toString בכתיב שגוי,
# תכונה שחוזרת במחלקה היורשת, המרה בלולאה בלי instanceof, instanceof בסדר הפוך, דריסה שקוראת לעצמה) — ובלי אזהרות שווא על הדוגמאות של הורשה
java -Dstdout.encoding=UTF-8 -Dclean=objects/poly:classgen-poly \
    -cp "$W/mentor/cls:$(ls "$DEPS"/*.jar | tr '\n' ':')" il.lamerhav.dsviz.MentorTest "$JAR" mentor/poly-cases.txt
echo "== 10א. חלון \"הסברים בעברית\": עברית עם קוד מוצגת נכון מימין לשמאל (s.pop() בסוף משפט, arr[i], Stack<Integer>, !=, מספרים, רשימות)"
java -Dstdout.encoding=UTF-8 -cp "$W/mentor/cls" il.lamerhav.dsviz.RtlTextTest
echo "== 10ב. Eclipse: כל חלונות ההודעה דרך Say (מימין לשמאל, במראה החדש) — בלי MessageDialog / ErrorDialog / MessageBox / חלונות בחירה של JFace ישירות"
BAD=$(grep -rnE "MessageDialog|ErrorDialog|MessageBox|ElementListSelectionDialog|ListSelectionDialog|ProgressMonitorDialog|InputDialog" ../../eclipse-plugin/src --include='*.java' | grep -v "/Say.java:" || true)
if [ -z "$BAD" ]; then echo "  ok  אין חלון הודעה ישיר (רק Say)"; else echo "  FAIL חלון הודעה ישיר — צריך Say:"; echo "$BAD"; exit 1; fi

echo "== 5ח. רשימה מקושרת: לכל מצביע חץ וצבע משלו (כמה מצביעים לאותה חוליה), וחיבור חוליה חדשה לרשימה קיימת (באמצע/בסוף) — בלי שכפול ובלי 'אבדה' שגויה"
LN="$W/lists"
mkdir -p "$LN"
cp lists/LinkNew.java "$LN/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$LN" "$LN/LinkNew.java"
(cd "$LN" && java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine LinkNew > out.txt 2>&1) || true
conds "$LN/out.txt" \
    '[שרשרת #7: n: 5(n)→null]' '[שרשרת #7: רשימה: 3(list)→7→1→null]' \
    '[שרשרת #8: n: 5(n)→3(list)→7→1→null]' \
    '[שרשרת #10: n: 5(list,n)→3→7→1→null]' '[שרשרת #11: n: 5(list,n,p)→3→7→1→null]' \
    '[שרשרת #28: n: 5(list,n)→3→7→1(p)→9(t)→null]' \
    'ענף 4(q)↗7' \
    '[שרשרת #37: n: 5(list,n)→3(p)→4(q)→7→1→9(t)→null]'
! grep -q 'אבד' "$LN/out.txt" && echo "  ok  אין אזהרת 'אבדה' שגויה (אין חוליה בלי מצביע) בכל הצעדים" \
    || { echo "  FAIL חוליה סומנה כאבודה בלי סיבה"; grep 'אבד' "$LN/out.txt"; exit 1; }

echo "== 5ח4. רשימה מקושרת שהתלמיד כתב בעצמו (class MyNode { int val; MyNode next; }): כל השרשרת מצוירת, ולא רק החוליה שמשתנה מצביע עליה"
cp lists/OwnNode.java "$LN/"
javac -g -encoding UTF-8 -cp "$JAR" -d "$LN" "$LN/OwnNode.java"
(cd "$LN" && java -Djava.awt.headless=true -Ddsviz.conditions=true -Dstdout.encoding=UTF-8 -cp ".:$JAR" unit4.collectionsLib.LineByLine OwnNode > own.txt 2>&1) || true
conds "$LN/own.txt" \
    '[שרשרת #46: lst: 1(lst)→2→3(p)→4→null]' '[שרשרת #46: q: Dana(q)→Avi→null]' '[שרשרת #46: ml.head: 7(ml.head)→8→null]' \
    '[שרשרת #41: רשימה: 1→2→3→4→null]' '[טבלה #48 שורה 20: d: DNode(d)'
! grep -q '\[טבלה .*: lst: MyNode' "$LN/own.txt" && echo "  ok  החוליות לא מצוירות גם ככרטיסים נפרדים (רק prev+next — DNode — נשאר כרטיס)" \
    || { echo "  FAIL חוליה של התלמיד צוירה גם ככרטיס"; exit 1; }

echo "== IntelliJ IDEA: ההתקנה האוטומטית מוצאת כל IntelliJ (2024.2+), מדלגת על ישנים, ומסירה (בלי רשת; הבדיקות בתוך IntelliJ — intellij-it.sh)"
IJZIP=$(ls ../../release/dsviz-intellij-*.zip ../../intellij-plugin/build/distributions/dsviz-intellij-*.zip 2>/dev/null | head -1)
if [ -n "$IJZIP" ]; then bash ./intellij-installer-test.sh "$IJZIP"; else echo "  (התוסף ל-IntelliJ לא נבנה — tools/build-all.sh עם Gradle; דילוג)"; fi

echo "== C# (Visual Studio / VS Code / Rider)"
sh ./cs-tests.sh
