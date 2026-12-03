/*
 * e2e/bank-solution.js - "הצבת הפתרון על הקנבס" בחלון השאלה (מי שנתקע): בכל סוג סעיף שבונים בו מכונה (אס"ד, אוטומט
 * מחסנית בשאלה עם כמה סעיפים, מכונת טיורינג מחשבת) — אחרי "רמז" יש כפתור; אישור מציב את הפתרון השמור על הקנבס עם
 * אותה משימה, הבדיקה עוברת אבל הסעיף לא מסומן כנפתר, ו"ביטול" (Ctrl+Z) מחזיר את המכונה של התלמיד.
 *   node e2e/bank-solution.js
 */
'use strict';
const path = require('path');
const assert = require('assert/strict');
const { chromium } = require('playwright');
const mock = require('./mock-launcher.js');
const OUT = process.env.SHOTS_DIR || path.resolve(__dirname, '..', '..', 'docs', 'shots');

(async () => {
  const launcher = await mock.start({ access: { state: 'teacher', name: 'מורה', email: 'teacher@example.org', role: 'teacher', apps: ['dsviz', 'automata'], canSignOut: true } });
  const browser = await chromium.launch();
  const errors = [];
  let n = 0;
  const step = async (name, fn) => { await fn(); console.log('✓ ' + (++n) + '. ' + name); };
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(launcher.url);
  await p.waitForSelector('#guide:not([hidden])');
  await p.evaluate(() => document.fonts.ready);
  await p.click('#guide [data-g=close]');
  const openQ = async (topic, id) => {
    if (!(await p.$('.bk-window'))) { await p.click('[data-cmd=bank]'); await p.waitForSelector('.bk-window'); }
    if (!(await p.$('[data-bk-q=' + id + ']'))) await p.click('[data-bk-topic=' + topic + ']');
    await p.click('[data-bk-q=' + id + ']');
    await p.waitForSelector('.bk-qtitle');
    await p.click('[data-bk=create], [data-bk=fresh]');
    await p.waitForSelector('#bank-float:not([hidden])');
  };
  const sec = (l) => '#bf-sec-' + l;
  const canvas = () => p.evaluate(() => ({ type: App.active, states: App.machine.states.length, edges: App.machine.transitions.length, task: !!(App.machine.language && App.machine.language.text) }));
  const place = async (l, ok = true) => {
    if (!(await p.$(sec(l) + ' [data-bf-place]'))) await p.click(sec(l) + ' [data-bf-hint]');
    await p.click(sec(l) + ' [data-bf-place]');
    await p.waitForSelector('.dialog');
    assert.match(await p.textContent('.dialog'), /מחליף את מה שעל הקנבס/);
    await p.click('.dialog [data-r="' + (ok ? '1' : '0') + '"]');
    await p.waitForTimeout(250);
  };

  await step('אס"ד: אחרי "רמז" יש "הצבת הפתרון על הקנבס"; ביטול בחלון האישור לא משנה כלום', async () => {
    await openQ('dfa', 'dfa-even-a');
    await p.click(sec('א') + ' [data-bf-open]').catch(() => {});
    assert.equal((await canvas()).states, 0, 'מתחילים ממכונה ריקה');
    await p.click(sec('א') + ' [data-bf-hint]');
    assert.match(await p.textContent(sec('א') + ' [data-bf-place]'), /הצבת הפתרון על הקנבס/);
    await p.click(sec('א') + ' [data-bf-place]');
    await p.waitForSelector('.dialog');
    await p.keyboard.press('Escape');
    await p.waitForTimeout(200);
    assert.equal((await canvas()).states, 0);
  });

  await step('אישור: הפתרון על הקנבס עם המשימה; הבדיקה עוברת, אבל הסעיף לא מסומן כנפתר', async () => {
    await place('א');
    const c = await canvas();
    assert.equal(c.type, 'dfa');
    assert.ok(c.states >= 2 && c.edges >= 2, JSON.stringify(c));
    assert.ok(c.task, 'המשימה (השפה) נשארת — אפשר לבדוק');
    await p.click(sec('א') + ' [data-bf-check]');
    await p.waitForSelector('#task-card.ok');
    await p.waitForTimeout(300);
    assert.equal(await p.$(sec('א') + ' h3 .bk-v'), null, 'פתרון לדוגמה — בלי V');
    await p.screenshot({ path: path.join(OUT, 'r17-bank-place-solution.png') });
  });

  await step('"ביטול" (Ctrl+Z) מחזיר את המכונה של התלמיד', async () => {
    await p.click('[data-cmd=undo]');
    await p.waitForTimeout(200);
    assert.equal((await canvas()).states, 0);
  });

  await step('אוטומט מחסנית, שאלה עם כמה סעיפים: הכפתור בסעיף שעוד לא פתוח פותח אותו ומציב את הפתרון שלו', async () => {
    await openQ('pda', 'pda-as-b2s-blocks');
    await place('ב');
    const c = await canvas();
    assert.equal(c.type, 'pda');
    assert.ok(c.states >= 4, JSON.stringify(c));
    assert.ok(await p.$(sec('ב') + '.active'), 'הסעיף פעיל');
    await p.click(sec('ב') + ' [data-bf-check]');
    await p.waitForSelector('#task-card.ok', { timeout: 20000 });
  });

  await step('מכונת טיורינג מחשבת: הפתרון על הקנבס, הבדיקה של הפלט עוברת, בלי V', async () => {
    await openQ('tm', 'tm-binary-inc');
    await place('א');
    const c = await canvas();
    assert.equal(c.type, 'tm');
    assert.ok(c.states >= 2, JSON.stringify(c));
    await p.click(sec('א') + ' [data-bf-check]');
    await p.waitForSelector(sec('א') + ' .bf-result .lr-box.ok', { timeout: 20000 });
    assert.equal(await p.$(sec('א') + ' h3 .bk-v'), null);
  });

  await step('אין שגיאות בדף', async () => { assert.deepEqual(errors, []); });
  await browser.close();
  launcher.close && launcher.close();
  console.log('כל ' + n + ' הבדיקות עברו');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
