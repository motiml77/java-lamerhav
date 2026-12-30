// /account — החשבון שלי בדפדפן: מורה — עמדת הניהול (console.js: מחשבי המעבדה, תלמידים בכיתות, הגשות), חבילות, בקשות מההנהלה;
// תלמיד — עצמאי / משויך למורה (קוד המורה), מצב המאגר; והמחשבים המחוברים
import { boot, currentUser, googleSignIn, api, h, icon, ICONS, googleLogo, topBar, fmtDate, ago, daysSince, busy, toast, ask, logoutWeb } from '/static/common.js';
import { mountConsole } from '/static/console.js';
import { registerForm, missing } from '/static/register.js';

const app = document.getElementById('app');
let user = null;
let me = null;

const STATUS = { open: ['ממתינה', 'orange'], approved: ['אושרה', 'green'], declined: ['נדחתה', 'gray'] };

function requestText(r) {
  if (r.kind === 'seats') return `${r.amount} עמדות נוספות`;   // בקשות ישנות
  if (r.kind === 'release') return `שחרור ״${r.stationName}״`;
  return 'הרשאת מורה';
}

function requestDialog(kind, station) {   // רק "לשחרר מחשב" — עמדות נוספות קונים בחבילה
  const d = h('dialog', { class: 'modal', 'aria-labelledby': 'rq-t' });
  const amount = h('input', { class: 'field num', type: 'number', min: '1', max: '500', value: '5', id: 'rq-n', style: { width: '96px' } });
  const note = h('textarea', { class: 'field', rows: '2', id: 'rq-note', placeholder: kind === 'seats' ? 'למשל: נפתחה מעבדה חדשה עם 10 מחשבים' : 'למשל: המחשב הוחלף בחדש' });
  const send = h('button', { type: 'button', class: 'btn primary' }, 'שליחת הבקשה');
  const close = () => { d.close(); d.remove(); };
  send.onclick = () => busy(send, async () => {
    const body = kind === 'seats' ? { kind, amount: +amount.value, note: note.value } : { kind, stationId: station.id, note: note.value };
    const r = await api('POST', '/v1/me/request', body);
    close();
    toast(r.already ? 'כבר יש בקשה כזו שמחכה להנהלה.' : 'הבקשה נשלחה להנהלה.');
    load();
  });
  d.append(h('div', { class: 'in' },
    h('h2', { id: 'rq-t' }, kind === 'seats' ? 'בקשת עמדות נוספות' : `בקשה לשחרר את ״${station.name}״`),
    h('p', { class: 'muted' }, kind === 'seats' ? 'ההנהלה רואה את הבקשה ומחליטה. אחרי האישור המספר החדש מופיע כאן מיד.' : 'אחרי שההנהלה משחררת, ההיתר חוזר אליך ואפשר לחבר מחשב אחר.'),
    kind === 'seats' ? h('label', { class: 'lbl', for: 'rq-n', style: { flexDirection: 'row', alignItems: 'center', gap: '12px' } }, 'כמה עמדות להוסיף', amount) : null,
    h('label', { class: 'lbl', for: 'rq-note' }, 'הסבר קצר (לא חובה)', note),
    h('div', { class: 'row' }, send, h('button', { type: 'button', class: 'btn', onclick: close }, 'ביטול'))));
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(d);
  d.showModal();
}

/**
 * מורה, כשמרכז הבקרה עוד לא פתוח לו (הגרסה הרגילה): הדף כמו שהיה לפני מרכז הבקרה — קוד המורה, העמדות (עם "בקשה לשחרר"),
 * וחבילות. מרכז הבקרה נפתח למורה שהתוסף שלו הוא הגרסה עם מרכז הבקרה, לחשבונות בדיקה, או כשההנהלה פותחת אותו לכולם
 */
