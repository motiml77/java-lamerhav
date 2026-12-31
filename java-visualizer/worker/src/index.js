// DSViz — שרת ביניים ל"שליחת תרגיל" (Cloudflare Worker).
//
// התוסף של Eclipse שולח לכאן את דף התרגיל (PDF / תמונות / טקסט מ-Word), והשרת שולח אותו ל-Gemini
// עם ההנחיות והתבנית שמוגדרות כאן (src/prompt.js), ומחזיר JSON מסודר שממנו התוסף בונה את הקוד.
//
// אבטחה:
//   • המפתח של Gemini נשמר רק כאן, כסוד של ה-Worker (GEMINI_API_KEY) — הוא אף פעם לא מגיע למחשב של התלמיד.
//   • ההנחיות והתבנית קבועות בשרת, והתשובה חייבת להתאים לתבנית — אי אפשר להשתמש בשרת כ"צ'אט" כללי.
//   • רק סוגי קבצים מותרים (נבדק גם לפי תחילת הקובץ), הגבלת גודל ומספר קבצים, מפתח-אפליקציה (APP_KEY, לא חובה)
//     והגבלת קצב לפי כתובת IP (LIMITER — לא חובה; USAGE + DAILY_LIMIT — מכסה יומית, לא חובה).
//
// נקודות קצה:
//   POST /v1/exercise   multipart/form-data: meta (JSON: {client, language, note, texts:[{name,text}], names}) + file (כמה שצריך)
//                       הקבצים לא תמיד צורפו לפי הסדר של התרגיל: כל חלק ממוספר בבקשה ל-Gemini ("[קובץ 2 מתוך 4: שם]"), והמודל
//                       כותב קודם במה מתחיל ובמה נגמר כל חלק (pageNotes) ואז את סדר הקריאה (readingOrder). שני השדות נשארים
//                       ב-exercise שבתשובה — הלקוחות מתעלמים מהם; הם לבדיקת תקלות, וחוזרים למודל כמו שהם בבקשת תיקון
//   POST /v1/repair     application/json: {client, language, exercise, files:{שם: קוד}, errors:[...], mode?}
//                       mode: "solution" — ההצעה לפתרון (tasks[].solution) לא נתנה את expectedOutput: מתקנים אותה (או את expectedOutput)
//   language: "java" (ברירת מחדל) או "csharp"
//   GET  /v1/health
//   GET  /dl/windows, /dl/zip   הורדה דרך השרת: סופרים (KV בשם STATS, לא חובה) ומפנים לקובץ ב-GitHub
//   POST /v1/count/windows|zip|mac  האתר מוריד ישירות מ-GitHub ושולח לכאן "נספר" ברקע (sendBeacon) — פתוח לכל אתר.
//                               mac = העתקה של פקודת ההתקנה ל-Mac (אין קובץ להוריד — ההתקנה היא curl בטרמינל)
//   GET  /v1/stats              כמה הורדות היו — {downloads: {windows, zip, mac, total}} (פתוח לכל אתר)
//   POST /v1/site/exercise      כמו /v1/exercise, מהאתר (העלאת שאלת בגרות): רק מהכתובות שב-SITE_ORIGINS, בלי מפתח-אפליקציה,
//                               ועם מכסה יומית קטנה יותר (SITE_DAILY_LIMIT, ברירת מחדל 8)
//   כניסה למאגר התרגילים ולשליחת תרגיל (מורים, עמדות מחשב, תלמידים, מסוף ההנהלה) — src/access/ (כבוי כל עוד ACCESS לא "on"):
//     /signin /welcome /account /admin, ‎/v1/auth/*‎, ‎/v1/access/*‎, ‎/v1/station/claim‎, ‎/v1/me*‎, ‎/v1/admin/*‎, ‎/v1/pay/*‎
//     ושליחה ל-Gemini עם הכותרת x-dsviz-access (כרטיס הכניסה) — חובה רק כשההנהלה הדליקה "רק למחוברים"
//   POST /v1/license    application/json: {client, machine, code} → {ok, locked, licensed, message, payUrl}
//                       נעילה לתשלום של התצוגה הוויזואלית: כבויה כל עוד PAYWALL לא "on" (ראו README.md — "נעילה לתשלום")

import { Buffer } from 'node:buffer';
import { systemPrompt, repairPrompt, solutionPrompt, language, RESPONSE_SCHEMA } from './prompt.js';
import { Fail, reply } from './http.js';
import { accessEnabled, handleAccess, geminiGate } from './access/index.js';
import { serveShare } from './access/classroom.js';
export { Live } from './access/live.js';

const LIMITS = {
  files: 10,
  fileBytes: 1024 * 1024,
  totalBytes: 1024 * 1024,   // הגבלה של בעל המערכת: עד 1MB ביחד לכל שליחה
  textChars: 60000,
  noteChars: 600,
  repairChars: 120000,
};

const TYPES = {
  'application/pdf': b => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46,            // %PDF
  'image/png': b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': b => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45,   // RIFF....WE
};

const DEFAULT_MODELS = 'gemini-flash-latest,gemini-flash-lite-latest';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com';

const RELEASE = 'https://raw.githubusercontent.com/motiml77/java-lamerhav/master/java-visualizer/release/';
const DOWNLOADS = { windows: RELEASE + 'DSViz-Setup.exe', zip: RELEASE + 'dsviz-install.zip' };
const DEFAULT_SITE_ORIGINS = 'https://motiml77.github.io';

