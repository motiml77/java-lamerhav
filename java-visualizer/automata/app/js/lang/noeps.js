/*
 * lang/noeps.js - אוטומט מחסנית בלי מסעי ε: כל מעבר קורא אות (ההגדרה "מסעי אפסילון (ε)" כבויה, ברירת המחדל).
 *
 * הבניות של pda.js, vec-build.js, extra.js ו-combine.js נשענות על מעברים שלא קוראים אות: קפיצה בין חלקים (ε,ε/ε),
 * דחיפה מראש (ε,ε/A), ובעיקר הבדיקה "המחסנית חזרה למצב ההתחלתי" (ε,Z/Z) לפני המצב המקבל. כאן שלושה דברים:
 *
 *   noEps(ir)        המרה כללית ותמיד נכונה של אוטומט שיש בו רק שלושת הסוגים האלה:
 *                    1. סימון התחתית: הסמל הראשון שנדחף על מחסנית ריקה מסומן (A° במקום A; בסוף מקבל אות משלו: X, Y...).
 *                       המצבים מוכפלים ב"המחסנית ריקה / לא ריקה", והמעבר ששולף את הסמל המסומן עובר לעותק "ריקה".
 *                       כך "ε,Z/Z" הופך לקפיצה רגילה מעותק "ריקה", בלי להסתכל על המחסנית.
 *                    2. סגור: קפיצות ודחיפות בלי קריאה מתמזגות לתוך המעבר הקורא שבא אחריהן (ε,ε/AA ואז a,ε/A = a,ε/AAA),
 *                       ומצב שממנו מגיעים בלי לקרוא למצב מקבל הוא מקבל.
 *                    3. ניקוי: כללים שאף פעם לא יכולים לפעול (לפי ראש המחסנית האפשרי בכל מצב), מצבים שלא מגיעים מהם
 *                       למצב מקבל, ואיחוד של מצבים שמתנהגים אותו דבר.
 *                    מחזיר null אם יש מעבר ε מסוג אחר (שליפה בלי קריאה), ואז הבנייה לא מוצגת.
 *   linkPDA(ast, an) בנייה ישירה למשפחה של pda.js (זוגות בלוקים מקושרים: a·x − b·y = / ≥ / ≤ k), בלי שליפה שלא קוראת אות:
 *                    כל יחידה של הבלוק הפותח דוחפת לפי "לוח" C(x) (כמה סמלים צריכים להיות במחסנית אחרי x יחידות),
 *                    וכל יחידה של הבלוק הסוגר שולפת סמל אחד. ראו שם.
 *   machineNoEps(ast) המכונה לשפה כשההגדרה כבויה (אותה חלוקה למקרים כמו machineFor ב-build.js).
 *
 * ייצוג ביניים (ir): { n, start, acc: Set, rules: [{ from, to, read, pop, push: [סמלים, הראשון בראש] }] }.
 */
