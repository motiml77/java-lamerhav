/*
 * e2e/homework.js - שיעורי בית מהמורה ו"שלח תשובה" (Playwright), מול שרת מדומה של התוכנה (e2e/mock-launcher.js):
 * עמדת מחשב של הכיתה רואה במאגר "שיעורי בית מהמורה" עם השאלה של אס"ד; לחיצה בוחרת אותה; "צור תרגיל"; בונים מכונה; "שלח תשובה" —
 * בלי שם המגיש מבקשים שם, עם שם נשלחות המכונה (טקסט ו-JSON) והבדיקה של כל סעיף; ואחר כך השאלה מסומנת "הוגש".
 * צילומים: docs/shots/hw-*.png. הרצה: node e2e/homework.js
 */
'use strict';
const path = require('path');
const assert = require('assert/strict');
const { chromium } = require('playwright');
const mock = require('./mock-launcher.js');
const OUT = path.resolve(__dirname, '..', '..', 'docs', 'shots');

(async () => {
  const launcher = await mock.start({
    access: { state: 'station', name: 'מעבדה 2 · עמדה 14', role: 'station', apps: ['dsviz', 'automata'], teacher: 'רונית כהן', canSignOut: false, submit: 'station', submitTeacher: 'רונית כהן' },
    homework: [{ id: 'h1', title: 'אס"ד — שיעורי בית', due: '2026-12-31', app: 'automata', items: [{ bankId: 'dfa-even-a', title: 'מספר זוגי של a', topic: 'אס"ד', level: 'קל', done: false, at: '', grade: null }] }],
  });
  const browser = await chromium.launch();
  const errors = [];
  let n = 0;
  const step = async (name, fn) => { await fn(); console.log('✓ ' + (++n) + '. ' + name); };
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(launcher.url);
  await p.waitForSelector('#guide:not([hidden])');
  await p.click('#guide [data-g=close]');
  const shot = async (name) => { await p.waitForTimeout(300); await p.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove())); await p.screenshot({ path: path.join(OUT, name + '.png') }); };

  // העיגול באמת מצויר: אדום, 9 פיקסלים, בתוך הכפתור
  const dot = () => p.evaluate(() => {
    const c = getComputedStyle(document.querySelector('.top-actions [data-cmd=bank]'), '::after');
    return c.content !== 'none' && Math.round(parseFloat(c.width)) === 9 && c.backgroundColor === 'rgb(229, 40, 48)';
  });
  await step('עיגול על הכפתור "מאגר שאלות", עוד לפני שפותחים את המאגר, עם הסבר', async () => {
    await p.waitForSelector('[data-cmd=bank].has-homework');
    assert.ok(await dot(), 'העיגול מצויר');
    assert.equal(await p.getAttribute('.top-actions [data-cmd=bank]', 'title'), 'שיעורי בית מהמורה רונית כהן: שאלה אחת להגשה');
    await shot('hw-0-badge');
  });
  await step('במאגר: "שיעורי בית מהמורה רונית כהן" עם השאלה, ו"להגשה"', async () => {
    await p.click('[data-cmd=bank]');
    await p.waitForSelector('#bk-hw .bk-hw-head');
    assert.equal(await p.locator('#bk-hw .bk-hw-q').count(), 0, 'סגור: שורה אחת');
    assert.match(await p.textContent('#bk-hw'), /שיעורי בית מהמורה רונית כהן1 להגשה/);
    assert.ok((await p.locator('#bk-hw').boundingBox()).height < 45, 'שורה אחת נמוכה');
    await shot('hw-1-bank-closed');
    await p.click('[data-bk=homework]');
    await p.waitForSelector('#bk-hw .bk-hw-q');
    assert.ok(launcher.homeworkOpened > 0, 'התוכנה יודעת שפתחו את המאגר');
    await p.click('[data-bk=refresh]');
    await p.waitForFunction(() => /שאלה אחת להגשה/.test(document.querySelector('.bk-refresh').textContent));
    const t = await p.textContent('#bk-hw');
    assert.match(t, /שיעורי בית מהמורה רונית כהן/);
    assert.match(t, /מספר זוגי של a/);
    assert.match(t, /להגשה עד 31\.12/);
    assert.match(t, /להגשה$|להגשה/);
    await shot('hw-1-bank');
  });
  await step('לחיצה על השאלה בשיעורי הבית בוחרת אותה, ו"צור תרגיל" פותח את חלון השאלה עם "שלח תשובה"', async () => {
    await p.click('#bk-hw .bk-hw-q');
    await p.click('[data-bk=create]');
    await p.waitForSelector('#bank-float:not([hidden]) [data-bf=send]');
  });
  await step('בונים מכונה (מצב התחלתי ומקבל, עם לולאה) ומגישים: בלי שם — מבקשים שם; עם שם — נשלח, והשאלה "הוגש"', async () => {
    await p.evaluate(() => {
      const m = App.machine, M = AutomataModel;
      const q0 = M.addState(m, { name: 'q0', x: 300, y: 300 });
      M.setStart(m, q0.id);
      M.setAccepting(m, q0.id, true);
      M.addTransition(m, q0.id, q0.id, [{ read: 'b' }]);
      App.autosave && App.autosave();
      App.bankFloat.persist();
    });
    await p.click('[data-bf=send]');
    await p.waitForSelector('#bf-who');
    await p.fill('#bf-who', '');
    await p.click('[data-bf=send-yes]');
    await p.waitForSelector('.bf-err');
    assert.match(await p.textContent('.bf-err'), /שם המגיש/);
    await p.fill('#bf-who', 'נועה כהן');
    await shot('hw-2-send-card');
    await p.click('[data-bf=send-yes]');
    await p.waitForFunction(() => /התשובה התקבלה אצל המורה/.test(document.querySelector('#bank-float').textContent));
    await shot('hw-3-sent');
    const sub = launcher.submitted[launcher.submitted.length - 1];
    assert.equal(sub.bankId, 'dfa-even-a');
    assert.equal(sub.who, 'נועה כהן');
    assert.ok(sub.files['סעיף-א.txt'] && /מצב התחלתי: q0/.test(sub.files['סעיף-א.txt']), JSON.stringify(sub.files));
    assert.ok(sub.files['סעיף-א.json']);
    assert.match(sub.check.output, /סעיף א'/);
    await p.click('[data-bf=send-close]');
  });
  await step('במאגר: השאלה בשיעורי הבית מסומנת "הוגש", והעיגול על הכפתור נעלם', async () => {
    await p.click('[data-bf=bank]');
    await p.waitForFunction(() => /הוגשו ✓/.test((document.querySelector('#bk-hw .bk-hw-n') || {}).textContent || ''));
    assert.equal(await dot(), false, 'הכול הוגש — בלי עיגול');
  });
  await step('המורה שלח 30 שאלות: סגור — שורה אחת; פתוח — רשימה עם גלילה, והמאגר נשאר במקום; בחירה לא מקפיצה את הגלילה', async () => {
    await p.evaluate(() => {
      const qs = AutomataBank.questions.slice(0, 30), H = BankHomework;
      H.list = [0, 1, 2].map((k) => ({ id: 'm' + k, title: 'שיעורי בית ' + (k + 1), due: '', items: qs.slice(k * 10, k * 10 + 10).map((q) => ({ bankId: q.id, title: q.title, done: false })) }));
      H.refresh = async () => true;
      H.emit();
    });
    await p.waitForFunction(() => /30 להגשה/.test(document.querySelector('#bk-hw').textContent));
    if (!(await p.locator('#bk-hw-list').count())) await p.click('[data-bk=homework]');
    const box = await p.locator('#bk-hw').boundingBox(), tree = await p.locator('#bk-tree').boundingBox();
    assert.ok(box.height < 290, 'הרשימה הפתוחה מוגבלת: ' + box.height);
    assert.ok(tree.y < 800, 'הנושאים עדיין נראים: ' + tree.y);
    const y = await p.evaluate(() => { const l = document.querySelector('#bk-hw-list'); l.scrollTop = 400; return l.scrollTop; });
    assert.ok(y > 300, 'יש גלילה');
    await shot('hw-4-many-open');
    await p.evaluate(() => { const l = document.querySelector('#bk-hw-list').getBoundingClientRect(); [...document.querySelectorAll('.bk-hw-q')].find((q) => { const r = q.getBoundingClientRect(); return r.top > l.top + 20 && r.bottom < l.bottom - 20; }).click(); });
    assert.equal(await p.evaluate(() => document.querySelector('#bk-hw-list').scrollTop), y, 'הגלילה נשארה');
    assert.equal(await p.locator('.bk-hw-q.sel').count(), 1);
    await p.click('[data-bk=homework]');
    assert.ok((await p.locator('#bk-hw').boundingBox()).height < 45, 'נסגר לשורה אחת');
  });
  assert.deepEqual(errors, []);
  await browser.close();
  await launcher.close();
  console.log('homework e2e: ' + n + ' צעדים עברו');
})().catch((e) => { console.error(e); process.exit(1); });
