/* Mijozlar, buyurtmalar, keshbek va otzivlar — PostgreSQL (bron bilan bitta baza).
   Buyurtmalar bazada saqlanadi: server qayta ishga tushsa ham yo'qolmaydi.
   Keshbek: buyurtma "Yetkazildi" bo'lganda taomlar summasidan foiz yoziladi (standart 2%).
   Keyingi buyurtmada mijoz keshbekni ishlatishi mumkin; buyurtma bekor bo'lsa qaytariladi. */
'use strict';
let getPool = () => null;
const DEF = { cashback_pct: '2', cashback_max_pct: '100' };
let cache = { at: 0, v: { ...DEF } };

function use(fn) { getPool = fn; }
const db = () => getPool();
const on = () => !!db();

async function init() {
  if (!on()) return false;
  await db().query(`
    CREATE TABLE IF NOT EXISTS customers (
      telegram_id  BIGINT PRIMARY KEY,
      first_name   TEXT,
      last_name    TEXT,
      username     TEXT,
      phone        TEXT,
      cashback     INTEGER NOT NULL DEFAULT 0 CHECK (cashback >= 0),
      orders_count INTEGER NOT NULL DEFAULT 0,
      spent        BIGINT NOT NULL DEFAULT 0,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_seen    TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE SEQUENCE IF NOT EXISTS order_no_seq START 1001;
    CREATE TABLE IF NOT EXISTS orders (
      no              INTEGER PRIMARY KEY,
      telegram_id     BIGINT NOT NULL,
      status          TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','ok','cancel')),
      stage           TEXT NOT NULL DEFAULT '',
      by_name         TEXT,
      sub             INTEGER NOT NULL,
      total           INTEGER NOT NULL,
      cashback_used   INTEGER NOT NULL DEFAULT 0,
      cashback_earned INTEGER NOT NULL DEFAULT 0,
      view            JSONB NOT NULL,
      admin_msgs      JSONB NOT NULL DEFAULT '[]',
      created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
      decided_at      TIMESTAMPTZ,
      delivered_at    TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS orders_created_idx ON orders (created_at);
    CREATE INDEX IF NOT EXISTS orders_tg_idx ON orders (telegram_id);
    CREATE TABLE IF NOT EXISTS cashback_log (
      id          SERIAL PRIMARY KEY,
      telegram_id BIGINT NOT NULL,
      order_no    INTEGER,
      amount      INTEGER NOT NULL,
      reason      TEXT NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS cashback_log_tg_idx ON cashback_log (telegram_id);
    CREATE TABLE IF NOT EXISTS reviews (
      id          SERIAL PRIMARY KEY,
      order_no    INTEGER UNIQUE,
      telegram_id BIGINT NOT NULL,
      rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      text        TEXT,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `);
  return true;
}

/* ---------- sozlamalar ---------- */
async function settings() {
  if (!on()) return { ...DEF };
  if (Date.now() - cache.at < 30000) return cache.v;
  const r = await db().query('SELECT k, v FROM settings');
  const v = { ...DEF }; for (const x of r.rows) v[x.k] = x.v;
  cache = { at: Date.now(), v };
  return v;
}
async function pct() { const p = +(await settings()).cashback_pct; return Number.isFinite(p) && p >= 0 && p <= 20 ? p : 2; }
async function setSetting(k, v) {
  if (!(k in DEF)) throw new Error("Noma'lum sozlama");
  await db().query('INSERT INTO settings (k, v) VALUES ($1, $2) ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v', [k, String(v)]);
  cache.at = 0;
}