(function (root, f) {
  const node = typeof module === 'object' && module.exports;
  const L = node ? require('./ns.js') : root.AutomataLang;
  f(L, root.AutomataModel || (node ? require('../model.js') : null));
  if (node) module.exports = L;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (L, M) {
  'use strict';
  const MARK = '°';                      // סמל מסומן (פנימי): A°. בסוף הוא מקבל אות אחת משלו
  const BOT = 'Z';
  const ruleKey = (r) => r.from + '|' + r.to + '|' + r.read + '|' + r.pop + '|' + r.push.join(' ');
  function dedupe(rules) { const seen = new Set(); return rules.filter((r) => { const k = ruleKey(r); if (seen.has(k)) return false; seen.add(k); return true; }); }

  /** המכונה של הכלי -> ir. */
  function irOf(m) {
    const idx = new Map(m.states.map((s, i) => [s.id, i]));
    const rules = [];
    for (const t of m.transitions) for (const l of t.labels) rules.push({ from: idx.get(t.from), to: idx.get(t.to), read: l.read || '', pop: m.type === 'pda' ? l.pop || '' : '', push: m.type === 'pda' ? Array.from(l.push || '') : [] });
    return { n: m.states.length, start: idx.get(m.start), acc: new Set(m.states.map((s, i) => (s.accepting ? i : -1)).filter((i) => i >= 0)), rules };
  }

  /* ---------- 1. סימון התחתית ---------- */
  /**
   * מכפלה עם "המחסנית ריקה (רק Z) / לא ריקה". Z לא זז אף פעם: מותר רק "שולפים Z ודוחפים …Z" (בדיקה שהמחסנית ריקה, ואולי דחיפה).
   * כלל עם full: true הוא הבדיקה ההפוכה, "המחסנית לא ריקה" (בלי קריאה ובלי שינוי במחסנית; רק linkVariant יוצר כאלה).
   * אם אין אף בדיקה, אין מה לסמן והאוטומט חוזר כמו שהוא.
   */
  function markBottom(ir) {
    let tests = false;
    for (const r of ir.rules) {
      const zs = r.push.filter((c) => c === BOT).length;
      if (r.pop === BOT) { if (zs !== 1 || r.push[r.push.length - 1] !== BOT) return null; tests = true; } else if (zs) return null;
      if (r.full) tests = true;
    }
    if (!tests) return ir;
    const out = ir.rules.reduce((a, r) => { (a[r.from] = a[r.from] || []).push(r); return a; }, []);
    const ids = new Map(), order = [], rules = [];
    const id = (q, e) => { const k = q * 2 + e; if (!ids.has(k)) { ids.set(k, order.length); order.push([q, e]); } return ids.get(k); };
    const marked = (a) => a.slice(0, -1).concat([a[a.length - 1] + MARK]);
    id(ir.start, 0);
    for (let i = 0; i < order.length; i++) {
      const [q, e] = order[i];
      for (const r of out[q] || []) {
        if (r.full) { if (e === 1) rules.push({ from: i, to: id(r.to, 1), read: r.read, pop: '', push: [] }); continue; }   // בדיקה "המחסנית לא ריקה"
        if (e === 0) {                     // ריקה: אי אפשר לשלוף; מה שנדחף עכשיו הוא התחתית
          if (r.pop !== '' && r.pop !== BOT) continue;
          const a = r.pop === BOT ? r.push.slice(0, -1) : r.push;
          rules.push({ from: i, to: id(r.to, a.length ? 1 : 0), read: r.read, pop: '', push: a.length ? marked(a) : [] });
        } else if (r.pop === '') rules.push({ from: i, to: id(r.to, 1), read: r.read, pop: '', push: r.push });
        else if (r.pop !== BOT) {
          rules.push({ from: i, to: id(r.to, 1), read: r.read, pop: r.pop, push: r.push });
          rules.push({ from: i, to: id(r.to, r.push.length ? 1 : 0), read: r.read, pop: r.pop + MARK, push: r.push.length ? marked(r.push) : [] });
        }
      }
    }
    const rk = rankOf(ir);
    return { n: order.length, start: 0, acc: new Set(order.map(([q], i) => (ir.acc.has(q) ? i : -1)).filter((i) => i >= 0)), rules, rank: order.map(([q], i) => rk[q] * 2 + (order.findIndex(([x]) => x === q) === i ? 0 : 1)) };   // מבין שני העותקים של מצב: זה שמגיעים אליו קודם
  }
  /** rank: הסדר שבו המצבים נוצרו בבנייה (סדר הקריאה של המילה). נשמר עד הסוף, כדי ש-q1, q2... ילכו לפי הסדר הזה */
  const rankOf = (ir) => ir.rank || Array.from({ length: ir.n }, (_, s) => s);

  /* ---------- 2. סגור: מעברים שלא קוראים אות מתמזגים קדימה ---------- */
  function closeEps(ir) {
    const eps = [], reads = [];
    for (let s = 0; s < ir.n; s++) { eps.push([]); reads.push([]); }
    for (const r of ir.rules) {
      if (r.read !== '') { reads[r.from].push(r); continue; }
      if (r.pop !== '') return null;       // שליפה בלי קריאה: לא מהסוגים שיודעים להמיר
      eps[r.from].push(r);
    }
    if (!eps.some((x) => x.length)) return ir;
    const rules = [], acc = new Set();
    for (let p = 0; p < ir.n; p++) {
      const seen = new Set([p + '|']), list = [[p, []]];
      for (let i = 0; i < list.length; i++) {
        const [q, a] = list[i];
        if (ir.acc.has(q)) acc.add(p);
        for (const r of reads[q]) {
          if (r.pop === '') rules.push({ from: p, to: r.to, read: r.read, pop: '', push: r.push.concat(a) });
          else if (!a.length) rules.push({ from: p, to: r.to, read: r.read, pop: r.pop, push: r.push });
          else if (a[0] === r.pop) rules.push({ from: p, to: r.to, read: r.read, pop: '', push: r.push.concat(a.slice(1)) });
        }
        for (const r of eps[q]) {
          const b = r.push.concat(a), k = r.to + '|' + b.join(' ');
          if (seen.has(k)) continue;
          if (list.length > 400 || b.length > 40) return null;       // לולאת ε שדוחפת
          seen.add(k); list.push([r.to, b]);
        }
      }
    }
    return { n: ir.n, start: ir.start, acc, rules: dedupe(rules), rank: ir.rank };
  }

  /* ---------- 3. ניקוי ---------- */
  /**
   * הראשים הישיגים: אילו זוגות (מצב, סמל בראש המחסנית) באמת יכולים לקרות. האלגוריתם של "סיכומים" (כמו pdax.js),
   * על אוטומט בלי מעברי ε ובלי הקלט. מחזיר Set של "מצב|סמל".
   */
  function reachableHeads(ir) {
    const out = ir.rules.reduce((a, r) => { (a[r.from] = a[r.from] || []).push(r); return a; }, []);
    const heads = new Map(), queue = [];
    const get = (q, x) => { const k = q + '|' + x; let h = heads.get(k); if (!h) { h = { q, x, waits: [], seen: new Set(), pops: new Set() }; heads.set(k, h); queue.push(h); } return h; };
    /** הסמלים seq[off..] עומדים במקום הסמל של הראש target: כשכולם נשלפים, זו שליפה של target. */
    const chain = (q, seq, off, target) => {
      const h = get(q, seq[off]), k = seq.join(' ') + '#' + off + '#' + (target ? target.q + '|' + target.x : '');
      if (h.seen.has(k)) return;
      h.seen.add(k);
      const w = { seq, off, target };
      h.waits.push(w);
      for (const r of Array.from(h.pops)) resume(w, r);
    };
    const resume = (w, r) => { if (w.off + 1 < w.seq.length) chain(r, w.seq, w.off + 1, w.target); else if (w.target) addPop(w.target, r); };
    const addPop = (h, r) => { if (h.pops.has(r)) return; h.pops.add(r); for (const w of h.waits.slice()) resume(w, r); };
    chain(ir.start, [BOT], 0, null);
    while (queue.length) {
      const h = queue.pop();
      for (const r of out[h.q] || []) {
        if (r.pop !== '' && r.pop !== h.x) continue;
        const seq = r.pop === '' ? r.push.concat([h.x]) : r.push;
        if (!seq.length) addPop(h, r.to); else chain(r.to, seq, 0, h);
      }
    }
    return new Set(heads.keys());
  }

  function prune(ir) {
    for (;;) {
      const heads = reachableHeads(ir), tops = new Map();
      for (const k of heads) { const i = k.indexOf('|'), q = +k.slice(0, i); if (!tops.has(q)) tops.set(q, new Set()); tops.get(q).add(k.slice(i + 1)); }
      let rules = ir.rules.filter((r) => tops.has(r.from) && (r.pop === '' || tops.get(r.from).has(r.pop)));
      // מצבים שאי אפשר להגיע מהם למצב מקבל (בגרף המעברים)
      const live = new Set(ir.acc);
      for (let ch = true; ch;) { ch = false; for (const r of rules) if (!live.has(r.from) && live.has(r.to)) { live.add(r.from); ch = true; } }
      rules = rules.filter((r) => live.has(r.to));
      if (rules.length === ir.rules.length) break;
      ir = { n: ir.n, start: ir.start, acc: ir.acc, rules, rank: ir.rank };
    }
    // רק מצבים ישיגים. המספור: מצב ההתחלה, ואחריו לפי סדר הבנייה (rank)
    const out = ir.rules.reduce((a, r) => { (a[r.from] = a[r.from] || []).push(r); return a; }, []);
    const seen = new Set([ir.start]), list = [ir.start], rk = rankOf(ir);
    for (let i = 0; i < list.length; i++) for (const r of out[list[i]] || []) if (!seen.has(r.to)) { seen.add(r.to); list.push(r.to); }
    const order = [ir.start].concat(list.slice(1).sort((a, b) => rk[a] - rk[b] || a - b)), idx = new Map(order.map((q, i) => [q, i]));
    const rules = ir.rules.filter((r) => idx.has(r.from)).map((r) => Object.assign({}, r, { from: idx.get(r.from), to: idx.get(r.to) })).sort((a, b) => a.from - b.from || a.to - b.to);
    return { n: order.length, start: 0, acc: new Set(order.map((q, i) => (ir.acc.has(q) ? i : -1)).filter((i) => i >= 0)), rules, rank: order.map((q) => rk[q]) };
  }

  /** מאחד מצבים שמתנהגים אותו דבר: אותה קבלה, ואותם כללים אל אותן מחלקות (חלוקה למחלקות, כמו במזעור אס"ד). */
  function mergeStates(ir) {
    let cls = Array.from({ length: ir.n }, (_, s) => (ir.acc.has(s) ? 1 : 0)), count = new Set(cls).size;
    for (;;) {
      const sig = Array.from({ length: ir.n }, (_, s) => [cls[s]]);
      for (const r of ir.rules) sig[r.from].push(r.read + '\u0001' + r.pop + '\u0001' + r.push.join(' ') + '\u0001' + cls[r.to]);
      const ids = new Map();
      const next = sig.map((x) => { const k = x[0] + '#' + Array.from(new Set(x.slice(1))).sort().join('\u0002'); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); });
      cls = next;
      if (ids.size === count) break;
      count = ids.size;
    }
    const rep = new Map(), rk = rankOf(ir), rank = [];
    cls.forEach((c, s) => { if (!rep.has(c)) rep.set(c, rep.size); const i = rep.get(c); rank[i] = rank[i] == null ? rk[s] : Math.max(rank[i], rk[s]); });      // מצבים שאוחדו: לפי המאוחר (המצב המקבל שבסוף נשאר אחרון)
    const id = (s) => rep.get(cls[s]);
    return { n: rep.size, start: id(ir.start), acc: new Set(Array.from(ir.acc).map(id)), rules: dedupe(ir.rules.map((r) => Object.assign({}, r, { from: id(r.from), to: id(r.to) }))), rank };
  }

  /** ir -> ir בלי מעברים שלא קוראים אות (או null). */
  function noEps(ir) {
    let x = markBottom(ir);
    x = x && closeEps(x);
    if (!x || x.rules.some((r) => r.read === '')) return null;
    return tidy(x);
  }
  /** איחוד מצבים זהים וניקוי, עד שאין מה לשנות. מאחדים לפני שמנקים: ניקוי יכול להבדיל בין שני מצבים שמתנהגים אותו דבר. */
  function tidy(x) {
    for (let before = -1; before !== x.n + '|' + x.rules.length;) { before = x.n + '|' + x.rules.length; x = prune(mergeStates(x)); }
    return x;
  }

  /* ---------- ir -> המכונה של הכלי ---------- */
  const MARK_NAMES = 'XYWVUTSRQPONMLKJIHGFEDCBA';
  /** שמות לסמלים המסומנים: X לראשון, Y לשני... (אותיות שלא בשימוש). מחזיר Map סמל פנימי -> אות. */
  function nameSymbols(ir, alphabet) {
    const base = [], marks = [];
    const see = (c) => { if (c === BOT || c === '') return; if (c.endsWith(MARK)) { if (!marks.includes(c)) marks.push(c); } else if (!base.includes(c)) base.push(c); };
    for (const r of ir.rules) { r.push.forEach(see); see(r.pop); }
    for (const c of marks) if (!base.includes(c.slice(0, -1))) base.push(c.slice(0, -1));
    const used = new Set(base.concat(alphabet, [BOT])), names = new Map(base.map((c) => [c, c]));
    // לפי סדר הסמלים הרגילים, כדי ש-A יקבל X ו-B יקבל Y
    for (const c of base) {
      if (!marks.includes(c + MARK)) continue;
      const n = Array.from(MARK_NAMES).find((x) => !used.has(x));
      if (!n) return null;
      used.add(n); names.set(c + MARK, n);
    }
    return { names, stack: base.concat(base.filter((c) => names.has(c + MARK)).map((c) => names.get(c + MARK))) };
  }

  /** bottomMarks: [{ mark: 'X', of: 'A' }] הסמלים המסומנים של המכונה (לא נשמר בקובץ; ההסבר נשמר ב-language.note). */
  function setMarks(m, marks) { Object.defineProperty(m, 'bottomMarks', { value: marks.filter((x) => m.transitions.some((t) => t.labels.some((l) => l.pop === x.mark || (l.push || '').includes(x.mark)))), enumerable: false, configurable: true }); }
  /** משפט אחד שמסביר את הסמל המסומן, להצגה ליד מכונה שנבנתה. '' אם אין סמל כזה. */
  function marksNote(m) {
    const ms = (m && m.bottomMarks) || [];
    if (!ms.length) return '';
    const list = (xs) => (xs.length === 1 ? xs[0] : xs.slice(0, -1).join(', ') + ' ו-' + xs[xs.length - 1]);
    if (ms.length === 1) return ms[0].mark + ' הוא ' + ms[0].of + ' שנדחף כשהמחסנית ריקה, ולכן הוא תמיד בתחתית. כש-' + ms[0].mark + ' נשלף, המחסנית שוב ריקה.';
    return list(ms.map((x) => x.mark)) + ' הם ' + list(ms.map((x) => x.of)) + ' שנדחפו כשהמחסנית ריקה, ולכן הם תמיד בתחתית. כשאחד מהם נשלף, המחסנית שוב ריקה.';
  }

  function machineOf(ir, alphabet) {
    const sy = nameSymbols(ir, alphabet);
    if (!sy) return null;
    const m = M.createMachine('pda', { alphabet, stackAlphabet: [BOT].concat(sy.stack), stackStart: BOT, acceptBy: 'final' });
    for (let s = 0; s < ir.n; s++) M.addState(m, { id: 's' + s, name: 'q' + s, accepting: ir.acc.has(s) });
    m.start = 's' + ir.start;
    const nm = (c) => sy.names.get(c);
    for (const r of ir.rules) M.addTransition(m, 's' + r.from, 's' + r.to, [{ read: r.read, pop: r.pop === '' ? '' : nm(r.pop), push: r.push.map(nm).join('') }]);
    // מה X אומר: לכל סמל מסומן, הסמל הרגיל שהוא מחליף (להסבר שמוצג ליד המכונה)
    setMarks(m, Array.from(sy.names).filter(([c]) => c.endsWith(MARK)).map(([c, n]) => ({ mark: n, of: c.slice(0, -1) })));
    L.layoutMachine(m);
    return m;
  }

  /** אוטומט מחסנית של הכלי (עם קפיצות, דחיפות מראש ו-ε,Z/Z) -> אותו אוטומט בלי מסעי ε, או null. */
  function pdaNoEps(m) {
    if (!m || m.type !== 'pda' || m.acceptBy === 'empty' || m.stackStart !== BOT) return null;
    const x = noEps(irOf(m));
    return x && machineOf(x, m.alphabet);
  }

  /* ---------- בנייה ישירה: זוגות של בלוקים מקושרים (המשפחה של pda.js) ---------- */
  const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };
  const lcm = (a, b) => (a / gcd(a, b)) * b;
  /**
   * אוטומט אונרי עם פלט, למספר X של יחידות בבלוק: מצב לכל "מחלקה" של X (ערך מדויק עד T, ואחריו מחזור P), ולכל מצב:
   * איך מותר לסיים בו את הבלוק (out: 0 = אסור), וכמה סמלים דוחפת היחידה הבאה (push). ממוזער, ובלי מצבים שלא מגיעים מהם לסיום.
   * T ו-P הם הערכה; אם הפלט עוד לא מחזורי מ-T, מנסים T גדול יותר. מחזיר { next, out, push }, או null.
   */
  function lasso(T, P, outAt, pushAt) {
    const periodic = (t) => { for (let j = t + 1; j <= t + 3 * P + 1; j++) { const c = t + 1 + ((j - t - 1) % P); if (outAt(j) !== outAt(c) || pushAt(j) !== pushAt(c)) return false; } return true; };
    for (let tries = 0; !periodic(T); tries++) { if (tries > 8) return null; T = T * 2 + P; }
    if (T + P > 400) return null;
    const n = T + P + 1, nx = (j) => (j < T ? j + 1 : T + 1 + ((j - T) % P));
    let cls = Array.from({ length: n }, (_, j) => outAt(j) + ',' + pushAt(j));
    for (let count = -1; ;) {
      const ids = new Map(), next = cls.map((c, j) => { const k = c + '>' + cls[nx(j)]; if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); });
      cls = next;
      if (ids.size === count) break;
      count = ids.size;
    }
    const id = new Map(), reps = [];
    for (let j = 0, seen = new Set(); !seen.has(j); j = nx(j)) { seen.add(j); if (!id.has(cls[j])) { id.set(cls[j], reps.length); reps.push(j); } }
    const next = reps.map((j) => id.get(cls[nx(j)])), out = reps.map((j) => outAt(j)), push = reps.map((j) => pushAt(j));
    const good = out.map(Boolean);
    for (let ch = true; ch;) { ch = false; next.forEach((x, u) => { if (!good[u] && good[x]) { good[u] = true; ch = true; } }); }
    return { next: next.map((x, u) => (good[u] && good[x] ? x : -1)), out, push };
  }

  /**
   * גרסה אחת של האוטומט. כל בלוק נספר ביחידות של המילה שלו: X = c·x + d יחידות בבלוק הפותח, Y בבלוק הסוגר,
   * והקשר a·x − b·y REL k הופך לקשר בין X ל-Y:  A·X − B·Y REL K  (אחרי הצבה וחלוקה ב-gcd).
   * "לוח" C(X) = כמה סמלים צריכים להיות במחסנית אחרי X יחידות של הבלוק הפותח, והבלוק הסוגר שולף סמל אחד בכל יחידה:
   *   =   C(X) = (A·X − K)/B, ומותר לסיים את הבלוק הפותח רק כשזה מספר שלם ≥ 0 (ומתאים לתנאים על y). הסוגר שולף את כולם.
   *   ≤   C(X) = ⌈(A·X − K)/B⌉ (לפחות 0). הסוגר שולף את כולם, ואחר כך מותרות עוד יחידות בלי שליפה.
   *   ≥   C(X) = ⌊(A·X − K)/B⌋ (סיום רק כשזה ≥ 0). בזוג "חופשי" (החיצוני האחרון, בלי זוג בתוכו): מותר שיישארו סמלים, ואין בדיקה.
   *       בכל מקום אחר: כל יחידה דוחפת עד מה שבלוח (אפשר פחות), והסוגר שולף בדיוק את מה שנדחף.
   *   ≠   רק בזוג חופשי: כמו =, והקבלה הפוכה. אם (A·X − K)/B שלם: מקבלים כשנשארו סמלים, או אחרי שכולם נשלפו ונקראה עוד
   *       יחידה אחת לפחות. אחרת כל Y מתאים. (במקום אחר ≠ מתפצל לשתי גרסאות, > ו-<.)
   * כך aⁿb²ⁿ יוצא "כל a דוחף שניים, כל b שולף אחד", ו-n = m + 1 יוצא "ה-a הראשון לא דוחף".
   * אחרי כל זוג חיצוני יש בדיקה שהמחסנית ריקה (ε,Z/Z); noEps הופך אותה לסימון של הסמל הראשון. לזוג מקונן יש סמל משלו,
   * כך שסמל שנשאר ממנו חוסם את הזוג שמסביבו, והבדיקה של הזוג החיצוני תופסת גם אותו.
   */
  function linkVariant(ast, links, okVar, syms) {
    const B = { n: 0, rules: [], acc: new Set() };
    const add = () => B.n++;
    const rule = (from, to, read, pop, push) => B.rules.push({ from, to, read: read || '', pop: pop || '', push: push || [] });
    const jump = (from, to, push) => { for (const s of from) rule(s, to, '', '', push); };
    const empty = (s, to) => rule(s, to, '', BOT, [BOT]);                                        // רק כשהמחסנית ריקה
    const full = (s, to) => B.rules.push({ from: s, to, read: '', pop: '', push: [], full: true });   // רק כשהיא לא ריקה
    const rep = (c, n) => Array.from({ length: n }, () => c);
    /** לולאה של יחידות לפי האוטומט האונרי A; alts(u): פעולות המחסנית האפשריות באות הראשונה של היחידה שיוצאת מהמצב u */
    const loop = (A, word, alts) => {
      const nodes = A.next.map(() => add()), letters = Array.from(word);
      A.next.forEach((x, u) => {
        if (x < 0) return;
        let s = nodes[u];
        letters.forEach((ch, i) => {
          const d = i === letters.length - 1 ? nodes[x] : add();
          if (i === 0) for (const o of alts(u)) rule(s, d, ch, o.pop, o.push); else rule(s, d, ch);
          s = d;
        });
      });
      return nodes;
    };
    const NONE = () => [{ pop: '', push: [] }];
    /** התנאים על מספר היחידות X של בלוק עם משתנה: X = c·x + d, ו-x מקיים את התנאים שעליו */
    const units = (b) => {
      const U = okVar[b.e.v], c = b.e.c, d = b.e.d;
      return { T: d + c * (U.T + 1), P: c * U.P, ok: (X) => X >= d && (X - d) % c === 0 && U.ok((X - d) / c) };
    };
    for (const l of links) {
      const bi = ast.blocks[l.i].e, bj = ast.blocks[l.j].e;
      // a·(X − d1)/c1 − b·(Y − d2)/c2 REL k   <=>   (a·c2)·X − (b·c1)·Y REL k·c1·c2 + a·c2·d1 − b·c1·d2
      const a = l.a * bj.c, b = l.b * bi.c, k = l.k * bi.c * bj.c + l.a * bj.c * bi.d - l.b * bi.c * bj.d, g = gcd(a, b);
      if ((l.rel === '=' || l.rel === '!=') && k % g !== 0) return null;
      l.A = a / g; l.Bq = b / g;
      l.K = l.rel === '>=' ? Math.ceil(k / g) : l.rel === '<=' ? Math.floor(k / g) : k / g;
      l.sym = syms[links.indexOf(l)];
      const val = (X) => l.A * X - l.K;
      l.exact = (X) => val(X) >= 0 && val(X) % l.Bq === 0;
      l.C = (X) => Math.max(0, l.rel === '>=' || l.rel === '!=' ? Math.floor(val(X) / l.Bq) : Math.ceil(val(X) / l.Bq));
      // איך מותר לסיים את הבלוק הפותח: 0 = אסור, 1 = מותר, 2 (רק ב-≠) = מותר, וכל Y מתאים
      l.out = (X) => (l.rel === '<=' ? 1 : l.rel === '>=' ? (val(X) >= 0 ? 1 : 0) : l.rel === '=' ? (l.exact(X) ? 1 : 0) : l.exact(X) ? 1 : 2);
    }
    const start = add();
    let cur = [start];
    for (let i = 0; i < ast.blocks.length; i++) {
      const b = ast.blocks[i], e = b.e, opening = links.find((l) => l.i === i), closing = links.find((l) => l.j === i);
      if (!e.v) {
        if (e.d > 0) { const A = { next: Array.from({ length: e.d + 1 }, (_, u) => (u < e.d ? u + 1 : -1)) }, nodes = loop(A, b.word, NONE); jump(cur, nodes[0]); cur = [nodes[e.d]]; }
        continue;
      }
      let exits;
      if (opening) {
        const l = opening, U = units(b), V = l.shared ? null : units(ast.blocks[l.j]), fold = l.rel === '=' && V;
        // בשוויון מספר היחידות של הבלוק הסוגר נקבע מ-X, אז התנאים עליו נבדקים כבר כאן, והבלוק הסוגר רק שולף
        const out = (X) => (U.ok(X) && (!fold || !l.exact(X) || V.ok(l.C(X))) ? l.out(X) : 0);
        const T = Math.max(U.T, Math.ceil(Math.max(0, l.K) / l.A) + 1, fold ? Math.ceil((l.Bq * (V.T + 1) + Math.max(0, l.K)) / l.A) + 1 : 0);
        const A = lasso(T, lcm(U.P, fold ? l.Bq * V.P : l.Bq), out, (X) => l.C(X + 1) - l.C(X));
        if (!A) return null;
        const pushes = (n) => (l.rel === '>=' && !l.loose ? Array.from({ length: n + 1 }, (_, t) => ({ pop: '', push: rep(l.sym, n - t) })) : [{ pop: '', push: rep(l.sym, n) }]);
        const nodes = loop(A, b.word, (u) => pushes(A.push[u]));
        for (const o of pushes(l.C(0))) jump(cur, nodes[0], o.push);       // K שלילי: סמלים שנדחפים מראש (מתמזגים למעבר הקורא הבא)
        exits = nodes.filter((_, u) => A.out[u] === 1);
        l.any = nodes.filter((_, u) => A.out[u] === 2);
        if (l.any.length && l.j !== i + 1) return null;                    // "כל Y מתאים" קופץ ישר לבלוק הסוגר: רק כשהוא הבלוק הבא
      } else if (closing) {
        const l = closing, U = l.shared || l.rel === '=' ? { T: 0, P: 1, ok: () => true } : units(b);
        const A = lasso(U.T, U.P, (Y) => (U.ok(Y) ? 1 : 0), () => 0);
        if (!A) return null;
        const nodes = loop(A, b.word, () => [{ pop: l.sym, push: [] }]), ok = (list) => list.filter((_, u) => A.out[u]);
        jump(cur, nodes[0]);
        if (l.rel === '<=') {                  // אחרי שכל הסמלים נשלפו: עוד יחידות בלי שליפה
          const free = loop(A, b.word, NONE);
          nodes.forEach((s, u) => (l.top ? empty(s, free[u]) : rule(s, free[u])));
          exits = ok(free);
        } else if (l.rel === '!=') {
          const left = add(), same = nodes.map((_, u) => (A.next[u] < 0 ? -1 : add())), free = loop(A, b.word, NONE);
          for (const s of ok(nodes)) full(s, left);                        // נשארו סמלים: Y קטן מדי
          nodes.forEach((s, u) => {                                        // כולם נשלפו (שוויון): רק אחרי עוד יחידה
            if (same[u] < 0) return;
            const letters = Array.from(b.word);
            empty(s, same[u]);
            let t = same[u];
            letters.forEach((ch, x) => { const d = x === letters.length - 1 ? free[A.next[u]] : add(); rule(t, d, ch); t = d; });
          });
          jump(l.any, free[0]);                                            // אין Y שנותן שוויון: כל Y מתאים
          exits = [left].concat(ok(free));
        } else {
          exits = ok(nodes);
          if (l.top && !l.loose) { const z = add(); for (const s of exits) empty(s, z); exits = [z]; }
        }
      } else {
        const U = units(b), A = lasso(U.T, U.P, (X) => (U.ok(X) ? 1 : 0), () => 0);
        if (!A) return null;
        const nodes = loop(A, b.word, NONE);
        jump(cur, nodes[0]);
        exits = nodes.filter((_, u) => A.out[u]);
      }
      cur = exits.length ? exits : [add()];
    }
    for (const s of cur) B.acc.add(s);
    return noEps({ n: B.n, start, acc: B.acc, rules: B.rules });
  }

  /** איחוד של אוטומטים (ir) שכבר בלי מעברי ε: מצב התחלה חדש שמתנהג כמו מצבי ההתחלה של כולם. */
  function unionIR(parts) {
    const B = { n: 1, rules: [], acc: new Set() };
    for (const p of parts) {
      const off = B.n;
      B.n += p.n;
      for (const r of p.rules) B.rules.push(Object.assign({}, r, { from: r.from + off, to: r.to + off }));
      B.rules.push({ from: 0, to: p.start + off, read: '', pop: '', push: [] });
      for (const s of p.acc) B.acc.add(s + off);
    }
    const rank = [0];
    for (const p of parts) { const base = rank.length * 1000; rankOf(p).forEach((r, s) => rank.push(base + s)); }
    const x = closeEps({ n: B.n, start: 0, acc: B.acc, rules: B.rules, rank });
    return x && tidy(x);
  }

  /** אוטומט מחסנית בלי מסעי ε לשפת בלוקים עם קשרים (אותה משפחה כמו L.buildPDA). null אם מחוץ למשפחה. */
  function linkPDA(ast, an, split) {
    if (ast.kind !== 'blocks' || !an.links) return null;
    if (ast.blocks.some((b) => b.e.d < 0 || (b.e.v && b.e.c < 1))) return null;
    const linkAtoms = new Set(an.links.map((l) => l.atom).filter(Boolean)), byVar = {};
    for (const a of L.conjuncts(an.cond)) {
      if (a.op === 'true' || linkAtoms.has(a)) continue;
      const inf = L.info(a);
      if (inf.vAll.size === 0) { if (!L.evalC(a, {}, '')) return null; continue; }
      if (inf.vAll.size !== 1) return null;
      const v = [...inf.vAll][0];
      (byVar[v] = byVar[v] || []).push(a);
    }
    const okVar = {};
    for (const b of ast.blocks) {
      const v = b.e.v;
      if (!v || okVar[v]) continue;
      const c = byVar[v] ? { op: 'and', args: byVar[v] } : { op: 'true' }, tp = L.classParams(c, [v]);
      okVar[v] = { T: tp.T[v], P: tp.P[v], ok: (x) => L.evalC(c, { [v]: x }, '') };
    }
    const inside = (p, q) => q.i < p.i && p.j < q.j;
    const outer = an.links.filter((l) => !an.links.some((q) => inside(l, q))).sort((p, q) => p.i - q.i);
    let variants = [[]];
    for (const l of an.links) {
      const base = l.shared ? { i: l.i, j: l.j, a: 1, b: 1, k: 0, shared: l.shared } : { i: l.i, j: l.j, a: l.a, b: l.b, k: l.k };
      base.top = outer.includes(l);
      // זוג "חופשי": החיצוני האחרון, בלי זוג בתוכו. אחריו אף אחד לא בודק את המחסנית, אז מותר שיישארו בה סמלים
      const loose = base.top && l === outer[outer.length - 1] && !an.links.some((q) => inside(q, l));
      const opts = l.shared || l.rel === '=' ? [{ rel: '=' }] : l.rel === '>=' ? [{ rel: '>=', loose }] : l.rel === '>' ? [{ rel: '>=', k: l.k + 1, loose }] : l.rel === '<=' ? [{ rel: '<=' }] : l.rel === '<' ? [{ rel: '<=', k: l.k - 1 }]
        : loose && !split ? [{ rel: '!=' }] : [{ rel: '>=', k: l.k + 1, loose }, { rel: '<=', k: l.k - 1 }];
      variants = variants.flatMap((vs) => opts.map((o) => vs.concat([Object.assign({}, base, o)])));
    }
    if (variants.length > 4) return null;
    // סמל לכל זוג: A לזוגות החיצוניים (הם אחד אחרי השני, וכל אחד מתחיל על מחסנית ריקה), ולכל זוג מקונן אות משלו
    const free = Array.from('ABCDEFGHIJKLMNOPQRSTUVW').filter((c) => !ast.alphabet.includes(c));
    let nextSym = 1;
    const syms = an.links.map((l) => (outer.includes(l) ? free[0] : free[nextSym++]));
    if (syms.some((s) => !s)) return null;
    const parts = variants.map((vs) => linkVariant(ast, vs, okVar, syms));
    if (parts.some((p) => !p)) return split || !variants.some((vs) => vs.some((l) => l.rel === '!=')) ? null : linkPDA(ast, an, true);   // ≠ ישיר לא התאים: שתי גרסאות
    const x = parts.length === 1 ? parts[0] : unionIR(parts);
    return x && machineOf(x, ast.alphabet);
  }

  /* ---------- איחוד ושרשור של מכונות שכבר בלי מסעי ε ---------- */
  function joinNoEps(kind, ms, alphabet) {
    const B = { n: 1, rules: [], acc: new Set() };
    const used = new Set(alphabet.concat([BOT])), marks = [];
    let prev = [0], failed = false;
    ms.forEach((m, i) => {
      const p = irOf(m), off = B.n, ren = new Map();
      B.n += p.n;
      // בשרשור: סמלי המחסנית של כל חלק שונים משל החלקים שלפניו, כדי שלא ישלוף את מה שהם השאירו
      const isMark = (c) => (m.bottomMarks || []).some((x) => x.mark === c);
      if (kind === 'concat' && m.type === 'pda') for (const c of m.stackAlphabet.filter((x) => !isMark(x)).concat(m.stackAlphabet.filter(isMark))) {
        if (c === BOT) continue;
        if (used.has(c)) { const n = Array.from(isMark(c) ? MARK_NAMES : 'ABCDEFGHIJKLMNOPQRSTUVW').find((x) => !used.has(x)); if (!n) { failed = true; return; } ren.set(c, n); used.add(n); } else used.add(c);
      }
      const nm = (c) => ren.get(c) || c;
      for (const x of m.bottomMarks || []) if (!marks.some((y) => y.mark === nm(x.mark))) marks.push({ mark: nm(x.mark), of: nm(x.of) });
      for (const r of p.rules) B.rules.push({ from: r.from + off, to: r.to + off, read: r.read, pop: r.pop === '' ? '' : nm(r.pop), push: r.push.map(nm) });
      for (const s of kind === 'union' ? [0] : prev) B.rules.push({ from: s, to: p.start + off, read: '', pop: '', push: [] });
      prev = Array.from(p.acc).map((s) => s + off);
      if (kind === 'union' || i === ms.length - 1) prev.forEach((s) => B.acc.add(s));
    });
    const x = failed ? null : closeEps({ n: B.n, start: 0, acc: B.acc, rules: B.rules });
    if (!x) return null;
    const y = tidy(x);
    // כאן הסמלים כבר אותיות סופיות (X, Y...), אז בונים את המכונה ישר
    const m = M.createMachine('pda', { alphabet, stackAlphabet: [BOT], stackStart: BOT, acceptBy: 'final' });
    for (let s = 0; s < y.n; s++) M.addState(m, { id: 's' + s, name: 'q' + s, accepting: y.acc.has(s) });
    m.start = 's' + y.start;
    const syms = [];
    for (const r of y.rules) { M.addTransition(m, 's' + r.from, 's' + r.to, [{ read: r.read, pop: r.pop, push: r.push.join('') }]); for (const c of r.push.concat(r.pop ? [r.pop] : [])) if (!syms.includes(c)) syms.push(c); }
    setMarks(m, marks);
    const mk = (c) => m.bottomMarks.some((x) => x.mark === c);
    m.stackAlphabet = [BOT].concat(syms.filter((c) => !mk(c)).sort(), syms.filter(mk));
    L.layoutMachine(m);
    return m;
  }

  /** המכונה לשפה כשמסעי ε כבויים (בלי בדיקה עצמית). אס"ד ומכונת טיורינג כמו תמיד; אוטומט מחסנית בלי מעבר שלא קורא אות. */
  function machineNoEps(ast) {
    const an = L.analyze(ast);
    if (an.cls !== 'cf' && an.cls !== 'cfany') return L.machineFor(ast, { eps: true });
    const combined = (u) => {
      if (u.flat) return machineNoEps(u.flat);
      const ms = u.parts.map((p) => machineNoEps(p));
      return ms.some((m) => !m) ? null : joinNoEps(u.kind, ms, u.alphabet);
    };
    if (an.viaUnion) return combined(an.viaUnion);
    if (an.engine === 'vec') return pdaNoEps(L.vecPDA(ast, an));
    if (L.isCombined(ast)) return combined(ast);
    let m = ast.kind === 'blocks' && an.links ? linkPDA(ast, an) : null;
    if (!m) m = pdaNoEps(L.buildExtraPDA(ast));
    if (!m && ast.kind === 'blocks') { const v = L.analyzeVec(ast); if (v && v.mode === 'C1') m = pdaNoEps(L.vecPDA(ast, v)); }
    if (!m) m = pdaNoEps(L.machineFor(ast, { eps: true }));      // אחרון: הבנייה הרגילה, אם יש בה רק קפיצות ו-ε,Z/Z
    return m;
  }

  /* ---------- אסל"ד בלי מעברי ε לביטוי רגולרי ---------- */
  /**
   * בניית המקומות (Glushkov): מצב התחלה ומצב לכל אות שבביטוי, ומעבר מאות לכל אות שיכולה לבוא אחריה. אין בה מעברי ε בכלל.
   * אחר כך מאחדים מצבים שמתנהגים אותו דבר (אותה קבלה ואותם מעברים), ומורידים מצבים שלא מגיעים מהם למצב מקבל.
   * ל-(a|b)*abb יוצא האסל"ד המוכר: לולאה על a,b במצב ההתחלה, ואחריה a, b, b.
   * מחזיר אסל"ד במבנה של fa.js ({ n, start, acc, eps, step }), בלי eps.
   */
  function positionNFA(re, alphabet) {
    const letters = [];                                   // לכל מקום: האותיות שהוא קורא
    const walk = (n) => {                                 // -> { nul, first, last }, וממלא את follow
      switch (n.t) {
        case 'eps': return { nul: true, first: [], last: [] };
        case 'empty': return { nul: false, first: [], last: [] };
        case 'sym': case 'any': { letters.push(n.t === 'sym' ? [n.c] : alphabet.slice()); follow.push(new Set()); const p = letters.length - 1; return { nul: false, first: [p], last: [p] }; }
        case 'cat': {
          let cur = { nul: true, first: [], last: [] };
          for (const x of n.a) {
            const r = walk(x);
            for (const p of cur.last) for (const q of r.first) follow[p].add(q);
            cur = { nul: cur.nul && r.nul, first: cur.nul ? cur.first.concat(r.first) : cur.first, last: r.nul ? cur.last.concat(r.last) : r.last };
          }
          return cur;
        }
        case 'alt': { const rs = n.a.map(walk); return { nul: rs.some((r) => r.nul), first: rs.flatMap((r) => r.first), last: rs.flatMap((r) => r.last) }; }
        case 'star': case 'plus': { const r = walk(n.a); for (const p of r.last) for (const q of r.first) follow[p].add(q); return { nul: n.t === 'star' || r.nul, first: r.first, last: r.last }; }
        default: throw new Error('regex node ' + n.t);
      }
    };
    const follow = [];
    const top = walk(re), n = letters.length + 1;
    if (n > 200) return null;
    // מצב 0: התחלה. מצב p+1: אחרי שנקראה האות שבמקום p
    let acc = new Set(top.last.map((p) => p + 1).concat(top.nul ? [0] : []));
    let edges = [];                                       // [מ, אות, אל]
    const into = (from, ps) => { for (const q of ps) for (const c of letters[q]) edges.push([from, c, q + 1]); };
    into(0, top.first);
    follow.forEach((f, p) => into(p + 1, f));
    // ניקוי ואיחוד, עד שאין שינוי
    let count = n, start = 0;
    for (;;) {
      const fwd = new Set([start]), live = new Set(acc);
      for (let ch = true; ch;) { ch = false; for (const [a, , b] of edges) { if (fwd.has(a) && !fwd.has(b)) { fwd.add(b); ch = true; } if (live.has(b) && !live.has(a)) { live.add(a); ch = true; } } }
      edges = edges.filter(([a, , b]) => fwd.has(a) && live.has(b));
      let cls = Array.from({ length: count }, (_, s) => (acc.has(s) ? 1 : 0));
      for (let k = -1; ;) {
        const sig = cls.map((c) => [c]);
        for (const [a, c, b] of edges) sig[a].push(c + '\u0001' + cls[b]);
        const ids = new Map(), next = sig.map((x) => { const key = x[0] + '#' + Array.from(new Set(x.slice(1))).sort().join('\u0002'); if (!ids.has(key)) ids.set(key, ids.size); return ids.get(key); });
        cls = next;
        if (ids.size === k) break;
        k = ids.size;
      }
      // מספור מחדש לפי BFS מההתחלה (רק מצבים ישיגים)
      const adj = new Map();
      for (const [a, c, b] of edges) { if (!adj.has(cls[a])) adj.set(cls[a], []); adj.get(cls[a]).push([c, cls[b]]); }
      const order = [cls[start]], id = new Map([[cls[start], 0]]);
      for (let i = 0; i < order.length; i++) for (const [, b] of (adj.get(order[i]) || []).slice().sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))) if (!id.has(b)) { id.set(b, order.length); order.push(b); }
      const seen = new Set(), ne = [];
      for (const [a, c, b] of edges) { if (!id.has(cls[a]) || !id.has(cls[b])) continue; const key = id.get(cls[a]) + '|' + c + '|' + id.get(cls[b]); if (!seen.has(key)) { seen.add(key); ne.push([id.get(cls[a]), c, id.get(cls[b])]); } }
      const nacc = new Set();
      for (const s of acc) if (id.has(cls[s])) nacc.add(id.get(cls[s]));
      const same = order.length === count && ne.length === edges.length;
      edges = ne; acc = nacc; count = order.length; start = 0;
      if (same) break;
    }
    const step = Array.from({ length: count }, () => new Map());
    for (const [a, c, b] of edges) { if (!step[a].has(c)) step[a].set(c, []); step[a].get(c).push(b); }
    return { n: count, start: 0, acc, eps: step.map(() => []), step };
  }

  /** אסל"ד של fa.js (בלי eps) -> המכונה של הכלי. */
  function nfaMachine(nfa, alphabet) {
    const m = M.createMachine('nfa', { name: 'אסל"ד מהשפה', alphabet });
    for (let s = 0; s < nfa.n; s++) M.addState(m, { id: 's' + s, name: 'q' + s, accepting: nfa.acc.has(s) });
    m.start = 's' + nfa.start;
    nfa.step.forEach((mp, a) => { for (const c of alphabet) for (const b of mp.get(c) || []) M.addTransition(m, 's' + a, 's' + b, [{ read: c }]); });
    L.layoutMachine(m);
    return m;
  }

  /**
   * תכונה של מילה שהיא "מתחילה ב- / מסתיימת ב- / מכילה", או "או" של כאלה, כביטוי רגולרי: uΣ*, Σ*u, Σ*uΣ*. אחרת null.
   * כך "מכילה aba או מסתיימת ב-bb" יוצא האסל"ד שמנחש: לולאה על כל האותיות במצב ההתחלה, ושני מסלולים.
   */
  function propRegex(ast) {
    if (ast.kind !== 'prop' || !ast.cond) return null;
    const any = () => ({ t: 'star', a: { t: 'any' } }), word = (w) => Array.from(w).map((c) => ({ t: 'sym', c }));
    const atoms = ast.cond.op === 'or' ? ast.cond.args : [ast.cond], alts = [];
    for (const a of atoms) {
      if (!['starts', 'ends', 'has'].includes(a.op) || !a.word) return null;
      alts.push({ t: 'cat', a: (a.op === 'starts' ? [] : [any()]).concat(word(a.word), a.op === 'ends' ? [] : [any()]) });
    }
    return alts.length === 1 ? alts[0] : { t: 'alt', a: alts };
  }
  /** r·x ∪ r·y = r·(x ∪ y): כשכל האפשרויות של איחוד מתחילות באותו ביטוי, הוא יוצא החוצה (ואז ההתחלה משותפת גם באסל"ד). */
  function factor(re) {
    if (re.t !== 'alt') return re;
    const parts = re.a.map((x) => (x.t === 'cat' ? x.a : [x])), key = (x) => JSON.stringify(x);
    let k = 0;
    while (parts.every((p) => p.length > k + 1) && parts.every((p) => key(p[k]) === key(parts[0][k]))) k++;
    if (!k) return re;
    return { t: 'cat', a: parts[0].slice(0, k).concat([{ t: 'alt', a: parts.map((p) => (p.length - k === 1 ? p[k] : { t: 'cat', a: p.slice(k) })) }]) };
  }

  /**
   * אסל"ד לביטוי רגולרי כשמסעי ε כבויים: בניית המקומות, אם היא לא גדולה מהאס"ד המינימלי בלי המלכודת (dfa: המכונה שלו).
   * מחזיר מכונה, או null (ואז האסל"ד הוא האס"ד המינימלי בלי המלכודת, כמו תמיד). השקילות לאס"ד המינימלי נבדקת כאן, במלואה.
   */
  function regexNFA(ast, dfa) {
    const re = ast.kind === 'regex' ? ast.re : propRegex(ast);
    if (!re) return null;
    const nfa = positionNFA(factor(re), ast.alphabet);
    if (!nfa || !nfa.n) return null;
    const trap = M.trapStates(dfa), states = dfa.states.length - trap.size;
    const rules = (x) => x.transitions.filter((t) => !trap.has(t.from) && !trap.has(t.to)).reduce((k, t) => k + t.labels.length, 0);
    const m = nfaMachine(nfa, ast.alphabet);
    if (m.states.length > states || (m.states.length === states && rules(m) > rules(dfa))) return null;
    if (!L.compare(L.minimize(L.determinize(nfa, ast.alphabet)), L.toDFA(ast), 1).equal) return null;
    return m;
  }

  /**
   * האסל"ד שמוצג כשבוחרים "אסל"ד" לשפה רגולרית (dfa: האס"ד המינימלי שנבנה, עם הבדיקות והשם שלו).
   * תמיד בלי מעברי ε: האס"ד המינימלי בלי מצב המלכודת. כשמסעי ε כבויים ולנוסחה שהיא ביטוי רגולרי: האסל"ד של בניית המקומות,
   * אם הוא לא גדול יותר (opts.eps; ברירת מחדל: ההגדרה).
   */
  function nfaOf(ast, dfa, opts) {
    const eps = opts && opts.eps != null ? !!opts.eps : M.epsMoves();
    const n = eps ? null : regexNFA(ast, dfa);
    if (n) { n.tests = (dfa.tests || []).map((t) => Object.assign({}, t)); n.name = dfa.name; if (dfa.language) n.language = Object.assign({}, dfa.language); return n; }
    const m = JSON.parse(JSON.stringify(dfa)), trap = M.trapStates(dfa);
    m.type = 'nfa';
    m.states = m.states.filter((s) => !trap.has(s.id));
    m.transitions = m.transitions.filter((t) => !trap.has(t.from) && !trap.has(t.to));
    return m;
  }

  Object.assign(L, { pdaNoEps, linkPDA, machineNoEps, regexNFA, positionNFA, nfaOf, marksNote, noEpsIR: noEps, noEpsMachine: machineOf, irOfMachine: irOf });
});
