'use strict';
/**
 * העיגול הקטן על הכפתור "מאגר תרגילים": המורה שלח לתלמיד (או למחשב המעבדה) שאלות שעוד לא הוגשו. כל עוד VS Code פתוח רץ לידו, בלי חלון,
 * il.lamerhav.dsviz.HomeworkCheck watch — הוא מקבל מהשרת את מה שהמורה שלח (HomeworkTimer), וכותב ל-~/.dsviz/homework-badge.json: {"count":2,"text":"...",
 * "until":ms}. גם חלון המאגר מעדכן את הקובץ, ולכן העיגול נעלם מיד אחרי "שלח תשובה". until — רק במחשב מעבדה: אחרי הרגע הזה אין עיגול.
 *
 * מה מוצג: בכותרת העורך — הכפתור עם העיגול במקום הרגיל (המפתח dsviz.homework: שתי פקודות, כי אי אפשר להחליף סמל של פקודה), ועל הסמל
 * של DSViz בסרגל הצד — עיגול עם המספר (TreeView.badge).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const MAIN = 'il.lamerhav.dsviz.HomeworkCheck';
const CONTEXT = 'dsviz.homework';
const EVERY_MS = 5 * 60 * 1000;   // התהליך יצא (אין תלמיד או מחשב מעבדה מחובר) — מנסים שוב אחרי זה

const badgeFile = home => path.join(home || os.homedir(), '.dsviz', 'homework-badge.json');

/** { count, text } — קובץ חסר או פגום: אין שיעורי בית */
function read(file) {
    try {
        const j = JSON.parse(fs.readFileSync(file, 'utf8'));
        const count = j.until && Date.now() > j.until ? 0 : Math.max(0, Math.floor(Number(j.count) || 0));
        return { count, text: count ? String(j.text || '') : '' };
    } catch (e) { return { count: 0, text: '' }; }
}

/**
 * deps: vscode, view (ה-TreeView של סרגל הצד, או null), isOn (DSViz פועל?), tool() → { java, cp, dir, key } או null (המאגר לא מותקן).
 * file / everyMs / tickMs — לבדיקות
 */
function start(deps) {
    const { vscode, view } = deps;
    const file = deps.file || badgeFile();
    let shown = null, last = 0, proc = null;
    const refresh = () => {
        const b = read(file);
        const sig = b.count + '|' + b.text;
        if (sig === shown) return;
        shown = sig;
        vscode.commands.executeCommand('setContext', CONTEXT, b.count > 0);
        if (view) view.badge = b.count ? { value: b.count, tooltip: b.text } : undefined;
    };
    const check = () => {
        const t = !proc && deps.isOn() && deps.tool();
        if (!t) return;
        last = Date.now();
        const env = Object.assign({}, process.env);
        delete env.JAVA_TOOL_OPTIONS;
        try {
            const p = proc = cp.spawn(t.java, ['-Xmx64m', '-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-cp', t.cp.join(path.delimiter), MAIN, t.key, 'watch'],
                { cwd: t.dir, env, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
            const done = () => { if (proc === p) proc = null; refresh(); };
            if (p.stdin) p.stdin.on('error', () => { /* כבר יצא */ });   // הקלט נסגר כש-VS Code נסגר, והתהליך יוצא
            p.on('error', done);
            p.on('exit', done);
        } catch (e) { proc = null; }
    };
    const tick = () => {
        refresh();
        if (proc && !deps.isOn()) proc.kill();   // DSViz כבוי
        if (Date.now() - last >= (deps.everyMs || EVERY_MS)) check();
    };
    refresh();
    const timer = setInterval(tick, deps.tickMs || 3000);
    if (timer.unref) timer.unref();
    return { refresh, check, dispose() { clearInterval(timer); if (proc) try { proc.kill(); } catch (e) { /* נסגר */ } } };
}

module.exports = { start, read, badgeFile, MAIN, CONTEXT };
