# Movarounnahr choyxona — Telegram bot + Mini App

Bitta Node.js server: bot, taom buyurtma sahifasi (menyu) va joy band qilish sahifasi.
Bot `/start` da ikkita tugma beradi: **🍽 Taom buyurtma qilish** va **🪑 Joy band qilish**.

## Fayllar
- `menu.js` — **menyu va narxlar** (narxni shu yerda o'zgartiring)
- `index.html` — taom buyurtma sahifasi (menyu)
- `bron.html` — joy band qilish sahifasi (`/bron`)
- `bron-admin.html` — admin uchun bronlar jadvali (`/admin/bron`, botda `/bron` buyrug'i)
- `bron.js` — bron qoidalari va baza (Postgres)
- `club.js` — mijozlar klubi: shaxsiy kabinet, buyurtmalar tarixi, keshbek, sharhlar (shu bazada)
- `server.js` — bot, buyurtma qabul qilish, adminga eslatmalar
- `*.webp` — taom rasmlari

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
- **Keshbek** (`menu.js` → `CASHBACK`): buyurtma **«Yetkazildi»** bosilganda to'langan summaning 1% i tushadi; jami xaridi 3 000 000 so'mdan oshgan mijozga 2%. Keyingi buyurtmada taomlar summasining 50% igacha keshbek bilan to'lash mumkin. Buyurtma bekor qilinsa, ishlatilgan keshbek qaytadi.
- **Sharhlar**: 1–5 yulduz + izoh. «Yetkazildi»dan keyin bot mijozdan baho so'raydi. Har bir sharh adminga keladi, **🙈 Ilovada yashirish** tugmasi bilan yashirish mumkin.
- **Kategoriyalar**: Mini App pastidagi «Kategoriya» — har bir bo'lim alohida sahifada.
- Pastki blokdagi manzil, ish vaqti, Instagram: `menu.js` → `INFO` (bo'sh bo'lsa ko'rinmaydi).

## Yagona admin panel (`/admin`)
- Botda admin uchun pastda doim: **🧭 Admin panel**, **🧾 Buyurtmalar**, **🗓 Bronlar grafigi**. Buyruq: `/admin`.
- Bo'limlar: Bugun (faol zakazlar + ovoz + bugungi grafik), Buyurtmalar tarixi, Grafik, Mijozlar (keshbekni kassada ishlatish/qo'shish), Otzivlar (ilovada yashirish), Hisobot, Sozlama.
- Ma'lumot `club.js` jadvallaridan olinadi (`club-admin.js`). Keshbek qoidasi `menu.js` dagi `CASHBACK` da.
- Server qayta ishga tushsa, oxirgi 2 kundagi tugamagan buyurtmalar bazadan tiklanadi va eslatmalar davom etadi.
- Eski sahifalar: `/admin/kassa` (faqat zakazlar), `/admin/bron` (grafik).
