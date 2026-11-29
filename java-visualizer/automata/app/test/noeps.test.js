'use strict';
/*
 * "התוכנה בונה" כשמסעי ε כבויים (lang/noeps.js): כל אוטומט מחסנית ואסל"ד שנבנה מנוסחה הוא בלי מסעי ε, ומקבל בדיוק את השפה.
 * שלושה מקורות לנוסחאות: (1) כל נוסחה שמופיעה בבדיקות, בתסריטי הדפדפן, בתבניות, בדוגמאות ובמאגר (נאספות מהקבצים עצמם),
 * (2) רשימה קבועה של משפחות, (3) דגימה אקראית עם זרע קבוע מהדקדוק. לכל נוסחה: המכונה של "כבוי" מול בדיקת השייכות (oracle)
 * ומול המכונה של "דלוק", על כל המילים הקצרות; בלי הרצה שלא הוכרעה; והמכונה תקינה כשההגדרה כבויה.
 * וגם: כשההגדרה דלוקה הבנייה לא השתנתה (טביעת אצבע של המכונות מלפני השינוי).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const L = require('../js/lang/index.js');
const S = require('../js/sim.js');
const M = require('../js/model.js');

const APP = path.resolve(__dirname, '..');
const OFF = { eps: false }, ON = { eps: true };
const lenFor = (k) => (k <= 2 ? 10 : k === 3 ? 7 : k === 4 ? 6 : 5);       // אורך המילים לפי גודל הא"ב
const labels = (m) => m.transitions.reduce((n, t) => n + t.labels.length, 0);

/** כל מחרוזת בקבצים שהיא נוסחה חוקית. */
function collect() {
  const out = new Map();
  const add = (s, src) => {
    s = String(s).trim();
    if (!s || s.length > 120 || out.has(s) || !/[\^|*∪ⁿ∈{+]|w|פלינדרום|מאוזנת|מכילה|מסתיימת|מתחילה/.test(s)) return;
    try { const ast = L.parse(s); out.set(s, { ast, cls: L.analyze(ast).cls, src }); } catch (e) { /* לא נוסחה */ }
  };
  const files = [];
  for (const d of ['test', 'e2e', 'js', 'js/lang']) for (const f of fs.readdirSync(path.join(APP, d))) if (f.endsWith('.js') && f !== 'noeps.test.js') files.push(path.join(APP, d, f));
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8'), re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
    for (let m; (m = re.exec(text));) { const raw = m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]; let s; try { s = JSON.parse('"' + raw.replace(/\\'/g, "'").replace(/"/g, '\\"') + '"'); } catch (e) { s = raw; } add(s, path.basename(f)); }
  }
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(path.join(APP, '..', 'bank'))) if (f.endsWith('.json') && !f.endsWith('topics.json')) for (const s of JSON.parse(fs.readFileSync(f, 'utf8')).question.sections) if (s.language) add(s.language, 'bank');
  return out;
}
const CORPUS = collect();

/**
 * המכונה של "כבוי" מול בדיקת השייכות ומול המכונה של "דלוק", על כל המילים עד האורך (עץ הרישות: מצב המכונה אחרי רישא משותף לכל
 * ההמשכים). sim: גם ההרצה של הכלי (sim.js) על כל מילה, ואסור שתיעצר במגבלה. מחזיר { words, diffs, limits }.
 */
function compare(ast, off, on, maxLen, sim) {
  const A = ast.alphabet.slice().sort(), diffs = [];
  const so = L.pdaStepper(L.pdaCompile(off)), Pon = on ? L.pdaCompile(on) : null, sn = Pon && L.pdaStepper(Pon);
  let words = 0, limits = 0;
  const rec = (w, co, cn) => {
    words++;
    const want = L.accepts(ast, w);
    assert.notEqual(co, L.PDA_INEXACT, 'בלי מסעי ε הסגור תמיד סופי');
    const gotOff = so.accepts(co), gotOn = !Pon ? want : cn === L.PDA_INEXACT ? L.pdaAccepts(Pon, w) : sn.accepts(cn);
    if (gotOff !== want || gotOn !== want) diffs.push({ w, want, gotOff, gotOn });
    if (sim) { const r = S.run(off, w, { record: false }).result; if (r === 'limit') limits++; else if ((r === 'accept') !== want) diffs.push({ w, want, sim: r }); }
    if (w.length >= maxLen || diffs.length > 3) return;
    for (const c of A) rec(w + c, so.step(co, c), !Pon || cn === L.PDA_INEXACT ? cn : sn.step(cn, c));
  };
  rec('', so.start(), sn ? sn.start() : null);
  return { words, diffs, limits };
}

