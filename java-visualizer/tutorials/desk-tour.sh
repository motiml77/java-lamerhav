#!/bin/sh
# הדרכה למורה: שיעורי בית מהמאגר — צילומים אמיתיים של החלונות (harness/DeskTour.java), מול השרת המקומי והאמולטור,
# ואז הסרטון (screens.js, scripts/teacher/a.screens.js) → ../help/teacher/a.mp4
#   cd java-visualizer/worker/test && npx --yes firebase-tools@13.29.1 emulators:exec --config firebase.json --only firestore,auth \
#       --project demo-dsviz "sh ../../tutorials/desk-tour.sh"
set -e
cd "$(dirname "$0")/.."
R="$(pwd)"
W="${TOUR_WORK:-$R/tutorials/work/desk-tour}"
mkdir -p "$W"
# המחלקות של הבדיקות (הכניסה המשותפת, המאגר, הבדיקות של עמדת הניהול) — כמו tools/test/access/run.sh
[ -n "$TOUR_SKIP_BUILD" ] || { rm -rf "$W/acc"; true; } && [ -n "$TOUR_SKIP_BUILD" ] || ACC_WORK="$W/acc" ACC_ONLY=none sh tools/test/access/run.sh > "$W/compile.log" 2>&1 || { tail -20 "$W/compile.log"; exit 1; }
CP="$W/acc/cls:$W/acc/vsb:$W/acc/lib"
mkdir -p "$W/tour"
javac -encoding UTF-8 -nowarn -cp "$CP" -d "$W/tour" tutorials/harness/DeskTour.java
PORT=8787 ADMIN_EMAILS=motiml77@gmail.com node worker/tools/dev-server.mjs > "$W/dev-server.log" 2>&1 &
DEV=$!
trap 'kill $DEV 2>/dev/null' EXIT
for i in $(seq 100); do curl -s http://127.0.0.1:8787/v1/access/config > /dev/null && break; sleep 0.2; done
xvfb-run -a -s "-screen 0 1920x1080x24" java -Dstdout.encoding=UTF-8 -Dfile.encoding=UTF-8 -cp "$W/tour:$CP" il.lamerhav.dsviz.DeskTour \
    http://127.0.0.1:8787 127.0.0.1:9099 "$W/run" "$W/shots" > "$W/tour.log" 2>&1 || { tail -40 "$W/tour.log"; exit 1; }
tail -3 "$W/tour.log"
