'use strict';
/*
 * ההגדרה "מסעי אפסילון (ε)" (js/settings.js, "הגדרות" בסרגל העליון). ברירת מחדל: כבויים.
 * כבויים: באסל"ד אין מעברי ε, ובאוטומט מחסנית כל מעבר קורא אות (שליפה ודחיפה של ε מותרות). אס"ד ומכונת טיורינג לא משתנים.
 * מכונה שכבר יש בה מסעי ε לא משתנה: validate מסמן אותה, וההרצה עצמה (Sim) לא נשברת.
 * המאגר: כל פתרון שמור בלי מסעי ε, ושקול לפתרון של פעם (עם ε, ב-eps.reference) על כל המילים הקצרות.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/model.js');
const S = require('../js/sim.js');
const L = require('../js/lang/index.js');
const B = require('../js/bank/core.js');
const Settings = require('../js/settings.js');

const store = (init) => { const m = new Map(Object.entries(init || {})); return { map: m, get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => m.set(k, v) }; };
const HOW = /אפשר להדליק אותם בהגדרות/;
const errs = (m, eps) => M.validate(m, eps == null ? undefined : { eps }).filter((i) => i.level === 'error');

test('ההגדרה: כבויה כברירת מחדל, נשמרת במחשב, ומוחלת על המודל', () => {
  assert.equal(Settings.EPS_KEY, 'dsviz.automata.eps');
  M.setEpsMoves(true);
  assert.equal(Settings.loadEps(store()), false, 'אין ערך שמור: כבויים');
  assert.equal(M.epsMoves(), false);
  assert.equal(Settings.loadEps(store({ 'dsviz.automata.eps': '1' })), true);
  assert.equal(M.epsMoves(), true);
  assert.equal(Settings.loadEps(store({ 'dsviz.automata.eps': '0' })), false);
  assert.equal(Settings.loadEps(store({ 'dsviz.automata.eps': 'yes' })), false, 'ערך לא מוכר: כבויים');
  assert.equal(Settings.loadEps({ get() { throw new Error('אין אחסון'); }, set() { throw new Error('אין אחסון'); } }), false, 'אחסון שבור: כבויים');
  const st = store();
  assert.equal(Settings.setEps(st, true), true);
  assert.equal(st.map.get('dsviz.automata.eps'), '1');
  assert.equal(M.epsMoves(), true);
  assert.equal(Settings.loadEps(st), true, 'נשאר אחרי "טעינה מחדש"');
  Settings.setEps(st, false);
  assert.equal(st.map.get('dsviz.automata.eps'), '0');
  assert.equal(Settings.loadEps(st), false);
  assert.doesNotThrow(() => Settings.setEps({ get() { return null; }, set() { throw new Error('מלא'); } }, true), 'כתיבה שנכשלה לא שוברת');
  assert.equal(M.epsMoves(), true, 'גם כשאין איפה לשמור, ההגדרה פועלת עד הטעינה הבאה');
  M.setEpsMoves(false);
});

test('פענוח באסל"ד: ε (בכל הכתיבים) רק כשמסעי ε דלוקים, עם הודעה שאומרת איך מדליקים', () => {
  for (const alias of ['ε', 'eps', 'EPS', 'epsilon', 'λ', 'lambda', 'אפסילון']) {
    const off = M.parseLabels('nfa', 'a, ' + alias, { eps: false });
    assert.deepEqual(off.labels, [{ read: 'a' }], alias);
    assert.equal(off.errors.length, 1, alias);
    assert.match(off.errors[0], /^מסעי ε כבויים/, alias);
    assert.match(off.errors[0], HOW, alias);
    assert.equal(off.errors[0], M.EPS_OFF.nfa);
    assert.deepEqual(M.parseLabels('nfa', 'a, ' + alias, { eps: true }), { labels: [{ read: 'a' }, { read: '' }], errors: [] }, alias + ' דלוקים');
  }
  assert.equal(M.parseLabels('nfa', 'ε ε').errors.length, 1, 'הודעה אחת גם כשיש כמה ε');
  M.setEpsMoves(false);
  assert.deepEqual(M.parseLabels('nfa', 'ε').errors, [M.EPS_OFF.nfa], 'בלי opts: לפי ההגדרה (כבויים)');
  assert.match(M.parseLabels('nfa', 'ab').errors[0], /צריך להיות תו אחד$/, 'כבויים: בלי "(או ε)"');
  M.setEpsMoves(true);
  assert.deepEqual(M.parseLabels('nfa', 'ε').labels, [{ read: '' }], 'בלי opts: לפי ההגדרה (דלוקים)');
  assert.match(M.parseLabels('nfa', 'ab').errors[0], /\(או ε\)/);
  M.setEpsMoves(false);
  // אס"ד: אותה הודעה כמו קודם, בשני המצבים
  for (const eps of [true, false]) assert.deepEqual(M.parseLabels('dfa', 'ε', { eps }).errors, ['באס"ד אין מעברי ε']);
});

test('פענוח באוטומט מחסנית: כבויים, הקלט לא יכול להיות ε; שליפה ודחיפה של ε מותרות', () => {
  const off = { eps: false };
  assert.deepEqual(M.parseLabels('pda', 'a,ε/A | b,A/ε | a,ε/ε', off), {
    labels: [{ read: 'a', pop: '', push: 'A' }, { read: 'b', pop: 'A', push: '' }, { read: 'a', pop: '', push: '' }], errors: [],
  });
  for (const rule of ['ε,Z/Z', 'eps,Z/Z', ',Z/Z', 'אפסילון,ε/ε']) {
    const r = M.parseLabels('pda', 'a,Z/AZ\n' + rule, off);
    assert.deepEqual(r.labels, [{ read: 'a', pop: 'Z', push: 'AZ' }], rule);
    assert.deepEqual(r.errors, [M.EPS_OFF.pda], rule);
  }
  assert.match(M.EPS_OFF.pda, /כל מעבר קורא אות/);
  assert.match(M.EPS_OFF.pda, HOW);
  assert.deepEqual(M.parseLabels('pda', 'ε,Z/Z', { eps: true }).labels, [{ read: '', pop: 'Z', push: 'Z' }]);
  // מכונת טיורינג לא מושפעת
  assert.deepEqual(M.parseLabels('tm', '_/1,R', off).errors, []);
});

/** קובץ מכונה כמו שנשמר כשמסעי ε היו דלוקים */
const file = (type, labels) => JSON.stringify({
  format: 'dsviz-automaton', version: 1, type, name: 'עם ε', alphabet: ['a'],
  states: [{ id: 'q0', name: 'q0', x: 0, y: 0, accepting: false }, { id: 'q1', name: 'q1', x: 200, y: 0, accepting: true }],
  start: 'q0', transitions: [{ id: 't1', from: 'q0', to: 'q1', labels }, { id: 't2', from: 'q1', to: 'q1', labels: type === 'pda' ? [{ read: 'a', pop: '', push: '' }] : [{ read: 'a' }] }],
  ...(type === 'pda' ? { stackAlphabet: ['Z'], stackStart: 'Z', acceptBy: 'final' } : {}),
});

