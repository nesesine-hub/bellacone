'use strict';
// Bella Club — Cloud Functions
// Tüm puan, tohum, kupon ve oyun ödülleri yalnızca burada (sunucuda) hesaplanır ve yazılır.
// İstemciler (üye uygulaması, kasa, admin) bu fonksiyonları çağırır; veritabanı kuralları
// istemcilerin puan/kupon alanlarına doğrudan yazmasını engeller.

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');
const admin = require('firebase-admin');
const K = require('./kurallar');

// Veritabanı adresi açıkça verilir: Firebase yapılandırması eksik olsa bile (ör. emülatör)
// fonksiyonlar istemcilerle aynı veritabanını kullanır.
const firebaseYapi = JSON.parse(process.env.FIREBASE_CONFIG || '{}');
const projeId = firebaseYapi.projectId || process.env.GCLOUD_PROJECT || 'bellacone-7ee34';
// Emülatör FIREBASE_CONFIG'e eski biçimli (projeId.firebaseio.com) adres koyabiliyor; site ise -default-rtdb kullanıyor.
const veritabaniUrl = (firebaseYapi.databaseURL || '').includes('-default-rtdb')
  ? firebaseYapi.databaseURL
  : `https://${projeId}-default-rtdb.firebaseio.com`;
admin.initializeApp({ databaseURL: veritabaniUrl });
setGlobalOptions({ region: 'europe-west1', maxInstances: 10 });

const db = () => admin.database();
const kok = (yol) => db().ref(yol);
const simdi = () => Date.now();

// ---------- Yardımcılar ----------

let ayarOnbellek = { zaman: 0, deger: null };
async function ayarlar() {
  if (ayarOnbellek.deger && simdi() - ayarOnbellek.zaman < 15e3) return ayarOnbellek.deger;
  const snap = await kok('club/ayarlar').get();
  const deger = K.ayarlariBirlestir(snap.val());
  ayarOnbellek = { zaman: simdi(), deger };
  return deger;
}

function hata(kod, mesaj) {
  return new HttpsError(kod, mesaj);
}

function girisGerekli(req) {
  if (!req.auth) throw hata('unauthenticated', 'Lütfen giriş yap.');
  return req.auth.uid;
}

async function rol(uid) {
  return (await kok(`roller/${uid}`).get()).val();
}

async function personelGerekli(req) {
  const uid = girisGerekli(req);
  const r = await rol(uid);
  if (r !== 'admin' && r !== 'personel') throw hata('permission-denied', 'Bu işlem için personel yetkisi gerekir.');
  return { uid, rol: r };
}

async function adminGerekli(req) {
  const uid = girisGerekli(req);
  if ((await rol(uid)) !== 'admin') throw hata('permission-denied', 'Bu işlem için yönetici yetkisi gerekir.');
  return uid;
}

async function uyeGetir(uid) {
  const u = (await kok(`club/uyeler/${uid}`).get()).val();
  if (!u) throw hata('failed-precondition', 'Önce Bella Club üyeliğini tamamla.');
  return u;
}

async function uyeGerekli(req) {
  const uid = girisGerekli(req);
  return { uid, uye: await uyeGetir(uid) };
}

function metin(v, max = 120) {
  return String(v ?? '').trim().slice(0, max);
}

const HESAP_ALANI = { alisveris: 'alisverisPuani', oyun: 'oyunPuani', tohum: 'tohum' };

// Bakiye değiştir (transaction). Yetersiz bakiyede hata fırlatır. Hareket kaydı da yazar.
async function bakiyeDegistir(uid, hesap, miktar, { aciklama, tur, personel = null, seviyeyeSay = false, ref = null } = {}) {
  const alan = HESAP_ALANI[hesap];
  if (!alan) throw new Error('Geçersiz hesap: ' + hesap);
  miktar = Math.trunc(miktar);
  if (!miktar) return null;
  let yetersiz = false;
  const sonuc = await kok(`club/uyeler/${uid}`).transaction((u) => {
    if (u === null) return u; // ilk okumada null gelebilir; gerçek değerle tekrar çalışır
    const mevcut = K.sayi(u[alan]);
    if (mevcut + miktar < 0) { yetersiz = true; return; }
    yetersiz = false;
    u[alan] = mevcut + miktar;
    if (seviyeyeSay && miktar > 0) u.toplamKazanilanAlisveris = K.sayi(u.toplamKazanilanAlisveris) + miktar;
    return u;
  });
  if (yetersiz || !sonuc.committed) {
    const adlar = { alisveris: 'alışveriş puanın', oyun: 'oyun puanın', tohum: 'tohumun' };
    throw hata('failed-precondition', `Yeterli ${adlar[hesap]} yok.`);
  }
  if (!sonuc.snapshot.exists()) throw hata('failed-precondition', 'Üyelik bulunamadı.');
  await kok(`club/hareketler/${uid}`).push({
    hesap, miktar, tur: tur || 'diger', aciklama: metin(aciklama, 200), zaman: simdi(),
    ...(personel ? { personel } : {}), ...(ref ? { ref } : {}),
  });
  const istatAlan = hesap === 'tohum' ? null : (miktar > 0 ? `dagitilan_${hesap}` : `harcanan_${hesap}`);
  if (istatAlan) await kok(`club/istatistik/${istatAlan}`).transaction((v) => K.sayi(v) + Math.abs(miktar));
  return sonuc.snapshot.val();
}

async function bildirimYaz(uid, { baslik, mesaj, tur = 'genel' }) {
  await kok(`club/bildirimler/${uid}`).push({ baslik: metin(baslik, 80), mesaj: metin(mesaj, 300), tur, zaman: simdi(), okundu: false });
}

