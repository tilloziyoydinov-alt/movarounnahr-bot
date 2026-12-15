/* Admin panel sayti uchun xodimlar va kirish (login + parol).
   - Parollar scrypt bilan shifrlab saqlanadi, ochiq holda hech qayerda turmaydi.
   - Kirgandan keyin brauzerga 30 kunlik xavfsiz cookie beriladi (HttpOnly).
   - Birinchi "owner" (egasi) hisobi botdagi /panel buyrug'i bilan yaratiladi: login va parol adminga Telegram'da keladi. */
'use strict';
const crypto = require('crypto');

let pool = null;
let SECRET = crypto.randomBytes(32);
const COOKIE = 'mvr_panel';
const DAYS = 30;

async function init(p, secretSeed) {
  if (!p) return false;
  if (secretSeed) SECRET = crypto.createHash('sha256').update('panel:' + secretSeed).digest();
  await p.query(`
    CREATE TABLE IF NOT EXISTS staff (
      id SERIAL PRIMARY KEY,
      login TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      pass TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('owner','staff')),
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_login TIMESTAMPTZ
    );
  `);
  pool = p;
  return true;
}
const enabled = () => !!pool;

/* ---------- parol ---------- */
function hash(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, 32);
  return `s1$${salt.toString('hex')}$${h.toString('hex')}`;
}
function check(pw, stored) {
  const [v, s, h] = String(stored || '').split('$');
  if (v !== 's1' || !s || !h) return false;
  const got = crypto.scryptSync(String(pw), Buffer.from(s, 'hex'), 32);
  const want = Buffer.from(h, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const genPass = () => { const a = 'abcdefghijkmnpqrstuvwxyz23456789'; let s = ''; const b = crypto.randomBytes(10); for (const x of b) s += a[x % a.length]; return s.slice(0, 5) + '-' + s.slice(5); };
const cleanLogin = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 30);

/* ---------- sessiya (imzolangan cookie) ---------- */
function sign(staff) {
  const exp = Date.now() + DAYS * 86400e3;
  const fp = crypto.createHash('sha256').update(staff.pass).digest('hex').slice(0, 12); // parol o'zgarsa eski sessiyalar o'chadi
  const body = `${staff.id}.${exp}.${fp}`;
  const mac = crypto.createHmac('sha256', SECRET).update(body).digest('hex').slice(0, 40);
  return `${body}.${mac}`;
}
function cookieHeader(value, maxAge) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function readCookie(req) {
  const c = String(req.headers.cookie || '').split(/;\s*/).find((x) => x.startsWith(COOKIE + '='));
  return c ? c.slice(COOKIE.length + 1) : '';
}
async function current(req) {
  if (!pool) return null;
  const [id, exp, fp, mac] = readCookie(req).split('.');
  if (!id || !mac || Date.now() > +exp) return null;
  const want = crypto.createHmac('sha256', SECRET).update(`${id}.${exp}.${fp}`).digest('hex').slice(0, 40);
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  const s = (await pool.query('SELECT * FROM staff WHERE id = $1 AND active', [Math.round(+id) || 0])).rows[0];
  if (!s) return null;
  if (crypto.createHash('sha256').update(s.pass).digest('hex').slice(0, 12) !== fp) return null;
  return s;
}

/* ---------- kirish (urinishlar cheklangan) ---------- */
const tries = new Map();
async function login(ip, loginName, pw) {
  const k = String(ip || '?'); const t = tries.get(k) || { n: 0, at: Date.now() };
  if (Date.now() - t.at > 15 * 60e3) { t.n = 0; t.at = Date.now(); }
  if (t.n >= 10) throw new Error("Ko'p urinish. 15 daqiqadan keyin qayta urining");
  const s = (await pool.query('SELECT * FROM staff WHERE login = $1 AND active', [cleanLogin(loginName)])).rows[0];
  if (!s || !check(pw, s.pass)) { t.n += 1; tries.set(k, t); throw new Error("Login yoki parol noto'g'ri"); }
  tries.delete(k);
  await pool.query('UPDATE staff SET last_login = now() WHERE id = $1', [s.id]);
  return s;
}

/* ---------- xodimlar ---------- */
const pub = (s) => ({ id: s.id, login: s.login, name: s.name, role: s.role, active: s.active, lastLogin: s.last_login, createdAt: s.created_at });
async function list() { return (await pool.query('SELECT * FROM staff ORDER BY role DESC, id')).rows.map(pub); }
async function add({ login: l, name, password }) {
  const lg = cleanLogin(l);
  if (lg.length < 3) throw new Error('Login kamida 3 ta harf (lotin) bo\'lsin');
  if (String(password || '').length < 6) throw new Error('Parol kamida 6 ta belgi bo\'lsin');
  const nm = String(name || '').trim().slice(0, 40) || lg;
  try { return pub((await pool.query("INSERT INTO staff (login, name, pass, role) VALUES ($1,$2,$3,'staff') RETURNING *", [lg, nm, hash(password)])).rows[0]); }
  catch (e) { if (e.code === '23505') throw new Error('Bunday login bor'); throw e; }
}
async function remove(id) { await pool.query("DELETE FROM staff WHERE id = $1 AND role <> 'owner'", [Math.round(+id) || 0]); }
async function setPassword(id, password) {
  if (String(password || '').length < 6) throw new Error('Parol kamida 6 ta belgi bo\'lsin');
  await pool.query('UPDATE staff SET pass = $2 WHERE id = $1', [id, hash(password)]);
}
/* botdagi /panel: egasi hisobini yaratish yoki parolini tiklash */
async function ensureOwner(reset) {
  const o = (await pool.query("SELECT * FROM staff WHERE role = 'owner' ORDER BY id LIMIT 1")).rows[0];
  if (o && !reset) return { login: o.login, created: false };
  const pw = genPass();
  if (o) { await pool.query('UPDATE staff SET pass = $2, active = TRUE WHERE id = $1', [o.id, hash(pw)]); return { login: o.login, password: pw, created: false }; }
  await pool.query("INSERT INTO staff (login, name, pass, role) VALUES ('admin','Rahbar',$1,'owner')", [hash(pw)]);
  return { login: 'admin', password: pw, created: true };
}

module.exports = { init, enabled, current, login, sign, cookieHeader, list, add, remove, setPassword, ensureOwner, pub, DAYS };
