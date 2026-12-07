// Bella Club — üye uygulaması
import { db, auth, cagir, guvenliMetin as g } from './firebase.js';
import { gunNo, seviyeHesapla, siraliSeviyeler } from './kurallar.js';
import { simdi } from './islemler.js';
import { ref, onValue, query, limitToLast, update } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';
import {
  onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut,
} from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ---------------- Durum ----------------
const D = {
  kullanici: null, uye: null, ayarlar: null, oduller: {}, kampanyalar: {}, bahce: null, gunluk: {},
  kuponlar: {}, hareketler: {}, bildirimler: {}, dinleyiciler: [], seciliParsel: null, girisYapildi: false,
};

const ISTANBUL_GUN = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
const bugun = () => ISTANBUL_GUN.format(new Date(simdi()));
const sayi = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const bicim = (n) => new Intl.NumberFormat('tr-TR').format(Math.floor(sayi(n)));
const tarih = (t) => new Date(t).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
// Saat cinsinden süreyi okunur yazar: 0.5 → "30 dakika", 1.5 → "1 saat 30 dakika", 48 → "2 gün"
const sureMetni = (saat) => {
  const dk = Math.max(1, Math.round(saat * 60));
  const gun = Math.floor(dk / 1440), s = Math.floor((dk % 1440) / 60), d = dk % 60;
  return [gun && `${gun} gün`, s && `${s} saat`, d && `${d} dakika`].filter(Boolean).join(' ');
};
const saatTarih = (t) => new Date(t).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// ---------------- Yardımcı arayüz ----------------
let toastZaman;
function toast(mesaj, tur = '') {
  const t = $('#toast');
  t.textContent = mesaj;
  t.className = 'toast goster ' + tur;
  clearTimeout(toastZaman);
  toastZaman = setTimeout(() => (t.className = 'toast'), 3200);
}

function konfeti(adet = 28) {
  const parcalar = ['🍓', '✨', '🌸', '💗', '🍃'];
  for (let i = 0; i < adet; i++) {
    const s = document.createElement('div');
    s.className = 'konfeti';
    s.textContent = parcalar[i % parcalar.length];
    s.style.left = Math.random() * 100 + 'vw';
    s.style.animationDuration = 1.8 + Math.random() * 1.6 + 's';
    s.style.animationDelay = Math.random() * 0.4 + 's';
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 4000);
  }
}

function ucanPuan(metin, x = innerWidth / 2, y = innerHeight / 2) {
  const s = document.createElement('div');
  s.className = 'ucan-puan';
  s.textContent = metin;
  s.style.left = x + 'px';
  s.style.top = y + 'px';
  document.body.appendChild(s);
  setTimeout(() => s.remove(), 1300);
}

let modalKapaninca = null;
function modalAc(baslik, html, { kapaninca } = {}) {
  $('#modal-baslik').textContent = baslik;
  $('#modal-govde').innerHTML = html;
  $('#modal').classList.add('acik');
  modalKapaninca = kapaninca || null;
  return $('#modal-govde');
}
function modalKapat() {
  $('#modal').classList.remove('acik');
  $('#modal-govde').innerHTML = '';
  const f = modalKapaninca;
  modalKapaninca = null;
  if (f) f();
}
$('#modal-kapat').onclick = modalKapat;
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') modalKapat(); });

async function islem(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } catch (e) { toast(e.message || 'Bir sorun oluştu.', 'hata'); return null; } finally { if (btn) btn.disabled = false; }
}

function qrSvg(metin) {
  const q = window.qrcode(0, 'M');
  q.addData(metin);
  q.make();
  return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

// ---------------- Ekran geçişleri ----------------
function goster(id) {
  for (const e of ['#acilis', '#giris-ekrani', '#kayit-ekrani', '#uygulama', '#alt-nav']) $(e).classList.add('gizli');
  for (const e of id) $(e).classList.remove('gizli');
}

function git(ekran, { sekme, kaydir } = {}) {
  $$('.ekran').forEach((e) => e.classList.toggle('aktif', e.id === 'ekran-' + ekran));
  $$('.alt-nav button').forEach((b) => b.classList.toggle('aktif', b.dataset.git === ekran));
  if (sekme) odulSekme(sekme);
  scrollTo({ top: 0, behavior: 'instant' });
  if (kaydir) setTimeout(() => document.getElementById(kaydir)?.scrollIntoView({ behavior: 'smooth' }), 50);
  if (ekran === 'bahce') bahceCiz();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-git]');
  if (b) git(b.dataset.git, { sekme: b.dataset.sekme, kaydir: b.dataset.kaydir });
});

// ---------------- Giriş ----------------
const davetParam = new URLSearchParams(location.search).get('davet');
if (davetParam) sessionStorage.setItem('davet', davetParam.toUpperCase().slice(0, 12));

const AUTH_HATA = {
  'auth/invalid-email': 'E-posta adresi geçersiz.',
  'auth/missing-password': 'Şifreni yaz.',
  'auth/weak-password': 'Şifre en az 8 karakter olmalı.',
  'auth/email-already-in-use': 'Bu e-posta ile zaten üye olunmuş. "Giriş yap"ı dene.',
  'auth/invalid-credential': 'E-posta veya şifre hatalı.',
  'auth/user-not-found': 'E-posta veya şifre hatalı.',
  'auth/wrong-password': 'E-posta veya şifre hatalı.',
  'auth/too-many-requests': 'Çok fazla deneme yapıldı. Biraz sonra tekrar dene.',
  'auth/popup-closed-by-user': '',
  'auth/network-request-failed': 'İnternet bağlantını kontrol et.',
};
const authHata = (e) => (e.code in AUTH_HATA ? AUTH_HATA[e.code] : 'Giriş yapılamadı, tekrar dene.');

const uygulamaModu = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

// ---------------- Karşılama ekranı ----------------
// Avantaj kartları koda yazılmaz: admin panelindeki aktif kampanyalardan, yer kalırsa kulüp ayarlarından gelir.
const KARSILAMA = { ayarlar: null, kampanyalar: null };
onValue(ref(db, 'club/ayarlar'), (s) => { KARSILAMA.ayarlar = s.val() || {}; karsilamaCiz(); }, () => {});
onValue(ref(db, 'club/kampanyalar'), (s) => { KARSILAMA.kampanyalar = s.val() || {}; karsilamaCiz(); }, () => {});

const KAMPANYA_IKON = { bilgi: '✨', kupon: '🎟️', sayac: '🎁' };
function karsilamaAvantajlari() {
  const a = KARSILAMA.ayarlar || {};
  const b = bugun();
  const liste = Object.values(KARSILAMA.kampanyalar || {})
    .filter((k) => k && k.aktif !== false && k.baslik && !(k.bitis && b > k.bitis))
    .sort((x, y) => sayi(x.sira, 99) - sayi(y.sira, 99))
    .map((k) => [KAMPANYA_IKON[k.tur] || '🍓', k.aciklama ? `${k.baslik} — ${k.aciklama}` : k.baslik]);
  const ek = [];
  const hg = a.hosgeldin || {};
  if (hg.aktif !== false && String(hg.hediyeAciklama || '').trim()) ek.push(['🎁', `Üye olunca hoş geldin hediyesi: ${hg.hediyeAciklama}`]);
  else if (hg.aktif !== false && sayi(hg.oyunPuani) > 0) ek.push(['🎁', `Üye olunca ${bicim(hg.oyunPuani)} hoş geldin puanı`]);
  const dg = a.dogumGunu || {};
  if (dg.aktif !== false && dg.hediyeAciklama) ek.push(['🎂', dg.hediyeAciklama]);
  const bh = a.bahce || {};
  if (bh.aktif !== false && sayi(bh.hasatPuani) > 0) ek.push(['🌱', `Çilek tarlanı büyüt, her hasatta ${bicim(bh.hasatPuani)} puan kazan`]);
  const sev = siraliSeviyeler(a.seviyeler || {});
  const ust = sev[sev.length - 1];
  if (ust && sev.length > 1 && ust.avantajlar) ek.push(['👑', `${ust.isim}: ${ust.avantajlar}`]);
  return [...liste, ...ek].slice(0, 4);
}
function karsilamaCiz() {
  const a = KARSILAMA.ayarlar || {};
  const gen = a.genel || {};
  if (gen.slogan) $('#k-slogan').textContent = gen.slogan;
  if (gen.kulupAdi) $('#k-baslik').textContent = `${gen.kulupAdi}'a hoş geldin`;
  if (gen.tanitim) $('#k-tanitim').textContent = gen.tanitim;
  $('#k-avantajlar').innerHTML = karsilamaAvantajlari().map(([ik, m]) => `<div class="k-avantaj"><span class="ik">${ik}</span><span>${g(m)}</span></div>`).join('');
}

