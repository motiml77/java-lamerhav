// בדיקה בדפדפן אמיתי (Playwright + Chromium) של "הודעה לכולם" במסוף ההנהלה: בחירת קבוצה (מורים פעילים / תלמידי מורה / כולם),
// הורדת נמענים מהרשימה, קישורי ווטסאפ עם ההודעה והשם הפרטי, "הבא בתור" שמתקדם, העתקת המספרים, קובץ אנשי קשר, Gmail בעותק מוסתר,
// ותצוגת טלפון בלי גלילה לצד. צילומי מסך: SHOTS (ברירת מחדל test/shots).
//   npm run test:broadcast
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const PORT = 8791, BASE = `http://127.0.0.1:${PORT}`;
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8181';
const SHOTS = process.env.SHOTS || join(here, 'shots');
mkdirSync(SHOTS, { recursive: true });

await fetch(`http://${FS}/emulator/v1/projects/demo-dsviz/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`http://${AUTH}/emulator/v1/projects/demo-dsviz/accounts`, { method: 'DELETE' });
const server = spawn(process.execPath, [join(here, '../tools/dev-server.mjs')], { env: Object.assign({}, process.env, { PORT: String(PORT), ADMIN_EMAILS: 'admin@test.dev' }), stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(res => server.stdout.on('data', d => { if (String(d).includes('dev server')) res(); }));

async function idToken(email, name) {
  const claims = { sub: 'uid-' + createHash('sha256').update(email).digest('hex').slice(0, 16), email, email_verified: true, name };
  const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=fake-api-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ postBody: 'id_token=' + encodeURIComponent(JSON.stringify(claims)) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true }),
  });
  return (await r.json()).idToken;
}
async function api(method, path, body, headers = {}) {
  const r = await fetch(BASE + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, headers), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(path + ' ' + JSON.stringify(j));
  return j;
}
const bearer = t => ({ authorization: 'Bearer ' + t });
async function studentPlugin(email, name) {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const ex = await api('POST', '/v1/auth/exchange', { idToken: await idToken(email, name), role: 'student', challenge });
  const m = randomBytes(16).toString('hex');
  const r = await api('POST', '/v1/auth/redeem', { code: ex.code, verifier, machine: m, machineName: 'מחשב בבית', client: 'test', caps: ['classroom'] });
  return { 'x-dsviz-access': r.token, 'x-dsviz-machine': m };
}

// ------------------------------------------------------------------ נתוני דוגמה
const admin = await idToken('admin@test.dev', 'מנהל');
await api('POST', '/v1/admin/teacher', { create: true, email: 'sara.cohen@ort.org.il', name: 'שרה כהן', school: 'אורט', seats: 5, phone: '050-1234567' }, bearer(admin));
await api('POST', '/v1/admin/teacher', { create: true, email: 'yossi.m@gmail.com', name: 'יוסי מזרחי', school: 'מקיף', seats: 5 }, bearer(admin));
await api('POST', '/v1/admin/teacher', { create: true, email: 'old.t@gmail.com', name: 'מורה מושבת', seats: 1, phone: '052-9999999' }, bearer(admin));
await api('POST', '/v1/admin/teacher', { email: 'old.t@gmail.com', active: false }, bearer(admin));
const code = (await api('GET', '/v1/admin/teacher?email=sara.cohen@ort.org.il', null, bearer(admin))).teacher.code;
const PUPILS = [['noam.levi@gmail.com', 'נועם לוי', '0541111111'], ['ariel.c@gmail.com', 'אריאל כהן', '0542222222'], ['dana.k@gmail.com', 'דנה כהן', '0543333333']];
for (const [email, name, phone] of PUPILS) {
  const p = await studentPlugin(email, name);
  await api('POST', '/v1/student/register', { fullName: name, phone }, p);
  await api('POST', '/v1/student/join', { code }, p);
}
const tamar = await studentPlugin('tamar.bd@gmail.com', 'תמר');
await api('POST', '/v1/student/mode', { mode: 'independent' }, tamar);
console.log('נתוני דוגמה מוכנים');

