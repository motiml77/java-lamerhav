// בדיקה בדפדפן אמיתי (Playwright + Chromium) של הדפים: מסוף ההנהלה, הכניסה מתוך התוכנה, תשלום, הלוח של המורה.
// רץ מול אמולטור Firebase ושרת מקומי (tools/dev-server.mjs), עם נתוני דוגמה. צילומי מסך: SHOTS (ברירת מחדל test/shots).
//   cd test && npx firebase-tools@13.29.1 emulators:exec --config firebase.json --only firestore,auth --project demo-dsviz "node pages-e2e.mjs"
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../src/access/firestore.js';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const PORT = 8787, BASE = `http://127.0.0.1:${PORT}`;
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8181';
const SHOTS = process.env.SHOTS || join(here, 'shots');
mkdirSync(SHOTS, { recursive: true });
const store = db({ FIREBASE_PROJECT_ID: 'demo-dsviz', FIRESTORE_EMULATOR_HOST: FS });

await fetch(`http://${FS}/emulator/v1/projects/demo-dsviz/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`http://${AUTH}/emulator/v1/projects/demo-dsviz/accounts`, { method: 'DELETE' });
const server = spawn(process.execPath, [join(here, '../tools/dev-server.mjs')], { env: Object.assign({}, process.env, { PORT: String(PORT), ADMIN_EMAILS: 'motiml77@gmail.com' }), stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(res => server.stdout.on('data', d => { if (String(d).includes('dev server')) res(); }));

async function idToken(email, name) {
  const claims = { sub: 'uid-' + createHash('sha256').update(email).digest('hex').slice(0, 16), email, email_verified: true, name };
  const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=fake-api-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ postBody: 'id_token=' + encodeURIComponent(JSON.stringify(claims)) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true }),
  });
  return (await r.json()).idToken;
}
async function api(method, path, body, token) {
  const r = await fetch(BASE + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, token ? { authorization: 'Bearer ' + token } : {}), body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw new Error(path + ' ' + JSON.stringify(j));
  return j;
}
const mid = () => randomBytes(16).toString('hex');

// ------------------------------------------------------------------ נתוני דוגמה
const admin = await idToken('motiml77@gmail.com', 'Moti');
const T = [
  ['sara.cohen@ort.org.il', 'שרה כהן', 'אורט רחובות', 30, 30],
  ['yossi.m@gmail.com', 'יוסי מזרחי', 'מקיף ג׳ באר שבע', 25, 25],
  ['ronit.a@school.org.il', 'רונית אברהם', 'תיכון הדר', 30, 18],
  ['avi.shalom@gmail.com', 'אבי שלום', 'ישיבה תיכונית נחלים', 20, 0],
];
for (const [email, name, school, seats, used] of T) {
  await api('POST', '/v1/admin/teacher', { create: true, email, name, school, seats }, admin);
  const code = (await api('GET', '/v1/admin/teacher?email=' + email, null, admin)).teacher.code;
  for (let i = 1; i <= used; i++) {
    const lab = i <= 15 ? 'מעבדה 2' : 'מעבדה 3';
    await api('POST', '/v1/station/claim', { code, name: `${lab} · עמדה ${((i - 1) % 15) + 1}`, machine: mid() });
  }
}
await api('POST', '/v1/admin/teacher', { email: 'avi.shalom@gmail.com', active: false }, admin);
const ronitStations = await store.query('stations', { where: [['teacher', '==', 'ronit.a@school.org.il']] });
const old = new Date(Date.now() - 40 * 86400000).toISOString();
await store.merge('stations/' + ronitStations[0]._id, { name: 'ספרייה · מחשב 1', lastSeen: old });
await api('POST', '/v1/me/request', { kind: 'release', stationId: ronitStations[0]._id, note: 'המחשב הוחלף בחדש.' }, await idToken('ronit.a@school.org.il', 'רונית אברהם'));
await api('POST', '/v1/me/request', { kind: 'teacher', school: 'תיכון עירוני ד׳, תל אביב', phone: '0501234567', computers: 28 }, await idToken('david.levi@gmail.com', 'דוד לוי'));
await api('POST', '/v1/admin/settings', { studentsFree: false, price: 60, accessUntil: '2027-08-31', packages: [{ seats: 10, price: 300 }, { seats: 20, price: 550 }, { seats: 30, price: 750 }] }, admin);
for (const [email, name] of [['noa.k@gmail.com', 'נועה כץ'], ['tamar.r@gmail.com', 'תמר רוזן'], ['michael.d@gmail.com', 'מיכאל דהן']]) {
  const tok = await idToken(email, name);
  await api('GET', '/v1/me', null, tok);
  await store.merge('students/' + email, { email, name, lastSignIn: new Date().toISOString() });
  const s = await api('POST', '/v1/pay/start', {}, tok);
  await api('POST', '/v1/pay/notify/demo', { id: s.id, status: 'paid', amount: 60, payer: { name, phone: '05' + String(Math.floor(2e7 + Math.random() * 7e7)), email } });
  if (email.startsWith('michael')) await api('POST', '/v1/pay/notify/demo', { id: s.id, status: 'refunded' });
}
await api('POST', '/v1/admin/student', { emails: ['itay.sh@gmail.com', 'shira.b@gmail.com'], until: '2027-08-31', note: 'הסכם עם תיכון הדר' }, admin);
await store.merge('students/itay.sh@gmail.com', { name: 'איתי שמעוני' });
await store.merge('students/shira.b@gmail.com', { name: 'שירה ברק' });
console.log('נתוני דוגמה מוכנים');

// ------------------------------------------------------------------ דפדפן
// דרך proxy (אם יש): Google Fonts ו-Firebase JS — אבל השרת המקומי והאמולטור (127.0.0.1) בלי proxy
const browser = await chromium.launch(process.env.HTTPS_PROXY ? { args: ['--proxy-server=' + process.env.HTTPS_PROXY, '--proxy-bypass-list=<loopback>;127.0.0.1;localhost'] } : {});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'he-IL', ignoreHTTPSErrors: true });
const errors = [];
ctx.on('page', p => p.on('pageerror', e => errors.push(String(e))));
let passed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('✓ ' + name); } catch (e) { console.error('✗ ' + name); console.error(e); process.exitCode = 1; }
}

/** החלון של Google — באמולטור: "Add new account" (או חשבון שכבר נוסף), מייל, שם */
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