let girisModu = 'kayit';
function formAc(mod) {
  girisModu = mod;
  const kayit = mod === 'kayit';
  $('#karsilama-gorunum').classList.add('gizli');
  $('#form-gorunum').classList.remove('gizli');
  $('#form-baslik').textContent = kayit ? 'Bella Club\'a katıl' : 'Tekrar hoş geldin';
  $('#form-alt').textContent = kayit ? 'Ücretsiz üye ol, ödüllerini toplamaya başla.' : 'Hesabına giriş yap.';
  document.querySelectorAll('.kayit-alani').forEach((e) => e.classList.toggle('gizli', !kayit));
  // Kayıtta önce form, Google seçeneği altta; girişte Google üstte
  const form = $('#giris-form');
  if (kayit) { form.insertBefore($('#google-ayrac'), $('#mod-degistir')); form.insertBefore($('#google-giris'), $('#mod-degistir')); }
  else { form.prepend($('#google-ayrac')); form.prepend($('#google-giris')); }
  $('#google-ayrac').textContent = kayit ? 'veya' : 'veya e-posta ile';
  $('#google-giris').lastChild.textContent = kayit ? ' Google ile üye ol' : ' Google ile devam et';
  $('#email-kayit').classList.toggle('gizli', !kayit);
  $('#email-giris').classList.toggle('gizli', kayit);
  $('#sifre-unuttum').classList.toggle('gizli', kayit);
  $('#mod-degistir').textContent = kayit ? 'Zaten üye misin? Giriş yap' : 'Hesabın yok mu? Üye ol';
  $('#g-sifre').autocomplete = kayit ? 'new-password' : 'current-password';
  $('#giris-hata').textContent = '';
  scrollTo({ top: 0 });
}
$('#k-uye-ol').onclick = () => formAc('kayit');
$('#k-giris').onclick = () => formAc('giris');
$('#mod-degistir').onclick = () => formAc(girisModu === 'kayit' ? 'giris' : 'kayit');
$('#k-geri').onclick = () => { $('#form-gorunum').classList.add('gizli'); $('#karsilama-gorunum').classList.remove('gizli'); };

// ---------------- Uygulamayı telefona ekle (PWA) ----------------
let yuklemeIstegi = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); yuklemeIstegi = e; });
addEventListener('appinstalled', () => { yuklemeIstegi = null; $('#yukle-bant').classList.add('gizli'); toast('Bella Club telefonuna eklendi 🍓', 'basari'); });
const ua = navigator.userAgent;
const iosMu = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const uygulamaIciTarayici = /Instagram|FBAN|FBAV|FB_IAB|Line\/|TikTok|Twitter/i.test(ua);
async function uygulamayiYukle() {
  if (yuklemeIstegi) {
    yuklemeIstegi.prompt();
    try { await yuklemeIstegi.userChoice; } catch (_) { /* vazgeçildi */ }
    yuklemeIstegi = null;
    return;
  }
  const adim = (n, m) => `<div class="yukle-adim"><b class="no">${n}</b><span>${m}</span></div>`;
  let icerik;
  if (uygulamaIciTarayici) {
    icerik = adim(1, 'Bu sayfa Instagram/Facebook içinde açıldı; buradan eklenemiyor.')
      + adim(2, `Sağ üstteki <b>⋯</b> menüsünden <b>${iosMu ? "Safari'de aç" : 'Tarayıcıda aç'}</b>'a dokun.`)
      + adim(3, 'Açılan sayfada <b>Uygulamayı telefonuna ekle</b>\'ye tekrar dokun.');
  } else if (iosMu) {
    icerik = adim(1, 'Alttaki <b>Paylaş</b> düğmesine dokun <span style="font-size:18px">⎋</span> (kare ve yukarı ok).')
      + adim(2, 'Listeyi kaydır, <b>Ana Ekrana Ekle</b>\'yi seç.')
      + adim(3, 'Sağ üstte <b>Ekle</b>\'ye dokun. Bella Club ikonu ana ekranında!');
  } else {
    icerik = adim(1, 'Sağ üstteki <b>⋮</b> menüsüne dokun.')
      + adim(2, '<b>Uygulamayı yükle</b> veya <b>Ana ekrana ekle</b>\'yi seç.')
      + adim(3, '<b>Yükle</b>\'ye dokun. Bella Club ikonu ana ekranında!');
  }
  modalAc('Telefonuna ekle', `${icerik}<p class="alt-yazi">Bella Club telefonunda uygulama gibi açılır; mağazadan indirmen gerekmez.</p>`);
}
if (uygulamaModu) $('#k-yukle').classList.add('gizli');
$('#k-yukle').onclick = uygulamayiYukle;
$('#bant-yukle').onclick = uygulamayiYukle;
$('#bant-kapat').onclick = () => { localStorage.setItem('yukleBantKapali', String(Date.now())); $('#yukle-bant').classList.add('gizli'); };
// Uygulama içinde, telefona eklememiş üyeye bant göster (kapatırsa 7 gün sonra tekrar)
function yukleBantKontrol() {
  const kapali = sayi(localStorage.getItem('yukleBantKapali'));
  $('#yukle-bant').classList.toggle('gizli', uygulamaModu || Date.now() - kapali < 7 * 864e5);
}
yukleBantKontrol();
// Tek ekranda üyelik: form bilgileri hesap açılmadan önce saklanır, oturum açılınca üyelik otomatik tamamlanır
// (Google yönlendirmesinde sayfa yenilense bile kaybolmasın diye sessionStorage'da).
const BEKLEYEN = 'bekleyenKayit';
let otomatikKayit = false;
function kayitBilgisi({ adZorunlu }) {
  const ad = $('#f-ad').value.trim();
  if (adZorunlu && ad.length < 2) throw new Error('Adını yaz.');
  if (!$('#f-kvkk').checked) throw new Error('Devam etmek için Aydınlatma Metni onayı gerekli.');
  const gun = $('#f-gun').value, ay = $('#f-ay').value;
  return {
    ad, dogumGunu: gun && ay ? `${ay}-${gun}` : null, davetKodu: $('#f-davet').value.trim().toUpperCase() || null,
    kvkkOnay: true, pazarlamaIzni: $('#f-pazarlama').checked,
  };
}
$('#google-giris').onclick = async () => {
  $('#giris-hata').textContent = '';
  sessionStorage.removeItem(BEKLEYEN);
  if (girisModu === 'kayit') {
    try { sessionStorage.setItem(BEKLEYEN, JSON.stringify(kayitBilgisi({ adZorunlu: false }))); } catch (e) { $('#giris-hata').textContent = e.message; return; }
  }
  const saglayici = new GoogleAuthProvider();
  try {
    if (uygulamaModu) await signInWithRedirect(auth, saglayici);
    else await signInWithPopup(auth, saglayici);
  } catch (e) { sessionStorage.removeItem(BEKLEYEN); $('#giris-hata').textContent = authHata(e); }
};
getRedirectResult(auth).catch((e) => ($('#giris-hata').textContent = authHata(e)));

$('#email-giris').onclick = () => islem($('#email-giris'), async () => {
  $('#giris-hata').textContent = '';
  sessionStorage.removeItem(BEKLEYEN);
  try { await signInWithEmailAndPassword(auth, $('#g-email').value.trim(), $('#g-sifre').value); } catch (e) { $('#giris-hata').textContent = authHata(e); }
});
$('#email-kayit').onclick = () => islem($('#email-kayit'), async () => {
  $('#giris-hata').textContent = '';
  let bilgi;
  try { bilgi = kayitBilgisi({ adZorunlu: true }); } catch (e) { $('#giris-hata').textContent = e.message; return; }
  if (!$('#g-email').value.trim()) { $('#giris-hata').textContent = 'E-posta adresini yaz.'; return; }
  if ($('#g-sifre').value.length < 8) { $('#giris-hata').textContent = 'Şifre en az 8 karakter olmalı.'; return; }
  sessionStorage.setItem(BEKLEYEN, JSON.stringify(bilgi));
  try { await createUserWithEmailAndPassword(auth, $('#g-email').value.trim(), $('#g-sifre').value); } catch (e) { sessionStorage.removeItem(BEKLEYEN); $('#giris-hata').textContent = authHata(e); }
});
$('#f-kvkk-ac').onclick = (e) => kvkkAc(e);

// Oturum açıldı ama üyelik yok: formdan gelen bilgi varsa üyeliği hemen tamamla
async function bekleyenKaydiTamamla(k) {
  const ham = sessionStorage.getItem(BEKLEYEN);
  if (!ham) return false;
  sessionStorage.removeItem(BEKLEYEN);
  const bilgi = JSON.parse(ham);
  if (!bilgi.ad) bilgi.ad = k.displayName || '';
  goster(['#acilis']);
  otomatikKayit = true;
  try {
    await cagir('uyeOl', bilgi);
    sessionStorage.removeItem('davet');
    konfeti();
    toast('Bella Club\'a hoş geldin! 🍓', 'basari');
  } catch (e) {
    // Bir sorun olursa (ör. geçersiz davet kodu) eksik bilgiyi tamamlama ekranında düzeltebilsin
    $('#k-ad').value = bilgi.ad || '';
    $('#k-davet').value = bilgi.davetKodu || '';
    if (bilgi.dogumGunu) { $('#k-ay').value = bilgi.dogumGunu.slice(0, 2); $('#k-gun').value = bilgi.dogumGunu.slice(3); }
    $('#k-kvkk').checked = true;
    $('#k-pazarlama').checked = !!bilgi.pazarlamaIzni;
    $('#kayit-hata').textContent = e.message;
    goster(['#kayit-ekrani']);
  } finally {
    otomatikKayit = false;
  }
  return true;
}
$('#sifre-unuttum').onclick = async () => {
  const email = $('#g-email').value.trim();
  if (!email) { $('#giris-hata').textContent = 'Önce e-posta adresini yaz.'; return; }
  try { await sendPasswordResetEmail(auth, email); toast('Şifre sıfırlama bağlantısı e-postana gönderildi.', 'basari'); } catch (e) { $('#giris-hata').textContent = authHata(e); }
};

