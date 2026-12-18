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
const FEAT = require('./features.js');
const POSTER = require('./poster.js');
const CLUB = require('./club.js');
const PAY = require('./pay.js');
const PANEL = require('./panel.js');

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
const somRu = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' сум';
const smL = (l, n) => (l === 'ru' ? somRu(n) : som(n));
const I18 = require('./i18n.js'); // mijoz tili: uz / ru (taom nomlari tarjimasi)
async function langOf(id) { if (!id) return 'uz'; const l = await CLUB.getLang(id).catch(() => null); return l === 'ru' ? 'ru' : 'uz'; }
const app = (l, hash = '') => `${BASE}/?lang=${l === 'ru' ? 'ru' : 'uz'}${hash}`;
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
      if (v < x.min || v > MENU.MAXG || v % 100) throw new Error(`${x.n}: og'irlik noto'g'ri`);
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

/* ---------- buyurtmalar va eslatmalar ----------
   Naqd buyurtma darhol choyxonaga ketadi. Onlayn (Payme / Click / ulangan karta) buyurtma
   faqat to'lov tasdiqlangandan keyin choyxonaga ketadi; 30 daqiqada to'lanmasa bekor bo'ladi. */
const orders = new Map(); // no -> {no, chatId, text, status, adminMsgs:[{chat,id}], reminders:[{chat,id}], n, timer, view}
const lastOrderAt = new Map();
let orderSeq = 1000 + (Math.floor(Date.now() / 60000) % 8000); // baza yo'q bo'lganda
const kbNew = (o) => ({ inline_keyboard: [[{ text: '✅ Qabul qilish', callback_data: `a:${o.no}:${o.chatId}` }], [{ text: '❌ Bekor qilish', callback_data: `x:${o.no}:${o.chatId}` }]] });
const kbStatus = (no, chatId) => ({ inline_keyboard: [[{ text: '👨‍🍳 Tayyorlanmoqda', callback_data: `s:${no}:${chatId}:c` }, { text: "🚗 Yo'lda", callback_data: `s:${no}:${chatId}:r` }], [{ text: '📦 Yetkazildi', callback_data: `s:${no}:${chatId}:d` }]] });
const ST_RU = { c: ['👨‍🍳 Готовится', 'Наши повара готовят ваш заказ 🔥'], r: ['🚗 В пути', 'Курьер выехал и скоро будет у вас!'], d: ['📦 Доставлен', 'Приятного аппетита! Спасибо, что выбрали Movarounnahr 🙏'] };
const ST = { c: ["👨‍🍳 Tayyorlanmoqda", 'Oshpazlarimiz buyurtmangizni tayyorlayapti 🔥'], r: ["🚗 Yo'lda", "Kuryer yo'lga chiqdi, tez orada yetib boradi!"], d: ['📦 Yetkazildi', "Yoqimli ishtaha! Movarounnahr'ni tanlaganingiz uchun rahmat 🙏"] };
const PAY_TXT = { cash: '💵 Naqd (kuryerga)', payme: '💳 Payme — TO\'LANGAN', click: '💳 Click — TO\'LANGAN', card: '💳 Ulangan karta — TO\'LANGAN' };
const PAY_SHORT = { cash: 'Naqd', payme: 'Payme', click: 'Click', card: 'Karta' };
const PAY_SHORT_RU = { cash: 'Наличные', payme: 'Payme', click: 'Click', card: 'Карта' };