/** בונה בשני המצבים ובודק הכול. מחזיר { off, on, words } או null אם אין בנייה (בשני המצבים). */
function both(f, ast, stat) {
  const on = L.build(ast, ON), off = L.build(ast, OFF);
  assert.equal(off.ok, on.ok, f + ': בלי מסעי ε יש בנייה בדיוק כשיש בנייה עם מסעי ε' + (off.ok ? '' : ' (' + off.reason + ')'));
  if (!off.ok) { assert.notEqual(off.needsEps, true, f); return null; }
  assert.equal(off.machine.type, on.machine.type, f);
  if (off.machine.type !== 'pda') return { off, on, words: 0 };
  assert.equal(M.epsMovesIn(off.machine).length, 0, f + ': אין מעבר שלא קורא אות');
  assert.deepEqual(M.validate(off.machine, OFF).filter((i) => i.level === 'error'), [], f + ': תקינה כשמסעי ε כבויים');
  assert.deepEqual(M.validate(off.machine, OFF).filter((i) => i.code === 'UNREACHABLE'), [], f + ': אין מצבים שלא מגיעים אליהם');
  for (const t of off.machine.transitions) for (const l of t.labels) assert.ok(l.read !== '' && l.pop !== 'Z' && !l.push.includes('Z'), f + ': כל כלל קורא אות, ואף כלל לא נוגע ב-Z');
  const c = compare(ast, off.machine, on.machine, lenFor(ast.alphabet.length), true);
  assert.deepEqual(c.diffs, [], f + ': אותה שפה כמו הנוסחה וכמו המכונה עם מסעי ε');
  assert.equal(c.limits, 0, f + ': אין הרצה שלא הוכרעה');
  if (stat) { stat.n++; stat.words += c.words; stat.on += on.machine.states.length; stat.off += off.machine.states.length; stat.max = Math.max(stat.max, off.machine.states.length); }
  return { off, on, words: c.words };
}

test('כל הנוסחאות שבבדיקות, בתסריטים, בתבניות, בדוגמאות ובמאגר: אוטומט מחסנית בלי מסעי ε, שקול לנוסחה ולבנייה עם מסעי ε', () => {
  const stat = { n: 0, words: 0, on: 0, off: 0, max: 0 }, seen = new Set();
  let cf = 0;
  for (const [f, x] of CORPUS) {
    if (x.cls !== 'cf' && x.cls !== 'cfany') continue;
    cf++;
    const key = L.pretty(x.ast).text;           // אותה נוסחה בכתיבים שונים נבדקת פעם אחת
    if (seen.has(key)) { const r = L.build(x.ast, OFF); if (r.ok) assert.equal(M.epsMovesIn(r.machine).length, 0, f); continue; }
    seen.add(key);
    both(f, x.ast, stat);
  }
  assert.ok(CORPUS.size >= 400 && cf >= 130, 'נאספו ' + CORPUS.size + ' נוסחאות, ' + cf + ' חסרות הקשר');
  assert.ok(stat.n >= 80 && stat.words > 150000, JSON.stringify(stat));
  assert.ok(stat.off <= stat.on * 1.1, 'המכונות בלי מסעי ε לא גדולות יותר בסך הכול: ' + JSON.stringify(stat));
});