/* ---------- mijozlar ---------- */
async function touch(u) {
  if (!on() || !u || !u.id) return null;
  const r = await db().query(`INSERT INTO customers (telegram_id, first_name, last_name, username) VALUES ($1, $2, $3, $4)
    ON CONFLICT (telegram_id) DO UPDATE SET first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, username = EXCLUDED.username, last_seen = now()
    RETURNING *, (xmax = 0) AS is_new`, [u.id, (u.first_name || '').slice(0, 60), (u.last_name || '').slice(0, 60), (u.username || '').slice(0, 60) || null]);
  return r.rows[0];
}
async function setPhone(id, phone) {
  if (!on()) return;
  await db().query('UPDATE customers SET phone = $2, last_seen = now() WHERE telegram_id = $1', [id, String(phone).slice(0, 30)]);
}
async function customer(id) {
  if (!on()) return null;
  const r = await db().query('SELECT * FROM customers WHERE telegram_id = $1', [id]);
  return r.rows[0] || null;
}
const pubCustomer = (c) => c && ({ id: String(c.telegram_id), name: [c.first_name, c.last_name].filter(Boolean).join(' '), username: c.username, phone: c.phone, cashback: c.cashback, orders: c.orders_count, spent: +c.spent, since: c.created_at, lastSeen: c.last_seen });

/* ---------- buyurtmalar ---------- */
async function nextNo() { const r = await db().query("SELECT nextval('order_no_seq') AS n"); return +r.rows[0].n; }

