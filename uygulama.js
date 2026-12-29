/* Sesli Kitap (telefon): fotoğraftaki yazıyı tanır (Tesseract.js, Türkçe) ve telefonun sesiyle okur.
   Masaüstü SesliKitap'taki metin hazırlığı (paragraf birleştirme, okunuş sözlüğü, tarih / = / büyük harf
   düzeltmeleri) buraya taşındı. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var KAYIT = "sesliKitap.";
  var VARSAYILAN_SOZLUK = [
    "# Okunuş sözlüğü:  yazılış = okunuş   (büyük/küçük harf ayrımı vardır)",
    "kV luk = kilovoltluk", "kV'luk = kilovoltluk", "kV = kilovolt",
    "inch = inç", "cm'i = santimetreyi", "cm'den = santimetreden"].join("\n");
  var AYLAR = "Ocak Şubat Mart Nisan Mayıs Haziran Temmuz Ağustos Eylül Ekim Kasım Aralık".split(" ");
  var CUMLE_SONU = /[.!?:;…]["'”’»)\]]*$/;

  function oku(k, v) { try { var x = localStorage.getItem(KAYIT + k); return x === null ? v : x; } catch (e) { return v; } }
  function yaz(k, v) { try { localStorage.setItem(KAYIT + k, v); } catch (e) { /* özel sekme */ } }

  // ------------------------------------------------------------ resimler ve yazı tanıma
  var resimler = [];          // {dosya, url}
  var isleniyor = false;
  var isci = null;            // Tesseract işçisi (bir kez yüklenir)

  function resimEkle(dosyalar) {
    // FileList canlıdır: input.value = "" onu boşaltır. Okuma sonradan (async) yapıldığı için önce kopyala
    // (kamera ile çekilen fotoğraf bu yüzden okunmuyordu).
    dosyalar = Array.prototype.slice.call(dosyalar || []).filter(function (d) { return d && d.size; });
    for (var i = 0; i < dosyalar.length; i++) {
      resimler.push({dosya: dosyalar[i], url: URL.createObjectURL(dosyalar[i])});
    }
    resimleriGoster();
    if (dosyalar.length) metniCikar(dosyalar);
  }
  function resimleriGoster() {
    var k = $("resimler");
    k.innerHTML = "";
    resimler.forEach(function (r, i) {
      var d = document.createElement("div");
      d.className = "resim";
      d.innerHTML = '<img alt=""><span>' + (i + 1) + '. sayfa</span><button aria-label="Kaldır">✕</button>';
      d.querySelector("img").src = r.url;
      d.querySelector("button").onclick = function () {
        URL.revokeObjectURL(r.url);
        resimler.splice(i, 1);
        resimleriGoster();
      };
      k.appendChild(d);
    });
  }
  function ilerleme(oran, yazi) {
    $("ilerleme").hidden = oran === null;
    if (oran === null) return;
    $("cubuk").style.width = Math.round(oran * 100) + "%";
    $("ilerleme_yazi").textContent = yazi;
  }

  // Fotoğrafı yazı tanımaya hazırlar: telefon yönüne göre döndürülmüş, en çok 2400 px, gri
  function hazirla(dosya) {
    return new Promise(function (tamam, hata) {
      var img = new Image();
      img.onload = function () {
        var en = img.naturalWidth, boy = img.naturalHeight, o = Math.min(1, 2400 / Math.max(en, boy));
        var c = document.createElement("canvas");
        c.width = Math.round(en * o); c.height = Math.round(boy * o);
        var x = c.getContext("2d");
        x.filter = "grayscale(1) contrast(1.25)";
        x.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        tamam(c);
      };
      img.onerror = function () { hata(new Error("Resim açılamadı")); };
      img.src = URL.createObjectURL(dosya);
    });
  }

  var simdikiSayfa = {i: 0, n: 1};
  function isciAl() {
    if (isci) return Promise.resolve(isci);
    if (!window.Tesseract) return Promise.reject(new Error("Yazı tanıma yüklenemedi. İlk kullanımda internet gerekir."));
    ilerleme(0, "Türkçe yazı tanıma hazırlanıyor… (ilk seferde ~15 MB iner)");
    return Tesseract.createWorker("tur", 1, {
      logger: function (m) {
        if (m.status === "recognizing text") {
          var o = (simdikiSayfa.i + m.progress) / simdikiSayfa.n;
          ilerleme(o, "Yazı okunuyor… " + (simdikiSayfa.n > 1 ? (simdikiSayfa.i + 1) + "/" + simdikiSayfa.n + " sayfa, " : "") +
                   "%" + Math.round(m.progress * 100));
        } else if (/load|initializ/.test(m.status || "")) {
          ilerleme(m.progress || 0, "Türkçe yazı tanıma hazırlanıyor… %" + Math.round((m.progress || 0) * 100));
        }
      }
    }).then(function (w) { isci = w; return w; });
  }

  var siradakiler = [];       // okuma sürerken çekilen fotoğraflar: bitince okunur
  function metniCikar(dosyalar) {
    if (isleniyor) { siradakiler = siradakiler.concat(Array.prototype.slice.call(dosyalar)); return; }
    isleniyor = true;
    durdur();
    var metinler = [], atlanan = 0;
    simdikiSayfa = {i: 0, n: dosyalar.length};
    isciAl().then(function (w) {
      var zincir = Promise.resolve();
      Array.prototype.forEach.call(dosyalar, function (d, i) {
        zincir = zincir.then(function () {
          simdikiSayfa.i = i;
          return hazirla(d);
        }).then(function (c) {
          return w.recognize(c, {}, {text: true, blocks: true});
        }).then(function (s) {
          var sonuc = anlamliMetin(s.data);
          atlanan += sonuc.atlanan;
          metinler.push(sonuc.metin);
        });
      });
      return zincir;
    }).then(function () {
      var yeni = metinler.filter(Boolean).join("\n\n");
      var m = $("metin");
      m.value = (m.value.trim() ? m.value.trim() + "\n\n" : "") + yeni;
      metinDegisti();
      ilerleme(null);
      durum(yeni ? "Metin hazır. Kontrol edip ▶ ile dinleyin." +
                   (atlanan ? " (Fotoğraftaki okunaksız " + atlanan + " satır metne alınmadı.)" : "")
                 : "Fotoğrafta okunabilir yazı bulunamadı. Daha yakından ve aydınlık çekin.");
    }).catch(function (e) {
      ilerleme(null);
      durum("Hata: " + (e && e.message ? e.message : e));
    }).then(function () {
      isleniyor = false;
      if (siradakiler.length) { var s = siradakiler; siradakiler = []; metniCikar(s); }
    });
  }

  // ------------------------------------------------------------ anlamsız yazıyı ayıklama
  // Fotoğrafta sayfa kenarı, yan sayfa, resim, gölge ve kâğıt dokusu da "yazı" sanılır ve
  // "ı| Şş ~ ‚İ'" gibi anlamsız satırlar çıkar. Tesseract'ın kelime güven puanı ve basit Türkçe
  // kelime kuralları ile bu satırlar ve satır başı/sonundaki çöp parçalar atılır.
  var SESLI = /[aeıioöuüâîû]/, SESLI_HEPSI = /[aeıioöuüâîû]/g;   // küçültülmüş kelimede aranır
  var NOKTALAMA_BAS = /^[„"'“‘«(\[¿¡]+/, NOKTALAMA_SON = /[.,;:!?…"'”’»)\]]+$/;
  var REKLAM = /pdf\s*fact|pdffac|created with pdf/i;            // masaüstündeki gibi
  var LISTE = /^(\d{1,2}\s*[-.)]\s*(?=\p{L})|[-•–▪*]\s+)/u;       // madde başı: yeni paragraf

  // Kelime gerçek bir kelimeye / sayıya benziyor mu?
  function kelimeDuzgun(k) {
    var t = k.text.replace(NOKTALAMA_BAS, "").replace(NOKTALAMA_SON, "");
    var g = k.confidence;
    if (!t) return false;
    if (/^\d+([.,:\/-]\d+)*(['’]\p{L}+)?$/u.test(t)) return g >= 60;       // 12, 3.5, 1923'te
    if (/^[-–—&]$/.test(t)) return true;                                      // cümle içi çizgi
    if (!/^\p{L}+(['’-]\p{L}+)*-?$/u.test(t)) return false;                   // harf + sayı + simge karışığı
    var harf = t.replace(/[^\p{L}]/gu, "");
    if (harf.length === 1) return /^[oO]$/.test(harf) || (/^\p{Lu}$/u.test(harf) && g >= 80);
    var kisaltma = harf.length <= 4 && g >= 85;                              // TL, cm, kV, Dr
    var kucuk = kucult(harf);
    if (!SESLI.test(kucuk) && !kisaltma) return false;
    if (/\S{4,}/.test(kucuk.replace(SESLI_HEPSI, " ")) && !kisaltma) return false;   // 4+ ünsüz yan yana
    if (/\p{Ll}\p{Lu}/u.test(harf) && !kisaltma) return false;               // "kiTap" gibi
    return g >= 55;
  }
  function simgeMi(k) { return !/[\p{L}\p{N}]/u.test(k.text) && !/^[-–—&]$/.test(k.text); }

  // Tek satır: çöp ise null, değilse kenarlarındaki çöpü atılmış yazısı.
  // sutun: sayfadaki ana yazı alanı; tamamen dışında kalan kelimeler (yan sayfa, kenar) atılır.
  function satiriSuz(satir, sutun) {
    var kelimeler = (satir.words || []).filter(function (k) {
      if (!k.text || !k.text.trim() || simgeMi(k)) return false;
      return !(sutun && k.bbox && (k.bbox.x1 < sutun.sol || k.bbox.x0 > sutun.sag));
    });
    if (!kelimeler.length) return null;
    var iyi = kelimeler.map(kelimeDuzgun);
    // satır başı ve sonundaki düşük güvenli bozuk parçalar (yan sayfadan taşan harfler vb.)
    var bas = 0, son = kelimeler.length - 1;
    while (bas <= son && !iyi[bas] && kelimeler[bas].confidence < 70) bas++;
    while (son >= bas && !iyi[son] && kelimeler[son].confidence < 70) son--;
    if (bas > son) return null;
    kelimeler = kelimeler.slice(bas, son + 1);
    iyi = iyi.slice(bas, son + 1);
    var sayi = iyi.filter(Boolean).length;
    if (sayi / kelimeler.length < 0.6) return null;                     // çoğu bozuk
    if (sayi < 2 && !(kelimeler.length === 1 && kelimeler[0].confidence >= 75 &&
                      /\p{L}{3,}|\d[-.\/]\d/u.test(kelimeler[0].text))) return null;  // tek kelime: başlık, tarih
    var yazi = kelimeler.map(function (k) { return k.text.trim(); }).join(" ");
    if (REKLAM.test(yazi)) return null;
    var harf = (yazi.match(/[\p{L}\p{N}]/gu) || []).length;
    if (harf / yazi.replace(/\s/g, "").length < 0.7) return null;       // simge ağırlıklı
    if (/^\d{1,4}$/.test(yazi)) return null;                             // sayfa numarası
    return yazi;
  }

  // Tesseract sonucundan paragrafları süzer: {metin, atlanan (atılan satır sayısı)}
  function anlamliMetin(veri) {
    var paragraflar = [];
    (veri.blocks || []).forEach(function (b) { paragraflar = paragraflar.concat(b.paragraphs || []); });
    if (!paragraflar.length) paragraflar = veri.paragraphs || [];
    if (!paragraflar.length) return {metin: paragraflariBirlestir(veri.text || ""), atlanan: 0};  // eski sürüm
    var sutun = anaSutun(paragraflar);
    var atlanan = 0, sonuc = [];
    paragraflar.forEach(function (p) {
      var satirlar = [], onceki = null;
      (p.lines || []).forEach(function (s) {
        var y = satiriSuz(s, sutun);
        if (!y) { if (/[\p{L}\p{N}]/u.test(s.text || "")) atlanan++; return; }
        if (onceki && sutun && s.bbox && onceki.bbox && yeniParagraf(onceki, {bbox: s.bbox, yazi: y}, sutun)) {
          sonuc.push(satirlariBirlestir(satirlar));
          satirlar = [];
        }
        satirlar.push(y);
        onceki = {bbox: s.bbox, yazi: y};
      });
      sonuc.push(satirlariBirlestir(satirlar));
    });
    var metin = sonuc.filter(function (p) { return /[\p{L}\p{N}]/u.test(p); }).join("\n\n");
    return {metin: metin, atlanan: atlanan};
  }

  // Ana yazı alanı: satırların sol/sağ kenarlarından (yüzdelik, eğik çekime dayanıklı). Satır, kelime
  // aralığından çok büyük boşluklarda parçalanır ve en uzun parça alınır: yan sayfadan aynı satıra
  // karışan parçalar kenarı kaydırmasın.
  function anaSutun(paragraflar) {
    var sol = [], sag = [], boy = [];
    paragraflar.forEach(function (p) {
      (p.lines || []).forEach(function (s) {
        var k = (s.words || []).filter(function (w) { return w.bbox && w.text && w.text.trim(); });
        if (!k.length || !s.bbox) return;
        var h = s.bbox.y1 - s.bbox.y0, parcalar = [[k[0]]];
        for (var i = 1; i < k.length; i++) {
          if (k[i].bbox.x0 - k[i - 1].bbox.x1 > 1.5 * h) parcalar.push([]);
          parcalar[parcalar.length - 1].push(k[i]);
        }
        var en = parcalar.reduce(function (a, b) { return b.length > a.length ? b : a; });
        if (en.length < 4) return;
        sol.push(en[0].bbox.x0); sag.push(en[en.length - 1].bbox.x1); boy.push(h);
      });
    });
    if (sol.length < 3) return null;
    function yuzde(a, o) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.min(a.length - 1, Math.floor(o * a.length))]; }
    var h = yuzde(boy, 0.5);
    return {sol: yuzde(sol, 0.1) - h, sag: yuzde(sag, 0.9) + h, h: h};
  }
  // Önceki satır kısa kaldı ve cümleyle bitti, ya da arada boş satır var: yeni paragraf
  function yeniParagraf(o, s, sutun) {
    if (LISTE.test(s.yazi)) return true;
    if (s.bbox.y0 - o.bbox.y1 > 0.9 * sutun.h) return true;
    var kisa = o.bbox.x1 < sutun.sag - sutun.h - 0.15 * (sutun.sag - sutun.sol);
    return kisa && CUMLE_SONU.test(o.yazi);
  }

  // Satırları tek paragrafa toplar (satır sonu tirelemesi birleştirilir)
  function satirlariBirlestir(satirlar) {
    var sonuc = "";
    satirlar.forEach(function (s) {
      if (!sonuc) sonuc = s;
      else if (/[\p{L}][-\u00ad]$/u.test(sonuc) && /^\p{Ll}/u.test(s)) sonuc = sonuc.slice(0, -1) + s;
      else sonuc += " " + s;
    });
    return sonuc.replace(/\u00ad/g, "");
  }
  function paragraflariBirlestir(yazi) {
    return yazi.replace(/\r/g, "").split(/\n\s*\n/).map(function (p) {
      return satirlariBirlestir(p.split("\n").map(function (s) { return s.replace(/\s+/g, " ").trim(); }).filter(Boolean));
    }).filter(function (p) { return /[\p{L}\p{N}]/u.test(p); }).join("\n\n");
  }

  // ------------------------------------------------------------ okunuş (masaüstü metin.okunusa_cevir)
  function sozlukKurallari() {
    var k = [];
    $("sozluk").value.split("\n").forEach(function (s) {
      if (s.indexOf("=") < 0 || /^\s*#/.test(s)) return;
      var i = s.indexOf("="), a = s.slice(0, i).trim(), b = s.slice(i + 1).trim();
      if (a) k.push([a, b]);
    });
    return k.sort(function (x, y) { return y[0].length - x[0].length; });
  }
  function kacir(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function kucult(s) { return s.replace(/I/g, "ı").replace(/İ/g, "i").toLocaleLowerCase("tr"); }
  function okunus(metin, turkce, kurallar) {
    metin = metin.replace(/’/g, "'");
    kurallar.forEach(function (k) {
      var re = new RegExp("(?<![\\p{L}\\p{N}_])" + kacir(k[0].replace(/’/g, "'")) + "(?![\\p{L}\\p{N}_])", "gu");
      metin = metin.replace(re, function () { return k[1]; });
    });
    if (turkce) {
      metin = metin.replace(/\b(\d{1,2})([-./])(\d{1,2})\2(\d{4})\b/g, function (m, g, _a, a, y) {
        g = +g; a = +a;
        return g >= 1 && g <= 31 && a >= 1 && a <= 12 ? g + " " + AYLAR[a - 1] + " " + y : m;
      });
      metin = metin.replace(/\s*=\s*/g, " eşittir ");
      metin = metin.replace(/(?<![\p{L}])[A-ZÇĞİÖŞÜÂÎÛ]{6,}(?![\p{L}])/gu, kucult);
      if (/\s/.test(metin) && metin === metin.toLocaleUpperCase("tr") && /\p{Lu}/u.test(metin)) {
        metin = metin.replace(/\p{L}{4,}/gu, kucult);    // tümü büyük harfli başlık
      }
    }
    return metin.replace(/([.·_…-])\1{3,}/g, " ");
  }

  // ------------------------------------------------------------ cümlelere bölme ve okuma görünümü
  var cumleler = [];          // {yazi, p (paragraf no)}
  var sira = 0;               // okunan cümle
  function cumlelereBol(metin) {
    var sonuc = [];
    metin.split(/\n\s*\n/).forEach(function (p, pi) {
      p = p.replace(/\s+/g, " ").trim();
      if (!/[\p{L}\p{N}]/u.test(p)) return;
      var parcalar = p.match(/[^.!?…]+(?:[.!?…]+["'”’»)\]]*|$)\s*/g) || [p];
      var birikim = "";
      parcalar.forEach(function (c) {
        // çok kısa parçalar (kısaltma: "Dr.", "1.") bir sonrakiyle birleşir
        birikim += c;
        if (birikim.trim().length < 12 && !/[!?…]\s*$/.test(birikim)) return;
        uzunBol(birikim.trim()).forEach(function (u) { sonuc.push({yazi: u, p: pi}); });
        birikim = "";
      });
      if (birikim.trim()) uzunBol(birikim.trim()).forEach(function (u) { sonuc.push({yazi: u, p: pi}); });
    });
    return sonuc;
  }
  function uzunBol(c) {            // çok uzun cümle: virgül / boşluktan ~220 harflik parçalar
    var out = [];
    while (c.length > 260) {
      var kes = c.lastIndexOf(", ", 220);
      if (kes < 80) kes = c.lastIndexOf(" ", 220);
      if (kes < 40) kes = 220;
      out.push(c.slice(0, kes + 1).trim());
      c = c.slice(kes + 1).trim();
    }
    if (c) out.push(c);
    return out;
  }
  function okumaGorunumu() {
    var k = $("okuma");
    k.innerHTML = "";
    var p = null, son = -1;
    cumleler.forEach(function (c, i) {
      if (c.p !== son) { p = document.createElement("p"); k.appendChild(p); son = c.p; }
      var s = document.createElement("span");
      s.className = "c";
      s.textContent = c.yazi + " ";
      s.onclick = function () { sira = i; baslat(); };
      p.appendChild(s);
    });
    isaretle();
  }
  function isaretle() {
    var eski = document.querySelector("#okuma .su");
    if (eski) eski.classList.remove("su");
    var s = document.querySelectorAll("#okuma .c")[sira];
    if (s && cumleler.length) {
      s.classList.add("su");
      var k = $("okuma"), ust = s.offsetTop - k.offsetTop;
      if (ust < k.scrollTop || ust > k.scrollTop + k.clientHeight - 40) k.scrollTop = ust - 40;
    }
  }
  var metinZ = null;
  function metinDegisti() {
    var m = $("metin").value;
    yaz("metin", m);
    var eskiYazi = cumleler[sira] ? cumleler[sira].yazi : null;
    cumleler = cumlelereBol(m);
    var bul = eskiYazi ? cumleler.findIndex(function (c) { return c.yazi === eskiYazi; }) : -1;
    sira = bul >= 0 ? bul : Math.min(sira, Math.max(cumleler.length - 1, 0));
    okumaGorunumu();
    dugmeler();
  }

  // ------------------------------------------------------------ seslendirme (telefonun sesi)
  var ss = window.speechSynthesis;
  var sesler = [];
  var caliyor = false;
  var jeton = 0;              // iptal edilen cümlenin onend'i yok sayılır
  var uyanik = null;          // ekran kilidi (okurken ekran kapanmasın)

  function sesleriYukle() {
    if (!ss) return;
    var hepsi = ss.getVoices();
    if (!hepsi.length) return;
    var tr = hepsi.filter(function (v) { return /^tr/i.test(v.lang); });
    sesler = tr.concat(hepsi.filter(function (v) { return tr.indexOf(v) < 0; }));
    var sec = $("ses"), kayitli = oku("ses", "");
    sec.innerHTML = "";
    sesler.forEach(function (v, i) {
      var o = document.createElement("option");
      o.value = i;
      o.textContent = v.name + " (" + v.lang + ")" + (v.localService ? "" : " – internet");
      sec.appendChild(o);
    });
    var i = sesler.findIndex(function (v) { return v.voiceURI === kayitli; });
    sec.value = i >= 0 ? i : 0;
    if (!tr.length) durum("Telefonda Türkçe ses bulunamadı. Ayarlar › Metin okuma (TTS) bölümünden Türkçe ses verisini indirin.");
  }
  function secilenSes() { return sesler[+$("ses").value] || null; }

  function konus(i) {
    var c = cumleler[i];
    if (!c) { bitti(); return; }
    var v = secilenSes();
    var u = new SpeechSynthesisUtterance(okunus(c.yazi, !v || /^tr/i.test(v.lang), sozlukKurallari()));
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "tr-TR";
    u.rate = +$("hiz").value;
    var j = ++jeton;
    u.onend = function () {
      if (j !== jeton || !caliyor) return;
      sira = i + 1;
      yaz("sira", sira);
      if (sira >= cumleler.length) { bitti(); return; }
      isaretle();
      konus(sira);
    };
    u.onerror = function (e) {
      if (j !== jeton || !caliyor) return;
      if (e.error === "interrupted" || e.error === "canceled") return;
      caliyor = false; dugmeler(); durum("Okunamadı: " + e.error);
    };
    ss.speak(u);
  }
  function baslat() {
    if (!ss) { durum("Bu tarayıcı sesli okumayı desteklemiyor."); return; }
    if (!cumleler.length) { durum("Önce bir fotoğraf çekin ya da metin yazın."); return; }
    if (sira >= cumleler.length) sira = 0;
    jeton++;
    ss.cancel();
    caliyor = true;
    dugmeler();
    isaretle();
    ekranAcik(true);
    durum("Okunuyor… Bir cümleye dokunarak oradan başlatabilirsiniz.");
    // Android'de cancel'dan hemen sonraki speak bazen yutulur: kısa bekle
    setTimeout(function () { if (caliyor) konus(sira); }, 120);
  }
  function duraklat() {
    caliyor = false;
    jeton++;
    if (ss) ss.cancel();
    yaz("sira", sira);
    ekranAcik(false);
    dugmeler();
    durum("Duraklatıldı. ▶ ile aynı cümleden sürer.");
  }
  function durdur() {
    if (caliyor) duraklat();
    sira = 0;
    yaz("sira", 0);
    isaretle();
    durum("");
  }
  function bitti() {
    caliyor = false;
    sira = 0;
    yaz("sira", 0);
    ekranAcik(false);
    dugmeler();
    isaretle();
    durum("Bitti.");
  }
  function atla(d) {
    sira = Math.max(0, Math.min(cumleler.length - 1, sira + d));
    yaz("sira", sira);
    if (caliyor) baslat(); else isaretle();
  }
  function dugmeler() {
    $("b_cal").textContent = caliyor ? "⏸" : "▶";
    var yok = !cumleler.length;
    ["b_cal", "b_geri", "b_ileri", "b_dur"].forEach(function (id) { $(id).disabled = yok; });
  }
  function ekranAcik(ac) {
    if (!("wakeLock" in navigator)) return;
    if (ac && !uyanik) navigator.wakeLock.request("screen").then(function (l) { uyanik = l; l.onrelease = function () { uyanik = null; }; }).catch(function () {});
    if (!ac && uyanik) { uyanik.release(); uyanik = null; }
  }
  function durum(y) { $("durum").textContent = y; }

  // ------------------------------------------------------------ olaylar
  $("kamera").onchange = function () { resimEkle(this.files); this.value = ""; };
  $("galeri").onchange = function () {
    var d = Array.prototype.slice.call(this.files).sort(function (a, b) {
      return a.name.localeCompare(b.name, "tr", {numeric: true});
    });
    resimEkle(d); this.value = "";
  };
  $("metin").addEventListener("input", function () {
    clearTimeout(metinZ);
    metinZ = setTimeout(metinDegisti, 400);
  });
  $("b_temizle").onclick = function () {
    if ($("metin").value.trim() && !confirm("Metin silinsin mi?")) return;
    durdur();
    $("metin").value = "";
    resimler.forEach(function (r) { URL.revokeObjectURL(r.url); });
    resimler = [];
    resimleriGoster();
    metinDegisti();
  };
  $("b_kopyala").onclick = function () {
    var m = $("metin").value;
    if (navigator.clipboard) navigator.clipboard.writeText(m).then(function () { durum("Metin kopyalandı."); });
  };
  $("b_cal").onclick = function () { if (caliyor) duraklat(); else baslat(); };
  $("b_geri").onclick = function () { atla(-1); };
  $("b_ileri").onclick = function () { atla(1); };
  $("b_dur").onclick = durdur;
  $("hiz").oninput = function () {
    $("hiz_yazi").textContent = (+this.value).toFixed(1) + "×";
    yaz("hiz", this.value);
  };
  $("hiz").onchange = function () { if (caliyor) baslat(); };
  $("ses").onchange = function () {
    var v = secilenSes();
    if (v) yaz("ses", v.voiceURI);
    if (caliyor) baslat();
  };
  $("sozluk").addEventListener("input", function () { yaz("sozluk", this.value); });
  $("b_sozluk_varsayilan").onclick = function () {
    if (!confirm("Sözlük varsayılana dönsün mü? Eklediğiniz satırlar silinir.")) return;
    $("sozluk").value = VARSAYILAN_SOZLUK;
    yaz("sozluk", VARSAYILAN_SOZLUK);
  };
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && caliyor) ekranAcik(true);
  });
  function agDurumu() { $("cevrimdisi").hidden = navigator.onLine; }
  window.addEventListener("online", agDurumu);
  window.addEventListener("offline", agDurumu);

  // ------------------------------------------------------------ açılış
  $("sozluk").value = oku("sozluk", VARSAYILAN_SOZLUK);
  $("hiz").value = oku("hiz", "1");
  $("hiz_yazi").textContent = (+$("hiz").value).toFixed(1) + "×";
  $("metin").value = oku("metin", "");
  metinDegisti();
  sira = Math.min(+oku("sira", 0) || 0, Math.max(cumleler.length - 1, 0));
  isaretle();
  agDurumu();
  if (ss) {
    sesleriYukle();
    ss.onvoiceschanged = sesleriYukle;
  } else {
    durum("Bu tarayıcı sesli okumayı desteklemiyor; Chrome ya da Safari kullanın.");
  }
  if ("serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(function () {});
  }
  // deneme için (masaüstünde dosyadan sınama)
  window.SesliKitap = {metniCikar: metniCikar, cumleler: function () { return cumleler; }, okunus: okunus,
                       sozlukKurallari: sozlukKurallari, anlamliMetin: anlamliMetin};
})();