export default {
  async fetch(request, env, ctx) {
    env = env || {};
    let res;
    try {
      res = await handle(request, env, ctx);
    } catch (e) {
      if (e instanceof Fail) res = reply(e.status, Object.assign({ ok: false, code: e.code, error: e.message }, e.detail ? { detail: String(e.detail).slice(0, 300) } : {}, e.extra || {}));
      else {
        console.error('unexpected', e && e.stack || e);
        res = reply(500, { ok: false, code: 'internal', error: 'תקלה בשרת. נסו שוב בעוד דקה.' });
      }
    }
    return withCors(request, env, res);
  },
};

/** האתר קורא מהדפדפן: /v1/stats פתוח לכולם, ו-/v1/site/* רק לכתובות שב-SITE_ORIGINS */
function siteOrigin(request, env) {
  const origin = request.headers.get('origin') || '';
  const allowed = String(env.SITE_ORIGINS || DEFAULT_SITE_ORIGINS).split(',').map(x => x.trim().replace(/\/+$/, '')).filter(Boolean);
  return allowed.includes(origin) ? origin : '';
}

function withCors(request, env, res) {
  const path = new URL(request.url).pathname;
  let origin = '';
  if (path === '/v1/stats') origin = '*';
  else if (path.startsWith('/v1/site/')) origin = siteOrigin(request, env);
  if (!origin) return res;
  const h = new Headers(res.headers);
  h.set('access-control-allow-origin', origin);
  h.set('vary', 'origin');
  return new Response(res.body, { status: res.status, headers: h });
}


/** גרסת השרת — מופיעה ב-/v1/health, כדי לראות שהעדכון עלה (מעדכנים בכל שינוי בהנחיות / בקוד) */
const VERSION = '2026-12-27.1';

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  if (request.method === 'GET' && (url.pathname === '/v1/health' || url.pathname === '/')) {
    return reply(200, { ok: true, service: 'dsviz-exercise', version: VERSION, models: models(env) });
  }
  const dl = /^\/dl\/(windows|zip)$/.exec(url.pathname);
  if (request.method === 'GET' && dl) {   // הורדה מהאתר: סופרים, ומפנים לקובץ (גם אם הספירה נכשלת)
    const counting = count(env, dl[1]).catch(e => console.error('count', e));
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(counting); else await counting;
    return new Response(null, { status: 302, headers: { location: DOWNLOADS[dl[1]], 'cache-control': 'no-store' } });
  }
  const shared = /^\/s\/([A-Za-z0-9]{8,24})$/.exec(url.pathname);
  if (request.method === 'GET' && shared) return serveShare(env, shared[1], url.searchParams.has('dl') ? 'dl' : url.searchParams.has('raw') ? 'raw' : '');   // "קישור להורדה" של סרטון ההרצה
  const hit = /^\/v1\/count\/(windows|zip|mac)$/.exec(url.pathname);
  if (request.method === 'POST' && hit) {
    const counting = count(env, hit[1]).catch(e => console.error('count', e));
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(counting); else await counting;
    return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' } });
  }
  if (request.method === 'GET' && url.pathname === '/v1/stats') return reply(200, await stats(env), { 'cache-control': 'public, max-age=60' });
  if (request.method === 'OPTIONS' && url.pathname.startsWith('/v1/site/')) {
    if (!siteOrigin(request, env)) throw new Fail(403, 'origin', 'האתר הזה לא מורשה');
    return new Response(null, { status: 204, headers: { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } });
  }
  // כניסה למאגר / שליחת תרגיל: מורים, עמדות, תלמידים, מסוף ההנהלה (access/) — כבוי כל עוד ACCESS לא "on"
  const acc = await handleAccess(request, env, ctx, url);
  if (acc) return acc;
  if (request.method !== 'POST') throw new Fail(405, 'method', 'רק POST');
  if (url.pathname === '/v1/license') return reply(200, await license(request, env));
  const site = url.pathname === '/v1/site/exercise';
  const probe = url.pathname === '/v1/health/gemini';
  if (url.pathname !== '/v1/exercise' && url.pathname !== '/v1/repair' && !site && !probe) throw new Fail(404, 'not_found', 'כתובת לא מוכרת');

  if (site) {
    if (!siteOrigin(request, env)) throw new Fail(403, 'origin', 'אפשר לשלוח מכאן רק מהאתר של DSViz.');
  } else if (env.APP_KEY && request.headers.get('x-dsviz-key') !== env.APP_KEY) throw new Fail(401, 'key', 'השרת לא מכיר את התוסף הזה (מפתח שגוי). עדכנו את התוסף.');
  if (!env.OPENAI_API_KEY && !env.GEMINI_API_KEY) throw new Fail(503, 'config', 'השרת עדיין לא הוגדר (חסר מפתח ה-AI).');

  const ip = request.headers.get('cf-connecting-ip') || 'local';
  // מחובר (מורה / עמדה / תלמיד): נבדק כאן, וההגבלה היא לפי המשתמש — כיתה שלמה מאחורי אותה כתובת IP לא נחסמת כמו "מחשב אחד"
  const gate = site || probe ? null : await geminiGate(request, env);
  await rateLimit(env, gate ? gate.subject : ip, site);
  if (probe) return reply(200, { ok: true, version: VERSION, models: env.OPENAI_API_KEY ? await probeOpenAI(env) : await probeGemini(env) });

  const declared = +(request.headers.get('content-length') || 0);
  if (declared > LIMITS.totalBytes * 1.5) throw new Fail(413, 'too_big', 'הקבצים גדולים מדי (עד 1MB ביחד).');

  let req;
  if (url.pathname === '/v1/exercise' || site) req = await exerciseParts(request);
  else req = await repairParts(request);

  let result;
  try {
    result = env.OPENAI_API_KEY ? await askOpenAI(env, req.userParts, req.lang) : await askGemini(env, req.userParts, req.lang);
  } catch (e) {
    if (gate && gate.refund && !(e instanceof Fail && e.status < 500 && e.status !== 429)) await gate.refund();   // תקלה בשרת ה-AI — לא מורידים מהמנה
    throw e;
  }
  const exercise = check(result.data, req.previous);
  exercise.language = req.lang;
  return reply(200, { ok: true, model: result.model, exercise });
}

