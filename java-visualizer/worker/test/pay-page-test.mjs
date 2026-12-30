// שירות התשלום "דף תשלום של חברת סליקה" (pay.js, "page") — מוגדר כולו ממסוף ההנהלה — מול Firestore ו-Auth באמולטור.
//   npm run test:pay-page
// בודק: מה חסר עד שהשירות פעיל; הקישור לדף התשלום (סכום, מזהה); הודעת האישור מחברת הסליקה (טופס / JSON / כתובת) עם המפתח;
// סכום שגוי, עסקה שנכשלה, החזר, הודעה כפולה; תשלום ניסיון של ההנהלה; והחלפת הכתובת לאישורים.
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify, createHash, randomBytes } from 'node:crypto';
import worker from '../src/index.js';
import { _test as accessTest } from '../src/access/index.js';
import { pageUrlProblem } from '../src/access/pay.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8181';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const PROJECT = 'demo-dsviz';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ENV = {
  ACCESS: 'on', FIREBASE_PROJECT_ID: PROJECT, FIRESTORE_EMULATOR_HOST: FS, FIREBASE_AUTH_EMULATOR_HOST: AUTH,
  ADMIN_EMAILS: 'admin@test.dev', PASS_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }), GEMINI_API_KEY: 'k', MODELS: 'model-a',
};
const BASE = 'https://w.example';
const realFetch = globalThis.fetch;

async function call(method, path, { body, token, headers = {}, env = ENV } = {}) {
  const h = Object.assign({}, headers);
  if (body !== undefined) h['content-type'] = 'application/json';
  if (token) h.authorization = 'Bearer ' + token;
  const res = await worker.fetch(new Request(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, {});
  const type = res.headers.get('content-type') || '';
  return { status: res.status, body: type.includes('json') ? await res.json() : await res.text(), headers: res.headers };
}
async function idToken(email, name = '') {
  const claims = { sub: 'uid-' + createHash('sha256').update(email).digest('hex').slice(0, 16), email, email_verified: true, name };
  const res = await realFetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=fake-api-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ postBody: 'id_token=' + encodeURIComponent(JSON.stringify(claims)) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true }),
  });
  const j = await res.json();
  assert.ok(j.idToken, 'auth emulator: ' + JSON.stringify(j).slice(0, 200));
  return j.idToken;
}
const machine = () => randomBytes(16).toString('hex');
function readPass(pass) {
  const [text, sig] = pass.split('.');
  const v = createVerify('RSA-SHA256');
  v.update(text);
  assert.ok(v.verify(publicKey, Buffer.from(sig, 'base64url')), 'pass signature');
  return JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
}
/** כניסה עם Google מתוך התוכנה (הגרסה עם ההרשמה — caps) */
async function signIn(email, role, m = machine()) {
  const verifier = randomBytes(32).toString('base64url');
  const ex = await call('POST', '/v1/auth/exchange', { body: { idToken: await idToken(email, email.split('@')[0]), role, challenge: createHash('sha256').update(verifier).digest('base64url') } });
  assert.equal(ex.status, 200, JSON.stringify(ex.body));
  const r = await call('POST', '/v1/auth/redeem', { body: { code: ex.body.code, verifier, machine: m, machineName: 'מחשב בדיקה', client: 'test' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return Object.assign(r.body, { machine: m });
}
const check = who => call('POST', '/v1/access/check', { body: { token: who.token, machine: who.machine } }).then(r => r.body);
const status = async who => (await check(who)).status;
/** ההגדרות נשמרות במטמון של השרת לחצי דקה — בבדיקות מנקים אחרי כל שינוי */
async function set(body) {
  const r = await call('POST', '/v1/admin/settings', { token: admin, body });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  accessTest.reset();
  return r.body.settings;
}
const wait = ms => new Promise(r => setTimeout(r, ms));

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('✓ ' + name); } catch (e) { console.error('✗ ' + name); console.error(e); process.exitCode = 1; }
}

await realFetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
accessTest.reset();
const admin = await idToken('admin@test.dev', 'מנהל');


// ------------------------------------------------------------------ שירות התשלום: דף תשלום של חברת סליקה

const PAGE = 'https://secure.clearing.example/pay?sum={amount}&order={id}&mail={email}&desc={title}&ret={return}';
let notifyUrl = '', student, studentTok;
const svc = async () => (await call('GET', '/v1/admin/pay/service', { token: admin })).body;
const payments = async () => (await call('GET', '/v1/admin/payments', { token: admin })).body.payments;
/** הודעה מחברת הסליקה: טופס (ברירת מחדל), JSON או רק כתובת (GET) */
function notify(url, fields, how = 'form') {
  const path = url.replace(BASE, '');
  if (how === 'get') return call('GET', path + '&' + new URLSearchParams(fields));
  if (how === 'json') return call('POST', path, { body: fields });
  return worker.fetch(new Request(BASE + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() }), ENV, {})
    .then(async r => ({ status: r.status, body: await r.json() }));
}
async function start(email, body = {}) {
  const r = await call('POST', '/v1/pay/start', { token: await idToken(email), body });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}

