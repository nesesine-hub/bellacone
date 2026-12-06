import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../club/kurallar.js';

test('seviye toplam kazanılan alışveriş puanına göre belirlenir', () => {
  const s = K.VARSAYILAN_AYARLAR.seviyeler;
  assert.equal(K.seviyeHesapla(0, s).id, 'pink');
  assert.equal(K.seviyeHesapla(2999, s).id, 'pink');
  assert.equal(K.seviyeHesapla(3000, s).id, 'gold');
  assert.equal(K.seviyeHesapla(50000, s).id, 'diamond');
});

test('alışveriş puanı: ürün puanları × adet × seviye çarpanı, pasif ürün sayılmaz', () => {
  const urunPuanlari = { ...K.VARSAYILAN_AYARLAR.urunPuanlari, kahve: { isim: 'Kahve', puan: 40, aktif: false } };
  const r = K.alisverisPuaniHesapla({
    kalemler: [{ urunId: 'waffle', adet: 2 }, { urunId: 'kahve', adet: 1 }, { urunId: 'yok', adet: 3 }],
    tutar: 0, urunPuanlari, harcamaPuanOrani: 0, carpan: 1.5,
  });
  assert.equal(r.ham, 200);
  assert.equal(r.toplam, 300);
  assert.equal(r.detay.length, 1);
});

test('alışveriş puanı: tutar başına puan oranı ve negatif adet koruması', () => {
  const r = K.alisverisPuaniHesapla({
    kalemler: [{ urunId: 'waffle', adet: -5 }], tutar: 250, urunPuanlari: K.VARSAYILAN_AYARLAR.urunPuanlari, harcamaPuanOrani: 0.5, carpan: 1,
  });
  assert.equal(r.toplam, 125);
});

test('parsel: hem süre hem sulama tamamlanınca olgunlaşır', () => {
  const bahce = { buyumeSuresiSaat: 24, gerekenSulama: 3, sulamaAraligiSaat: 4 };
  const ekim = Date.UTC(2026, 0, 1);
  const saat = 3600e3;
  assert.equal(K.parselDurumu({ durum: 'bos' }, bahce).asama, 'bos');
  const az = K.parselDurumu({ durum: 'ekili', ekim, sulama: 0, sonSulama: 0 }, bahce, ekim + 30 * saat);
  assert.equal(az.olgun, false, 'su almadan olgunlaşmamalı');
  assert.equal(az.sulanabilir, true);
  const tam = K.parselDurumu({ durum: 'ekili', ekim, sulama: 3, sonSulama: ekim + 10 * saat }, bahce, ekim + 24 * saat);
  assert.equal(tam.olgun, true);
  assert.equal(tam.asama, 'olgun');
  const yeniSulandi = K.parselDurumu({ durum: 'ekili', ekim, sulama: 1, sonSulama: ekim + 10 * saat }, bahce, ekim + 12 * saat);
  assert.equal(yeniSulandi.sulanabilir, false, 'sulama aralığı dolmadan tekrar sulanamaz');
});

test('oyun puanı oyun başı, oyun günlük ve genel günlük limitle kırpılır', () => {
  const oyun = { puanCarpani: 1, oyunBasiMax: 60, gunlukLimit: 120 };
  assert.equal(K.oyunPuaniHesapla({ skor: 90, oyun, bugunOyun: 0, bugunToplam: 0, gunlukToplamLimit: 300 }), 60);
  assert.equal(K.oyunPuaniHesapla({ skor: 90, oyun, bugunOyun: 100, bugunToplam: 100, gunlukToplamLimit: 300 }), 20);
  assert.equal(K.oyunPuaniHesapla({ skor: 90, oyun, bugunOyun: 0, bugunToplam: 290, gunlukToplamLimit: 300 }), 10);
  assert.equal(K.oyunPuaniHesapla({ skor: 90, oyun, bugunOyun: 120, bugunToplam: 120, gunlukToplamLimit: 300 }), 0);
});