// הלקוח האמיתי של DSViz (Account.java, אותו קוד של Eclipse / IntelliJ) — במקום fakeApp המדומה
function realApp(role, dir) {
  const proc = spawn(process.env.ACC_JAVA || 'java', ['-Dstdout.encoding=UTF-8', '-cp', process.env.ACC_CLASSES || '/tmp/acc-cls', 'il.lamerhav.dsviz.TeacherSignIn', BASE, dir, role], { stdio: ['ignore', 'pipe', 'inherit'] });
  let buf = '';
  const waiters = [];
  proc.stdout.on('data', d => { buf += d; waiters.splice(0).forEach(w => w()); });
  const find = re => new Promise((ok, bad) => {
    const t = setTimeout(() => bad(new Error('הלקוח לא ענה: ' + buf)), 90000);
    const tick = () => { const m = re.exec(buf); if (m) { clearTimeout(t); ok(m[1]); } else waiters.push(tick); };
    tick();
  });
  return { url: () => find(/^URL (\S+)/m), result: () => find(/^RESULT (\S+)/m), kill: () => proc.kill() };
}
/** הלקוח האמיתי במצב check / offline / signout — תהליך חדש באותה תיקייה (כמו הפעלה מחדש של DSViz). מחזיר את כל הפלט */
function realAppRun(mode, dir) {
  return new Promise((ok, bad) => {
    const proc = spawn(process.env.ACC_JAVA || 'java', ['-Dstdout.encoding=UTF-8', '-cp', process.env.ACC_CLASSES || '/tmp/acc-cls', 'il.lamerhav.dsviz.TeacherSignIn', BASE, dir, mode], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    proc.stdout.on('data', d => { out += d; });
    const t = setTimeout(() => { proc.kill(); bad(new Error('הלקוח לא סיים: ' + out)); }, 60000);
    proc.on('exit', () => { clearTimeout(t); ok(out); });
  });
}
const shot = (page, name) => page.screenshot({ path: join(SHOTS, name + '.png') });

/** טופס ההרשמה של תלמיד (register.js): שם מלא, טלפון, ו"עצמאי" או קוד מורה; שולח */
async function fillRegister(page, { name, phone, code } = {}) {
  await page.waitForSelector('#reg-name');
  if (name !== undefined) await page.fill('#reg-name', name);
  if (phone !== undefined) await page.fill('#reg-phone', phone);
  if (code !== undefined) {
    await page.check('#reg-mode-teacher');
    await page.fill('#reg-code', code);
  } else if (await page.locator('#reg-mode-independent').count()) await page.check('#reg-mode-independent');
  await page.click('form button[type=submit]');
}
const emailMark = email => createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 10);

const page = await ctx.newPage();
await step('מסוף ההנהלה: כניסה עם Google → סקירה עם המספרים, "דורש טיפול" ופעילות', async () => {
  await page.goto(BASE + '/admin');
  await page.waitForSelector('.gbtn');
  await shot(page, '00-admin-signin');
  await googlePopup(page, '.gbtn', 'motiml77@gmail.com', 'Moti');
  await page.waitForSelector('.kpis');
  const text = await page.textContent('.kpis');
  assert.match(text, /3/);
  assert.match(text, /73/);
  assert.match(await page.textContent('#content'), /דורש טיפול/);
  assert.equal(await page.locator('.req').count() >= 4, true);
  await shot(page, '01-admin-overview');
});

await step('מורים ועמדות: רשימה, לחיצה על מורה → מכסה, קוד ומחשבים; +10 ושמירה', async () => {
  await page.click('.nav a[href="#teachers"]');
  await page.waitForSelector('table.t tbody tr.click');
  assert.equal(await page.locator('table.t tbody tr.click').count(), 4);
  await page.click('text=רונית אברהם');
  await page.waitForSelector('.drawer');
  await page.waitForSelector('.item.stale');
  await shot(page, '02-admin-teacher');
  await page.click('.drawer button:has-text("+10")');
  assert.match(await page.textContent('.drawer .note'), /30 ← 40/);
  await page.click('.drawer button:has-text("שמירה")');
  await page.waitForSelector('.toast:has-text("40")');
  const t = await api('GET', '/v1/admin/teacher?email=ronit.a@school.org.il', null, admin);
  assert.equal(t.teacher.seats, 40);
});

await step('הוספת מורה מהטופס', async () => {
  await page.click('button:has-text("הוספת מורה")');
  await page.fill('#tf-e', 'new.teacher@gmail.com');
  await page.fill('#tf-n', 'מורה חדש');
  await page.fill('#tf-s', 'תיכון בדיקה');
  await page.fill('#tf-c', '12');
  await shot(page, '03-admin-add-teacher');
  await page.click('dialog button:has-text("הוספה")');
  await page.waitForSelector('.drawer h2:has-text("מורה חדש")');
  assert.equal((await api('GET', '/v1/admin/teacher?email=new.teacher@gmail.com', null, admin)).teacher.seats, 12);
});

await step('בקשות: הרשאת מורה (עם מספר עמדות) ושחרור מחשב', async () => {
  await page.click('.nav a[href="#requests"]');
  await page.waitForSelector('article.req');
  await shot(page, '04-admin-requests');
  const david = page.locator('article.req', { hasText: 'דוד לוי' });
  await david.locator('input').fill('5');
  await david.locator('button:has-text("הגדרה כמורה")').click();
  await page.waitForSelector('.toast:has-text("הוגדר כמורה")');
  const ronit = page.locator('article.req', { hasText: 'רונית' });
  await ronit.locator('button:has-text("שחרור המחשב")').click();
  await page.waitForSelector('.toast:has-text("שוחרר")');
  assert.equal((await api('GET', '/v1/admin/teacher?email=david.levi@gmail.com', null, admin)).teacher.seats, 5);
  assert.equal((await api('GET', '/v1/admin/teacher?email=ronit.a@school.org.il', null, admin)).teacher.used, 17);
});

await step('תלמידים: רשימה, פרטים, הענקה ידנית; תשלומים', async () => {
  await page.click('.nav a[href="#students"]');
  await page.waitForSelector('table.t tbody tr');
  await shot(page, '05-admin-students');
  await page.fill('#g-e', 'gift1@gmail.com\ngift2@gmail.com');
  await page.fill('#g-n', 'מלגה');
  await page.click('aside button:has-text("הענקת גישה")');
  await page.waitForSelector('.toast:has-text("2 תלמידים")');
  await page.click('tr:has-text("noa.k@gmail.com") button:has-text("פרטים")');
  await page.waitForSelector('dialog h2:has-text("נועה כץ")');
  await shot(page, '06-admin-student');
  await page.keyboard.press('Escape');
  await page.click('button[role=tab]:has-text("תשלומים")');
  await page.waitForSelector('th:has-text("אסמכתה")');
  assert.match(await page.textContent('#content'), /הוחזר/);
  assert.match(await page.textContent('#content'), /05\d{8}/, 'טלפון המשלם מוצג');
  await shot(page, '07-admin-payments');
});

await step('הגדרות: המתג של Gemini נשמר; יומן הפעולות', async () => {
  await page.click('.nav a[href="#settings"]');
  await page.waitForSelector('#s-gem', { state: 'attached' });
  await shot(page, '08-admin-settings');
  await page.click('label.switch[for="s-gem"]');
  await page.fill('#s-monthlyStudent', '25');
  await page.click('button:has-text("שמירת השינויים")');
  await page.click('dialog button:has-text("הדלקה")');
  await page.waitForSelector('.toast:has-text("נשמר")');
  const s = await api('GET', '/v1/admin/settings', null, admin);
  assert.equal(s.settings.requireLoginForGemini, true);
  assert.equal(s.settings.monthlyStudent, 25);
  await api('POST', '/v1/admin/settings', { requireLoginForGemini: false }, admin);
  await page.click('.nav a[href="#log"]');
  await page.waitForSelector('.feed li');
  assert.match(await page.textContent('#content'), /מכסה 30 ← 40/);
  await shot(page, '09-admin-log');
});