function teacherCards(t) {
  const copy = h('button', { type: 'button', class: 'btn primary grow' }, 'העתקת הקוד');
  copy.onclick = async () => { try { await navigator.clipboard.writeText(t.code); toast('הקוד הועתק'); } catch (e) { toast(t.code); } };
  const free = Math.max(0, t.seats - t.used);
  const pct = t.seats ? Math.min(100, Math.round(100 * t.used / t.seats)) : 100;
  const stations = t.stations || [];
  const pendingRelease = new Set(me.requests.filter(r => r.kind === 'release' && r.status === 'open').map(r => r.stationName));
  return [
    h('section', { class: 'card' },
      h('h2', null, 'קוד המורה'),
      h('p', { class: 'muted' }, 'מקלידים את הקוד הזה פעם אחת בכל מחשב של הכיתה ("עמדת מחשב"). כל מחשב שמתחבר משתמש בהיתר אחד.'),
      h('div', { class: 'codebox' }, h('span', { class: 'mono' }, t.code)),
      h('div', { class: 'row' }, copy),
      h('p', { class: 'small muted' }, 'הקוד קבוע — אותו קוד לכל השנים.')),
    h('section', { class: 'card' },
      h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'baseline' } }, h('h2', null, 'עמדות מחשב'),
        h('span', { class: 'muted' }, h('b', { style: { color: 'var(--ink)', fontSize: '20px' } }, String(t.used)), ` מתוך ${t.seats} בשימוש`)),
      h('span', { class: 'bar big ' + (free ? 'ok' : 'full') }, h('span', { style: { width: pct + '%' } })),
      t.sends ? h('div', { class: 'small', style: { marginTop: '10px' } }, 'שליחות תרגיל החודש (המורה וכל העמדות יחד): ', h('b', null, String(t.sends.n)), ` מתוך ${t.sends.limit}`, t.sends.n >= t.sends.limit ? ' — המנה נגמרה, תתחדש בתחילת החודש הבא' : '') : null,
      h('div', { class: 'small muted' }, free ? `נשארו ${free} היתרים פנויים` : 'כל ההיתרים בשימוש — מחשב חדש יקבל "אין עוד היתרים"'),
      h('div', { class: 'list' }, stations.length ? stations.map(s => h('div', { class: 'item' + (daysSince(s.lastSeen) > 30 ? ' stale' : '') },
        h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, s.name), h('div', { class: 'small muted' }, (daysSince(s.lastSeen) > 30 ? 'לא נראתה ' + daysSince(s.lastSeen) + ' יום' : 'פעילה ' + ago(s.lastSeen)))),
        pendingRelease.has(s.name) ? h('span', { class: 'pill orange' }, 'בקשה נשלחה')
          : h('a', { href: '#', class: 'small', style: { fontWeight: 600 }, onclick: e => { e.preventDefault(); requestDialog('release', s); } }, 'בקשה לשחרר')))
        : h('div', { class: 'empty' }, 'עוד אין מחשבים מחוברים.')),
      h('span', { class: 'small muted' }, 'מחשב שהוחלף? "בקשה לשחרר" — וההנהלה מחזירה את ההיתר.')),
    packagesCard(),
  ];
}

function packagesCard() {
  const list = me.packages || [];
  return h('section', { class: 'card', style: { gridColumn: '1 / -1' } },
    h('div', { class: 'row wrap', style: { justifyContent: 'space-between', alignItems: 'baseline' } }, h('h2', null, 'עוד עמדות מחשב'),
      h('span', { class: 'small muted' }, 'העמדות מתווספות מיד אחרי התשלום.')),
    list.length ? h('div', { class: 'packs' }, list.map(p => {
      const b = h('button', { type: 'button', class: 'btn primary wide' }, `קנייה · ${p.price} ₪`);
      b.onclick = () => busy(b, async () => { const r = await api('POST', '/v1/pay/start', { kind: 'seats', package: p.index }); location.href = r.url; });
      return h('div', { class: 'pack' }, h('div', { class: 'display', style: { fontSize: '30px', fontWeight: 700 } }, String(p.seats)), h('div', { class: 'muted' }, 'עמדות נוספות'), b);
    })) : h('p', { class: 'muted' }, 'החבילות עוד לא פתוחות לקנייה. בינתיים — פונים להנהלה.'));
}

