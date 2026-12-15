/* Movarounnahr choyxona — Telegram bot + Mini App server.
   Hech qanday paket kerak emas (Node 20+). Sozlamalar faqat env orqali:
   BOT_TOKEN   — @BotFather tokeni (faqat Render Environment'ga yoziladi!)
   ADMIN_IDS   — adminlarning Telegram ID'lari, vergul bilan (botga /myid yozib bilinadi)
   MANAGER_IDS — (ixtiyoriy) 3-eslatmadan keyin xabar oladigan rahbar ID'lari
   PUBLIC_URL  — (ixtiyoriy) sayt manzili; Render'da avtomatik RENDER_EXTERNAL_URL olinadi
   REMIND_SEC  — eslatma oralig'i, soniya (standart 60)
   DATABASE_URL — Neon (PostgreSQL) manzili: joy band qilish (bron) uchun shart */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const MENU = require('./menu.js');
const BRON = require('./bron.js');
const CLUB = require('./club.js');
const CA = require('./club-admin.js');

const env = (k, d = '') => String(process.env[k] ?? d).trim();
const TOKEN = env('BOT_TOKEN');
const ids = (k) => env(k).split(/[\s,;]+/).map((x) => x.trim()).filter((x) => /^-?\d+$/.test(x));
const ADMINS = ids('ADMIN_IDS');
const MANAGERS = ids('MANAGER_IDS');
const BASE = env('PUBLIC_URL') || env('RENDER_EXTERNAL_URL');
const REMIND_MS = Math.max(20, +env('REMIND_SEC', '60') || 60) * 1000;
const PORT = +env('PORT', '3000');
const API = env('TG_API', 'https://api.telegram.org');
const SECRET = TOKEN ? crypto.createHash('sha256').update('wh:' + TOKEN).digest('hex').slice(0, 40) : '';
const ADMIN_KEY = TOKEN ? crypto.createHash('sha256').update('admin:' + TOKEN).digest('hex').slice(0, 32) : '';
const keyOk = (k) => !!ADMIN_KEY && typeof k === 'string' && k.length === ADMIN_KEY.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(ADMIN_KEY));
const BY = Object.fromEntries(MENU.P.map((x) => [x.id, x]));
const log = (...a) => console.log(new Date().toISOString(), ...a.map((x) => String(x).split(TOKEN || '\u0000').join('***')));

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const som = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + " so'm";
const kgs = (g) => String(+(g / 1000).toFixed(1)).replace('.', ',') + ' kg';
const SLOT_TXT = { day: "Kunduzi · 18:00 gacha", evening: '18:00 dan keyin' };
const WD = ['Yak', 'Du', 'Se', 'Chor', 'Pay', 'Ju', 'Sha'];
const MON = ['yan', 'fev', 'mar', 'apr', 'may', 'iyun', 'iyul', 'avg', 'sen', 'okt', 'noy', 'dek'];
const dTxt = (d) => { const x = new Date(d + 'T00:00:00Z'); return `${x.getUTCDate()}-${MON[x.getUTCMonth()]}, ${WD[x.getUTCDay()]}`; };
const hhmm = () => new Date(Date.now() + 5 * 3600e3).toISOString().slice(11, 16); // UZ/KZ vaqti (UTC+5)

async function tg(method, body) {
  if (!TOKEN) throw new Error('BOT_TOKEN yo\'q');
  const r = await fetch(`${API}/bot${TOKEN}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({ ok: false, description: 'bad json' }));
  if (!j.ok) throw new Error(`${method}: ${j.description}`);
  return j.result;
}
const safe = (p) => p.catch((e) => { log('TG', e.message); return null; });

/* ---------- Telegram initData tekshiruvi (HMAC-SHA256, 24 soat) ---------- */
function checkInitData(initData) {
  if (!TOKEN || typeof initData !== 'string' || initData.length > 4096) return null;
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  if (!hash) return null;
  p.delete('hash');
  const dcs = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  const calc = crypto.createHmac('sha256', secret).update(dcs).digest('hex');
  if (calc.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(hash))) return null;
  if (Date.now() / 1000 - +p.get('auth_date') > 86400) return null;
  try { return JSON.parse(p.get('user')); } catch { return null; }
}

/* ---------- narx serverda hisoblanadi ---------- */
function priceOrder(items) {
  if (!items || typeof items !== 'object') throw new Error("Savat bo'sh");
  const lines = []; let sub = 0, gifts = 0;
  for (const [id, raw] of Object.entries(items).slice(0, 40)) {
    const x = BY[id]; const v = Math.round(+raw);
    if (!x || !Number.isFinite(v) || v <= 0) continue;
    if (x.kg) {
      if (v < x.min || v > MENU.MAXG || v % MENU.STEP) throw new Error(`${x.n}: og'irlik noto'g'ri`);
      const sum = Math.round((x.kg * v) / 1000); sub += sum; lines.push({ txt: `${kgs(v)} ${x.n}`, sum, id, v });
      if (x.gift) gifts += 1;
    } else {
      if (v > 50) throw new Error(`${x.n}: juda ko'p`);
      const sum = x.p * v; sub += sum; lines.push({ txt: `${v} × ${x.n}`, sum, id, v });
      if (x.gift) gifts += v;
    }
  }
  if (!lines.length) throw new Error("Savat bo'sh");
  const fee = sub < MENU.FREE ? MENU.FEE : 0;
  return { lines, sub, fee, gifts, total: sub + fee };
}