await step('סדר לפי זמן: יומן, פעילות אחרונה, המחשבים של מורה, כניסה אחרונה — ונזכר', async () => {
  const sorted = (t, dir) => t.length > 2 && t.every((x, i) => i === 0 || (dir === 'asc' ? t[i - 1] <= x : t[i - 1] >= x));
  const attr = (sel, a) => page.$$eval(sel, (els, a) => els.map(e => e.getAttribute(a)), a);
  // יומן הפעולות (פתוח מהשלב הקודם): ברירת מחדל — החדש קודם
  assert.ok(sorted(await attr('.feed time', 'datetime'), 'desc'), 'יומן: החדש קודם');
  await page.click('.titlebar .order button:has-text("הישן קודם")');
  await page.waitForFunction(() => { const t = [...document.querySelectorAll('.feed time')].map(e => e.getAttribute('datetime')); return t.length > 2 && t[0] < t[t.length - 1]; });
  assert.ok(sorted(await attr('.feed time', 'datetime'), 'asc'), 'יומן: הישן קודם');
  await shot(page, '10-admin-log-oldest');
  await page.click('.nav a[href="#overview"]');
  await page.waitForSelector('.kpis');
  await page.click('.nav a[href="#log"]');
  await page.waitForSelector('.titlebar .order button[aria-pressed="true"]:has-text("הישן קודם")');
  assert.ok(sorted(await attr('.feed time', 'datetime'), 'asc'), 'הבחירה נזכרת');
  await page.click('.titlebar .order button:has-text("החדש קודם")');
  await page.waitForFunction(() => { const t = [...document.querySelectorAll('.feed time')].map(e => e.getAttribute('datetime')); return t.length > 2 && t[0] > t[t.length - 1]; });
  // פעילות אחרונה בסקירה
  await page.click('.nav a[href="#overview"]');
  await page.waitForSelector('.card .order');
  assert.ok(sorted(await attr('.feed time', 'datetime'), 'desc'));
  await page.click('.card .order button:has-text("הישן קודם")');
  assert.ok(sorted(await attr('.feed time', 'datetime'), 'asc'), 'סקירה: הישן קודם');
  await shot(page, '11-admin-overview-oldest');
  // המחשבים של מורה: לפי פעילות אחרונה / מועד החיבור, בשני הכיוונים
  await page.click('.nav a[href="#teachers"]');
  await page.click('text=רונית אברהם');
  await page.waitForSelector('.drawer .order');
  assert.ok(sorted(await attr('.drawer .item[data-seen]', 'data-seen'), 'desc'), 'מחשבים: פעילים לאחרונה קודם');
  await page.click('.drawer .order button:has-text("הישן קודם")');
  assert.ok(sorted(await attr('.drawer .item[data-seen]', 'data-seen'), 'asc'));
  await page.selectOption('.drawer select', 'claimedAt');
  assert.ok(sorted(await attr('.drawer .item[data-claimed]', 'data-claimed'), 'asc'), 'מחשבים: לפי מועד החיבור');
  await page.click('.drawer .order button:has-text("החדש קודם")');
  assert.ok(sorted(await attr('.drawer .item[data-claimed]', 'data-claimed'), 'desc'));
  await shot(page, '12-admin-stations-sorted');
  // טבלת המורים: כותרת "כניסה אחרונה" ממיינת
  await page.click('th button.thsort:has-text("כניסה אחרונה")');
  await page.waitForSelector('th[aria-sort="descending"]');
  await page.click('th button.thsort:has-text("כניסה אחרונה")');
  await page.waitForSelector('th[aria-sort="ascending"]');
  await page.click('th button.thsort:has-text("כניסה אחרונה")');
  await page.waitForSelector('th[aria-sort="none"]');
  await page.click('.nav a[href="#overview"]');
  await page.waitForSelector('.card .order');
});

await step('חיפוש: קוד מורה / שם מחשב / תלמיד', async () => {
  await page.click('.search input');
  await page.fill('.search input', 'נועה');
  await page.waitForSelector('.results button:has-text("נועה כץ")');
  await page.fill('.search input', 'ספרייה');
  await page.waitForSelector('.results', { state: 'visible' });
  await page.keyboard.press('Escape');
});

/** "התוסף": שרת קטן ב-127.0.0.1 שמקבל את הקוד, מממש אותו עם ה-verifier ומפנה לדף /welcome לפי המצב */
function fakeApp(role) {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(16).toString('base64url');
  const machine = mid();
  let got = null;
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname !== '/done' || u.searchParams.get('state') !== state) { res.writeHead(400); return res.end(); }
    got = await api('POST', '/v1/auth/redeem', { code: u.searchParams.get('code'), verifier, machine, machineName: 'המחשב של הבדיקה', client: 'e2e' });
    res.writeHead(302, { location: `${BASE}/welcome?r=${got.status}&role=${role}` });
    res.end();
  });
  return new Promise(res => srv.listen(0, '127.0.0.1', () => res({ port: srv.address().port, state, challenge, machine, result: () => got, close: () => srv.close() })));
}

const student = await ctx.newPage();
await step('הגרסה הרגילה (בלי מרכז הבקרה): תלמיד נכנס → בלי הרשמה, ישר חזרה לתוכנה — בדיוק כמו בשרת של היום', async () => {
  const appSrv = await fakeApp('student');
  const p = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, locale: 'he-IL', ignoreHTTPSErrors: true }).then(c => c.newPage());
  p.on('pageerror', e => errors.push(String(e)));
  await p.goto(`${BASE}/signin?role=student&port=${appSrv.port}&state=${appSrv.state}&challenge=${appSrv.challenge}`);
  await p.waitForSelector('.gbtn');
  assert.doesNotMatch(await p.textContent('main'), /שם מלא וטלפון/, 'בגרסה הרגילה לא מבקשים להירשם');
  await googlePopup(p, '.gbtn', 'regular.pupil@gmail.com', 'תלמיד רגיל');
  await p.waitForURL(/\/welcome\?r=pay/);
  assert.equal(await p.locator('#reg-name').count(), 0);
  assert.equal(appSrv.result().status, 'pay', 'בלי תשלום / הענקה — סגור, כמו היום');
  const st = await store.get('students/regular.pupil@gmail.com');
  assert.ok(st && !st.fullName && !st.classroom, 'לא נרשם, ולא סומן כמשתמש במרכז הבקרה');
  appSrv.close();
});

await step('תלמיד מתוך התוכנה: /signin → Google → חזרה לתוכנה → "צריך לשלם" → תשלום → המאגר פתוח', async () => {
  const appSrv = await fakeApp('student');
  // הגרסה עם מרכז הבקרה פותחת את הכניסה עם classroom=1 — ואז תלמיד חדש נרשם לפני החזרה לתוכנה
  await student.goto(`${BASE}/signin?role=student&port=${appSrv.port}&state=${appSrv.state}&challenge=${appSrv.challenge}&classroom=1`);
  await student.waitForSelector('.gbtn');
  await shot(student, '10-signin-student');
  await googlePopup(student, '.gbtn', 'pupil.new@gmail.com', 'תלמיד חדש');
  // פעם ראשונה: ההרשמה (שם מלא, טלפון, עצמאי / קוד מורה) — לפני שחוזרים לתוכנה
  await student.waitForSelector('#reg-name');
  assert.equal(await student.inputValue('#reg-name'), 'תלמיד חדש', 'השם מ-Google מוצע כשהוא נראה כמו שם מלא');
  assert.equal(appSrv.result(), null, 'עוד לא חזרנו לתוכנה');
  await shot(student, '10b-signin-register');
  await student.click('form button[type=submit]');
  await student.waitForSelector('.warn-box:not([hidden])');
  assert.match(await student.textContent('.warn-box'), /נייד תקני/);
  await student.fill('#reg-phone', '03-5551234');
  await student.click('form button[type=submit]');
  assert.match(await student.textContent('.warn-box'), /נייד תקני/);
  await student.fill('#reg-phone', '050-765 4321');
  await student.click('form button[type=submit]');
  assert.match(await student.textContent('.warn-box'), /בוחרים/);
  await shot(student, '10c-signin-register-error');
  await fillRegister(student, { name: 'נועם  בר-לב' });
  await student.waitForURL(/\/welcome\?r=pay/);
  const reg = await store.get('students/pupil.new@gmail.com');
  assert.equal(reg.fullName, 'נועם בר-לב');
  assert.equal(reg.phone, '0507654321');
  assert.equal(reg.mode, 'independent');
  await student.waitForSelector('.price');
  assert.equal(appSrv.result().status, 'pay');
  assert.match(appSrv.result().token, /^u\./);
  await shot(student, '11-student-pay');
  await student.click('button:has-text("מעבר לתשלום מאובטח")');
  await student.waitForURL(/\/pay\/demo/);
  await student.click('#pay');
  await student.waitForSelector('h1:has-text("המאגר פתוח")', { timeout: 20000 });
  await shot(student, '12-student-open');
  const check = await api('POST', '/v1/access/check', { token: appSrv.result().token, machine: appSrv.machine });
  assert.equal(check.status, 'ok');
  appSrv.close();
});