test('המכונות המוכרות בלי מסעי ε: מספר המצבים, והסמל המסומן', () => {
  const m = (f) => { const r = L.build(L.parse(f), OFF); assert.ok(r.ok, f + ': ' + r.reason); return r; };
  const table = {                    // נוסחה: [מצבים, כללים, אלפבית המחסנית]
    'a^n b^n': [4, 6, 'ZAX'], 'a^n b^n | n >= 1': [4, 6, 'ZAX'], 'a^n b^2n': [4, 5, 'ZAX'], 'a^2n b^n': [5, 7, 'ZAX'], 'a^n b^m | n <= m': [4, 8, 'ZAX'], 'a^n b^m | n < m': [4, 7, 'ZAX'],
    'a^n b^m | n >= m': [2, 3, 'ZA'], 'a^n b^m | n > m': [3, 4, 'ZA'], 'a^n b^m | n != m': [5, 9, 'ZAX'], 'a^n b^m | 2n = 3m': [6, 7, 'ZAX'], 'a^n b^m c^m d^n': [6, 15, 'ZABXY'], 'a^n b^n c^m d^m': [7, 13, 'ZAX'],
    'w w^R': [4, 12, 'ZABXY'], 'w c w^R': [4, 10, 'ZABXY'], 'w ∈ {a,b}* | פלינדרום': [4, 16, 'ZABXY'], 'w ∈ {(,)}* | מאוזנת': [2, 4, 'ZAX'], 'a^n b^m c^(n+m)': [6, 15, 'ZNMXY'], 'a^(n+m) b^n': [4, 7, 'ZNX'], 'a^n b^n ∪ b^n a^n': [6, 12, 'ZAX'],
  };
  for (const f in table) { const r = m(f).machine; assert.deepEqual([r.states.length, labels(r), r.stackAlphabet.join('')], table[f], f); }
  // aⁿbⁿ: ה-a הראשון דוחף X, כל a נוסף דוחף A, וה-b ששולף את X מגיע למצב המקבל. המילה הריקה: המצב ההתחלתי מקבל
  const r = m('a^n b^n'), x = r.machine, edge = (a, b) => { const t = x.transitions.find((e) => M.stateName(x, e.from) === a && M.stateName(x, e.to) === b); return t ? t.labels.map((l) => M.formatLabel('pda', l)).join(' | ') : null; };
  assert.deepEqual(x.states.map((s) => s.name + (s.accepting ? '*' : '')), ['q0*', 'q1', 'q2', 'q3*']);
  assert.deepEqual([edge('q0', 'q1'), edge('q1', 'q1'), edge('q1', 'q2'), edge('q2', 'q2'), edge('q1', 'q3'), edge('q2', 'q3')], ['a,ε/X', 'a,ε/A', 'b,A/ε', 'b,A/ε', 'b,X/ε', 'b,X/ε']);
  assert.equal(r.note, 'X הוא A שנדחף כשהמחסנית ריקה, ולכן הוא תמיד בתחתית. כש-X נשלף, המחסנית שוב ריקה.');
  assert.equal(x.language.note, r.note, 'ההסבר נשמר עם המכונה');
  assert.equal(M.deserialize(M.serialize(x)).machine.language.note, r.note, 'וגם בקובץ');
  assert.match(m('w w^R').note, /^X ו-Y הם A ו-B שנדחפו כשהמחסנית ריקה/);
  assert.equal(m('a^n b^m | n >= m').note, '', 'בלי סמל מסומן אין הסבר');
  assert.equal(L.build(L.parse('a^n b^n'), ON).note, '', 'עם מסעי ε אין סמל מסומן');
  assert.equal(L.build(L.parse('(a|b)*abb'), OFF).note, '');
});

