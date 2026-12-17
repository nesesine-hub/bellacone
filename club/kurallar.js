// Bella Club — saf iş kuralları (veritabanına dokunmaz, test edilebilir). Tarayıcıda çalışır.
// Buradaki VARSAYILAN değerler yalnızca admin panelinde ayar yoksa kullanılır.
// İşletme tüm değerleri admin panelinden değiştirir.

export const VARSAYILAN_AYARLAR = {
  siparis: {
    aktif: true,
    baslik: 'Eve sipariş ver',
    alt: 'Menüden seç, kapına gelsin',
    link: 'https://bellacone.com.tr/lezzetler.html',
  },
  genel: {
    kulupAdi: 'Bella Club',
    slogan: 'Her alışverişte bir mutluluk, her hasatta bir ödül!',
    harcamaPuanOrani: 0, // 1 TL başına ek alışveriş puanı (0 = kapalı)
  },
  urunPuanlari: {
    waffle: { isim: 'Waffle', puan: 100, aktif: true, sira: 1 },
    kruvasan: { isim: 'Kruvasan', puan: 80, aktif: true, sira: 2 },
    brownie: { isim: 'Brownie', puan: 70, aktif: true, sira: 3 },
    cookie: { isim: 'Cookie', puan: 70, aktif: true, sira: 4 },
    kahve: { isim: 'Kahve', puan: 40, aktif: true, sira: 5 },
    dondurma: { isim: 'Dondurma', puan: 30, aktif: true, sira: 6 },
  },
  seviyeler: {
    pink: { isim: 'Bella Pink', minPuan: 0, puanCarpani: 1, avantajlar: 'Kulübe hoş geldin hediyesi, doğum günü sürprizi', sira: 1 },
    gold: { isim: 'Bella Gold', minPuan: 3000, puanCarpani: 1.25, avantajlar: 'Alışverişlerde %25 fazla puan, Gold kampanyaları', sira: 2 },
    diamond: { isim: 'Bella Diamond', minPuan: 10000, puanCarpani: 1.5, avantajlar: 'Alışverişlerde %50 fazla puan, Diamond özel ödülleri', sira: 3 },
  },
  bahce: {
    aktif: true,
    sezonAdi: 'Bahar Bahçesi',
    tema: 'bahar', // bahar | yaz | sonbahar | kis
    parselSayisi: 6,
    buyumeSuresiSaat: 24,
    gerekenSulama: 3,
    sulamaAraligiSaat: 4,
    gunlukSulamaHakki: 6,
    hasatPuani: 60,
    yeniUyeTohum: 3,
    alisverisBasinaTohum: 1,
    tohumFiyatiOyunPuani: 40,
  },
  oyunlar: {
    gunlukToplamLimit: 300,
    gunlukKazancTavani: 800, // bir günde TÜM kaynaklardan (oyun, hasat, çark, kutu, giriş, hoş geldin) en fazla oyun puanı — hile tavanı
    hafiza: { aktif: true, isim: 'Waffle Hafıza', puanCarpani: 1, oyunBasiMax: 60, gunlukLimit: 120, minSureSn: 8 },
    toplama: { aktif: true, isim: 'Çilek Toplama', puanCarpani: 1, oyunBasiMax: 60, gunlukLimit: 120, minSureSn: 15 },
    eslestirme: { aktif: true, isim: 'Çilek Eşleştirme', puanCarpani: 1, oyunBasiMax: 60, gunlukLimit: 120, minSureSn: 10 },
    cark: {
      aktif: true,
      isim: 'Günlük Şans Çarkı',
      dilimler: {
        d1: { etiket: '10 Puan', tur: 'oyunPuani', miktar: 10, agirlik: 30 },
        d2: { etiket: '25 Puan', tur: 'oyunPuani', miktar: 25, agirlik: 20 },
        d3: { etiket: '1 Tohum', tur: 'tohum', miktar: 1, agirlik: 25 },
        d4: { etiket: '50 Puan', tur: 'oyunPuani', miktar: 50, agirlik: 8 },
        d5: { etiket: '2 Tohum', tur: 'tohum', miktar: 2, agirlik: 10 },
        d6: { etiket: 'Pas', tur: 'bos', miktar: 0, agirlik: 7 },
      },
    },
    kutu: {
      aktif: true,
      isim: 'Sürpriz Hediye Kutusu',
      icerik: {
        k1: { etiket: '15 Puan', tur: 'oyunPuani', miktar: 15, agirlik: 40 },
        k2: { etiket: '1 Tohum', tur: 'tohum', miktar: 1, agirlik: 35 },
        k3: { etiket: '40 Puan', tur: 'oyunPuani', miktar: 40, agirlik: 15 },
        k4: { etiket: '3 Tohum', tur: 'tohum', miktar: 3, agirlik: 10 },
      },
    },
  },
  gunlukGiris: { aktif: true, oyunPuani: 10, tohum: 0 },
  davet: { aktif: true, davetEdenPuan: 150, davetEdilenPuan: 100, kisiBasiMaxDavet: 20 },
  hosgeldin: { aktif: true, oyunPuani: 50, hediyeAciklama: '', gecerlilikGun: 30 },
  dogumGunu: { aktif: true, hediyeAciklama: 'Doğum gününe özel ücretsiz tatlı', gecerlilikGun: 7 },
};

