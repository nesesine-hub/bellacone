// Bella Club işlemleri — sunucu (Cloud Functions) olmadan, ücretsiz Spark planında tarayıcıda çalışır.
// Güvenliği veritabanı kuralları sağlar (database.rules.json, tools/kurallari-olustur.mjs):
//  - Alışveriş puanını yalnızca kasa (personel/yönetici) yükler; üye yalnızca harcayabilir.
//  - Kupon ancak bedeli aynı anda düşülerek (ödül), kampanya sayacı artırılarak, ilk üyelikte ya da yılda bir (doğum günü) oluşur.
//  - Oyun puanı günlük kazanç tavanını (admin → Oyunlar) geçemez.
// Her işlem veriyi okur, tüm değişiklikleri TEK bir çok-yollu güncellemeyle yazar; çakışmada (iki sekme vb.) birkaç kez yeniden dener.
import { db, auth } from './firebase.js';
import { ref, get, update, push, onValue, runTransaction } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { deleteUser } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import * as K from './kurallar.js';

// ---------- Genel yardımcılar ----------
let saatFarki = 0;
onValue(ref(db, '.info/serverTimeOffset'), (s) => { saatFarki = Number(s.val()) || 0; });
export const simdi = () => Date.now() + saatFarki;

function hata(mesaj, kod = 'hata') {
  const e = new Error(mesaj);
  e.code = kod;
  return e;
}
const oku = async (yol) => (await get(ref(db, yol))).val();
const yeniAnahtar = (yol) => push(ref(db, yol)).key;
const metin = (v, max = 120) => String(v ?? '').trim().slice(0, max);
const yaz = (g) => update(ref(db), g);
const yetkiHatasi = (e) => /permission/i.test(`${e?.code} ${e?.message}`);
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

function girisUid() {
  const u = auth.currentUser;
  if (!u) throw hata('Lütfen giriş yap.', 'unauthenticated');
  return u.uid;
}
async function ayarlar() {
  return K.ayarlariBirlestir(await oku('club/ayarlar'));
}
const tavan = (a) => K.sayi(a.oyunlar?.gunlukKazancTavani, 800);
const seviyeIdsi = (uye, a) => K.seviyeHesapla(uye?.toplamKazanilanAlisveris, a.seviyeler)?.id || 'pink';

// İşlemi çalıştırır; kurallar reddederse (çakışma, kod çakışması) taze veriyle yeniden dener
async function tekrarla(fn, deneme = 4) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!yetkiHatasi(e)) throw e;
      if (i >= deneme) throw hata('İşlem şu an yapılamadı. Sayfayı yenileyip tekrar dene.', 'permission-denied');
      await bekle(250 * i);
    }
  }
}

// ---------- Üye bağlamı ----------
async function uyeBaglami() {
  const uid = girisUid();
  const [uye, a, gunlukHam] = await Promise.all([oku(`club/uyeler/${uid}`), ayarlar(), oku(`club/gunluk/${uid}`)]);
  if (!uye) throw hata('Önce Bella Club üyeliğini tamamla.', 'failed-precondition');
  const zaman = simdi();
  const bugunNo = K.gunNo(zaman);
  const gunluk = gunlukHam && gunlukHam.gunNo === bugunNo ? { ...gunlukHam } : { gunNo: bugunNo, kazanc: 0 };
  return { uid, uye, a, gunluk, gunlukDegisti: !gunlukHam || gunlukHam.gunNo !== bugunNo, g: {}, zaman };
}
async function kaydet(c) {
  if (c.gunlukDegisti) c.g[`club/gunluk/${c.uid}`] = c.gunluk;
  await yaz(c.g);
}
function hareket(c, hesap, miktar, tur, aciklama, refId) {
  c.g[`club/hareketler/${c.uid}/${yeniAnahtar(`club/hareketler/${c.uid}`)}`] = {
    hesap, miktar, tur, aciklama: metin(aciklama, 200), zaman: c.zaman, ...(refId ? { ref: refId } : {}),
  };
}
function bildirim(c, baslik, mesaj, tur = 'genel', uid = c.uid) {
  c.g[`club/bildirimler/${uid}/${yeniAnahtar(`club/bildirimler/${uid}`)}`] = {
    baslik: metin(baslik, 80), mesaj: metin(mesaj, 300), tur, zaman: c.zaman, okundu: false,
  };
}
// Oyun puanı ver: günlük tavanı aşan kısım verilmez. Verilen miktarı döner.
function oyunPuaniVer(c, miktar, tur, aciklama, refId) {
  const kalan = Math.max(0, tavan(c.a) - K.sayi(c.gunluk.kazanc));
  const m = Math.min(Math.floor(K.sayi(miktar)), kalan);
  if (m <= 0) return 0;
  c.uye.oyunPuani = K.sayi(c.uye.oyunPuani) + m;
  c.gunluk.kazanc = K.sayi(c.gunluk.kazanc) + m;
  c.gunlukDegisti = true;
  c.g[`club/uyeler/${c.uid}/oyunPuani`] = c.uye.oyunPuani;
  hareket(c, 'oyun', m, tur, aciklama, refId);
  return m;
}
function puanHarca(c, hesap, miktar, tur, aciklama, refId) {
  const alan = hesap === 'oyun' ? 'oyunPuani' : hesap === 'tohum' ? 'tohum' : 'alisverisPuani';
  const mevcut = K.sayi(c.uye[alan]);
  if (mevcut < miktar) {
    const adlar = { alisveris: 'alışveriş puanın', oyun: 'oyun puanın', tohum: 'tohumun' };
    throw hata(`Yeterli ${adlar[hesap]} yok.`, 'failed-precondition');
  }
  c.uye[alan] = mevcut - miktar;
  c.g[`club/uyeler/${c.uid}/${alan}`] = c.uye[alan];
  hareket(c, hesap, -miktar, tur, aciklama, refId);
}
function tohumVer(c, miktar, tur, aciklama) {
  const m = Math.floor(K.sayi(miktar));
  if (m <= 0) return 0;
  c.uye.tohum = K.sayi(c.uye.tohum) + m;
  c.g[`club/uyeler/${c.uid}/tohum`] = c.uye.tohum;
  hareket(c, 'tohum', m, tur, aciklama);
  return m;
}
// Kupon oluştur. uyeNesnesi verilirse sonKupon onun içine yazılır (üye kaydı aynı güncellemede oluşuyorsa).
function kuponEkle(c, { isim, aciklama = '', kosullar = '', kaynak, gecerlilikGun = 30, odulId = null, kampanyaId = null }, uyeNesnesi = null) {
  const kod = K.rastgeleKod(8);
  const kid = yeniAnahtar(`club/kuponlar/${c.uid}`);
  const gun = Math.min(365, Math.max(1, Math.floor(K.sayi(gecerlilikGun, 30))));
  const kupon = {
    kod, isim: metin(isim, 80), aciklama: metin(aciklama, 300), kosullar: metin(kosullar, 300), kaynak,
    durum: 'aktif', olusturma: c.zaman, sonKullanma: c.zaman + gun * K.GUN_MS,
    ...(odulId ? { odulId } : {}), ...(kampanyaId ? { kampanyaId } : {}),
  };
  c.g[`club/kuponlar/${c.uid}/${kid}`] = kupon;
  c.g[`club/kuponIndex/${kod}`] = { uid: c.uid, kuponId: kid };
  if (uyeNesnesi) uyeNesnesi.sonKupon = kid;
  else c.g[`club/uyeler/${c.uid}/sonKupon`] = kid;
  bildirim(c, 'Yeni kuponun var 🎁', `${kupon.isim} kuponun hazır. Kasada QR kodunu göstermen yeterli.`, 'kupon');
  return { id: kid, ...kupon };
}

