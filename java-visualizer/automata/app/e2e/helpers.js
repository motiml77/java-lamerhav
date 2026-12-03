/*
 * e2e/helpers.js - עזרים משותפים לבדיקות הדפדפן אחרי סבב 14: עורך הנוסחה הוא חלון ("שפה פורמלית" בסרגל העליון),
 * והבדיקה מול הנוסחה נמצאת בפס המשימה שמעל הקנבס (התוצאה ב-#task-card).
 */
'use strict';

/** פותח את עורך הנוסחה במצב mode ('auto' | 'practice'). אם הוא כבר פתוח: רק מחליף מצב */
async function openEditor(p, mode) {
  mode = mode || 'auto';
  if (!(await p.isVisible('.lang-dialog'))) {
    await p.click('[data-cmd=lang-menu]');
    await p.click('[data-cmd=lang-' + mode + ']');
    await p.waitForSelector('.lang-dialog');
  } else await p.click('.ld-seg [data-mode=' + mode + ']');
}
const closeEditor = async (p) => { if (await p.isVisible('.lang-dialog')) await p.click('.lang-dialog [data-l=close]'); };

/** כותב נוסחה בעורך (פותח אותו אם צריך) */
async function write(p, text, mode) {
  await openEditor(p, mode);
  await p.fill('#lang-input', text);
  await p.waitForTimeout(250);
}

/** "בנה אוטומט": אם הלשונית תפוסה, "להחליף את המכונה הנוכחית" */
async function build(p) {
  await p.click('[data-l=build]');
  const d = await p.waitForSelector('.dialog', { timeout: 1500 }).catch(() => null);
  if (d) await p.click('.dialog [data-r="1"]');
  await p.waitForTimeout(400);
}

/** "התחלה" (אני בונה). keep: להמשיך עם המכונה שכבר בלשונית (אחרת מכונה ריקה) */
async function start(p, keep, type) {
  if (type) await p.selectOption('#ld-type', type);
  await p.click('[data-l=start]');
  const d = await p.waitForSelector('.dialog', { timeout: 1500 }).catch(() => null);
  if (d) await p.click('.dialog [data-r="' + (keep ? 'alt' : '1') + '"]');
  await p.waitForTimeout(300);
}

/** "בדיקה" בפס המשימה, ומחכה לתוצאה בכרטיס. מחזיר את המחלקה של הכרטיס (ok / fail / ...) */
async function check(p, timeout) {
  await closeEditor(p);
  await p.click('#lang-strip [data-t=check]');
  await p.waitForSelector('#task-card.ok, #task-card.fail, #task-card.err, #task-card.info:not(.busy)', { timeout: timeout || 20000 });
  return p.$eval('#task-card', (e) => e.className.replace('task-card', '').trim());
}

/**
 * מדליק את ההגדרה "מסעי אפסילון (ε)" (ברירת מחדל: כבויה) דרך האפליקציה, כמו המתג ב"הגדרות", ומנקה את ההודעה הקצרה.
 * לתסריטים שבודקים התנהגות עם ε, כמו אוטומט מחסנית שהתוכנה בונה (עם מעברים שלא קוראים אות). ההגדרה נשמרת בדפדפן.
 * (לא addInitScript שכותב ל-localStorage: עם file:// ו-reload זה גרם לפעמים לאחסון ריק אחרי הטעינה.)
 */
const epsOn = (p) => p.evaluate(() => { App.setEps(true); document.querySelectorAll('.toast').forEach((t) => t.remove()); });

/**
 * הטקסט של אלמנט כפי שנכתב במאגר: חזקות ואינדקסים מוצגים ב-<sup> / <sub> (window.js), וכאן הם חוזרים לתווים העיליים /
 * התחתיים (aⁱb, L₁), ואם אין תו כזה — ^( ). כך אפשר להשוות לנוסח של השאלה
 */
const plainText = (p, sel) => p.$eval(sel, (el) => {
  const UP = { R: 'ᴿ', n: 'ⁿ', m: 'ᵐ', k: 'ᵏ', 2: '²', '+': '⁺', i: 'ⁱ', j: 'ʲ', s: 'ˢ', r: 'ʳ', x: 'ˣ', y: 'ʸ', z: 'ᶻ', p: 'ᵖ', t: 'ᵗ', 0: '⁰', 1: '¹', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '−': '⁻' };
  const DOWN = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', k: 'ₖ', n: 'ₙ' };
  const c = el.cloneNode(true);
  for (let x; (x = [...c.querySelectorAll('sup, sub')].find((e) => !e.querySelector('sup, sub')));) {
    const t = x.textContent, map = x.tagName === 'SUP' ? UP : DOWN, u = [...t].map((ch) => map[ch]);
    x.replaceWith(u.every(Boolean) ? u.join('') : (x.tagName === 'SUP' ? '^(' : '_(') + t + ')');
  }
  return c.textContent;
});

module.exports = { openEditor, closeEditor, write, build, start, check, epsOn, plainText };
