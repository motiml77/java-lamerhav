// סרטון ההרצה (SvgVideo): פותחים את קובץ ה-SVG ב-Chromium אמיתי ובודקים שהוא באמת "סרטון" —
// בכל רגע מוצג בדיוק פריים אחד, והוא הפריים הנכון לזמן הזה; הכפתורים (הבא / הקודם / עצירה) והמקשים עובדים; אין שגיאות.
//   node video-check.js <קובץ.svg> <שם> [צילום.png]
// מדפיס "  ok ..." לכל בדיקה, FRAMES=<מספר הפריימים>, ובסוף MARK-END (או FAIL ויוצא עם 1)
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { console.log('  (אין playwright — בלי בדיקה בדפדפן)'); console.log('MARK-END'); process.exit(0); }
const [file, name, shot] = process.argv.slice(2);
let fails = 0;
const check = (ok, what) => { console.log((ok ? '  ok  ' : '  FAIL ') + name + ': ' + what); if (!ok) fails++; };
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  const errs = [];
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  p.on('pageerror', e => errs.push(String(e)));
  await p.goto('file://' + require('path').resolve(file));
  await p.waitForTimeout(400);
  const info = await p.evaluate(() => {
    const svg = document.documentElement;
    const sc = [...document.getElementsByTagName('script')].map(x => x.textContent).join('');
    const m = sc.match(/var T=\[([^\]]*)\]/);
    const frames = [...svg.children].filter(c => c.tagName === 'g' && c.hasAttribute('visibility'));
    return { tag: svg.tagName, T: m ? m[1].split(',').map(Number) : null, n: frames.length,
      ctl: document.getElementById('ctl') ? document.getElementById('ctl').getAttribute('display') : null,
      w: +svg.getAttribute('width'), h: +svg.getAttribute('height') };
  });
  check(info.tag === 'svg', 'הקובץ נפתח בדפדפן כ-SVG תקין');
  check(info.T && info.T.length === info.n && info.n > 1, `${info.n} פריימים, ולכל אחד זמן התחלה`);
  check(info.ctl === 'inline', 'הכפתורים (הקודם / עצירה / הבא) מופיעים כשהקובץ נפתח בדפדפן');
  check(info.w > 900 && info.h > 500, `גודל הסרטון ${info.w}×${info.h}`);
  const shown = () => p.evaluate(() => {
    const fr = [...document.documentElement.children].filter(c => c.tagName === 'g' && c.hasAttribute('visibility'));
    const vis = []; fr.forEach((g, i) => { if (getComputedStyle(g).visibility === 'visible') vis.push(i); });
    return vis;
  });
  // הסרטון מתנגן לבד: הזמן מתקדם, ובכל רגע מוצג הפריים של הזמן הזה (בהתחלה — הראשון)
  const at = () => p.evaluate(() => document.documentElement.getCurrentTime());
  const want = t => { let k = 0; info.T.forEach((s, i) => { if (s <= t + 1e-3) k = i; }); return k; };
  const t0 = await at(), v0 = await shown();
  await p.waitForTimeout(1800);
  const t1 = await at(), v1 = await shown();
  check(t1 > t0 + 1 && v0.length === 1 && v0[0] === want(t0) && v1.length === 1 && v1[0] === want(t1) && v1[0] >= 1,
    `מתנגן לבד: אחרי ${t0.toFixed(1)} שנ' — פריים ${v0[0] + 1}, אחרי ${t1.toFixed(1)} שנ' — פריים ${v1[0] + 1}`);
  // לכל זמן — בדיוק הפריים שלו (עד 40 פריימים לאורך כל הסרטון)
  let bad = [];
  const step = Math.max(1, Math.floor(info.n / 40));
  for (let k = 0; k < info.n; k += step) {
    await p.evaluate(t => { const s = document.documentElement; s.pauseAnimations(); s.setCurrentTime(t); }, info.T[k] + 0.05);
    const v = await shown();
    if (v.length !== 1 || v[0] !== k) bad.push(`${k + 1}→${v.map(x => x + 1).join(',')}`);
  }
  check(bad.length === 0, 'בכל זמן מוצג בדיוק פריים אחד — הנכון' + (bad.length ? ' (' + bad.slice(0, 5).join(' ') + ')' : ''));
  // הכפתורים: הבא / הקודם (עוצרים את הניגון), עצירה-הפעלה; והמקשים
  await p.evaluate(t => { const s = document.documentElement; s.unpauseAnimations(); s.setCurrentTime(t); }, info.T[0] + 0.05);
  await p.click('#b-next');
  let a = await shown(), paused = await p.evaluate(() => document.documentElement.animationsPaused());
  await p.click('#b-next');
  let b2 = await shown();
  await p.click('#b-prev');
  let c = await shown();
  check(a[0] === 1 && b2[0] === 2 && c[0] === 1 && paused, `"הבא" ← פריים 2 (והניגון נעצר), שוב "הבא" ← 3, "הקודם" ← 2`);
  await p.click('#b-play');
  const playing = !(await p.evaluate(() => document.documentElement.animationsPaused()));
  await p.click('#b-play');
  const pausedAgain = await p.evaluate(() => document.documentElement.animationsPaused());
  check(playing && pausedAgain, 'עצירה / הפעלה');
  await p.keyboard.press('End');
  const end = await shown();
  await p.keyboard.press('Home');
  const home = await shown();
  await p.keyboard.press('ArrowRight');
  const right = await shown();
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowLeft');
  const left = await shown();
  check(end[0] === info.n - 1 && home[0] === 0 && right[0] === 1 && left[0] === 1, 'מקשים: End ← הצעד האחרון, Home ← הראשון, חץ ימינה ← הבא, חץ שמאלה ← הקודם');
  // הכפתורים כמו בנגן וידאו: ◀ "הקודם" משמאל, ▶ "הבא" מימין (באותו כיוון כמו "הפעלה")
  const pos = await p.evaluate(() => ['b-prev', 'b-play', 'b-next'].map(id => document.getElementById(id).getBBox().x));
  check(pos[0] < pos[1] && pos[1] < pos[2], 'הכפתורים משמאל לימין: הקודם ◀, עצירה / הפעלה, הבא ▶');
  if (shot) {
    await p.evaluate(t => { const s = document.documentElement; s.pauseAnimations(); s.setCurrentTime(t); }, info.T[Math.min(info.n - 1, Math.floor(info.n / 2))] + 0.05);
    await p.screenshot({ path: shot });
  }
  check(errs.length === 0, 'בלי שגיאות בדפדפן' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  console.log('FRAMES=' + info.n);
  await b.close();
  if (fails) { console.log('FAIL'); process.exit(1); }
  console.log('MARK-END');
})().catch(e => { console.log('FAIL ' + e); process.exit(1); });
