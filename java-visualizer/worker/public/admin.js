// /admin — מסוף ההנהלה: סקירה, בקשות, מורים ועמדות, תלמידים ותשלומים, יומן פעולות, הגדרות.
// רק כתובות שב-ADMIN_EMAILS (בהגדרות השרת). כל פעולה נבדקת בשרת ונרשמת ביומן.
import { boot, currentUser, googleSignIn, api, h, icon, ICONS, googleLogo, avatar, fmtDate, ago, daysSince, busy, toast, ask, logoutWeb } from '/static/common.js';

const app = document.getElementById('app');
let user = null;
let settingsCache = null;
let openCount = 0;
let alertsUnseen = 0;
let alertTimer = null;
const cache = { teachers: null, students: null };

const NAV = [
  ['overview', 'סקירה', ICONS.grid],
  ['requests', 'בקשות', ICONS.msg],
  ['teachers', 'מורים ועמדות', ICONS.user],
  ['rooms', 'עמדות ותלמידי מורים', ICONS.monitor],
  ['students', 'תלמידים ותשלומים', ICONS.cap],
  ['broadcast', 'הודעה לכולם', ICONS.msg],
  ['reports', 'דיווחים על בעיות', ICONS.bell],
  ['log', 'יומן פעולות', ICONS.list],
  ['settings', 'הגדרות', ICONS.gear],
  ['check', 'בדיקת מערכת', ICONS.shield],
];

const ACTIONS = {
  'signin.teacher': 'כניסת מורה', 'signin.student': 'כניסת תלמיד', 'station.claim': 'עמדה חדשה חוברה', 'station.again': 'עמדה התחברה מחדש',
  'station.bad-code': 'ניסיון חיבור עם קוד מורה שגוי', 'station.release': 'עמדה שוחררה', 'station.rename': 'שם של מחשב שונה', 'teacher.add': 'מורה נוסף', 'teacher.update': 'שינוי אצל מורה',
  'teacher.new-code': 'קוד מורה חדש', 'request.teacher': 'בקשת הרשאת מורה', 'request.seats': 'בקשת עמדות נוספות', 'request.release': 'בקשה לשחרר מחשב',
  'request.decline': 'בקשה נדחתה', 'student.grant': 'הענקת גישה לתלמיד', 'student.assign': 'תלמיד שויך למורה', 'student.unassign': 'בוטל שיוך של תלמיד למורה', 'student.revoke': 'ביטול גישה לתלמיד', 'session.revoke': 'מחשב נותק',
  'broadcast.email': 'הודעה לכולם במייל', 'broadcast.test': 'מייל ניסיון (הודעה לכולם)', 'homework.create': 'מורה נתן שיעורי בית', 'homework.delete': 'מורה מחק שיעורי בית',
  'payment.paid': 'תשלום התקבל', 'payment.seats': 'חבילת עמדות נקנתה', 'payment.refunded': 'החזר כספי', 'payment.failed': 'תשלום נכשל', settings: 'שינוי בהגדרות',
};
const dotFor = a => (a.startsWith('payment.') ? 'green' : a === 'station.bad-code' ? 'warn' : /^(teacher|student|settings|session|request\.decline)/.test(a) ? 'dark' : '');
const REQ_KIND = { teacher: ['הרשאת מורה', 'blue'], seats: ['תוספת עמדות', 'orange'], release: ['שחרור מחשב', 'purple'] };

// ------------------------------------------------------------------ סדר לפי זמן (נזכר בדפדפן הזה)

