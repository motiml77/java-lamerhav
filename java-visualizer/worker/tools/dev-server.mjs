// הרצה מקומית של השרת (בלי Cloudflare) מול אמולטור Firebase — לבדיקות הדפים בדפדפן ושל התוספים.
//   cd test && npx firebase-tools@13.29.1 emulators:exec --config firebase.json --only firestore,auth --project demo-dsviz "node ../tools/dev-server.mjs"
// משתני סביבה: PORT (8787), ADMIN_EMAILS, PASS_KEY_FILE (בלי — נוצר מפתח זמני), DEV_SEED=1 (נתוני דוגמה)
import http from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import worker, { Live } from '../src/index.js';

const port = +(process.env.PORT || 8787);
let pem;
if (process.env.PASS_KEY_FILE) {
  try { pem = readFileSync(process.env.PASS_KEY_FILE, 'utf8'); } catch (e) { pem = ''; }
}
if (!pem) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  if (process.env.PASS_KEY_FILE) writeFileSync(process.env.PASS_KEY_FILE, pem);
  if (process.env.PUBLIC_KEY_FILE) writeFileSync(process.env.PUBLIC_KEY_FILE, publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));
}
const env = {
  ACCESS: 'on', FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID || 'demo-dsviz', FIREBASE_API_KEY: 'fake-api-key',
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8181',
  FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099',
  ADMIN_EMAILS: process.env.ADMIN_EMAILS || 'admin@test.dev', PASS_KEY: pem,
  // שירות הבדיקות (דף "תשלום" מדומה). PAY_PROVIDER= (ריק) — בלי: אז שירות התשלום הוא דף התשלום שמוגדר במסוף ההנהלה
  PAY_PROVIDER: process.env.PAY_PROVIDER === undefined ? 'demo' : process.env.PAY_PROVIDER,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || 'dev', MODELS: process.env.MODELS || 'gemini-flash-latest',
};
// KV בזיכרון (כמו STATS ב-Cloudflare) — לקישורי ההורדה של סרטון ההרצה
const kvData = new Map();
env.STATS = {
  async get(k) { const x = kvData.get(k); return x ? x.value : null; },
  async getWithMetadata(k, o) { const x = kvData.get(k); if (!x) return { value: null, metadata: null }; const v = x.value; return { value: o && o.type === 'arrayBuffer' && typeof v === 'string' ? new TextEncoder().encode(v).buffer : (v instanceof Uint8Array ? v.slice().buffer : v), metadata: x.metadata }; },
  async put(k, value, opt = {}) { kvData.set(k, { value, metadata: opt.metadata || null }); },
  async delete(k) { kvData.delete(k); },
};

// LIVE כמו Durable Object אחד. NO_LIVE=1 — שרת בלי החיבור המיידי
if (!process.env.NO_LIVE) {
  const live = new Live();
  env.LIVE = { idFromName: x => x, get: () => ({ fetch: (u, o) => live.fetch(new Request(u, o)) }) };
}

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body, duplex: 'half' });
  try {
    const r = await worker.fetch(request, env, { waitUntil() {} });
    const headers = {};
    r.headers.forEach((v, k) => { headers[k] = v; });
    res.writeHead(r.status, headers);
    if (/event-stream/.test(headers['content-type'] || '')) {   // תשובה שנשארת פתוחה
      const reader = r.body.getReader();
      res.on('close', () => reader.cancel().catch(() => {}));
      for (let x = await reader.read(); !x.done; x = await reader.read()) res.write(x.value);
      res.end();
      return;
    }
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    res.writeHead(500); res.end(String(e && e.stack || e));
  }
});
server.listen(port, '127.0.0.1', () => console.log(`dev server http://127.0.0.1:${port}`));
if (process.env.DEV_EXIT_AFTER) setTimeout(() => process.exit(0), +process.env.DEV_EXIT_AFTER * 1000);
