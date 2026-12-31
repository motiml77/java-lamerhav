// תרחיש שלם של "שיעורי בית" — מקצה לקצה, עם כל הנתונים במקום הנכון:
//   המורה — בדף האמיתי (/account → console.js) ב-Chromium: יוצרת שיעורי בית בטופס (עכבר ומקלדת), רואה את הטבלה, המונים,
//            "באיחור", סיכום התלמידים, נותנת ציון, עורכת, מוחקת, ומוחקת כיתה.
//   התלמידים — בקוד האמיתי של הלקוח (tools/test/access/HomeworkFlowIt.java: Account / Submit / BankHomework, חלון המאגר ב-Swing),
//            כל אחד במחשב משלו: מקבלים, מגישים (גם בלי אינטרנט — נשלח לבד), רואים ציון; עמדת מחשב ותלמיד עצמאי — בלי שיעורי בית.
//   כיתה של 34 תלמידים בשתי כיתות + בלי כיתה, 3 תלמידים עצמאיים, עמדת מחשב. מה שמצופה מחושב כאן בנפרד מהנתונים שנוצרו
//   (לא מהשרת) ומושווה למה שהדף והלקוח מציגים.
// מריצים:  npm run test:homework  (tools/test/access/homework-flow.sh בונה את הלקוח ומריץ את הקובץ הזה בתוך האמולטור)
// צילומי מסך: HW_SHOTS (ברירת מחדל test/shots/homework)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import readline from 'node:readline';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../src/access/firestore.js';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const PORT = 8790, BASE = `http://127.0.0.1:${PORT}`, PROXY_PORT = 8791;
const AUTH = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const FS = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8181';
const SHOTS = process.env.HW_SHOTS || join(here, 'shots', 'homework');
const JAVA_CP = process.env.HW_JAVA_CP, WORK = process.env.HW_WORK_DIR, LIB = process.env.HW_LIB;
const BANK = process.env.HW_BANK || join(here, '../../bank');
if (!JAVA_CP || !WORK || !LIB) { console.error('מריצים דרך: npm run test:homework'); process.exit(2); }
mkdirSync(SHOTS, { recursive: true });
mkdirSync(WORK, { recursive: true });
const store = db({ FIRESTORE_EMULATOR_HOST: FS, FIREBASE_PROJECT_ID: 'demo-dsviz' });

// ------------------------------------------------------------------ תוצאות
let pass = 0, fail = 0;
const failures = [];
/** בדיקה רכה: נרשמת, וההמשך רץ (כדי לראות את כל מה שלא עובד, לא רק את הראשון) */
function check(name, ok, got) {
  if (ok) { pass++; console.log('  ok   ' + name); } else { fail++; failures.push(name); console.log('  FAIL ' + name + (got === undefined ? '' : '  ← ' + (typeof got === 'string' ? got : JSON.stringify(got)))); }
  return ok;
}
async function step(name, fn) {
  console.log('\n— ' + name);
  try { await fn(); } catch (e) { fail++; failures.push(name + ' (חריגה)'); console.log('  FAIL ' + name + ': ' + (e && e.stack || e)); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 10000, every = 250) {
  const end = Date.now() + ms;
  let v;
  while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(every); }
  return v;
}

// ------------------------------------------------------------------ זמנים (שעון ישראל)
function israelParts(ms) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map(x => [x.type, x.value]));
}
function day(n) {
  const p = israelParts(Date.now());
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day + n)).toISOString().slice(0, 10);
}
/** סוף יום ההגשה: חצות שאחרי due, שעון ישראל */
function dueEnd(due) {
  const [y, m, d] = due.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d + 1);
  const p = israelParts(guess);
  return guess - (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - guess);
}
const dueText = due => { const [, m, d] = due.split('-'); return `${+d}.${+m}`; };
const todayDM = () => { const p = israelParts(Date.now()); return `${+p.day}.${+p.month}`; };

// ------------------------------------------------------------------ המאגר — ישירות מקובצי bank/ (לא מהעותק שבשרת)
const TOPIC = Object.fromEntries(JSON.parse(readFileSync(join(BANK, 'topics.json'), 'utf8')).topics.map(t => [t.id, t.title]));
const LEVEL = { easy: 'קל', medium: 'בינוני', hard: 'קשה' };
/** כמה שאלות יש בנושא (לפי הקבצים במאגר — כך שאלה חדשה במאגר לא שוברת את הבדיקה) */
const topicCount = id => readdirSync(join(BANK, id)).filter(f => f.endsWith('.json')).length;
function Q(id) {
  const j = JSON.parse(readFileSync(join(BANK, id.split('-')[0], id + '.json'), 'utf8'));
  return { id, title: j.title, topicId: j.topic, topic: TOPIC[j.topic], level: LEVEL[j.level] };
}