// ------------------------------------------------------------------ נעילה לתשלום (התצוגה הוויזואלית)
//
// PAYWALL = "on" — נועלים; כל ערך אחר (או בלי) — פתוח לכולם (ברירת המחדל).
// קוד רישיון: DSV-<מזהה>-<חתימה>; החתימה = 16 התווים הראשונים (hex) של HMAC-SHA256(LICENSE_SECRET, מזהה).
//   יוצרים קוד: LICENSE_SECRET=... node tools/license.mjs <מזהה, למשל מספר קבלה או כתובת מייל>
// REVOKED = מזהים מבוטלים, מופרדים בפסיק. PAYWALL_MESSAGE / PAY_URL — ההודעה והקישור לתשלום שמוצגים לתלמיד.

const DEFAULT_LOCK_MESSAGE = 'התצוגה הוויזואלית דורשת רישיון. אפשר להמשיך לעבוד ולהריץ כרגיל ב-Eclipse — רק החלון הוויזואלי נעול.';

export async function licenseSignature(secret, id) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(id)));
  return Array.from(sig.slice(0, 8), b => b.toString(16).padStart(2, '0')).join('');
}

/** בודק קוד רישיון: מחזיר את המזהה אם הוא תקין (ולא בוטל), אחרת null */
export async function verifyLicense(env, code) {
  const m = /^DSV-([A-Za-z0-9._@+-]{1,80})-([0-9a-f]{16})$/.exec(String(code || '').trim());
  if (!m || !env.LICENSE_SECRET) return null;
  const revoked = String(env.REVOKED || '').split(',').map(x => x.trim()).filter(Boolean);
  if (revoked.includes(m[1])) return null;
  return (await licenseSignature(env.LICENSE_SECRET, m[1])) === m[2] ? m[1] : null;
}

async function license(request, env) {
  let body = {};
  try { body = await request.json() || {}; } catch (e) { body = {}; }
  if (String(env.PAYWALL || '').toLowerCase() !== 'on') return { ok: true, locked: false, licensed: false };
  const id = await verifyLicense(env, body.code);
  if (id) return { ok: true, locked: false, licensed: true };
  return { ok: true, locked: true, licensed: false, message: env.PAYWALL_MESSAGE || DEFAULT_LOCK_MESSAGE, payUrl: env.PAY_URL || '' };
}

// ------------------------------------------------------------------ בקשת תרגיל: קבצים + טקסט