async function waitSeats() {
  // חזרה מדף התשלום: מחכים שהתשלום יאושר (בדרך כלל כמה שניות) ואז מציגים את המספר החדש
  const since = Date.now() - 15 * 60000;
  for (let i = 0; i < 40; i++) {
    const m = await api('GET', '/v1/me').catch(() => null);
    const paid = m && m.payments.find(p => p.kind === 'seats' && p.status === 'paid' && Date.parse(p.paidAt) > since);
    if (paid) { history.replaceState(null, '', '/account'); toast(`התשלום התקבל — נוספו ${paid.seats} עמדות`); return; }
    await new Promise(r => setTimeout(r, 3000));
  }
  toast('התשלום עוד לא אושר. אם חויבת — העמדות יתווספו לבד בדקות הקרובות.', true);
}

function requestsCard() {
  if (!me.requests.length) return null;
  return h('section', { class: 'card' }, h('h2', null, 'הבקשות שלי'),
    h('div', { class: 'stack' }, me.requests.map(r => h('div', { class: 'list' }, h('div', { class: 'item' },
      h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, requestText(r)),
        h('div', { class: 'small muted' }, r.status === 'open' ? 'נשלחה ' + ago(r.createdAt) : (r.status === 'approved' ? 'אושרה ' : 'נדחתה ') + fmtDate(r.decidedAt) + (r.reason ? ' · ' + r.reason : ''))),
      h('span', { class: 'pill ' + STATUS[r.status][1] }, STATUS[r.status][0]))))));
}

/** תלמיד: עצמאי, או משויך למורה בקוד הקבוע של המורה (מופיע אצלו ב"תלמידים", ויכול להגיש לו תרגילים) */
function teacherLinkCard() {
  const st = me.student.state || { mode: '', teacher: null };
  const code = h('input', { class: 'field mono', id: 'join-code', maxlength: '6', placeholder: 'W8S2', 'aria-label': 'קוד המורה', style: { width: '120px', textAlign: 'center' } });
  const join = h('button', { type: 'button', class: 'btn primary' }, 'הצטרפות');
  const doJoin = replace => busy(join, async () => {
    const r = await api('POST', '/v1/student/join', { code: code.value, replace: !!replace });
    if (r.status === 'replace') {
      if (await ask({ title: `לעבור למורה ${r.teacher.name}?`, text: 'אפשר להיות משויך למורה אחד. המורה הקודם יראה אותך כ"עזב", והתרגילים שהגשת לו נשארים אצלו.', ok: 'מעבר' })) return doJoin(true);
      return;
    }
    const msg = { 'bad-code': 'הקוד לא נכון. בודקים אותו מול המורה (4 תווים, אותיות באנגלית וספרות).', closed: 'המורה סגר כרגע את ההצטרפות. פונים למורה.', blocked: 'המורה הזה לא פעיל כרגע.' }[r.status];
    if (msg) { toast(msg, true); return; }
    toast(`הצטרפת למורה ${r.teacher.name}`);
    load();
  });
  join.onclick = () => doJoin(false);
  code.onkeydown = e => { if (e.key === 'Enter') doJoin(false); };
  const form = h('div', { class: 'stack' },
    h('label', { class: 'lbl', for: 'join-code' }, 'קוד המורה'),
    h('div', { class: 'row' }, code, join),
    h('p', { class: 'small muted' }, 'המורה יראה את השם שלך, את המייל ואת התרגילים שתגיש לו.'));
  if (st.teacher) {
    const leave = h('button', { type: 'button', class: 'btn sm' }, 'יציאה מהמורה');
    leave.onclick = async () => {
      if (!await ask({ title: `לצאת מהמורה ${st.teacher.name}?`, text: 'לא תוכל להגיש לו תרגילים עד שתצטרף שוב עם הקוד. התרגילים שכבר הגשת נשארים אצלו.', ok: 'יציאה', danger: true })) return;
      busy(leave, async () => { await api('POST', '/v1/student/leave', {}); toast('יצאת מהמורה'); load(); });
    };
    return h('section', { class: 'card' }, h('h2', null, 'המורה שלי'),
      h('div', { class: 'row' }, h('span', { class: 'pill green' }, 'משויך'), h('b', null, st.teacher.name), h('span', { class: 'muted' }, st.teacher.school || '')),
      h('p', { class: 'small muted' }, 'בתוכנה (Eclipse, Visual Studio, IntelliJ): הכפתור "הגשה למורה" שולח לו את התרגיל.'), leave);
  }
  if (st.mode === 'independent') {
    return h('section', { class: 'card' }, h('h2', null, 'המורה שלי'),
      h('div', { class: 'row' }, h('span', { class: 'pill gray' }, 'תלמיד עצמאי')),
      h('p', { class: 'muted' }, 'יש לך קוד מורה? אפשר להצטרף בכל זמן:'), form);
  }
  const indep = h('button', { type: 'button', class: 'btn' }, 'תלמיד עצמאי');
  indep.onclick = () => busy(indep, async () => { await api('POST', '/v1/student/mode', { mode: 'independent' }); load(); });
  return h('section', { class: 'card' }, h('h2', null, 'תלמיד עצמאי, או עם מורה?'),
    h('p', { class: 'muted' }, 'עם קוד מורה — המורה רואה את התרגילים שתגיש לו. בלי — לומדים לבד; אפשר להצטרף למורה גם אחר כך.'),
    h('div', { class: 'row' }, indep), form);
}