// ---------- Üye işlemleri ----------
async function uyeOl(d = {}) {
  const uid = girisUid();
  if (await oku(`club/uyeler/${uid}`)) return { yeni: false };
  if (d.kvkkOnay !== true) throw hata('Devam etmek için aydınlatma metnini onaylamalısın.', 'invalid-argument');
  const ad = metin(d.ad, 60);
  if (ad.length < 2) throw hata('Adını yazmalısın.', 'invalid-argument');
  const dogumGunu = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d.dogumGunu || '') ? d.dogumGunu : null;
  const [a, kayit] = await Promise.all([ayarlar(), oku(`club/uyeKayit/${uid}`)]);

  let davetEden = null;
  const davetKoduGirilen = metin(d.davetKodu, 12).toUpperCase();
  if (davetKoduGirilen && a.davet.aktif) {
    if (!/^[A-Z0-9]{4,12}$/.test(davetKoduGirilen)) throw hata('Davet kodu bulunamadı.', 'invalid-argument');
    const davetci = await oku(`club/davetIndex/${davetKoduGirilen}`);
    if (!davetci) throw hata('Davet kodu bulunamadı.', 'invalid-argument');
    if (davetci === uid) throw hata('Kendi davet kodunu kullanamazsın.', 'invalid-argument');
    if (!kayit) davetEden = davetci; // daha önce üye olmuş biri davet bonusu alamaz
  }

  await tekrarla(async () => {
    const zaman = simdi();
    const c = { uid, a, g: {}, zaman, uye: null };
    const davetKodu = K.rastgeleKod(6);
    const qr = K.rastgeleKod(16);
    const bahceAcik = a.bahce.aktif && K.sayi(a.bahce.yeniUyeTohum) > 0;
    const uye = {
      ad, email: auth.currentUser.email || null, dogumGunu, kayit: zaman, davetKodu, qr,
      ...(davetEden ? { davetEden, davetDurumu: 'bekliyor' } : {}),
      alisverisPuani: 0, oyunPuani: 0, toplamKazanilanAlisveris: 0, alisverisSayisi: 0, davetSayisi: 0,
      tohum: bahceAcik ? K.sayi(a.bahce.yeniUyeTohum) : 0,
      kvkkOnay: zaman, pazarlamaIzni: d.pazarlamaIzni === true,
      bildirimTercihleri: { kampanya: d.pazarlamaIzni === true, hasat: true, puan: true, kupon: true },
    };
    c.uye = uye;
    if (bahceAcik) hareket(c, 'tohum', uye.tohum, 'hosgeldin', 'Hoş geldin tohumları');
    if (!kayit && a.hosgeldin.aktif && metin(a.hosgeldin.hediyeAciklama)) {
      kuponEkle(c, { isim: 'Hoş Geldin Hediyesi', aciklama: a.hosgeldin.hediyeAciklama, kaynak: 'hosgeldin', gecerlilikGun: a.hosgeldin.gecerlilikGun }, uye);
    }
    const parseller = {};
    for (let i = 0; i < K.sayi(a.bahce.parselSayisi, 6); i++) parseller[`p${i}`] = { durum: 'bos' };
    c.g[`club/uyeler/${uid}`] = uye;
    if (!kayit) c.g[`club/uyeKayit/${uid}`] = { ilk: zaman };
    c.g[`club/davetIndex/${davetKodu}`] = uid;
    c.g[`club/qrIndex/${qr}`] = uid;
    c.g[`club/bahceler/${uid}`] = { parseller, olusturma: zaman };
    bildirim(c, `${a.genel.kulupAdi}'a hoş geldin 🍓`, 'Çilek tarlana tohumlarını ek, alışverişlerinde puan kazan!');
    await yaz(c.g);
  });

  // Hoş geldin oyun puanı (yalnızca ilk üyelikte), günlük tavan yoluyla verilir
  if (!kayit && a.hosgeldin.aktif && K.sayi(a.hosgeldin.oyunPuani) > 0) {
    await tekrarla(async () => {
      const c = await uyeBaglami();
      oyunPuaniVer(c, a.hosgeldin.oyunPuani, 'hosgeldin', 'Hoş geldin bonusu');
      if (c.gunlukDegisti) await kaydet(c);
    }).catch(() => {});
  }
  return { yeni: true };
}

