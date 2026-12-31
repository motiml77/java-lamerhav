#!/usr/bin/env python3
"""
שינוי ניסוח במאגרים (bank/ ו-automata/bank/): מוכיח שהשתנה רק הנוסח.
משווה כל שאלה לגרסה שלה ב-git ref (ברירת מחדל origin/release/public-all). מותר שישתנו רק שדות הנוסח:
  bank/:          question.intro, sections[].text, figures[].caption, tasks[].instructions (גם בתוך csharp)
  automata/bank/: question.intro, sections[].text
כל השאר (id, נושא, רמה, שם, ציורים, קוד נתון, פתרונות, mainCode, expectedOutput, שמות, טיפוסים, תוויות ומספר הסעיפים, דוגמאות,
מכונות, שפות, רמזים ותשובות) חייב להיות זהה. בודק גם שההעתקים של הנוסח תואמים: כל שורה בהוראות של משימה נמצאת בנוסח של הסעיף שלה,
ומדפיס מספרים ושמות באנגלית שהיו בנוסח ואינם בו עוד (לקריאה — לפעמים זה בסדר: "0 או שווה לו").
    python3 tools/test/bank/wording-diff.py [ref] [-v]
"""
import glob, json, os, re, subprocess, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
args = [a for a in sys.argv[1:] if not a.startswith('-')]
REF, VERBOSE = (args[0] if args else 'origin/release/public-all'), '-v' in sys.argv
PREFIX = subprocess.run(['git', 'rev-parse', '--show-prefix'], cwd=ROOT, capture_output=True, text=True).stdout.strip()


def old(rel):
    r = subprocess.run(['git', 'show', REF + ':' + PREFIX + rel], cwd=ROOT, capture_output=True)
    return json.loads(r.stdout) if r.returncode == 0 else None


def wording(d, automata):
    """כל שדות הנוסח: [(מקום, אובייקט, מפתח)]"""
    out = []
    for where, o in ([('', d)] if automata else [('', d), ('csharp.', d.get('csharp') or {})]):
        q = o.get('question') or {}
        if 'intro' in q: out.append((where + 'intro', q, 'intro'))
        for i, s in enumerate(q.get('sections', [])):
            out.append((where + 'text ' + s['label'], s, 'text'))
            if not automata:
                for j, f in enumerate(s.get('figures') or []):
                    if 'caption' in f: out.append((where + 'caption %s %d' % (s['label'], j), f, 'caption'))
        if not automata:
            for j, f in enumerate(q.get('figures') or []):
                if 'caption' in f: out.append((where + 'caption %d' % j, f, 'caption'))
            for t in (o.get('exercise') or {}).get('tasks', []): out.append((where + 'instructions ' + t['label'], t, 'instructions'))
    return out


def bare(d, automata):
    c = json.loads(json.dumps(d))
    for _, o, k in wording(c, automata): o[k] = ''
    return c


def tokens(s):
    return set(re.findall(r'[A-Za-z_]\w*|\d+(?:\.\d+)?', s))


bad, changed, total, fields = 0, {}, 0, 0
for bank in ('bank', 'automata/bank'):
    automata = bank != 'bank'
    now = sorted(os.path.relpath(f, ROOT) for f in glob.glob(os.path.join(ROOT, bank, '*', '*.json')))
    was = subprocess.run(['git', 'ls-tree', '-r', '--name-only', REF, bank + '/'], cwd=ROOT, capture_output=True, text=True).stdout.split()
    was = sorted(f for f in was if f.count('/') == bank.count('/') + 2 and f.endswith('.json'))
    if now != was:
        bad += 1
        print('  FAIL %s: רשימת השאלות השתנתה: %s' % (bank, sorted(set(now) ^ set(was))))
    for rel in now:
        a, b = old(rel), json.load(open(os.path.join(ROOT, rel), encoding='utf-8'))
        if a is None: continue
        total += 1
        if json.dumps(bare(a, automata), ensure_ascii=False) != json.dumps(bare(b, automata), ensure_ascii=False):
            bad += 1
            print('  FAIL %s: השתנה משהו שאינו נוסח' % rel)
            continue
        diff = [(w, x[k], y[k]) for (w, x, k), (_, y, _) in zip(wording(a, automata), wording(b, automata)) if x[k] != y[k]]
        if diff:
            key = os.path.dirname(rel)
            changed[key] = changed.get(key, 0) + 1
            fields += len(diff)
        if not automata:   # ההוראות של משימה — שורות מהנוסח של הסעיף שלה
            for o in (b, b.get('csharp') or {}):
                text = {s['label']: s['text'].split('\n') for s in (o.get('question') or {}).get('sections', [])}
                for t in (o.get('exercise') or {}).get('tasks', []):
                    miss = [l for l in t['instructions'].split('\n') if l not in text.get(t['label'], [])]
                    if miss:
                        bad += 1
                        print('  FAIL %s %s: בהוראות אבל לא בנוסח: %s' % (rel, t['label'], miss))
        # מילים באנגלית ומספרים שנעלמו מהשאלה כולה (Java ו-C# לחוד)
        for lang in ('', 'csharp.'):
            x = tokens('\n'.join(o[k] for w, o, k in wording(a, automata) if w.startswith('csharp.') == bool(lang)))
            y = tokens('\n'.join(o[k] for w, o, k in wording(b, automata) if w.startswith('csharp.') == bool(lang)))
            if x - y or (VERBOSE and y - x): print('  לקריאה %s%s: נעלמו %s%s' % (rel, ' (C#)' if lang else '', sorted(x - y), '  נוספו %s' % sorted(y - x) if VERBOSE else ''))
for k in sorted(changed): print('  %-24s %d שאלות עם שינוי בנוסח' % (k, changed[k]))
print('%d שאלות, נוסח השתנה ב-%d (%d שדות), %s' % (total, sum(changed.values()), fields, 'ורק הנוסח השתנה' if not bad else '%d כשלים' % bad))
sys.exit(1 if bad else 0)