test('skor makullük kontrolü: çok hızlı bitirme ve aşırı skor reddedilir', () => {
  assert.equal(K.skorMakulMu('hafiza', 50, 3, 8), false);
  assert.equal(K.skorMakulMu('hafiza', 50, 20, 8), true);
  assert.equal(K.skorMakulMu('hafiza', 5000, 20, 8), false);
  assert.equal(K.skorMakulMu('toplama', NaN, 20, 8), false);
});

test('ağırlıklı seçim: ağırlığı 0 olan dilim hiç çıkmaz', () => {
  const d = { a: { agirlik: 0 }, b: { agirlik: 5 } };
  for (const r of [0, 0.3, 0.99]) assert.equal(K.agirlikliSec(d, () => r).id, 'b');
  assert.equal(K.agirlikliSec({ a: { agirlik: 0 } }), null);
});

test('sayaç kampanyası: 5 waffle alana 1 hediye, artan taşınır', () => {
  assert.deepEqual(K.sayacIlerlet(3, 1, 5), { yeniSayac: 4, kazanilan: 0 });
  assert.deepEqual(K.sayacIlerlet(4, 3, 5), { yeniSayac: 2, kazanilan: 1 });
  assert.deepEqual(K.sayacIlerlet(0, 11, 5), { yeniSayac: 1, kazanilan: 2 });
});

test('kampanya tarih ve seviye kısıtları', () => {
  const simdi = Date.UTC(2026, 11, 6, 12);
  assert.equal(K.kampanyaGecerliMi({ aktif: true, baslangic: '2026-12-01', bitis: '2026-12-31' }, { simdi }).gecerli, true);
  assert.equal(K.kampanyaGecerliMi({ aktif: true, bitis: '2026-12-05' }, { simdi }).gecerli, false);
  assert.equal(K.kampanyaGecerliMi({ aktif: true, seviyeler: { gold: true } }, { simdi, seviyeId: 'pink' }).gecerli, false);
  assert.equal(K.kampanyaGecerliMi({ aktif: true, seviyeler: { gold: true } }, { simdi, seviyeId: 'gold' }).gecerli, true);
  // 6 Aralık 2026 Pazar (0); yalnızca hafta içi kampanyası geçersiz olmalı
  assert.equal(K.kampanyaGecerliMi({ aktif: true, gunler: { 1: true, 2: true, 3: true, 4: true, 5: true } }, { simdi }).gecerli, false);
});

test('ayarlar: eksik alanlar varsayılandan gelir, admin listeleri olduğu gibi korunur', () => {
  const a = K.ayarlariBirlestir({ bahce: { hasatPuani: 99 }, urunPuanlari: { tost: { isim: 'Tost', puan: 20 } } });
  assert.equal(a.bahce.hasatPuani, 99);
  assert.equal(a.bahce.parselSayisi, 6);
  assert.deepEqual(Object.keys(a.urunPuanlari), ['tost']);
  assert.equal(a.oyunlar.hafiza.oyunBasiMax, 60);
});

test('İstanbul gün anahtarı gece yarısını doğru böler', () => {
  assert.equal(K.gunAnahtari(Date.UTC(2026, 11, 5, 21, 30)), '2026-12-06'); // 00:30 İstanbul
  assert.equal(K.gunAnahtari(Date.UTC(2026, 11, 5, 20, 30)), '2026-12-05');
});

test('gunNo: İstanbul gece yarısında değişir', () => {
  // 2026-12-05 20:59:59 UTC = 23:59:59 İstanbul; 21:00:00 UTC = ertesi gün 00:00
  const once = Date.UTC(2026, 11, 5, 20, 59, 59);
  const sonra = Date.UTC(2026, 11, 5, 21, 0, 0);
  assert.equal(K.gunNo(sonra) - K.gunNo(once), 1);
  assert.equal(K.gunAnahtari(sonra), '2026-12-06');
});