async function gunlukGiris() {
  return tekrarla(async () => {
    const c = await uyeBaglami();
    const gun = K.gunAnahtari(c.zaman);
    c.g[`club/uyeler/${c.uid}/sonGiris`] = c.zaman;
    c.g[`club/aktiflik/${gun}/${c.uid}`] = true;
    const sonuc = { yeniGun: !c.gunluk.giris, oyunPuani: 0, tohum: 0, dogumGunu: false };
    if (c.gunluk.giris) { await yaz(c.g); return sonuc; }
    c.gunluk.giris = c.zaman;
    c.gunlukDegisti = true;
    if (c.a.gunlukGiris.aktif) {
      sonuc.oyunPuani = oyunPuaniVer(c, c.a.gunlukGiris.oyunPuani, 'gunlukGiris', 'Günlük giriş ödülü');
      sonuc.tohum = tohumVer(c, c.a.gunlukGiris.tohum, 'gunlukGiris', 'Günlük giriş tohumu');
    }
    if (c.a.dogumGunu.aktif && c.uye.dogumGunu && c.uye.dogumGunu === K.ayGun(c.zaman)) {
      const yil = Number(gun.slice(0, 4));
      const kayit = (await oku(`club/uyeKayit/${c.uid}`)) || {};
      if (kayit.ilk && K.sayi(kayit.dogumGunuYili) < yil) {
        c.g[`club/uyeKayit/${c.uid}/dogumGunuYili`] = yil;
        kuponEkle(c, { isim: 'Doğum Günü Hediyesi 🎂', aciklama: c.a.dogumGunu.hediyeAciklama, kaynak: 'dogumGunu', gecerlilikGun: c.a.dogumGunu.gecerlilikGun });
        sonuc.dogumGunu = true;
      }
    }
    await kaydet(c);
    return sonuc;
  });
}

// ---------- Bella Garden ----------
async function bahceBaglami(veri) {
  const c = await uyeBaglami();
  if (!c.a.bahce.aktif) throw hata('Bahçe şu an kapalı.', 'failed-precondition');
  const parselId = metin(veri?.parsel, 10);
  if (!/^p\d{1,2}$/.test(parselId) || Number(parselId.slice(1)) >= K.sayi(c.a.bahce.parselSayisi, 6)) {
    throw hata('Geçersiz parsel.', 'invalid-argument');
  }
  c.parselId = parselId;
  c.parselYolu = `club/bahceler/${c.uid}/parseller/${parselId}`;
  c.parsel = await oku(c.parselYolu);
  return c;
}

const bahceEk = (veri) => tekrarla(async () => {
  const c = await bahceBaglami(veri);
  if (c.parsel && c.parsel.durum === 'ekili') throw hata('Bu parsel zaten ekili.', 'failed-precondition');
  puanHarca(c, 'tohum', 1, 'ekim', 'Çilek ekildi');
  const yeni = { durum: 'ekili', ekim: c.zaman, sulama: 0, sonSulama: 0 };
  c.g[c.parselYolu] = yeni;
  await kaydet(c);
  return { parsel: c.parselId, ...yeni };
});

const bahceSula = (veri) => tekrarla(async () => {
  const c = await bahceBaglami(veri);
  const hak = K.sayi(c.a.bahce.gunlukSulamaHakki, 6);
  const kullanildi = K.sayi(c.gunluk.sulama);
  if (kullanildi >= hak) throw hata('Bugünkü sulama hakkın bitti. Yarın tekrar gel!', 'resource-exhausted');
  const p = c.parsel;
  if (!p || p.durum !== 'ekili') throw hata('Önce tohum ekmelisin.', 'failed-precondition');
  const d = K.parselDurumu(p, c.a.bahce, c.zaman);
  if (!d.sulanabilir) throw hata(d.olgun ? 'Çileklerin olgun, hasat zamanı!' : 'Bu bitki şimdilik yeterince su aldı.', 'failed-precondition');
  c.g[`${c.parselYolu}/sulama`] = K.sayi(p.sulama) + 1;
  c.g[`${c.parselYolu}/sonSulama`] = c.zaman;
  c.gunluk.sulama = kullanildi + 1;
  c.gunlukDegisti = true;
  await kaydet(c);
  return { kalanHak: hak - c.gunluk.sulama };
});

const bahceHasat = (veri) => tekrarla(async () => {
  const c = await bahceBaglami(veri);
  if (!c.parsel || !K.parselDurumu(c.parsel, c.a.bahce, c.zaman).olgun) throw hata('Çileklerin henüz olgunlaşmadı.', 'failed-precondition');
  c.g[c.parselYolu] = { durum: 'bos' };
  const puan = oyunPuaniVer(c, c.a.bahce.hasatPuani, 'hasat', 'Çilek hasadı', c.parselId);
  c.g[`club/uyeler/${c.uid}/hasatSayisi`] = K.sayi(c.uye.hasatSayisi) + 1;
  await kaydet(c);
  return { puan, tavanaUlasildi: puan < K.sayi(c.a.bahce.hasatPuani) };
});