export const KOD_ALFABESI = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // karışan harfler (0/O, 1/I) yok

export function rastgeleKod(uzunluk, rastgele = Math.random) {
  let s = '';
  for (let i = 0; i < uzunluk; i++) s += KOD_ALFABESI[Math.floor(rastgele() * KOD_ALFABESI.length)];
  return s;
}

// Europe/Istanbul takvim günü: "2026-12-06"
export function gunAnahtari(zaman = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(zaman));
}

// "12-06" (ay-gün) — doğum günü karşılaştırması için
export function ayGun(zaman = Date.now()) {
  return gunAnahtari(zaman).slice(5);
}

export function sayi(v, varsayilan = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : varsayilan;
}

// Kayıtlı ayarları varsayılanların üstüne derin birleştirir (eksik alanlar varsayılandan gelir).
export function ayarlariBirlestir(kayitli, varsayilan = VARSAYILAN_AYARLAR) {
  if (kayitli === undefined || kayitli === null) return JSON.parse(JSON.stringify(varsayilan));
  if (typeof varsayilan !== 'object' || varsayilan === null || typeof kayitli !== 'object') return kayitli;
  const sonuc = {};
  const anahtarlar = new Set([...Object.keys(varsayilan), ...Object.keys(kayitli)]);
  for (const k of anahtarlar) {
    // Ürün/seviye/dilim listelerinde admin silebilsin diye kayıtlı liste varsa olduğu gibi kullan
    if (['urunPuanlari', 'seviyeler', 'dilimler', 'icerik'].includes(k) && kayitli[k]) {
      sonuc[k] = kayitli[k];
    } else {
      sonuc[k] = ayarlariBirlestir(kayitli[k], varsayilan[k]);
    }
  }
  return sonuc;
}

export function siraliSeviyeler(seviyeler) {
  return Object.entries(seviyeler || {})
    .map(([id, s]) => ({ id, ...s, minPuan: sayi(s.minPuan), puanCarpani: sayi(s.puanCarpani, 1) || 1 }))
    .sort((a, b) => a.minPuan - b.minPuan);
}

// Toplam kazanılmış alışveriş puanına göre seviye
export function seviyeHesapla(toplamKazanilan, seviyeler) {
  const liste = siraliSeviyeler(seviyeler);
  let secilen = liste[0] || { id: 'pink', isim: 'Bella Pink', minPuan: 0, puanCarpani: 1 };
  for (const s of liste) if (sayi(toplamKazanilan) >= s.minPuan) secilen = s;
  return secilen;
}

// Kasada girilen ürünlerden alışveriş puanı
export function alisverisPuaniHesapla({ kalemler, tutar, urunPuanlari, harcamaPuanOrani, carpan }) {
  let ham = 0;
  const detay = [];
  for (const k of kalemler || []) {
    const u = urunPuanlari?.[k.urunId];
    const adet = Math.max(0, Math.floor(sayi(k.adet)));
    if (!u || u.aktif === false || adet === 0) continue;
    const p = sayi(u.puan) * adet;
    ham += p;
    detay.push({ urunId: k.urunId, isim: u.isim, adet, puan: p });
  }
  ham += Math.floor(Math.max(0, sayi(tutar)) * Math.max(0, sayi(harcamaPuanOrani)));
  const toplam = Math.floor(ham * (sayi(carpan, 1) || 1));
  return { ham, toplam, detay };
}

// Ağırlıklı rastgele seçim (çark / sürpriz kutu)
export function agirlikliSec(secenekler, rastgele = Math.random) {
  const liste = Object.entries(secenekler || {})
    .map(([id, s]) => ({ id, ...s, agirlik: Math.max(0, sayi(s.agirlik)) }))
    .filter((s) => s.agirlik > 0);
  const toplam = liste.reduce((t, s) => t + s.agirlik, 0);
  if (!toplam) return null;
  let r = rastgele() * toplam;
  for (const s of liste) {
    if (r < s.agirlik) return s;
    r -= s.agirlik;
  }
  return liste[liste.length - 1];
}