async function kuponOlustur(uid, { isim, aciklama = '', kaynak, gecerlilikGun = 30, odulId = null, kampanyaId = null, kosullar = '' }) {
  let kod;
  for (let i = 0; i < 5; i++) {
    kod = K.rastgeleKod(8);
    const r = await kok(`club/kuponIndex/${kod}`).transaction((v) => (v === null ? { uid } : undefined));
    if (r.committed) break;
    kod = null;
  }
  if (!kod) throw hata('internal', 'Kupon kodu üretilemedi, tekrar dene.');
  const ref = kok(`club/kuponlar/${uid}`).push();
  const gun = Math.max(1, Math.floor(K.sayi(gecerlilikGun, 30)));
  const kupon = {
    kod, isim: metin(isim, 80), aciklama: metin(aciklama, 300), kosullar: metin(kosullar, 300), kaynak,
    durum: 'aktif', olusturma: simdi(), sonKullanma: simdi() + gun * 86400e3,
    ...(odulId ? { odulId } : {}), ...(kampanyaId ? { kampanyaId } : {}),
  };
  await ref.set(kupon);
  await kok(`club/kuponIndex/${kod}`).set({ uid, kuponId: ref.key });
  await bildirimYaz(uid, { baslik: 'Yeni kuponun var 🎁', mesaj: `${kupon.isim} kuponun hazır. Kasada QR kodunu göstermen yeterli.`, tur: 'kupon' });
  return { id: ref.key, ...kupon };
}

async function logYaz(personelUid, islem, detay) {
  await kok('club/islemLog').push({ personel: personelUid, islem, detay, zaman: simdi() });
}

async function seviyeGuncelle(uid) {
  const a = await ayarlar();
  const u = (await kok(`club/uyeler/${uid}`).get()).val();
  if (!u) return null;
  const s = K.seviyeHesapla(u.toplamKazanilanAlisveris, a.seviyeler);
  if (u.seviye !== s.id) {
    await kok(`club/uyeler/${uid}/seviye`).set(s.id);
    if (u.seviye) await bildirimYaz(uid, { baslik: `Tebrikler! Artık ${s.isim} üyesisin ✨`, mesaj: s.avantajlar || '', tur: 'seviye' });
  }
  return s;
}

// ---------- Üye işlemleri ----------

exports.uyeOl = onCall(async (req) => {
  const uid = girisGerekli(req);
  const d = req.data || {};
  // Zaten üyeyse hiçbir şey değiştirme (tekrar çağrı bakiyeyi sıfırlamaz)
  const mevcut = (await kok(`club/uyeler/${uid}`).get()).val();
  if (mevcut) return { yeni: false };
  if (d.kvkkOnay !== true) throw hata('invalid-argument', 'Devam etmek için aydınlatma metnini onaylamalısın.');
  const ad = metin(d.ad, 60);
  if (ad.length < 2) throw hata('invalid-argument', 'Adını yazmalısın.');
  const dogumGunu = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d.dogumGunu || '') ? d.dogumGunu : null;

  const a = await ayarlar();
  // Davet kodu kontrolü (kendi kendini davet etmek, kodu olmayan, limit aşmış davetçi engellenir)
  let davetEden = null;
  const davetKoduGirilen = metin(d.davetKodu, 12).toUpperCase();
  if (davetKoduGirilen && a.davet.aktif) {
    const davetci = (await kok(`club/davetIndex/${davetKoduGirilen}`).get()).val();
    if (!davetci) throw hata('invalid-argument', 'Davet kodu bulunamadı.');
    if (davetci === uid) throw hata('invalid-argument', 'Kendi davet kodunu kullanamazsın.');
    const davetciUye = (await kok(`club/uyeler/${davetci}`).get()).val();
    if (davetciUye && K.sayi(davetciUye.davetSayisi) < K.sayi(a.davet.kisiBasiMaxDavet, 20)) davetEden = davetci;
  }

  let davetKodu;
  for (let i = 0; i < 5 && !davetKodu; i++) {
    const k = K.rastgeleKod(6);
    const r = await kok(`club/davetIndex/${k}`).transaction((v) => (v === null ? uid : undefined));
    if (r.committed) davetKodu = k;
  }
  let qr;
  for (let i = 0; i < 5 && !qr; i++) {
    const k = K.rastgeleKod(16);
    const r = await kok(`club/qrIndex/${k}`).transaction((v) => (v === null ? uid : undefined));
    if (r.committed) qr = k;
  }
  if (!davetKodu || !qr) throw hata('internal', 'Üyelik oluşturulamadı, tekrar dene.');

  const ilkSeviye = K.siraliSeviyeler(a.seviyeler)[0];
  const email = req.auth.token.email || null;
  await kok(`club/uyeler/${uid}`).set({
    ad, email, dogumGunu, kayit: simdi(), davetKodu, qr,
    davetEden: davetEden || null, davetDurumu: davetEden ? 'bekliyor' : null,
    seviye: ilkSeviye ? ilkSeviye.id : 'pink',
    alisverisPuani: 0, oyunPuani: 0, toplamKazanilanAlisveris: 0, alisverisSayisi: 0, tohum: 0, davetSayisi: 0,
    kvkkOnay: simdi(), pazarlamaIzni: d.pazarlamaIzni === true,
    bildirimTercihleri: { kampanya: d.pazarlamaIzni === true, hasat: true, puan: true, kupon: true },
  });
  await kok('club/istatistik/toplamUye').transaction((v) => K.sayi(v) + 1);

  const parseller = {};
  for (let i = 0; i < K.sayi(a.bahce.parselSayisi, 6); i++) parseller[`p${i}`] = { durum: 'bos' };
  await kok(`club/bahceler/${uid}`).set({ parseller, olusturma: simdi() });

  if (a.bahce.aktif && K.sayi(a.bahce.yeniUyeTohum) > 0) {
    await bakiyeDegistir(uid, 'tohum', K.sayi(a.bahce.yeniUyeTohum), { tur: 'hosgeldin', aciklama: 'Hoş geldin tohumları' });
  }
  if (a.hosgeldin.aktif) {
    if (K.sayi(a.hosgeldin.oyunPuani) > 0) {
      await bakiyeDegistir(uid, 'oyun', K.sayi(a.hosgeldin.oyunPuani), { tur: 'hosgeldin', aciklama: 'Hoş geldin bonusu' });
    }
    if (metin(a.hosgeldin.hediyeAciklama)) {
      await kuponOlustur(uid, { isim: 'Hoş Geldin Hediyesi', aciklama: a.hosgeldin.hediyeAciklama, kaynak: 'hosgeldin', gecerlilikGun: a.hosgeldin.gecerlilikGun });
    }
  }
  await bildirimYaz(uid, { baslik: `${a.genel.kulupAdi}'a hoş geldin 🍓`, mesaj: 'Çilek tarlana tohumlarını ek, alışverişlerinde puan kazan!', tur: 'genel' });
  return { yeni: true };
});