// Kayıt formu
(function kayitFormu() {
  const aylar = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  for (const [gunSec, aySec] of [['#k-gun', '#k-ay'], ['#f-gun', '#f-ay']]) {
    for (let i = 1; i <= 31; i++) $(gunSec).insertAdjacentHTML('beforeend', `<option value="${String(i).padStart(2, '0')}">${i}</option>`);
    aylar.forEach((a, i) => $(aySec).insertAdjacentHTML('beforeend', `<option value="${String(i + 1).padStart(2, '0')}">${a}</option>`));
  }
  $('#f-davet').value = sessionStorage.getItem('davet') || '';
})();

$('#kayit-tamamla').onclick = () => islem($('#kayit-tamamla'), async () => {
  $('#kayit-hata').textContent = '';
  const gun = $('#k-gun').value, ay = $('#k-ay').value;
  if (!$('#k-kvkk').checked) { $('#kayit-hata').textContent = 'Devam etmek için Aydınlatma Metni onayı gerekli.'; return; }
  try {
    await cagir('uyeOl', {
      ad: $('#k-ad').value, dogumGunu: gun && ay ? `${ay}-${gun}` : null, davetKodu: $('#k-davet').value.trim().toUpperCase() || null,
      kvkkOnay: true, pazarlamaIzni: $('#k-pazarlama').checked,
    });
    sessionStorage.removeItem('davet');
    konfeti();
  } catch (e) { $('#kayit-hata').textContent = e.message; }
});
$('#kayit-cikis').onclick = () => signOut(auth);

// ---------------- Oturum ----------------
function dinle(yol, fn, q) {
  const r = q ? q(ref(db, yol)) : ref(db, yol);
  D.dinleyiciler.push(onValue(r, (s) => fn(s.val()), () => {}));
}
function dinleyicileriKapat() {
  D.dinleyiciler.forEach((kapat) => kapat());
  D.dinleyiciler = [];
}

onAuthStateChanged(auth, (k) => {
  dinleyicileriKapat();
  D.kullanici = k;
  D.uye = null;
  D.girisYapildi = false;
  if (!k) { goster(['#giris-ekrani']); $('#form-gorunum').classList.add('gizli'); $('#karsilama-gorunum').classList.remove('gizli'); return; }
  const uid = k.uid;
  // Herkese açık katalog
  dinle('club/ayarlar', (v) => { D.ayarlar = v || {}; ciz(); });
  dinle('club/oduller', (v) => { D.oduller = v || {}; magazaCiz(); });
  dinle('club/kampanyalar', (v) => { D.kampanyalar = v || {}; kampanyalariCiz(); });
  // Üyeye özel
  dinle(`club/uyeler/${uid}`, (v) => {
    D.uye = v;
    if (!v) {
      if (sessionStorage.getItem(BEKLEYEN)) { bekleyenKaydiTamamla(k); return; }
      if (otomatikKayit) return; // üyelik tamamlanıyor
      goster(['#kayit-ekrani']);
      if (!$('#k-ad').value) $('#k-ad').value = k.displayName || '';
      if (!$('#k-davet').value) $('#k-davet').value = sessionStorage.getItem('davet') || '';
      return;
    }
    goster(['#uygulama', '#alt-nav']);
    if (!D.girisYapildi) { D.girisYapildi = true; gunlukGiris(); }
    ciz();
  });
  dinle(`club/bahceler/${uid}`, (v) => { D.bahce = v; bahceCiz(); anaCiz(); });
  // Günlük sayaçlar tek düğümde: { gunNo, kazanc, giris, sulama, oyun, cark, kutu }. Başka güne aitse bugün için boş sayılır.
  dinle(`club/gunluk/${uid}`, (v) => { D.gunluk = v && v.gunNo === gunNo(simdi()) ? { [bugun()]: v } : {}; bahceCiz(); oyunlariCiz(); });
  dinle(`club/kuponlar/${uid}`, (v) => { D.kuponlar = v || {}; kuponlariCiz(); anaCiz(); });
  dinle(`club/hareketler/${uid}`, (v) => { D.hareketler = v || {}; gecmisCiz(); }, (r) => query(r, limitToLast(60)));
  dinle(`club/bildirimler/${uid}`, (v) => { D.bildirimler = v || {}; bildirimNokta(); }, (r) => query(r, limitToLast(40)));
});

async function gunlukGiris() {
  try {
    const r = await cagir('gunlukGiris');
    if (r.yeniGun && (r.oyunPuani || r.tohum)) {
      const parca = [r.oyunPuani ? `+${r.oyunPuani} oyun puanı` : '', r.tohum ? `+${r.tohum} tohum` : ''].filter(Boolean).join(', ');
      toast(`Günlük giriş ödülü: ${parca} 🍓`, 'basari');
    }
    if (r.dogumGunu) { konfeti(40); toast('İyi ki doğdun! 🎂 Doğum günü hediyen Kuponlarım\'da.', 'basari'); }
  } catch (_) { /* sessiz */ }
}

// ---------------- Ayar yardımcıları ----------------
const A = () => D.ayarlar || {};
function seviyeler() {
  return Object.entries(A().seviyeler || {}).map(([id, s]) => ({ id, ...s, minPuan: sayi(s.minPuan) })).sort((a, b) => a.minPuan - b.minPuan);
}
function seviyeId() {
  return seviyeHesapla(D.uye?.toplamKazanilanAlisveris, A().seviyeler)?.id || 'pink';
}
function seviyeBilgi() {
  const liste = seviyeler();
  const mevcut = liste.find((s) => s.id === seviyeId()) || liste[0] || { id: 'pink', isim: 'Bella Pink', minPuan: 0 };
  const sonraki = liste.find((s) => s.minPuan > sayi(D.uye?.toplamKazanilanAlisveris));
  return { mevcut, sonraki };
}
function kampanyaGecerli(k) {
  if (!k || k.aktif === false) return false;
  const b = bugun();
  if (k.baslangic && b < k.baslangic) return false;
  if (k.bitis && b > k.bitis) return false;
  const sev = k.seviyeler ? Object.keys(k.seviyeler).filter((x) => k.seviyeler[x]) : [];
  if (sev.length && !sev.includes(seviyeId())) return false;
  if (k.gunler) {
    const gunler = Object.keys(k.gunler).filter((x) => k.gunler[x]).map(Number);
    const hg = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Istanbul' })).getDay();
    if (gunler.length && !gunler.includes(hg)) return false;
  }
  return true;
}

// ---------------- Çizim ----------------
function ciz() {
  if (!D.uye) return;
  anaCiz();
  kampanyalariCiz();
  bahceCiz();
  oyunlariCiz();
  magazaCiz();
  profilCiz();
}

