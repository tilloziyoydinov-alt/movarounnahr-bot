/* Movarounnahr — Poster (joinposter.com) integratsiyasi.
   Token qo'yilmaguncha hech narsa qilmaydi — bot o'z paneli bilan ishlayveradi.

   Environment:
     POSTER_TOKEN       — Poster API tokeni (masalan "123456:abcdef..."). Qo'yilsa integratsiya yoqiladi.
     POSTER_SPOT_ID     — zavedeniye (spot) raqami, odatda 1.
     POSTER_APP_SECRET  — (ixtiyoriy) dasturchi ilovasi kaliti; bo'lsa /api/poster/webhook imzosi tekshiriladi.
     POSTER_SEND_PRICE  — 1 (standart): botdagi narxni Posterga yuboradi, mijoz ko'rgan summa chekda ham bo'ladi.
                           0: Posterdagi narx ishlatiladi.
     POSTER_API         — (faqat test uchun) API manzili.

   Qanday ishlaydi:
     1) Bot zakazi → incomingOrders.createIncomingOrder → Poster kassasida "Онлайн-заказ" bildirishnomasi.
     2) Kassir Posterda qabul qiladi (yoki rad etadi) → biz holatni bilib olamiz (webhook yoki har 20 soniyada so'rov)
        → mijozga botda "qabul qilindi" xabari, admin paneldagi signal to'xtaydi.
     3) Menyudagi har bir taom Posterdagi tovarga moslashtiriladi (admin panel → Poster bo'limi). */
const crypto = require('crypto');

const env = (k) => String(process.env[k] || '').trim();
const TOKEN = env('POSTER_TOKEN');
const SPOT = +env('POSTER_SPOT_ID') || 1;
const SECRET = env('POSTER_APP_SECRET');
const SEND_PRICE = env('POSTER_SEND_PRICE') !== '0';
const API = (env('POSTER_API') || 'https://joinposter.com/api').replace(/\/$/, '');

let pool = null, MENU = null;
const state = { lastError: '', lastOk: 0, sent: 0, products: [], productsAt: 0 };
const enabled = () => !!(TOKEN && pool);
const log = (...a) => console.log('[poster]', ...a);

async function call(method, { query = {}, body = null } = {}) {
  const qs = new URLSearchParams({ token: TOKEN, ...query }).toString();
  const r = await fetch(`${API}/${method}?${qs}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const t = await r.text(); let j;
  try { j = JSON.parse(t); } catch { throw new Error(`Poster javobi noto'g'ri (HTTP ${r.status})`); }
  if (j.error) throw new Error(`Poster: ${j.error.message || j.message || j.error}`);
  if (!r.ok) throw new Error(`Poster HTTP ${r.status}`);
  return j.response;
}

async function init(db, menu) {
  pool = db; MENU = menu;
  if (!pool) return false;
  await pool.query(`CREATE TABLE IF NOT EXISTS poster_map (
    item_id TEXT PRIMARY KEY, product_id BIGINT NOT NULL, product_name TEXT, weight BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS poster_id BIGINT`);
  await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS poster_status TEXT`);
  await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS poster_error TEXT`);
  return enabled();
}

/* ---------- menyu moslashtirish ---------- */
const norm = (s) => String(s || '').toLowerCase().replace(/[ʻʼ'`‘’]/g, '').replace(/[^a-zа-яёқғўҳ0-9]+/gi, ' ').trim();
// botdagi qo'shimcha qatorlar (taom emas)
const EXTRA = [
  { id: '__gift', n: "Qalampir sho'rva (sovg'a)", note: "osh bilan bepul beriladi" },
  { id: '__fee', n: 'Yetkazib berish', note: "dostavka haqi; moslanmasa izohga yoziladi" },
];

async function products(force) {
  if (!force && state.products.length && Date.now() - state.productsAt < 5 * 60e3) return state.products;
  const list = await call('menu.getProducts');
  state.products = (list || []).filter((p) => String(p.hidden) !== '1').map((p) => {
    const sp = (p.spots || []).find((s) => +s.spot_id === SPOT) || (p.spots || [])[0];
    const price = sp ? +sp.price / 100 : (p.price && typeof p.price === 'object' ? +Object.values(p.price)[0] / 100 : 0);
    return { id: +p.product_id, name: p.product_name, cat: p.category_name || '', weight: String(p.weight_flag) === '1', price };
  });
  state.productsAt = Date.now();
  return state.products;
}