/** תלמיד: ההרשמה (שם מלא וטלפון). עוד לא נרשם — הטופס (עם "עצמאי / קוד מורה" אם עוד לא בחר); נרשם — הפרטים, ו"עדכון" */
function detailsCard() {
  const s = me.student;
  const parts = missing(me);
  if (parts.reg) {
    return h('section', { class: 'card', style: { gridColumn: '1 / -1' } }, h('h2', null, 'השלמת ההרשמה'),
      h('p', { class: 'muted' }, 'כדי להשתמש במאגר התרגילים ממלאים פעם אחת שם מלא וטלפון' + (s.free ? ' — בחינם.' : '.')),
      h('div', { style: { maxWidth: '460px' } }, registerForm({ me, parts, onDone: async () => { toast('ההרשמה הושלמה'); await load(); } })));
  }
  const edit = h('button', { type: 'button', class: 'btn sm' }, 'עדכון');
  const card = h('section', { class: 'card' }, h('h2', null, 'הפרטים שלי'),
    h('div', { class: 'row wrap' }, h('b', null, s.fullName), h('span', { class: 'muted ltr' }, s.phone.replace(/^(\d{3})(\d{7})$/, '$1-$2'))),
    h('div', { class: 'small muted ltr', style: { textAlign: 'right' } }, me.email), edit);
  edit.onclick = () => card.replaceChildren(h('h2', null, 'הפרטים שלי'),
    registerForm({ me, parts: { reg: true, mode: false }, submit: 'שמירה', onDone: async () => { toast('הפרטים נשמרו'); await load(); } }),
    h('button', { type: 'button', class: 'btn sm', onclick: () => load() }, 'ביטול'));
  return card;
}