// ------------------------------------------------------------------ השרת המקומי, האמולטור, ו"שרת ישן" (proxy)
await fetch(`http://${FS}/emulator/v1/projects/demo-dsviz/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`http://${AUTH}/emulator/v1/projects/demo-dsviz/accounts`, { method: 'DELETE' });
const server = spawn(process.execPath, [join(here, '../tools/dev-server.mjs')], { env: Object.assign({}, process.env, { PORT: String(PORT), ADMIN_EMAILS: 'admin@test.dev' }), stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(res => server.stdout.on('data', d => { if (String(d).includes('dev server')) res(); }));
// שרת ישן: אותו שרת, רק בלי homework בתשובה של /v1/student/work ובלי 'homework' ב-features (כמו לפני הפיצ'ר)
const oldServer = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = Object.assign({}, req.headers);
  delete headers.host;
  delete headers['content-length'];
  const r = await fetch(BASE + req.url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
  let text = await r.text();
  try {
    const j = JSON.parse(text);
    if (req.url.startsWith('/v1/student/work')) delete j.homework;
    if (Array.isArray(j.features)) j.features = j.features.filter(f => f !== 'homework');
    text = JSON.stringify(j);
  } catch (e) { /* לא JSON */ }
  res.writeHead(r.status, { 'content-type': r.headers.get('content-type') || 'application/json' });
  res.end(text);
});
await new Promise(res => oldServer.listen(PROXY_PORT, '127.0.0.1', res));

function javaHash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0; return h; }
/** אותו uid כמו AccountIt.idToken (הדפדפן המדומה של הלקוח) — כדי שהתלמיד יהיה אותו חשבון בשני הצדדים */
async function idToken(email, name) {
  const claims = { sub: 'uid-' + Math.abs(javaHash(email)), email, email_verified: true, name: name || '' };
  const r = await fetch(`http://${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=fake-api-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ postBody: 'id_token=' + encodeURIComponent(JSON.stringify(claims)) + '&providerId=google.com', requestUri: 'http://localhost', returnSecureToken: true }),
  });
  return (await r.json()).idToken;
}
async function call(method, path, body, headers = {}) {
  const r = await fetch(BASE + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, headers), body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}
async function api(method, path, body, headers = {}) {
  const r = await call(method, path, body, headers);
  if (r.status >= 400) throw new Error(path + ' ' + r.status + ' ' + JSON.stringify(r.json));
  return r.json;
}
const bearer = t => ({ authorization: 'Bearer ' + t });
const mid = () => randomBytes(16).toString('hex');

// ------------------------------------------------------------------ "התלמיד": הלקוח האמיתי (Java), בפקודות
const jenv = Object.assign({}, process.env);
delete jenv.JAVA_TOOL_OPTIONS;
const javaArgs = ['-Dstdout.encoding=UTF-8', '-Dfile.encoding=UTF-8', '-cp', JAVA_CP, 'il.lamerhav.dsviz.HomeworkFlowIt', BASE, AUTH, WORK, join(SHOTS, 'swing'), LIB, BANK];
const java = process.env.DISPLAY ? spawn('java', javaArgs, { env: jenv }) : spawn('xvfb-run', ['-a', '-s', '-screen 0 1600x1000x24', 'java', ...javaArgs], { env: jenv });
const pending = new Map();
let seq = 0, javaExited = false;
readline.createInterface({ input: java.stdout }).on('line', line => {
  if (line.startsWith('@@ ')) {
    const r = JSON.parse(line.slice(3));
    const p = pending.get(r.id);
    if (p) { pending.delete(r.id); p(r); }
  } else if (line.trim()) console.log('  [java] ' + line);
});
readline.createInterface({ input: java.stderr }).on('line', line => { if (line.trim() && !/^Picked up/.test(line)) console.log('  [java!] ' + line); });
java.on('exit', code => { javaExited = true; for (const p of pending.values()) p({ ok: false, error: 'java exited ' + code }); pending.clear(); });
const ready = new Promise(res => pending.set(0, res));
/** פקודה ללקוח (HomeworkFlowIt) — מחכה לתשובה */
function J(cmd, args = {}, ms = 120000) {
  if (javaExited) return Promise.reject(new Error('java exited'));
  const id = ++seq;
  return new Promise((res, rej) => {
    const t = setTimeout(() => { pending.delete(id); rej(new Error('timeout: ' + cmd)); }, ms);
    pending.set(id, r => { clearTimeout(t); if (r.ok) res(r); else rej(new Error(cmd + ': ' + r.error)); });
    java.stdin.write(JSON.stringify(Object.assign({ id, cmd }, args)) + '\n');
  });
}
const boot = await ready;
console.log('הלקוח מוכן · מראה החלון: ' + boot.laf);

// ------------------------------------------------------------------ הנתונים: מורה, שתי כיתות, 34 תלמידים, עצמאיים, עמדה
const T = { email: 'tamar.shalev@school.test', name: 'תמר שלו' };
const admin = await idToken('admin@test.dev', 'מנהל');
await api('POST', '/v1/admin/teacher', { create: true, email: T.email, name: T.name, school: 'תיכון הדר', seats: 6 }, bearer(admin));
const code = (await api('GET', '/v1/admin/teacher?email=' + T.email, null, bearer(admin))).teacher.code;
const tt = await idToken(T.email, T.name);
const C1 = (await api('POST', '/v1/me/class', { op: 'create', name: 'יא 1' }, bearer(tt))).id;
const C2 = (await api('POST', '/v1/me/class', { op: 'create', name: 'יא 2' }, bearer(tt))).id;
const CLASSNAME = { [C1]: 'יא 1', [C2]: 'יא 2' };
const N1 = ['נועה כהן', 'איתי לוי', 'מאיה פרץ', 'יונתן מזרחי', 'אורי ביטון', 'גיל אדלר', 'דנה גולן', 'הדר שמש', 'זיו רוזן', 'חן ברק', 'טל אלון', 'ליה נחום', 'מיכל סער', 'נדב קדם'];
const N2 = ['שירה אברהם', 'אביב חזן', 'בר יוסף', 'גלעד שגיא', 'דור עמר', 'הילה צור', 'ורד מור', 'זהר דגן', 'חיים לב', 'יעל רז', 'כרמל אור', 'לירון בן דוד', 'מתן שחר', 'נגה פז'];
const N0 = ['עומר דהן', 'ענבל גל', 'רון תמיר', 'שקד אילן', 'תום הלל', 'אלה ניר'];
const NI = ['פלג ארד', 'קרן ויס', 'רותם שני'];
/** הצד שלנו של הנתונים: מי בכל כיתה, ומה כל אחד הגיש (מתי, כמה פעמים, ציון, האם המורה פתחה) */
const ST = {};
let phone = 0;
async function addStudent(email, name, classId, independent) {
  const tok = await idToken(email, name);
  await api('POST', '/v1/student/register', { fullName: name, phone: '05' + String(20000000 + ++phone) }, bearer(tok));
  if (independent) await api('POST', '/v1/student/mode', { mode: 'independent' }, bearer(tok));
  else {
    await api('POST', '/v1/student/join', { code }, bearer(tok));
    if (classId) await api('POST', '/v1/me/member', { op: 'move', student: email, classId }, bearer(tt));
  }
  ST[email] = { email, name, classId: independent ? null : classId, independent: !!independent, member: !independent, subs: {} };
}
const E1 = N1.map((n, i) => `c1.s${i}@hw.test`), E2 = N2.map((n, i) => `c2.s${i}@hw.test`), E0 = N0.map((n, i) => `nc.s${i}@hw.test`), EI = NI.map((n, i) => `ind.s${i}@hw.test`);
for (let i = 0; i < N1.length; i++) await addStudent(E1[i], N1[i], C1);
for (let i = 0; i < N2.length; i++) await addStudent(E2[i], N2[i], C2);
for (let i = 0; i < N0.length; i++) await addStudent(E0[i], N0[i], '');
for (let i = 0; i < NI.length; i++) await addStudent(EI[i], NI[i], null, true);
// התלמידים שמחוברים בלקוח האמיתי, כל אחד במחשב משלו
const K1 = E1[0], K2 = E1[1], K3 = E1[2], K4 = E1[3], K5 = E2[0], K6 = E0[0], I1 = EI[0];
const DANA = E1[6], URI = E1[4], NOGA = E2[13];   // דנה — "בזמן" ואז הגשה חוזרת אחרי המועד; אורי — הגיש לפני שיעורי הבית; נגה — לא הגישה כלום
const nameOf = e => ST[e].name;
console.log(`נתונים: ${E1.length + E2.length + E0.length} תלמידים משויכים (יא 1: ${E1.length}, יא 2: ${E2.length}, בלי כיתה: ${E0.length}), ${EI.length} עצמאיים`);

// תלמיד "מהתוסף" בלי ה-Java (להגשות של שאר הכיתה) — אותה כניסה של התוסף: exchange + redeem
const plugCache = {};
async function plug(email) {
  if (plugCache[email]) return plugCache[email];
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const ex = await api('POST', '/v1/auth/exchange', { idToken: await idToken(email, nameOf(email)), role: 'student', challenge });
  const m = mid();
  const r = await api('POST', '/v1/auth/redeem', { code: ex.code, verifier, machine: m, machineName: 'מחשב בבית', client: 'test', caps: ['register', 'classroom'] });
  return (plugCache[email] = { 'x-dsviz-access': r.token, 'x-dsviz-machine': m });
}
const subId = (email, bankId) => 'u' + createHash('sha256').update([T.email, email, bankId].join('|')).digest('hex').slice(0, 30);
/** mark — הסימן בתא כשאין ציון: ✓ (בדיקת ההרצה: הפלט תואם) / • (בלי בדיקת הרצה — Submit.send בלי check) */
function record(email, bankId, at, mark = '•') {
  const s = ST[email], p = s.subs[bankId];
  s.subs[bankId] = { at: at || new Date().toISOString(), n: (p ? p.n : 0) + 1, grade: p ? p.grade : null, gradedN: p ? p.gradedN : 0, seen: false, mark };
}
function setGrade(email, bankId, g) { const w = ST[email].subs[bankId]; w.grade = g; w.gradedN = w.n; w.seen = true; }
async function httpSubmit(email, bankId) {
  const q = Q(bankId);
  const r = await api('POST', '/v1/submit', { exercise: { source: 'bank', bankId, topic: q.topic, title: q.title, level: q.level }, files: [{ path: 'Targil.java', text: 'public class Targil { }\n' }],
    main: 'Targil.java', app: 'IntelliJ IDEA', check: { ran: true, compiles: true, output: '1', expected: '1', outputMatch: true } }, await plug(email));
  record(email, bankId, r.at, '✓');
  return r;
}
async function javaSubmit(email, bankId, tag) {
  const r = await J('submit', { q: bankId, tag: tag || '' });
  if (r.status === 'ok') record(email, bankId, r.at);
  return r;
}
async function apiGrade(email, bankId, g) {
  await api('POST', '/v1/me/submission/grade', { id: subId(email, bankId), grade: g }, bearer(tt));
  setGrade(email, bankId, g);
}

// ------------------------------------------------------------------ שיעורי הבית — הצד שלנו, ומה מצופה
const A = { key: 'A', classId: C1, items: ['stack-copy-greater', 'stack-brackets', 'queue-copy-contains'], due: day(-5), title: 'מחסנית ותור — חזרה' };
const B = { key: 'B', classId: '', items: ['list-length-sum', 'tree-count-sum'], due: '', title: '' };
const C = { key: 'C', classId: C2, items: ['recursion-digits', 'recursion-binary'], due: day(6), title: 'רקורסיה' };
const D = { key: 'D', classId: '', items: ['strings-anagram'], due: day(10), title: 'מחרוזות' };
let HW = [];   // מהחדש לישן (כמו בשרת)
const titleOf = h => h.title || 'שיעורי בית ' + h.day;
const members = () => Object.values(ST).filter(s => s.member);
const hwOf = s => (s.member ? HW.filter(h => !h.classId || h.classId === s.classId) : []);
const isLate = (h, w) => !!h.due && !!w && Date.parse(w.at) > dueEnd(h.due);
function totals(s) {
  let total = 0, done = 0, late = 0;
  const g = [];
  for (const h of hwOf(s)) for (const id of h.items) {
    total++;
    const w = s.subs[id];
    if (!w) continue;
    done++;
    if (isLate(h, w)) late++;
    if (w.grade != null) g.push(w.grade);
  }
  return { total, done, late, avg: g.length ? Math.round(g.reduce((a, b) => a + b, 0) / g.length) : null };
}
const assigned = h => members().filter(s => !h.classId || s.classId === h.classId);
function stats(h) {
  let full = 0, part = 0, waiting = 0, unseen = 0;
  const list = assigned(h);
  for (const s of list) {
    let k = 0;
    for (const id of h.items) { const w = s.subs[id]; if (!w) continue; k++; if (w.grade == null) waiting++; if (!w.seen) unseen++; }
    if (k === h.items.length) full++; else if (k) part++;
  }
  return { n: list.length, full, part, waiting, unseen };
}
function tabUnseen() {
  let n = 0;
  for (const s of members()) {
    const ids = new Set(hwOf(s).flatMap(h => h.items));
    for (const [id, w] of Object.entries(s.subs)) if (!w.seen && ids.has(id)) n++;
  }
  return n;
}
/** מה שהשרת צריך לשלוח לתלמיד (/v1/student/work → homework) — מחושב מהנתונים שלנו */
function expectedHomework(email) {
  const s = ST[email];
  return hwOf(s).map(h => ({ id: h.id, title: titleOf(h), due: h.due, items: h.items.map(id => { const q = Q(id), w = s.subs[id]; return { bankId: id, title: q.title, topic: q.topic, level: q.level, done: !!w, grade: w ? w.grade : null }; }) }));
}
const gotHomework = list => (list || []).map(h => ({ id: h.id, title: h.title, due: h.due, items: h.items.map(i => ({ bankId: i.bankId, title: i.title, topic: i.topic, level: i.level, done: i.done, grade: i.grade })) }));
/** מה שהלקוח (BankHomework) צריך להציג: אותו דבר, ובכל שאלה גם המצב ברשימה */
function expectedClient(email, waitingIds = []) {
  return expectedHomework(email).map(h => ({ id: h.id, title: h.title, due: h.due, items: h.items.map(i => ({ bankId: i.bankId, title: i.title, topic: i.topic, level: i.level,
    done: i.done, waiting: !i.done && waitingIds.includes(i.bankId), grade: i.grade, status: i.done ? (i.grade != null ? 'ציון ' + i.grade : '✓ הוגש') : waitingIds.includes(i.bankId) ? 'נשמר במחשב — יישלח כשיהיה אינטרנט' : 'להגשה' })) }));
}
const gotClient = hw => (hw ? hw.sheets.map(s => ({ id: s.id, title: s.title, due: s.due, items: s.items.map(i => ({ bankId: i.bankId, title: i.title, topic: i.topic, level: i.level, done: i.done, waiting: i.waiting, grade: i.grade, status: i.status })) })) : null);

// ------------------------------------------------------------------ הדפדפן: המורה
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, locale: 'he-IL' });
const pageErrors = [];
ctx.on('page', p => { p.on('pageerror', e => pageErrors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) pageErrors.push('console: ' + m.text()); }); });
const page = await ctx.newPage();
const shot = (p, name, full = true) => p.screenshot({ path: join(SHOTS, name + '.png'), fullPage: full });
async function googlePopup(p, sel, email, name) {
  const [popup] = await Promise.all([p.waitForEvent('popup'), p.click(sel)]);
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
async function gotoHw(p = page) {
  await p.goto(BASE + '/account');
  await p.waitForSelector('#tab-hw', { timeout: 30000 });
  await p.click('#tab-hw');
  await p.waitForSelector('#hw-list, #hw-empty, .con-pane .empty');
}
async function openGrid(h, p = page) {
  await gotoHw(p);
  const row = p.locator(`.hw-row[data-id="${h.id}"]`);
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
  await p.waitForSelector('#hw-grid');
}
async function readRow(h, p = page) {
  return p.evaluate(id => {
    const r = document.querySelector(`.hw-row[data-id="${id}"]`);
    if (!r) return null;
    const t = sel => { const e = r.querySelector(sel); return e ? e.textContent.trim() : null; };
    return { title: t('.hw-t b'), cls: t('.hw-c'), n: t('.hw-n'), due: t('.hw-d'), pastDue: !!r.querySelector('.hw-d .pill'), pt: t('.hw-pt'), part: t('.hw-part'), waiting: t('.hw-w'), dot: t('.hw-t .newdot') };
  }, h.id);
}
async function readGrid(p = page) {
  return p.evaluate(() => {
    const t = document.querySelector('#hw-grid');
    if (!t) return null;
    const cols = [...t.querySelectorAll('thead th.gcol')].map(th => ({ title: th.querySelector('.gt').textContent, count: th.querySelector('.gc').firstChild.textContent, dot: (th.querySelector('.gc .newdot') || {}).textContent || '' }));
    const rows = [...t.querySelectorAll('tbody tr')].map(tr => ({
      name: tr.querySelector('th.gname .gn').textContent, left: !!tr.querySelector('th.gname .pill'),
      sum: tr.querySelectorAll('td.gsum')[0].textContent, avg: tr.querySelectorAll('td.gsum')[1].textContent,
      cells: [...tr.querySelectorAll('td.gcell')].map(td => { const b = td.querySelector('button.g'); return b ? { text: b.textContent, late: b.classList.contains('late'), isNew: b.classList.contains('new'), graded: b.classList.contains('graded') } : null; }),
    }));
    return { cols, rows };
  });
}
const collator = new Intl.Collator('he', { numeric: true });
/** הטבלה שמצופה לשיעורי בית h: שורה לכל תלמיד פעיל שקיבל אותם (לפי הא"ב), תא לכל שאלה */
function expectedGrid(h) {
  const list = assigned(h).sort((a, b) => collator.compare(a.name, b.name));
  return {
    cols: h.items.map(id => ({ title: Q(id).title, count: `${list.filter(s => s.subs[id]).length}/${list.length}`, dot: String(list.filter(s => s.subs[id] && !s.subs[id].seen).length || '') })),
    rows: list.map(s => {
      const mine = h.items.filter(id => s.subs[id]);
      const g = mine.map(id => s.subs[id].grade).filter(x => x != null);
      return { name: s.name, left: false, sum: `${mine.length}/${h.items.length}`, avg: g.length ? String(Math.round(g.reduce((a, b) => a + b, 0) / g.length)) : '—',
        cells: h.items.map(id => { const w = s.subs[id]; return w ? { text: w.grade != null ? String(w.grade) : w.mark, late: isLate(h, w), isNew: !w.seen, graded: w.grade != null } : null; }) };
    }),
  };
}
function diffGrid(exp, got) {
  const out = [];
  if (!got) return ['אין טבלה'];
  if (!eq(exp.cols, got.cols)) out.push('עמודות: מצופה ' + JSON.stringify(exp.cols) + ' · בדף ' + JSON.stringify(got.cols));
  if (exp.rows.length !== got.rows.length) out.push(`שורות: מצופה ${exp.rows.length} · בדף ${got.rows.length}`);
  for (let i = 0; i < Math.max(exp.rows.length, got.rows.length); i++) if (!eq(exp.rows[i], got.rows[i])) out.push('שורה ' + i + ': מצופה ' + JSON.stringify(exp.rows[i]) + ' · בדף ' + JSON.stringify(got.rows[i]));
  return out;
}
async function checkGrid(h, label) {
  await openGrid(h);
  const d = diffGrid(expectedGrid(h), await readGrid());
  check(`${label}: הטבלה של "${titleOf(h)}" — כל תלמיד בשורה שלו, כל שאלה בעמודה שלה, ✓ / ציון / באיחור / חדש כמו בנתונים`, !d.length, d.slice(0, 4).join(' | '));
  const st = stats(h), r = await readRow(h);
  const want = { pt: `הגישו ${st.full} מתוך ${st.n}`, part: st.part ? `· ${st.part} בחלקן` : null, waiting: st.waiting ? `ממתינות לציון ${st.waiting}` : '—', dot: st.unseen ? String(st.unseen) : null };
  const got = { pt: r && r.pt, part: r && r.part, waiting: r && r.waiting, dot: r && r.dot };
  check(`${label}: המונים בשורה של "${titleOf(h)}" (הגישו / בחלקן / ממתינות לציון / חדשות)`, eq(want, got), { want, got });
  const tab = await page.evaluate(() => (document.querySelector('#tab-hw .newdot') || {}).textContent || '');
  check(`${label}: על הטאב "שיעורי בית" — מספר ההגשות החדשות (${tabUnseen()})`, tab === String(tabUnseen() || ''), tab);
}
async function readSummary(p = page) {
  return p.evaluate(() => [...document.querySelectorAll('#hw-sum tbody tr')].map(tr => {
    const tds = [...tr.children];
    const nums = tds.filter(td => td.classList.contains('num')).map(td => td.textContent.trim());
    return { name: tds[0].textContent.trim(), cls: (tds[1] && tds[1].classList.contains('sub')) ? tds[1].textContent.trim() : null, done: nums[0], late: nums[1], avg: nums[2], squares: [...tr.querySelectorAll('.hw-sq')].map(x => x.className.replace('hw-sq ', '')) };
  }));
}
async function readStudentsTable(p = page) {
  return p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.con-table tbody tr')].filter(tr => tr.querySelector('td.hwcol'))
    .map(tr => [tr.querySelector('td:first-child b').textContent.trim(), { hw: tr.querySelector('td.hwcol').textContent.trim(), avg: tr.querySelector('td.avg').textContent.trim(), subs: tr.querySelector('td.num').textContent.trim() }])));
}
async function noHorizontalScroll(p) {
  return p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth }));
}
/** אילו מהתלמידים מקבלים מהשרת אילו שיעורי בית — לכל 34 + העצמאיים, בבקשה של הדף (Google) */
async function serverHomeworkFor(email) {
  const r = await api('GET', '/v1/student/work', null, bearer(await idToken(email, nameOf(email))));
  return r;
}
async function checkAllStudents(label) {
  const bad = [];
  for (const s of Object.values(ST)) {
    if (s.deleted) continue;
    const r = await serverHomeworkFor(s.email);
    if (!eq(gotHomework(r.homework), expectedHomework(s.email))) bad.push(s.name + ': ' + JSON.stringify(gotHomework(r.homework)).slice(0, 300));
  }
  check(`${label}: מה שהשרת שולח לכל ${Object.values(ST).filter(s => !s.deleted).length} התלמידים (מי מקבל אילו שיעורי בית, השאלות, השמות, הנושאים, הרמות, מה הוגש, הציון) — בדיוק לפי הכיתה`, !bad.length, bad.slice(0, 3).join(' || '));
}
/** הלקוח של תלמיד (במחשב שלו): מסנכרן, ומשווה את מה ש-BankHomework מציג למה שמצופה */
async function checkClient(pc, email, label, waitingIds = []) {
  await J('use', { pc, user: 'u' });
  const r = await J('sync');
  const exp = expectedClient(email, waitingIds);
  const got = gotClient(r.hw);
  check(`${label}: הלקוח של ${nameOf(email)} (${ST[email].classId ? CLASSNAME[ST[email].classId] : ST[email].member ? 'בלי כיתה' : 'עצמאי'}) מציג בדיוק את שיעורי הבית שלו`, exp.length ? eq(exp, got) : got === null, { exp, got });
  return r;
}

// ================================================================== התרחיש
await step('0. הכנה: התלמידים מתחברים בלקוח האמיתי (כל אחד במחשב משלו), עמדת מחשב, תלמיד עצמאי; הגשות שהיו לפני שיעורי הבית', async () => {
  for (const [pc, email] of [['pcK1', K1], ['pcK2', K2], ['pcK3', K3], ['pcK4', K4], ['pcK5', K5], ['pcK6', K6], ['pcI1', I1]]) {
    await J('use', { pc, user: 'u' });
    const r = await J('signin', { email });
    check(`${nameOf(email)} נכנס עם Google בלקוח` + (ST[email].member ? ' — משויך למורה תמר שלו' : ' — עצמאי'),
      r.status === 'ok' && (ST[email].member ? r.mode === 'student' && r.teacher === T.name : r.mode === ''), r);
  }
  await J('use', { pc: 'lab', user: 'kid' });
  const st = await J('station', { code, name: 'מעבדה · עמדה 7' });
  check('עמדת מחשב מחוברת לכיתה', st.status === 'ok' && st.mode === 'station', st);
  // מאיה (בלקוח) ואורי (מהתוסף) הגישו שאלות של שיעורי הבית A עוד לפני שהמורה נתנה אותם
  await J('use', { pc: 'pcK3', user: 'u' });
  const r3 = await javaSubmit(K3, 'stack-copy-greater', 'before');
  check('מאיה מגישה מהלקוח (לפני שיש שיעורי בית) — הוגש', r3.status === 'ok' && r3.title === Q('stack-copy-greater').title && r3.topic === 'מחסנית' && r3.level === 'קל', r3);
  await httpSubmit(URI, 'stack-brackets');
  // דנה הגישה "בזמן" — לפני המועד של A (הגשה מלפני שבוע: הזמן בתקציר אצל המורה מוקדם מהמועד)
  await httpSubmit(DANA, 'queue-copy-contains');
  const early = new Date(dueEnd(A.due) - 3 * 86400000).toISOString();
  await store.update('members/' + T.email + '~' + DANA, { ['work.' + subId(DANA, 'queue-copy-contains') + '.at']: early });
  ST[DANA].subs['queue-copy-contains'].at = early;
  // הלקוח של יונתן: חלון המאגר בלי שיעורי בית — אין כפתור, והחלון כמו תמיד (חיפוש עם רמז, עץ הנושאים)
  await J('use', { pc: 'pcK4', user: 'u' });
  await J('sync');
  let w = await J('win.open');
  check('בלי שיעורי בית: אין כפתור בחלון המאגר', w.open && !w.button, w);
  check('החלון במראה של ההתקנה (FlatLaf)', /FlatLaf/.test(w.laf), w.laf);
  w = await J('win.focus', { on: 'tree' });
  check('החיפוש ריק ובלי פוקוס — הרמז "חיפוש שאלה…" מצויר בתיבה', w.searchText === '' && w.searchHint === 'חיפוש שאלה…' && !w.searchFocused && w.searchInk > 40, { text: w.searchText, hint: w.searchHint, focused: w.searchFocused, ink: w.searchInk, focus: w.focusOwner });
  w = await J('win.toggle', { topic: 'stack' });
  check('עץ הנושאים: פתיחת "מחסנית" מציגה את השאלות שלו (בלי תגית ש״ב)', w.tree.includes('TOPIC stack open 0/' + topicCount('stack')) && w.tree.filter(x => x.startsWith('Q stack-')).length === topicCount('stack') && !w.tree.some(x => / hw/.test(x)), w.tree);
  w = await J('win.search', { text: 'סוגריים' });
  check('חיפוש "סוגריים" — העץ מסונן (השאלה "סוגריים מאוזנים" בפנים, רוב השאלות לא)', w.tree.includes('Q stack-brackets medium') && w.tree.filter(x => x.startsWith('Q ')).length < 10, w.tree);
  w = await J('win.search', { text: '' });
  await J('win.focus', { on: 'tree' });
  await J('win.shot', { name: 'w0-no-homework' });
});

await step('1. המורה יוצרת שיעורי בית בדף: A לכיתה יא 1 (3 שאלות, מועד שעבר, כותרת) בעכבר, B לכל התלמידים (2 שאלות, בלי מועד ובלי כותרת) במקלדת', async () => {
  await page.goto(BASE + '/account');
  await googlePopup(page, '.gbtn', T.email, T.name);
  await page.waitForSelector('#tab-hw', { timeout: 30000 });
  await page.click('#tab-hw');
  await page.waitForSelector('#hw-empty');
  check('לפני: "עוד אין שיעורי בית"', (await page.textContent('#hw-empty')).includes('עוד אין שיעורי בית'));
  // A — בעכבר
  await page.click('#hw-new');
  await page.waitForSelector('#hw-composer .hw-topic');
  await page.selectOption('#hw-class', { label: 'יא 1' });
  await page.fill('#hw-due', A.due);
  await page.fill('#hw-title', A.title);
  await page.click('.hw-topic[data-topic="stack"]');
  await page.click('.hw-q[data-id="stack-copy-greater"]');
  await page.click('.hw-q[data-id="stack-brackets"]');
  await page.click('.hw-topic[data-topic="queue"]');
  await page.click('.hw-q[data-id="queue-copy-contains"]');
  check('בטופס: 3 תגיות, ובכפתור "שליחה לתלמידים (3 שאלות)"', (await page.locator('.hw-chip').count()) === 3 && (await page.textContent('#hw-send')).trim() === 'שליחה לתלמידים (3 שאלות)');
  await shot(page, 'p01-composer-A');
  await page.click('#hw-send');
  await page.waitForSelector('.toast:has-text("שיעורי הבית נשלחו לכיתה יא 1 (3 שאלות)")');
  // B — במקלדת בלבד
  await page.focus('#hw-new');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#hw-composer .hw-topic');
  await page.focus('#hw-class');
  for (let i = 0; i < 4 && (await page.inputValue('#hw-class')) !== ''; i++) await page.keyboard.press('ArrowUp');
  check('מקלדת: בחירת "כל התלמידים שלי" ברשימת הכיתה (חיצים)', (await page.inputValue('#hw-class')) === '', await page.inputValue('#hw-class'));
  // Tab מהכותרת — לנושאים; Enter בוחר נושא
  await page.focus('#hw-title');
  let tabs = 0;
  while (tabs < 14 && (await page.evaluate(() => document.activeElement && document.activeElement.dataset.topic)) !== 'list') { await page.keyboard.press('Tab'); tabs++; }
  check('מקלדת: Tab מגיע לנושא "שרשרת חוליות"', (await page.evaluate(() => document.activeElement.dataset.topic)) === 'list', tabs);
  await page.keyboard.press('Enter');
  const afterTopic = await page.evaluate(() => ({ tag: document.activeElement.tagName, topic: document.activeElement.dataset.topic || '', cls: document.activeElement.className }));
  check('מקלדת: אחרי Enter על נושא — הפוקוס נשאר על הנושא (אפשר להמשיך ב-Tab לשאלות)', afterTopic.topic === 'list', afterTopic);
  // השאלה: פוקוס, רווח; הפוקוס נשאר על השורה
  if (afterTopic.topic !== 'list') await page.focus('.hw-topic[data-topic="list"]');
  let t2 = 0;
  while (t2 < 20 && (await page.evaluate(() => document.activeElement && document.activeElement.dataset.id)) !== 'list-length-sum') { await page.keyboard.press('Tab'); t2++; }
  check('מקלדת: Tab מהנושא אל השאלות של הנושא', (await page.evaluate(() => document.activeElement.dataset.id)) === 'list-length-sum', t2);
  await page.keyboard.press('Space');
  check('מקלדת: רווח בוחר את השאלה, והפוקוס נשאר עליה', (await page.getAttribute('.hw-q[data-id="list-length-sum"]', 'aria-pressed')) === 'true'
    && (await page.evaluate(() => document.activeElement.dataset.id)) === 'list-length-sum');
  await page.focus('.hw-topic[data-topic="tree"]');
  await page.keyboard.press('Enter');
  await page.focus('.hw-q[data-id="tree-count-sum"]');
  await page.keyboard.press('Enter');
  check('מקלדת: Enter בוחר שאלה; נבחרו 2', (await page.locator('.hw-chip').count()) === 2 && (await page.textContent('#hw-send')).trim() === 'שליחה לתלמידים (2 שאלות)');
  await shot(page, 'p02-composer-B-keyboard');
  await page.focus('#hw-send');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.toast:has-text("שיעורי הבית נשלחו לכל התלמידים (2 שאלות)")');
  // המסמכים בשרת
  const docs = (await store.query('homework', { where: [['teacher', '==', T.email]] })).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  check('בשרת: שני מסמכים homework/{id} של המורה', docs.length === 2, docs.length);
  const [dA, dB] = docs;
  check('בשרת: A — classId של יא 1, שלוש השאלות לפי הסדר שנבחרו, המועד, הכותרת', dA && dA.classId === C1 && eq(dA.items, A.items) && dA.due === A.due && dA.title === A.title && dA.teacher === T.email, dA);
  check('בשרת: B — classId ריק (כל התלמידים), שתי השאלות, בלי מועד ובלי כותרת', dB && dB.classId === '' && eq(dB.items, B.items) && dB.due === '' && dB.title === '', dB);
  A.id = dA._id; B.id = dB._id;
  B.day = todayDM();
  HW = [B, A];
  const rA = await readRow(A), rB = await readRow(B);
  check('ברשימה: "מחסנית ותור — חזרה" · יא 1 · 3 שאלות · ' + dueText(A.due) + ' "עבר המועד"', rA && rA.title === A.title && rA.cls === 'יא 1' && rA.n === '3 שאלות' && rA.due.startsWith(dueText(A.due)) && rA.pastDue, rA);
  check(`ברשימה: B בשם ברירת המחדל "שיעורי בית ${B.day}" · כל התלמידים · 2 שאלות · —`, rB && rB.title === 'שיעורי בית ' + B.day && rB.cls === 'כל התלמידים' && rB.n === '2 שאלות' && rB.due === '—', rB);
  check('ברשימה: החדשים ראשונים (B, ואז A)', eq(await page.locator('.hw-row').evaluateAll(x => x.map(e => e.dataset.id)), [B.id, A.id]));
});

await step('2. מי מקבל מה: השרת לכל התלמידים, והלקוח האמיתי של תלמידים מכל סוג (יא 1, יא 2, בלי כיתה, עצמאי, עמדה)', async () => {
  await checkAllStudents('2');
  // עמדת מחשב: אין לה שיעורי בית (גם בשרת — הבקשה נדחית)
  const sm = mid();
  const claim = await api('POST', '/v1/station/claim', { code, name: 'עמדה 8', machine: sm, client: 'dsviz-vs/1.0.7', caps: ['register', 'classroom'] });
  const sw = await call('POST', '/v1/student/work', {}, { 'x-dsviz-access': claim.token, 'x-dsviz-machine': sm });
  check('בשרת: עמדת מחשב שמבקשת /v1/student/work — נדחית (403), בלי שיעורי בית', sw.status === 403 && !(sw.json && sw.json.homework), sw);
  const k1 = await checkClient('pcK1', K1, '2');
  check('הלקוח של נועה: הכפתור זוהר — "שיעורי בית מהמורה תמר שלו · 5 שאלות להגשה · עבר המועד"', k1.hw && k1.hw.glowing && k1.hw.label === 'שיעורי בית מהמורה תמר שלו · 5 שאלות להגשה · עבר המועד', k1.hw && k1.hw.label);
  const k3 = await checkClient('pcK3', K3, '2');
  check('הלקוח של מאיה: השאלה שהגישה לפני שיעורי הבית — "✓ הוגש" (נשארו 4)', k3.hw && k3.hw.pending.length === 4 && !k3.hw.pending.includes('stack-copy-greater'), k3.hw && k3.hw.pending);
  const k5 = await checkClient('pcK5', K5, '2');
  check('הלקוח של שירה (יא 2): רק B — "2 שאלות להגשה", בלי מועד', k5.hw && k5.hw.label === 'שיעורי בית מהמורה תמר שלו · 2 שאלות להגשה' && k5.hw.sheets.length === 1, k5.hw && k5.hw.label);
  await checkClient('pcK6', K6, '2');
  const i1 = await checkClient('pcI1', I1, '2');
  check('תלמיד עצמאי: אין שיעורי בית (ואין כפתור)', i1.hw === null && i1.mode === '', i1);
  await J('use', { pc: 'lab', user: 'kid' });
  const lab = await J('sync');
  check('עמדת מחשב (הלקוח): אין שיעורי בית', lab.hw === null && lab.mode === 'station', lab);
  await J('win.open');
  const lw = await J('win.state');
  check('עמדת מחשב: אין כפתור בחלון המאגר', lw.open && !lw.button, lw.button);
  await J('win.close');
  // מה שהשרת שולח ללקוח בדיוק (Account.studentWork) — נועה
  await J('use', { pc: 'pcK1', user: 'u' });
  const wk = await J('work');
  check('הלקוח מקבל מהשרת homework — B ואז A, עם המועד והכותרות', wk.status === 'ok' && eq(wk.body.homework.map(h => [h.id, h.title, h.due]), [[B.id, 'שיעורי בית ' + B.day, ''], [A.id, A.title, A.due]]), wk.body && wk.body.homework);
});

await step('3. חלון המאגר (Swing) של יונתן: הכפתור מופיע וזוהר, הרשימה, בחירה, תגית ש״ב; החיפוש והעץ עדיין עובדים', async () => {
  await J('use', { pc: 'pcK4', user: 'u' });
  await J('sync');
  let w = await J('win.open');
  check('הכפתור מופיע וזוהר, וההילה פועמת', w.button && w.glowing && w.animating, w);
  check('הטקסט: "שיעורי בית מהמורה תמר שלו · 5 שאלות להגשה · עבר המועד"', w.label === 'שיעורי בית מהמורה תמר שלו · 5 שאלות להגשה · עבר המועד', w.label);
  check('הכפתור מעל החיפוש', w.buttonAboveSearch, w);
  w = await J('win.focus', { on: 'tree' });
  check('החיפוש (מתחת לכפתור) עדיין מציג את הרמז "חיפוש שאלה…" כשהוא ריק ובלי פוקוס', w.searchText === '' && !w.searchFocused && w.searchInk > 40, { ink: w.searchInk, focused: w.searchFocused });
  w = await J('win.toggle', { topic: 'stack' });
  check('בעץ: תגית ש״ב לשתי שאלות המחסנית של A (ולא לאחרות)', w.tree.includes('Q stack-copy-greater easy hw') && w.tree.includes('Q stack-brackets medium hw') && w.tree.filter(x => / hw/.test(x)).length === 2, w.tree);
  await J('win.shot', { name: 'w1-glowing' });
  w = await J('win.click');
  const list = w.list;
  const want = [`SHEET שיעורי בית ${B.day} | `, `ITEM list-length-sum ${Q('list-length-sum').title} · שרשרת חוליות · להגשה`, `ITEM tree-count-sum ${Q('tree-count-sum').title} · עץ בינארי · להגשה`,
    `SHEET ${A.title} | עבר המועד`, `ITEM stack-copy-greater ${Q('stack-copy-greater').title} · מחסנית · להגשה`, `ITEM stack-brackets ${Q('stack-brackets').title} · מחסנית · להגשה`, `ITEM queue-copy-contains ${Q('queue-copy-contains').title} · תור · להגשה`];
  check('לחיצה (5 שאלות) — רשימה: שני שיעורי הבית (החדשים קודם, "עבר המועד"), כל שאלה: שם · נושא · להגשה', w.popup && eq(list, want), list);
  await J('win.shot', { name: 'w2-popup' });
  w = await J('win.pick', { q: 'queue-copy-contains' });
  check('בחירה ברשימה — השאלה נבחרת בחלון והרשימה נסגרת', w.selected === 'queue-copy-contains' && !w.popup && w.tree.includes('TOPIC queue open 0/' + topicCount('queue')), w.selected);
  w = await J('win.search', { text: 'עץ' });
  check('חיפוש עם שיעורי בית: "עץ" מסנן את העץ (נושא עץ בינארי פתוח, עם תגית ש״ב לשאלה של B)', w.tree.some(x => x.startsWith('TOPIC tree open')) && w.tree.includes('Q tree-count-sum easy hw'), w.tree);
  w = await J('win.search', { text: '' });
  w = await J('win.focus', { on: 'tree' });
  check('ניקוי החיפוש — הרמז חוזר', w.searchText === '' && w.searchInk > 40, w.searchInk);
});

await step('4. הגשות אונליין מהלקוח האמיתי + שאר הכיתה: מה שהמורה רואה בטבלה, המונים, "באיחור", הגשות חדשות', async () => {
  await J('use', { pc: 'pcK1', user: 'u' });
  for (const id of ['stack-copy-greater', 'stack-brackets', 'list-length-sum']) {
    const r = await javaSubmit(K1, id);
    check(`נועה מגישה מהלקוח: ${Q(id).title} — הוגש`, r.status === 'ok', r);
  }
  const k1 = await J('hw');
  check('נועה: מיד אחרי ההגשה (עוד לפני השרת) — "2 שאלות להגשה · עבר המועד"', k1.hw && k1.hw.detail === '2 שאלות להגשה · עבר המועד', k1.hw && k1.hw.detail);
  // יונתן מגיש מהלקוח 4 מתוך 5
  await J('use', { pc: 'pcK4', user: 'u' });
  for (const id of ['stack-copy-greater', 'stack-brackets', 'queue-copy-contains', 'list-length-sum']) await javaSubmit(K4, id);
  await J('win.open');
  let w = await until(async () => { const s = await J('win.state'); return s.label.endsWith('שאלה אחת להגשה') ? s : null; }, 6000);
  check('יונתן: נשארה שאלה אחת — "שאלה אחת להגשה" (B בלי מועד), עדיין זוהר', w && w.glowing && w.label === 'שיעורי בית מהמורה תמר שלו · שאלה אחת להגשה', w && w.label);
  await J('win.shot', { name: 'w3-one-left' });
  w = await J('win.click');
  check('שאלה אחת שנשארה — לחיצה בוחרת אותה ישר, בלי רשימה', w.selected === 'tree-count-sum' && !w.popup, w);
  // שאר הכיתה (מהתוסף, בלי Java): תבנית קבועה
  for (let i = 4; i < E1.length; i++) {
    const e = E1[i];
    if (e === DANA) continue;
    if (i % 3 === 0) for (const id of A.items) if (!ST[e].subs[id]) await httpSubmit(e, id);
    if (i % 3 === 1) await httpSubmit(e, 'stack-copy-greater');
    if (i % 2 === 0) await httpSubmit(e, 'list-length-sum');
  }
  for (let i = 1; i < E2.length - 1; i++) if (i % 2 === 0) { await httpSubmit(E2[i], 'list-length-sum'); await httpSubmit(E2[i], 'tree-count-sum'); }
  await httpSubmit(E0[2], 'tree-count-sum');
  await checkGrid(A, '4');
  await checkGrid(B, '4');
  const late = await page.locator('#hw-grid button.g.late').count();
  check('ב-B (בלי מועד) אין סימון "באיחור"', late === 0, late);
  await openGrid(A);
  const danaRow = (await readGrid()).rows.find(r => r.name === nameOf(DANA));
  check('דנה הגישה לפני המועד — התא שלה ב-A בלי "באיחור" (וכל השאר באיחור)', danaRow && danaRow.cells[2] && !danaRow.cells[2].late, danaRow);
  await shot(page, 'p03-grid-A');
});

await step('5. בלי אינטרנט: ההגשה נשמרת במחשב, מוצגת "נשמר במחשב", ונשלחת לבד כשהחיבור חוזר (ניסיון חוזר ברקע, פתיחת חלון, תהליך חדש); רק בשם מי שהגיש', async () => {
  // איתי (pcK2) — בלי אינטרנט מגיש את A3
  await J('use', { pc: 'pcK2', user: 'u' });
  await J('sync');
  await J('retryMs', { ms: '600000' });
  await J('server', { url: 'offline' });
  let r = await J('submit', { q: 'queue-copy-contains', tag: 'offline-1' });
  check('בלי אינטרנט: "queued" — ההגשה נשמרה במחשב', r.status === 'queued' && r.waiting === 1, r);
  let hw = (await J('hw')).hw;
  let it = hw && hw.sheets.flatMap(s => s.items).find(i => i.bankId === 'queue-copy-contains');
  check('בשיעורי הבית: "נשמר במחשב — יישלח כשיהיה אינטרנט" — לא "הוגש" ולא "להגשה"', it && it.waiting && !it.done && it.status === 'נשמר במחשב — יישלח כשיהיה אינטרנט' && !hw.pending.includes('queue-copy-contains'), it);
  let note = await J('note', { q: 'queue-copy-contains' });
  check('חלון השאלה: "ההגשה מ-… נשמרה במחשב ונשלחת כשיש אינטרנט."', /^ההגשה מ-.* נשמרה במחשב ונשלחת כשיש אינטרנט\.$/.test(note.submitted), note.submitted);
  let con = await api('GET', '/v1/me/console', null, bearer(tt));
  check('אצל המורה: עוד לא הגיע', !(con.students.find(s => s.email === K2).work || []).some(w => w.bankId === 'queue-copy-contains'));
  // השרת חוזר; ניסיון חוזר כל 1.5 שניות — בלי לעשות כלום
  await J('retryMs', { ms: '1500' });
  await sleep(2000);
  check('כל עוד אין אינטרנט — ממשיכה לחכות', (await J('outbox')).waiting === 1);
  await J('server', { url: 'real' });
  const t0 = Date.now();
  const sent = await until(async () => (await J('outbox')).waiting === 0, 10000);
  check(`החיבור חזר — נשלחה לבד, בלי פעולה של התלמיד (אחרי ${Date.now() - t0}ms; ניסיון חוזר כל 1500ms)`, sent && Date.now() - t0 < 5000, Date.now() - t0);
  record(K2, 'queue-copy-contains');
  con = await api('GET', '/v1/me/console', null, bearer(tt));
  check('אצל המורה: ההגשה הגיעה, בשם איתי', (con.students.find(s => s.email === K2).work || []).some(w => w.bankId === 'queue-copy-contains'));
  hw = (await J('hw')).hw;
  it = hw && hw.sheets.flatMap(s => s.items).find(i => i.bankId === 'queue-copy-contains');
  check('בשיעורי הבית: עכשיו "✓ הוגש"', it && it.done && !it.waiting && it.status === '✓ הוגש', it);
  note = await J('note', { q: 'queue-copy-contains' });
  check('חלון השאלה: "התשובה התקבלה אצל המורה תמר שלו ב-…"', note.submitted.startsWith('התשובה התקבלה אצל המורה תמר שלו ב-'), note.submitted);
  check('חוט הרקע נעצר כשאין מה לשלוח', await until(async () => !(await J('outbox')).retrying, 4000));

  // בלי ניסיון חוזר קרוב: כשנפתח חלון המאגר — נשלחת; כשנפתח חלון השאלה — נשלחת
  await J('retryMs', { ms: '600000' });
  await J('server', { url: 'offline' });
  r = await J('submit', { q: 'stack-brackets', tag: 'offline-window' });
  const offSync = await J('sync');
  check('בלי אינטרנט: הבדיקה מול השרת נכשלת — שיעורי הבית מהבדיקה האחרונה נשארים (הכפתור מוצג גם בלי אינטרנט)', r.status === 'queued' && offSync.hw && offSync.hw.sheets.length === 2, offSync.hw && offSync.hw.label);
  await J('server', { url: 'real' });
  await sleep(1500);
  check('השרת חזר, אבל אף אחד עוד לא ניסה — עדיין מחכה', (await J('outbox')).waiting === 1);
  await J('win.open');
  check('נפתח חלון המאגר — נשלחה לבד', await until(async () => (await J('outbox')).waiting === 0, 6000));
  record(K2, 'stack-brackets');
  await J('win.close');
  await J('server', { url: 'offline' });
  r = await J('submit', { q: 'stack-brackets', tag: 'offline-float' });
  await J('server', { url: 'real' });
  await sleep(1500);
  check('שוב בלי אינטרנט — מחכה', r.status === 'queued' && (await J('outbox')).waiting === 1);
  await J('float.open', { q: 'list-length-sum' });
  check('נפתח חלון השאלה — נשלחה לבד', await until(async () => (await J('outbox')).waiting === 0, 6000));
  record(K2, 'stack-brackets');
  await J('float.close');

  // חלון השאלה האמיתי ("שלח תשובה" → בדיקת ההרצה → "הגשה") בלי אינטרנט: ההערה מתחלפת לבד כשנשלח
  await J('retryMs', { ms: '1500' });
  await J('float.open', { q: 'stack-copy-greater' });
  await J('server', { url: 'offline' });
  const fs1 = await J('float.submit');
  const qnote = (fs1.shown.find(x => x.startsWith('SUBMIT-NOTE ')) || '');
  check('חלון השאלה, בלי אינטרנט: "queued", וההערה "ההגשה נשמרה במחשב…"', fs1.result === 'queued' && qnote.includes('נשמרה במחשב'), { result: fs1.result, note: qnote });
  await J('float.shot', { name: 'f1-float-queued' });
  await J('server', { url: 'real' });
  const fnote = await until(async () => { const s = (await J('float.shown')).shown.find(x => x.startsWith('SUBMIT-NOTE ')) || ''; return s.startsWith('SUBMIT-NOTE התשובה התקבלה אצל המורה תמר שלו ב-') ? s : null; }, 10000);
  check('החיבור חזר — חלון השאלה התחלף לבד ל"התשובה התקבלה אצל המורה תמר שלו ב-…"', !!fnote, fnote);
  // בחלון השאלה ההגשה עברה בדיקת הרצה אמיתית (RunCheck) — הסימן בתא לפי התוצאה שלה
  con = await api('GET', '/v1/me/console', null, bearer(tt));
  const fw = (con.students.find(s => s.email === K2).work || []).find(w => w.bankId === 'stack-copy-greater');
  check('אצל המורה: ההגשה מחלון השאלה הגיעה, עם בדיקת ההרצה', fw && fw.result !== 'none', fw);
  record(K2, 'stack-copy-greater', fw && fw.at, { ok: '✓', diff: '≠', err: '✕', time: '!', none: '•' }[fw ? fw.result : 'none']);
  await J('float.shot', { name: 'f2-float-sent' });
  await J('float.close');

  // אותו מחשב, תלמידה אחרת: איתי מגיש בלי אינטרנט (B1), ואז שירה (יא 2) נכנסת באותו מחשב
  // (הניסיון החוזר רחוק בזמן הזה — כדי שהחיבור יחזור רק כששירה כבר מחוברת; אם איתי היה מחובר כשהחיבור חזר, נכון שתישלח בשמו)
  await J('retryMs', { ms: '600000' });
  await J('server', { url: 'offline' });
  r = await J('submit', { q: 'list-length-sum', tag: 'offline-itai' });
  check('איתי, בלי אינטרנט: B1 נשמרה במחשב', r.status === 'queued', r);
  await sleep(800);   // הניסיון המיידי שאחרי ההגשה (flushAsync) נכשל עוד בלי אינטרנט
  await J('server', { url: 'real' });
  const s5 = await J('signin', { email: K5 });   // אותו מחשב ואותו משתמש של מערכת ההפעלה — רק חשבון Google אחר
  await J('retryMs', { ms: '1000' });
  check('שירה נכנסת באותו מחשב', s5.status === 'ok' && s5.teacher === T.name, s5);
  // לפני שהלקוח של שירה מסנכרן: מה מוצג לה? (שיעורי הבית ששמורים במחשב הם של איתי, מכיתה יא 1)
  const pre = await J('hw');
  check('לפני הסנכרון של שירה: לא מוצגים לה שיעורי הבית של איתי (A — של יא 1)', !pre.hw || !pre.hw.sheets.some(s => s.id === A.id), pre.hw && pre.hw.sheets.map(s => s.title));
  await J('flushAsync');
  await sleep(3000);
  const fl = await J('flush');
  con = await api('GET', '/v1/me/console', null, bearer(tt));
  const itaiB1 = (con.students.find(s => s.email === K2).work || []).some(w => w.bankId === 'list-length-sum');
  const shiraB1 = (con.students.find(s => s.email === K5).work || []).some(w => w.bankId === 'list-length-sum');
  check('שירה מחוברת: ההגשה של איתי לא נשלחת (לא בשמה ולא בשמו) — ממשיכה לחכות', fl.sent === 0 && fl.waiting === 1 && !itaiB1 && !shiraB1, { fl, itaiB1, shiraB1 });
  const k5 = await J('sync');
  const b1 = k5.hw && k5.hw.sheets.flatMap(s => s.items).find(i => i.bankId === 'list-length-sum');
  check('אצל שירה: B1 "להגשה" (ההגשה שמחכה במחשב היא של איתי, לא שלה)', b1 && !b1.done && !b1.waiting && b1.status === 'להגשה', b1);
  check('אצל שירה: רק שיעורי הבית שלה (B), לא A של יא 1', k5.hw && eq(k5.hw.sheets.map(s => s.id), [B.id]), k5.hw && k5.hw.sheets.map(s => s.id));
  await J('signin', { email: K2 });   // איתי חוזר
  const back = await until(async () => (await J('outbox')).waiting === 0, 10000);
  con = await api('GET', '/v1/me/console', null, bearer(tt));
  check('איתי מחובר שוב — ההגשה שלו נשלחה לבד, בשמו', back && (con.students.find(s => s.email === K2).work || []).some(w => w.bankId === 'list-length-sum')
    && !(con.students.find(s => s.email === K5).work || []).some(w => w.bankId === 'list-length-sum'));
  record(K2, 'list-length-sum');

  // תהליך חדש (התוכנה נפתחת) שולח את מה שמחכה
  await J('retryMs', { ms: '600000' });
  await J('server', { url: 'offline' });
  r = await J('submit', { q: 'tree-count-sum', tag: 'offline-child' });
  check('איתי, בלי אינטרנט: B2 נשמרה', r.status === 'queued', r);
  await J('server', { url: 'real' });
  const ch = await J('child');
  check('תהליך חדש (UpdateCheck.start — כמו כשהתוכנה / הסביבה נפתחת) שלח את מה שחיכה', ch.exit === 0 && ch.out.includes('CHILD before=1 after=0') && ch.waiting === 0, ch);
  record(K2, 'tree-count-sum');
  con = await api('GET', '/v1/me/console', null, bearer(tt));
  check('אצל המורה: B2 של איתי הגיעה', (con.students.find(s => s.email === K2).work || []).some(w => w.bankId === 'tree-count-sum'));
  const k2 = await checkClient('pcK2', K2, '5');
  check('איתי: כל מה ששלח בלי אינטרנט הגיע (A1, A2, A3, B1, B2) — "שיעורי הבית הוגשו ✓"', k2.hw && k2.hw.allDone && k2.hw.headline === 'שיעורי הבית הוגשו ✓', k2.hw && k2.hw.label);

  // יונתן: מצב "מחכה" בחלון המאגר, ואז רגוע
  await J('use', { pc: 'pcK4', user: 'u' });
  await J('retryMs', { ms: '600000' });
  await J('server', { url: 'offline' });
  r = await J('submit', { q: 'tree-count-sum', tag: 'offline-yonatan' });
  let w = await J('win.open');
  w = await until(async () => { const s = await J('win.state'); return s.label.includes('נשמרה במחשב') ? s : null; }, 6000);
  check('יונתן: נשאר רק מה שמחכה לאינטרנט — הכפתור שקט: "נשמרה במחשב — תישלח לבד", בלי זוהר ובלי פעימה', w && !w.glowing && !w.animating && w.label === 'שיעורי בית מהמורה תמר שלו · נשמרה במחשב — תישלח לבד', w && w.label);
  await J('win.shot', { name: 'w4-waiting' });
  w = await J('win.click');
  check('ברשימה: B2 "נשמר במחשב — יישלח כשיהיה אינטרנט"', w.popup && w.list.includes(`ITEM tree-count-sum ${Q('tree-count-sum').title} · עץ בינארי · נשמר במחשב — יישלח כשיהיה אינטרנט`), w.list);
  await J('win.shot', { name: 'w5-waiting-list' });
  await J('win.popupClose');
  await J('retryMs', { ms: '1500' });
  await J('server', { url: 'real' });
  w = await until(async () => { const s = await J('win.state'); return s.label.startsWith('שיעורי הבית הוגשו ✓') ? s : null; }, 10000);
  check('החיבור חזר — נשלחה לבד, והכפתור רגוע: "שיעורי הבית הוגשו ✓", בלי זוהר', w && !w.glowing && !w.animating && w.button, w && w.label);
  record(K4, 'tree-count-sum');
  w = await J('win.toggle', { topic: 'tree' });
  check('בעץ: תגית ש״ב אפורה (הוגשה)', w.tree.includes('Q tree-count-sum easy hw-done'), w.tree.filter(x => x.includes('tree-count')));
  await J('win.shot', { name: 'w6-calm' });
  w = await J('win.click');
  check('רגוע — לחיצה פותחת את הרשימה: כל החמש "✓ הוגש"', w.popup && w.list.filter(x => x.startsWith('ITEM ')).length === 5 && w.list.filter(x => x.endsWith('· ✓ הוגש')).length === 5, w.list);
  await J('win.shot', { name: 'w7-calm-list' });
  await J('win.popupClose');
  await checkGrid(A, '5');
  await checkGrid(B, '5');
});

await step('6. ציון מהדף → אצל התלמיד (ברשימה ובחלון השאלה); הגשה חוזרת אחרי הציון מסומנת בשני הצדדים; "באיחור" לפי ההגשה האחרונה', async () => {
  async function gradeInPage(h, email, bankId, g) {
    await openGrid(h);
    const row = page.locator('#hw-grid tbody tr', { has: page.locator(`th.gname .gn:text-is("${nameOf(email)}")`) });
    await row.locator('td.gcell').nth(h.items.indexOf(bankId)).locator('button.g').click();
    await page.waitForSelector('#hw-panel .detail #grade-in');
    ST[email].subs[bankId].seen = true;
    await page.fill('#grade-in', String(g));
    await page.click('#grade-save');
    await page.waitForSelector(`.toast:has-text("הציון ${g} נשמר")`);
    setGrade(email, bankId, g);
    const cell = await row.locator('td.gcell').nth(h.items.indexOf(bankId)).locator('button.g').textContent();
    check(`ציון ${g} ל${nameOf(email)} (${Q(bankId).title}) — בתא בטבלה`, cell === String(g), cell);
  }
  await gradeInPage(A, K1, 'stack-copy-greater', 88);
  await shot(page, 'p04-grade');
  await gradeInPage(B, K1, 'list-length-sum', 70);
  await gradeInPage(A, K3, 'stack-copy-greater', 95);
  await gradeInPage(A, K4, 'stack-brackets', 60);
  // עוד ציונים (API) — לממוצעים
  for (const [e, id, g] of [[E1[6], 'queue-copy-contains', 80], [E1[9], 'stack-copy-greater', 100], [E1[9], 'stack-brackets', 90], [E1[12], 'stack-copy-greater', 75], [E2[2], 'list-length-sum', 85], [E2[2], 'tree-count-sum', 65], [URI, 'stack-brackets', 50]]) await apiGrade(e, id, g);
  const k1 = await checkClient('pcK1', K1, '6');
  const a1 = k1.hw && k1.hw.sheets.flatMap(s => s.items).find(i => i.bankId === 'stack-copy-greater');
  check('נועה: ברשימת שיעורי הבית — "ציון 88"', a1 && a1.status === 'ציון 88', a1);
  let note = await J('note', { q: 'stack-copy-greater' });
  check('נועה: בחלון השאלה — "הציון מהמורה: 88"', note.grade === 'הציון מהמורה: 88', note);
  const f = await J('float.open', { q: 'stack-copy-greater' });
  check('חלון השאלה האמיתי: SUBMIT-GRADE "הציון מהמורה: 88"', f.shown.includes('SUBMIT-GRADE הציון מהמורה: 88'), f.shown.filter(x => x.startsWith('SUBMIT')));
  await J('float.shot', { name: 'f3-float-grade' });
  await J('float.close');
  // הגשה חוזרת אחרי הציון
  const r = await javaSubmit(K1, 'stack-copy-greater', 'again');
  check('נועה מגישה שוב אחרי הציון', r.status === 'ok', r);
  const wk = await J('work');
  const row = (wk.body.work || []).find(x => x.bankId === 'stack-copy-greater');
  check('השרת ללקוח: again=true, הציון 88 נשאר', row && row.again === true && row.grade === 88 && row.n === 2, row);
  await J('sync');
  note = await J('note', { q: 'stack-copy-greater' });
  check('נועה: בחלון השאלה — "הציון מהמורה: 88 (על ההגשה הקודמת)"', note.grade === 'הציון מהמורה: 88 (על ההגשה הקודמת)', note.grade);
  await openGrid(A);
  const nrow = page.locator('#hw-grid tbody tr', { has: page.locator(`th.gname .gn:text-is("${nameOf(K1)}")`) });
  const btn = nrow.locator('td.gcell').nth(0).locator('button.g');
  check('בדף: התא של נועה — עדיין 88, ומסומן "חדש"', (await btn.textContent()) === '88' && /\bnew\b/.test(await btn.getAttribute('class')), await btn.getAttribute('class'));
  await btn.click();
  await page.waitForSelector('#hw-panel .detail #grade-in');
  ST[K1].subs['stack-copy-greater'].seen = true;
  check('בדף: בשורת הציון — "התלמיד הגיש שוב מאז הציון"', await page.locator('#hw-panel .d-grade .pill:has-text("התלמיד הגיש שוב מאז הציון")').count() === 1);
  await shot(page, 'p05-resubmitted');
  // "באיחור" לפי ההגשה האחרונה: דנה הגישה בזמן, ועכשיו שוב (אחרי המועד)
  await openGrid(A);
  let dana = (await readGrid()).rows.find(x => x.name === nameOf(DANA));
  check('דנה לפני ההגשה החוזרת: התא בזמן (בלי "באיחור"), עם הציון 80', dana && !dana.cells[2].late && dana.cells[2].text === '80', dana && dana.cells[2]);
  await httpSubmit(DANA, 'queue-copy-contains');
  await checkGrid(A, '6');
  dana = (await readGrid()).rows.find(x => x.name === nameOf(DANA));
  check('דנה אחרי הגשה חוזרת אחרי המועד: התא מסומן "באיחור" (לפי ההגשה האחרונה)', dana && dana.cells[2].late, dana && dana.cells[2]);
  await page.click('#hw-view-sum');
  await page.waitForSelector('#hw-sum');
  const sum = (await readSummary()).find(x => x.name === nameOf(DANA));
  check(`דנה בסיכום: נספרת כ"באיחור" (${totals(ST[DANA]).late})`, sum && sum.late === String(totals(ST[DANA]).late) && totals(ST[DANA]).late === 1, sum);
});

await step('7. שיעורי בית נוספים (C לכיתה יא 2 עם מועד עתידי — בטופס; D לכולם) ומספרים מצטברים: הסיכום, הטבלה, ועמודת ש״ב', async () => {
  await gotoHw();
  await page.click('#hw-new');
  await page.waitForSelector('#hw-composer .hw-topic');
  await page.selectOption('#hw-class', { label: 'יא 2' });
  await page.fill('#hw-due', C.due);
  await page.fill('#hw-title', C.title);
  await page.click('.hw-topic[data-topic="recursion"]');
  for (const id of C.items) await page.click(`.hw-q[data-id="${id}"]`);
  // שאלה שלישית, ואז הסרה שלה במקלדת (× בתגית): הפוקוס נשאר בתגיות
  await page.click('.hw-q[data-id="recursion-power-sum"]');
  await page.focus('.hw-chip[data-id="recursion-power-sum"] .hw-x');
  await page.keyboard.press('Enter');
  const afterX = await page.evaluate(() => ({ cls: document.activeElement.className, chip: (document.activeElement.closest('.hw-chip') || {}).dataset ? document.activeElement.closest('.hw-chip').dataset.id : '' }));
  check('מקלדת: הסרת תגית ב-× — התגית יצאה, והפוקוס עבר ל-× של התגית הקודמת (לא לראש הדף)', (await page.locator('.hw-chip').count()) === 2 && afterX.cls === 'hw-x' && afterX.chip === 'recursion-binary', afterX);
  await page.click('#hw-send');
  await page.waitForSelector('.toast:has-text("שיעורי הבית נשלחו לכיתה יא 2 (2 שאלות)")');
  const dD = await api('POST', '/v1/me/homework', { op: 'save', classId: '', items: D.items, title: D.title, due: D.due }, bearer(tt));
  D.id = dD.id;
  const docs = await store.query('homework', { where: [['teacher', '==', T.email]] });
  const dC = docs.find(x => x.title === C.title);
  check('בשרת: C — יא 2, שתי שאלות הרקורסיה, המועד', dC && dC.classId === C2 && eq(dC.items, C.items) && dC.due === C.due, dC);
  C.id = dC && dC._id;
  HW = [D, C, B, A];
  // הגשות ל-C (בזמן) ול-D
  await J('use', { pc: 'pcK5', user: 'u' });
  await J('sync');
  await javaSubmit(K5, 'recursion-digits');
  for (let i = 1; i < 6; i++) await httpSubmit(E2[i], 'recursion-digits');
  await httpSubmit(E2[1], 'recursion-binary');
  await httpSubmit(E1[9], 'strings-anagram');
  await apiGrade(E2[1], 'recursion-digits', 92);
  await checkAllStudents('7');
  await checkGrid(C, '7');
  check('ב-C (מועד עתידי): אין "באיחור"', (await page.locator('#hw-grid button.g.late').count()) === 0);
  const k5 = await checkClient('pcK5', K5, '7');
  check(`שירה: "להגשה עד ${dueText(C.due)}" בכפתור`, k5.hw && k5.hw.detail.endsWith('להגשה עד ' + dueText(C.due)), k5.hw && k5.hw.detail);
  // הסיכום: לכל תלמיד — הגיש X מתוך Y, באיחור, ממוצע
  await gotoHw();
  await page.click('#hw-view-sum');
  await page.waitForSelector('#hw-sum');
  const got = await readSummary();
  const sample = [K1, K2, K3, K4, DANA, URI, E1[9], E1[12], K5, E2[1], E2[2], NOGA, K6, E0[2]];
  const bad = [];
  for (const e of sample) {
    const t = totals(ST[e]);
    const want = { done: t.total ? `${t.done} מתוך ${t.total}` : '—', late: t.late ? String(t.late) : '—', avg: t.avg != null ? String(t.avg) : '—', cls: ST[e].classId ? CLASSNAME[ST[e].classId] : 'בלי כיתה' };
    const g = got.find(x => x.name === nameOf(e));
    const have = g && { done: g.done, late: g.late, avg: g.avg, cls: g.cls };
    if (!eq(want, have)) bad.push(`${nameOf(e)}: מצופה ${JSON.stringify(want)} · בדף ${JSON.stringify(have)}`);
  }
  check(`סיכום תלמידים: ${sample.length} תלמידים (גם נגה שלא הגישה כלום, ומאיה ואורי שהגישו לפני שיעורי הבית) — הגיש X מתוך Y, באיחור, ממוצע — כמו שחושב מהנתונים`, !bad.length, bad.join(' | '));
  check('סיכום: כל 34 התלמידים, בלי העצמאיים', got.length === 34 && !got.some(x => NI.includes(x.name)), got.length);
  const noga = got.find(x => x.name === nameOf(NOGA));
  check(`נגה (לא הגישה): "0 מתוך ${totals(ST[NOGA]).total}", ריבוע ריק לכל אחד משלושת שיעורי הבית שלה, ו"לא ניתנו לו" ל-A`, noga && noga.done === `0 מתוך ${totals(ST[NOGA]).total}`
    && eq(noga.squares, ['none', 'none', 'none', 'na']), noga);
  const all = members().map(s => [s.name, totals(s)]);
  const badAll = all.filter(([n, t]) => { const g = got.find(x => x.name === n); return !g || g.done !== (t.total ? `${t.done} מתוך ${t.total}` : '—') || g.late !== (t.late ? String(t.late) : '—') || g.avg !== (t.avg != null ? String(t.avg) : '—'); });
  check('סיכום: גם כל שאר 34 התלמידים תואמים', !badAll.length, badAll.slice(0, 3).map(x => x[0]));
  await shot(page, 'p06-summary-desktop');
  // עמודת ש״ב בטבלת התלמידים
  await page.click('#tab-su');
  await page.waitForSelector('.con-table td.hwcol');
  const tbl = await readStudentsTable();
  const badT = members().filter(s => { const t = totals(s); return !tbl[s.name] || tbl[s.name].hw !== (t.total ? `${t.done}/${t.total}` : '—'); }).map(s => s.name + ': ' + (tbl[s.name] || {}).hw + ' (מצופה ' + totals(s).done + '/' + totals(s).total + ')');
  check('טבלת התלמידים: העמודה "ש״ב x/y" לכל 34', !badT.length, badT.slice(0, 4));
  await shot(page, 'p07-students-hw-column');
});

await step('8. הדף עם 34 תלמידים ו-4 שיעורי בית: בלי גלילה לרוחב, קריא — במחשב ובטלפון', async () => {
  for (const [view, label] of [['list', 'רשימה + טבלה פתוחה'], ['sum', 'סיכום תלמידים']]) {
    await gotoHw();
    if (view === 'sum') { await page.click('#hw-view-sum'); await page.waitForSelector('#hw-sum'); } else { await page.click(`.hw-row[data-id="${A.id}"]`); await page.waitForSelector('#hw-grid'); }
    const sc = await noHorizontalScroll(page);
    check(`מחשב (1440): ${label} — בלי גלילה לרוחב של הדף`, sc.sw <= sc.cw, sc);
  }
  const fonts = await page.evaluate(() => [...document.querySelectorAll('.hw-row, .hw-row *, #hw-sum td, #hw-sum th, #hw-grid th, #hw-grid td')].filter(e => !e.closest('.newdot') && e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
    .map(e => parseFloat(getComputedStyle(e).fontSize)).reduce((m, x) => Math.min(m, x), 99));
  check('קריא: אין טקסט קטן מ-12px בשורות, בטבלה ובסיכום (חוץ מהעיגול האדום של המספר)', fonts >= 12, fonts);
  await gotoHw();
  await page.click(`.hw-row[data-id="${A.id}"]`);
  await page.waitForSelector('#hw-grid');
  await shot(page, 'p08-desktop-list-grid');
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'he-IL', isMobile: true, hasTouch: true });
  phone.on('page', p => p.on('pageerror', e => pageErrors.push('phone: ' + e)));
  const pp = await phone.newPage();
  await pp.goto(BASE + '/account');
  await googlePopup(pp, '.gbtn', T.email, T.name);
  await pp.waitForSelector('#tab-hw', { timeout: 30000 });
  await pp.click('#tab-hw');
  await pp.waitForSelector('#hw-list');
  let sc = await noHorizontalScroll(pp);
  check('טלפון (390): רשימת שיעורי הבית — בלי גלילה לרוחב של הדף', sc.sw <= sc.cw, sc);
  await pp.screenshot({ path: join(SHOTS, 'p09-phone-list.png'), fullPage: true });
  await pp.click(`.hw-row[data-id="${A.id}"]`);
  await pp.waitForSelector('#hw-grid');
  sc = await noHorizontalScroll(pp);
  check('טלפון: הטבלה של A פתוחה — הגלילה לרוחב רק בתוך הטבלה, לא בדף', sc.sw <= sc.cw, sc);
  await pp.screenshot({ path: join(SHOTS, 'p10-phone-grid.png'), fullPage: true });
  await pp.click('#hw-view-sum');
  await pp.waitForSelector('#hw-sum');
  sc = await noHorizontalScroll(pp);
  check('טלפון: סיכום תלמידים — בלי גלילה לרוחב של הדף', sc.sw <= sc.cw, sc);
  await pp.screenshot({ path: join(SHOTS, 'p11-phone-summary.png'), fullPage: true });
  await pp.click('#hw-new');
  await pp.waitForSelector('#hw-composer .hw-topic');
  await pp.click('.hw-topic[data-topic="stack"]');
  await pp.click('.hw-q[data-id="stack-max-contains"]');
  sc = await noHorizontalScroll(pp);
  check('טלפון: הטופס (שיעורי בית חדשים) — בלי גלילה לרוחב, ובחירה בנגיעה עובדת', sc.sw <= sc.cw && (await pp.locator('.hw-chip').count()) === 1, sc);
  await pp.screenshot({ path: join(SHOTS, 'p12-phone-composer.png'), fullPage: true });
  await phone.close();
});

await step('9. עריכה: C עובר מיא 2 ליא 1 ושאלה מתחלפת — הלקוחות והטבלה מתעדכנים', async () => {
  await openGrid(C);
  await page.click('#hw-edit');
  await page.waitForSelector('#hw-panel #hw-composer .hw-topic');
  await page.selectOption('#hw-class', { label: 'יא 1' });
  await page.click('.hw-topic[data-topic="recursion"]');
  await page.click('.hw-q[data-id="recursion-binary"]');
  await page.click('.hw-q[data-id="recursion-power-sum"]');
  check('בטופס העריכה: "שמירת השינויים (2 שאלות)"', (await page.textContent('#hw-send')).trim() === 'שמירת השינויים (2 שאלות)', await page.textContent('#hw-send'));
  await page.click('#hw-send');
  await page.waitForSelector('.toast:has-text("השינויים נשמרו")');
  C.classId = C1; C.items = ['recursion-digits', 'recursion-power-sum'];
  const dC = await store.get('homework/' + C.id);
  check('בשרת: C — עכשיו יא 1, השאלות החדשות, אותו מזהה ואותו createdAt', dC && dC.classId === C1 && eq(dC.items, C.items) && dC.updatedAt > dC.createdAt, dC);
  await checkAllStudents('9');
  const k1 = await checkClient('pcK1', K1, '9');
  check('נועה (יא 1) — רואה עכשיו את C', k1.hw && k1.hw.sheets.some(s => s.id === C.id));
  const k5 = await checkClient('pcK5', K5, '9');
  check('שירה (יא 2) — C נעלם אצלה', k5.hw && !k5.hw.sheets.some(s => s.id === C.id));
  await checkGrid(C, '9');
  const stillThere = (await api('GET', '/v1/me/submissions?student=' + encodeURIComponent(K5), null, bearer(tt))).submissions.some(x => x.exercise.bankId === 'recursion-digits');
  check('ההגשה של שירה ל-C נשארה אצל המורה (רק שיעורי הבית השתנו)', stillThere);
});

await step('10. מחיקת שיעורי בית B — נעלמים אצל התלמידים; ההגשות והציונים נשארים בשאר התצוגות', async () => {
  await openGrid(B);
  await page.click('#hw-delete');
  await page.waitForSelector('#hw-delete-yes');
  await page.click('#hw-delete-yes');
  await page.waitForSelector('.toast:has-text("שיעורי הבית נמחקו (ההגשות והציונים נשארו)")');
  HW = HW.filter(h => h !== B);
  check('בשרת: המסמך של B נמחק', (await store.get('homework/' + B.id)) === null);
  check('ברשימה: B לא מופיע', (await page.locator(`.hw-row[data-id="${B.id}"]`).count()) === 0);
  await checkAllStudents('10');
  const k1 = await checkClient('pcK1', K1, '10');
  check('נועה: B נעלם מהרשימה', k1.hw && !k1.hw.sheets.some(s => s.id === B.id));
  const note = await J('note', { q: 'list-length-sum' });
  check('נועה: הציון 70 על השאלה של B נשאר בחלון השאלה', note.grade === 'הציון מהמורה: 70', note);
  const k6 = await checkClient('pcK6', K6, '10');
  check('עומר (בלי כיתה): נשאר רק D', k6.hw && eq(k6.hw.sheets.map(s => s.id), [D.id]), k6.hw && k6.hw.sheets.map(s => s.id));
  const subs = (await api('GET', '/v1/me/submissions?student=' + encodeURIComponent(K1), null, bearer(tt))).submissions;
  const b1 = subs.find(x => x.exercise.bankId === 'list-length-sum');
  check('ההגשה של נועה ל-B1 נשארה, עם הציון 70', b1 && b1.grade === 70, b1);
  await page.click('#tab-su');
  await page.waitForSelector('.con-table td.hwcol');
  const tbl = await readStudentsTable();
  const g = Object.values(ST[K1].subs).filter(w => w.grade != null).map(w => w.grade);
  const avg = String(Math.round(g.reduce((a, b) => a + b, 0) / g.length));
  check(`טבלת התלמידים: הממוצע של נועה כולל עדיין את הציון של B (${avg}), ומספר ההגשות (${Object.keys(ST[K1].subs).length})`, tbl[nameOf(K1)] && tbl[nameOf(K1)].avg.startsWith(avg) && tbl[nameOf(K1)].subs.startsWith(String(Object.keys(ST[K1].subs).length)), tbl[nameOf(K1)]);
  const t = totals(ST[K1]);
  check(`טבלת התלמידים: ש״ב של נועה בלי B (${t.done}/${t.total})`, tbl[nameOf(K1)] && tbl[nameOf(K1)].hw === `${t.done}/${t.total}`, tbl[nameOf(K1)]);
  await page.click('#view-ex');
  await page.waitForSelector('.gridt');
  check('"לפי תרגיל": העמודה של השאלה מ-B נשארת', (await page.locator(`.gridt thead th.gcol .gt:text-is("${Q('list-length-sum').title}")`).count()) === 1);
});

await step('11. תאימות: לקוח חדש מול שרת ישן (בלי homework) — אין כפתור ואין שגיאה; בקשה בסגנון הישן מקבלת work תקין', async () => {
  await J('use', { pc: 'pcK5', user: 'u' });
  await J('server', { url: `http://127.0.0.1:${PROXY_PORT}` });
  const rf = await J('refresh');
  check('מול השרת הישן: הכניסה בתוקף, בלי "homework" ב-features', rf.status === 'ok' && rf.homeworkFeature === false && rf.mode === 'student', rf);
  const s = await J('sync');
  check('מול השרת הישן: אין שיעורי בית (null) ואין חריגה', s.hw === null, s.hw);
  const wk = await J('work');
  check('מול השרת הישן: הציונים / העבודות עדיין מגיעים (work)', wk.status === 'ok' && Array.isArray(wk.body.work) && wk.body.homework === undefined, wk.body);
  let w = await J('win.open');
  check('מול השרת הישן: חלון המאגר בלי כפתור, והעץ עובד', w.open && !w.button && w.tree.length > 5, w.button);
  await J('win.shot', { name: 'w8-old-server' });
  await J('win.close');
  await J('server', { url: 'real' });
  await J('refresh');
  const back = await J('sync');
  check('חזרה לשרת החדש: שיעורי הבית חוזרים', back.hw && back.hw.sheets.length > 0);
  // לקוח ישן (לפני הפיצ'ר): POST /v1/student/work בלי גוף — מקבל work תקין (homework הוא שדה נוסף שהוא מתעלם ממנו)
  const old = await call('POST', '/v1/student/work', {}, await plug(K1));
  const w1 = old.json && (old.json.work || []).find(x => x.bankId === 'stack-copy-greater');
  check('לקוח ישן מול השרת החדש: work עם השדות הישנים (bankId, title, at, n, grade, again)', old.status === 200 && old.json.ok && w1 && w1.title === Q('stack-copy-greater').title && w1.grade === 88 && w1.again === true && typeof w1.at === 'string', old.json && old.json.work);
  const legacy = await call('GET', '/v1/student/work', null, bearer(await idToken(K1, nameOf(K1))));
  check('"החשבון שלי" (GET) — אותה תשובה', legacy.status === 200 && Array.isArray(legacy.json.work) && legacy.json.work.length === Object.keys(ST[K1].subs).length, legacy.json && legacy.json.work && legacy.json.work.length);
});

await step('12. מחיקת כיתה יא 1 בדף — שיעורי הבית שלה (A, ו-C שעבר אליה) נמחקים', async () => {
  await page.goto(BASE + '/account');
  await page.waitForSelector('#tab-su', { timeout: 30000 });
  await page.click('#tab-su');
  await page.click('.folder:has-text("יא 1")');
  await page.click('button:has-text("מחיקת הכיתה")');
  await page.fill('#confirm-class', 'יא 1');
  await page.click('.confirm button:has-text("מחיקה לצמיתות")');
  await page.waitForSelector('.toast:has-text("הכיתה ״יא 1״ נמחקה")', { timeout: 60000 });
  for (const e of E1) ST[e].deleted = true, ST[e].member = false;
  HW = HW.filter(h => h.classId !== C1);
  const docs = await store.query('homework', { where: [['teacher', '==', T.email]] });
  check('בשרת: נשאר רק D (A ו-C של יא 1 נמחקו)', eq(docs.map(d => d._id), [D.id]), docs.map(d => [d._id, d.title]));
  await gotoHw();
  check('בדף: רק "מחרוזות" ברשימה', eq(await page.locator('.hw-row').evaluateAll(x => x.map(e => e.dataset.id)), [D.id]));
  const k1 = await J('use', { pc: 'pcK1', user: 'u' }).then(() => J('sync'));
  check('נועה (התלמידה נמחקה עם הכיתה): אין שיעורי בית בלקוח', k1.hw === null, k1.hw && k1.hw.label);
  await checkAllStudents('12');
  const k5 = await checkClient('pcK5', K5, '12');
  check('שירה (יא 2): נשאר D בלבד', k5.hw && eq(k5.hw.sheets.map(s => s.id), [D.id]));
});

check('בדף לא היו שגיאות JavaScript', !pageErrors.length, pageErrors.slice(0, 5));
java.stdin.write(JSON.stringify({ id: ++seq, cmd: 'quit' }) + '\n');
java.stdin.end();
await sleep(500);
await browser.close();
server.kill();
oldServer.close();
java.kill();
console.log(`\n${pass} עברו, ${fail} נכשלו` + (failures.length ? '\nנכשלו:\n  ' + failures.join('\n  ') : ''));
console.log('צילומים: ' + SHOTS);
process.exit(fail ? 1 : 0);