async function mapRows() {
  const r = await pool.query('SELECT item_id, product_id, product_name, weight FROM poster_map');
  return Object.fromEntries(r.rows.map((x) => [x.item_id, { pid: +x.product_id, name: x.product_name, weight: x.weight }]));
}

// panel uchun: har bir taom, uning Posterdagi jufti va avtomatik taklif
async function mapping() {
  const items = [...MENU.P.map((x) => ({ id: x.id, n: x.n, unit: x.kg ? 'kg' : 'dona', price: x.kg || x.p })), ...EXTRA.map((x) => ({ ...x, unit: 'dona', price: 0, extra: true }))];
  const [map, prods] = await Promise.all([mapRows(), products().catch((e) => { state.lastError = e.message; return []; })]);
  const byName = new Map(prods.map((p) => [norm(p.name), p]));
  return {
    products: prods,
    items: items.map((it) => {
      const m = map[it.id];
      const guess = !m ? (byName.get(norm(it.n)) || prods.find((p) => norm(p.name).includes(norm(it.n)) || norm(it.n).includes(norm(p.name)))) : null;
      return { ...it, pid: m ? m.pid : null, pname: m ? m.name : null, guess: guess ? { id: guess.id, name: guess.name } : null };
    }),
  };
}

async function saveMapping(list) {
  const prods = await products().catch(() => []);
  const P = new Map(prods.map((p) => [p.id, p]));
  for (const x of (Array.isArray(list) ? list : []).slice(0, 200)) {
    const id = String(x.id || '').slice(0, 60); if (!id) continue;
    if (!x.pid) { await pool.query('DELETE FROM poster_map WHERE item_id=$1', [id]); continue; }
    const p = P.get(+x.pid);
    await pool.query(`INSERT INTO poster_map (item_id, product_id, product_name, weight) VALUES ($1,$2,$3,$4)
      ON CONFLICT (item_id) DO UPDATE SET product_id=$2, product_name=$3, weight=$4, updated_at=now()`, [id, +x.pid, p ? p.name : String(x.pname || ''), p ? p.weight : false]);
  }
  return mapping();
}

/* ---------- zakaz yuborish ---------- */
function buildOrder(no, v, map) {
  const BY = Object.fromEntries(MENU.P.map((x) => [x.id, x]));
  const products = [], missing = [];
  for (const l of v.lines || []) {
    const x = BY[l.id], m = map[l.id];
    if (!x || !m) { missing.push(l.txt); continue; }
    const count = x.kg ? +(l.v / 1000).toFixed(3) : l.v;
    const unitPrice = x.kg ? x.kg : x.p; // so'm: 1 kg yoki 1 dona narxi
    products.push({ product_id: m.pid, count, ...(SEND_PRICE ? { price: Math.round(unitPrice * 100) } : {}) });
  }
  if (v.gifts && map.__gift) products.push({ product_id: map.__gift.pid, count: v.gifts, price: 0 });
  if (v.fee && map.__fee) products.push({ product_id: map.__fee.pid, count: 1, ...(SEND_PRICE ? { price: Math.round(v.fee * 100) } : {}) });
  const notes = [`Telegram bot №${no}`, `Qachon: ${v.time || 'Hozir'}`];
  if (v.note) notes.push(`Izoh: ${v.note}`);
  if (v.gifts && !map.__gift) notes.push(`Sovg'a: Qalampir sho'rva × ${v.gifts}`);
  if (v.fee && !map.__fee) notes.push(`Dostavka: ${v.fee} so'm`);
  if (v.used) notes.push(`Keshbekdan: −${v.used} so'm (mijoz ${v.total} so'm to'laydi)`);
  if (missing.length) notes.push(`Posterda moslanmagan: ${missing.join('; ')}`);
  const paid = v.payMethod && v.payMethod !== 'cash';
  const name = String(v.name || '').trim().split(/\s+/);
  return {
    body: {
      spot_id: SPOT,
      phone: v.phone,
      first_name: name[0] || undefined,
      last_name: name.slice(1).join(' ') || undefined,
      address: v.addr || undefined,
      comment: notes.join(' · ').slice(0, 1000),
      products,
      ...(paid ? { payment: { type: 1, sum: Math.round(v.total * 100), currency: 'UZS' } } : {}),
    },
    missing,
  };
}