const teacher = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'he-IL', ignoreHTTPSErrors: true }).then(c => c.newPage());
await step('מורה מתוך התוכנה: כניסה → הצלחה; הלוח של המורה בדפדפן (קריאה בלבד + בקשה מההנהלה)', async () => {
  const appSrv = await fakeApp('teacher');
  await teacher.goto(`${BASE}/signin?role=teacher&port=${appSrv.port}&state=${appSrv.state}&challenge=${appSrv.challenge}`);
  await shot(teacher, '13-signin-teacher');
  await googlePopup(teacher, '.gbtn', 'sara.cohen@ort.org.il', 'שרה כהן');
  await teacher.waitForURL(/\/welcome\?r=ok&role=teacher/);
  assert.equal(appSrv.result().status, 'ok');
  assert.equal(appSrv.result().teacher.seats, 30);
  // הגרסה הרגילה (המורה לא השתמש בגרסה עם מרכז הבקרה): הלוח של המורה כמו היום — הקוד, העמדות, החבילות
  await teacher.click('a:has-text("ללוח המורה")');
  await teacher.waitForSelector('.codebox');
  assert.equal(await teacher.locator('.con-tab').count(), 0, 'בלי עמדת הניהול החדשה (console-e2e.mjs בודק אותה)');
  assert.equal(await teacher.locator('button:has-text("שחרור")').count(), 0, 'למורה אין כפתור שחרור');
  await shot(teacher, '14-teacher-panel');
  await shot(teacher, '15-teacher-packages');
  await teacher.click('.pack:has-text("20") button');
  await teacher.waitForURL(/\/pay\/demo/);
  await teacher.fill('#ph', '052-7654321');
  await teacher.click('#pay');
  await teacher.waitForSelector('.toast:has-text("נוספו 20 עמדות")', { timeout: 30000 });
  await teacher.waitForSelector('text=מתוך 50 בשימוש');
  const pay = (await api('GET', '/v1/admin/payments', null, admin)).payments.find(p => p.kind === 'seats');
  assert.deepEqual([pay.seats, pay.amount, pay.payerPhone], [20, 550, '052-7654321']);
  appSrv.close();
});

await step('חשבון שעוד לא מורה: כניסה → בקשת הרשאה מהדפדפן', async () => {
  const p = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'he-IL', ignoreHTTPSErrors: true }).then(c => c.newPage());
  const appSrv = await fakeApp('teacher');
  await p.goto(`${BASE}/signin?role=teacher&port=${appSrv.port}&state=${appSrv.state}&challenge=${appSrv.challenge}`);
  await googlePopup(p, '.gbtn', 'someone.new@gmail.com', 'מורה מבקש');
  await p.waitForURL(/r=not-teacher/);
  await p.fill('#school', 'תיכון חדש, חיפה');
  await p.fill('#phone', '12345');   // לא תקין — לא נשלח
  await p.click('button:has-text("שליחת בקשה להנהלה")');
  await p.waitForSelector('.toast:has-text("10 ספרות")');
  assert.ok(!(await api('GET', '/v1/admin/requests', null, admin)).requests.some(r => r.email === 'someone.new@gmail.com'));
  await p.fill('#phone', '050-765 4321');
  await shot(p, '16-not-teacher');
  await p.click('button:has-text("שליחת בקשה להנהלה")');
  await p.waitForSelector('h1:has-text("הבקשה נשלחה")');
  const reqs = await api('GET', '/v1/admin/requests', null, admin);
  assert.ok(reqs.requests.some(r => r.email === 'someone.new@gmail.com' && r.kind === 'teacher' && r.phone === '0507654321'));
  appSrv.close();
});

await step('התראות במסוף: תלמיד חדש ובקשת הרשאה → עיגול אדום על הפעמון; פתיחה מציגה אותן ומנקה; לחיצה עוברת לעמוד', async () => {
  // דפדפן נפרד, מחובר כמנהל (הדף page עבר בינתיים לחשבונות אחרים)
  const page = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'he-IL', ignoreHTTPSErrors: true }).then(c => c.newPage());
  await page.goto(BASE + '/admin');
  await googlePopup(page, '.gbtn', 'motiml77@gmail.com', 'Moti');
  await page.waitForSelector('.kpis');
  await page.waitForSelector('.bell-dot:not([hidden])');
  const n = +(await page.textContent('.bell-dot'));
  assert.ok(n >= 2, 'עיגול אדום עם ' + n);
  assert.match(await page.title(), new RegExp('^\\(' + n + '\\) '));
  await shot(page, '17-admin-bell');
  await page.click('#bell');
  await page.waitForSelector('.alert-item.new');
  const t = await page.textContent('.alerts');
  assert.match(t, /תלמיד חדש הצטרף/);
  assert.match(t, /בקשה חדשה להרשאת מורה/);
  assert.match(t, /someone\.new@gmail\.com/);
  await shot(page, '18-admin-bell-open');
  await page.waitForSelector('.bell-dot[hidden]', { state: 'attached' });
  await page.click('.alert-item:has-text("בקשה חדשה להרשאת מורה")');
  await page.waitForURL(/#requests$/);
  assert.equal(await page.isVisible('.alerts'), false);
  assert.equal((await api('GET', '/v1/admin/alerts', null, admin)).unseen, 0);
});

