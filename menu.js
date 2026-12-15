/* MOVAROUNNAHR MENYU — narxlarni shu yerda o'zgartiring (so'mda).
   kg: 1 kg narxi, min: eng kam og'irlik (gramm). p: dona/porsiya narxi.
   Bu fayl ham Mini App'da, ham serverda ishlatiladi (narx serverda qayta hisoblanadi). */
(function(m){if(typeof module!=='undefined'&&module.exports)module.exports=m;else window.MENU=m})({
FREE:400000, FEE:25000, PHONE:'+998 90 571 01 01', STEP:200, MAXG:10000,
/* Keshbek: naqd to'lovga cash %, karta (Payme / Click / ulangan karta) bilan to'lovga card %.
   Yig'ilgan keshbekni birdaniga emas, har buyurtmada taomlar summasining ko'pi bilan maxUse % i qadar ishlatish mumkin */
CASHBACK:{cash:1, card:2, maxUse:30},
/* Pastki blok uchun: bo'sh qoldirilsa ko'rinmaydi */
INFO:{addr:'', hours:'', insta:''},
CATS:[['set',"To'plamlar","Tayyor dasturxon — arzonroq va o'ylab o'tirmaysiz"],['osh','Oshlar',"Har bir oshga qalampir sho'rva sovg'a"],['hot','Issiq taomlar','Qozondan, ko‘zadan va ko‘mirdan'],['salad','Salat va gazaklar','Oshning yonida bo‘lishi shart'],['drink','Ichimliklar','Muzdek va qaynoq']],
P:[
 {id:'mvr_osh',c:'osh',n:'Movarounnahr oshi',kg:600000,min:400,img:'movarounnahr_osh',b:'Imzo taomi',d:"Choyxonaning faxri: qazi, butun tovuq, bedana tuxumi, dolma bargi va yumshoq go'sht.",gift:1},
 {id:'choyxona_osh',c:'osh',n:'Choyxona oshi',kg:350000,min:400,img:'choyxona_osh',b:'Xit',d:"Qozonda damlangan klassik osh: bedana tuxumi, dolma bargi, achchiq qalampir.",gift:1},
 {id:'toshkent_osh',c:'osh',n:'Toshkent oshi',kg:320000,min:400,img:'toshkent_osh',d:"Sariq sabzi, no'xat, mayiz, qazi va bedana tuxumi bilan.",gift:1},
 {id:'qozon_kabob',c:'hot',n:'Qozon kabob',kg:340000,min:1000,img:'qozon_kabob',b:'Xit',d:"Shirali go'sht, tilla rang kartoshka va achchiq piyoz."},
 {id:'boyin_maxsus',c:'hot',n:"O'zgacha bo'yin go'shti",kg:330000,min:1000,img:'boyin_maxsus',d:"Butun bo'yin go'shti, qovurilgan yosh kartoshka va salat bargi."},
 {id:'boyin_qaynatma',c:'hot',n:"Bo'yin go'shti qaynatma",kg:300000,min:1000,img:'boyin_qaynatma',d:"Yumshoq qaynatma go'sht, sarimsoqli achchiq sous bilan."},
 {id:'koza_siltama',c:'hot',n:"Ko'za siltama",kg:280000,min:1000,img:'koza_siltama',d:"Ko'zada sekin pishgan go'sht, piyoz va o'z suvi bilan."},
 {id:'dimlama',c:'hot',n:'Dimlama',kg:250000,min:1000,img:'dimlama',d:"Rang-barang sabzavot, karam dolma va lahm go'sht."},
 {id:'kabob',c:'hot',n:'Kabob assorti',p:210000,img:'kabob',s:'5 six',d:"Go'sht, jigar, qiyma va tovuq kabob — ko'mirda."},
 {id:'svejiy',c:'salad',n:'Svejiy salat',p:35000,a:'fresh',d:"Pomidor, bodring, ko'kat, rayhon."},
 {id:'achchiq',c:'salad',n:'Achchiq-chuchuk',p:30000,a:'achchiq',d:"Oshning eng yaxshi do'sti: pomidor, piyoz, qalampir."},
 {id:'karam',c:'salad',n:'Tuzlangan karam',p:25000,a:'karam',d:"Uyda tuzlangan qarsildoq karam va sabzi."},
 {id:'tuzlama',c:'salad',n:"Tuzlangan bodring-pomidor",p:30000,a:'tuzlama',d:"Uy tuzlamasi assorti."},
 {id:'ikra',c:'salad',n:'Baqlajon ikrasi',p:32000,a:'ikra',d:"Pishgan baqlajon, pomidor, sarimsoq."},
 {id:'qatiq',c:'salad',n:'Qatiq',p:18000,a:'qatiq',d:"Sovuq, quyuq uy qatig'i."},
 {id:'suzma',c:'salad',n:'Suzma',p:25000,a:'suzma',d:"Sarimsoq va ko'kat bilan."},
 {id:'non',c:'salad',n:'Tandir non',p:8000,a:'non',d:"Issiq, endi uzilgan."},
 {id:'mojito',c:'drink',n:'Movarounnahr mojito',p:45000,a:'mojito',b:'Muallif retsepti',s:'0,5 l',d:"Yalpiz, laym, anor va muzli gazli suv. Faqat bizda."},
 {id:'cola',c:'drink',n:'Coca-Cola',p:18000,a:'cola',s:'1 l',d:'Muzdek.'},
 {id:'fanta',c:'drink',n:'Fanta',p:18000,a:'fanta',s:'1 l',d:'Muzdek.'},
 {id:'borjomi',c:'drink',n:'Borjomi',p:22000,a:'borjomi',s:'0,5 l',d:"Mineral suv — og'ir taomdan keyin."},
 {id:'choy',c:'drink',n:"Ko'k choy",p:10000,a:'choy',s:'choynak',d:"Choyxonadan choysiz ketilmaydi."},
 {id:'set_dost',c:'set',n:"Do'stlar dasturxoni",p:409000,img:'choyxona_osh',b:'Dostavka bepul',s:'3–4 kishilik',inc:[['choyxona_osh',1000],'svejiy','qatiq','cola','non','non'],gift:1},
 {id:'set_katta',c:'set',n:'Katta davra',p:1290000,img:'movarounnahr_osh',b:'Eng foydali',s:'8–10 kishilik',inc:[['mvr_osh',1500],['qozon_kabob',1000],'svejiy','achchiq','cola','cola','non','non','non','non'],gift:1},
 {id:'set_ofis',c:'set',n:'Ofisga tushlik',p:299000,img:'toshkent_osh',s:'2–3 kishilik',inc:[['toshkent_osh',800],'karam','fanta','non','non'],gift:1}
],
PAIR:{osh:['achchiq','qatiq','non','cola','choy'],hot:['svejiy','non','mojito','borjomi'],set:['mojito','suzma','ikra','choy'],salad:['non','cola','mojito'],drink:['non','svejiy','suzma']},
HITS:['mvr_osh','qozon_kabob','set_dost','mojito','boyin_maxsus'],
SHORVA:{n:"Qalampir sho'rva",p:45000,d:"Oshning qaynagan suviga suyakli go'sht, to'g'ralgan piyoz va ko'p qalampir — kosada. Ko'p joyda yo'q!"}
});
