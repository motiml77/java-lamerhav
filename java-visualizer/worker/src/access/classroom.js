// עמדת הניהול של המורה: כיתות, תלמידים שהצטרפו בקוד המורה, והגשות (מתלמיד מחובר ומעמדת מחשב).
//
// מי מחליט: רק השרת (Firestore סגור לכל מחשב). המורה נקבע תמיד בשרת — לפי הכרטיס של המגיש, לא לפי מה שהמחשב שולח.
//   • תלמיד — אחרי הכניסה עם Google בוחר: "תלמיד עצמאי" (mode=independent), או קוד מורה (mode=teacher, ‏members/{מורה~תלמיד}).
//             בינתיים בחינם (settings.studentsFree); המעבר לתשלום — מתג אחד בהנהלה, בלי שינוי בתוספים.
//   • הגשה   — "שלח תשובה" (וגם "סיימתי") מתלמיד משויך או מעמדת מחשב. בעמדה — "שם המגיש" חובה.
//             הגשה של תלמיד נשמרת עד שהמורה מוחק אותו / את הכיתה. הגשה מעמדה — עד שהמורה מוחק, ולכל המאוחר אחרי
//             עד חצות של אותו יום, שעון ישראל (expiresAt: מדיניות TTL ב-Firestore, ובנוסף נמחקת כשקוראים את הרשימה).
//   • כיתות  — של המורה בלבד; שינוי שם בכל זמן; מחיקה מוחקת את התלמידים שבה ואת כל ההגשות שלהם (בשלבים, עד 400 מסמכים בכל קריאה).
//   • שחרור עמדה — המורה לבד, עד settings.teacherReleases בחודש; מעבר לזה — בקשה להנהלה (כמו קודם).
//   • שיעורי בית — המורה בוחר 1–10 שאלות מהמאגר לכל התלמידים שלו או לכיתה אחת (לא לעמדות). נשמרים רק המזהים; מה הוגש לא נשמר
//             כאן: עמדת הניהול והתוסף מחברים את השאלות לתקציר של כל תלמיד (members.work, לפי b — מזהה השאלה במאגר). שאלה שהתלמיד
//             הגיש עוד לפני שיעורי הבית נחשבת כהוגשה. "באיחור" — הוגש אחרי סוף יום ההגשה (שעון ישראל). מחיקה של שיעורי בית לא
//             נוגעת בהגשות ובציונים; מחיקת כיתה מוחקת גם את שיעורי הבית שלה. עד HW_MAX בכל פעם למורה.
//
// המסמכים:
//   classes/{id}                 teacher, name, createdAt, updatedAt
//   members/{מורה~תלמיד}         teacher, student, name, picture, classId ('' = בלי כיתה), joinedAt, submits, lastSubmitAt, lastTitle,
//                                work{מזהה ההגשה: {t כותרת, b מזהה במאגר, p נושא, l רמה, at, r תוצאה, n, s נצפה, g ציון, gn, ga}} — תקציר התרגילים של התלמיד:
//                                ממנו עמדת הניהול מציגה "הגשות חדשות" ו"לפי תרגיל" בלי לקרוא את ההגשות עצמן
//   submissions/{id}             teacher, from (student / station), student | station, stationName, who, exercise{…}, lang, app, check{…},
//                                n, firstAt, createdAt, seenAt, size, fileCount, expiresAt (רק מעמדה — Timestamp, בשביל TTL),
//                                grade (0–100 או null), gradedAt, gradedN (מספר ההגשה שקיבלה את הציון) — רק להגשה של תלמיד
//   submissionFiles/{id}         teacher, files[{path, text}], main, expiresAt — הקוד עצמו, נקרא רק כשהמורה פותח הגשה
//   students/{email}             + mode, teacher, joinedAt; ההרשמה: fullName, phone, registeredAt (שם מלא וטלפון — פעם אחת, בדפדפן)
//   homework/{id}                teacher, classId ('' = כל התלמידים של המורה), items [מזהי שאלות במאגר, 1–10 — נבדקים מול העותק של המאגר
//                                שבשרת, bank-preview.json], title (לא חובה, עד 40 תווים; בלי — "שיעורי בית <d.M>" לפי createdAt),
//                                due ('' או YYYY-MM-DD — עד סוף היום, שעון ישראל), createdAt, updatedAt

import { Fail } from '../http.js';
import { db, timeId } from './firestore.js';
import { ASSETS } from './assets.gen.js';
import { sha256Hex, normalizeCode } from './crypto.js';
import { webUser, readJson, log, settings, resolveToken, badCodeLimit, phoneNorm, teacherUnpaid } from './index.js';
import { listen, notify } from './live.js';
import { WAIT } from './alerts.js';

const nowIso = () => new Date().toISOString();
const month = () => nowIso().slice(0, 7);
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
/** טקסט של קוד: שומרים ירידות שורה וטאבים, מורידים רק תווי בקרה אחרים */
const codeText = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, n);
const memberId = (teacher, student) => teacher + '~' + student;
const CHUNK = 400;                 // כמה מסמכים מוחקים בקריאה אחת (מחיקת כיתה / תלמיד) — הדף ממשיך לקרוא עד done
const MAX_FILES = 12, MAX_BYTES = 200 * 1024, MAX_OUTPUT = 2000;
const SUBMITS_PER_HOUR = 30;
const MAX_WORK = 200;              // כמה תרגילים נשמרים בתקציר של תלמיד (members.work); מעבר לזה ההגשה נשמרת, רק בלי שורה בתקציר
// Cloudflare (התוכנית החינמית): עד 50 פניות החוצה בבקשה אחת. מחיקת כיתה נעשית בשלבים — בכל קריאה עד כמה תלמידים
// (שאילתה + כתיבה לכל תלמיד), והדף ממשיך לקרוא עד done
const CLASS_DELETE_STEP = 12;
const HW_MAX = 60, HW_ITEMS = 10;   // שיעורי בית: כמה בכל פעם למורה, וכמה שאלות בכל אחד

// ------------------------------------------------------------------ מי פונה

/** מורה פעיל (מהדף בדפדפן — Google) */
async function teacherUser(request, env) {
  // מהתוכנה (עמדת הניהול בחלון של DSViz — כרטיס הכניסה של המורה במחשב, בלי Google בדפדפן): אותן פעולות כמו בדף
  const plugin = !/^Bearer\s+\S+$/.test(request.headers.get('authorization') || '') && !!request.headers.get('x-dsviz-access');
  const u = plugin ? await pluginTeacherProfile(request, env) : await webUser(request, env);
  const t = await db(env).get('teachers/' + u.email);
  if (!t) throw new Fail(403, 'teacher', 'החשבון הזה לא מוגדר כמורה.');
  if (!t.active) throw new Fail(403, 'blocked', 'החשבון שלך כמורה הושבת. פונים להנהלה.');
  // מורה שצריך לשלם ועוד לא שילם: עמדת הניהול סגורה (גם בדפדפן) — הדף "החשבון שלי" מציג את התשלום
  if (teacherUnpaid(await settings(env), t)) throw new Fail(402, 'pay', 'עמדת הניהול תיפתח אחרי התשלום על חשבון המורה (בדף "החשבון שלי").');
  return Object.assign(u, { teacher: t });
}

/**
 * תלמיד: מהדף (Google — Authorization: Bearer) או מהתוסף (כרטיס הכניסה — x-dsviz-access / x-dsviz-machine).
 * מחזיר {email, name, picture}
 */
async function studentUser(request, env) {
  if (/^Bearer\s+\S+$/.test(request.headers.get('authorization') || '')) {
    const u = await webUser(request, env);
    const st = await db(env).get('students/' + u.email);
    if (st && st.blocked) throw new Fail(403, 'blocked', 'הגישה של החשבון הזה הושבתה. פונים להנהלה.');
    return { email: u.email, name: u.name || '', picture: u.picture || '' };
  }
  // הפרטים של התלמיד (הרשמה, עצמאי / מורה) — גם כשהמאגר שלו עוד סגור (מחכה לתשלום): הכרטיס מזהה אותו בכל מקרה
  const r = await pluginUser(request, env, true);
  if (r.kind !== 'student') throw new Fail(403, 'student', 'הפעולה הזו לתלמידים שמחוברים עם Google.');
  return { email: r.profile.email, name: r.profile.name || '', picture: r.profile.picture || '' };
}

/**
 * מהתוסף: הכרטיס של המחשב (תלמיד / עמדה / מורה), חייב להיות בתוקף.
 * unpaidToo — גם תלמיד שהכרטיס שלו אמיתי אבל המאגר סגור לו כרגע (pay): לפעולות על הפרטים שלו, לא להגשה
 */
async function pluginUser(request, env, unpaidToo) {
  const token = request.headers.get('x-dsviz-access') || '';
  if (!token) throw new Fail(401, 'login', 'צריך להתחבר פעם אחת במחשב (בסרגל של DSViz).');
  const r = await resolveToken(env, token, request.headers.get('x-dsviz-machine') || '');
  if (r.status === 'blocked') throw new Fail(403, 'blocked', r.kind === 'student' ? 'הגישה של החשבון הזה הושבתה. פונים להנהלה.' : 'הגישה של המורה הזה הושבתה. פונים למורה או להנהלה.');
  if (r.status === 'pay' && unpaidToo && r.kind === 'student') return r;
  if (r.status === 'pay') throw new Fail(402, 'pay', 'המאגר סגור כרגע לחשבון הזה — קודם משלימים את התשלום (בחלון הכניסה של DSViz).');
  if (r.status !== 'ok') throw new Fail(401, 'login', 'הכניסה במחשב הזה כבר לא בתוקף — מתחברים שוב.');
  return r;
}

// ------------------------------------------------------------------ תלמיד: עצמאי / הצטרפות למורה

/** הבחירה בחלון הראשון: תלמיד עצמאי (גם יציאה מהמורה הנוכחי) */
async function studentMode(request, env) {
  const u = await studentUser(request, env);
  const b = await readJson(request);
  if (b.mode !== 'independent') throw new Fail(400, 'format', 'בחירה לא מוכרת');
  const store = db(env);
  const st = await store.get('students/' + u.email);
  if (st && st.teacher) await leaveTeacher(store, u.email, st.teacher, 'independent');
  await store.merge('students/' + u.email, { email: u.email, mode: 'independent', teacher: '', modeAt: nowIso() });
  return { ok: true, mode: 'independent' };
}

