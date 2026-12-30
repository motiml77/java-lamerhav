/*
 * e2e/pay.js - מסך התשלום ב"מודלים חישוביים" (Playwright) מול שרת מדומה של התוכנה המקומית (e2e/mock-launcher.js):
 * תלמיד כשהתוכנה עברה לתשלום, תשלום שמתקבל והמאגר שנפתח לבד, מורה, מחשב מעבדה של מורה שעוד לא שילם, הרשמה חדשה,
 * ומעבר לתשלום בזמן שהמאגר פתוח. צילומים: docs/shots/pay-*.png
 * הרצה: node e2e/pay.js
 */
'use strict';
const path = require('path');
const assert = require('assert/strict');
const { chromium } = require('playwright');
const mock = require('./mock-launcher.js');

const OUT = path.resolve(__dirname, '..', '..', 'docs', 'shots');
const STUDENT = { state: 'student', name: 'דנה לוי', email: 'dana@example.org', role: 'student', apps: ['dsviz', 'automata'], canSignOut: true };
const TEACHER = { state: 'teacher', name: 'רונית כהן', email: 'ronit@example.org', role: 'teacher', apps: ['dsviz', 'automata'], canSignOut: true };
const owes = (who, pay) => Object.assign({}, who, { state: 'pending', signing: false, pay });
const NOTE = 'ביטול עסקה בתוך 14 יום, בפנייה במייל.';