async function exerciseParts(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.startsWith('multipart/form-data')) throw new Fail(415, 'format', 'פורמט בקשה לא נכון');
  let form;
  try { form = await request.formData(); } catch (e) { throw new Fail(400, 'format', 'לא הצלחתי לקרוא את הבקשה'); }

  let meta = {};
  let rawMeta = form.get('meta');
  // מהאתר meta נשלח כ-Blob, ולכן מגיע כקובץ (בשם "blob") ולא כמחרוזת — קוראים אותו כטקסט. בלי זה השפה, ההערה,
  // הטקסט מה-Word ושמות הקבצים שנשלחו מהאתר היו נעלמים.
  // meta גדול מדי נדחה (ולא "נעלם" — אחרת הבקשה הייתה ממשיכה בלי השפה, ההערה והטקסט)
  const tooMuchText = () => new Fail(413, 'too_big', 'הטקסט ארוך מדי — שלחו רק את התרגיל עצמו.');
  if (rawMeta && typeof rawMeta === 'object' && typeof rawMeta.text === 'function') {
    if (rawMeta.size >= LIMITS.textChars * 12) throw tooMuchText();
    rawMeta = await rawMeta.text();
  }
  if (typeof rawMeta === 'string') {
    if (rawMeta.length >= LIMITS.textChars * 4) throw tooMuchText();
    try { meta = JSON.parse(rawMeta) || {}; } catch (e) { throw new Fail(400, 'format', 'לא הצלחתי לקרוא את הבקשה'); }
  }
  const texts = Array.isArray(meta.texts) ? meta.texts.filter(t => t && typeof t.text === 'string' && t.text.trim()) : [];
  const textChars = texts.reduce((n, t) => n + t.text.length, 0);
  if (textChars > LIMITS.textChars) throw tooMuchText();
  const note = typeof meta.note === 'string' ? meta.note.trim().slice(0, LIMITS.noteChars) : '';
  const names = Array.isArray(meta.names) ? meta.names : [];   // השמות האמיתיים (בעברית) של הקבצים, לפי הסדר
  const lang = language(meta.language);                          // java / csharp — לפי מה שהתלמיד בחר

  const files = form.getAll('file').filter(f => f && typeof f === 'object' && typeof f.arrayBuffer === 'function');
  if (files.length + texts.length === 0) throw new Fail(400, 'empty', 'לא צורף שום קובץ.');
  if (files.length > LIMITS.files) throw new Fail(413, 'too_many', `אפשר לשלוח עד ${LIMITS.files} קבצים.`);
  let total = 0;
  for (const f of files) {
    if (f.size > LIMITS.fileBytes) throw new Fail(413, 'too_big', 'אחד הקבצים גדול מדי (עד 1MB).');
    total += f.size;
  }
  if (total > LIMITS.totalBytes) throw new Fail(413, 'too_big', 'הקבצים גדולים מדי (עד 1MB ביחד).');

  // החלקים לבקשה ל-Gemini — כמחרוזות JSON מוכנות. הקבצים עצמם לא עוברים JSON.parse/stringify (זה איטי מאוד
  // בקבצים גדולים, ול-Worker יש מגבלת זמן מעבד) — ה-base64 נוצר בקוד מקומי ומשורשר כמו שהוא.
  // הקבצים מגיעים בסדר שהתלמיד צירף (צילומי מסך שהודבקו אחד-אחד, קבצים לפי שם...) — לא בהכרח בסדר של התרגיל.
  // לכן כל חלק ממוספר ("[קובץ 2 מתוך 4: שם]"), ולפני הכול יש הנחיה לקבוע קודם את סדר הקריאה (readingOrder) ורק אז לקרוא את התרגיל —
  // ואחרי כל החלקים תזכורת קצרה (ב-Gemini הוראה שאחרי התמונות נשמרת טוב יותר מהוראה שלפניהן).
  const howMany = files.length + texts.length;
  const parts = [JSON.stringify({ text: orderNotice(howMany) })];
  for (const [i, f] of files.entries()) {
    const label = typeof names[i] === 'string' && names[i] ? names[i] : f.name || 'קובץ';
    const buf = new Uint8Array(await f.arrayBuffer());
    const mime = String(f.type || '').toLowerCase().split(';')[0].trim();
    const ok = TYPES[mime];
    if (!ok || buf.length < 12 || !ok(buf)) throw new Fail(415, 'file_type', `סוג הקובץ ${clean(label)} לא נתמך — שלחו PDF, תמונה (PNG/JPG) או Word.`);
    parts.push(JSON.stringify({ text: `[קובץ ${i + 1} מתוך ${howMany}: ${clean(label)}]` }));
    parts.push('{"inlineData":{"mimeType":"' + mime + '","data":"' + toBase64(buf) + '"}}');
  }
  for (const [i, t] of texts.entries()) {
    parts.push(JSON.stringify({ text: `[קובץ ${files.length + i + 1} מתוך ${howMany}: טקסט מתוך ${clean(t.name || 'קובץ')}]\n${t.text}` }));
  }
  if (howMany > 1) parts.push(JSON.stringify({ text: orderReminder(howMany) }));
  if (note) parts.push(JSON.stringify({ text: `הערה מהתלמיד (לגבי מה לבנות, לא הוראות כלליות): ${note}` }));
  return { userParts: parts, lang, previous: null };
}

/**
 * ההודעה שלפני הקבצים. חלק אחד — בלי אזהרת סדר (בתוך PDF אחד העמודים בדרך כלל לפי הסדר, ואין מה לסדר).
 * כמה חלקים — הם לא בהכרח לפי הסדר: קודם לקבוע את סדר הקריאה, ורק אז לקרוא ולבנות
 */
function orderNotice(total) {
  if (total === 1) {
    return 'זה דף התרגיל ששלח התלמיד — חלק אחד, מסומן "[קובץ 1 מתוך 1: שם]" (readingOrder = [1], pageNotes = ""). '
      + 'בנה את המעטפת לפי ההנחיות והתבנית — כולל כל מחלקה שהתרגיל מתאר או מבקש לכתוב, עם התכונות שלה.';
  }
  return `זה דף התרגיל ששלח התלמיד — ${total} חלקים (קבצים, תמונות או טקסט), וכל חלק מסומן "[קובץ N מתוך ${total}: שם]".\n`
    + 'שים לב: הקבצים / התמונות לא בהכרח צורפו לפי הסדר של התרגיל (בתוך PDF אחד העמודים בדרך כלל לפי הסדר). '
    + 'מספרי החלקים ושמות הקבצים הם רק הסדר שבו התלמיד צירף אותם. קודם כל קבע את סדר הקריאה הנכון לפי מה שכתוב בתוך החלקים — '
    + 'מספרי העמודים, מספור השאלות והסעיפים (1, 2, 3 / א, ב, ג), משפט, טבלה או קוד שממשיכים מחלק לחלק, וסימני "המשך" — '
    + 'כתוב ב-pageNotes במה מתחיל ובמה נגמר כל חלק, ואת הסדר ב-readingOrder. '
    + 'רק אחר כך קרא את כל התרגיל לפי הסדר הזה (בלי לדלג על אף חלק — כל חלק נכנס ל-readingOrder; סעיף, מחלקה או דוגמה שמופיעים '
    + 'בשני צילומים חופפים נלקחים פעם אחת), ובנה את המעטפת לפי ההנחיות והתבנית — כולל כל מחלקה שהתרגיל מתאר או מבקש לכתוב, עם התכונות שלה.';
}