test('ברירת המחדל של build ו-machineFor היא ההגדרה (כבויה), ו-opts.eps גובר עליה', () => {
  const ast = () => L.parse('a^n b^n');
  assert.equal(M.epsMoves(), false);
  assert.equal(M.epsMovesIn(L.build(ast()).machine).length, 0);
  assert.equal(L.build(ast()).machine.states.length, 4);
  assert.equal(L.build(ast(), ON).machine.states.length, 3);
  M.setEpsMoves(true);
  try {
    assert.equal(L.build(ast()).machine.states.length, 3, 'דלוקה: הבנייה הקלאסית');
    assert.ok(M.epsMovesIn(L.machineFor(ast())).length > 0);
    assert.equal(M.epsMovesIn(L.build(ast(), OFF).machine).length, 0);
  } finally { M.setEpsMoves(false); }
  // חלקים של איחוד נבנים באותו מצב כמו השלם
  assert.ok(M.epsMovesIn(L.machineFor(L.parse('a^n b^n ∪ b^n a^n'), ON)).length > 0);
  assert.equal(M.epsMovesIn(L.machineFor(L.parse('a^n b^n ∪ b^n a^n'), OFF)).length, 0);
  // אס"ד ומכונת טיורינג לא תלויים בהגדרה
  for (const f of ['(a|b)*abb', 'a^n b^n c^n']) assert.equal(JSON.stringify(L.build(L.parse(f), OFF).machine.states), JSON.stringify(L.build(L.parse(f), ON).machine.states), f);
});

test('ההמרה הכללית (pdaNoEps): קפיצות, דחיפה מראש ו-ε,Z/Z; שליפה בלי קריאה נדחית', () => {
  const pda = (edges, acc) => {
    const m = M.createMachine('pda', { alphabet: ['a', 'b'], stackAlphabet: ['Z', 'A'] });
    const names = Array.from(new Set(edges.flatMap((e) => [e[0], e[1]])));
    for (const n of names) M.addState(m, { id: n, name: n, accepting: acc.includes(n) });
    for (const [from, to, text] of edges) M.addTransition(m, from, to, M.parseLabels('pda', text, ON).labels);
    return m;
  };
  const same = (m, z, len) => { for (const w of L.words(['a', 'b'], len)) assert.equal(S.run(z, w).result, S.run(m, w).result, '"' + w + '"'); };
  // הכתיב של הדוגמאות (a,Z/AZ | a,A/AA) עם ε,Z/Z בסוף
  const classic = pda([['p', 'p', 'a,Z/AZ | a,A/AA'], ['p', 'q', 'b,A/ε'], ['q', 'q', 'b,A/ε'], ['q', 'f', 'ε,Z/Z'], ['p', 'f', 'ε,Z/Z']], ['f']);
  const z = L.pdaNoEps(classic);
  assert.ok(z && !M.epsMovesIn(z).length);
  assert.equal(z.states.length, 4);
  same(classic, z, 9);
  // דחיפה מראש (ε,ε/A) מתמזגת למעבר הקורא הבא: aⁿbⁿ⁺¹
  const pre = pda([['s', 'p', 'ε,ε/A'], ['p', 'p', 'a,ε/A'], ['p', 'q', 'ε,ε/ε'], ['q', 'q', 'b,A/ε'], ['q', 'f', 'ε,Z/Z']], ['f']);
  const z2 = L.pdaNoEps(pre);
  assert.ok(z2 && !M.epsMovesIn(z2).length);
  same(pre, z2, 9);
  assert.equal(S.run(z2, 'b').result, 'accept');
  assert.equal(S.run(z2, 'ab').result, 'reject');
  // שליפה בלי קריאה (ε,A/ε): לא מהסוגים שההמרה יודעת, ולכן null (ולא מכונה שגויה)
  assert.equal(L.pdaNoEps(pda([['p', 'p', 'a,ε/AA'], ['p', 'q', 'ε,ε/ε'], ['q', 'r', 'b,A/ε'], ['r', 'q', 'ε,A/ε'], ['q', 'f', 'ε,Z/Z']], ['f'])), null);
  // לולאת ε שדוחפת: null
  assert.equal(L.pdaNoEps(pda([['p', 'p', 'ε,ε/A | a,A/ε'], ['p', 'f', 'ε,Z/Z']], ['f'])), null);
  // מכונה שנדחתה לא מוצגת: build אומר במדויק שצריך מסעי ε רק כשיש בנייה איתם
  assert.match(L.NEEDS_EPS, /רק אוטומט מחסנית עם מסעי ε/);
});

