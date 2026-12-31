// "המורה שלח שיעורי בית" — מגיע למחשבי המעבדה מיד, בלי שהם ישאלו שוב ושוב.
//
// כל תוכנה פתוחה מחזיקה חיבור אחד (POST /v1/access/live, תשובה שנשארת פתוחה), וכשהמורה שומר / מוחק שיעורי בית נשלחת בו שורה
// "data: homework" — ואז התוכנה עושה את הבדיקה הרגילה (עם הכרטיס שלה). בחיבור עצמו אין שום מידע על השאלות או על המורה.
//
// Durable Object אחד לכולם (הקישור LIVE ב-wrangler.toml), במסלול החינמי: הזמן נספר לכל אובייקט ולא לכל חיבור — גם פתוח יממה שלמה
// הוא 10,800 GB-s, והמכסה היומית 13,000. בלי הקישור (או כשהמכסה נגמרה) התוכנות שואלות כל חמש דקות.

const BEAT_MS = 25000;               // שורה ריקה, כדי שסינון אינטרנט / נתב לא יסגרו חיבור שקט
const LIFE_MS = 55 * 60 * 1000;      // אחרי זה התוכנה מתחברת שוב (והכרטיס שלה נבדק מחדש)
const BEHIND = -20;                  // מי שלא קורא כבר כמה דקות — המחשב נסגר

export class Live {
  constructor() {
    this.topics = new Map();
    this.timer = null;
  }

  async fetch(request) {
    const url = new URL(request.url), topic = url.searchParams.get('topic') || '';
    if (url.pathname === '/notify') {
      const all = [...(this.topics.get(topic) || [])];
      for (const c of all) this.send(c, 'data: homework\n\n');
      return new Response(String(all.length));
    }
    const text = new TextEncoder();
    const c = { topic, at: Date.now(), ctrl: null, text };
    const body = new ReadableStream({
      start: ctrl => {
        c.ctrl = ctrl;
        if (!this.topics.has(topic)) this.topics.set(topic, new Set());
        this.topics.get(topic).add(c);
        this.send(c, 'data: ready\n\n');
        if (!this.timer) this.timer = setInterval(() => this.beat(), BEAT_MS);
      },
      cancel: () => this.drop(c),
    });
    return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform' } });
  }

  send(c, line) {
    try {
      if (c.ctrl.desiredSize !== null && c.ctrl.desiredSize < BEHIND) throw new Error('behind');
      c.ctrl.enqueue(c.text.encode(line));
    } catch (e) {
      this.close(c);
    }
  }

  beat() {
    const now = Date.now();
    for (const set of [...this.topics.values()]) for (const c of [...set]) {
      if (now - c.at > LIFE_MS) this.close(c); else this.send(c, ':\n\n');
    }
  }

  close(c) {
    try { c.ctrl.close(); } catch (e) { /* כבר סגור */ }
    this.drop(c);
  }

  drop(c) {
    const set = this.topics.get(c.topic);
    if (set) { set.delete(c); if (!set.size) this.topics.delete(c.topic); }
    if (!this.topics.size && this.timer) { clearInterval(this.timer); this.timer = null; }
  }
}

const stub = env => env.LIVE.get(env.LIVE.idFromName('all'));

/** החיבור הפתוח של תוכנה אחת — למורה שלה. null — אין LIVE, או שהמכסה היומית נגמרה */
export async function listen(env, teacher) {
  if (!env.LIVE) return null;
  try {
    const r = await stub(env).fetch('https://live/listen?topic=' + encodeURIComponent(teacher));
    return r.ok ? r : null;
  } catch (e) {
    console.error('live', e && e.message);
    return null;
  }
}

/** המורה שינה את שיעורי הבית. נכשל — לא מפיל את השמירה */
export async function notify(env, teacher) {
  if (!env.LIVE) return;
  await stub(env).fetch('https://live/notify?topic=' + encodeURIComponent(teacher), { method: 'POST' }).catch(e => console.error('live', e && e.message));
}
