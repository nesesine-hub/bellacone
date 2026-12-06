// Bella Club ve kasa ekranlarının ortak Firebase bağlantısı.
// Bu değerler gizli değildir (Firebase web yapılandırması); güvenlik veritabanı kurallarıyla sağlanır.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getDatabase, connectDatabaseEmulator } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { getAuth, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';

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
// Yerel test: adres çubuğunda ?emulator=1 varsa (yalnızca localhost'ta) Firebase emülatörlerine bağlan
const emulator = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emulator');
if (emulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
}

// Bella Club işlemini çalıştır (club/islemler.js). Sunucu gerekmez: ücretsiz Spark planında çalışır,
// güvenliği veritabanı kuralları sağlar. Hata mesajları Türkçedir.
export async function cagir(ad, veri = {}) {
  const { ISLEMLER } = await import('./islemler.js');
  const islem = ISLEMLER[ad];
  if (!islem) throw new Error('Bilinmeyen işlem: ' + ad);
  try {
    return await islem(veri);
  } catch (e) {
    if (e && e.code && !/permission|network|disconnect/i.test(String(e.code) + ' ' + String(e.message))) throw e;
    const h = new Error(/network|disconnect|offline/i.test(String(e?.message)) ? 'Bağlantı kurulamadı. İnternetini kontrol et.' : (e?.code === 'permission-denied' && e.message) || 'Bir sorun oluştu, lütfen tekrar dene.');
    h.code = e?.code;
    console.warn('Bella Club işlemi başarısız:', ad, e);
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
