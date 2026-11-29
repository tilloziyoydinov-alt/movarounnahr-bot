# Movarounnahr choyxona — Telegram bot + Mini App

Bitta Node.js server (paketlarsiz): Mini App sahifasi, bot va buyurtmalar.

## Fayllar
- `menu.js` — **menyu va narxlar** (narxni shu yerda o'zgartiring)
- `index.html` — Mini App dizayni
- `server.js` — bot, buyurtma qabul qilish, adminga eslatmalar
- `*.webp` — taom rasmlari

## Render Environment
| Nomi | Nima |
|---|---|
| `BOT_TOKEN` | @BotFather tokeni (faqat shu yerga yoziladi, kodga emas) |
| `ADMIN_IDS` | Adminlar ID'si, vergul bilan. ID'ni bilish: botga `/myid` |
| `MANAGER_IDS` | (ixtiyoriy) 3-eslatmadan keyin xabar oladiganlar |
| `REMIND_SEC` | Eslatma oralig'i, soniya (standart 60) |

## Qanday ishlaydi
1. Mijoz botda **Menyu**ni ochadi → buyurtma beradi (narx serverda qayta hisoblanadi).
2. Adminga buyurtma keladi: **✅ Qabul qilish / ❌ Bekor**.
3. Qabul qilinmaguncha har daqiqada yangi eslatma keladi (har biri ovozli bildirishnoma). 3-eslatmadan keyin rahbarga ham boradi.
4. Qabul qilingach: **Tayyorlanmoqda / Yo'lda / Yetkazildi** → har biri mijozga xabar.

Tekshirish: `<sayt>/health` → `"webhook":"ok"` bo'lishi kerak.