/* ---------- buyurtmalar va eslatmalar (xotirada) ---------- */
const orders = new Map(); // no -> {no, chatId, text, status, adminMsgs:[{chat,id}], reminders:[{chat,id}], n, timer}
const lastOrderAt = new Map();
let orderSeq = 1000 + (Math.floor(Date.now() / 60000) % 8000); // qayta ishga tushganda ham takrorlanmasligi uchun
const kbNew = (o) => ({ inline_keyboard: [[{ text: '✅ Qabul qilish', callback_data: `a:${o.no}:${o.chatId}` }], [{ text: '❌ Bekor qilish', callback_data: `x:${o.no}:${o.chatId}` }]] });
const kbStatus = (no, chatId) => ({ inline_keyboard: [[{ text: '👨‍🍳 Tayyorlanmoqda', callback_data: `s:${no}:${chatId}:c` }, { text: "🚗 Yo'lda", callback_data: `s:${no}:${chatId}:r` }], [{ text: '📦 Yetkazildi', callback_data: `s:${no}:${chatId}:d` }]] });
const ST = { c: ["👨‍🍳 Tayyorlanmoqda", 'Oshpazlarimiz buyurtmangizni tayyorlayapti 🔥'], r: ["🚗 Yo'lda", "Kuryer yo'lga chiqdi, tez orada yetib boradi!"], d: ['📦 Yetkazildi', "Yoqimli ishtaha! Movarounnahr'ni tanlaganingiz uchun rahmat 🙏"] };

async function remind(o) {
  if (o.status !== 'new') return stopRemind(o);
  o.n += 1;
  for (const m of o.reminders) safe(tg('deleteMessage', { chat_id: m.chat, message_id: m.id }));
  o.reminders = [];
  const targets = o.n >= 3 ? [...new Set([...ADMINS, ...MANAGERS])] : ADMINS;
  const text = `⏰ <b>${o.n}-ESLATMA</b>\nBuyurtma <b>№${o.no}</b> hali qabul qilinmadi! Mijoz kutyapti.\n💰 ${som(o.total)}${o.n >= 3 && MANAGERS.length ? '\n\n⚠️ Rahbarga ham xabar berildi.' : ''}`;
  for (const chat of targets) {
    const m = await safe(tg('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', reply_markup: kbNew(o) }));
    if (m) o.reminders.push({ chat, id: m.message_id });
  }
  log('remind', o.no, o.n, 'sent', o.reminders.length);
  if (o.n % 4 === 0 && BASE) fetch(BASE + '/health').catch(() => {}); // Render uxlab qolmasin
  if (o.n >= 45) stopRemind(o);
}
function stopRemind(o) { clearInterval(o.timer); o.timer = null; }

async function newOrder(user, body) {
  const f = body.form || {};
  const name = String(f.name || '').slice(0, 60).trim(), phone = String(f.phone || '').slice(0, 30).trim(), addr = String(f.addr || '').slice(0, 200).trim();
  if (name.length < 2 || phone.replace(/\D/g, '').length < 9 || addr.length < 4) throw new Error("Ism, telefon va manzilni to'ldiring");
  const pr = priceOrder(body.items);
  let no, cb = null;
  if (CLUB.enabled()) {
    try { cb = await CLUB.createOrder(user, pr, { name, phone, addr, time: String(f.time || 'Hozir').slice(0, 30), pay: String(f.pay || 'Naqd').slice(0, 20), note: String(f.note || '').slice(0, 300) }, !!body.useCashback); }
    catch (e) { log('club order', e.message); cb = null; }
  }
  if (cb) { no = cb.no; pr.used = cb.used; pr.total = cb.total; } else no = ++orderSeq;
  while (orders.has(no)) no = ++orderSeq;
  const o = { no, chatId: user.id, total: pr.total, status: 'new', stage: '', by: '', adminMsgs: [], reminders: [], n: 0, timer: null,
    view: { name, phone, addr, user: user.username || '', time: String(f.time || 'Hozir').slice(0, 30), pay: String(f.pay || 'Naqd').slice(0, 20), note: String(f.note || '').slice(0, 300), lines: pr.lines, gifts: pr.gifts, fee: pr.fee, total: pr.total, used: pr.used || 0, at: Date.now() } };
  for (const [k, v] of orders) if (Date.now() - (v.view ? v.view.at : 0) > 86400e3 && v.status !== 'new') orders.delete(k);
  const uname = user.username ? ` (@${esc(user.username)})` : '';
  o.text = `🔔 <b>YANGI BUYURTMA №${no}</b>\n\n👤 <b>${esc(name)}</b>${uname}\n📞 ${esc(phone)}\n📍 ${esc(addr)}\n🕒 ${esc(String(f.time || 'Hozir').slice(0, 30))} · 💳 ${esc(String(f.pay || 'Naqd').slice(0, 20))}\n\n` +
    pr.lines.map((l) => `• ${esc(l.txt)} — ${som(l.sum)}`).join('\n') +
    (pr.gifts ? `\n🎁 Qalampir sho'rva × ${pr.gifts} (sovg'a)` : '') +
    `\n\nDostavka: ${pr.fee ? som(pr.fee) : 'bepul'}` + (pr.used ? `\n💚 Keshbekdan: −${som(pr.used)}` : '') + `\n<b>To'lanadi: ${som(pr.total)}</b>` +
    (f.note ? `\n💬 ${esc(String(f.note).slice(0, 300))}` : '');
  orders.set(no, o);
  if (!ADMINS.length) log('DIQQAT: ADMIN_IDS bo\'sh — buyurtma hech kimga bormaydi');
  for (const chat of ADMINS) {
    const m = await safe(tg('sendMessage', { chat_id: chat, text: o.text, parse_mode: 'HTML', reply_markup: kbNew(o) }));
    if (m) o.adminMsgs.push({ chat, id: m.message_id });
  }
  o.timer = setInterval(() => remind(o).catch((e) => log('remind', e.message)), REMIND_MS);
  await safe(tg('sendMessage', { chat_id: user.id, parse_mode: 'HTML', text: `✅ Buyurtmangiz <b>№${no}</b> choyxonaga yuborildi!\n\n` + pr.lines.map((l) => `• ${esc(l.txt)}`).join('\n') + (pr.gifts ? `\n🎁 Qalampir sho'rva — sovg'a` : '') + (pr.used ? `\n💚 Keshbekdan to'landi: ${som(pr.used)}` : '') + `\n\n<b>To'lanadi: ${som(pr.total)}</b>` + (cb && cb.willEarn ? `\n💚 Yetkazilgach <b>+${som(cb.willEarn)}</b> keshbek tushadi (${cb.pct}%)` : '') + `\n\nChoyxona qabul qilishi bilan shu yerda xabar beramiz.` }));
  log('order', no, pr.total);
  return { no, total: pr.total, used: pr.used || 0, willEarn: cb ? cb.willEarn : 0 };
}