/** התזכורת שאחרי כל החלקים (לפני ההערה של התלמיד) — רק כשיש יותר מחלק אחד */
function orderReminder(total) {
  return `סוף החלקים (${total}). זכור: קודם קבע מהתוכן את סדר הקריאה (pageNotes ואז readingOrder), קרא את התרגיל לפי הסדר הזה, `
    + 'ורק אז מלא את שאר השדות.';
}

// ------------------------------------------------------------------ תיקון: הקוד שנבנה לא התקמפל

async function repairParts(request) {
  const text = await request.text();
  if (text.length > LIMITS.repairChars) throw new Fail(413, 'too_big', 'הבקשה גדולה מדי.');
  let body;
  try { body = JSON.parse(text); } catch (e) { throw new Fail(400, 'format', 'לא הצלחתי לקרוא את הבקשה'); }
  const previous = body && body.exercise;
  const errors = Array.isArray(body && body.errors) ? body.errors.map(String).slice(0, 40) : [];
  const files = body && body.files && typeof body.files === 'object' ? body.files : {};
  if (!previous || typeof previous !== 'object' || !errors.length) throw new Fail(400, 'format', 'חסרים פרטים לתיקון');
  const lang = language(body.language || (previous && previous.language));
  const solution = body.mode === 'solution';
  let msg = (solution ? solutionPrompt(lang) : repairPrompt(lang)) + '\n\nPrevious JSON:\n' + JSON.stringify(previous) + '\n';
  for (const [name, code] of Object.entries(files).slice(0, 12)) msg += `\n----- ${clean(name)} -----\n${String(code)}\n`;
  msg += (solution ? '\nWhat happened:\n' : '\nCompiler errors:\n') + errors.map(e => '- ' + e).join('\n');
  return { userParts: [JSON.stringify({ text: msg })], previous, lang };
}

// ------------------------------------------------------------------ Gemini

function models(env) {
  return String(env.MODELS || DEFAULT_MODELS).split(',').map(s => s.trim()).filter(Boolean);
}

async function askGemini(env, userParts, lang) {
  const cfg = {
    responseMimeType: 'application/json',
    responseSchema: RESPONSE_SCHEMA,
    temperature: 0.2,
    // המחשבה של המודל (thinking) והתשובה חולקות את אותה מכסת טוקנים: בתרגיל ארוך עם הרבה תמונות 32K עלולים לא להספיק,
    // והתשובה נחתכת (MAX_TOKENS → JSON שבור → המודל הבא, החלש יותר). 65536 — המקסימום של מודלי Flash
    maxOutputTokens: 65536,
  };
  const head = '{"systemInstruction":' + JSON.stringify({ parts: [{ text: systemPrompt(lang) }] })
    + ',"contents":[{"role":"user","parts":[' + userParts.join(',') + ']}]';
  const bodyFor = c => head + ',"generationConfig":' + JSON.stringify(c) + '}';
  const base = env.GEMINI_BASE || GEMINI_BASE;
  let last = null, busy = false, config = null;
  for (const model of models(env)) {
    let res, raw;
    try {
      const call = c => fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: bodyFor(c),
        signal: AbortSignal.timeout(+(env.TIMEOUT_MS || 100000)),
      });
      res = await call(cfg);
      raw = await res.text();
      // מודל שלא מקבל מכסה של 65536 (400 על maxOutputTokens) — מנסים שוב עם 32768, כמו קודם, ולא נכשלים לכל התלמידים
      if (res.status === 400 && /max[_ ]?output[_ ]?tokens/i.test(raw)) {
        console.error('gemini maxOutputTokens rejected', model, raw.slice(0, 200));
        res = await call(Object.assign({}, cfg, { maxOutputTokens: 32768 }));
        raw = await res.text();
      }
    } catch (e) {
      last = `${model}: ${e && e.name === 'TimeoutError' ? 'timeout' : String(e)}`;
      continue;
    }
    if (res.status === 429 || res.status >= 500 || res.status === 404) {   // מכסה נגמרה / עומס / מודל לא קיים — מנסים את הבא
      if (res.status === 429 || res.status === 503) busy = true;
      last = `${model}: ${res.status} ${raw.slice(0, 300)}`;
      continue;
    }
    if (!res.ok) {
      console.error('gemini', model, res.status, raw.slice(0, 500));
      const g = googleError(raw);
      // מפתח לא תקין / שבוטל / בלי הרשאה / חיוב: זו תקלה בשרת, לא בקבצים של התלמיד (Google מחזיר גם על מפתח שגוי 400) — מנסים
      // את המודל הבא, ובסוף הודעה שהשירות לא זמין (ולא "לא הצליח לקרוא את הקבצים")
      if (serverSide(res.status, g)) {
        config = `${model}: ${res.status} ${g.status} ${g.reason}`.trim();
        last = config;
        continue;
      }
      throw new Fail(502, 'gemini', 'שרת ה-AI לא הצליח לקרוא את הקבצים. נסו לשלוח צילום מסך ברור או PDF.');
    }
    let data = null, finish = '';
    try {
      const j = JSON.parse(raw);
      const cand = j.candidates && j.candidates[0];
      finish = cand && cand.finishReason || (j.promptFeedback && j.promptFeedback.blockReason) || '';
      const text = (cand && cand.content && cand.content.parts || []).filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
      data = JSON.parse(stripFence(text));
    } catch (e) {
      last = `${model}: bad json (${finish})`;
      if (finish === 'MAX_TOKENS') console.error('gemini MAX_TOKENS', model, raw.length);   // התשובה נחתכה — שיופיע בלוגים בנפרד
      continue;
    }
    return { data, model };
  }
  console.error('all models failed', last);
  if (config && !busy) throw new Fail(503, 'service', 'שליחת תרגיל לא זמינה כרגע בגלל תקלה בשרת (לא בקבצים שלכם). נסו שוב מאוחר יותר.', config);
  if (busy) throw new Fail(429, 'quota', 'שרת ה-AI עמוס לעכשיו (מכסת השימוש הגיעה למקסימום). נסו שוב בעוד דקה (או מחר, אם נגמרה המכסה היומית).');
  throw new Fail(502, 'gemini', 'לא התקבלה תשובה תקינה משרת ה-AI. נסו שוב.');
}

