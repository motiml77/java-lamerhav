/*
 * bank/core.js - "מאגר שאלות": הנתונים, המכונות, הבדיקות וההתקדמות. טהור (בלי DOM), נבדק ב-test/bank.test.js.
 * הנתונים: js/bank/data.js (נוצר מ-bank/*.json על ידי tools/bank-build.js).
 *
 * סוגי סעיפים:
 *   build      בונים מכונה מסוג machine לשפה language. בודקים עם המנוע של לשונית "שפה" (הוכחה לאס"ד / אסל"ד ושפה רגולרית, אחרת חסומה)
 *   tm-output  מכונת טיורינג שמחשבת: לכל קלט, עוצרת במצב מקבל ועל הסרט הפלט (rule). קלטים: cases ועוד כל המילים הקצרות ב-domain
 *              (או הקלטים של inputs, למשל "unary-pair" ל-1ᵐ#1ⁿ). between: "$": הפלט הוא מה שבין שני סימני $ (ושאר הסרט לא משנה)
 *   words      רושמים 3 מילים בשפה ו-3 מחוצה לה
 *   explain    הסבר במילים. אין בדיקה אוטומטית: תשובה לדוגמה ב-💡, והתלמיד מסמן שסיים
 * מכונה נתונה (given, באותה צורה כמו reference): בשאלה (question.given) היא מוצגת אחרי הפתיחה, ובסעיף היא מוצגת בכרטיס שלו.
 *   בסעיף build / tm-output ("השלימו את השרטוט") היא גם נטענת לקנבס כשמתחילים את הסעיף. תווית ריקה = מעבר שחסרים בו סימני הקלט
 *   (בשרטוט: קו מקווקו, ועליו השם שבמקום הרביעי, למשל "א"). givenCheck: לא הוסיפו ולא הורידו מצבים, ולא מחקו מעבר נתון.
 * התקדמות (כמו BankProgress בתוכנות של Java ו-C#): V לשאלה (רק "סיימתי"), V לכל סעיף, והמכונה של כל סעיף. נשמר בדפדפן.
 * מסעי ε (ההגדרה המקומית, ברירת מחדל כבויים): כל פתרון שמור (reference) בנוי בלי מסעי ε. לסעיף שיש לו "eps" (הנוסח, הרמז
 * והפתרון של פעם, עם ε), sec(s) מחזיר אותם כשההגדרה דלוקה. checkBuild לא בודק מכונה עם מסעי ε כשהם כבויים: הוא מסביר איך מדליקים.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./data.js') : root.AutomataBankData, root.AutomataModel || (node ? require('../model.js') : null),
    root.AutomataLang || (node ? require('../lang/index.js') : null), root.AutomataSim || (node ? require('../sim.js') : null));
  if (node) module.exports = api;
  else root.AutomataBank = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DATA, M, L, S) {
  'use strict';
  const LEVELS = [{ id: 'easy', title: 'קל' }, { id: 'medium', title: 'בינוני' }, { id: 'hard', title: 'קשה' }];
  const levelTitle = (id) => (LEVELS.find((l) => l.id === id) || LEVELS[0]).title;
  const topics = DATA.topics, questions = DATA.questions;
  const byId = new Map(questions.map((q) => [q.id, q]));
  const uniq = (a) => Array.from(new Set(a));

  /**
   * שער הגישה: המקום היחיד שמחליט אם מותר לפתוח את המאגר / ליצור תרגיל. היום תמיד כן.
   * כשתהיה כניסה (מורה / תלמיד / עמדה, כמו במאגר של Java), מחליפים רק את הפעולה הזו (AutomataBank.setAccess).
   */
  let gate = () => true, onDeny = null;
  const access = (action, q) => gate(action, q);
  /** deny(action, q, retry): מה עושים כשאין גישה (מסך הכניסה); retry נקרא אחרי כניסה מוצלחת */
  const setAccess = (fn, deny) => { gate = fn || (() => true); onDeny = fn ? deny || null : null; };
  /** הגישה נדחתה: מעבירים למי שהגדיר את השער. false: אין מי שיטפל */
  const denied = (action, q, retry) => { if (!onDeny) return false; onDeny(action, q, retry); return true; };

  const question = (id) => byId.get(id) || null;
  const section = (q, label) => q.question.sections.find((s) => s.label === label) || null;
  const ofTopic = (topic) => questions.filter((q) => q.topic === topic);
  /** הסעיפים שבונים בהם מכונה (build, tm-output), לפי הסדר */
  const machineSections = (q) => q.question.sections.filter((s) => s.kind === 'build' || s.kind === 'tm-output');
  const machineType = (s) => (s.kind === 'tm-output' ? 'tm' : s.machine);
  /** הסעיף כמו שמציגים אותו עכשיו: עם מסעי ε דלוקים, מה שב-s.eps (נוסח, רמז, פתרון) גובר. eps: בלי, לפי ההגדרה */
  const sec = (s, eps) => (s && s.eps && (eps == null ? M.epsMoves() : eps) ? Object.assign({}, s, s.eps) : s);

  /** חיפוש: בשם, בנוסח ובנוסחאות */
  function matches(q, text, level) {
    if (level && q.level !== level) return false;
    const t = String(text || '').trim().toLowerCase();
    if (!t) return true;
    const hay = [q.title, q.question.intro].concat(q.question.sections.flatMap((s) => [s.text, s.language || ''])).join(' ').toLowerCase();
    return t.split(/\s+/).every((w) => hay.includes(w));
  }

  /* ---------- מכונות ---------- */
  /** הצורה הקצרה (states [שם, x, y, 'A', זווית], edges [מ, אל, תווית]) -> מכונה של הכלי */
  function machineFromSpec(spec, type, alphabet, name, opts) {
    const partial = !!(opts && opts.partial);       // מכונה נתונה: מותר מעבר בלי תווית (חסרים בו סימני הקלט)
    const m = M.createMachine(type, { name: name || 'פתרון', alphabet });
    for (const [id, x, y, flags, loop] of spec.states) M.addState(m, Object.assign({ id, name: id, x, y, accepting: /A/.test(flags || '') }, loop != null ? { loopAngle: loop } : {}));
    m.start = spec.states[0][0];
    for (const [from, to, text] of spec.edges) {
      if (partial && !String(text).trim()) { M.addTransition(m, from, to, []); continue; }
      const r = M.parseLabels(type, text, { eps: true });   // מה מותר בהגדרה הנוכחית בודק validate (test/bank.test.js: הפתרונות בלי ε)
      if (r.errors.length) throw new Error(name + ': ' + r.errors[0]);
      M.addTransition(m, from, to, r.labels);
    }
    const labels = m.transitions.flatMap((t) => t.labels);
    if (type === 'pda') m.stackAlphabet = uniq(['Z'].concat(labels.flatMap((l) => Array.from(l.pop + l.push))));
    if (type === 'tm') { m.blank = spec.blank || '_'; m.tapeAlphabet = uniq(alphabet.concat(labels.flatMap((l) => [l.read, l.write]), [m.blank])); }
    return m;
  }
  const referenceMachine = (q, s, eps) => machineFromSpec(sec(s, eps).reference, machineType(s), q.alphabet, q.title + ', סעיף ' + s.label + ' (פתרון)');

  /* ---------- מכונה נתונה ---------- */
  /** השרטוט הנתון של סעיף (s.given), או של השאלה כולה (question.given) כש-s חסר. given: "question" בסעיף = המכונה של השאלה */
  const givenSpec = (q, s) => { const g = s ? s.given : q.question.given; return (g === 'question' ? q.question.given : g) || null; };
  /** הסוג של מכונה נתונה: given.machine, אחרת הסוג של הסעיף, אחרת הנושא */
  const givenType = (q, s) => { const g = givenSpec(q, s); return (g && g.machine) || (s && machineType(s)) || q.topic; };
  /** המכונה הנתונה ככלי (עם מעברים בלי תווית, אם יש) */
  function givenMachine(q, s, name) {
    const g = givenSpec(q, s);
    return g ? machineFromSpec(g, givenType(q, s), q.alphabet, name || q.title + (s ? ', סעיף ' + s.label : ''), { partial: true }) : null;
  }
  /**
   * "אין להוסיף מצבים ואין להוריד מצבים": המכונה מול השרטוט הנתון של הסעיף (לפי שמות המצבים), וכל מעבר נתון עדיין שם
   * (עם כל הסימנים שהיו עליו). null: הכול בסדר. אחרת { added, removed, lost } (שמות מצבים, ומעברים "q0 → q1").
   */
  function givenCheck(q, s, machine) {
    const g = s && givenSpec(q, s);
    if (!g) return null;
    const want = g.states.map((x) => x[0]), have = machine.states.map((x) => x.name);
    const added = have.filter((n) => !want.includes(n)), removed = want.filter((n) => !have.includes(n));
    const id = new Map(machine.states.map((x) => [x.name, x.id])), type = givenType(q, s), lost = [];
    for (const [from, to, text] of g.edges) {
      const t = id.has(from) && id.has(to) ? M.findTransition(machine, id.get(from), id.get(to)) : null;
      const need = String(text).trim() ? M.parseLabels(type, text, { eps: true }).labels : [];
      const keys = new Set(t ? t.labels.map((l) => M.formatLabel(type, l)) : []);
      if (!t || need.some((l) => !keys.has(M.formatLabel(type, l)))) lost.push(from + ' → ' + to);
    }
    return added.length || removed.length || lost.length ? { added, removed, lost } : null;
  }
  /** משפט אחד לתלמיד על מה שלא לפי הכללים של "השלימו את השרטוט" */
  function givenCheckText(r) {
    if (!r) return '';
    const list = (a) => a.join(', ');
    const parts = [];
    if (r.added.length) parts.push('נוספו מצבים: ' + list(r.added));
    if (r.removed.length) parts.push('חסרים מצבים מהשרטוט: ' + list(r.removed));
    if (r.lost.length) parts.push('מעברים מהשרטוט נמחקו או השתנו: ' + list(r.lost));
    return 'בשאלה הזו משלימים את השרטוט הנתון, בלי להוסיף מצבים ובלי להוריד מצבים. ' + parts.join('. ');
  }

  /** מכונה ריקה לסעיף: הסוג והא"ב הנכונים, והשפה של הסעיף נעולה (מוצגת בפס שמעל הקנבס, כמו בקובץ תרגיל) */
  function emptyMachine(q, s) {
    const name = q.title + (machineSections(q).length > 1 ? ', סעיף ' + s.label : '');
    const m = s.given ? givenMachine(q, s, name) : M.createMachine(machineType(s), { name, alphabet: q.alphabet.slice() });   // "השלימו את השרטוט": השרטוט החלקי כבר על הקנבס
    if (!s.given && s.blank && m.type === 'tm') { m.blank = s.blank; m.tapeAlphabet = [s.blank]; }
    if (s.language) m.language = { text: s.language, desc: q.title, allowBuild: false, locked: true, mode: 'practice' };   // משימה נעולה: אותו פס ובדיקה כמו כל משימה
    return m;
  }

  /**
   * "אוטומט סופי דטרמיניסטי מלא" (complete: true בסעיף): מכל מצב יש מעבר בכל אחת מהאותיות של הא"ב של השאלה.
   * null: מלא. אחרת { missing: ['q0: b, c', ...] } (מצב, והאותיות שחסרות בו)
   */
  function completeCheck(q, s, machine) {
    if (!s || !s.complete || machine.type !== 'dfa') return null;
    const missing = [];
    for (const st of machine.states) {
      const have = new Set(machine.transitions.filter((t) => t.from === st.id).flatMap((t) => t.labels.map((l) => l.read)));
      const lack = q.alphabet.filter((c) => !have.has(c));
      if (lack.length) missing.push(st.name + ': ' + lack.join(', '));
    }
    return missing.length ? { missing } : null;
  }
  const completeCheckText = (r) => (r ? 'בסעיף הזה האוטומט צריך להיות מלא: מכל מצב יש מעבר בכל אחת מהאותיות. חסרים מעברים: ' + r.missing.slice(0, 4).join('; ') + (r.missing.length > 4 ? '; ...' : '') + '. אפשר להוסיף מצב מלכודת.' : '');

  /* ---------- בדיקות ---------- */
  const parse = (s) => L.parse(s.language);
  /**
   * בדיקה מלאה (סינכרונית) של סעיף build: כמו L.check, ועוד בדיקה של סוג המכונה.
   * מסעי ε כבויים (opts.eps, ברירת מחדל ההגדרה) ובמכונה יש כאלה: לא בודקים, ומחזירים { epsOff, text } עם ההסבר איך מדליקים.
   */
  function checkBuild(machine, s, opts) {
    if (machine.type !== s.machine) return { ok: false, wrongType: true };
    const eps = opts && opts.eps != null ? opts.eps : M.epsMoves();
    if (!eps && M.epsMovesIn(machine).length) {
      const err = M.validate(machine, { eps: false }).find((i) => i.code === 'EPSILON_DISABLED');
      return { ok: false, epsOff: true, text: err.text };
    }
    return L.check(machine, parse(s));
  }

  /** סעיף words: 3 מילים בשפה ו-3 מחוצה לה. "ε" היא המילה הריקה. */
  function checkWords(q, s, ins, outs) {
    const ast = parse(s), items = [], seen = new Set();
    const one = (raw, want) => {
      const t = String(raw == null ? '' : raw).trim();
      if (!t) return { word: '', want, ok: false, why: 'חסרה מילה' };
      const w = t === 'ε' ? '' : t;
      const bad = Array.from(w).find((c) => !q.alphabet.includes(c));
      if (bad != null) return { word: w, want, ok: false, why: 'האות ' + bad + ' לא בא"ב' };
      if (seen.has(w)) return { word: w, want, ok: false, why: 'המילה כבר הופיעה' };
      seen.add(w);
      const inLang = L.accepts(ast, w);
      return inLang === want ? { word: w, want, ok: true } : { word: w, want, ok: false, why: want ? 'המילה לא בשפה' : 'המילה דווקא בשפה' };
    };
    for (const w of ins) items.push(one(w, true));
    for (const w of outs) items.push(one(w, false));
    return { ok: items.length === 6 && items.every((x) => x.ok), items };
  }

  /** אורכי החלקים של קלט אונרי עם # בין המספרים: "11#1#" -> [2, 1, 0] */
  const unary = (w) => w.split('#').map((p) => p.length);
  const ones = (n) => '1'.repeat(Math.max(0, n));
  /** הפלט הנכון של מכונה מחשבת (tm-output), לפי שם הכלל */
  const RULES = {
    complement: (w) => Array.from(w).map((c) => (c === '0' ? '1' : c === '1' ? '0' : c)).join(''),
    'unary-add': (w) => '1'.repeat(Array.from(w).filter((c) => c === '1').length),
    'binary-inc': (w) => {
      const d = Array.from(w);
      let i = d.length - 1;
      while (i >= 0 && d[i] === '1') d[i--] = '0';
      if (i >= 0) d[i] = '1'; else d.unshift('1');
      return d.join('');
    },
    /** 1ᵐ#1ⁿ -> 1^min(m, n) */
    'unary-min': (w) => { const [m, n] = unary(w); return ones(Math.min(m, n)); },
    /** 1ˣ -> 1^⌊x/2⌋ */
    'unary-half': (w) => ones(Math.floor(w.length / 2)),
    /** 1ˣ -> x + 1 כש-x < 2, ו-x − 1 כש-x ≥ 2 */
    'unary-up-down': (w) => ones(w.length < 2 ? w.length + 1 : w.length - 1),
    /** 1ˣ#1ʸ#1ᶻ -> y + z כש-x = 0, x + y כש-x זוגי וגדול מ-0, x כש-x אי-זוגי */
    'unary-xyz': (w) => { const [x, y, z] = unary(w); return ones(x === 0 ? y + z : x % 2 === 0 ? x + y : x); },
    /** מילה מעל {0, 1} -> אותה מילה בלי האפסים */
    'remove-zeros': (w) => w.replace(/0/g, ''),
    /** w -> w?w */
    'copy-q': (w) => w + '?' + w,
    /** 1ˣ#1ʸ (x + y מתחלק ב-3) -> 1^((x+y)/3) */
    'unary-third': (w) => { const [x, y] = unary(w); return ones((x + y) / 3); },
  };
  /** קלטים מוכנים ל-tm-output, כשאי אפשר לכתוב אותם כשפה (# אינו אות בכתיב השפה). maxLen: האורך המרבי של הקלט */
  const INPUTS = {
    /** 1ˣ עם 0 ≤ x ≤ 20 (מספר אחד: מעט קלטים קצרים, אז גם ארוכים יותר) */
    unary: (maxLen) => Array.from({ length: Math.max(20, maxLen) + 1 }, (_, x) => ones(x)),
    /** aⁿ עם 0 ≤ n ≤ 20 */
    'a-run': (maxLen) => Array.from({ length: Math.max(20, maxLen) + 1 }, (_, n) => 'a'.repeat(n)),
    /** 1ᵐ#1ⁿ עם m, n ≥ 1 */
    'unary-pair': (maxLen) => { const out = []; for (let m = 1; m + 2 <= maxLen; m++) for (let n = 1; m + n + 1 <= maxLen; n++) out.push(ones(m) + '#' + ones(n)); return out; },
    /** 1ˣ#1ʸ#1ᶻ עם x, y, z ≥ 0 */
    'unary-triple': (maxLen) => { const out = []; for (let x = 0; x + 2 <= maxLen; x++) for (let y = 0; x + y + 2 <= maxLen; y++) for (let z = 0; x + y + z + 2 <= maxLen; z++) out.push(ones(x) + '#' + ones(y) + '#' + ones(z)); return out; },
    /** 1ˣ#1ʸ עם x, y ≥ 1 ו-x + y מתחלק ב-3. יש מעט כאלה, ולכן תמיד עד x + y = 12 (לפחות) */
    'unary-pair-3': (maxLen) => { const out = []; for (let s = 3; s <= Math.max(12, maxLen - 1); s += 3) for (let x = 1; x < s; x++) out.push(ones(x) + '#' + ones(s - x)); return out; },
  };
  /** הקלטים של סעיף tm-output: הדוגמאות, ועוד כל המילים ב-domain עד אורך maxLen (בלי כפילויות) */
  function outputCases(q, s, maxLen) {
    const out = s.cases.map(([input, output]) => ({ input, output }));
    const have = new Set(out.map((c) => c.input)), len = maxLen == null ? 7 : maxLen;
    const add = (w) => { if (!have.has(w)) { have.add(w); out.push({ input: w, output: RULES[s.rule](w) }); } };
    if (s.inputs) { INPUTS[s.inputs](len).forEach(add); return out; }
    const dom = L.parse(s.domain);
    for (const w of L.words(dom.alphabet, len)) if (L.accepts(dom, w)) add(w);
    return out;
  }
  /**
   * הפלט שעל הסרט בסוף ההרצה. בלי between: כל הסרט בלי התווים הריקים בקצוות.
   * עם between (למשל "$"): מה שבין שני הסימנים, ואז צריכים להיות על הסרט בדיוק שניים כאלה ({ bad } אם לא).
   */
  function tapeOutput(tr, s, blank) {
    if (!s.between) return { out: tr.output == null ? '' : tr.output };
    const cells = tr.finalTape ? tr.finalTape.cells : [], at = [];
    cells.forEach((c, i) => { if (c === s.between) at.push(i); });
    if (at.length !== 2) return { bad: 'על הסרט צריכים להיות בדיוק שני סימני ' + s.between + ' (יש ' + at.length + ')', out: (tr.output || '') };
    return { out: cells.slice(at[0] + 1, at[1]).map((c) => (c === blank ? '·' : c)).join('') };
  }
  /** מריץ את המכונה על כל הקלטים. נכון: עוצרת במצב מקבל, ועל הסרט (בלי התווים הריקים בקצוות) בדיוק הפלט */
  function checkTmOutput(machine, q, s, maxLen) {
    if (machine.type !== 'tm') return { ok: false, wrongType: true };
    const cases = outputCases(q, s, maxLen), failing = [];
    for (const c of cases) {
      const tr = S.run(machine, c.input, { record: false });
      const t = tapeOutput(tr, s, machine.blank || '_'), got = t.out;
      let why = null;
      if (tr.result === 'limit') why = 'המכונה לא עצרה (עברה ' + S.LIMITS.tmSteps.toLocaleString('he') + ' צעדים)';
      else if (tr.result !== 'accept') why = 'המכונה עצרה במצב שאינו מקבל';
      else if (t.bad) why = t.bad;
      else if (got !== c.output) why = 'על הסרט נשאר פלט אחר';
      if (why) failing.push({ input: c.input, expected: c.output, got: tr.result === 'accept' ? got : null, why });
    }
    return { ok: !failing.length, failing, count: cases.length };
  }

  /* ---------- התקדמות ---------- */
  const KEY = 'dsviz.automata.bank.v1';
  /** storage: { get(key), set(key, value) } (בדפדפן: localStorage עטוף ב-try/catch; בבדיקות: Map) */
  function Progress(storage) {
    let data = null;
    const load = () => {
      if (data) return data;
      try { data = JSON.parse(storage.get(KEY) || 'null'); } catch (e) { data = null; }
      if (!data || typeof data !== 'object' || !data.questions) data = { questions: {}, active: null };
      return data;
    };
    const save = () => { try { storage.set(KEY, JSON.stringify(data)); } catch (e) { /* אין אחסון: נשאר רק בזיכרון */ } listeners.forEach((f) => f()); };
    const entry = (id) => { const d = load(); return d.questions[id] || (d.questions[id] = {}); };
    const listeners = [];
    const api = {
      listen: (f) => listeners.push(f),
      done: (id) => !!(load().questions[id] || {}).done,
      setDone(id, on) { const e = entry(id); if (on) { e.done = true; e.doneAt = Date.now(); } else { delete e.done; delete e.doneAt; } save(); },
      doneCount: (list) => list.filter((q) => api.done(q.id)).length,
      sectionDone: (id, label) => !!((load().questions[id] || {}).sections || {})[label],
      setSectionDone(id, label, on) { const e = entry(id); e.sections = e.sections || {}; if (on) e.sections[label] = true; else delete e.sections[label]; save(); },
      work: (id, label) => ((load().questions[id] || {}).work || {})[label] || null,
      setWork(id, label, machineJson) { const e = entry(id); e.work = e.work || {}; if (machineJson) e.work[label] = machineJson; else delete e.work[label]; save(); },
      hasWork: (id) => Object.keys((load().questions[id] || {}).work || {}).length > 0,
      /** "סיימתי" עם "להתחיל נקי": שוכחים את המכונות, המילים וההסברים של השאלה (ה-V נשאר) */
      clearWork(id) { const e = entry(id); delete e.work; delete e.words; delete e.text; save(); },
      words: (id, label) => ((load().questions[id] || {}).words || {})[label] || { in: ['', '', ''], out: ['', '', ''] },
      setWords(id, label, w) { const e = entry(id); e.words = e.words || {}; e.words[label] = w; save(); },
      text: (id, label) => ((load().questions[id] || {}).text || {})[label] || '',
      setText(id, label, t) { const e = entry(id); e.text = e.text || {}; e.text[label] = t; save(); },
      /** התרגיל הפתוח עכשיו: { id, label } של הסעיף שהמכונה שלו על הקנבס */
      active: () => load().active || null,
      setActive(a) { load().active = a || null; save(); },
      reset() { data = { questions: {}, active: null }; save(); },
    };
    return api;
  }

  return { LEVELS, levelTitle, topics, questions, question, section, sec, ofTopic, machineSections, machineType, matches,
    machineFromSpec, referenceMachine, givenSpec, givenType, givenMachine, givenCheck, givenCheckText, completeCheck, completeCheckText, emptyMachine, checkBuild, checkWords, RULES, INPUTS, outputCases, tapeOutput, checkTmOutput, Progress, KEY, access, setAccess, denied };
});