exports.gunlukGiris = onCall(async (req) => {
  const { uid, uye } = await uyeGerekli(req);
  const a = await ayarlar();
  const gun = K.gunAnahtari();
  const r = await kok(`club/gunluk/${uid}/${gun}/giris`).transaction((v) => (v ? undefined : simdi()));
  await kok(`club/uyeler/${uid}/sonGiris`).set(simdi());
  await kok(`club/aktiflik/${gun}/${uid}`).set(true);
  const sonuc = { yeniGun: r.committed, oyunPuani: 0, tohum: 0, dogumGunu: false };
  if (!r.committed) return sonuc;

  if (a.gunlukGiris.aktif) {
    sonuc.oyunPuani = K.sayi(a.gunlukGiris.oyunPuani);
    sonuc.tohum = K.sayi(a.gunlukGiris.tohum);
    if (sonuc.oyunPuani > 0) await bakiyeDegistir(uid, 'oyun', sonuc.oyunPuani, { tur: 'gunlukGiris', aciklama: 'Günlük giriş ödülü' });
    if (sonuc.tohum > 0) await bakiyeDegistir(uid, 'tohum', sonuc.tohum, { tur: 'gunlukGiris', aciklama: 'Günlük giriş tohumu' });
  }
  // Doğum günü hediyesi (yılda bir)
  if (a.dogumGunu.aktif && uye.dogumGunu && uye.dogumGunu === K.ayGun()) {
    const yil = gun.slice(0, 4);
    const dg = await kok(`club/uyeler/${uid}/dogumGunuHediyeYili`).transaction((v) => (v === yil ? undefined : yil));
    if (dg.committed) {
      await kuponOlustur(uid, { isim: 'Doğum Günü Hediyesi 🎂', aciklama: a.dogumGunu.hediyeAciklama, kaynak: 'dogumGunu', gecerlilikGun: a.dogumGunu.gecerlilikGun });
      sonuc.dogumGunu = true;
    }
  }
  return sonuc;
});

// ---------- Bella Garden ----------

async function bahceIslem(req, islem) {
  const { uid } = await uyeGerekli(req);
  const a = await ayarlar();
  if (!a.bahce.aktif) throw hata('failed-precondition', 'Bahçe şu an kapalı.');
  const parselId = metin(req.data?.parsel, 10);
  if (!/^p\d{1,2}$/.test(parselId) || Number(parselId.slice(1)) >= K.sayi(a.bahce.parselSayisi, 6)) {
    throw hata('invalid-argument', 'Geçersiz parsel.');
  }
  return { uid, a, parselId, ref: kok(`club/bahceler/${uid}/parseller/${parselId}`) };
}

exports.bahceEk = onCall(async (req) => {
  const { uid, parselId, ref } = await bahceIslem(req);
  const mevcut = (await ref.get()).val();
  if (mevcut && mevcut.durum === 'ekili') throw hata('failed-precondition', 'Bu parsel zaten ekili.');
  await bakiyeDegistir(uid, 'tohum', -1, { tur: 'ekim', aciklama: 'Çilek ekildi' });
  const r = await ref.transaction((p) => (p && p.durum === 'ekili' ? undefined : { durum: 'ekili', ekim: simdi(), sulama: 0, sonSulama: 0 }));
  if (!r.committed) {
    await bakiyeDegistir(uid, 'tohum', 1, { tur: 'iade', aciklama: 'Ekim yapılamadı, tohum iade' });
    throw hata('failed-precondition', 'Bu parsel zaten ekili.');
  }
  return { parsel: parselId, ...r.snapshot.val() };
});