// ------------------------------------------------------------------ דפדפן
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, locale: 'he-IL', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
await ctx.route(/^https:\/\/(wa\.me|mail\.google\.com)\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>external</p>' }));
const errors = [];
ctx.on('page', p => p.on('pageerror', e => errors.push(String(e))));
let passed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('✓ ' + name); } catch (e) { console.error('✗ ' + name); console.error(e); process.exitCode = 1; }
}
const shot = (page, name) => page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: true });
async function googlePopup(page, clickSel, email, name) {
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.click(clickSel)]);
  await popup.waitForLoadState();
  const existing = popup.locator('li', { hasText: email });
  if (await existing.count()) await existing.first().click();
  else {
    await popup.getByText('Add new account').click();
    await popup.fill('#email-input', email);
    await popup.fill('#display-name-input', name);
    await popup.click('#sign-in');
  }
  await popup.waitForEvent('close', { timeout: 15000 }).catch(() => {});
}
const rows = page => page.locator('#bc-list tbody tr');
const countsText = async page => (await page.locator('#bc-counts').textContent()).replace(/\s+/g, ' ');

const page = await ctx.newPage();
await step('בתפריט יש "הודעה לכולם"; ברירת המחדל — מורים פעילים: 2 (המושבת לא נכלל), 1 עם טלפון', async () => {
  await page.goto(BASE + '/admin');
  await googlePopup(page, '.gbtn', 'admin@test.dev', 'מנהל');
  await page.waitForSelector('.kpis');
  await page.click('.nav a[href="#broadcast"]');
  await page.waitForSelector('#bc-list tbody tr');
  assert.equal(await rows(page).count(), 2);
  assert.equal(await page.locator('#bc-list', { hasText: 'מורה מושבת' }).count(), 0);
  const c = await countsText(page);
  assert.ok(!/null/.test(c), c);
  assert.ok(!/null/.test(await page.locator('#bc-mail').textContent()));
  assert.match(c, /2 נמענים/); assert.match(c, /1 עם טלפון/); assert.match(c, /1 בלי טלפון/); assert.match(c, /2 עם מייל/);
  assert.ok(await page.locator('#bc-teacher').evaluate(e => e.closest('label').hidden), 'בחירת מורה מוסתרת');
});

await step('קישור ווטסאפ: wa.me עם 972 והשם הפרטי בהודעה; "הבא בתור" מתקדם ונזכר', async () => {
  await page.fill('#bc-text', 'שלום {{שם}},\nיש גרסה חדשה של DSViz.');
  await page.fill('#bc-subject', 'עדכון');
  await page.waitForTimeout(500);
  const href = await page.locator('#bc-wa-next').getAttribute('href');
  assert.ok(href.startsWith('https://wa.me/972501234567?text='), href);
  assert.equal(decodeURIComponent(href.split('text=')[1]), 'שלום שרה,\nיש גרסה חדשה של DSViz.');
  assert.match(await page.locator('#bc-wa-next').textContent(), /שרה כהן \(1 מתוך 1\)/);
  await shot(page, 'b01-broadcast-teachers');
  const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#bc-wa-next')]);
  await pop.close();
  await page.waitForTimeout(500);
  assert.match(await page.locator('#bc-wa-next').textContent(), /נפתח לכולם/);
  assert.match(await page.locator('#bc-list tr', { hasText: 'שרה כהן' }).textContent(), /נפתח ✓/);
});

