// מצבי התשלום (כבויים כברירת מחדל): "תשלום בהרשמה" ו"מצב תשלום לכולם" — לתלמידים ולמורים — מול Firestore ו-Auth באמולטור.
//   npm run test:pay     (מפעיל את האמולטורים ומריץ את הקובץ הזה; צריך Java 11+)
// בודק: כל עוד המתגים כבויים שום דבר לא משתנה; מי נסגר ומי לא בכל מצב; תשלום / הענקה / החזר; מחשבי המעבדה של מורה שלא שילם;
// עמדת הניהול (בתוכנה ובדפדפן); ומה ההנהלה רואה לפני שמדליקים (impact) ואחרי (overview, בדיקת מערכת).
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify, createHash, randomBytes } from 'node:crypto';
import worker from '../src/index.js';
import { _test as accessTest, payReason, paidUntil, teacherUnpaid } from '../src/access/index.js';

const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8181';
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const PROJECT = 'demo-dsviz';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ENV = {
  ACCESS: 'on', FIREBASE_PROJECT_ID: PROJECT, FIRESTORE_EMULATOR_HOST: FS, FIREBASE_AUTH_EMULATOR_HOST: AUTH,
  ADMIN_EMAILS: 'admin@test.dev', PASS_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }), PAY_PROVIDER: 'demo', GEMINI_API_KEY: 'k', MODELS: 'model-a',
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
/** תשלום מלא דרך שירות הבדיקות: התחלה (מהדף, עם Google) ואישור מהשירות */
async function payFor(email, amount, expectKind) {
  const start = await call('POST', '/v1/pay/start', { token: await idToken(email), body: {} });
  assert.equal(start.status, 200, JSON.stringify(start.body));
  await call('POST', '/v1/pay/notify/demo', { body: { id: start.body.id, status: 'paid', amount, payer: { name: 'משלם', phone: '050-1234567', email } } });
  if (expectKind) {
    const p = (await call('GET', '/v1/admin/payments', { token: admin })).body.payments.find(x => x.id === start.body.id);
    assert.deepEqual([p.kind, p.status, p.amount], [expectKind, 'paid', amount]);
  }
  return start.body.id;
}
const wait = ms => new Promise(r => setTimeout(r, ms));

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('✓ ' + name); } catch (e) { console.error('✗ ' + name); console.error(e); process.exitCode = 1; }
}