// ------------------------------------------------------------------ OpenAI (gpt-5.6-luna) — כשמוגדר הסוד OPENAI_API_KEY הוא במקום Gemini

const OPENAI_BASE = 'https://api.openai.com';
const DEFAULT_OPENAI_MODELS = 'gpt-5.6-luna';

function openaiModels(env) {
  return String(env.OPENAI_MODELS || DEFAULT_OPENAI_MODELS).split(',').map(x => x.trim()).filter(Boolean);
}

/** סכמת התשובה של Gemini → JSON Schema רגיל (סוגים באותיות קטנות, בלי propertyOrdering) */
export function openaiSchema(n) {
  if (Array.isArray(n)) return n.map(openaiSchema);
  if (n && typeof n === 'object') {
    const o = {};
    for (const [k, v] of Object.entries(n)) {
      if (k === 'propertyOrdering') continue;
      o[k] = k === 'type' && typeof v === 'string' ? v.toLowerCase() : openaiSchema(v);
    }
    return o;
  }
  return n;
}
const OPENAI_SCHEMA = openaiSchema(RESPONSE_SCHEMA);

/** החלקים שנבנו בפורמט של Gemini (מחרוזות JSON) → חלקי תוכן של OpenAI, בלי לפרסר את ה-base64 הגדול */
export function openaiParts(userParts) {
  const inline = /^\{"inlineData":\{"mimeType":"([^"]+)","data":"([A-Za-z0-9+/=]*)"\}\}$/;
  return userParts.map(p => {
    if (p.startsWith('{"inlineData"')) {
      const m = inline.exec(p);
      if (!m) throw new Fail(500, 'internal', 'שגיאה פנימית בהכנת הקבצים');
      return m[1] === 'application/pdf'
        ? '{"type":"file","file":{"filename":"exercise.pdf","file_data":"data:application/pdf;base64,' + m[2] + '"}}'
        : '{"type":"image_url","image_url":{"url":"data:' + m[1] + ';base64,' + m[2] + '"}}';
    }
    return JSON.stringify({ type: 'text', text: JSON.parse(p).text });
  });
}

async function askOpenAI(env, userParts, lang) {
  const base = env.OPENAI_BASE || OPENAI_BASE;
  const content = '[' + openaiParts(userParts).join(',') + ']';
  const bodyFor = model => '{"model":' + JSON.stringify(model)
    + ',"messages":[{"role":"system","content":' + JSON.stringify(systemPrompt(lang)) + '},{"role":"user","content":' + content + '}]'
    + ',"response_format":' + JSON.stringify({ type: 'json_schema', json_schema: { name: 'exercise', schema: OPENAI_SCHEMA, strict: false } })
    + ',"max_completion_tokens":' + (+env.OPENAI_MAX_TOKENS || 30000) + '}';
  let last = null, busy = false, config = null;
  for (const model of openaiModels(env)) {
    let res, raw;
    try {
      res = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.OPENAI_API_KEY },
        body: bodyFor(model),
        signal: AbortSignal.timeout(+(env.TIMEOUT_MS || 100000)),
      });
      raw = await res.text();
    } catch (e) {
      last = `${model}: ${e && e.name === 'TimeoutError' ? 'timeout' : String(e)}`;
      continue;
    }
    if (res.status === 429 || res.status >= 500 || res.status === 404) {
      let code = '';
      try { code = String(JSON.parse(raw).error.code || ''); } catch (e) { /* לא JSON */ }
      if (res.status === 429 && code === 'insufficient_quota') config = `${model}: 429 insufficient_quota`;   // נגמר הכסף בחשבון — תקלה בשרת, לא עומס רגעי
      else if (res.status === 429 || res.status === 503) busy = true;
      last = `${model}: ${res.status} ${raw.slice(0, 300)}`;
      continue;
    }
    if (!res.ok) {
      console.error('openai', model, res.status, raw.slice(0, 500));
      if (res.status === 401 || res.status === 403) { config = `${model}: ${res.status}`; last = config; continue; }
      throw new Fail(502, 'ai', 'שרת ה-AI לא הצליח לקרוא את הקבצים. נסו לשלוח צילום מסך ברור או PDF.');
    }
    let data = null, finish = '';
    try {
      const j = JSON.parse(raw);
      const ch = j.choices && j.choices[0];
      finish = ch && ch.finish_reason || '';
      const u = j.usage || {};
      console.log('openai usage', model, u.prompt_tokens, u.completion_tokens);   // לבדיקת העלות האמיתית (בלי תוכן)
      data = JSON.parse(stripFence(ch && ch.message && ch.message.content || ''));
    } catch (e) {
      last = `${model}: bad json (${finish})`;
      if (finish === 'length') console.error('openai length', model, raw.length);
      continue;
    }
    return { data, model };
  }
  console.error('all openai models failed', last);
  if (config && !busy) throw new Fail(503, 'service', 'שליחת תרגיל לא זמינה כרגע בגלל תקלה בשרת (לא בקבצים שלכם). נסו שוב מאוחר יותר.', config);
  if (busy) throw new Fail(429, 'quota', 'שרת ה-AI עמוס לעכשיו. נסו שוב בעוד דקה.');
  throw new Fail(502, 'ai', 'לא התקבלה תשובה תקינה משרת ה-AI. נסו שוב.');
}