function anaCiz() {
  const u = D.uye;
  if (!u) return;
  const saat = +new Date().toLocaleString('en-US', { timeZone: 'Europe/Istanbul', hour: 'numeric', hour12: false });
  $('#selam').textContent = saat < 6 ? 'İyi geceler' : saat < 12 ? 'Günaydın' : saat < 18 ? 'İyi günler' : 'İyi akşamlar';
  $('#uye-ad').textContent = (u.ad || '').split(' ')[0] + ' 🍓';
  const { mevcut, sonraki } = seviyeBilgi();
  const r = $('#seviye-rozet');
  r.textContent = '✦ ' + (mevcut.isim || 'Bella Pink');
  r.className = 'seviye-rozet ' + (mevcut.id || '');
  $('#b-alisveris').innerHTML = `${bicim(u.alisverisPuani)}<small>puan</small>`;
  $('#b-oyun').innerHTML = `${bicim(u.oyunPuani)}<small>puan</small>`;
  const aktifKupon = Object.values(D.kuponlar).filter((k) => k.durum === 'aktif' && k.sonKullanma > Date.now()).length;
  $('#h-kupon').textContent = `${aktifKupon} aktif`;

  const p = D.bahce?.parseller || {};
  const olgun = Object.values(p).filter((x) => parselDurumu(x).olgun).length;
  const ekili = Object.values(p).filter((x) => x.durum === 'ekili').length;
  $('#tarla-ozet').textContent = olgun ? `${olgun} parselde hasat zamanı! 🍓` : ekili ? `${ekili} bitkin büyüyor · ${bicim(u.tohum)} tohum` : `${bicim(u.tohum)} tohumun var, hemen ek!`;

  const toplam = sayi(u.toplamKazanilanAlisveris);
  const oran = sonraki ? Math.min(100, ((toplam - mevcut.minPuan) / Math.max(1, sonraki.minPuan - mevcut.minPuan)) * 100) : 100;
  $('#seviye-kart').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
      <strong style="font-family:var(--baslik);font-size:21px">${g(mevcut.isim)}</strong>
      <span class="puan-etiket">${sayi(mevcut.puanCarpani, 1) > 1 ? '×' + sayi(mevcut.puanCarpani) + ' puan' : ''}</span>
    </div>
    <div class="ilerleme altin"><i style="width:${oran}%"></i></div>
    <div class="alt-yazi" style="margin-top:8px">${sonraki ? `${g(sonraki.isim)} seviyesine <b>${bicim(sonraki.minPuan - toplam)}</b> alışveriş puanı kaldı.` : 'En yüksek seviyedesin, teşekkürler! 💎'}</div>`;
}

const KAMPANYA_EMO = { kupon: '🎟️', sayac: '🧇', bilgi: '✨' };
function kampanyaKarti(id, k, i) {
  const sinif = ['vurgu', 'mint', ''][i % 3];
  let alt = '';
  if (k.tur === 'kupon') {
    alt = `<button class="btn kucuk" data-kampanya-kupon="${g(id)}">Kuponu al</button>`;
  } else if (k.tur === 'sayac') {
    const mevcut = sayi(D.uye?.sayaclar?.[id]);
    const gereken = Math.max(1, sayi(k.gerekenAdet, 1));
    alt = `<div class="ilerleme"><i style="width:${(mevcut / gereken) * 100}%"></i></div><div class="alt-yazi" style="margin-top:6px;font-weight:600">${mevcut} / ${gereken}</div>`;
  }
  const bitis = k.bitis ? `<div class="alt-yazi" style="font-size:11.5px;margin-top:6px">Son gün: ${tarih(k.bitis + 'T12:00:00')}</div>` : '';
  return `<div class="kampanya ${sinif}">
    <span class="emo-arka">${g(k.emoji || KAMPANYA_EMO[k.tur] || '🍓')}</span>
    <div class="tur">${g(k.etiket || (k.tur === 'sayac' ? 'Sadakat kartı' : k.tur === 'kupon' ? 'Kupon' : 'Fırsat'))}</div>
    <h3>${g(k.baslik)}</h3>
    <p>${g(k.aciklama || '')}</p>
    ${alt}${bitis}
  </div>`;
}

function kampanyalariCiz() {
  if (!D.uye) return;
  const liste = Object.entries(D.kampanyalar).filter(([, k]) => kampanyaGecerli(k)).sort((a, b) => sayi(a[1].sira, 99) - sayi(b[1].sira, 99));
  const vitrin = liste.filter(([, k]) => k.vitrin);
  const digerleri = liste.filter(([, k]) => !k.vitrin);
  $('#vitrin').innerHTML = (vitrin.length ? vitrin : liste.slice(0, 1)).map(([id, k], i) => kampanyaKarti(id, k, i)).join('') ||
    `<div class="kampanya" style="flex-basis:100%"><div class="bos-durum"><span class="emo">🌸</span>Yakında yeni kampanyalar burada!</div></div>`;
  const kalan = vitrin.length ? digerleri : liste.slice(1);
  $('#kampanya-liste').innerHTML = kalan.length
    ? `<div class="serit">${kalan.map(([id, k], i) => kampanyaKarti(id, k, i + 1)).join('')}</div>`
    : '<div class="alt-yazi">Şu an başka kampanya yok.</div>';
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-kampanya-kupon]');
  if (!b) return;
  islem(b, async () => {
    const r = await cagir('kampanyaKuponAl', { kampanyaId: b.dataset.kampanyaKupon });
    konfeti();
    kuponGoster(r.kupon);
  });
});

// ---------------- Bahçe ----------------
function parselDurumu(p) {
  const b = A().bahce || {};
  if (!p || p.durum !== 'ekili') return { asama: 'bos', ilerleme: 0, olgun: false, sulanabilir: false };
  const sure = Math.max(1 / 60, sayi(b.buyumeSuresiSaat, 24)) * 3600e3;
  const gereken = Math.max(0, sayi(b.gerekenSulama, 3));
  const zamanOrani = Math.min(1, (Date.now() - sayi(p.ekim)) / sure);
  const suOrani = gereken === 0 ? 1 : Math.min(1, sayi(p.sulama) / gereken);
  const ilerleme = Math.min(zamanOrani, suOrani);
  const olgun = zamanOrani >= 1 && suOrani >= 1;
  const aralik = Math.max(0, sayi(b.sulamaAraligiSaat, 4)) * 3600e3;
  const sonrakiSulama = sayi(p.sonSulama) + aralik;
  const sulanabilir = !olgun && sayi(p.sulama) < gereken && Date.now() >= sonrakiSulama;
  let asama = 'tohum';
  if (olgun) asama = 'olgun'; else if (ilerleme >= 0.66) asama = 'cicek'; else if (ilerleme >= 0.33) asama = 'filiz';
  return { asama, ilerleme, olgun, sulanabilir, sonrakiSulama, zamanOrani, suOrani, kalanMs: Math.max(0, sayi(p.ekim) + sure - Date.now()) };
}

function bitkiSvg(asama) {
  const yaprak = (x, y, r, s = 1) => `<path d="M${x} ${y} q${-14 * s} ${-6} ${-18 * s} ${-20} q${14 * s} ${2} ${18 * s} ${20}z" fill="#5fae7a" transform="rotate(${r} ${x} ${y})"/>`;
  const cilek = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 -8 C10 -8 13 2 8 10 C5 15 2 18 0 18 C-2 18 -5 15 -8 10 C-13 2 -10 -8 0 -8z" fill="#e0405f"/><path d="M-6 -9 L0 -5 L6 -9 L3 -12 L0 -9 L-3 -12z" fill="#4c9a64"/><g fill="#ffe6a8"><circle cx="-3" cy="0" r=".9"/><circle cx="3" cy="1" r=".9"/><circle cx="0" cy="6" r=".9"/><circle cx="-4" cy="8" r=".8"/><circle cx="4" cy="8" r=".8"/></g></g>`;
  switch (asama) {
    case 'bos':
      return `<svg viewBox="0 0 100 100"><g opacity=".5"><circle cx="50" cy="78" r="2" fill="#7a5038"/><circle cx="42" cy="80" r="1.5" fill="#7a5038"/><circle cx="58" cy="79" r="1.5" fill="#7a5038"/></g><text x="50" y="60" text-anchor="middle" font-size="22" opacity=".55">＋</text></svg>`;
    case 'tohum':
      return `<svg viewBox="0 0 100 100"><ellipse cx="50" cy="78" rx="10" ry="4" fill="#7a5038"/><path d="M50 76 q-1 -8 3 -12" stroke="#5fae7a" stroke-width="3" fill="none" stroke-linecap="round"/><ellipse cx="55" cy="63" rx="5" ry="3" fill="#7cc792" transform="rotate(-30 55 63)"/></svg>`;
    case 'filiz':
      return `<svg viewBox="0 0 100 100"><path d="M50 80 V52" stroke="#4c9a64" stroke-width="3.5" stroke-linecap="round"/>${yaprak(50, 66, -20)}${yaprak(50, 60, 20, -1)}${yaprak(50, 54, -10)}</svg>`;
    case 'cicek':
      return `<svg viewBox="0 0 100 100"><path d="M50 80 V44" stroke="#4c9a64" stroke-width="3.5" stroke-linecap="round"/><path d="M50 62 q14 -4 18 -16" stroke="#4c9a64" stroke-width="2.5" fill="none"/><path d="M50 58 q-14 -4 -18 -16" stroke="#4c9a64" stroke-width="2.5" fill="none"/>${yaprak(50, 72, -25)}${yaprak(50, 70, 25, -1)}${[[50, 40], [68, 44], [32, 44]].map(([x, y]) => `<g transform="translate(${x} ${y})">${[0, 72, 144, 216, 288].map((a) => `<circle r="4.2" cx="0" cy="-4.5" fill="#fff" transform="rotate(${a})"/>`).join('')}<circle r="3" fill="#f4c542"/></g>`).join('')}</svg>`;
    case 'olgun':
      return `<svg viewBox="0 0 100 100"><path d="M50 80 V46" stroke="#4c9a64" stroke-width="3.5" stroke-linecap="round"/><path d="M50 60 q16 -2 20 -12" stroke="#4c9a64" stroke-width="2.5" fill="none"/><path d="M50 56 q-16 -2 -20 -12" stroke="#4c9a64" stroke-width="2.5" fill="none"/>${yaprak(50, 74, -25)}${yaprak(50, 72, 25, -1)}${yaprak(50, 50, 0)}${cilek(70, 54, 1.05)}${cilek(30, 50, 1)}${cilek(52, 38, .95)}</svg>`;
    default: return '';
  }
}

const ASAMA_ADI = { bos: 'Boş', tohum: 'Tohum', filiz: 'Filiz', cicek: 'Çiçek açtı', olgun: 'Hasat zamanı!' };

function sureYazi(ms) {
  const dk = Math.ceil(ms / 60000);
  if (dk < 60) return `${dk} dk`;
  const s = Math.floor(dk / 60);
  return `${s} sa ${dk % 60} dk`;
}

function bahceCiz() {
  if (!D.uye || !$('#parseller')) return;
  const b = A().bahce || {};
  $('#sezon-adi').textContent = b.sezonAdi || 'Bella Garden';
  $('#tarla').className = 'tarla ' + (b.tema && b.tema !== 'bahar' ? b.tema : '');
  $('#env-tohum').textContent = bicim(D.uye.tohum);
  const kullanilan = sayi(D.gunluk?.[bugun()]?.sulama);
  $('#env-su').textContent = Math.max(0, sayi(b.gunlukSulamaHakki, 6) - kullanilan);
  $('#env-hasat').textContent = bicim(D.uye.hasatSayisi);
  $('#tohum-al').textContent = `+ Tohum (${bicim(b.tohumFiyatiOyunPuani || 0)} puan)`;
  $('#tohum-al').classList.toggle('gizli', !(sayi(b.tohumFiyatiOyunPuani) > 0));

  const p = D.bahce?.parseller || {};
  const adet = sayi(b.parselSayisi, 6);
  let html = '';
  for (let i = 0; i < adet; i++) {
    const id = 'p' + i;
    const d = parselDurumu(p[id]);
    const etiket = d.asama === 'bos' ? 'Ekmek için dokun' : d.olgun ? 'Hasat et!' : d.sulanabilir ? '💧 Su istiyor' : ASAMA_ADI[d.asama];
    html += `<button class="parsel ${d.olgun ? 'olgun' : ''} ${D.seciliParsel === id ? 'secili' : ''}" data-parsel="${id}" aria-label="Parsel ${i + 1}: ${ASAMA_ADI[d.asama]}">
      ${d.asama !== 'bos' && !d.olgun ? `<span class="pb"><i style="width:${Math.round(d.ilerleme * 100)}%"></i></span>` : ''}
      ${bitkiSvg(d.asama)}<span class="durum-yazi">${etiket}</span></button>`;
  }
  $('#parseller').innerHTML = html;
  parselPaneliCiz();
  const aralikMetni = sayi(b.sulamaAraligiSaat, 4) > 0 ? ` (her sulama arasında en az ${sureMetni(sayi(b.sulamaAraligiSaat, 4))})` : '';
  $('#bahce-kurallar').innerHTML = `<b>Nasıl oynanır?</b> Tohumu ek, bitkini <b>${sayi(b.gerekenSulama, 3)} kez</b> sula${aralikMetni}.
    Yaklaşık <b>${sureMetni(Math.max(1 / 60, sayi(b.buyumeSuresiSaat, 24)))}</b> sonra çileklerin olgunlaşır; her hasat <b>${sayi(b.hasatPuani, 60)} oyun puanı</b>.
    Her alışverişinde <b>${sayi(b.alisverisBasinaTohum, 1)} tohum</b> kazanırsın. Günlük sulama hakkın: ${sayi(b.gunlukSulamaHakki, 6)}.`;
}