test('מכונה עם מסעי ε שנפתחת כשהם כבויים: לא משתנה, מסומנת כשגיאה ראשונה עם ההסבר, וההרצה לא נשברת', () => {
  M.setEpsMoves(false);
  for (const [type, labels] of [['nfa', [{ read: '' }]], ['pda', [{ read: '', pop: 'Z', push: 'Z' }, { read: 'a', pop: '', push: '' }]]]) {
    const text = file(type, labels);
    const { machine: m, errors } = M.deserialize(text);
    assert.deepEqual(errors, [], type);
    assert.deepEqual(m.transitions[0].labels, labels, type + ': התוויות לא נמחקו ולא השתנו');
    const before = M.serialize(m);
    const e = errs(m);
    assert.equal(e[0].code, 'EPSILON_DISABLED', type + ': השגיאה הראשונה');
    assert.equal(e.length, 1, type);
    assert.deepEqual(e[0].transitions, ['t1'], type + ': המעבר מסומן');
    assert.match(e[0].text, /q0 → q1/);
    assert.match(e[0].text, HOW);
    if (type === 'pda') assert.match(e[0].text, /ε,Z\/Z/, 'הכלל שלא קורא אות מופיע בהודעה');
    assert.deepEqual(errs(m, true), [], type + ': דלוקים, אין שגיאה');
    M.setEpsMoves(true);
    assert.deepEqual(errs(m), [], type + ': אחרי שמדליקים');
    M.setEpsMoves(false);
    assert.equal(S.run(m, 'aa').result, 'accept', type + ': הסימולטור עצמו לא תלוי בהגדרה');
    assert.equal(M.serialize(m), before, type + ': הבדיקה וההרצה לא שינו את המכונה');
  }
  // אס"ד: אותה שגיאה כמו קודם (EPSILON_IN_DFA), בלי EPSILON_DISABLED; מכונת טיורינג לא מושפעת
  const d = M.createMachine('dfa');
  const q = M.addState(d, { accepting: true });
  d.transitions.push({ id: 'x', from: q.id, to: q.id, labels: [{ read: '' }] });
  assert.deepEqual(errs(d).map((i) => i.code), ['EPSILON_IN_DFA']);
  assert.deepEqual(M.epsMovesIn(d), []);
});