exports.bahceSula = onCall(async (req) => {
  const { uid, a, ref } = await bahceIslem(req);
  const gun = K.gunAnahtari();
  const hak = K.sayi(a.bahce.gunlukSulamaHakki, 6);
  const kullanildi = K.sayi((await kok(`club/gunluk/${uid}/${gun}/sulama`).get()).val());
  if (kullanildi >= hak) throw hata('resource-exhausted', 'Bugünkü sulama hakkın bitti. Yarın tekrar gel!');
  let neden = null;
  const r = await ref.transaction((p) => {
    if (p === null) return null; // önbellek boş: sunucu değeriyle tekrar çalışır
    const d = K.parselDurumu(p, a.bahce);
    if (p.durum !== 'ekili') { neden = 'Önce tohum ekmelisin.'; return; }
    if (!d.sulanabilir) { neden = d.olgun ? 'Çileklerin olgun, hasat zamanı!' : 'Bu bitki şimdilik yeterince su aldı.'; return; }
    neden = null;
    p.sulama = K.sayi(p.sulama) + 1;
    p.sonSulama = simdi();
    return p;
  });
  if (!r.committed || !r.snapshot.exists()) throw hata('failed-precondition', neden || 'Önce tohum ekmelisin.');
  const hakSonuc = await kok(`club/gunluk/${uid}/${gun}/sulama`).transaction((v) => (K.sayi(v) >= hak ? undefined : K.sayi(v) + 1));
  if (!hakSonuc.committed) throw hata('resource-exhausted', 'Bugünkü sulama hakkın bitti.');
  return { kalanHak: hak - hakSonuc.snapshot.val() };
});

exports.bahceHasat = onCall(async (req) => {
  const { uid, a, ref, parselId } = await bahceIslem(req);
  const r = await ref.transaction((p) => {
    if (p === null) return null;
    return K.parselDurumu(p, a.bahce).olgun ? { durum: 'bos' } : undefined;
  });
  if (!r.committed || !r.snapshot.exists()) throw hata('failed-precondition', 'Çileklerin henüz olgunlaşmadı.');
  const puan = K.sayi(a.bahce.hasatPuani);
  await bakiyeDegistir(uid, 'oyun', puan, { tur: 'hasat', aciklama: 'Çilek hasadı', ref: parselId });
  await kok(`club/uyeler/${uid}/hasatSayisi`).transaction((v) => K.sayi(v) + 1);
  return { puan };
});

exports.tohumSatinAl = onCall(async (req) => {
  const { uid } = await uyeGerekli(req);
  const a = await ayarlar();
  const adet = Math.floor(K.sayi(req.data?.adet, 1));
  if (adet < 1 || adet > 10) throw hata('invalid-argument', 'Tek seferde 1-10 tohum alabilirsin.');
  const fiyat = K.sayi(a.bahce.tohumFiyatiOyunPuani);
  if (fiyat <= 0) throw hata('failed-precondition', 'Tohum satışı şu an kapalı.');
  await bakiyeDegistir(uid, 'oyun', -fiyat * adet, { tur: 'tohumAlim', aciklama: `${adet} tohum satın alındı` });
  await bakiyeDegistir(uid, 'tohum', adet, { tur: 'tohumAlim', aciklama: `${adet} tohum satın alındı` });
  return { adet };
});

// ---------- Mini oyunlar ----------

const SKORLU_OYUNLAR = ['hafiza', 'toplama', 'eslestirme'];

exports.oyunBaslat = onCall(async (req) => {
  const { uid } = await uyeGerekli(req);
  const oyunId = metin(req.data?.oyun, 20);
  const a = await ayarlar();
  if (!SKORLU_OYUNLAR.includes(oyunId) || !a.oyunlar[oyunId]?.aktif) throw hata('invalid-argument', 'Bu oyun şu an kapalı.');
  const ref = kok(`club/oyunOturum/${uid}`).push();
  await ref.set({ oyun: oyunId, baslangic: simdi() });
  return { oturumId: ref.key };
});

exports.oyunBitir = onCall(async (req) => {
  const { uid } = await uyeGerekli(req);
  const oturumId = metin(req.data?.oturumId, 40);
  const skor = Math.floor(K.sayi(req.data?.skor, -1));
  if (!oturumId) throw hata('invalid-argument', 'Oturum bulunamadı.');
  const oturumRef = kok(`club/oyunOturum/${uid}/${oturumId}`);
  // Oturumu atomik olarak tüket: aynı oturumdan ikinci kez puan alınamaz
  let oturum = null;
  const r = await oturumRef.transaction((o) => {
    if (o === null) return o;
    if (o.bitti) return;
    oturum = { ...o };
    o.bitti = simdi();
    return o;
  });
  if (!r.committed || !oturum) throw hata('failed-precondition', 'Bu oyun oturumu geçersiz veya zaten tamamlandı.');
  const a = await ayarlar();
  const oyun = a.oyunlar[oturum.oyun];
  const sureSn = (simdi() - oturum.baslangic) / 1000;
  if (!oyun?.aktif || !K.skorMakulMu(oturum.oyun, skor, sureSn, oyun.minSureSn)) {
    await oturumRef.update({ skor, kazanilan: 0, gecersiz: true });
    return { kazanilan: 0, mesaj: 'Skor doğrulanamadı.' };
  }
  const gun = K.gunAnahtari();
  const gunRef = kok(`club/gunluk/${uid}/${gun}/oyun`);
  let kazanilan = 0;
  await gunRef.transaction((g) => {
    g = g || {};
    kazanilan = K.oyunPuaniHesapla({
      skor, oyun, bugunOyun: K.sayi(g[oturum.oyun]), bugunToplam: K.sayi(g.toplam), gunlukToplamLimit: a.oyunlar.gunlukToplamLimit,
    });
    g[oturum.oyun] = K.sayi(g[oturum.oyun]) + kazanilan;
    g.toplam = K.sayi(g.toplam) + kazanilan;
    return g;
  });
  if (kazanilan > 0) await bakiyeDegistir(uid, 'oyun', kazanilan, { tur: 'oyun', aciklama: `${oyun.isim} — ${skor} skor`, ref: oturum.oyun });
  await oturumRef.update({ skor, kazanilan });
  return { kazanilan, mesaj: kazanilan > 0 ? null : 'Bugünkü oyun puanı limitine ulaştın; yine de oynayabilirsin!' };
});