await test('בלי הגדרה: אין שירות תשלום, והמסוף אומר מה חסר; המפתח לא נשלח לדפדפן', async () => {
  const s = await svc();
  assert.deepEqual([s.active, s.fixed, s.keySet], ['', '', false]);
  assert.deepEqual(s.missing, ['כתובת דף התשלום', 'כתובת לאישורי תשלום (יוצרים בכפתור)']);
  assert.equal(s.returnUrl, BASE + '/pay/page/return');
  const g = (await call('GET', '/v1/admin/settings', { token: admin })).body;
  assert.equal(g.provider, '');
  assert.equal('payNotifyHash' in g.settings, false);
  assert.equal(g.settings.payAmountUnit, 'ils');
  await set({ studentsFree: false, price: 60, accessUntil: '2027-08-31' });
  student = await signIn('pupil@test.dev', 'student');
  studentTok = await idToken('pupil@test.dev');
  await call('POST', '/v1/student/register', { token: studentTok, body: { fullName: 'דנה לוי', phone: '050-1234567' } });
  const c = await check(student);
  assert.deepEqual([c.status, c.price, c.canPay], ['pay', 60, false], 'בלי שירות תשלום — אי אפשר לשלם עדיין');
  assert.equal((await call('POST', '/v1/pay/start', { token: studentTok, body: {} })).status, 503);
});

await test('כתובת דף התשלום: נבדקת לפני שנשמרת (https, {id}, סכום)', async () => {
  assert.equal(pageUrlProblem(''), '');
  assert.equal(pageUrlProblem(PAGE), '');
  assert.equal(pageUrlProblem('https://x.example/p/{agorot}/{id}'), '');
  for (const [bad, why] of [['http://x.example/pay?sum={amount}&o={id}', /https/], ['https://x.example/pay?sum={amount}', /\{id\}/], ['https://x.example/pay?o={id}', /הסכום/], ['לא כתובת {id} {amount}', /כתובת תקינה/]]) {
    const r = await call('POST', '/v1/admin/settings', { token: admin, body: { payPageUrl: bad } });
    assert.equal(r.status, 400, bad);
    assert.match(r.body.error, why);
  }
  const s = await set({ payPageUrl: PAGE });
  assert.equal(s.payPageUrl, PAGE);
  assert.deepEqual((await svc()).missing, ['כתובת לאישורי תשלום (יוצרים בכפתור)']);
  assert.equal((await check(student)).canPay, false, 'עוד אין כתובת לאישורים — עוד אי אפשר לשלם');
});

