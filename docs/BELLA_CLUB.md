# Bella Club — kurulum ve yönetim

Bella Club, Bellacone'un üyelik, puan ve oyun uygulamasıdır.

| Adres | Kim kullanır | Ne yapar |
|---|---|---|
| `/club/` | Müşteri | Üyelik, QR kart, puanlar, çilek tarlası, mini oyunlar, ödüller, kampanyalar, davet |
| `/kasa.html` | Personel | Müşteri QR'ını okutur, ürün seçip puan yükler, kupon kullandırır |
| `/admin.html` → 🍓 Bella Club | Yönetici | Tüm puan, kampanya, ödül, oyun, bahçe, seviye ve davet değerleri; üyeler, raporlar, personel, bildirim |
| `/garson.html` | Personel | (Mevcut garson ekranı, artık gerçek girişle açılır) |

**Kural:** İşletmenin değiştirmek isteyeceği hiçbir değer koda yazılmadı. Fiyat, puan, limit, kampanya, ödül gibi değerlerin hepsi admin panelinden değiştirilir ve anında uygulamaya yansır.

## Güvenlik modeli

- Puan, tohum, kupon ve oyun ödülleri **yalnızca Cloud Functions** (`functions/index.js`) içinde hesaplanır ve yazılır. Müşteri uygulaması bu alanlara doğrudan yazamaz (`database.rules.json`).
- Her alışveriş, kasadan gelen tek kullanımlık `istekId` ile kaydedilir. Aynı fiş iki kez işlenemez.
- Kuponlar tek kullanımlıktır (transaction ile `aktif → kullanildi`). Süresi dolan kupon kullanılamaz.
- Oyunlar: sunucu oturum açar. Minimum süre, en yüksek skor, oyun başı, oyun günlük ve genel günlük limitleri kontrol edilir. Çark ve kutu günde birdir.
- Davet bonusu yalnızca davet edilen kişinin kasada **gerçek ilk alışverişinden** sonra verilir. Kendi kodunu kullanmak yasaktır, kişi başı davet sınırı vardır.
- Admin, garson ve kasa ekranları Firebase Authentication ile açılır. Yetki `roller/{uid}` altında tutulur (`admin` veya `personel`).
- Mevcut site verileri de korunur. Menü ve ayarlar herkese açık okunur, yalnızca admin yazar. Siparişleri müşteriler yalnızca **oluşturabilir**. Sipariş takip ekranı yalnızca aranan sipariş numarasını sorgular.
- Tüm kasa ve yönetim işlemleri `club/islemLog` altında kayıt altındadır.

## Ücretsiz plan (Spark) durumu

Şu an site ücretsiz planda çalışıyor. `club/firebase.js` içinde `SUNUCU_ACIK = false`:
- Veritabanı kuralları, Firebase Auth ile admin/garson girişi ve personel ekleme çalışır.
- `/club/` ve `/kasa.html` "Çok yakında" gösterir.
- Admin'deki Bella Club ayarları şimdiden düzenlenebilir.

**Kulübü açmak için:** Blaze'e geç → `firebase deploy --only functions` → `SUNUCU_ACIK = true` yapıp push et → Admin → Bella Club → "Başlangıç ayarlarını yükle".

## İlk kurulum (sırayla)

> Kurallar yayınlandığında eski şifreli admin/garson girişi çalışmaz. Yeni site dosyaları da kurallar olmadan güvensizdir. Bu yüzden 4. ve 5. adımları **arka arkaya** yap.

1. **Blaze planı:** Firebase Console → bellacone-7ee34 → sol alttaki plan → *Blaze*'e geç (Cloud Functions için gerekli). İstersen Google Cloud'da bütçe uyarısı da kur.
2. **Giriş yöntemleri:** Firebase Console → Authentication → Sign-in method → *E-posta/Şifre* ve *Google*'ı aç.
   Settings → Authorized domains → `bellacone.com.tr` ekle.
3. **İlk yönetici hesabı:**
   - Authentication → Users → *Add user* → e-posta + güçlü şifre. Oluşan **User UID**'yi kopyala.
   - Realtime Database → Data → kökte `roller` adlı bir alt düğüm ekle → içine anahtar = kopyaladığın UID, değer = `"admin"`.
4. **Kuralları ve fonksiyonları yayınla** (bu bilgisayarda, proje klasöründe):
   ```powershell
   npm install -g firebase-tools
   firebase login
   cd functions; npm install; cd ..
   firebase deploy --only database,functions
   ```
5. **Siteyi yayınla:** `main` dalını GitHub'a push et (GitHub Pages otomatik günceller).
6. `bellacone.com.tr/admin.html` → yeni hesapla giriş → **🍓 Bella Club → Genel bakış → "Başlangıç ayarlarını yükle"**.
7. **Personel → Yeni personel ekle** ile kasa/garson hesaplarını aç.
8. Ödül puanlarını, kampanyaları ve seviyeleri işletmeye göre düzenle.
9. Masalara ve kasaya `bellacone.com.tr/club/` QR kodunu koy (Admin → QR Kodlar ile üretilebilir).

## Geliştirme

- İş kuralı testleri: `cd functions; npm test`
- Yerel deneme (Java 11+ gerekir): `firebase emulators:start`, sonra sayfayı `http://localhost:…/club/?emulator=1` ile aç.

## Veri yapısı (`club/`)

| Yol | İçerik | Kim yazar |
|---|---|---|
| `ayarlar` | ürün puanları, seviyeler, bahçe, oyunlar, davet, hoş geldin, doğum günü, günlük giriş | Admin paneli |
| `oduller`, `kampanyalar` | ödül mağazası ve kampanyalar | Admin paneli |
| `uyeler/{uid}` | profil, bakiyeler, seviye, sayaçlar, bildirim tercihleri | Fonksiyonlar (tercihler: üye) |
| `bahceler/{uid}` | parseller | Fonksiyonlar |
| `hareketler/{uid}` | puan hareket defteri (silinmez) | Fonksiyonlar |
| `kuponlar/{uid}`, `kuponIndex/{kod}` | kuponlar | Fonksiyonlar |
| `gunluk/{uid}/{gün}` | günlük giriş, sulama, oyun limitleri, çark/kutu | Fonksiyonlar |
| `alisverisler`, `istekler`, `islemLog`, `istatistik`, `aktiflik` | raporlar ve kayıtlar | Fonksiyonlar |
