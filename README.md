# Movarounnahr choyxona — Telegram bot + Mini App

Bitta Node.js server: bot, taom buyurtma sahifasi (menyu) va joy band qilish sahifasi.
Bot `/start` da ikkita tugma beradi: **🍽 Taom buyurtma qilish** va **🪑 Joy band qilish**.

## Fayllar
- `menu.js` — **menyu va narxlar** (narxni shu yerda o'zgartiring)
- `index.html` — taom buyurtma sahifasi (menyu)
- `bron.html` — joy band qilish sahifasi (`/bron`)
- `bron-admin.html` — admin uchun bronlar jadvali (`/admin/bron`, botda `/bron` buyrug'i)
- `bron.js` — bron qoidalari va baza (Postgres)
- `club.js` — mijozlar klubi va buyurtmalar bazasi: kabinet, tarix, keshbek, sharhlar, ulangan kartalar
- `pay.js` — onlayn to'lov: Payme (bir martalik + karta ulash), Click
- `panel.js` + `panel.html` — alohida admin panel sayti (`/panel`, login + parol)
- `server.js` — bot, buyurtma qabul qilish, adminga eslatmalar
- `*.webp` — taom rasmlari

## Funksiyalarni yoqish / o'chirish (features.js)
Hozir **to'lov tizimi va joy band qilish o'chiq** — bot faqat taom buyurtma qiladi, to'lov naqd.
Kod o'chirilmagan; kerak bo'lganda Render → Environment'ga qo'shing va saqlang:

| O'zgaruvchi | Qiymat | Nima yoqiladi |
|---|---|---|
| `FEATURE_PAY` | `1` | Payme, Click, karta ulash (Mini App to'lov tanlovi, kabinetdagi kartalar, panelda «Onlayn to'langan») |
| `FEATURE_BRON` | `1` | Joy band qilish (botdagi tugma, /bron sahifasi, kabinetdagi bronlar, paneldagi grafik) |

## Poster integratsiyasi (poster.js)
Token qo'yilmaguncha hech narsa qilmaydi. Qo'yilganda:
1. Har bir onlayn zakaz Posterga **онлайн-заказ** bo'lib tushadi (mijoz ismi, telefon, manzil, taomlar, izoh).
2. Kassir Posterda qabul qilsa — botda mijozga «qabul qilindi» boradi, admin paneldagi signal to'xtaydi. Rad etsa — bekor bo'ladi.
3. Admin panel → **Poster** bo'limida har bir taom Posterdagi tovarga moslanadi (nomi bo'yicha avtomatik taklif bor).
   Moslanmagan taom Posterga izoh sifatida boradi; zakaz yo'qolmaydi, panelda «Qayta yuborish» tugmasi bor.

| O'zgaruvchi | Misol | Izoh |
|---|---|---|
| `POSTER_TOKEN` | `123456:abc...` | Poster API tokeni — yoqish uchun shu yetarli |
| `POSTER_SPOT_ID` | `1` | Zavedeniye raqami (bitta bo'lsa 1) |
| `POSTER_SEND_PRICE` | `1` | 1 — botdagi narx chekka yoziladi; 0 — Posterdagi narx |
| `POSTER_APP_SECRET` | | Ixtiyoriy: dasturchi ilovasi bo'lsa webhook `/api/poster/webhook` (aks holda har 20 soniyada tekshiriladi) |

Bron yoqilganda xonalar Posterda stol sifatida bo'lishi kerak (Poster bron qilishni Pro tarifda, ilovalarda qo'llaydi).

## Render Environment
| Nomi | Nima |
|---|---|
| `BOT_TOKEN` | @BotFather tokeni (faqat shu yerga yoziladi, kodga emas) |
| `ADMIN_IDS` | Adminlar ID'si, vergul bilan. ID'ni bilish: botga `/myid` |
| `MANAGER_IDS` | (ixtiyoriy) 3-eslatmadan keyin xabar oladiganlar |
| `REMIND_SEC` | Eslatma oralig'i, soniya (standart 60) |
| `DATABASE_URL` | Bronlar uchun Neon bazasi manzili (Neon → Connect → connection string). Faqat shu yerga yoziladi, kodga emas |

Render → Settings → **Build Command**: `npm install` (bron uchun `pg` paketi kerak).

## Qanday ishlaydi
1. Mijoz botda **Menyu**ni ochadi → buyurtma beradi (narx serverda qayta hisoblanadi).
2. Adminga buyurtma keladi: **✅ Qabul qilish / ❌ Bekor**.
3. Qabul qilinmaguncha har daqiqada yangi eslatma keladi (har biri ovozli bildirishnoma). 3-eslatmadan keyin rahbarga ham boradi.
4. Qabul qilingach: **Tayyorlanmoqda / Yo'lda / Yetkazildi** → har biri mijozga xabar.

## Joy band qilish
- 30 xona: 1–10 kichik (5–6 kishi), 11–20 o'rta (15–18 kishi), 21–30 katta (20+).
- Har xona kuniga 2 marta: **18:00 gacha** va **18:00 dan keyin**.
- Mehmon faqat sana, vaqt, **kishi soni**, xona va servirovkani tanlaydi. Ism Telegram'dan olinadi.
- Bir joyga ikki bron tushmaydi: baza o'zi to'xtatadi (bir vaqtda bosilsa ham). Bekor qilinsa, joy yana bo'shaydi.
- Admin: botda `/bron` → jadval. Bo'sh katakni bosib qo'lda bron, band katakni bosib bekor qilish, xonani ta'mirga yopish.
- Yangi bron va bekor qilish adminga Telegram'da keladi.

Tekshirish: `<sayt>/health` → `"webhook":"ok"` va `"bron":"ok"` bo'lishi kerak.

## Mijozlar klubi (kabinet, keshbek, sharhlar)
- Mijoz botga `/start` bossa **avtomatik ro'yxatdan o'tadi**. Telefoni bo'lmasa, bot **📱 Kontaktni yuborish** tugmasini beradi — raqam saqlanadi va buyurtmada o'zi to'ladi.
- **Shaxsiy kabinet** (Mini App → pastdagi «Kabinet», yoki botda `/kabinet`): keshbek balansi, VIP gacha qancha qolgani, buyurtmalar tarixi (🔁 takrorlash, ⭐ baho berish), bronlar, keshbek tarixi.
- **Keshbek** (`menu.js` → `CASHBACK`): buyurtma **«Yetkazildi»** bosilganda to'langan summadan tushadi: **naqd — 1%**, **karta bilan (Payme / Click / ulangan karta) — 2%**. Chegirma yo'q, faqat keshbek. Keshbek yig'ilib boradi, lekin birdaniga emas: har buyurtmada taomlar summasining **ko'pi bilan 30%** i keshbek bilan to'lanadi. Buyurtma bekor bo'lsa yoki to'lanmasa, ishlatilgan keshbek qaytadi.
- **Sharhlar**: 1–5 yulduz + izoh. «Yetkazildi»dan keyin bot mijozdan baho so'raydi. Har bir sharh adminga keladi, **🙈 Ilovada yashirish** tugmasi bilan yashirish mumkin.
- **Kategoriyalar**: Mini App pastidagi «Kategoriya» — har bir bo'lim alohida sahifada.
- Pastki blokdagi manzil, ish vaqti, Instagram: `menu.js` → `INFO` (bo'sh bo'lsa ko'rinmaydi).

## To'lov
Mijoz buyurtmada tanlaydi: **💵 Naqd** (kuryerga), **Payme**, **Click** yoki **ulangan karta** (bir marta SMS bilan ulanadi, keyin SMS kodsiz).
- Naqd buyurtma darhol choyxonaga tushadi. Onlayn buyurtma **faqat to'lov o'tgandan keyin** tushadi (panelda «To'lov kutilmoqda» qatorida turadi, siren chalmaydi). 30 daqiqada to'lanmasa — o'zi bekor bo'ladi.
- Payme/Click ulanmaguncha **sinov rejimi** ishlaydi: haqiqiy pul yechilmaydi, «To'landi (sinov)» tugmasi bilan butun jarayonni ko'rsatish mumkin.

### Payme ulash
1. Choyxona Payme Business'da kassa ochadi (shartnoma bilan).
2. Kassa sozlamalarida **Merchant API manzili**: `https://movarounnahr-bot.onrender.com/api/pay/payme`, hisob maydoni (account): `order_id`.
3. Kartani ulash uchun Payme'dan kassaga **Subscribe API** ruxsatini so'rang.
4. Render → Environment: `PAYME_ID` (kassa ID), `PAYME_KEY` (kassa kaliti). Sinov kaliti bilan tekshirish uchun qo'shimcha `PAYME_TEST=1`.

### Click ulash
1. Choyxona Click merchant kabinetida xizmat (service) ochadi.
2. **Prepare URL**: `https://movarounnahr-bot.onrender.com/api/pay/click/prepare`, **Complete URL**: `https://movarounnahr-bot.onrender.com/api/pay/click/complete`.
3. Render → Environment: `CLICK_SERVICE_ID`, `CLICK_MERCHANT_ID`, `CLICK_SECRET`.

Ikkalasidan biri ulanishi bilan sinov rejimi o'zi o'chadi (majburan yoqish: `PAY_DEMO=1`).

## Admin panel sayti
- Manzil: `https://movarounnahr-bot.onrender.com/panel` — Telegram'siz, oddiy brauzerda (choyxonadagi kompyuter / monoblokda doim ochiq turadi).
- Rahbar logini va paroli Render → Environment'da: `PANEL_LOGIN`, `PANEL_PASSWORD`. Keyin ularni panelning o'zidan («Xodimlar» → «Login va parolim») o'zgartirsa bo'ladi; paneldagi o'zgarish server qayta ishga tushganda qaytib ketmaydi. Environment'dagi qiymat o'zgartirilsa — o'shasi qo'llanadi.
- Parol esdan chiqsa: botda admin **/panel** → «Parol esdan chiqdi» tugmasi yangi parolni Telegram'ga yuboradi.
- Rahbar «Xodimlar» bo'limida kassirlarga alohida login beradi — har bir zakazda kim qabul qilgani yoziladi.
- Yangi zakaz kelganda **qabul qilinmaguncha siren chaladi**, ekran qizil miltillaydi. Panelni ochgach bir marta **«Panelni ishga tushirish»** bosiladi (brauzer ovozga ruxsat so'raydi). Kompyuterda ovoz baland bo'lsin, ekran o'chmasin.
- Bo'limlar: Zakazlar (Yangi → Oshxonada → Yo'lda → Yetkazildi), Tarix, Bronlar, Mijozlar (keshbek balansi bilan), Sharhlar, Xodimlar.
- Panel ochiq turganda server uxlab qolmaydi (har 3 soniyada yangilanadi).

## Grafik (admin panel → «Asosiy»)
- «Asosiy» sahifada tepada **grafik**, pastda **zakazlar**. Chapda oy kalendari (har kunda bronlar soni va bandlik chizig'i), o'ngda 30 ta xona: har birida 10:00 → 02:00 vaqt chizig'i, hozirgi vaqt oq chiziq bilan.
- Xonani bosganda: o'sha kungi bronlar (bekor qilish / bo'shatish) va yangi bron: **⚡ Hozir band** (mehmon o'tirdi — «Bo'shatish» bosilguncha band), **⏱ Soatbay** (boshlanish vaqti + 1–4 soat), **☀ Kunduzi**, **🌙 Kechqurun**. Xonani ta'mir uchun yopish ham shu yerda.
- «Hozir band» va «Soatbay» faqat paneldan qo'yiladi, botda yo'q. Lekin bot ularni hisobga oladi: o'sha vaqtga to'g'ri keladigan kunduzi/kechqurun botda «band» ko'rinadi. Vaqtlar ustma-ust tushmasligini server tekshiradi.