/* Buyurtmani saqlaydi; keshbek ishlatilsa — balansdan bir tranzaksiyada yechadi */
async function createOrder({ no, user, sub, total, view, wantCashback }) {
  const c = await db().connect();
  try {
    await c.query('BEGIN');
    await c.query(`INSERT INTO customers (telegram_id, first_name, username) VALUES ($1, $2, $3) ON CONFLICT (telegram_id) DO NOTHING`, [user.id, (user.first_name || '').slice(0, 60), user.username || null]);
    let used = 0;
    if (wantCashback) {
      const s = await settings();
      const cap = Math.floor((total * Math.min(100, Math.max(0, +s.cashback_max_pct || 100))) / 100);
      const r = await c.query('SELECT cashback FROM customers WHERE telegram_id = $1 FOR UPDATE', [user.id]);
      used = Math.max(0, Math.min(r.rows[0] ? r.rows[0].cashback : 0, cap));
      if (used) {
        await c.query('UPDATE customers SET cashback = cashback - $2 WHERE telegram_id = $1', [user.id, used]);
        await c.query('INSERT INTO cashback_log (telegram_id, order_no, amount, reason) VALUES ($1, $2, $3, $4)', [user.id, no, -used, 'Buyurtmada ishlatildi']);
      }
    }
    view.cashbackUsed = used; view.pay_total = total - used;
    if (view.phone) await c.query('UPDATE customers SET phone = COALESCE(phone, $2) WHERE telegram_id = $1', [user.id, String(view.phone).slice(0, 30)]);
    await c.query('INSERT INTO orders (no, telegram_id, sub, total, cashback_used, view) VALUES ($1, $2, $3, $4, $5, $6)', [no, user.id, sub, total, used, view]);
    await c.query('COMMIT');
    return { used };
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

/* qabul (ok) yoki bekor (cancel): faqat 'new' holatdan; bekor bo'lsa keshbek qaytadi */
async function decide(no, ok, by) {
  if (!on()) return null;
  const c = await db().connect();
  try {
    await c.query('BEGIN');
    const r = await c.query(`UPDATE orders SET status = $2, by_name = $3, decided_at = now() WHERE no = $1 AND status = 'new' RETURNING *`, [no, ok ? 'ok' : 'cancel', String(by).slice(0, 40)]);
    const o = r.rows[0];
    if (o && !ok && o.cashback_used > 0) {
      await c.query('UPDATE customers SET cashback = cashback + $2 WHERE telegram_id = $1', [o.telegram_id, o.cashback_used]);
      await c.query('INSERT INTO cashback_log (telegram_id, order_no, amount, reason) VALUES ($1, $2, $3, $4)', [o.telegram_id, no, o.cashback_used, 'Bekor qilingan buyurtma: qaytarildi']);
    }
    await c.query('COMMIT');
    return o || null;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}
async function setStage(no, st) { if (on()) await db().query("UPDATE orders SET stage = $2 WHERE no = $1 AND status = 'ok' AND delivered_at IS NULL", [no, st]); }
async function saveMsgs(no, msgs) { if (on()) await db().query('UPDATE orders SET admin_msgs = $2 WHERE no = $1', [no, JSON.stringify(msgs)]); }

/* Yetkazildi: bir marta. Keshbek = (taomlar − ishlatilgan keshbek) × foiz */
async function deliver(no) {
  if (!on()) return null;
  const p = await pct();
  const c = await db().connect();
  try {
    await c.query('BEGIN');
    const r = await c.query(`UPDATE orders SET stage = 'd', delivered_at = now() WHERE no = $1 AND status = 'ok' AND delivered_at IS NULL RETURNING *`, [no]);
    const o = r.rows[0];
    if (!o) { await c.query('ROLLBACK'); return null; }
    const earn = Math.floor((Math.max(0, o.sub - o.cashback_used) * p) / 100);
    await c.query('UPDATE orders SET cashback_earned = $2 WHERE no = $1', [no, earn]);
    const u = await c.query('UPDATE customers SET cashback = cashback + $2, orders_count = orders_count + 1, spent = spent + $3 WHERE telegram_id = $1 RETURNING cashback', [o.telegram_id, earn, o.total - o.cashback_used]);
    if (earn) await c.query('INSERT INTO cashback_log (telegram_id, order_no, amount, reason) VALUES ($1, $2, $3, $4)', [o.telegram_id, no, earn, `Xarid uchun ${p}%`]);
    await c.query('COMMIT');
    return { ...o, cashback_earned: earn, balance: u.rows[0] ? u.rows[0].cashback : earn, pct: p };
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

/* Qayta ishga tushganda: oxirgi 2 kundagi ochiq buyurtmalar */
async function openOrders() {
  if (!on()) return [];
  const r = await db().query(`SELECT * FROM orders WHERE created_at > now() - interval '2 days' AND (status = 'new' OR (status = 'ok' AND delivered_at IS NULL)) ORDER BY no`);
  return r.rows;
}

const pubOrder = (o) => ({ no: o.no, chatId: String(o.telegram_id), status: o.status, stage: o.stage, by: o.by_name || '', sub: o.sub, total: o.total, used: o.cashback_used, earned: o.cashback_earned,
  at: new Date(o.created_at).getTime(), deliveredAt: o.delivered_at, ...o.view });

/* Admin: buyurtmalar tarixi */
async function history({ from, to, status, q, limit = 300 }) {
  if (!on()) return [];
  const w = ["created_at >= ($1::date - interval '5 hours') AT TIME ZONE 'UTC'", "created_at < ($2::date + 1 - interval '5 hours') AT TIME ZONE 'UTC'"], a = [from, to];
  if (status === 'new' || status === 'ok' || status === 'cancel') { a.push(status); w.push(`status = $${a.length}`); }
  if (status === 'done') w.push('delivered_at IS NOT NULL');
  if (q) { a.push('%' + String(q).slice(0, 40) + '%'); w.push(`(no::text ILIKE $${a.length} OR view->>'name' ILIKE $${a.length} OR view->>'phone' ILIKE $${a.length})`); }
  const r = await db().query(`SELECT * FROM orders WHERE ${w.join(' AND ')} ORDER BY no DESC LIMIT ${Math.min(500, +limit || 300)}`, a);
  return r.rows.map(pubOrder);
}

/* Admin: mijozlar */
async function customers({ q, sort }) {
  if (!on()) return [];
  const a = []; let w = '';
  if (q) { a.push('%' + String(q).slice(0, 40) + '%'); w = 'WHERE first_name ILIKE $1 OR last_name ILIKE $1 OR username ILIKE $1 OR phone ILIKE $1 OR telegram_id::text ILIKE $1'; }
  const ord = sort === 'spent' ? 'spent DESC' : sort === 'cashback' ? 'cashback DESC' : sort === 'new' ? 'created_at DESC' : 'last_seen DESC';
  const r = await db().query(`SELECT * FROM customers ${w} ORDER BY ${ord} LIMIT 300`, a);
  const t = await db().query('SELECT count(*)::int AS n, count(phone)::int AS p, COALESCE(sum(cashback),0)::bigint AS cb FROM customers');
  return { list: r.rows.map(pubCustomer), total: t.rows[0].n, withPhone: t.rows[0].p, cashbackTotal: +t.rows[0].cb };
}
/* Admin: kassada keshbekni qo'lda yechish yoki qo'shish */
async function adjustCashback(id, amount, reason) {
  const n = Math.round(+amount);
  if (!Number.isFinite(n) || !n || Math.abs(n) > 10000000) throw new Error("Summa noto'g'ri");
  const c = await db().connect();
  try {
    await c.query('BEGIN');
    const r = await c.query('SELECT cashback FROM customers WHERE telegram_id = $1 FOR UPDATE', [id]);
    if (!r.rows[0]) throw new Error('Mijoz topilmadi');
    if (r.rows[0].cashback + n < 0) throw new Error(`Balansda faqat ${r.rows[0].cashback} so'm bor`);
    const u = await c.query('UPDATE customers SET cashback = cashback + $2 WHERE telegram_id = $1 RETURNING cashback', [id, n]);
    await c.query('INSERT INTO cashback_log (telegram_id, amount, reason) VALUES ($1, $2, $3)', [id, n, String(reason || (n < 0 ? 'Kassada ishlatildi' : "Admin qo'shdi")).slice(0, 80)]);
    await c.query('COMMIT');
    return u.rows[0].cashback;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

/* ---------- otzivlar ---------- */
async function addReview(userId, no, rating, text) {
  const r = +rating;
  const o = (await db().query('SELECT telegram_id, delivered_at, status FROM orders WHERE no = $1', [no])).rows[0];
  if (!o || String(o.telegram_id) !== String(userId)) throw new Error('Buyurtma topilmadi');
  if (o.status !== 'ok') throw new Error('Bu buyurtmaga otziv qoldirib bo\'lmaydi');
  if (r && (r < 1 || r > 5)) throw new Error("Baho 1 dan 5 gacha");
  const t = text == null ? null : String(text).trim().slice(0, 1000) || null;
  const x = await db().query(`INSERT INTO reviews (order_no, telegram_id, rating, text) VALUES ($1, $2, $3, $4)
    ON CONFLICT (order_no) DO UPDATE SET rating = COALESCE($5, reviews.rating), text = COALESCE(EXCLUDED.text, reviews.text), updated_at = now() RETURNING *`, [no, userId, r || 5, t, r || null]);
  return x.rows[0];
}
async function reviews({ days = 30, low }) {
  if (!on()) return { list: [], avg: 0, count: 0 };
  const a = [Math.min(400, Math.max(1, +days || 30))];
  const r = await db().query(`SELECT r.*, c.first_name, c.last_name, c.username, c.phone FROM reviews r LEFT JOIN customers c USING (telegram_id)
    WHERE r.updated_at > now() - ($1 || ' days')::interval ${low ? 'AND r.rating <= 3' : ''} ORDER BY r.updated_at DESC LIMIT 300`, a);
  const s = await db().query(`SELECT COALESCE(avg(rating),0)::float AS avg, count(*)::int AS n FROM reviews WHERE updated_at > now() - ($1 || ' days')::interval`, a);
  return { avg: +(+s.rows[0].avg).toFixed(2), count: s.rows[0].n,
    list: r.rows.map((x) => ({ id: x.id, no: x.order_no, rating: x.rating, text: x.text, at: x.updated_at, name: [x.first_name, x.last_name].filter(Boolean).join(' '), username: x.username, phone: x.phone, chatId: String(x.telegram_id) })) };
}

/* ---------- mijoz kabineti ---------- */
async function me(id) {
  if (!on()) return null;
  const c = await customer(id);
  const o = await db().query('SELECT o.*, r.rating, r.text AS review FROM orders o LEFT JOIN reviews r ON r.order_no = o.no WHERE o.telegram_id = $1 ORDER BY o.no DESC LIMIT 30', [id]);
  const l = await db().query('SELECT amount, reason, order_no, created_at FROM cashback_log WHERE telegram_id = $1 ORDER BY id DESC LIMIT 30', [id]);
  return { customer: pubCustomer(c), pct: await pct(),
    orders: o.rows.map((x) => ({ no: x.no, status: x.status, stage: x.stage, total: x.total, used: x.cashback_used, earned: x.cashback_earned, at: x.created_at, lines: (x.view.lines || []).map((y) => y.txt), rating: x.rating, review: x.review, canReview: x.status === 'ok' && !!x.delivered_at })),
    cashbackLog: l.rows.map((x) => ({ amount: x.amount, reason: x.reason, no: x.order_no, at: x.created_at })) };
}

/* ---------- hisobot ---------- */
async function report(from, to) {
  if (!on()) return null;
  const a = [from, to], rng = `created_at >= ($1::date - interval '5 hours') AT TIME ZONE 'UTC' AND created_at < ($2::date + 1 - interval '5 hours') AT TIME ZONE 'UTC'`;
  const o = (await db().query(`SELECT count(*)::int AS all,
      count(*) FILTER (WHERE status = 'ok')::int AS ok, count(*) FILTER (WHERE status = 'cancel')::int AS cancel, count(*) FILTER (WHERE status = 'new')::int AS waiting,
      count(*) FILTER (WHERE delivered_at IS NOT NULL)::int AS delivered,
      COALESCE(sum(total - cashback_used) FILTER (WHERE status = 'ok'),0)::bigint AS revenue,
      COALESCE(sum(cashback_used) FILTER (WHERE status = 'ok'),0)::bigint AS cb_used, COALESCE(sum(cashback_earned),0)::bigint AS cb_earned,
      COALESCE(avg(EXTRACT(EPOCH FROM decided_at - created_at)) FILTER (WHERE decided_at IS NOT NULL),0)::float AS answer_sec
    FROM orders WHERE ${rng}`, a)).rows[0];
  const items = (await db().query(`SELECT view->'lines' AS lines FROM orders WHERE status = 'ok' AND ${rng}`, a)).rows;
  const top = new Map();
  for (const x of items) for (const l of x.lines || []) { const m = /^(?:[\d,.]+ kg|\d+ ×) (.+)$/.exec(l.txt || ''); const k = m ? m[1] : l.txt; const t = top.get(k) || { name: k, n: 0, sum: 0 }; t.n += 1; t.sum += l.sum || 0; top.set(k, t); }
  const days = Math.round((new Date(to) - new Date(from)) / 864e5) + 1;
  const b = (await db().query(`SELECT count(*)::int AS n, COALESCE(sum(guests),0)::int AS g, count(*) FILTER (WHERE source='manual')::int AS manual FROM bron WHERE status = 'active' AND date BETWEEN $1 AND $2`, a)).rows[0];
  const nc = (await db().query(`SELECT count(*)::int AS n FROM customers WHERE ${rng}`, a)).rows[0];
  const rv = (await db().query(`SELECT COALESCE(avg(rating),0)::float AS avg, count(*)::int AS n FROM reviews WHERE ${rng.replace(/created_at/g, 'updated_at')}`, a)).rows[0];
  return { from, to, days, orders: { ...o, revenue: +o.revenue, cb_used: +o.cb_used, cb_earned: +o.cb_earned, avg: o.ok ? Math.round(+o.revenue / o.ok) : 0, answerMin: +(o.answer_sec / 60).toFixed(1) },
    top: [...top.values()].sort((x, y) => y.sum - x.sum).slice(0, 8),
    bron: { count: b.n, guests: b.g, manual: b.manual, slots: days * 60, occupancy: Math.round((b.n / (days * 60)) * 100) },
    newCustomers: nc.n, reviews: { avg: +(+rv.avg).toFixed(2), count: rv.n } };
}

module.exports = { use, init, on, settings, pct, setSetting, touch, setPhone, customer, pubCustomer, nextNo, createOrder, decide, setStage, saveMsgs, deliver, openOrders, pubOrder, history, customers, adjustCashback, addReview, reviews, me, report };