await step('הרשמת מורה דרך הלקוח האמיתי של DSViz: כניסה → בקשה עם טלפון → אישור → כניסה חוזרת', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'realapp-'));
  const p = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'he-IL', ignoreHTTPSErrors: true }).then(c => c.newPage());
  const first = realApp('teacher', dir);
  await p.goto(await first.url());
  await googlePopup(p, '.gbtn', 'real.app.teacher@gmail.com', 'מורה מהתוכנה');
  await p.waitForURL(/r=not-teacher/);
  assert.equal(await first.result(), 'not-teacher', 'הלקוח קיבל: החשבון עוד לא מורה');
  await p.fill('#school', 'ישיבת בדיקה');
  await p.fill('#phone', '050-111');   // לא תקין
  await p.click('button:has-text("שליחת בקשה להנהלה")');
  await p.waitForSelector('.toast:has-text("10 ספרות")');
  await p.fill('#phone', '054-3219876');
  await p.click('button:has-text("שליחת בקשה להנהלה")');
  await p.waitForSelector('h1:has-text("הבקשה נשלחה")');
  const req = (await api('GET', '/v1/admin/requests', null, admin)).requests.find(r => r.email === 'real.app.teacher@gmail.com');
  assert.equal(req.phone, '0543219876');
  await api('POST', '/v1/admin/request', { id: req.id, decision: 'approve', seats: 3 }, admin);
  const second = realApp('teacher', dir);
  await p.goto(await second.url());
  await googlePopup(p, '.gbtn', 'real.app.teacher@gmail.com', 'מורה מהתוכנה');
  assert.equal(await second.result(), 'ok', 'אחרי האישור הלקוח נכנס כמורה');
  const row = (await api('GET', '/v1/admin/teachers', null, admin)).teachers.find(t => t.email === 'real.app.teacher@gmail.com');
  assert.deepEqual([row.phone, row.seats, row.sends.limit], ['0543219876', 3, 12], 'הטלפון בהנהלה, 3 עמדות, מנה 4×3');
});

await step('הלקוח האמיתי, כל הדרך: תלמיד נכנס בדפדפן → הפעלה מחדש: עדיין מחובר → בלי אינטרנט: עדיין מחובר → עם אינטרנט: נבדק → התנתקות → מסך הכניסה', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'realapp-life-'));
  await api('POST', '/v1/admin/student', { emails: ['life.pupil@gmail.com'], until: '2027-08-31' }, admin);
  const p = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'he-IL', ignoreHTTPSErrors: true }).then(c => c.newPage());
  const app = realApp('student', dir);
  const url = await app.url();
  assert.match(url, /^http:\/\/127\.0\.0\.1:8787\/signin\?role=student&port=\d+&state=[\w-]{22}&challenge=[\w-]{43}&classroom=1$/, 'כתובת הכניסה: בלי סודות (רק state ו-challenge), ו-classroom=1 — הגרסה עם מרכז הבקרה');
  await p.goto(url);
  await googlePopup(p, '.gbtn', 'life.pupil@gmail.com', 'תלמידה בדיקה');
  await fillRegister(p, { phone: '054-1112233' });   // פעם ראשונה: ההרשמה בדפדפן, ורק אחריה חוזרים לתוכנה
  await p.waitForURL(/\/welcome\?r=ok&role=student/);
  assert.equal(await app.result(), 'ok');
  const hist = await p.evaluate(() => location.href);
  assert.ok(!/token|pass=|u\./.test(hist), 'אין כרטיס בכתובת: ' + hist);
  let out = await realAppRun('check', dir);
  assert.match(out, /^ACCESS student$/m, 'הפעלה מחדש — עדיין מחובר: ' + out);
  assert.match(out, /^REFRESH ok$/m);
  out = await realAppRun('offline', dir);
  assert.match(out, /^ACCESS student\nREFRESH offline\nACCESS student$/m, 'בלי אינטרנט — עדיין מחובר: ' + out);
  out = await realAppRun('signout', dir);
  assert.match(out, /^SIGNOUT ok\nACCESS none$/m, 'התנתקות: ' + out);
  out = await realAppRun('check', dir);
  assert.match(out, /^ACCESS none$/m, 'אחרי התנתקות והפעלה מחדש — לא מחובר: ' + out);
  const sessions = await store.query('sessions', { where: [['email', '==', 'life.pupil@gmail.com']] });
  assert.ok(sessions.length === 1 && sessions[0].revoked === true && sessions[0].revokedBy === 'logout', 'הכרטיס בוטל בשרת');
});

const newCtx = () => browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, locale: 'he-IL', ignoreHTTPSErrors: true });
/** כניסה של תלמיד "מהתוכנה" בלי הדף (כמו תלמיד שהתחבר לפני שהייתה הרשמה): כרטיס אמיתי, בלי שם מלא וטלפון */
async function oldSession(email, name) {
  const verifier = randomBytes(32).toString('base64url');
  const ex = await api('POST', '/v1/auth/exchange', { idToken: await idToken(email, name), role: 'student', challenge: createHash('sha256').update(verifier).digest('base64url') });
  const machine = mid();
  const r = await api('POST', '/v1/auth/redeem', { code: ex.code, verifier, machine, machineName: 'מחשב ישן', client: 'e2e' });
  return { token: r.token, machine, status: r.status };
}
const checkNew = s => api('POST', '/v1/access/check', { token: s.token, machine: s.machine, caps: ['register'] });

await step('הרשמה עם קוד מורה (בחינם): קוד שגוי → הסבר; קוד נכון → חוזרים לתוכנה משויכים, והמורה רואה את השם המלא', async () => {
  await api('POST', '/v1/admin/settings', { studentsFree: true }, admin);
  const code = (await api('GET', '/v1/admin/teacher?email=sara.cohen@ort.org.il', null, admin)).teacher.code;
  const p = await newCtx().then(c => c.newPage());
  p.on('pageerror', e => errors.push(String(e)));
  const appSrv = await fakeApp('student');
  // הגרסה עם מרכז הבקרה פותחת את הכניסה עם classroom=1 (Account.signIn) — רק אז הדף מבקש להירשם
  await p.goto(`${BASE}/signin?role=student&port=${appSrv.port}&state=${appSrv.state}&challenge=${appSrv.challenge}&classroom=1`);
  assert.match(await p.textContent('main'), /ההרשמה בחינם/);
  await googlePopup(p, '.gbtn', 'pupil.join@gmail.com', 'gamer_2011');
  await p.waitForSelector('#reg-name');
  assert.equal(await p.inputValue('#reg-name'), '', 'כינוי מ-Google (לא שם מלא) לא מוצע');
  assert.match(await p.textContent('main'), /בחינם/);
  await fillRegister(p, { name: 'יעל אברהם', phone: '0521234567', code: 'ZZZZ' });
  await p.waitForSelector('.warn-box:not([hidden])');
  assert.match(await p.textContent('.warn-box'), /הקוד לא נכון/);
  assert.equal(appSrv.result(), null, 'קוד שגוי — לא חוזרים לתוכנה');
  await shot(p, '19-register-bad-code');
  await p.fill('#reg-code', code.toLowerCase());
  await p.click('form button[type=submit]');
  await p.waitForURL(/\/welcome\?r=ok&role=student/);
  await p.waitForSelector('h1:has-text("המאגר פתוח")');
  assert.match(await p.textContent('main'), /המורה שלך: שרה כהן/);
  await shot(p, '20-register-joined');
  assert.equal(appSrv.result().status, 'ok');
  assert.deepEqual(appSrv.result().student, { mode: 'teacher', teacher: { name: 'שרה כהן', school: 'אורט רחובות', email: 'sara.cohen@ort.org.il' }, registered: true, fullName: 'יעל אברהם' });
  const row = (await api('GET', '/v1/me/console', null, await idToken('sara.cohen@ort.org.il', 'שרה כהן'))).students.find(x => x.email === 'pupil.join@gmail.com');
  assert.equal(row.name, 'יעל אברהם');
  appSrv.close();
  // "החשבון שלי": הפרטים, ועדכון הטלפון
  await p.goto(BASE + '/account');
  await p.waitForSelector('h2:has-text("הפרטים שלי")');
  assert.match(await p.textContent('main'), /יעל אברהם/);
  assert.match(await p.textContent('main'), /052-1234567/);
  await shot(p, '21-account-student');
  await p.click('section:has(h2:has-text("הפרטים שלי")) button:has-text("עדכון")');
  await p.fill('#reg-phone', '052-0000001');
  await p.click('form button[type=submit]');
  await p.waitForSelector('text=052-0000001');
  assert.equal((await store.get('students/pupil.join@gmail.com')).phone, '0520000001');
});