const tohumSatinAl = (veri) => tekrarla(async () => {
  const c = await uyeBaglami();
  const adet = Math.floor(K.sayi(veri?.adet, 1));
  if (adet < 1 || adet > 10) throw hata('Tek seferde 1-10 tohum alabilirsin.', 'invalid-argument');
  const fiyat = K.sayi(c.a.bahce.tohumFiyatiOyunPuani);
  if (fiyat <= 0) throw hata('Tohum satışı şu an kapalı.', 'failed-precondition');
  puanHarca(c, 'oyun', fiyat * adet, 'tohumAlim', `${adet} tohum satın alındı`);
  tohumVer(c, adet, 'tohumAlim', `${adet} tohum satın alındı`);
  await kaydet(c);
  return { adet };
});

// ---------- Mini oyunlar ----------
const SKORLU_OYUNLAR = ['hafiza', 'toplama', 'eslestirme'];
const oturumlar = new Map();

async function oyunBaslat(veri) {
  girisUid();
  const oyunId = metin(veri?.oyun, 20);
  const a = await ayarlar();
  if (!SKORLU_OYUNLAR.includes(oyunId) || !a.oyunlar[oyunId]?.aktif) throw hata('Bu oyun şu an kapalı.', 'invalid-argument');
  const oturumId = K.rastgeleKod(12);
  oturumlar.set(oturumId, { oyun: oyunId, baslangic: simdi() });
  return { oturumId };
}

async function oyunBitir(veri) {
  const oturumId = metin(veri?.oturumId, 40);
  const oturum = oturumlar.get(oturumId);
  if (!oturum) throw hata('Bu oyun oturumu geçersiz veya zaten tamamlandı.', 'failed-precondition');
  oturumlar.delete(oturumId);
  const skor = Math.floor(K.sayi(veri?.skor, -1));
  return tekrarla(async () => {
    const c = await uyeBaglami();
    const oyun = c.a.oyunlar[oturum.oyun];
    const sureSn = (c.zaman - oturum.baslangic) / 1000;
    if (!oyun?.aktif || !K.skorMakulMu(oturum.oyun, skor, sureSn, oyun.minSureSn)) return { kazanilan: 0, mesaj: 'Skor doğrulanamadı.' };
    const go = { ...(c.gunluk.oyun || {}) };
    let kazanilan = K.oyunPuaniHesapla({
      skor, oyun, bugunOyun: K.sayi(go[oturum.oyun]), bugunToplam: K.sayi(go.toplam), gunlukToplamLimit: c.a.oyunlar.gunlukToplamLimit,
    });
    kazanilan = oyunPuaniVer(c, kazanilan, 'oyun', `${oyun.isim} — ${skor} skor`, oturum.oyun);
    if (kazanilan <= 0) return { kazanilan: 0, mesaj: 'Bugünkü oyun puanı limitine ulaştın; yine de oynayabilirsin!' };
    go[oturum.oyun] = K.sayi(go[oturum.oyun]) + kazanilan;
    go.toplam = K.sayi(go.toplam) + kazanilan;
    c.gunluk.oyun = go;
    await kaydet(c);
    return { kazanilan, mesaj: null };
  });
}

const gunlukSans = (oyunId, alan) => tekrarla(async () => {
  const c = await uyeBaglami();
  const oyun = c.a.oyunlar[oyunId];
  if (!oyun?.aktif) throw hata('Bu oyun şu an kapalı.', 'failed-precondition');
  if (c.gunluk[oyunId]) throw hata('Bugünkü hakkını kullandın. Yarın tekrar dene!', 'resource-exhausted');
  const secilen = K.agirlikliSec(oyun[alan]);
  if (!secilen) throw hata('Bu oyunun ödülleri henüz ayarlanmadı.', 'failed-precondition');
  c.gunluk[oyunId] = { sonuc: secilen.id, zaman: c.zaman };
  c.gunlukDegisti = true;
  let miktar = K.sayi(secilen.miktar);
  if (secilen.tur === 'oyunPuani' && miktar > 0) miktar = oyunPuaniVer(c, miktar, oyunId, `${oyun.isim}: ${secilen.etiket}`);
  else if (secilen.tur === 'tohum' && miktar > 0) tohumVer(c, miktar, oyunId, `${oyun.isim}: ${secilen.etiket}`);
  await kaydet(c);
  return { id: secilen.id, etiket: secilen.etiket, tur: secilen.tur, miktar };
});

// ---------- Ödüller ve kampanyalar ----------
const odulAl = (veri) => tekrarla(async () => {
  const c = await uyeBaglami();
  const odulId = metin(veri?.odulId, 40);
  if (!odulId) throw hata('Bu ödül şu an alınamıyor.', 'not-found');
  const odul = await oku(`club/oduller/${odulId}`);
  if (!odul || odul.aktif === false) throw hata('Bu ödül şu an alınamıyor.', 'not-found');
  const hesap = odul.puanTuru === 'oyun' ? 'oyun' : 'alisveris';
  const bedel = Number(odul.puan);
  if (!(bedel > 0)) throw hata('Bu ödülün puanı ayarlanmamış.', 'failed-precondition');
  if (odul.seviyeler && Object.values(odul.seviyeler).some(Boolean) && !odul.seviyeler[seviyeIdsi(c.uye, c.a)]) {
    throw hata('Bu ödül farklı bir üyelik seviyesine özel.', 'permission-denied');
  }
  if (typeof odul.stok === 'number') {
    const kullanilan = K.sayi(await oku(`club/odulStok/${odulId}`));
    if (kullanilan >= odul.stok) throw hata('Bu ödülün stoğu tükendi.', 'resource-exhausted');
    c.g[`club/odulStok/${odulId}`] = kullanilan + 1;
  }
  puanHarca(c, hesap, bedel, 'odul', `Ödül: ${odul.isim}`, odulId);
  const kupon = kuponEkle(c, {
    isim: odul.isim, aciklama: odul.aciklama || '', kosullar: odul.kosullar || '', kaynak: 'odul', odulId, gecerlilikGun: odul.gecerlilikGun || 30,
  });
  await kaydet(c);
  return { kupon };
});

