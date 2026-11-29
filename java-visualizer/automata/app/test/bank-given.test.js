'use strict';
/*
 * מאגר השאלות: מכונה נתונה (given), השרטוט שלה לקריאה בלבד (bank/diagram.js), "השלימו את השרטוט",
 * והכללים החדשים של tm-output (between, inputs, והפונקציות של שאלות הבגרות).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../js/bank/core.js');
const M = require('../js/model.js');
require('../js/validate.js');
const S = require('../js/sim.js');
const D = require('../js/bank/diagram.js');

const withGiven = () => B.questions.flatMap((q) => [q.question.given ? { q, s: null } : null].concat(q.question.sections.filter((s) => s.given).map((s) => ({ q, s })))).filter(Boolean);

test('הכללים החדשים של tm-output נותנים את הפלט הנכון', () => {
  const R = B.RULES;
  assert.equal(R['unary-min']('111#11111'), '111');
  assert.equal(R['unary-min']('111#11'), '11');
  assert.equal(R['unary-min']('1#1'), '1');
  assert.deepEqual(['', '1', '11', '111', '11111', '111111'].map(R['unary-half']), ['', '', '1', '1', '11', '111']);
  assert.deepEqual(['', '1', '11', '111', '11111'].map(R['unary-up-down']), ['1', '11', '1', '11', '1111']);
  // f(x, y, z): y + z כש-x = 0, x + y כש-x זוגי, x כש-x אי-זוגי
  const xyz = (x, y, z) => R['unary-xyz']('1'.repeat(x) + '#' + '1'.repeat(y) + '#' + '1'.repeat(z)).length;
  assert.deepEqual([xyz(2, 3, 1), xyz(0, 1, 0), xyz(0, 0, 0), xyz(0, 2, 3), xyz(1, 4, 2), xyz(3, 0, 5), xyz(4, 0, 1), xyz(2, 0, 0)], [5, 1, 0, 5, 1, 3, 4, 2]);
  assert.equal(R['remove-zeros']('1100101'), '1111');
  assert.equal(R['remove-zeros']('000'), '');
  assert.equal(R['copy-q']('aaa'), 'aaa?aaa');
  assert.equal(R['copy-q'](''), '?');
  assert.deepEqual(['111#111', '1#2'.replace('2', '11'), '11#1111', '1111#11111'].map(R['unary-third']), ['11', '1', '11', '111']);
});

test('קלטים מוכנים (inputs): הצורה, בלי כפילויות, ומספיק קלטים', () => {
  const I = B.INPUTS;
  const pair = I['unary-pair'](7);
  assert.ok(pair.every((w) => /^1+#1+$/.test(w) && w.length <= 7));
  assert.equal(pair.length, 15);                       // m + n ≤ 6
  assert.equal(new Set(pair).size, pair.length);
  const tri = I['unary-triple'](8);
  assert.ok(tri.includes('##') && tri.includes('11#111#1') && tri.every((w) => /^1*#1*#1*$/.test(w)));
  assert.equal(tri.length, 84);                        // x + y + z ≤ 6
  const three = I['unary-pair-3'](7);
  assert.ok(three.length >= 20 && three.every((w) => { const [x, y] = w.split('#'); return x.length >= 1 && y.length >= 1 && (x.length + y.length) % 3 === 0; }));
  assert.deepEqual(I.unary(7).slice(0, 3), ['', '1', '11']);
  assert.equal(I.unary(7).length, 21);
  assert.equal(I['a-run'](7)[3], 'aaa');
});

test('between: הפלט הוא מה שבין שני סימני $, ובדיוק שניים', () => {
  const s = { between: '$' };
  const run = (tape) => ({ output: tape.replace(/^_+|_+$/g, ''), finalTape: { start: 0, cells: Array.from(tape) } });
  assert.deepEqual(B.tapeOutput(run('aaa$111$1'), s, '_'), { out: '111' });
  assert.deepEqual(B.tapeOutput(run('xx$$'), s, '_'), { out: '' });
  assert.match(B.tapeOutput(run('$1$1$'), s, '_').bad, /בדיוק שני סימני \$ \(יש 3\)/);
  assert.match(B.tapeOutput(run('111'), s, '_').bad, /\(יש 0\)/);
  assert.deepEqual(B.tapeOutput(run('_11_'), {}, '_'), { out: '11' }, 'בלי between: כל הסרט');
  // מכונה שכותבת שלושה $: הבדיקה נכשלת עם הסבר
  const q = B.question('tm-plus-minus-one'), sec = q.question.sections[0];
  const m = M.createMachine('tm', { alphabet: ['1'] });
  m.blank = 'Δ';
  const a = M.addState(m, { id: 'a', name: 'a' }), b = M.addState(m, { id: 'b', name: 'b' }), c = M.addState(m, { id: 'c', name: 'c' }), f = M.addState(m, { id: 'f', name: 'f', accepting: true });
  m.start = 'a';
  M.addTransition(m, 'a', 'b', [{ read: 'Δ', write: '$', move: 'R' }, { read: '1', write: '$', move: 'R' }]);
  M.addTransition(m, 'b', 'c', [{ read: 'Δ', write: '$', move: 'R' }, { read: '1', write: '$', move: 'R' }]);
  M.addTransition(m, 'c', 'f', [{ read: 'Δ', write: '$', move: 'R' }, { read: '1', write: '$', move: 'R' }]);
  void a; void b; void c; void f;
  const r = B.checkTmOutput(m, q, sec);
  assert.equal(r.ok, false);
  assert.match(r.failing[0].why, /בדיוק שני סימני \$/);
});

test('מכונה נתונה: נקראת (גם עם מעברים בלי תווית), והסוג שלה', () => {
  const list = withGiven();
  assert.ok(list.length >= 20, 'יש שאלות עם מכונה נתונה: ' + list.length);
  for (const { q, s } of list) {
    const m = B.givenMachine(q, s);
    assert.ok(m, q.id);
    assert.equal(m.type, B.givenType(q, s), q.id);
    const spec = B.givenSpec(q, s);
    assert.equal(m.states.length, spec.states.length, q.id);
    assert.equal(m.start, spec.states[0][0], q.id + ': המצב הראשון הוא ההתחלתי');
    // מעבר בלי תווית: שגיאת EMPTY_LABEL (מסומן באדום על הקנבס, עד שמשלימים)
    const blanks = spec.edges.filter((e) => !String(e[2]).trim()).length;
    assert.equal(M.validate(m).filter((i) => i.code === 'EMPTY_LABEL').length, blanks ? new Set(spec.edges.filter((e) => !String(e[2]).trim()).map((e) => e[0] + '>' + e[1])).size : 0, q.id);
  }
  const q = B.question('tm-half-given'), s = B.section(q, 'ה');
  assert.equal(s.given, 'question');
  assert.equal(B.givenSpec(q, s), q.question.given, 'given: "question" = המכונה של השאלה');
});

test('השלימו את השרטוט: הפתרון משתמש בדיוק במצבים הנתונים ושומר כל מעבר נתון, והתרגיל מתחיל מהשרטוט', () => {
  const list = withGiven().filter(({ s }) => s && (s.kind === 'build' || s.kind === 'tm-output'));
  assert.ok(list.length >= 12, String(list.length));
  for (const { q, s } of list) {
    assert.equal(B.givenCheck(q, s, B.referenceMachine(q, s)), null, q.id + ': הפתרון לפי כללי השרטוט');
    const m = B.emptyMachine(q, s);
    assert.deepEqual(m.states.map((x) => x.name), B.givenSpec(q, s).states.map((x) => x[0]), q.id + ': המצבים של השרטוט על הקנבס');
    if (s.language) assert.equal(m.language.locked, true, q.id);
    if (m.type === 'tm') assert.equal(m.blank, B.givenSpec(q, s).blank || '_', q.id);
  }
  // הפרות: מצב נוסף, מצב חסר, מעבר נתון שנמחק
  const q = B.question('dfa-aaa-once'), s = B.section(q, 'א');
  const m = B.referenceMachine(q, s);
  M.addState(m, { id: 'extra', name: 'q9' });
  let r = B.givenCheck(q, s, m);
  assert.deepEqual(r.added, ['q9']);
  M.removeStates(m, ['extra']);
  m.transitions = m.transitions.filter((t) => !(t.from === 'q3' && t.to === 'q5'));
  r = B.givenCheck(q, s, m);
  assert.deepEqual(r.lost, ['q3 → q5']);
  assert.match(B.givenCheckText(r), /בלי להוסיף מצבים ובלי להוריד מצבים.*q3 → q5/);
  const m2 = B.referenceMachine(q, s);
  m2.states = m2.states.filter((x) => x.name !== 'q4');
  m2.transitions = m2.transitions.filter((t) => t.from !== 'q4' && t.to !== 'q4');
  assert.deepEqual(B.givenCheck(q, s, m2).removed, ['q4']);
  // מעבר נתון בלי תווית (q1 → q2): מספיק שיהיה שם מעבר, עם סימן כלשהו
  const q2 = B.question('dfa-diff-one'), s2 = B.section(q2, 'א');
  assert.equal(B.givenCheck(q2, s2, B.referenceMachine(q2, s2)), null);
  const m3 = B.givenMachine(q2, s2);
  assert.equal(B.givenCheck(q2, s2, m3), null, 'השרטוט עצמו לפי הכללים');
  assert.equal(B.givenCheck(q2, s2 && { given: null }, m3), null, 'בלי שרטוט: אין כללים');
});

test('השרטוט לקריאה בלבד: SVG עם כל המצבים, חץ התחלה, עיגול כפול, ומעבר חסר מקווקו', () => {
  for (const { q, s } of withGiven()) {
    const spec = B.givenSpec(q, s), d = D.render(spec, B.givenType(q, s));
    assert.ok(d && d.svg.startsWith('<svg class="bk-diagram"'), q.id);
    assert.equal((d.svg.match(/<g class="st[ "]/g) || []).length, spec.states.length, q.id + ': מצבים');
    assert.equal((d.svg.match(/class="st-inner"/g) || []).length, spec.states.filter((x) => /A/.test(x[3] || '')).length, q.id + ': מקבלים');
    assert.ok(d.svg.includes('start-arrow'), q.id);
    const [x0, y0, w, h] = /viewBox="([^"]+)"/.exec(d.svg)[1].split(' ').map(Number);
    for (const [, x, y] of spec.states) assert.ok(x - 24 >= x0 && y - 24 >= y0 && x + 24 <= x0 + w && y + 24 <= y0 + h, q.id + ': כל מצב בתוך השרטוט');
  }
  const q = B.question('tm-min-complete'), d = D.render(B.section(q, 'א').given, 'tm');
  assert.equal(d.missing, 3);
  assert.equal((d.svg.match(/class="ed missing"/g) || []).length, 3);
  for (const tag of ['א', 'ב', 'ג']) assert.ok(d.svg.includes('>' + tag + '</text>'), 'השם של המעבר החסר: ' + tag);
  assert.ok(d.svg.includes('1/a,R') && d.svg.includes('#/$,R'), 'התוויות כמו בכלי');
  const pda = D.render({ states: [['p', 0, 0], ['r', 150, 0, 'A']], edges: [['p', 'r', 'a,Z/FZ | b,ε/X']] }, 'pda');
  assert.ok(pda.svg.includes('a,Z/FZ') && pda.svg.includes('b,ε/X'), 'אוטומט מחסנית: כלל בכל שורה');
  assert.equal(D.render({ states: [], edges: [] }, 'dfa'), null);
  assert.ok(!/<script|on[a-z]+=/i.test(D.render({ states: [['<b>', 0, 0]], edges: [] }, 'dfa').svg), 'שמות מוברחים');
});

test('שאלה בלי סעיף שבונים בו: מותרת, ויש לה הסבר או מילים בלבד', () => {
  const none = B.questions.filter((q) => !B.machineSections(q).length);
  assert.ok(none.length >= 15, String(none.length));
  for (const q of none) assert.ok(q.question.sections.every((s) => s.kind === 'explain' || s.kind === 'words'), q.id);
  // המכונה הנתונה של שאלת ניתוח מקבלת את המילים שבתשובה
  const q = B.question('dfa-given-last-two'), m = B.givenMachine(q, null);
  assert.deepEqual(['aaba', 'bbaabb', 'abaa', 'bb'].map((w) => S.run(m, w, { record: false }).result), ['reject', 'accept', 'accept', 'accept']);
});

/** 54 השאלות מהבגרות (סבב 16) */
const EXAM = ['dfa-aaa-once', 'dfa-last-even', 'dfa-given-last-two', 'dfa-ends-1x', 'dfa-given-square', 'dfa-given-claims-bb', 'dfa-digits-product-10', 'dfa-0n1k-even', 'dfa-given-claims-ab', 'dfa-count-01-10', 'dfa-mod3-equal', 'dfa-diff-one', 'dfa-prefix-c-d', 'dfa-0n1k2-proof', 'dfa-dist-anbncn', 'dfa-dist-vv', 'dfa-dist-vvr', 'dfa-dist-max', 'dfa-dist-0nx', 'dfa-dist-anbmc', 'dfa-dist-count01', 'dfa-closure-anbn', 'dfa-closure-examples', 'dfa-closure-equal-length', 'dfa-closure-cnbkaj', 'dfa-closure-empty', 'dfa-closure-four-rules', 'dfa-anbmck-parity', 'dfa-anbm-mod4', 'dfa-four-languages', 'nfa-given-fourth-last', 'nfa-given-01', 'nfa-complete-10i11j', 'nfa-anbk-parity', 'pda-anb3k1ck', 'pda-aba-c-bab', 'pda-anbn-cmod3', 'pda-ai-j-bi-cj', 'pda-as-b2s-blocks', 'pda-aabkan', 'pda-mod3-two-languages', 'pda-blocks-sep-b', 'pda-anb2kck', 'pda-c1kn-bk-a2n', 'pda-anbmak', 'pda-tm-anbmcnm', 'tm-min-complete', 'tm-half-given', 'tm-compare-given', 'tm-copy-q', 'tm-plus-minus-one', 'tm-remove-zeros', 'tm-f-xyz', 'tm-third-of-sum'];

