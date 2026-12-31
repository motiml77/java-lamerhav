/*
 * bank/window.js - חלון "מאגר שאלות", באותו מבנה כמו במאגר של התוכנות ל-Visual Studio, Eclipse ו-IntelliJ:
 * מימין: הכותרת, "ההתקדמות שלי" (X מתוך Y, ופס לכל רמה), חיפוש, סינון לפי רמה, ועץ: נושא (סמל, שם, כמה סומנו מתוך כמה)
 * שנפתח לשאלות (נקודה בצבע הקושי, שם, V למי שסיים). במרכז: הנוסח של השאלה שנבחרה, סעיף אחרי סעיף.
 * למטה: "צור תרגיל" (או "פתח את התרגיל" אם כבר התחלתם), "שאלה אקראית", "סגירה".
 * גם עוזרים לכתיבה מימין לשמאל, שמשותפים לחלון הצף של השאלה (BankView).
 */
(function (root) {
  'use strict';
  const B = root.AutomataBank, M = root.AutomataModel, L = root.AutomataLang, I = root.Icons;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  /** טקסט עברי עם קטעים לטיניים / מתמטיים: כל קטע כזה יחידה אחת משמאל לימין (כמו RtlText ב-Java). שורה חדשה נשמרת. */
  // גם סימני הסרט של מכונת טיורינג (Δ ריק, ⊢, $), חזקות ואינדקסים (aⁱ, L₁, L̄), ו-? באמצע (w?w), כדי שסרט כמו "a[1]1Δ" או "aⁱbʲ"
  // יוצגו כולם משמאל לימין
  const SUP = 'ᴿⁿᵐᵏ²⁺ⁱʲˢʳˣʸᶻᵖᵗ⁰¹³⁴⁵⁶⁷⁸⁹⁻₀₁₂₃₄₅₆₇₈₉ₖₙ';
  const C = 'A-Za-z0-9Σε' + SUP + '_#Δ⊢$∅^…';
  const RUN = new RegExp('([' + C + '({[⌊∪∩∈∉|=≠≡≥≤<>+*/·−\'"][' + C + '(){}[\\]⌊⌋∪∩∈∉|=≠≡≥≤<>+*/·−%\'", ?̄]*[' + C + ')}\\]⌋∪∩*\'"̄]|[' + C + '])');
  /** קטע לטיני שמתחיל ב-( או נגמר ב-) בלי בן זוג בתוכו (למשל "aaa)" בתוך "(אין בה aaa)"): הסוגר נשאר מחוץ לקטע, כדי שיתהפך כמו בעברית */
  const OPEN = '({[', CLOSE = ')}]';
  const count = (x, ch) => x.split(ch).length - 1;
  function runHTML(x) {
    let pre = '', post = '';
    while (x.length > 1 && OPEN.includes(x[0]) && count(x, x[0]) > count(x, CLOSE[OPEN.indexOf(x[0])])) { pre += x[0]; x = x.slice(1); }
    while (x.length > 1 && CLOSE.includes(x[x.length - 1]) && count(x, x[x.length - 1]) > count(x, OPEN[CLOSE.indexOf(x[x.length - 1])])) { post = x[x.length - 1] + post; x = x.slice(0, -1); }
    const t = x.replace(/[\s,]+$/, ''), tail = x.slice(t.length);
    const m = math(t);
    return esc(pre) + '<bdi dir="ltr" class="bk-sym' + (m === esc(t) ? '' : ' bk-math') + '">' + m + '</bdi>' + esc(tail) + esc(post);
  }
  /**
   * חזקות ואינדקסים כמו בכתב יד: a^n, a^2n, a^(i₁), a^{n+m}, i_k וגם התווים העיליים / התחתיים (aⁿ, b²ˢ, L₁) — מוצגים
   * במספר קטן למעלה / למטה (<sup>, <sub>), ולא עם ^ ו-_ . מחזיר HTML (הטקסט עצמו כבר בטוח: עובר esc)
   */
  const UP = { 'ᴿ': 'R', 'ⁿ': 'n', 'ᵐ': 'm', 'ᵏ': 'k', '²': '2', '⁺': '+', 'ⁱ': 'i', 'ʲ': 'j', 'ˢ': 's', 'ʳ': 'r', 'ˣ': 'x', 'ʸ': 'y', 'ᶻ': 'z', 'ᵖ': 'p', 'ᵗ': 't', '⁰': '0', '¹': '1', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '−' };
  const DOWN = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', 'ₖ': 'k', 'ₙ': 'n' };
  const UPS = new RegExp('[' + Object.keys(UP).join('') + ']+', 'g'), DOWNS = new RegExp('[' + Object.keys(DOWN).join('') + ']+', 'g');
  function math(t) {
    let out = '';
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (c === '^' && i + 1 < t.length) {
        const open = t[i + 1], close = open === '(' ? ')' : open === '{' ? '}' : '';
        if (close) {   // ^( ... ) / ^{ ... } עם סוגריים מקוננים
          let d = 0, j = i + 1;
          for (; j < t.length; j++) { if (t[j] === open) d++; else if (t[j] === close && --d === 0) break; }
          if (j < t.length) { out += '<sup>' + math(t.slice(i + 2, j)) + '</sup>'; i = j; continue; }
        }
        const k = /^(?:[0-9]*[A-Za-z]|[0-9]+|[*+R])/.exec(t.slice(i + 1));   // ^n, ^2n, ^3, ^*, ^R
        if (k) { out += '<sup>' + esc(k[0]) + '</sup>'; i += k[0].length; continue; }
      }
      if (c === '_' && i > 0 && /[A-Za-z]/.test(t[i - 1]) && /^[a-z0-9](?![A-Za-z0-9])/.test(t.slice(i + 1))) { out += '<sub>' + esc(t[i + 1]) + '</sub>'; i++; continue; }   // i_k
      out += esc(c);
    }
    return out.replace(UPS, (x) => '<sup>' + [...x].map((ch) => UP[ch]).join('') + '</sup>').replace(DOWNS, (x) => '<sub>' + [...x].map((ch) => DOWN[ch]).join('') + '</sub>');
  }
  const rtl = (t) => String(t || '').split('\n').map((line) => line.split(RUN).map((x, i) => (i % 2 ? runHTML(x) : esc(x))).join('')).join('<br>');

  /*
   * הנוסח של פתיחה או של סעיף, באותו מבנה כמו במאגר של Java ו-C# (eclipse-bank/.../BankText.java): כל שורה היא פסקה, מיושרת לשני הצדדים;
   * "לדוגמה" והעובדות שאחריה בתיבה אחת, עובדה בכל שורה; פריטים (•, (i)) בהזחה; ונוסחה ארוכה בסוף שורה ("...: L = { ... }") בשורה משלה,
   * משמאל לימין. קטע משמאל לימין הוא יחידה אחת: לא נמתח ולא נשבר, והאות או סימן הפיסוק שצמודים אליו נשארים איתו (bk-nb).
   */
  const HEB = /[\u0590-\u05FF]/;
  const EXAMPLE = /^(לדוגמה|דוגמה|דוגמאות)(?=[ :,])/;
  const AFTER_EXAMPLE = /^(בנו|רשמו|הסבירו|כתבו|קבעו|מצאו|הוכיחו|נתונ|נגדיר|נסמן|לפניכם|המכונה|בכלי|בשרטוט|שימו לב|הערה|רמז|רישא|בשאלה|כש-?x|\(אין|\(בסעיף)/;
  const LEAD = /^((?:לדוגמה|דוגמה|דוגמאות)[^:,]{0,45}[:,]|(?:שימו לב|הערה|רמז):)\s*(.*)$/;
  const MARK = /^(•|\((?:\d|i{1,3}|iv|v)\))\s+(.*)$/;
  const nb = (html) => html.replace(/[^\s<>]*(?:<bdi [^>]*>[\s\S]*?<\/bdi>[^\s<>]*)+/g, (x) => '<span class="bk-nb">' + x + '</span>');
  const inline = (t) => nb(rtl(t));
  function qtext(t) {
    let out = '', box = false;
    const close = () => { if (box) { out += '</div>'; box = false; } };
    const line = (x, cls) => {
      const long = /^(.*[\u0590-\u05FF][^:]*:)\s+([^\u0590-\u05FF]*[={|][^\u0590-\u05FF]{12,})$/.exec(x);   // נוסחה ארוכה — בשורה משלה
      if (long) return '<p class="' + cls + '">' + inline(long[1]) + '</p>' + values(long[2]);
      return '<p class="' + cls + '">' + inline(x) + '</p>';
    };
    const values = (x) => '<div class="bk-vals"><bdi dir="ltr" class="bk-sym' + (math(x) === esc(x) ? '' : ' bk-math') + '">' + math(x.trim()) + '</bdi></div>';
    for (const raw of String(t || '').split('\n')) {
      const l = raw.trim();
      if (!l) continue;
      if (EXAMPLE.test(l)) { if (!box) { out += '<div class="bk-exbox">'; box = true; } } else if (box && AFTER_EXAMPLE.test(l)) close();
      const m = MARK.exec(l), lead = LEAD.exec(l);
      if (m) out += '<div class="bk-item"><span class="bk-mark" dir="ltr">' + esc(m[1]) + '</span>' + (HEB.test(m[2]) ? '<div>' + inline(m[2]) + '</div>' : values(m[2])) + '</div>';
      else if (!HEB.test(l)) out += values(l);
      else if (lead) out += '<p class="bk-p"><b class="bk-cue">' + inline(lead[1]) + '</b>' + (lead[2] ? ' ' + inline(lead[2]) : '') + '</p>';
      else out += line(l, 'bk-p');
    }
    close();
    return '<div class="bk-qt">' + out + '</div>';
  }
  const formula = (s) => { try { return L.pretty(L.parse(s)).html; } catch (e) { return esc(s); } };
  const word = (w) => (w === '' ? 'ε' : esc(w));
  const chips = (ws, cls) => '<span class="bk-words" dir="ltr">' + ws.map((w) => '<span class="w-chip ' + cls + '">' + word(w) + '</span>').join('') + '</span>';
  const TYPE = (t) => M.TYPE_INFO[t];
  const typeTag = (t) => '<span class="type-tag ' + t + '">' + TYPE(t).en + '</span>';
  const dot = (level) => '<span class="bk-dot ' + level + '" aria-hidden="true"></span>';
  const vMark = (on, title) => (on ? '<span class="bk-v" title="' + esc(title || 'סיימתי') + '">' + I.get('check', 12) + '</span>' : '');

  /**
   * מכונה נתונה (given) של השאלה (s חסר) או של סעיף: שרטוט לקריאה בלבד, עם כותרת, מקרא קטן, ו"הגדלה" (חלון גדול מעל הכול).
   * בסעיף שבונים בו ("השלימו את השרטוט") נאמר גם שהשרטוט נטען לקנבס כשמתחילים.
   */
  function givenHTML(q, s) {
    const g = B.givenSpec(q, s), D = root.BankDiagram;
    if (!g || !D) return '';
    if (s && s.given === 'question') return '<p class="bk-fig-note">' + I.get('info', 13) + '<span>כשמתחילים את הסעיף, ' + (B.givenType(q, s) === 'tm' ? 'המכונה הנתונה' : 'האוטומט הנתון') + ' שבפתיחה כבר על הקנבס. משלימים אותו שם.</span></p>';
    const type = B.givenType(q, s), build = !!(s && (s.kind === 'build' || s.kind === 'tm-output'));
    const caption = g.caption || (build ? 'השרטוט החלקי' : type === 'tm' ? 'המכונה הנתונה' : 'האוטומט הנתון');
    const d = D.render(g, type, { label: caption });
    if (!d) return '';
    const acc = g.states.some((x) => /A/.test(x[3] || ''));
    const keys = '<span class="bk-key"><svg viewBox="0 0 26 14" aria-hidden="true"><path d="M1 7h17"/><path class="ah" d="M17 3l6 4-6 4z"/></svg>מצב התחלתי</span>' +
      (acc ? '<span class="bk-key"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.6"/><circle cx="8" cy="8" r="4.2"/></svg>מצב מקבל</span>' : '') +
      (d.missing ? '<span class="bk-key miss"><svg viewBox="0 0 26 14" aria-hidden="true"><path d="M1 7h22"/></svg>מעבר שחסרים בו סימני הקלט</span>' : '') +
      (type === 'tm' && g.blank && g.blank !== '_' ? '<span class="bk-key">ריק: <bdi dir="ltr" class="bk-sym">' + esc(g.blank) + '</bdi></span>' : '');
    return '<figure class="bk-fig' + (build ? ' partial' : '') + '"><figcaption><span class="bk-fig-t">' + I.get(build ? 'pencilBox' : 'book', 15) + esc(caption) + '</span>' + typeTag(type) +
      '<button type="button" class="btn icon ghost sm bk-fig-zoom" data-bk-zoom title="הגדלה" aria-label="הגדלה של השרטוט">' + I.get('zoomIn', 15) + '</button></figcaption>' +
      '<button type="button" class="bk-fig-box" data-bk-zoom title="לחיצה מגדילה" aria-label="' + esc(caption) + ': לחיצה מגדילה">' + d.svg + '</button>' +
      '<div class="bk-keys">' + keys + '</div>' + (build ? '<p class="bk-fig-note">' + I.get('info', 13) + '<span>כשמתחילים את הסעיף, השרטוט הזה כבר על הקנבס. משלימים אותו שם.</span></p>' : '') + '</figure>';
  }

  /** "הגדלה": השרטוט בחלון גדול מעל הכול. Esc, לחיצה בחוץ או "סגירה" סוגרים */
  function zoom(fig) {
    const svg = fig && fig.querySelector('svg.bk-diagram');
    if (!svg) return;
    const t = fig.querySelector('.bk-fig-t');
    const el = document.createElement('div');
    el.className = 'bk-zoom';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', t ? t.textContent : 'שרטוט');
    el.innerHTML = '<div class="bk-zoom-win"><header><b>' + esc(t ? t.textContent : 'שרטוט') + '</b><button type="button" class="btn icon ghost sm" data-z="close" title="סגירה (Esc)" aria-label="סגירה">' + I.get('x', 16) + '</button></header><div class="bk-zoom-box"></div></div>';
    const big = svg.cloneNode(true);       // פי 1.6 מהגודל הטבעי (ולא יותר מהחלון)
    big.setAttribute('width', Math.round(svg.getAttribute('width') * 1.6));
    big.setAttribute('height', Math.round(svg.getAttribute('height') * 1.6));
    el.querySelector('.bk-zoom-box').appendChild(big);
    const close = () => { el.remove(); if (fig.isConnected) { const b = fig.querySelector('.bk-fig-box'); if (b) b.focus(); } };
    el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-z=close]')) close(); });
    el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
    document.body.appendChild(el);
    el.querySelector('[data-z=close]').focus();
  }

  /** הכרטיס של סעיף (בחלון המאגר ובחלון הצף). extra: מה שבא אחרי הנוסח (כפתורים, בדיקה) */
  function sectionBody(q, s) {
    s = B.sec(s);        // מסעי ε דלוקים: הנוסח של פעם (עם ε), אם יש לסעיף
    let h = '<div class="bk-text">' + qtext(s.text) + '</div>' + givenHTML(q, s);
    if (s.language) {
      // display: כתיבה קריאה של שפה שהנוסחה שלה ארוכה מדי לתצוגה (למשל ביטוי רגולרי מקונן). הבדיקה תמיד מול language
      h += '<div class="bk-lang"><div class="bk-formula" dir="ltr">' + (s.display ? '<span class="bk-display" dir="rtl">' + rtl(s.display) + '</span>' : formula(s.language)) + '</div>' +
        '<div class="bk-meta"><span>הא"ב: <bdi dir="ltr" class="bk-sym">Σ = {' + esc(q.alphabet.join(', ')) + '}</bdi></span>' +
        (s.kind === 'build' ? '<span class="bk-need">' + typeTag(s.machine) + 'נדרש: ' + esc(TYPE(s.machine).long) + '</span>' : '') + '</div></div>';
    }
    if (s.kind === 'tm-output') {
      h += '<div class="bk-meta"><span>הא"ב: <bdi dir="ltr" class="bk-sym">Σ = {' + esc(q.alphabet.join(', ')) + '}</bdi></span><span class="bk-need">' + typeTag('tm') + 'נדרש: מכונת טיורינג שמחשבת</span></div>' +
        '<table class="bk-cases"><thead><tr><th>קלט</th><th>' + (s.between ? 'הפלט (בין שני סימני ' + esc(s.between) + ')' : 'הפלט על הסרט') + '</th></tr></thead><tbody>' +
        s.cases.map(([i, o]) => '<tr><td dir="ltr">' + word(i) + '</td><td dir="ltr">' + word(o) + '</td></tr>').join('') + '</tbody></table>';
    }
    if (s.examples) {
      h += '<div class="bk-ex"><span class="bk-ex-t in">בשפה</span>' + chips(s.examples.in, 'in') + '</div>' +
        '<div class="bk-ex"><span class="bk-ex-t out">לא בשפה</span>' + chips(s.examples.out, 'out') + '</div>';
    }
    return h;
  }

  /** הפתיחה של שאלה: הנוסח, ואחריו המכונה הנתונה של השאלה (אם יש) */
  /** קוד שמופיע בשאלה (למשל אותה פעולה ב-Java וב-C#), זה לצד זה, משמאל לימין */
  const codeHTML = (q) => (q.question.code ? '<div class="bk-code">' + q.question.code.map((c) => '<figure><figcaption>' + esc(c.lang) + '</figcaption><pre dir="ltr"><code>' + esc(c.text) + '</code></pre></figure>').join('') + '</div>' : '');
  const introHTML = (q) => '<div class="bk-card bk-intro">' + qtext(q.question.intro) + codeHTML(q) + givenHTML(q, null) + '</div>';

  root.BankView = { esc, rtl, qtext, math, formula, word, chips, typeTag, dot, vMark, sectionBody, givenHTML, introHTML, zoom };

  class BankWindow {
    constructor(app) {
      this.app = app;
      this.progress = app.bankProgress;
      this.open = new Set();
      this.level = '';
      this.search = '';
      this.selected = null;
      this.el = null;
      this.progress.listen(() => { if (this.el) this.render(); });
      // שיעורי הבית מהמורה (bank/homework.js): כשהרשימה מתעדכנת — החלון מצויר מחדש
      if (root.BankHomework) root.BankHomework.listen(() => { if (this.el) this.render(); });
    }

    /** השאלה האחרונה שעבדו עליה נבחרת בפעם הבאה שהחלון נפתח (כמו במאגר של Java) */
    remember(id) { const q = B.question(id); if (q) { this.selected = id; this.open.add(q.topic); } }
    show(id) {
      root.Guide.unpin();
      if (!B.access('open')) { if (!B.denied('open', null, () => this.show(id))) this.app.toast('אין גישה למאגר השאלות', 'err'); return; }
      if (id) this.remember(id);
      if (!this.el) {
        this.el = document.createElement('div');
        this.el.className = 'modal-backdrop bk-backdrop';
        this.el.innerHTML = '<div class="bk-window" role="dialog" aria-modal="true" aria-label="מאגר שאלות"></div>';
        document.body.appendChild(this.el);
        this.el.addEventListener('click', (e) => this.onClick(e));
        this.el.addEventListener('input', (e) => { if (e.target.id === 'bk-search') { this.search = e.target.value; this.renderTree(); } });
        this.el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') this.close(); });
      }
      this.render();
      const s = this.el.querySelector('#bk-search');
      if (s) s.focus();
      if (root.BankHomework) root.BankHomework.opened();   // מה שהמורה שלח מאז
    }
    close() { if (this.el) { this.el.remove(); this.el = null; } }
    isOpen() { return !!this.el; }

    render() {
      const w = this.el.querySelector('.bk-window'), was = w.querySelector('#bk-hw-list'), top = was ? was.scrollTop : 0;
      w.innerHTML = '<header class="bk-titlebar"><span class="bk-tb-icon">' + I.get('bank', 16) + '</span><b>מאגר שאלות: מודלים חישוביים</b>' +
        '<button type="button" class="btn icon ghost sm" data-bk="close" title="סגירה (Esc)" aria-label="סגירה">' + I.get('x', 16) + '</button></header>' +
        '<div class="bk-body"><aside class="bk-side">' + this.sideHTML() + '</aside><main class="bk-main">' + this.mainHTML() + '</main></div>';
      const s = w.querySelector('#bk-search');
      if (s) { s.value = this.search; }
      const hw = w.querySelector('#bk-hw-list');
      if (hw) hw.scrollTop = top;
    }
    renderTree() { const t = this.el.querySelector('#bk-tree'); if (t) t.innerHTML = this.treeHTML(); }

    sideHTML() {
      const p = this.progress, all = B.questions;
      const bar = (done, n) => '<span class="bk-bar"><i style="width:' + (n ? Math.round((100 * done) / n) : 0) + '%"></i></span>';
      const levels = B.LEVELS.map((l) => { const qs = all.filter((q) => q.level === l.id), d = p.doneCount(qs); return '<div class="bk-lv"><span class="bk-lv-t ' + l.id + '">' + l.title + '</span>' + bar(d, qs.length) + '<span class="bk-lv-n">' + d + '/' + qs.length + '</span></div>'; }).join('');
      return '<div class="bk-side-head"><h2>מאגר שאלות</h2><p>מודלים חישוביים</p></div>' + this.homeworkHTML() + this.refreshHTML() +
        '<div class="bk-progress"><div class="bk-pr-head"><b>ההתקדמות שלי</b><span>' + p.doneCount(all) + ' מתוך ' + all.length + '</span></div>' + levels + '</div>' +
        '<input type="search" id="bk-search" class="bk-search" placeholder="חיפוש שאלה..." aria-label="חיפוש שאלה" autocomplete="off">' +
        '<div class="bk-chips" role="group" aria-label="רמה">' + [{ id: '', title: 'הכול' }].concat(B.LEVELS).map((l) => '<button type="button" class="bk-chip' + (this.level === l.id ? ' on' : '') + '" data-bk-level="' + l.id + '">' + l.title + '</button>').join('') + '</div>' +
        '<div class="bk-tree" id="bk-tree">' + this.treeHTML() + '</div>';
    }

    /**
     * "שיעורי בית מהמורה": שורה אחת עם כמה נשאר להגיש; לחיצה פותחת את הרשימה (עם גלילה — גם הרבה שאלות לא דוחפות את המאגר למטה):
     * לכל שיעורי בית — הכותרת, עד מתי, והשאלות (לחיצה בוחרת את השאלה); ליד שאלה שהוגשה — "הוגש" או הציון
     */
    homeworkHTML() {
      const H = root.BankHomework;
      if (!H || !H.list.length) return '';
      const due = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? +m[3] + '.' + +m[2] : ''; };
      const n = H.pending().n, open = !!this.hwOpen;
      return '<div class="bk-hw' + (open ? ' open' : '') + (n ? '' : ' alldone') + '" id="bk-hw"><button type="button" class="bk-hw-head" data-bk="homework" aria-expanded="' + open + '" aria-controls="bk-hw-list">' + I.get('book', 15) +
        '<b>שיעורי בית' + (H.teacher ? ' מהמורה ' + esc(H.teacher) : '') + '</b><span class="bk-hw-n">' + (n ? n + ' להגשה' : 'הוגשו ✓') + '</span><span class="bk-chev">' + I.get('chevronDown', 14) + '</span></button>' +
        (!open ? '' : '<div class="bk-hw-list" id="bk-hw-list">' + H.list.map((h) => '<div class="bk-hw-sheet"><div class="bk-hw-title"><span>' + esc(h.title) + '</span>' + (h.due ? '<small>להגשה עד ' + due(h.due) + '</small>' : '') + '</div>' +
          h.items.map((it) => {
            const q = B.question(it.bankId);
            if (!q) return '';
            const st = it.done ? '<span class="bk-hw-st done">' + (it.grade != null ? 'ציון ' + esc(it.grade) : 'הוגש') + '</span>' : '<span class="bk-hw-st">להגשה</span>';
            return '<button type="button" class="bk-q bk-hw-q' + (this.selected === q.id ? ' sel' : '') + '" data-bk-q="' + q.id + '">' + dot(q.level) +
              '<span class="bk-qname">' + rtl(q.title) + '</span>' + st + '</button>';
          }).join('') + '</div>').join('') + '</div>') + '</div>';
    }

    /** "רענון": התלמיד בודק עכשיו אם המורה שלח משהו (בדרך כלל זה מגיע לבד). רק לתלמיד של מורה ולמחשב מעבדה */
    refreshHTML() {
      const H = root.BankHomework;
      if (!H || !H.mode) return '';
      return '<button type="button" class="bk-refresh" data-bk="refresh"' + (this.refreshSaid ? ' disabled' : '') + '>' + I.get('redo', 14) + esc(this.refreshSaid || 'שאלות מהמורה — רענון') + '</button>';
    }
    async refreshHomework() {
      const say = (t) => { this.refreshSaid = t; if (this.el) this.render(); };
      say('בודק מול השרת…');
      const ok = await root.BankHomework.opened(), n = root.BankHomework.pending().n;
      say(!ok ? 'אין חיבור לשרת — נסו שוב' : n === 0 ? 'אין שאלות חדשות מהמורה' : n === 1 ? 'שאלה אחת להגשה' : n + ' שאלות להגשה');
      setTimeout(() => say(''), 4000);
    }

    treeHTML() {
      const p = this.progress, filtering = !!(this.search.trim() || this.level);
      return B.topics.map((t) => {
        const all = B.ofTopic(t.id), qs = all.filter((q) => B.matches(q, this.search, this.level));
        if (filtering && !qs.length) return '';
        const open = filtering || this.open.has(t.id), d = p.doneCount(all);
        let h = '<button type="button" class="bk-topic' + (open ? ' open' : '') + '" data-bk-topic="' + t.id + '" aria-expanded="' + open + '">' +
          '<span class="bk-chev">' + I.get('chevronDown', 14) + '</span><span class="bk-ticon ' + t.id + '">' + t.en + '</span><span class="bk-tname">' + esc(t.title) + '</span>' +
          '<span class="bk-tcount">' + d + '/' + all.length + '</span><span class="bk-bar sm"><i style="width:' + Math.round((100 * d) / all.length) + '%"></i></span></button>';
        if (open) {
          h += '<div class="bk-qs">' + qs.map((q) => '<button type="button" class="bk-q' + (this.selected === q.id ? ' sel' : '') + '" data-bk-q="' + q.id + '">' + dot(q.level) +
            '<span class="bk-qname">' + rtl(q.title) + '</span>' + vMark(p.done(q.id), 'סיימתי את השאלה') + '</button>').join('') + '</div>';
        }
        return h;
      }).join('') || '<p class="bk-none">אין שאלות שמתאימות לחיפוש.</p>';
    }

    mainHTML() {
      const head = '<p class="bk-lead">בוחרים שאלה מהרשימה, ונוצר תרגיל מוכן: מכונה ריקה מהסוג הנכון על הקנבס, השאלה בחלון צף לידה, ובדיקה לכל סעיף.</p>';
      const q = this.selected && B.question(this.selected);
      if (!q) return head + '<div class="bk-empty">' + I.get('bank', 40) + '<p>בחרו שאלה מהרשימה שמימין.</p></div><footer class="bk-foot">' + this.buttons(null) + '</footer>';
      const p = this.progress, topic = B.topics.find((t) => t.id === q.topic);
      const cards = q.question.sections.map((s) => '<section class="bk-card"><h3>סעיף ' + s.label + '\'' + vMark(p.sectionDone(q.id, s.label), 'הסעיף נפתר') + '</h3>' + sectionBody(q, s) + '</section>').join('');
      return head + '<div class="bk-scroll"><div class="bk-qtitle">' + dot(q.level) + '<h2>' + rtl(q.title) + '</h2>' + vMark(p.done(q.id), 'סיימתי את השאלה') + '</div>' +
        '<p class="bk-qsub ' + q.level + '">' + esc(topic.title) + ' · רמה: ' + B.levelTitle(q.level) + '</p>' +
        introHTML(q) + cards + '</div><footer class="bk-foot">' + this.buttons(q) + '</footer>';
    }

    buttons(q) {
      const has = q && this.progress.hasWork(q.id);
      return (q ? '<button type="button" class="btn primary" data-bk="create">' + (has ? 'פתח את התרגיל' : 'צור תרגיל') + '</button>' : '<button type="button" class="btn primary" disabled>צור תרגיל</button>') +
        (has ? '<button type="button" class="btn secondary" data-bk="fresh">התחלה מחדש</button>' : '') +
        '<button type="button" class="btn secondary" data-bk="random">שאלה אקראית</button><button type="button" class="btn secondary" data-bk="close">סגירה</button>';
    }

    onClick(e) {
      if (e.target === this.el) { this.close(); return; }
      const z = e.target.closest('[data-bk-zoom]');
      if (z) { zoom(z.closest('.bk-fig')); return; }
      const t = e.target.closest('[data-bk-topic]');
      if (t) { const id = t.dataset.bkTopic; if (!this.open.delete(id)) this.open.add(id); this.renderTree(); return; }
      const q = e.target.closest('[data-bk-q]');
      if (q) { this.selected = q.dataset.bkQ; const qq = B.question(this.selected); if (qq) this.open.add(qq.topic); this.render(); return; }
      const lv = e.target.closest('[data-bk-level]');
      if (lv) { this.level = lv.dataset.bkLevel; this.render(); return; }
      const b = e.target.closest('[data-bk]');
      if (!b) return;
      const act = b.dataset.bk, sel = this.selected && B.question(this.selected);
      if (act === 'close') this.close();
      else if (act === 'refresh') this.refreshHomework();
      else if (act === 'homework') { this.hwOpen = !this.hwOpen; this.render(); const h = this.el.querySelector('[data-bk=homework]'); if (h) h.focus(); }
      else if (act === 'random') {
        const pool = B.questions.filter((x) => B.matches(x, this.search, this.level) && x.id !== this.selected);
        const pick = pool[Math.floor(Math.random() * pool.length)];
        if (pick) { this.selected = pick.id; this.open.add(pick.topic); this.render(); }
      } else if ((act === 'create' || act === 'fresh') && sel) {
        if (!B.access('create', sel)) { this.close(); if (!B.denied('create', sel, () => this.show(sel.id))) this.app.toast('אין גישה ליצירת תרגיל', 'err'); return; }
        if (act === 'fresh') this.progress.clearWork(sel.id);
        this.close();
        this.app.bankFloat.start(sel.id);
      }
    }
  }

  root.BankWindow = BankWindow;
})(typeof globalThis !== 'undefined' ? globalThis : this);
