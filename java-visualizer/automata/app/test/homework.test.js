// "הגשה למורה" מ"מודלים חישוביים" (js/bank/homework.js): מה נשלח — המכונות כטקסט קריא וכ-JSON, המילים, והבדיקה של כל סעיף
const test = require('node:test');
const assert = require('node:assert');
const H = require('../js/bank/homework.js');
const M = require('../js/model.js');

function progressOf(done, work, words) {
  return { sectionDone: (id, l) => !!done[l], work: (id, l) => work[l] || null, words: (id, l) => words[l] || { in: [], out: [] } };
}

test('מכונה: טקסט קריא (סוג, א"ב, מצבים, התחלתי, מקבלים, מעברים) ו-JSON', () => {
  const m = M.createMachine('dfa', { alphabet: ['a', 'b'] });
  const q0 = M.addState(m, { name: 'q0' }), q1 = M.addState(m, { name: 'q1' });
  M.setStart(m, q0.id || q0);
  M.setAccepting(m, (q1.id || q1), true);
  M.addTransition(m, q0.id || q0, q1.id || q1, [{ read: 'a' }]);
  const t = H.machineText(m, M);
  assert.match(t, /DFA/);
  assert.match(t, /א"ב: a, b/);
  assert.match(t, /מצב התחלתי: q0/);
  assert.match(t, /מצבים מקבלים: q1/);
  assert.match(t, /q0 → q1 {3}a/);
});

test('ההגשה: קובץ לכל סעיף, הבדיקה של כל סעיף, ו"הכול עבר" רק כשכל הסעיפים עברו', () => {
  const m = M.createMachine('dfa', { alphabet: ['a'] });
  const s = M.addState(m, { name: 'q0' });
  M.setStart(m, s.id || s);
  const saved = M.serialize ? M.serialize(m) : JSON.stringify(m);
  const q = { id: 'dfa-x', title: 'שאלה', level: 'medium', question: { sections: [{ label: 'א', kind: 'build' }, { label: 'ב', kind: 'words' }, { label: 'ג', kind: 'explain' }] } };
  const deps = { M, deserialize: (x) => (M.deserialize ? M.deserialize(x).machine : JSON.parse(x)), topicTitle: 'אס"ד' };
  const w = H.build(q, progressOf({ א: true }, { א: saved }, { ב: { in: ['a', ''], out: ['b'] } }), deps);
  assert.deepStrictEqual(Object.keys(w.files).sort(), ['סעיף-א.json', 'סעיף-א.txt', 'סעיף-ב.txt'].sort());
  assert.strictEqual(w.main, 'סעיף-א.txt');
  assert.match(w.files['סעיף-ב.txt'], /מילים בשפה: a, ε/);
  assert.strictEqual(w.level, 'בינוני');
  assert.strictEqual(w.topic, 'אס"ד');
  assert.strictEqual(w.check.outputMatch, false);
  assert.match(w.check.output, /סעיף א': עבר בדיקה ✓/);
  assert.match(w.check.output, /סעיף ג': לא סומן/);
  const all = H.build(q, progressOf({ א: true, ב: true, ג: true }, { א: saved }, {}), deps);
  assert.strictEqual(all.check.outputMatch, true);
});

test('סעיף בלי מכונה — "אין מכונה", בלי קובץ', () => {
  const q = { id: 'dfa-y', title: 'שאלה', level: 'easy', question: { sections: [{ label: 'א', kind: 'build' }] } };
  const w = H.build(q, progressOf({}, {}, {}), { M });
  assert.deepStrictEqual(w.files, {});
  assert.match(w.check.output, /אין מכונה/);
});

test('העיגול על "מאגר שאלות": רק שאלות שעוד לא הוגשו, כל אחת פעם אחת, בלי שיעורי בית שהמועד שלהם עבר', () => {
  const H2 = Object.assign(Object.create(H), { mode: 'student', teacher: 'רונית כהן', list: [
    { due: '', items: [{ bankId: 'a', done: false }, { bankId: 'b', done: true }] },
    { due: '2026-05-10', items: [{ bankId: 'a', done: false }, { bankId: 'c', done: false }] },
    { due: '2026-05-01', items: [{ bankId: 'd', done: false }] },
  ] });
  const now = new Date(2026, 4, 10, 23, 0);
  assert.deepStrictEqual(H2.pending(now), { n: 2, text: 'שיעורי בית מהמורה רונית כהן: 2 שאלות להגשה' });
  assert.strictEqual(H2.pending(new Date(2026, 4, 11)).n, 1);
  assert.deepStrictEqual(Object.assign(H2, { mode: '' }).pending(now), { n: 0, text: '' });
});
