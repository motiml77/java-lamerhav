/*
 * e2e/eps.js - ההגדרה "מסעי אפסילון (ε)" ב-Chromium (Playwright): כבויה כברירת מחדל ונשמרת; באסל"ד אין צ'יפ ε בחלון המעבר
 * (והקלדת ε נותנת הסבר איך מדליקים); מדליקים והצ'יפ חוזר ו-ε עובד; מכבים ומכונה עם ε לא משתנה אבל מסומנת וההרצה נחסמת עם ההסבר;
 * באוטומט מחסנית "קוראים" לא יכול להיות ε (שליפה ודחיפה כן); הדוגמאות בגרסה בלי ε; ושאלה מהמאגר נפתרת עם ברירת המחדל,
 * ומכונה עם ε מקבלת "הדלקת מסעי ε" במקום כישלון מבלבל. הדף מוגש משרת מדומה של התוכנה (המאגר צריך מורה מחובר).
 * צילומים (deviceScaleFactor 2): eps-*.png בתיקייה SHOTS_DIR (ברירת מחדל: docs/shots). הרצה: node e2e/eps.js
 */
'use strict';
const path = require('path');
const assert = require('assert/strict');
const { chromium } = require('playwright');
const mock = require('./mock-launcher.js');
const H = require('./helpers.js');

const OUT = process.env.SHOTS_DIR || path.resolve(__dirname, '..', '..', 'docs', 'shots');

