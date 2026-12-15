/* Joy band qilish (bron) — PostgreSQL bilan.
   Asosiy qoida: bitta xona + kun + vaqt (kunduzi / kechqurun) uchun faqat BITTA faol bron.
   Buni bazaning o'zi kafolatlaydi (unique index), shuning uchun ikki kishi bir soniyada
   bossa ham faqat bittasi oladi. Bekor qilingan bron joyni bo'shatadi. */
'use strict';
const TZ_MIN = 300; // O'zbekiston / Jañaözen: UTC+5
const DAYS_AHEAD = 60;
const MAX_ACTIVE_PER_USER = 3;
const SLOTS = ['day', 'evening'];            // mehmon botdan tanlaydi
const MANUAL_SLOTS = ['now', 'hours'];        // faqat admin paneldan: "Hozir band" va "2–3 soatga"
/* Vaqt oraliqlari — kun boshidan daqiqalarda (1080 = 18:00, 1440 = 24:00, 1800 = ertasi 06:00) */
const WIN = { day: [0, 1080], evening: [1080, 1800] };
const TYPES = {
  small: { name: 'Kichik xona', min: 1, max: 6, label: '5–6 kishi' },
  medium: { name: "O'rta xona", min: 1, max: 18, label: '15–18 kishi' },
  large: { name: 'Katta xona', min: 1, max: 80, label: '20+ kishi' },
};
const roomType = (n) => (n <= 10 ? 'small' : n <= 20 ? 'medium' : 'large');
const ROOMS = Array.from({ length: 30 }, (_, i) => ({ number: i + 1, type: roomType(i + 1) }));

class BronError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

