/* Mijozlar klubi va buyurtmalar bazasi — kabinet, buyurtmalar tarixi, to'lov holati, keshbek, sharhlar, ulangan kartalar.
   Bron bilan bitta bazadan (Neon / PostgreSQL) foydalanadi.
   Keshbek qoidasi (menu.js → CASHBACK):
   - Buyurtma "Yetkazildi" bo'lganda to'langan summaning naqd uchun cash %, karta uchun card % i hisobga tushadi.
   - Yig'ilgan keshbek birdaniga emas: har buyurtmada taomlar summasining ko'pi bilan maxUse % i ishlatiladi.
   - Buyurtma bekor qilinsa yoki to'lanmay qolsa, ishlatilgan keshbek qaytadi. */
'use strict';
const MENU = require('./menu.js');
const CB = Object.assign({ cash: 1, card: 2, maxUse: 30 }, MENU.CASHBACK || {});
const ONLINE = ['payme', 'click', 'card'];
const pctFor = (method) => (ONLINE.includes(method) ? CB.card : CB.cash);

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
    ALTER TABLE customers ADD COLUMN IF NOT EXISTS lang TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pay_method  TEXT NOT NULL DEFAULT 'cash';
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS pay_status  TEXT NOT NULL DEFAULT 'none';
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at     TIMESTAMPTZ;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS gifts       INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS accepted_by TEXT;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS stage_at    TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS orders_tg_idx ON orders (telegram_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS orders_time_idx ON orders (created_at DESC);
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
    CREATE TABLE IF NOT EXISTS cards (
      id SERIAL PRIMARY KEY, telegram_id BIGINT NOT NULL, token TEXT NOT NULL,
      number TEXT NOT NULL, expire TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (telegram_id, number)
    );
  `);
  pool = p;
  return true;
}
const enabled = () => !!pool;
const db = () => pool;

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

/* mijoz tili (uz / ru): bazada saqlanadi, xotirada tez kesh */
const LANGS = new Map();
async function getLang(id) {
  const k = String(id);
  if (LANGS.has(k)) return LANGS.get(k);
  if (!pool) return null;
  const r = await pool.query('SELECT lang FROM customers WHERE telegram_id = $1', [id]).catch(() => null);
  const l = r && r.rows[0] ? r.rows[0].lang || null : null;
  if (r) LANGS.set(k, l);
  return l;
}
async function setLang(user, lang) {
  if (lang !== 'ru' && lang !== 'uz') return false;
  LANGS.set(String(user.id), lang);
  if (!pool) return { is_new: false };
  const r = await pool.query(
    `INSERT INTO customers (telegram_id, first_name, last_name, username, lang) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (telegram_id) DO UPDATE SET lang = EXCLUDED.lang, last_seen = now()
     RETURNING (xmax = 0) AS is_new`,
    [user.id, clean(user.first_name, 60), clean(user.last_name, 60), clean(user.username, 40), lang]);
  return r.rows[0] || { is_new: false };
}

async function profile(user) {
  const c = await touch(user);
  if (!c) return null;
  const [o, t, k] = await Promise.all([
    pool.query(`SELECT o.no, o.total, o.cb_used, o.cb_earned, o.lines, o.status, o.stage, o.pay_method, o.pay_status, o.created_at,
                  EXISTS (SELECT 1 FROM reviews r WHERE r.order_no = o.no) AS reviewed
                FROM orders o WHERE telegram_id = $1 AND status <> 'expired' ORDER BY created_at DESC LIMIT 20`, [user.id]),
    pool.query('SELECT amount, kind, order_no, created_at FROM cashback_tx WHERE telegram_id = $1 ORDER BY id DESC LIMIT 20', [user.id]),
    pool.query('SELECT id, number, expire FROM cards WHERE telegram_id = $1 ORDER BY id', [user.id]),
  ]);
  return {
    name: [c.first_name, c.last_name].filter(Boolean).join(' '), username: c.username, phone: c.phone,
    since: c.created_at, cashback: c.cashback, spent: +c.spent, orders: c.orders,
    pct: { cash: CB.cash, card: CB.card }, maxUse: CB.maxUse, cards: k.rows,
    history: o.rows.map((x) => ({ no: x.no, total: x.total, used: x.cb_used, earned: x.cb_earned, lines: x.lines, status: x.status, stage: x.stage, pay: x.pay_method, payStatus: x.pay_status, at: x.created_at, reviewed: x.reviewed })),
    tx: t.rows,
  };
}

/* ---------- buyurtma ---------- */
async function createOrder(user, pr, form, useCashback, payMethod) {
  if (!pool) return null;
  await touch(user, form && form.phone);
  const online = ONLINE.includes(payMethod);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const c = (await client.query('SELECT cashback FROM customers WHERE telegram_id = $1 FOR UPDATE', [user.id])).rows[0];
    const used = useCashback ? Math.min(c.cashback, Math.floor((pr.sub * CB.maxUse) / 100)) : 0;
    const total = pr.total - used;
    await client.query('LOCK TABLE orders IN SHARE ROW EXCLUSIVE MODE');
    const no = (await client.query('SELECT COALESCE(MAX(no), 1000) + 1 AS n FROM orders')).rows[0].n;
    await client.query(`INSERT INTO orders (no, telegram_id, sub, fee, total, cb_used, lines, form, pay_method, pay_status, status, gifts) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [no, user.id, pr.sub, pr.fee, total, used, JSON.stringify(pr.lines), JSON.stringify({ ...(form || {}), user: user.username || '' }), payMethod, online ? 'unpaid' : 'none', online ? 'unpaid' : 'new', pr.gifts || 0]);
    if (used) {
      await client.query('UPDATE customers SET cashback = cashback - $2 WHERE telegram_id = $1', [user.id, used]);
      await client.query("INSERT INTO cashback_tx (telegram_id, order_no, amount, kind) VALUES ($1,$2,$3,'spend')", [user.id, no, -used]);
    }
    await client.query('COMMIT');
    const pct = pctFor(payMethod);
    return { no, used, total, willEarn: Math.round((total * pct) / 100), pct };
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