const ORDER_KEY = 'dsviz.admin.order';
const ORDER = (() => { try { return JSON.parse(localStorage.getItem(ORDER_KEY) || '{}') || {}; } catch (e) { return {}; } })();
const orderOf = (key, def = 'desc') => (['asc', 'desc', 'none'].includes(ORDER[key]) ? ORDER[key] : def);
function setOrder(key, v) {
  ORDER[key] = v;
  try { localStorage.setItem(ORDER_KEY, JSON.stringify(ORDER)); } catch (e) { /* בלי זיכרון — רק לביקור הזה */ }
}
/** מיון לפי שדה זמן (ISO). בלי ערך — תמיד בסוף */
function byTime(list, field, dir) {
  if (dir !== 'asc' && dir !== 'desc') return list.slice();
  return list.slice().sort((a, b) => {
    const x = a[field] || '', y = b[field] || '';
    if (!x || !y) return x ? -1 : y ? 1 : 0;
    return dir === 'asc' ? String(x).localeCompare(String(y)) : String(y).localeCompare(String(x));
  });
}
/** כפתורי "החדש קודם / הישן קודם". onChange(dir) מצייר מחדש את הרשימה */
function orderToggle(key, onChange, def = 'desc') {
  const box = h('div', { class: 'order', role: 'group', 'aria-label': 'סדר לפי זמן' });
  const btns = [['desc', 'החדש קודם'], ['asc', 'הישן קודם']].map(([v, label]) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(orderOf(key, def) === v) }, label);
    b.onclick = () => {
      if (orderOf(key, def) === v) return;
      setOrder(key, v);
      btns.forEach(([bv, bb]) => bb.setAttribute('aria-pressed', String(bv === v)));
      onChange(v);
    };
    return [v, b];
  });
  box.append(icon(ICONS.clock, 15, '#5A6478'), ...btns.map(x => x[1]));
  return box;
}
/** כותרת עמודה שממיינת לפי זמן: לחיצה — החדש קודם, שוב — הישן קודם, שוב — בלי מיון */
function timeHeader(label, key, onChange) {
  const cur = orderOf(key, 'none');
  const arrow = cur === 'desc' ? ' ↓' : cur === 'asc' ? ' ↑' : '';
  const b = h('button', { type: 'button', class: 'thsort' + (cur !== 'none' ? ' on' : ''), title: 'מיון לפי זמן', 'aria-label': `${label} — ${cur === 'desc' ? 'החדש קודם' : cur === 'asc' ? 'הישן קודם' : 'בלי מיון'}` }, label, arrow);
  b.onclick = () => { setOrder(key, cur === 'none' ? 'desc' : cur === 'desc' ? 'asc' : 'none'); onChange(); };
  return h('th', { 'aria-sort': cur === 'desc' ? 'descending' : cur === 'asc' ? 'ascending' : 'none' }, b);
}
/** תאריך ושעה מלאים: 10.11.2026 14:05 */
function fmtWhen(iso) {
  const d = new Date(iso);
  if (!iso || isNaN(d)) return '';
  return `${fmtDate(iso)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ מסגרת

function route() {
  const m = /^#([a-z]+)(?:=(.*))?$/.exec(location.hash || '');
  return m ? { page: m[1], arg: decodeURIComponent(m[2] || '') } : { page: 'overview', arg: '' };
}

function shell(content) {
  const r = route();
  const nav = h('nav', { class: 'side', 'aria-label': 'תפריט' },
    h('div', { class: 'brand' }, h('div', { class: 'logo dark' }, icon(ICONS.shield, 19, '#fff')), h('div', null, 'מסוף ההנהלה', h('small', null, 'DSViz · מאגר תרגילים'))),
    h('div', { class: 'nav', style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, NAV.map(([id, label, ic]) => h('a', { href: '#' + id, 'aria-current': r.page === id || (id === 'teachers' && r.page === 'teacher') || (id === 'reports' && r.page === 'report') ? 'page' : null },
      icon(ic, 18), h('span', null, label), id === 'requests' && openCount ? h('span', { class: 'count', 'aria-label': openCount + ' פתוחות' }, String(openCount)) : null))));
  const header = h('header', null, searchBox(), h('div', { class: 'grow' }), bell(),
    h('div', { class: 'who' }, h('div', { class: 'meta' }, h('span', { class: 'ltr' }, user.email),
      h('a', { href: '#', onclick: async e => { e.preventDefault(); await logoutWeb(); location.reload(); } }, 'התנתקות')), avatar(user, true)));
  app.replaceChildren(h('div', { class: 'shell' }, nav, h('div', { class: 'main' }, header, h('main', { class: 'content', id: 'content' }, content))));
  // בטלפון התפריט הוא שורה שנגללת לצד — העמוד הנוכחי תמיד נראה
  const cur = nav.querySelector('a[aria-current="page"]');
  if (cur && nav.scrollWidth > nav.clientWidth + 4 && cur.scrollIntoView) cur.scrollIntoView({ inline: 'center', block: 'nearest' });
}

function searchBox() {
  const input = h('input', { type: 'search', placeholder: 'חיפוש מורה, כיתה, תלמיד, קוד מורה או מחשב', 'aria-label': 'חיפוש', autocomplete: 'off' });
  const results = h('div', { class: 'results', hidden: true, role: 'listbox' });
  const box = h('label', { class: 'search' }, icon(ICONS.search, 18, '#5A6478'), input, results);
  let loading = null;
  const ensure = () => loading || (loading = Promise.all([
    cache.teachers ? cache.teachers : api('GET', '/v1/admin/teachers').then(r => (cache.teachers = r.teachers)),
    cache.students ? cache.students : api('GET', '/v1/admin/students').then(r => (cache.students = r.students)),
    api('GET', '/v1/admin/rooms'),
  ]));
  input.addEventListener('focus', () => ensure().catch(() => {}));
  input.addEventListener('input', async () => {
    const q = input.value.trim().toLowerCase().replace(/-/g, '');
    if (q.length < 2) { results.hidden = true; return; }
    const [teachers, students, rooms] = await ensure();
    const has = (...parts) => parts.join(' ').toLowerCase().includes(q);
    const tname = new Map(teachers.map(t => [t.email, t.name || t.email]));
    // [סוג, כותרת, תיאור בעברית, קישור, מייל (בכיוון שמאל-לימין)]
    const hits = [];
    // מורים — לפי שם, מייל, בית ספר, טלפון וקוד
    for (const t of teachers) if (has(t.name, t.email, t.school, t.phone || '', t.code.replace('-', ''))) hits.push(['מורה', t.name || t.email, t.school || '', '#teacher=' + encodeURIComponent(t.email), t.email]);
    // כיתות — של כל המורים; פותחות את תלמידי הכיתה
    for (const c of rooms.classes) if (has(c.name)) hits.push(['כיתה', c.name, `${tname.get(c.teacher) || c.teacher} · ${c.students} תלמידים`, roomsHash('students', c.teacher, c.id), '']);
    // עמדות מעבדה
    for (const x of rooms.stations) if (has(x.name)) hits.push(['מחשב', x.name, x.teacherName || tname.get(x.teacher) || x.teacher, roomsHash('stations', x.teacher), '']);
    // תלמידים: מי שמשויך למורה — בעמוד של המורה (עם הכיתה); עצמאי — ברשימת התלמידים
    const attached = new Map(rooms.students.map(x => [x.email, x]));
    for (const s of students) if (has(s.name, s.email, s.phone || '')) {
      const a = attached.get(s.email);
      const cn = a && a.classId ? (rooms.classes.find(c => c.id === a.classId) || {}).name : '';
      hits.push(a ? ['תלמיד', s.name || s.email, ['המורה: ' + (a.teacherName || a.teacher), cn].filter(Boolean).join(' · '), roomsHash('students', a.teacher, a.classId, a.email), s.email]
        : ['תלמיד', s.name || s.email, 'עצמאי', '#students=' + encodeURIComponent(s.email), s.email]);
    }
    results.replaceChildren(...(hits.length ? hits.slice(0, 20).map(([kind, title, sub, href, mail]) => h('button', { type: 'button', role: 'option', onclick: () => { results.hidden = true; input.value = ''; location.hash = href; } },
      h('span', { class: 'pill gray' }, kind), h('span', { class: 'grow' }, h('b', null, title), sub ? [' ', h('span', { class: 'small muted' }, '· ' + sub)] : null, mail ? [' ', h('span', { class: 'small muted ltr' }, mail)] : null)))
      : [h('div', { class: 'empty' }, 'לא נמצא')]));
    results.hidden = false;
  });
  input.addEventListener('keydown', e => { if (e.key === 'Escape') results.hidden = true; });
  document.addEventListener('click', e => { if (!box.contains(e.target)) results.hidden = true; });
  return box;
}

const loadingView = () => h('div', { class: 'loading' }, 'טוען…');
async function render() {
  const r = route();
  shell(loadingView());
  const content = document.getElementById('content');
  try {
    const views = { overview, requests, teachers, teacher: teachers, rooms: roomsView, students, reports: reportsView, report: reportView, log: logView, settings: settingsView, check: checkView, broadcast: broadcastView };
    const v = await (views[r.page] || overview)(r.arg);
    content.replaceChildren(...[v].flat(Infinity));
  } catch (e) {
    content.replaceChildren(h('div', { class: 'warn-box' }, e.message || String(e)));
  }
}
function refreshCount(n) {
  openCount = n;
  const a = document.querySelector('.nav a[href="#requests"]');
  if (!a) return;
  const old = a.querySelector('.count');
  if (old) old.remove();
  if (n) a.append(h('span', { class: 'count' }, String(n)));
}

// ------------------------------------------------------------------ התראות: מורה / תלמיד שהצטרפו, בקשת הרשאה, תשלום (עיגול אדום עד שפותחים)

const ALERT_DOT = { 'student.new': 'blue', 'teacher.first': 'blue', 'teacher.request': 'warn', 'payment.paid': 'green', 'payment.seats': 'green' };

function bell() {
  const dot = h('span', { class: 'bell-dot', hidden: !alertsUnseen }, alertsUnseen > 99 ? '99+' : String(alertsUnseen || ''));
  const btn = h('button', { type: 'button', class: 'bell', id: 'bell', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': alertsUnseen ? `התראות — ${alertsUnseen} חדשות` : 'התראות', title: 'התראות' },
    icon(ICONS.bell, 21, '#17213A'), dot);
  const panel = h('div', { class: 'alerts', hidden: true, role: 'dialog', 'aria-label': 'התראות' });
  const wrap = h('div', { class: 'bell-wrap' }, btn, panel);
  const close = () => { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.onclick = async () => {
    if (!panel.hidden) return close();
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    panel.replaceChildren(h('div', { class: 'empty' }, 'טוען…'));
    try {
      const r = await api('GET', '/v1/admin/alerts?limit=30');
      const item = a => h('button', { type: 'button', class: 'alert-item' + (a.seen ? '' : ' new'), onclick: () => { close(); location.hash = a.go; } },
        h('span', { class: 'dot ' + (ALERT_DOT[a.kind] || '') }),
        h('span', { class: 'grow stack', style: { gap: '2px', textAlign: 'right' } },
          h('b', null, a.title),
          h('span', null, a.name || '', a.name ? ' · ' : '', h('span', { class: 'ltr muted' }, a.email)),
          a.detail ? h('span', { class: 'small muted' }, a.detail) : null,
          h('span', { class: 'small muted' }, h('time', { datetime: a.at, title: fmtWhen(a.at) }, ago(a.at)))));
      panel.replaceChildren(
        h('div', { class: 'alerts-head' }, h('b', null, 'התראות'), h('span', { class: 'small muted' }, r.unseen ? `${r.unseen} חדשות` : 'אין חדשות')),
        r.alerts.length ? h('div', { class: 'alerts-list' }, r.alerts.map(item)) : h('div', { class: 'empty' }, 'עוד אין התראות. כשמורה או תלמיד מצטרפים — זה יופיע כאן.'));
      // פתיחת הרשימה = נקראו (מה שהיה חדש נשאר מסומן ברשימה הפתוחה)
      if (r.unseen) { await api('POST', '/v1/admin/alerts/seen', { all: true }); setAlerts(0); }
    } catch (e) {
      panel.replaceChildren(h('div', { class: 'warn-box' }, e.message || String(e)));
    }
  };
  document.addEventListener('click', e => { if (!wrap.contains(e.target)) close(); });
  wrap.addEventListener('keydown', e => { if (e.key === 'Escape') { close(); btn.focus(); } });
  return wrap;
}

/** מעדכן את העיגול האדום ואת כותרת הלשונית */
function setAlerts(n) {
  alertsUnseen = n;
  const btn = document.getElementById('bell');
  if (btn) {
    const dot = btn.querySelector('.bell-dot');
    dot.hidden = !n;
    dot.textContent = n > 99 ? '99+' : String(n || '');
    btn.setAttribute('aria-label', n ? `התראות — ${n} חדשות` : 'התראות');
  }
  document.title = (n ? `(${n}) ` : '') + 'מסוף ההנהלה';
}

/** בודק התראות חדשות כל דקה, כל עוד המסוף פתוח */
function watchAlerts() {
  const tick = () => api('GET', '/v1/admin/alerts?limit=1').then(r => setAlerts(r.unseen)).catch(() => {});
  tick();
  clearInterval(alertTimer);
  alertTimer = setInterval(() => { if (!document.hidden) tick(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
}

// ------------------------------------------------------------------ סקירה

async function overview() {
  const o = await api('GET', '/v1/admin/overview');
  refreshCount(o.counts.openRequests);
  setAlerts(o.counts.alertsUnseen || 0);
  const c = o.counts;
  const s = settingsCache || (settingsCache = (await api('GET', '/v1/admin/settings')).settings);
  const pct = c.seats ? Math.round(100 * c.used / c.seats) : 0;
  const kpi = (href, k, v, sub, bar) => h('a', { class: 'kpi', href }, h('span', { class: 'k' }, k), v, sub ? h('span', { class: 'small muted' }, sub) : null, bar || null);
  const attention = [
    ...o.requests.map(r => requestCard(r, { compact: true, after: render })),
    ...o.full.map(t => h('div', { class: 'req row wrap' }, h('span', { class: 'dot warn', style: { marginTop: 0 } }),
      h('div', { class: 'grow', style: { minWidth: '220px' } }, h('b', null, t.name || t.email), ` — כל ${t.seats} העמדות בשימוש. עמדה חדשה שתנסה להתחבר תקבל ״אין עוד היתרים״.`),
      h('a', { class: 'btn sm', href: '#teacher=' + encodeURIComponent(t.email) }, 'למורה'))),
  ];
  return [
    h('div', { class: 'titlebar' }, h('h1', null, 'סקירה'), h('span', { class: 'small muted' }, `הגישה בתשלום פתוחה עד ${fmtDate(s.accessUntil)} · שליחה ל-Gemini: ${s.requireLoginForGemini ? 'רק למחוברים' : 'פתוחה לכולם'}`)),
    h('div', { class: 'kpis' },
      kpi('#teachers', 'מורים פעילים', h('b', { class: 'v' }, String(c.teachers)), c.teachersBlocked ? `ועוד ${c.teachersBlocked} מושבתים` : ''),
      kpi('#teachers', 'עמדות מחשב בשימוש', h('span', { class: 'v' }, String(c.used), ' ', h('small', null, `מתוך ${c.seats}`)), '', h('span', { class: 'bar' }, h('span', { style: { width: pct + '%' } }))),
      c.studentsFree
        ? kpi('#students', 'תלמידים (בחינם)', h('b', { class: 'v' }, String(c.studentsAll)), `${c.studentsRegistered} נרשמו · ${c.studentsWithTeacher} משויכים למורה · ${c.studentsSolo} עצמאיים`)
        : kpi('#students', 'תלמידים עם גישה', h('b', { class: 'v' }, String(c.students)), `${c.studentsPaid} בתשלום · ${c.studentsManual} הענקה ידנית`),
      kpi('#students=payments', 'תשלומים החודש', h('b', { class: 'v' }, String(c.paymentsMonth)), c.refundsMonth ? `${c.refundsMonth} הוחזרו` : '')),
    payStateLine(c.pay),
    h('div', { class: 'two' },
      h('section', { class: 'card' }, h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', null, 'דורש טיפול'), h('a', { href: '#requests', class: 'small', style: { fontWeight: 600 } }, 'כל הבקשות')),
        attention.length ? attention : h('div', { class: 'empty' }, 'אין כרגע שום דבר שמחכה לך.')),
      recentCard(o.recent)),
  ];
}

function recentCard(recent) {
  const body = h('div', null, feed(byTime(recent, 'at', orderOf('overview.recent'))));
  const toggle = orderToggle('overview.recent', dir => body.replaceChildren(feed(byTime(recent, 'at', dir))));
  return h('section', { class: 'card' },
    h('div', { class: 'row wrap', style: { justifyContent: 'space-between' } }, h('h2', null, 'פעילות אחרונה'),
      h('div', { class: 'row wrap', style: { gap: '10px' } }, toggle, h('a', { href: '#log', class: 'small', style: { fontWeight: 600 } }, 'יומן מלא'))),
    body);
}

function feed(list) {
  if (!list.length) return h('div', { class: 'empty' }, 'עוד אין פעילות.');
  return h('ol', { class: 'feed' }, list.map(l => h('li', null, h('span', { class: 'dot ' + dotFor(l.action) }),
    h('div', { class: 'stack', style: { gap: '2px' } },
      h('span', null, ACTIONS[l.action] || l.action, l.target ? ' — ' : '', l.target ? h('span', { class: l.target.includes('@') ? 'ltr' : '' }, l.target) : null, l.detail ? ` (${l.detail})` : ''),
      h('span', { class: 'small muted' }, h('time', { datetime: l.at, title: fmtWhen(l.at) }, ago(l.at)), ` · ${fmtWhen(l.at)} · ${l.actor === user.email ? 'את/ה' : l.actor}`)))));
}

// ------------------------------------------------------------------ בקשות

function requestCard(r, { compact, after } = {}) {
  const [kindLabel, kindColor] = REQ_KIND[r.kind] || [r.kind, 'gray'];
  const who = h('div', { style: { fontSize: '16px', lineHeight: '1.5' } }, h('b', null, r.name || r.email), r.school ? ` · ${r.school}` : '', ' · ', h('span', { class: 'ltr muted' }, r.email));
  let what, input = null;
  if (r.kind === 'seats') {
    const b = r.before || {};
    what = h('div', null, 'מבקש/ת ', h('b', null, `${r.amount} עמדות נוספות`), b.seats !== undefined ? `. כשנשלחה: ${b.used} מתוך ${b.seats} בשימוש.` : '.');
    input = h('input', { class: 'field num', type: 'number', min: '1', max: '2000', value: String(r.amount), style: { width: '90px', height: '40px' }, 'aria-label': 'כמה להוסיף' });
  } else if (r.kind === 'release') {
    what = h('div', null, 'מבקש/ת לשחרר את ', h('b', null, `״${r.stationName}״`), '. אחרי השחרור ההיתר חוזר אליו/ה.');
  } else {
    what = h('div', null, 'נכנס/ה כמורה, והחשבון עוד לא מוגדר.', r.computers ? ` כ-${r.computers} מחשבים בכיתה.` : '', r.phone ? [' טלפון: ', h('span', { class: 'ltr' }, r.phone)] : '');
    input = h('input', { class: 'field num', type: 'number', min: '0', max: '2000', value: String(r.computers || (settingsCache && settingsCache.defaultSeats) || 30), style: { width: '90px', height: '40px' }, 'aria-label': 'מספר עמדות' });
  }
  const approveLabel = r.kind === 'seats' ? 'אישור' : r.kind === 'release' ? 'שחרור המחשב' : 'הגדרה כמורה';
  const approve = h('button', { type: 'button', class: 'btn primary grow' }, approveLabel);
  const decline = h('button', { type: 'button', class: 'btn' }, 'דחייה');
  approve.onclick = () => busy(approve, async () => {
    const body = { id: r.id, decision: 'approve' };
    if (r.kind === 'seats') body.amount = +input.value;
    if (r.kind === 'teacher') body.seats = +input.value;
    const res = await api('POST', '/v1/admin/request', body);
    cache.teachers = null;
    toast(res.result || 'אושר');
    if (after) after();
  });
  decline.onclick = async () => {
    const reason = await promptText('לדחות את הבקשה?', 'סיבה (המורה רואה אותה בלוח שלו; לא חובה)');
    if (reason === null) return;
    busy(decline, async () => { await api('POST', '/v1/admin/request', { id: r.id, decision: 'decline', reason }); toast('הבקשה נדחתה'); if (after) after(); });
  };
  const actions = h('div', { class: 'act' },
    input ? h('label', { class: 'lbl', style: { flexDirection: 'row', alignItems: 'center', gap: '10px' } }, r.kind === 'seats' ? 'כמה להוסיף' : 'מספר עמדות', input) : null,
    h('div', { class: 'row' }, approve, decline));
  return h('article', { class: 'req' },
    h('div', { class: 'row wrap', style: { gap: '8px' } }, h('span', { class: 'pill ' + kindColor }, kindLabel), h('span', { class: 'small muted' }, ago(r.createdAt))),
    h('div', { class: 'body' }, h('div', { class: 'grow stack', style: { minWidth: '240px', gap: '6px' } }, who, what, r.note ? h('div', { class: 'note' }, `״${r.note}״`) : null), compact ? null : actions),
    compact ? actions : null);
}

function promptText(title, label) {
  return new Promise(resolve => {
    const d = h('dialog', { class: 'modal', 'aria-labelledby': 'pt-t' });
    const f = h('textarea', { class: 'field', rows: '2', id: 'pt-f' });
    const end = v => { d.close(); d.remove(); resolve(v); };
    d.append(h('div', { class: 'in' }, h('h2', { id: 'pt-t' }, title), h('label', { class: 'lbl', for: 'pt-f' }, label, f),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn primary', onclick: () => end(f.value) }, 'אישור'), h('button', { type: 'button', class: 'btn', onclick: () => end(null) }, 'ביטול'))));
    d.addEventListener('cancel', e => { e.preventDefault(); end(null); });
    document.body.append(d);
    d.showModal();
  });
}

async function requests(arg) {
  const done = arg === 'done';
  if (!settingsCache) settingsCache = (await api('GET', '/v1/admin/settings')).settings;
  const r = await api('GET', '/v1/admin/requests' + (done ? '?status=done' : ''));
  if (!done) refreshCount(r.requests.length);
  const tabs = h('div', { class: 'tabs', role: 'tablist' },
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(!done), onclick: () => { location.hash = '#requests'; } }, `פתוחות${!done ? ' · ' + r.requests.length : ''}`),
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(done), onclick: () => { location.hash = '#requests=done'; } }, 'טופלו'));
  const doneRow = x => h('tr', null,
    h('td', null, h('span', { class: 'pill ' + (REQ_KIND[x.kind] || ['', 'gray'])[1] }, (REQ_KIND[x.kind] || [x.kind])[0]), ' ', x.kind === 'seats' ? `${x.amount} עמדות` : x.stationName || ''),
    h('td', null, h('div', { class: 'cellname' }, h('b', null, x.name || x.email), h('span', { class: 'ltr' }, x.email))),
    h('td', { class: 'muted' }, fmtDate(x.createdAt)),
    h('td', null, h('span', { class: 'pill ' + (x.status === 'approved' ? 'green' : 'gray') }, x.status === 'approved' ? 'אושרה' : 'נדחתה'), ' ', h('span', { class: 'small muted' }, x.result || x.reason || '')));
  const doneTable = () => h('div', { class: 'tablewrap' }, h('table', { class: 't' },
    h('thead', null, h('tr', null, ['בקשה', 'מי', 'מתי', 'החלטה'].map(x => h('th', null, x)))),
    h('tbody', null, r.requests.map(doneRow))));
  const list = done
    ? (r.requests.length ? doneTable() : h('div', { class: 'empty' }, 'עוד אין בקשות שטופלו.'))
    : (r.requests.length ? r.requests.map(x => requestCard(x, { after: render })) : h('div', { class: 'card' }, h('div', { class: 'empty' }, 'אין בקשות פתוחות.')));
  return [h('div', { class: 'stack', style: { gap: '6px' } }, h('h1', null, 'בקשות'),
    h('p', { class: 'muted' }, 'מורים מבקשים כאן לשחרר מחשב שהוחלף, וחשבונות שנכנסו כמורה מבקשים הרשאה. עמדות נוספות המורים קונים בחבילות — ומתווספות לבד אחרי התשלום.')), tabs, list,
  h('p', { class: 'small muted' }, 'כל אישור ודחייה נרשמים ביומן הפעולות, והמורה רואה את התשובה בלוח שלו.')];
}

/** בסקירה: אילו מצבי תשלום דולקים, וכמה חשבונות סגורים עכשיו עד שישלמו. כשהכול כבוי — שורה שקטה */
function payStateLine(p) {
  if (!p) return null;
  const on = [p.studentsAll ? 'תלמידים — לכולם' : p.studentsNew ? 'תלמידים — בהרשמה' : '', p.teachersAll ? 'מורים — לכולם' : p.teachersNew ? 'מורים — בהרשמה' : ''].filter(Boolean);
  if (!on.length) return h('div', { class: 'note', id: 'pay-state' }, 'תשלום: כבוי — הכול בחינם. ', h('a', { href: '#settings' }, 'הגדרות התשלום'));
  return h('div', { class: 'warn-box', id: 'pay-state' }, h('b', null, 'מצב תשלום פעיל: '), on.join(' · '), '. ',
    `מחכים לתשלום: ${p.teachersWaiting} מורים, ${p.studentsWaiting} תלמידים. `, h('a', { href: '#settings' }, 'הגדרות התשלום'));
}

// ------------------------------------------------------------------ מורים ועמדות

let teacherFilter = 'all';

async function teachers(selected) {
  if (!cache.teachers) cache.teachers = (await api('GET', '/v1/admin/teachers')).teachers;
  if (!settingsCache) settingsCache = (await api('GET', '/v1/admin/settings')).settings;
  const all = cache.teachers;
  const full = t => t.active && t.seats > 0 && t.used >= t.seats;
  const groups = { all: ['הכול', () => true], active: ['פעילים', t => t.active], full: ['כל העמדות בשימוש', full], blocked: ['מושבתים', t => !t.active] };
  if (all.some(t => t.pay)) groups.unpaid = ['מחכים לתשלום', t => t.active && t.pay && !t.open];   // רק כשמצב תשלום למורים דולק
  if (!groups[teacherFilter]) teacherFilter = 'all';
  const shown = byTime(all.filter(groups[teacherFilter][1]), 'lastSignIn', orderOf('teachers.lastSignIn', 'none'));
  const filters = h('div', { class: 'filters' }, Object.entries(groups).map(([id, [label, fn]]) => h('button', { type: 'button', 'aria-pressed': String(teacherFilter === id), onclick: () => { teacherFilter = id; render(); } }, `${label} · ${all.filter(fn).length}`)));
  const table = h('div', { class: 'tablewrap' }, h('table', { class: 't cards' },
    h('thead', null, h('tr', null, ['מורה', 'בית ספר', 'עמדות', 'שליחות החודש'].map(x => h('th', null, x)), timeHeader('כניסה אחרונה', 'teachers.lastSignIn', render), h('th', null, 'מצב'))),
    h('tbody', null, shown.length ? shown.map(t => {
      const pct = t.seats ? Math.min(100, Math.round(100 * t.used / t.seats)) : (t.used ? 100 : 0);
      const tr = h('tr', { class: 'click' + (t.email === selected ? ' sel' : ''), tabindex: '0', onclick: () => { location.hash = '#teacher=' + encodeURIComponent(t.email); }, onkeydown: e => { if (e.key === 'Enter') location.hash = '#teacher=' + encodeURIComponent(t.email); } },
        td('', { class: 'main' }, h('div', { class: 'cellname' }, h('b', null, t.name || '—'), h('span', { class: 'ltr' }, t.email))),
        td('בית ספר', { class: t.school ? '' : 'empty' }, t.school || '—'),
        td('עמדות', null, h('div', { class: 'seats' }, h('span', null, h('b', null, String(t.used)), ` / ${t.seats}`), h('span', { class: 'bar' + (full(t) ? ' full' : '') }, h('span', { style: { width: pct + '%' } })))),
        td('שליחות החודש', null, t.sends ? h('span', { class: t.sends.n >= t.sends.limit ? 'pill orange' : '' }, h('b', null, String(t.sends.n)), ` / ${t.sends.limit}`) : '—'),
        td('כניסה אחרונה', { class: 'muted', title: fmtWhen(t.lastSignIn) }, t.lastSignIn ? ago(t.lastSignIn) : 'עוד לא נכנס/ה'),
        td('מצב', null, !t.active ? h('span', { class: 'pill gray' }, 'מושבת') : t.pay && !t.open ? h('span', { class: 'pill orange' }, 'מחכה לתשלום')
          : t.pay ? h('span', { class: 'pill green' }, t.paySource === 'manual' ? 'פעיל · הענקה' : 'פעיל · שילם') : h('span', { class: 'pill green' }, 'פעיל')));
      return tr;
    }) : h('tr', null, h('td', { colspan: '6' }, h('div', { class: 'empty' }, all.length ? 'אין מורים בקבוצה הזו.' : 'עוד אין מורים — מוסיפים בכפתור "הוספת מורה".'))))));
  const main = h('div', { class: 'grow stack', style: { gap: '16px' } },
    h('div', { class: 'titlebar' }, h('h1', null, 'מורים ועמדות'), h('button', { type: 'button', class: 'btn primary', onclick: addTeacher }, icon(ICONS.plus, 18, '#fff', 2.4), 'הוספת מורה')),
    filters, table, h('p', { class: 'small muted' }, 'לוחצים על מורה כדי לשנות את מספר העמדות, לראות את המחשבים שלו ולשחרר עמדה.'));
  if (!selected) return main;
  return h('div', { class: 'split' }, main, await teacherDrawer(selected));
}

/** מנת שליחות חודשית ידנית למורה: קובעים מספר, או חוזרים לברירת המחדל (עמדות × מנה לעמדה) */
function quotaSection(t) {
  const per = (settingsCache && settingsCache.monthlyPerSeat) || 0;
  const auto = per * Math.max(1, t.seats);
  const manual = t.monthlyLimit !== null && t.monthlyLimit !== undefined;
  const cur = t.sends ? t.sends.limit : (manual ? t.monthlyLimit : auto);
  const val = h('input', { class: 'field num', type: 'number', min: '0', max: '100000', value: String(cur), 'aria-label': 'מנת שליחות חודשית' });
  const save = h('button', { type: 'button', class: 'btn primary grow' }, 'שמירה');
  const clear = h('button', { type: 'button', class: 'btn' }, 'ברירת מחדל');
  clear.disabled = !manual;
  const note = h('div', { class: 'note', style: { background: '#fff', color: 'var(--ink)' } },
    manual ? `נקבע ידנית: ${t.monthlyLimit} בחודש (ברירת המחדל הייתה ${auto}).` : `ברירת מחדל: ${per} לכל עמדה × ${Math.max(1, t.seats)} = ${auto} בחודש.`,
    t.sends ? ` נשלחו החודש: ${t.sends.n}.` : '');
  save.onclick = () => busy(save, async () => {
    const n = Math.max(0, Math.round(+val.value || 0));
    await api('POST', '/v1/admin/teacher', { email: t.email, monthlyLimit: n });
    cache.teachers = null; toast(`מנת השליחות החודשית: ${n}`); render();
  });
  clear.onclick = () => busy(clear, async () => {
    await api('POST', '/v1/admin/teacher', { email: t.email, monthlyLimit: null });
    cache.teachers = null; toast('חזרה לברירת המחדל'); render();
  });
  return h('section', { class: 'stack', style: { background: 'var(--bg)', borderRadius: '14px', padding: '16px', gap: '12px' } },
    h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'baseline' } }, h('h3', null, 'שליחות תרגיל בחודש'), h('span', { class: 'small muted' }, 'המורה וכל העמדות שלו יחד')),
    val, note, h('div', { class: 'row' }, save, clear));
}

/**
 * התשלום של מורה אחד: המצב (בחינם / מחכה לתשלום / שילם / הענקה), והענקה ידנית — "פתוח בלי תשלום עד" (או ביטול).
 * ההענקה נשמרת גם כשכל מתגי התשלום כבויים, כך שאפשר לפטור מורים מראש, לפני שמדליקים.
 */
function teacherPaySection(t) {
  const until = h('input', { class: 'field', type: 'date', id: 'tp-until', value: t.until || (settingsCache && settingsCache.accessUntil) || '', 'aria-label': 'פתוח בלי תשלום עד' });
  const grant = h('button', { type: 'button', class: 'btn sm primary', id: 'tp-grant' }, t.until ? 'עדכון התאריך' : 'הענקה — פתוח בלי תשלום');
  grant.onclick = () => busy(grant, async () => {
    if (!until.value) return toast('בוחרים תאריך.', true);
    await api('POST', '/v1/admin/teacher', { email: t.email, until: until.value });
    cache.teachers = null; toast(`${t.name || t.email}: פתוח בלי תשלום עד ${fmtDate(until.value)}`); render();
  });
  const revoke = t.until ? h('button', { type: 'button', class: 'btn sm danger', id: 'tp-revoke' }, t.paySource === 'payment' ? 'ביטול הגישה ששולמה' : 'ביטול ההענקה') : null;
  if (revoke) revoke.onclick = async () => {
    if (!await ask({ title: 'לבטל?', text: t.pay ? 'המורה והמחשבים שלו ייסגרו בבדיקה הבאה, עד תשלום או הענקה חדשה.' : 'כרגע המורים בחינם, אז שום דבר לא ייסגר עכשיו — רק כשמצב התשלום למורים יודלק.', ok: 'ביטול הגישה', danger: true })) return;
    busy(revoke, async () => { await api('POST', '/v1/admin/teacher', { email: t.email, until: '' }); cache.teachers = null; toast('בוטל'); render(); });
  };
  const today = new Date().toISOString().slice(0, 10);
  const valid = !!t.until && t.until >= today;
  const state = !t.pay ? h('span', { class: 'pill blue' }, 'בחינם')
    : valid ? h('span', { class: 'pill green' }, (t.paySource === 'manual' ? 'הענקה' : 'שילם') + ' · עד ' + fmtDate(t.until))
      : h('span', { class: 'pill orange' }, 'מחכה לתשלום');
  const why = !t.pay ? (valid ? `מצב התשלום למורים כבוי. יש כבר גישה עד ${fmtDate(t.until)} — תישמר גם כשיודלק.` : 'מצב התשלום למורים כבוי — המורה והמחשבים שלו פתוחים.')
    : t.pay === 'new' ? 'מורה חדש — הוגדר אחרי ש"תשלום בהרשמה" הודלק.' : 'מצב תשלום לכל המורים.';
  return h('section', { class: 'stack', id: 'teacher-pay', style: { background: 'var(--bg)', borderRadius: '14px', padding: '16px', gap: '10px' } },
    h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'baseline' } }, h('h3', null, 'תשלום'), state),
    h('span', { class: 'small muted' }, why, t.pay && !valid ? ' עד התשלום — המאגר, עמדת הניהול והמחשבים שלו סגורים.' : ''),
    h('div', { class: 'row wrap', style: { gap: '8px' } }, h('div', { style: { width: '170px' } }, until), grant, revoke));
}

async function teacherDrawer(email) {
  const [d, rm] = await Promise.all([api('GET', '/v1/admin/teacher?email=' + encodeURIComponent(email)), api('GET', '/v1/admin/rooms?teacher=' + encodeURIComponent(email))]);
  const t = d.teacher;
  const val = h('input', { class: 'field num', type: 'number', min: '0', max: '10000', value: String(t.seats), 'aria-label': 'מספר העמדות' });
  const preview = h('div', { class: 'note', style: { background: '#fff', color: 'var(--ink)' } });
  const save = h('button', { type: 'button', class: 'btn primary grow' }, 'שמירה');
  const reset = h('button', { type: 'button', class: 'btn' }, 'ביטול');
  const update = () => {
    const n = Math.max(0, Math.round(+val.value || 0));
    const changed = n !== t.seats;
    save.disabled = !changed; reset.disabled = !changed;
    const sends = t.sends ? ` · שליחות החודש: ${t.sends.n} מתוך ${t.sends.limit}` : '';
    if (!changed) preview.textContent = `${t.used} בשימוש · ${Math.max(0, t.seats - t.used)} פנויות${sends}.`;
    else if (n >= t.used) preview.replaceChildren(`${t.seats} ← `, h('b', null, String(n)), `: אחרי השמירה יהיו ${n - t.used} עמדות פנויות, ומנת השליחות החודשית תהיה ${n * (settingsCache.monthlyPerSeat || 0)}. העמדות שכבר מחוברות לא משתנות.`);
    else preview.replaceChildren(`${t.seats} ← `, h('b', null, String(n)), `: פחות מ-${t.used} העמדות שבשימוש. אף עמדה לא תנותק — רק עמדות חדשות לא יוכלו להתחבר עד שישתחררו ${t.used - n}.`);
  };
  const step = k => { val.value = String(Math.max(0, (+val.value || 0) + k)); update(); };
  val.addEventListener('input', update);
  reset.onclick = () => { val.value = String(t.seats); update(); };
  save.onclick = async () => {
    const n = Math.max(0, Math.round(+val.value || 0));
    if (n < t.used && !await ask({ title: 'מכסה קטנה ממה שבשימוש', text: `ל${t.name || 'מורה'} מחוברות ${t.used} עמדות. אף אחת לא תנותק; כדי לפנות מקום — משחררים עמדות ברשימה למטה.`, ok: 'שמירה בכל זאת' })) return;
    busy(save, async () => { await api('POST', '/v1/admin/teacher', { email: t.email, seats: n }); cache.teachers = null; toast(`מכסת העמדות: ${t.seats} ← ${n}`); render(); });
  };
  update();
  const copy = h('button', { type: 'button', class: 'btn sm' }, 'העתקה');
  copy.onclick = async () => { try { await navigator.clipboard.writeText(t.code); toast('הקוד הועתק'); } catch (e) { toast(t.code); } };
  const toggle = h('button', { type: 'button', class: t.active ? 'btn sm danger' : 'btn sm primary' }, t.active ? 'השבתת המורה' : 'הפעלה מחדש');
  toggle.onclick = async () => {
    if (t.active && !await ask({ title: `להשבית את ${t.name || t.email}?`, text: `הלוח של המורה נסגר, וכל מחשב שלו ננעל בפעם הבאה שהוא מחובר לאינטרנט. אפשר להפעיל מחדש בכל רגע — או, אחרי ההשבתה, למחוק אותו לצמיתות.`, ok: 'השבתה', danger: true })) return;
    busy(toggle, async () => { await api('POST', '/v1/admin/teacher', { email: t.email, active: !t.active }); cache.teachers = null; toast(t.active ? 'המורה הושבת' : 'המורה הופעל'); render(); });
  };
  const edit = h('button', { type: 'button', class: 'btn sm' }, 'עריכת פרטים');
  edit.onclick = () => editTeacher(t);
  // מחיקה לצמיתות — רק אחרי השבתה
  const purge = t.active ? null : h('button', { type: 'button', class: 'btn sm danger', id: 'teacher-purge' }, 'מחיקה לצמיתות');
  if (purge) purge.onclick = async () => { if (await purgeDialog({ kind: 'teacher', email: t.email, name: t.name })) { location.hash = '#teachers'; render(); } };
  const stationItem = s => {
    const stale = daysSince(s.lastSeen) > 30;
    const rel = h('button', { type: 'button', class: 'btn sm' }, 'שחרור');
    rel.onclick = async () => {
      if (!await ask({ title: `לשחרר את ״${s.name}״?`, text: `ההיתר חוזר ל${t.name || 'מורה'}. המחשב הזה ננעל בפעם הבאה שהוא מחובר לאינטרנט, ויצטרך את קוד המורה כדי להתחבר שוב.`, ok: 'שחרור' })) return;
      busy(rel, async () => { await api('POST', '/v1/admin/station/release', { id: s.id }); cache.teachers = null; toast('העמדה שוחררה'); render(); });
    };
    return h('div', { class: 'item' + (stale ? ' stale' : ''), 'data-seen': s.lastSeen || '', 'data-claimed': s.claimedAt || '' }, h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, s.name),
      h('div', { class: 'small', style: { color: stale ? 'var(--orange)' : 'var(--muted)' } }, stale ? `לא נראתה ${daysSince(s.lastSeen)} יום — אולי הוחלפה` : `חוברה ${fmtWhen(s.claimedAt)} · פעילה ${ago(s.lastSeen)}`, stale ? ` · חוברה ${fmtWhen(s.claimedAt)}` : '')), rel);
  };
  // המחשבים של המורה (המעבדה): לפי פעילות אחרונה או לפי מועד החיבור, החדש או הישן קודם
  const STFIELD = { lastSeen: 'פעילות אחרונה', claimedAt: 'מועד החיבור' };
  let stField = STFIELD[ORDER['stations.field']] ? ORDER['stations.field'] : 'lastSeen';
  const stList = h('div', { class: 'list' });
  const drawStations = () => stList.replaceChildren(...(d.stations.length ? byTime(d.stations, stField, orderOf('stations')).map(stationItem) : [h('div', { class: 'empty' }, 'עוד אין מחשבים מחוברים.')]));
  drawStations();
  const stFieldSel = h('select', { class: 'field sm', 'aria-label': 'מיון המחשבים לפי', onchange: e => { stField = e.target.value; setOrder('stations.field', stField); drawStations(); } },
    Object.entries(STFIELD).map(([v, label]) => h('option', { value: v, selected: v === stField }, label)));
  const stOrder = d.stations.length > 1 ? h('div', { class: 'row wrap', style: { gap: '8px' } }, stFieldSel, orderToggle('stations', drawStations)) : null;
  // שני טאבים נפרדים: עמדות המעבדה, והתלמידים שמשויכים למורה (עם הכיתה)
  const cmap = new Map(rm.classes.map(c => [c.id, c]));
  let cls = '', tab = 'stations';
  const studentList = h('div', { class: 'list' });
  const drawStudents = () => {
    const shown = rm.students.filter(x => !cls || (cls === '-' ? !x.classId : x.classId === cls));
    studentList.replaceChildren(...(shown.length ? shown.map(x => h('div', { class: 'item', 'data-student': x.email },
      h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, x.name || x.email), h('div', { class: 'small muted ltr', style: { textAlign: 'right' } }, x.email),
        h('div', { class: 'small muted' }, (cmap.get(x.classId) || {}).name || 'בלי כיתה', ` · ${x.submits || 0} הגשות`, x.lastSubmitAt ? ' · הגשה אחרונה ' + ago(x.lastSubmitAt) : '')),
      h('button', { type: 'button', class: 'btn sm', onclick: () => studentDialog(x.email) }, 'פרטים')))
      : [h('div', { class: 'empty' }, rm.students.length ? 'אין תלמידים בכיתה הזו.' : 'עוד אין תלמידים שמשויכים למורה.')]));
  };
  drawStudents();
  const clsSel = rm.classes.length ? h('select', { class: 'field sm', 'aria-label': 'כיתה', onchange: e => { cls = e.target.value; drawStudents(); } },
    h('option', { value: '' }, 'כל הכיתות'), rm.classes.map(c => h('option', { value: c.id }, `${c.name} · ${c.students}`)), h('option', { value: '-' }, 'בלי כיתה')) : null;
  const studentsPane = h('div', { class: 'stack' },
    h('div', { class: 'row wrap', style: { justifyContent: 'space-between' } }, clsSel || h('span'), rm.students.length ? h('a', { class: 'small', href: roomsHash('students', t.email) }, 'בעמוד המלא') : null), studentList);
  const stationsPane = h('div', { class: 'stack' }, stOrder, stList);
  const tabsBox = h('div'), paneBox = h('div', { class: 'stack' });
  const drawTab = () => {
    tabsBox.replaceChildren(roomTabs(tab, { stations: d.stations.length, students: rm.students.length }, id => { tab = id; drawTab(); }));
    paneBox.replaceChildren(tab === 'stations' ? stationsPane : studentsPane);
  };
  drawTab();
  return h('aside', { class: 'drawer card', 'aria-label': 'פרטי המורה' },
    h('div', { class: 'row', style: { alignItems: 'flex-start', justifyContent: 'space-between' } },
      h('div', { class: 'stack', style: { gap: '2px' } }, h('h2', { style: { fontSize: '21px' } }, t.name || t.email), h('span', { class: 'small muted' }, h('span', { class: 'ltr' }, t.email), t.school ? ' · ' + t.school : '', t.phone ? [' · ', h('span', { class: 'ltr' }, t.phone)] : ''),
        t.active ? null : h('span', { class: 'pill gray', style: { alignSelf: 'flex-start', marginTop: '6px' } }, 'מושבת')),
      h('a', { class: 'btn sm', href: '#teachers', 'aria-label': 'סגירה' }, icon(ICONS.x, 16))),
    h('section', { class: 'stack', style: { background: 'var(--bg)', borderRadius: '14px', padding: '16px', gap: '12px' } },
      h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'baseline' } }, h('h3', null, 'מכסת עמדות'), h('span', { class: 'small muted' }, `בשימוש ${t.used}`)),
      h('div', { class: 'stepper' }, h('button', { type: 'button', class: 'btn', 'aria-label': 'פחות עמדה', onclick: () => step(-1) }, icon(ICONS.minus, 18, '#17213A', 2.4)), val,
        h('button', { type: 'button', class: 'btn', 'aria-label': 'עוד עמדה', onclick: () => step(1) }, icon(ICONS.plus, 18, '#17213A', 2.4))),
      h('div', { class: 'row' }, [5, 10, 20].map(k => h('button', { type: 'button', class: 'btn sm grow', onclick: () => step(k) }, '‎+' + k))),
      preview, h('div', { class: 'row' }, save, reset)),
    quotaSection(t),
    teacherPaySection(t),
    h('section', { class: 'row wrap' }, h('div', { class: 'grow stack', style: { gap: '2px' } }, h('span', { class: 'small muted', style: { fontWeight: 600 } }, 'קוד המורה'), h('span', { class: 'mono', style: { fontSize: '20px', textAlign: 'right' } }, t.code)), copy),
    h('section', { class: 'stack' }, h('h3', null, `עמדות ותלמידים של ${t.name || 'המורה'}`), tabsBox, paneBox),
    t.note ? h('div', { class: 'note' }, t.note) : null,
    h('section', { class: 'row wrap', style: { borderTop: '1px solid var(--line)', paddingTop: '14px' } }, edit, h('div', { class: 'grow' }), toggle, purge),
    t.active ? null : h('p', { class: 'small muted' }, 'המורה מושבת. "מחיקה לצמיתות" מוחקת את כל המידע שלו מהמערכת.'));
}

function teacherForm(title, t, onSave) {
  const d = h('dialog', { class: 'modal', 'aria-labelledby': 'tf-t' });
  const email = h('input', { class: 'field ltr', type: 'email', id: 'tf-e', placeholder: 'name@gmail.com', value: t ? t.email : '', disabled: !!t });
  const name = h('input', { class: 'field', type: 'text', id: 'tf-n', value: t ? t.name : '' });
  const school = h('input', { class: 'field', type: 'text', id: 'tf-s', value: t ? t.school : '' });
  const seats = h('input', { class: 'field', type: 'number', min: '0', max: '10000', id: 'tf-c', value: String(t ? t.seats : settingsCache.defaultSeats) });
  const phone = h('input', { class: 'field ltr', type: 'tel', id: 'tf-p', value: t ? t.phone || '' : '', placeholder: '050-1234567', style: { textAlign: 'left' } });
  const note = h('input', { class: 'field', type: 'text', id: 'tf-o', value: t ? t.note : '', placeholder: 'למשל: הסכם עד סוף השנה' });
  const ok = h('button', { type: 'button', class: 'btn primary' }, t ? 'שמירה' : 'הוספה');
  const close = () => { d.close(); d.remove(); };
  ok.onclick = () => busy(ok, async () => { await onSave({ email: email.value.trim(), name: name.value, school: school.value, phone: phone.value, seats: +seats.value, note: note.value }); close(); });
  d.append(h('div', { class: 'in' }, h('h2', { id: 'tf-t' }, title),
    t ? null : h('p', { class: 'small muted' }, 'חשבון Google של המורה. אחרי ההוספה המורה נכנס/ת מתוך DSViz ("כניסת מורה") ורואה את הקוד שלו.'),
    h('label', { class: 'lbl', for: 'tf-e' }, 'חשבון Google', email), h('label', { class: 'lbl', for: 'tf-n' }, 'שם', name),
    h('label', { class: 'lbl', for: 'tf-s' }, 'בית ספר', school), t ? null : h('label', { class: 'lbl', for: 'tf-c' }, 'מספר עמדות', seats),
    h('label', { class: 'lbl', for: 'tf-p' }, 'טלפון נייד', phone),
    h('label', { class: 'lbl', for: 'tf-o' }, 'הערה (רק להנהלה)', note),
    h('div', { class: 'row' }, ok, h('button', { type: 'button', class: 'btn', onclick: close }, 'ביטול'))));
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(d);
  d.showModal();
  (t ? name : email).focus();
}

function addTeacher() {
  teacherForm('הוספת מורה', null, async v => {
    await api('POST', '/v1/admin/teacher', Object.assign({ create: true }, v));
    cache.teachers = null;
    toast('המורה נוסף/ה');
    location.hash = '#teacher=' + encodeURIComponent(v.email.toLowerCase());
    render();
  });
}
function editTeacher(t) {
  teacherForm('עריכת פרטים', t, async v => {
    await api('POST', '/v1/admin/teacher', { email: t.email, name: v.name, school: v.school, phone: v.phone, note: v.note });
    cache.teachers = null;
    toast('נשמר');
    render();
  });
}

// ------------------------------------------------------------------ עמדות ותלמידים של מורים (שני טאבים נפרדים)

/** הקישור לעמוד: טאב, מורה, כיתה ('-' = בלי כיתה) ותלמיד מסומן */
function roomsHash(tab, teacher, cls, student) {
  return '#rooms=' + encodeURIComponent([tab, teacher || '', cls || '', student || ''].join('|'));
}
function roomsArg(arg) {
  const [tab, teacher, cls, student] = String(arg || '').split('|');
  return { tab: tab === 'students' ? 'students' : 'stations', teacher: teacher || '', cls: cls || '', student: student || '' };
}
const ROOM_TABS = [['stations', 'עמדות מעבדה'], ['students', 'תלמידים']];

/** שורת הטאבים — מחזירה את הכפתורים; onPick(id) */
function roomTabs(current, counts, onPick) {
  return h('div', { class: 'tabs', role: 'tablist' }, ROOM_TABS.map(([id, label]) =>
    h('button', { type: 'button', role: 'tab', id: 'rt-' + id, 'aria-selected': String(current === id), onclick: () => onPick(id) }, `${label} · ${counts[id]}`)));
}

/** עמדה: האם נראית נטושה (לא פעילה 30 יום) והטקסט שמתחת לשם */
function stationInfo(s) {
  const stale = daysSince(s.lastSeen) > 30;
  return { stale, text: stale ? `לא נראתה ${daysSince(s.lastSeen)} יום — אולי הוחלפה · חוברה ${fmtWhen(s.claimedAt)}` : `חוברה ${fmtWhen(s.claimedAt)} · פעילה ${ago(s.lastSeen)}` };
}

/** "הגשה אחרונה": מתי ומה */
function lastSubmit(x) {
  return x.lastSubmitAt ? [ago(x.lastSubmitAt), x.lastTitle ? ' · ' + x.lastTitle : ''] : '—';
}

async function roomsView(arg) {
  const f = roomsArg(arg);
  const r = await api('GET', '/v1/admin/rooms');
  const tmap = new Map(r.teachers.map(t => [t.email, t]));
  const cmap = new Map(r.classes.map(c => [c.id, c]));
  const tn = e => (tmap.get(e) || {}).name || e;
  const go = over => { const n = Object.assign({}, f, over); location.hash = roomsHash(n.tab, n.teacher, n.cls, n.student); };
  const inTeacher = x => !f.teacher || x.teacher === f.teacher;
  const stations = r.stations.filter(inTeacher);
  const studentsInTeacher = r.students.filter(inTeacher);
  const students = studentsInTeacher.filter(x => !f.cls || (f.cls === '-' ? !x.classId : x.classId === f.cls));
  const counts = { stations: stations.length, students: studentsInTeacher.length };

  // סינון: מורה (ואז כיתה — בטאב התלמידים)
  const count = e => f.tab === 'stations' ? r.stations.filter(x => x.teacher === e).length : r.students.filter(x => x.teacher === e).length;
  const teacherSel = h('select', { class: 'field sm', 'aria-label': 'מורה', onchange: e => go({ teacher: e.target.value, cls: '', student: '' }) },
    h('option', { value: '' }, `כל המורים · ${f.tab === 'stations' ? r.stations.length : r.students.length}`),
    r.teachers.filter(t => count(t.email) || t.email === f.teacher).map(t => h('option', { value: t.email, selected: t.email === f.teacher }, `${t.name || t.email} · ${count(t.email)}`)));
  const classList = r.classes.filter(c => !f.teacher || c.teacher === f.teacher);
  const classSel = f.tab === 'students' ? h('select', { class: 'field sm', 'aria-label': 'כיתה', onchange: e => go({ cls: e.target.value, student: '' }) },
    h('option', { value: '' }, 'כל הכיתות'),
    classList.map(c => h('option', { value: c.id, selected: c.id === f.cls }, f.teacher ? `${c.name} · ${c.students}` : `${c.name} — ${tn(c.teacher)} · ${c.students}`)),
    h('option', { value: '-', selected: f.cls === '-' }, 'בלי כיתה')) : null;

  // קבוצות לפי מורה (בסדר השמות)
  const group = list => r.teachers.map(t => [t, list.filter(x => x.teacher === t.email)]).filter(([, l]) => l.length);
  const head = (t, n, what) => h('div', { class: 'row wrap', style: { justifyContent: 'space-between' } },
    h('div', { class: 'stack', style: { gap: '2px' } }, h('h2', { style: { fontSize: '18px' } }, t.name || t.email),
      h('span', { class: 'small muted' }, h('span', { class: 'ltr' }, t.email), t.school ? ' · ' + t.school : '', t.active ? '' : ' · מושבת')),
    h('div', { class: 'row' }, h('span', { class: 'pill blue' }, `${n} ${what}`), h('a', { class: 'btn sm', href: '#teacher=' + encodeURIComponent(t.email) }, 'פתיחת המורה')));

  let body, pb = null;
  if (f.tab === 'stations') {
    body = group(stations).map(([t, list]) => h('section', { class: 'card', 'data-teacher': t.email }, head(t, list.length, 'עמדות'),
      h('div', { class: 'list' }, list.map(x => { const i = stationInfo(x); return h('div', { class: 'item' + (i.stale ? ' stale' : ''), 'data-station': x.id },
        h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, x.name), h('div', { class: 'small', style: { color: i.stale ? 'var(--orange)' : 'var(--muted)' } }, i.text))); }))));
    if (!body.length) body = [h('div', { class: 'card' }, h('div', { class: 'empty' }, 'עוד אין עמדות מעבדה מחוברות.'))];
  } else {
    const CAP = 500;
    let left = CAP;
    for (const e of [...picked]) if (!students.some(x => x.email === e)) picked.delete(e);
    pb = pickBar(students.slice(0, CAP), { canApprove: false });
    body = group(students).map(([t, list]) => {
      const shown = list.slice(0, Math.max(0, left));
      left -= shown.length;
      if (!shown.length) return null;
      return h('section', { class: 'card', 'data-teacher': t.email }, head(t, list.length, 'תלמידים'),
        h('div', { class: 'tablewrap' }, h('table', { class: 't cards' },
          h('thead', null, h('tr', null, ['', 'תלמיד', 'כיתה', 'הצטרף', 'הגשות', 'הגשה אחרונה', ''].map(x => h('th', null, x)))),
          h('tbody', null, shown.map(x => {
            const box = pickBox(x.email, x.name, pb.draw);
            box.dataset.email = x.email;
            return h('tr', { class: x.email === f.student ? 'sel' : '', 'data-student': x.email },
              td('', { class: 'pickcell' }, box),
              td('', { class: 'main' }, h('div', { class: 'cellname' }, h('b', null, x.name || '—'), h('span', { class: 'ltr' }, x.email),
                x.registered ? null : h('span', { class: 'pill orange', style: { alignSelf: 'flex-start' } }, 'עוד לא נרשם/ה'))),
              td('כיתה', null, x.classId && cmap.has(x.classId) ? cmap.get(x.classId).name : h('span', { class: 'muted' }, 'בלי כיתה')),
              td('הצטרף', { class: 'muted', title: fmtWhen(x.joinedAt) }, x.joinedAt ? fmtDate(x.joinedAt) : '—'),
              td('הגשות', null, String(x.submits || 0)),
              td('הגשה אחרונה', { class: 'muted' + (x.lastSubmitAt ? '' : ' empty'), title: fmtWhen(x.lastSubmitAt) }, lastSubmit(x)),
              td('', { class: 'actions' }, h('div', { class: 'row', style: { gap: '6px' } },
                h('button', { type: 'button', class: 'btn sm', 'data-act': 'assign', onclick: () => assignDialog([x]) }, 'שיוך'),
                h('button', { type: 'button', class: 'btn sm', 'data-act': 'details', onclick: () => studentDialog(x.email) }, 'פרטים'))));
          })))));
    }).filter(Boolean);
    if (!body.length) body = [h('div', { class: 'card' }, h('div', { class: 'empty' }, studentsInTeacher.length ? 'אין תלמידים בכיתה הזו.' : 'עוד אין תלמידים שמשויכים למורים.'))];
    if (students.length > CAP) body.push(h('p', { class: 'small muted' }, `מוצגים ${CAP} מתוך ${students.length} — מצמצמים לפי מורה או כיתה, או משתמשים בחיפוש למעלה.`));
  }
  if (f.student) setTimeout(() => { const el = document.querySelector('tr.sel'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); }, 0);
  return [
    h('div', { class: 'stack', style: { gap: '6px' } }, h('h1', null, 'עמדות ותלמידי מורים'),
      h('p', { class: 'muted' }, 'כל מה שמשויך למורים, מופרד לשני טאבים: עמדות המעבדה (מחשבים שחוברו בקוד המורה) והתלמידים שנכנסו עם חשבון Google ושייכים למורה. תלמידים עצמאיים נמצאים ב"תלמידים ותשלומים".')),
    roomTabs(f.tab, counts, id => go({ tab: id, student: '' })),
    h('div', { class: 'row wrap', style: { gap: '8px' } }, teacherSel, classSel),
    pb ? pb.bar : null,
    ...body];
}

// ------------------------------------------------------------------ תלמידים ותשלומים

let studentFilter = 'open';

/** תא בטבלה עם תווית — במסך צר (טלפון) השורה נהיית כרטיס, והתווית מוצגת לפני הערך (app.css: table.t.cards) */
function td(label, attrs, ...kids) {
  return h('td', Object.assign(label ? { 'data-label': label } : {}, attrs || {}), ...kids);
}

/** התלמידים שסומנו (בעמוד "תלמידים" ובטאב התלמידים של המורים) — לאישור / לשיוך של כמה יחד */
const picked = new Set();

/** תיבת סימון של תלמיד; onChange מצייר מחדש את פס הפעולות */
function pickBox(email, name, onChange) {
  const c = h('input', { type: 'checkbox', class: 'pick', 'aria-label': 'סימון ' + (name || email), checked: picked.has(email) });
  c.addEventListener('change', () => { if (c.checked) picked.add(email); else picked.delete(email); onChange(); });
  c.addEventListener('click', e => e.stopPropagation());
  return c;
}

/**
 * פס הפעולות לתלמידים שסומנו: אישור (הענקת גישה עד התאריך שבהגדרות) ושיוך למורה. shown — התלמידים שבתצוגה עכשיו
 * (לכפתור "סימון הכול"); canApprove — בעמוד התלמידים העצמאיים
 */
function pickBar(shown, { canApprove }) {
  const bar = h('div', { class: 'pickbar', id: 'pickbar' });
  const draw = () => {
    const mine = shown.filter(x => picked.has(x.email));
    const all = h('button', { type: 'button', class: 'btn sm', id: 'pick-all' }, mine.length === shown.length && shown.length ? 'ניקוי הסימון' : `סימון הכול (${shown.length})`);
    all.onclick = () => {
      if (mine.length === shown.length) shown.forEach(x => picked.delete(x.email)); else shown.forEach(x => picked.add(x.email));
      document.querySelectorAll('input.pick').forEach(c => { c.checked = picked.has(c.dataset.email); });
      draw();
    };
    const approve = canApprove ? h('button', { type: 'button', class: 'btn sm primary', id: 'pick-approve' }, icon(ICONS.check, 16, '#fff', 2.4), `אישור גישה (${mine.length})`) : null;
    if (approve) approve.onclick = () => busy(approve, () => approveStudents(mine.map(x => x.email)));
    const assign = h('button', { type: 'button', class: 'btn sm', id: 'pick-assign' }, icon(ICONS.user, 16), `שיוך למורה (${mine.length})`);
    assign.onclick = () => assignDialog(mine);
    bar.classList.toggle('on', mine.length > 0);
    bar.replaceChildren(...[all, mine.length ? h('span', { class: 'small muted' }, `${mine.length} מסומנים`) : h('span', { class: 'small muted hint' }, 'מסמנים תלמידים כדי לאשר או לשייך כמה יחד'),
      h('span', { class: 'grow' }), mine.length ? approve : null, mine.length ? assign : null].filter(Boolean));
  };
  draw();
  return { bar, draw };
}

/** "אישור": הענקת גישה עד התאריך שבהגדרות — לתלמיד אחד או לכמה */
async function approveStudents(emails) {
  if (!emails.length) return;
  if (!settingsCache) settingsCache = (await api('GET', '/v1/admin/settings')).settings;
  const r = await api('POST', '/v1/admin/student', { emails, until: settingsCache.accessUntil, note: 'אישור מהמסוף' });
  emails.forEach(e => picked.delete(e));
  toast(r.count === 1 ? `הגישה אושרה עד ${fmtDate(settingsCache.accessUntil)}` : `הגישה אושרה ל-${r.count} תלמידים, עד ${fmtDate(settingsCache.accessUntil)}`);
  render();
}

/**
 * שיוך תלמידים למורה (גם מי שנרשם עצמאי, או שמשויך למורה אחר — עובר), עם כיתה אם רוצים; או "בלי מורה" — חזרה לעצמאי.
 * list: [{ email, name, teacher? }]. המורה רואה את התלמיד מיד בעמדת הניהול שלו, והתלמיד רואה את המורה בתוכנה.
 */
async function assignDialog(list) {
  if (!list.length) return;
  if (!cache.teachers) cache.teachers = (await api('GET', '/v1/admin/teachers')).teachers;
  const teachers = cache.teachers.filter(t => t.active);
  const anyAttached = list.some(x => x.teacher);
  const d = h('dialog', { class: 'modal', 'aria-labelledby': 'as-t' });
  const close = () => { d.close(); d.remove(); };
  const same = list.every(x => x.teacher && x.teacher === list[0].teacher) ? list[0].teacher : '';
  const tSel = h('select', { class: 'field', id: 'as-teacher' },
    h('option', { value: '', disabled: true, selected: !same }, teachers.length ? 'בחירת מורה…' : 'אין מורים פעילים'),
    teachers.map(t => h('option', { value: t.email, selected: t.email === same }, `${t.name || t.email}${t.school ? ' · ' + t.school : ''}`)),
    anyAttached ? h('option', { value: '-' }, '— בלי מורה (תלמיד עצמאי) —') : null);
  const cSel = h('select', { class: 'field', id: 'as-class' }, h('option', { value: '' }, 'בלי כיתה (המורה יסדר)'));
  const cRow = h('label', { class: 'lbl', for: 'as-class' }, 'כיתה (לא חובה)', cSel);
  const loadClasses = async () => {
    cSel.replaceChildren(h('option', { value: '' }, 'בלי כיתה (המורה יסדר)'));
    cRow.hidden = !tSel.value || tSel.value === '-';
    if (cRow.hidden) return;
    try {
      const r = await api('GET', '/v1/admin/rooms?teacher=' + encodeURIComponent(tSel.value));
      r.classes.forEach(c => cSel.append(h('option', { value: c.id }, `${c.name} · ${c.students}`)));
      cRow.hidden = !r.classes.length;
    } catch (e) { cRow.hidden = true; }
  };
  tSel.addEventListener('change', () => { ok.disabled = !tSel.value; loadClasses(); });
  const ok = h('button', { type: 'button', class: 'btn primary', id: 'as-ok', disabled: !same }, 'שיוך');
  ok.onclick = () => busy(ok, async () => {
    const un = tSel.value === '-';
    const r = await api('POST', '/v1/admin/student/assign', { emails: list.map(x => x.email), teacher: un ? '' : tSel.value, classId: un ? '' : cSel.value });
    list.forEach(x => picked.delete(x.email));
    cache.students = null;
    cache.teachers = null;
    close();
    toast(un ? (r.changed === 1 ? 'השיוך בוטל — התלמיד עצמאי' : `השיוך בוטל ל-${r.changed} תלמידים`)
      : r.changed ? (list.length === 1 ? `שויך ל${r.teacher.name || r.teacher.email}` : `${r.changed} תלמידים שויכו ל${r.teacher.name || r.teacher.email}`) : 'כבר משויכים למורה הזה');
    render();
  });
  const names = list.slice(0, 6).map(x => x.name || x.email).join(', ') + (list.length > 6 ? ` ועוד ${list.length - 6}` : '');
  d.append(h('div', { class: 'in' }, h('h2', { id: 'as-t' }, list.length === 1 ? 'שיוך תלמיד למורה' : `שיוך ${list.length} תלמידים למורה`),
    h('p', { class: 'small muted' }, names),
    h('label', { class: 'lbl', for: 'as-teacher' }, 'המורה', tSel), cRow,
    h('p', { class: 'small muted', style: { lineHeight: '1.5' } }, 'המורה יראה את התלמידים מיד בעמדת הניהול שלו, והתלמיד יראה את המורה בתוכנה. תלמיד שמשויך למורה אחר — עובר (ההגשות הקודמות נשארות אצל המורה הקודם).'),
    h('div', { class: 'row' }, ok, h('button', { type: 'button', class: 'btn', onclick: close }, 'ביטול'))));
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(d);
  d.showModal();
  loadClasses();
}

async function students(arg) {
  if (arg === 'payments') return payments();
  const r = await api('GET', '/v1/admin/students');
  cache.students = r.students;
  // כל התלמידים במקום אחד — עצמאיים ומשויכים למורה (למשויך: מסגרת קטנה עם שם המורה שלו). כך מאשרים ומשייכים את כולם מכאן;
  // העמוד "עמדות ותלמידי מורים" מציג את המשויכים לפי מורה וכיתה
  const all = r.students;
  // בינתיים בחינם (r.free): כל מי שנכנס פתוח, והקבוצות לפי ההרשמה (שם מלא וטלפון); בתשלום — כמו קודם
  const who = { solo: ['עצמאיים', s => !s.teacher], attached: ['משויכים למורה', s => !!s.teacher] };
  const groups = r.free
    ? { open: ['כולם', () => true], ...(r.payNew ? { mustpay: ['חדשים — מחכים לתשלום', s => !s.open] } : {}), waiting: ['מחכים לאישור', s => !s.paid], ...who, registered: ['נרשמו', s => s.registered], unregistered: ['עוד לא נרשמו', s => !s.registered], paid: ['שילמו / הענקה', s => s.paid] }
    : { open: ['עם גישה', s => s.open], unpaid: ['מחכים לאישור', s => !s.open], ...who, manual: ['הענקה ידנית', s => s.open && s.source === 'manual'], all: ['הכול', () => true] };
  if (!groups[studentFilter]) studentFilter = 'open';
  const shown = byTime(all.filter(groups[studentFilter][1]), 'lastSignIn', orderOf('students.lastSignIn', 'none')).slice(0, 400);
  const total = all.filter(groups[studentFilter][1]).length;
  for (const e of [...picked]) if (!shown.some(x => x.email === e)) picked.delete(e);
  const pb = pickBar(shown, { canApprove: true });
  const sourcePill = s => s.paid ? (s.source === 'manual' ? h('span', { class: 'pill purple' }, 'הענקה ידנית') : h('span', { class: 'pill green' }, 'תשלום' + (s.paidAt ? ' · ' + fmtDate(s.paidAt) : '')))
    : s.free ? h('span', { class: 'pill blue' }, 'בחינם')
    : s.pay === 'new' && s.source !== 'refunded' && s.source !== 'revoked' ? h('span', { class: 'pill orange' }, 'חדש/ה — מחכה לתשלום')
    : s.source === 'refunded' ? h('span', { class: 'pill gray' }, 'הוחזר') : s.source === 'revoked' ? h('span', { class: 'pill gray' }, 'בוטל') : h('span', { class: 'pill gray' }, 'לא שילם/ה');
  const rowEl = s => {
    const box = pickBox(s.email, s.name, pb.draw);
    box.dataset.email = s.email;
    const approve = s.paid ? null : h('button', { type: 'button', class: 'btn sm primary', 'data-act': 'approve' }, 'אישור');
    if (approve) approve.onclick = () => busy(approve, () => approveStudents([s.email]));
    return h('tr', { 'data-student': s.email },
      td('', { class: 'pickcell' }, box),
      td('', { class: 'main' }, h('div', { class: 'cellname' }, h('b', null, s.name || '—'), h('span', { class: 'ltr' }, s.email),
        s.blocked ? h('span', { class: 'pill gray', style: { alignSelf: 'flex-start' } }, 'מושבת') : s.registered ? null : h('span', { class: 'pill orange', style: { alignSelf: 'flex-start' } }, 'עוד לא נרשם/ה'))),
      td('טלפון', { class: 'ltr muted' + (s.phone ? '' : ' empty') }, s.phone || '—'),
      td('מורה', { class: 'teachercell' }, s.teacher
        ? h('a', { class: 'tchip', href: roomsHash('students', s.teacher, '', s.email), title: 'משויך/ת למורה — פתיחת התלמידים של המורה' }, icon(ICONS.user, 14), h('span', null, s.teacherName || s.teacher))
        : s.mode === 'independent' ? 'עצמאי' : h('span', { class: 'muted' }, 'עוד לא בחר/ה')),
      td('גישה עד', null, s.paid ? fmtDate(s.until) : s.free ? 'בחינם' : '—'), td('איך', null, sourcePill(s)),
      td('שליחות החודש', null, s.sends ? h('span', { class: s.sends.n >= s.sends.limit ? 'pill orange' : '' }, h('b', null, String(s.sends.n)), ` / ${s.sends.limit}`) : '—'),
      td('כניסה אחרונה', { class: 'muted' + (s.lastSignIn ? '' : ' empty'), title: fmtWhen(s.lastSignIn) }, s.lastSignIn ? ago(s.lastSignIn) : '—'),
      td('', { class: 'actions' }, h('div', { class: 'row', style: { gap: '6px' } }, approve,
        h('button', { type: 'button', class: 'btn sm', 'data-act': 'assign', onclick: () => assignDialog([s]) }, s.teacher ? 'שינוי מורה' : 'שיוך למורה'),
        h('button', { type: 'button', class: 'btn sm', 'data-act': 'details', onclick: () => studentDialog(s.email) }, 'פרטים'))));
  };
  const table = h('div', { class: 'tablewrap' }, h('table', { class: 't cards' },
    h('thead', null, h('tr', null, h('th', null, ''), ['תלמיד', 'טלפון', 'מורה', 'גישה עד', 'איך', 'שליחות החודש'].map(x => h('th', null, x)), timeHeader('כניסה אחרונה', 'students.lastSignIn', render), h('th', null, ''))),
    h('tbody', null, shown.length ? shown.map(rowEl)
      : h('tr', null, h('td', { colspan: '9' }, h('div', { class: 'empty' }, 'אין תלמידים בקבוצה הזו.'))))));
  if (arg && arg.includes('@')) setTimeout(() => studentDialog(arg), 0);
  return h('div', { class: 'split' },
    h('div', { class: 'grow stack', style: { gap: '16px' } },
      h('h1', null, 'תלמידים ותשלומים'),
      h('p', { class: 'small muted' }, 'כל התלמידים במקום אחד: עצמאיים ומשויכים למורה (במסגרת — שם המורה). מכאן מאשרים גישה ומשייכים למורה; לפי מורה וכיתה — ב', h('a', { href: roomsHash('students') }, 'עמדות ותלמידי מורים'), '.'),
      r.free ? h('p', { class: 'small muted' }, r.payNew ? 'תלמידים קיימים — בחינם; "תשלום בהרשמה" דולק: תלמיד שנרשם מאז צריך לשלם (או הענקה). הגדרות ← "תשלום".'
        : 'התלמידים בחינם בינתיים (הגדרות ← "תשלום"). כשמדליקים "מצב תשלום לכולם" — מי שלא שילם / לא קיבל הענקה נדרש לשלם, גם מי שכבר מחובר.') : null,
      h('div', { class: 'tabs', role: 'tablist' }, h('button', { type: 'button', role: 'tab', 'aria-selected': 'true' }, `תלמידים · ${all.filter(s => s.open).length}`),
        h('button', { type: 'button', role: 'tab', 'aria-selected': 'false', onclick: () => { location.hash = '#students=payments'; } }, 'תשלומים')),
      h('div', { class: 'filters' }, Object.entries(groups).map(([id, [label, fn]]) => h('button', { type: 'button', 'aria-pressed': String(studentFilter === id), onclick: () => { studentFilter = id; render(); } }, `${label} · ${all.filter(fn).length}`))),
      pb.bar, table, total > 400 ? h('p', { class: 'small muted' }, `מוצגים 400 מתוך ${total} — משתמשים בחיפוש למעלה.`) : null),
    grantPanel());
}

function grantPanel() {
  const emails = h('textarea', { class: 'field ltr', rows: '3', id: 'g-e', placeholder: 'name@gmail.com', style: { textAlign: 'left' } });
  const until = h('input', { class: 'field', type: 'date', id: 'g-u', value: (settingsCache && settingsCache.accessUntil) || '' });
  const note = h('input', { class: 'field', type: 'text', id: 'g-n', placeholder: 'למשל: הסכם עם תיכון הדר' });
  const go = h('button', { type: 'button', class: 'btn primary lg' }, 'הענקת גישה');
  go.onclick = () => busy(go, async () => {
    const list = emails.value.split(/[\s,;]+/).filter(Boolean);
    if (!list.length) { emails.focus(); throw new Error('כתבו לפחות כתובת אחת.'); }
    const r = await api('POST', '/v1/admin/student', { emails: list, until: until.value, note: note.value });
    toast(r.count === 1 ? 'הגישה ניתנה' : `הגישה ניתנה ל-${r.count} תלמידים`);
    render();
  });
  if (!settingsCache) api('GET', '/v1/admin/settings').then(r => { settingsCache = r.settings; until.value = settingsCache.accessUntil; }).catch(() => {});
  return h('aside', { class: 'drawer card', 'aria-label': 'הענקת גישה' }, h('h2', null, 'הענקת גישה בלי תשלום'),
    h('p', { class: 'small muted', style: { lineHeight: '1.55' } }, 'לתלמיד שקיבל הנחה מלאה, להסכם עם בית ספר, או כשהתשלום עבר בדרך אחרת. התלמיד נכנס עם אותו חשבון Google — והמאגר פתוח.'),
    h('label', { class: 'lbl', for: 'g-e' }, 'חשבונות Google (כתובת בכל שורה)', emails), h('label', { class: 'lbl', for: 'g-u' }, 'פתוח עד', until),
    h('label', { class: 'lbl', for: 'g-n' }, 'סיבה (נשמרת ביומן)', note), go);
}

/**
 * מחיקה לצמיתות (מורה / תלמיד מושבת): חלון שבו מקלידים "מחיקה" כדי לאשר, ואז השרת מוחק בחלקים עד הסוף.
 * מחזיר true כשהכול נמחק
 */
function purgeDialog({ kind, email, name }) {
  return new Promise(resolve => {
    const d = h('dialog', { class: 'modal', 'aria-labelledby': 'pg-t', id: 'purge-dialog' });
    const word = h('input', { class: 'field', type: 'text', id: 'purge-word', autocomplete: 'off', placeholder: 'מחיקה' });
    const go = h('button', { type: 'button', class: 'btn danger', id: 'purge-go', disabled: true }, 'מחיקה לצמיתות');
    const status = h('p', { class: 'small muted', role: 'status' });
    const done = v => { d.close(); d.remove(); resolve(v); };
    word.addEventListener('input', () => { go.disabled = word.value.trim() !== 'מחיקה'; });
    go.onclick = () => busy(go, async () => {
      word.disabled = true;
      let total = 0, r = null;
      for (let i = 0; i < 200; i++) {
        r = await api('POST', '/v1/admin/purge', { kind, email, resume: i > 0 });
        total += Object.values(r.counts || {}).reduce((a, b) => a + b, 0);
        status.textContent = r.done ? '' : `נמחקו ${total} רשומות… ממשיכים`;
        if (r.done) break;
      }
      cache.teachers = null;
      toast(`${name || email} נמחק/ה לצמיתות (${total} רשומות)`);
      if (r && r.auth && !r.auth.ok) {
        await ask({ title: 'כמעט הכול נמחק', text: 'כל המידע נמחק, חוץ מרשומת ההתחברות עם Google (שם ומייל) ב-Firebase — לחשבון השירות אין הרשאה למחוק אותה. אפשר למחוק אותה ידנית: Firebase Console ← Authentication ← Users. גם בלי זה, בכניסה הבאה החשבון מתחיל מחדש (הרשמה / בקשה).', ok: 'הבנתי', cancel: 'סגירה' });
      }
      done(true);
    });
    d.append(h('div', { class: 'in' },
      h('h2', { id: 'pg-t' }, `למחוק את ${name || email} לצמיתות?`),
      h('p', { class: 'muted', style: { lineHeight: '1.6' } }, kind === 'teacher'
        ? 'נמחק כל המידע של המורה: הפרטים, הקוד, כל העמדות (המחשבים בכיתה יינעלו), הכיתות ושיעורי הבית, כל ההגשות אליו, הבקשות, התשלומים והכניסות במחשבים. התלמידים שלו נשארים — בלי מורה. אי אפשר לבטל.'
        : 'נמחק כל המידע של התלמיד: הפרטים וההרשמה (שם וטלפון), השיוך למורה, כל ההגשות והציונים, התשלומים והכניסות במחשבים. אי אפשר לבטל.'),
      h('p', { class: 'muted' }, kind === 'teacher' ? 'אחרי המחיקה — אם ירצה לחזור, ישלח בקשה מחדש.' : 'אחרי המחיקה — אם ירצה לחזור, יירשם מחדש.'),
      h('label', { class: 'lbl', for: 'purge-word' }, 'כדי לאשר, כתבו: מחיקה', word),
      status,
      h('div', { class: 'row', style: { justifyContent: 'flex-start', marginTop: '6px' } }, go, h('button', { type: 'button', class: 'btn', onclick: () => done(false) }, 'ביטול'))));
    d.addEventListener('cancel', e => { e.preventDefault(); if (!go.disabled && go.getAttribute('aria-busy')) return; done(false); });
    document.body.append(d);
    d.showModal();
    word.focus();
  });
}

async function studentDialog(email) {
  const r = await api('GET', '/v1/admin/student?email=' + encodeURIComponent(email));
  const d = h('dialog', { class: 'modal', 'aria-labelledby': 'sd-t', style: { width: 'min(560px, calc(100vw - 32px))' } });
  const close = () => { d.close(); d.remove(); };
  const s = r.student || {};
  const open = s.until && s.until >= new Date().toISOString().slice(0, 10);
  const extend = h('button', { type: 'button', class: 'btn primary' }, open ? 'הארכה' : 'הענקת גישה');
  extend.onclick = () => busy(extend, async () => {
    await api('POST', '/v1/admin/student', { email, until: settingsCache ? settingsCache.accessUntil : s.until, note: 'מתוך פרטי התלמיד' });
    toast('הגישה עודכנה'); close(); render();
  });
  const revoke = h('button', { type: 'button', class: 'btn danger' }, 'ביטול הגישה');
  revoke.onclick = async () => {
    if (!await ask({ title: 'לבטל את הגישה?', text: 'המאגר ננעל אצל התלמיד בבדיקה הבאה. תשלומים לא מוחזרים מכאן — החזר עושים בשירות התשלום.', ok: 'ביטול הגישה', danger: true })) return;
    busy(revoke, async () => { await api('POST', '/v1/admin/student', { email, mode: 'revoke' }); toast('הגישה בוטלה'); close(); render(); });
  };
  const block = h('button', { type: 'button', class: s.blocked ? 'btn primary' : 'btn danger', id: 'sd-block' }, s.blocked ? 'הפעלה מחדש' : 'השבתת התלמיד');
  block.onclick = async () => {
    if (!s.blocked && !await ask({ title: `להשבית את ${s.name || email}?`, text: 'המאגר ננעל אצל התלמיד בבדיקה הבאה, והוא לא יכול להגיש או להצטרף למורה. אפשר להפעיל מחדש בכל רגע — או, אחרי ההשבתה, למחוק אותו לצמיתות.', ok: 'השבתה', danger: true })) return;
    busy(block, async () => { await api('POST', '/v1/admin/student', { email, mode: s.blocked ? 'unblock' : 'block' }); toast(s.blocked ? 'התלמיד הופעל' : 'התלמיד הושבת'); close(); render(); studentDialog(email); });
  };
  const purge = s.blocked ? h('button', { type: 'button', class: 'btn danger', id: 'sd-purge' }, 'מחיקה לצמיתות') : null;
  if (purge) purge.onclick = async () => { if (await purgeDialog({ kind: 'student', email, name: s.name })) { close(); render(); } };
  const devList = h('div', { class: 'list' });
  function drawDevices() {
    devList.replaceChildren(...(r.devices.length ? byTime(r.devices, 'lastSeen', orderOf('devices')).map(x => {
      const b = h('button', { type: 'button', class: 'btn sm' }, 'ניתוק');
      b.onclick = () => busy(b, async () => { await api('POST', '/v1/admin/session/revoke', { id: x.id }); r.devices = r.devices.filter(y => y.id !== x.id); drawDevices(); toast('המחשב נותק'); });
      return h('div', { class: 'item' }, h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, x.name || 'מחשב'),
        h('div', { class: 'small muted' }, 'פעיל ' + ago(x.lastSeen), x.lastSeen ? ` · ${fmtWhen(x.lastSeen)}` : '', x.createdAt ? ` · חובר ${fmtWhen(x.createdAt)}` : '')), b);
    }) : [h('div', { class: 'empty' }, 'אין מחשבים מחוברים.')]));
  }
  drawDevices();
  d.append(h('div', { class: 'in' },
    h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', { id: 'sd-t' }, s.name || email), h('button', { type: 'button', class: 'btn sm', 'aria-label': 'סגירה', onclick: close }, icon(ICONS.x, 16))),
    h('div', { class: 'small muted ltr', style: { textAlign: 'right' } }, email),
    h('div', { class: 'row' }, s.blocked ? h('span', { class: 'pill gray', id: 'sd-blocked' }, 'מושבת') : open ? h('span', { class: 'pill green' }, `פתוח עד ${fmtDate(s.until)}`) : h('span', { class: 'pill gray' }, 'סגור'), s.source === 'manual' ? h('span', { class: 'pill purple' }, 'הענקה ידנית') : null),
    s.phone ? h('div', { class: 'small muted' }, 'טלפון: ', h('span', { class: 'ltr' }, s.phone)) : null,
    r.sends ? h('div', null, 'שליחות תרגיל החודש: ', h('b', null, String(r.sends.n)), ` מתוך ${r.sends.limit}`) : null,
    s.note ? h('div', { class: 'note' }, s.note) : null,
    h('h3', null, 'תשלומים'),
    h('div', { class: 'list' }, r.payments.length ? r.payments.map(p => h('div', { class: 'item' }, h('div', { class: 'grow' }, `${p.amount} ₪ · ${fmtDate(p.paidAt || p.createdAt)}`, p.payerName ? ` · ${p.payerName}` : '', p.payerPhone ? h('span', { class: 'ltr' }, ' · ' + p.payerPhone) : null, p.ref ? h('span', { class: 'small muted ltr' }, ' ' + p.ref) : null),
      h('span', { class: 'pill ' + (p.status === 'paid' ? 'green' : 'gray') }, ({ paid: 'שולם', refunded: 'הוחזר', pending: 'לא הושלם', failed: 'נכשל', mismatch: 'סכום לא תואם' })[p.status] || p.status)))
      : h('div', { class: 'empty' }, 'אין תשלומים.')),
    h('div', { class: 'row wrap', style: { justifyContent: 'space-between' } }, h('h3', null, 'מחשבים מחוברים'), r.devices.length > 1 ? orderToggle('devices', drawDevices) : null),
    devList,
    h('div', { class: 'row wrap' }, extend, open ? revoke : null,
      h('button', { type: 'button', class: 'btn', id: 'sd-assign', onclick: () => { close(); assignDialog([{ email, name: s.name, teacher: s.teacher }]); } }, s.teacher ? 'העברה למורה אחר / ביטול שיוך' : 'שיוך למורה')),
    r.student ? h('div', { class: 'row wrap', style: { borderTop: '1px solid var(--line)', paddingTop: '12px' } }, h('div', { class: 'grow small muted' }, s.blocked ? 'התלמיד מושבת. "מחיקה לצמיתות" מוחקת את כל המידע שלו מהמערכת.' : 'כדי למחוק תלמיד — קודם משביתים.'), block, purge) : null));
  d.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(d);
  d.showModal();
}

async function payments() {
  const r = await api('GET', '/v1/admin/payments');
  const paid = r.payments.filter(p => p.status === 'paid' && p.kind !== 'test');   // תשלומי ניסיון של ההנהלה — לא בסיכום
  const total = paid.reduce((n, p) => n + (+p.amount || 0), 0);
  const label = { paid: ['שולם', 'green'], refunded: ['הוחזר', 'gray'], pending: ['ממתין', 'orange'], failed: ['נכשל', 'gray'], mismatch: ['סכום לא תואם', 'orange'] };
  return h('div', { class: 'stack', style: { gap: '16px' } },
    h('div', { class: 'titlebar' }, h('h1', null, 'תלמידים ותשלומים'), h('span', { class: 'small muted' }, `${paid.length} תשלומים · ${total.toLocaleString('he-IL')} ₪ (ברשימה למטה)`)),
    h('div', { class: 'tabs', role: 'tablist' }, h('button', { type: 'button', role: 'tab', 'aria-selected': 'false', onclick: () => { location.hash = '#students'; } }, 'תלמידים'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': 'true' }, `תשלומים · ${r.payments.length}`)),
    h('div', { class: 'tablewrap' }, h('table', { class: 't', style: { minWidth: '900px' } },
      h('thead', null, h('tr', null, timeHeader('תאריך', 'payments.date', render), ['מה נקנה', 'חשבון', 'המשלם', 'טלפון', 'סכום', 'מצב', 'אסמכתה'].map(x => h('th', null, x)))),
      h('tbody', null, r.payments.length ? byTime(r.payments.map(p => ({ ...p, when: p.paidAt || p.createdAt })), 'when', orderOf('payments.date', 'none')).map(p => h('tr', null,
        h('td', null, fmtDate(p.paidAt || p.createdAt)),
        h('td', null, p.kind === 'seats' ? h('span', { class: 'pill blue' }, `חבילת ${p.seats} עמדות`) : p.kind === 'teacher' ? h('span', { class: 'pill purple' }, 'חשבון מורה')
          : p.kind === 'test' ? h('span', { class: 'pill orange' }, 'תשלום ניסיון') : h('span', { class: 'pill gray' }, 'מאגר לתלמיד')),
        h('td', null, h('div', { class: 'cellname' }, h('b', null, p.name || '—'), h('span', { class: 'ltr' }, p.email))),
        h('td', null, h('div', { class: 'cellname' }, h('b', null, p.payerName || '—'), p.payerEmail && p.payerEmail !== p.email ? h('span', { class: 'ltr' }, p.payerEmail) : null)),
        h('td', { class: 'ltr' }, p.payerPhone ? h('a', { href: 'tel:' + p.payerPhone.replace(/[^0-9+]/g, '') }, p.payerPhone) : '—'),
        h('td', null, `${p.amount} ₪`), h('td', null, h('span', { class: 'pill ' + (label[p.status] || ['', 'gray'])[1] }, (label[p.status] || [p.status])[0])),
        h('td', { class: 'small muted ltr' }, p.ref || '')))
        : h('tr', null, h('td', { colspan: '8' }, h('div', { class: 'empty' }, 'עוד אין תשלומים.')))))));
}

// ------------------------------------------------------------------ דיווחים על בעיות (מהתוספים: "דיווח על הבעיה" ודיווח אוטומטי)

const REPORT_KIND = { 'visual-run': 'ההרצה הוויזואלית לא התחילה', crash: 'קריסה / שגיאה פנימית', diagnose: 'בדיקה מעמיקה', manual: 'דיווח של משתמש' };
const WHO_KIND = { teacher: ['מורה', 'blue'], station: ['עמדת מחשב', 'purple'], student: ['תלמיד', 'green'], none: ['לא מחובר', 'gray'] };

function reportWho(x, full) {
  const w = x.who || {}, t = x.teacher;
  const k = WHO_KIND[w.kind] || WHO_KIND.none;
  const main = w.kind === 'station' ? `עמדה "${w.stationName}"` : w.kind === 'none' ? 'מחשב לא מחובר' : (w.name || w.email);
  const parts = [h('span', { class: 'pill ' + k[1] }, k[0]), ' ', h('b', null, main)];
  if (w.kind === 'student' && w.email && full) parts.push(' ', h('span', { class: 'ltr small muted' }, w.email));
  if (t && w.kind !== 'teacher') parts.push(h('div', { class: 'small muted' }, 'של המורה ', t.name || t.email, t.school ? ' · ' + t.school : ''));
  if (t && w.kind === 'teacher' && t.school) parts.push(h('div', { class: 'small muted' }, t.school));
  return parts;
}

async function reportsView(arg) {
  const done = arg === 'done';
  const r = await api('GET', '/v1/admin/reports' + (done ? '?status=done' : ''));
  const tabs = h('div', { class: 'tabs', role: 'tablist' },
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(!done), onclick: () => { location.hash = '#reports'; } }, `חדשים · ${r.open}`),
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(done), onclick: () => { location.hash = '#reports=done'; } }, 'טופלו'));
  const rowEl = x => {
    const go = () => { location.hash = '#report=' + encodeURIComponent(x.id); };
    return h('tr', { class: 'click', tabindex: '0', onclick: go, onkeydown: e => { if (e.key === 'Enter') go(); } },
      h('td', { class: 'muted', style: { whiteSpace: 'nowrap' } }, ago(x.occurredAt)),
      h('td', null, reportWho(x)),
      h('td', null, h('div', null, h('b', null, x.title)), h('div', { class: 'small muted' }, REPORT_KIND[x.kind] || x.kind, x.similar ? ` · עוד ${x.similar} דומים` : '')),
      h('td', null, x.app || '—', x.dsvizVersion ? h('div', { class: 'small muted' }, 'DSViz ' + x.dsvizVersion) : null),
      h('td', null, h('span', { class: 'pill ' + (x.auto ? 'orange' : 'blue') }, x.auto ? 'אוטומטי' : 'משתמש לחץ'), x.hasDiag ? h('div', { class: 'small muted' }, 'עם בדיקה מעמיקה') : null));
  };
  const table = r.reports.length
    ? h('div', { class: 'tablewrap' }, h('table', { class: 't' }, h('thead', null, h('tr', null, ['מתי', 'מי', 'הבעיה', 'תוכנה', 'איך הגיע'].map(x => h('th', null, x)))), h('tbody', null, r.reports.map(rowEl))))
    : h('div', { class: 'card' }, h('div', { class: 'empty' }, done ? 'עוד אין דיווחים שטופלו.' : 'אין דיווחים חדשים.'));
  return [h('div', { class: 'stack', style: { gap: '6px' } }, h('h1', null, 'דיווחים על בעיות'),
    h('p', { class: 'muted' }, 'מהתוכנה: "דיווח על הבעיה" שתלמיד / מורה לחצו, ודיווחים אוטומטיים — כשההרצה הוויזואלית לא מתחילה בזמן שההרצה הרגילה עובדת, או בשגיאה פנימית. מחשב בלי אינטרנט שולח כשהחיבור חוזר.')),
    tabs, table];
}

async function reportView(id) {
  const r = await api('GET', '/v1/admin/report?id=' + encodeURIComponent(id || ''));
  const x = r.report, t = x.teacher;
  const field = (label, ...v) => h('div', { class: 'kv' }, h('span', { class: 'small muted' }, label), h('div', null, ...v));
  const pre = s => h('pre', { class: 'diag', dir: 'ltr' }, s);
  const status = h('button', { type: 'button', class: 'btn ' + (x.status === 'done' ? '' : 'primary') }, x.status === 'done' ? 'החזרה ל"חדשים"' : 'סימון: טופל');
  const note = h('textarea', { class: 'field', id: 'r-note', rows: '2', placeholder: 'הערה לעצמך (מה מצאת, מה תוקן, באיזו גרסה)' }, x.adminNote || '');
  status.onclick = () => busy(status, async () => {
    await api('POST', '/v1/admin/report', { id: x.id, status: x.status === 'done' ? 'new' : 'done', adminNote: note.value });
    toast(x.status === 'done' ? 'הוחזר לחדשים' : 'סומן כטופל');
    location.hash = '#reports' + (x.status === 'done' ? '=done' : '');
  });
  const saveNote = h('button', { type: 'button', class: 'btn' }, 'שמירת ההערה');
  saveNote.onclick = () => busy(saveNote, async () => { await api('POST', '/v1/admin/report', { id: x.id, adminNote: note.value }); toast('נשמר'); });
  const copy = h('button', { type: 'button', class: 'btn sm' }, 'העתקת הכול');
  copy.onclick = async () => {
    const all = [x.title, x.message, 'תוכנה: ' + x.app + ' ' + x.appVersion + ' · DSViz ' + x.dsvizVersion + ' · ' + x.os, Object.entries(x.context).map(([k, v]) => k + ': ' + v).join('\n'), r.diag].filter(Boolean).join('\n\n');
    try { await navigator.clipboard.writeText(all); toast('הועתק'); } catch (e) { toast('ההעתקה לא הצליחה', true); }
  };
  const ctx = Object.entries(x.context || {});
  return [
    h('div', { class: 'titlebar' }, h('div', { class: 'stack', style: { gap: '4px' } }, h('a', { href: '#reports' + (x.status === 'done' ? '=done' : ''), class: 'small' }, '→ כל הדיווחים'), h('h1', null, x.title)),
      h('span', { class: 'pill ' + (x.status === 'done' ? 'green' : 'orange') }, x.status === 'done' ? 'טופל' : 'חדש')),
    h('div', { class: 'grid2' },
      h('section', { class: 'card' }, h('h2', null, 'מי שלח'),
        field('שולח', ...reportWho(x, true)),
        t ? [field('המורה', h('b', null, t.name || '—'), t.school ? ' · ' + t.school : ''),
          field('טלפון', t.phone ? h('span', { class: 'ltr' }, t.phone) : '—'),
          field('מייל', h('a', { class: 'ltr', href: '#teacher=' + encodeURIComponent(t.email) }, t.email))] : field('המורה', x.who && x.who.kind === 'none' ? 'המחשב לא היה מחובר — אין פרטים' : 'לא משויך למורה'),
        field('מתי', fmtDate(x.occurredAt), ' · ', ago(x.occurredAt), x.at !== x.occurredAt && Math.abs(Date.parse(x.at) - Date.parse(x.occurredAt)) > 3600000 ? h('div', { class: 'small muted' }, 'הגיע לשרת ' + ago(x.at) + ' (המחשב היה בלי אינטרנט)') : null)),
      h('section', { class: 'card' }, h('h2', null, 'התוכנה'),
        field('סוג', REPORT_KIND[x.kind] || x.kind, ' · ', x.auto ? 'אוטומטי' : 'המשתמש לחץ "דיווח על הבעיה"'),
        field('תוכנה', x.app || '—', x.appVersion ? ' ' + x.appVersion : ''),
        field('DSViz', x.dsvizVersion || '—'),
        field('מערכת', x.os || '—'),
        ctx.length ? field('פרטים', h('div', { class: 'stack', style: { gap: '2px' } }, ctx.map(([k, v]) => h('div', { class: 'small ltr', style: { textAlign: 'right' } }, k + ': ' + v)))) : null)),
    x.note ? h('section', { class: 'card' }, h('h2', null, 'מה המשתמש כתב'), h('p', null, x.note)) : null,
    h('section', { class: 'card' }, h('div', { class: 'row', style: { justifyContent: 'space-between' } }, h('h2', null, 'ההודעה'), copy), pre(x.message || '—')),
    r.diag ? h('section', { class: 'card' }, h('h2', null, 'הבדיקה המעמיקה'), h('p', { class: 'small muted' }, 'נאספה אוטומטית במחשב (גרסאות, הגדרות, יומנים). שמות משתמשים בנתיבים הוחלפו.'), pre(r.diag)) : null,
    r.similar.length ? h('section', { class: 'card' }, h('h2', null, `דיווחים דומים (${r.similar.length})`),
      h('div', { class: 'list' }, r.similar.map(o => h('a', { class: 'item', href: '#report=' + encodeURIComponent(o.id) },
        h('div', { class: 'grow' }, reportWho(o)), h('span', { class: 'small muted' }, ago(o.occurredAt)), h('span', { class: 'pill ' + (o.status === 'done' ? 'green' : 'orange') }, o.status === 'done' ? 'טופל' : 'חדש'))))) : null,
    h('section', { class: 'card' }, h('h2', null, 'טיפול'), note, h('div', { class: 'row' }, status, saveNote)),
  ].filter(Boolean);
}

// ------------------------------------------------------------------ יומן

async function logView() {
  const PAGE = 150;
  const box = h('section', { class: 'card' });
  const more = h('button', { type: 'button', class: 'btn', hidden: true }, 'עוד');
  let last = '';
  let dir = orderOf('log');
  const url = () => `/v1/admin/log?limit=${PAGE}&order=${dir}` + (last ? `&${dir === 'asc' ? 'after' : 'before'}=${encodeURIComponent(last)}` : '');
  const load = async reset => {
    if (reset) last = '';
    const n = await api('GET', url());
    if (reset) box.replaceChildren(feed(n.log));
    else if (n.log.length) box.append(feed(n.log));
    if (n.log.length) last = n.log[n.log.length - 1].at;
    more.hidden = n.log.length < PAGE;
  };
  await load(true);
  const toggle = orderToggle('log', async d => { dir = d; box.replaceChildren(loadingView()); try { await load(true); } catch (e) { box.replaceChildren(h('div', { class: 'warn-box' }, e.message || String(e))); } });
  more.onclick = () => busy(more, () => load(false));
  return [h('div', { class: 'titlebar' }, h('h1', null, 'יומן פעולות'), toggle),
    h('p', { class: 'muted' }, 'כל מה שקרה במערכת: כניסות, עמדות, בקשות, תשלומים, ומה שעשו המנהלים.'), box, more];
}

// ------------------------------------------------------------------ הגדרות

const PAY_NAMES = { page: 'דף תשלום של חברת סליקה', paypal: 'PayPal', demo: 'שירות בדיקות' };

/**
 * הכרטיס "שירות התשלום": חיבור לחברת סליקה בלי לגעת בשרת — הכתובת של דף התשלום שלה, הכתובת שאליה היא שולחת אישור על כל תשלום,
 * ההודעה האחרונה שהתקבלה ממנה, ותשלום ניסיון. fields — מה שנשמר עם "שמירת השינויים" (ריק כששירות התשלום נקבע בהגדרות השרת)
 */
function payServiceCard(s, svc) {
  const fields = {};
  const txt = (key, label, ph, hint) => {
    const f = h('input', { class: 'field ltr', type: 'text', id: 'ps-' + key, value: s[key] || '', placeholder: ph || '', maxlength: '120', autocomplete: 'off', spellcheck: 'false', style: { textAlign: 'left' } });
    fields[key] = () => f.value.trim();
    return h('label', { class: 'lbl', for: 'ps-' + key }, label, f, hint ? h('span', { class: 'small muted', style: { fontWeight: 400 } }, hint) : null);
  };
  const state = svc.active ? h('span', { class: 'pill green', id: 'ps-state' }, 'מחובר · ' + (PAY_NAMES[svc.active] || svc.active)) : h('span', { class: 'pill orange', id: 'ps-state' }, 'עוד לא מחובר');
  const head = h('div', { class: 'row', style: { justifyContent: 'space-between', alignItems: 'baseline' } }, h('h2', null, 'שירות התשלום'), state);
  if (svc.fixed) {
    return { fields: {}, el: h('section', { class: 'card', id: 'paysvc-card' }, head,
      h('p', { class: 'muted' }, `שירות התשלום נקבע בהגדרות השרת (${PAY_NAMES[svc.fixed] || svc.fixed}). כדי לחבר מכאן דף תשלום של חברת סליקה — מוחקים בשרת את PAY_PROVIDER.`),
      svc.active ? null : h('div', { class: 'warn-box' }, 'השירות שנקבע בשרת עוד לא מוגדר עד הסוף — אי אפשר לשלם.')) };
  }
  // 1. דף התשלום
  const url = h('input', { class: 'field ltr', type: 'url', id: 'ps-url', value: s.payPageUrl || '', maxlength: '800', autocomplete: 'off', spellcheck: 'false', style: { textAlign: 'left' },
    placeholder: 'https://secure.example.co.il/pay?sum={amount}&order={id}&email={email}' });
  fields.payPageUrl = () => url.value.trim();
  const ph = [['{amount}', 'הסכום (60)'], ['{amount2}', 'הסכום עם אגורות (60.00)'], ['{agorot}', 'באגורות (6000)'], ['{id}', 'מזהה התשלום — חובה'], ['{email}', 'המייל של המשלם'], ['{name}', 'השם'], ['{title}', 'מה נקנה'], ['{return}', 'לאן חוזרים אחרי התשלום']];
  // 2. הכתובת לאישורים
  const keyBtn = h('button', { type: 'button', class: 'btn sm' + (svc.keySet ? '' : ' primary'), id: 'ps-key' }, svc.keySet ? 'כתובת חדשה (הישנה תפסיק לעבוד)' : 'יצירת כתובת לאישורי תשלום');
  keyBtn.onclick = async () => {
    if (svc.keySet && !await ask({ title: 'ליצור כתובת חדשה?', text: 'הכתובת הקודמת מפסיקה לעבוד מיד. עד שמעדכנים את החדשה אצל חברת הסליקה — תשלומים שיבוצעו לא יאושרו לבד.', ok: 'כתובת חדשה', danger: true })) return;
    busy(keyBtn, async () => {
      const k = await api('POST', '/v1/admin/pay/key', {});
      const d = h('dialog', { class: 'modal', 'aria-labelledby': 'pk-t' });
      const box = h('input', { class: 'field ltr', type: 'text', id: 'ps-key-url', readonly: true, value: k.url, style: { textAlign: 'left', fontSize: '13px' } });
      const copy = h('button', { type: 'button', class: 'btn primary' }, 'העתקה');
      copy.onclick = async () => { try { await navigator.clipboard.writeText(k.url); toast('הכתובת הועתקה'); } catch (e) { box.select(); toast('מסמנים ומעתיקים (Ctrl+C)'); } };
      const done = h('button', { type: 'button', class: 'btn' }, 'סיימתי');
      done.onclick = () => { d.close(); d.remove(); render(); };
      d.append(h('div', { class: 'in' }, h('h2', { id: 'pk-t' }, 'הכתובת לאישורי תשלום'),
        h('p', { class: 'muted', style: { lineHeight: '1.55' } }, 'מעתיקים ומדביקים אצל חברת הסליקה, בשדה שנקרא Notify URL / Callback URL / IPN / Webhook ("כתובת לעדכון שרת"). אליה היא שולחת הודעה על כל תשלום — וכך המאגר נפתח לבד.'),
        box, h('div', { class: 'warn-box' }, 'הכתובת מוצגת עכשיו פעם אחת, והיא סודית: מי שמחזיק בה יכול לאשר תשלומים. לא שולחים אותה לאף אחד חוץ מחברת הסליקה.'),
        h('div', { class: 'row', style: { justifyContent: 'flex-start' } }, copy, done)));
      d.addEventListener('cancel', e => { e.preventDefault(); done.onclick(); });
      document.body.append(d);
      d.showModal();
      box.select();
    });
  };
  const ret = h('span', { class: 'ltr', id: 'ps-return', style: { fontSize: '13px', fontWeight: 600, overflowWrap: 'anywhere' } }, svc.returnUrl);
  // 3. ההודעה האחרונה
  const L = svc.last;
  const lastText = !L ? 'עוד לא התקבלה אף הודעה מחברת הסליקה.'
    : L.ok ? (({ paid: `אושר תשלום של ${L.amount} ₪`, seats: `אושר תשלום של ${L.amount} ₪ (עמדות)`, refunded: 'התקבל החזר כספי', failed: 'התקבלה הודעה על עסקה שנכשלה',
      mismatch: `ההודעה התקבלה, אבל הסכום שבה (${L.amount === null ? 'אין סכום' : L.amount}) לא תואם — לא נפתח. בודקים את שם שדה הסכום ואת היחידה (שקלים / אגורות).`,
      same: 'הודעה חוזרת על תשלום שכבר טופל', state: 'הודעה שלא שינתה כלום', unknown: 'הודעה על תשלום שלא נמצא' })[L.result] || 'התקבלה הודעה')
      : L.why === 'key' ? 'נדחתה הודעה בלי המפתח הנכון — הכתובת אצל חברת הסליקה ישנה או חלקית.'
        : L.why === 'payment' ? 'נדחתה הודעה: לא נמצא בה מזהה של תשלום שלנו. בודקים ש-{id} נמצא בכתובת דף התשלום, ואת שם שדה המזהה.' : 'נדחתה הודעה שלא הצלחנו לקרוא.';
  const lastBox = h('div', { class: L && (!L.ok || L.result === 'mismatch') ? 'warn-box' : 'note', id: 'ps-last' }, h('b', null, 'הודעה אחרונה: '), L ? fmtWhen(L.at) + ' — ' : '', lastText,
    L && L.fields && L.fields.length ? h('div', { class: 'small ltr', style: { marginTop: '6px', textAlign: 'left', overflowWrap: 'anywhere' } }, 'fields: ' + L.fields.join(', ')) : null);
  // 4. תשלום ניסיון
  const tAmount = h('input', { class: 'field', type: 'number', id: 'ps-test-amount', min: '1', max: '20000', value: '1', style: { width: '110px' }, 'aria-label': 'סכום הניסיון (₪)' });
  const tBtn = h('button', { type: 'button', class: 'btn sm', id: 'ps-test', disabled: !svc.active }, 'תשלום ניסיון');
  tBtn.onclick = () => busy(tBtn, async () => {
    const r = await api('POST', '/v1/pay/start', { kind: 'test', amount: +tAmount.value });
    window.open(r.url, '_blank', 'noopener');
    toast('דף התשלום נפתח בלשונית חדשה. אחרי התשלום חוזרים לכאן — "הודעה אחרונה" מתעדכנת.');
  });
  const unit = h('select', { class: 'field', id: 'ps-unit', 'aria-label': 'הסכום בהודעה' }, h('option', { value: 'ils', selected: s.payAmountUnit !== 'agorot' }, 'שקלים (60)'), h('option', { value: 'agorot', selected: s.payAmountUnit === 'agorot' }, 'אגורות (6000)'));
  fields.payAmountUnit = () => unit.value;
  const step = (n, title, ...kids) => h('div', { class: 'stack', style: { gap: '8px' } }, h('div', { class: 'row', style: { gap: '10px' } }, h('span', { class: 'pill blue' }, String(n)), h('h3', null, title)), ...kids);
  const el = h('section', { class: 'card', id: 'paysvc-card' }, head,
    h('p', { class: 'muted', style: { lineHeight: '1.55' } }, 'מתחברים לכל חברת סליקה שנותנת דף תשלום ושולחת אישור על כל תשלום (Tranzila, Cardcom, PayPlus, Grow ועוד). הסכום נקבע כאן למעלה; חברת הסליקה גובה, ומודיעה לנו — והמאגר נפתח לבד. פרטי הכרטיס לא עוברים דרכנו.'),
    svc.missing.length ? h('div', { class: 'note', id: 'ps-missing' }, 'כדי שאפשר יהיה לשלם חסר: ' + svc.missing.join(' · ') + '.') : null,
    step(1, 'הכתובת של דף התשלום', h('label', { class: 'lbl', for: 'ps-url' }, h('span', { class: 'sr' }, 'כתובת דף התשלום'), url),
      h('span', { class: 'small muted' }, 'מקבלים אותה מחברת הסליקה, וכותבים בתוכה איפה נכנסים הסכום והמזהה:'),
      h('div', { class: 'chips' }, ph.map(([k, t]) => h('span', { class: 'chip', title: t }, h('span', { class: 'ltr', style: { fontWeight: 700 } }, k), ' ', t)))),
    step(2, 'הכתובת שאליה חברת הסליקה שולחת את האישור', h('div', { class: 'row wrap', style: { gap: '10px' } }, keyBtn,
        svc.keySet ? h('span', { class: 'small muted' }, 'נוצרה ' + fmtWhen(svc.keyAt) + ' — הכתובת עצמה לא נשמרת אצלנו; אם אבדה, יוצרים חדשה.') : h('span', { class: 'small muted' }, 'נוצרת בלחיצה, ומוצגת פעם אחת.')),
      h('div', { class: 'small muted' }, 'כתובת החזרה אחרי תשלום (אם מבקשים "Success URL"): ', ret)),
    step(3, 'האם זה עובד', lastBox, h('div', { class: 'row wrap', style: { gap: '10px' } }, tAmount, h('span', { class: 'small muted' }, '₪'), tBtn,
      h('span', { class: 'small muted' }, svc.active ? 'משלמים סכום קטן באמת, ורואים כאן שהאישור הגיע. לא פותח שום דבר לאף אחד.' : 'אפשרי אחרי ששני הצעדים הראשונים מוכנים ונשמרו.'))),
    h('details', { id: 'ps-advanced', open: !!(s.payFieldId || s.payFieldAmount || s.payFieldStatus || s.payAmountUnit === 'agorot') }, h('summary', { style: { cursor: 'pointer', fontWeight: 600 } }, 'מתקדם: שמות השדות בהודעת האישור'),
      h('p', { class: 'small muted' }, 'בדרך כלל לא צריך: המזהה והסכום מזוהים לבד. ממלאים רק אם "הודעה אחרונה" אומרת שמשהו לא נמצא — לפי שמות השדות שמופיעים שם (אפשר נתיב עם נקודות: data.sum).'),
      h('div', { class: 'form3' }, txt('payFieldId', 'שדה המזהה שלנו', 'order'), txt('payFieldAmount', 'שדה הסכום', 'sum'), h('label', { class: 'lbl', for: 'ps-unit' }, 'הסכום מגיע ב', unit)),
      h('div', { class: 'form3' }, txt('payFieldStatus', 'שדה הסטטוס (לא חובה)', 'Response', 'בלי שדה סטטוס — כל הודעה נחשבת "שולם".'), txt('payOkValues', 'הערכים שאומרים "שולם"', '000, approved', 'מופרדים בפסיק.'),
        txt('payRefundValues', 'הערכים שאומרים "הוחזר" (לא חובה)', 'refund'))));
  return { fields, el };
}

async function settingsView() {
  const [r, svc] = await Promise.all([api('GET', '/v1/admin/settings'), api('GET', '/v1/admin/pay/service')]);
  settingsCache = r.settings;
  const s = r.settings;
  const paySvc = payServiceCard(s, svc);
  const num = (id, label, v, min, max) => {
    const f = h('input', { class: 'field', type: 'number', id: 's-' + id, value: String(v), min: String(min), max: String(max) });
    f.dataset.key = id;
    return h('label', { class: 'lbl', for: 's-' + id }, label, f);
  };
  const gem = h('input', { type: 'checkbox', role: 'switch', id: 's-gem', checked: s.requireLoginForGemini });
  const gemLabel = h('span', null, s.requireLoginForGemini ? 'דולק' : 'כבוי');
  gem.addEventListener('change', () => { gemLabel.textContent = gem.checked ? 'דולק' : 'כבוי'; });
  const until = h('input', { class: 'field', type: 'date', id: 's-until', value: s.accessUntil });
  const mailOn = h('input', { type: 'checkbox', role: 'switch', id: 's-mail', checked: s.alertEmail !== false });
  const mailLabel = h('span', null, s.alertEmail !== false ? 'דולק' : 'כבוי');
  mailOn.addEventListener('change', () => { mailLabel.textContent = mailOn.checked ? 'דולק' : 'כבוי'; });
  // תשלום — ארבעה מתגים (כולם כבויים כברירת מחדל): תלמידים / מורים × "בהרשמה" (רק חדשים) / "לכולם" (גם חשבונות קיימים)
  const sw = (id, on) => {
    const box = h('input', { type: 'checkbox', role: 'switch', id, checked: !!on });
    const label = h('span', null, on ? 'דולק' : 'כבוי');
    box.addEventListener('change', () => { label.textContent = box.checked ? 'דולק' : 'כבוי'; payHint(); });
    return { box, el: h('label', { class: 'switch', for: id }, h('span', { class: 'sr' }, id), box, h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { class: 'knob' })), label) };
  };
  const stNew = sw('s-pay-st-new', s.studentsPayNew), stAll = sw('s-pay-st-all', s.studentsFree === false);
  const tNew = sw('s-pay-t-new', s.teachersPayNew), tAll = sw('s-pay-t-all', s.teachersPayAll);
  const payNote = h('textarea', { class: 'field', id: 's-pay-note', rows: '2', maxlength: '300', placeholder: 'למשל: ביטול עסקה בתוך 14 יום — בפנייה למייל…', style: { height: 'auto', paddingTop: '8px' } });
  payNote.value = s.payNote || '';
  const payHintBox = h('div', { class: 'note', id: 'pay-hint' });
  const since = (on, at) => (on && at ? h('span', { class: 'small muted' }, 'דולק מאז ' + fmtWhen(at)) : null);
  function payHint() {
    const lines = [];
    if (stAll.box.checked) lines.push('תלמידים: כל תלמיד בלי תשלום / הענקה יקבל את מסך התשלום בבדיקה הבאה של המחשב שלו.');
    else if (stNew.box.checked) lines.push('תלמידים: רק מי שנרשם מעכשיו משלם. מי שכבר רשום — ממשיך בחינם.');
    if (tAll.box.checked) lines.push('מורים: כל מורה בלי תשלום / הענקה — והמחשבים שלו — נסגרים עד התשלום.');
    else if (tNew.box.checked) lines.push('מורים: רק מורה שיוגדר מעכשיו משלם. מורים קיימים והמחשבים שלהם — ממשיכים בחינם.');
    payHintBox.replaceChildren(lines.length ? lines.join(' ') : 'הכול כבוי: כל המורים, התלמידים ומחשבי המעבדה פתוחים בלי תשלום — כמו היום.');
    payHintBox.className = lines.length ? 'warn-box' : 'note';
  }
  const am = r.alertMail || {};
  // מרכז הבקרה: פתוח לכולם, או רק לגרסה עם מרכז הבקרה + חשבונות הבדיקה
  const ccOn = h('input', { type: 'checkbox', role: 'switch', id: 's-classroom', checked: !!s.classroomOpen });
  const ccLabel = h('span', null, s.classroomOpen ? 'פתוח לכולם' : 'כבוי');
  ccOn.addEventListener('change', () => { ccLabel.textContent = ccOn.checked ? 'פתוח לכולם' : 'כבוי'; });
  const testers = h('textarea', { class: 'field ltr', id: 's-testers', rows: '3', placeholder: 'teacher@school.org.il', style: { textAlign: 'left', height: 'auto', paddingTop: '8px' } });
  testers.value = (s.classroomTesters || []).join('\n');
  const form = h('div', { class: 'stack', style: { gap: '18px', maxWidth: '900px' } },
    h('section', { class: 'card' },
      h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '16px' } },
        h('div', { class: 'grow stack', style: { gap: '6px' } }, h('h2', null, 'שליחת תרגיל ל-Gemini — רק למחוברים'),
          h('p', { class: 'muted', style: { lineHeight: '1.55' } }, 'כשהמתג דולק, רק מורה ותלמיד ששילם (מחוברים עם Google) יכולים לשלוח תרגיל ולקבל הצעה לפתרון. כשהוא כבוי — כל מי שמותקן אצלו DSViz. עמדת מחשב בכיתה לא שולחת לעולם — בעמדה עובדים רק על תרגילים ממאגר השאלות.')),
        h('label', { class: 'switch', for: 's-gem' }, h('span', { class: 'sr' }, 'רק למחוברים'), gem, h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { class: 'knob' })), gemLabel)),
      h('div', { class: 'warn-box' }, 'מדליקים רק אחרי שכל המחשבים עודכנו לגרסה עם ההתחברות — מחשב עם גרסה ישנה יקבל ״צריך להתחבר / לעדכן את DSViz״.'),
      h('div', { class: 'form3' }, num('monthlyPerSeat', 'שליחות בחודש למורה — לכל עמדה שלו (העמדות עצמן לא שולחות)', s.monthlyPerSeat, 0, 1000), num('monthlyStudent', 'שליחות בחודש — תלמיד רשום', s.monthlyStudent, 0, 5000))),
    h('section', { class: 'card' },
      h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '16px' } },
        h('div', { class: 'grow stack', style: { gap: '6px' } }, h('h2', null, 'התראות כשמצטרפים'),
          h('p', { class: 'muted', style: { lineHeight: '1.55' } }, 'תלמיד חדש, מורה שנכנס בפעם הראשונה, בקשה להרשאת מורה ותשלום — מופיעים בפעמון למעלה עם עיגול אדום, ',
            'ובמייל', am.to ? [' ל-', h('span', { class: 'ltr', style: { fontWeight: 600 } }, am.to)] : '', '.')),
        h('label', { class: 'switch', for: 's-mail' }, h('span', { class: 'sr' }, 'התראות במייל'), mailOn, h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { class: 'knob' })), mailLabel)),
      am.ready ? null : h('div', { class: 'warn-box' }, 'שליחת המייל עוד לא מוגדרת בשרת (RESEND_API_KEY). עד אז ההתראות מופיעות רק בפעמון.')),
    h('section', { class: 'card', id: 'pay-card' },
      h('div', { class: 'stack', style: { gap: '6px' } }, h('h2', null, 'תשלום'),
        h('p', { class: 'muted', style: { lineHeight: '1.55' } }, 'שני מצבים, לתלמידים ולמורים בנפרד. ', h('b', null, 'תשלום בהרשמה'), ' — רק מי שנרשם אחרי שהמתג הודלק משלם; מי שכבר רשום ממשיך בחינם. ',
          h('b', null, 'מצב תשלום לכולם'), ' — גם חשבונות קיימים: בפתיחה הבאה של המאגר קופץ מסך התשלום, ואחרי התשלום הכול נפתח שוב. מי ששילם או קיבל הענקה — פתוח תמיד.')),
      h('div', { class: 'paygrid' },
        h('span', { class: 'hd' }, ''), h('span', { class: 'hd' }, 'סכום התשלום (₪)'), h('span', { class: 'hd' }, 'תשלום בהרשמה (רק חדשים)'), h('span', { class: 'hd' }, 'מצב תשלום לכולם'),
        h('span', { class: 'who row' }, icon(ICONS.user, 18), 'תלמידים'), num('price', h('span', { class: 'sr' }, 'מחיר לתלמיד (₪)'), s.price, 0, 5000),
        h('div', { class: 'cell' }, stNew.el, since(s.studentsPayNew, s.studentsPayNewFrom)), h('div', { class: 'cell' }, stAll.el),
        h('span', { class: 'who row' }, icon(ICONS.cap, 18), 'מורים'), num('teacherPrice', h('span', { class: 'sr' }, 'מחיר למורה (₪)'), s.teacherPrice || 0, 0, 20000),
        h('div', { class: 'cell' }, tNew.el, since(s.teachersPayNew, s.teachersPayNewFrom)), h('div', { class: 'cell' }, tAll.el)),
      payHintBox,
      h('div', { class: 'form3' },
        h('label', { class: 'lbl', for: 's-until' }, 'תשלום פותח עד', until),
        h('div', { class: 'lbl' }, 'שירות התשלום', h('span', { class: 'field', id: 'pay-provider', style: { display: 'flex', alignItems: 'center', background: 'var(--bg)', borderColor: 'var(--bg)', fontWeight: 600, color: 'var(--muted)' } }, PAY_NAMES[r.provider] || r.provider || 'עוד לא מחובר')),
        h('p', { class: 'small muted', style: { alignSelf: 'end' } }, 'מורה שלא שילם: גם מחשבי המעבדה שלו ועמדת הניהול סגורים. הענקה ידנית (פטור) — בדף של המורה / ברשימת התלמידים.')),
      h('label', { class: 'lbl', for: 's-pay-note' }, 'שורה בדף התשלום ובחלון בתוכנה (תנאי ביטול, פרטי העסק) — לא חובה', payNote),
      r.provider ? null : h('div', { class: 'warn-box' }, 'שירות התשלום עוד לא מחובר (הכרטיס הבא: "שירות התשלום") — עד אז אף אחד לא יוכל לשלם, רק הענקה ידנית. לא מדליקים מצב תשלום לפני שמחברים.')),
    paySvc.el,
    h('section', { class: 'card', id: 'classroom-card' },
      h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '16px' } },
        h('div', { class: 'grow stack', style: { gap: '6px' } }, h('h2', null, 'מרכז הבקרה — עמדת הניהול, תלמידים, הגשות וציונים'),
          h('p', { class: 'muted', style: { lineHeight: '1.55' } }, 'כבוי: מרכז הבקרה עובד רק בגרסה עם מרכז הבקרה (התקנת הבדיקה), ולחשבונות הבדיקה שלמטה. כל השאר — בגרסה הרגילה — רואים הכול כמו קודם: בלי הרשמת תלמידים, בלי "המורה שלי" ובלי עמדת הניהול החדשה. ',
            'פתוח לכולם: מדליקים כשהגרסה עם מרכז הבקרה יוצאת לכולם.')),
        h('label', { class: 'switch', for: 's-classroom' }, h('span', { class: 'sr' }, 'מרכז הבקרה פתוח לכולם'), ccOn, h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { class: 'knob' })), ccLabel)),
      h('label', { class: 'lbl', for: 's-testers' }, 'חשבונות בדיקה (מייל בכל שורה) — רואים את מרכז הבקרה בדפדפן גם כשהוא כבוי', testers),
      h('p', { class: 'small muted' }, 'מורה או תלמיד שהתוסף שלהם הוא הגרסה עם מרכז הבקרה נכנסים לבד — לא צריך להוסיף אותם כאן.')),
    h('section', { class: 'card' }, h('h2', null, 'עמדת הניהול של המורה'),
      h('div', { class: 'form2' }, num('teacherReleases', 'כמה עמדות המורה משחרר לבד בחודש (מעבר לזה — בקשה להנהלה)', s.teacherReleases, 0, 100),
        h('p', { class: 'small muted' }, 'הגשות מעמדת מחשב נשמרות רק לאותו יום ונמחקות לבד בחצות.'))),
    h('section', { class: 'card' }, h('h2', null, 'חבילות עמדות למורים'),
      h('p', { class: 'small muted' }, 'המורה קונה חבילה בלוח שלו, והעמדות מתווספות לו מיד אחרי שהתשלום מאושר. מחיר 0 — החבילה לא מוצגת.'),
      h('div', { class: 'form3' }, (s.packages || []).map((p, i) => h('div', { class: 'stack', style: { gap: '8px', background: 'var(--bg)', borderRadius: '12px', padding: '12px' } },
        h('label', { class: 'lbl', for: 'pk-s' + i }, 'עמדות', h('input', { class: 'field', type: 'number', min: '1', max: '500', id: 'pk-s' + i, value: String(p.seats), 'data-pk': i, 'data-f': 'seats' })),
        h('label', { class: 'lbl', for: 'pk-p' + i }, 'מחיר (₪)', h('input', { class: 'field', type: 'number', min: '0', max: '20000', id: 'pk-p' + i, value: String(p.price), 'data-pk': i, 'data-f': 'price' })))))),
    h('section', { class: 'card' }, h('h2', null, 'עמדות ומחשבים'),
      h('div', { class: 'form2' }, num('defaultSeats', 'עמדות חינם למורה חדש', s.defaultSeats, 0, 2000), num('offlineDays', 'ימים בלי אינטרנט (0 = בלי הגבלה)', s.offlineDays, 0, 365),
        num('studentDevices', 'מחשבים לכל תלמיד', s.studentDevices, 1, 20), num('teacherDevices', 'מחשבים לכל מורה', s.teacherDevices, 1, 50))),
    h('section', { class: 'card' }, h('h2', null, 'מנהלים'),
      h('div', { class: 'stack' }, r.admins.map((a, i) => h('div', { class: 'row' }, h('span', { class: 'ltr', style: { fontWeight: 600 } }, a), i === 0 ? h('span', { class: 'pill blue' }, 'מנהל ראשי') : null))),
      h('p', { class: 'small muted' }, 'רשימת המנהלים נקבעת בהגדרות השרת (ADMIN_EMAILS), כדי שאף אחד לא יוכל להוסיף את עצמו מכאן.'),
      r.passKey ? null : h('div', { class: 'warn-box' }, 'חסר מפתח החתימה (PASS_KEY) בשרת — בלי זה המאגר לא נפתח בלי אינטרנט.')));
  const save = h('button', { type: 'button', class: 'btn primary lg' }, 'שמירת השינויים');
  save.onclick = () => busy(save, async () => {
    const body = { requireLoginForGemini: gem.checked, accessUntil: until.value, alertEmail: mailOn.checked, studentsFree: !stAll.box.checked,
      studentsPayNew: stNew.box.checked, teachersPayAll: tAll.box.checked, teachersPayNew: tNew.box.checked, payNote: payNote.value,
      classroomOpen: ccOn.checked, classroomTesters: testers.value };
    if (ccOn.checked && !s.classroomOpen && !await ask({ title: 'לפתוח את מרכז הבקרה לכולם?', text: 'מעכשיו כל המורים רואים את עמדת הניהול החדשה, ותלמיד שנכנס עם Google — גם מגרסה רגילה — ממלא שם מלא וטלפון ונכנס בחינם.', ok: 'פתיחה לכולם' })) return;
    for (const f of form.querySelectorAll('input[data-key]')) body[f.dataset.key] = +f.value;
    for (const [k, get] of Object.entries(paySvc.fields)) body[k] = get();   // שירות התשלום: כתובת הדף ושמות השדות
    // מדליקים מתג תשלום: קודם רואים כמה חשבונות ייסגרו ומה חסר כדי שאפשר יהיה לשלם — ורק אז מאשרים
    const turnOn = { stAll: stAll.box.checked && s.studentsFree !== false, stNew: stNew.box.checked && !s.studentsPayNew, tAll: tAll.box.checked && !s.teachersPayAll, tNew: tNew.box.checked && !s.teachersPayNew };
    if (Object.values(turnOn).some(Boolean)) {
      const im = await api('GET', '/v1/admin/pay/impact');
      const what = [], miss = [];
      if (turnOn.stAll) what.push(`תלמידים — לכולם: ${im.students.wouldLock} תלמידים יקבלו את מסך התשלום (${im.students.paid} כבר שילמו / קיבלו הענקה ונשארים פתוחים).`);
      if (turnOn.stNew) what.push('תלמידים — בהרשמה: רק תלמידים שיירשמו מעכשיו. אף תלמיד קיים לא נסגר.');
      if (turnOn.tAll) what.push(`מורים — לכולם: ${im.teachers.wouldLock} מורים ו-${im.teachers.stationsWouldLock} מחשבי מעבדה שלהם ייסגרו עד התשלום (${im.teachers.paid} כבר שילמו / קיבלו הענקה).`);
      if (turnOn.tNew) what.push('מורים — בהרשמה: רק מורים שיוגדרו מעכשיו. אף מורה קיים לא נסגר.');
      const stWants = turnOn.stAll || turnOn.stNew, tWants = turnOn.tAll || turnOn.tNew;
      if (!im.ready.provider) miss.push('שירות התשלום לא מחובר');
      if (stWants && !(+body.price > 0)) miss.push('לא נקבע מחיר לתלמידים');
      if (tWants && !(+body.teacherPrice > 0)) miss.push('לא נקבע מחיר למורים');
      if (!(body.accessUntil >= new Date().toISOString().slice(0, 10))) miss.push('התאריך "תשלום פותח עד" כבר עבר');
      const text = what.join('\n') + (miss.length ? '\n\nשימו לב — כרגע אי אפשר לשלם: ' + miss.join(' · ') + '. מי שייסגר לא יוכל להיפתח (רק בהענקה ידנית).' : '\n\nההודעה מופיעה אצל כל אחד בפתיחה הבאה של המאגר כשהמחשב מחובר לאינטרנט.');
      if (!await ask({ title: miss.length ? 'להדליק תשלום — בלי אפשרות לשלם?' : 'להדליק את התשלום?', text, ok: miss.length ? 'הדלקה בכל זאת' : 'הדלקה', danger: true })) return;
    }
    body.packages = (s.packages || []).map((p, i) => ({ seats: +form.querySelector(`[data-pk="${i}"][data-f="seats"]`).value, price: +form.querySelector(`[data-pk="${i}"][data-f="price"]`).value }));
    if (gem.checked && !s.requireLoginForGemini && !await ask({ title: 'להדליק "רק למחוברים"?', text: 'מעכשיו מי שלא מחובר (או שהגרסה אצלו ישנה) לא יוכל לשלוח תרגיל ל-Gemini.', ok: 'הדלקה' })) return;
    await api('POST', '/v1/admin/settings', body);
    toast('נשמר — נכנס לתוקף תוך דקה');
    render();
  });
  payHint();
  return [h('h1', null, 'הגדרות'), form, h('div', { class: 'row' }, save, h('span', { class: 'small muted' }, 'שינוי נכנס לתוקף תוך דקה.'))];
}

// ------------------------------------------------------------------ הודעה לכולם: ווטסאפ ומייל למורים ולתלמידים

const BC_AUD = [['teachers', 'מורים פעילים'], ['students', 'כל התלמידים'], ['independent', 'תלמידים עצמאיים'], ['ofTeacher', 'תלמידים של מורה…'], ['all', 'מורים ותלמידים']];
const BC_KEY = 'dsviz.admin.broadcast';
const bcState = (() => { try { return Object.assign({ aud: 'teachers', teacher: '', subject: '', text: 'שלום {{שם}},\n\n' }, JSON.parse(localStorage.getItem(BC_KEY) || '{}')); } catch (e) { return { aud: 'teachers', teacher: '', subject: '', text: 'שלום {{שם}},\n\n' }; } })();
const bcOff = new Set();   // מי שהורד מהרשימה (לביקור הזה)
function bcSave() { try { localStorage.setItem(BC_KEY, JSON.stringify({ aud: bcState.aud, teacher: bcState.teacher, subject: bcState.subject, text: bcState.text })); } catch (e) { /* רק לביקור הזה */ } }
const bcFirst = n => String(n || '').trim().split(/\s+/)[0] || '';
/** {{שם}} → השם הפרטי; בלי שם — נמחק עם הרווח שלפניו ("שלום {{שם}}," → "שלום,") */
const bcFill = (text, name) => String(text || '').replace(/[ \t]*\{\{\s*שם\s*\}\}/g, m => (bcFirst(name) ? m.replace(/\{\{\s*שם\s*\}\}/, bcFirst(name)) : ''));
const bcIntl = p => { const d = String(p || '').replace(/\D/g, ''); return /^05\d{8}$/.test(d) ? '972' + d.slice(1) : /^9725\d{8}$/.test(d) ? d : ''; };
const bcShowPhone = p => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? d.slice(0, 3) + '-' + d.slice(3) : p; };
function bcHash(s) { let x = 5381; for (const c of String(s)) x = ((x * 33) ^ c.codePointAt(0)) >>> 0; return x.toString(36); }
/** למי כבר נפתח ווטסאפ עם ההודעה הזו (נזכר בדפדפן הזה, לפי תוכן ההודעה) */
function bcSent(text) {
  const key = 'dsviz.admin.wa.' + bcHash(text);
  let set;
  try { set = new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch (e) { set = new Set(); }
  return { has: p => set.has(p), add: p => { set.add(p); try { localStorage.setItem(key, JSON.stringify([...set])); } catch (e) { /* */ } }, clear: () => { set.clear(); try { localStorage.removeItem(key); } catch (e) { /* */ } }, size: () => set.size };
}
async function bcCopy(text, what) {
  try { await navigator.clipboard.writeText(text); toast(what + ' הועתקו'); } catch (e) {
    const ta = h('textarea', { style: { position: 'fixed', top: '-1000px' } }); ta.value = text; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); toast(what + ' הועתקו'); } catch (e2) { toast('לא הצלחתי להעתיק', true); } ta.remove();
  }
}
function bcDownload(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** כל הנמענים לפי הבחירה: { key, email, name, role, phone }. מורה שהוא גם תלמיד — פעם אחת, כמורה. תלמיד חסום — לא נכלל */
function bcPeople(aud, teacher) {
  const t = (cache.teachers || []).filter(x => x.active).map(x => ({ email: x.email, name: x.name, role: 'מורה', phone: x.phone || '' }));
  const tEmails = new Set(t.map(x => x.email));
  const st = (cache.students || []).filter(x => !x.blocked && !tEmails.has(x.email));
  const sRow = x => ({ email: x.email, name: x.name || x.googleName || '', role: x.teacher ? 'תלמיד · ' + (x.teacherName || x.teacher) : 'תלמיד עצמאי', phone: x.phone || '' });
  const list = aud === 'teachers' ? t : aud === 'students' ? st.map(sRow) : aud === 'independent' ? st.filter(x => !x.teacher).map(sRow)
    : aud === 'ofTeacher' ? st.filter(x => x.teacher && x.teacher === teacher).map(sRow) : t.concat(st.map(sRow));
  return list.map(x => Object.assign(x, { key: x.email }));
}

async function broadcastView() {
  const [tr, sr, br] = await Promise.all([
    api('GET', '/v1/admin/teachers'), api('GET', '/v1/admin/students'), api('GET', '/v1/admin/broadcast').catch(() => ({ mail: {} })),
  ]);
  cache.teachers = tr.teachers; cache.students = sr.students;
  const mail = br.mail || {};
  const audSel = h('select', { class: 'field', id: 'bc-aud', 'aria-label': 'למי שולחים' }, BC_AUD.map(([v, l]) => h('option', { value: v, selected: bcState.aud === v }, l)));
  const teachersWithKids = cache.teachers.filter(t => cache.students.some(s => s.teacher === t.email && !s.blocked));
  const tSel = h('select', { class: 'field', id: 'bc-teacher', 'aria-label': 'המורה' }, h('option', { value: '' }, 'בוחרים מורה'),
    teachersWithKids.map(t => h('option', { value: t.email, selected: bcState.teacher === t.email }, (t.name || t.email) + ' · ' + cache.students.filter(s => s.teacher === t.email && !s.blocked).length)));
  const text = h('textarea', { class: 'field', id: 'bc-text', rows: '7', style: { height: 'auto', paddingTop: '10px', lineHeight: '1.6', resize: 'vertical' } });
  text.value = bcState.text;
  const subject = h('input', { class: 'field', id: 'bc-subject', placeholder: 'למשל: עדכון חשוב מ-DSViz', value: bcState.subject, maxlength: '150' });
  const counts = h('div', { class: 'row wrap', id: 'bc-counts', style: { gap: '8px' } });
  const listBox = h('div', { id: 'bc-list' });
  const waBox = h('div', { class: 'stack', id: 'bc-wa', style: { gap: '10px' } });
  const mailBox = h('div', { class: 'stack', id: 'bc-mail', style: { gap: '10px' } });

  const people = () => bcPeople(bcState.aud, bcState.teacher);
  const chosen = () => people().filter(p => !bcOff.has(p.key));

  function draw() {
    tSel.parentElement.hidden = bcState.aud !== 'ofTeacher';
    const all = people(), on = chosen();
    const withPhone = on.filter(p => bcIntl(p.phone)), withMail = on.filter(p => p.email);
    const sent = bcSent(text.value);
    counts.replaceChildren(...[
      h('span', { class: 'pill blue' }, `${on.length} נמענים`),
      h('span', { class: 'pill green' }, `${withPhone.length} עם טלפון`),
      on.length - withPhone.length ? h('span', { class: 'pill gray' }, `${on.length - withPhone.length} בלי טלפון`) : null,
      h('span', { class: 'pill purple' }, `${withMail.length} עם מייל`),
      all.length !== on.length ? h('span', { class: 'small muted' }, `(${all.length - on.length} הורדו מהרשימה)`) : null].filter(Boolean));
    // הרשימה
    const allBox = h('input', { type: 'checkbox', 'aria-label': 'כולם', checked: all.length > 0 && on.length === all.length });
    allBox.onchange = () => { all.forEach(p => (allBox.checked ? bcOff.delete(p.key) : bcOff.add(p.key))); draw(); };
    listBox.replaceChildren(all.length ? h('div', { class: 'tablewrap', style: { maxHeight: '420px', overflowY: 'auto' } }, h('table', { class: 't cards' },
      h('thead', null, h('tr', null, h('th', { style: { width: '36px' } }, allBox), ['שם', 'טלפון', 'מייל', 'ווטסאפ'].map(x => h('th', null, x)))),
      h('tbody', null, all.map(p => {
        const box = h('input', { type: 'checkbox', 'aria-label': 'לשלוח ל' + (p.name || p.email), checked: !bcOff.has(p.key) });
        box.onchange = () => { box.checked ? bcOff.delete(p.key) : bcOff.add(p.key); draw(); };
        const intl = bcIntl(p.phone);
        const done = intl && sent.has(intl);
        return h('tr', { class: bcOff.has(p.key) ? 'off' : '', 'data-email': p.email, style: bcOff.has(p.key) ? { opacity: '.5' } : null },
          td('', null, box),
          td('', { class: 'main' }, h('div', { class: 'cellname' }, h('b', null, p.name || '—'), h('span', { class: 'small muted' }, p.role))),
          td('טלפון', { class: intl ? 'ltr' : 'empty' }, intl ? bcShowPhone(p.phone) : '—'),
          td('מייל', { class: 'ltr small' }, p.email),
          td('ווטסאפ', null, intl && !bcOff.has(p.key) ? h('a', { class: 'btn sm' + (done ? '' : ' primary'), href: waLink(p), target: '_blank', rel: 'noopener', 'data-wa': intl, onclick: () => { sent.add(intl); setTimeout(draw, 300); } }, done ? 'נפתח ✓' : 'שליחה') : h('span', { class: 'muted' }, '—')));
      })))) : h('div', { class: 'empty' }, bcState.aud === 'ofTeacher' && !bcState.teacher ? 'בוחרים מורה למעלה.' : 'אין נמענים בקבוצה הזו.'));
    // ווטסאפ
    const left = withPhone.filter(p => !sent.has(bcIntl(p.phone)));
    const next = h('a', { class: 'btn primary', id: 'bc-wa-next', target: '_blank', rel: 'noopener' }, icon(ICONS.msg, 18, '#fff'),
      left.length ? `פתיחת ווטסאפ לבא בתור — ${left[0].name || bcShowPhone(left[0].phone)} (${withPhone.length - left.length + 1} מתוך ${withPhone.length})` : 'נפתח לכולם ✓');
    if (left.length && text.value.trim()) { next.href = waLink(left[0]); next.onclick = () => { sent.add(bcIntl(left[0].phone)); setTimeout(draw, 300); }; } else next.setAttribute('aria-disabled', 'true');
    if (!left.length || !text.value.trim()) next.style.opacity = '.55';
    waBox.replaceChildren(
      h('p', { class: 'muted', style: { lineHeight: '1.55', margin: 0 } }, 'כל לחיצה פותחת את ווטסאפ (בטלפון או ב-WhatsApp Web) עם ההודעה כבר כתובה — רק לוחצים "שליחה" שם וחוזרים לכאן לבא בתור. {{שם}} מתחלף בשם הפרטי של כל אחד.'),
      h('div', { class: 'row wrap' }, next,
        sent.size() ? h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { sent.clear(); draw(); } }, 'להתחיל מחדש') : null),
      h('div', { class: 'row wrap' },
        h('button', { type: 'button', class: 'btn sm', id: 'bc-copy-phones', disabled: !withPhone.length, onclick: () => bcCopy(withPhone.map(p => String(p.phone).replace(/\D/g, '')).join('\n'), withPhone.length + ' מספרים') }, 'העתקת כל המספרים'),
        h('button', { type: 'button', class: 'btn sm', id: 'bc-vcf', disabled: !withPhone.length, onclick: () => bcDownload('dsviz-contacts.vcf', withPhone.map(vcard).join('\r\n'), 'text/vcard') }, 'הורדת אנשי קשר (לטלפון)')),
      h('p', { class: 'small muted', style: { margin: 0 } }, 'רשימת תפוצה בווטסאפ: מייבאים את אנשי הקשר לטלפון, ובווטסאפ ← "רשימת תפוצה חדשה". ההודעה תגיע רק למי ששמר את המספר שלכם אצלו. שליחה אוטומטית לכולם בלי ללחוץ אפשרית רק דרך WhatsApp Business API (בתשלום, עם תבניות מאושרות).'));
    // מייל
    const body = text.value.trim();
    const gmail = [];
    for (let i = 0; i < withMail.length; i += 50) gmail.push(withMail.slice(i, i + 50));
    const gUrl = grp => 'https://mail.google.com/mail/?' + new URLSearchParams({ view: 'cm', fs: '1', bcc: grp.map(p => p.email).join(','), su: bcFill(subject.value, ''), body: bcFill(body, '') }).toString();
    const send = h('button', { type: 'button', class: 'btn primary', id: 'bc-mail-send', disabled: !mail.domain || !withMail.length }, `שליחה מהשרת ל-${withMail.length}`);
    send.onclick = () => busy(send, () => bcMailAll(withMail));
    const test = h('button', { type: 'button', class: 'btn sm', id: 'bc-mail-test', disabled: !mail.key }, 'מייל ניסיון אליי');
    test.onclick = () => busy(test, async () => {
      if (!subject.value.trim() || !body) return toast('כותבים נושא ותוכן', true);
      await api('POST', '/v1/admin/broadcast/email', { subject: subject.value, body, test: true });
      toast('נשלח אל ' + user.email);
    });
    mailBox.replaceChildren(...[
      h('div', { class: 'row wrap' }, send, test),
      !mail.key ? h('div', { class: 'warn-box' }, 'שליחת מייל מהשרת עוד לא מוגדרת (RESEND_API_KEY).')
        : !mail.domain ? h('div', { class: 'warn-box' }, 'כדי לשלוח מהשרת לכולם צריך דומיין מאומת ב-Resend (ואז ALERT_FROM בהגדרות השרת עם כתובת בדומיין). עד אז — פותחים את Gmail עם כולם בעותק מוסתר (Bcc):')
          : h('p', { class: 'small muted', style: { margin: 0 } }, 'כל נמען מקבל מייל נפרד עם השם שלו, מ-', h('span', { class: 'ltr' }, mail.from || ''), '.'),
      h('div', { class: 'row wrap' }, gmail.map((g, i) => h('a', { class: 'btn sm', href: gUrl(g), target: '_blank', rel: 'noopener', 'data-gmail': i }, icon(ICONS.msg, 16),
        gmail.length > 1 ? `Gmail — קבוצה ${i + 1} (${g.length})` : `פתיחה ב-Gmail (${g.length} בעותק מוסתר)`)),
        h('button', { type: 'button', class: 'btn sm', id: 'bc-copy-mails', disabled: !withMail.length, onclick: () => bcCopy(withMail.map(p => p.email).join(', '), withMail.length + ' כתובות') }, 'העתקת כל המיילים')),
      gmail.length ? h('p', { class: 'small muted', style: { margin: 0 } }, 'ב-Gmail הנמענים לא רואים זה את זה, ו-{{שם}} נמחק (אותו מייל לכולם). עד 50 בכל מייל.') : null].filter(Boolean));
  }
  const waLink = p => 'https://wa.me/' + bcIntl(p.phone) + '?text=' + encodeURIComponent(bcFill(text.value.trim(), p.name));
  const vcard = p => ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + String(p.name || p.email).replace(/[\r\n,;]/g, ' ') + ' (DSViz)', 'TEL;TYPE=CELL:+' + bcIntl(p.phone), 'EMAIL:' + p.email, 'END:VCARD'].join('\r\n');

  async function bcMailAll(list) {
    const body = text.value.trim();
    if (!subject.value.trim() || !body) return toast('כותבים נושא ותוכן', true);
    if (!await ask({ title: `לשלוח מייל ל-${list.length} נמענים?`, text: 'כל אחד יקבל מייל נפרד עם השם שלו. אי אפשר לבטל אחרי השליחה.', ok: 'שליחה' })) return;
    let sent = 0;
    const skipped = [];
    for (let i = 0; i < list.length; i += 100) {
      const r = await api('POST', '/v1/admin/broadcast/email', { subject: subject.value, body, to: list.slice(i, i + 100).map(p => p.email) });
      sent += r.sent; skipped.push(...(r.skipped || []));
      toast(`נשלחו ${sent} מתוך ${list.length}`);
    }
    toast(`נשלח ל-${sent} נמענים` + (skipped.length ? ` · ${skipped.length} דולגו` : ''));
  }

  audSel.onchange = () => { bcState.aud = audSel.value; bcOff.clear(); bcSave(); draw(); };
  tSel.onchange = () => { bcState.teacher = tSel.value; bcOff.clear(); bcSave(); draw(); };
  let tm = 0;
  const typed = () => { bcState.text = text.value; bcState.subject = subject.value; bcSave(); clearTimeout(tm); tm = setTimeout(draw, 350); };
  text.addEventListener('input', typed); subject.addEventListener('input', typed);
  const view = [h('h1', null, 'הודעה לכולם'),
    h('div', { class: 'stack', style: { gap: '18px', maxWidth: '1000px' } },
      h('section', { class: 'card' }, h('h2', null, 'למי'),
        h('div', { class: 'form2' }, h('label', { class: 'lbl', for: 'bc-aud' }, 'קבוצה', audSel), h('label', { class: 'lbl', for: 'bc-teacher' }, 'המורה', tSel)),
        counts, listBox),
      h('section', { class: 'card' }, h('h2', null, 'ההודעה'),
        h('label', { class: 'lbl', for: 'bc-subject' }, 'נושא (למייל)', subject),
        h('label', { class: 'lbl', for: 'bc-text' }, 'תוכן — {{שם}} מתחלף בשם הפרטי של כל נמען', text)),
      h('section', { class: 'card' }, h('h2', null, 'ווטסאפ'), waBox),
      h('section', { class: 'card' }, h('h2', null, 'מייל'), mailBox))];
  draw();
  return view;
}

// ------------------------------------------------------------------ בדיקת מערכת

/** טקסט עם קישור (למשל הקישור ליצירת אינדקס ב-Firebase): רק כתובות https נהפכות לקישור */
function linkify(text) {
  const out = [];
  let last = 0;
  for (const m of String(text || '').matchAll(/https:\/\/[^\s)]+/g)) {
    out.push(text.slice(last, m.index), h('a', { href: m[0], target: '_blank', rel: 'noopener noreferrer' }, 'פתיחה'));
    last = m.index + m[0].length;
  }
  out.push(String(text || '').slice(last));
  return out;
}

/**
 * השרת בודק את עצמו מול Firebase / Google / Cloudflare (GET /v1/admin/selftest, שני חלקים): כתיבה וקריאה, טרנזקציות,
 * כל צורות השאילתה (אינדקסים), כללי האבטחה, מפתח החתימה, הגבלות הקצב, המייל והתשלום. לא משנה שום נתון אמיתי.
 */
async function checkView() {
  const list = h('div', { class: 'stack', id: 'check-list', style: { gap: '8px', maxWidth: '860px' } });
  const summary = h('div', { class: 'note', id: 'check-summary', role: 'status' }, 'בודק…');
  const run = h('button', { type: 'button', class: 'btn primary', id: 'check-run' }, 'בדיקה מחדש');
  const row = c => h('div', { class: 'chk ' + c.state, 'data-id': c.id, 'data-state': c.state },
    h('span', { class: 'mark', 'aria-hidden': 'true' }, c.state === 'ok' ? '✓' : c.state === 'warn' ? '!' : '✕'),
    h('div', { class: 'grow stack', style: { gap: '2px' } }, h('b', null, c.title), c.detail ? h('span', { class: 'd' }, linkify(c.detail)) : null));
  const go = async () => {
    const all = [];
    list.replaceChildren();
    summary.className = 'note';
    summary.textContent = 'בודק את השרת מול Firebase, Google ו-Cloudflare…';
    for (const part of [1, 2]) {
      try {
        all.push(...(await api('GET', '/v1/admin/selftest?part=' + part)).checks);
      } catch (e) {
        all.push({ id: 'part' + part, title: part === 1 ? 'החיבור לנתונים' : 'השאילתות של המערכת', state: 'fail', detail: e.message });
      }
      list.replaceChildren(...all.map(row));
    }
    const bad = all.filter(x => x.state === 'fail').length, notes = all.filter(x => x.state === 'warn').length;
    summary.textContent = bad ? (bad === 1 ? 'בדיקה אחת נכשלה' : `${bad} בדיקות נכשלו`) + ' — ההסבר ליד כל שורה אדומה.'
      : notes ? `הכול עובד. ${notes === 1 ? 'הערה אחת' : notes + ' הערות'} (לא חובה לטפל).` : 'הכול תקין.';
    summary.className = bad ? 'warn-box' : 'note ok';
    summary.dataset.done = bad ? 'fail' : 'ok';
  };
  run.onclick = () => busy(run, go);
  go();
  return [h('h1', null, 'בדיקת מערכת'),
    h('p', { class: 'muted', style: { maxWidth: '860px' } }, 'השרת בודק את עצמו מול Firebase, Google ו-Cloudflare: מה עובד, ומה חסר בהגדרות. הבדיקה לא משנה שום נתון של מורים ותלמידים. כדאי להריץ אותה אחרי כל עדכון של השרת.'),
    h('div', { class: 'row', style: { gap: '12px', flexWrap: 'wrap' } }, run, summary), list];
}

// ------------------------------------------------------------------ התחלה

async function main() {
  try { await boot(); } catch (e) { app.replaceChildren(h('div', { class: 'loading' }, 'הכניסה עוד לא פתוחה בשרת (ACCESS).')); return; }
  user = await currentUser();
  const signin = msg => {
    const b = h('button', { type: 'button', class: 'gbtn' }, googleLogo(), 'התחברות עם Google');
    b.onclick = () => busy(b, async () => { user = await googleSignIn(); start(); });
    app.replaceChildren(h('main', { class: 'center', style: { minHeight: '100vh' } }, h('div', { class: 'panel' },
      h('div', { class: 'logo dark', style: { width: '48px', height: '48px', borderRadius: '12px' } }, icon(ICONS.shield, 26, '#fff')),
      h('h1', null, 'מסוף ההנהלה'), h('p', { class: 'muted' }, msg || 'נכנסים עם חשבון Google של ההנהלה.'), b,
      user ? h('a', { href: '#', class: 'small', onclick: async e => { e.preventDefault(); await logoutWeb(); user = null; signin(); } }, 'כניסה עם חשבון אחר') : null)));
  };
  const start = async () => {
    try {
      await api('GET', '/v1/admin/settings').then(r => { settingsCache = r.settings; });
    } catch (e) {
      return signin(e.code === 'admin' ? `החשבון ${user.email} לא מוגדר כמנהל.` : e.message);
    }
    window.addEventListener('hashchange', render);
    render();
    watchAlerts();
  };
  if (!user) return signin();
  start();
}
main();