function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** נוסחה אקראית מהדקדוק: זוגות מקושרים (כל היחסים, מקדמים וקבועים), חזקות בכמה משתנים, תבניות, תכונות, איחוד, שרשור ו"או". */
function gen(rand) {
  const pick = (a) => a[Math.floor(rand() * a.length)], int = (n) => Math.floor(rand() * n);
  const rel2 = (x, y) => pick([x + ' = ' + y, x + ' != ' + y, x + ' < ' + y, x + ' > ' + y, x + ' <= ' + y, x + ' >= ' + y,
    x + ' = ' + y + ' + ' + (1 + int(2)), x + ' >= ' + y + ' + ' + (1 + int(2)), x + ' <= ' + y + ' + ' + (1 + int(2)), x + ' + ' + (1 + int(2)) + ' = ' + y, x + ' + 1 < ' + y, x + ' != ' + y + ' + 1',
    '2' + x + ' = ' + y, x + ' = 2' + y, '2' + x + ' = 3' + y, '2' + x + ' <= ' + y, x + ' >= 2' + y, x + ' < 2' + y, '3' + x + ' != ' + y, '2' + x + ' >= 3' + y + ' + 1', x + ' <= 3' + y, '2' + x + ' != 3' + y, '2' + x + ' > ' + y + ' + 1', '2' + x + ' + 1 <= 3' + y]);
  const one = (v) => pick(['', '', '', ', ' + v + ' >= ' + (1 + int(2)), ', ' + v + ' mod 2 = ' + int(2), ', ' + v + ' mod 3 = ' + int(3), ', ' + v + ' != ' + int(3), ', ' + v + ' > ' + int(3)]);
  const ex = (v) => pick([v, v, v, '2' + v, '(' + v + '+1)', '(2' + v + '+1)', '3' + v, '(' + v + '+2)']);
  const W = (c) => pick([c, c, c, c, '(' + c + pick(['a', 'b', 'c', c]) + ')']);
  const links = () => {
    const shape = int(9);
    if (shape === 0) return 'a^' + ex('n') + ' b^' + ex('n') + one('n').replace(', ', ' | ');
    if (shape === 1) return W('a') + '^' + ex('n') + ' ' + W('b') + '^' + ex('m') + ' | ' + rel2('n', 'm') + one('n') + one('m');
    if (shape === 2) return 'a^n b^m c^m d^n' + (int(2) ? '' : ' | ' + pick(['n >= 1', 'm >= 1', 'n mod 2 = 0', 'm != 1', 'n != 0, m > 1']));
    if (shape === 3) return 'a^n b^m c^k d^l | ' + rel2('n', 'l') + ', ' + rel2('m', 'k') + one(pick(['n', 'm', 'k', 'l']));
    if (shape === 4) return 'a^n b^m c^k d^l | ' + rel2('n', 'm') + ', ' + rel2('k', 'l') + one(pick(['n', 'm', 'k', 'l']));
    if (shape === 5) return 'a^n b^m c^k | ' + rel2('n', 'k') + one('m') + one('n');
    if (shape === 6) return pick(['a* ', 'c^2 ', 'b ', '']) + 'a^n ' + pick(['c ', 'c* ', 'c^k ', '']) + 'b^m' + pick([' c*', ' a', ' c^2', '']) + ' | ' + rel2('n', 'm') + one('n');
    if (shape === 7) return 'a^n b^m c^k | ' + rel2('m', 'k') + one('n') + one('k');
    return 'a^n b^n c^m d^m' + pick(['', ' | n >= 1', ' | m mod 2 = 1', ' | n != 2, m >= 1']);
  };
  const vec = () => pick(['a^(n+m) b^n', 'a^n b^m c^(n+m)', 'a^n b^(n+m) c^m', 'a^(n+m) b^(n-m) | n >= m', 'a^n b^m c^k | k = n+m' + one('m'), 'a^(2n) b^(n+1)', 'a^n b^m c^(n+m) | n%2=0', 'a^n b^m c^(n+m) | (n+m)%2=0',
    'a^(n+m) b^m c^(n+k) d^k', 'a^(n+m+1) b^n', 'a^(2n+m) b^(m+1)', 'a^n b^(2n+m)', 'a^(n+1) b^m c^(n+m)', 'a^n b^m c^(2n+m)', 'a^(n+m) b^(n+k) c^(m+k)', 'a^n b^(n+m) c^(m+1)', 'a^n b^m c^(n+m) | m >= 1', 'a^(n+m) b^n | m%2=1', 'a^n b^m | n <= m, n%2=0', 'a^n b^m c^k | n + m = k, n >= 1', 'a^n b^m | n + 2 >= m, m >= n']);
  const pat = () => pick(['w w^R', 'w c w^R', 'w#w^R', 'w w^R | w ∈ {a,b,c}*', 'w c w^R | w ∈ {a,b}*', 'w#w^R | w ∈ {0,1}*', 'w d w^R | w ∈ {a,b,c}*', 'w ∈ {a,b}* | פלינדרום', 'w ∈ {a,b,c}* | פלינדרום', 'w ∈ {(,)}* | מאוזנת', 'w ∈ {a,b}* | מאוזנת', 'w ∈ {a,b,c}* | מאוזנת']);
  const reg = () => pick(['a*', '(a|b)*abb', 'w ∈ {a,b}* | מסתיימת ב-ba', 'c^k', 'a^n | n%2=0', 'b a*', '(ab)*', 'a^n b^m | n >= 1', 'w ∈ {a,b}* | #a(w) זוגי', 'c+']);
  const simple = () => { const r = rand(); return r < 0.55 ? links() : r < 0.8 ? vec() : pat(); };
  const r = rand();
  if (r < 0.6) return simple();
  if (r < 0.72) return '{' + simple() + '} ∪ {' + pick([simple, reg, links])() + '}';
  if (r < 0.84) return '{' + pick([simple, reg])() + '} · {' + pick([simple, reg, links])() + '}';
  if (r < 0.92) return 'a^n b^m | ' + rel2('n', 'm') + ' או ' + pick([rel2('n', 'm'), 'n >= 3', 'm mod 2 = 0', 'm > 2']);
  return '{' + links() + '} ∪ {' + links() + '} ∪ {' + pat() + '}';
}