/* ---------- qabul / bekor / holat (bot va kassa sahifasi uchun umumiy) ---------- */
async function decide(no, chatId, ok, whoName, src) {
  const o = orders.get(no);
  if (o && o.restored && src && /YANGI BUYURTMA/.test(src.text || '') && !o.adminMsgs.some((x) => x.id === src.id && x.chat === src.chat)) o.adminMsgs.push({ chat: src.chat, id: src.id });
  if (o && o.status !== 'new') return { ok: false, msg: `Allaqachon: ${o.status === 'ok' ? 'qabul qilingan' : 'bekor qilingan'}` };
  if (o) { o.status = ok ? 'ok' : 'cancel'; o.by = String(whoName).slice(0, 40); stopRemind(o); for (const r of o.reminders) safe(tg('deleteMessage', { chat_id: r.chat, message_id: r.id })); o.reminders = []; }
  const mark = `\n\n${ok ? '✅ <b>Qabul qilindi</b>' : '❌ <b>Bekor qilindi</b>'} · ${esc(whoName)} · ${hhmm()}`;
  const msgs = o ? o.adminMsgs : src ? [{ chat: src.chat, id: src.id }] : [];
  const baseText = o ? o.text : esc((src && src.text) || '');
  for (const am of msgs) safe(tg('editMessageText', { chat_id: am.chat, message_id: am.id, text: baseText + mark, parse_mode: 'HTML', reply_markup: ok ? kbStatus(no, chatId) : undefined }));
  if (src && !msgs.some((x) => x.id === src.id && x.chat === src.chat)) safe(tg('deleteMessage', { chat_id: src.chat, message_id: src.id }));
  let back = 0;
  if (ok) CLUB.setStatus(no, 'ok').catch((e) => log('club', e.message));
  else back = await CLUB.cancelled(no).catch((e) => { log('club', e.message); return 0; });
  await safe(tg('sendMessage', { chat_id: chatId, text: ok ? `✅ Choyxona buyurtmangizni (№${no}) qabul qildi! Tez orada tayyor bo'ladi.` : `❌ Kechirasiz, buyurtma №${no} bekor qilindi.${back ? `\n💚 ${som(back)} keshbek hisobingizga qaytarildi.` : ''}\nSavollar uchun: ${MENU.PHONE}` }));
  return { ok: true, msg: ok ? 'Qabul qilindi ✅' : 'Bekor qilindi' };
}
async function setStage(no, chatId, st, src) {
  const o = orders.get(no);
  if (o) o.stage = st;
  await safe(tg('sendMessage', { chat_id: chatId, text: `${ST[st][0]} — №${no}\n${ST[st][1]}` }));
  if (st !== 'd') CLUB.setStatus(no, null, st).catch((e) => log('club', e.message));
  if (st === 'd') {
    const c = await CLUB.delivered(no).catch((e) => { log('club', e.message); return null; });
    if (c && c.earn) await safe(tg('sendMessage', { chat_id: c.telegramId, parse_mode: 'HTML', text: `💚 <b>+${som(c.earn)} keshbek</b> hisobingizga tushdi (${c.pct}%).\nBalans: <b>${som(c.balance)}</b> — keyingi buyurtmada ishlatishingiz mumkin.` + (c.becameVip ? `\n\n⭐️ Tabriklaymiz! Endi siz <b>VIP mijoz</b>siz — keshbek ${CLUB.CB.vipPct}%.` : '') }));
    if (BASE) await safe(tg('sendMessage', { chat_id: chatId, text: `Taom yoqdimi? Bir daqiqada baho qoldiring — bu choyxonaga juda yordam beradi 🙏`, reply_markup: { inline_keyboard: [[{ text: '⭐️ Baho qoldirish', web_app: { url: `${BASE}/#review-${no}` } }]] } }));
    const done = { inline_keyboard: [[{ text: `📦 Yetkazildi · ${hhmm()}`, callback_data: 'n' }]] };
    const msgs = o ? o.adminMsgs : src ? [src] : [];
    for (const am of msgs) safe(tg('editMessageReplyMarkup', { chat_id: am.chat, message_id: am.id, reply_markup: done }));
  }
}