async function getOrder(no) {
  if (!pool) return null;
  return (await pool.query('SELECT * FROM orders WHERE no = $1', [Math.round(+no) || 0])).rows[0] || null;
}

/* onlayn to'lov tasdiqlandi → buyurtma choyxonaga ketadi (bir marta) */
async function markPaid(no) {
  if (!pool) return null;
  const r = await pool.query("UPDATE orders SET pay_status = 'paid', status = 'new', paid_at = now() WHERE no = $1 AND pay_status = 'unpaid' AND status = 'unpaid' RETURNING *", [no]);
  return r.rows[0] || null;
}

async function refundCashback(o) {
  if (!o || !o.cb_used) return 0;
  try {
    await pool.query("INSERT INTO cashback_tx (telegram_id, order_no, amount, kind) VALUES ($1,$2,$3,'refund')", [o.telegram_id, o.no, o.cb_used]);
    await pool.query('UPDATE customers SET cashback = cashback + $2 WHERE telegram_id = $1', [o.telegram_id, o.cb_used]);
    return o.cb_used;
  } catch (e) { if (e.code === '23505') return 0; throw e; }
}

/* to'lanmagan onlayn buyurtma: muddati o'tdi yoki to'lov rad etildi */
async function dropUnpaid(no) {
  if (!pool) return null;
  const o = (await pool.query("UPDATE orders SET status = 'expired' WHERE no = $1 AND status = 'unpaid' RETURNING *", [no])).rows[0];
  if (o) await refundCashback(o);
  return o || null;
}
async function expireUnpaid(minutes = 30) {
  if (!pool) return [];
  const r = await pool.query("SELECT no FROM orders WHERE status = 'unpaid' AND created_at < now() - ($1 || ' minutes')::interval", [String(minutes)]);
  const out = [];
  for (const x of r.rows) { const o = await dropUnpaid(x.no); if (o) out.push(o); }
  return out;
}

async function accept(no, by) {
  if (!pool) return null;
  return (await pool.query("UPDATE orders SET status = 'ok', accepted_by = $2, accepted_at = now() WHERE no = $1 AND status = 'new' RETURNING *", [no, clean(by, 40)])).rows[0] || null;
}
async function setStage(no, stage) {
  if (!pool) return null;
  return (await pool.query("UPDATE orders SET stage = $2, stage_at = now(), status = CASE WHEN status = 'new' THEN 'ok' ELSE status END WHERE no = $1 RETURNING *", [no, stage])).rows[0] || null;
}

