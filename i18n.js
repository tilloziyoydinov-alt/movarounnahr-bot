/* O'zbekcha / Русский — Mini App va bot uchun umumiy tarjima.
   Brauzerda: window.I18N (tilni aniqlaydi, rus tilida menyu va ekran matnlarini o'giradi).
   Serverda: require('./i18n.js').tr(matn) — mijozga ketadigan taom nomlarini o'girish uchun.
   Yangi matn qo'shilsa: D ro'yxatiga ['o\'zbekcha', 'русский'] juftini qo'shing. */
(function (root, make) {
  const m = make();
  if (typeof module !== 'undefined' && module.exports) module.exports = m;
  else { root.I18N = m; m.boot(); }
})(this, function () {
  const pl = (n, a, b, c) => { n = Math.abs(+n) % 100; const k = n % 10; return n > 10 && n < 20 ? c : k === 1 ? a : k > 1 && k < 5 ? b : c; };
  const MON = { yan: 'янв', fev: 'фев', mar: 'мар', apr: 'апр', may: 'мая', iyun: 'июн', iyul: 'июл', avg: 'авг', sen: 'сен', okt: 'окт', noy: 'ноя', dek: 'дек' };
  const A = "['‘’ʻʼ`]"; // o'zbekcha apostrof turlari
  const num = '\\d[\\d\\s\\u00a0]*(?:,\\d+)?';
  const SP = '[ \\u00a0]';

  /* taom nomlari va tavsiflari (menu.js bilan bir xil) */
  const MENU_RU = {
    mvr_osh: ['Плов «Movarounnahr»', 'Гордость чайханы: казы, целая курица, перепелиные яйца, листья долмы и нежное мясо.'],
    choyxona_osh: ['Чайханский плов', 'Классический плов, томлённый в казане: перепелиные яйца, листья долмы, острый перец.'],
    toshkent_osh: ['Ташкентский плов', 'С жёлтой морковью, нутом, изюмом, казы и перепелиными яйцами.'],
    qozon_kabob: ['Казан-кабоб', 'Сочное мясо, золотистый картофель и острый лук.'],
    boyin_maxsus: ['Шейка по-особому', 'Целая шейка, жареный молодой картофель и листья салата.'],
    boyin_qaynatma: ['Отварная шейка', 'Нежное отварное мясо с острым чесночным соусом.'],
    koza_siltama: ['Силтама в горшочке', 'Мясо, томлённое в горшочке, с луком в собственном соку.'],
    dimlama: ['Димлама', 'Разные овощи, голубцы из капусты и мякоть мяса.'],
    kabob: ['Шашлык ассорти', 'Мясо, печень, люля и курица — на углях.'],
    svejiy: ['Салат «Свежий»', 'Помидоры, огурцы, зелень, базилик.'],
    achchiq: ['Аччик-чучук', 'Лучший друг плова: помидоры, лук, перец.'],
    karam: ['Квашеная капуста', 'Хрустящая домашняя капуста с морковью.'],
    tuzlama: ['Соленья: огурцы и помидоры', 'Ассорти домашних солений.'],
    ikra: ['Баклажанная икра', 'Печёные баклажаны, помидоры, чеснок.'],
    qatiq: ['Катык', 'Холодный густой домашний катык.'],
    suzma: ['Сузьма', 'С чесноком и зеленью.'],
    non: ['Тандырная лепёшка', 'Горячая, только из тандыра.'],
    mojito: ['Мохито «Movarounnahr»', 'Мята, лайм, гранат и газировка со льдом. Только у нас.'],
    cola: ['Coca-Cola', 'Ледяная.'],
    fanta: ['Fanta', 'Ледяная.'],
    borjomi: ['Borjomi', 'Минеральная вода — после сытной еды.'],
    choy: ['Зелёный чай', 'Из чайханы без чая не уходят.'],
    set_dost: ['Дастархан для друзей', ''],
    set_katta: ['Большое застолье', ''],
    set_ofis: ['Обед в офис', ''],
  };
  const CATS_RU = { set: ['Сеты', 'Готовый дастархан — дешевле и думать не нужно'], osh: ['Плов', 'К каждому плову — шурпа с перцем в подарок'], hot: ['Горячие блюда', 'Из казана, горшочка и с углей'], salad: ['Салаты и закуски', 'Обязательно к плову'], drink: ['Напитки', 'Ледяные и горячие'] };
  const SHORVA_RU = ['Шурпа с перцем', 'Мясо на косточке в кипящем бульоне от плова, рубленый лук и много перца — в косе. Такого почти нигде нет!'];

  /* ibora juftlari: [o'zbekcha, русский] */
  const D = [
    // taomlar (serverdan keladigan matnlar uchun ham)
    ['Movarounnahr oshi', 'Плов «Movarounnahr»'], ['Choyxona oshi', 'Чайханский плов'], ['Toshkent oshi', 'Ташкентский плов'], ['Qozon kabob', 'Казан-кабоб'],
    ["O'zgacha bo'yin go'shti", 'Шейка по-особому'], ["Bo'yin go'shti qaynatma", 'Отварная шейка'], ["Ko'za siltama", 'Силтама в горшочке'], ['Dimlama', 'Димлама'],
    ['Kabob assorti', 'Шашлык ассорти'], ['Svejiy salat', 'Салат «Свежий»'], ['Achchiq-chuchuk', 'Аччик-чучук'], ['Tuzlangan karam', 'Квашеная капуста'],
    ['Tuzlangan bodring-pomidor', 'Соленья: огурцы и помидоры'], ['Baqlajon ikrasi', 'Баклажанная икра'], ['Qatiq', 'Катык'], ['Suzma', 'Сузьма'], ['Tandir non', 'Тандырная лепёшка'],
    ['Movarounnahr mojito', 'Мохито «Movarounnahr»'], ["Ko'k choy", 'Зелёный чай'], ["Do'stlar dasturxoni", 'Дастархан для друзей'], ['Katta davra', 'Большое застолье'], ['Ofisga tushlik', 'Обед в офис'],
    ["Qalampir sho'rva sovg'aga qo'shildi!", 'Шурпа с перцем добавлена в подарок!'], ["Qalampir sho'rva sovg'a", 'Шурпа с перцем в подарок'], ["Qalampir sho'rva", 'Шурпа с перцем'],
    ["Sovg'a sho'rva", 'Шурпа в подарок'], ['choynak', 'чайник'], ['Imzo taomi', 'Фирменное блюдо'], ['Muallif retsepti', 'Авторский рецепт'], ['Eng foydali', 'Самый выгодный'],
    ['Xitlar', 'Хиты'], ['Xit', 'Хит'],
    ['Narx 1 kg uchun · 400 g dan', 'Цена за 1 кг · от 400 г'], ['Narx 1 kg uchun · 1 kg dan', 'Цена за 1 кг · от 1 кг'],
    ["To'plamlar", 'Сеты'], ['Oshlar', 'Плов'], ['Issiq taomlar', 'Горячие блюда'], ['Salat va gazaklar', 'Салаты и закуски'], ['Ichimliklar', 'Напитки'],
    ["Tayyor dasturxon — arzonroq va o'ylab o'tirmaysiz", 'Готовый дастархан — дешевле и думать не нужно'], ["Har bir oshga qalampir sho'rva — sovg'a", 'К каждому плову — шурпа с перцем в подарок'],
    ["Har bir oshga qalampir sho'rva sovg'a", 'К каждому плову — шурпа с перцем в подарок'], ["Qozondan, ko'zadan va ko'mirdan", 'Из казана, горшочка и с углей'],
    ["Oshning yonida bo'lishi shart", 'Обязательно к плову'], ['Muzdek va qaynoq', 'Ледяные и горячие'],
    ["Choyxonaning faxri: qazi, butun tovuq, bedana tuxumi, dolma bargi va yumshoq go'sht.", MENU_RU.mvr_osh[1]], ['Qozonda damlangan klassik osh: bedana tuxumi, dolma bargi, achchiq qalampir.', MENU_RU.choyxona_osh[1]],
    ["Sariq sabzi, no'xat, mayiz, qazi va bedana tuxumi bilan.", MENU_RU.toshkent_osh[1]], ["Shirali go'sht, tilla rang kartoshka va achchiq piyoz.", MENU_RU.qozon_kabob[1]],
    ["Butun bo'yin go'shti, qovurilgan yosh kartoshka va salat bargi.", MENU_RU.boyin_maxsus[1]], ["Yumshoq qaynatma go'sht, sarimsoqli achchiq sous bilan.", MENU_RU.boyin_qaynatma[1]],
    ["Ko'zada sekin pishgan go'sht, piyoz va o'z suvi bilan.", MENU_RU.koza_siltama[1]], ["Rang-barang sabzavot, karam dolma va lahm go'sht.", MENU_RU.dimlama[1]],
    ["Go'sht, jigar, qiyma va tovuq kabob — ko'mirda.", MENU_RU.kabob[1]], ["Pomidor, bodring, ko'kat, rayhon.", MENU_RU.svejiy[1]], ["Oshning eng yaxshi do'sti: pomidor, piyoz, qalampir.", MENU_RU.achchiq[1]],
    ['Uyda tuzlangan qarsildoq karam va sabzi.', MENU_RU.karam[1]], ['Uy tuzlamasi assorti.', MENU_RU.tuzlama[1]], ['Pishgan baqlajon, pomidor, sarimsoq.', MENU_RU.ikra[1]],
    ["Sovuq, quyuq uy qatig'i.", MENU_RU.qatiq[1]], ["Sarimsoq va ko'kat bilan.", MENU_RU.suzma[1]], ['Issiq, endi uzilgan.', MENU_RU.non[1]], ['Yalpiz, laym, anor va muzli gazli suv. Faqat bizda.', MENU_RU.mojito[1]],
    ['Muzdek.', 'Ледяная.'], ["Mineral suv — og'ir taomdan keyin.", MENU_RU.borjomi[1]], ['Choyxonadan choysiz ketilmaydi.', MENU_RU.choy[1]],
    ["Oshning qaynagan suviga suyakli go'sht, to'g'ralgan piyoz va ko'p qalampir — kosada. Ko'p joyda yo'q!", SHORVA_RU[1]],
    // bosh sahifa
    ['Ochiq · yetkazish 30–45 daq', 'Открыто · доставка 30–45 мин'], ["Qo'ng'iroq", 'Позвонить'], ['Taomlar vitrinasi', 'Витрина блюд'], ['Oldingi taom', 'Предыдущее блюдо'], ['Keyingi taom', 'Следующее блюдо'],
    ['Batafsil', 'Подробнее'], ["Savatga qo'shish", 'Добавить в корзину'], ['Savatga', 'В корзину'], ['Savatda', 'В корзине'],
    ["Faqat Movarounnahrda: suyakli go'sht, ko'p qalampir", 'Только в Movarounnahr: мясо на косточке, много перца'], ["🚚 400 000 so'mdan bepul", '🚚 Бесплатно от 400 000 сум'], ['🍚 Oshlar 400 g dan', '🍚 Плов от 400 г'],
    ['Oxirgi buyurtmangizni takrorlaysizmi?', 'Повторить последний заказ?'], ['1 bosishda →', 'в одно касание →'], ["Eng ko'p olinadi", 'Чаще всего заказывают'],
    ['Mehmonlar tanlovi', 'Выбор гостей'], ['Mehmonlar fikri', 'Отзывы гостей'], ['Chanqoq bossin', 'Утолить жажду'], ['Dasturxon', 'Дастархан'], ['Issiq-issiq', 'С пылу с жару'], ['Qozondan', 'Из казана'], ['Yonida', 'К столу'],
    ['Tushlik vaqti', 'Время обеда'], ['Ofisga yoki uyga — 30–45 daqiqada qaynoq osh.', 'В офис или домой — горячий плов за 30–45 минут.'],
    ["Demo versiya: narxlar va ba'zi rasmlar vaqtinchalik, choyxona bilan kelishib yangilanadi.", 'Демо-версия: цены и некоторые фото временные, обновим по согласованию с чайханой.'],
    ["Shu paytda admin nima ko'radi? (demo)", 'Что в это время видит админ? (демо)'], ["Admin nima ko'radi? (demo)", 'Что видит админ? (демо)'],
    ['Movarounnahr choyxona', 'Чайхана Movarounnahr'], ['choyxona', 'чайхана'],
    ['Asosiy', 'Главная'], ['Kategoriyalar', 'Категории'], ['Kategoriya', 'Категории'], ['Kabinet', 'Кабинет'],
    ['PASTGA TORTING', 'ПОТЯНИТЕ ВНИЗ'], ['TORTING', 'ПОТЯНИТЕ'], ["QO'YIB YUBORING", 'ОТПУСТИТЕ'], ['YANGILANMOQDA…', 'ОБНОВЛЯЕМ…'], ['Menyu yangilandi', 'Меню обновлено'],
    // taom oynasi
    ['Qancha olasiz?', 'Сколько возьмёте?'], ["Kerakli og'irlik yo'qmi?", 'Нет нужного веса?'], ['Bunga mos keladi', 'К этому подойдёт'], ['Bunga yaxshi ketadi', 'С этим хорошо идёт'],
    ["Ko'pincha qo'shishadi", 'Часто добавляют'], ['Tejaysiz', 'Экономия'], ["To'plam chegirmasi", 'Скидка за сет'], ['Kamaytirish', 'Уменьшить'], ["Qo'shish", 'Добавить'],
    // savat
    ["Savat hozircha bo'sh.", 'Корзина пока пуста.'], ['Savat', 'Корзина'], ['Tozalash', 'Очистить'], ['Dostavka bepul! Ajoyib tanlov.', 'Доставка бесплатна! Отличный выбор.'],
    ["qo'shing — dostavka bepul", '— и доставка бесплатна'], ['Dostavka endi bepul!', 'Теперь доставка бесплатна!'], ['Dostavka bepul!', 'Доставка бесплатна!'], ['Dostavka bepul', 'Бесплатная доставка'],
    ['Dostavka', 'Доставка'], ['Jami xarid', 'Всего покупок'], ['Jami', 'Итого'], ['Rasmiylashtirish', 'Оформить'], ['Yana', 'Ещё'],
    ["Ichimlik qo'shamizmi?", 'Добавим напиток?'], ['Issiq taomdan keyin muzdek ichimlik — mehmonlar rahmat aytadi.', 'После горячего — ледяной напиток, гости скажут спасибо.'], ['Kerak emas, davom etish', 'Не нужно, продолжить'],
    // rasmiylashtirish
    ['Ismingiz', 'Ваше имя'], ['Masalan, Jasur', 'Например, Жасур'], ["Ko'cha, uy, mo'ljal", 'Улица, дом, ориентир'], ['Manzil', 'Адрес'], ['Telefon', 'Телефон'],
    ['Qachon yetkazamiz?', 'Когда доставить?'], ['1 soatdan keyin', 'Через 1 час'], ['Kechki 19:00', 'Вечером в 19:00'], ['Hozir', 'Сейчас'],
    ["To'lov usuli", 'Способ оплаты'], ["To'lov kutilmoqda", 'Ожидаем оплату'], ["To'lov o'tmadi, buyurtma bekor qilindi", 'Оплата не прошла, заказ отменён'],
    ["To'lov o'tmadi — buyurtma bekor qilindi", 'Оплата не прошла — заказ отменён'], ["To'lov o'tmadi (sinov)", 'Оплата не прошла (тест)'], ["To'lov o'tmadi", 'Оплата не прошла'],
    ["To'lovni tugatib, shu yerga qayting — o'zi yangilanadi. 30 daqiqada to'lanmasa, buyurtma bekor bo'ladi.", 'Завершите оплату и вернитесь сюда — всё обновится само. Если не оплатить за 30 минут, заказ отменится.'],
    ["To'landi (sinov)", 'Оплачено (тест)'], ["To'landi", 'Оплачено'], ["To'lash kerak", 'К оплате'], ["To'lov", 'Оплата'],
    ["Yetkazib berilganda kuryerga to'laysiz", 'Оплата курьеру при доставке'], ["Kuryerga to'laysiz", 'Оплата курьеру'], ["Kuryerga naqd to'lanadi", 'Наличными курьеру'],
    ['Click ilovasi yoki karta', 'Приложение Click или карта'], ['Uzcard, Humo — bir martalik', 'Uzcard, Humo — разовая оплата'], ['Uzcard yoki Humo', 'Uzcard или Humo'],
    ['Sinov rejimi: haqiqiy pul yechilmaydi', 'Тестовый режим: реальные деньги не списываются'], ["Sinov to'lovi", 'Тестовая оплата'],
    ["Payme/Click shartnomasi tuzilguncha to'lov sinov rejimida: haqiqiy pul yechilmaydi. Haqiqiy to'lovda", 'Пока договор с Payme/Click не заключён, оплата в тестовом режиме: реальные деньги не списываются. При настоящей оплате'],
    ['+ Kartani ulash — keyingi safar SMS kodsiz', '+ Привязать карту — в следующий раз без SMS-кода'], ['Izoh', 'Комментарий'],
    ["Masalan: achchiqroq bo'lsin, 3-qavat", 'Например: поострее, 3 этаж'], ["Keshbek bilan to'lash", 'Оплатить кэшбэком'], ['bu buyurtmada', 'в этом заказе'], ['Balans', 'Баланс'],
    ['Keshbekdan', 'Кэшбэком'], ['keshbekdan', 'кэшбэком'], ['Taomlar', 'Блюда'], ['Buyurtmani tasdiqlash', 'Подтвердить заказ'], ["Karta bilan to'lash", 'Оплатить картой'],
    ["Kartadan yechilmoqda…", 'Списываем с карты…'], ['Yuborilmoqda…', 'Отправляем…'], ['Tekshirilmoqda…', 'Проверяем…'], ["Iltimos, maydonlarni to'ldiring", 'Пожалуйста, заполните поля'],
    ['Internet sekin. Qayta bosing', 'Интернет медленный. Нажмите ещё раз'], ['Internet sekin, qayta urining', 'Интернет медленный, попробуйте ещё раз'], ['Boshqa usulni tanlash', 'Выбрать другой способ'],
    // tayyor
    ['Rahmat! Sharhingiz qabul qilindi', 'Спасибо! Ваш отзыв принят'], ['Rahmat', 'Спасибо'], ['yuborildi', 'отправлен'], ['Yuborildi', 'Отправлен'],
    ['Choyxona qabul qildi', 'Чайхана приняла'], ['Oshpaz tayyorlayapti', 'Повар готовит'], ["Kuryer yo'lda", 'Курьер в пути'], ['Yetkazildi', 'Доставлен'],
    ["sizga sovg'a", '— вам в подарок'], ['Oshingiz bilan birga keladi.', 'Приедет вместе с пловом.'], ['Yetkazilgach hisobingizga tushadi', 'После доставки поступит на ваш счёт'],
    ['Har bir holat haqida botda xabar beramiz.', 'О каждом этапе сообщим в боте.'], ["Operator 2 daqiqada qo'ng'iroq qiladi.", 'Оператор позвонит через 2 минуты.'], ["Savol bo'lsa:", 'Есть вопросы:'],
    ['Yopish', 'Закрыть'], ['Menyuga qaytish', 'Вернуться в меню'],
    // karta
    ['Karta ulash Payme shartnomasidan keyin ishlaydi', 'Привязка карты заработает после договора с Payme'], ['+ Karta ulash', '+ Привязать карту'], ['Karta ulash', 'Привязать карту'],
    ["Karta ma'lumoti Payme'da saqlanadi, choyxona karta raqamini ko'rmaydi. Kartaga SMS kod keladi.", 'Данные карты хранятся в Payme, чайхана не видит номер карты. На карту придёт SMS-код.'],
    ['Karta raqami', 'Номер карты'], ['Amal qilish muddati', 'Срок действия'], ['SMS kod olish', 'Получить SMS-код'], ['Tasdiqlash', 'Подтвердить'], ['Karta ulandi', 'Карта привязана'],
    ["Karta o'chirildi", 'Карта удалена'], ["O'chirish", 'Удалить'], ["SMS kodsiz to'lov", 'оплата без SMS-кода'], ['Kartalarim', 'Мои карты'], ['Karta', 'Карта'], ['Naqd', 'Наличные'],
    ["Kartani ulash (SMS kodsiz to'lov) Payme shartnomasi tuzilgach yoqiladi. Hozir naqd, Payme yoki Click bilan to'lash mumkin.", 'Привязка карты (оплата без SMS-кода) включится после договора с Payme. Сейчас можно оплатить наличными, через Payme или Click.'],
    ["Kartani ulash (SMS kodsiz to'lov) Payme shartnomasi tuzilgach yoqiladi. Hozir naqd bilan to'lash mumkin.", 'Привязка карты (оплата без SMS-кода) включится после договора с Payme. Сейчас можно оплатить наличными.'],
    // kabinet
    ['Yuklanmoqda…', 'Загрузка…'], ["Kabinetni ochib bo'lmadi. Internetni tekshirib, qayta urinib ko'ring.", 'Не удалось открыть кабинет. Проверьте интернет и попробуйте снова.'], ['Qayta urinish', 'Повторить'],
    ['Shaxsiy kabinet, keshbek va buyurtmalar tarixi Telegram botda ochilganda ishlaydi.', 'Личный кабинет, кэшбэк и история заказов работают, когда приложение открыто через Telegram-бот.'],
    ["Telefon yo'q — botda /start bosib kontakt yuboring", 'Телефона нет — нажмите /start в боте и отправьте контакт'], ["Klub a'zosi", 'Член клуба'], ['Keshbek balansi', 'Баланс кэшбэка'],
    ["Yig'ilib boradi:", 'Копится:'], ['Buyurtmalarim', 'Мои заказы'], ['Buyurtmalar', 'Заказы'], ['Qabul qilindi', 'Принят'], ['Kutilmoqda', 'Ожидает'], ['Bekor qilindi', 'Отменён'],
    ['Tayyorlanmoqda', 'Готовится'], ["Yo'lda", 'В пути'], ['Takrorlash', 'Повторить'], ['Baho berish', 'Оценить'], ['Baholangan', 'Оценён'],
    ["Hali buyurtma yo'q. Birinchi buyurtmadan keshbek yig'ila boshlaydi.", 'Заказов пока нет. Кэшбэк начнёт копиться с первого заказа.'], ['Bronlarim', 'Мои брони'], ["Faol bron yo'q.", 'Активных броней нет.'],
    ['Faol', 'Активна'], ['Bekor', 'Отменена'], ['Joy band qilish', 'Забронировать место'], ['Keshbek tarixi', 'История кэшбэка'], ['Tushdi', 'Начислено'], ['Ishlatildi', 'Списано'], ['Qaytarildi', 'Возвращено'],
    ['Choyxonaga sharh qoldirish', 'Оставить отзыв о чайхане'], ["Bu buyurtmani takrorlab bo'lmadi", 'Не удалось повторить этот заказ'], ['Mehmon', 'Гость'],
    // sharhlar
    ['Barcha sharhlar', 'Все отзывы'], ['Sharh qoldirish', 'Оставить отзыв'], ["Hali sharh yo'q — birinchi bo'lib fikringizni yozing.", 'Отзывов пока нет — напишите первым.'], ["Hali sharh yo'q.", 'Отзывов пока нет.'],
    ['Sharhni Telegram botda qoldiring', 'Оставьте отзыв в Telegram-боте'], ['Sharhlar', 'Отзывы'], ['Fikringiz', 'Ваше мнение'], ['Choyxona qanday?', 'Как вам чайхана?'],
    ['Nima yoqdi, nimani yaxshilaymiz? (ixtiyoriy)', 'Что понравилось, что улучшить? (необязательно)'], ['Yuborish', 'Отправить'], ['Yulduzcha tanlang', 'Выберите звёзды'],
    ['Yoqmadi', 'Не понравилось'], ['Yaxshi emas', 'Не очень'], ["O'rtacha", 'Средне'], ["Zo'r!", 'Отлично!'], ['Yaxshi', 'Хорошо'],
    ['Demo: real versiyada ishlaydi', 'Демо: работает в настоящей версии'], ['Orqaga', 'Назад'], ['Buyurtma', 'Заказ'],
    // demo admin ekrani
    ['YANGI BUYURTMA', 'НОВЫЙ ЗАКАЗ'], ['Yangi buyurtma', 'Новый заказ'], ['Qabul qilinmaguncha jiringlaydi', 'Звонит, пока не примут'], ['Qabul qilish', 'Принять'],
    ["Avval ko'rib chiqish", 'Сначала посмотреть'], ["Mijozga qo'ng'iroq", 'Позвонить клиенту'], ['Bekor qilish', 'Отменить'], ['qabul qilindi', 'принят'],
    ['Mijozga "Buyurtmangiz tayyorlanmoqda" xabari yuborildi.', 'Клиенту отправлено «Ваш заказ готовится».'], ['Mijozga holat haqida xabar yuborildi.', 'Клиенту отправлено сообщение о статусе.'],
    ['Menejerga ham xabar yuborildi.', 'Менеджеру тоже отправлено сообщение.'], ['Oshpazga berildi', 'Передан повару'], ['Kuryerga berildi', 'Передан курьеру'], ['Oshpazga', 'Повару'], ['Kuryerga', 'Курьеру'],
    ["Achchiqroq bo'lsin", 'Поострее'], ["Navoiy ko'chasi", 'ул. Навои'],
    // serverdan keladigan xatolar
    ["Savat bo'sh", 'Корзина пуста'], ["Ism, telefon va manzilni to'ldiring", 'Заполните имя, телефон и адрес'], ["Onlayn to'lov vaqtincha ishlamayapti. Naqd to'lovni tanlang", 'Онлайн-оплата временно не работает. Выберите оплату наличными'],
    ["Bu to'lov usuli hozir ishlamayapti", 'Этот способ оплаты сейчас не работает'], ['Karta topilmadi', 'Карта не найдена'], ["Server band, qayta urinib ko'ring", 'Сервер занят, попробуйте ещё раз'],
    ["Kartadan to'lab bo'lmadi", 'Не удалось оплатить картой'], ["Server xatosi, qayta urinib ko'ring", 'Ошибка сервера, попробуйте ещё раз'], ["Noto'g'ri so'rov", 'Неверный запрос'], ['Botni qayta oching', 'Откройте бота заново'],
    ['Biroz kuting', 'Подождите немного'], ['Kabinet vaqtincha ishlamayapti', 'Кабинет временно не работает'], ['Buyurtma topilmadi', 'Заказ не найден'], ["og'irlik noto'g'ri", 'неверный вес'], ["juda ko'p", 'слишком много'],
    ['Sharhlar vaqtincha ishlamayapti', 'Отзывы временно не работают'], ['Bugun yetarlicha sharh qoldirdingiz, rahmat!', 'Вы уже оставили достаточно отзывов сегодня, спасибо!'], ['Bu buyurtmaga sharh qoldirgansiz', 'Вы уже оценили этот заказ'],
    ["5 tadan ortiq karta ulab bo'lmaydi", 'Нельзя привязать больше 5 карт'],
    // birliklar
    ["so'm", 'сум'], ['keshbek', 'кэшбэк'], ['kg', 'кг'], ["Sovg'a", 'Подарок'], ["sovg'a", 'подарок'], ['bepul', 'бесплатно'], ['Bepul', 'Бесплатно'], ['naqd', 'наличными'], ['karta', 'картой'],
  ];

  /* raqamli iboralar (lug'atdan oldin) */
  const R = [
    [/(\d+) ta baho/g, (m, n) => `${n} ${pl(n, 'оценка', 'оценки', 'оценок')}`],
    [/(\d+) ta sharh/g, (m, n) => `${n} ${pl(n, 'отзыв', 'отзыва', 'отзывов')}`],
    [/(\d+) ta taom/g, (m, n) => `${n} ${pl(n, 'блюдо', 'блюда', 'блюд')}`],
    [/(\d+)[–-](\d+) kishilik/g, (m, a, b) => `на ${a}–${b} ${pl(b, 'человека', 'человека', 'человек')}`],
    [/(\d+) kishi\b/g, (m, n) => `${n} ${pl(n, 'человек', 'человека', 'человек')}`],
    [/(\d+) six\b/g, (m, n) => `${n} ${pl(n, 'шампур', 'шампура', 'шампуров')}`],
    [/(\d+) yulduz\b/g, (m, n) => `${n} ${pl(n, 'звезда', 'звезды', 'звёзд')}`],
    [/Buyurtma №(\d+) qanday edi\?/g, 'Как вам заказ №$1?'],
    [new RegExp(`Yana (${num}${SP}so${A}m)${SP}—${SP}dostavka${SP}bepul`, 'g'), 'Ещё $1 — и доставка бесплатна'],
    [new RegExp(`Yetkazilgach${SP}\\+(${num}${SP}so${A}m)${SP}keshbek${SP}tushadi${SP}\\((\\d+%)\\)`, 'g'), 'После доставки начислим +$1 кэшбэка ($2)'],
    [new RegExp(`har buyurtmada taomlar summasining (\\d+)% igacha shu bilan to${A}lash mumkin\\.`, 'g'), 'в каждом заказе им можно оплатить до $1% суммы блюд.'],
    [/Har xariddan shu yerga tushadi: naqd (\d+)%, karta bilan (\d+)%\./g, 'С каждой покупки сюда поступает: наличными $1%, картой $2%.'],
    [/Har xariddan shu yerga (\d+)% tushadi\./g, 'С каждой покупки сюда поступает $1%.'],
    [/har xariddan (\d+)%/g, 'с каждой покупки $1%'],
    [/naqd (\d+)% · karta (\d+)%/g, 'наличными $1% · картой $2%'],
    [/keshbek \((\d+%)\) — keyingi buyurtmalarda (\d+)% gacha ishlating/g, 'кэшбэк ($1) — используйте до $2% в следующих заказах'],
    [/(\d{1,2})-(yan|fev|mar|apr|may|iyun|iyul|avg|sen|okt|noy|dek)\b/g, (m, d, k) => `${d} ${MON[k]}`],
    [/(\d{1,2}:\d\d) gacha\b/g, 'до $1'], [/(\d{1,2}:\d\d) dan keyin\b/g, 'после $1'],
    [new RegExp(`bilan (\\d+) g dan qo${A}shing\\.`, 'g'), 'добавляйте по $1 г.'],
    [new RegExp(`shu yerda (\\S+) sahifasi ochiladi\\.`, 'g'), 'здесь откроется страница $1.'],
    [new RegExp(`(\\S+) sahifasini ochish`, 'g'), 'Открыть страницу $1'],
    [new RegExp(`(Payme|Click) orqali to${A}lash`, 'g'), 'Оплатить через $1'],
    [new RegExp(`SMS kod — (.+?) raqamiga yuborildi`, 'g'), (m, p) => `SMS-код отправлен на номер ${p === 'telefoningizga' ? 'вашего телефона' : p}`],
  ];
  /* birliklar (lug'atdan keyin) */
  const R2 = [[/(\d+)-xona\b/g, 'Комната $1'], [/(\d+)-qavat\b/g, '$1 этаж'], [/(\d+)-eslatma/g, '$1-е напоминание'], [/(\d)([ \u00a0])l\b/g, '$1$2л'], [/(\d)([ \u00a0])g\b/g, '$1$2г'], [/(\d+) ta\b/g, '$1 шт.']];

  const norm = (s) => s.replace(/['‘’ʻʼ`]/g, "'").replace(/\u00a0/g, ' ');
  const MAP = new Map(D.map(([u, r]) => [norm(u), r]));
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keys = [...MAP.keys()].sort((a, b) => b.length - a.length).map((k) => esc(k).replace(/'/g, A).replace(/ /g, '[ \\u00a0]'));
  const BIG = new RegExp(`(?<![\\p{L}\\d'‘’ʻʼ])(?:${keys.join('|')})(?![\\p{L}'‘’ʻʼ])`, 'gu');
  const HAS = /[A-Za-z]/;

  function tr(s) {
    if (!s || !HAS.test(s)) return s;
    let out = s;
    for (const [re, to] of R) out = out.replace(re, to);
    out = out.replace(BIG, (m) => { const v = MAP.get(norm(m)); return v === undefined ? m : v; });
    for (const [re, to] of R2) out = out.replace(re, to);
    return out;
  }

  /* ---------- brauzer ---------- */
  let lang = 'uz';
  function detect() {
    let q = null;
    try { q = new URLSearchParams(location.search).get('lang'); } catch (e) {}
    if (q === 'ru' || q === 'uz') { try { localStorage.setItem('mvr_lang', q); } catch (e) {} return q; }
    try { const s = localStorage.getItem('mvr_lang'); if (s === 'ru' || s === 'uz') return s; } catch (e) {}
    return 'uz';
  }
  function applyMenu(M) {
    if (!M || M.__ru) return; M.__ru = true;
    (M.P || []).forEach((x) => { const r = MENU_RU[x.id]; if (r) { x.n = r[0]; if (r[1]) x.d = r[1]; } if (x.b) x.b = tr(x.b); if (x.s) x.s = tr(x.s); });
    (M.CATS || []).forEach((c) => { const r = CATS_RU[c[0]]; if (r) { c[1] = r[0]; c[2] = r[1]; } });
    if (M.SHORVA) { M.SHORVA.n = SHORVA_RU[0]; M.SHORVA.d = SHORVA_RU[1]; }
  }
  const SKIP = /^(SCRIPT|STYLE|TEXTAREA|INPUT|NOSCRIPT)$/;
  const ATTRS = ['placeholder', 'aria-label', 'alt', 'title', 'data-k'];
  const skipEl = (el) => !el || (el.closest && el.closest('[data-notr]'));
  function doText(n) { const p = n.parentNode; if (!p || SKIP.test(p.nodeName) || skipEl(p)) return; const v = n.nodeValue, t = tr(v); if (t !== v) n.nodeValue = t; }
  function doAttrs(el) { if (skipEl(el)) return; for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const t = tr(v); if (t !== v) el.setAttribute(a, t); } } }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1 || SKIP.test(root.nodeName)) return;
    doAttrs(root);
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n; while ((n = tw.nextNode())) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
  }
  function boot() {
    lang = detect();
    try { document.documentElement.lang = lang; } catch (e) {}
    if (lang !== 'ru') return;
    applyMenu(window.MENU);
    const mo = new MutationObserver((list) => {
      for (const r of list) {
        if (r.type === 'characterData') doText(r.target);
        else if (r.type === 'attributes') doAttrs(r.target);
        else r.addedNodes.forEach(walk);
      }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    const first = () => walk(document.body);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', first); else first();
  }
  /* tilni almashtirish: savatni saqlab, sahifani yangi til bilan qayta ochish */
  function go(to) {
    try { localStorage.setItem('mvr_lang', to); } catch (e) {}
    const u = new URL(location.href); u.searchParams.set('lang', to); location.replace(u.toString());
  }
  return { tr, pl, D, R, MENU_RU, CATS_RU, SHORVA_RU, applyMenu, boot, go, get lang() { return lang; } };
});
