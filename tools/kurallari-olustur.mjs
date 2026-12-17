// database.rules.json dosyasını üretir:  node tools/kurallari-olustur.mjs
// Kurallar uzun ve tekrarlı olduğu için burada okunur parçalardan birleştirilir. Elle database.rules.json düzenleme.
//
// Güvenlik modeli (Cloud Functions olmadan, ücretsiz Spark planı):
// - Alışveriş puanı, seviye, alışveriş sayısı, davet bilgileri: yalnızca personel/yönetici (kasa) artırır/değiştirir.
//   Üye kendi alışveriş puanını yalnızca AZALTABİLİR (ödül alırken).
// - Kupon: üye yalnızca bedelini aynı anda ödeyerek (ödül), kampanya sayacını artırarak, ilk üyelikte (hoş geldin)
//   ya da yılda bir (doğum günü) oluşturabilir. Kuponu yalnızca personel "kullanıldı" yapar.
// - Oyun puanı: üye kendisi ekleyebilir ama her artış günlük sayaçla eşleşmek zorunda; günlük toplam,
//   admin panelindeki "günlük kazanç tavanı"nı geçemez. Gün, sunucu saatine göre (İstanbul) kontrol edilir.
// - Çilek (tarla hasadı): oyun puanıyla aynı model; günlük toplam, admin → Bahçe → "günlük çilek toplama sınırı"nı geçemez.
import { writeFileSync } from 'node:fs';
import { VARSAYILAN_AYARLAR } from '../club/kurallar.js';

const STAFF = "(auth != null && root.child('roller').child(auth.uid).exists())";
const ADMIN = "(auth != null && root.child('roller').child(auth.uid).val() === 'admin')";
const OWN = '(auth != null && auth.uid === $uid)';
const ve = (...p) => p.map((x) => `(${x})`).join(' && ');
const veya = (...p) => p.map((x) => `(${x})`).join(' || ');
const sayac1 = (yeni, eski) => veya(`!${eski}.exists() && ${yeni}.val() === 1`, `${eski}.exists() && ${yeni}.val() === ${eski}.val() + 1`);

// ---- Üye kaydı ----
const UYE_OLUSTUR = ve(
  "newData.child('alisverisPuani').val() === 0",
  "newData.child('oyunPuani').val() === 0",
  "!newData.child('cilek').exists() || newData.child('cilek').val() === 0",
  "newData.child('toplamKazanilanAlisveris').val() === 0",
  "newData.child('alisverisSayisi').val() === 0",
  "newData.child('davetSayisi').val() === 0",
  "!newData.child('seviye').exists()",
  "!newData.child('sayaclar').exists()",
  "newData.child('ad').isString()",
  "newData.child('qr').isString()",
  "newData.child('davetKodu').isString()",
  "newData.parent().parent().child('uyeKayit').child($uid).exists()",
  veya(
    "!newData.child('davetEden').exists() && !newData.child('davetDurumu').exists()",
    "newData.child('davetEden').isString() && newData.child('davetEden').val() !== $uid && newData.child('davetDurumu').val() === 'bekliyor' && !root.child('club/uyeKayit').child($uid).exists()",
  ),
);
const DEGISMEZ = ['toplamKazanilanAlisveris', 'alisverisSayisi', 'davetSayisi', 'davetEden', 'davetDurumu', 'seviye', 'qr', 'davetKodu', 'kayit', 'dogumGunu'];
const UYE_GUNCELLE = ve(...DEGISMEZ.map((a) => `newData.child('${a}').val() === data.child('${a}').val()`));