async function gunlukSans(req, oyunId, alan) {
  const { uid } = await uyeGerekli(req);
  const a = await ayarlar();
  const oyun = a.oyunlar[oyunId];
  if (!oyun?.aktif) throw hata('failed-precondition', 'Bu oyun şu an kapalı.');
  const gun = K.gunAnahtari();
  const secilen = K.agirlikliSec(oyun[alan]);
  if (!secilen) throw hata('failed-precondition', 'Bu oyunun ödülleri henüz ayarlanmadı.');
  const r = await kok(`club/gunluk/${uid}/${gun}/${oyunId}`).transaction((v) => (v ? undefined : { sonuc: secilen.id, zaman: simdi() }));
  if (!r.committed) throw hata('resource-exhausted', 'Bugünkü hakkını kullandın. Yarın tekrar dene!');
  if (secilen.tur === 'oyunPuani' && K.sayi(secilen.miktar) > 0) {
    await bakiyeDegistir(uid, 'oyun', K.sayi(secilen.miktar), { tur: oyunId, aciklama: `${oyun.isim}: ${secilen.etiket}` });
  } else if (secilen.tur === 'tohum' && K.sayi(secilen.miktar) > 0) {
    await bakiyeDegistir(uid, 'tohum', K.sayi(secilen.miktar), { tur: oyunId, aciklama: `${oyun.isim}: ${secilen.etiket}` });
  }
  return { id: secilen.id, etiket: secilen.etiket, tur: secilen.tur, miktar: K.sayi(secilen.miktar) };
}

exports.carkCevir = onCall((req) => gunlukSans(req, 'cark', 'dilimler'));
exports.kutuAc = onCall((req) => gunlukSans(req, 'kutu', 'icerik'));

// ---------- Ödüller ve kampanyalar ----------

exports.odulAl = onCall(async (req) => {
  const { uid, uye } = await uyeGerekli(req);
  const odulId = metin(req.data?.odulId, 40);
  const odul = (await kok(`club/oduller/${odulId}`).get()).val();
  if (!odul || odul.aktif === false) throw hata('not-found', 'Bu ödül şu an alınamıyor.');
  const hesap = odul.puanTuru === 'oyun' ? 'oyun' : 'alisveris';
  const bedel = Math.floor(K.sayi(odul.puan));
  if (bedel <= 0) throw hata('failed-precondition', 'Bu ödülün puanı ayarlanmamış.');
  if (odul.seviyeler && Object.values(odul.seviyeler).some(Boolean) && !odul.seviyeler[uye.seviye]) {
    throw hata('permission-denied', 'Bu ödül farklı bir üyelik seviyesine özel.');
  }
  // Stok: club/odulStok/{id}/kullanilan (admin panelindeki stok alanı üst sınırdır)
  const stokVar = odul.stok !== undefined && odul.stok !== null && odul.stok !== '';
  if (stokVar) {
    const s = await kok(`club/odulStok/${odulId}`).transaction((v) => (K.sayi(v) >= K.sayi(odul.stok) ? undefined : K.sayi(v) + 1));
    if (!s.committed) throw hata('resource-exhausted', 'Bu ödülün stoğu tükendi.');
  }
  try {
    await bakiyeDegistir(uid, hesap, -bedel, { tur: 'odul', aciklama: `Ödül: ${odul.isim}`, ref: odulId });
  } catch (e) {
    if (stokVar) await kok(`club/odulStok/${odulId}`).transaction((v) => Math.max(0, K.sayi(v) - 1));
    throw e;
  }
  const kupon = await kuponOlustur(uid, {
    isim: odul.isim, aciklama: odul.aciklama || '', kosullar: odul.kosullar || '', kaynak: 'odul', odulId,
    gecerlilikGun: odul.gecerlilikGun || 30,
  });
  return { kupon };
});

exports.kampanyaKuponAl = onCall(async (req) => {
  const { uid, uye } = await uyeGerekli(req);
  const kampanyaId = metin(req.data?.kampanyaId, 40);
  const k = (await kok(`club/kampanyalar/${kampanyaId}`).get()).val();
  if (!k || k.tur !== 'kupon') throw hata('not-found', 'Kampanya bulunamadı.');
  const g = K.kampanyaGecerliMi(k, { seviyeId: uye.seviye });
  if (!g.gecerli) throw hata('failed-precondition', g.neden);
  const kisiLimit = Math.floor(K.sayi(k.kullaniciBasiLimit, 1)) || 1;
  const kisi = await kok(`club/kampanyaKullanim/${kampanyaId}/uyeler/${uid}`).transaction((v) => (K.sayi(v) >= kisiLimit ? undefined : K.sayi(v) + 1));
  if (!kisi.committed) throw hata('resource-exhausted', 'Bu kampanyadan alabileceğin kupon sınırına ulaştın.');
  if (K.sayi(k.toplamLimit) > 0) {
    const top = await kok(`club/kampanyaKullanim/${kampanyaId}/toplam`).transaction((v) => (K.sayi(v) >= K.sayi(k.toplamLimit) ? undefined : K.sayi(v) + 1));
    if (!top.committed) {
      await kok(`club/kampanyaKullanim/${kampanyaId}/uyeler/${uid}`).transaction((v) => Math.max(0, K.sayi(v) - 1));
      throw hata('resource-exhausted', 'Bu kampanyanın kuponları tükendi.');
    }
  }
  const kosullar = [k.kosullar, K.sayi(k.minTutar) > 0 ? `En az ${K.sayi(k.minTutar)} ₺ alışverişte geçerli.` : ''].filter(Boolean).join(' ');
  const kupon = await kuponOlustur(uid, { isim: k.baslik, aciklama: k.aciklama, kosullar, kaynak: 'kampanya', kampanyaId, gecerlilikGun: k.kuponGecerlilikGun || 7 });
  return { kupon };
});

