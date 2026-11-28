#!/bin/sh
# DSViz-Setup.exe מקוד ההתקנה שבענף (installer/setup.nsi וכל הסקריפטים שלו) ומהתוכן של ההתקנה שבענף (release/DSViz-Setup.exe):
# פורסים את ההתקנה הקיימת (7z), מסדרים את התוכן שלה כמו התיקייה build/ ש-tools/build-all.sh בונה, ומריצים makensis על setup.nsi
# שבקוד. כך שינוי בהתקנה (setup.nsi, update.ps1, bank-install.ps1, install-vsix.ps1 ...) נבדק על Windows אמיתי לפני הבנייה המלאה —
# בלי tools/build-all.sh, בלי לגעת ב-release/ ובלי לשנות את מה שמתפרסם. הספרייה, התוספים, Java, dsviz-cs — כמו בהתקנה שבענף.
#   rebuild-setup.sh <תיקיית פלט> [BUILDNO]
# פלט: <תיקייה>/DSViz-Setup.exe, <תיקייה>/build.txt (מספר הבנייה), <תיקייה>/version.txt. BUILDNO — ברירת מחדל: עכשיו (UTC), כמו build-all.sh
# דרישות: 7z (p7zip-full / 7zip) ו-makensis (nsis) — כמו בבנייה הרגילה (Linux; ל-NSIS של Windows אין stub של 64 ביט)
set -eu
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
OUT=$1
BUILDNO=${2:-$(date -u +%Y%m%d%H%M)}
SRC=$ROOT/release/DSViz-Setup.exe
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
W=$OUT/work
rm -rf "$W"
mkdir -p "$W/p" "$W/build/light" "$W/build/intellij/dsviz-intellij" "$W/build/automata" "$W/build/vs-template" "$W/release" "$W/bank"
7z x -y -bd -o"$W/p" "$SRC" > "$W/7z.log" || { tail -20 "$W/7z.log"; exit 1; }
P=$W/p
PLUGIN=$(cd "$P" && ls il.lamerhav.dsviz_*.jar | head -1)
VERSION=${PLUGIN#il.lamerhav.dsviz_}; VERSION=${VERSION%.jar}
[ -f "$P/dsviz-$VERSION.vsix" ] || { echo "אין dsviz-$VERSION.vsix בהתקנה"; exit 1; }
SHORTVER=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$ROOT/release/version.json")
B=$W/build
mv "$P/dsviz-$VERSION.vsix" "$P/$PLUGIN" "$B/light/"
mv "$P/intellij/dsviz-intellij/lib" "$B/intellij/dsviz-intellij/lib"
mv "$P/help" "$B/help"
mv "$P/project" "$B/project"
mv "$P/jdk" "$B/jre-windows"
mv "$P/automata/dsviz-automata.jar" "$B/automata/"
mv "$P/automata/app" "$B/automata/app"
mv "$P/cs" "$B/dsviz-cs-win"
cp "$ROOT/installer/install-vsix.ps1" "$B/dsviz-cs-win/"   # כמו build-all.sh: הסקריפט מהקוד, ההרחבה (vsix) מההתקנה
mv "$P/cs-project" "$B/project-cs"
mv "$P/vs-template/DSViz-Exercise.zip" "$B/vs-template/"
mv "$P/dsviz.jar" "$W/release/"
mv "$P"/bank/il.lamerhav.dsviz.bank_*.jar "$P/bank/dsviz-bank-vs.jar" "$P"/bank/dsviz-bank-intellij-*.zip "$W/bank/"
rm -rf "$P"
# channel.txt (ערוץ של גרסת בדיקה) — כמו בהתקנה שבענף: לפי version.json
if ! grep -q '/master/' "$ROOT/release/version.json"; then
    sed -n 's/.*"url": *"\(.*\)DSViz-Setup\.exe".*/\1version.json/p' "$ROOT/release/version.json" > "$W/channel.txt"
fi
cd "$ROOT/installer"
rm -f channel.txt
[ -f "$W/channel.txt" ] && cp "$W/channel.txt" channel.txt
makensis -V2 -DVERSION="$VERSION" -DBUILDNO="$BUILDNO" -DSHORTVER="$SHORTVER" \
    -DRELEASE="$W/release" -DBUILD="$B" -DBANKDIR="$W/bank" setup.nsi
rm -f channel.txt
mv "$W/release/DSViz-Setup.exe" "$OUT/DSViz-Setup.exe"
rm -rf "$W"
printf '%s\n' "$BUILDNO" > "$OUT/build.txt"
printf '%s\n' "$SHORTVER" > "$OUT/version.txt"
echo "$OUT/DSViz-Setup.exe (גרסה $SHORTVER, בנייה $BUILDNO, מקוד ההתקנה ב-$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo '?'))"