await step('תלמיד שכבר מחובר בתוכנה ועוד לא נרשם: לקוח חדש מקבל register → ‎/welcome?r=register‎ → הטופס → המאגר נפתח', async () => {
  const s = await oldSession('old.pupil@gmail.com', 'דני');
  assert.equal(s.status, 'ok', 'לקוח רגיל — כמו בשרת של היום: התלמידים בחינם, בלי הרשמה');
  assert.equal((await checkNew(s)).status, 'register');
  const p = await newCtx().then(c => c.newPage());
  p.on('pageerror', e => errors.push(String(e)));
  await p.goto(`${BASE}/welcome?r=register&role=student&u=${emailMark('old.pupil@gmail.com')}`);
  await googlePopup(p, '.gbtn', 'old.pupil@gmail.com', 'דני');
  await p.waitForSelector('h1:has-text("השלמת ההרשמה")');
  await shot(p, '22-welcome-register');
  await fillRegister(p, { name: 'דני רוזנברג', phone: '0539998877' });
  await p.waitForSelector('h1:has-text("ההרשמה הושלמה")');
  await shot(p, '23-welcome-registered');
  const after = await checkNew(s);
  assert.equal(after.status, 'ok');
  assert.ok(after.pass, 'אישור חתום — המאגר נפתח בתוכנה');
  assert.equal(after.student.fullName, 'דני רוזנברג');
  // פתיחה חוזרת של הדף — כבר רשום
  await p.goto(`${BASE}/welcome?r=register&role=student&u=${emailMark('old.pupil@gmail.com')}`);
  await p.waitForSelector('h1:has-text("ההרשמה הושלמה")');
});

await step('חשבון אחר בדפדפן: הדף לא נותן להירשם / לשלם בשביל חשבון שלא מחובר בתוכנה', async () => {
  const s = await oldSession('right.one@gmail.com', 'רון');
  const p = await newCtx().then(c => c.newPage());
  p.on('pageerror', e => errors.push(String(e)));
  await p.goto(BASE + '/account');
  await googlePopup(p, '.gbtn', 'other.kid@gmail.com', 'אח קטן');
  await p.waitForSelector('h1:has-text("החשבון שלי")');
  await p.goto(`${BASE}/welcome?r=register&role=student&u=${emailMark('right.one@gmail.com')}`);
  await p.waitForSelector('h1:has-text("בדפדפן מחובר חשבון אחר")');
  assert.match(await p.textContent('main'), /other\.kid@gmail\.com/);
  await shot(p, '24-welcome-other-account');
  await googlePopup(p, '.gbtn', 'right.one@gmail.com', 'רון');
  await p.waitForSelector('h1:has-text("השלמת ההרשמה")');
  await fillRegister(p, { name: 'רון שגיא', phone: '0587776655' });
  await p.waitForSelector('h1:has-text("ההרשמה הושלמה")');
  assert.equal((await checkNew(s)).status, 'ok');
  assert.equal((await store.get('students/other.kid@gmail.com') || {}).fullName, undefined, 'החשבון האחר לא נרשם בטעות');
});

await step('מעבר לתשלום: תלמיד רשום שכבר מחובר מקבל pay; דף התשלום פותח לו, והלקוח מקבל ok', async () => {
  const s = await oldSession('pay.later@gmail.com', 'מאיה');
  const tok = await idToken('pay.later@gmail.com', 'מאיה');
  await api('POST', '/v1/student/register', { fullName: 'מאיה גולן', phone: '0501112222' }, tok);
  assert.equal((await checkNew(s)).status, 'ok');
  await api('POST', '/v1/admin/settings', { studentsFree: false }, admin);
  const due = await checkNew(s);
  assert.equal(due.status, 'pay');
  assert.equal(due.price, 60);
  assert.equal(due.canPay, true);
  const p = await newCtx().then(c => c.newPage());
  p.on('pageerror', e => errors.push(String(e)));
  await p.goto(`${BASE}/welcome?r=pay&role=student&u=${emailMark('pay.later@gmail.com')}`);
  await googlePopup(p, '.gbtn', 'pay.later@gmail.com', 'מאיה');
  await p.waitForSelector('.price');
  await p.click('button:has-text("מעבר לתשלום מאובטח")');
  await p.waitForURL(/\/pay\/demo/);
  await p.click('#pay');
  await p.waitForSelector('h1:has-text("המאגר פתוח")', { timeout: 20000 });
  assert.equal((await checkNew(s)).status, 'ok');
  // מי שעוד לא נרשם ומגיע לדף התשלום — קודם ההרשמה, ואז התשלום
  const s2 = await oldSession('pay.unreg@gmail.com', 'עומר');
  assert.equal((await checkNew(s2)).status, 'register');
  const p2 = await newCtx().then(c => c.newPage());
  p2.on('pageerror', e => errors.push(String(e)));
  await p2.goto(`${BASE}/welcome?r=pay&role=student`);
  await googlePopup(p2, '.gbtn', 'pay.unreg@gmail.com', 'עומר');
  await fillRegister(p2, { name: 'עומר דיין', phone: '0523334444' });
  await p2.waitForSelector('.price');
  await shot(p2, '25-register-then-pay');
  assert.equal((await checkNew(s2)).status, 'pay');
});

await step('מסוף ההנהלה בזמן שהתלמידים בחינם: כולם ברשימה אחת (גם בלי תשלום, מי נרשם ומי לא), למשויך — מסגרת עם שם המורה; בסקירה — כמה נרשמו', async () => {
  await api('POST', '/v1/admin/settings', { studentsFree: true }, admin);
  const p = await newCtx().then(c => c.newPage());
  p.on('pageerror', e => errors.push(String(e)));
  await p.goto(BASE + '/admin');
  await googlePopup(p, '.gbtn', 'motiml77@gmail.com', 'Moti');
  await p.waitForSelector('.kpis');
  assert.match(await p.textContent('.kpis'), /תלמידים \(בחינם\)[\s\S]*נרשמו[\s\S]*משויכים למורה/);
  await p.goto(BASE + '/admin#students');
  await p.waitForSelector('table.t');
  const t = await p.textContent('main');
  assert.match(t, /התלמידים בחינם בינתיים/);
  assert.match(t, /עוד לא נרשם\/ה/, 'מי שנכנס ועוד לא כתב שם וטלפון — מסומן');
  assert.match(t, /יעל אברהם/, 'תלמידה שנרשמה בחינם ומשויכת למורה — באותה רשימה');
  assert.equal((await p.locator('tr[data-student="pupil.join@gmail.com"] a.tchip').textContent()).trim(), 'שרה כהן', 'במסגרת קטנה — שם המורה שלה');
  await shot(p, '26-admin-students-free');
  await p.click('.filters button:has-text("עוד לא נרשמו")');
  assert.doesNotMatch(await p.textContent('table.t'), /יעל אברהם/);
  await p.click('.filters button:has-text("משויכים למורה")');
  assert.match(await p.textContent('table.t'), /יעל אברהם/);
  await p.click('.filters button:has-text("עצמאיים")');
  assert.doesNotMatch(await p.textContent('table.t'), /יעל אברהם/);
  // וגם לפי מורה, בעמוד "עמדות ותלמידי מורים"
  await p.goto(BASE + '/admin#rooms=' + encodeURIComponent('students|sara.cohen@ort.org.il'));
  await p.waitForSelector('#rt-students[aria-selected="true"]');
  await p.waitForSelector('tr[data-student="pupil.join@gmail.com"]');
  assert.match(await p.textContent('tr[data-student="pupil.join@gmail.com"]'), /יעל אברהם/);
  await shot(p, '26b-admin-rooms-students');
});