const kampanyaKuponAl = (veri) => tekrarla(async () => {
  const c = await uyeBaglami();
  const kampanyaId = metin(veri?.kampanyaId, 40);
  const k = kampanyaId ? await oku(`club/kampanyalar/${kampanyaId}`) : null;
  if (!k || k.tur !== 'kupon') throw hata('Kampanya bulunamadı.', 'not-found');
  const gc = K.kampanyaGecerliMi(k, { simdi: c.zaman, seviyeId: seviyeIdsi(c.uye, c.a) });
  if (!gc.gecerli) throw hata(gc.neden, 'failed-precondition');
  const kisiLimit = Math.floor(K.sayi(k.kullaniciBasiLimit, 1)) || 1;
  const [kisi, toplam] = await Promise.all([
    oku(`club/kampanyaKullanim/${kampanyaId}/uyeler/${c.uid}`), oku(`club/kampanyaKullanim/${kampanyaId}/toplam`),
  ]);
  if (K.sayi(kisi) >= kisiLimit) throw hata('Bu kampanyadan alabileceğin kupon sınırına ulaştın.', 'resource-exhausted');
  if (K.sayi(k.toplamLimit) > 0 && K.sayi(toplam) >= K.sayi(k.toplamLimit)) throw hata('Bu kampanyanın kuponları tükendi.', 'resource-exhausted');
  c.g[`club/kampanyaKullanim/${kampanyaId}/uyeler/${c.uid}`] = K.sayi(kisi) + 1;
  c.g[`club/kampanyaKullanim/${kampanyaId}/toplam`] = K.sayi(toplam) + 1;
  const kosullar = [k.kosullar, K.sayi(k.minTutar) > 0 ? `En az ${K.sayi(k.minTutar)} ₺ alışverişte geçerli.` : ''].filter(Boolean).join(' ');
  const kupon = kuponEkle(c, { isim: k.baslik, aciklama: k.aciklama, kosullar, kaynak: 'kampanya', kampanyaId, gecerlilikGun: k.kuponGecerlilikGun || 7 });
  await kaydet(c);
  return { kupon };
});

// KVKK: üyeliği ve kişisel verileri sil
async function hesabimiSil() {
  const uid = girisUid();
  const [uye, kuponlar] = await Promise.all([oku(`club/uyeler/${uid}`), oku(`club/kuponlar/${uid}`)]);
  const g = {};
  for (const yol of ['uyeler', 'bahceler', 'hareketler', 'kuponlar', 'bildirimler']) g[`club/${yol}/${uid}`] = null;
  for (const k of Object.values(kuponlar || {})) if (k?.kod) g[`club/kuponIndex/${k.kod}`] = null;
  if (uye?.qr) g[`club/qrIndex/${uye.qr}`] = null;
  if (uye?.davetKodu) g[`club/davetIndex/${uye.davetKodu}`] = null;
  await yaz(g);
  try { await deleteUser(auth.currentUser); } catch (_) { /* oturum eskiyse hesap kalır; veriler zaten silindi */ }
  return { tamam: true };
}

// ---------- Kasa (personel / yönetici) ----------
const HESAP_ALANI = { alisveris: 'alisverisPuani', oyun: 'oyunPuani', tohum: 'tohum' };

async function rolGerekli(adminMi = false) {
  const uid = girisUid();
  const r = await oku(`roller/${uid}`);
  if (adminMi ? r !== 'admin' : r !== 'admin' && r !== 'personel') {
    throw hata(adminMi ? 'Bu işlem için yönetici yetkisi gerekir.' : 'Bu işlem için personel yetkisi gerekir.', 'permission-denied');
  }
  return uid;
}
async function uyeGetir(uid) {
  const u = await oku(`club/uyeler/${uid}`);
  if (!u) throw hata('Üyelik bulunamadı.', 'not-found');
  return u;
}
async function istatistikEkle(alan, miktar) {
  await runTransaction(ref(db, `club/istatistik/${alan}`), (v) => K.sayi(v) + miktar).catch(() => {});
}
// Personel bakiye değişikliği (transaction) + hareket kaydı
async function bakiyeDegistir(uid, hesap, miktar, { aciklama, tur, personel = null, seviyeyeSay = false, refId = null } = {}) {
  const alan = HESAP_ALANI[hesap];
  miktar = Math.trunc(miktar);
  if (!miktar) return null;
  let yetersiz = false;
  const sonuc = await runTransaction(ref(db, `club/uyeler/${uid}`), (u) => {
    if (u === null) return u;
    const mevcut = K.sayi(u[alan]);
    if (mevcut + miktar < 0) { yetersiz = true; return; }
    yetersiz = false;
    u[alan] = mevcut + miktar;
    if (seviyeyeSay && miktar > 0) u.toplamKazanilanAlisveris = K.sayi(u.toplamKazanilanAlisveris) + miktar;
    return u;
  });
  if (yetersiz || !sonuc.committed || !sonuc.snapshot.exists()) throw hata('Bakiye yetersiz veya üyelik bulunamadı.', 'failed-precondition');
  await yaz({
    [`club/hareketler/${uid}/${yeniAnahtar(`club/hareketler/${uid}`)}`]: {
      hesap, miktar, tur: tur || 'diger', aciklama: metin(aciklama, 200), zaman: simdi(),
      ...(personel ? { personel } : {}), ...(refId ? { ref: refId } : {}),
    },
  });
  if (hesap !== 'tohum') await istatistikEkle(miktar > 0 ? `dagitilan_${hesap}` : `harcanan_${hesap}`, Math.abs(miktar));
  return sonuc.snapshot.val();
}
function personelBildirim(g, uid, baslik, mesaj, tur) {
  g[`club/bildirimler/${uid}/${yeniAnahtar(`club/bildirimler/${uid}`)}`] = { baslik: metin(baslik, 80), mesaj: metin(mesaj, 300), tur, zaman: simdi(), okundu: false };
}
async function personelKuponu(uid, { isim, aciklama = '', kosullar = '', kaynak, gecerlilikGun = 30, kampanyaId = null }) {
  const g = {};
  const zaman = simdi();
  const kod = K.rastgeleKod(8);
  const kid = yeniAnahtar(`club/kuponlar/${uid}`);
  const gun = Math.min(365, Math.max(1, Math.floor(K.sayi(gecerlilikGun, 30))));
  const kupon = {
    kod, isim: metin(isim, 80), aciklama: metin(aciklama, 300), kosullar: metin(kosullar, 300), kaynak,
    durum: 'aktif', olusturma: zaman, sonKullanma: zaman + gun * K.GUN_MS, ...(kampanyaId ? { kampanyaId } : {}),
  };
  g[`club/kuponlar/${uid}/${kid}`] = kupon;
  g[`club/kuponIndex/${kod}`] = { uid, kuponId: kid };
  personelBildirim(g, uid, 'Yeni kuponun var 🎁', `${kupon.isim} kuponun hazır. Kasada QR kodunu göstermen yeterli.`, 'kupon');
  await yaz(g);
}
async function logYaz(personelUid, islem, detay) {
  await yaz({ [`club/islemLog/${yeniAnahtar('club/islemLog')}`]: { personel: personelUid, islem, detay, zaman: simdi() } });
}