function parselPaneliCiz() {
  const panel = $('#parsel-panel');
  const id = D.seciliParsel;
  if (!id) { panel.innerHTML = '<div class="alt-yazi">Bir parsele dokun: boşsa tohum ek, ekiliyse sula, olgunlaşınca hasat et!</div>'; return; }
  const p = D.bahce?.parseller?.[id];
  const d = parselDurumu(p);
  const no = Number(id.slice(1)) + 1;
  const gereken = sayi(A().bahce?.gerekenSulama, 3);
  let bilgi = '', eylem = '';
  if (d.asama === 'bos') {
    bilgi = sayi(D.uye.tohum) > 0 ? 'Bu parsel boş. Bir tohum ekelim mi?' : 'Tohumun kalmadı. Alışveriş yaparak, çarktan ya da oyun puanıyla tohum kazanabilirsin.';
    eylem = `<button class="btn mint" data-bahce="ek" ${sayi(D.uye.tohum) > 0 ? '' : 'disabled'}>🌰 Tohum ek</button>`;
  } else if (d.olgun) {
    bilgi = 'Çileklerin kıpkırmızı ve hazır! 🍓';
    eylem = `<button class="btn" data-bahce="hasat">🧺 Hasat et (+${sayi(A().bahce?.hasatPuani, 60)})</button>`;
  } else {
    const suYazi = `${sayi(p.sulama)}/${gereken} sulama`;
    const zaman = d.zamanOrani < 1 ? ` · olgunlaşmaya ~${sureYazi(d.kalanMs)}` : '';
    const sonraki = !d.sulanabilir && sayi(p.sulama) < gereken ? ` · sonraki sulama ${sureYazi(d.sonrakiSulama - Date.now())} sonra` : '';
    bilgi = `${ASAMA_ADI[d.asama]} · ${suYazi}${zaman}${sonraki}`;
    eylem = `<button class="btn mint" data-bahce="sula" ${d.sulanabilir ? '' : 'disabled'}>💧 Sula</button>`;
  }
  panel.innerHTML = `<strong style="font-family:var(--baslik);font-size:20px">Parsel ${no}</strong><div class="alt-yazi" style="margin-top:4px">${bilgi}</div><div class="eylemler">${eylem}</div>`;
}

document.addEventListener('click', (e) => {
  const p = e.target.closest('[data-parsel]');
  if (p) {
    D.seciliParsel = p.dataset.parsel;
    const d = parselDurumu(D.bahce?.parseller?.[D.seciliParsel]);
    // Tek dokunuşla en olası eylem
    if (d.olgun) bahceEylem('hasat', p);
    else if (d.asama === 'bos' && sayi(D.uye?.tohum) > 0) bahceEylem('ek', p);
    else if (d.sulanabilir) bahceEylem('sula', p);
    bahceCiz();
    return;
  }
  const b = e.target.closest('[data-bahce]');
  if (b) bahceEylem(b.dataset.bahce, document.querySelector(`[data-parsel="${D.seciliParsel}"]`), b);
});

async function bahceEylem(tur, parselEl, btn) {
  const fn = { ek: 'bahceEk', sula: 'bahceSula', hasat: 'bahceHasat' }[tur];
  const r = parselEl?.getBoundingClientRect();
  await islem(btn, async () => {
    const sonuc = await cagir(fn, { parsel: D.seciliParsel });
    if (tur === 'sula' && r) {
      for (let i = 0; i < 3; i++) {
        const d = document.createElement('div');
        d.className = 'damla'; d.textContent = '💧';
        d.style.left = r.left + r.width * (0.3 + i * 0.2) + 'px'; d.style.top = r.top + r.height * 0.2 + 'px'; d.style.position = 'fixed';
        d.style.animationDelay = i * 0.12 + 's';
        document.body.appendChild(d); setTimeout(() => d.remove(), 1300);
      }
      toast(`Sulandı! Bugün ${sonuc.kalanHak} sulama hakkın kaldı.`, 'basari');
    } else if (tur === 'hasat') {
      konfeti(24);
      ucanPuan(`+${sonuc.puan}`, r ? r.left + r.width / 2 : undefined, r ? r.top : undefined);
      toast(sonuc.puan > 0 ? `Harika hasat! +${sonuc.puan} oyun puanı 🍓` : 'Hasat edildi! Bugünkü puan sınırına ulaştın, yarın yine kazanırsın 🍓', 'basari');
    } else if (tur === 'ek') {
      toast('Tohum ekildi 🌱 Sulamayı unutma!', 'basari');
    }
  });
}

$('#tohum-al').onclick = () => {
  const fiyat = sayi(A().bahce?.tohumFiyatiOyunPuani);
  const govde = modalAc('Tohum al', `
    <p class="alt-yazi">Her tohum <b>${bicim(fiyat)} oyun puanı</b>. Oyun puanın: <b>${bicim(D.uye.oyunPuani)}</b></p>
    <div class="ikili" style="margin:14px 0">
      ${[1, 3, 5, 10].map((n) => `<button class="btn ikincil" data-tohum-adet="${n}" ${n * fiyat > sayi(D.uye.oyunPuani) ? 'disabled' : ''}>${n} tohum · ${bicim(n * fiyat)}</button>`).join('')}
    </div>`);
  govde.onclick = (e) => {
    const b = e.target.closest('[data-tohum-adet]');
    if (!b) return;
    islem(b, async () => {
      await cagir('tohumSatinAl', { adet: Number(b.dataset.tohumAdet) });
      modalKapat();
      toast(`${b.dataset.tohumAdet} tohum çantanda 🌰`, 'basari');
    });
  };
};

setInterval(() => { if ($('#ekran-bahce').classList.contains('aktif')) bahceCiz(); }, 30000);

// ---------------- Mini oyunlar ----------------
const OYUN_TANIM = {
  cark: { emo: '🎡', alt: 'Günde 1 çevirme hakkı', genis: true },
  kutu: { emo: '🎁', alt: 'Her gün yeni sürpriz' },
  hafiza: { emo: '🧇', alt: 'Eşleri bul' },
  toplama: { emo: '🧺', alt: '30 saniye, kaç çilek?' },
  eslestirme: { emo: '🍓', alt: 'Hızlı ol, doğruyu seç' },
};

function oyunlariCiz() {
  if (!D.uye || !D.ayarlar) return;
  const o = A().oyunlar || {};
  const bg = D.gunluk?.[bugun()] || {};
  const toplam = sayi(bg.oyun?.toplam);
  $('#oyun-limit-yazi').textContent = `Bugün oyunlardan ${bicim(toplam)} / ${bicim(o.gunlukToplamLimit || 0)} puan kazandın. Çark ve kutu bu limite dahil değil.${sayi(bg.kazanc) >= sayi(o.gunlukKazancTavani, 800) ? ' Bugünkü toplam puan sınırına ulaştın, yarın yine kazanırsın!' : ''}`;
  $('#oyun-grid').innerHTML = Object.entries(OYUN_TANIM).filter(([id]) => o[id]?.aktif !== false && o[id]).map(([id, t]) => {
    const kullanildi = (id === 'cark' || id === 'kutu') && bg[id];
    const alt = kullanildi ? 'Yarın tekrar gel ✓' : (['hafiza', 'toplama', 'eslestirme'].includes(id) ? `Bugün ${bicim(sayi(bg.oyun?.[id]))}/${bicim(o[id].gunlukLimit)} puan` : t.alt);
    return `<button class="oyun-kart ${t.genis ? 'genis' : ''} ${kullanildi ? 'kullanildi' : ''}" data-oyun="${id}">
      <span class="emo">${t.emo}</span><div><strong>${g(o[id].isim)}</strong><span>${alt}</span></div></button>`;
  }).join('') || '<div class="bos-durum" style="grid-column:1/-1"><span class="emo">🎮</span>Oyunlar yakında açılacak.</div>';
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-oyun]');
  if (!b) return;
  const id = b.dataset.oyun;
  ({ cark: carkAc, kutu: kutuAc, hafiza: () => skorluOyun('hafiza'), toplama: () => skorluOyun('toplama'), eslestirme: () => skorluOyun('eslestirme') })[id]?.();
});