// ---------- Kasa (personel) ----------

async function qrdanUid(qr) {
  const temiz = metin(qr, 40).replace(/^BC:/, '');
  if (!temiz) throw hata('invalid-argument', 'QR kod okunamadı.');
  const uid = (await kok(`club/qrIndex/${temiz}`).get()).val();
  if (!uid) throw hata('not-found', 'Bu QR koduna ait üye bulunamadı.');
  return uid;
}

function aktifKuponlar(kuponlar) {
  return Object.entries(kuponlar || {})
    .map(([id, k]) => ({ id, ...k }))
    .filter((k) => k.durum === 'aktif' && k.sonKullanma > simdi())
    .sort((a, b) => a.sonKullanma - b.sonKullanma);
}

exports.uyeBul = onCall(async (req) => {
  await personelGerekli(req);
  const uid = await qrdanUid(req.data?.qr);
  const [uye, kuponlar, a, kampanyalar] = await Promise.all([
    uyeGetir(uid),
    kok(`club/kuponlar/${uid}`).get().then((s) => s.val()),
    ayarlar(),
    kok('club/kampanyalar').get().then((s) => s.val() || {}),
  ]);
  const seviye = a.seviyeler[uye.seviye] || {};
  const sayaclar = Object.entries(kampanyalar)
    .filter(([, k]) => k.tur === 'sayac' && K.kampanyaGecerliMi(k, { seviyeId: uye.seviye }).gecerli)
    .map(([id, k]) => ({ id, baslik: k.baslik, mevcut: K.sayi(uye.sayaclar?.[id]), gereken: K.sayi(k.gerekenAdet) }));
  return {
    uid, ad: uye.ad, seviye: uye.seviye, seviyeAdi: seviye.isim || uye.seviye,
    alisverisPuani: K.sayi(uye.alisverisPuani), oyunPuani: K.sayi(uye.oyunPuani), alisverisSayisi: K.sayi(uye.alisverisSayisi),
    dogumGunuBugun: !!uye.dogumGunu && uye.dogumGunu === K.ayGun(),
    kuponlar: aktifKuponlar(kuponlar), sayaclar,
  };
});

exports.alisverisEkle = onCall(async (req) => {
  const personel = await personelGerekli(req);
  const d = req.data || {};
  const istekId = metin(d.istekId, 64);
  if (!/^[\w-]{8,64}$/.test(istekId)) throw hata('invalid-argument', 'Geçersiz istek.');
  const uid = await qrdanUid(d.qr);
  const uye = await uyeGetir(uid);
  const a = await ayarlar();
  const kalemler = (Array.isArray(d.kalemler) ? d.kalemler : []).slice(0, 50).map((k) => ({ urunId: metin(k.urunId, 40), adet: Math.min(50, Math.floor(K.sayi(k.adet))) }));
  const tutar = Math.max(0, Math.min(100000, K.sayi(d.tutar)));
  const seviye = a.seviyeler[uye.seviye] || { puanCarpani: 1 };
  const hesap = K.alisverisPuaniHesapla({ kalemler, tutar, urunPuanlari: a.urunPuanlari, harcamaPuanOrani: a.genel.harcamaPuanOrani, carpan: seviye.puanCarpani });
  if (hesap.toplam <= 0 && kalemler.every((k) => k.adet <= 0)) throw hata('invalid-argument', 'En az bir ürün seç veya tutar gir.');

  // Aynı fiş iki kez işlenemez (çift dokunma / tekrar gönderim koruması)
  const istek = await kok(`club/istekler/${istekId}`).transaction((v) => (v ? undefined : { uid, personel: personel.uid, zaman: simdi() }));
  if (!istek.committed) throw hata('already-exists', 'Bu alışveriş zaten kaydedildi.');

  const aciklama = hesap.detay.map((x) => `${x.adet}× ${x.isim}`).join(', ') || `${tutar} ₺ alışveriş`;
  if (hesap.toplam > 0) {
    await bakiyeDegistir(uid, 'alisveris', hesap.toplam, { tur: 'alisveris', aciklama, personel: personel.uid, seviyeyeSay: true, ref: istekId });
  }
  await kok(`club/uyeler/${uid}/alisverisSayisi`).transaction((v) => K.sayi(v) + 1);
  await kok(`club/alisverisler/${istekId}`).set({ uid, personel: personel.uid, kalemler: hesap.detay, tutar, puan: hesap.toplam, zaman: simdi() });

  const kazanimlar = [];
  if (a.bahce.aktif && K.sayi(a.bahce.alisverisBasinaTohum) > 0) {
    await bakiyeDegistir(uid, 'tohum', K.sayi(a.bahce.alisverisBasinaTohum), { tur: 'alisveris', aciklama: 'Alışveriş tohumu', ref: istekId });
    kazanimlar.push(`${K.sayi(a.bahce.alisverisBasinaTohum)} tohum`);
  }

  // Sayaç kampanyaları ("5 waffle alana 1 kruvasan")
  const kampanyalar = (await kok('club/kampanyalar').get()).val() || {};
  for (const [kid, k] of Object.entries(kampanyalar)) {
    if (k.tur !== 'sayac' || !K.kampanyaGecerliMi(k, { seviyeId: uye.seviye }).gecerli) continue;
    const eklenen = kalemler.filter((x) => x.urunId === k.urunId).reduce((t, x) => t + Math.max(0, x.adet), 0);
    if (!eklenen) continue;
    let kazanilan = 0;
    await kok(`club/uyeler/${uid}/sayaclar/${kid}`).transaction((v) => {
      const s = K.sayacIlerlet(v, eklenen, k.gerekenAdet);
      kazanilan = s.kazanilan;
      return s.yeniSayac;
    });
    for (let i = 0; i < kazanilan; i++) {
      await kuponOlustur(uid, { isim: k.hediyeAdi || k.baslik, aciklama: k.aciklama || '', kosullar: k.kosullar || '', kaynak: 'kampanya', kampanyaId: kid, gecerlilikGun: k.kuponGecerlilikGun || 30 });
      kazanimlar.push(`Hediye: ${k.hediyeAdi || k.baslik}`);
    }
  }

  // Arkadaşını davet et: davet edilen ilk alışverişini yapınca iki tarafa bonus
  if (uye.davetEden && uye.davetDurumu === 'bekliyor' && a.davet.aktif) {
    const dv = await kok(`club/uyeler/${uid}/davetDurumu`).transaction((v) => {
      if (v === null) return null;
      return v === 'bekliyor' ? 'tamam' : undefined;
    });
    if (dv.committed && dv.snapshot.val() === 'tamam') {
      if (K.sayi(a.davet.davetEdilenPuan) > 0) {
        await bakiyeDegistir(uid, 'alisveris', K.sayi(a.davet.davetEdilenPuan), { tur: 'davet', aciklama: 'Davet bonusu' });
      }
      if (K.sayi(a.davet.davetEdenPuan) > 0) {
        await bakiyeDegistir(uye.davetEden, 'alisveris', K.sayi(a.davet.davetEdenPuan), { tur: 'davet', aciklama: `${uye.ad} davetin sayesinde katıldı` });
        await kok(`club/uyeler/${uye.davetEden}/davetSayisi`).transaction((v) => K.sayi(v) + 1);
        await bildirimYaz(uye.davetEden, { baslik: 'Davet bonusun geldi 💝', mesaj: `${uye.ad} ilk alışverişini yaptı, ${K.sayi(a.davet.davetEdenPuan)} puan kazandın!`, tur: 'puan' });
      }
      kazanimlar.push('Davet bonusu');
    }
  }

  const yeniSeviye = await seviyeGuncelle(uid);
  if (hesap.toplam > 0) await bildirimYaz(uid, { baslik: `+${hesap.toplam} puan kazandın 🍓`, mesaj: aciklama, tur: 'puan' });
  await logYaz(personel.uid, 'alisveris', { uid, puan: hesap.toplam, tutar, istekId });
  return { puan: hesap.toplam, detay: hesap.detay, kazanimlar, seviye: yeniSeviye?.isim || null };
});