await step('הגדרות התשלום: ארבעה מתגים כבויים; הדלקת "מורים — לכולם" מראה כמה ייסגרו ומבקשת אישור; פטור למורה אחד', async () => {
  await api('POST', '/v1/admin/settings', { studentsFree: true, studentsPayNew: false, teachersPayAll: false, teachersPayNew: false, payNote: '' }, admin);
  const p = await newCtx().then(c => c.newPage());
  p.on('pageerror', e => errors.push(String(e)));
  await p.goto(BASE + '/admin');
  await googlePopup(p, '.gbtn', 'motiml77@gmail.com', 'Moti');
  await p.waitForSelector('.kpis');
  assert.match(await p.textContent('#pay-state'), /תשלום: כבוי — הכול בחינם/);
  await p.goto(BASE + '/admin#settings');
  await p.waitForSelector('#pay-card');
  for (const id of ['s-pay-st-new', 's-pay-st-all', 's-pay-t-new', 's-pay-t-all']) assert.equal(await p.isChecked('#' + id), false, id + ' כבוי כברירת מחדל');
  assert.match(await p.textContent('#pay-hint'), /הכול כבוי/);
  await p.locator('#pay-card').scrollIntoViewIfNeeded();
  await shot(p, '27-admin-pay-off');
  await p.fill('#s-teacherPrice', '300');
  await p.fill('#s-pay-note', 'ביטול עסקה בתוך 14 יום — בפנייה במייל.');
  await p.click('label.switch[for="s-pay-t-all"]');
  assert.match(await p.textContent('#pay-hint'), /כל מורה בלי תשלום/);
  await p.click('button:has-text("שמירת השינויים")');
  await p.waitForSelector('dialog.modal[open]');
  const q = await p.textContent('dialog.modal[open]');
  assert.match(q, /להדליק את התשלום\?/);
  assert.match(q, /מורים — לכולם: \d+ מורים ו-\d+ מחשבי מעבדה שלהם ייסגרו עד התשלום/);
  assert.doesNotMatch(q, /אי אפשר לשלם/, 'יש מחיר ושירות תשלום — בלי אזהרה');
  await shot(p, '28-admin-pay-confirm');
  await p.click('dialog.modal[open] button:has-text("ביטול")');
  assert.equal((await api('GET', '/v1/admin/settings', null, admin)).settings.teachersPayAll, false, 'ביטול — לא נשמר');
  await p.click('button:has-text("שמירת השינויים")');
  await p.click('dialog.modal[open] button:has-text("הדלקה")');
  await p.waitForSelector('.toast:has-text("נשמר")');
  const st = (await api('GET', '/v1/admin/settings', null, admin)).settings;
  assert.equal(st.teachersPayAll, true);
  assert.equal(st.teacherPrice, 300);
  assert.equal(st.studentsFree, true, 'התלמידים נשארו בחינם');
  // בלי מחיר — אזהרה ברורה לפני שמדליקים
  await api('POST', '/v1/admin/settings', { teachersPayAll: false, teacherPrice: 0 }, admin);
  await p.reload();
  await p.waitForSelector('#pay-card');
  await p.click('label.switch[for="s-pay-t-new"]');
  await p.click('button:has-text("שמירת השינויים")');
  await p.waitForSelector('dialog.modal[open]');
  assert.match(await p.textContent('dialog.modal[open]'), /כרגע אי אפשר לשלם: לא נקבע מחיר למורים/);
  await p.click('dialog.modal[open] button:has-text("ביטול")');
  await api('POST', '/v1/admin/settings', { teachersPayAll: true, teacherPrice: 300 }, admin);
  // הסקירה והרשימה של המורים
  await p.goto(BASE + '/admin');
  await p.waitForSelector('#pay-state');
  assert.match(await p.textContent('#pay-state'), /מצב תשלום פעיל: מורים — לכולם/);
  await p.goto(BASE + '/admin#teachers');
  await p.waitForSelector('table.t');
  assert.match(await p.textContent('table.t'), /מחכה לתשלום/);
  await p.goto(BASE + '/admin#teachers=' + encodeURIComponent('ronit.a@school.org.il'));
  await p.waitForSelector('#teacher-pay');
  assert.match(await p.textContent('#teacher-pay'), /מחכה לתשלום/);
  await p.fill('#tp-until', '2027-08-31');
  await p.click('#tp-grant');
  await p.waitForFunction(() => /הענקה · עד/.test((document.querySelector('#teacher-pay') || {}).textContent || ''));
  await shot(p, '29-admin-teacher-grant');
  const row = (await api('GET', '/v1/admin/teacher?email=ronit.a@school.org.il', null, admin)).teacher;
  assert.equal(row.until, '2027-08-31');
  assert.equal(row.paySource, 'manual');
});

await step('מורה במצב תשלום: "החשבון שלי" מציג כרטיס תשלום במקום עמדת הניהול; דף התשלום של מורה → תשלום → החשבון נפתח', async () => {
  const p = await newCtx().then(c => c.newPage());
  p.on('pageerror', e => errors.push(String(e)));
  await p.goto(BASE + '/account');
  await googlePopup(p, '.gbtn', 'sara.cohen@ort.org.il', 'שרה כהן');
  await p.waitForSelector('#teacher-pay');
  assert.match(await p.textContent('#teacher-pay'), /חשבון המורה עבר לתשלום שנתי/);
  assert.match(await p.textContent('#teacher-pay'), /300 ₪/);
  await shot(p, '30-account-teacher-pay');
  await p.click('#teacher-pay a.btn');
  await p.waitForSelector('.price');
  assert.match(await p.textContent('#pay-title'), /חשבון המורה/);
  assert.match(await p.textContent('#pay-price'), /300/);
  assert.match(await p.textContent('.gets'), /עמדת הניהול/);
  assert.match(await p.textContent('#pay-note'), /ביטול עסקה בתוך 14 יום/);
  await shot(p, '31-pay-teacher');
  await p.click('button:has-text("מעבר לתשלום מאובטח")');
  await p.waitForURL(/\/pay\/demo/);
  await p.click('#pay');
  await p.waitForSelector('h1:has-text("חשבון המורה פתוח")', { timeout: 20000 });
  await shot(p, '32-pay-teacher-done');
  const me = await api('GET', '/v1/me', null, await idToken('sara.cohen@ort.org.il', 'שרה כהן'));
  assert.equal(me.pay.open, true);
  assert.equal(me.pay.source, 'payment');
  await p.goto(BASE + '/account');
  await p.waitForSelector('.shell, #console, .card');
  assert.equal(await p.$('#teacher-pay'), null, 'אחרי התשלום — בלי כרטיס התשלום');
  // תלמיד במצב "תשלום בהרשמה": דף התשלום בנוסח של הרשמה חדשה
  await api('POST', '/v1/admin/settings', { teachersPayAll: false, studentsPayNew: true }, admin);
  const p2 = await newCtx().then(c => c.newPage());
  p2.on('pageerror', e => errors.push(String(e)));
  await p2.goto(`${BASE}/welcome?r=pay&role=student`);
  await googlePopup(p2, '.gbtn', 'pay.fresh@gmail.com', 'ליאור');
  await fillRegister(p2, { name: 'ליאור אדלר', phone: '0527778888' });
  await p2.waitForSelector('.price');
  assert.match(await p2.textContent('#pay-price'), /60/);
  await shot(p2, '33-pay-student-new');
  await api('POST', '/v1/admin/settings', { studentsPayNew: false, payNote: '' }, admin);
});