/** הצטרפות למורה בקוד הקבוע שלו. כבר משויך למורה אחר — צריך replace:true (התוסף / הדף שואלים קודם) */
async function studentJoin(request, env) {
  const u = await studentUser(request, env);
  const b = await readJson(request);
  const store = db(env);
  const code = normalizeCode(b.code);
  if (!code) {
    const lim = await badCodeLimit(env, request, true, request.headers.get('x-dsviz-machine') || u.email);
    await log(store, u.email, 'student.bad-code', '', 'קוד לא בפורמט' + (lim.count ? ` · ניסיון ${lim.count} בשעה הזו` : ''));
    return { ok: true, status: 'bad-code' };
  }
  await badCodeLimit(env, request, false, request.headers.get('x-dsviz-machine') || u.email);
  const at = nowIso();
  // המורה והקוד נקראים מחוץ לטרנזקציה: כשכיתה שלמה מצטרפת באותה דקה, כולם קוראים אותו מסמך של מורה — קריאה בתוך
  // טרנזקציה נועלת אותו, והשאר נתקעים ("תקלה בשרת"). בטרנזקציה נשארים רק המסמכים של התלמיד עצמו, והמונה של המורה
  // מתעדכן בה בהוספה (increment) — בלי לקרוא את המסמך שלו
  const c = await store.get('teacherCodes/' + code);
  const teacher = c ? await store.get('teachers/' + c.teacher) : null;
  const res = !c || !teacher || teacher.code !== code ? { status: 'bad-code' }
    : !teacher.active ? { status: 'blocked', teacher }
    : teacher.joinOpen === false ? { status: 'closed', teacher }
    : await store.tx(async t => {
    const st = await t.get('students/' + u.email);
    const prev = st && st.teacher || '';
    const shown = clip(st && st.fullName || u.name, 80);   // המורה רואה את השם המלא מההרשמה (בחשבון Google לפעמים כינוי / בלי שם)
    const m = await t.get('members/' + memberId(c.teacher, u.email));
    if (prev === c.teacher && m && !m.leftAt) return { status: 'ok', teacher, already: true };
    if (prev && prev !== c.teacher && !b.replace) return { status: 'replace', teacher, prev };
    if (m) {   // חוזר למורה שעזב קודם: אותו מסמך (הכיתה וההגשות נשארו)
      t.update('members/' + memberId(c.teacher, u.email), { leftAt: '', leftWhy: '', name: shown || m.name || '', picture: clip(u.picture, 400) || m.picture || '', rejoinedAt: at });
    } else {
      t.set('members/' + memberId(c.teacher, u.email), {
        teacher: c.teacher, student: u.email, name: shown, picture: clip(u.picture, 400), classId: '', joinedAt: at, leftAt: '', submits: 0, lastSubmitAt: '', lastTitle: '',
      });
    }
    t.merge('students/' + u.email, { email: u.email, mode: 'teacher', teacher: c.teacher, joinedAt: at, modeAt: at });
    t.update('teachers/' + c.teacher, { updatedAt: at }, { members: 1 });
    return { status: 'ok', teacher, prev };
  });
  if (res.status === 'bad-code') {
    const lim = await badCodeLimit(env, request, true, request.headers.get('x-dsviz-machine') || u.email);
    await log(store, u.email, 'student.bad-code', '', 'קוד: ' + code.slice(0, 3) + '?' + (lim.count ? ` · ניסיון ${lim.count} בשעה הזו` : ''));
    return { ok: true, status: 'bad-code' };
  }
  const tv = res.teacher ? { name: res.teacher.name || '', school: res.teacher.school || '' } : null;
  if (res.status !== 'ok') return { ok: true, status: res.status, teacher: tv };
  if (res.prev && res.prev !== res.teacher.email) await leaveTeacher(store, u.email, res.prev, 'switched');
  if (!res.already) await log(store, u.email, 'student.join', res.teacher.email, res.prev ? 'עבר ממורה אחר' : '');
  return { ok: true, status: 'ok', teacher: tv, already: !!res.already };
}

/** יציאה מהמורה (מהתוסף / מהדף) — התלמיד לא משויך יותר; ההגשות שלו נשארות אצל המורה, עם "עזב" */
async function studentLeave(request, env) {
  const u = await studentUser(request, env);
  const store = db(env);
  const st = await store.get('students/' + u.email);
  if (st && st.teacher) await leaveTeacher(store, u.email, st.teacher, 'left');
  await store.merge('students/' + u.email, { email: u.email, mode: '', teacher: '', modeAt: nowIso() });
  return { ok: true };
}

/**
 * ההנהלה משייכת תלמידים למורה (גם תלמיד שנרשם עצמאי, או שעוד לא בחר, או שמשויך למורה אחר — עובר), או מבטלת שיוך
 * (teacher ריק — התלמיד נהיה עצמאי). אותה תוצאה כמו הצטרפות בקוד המורה: מסמך ב-members (המורה רואה אותו מיד בעמדת הניהול),
 * students.teacher (התוסף והדף של התלמיד מציגים את המורה), והמונה של המורה. classId — כיתה של אותו מורה (לא חובה).
 * מחזיר לכל תלמיד מה קרה. לא תלוי ב"הצטרפות פתוחה" של המורה (זו החלטה של ההנהלה), אבל המורה חייב להיות פעיל.
 */
