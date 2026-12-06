// Bella Club ve kasa ekranlarının ortak Firebase bağlantısı.
// Bu değerler gizli değildir (Firebase web yapılandırması); güvenlik veritabanı kuralları ve Cloud Functions ile sağlanır.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getDatabase, connectDatabaseEmulator } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import { getAuth, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-functions.js';

export const firebaseConfig = {
  apiKey: 'AIzaSyC18gKyPhFWEWH_244nDLOW0nQE2QgS6kA',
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

// Yerel test: adres çubuğunda ?emulator=1 varsa (yalnızca localhost'ta) Firebase emülatörlerine bağlan
if (['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emulator')) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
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

export function guvenliMetin(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