// Şans çarkı
function carkAc() {
  const c = A().oyunlar?.cark;
  const dilimler = Object.entries(c?.dilimler || {}).filter(([, d]) => sayi(d.agirlik) > 0);
  if (!dilimler.length) { toast('Çark henüz ayarlanmadı.'); return; }
  const n = dilimler.length, aci = 360 / n;
  const renkler = ['#f7dfe4', '#cfeadd', '#f3e7d8', '#efc3cd', '#e9d3a1', '#bfe3d0'];
  const dilimSvg = dilimler.map(([, d], i) => {
    const a0 = ((i * aci - 90) * Math.PI) / 180, a1 = (((i + 1) * aci - 90) * Math.PI) / 180;
    const x0 = 100 + 96 * Math.cos(a0), y0 = 100 + 96 * Math.sin(a0), x1 = 100 + 96 * Math.cos(a1), y1 = 100 + 96 * Math.sin(a1);
    const orta = i * aci + aci / 2;
    return `<path d="M100 100 L${x0} ${y0} A96 96 0 ${aci > 180 ? 1 : 0} 1 ${x1} ${y1}z" fill="${renkler[i % renkler.length]}" stroke="#fff" stroke-width="2"/>
      <text x="100" y="30" transform="rotate(${orta} 100 100)" text-anchor="middle" font-size="11" font-weight="700" fill="#3f2630" font-family="DM Sans">${g(d.etiket)}</text>`;
  }).join('');
  const kullanildi = D.gunluk?.[bugun()]?.cark;
  const govde = modalAc(c.isim || 'Şans Çarkı', `
    <div class="kurallar"><b>Kural:</b> Her gün 1 kez çevirebilirsin. Çıkan oyun puanı veya tohum anında hesabına eklenir.</div>
    <div class="cark-kap"><div class="cark-ok"></div><svg viewBox="0 0 200 200" id="cark-svg">${dilimSvg}<circle cx="100" cy="100" r="14" fill="#fff" stroke="#c9a45c" stroke-width="3"/><text x="100" y="105" text-anchor="middle" font-size="13">🍓</text></svg></div>
    <div id="cark-sonuc"></div>
    <button class="btn tam" id="cark-cevir" ${kullanildi ? 'disabled' : ''}>${kullanildi ? 'Bugünkü hakkını kullandın' : 'Çevir!'}</button>`);
  govde.querySelector('#cark-cevir').onclick = (ev) => islem(ev.currentTarget, async () => {
    const r = await cagir('carkCevir');
    const idx = dilimler.findIndex(([id]) => id === r.id);
    const hedef = 360 * 6 + (360 - (idx * aci + aci / 2));
    govde.querySelector('#cark-svg').style.transform = `rotate(${hedef}deg)`;
    ev.currentTarget.disabled = true;
    setTimeout(() => {
      govde.querySelector('#cark-sonuc').innerHTML = sonucHtml(r.tur === 'bos' ? '🍀' : r.tur === 'tohum' ? '🌰' : '✨', r.tur === 'bos' ? 'Bu sefer olmadı' : r.etiket, r.tur === 'bos' ? 'Yarın şansını tekrar dene!' : 'Hesabına eklendi.');
      if (r.tur !== 'bos') konfeti(20);
      ev.currentTarget.textContent = 'Yarın tekrar gel';
    }, 4300);
  });
}

function sonucHtml(emo, baslik, alt) {
  return `<div class="sonuc"><div class="buyuk-emo">${emo}</div><h4>${g(baslik)}</h4><p>${g(alt)}</p></div>`;
}

// Sürpriz kutu
function kutuAc() {
  const k = A().oyunlar?.kutu;
  const kullanildi = D.gunluk?.[bugun()]?.kutu;
  const govde = modalAc(k?.isim || 'Sürpriz Kutu', `
    <div class="kurallar"><b>Kural:</b> Her gün bir kutu açabilirsin. İçinden oyun puanı ya da tohum çıkar.</div>
    <div class="kutu ${kullanildi ? '' : 'sallaniyor'}" id="kutu">${kullanildi ? '📭' : '🎁'}</div>
    <div id="kutu-sonuc">${kullanildi ? sonucHtml('⏳', 'Bugünkü kutunu açtın', 'Yarın yeni bir sürpriz seni bekliyor.') : '<p class="alt-yazi" style="text-align:center">Açmak için kutuya dokun!</p>'}</div>`);
  if (kullanildi) return;
  let acildi = false;
  govde.querySelector('#kutu').onclick = async (ev) => {
    if (acildi) return;
    acildi = true;
    try {
      const r = await cagir('kutuAc');
      ev.target.classList.remove('sallaniyor');
      ev.target.textContent = '🎉';
      govde.querySelector('#kutu-sonuc').innerHTML = sonucHtml(r.tur === 'tohum' ? '🌰' : '✨', r.etiket, 'Hesabına eklendi!');
      konfeti(26);
    } catch (e) { acildi = false; toast(e.message, 'hata'); }
  };
}

// Skorlu oyunlar: başlangıç ekranı → oyun → sonuç
const OYUN_KURAL = {
  hafiza: 'Kartları çevir, aynı tatlıları eşleştir. <b>Ne kadar az hamlede</b> bitirirsen o kadar çok puan!',
  toplama: 'Sepeti parmağınla kaydır. 🍓 <b>+2</b>, altın 🌟 <b>+5</b>, taş 🪨 <b>-3</b>. Süre 30 saniye.',
  eslestirme: 'Üstte gösterilen tatlının <b>aynısına</b> dokun. Doğru <b>+6</b>, yanlış <b>-4</b>. Süre 30 saniye.',
};

function skorluOyun(id) {
  const o = A().oyunlar?.[id];
  const bg = D.gunluk?.[bugun()]?.oyun || {};
  const kalan = Math.max(0, Math.min(sayi(o.gunlukLimit) - sayi(bg[id]), sayi(A().oyunlar?.gunlukToplamLimit) - sayi(bg.toplam)));
  const govde = modalAc(o.isim, `
    <div class="kurallar">${OYUN_KURAL[id]}<br><br>Oyun başına en fazla <b>${bicim(o.oyunBasiMax)}</b> puan. Bugün bu oyundan kazanabileceğin: <b>${bicim(kalan)}</b> puan.</div>
    <div id="oyun-alan" style="text-align:center;font-size:72px;margin:20px 0">${OYUN_TANIM[id].emo}</div>
    <button class="btn tam" id="oyun-basla">Başla</button>`, { kapaninca: () => { oyunTemizle?.(); oyunTemizle = null; } });
  govde.querySelector('#oyun-basla').onclick = (ev) => islem(ev.currentTarget, async () => {
    const { oturumId } = await cagir('oyunBaslat', { oyun: id });
    ev.currentTarget.remove();
    const bitir = async (skor) => {
      const alan = govde.querySelector('#oyun-alan');
      if (!alan) return;
      alan.innerHTML = '<div class="alt-yazi">Skor gönderiliyor…</div>';
      try {
        const r = await cagir('oyunBitir', { oturumId, skor });
        alan.innerHTML = sonucHtml(r.kazanilan > 0 ? '🏆' : '🍓', `Skor: ${skor}`, r.kazanilan > 0 ? `+${r.kazanilan} oyun puanı kazandın!` : (r.mesaj || 'Bu sefer puan çıkmadı.'))
          + `<button class="btn tam" id="tekrar">Tekrar oyna</button>`;
        if (r.kazanilan > 0) konfeti(18);
        alan.querySelector('#tekrar').onclick = () => skorluOyun(id);
      } catch (e) { alan.innerHTML = sonucHtml('😕', 'Skor kaydedilemedi', e.message); }
    };
    const alan = govde.querySelector('#oyun-alan');
    alan.style.fontSize = '';
    alan.style.margin = '0';
    ({ hafiza: hafizaOyunu, toplama: toplamaOyunu, eslestirme: eslestirmeOyunu })[id](alan, bitir);
  });
}

let oyunTemizle = null;

function karistir(dizi) {
  for (let i = dizi.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [dizi[i], dizi[j]] = [dizi[j], dizi[i]]; }
  return dizi;
}

function hafizaOyunu(alan, bitir) {
  const simgeler = ['🧇', '🍓', '🍪', '🥐', '🍫', '🍨'];
  const kartlar = karistir([...simgeler, ...simgeler]);
  let acik = [], bulunan = 0, hamle = 0, kilit = false;
  alan.innerHTML = `<div class="oyun-bilgi"><span>Hamle <b id="hm">0</b></span><span>Bulunan <b id="bl">0</b>/6</span></div><div class="hafiza-grid">${kartlar.map((s, i) => `<button class="kartcik" data-i="${i}"><span class="yuz arka"></span><span class="yuz on">${s}</span></button>`).join('')}</div>`;
  alan.querySelector('.hafiza-grid').onclick = (e) => {
    const k = e.target.closest('.kartcik');
    if (!k || kilit || k.classList.contains('acik') || k.classList.contains('bulundu')) return;
    k.classList.add('acik');
    acik.push(k);
    if (acik.length < 2) return;
    hamle++;
    alan.querySelector('#hm').textContent = hamle;
    const [a, b] = acik;
    acik = [];
    if (kartlar[a.dataset.i] === kartlar[b.dataset.i]) {
      a.classList.add('bulundu'); b.classList.add('bulundu');
      bulunan++;
      alan.querySelector('#bl').textContent = bulunan;
      if (bulunan === 6) setTimeout(() => bitir(Math.max(10, 100 - Math.max(0, hamle - 6) * 6)), 600);
    } else {
      kilit = true;
      setTimeout(() => { a.classList.remove('acik'); b.classList.remove('acik'); kilit = false; }, 750);
    }
  };
}