await realFetch(`http://${FS}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
accessTest.reset();
const admin = await idToken('admin@test.dev', 'מנהל');

// ------------------------------------------------------------------ כבוי: הכול כמו היום

let oldTeacher, oldStudent, oldStation, code;
await test('ברירת המחדל: כל מתגי התשלום כבויים — מורה, עמדה ותלמיד נפתחים בלי תשלום, בלי שום שדה של תשלום בתשובה', async () => {
  const s = (await call('GET', '/v1/admin/settings', { token: admin })).body.settings;
  assert.deepEqual([s.studentsFree, s.studentsPayNew, s.teachersPayAll, s.teachersPayNew, s.teacherPrice, s.studentsPayNewFrom, s.teachersPayNewFrom, s.payNote],
    [true, false, false, false, 0, '', '', '']);
  await call('POST', '/v1/admin/teacher', { token: admin, body: { create: true, email: 'old-teacher@test.dev', name: 'שרה כהן', school: 'אורט', seats: 3 } });
  code = (await call('GET', '/v1/admin/teacher?email=old-teacher@test.dev', { token: admin })).body.teacher.code;
  oldTeacher = await signIn('old-teacher@test.dev', 'teacher');
  assert.equal(oldTeacher.status, 'ok');
  assert.equal(readPass(oldTeacher.pass).until, '', 'אישור של מורה בחינם — בלי תאריך');
  const m = machine();
  const c = await call('POST', '/v1/station/claim', { body: { code, name: 'מעבדה · 1', machine: m } });
  assert.equal(c.body.status, 'ok');
  oldStation = { token: c.body.token, machine: m };
  assert.equal(readPass(c.body.pass).until, '');
  oldStudent = await signIn('old-student@test.dev', 'student');
  assert.equal(oldStudent.status, 'ok');
  for (const r of [oldTeacher, c.body, oldStudent]) for (const k of ['price', 'canPay', 'payRole', 'payWhy', 'payNote']) assert.equal(r[k], undefined, k);
  const me = (await call('GET', '/v1/me', { token: await idToken('old-teacher@test.dev') })).body;
  assert.deepEqual([me.pay.role, me.pay.required, me.pay.open, me.pay.why], ['teacher', false, true, '']);
  const meS = (await call('GET', '/v1/me', { token: await idToken('old-student@test.dev') })).body;
  assert.deepEqual([meS.pay.role, meS.pay.required, meS.pay.open, meS.student.free, meS.student.open], ['student', false, true, true, true]);
  const ov = (await call('GET', '/v1/admin/overview', { token: admin })).body.counts.pay;
  assert.deepEqual(ov, { studentsAll: false, studentsNew: false, teachersAll: false, teachersNew: false, teachersWaiting: 0, teachersPaid: 0, studentsWaiting: 0 });
});

await test('כבוי: אי אפשר לשלם על חשבון מורה כשאין מחיר; עמדת הניהול פתוחה', async () => {
  assert.equal((await call('POST', '/v1/pay/start', { token: await idToken('old-teacher@test.dev'), body: {} })).status, 503);
  assert.equal((await call('POST', '/v1/teacher/panel', { body: {}, headers: { 'x-dsviz-access': oldTeacher.token, 'x-dsviz-machine': oldTeacher.machine } })).status, 200);
});

// ------------------------------------------------------------------ תלמידים: תשלום בהרשמה

let newStudent;
await test('תלמידים — "תשלום בהרשמה": מי שכבר רשום ממשיך בחינם; תלמיד שנכנס בפעם הראשונה אחרי שהמתג הודלק צריך לשלם', async () => {
  await set({ price: 60, accessUntil: '2027-08-31' });
  await wait(15);
  const s = await set({ studentsPayNew: true });
  assert.equal(s.studentsPayNew, true);
  assert.match(s.studentsPayNewFrom, /^20\d\d-\d\d-\d\dT/);
  assert.equal(s.studentsFree, true, '"לכולם" נשאר כבוי');
  await wait(15);
  assert.equal(await status(oldStudent), 'ok', 'תלמיד קיים — בחינם');
  // תלמיד קיים שנכנס שוב ממחשב אחר — עדיין קיים
  assert.equal((await signIn('old-student@test.dev', 'student')).status, 'ok');
  newStudent = await signIn('new-student@test.dev', 'student');
  assert.equal(newStudent.status, 'pay');
  assert.deepEqual([newStudent.payRole, newStudent.payWhy, newStudent.price, newStudent.canPay, newStudent.accessUntil], ['student', 'new', 60, true, '2027-08-31']);
  assert.equal(newStudent.pass, undefined);
  assert.match(newStudent.token, /^u\./, 'יש כרטיס — החלון בתוכנה מחכה לתשלום');
  // חשבון שעוד לא נכנס מהתוכנה (רק פתח את הדף בדפדפן): כבר שם רואים שצריך לשלם — ולא "בחינם"
  const web = (await call('GET', '/v1/me', { token: await idToken('web-first@test.dev') })).body;
  assert.deepEqual([web.pay.role, web.pay.required, web.pay.why, web.pay.open, web.student.free], ['student', true, 'new', false, false]);
  const me = (await call('GET', '/v1/me', { token: await idToken('new-student@test.dev') })).body;
  assert.deepEqual([me.pay.role, me.pay.required, me.pay.why, me.pay.open, me.pay.price, me.pay.canPay, me.student.free, me.student.open], ['student', true, 'new', false, 60, true, false, false]);
  const rows = (await call('GET', '/v1/admin/students', { token: admin })).body;
  assert.equal(rows.payNew, true);
  const by = Object.fromEntries(rows.students.map(x => [x.email, x]));
  assert.deepEqual([by['old-student@test.dev'].free, by['old-student@test.dev'].open, by['old-student@test.dev'].pay], [true, true, '']);
  assert.deepEqual([by['new-student@test.dev'].free, by['new-student@test.dev'].open, by['new-student@test.dev'].pay], [false, false, 'new']);
  assert.equal((await call('GET', '/v1/admin/overview', { token: admin })).body.counts.pay.studentsWaiting, 1);
});

await test('תלמיד חדש משלם → פתוח עד התאריך, והאישור עד אותו תאריך; החזר כספי → שוב סגור; הענקה ידנית → פתוח', async () => {
  const pid = await payFor('new-student@test.dev', 60, 'student');
  const ok = await check(newStudent);
  assert.equal(ok.status, 'ok');
  assert.equal(readPass(ok.pass).until, '2027-08-31');
  await call('POST', '/v1/pay/notify/demo', { body: { id: pid, status: 'refunded' } });
  assert.equal(await status(newStudent), 'pay');
  const g = await call('POST', '/v1/admin/student', { token: admin, body: { emails: ['new-student@test.dev'], until: '2027-06-30', note: 'מלגה' } });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.equal(await status(newStudent), 'ok');
});

await test('מכבים את "תשלום בהרשמה" → תלמיד חדש נכנס בחינם; מדליקים שוב → רק מי שנרשם מאז', async () => {
  await set({ studentsPayNew: false });
  const mid = await signIn('mid-student@test.dev', 'student');
  assert.equal(mid.status, 'ok');
  await wait(15);
  const s = await set({ studentsPayNew: true });
  await wait(15);
  assert.equal(await status(mid), 'ok', 'נרשם כשהמתג היה כבוי — קיים');
  assert.equal((await signIn('late-student@test.dev', 'student')).status, 'pay');
  assert.ok(s.studentsPayNewFrom > '2026');
  await set({ studentsPayNew: false });
});

// ------------------------------------------------------------------ מורים: תשלום בהרשמה

let newTeacher, newCode;
await test('מורים — "תשלום בהרשמה": מורה קיים והעמדה שלו פתוחים; מורה שהוגדר אחרי שהמתג הודלק — "צריך לשלם", והמחשבים שלו לא מתחברים', async () => {
  await set({ teacherPrice: 300 });
  await wait(15);
  const s = await set({ teachersPayNew: true });
  assert.match(s.teachersPayNewFrom, /^20\d\d-/);
  await wait(15);
  assert.equal(await status(oldTeacher), 'ok');
  assert.equal(await status(oldStation), 'ok');
  // בקשת הרשאת מורה → אישור ההנהלה → עכשיו מורה חדש
  const tok = await idToken('new-teacher@test.dev', 'דן');
  const first = await signIn('new-teacher@test.dev', 'teacher');
  assert.equal(first.status, 'not-teacher');
  const req = await call('POST', '/v1/me/request', { token: tok, body: { kind: 'teacher', school: 'מקיף', phone: '050-1112233', computers: 20 } });
  await call('POST', '/v1/admin/request', { token: admin, body: { id: req.body.id, decision: 'approve', seats: 2 } });
  newTeacher = await signIn('new-teacher@test.dev', 'teacher');
  assert.equal(newTeacher.status, 'pay');
  assert.deepEqual([newTeacher.payRole, newTeacher.payWhy, newTeacher.price, newTeacher.canPay], ['teacher', 'new', 300, true]);
  assert.equal(newTeacher.pass, undefined);
  assert.equal(newTeacher.teacher, undefined, 'בלי קוד המורה עד התשלום');
  newCode = (await call('GET', '/v1/admin/teacher?email=new-teacher@test.dev', { token: admin })).body.teacher;
  assert.deepEqual([newCode.pay, newCode.open, newCode.until], ['new', false, '']);
  const c = await call('POST', '/v1/station/claim', { body: { code: newCode.code, name: 'מעבדה · 9', machine: machine() } });
  assert.deepEqual([c.body.status, c.body.payRole, c.body.payWhy, c.body.canPay, c.body.token], ['pay', 'station', 'new', false, undefined]);
  assert.equal((await call('GET', '/v1/admin/teacher?email=new-teacher@test.dev', { token: admin })).body.teacher.used, 0, 'לא נלקח מקום');
  // עמדת הניהול סגורה — בתוכנה ובדפדפן; "החשבון שלי" נטען ומציג את התשלום
  const desk = await call('POST', '/v1/teacher/panel', { body: {}, headers: { 'x-dsviz-access': newTeacher.token, 'x-dsviz-machine': newTeacher.machine } });
  assert.deepEqual([desk.status, desk.body.code], [402, 'pay']);
  const web = await call('GET', '/v1/me/console', { token: tok });
  assert.deepEqual([web.status, web.body.code], [402, 'pay']);
  const me = (await call('GET', '/v1/me', { token: tok })).body;
  assert.deepEqual([me.pay.role, me.pay.required, me.pay.why, me.pay.open, me.pay.price, me.pay.canPay, me.pay.until], ['teacher', true, 'new', false, 300, true, '2027-08-31']);
});

await test('מורה משלם (דמי חשבון) → נפתח: הקוד, האישור עד התאריך, עמדת הניהול, והמחשבים מתחברים; תשלום כפול לא נדרש', async () => {
  await payFor('new-teacher@test.dev', 300, 'teacher');
  const ok = await check(newTeacher);
  assert.equal(ok.status, 'ok');
  assert.equal(ok.teacher.code, newCode.code);
  assert.deepEqual([readPass(ok.pass).kind, readPass(ok.pass).until], ['teacher', '2027-08-31']);
  const m = machine();
  const c = await call('POST', '/v1/station/claim', { body: { code: newCode.code, name: 'מעבדה · 9', machine: m } });
  assert.equal(c.body.status, 'ok');
  assert.equal(readPass(c.body.pass).until, '2027-08-31', 'גם האישור של העמדה — עד שהתשלום של המורה נגמר');
  newTeacher.station = { token: c.body.token, machine: m };
  assert.equal((await call('POST', '/v1/teacher/panel', { body: {}, headers: { 'x-dsviz-access': newTeacher.token, 'x-dsviz-machine': newTeacher.machine } })).status, 200);
  const again = await call('POST', '/v1/pay/start', { token: await idToken('new-teacher@test.dev'), body: {} });
  assert.deepEqual([again.status, again.body.already], [200, true]);
  const t = (await call('GET', '/v1/admin/teacher?email=new-teacher@test.dev', { token: admin })).body.teacher;
  assert.deepEqual([t.pay, t.open, t.until, t.paySource], ['new', true, '2027-08-31', 'payment']);
  const log = (await call('GET', '/v1/admin/log?limit=40', { token: admin })).body.log.filter(l => l.action === 'payment.paid' && l.target === 'new-teacher@test.dev');
  assert.equal(log.length, 1);
  assert.match(log[0].detail, /300 ₪ · חשבון מורה/);
});

// ------------------------------------------------------------------ מורים: מצב תשלום לכולם

await test('לפני שמדליקים "לכולם": ההנהלה רואה כמה ייסגרו (מי ששילם נשאר פתוח) ומה חסר', async () => {
  const r = (await call('GET', '/v1/admin/pay/impact', { token: admin })).body;
  assert.deepEqual(r.teachers, { all: 2, paid: 1, wouldLock: 1, stationsWouldLock: 1 });
  assert.equal(r.students.wouldLock, r.students.all - r.students.paid);
  assert.deepEqual([r.ready.provider, r.ready.studentPrice, r.ready.teacherPrice, r.ready.untilOk, r.ready.student, r.ready.teacher], ['demo', 60, 300, true, true, true]);
  assert.equal((await call('GET', '/v1/admin/pay/impact', { token: await idToken('old-teacher@test.dev') })).status, 403);
});

await test('מורים — "מצב תשלום לכולם": גם מורה קיים והמחשבים שלו נסגרים עד התשלום; מורה ששילם נשאר פתוח', async () => {
  await set({ teachersPayNew: false, teachersPayAll: true });
  const t = await check(oldTeacher);
  assert.deepEqual([t.status, t.payRole, t.payWhy, t.price, t.canPay, t.pass], ['pay', 'teacher', 'all', 300, true, undefined]);
  const st = await check(oldStation);
  assert.deepEqual([st.status, st.payRole, st.payWhy, st.price, st.canPay, st.pass], ['pay', 'station', 'all', 0, false, undefined]);
  assert.equal(st.teacher.name, 'שרה כהן', 'במחשב רואים של איזה מורה הוא');
  assert.equal(await status(newTeacher), 'ok');
  assert.equal(await status(newTeacher.station), 'ok');
  assert.equal(await status(oldStudent), 'ok', 'תלמידים — לא קשור');
  const ov = (await call('GET', '/v1/admin/overview', { token: admin })).body.counts.pay;
  assert.deepEqual([ov.teachersAll, ov.teachersWaiting, ov.teachersPaid], [true, 1, 1]);
  // שליחת תרגיל (Gemini, רק למחוברים) — מורה שלא שילם נחסם כמו תלמיד שלא שילם
  await set({ requireLoginForGemini: true });
  const g = await worker.fetch(new Request(BASE + '/v1/exercise', { method: 'POST', headers: { 'x-dsviz-access': oldTeacher.token, 'x-dsviz-machine': oldTeacher.machine, 'content-type': 'application/json' }, body: '{}' }), ENV, {});
  assert.equal(g.status, 403);
  await set({ requireLoginForGemini: false });
});

await test('מורה קיים משלם → הוא והמחשבים שלו נפתחים בלי להתחבר מחדש; החזר כספי → נסגרים שוב', async () => {
  const pid = await payFor('old-teacher@test.dev', 300, 'teacher');
  assert.equal(await status(oldTeacher), 'ok');
  assert.equal(await status(oldStation), 'ok', 'אותו כרטיס של העמדה');
  await call('POST', '/v1/pay/notify/demo', { body: { id: pid, status: 'refunded' } });
  assert.equal(await status(oldTeacher), 'pay');
  assert.equal(await status(oldStation), 'pay');
  const t = (await call('GET', '/v1/admin/teacher?email=old-teacher@test.dev', { token: admin })).body.teacher;
  assert.deepEqual([t.until, t.paySource, t.open, t.pay], ['', 'refunded', false, 'all']);
});

await test('הענקה ידנית למורה (פטור עד תאריך) → פתוח בלי תשלום; ביטול → נסגר; תאריך שעבר לא פותח; נרשם ביומן', async () => {
  const g = await call('POST', '/v1/admin/teacher', { token: admin, body: { email: 'old-teacher@test.dev', until: '2027-03-01' } });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  const ok = await check(oldTeacher);
  assert.equal(ok.status, 'ok');
  assert.equal(readPass(ok.pass).until, '2027-03-01');
  assert.equal(await status(oldStation), 'ok');
  const t = (await call('GET', '/v1/admin/teacher?email=old-teacher@test.dev', { token: admin })).body.teacher;
  assert.deepEqual([t.until, t.paySource, t.open], ['2027-03-01', 'manual', true]);
  await call('POST', '/v1/admin/teacher', { token: admin, body: { email: 'old-teacher@test.dev', until: '2020-01-01' } });
  assert.equal(await status(oldTeacher), 'pay', 'תאריך שעבר');
  await call('POST', '/v1/admin/teacher', { token: admin, body: { email: 'old-teacher@test.dev', until: '' } });
  assert.equal(await status(oldTeacher), 'pay');
  assert.equal((await call('POST', '/v1/admin/teacher', { token: admin, body: { email: 'old-teacher@test.dev', until: 'מחר' } })).status, 400);
  const log = (await call('GET', '/v1/admin/log?limit=30', { token: admin })).body.log.filter(l => l.action === 'teacher.update' && l.target === 'old-teacher@test.dev').map(l => l.detail);
  assert.ok(log.some(d => /פתוח בלי תשלום עד 2027-03-01/.test(d)) && log.some(d => /ההענקה בוטלה/.test(d)), log.join(' | '));
});

await test('מורה שלא שילם — עדיין יכול להיכנס מחדש (מקבל כרטיס ו"צריך לשלם"), ומורה מושבת נשאר "הושבת"', async () => {
  const again = await signIn('old-teacher@test.dev', 'teacher');
  assert.deepEqual([again.status, again.payRole], ['pay', 'teacher']);
  assert.match(again.token, /^u\./);
  await call('POST', '/v1/admin/teacher', { token: admin, body: { email: 'old-teacher@test.dev', active: false } });
  assert.equal(await status(oldTeacher), 'blocked');
  assert.equal(await status(oldStation), 'blocked');
  await call('POST', '/v1/admin/teacher', { token: admin, body: { email: 'old-teacher@test.dev', active: true } });
});

// ------------------------------------------------------------------ תלמידים: מצב תשלום לכולם (המתג הקיים), יחד עם המורים

await test('תלמידים — "מצב תשלום לכולם": גם תלמיד קיים נסגר; מי ששילם / קיבל הענקה נשאר פתוח; תשלום פותח', async () => {
  await set({ studentsFree: false });
  const s = await check(oldStudent);
  assert.deepEqual([s.status, s.payRole, s.payWhy, s.price, s.canPay], ['pay', 'student', 'all', 60, true]);
  assert.equal(await status(newStudent), 'ok', 'הענקה ידנית');
  await payFor('old-student@test.dev', 60, 'student');
  assert.equal(await status(oldStudent), 'ok');
  // חשבון שהוא מורה פעיל משלם תמיד כמורה (נכנס תמיד כמורה) — גם כשלחץ "תלמיד"
  const asStudent = await signIn('new-teacher@test.dev', 'student');
  assert.equal(asStudent.profile.role, 'teacher');
  assert.equal(asStudent.status, 'ok');
});

await test('הערה לדף התשלום (תנאי ביטול) — מגיעה לתוכנה ולדף; מחיר 0 / תאריך שעבר / בלי שירות תשלום → "אי אפשר לשלם עכשיו"', async () => {
  await set({ payNote: 'ביטול עסקה תוך 14 יום — בפנייה במייל.' });
  const t = await check(oldTeacher);
  assert.equal(t.payNote, 'ביטול עסקה תוך 14 יום — בפנייה במייל.');
  assert.equal((await call('GET', '/v1/me', { token: await idToken('old-teacher@test.dev') })).body.pay.note, 'ביטול עסקה תוך 14 יום — בפנייה במייל.');
  await set({ teacherPrice: 0 });
  assert.equal((await check(oldTeacher)).canPay, false);
  assert.equal((await call('POST', '/v1/pay/start', { token: await idToken('old-teacher@test.dev'), body: {} })).status, 503);
  await set({ teacherPrice: 300, accessUntil: '2020-01-01' });
  assert.equal((await check(oldTeacher)).canPay, false, 'התאריך שהתשלום פותח עדיו כבר עבר');
  assert.equal((await call('POST', '/v1/pay/start', { token: await idToken('old-teacher@test.dev'), body: {} })).status, 503);
  await set({ accessUntil: '2027-08-31' });
  const noProvider = Object.assign({}, ENV, { PAY_PROVIDER: '' });
  const r = await call('POST', '/v1/access/check', { env: noProvider, body: { token: oldTeacher.token, machine: oldTeacher.machine } });
  assert.deepEqual([r.body.status, r.body.canPay], ['pay', false]);
  assert.equal((await call('GET', '/v1/admin/pay/impact', { token: admin, env: noProvider })).body.ready.teacher, false);
});

await test('בדיקת מערכת: מתג תשלום דולק בלי אפשרות לשלם — שורה אדומה; כשהכול מוגדר — ירוקה עם המצבים', async () => {
  const row = async env => (await call('GET', '/v1/admin/selftest?part=1', { token: admin, env })).body.checks.find(c => c.id === 'pay-mode');
  const good = await row(ENV);
  assert.deepEqual([good.state, good.detail], ['ok', 'תלמידים: לכולם · מורים: לכולם']);
  const bad = await row(Object.assign({}, ENV, { PAY_PROVIDER: '' }));
  assert.equal(bad.state, 'fail');
  assert.match(bad.detail, /אין שירות תשלום/);
});

await test('מורה משלם → נפתחים כל מחשבי המעבדה שברשימה שלו, ועד מספר העמדות שלו; מחשב מעבר למכסה — "אין עוד היתרים"', async () => {
  await set({ studentsFree: false, teachersPayAll: true, teacherPrice: 300, price: 60, accessUntil: '2027-08-31' });
  await call('POST', '/v1/admin/teacher', { token: admin, body: { create: true, email: 'lab-teacher@test.dev', name: 'דנה לוי', seats: 3 } });
  await call('POST', '/v1/admin/teacher', { token: admin, body: { email: 'lab-teacher@test.dev', until: '2027-08-31' } });   // כדי לחבר את המחשבים
  const labCode = (await call('GET', '/v1/admin/teacher?email=lab-teacher@test.dev', { token: admin })).body.teacher.code;
  const labs = [];
  for (let i = 1; i <= 3; i++) {
    const m = machine();
    const c = await call('POST', '/v1/station/claim', { body: { code: labCode, name: 'מעבדה · ' + i, machine: m } });
    assert.equal(c.body.status, 'ok', JSON.stringify(c.body));
    labs.push({ token: c.body.token, machine: m });
  }
  await call('POST', '/v1/admin/teacher', { token: admin, body: { email: 'lab-teacher@test.dev', until: '' } });   // עוד לא שילם
  for (const l of labs) assert.equal(await status(l), 'pay', 'כל המחשבים שברשימה סגורים עד התשלום');
  const row0 = (await call('GET', '/v1/admin/teacher?email=lab-teacher@test.dev', { token: admin })).body;
  assert.equal(row0.stations.length, 3, 'המחשבים נשארים ברשימה של המורה גם כשהם סגורים');
  await payFor('lab-teacher@test.dev', 300, 'teacher');
  for (const l of labs) {
    const r = await check(l);
    assert.equal(r.status, 'ok', 'אחרי התשלום — כל מחשב שברשימה נפתח, עם אותו כרטיס');
    assert.equal(readPass(r.pass).until, '2027-08-31');
  }
  // מספר המחשבים הוא מספר העמדות של המורה: מחשב רביעי לא נכנס (גם אחרי התשלום) עד שמוסיפים עמדות
  const extra = await call('POST', '/v1/station/claim', { body: { code: labCode, name: 'מעבדה · 4', machine: machine() } });
  assert.equal(extra.body.status, 'full');
  await call('POST', '/v1/admin/teacher', { token: admin, body: { email: 'lab-teacher@test.dev', seats: 4 } });
  const m4 = machine();
  const c4 = await call('POST', '/v1/station/claim', { body: { code: labCode, name: 'מעבדה · 4', machine: m4 } });
  assert.equal(c4.body.status, 'ok', 'עמדה נוספת ברשימה — נפתחת גם היא, בלי תשלום נוסף על החשבון');
  assert.equal(await status({ token: c4.body.token, machine: m4 }), 'ok');
});

await test('כל תלמיד משלם בעצמו — גם מי שמקושר למורה ששילם; תלמיד עצמאי יכול להתקשר למורה אחר כך, והתשלום שלו נשאר', async () => {
  const labCode = (await call('GET', '/v1/admin/teacher?email=lab-teacher@test.dev', { token: admin })).body.teacher.code;
  // תלמיד שנרשם עם קוד המורה (מקושר מההתחלה): המורה שילם — התלמיד עדיין צריך לשלם בעצמו
  const linked = await signIn('linked-pupil@test.dev', 'student');
  const lt = await idToken('linked-pupil@test.dev');
  await call('POST', '/v1/student/register', { token: lt, body: { fullName: 'יעל מקושרת', phone: '050-1111111' } });
  const j1 = await call('POST', '/v1/student/join', { token: lt, body: { code: labCode } });
  assert.equal(j1.body.status, 'ok', JSON.stringify(j1.body));
  const l1 = await check(linked);
  assert.deepEqual([l1.status, l1.payRole, l1.price], ['pay', 'student', 60], 'מקושר למורה ששילם — עדיין משלם על עצמו');
  assert.equal(l1.student.teacher.name, 'דנה לוי', 'הקישור למורה קיים גם לפני התשלום');
  await payFor('linked-pupil@test.dev', 60, 'student');
  const l2 = await check(linked);
  assert.deepEqual([l2.status, l2.student.mode, l2.student.teacher.name], ['ok', 'teacher', 'דנה לוי']);
  // תלמיד שנרשם עצמאי (בלי מורה) ושילם: אחר כך מתקשר למורה עם הקוד — מהתוכנה, עם הכרטיס שלו — והתשלום נשאר
  const solo = await signIn('solo-pupil@test.dev', 'student');
  const stok = await idToken('solo-pupil@test.dev');
  await call('POST', '/v1/student/register', { token: stok, body: { fullName: 'עומר עצמאי', phone: '050-2222222' } });
  await call('POST', '/v1/student/mode', { token: stok, body: { mode: 'independent' } });
  assert.deepEqual([(await check(solo)).status, (await check(solo)).student.mode], ['pay', 'independent']);
  await payFor('solo-pupil@test.dev', 60, 'student');
  assert.equal(await status(solo), 'ok');
  const app = { 'x-dsviz-access': solo.token, 'x-dsviz-machine': solo.machine };
  const j2 = await call('POST', '/v1/student/join', { headers: app, body: { code: labCode } });
  assert.equal(j2.body.status, 'ok', JSON.stringify(j2.body));
  const s2 = await check(solo);
  assert.deepEqual([s2.status, s2.student.mode, s2.student.teacher.name, readPass(s2.pass).until], ['ok', 'teacher', 'דנה לוי', '2027-08-31'], 'התקשר למורה — ונשאר פתוח, בלי תשלום נוסף');
  // תלמיד עצמאי שעוד לא שילם יכול להתקשר למורה כבר עכשיו (מהתוכנה או מהדף) — הקישור לא פותח את המאגר, רק התשלום
  const later = await signIn('later-pupil@test.dev', 'student');
  await call('POST', '/v1/student/register', { token: await idToken('later-pupil@test.dev'), body: { fullName: 'נועה אחר-כך', phone: '050-3333333' } });
  await call('POST', '/v1/student/mode', { token: await idToken('later-pupil@test.dev'), body: { mode: 'independent' } });
  const j3 = await call('POST', '/v1/student/join', { headers: { 'x-dsviz-access': later.token, 'x-dsviz-machine': later.machine }, body: { code: labCode } });
  assert.equal(j3.body.status, 'ok', JSON.stringify(j3.body));
  const s3 = await check(later);
  assert.deepEqual([s3.status, s3.student.mode, s3.student.teacher.name], ['pay', 'teacher', 'דנה לוי']);
  // המורה רואה את שלושתם ברשימה שלו
  const mine = (await call('GET', '/v1/admin/students', { token: admin })).body.students.filter(x => x.teacher === 'lab-teacher@test.dev').map(x => x.email).sort();
  assert.deepEqual(mine, ['later-pupil@test.dev', 'linked-pupil@test.dev', 'solo-pupil@test.dev']);
  await set({ studentsFree: false, teachersPayAll: true });
});

await test('מכבים הכול → כולם פתוחים שוב בלי תשלום (גם מי שלא שילם), בלי להתחבר מחדש', async () => {
  await set({ studentsFree: true, teachersPayAll: false, studentsPayNew: false, teachersPayNew: false });
  for (const who of [oldTeacher, oldStation, newTeacher, newTeacher.station, oldStudent, newStudent]) assert.equal(await status(who), 'ok');
  assert.equal(readPass((await check(oldTeacher)).pass).until, '');
  const row = (await call('GET', '/v1/admin/selftest?part=1', { token: admin })).body.checks.find(c => c.id === 'pay-mode');
  assert.deepEqual([row.state, row.detail], ['ok', 'כבוי — הכול בחינם']);
});

await test('payReason / paidUntil: חשבון בלי תאריך הרשמה (נרשם לפני שהיכולת נבנתה) הוא תמיד "קיים"', async () => {
  const s = { studentsFree: true, studentsPayNew: true, studentsPayNewFrom: '2026-12-31T00:00:00.000Z', teachersPayNew: true, teachersPayNewFrom: '2026-12-31T00:00:00.000Z' };
  assert.equal(payReason(s, 'student', { lastSignIn: '2027-01-05T00:00:00Z' }), '');
  // מי שעוד לא נכנס מהתוכנה אף פעם (חשבון חדש לגמרי, או נרשם רק בדפדפן) — חדש: גם דף התשלום בדפדפן יודע את זה
  assert.equal(payReason(s, 'student', null), 'new');
  assert.equal(payReason(s, 'student', { fullName: 'נרשם בדפדפן', registeredAt: '2027-01-05T00:00:00.000Z' }), 'new');
  assert.equal(payReason({ studentsFree: true }, 'student', null), '', 'כשהמתג כבוי — בחינם');
  assert.equal(payReason({ studentsFree: true, studentsPayNew: true, studentsPayNewFrom: '' }, 'student', null), '');
  assert.equal(payReason(s, 'student', { firstSignIn: '2027-01-05T00:00:00.000Z' }), 'new');
  assert.equal(payReason(s, 'student', { firstSignIn: '2026-12-30T23:00:00.000Z' }), '');
  assert.equal(payReason(s, 'teacher', { createdAt: '2027-02-01T00:00:00.000Z' }), 'new');
  assert.equal(payReason(s, 'teacher', { createdAt: '2026-01-01T00:00:00.000Z' }), '');
  assert.equal(payReason(Object.assign({}, s, { studentsFree: false }), 'student', {}), 'all');
  assert.equal(payReason(Object.assign({}, s, { teachersPayAll: true }), 'teacher', { createdAt: '2020' }), 'all');
  assert.equal(paidUntil({ accessUntil: '2999-01-01' }), '2999-01-01');
  assert.equal(paidUntil({ accessUntil: '2020-01-01' }), '');
  assert.equal(teacherUnpaid(Object.assign({}, s, { teachersPayAll: true }), { accessUntil: '2999-01-01' }), '');
});

console.log(`\n${passed} בדיקות עברו${process.exitCode ? ' — יש כישלונות' : ''}`);