async function qrdanUid(qr) {
  const temiz = metin(qr, 40).replace(/^BC:/, '');
  if (!/^[A-Z0-9]{6,32}$/.test(temiz)) throw hata('QR kod okunamadı.', 'invalid-argument');
  const uid = await oku(`club/qrIndex/${temiz}`);
  if (!uid) throw hata('Bu QR koduna ait üye bulunamadı.', 'not-found');
  return uid;
}

async function uyeBul(veri) {
  await rolGerekli();
  const uid = await qrdanUid(veri?.qr);
  const [uye, kuponlar, a, kampanyalar] = await Promise.all([uyeGetir(uid), oku(`club/kuponlar/${uid}`), ayarlar(), oku('club/kampanyalar')]);
  const zaman = simdi();
  const seviyeId = seviyeIdsi(uye, a);
  const sayaclar = Object.entries(kampanyalar || {})
    .filter(([, k]) => k.tur === 'sayac' && K.kampanyaGecerliMi(k, { simdi: zaman, seviyeId }).gecerli)
    .map(([id, k]) => ({ id, baslik: k.baslik, mevcut: K.sayi(uye.sayaclar?.[id]), gereken: K.sayi(k.gerekenAdet) }));
  return {
    uid, ad: uye.ad, seviye: seviyeId, seviyeAdi: a.seviyeler[seviyeId]?.isim || seviyeId,
    alisverisPuani: K.sayi(uye.alisverisPuani), oyunPuani: K.sayi(uye.oyunPuani), alisverisSayisi: K.sayi(uye.alisverisSayisi),
    dogumGunuBugun: !!uye.dogumGunu && uye.dogumGunu === K.ayGun(zaman),
    kuponlar: Object.entries(kuponlar || {}).map(([id, k]) => ({ id, ...k }))
      .filter((k) => k.durum === 'aktif' && k.sonKullanma > zaman).sort((x, y) => x.sonKullanma - y.sonKullanma),
    sayaclar,
  };
}