/** תלמיד משויך למורה: התרגילים שהגיש, והציון שהמורה נתן (המורה יכול לשנות אותו בכל זמן) */
function workCard() {
  const st = me.student.state || {};
  if (!st.teacher) return null;
  const work = st.work || [];
  return h('section', { class: 'card', id: 'my-work', style: { gridColumn: '1 / -1' } },
    h('div', { class: 'row wrap', style: { justifyContent: 'space-between', alignItems: 'baseline' } }, h('h2', null, 'התרגילים שהגשתי'),
      h('span', { class: 'small muted' }, `למורה ${st.teacher.name}`)),
    work.length ? h('div', { class: 'list' }, work.map(x => h('div', { class: 'item' },
      h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, x.title),
        h('div', { class: 'small muted' }, 'הוגש ' + ago(x.at) + (x.n > 1 ? ` · ${x.n} פעמים` : '') + (x.again ? ' · הגשת שוב אחרי הציון' : ''))),
      x.grade !== null ? h('span', { class: 'mygrade', title: 'הציון מהמורה' + (x.gradedAt ? ' · ' + fmtDate(x.gradedAt) : '') }, h('small', null, 'ציון'), h('b', null, String(x.grade)))
        : h('span', { class: 'small muted' }, 'עוד בלי ציון'))))
      : h('p', { class: 'muted' }, 'עוד לא הגשת תרגילים. בתוכנה, בחלון השאלה: "הגשה למורה".'));
}

/** מורה שצריך לשלם ועוד לא שילם: במקום עמדת הניהול (שסגורה עד התשלום) — מה קורה ולאן הולכים */
function teacherPayCard() {
  const pm = me.pay;
  return h('section', { class: 'paybar', id: 'teacher-pay' },
    h('div', { class: 'badge-icon blue', style: { width: '52px', height: '52px', background: '#fff', flexShrink: '0' } }, icon(ICONS.lock, 26, '#1E4FB8')),
    h('div', { class: 'grow' }, h('h2', null, pm.why === 'new' ? 'נשאר צעד אחד: תשלום על חשבון המורה' : 'חשבון המורה עבר לתשלום שנתי'),
      h('span', null, pm.canPay ? `תשלום אחד של ${pm.price} ₪ פותח את המאגר, את עמדת הניהול ואת מחשבי המעבדה שלך עד ${fmtDate(pm.until)}.`
        : 'התשלום עוד לא פתוח — עוד מעט אפשר יהיה לשלם כאן. בינתיים אפשר לפנות להנהלה.'),
      h('span', { class: 'small muted' }, 'עד התשלום: המאגר, עמדת הניהול ומחשבי המעבדה סגורים. התלמידים, הכיתות וההגשות נשמרים.')),
    pm.canPay ? h('a', { class: 'btn primary lg', href: '/welcome?r=pay&role=teacher' }, 'לתשלום') : null);
}

/** מורה שהחשבון שלו פתוח בתשלום / בהענקה: עד מתי */
function teacherPaidNote() {
  const pm = me.pay;
  if (!pm || pm.role !== 'teacher' || !pm.required || !pm.open) return null;
  return h('div', { class: 'note', id: 'teacher-paid' }, `חשבון המורה פתוח עד ${fmtDate(pm.paidUntil)}${pm.source === 'manual' ? ' · הענקה מההנהלה' : ' · שולם'}.`);
}

const payLine = p => (p.kind === 'seats' ? `חבילת ${p.seats} עמדות · ` : p.kind === 'teacher' ? 'חשבון מורה · ' : '') + `${p.amount} ₪ · ${fmtDate(p.paidAt || p.createdAt)}`;
function paymentsList() {
  return me.payments.length ? h('div', { class: 'list' }, me.payments.map(p => h('div', { class: 'item' },
    h('div', { class: 'grow' }, payLine(p)),
    h('span', { class: 'pill ' + (p.status === 'paid' ? 'green' : 'gray') }, p.status === 'paid' ? 'שולם' : p.status === 'refunded' ? 'הוחזר' : 'לא הושלם')))) : null;
}