test('דגימה אקראית עם זרע קבוע: 300 שפות חסרות הקשר מהדקדוק, כל אחת בלי מסעי ε ושקולה לנוסחה ולבנייה עם מסעי ε', () => {
  const rand = rng(20261129), seen = new Set(), stat = { n: 0, words: 0, on: 0, off: 0, max: 0 }, kinds = { union: 0, concat: 0, blocks: 0, pattern: 0, prop: 0 };
  let tried = 0;
  while (stat.n < 300) {
    assert.ok(++tried < 3000, 'המחולל לא נותן מספיק שפות חסרות הקשר');
    const f = gen(rand);
    if (seen.has(f)) continue;
    seen.add(f);
    const ast = L.parse(f), cls = L.analyze(ast).cls;
    if (cls !== 'cf' && cls !== 'cfany') continue;
    if (both(f, ast, stat)) kinds[ast.kind]++;
  }
  assert.ok(stat.words > 800000, JSON.stringify(stat));
  assert.ok(kinds.union >= 40 && kinds.concat >= 20 && kinds.blocks >= 120 && kinds.pattern + kinds.prop >= 8, JSON.stringify(kinds));
  assert.ok(stat.off < stat.on, 'בממוצע המכונות בלי מסעי ε קטנות יותר: ' + JSON.stringify(stat));
});