await test('יוצרים כתובת לאישורי תשלום (המפתח מוצג פעם אחת) → השירות פעיל, ואפשר לשלם', async () => {
  const k = await call('POST', '/v1/admin/pay/key', { token: admin, body: {} });
  assert.equal(k.status, 200);
  assert.match(k.body.url, /^https:\/\/w\.example\/v1\/pay\/notify\/page\?key=[A-Za-z0-9_-]{30,}$/);
  notifyUrl = k.body.url;
  accessTest.reset();
  const s = await svc();
  assert.deepEqual([s.active, s.keySet, s.missing.length], ['page', true, 0]);
  assert.match(s.keyAt, /^20\d\d-/);
  const g = (await call('GET', '/v1/admin/settings', { token: admin })).body;
  assert.equal(g.provider, 'page');
  assert.equal(JSON.stringify(g).includes(notifyUrl.split('key=')[1]), false, 'המפתח לא חוזר מהשרת אחרי היצירה');
  assert.equal('payNotifyHash' in g.settings, false);
  assert.equal((await check(student)).canPay, true);
  assert.equal((await call('POST', '/v1/admin/pay/key', { token: studentTok, body: {} })).status, 403, 'רק הנהלה');
});

await test('תלמיד משלם: הקישור לדף של חברת הסליקה עם הסכום והמזהה; ההודעה שלה (טופס) פותחת את המאגר', async () => {
  const st = await start('pupil@test.dev');
  const u = new URL(st.url);
  assert.equal(u.origin + u.pathname, 'https://secure.clearing.example/pay');
  assert.deepEqual([u.searchParams.get('sum'), u.searchParams.get('order'), u.searchParams.get('mail')], ['60', st.id, 'pupil@test.dev']);
  assert.equal(u.searchParams.get('ret'), BASE + '/pay/page/return?p=' + st.id);
  assert.match(u.searchParams.get('desc'), /מאגר התרגילים/);
  assert.equal(await status(student), 'pay', 'עד שמגיע האישור — סגור');
  // בלי מפתח / מפתח שגוי — נדחה, ושום דבר לא נפתח
  assert.equal((await notify(BASE + '/v1/pay/notify/page?key=', { order: st.id, sum: 60 })).status, 400);
  assert.equal((await notify(BASE + '/v1/pay/notify/page?key=' + 'x'.repeat(43), { order: st.id, sum: 60 })).status, 400);
  assert.equal(await status(student), 'pay');
  assert.deepEqual([(await svc()).last.ok, (await svc()).last.why], [false, 'key']);
  const ok = await notify(notifyUrl, { order: st.id, sum: '60.00', Response: '000', contact: 'אבא של דנה', email: 'parent@test.dev', phone: '052-7654321', ConfirmationCode: '0012345' });
  assert.deepEqual([ok.status, ok.body.ok], [200, true]);
  const c = await check(student);
  assert.deepEqual([c.status, readPass(c.pass).until], ['ok', '2027-08-31']);
  const p = (await payments()).find(x => x.id === st.id);
  assert.deepEqual([p.status, p.provider, p.amount, p.ref, p.payerName, p.payerEmail, p.payerPhone], ['paid', 'page', 60, '0012345', 'אבא של דנה', 'parent@test.dev', '052-7654321']);
  const last = (await svc()).last;
  assert.deepEqual([last.ok, last.id, last.status, last.amount, last.result], [true, st.id, 'paid', 60, 'paid']);
  assert.ok(last.fields.includes('sum') && last.fields.includes('order') && !JSON.stringify(last).includes('parent@test.dev'), 'ביומן — רק שמות השדות');
  // אותה הודעה שוב (חברות סליקה שולחות כמה פעמים) — תשלום אחד
  assert.equal((await notify(notifyUrl, { order: st.id, sum: 60 })).status, 200);
  assert.equal((await payments()).filter(x => x.email === 'pupil@test.dev' && x.status === 'paid').length, 1);
  // אחרי התשלום הדפדפן חוזר לדף שלנו, שמחכה לאישור
  const back = await worker.fetch(new Request(BASE + '/pay/page/return?p=' + st.id), ENV, {});
  assert.deepEqual([back.status, back.headers.get('location')], [302, '/welcome?r=paid']);
});