await step('תלמידים של מורה: בוחרים את שרה → 3 תלמידים; מורידים אחד → 2; "הבא בתור" מתחיל מהראשון ומתקדם', async () => {
  await page.selectOption('#bc-aud', 'ofTeacher');
  assert.ok(!(await page.locator('#bc-teacher').evaluate(e => e.closest('label').hidden)));
  assert.match(await page.locator('#bc-list').textContent(), /בוחרים מורה/);
  await page.selectOption('#bc-teacher', 'sara.cohen@ort.org.il');
  await page.waitForSelector('#bc-list tbody tr');
  assert.equal(await rows(page).count(), 3);
  await page.locator('#bc-list tr', { hasText: 'אריאל כהן' }).locator('input[type=checkbox]').uncheck();
  assert.match(await countsText(page), /2 נמענים/);
  assert.match(await countsText(page), /1 הורדו/);
  assert.ok(!/null/.test(await countsText(page)), 'בלי "null" כשאין חסרי טלפון');
  const first = await page.locator('#bc-wa-next').textContent();
  assert.match(first, /\(1 מתוך 2\)/);
  const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#bc-wa-next')]);
  await pop.close();
  await page.waitForTimeout(500);
  assert.match(await page.locator('#bc-wa-next').textContent(), /\(2 מתוך 2\)/);
  await shot(page, 'b02-broadcast-teacher-students');
});

await step('העתקת המספרים, קובץ אנשי קשר (vCard), Gmail בעותק מוסתר', async () => {
  await page.click('#bc-copy-phones');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(clip.split('\n').length, 2);
  assert.ok(!clip.includes('0542222222'), 'מי שהורד לא מועתק');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bc-vcf')]);
  assert.equal(dl.suggestedFilename(), 'dsviz-contacts.vcf');
  const vcf = readFileSync(await dl.path(), 'utf8');
  assert.equal((vcf.match(/BEGIN:VCARD/g) || []).length, 2);
  assert.match(vcf, /TEL;TYPE=CELL:\+972541111111/);
  const g = await page.locator('[data-gmail="0"]').getAttribute('href');
  const q = new URL(g).searchParams;
  assert.equal(q.get('bcc').split(',').length, 2);
  assert.equal(q.get('su'), 'עדכון');
  assert.equal(q.get('body'), 'שלום,\nיש גרסה חדשה של DSViz.', 'ב-Gmail {{שם}} נמחק');
  // בלי RESEND_API_KEY בשרת הבדיקה: שליחה מהשרת וניסיון — כבויים, עם הסבר
  assert.ok(await page.locator('#bc-mail-send').isDisabled());
  assert.ok(await page.locator('#bc-mail-test').isDisabled());
  assert.match(await page.locator('#bc-mail').textContent(), /RESEND_API_KEY/);
});

await step('כולם: מורים פעילים + כל התלמידים (תמר בלי טלפון); הבחירה נזכרת אחרי רענון', async () => {
  await page.selectOption('#bc-aud', 'all');
  assert.equal(await rows(page).count(), 6);
  assert.match(await countsText(page), /6 נמענים/);
  assert.match(await countsText(page), /4 עם טלפון/);
  await page.reload();
  await page.waitForSelector('#bc-list tbody tr');
  assert.equal(await page.locator('#bc-aud').inputValue(), 'all');
  assert.match(await page.locator('#bc-text').inputValue(), /יש גרסה חדשה/);
  await shot(page, 'b03-broadcast-all');
});

await step('טלפון: העמוד בלי גלילה לצד', async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'he-IL', isMobile: true, hasTouch: true });
  m.on('page', p => p.on('pageerror', e => errors.push(String(e))));
  const mp = await m.newPage();
  await mp.goto(BASE + '/admin#broadcast');
  await googlePopup(mp, '.gbtn', 'admin@test.dev', 'מנהל');
  await mp.waitForSelector('#bc-list tbody tr');
  const wide = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(wide <= 1, 'גלילה לצד: ' + wide);
  await shot(mp, 'b04-broadcast-phone');
  await m.close();
});

await step('אין שגיאות JS בדפים', async () => { assert.deepEqual(errors, []); });

await browser.close();
server.kill();
console.log(`\n${passed} שלבים עברו${process.exitCode ? ' — יש כישלונות' : ''}`);
process.exit(process.exitCode || 0);
