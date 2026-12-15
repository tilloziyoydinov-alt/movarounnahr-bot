# Movarounnahr choyxona — Telegram bot + Mini App

Bitta Node.js server: bot, taom buyurtma sahifasi (menyu) va joy band qilish sahifasi.
Bot `/start` da ikkita tugma beradi: **🍽 Taom buyurtma qilish** va **🪑 Joy band qilish**.

## Fayllar
- `menu.js` — **menyu va narxlar** (narxni shu yerda o'zgartiring)
- `index.html` — taom buyurtma sahifasi (menyu)
- `bron.html` — joy band qilish sahifasi (`/bron`)
- `panel.html` — **bitta admin panel** (`/admin`, botda «🧭 Admin panel» tugmasi): buyurtmalar, bronlar grafigi, kassa rejimi (ovoz), mijozlar, otzivlar, hisobot, keshbek foizi
- `kabinet.html` — mijozning shaxsiy kabineti (`/kabinet`): buyurtmalar, bronlar, keshbek, otziv
- `store.js` — mijozlar, buyurtmalar, keshbek va otzivlar bazasi
- `bron-admin.html` — bronlar grafigi (`/admin/bron`, panel ichida ham ochiladi)
- `admin.html` — eski kassa sahifasi (`/admin/kassa`)
- `bron.js` — bron qoidalari va baza (Postgres)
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

## Mijozlar, keshbek, otziv
- Mijoz botga kirsa avtomatik ro'yxatga olinadi; kontakt yuborish tugmasi chiqadi.
- Buyurtma **Yetkazildi** bo'lganda mijoz to'lagan summaning 2% keshbek bo'lib balansiga tushadi (foiz panel → Sozlama).
- Keyingi buyurtmada «💎 Keshbekdan ishlatish» yoqilsa, balans summadan ayriladi. Buyurtma bekor qilinsa, keshbek qaytadi.
- Yetkazilgach mijozga 1–5 ⭐ baho tugmalari boradi, izoh ham yozsa bo'ladi. Otzivlar adminga keladi va panelda turadi.
- Barcha buyurtmalar bazada: server qayta ishga tushsa ham qabul qilinmagan zakazlar yo'qolmaydi, eslatmalar davom etadi.

Tekshirish: `<sayt>/health` → `"webhook":"ok"` va `"bron":"ok"` bo'lishi kerak.
