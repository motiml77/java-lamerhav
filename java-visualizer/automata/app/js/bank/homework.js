/*
 * bank/homework.js - שיעורי הבית מהמורה, ו"שלח תשובה" של תרגיל מהמאגר (כמו BankHomework ו-BankSubmit בתוכנות של Java).
 * רק בתוך התוכנה המקומית (DSVizAccess): תלמיד שהצטרף למורה בקוד המורה, או עמדת מחשב של הכיתה (אז מגישים עם "שם המגיש").
 * השרת מחזיר כאן רק שיעורי בית של "מודלים חישוביים" (אס"ד, אסל"ד, אוטומט מחסנית, מכונת טיורינג).
 *   BankHomework.init(window.DSVizAccessReady);  BankHomework.list;  BankHomework.mode;  await BankHomework.submit(work)
 * המכונות נשלחות כטקסט שקל לקרוא (מצבים ומעברים) וגם כ-JSON (אותו קובץ שהתוכנה שומרת), עם הבדיקה של כל סעיף.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BankHomework = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';
  const LEVEL_HE = { easy: 'קל', medium: 'בינוני', hard: 'קשה' };

  /** המכונה כטקסט למורה: סוג, א"ב, מצבים (התחלתי, מקבלים) ומעברים — שורה לכל מעבר */
  function machineText(m, M) {
    const name = (id) => { const s = (m.states || []).find((x) => x.id === id); return s ? s.name : id; };
    const info = M && M.TYPE_INFO && M.TYPE_INFO[m.type];
    const out = [];
    out.push('סוג: ' + (info ? info.long + ' (' + info.en + ')' : m.type));
    if (m.alphabet && m.alphabet.length) out.push('א"ב: ' + m.alphabet.join(', '));
    if (m.type === 'pda' && m.stackAlphabet) out.push('א"ב של המחסנית: ' + m.stackAlphabet.join(', ') + (m.stackStart ? '  (בתחתית: ' + m.stackStart + ')' : ''));
    out.push('מצבים: ' + (m.states || []).map((s) => s.name).join(', '));
    out.push('מצב התחלתי: ' + (m.start ? name(m.start) : '(אין)'));
    out.push('מצבים מקבלים: ' + ((m.states || []).filter((s) => s.accepting).map((s) => s.name).join(', ') || '(אין)'));
    out.push('');
    out.push('מעברים:');
    const ts = m.transitions || [];
    if (!ts.length) out.push('(אין)');
    for (const t of ts) {
      const labels = M && M.formatLabels ? M.formatLabels(m.type, t.labels || []).split('\n') : [String(t.labels || '')];
      for (const l of labels) out.push('  ' + name(t.from) + ' → ' + name(t.to) + '   ' + l);
    }
    return out.join('\n') + '\n';
  }

  /**
   * מה מגישים מתרגיל: לכל סעיף שבונים בו מכונה — "סעיף-א.txt" (קריא) ו-"סעיף-א.json"; לסעיף של מילים — המילים; והבדיקה:
   * outputMatch = כל הסעיפים סומנו כעוברים, output = שורה לכל סעיף. q — השאלה (bank/core.js), progress — ההתקדמות
   */
  function build(q, progress, deps) {
    const M = deps && deps.M, deserialize = deps && deps.deserialize, topicTitle = (deps && deps.topicTitle) || '';
    const files = {}, lines = [];
    let main = '';
    const add = (name, text) => { files[name] = text; if (!main && /\.txt$/.test(name)) main = name; };
    for (const s of q.question.sections) {
      const done = progress.sectionDone(q.id, s.label);
      const tag = 'סעיף ' + s.label + '\': ';
      if (s.kind === 'build' || s.kind === 'tm-output') {
        const saved = progress.work(q.id, s.label);
        let m = null;
        try { m = saved ? (deserialize ? deserialize(saved) : saved) : null; } catch (e) { m = null; }
        if (m && m.states && m.states.length) {
          add('סעיף-' + s.label + '.txt', machineText(m, M));
          add('סעיף-' + s.label + '.json', typeof saved === 'string' ? saved : JSON.stringify(saved));
          lines.push(tag + (done ? 'עבר בדיקה ✓' : 'לא עבר בדיקה (או שלא נבדק)'));
        } else lines.push(tag + 'אין מכונה');
      } else if (s.kind === 'words') {
        const w = progress.words(q.id, s.label) || { in: [], out: [] };
        const show = (a) => (a || []).filter((x) => x != null).map((x) => (x === '' ? 'ε' : x)).join(', ');
        add('סעיף-' + s.label + '.txt', 'מילים בשפה: ' + show(w.in) + '\nמילים שאינן בשפה: ' + show(w.out) + '\n');
        lines.push(tag + (done ? 'כל המילים נכונות ✓' : 'לא עבר בדיקה (או שלא נבדק)'));
      } else {
        lines.push(tag + (done ? 'סומן "סיימתי את הסעיף"' : 'לא סומן'));
      }
    }
    const all = q.question.sections.every((s) => progress.sectionDone(q.id, s.label));
    return {
      bankId: q.id, title: q.title, topic: topicTitle, level: LEVEL_HE[q.level] || q.level || '',
      files, main, check: { outputMatch: all, output: lines.join('\n') },
    };
  }

  const HW = {
    client: null, access: null, mode: '', teacher: '', list: [], listeners: new Set(),
    machineText, build,

    /** ready — ההבטחה של DSVizAccess (window.DSVizAccessReady); בלי התוכנה המקומית — אין שיעורי בית ואין הגשה */
    init(ready) {
      Promise.resolve(ready).catch(() => null).then((c) => {
        if (!c || !c.available || !c.available()) return;
        this.client = c;
        c.onChange((a) => {
          const was = this.mode;
          this.access = a;
          this.mode = (a && a.submit) || '';
          this.teacher = (a && a.submitTeacher) || '';
          if (this.mode && this.mode !== was) this.refresh();
          else if (!this.mode && this.list.length) { this.list = []; this.emit(); }
          else this.emit();
        });
      });
    },

    /** טוען מחדש מהשרת (כשנפתח המאגר, ואחרי הגשה) */
    async refresh(light) {
      if (!this.client || !this.mode) return false;
      const r = await (light && this.client.homeworkCheck ? this.client.homeworkCheck() : this.client.homework());
      const was = light && JSON.stringify([this.list, this.teacher]);
      if (r && r.ok) {
        const B = root.AutomataBank;
        this.list = (r.homework || []).map((h) => Object.assign({}, h, { items: (h.items || []).filter((it) => !B || B.question(it.bankId)) }))
          .filter((h) => h.items.length);
        if (r.teacher) this.teacher = r.teacher;
      }
      if (!light || was !== JSON.stringify([this.list, this.teacher])) this.emit();
      return !!(r && r.ok);
    },

    /** המורה שלח משהו חדש? (העיגול על "מאגר שאלות"). שואלים רק את התוכנה שבמחשב; היא שואלת את השרת בפתיחה ופעם בחצי שעה (HomeworkTimer) */
    watch(everyMs = 3000) {
      const tick = () => { if (!root.document.hidden && this.mode) this.refresh(true); };
      root.document.addEventListener('visibilitychange', tick);
      return setInterval(tick, everyMs);
    },

    /** פתחו את המאגר: במחשב מעבדה, מה שהמורה שלח נשאר עד שמגישים (אחרת הוא נעלם אחרי כמה דקות — LabHomework) */
    async opened() {
      if (this.client && this.mode && this.client.homeworkOpened) await this.client.homeworkOpened();
      return this.refresh();
    },

    /** השאלות שמחכות להגשה (כל שאלה פעם אחת) — עד שמגישים, גם אם המועד עבר: { n, text } */
    pending() {
      const ids = new Set();
      for (const h of this.mode ? this.list : []) for (const it of h.items) if (!it.done) ids.add(it.bankId);
      const n = ids.size;
      return { n, text: n ? 'שיעורי בית' + (this.teacher ? ' מהמורה ' + this.teacher : '') + ': ' + (n === 1 ? 'שאלה אחת' : n + ' שאלות') + ' להגשה' : '' };
    },

    canSubmit() { return !!this.mode; },
    needsName() { return this.mode === 'station'; },
    /** השאלה בשיעורי הבית: { h, it } או null */
    item(id) { for (const h of this.list) for (const it of h.items) if (it.bankId === id) return { h, it }; return null; },

    async submit(work) {
      if (!this.client) return { ok: false, status: 'unavailable', message: 'ההגשה למורה פתוחה רק בתוכנה "מודלים חישוביים" שבמחשב.' };
      const r = await this.client.submit(work);
      if (r && (r.ok || r.status === 'queued')) this.refresh();
      return r || { ok: false, status: 'error', message: 'ההגשה לא הצליחה.' };
    },

    listen(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); },
    emit() { for (const cb of this.listeners) { try { cb(); } catch (e) { /* מאזין שנכשל */ } } },
  };
  return HW;
});
