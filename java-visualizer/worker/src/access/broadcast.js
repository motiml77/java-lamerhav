// הודעה לכולם — מסוף ההנהלה: מורים ותלמידים, בווטסאפ ובמייל.
//   • ווטסאפ: אין שליחה המונית אוטומטית ממספר רגיל, ולכן המסוף פותח לכל נמען את ווטסאפ עם ההודעה מוכנה (wa.me),
//     ונותן להעתיק את כל המספרים / להוריד אותם כאנשי קשר. הכול בדפדפן — השרת רק מחזיר את הרשימות (GET /v1/admin/teachers, /students).
//   • מייל: POST /v1/admin/broadcast/email — עד 100 נמענים בכל קריאה (Resend batch), רק כתובות של מורים / תלמידים שקיימים במערכת,
//     {{שם}} מוחלף בשם הפרטי של כל נמען. שליחה לרבים דורשת דומיין מאומת ב-Resend (ALERT_FROM עם הדומיין);
//     בלי זה Resend שולח רק לכתובת שבה נפתח החשבון — אז אפשר רק "ניסיון אליי", והמסוף מציע לפתוח את Gmail עם כולם בעותק מוסתר.

import { Fail } from '../http.js';
import { db } from './firestore.js';

const BATCH = 100;           // Resend: עד 100 מיילים בקריאה אחת
const PER_DAY = 2000;        // תקרה יומית — שלא תצא בטעות הודעה כפולה לכולם שוב ושוב
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').slice(0, n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const emailOk = e => /^[^\s@/]{1,64}@[^\s@/]{1,190}\.[^\s@/.]{2,}$/.test(e);

/** מאיזו כתובת שולחים, והאם אפשר לשלוח לרבים (דומיין משלנו, לא onboarding@resend.dev) */
export function broadcastMail(env) {
  const from = String(env.ALERT_FROM || '').trim();
  const key = !!env.RESEND_API_KEY;
  const domain = key && !!from && !/@resend\.dev\b/i.test(from);
  return { key, domain, from: from || 'DSViz <onboarding@resend.dev>' };
}

/** השם הפרטי — מה שמחליף את {{שם}} */
export function firstName(name) {
  return String(name || '').trim().split(/\s+/)[0] || '';
}

/** {{שם}} → השם הפרטי. בלי שם: "שלום {{שם}}," → "שלום," */
export function personalize(text, name) {
  const n = firstName(name);
  return String(text || '').replace(/[ \t]*\{\{\s*שם\s*\}\}/g, m => (n ? m.replace(/\{\{\s*שם\s*\}\}/, n) : ''));
}

function html(body) {
  const paras = String(body).split(/\n{2,}/).map(p => '<p style="margin:0 0 12px">' + esc(p).replace(/\n/g, '<br>') + '</p>').join('');
  return '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.65;color:#17213A">' + paras + '</div>';
}

async function dayCount(env, add) {
  const kv = env.USAGE && typeof env.USAGE.get === 'function' ? env.USAGE : env.STATS && typeof env.STATS.get === 'function' ? env.STATS : null;
  if (!kv) return 0;
  const key = 'broadcast:' + new Date().toISOString().slice(0, 10);
  const n = +(await kv.get(key)) || 0;
  if (add) await kv.put(key, String(n + add), { expirationTtl: 3 * 86400 });
  return n;
}

/**
 * b = { subject, body, to: [emails] (עד 100), test: true — רק אליי }
 * מחזיר { sent, skipped: [{ email, why }] }
 */
export async function adminBroadcastEmail(env, u, b, log) {
  const cfg = broadcastMail(env);
  if (!cfg.key) throw new Fail(409, 'no_mail', 'שליחת מייל עוד לא מוגדרת בשרת (RESEND_API_KEY).');
  const subject = clip(b.subject, 150).replace(/\s+/g, ' ').trim();
  const body = clip(b.body, 5000).replace(/\r\n?/g, '\n').trim();
  if (!subject) throw new Fail(400, 'subject', 'כותבים נושא למייל.');
  if (!body) throw new Fail(400, 'body', 'כותבים את תוכן ההודעה.');
  let list;
  const skipped = [];
  if (b.test) {
    list = [{ email: u.email, name: u.name || '' }];
  } else {
    if (!cfg.domain) throw new Fail(409, 'no_domain', 'כדי לשלוח מייל לרבים מהשרת צריך דומיין מאומת ב-Resend (ALERT_FROM). עד אז — "פתיחה ב-Gmail".');
    const to = [...new Set((Array.isArray(b.to) ? b.to : []).map(e => String(e || '').trim().toLowerCase()))].filter(Boolean);
    if (!to.length) throw new Fail(400, 'to', 'לא נבחרו נמענים.');
    if (to.length > BATCH) throw new Fail(400, 'too_many', 'עד ' + BATCH + ' נמענים בכל שליחה.');
    if ((await dayCount(env, 0)) + to.length > PER_DAY) throw new Fail(429, 'day_limit', 'הגעתם לתקרה של ' + PER_DAY + ' מיילים ביום. אפשר להמשיך מחר.');
    const store = db(env);
    const docs = await store.getMany(to.flatMap(e => ['teachers/' + e, 'students/' + e]));
    list = [];
    to.forEach((e, i) => {
      const t = docs[2 * i], s = docs[2 * i + 1];
      if (!emailOk(e)) return skipped.push({ email: e, why: 'כתובת לא תקינה' });
      if (!t && !s) return skipped.push({ email: e, why: 'לא מורה ולא תלמיד במערכת' });
      if (!t && s && s.blocked) return skipped.push({ email: e, why: 'תלמיד חסום' });
      list.push({ email: e, name: (t && t.name) || (s && (s.fullName || s.name)) || '' });
    });
  }
  if (list.length) {
    const payload = list.map(r => {
      const text = personalize(body, r.name);
      return { from: cfg.from, to: [r.email], subject: personalize(subject, r.name), text, html: html(text) };
    });
    const res = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const why = await res.text().catch(() => '');
      if (res.status === 403 || /testing emails|verify a domain/i.test(why)) throw new Fail(409, 'no_domain', 'Resend שולח כרגע רק לכתובת שבה נפתח החשבון. כדי לשלוח לכולם צריך לאמת דומיין ב-Resend. עד אז — "פתיחה ב-Gmail".');
      throw new Fail(502, 'mail_failed', 'שירות המייל החזיר שגיאה (' + res.status + '). נסו שוב בעוד דקה.');
    }
    if (!b.test) await dayCount(env, list.length);
  }
  if (log) await log(db(env), u.email, b.test ? 'broadcast.test' : 'broadcast.email', '', list.length + ' נמענים · ' + subject);
  return { ok: true, sent: list.length, skipped };
}