/* ---------- bron xabarlari ---------- */
const bronMsgs = new Map(); // bron id -> [{chat,id,text}]
function bronText(b) {
  const who = b.source === 'manual' ? `✍️ Qo'lda: ${esc(b.name || '—')}${b.phone ? ' · ' + esc(b.phone) : ''}` : `👤 ${esc(b.name || 'Mehmon')}${b.username ? ' (@' + esc(b.username) + ')' : ''}${b.telegramId ? ` · <a href="tg://user?id=${b.telegramId}">yozish</a>` : ''}`;
  return `🪑 <b>YANGI BRON №${b.id}</b>\n\n🚪 <b>${b.room}-xona</b> · ${esc(BRON.TYPES[b.type].label)}\n📅 ${dTxt(b.date)} · ${SLOT_TXT[b.slot]}\n👥 <b>${b.guests} kishi</b> · ${b.serving ? '🍽 servirovka bilan' : 'servirovkasiz'}\n${who}${b.note ? '\n💬 ' + esc(b.note) : ''}`;
}
const panelUrl = (kind, q = '') => `${BASE}/admin${kind === 'bron' ? '/bron' : kind === 'kassa' ? '/kassa' : ''}?k=${ADMIN_KEY}${q}`;
const adminKb = () => ({ keyboard: [[{ text: '🧭 Admin panel', web_app: { url: panelUrl('panel') } }], [{ text: '🧾 Buyurtmalar', web_app: { url: panelUrl('kassa') } }, { text: '🗓 Bronlar grafigi', web_app: { url: panelUrl('bron') } }]], resize_keyboard: true, is_persistent: true });
async function bronCreated(b) {
  const text = bronText(b), list = [];
  for (const chat of ADMINS) {
    const m = await safe(tg('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: [...(BASE ? [[{ text: '🗓 Grafikda ko\'rish', web_app: { url: panelUrl('bron', '&d=' + b.date) } }]] : []), [{ text: '❌ Bekor qilish', callback_data: `bx:${b.id}` }]] } }));
    if (m) list.push({ chat, id: m.message_id, text });
  }
  bronMsgs.set(b.id, list);
  if (b.telegramId && b.source === 'miniapp') safe(tg('sendMessage', { chat_id: b.telegramId, parse_mode: 'HTML', text: `✅ Joy band qilindi!\n\n🚪 <b>${b.room}-xona</b>\n📅 ${dTxt(b.date)} · ${SLOT_TXT[b.slot]}\n👥 ${b.guests} kishi · ${b.serving ? 'servirovka bilan' : 'servirovkasiz'}\n\nRejangiz o'zgarsa, «Joy band qilish» → «Bronlarim» bo'limidan bekor qiling. Savollar: ${MENU.PHONE}`, reply_markup: BASE ? { inline_keyboard: [[{ text: '🍽 Menyuni ko\'rish', web_app: { url: BASE } }]] } : undefined }));
  log('bron', b.id, b.room, b.date, b.slot);
}
function bronCancelled(b, by) {
  const mark = `\n\n❌ <b>Bekor qilindi</b> · ${esc(by)} · ${hhmm()}`;
  const list = bronMsgs.get(b.id);
  if (list && list.length) for (const am of list) safe(tg('editMessageText', { chat_id: am.chat, message_id: am.id, text: am.text.replace('YANGI BRON', 'BRON') + mark, parse_mode: 'HTML', disable_web_page_preview: true }));
  else for (const chat of ADMINS) safe(tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `❌ <b>Bron №${b.id} bekor qilindi</b> (${esc(by)})\n🚪 ${b.room}-xona · ${dTxt(b.date)} · ${SLOT_TXT[b.slot]}` }));
  bronMsgs.delete(b.id);
  if (b.telegramId && by !== 'Mehmon') safe(tg('sendMessage', { chat_id: b.telegramId, text: `❌ Kechirasiz, ${b.room}-xona (${dTxt(b.date)}, ${SLOT_TXT[b.slot]}) broningiz bekor qilindi. Savollar uchun: ${MENU.PHONE}` }));
}