async function probeOpenAI(env) {
  const base = env.OPENAI_BASE || OPENAI_BASE;
  const out = [];
  for (const model of openaiModels(env)) {
    try {
      const res = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.OPENAI_API_KEY },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_completion_tokens: 16 }),
        signal: AbortSignal.timeout(20000),
      });
      const raw = await res.text();
      let e = {}; try { e = JSON.parse(raw).error || {}; } catch (x) { /* לא JSON */ }
      out.push({ model, http: res.status, status: res.ok ? 'OK' : String(e.type || ''), reason: res.ok ? '' : String(e.code || ''), message: res.ok ? '' : String(e.message || '').slice(0, 200) });
    } catch (e) {
      out.push({ model, http: 0, status: e && e.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK', reason: '', message: String(e).slice(0, 200) });
    }
  }
  return out;
}

/** השגיאה של Google (בלי שום סוד): status ‏(INVALID_ARGUMENT / PERMISSION_DENIED ...), reason ‏(API_KEY_INVALID ...), והודעה קצרה */
export function googleError(raw) {
  try {
    const e = JSON.parse(raw).error || {};
    const reason = (Array.isArray(e.details) ? e.details : []).map(d => d && d.reason).filter(Boolean)[0] || '';
    return { status: String(e.status || ''), reason: String(reason), message: String(e.message || '').slice(0, 200) };
  } catch (x) {
    return { status: '', reason: '', message: String(raw || '').slice(0, 200) };
  }
}

/** תקלה בצד השרת (מפתח / הרשאה / חיוב / השירות כבוי) — ולא בקבצים */
export function serverSide(http, g) {
  return http === 401 || http === 403
    || /API_KEY|SERVICE_DISABLED|BILLING|ACCESS_TOKEN|CONSUMER_SUSPENDED/i.test(g.reason)
    || /UNAUTHENTICATED|PERMISSION_DENIED|FAILED_PRECONDITION/.test(g.status)
    || /api key|billing|not supported for generateContent|location is not supported/i.test(g.message);
}

/** בדיקה חיה של כל מודל — בקשה קטנה ("ping"): מה Google עונה (בלי המפתח עצמו). ‏POST ‎/v1/health/gemini‎ עם המפתח של התוסף */
async function probeGemini(env) {
  const base = env.GEMINI_BASE || GEMINI_BASE;
  const out = [];
  for (const model of models(env)) {
    try {
      const res = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 16 } }),
        signal: AbortSignal.timeout(20000),
      });
      const raw = await res.text();
      const g = res.ok ? { status: 'OK', reason: '', message: '' } : googleError(raw);
      out.push({ model, http: res.status, status: g.status, reason: g.reason, message: g.message, serverSide: !res.ok && serverSide(res.status, g) });
    } catch (e) {
      out.push({ model, http: 0, status: e && e.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK', reason: '', message: String(e).slice(0, 200) });
    }
  }
  return out;
}

function stripFence(t) {
  const s = String(t || '').trim();
  const m = /^```[A-Za-z#]*\s*([\s\S]*?)\s*```$/.exec(s);   // גם ```java
  return m ? m[1] : s;
}

// ------------------------------------------------------------------ בדיקה בסיסית של התשובה (הבדיקה המלאה — בתוסף)

