/*
 * e2e/bank-given.js - מכונה נתונה בשאלה מהמאגר (Playwright): השרטוט לקריאה בלבד בחלון המאגר ובחלון "השאלה", "הגדלה",
 * "השלימו את השרטוט" (השרטוט החלקי נטען לקנבס; משלימים; מצב נוסף לא עובר את הבדיקה), שאלת ניתוח (המכונה הנתונה על הקנבס,
 * ותשובה לדוגמה עם מסלול חישוב), שאלה בלי מכונה לבנות, קוד Java ו-C# בשאלה, וטעינה מחדש.
 * צילומים: docs/shots/r16-*.png (או לתיקייה ב-SHOTS_DIR). הרצה: node e2e/bank-given.js
 */
'use strict';
const path = require('path');
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { plainText } = require('./helpers.js');
const mock = require('./mock-launcher.js');

const OUT = process.env.SHOTS_DIR || path.resolve(__dirname, '..', '..', 'docs', 'shots');

(async () => {
  const launcher = await mock.start({ access: { state: 'teacher', name: 'מורה', email: 'teacher@example.org', role: 'teacher', apps: ['dsviz', 'automata'], canSignOut: true } });
  const browser = await chromium.launch();
  const errors = [];
  let n = 0;
  const step = async (name, fn) => { await fn(); console.log('✓ ' + (++n) + '. ' + name); };
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(launcher.url);
  await p.waitForSelector('#guide:not([hidden])');
  await p.evaluate(() => document.fonts.ready);
  await p.click('#guide [data-g=close]');
  const shot = async (name, el) => {
    await p.waitForTimeout(350);
    await p.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    if (el) await (await p.$(el)).screenshot({ path: path.join(OUT, name + '.png') });
    else await p.screenshot({ path: path.join(OUT, name + '.png') });
  };
  const openQ = async (topic, id) => {
    if (!(await p.$('.bk-window'))) { await p.click('[data-cmd=bank]'); await p.waitForSelector('.bk-window'); }
    if (!(await p.$('[data-bk-q=' + id + ']'))) await p.click('[data-bk-topic=' + topic + ']');
    await p.click('[data-bk-q=' + id + ']');
    await p.waitForSelector('.bk-qtitle');
  };
  const create = async () => { await p.click('[data-bk=create], [data-bk=fresh]'); await p.waitForSelector('#bank-float:not([hidden])'); };
  const sec = (l) => '#bf-sec-' + l;
  const canvas = () => p.evaluate(() => ({ type: App.active, states: App.machine.states.map((s) => s.name), edges: App.machine.transitions.length, empty: App.issues.filter((i) => i.code === 'EMPTY_LABEL').length, blank: App.machine.blank }));

  await step('"השלימו את השרטוט" (אס"ד): בחלון המאגר השרטוט החלקי לקריאה בלבד, עם מקרא והערה שהוא נטען לקנבס', async () => {
    await openQ('dfa', 'dfa-aaa-once');
    const fig = '.bk-main .bk-card:not(.bk-intro) .bk-fig';
    assert.ok(await p.isVisible(fig + ' svg.bk-diagram'));
    assert.equal(await p.$$eval(fig + ' svg.bk-diagram .st', (e) => e.length), 6);
    assert.match(await p.textContent(fig + ' figcaption'), /השרטוט החלקי/);
    assert.match(await p.textContent(fig + ' .bk-keys'), /מצב התחלתי/);
    assert.match(await p.textContent(fig + ' .bk-fig-note'), /כבר על הקנבס/);
    assert.equal(await p.$eval(fig + ' svg.bk-diagram', (s) => getComputedStyle(s).direction), 'ltr', 'השרטוט משמאל לימין');
    await shot('r16-bank-complete-dfa');
  });

  await step('"הגדלה": השרטוט בחלון גדול מעל המאגר; Esc סוגר רק אותו', async () => {
    await p.click('.bk-main .bk-fig .bk-fig-box');
    await p.waitForSelector('.bk-zoom svg.bk-diagram');
    const w = await p.$eval('.bk-zoom svg.bk-diagram', (s) => s.getBoundingClientRect().width);
    assert.ok(w > 700, 'גדול: ' + w);
    await shot('r16-zoom');
    await p.keyboard.press('Escape');
    assert.equal(await p.$('.bk-zoom'), null);
    assert.ok(await p.$('.bk-window'), 'חלון המאגר נשאר פתוח');
  });

  await step('"צור תרגיל": השרטוט החלקי על הקנבס (אותם מצבים ומעברים), והחלון "השאלה" אומר שמשלימים', async () => {
    await create();
    const c = await canvas();
    assert.deepEqual(c.states, ['q0', 'q1', 'q2', 'q3', 'q4', 'q5']);
    assert.equal(c.type, 'dfa');
    assert.equal(c.edges, 7);
    assert.match(await p.textContent('#bank-float .bf-info'), /השרטוט של סעיף א', להשלמה/);
    assert.ok(await p.isVisible(sec('א') + ' .bk-fig svg'), 'השרטוט גם בחלון הצף');
    await shot('r16-float-complete-dfa');
  });

  await step('מצב נוסף: השפה נכונה, אבל הסעיף לא נפתר, וההסבר אומר שאסור להוסיף מצבים', async () => {
    await p.evaluate(() => {
      const M = AutomataModel, m = App.machine, id = (nm) => m.states.find((s) => s.name === nm).id;
      App.change('השלמה', () => {
        for (const [a, b, r] of [['q1', 'q0', 'b'], ['q2', 'q5', 'b'], ['q4', 'q3', 'a'], ['q4', 'q4', 'b']]) M.addTransition(m, id(a), id(b), [{ read: r }]);
        m.states.find((s) => s.name === 'q3').accepting = true;
        m.states.find((s) => s.name === 'q4').accepting = true;
        M.addState(m, { name: 'q6', x: 300, y: 260 });
      });
    });
    await p.click(sec('א') + ' [data-bf-check]');
    await p.waitForSelector(sec('א') + ' .bf-result .lr-box.err');
    assert.match(await p.textContent(sec('א') + ' .bf-result'), /בלי להוסיף מצבים.*נוספו מצבים: q6/);
    assert.equal(await p.$(sec('א') + ' h3 .bk-v'), null, 'אין V');
    await shot('r16-extra-state');
  });

  await step('בלי המצב הנוסף: הבדיקה עוברת (הוכחה), והסעיף מסומן', async () => {
    await p.evaluate(() => App.change('מחיקה', () => AutomataModel.removeStates(App.machine, [App.machine.states.find((s) => s.name === 'q6').id])));
    await p.click(sec('א') + ' [data-bf-check]');
    await p.waitForSelector('#task-card.ok');
    await p.waitForSelector(sec('א') + ' h3 .bk-v');
  });

  await step('מכונת טיורינג להשלמה: שלושה מעברים בלי תווית (א, ב, ג) בשרטוט, ועל הקנבס הם מסומנים כשגיאה עד שמשלימים', async () => {
    await openQ('tm', 'tm-min-complete');
    const labels = await p.$$eval('.bk-main .bk-fig .lb.missing text', (e) => e.map((x) => x.textContent));
    assert.deepEqual(labels.sort(), ['א', 'ב', 'ג']);
    assert.match(await p.textContent('.bk-main .bk-keys'), /מעבר שחסרים בו סימני הקלט/);
    await shot('r16-bank-tm-complete');
    await create();
    const c = await canvas();
    assert.equal(c.type, 'tm');
    assert.equal(c.empty, 3);
    assert.equal(c.blank, 'Δ');
    await shot('r16-float-tm-complete');
  });

  await step('משלימים את שלושת המעברים: הבדיקה של המכונה המחשבת עוברת על כל הקלטים (הפלט בין שני $)', async () => {
    await p.evaluate(() => {
      const M = AutomataModel, m = App.machine, id = (nm) => m.states.find((s) => s.name === nm).id;
      App.change('השלמה', () => {
        for (const [a, b, r, w, mv] of [['q1', 'q2', '#', '#', 'R'], ['q0', 'q4', '#', '$', 'R'], ['q2', 'q6', 'Δ', '$', 'L']]) M.findTransition(m, id(a), id(b)).labels.push({ read: r, write: w, move: mv });
      });
    });
    await p.click(sec('א') + ' [data-bf-check]');
    await p.waitForSelector(sec('א') + ' .bf-result .lr-box.ok', { timeout: 20000 });
    assert.match(await p.textContent(sec('א') + ' .bf-result'), /הפלט נכון בכל \d+ הקלטים/);
  });

  await step('מכונה נתונה לניתוח (TM): המכונה על הקנבס, ותשובה לדוגמה עם מסלול החישוב', async () => {
    await openQ('tm', 'tm-half-given');
    assert.ok(await p.isVisible('.bk-main .bk-intro .bk-fig svg'), 'השרטוט בפתיחה');
    assert.match(await p.textContent('.bk-main .bk-intro .bk-fig'), /ריק: Δ/);
    assert.match(await p.textContent('#bf-sec-ה, .bk-main'), /שבפתיחה כבר על הקנבס/);
    await shot('r16-bank-tm-given');
    await create();
    const c = await canvas();
    assert.equal(c.states.length, 8);
    await p.click(sec('ה') + ' [data-bf-open], ' + sec('ה') + ' [data-bf-check]').catch(() => {});
    await p.click(sec('א') + ' [data-bf-hint]');
    const ans = await p.textContent(sec('א') + ' .bf-hint');
    assert.match(ans, /צעד 1, מצב q0: \[1\]11Δ/);
    assert.match(ans, /צעד 11, מצב q7: \[1\]ΔΔΔ/);
    // הסרט במסלול מוצג משמאל לימין כיחידה אחת
    assert.equal(await p.$eval(sec('א') + ' .bf-hint bdi', (b) => b.getAttribute('dir')), 'ltr');
    await p.evaluate(() => { const h = document.querySelector('#bf-sec-א .bf-hint'); h.scrollIntoView({ block: 'center' }); });
    await shot('r16-float-tm-trace');
  });

  await step('אסל"ד נתון: בשאלה ובקנבס, וסעיף מילים לשפה שלו', async () => {
    await openQ('nfa', 'nfa-given-fourth-last');
    assert.equal(await p.$$eval('.bk-main .bk-intro .bk-fig svg .st', (e) => e.length), 8);
    await shot('r16-bank-nfa-given');
    await create();
    assert.match(await p.textContent('#bank-float .bf-info'), /אוטומט סופי לא דטרמיניסטי הנתון/);
    assert.equal((await canvas()).type, 'nfa');
    assert.equal((await canvas()).states.length, 8);
  });

  await step('אוטומט מחסנית: שאלה בכמה סעיפים (בונים לרצף אחד, ואז הסבר)', async () => {
    await openQ('pda', 'pda-blocks-sep-b');
    assert.deepEqual(await p.$$eval('.bk-main .bk-card h3', (e) => e.map((x) => x.textContent.trim())), ["סעיף א'", "סעיף ב'", "סעיף ג'"]);
    await shot('r16-bank-pda');
  });

  await step('שאלה בלי מכונה לבנות (מילה מפרידה): "צור תרגיל" פותח את החלון, עונים בתוכו, והקנבס פנוי לטיוטה', async () => {
    await openQ('dfa', 'dfa-dist-vv');
    await create();
    assert.match(await p.textContent('#bank-float .bf-info'), /עונים בתוך החלון/);
    assert.equal((await canvas()).states.length, 0);
    await p.fill(sec('א') + ' textarea', 'w = aⁱb');
    await p.check(sec('א') + ' [data-bf-done]');
    await p.click(sec('א') + ' [data-bf-hint]');
    assert.match(await plainText(p, sec('א') + ' .bf-hint'), /w = aⁱb/);
    await shot('r16-float-explain');
  });

  await step('טעינה מחדש: החלון של שאלה בלי מכונה חוזר, בלי שגיאות', async () => {
    await p.reload();
    await p.waitForSelector('#bank-float:not([hidden])');
    assert.match(await p.textContent('#bank-float .bf-title h3'), /מילה מפרידה: vv/);
    assert.equal(await p.$eval(sec('א') + ' textarea', (t) => t.value), 'w = aⁱb');
  });

  await step('קוד Java ו-C# בשאלה, זה לצד זה, משמאל לימין', async () => {
    await openQ('tm', 'tm-third-of-sum');
    const code = await p.$$eval('.bk-main .bk-code figure', (e) => e.map((f) => [f.querySelector('figcaption').textContent, f.querySelector('pre').textContent.split('\n')[0]]));
    assert.deepEqual(code, [['Java', 'public static int foo(int x, int y)'], ['C#', 'public static int Foo(int x, int y)']]);
    const [a, b] = await p.$$eval('.bk-main .bk-code figure', (e) => e.map((f) => f.getBoundingClientRect().top));
    assert.equal(Math.round(a), Math.round(b), 'באותה שורה');
    await shot('r16-bank-code');
  });

  await browser.close();
  await launcher.close();
  assert.deepEqual(errors, [], 'שגיאות בדפדפן: ' + errors.join(' | '));
  console.log('\nכל ' + n + ' הבדיקות עברו');
})().catch((e) => { console.error(e); process.exit(1); });