let pool = null;
function cleanUrl(u) {
  let s = String(u || '').trim().replace(/^psql\s+/, '').replace(/^['"]|['"]$/g, '');
  try { const x = new URL(s); x.searchParams.delete('sslmode'); x.searchParams.delete('channel_binding'); s = x.toString(); } catch { /* */ }
  return s;
}
function enabled() { return !!pool; }

async function init(databaseUrl) {
  if (!databaseUrl) return false;
  const { Pool, types } = require('pg');
  types.setTypeParser(1082, (v) => v); // DATE -> 'YYYY-MM-DD'
  const url = cleanUrl(databaseUrl);
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || /host=\//.test(url);
  const pl = new Pool({ connectionString: url, ssl: local || process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false }, max: 5, idleTimeoutMillis: 30000 });
  pl.on('error', () => {});
  try { await pl.query(`
    CREATE TABLE IF NOT EXISTS bron (
      id           SERIAL PRIMARY KEY,
      room         INTEGER NOT NULL CHECK (room BETWEEN 1 AND 30),
      date         DATE NOT NULL,
      slot         TEXT NOT NULL CHECK (slot IN ('day','evening')),
      status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
      source       TEXT NOT NULL DEFAULT 'miniapp' CHECK (source IN ('miniapp','manual')),
      guests       INTEGER NOT NULL CHECK (guests BETWEEN 1 AND 200),
      serving      BOOLEAN NOT NULL DEFAULT FALSE,
      name         TEXT,
      phone        TEXT,
      username     TEXT,
      note         TEXT,
      telegram_id  BIGINT,
      created_by   TEXT,
      created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
      cancelled_at TIMESTAMPTZ,
      cancel_by    TEXT
    );
    CREATE INDEX IF NOT EXISTS bron_date_idx ON bron (date);
    CREATE INDEX IF NOT EXISTS bron_tg_idx ON bron (telegram_id);
    CREATE TABLE IF NOT EXISTS bron_closed (room INTEGER PRIMARY KEY);
    ALTER TABLE bron ADD COLUMN IF NOT EXISTS start_min INTEGER;
    ALTER TABLE bron ADD COLUMN IF NOT EXISTS end_min INTEGER;
    ALTER TABLE bron DROP CONSTRAINT IF EXISTS bron_slot_check, DROP CONSTRAINT IF EXISTS bron_slot_check2;
    ALTER TABLE bron ADD CONSTRAINT bron_slot_check2 CHECK (slot IN ('day','evening','now','hours'));
    ALTER TABLE bron DROP CONSTRAINT IF EXISTS bron_status_check, DROP CONSTRAINT IF EXISTS bron_status_check2;
    ALTER TABLE bron ADD CONSTRAINT bron_status_check2 CHECK (status IN ('active','cancelled','done'));
    DROP INDEX IF EXISTS bron_one_active_per_slot;
    CREATE UNIQUE INDEX IF NOT EXISTS bron_one_daypart ON bron (room, date, slot) WHERE status = 'active' AND slot IN ('day','evening');
  `); } catch (e) { await pl.end().catch(() => {}); throw e; }
  pool = pl;
  return true;
}
async function ping() { if (!pool) return "DATABASE_URL yo'q"; try { await pool.query('SELECT 1'); return 'ok'; } catch (e) { return 'xato: ' + e.message.slice(0, 80); } }
function need() { if (!pool) throw new BronError(503, 'Bron vaqtincha ishlamayapti. Choyxonaga qo\'ng\'iroq qiling.'); }

/* ---------- vaqt ---------- */
const nowLocal = () => new Date(Date.now() + TZ_MIN * 60000);
const today = () => nowLocal().toISOString().slice(0, 10);
function addDays(d, n) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
function validDate(s) { if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false; const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; }
function slotOpen(date, slot) { const t = today(); if (date < t) return false; if (date > t) return true; return slot === 'evening' || nowLocal().getUTCHours() < 18; }
function assertDate(d) { if (!validDate(d)) throw new BronError(400, "Sana noto'g'ri"); }
const nowMin = () => { const n = nowLocal(); return n.getUTCHours() * 60 + n.getUTCMinutes(); };
const span = (b) => (WIN[b.slot] ? WIN[b.slot] : [b.start_min, b.end_min]);
const overlap = (a, b) => a[0] < b[1] && b[0] < a[1];
const hhmm = (m) => { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const spanText = (b) => { const [a, z] = span(b); return b.slot === 'day' ? '18:00 gacha' : b.slot === 'evening' ? '18:00 dan keyin' : hhmm(a) + '–' + hhmm(z); };

const row = (b) => ({ id: b.id, room: b.room, type: roomType(b.room), date: b.date, slot: b.slot, status: b.status, source: b.source, guests: b.guests, serving: b.serving,
  start: span(b)[0], end: span(b)[1], time: spanText(b),
  name: b.name, phone: b.phone, username: b.username, note: b.note, telegramId: b.telegram_id ? String(b.telegram_id) : null, createdAt: b.created_at });
const pub = (b) => ({ id: b.id, room: b.room, type: roomType(b.room), date: b.date, slot: b.slot, status: b.status, guests: b.guests, serving: b.serving });

/* Mehmon uchun: qaysi xona bo'sh (ism-telefon ko'rinmaydi) */
async function availability(date) {
  need(); assertDate(date);
  const [busy, closed] = await Promise.all([
    pool.query("SELECT room, slot, start_min, end_min FROM bron WHERE date = $1 AND status = 'active'", [date]),
    pool.query('SELECT room FROM bron_closed'),
  ]);
  const c = new Set(closed.rows.map((r) => r.room));
  const isBusy = (room, slot) => c.has(room) || busy.rows.some((x) => x.room === room && overlap(span(x), WIN[slot]));
  return {
    date, today: today(), open: { day: slotOpen(date, 'day'), evening: slotOpen(date, 'evening') },
    rooms: ROOMS.map((r) => ({ ...r, day: isBusy(r.number, 'day') ? 'busy' : 'free', evening: isBusy(r.number, 'evening') ? 'busy' : 'free' })),
  };
}

/* Admin uchun: to'liq jadval */
async function schedule(date) {
  need(); assertDate(date);
  const [rows, closed] = await Promise.all([
    pool.query("SELECT * FROM bron WHERE date = $1 AND status = 'active' ORDER BY id", [date]),
    pool.query('SELECT room FROM bron_closed'),
  ]);
  const by = new Map(rows.rows.filter((b) => WIN[b.slot]).map((b) => [b.room + ':' + b.slot, row(b)]));
  const c = new Set(closed.rows.map((r) => r.room));
  const all = rows.rows.map(row);
  return { date, today: today(), now: date === today() ? nowMin() : null, rooms: ROOMS.map((r) => ({ ...r, closed: c.has(r.number), day: by.get(r.number + ':day') || null, evening: by.get(r.number + ':evening') || null, items: all.filter((x) => x.room === r.number).sort((a, b) => a.start - b.start) })) };
}

/* Admin grafigi: bir necha kun birdaniga (Family Dent grafigi kabi) */
async function scheduleRange(from, days) {
  need(); assertDate(from);
  days = Math.min(14, Math.max(1, Math.round(+days) || 7));
  const to = addDays(from, days - 1);
  const [rows, closed] = await Promise.all([
    pool.query("SELECT * FROM bron WHERE date BETWEEN $1 AND $2 AND status = 'active' AND slot IN ('day','evening') ORDER BY date, room, slot", [from, to]),
    pool.query('SELECT room FROM bron_closed'),
  ]);
  return { from, to, today: today(), days: Array.from({ length: days }, (_, i) => addDays(from, i)), rooms: ROOMS, closed: closed.rows.map((r) => r.room), items: rows.rows.map(row) };
}

function cleanText(v, n) { const s = String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); return s || null; }

async function create(input, { source = 'miniapp', user = null, admin = null } = {}) {
  need();
  const room = Math.round(+input.room), date = input.date, slot = input.slot, guests = Math.round(+input.guests);
  if (!Number.isInteger(room) || room < 1 || room > 30) throw new BronError(404, 'Xona topilmadi');
  assertDate(date);
  if (!SLOTS.includes(slot) && !(source === 'manual' && MANUAL_SLOTS.includes(slot))) throw new BronError(400, "Vaqt noto'g'ri");
  let start = null, end = null;
  if (slot === 'now') {
    if (date !== today()) throw new BronError(400, '«Hozir band» faqat bugun uchun');
    const n = nowMin(); start = n; end = n < WIN.day[1] ? WIN.day[1] : WIN.evening[1];
  } else if (slot === 'hours') {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(input.start || ''));
    if (!m) throw new BronError(400, 'Boshlanish vaqtini tanlang');
    start = +m[1] * 60 + +m[2]; if (start < 360) start += 1440; // 00:00–05:59 — tun, kechki vaqt davomi
    const dur = Math.round(+input.duration);
    if (!(dur >= 30 && dur <= 480)) throw new BronError(400, 'Davomiylik 30 daqiqadan 8 soatgacha');
    end = Math.min(start + dur, WIN.evening[1]);
    if (date === today() && end <= nowMin()) throw new BronError(400, "Bu vaqt o'tib ketgan");
    if (date < today()) throw new BronError(400, "Bu kun o'tib ketgan");
  }
  const want = start !== null ? [start, end] : WIN[slot];
  if (!Number.isInteger(guests) || guests < 1 || guests > 200) throw new BronError(400, 'Necha kishi ekanini yozing');
  const t = TYPES[roomType(room)];
  if (source === 'miniapp') {
    if (!slotOpen(date, slot)) throw new BronError(400, "Bu vaqt o'tib ketgan");
    if (date > addDays(today(), DAYS_AHEAD)) throw new BronError(400, `Faqat ${DAYS_AHEAD} kun oldinga bron qilish mumkin`);
    if (guests > t.max) throw new BronError(400, `${room}-xona ${t.label}lik. Kattaroq xona tanlang`);
    const closed = await pool.query('SELECT 1 FROM bron_closed WHERE room = $1', [room]);
    if (closed.rowCount) throw new BronError(409, 'Bu xona hozir yopiq');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const dayNo = Math.floor(new Date(date + 'T00:00:00Z').getTime() / 86400000);
    await client.query('SELECT pg_advisory_xact_lock($1)', [room * 100000 + (dayNo % 100000)]);
    const cur = (await client.query("SELECT * FROM bron WHERE room = $1 AND date = $2 AND status = 'active'", [room, date])).rows;
    const clash = cur.find((x) => overlap(span(x), want));
    if (clash) throw new BronError(409, source === 'manual' ? `${room}-xona bu vaqtda band: ${spanText(clash)}${clash.name ? ' (' + clash.name + ')' : ''}` : 'Bu xona shu vaqtga band. Boshqa xonani tanlang');
    if (source === 'miniapp' && user) {
      const n = (await client.query("SELECT count(*)::int AS n FROM bron WHERE telegram_id = $1 AND status = 'active' AND date >= $2", [user.id, today()])).rows[0].n;
      if (n >= MAX_ACTIVE_PER_USER) throw new BronError(429, `Bir vaqtda ${MAX_ACTIVE_PER_USER} tadan ortiq faol bron qilib bo'lmaydi`);
    }
    const name = source === 'manual' ? cleanText(input.name, 60) : cleanText([user && user.first_name, user && user.last_name].filter(Boolean).join(' '), 60);
    const phone = cleanText(input.phone, 30);
    const ins = await client.query(
      `INSERT INTO bron (room, date, slot, source, guests, serving, name, phone, username, note, telegram_id, created_by, start_min, end_min)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [room, date, slot, source, guests, !!input.serving, name, phone, user && user.username ? String(user.username).slice(0, 40) : null, cleanText(input.note, 200), user ? user.id : null, admin ? String(admin).slice(0, 40) : null, start, end]
    );
    await client.query('COMMIT');
    return row(ins.rows[0]);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') throw new BronError(409, 'Bu xona shu vaqtga hozirgina band qilindi. Boshqa xonani tanlang');
    throw e;
  } finally { client.release(); }
}

/* Bekor qilish: mehmon faqat o'zinikini, admin istalganini */
async function cancel(id, { telegramId = null, admin = null } = {}) {
  need();
  const r = await pool.query(
    `UPDATE bron SET status = 'cancelled', cancelled_at = now(), cancel_by = $3
     WHERE id = $1 AND status = 'active' AND ($2::bigint IS NULL OR telegram_id = $2) RETURNING *`,
    [Math.round(+id) || 0, admin ? null : telegramId, admin ? 'admin:' + String(admin).slice(0, 40) : 'guest']
  );
  if (!r.rows[0]) throw new BronError(404, 'Faol bron topilmadi');
  return row(r.rows[0]);
}
/* "Hozir band" yoki soatbay bron tugadi: xona hozirdan bo'shaydi */
async function finish(id, admin) {
  need();
  const r = await pool.query(
    `UPDATE bron SET status = 'done', end_min = CASE WHEN date = $2 THEN GREATEST(COALESCE(start_min, 0) + 1, LEAST(COALESCE(end_min, $3), $3)) ELSE end_min END, cancelled_at = now(), cancel_by = $4
     WHERE id = $1 AND status = 'active' AND slot IN ('now','hours') RETURNING *`, [Math.round(+id) || 0, today(), nowMin(), 'finish:' + String(admin || '').slice(0, 40)]);
  if (!r.rows[0]) throw new BronError(404, 'Faol bron topilmadi');
  return row(r.rows[0]);
}
/* kalendar uchun: oy bo'yicha har kunning bandligi */
async function month(ym) {
  need();
  if (!/^\d{4}-\d{2}$/.test(String(ym))) throw new BronError(400, "Oy noto'g'ri");
  const from = ym + '-01', to = addDays(addDays(from, 31).slice(0, 8) + '01', -1);
  const r = await pool.query(`SELECT date, count(*) FILTER (WHERE slot = 'day')::int AS day, count(*) FILTER (WHERE slot = 'evening')::int AS evening,
      count(*) FILTER (WHERE slot IN ('now','hours'))::int AS short FROM bron WHERE date BETWEEN $1 AND $2 AND status IN ('active','done') GROUP BY date`, [from, to]);
  return { ym, today: today(), rooms: ROOMS.length, days: Object.fromEntries(r.rows.map((x) => [x.date, { day: x.day, evening: x.evening, short: x.short }])) };
}
async function mine(telegramId) {
  need();
  const r = await pool.query("SELECT * FROM bron WHERE telegram_id = $1 AND date >= $2 ORDER BY date, slot, id DESC LIMIT 20", [telegramId, today()]);
  return r.rows.map(pub);
}
async function setClosed(room, closed) {
  need(); room = Math.round(+room);
  if (!(room >= 1 && room <= 30)) throw new BronError(404, 'Xona topilmadi');
  await pool.query(closed ? 'INSERT INTO bron_closed (room) VALUES ($1) ON CONFLICT DO NOTHING' : 'DELETE FROM bron_closed WHERE room = $1', [room]);
}
async function close() { if (pool) await pool.end().catch(() => {}); pool = null; }

const db = () => pool;
module.exports = { db, init, enabled, ping, availability, schedule, scheduleRange, create, cancel, finish, month, mine, setClosed, close, today, addDays, roomType, nowMin, TYPES, BronError };