export async function adminAssign(env, actor, b) {
  const store = db(env);
  const emails = [...new Set((Array.isArray(b.emails) ? b.emails : String(b.email || '').split(/[\s,;]+/)).map(e => String(e || '').trim().toLowerCase()).filter(Boolean))];
  if (!emails.length) throw new Fail(400, 'email', 'חסרה כתובת מייל של תלמיד.');
  if (emails.length > 200) throw new Fail(400, 'email', 'עד 200 תלמידים בבת אחת.');
  const bad = emails.filter(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  if (bad.length) throw new Fail(400, 'email', 'כתובות לא תקינות: ' + bad.slice(0, 5).join(', '));
  const teacherEmail = String(b.teacher || '').trim().toLowerCase();
  let teacher = null, classId = '';
  if (teacherEmail) {
    teacher = await store.get('teachers/' + teacherEmail);
    if (!teacher) throw new Fail(404, 'not_found', 'המורה לא נמצא.');
    if (!teacher.active) throw new Fail(400, 'blocked', 'המורה מושבת — מפעילים אותו קודם.');
    if (emails.includes(teacherEmail)) throw new Fail(400, 'self', 'אי אפשר לשייך מורה לעצמו.');
    classId = clip(b.classId, 40);
    if (classId) {
      const c = await store.get('classes/' + classId);
      if (!c || c.teacher !== teacherEmail) throw new Fail(400, 'class', 'הכיתה לא שייכת למורה הזה.');
    }
  }
  const out = [];
  for (const email of emails) {
    const at = nowIso();
    const st = await store.get('students/' + email);
    const prev = st && st.teacher || '';
    if (!teacherEmail) {   // ביטול שיוך: עצמאי
      if (prev) await leaveTeacher(store, email, prev, 'admin');
      await store.merge('students/' + email, { email, mode: 'independent', teacher: '', modeAt: at, assignedBy: actor });
      if (prev) await log(store, actor, 'student.unassign', email, 'היה אצל ' + prev);
      out.push({ email, status: prev ? 'unassigned' : 'same' });
      continue;
    }
    const id = memberId(teacherEmail, email);
    const m = await store.get('members/' + id);
    if (prev === teacherEmail && m && !m.leftAt) {   // כבר אצלו: רק הכיתה (אם ביקשו)
      if (classId && m.classId !== classId) await store.update('members/' + id, { classId });
      out.push({ email, status: 'same' });
      continue;
    }
    if (prev && prev !== teacherEmail) await leaveTeacher(store, email, prev, 'admin');
    const shown = clip(st && (st.fullName || st.name) || '', 80);
    await store.commit(w => {
      if (m) w.update('members/' + id, Object.assign({ leftAt: '', leftWhy: '', name: shown || m.name || '', rejoinedAt: at }, classId ? { classId } : {}));
      else w.set('members/' + id, { teacher: teacherEmail, student: email, name: shown, picture: clip(st && st.picture, 400), classId, joinedAt: at, leftAt: '', submits: 0, lastSubmitAt: '', lastTitle: '' });
      w.merge('students/' + email, { email, mode: 'teacher', teacher: teacherEmail, joinedAt: at, modeAt: at, assignedBy: actor });
      w.merge('teachers/' + teacherEmail, { updatedAt: at }, { members: 1 });
    });
    await log(store, actor, 'student.assign', email, 'למורה ' + teacherEmail + (prev && prev !== teacherEmail ? ' (עבר מ-' + prev + ')' : ''));
    out.push({ email, status: prev && prev !== teacherEmail ? 'moved' : 'assigned' });
  }
  return { ok: true, teacher: teacher ? { email: teacherEmail, name: teacher.name || '' } : null, results: out, changed: out.filter(x => x.status !== 'same').length };
}

/** הקשר מורה-תלמיד מסתיים: המסמך ב-members נשאר (עם leftAt), כדי שהמורה יראה את ההגשות; המונה של המורה יורד */
async function leaveTeacher(store, student, teacher, why) {
  const m = await store.get('members/' + memberId(teacher, student));
  if (m && !m.leftAt) {
    await store.update('members/' + memberId(teacher, student), { leftAt: nowIso(), leftWhy: why });
    await store.merge('teachers/' + teacher, {}, { members: -1 }).catch(() => {});
    await log(store, student, 'student.leave', teacher, why);
  }
}

/**
 * מצב התלמיד (לדף "החשבון שלי" ולתוסף): עצמאי / משויך (לאיזה מורה) / עוד לא בחר. withWork — גם התרגילים שהגיש למורה הנוכחי,
 * עם הציון שהמורה נתן (myWork)
 */
export async function studentState(env, email, withWork) {
  return (await studentInfo(env, email, withWork)).out;
}

/** כמו studentState, ובנוסף המסמך ב-members של המורה הנוכחי (null — לא משויך) — לשיעורי הבית */
async function studentInfo(env, email, withWork) {
  const store = db(env);
  const st = await store.get('students/' + email);
  const mode = st && st.mode || '';
  let teacher = null, member = null, homeworkAt = '';
  if (st && st.teacher) {
    const [t, m] = await store.getMany(['teachers/' + st.teacher, 'members/' + memberId(st.teacher, email)]);
    if (t && m && !m.leftAt) { teacher = { name: t.name || '', school: t.school || '', email: st.teacher }; member = m; homeworkAt = t.homeworkAt || ''; }
  }
  const out = { mode: teacher ? 'teacher' : (mode === 'teacher' ? '' : mode), teacher, registered: isRegistered(st), fullName: st && st.fullName || '' };
  if (withWork) out.work = myWork(member);
  return { out, member, teacherEmail: teacher ? st.teacher : '', homeworkAt };
}

/**
 * מה שהתלמיד רואה על ההגשות שלו (אצל המורה הנוכחי): התרגיל, מתי, כמה פעמים, והציון שהמורה נתן — בלי מה שפנימי למורה
 * ("נצפה"). again — הגיש שוב אחרי שקיבל את הציון (הציון ניתן על הגשה קודמת)
 */
function myWork(member) {
  return member ? workRows(member).map(x => ({ bankId: x.bankId, title: x.title, topic: x.topic, at: x.at, n: x.n, result: x.result,
    grade: x.grade, gradedAt: x.grade === null ? '' : x.gradedAt, again: x.grade !== null && x.n > x.gradedN })) : [];
}

// ------------------------------------------------------------------ הרשמת תלמיד: שם מלא וטלפון (פעם אחת)

/** התלמיד השלים הרשמה: שם מלא וטלפון נייד (נשמרים ב-students/{email}) */
export function isRegistered(st) {
  return !!(st && st.fullName && st.phone);
}

/**
 * שם מלא: שם פרטי ושם משפחה — לפחות שתי מילים של שתי אותיות ומעלה; אותיות (בכל שפה), רווח, מקף, גרש וגרשיים, נקודה.
 * מחזיר את השם מסודר (רווח אחד בין מילים), או '' אם הוא לא תקין
 */
export function fullNameNorm(v) {
  const s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  if (s.length < 5 || s.length > 60) return '';
  if (!/^[\p{L}\p{M} .'\u05f3\u05f4\u2019"-]+$/u.test(s)) return '';
  const words = s.split(' ').filter(w => (w.match(/\p{L}/gu) || []).length >= 2);
  return words.length >= 2 ? s : '';
}

/**
 * הרשמה: שם מלא וטלפון. מהדף בדפדפן (אחרי הכניסה עם Google — לפני שחוזרים לתוכנה) או מהתוסף. אפשר לעדכן בכל זמן מ"החשבון שלי".
 * תלמיד שכבר משויך למורה — השם אצל המורה מתעדכן מיד.
 */
async function studentRegister(request, env) {
  const u = await studentUser(request, env);
  const b = await readJson(request);
  const fullName = fullNameNorm(b.fullName);
  if (!fullName) throw new Fail(400, 'name', 'כותבים שם פרטי ושם משפחה (אותיות בלבד, למשל: נועה כהן).');
  const phone = phoneNorm(b.phone);
  if (!phone) throw new Fail(400, 'phone', 'צריך מספר טלפון נייד תקני — 10 ספרות (למשל 050-1234567).');
  const store = db(env);
  const st = await store.get('students/' + u.email);
  const at = nowIso();
  const first = !isRegistered(st);
  await store.merge('students/' + u.email, Object.assign({ email: u.email, fullName, phone, profileAt: at }, first ? { registeredAt: at } : {}));
  if (st && st.teacher) {
    const m = await store.get('members/' + memberId(st.teacher, u.email));
    if (m && m.name !== fullName) await store.update('members/' + memberId(st.teacher, u.email), { name: fullName }).catch(() => {});
  }
  if (first) await log(store, u.email, 'student.register', '', fullName + ' · ' + phone);
  else if (st.fullName !== fullName || st.phone !== phone) await log(store, u.email, 'student.profile', '', fullName + ' · ' + phone);
  return Object.assign({ ok: true, first }, await studentState(env, u.email));
}

// ------------------------------------------------------------------ הגשה (מהתוסף)

async function submitLimit(env, subject) {
  const kv = env.USAGE && typeof env.USAGE.get === 'function' ? env.USAGE : env.STATS && typeof env.STATS.get === 'function' ? env.STATS : null;
  if (!kv) return;
  const key = 'submit:' + nowIso().slice(0, 13) + ':' + (await sha256Hex(subject)).slice(0, 24);
  const n = +(await kv.get(key)) || 0;
  if (n >= SUBMITS_PER_HOUR) throw new Fail(429, 'rate', `עד ${SUBMITS_PER_HOUR} הגשות בשעה מכל מחשב. נסו שוב בעוד שעה.`);
  await kv.put(key, String(n + 1), { expirationTtl: 7200 });
}

function cleanCheck(c) {
  c = c && typeof c === 'object' ? c : {};
  const bool = v => (v === true ? true : v === false ? false : null);
  return {
    ran: c.ran === true, compiles: bool(c.compiles), error: codeText(c.error, 1000).trim(), errors: Number.isInteger(c.errors) && c.errors > 0 ? Math.min(c.errors, 999) : 0,
    output: codeText(c.output, MAX_OUTPUT), expected: codeText(c.expected, MAX_OUTPUT),
    outputMatch: bool(c.outputMatch), timedOut: c.timedOut === true, needsInput: c.needsInput === true,
  };
}

/** הגשה מ"מודלים חישוביים": המכונות (טקסט שקל לקרוא, ו-JSON לפתיחה מחדש) — ‎.txt / ‎.json; מ-DSViz — קוד ‎.java / ‎.cs */
function cleanFiles(list, automata) {
  if (!Array.isArray(list) || !list.length) throw new Fail(400, 'files', 'אין קובצי קוד להגשה.');
  if (list.length > MAX_FILES) throw new Fail(400, 'files', `עד ${MAX_FILES} קבצים בהגשה אחת.`);
  let size = 0;
  const files = list.map(f => {
    const path = clip(f && f.path, 160).replace(/\\/g, '/').replace(/^\/+/, '');
    const raw = String(f && f.text == null ? '' : f.text);
    if (!path || !(automata ? /\.(txt|json)$/i : /\.(java|cs)$/i).test(path)) throw new Fail(400, 'files', automata ? 'אפשר להגיש רק את המכונות (‎.txt / ‎.json)' : 'אפשר להגיש רק קובצי ‎.java / ‎.cs');
    size += new TextEncoder().encode(raw).length;
    if (size > MAX_BYTES) throw new Fail(400, 'files', 'ההגשה גדולה מדי (עד 200KB של קוד).');   // לא חותכים קוד בשקט
    const text = codeText(raw, MAX_BYTES);
    return { path, text };
  });
  if (size > MAX_BYTES) throw new Fail(400, 'files', 'ההגשה גדולה מדי (עד 200KB של קוד).');
  return { files, size };
}

async function submit(request, env) {
  const r = await pluginUser(request, env);
  if (r.kind === 'teacher') throw new Fail(403, 'teacher', 'מורה לא מגיש לעצמו — "שלח תשובה" היא לתלמידים ולעמדות המחשב.');
  const b = await readJson(request, 3 * MAX_BYTES);   // הקוד (עד 200KB) + הפלט + עטיפת JSON
  const store = db(env);
  const s = await settings(env);
  const ex = b.exercise && typeof b.exercise === 'object' ? b.exercise : {};
  const exercise = {
    source: ['bank', 'ai', 'own'].includes(ex.source) ? ex.source : 'own',
    bankId: clip(ex.bankId, 80), topic: clip(ex.topic, 60), title: clip(ex.title, 120), level: clip(ex.level, 20),
  };
  if (!exercise.title) exercise.title = exercise.bankId || 'תרגיל';
  const automata = b.app === 'automata';
  const { files, size } = cleanFiles(b.files, automata);
  const main = files.some(f => f.path === clip(b.main, 160)) ? clip(b.main, 160) : files[0].path;
  const lang = automata ? 'automata' : /\.cs$/i.test(main) ? 'csharp' : 'java';
  const at = nowIso();
  const exKey = exercise.bankId || exercise.title;
  let teacher, base, id, member = null, expires = null;
  if (r.kind === 'station') {
    const who = clip(b.who, 40);
    if (Array.from(who).length < 2) throw new Fail(400, 'who', 'כתבו את השם שלכם בשדה "שם המגיש" (לפחות 2 אותיות).');
    teacher = r.station.teacher;
    await submitLimit(env, 'station:' + r.station.id);
    id = 's' + (await sha256Hex([teacher, r.station.id, exKey, who.toLowerCase()].join('|'))).slice(0, 30);
    expires = new Date(endOfDayIsrael(Date.now()));   // הגשה מעמדה נשמרת רק לאותו יום (עד חצות, שעון ישראל)
    base = { from: 'station', station: r.station.id, stationName: r.station.name || '', who };
  } else {
    const email = r.profile.email;
    const st = await store.get('students/' + email);
    teacher = st && st.teacher || '';
    if (teacher) member = await store.get('members/' + memberId(teacher, email));
    if (!teacher || !member || member.leftAt) throw new Fail(403, 'no-teacher', 'כדי להגיש למורה צריך קודם להצטרף אליו עם קוד המורה (בחלון הכניסה של DSViz או בדף "החשבון שלי").');
    await submitLimit(env, 'student:' + email);
    id = 'u' + (await sha256Hex([teacher, email, exKey].join('|'))).slice(0, 30);
    base = { from: 'student', student: email, who: member.name || r.profile.name || email };
  }
  const prev = await store.get('submissions/' + id);
  const doc = Object.assign(base, {
    teacher, exercise, lang, app: clip(b.app, 40), check: cleanCheck(b.check), size, fileCount: files.length,
    n: (prev && prev.n || 0) + 1, firstAt: prev && prev.firstAt || at, createdAt: at, seenAt: '',
  });
  // הציון שהמורה נתן נשאר רשום גם כשהתלמיד מגיש שוב (gradedN < n — המורה רואה "הוגש שוב מאז הציון" ויכול לעדכן)
  const graded = !!member && !!prev && Number.isInteger(prev.grade);
  if (graded) Object.assign(doc, { grade: prev.grade, gradedAt: prev.gradedAt || '', gradedN: prev.gradedN || 0 });
  const filesDoc = { teacher, files, main };
  if (expires) { doc.expiresAt = expires; filesDoc.expiresAt = expires; }
  await store.commit(w => {
    w.set('submissions/' + id, doc);
    w.set('submissionFiles/' + id, filesDoc);
    if (member) {
      const upd = { lastSubmitAt: at, lastTitle: exercise.title };
      // התקציר של התלמיד אצל המורה: שורה לכל תרגיל (הגשה חוזרת מחליפה אותה, ושוב "לא נצפה")
      const work = member.work && typeof member.work === 'object' ? member.work : {};
      if (work[id] || Object.keys(work).length < MAX_WORK) {
        upd['work.' + id] = Object.assign({ t: exercise.title, b: exercise.bankId, p: exercise.topic, l: exercise.level, at, r: resultOf(doc.check), n: doc.n, s: 0 },
          graded ? { g: prev.grade, gn: prev.gradedN || 0 } : {});
      }
      w.update('members/' + memberId(teacher, base.student), upd, prev ? undefined : { submits: 1 });
    }
  });
  purgeLater(env);
  return { ok: true, id, at, replaced: !!prev, teacher: r.teacher ? r.teacher.name : undefined };
}

/** התוצאה של בדיקת ההרצה במילה אחת (לתקציר): ok — הפלט תואם; diff — רץ, פלט שונה; err — לא מתקמפל; time — נעצר; none — לא נבדק */
function resultOf(c) {
  if (!c || !c.ran) return 'none';
  if (c.compiles === false) return 'err';
  if (c.timedOut) return 'time';
  if (c.outputMatch === true) return 'ok';
  if (c.outputMatch === false) return 'diff';
  return 'none';
}

/** התקציר של תלמיד כרשימה (לעמדת הניהול), מהחדש לישן */
function workRows(m) {
  const w = m && m.work && typeof m.work === 'object' ? m.work : {};
  return Object.keys(w).filter(id => w[id] && w[id].at).map(id => {
    const x = w[id];
    return { id, title: x.t || 'תרגיל', bankId: x.b || '', topic: x.p || '', level: x.l || '', at: x.at, result: x.r || 'none', n: x.n || 1, seen: !!x.s,
      grade: Number.isInteger(x.g) ? x.g : null, gradedN: x.gn || 0, gradedAt: x.ga || '' };
  }).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

// ------------------------------------------------------------------ המורה: עמדת הניהול (מהדף)

function expired(sub) {
  return !!sub.expiresAt && Date.parse(sub.expiresAt) < Date.now();
}

/** הגשות של עמדות שפג תוקפן — נמחקות כאן (גם בלי מדיניות TTL ב-Firestore) */
async function dropExpired(store, subs) {
  const old = subs.filter(expired);
  if (old.length) await store.commit(w => { for (const x of old.slice(0, CHUNK / 2)) { w.remove('submissions/' + x._id); w.remove('submissionFiles/' + x._id); } }).catch(() => {});
  return subs.filter(x => !expired(x));
}

/**
 * ניקוי כללי של הגשות מעמדות שפג תוקפן (אצל כל המורים) — כדי ש"נמחק לבד אחרי כמה ימים" יקרה גם אצל מורה שלא פותח את עמדת
 * הניהול, וגם בלי מדיניות TTL ב-Firestore. רץ ברקע (אחרי התשובה), לכל היותר פעם ב-PURGE_EVERY_MS, עד 150 הגשות בכל פעם.
 */
const PURGE_EVERY_MS = 3 * 3600 * 1000;
let lastPurge = 0;

export async function purgeExpired(env, force) {
  const now = Date.now();
  if (!force && now - lastPurge < PURGE_EVERY_MS) return 0;
  lastPurge = now;
  const kv = env.USAGE && typeof env.USAGE.get === 'function' ? env.USAGE : env.STATS && typeof env.STATS.get === 'function' ? env.STATS : null;
  try {
    if (kv && !force) {   // כמה עותקים של השרת רצים במקביל: סימן משותף, כדי שלא כולם ינקו
      if (await kv.get('purge:submissions')) return 0;
      await kv.put('purge:submissions', '1', { expirationTtl: Math.floor(PURGE_EVERY_MS / 1000) });
    }
    const store = db(env);
    const old = await store.query('submissions', { where: [['expiresAt', '<', new Date(now)]], limit: 150 });
    if (old.length) await store.commit(w => { for (const x of old) { w.remove('submissions/' + x._id); w.remove('submissionFiles/' + x._id); } });
    return old.length;
  } catch (e) {
    console.error('purge', e && e.message);
    return 0;
  }
}

/** מריץ את הניקוי ברקע (ctx.waitUntil — index.js שם אותו ב-env), בלי לעכב את התשובה ובלי להפיל אותה */
function purgeLater(env) {
  const wait = env[WAIT];
  if (typeof wait !== 'function' || Date.now() - lastPurge < PURGE_EVERY_MS) return;   // בלי waitUntil (בבדיקות) — לא ברקע
  wait(purgeExpired(env).catch(() => 0));
}

function subRow(x) {
  return {
    id: x._id, from: x.from, student: x.student || '', station: x.station || '', who: x.who || '', exercise: x.exercise || {}, lang: x.lang || '', app: x.app || '',
    check: x.check || {}, n: x.n || 1, createdAt: x.createdAt, seen: !!x.seenAt, expiresAt: x.expiresAt || '',
    grade: Number.isInteger(x.grade) ? x.grade : null, gradedAt: x.gradedAt || '', gradedN: x.gradedN || 0,
  };
}

async function releasesLeft(env, t) {
  const s = await settings(env);
  const used = t.releases && t.releases.month === month() ? t.releases.n || 0 : 0;
  return { limit: s.teacherReleases, used, left: Math.max(0, s.teacherReleases - used) };
}

/** הכול בבת אחת לעמדת הניהול: הכיתות, התלמידים, העמדות (עם ההגשות שממתינות), המתגים */
async function consoleData(request, env) {
  const u = await teacherUser(request, env);
  const store = db(env);
  const t = u.teacher;
  const [classes, members, stations, stationSubs, homework] = await Promise.all([
    store.query('classes', { where: [['teacher', '==', u.email]] }),
    store.query('members', { where: [['teacher', '==', u.email]] }),
    store.query('stations', { where: [['teacher', '==', u.email]] }),
    store.query('submissions', { where: [['teacher', '==', u.email], ['from', '==', 'station']] }),
    store.query('homework', { where: [['teacher', '==', u.email]] }),
  ]);
  const live = await dropExpired(store, stationSubs);
  purgeLater(env);
  const byStation = new Map();
  for (const x of live) byStation.set(x.station, (byStation.get(x.station) || []).concat([x]));
  const collator = new Intl.Collator('he', { numeric: true });
  const s = await settings(env);
  return {
    ok: true,
    teacher: { email: u.email, name: t.name || '', school: t.school || '', code: t.code || '', seats: t.seats || 0, used: t.used || 0, joinOpen: t.joinOpen !== false },
    releases: await releasesLeft(env, t),
    stationSubmitDays: s.stationSubmitDays,
    classes: classes.map(c => ({ id: c._id, name: c.name, createdAt: c.createdAt })).sort((a, b) => collator.compare(a.name, b.name)),
    students: members.map(m => {
      const work = workRows(m);
      return {
        email: m.student, name: m.name || '', picture: m.picture || '', classId: m.classId || '', joinedAt: m.joinedAt, left: !!m.leftAt, leftAt: m.leftAt || '',
        submits: m.submits || 0, lastSubmitAt: m.lastSubmitAt || '', lastTitle: m.lastTitle || '', work, unseen: work.filter(x => !x.seen).length,
      };
    }).sort((a, b) => collator.compare(a.name || a.email, b.name || b.email)),
    stations: stations.filter(x => x.active).map(x => {
      const subs = (byStation.get(x._id) || []).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return { id: x._id, name: x.name, lastSeen: x.lastSeen, client: x.client || '', claimedAt: x.claimedAt, pending: subs.length, unseen: subs.filter(y => !y.seenAt).length };
    }).sort((a, b) => collator.compare(a.name, b.name)),
    // שיעורי הבית, מהחדש לישן — מה הוגש הדף מחשב בעצמו מהתקציר של כל תלמיד (work, לפי bankId)
    homework: homework.map(h => ({ id: h._id, title: h.title || '', to: hwTo(h), app: hwApp(h), classId: h.classId || '', items: Array.isArray(h.items) ? h.items : [], due: h.due || '', createdAt: h.createdAt || '' }))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))),
    // ההגשות מעמדות המחשב שעוד לא נמחקו (שורה לכל הגשה, בלי הקוד) — לשיעורי בית שנשלחו למחשבי המעבדה: מי הגיש מה (לפי bankId ו"שם המגיש")
    stationWork: live.map(x => ({ id: x._id, station: x.station || '', stationName: x.stationName || '', who: x.who || '', bankId: (x.exercise && x.exercise.bankId) || '',
      title: (x.exercise && x.exercise.title) || '', at: x.createdAt || '', result: resultOf(x.check), n: x.n || 1, seen: !!x.seenAt }))
      .sort((a, b) => String(b.at).localeCompare(String(a.at))),
  };
}

async function listSubmissions(request, env, url) {
  const u = await teacherUser(request, env);
  const store = db(env);
  const student = clip(url.searchParams.get('student'), 200).toLowerCase(), station = clip(url.searchParams.get('station'), 64);
  if (!student && !station) throw new Fail(400, 'format', 'חסר תלמיד או עמדה');
  let list = await store.query('submissions', { where: [['teacher', '==', u.email], student ? ['student', '==', student] : ['station', '==', station]] });
  if (station) list = await dropExpired(store, list);
  return { ok: true, submissions: list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map(subRow) };
}

async function getSubmission(request, env, url) {
  const u = await teacherUser(request, env);
  const store = db(env);
  const id = clip(url.searchParams.get('id'), 64);
  const [x, f] = await store.getMany(['submissions/' + id, 'submissionFiles/' + id]);
  if (!x || x.teacher !== u.email || expired(x)) throw new Fail(404, 'not_found', 'ההגשה לא נמצאה (אולי כבר נמחקה).');
  if (!x.seenAt) {
    await store.update('submissions/' + id, { seenAt: nowIso() }).catch(() => {});
    // גם בתקציר של התלמיד (ממנו נספרות "הגשות חדשות"). תלמיד שנמחק בינתיים — אין מה לסמן
    if (x.from === 'student' && x.student) await store.update('members/' + memberId(u.email, x.student), { ['work.' + id + '.s']: 1 }).catch(() => {});
  }
  return { ok: true, submission: Object.assign(subRow(x), { seen: true }), files: f ? f.files || [] : [], main: f ? f.main || '' : '' };
}

/**
 * ציון להגשה של תלמיד: מספר שלם 0–100, או null — הסרת הציון. המורה יכול לשנות בכל זמן. נרשם בהגשה ובתקציר של התלמיד
 * (ממנו הרשימות וטבלת ההגשות). רק להגשה של תלמיד שמחובר בחשבון שלו: הגשה מעמדת מחשב נמחקת אחרי כמה ימים, ואין לה ציון
 */
async function gradeSubmission(request, env) {
  const u = await teacherUser(request, env);
  const b = await readJson(request);
  const store = db(env);
  const id = clip(b.id, 64);
  const x = await store.get('submissions/' + id);
  if (!x || x.teacher !== u.email) throw new Fail(404, 'not_found', 'ההגשה לא נמצאה (אולי כבר נמחקה).');
  if (x.from !== 'student') throw new Fail(400, 'station', 'ציון נותנים רק להגשה של תלמיד שמחובר בחשבון שלו — לא להגשה מעמדת מחשב.');
  let grade = null;
  if (b.grade !== null && b.grade !== undefined && String(b.grade).trim() !== '') {
    grade = typeof b.grade === 'number' ? b.grade : /^\d{1,3}$/.test(String(b.grade).trim()) ? +String(b.grade).trim() : NaN;
    if (!Number.isInteger(grade) || grade < 0 || grade > 100) throw new Fail(400, 'grade', 'הציון הוא מספר שלם בין 0 ל-100.');
  }
  const at = nowIso();
  const gradedN = grade === null ? 0 : x.n || 1;
  // מי שנתן ציון ראה את ההגשה: היא כבר לא "חדשה"
  await store.update('submissions/' + id, { grade, gradedAt: grade === null ? '' : at, gradedN, seenAt: x.seenAt || at });
  if (x.student) {
    await store.update('members/' + memberId(u.email, x.student), { ['work.' + id + '.g']: grade, ['work.' + id + '.gn']: gradedN, ['work.' + id + '.ga']: grade === null ? '' : at, ['work.' + id + '.s']: 1 }).catch(() => {});
  }
  return { ok: true, id, grade, gradedAt: grade === null ? '' : at, gradedN };
}

/** מחיקת הגשה של עמדה, או כל ההגשות של עמדה ({station, all:true}). הגשות של תלמידים נמחקות עם התלמיד / הכיתה */
async function deleteSubmission(request, env) {
  const u = await teacherUser(request, env);
  const b = await readJson(request);
  const store = db(env);
  let ids;
  if (b.all) {
    const station = clip(b.station, 64);
    ids = (await store.query('submissions', { where: [['teacher', '==', u.email], ['station', '==', station]] })).map(x => x._id);
  } else {
    const x = await store.get('submissions/' + clip(b.id, 64));
    if (!x || x.teacher !== u.email) throw new Fail(404, 'not_found', 'ההגשה לא נמצאה (אולי כבר נמחקה).');
    if (x.from !== 'station') throw new Fail(400, 'format', 'הגשות של תלמיד נמחקות עם התלמיד (מחיקה ברשימת התלמידים).');
    ids = [x._id];
  }
  for (let i = 0; i < ids.length; i += CHUNK / 2) {
    await store.commit(w => { for (const id of ids.slice(i, i + CHUNK / 2)) { w.remove('submissions/' + id); w.remove('submissionFiles/' + id); } });
  }
  return { ok: true, deleted: ids.length };
}

/** שחרור עמדה על ידי המורה — עד settings.teacherReleases בחודש */
async function releaseStation(request, env) {
  const u = await teacherUser(request, env);
  const b = await readJson(request);
  return doReleaseStation(env, u.email, clip(b.id, 64));
}

/** שחרור עמדה של המורה (מהדפדפן או מעמדת הניהול בתוכנה): ההיתר חוזר, עד teacherReleases בחודש; ההגשות של העמדה נמחקות */
async function doReleaseStation(env, email, id) {
  const u = { email };
  const store = db(env);
  const s = await settings(env);
  const out = await store.tx(async t => {
    const [st, teacher] = await t.getMany(['stations/' + id, 'teachers/' + u.email]);
    if (!st || st.teacher !== u.email) throw new Fail(404, 'not_found', 'העמדה לא נמצאה ברשימה שלך.');
    if (!st.active) return { already: true, st };
    const used = teacher.releases && teacher.releases.month === month() ? teacher.releases.n || 0 : 0;
    if (used >= s.teacherReleases) {
      throw new Fail(429, 'releases', `שחררת כבר ${used} עמדות החודש (עד ${s.teacherReleases}). אפשר לשלוח בקשה להנהלה — ב"בקשה לשחרר" שליד העמדה.`);
    }
    const at = nowIso();
    t.update('stations/' + id, { active: false, releasedAt: at, releasedBy: u.email });
    t.update('teachers/' + u.email, { used: Math.max(0, (teacher.used || 0) - 1), releases: { month: month(), n: used + 1 }, updatedAt: at });
    return { st, n: used + 1 };
  });
  if (!out.already) {
    await log(store, u.email, 'station.release', u.email, `${out.st.name} · המורה (${out.n}/${s.teacherReleases} החודש)`);
    const subs = await store.query('submissions', { where: [['teacher', '==', u.email], ['station', '==', id]] });
    if (subs.length) await store.commit(w => { for (const x of subs.slice(0, CHUNK / 2)) { w.remove('submissions/' + x._id); w.remove('submissionFiles/' + x._id); } }).catch(() => {});
  }
  return { ok: true, already: !!out.already };
}

/** חצות הקרובה בשעון ישראל (מילישניות). הגשות מעמדת מחשב נשמרות רק לאותו יום */
export function endOfDayIsrael(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now)).map(x => [x.type, x.value]));
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = local - Math.floor(now / 1000) * 1000;   // ישראל מול UTC (שעתיים / שלוש בשעון קיץ)
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day + 1) - offset;
}