// Oyun puanı artışı = bugünkü kazanç sayacının artışı (sayaç tavanı ve gün kontrolü "gunluk" kuralında)
const NG = "newData.parent().parent().parent().child('gunluk').child($uid)";
const OG = "root.child('club/gunluk').child($uid)";
const OYUN_PUANI = ve(
  'newData.isNumber()', 'newData.val() >= 0',
  veya(
    STAFF,
    '!data.exists() && newData.val() === 0',
    'data.exists() && newData.val() <= data.val()',
    `data.exists() && ${NG}.child('gunNo').val() === ${OG}.child('gunNo').val() && ${NG}.child('kazanc').val() - ${OG}.child('kazanc').val() === newData.val() - data.val()`,
    `data.exists() && ${NG}.child('gunNo').val() !== ${OG}.child('gunNo').val() && ${NG}.child('kazanc').val() === newData.val() - data.val()`,
  ),
);
// Çilek artışı = bugünkü çilek sayacının artışı. Eski üyelerde "cilek" alanı ve günlük sayaç olmayabilir (0 sayılır).
const CILEK_ESKI = [['data.exists()', 'data.val()'], ['!data.exists()', '0']];
const AYNI_GUN = `${OG}.child('gunNo').val() === ${NG}.child('gunNo').val() && ${OG}.child('cilek').exists()`;
const CILEK_GUN_ESKI = [[AYNI_GUN, `${OG}.child('cilek').val()`], [`!(${AYNI_GUN})`, '0']];
const CILEK = ve(
  'newData.isNumber()', 'newData.val() >= 0',
  veya(
    STAFF,
    '!data.exists() && newData.val() === 0',
    'data.exists() && newData.val() <= data.val()',
    ...CILEK_ESKI.flatMap(([ek, ev]) => CILEK_GUN_ESKI.map(([gk, gv]) =>
      ve(ek, gk, `newData.val() > ${ev}`, `${NG}.child('cilek').val() - ${gv} === newData.val() - ${ev}`))),
  ),
);
const SINIR = "root.child('club/ayarlar/bahce/gunlukCilekSiniri')";
const CILEK_SINIRI = veya(`${SINIR}.isNumber() && newData.val() <= ${SINIR}.val()`, `!${SINIR}.isNumber() && newData.val() <= ${Number(VARSAYILAN_AYARLAR.bahce.gunlukCilekSiniri)}`);
const ALISVERIS_PUANI = ve('newData.isNumber()', 'newData.val() >= 0', veya(STAFF, '!data.exists() && newData.val() === 0', 'data.exists() && newData.val() <= data.val()'));