await test('מי ששינה את הסכום בכתובת ושילם פחות — לא נפתח ("סכום לא תואם"); הודעה בלי סכום — גם לא', async () => {
  const cheat = await signIn('cheat@test.dev', 'student');
  await call('POST', '/v1/student/register', { token: await idToken('cheat@test.dev'), body: { fullName: 'מנסה לשלם פחות', phone: '050-0000000' } });
  const st = await start('cheat@test.dev');
  assert.equal((await notify(notifyUrl, { order: st.id, sum: 1 })).status, 200);
  assert.equal(await status(cheat), 'pay');
  assert.equal((await payments()).find(x => x.id === st.id).status, 'mismatch');
  assert.equal((await svc()).last.result, 'mismatch');
  const st2 = await start('cheat@test.dev');
  await notify(notifyUrl, { order: st2.id });
  assert.equal(await status(cheat), 'pay');
  assert.equal((await payments()).find(x => x.id === st2.id).status, 'mismatch');
  // מזהה שלא קיים — נדחה
  assert.equal((await notify(notifyUrl, { order: 'zzzzzzzzzzzzzzzzzz', sum: 60 })).status, 400);
  assert.equal((await svc()).last.why, 'payment');
});

await test('הודעת JSON עם שדות מקוננים וסטטוס (שמות השדות מוגדרים במסוף): מורה משלם; "נכשל" לא פותח; החזר סוגר', async () => {
  const bad = await call('POST', '/v1/admin/settings', { token: admin, body: { payFieldStatus: 'status' } });
  assert.equal(bad.status, 400, 'שדה סטטוס בלי ערך "שולם"');
  await set({ payFieldId: 'data.customFields.cField1', payFieldAmount: 'data.sum', payFieldStatus: 'status', payOkValues: '1, approved', payRefundValues: 'refund',
    teachersPayAll: true, teacherPrice: 300 });
  await call('POST', '/v1/admin/teacher', { token: admin, body: { create: true, email: 'teacher@test.dev', name: 'שרה כהן', seats: 2 } });
  const teacher = await signIn('teacher@test.dev', 'teacher');
  assert.deepEqual([teacher.status, teacher.payRole, teacher.price, teacher.canPay], ['pay', 'teacher', 300, true]);
  const st = await start('teacher@test.dev');
  assert.equal(new URL(st.url).searchParams.get('sum'), '300');
  const msg = status => ({ status, data: { sum: '300', customFields: { cField1: st.id }, fullName: 'שרה כהן', payerPhone: '050-9999999', transactionId: 'T-77' } });
  await notify(notifyUrl, msg('0'), 'json');
  assert.equal(await status(teacher), 'pay', 'העסקה נכשלה — לא נפתח');
  assert.equal((await payments()).find(x => x.id === st.id).status, 'failed');
  const st2 = await start('teacher@test.dev');
  const msg2 = status => ({ status, data: { sum: 300, customFields: { cField1: st2.id }, fullName: 'שרה כהן', payerPhone: '050-9999999', transactionId: 'T-78' } });
  await notify(notifyUrl, msg2('Approved'), 'json');
  assert.equal(await status(teacher), 'ok');
  const p = (await payments()).find(x => x.id === st2.id);
  assert.deepEqual([p.kind, p.status, p.amount, p.ref, p.payerName, p.payerPhone], ['teacher', 'paid', 300, 'T-78', 'שרה כהן', '050-9999999']);
  await notify(notifyUrl, msg2('refund'), 'json');
  assert.equal(await status(teacher), 'pay', 'החזר כספי — החשבון נסגר שוב');
  await set({ payFieldId: '', payFieldAmount: '', payFieldStatus: '', payOkValues: '', payRefundValues: '', teachersPayAll: false });
});

