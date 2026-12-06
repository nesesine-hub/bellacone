// Bella Club ve kasa ekranlarının ortak Firebase bağlantısı.
// Bu değerler gizli değildir (Firebase web yapılandırması); güvenlik veritabanı kuralları ve Cloud Functions ile sağlanır.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getDatabase, connectDatabaseEmulator } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { getAuth, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-functions.js';

export const firebaseConfig = {
  apiKey: 'AIzaSyC18gKyPhFWEWH_244nDLOW0nQE2QqS6kA',
  authDomain: 'bellacone-7ee34.firebaseapp.com',
  databaseURL: 'https://bellacone-7ee34-default-rtdb.firebaseio.com',
  projectId: 'bellacone-7ee34',
  storageBucket: 'bellacone-7ee34.firebasestorage.app',
  messagingSenderId: '41187589256',
  appId: '1:41187589256:web:75e6f2f3c3360c9a3bf33d',
};

export const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
export const auth = getAuth(app);
export const functions = getFunctions(app, 'europe-west1');

// Cloud Functions yayında mı? Ücretsiz planda (Spark) fonksiyonlar çalışmaz.
// Blaze'e geçip `firebase deploy --only functions` yapınca bunu true yap: Bella Club ve kasa açılır.
export const SUNUCU_ACIK = false;

// Yerel test: adres çubuğunda ?emulator=1 varsa (yalnızca localhost'ta) Firebase emülatörlerine bağlan
const emulator = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emulator');
if (emulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}
export const kulupAcik = SUNUCU_ACIK || emulator;

// Sunucu gerektiren sayfa (<html data-sunucu-gerekli>) sunucu kapalıyken "yakında" ekranı gösterir ve sayfanın kodunu durdurur
if (!kulupAcik && document.documentElement.hasAttribute('data-sunucu-gerekli')) {
  document.body.innerHTML = `<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font-family:system-ui,sans-serif;background:linear-gradient(160deg,#fde8ef,#fff8f0 55%,#e3f4ec)">
    <div style="max-width:360px;background:#fff;border-radius:24px;padding:32px 24px;box-shadow:0 10px 40px rgba(212,79,130,.12)">
      <img src="${location.pathname.includes('/club/') ? '' : 'club/'}ikon-192.png" alt="" style="width:84px;height:84px;border-radius:50%">
      <h1 style="font-family:Georgia,serif;color:#5b3a3a;margin:14px 0 6px">Bella Club</h1>
      <p style="color:#8a6b6b;line-height:1.5;margin:0">Çok yakında! 🍓<br>Puan kazan, çilek tarlanı büyüt, ödülleri topla.</p>
      <a href="/" style="display:inline-block;margin-top:18px;color:#d44f82;font-weight:600;text-decoration:none">Bellacone'a dön →</a>
    </div></div>`;
  throw new Error('Bella Club henüz açılmadı (Cloud Functions kapalı).');
}

const HATA_MESAJLARI = {
  'functions/unauthenticated': 'Lütfen tekrar giriş yap.',
  'functions/internal': 'Bir sorun oluştu, lütfen tekrar dene.',
  'functions/unavailable': 'Bağlantı kurulamadı. İnternetini kontrol et.',
  'functions/deadline-exceeded': 'İşlem zaman aşımına uğradı, tekrar dene.',
};

// Sunucu fonksiyonu çağır; hatayı Türkçe mesajla fırlatır
export async function cagir(ad, veri = {}) {
  try {
    const sonuc = await httpsCallable(functions, ad)(veri);
    return sonuc.data;
  } catch (e) {
    const mesaj = (e.code && e.code !== 'functions/internal' && e.message) ? e.message : (HATA_MESAJLARI[e.code] || 'Bir sorun oluştu, lütfen tekrar dene.');
    const h = new Error(mesaj);
    h.code = e.code;
    throw h;
  }
}

// Personel ve yönetici kullanıcı adıyla girer ("bellacone"). Firebase e-posta istediği için içeride e-postaya çevrilir.
export const KULLANICI_ALANI = 'bellacone.com.tr';
export function girisEposta(kullaniciAdi) {
  const a = String(kullaniciAdi || '').trim().toLowerCase();
  return a.includes('@') ? a : `${a}@${KULLANICI_ALANI}`;
}
export function kullaniciAdiGoster(eposta) {
  const e = String(eposta || '');
  return e.endsWith('@' + KULLANICI_ALANI) ? e.slice(0, -(KULLANICI_ALANI.length + 1)) : e;
}

export function guvenliMetin(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