async function remind(o) {
  if (o.status !== 'new') return stopRemind(o);
  if (CLUB.enabled()) { const r = await CLUB.getOrder(o.no).catch(() => null); if (r && r.status !== 'new') { o.status = r.status; clearReminders(o); return stopRemind(o); } }
  o.n += 1;
  clearReminders(o);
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
function clearReminders(o) { for (const m of o.reminders) safe(tg('deleteMessage', { chat_id: m.chat, message_id: m.id })); o.reminders = []; }
function stopRemind(o) { clearInterval(o.timer); o.timer = null; }

/* bazadagi yozuvdan xabar matnini yig'ish (server qayta ishga tushsa ham ishlaydi) */
function orderView(r) {
  const f = r.form || {};
  return { name: f.name || '', phone: f.phone || '', addr: f.addr || '', user: f.user || '', time: f.time || 'Hozir', pay: PAY_SHORT[r.pay_method] || 'Naqd', payMethod: r.pay_method, paid: r.pay_status === 'paid',
    note: f.note || '', lines: r.lines || [], gifts: r.gifts || 0, fee: r.fee, used: r.cb_used, total: r.total, at: new Date(r.created_at).getTime() };
}
function orderText(no, v) {
  return `🔔 <b>YANGI BUYURTMA №${no}</b>\n\n👤 <b>${esc(v.name)}</b>${v.user ? ` (@${esc(v.user)})` : ''}\n📞 ${esc(v.phone)}\n📍 ${esc(v.addr)}\n🕒 ${esc(v.time)}\n${PAY_TXT[v.payMethod] || PAY_TXT.cash}\n\n` +
    v.lines.map((l) => `• ${esc(l.txt)} — ${som(l.sum)}`).join('\n') +
    (v.gifts ? `\n🎁 Qalampir sho'rva × ${v.gifts} (sovg'a)` : '') +
    `\n\nDostavka: ${v.fee ? som(v.fee) : 'bepul'}` + (v.used ? `\n💚 Keshbekdan: −${som(v.used)}` : '') +
    `\n<b>${v.payMethod && v.payMethod !== 'cash' ? "To'langan" : "Kuryerga to'lanadi"}: ${som(v.total)}</b>` + (v.note ? `\n💬 ${esc(v.note)}` : '');
}

/* buyurtmani choyxonaga yuborish: Telegram adminlar + eslatmalar (panel bazadan o'zi ko'radi) */
async function dispatch(no, chatId, v, willEarn, pct) {
  if (orders.has(no)) return;
  const o = { no, chatId, total: v.total, status: 'new', stage: '', by: '', adminMsgs: [], reminders: [], n: 0, timer: null, view: v };
  o.text = orderText(no, v);
  for (const [k, x] of orders) if (Date.now() - (x.view ? x.view.at : 0) > 86400e3 && x.status !== 'new') orders.delete(k);
  orders.set(no, o);
  if (!ADMINS.length) log('DIQQAT: ADMIN_IDS bo\'sh — buyurtma Telegram adminga bormaydi (panelda ko\'rinadi)');
  for (const chat of ADMINS) {
    const m = await safe(tg('sendMessage', { chat_id: chat, text: o.text, parse_mode: 'HTML', reply_markup: kbNew(o) }));
    if (m) o.adminMsgs.push({ chat, id: m.message_id });
  }
  o.timer = setInterval(() => remind(o).catch((e) => log('remind', e.message)), REMIND_MS);
  const lg = await langOf(chatId);
  if (lg === 'ru') {
    const paidRu = v.payMethod && v.payMethod !== 'cash' ? `💳 Оплачено (${PAY_SHORT_RU[v.payMethod] || PAY_SHORT[v.payMethod]}): <b>${somRu(v.total)}</b>` : `💵 Оплата курьеру: <b>${somRu(v.total)}</b>`;
    await safe(tg('sendMessage', { chat_id: chatId, parse_mode: 'HTML', text: `✅ Ваш заказ <b>№${no}</b> отправлен в чайхану!\n\n` + v.lines.map((l) => `• ${esc(I18.tr(l.txt))}`).join('\n') + (v.gifts ? `\n🎁 Шурпа с перцем — в подарок` : '') + (v.used ? `\n💚 Оплачено кэшбэком: ${somRu(v.used)}` : '') + `\n\n${paidRu}` + (willEarn ? `\n💚 После доставки начислим <b>+${somRu(willEarn)}</b> кэшбэка (${pct}%)` : '') + `\n\nКак только чайхана примет заказ, мы сообщим здесь.` }));
  } else {
  const paidLine = v.payMethod && v.payMethod !== 'cash' ? `💳 To'landi (${PAY_SHORT[v.payMethod]}): <b>${som(v.total)}</b>` : `💵 Kuryerga to'lanadi: <b>${som(v.total)}</b>`;
  await safe(tg('sendMessage', { chat_id: chatId, parse_mode: 'HTML', text: `✅ Buyurtmangiz <b>№${no}</b> choyxonaga yuborildi!\n\n` + v.lines.map((l) => `• ${esc(l.txt)}`).join('\n') + (v.gifts ? `\n🎁 Qalampir sho'rva — sovg'a` : '') + (v.used ? `\n💚 Keshbekdan to'landi: ${som(v.used)}` : '') + `\n\n${paidLine}` + (willEarn ? `\n💚 Yetkazilgach <b>+${som(willEarn)}</b> keshbek tushadi (${pct}%)` : '') + `\n\nChoyxona qabul qilishi bilan shu yerda xabar beramiz.` }));
  }
  log('order', no, v.total, v.payMethod || 'cash');
  if (POSTER.enabled()) POSTER.sendOrder(no, v).catch((e) => log('poster', e.message));
}

/* onlayn to'lov tasdiqlandi (Payme / Click / karta / sinov) */
async function onPaid(no, provider) {
  const r = await CLUB.markPaid(no);
  if (!r) return false;
  const v = orderView(r);
  const pct = CLUB.pctFor(r.pay_method);
  await dispatch(r.no, r.telegram_id, v, Math.round((r.total * pct) / 100), pct);
  log('paid', no, provider);
  return true;
}
async function onCancelUnpaid(no) {
  const r = await CLUB.dropUnpaid(no);
  if (r && (await langOf(r.telegram_id)) === 'ru') return safe(tg('sendMessage', { chat_id: r.telegram_id, text: `❌ Оплата заказа №${no} не прошла, заказ отменён.${r.cb_used ? `\n💚 ${somRu(r.cb_used)} кэшбэка возвращено.` : ''}\nПопробуйте ещё раз или выберите оплату наличными.` }));
  if (r) safe(tg('sendMessage', { chat_id: r.telegram_id, text: `❌ Buyurtma №${no} uchun to'lov o'tmadi, buyurtma bekor qilindi.${r.cb_used ? `\n💚 ${som(r.cb_used)} keshbek qaytarildi.` : ''}\nQayta urinib ko'ring yoki naqd to'lovni tanlang.` }));
}
async function onRefund(no) { // Payme to'langan pulni qaytardi
  const r = await CLUB.getOrder(no);
  if (r && r.status === 'new') await decide(no, r.telegram_id, false, 'Payme qaytardi', null);
  for (const chat of ADMINS) safe(tg('sendMessage', { chat_id: chat, text: `↩️ Payme buyurtma №${no} pulini mijozga qaytardi.` }));
}
const payHooks = { getOrder: (no) => CLUB.getOrder(no), onPaid, onCancelUnpaid, onRefund };

async function newOrder(user, body) {
  const f = body.form || {};
  const name = String(f.name || '').slice(0, 60).trim(), phone = String(f.phone || '').slice(0, 30).trim(), addr = String(f.addr || '').slice(0, 200).trim();
  if (name.length < 2 || phone.replace(/\D/g, '').length < 9 || addr.length < 4) throw new Error("Ism, telefon va manzilni to'ldiring");
  const pr = priceOrder(body.items);
  const M = PAY.methods();
  const method = FEAT.pay && ['cash', 'payme', 'click', 'card'].includes(body.pay) ? body.pay : 'cash';
  if (method !== 'cash' && !CLUB.enabled()) throw new Error("Onlayn to'lov vaqtincha ishlamayapti. Naqd to'lovni tanlang");
  if ((method === 'payme' && !M.payme) || (method === 'click' && !M.click) || (method === 'card' && !M.cardSave)) throw new Error("Bu to'lov usuli hozir ishlamayapti");
  let card = null;
  if (method === 'card') { card = await CLUB.getCard(user, body.cardId); if (!card) throw new Error('Karta topilmadi'); }
  const form = { name, phone, addr, time: String(f.time || 'Hozir').slice(0, 30), pay: PAY_SHORT[method], note: String(f.note || '').slice(0, 300) };
  let cb = null;
  if (CLUB.enabled()) {
    try { cb = await CLUB.createOrder(user, pr, form, !!body.useCashback, method); }
    catch (e) { log('club order', e.message); if (method !== 'cash') throw new Error("Server band, qayta urinib ko'ring"); cb = null; }
  }
  const no = cb ? cb.no : ++orderSeq;
  const total = cb ? cb.total : pr.total;
  const v = { ...form, user: user.username || '', payMethod: method, paid: false, lines: pr.lines, gifts: pr.gifts, fee: pr.fee, used: cb ? cb.used : 0, total, at: Date.now() };
  const out = { no, total, used: v.used, willEarn: cb ? cb.willEarn : 0, pct: cb ? cb.pct : 0, pay: method };
  if (method === 'cash') { await dispatch(no, user.id, v, out.willEarn, out.pct); return out; }
  const back = BASE ? `${BASE}/paid/${no}` : '';
  if (method === 'card') {
    try { await PAY.chargeCard(card.token, no, total); }
    catch (e) { await CLUB.dropUnpaid(no).catch(() => {}); throw new Error("Kartadan to'lab bo'lmadi: " + e.message); }
    await onPaid(no, 'card');
    return { ...out, paid: true };
  }
  if (M.demo) return { ...out, demo: true };
  return { ...out, payUrl: method === 'payme' ? PAY.paymeLink(no, total, back) : PAY.clickLink(no, total, back) };
}

/* ---------- qabul / bekor / holat (bot, kassa sahifasi va admin panel uchun umumiy) ---------- */
async function decide(no, chatId, ok, whoName, src) {
  const o = orders.get(no);
  if (CLUB.enabled()) {
    const r = await CLUB.getOrder(no).catch(() => null);
    if (r) {
      if (r.status !== 'new') return { ok: false, msg: `Allaqachon: ${r.status === 'ok' ? 'qabul qilingan' + (r.accepted_by ? ' (' + r.accepted_by + ')' : '') : r.status === 'cancel' ? 'bekor qilingan' : "to'lanmagan"}` };
      chatId = r.telegram_id;
    }
  } else if (o && o.status !== 'new') return { ok: false, msg: `Allaqachon: ${o.status === 'ok' ? 'qabul qilingan' : 'bekor qilingan'}` };
  let back = 0;
  if (CLUB.enabled()) {
    if (ok) { const a = await CLUB.accept(no, whoName).catch((e) => { log('club', e.message); return null; }); if (!a && (await CLUB.getOrder(no).catch(() => null))) return { ok: false, msg: 'Allaqachon hal qilingan' }; }
    else { const c = await CLUB.cancelled(no, whoName).catch((e) => { log('club', e.message); return { back: 0, row: null }; }); back = c.back; }
  }
  if (o) { o.status = ok ? 'ok' : 'cancel'; o.by = String(whoName).slice(0, 40); stopRemind(o); clearReminders(o); }
  const mark = `\n\n${ok ? '✅ <b>Qabul qilindi</b>' : '❌ <b>Bekor qilindi</b>'} · ${esc(whoName)} · ${hhmm()}`;
  const msgs = o ? o.adminMsgs : src ? [{ chat: src.chat, id: src.id }] : [];
  const baseText = o ? o.text : esc((src && src.text) || '');
  for (const am of msgs) safe(tg('editMessageText', { chat_id: am.chat, message_id: am.id, text: baseText + mark, parse_mode: 'HTML', reply_markup: ok ? kbStatus(no, chatId) : undefined }));
  if (src && !msgs.some((x) => x.id === src.id && x.chat === src.chat)) safe(tg('deleteMessage', { chat_id: src.chat, message_id: src.id }));
  const paidOnline = o && o.view && o.view.payMethod && o.view.payMethod !== 'cash';
  if ((await langOf(chatId)) === 'ru') await safe(tg('sendMessage', { chat_id: chatId, text: ok ? `✅ Чайхана приняла ваш заказ (№${no})! Скоро всё будет готово.` : `❌ Извините, заказ №${no} отменён.${back ? `\n💚 ${somRu(back)} кэшбэка возвращено на ваш счёт.` : ''}${paidOnline ? '\n💳 Чайхана вернёт оплаченные деньги.' : ''}\nПо вопросам: ${MENU.PHONE}` }));
  else await safe(tg('sendMessage', { chat_id: chatId, text: ok ? `✅ Choyxona buyurtmangizni (№${no}) qabul qildi! Tez orada tayyor bo'ladi.` : `❌ Kechirasiz, buyurtma №${no} bekor qilindi.${back ? `\n💚 ${som(back)} keshbek hisobingizga qaytarildi.` : ''}${paidOnline ? "\n💳 To'langan pul choyxona tomonidan qaytariladi." : ''}\nSavollar uchun: ${MENU.PHONE}` }));
  if (!ok && paidOnline) for (const chat of ADMINS) safe(tg('sendMessage', { chat_id: chat, text: `⚠️ №${no} onlayn to'langan edi (${o.view.pay}). Pulni mijozga Payme/Click kabinetidan qaytaring.` }));
  return { ok: true, msg: ok ? 'Qabul qilindi ✅' : 'Bekor qilindi' };
}
async function setStage(no, chatId, st, src) {
  const o = orders.get(no);
  if (o) o.stage = st;
  if (CLUB.enabled()) { const r = await CLUB.getOrder(no).catch(() => null); if (r) { chatId = r.telegram_id; if (r.stage === st) return; } }
  const lg = await langOf(chatId), S = lg === 'ru' ? ST_RU : ST;
  await safe(tg('sendMessage', { chat_id: chatId, text: `${S[st][0]} — №${no}\n${S[st][1]}` }));
  if (st !== 'd') CLUB.setStage(no, st).catch((e) => log('club', e.message));
  if (st === 'd') {
    const c = await CLUB.delivered(no).catch((e) => { log('club', e.message); return null; });
    if (c && c.earn && (await langOf(c.telegramId)) === 'ru') await safe(tg('sendMessage', { chat_id: c.telegramId, parse_mode: 'HTML', text: `💚 <b>+${somRu(c.earn)} кэшбэка</b> начислено на ваш счёт (${c.pct}%).\nБаланс: <b>${somRu(c.balance)}</b> — в следующих заказах им можно оплатить до ${CLUB.CB.maxUse}% суммы.` }));
    else if (c && c.earn) await safe(tg('sendMessage', { chat_id: c.telegramId, parse_mode: 'HTML', text: `💚 <b>+${som(c.earn)} keshbek</b> hisobingizga tushdi (${c.pct}%).\nBalans: <b>${som(c.balance)}</b> — keyingi buyurtmalarda ${CLUB.CB.maxUse}% gacha ishlatishingiz mumkin.` }));
    if (BASE) await safe(tg('sendMessage', { chat_id: chatId, text: lg === 'ru' ? 'Понравилась еда? Оставьте оценку за минуту — это очень поможет чайхане 🙏' : `Taom yoqdimi? Bir daqiqada baho qoldiring — bu choyxonaga juda yordam beradi 🙏`, reply_markup: { inline_keyboard: [[{ text: lg === 'ru' ? '⭐️ Оставить оценку' : '⭐️ Baho qoldirish', web_app: { url: app(lg, `#review-${no}`) } }]] } }));
    const done = { inline_keyboard: [[{ text: `📦 Yetkazildi · ${hhmm()}`, callback_data: 'n' }]] };
    const msgs = o ? o.adminMsgs : src ? [src] : [];
    for (const am of msgs) safe(tg('editMessageReplyMarkup', { chat_id: am.chat, message_id: am.id, reply_markup: done }));
  }
}

/* server qayta ishga tushsa: qabul qilinmagan buyurtmalar uchun eslatmalar qayta yoqiladi */
async function restorePending() {
  const r = await CLUB.db().query("SELECT * FROM orders WHERE status = 'new' AND created_at > now() - interval '12 hours'");
  for (const x of r.rows) {
    if (orders.has(x.no)) continue;
    const v = orderView(x);
    const o = { no: x.no, chatId: x.telegram_id, total: x.total, status: 'new', stage: '', by: '', adminMsgs: [], reminders: [], n: 0, timer: null, view: v, text: orderText(x.no, v) };
    orders.set(x.no, o);
    o.timer = setInterval(() => remind(o).catch((e) => log('remind', e.message)), REMIND_MS);
  }
  if (r.rows.length) log('restored pending', r.rows.length);
}

/* ---------- bron xabarlari ---------- */
const bronMsgs = new Map(); // bron id -> [{chat,id,text}]
function bronText(b) {
  const who = b.source === 'manual' ? `✍️ Qo'lda: ${esc(b.name || '—')}${b.phone ? ' · ' + esc(b.phone) : ''}` : `👤 ${esc(b.name || 'Mehmon')}${b.username ? ' (@' + esc(b.username) + ')' : ''}${b.telegramId ? ` · <a href="tg://user?id=${b.telegramId}">yozish</a>` : ''}`;
  return `🪑 <b>YANGI BRON №${b.id}</b>\n\n🚪 <b>${b.room}-xona</b> · ${esc(BRON.TYPES[b.type].label)}\n📅 ${dTxt(b.date)} · ${SLOT_TXT[b.slot]}\n👥 <b>${b.guests} kishi</b> · ${b.serving ? '🍽 servirovka bilan' : 'servirovkasiz'}\n${who}${b.note ? '\n💬 ' + esc(b.note) : ''}`;
}
const panelUrl = (kind, q = '') => `${BASE}/admin${kind === 'bron' ? '/bron' : ''}?k=${ADMIN_KEY}${q}`;
const adminKb = () => ({ keyboard: [[{ text: '🧾 Buyurtmalar paneli', web_app: { url: panelUrl('kassa') } }, ...(FEAT.bron ? [{ text: '🗓 Bronlar paneli', web_app: { url: panelUrl('bron') } }] : [])]], resize_keyboard: true, is_persistent: true });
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
const LANG_CMD = /^\/(lang|til|language|язык)(@\S+)?$/i;
const langPicker = (chat) => tg('sendMessage', { chat_id: chat, text: '🌐 Tilni tanlang\nВыберите язык', reply_markup: { inline_keyboard: [[{ text: "🇺🇿 O'zbekcha", callback_data: 'lang:uz' }, { text: '🇷🇺 Русский', callback_data: 'lang:ru' }]] } });
const menuBtn = (chat, l) => (BASE ? safe(tg('setChatMenuButton', { chat_id: chat, menu_button: { type: 'web_app', text: l === 'ru' ? 'Меню' : 'Menyu', web_app: { url: app(l) } } })) : null);
async function sendWelcome(chat, from, l, wasNew) {
  const cu = await CLUB.touch(from).catch((e) => { log('club', e.message); return null; });
  const ru = l === 'ru', adm = isAdmin(from.id);
  if (adm && BASE) await safe(tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: "👨‍💼 <b>Admin panel</b> pastdagi tugmada doim turadi:\n🧾 <b>Buyurtmalar paneli</b> — taom zakazlari" + (FEAT.bron ? "\n🗓 <b>Bronlar paneli</b> — 30 xona grafigi, qo'lda bron qo'shish" : ''), reply_markup: adminKb() }));
  const name = esc(from.first_name || '');
  const text = ru
    ? `Здравствуйте, <b>${name}</b>! 👋\n\nДобро пожаловать в <b>чайхану Movarounnahr</b>.\n\nЧто сделаем?\n🍽 <b>Заказать еду</b> — плов, казан-кабоб, силтама и другое с доставкой домой` + (FEAT.bron ? `\n🪑 <b>Забронировать место</b> — комната для вашей компании: днём или после 18:00` : '')
    : `Assalomu alaykum, <b>${name}</b>! 👋\n\n<b>Movarounnahr choyxonasi</b>ga xush kelibsiz.\n\nNima qilamiz?\n🍽 <b>Taom buyurtma qilish</b> — osh, qozon kabob, siltama va boshqalar uyingizga` + (FEAT.bron ? `\n🪑 <b>Joy band qilish</b> — davrangiz uchun xona: kunduzi yoki 18:00 dan keyin` : '');
  await tg('sendMessage', {
    chat_id: chat, parse_mode: 'HTML',
    text: text + (adm ? '\n\n<i>Siz adminsiz. Buyurtmalar shu chatga keladi. Kompyuterdagi admin panel sayti: /panel</i>' : ''),
    reply_markup: BASE ? { inline_keyboard: [[{ text: ru ? '🍽 Заказать еду' : '🍽 Taom buyurtma qilish', web_app: { url: app(l) } }], ...(FEAT.bron ? [[{ text: ru ? '🪑 Забронировать место' : '🪑 Joy band qilish', web_app: { url: BASE + '/bron' } }]] : []),
      [{ text: ru ? '👤 Личный кабинет' : '👤 Shaxsiy kabinet', web_app: { url: app(l, '#kabinet') } }],
      [{ text: ru ? "🌐 O'zbek tili" : '🌐 Русский язык', callback_data: ru ? 'lang:uz' : 'lang:ru' }],
      ...(adm ? [[{ text: '🧾 Buyurtmalar paneli', web_app: { url: `${BASE}/admin?k=${ADMIN_KEY}` } }, ...(FEAT.bron ? [{ text: '🗓 Bronlar paneli', web_app: { url: `${BASE}/admin/bron?k=${ADMIN_KEY}` } }] : [])]] : [])] } : undefined,
  });
  const isNew = (cu && cu.is_new) || wasNew;
  if (cu && !cu.phone) {
    const t = ru
      ? (isNew ? '✅ Вы зарегистрированы как участник клуба!\n\n' : '') + (FEAT.pay ? `💚 Кэшбэк с каждой покупки: наличными — <b>${CLUB.CB.cash}%</b>, картой — <b>${CLUB.CB.card}%</b>.\n` : `💚 <b>${CLUB.CB.cash}%</b> кэшбэка с каждой покупки.\n`) + '📱 Отправьте свой номер — при заказе не придётся вводить его заново:'
      : (isNew ? "✅ Siz klub a'zosi sifatida ro'yxatdan o'tdingiz!\n\n" : '') + (FEAT.pay ? `💚 Har bir xariddan keshbek: naqd — <b>${CLUB.CB.cash}%</b>, karta bilan — <b>${CLUB.CB.card}%</b>.\n` : `💚 Har bir xariddan <b>${CLUB.CB.cash}%</b> keshbek.\n`) + `📱 Raqamingizni yuboring — buyurtmada qayta yozmaysiz:`;
    await safe(tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: t, reply_markup: { keyboard: [[{ text: ru ? '📱 Отправить контакт' : '📱 Kontaktni yuborish', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } }));
  } else if (cu && cu.cashback > 0) await safe(tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: ru ? `💚 Ваш баланс кэшбэка: <b>${somRu(cu.cashback)}</b>` : `💚 Keshbek balansingiz: <b>${som(cu.cashback)}</b>` }));
}
async function onUpdate(u) {
  if (u.message) {
    const m = u.message, chat = m.chat.id, t = (m.text || '').trim();
    if (m.chat.type !== 'private') return;
    const lg = await langOf(m.from.id), ru = lg === 'ru';
    if (m.contact) {
      if (String(m.contact.user_id || '') !== String(m.from.id)) return tg('sendMessage', { chat_id: chat, text: ru ? 'Пожалуйста, отправьте свой контакт кнопкой ниже.' : "Iltimos, o'zingizning kontaktingizni pastdagi tugma orqali yuboring." });
      await CLUB.touch(m.from, m.contact.phone_number).catch((e) => log('club', e.message));
      return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: ru ? `✅ Спасибо! Номер сохранён: <b>${esc(m.contact.phone_number)}</b>\nТеперь при заказе не нужно вводить телефон. Личный кабинет: /kabinet` : `✅ Rahmat! Raqamingiz saqlandi: <b>${esc(m.contact.phone_number)}</b>\nEndi buyurtma berishda telefonni qayta yozmaysiz. Shaxsiy kabinet: /kabinet`, reply_markup: isAdmin(m.from.id) && BASE ? adminKb() : { remove_keyboard: true } });
    }
    if (LANG_CMD.test(t)) return langPicker(chat);
    if ((t === '/panel' || t.startsWith('/panel@')) && isAdmin(m.from.id)) {
      if (!PANEL.enabled() || !BASE) return tg('sendMessage', { chat_id: chat, text: "Admin panel uchun baza (DATABASE_URL) kerak." });
      return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `🖥 <b>Admin panel</b> — choyxonadagi kompyuterda doim ochiq turadigan sayt:\n${BASE}/panel\n\nLogin va parolni panelning «Xodimlar» bo'limida o'zgartirish mumkin.`, reply_markup: { inline_keyboard: [[{ text: '🌐 Panelni ochish', url: `${BASE}/panel` }], [{ text: '🆘 Parol esdan chiqdi — yangisini berish', callback_data: 'pw' }]] } });
    }
    if ((t === '/kabinet' || t.startsWith('/kabinet@')) && BASE) {
      await CLUB.touch(m.from).catch(() => null);
      if (ru) return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: '👤 <b>Личный кабинет</b>\nБаланс кэшбэка, история заказов' + (FEAT.bron ? ', ваши брони' : '') + ' и ваши отзывы.', reply_markup: { inline_keyboard: [[{ text: '👤 Открыть кабинет', web_app: { url: app(lg, '#kabinet') } }]] } });
      return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: '👤 <b>Shaxsiy kabinet</b>\nKeshbek balansi, buyurtmalar tarixi' + (FEAT.bron ? ', bronlaringiz' : '') + ' va sharhlaringiz.', reply_markup: { inline_keyboard: [[{ text: '👤 Kabinetni ochish', web_app: { url: app(lg, '#kabinet') } }]] } });
    }
    if ((t === '/myid' || t.startsWith('/myid@')) && ru) return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `Ваш Telegram ID: <code>${m.from.id}</code>\n${isAdmin(m.from.id) ? '✅ Вы администратор.' : 'Чтобы стать администратором, этот номер нужно добавить в ADMIN_IDS.'}` });
    if (t === '/myid' || t.startsWith('/myid@')) return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `Sizning Telegram ID: <code>${m.from.id}</code>\n${isAdmin(m.from.id) ? '✅ Siz adminsiz.' : 'Admin qilish uchun shu raqamni ADMIN_IDS ga qo\'shing.'}` });
    if ((t === '/kassa' || t.startsWith('/kassa@')) && isAdmin(m.from.id) && BASE) {
      const link = `${BASE}/admin?k=${ADMIN_KEY}`;
      return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: "🔔 <b>Kassa sahifasi</b>\n\nChoyxonadagi telefon yoki planshetda oching. Zakaz kelsa, <b>Qabul qilish</b> bosilmaguncha baland ovozda chalib turadi.\n\n• Brauzerda (Chrome/Safari) ochish tavsiya qilinadi\n• Ekran o'chmasin, quvvatga ulab qo'ying\n• Havolani begonalarga bermang", reply_markup: { inline_keyboard: [[{ text: '🌐 Brauzerda ochish', url: link }], [{ text: '📱 Telegram ichida ochish', web_app: { url: link } }]] } });
    }
    if ((t === '/bron' || t.startsWith('/bron@')) && isAdmin(m.from.id) && BASE && FEAT.bron) {
      const link = `${BASE}/admin/bron?k=${ADMIN_KEY}`;
      return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: "🗓 <b>Bronlar jadvali</b>\n\n30 ta xona, kunduzi va kechqurun. Bo'sh katakni bossangiz qo'lda bron qo'shasiz, band katakni bossangiz bekor qilasiz.\n\n• Havolani begonalarga bermang", reply_markup: { inline_keyboard: [[{ text: '🌐 Brauzerda ochish', url: link }], [{ text: '📱 Telegram ichida ochish', web_app: { url: link } }]] } });
    }
    if (/^\/(kassa|bron)(@|$)/.test(t) && !isAdmin(m.from.id) && ru) return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `Этот раздел только для администраторов.\nВаш Telegram ID: <code>${m.from.id}</code>\nЧтобы стать администратором, этот номер нужно добавить в ADMIN_IDS на Render.` });
    if (/^\/(kassa|bron)(@|$)/.test(t) && !isAdmin(m.from.id)) return tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', text: `Bu bo'lim faqat adminlar uchun.\nSizning Telegram ID: <code>${m.from.id}</code>\nAdmin bo'lish uchun shu raqamni Render'dagi ADMIN_IDS ga qo'shish kerak.` });
    if (t.startsWith('/start') || t) {
      const saved = await CLUB.getLang(m.from.id).catch(() => null);
      if (!saved && t.startsWith('/start')) return langPicker(chat); // birinchi marta: avval til tanlanadi
      return sendWelcome(chat, m.from, lg);
    }
  }
  if (u.callback_query) {
    const q = u.callback_query, [k, noS, chatS, st] = String(q.data || '').split(':'), no = +noS, chatId = +chatS;
    if (k === 'lang' && (noS === 'uz' || noS === 'ru')) { // har kim: tilni tanlash
      const l = noS, ru = l === 'ru', chat = q.message ? q.message.chat.id : q.from.id;
      const r = await CLUB.setLang(q.from, l).catch((e) => { log('club', e.message); return null; });
      safe(tg('answerCallbackQuery', { callback_query_id: q.id, text: ru ? 'Русский язык' : "O'zbek tili" }));
      if (q.message && /Tilni tanlang/.test(q.message.text || '')) safe(tg('editMessageText', { chat_id: chat, message_id: q.message.message_id, text: ru ? '✅ Выбран русский язык' : "✅ O'zbek tili tanlandi" }));
      menuBtn(chat, l);
      return sendWelcome(chat, q.from, l, !!(r && r.is_new));
    }
    if (!isAdmin(q.from.id)) return tg('answerCallbackQuery', { callback_query_id: q.id, text: "Ruxsat yo'q", show_alert: true });
    if (k === 'pw') {
      const o = await PANEL.ensureOwner(true);
      safe(tg('sendMessage', { chat_id: q.from.id, parse_mode: 'HTML', text: `🔑 Yangi parol:\nLogin: <code>${o.login}</code>\nParol: <code>${o.password}</code>\n\nEski parol bilan ochilgan panellar qayta kirishni so'raydi.` }));
      return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Yangi parol yuborildi' });
    }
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
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const PUBLIC = new Set(['index.html', 'menu.js', 'i18n.js', 'bron.html', 'emblem.svg', ...fs.readdirSync(__dirname).filter((f) => f.endsWith('.webp'))]);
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
    await safe(tg('setMyCommands', { commands: [{ command: 'start', description: FEAT.bron ? 'Taom buyurtma / Joy band qilish' : 'Taom buyurtma qilish' }, { command: 'kabinet', description: 'Shaxsiy kabinet va keshbek' }, { command: 'lang', description: 'Til / Язык' }, { command: 'myid', description: 'Telegram ID' }] }));
    await safe(tg('setMyCommands', { language_code: 'ru', commands: [{ command: 'start', description: FEAT.bron ? 'Заказ еды / Бронь места' : 'Заказать еду' }, { command: 'kabinet', description: 'Личный кабинет и кэшбэк' }, { command: 'lang', description: 'Язык / Til' }, { command: 'myid', description: 'Telegram ID' }] }));
    await safe(tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Menyu', web_app: { url: BASE } } }));
    for (const a of ADMINS) await safe(tg('setMyCommands', { scope: { type: 'chat', chat_id: a }, commands: [{ command: 'start', description: 'Bosh menyu' }, { command: 'kabinet', description: 'Shaxsiy kabinet' }, { command: 'lang', description: 'Til / Язык' }, { command: 'panel', description: 'Admin panel sayti (login/parol)' }, { command: 'kassa', description: 'Buyurtmalar paneli' }, ...(FEAT.bron ? [{ command: 'bron', description: 'Bronlar paneli (grafik)' }] : []), { command: 'myid', description: 'Telegram ID' }] }));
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
    if (p === '/api/club/lang') { // Mini App ichida til almashtirildi
      const l = b.lang === 'ru' ? 'ru' : 'uz';
      await CLUB.setLang(user, l).catch((e) => log('club', e.message));
      menuBtn(user.id, l);
      return send(res, 200, { ok: true, lang: l });
    }
    if (!CLUB.enabled()) return send(res, 503, { ok: false, error: 'Kabinet vaqtincha ishlamayapti' });
    if (p === '/api/club/me') {
      const [me, br] = await Promise.all([CLUB.profile(user), FEAT.bron && BRON.enabled() ? BRON.mine(user.id).catch(() => []) : []]);
      return send(res, 200, { ok: true, me, bron: br, pay: FEAT.pay ? PAY.methods() : { off: true }, features: FEAT.pub() });
    }
    if (p === '/api/club/order') { // to'lov holatini tekshirish
      const r = await CLUB.getOrder(b.no);
      if (!r || String(r.telegram_id) !== String(user.id)) return send(res, 404, { ok: false, error: 'Buyurtma topilmadi' });
      return send(res, 200, { ok: true, no: r.no, status: r.status, pay: r.pay_method, paid: r.pay_status === 'paid', total: r.total });
    }
    if (p === '/api/club/cancelpay') { // mijoz boshqa to'lov usulini tanladi
      const r = await CLUB.getOrder(b.no);
      if (!r || String(r.telegram_id) !== String(user.id)) return send(res, 404, { ok: false, error: 'Buyurtma topilmadi' });
      await CLUB.dropUnpaid(r.no);
      return send(res, 200, { ok: true });
    }
    if (p === '/api/club/demopay') { // sinov rejimi: haqiqiy pul yo'q
      if (!PAY.methods().demo) return send(res, 403, { ok: false, error: 'Sinov rejimi o\'chirilgan' });
      const r = await CLUB.getOrder(b.no);
      if (!r || String(r.telegram_id) !== String(user.id)) return send(res, 404, { ok: false, error: 'Buyurtma topilmadi' });
      if (b.fail) { await onCancelUnpaid(r.no); return send(res, 200, { ok: true, paid: false }); }
      await onPaid(r.no, 'demo');
      return send(res, 200, { ok: true, paid: true });
    }
    if (p === '/api/club/card/create') {
      if (!PAY.methods().cardSave) return send(res, 503, { ok: false, error: "Karta ulash Payme shartnomasidan keyin ishlaydi" });
      try { const r = await PAY.cardCreate(b.number, b.expire); return send(res, 200, { ok: true, token: r.token, phone: r.phone, wait: r.wait }); }
      catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    if (p === '/api/club/card/verify') {
      try { const c = await PAY.cardVerify(String(b.token || ''), b.code); const saved = await CLUB.saveCard(user, c); return send(res, 200, { ok: true, card: saved }); }
      catch (e) { if (e instanceof CLUB.ClubError) throw e; return send(res, 400, { ok: false, error: e.message }); }
    }
    if (p === '/api/club/card/remove') {
      const r = await CLUB.removeCard(user, b.id);
      if (r) PAY.cardRemove(r.token);
      return send(res, 200, { ok: true });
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

/* ---------- admin panel sayti API (login + parol, cookie) ---------- */
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
function panelOrderOut(r) {
  const f = r.form || {};
  return { no: r.no, status: r.status, stage: r.stage, pay: r.pay_method, payStatus: r.pay_status, total: r.total, sub: r.sub, fee: r.fee, used: r.cb_used, earned: r.cb_earned,
    lines: (r.lines || []).map((l) => { const x = BY[l.id]; return { txt: l.txt, sum: l.sum, id: l.id || '', v: l.v || 0, n: x ? x.n : '', c: x ? x.c : '', kg: !!(x && x.kg) }; }), gifts: r.gifts, name: f.name || '', phone: f.phone || r.c_phone || '', addr: f.addr || '', time: f.time || '', note: f.note || '', user: f.user || '',
    at: r.created_at, paidAt: r.paid_at, by: r.accepted_by, acceptedAt: r.accepted_at, stageAt: r.stage_at, poster: r.poster_id ? { id: +r.poster_id, st: r.poster_status || '' } : null, posterErr: r.poster_error || '' };
}
async function panelApi(req, res, url) {
  const p = url.pathname;
  try {
    if (!PANEL.enabled()) return send(res, 503, { ok: false, error: 'Baza ulanmagan (DATABASE_URL)' });
    if (p === '/api/panel/login' && req.method === 'POST') {
      let b; try { b = JSON.parse(await readBody(req, 2048)); } catch { return send(res, 400, { ok: false }); }
      try {
        const s = await PANEL.login(clientIp(req), b.login, b.password);
        res.setHeader('Set-Cookie', PANEL.cookieHeader(PANEL.sign(s), PANEL.DAYS * 86400));
        return send(res, 200, { ok: true, me: PANEL.pub(s) });
      } catch (e) { return send(res, 401, { ok: false, error: e.message }); }
    }
    if (p === '/api/panel/logout') { res.setHeader('Set-Cookie', PANEL.cookieHeader('', 0)); return send(res, 200, { ok: true }); }
    const me = await PANEL.current(req);
    if (!me) return send(res, 401, { ok: false, error: 'Kirish kerak' });
    const owner = me.role === 'owner';
    if (req.method === 'GET') {
      if (p === '/api/panel/me') return send(res, 200, { ok: true, cats: MENU.CATS.map((c) => [c[0], c[1]]), me: PANEL.pub(me), bronKey: ADMIN_KEY, pay: FEAT.pay ? PAY.methods() : { off: true }, features: FEAT.pub(), poster: POSTER.status(), phone: MENU.PHONE, bot: setupInfo.bot || '' });
      if (p === '/api/panel/orders') {
        const [list, stats] = await Promise.all([CLUB.panelOrders(+url.searchParams.get('hours') || 24), CLUB.panelStats()]);
        return send(res, 200, { ok: true, now: Date.now(), orders: list.map(panelOrderOut), stats });
      }
      if (p === '/api/panel/customers') return send(res, 200, { ok: true, list: await CLUB.customers(url.searchParams.get('q')) });
      if (p === '/api/panel/reviews') return send(res, 200, { ok: true, ...(await CLUB.reviews(100, true)) });
      if (p === '/api/panel/staff') return send(res, 200, { ok: true, list: await PANEL.list() });
      if (p === '/api/panel/poster') {
        if (!POSTER.enabled()) return send(res, 200, { ok: true, status: POSTER.status(), items: [], products: [] });
        try { return send(res, 200, { ok: true, status: POSTER.status(), ...(await POSTER.mapping()) }); } catch (e) { return send(res, 200, { ok: true, status: { ...POSTER.status(), lastError: e.message }, items: [], products: [] }); }
      }
      if (p === '/api/panel/bron') { try { return send(res, 200, { ok: true, types: BRON.TYPES, ...(await BRON.schedule(url.searchParams.get('date') || BRON.today())) }); } catch (e) { if (e instanceof BRON.BronError) return send(res, e.status, { ok: false, error: e.message }); throw e; } }
      if (p === '/api/panel/bron/month') { try { return send(res, 200, { ok: true, ...(await BRON.month(url.searchParams.get('ym') || BRON.today().slice(0, 7))) }); } catch (e) { if (e instanceof BRON.BronError) return send(res, e.status, { ok: false, error: e.message }); throw e; } }
      return send(res, 404, { ok: false });
    }
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    let b; try { b = JSON.parse(await readBody(req, 4096)); } catch { return send(res, 400, { ok: false }); }
    if (p === '/api/panel/act') {
      const r = await CLUB.getOrder(b.no);
      if (!r) return send(res, 404, { ok: false, error: 'Buyurtma topilmadi' });
      if (b.act === 'a' || b.act === 'x') return send(res, 200, await decide(r.no, r.telegram_id, b.act === 'a', me.name, null));
      if (ST[b.act]) { if (r.status !== 'ok') return send(res, 400, { ok: false, error: 'Avval qabul qiling' }); await setStage(r.no, r.telegram_id, b.act, null); return send(res, 200, { ok: true }); }
      return send(res, 400, { ok: false });
    }
    if (p.startsWith('/api/panel/bron/')) {
      try {
        if (p === '/api/panel/bron/create') { const x = await BRON.create(b, { source: 'manual', admin: me.name }); if (x.slot === 'day' || x.slot === 'evening') bronCreated(x).catch(() => {}); return send(res, 200, { ok: true, bron: x }); }
        if (p === '/api/panel/bron/cancel') { const x = await BRON.cancel(b.id, { admin: me.name }); if (x.slot === 'day' || x.slot === 'evening') bronCancelled(x, me.name); return send(res, 200, { ok: true }); }
        if (p === '/api/panel/bron/finish') { await BRON.finish(b.id, me.name); return send(res, 200, { ok: true }); }
        if (p === '/api/panel/bron/close') { await BRON.setClosed(b.room, !!b.closed); return send(res, 200, { ok: true }); }
      } catch (e) { if (e instanceof BRON.BronError) return send(res, e.status, { ok: false, error: e.message }); throw e; }
      return send(res, 404, { ok: false });
    }
    if (p === '/api/panel/review') { await CLUB.hideReview(b.id, !!b.hidden); return send(res, 200, { ok: true }); }
    if (p === '/api/panel/password') {
      try { await PANEL.login(clientIp(req), me.login, b.old); } catch (e) { return send(res, 400, { ok: false, error: "Joriy parol noto'g'ri" }); }
      let s;
      try { s = await PANEL.changeOwn(me.id, { login: b.login, password: b.password || '' }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
      res.setHeader('Set-Cookie', PANEL.cookieHeader(PANEL.sign(s), PANEL.DAYS * 86400));
      return send(res, 200, { ok: true, me: PANEL.pub(s) });
    }
    if (p === '/api/panel/poster/retry') {
      if (!POSTER.enabled()) return send(res, 400, { ok: false, error: "Poster ulanmagan" });
      const r = await CLUB.getOrder(+b.no).catch(() => null); if (!r) return send(res, 404, { ok: false, error: 'Zakaz topilmadi' });
      const id = await POSTER.retry(r.no, orderView(r));
      return id ? send(res, 200, { ok: true, id }) : send(res, 400, { ok: false, error: POSTER.status().lastError || "Posterga yuborib bo'lmadi" });
    }
    if (!owner) return send(res, 403, { ok: false, error: 'Faqat rahbar uchun' });
    if (p === '/api/panel/poster/map') {
      if (!POSTER.enabled()) return send(res, 400, { ok: false, error: "Poster ulanmagan" });
      try { return send(res, 200, { ok: true, status: POSTER.status(), ...(await POSTER.saveMapping(b.list)) }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    if (p === '/api/panel/poster/refresh') {
      if (!POSTER.enabled()) return send(res, 400, { ok: false, error: "Poster ulanmagan" });
      try { await POSTER.products(true); return send(res, 200, { ok: true, status: POSTER.status(), ...(await POSTER.mapping()) }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); }
    }
    if (p === '/api/panel/staff/add') { try { return send(res, 200, { ok: true, staff: await PANEL.add(b) }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); } }
    if (p === '/api/panel/staff/remove') { await PANEL.remove(b.id); return send(res, 200, { ok: true }); }
    if (p === '/api/panel/staff/reset') { try { await PANEL.setPassword(Math.round(+b.id), b.password); return send(res, 200, { ok: true }); } catch (e) { return send(res, 400, { ok: false, error: e.message }); } }
    return send(res, 404, { ok: false });
  } catch (e) { log('panel api', e.message); return send(res, 500, { ok: false, error: "Server xatosi" }); }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health') {
      if (TOKEN && setupInfo.webhook !== 'ok') await setup();
      return send(res, 200, { ok: true, token: !!TOKEN, admins: ADMINS.length, managers: MANAGERS.length, url: BASE || null, pending: [...orders.values()].filter((o) => o.status === 'new').length, ...setupInfo, bron: await BRON.ping(), club: CLUB.enabled() ? 'ok' : "o'chiq", panel: PANEL.enabled() ? 'ok' : "o'chiq", pay: PAY.methods(), customers: await CLUB.customersCount().catch(() => 0) });
    }
    if (!FEAT.bron && (url.pathname.startsWith('/api/bron') || url.pathname.startsWith('/api/admin/bron') || url.pathname.startsWith('/api/panel/bron'))) return send(res, 404, { ok: false, error: "Joy band qilish hozircha o'chirilgan" });
    if (!FEAT.pay && (url.pathname.startsWith('/api/pay/') || url.pathname.startsWith('/api/club/card/') || url.pathname === '/api/club/demopay')) return send(res, 404, { ok: false, error: "Onlayn to'lov hozircha o'chirilgan" });
    if (req.method === 'POST' && url.pathname === '/api/poster/webhook') {
      let ok = false; try { ok = await POSTER.webhook(JSON.parse(await readBody(req, 16384)), posterHooks); } catch (e) { log('poster hook', e.message); }
      return send(res, ok ? 200 : 403, ok ? { status: 'accept' } : { ok: false });
    }
    if (url.pathname.startsWith('/api/club/')) return clubApi(req, res, url);
    if (url.pathname.startsWith('/api/panel/')) return panelApi(req, res, url);
    if (url.pathname === '/panel' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
      return req.method === 'HEAD' ? res.end() : fs.createReadStream(path.join(__dirname, 'panel.html')).pipe(res);
    }
    if (req.method === 'POST' && url.pathname === '/api/pay/payme') {
      if (!CLUB.enabled()) return send(res, 200, { error: { code: -32400, message: { uz: 'Baza ishlamayapti', ru: 'Система недоступна', en: 'Unavailable' } }, id: null });
      try { return send(res, 200, await PAY.paymeHandle(await readBody(req, 16384), req.headers.authorization, payHooks)); }
      catch (e) { log('payme', e.message); return send(res, 200, { error: { code: -32400, message: { uz: 'Server xatosi', ru: 'Системная ошибка', en: 'System error' } }, id: null }); }
    }
    if (req.method === 'POST' && (url.pathname === '/api/pay/click/prepare' || url.pathname === '/api/pay/click/complete')) {
      const f = Object.fromEntries(new URLSearchParams(await readBody(req, 8192)));
      if (!CLUB.enabled()) return send(res, 200, { error: -8, error_note: 'Error in request from click' });
      try { return send(res, 200, await PAY.clickHandle(f, url.pathname.endsWith('complete'), payHooks)); }
      catch (e) { log('click', e.message); return send(res, 200, { click_trans_id: f.click_trans_id, merchant_trans_id: f.merchant_trans_id, error: -7, error_note: 'Failed to update user' }); }
    }
    if (/^\/paid\/\d+$/.test(url.pathname) && req.method === 'GET') { // Payme/Click sahifasidan qaytish
      const r = CLUB.enabled() ? await CLUB.getOrder(+url.pathname.split('/')[2]).catch(() => null) : null;
      const ok = r && r.pay_status === 'paid';
      res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
      return res.end(`<!DOCTYPE html><html lang="uz"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Movarounnahr</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#132A1F;color:#EEF6F0;font:17px/1.5 system-ui,sans-serif;text-align:center;padding:24px"><div><div style="font-size:64px">${ok ? '✅' : '⏳'}</div><h1 style="font-size:26px;margin:8px 0">${ok ? "To'lov qabul qilindi" : "To'lov tekshirilmoqda"}</h1><p style="color:#A9C2B2">${ok ? `Buyurtma №${r.no} choyxonaga yuborildi.` : "Bir necha soniyada botga xabar keladi."}<br>Telegram'ga qayting.</p>${setupInfo.bot ? `<a href="https://t.me/${setupInfo.bot.slice(1)}" style="display:inline-block;margin-top:14px;padding:14px 22px;border-radius:999px;background:#A8E0B4;color:#0F2A1C;font-weight:800;text-decoration:none">Botga qaytish</a>` : ''}</div></body></html>`);
    }
    if (url.pathname.startsWith('/api/bron') || url.pathname.startsWith('/api/admin/bron')) return bronApi(req, res, url);
    if (!FEAT.bron && (url.pathname === '/bron' || url.pathname === '/admin/bron')) { res.writeHead(302, { Location: '/' }); return res.end(); }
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
    if (url.pathname === '/admin' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
      return req.method === 'HEAD' ? res.end() : fs.createReadStream(path.join(__dirname, 'admin.html')).pipe(res);
    }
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
        res.writeHead(200, { 'Content-Type': TYPES[ext], 'Cache-Control': ext === '.webp' || ext === '.svg' ? 'public, max-age=604800' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
        return req.method === 'HEAD' ? res.end() : fs.createReadStream(path.join(__dirname, name)).pipe(res);
      }
    }
    send(res, 404, { ok: false });
  } catch (e) { log('http', e.message); if (!res.headersSent) send(res, 500, { ok: false, error: 'Server xatosi' }); }
});

/* Poster kassasida qabul/rad qilinsa — bot va panelda ham shunday bo'ladi */
const posterHooks = {
  accepted: async (no) => { const r = await decide(no, 0, true, 'Poster (kassa)'); log('poster qabul', no, r && r.ok !== false ? 'ok' : (r && r.msg)); },
  cancelled: async (no) => { const r = await decide(no, 0, false, 'Poster (kassa)'); log('poster rad', no, r && r.ok !== false ? 'ok' : (r && r.msg)); },
};
function initClub(n) { // kabinet/keshbek jadvallari
  CLUB.init(BRON.db()).then(async () => {
    log('club db: ok');
    await PAY.init(BRON.db()); await PANEL.init(BRON.db(), TOKEN || env('PANEL_SECRET'));
    if (await PANEL.applyEnvOwner(env('PANEL_LOGIN'), env('PANEL_PASSWORD'))) log('panel: rahbar login/paroli Environment dan qo\'yildi');
    log('pay:', JSON.stringify(PAY.methods()), 'panel: ok');
    await restorePending().catch((e) => log('restore', e.message));
    if (await POSTER.init(BRON.db(), MENU).catch((e) => { log('poster init', e.message); return false; })) { POSTER.startPolling(posterHooks); log('poster: yoqilgan, spot', POSTER.status().spot); }
    log('funksiyalar:', JSON.stringify(FEAT.pub()), 'poster:', POSTER.status().on ? 'token bor' : "token yo'q");
    setInterval(() => CLUB.expireUnpaid(30).then((list) => list.forEach(async (r) => safe(tg('sendMessage', { chat_id: r.telegram_id, text: (await langOf(r.telegram_id)) === 'ru' ? `⌛ Заказ №${r.no} не был оплачен за 30 минут и отменён.${r.cb_used ? `\n💚 ${somRu(r.cb_used)} кэшбэка возвращено.` : ''}` : `⌛ Buyurtma №${r.no} 30 daqiqada to'lanmadi va bekor qilindi.${r.cb_used ? `\n💚 ${som(r.cb_used)} keshbek qaytarildi.` : ''}` })))).catch((e) => log('expire', e.message)), 60e3);
  }).catch((e) => { log('club db xato:', e.message); if (n < 20) setTimeout(() => initClub(n + 1), Math.min(60, 5 * n) * 1000); });
}
(function initDb(n) { // baza uyg'onguncha qayta urinadi
  BRON.init(env('DATABASE_URL')).then(async (ok) => { log('bron db:', ok ? 'ok' : "DATABASE_URL yo'q — bron o'chiq"); if (ok) initClub(1); })
    .catch((e) => { log('bron db xato:', String(e.message).replace(/postgres(ql)?:\/\/\S+/g, 'postgres://***')); setTimeout(() => initDb(n + 1), Math.min(60, 5 * n) * 1000); });
})(1);
server.listen(PORT, () => { log(`server :${PORT}`, 'admins:', ADMINS.length, 'url:', BASE || '-'); setup(); });
process.on('unhandledRejection', (e) => log('unhandled', e && e.message));