function eslestirmeOyunu(alan, bitir) {
  const simgeler = ['🧇', '🍓', '🍪', '🥐', '🍫', '🍨', '🍰', '☕'];
  let skor = 0, kalan = 30, hedef, aktif = true;
  alan.innerHTML = `<div class="oyun-bilgi"><span>Süre <b id="sr">30</b></span><span>Skor <b id="sk">0</b></span></div><div class="esles-hedef">Bunu bul:<span id="hd"></span></div><div class="esles-grid" id="eg"></div>`;
  const yeniTur = () => {
    hedef = simgeler[Math.floor(Math.random() * simgeler.length)];
    const hedefSayisi = 3 + Math.floor(Math.random() * 3);
    const digerleri = simgeler.filter((s) => s !== hedef);
    const hucreler = karistir([...Array(hedefSayisi).fill(hedef), ...Array.from({ length: 16 - hedefSayisi }, () => digerleri[Math.floor(Math.random() * digerleri.length)])]);
    alan.querySelector('#hd').textContent = hedef;
    alan.querySelector('#eg').innerHTML = hucreler.map((s) => `<button data-s="${s}">${s}</button>`).join('');
  };
  alan.querySelector('#eg').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || !aktif || b.disabled) return;
    b.disabled = true;
    if (b.dataset.s === hedef) {
      skor += 6; b.classList.add('dogru');
      if (![...alan.querySelectorAll('#eg button')].some((x) => x.dataset.s === hedef && !x.disabled)) setTimeout(yeniTur, 200);
    } else { skor = Math.max(0, skor - 4); b.classList.add('yanlis'); }
    alan.querySelector('#sk').textContent = skor;
  };
  yeniTur();
  const zaman = setInterval(() => {
    kalan--;
    const sr = alan.querySelector('#sr');
    if (sr) sr.textContent = kalan;
    if (kalan <= 0) { clearInterval(zaman); aktif = false; bitir(Math.min(100, skor)); }
  }, 1000);
  oyunTemizle = () => clearInterval(zaman);
}

function toplamaOyunu(alan, bitir) {
  alan.innerHTML = `<div class="oyun-bilgi"><span>Süre <b id="sr">30</b></span><span>Skor <b id="sk">0</b></span></div><div class="toplama-alan"><canvas></canvas></div>`;
  const kap = alan.querySelector('.toplama-alan');
  const cv = kap.querySelector('canvas');
  const ctx = cv.getContext('2d');
  const dpr = devicePixelRatio || 1;
  const W = kap.clientWidth, H = kap.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr; ctx.scale(dpr, dpr);
  let sepetX = W / 2, skor = 0, nesneler = [], bitti = false, son = performance.now(), uretim = 0;
  const bas = performance.now();
  const sepetG = Math.min(90, W * 0.26);
  const tasi = (e) => { const r = cv.getBoundingClientRect(); sepetX = Math.max(sepetG / 2, Math.min(W - sepetG / 2, (e.touches ? e.touches[0].clientX : e.clientX) - r.left)); };
  cv.addEventListener('pointermove', tasi);
  cv.addEventListener('pointerdown', tasi);
  cv.addEventListener('touchmove', (e) => { e.preventDefault(); tasi(e); }, { passive: false });
  let kare;
  const dongu = (t) => {
    const dt = Math.min(50, t - son); son = t;
    const gecen = (t - bas) / 1000;
    const kalan = Math.max(0, 30 - gecen);
    const sr = alan.querySelector('#sr');
    if (sr) sr.textContent = Math.ceil(kalan);
    uretim += dt;
    const aralik = Math.max(260, 650 - gecen * 12);
    if (uretim > aralik) {
      uretim = 0;
      const r = Math.random();
      nesneler.push({ x: 20 + Math.random() * (W - 40), y: -20, v: 0.14 + Math.random() * 0.08 + gecen * 0.006, tur: r < 0.12 ? 'altin' : r < 0.3 ? 'tas' : 'cilek' });
    }
    ctx.clearRect(0, 0, W, H);
    ctx.font = '28px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const sepetY = H - 34;
    nesneler = nesneler.filter((n) => {
      n.y += n.v * dt;
      if (n.y > sepetY - 18 && n.y < sepetY + 12 && Math.abs(n.x - sepetX) < sepetG / 2) {
        skor = Math.max(0, skor + (n.tur === 'altin' ? 5 : n.tur === 'tas' ? -3 : 2));
        const sk = alan.querySelector('#sk'); if (sk) sk.textContent = skor;
        if (navigator.vibrate && n.tur === 'tas') navigator.vibrate(40);
        return false;
      }
      if (n.y > H + 30) return false;
      ctx.fillText(n.tur === 'altin' ? '🌟' : n.tur === 'tas' ? '🪨' : '🍓', n.x, n.y);
      return true;
    });
    ctx.font = '46px serif';
    ctx.fillText('🧺', sepetX, sepetY);
    if (kalan <= 0) { bitti = true; bitir(Math.min(200, skor)); return; }
    kare = requestAnimationFrame(dongu);
  };
  kare = requestAnimationFrame(dongu);
  oyunTemizle = () => { if (!bitti) cancelAnimationFrame(kare); };
}

// ---------------- Ödüller ----------------
function odulSekme(sekme) {
  $$('#odul-sekmeler button').forEach((b) => b.classList.toggle('aktif', b.dataset.sekme === sekme));
  for (const s of ['magaza', 'kuponlar', 'gecmis']) $('#sekme-' + s).classList.toggle('gizli', s !== sekme);
}
$('#odul-sekmeler').onclick = (e) => { const b = e.target.closest('button'); if (b) odulSekme(b.dataset.sekme); };

function magazaCiz() {
  if (!D.uye) return;
  const liste = Object.entries(D.oduller).filter(([, o]) => o.aktif !== false)
    .filter(([, o]) => !o.seviyeler || !Object.values(o.seviyeler).some(Boolean) || o.seviyeler[seviyeId()])
    .sort((a, b) => sayi(a[1].sira, 99) - sayi(b[1].sira, 99));
  $('#sekme-magaza').innerHTML = `
    <div class="kart" style="display:flex;justify-content:space-around;text-align:center;margin-bottom:12px">
      <div><div class="alt-yazi">Alışveriş puanı</div><strong style="font-family:var(--baslik);font-size:26px">${bicim(D.uye.alisverisPuani)}</strong></div>
      <div><div class="alt-yazi">Oyun puanı</div><strong style="font-family:var(--baslik);font-size:26px">${bicim(D.uye.oyunPuani)}</strong></div>
    </div>` + (liste.length ? liste.map(([id, o]) => {
    const hesap = o.puanTuru === 'oyun' ? 'oyunPuani' : 'alisverisPuani';
    const yeter = sayi(D.uye[hesap]) >= sayi(o.puan);
    return `<div class="kart odul">
      <div class="emo">${g(o.emoji || '🎁')}</div>
      <div class="bilgi"><strong>${g(o.isim)}</strong><span>${g(o.aciklama || '')}</span><div class="puan-etiket">${bicim(o.puan)} ${o.puanTuru === 'oyun' ? 'oyun' : 'alışveriş'} puanı</div></div>
      <button class="btn kucuk" data-odul="${g(id)}" ${yeter ? '' : 'disabled'}>Al</button>
    </div>`;
  }).join('') : '<div class="bos-durum"><span class="emo">🎁</span>Ödüller çok yakında burada.</div>');
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-odul]');
  if (!b) return;
  const o = D.oduller[b.dataset.odul];
  const govde = modalAc('Ödülü al', `
    <div style="text-align:center;font-size:60px">${g(o.emoji || '🎁')}</div>
    <h3 style="text-align:center;font-family:var(--baslik);font-size:26px;margin:6px 0">${g(o.isim)}</h3>
    <p class="alt-yazi" style="text-align:center">${bicim(o.puan)} ${o.puanTuru === 'oyun' ? 'oyun' : 'alışveriş'} puanın harcanacak ve bir kupon oluşturulacak. Kupon ${sayi(o.gecerlilikGun, 30)} gün geçerli.</p>
    ${o.kosullar ? `<div class="kurallar">${g(o.kosullar)}</div>` : ''}
    <button class="btn tam" id="odul-onay">Onayla</button>`);
  govde.querySelector('#odul-onay').onclick = (ev) => islem(ev.currentTarget, async () => {
    const r = await cagir('odulAl', { odulId: b.dataset.odul });
    konfeti();
    kuponGoster(r.kupon);
  });
});

function kuponGoster(k) {
  const aktif = k.durum === 'aktif' && k.sonKullanma > Date.now();
  modalAc(k.isim, `
    <div class="qr-kutu">${aktif ? `<div class="qr">${qrSvg('BCK:' + k.kod)}</div>` : '<div style="font-size:60px">🎟️</div>'}<div class="qr-kod-yazi">${g(k.kod)}</div></div>
    <p class="alt-yazi" style="text-align:center">${aktif ? `Kasada bu QR kodu göster. Son kullanma: <b>${tarih(k.sonKullanma)}</b>` : k.durum === 'kullanildi' ? `Bu kupon ${tarih(k.kullanim)} tarihinde kullanıldı.` : 'Bu kuponun süresi doldu.'}</p>
    ${k.aciklama ? `<p style="text-align:center">${g(k.aciklama)}</p>` : ''}
    ${k.kosullar ? `<div class="kurallar">${g(k.kosullar)}</div>` : ''}`);
}

