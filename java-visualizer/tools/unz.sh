# נטען (". tools/unz.sh") בסקריפטי הבנייה שרצים גם ב-Git Bash של Windows (GitHub Actions): שם אין תמיד unzip — ואז מחלצים עם jar
# (של ה-JDK שמקמפל). unz <קובץ jar / zip, יחסי לתיקייה הנוכחית> [מה לא לחלץ...] — כמו: unzip -qo <קובץ> -x <מה לא לחלץ>
unz() {
    unz_file=$1; shift
    if command -v unzip >/dev/null 2>&1; then
        if [ $# -gt 0 ]; then unzip -qo "$unz_file" -x "$@"; else unzip -qo "$unz_file"; fi
        return
    fi
    unz_abs="$(cd "$(dirname "$unz_file")" && pwd)/$(basename "$unz_file")"
    unz_tmp=$(mktemp -d)
    (cd "$unz_tmp" && jar xf "$unz_abs") || { rm -rf "$unz_tmp"; return 1; }
    for unz_skip in "$@"; do
        case "$unz_skip" in
            */\*) rm -rf "$unz_tmp/${unz_skip%/\*}" ;;
            *) rm -f "$unz_tmp/$unz_skip" ;;
        esac
    done
    cp -R "$unz_tmp"/. . && rm -rf "$unz_tmp"
}