// Bir parselin büyüme durumu
export function parselDurumu(parsel, bahce, simdi = Date.now()) {
  if (!parsel || parsel.durum !== 'ekili') return { asama: 'bos', ilerleme: 0, olgun: false, sulanabilir: false };
  const sure = Math.max(1 / 60, sayi(bahce.buyumeSuresiSaat, 24)) * 3600e3; // en az 1 dakika
  const gereken = Math.max(0, sayi(bahce.gerekenSulama, 3));
  const sulama = sayi(parsel.sulama);
  const zamanOrani = Math.min(1, (simdi - sayi(parsel.ekim)) / sure);
  const suOrani = gereken === 0 ? 1 : Math.min(1, sulama / gereken);
  const ilerleme = Math.min(zamanOrani, suOrani);
  const olgun = zamanOrani >= 1 && suOrani >= 1;
  const aralik = Math.max(0, sayi(bahce.sulamaAraligiSaat, 4)) * 3600e3;
  const sulanabilir = !olgun && sulama < gereken && simdi - sayi(parsel.sonSulama) >= aralik;
  let asama = 'tohum';
  if (olgun) asama = 'olgun';
  else if (ilerleme >= 0.66) asama = 'cicek';
  else if (ilerleme >= 0.33) asama = 'filiz';
  return { asama, ilerleme, olgun, sulanabilir, sonrakiSulama: sayi(parsel.sonSulama) + aralik };
}

// Oyun skorundan puan: oyun başı ve günlük limitlerle kırpılır
export function oyunPuaniHesapla({ skor, oyun, bugunOyun, bugunToplam, gunlukToplamLimit }) {
  const ham = Math.floor(Math.max(0, sayi(skor)) * (sayi(oyun.puanCarpani, 1)));
  const oyunBasi = Math.min(ham, Math.max(0, sayi(oyun.oyunBasiMax)));
  const oyunKalan = Math.max(0, sayi(oyun.gunlukLimit) - sayi(bugunOyun));
  const toplamKalan = Math.max(0, sayi(gunlukToplamLimit) - sayi(bugunToplam));
  return Math.max(0, Math.min(oyunBasi, oyunKalan, toplamKalan));
}

// Skorun oyun süresine göre makul olup olmadığı (basit hile koruması)
export const OYUN_MAX_SKOR = { hafiza: 100, eslestirme: 100, toplama: 200 };
export function skorMakulMu(oyunId, skor, sureSn, minSureSn) {
  if (!Number.isFinite(skor) || skor < 0) return false;
  if (sureSn < sayi(minSureSn)) return false;
  if (sureSn > 60 * 30) return false; // 30 dakikadan eski oturum geçersiz
  return skor <= (OYUN_MAX_SKOR[oyunId] ?? 100);
}

// Kampanya bu üye için şu an geçerli mi?
export function kampanyaGecerliMi(kampanya, { simdi = Date.now(), seviyeId } = {}) {
  if (!kampanya || kampanya.aktif === false) return { gecerli: false, neden: 'Kampanya aktif değil' };
  const bugun = gunAnahtari(simdi);
  if (kampanya.baslangic && bugun < kampanya.baslangic) return { gecerli: false, neden: 'Kampanya henüz başlamadı' };
  if (kampanya.bitis && bugun > kampanya.bitis) return { gecerli: false, neden: 'Kampanya sona erdi' };
  const seviyeler = kampanya.seviyeler ? Object.keys(kampanya.seviyeler).filter((k) => kampanya.seviyeler[k]) : [];
  if (seviyeler.length && !seviyeler.includes(seviyeId)) return { gecerli: false, neden: 'Bu kampanya üyelik seviyene özel değil' };
  if (kampanya.gunler) {
    const haftaGunu = new Date(new Date(simdi).toLocaleString('en-US', { timeZone: 'Europe/Istanbul' })).getDay(); // 0=Pazar
    const izinli = Object.keys(kampanya.gunler).filter((k) => kampanya.gunler[k]).map(Number);
    if (izinli.length && !izinli.includes(haftaGunu)) return { gecerli: false, neden: 'Kampanya bugün geçerli değil' };
  }
  return { gecerli: true };
}

// "5 waffle alana 1 kruvasan" tipi sayaç: yeni sayaç değeri ve kazanılan hediye sayısı
export function sayacIlerlet(mevcut, eklenen, gereken) {
  const g = Math.max(1, Math.floor(sayi(gereken, 1)));
  const toplam = Math.max(0, Math.floor(sayi(mevcut))) + Math.max(0, Math.floor(sayi(eklenen)));
  return { yeniSayac: toplam % g, kazanilan: Math.floor(toplam / g) };
}

// İstanbul takvim günü numarası (UTC+3): veritabanı kuralları da aynı hesabı yapar
export const GUN_MS = 86400000;
export const TR_FARK_MS = 3 * 3600000;
export function gunNo(zaman = Date.now()) {
  return Math.floor((zaman + TR_FARK_MS) / GUN_MS);
}
