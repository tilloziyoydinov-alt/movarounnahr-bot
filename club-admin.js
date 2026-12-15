/* Yagona admin panel uchun ma'lumotlar: club.js jadvallaridan o'qiydi (customers, orders, cashback_tx, reviews).
   Jadvallarni o'zi yaratmaydi — club.js yaratadi. */
let pool = null;
const use = (p) => { pool = p; };
const on = () => !!pool;
const rng = (a, b) => `created_at >= ($${a}::date - interval '5 hours') AT TIME ZONE 'UTC' AND created_at < ($${b}::date + 1 - interval '5 hours') AT TIME ZONE 'UTC'`;
const name = (c) => [c.first_name, c.last_name].filter(Boolean).join(' ');

const pubOrder = (o) => {
  const f = o.form || {};
  return { no: o.no, chatId: String(o.telegram_id), status: o.status, stage: o.stage || '', by: '', sub: o.sub, fee: o.fee, total: o.total, used: o.cb_used, earned: o.cb_earned,
    at: new Date(o.created_at).getTime(), name: f.name || '', phone: f.phone || '', addr: f.addr || '', time: f.time || '', pay: f.pay || '', note: f.note || '', user: f.user || '', lines: o.lines || [] };
};

/* qayta ishga tushganda: hali tugamagan buyurtmalar */
async function openOrders() {
  if (!on()) return [];
  const r = await pool.query(`SELECT * FROM orders WHERE created_at > now() - interval '2 days' AND (status = 'new' OR (status = 'ok' AND COALESCE(stage, '') <> 'd')) ORDER BY no`);
  return r.rows;
}

async function history({ from, to, status, q }) {
  if (!on()) return [];
  const w = [rng(1, 2)], a = [from, to];
  if (status === 'new' || status === 'ok' || status === 'cancel') { a.push(status); w.push(`status = $${a.length}`); }
  if (status === 'done') w.push("stage = 'd'");
  if (q) { a.push('%' + String(q).slice(0, 40) + '%'); w.push(`(no::text ILIKE $${a.length} OR form->>'name' ILIKE $${a.length} OR form->>'phone' ILIKE $${a.length})`); }
  const r = await pool.query(`SELECT * FROM orders WHERE ${w.join(' AND ')} ORDER BY no DESC LIMIT 300`, a);
  return r.rows.map(pubOrder);
}

async function customers({ q, sort }) {
  if (!on()) return { list: [], total: 0, withPhone: 0, cashbackTotal: 0 };
  const a = []; let w = '';
  if (q) { a.push('%' + String(q).slice(0, 40) + '%'); w = 'WHERE first_name ILIKE $1 OR last_name ILIKE $1 OR username ILIKE $1 OR phone ILIKE $1 OR telegram_id::text ILIKE $1'; }
  const ord = sort === 'spent' ? 'spent DESC' : sort === 'cashback' ? 'cashback DESC' : sort === 'new' ? 'created_at DESC' : 'last_seen DESC';
  const [r, t] = await Promise.all([
    pool.query(`SELECT * FROM customers ${w} ORDER BY ${ord} LIMIT 300`, a),
    pool.query('SELECT count(*)::int AS n, count(phone)::int AS p, COALESCE(sum(cashback),0)::bigint AS cb FROM customers'),
  ]);
  return { total: t.rows[0].n, withPhone: t.rows[0].p, cashbackTotal: +t.rows[0].cb,
    list: r.rows.map((c) => ({ id: String(c.telegram_id), name: name(c), username: c.username, phone: c.phone, cashback: c.cashback, orders: c.orders, spent: +c.spent, since: c.created_at, lastSeen: c.last_seen })) };
}

/* kassada qo'lda: keshbekni ishlatish (−) yoki qo'shish (+) */
async function adjustCashback(id, amount) {
  const n = Math.round(+amount), tid = String(id || '').replace(/\D/g, '');
  if (!tid || !Number.isFinite(n) || !n || Math.abs(n) > 10000000) throw new Error("Summa noto'g'ri");
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await c.query('SELECT cashback FROM customers WHERE telegram_id = $1 FOR UPDATE', [tid]);
    if (!r.rows[0]) throw new Error('Mijoz topilmadi');
    if (r.rows[0].cashback + n < 0) throw new Error(`Balansda faqat ${r.rows[0].cashback} so'm bor`);
    const u = await c.query('UPDATE customers SET cashback = cashback + $2 WHERE telegram_id = $1 RETURNING cashback', [tid, n]);
    await c.query('INSERT INTO cashback_tx (telegram_id, order_no, amount, kind) VALUES ($1, NULL, $2, $3)', [tid, n, n < 0 ? 'kassa' : 'admin']);
    await c.query('COMMIT');
    return u.rows[0].cashback;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
}

