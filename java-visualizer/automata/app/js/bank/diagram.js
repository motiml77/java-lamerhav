/*
 * bank/diagram.js - שרטוט לקריאה בלבד של מכונה נתונה בשאלה מהמאגר (given): "לפניך אוטומט...", "לפניך שרטוט חלקי...".
 * אותו ניתוב (routing.js) ואותן מחלקות של הקנבס (canvas.css), כך שהשרטוט נראה כמו המכונה שעל הקנבס, רק קטן ובלי עריכה.
 * מעבר בלי תווית (חסרים בו סימני הקלט): קו מקווקו בצבע ההדגשה, ועל התווית השם שלו ("א", "ב", ...) או "?".
 * טהור (מחזיר מחרוזת SVG), נבדק ב-test/bank-given.test.js.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(root.AutomataModel || (node ? require('../model.js') : null), root.AutomataGeometry || (node ? require('../geometry.js') : null),
    root.AutomataRouting || (node ? require('../routing.js') : null));
  if (node) module.exports = api;
  else root.BankDiagram = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (M, G, RT) {
  'use strict';
  const R = G.R, PAD = 14;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  /** השורות של תווית, כמו בקנבס: באוטומט מחסנית ובמכונת טיורינג כלל בכל שורה, באוטומט סופי עד 5 סימנים בשורה */
  function lines(type, text) {
    const labels = M.parseLabels(type, text, { eps: true }).labels;
    const parts = labels.map((l) => M.formatLabel(type, l));
    if (type === 'pda' || type === 'tm') return parts;
    const out = [];
    for (let i = 0; i < parts.length; i += 5) out.push(parts.slice(i, i + 5).join(', '));
    return out;
  }

  /**
   * spec: { states: [[שם, x, y, 'A', זווית]], edges: [[מ, אל, תווית, שם למעבר חסר]] }, type: dfa / nfa / pda / tm.
   * מחזיר { svg, missing } (missing: כמה מעברים בלי תווית), או null אם אין מצבים.
   */
  function render(spec, type, opts) {
    opts = opts || {};
    if (!spec || !spec.states || !spec.states.length) return null;
    const states = spec.states.map(([id, x, y, flags, loop]) => Object.assign({ id, name: id, x, y, accepting: /A/.test(flags || '') }, loop != null ? { loopAngle: loop } : {}));
    const startId = states[0].id;
    // כמה קשתות בין אותו זוג: מאחדים לתווית אחת (כמו בכלי, מעבר אחד לכל זוג)
    const byPair = new Map();
    spec.edges.forEach(([from, to, text, tag]) => {
      const k = from + '>' + to, blank = !String(text).trim();
      if (!byPair.has(k)) byPair.set(k, { from, to, lines: [], missing: false, tag: '' });
      const e = byPair.get(k);
      if (blank) { e.missing = true; e.tag = tag || '?'; } else e.lines.push(...lines(type, text));
    });
    const edges = Array.from(byPair.values()).map((e, i) => ({ id: 'g' + i, from: e.from, to: e.to, missing: e.missing && !e.lines.length, lines: e.lines.length ? e.lines : [e.tag] }));
    const routes = RT.route(states, edges, { startId });

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (x, y, r) => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
    let ed = '', lb = '';
    const start = states[0], sa = G.startArrow(start);
    grow(start.x - R - 36, start.y, 4);
    ed += '<g class="ed start-arrow"><path class="ed-line" d="' + sa.d + '"/><polygon class="ed-arrow" points="' + sa.arrow + '"/></g>';
    for (const e of edges) {
      const r = routes.get(e.id);
      if (!r) continue;
      if (r.pts) for (const p of RT.sample(r.pts, 40)) grow(p.x, p.y, 4);
      const cls = 'ed' + (e.missing ? ' missing' : '');
      ed += '<g class="' + cls + '"><path class="ed-line" d="' + r.d + '"/><polygon class="ed-arrow" points="' + r.arrow + '"/></g>';
      const pl = r.label;
      grow(pl.x, pl.y, 0); grow(pl.x + pl.w, pl.y + pl.h, 0);
      lb += '<g class="lb' + (e.missing ? ' missing' : '') + '" transform="translate(' + pl.x.toFixed(1) + ' ' + pl.y.toFixed(1) + ')"><rect class="lb-bg" width="' + pl.w.toFixed(1) + '" height="' + pl.h + '" rx="5"/>' +
        e.lines.map((ln, i) => '<text class="lb-text" x="' + (pl.w / 2).toFixed(1) + '" y="' + (3 + i * 16 + 12.2) + '">' + esc(ln) + '</text>').join('') + '</g>';
    }
    let st = '';
    for (const s of states) {
      grow(s.x, s.y, R + 2);
      const nm = s.name.length > 4 ? (s.name.length > 6 ? ' small' : ' mid') : '';
      st += '<g class="st' + (s.accepting ? ' accepting' : '') + (s.id === startId ? ' start' : '') + '" transform="translate(' + s.x + ' ' + s.y + ')"><circle class="st-body" r="' + R + '"/>' +
        (s.accepting ? '<circle class="st-inner" r="' + (R - 4.5) + '"/>' : '') + '<text class="st-name' + nm + '" y="0.5">' + esc(s.name) + '</text></g>';
    }
    x0 -= PAD; y0 -= PAD; x1 += PAD; y1 += PAD;
    const w = Math.round(x1 - x0), h = Math.round(y1 - y0);
    const missing = edges.filter((e) => e.missing).length;
    const label = opts.label || 'שרטוט המכונה';
    const svg = '<svg class="bk-diagram" xmlns="http://www.w3.org/2000/svg" viewBox="' + [x0, y0, w, h].map((v) => Math.round(v)).join(' ') + '" width="' + w + '" height="' + h + '" role="img" aria-label="' + esc(label) + '" dir="ltr">' +
      '<g class="edges">' + ed + '</g><g class="labels">' + lb + '</g><g class="states">' + st + '</g></svg>';
    return { svg, missing, width: w, height: h };
  }

  return { render, lines };
});