/* ---------- bot yangilanishlari ---------- */
const isAdmin = (id) => ADMINS.includes(String(id));
async function onUpdate(u) {
  if (u.message) {
    const m = u.message, chat = m.chat.id, t = (m.text || '').trim();
    if (m.chat.type !== 'private') return;
    if (m.contact) {
      if (String(m.contact.user_id || '') !== String(m.from.id)) return tg('sendMessage', { chat_id: chat, text: "Iltimos, o'zingizning kontaktingizni pastdagi tugma orqali yuboring." });
      await CLUB.touch(m.from, m.contact.phone_number).catch((e) => log('club', e.message));
      return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `✅ Rahmat! Raqamingiz saqlandi: <b>${esc(m.contact.phone_number)}</b>\nEndi buyurtma berishda telefonni qayta yozmaysiz. Shaxsiy kabinet: /kabinet`, reply_markup: isAdmin(m.from.id) && BASE ? adminKb() : { remove_keyboard: true } });
    }
    if ((t === '/kabinet' || t.startsWith('/kabinet@')) && BASE) {
      await CLUB.touch(m.from).catch(() => null);
      return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: '👤 <b>Shaxsiy kabinet</b>\nKeshbek balansi, buyurtmalar tarixi, bronlaringiz va sharhlaringiz.', reply_markup: { inline_keyboard: [[{ text: '👤 Kabinetni ochish', web_app: { url: `${BASE}/#kabinet` } }]] } });
    }
    if (t === '/myid' || t.startsWith('/myid@')) return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `Sizning Telegram ID: <code>${m.from.id}</code>\n${isAdmin(m.from.id) ? '✅ Siz adminsiz.' : 'Admin qilish uchun shu raqamni ADMIN_IDS ga qo\'shing.'}` });
    if (/^\/(admin|panel)(@|$)/.test(t) && isAdmin(m.from.id) && BASE) {
      const link = panelUrl('panel');
      return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: "🧭 <b>Admin panel</b> — hammasi bitta joyda: bugungi zakazlar (ovoz bilan), buyurtmalar tarixi, 30 xona grafigi, mijozlar va keshbek, otzivlar, hisobot.\n\n• Kassadagi planshet yoki telefonda brauzerda oching, ekran o'chmasin\n• Havolani begonalarga bermang", reply_markup: { inline_keyboard: [[{ text: '🌐 Brauzerda ochish', url: link }], [{ text: '📱 Telegram ichida ochish', web_app: { url: link } }]] } });
    }
    if ((t === '/kassa' || t.startsWith('/kassa@')) && isAdmin(m.from.id) && BASE) {
      const link = panelUrl('kassa');
      return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: "🔔 <b>Kassa sahifasi</b>\n\nChoyxonadagi telefon yoki planshetda oching. Zakaz kelsa, <b>Qabul qilish</b> bosilmaguncha baland ovozda chalib turadi.\n\n• Brauzerda (Chrome/Safari) ochish tavsiya qilinadi\n• Ekran o'chmasin, quvvatga ulab qo'ying\n• Havolani begonalarga bermang", reply_markup: { inline_keyboard: [[{ text: '🌐 Brauzerda ochish', url: link }], [{ text: '📱 Telegram ichida ochish', web_app: { url: link } }]] } });
    }
    if ((t === '/bron' || t.startsWith('/bron@')) && isAdmin(m.from.id) && BASE) {
      const link = `${BASE}/admin/bron?k=${ADMIN_KEY}`;
      return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: "🗓 <b>Bronlar jadvali</b>\n\n30 ta xona, kunduzi va kechqurun. Bo'sh katakni bossangiz qo'lda bron qo'shasiz, band katakni bossangiz bekor qilasiz.\n\n• Havolani begonalarga bermang", reply_markup: { inline_keyboard: [[{ text: '🌐 Brauzerda ochish', url: link }], [{ text: '📱 Telegram ichida ochish', web_app: { url: link } }]] } });
    }
    if (/^\/(kassa|bron|admin|panel)(@|$)/.test(t) && !isAdmin(m.from.id)) return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `Bu bo'lim faqat adminlar uchun.\nSizning Telegram ID: <code>${m.from.id}</code>\nAdmin bo'lish uchun shu raqamni Render'dagi ADMIN_IDS ga qo'shish kerak.` });
    if (t.startsWith('/start') || t) {
      const cu = await CLUB.touch(m.from).catch((e) => { log('club', e.message); return null; });
      if (isAdmin(m.from.id) && BASE) await safe(tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: "👨‍💼 <b>Admin tugmalari</b> pastda doim turadi:\n🧭 <b>Admin panel</b> — hammasi bitta joyda: zakazlar, grafik, mijozlar, keshbek, otzivlar, hisobot\n🧾 <b>Buyurtmalar</b> — faqat zakazlar (kassa)\n🗓 <b>Bronlar grafigi</b> — 30 xona, qo'lda bron", reply_markup: adminKb() }));
      await tg('sendMessage', {
        chat_id: chat, parse_mode: 'HTML',
        text: `Assalomu alaykum, <b>${esc(m.from.first_name || '')}</b>! 👋\n\n<b>Movarounnahr choyxonasi</b>ga xush kelibsiz.\n\nNima qilamiz?\n🍽 <b>Taom buyurtma qilish</b> — osh, qozon kabob, siltama va boshqalar uyingizga\n🪑 <b>Joy band qilish</b> — davrangiz uchun xona: kunduzi yoki 18:00 dan keyin` + (isAdmin(m.from.id) ? '\n\n<i>Siz adminsiz. Buyurtma va bronlar shu chatga keladi. Hammasi bitta joyda: 🧭 Admin panel (/admin).</i>' : ''),
        reply_markup: BASE ? { inline_keyboard: [[{ text: '🍽 Taom buyurtma qilish', web_app: { url: BASE } }], [{ text: '🪑 Joy band qilish', web_app: { url: BASE + '/bron' } }],
          [{ text: '👤 Shaxsiy kabinet', web_app: { url: BASE + '/#kabinet' } }],
          ...(isAdmin(m.from.id) ? [[{ text: '🧭 Admin panel', web_app: { url: panelUrl('panel') } }]] : [])] } : undefined,
      });
      if (cu && !cu.phone) await safe(tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: (cu.is_new ? "✅ Siz klub a'zosi sifatida ro'yxatdan o'tdingiz!\n\n" : '') + `💚 Har bir xariddan <b>${CLUB.CB.pct}–${CLUB.CB.vipPct}% keshbek</b> hisobingizga tushadi.\n📱 Raqamingizni yuboring — buyurtmada qayta yozmaysiz:`, reply_markup: { keyboard: [[{ text: '📱 Kontaktni yuborish', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } }));
      else if (cu && cu.cashback > 0) await safe(tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `💚 Keshbek balansingiz: <b>${som(cu.cashback)}</b>` }));
      return;
    }
  }
  if (u.callback_query) {
    const q = u.callback_query, [k, noS, chatS, st] = String(q.data || '').split(':'), no = +noS, chatId = +chatS;
    if (!isAdmin(q.from.id)) return tg('answerCallbackQuery', { callback_query_id: q.id, text: "Ruxsat yo'q", show_alert: true });
    if (k === 'rh') {
      await CLUB.hideReview(no).catch(() => {});
      safe(tg('editMessageReplyMarkup', { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [[{ text: '🙈 Yashirildi', callback_data: 'n' }]] } }));
      return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Sharh ilovada ko\'rinmaydi' });
    }
    if (k === 'bx') {
      try {
        const b = await BRON.cancel(no, { admin: q.from.first_name || 'Admin' });
        bronCancelled(b, q.from.first_name || 'Admin');
        return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Bron bekor qilindi' });
      } catch (e) { return tg('answerCallbackQuery', { callback_query_id: q.id, text: e.message, show_alert: true }); }
    }
    const src = q.message ? { chat: q.message.chat.id, id: q.message.message_id, text: q.message.text } : null;
    if (k === 'a' || k === 'x') {
      const r = await decide(no, chatId, k === 'a', q.from.first_name || 'Admin', src);
      return tg('answerCallbackQuery', { callback_query_id: q.id, text: r.msg });
    }
    if (k === 's' && ST[st]) {
      await setStage(no, chatId, st, src);
      return tg('answerCallbackQuery', { callback_query_id: q.id, text: `Mijozga yuborildi: ${ST[st][0]}` });
    }
    return safe(tg('answerCallbackQuery', { callback_query_id: q.id }));
  }
}