/* bekor qilinsa: ishlatilgan keshbek qaytadi */
async function cancelled(no, by) {
  if (!pool) return { back: 0, row: null };
  const o = (await pool.query("UPDATE orders SET status = 'cancel', accepted_by = COALESCE($2, accepted_by), accepted_at = now() WHERE no = $1 AND status IN ('new','unpaid') RETURNING *", [no, clean(by, 40)])).rows[0];
  if (!o) return { back: 0, row: null };
  return { back: await refundCashback(o), row: o };
}

/* yetkazildi: keshbek hisobga tushadi (bir marta). Naqd — cash %, karta — card % */
async function delivered(no) {
  if (!pool) return null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const o = (await client.query("UPDATE orders SET stage = 'd', stage_at = now(), status = 'ok' WHERE no = $1 AND status IN ('new','ok') RETURNING *", [no])).rows[0];
    if (!o) { await client.query('ROLLBACK'); return null; }
    const c = (await client.query('SELECT 1 FROM customers WHERE telegram_id = $1 FOR UPDATE', [o.telegram_id])).rows[0];
    if (!c) { await client.query('COMMIT'); return null; }
    const pct = pctFor(o.pay_method);
    const earn = Math.round((o.total * pct) / 100);
    const ins = await client.query("INSERT INTO cashback_tx (telegram_id, order_no, amount, kind) VALUES ($1,$2,$3,'earn') ON CONFLICT DO NOTHING RETURNING id", [o.telegram_id, no, earn]);
    if (!ins.rowCount) { await client.query('COMMIT'); return null; }
    const upd = (await client.query('UPDATE customers SET cashback = cashback + $2, spent = spent + $3, orders = orders + 1 WHERE telegram_id = $1 RETURNING cashback', [o.telegram_id, earn, o.total])).rows[0];
    await client.query('UPDATE orders SET cb_earned = $2 WHERE no = $1', [no, earn]);
    await client.query('COMMIT');
    return { telegramId: String(o.telegram_id), earn, pct, balance: upd.cashback };
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
}

