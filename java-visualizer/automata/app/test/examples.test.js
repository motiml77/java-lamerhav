'use strict';
/*
 * הדוגמאות המוכנות: חמש לכל סוג, לכל אחת נוסחה, והמכונה מקבלת בדיוק את השפה של הנוסחה שלה.
 * שתי הרשימות: EXAMPLES (מסעי ε דלוקים, כמו קודם) ו-EXAMPLES_NOEPS (כבויים, ברירת המחדל: בלי מעבר ε באסל"ד ובלי קריאה של ε באוטומט מחסנית).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/model.js');
const S = require('../js/sim.js');
const L = require('../js/lang/index.js');
const { EXAMPLES, EXAMPLES_NOEPS } = require('../js/examples.js');

const LISTS = [[EXAMPLES, true, 'דלוקים'], [EXAMPLES_NOEPS, false, 'כבויים']];
const withLang = EXAMPLES.filter((e) => e.language).concat(EXAMPLES_NOEPS.filter((e) => e.language && e.noEps));   // כל מכונה שונה פעם אחת
const accepts = (m, w) => {
  const r = S.run(m, w, { record: false }).result;
  assert.ok(r === 'accept' || r === 'reject', m.id + ': ההרצה של "' + w + '" לא הוכרעה (' + r + ')');
  return r === 'accept';
};

test('יש בדיוק חמש דוגמאות עם נוסחה לכל סוג מכונה, ולכל אחת תיאור ומילים', () => {
  for (const [list, eps, name] of LISTS) {
    for (const type of M.TYPES) assert.equal(list.filter((e) => e.type === type && e.language).length, 5, type + ', מסעי ε ' + name);
    assert.equal(new Set(list.map((e) => e.id)).size, list.length, 'מזהים ייחודיים');
    assert.deepEqual(list.map((e) => e.id), EXAMPLES.map((e) => e.id), 'אותן דוגמאות ובאותו סדר');
    for (const e of list) assert.deepEqual(M.validate(M.deserialize(e).machine, { eps }).filter((i) => i.level === 'error'), [], e.id + ': בלי שגיאות, מסעי ε ' + name);
  }
  for (const e of withLang) {
    assert.ok(e.language.desc && !/[—!]/.test(e.language.desc), e.id + ': תיאור');
    assert.ok(e.tests.length >= 6 && e.tests.length <= 9, e.id + ': 6 עד 9 מילים');
    assert.ok(e.tests.some((t) => t.expect), e.id + ': יש מילה שמתקבלת');
    if (e.id !== 'binary-inc') assert.ok(e.tests.filter((t) => !t.expect).length >= 2, e.id + ': יש מילים שנדחות');
    assert.equal(new Set(e.tests.map((t) => t.word)).size, e.tests.length, e.id + ': אין מילה כפולה');
  }
});

test('מסעי ε כבויים: הדוגמאות בלי ε, אותה נוסחה ואותן מילים; הגרסה עם ε רק כשהם דלוקים', () => {
  const changed = EXAMPLES_NOEPS.filter((e) => e.noEps).map((e) => e.id);
  assert.deepEqual(changed, ['only-a-or-b', 'anbn', 'anb2n', 'wwr', 'balanced', 'an-le-bm']);
  for (const e of EXAMPLES_NOEPS) {
    const m = M.deserialize(e).machine;
    assert.deepEqual(M.epsMovesIn(m), [], e.id + ': אין מסעי ε');
    const on = EXAMPLES.find((x) => x.id === e.id);
    assert.equal(e.language && e.language.text, on.language && on.language.text, e.id + ': אותה נוסחה');
    assert.deepEqual(e.tests, on.tests, e.id + ': אותן מילים');
  }
  for (const id of changed) assert.ok(M.epsMovesIn(M.deserialize(EXAMPLES.find((x) => x.id === id)).machine).length, id + ': עם ε כשהם דלוקים');
  const ex = require('../js/examples.js');
  assert.equal(ex.get('anbn', false), EXAMPLES_NOEPS.find((e) => e.id === 'anbn'));
  assert.equal(ex.get('anbn', true), EXAMPLES.find((e) => e.id === 'anbn'));
  M.setEpsMoves(false); assert.equal(ex.get('wwr'), EXAMPLES_NOEPS.find((e) => e.id === 'wwr'), 'בלי eps: לפי ההגדרה');
  M.setEpsMoves(true); assert.equal(ex.list(), EXAMPLES);
  M.setEpsMoves(false);
});

test('התוצאה הצפויה של כל מילה באה מהנוסחה, והמכונה מסכימה איתה', () => {
  for (const e of withLang) {
    const m = M.deserialize(e).machine;
    assert.equal(m.language.text, e.language.text);
    assert.equal(m.language.desc, e.language.desc);
    const ast = L.parse(e.language.text, { alphabet: M.inputAlphabet(m) });
    for (const t of m.tests) {
      assert.equal(t.expect, L.accepts(ast, t.word), e.id + ' "' + t.word + '": הצפוי לפי הנוסחה');
      assert.equal(accepts(m, t.word), t.expect, e.id + ' "' + t.word + '": המכונה');
    }
  }
});

/* אורך הבדיקה המלאה: 10 לאלפבית של שתי אותיות. לשלוש אותיות 9 (כ-30,000 מילים), ולאות אחת 40. */
const MAX_LEN = { 1: 40, 2: 10, 3: 9 };
for (const e of withLang) {
  test('המכונה שקולה לנוסחה על כל המילים הקצרות: ' + e.id + (e.noEps ? ' (בלי ε)' : '') + '  (' + e.language.text + ')', () => {
    const m = M.deserialize(e).machine;
    const ast = L.parse(e.language.text, { alphabet: M.inputAlphabet(m) });
    assert.deepEqual(ast.alphabet.slice().sort(), e.alphabet.slice().sort(), 'האלפבית של הנוסחה הוא האלפבית של המכונה');
    const maxLen = MAX_LEN[ast.alphabet.length];
    let n = 0, ins = 0;
    for (const w of L.words(ast.alphabet, maxLen)) {
      const want = L.accepts(ast, w);
      assert.equal(accepts(m, w), want, e.id + ': המילה "' + w + '" ' + (want ? 'בשפה אבל נדחתה' : 'לא בשפה אבל התקבלה'));
      n++; if (want) ins++;
    }
    assert.ok(n >= 41 && ins >= 3, 'נבדקו ' + n + ' מילים, ' + ins + ' מהן בשפה');
  });
}

test('הוספת 1 לבינארי: על הסרט נשאר המספר ועוד 1', () => {
  const m = M.deserialize(EXAMPLES.find((e) => e.id === 'binary-inc')).machine;
  for (const w of L.words(['0', '1'], 9)) {
    if (!w) continue;
    const r = S.run(m, w);
    assert.equal(r.result, 'accept', w);
    assert.equal(parseInt(r.output, 2), parseInt(w, 2) + 1, w + ' → ' + r.output);
  }
});