test('אסל"ד שנבנה מנוסחה: תמיד בלי מעברי ε. לביטוי רגולרי, כשההגדרה כבויה: האסל"ד של בניית המקומות', () => {
  const dfaOf = (ast) => L.build(ast, OFF).machine;
  const equal = (m, ast) => L.compare(L.minimize(L.determinize(L.nfaFromMachine(m), ast.alphabet)), L.toDFA(ast), 1).equal;
  let n = 0, natural = 0;
  const one = (f, ast) => {
    const d = dfaOf(ast), off = L.nfaOf(ast, d, OFF), on = L.nfaOf(ast, d, ON), trap = M.trapStates(d);
    for (const m of [off, on]) {
      assert.equal(m.type, 'nfa', f);
      assert.equal(M.epsMovesIn(m).length, 0, f + ': בלי מעברי ε');
      assert.deepEqual(M.validate(m, OFF).filter((i) => i.level === 'error'), [], f);
      assert.ok(equal(m, ast), f + ': האסל"ד מקבל בדיוק את השפה (הושווה לאס"ד המינימלי)');
      assert.deepEqual(m.tests, d.tests, f);
    }
    // דלוקה: בדיוק כמו תמיד, האס"ד המינימלי בלי מצב המלכודת
    assert.deepEqual(on.states, d.states.filter((s) => !trap.has(s.id)), f);
    assert.ok(off.states.length <= on.states.length, f + ': לא גדול מהאס"ד המינימלי בלי המלכודת');
    n++;
    if (JSON.stringify(off.transitions.map((t) => t.labels)) !== JSON.stringify(on.transitions.map((t) => t.labels))) natural++;
  };
  for (const [f, x] of CORPUS) if (x.cls === 'regular' && L.build(x.ast, OFF).ok) one(f, x.ast);
  const rand = rng(515), pick = (a) => a[Math.floor(rand() * a.length)];
  const regex = (d) => { const r = rand(); if (d <= 0 || r < 0.3) return pick(['a', 'b', 'a', 'b', 'ε', 'Σ']); if (r < 0.55) return regex(d - 1) + regex(d - 1); if (r < 0.8) return '(' + regex(d - 1) + '|' + regex(d - 1) + ')'; return '(' + regex(d - 1) + ')' + pick(['*', '*', '⁺']); };
  for (let i = 0; i < 300; i++) { const f = regex(3 + (i % 2)); one(f, L.parse(f)); }
  assert.ok(n >= 500 && natural >= 25, n + ' נוסחאות רגולריות, ב-' + natural + ' מהן האסל"ד שונה מהאס"ד');
  // (a|b)*abb: האסל"ד המוכר, 4 מצבים ו-5 אותיות על הקשתות (האס"ד: 8)
  const ast = L.parse('(a|b)*abb'), m = L.nfaOf(ast, dfaOf(ast), OFF);
  assert.deepEqual([m.states.length, labels(m)], [4, 5]);
  assert.equal(M.formatLabels('nfa', m.transitions.find((t) => t.from === t.to).labels), 'a, b');
  assert.equal(labels(L.nfaOf(ast, dfaOf(ast), ON)), 8);
  // "האות השלישית מהסוף היא a": 4 מצבים במקום 8
  const third = L.parse('(a|b)*a(a|b)(a|b)');
  assert.deepEqual([L.nfaOf(third, dfaOf(third), OFF).states.length, L.nfaOf(third, dfaOf(third), ON).states.length], [4, 8]);
});

test('כשמסעי ε דלוקים הבנייה לא השתנתה: טביעת האצבע של המכונות (תבניות ומשפחות) כמו לפני השינוי', () => {
  const list = L.TEMPLATES.map((t) => t.text).concat(['a^n b^m | 2n = 3m', 'a^n b^m | n >= m, n mod 2 = 0', 'a^n b^m c^k d^l | n < l, m = k', 'a^n b^m c^(n+m) | (n+m)%2=0', '{a^n b^n} · {w ∈ {a,b}* | מסתיימת ב-a}', '{w w^R} · {c^n}',
    'a^n b^m | n = m או n != m', 'w ∈ {a,b}* | פלינדרום', 'w c w^R', 'a^(n+m) b^m c^(n+k) d^k', 'a^n b^m | n <= m + 2', 'a^2n b^n', 'a^n b^3n', '(ab)^n c^n']);
  const norm = (m) => JSON.stringify(m, (k, v) => (k === 'id' && typeof v === 'string' && /^t/.test(v) ? undefined : v));     // מזהי הקשתות אקראיים
  const out = list.map((f) => { const r = L.build(L.parse(f), ON); return r.ok ? norm(r.machine) : 'NO ' + r.reason; });
  assert.equal(crypto.createHash('sha1').update(out.join('\n')).digest('hex'), '344fbffcae1f6e4e899027e97bd07adda52046ef');
});