/** שינוי השם של מחשב במעבדה (המורה, מעמדת הניהול). השם נשמר גם כשהמחשב מתחבר שוב עם שם אחר (teacherNamed),
 *  ומופיע במחשב עצמו (בשורה שבתחתית המאגר) בבדיקה הבאה שלו מול השרת */
async function renameStation(request, env) {
  const u = await teacherUser(request, env);
  const b = await readJson(request);
  const store = db(env);
  const id = clip(b.id, 64);
  const name = clip(String(b.name || '').replace(/\s+/g, ' ').trim(), 60);
  if (!name) throw new Fail(400, 'name', 'כתבו שם למחשב — למשל "מעבדה 2 · עמדה 14".');
  const st = await store.get('stations/' + id);
  if (!st || st.teacher !== u.email || !st.active) throw new Fail(404, 'not_found', 'המחשב לא נמצא ברשימה שלך.');
  if (st.name === name) return { ok: true, same: true };
  const mine = await store.query('stations', { where: [['teacher', '==', u.email]] });
  if (mine.some(x => x.active && x._id !== id && x.name === name)) throw new Fail(400, 'exists', 'כבר יש מחשב בשם הזה.');
  await store.merge('stations/' + id, { name, teacherNamed: true, renamedAt: nowIso() });
  await log(store, u.email, 'station.rename', u.email, `${st.name || ''} ← ${name}`);
  return { ok: true, name };
}

