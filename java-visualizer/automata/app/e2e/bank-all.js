/*
 * e2e/bank-all.js - כל השאלות במאגר, אחת אחת, דרך החלון כמו תלמיד: פותחים את השאלה, "צור תרגיל", בכל סעיף מכונה בודקים
 * שהשרטוט הנתון נטען (אם יש), ששרטוט חלקי לבדו לא עובר, ושהפתרון לדוגמה עובר את "בדיקה"; סעיף מילים: 3 מילים בשפה ו-3 מחוצה לה;
 * סעיף הסבר: יש תשובה לדוגמה. בסוף כל הסעיפים מסומנים V. הרצה: node e2e/bank-all.js
 */
'use strict';
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { plainText } = require('./helpers.js');
const mock = require('./mock-launcher.js');

(async () => {
  const launcher = await mock.start({ access: { state: 'teacher', name: 'מורה', email: 'teacher@example.org', role: 'teacher', apps: ['dsviz', 'automata'], canSignOut: true } });
  const browser = await chromium.launch();
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(launcher.url);
  await p.waitForSelector('#guide:not([hidden])');
  await p.click('#guide [data-g=close]');
  const qs = await p.evaluate(() => AutomataBank.questions.map((q) => ({ id: q.id, topic: q.topic, title: q.title,
    secs: q.question.sections.map((s) => ({ label: s.label, kind: s.kind, given: !!AutomataBank.givenSpec(q, s) && (s.kind === 'build' || s.kind === 'tm-output') })) })));
  console.log('questions: ' + qs.length);
  const fails = [];
  let secCount = 0;
  for (const q of qs) {
    const bad = (msg) => { fails.push(q.id + ': ' + msg); console.log('✗ ' + q.id + ': ' + msg); };
    try {
      if (!(await p.$('.bk-window'))) { await p.click('[data-cmd=bank]'); await p.waitForSelector('.bk-window'); }
      if (!(await p.$('[data-bk-q="' + q.id + '"]'))) await p.click('[data-bk-topic=' + q.topic + ']');
      await p.click('[data-bk-q="' + q.id + '"]');
      await p.waitForSelector('.bk-qtitle');
      const t = await plainText(p, '.bk-qtitle');
      if (!t.includes(q.title.slice(0, 6))) bad('title shown: ' + t);
      await p.click('[data-bk=create], [data-bk=fresh]');
      await p.waitForSelector('#bank-float:not([hidden])');
      for (const s of q.secs) {
        secCount++;
        const L = s.label;
        if (s.kind === 'build' || s.kind === 'tm-output') {
          await p.evaluate((L) => App.bankFloat.openSection(L) || App.bankFloat.render(), L);
          await p.waitForTimeout(150);
          const info = await p.evaluate(({ id, L }) => {
            const q = AutomataBank.question(id), s = AutomataBank.section(q, L), g = AutomataBank.givenSpec(q, s);
            return { active: App.active, want: AutomataBank.machineType(s), states: App.machine.states.map((x) => x.name).sort(), given: g && (s.kind === 'build' || s.kind === 'tm-output') ? g.states.map((x) => x[0]).sort() : null };
          }, { id: q.id, L });
          if (info.active !== info.want) { bad(L + ': canvas type ' + info.active + ' instead of ' + info.want); continue; }
          if (info.given && info.states.join() !== info.given.join()) bad(L + ': given drawing not preloaded (' + info.states + ' vs ' + info.given + ')');
          const done = () => p.evaluate(({ id, L }) => App.bankFloat.progress.sectionDone(id, L), { id: q.id, L });
          const check = async () => { await p.evaluate((L) => App.bankFloat.check(L), L); for (let i = 0; i < 240 && !(await done()); i++) await p.waitForTimeout(250); return done(); };
          if (info.given) { await p.evaluate((L) => App.bankFloat.check(L), L); await p.waitForTimeout(1500); if (await done()) bad(L + ': the partial drawing alone passed the check'); }
          await p.evaluate(({ id, L }) => {
            const q = AutomataBank.question(id), s = AutomataBank.section(q, L), r = AutomataBank.referenceMachine(q, s);
            App.change('פתרון', () => { const m = App.machine; for (const k of Object.keys(r)) if (!['language', 'view', 'name', 'id'].includes(k)) m[k] = r[k]; });
          }, { id: q.id, L });
          if (!(await check())) {
            const why = await p.evaluate(() => (document.querySelector('#bank-float .bf-result, .task-card, .strip-card') || {}).textContent || '');
            bad(L + ' (' + s.kind + '): the reference solution did not pass the in-app check. ' + why.slice(0, 200));
          }
        } else if (s.kind === 'words') {
          const ok = await p.evaluate(({ id, L }) => {
            const q = AutomataBank.question(id), s = AutomataBank.section(q, L), A = q.alphabet, ins = [], outs = [];
            const words = ['']; for (let n = 1; n <= 9 && words.length < 30000; n++) { const prev = words.filter((w) => w.length === n - 1); for (const w of prev) for (const c of A) words.push(w + c); }
            for (const w of words) { if (ins.length >= 3 && outs.length >= 3) break; const r = AutomataBank.checkWords(q, s, [w === '' ? 'ε' : w, '', ''], ['', '', '']); const inL = r.items[0].ok; if (inL && ins.length < 3) ins.push(w || 'ε'); else if (!inL && outs.length < 3) outs.push(w || 'ε'); }
            if (ins.length < 3 || outs.length < 3) return 'could not find 3+3 words';
            App.bankFloat.progress.setWords(id, L, { in: ins, out: outs });
            App.bankFloat.check(L);
            return App.bankFloat.progress.sectionDone(id, L) ? true : 'words check failed ' + JSON.stringify([ins, outs]);
          }, { id: q.id, L });
          if (ok !== true) bad(L + ' (words): ' + ok);
        } else if (s.kind === 'explain') {
          const a = await p.evaluate(({ id, L }) => { const s = AutomataBank.section(AutomataBank.question(id), L); App.bankFloat.progress.setSectionDone(id, L, true); return (s.answer || '').trim().length; }, { id: q.id, L });
          if (a < 10) bad(L + ' (explain): no model answer');
        } else bad(L + ': unknown kind ' + s.kind);
      }
      await p.evaluate(() => App.bankFloat.render());
      const notDone = await p.evaluate((id) => AutomataBank.question(id).question.sections.filter((s) => !App.bankFloat.progress.sectionDone(id, s.label)).map((s) => s.label), q.id);
      if (notDone.length && !fails.some((f) => f.startsWith(q.id + ':'))) bad('sections not marked done: ' + notDone);
      if (!fails.some((f) => f.startsWith(q.id + ':'))) console.log('✓ ' + q.id + ' (' + q.secs.map((s) => s.label + ':' + s.kind).join(' ') + ')');
      await p.evaluate(() => App.bankFloat.detach && App.bankFloat.detach());
    } catch (e) { bad('exception: ' + e.message.split('\n')[0]); }
  }
  console.log('\nquestions ' + qs.length + ', sections ' + secCount + ', failures ' + fails.length + ', page errors ' + errors.length);
  errors.slice(0, 10).forEach((e) => console.log('page error: ' + e));
  await browser.close(); await launcher.close();
  process.exit(fails.length || errors.length ? 1 : 0);
})();