test('מסעי ε כבויים במאגר: מכונה עם ε מקבלת הסבר איך מדליקים, לא "טעות" מול השפה', () => {
  const q = B.question('nfa-only-a-or-b'), s = B.section(q, 'א');
  const withEps = B.referenceMachine(q, s, true);
  assert.ok(M.epsMovesIn(withEps).length, 'הפתרון של פעם עם ε');
  const off = B.checkBuild(withEps, s, { eps: false });
  assert.equal(off.ok, false);
  assert.equal(off.epsOff, true);
  assert.match(off.text, HOW);
  const on = B.checkBuild(withEps, s, { eps: true });
  assert.equal(on.ok, true, 'דלוקים: נבדק כרגיל');
  assert.equal(B.checkBuild(B.referenceMachine(q, s, false), s, { eps: false }).ok, true, 'הפתרון בלי ε עובר כשהם כבויים');
  // הנוסח: כבויים לא אומרים לתלמיד להשתמש ב-ε; דלוקים, הנוסח של פעם
  assert.doesNotMatch(B.sec(s, false).text, /מעברי ε/);
  assert.doesNotMatch(B.sec(s, false).hint, /ε/);
  assert.match(B.sec(s, true).text, /עם מעברי ε/);
  M.setEpsMoves(true); assert.equal(B.sec(s).hint, s.eps.hint, 'בלי eps: לפי ההגדרה'); M.setEpsMoves(false);
  assert.equal(B.sec(s).hint, s.hint);
});

/* כל השאלות שהפתרון שלהן היה עם ε: הפתרון החדש בלי ε, והוא מקבל בדיוק את אותן מילים כמו הפתרון של פעם */
const REWRITTEN = ['nfa-only-a-or-b', 'nfa-union', 'pda-anbn', 'pda-anbn-1', 'pda-anb2n', 'pda-n-le-m', 'pda-balanced', 'pda-wcwr', 'pda-wwr', 'pda-equal-ab'];
const MAX_LEN = { 2: 10, 3: 9 };