/** כיתות: יצירה, שינוי שם, מחיקה (עם כל התלמידים והעבודות — בשלבים: {done:false} → הדף קורא שוב) */
async function classOp(request, env) {
  const u = await teacherUser(request, env);
  const b = await readJson(request);
  const store = db(env);
  const name = clip(b.name, 40);
  if (b.op === 'create') {
    if (!name) throw new Fail(400, 'name', 'כתבו שם לכיתה, למשל "יא 3".');
    const mine = await store.query('classes', { where: [['teacher', '==', u.email]] });
    if (mine.length >= 60) throw new Fail(400, 'limit', 'עד 60 כיתות.');
    if (mine.some(c => c.name === name)) throw new Fail(400, 'exists', 'כבר יש כיתה בשם הזה.');
    const id = timeId();
    await store.set('classes/' + id, { teacher: u.email, name, createdAt: nowIso(), updatedAt: nowIso() });
    return { ok: true, id };
  }
  const c = await store.get('classes/' + clip(b.id, 40));
  if (!c || c.teacher !== u.email) throw new Fail(404, 'not_found', 'הכיתה לא נמצאה.');
  if (b.op === 'rename') {
    if (!name) throw new Fail(400, 'name', 'כתבו שם לכיתה.');
    await store.update('classes/' + c._id, { name, updatedAt: nowIso() });
    return { ok: true };
  }
  if (b.op === 'delete') {
    if (clip(b.confirm, 40) !== c.name) throw new Fail(400, 'confirm', 'כדי למחוק כיתה מקלידים את השם שלה בדיוק.');
    const members = await store.query('members', { where: [['teacher', '==', u.email], ['classId', '==', c._id]] });
    const step = members.slice(0, CLASS_DELETE_STEP);
    const students = await store.getMany(step.map(m => 'students/' + m.student));
    let budget = CHUNK, removed = 0;
    for (let i = 0; i < step.length; i++) {
      const r = await deleteMemberData(store, u.email, step[i], budget, students[i]);
      budget -= r.writes;
      if (!r.done) return { ok: true, done: false, left: members.length - removed };
      removed++;
      if (budget <= 20) break;
    }
    if (removed < members.length) return { ok: true, done: false, left: members.length - removed };
    // הכיתה, ואיתה (באותה כתיבה) שיעורי הבית שניתנו לה — פנייה אחת נוספת (השאילתה), בתוך מגבלת הפניות
    const homework = (await store.query('homework', { where: [['teacher', '==', u.email]] })).filter(h => h.classId === c._id);
    await store.commit(w => {
      for (const h of homework) w.remove('homework/' + h._id);
      w.remove('classes/' + c._id);
    });
    if (homework.length) await touchHomework(env, u.email);
    await log(store, u.email, 'class.delete', c.name, 'הכיתה נמחקה עם התלמידים וההגשות שלהם' + (homework.length ? ` ועם ${homework.length} שיעורי בית` : ''));
    return { ok: true, done: true, removed };
  }
  throw new Fail(400, 'format', 'פעולה לא מוכרת');
}

/**
 * מוחק את ההגשות של תלמיד אצל המורה (עד budget כתיבות), ואיתן — באותה כתיבה — את הקשר עצמו. done=false — יש עוד הגשות.
 * st: המסמך של התלמיד אם כבר נקרא (מחיקת כיתה קוראת את כולם בבת אחת); undefined — נקרא כאן.
 * שתי פניות ל-Firestore לכל תלמיד (שאילתה + כתיבה), כדי שמחיקת כיתה תישאר בתוך מגבלת הפניות של Cloudflare
 */
async function deleteMemberData(store, teacher, m, budget, st) {
  const limit = Math.max(1, Math.floor((budget - 4) / 2));
  const subs = await store.query('submissions', { where: [['teacher', '==', teacher], ['student', '==', m.student]], limit });
  const drop = w => { for (const x of subs) { w.remove('submissions/' + x._id); w.remove('submissionFiles/' + x._id); } };
  if (subs.length >= limit) {   // אולי יש עוד: מוחקים את אלה, והקריאה הבאה ממשיכה
    await store.commit(drop);
    return { done: false, writes: subs.length * 2 };
  }
  if (st === undefined) st = await store.get('students/' + m.student);
  await store.commit(w => {
    drop(w);
    w.remove('members/' + memberId(teacher, m.student));
    // התלמיד לא משויך יותר; בפעם הבאה התוסף / הדף מציעים שוב "עצמאי / קוד מורה" (אפשר להצטרף שוב עם הקוד)
    if (st && st.teacher === teacher) w.merge('students/' + m.student, { mode: '', teacher: '', removedBy: teacher, removedAt: nowIso() });
    if (!m.leftAt) w.merge('teachers/' + teacher, {}, { members: -1 });
  });
  return { done: true, writes: subs.length * 2 + 3 };
}