// ---- Kupon (üyenin kendisi oluşturuyorsa) ----
const C = 'newData';
const CLUB = 'newData.parent().parent().parent()';
const UN = `${CLUB}.child('uyeler').child($uid)`;
const UO = "root.child('club/uyeler').child($uid)";
const O = `root.child('club/oduller').child(${C}.child('odulId').val())`;
const OSN = `${CLUB}.child('odulStok').child(${C}.child('odulId').val())`;
const OSO = `root.child('club/odulStok').child(${C}.child('odulId').val())`;
const KMP = `root.child('club/kampanyalar').child(${C}.child('kampanyaId').val())`;
const KKN = `${CLUB}.child('kampanyaKullanim').child(${C}.child('kampanyaId').val())`;
const KKO = `root.child('club/kampanyaKullanim').child(${C}.child('kampanyaId').val())`;
const ODUL_KUPONU = ve(
  `${C}.child('kaynak').val() === 'odul'`,
  `${O}.exists()`, `${O}.child('aktif').val() !== false`, `${O}.child('puan').isNumber()`, `${O}.child('puan').val() > 0`,
  `${C}.child('isim').val() === ${O}.child('isim').val()`,
  veya(
    `${O}.child('puanTuru').val() === 'oyun' && ${UN}.child('oyunPuani').val() === ${UO}.child('oyunPuani').val() - ${O}.child('puan').val()`,
    `${O}.child('puanTuru').val() === 'cilek' && ${UN}.child('cilek').val() === ${UO}.child('cilek').val() - ${O}.child('puan').val()`,
    `${O}.child('puanTuru').val() !== 'oyun' && ${O}.child('puanTuru').val() !== 'cilek' && ${UN}.child('alisverisPuani').val() === ${UO}.child('alisverisPuani').val() - ${O}.child('puan').val()`,
  ),
  veya(`!${O}.child('stok').isNumber()`, ve(`${OSN}.val() <= ${O}.child('stok').val()`, sayac1(OSN, OSO))),
);
const KAMPANYA_KUPONU = ve(
  `${C}.child('kaynak').val() === 'kampanya'`,
  `${KMP}.exists()`, `${KMP}.child('tur').val() === 'kupon'`, `${KMP}.child('aktif').val() !== false`,
  `${C}.child('isim').val() === ${KMP}.child('baslik').val()`,
  sayac1(`${KKN}.child('uyeler').child($uid)`, `${KKO}.child('uyeler').child($uid)`),
  sayac1(`${KKN}.child('toplam')`, `${KKO}.child('toplam')`),
  veya(
    `${KMP}.child('kullaniciBasiLimit').isNumber() && ${KMP}.child('kullaniciBasiLimit').val() >= 1 && ${KKN}.child('uyeler').child($uid).val() <= ${KMP}.child('kullaniciBasiLimit').val()`,
    `(!${KMP}.child('kullaniciBasiLimit').isNumber() || ${KMP}.child('kullaniciBasiLimit').val() < 1) && ${KKN}.child('uyeler').child($uid).val() <= 1`,
  ),
);
const HOSGELDIN_KUPONU = ve(
  `${C}.child('kaynak').val() === 'hosgeldin'`, `${C}.child('isim').val() === 'Hoş Geldin Hediyesi'`,
  "!root.child('club/uyeKayit').child($uid).exists()", `${CLUB}.child('uyeKayit').child($uid).exists()`,
);
const DOGUM_GUNU_KUPONU = ve(
  `${C}.child('kaynak').val() === 'dogumGunu'`, `${C}.child('isim').val() === 'Doğum Günü Hediyesi 🎂'`,
  `${CLUB}.child('uyeKayit').child($uid).child('dogumGunuYili').val() !== root.child('club/uyeKayit').child($uid).child('dogumGunuYili').val()`,
);
const UYE_KUPONU = ve(
  `${C}.child('durum').val() === 'aktif'`,
  `${C}.child('olusturma').val() <= now + 120000`, `${C}.child('olusturma').val() >= now - 600000`,
  `${C}.child('sonKullanma').val() <= now + 34560000000`,
  `${UN}.child('sonKupon').val() === $kid`, `${UO}.child('sonKupon').val() !== $kid`,
  veya(ODUL_KUPONU, KAMPANYA_KUPONU, HOSGELDIN_KUPONU, DOGUM_GUNU_KUPONU),
);

