# Bella Club — kurulum ve yönetim

Bella Club, Bellacone'un üyelik, puan ve çilek tarlası uygulamasıdır. Müşterinin isteğiyle mini oyunlar (hafıza, toplama, eşleştirme, çark, kutu) kaldırıldı; tek oyun Çilek Tarlası'dır.

| Adres | Kim kullanır | Ne yapar |
|---|---|---|
| `/club/` | Müşteri | Üyelik, QR kart, puanlar, çilek tarlası, ödüller, kampanyalar, davet |
| `/kasa.html` | Personel | Müşteri QR'ını okutur, ürün seçip puan yükler, kupon kullandırır |
| `/admin.html` → 🍓 Bella Club | Yönetici | Tüm puan, kampanya, ödül, bahçe, seviye ve davet değerleri; üyeler, raporlar, personel, bildirim |
| `/garson.html` | Personel | (Mevcut garson ekranı, artık gerçek girişle açılır) |

**Kural:** İşletmenin değiştirmek isteyeceği hiçbir değer koda yazılmadı. Fiyat, puan, limit, kampanya, ödül gibi değerlerin hepsi admin panelinden değiştirilir ve anında uygulamaya yansır.

## Güvenlik modeli (ücretsiz Spark planı, sunucu yok)

Bella Club Cloud Functions kullanmaz; ücretsiz planda çalışır. İşlemler tarayıcıda `club/islemler.js` içinde yapılır, güvenliği veritabanı kuralları sağlar. `database.rules.json` elle düzenlenmez: `node tools/kurallari-olustur.mjs` ile üretilir.

- **Alışveriş puanı** yalnızca kasada (personel/yönetici hesabıyla) yüklenir. Üye kendi alışveriş puanını, toplamını, seviyesini, alışveriş/davet sayısını değiştiremez. Yalnızca ödül alırken harcayabilir.
- **Kupon**, üye tarafından ancak şu durumlarda oluşturulabilir:
  - Ödülün bedeli aynı anda düşülüyorsa (stok varsa stok da sayılır).
  - Kampanyanın kişi başı ve toplam sınırı sayılıyorsa.
  - İlk üyelikte (hoş geldin) ya da yılda bir kez (doğum günü).
- Kuponu yalnızca kasa "kullanıldı" yapar. Süresi dolan kupon kullanılamaz.
- **🍓 Çilek** (veritabanında `cilek`): tarlada her hasatta kazanılır (admin → 🍓 Çilek tarlası → **Her hasatta kaç çilek**) ve ödül mağazasında "Neyle alınır: Çilek" seçilen ödüllere harcanır; bu ödüller tarladaki 🎁 Ödüller penceresinde de listelenir. Hasat üyenin cihazında hesaplandığı için bir günde toplanabilecek çilek **Günde en fazla kaç çilek** ile sınırlıdır (varsayılan 3). Veritabanı kuralı bu sınırı ayrıca denetler; hile yapan biri de günde bundan fazlasını alamaz. Gün sunucu saatine göre (İstanbul) sayılır. Eski "tarla puanı" (`oyunPuani`) artık verilmiyor ve hiçbir yerde gösterilmiyor; yalnızca eski kayıtlarda duruyor.
- Her alışveriş tek kullanımlık `istekId` ile kaydedilir; aynı fiş iki kez işlenemez.
- Davet bonusu, davet edilen kişinin kasadaki ilk alışverişinden sonra iki tarafa verilir. Kişi başı davet sınırı vardır.
- Hesabını silip yeniden açan kişi hoş geldin, davet ve doğum günü hediyesini tekrar alamaz (`uyeKayit`).
- Admin, garson ve kasa ekranları Firebase Authentication ile açılır. Yetki `roller/{uid}` altında tutulur (`admin` veya `personel`).
- Mevcut site verileri de korunur:
  - Menü ve ayarlar herkese açık okunur, yalnızca admin yazar.
  - Müşteriler siparişleri yalnızca oluşturabilir.
  - Sipariş takip yalnızca aranan sipariş numarasını sorgular.
- Kasa ve yönetim işlemleri `club/islemLog` altında kayıt altındadır.

## Kurulum (yapıldı)

1. Authentication'da E-posta/Şifre açık. Admin girişinde kullanıcı adı `bellacone` kullanılır; içeride `bellacone@bellacone.com.tr` olarak saklanır.
2. Kuralları yayınla:
   ```powershell
   node tools/kurallari-olustur.mjs
   firebase deploy --only database
   ```
3. `main` dalını push et; GitHub Pages otomatik günceller.
4. Admin → 🍓 Bella Club'da ödül puanlarını, kampanyaları ve seviyeleri işletmeye göre düzenle.
5. Masalara ve kasaya `bellacone.com.tr/club/` QR kodunu koy (Admin → QR Kodlar).

## Geliştirme

- İş kuralı testleri: `node --test test/`
- Yerel deneme (Java 11+ gerekir):
  1. `firebase emulators:start --only auth,database` çalıştır.
  2. Sayfayı `http://localhost:…/club/?emulator=1` ile aç.

## Veri yapısı (`club/`)

| Yol | İçerik | Kim yazar |
|---|---|---|
| `ayarlar` | ürün puanları, seviyeler, bahçe ve çilek sınırı (bahce.hasatCilek, bahce.gunlukCilekSiniri), davet, hoş geldin, doğum günü, günlük giriş | Admin paneli |
| `oduller`, `kampanyalar` | ödül mağazası ve kampanyalar | Admin paneli |
| `uyeler/{uid}` | profil, bakiyeler, sayaçlar, bildirim tercihleri | Üye (kurallarla sınırlı), kasa |
| `uyeKayit/{uid}` | ilk üyelik zamanı, son doğum günü hediyesi yılı (silinmez) | Üye (yalnızca ekleme) |
| `bahceler/{uid}` | parseller | Üye |
| `gunluk/{uid}` | `{gunNo, kazanc, giris, sulama, oyun, cark, kutu}`: bugünkü sayaçlar | Üye (tavanla sınırlı) |
| `hareketler/{uid}` | puan hareket defteri | Üye (yalnızca ekleme), kasa |
| `kuponlar/{uid}`, `kuponIndex/{kod}` | kuponlar | Üye (kurallı), kasa |
| `odulStok`, `kampanyaKullanim` | ödül stok ve kampanya sayaçları | Kupon alımıyla birlikte |
| `alisverisler`, `istekler`, `islemLog`, `istatistik` | raporlar ve kayıtlar | Kasa / admin |
| `aktiflik` | günlük aktif üyeler | Üye |