/** תלמיד: העברה לכיתה, או מחיקה (מהרשימה + כל ההגשות שלו) */
async function memberOp(request, env) {
  const u = await teacherUser(request, env);
  const b = await readJson(request);
  const store = db(env);
  const student = clip(b.student, 200).toLowerCase();
  const m = await store.get('members/' + memberId(u.email, student));
  if (!m) throw new Fail(404, 'not_found', 'התלמיד לא נמצא ברשימה שלך.');
  if (b.op === 'move') {
    const classId = clip(b.classId, 40);
    if (classId) {
      const c = await store.get('classes/' + classId);
      if (!c || c.teacher !== u.email) throw new Fail(404, 'not_found', 'הכיתה לא נמצאה.');
    }
    await store.update('members/' + m._id, { classId });
    return { ok: true };
  }
  if (b.op === 'delete') {
    const r = await deleteMemberData(store, u.email, m, CHUNK);
    if (r.done) await log(store, u.email, 'student.remove', student, `${m.submits || 0} הגשות`);
    return { ok: true, done: r.done };
  }
  throw new Fail(400, 'format', 'פעולה לא מוכרת');
}

async function teacherSettings(request, env) {
  const u = await teacherUser(request, env);
  const b = await readJson(request);
  const upd = {};
  if (b.joinOpen !== undefined) upd.joinOpen = !!b.joinOpen;
  if (Object.keys(upd).length) {
    await db(env).update('teachers/' + u.email, Object.assign(upd, { updatedAt: nowIso() }));
    await log(db(env), u.email, 'teacher.settings', '', JSON.stringify(upd));
  }
  return { ok: true };
}

/**
 * למורה, מהתוסף (הכרטיס של המחשב — לא Google): כמה הגשות חדשות מחכות לו. החלון "עמדת ניהול" בתוכנה מציג את המספר,
 * והמורה יודע מתי כדאי לפתוח את עמדת הניהול בדפדפן
 */
/** המורה שמחובר במחשב (עמדת הניהול בתוכנה) — או שגיאה */
async function pluginTeacher(request, env) {
  return (await pluginTeacherProfile(request, env)).email;
}

/** המורה שמחובר במחשב (כרטיס הכניסה של התוסף): {email, name, picture} */
async function pluginTeacherProfile(request, env) {
  const r = await pluginUser(request, env);
  if (r.kind !== 'teacher') throw new Fail(403, 'teacher', 'הפעולה הזו למורה שמחובר במחשב.');
  return { email: r.profile.email, name: r.profile.name || '', picture: r.profile.picture || '' };
}

/**
 * עמדת הניהול בתוכנה: מחשבי המעבדה של המורה (הכינוי, מתי פעלו לאחרונה) והתלמידים שמשויכים אליו (עם הכיתה),
 * וכמה שחרורי עמדות נשארו החודש
 */
const collatorHe = new Intl.Collator("he", { numeric: true });

async function teacherPanel(request, env) {
  const email = await pluginTeacher(request, env);
  const store = db(env);
  const [t, stations, members, classes, s] = await Promise.all([
    store.get('teachers/' + email),
    store.query('stations', { where: [['teacher', '==', email]] }),
    store.query('members', { where: [['teacher', '==', email]] }),
    store.query('classes', { where: [['teacher', '==', email]] }),
    settings(env),
  ]);
  const cname = new Map(classes.map(c => [c._id, c.name || '']));
  const used = t && t.releases && t.releases.month === month() ? t.releases.n || 0 : 0;
  return {
    ok: true,
    releasesLeft: Math.max(0, s.teacherReleases - used),
    stations: stations.filter(x => x.active).map(x => ({ id: x._id, name: x.name || '', lastSeen: x.lastSeen || '', claimedAt: x.claimedAt || '' }))
      .sort((a, b) => collatorHe.compare(a.name, b.name)),
    students: members.filter(m => !m.leftAt).map(m => ({ email: m.student, name: m.name || '', className: cname.get(m.classId) || '', lastSubmitAt: m.lastSubmitAt || '', joinedAt: m.joinedAt || '' }))
      .sort((a, b) => collatorHe.compare(a.name || a.email, b.name || b.email)),
  };
}

async function teacherReleaseStation(request, env) {
  const email = await pluginTeacher(request, env);
  const b = await readJson(request);
  return doReleaseStation(env, email, clip(b.id, 64));
}

/** המורה מסיר תלמיד מהשיוך אליו (מהתוכנה): התלמיד נהיה עצמאי, וההגשות שלו נשארות אצל המורה עם "עזב" (כמו כשהתלמיד יוצא בעצמו) */
async function teacherReleaseStudent(request, env) {
  const email = await pluginTeacher(request, env);
  const b = await readJson(request);
  const student = String(b.email || '').trim().toLowerCase();
  const store = db(env);
  const m = await store.get('members/' + memberId(email, student));
  if (!m || m.leftAt) throw new Fail(404, 'not_found', 'התלמיד לא נמצא ברשימה שלך.');
  await leaveTeacher(store, student, email, 'teacher');
  const st = await store.get('students/' + student);
  if (st && st.teacher === email) await store.merge('students/' + student, { mode: '', teacher: '', modeAt: nowIso(), removedBy: email });
  return { ok: true };
}

async function teacherSummary(request, env) {
  const r = await pluginUser(request, env);
  if (r.kind !== 'teacher') throw new Fail(403, 'teacher', 'הפעולה הזו למורה שמחובר במחשב.');
  const store = db(env);
  const email = r.profile.email;
  const [members, stationSubs] = await Promise.all([
    store.query('members', { where: [['teacher', '==', email]] }),
    store.query('submissions', { where: [['teacher', '==', email], ['from', '==', 'station']] }),
  ]);
  const live = stationSubs.filter(x => !expired(x));
  return {
    ok: true, students: members.filter(m => !m.leftAt).length,
    newStudents: members.reduce((n, m) => n + workRows(m).filter(x => !x.seen).length, 0),
    newStations: live.filter(x => !x.seenAt).length,
  };
}

/** התלמיד: התרגילים שהגיש למורה שלו, עם הציונים (מהתוסף — חלון השאלה; ומהדף "החשבון שלי") */
async function studentWork(request, env) {
  const u = await studentUser(request, env);
  const { out: state, member, teacherEmail, homeworkAt } = await studentInfo(env, u.email, true);
  const stamp = member ? homeworkStamp(homeworkAt, askingApp(request), teacherEmail, u.email, member.classId || '', member.lastSubmitAt || '') : '';
  if (stamp && await sameStamp(request, stamp)) return { ok: true, same: true, stamp };
  const homework = member ? await homeworkOf(db(env), teacherEmail, member, askingApp(request)) : [];
  return { ok: true, teacher: state.teacher ? { name: state.teacher.name, school: state.teacher.school } : null, work: state.work, homework, stamp };
}

/**
 * החותמת של שיעורי הבית: משתנה כשהמורה שולח / משנה / מוחק (teachers/{email}.homeworkAt), וכשמשהו אצל מי ששואל השתנה (כיתה, הגשה).
 * התוכנות בודקות כל כמה דקות (העיגול על הכפתור "מאגר שאלות") עם החותמת שיש להן — ואם היא אותה אחת, לא קוראים את שיעורי הבית
 */
function homeworkStamp(homeworkAt, ...rest) {
  return ['1', homeworkAt || '0', ...rest].join('|');
}

async function sameStamp(request, stamp) {
  if (request.method !== 'POST') return false;
  const b = await readJson(request).catch(() => null);
  return !!b && b.stamp === stamp;
}

/** שיעורי הבית של המורה השתנו: החותמת (homeworkStamp), והודעה מיידית לתוכנות הפתוחות (live.js). נכשל — לא מפיל את הפעולה */
async function touchHomework(env, teacher) {
  await db(env).merge('teachers/' + teacher, { homeworkAt: nowIso() }).catch(() => {});
  await notify(env, teacher);
}

/** החיבור הפתוח של מחשב מעבדה: "המורה שלח" מגיע מיד (live.js). תלמיד עם מייל בודק בפתיחה, פעם בחצי שעה וב"רענון" */
export async function live(request, env) {
  const r = await pluginUser(request, env);
  if (r.kind !== 'station' || !r.station) throw new Fail(403, 'station', 'הפעולה הזו לעמדת מחשב של כיתה.');
  const res = await listen(env, r.station.teacher);
  if (!res) throw new Fail(503, 'live', 'אין כרגע חיבור מיידי.');
  return res;
}

// ------------------------------------------------------------------ שיעורי בית

const LEVEL_HE = { easy: 'קל', medium: 'בינוני', hard: 'קשה' };
let bankCache = null;

/** השאלות במאגר — מהעותק שבשרת (אותו קובץ שעמדת הניהול מציגה ממנו את השאלה): מזהה → {title, topic (השם בעברית), level (בעברית)} */
function bankIndex() {
  if (bankCache) return bankCache;
  const out = new Map();
  try {
    const topics = new Map((JSON.parse(ASSETS['/bank-topics.json'] || '{}').topics || []).map(t => [t.id, t.title]));
    for (const [id, q] of Object.entries(JSON.parse(ASSETS['/bank-preview.json'] || '{}'))) {
      out.set(id, { title: q.title || id, topic: topics.get(q.topic) || q.topic || '', level: LEVEL_HE[q.level] || q.level || '', app: 'dsviz' });
    }
    // "מודלים חישוביים": אס"ד, אסל"ד, אוטומט מחסנית, מכונת טיורינג (המזהים שלהם לא מתנגשים במזהים של DSViz)
    const autoTopics = new Map((JSON.parse(ASSETS['/automata-topics.json'] || '{}').topics || []).map(t => [t.id, t.title]));
    for (const [id, q] of Object.entries(JSON.parse(ASSETS['/automata-preview.json'] || '{}'))) {
      if (!out.has(id)) out.set(id, { title: q.title || id, topic: autoTopics.get(q.topic) || q.topic || '', level: LEVEL_HE[q.level] || q.level || '', app: 'automata' });
    }
  } catch (e) {
    console.error('bank index', e && e.message);
  }
  return (bankCache = out);
}

/** "28.11" — התאריך (שעון ישראל) של רגע ISO; לכותרת ברירת המחדל "שיעורי בית 28.11" */
function israelDayMonth(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' }).formatToParts(d).map(x => [x.type, x.value]));
  return `${+p.day}.${+p.month}`;
}

export function homeworkTitle(h) {
  return h.title || ('שיעורי בית ' + israelDayMonth(h.createdAt)).trim();
}

/** שיעורי הבית של איזו תוכנה: "automata" — שאלות של "מודלים חישוביים"; אחרת (גם שיעורי בית ישנים) — "dsviz" */
export function hwApp(h) {
  return h && h.app === 'automata' ? 'automata' : 'dsviz';
}

