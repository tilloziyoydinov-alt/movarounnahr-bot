/* Mijozlar klubi — shaxsiy kabinet, buyurtmalar tarixi, keshbek va sharhlar.
   Bron bilan bitta bazadan (Neon / PostgreSQL) foydalanadi.
   Keshbek qoidasi:
   - Buyurtma "Yetkazildi" bo'lganda to'langan summaning pct % (VIP: vipPct %) hisobga tushadi.
   - Keyingi buyurtmada taomlar summasining maxUse % igacha keshbek bilan to'lash mumkin.
   - Buyurtma bekor qilinsa, ishlatilgan keshbek qaytariladi. */
'use strict';
const MENU = require('./menu.js');
const CB = MENU.CASHBACK || { pct: 1, vipPct: 2, vipFrom: 3000000, maxUse: 50 };

let pool = null;
class ClubError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const clean = (v, n) => { const s = String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); return s || null; };

async function init(p) {
  if (!p) return false;
  await p.query(`
    CREATE TABLE IF NOT EXISTS customers (
      telegram_id BIGINT PRIMARY KEY,
      first_name  TEXT, last_name TEXT, username TEXT, phone TEXT,
      cashback    INTEGER NOT NULL DEFAULT 0 CHECK (cashback >= 0),
      spent       BIGINT  NOT NULL DEFAULT 0,
      orders      INTEGER NOT NULL DEFAULT 0,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_seen   TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS orders (
      no          INTEGER PRIMARY KEY,
      telegram_id BIGINT NOT NULL,
      sub INTEGER NOT NULL, fee INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL,
      cb_used     INTEGER NOT NULL DEFAULT 0,
      cb_earned   INTEGER NOT NULL DEFAULT 0,
      lines       JSONB NOT NULL,
      form        JSONB,
      status      TEXT NOT NULL DEFAULT 'new',
      stage       TEXT,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS orders_tg_idx ON orders (telegram_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS cashback_tx (
      id SERIAL PRIMARY KEY, telegram_id BIGINT NOT NULL, order_no INTEGER,
      amount INTEGER NOT NULL, kind TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS cashback_once ON cashback_tx (order_no, kind) WHERE order_no IS NOT NULL;
    CREATE TABLE IF NOT EXISTS reviews (
      id SERIAL PRIMARY KEY, telegram_id BIGINT NOT NULL, order_no INTEGER,
      rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5), text TEXT, name TEXT,
      hidden BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS reviews_one_per_order ON reviews (order_no) WHERE order_no IS NOT NULL;
  `);
  pool = p;
  return true;
}
const enabled = () => !!pool;

/* ---------- mijoz ---------- */
async function touch(user, phone) {
  if (!pool || !user || !user.id) return null;
  const r = await pool.query(
    `INSERT INTO customers (telegram_id, first_name, last_name, username, phone) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (telegram_id) DO UPDATE SET first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name,
       username = EXCLUDED.username, phone = COALESCE(EXCLUDED.phone, customers.phone), last_seen = now()
     RETURNING *, (xmax = 0) AS is_new`,
    [user.id, clean(user.first_name, 60), clean(user.last_name, 60), clean(user.username, 40), clean(phone, 30)]);
  return r.rows[0];
}
const level = (spent) => { const vip = +spent >= CB.vipFrom; return { vip, pct: vip ? CB.vipPct : CB.pct, toVip: vip ? 0 : CB.vipFrom - +spent }; };

async function profile(user) {
  const c = await touch(user);
  if (!c) return null;
  const [o, t] = await Promise.all([
    pool.query(`SELECT o.no, o.total, o.cb_used, o.cb_earned, o.lines, o.status, o.stage, o.created_at,
                  EXISTS (SELECT 1 FROM reviews r WHERE r.order_no = o.no) AS reviewed
                FROM orders o WHERE telegram_id = $1 ORDER BY created_at DESC LIMIT 20`, [user.id]),
    pool.query('SELECT amount, kind, order_no, created_at FROM cashback_tx WHERE telegram_id = $1 ORDER BY id DESC LIMIT 20', [user.id]),
  ]);
  return {
    name: [c.first_name, c.last_name].filter(Boolean).join(' '), username: c.username, phone: c.phone,
    since: c.created_at, cashback: c.cashback, spent: +c.spent, orders: c.orders, ...level(c.spent), maxUse: CB.maxUse,
    history: o.rows.map((x) => ({ no: x.no, total: x.total, used: x.cb_used, earned: x.cb_earned, lines: x.lines, status: x.status, stage: x.stage, at: x.created_at, reviewed: x.reviewed })),
    tx: t.rows,
  };
}