/* ---------- ulangan kartalar (Payme tokeni) ---------- */
async function saveCard(user, card) {
  if (!pool) throw new ClubError(503, 'Baza ishlamayapti');
  const n = (await pool.query('SELECT count(*)::int n FROM cards WHERE telegram_id = $1', [user.id])).rows[0].n;
  if (n >= 5) throw new ClubError(400, '5 tadan ortiq karta ulab bo\'lmaydi');
  const r = await pool.query(`INSERT INTO cards (telegram_id, token, number, expire) VALUES ($1,$2,$3,$4)
    ON CONFLICT (telegram_id, number) DO UPDATE SET token = EXCLUDED.token, expire = EXCLUDED.expire RETURNING id, number, expire`,
    [user.id, card.token, clean(card.number, 24), clean(card.expire, 8)]);
  return r.rows[0];
}
async function getCard(user, id) {
  if (!pool) return null;
  return (await pool.query('SELECT * FROM cards WHERE id = $1 AND telegram_id = $2', [Math.round(+id) || 0, user.id])).rows[0] || null;
}
async function removeCard(user, id) {
  if (!pool) return null;
  return (await pool.query('DELETE FROM cards WHERE id = $1 AND telegram_id = $2 RETURNING token', [Math.round(+id) || 0, user.id])).rows[0] || null;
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
  if (recent.rows[0].n >= 3) throw new ClubError(429, 'Bugun yetarlicha sharh qoldirdingiz, rahmat!');
  try {
    const r = await pool.query('INSERT INTO reviews (telegram_id, order_no, rating, text, name) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [user.id, orderNo, rating, text, clean(user.first_name, 40) || 'Mehmon']);
    return r.rows[0];
  } catch (e) { if (e.code === '23505') throw new ClubError(409, 'Bu buyurtmaga sharh qoldirgansiz'); throw e; }
}
async function reviews(limit = 30, all = false) {
  if (!pool) return { avg: 0, count: 0, list: [] };
  const [a, l] = await Promise.all([
    pool.query('SELECT round(avg(rating)::numeric, 1)::float AS avg, count(*)::int AS count FROM reviews WHERE NOT hidden'),
    pool.query(`SELECT id, rating, text, name, order_no, hidden, created_at FROM reviews ${all ? '' : 'WHERE NOT hidden'} ORDER BY id DESC LIMIT $1`, [limit]),
  ]);
  return { avg: a.rows[0].avg || 0, count: a.rows[0].count, list: l.rows };
}
async function hideReview(id, hidden = true) { if (pool) await pool.query('UPDATE reviews SET hidden = $2 WHERE id = $1', [Math.round(+id) || 0, !!hidden]); }

/* ---------- admin panel uchun ---------- */
async function panelOrders(hours = 24) {
  if (!pool) return [];
  const r = await pool.query(`SELECT o.*, c.phone AS c_phone FROM orders o LEFT JOIN customers c ON c.telegram_id = o.telegram_id
    WHERE o.created_at > now() - ($1 || ' hours')::interval OR o.status = 'new' ORDER BY o.created_at DESC LIMIT 300`, [String(Math.min(24 * 31, Math.max(1, +hours || 24)))]);
  return r.rows;
}
async function panelStats() {
  if (!pool) return {};
  /* bugun va kecha (shu soatgacha) — "kechagidan +%" uchun */
  const r = await pool.query(`WITH d AS (SELECT date_trunc('day', now() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent' AS t0)
    SELECT
      count(*) FILTER (WHERE created_at >= d.t0 AND status IN ('new','ok'))::int AS orders,
      COALESCE(sum(total) FILTER (WHERE created_at >= d.t0 AND status = 'ok'), 0)::bigint AS revenue,
      COALESCE(sum(total) FILTER (WHERE created_at >= d.t0 AND status = 'ok' AND pay_method <> 'cash'), 0)::bigint AS online,
      count(*) FILTER (WHERE created_at >= d.t0 AND status = 'cancel')::int AS cancelled,
      count(*) FILTER (WHERE created_at >= d.t0 - interval '1 day' AND created_at < now() - interval '1 day' AND status IN ('new','ok'))::int AS orders_y,
      COALESCE(sum(total) FILTER (WHERE created_at >= d.t0 - interval '1 day' AND created_at < now() - interval '1 day' AND status = 'ok'), 0)::bigint AS revenue_y,
      COALESCE(sum(total) FILTER (WHERE created_at >= d.t0 - interval '1 day' AND created_at < now() - interval '1 day' AND status = 'ok' AND pay_method <> 'cash'), 0)::bigint AS online_y
    FROM orders, d WHERE created_at >= d.t0 - interval '1 day'
    GROUP BY d.t0`);
  const x = r.rows[0] || { orders: 0, revenue: 0, online: 0, cancelled: 0, orders_y: 0, revenue_y: 0, online_y: 0 };
  const c = await pool.query("SELECT count(*)::int n, count(*) FILTER (WHERE created_at >= now() - interval '1 day')::int d, count(*) FILTER (WHERE created_at >= now() - interval '2 day' AND created_at < now() - interval '1 day')::int dy FROM customers");
  return { orders: x.orders, revenue: +x.revenue, online: +x.online, cancelled: x.cancelled, ordersY: x.orders_y, revenueY: +x.revenue_y, onlineY: +x.online_y,
    customers: c.rows[0].n, newCustomers: c.rows[0].d, newCustomersY: c.rows[0].dy };
}
async function customers(q, limit = 100) {
  if (!pool) return [];
  const s = clean(q, 40);
  const r = await pool.query(`SELECT telegram_id::text AS id, first_name, last_name, username, phone, cashback, spent::bigint AS spent, orders, created_at, last_seen
    FROM customers ${s ? "WHERE concat_ws(' ', first_name, last_name, username, phone) ILIKE '%' || $2 || '%'" : ''}
    ORDER BY last_seen DESC LIMIT $1`, s ? [limit, s] : [limit]);
  return r.rows.map((x) => ({ ...x, spent: +x.spent }));
}
async function customersCount() { if (!pool) return 0; return (await pool.query('SELECT count(*)::int n FROM customers')).rows[0].n; }

module.exports = { init, enabled, db, touch, profile, getLang, setLang, createOrder, getOrder, markPaid, dropUnpaid, expireUnpaid, accept, setStage, cancelled, delivered,
  saveCard, getCard, removeCard, addReview, reviews, hideReview, panelOrders, panelStats, customers, customersCount, ClubError, CB, ONLINE, pctFor };