await step('שירות התשלום במסוף: בשרת עם PAY_PROVIDER — רק מה מחובר; בלי — כתובת דף התשלום, כתובת לאישורים, תשלום ניסיון והודעה אחרונה', async () => {
  const p = await newCtx().then(c => c.newPage());
  p.on('pageerror', e => errors.push(String(e)));
  await p.goto(BASE + '/admin');
  await googlePopup(p, '.gbtn', 'motiml77@gmail.com', 'Moti');
  await p.waitForSelector('.kpis');
  await p.goto(BASE + '/admin#settings');
  await p.waitForSelector('#paysvc-card');
  // השרת של הבדיקות רץ עם שירות הבדיקות (PAY_PROVIDER=demo): הכרטיס רק אומר מה מחובר
  assert.match(await p.textContent('#paysvc-card'), /נקבע בהגדרות השרת/);
  assert.match(await p.textContent('#ps-state'), /מחובר · שירות בדיקות/);
  assert.equal(await p.$('#ps-url'), null);
  // שרת שני על אותם נתונים, בלי PAY_PROVIDER — כמו השרת האמיתי לפני שחיברו שירות תשלום
  const BASE2 = 'http://127.0.0.1:8788';
  const server2 = spawn(process.execPath, [join(here, '../tools/dev-server.mjs')], { env: Object.assign({}, process.env, { PORT: '8788', ADMIN_EMAILS: 'motiml77@gmail.com', PAY_PROVIDER: '' }), stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise(res => server2.stdout.on('data', d => { if (String(d).includes('dev server')) res(); }));
    const q = await newCtx().then(c => c.newPage());
    q.on('pageerror', e => errors.push(String(e)));
    await q.goto(BASE2 + '/admin');
    await googlePopup(q, '.gbtn', 'motiml77@gmail.com', 'Moti');
    await q.waitForSelector('.kpis');
    await q.goto(BASE2 + '/admin#settings');
    await q.waitForSelector('#paysvc-card');
    assert.match(await q.textContent('#ps-state'), /עוד לא מחובר/);
    assert.match(await q.textContent('#ps-missing'), /כתובת דף התשלום/);
    assert.equal(await q.isDisabled('#ps-test'), true);
    assert.match(await q.textContent('#pay-provider'), /עוד לא מחובר/);
    await q.locator('#paysvc-card').scrollIntoViewIfNeeded();
    await shot(q, '34-admin-pay-service-empty');
    await q.fill('#ps-url', 'http://not-secure.example/pay?sum={amount}&order={id}');
    await q.click('button:has-text("שמירת השינויים")');
    await q.waitForSelector('.toast:has-text("https")');
    await q.fill('#ps-url', 'https://secure.clearing.example/pay?sum={amount}&order={id}&mail={email}&ret={return}');
    await q.click('button:has-text("שמירת השינויים")');
    await q.waitForSelector('.toast:has-text("נשמר")');
    await q.waitForSelector('#ps-key');
    await q.click('#ps-key');
    await q.waitForSelector('#ps-key-url');
    const notifyUrl = await q.inputValue('#ps-key-url');
    assert.match(notifyUrl, /^http:\/\/127\.0\.0\.1:8788\/v1\/pay\/notify\/page\?key=[A-Za-z0-9_-]{30,}$/);
    await shot(q, '35-admin-pay-key');
    await q.click('dialog.modal[open] button:has-text("סיימתי")');
    await q.waitForFunction(() => /מחובר · דף תשלום/.test((document.querySelector('#ps-state') || {}).textContent || ''));
    assert.match(await q.textContent('#ps-last'), /עוד לא התקבלה אף הודעה/);
    assert.equal(await q.isDisabled('#ps-test'), false);
    // תשלום ניסיון: נפתח הדף של חברת הסליקה; ה"אישור" שלה מגיע לכתובת — והמסוף מראה אותו
    await q.route('https://secure.clearing.example/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>clearing page</h1>' }));
    const [pop] = await Promise.all([q.waitForEvent('popup'), q.click('#ps-test')]);
    await pop.close().catch(() => {});
    const admin2 = await idToken('motiml77@gmail.com', 'Moti');
    const tests = (await (await fetch(BASE2 + '/v1/admin/payments', { headers: { authorization: 'Bearer ' + admin2 } })).json()).payments.filter(x => x.kind === 'test');
    assert.equal(tests.length, 1);
    assert.deepEqual([tests[0].amount, tests[0].status, tests[0].provider], [1, 'pending', 'page']);
    const res = await fetch(notifyUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ order: tests[0].id, sum: '1', Response: '000' }) });
    assert.equal(res.status, 200);
    await q.reload();
    await q.waitForSelector('#ps-last');
    assert.match(await q.textContent('#ps-last'), /אושר תשלום של 1 ₪/);
    assert.match(await q.textContent('#ps-last'), /fields: .*order/);
    await q.locator('#paysvc-card').scrollIntoViewIfNeeded();
    await shot(q, '36-admin-pay-service');
    await q.goto(BASE2 + '/admin#students=payments');
    await q.waitForSelector('table.t');
    assert.match(await q.textContent('table.t'), /תשלום ניסיון/);
    // תלמיד משלם דרך הדף של חברת הסליקה: הקישור עם 60 ₪, והאישור שלה פותח את המאגר
    await fetch(BASE2 + '/v1/admin/settings', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + admin2 }, body: JSON.stringify({ studentsFree: false, price: 60 }) });
    const ptok = await idToken('page.pupil@gmail.com', 'גיל');
    const start = await (await fetch(BASE2 + '/v1/pay/start', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + ptok }, body: '{}' })).json();
    assert.equal(new URL(start.url).searchParams.get('sum'), '60');
    await fetch(notifyUrl + '&' + new URLSearchParams({ order: start.id, sum: '60' }));
    const me = await (await fetch(BASE2 + '/v1/me', { headers: { authorization: 'Bearer ' + ptok } })).json();
    assert.equal(me.pay.open, true);
  } finally {
    server2.kill();
    await api('POST', '/v1/admin/settings', { studentsFree: true, payPageUrl: '' }, admin);
  }
});

await step('טלפון: מסוף ההנהלה ברוחב 390 — בלי גלילה לצד', async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'he-IL', ignoreHTTPSErrors: true, isMobile: true, hasTouch: true });
  const mp = await m.newPage();
  await m.addCookies([]);
  await mp.goto(BASE + '/admin');
  await googlePopup(mp, '.gbtn', 'motiml77@gmail.com', 'Moti');
  await mp.waitForSelector('.kpis');
  const wide = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(wide <= 1, 'גלילה לצד: ' + wide);
  await shot(mp, '17-admin-phone');
});

assert.deepEqual(errors, [], 'שגיאות JavaScript בדפים');
console.log(`\n${passed} בדיקות דפדפן עברו · צילומים: ${SHOTS}`);
await browser.close();
server.kill();
