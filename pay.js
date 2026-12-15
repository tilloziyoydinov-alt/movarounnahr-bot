/* Onlayn to'lov: Payme va Click.
   Sozlamalar (faqat Render → Environment, kodga yozilmaydi):
     PAYME_ID      — Payme kassa ID si (Payme Business → kassa → Developers)
     PAYME_KEY     — kassa kaliti (ishlab turgan kalit; sinovda — test kaliti)
     PAYME_TEST=1  — Payme sinov muhiti (checkout.test.paycom.uz)
     CLICK_SERVICE_ID, CLICK_MERCHANT_ID, CLICK_SECRET — Click merchant kabinetidan
     PAY_DEMO=1    — sinov rejimi: haqiqiy pul yechilmaydi, "to'landi" tugmasi bilan sinab ko'riladi.
                     Payme ham, Click ham ulanmagan bo'lsa, o'zi yoqiladi.
   Payme va Click choyxona serveridagi quyidagi manzillarga so'rov yuboradi:
     Payme Merchant API → <sayt>/api/pay/payme
     Click Prepare      → <sayt>/api/pay/click/prepare
     Click Complete     → <sayt>/api/pay/click/complete */
'use strict';
const crypto = require('crypto');

const env = (k) => String(process.env[k] ?? '').trim();
const PAYME = { id: env('PAYME_ID'), key: env('PAYME_KEY'), test: env('PAYME_TEST') === '1' };
const CLICK = { service: env('CLICK_SERVICE_ID'), merchant: env('CLICK_MERCHANT_ID'), secret: env('CLICK_SECRET') };
const hasPayme = !!(PAYME.id && PAYME.key);
const hasClick = !!(CLICK.service && CLICK.merchant && CLICK.secret);
const DEMO = env('PAY_DEMO') === '1' || (!hasPayme && !hasClick);
const PAYME_CHECKOUT = PAYME.test ? 'https://checkout.test.paycom.uz' : 'https://checkout.paycom.uz';
const PAYME_API = env('PAYME_API_OVERRIDE') || PAYME_CHECKOUT + '/api';
const TIMEOUT = 43200000; // Payme: 12 soat