function studentCard() {
  const s = me.student;
  if (s.free) {
    return h('section', { class: 'card' }, h('h2', null, 'מאגר התרגילים'),
      h('div', { class: 'row' }, h('span', { class: 'pill green' }, 'פתוח'), h('span', null, 'בלי תשלום')),
      s.sends ? h('div', { class: 'small' }, 'שליחות תרגיל החודש: ', h('b', null, String(s.sends.n)), ` מתוך ${s.sends.limit}`) : null);
  }
  return h('section', { class: 'card' }, h('h2', null, 'מאגר התרגילים'),
    s.sends && s.open ? h('div', { class: 'small', style: { marginBottom: '8px' } }, 'שליחות תרגיל החודש: ', h('b', null, String(s.sends.n)), ` מתוך ${s.sends.limit}`) : null,
    s.open ? h('div', { class: 'row' }, h('span', { class: 'pill green' }, 'פתוח'), h('span', null, `עד ${fmtDate(s.until)}${s.source === 'manual' ? ' · הענקה מההנהלה' : ''}`))
      : h('div', { class: 'stack' }, h('div', { class: 'row' }, h('span', { class: 'pill gray' }, 'סגור'), h('span', { class: 'muted' }, me.pay.canPay ? `תשלום אחד של ${me.pay.price} ₪ פותח עד ${fmtDate(me.pay.until)}` : 'התשלום עוד לא פתוח')),
        me.pay.canPay ? h('a', { class: 'btn primary', href: '/welcome?r=pay', style: { alignSelf: 'flex-start' } }, 'לתשלום') : null),
    paymentsList());
}

function devicesCard() {
  const items = me.devices;
  return h('section', { class: 'card' }, h('h2', null, 'המחשבים שלי'),
    h('p', { class: 'small muted' }, 'המחשבים שבהם נכנסת עם החשבון הזה. מחשב שנותק — יצטרך להתחבר שוב.'),
    h('div', { class: 'list' }, items.length ? items.map(d => {
      const b = h('button', { type: 'button', class: 'btn sm' }, 'ניתוק');
      b.onclick = async () => {
        if (!await ask({ title: `לנתק את ״${d.name || 'המחשב'}״?`, text: 'במחשב הזה יצטרכו להתחבר שוב כדי לפתוח את המאגר.', ok: 'ניתוק', danger: true })) return;
        busy(b, async () => { await api('POST', '/v1/me/devices/revoke', { id: d.id }); toast('המחשב נותק'); load(); });
      };
      return h('div', { class: 'item' }, icon(ICONS.monitor, 20, '#5A6478'),
        h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, d.name || 'מחשב'), h('div', { class: 'small muted' }, (d.role === 'teacher' ? 'כמורה · ' : '') + 'פעיל ' + ago(d.lastSeen))), b);
    }) : h('div', { class: 'empty' }, 'אין מחשבים מחוברים.')));
}

// ------------------------------------------------------------------ מורה במרכז הבקרה: שלוש קטגוריות

const ACC_TABS = [['work', 'עבודות התלמידים'], ['seats', 'קוד ועמדות'], ['me', 'החשבון שלי']];
let accTab = '';

/** הדף של המורה במרכז הבקרה, בשלוש קטגוריות: עבודות התלמידים (ההגשות — נפתח ראשון), קוד ועמדות, והחשבון שלי.
 *  הקטגוריה שנבחרה נשמרת בכתובת (#seats / #me), כך שרענון וקישור חוזרים אליה */