test('שאלות הבגרות: רמז מוביל (שאלה, בלי ε, בלי שמות של סמלים), ומשפט על הסמל שבתחתית בכל אוטומט מחסנית', () => {
  assert.equal(EXAM.length, 54);
  for (const id of EXAM) {
    const q = B.question(id);
    assert.ok(q, id);
    for (const s of B.machineSections(q)) {
      assert.doesNotMatch(s.hint, /ε|\bX\b|\bY\b|מצב ההתחלה מקבל|עובר למצב מקבל/, id + ' ' + s.label + ': הרמז לא נותן את הפתרון');
      assert.ok(s.hint.includes('?'), id + ' ' + s.label + ': ברמז יש שאלה לתלמיד');
    }
  }
  // כל פתרון של אוטומט מחסנית עם סמל מסומן (X או Y, כמו בבנייה מהנוסחה) מסביר אותו במשפט אחד
  for (const q of B.questions) for (const s of B.machineSections(q)) {
    if (B.machineType(s) !== 'pda') continue;
    const marks = /[XY]/.test(JSON.stringify(s.reference.edges));
    assert.equal(!!s.reference.note, marks, q.id + ': משפט על הסמל המסומן');
    if (marks) assert.match(s.reference.note, /^[XY] .*בתחתית\. כש.* נשלף, המחסנית שוב ריקה\.$/, q.id);
  }
});

test('"אוטומט סופי דטרמיניסטי מלא": מעבר בכל אות מכל מצב', () => {
  const q = B.question('dfa-anbm-mod4'), s = B.section(q, 'ב');
  assert.equal(s.complete, true);
  const ref = B.referenceMachine(q, s);
  assert.equal(B.completeCheck(q, s, ref), null, 'הפתרון מלא');
  // בלי המלכודת: אותה שפה, אבל לא מלא
  const trap = ref.states.find((x) => x.name === 'מלכודת').id;
  M.removeStates(ref, [trap]);
  const r = B.completeCheck(q, s, ref);
  assert.ok(r.missing.includes('s: b') && r.missing.includes('C0: a'), JSON.stringify(r));
  assert.match(B.completeCheckText(r), /צריך להיות מלא.*s: b/);
  assert.equal(B.completeCheck(q, B.section(B.question('dfa-four-languages'), 'ו'), ref), null, 'אוטומט "לא מלא": אין דרישה');
  for (const q2 of B.questions) for (const s2 of B.machineSections(q2)) if (s2.complete) assert.equal(B.completeCheck(q2, s2, B.referenceMachine(q2, s2)), null, q2.id);
});