async function reviews({ days = 90, low }) {
  if (!on()) return { list: [], avg: 0, count: 0 };
  const a = [String(Math.min(400, Math.max(1, Math.round(+days) || 90)))];
  const [r, s] = await Promise.all([
    pool.query(`SELECT r.*, c.first_name, c.last_name, c.username, c.phone FROM reviews r LEFT JOIN customers c USING (telegram_id)
      WHERE r.created_at > now() - ($1 || ' days')::interval ${low ? 'AND r.rating <= 3' : ''} ORDER BY r.id DESC LIMIT 300`, a),
    pool.query(`SELECT COALESCE(avg(rating),0)::float AS avg, count(*)::int AS n FROM reviews WHERE created_at > now() - ($1 || ' days')::interval`, a),
  ]);
  return { avg: +(+s.rows[0].avg).toFixed(2), count: s.rows[0].n,
    list: r.rows.map((x) => ({ id: x.id, no: x.order_no, rating: x.rating, text: x.text, hidden: x.hidden, at: x.created_at, name: name(x) || x.name || '', username: x.username, phone: x.phone, chatId: String(x.telegram_id) })) };
}
async function setReviewHidden(id, hidden) {
  const r = await pool.query('UPDATE reviews SET hidden = $2 WHERE id = $1', [Math.round(+id) || 0, !!hidden]);
  if (!r.rowCount) throw new Error('Sharh topilmadi');
}

async function report(from, to) {
  if (!on()) throw new Error("Baza ulanmagan");
  const a = [from, to];
  const o = (await pool.query(`SELECT count(*)::int AS all,
      count(*) FILTER (WHERE status = 'ok')::int AS ok, count(*) FILTER (WHERE status = 'cancel')::int AS cancel, count(*) FILTER (WHERE status = 'new')::int AS waiting,
      count(*) FILTER (WHERE stage = 'd')::int AS delivered,
      COALESCE(sum(total) FILTER (WHERE status = 'ok'),0)::bigint AS revenue,
      COALESCE(sum(cb_used) FILTER (WHERE status = 'ok'),0)::bigint AS cb_used, COALESCE(sum(cb_earned),0)::bigint AS cb_earned
    FROM orders WHERE ${rng(1, 2)}`, a)).rows[0];
  const items = (await pool.query(`SELECT lines FROM orders WHERE status = 'ok' AND ${rng(1, 2)}`, a)).rows;
  const top = new Map();
  for (const x of items) for (const l of x.lines || []) { const m = /^(?:[\d,.]+ ?kg|\d+ ?g|\d+ ×) (.+)$/.exec(l.txt || ''); const k = m ? m[1] : l.txt; const t = top.get(k) || { name: k, n: 0, sum: 0 }; t.n += 1; t.sum += l.sum || 0; top.set(k, t); }
  const days = Math.round((new Date(to) - new Date(from)) / 864e5) + 1;
  const b = (await pool.query(`SELECT count(*)::int AS n, COALESCE(sum(guests),0)::int AS g, count(*) FILTER (WHERE source='manual')::int AS manual FROM bron WHERE status = 'active' AND date BETWEEN $1 AND $2`, a)).rows[0];
  const nc = (await pool.query(`SELECT count(*)::int AS n FROM customers WHERE ${rng(1, 2)}`, a)).rows[0];
  const rv = (await pool.query(`SELECT COALESCE(avg(rating),0)::float AS avg, count(*)::int AS n FROM reviews WHERE ${rng(1, 2)}`, a)).rows[0];
  return { from, to, days, orders: { ...o, revenue: +o.revenue, cb_used: +o.cb_used, cb_earned: +o.cb_earned, avg: o.ok ? Math.round(+o.revenue / o.ok) : 0, answerMin: 0 },
    top: [...top.values()].sort((x, y) => y.sum - x.sum).slice(0, 8),
    bron: { count: b.n, guests: b.g, manual: b.manual, slots: days * 60, occupancy: Math.round((b.n / (days * 60)) * 100) },
    newCustomers: nc.n, reviews: { avg: +(+rv.avg).toFixed(2), count: rv.n } };
}

module.exports = { use, on, pubOrder, openOrders, history, customers, adjustCashback, reviews, setReviewHidden, report };