function classroomTeacher(con) {
  const t = me.teacher;
  const want = (location.hash || '').slice(1);
  if (!accTab) accTab = ACC_TABS.some(x => x[0] === want) ? want : 'work';
  const panes = {
    work: h('div', { class: 'acc-pane', id: 'pane-work' }, con),
    seats: h('div', { class: 'acc-pane', id: 'pane-seats' }, h('div', { class: 'grid2' }, ...seatsCards(t)), packagesCard()),
    me: h('div', { class: 'acc-pane', id: 'pane-me' }, h('div', { class: 'grid2' }, requestsCard() || h('section', { class: 'card' }, h('h2', null, 'הבקשות שלי'),
      h('p', { class: 'muted' }, 'אין בקשות. בקשה לשחרר מחשב שולחים מהשורה שלו בטאב "עבודות התלמידים", כשנגמרו השחרורים של החודש.')), devicesCard())),
  };
  const tabs = h('div', { class: 'acc-tabs', role: 'tablist', 'aria-label': 'קטגוריות' });
  const show = id => {
    accTab = id;
    for (const [k, el] of Object.entries(panes)) el.hidden = k !== id;
    for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.tab === id));
    history.replaceState(null, '', id === 'work' ? location.pathname + location.search : '#' + id);
  };
  for (const [id, label] of ACC_TABS) {
    tabs.append(h('button', { type: 'button', role: 'tab', class: 'acc-tab', id: 'acc-' + id, 'data-tab': id, onclick: () => show(id) },
      label, id === 'work' ? h('span', { class: 'newdot', id: 'acc-new', hidden: true }) : null));
  }
  setTimeout(() => show(accTab), 0);
  return [tabs, ...Object.values(panes)];
}

/** קוד המורה (עם העתקה) והעמדות שבשימוש — הפרטים הכלליים, מחוץ לעבודה היומיומית */
function seatsCards(t) {
  const copy = h('button', { type: 'button', class: 'btn primary grow' }, 'העתקת הקוד');
  copy.onclick = async () => { try { await navigator.clipboard.writeText(t.code); toast('הקוד הועתק'); } catch (e) { toast(t.code); } };
  const free = Math.max(0, t.seats - t.used);
  const pct = t.seats ? Math.min(100, Math.round(100 * t.used / t.seats)) : 100;
  return [
    h('section', { class: 'card' },
      h('h2', null, 'קוד המורה'),
      h('p', { class: 'muted' }, 'נותנים אותו לתלמידים (מצטרפים אליך אחרי הכניסה עם Google) ולמחשבי המעבדה (מקלידים אותו במסך "עמדת מחשב").'),
      h('div', { class: 'codebox' }, h('span', { class: 'mono' }, t.code)),
      h('div', { class: 'row' }, copy),
      h('p', { class: 'small muted' }, 'הקוד קבוע — אותו קוד לכל השנים.')),
    h('section', { class: 'card' },
      h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'baseline' } }, h('h2', null, 'עמדות מחשב'),
        h('span', { class: 'muted' }, h('b', { style: { color: 'var(--ink)', fontSize: '20px' } }, String(t.used)), ` מתוך ${t.seats} בשימוש`)),
      h('span', { class: 'bar big ' + (free ? 'ok' : 'full') }, h('span', { style: { width: pct + '%' } })),
      h('div', { class: 'small muted' }, free ? `נשארו ${free} היתרים פנויים` : 'כל ההיתרים בשימוש — מחשב חדש יקבל "אין עוד היתרים"'),
      t.sends ? h('div', { class: 'small' }, 'שליחות תרגיל החודש (המורה וכל העמדות יחד): ', h('b', null, String(t.sends.n)), ` מתוך ${t.sends.limit}`) : null,
      h('p', { class: 'small muted' }, 'רשימת המחשבים, שינוי שם ושחרור — בטאב "עבודות התלמידים", "מחשבי המעבדה".')),
  ];
}