function kuponlariCiz() {
  const liste = Object.entries(D.kuponlar).map(([id, k]) => ({ id, ...k, gecerli: k.durum === 'aktif' && k.sonKullanma > Date.now() }))
    .sort((a, b) => (b.gecerli - a.gecerli) || (b.olusturma - a.olusturma));
  $('#sekme-kuponlar').innerHTML = liste.length ? liste.map((k) => `
    <div class="kupon ${k.gecerli ? '' : 'pasif'}" data-kupon="${g(k.id)}" role="button">
      <div class="sol">${k.kaynak === 'dogumGunu' ? '🎂' : k.kaynak === 'kampanya' ? '🎟️' : '🎁'}</div>
      <div class="sag"><strong>${g(k.isim)}</strong>
      <span>${k.gecerli ? `Son kullanma: ${tarih(k.sonKullanma)} · Göstermek için dokun` : k.durum === 'kullanildi' ? 'Kullanıldı' : 'Süresi doldu'}</span></div>
    </div>`).join('') : '<div class="bos-durum"><span class="emo">🎟️</span>Henüz kuponun yok. Ödül mağazasından puanlarını kupona çevirebilirsin.</div>';
}
document.addEventListener('click', (e) => {
  const k = e.target.closest('[data-kupon]');
  if (k) kuponGoster({ id: k.dataset.kupon, ...D.kuponlar[k.dataset.kupon] });
});

function gecmisCiz() {
  const liste = Object.values(D.hareketler).filter((h) => h.hesap !== 'tohum').sort((a, b) => b.zaman - a.zaman);
  $('#sekme-gecmis').innerHTML = `<div class="kart">${liste.length ? liste.map((h) => `
    <div class="gecmis-satir"><div>${g(h.aciklama || h.tur)}<small>${saatTarih(h.zaman)} · ${h.hesap === 'oyun' ? 'Oyun puanı' : 'Alışveriş puanı'}</small></div>
    <div class="${h.miktar > 0 ? 'art' : 'eks'}">${h.miktar > 0 ? '+' : ''}${bicim(h.miktar)}</div></div>`).join('') : '<div class="bos-durum"><span class="emo">📜</span>Henüz bir hareket yok.</div>'}</div>`;
}

// ---------------- Üyelik kartı (QR) ----------------
$('#qr-ac').onclick = () => {
  const u = D.uye;
  modalAc('Bella Club kartım', `
    <div class="qr-kutu"><div class="qr">${qrSvg('BC:' + u.qr)}</div><strong style="font-family:var(--baslik);font-size:22px">${g(u.ad)}</strong><span class="seviye-rozet ${g(seviyeId())}">✦ ${g(seviyeBilgi().mevcut.isim)}</span></div>
    <p class="alt-yazi" style="text-align:center">Kasada bu kodu okutarak puan kazan. Kuponlarını kullanmak için Kuponlarım'dan kuponun QR kodunu göster.</p>`);
};

// ---------------- Profil ----------------
function profilCiz() {
  const u = D.uye;
  if (!u) return;
  $('#avatar').textContent = (u.ad || 'B').trim()[0].toUpperCase();
  $('#p-ad').textContent = u.ad;
  $('#p-email').textContent = u.email || D.kullanici?.email || '';
  const { mevcut, sonraki } = seviyeBilgi();
  $('#p-seviye').innerHTML = seviyeler().map((s) => {
    const ulasildi = sayi(u.toplamKazanilanAlisveris) >= s.minPuan;
    return `<div class="liste-satir" style="${s.id === mevcut.id ? 'font-weight:700' : ''}">
      <span>${s.id === mevcut.id ? '✦ ' : ''}${g(s.isim)}<small>${g(s.avantajlar || '')}</small></span>
      <span class="puan-etiket" style="text-align:right">${ulasildi ? '✓' : bicim(s.minPuan) + ' puan'}${sayi(s.puanCarpani, 1) > 1 ? `<small>×${sayi(s.puanCarpani)} puan</small>` : ''}</span></div>`;
  }).join('') + (sonraki ? `<div class="alt-yazi" style="margin-top:8px">Toplam kazandığın alışveriş puanı: <b>${bicim(u.toplamKazanilanAlisveris)}</b></div>` : '');

  const dv = A().davet || {};
  $('#davet-aciklama').innerHTML = dv.aktif === false ? 'Davet programı şu an kapalı.'
    : `Arkadaşın davet kodunla üye olup <b>ilk alışverişini</b> yaptığında sen <b>${bicim(dv.davetEdenPuan)}</b>, o <b>${bicim(dv.davetEdilenPuan)}</b> alışveriş puanı kazanır. Davet ettiğin arkadaş sayısı: <b>${bicim(u.davetSayisi)}</b>`;
  $('#davet-kodu').textContent = u.davetKodu || '——';

  const t = u.bildirimTercihleri || {};
  const satirlar = [['kampanya', 'Kampanyalar ve fırsatlar', 'Yeni kampanya ve özel indirimler'], ['hasat', 'Hasat zamanı', 'Çileklerin olgunlaştığında'], ['puan', 'Puan hareketleri', 'Kazandığın puanlar'], ['kupon', 'Kuponlar', 'Yeni kupon ve son kullanma hatırlatmaları']];
  $('#tercihler').innerHTML = satirlar.map(([k, b, a]) => `<div class="liste-satir"><span>${b}<small>${a}</small></span><label class="anahtar"><input type="checkbox" data-tercih="${k}" ${t[k] !== false ? 'checked' : ''}><span></span></label></div>`).join('');
}

document.addEventListener('change', (e) => {
  const c = e.target.closest('[data-tercih]');
  if (!c) return;
  update(ref(db, `club/uyeler/${D.kullanici.uid}/bildirimTercihleri`), { [c.dataset.tercih]: c.checked })
    .then(() => toast('Tercihin kaydedildi.', 'basari')).catch(() => toast('Kaydedilemedi.', 'hata'));
});

$('#davet-paylas').onclick = async () => {
  const link = `${location.origin}${location.pathname}?davet=${D.uye.davetKodu}`;
  const metin = `Bellacone'un Bella Club'ına katıl, kendi çilek tarlanı büyüt ve ödüller kazan! 🍓 Davet kodum: ${D.uye.davetKodu}`;
  if (navigator.share) { try { await navigator.share({ title: 'Bella Club', text: metin, url: link }); } catch (_) { /* vazgeçildi */ } }
  else { await navigator.clipboard.writeText(`${metin} ${link}`); toast('Davet linkin kopyalandı.', 'basari'); }
};

$('#ana-ekran').onclick = uygulamayiYukle;

const KVKK = `<div class="kurallar" style="max-height:50vh;overflow:auto">
  <b>Veri sorumlusu:</b> Bellacone.<br><br>
  <b>İşlenen veriler:</b> Ad, e-posta, doğum günü (gün/ay), üyelik ve alışveriş puanı hareketleri, kupon kullanımları, oyun ve bahçe etkinlikleri.<br><br>
  <b>Amaç:</b> Bella Club üyeliğinin yürütülmesi, puan ve ödüllerin hesaplanması, kampanyaların sunulması, doğum günü hediyesi ve (izin verdiysen) kampanya bildirimleri.<br><br>
  <b>Hukuki sebep:</b> Üyelik sözleşmesinin kurulması ve ifası; pazarlama bildirimleri için açık rızan.<br><br>
  <b>Aktarım:</b> Veriler, hizmetin barındırıldığı Google Firebase altyapısında saklanır; üçüncü kişilere satılmaz.<br><br>
  <b>Haklarınız:</b> KVKK m.11 kapsamındaki haklarını Bellacone'a başvurarak kullanabilirsin. Profilim → Üyeliğimi sil ile tüm üyelik verilerini silebilirsin.
</div>`;
const kvkkAc = (e) => { e?.preventDefault(); modalAc('Aydınlatma Metni', KVKK); };
$('#kvkk-ac').onclick = kvkkAc;
$('#kvkk-ac-2').onclick = kvkkAc;

$('#cikis').onclick = () => signOut(auth);
$('#hesap-sil').onclick = () => {
  const govde = modalAc('Üyeliği sil', `
    <p>Bu işlem geri alınamaz. <b>Tüm puanların, kuponların ve bahçen silinir.</b></p>
    <div class="alan"><label>Onaylamak için <b>SİL</b> yaz</label><input class="girdi" id="sil-onay"></div>
    <button class="btn tam" id="sil-btn" style="background:#b3261e">Üyeliğimi kalıcı olarak sil</button>`);
  govde.querySelector('#sil-btn').onclick = (ev) => {
    if (govde.querySelector('#sil-onay').value.trim().toLocaleUpperCase('tr') !== 'SİL') { toast('Onay için SİL yaz.', 'hata'); return; }
    islem(ev.currentTarget, async () => { await cagir('hesabimiSil'); modalKapat(); await signOut(auth); toast('Üyeliğin silindi.'); });
  };
};

// ---------------- Bildirimler ----------------
function bildirimNokta() {
  $('#bildirim-nokta').classList.toggle('gizli', !Object.values(D.bildirimler).some((b) => !b.okundu));
}
$('#bildirim-btn').onclick = () => {
  const liste = Object.entries(D.bildirimler).sort((a, b) => b[1].zaman - a[1].zaman);
  modalAc('Bildirimler', liste.length ? liste.map(([, b]) => `<div class="bildirim ${b.okundu ? '' : 'yeni'}"><strong>${g(b.baslik)}</strong><span>${g(b.mesaj)}</span><small>${saatTarih(b.zaman)}</small></div>`).join('')
    : '<div class="bos-durum"><span class="emo">🔔</span>Henüz bildirimin yok.</div>');
  const guncel = {};
  for (const [id, b] of liste) if (!b.okundu) guncel[`${id}/okundu`] = true;
  if (Object.keys(guncel).length) update(ref(db, `club/bildirimler/${D.kullanici.uid}`), guncel).catch(() => {});
};