async function alisverisEkle(d = {}) {
  const personel = await rolGerekli();
  const istekId = metin(d.istekId, 64);
  if (!/^[\w-]{8,64}$/.test(istekId)) throw hata('Geçersiz istek.', 'invalid-argument');
  const uid = await qrdanUid(d.qr);
  const [uye, a] = await Promise.all([uyeGetir(uid), ayarlar()]);
  const kalemler = (Array.isArray(d.kalemler) ? d.kalemler : []).slice(0, 50).map((k) => ({ urunId: metin(k.urunId, 40), adet: Math.min(50, Math.floor(K.sayi(k.adet))) }));
  const tutar = Math.max(0, Math.min(100000, K.sayi(d.tutar)));
  const eskiSeviye = seviyeIdsi(uye, a);
  const seviye = a.seviyeler[eskiSeviye] || { puanCarpani: 1 };
  const hesap = K.alisverisPuaniHesapla({ kalemler, tutar, urunPuanlari: a.urunPuanlari, harcamaPuanOrani: a.genel.harcamaPuanOrani, carpan: seviye.puanCarpani });
  if (hesap.toplam <= 0 && kalemler.every((k) => k.adet <= 0)) throw hata('En az bir ürün seç veya tutar gir.', 'invalid-argument');

  // Aynı fiş iki kez işlenemez (çift dokunma / tekrar gönderim koruması)
  const istek = await runTransaction(ref(db, `club/istekler/${istekId}`), (v) => (v ? undefined : { uid, personel, zaman: simdi() }));
  if (!istek.committed) throw hata('Bu alışveriş zaten kaydedildi.', 'already-exists');

  const aciklama = hesap.detay.map((x) => `${x.adet}× ${x.isim}`).join(', ') || `${tutar} ₺ alışveriş`;
  if (hesap.toplam > 0) await bakiyeDegistir(uid, 'alisveris', hesap.toplam, { tur: 'alisveris', aciklama, personel, seviyeyeSay: true, refId: istekId });
  await runTransaction(ref(db, `club/uyeler/${uid}/alisverisSayisi`), (v) => K.sayi(v) + 1);
  await yaz({ [`club/alisverisler/${istekId}`]: { uid, personel, kalemler: hesap.detay, tutar, puan: hesap.toplam, zaman: simdi() } });

  const kazanimlar = [];
  if (a.bahce.aktif && K.sayi(a.bahce.alisverisBasinaTohum) > 0) {
    await bakiyeDegistir(uid, 'tohum', K.sayi(a.bahce.alisverisBasinaTohum), { tur: 'alisveris', aciklama: 'Alışveriş tohumu', refId: istekId });
    kazanimlar.push(`${K.sayi(a.bahce.alisverisBasinaTohum)} tohum`);
  }

  // Sayaç kampanyaları ("5 waffle alana 1 kruvasan")
  const kampanyalar = (await oku('club/kampanyalar')) || {};
  for (const [kid, k] of Object.entries(kampanyalar)) {
    if (k.tur !== 'sayac' || !K.kampanyaGecerliMi(k, { simdi: simdi(), seviyeId: eskiSeviye }).gecerli) continue;
    const eklenen = kalemler.filter((x) => x.urunId === k.urunId).reduce((t, x) => t + Math.max(0, x.adet), 0);
    if (!eklenen) continue;
    let kazanilan = 0;
    await runTransaction(ref(db, `club/uyeler/${uid}/sayaclar/${kid}`), (v) => {
      const s = K.sayacIlerlet(v, eklenen, k.gerekenAdet);
      kazanilan = s.kazanilan;
      return s.yeniSayac;
    });
    for (let i = 0; i < kazanilan; i++) {
      await personelKuponu(uid, { isim: k.hediyeAdi || k.baslik, aciklama: k.aciklama || '', kosullar: k.kosullar || '', kaynak: 'kampanya', kampanyaId: kid, gecerlilikGun: k.kuponGecerlilikGun || 30 });
      kazanimlar.push(`Hediye: ${k.hediyeAdi || k.baslik}`);
    }
  }

  // Arkadaşını davet et: davet edilen ilk alışverişini yapınca iki tarafa bonus
  if (uye.davetEden && uye.davetDurumu === 'bekliyor' && a.davet.aktif) {
    const dv = await runTransaction(ref(db, `club/uyeler/${uid}/davetDurumu`), (v) => {
      if (v === null) return null;
      return v === 'bekliyor' ? 'tamam' : undefined;
    });
    if (dv.committed && dv.snapshot.val() === 'tamam') {
      const davetci = await oku(`club/uyeler/${uye.davetEden}`);
      const limitAltinda = davetci && K.sayi(davetci.davetSayisi) < K.sayi(a.davet.kisiBasiMaxDavet, 20);
      if (K.sayi(a.davet.davetEdilenPuan) > 0) {
        await bakiyeDegistir(uid, 'alisveris', K.sayi(a.davet.davetEdilenPuan), { tur: 'davet', aciklama: 'Davet bonusu', personel });
      }
      if (limitAltinda && K.sayi(a.davet.davetEdenPuan) > 0) {
        await bakiyeDegistir(uye.davetEden, 'alisveris', K.sayi(a.davet.davetEdenPuan), { tur: 'davet', aciklama: `${uye.ad} davetin sayesinde katıldı`, personel });
        await runTransaction(ref(db, `club/uyeler/${uye.davetEden}/davetSayisi`), (v) => K.sayi(v) + 1);
        const g = {};
        personelBildirim(g, uye.davetEden, 'Davet bonusun geldi 💝', `${uye.ad} ilk alışverişini yaptı, ${K.sayi(a.davet.davetEdenPuan)} puan kazandın!`, 'puan');
        await yaz(g);
      }
      kazanimlar.push('Davet bonusu');
    }
  }

  // Seviye (bilgi ve bildirim için; asıl seviye her zaman toplam alışveriş puanından hesaplanır)
  const guncel = await oku(`club/uyeler/${uid}`);
  const yeniSeviye = K.seviyeHesapla(guncel?.toplamKazanilanAlisveris, a.seviyeler);
  const g = {};
  if (yeniSeviye && guncel?.seviye !== yeniSeviye.id) {
    g[`club/uyeler/${uid}/seviye`] = yeniSeviye.id;
    if (yeniSeviye.id !== eskiSeviye) personelBildirim(g, uid, `Tebrikler! Artık ${yeniSeviye.isim} üyesisin ✨`, yeniSeviye.avantajlar || '', 'seviye');
  }
  if (hesap.toplam > 0) personelBildirim(g, uid, `+${hesap.toplam} puan kazandın 🍓`, aciklama, 'puan');
  if (Object.keys(g).length) await yaz(g);
  await logYaz(personel, 'alisveris', { uid, puan: hesap.toplam, tutar, istekId });
  return { puan: hesap.toplam, detay: hesap.detay, kazanimlar, seviye: yeniSeviye?.isim || null };
}

async function kuponuBul(kod) {
  const temiz = metin(kod, 20).replace(/^BCK:/, '').toUpperCase();
  if (!/^[A-Z0-9]{4,16}$/.test(temiz)) throw hata('Kupon bulunamadı.', 'not-found');
  const idx = await oku(`club/kuponIndex/${temiz}`);
  if (!idx || !idx.kuponId) throw hata('Kupon bulunamadı.', 'not-found');
  const yol = `club/kuponlar/${idx.uid}/${idx.kuponId}`;
  const kupon = await oku(yol);
  if (!kupon) throw hata('Kupon bulunamadı.', 'not-found');
  return { kod: temiz, uid: idx.uid, yol, kupon };
}