(async () => {
  let paid = null;
  const m = await mock.start({ access: owes(STUDENT, { role: 'student', why: 'all', price: 60, until: '2027-08-31', canPay: true, note: NOTE }), payCheck: (mm) => { if (paid) { const a = paid; paid = null; mm.set(a); } } });
  const browser = await chromium.launch();
  const errors = [];
  let n = 0;
  const step = async (name, fn) => { await fn(); console.log('✓ ' + (++n) + '. ' + name); };
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  p.on('console', (x) => { if (x.type() === 'error') errors.push(x.text()); });
  p.on('pageerror', (e) => errors.push(e.message));
  const shot = async (name) => { await p.waitForTimeout(300); await p.screenshot({ path: path.join(OUT, name + '.png') }); };
  const called = (route) => m.calls.filter((c) => c.route === route).length;
  const text = (sel) => p.textContent(sel);

  await p.goto(m.url);
  await p.waitForSelector('#guide:not([hidden])');
  await p.click('#guide [data-g=close]');
  await p.waitForSelector('#acct:not([hidden])');
  await p.evaluate(() => { AccessUI.payPollMs = 300; });

  await step('תלמיד, התוכנה עברה לתשלום: "מאגר שאלות" פותח את מסך התשלום, לא את המאגר', async () => {
    assert.equal(await text('#acct .acct-label'), 'מחכה לתשלום');
    await p.click('[data-cmd=bank]');
    await p.waitForSelector('.ac-body.pay');
    assert.equal(await text('.ac-body h2'), 'מאגר השאלות עובר לתשלום שנתי');
    assert.match(await text('.ac-sub'), /מה שכבר עשית נשמר/);
    assert.equal(await text('.ac-price strong'), '60 ₪');
    assert.match(await text('.ac-price'), /פתוח עד 31\.8\.2027/);
    assert.equal(await p.$$eval('.ac-gets li', (l) => l.length), 4);
    assert.equal(await text('[data-ac-go=pay]'), 'לתשלום מאובטח');
    assert.match(await text('.ac-paywho'), /dana@example\.org/);
    assert.match(await text('.ac-paynote'), /ביטול עסקה בתוך 14 יום/);
    assert.equal(await p.$('.bk-window'), null, 'המאגר לא נפתח');
    await shot('pay-student');
  });

  await step('"לתשלום מאובטח" פותח את דף התשלום דרך התוכנה, והחלון בודק מול השרת לבד', async () => {
    await p.click('[data-ac-go=pay]');
    await p.waitForFunction(() => /דף התשלום נפתח בדפדפן/.test(document.querySelector('.ac-payhint').textContent));
    assert.equal(called('POST /api/pay'), 1);
    await p.waitForTimeout(900);
    assert.ok(called('POST /api/pay-check') >= 2, 'בודקים שוב ושוב');
    assert.equal(await p.$('.bk-window'), null);
  });

  await step('התשלום עבר: "התשלום התקבל", והמאגר נפתח לבד', async () => {
    paid = STUDENT;
    await p.waitForSelector('.ac-body.success');
    assert.match(await text('.ac-body h2'), /התשלום התקבל/);
    assert.match(await text('.ac-box p'), /עד 31\.8\.2027/);
    await shot('pay-paid');
    await p.waitForSelector('.bk-window', { timeout: 5000 });
    assert.equal(await p.$('.ac-window'), null);
    assert.equal(await text('#acct .acct-label'), 'תלמיד: דנה לוי');
  });

  await step('המאגר פתוח, והתוכנה עוברת לתשלום: המאגר נסגר ומסך התשלום קופץ לבד; אחרי התשלום המאגר נפתח שוב', async () => {
    const before = called('POST /api/pay-check');
    m.set(owes(STUDENT, { role: 'student', why: 'all', price: 60, until: '2027-08-31', canPay: true }));
    await p.waitForSelector('.ac-body.pay');
    assert.equal(await p.$('.bk-window'), null, 'המאגר נסגר');
    assert.equal(await text('.ac-body h2'), 'מאגר השאלות עובר לתשלום שנתי');
    assert.equal(await p.$('.ac-paynote'), null, 'בלי הערה כשאין');
    await p.waitForFunction((b) => true, before);
    paid = STUDENT;
    await p.waitForSelector('.bk-window', { timeout: 6000 });
    await p.keyboard.press('Escape');
  });

  await step('מורה: מסך התשלום של חשבון מורה (300 ₪, עמדת הניהול ומחשבי המעבדה)', async () => {
    m.set(owes(TEACHER, { role: 'teacher', why: 'all', price: 300, until: '2027-08-31', canPay: true, note: NOTE }));
    await p.waitForFunction(() => document.querySelector('#acct .acct-label').textContent === 'מחכה לתשלום');
    if (!(await p.$('.ac-window'))) await p.click('[data-cmd=bank]');
    await p.waitForSelector('.ac-body.pay');
    assert.equal(await text('.ac-body h2'), 'חשבון המורה עובר לתשלום שנתי');
    assert.equal(await text('.ac-price strong'), '300 ₪');
    assert.equal(await text('.ac-price small'), 'DSViz למורה');
    assert.match(await text('.ac-gets'), /עמדת הניהול/);
    assert.match(await text('.ac-gets'), /מחשבי המעבדה שלך נפתחים/);
    assert.match(await text('.ac-paywho'), /ronit@example\.org.*\(מורה\)/);
    await shot('pay-teacher');
    paid = TEACHER;
    await p.waitForSelector('.ac-body.success');
    assert.match(await text('.ac-box p'), /עמדת הניהול ומחשבי המעבדה/);
    await p.waitForSelector('.bk-window', { timeout: 5000 });
    await p.keyboard.press('Escape');
  });

  await step('מחשב מעבדה של מורה שעוד לא שילם: הסבר עם שם המורה, בלי כפתור תשלום ובלי מחיר; נפתח לבד כשהמורה משלם', async () => {
    m.set({ state: 'pending', name: '', email: '', role: 'station', signing: false, canSignOut: false, pay: { role: 'station', why: 'all', price: 0, canPay: false, teacher: 'רונית כהן' } });
    await p.waitForFunction(() => document.querySelector('#acct .acct-label').textContent === 'העמדה סגורה');
    if (!(await p.$('.ac-window'))) await p.click('[data-cmd=bank]');
    await p.waitForSelector('.ac-body.pay');
    assert.equal(await text('.ac-body h2'), 'המחשב הזה סגור כרגע');
    assert.match(await text('.ac-sub'), /רונית כהן/);
    assert.equal(await p.$('[data-ac-go=pay]'), null);
    assert.equal(await p.$('.ac-price'), null);
    assert.equal(await text('[data-ac-go=paycheck]'), 'בדיקה שוב');
    await shot('pay-station');
    const before = called('POST /api/pay-check');
    await p.click('[data-ac-go=paycheck]');
    await p.waitForFunction(() => /עוד לא/.test(document.querySelector('.ac-payhint').textContent));
    assert.ok(called('POST /api/pay-check') > before);
    assert.equal(called('POST /api/pay'), 1, 'מהמחשב הזה לא משלמים');
    paid = { state: 'station', name: 'מעבדה 2 · עמדה 14', email: '', role: 'station', apps: ['dsviz', 'automata'], teacher: 'רונית כהן', canSignOut: false };
    await p.waitForSelector('.ac-body.success', { timeout: 8000 });
    assert.equal(await text('.ac-body h2'), 'המחשב פתוח');
    await p.waitForSelector('.bk-window', { timeout: 5000 });
    await p.keyboard.press('Escape');
  });

  await step('הרשמה חדשה ("תשלום בהרשמה"): כניסה עם Google נגמרת במסך התשלום, כשהדף כבר פתוח בדפדפן', async () => {
    m.set({ state: 'signed-out' });
    await p.waitForFunction(() => document.querySelector('#acct .acct-label').textContent === 'לא מחובר');
    await p.click('[data-cmd=bank]');
    await p.waitForSelector('.ac-cards');
    await p.click('[data-ac-role=student]');
    await p.waitForSelector('.ac-body.wait');
    m.finishSignIn({ ok: false, status: 'pay', message: '' }, owes(STUDENT, { role: 'student', why: 'new', price: 60, until: '2027-08-31', canPay: true }));
    await p.waitForSelector('.ac-body.pay');
    assert.equal(await text('.ac-body h2'), 'עוד צעד אחד, ואפשר להתחיל');
    assert.equal(await text('[data-ac-go=pay]'), 'פתיחת דף התשלום שוב');
    assert.match(await text('.ac-payhint'), /דף התשלום פתוח בדפדפן/);
    await shot('pay-new');
  });

  await step('מצב כהה: מסך התשלום קריא', async () => {
    await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await shot('pay-dark');
    await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  });

  assert.deepEqual(errors, [], 'אין שגיאות בקונסול');
  console.log('\nכל ' + n + ' הבדיקות עברו');
  await browser.close();
  await m.close();
})().catch((e) => { console.error(e); process.exit(1); });