test('הנוסחים לתלמידים: הודעת "קוראים", השגיאה על מעבר ε, והרמזים של המאגר (מובילים לרעיון, בלי ε ובלי הפתרון)', () => {
  M.setEpsMoves(false);
  assert.equal(M.EPS_OFF.nfa, 'מסעי ε כבויים, ולכן באסל"ד אין מעברי ε. אפשר להדליק אותם בהגדרות שבסרגל העליון.');
  assert.equal(M.EPS_OFF.pda, 'ב"קוראים" צריכה להיות אות: מסעי ε כבויים, ולכן כל מעבר קורא אות. אפשר להדליק אותם בהגדרות שבסרגל העליון.');
  const one = (type, labels) => errs(M.deserialize(file(type, labels)).machine)[0].text;
  assert.equal(one('nfa', [{ read: '' }]), 'במעבר q0 → q1 יש ε, אבל מסעי ε כבויים. אפשר להדליק אותם בהגדרות שבסרגל העליון, או להחליף את ה-ε באות.');
  assert.equal(one('pda', [{ read: '', pop: 'Z', push: 'Z' }]), 'במעבר q0 → q1 הכלל ε,Z/Z לא קורא אות, אבל מסעי ε כבויים. אפשר להדליק אותם בהגדרות שבסרגל העליון, או לתת לכלל אות לקרוא.');
  assert.match(one('pda', [{ read: '', pop: 'Z', push: 'Z' }, { read: '', pop: '', push: 'A' }]), /הכללים ε,Z\/Z ; ε,ε\/A לא קוראים אות/);
  // המאגר: ברמז של ברירת המחדל אין ε, אין שמות של סמלים ואין "מצב ... מקבל"; בפתרון של אוטומט מחסנית עם סמל מסומן יש משפט אחד על X
  let pda = 0;
  for (const q of B.questions) for (const s of B.machineSections(q)) {
    if (!s.eps) continue;
    assert.doesNotMatch(s.hint, /ε|\bX\b|\bY\b|מצב ההתחלה מקבל|עובר למצב מקבל/, q.id + ': הרמז מוביל לרעיון ולא נותן את הפתרון');
    assert.ok(s.hint.includes('?') || q.id === 'pda-anb2n' || q.id === 'pda-wwr' || q.id === 'nfa-only-a-or-b', q.id + ': ברמז יש שאלה לתלמיד');
    if (s.machine !== 'pda') continue;
    pda++;
    const marks = /X/.test(JSON.stringify(s.reference.edges));
    assert.equal(!!s.reference.note, marks, q.id + ': משפט על הסמל המסומן');
    if (marks) assert.match(s.reference.note, /^X .*בתחתית\. כש.* נשלף, המחסנית שוב ריקה\.$/, q.id);
  }
  assert.equal(pda, 8);
});

test('המאגר: כל פתרון שמור בלי מסעי ε, ואין שאלה שצריכה אותם', () => {
  const withEps = [];
  for (const q of B.questions) for (const s of q.question.sections) {
    if (!s.reference) continue;
    const m = B.referenceMachine(q, s, false);
    assert.deepEqual(M.epsMovesIn(m), [], q.id + ': בלי מסעי ε');
    assert.deepEqual(errs(m, false), [], q.id + ': בלי שגיאות כשמסעי ε כבויים');
    if (s.eps) {
      withEps.push(q.id);
      assert.ok(s.eps.reference, q.id + ': eps.reference');
      assert.deepEqual(errs(B.referenceMachine(q, s, true), true), [], q.id + ': הפתרון של פעם תקין כשהם דלוקים');
      for (const t of [s.eps.text || '', s.eps.hint || '']) {
        assert.ok(!/[—!]/.test(t), q.id + ': בלי מקף ארוך וסימן קריאה');
        assert.ok(!/[0-9]\.\s*$/m.test(t), q.id + ': בלי נקודה אחרי מספר בסוף שורה');
      }
    }
    // כבויים: הנוסח והרמז לא מבקשים מעבר ε
    assert.doesNotMatch(s.text + ' ' + s.hint, /מעבר(י)? ε|במעבר ε/, q.id + ': הנוסח והרמז בלי מעברי ε');
  }
  assert.deepEqual(withEps.sort(), REWRITTEN.slice().sort());
});

for (const id of REWRITTEN) {
  test('שקילות: הפתרון בלי ε של ' + id + ' מקבל בדיוק את המילים של הפתרון עם ε', () => {
    const q = B.question(id), s = q.question.sections.find((x) => x.eps);
    const now = B.referenceMachine(q, s, false), old = B.referenceMachine(q, s, true);
    assert.ok(M.epsMovesIn(old).length, 'לפתרון של פעם היו מסעי ε');
    const ast = L.parse(s.language), maxLen = MAX_LEN[q.alphabet.length];
    let n = 0, ins = 0;
    for (const w of L.words(q.alphabet, maxLen)) {
      const a = S.run(now, w, { record: false }).result, b = S.run(old, w, { record: false }).result;
      assert.ok(a !== 'limit' && b !== 'limit', id + ' "' + w + '": הוכרע');
      assert.equal(a, b, id + ' "' + w + '"');
      assert.equal(a === 'accept', L.accepts(ast, w), id + ' "' + w + '": מול השפה');
      n++; if (a === 'accept') ins++;
    }
    assert.ok(n >= 2047 && ins >= 3, id + ': נבדקו ' + n + ' מילים, ' + ins + ' מתקבלות');
  });
}