/** איזו תוכנה שואלת: "מודלים חישוביים" שולחת app=automata (או User-Agent של dsviz-automata); כל השאר — DSViz */
function askingApp(request, url) {
  const q = url && url.searchParams ? url.searchParams.get('app') : '';
  if (q === 'automata' || q === 'dsviz') return q;
  return /dsviz-automata/i.test((request && request.headers && request.headers.get('user-agent')) || '') ? 'automata' : 'dsviz';
}

/** YYYY-MM-DD של יום אמיתי */
function validDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2020 && y <= 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/**
 * שיעורי הבית של תלמיד משויך (לתוסף, יחד עם הציונים): של המורה שלו, לכל התלמידים או לכיתה שלו, מהחדש לישן. לכל שאלה — האם
 * הוגשה (שורה בתקציר עם אותו מזהה במאגר, גם מלפני שיעורי הבית), מתי, והציון. הנוסח (שם, נושא, רמה) — מהעותק של המאגר בשרת
 */
async function homeworkOf(store, teacher, member, app) {
  const list = (await store.query('homework', { where: [['teacher', '==', teacher]] })).filter(h => hwApp(h) === (app || 'dsviz'));
  const bank = bankIndex();
  const byBank = new Map();
  for (const w of workRows(member)) if (w.bankId && !byBank.has(w.bankId)) byBank.set(w.bankId, w);
  return list.filter(h => hwTo(h) === 'students' && (!h.classId || h.classId === (member.classId || '')))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map(h => ({
      id: h._id, title: homeworkTitle(h), due: h.due || '', app: hwApp(h),
      items: (Array.isArray(h.items) ? h.items : []).map(id => {
        const q = bank.get(id) || { title: id, topic: '', level: '' };
        const w = byBank.get(id);
        return { bankId: id, title: q.title, topic: q.topic, level: q.level, done: !!w, at: w ? w.at : '', grade: w ? w.grade : null };
      }),
    }));
}

/**
 * שיעורי בית (המורה, מהדף): op=save — חדשים, או עדכון ({id} — רק של המורה הזה); op=delete — מוחק את שיעורי הבית בלבד
 * (ההגשות והציונים של התלמידים נשארים)
 */
async function homeworkOp(request, env) {
  const u = await teacherUser(request, env);
  const b = await readJson(request);
  const store = db(env);
  const id = clip(b.id, 40);
  const mine = async () => {
    const h = id ? await store.get('homework/' + id) : null;
    if (!h || h.teacher !== u.email) throw new Fail(404, 'not_found', 'שיעורי הבית לא נמצאו (אולי כבר נמחקו).');
    return h;
  };
  if (b.op === 'delete') {
    const h = await mine();
    await store.remove('homework/' + id);
    await touchHomework(env, u.email);
    await log(store, u.email, 'homework.delete', homeworkTitle(h), `${(h.items || []).length} שאלות`);
    return { ok: true };
  }
  if (b.op !== 'save') throw new Fail(400, 'format', 'פעולה לא מוכרת');
  const bank = bankIndex();
  const items = [...new Set((Array.isArray(b.items) ? b.items : []).map(x => clip(x, 80)).filter(Boolean))];
  if (!items.length) throw new Fail(400, 'items', 'בוחרים לפחות שאלה אחת מהמאגר.');
  if (items.length > HW_ITEMS) throw new Fail(400, 'items', `עד ${HW_ITEMS} שאלות בשיעורי בית אחד.`);
  const unknown = items.filter(x => !bank.has(x));
  if (unknown.length) throw new Fail(400, 'items', 'השאלה לא נמצאה במאגר: ' + unknown.slice(0, 3).join(', '));
  const apps = new Set(items.map(x => bank.get(x).app));
  if (apps.size > 1) throw new Fail(400, 'items', 'בשיעורי בית אחד — שאלות של תוכנה אחת: או מבני נתונים, או מודלים חישוביים.');
  const app = apps.has('automata') ? 'automata' : 'dsviz';
  const title = clip(String(b.title == null ? '' : b.title).replace(/\s+/g, ' '), 40);
  const due = clip(b.due, 10);
  if (due && !validDay(due)) throw new Fail(400, 'due', 'תאריך ההגשה לא תקין.');
  // למי: התלמידים שהצטרפו בקוד המורה (לכולם או לכיתה), או מחשבי המעבדה של המורה (כל העמדות — בלי כיתות)
  const to = b.to === 'stations' ? 'stations' : 'students';
  const classId = to === 'stations' ? '' : clip(b.classId, 40);
  if (classId) {
    const c = await store.get('classes/' + classId);
    if (!c || c.teacher !== u.email) throw new Fail(404, 'not_found', 'הכיתה לא נמצאה.');
  }
  const at = nowIso();
  if (id) {
    await mine();
    await store.update('homework/' + id, { to, classId, items, title, due, app, updatedAt: at });
    await touchHomework(env, u.email);
    return { ok: true, id };
  }
  const all = await store.query('homework', { where: [['teacher', '==', u.email]] });
  if (all.length >= HW_MAX) throw new Fail(400, 'limit', `אפשר לשמור עד ${HW_MAX} שיעורי בית. מוחקים שיעורי בית ישנים (ההגשות והציונים נשארים) — ואז יוצרים חדשים.`);
  const nid = timeId();
  await store.set('homework/' + nid, { teacher: u.email, to, classId, items, title, due, app, createdAt: at, updatedAt: at });
  await touchHomework(env, u.email);
  await log(store, u.email, 'homework.create', title || 'שיעורי בית', `${items.length} שאלות` + (to === 'stations' ? ' · למחשבי המעבדה' : classId ? '' : ' · לכל התלמידים'));
  return { ok: true, id: nid };
}

/**
 * המאגר לעמדת הניהול בתוכנה (בחירת שאלות לשיעורי בית, בלי דפדפן): הנושאים והשאלות — מזהה, שם, נושא, רמה (בלי הנוסח).
 * עם ‎?id=‎ — הנוסח של שאלה אחת, כמו שהתלמיד רואה אותה (lang=cs — הגרסה של C#)
 */
async function bankForDesk(request, env, url) {
  await teacherUser(request, env);
  // "מודלים חישוביים" (app=automata / User-Agent): המאגר של האוטומטים; כל השאר — המאגר של מבני הנתונים
  const automata = askingApp(request, url) === 'automata';
  const all = JSON.parse(ASSETS[automata ? '/automata-preview.json' : '/bank-preview.json'] || '{}');
  const id = clip(url.searchParams.get('id'), 80);
  if (id) {
    const q = all[id] || JSON.parse(ASSETS[automata ? '/bank-preview.json' : '/automata-preview.json'] || '{}')[id];
    if (!q) throw new Fail(404, 'not_found', 'השאלה לא נמצאה במאגר.');
    const v = (url.searchParams.get('lang') === 'cs' ? q.cs : q.java) || q.java || q.cs || {};
    const qq = v.q || {};
    const text = [qq.intro || ''].concat((Array.isArray(qq.sections) ? qq.sections : []).map(x => (x.label ? x.label + '. ' : '') + (x.text || '')))
      .filter(Boolean).join('\n\n');
    return { ok: true, id, title: q.title || id, text };
  }
  const topics = (JSON.parse(ASSETS[automata ? '/automata-topics.json' : '/bank-topics.json'] || '{}').topics || []).map(t => ({ id: t.id, title: t.title }));
  return { ok: true, app: automata ? 'automata' : 'dsviz', topics,
    questions: Object.entries(all).map(([qid, q]) => ({ id: qid, title: q.title || qid, topic: q.topic || '', level: q.level || '' })) };
}

// ------------------------------------------------------------------ קישור להורדה של סרטון ההרצה

export const SHARE_DAYS = 30;
const SHARE_MAX = 6 * 1024 * 1024;   // הסרטון כמו שהוא (לפני דחיסה)

/**
 * כמה אפשר — כדי שהמקום (KV החינמי: 1GB, 1,000 כתיבות ביום) לעולם לא ייגמר: כל סרטון נשמר דחוס (פי 6 בערך) ונמחק לבד אחרי
 * 30 יום; עד 10 קישורים ביום לכל משתמש / עמדה, עד 200 ביום לכולם (3 כתיבות לקישור — 600 מתוך 1,000), ועד 600MB בסך הכול
 * בשלושים הימים האחרונים. כשמגיעים לגבול — הסבר, ושומרים כקובץ. ב-Cloudflare החינמי אין חיוב: בגבול פשוט לא נוצר קישור.
 * אפשר לשנות בלי קוד: SHARE_USER_DAY, SHARE_ALL_DAY, SHARE_TOTAL_MB
 */
function shareLimits(env) {
  const n = (v, d) => (Number(v) > 0 ? Number(v) : d);
  return { user: n(env.SHARE_USER_DAY, 10), all: n(env.SHARE_ALL_DAY, 200), total: n(env.SHARE_TOTAL_MB, 600) * 1024 * 1024 };
}

const shareDay = (back = 0) => new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);

async function gzip(text) {
  const cs = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(cs).arrayBuffer());
}

async function gunzip(bytes) {
  const ds = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(ds).text();
}

/**
 * "קישור להורדה" בחלון ההרצה הוויזואלית: הסרטון (SVG שהתוכנה יצרה) נשמר דחוס בשרת שלנו ל-30 יום, ומקבלים קישור (‎/s/<id>‎)
 * שמוריד אותו. רק למי שמחובר במחשב (מורה / תלמיד / עמדת מחשב) — לא אחסון פתוח לכל אחד. בלי שירות חיצוני: הקוד של התלמיד לא יוצא.
 */