async function kuponuBul(kod) {
  const temiz = metin(kod, 20).replace(/^BCK:/, '').toUpperCase();
  const idx = (await kok(`club/kuponIndex/${temiz}`).get()).val();
  if (!idx || !idx.kuponId) throw hata('not-found', 'Kupon bulunamadı.');
  const ref = kok(`club/kuponlar/${idx.uid}/${idx.kuponId}`);
  const kupon = (await ref.get()).val();
  if (!kupon) throw hata('not-found', 'Kupon bulunamadı.');
  return { kod: temiz, uid: idx.uid, ref, kupon };
}

exports.kuponBilgi = onCall(async (req) => {
  await personelGerekli(req);
  const { uid, kupon } = await kuponuBul(req.data?.kod);
  const uye = (await kok(`club/uyeler/${uid}`).get()).val() || {};
  const durum = kupon.durum === 'aktif' && kupon.sonKullanma <= simdi() ? 'suresi_doldu' : kupon.durum;
  return { ...kupon, durum, uyeAd: uye.ad || '' };
});

exports.kuponKullan = onCall(async (req) => {
  const personel = await personelGerekli(req);
  const { uid, ref, kod } = await kuponuBul(req.data?.kod);
  let neden = null;
  const r = await ref.transaction((k) => {
    if (k === null) return k;
    if (k.durum !== 'aktif') { neden = 'Bu kupon daha önce kullanılmış.'; return; }
    if (k.sonKullanma <= simdi()) { neden = 'Bu kuponun süresi dolmuş.'; return; }
    neden = null;
    k.durum = 'kullanildi';
    k.kullanim = simdi();
    k.kullananPersonel = personel.uid;
    return k;
  });
  if (!r.committed) throw hata('failed-precondition', neden || 'Kupon kullanılamadı.');
  await kok('club/istatistik/kullanilanKupon').transaction((v) => K.sayi(v) + 1);
  await logYaz(personel.uid, 'kuponKullan', { uid, kod });
  await bildirimYaz(uid, { baslik: 'Kuponun kullanıldı ✔', mesaj: `${r.snapshot.val().isim} — afiyet olsun!`, tur: 'kupon' });
  return { tamam: true, isim: r.snapshot.val().isim };
});

// ---------- Yönetim ----------