let pool = null;
async function init(p) {
  if (!p) return false;
  await p.query(`
    CREATE TABLE IF NOT EXISTS payme_tx (
      id TEXT PRIMARY KEY, order_no INTEGER NOT NULL, amount BIGINT NOT NULL,
      state SMALLINT NOT NULL, reason SMALLINT,
      paycom_time BIGINT NOT NULL, create_time BIGINT NOT NULL, perform_time BIGINT NOT NULL DEFAULT 0, cancel_time BIGINT NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS payme_tx_order ON payme_tx (order_no);
    CREATE INDEX IF NOT EXISTS payme_tx_time ON payme_tx (paycom_time);
    CREATE TABLE IF NOT EXISTS click_tx (
      click_trans_id BIGINT PRIMARY KEY, order_no INTEGER NOT NULL, amount NUMERIC NOT NULL,
      state SMALLINT NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  pool = p;
  return true;
}

/* mijozga qaysi to'lov usullari ko'rinadi */
function methods() {
  return {
    demo: DEMO,
    payme: hasPayme || DEMO,
    click: hasClick || DEMO,
    cardSave: hasPayme, // kartani ulash faqat Payme bilan (Subscribe API)
    test: PAYME.test,
  };
}

/* ---------- to'lov sahifasiga havola ---------- */
function paymeLink(no, sum, back) {
  const raw = `m=${PAYME.id};ac.order_id=${no};a=${Math.round(sum * 100)};l=uz${back ? ';c=' + back : ''}`;
  return `${PAYME_CHECKOUT}/${Buffer.from(raw).toString('base64')}`;
}
function clickLink(no, sum, back) {
  const q = new URLSearchParams({ service_id: CLICK.service, merchant_id: CLICK.merchant, amount: String(sum), transaction_param: String(no) });
  if (back) q.set('return_url', back);
  return `https://my.click.uz/services/pay?${q}`;
}

/* ============ PAYME MERCHANT API (Payme → bizning server) ============ */
const msg = (uz, ru, en) => ({ uz, ru, en: en || ru });
const E = {
  auth: { code: -32504, message: msg("Ruxsat yo'q", 'Недостаточно привилегий') },
  method: { code: -32601, message: msg('Metod topilmadi', 'Метод не найден') },
  parse: { code: -32700, message: msg("JSON xato", 'Ошибка парсинга') },
  amount: { code: -31001, message: msg("Summa noto'g'ri", 'Неверная сумма') },
  notFound: { code: -31003, message: msg('Tranzaksiya topilmadi', 'Транзакция не найдена') },
  cantCancel: { code: -31007, message: msg("Buyurtma yetkazilgan, bekor qilib bo'lmaydi", 'Заказ выполнен, отмена невозможна') },
  cantPerform: { code: -31008, message: msg("Amalni bajarib bo'lmaydi", 'Невозможно выполнить операцию') },
  order: { code: -31050, message: msg('Buyurtma topilmadi', 'Заказ не найден'), data: 'order_id' },
  orderBusy: { code: -31051, message: msg("Buyurtma to'lanmoqda yoki to'langan", 'Заказ уже оплачивается или оплачен'), data: 'order_id' },
};
class RpcError extends Error { constructor(e) { super(e.message.ru); this.rpc = e; } }

function paymeAuth(header) {
  if (!hasPayme || typeof header !== 'string' || !header.startsWith('Basic ')) return false;
  const want = Buffer.from('Paycom:' + PAYME.key).toString('base64');
  const got = header.slice(6).trim();
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

async function orderFor(params, getOrder) {
  const no = Math.round(+(params.account && params.account.order_id));
  const o = no ? await getOrder(no) : null;
  if (!o) throw new RpcError(E.order);
  return o;
}
const txOut = (t) => ({ create_time: +t.create_time, perform_time: +t.perform_time, cancel_time: +t.cancel_time, transaction: String(t.order_no) + '-' + t.id.slice(-6), state: t.state, reason: t.reason ?? null });

/* hooks: getOrder(no), onPaid(no) — buyurtma choyxonaga ketadi, onCancelUnpaid(no) */
async function paymeRpc(req, hooks) {
  const { method, params = {} } = req || {};
  const now = Date.now();
  if (method === 'CheckPerformTransaction') {
    const o = await orderFor(params, hooks.getOrder);
    if (o.status !== 'unpaid' || o.pay_status !== 'unpaid') throw new RpcError(E.orderBusy);
    if (Math.round(+params.amount) !== o.total * 100) throw new RpcError(E.amount);
    return { allow: true };
  }
  if (method === 'CreateTransaction') {
    const ex = (await pool.query('SELECT * FROM payme_tx WHERE id = $1', [String(params.id)])).rows[0];
    if (ex) {
      if (ex.state !== 1) throw new RpcError(E.cantPerform);
      if (now - +ex.create_time > TIMEOUT) {
        await pool.query('UPDATE payme_tx SET state = -1, reason = 4, cancel_time = $2 WHERE id = $1', [ex.id, now]);
        throw new RpcError(E.cantPerform);
      }
      return { create_time: +ex.create_time, transaction: txOut(ex).transaction, state: 1 };
    }
    const o = await orderFor(params, hooks.getOrder);
    if (o.status !== 'unpaid' || o.pay_status !== 'unpaid') throw new RpcError(E.orderBusy);
    if (Math.round(+params.amount) !== o.total * 100) throw new RpcError(E.amount);
    const busy = (await pool.query('SELECT 1 FROM payme_tx WHERE order_no = $1 AND state IN (1,2)', [o.no])).rowCount;
    if (busy) throw new RpcError(E.orderBusy);
    const t = (await pool.query('INSERT INTO payme_tx (id, order_no, amount, state, paycom_time, create_time) VALUES ($1,$2,$3,1,$4,$5) RETURNING *',
      [String(params.id), o.no, Math.round(+params.amount), Math.round(+params.time) || now, now])).rows[0];
    return { create_time: +t.create_time, transaction: txOut(t).transaction, state: 1 };
  }
  if (method === 'PerformTransaction') {
    const t = (await pool.query('SELECT * FROM payme_tx WHERE id = $1', [String(params.id)])).rows[0];
    if (!t) throw new RpcError(E.notFound);
    if (t.state === 2) return { transaction: txOut(t).transaction, perform_time: +t.perform_time, state: 2 };
    if (t.state !== 1) throw new RpcError(E.cantPerform);
    if (now - +t.create_time > TIMEOUT) {
      await pool.query('UPDATE payme_tx SET state = -1, reason = 4, cancel_time = $2 WHERE id = $1', [t.id, now]);
      throw new RpcError(E.cantPerform);
    }
    const o = await hooks.getOrder(t.order_no);
    if (!o || o.status !== 'unpaid' || o.pay_status !== 'unpaid') { // mijoz bekor qilgan yoki muddati o'tgan
      await pool.query('UPDATE payme_tx SET state = -1, reason = 3, cancel_time = $2 WHERE id = $1', [t.id, now]);
      throw new RpcError(E.cantPerform);
    }
    const u = (await pool.query('UPDATE payme_tx SET state = 2, perform_time = $2 WHERE id = $1 AND state = 1 RETURNING *', [t.id, now])).rows[0];
    await hooks.onPaid(t.order_no, 'payme');
    return { transaction: txOut(u).transaction, perform_time: +u.perform_time, state: 2 };
  }
  if (method === 'CancelTransaction') {
    const t = (await pool.query('SELECT * FROM payme_tx WHERE id = $1', [String(params.id)])).rows[0];
    if (!t) throw new RpcError(E.notFound);
    const reason = Math.round(+params.reason) || null;
    if (t.state === 1) {
      const u = (await pool.query('UPDATE payme_tx SET state = -1, reason = $2, cancel_time = $3 WHERE id = $1 RETURNING *', [t.id, reason, now])).rows[0];
      await hooks.onCancelUnpaid(t.order_no);
      return { transaction: txOut(u).transaction, cancel_time: +u.cancel_time, state: -1 };
    }
    if (t.state === 2) {
      const o = await hooks.getOrder(t.order_no);
      if (o && o.stage === 'd') throw new RpcError(E.cantCancel);
      const u = (await pool.query('UPDATE payme_tx SET state = -2, reason = $2, cancel_time = $3 WHERE id = $1 RETURNING *', [t.id, reason, now])).rows[0];
      await hooks.onRefund(t.order_no);
      return { transaction: txOut(u).transaction, cancel_time: +u.cancel_time, state: -2 };
    }
    return { transaction: txOut(t).transaction, cancel_time: +t.cancel_time, state: t.state };
  }
  if (method === 'CheckTransaction') {
    const t = (await pool.query('SELECT * FROM payme_tx WHERE id = $1', [String(params.id)])).rows[0];
    if (!t) throw new RpcError(E.notFound);
    return txOut(t);
  }
  if (method === 'GetStatement') {
    const r = await pool.query('SELECT * FROM payme_tx WHERE paycom_time BETWEEN $1 AND $2 ORDER BY paycom_time', [Math.round(+params.from) || 0, Math.round(+params.to) || 0]);
    return { transactions: r.rows.map((t) => ({ id: t.id, time: +t.paycom_time, amount: +t.amount, account: { order_id: String(t.order_no) }, ...txOut(t) })) };
  }
  throw new RpcError(E.method);
}
async function paymeHandle(body, authHeader, hooks) {
  let req; try { req = JSON.parse(body); } catch { return { error: E.parse, id: null }; }
  const id = req && req.id !== undefined ? req.id : null;
  if (!paymeAuth(authHeader)) return { error: E.auth, id };
  try { return { result: await paymeRpc(req, hooks), id }; }
  catch (e) { if (e.rpc) return { error: e.rpc, id }; throw e; }
}

/* ============ CLICK SHOP API (Click → bizning server) ============ */
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
function clickSignOk(f, complete) {
  if (!hasClick) return false;
  const s = md5(`${f.click_trans_id}${f.service_id}${CLICK.secret}${f.merchant_trans_id}${complete ? f.merchant_prepare_id : ''}${f.amount}${f.action}${f.sign_time}`);
  const got = String(f.sign_string || '');
  return got.length === s.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(s));
}
async function clickHandle(f, complete, hooks) {
  const base = { click_trans_id: f.click_trans_id, merchant_trans_id: f.merchant_trans_id };
  const err = (code, note) => ({ ...base, error: code, error_note: note });
  if (!clickSignOk(f, complete)) return err(-1, 'SIGN CHECK FAILED!');
  if (String(f.action) !== (complete ? '1' : '0')) return err(-3, 'Action not found');
  const o = await hooks.getOrder(Math.round(+f.merchant_trans_id));
  if (!o) return err(-5, 'Order does not exist');
  if (Math.abs(+f.amount - o.total) > 0.01) return err(-2, 'Incorrect parameter amount');
  const id = Math.round(+f.click_trans_id);
  if (!complete) {
    if (o.pay_status === 'paid') return err(-4, 'Already paid');
    if (o.status !== 'unpaid') return err(-9, 'Transaction cancelled');
    await pool.query('INSERT INTO click_tx (click_trans_id, order_no, amount) VALUES ($1,$2,$3) ON CONFLICT (click_trans_id) DO NOTHING', [id, o.no, o.total]);
    return { ...base, merchant_prepare_id: id, error: 0, error_note: 'Success' };
  }
  const t = (await pool.query('SELECT * FROM click_tx WHERE click_trans_id = $1', [id])).rows[0];
  if (!t || String(f.merchant_prepare_id) !== String(id)) return err(-6, 'Transaction does not exist');
  if (t.state === 1) return { ...base, merchant_confirm_id: id, error: 0, error_note: 'Success' };
  if (t.state === -1) return err(-9, 'Transaction cancelled');
  if (+f.error < 0) {
    await pool.query('UPDATE click_tx SET state = -1 WHERE click_trans_id = $1', [id]);
    await hooks.onCancelUnpaid(o.no);
    return err(-9, 'Transaction cancelled');
  }
  if (o.pay_status === 'paid') return err(-4, 'Already paid');
  if (o.status !== 'unpaid') return err(-9, 'Transaction cancelled');
  await pool.query('UPDATE click_tx SET state = 1 WHERE click_trans_id = $1', [id]);
  await hooks.onPaid(o.no, 'click');
  return { ...base, merchant_confirm_id: id, error: 0, error_note: 'Success' };
}

/* ============ PAYME SUBSCRIBE API: karta ulash va ulangan karta bilan to'lash ============ */
async function subscribe(method, params, back) {
  const r = await fetch(PAYME_API, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth': back ? `${PAYME.id}:${PAYME.key}` : PAYME.id }, body: JSON.stringify({ id: Date.now(), method, params }) });
  const j = await r.json().catch(() => ({}));
  if (j.error) { const m = j.error.message; const e = new Error((m && (m.uz || m.ru)) || String(m || 'Payme xatosi')); e.payme = j.error.code; throw e; }
  if (!j.result) throw new Error('Payme javob bermadi');
  return j.result;
}
async function cardCreate(number, expire) {
  const num = String(number || '').replace(/\D/g, ''), exp = String(expire || '').replace(/\D/g, '');
  if (num.length !== 16) throw new Error('Karta raqami 16 ta raqam bo\'lishi kerak');
  if (exp.length !== 4) throw new Error('Amal qilish muddatini OO/YY ko\'rinishida yozing');
  const r = await subscribe('cards.create', { card: { number: num, expire: exp }, save: true }, false);
  const code = await subscribe('cards.get_verify_code', { token: r.card.token }, false);
  return { token: r.card.token, phone: code.phone, wait: code.wait };
}
async function cardVerify(token, code) {
  const r = await subscribe('cards.verify', { token, code: String(code || '').replace(/\D/g, '') }, false);
  const c = await subscribe('cards.check', { token: r.card.token || token }, true);
  if (!c.card || !c.card.verify) throw new Error('Karta tasdiqlanmadi');
  if (!c.card.recurrent) throw new Error('Bu karta bilan avtomatik to\'lab bo\'lmaydi. Boshqa karta tanlang');
  return { token: r.card.token || token, number: c.card.number, expire: c.card.expire };
}
async function cardRemove(token) { try { await subscribe('cards.remove', { token }, true); } catch { /* */ } }
async function chargeCard(token, no, sum) {
  const rc = await subscribe('receipts.create', { amount: Math.round(sum * 100), account: { order_id: String(no) }, description: `Movarounnahr buyurtma №${no}` }, true);
  const id = rc.receipt._id;
  try {
    const p = await subscribe('receipts.pay', { id, token }, true);
    if (p.receipt && p.receipt.state === 4) return true;
    throw new Error('To\'lov o\'tmadi');
  } catch (e) { subscribe('receipts.cancel', { id }, true).catch(() => {}); throw e; }
}

module.exports = { init, methods, paymeLink, clickLink, paymeHandle, clickHandle, cardCreate, cardVerify, cardRemove, chargeCard, hasPayme, hasClick, DEMO };