/* ---------- buyurtma ---------- */
async function createOrder(user, pr, form, useCashback) {
  if (!pool) return null;
  await touch(user, form && form.phone);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const c = (await client.query('SELECT cashback, spent FROM customers WHERE telegram_id = $1 FOR UPDATE', [user.id])).rows[0];
    const used = useCashback ? Math.min(c.cashback, Math.floor((pr.sub * CB.maxUse) / 100)) : 0;
    const total = pr.total - used;
    const no = (await client.query('SELECT COALESCE(MAX(no), 1000) + 1 AS n FROM orders')).rows[0].n;
    await client.query(`INSERT INTO orders (no, telegram_id, sub, fee, total, cb_used, lines, form) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [no, user.id, pr.sub, pr.fee, total, used, JSON.stringify(pr.lines), JSON.stringify(form || {})]);
    if (used) {
      await client.query('UPDATE customers SET cashback = cashback - $2 WHERE telegram_id = $1', [user.id, used]);
      await client.query("INSERT INTO cashback_tx (telegram_id, order_no, amount, kind) VALUES ($1,$2,$3,'spend')", [user.id, no, -used]);
    }
    await client.query('COMMIT');
    const willEarn = Math.round((total * level(c.spent).pct) / 100);
    return { no, used, total, willEarn, pct: level(c.spent).pct };
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

async function setStatus(no, status, stage) {
  if (!pool) return null;
  const r = await pool.query('UPDATE orders SET status = COALESCE($2, status), stage = COALESCE($3, stage) WHERE no = $1 RETURNING *', [no, status || null, stage || null]);
  return r.rows[0] || null;
}

/* bekor qilinsa: ishlatilgan keshbek qaytadi */
async function cancelled(no) {
  if (!pool) return 0;
  const o = await setStatus(no, 'cancel');
  if (!o || !o.cb_used) return 0;
  try {
    await pool.query("INSERT INTO cashback_tx (telegram_id, order_no, amount, kind) VALUES ($1,$2,$3,'refund')", [o.telegram_id, no, o.cb_used]);
    await pool.query('UPDATE customers SET cashback = cashback + $2 WHERE telegram_id = $1', [o.telegram_id, o.cb_used]);
    return o.cb_used;
  } catch (e) { if (e.code === '23505') return 0; throw e; }
}

/* yetkazildi: keshbek hisobga tushadi (bir marta) */
async function delivered(no) {
  if (!pool) return null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const o = (await client.query("UPDATE orders SET stage = 'd', status = 'ok' WHERE no = $1 RETURNING *", [no])).rows[0];
    if (!o) { await client.query('ROLLBACK'); return null; }
    const c = (await client.query('SELECT spent FROM customers WHERE telegram_id = $1 FOR UPDATE', [o.telegram_id])).rows[0];
    if (!c) { await client.query('ROLLBACK'); return null; }
    const { pct } = level(c.spent);
    const earn = Math.round((o.total * pct) / 100);
    const ins = await client.query("INSERT INTO cashback_tx (telegram_id, order_no, amount, kind) VALUES ($1,$2,$3,'earn') ON CONFLICT DO NOTHING RETURNING id", [o.telegram_id, no, earn]);
    if (!ins.rowCount) { await client.query('ROLLBACK'); return null; }
    const upd = (await client.query('UPDATE customers SET cashback = cashback + $2, spent = spent + $3, orders = orders + 1 WHERE telegram_id = $1 RETURNING cashback, spent', [o.telegram_id, earn, o.total])).rows[0];
    await client.query('UPDATE orders SET cb_earned = $2 WHERE no = $1', [no, earn]);
    await client.query('COMMIT');
    const was = level(c.spent).vip, now = level(upd.spent);
    return { telegramId: String(o.telegram_id), earn, pct, balance: upd.cashback, becameVip: !was && now.vip };
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

/* ---------- sharhlar ---------- */
async function addReview(user, input) {
  if (!pool) throw new ClubError(503, 'Sharhlar vaqtincha ishlamayapti');
  const rating = Math.round(+input.rating);
  if (!(rating >= 1 && rating <= 5)) throw new ClubError(400, 'Yulduzcha tanlang');
  const text = clean(input.text, 600);
  let orderNo = input.orderNo ? Math.round(+input.orderNo) : null;
  if (orderNo) {
    const o = await pool.query('SELECT 1 FROM orders WHERE no = $1 AND telegram_id = $2', [orderNo, user.id]);
    if (!o.rowCount) orderNo = null;
  }
  const recent = await pool.query("SELECT count(*)::int n FROM reviews WHERE telegram_id = $1 AND created_at > now() - interval '1 day'", [user.id]);
  if (recent.rows[0].n >= 3) throw new ClubError(429, "Bugun yetarlicha sharh qoldirdingiz, rahmat!");
  try {
    const r = await pool.query('INSERT INTO reviews (telegram_id, order_no, rating, text, name) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [user.id, orderNo, rating, text, clean(user.first_name, 40) || 'Mehmon']);
    return r.rows[0];
  } catch (e) { if (e.code === '23505') throw new ClubError(409, 'Bu buyurtmaga sharh qoldirgansiz'); throw e; }
}
async function reviews(limit = 30) {
  if (!pool) return { avg: 0, count: 0, list: [] };
  const [a, l] = await Promise.all([
    pool.query('SELECT round(avg(rating)::numeric, 1)::float AS avg, count(*)::int AS count FROM reviews WHERE NOT hidden'),
    pool.query('SELECT id, rating, text, name, created_at FROM reviews WHERE NOT hidden ORDER BY id DESC LIMIT $1', [limit]),
  ]);
  return { avg: a.rows[0].avg || 0, count: a.rows[0].count, list: l.rows };
}
async function hideReview(id) { if (pool) await pool.query('UPDATE reviews SET hidden = TRUE WHERE id = $1', [Math.round(+id) || 0]); }

async function customersCount() { if (!pool) return 0; return (await pool.query('SELECT count(*)::int n FROM customers')).rows[0].n; }

module.exports = { init, enabled, touch, profile, createOrder, setStatus, cancelled, delivered, addReview, reviews, hideReview, customersCount, ClubError, CB };
