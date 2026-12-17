/* Movarounnahr — funksiyalarni yoqish/o'chirish.
   Kod o'chirilmagan: kerak bo'lganda Render → Environment'da qiymatni 1 qilib qo'yish kifoya.

   FEATURE_PAY=1   — onlayn to'lov (Payme, Click, karta ulash). O'chiq bo'lsa: faqat naqd.
   FEATURE_BRON=1  — joy (xona) band qilish: botda tugma, Mini App, admin paneldagi grafik.
   POSTER_TOKEN    — Poster API tokeni. Qo'yilsa, onlayn zakazlar Posterga tushadi (poster.js). */
const on = (v, def) => (v == null || String(v).trim() === '' ? def : /^(1|true|on|yes|ha)$/i.test(String(v).trim()));

const F = {
  pay: on(process.env.FEATURE_PAY, false),
  bron: on(process.env.FEATURE_BRON, false),
};
F.pub = () => ({ pay: F.pay, bron: F.bron });
module.exports = F;