async function kuponBilgi(veri) {
  await rolGerekli();
  const { uid, kupon } = await kuponuBul(veri?.kod);
  const uye = (await oku(`club/uyeler/${uid}`)) || {};
  const durum = kupon.durum === 'aktif' && kupon.sonKullanma <= simdi() ? 'suresi_doldu' : kupon.durum;
  return { ...kupon, durum, uyeAd: uye.ad || '' };
}

async function kuponKullan(veri) {
  const personel = await rolGerekli();
  const { uid, yol, kod } = await kuponuBul(veri?.kod);
  let neden = null;
  const r = await runTransaction(ref(db, yol), (k) => {
    if (k === null) return k;
    if (k.durum !== 'aktif') { neden = 'Bu kupon daha önce kullanılmış.'; return; }
    if (k.sonKullanma <= simdi()) { neden = 'Bu kuponun süresi dolmuş.'; return; }
    neden = null;
    k.durum = 'kullanildi';
    k.kullanim = simdi();
    k.kullananPersonel = personel;
    return k;
  });
  if (!r.committed || !r.snapshot.exists()) throw hata(neden || 'Kupon kullanılamadı.', 'failed-precondition');
  await istatistikEkle('kullanilanKupon', 1);
  await logYaz(personel, 'kuponKullan', { uid, kod });
  const g = {};
  personelBildirim(g, uid, 'Kuponun kullanıldı ✔', `${r.snapshot.val().isim} — afiyet olsun!`, 'kupon');
  await yaz(g);
  return { tamam: true, isim: r.snapshot.val().isim };
}

// ---------- Yönetim ----------
async function varsayilanlariYukle() {
  await rolGerekli(true);
  const mevcut = await oku('club/ayarlar');
  await update(ref(db), { 'club/ayarlar': K.ayarlariBirlestir(mevcut) });
  if (!(await oku('club/oduller'))) {
    const ornek = [
      { isim: 'Ücretsiz Kahve', emoji: '☕', puan: 400 },
      { isim: 'Ücretsiz 1 Top Dondurma', emoji: '🍨', puan: 300 },
      { isim: 'Cookie', emoji: '🍪', puan: 600 },
      { isim: 'Kruvasan', emoji: '🥐', puan: 700 },
      { isim: 'Brownie', emoji: '🍫', puan: 600 },
      { isim: 'Waffle %20 İndirim', emoji: '🧇', puan: 500 },
      { isim: 'Özel Tatlı Hediyesi', emoji: '🍰', puan: 1000 },
    ];
    const g = {};
    ornek.forEach((o, i) => {
      g[`club/oduller/${yeniAnahtar('club/oduller')}`] = { ...o, puanTuru: 'alisveris', aciklama: '', kosullar: '', gecerlilikGun: 30, aktif: true, sira: i + 1 };
    });
    await yaz(g);
  }
  return { tamam: true };
}

async function puanDuzelt(d = {}) {
  const adminUid = await rolGerekli(true);
  const uid = metin(d.uid, 128);
  const hesap = ['alisveris', 'oyun', 'tohum'].includes(d.hesap) ? d.hesap : null;
  const miktar = Math.trunc(K.sayi(d.miktar));
  const aciklama = metin(d.aciklama, 200);
  if (!uid || !hesap || !miktar || aciklama.length < 3) throw hata('Üye, hesap, miktar ve açıklama gerekli.', 'invalid-argument');
  await uyeGetir(uid);
  await bakiyeDegistir(uid, hesap, miktar, { tur: 'duzeltme', aciklama: `Yönetici düzeltmesi: ${aciklama}`, personel: adminUid });
  await logYaz(adminUid, 'puanDuzelt', { uid, hesap, miktar, aciklama });
  return { tamam: true };
}

async function bildirimGonder(d = {}) {
  const adminUid = await rolGerekli(true);
  const baslik = metin(d.baslik, 80);
  const mesaj = metin(d.mesaj, 300);
  const seviye = metin(d.seviye, 30);
  if (!baslik || !mesaj) throw hata('Başlık ve mesaj gerekli.', 'invalid-argument');
  const [uyeler, a] = await Promise.all([oku('club/uyeler'), ayarlar()]);
  const g = {};
  let sayi = 0;
  for (const [uid, u] of Object.entries(uyeler || {})) {
    if (seviye && seviyeIdsi(u, a) !== seviye) continue;
    if (u.bildirimTercihleri && u.bildirimTercihleri.kampanya === false) continue; // izin vermeyene kampanya bildirimi yok
    g[`club/bildirimler/${uid}/${yeniAnahtar(`club/bildirimler/${uid}`)}`] = { baslik, mesaj, tur: 'kampanya', zaman: simdi(), okundu: false };
    sayi++;
  }
  if (sayi) await yaz(g);
  await logYaz(adminUid, 'bildirimGonder', { baslik, sayi, seviye: seviye || 'tum' });
  return { gonderilen: sayi };
}

export const ISLEMLER = {
  uyeOl, gunlukGiris, bahceEk, bahceSula, bahceHasat, tohumSatinAl, oyunBaslat, oyunBitir,
  carkCevir: () => gunlukSans('cark', 'dilimler'), kutuAc: () => gunlukSans('kutu', 'icerik'),
  odulAl, kampanyaKuponAl, hesabimiSil,
  uyeBul, alisverisEkle, kuponBilgi, kuponKullan,
  varsayilanlariYukle, puanDuzelt, bildirimGonder,
};
