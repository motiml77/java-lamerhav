// שירות התשלום — שכבה אחת שכל ספק מתחבר אליה. הספק נבחר ב-PAY_PROVIDER: "paypal" (למטה), או "demo" לבדיקות במחשב.
// בלי PAY_PROVIDER: "page" — דף תשלום של חברת סליקה, שמוגדר כולו ממסוף ההנהלה (למטה) — בלי לגעת בהגדרות של השרת.
//
// ספק = { id, create(env, payment, origin) → {url, ref, order?}, verify(env, request, store) → {id, status, amount, ref, payer: {name, email, phone}} | null,
//         routes?(request, env, url, helpers) → Response | null, ack?() → גוף התשובה לספק }
// verify חייב לאמת מול הספק (שאילתה חוזרת מהשרת / חתימה) — לא סומכים על ההודעה לבדה.
//
// demo — רק לבדיקות במחשב (עובד רק מול אמולטור של Firestore): דף "תשלום" מדומה עם כפתור.

import { firestoreEmulator } from './google.js';
import { sha256Hex, sameText } from './crypto.js';

export const PAY_PROVIDERS = [];   // הספקים האמיתיים (מוצגים בהגדרות של מסוף ההנהלה)

const page = (title, body) => new Response(`<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#F4F6FB;color:#17213A;display:flex;min-height:100vh;align-items:center;justify-content:center}
.c{background:#fff;border:1px solid #E1E6F0;border-radius:18px;padding:32px 36px;max-width:420px;text-align:center;display:flex;flex-direction:column;gap:14px}
button{height:48px;border:0;border-radius:12px;background:#2F6FED;color:#fff;font:700 16px system-ui;cursor:pointer}</style></head><body><div class="c">${body}</div></body></html>`,
  { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

const DEMO = {
  id: 'demo',
  async create(env, pay, origin) {
    return { url: origin + '/pay/demo?id=' + encodeURIComponent(pay.id), ref: 'demo-' + pay.id };
  },
  async verify(env, request) {
    const b = await request.json().catch(() => ({}));
    return b && b.id ? { id: String(b.id), status: b.status || 'paid', amount: b.amount, ref: 'demo-' + b.id, payer: b.payer || null } : null;
  },
  async routes(request, env, url, h) {
    if (url.pathname !== '/pay/demo' || request.method !== 'GET') return null;
    const id = String(url.searchParams.get('id') || '').replace(/[^A-Za-z0-9_-]/g, '');
    const p = id ? await h.db().get('payments/' + id) : null;
    if (!p) return page('תשלום', '<h1>התשלום לא נמצא</h1>');
    const back = p.kind === 'seats' ? '/account?r=paid' : '/welcome?r=paid';
    return page('תשלום לבדיקה', `<h1 style="margin:0">תשלום לבדיקה</h1><p>${p.title || ''} · ${p.amount} ₪</p>
<input id="nm" placeholder="שם המשלם" value="${p.name || ''}" style="height:44px;border:1.5px solid #C9D2E3;border-radius:10px;padding:0 12px;font:15px system-ui">
<input id="ph" placeholder="טלפון" value="050-1234567" dir="ltr" style="height:44px;border:1.5px solid #C9D2E3;border-radius:10px;padding:0 12px;font:15px system-ui">
<button id="pay" type="button">תשלום (בדיקה)</button>
<script>document.getElementById('pay').onclick=async()=>{await fetch('/v1/pay/notify/demo',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:${JSON.stringify(id)},status:'paid',amount:${+p.amount},payer:{name:document.getElementById('nm').value,phone:document.getElementById('ph').value,email:${JSON.stringify(p.email)}}})});location.href=${JSON.stringify(back)};};</script>`);
  },
};

// ------------------------------------------------------------------ PayPal (Orders v2)
//
// הגדרות ב-Worker: PAY_PROVIDER = "paypal", PAYPAL_CLIENT_ID (לא סוד), PAYPAL_SECRET (סוד), PAYPAL_ENV = "live" (ברירת מחדל: sandbox),
//                   PAYPAL_WEBHOOK_ID (מזהה ה-webhook בחשבון PayPal — בלעדיו הודעות מ-PayPal לא מתקבלות).
//
// הזרימה, והעיקרון: הדפדפן לא מחליט כלום. הסכום נקבע בשרת, ההזמנה נוצרת בשרת, והכסף נגבה (capture) בשרת.
//   1. /v1/pay/start (משתמש מחובר עם Google) → השרת יוצר הזמנה ב-PayPal עם הסכום מההגדרות ו-custom_id = מזהה התשלום שלנו,
//      ושומר אצלנו את מזהה ההזמנה. הדפדפן מקבל רק קישור לדף האישור של PayPal.
//   2. המשלם מאשר ב-PayPal וחוזר ל-/pay/paypal/return?p=<התשלום>&token=<ההזמנה>. השרת גובה את ההזמנה — רק אם זו ההזמנה
//      שהוא עצמו יצר לתשלום הזה — ובודק בתשובה של PayPal: נגבה (COMPLETED), אותו סכום, אותו מטבע, אותו custom_id. רק אז נפתח.
//   3. גיבוי: webhook מ-PayPal (המשלם סגר את הדפדפן לפני החזרה, תשלום שאושר באיחור, החזר כספי). ההודעה מאומתת בחתימה מול
//      PayPal, וגם אז לא סומכים על התוכן שלה: שואלים את PayPal על ההזמנה / הגבייה, ופועלים רק לפי התשובה.
// הכול אידמפוטנטי: חזרה כפולה, הודעה כפולה או שניהם יחד — תשלום אחד (settlePayment + PayPal-Request-Id).

const PP_ID = /^[A-Z0-9]{8,40}$/;          // מזהה הזמנה / גבייה / החזר של PayPal
const OUR_ID = /^[A-Za-z0-9_-]{8,64}$/;    // מזהה התשלום שלנו
let ppToken = { key: '', token: '', until: 0 };

const ppBase = env => (String(env.PAYPAL_ENV || '').toLowerCase() === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');
const money = n => (Math.round(+n * 100) / 100).toFixed(2);

async function ppAccessToken(env) {
  const key = ppBase(env) + '|' + env.PAYPAL_CLIENT_ID;
  const now = Math.floor(Date.now() / 1000);
  if (ppToken.key === key && ppToken.until > now + 60) return ppToken.token;
  const res = await fetch(ppBase(env) + '/v1/oauth2/token', {
    method: 'POST',
    headers: { authorization: 'Basic ' + btoa(env.PAYPAL_CLIENT_ID + ':' + env.PAYPAL_SECRET), 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: 'grant_type=client_credentials',
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new Error('paypal token: ' + res.status);
  ppToken = { key, token: j.access_token, until: now + (+j.expires_in || 300) };
  return j.access_token;
}

/** קריאה ל-PayPal. body: אובייקט, או מחרוזת JSON מוכנה (לאימות חתימה: הגוף המקורי של ההודעה, בלי לפרק ולהרכיב מחדש) */
async function pp(env, method, path, body, requestId) {
  const headers = { authorization: 'Bearer ' + await ppAccessToken(env), accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (requestId) headers['paypal-request-id'] = requestId;     // אותה בקשה פעמיים = אותה תוצאה (לא שתי הזמנות / שתי גביות)
  const res = await fetch(ppBase(env) + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const ppIssue = (r, issue) => Array.isArray(r.json && r.json.details) && r.json.details.some(d => d && d.issue === issue);

/** מה PayPal אומר על גבייה: התוצאה בפורמט של settlePayment, או null (עוד לא הוכרע / לא שלנו) */
function captureResult(pid, cap, order) {
  if (!cap || cap.custom_id !== pid || !cap.amount) return null;
  const payer = order && order.payer ? {
    name: [order.payer.name && order.payer.name.given_name, order.payer.name && order.payer.name.surname].filter(Boolean).join(' '),
    email: order.payer.email_address || '', phone: order.payer.phone && order.payer.phone.phone_number && order.payer.phone.phone_number.national_number || '',
  } : null;
  const base = { id: pid, amount: +cap.amount.value, currency: cap.amount.currency_code, ref: String(cap.id || ''), payer };
  if (cap.status === 'COMPLETED') return Object.assign(base, { status: 'paid' });
  if (cap.status === 'REFUNDED') return { id: pid, status: 'refunded', ref: base.ref };
  if (cap.status === 'DECLINED' || cap.status === 'FAILED') return { id: pid, status: 'failed', ref: base.ref };
  return null;   // PENDING / PARTIALLY_REFUNDED: לא משנים כלום (ההודעה הבאה מ-PayPal תכריע)
}

/**
 * גובה את ההזמנה של התשלום pid (או קורא אותה אם כבר נגבתה), ומחזיר את התוצאה ל-settlePayment. null: עוד לא אושרה / לא שלנו.
 * ההזמנה חייבת להיות זו שהשרת יצר לתשלום הזה (providerOrder) — כך אי אפשר "לסגור" תשלום עם הזמנה אחרת, זולה יותר.
 */
async function ppSettleOrder(env, store, pid, orderId) {
  if (!OUR_ID.test(pid) || !PP_ID.test(orderId)) return null;
  const p = await store.get('payments/' + pid);
  if (!p || p.provider !== 'paypal' || p.providerOrder !== orderId) return null;
  let r = await pp(env, 'POST', '/v2/checkout/orders/' + orderId + '/capture', {}, 'capture-' + pid);
  if (r.status === 422 && ppIssue(r, 'ORDER_ALREADY_CAPTURED')) r = await pp(env, 'GET', '/v2/checkout/orders/' + orderId);
  if (r.status !== 200 && r.status !== 201) return null;       // ORDER_NOT_APPROVED (עוד לא אישר / ביטל), או תקלה: נשאר "ממתין"
  const order = r.json;
  if (order.id !== orderId) return null;
  const unit = (order.purchase_units || [])[0];
  const cap = unit && unit.payments && (unit.payments.captures || [])[0];
  return captureResult(pid, cap, order);
}

const PAYPAL = {
  id: 'paypal',
  async create(env, pay, origin) {
    const r = await pp(env, 'POST', '/v2/checkout/orders', {
      intent: 'CAPTURE',
      purchase_units: [{ reference_id: pay.id, custom_id: pay.id, invoice_id: pay.id, description: String(pay.title || 'DSViz').slice(0, 120),
        amount: { currency_code: pay.currency || 'ILS', value: money(pay.amount) } }],
      payment_source: { paypal: { experience_context: {
        brand_name: 'DSViz', locale: 'he-IL', shipping_preference: 'NO_SHIPPING', user_action: 'PAY_NOW',
        return_url: origin + '/pay/paypal/return?p=' + encodeURIComponent(pay.id), cancel_url: origin + '/pay/paypal/cancel?p=' + encodeURIComponent(pay.id),
      } } },
    }, 'create-' + pay.id);
    const link = (r.json.links || []).find(l => l.rel === 'payer-action') || (r.json.links || []).find(l => l.rel === 'approve');
    // הקישור שהדפדפן יקבל חייב להיות של PayPal עצמו
    if ((r.status !== 200 && r.status !== 201) || !PP_ID.test(String(r.json.id || '')) || !link || !/^https:\/\/www\.(sandbox\.)?paypal\.com\//.test(String(link.href))) {
      throw new Error('paypal create: ' + r.status + ' ' + (r.json.name || ''));
    }
    return { url: link.href, ref: r.json.id, order: r.json.id };
  },
  /** webhook: חתימה מול PayPal, ואז שאילתה חוזרת על ההזמנה / הגבייה. מה שכתוב בהודעה עצמה משמש רק כדי לדעת על מה לשאול */
  async verify(env, request, store) {
    const raw = await request.text();
    if (!env.PAYPAL_WEBHOOK_ID || raw.length > 200000) throw new Error('paypal webhook: not configured');
    let ev;
    try { ev = JSON.parse(raw); } catch (e) { return null; }
    const hd = n => String(request.headers.get(n) || '');
    const v = await pp(env, 'POST', '/v1/notifications/verify-webhook-signature',
      '{"auth_algo":' + JSON.stringify(hd('paypal-auth-algo')) + ',"cert_url":' + JSON.stringify(hd('paypal-cert-url')) + ',"transmission_id":' + JSON.stringify(hd('paypal-transmission-id'))
      + ',"transmission_sig":' + JSON.stringify(hd('paypal-transmission-sig')) + ',"transmission_time":' + JSON.stringify(hd('paypal-transmission-time'))
      + ',"webhook_id":' + JSON.stringify(String(env.PAYPAL_WEBHOOK_ID)) + ',"webhook_event":' + raw + '}');
    if (v.status !== 200 || v.json.verification_status !== 'SUCCESS') throw new Error('paypal webhook: bad signature');
    const res = ev && ev.resource || {}, type = String(ev && ev.event_type || '');
    if (type === 'CHECKOUT.ORDER.APPROVED') {      // אישר ולא חזר לאתר: גובים עכשיו
      const pid = String(((res.purchase_units || [])[0] || {}).custom_id || '');
      return ppSettleOrder(env, store, pid, String(res.id || ''));
    }
    if (/^PAYMENT\.CAPTURE\./.test(type)) {
      // בהחזר כספי ה-resource הוא ההחזר, והגבייה בקישור "up"
      const up = (res.links || []).find(l => l && l.rel === 'up' && /\/v2\/payments\/captures\/[A-Z0-9]+$/.test(String(l.href)));
      const capId = up ? String(up.href).split('/').pop() : String(res.id || '');
      if (!PP_ID.test(capId)) return null;
      const c = await pp(env, 'GET', '/v2/payments/captures/' + capId);
      if (c.status !== 200) return null;
      const pid = String(c.json.custom_id || '');
      if (!OUR_ID.test(pid)) return null;
      const p = await store.get('payments/' + pid);
      const orderId = c.json.supplementary_data && c.json.supplementary_data.related_ids && c.json.supplementary_data.related_ids.order_id;
      if (!p || p.provider !== 'paypal' || (orderId && orderId !== p.providerOrder)) return null;
      return captureResult(pid, c.json, null);
    }
    return null;
  },
  async routes(request, env, url, h) {
    if (request.method !== 'GET' || (url.pathname !== '/pay/paypal/return' && url.pathname !== '/pay/paypal/cancel')) return null;
    const pid = String(url.searchParams.get('p') || ''), store = h.db();
    const p = OUR_ID.test(pid) ? await store.get('payments/' + pid) : null;
    const home = p && p.kind === 'seats' ? '/account' : '/welcome';
    const go = to => new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
    if (!p || p.provider !== 'paypal') return go('/welcome?r=error');
    if (url.pathname === '/pay/paypal/cancel') return go(home + (home === '/welcome' ? '?r=pay' : ''));
    const n = await ppSettleOrder(env, store, pid, String(url.searchParams.get('token') || '')).catch(() => null);
    if (n) await h.settlePayment(n);
    // גם כשעוד לא הוכרע (PayPal עוד בודק): הדף מחכה לאישור, והודעה מ-PayPal תשלים
    return go(home + '?r=paid');
  },
};

PAY_PROVIDERS.push('paypal');

// ------------------------------------------------------------------ דף תשלום של חברת סליקה ("page")
//
// לכל חברת סליקה שנותנת (1) דף תשלום בכתובת שאפשר לצרף לה סכום ומזהה, ו-(2) הודעה מהשרת שלה לשרת שלנו כשהתשלום בוצע
// ("Notify URL" / "Callback" / "IPN" / "Webhook"). הכול מוגדר במסוף ההנהלה (הגדרות ← "שירות התשלום"):
//   payPageUrl      — הכתובת של דף התשלום, עם מקומות למילוי: {amount} (60), {amount2} (60.00), {agorot} (6000), {id} (המזהה שלנו),
//                     {email}, {name}, {title}, {return} (לאן חוזרים אחרי התשלום). חייבת להיות https ולכלול {id} וסכום.
//   payNotifyHash   — SHA-256 של המפתח שבכתובת לאישורי התשלום (‎/v1/pay/notify/page?key=...‎). המפתח עצמו מוצג פעם אחת, כשיוצרים אותו.
//   payFieldId / payFieldAmount / payFieldStatus — שמות השדות בהודעה (אפשר נתיב עם נקודות: data.sum). ריק — מזהים לבד.
//   payOkValues / payRefundValues — אילו ערכים בשדה הסטטוס אומרים "שולם" / "הוחזר" (מופרדים בפסיק). בלי שדה סטטוס — כל הודעה = שולם.
//   payAmountUnit   — "ils" (שקלים) או "agorot": באיזו יחידה הסכום מגיע בהודעה.
// האבטחה: (1) רק מי שיודע את המפתח יכול לשלוח הודעה; (2) המזהה הוא של תשלום שהשרת יצר (אקראי, לא ניתן לניחוש);
// (3) נפתח רק אם שולם בדיוק הסכום שהשרת קבע (settlePayment) — מי ששינה את הסכום בכתובת לא מקבל כלום.

const flat = (o, pre, out, depth) => {
  if (o && typeof o === 'object' && depth < 5) for (const [k, v] of Object.entries(o).slice(0, 80)) flat(v, pre ? pre + '.' + k : k, out, depth + 1);
  else if (pre && (typeof o === 'string' || typeof o === 'number' || typeof o === 'boolean')) out[pre] = String(o).slice(0, 300);
  return out;
};
/** הערך של שדה: השם המדויק / נתיב עם נקודות, ואחרת — שדה שהשם האחרון בנתיב שלו הוא השם הזה (בלי הבדל בין אותיות גדולות לקטנות) */
function field(f, name) {
  if (!name) return undefined;
  if (f[name] !== undefined) return f[name];
  const want = String(name).toLowerCase();
  for (const [k, v] of Object.entries(f)) if (k.toLowerCase() === want || k.toLowerCase().endsWith('.' + want)) return v;
  return undefined;
}
const firstOf = (f, names) => { for (const n of names) { const v = field(f, n); if (v !== undefined && v !== '') return v; } return undefined; };
const listOf = v => String(v || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
const AMOUNT_NAMES = ['sum', 'amount', 'total', 'price', 'paymentSum', 'transactionSum', 'TranzilaSum'];
const fill = (tpl, map) => String(tpl).replace(/\{(amount2|amount|agorot|id|email|name|title|return)\}/g, (m, k) => encodeURIComponent(map[k]));

/** הכתובת של דף התשלום תקינה? '' — כן; אחרת מה חסר (מוצג במסוף ההנהלה) */
export function pageUrlProblem(tpl) {
  const t = String(tpl || '').trim();
  if (!t) return '';
  if (t.length > 800) return 'הכתובת ארוכה מדי.';
  let u;
  try { u = new URL(fill(t, { amount: 1, amount2: '1.00', agorot: 100, id: 'x', email: 'a@b.c', name: 'n', title: 't', return: 'https://x/y' })); } catch (e) { return 'זו לא כתובת תקינה.'; }
  if (u.protocol !== 'https:') return 'הכתובת חייבת להתחיל ב-https://';
  if (!/\{id\}/.test(t)) return 'חסר {id} — המזהה של התשלום, שחברת הסליקה מחזירה בהודעת האישור.';
  if (!/\{(amount|amount2|agorot)\}/.test(t)) return 'חסר הסכום: {amount}, {amount2} או {agorot}.';
  return '';
}
export const pageReady = s => !!(s && s.payPageUrl && !pageUrlProblem(s.payPageUrl) && s.payNotifyHash);

/** קורא את ההודעה של חברת הסליקה (כתובת, טופס או JSON) לשדות שטוחים: { 'data.sum': '60', ... } — בלי המפתח */
async function notifyFields(request) {
  const url = new URL(request.url), f = {};
  for (const [k, v] of url.searchParams) if (k !== 'key') f[k] = String(v).slice(0, 300);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const raw = await request.text();
    if (raw.length > 100000) throw new Error('page notify: too large');
    const type = String(request.headers.get('content-type') || '').toLowerCase();
    let json = null;
    if (type.includes('json') || /^\s*[{[]/.test(raw)) { try { json = JSON.parse(raw); } catch (e) { json = null; } }
    if (json) flat(json, '', f, 0);
    else for (const [k, v] of new URLSearchParams(raw)) f[k] = String(v).slice(0, 300);
  }
  return f;
}

function pageProvider(s) {
  return {
    id: 'page',
    async create(env, pay, origin) {
      const amount = Math.round(+pay.amount * 100) / 100;
      const url = fill(s.payPageUrl, { amount: Number.isInteger(amount) ? String(amount) : money(amount), amount2: money(amount), agorot: Math.round(amount * 100), id: pay.id,
        email: pay.email || '', name: pay.name || '', title: pay.title || 'DSViz', return: origin + '/pay/page/return?p=' + pay.id });
      if (!/^https:\/\//.test(url)) throw new Error('page create: bad url');
      return { url, ref: pay.id };
    },
    async verify(env, request, store) {
      const key = new URL(request.url).searchParams.get('key') || request.headers.get('x-dsviz-pay-key') || '';
      if (!s.payNotifyHash || key.length < 20 || !sameText(await sha256Hex(key), s.payNotifyHash)) throw new Error('page notify: bad key');
      const f = await notifyFields(request);
      // המזהה שלנו: השדה שהוגדר, ואחרת — כל ערך בהודעה שנראה כמו מזהה ושיש תשלום כזה (עד 12 בדיקות)
      let pid = '', p = null;
      const named = field(f, s.payFieldId);
      const candidates = named !== undefined ? [named] : Object.values(f).filter(v => OUR_ID.test(v) && v.length >= 16 && v.length <= 24).slice(0, 12);
      for (const c of candidates) {
        if (!OUR_ID.test(c)) continue;
        const doc = await store.get('payments/' + c);
        if (doc && doc.provider === 'page') { pid = c; p = doc; break; }
      }
      if (!p) { const e = new Error('page notify: no payment'); e.fields = Object.keys(f).slice(0, 30); throw e; }
      const st = String(field(f, s.payFieldStatus) === undefined ? '' : field(f, s.payFieldStatus)).trim().toLowerCase();
      let status = 'paid';
      if (s.payFieldStatus) status = listOf(s.payRefundValues).includes(st) ? 'refunded' : listOf(s.payOkValues).includes(st) ? 'paid' : 'failed';
      const rawAmount = s.payFieldAmount ? field(f, s.payFieldAmount) : firstOf(f, AMOUNT_NAMES);
      const num = rawAmount === undefined ? NaN : +String(rawAmount).replace(/[^0-9.]/g, '');
      const amount = Number.isFinite(num) ? (s.payAmountUnit === 'agorot' ? num / 100 : num) : undefined;
      const ref = firstOf(f, ['transactionId', 'transaction_id', 'asmachta', 'ConfirmationCode', 'confirmation', 'index', 'uid', 'transaction.uid', 'payment_id']);
      const payer = { name: firstOf(f, ['fullName', 'payerName', 'contact', 'customer_name', 'name', 'cardName']) || '', email: firstOf(f, ['payerEmail', 'email', 'customer_email']) || '',
        phone: firstOf(f, ['payerPhone', 'phone', 'customer_phone', 'cell']) || '' };
      return { id: pid, status, amount, ref: String(ref || pid).slice(0, 120), payer, fields: Object.keys(f).slice(0, 30) };
    },
    ack() { return { ok: true, received: true }; },
  };
}

/** חזרה מדף התשלום של חברת הסליקה: הדף שלנו מחכה לאישור (שמגיע בהודעה מהשרת שלה) */
export async function pageReturn(request, url, store) {
  if (request.method !== 'GET' || (url.pathname !== '/pay/page/return' && url.pathname !== '/pay/page/cancel')) return null;
  const pid = String(url.searchParams.get('p') || '');
  const p = OUR_ID.test(pid) ? await store.get('payments/' + pid) : null;
  const cancel = url.pathname === '/pay/page/cancel';
  const to = !p ? '/welcome?r=error' : p.kind === 'test' ? '/admin#settings' : p.kind === 'seats' ? (cancel ? '/account' : '/account?r=paid') : cancel ? '/welcome?r=pay' : '/welcome?r=paid';
  return new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}

PAY_PROVIDERS.push('page');

/** s — ההגדרות (config/settings): בלי PAY_PROVIDER בשרת, שירות התשלום הוא דף התשלום שהוגדר במסוף ההנהלה */
export function payProvider(env, s) {
  const id = String(env.PAY_PROVIDER || '').toLowerCase().trim();
  if (id === 'demo') return firestoreEmulator(env) ? DEMO : null;
  if (id === 'paypal') return env.PAYPAL_CLIENT_ID && env.PAYPAL_SECRET ? PAYPAL : null;
  if (!id || id === 'page') return pageReady(s) ? pageProvider(s) : null;
  return null;
}

export const _payTest = { reset() { ppToken = { key: '', token: '', until: 0 }; } };