exports.varsayilanlariYukle = onCall(async (req) => {
  await adminGerekli(req);
  const mevcut = (await kok('club/ayarlar').get()).val();
  await kok('club/ayarlar').set(K.ayarlariBirlestir(mevcut));
  const oduller = (await kok('club/oduller').get()).val();
  if (!oduller) {
    const ornek = [
      { isim: 'Ücretsiz Kahve', emoji: '☕', puan: 400 },
      { isim: 'Ücretsiz 1 Top Dondurma', emoji: '🍨', puan: 300 },
      { isim: 'Cookie', emoji: '🍪', puan: 600 },
      { isim: 'Kruvasan', emoji: '🥐', puan: 700 },
      { isim: 'Brownie', emoji: '🍫', puan: 600 },
      { isim: 'Waffle %20 İndirim', emoji: '🧇', puan: 500 },
      { isim: 'Özel Tatlı Hediyesi', emoji: '🍰', puan: 1000 },
    ];
    let sira = 1;
    for (const o of ornek) {
      await kok('club/oduller').push({ ...o, puanTuru: 'alisveris', aciklama: '', kosullar: '', gecerlilikGun: 30, aktif: true, sira: sira++ });
    }
  }
  ayarOnbellek = { zaman: 0, deger: null };
  return { tamam: true };
});

exports.puanDuzelt = onCall(async (req) => {
  const adminUid = await adminGerekli(req);
  const d = req.data || {};
  const uid = metin(d.uid, 128);
  const hesap = ['alisveris', 'oyun', 'tohum'].includes(d.hesap) ? d.hesap : null;
  const miktar = Math.trunc(K.sayi(d.miktar));
  const aciklama = metin(d.aciklama, 200);
  if (!uid || !hesap || !miktar || aciklama.length < 3) throw hata('invalid-argument', 'Üye, hesap, miktar ve açıklama gerekli.');
  await uyeGetir(uid);
  await bakiyeDegistir(uid, hesap, miktar, { tur: 'duzeltme', aciklama: `Yönetici düzeltmesi: ${aciklama}`, personel: adminUid });
  await logYaz(adminUid, 'puanDuzelt', { uid, hesap, miktar, aciklama });
  return { tamam: true };
});

exports.personelEkle = onCall(async (req) => {
  const adminUid = await adminGerekli(req);
  const d = req.data || {};
  const email = metin(d.email, 120).toLowerCase();
  const sifre = String(d.sifre || '');
  const ad = metin(d.ad, 60);
  const yeniRol = d.rol === 'admin' ? 'admin' : 'personel';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw hata('invalid-argument', 'Geçerli bir e-posta gir.');
  if (sifre.length < 8) throw hata('invalid-argument', 'Şifre en az 8 karakter olmalı.');
  let kullanici;
  try {
    kullanici = await admin.auth().createUser({ email, password: sifre, displayName: ad || undefined });
  } catch (e) {
    if (e.code === 'auth/email-already-exists') kullanici = await admin.auth().getUserByEmail(email);
    else throw hata('internal', 'Hesap oluşturulamadı: ' + e.message);
  }
  await kok(`roller/${kullanici.uid}`).set(yeniRol);
  await kok(`club/personel/${kullanici.uid}`).set({ email, ad, rol: yeniRol, eklenme: simdi(), ekleyen: adminUid });
  await logYaz(adminUid, 'personelEkle', { uid: kullanici.uid, email, rol: yeniRol });
  return { uid: kullanici.uid };
});

exports.personelSil = onCall(async (req) => {
  const adminUid = await adminGerekli(req);
  const uid = metin(req.data?.uid, 128);
  if (!uid || uid === adminUid) throw hata('invalid-argument', 'Kendi yetkini kaldıramazsın.');
  await kok(`roller/${uid}`).remove();
  await kok(`club/personel/${uid}`).remove();
  try { await admin.auth().revokeRefreshTokens(uid); } catch (_) { /* hesap silinmiş olabilir */ }
  await logYaz(adminUid, 'personelSil', { uid });
  return { tamam: true };
});

exports.bildirimGonder = onCall(async (req) => {
  const adminUid = await adminGerekli(req);
  const d = req.data || {};
  const baslik = metin(d.baslik, 80);
  const mesaj = metin(d.mesaj, 300);
  const seviye = metin(d.seviye, 30);
  if (!baslik || !mesaj) throw hata('invalid-argument', 'Başlık ve mesaj gerekli.');
  const uyeler = (await kok('club/uyeler').get()).val() || {};
  const guncelleme = {};
  let sayi = 0;
  for (const [uid, u] of Object.entries(uyeler)) {
    if (seviye && u.seviye !== seviye) continue;
    if (u.bildirimTercihleri && u.bildirimTercihleri.kampanya === false) continue; // izin vermeyene kampanya bildirimi yok
    const key = kok(`club/bildirimler/${uid}`).push().key;
    guncelleme[`club/bildirimler/${uid}/${key}`] = { baslik, mesaj, tur: 'kampanya', zaman: simdi(), okundu: false };
    sayi++;
  }
  if (sayi) await kok('/').update(guncelleme);
  await logYaz(adminUid, 'bildirimGonder', { baslik, sayi, seviye: seviye || 'tum' });
  return { gonderilen: sayi };
});

// ---------- KVKK: üyeliği silme ----------

exports.hesabimiSil = onCall(async (req) => {
  const { uid, uye } = await uyeGerekli(req);
  const g = {};
  g[`club/uyeler/${uid}`] = null;
  g[`club/bahceler/${uid}`] = null;
  g[`club/gunluk/${uid}`] = null;
  g[`club/hareketler/${uid}`] = null;
  g[`club/kuponlar/${uid}`] = null;
  g[`club/bildirimler/${uid}`] = null;
  g[`club/oyunOturum/${uid}`] = null;
  if (uye.qr) g[`club/qrIndex/${uye.qr}`] = null;
  if (uye.davetKodu) g[`club/davetIndex/${uye.davetKodu}`] = null;
  await kok('/').update(g);
  await kok('club/istatistik/toplamUye').transaction((v) => Math.max(0, K.sayi(v) - 1));
  try { await admin.auth().deleteUser(uid); } catch (_) { /* zaten silinmiş */ }
  return { tamam: true };
});
