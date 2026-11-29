/*
 * settings.js - הגדרות מקומיות של הכלי ("הגדרות" בסרגל העליון). נשמרות בדפדפן של המחשב הזה (localStorage), כמו ערכת הנושא.
 * היום יש הגדרה אחת: "מסעי אפסילון (ε)". ברירת מחדל: כבויים. כבויים: באסל"ד אין מעברי ε, ובאוטומט מחסנית כל מעבר קורא אות.
 * טהור (בלי DOM): האחסון מוזרק ({ get(key), set(key, value) }, בבדיקות Map), וההגדרה מוחלת על AutomataModel (setEpsMoves).
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(root.AutomataModel || (node ? require('./model.js') : null));
  if (node) module.exports = api;
  else root.AutomataSettings = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (M) {
  'use strict';
  const EPS_KEY = 'dsviz.automata.eps';      // "1" = דלוקים; כל ערך אחר (או אין) = כבויים

  const read = (storage, key) => { try { return storage ? storage.get(key) : null; } catch (e) { return null; } };
  const write = (storage, key, v) => { try { if (storage) storage.set(key, v); return true; } catch (e) { return false; } };

  /** מסעי ε לפי מה ששמור (ברירת מחדל: כבויים). גם מחיל על המודל. */
  function loadEps(storage) { return M.setEpsMoves(read(storage, EPS_KEY) === '1'); }

  /** מדליק / מכבה, שומר ומחיל. מחזיר את הערך החדש. */
  function setEps(storage, on) {
    on = !!on;
    write(storage, EPS_KEY, on ? '1' : '0');
    return M.setEpsMoves(on);
  }

  return { EPS_KEY, loadEps, setEps };
});