async function sendOrder(no, v) {
  if (!enabled()) return null;
  try {
    const map = await mapRows();
    const { body, missing } = buildOrder(no, v, map);
    if (!body.products.length) throw new Error("Taomlar Posterga moslanmagan (admin panel → Poster)");
    const r = await call('incomingOrders.createIncomingOrder', { body });
    const pid = +r.incoming_order_id;
    await pool.query('UPDATE orders SET poster_id=$2, poster_status=$3, poster_error=$4 WHERE no=$1', [no, pid, 'new', missing.length ? 'Moslanmagan: ' + missing.join('; ') : null]);
    state.sent++; state.lastOk = Date.now(); state.lastError = '';
    log('yuborildi', no, '→', pid);
    return pid;
  } catch (e) {
    state.lastError = e.message;
    await pool.query('UPDATE orders SET poster_error=$2 WHERE no=$1', [no, e.message.slice(0, 300)]).catch(() => {});
    log('xato', no, e.message);
    return null;
  }
}

/* ---------- holatni kuzatish ---------- */
const ST = { 0: 'new', 1: 'accepted', 7: 'cancelled' };
async function checkOne(row, hooks) {
  const r = await call('incomingOrders.getIncomingOrder', { query: { incoming_order_id: row.poster_id } });
  const st = ST[+r.status] || String(r.status);
  if (st === row.poster_status) return;
  await pool.query('UPDATE orders SET poster_status=$2 WHERE no=$1', [row.no, st]);
  if (st === 'accepted' && hooks.accepted) await hooks.accepted(row.no);
  if (st === 'cancelled' && hooks.cancelled) await hooks.cancelled(row.no);
}
async function poll(hooks) {
  if (!enabled()) return;
  const r = await pool.query(`SELECT no, poster_id, poster_status FROM orders WHERE poster_id IS NOT NULL AND poster_status='new' AND created_at > now() - interval '1 day' ORDER BY no LIMIT 30`);
  for (const row of r.rows) { try { await checkOne(row, hooks); } catch (e) { state.lastError = e.message; } }
}
function startPolling(hooks, ms = +env('POSTER_POLL_MS') || 20000) { if (enabled()) setInterval(() => poll(hooks).catch((e) => log('poll', e.message)), ms); }

// Poster webhook (dasturchi ilovasi orqali ulangan bo'lsa)
function verifyHook(p) {
  if (!SECRET) return false;
  const parts = [p.account, p.object, p.object_id, p.action]; if (p.data != null) parts.push(typeof p.data === 'string' ? p.data : JSON.stringify(p.data));
  parts.push(p.time, SECRET);
  const sig = crypto.createHash('md5').update(parts.join(';')).digest('hex');
  return typeof p.verify === 'string' && p.verify.length === sig.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(p.verify));
}
async function webhook(p, hooks) {
  if (!enabled() || !verifyHook(p)) return false;
  if (p.object === 'incoming_order') {
    const r = await pool.query('SELECT no, poster_id, poster_status FROM orders WHERE poster_id=$1', [+p.object_id]);
    if (r.rows[0]) await checkOne(r.rows[0], hooks);
  }
  if (['product', 'dish', 'category'].includes(p.object)) state.productsAt = 0; // menyu o'zgardi
  return true;
}

async function retry(no, view) {
  const r = await pool.query('SELECT poster_id FROM orders WHERE no=$1', [no]);
  if (r.rows[0] && r.rows[0].poster_id) return r.rows[0].poster_id;
  return sendOrder(no, view);
}

function status() {
  return { on: !!TOKEN, ready: enabled(), spot: SPOT, webhook: !!SECRET, sendPrice: SEND_PRICE, sent: state.sent, lastOk: state.lastOk, lastError: state.lastError };
}

module.exports = { init, enabled, status, products, mapping, saveMapping, sendOrder, retry, poll, startPolling, webhook, buildOrder, verifyHook };