/* ---------- HTTP server ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp' };
const PUBLIC = new Set(['index.html', 'menu.js', 'bron.html', ...fs.readdirSync(__dirname).filter((f) => f.endsWith('.webp'))]);
let setupInfo = { webhook: 'tekshirilmagan' };

function send(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); }
function readBody(req, max = 64 * 1024) {
  return new Promise((ok, bad) => { let n = 0; const ch = []; req.on('data', (c) => { n += c.length; if (n > max) { bad(new Error('too big')); req.destroy(); } else ch.push(c); }); req.on('end', () => ok(Buffer.concat(ch).toString('utf8'))); req.on('error', bad); });
}

async function setup() {
  if (!TOKEN) { setupInfo = { webhook: "BOT_TOKEN yo'q" }; return; }
  if (!BASE) { setupInfo = { webhook: "PUBLIC_URL yo'q" }; return; }
  try {
    await tg('setWebhook', { url: `${BASE}/telegram/webhook`, secret_token: SECRET, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false });
    await safe(tg('setMyCommands', { commands: [{ command: 'start', description: 'Taom buyurtma / Joy band qilish' }, { command: 'kabinet', description: 'Shaxsiy kabinet va keshbek' }, { command: 'myid', description: 'Telegram ID' }] }));
    await safe(tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Menyu', web_app: { url: BASE } } }));
    for (const a of ADMINS) await safe(tg('setMyCommands', { scope: { type: 'chat', chat_id: a }, commands: [{ command: 'start', description: 'Bosh menyu' }, { command: 'admin', description: 'Admin panel (hammasi bitta joyda)' }, { command: 'kabinet', description: 'Shaxsiy kabinet' }, { command: 'kassa', description: 'Buyurtmalar paneli' }, { command: 'bron', description: 'Bronlar paneli (grafik)' }, { command: 'myid', description: 'Telegram ID' }] }));
    const me = await tg('getMe');
    setupInfo = { webhook: 'ok', bot: '@' + me.username };
    log('setup ok', setupInfo.bot);
  } catch (e) { setupInfo = { webhook: 'xato: ' + e.message }; log('setup', e.message); }
}

/* ---------- bron API ---------- */
const lastBronAt = new Map();
async function bronApi(req, res, url) {
  const p = url.pathname;
  const fail = (e) => send(res, e instanceof BRON.BronError ? e.status : 500, { ok: false, error: e instanceof BRON.BronError ? e.message : 'Server xatosi, qayta urinib ko\'ring' });
  try {
    if (req.method === 'GET' && p === '/api/bron/availability') return send(res, 200, { ok: true, ...(await BRON.availability(url.searchParams.get('date') || BRON.today())) });
    if (p.startsWith('/api/bron/')) {
      if (req.method !== 'POST') return send(res, 405, { ok: false });
      let b; try { b = JSON.parse(await readBody(req, 8192)); } catch { return send(res, 400, { ok: false, error: "Noto'g'ri so'rov" }); }
      const user = checkInitData(b.initData);
      if (!user || !user.id) return send(res, 401, { ok: false, error: 'Botni qayta oching' });
      if (p === '/api/bron/mine') return send(res, 200, { ok: true, list: await BRON.mine(user.id) });
      if (p === '/api/bron/cancel') { const x = await BRON.cancel(b.id, { telegramId: user.id }); bronCancelled(x, 'Mehmon'); return send(res, 200, { ok: true }); }
      if (p === '/api/bron/create') {
        if (Date.now() - (lastBronAt.get(user.id) || 0) < 5000) return send(res, 429, { ok: false, error: 'Biroz kuting' });
        lastBronAt.set(user.id, Date.now());
        const x = await BRON.create(b, { source: 'miniapp', user });
        bronCreated(x).catch((e) => log('bron notify', e.message));
        return send(res, 200, { ok: true, bron: { id: x.id, room: x.room, date: x.date, slot: x.slot, guests: x.guests, serving: x.serving } });
      }
      return send(res, 404, { ok: false });
    }
    /* admin: kalit (k) bilan, kassa sahifasi bilan bir xil */
    if (req.method === 'GET' && p === '/api/admin/bron') {
      if (!keyOk(url.searchParams.get('k'))) return send(res, 401, { ok: false, error: 'Havola eskirgan' });
      if (url.searchParams.get('from')) return send(res, 200, { ok: true, ...(await BRON.scheduleRange(url.searchParams.get('from'), url.searchParams.get('days'))) });
      return send(res, 200, { ok: true, ...(await BRON.schedule(url.searchParams.get('date') || BRON.today())) });
    }
    if (req.method === 'POST' && p.startsWith('/api/admin/bron/')) {
      let b; try { b = JSON.parse(await readBody(req, 8192)); } catch { return send(res, 400, { ok: false }); }
      if (!keyOk(b.k)) return send(res, 401, { ok: false, error: 'Havola eskirgan' });
      if (p === '/api/admin/bron/create') { const x = await BRON.create(b, { source: 'manual', admin: 'Admin panel' }); bronCreated(x).catch(() => {}); return send(res, 200, { ok: true, bron: x }); }
      if (p === '/api/admin/bron/cancel') { const x = await BRON.cancel(b.id, { admin: 'Admin panel' }); bronCancelled(x, 'Admin panel'); return send(res, 200, { ok: true }); }
      if (p === '/api/admin/bron/close') { await BRON.setClosed(b.room, !!b.closed); return send(res, 200, { ok: true }); }
    }
    return send(res, 404, { ok: false });
  } catch (e) { if (!(e instanceof BRON.BronError)) log('bron', e.message); return fail(e); }
}