async function load() {
  me = await api('GET', '/v1/me');
  const badge = me.teacher ? h('span', { class: 'pill blue' }, 'מורה') : null;
  const head = h('div', { class: 'titlebar' }, h('h1', null, me.teacher ? (me.classroom ? 'עמדת הניהול' : 'הלוח של המורה') : 'החשבון שלי'),
    me.admin ? h('a', { class: 'btn dark', href: '/admin' }, icon(ICONS.shield, 18, '#fff'), 'מסוף ההנהלה') : null);
  const con = h('div', { id: 'console' }, h('div', { class: 'loading' }, 'רגע…'));
  // מורה שצריך לשלם ועוד לא שילם: עמדת הניהול סגורה בשרת — מציגים את התשלום, התשלומים הקודמים והמחשבים המחוברים
  const owes = !!(me.teacher && me.teacher.active && me.pay && me.pay.role === 'teacher' && !me.pay.open);
  const body = owes ? [teacherPayCard(), h('div', { class: 'grid2' }, h('section', { class: 'card' }, h('h2', null, 'התשלומים שלי'), paymentsList() || h('p', { class: 'muted' }, 'עוד אין תשלומים.')), devicesCard())]
    : !me.classroom   // מרכז הבקרה עוד לא פתוח לחשבון הזה — הדף כמו שהיה לפניו
    ? (me.teacher ? [h('div', { class: 'grid2' }, ...teacherCards(me.teacher)), h('div', { class: 'grid2' }, requestsCard() || h('span'), devicesCard())]
      : [h('div', { class: 'grid2' }, studentCard(), devicesCard())])
    : me.teacher
      ? classroomTeacher(con)
      : missing(me).reg ? [h('div', { class: 'grid2' }, detailsCard()), h('div', { class: 'grid2' }, studentCard(), devicesCard())]
        : [h('div', { class: 'grid2' }, detailsCard(), teacherLinkCard()), workCard() ? h('div', { class: 'grid2' }, workCard()) : null, h('div', { class: 'grid2' }, studentCard(), devicesCard())];
  if (!owes && teacherPaidNote()) body.unshift(teacherPaidNote());
  if (me.teacher && !me.teacher.active) body.unshift(h('div', { class: 'warn-box' }, 'החשבון שלך כמורה הושבת — העמדות שלך ננעלות בבדיקה הבאה. פונים להנהלה.'));
  app.replaceChildren(topBar(user, { badge, onLogout: async () => { await logoutWeb(); location.reload(); } }), h('main', { class: 'page' }, head, ...body));
  if (me.classroom && me.teacher && me.teacher.active && !owes) {
    const dataChanged = d => {   // נקודה אדומה עם מספר ההגשות החדשות על הקטגוריה "עבודות התלמידים"
      const n = d.stations.reduce((k, s) => k + (s.unseen || 0), 0) + d.students.reduce((k, s) => k + (s.unseen || 0), 0);
      const dot = document.getElementById('acc-new');
      if (dot) { dot.hidden = !n; dot.textContent = String(n); }
    };
    try { await mountConsole(con, { requestRelease: s => requestDialog('release', s), dataChanged }); } catch (e) { con.replaceChildren(h('div', { class: 'warn-box' }, e.message)); }
  } else if (me.teacher && me.classroom) con.remove();
}

async function main() {
  try { await boot(); } catch (e) { app.replaceChildren(topBar(null), h('div', { class: 'loading' }, 'הכניסה עוד לא פתוחה.')); return; }
  user = await currentUser();
  if (!user) {
    const b = h('button', { type: 'button', class: 'gbtn' }, googleLogo(), 'התחברות עם Google');
    b.onclick = () => busy(b, async () => { user = await googleSignIn(); await load(); });
    app.replaceChildren(topBar(null), h('main', { class: 'center' }, h('div', { class: 'panel' },
      h('h1', null, 'החשבון שלי'), h('p', { class: 'muted', style: { lineHeight: '1.6' } }, 'מורים — עמדת הניהול: מחשבי המעבדה, התלמידים והתרגילים שהוגשו. תלמידים — הצטרפות למורה ומצב המאגר.'), b)));
    return;
  }
  try {
    if (new URLSearchParams(location.search).get('r') === 'paid') { await load(); await waitSeats(); }
    await load();
  } catch (e) { app.replaceChildren(topBar(user), h('div', { class: 'loading' }, e.message)); }
}
main();