(async () => {
  const launcher = await mock.start({ access: { state: 'teacher', name: 'רונית כהן', email: 'ronit@example.org', role: 'teacher', apps: ['dsviz', 'automata'], canSignOut: true } });
  const browser = await chromium.launch();
  const errors = [];
  let n = 0;
  const step = async (name, fn) => { await fn(); console.log('✓ ' + (++n) + '. ' + name); };
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(launcher.url);
  await p.waitForSelector('#guide:not([hidden])');
  await p.evaluate(() => document.fonts.ready);
  await p.click('#guide [data-g=close]');

  const shot = async (name, clip) => {
    await p.waitForTimeout(350);
    await p.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await p.screenshot({ path: path.join(OUT, name + '.png'), clip });
  };
  const near = async (sel, pad) => { const b = await p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }); pad = pad || 60; return { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: Math.min(1440, b.w + 2 * pad), height: Math.min(900, b.h + 2 * pad) }; };
  const at = (name) => p.evaluate((nm) => { const s = App.machine.states.find((q) => q.name === nm); const r = document.querySelector('.stage').getBoundingClientRect(); const q = App.canvas.toScreen(s), z = App.canvas.uiScale(); return { x: r.x + q.x * z, y: r.y + q.y * z }; }, name);
  const click = async (pt) => { await p.mouse.move(pt.x, pt.y, { steps: 3 }); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(150); };
  const twoStates = async () => {
    const c = await p.evaluate(() => { const r = document.querySelector('.stage').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await p.mouse.dblclick(c.x - 130, c.y); await p.waitForTimeout(150);
    await p.mouse.dblclick(c.x + 130, c.y); await p.waitForTimeout(150);
  };
  const popover = async (from, to) => { await click(await at(from)); await click(await at(to)); await p.waitForSelector('#tpop:not([hidden])'); };
  const settings = async (open) => { const isOpen = await p.isVisible('#settings-menu'); if (open !== isOpen) await p.click('[data-cmd=settings-menu]'); };
  const epsOn = () => p.evaluate(() => AutomataModel.epsMoves());
  const stored = () => p.evaluate(() => localStorage.getItem('dsviz.automata.eps'));
  const machineJSON = () => p.evaluate(() => JSON.stringify(App.machine.transitions));
  const errorCodes = () => p.evaluate(() => App.issues.filter((i) => i.level === 'error').map((i) => i.code));

  await step('ההגדרה "מסעי אפסילון (ε)" בתפריט "הגדרות", כבויה כברירת מחדל', async () => {
    assert.equal(await stored(), null, 'פתיחה ראשונה: אין ערך שמור');
    assert.equal(await epsOn(), false);
    await settings(true);
    const row = '#settings-menu [data-cmd=toggle-eps]';
    assert.equal(await p.getAttribute(row, 'role'), 'menuitemcheckbox');
    assert.equal(await p.getAttribute(row, 'aria-checked'), 'false');
    assert.equal(await p.textContent(row + ' b'), 'מסעי אפסילון (ε)');
    assert.equal(await p.textContent(row + ' small'), 'כבוי: כל מעבר קורא אות');
    assert.equal(await p.textContent(row + ' .switch-text'), 'כבוי');
    assert.match(await p.textContent('#settings-menu .menu-title'), /נשמרות במחשב הזה/);
    await shot('eps-settings-off', await near('#settings-menu', 40));
    await settings(false);
  });

  await step('אסל"ד: בחלון המעבר אין צ\'יפ ε, והקלדת ε נותנת הסבר איך מדליקים', async () => {
    await p.click('#type-tabs [data-type=nfa]');
    await twoStates();
    await popover('q0', 'q1');
    await p.click('#tpop [data-add=a]');
    await p.click('#tpop [data-add=b]');
    assert.equal(await p.$('#tpop .sym-chip.eps'), null, 'אין צ\'יפ ε');
    await p.fill('#tpop .new-sym', 'ε');
    await p.press('#tpop .new-sym', 'Enter');
    const err = await p.textContent('#tpop .pop-err');
    assert.match(err, /^מסעי ε כבויים/);
    assert.match(err, /אפשר להדליק אותם בהגדרות/);
    assert.equal(await p.$('#tpop .sym-chip.eps'), null);
    await shot('eps-nfa-popover-off', await near('#tpop', 70));
    await p.click('#tpop [data-sym=b]');            // ההצעות מוסיפות ומסמנות: נשאר רק a
    await p.click('#tpop [data-act=ok]');
    assert.equal(await p.isVisible('#tpop'), false);
    assert.deepEqual(await p.evaluate(() => App.machine.transitions[0].labels), [{ read: 'a' }]);
    // גם בעורך הטקסט של המעבר בפאנל
    await p.fill('.side [data-field=labels]', 'a, eps');
    await p.press('.side [data-field=labels]', 'Enter');
    assert.match(await p.textContent('#labels-err'), /מסעי ε כבויים/);
    assert.equal(await p.$('.side [data-act=insert][data-v="ε"]'), null, 'בלי "הוספת ε" באסל"ד');
    assert.deepEqual(await p.evaluate(() => App.machine.transitions[0].labels), [{ read: 'a' }], 'לא נשמר');
  });

  await step('מדליקים: נשמר במחשב, הצ\'יפ ε חוזר, ומעבר ε עובד', async () => {
    await p.keyboard.press('Escape');
    await settings(true);
    await p.click('#settings-menu [data-cmd=toggle-eps]');
    assert.equal(await p.getAttribute('#settings-menu [data-cmd=toggle-eps]', 'aria-checked'), 'true');
    assert.equal(await p.textContent('#settings-menu .switch-text'), 'דלוק');
    assert.equal(await p.textContent('#settings-menu [data-cmd=toggle-eps] small'), 'דלוק: מותר מעבר בלי לקרוא אות');
    assert.equal(await stored(), '1');
    assert.equal(await epsOn(), true);
    await shot('eps-settings-on', await near('#settings-menu', 40));
    await settings(false);
    await popover('q1', 'q0');
    assert.ok(await p.$('#tpop .sym-chip.eps'), 'יש צ\'יפ ε');
    await p.click('#tpop .sym-chip.eps');
    await shot('eps-nfa-popover-on', await near('#tpop', 70));
    await p.click('#tpop [data-act=ok]');
    assert.deepEqual(await p.evaluate(() => App.machine.transitions.find((t) => t.labels.some((l) => l.read === '')).labels), [{ read: '' }]);
    await click(await at('q0')); await p.keyboard.press('Escape'); await p.keyboard.press('KeyA');   // q0 מקבל
    assert.deepEqual(await errorCodes(), []);
    await p.fill('#word-input', 'aa');
    await p.press('#word-input', 'Enter');
    await p.click('[data-run=end]');
    await p.waitForSelector('#result-banner:not([hidden])');
    assert.match(await p.textContent('#result-banner'), /מתקבלת/);
    await p.keyboard.press('Escape');
  });

  await step('מכבים: המכונה עם ε לא משתנה, מסומנת כשגיאה עם ההסבר, וההרצה נחסמת', async () => {
    const before = await machineJSON();
    await settings(true);
    await p.click('#settings-menu [data-cmd=toggle-eps]');
    await settings(false);
    assert.equal(await stored(), '0');
    assert.equal(await machineJSON(), before, 'שום מעבר לא נמחק ולא השתנה');
    assert.deepEqual(await errorCodes(), ['EPSILON_DISABLED']);
    assert.match(await p.getAttribute('#canvas-status', 'class'), /err/);
    await p.fill('#word-input', 'aa');
    await p.press('#word-input', 'Enter');
    await p.waitForTimeout(200);
    const mv = await p.textContent('#machine-view');
    assert.match(mv, /יש לתקן את המכונה/);
    assert.match(mv, /מסעי ε כבויים/);
    assert.equal(await p.evaluate(() => !!(App.run && App.run.trace)), false, 'לא רצה');
    assert.equal(await p.getAttribute('.side-tabs [data-tab=issues]', 'aria-selected'), 'true', 'לשונית "בעיות" נפתחה');
    assert.equal((await p.textContent('#side-body .issues')).trim(), 'במעבר q1 → q0 יש ε, אבל מסעי ε כבויים. אפשר להדליק אותם בהגדרות שבסרגל העליון, או להחליף את ה-ε באות.');
    assert.equal((await p.textContent('#side-body .eps-box p')).trim(), 'המכונה לא שונתה. אפשר לתקן את המעברים המסומנים, או להדליק את מסעי ε (ההגדרה נשמרת במחשב הזה).');
    assert.ok(await p.isVisible('#side-body [data-act=eps-on]'));
    await shot('eps-machine-off-error');
    // החלון של המעבר עם ε: הצ'יפ מסומן כאסור, והאישור נעצר (לא מוחקים בשקט)
    await p.evaluate(() => { const t = App.machine.transitions.find((x) => x.labels.some((l) => l.read === '')); App.openTransitionEdge(t.id); });
    await p.waitForSelector('#tpop .sym-chip.eps.off[aria-pressed=true]');
    await p.click('#tpop [data-act=ok]');
    assert.match(await p.textContent('#tpop .pop-err'), /מסעי ε כבויים/);
    await p.keyboard.press('Escape');
    assert.equal(await machineJSON(), before);
    // "הדלקת מסעי ε" בלשונית "בעיות"
    await p.click('#side-body [data-act=eps-on]');
    assert.equal(await epsOn(), true);
    assert.deepEqual(await errorCodes(), []);
    await settings(true); await p.click('#settings-menu [data-cmd=toggle-eps]'); await settings(false);
    assert.equal(await epsOn(), false);
  });

  await step('אוטומט מחסנית: "קוראים" לא יכול להיות ε כשהם כבויים; שליפה ודחיפה של ε מותרות', async () => {
    await p.click('#type-tabs [data-type=pda]');
    await twoStates();
    await popover('q0', 'q1');
    assert.equal(await p.getAttribute('#tpop [data-k=read]', 'placeholder'), '');
    assert.equal(await p.textContent('#tpop .pop-hint'), 'קוראים אות. בשליפה ובדחיפה ריק = ε.');
    await p.fill('#tpop [data-k=pop]', 'Z');
    await p.fill('#tpop [data-k=push]', 'Z');
    await p.keyboard.press('Enter');
    assert.equal(await p.textContent('#tpop .pop-err'), 'ב"קוראים" צריכה להיות אות: מסעי ε כבויים, ולכן כל מעבר קורא אות. אפשר להדליק אותם בהגדרות שבסרגל העליון.');
    assert.match(await p.getAttribute('#tpop [data-k=read]', 'class') || '', /bad/);
    await p.waitForTimeout(400);                    // אחרי הרעידה (היא מזיזה את החלון)
    await shot('eps-pda-read-off', await near('#tpop', 70));
    await p.fill('#tpop [data-k=read]', 'ε');
    await p.keyboard.press('Enter');
    assert.match(await p.textContent('#tpop .pop-err'), /מסעי ε כבויים/, 'גם ε מפורש');
    await p.fill('#tpop [data-k=read]', 'a');
    await p.fill('#tpop [data-k=pop]', '');
    await p.fill('#tpop [data-k=push]', 'A');
    await p.keyboard.press('Enter');
    assert.equal(await p.isVisible('#tpop'), false);
    assert.deepEqual(await p.evaluate(() => App.machine.transitions[0].labels), [{ read: 'a', pop: '', push: 'A' }]);
  });

  await step('דוגמאות: aⁿbⁿ נטענת בגרסה בלי ε וכל הבדיקות עוברות; הגרסה עם ε רק כשהם דלוקים', async () => {
    const pick = async (id) => { await p.click('[data-cmd=examples]'); await p.click('#examples-menu [data-example="' + id + '"]'); await p.waitForTimeout(250); };
    await p.click('[data-cmd=examples]');
    assert.equal(await p.textContent('#examples-menu [data-example=only-a-or-b] b'), 'רק a או רק b');
    await p.keyboard.press('Escape');
    await pick('anbn');
    assert.deepEqual(await errorCodes(), []);
    assert.equal(await p.evaluate(() => AutomataModel.epsMovesIn(App.machine).length), 0);
    await p.click('[data-cmd=run-tests]');
    await p.waitForTimeout(300);
    assert.match(await p.textContent('#tests-summary'), /^8\/8/);
    await settings(true); await p.click('#settings-menu [data-cmd=toggle-eps]'); await settings(false);
    await p.click('[data-cmd=examples]');
    assert.equal(await p.textContent('#examples-menu [data-example=only-a-or-b] b'), 'רק a או רק b (עם ε)');
    await p.keyboard.press('Escape');
    await pick('anbn');
    assert.ok(await p.evaluate(() => AutomataModel.epsMovesIn(App.machine).length) > 0, 'דלוקים: הדוגמה עם ε, כמו קודם');
    await settings(true); await p.click('#settings-menu [data-cmd=toggle-eps]'); await settings(false);
    assert.deepEqual(await errorCodes(), ['EPSILON_DISABLED', 'EPSILON_DISABLED'], 'הדוגמה עם ε שכבר על הקנבס מסומנת (שני מעברים עם ε,Z/Z)');
  });

  await step('"התוכנה בונה" אוטומט מחסנית כשמסעי ε כבויים: בלי מעבר שלא קורא אות, תקין, ועם הסבר על הסמל המסומן X', async () => {
    assert.equal(await epsOn(), false);
    await H.write(p, 'a^n b^n', 'auto');
    assert.equal(await p.$('#ld-foot .ld-eps'), null, 'אין הערה על מסעי ε: הבנייה לא צריכה אותם');
    assert.equal(await p.$('#ld-foot [data-l=eps-on]'), null);
    assert.match(await p.textContent('#ld-foot'), /ייבנה אוטומט מחסנית/);
    await H.build(p);
    const built = () => p.evaluate(() => ({ states: App.machine.states.map((s) => s.name + (s.accepting ? '*' : '')), eps: AutomataModel.epsMovesIn(App.machine).length, stack: App.machine.stackAlphabet.join(''),
      rules: App.machine.transitions.map((t) => AutomataModel.stateName(App.machine, t.from) + '>' + AutomataModel.stateName(App.machine, t.to) + ' ' + AutomataModel.formatLabels('pda', t.labels)).sort() }));
    const off = await built();
    assert.deepEqual(off.states, ['q0*', 'q1', 'q2', 'q3*']);
    assert.equal(off.eps, 0);
    assert.equal(off.stack, 'ZAX');
    assert.deepEqual(off.rules, ['q0>q1 a,ε/X', 'q1>q1 a,ε/A', 'q1>q2 b,A/ε', 'q1>q3 b,X/ε', 'q2>q2 b,A/ε', 'q2>q3 b,X/ε']);
    assert.deepEqual(await errorCodes(), [], 'המכונה תקינה כשמסעי ε כבויים');
    assert.equal(await p.textContent('#ls-note'), 'X הוא A שנדחף כשהמחסנית ריקה, ולכן הוא תמיד בתחתית. כש-X נשלף, המחסנית שוב ריקה.');
    assert.match(await p.textContent('#ts-pill'), /נבדק מול הנוסחה/);
    assert.deepEqual(await p.evaluate(() => ['', 'ab', 'aabb', 'a', 'aab', 'abab', 'ba'].map((w) => AutomataSim.run(App.machine, w).result)), ['accept', 'accept', 'accept', 'reject', 'reject', 'reject', 'reject']);
    await p.fill('#word-input', 'aabb');
    await p.press('#word-input', 'Enter');
    await p.click('[data-run=end]');
    await p.waitForSelector('#result-banner.ok:not([hidden])');
    assert.match(await p.textContent('#result-banner'), /מתקבלת/);
    await shot('eps-built-anbn');
    await p.keyboard.press('Escape');
    // "הצגת פתרון" למשימה עם נוסחה: אותו אוטומט בלי מסעי ε, עם אותו הסבר
    const sol = await p.evaluate(() => { App.langPanel.draft = { text: 'a^n b^n', desc: '', descOwn: false, mode: 'practice' }; const m = AutomataModel.createMachine('pda', { alphabet: ['a', 'b'] }); AutomataTask.attach(m, 'a^n b^n', 'practice'); App.loadMachine(m, 'משימה', ''); const s = App.taskUI.solutionMachine().machine; return { eps: AutomataModel.epsMovesIn(s).length, n: s.states.length, note: s.language.note, mode: s.language.mode }; });
    assert.deepEqual(sol, { eps: 0, n: 4, note: 'X הוא A שנדחף כשהמחסנית ריקה, ולכן הוא תמיד בתחתית. כש-X נשלף, המחסנית שוב ריקה.', mode: 'solution' });
    // אסל"ד לביטוי רגולרי: האסל"ד המוכר (לולאה על a,b ואחריה a, b, b), בלי ε
    await H.write(p, '(a|b)*abb', 'auto');
    await p.click('.ld-kind input[value=nfa]');
    await H.build(p);
    assert.deepEqual(await p.evaluate(() => [App.machine.type, App.machine.states.length, App.machine.transitions.reduce((n, t) => n + t.labels.length, 0), AutomataModel.epsMovesIn(App.machine).length]), ['nfa', 4, 5, 0]);
    assert.match(await p.textContent('#ts-pill'), /נבדק מול הנוסחה/);
    await shot('eps-built-nfa');
    // דלוקים: הבנייה הקלאסית, כמו תמיד (3 מצבים, עם ε,Z/Z)
    await settings(true); await p.click('#settings-menu [data-cmd=toggle-eps]'); await settings(false);
    await H.write(p, 'a^n b^n', 'auto');
    await H.build(p);
    const on = await built();
    assert.deepEqual([on.states.length, on.eps > 0, on.stack], [3, true, 'ZAM']);
    assert.equal(await p.$('#ls-note'), null, 'עם מסעי ε אין סמל מסומן ואין הסבר');
    assert.deepEqual(await errorCodes(), []);
    await settings(true); await p.click('#settings-menu [data-cmd=toggle-eps]'); await settings(false);
    assert.equal(await epsOn(), false);
  });

  await step('מאגר: שאלת אוטומט מחסנית נפתרת עם ברירת המחדל; מכונה עם ε מקבלת "הדלקת מסעי ε"', async () => {
    const create = async (topic, id) => {
      await p.click('[data-cmd=bank]');
      await p.waitForSelector('.bk-window');
      if (!(await p.isVisible('[data-bk-q=' + id + ']'))) await p.click('[data-bk-topic=' + topic + ']');
      await p.click('[data-bk-q=' + id + ']');
      await p.click('[data-bk=create]');
      await p.waitForSelector('#bank-float:not([hidden])');
    };
    /** "בונים" על הקנבס את הפתרון השמור (eps: עם ε או בלי) */
    const put = (eps) => p.evaluate((e) => { const q = AutomataBank.question(App.bankFloat.q.id), s = AutomataBank.section(q, 'א'), r = AutomataBank.referenceMachine(q, s, e); App.change('בנייה', () => { const m = App.machine; m.states = r.states; m.start = r.start; m.transitions = r.transitions; if (r.stackAlphabet) m.stackAlphabet = r.stackAlphabet; }); }, eps);
    await create('pda', 'pda-anbn');
    await p.click('#bf-sec-א [data-bf-hint]');
    const hint = await p.textContent('#bf-sec-א .bf-hint');
    assert.doesNotMatch(hint, /ε/, 'הרמז לא אומר להשתמש ב-ε');
    assert.match(hint, /סמל שונה מהשאר/, 'הרמז מוביל לרעיון (סמל שונה בתחתית), בלי לתת את הפתרון');
    assert.doesNotMatch(hint, /מצב ההתחלה מקבל|X/);
    // הפתרון השמור מוצג עם משפט אחד על X
    assert.match(await p.evaluate(() => App.taskUI.solutionMachine().machine.language.note), /^X הוא A שנדחף כשהמחסנית ריקה/);
    await put(false);
    assert.deepEqual(await errorCodes(), []);
    await p.click('#bf-sec-א [data-bf-check]');
    await p.waitForSelector('#task-card.ok', { timeout: 20000 });
    await create('nfa', 'nfa-only-a-or-b');
    assert.doesNotMatch(await p.textContent('#bf-sec-א .bk-text'), /מעברי ε/, 'הנוסח לא מבקש מעברי ε');
    await put(true);
    await p.click('#bf-sec-א [data-bf-check]');
    await p.waitForSelector('#task-card.err');
    assert.match(await p.textContent('#task-card'), /מסעי ε כבויים/);
    assert.ok(await p.isVisible('#task-card [data-cmd=eps-on]'));
    await shot('eps-bank-check-off');
    await p.click('#task-card [data-cmd=eps-on]');
    assert.equal(await epsOn(), true);
    assert.match(await p.textContent('#bf-sec-א .bk-text'), /עם מעברי ε/, 'דלוקים: הנוסח של פעם');
    await p.click('#bf-sec-א [data-bf-check]');
    await p.waitForSelector('#task-card.ok', { timeout: 20000 });
  });

  await step('אחרי טעינה מחדש: ההגדרה נשמרה', async () => {
    await p.reload();
    await p.waitForSelector('#type-tabs');
    await p.waitForTimeout(300);
    assert.equal(await epsOn(), true);
    assert.equal(await p.getAttribute('#settings-menu [data-cmd=toggle-eps]', 'aria-checked'), 'true');
    await p.evaluate(() => localStorage.removeItem('dsviz.automata.eps'));
    await p.reload();
    await p.waitForSelector('#type-tabs');
    await p.waitForTimeout(300);
    assert.equal(await epsOn(), false, 'בלי ערך שמור: כבויים');
  });

  assert.deepEqual(errors, [], 'שגיאות בקונסול');
  await browser.close();
  await launcher.close();
  console.log('הכול עבר (' + n + ' שלבים)');
})().catch((e) => { console.error(e); process.exit(1); });