async function shareVideo(request, env) {
  const u = await pluginUser(request, env, true);
  const b = await readJson(request, SHARE_MAX + 4096);
  const svg = String(b.svg || '');
  if (!/^(<\?xml[^>]*>\s*)?<svg[\s>]/.test(svg) || !svg.slice(0, 4000).includes('DSViz — הרצה ויזואלית')) throw new Fail(400, 'format', 'זה לא סרטון של DSViz.');
  if (svg.length > SHARE_MAX) throw new Fail(413, 'too_big', 'הסרטון גדול מדי לקישור. שומרים אותו כקובץ ושולחים בדרך אחרת.');
  const kv = env.STATS && typeof env.STATS.put === 'function' ? env.STATS : null;
  if (!kv) throw new Fail(503, 'unavailable', 'יצירת קישור לא זמינה כרגע. שומרים את הסרטון כקובץ.');
  const lim = shareLimits(env);
  const who = String(u.subject || u.machine || 'x');
  const userKey = 'sharen:' + shareDay() + ':' + who;
  const mine = +(await kv.get(userKey)) || 0;
  if (mine >= lim.user) throw new Fail(429, 'limit', 'היום כבר נוצרו ' + lim.user + ' קישורים מהחשבון הזה. מחר אפשר שוב — ובינתיים שומרים את הסרטון כקובץ.');
  const days = await Promise.all(Array.from({ length: SHARE_DAYS }, (_, i) => kv.get('sharebytes:' + shareDay(i))));
  const today = JSON.parse(days[0] || '{"n":0,"bytes":0}');
  const total = days.reduce((t, d) => t + (d ? +JSON.parse(d).bytes || 0 : 0), 0);
  const data = await gzip(svg);
  if (today.n >= lim.all || total + data.length > lim.total) {
    throw new Fail(429, 'full', 'המקום לקישורים מלא כרגע (קישורים ישנים נמחקים לבד אחרי ' + SHARE_DAYS + ' יום). בינתיים שומרים את הסרטון כקובץ ושולחים אותו.');
  }
  const name = (clip(b.name, 120).replace(/[\\/:*?"<>|\r\n]+/g, '_').trim() || 'DSViz-video.svg').replace(/(\.svg)?$/i, '.svg');
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const id = [...bytes].map(x => ABC[x % ABC.length]).join('');
  await kv.put('share:' + id, data, { expirationTtl: SHARE_DAYS * 86400, metadata: { name, at: nowIso(), gz: 1 } });
  await kv.put(userKey, String(mine + 1), { expirationTtl: 2 * 86400 });
  await kv.put('sharebytes:' + shareDay(), JSON.stringify({ n: today.n + 1, bytes: (+today.bytes || 0) + data.length }), { expirationTtl: (SHARE_DAYS + 1) * 86400 });
  return { ok: true, url: new URL(request.url).origin + '/s/' + id, days: SHARE_DAYS };
}

const escHtml = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * קישור לסרטון (‎/s/<id>‎): דף שמנגן את הסרטון בכל דפדפן (מותאם לגודל המסך), עם כפתור "הורדה".
 * ‎?raw=1‎ — הסרטון עצמו (בתוך הדף), ‎?dl=1‎ — הורדה כקובץ. הסרטון תמיד בארגז חול (CSP sandbox): הסקריפט של הכפתורים רץ, אבל
 * בלי גישה לכתובת של השרת.
 */
export async function serveShare(env, id, mode = '') {
  const kv = env.STATS && typeof env.STATS.getWithMetadata === 'function' ? env.STATS : null;
  const got = kv && /^[A-Za-z0-9]{8,24}$/.test(id) ? await kv.getWithMetadata('share:' + id, { type: 'arrayBuffer' }) : null;
  if (!got || got.value == null) {
    return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DSViz</title>'
      + '<body dir="rtl" style="font-family:system-ui,sans-serif;padding:40px">'
      + '<h2>הקישור לא נמצא</h2><p>אולי עברו ' + SHARE_DAYS + ' יום מאז שנוצר. מבקשים מי ששלח אותו ליצור קישור חדש.</p></body>',
      { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  }
  const meta = got.metadata || {};
  const name = meta.name || 'DSViz-video.svg';
  const svg = meta.gz ? await gunzip(new Uint8Array(got.value)) : new TextDecoder().decode(got.value);
  const sandbox = "sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:";
  if (mode === 'raw' || mode === 'dl') {
    const h = { 'content-type': 'image/svg+xml; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' };
    if (mode === 'dl') {
      h['content-disposition'] = `attachment; filename="DSViz-video.svg"; filename*=UTF-8''${encodeURIComponent(name)}`;
      h['content-security-policy'] = sandbox;
    } else {
      h['content-security-policy'] = sandbox + "; frame-ancestors 'self'";
    }
    return new Response(svg, { status: 200, headers: h });
  }
  const head = svg.slice(0, 600);
  const w = +((/\swidth="(\d+)"/.exec(head) || [])[1]) || 1400;
  const ht = +((/\sheight="(\d+)"/.exec(head) || [])[1]) || 800;
  const title = ((/<title>([^<]*)<\/title>/.exec(svg.slice(0, 2000)) || [])[1] || name.replace(/\.svg$/i, '')).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const page = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escHtml(title)}</title><meta name="robots" content="noindex">
<style>
html,body{margin:0;height:100%;background:#f4f6fa;font-family:system-ui,"Segoe UI",Arial,sans-serif;color:#1d2939}
header{display:flex;align-items:center;gap:12px;padding:10px 16px;background:#fff;border-bottom:1px solid #e4e7ec}
h1{font-size:16px;margin:0;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hint{font-size:13px;color:#667085}
a.dl{background:#2f6fed;color:#fff;text-decoration:none;padding:7px 14px;border-radius:8px;font-size:14px;font-weight:600}
#stage{position:relative;margin:12px auto;overflow:hidden;background:#fff;border-radius:10px;box-shadow:0 1px 4px rgba(16,24,40,.12)}
#stage iframe{position:absolute;top:0;left:0;border:0;transform-origin:0 0}
@media (max-width:700px){.hint{display:none}h1{font-size:14px}}
</style></head><body>
<header><h1>${escHtml(title)}</h1><span class="hint">רווח — עצירה / המשך · חצים — צעד קודם / הבא</span><a class="dl" href="?dl=1">הורדה</a></header>
<div id="stage"><iframe src="?raw=1" width="${w}" height="${ht}" title="${escHtml(title)}"></iframe></div>
<script>
(function(){var W=${w},H=${ht},st=document.getElementById('stage'),f=st.querySelector('iframe');
function fit(){var aw=window.innerWidth-24,ah=window.innerHeight-document.querySelector('header').offsetHeight-24;
var s=Math.min(aw/W,ah/H,1.6);if(s<0.2)s=0.2;st.style.width=Math.round(W*s)+'px';st.style.height=Math.round(H*s)+'px';f.style.transform='scale('+s+')';}
window.addEventListener('resize',fit);fit();f.addEventListener('load',function(){try{f.focus();}catch(e){}});})();
</script></body></html>`;
  return new Response(page, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'private, max-age=3600',
    },
  });
}

/** למי נשלחו שיעורי הבית: 'students' (גם כל מה שנשמר לפני שהייתה בחירה) או 'stations' — מחשבי המעבדה */
function hwTo(h) {
  return h && h.to === 'stations' ? 'stations' : 'students';
}

/**
 * מחשב מעבדה: כל שיעור יושבים בו תלמידים אחרים. התוכנה מציגה שאלות שנשלחו רק אם פותחים אותן תוך כמה דקות (LabHomework — נשמר במחשב,
 * לפי "at"); כאן — שמחשב שהיה כבוי, או שחוזר למצב הקודם בכל הדלקה, לא יקבל שאלות ישנות. שלושה ימים: שולחים גם לפני סוף שבוע
 */
const LAB_DAYS = 3;
const recent = h => Date.now() - Date.parse(h.updatedAt || h.createdAt || '') < LAB_DAYS * 86400000;

/**
 * עמדת מחשב (מחשב במעבדה שמחובר בקוד המורה): שיעורי הבית שהמורה שלה שלח למחשבי המעבדה, מהחדש לישן. "הוגשה" — יש מהעמדה הזו הגשה
 * של אותה שאלה מאז שהמורה שלח (ולא של הכיתה הקודמת שישבה כאן היום, כשאותה שאלה נשלחת שוב), שעוד לא נמחקה (סוף היום). הנוסח — מהעותק של המאגר בשרת
 */
async function stationHomework(request, env) {
  const r = await pluginUser(request, env);
  if (r.kind !== 'station' || !r.station) throw new Fail(403, 'station', 'הפעולה הזו לעמדת מחשב של כיתה.');
  const store = db(env);
  const teacher = r.station.teacher;
  const t = await store.get('teachers/' + teacher);
  // היום — כי ההגשות מעמדה נמחקות בחצות, ואז השאלה שוב "להגשה"
  const stamp = homeworkStamp(t && t.homeworkAt, askingApp(request), teacher, r.station.id, new Date(endOfDayIsrael(Date.now())).toISOString());
  if (await sameStamp(request, stamp)) return { ok: true, same: true, stamp };
  const [list, subs] = await Promise.all([
    store.query('homework', { where: [['teacher', '==', teacher]] }),
    store.query('submissions', { where: [['teacher', '==', teacher], ['station', '==', r.station.id]] }),
  ]);
  const done = new Map();
  for (const x of subs) if (!expired(x) && x.exercise && x.exercise.bankId && String(x.createdAt || '') > (done.get(x.exercise.bankId) || '')) done.set(x.exercise.bankId, x.createdAt);
  const sentAt = h => h.updatedAt || h.createdAt || '', doneAt = (id, h) => (done.get(id) || '') >= sentAt(h) ? done.get(id) || '' : '';
  const bank = bankIndex();
  return {
    ok: true, stamp, teacher: { name: (t && t.name) || '', school: (t && t.school) || '' },
    homework: list.filter(h => hwTo(h) === 'stations' && hwApp(h) === askingApp(request) && recent(h)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map(h => ({
      id: h._id, title: homeworkTitle(h), due: h.due || '', app: hwApp(h), at: sentAt(h),
      items: (Array.isArray(h.items) ? h.items : []).map(id => {
        const q = bank.get(id) || { title: id, topic: '', level: '' }, at = doneAt(id, h);
        return { bankId: id, title: q.title, topic: q.topic, level: q.level, done: !!at, at, grade: null };
      }),
    })),
  };
}

async function myStudent(request, env) {
  const u = await studentUser(request, env);
  return Object.assign({ ok: true }, await studentState(env, u.email));
}

export const _test = { reset() { lastPurge = 0; } };

export const CLASSROOM_ROUTES = {
  'GET /v1/student/state': myStudent,
  'POST /v1/student/mode': studentMode,
  'POST /v1/student/join': studentJoin,
  'POST /v1/student/leave': studentLeave,
  'POST /v1/student/register': studentRegister,
  'GET /v1/student/work': studentWork,
  'POST /v1/station/homework': stationHomework,
  'POST /v1/student/work': studentWork,
  'POST /v1/submit': submit,
  'POST /v1/teacher/summary': teacherSummary,
  'POST /v1/teacher/panel': teacherPanel,
  'POST /v1/teacher/station/release': teacherReleaseStation,
  'POST /v1/teacher/student/release': teacherReleaseStudent,
  'GET /v1/me/console': consoleData,
  'GET /v1/me/bank': bankForDesk,
  'GET /v1/me/submissions': listSubmissions,
  'GET /v1/me/submission': getSubmission,
  'POST /v1/me/submission/delete': deleteSubmission,
  'POST /v1/me/submission/grade': gradeSubmission,
  'POST /v1/me/station/release': releaseStation,
  'POST /v1/me/station/rename': renameStation,
  'POST /v1/me/class': classOp,
  'POST /v1/me/member': memberOp,
  'POST /v1/me/settings': teacherSettings,
  'POST /v1/me/homework': homeworkOp,
  'POST /v1/me/share': shareVideo,
};