/* ---------- kabinet, keshbek, sharhlar API ---------- */
async function clubApi(req, res, url) {
  const p = url.pathname;
  try {
    if (req.method === 'GET' && p === '/api/club/reviews') return send(res, 200, { ok: true, ...(await CLUB.reviews(30)) });
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    let b; try { b = JSON.parse(await readBody(req, 8192)); } catch { return send(res, 400, { ok: false, error: "Noto'g'ri so'rov" }); }
    const user = checkInitData(b.initData);
    if (!user || !user.id) return send(res, 401, { ok: false, error: 'Botni qayta oching' });
    if (!CLUB.enabled()) return send(res, 503, { ok: false, error: 'Kabinet vaqtincha ishlamayapti' });
    if (p === '/api/club/me') {
      const [me, br] = await Promise.all([CLUB.profile(user), BRON.enabled() ? BRON.mine(user.id).catch(() => []) : []]);
      return send(res, 200, { ok: true, me, bron: br });
    }
    if (p === '/api/club/review') {
      const r = await CLUB.addReview(user, b);
      const stars = '⭐️'.repeat(r.rating);
      for (const chat of ADMINS) safe(tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `📝 <b>Yangi sharh</b> ${stars}\n👤 ${esc(r.name)}${user.username ? ' (@' + esc(user.username) + ')' : ''}${r.order_no ? ' · buyurtma №' + r.order_no : ''}${r.text ? '\n\n«' + esc(r.text) + '»' : ''}`, reply_markup: { inline_keyboard: [[{ text: '🙈 Ilovada yashirish', callback_data: `rh:${r.id}` }]] } }));
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { ok: false });
  } catch (e) {
    if (e instanceof CLUB.ClubError) return send(res, e.status, { ok: false, error: e.message });
    log('club api', e.message); return send(res, 500, { ok: false, error: "Server xatosi, qayta urinib ko'ring" });
  }
}

/* ---------- yagona admin panel API ---------- */
async function panelApi(req, res, url) {
  const p = url.pathname, Q = url.searchParams;
  try {
    let b = {};
    if (req.method === 'POST') { try { b = JSON.parse(await readBody(req, 4096)); } catch { return send(res, 400, { ok: false }); } }
    if (!keyOk(req.method === 'POST' ? b.k : Q.get('k'))) return send(res, 401, { ok: false, error: "Ruxsat yo'q" });
    if (!CA.on()) return send(res, 503, { ok: false, error: 'Baza hali ulanmagan, biroz kuting' });
    const day = (v, d) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : d);
    const t = BRON.today();
    if (req.method === 'GET') {
      if (p === '/api/admin/history') return send(res, 200, { ok: true, list: await CA.history({ from: day(Q.get('from'), t), to: day(Q.get('to'), t), status: Q.get('status'), q: Q.get('q') }) });
      if (p === '/api/admin/customers') return send(res, 200, { ok: true, ...(await CA.customers({ q: Q.get('q'), sort: Q.get('sort') })) });
      if (p === '/api/admin/reviews') return send(res, 200, { ok: true, ...(await CA.reviews({ days: Q.get('days'), low: Q.get('low') === '1' })) });
      if (p === '/api/admin/report') {
        const from = day(Q.get('from'), t), to = day(Q.get('to'), t);
        if (to < from || (Date.parse(to) - Date.parse(from)) / 864e5 > 400) return send(res, 400, { ok: false, error: "Sana oralig'i noto'g'ri" });
        return send(res, 200, { ok: true, ...(await CA.report(from, to)) });
      }
      if (p === '/api/admin/settings') return send(res, 200, { ok: true, cashback: CLUB.CB });
    }
    if (req.method === 'POST') {
      if (p === '/api/admin/cashback') return send(res, 200, { ok: true, balance: await CA.adjustCashback(b.id, b.amount) });
      if (p === '/api/admin/review/hide') { await CA.setReviewHidden(b.id, b.hidden); return send(res, 200, { ok: true }); }
    }
    return send(res, 405, { ok: false });
  } catch (e) {
    if (/Summa|Balansda|topilmadi/.test(e.message)) return send(res, 400, { ok: false, error: e.message });
    log('panel api', e.message); return send(res, 500, { ok: false, error: "Server xatosi, qayta urinib ko'ring" });
  }
}