await test('הסכום באגורות, והודעה שמגיעה בכתובת (GET) — עובדים', async () => {
  await set({ payAmountUnit: 'agorot' });
  const s2 = await signIn('agorot@test.dev', 'student');
  await call('POST', '/v1/student/register', { token: await idToken('agorot@test.dev'), body: { fullName: 'משלם באגורות', phone: '050-1111111' } });
  const st = await start('agorot@test.dev');
  const r = await notify(notifyUrl, { order: st.id, Amount: 6000 }, 'get');
  assert.equal(r.status, 200);
  assert.equal(await status(s2), 'ok');
  await set({ payAmountUnit: 'ils' });
});

await test('תשלום ניסיון של ההנהלה: בודק את החיבור מקצה לקצה, ולא פותח שום דבר לאף אחד', async () => {
  assert.equal((await call('POST', '/v1/pay/start', { token: studentTok, body: { kind: 'test', amount: 1 } })).status, 403);
  assert.equal((await call('POST', '/v1/pay/start', { token: admin, body: { kind: 'test', amount: 0 } })).status, 400);
  const st = await start('admin@test.dev', { kind: 'test', amount: 1 });
  assert.equal(new URL(st.url).searchParams.get('sum'), '1');
  await notify(notifyUrl, { order: st.id, sum: 1 });
  const p = (await payments()).find(x => x.id === st.id);
  assert.deepEqual([p.kind, p.status, p.amount], ['test', 'paid', 1]);
  const rows = (await call('GET', '/v1/admin/students', { token: admin })).body.students;
  assert.equal(rows.some(x => x.email === 'admin@test.dev' && x.paid), false, 'המנהל לא קיבל גישת תלמיד');
  const back = await worker.fetch(new Request(BASE + '/pay/page/return?p=' + st.id), ENV, {});
  assert.equal(back.headers.get('location'), '/admin#settings');
  assert.equal((await svc()).last.result, 'paid');
});

await test('כתובת חדשה לאישורים מבטלת את הישנה; הגדרות השרת (PAY_PROVIDER) קודמות לדף שהוגדר במסוף', async () => {
  const k = await call('POST', '/v1/admin/pay/key', { token: admin, body: {} });
  accessTest.reset();
  const s3 = await signIn('rekey@test.dev', 'student');
  await call('POST', '/v1/student/register', { token: await idToken('rekey@test.dev'), body: { fullName: 'אחרי החלפה', phone: '050-2222222' } });
  const st = await start('rekey@test.dev');
  assert.equal((await notify(notifyUrl, { order: st.id, sum: 60 })).status, 400, 'הכתובת הישנה כבר לא עובדת');
  assert.equal(await status(s3), 'pay');
  assert.equal((await notify(k.body.url, { order: st.id, sum: 60 })).status, 200);
  assert.equal(await status(s3), 'ok');
  // שרת שמוגדר ל-PayPal (בלי מפתחות): הדף מהמסוף לא נכנס במקומו
  const pp = Object.assign({}, ENV, { PAY_PROVIDER: 'paypal' });
  const g = (await call('GET', '/v1/admin/pay/service', { token: admin, env: pp })).body;
  assert.deepEqual([g.active, g.fixed], ['', 'paypal']);
  assert.equal((await call('POST', k.body.url.replace(BASE, ''), { body: { order: st.id, sum: 60 }, env: pp })).status, 404);
  // מוחקים את כתובת הדף → אין שירות תשלום
  await set({ payPageUrl: '' });
  assert.equal((await svc()).active, '');
  assert.equal((await call('POST', '/v1/pay/start', { token: await idToken('cheat@test.dev'), body: {} })).status, 503);
});

console.log(`\n${passed} בדיקות עברו${process.exitCode ? ' — יש כישלונות' : ''}`);