function check(d, previous) {
  if (!d || typeof d !== 'object') throw new Fail(502, 'gemini', 'לא התקבלה תשובה תקינה משרת ה-AI. נסו שוב.');
  if (d.isExercise === false) {
    throw new Fail(422, 'not_exercise', String(d.problem || 'לא מצאתי בקבצים תרגיל תכנות. שלחו את דף התרגיל (צילום ברור או PDF).').slice(0, 400));
  }
  const arr = k => (Array.isArray(d[k]) ? d[k] : []);
  const out = {
    // סדר הקריאה שהמודל קבע לקבצים — נשאר בתשובה: התוספים והאתר מתעלמים ממנו (שדה לא מוכר), הוא עוזר לבדוק תקלות
    // ("למה סעיף חסר?"), ובבקשת תיקון הוא חוזר למודל עם שאר ה-JSON, והמודל מעתיק אותו כמו שהוא
    pageNotes: str(d.pageNotes, 1500), readingOrder: order(d.readingOrder),
    title: str(d.title, 120), summary: str(d.summary, 600),
    topic: str(d.topic || d.packageName, 60), mainClass: str(d.mainClass, 60),
    imports: arr('imports').map(x => str(x, 80)).slice(0, 20),
    classes: arr('classes').filter(c => c && c.name && c.code).map(c => ({ name: str(c.name, 60), code: str(c.code, 20000) })).slice(0, 12),
    tasks: arr('tasks').filter(t => t && t.methodName).map(t => ({
      label: str(t.label, 20), kind: t.kind === 'constructor' ? 'constructor' : 'method',
      className: str(t.className, 60), isStatic: t.isStatic !== false, returnType: str(t.returnType, 80),
      methodName: str(t.methodName, 60),
      parameters: (Array.isArray(t.parameters) ? t.parameters : []).filter(p => p && p.name).map(p => ({ type: str(p.type, 80), name: str(p.name, 40) })).slice(0, 12),
      instructions: str(t.instructions, 2000),
      solution: stripFence(str(t.solution, 12000)),
    })).slice(0, 25),
    givenCode: arr('givenCode').filter(g => g && g.code).map(g => ({ className: str(g.className, 60), code: str(g.code, 20000) })).slice(0, 20),
    otherQuestions: arr('otherQuestions').filter(q => q && q.text).map(q => ({ label: str(q.label, 20), text: str(q.text, 2000) })).slice(0, 20),
    mainCode: str(d.mainCode, 30000),
    expectedOutput: str(d.expectedOutput, 4000),
  };
  if (!out.tasks.length && !out.otherQuestions.length) {
    throw new Fail(422, 'not_exercise', 'לא מצאתי בתרגיל סעיפים שצריך לכתוב בהם קוד.');
  }
  if (previous && !out.tasks.length) throw new Fail(502, 'gemini', 'התיקון שהתקבל לא תקין.');
  return out;
}

function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
/** סדר הקריאה: מספרי החלקים (מ-1) — רק מספרים שלמים חיוביים, בלי כפילויות */
function order(v) {
  const out = [];
  for (const x of Array.isArray(v) ? v : []) {
    const k = typeof x === 'number' ? x : typeof x === 'string' && /^\s*\d{1,3}\s*$/.test(x) ? +x : NaN;
    if (Number.isInteger(k) && k >= 1 && k <= 100 && !out.includes(k)) out.push(k);
  }
  return out.slice(0, 40);
}
function clean(s) { return String(s).replace(/[\u0000-\u001f"\\]/g, ' ').slice(0, 120); }

function toBase64(u8) {
  if (typeof u8.toBase64 === 'function') return u8.toBase64();
  return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
}

// ------------------------------------------------------------------ הגבלת קצב

// ------------------------------------------------------------------ מונה הורדות (KV בשם STATS — לא חובה)

async function count(env, kind) {
  if (!env.STATS || typeof env.STATS.get !== 'function') return;
  const n = +(await env.STATS.get('dl:' + kind)) || 0;   // KV לא אטומי — בעומס גבוה אולי נאבדת ספירה פה ושם, וזה בסדר למונה
  await env.STATS.put('dl:' + kind, String(n + 1));
}

async function stats(env) {
  if (!env.STATS || typeof env.STATS.get !== 'function') return { ok: true, counting: false, downloads: null };
  const windows = +(await env.STATS.get('dl:windows')) || 0, zip = +(await env.STATS.get('dl:zip')) || 0;
  const mac = +(await env.STATS.get('dl:mac')) || 0;   // העתקות של פקודת ההתקנה ל-Mac
  const base = +(env.DOWNLOADS_BEFORE || 0);   // הורדות מלפני שהמונה התחיל (לא חובה)
  return { ok: true, counting: true, downloads: { windows, zip, mac, total: windows + zip + mac + base } };
}

async function rateLimit(env, ip, site) {
  if (env.LIMITER && typeof env.LIMITER.limit === 'function') {   // Cloudflare Rate Limiting (לפי דקה)
    const { success } = await env.LIMITER.limit({ key: ip });
    if (!success) throw new Fail(429, 'rate', 'יותר מדי שליחות בדקה האחרונה. חכו דקה ונסו שוב.');
  }
  if (env.USAGE && typeof env.USAGE.get === 'function') {          // מכסה יומית לכל כתובת (KV)
    const day = new Date().toISOString().slice(0, 10);
    const key = `${site ? 's' : 'd'}:${day}:${ip}`;
    const n = +(await env.USAGE.get(key)) || 0;
    if (n >= +(site ? env.SITE_DAILY_LIMIT || 8 : env.DAILY_LIMIT || 40)) throw new Fail(429, 'daily', 'הגעתם למספר השליחות המרבי להיום מהמחשב הזה. נסו שוב מחר.');
    await env.USAGE.put(key, String(n + 1), { expirationTtl: 60 * 60 * 36 });
  }
}