/* ---------- qayta ishga tushganda tugamagan buyurtmalarni tiklash ---------- */
async function restoreOrders() {
  const rows = await CA.openOrders();
  for (const r of rows) {
    if (orders.has(r.no)) continue;
    const v = CA.pubOrder(r), lines = v.lines || [];
    const o = { no: r.no, chatId: +r.telegram_id, total: r.total, status: r.status, stage: r.stage || '', by: '', adminMsgs: [], reminders: [], n: 0, timer: null, restored: true,
      view: { name: v.name, phone: v.phone, addr: v.addr, user: '', time: v.time, pay: v.pay, note: v.note, lines, gifts: 0, fee: r.fee, total: r.total, used: r.cb_used, at: v.at } };
    o.text = `🔔 <b>YANGI BUYURTMA №${r.no}</b>\n\n👤 <b>${esc(v.name)}</b>\n📞 ${esc(v.phone)}\n📍 ${esc(v.addr)}\n🕒 ${esc(v.time)} · 💳 ${esc(v.pay)}\n\n` +
      lines.map((l) => `• ${esc(l.txt)} — ${som(l.sum)}`).join('\n') + `\n\nDostavka: ${r.fee ? som(r.fee) : 'bepul'}` + (r.cb_used ? `\n💚 Keshbekdan: −${som(r.cb_used)}` : '') + `\n<b>To'lanadi: ${som(r.total)}</b>` + (v.note ? `\n💬 ${esc(v.note)}` : '');
    orders.set(r.no, o);
    if (o.status === 'new') o.timer = setInterval(() => remind(o).catch((e) => log('remind', e.message)), REMIND_MS);
  }
  if (rows.length) log('restored orders', rows.length);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health') {
      if (TOKEN && setupInfo.webhook !== 'ok') await setup();
      return send(res, 200, { ok: true, token: !!TOKEN, admins: ADMINS.length, managers: MANAGERS.length, url: BASE || null, pending: [...orders.values()].filter((o) => o.status === 'new').length, ...setupInfo, bron: await BRON.ping(), club: CLUB.enabled() ? 'ok' : "o'chiq", customers: await CLUB.customersCount().catch(() => 0) });
    }
    if (url.pathname.startsWith('/api/club/')) return clubApi(req, res, url);
    if (url.pathname.startsWith('/api/bron') || url.pathname.startsWith('/api/admin/bron')) return bronApi(req, res, url);
    if ((url.pathname === '/bron' || url.pathname === '/admin/bron') && (req.method === 'GET' || req.method === 'HEAD')) {
      const f = url.pathname === '/bron' ? 'bron.html' : 'bron-admin.html';
      res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...(f !== 'bron.html' ? { 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' } : {}) });
      return req.method === 'HEAD' ? res.end() : fs.createReadStream(path.join(__dirname, f)).pipe(res);
    }
    if (req.method === 'POST' && url.pathname === '/telegram/webhook') {
      if (!SECRET || req.headers['x-telegram-bot-api-secret-token'] !== SECRET) return send(res, 401, { ok: false });
      const u = JSON.parse(await readBody(req));
      send(res, 200, { ok: true });
      return onUpdate(u).catch((e) => log('update', e.message));
    }
    if ((url.pathname === '/admin' || url.pathname === '/admin/kassa') && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
      return req.method === 'HEAD' ? res.end() : fs.createReadStream(path.join(__dirname, url.pathname === '/admin' ? 'panel.html' : 'admin.html')).pipe(res);
    }
    if (['/api/admin/history', '/api/admin/customers', '/api/admin/reviews', '/api/admin/report', '/api/admin/settings', '/api/admin/cashback', '/api/admin/review/hide'].includes(url.pathname)) return panelApi(req, res, url);
    if (url.pathname === '/api/admin/orders') {
      if (!keyOk(url.searchParams.get('k'))) return send(res, 401, { ok: false });
      const list = [...orders.values()].filter((o) => o.view).sort((a, b) => b.view.at - a.view.at).slice(0, 60)
        .map((o) => ({ no: o.no, chatId: o.chatId, status: o.status, stage: o.stage, by: o.by, n: o.n, ...o.view }));
      return send(res, 200, { ok: true, now: Date.now(), orders: list });
    }
    if (req.method === 'POST' && url.pathname === '/api/admin/act') {
      let b; try { b = JSON.parse(await readBody(req, 4096)); } catch { return send(res, 400, { ok: false }); }
      if (!keyOk(b.k)) return send(res, 401, { ok: false });
      const o = orders.get(+b.no);
      if (!o) return send(res, 404, { ok: false, error: 'Buyurtma topilmadi' });
      if (b.act === 'a' || b.act === 'x') { const r = await decide(o.no, o.chatId, b.act === 'a', 'Kassa', null); return send(res, 200, r); }
      if (ST[b.act]) { await setStage(o.no, o.chatId, b.act, null); return send(res, 200, { ok: true }); }
      return send(res, 400, { ok: false });
    }
    if (req.method === 'POST' && url.pathname === '/api/order') {
      let body; try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { ok: false, error: "Noto'g'ri so'rov" }); }
      const user = checkInitData(body.initData);
      if (!user || !user.id) return send(res, 401, { ok: false, error: 'Botni qayta oching' });
      const last = lastOrderAt.get(user.id) || 0;
      if (Date.now() - last < 15000) return send(res, 429, { ok: false, error: 'Biroz kuting' });
      try { lastOrderAt.set(user.id, Date.now()); const r = await newOrder(user, body); return send(res, 200, { ok: true, ...r }); }
      catch (e) { lastOrderAt.delete(user.id); return send(res, 400, { ok: false, error: e.message }); }
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
      if (PUBLIC.has(name)) {
        const ext = path.extname(name);
        res.writeHead(200, { 'Content-Type': TYPES[ext], 'Cache-Control': ext === '.webp' ? 'public, max-age=604800' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
        return req.method === 'HEAD' ? res.end() : fs.createReadStream(path.join(__dirname, name)).pipe(res);
      }
    }
    send(res, 404, { ok: false });
  } catch (e) { log('http', e.message); if (!res.headersSent) send(res, 500, { ok: false, error: 'Server xatosi' }); }
});

function initClub(n) { // kabinet/keshbek jadvallari
  CLUB.init(BRON.db()).then(() => { log('club db: ok'); CA.use(BRON.db()); return restoreOrders().catch((e) => log('restore', e.message)); }).catch((e) => { log('club db xato:', e.message); if (n < 20) setTimeout(() => initClub(n + 1), Math.min(60, 5 * n) * 1000); });
}
(function initDb(n) { // baza uyg'onguncha qayta urinadi
  BRON.init(env('DATABASE_URL')).then(async (ok) => { log('bron db:', ok ? 'ok' : "DATABASE_URL yo'q — bron o'chiq"); if (ok) initClub(1); })
    .catch((e) => { log('bron db xato:', String(e.message).replace(/postgres(ql)?:\/\/\S+/g, 'postgres://***')); setTimeout(() => initDb(n + 1), Math.min(60, 5 * n) * 1000); });
})(1);
server.listen(PORT, () => { log(`server :${PORT}`, 'admins:', ADMINS.length, 'url:', BASE || '-'); setup(); });
process.on('unhandledRejection', (e) => log('unhandled', e && e.message));