// Sayaç artışı yalnızca aynı güncellemede yeni bir kupon oluşturuluyorsa (kupon kuralı limiti denetler)
const kuponlaArtis = (club, alan, deger) => {
  const yeniId = `${club}.child('uyeler').child(auth.uid).child('sonKupon').val()`;
  return ve(
    'auth != null',
    `${yeniId} !== root.child('club/uyeler').child(auth.uid).child('sonKupon').val()`,
    `${club}.child('kuponlar').child(auth.uid).child(${yeniId}).child('${alan}').val() === ${deger}`,
    `!root.child('club/kuponlar').child(auth.uid).child(${yeniId}).exists()`,
  );
};
const BIR_ARTIS = '((!data.exists() && newData.val() === 1) || newData.val() === data.val() + 1)';
const adminOku = { '.read': ADMIN };
const kural = {
  rules: {
    '.read': false,
    '.write': false,

    roller: {
      $uid: {
        '.read': `auth != null && (auth.uid === $uid || ${ADMIN})`,
        '.write': `${ADMIN} && auth.uid !== $uid`,
        '.validate': "newData.val() === 'admin' || newData.val() === 'personel'",
      },
    },

    // ---- Mevcut site ----
    menu: { '.read': true, '.write': ADMIN },
    ayarlar: { '.read': true, '.write': ADMIN },
    stok: { '.read': STAFF, '.write': STAFF },
    siparisler: { '.read': true, $id: { '.write': `${STAFF} || (!data.exists() && newData.exists())` } },
    online_siparisler: {
      '.indexOn': ['siparisNo'],
      '.read': `${STAFF} || (query.orderByChild === 'siparisNo' && query.equalTo != null && query.limitToFirst <= 1)`,
      $id: { '.write': `${STAFF} || (!data.exists() && newData.exists())` },
    },
    gecmis: { '.read': STAFF, '.write': STAFF },
    islem_gecmisi: { '.read': STAFF, '.write': STAFF },
    masa_notlari: { '.read': STAFF, '.write': STAFF },

    // ---- Bella Club ----
    club: {
      ayarlar: { '.read': true, '.write': ADMIN },
      oduller: { '.read': true, '.write': ADMIN },
      kampanyalar: { '.read': true, '.write': ADMIN },

      uyeler: {
        '.read': ADMIN,
        $uid: {
          '.read': `${OWN} || ${STAFF}`,
          '.write': `${OWN} || ${STAFF}`,
          '.validate': veya(STAFF, `!data.exists() && ${UYE_OLUSTUR}`, `data.exists() && ${UYE_GUNCELLE}`),
          alisverisPuani: { '.validate': ALISVERIS_PUANI },
          oyunPuani: { '.validate': OYUN_PUANI },
          cilek: { '.validate': CILEK },
          tohum: { '.validate': 'newData.isNumber() && newData.val() >= 0' },
          ad: { '.validate': 'newData.isString() && newData.val().length <= 60' },
          sayaclar: { $k: { '.validate': STAFF } },
          bildirimTercihleri: { $tur: { '.validate': 'newData.isBoolean()' } },
        },
      },
      // Silinemeyen kayıt: hesabını silip yeniden açan kişi hoş geldin / davet / doğum günü hediyesini tekrar alamaz
      uyeKayit: {
        $uid: {
          '.read': `${OWN} || ${ADMIN}`,
          '.write': `(${OWN} && newData.exists()) || ${ADMIN}`,
          '.validate': "newData.hasChild('ilk') && (!data.child('dogumGunuYili').exists() || newData.child('dogumGunuYili').exists())",
          ilk: { '.validate': 'newData.isNumber() && (!data.exists() || newData.val() === data.val())' },
          dogumGunuYili: { '.validate': 'newData.isNumber() && (newData.val() === data.val() || ((!data.exists() || newData.val() > data.val()) && newData.val() <= 1970.01 + (now + 10800000) / 31556952000))' },
        },
      },
      gunluk: {
        $uid: {
          '.read': `${OWN} || ${STAFF}`,
          '.write': `(${OWN} && newData.exists()) || ${STAFF}`,
          '.validate': "newData.hasChildren(['gunNo', 'kazanc'])",
          gunNo: { '.validate': 'newData.isNumber() && (newData.val() === data.val() || ((!data.exists() || newData.val() > data.val()) && newData.val() * 86400000 - 10800000 <= now && now < newData.val() * 86400000 + 75600000))' },
          kazanc: { '.validate': "newData.isNumber() && newData.val() >= 0 && newData.val() <= root.child('club/ayarlar/oyunlar/gunlukKazancTavani').val() && (newData.parent().child('gunNo').val() !== data.parent().child('gunNo').val() || newData.val() >= data.val())" },
          cilek: { '.validate': ve('newData.isNumber()', 'newData.val() >= 0', CILEK_SINIRI, "newData.parent().child('gunNo').val() !== data.parent().child('gunNo').val() || !data.exists() || newData.val() >= data.val()") },
        },
      },
      bahceler: { $uid: { '.read': OWN, '.write': `${OWN} || ${STAFF}` } },
      hareketler: {
        '.read': ADMIN,
        $uid: {
          '.read': `${OWN} || ${STAFF}`,
          '.write': `${STAFF} || (${OWN} && !newData.exists())`,
          $hid: {
            '.write': `${OWN} && !data.exists()`,
            '.validate': "newData.hasChildren(['hesap', 'miktar', 'zaman'])",
          },
        },
      },
      kuponlar: {
        '.read': ADMIN,
        $uid: {
          '.read': `${OWN} || ${STAFF}`,
          '.write': `${STAFF} || (${OWN} && !newData.exists())`,
          $kid: {
            '.write': `${OWN} && !data.exists() && newData.exists()`,
            '.validate': ve("newData.hasChildren(['kod', 'isim', 'durum', 'kaynak', 'olusturma', 'sonKullanma'])", veya(STAFF, UYE_KUPONU)),
          },
        },
      },
      kuponIndex: {
        $kod: {
          '.read': STAFF,
          '.write': `${STAFF} || (auth != null && !data.exists() && newData.child('uid').val() === auth.uid) || (auth != null && data.child('uid').val() === auth.uid && !newData.exists())`,
          '.validate': "newData.hasChildren(['uid', 'kuponId'])",
        },
      },
      qrIndex: {
        $kod: {
          '.read': STAFF,
          '.write': `${STAFF} || (auth != null && !data.exists() && newData.val() === auth.uid) || (auth != null && data.val() === auth.uid && !newData.exists())`,
        },
      },
      davetIndex: {
        $kod: {
          '.read': 'auth != null',
          '.write': `${STAFF} || (auth != null && !data.exists() && newData.val() === auth.uid) || (auth != null && data.val() === auth.uid && !newData.exists())`,
        },
      },
      bildirimler: {
        $uid: {
          '.read': OWN,
          '.write': `${STAFF} || (${OWN} && !newData.exists())`,
          $id: {
            '.write': `${OWN} && !data.exists()`,
            okundu: { '.write': OWN, '.validate': 'newData.isBoolean()' },
          },
        },
        '.write': ADMIN,
      },
      odulStok: {
        ...adminOku,
        $oid: {
          '.read': 'auth != null',
          '.write': `${ADMIN} || (newData.exists() && ${kuponlaArtis('newData.parent().parent()', 'odulId', '$oid')})`,
          '.validate': `newData.isNumber() && (${ADMIN} || ${BIR_ARTIS})`,
        },
      },
      kampanyaKullanim: {
        ...adminOku,
        '.write': ADMIN,
        $kid: {
          toplam: {
            '.read': 'auth != null',
            '.write': `newData.exists() && ${kuponlaArtis('newData.parent().parent().parent()', 'kampanyaId', '$kid')}`,
            '.validate': `newData.isNumber() && ${BIR_ARTIS} && (!root.child('club/kampanyalar').child($kid).child('toplamLimit').isNumber() || root.child('club/kampanyalar').child($kid).child('toplamLimit').val() <= 0 || newData.val() <= root.child('club/kampanyalar').child($kid).child('toplamLimit').val())`,
          },
          uyeler: {
            $uid: {
              '.read': `${OWN} || ${STAFF}`,
              '.write': `${STAFF} || (${OWN} && newData.exists() && ${kuponlaArtis('newData.parent().parent().parent().parent()', 'kampanyaId', '$kid')})`,
              '.validate': `newData.isNumber() && (${STAFF} || ${BIR_ARTIS})`,
            },
          },
        },
      },
      aktiflik: {
        ...adminOku,
        $gun: { $uid: { '.write': OWN, '.validate': 'newData.isBoolean()' } },
      },
      istatistik: { '.read': ADMIN, '.write': STAFF },
      islemLog: { '.read': ADMIN, '.write': STAFF, '.indexOn': ['zaman'] },
      alisverisler: { '.read': ADMIN, '.write': STAFF, '.indexOn': ['zaman'] },
      istekler: { $id: { '.read': STAFF, '.write': STAFF } },
      personel: {
        '.read': ADMIN,
        $uid: { '.write': `${ADMIN} && auth.uid !== $uid` },
      },
    },
  },
};

writeFileSync(new URL('../database.rules.json', import.meta.url), JSON.stringify(kural, null, 2) + '\n');
console.log('database.rules.json yazıldı');
