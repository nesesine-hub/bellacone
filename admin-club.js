// Bella Club — yönetim paneli bölümü (admin.html içindeki "🍓 Bella Club" sekmesi)
// Puan, kampanya, ödül, oyun, bahçe, seviye ve davet değerlerinin TAMAMI buradan yönetilir.
import { db, auth, cagir, firebaseConfig, kulupAcik, girisEposta, kullaniciAdiGoster, guvenliMetin as g } from './club/firebase.js';
import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { ref, onValue, set, update, remove, get, query, orderByKey, startAt, limitToLast } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js';

const $ = (s, k = document) => k.querySelector(s);
const sayi = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const bicim = (n) => new Intl.NumberFormat('tr-TR').format(Math.round(sayi(n)));
const tarih = (t) => (t ? new Date(t).toLocaleString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const IST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
const gun = (t = Date.now()) => IST.format(new Date(t));

const D = { ayarlar: null, oduller: {}, kampanyalar: {}, istatistik: {}, personel: {}, aktifBolum: 'genel', basladi: false };

// ---------- Stil ----------
document.head.insertAdjacentHTML('beforeend', `<style>
  #panel-club { padding: 1.25rem; }
  .bc-ust { display:flex; justify-content:space-between; align-items:flex-end; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
  .bc-ust h2 { font-size:22px; font-weight:600; color:var(--brown); margin:0; }
  .bc-ust p { margin:2px 0 0; font-size:13px; color:var(--muted); }
  .bc-nav { display:flex; gap:6px; overflow-x:auto; padding-bottom:6px; margin-bottom:16px; scrollbar-width:thin; }
  .bc-nav button { white-space:nowrap; border:1px solid var(--soft); background:#fff; color:var(--muted); border-radius:999px; padding:8px 14px; font-size:13px; font-weight:500; cursor:pointer; font-family:inherit; }
  .bc-nav button.aktif { background:var(--accent); color:#fff; border-color:var(--accent); }
  .bc-kartlar { display:grid; grid-template-columns:repeat(auto-fill,minmax(160px,1fr)); gap:10px; margin-bottom:16px; }
  .bc-stat { background:#fff; border:1px solid var(--soft); border-radius:14px; padding:14px; }
  .bc-stat span { font-size:11.5px; color:var(--muted); text-transform:uppercase; letter-spacing:.4px; font-weight:600; }
  .bc-stat b { display:block; font-size:26px; color:var(--brown); margin-top:4px; }
  .bc-blok { background:var(--card); border:1px solid var(--soft); border-radius:16px; padding:16px; margin-bottom:14px; }
  .bc-blok h3 { margin:0 0 4px; font-size:15px; color:var(--brown); }
  .bc-blok .aciklama { font-size:12.5px; color:var(--muted); margin:0 0 12px; line-height:1.5; }
  .bc-form { display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); gap:10px 12px; }
  .bc-alan { display:flex; flex-direction:column; gap:4px; }
  .bc-alan.genis { grid-column:1/-1; }
  .bc-alan label { font-size:12px; color:var(--muted); font-weight:500; }
  .bc-alan small { font-size:11px; color:var(--muted); opacity:.85; }
  .bc-alan input[type=text], .bc-alan input[type=number], .bc-alan input[type=date], .bc-alan input[type=email], .bc-alan input[type=password], .bc-alan select, .bc-alan textarea {
    border:1px solid var(--soft); border-radius:10px; padding:8px 11px; font-size:14px; background:#fff; color:var(--text); font-family:inherit; outline:none; width:100%; box-sizing:border-box; }
  .bc-alan textarea { min-height:62px; resize:vertical; }
  .bc-alan input:focus, .bc-alan select:focus, .bc-alan textarea:focus { border-color:var(--accent); }
  .bc-onay { display:flex; align-items:center; gap:8px; font-size:13.5px; color:var(--brown); padding-top:18px; }
  .bc-onay input { width:18px; height:18px; accent-color:var(--accent); }
  .bc-cokl { display:flex; flex-wrap:wrap; gap:6px 14px; font-size:13px; color:var(--brown); }
  .bc-cokl label { display:flex; gap:5px; align-items:center; }
  .bc-butonlar { display:flex; gap:8px; flex-wrap:wrap; margin-top:14px; }
  .bc-btn { border:none; border-radius:10px; padding:9px 16px; font-size:13px; font-weight:600; cursor:pointer; font-family:inherit; background:var(--accent); color:#fff; }
  .bc-btn.ikincil { background:#fff; color:var(--brown); border:1px solid var(--soft); }
  .bc-btn.tehlike { background:#fff; color:var(--red); border:1px solid #f1c0bd; }
  .bc-btn:disabled { opacity:.5; cursor:default; }
  .bc-tablo { width:100%; border-collapse:collapse; font-size:13.5px; }
  .bc-tablo th { text-align:left; font-size:11.5px; color:var(--muted); font-weight:600; text-transform:uppercase; letter-spacing:.3px; padding:8px 8px; border-bottom:1px solid var(--soft); }
  .bc-tablo td { padding:8px; border-bottom:1px solid #f6e3ec; vertical-align:middle; color:var(--brown); }
  .bc-tablo input { border:1px solid var(--soft); border-radius:8px; padding:6px 8px; font-size:13.5px; width:100%; box-sizing:border-box; font-family:inherit; }
  .bc-tablo-kap { overflow-x:auto; }
  .bc-liste-satir { display:flex; align-items:center; gap:12px; padding:12px 0; border-bottom:1px solid #f6e3ec; }
  .bc-liste-satir:last-child { border-bottom:none; }
  .bc-liste-satir .emo { font-size:26px; width:40px; text-align:center; }
  .bc-liste-satir .bilgi { flex:1; min-width:0; }
  .bc-liste-satir .bilgi b { color:var(--brown); }
  .bc-liste-satir .bilgi small { display:block; color:var(--muted); font-size:12px; margin-top:2px; }
  .bc-etiket { display:inline-block; font-size:11px; font-weight:600; padding:2px 8px; border-radius:999px; background:#fbe3ee; color:var(--accent); margin-left:6px; }
  .bc-etiket.yesil { background:#dff3e8; color:var(--green); }
  .bc-etiket.gri { background:#eee; color:#777; }
  .bc-bos { text-align:center; color:var(--muted); padding:20px; font-size:13.5px; }
  .bc-uyari { background:#fff7e3; border:1px solid #f1dca8; color:#7a5a1d; border-radius:12px; padding:12px 14px; font-size:13px; margin-bottom:14px; line-height:1.5; }
  .bc-ara { border:1px solid var(--soft); border-radius:10px; padding:9px 12px; font-size:14px; width:100%; max-width:320px; font-family:inherit; margin-bottom:10px; }
  @media (max-width:600px){ #panel-club{ padding:.9rem; } .bc-form{ grid-template-columns:1fr 1fr; } }
</style>`);

// ---------- Yardımcılar ----------
function bildir(m) {
  const t = document.getElementById('toast');
  if (!t) return alert(m);
  t.textContent = m;
  t.style.opacity = 1;
  clearTimeout(bildir.z);
  bildir.z = setTimeout(() => (t.style.opacity = 0), 2600);
}

async function calistir(btn, fn, basari) {
  if (btn) btn.disabled = true;
  try { const r = await fn(); if (basari) bildir(basari); return r; } catch (e) { bildir('Hata: ' + (e.message || e)); console.error(e); return null; } finally { if (btn) btn.disabled = false; }
}

const yolGetir = (o, yol) => yol.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function yolYaz(o, yol, v) {
  const p = yol.split('.');
  let a = o;
  p.slice(0, -1).forEach((k) => { if (typeof a[k] !== 'object' || a[k] === null) a[k] = {}; a = a[k]; });
  a[p[p.length - 1]] = v;
}

// Alan tanımından form üret: { a: 'yol', l: 'Etiket', t: 'sayi|metin|onay|uzun|tarih|secim|cokl', s: [[deger,etiket]], y: 'yardım', genis }
function formHtml(alanlar, veri, onEk = 'f') {
  return `<div class="bc-form">${alanlar.map((f) => {
    const id = `${onEk}-${f.a.replace(/\./g, '_')}`;
    const v = yolGetir(veri, f.a);
    const yardim = f.y ? `<small>${f.y}</small>` : '';
    if (f.t === 'onay') return `<label class="bc-onay ${f.genis ? 'genis' : ''}"><input type="checkbox" id="${id}" ${v !== false && v !== undefined ? 'checked' : (f.v === true && v === undefined ? 'checked' : '')}> ${f.l}</label>`;
    if (f.t === 'uzun') return `<div class="bc-alan genis"><label for="${id}">${f.l}</label><textarea id="${id}">${g(v ?? '')}</textarea>${yardim}</div>`;
    if (f.t === 'secim') return `<div class="bc-alan ${f.genis ? 'genis' : ''}"><label for="${id}">${f.l}</label><select id="${id}">${f.s.map(([d, e]) => `<option value="${g(d)}" ${String(v ?? f.v ?? '') === String(d) ? 'selected' : ''}>${g(e)}</option>`).join('')}</select>${yardim}</div>`;
    if (f.t === 'cokl') return `<div class="bc-alan genis"><label>${f.l}</label><div class="bc-cokl">${f.s.map(([d, e]) => `<label><input type="checkbox" data-cokl="${id}" value="${g(d)}" ${v && v[d] ? 'checked' : ''}> ${g(e)}</label>`).join('')}</div>${yardim}</div>`;
    const tip = f.t === 'sayi' ? 'number' : f.t === 'tarih' ? 'date' : 'text';
    return `<div class="bc-alan ${f.genis ? 'genis' : ''}"><label for="${id}">${f.l}</label><input type="${tip}" id="${id}" ${f.t === 'sayi' ? 'step="any"' : ''} value="${g(v ?? '')}" placeholder="${g(f.p || '')}">${yardim}</div>`;
  }).join('')}</div>`;
}

function formOku(alanlar, kap, onEk = 'f') {
  const sonuc = {};
  for (const f of alanlar) {
    const id = `${onEk}-${f.a.replace(/\./g, '_')}`;
    let v;
    if (f.t === 'onay') v = $('#' + id, kap).checked;
    else if (f.t === 'cokl') {
      v = {};
      kap.querySelectorAll(`[data-cokl="${id}"]`).forEach((c) => { if (c.checked) v[c.value] = true; });
      if (!Object.keys(v).length) v = null;
    } else {
      const raw = $('#' + id, kap).value.trim();
      if (f.t === 'sayi') v = raw === '' ? (f.bos === 'null' ? null : 0) : Number(raw);
      else v = raw === '' ? (f.bos === 'null' ? null : '') : raw;
      if (f.t === 'sayi' && v !== null && !Number.isFinite(v)) throw new Error(`"${f.l}" sayı olmalı.`);
    }
    yolYaz(sonuc, f.a, v);
  }
  return sonuc;
}

const ayar = (yol) => yolGetir(D.ayarlar || {}, yol);
const seviyeSecenekleri = () => Object.entries(D.ayarlar?.seviyeler || {}).sort((a, b) => sayi(a[1].minPuan) - sayi(b[1].minPuan)).map(([id, s]) => [id, s.isim]);
const urunSecenekleri = () => Object.entries(D.ayarlar?.urunPuanlari || {}).sort((a, b) => sayi(a[1].sira, 99) - sayi(b[1].sira, 99)).map(([id, u]) => [id, u.isim]);
const GUNLER = [['1', 'Pzt'], ['2', 'Sal'], ['3', 'Çar'], ['4', 'Per'], ['5', 'Cum'], ['6', 'Cmt'], ['0', 'Paz']];
const yeniId = (isim) => (isim || 'kayit').toLocaleLowerCase('tr').replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u').replace(/[^a-z0-9]+/g, '').slice(0, 20) + '_' + Date.now().toString(36).slice(-4);

// ---------- Kabuk ----------
const BOLUMLER = [
  ['genel', '📊 Genel bakış'], ['urunler', '🧇 Ürün puanları'], ['oduller', '🎁 Ödül mağazası'], ['kampanyalar', '📣 Kampanyalar'],
  ['seviyeler', '💎 VIP seviyeler'], ['bahce', '🌱 Bahçe'], ['oyunlar', '🎮 Mini oyunlar'], ['hediyeler', '💌 Davet & hediyeler'],
  ['uyeler', '👥 Üyeler'], ['raporlar', '📈 Raporlar'], ['personel', '🧑‍🍳 Personel'], ['bildirim', '🔔 Bildirim gönder'],
];

// Sunucu fonksiyonu gerektiren işlemler: kulüp kapalıyken açık bir mesajla durur
const sunucu = (ad, veri) => (kulupAcik ? cagir(ad, veri)
  : Promise.reject(new Error('Bu işlem Bella Club açılınca (Blaze planı) çalışır.')));

function kabuk() {
  const p = document.getElementById('panel-club');
  p.innerHTML = `
    <div class="bc-ust"><div><h2>🍓 Bella Club Yönetimi</h2><p>Puanlar, kampanyalar, ödüller ve oyunlar — tüm değerler buradan değiştirilir, anında uygulamaya yansır.</p></div>
      <a class="bc-btn ikincil" href="kasa.html" target="_blank" style="text-decoration:none">Kasa ekranını aç ↗</a></div>
    ${kulupAcik ? '' : `<div class="bc-blok" style="background:#fff7e6;border-color:#f3d19c"><h3>Bella Club henüz müşterilere kapalı</h3><p class="aciklama" style="margin:0">Puanları sunucuda güvenle hesaplayan kısım için Firebase'in Blaze planı gerekiyor. O zamana kadar müşteri uygulaması ve kasa ekranı "Çok yakında" gösterir. Ayarları, ödülleri, kampanyaları ve personeli şimdiden hazırlayabilirsin; kulüp açılınca hepsi hazır olur.</p></div>`}
    <div class="bc-nav">${BOLUMLER.map(([id, ad]) => `<button data-bolum="${id}" class="${id === D.aktifBolum ? 'aktif' : ''}">${ad}</button>`).join('')}</div>
    <div id="bc-icerik"></div>`;
  p.querySelector('.bc-nav').onclick = (e) => {
    const b = e.target.closest('[data-bolum]');
    if (!b) return;
    D.aktifBolum = b.dataset.bolum;
    p.querySelectorAll('.bc-nav button').forEach((x) => x.classList.toggle('aktif', x === b));
    ciz();
  };
}

function ciz() {
  const k = $('#bc-icerik');
  if (!k) return;
  k.onclick = null; // önceki bölümün tıklama işleyicisini temizle
  if (!D.ayarlar && D.aktifBolum !== 'genel' && D.aktifBolum !== 'personel') {
    k.innerHTML = `<div class="bc-uyari">Bella Club ayarları henüz oluşturulmadı. <b>Genel bakış</b> bölümünden "Başlangıç ayarlarını yükle" düğmesine bas.</div>`;
    return;
  }
  ({
    genel: genelCiz, urunler: urunlerCiz, oduller: odullerCiz, kampanyalar: kampanyalarCiz, seviyeler: seviyelerCiz, bahce: bahceCiz,
    oyunlar: oyunlarCiz, hediyeler: hediyelerCiz, uyeler: uyelerCiz, raporlar: raporlarCiz, personel: personelCiz, bildirim: bildirimCiz,
  })[D.aktifBolum](k);
}

// Ayar formu kaydet (club/ayarlar altında bir dal)
function ayarBlogu(k, { baslik, aciklama, alanlar, dal }) {
  const id = 'blk-' + dal.replace(/\W/g, '');
  k.insertAdjacentHTML('beforeend', `<div class="bc-blok" id="${id}"><h3>${baslik}</h3>${aciklama ? `<p class="aciklama">${aciklama}</p>` : ''}
    ${formHtml(alanlar, ayar(dal) || {}, id)}<div class="bc-butonlar"><button class="bc-btn" data-kaydet>Kaydet</button></div></div>`);
  const blok = document.getElementById(id);
  blok.querySelector('[data-kaydet]').onclick = (e) => calistir(e.target, () => update(ref(db, 'club/ayarlar/' + dal.replace(/\./g, '/')), formOku(alanlar, blok, id)), 'Kaydedildi ✓');
}

// ---------- Genel bakış ----------
async function genelCiz(k) {
  const s = D.istatistik || {};
  k.innerHTML = `
    ${!D.ayarlar ? `<div class="bc-uyari"><b>İlk kurulum:</b> Bella Club ayarları boş. Aşağıdaki düğme, promptta belirlenen başlangıç değerlerini (ürün puanları, seviyeler, oyun limitleri) ve örnek ödülleri yükler. Hepsini sonra buradan değiştirebilirsin.<div class="bc-butonlar"><button class="bc-btn" id="bc-varsayilan">Başlangıç ayarlarını yükle</button></div></div>` : ''}
    <div class="bc-kartlar">
      <div class="bc-stat"><span>Toplam üye</span><b>${bicim(s.toplamUye)}</b></div>
      <div class="bc-stat"><span>Bugün aktif</span><b id="bc-gunluk-aktif">…</b></div>
      <div class="bc-stat"><span>Bu ay aktif</span><b id="bc-aylik-aktif">…</b></div>
      <div class="bc-stat"><span>Dağıtılan alışveriş puanı</span><b>${bicim(s.dagitilan_alisveris)}</b></div>
      <div class="bc-stat"><span>Harcanan alışveriş puanı</span><b>${bicim(s.harcanan_alisveris)}</b></div>
      <div class="bc-stat"><span>Dağıtılan oyun puanı</span><b>${bicim(s.dagitilan_oyun)}</b></div>
      <div class="bc-stat"><span>Harcanan oyun puanı</span><b>${bicim(s.harcanan_oyun)}</b></div>
      <div class="bc-stat"><span>Kullanılan kupon</span><b>${bicim(s.kullanilanKupon)}</b></div>
    </div>
    <div class="bc-blok"><h3>Son işlemler</h3><p class="aciklama">Kasada ve panelde yapılan tüm puan, kupon ve personel işlemleri kayıt altındadır.</p><div id="bc-log" class="bc-bos">Yükleniyor…</div></div>
    <div class="bc-blok"><h3>Üye uygulaması</h3><p class="aciklama">Müşterilerin Bella Club'a girdiği adres. QR kodunu masalara/kasaya koyabilirsin.</p>
      <code style="font-size:14px">${location.origin}${location.pathname.replace(/[^/]*$/, '')}club/</code></div>`;
  const vb = $('#bc-varsayilan');
  if (vb) vb.onclick = (e) => calistir(e.target, () => sunucu('varsayilanlariYukle'), 'Başlangıç ayarları yüklendi ✓');

  const bugun = gun();
  const ay = bugun.slice(0, 7);
  get(query(ref(db, 'club/aktiflik'), orderByKey(), startAt(ay))).then((sn) => {
    const v = sn.val() || {};
    const ayTekil = new Set();
    Object.entries(v).forEach(([g2, uyeler]) => { if (g2.startsWith(ay)) Object.keys(uyeler).forEach((u) => ayTekil.add(u)); });
    $('#bc-gunluk-aktif').textContent = bicim(Object.keys(v[bugun] || {}).length);
    $('#bc-aylik-aktif').textContent = bicim(ayTekil.size);
  }).catch(() => { $('#bc-gunluk-aktif').textContent = '—'; $('#bc-aylik-aktif').textContent = '—'; });

  const ISLEM = { alisveris: 'Alışveriş puanı yüklendi', kuponKullan: 'Kupon kullanıldı', puanDuzelt: 'Puan düzeltildi', personelEkle: 'Personel eklendi', personelSil: 'Personel kaldırıldı', bildirimGonder: 'Bildirim gönderildi' };
  get(query(ref(db, 'club/islemLog'), limitToLast(25))).then((sn) => {
    const liste = Object.values(sn.val() || {}).sort((a, b) => b.zaman - a.zaman);
    $('#bc-log').className = '';
    $('#bc-log').innerHTML = liste.length ? `<div class="bc-tablo-kap"><table class="bc-tablo"><tr><th>Zaman</th><th>İşlem</th><th>Personel</th><th>Detay</th></tr>${liste.map((l) => {
      const p = D.personel[l.personel];
      const d = l.detay || {};
      const detay = l.islem === 'alisveris' ? `+${bicim(d.puan)} puan${d.tutar ? ` · ${bicim(d.tutar)} ₺` : ''}` : l.islem === 'kuponKullan' ? d.kod : l.islem === 'puanDuzelt' ? `${d.miktar > 0 ? '+' : ''}${d.miktar} ${d.hesap} · ${g(d.aciklama)}` : l.islem === 'bildirimGonder' ? `${g(d.baslik)} (${d.sayi} üye)` : g(d.email || '');
      return `<tr><td>${tarih(l.zaman)}</td><td>${ISLEM[l.islem] || g(l.islem)}</td><td>${g(p?.ad || p?.email || 'Yönetici')}</td><td>${detay}</td></tr>`;
    }).join('')}</table></div>` : '<div class="bc-bos">Henüz işlem yok.</div>';
  }).catch(() => ($('#bc-log').textContent = 'İşlem kaydı okunamadı.'));
}

// ---------- Ürün puanları ----------
function urunlerCiz(k) {
  const liste = Object.entries(D.ayarlar.urunPuanlari || {}).sort((a, b) => sayi(a[1].sira, 99) - sayi(b[1].sira, 99));
  k.innerHTML = `<div class="bc-blok"><h3>Ürün başına alışveriş puanı</h3>
    <p class="aciklama">Kasada personel ürünleri seçtiğinde müşteriye bu puanlar yüklenir (üyelik seviyesi çarpanı ayrıca uygulanır). Pasif ürün kasada görünmez.</p>
    <div class="bc-tablo-kap"><table class="bc-tablo" id="bc-urun-tablo"><tr><th>Sıra</th><th>Ürün</th><th>Puan</th><th>Aktif</th><th></th></tr>
    ${liste.map(([id, u]) => urunSatir(id, u)).join('')}</table></div>
    <div class="bc-butonlar"><button class="bc-btn ikincil" id="bc-urun-ekle">+ Ürün ekle</button><button class="bc-btn" id="bc-urun-kaydet">Tümünü kaydet</button></div></div>`;
  ayarBlogu(k, {
    baslik: 'Tutara göre ek puan', dal: 'genel',
    aciklama: 'İsteğe bağlı: ürün puanlarına ek olarak harcanan her 1 ₺ için verilecek puan. Örn. 0,5 → 100 ₺ alışverişe +50 puan. Kapalı tutmak için 0.',
    alanlar: [{ a: 'harcamaPuanOrani', l: '1 ₺ başına puan', t: 'sayi' }, { a: 'kulupAdi', l: 'Kulüp adı', t: 'metin' }, { a: 'slogan', l: 'Slogan', t: 'metin', genis: true }],
  });
  $('#bc-urun-ekle').onclick = () => $('#bc-urun-tablo tbody, #bc-urun-tablo').insertAdjacentHTML('beforeend', urunSatir(yeniId('urun'), { isim: '', puan: 0, aktif: true, sira: liste.length + 1 }));
  $('#bc-urun-tablo').onclick = (e) => { if (e.target.closest('[data-sil]')) e.target.closest('tr').remove(); };
  $('#bc-urun-kaydet').onclick = (e) => calistir(e.target, async () => {
    const yeni = {};
    k.querySelectorAll('#bc-urun-tablo tr[data-id]').forEach((tr) => {
      const isim = tr.querySelector('[data-f=isim]').value.trim();
      if (!isim) return;
      yeni[tr.dataset.id] = { isim, puan: sayi(tr.querySelector('[data-f=puan]').value), aktif: tr.querySelector('[data-f=aktif]').checked, sira: sayi(tr.querySelector('[data-f=sira]').value, 99) };
    });
    if (!Object.keys(yeni).length) throw new Error('En az bir ürün olmalı.');
    await set(ref(db, 'club/ayarlar/urunPuanlari'), yeni);
  }, 'Ürün puanları kaydedildi ✓');
}
const urunSatir = (id, u) => `<tr data-id="${g(id)}"><td style="width:70px"><input data-f="sira" type="number" value="${sayi(u.sira, 99)}"></td><td><input data-f="isim" value="${g(u.isim)}" placeholder="Ürün adı"></td><td style="width:110px"><input data-f="puan" type="number" value="${sayi(u.puan)}"></td><td style="width:60px"><input data-f="aktif" type="checkbox" ${u.aktif !== false ? 'checked' : ''} style="width:18px;height:18px"></td><td style="width:60px"><button class="bc-btn tehlike" data-sil>Sil</button></td></tr>`;

// ---------- Ödüller ----------
const ODUL_ALANLARI = () => [
  { a: 'isim', l: 'Ödül adı', t: 'metin', p: 'Ücretsiz Kahve' }, { a: 'emoji', l: 'Emoji', t: 'metin', p: '☕' },
  { a: 'puan', l: 'Gerekli puan', t: 'sayi' }, { a: 'puanTuru', l: 'Hangi puanla', t: 'secim', s: [['alisveris', 'Alışveriş puanı'], ['oyun', 'Oyun puanı']] },
  { a: 'stok', l: 'Stok', t: 'sayi', bos: 'null', y: 'Boş = sınırsız' }, { a: 'gecerlilikGun', l: 'Kupon geçerliliği (gün)', t: 'sayi' },
  { a: 'sira', l: 'Sıra', t: 'sayi' }, { a: 'aktif', l: 'Mağazada göster', t: 'onay', v: true },
  { a: 'aciklama', l: 'Açıklama', t: 'uzun' }, { a: 'kosullar', l: 'Kullanım koşulları', t: 'uzun', y: 'Kupon ekranında müşteriye gösterilir.' },
  { a: 'seviyeler', l: 'Yalnızca şu seviyeler alabilir (boş = herkes)', t: 'cokl', s: seviyeSecenekleri() },
];

async function odullerCiz(k) {
  const stok = (await get(ref(db, 'club/odulStok')).catch(() => null))?.val() || {};
  const liste = Object.entries(D.oduller).sort((a, b) => sayi(a[1].sira, 99) - sayi(b[1].sira, 99));
  k.innerHTML = `<div class="bc-blok"><h3>Ödül mağazası</h3><p class="aciklama">Müşteriler puanlarını bu ödüllere çevirir; her ödül tek kullanımlık QR kuponu olarak verilir.</p>
    ${liste.length ? liste.map(([id, o]) => `<div class="bc-liste-satir"><div class="emo">${g(o.emoji || '🎁')}</div>
      <div class="bilgi"><b>${g(o.isim)}</b>${o.aktif === false ? '<span class="bc-etiket gri">Pasif</span>' : '<span class="bc-etiket yesil">Aktif</span>'}
      <small>${bicim(o.puan)} ${o.puanTuru === 'oyun' ? 'oyun' : 'alışveriş'} puanı · ${o.stok === null || o.stok === undefined || o.stok === '' ? 'sınırsız' : `${bicim(sayi(o.stok) - sayi(stok[id]))} / ${bicim(o.stok)} stok kaldı`} · ${sayi(o.gecerlilikGun, 30)} gün geçerli · ${bicim(stok[id])} kez alındı</small></div>
      <button class="bc-btn ikincil" data-duzenle="${g(id)}">Düzenle</button></div>`).join('') : '<div class="bc-bos">Henüz ödül yok.</div>'}
    <div class="bc-butonlar"><button class="bc-btn" data-duzenle="">+ Yeni ödül</button></div></div><div id="bc-odul-form"></div>`;
  k.onclick = (e) => {
    const b = e.target.closest('[data-duzenle]');
    if (!b) return;
    const id = b.dataset.duzenle;
    const veri = id ? D.oduller[id] : { puanTuru: 'alisveris', gecerlilikGun: 30, aktif: true, sira: liste.length + 1 };
    const f = $('#bc-odul-form');
    f.innerHTML = `<div class="bc-blok"><h3>${id ? 'Ödülü düzenle' : 'Yeni ödül'}</h3>${formHtml(ODUL_ALANLARI(), veri, 'od')}
      <div class="bc-butonlar"><button class="bc-btn" id="od-kaydet">Kaydet</button>${id ? '<button class="bc-btn tehlike" id="od-sil">Sil</button>' : ''}<button class="bc-btn ikincil" id="od-vazgec">Vazgeç</button></div></div>`;
    f.scrollIntoView({ behavior: 'smooth' });
    $('#od-vazgec').onclick = () => (f.innerHTML = '');
    $('#od-kaydet').onclick = (ev) => calistir(ev.target, async () => {
      const v = formOku(ODUL_ALANLARI(), f, 'od');
      if (!v.isim) throw new Error('Ödül adı gerekli.');
      if (!(v.puan > 0)) throw new Error('Gerekli puan 0\'dan büyük olmalı.');
      await set(ref(db, 'club/oduller/' + (id || yeniId(v.isim))), v);
      f.innerHTML = '';
    }, 'Ödül kaydedildi ✓');
    const sil = $('#od-sil');
    if (sil) sil.onclick = (ev) => { if (confirm('Bu ödül silinsin mi? Daha önce verilmiş kuponlar geçerli kalır.')) calistir(ev.target, async () => { await remove(ref(db, 'club/oduller/' + id)); f.innerHTML = ''; }, 'Ödül silindi'); };
  };
}

// ---------- Kampanyalar ----------
const KAMPANYA_ALANLARI = () => [
  { a: 'baslik', l: 'Başlık', t: 'metin', p: '2 waffle alana 3. waffle %50', genis: true },
  { a: 'tur', l: 'Kampanya türü', t: 'secim', s: [['bilgi', 'Duyuru / fırsat (sadece gösterilir)'], ['kupon', 'Kupon kampanyası (müşteri kupon alır)'], ['sayac', 'Sadakat sayacı (X ürün alana hediye)']] },
  { a: 'etiket', l: 'Kart etiketi', t: 'metin', p: 'Yeni ürün, Özel fırsat, Hafta içi…' }, { a: 'emoji', l: 'Emoji', t: 'metin', p: '🧇' },
  { a: 'sira', l: 'Sıra', t: 'sayi' },
  { a: 'aciklama', l: 'Açıklama', t: 'uzun' },
  { a: 'baslangic', l: 'Başlangıç tarihi', t: 'tarih' }, { a: 'bitis', l: 'Bitiş tarihi', t: 'tarih' },
  { a: 'aktif', l: 'Aktif', t: 'onay', v: true }, { a: 'vitrin', l: '"Günün kampanyası" vitrininde göster', t: 'onay' },
  { a: 'gunler', l: 'Geçerli günler (boş = her gün)', t: 'cokl', s: GUNLER },
  { a: 'seviyeler', l: 'Yalnızca şu üyelik seviyeleri (boş = herkes)', t: 'cokl', s: seviyeSecenekleri() },
  { a: 'urunler', l: 'Geçerli ürünler (bilgi amaçlı)', t: 'cokl', s: urunSecenekleri() },
  { a: 'minTutar', l: 'Minimum alışveriş (₺)', t: 'sayi', y: 'Kupon koşullarına yazılır.' },
  { a: 'kullaniciBasiLimit', l: 'Kişi başı kupon sınırı', t: 'sayi', y: 'Kupon kampanyaları için.' },
  { a: 'toplamLimit', l: 'Toplam kupon sınırı', t: 'sayi', y: '0 = sınırsız' },
  { a: 'kuponGecerlilikGun', l: 'Kupon geçerliliği (gün)', t: 'sayi' },
  { a: 'urunId', l: 'Sayaç ürünü', t: 'secim', s: [['', '—'], ...urunSecenekleri()], y: 'Sadakat sayacı için.' },
  { a: 'gerekenAdet', l: 'Kaç adette hediye', t: 'sayi', y: 'Örn. 5 waffle' },
  { a: 'hediyeAdi', l: 'Hediye', t: 'metin', p: '1 kruvasan hediye' },
  { a: 'kosullar', l: 'Koşullar', t: 'uzun' },
];

async function kampanyalarCiz(k) {
  const kullanim = (await get(ref(db, 'club/kampanyaKullanim')).catch(() => null))?.val() || {};
  const TUR = { bilgi: 'Duyuru', kupon: 'Kupon', sayac: 'Sadakat sayacı' };
  const bugun = gun();
  const liste = Object.entries(D.kampanyalar).sort((a, b) => sayi(a[1].sira, 99) - sayi(b[1].sira, 99));
  k.innerHTML = `<div class="bc-blok"><h3>Kampanyalar</h3><p class="aciklama">Sınırsız kampanya oluşturabilirsin. <b>Duyuru</b>: uygulamada gösterilir. <b>Kupon</b>: müşteri tek dokunuşla kupon alır, kasada QR ile kullanılır. <b>Sadakat sayacı</b>: "5 waffle alana 1 kruvasan" gibi; kasada ürün girildikçe sayaç ilerler, dolunca kupon otomatik verilir.</p>
    ${liste.length ? liste.map(([id, c]) => {
      const bitti = c.bitis && bugun > c.bitis;
      const durum = c.aktif === false ? '<span class="bc-etiket gri">Pasif</span>' : bitti ? '<span class="bc-etiket gri">Süresi doldu</span>' : '<span class="bc-etiket yesil">Yayında</span>';
      return `<div class="bc-liste-satir"><div class="emo">${g(c.emoji || '📣')}</div><div class="bilgi"><b>${g(c.baslik)}</b>${durum}${c.vitrin ? '<span class="bc-etiket">Vitrin</span>' : ''}
        <small>${TUR[c.tur] || c.tur} · ${c.baslangic || '…'} → ${c.bitis || '…'}${c.tur === 'kupon' ? ` · ${bicim(kullanim[id]?.toplam || Object.values(kullanim[id]?.uyeler || {}).reduce((t, x) => t + sayi(x), 0))} kupon alındı` : ''}</small></div>
        <button class="bc-btn ikincil" data-duzenle="${g(id)}">Düzenle</button></div>`;
    }).join('') : '<div class="bc-bos">Henüz kampanya yok.</div>'}
    <div class="bc-butonlar"><button class="bc-btn" data-duzenle="">+ Yeni kampanya</button></div></div><div id="bc-kamp-form"></div>`;
  k.onclick = (e) => {
    const b = e.target.closest('[data-duzenle]');
    if (!b) return;
    const id = b.dataset.duzenle;
    const veri = id ? D.kampanyalar[id] : { tur: 'bilgi', aktif: true, kullaniciBasiLimit: 1, toplamLimit: 0, kuponGecerlilikGun: 7, gerekenAdet: 5, sira: liste.length + 1, baslangic: bugun };
    const f = $('#bc-kamp-form');
    f.innerHTML = `<div class="bc-blok"><h3>${id ? 'Kampanyayı düzenle' : 'Yeni kampanya'}</h3>${formHtml(KAMPANYA_ALANLARI(), veri, 'km')}
      <div class="bc-butonlar"><button class="bc-btn" id="km-kaydet">Kaydet</button>${id ? '<button class="bc-btn tehlike" id="km-sil">Sil</button>' : ''}<button class="bc-btn ikincil" id="km-vazgec">Vazgeç</button></div></div>`;
    f.scrollIntoView({ behavior: 'smooth' });
    $('#km-vazgec').onclick = () => (f.innerHTML = '');
    $('#km-kaydet').onclick = (ev) => calistir(ev.target, async () => {
      const v = formOku(KAMPANYA_ALANLARI(), f, 'km');
      if (!v.baslik) throw new Error('Başlık gerekli.');
      if (v.baslangic && v.bitis && v.bitis < v.baslangic) throw new Error('Bitiş tarihi başlangıçtan önce olamaz.');
      if (v.tur === 'sayac' && (!v.urunId || !(v.gerekenAdet > 0) || !v.hediyeAdi)) throw new Error('Sadakat sayacı için ürün, adet ve hediye gerekli.');
      await set(ref(db, 'club/kampanyalar/' + (id || yeniId(v.baslik))), v);
      f.innerHTML = '';
    }, 'Kampanya kaydedildi ✓');
    const sil = $('#km-sil');
    if (sil) sil.onclick = (ev) => { if (confirm('Kampanya silinsin mi? Verilmiş kuponlar geçerli kalır.')) calistir(ev.target, async () => { await remove(ref(db, 'club/kampanyalar/' + id)); f.innerHTML = ''; }, 'Kampanya silindi'); };
  };
}

// ---------- Seviyeler ----------
function seviyelerCiz(k) {
  const liste = Object.entries(D.ayarlar.seviyeler || {}).sort((a, b) => sayi(a[1].minPuan) - sayi(b[1].minPuan));
  const satir = (id, s) => `<tr data-id="${g(id)}"><td><input data-f="isim" value="${g(s.isim)}"></td><td style="width:130px"><input data-f="minPuan" type="number" value="${sayi(s.minPuan)}"></td><td style="width:110px"><input data-f="puanCarpani" type="number" step="0.05" value="${sayi(s.puanCarpani, 1)}"></td><td><input data-f="avantajlar" value="${g(s.avantajlar || '')}"></td><td style="width:60px"><button class="bc-btn tehlike" data-sil>Sil</button></td></tr>`;
  k.innerHTML = `<div class="bc-blok"><h3>VIP üyelik seviyeleri</h3><p class="aciklama">Müşterinin seviyesi, şimdiye kadar <b>kazandığı toplam alışveriş puanına</b> göre otomatik belirlenir (harcadığı puan düşmez). <b>Puan çarpanı</b>: o seviyedeki müşteri alışverişte bu katsayıyla puan kazanır (1,25 = %25 fazla). Seviyeye özel kampanya ve ödüller, kampanya/ödül formlarından seçilir.</p>
    <div class="bc-tablo-kap"><table class="bc-tablo" id="bc-sev"><tr><th>Seviye adı</th><th>Gereken toplam puan</th><th>Puan çarpanı</th><th>Avantajlar (müşteriye gösterilir)</th><th></th></tr>${liste.map(([id, s]) => satir(id, s)).join('')}</table></div>
    <div class="bc-butonlar"><button class="bc-btn ikincil" id="sev-ekle">+ Seviye ekle</button><button class="bc-btn" id="sev-kaydet">Kaydet</button></div></div>`;
  $('#sev-ekle').onclick = () => $('#bc-sev').insertAdjacentHTML('beforeend', satir(yeniId('seviye'), { isim: '', minPuan: 0, puanCarpani: 1 }));
  $('#bc-sev').onclick = (e) => { if (e.target.closest('[data-sil]')) e.target.closest('tr').remove(); };
  $('#sev-kaydet').onclick = (e) => calistir(e.target, async () => {
    const yeni = {};
    let sira = 1;
    k.querySelectorAll('#bc-sev tr[data-id]').forEach((tr) => {
      const isim = tr.querySelector('[data-f=isim]').value.trim();
      if (!isim) return;
      yeni[tr.dataset.id] = { isim, minPuan: sayi(tr.querySelector('[data-f=minPuan]').value), puanCarpani: sayi(tr.querySelector('[data-f=puanCarpani]').value, 1) || 1, avantajlar: tr.querySelector('[data-f=avantajlar]').value.trim(), sira: sira++ };
    });
    if (!Object.values(yeni).some((s) => s.minPuan === 0)) throw new Error('En az bir seviyenin gereken puanı 0 olmalı (başlangıç seviyesi).');
    await set(ref(db, 'club/ayarlar/seviyeler'), yeni);
  }, 'Seviyeler kaydedildi ✓ (müşteri seviyeleri bir sonraki alışverişte güncellenir)');
}

// ---------- Bahçe ----------
function bahceCiz(k) {
  k.innerHTML = '';
  ayarBlogu(k, {
    baslik: '🌱 Bella Garden — çilek tarlası', dal: 'bahce',
    aciklama: 'Müşteri tohum eker, sular, olgunlaşınca hasat eder ve oyun puanı kazanır. Tüm süreler ve ödüller buradan ayarlanır.',
    alanlar: [
      { a: 'aktif', l: 'Bahçe açık', t: 'onay' },
      { a: 'sezonAdi', l: 'Sezon adı', t: 'metin', p: 'Bahar Bahçesi' },
      { a: 'tema', l: 'Sezon teması', t: 'secim', s: [['bahar', 'Bahar'], ['yaz', 'Yaz'], ['sonbahar', 'Sonbahar'], ['kis', 'Kış']] },
      { a: 'parselSayisi', l: 'Parsel sayısı', t: 'sayi', y: 'Yeni üyelerde geçerli.' },
      { a: 'buyumeSuresiSaat', l: 'Büyüme süresi (saat, 0.5 = 30 dk)', t: 'sayi' },
      { a: 'gerekenSulama', l: 'Olgunlaşma için sulama sayısı', t: 'sayi' },
      { a: 'sulamaAraligiSaat', l: 'İki sulama arası (saat)', t: 'sayi' },
      { a: 'gunlukSulamaHakki', l: 'Günlük sulama hakkı', t: 'sayi' },
      { a: 'hasatPuani', l: 'Hasat başına oyun puanı', t: 'sayi' },
      { a: 'yeniUyeTohum', l: 'Yeni üyeye tohum', t: 'sayi' },
      { a: 'alisverisBasinaTohum', l: 'Her alışverişte tohum', t: 'sayi' },
      { a: 'tohumFiyatiOyunPuani', l: 'Tohum fiyatı (oyun puanı)', t: 'sayi', y: '0 = oyun puanıyla tohum satışı kapalı' },
    ],
  });
}

// ---------- Oyunlar ----------
function oyunlarCiz(k) {
  k.innerHTML = '';
  ayarBlogu(k, { baslik: 'Genel oyun limiti', dal: 'oyunlar', aciklama: 'Bir müşterinin bir günde skorlu oyunlardan (hafıza, toplama, eşleştirme) kazanabileceği toplam oyun puanı.', alanlar: [{ a: 'gunlukToplamLimit', l: 'Günlük toplam limit', t: 'sayi' }] });
  for (const [id, ad] of [['hafiza', 'Waffle hafıza kartları'], ['toplama', 'Çilek toplama'], ['eslestirme', 'Çilek eşleştirme']]) {
    ayarBlogu(k, {
      baslik: '🎮 ' + ad, dal: 'oyunlar.' + id,
      aciklama: 'Skor × puan çarpanı = kazanılan puan; oyun başı ve günlük limitle sınırlanır. Minimum süre, hızlı/hileli bitirmeyi engeller.',
      alanlar: [
        { a: 'aktif', l: 'Oyun açık', t: 'onay' }, { a: 'isim', l: 'Oyunun adı', t: 'metin' }, { a: 'puanCarpani', l: 'Puan çarpanı', t: 'sayi' },
        { a: 'oyunBasiMax', l: 'Oyun başı en fazla puan', t: 'sayi' }, { a: 'gunlukLimit', l: 'Bu oyun günlük limit', t: 'sayi' }, { a: 'minSureSn', l: 'Minimum oyun süresi (sn)', t: 'sayi' },
      ],
    });
  }
  for (const [id, ad, alan] of [['cark', '🎡 Günlük şans çarkı', 'dilimler'], ['kutu', '🎁 Sürpriz hediye kutusu', 'icerik']]) {
    const c = ayar('oyunlar.' + id) || {};
    const satir = (sid, d) => `<tr data-id="${g(sid)}"><td><input data-f="etiket" value="${g(d.etiket)}"></td><td style="width:150px"><select data-f="tur" style="width:100%;border:1px solid var(--soft);border-radius:8px;padding:6px">${[['oyunPuani', 'Oyun puanı'], ['tohum', 'Tohum'], ['bos', 'Boş (pas)']].map(([v, e]) => `<option value="${v}" ${d.tur === v ? 'selected' : ''}>${e}</option>`).join('')}</select></td><td style="width:100px"><input data-f="miktar" type="number" value="${sayi(d.miktar)}"></td><td style="width:100px"><input data-f="agirlik" type="number" value="${sayi(d.agirlik)}"></td><td style="width:60px"><button class="bc-btn tehlike" data-sil>Sil</button></td></tr>`;
    k.insertAdjacentHTML('beforeend', `<div class="bc-blok" id="blk-${id}"><h3>${ad}</h3><p class="aciklama">Günde 1 hak. <b>Ağırlık</b> = çıkma olasılığı (ağırlığı yüksek olan daha sık çıkar). Örn. ağırlıklar 30/20/50 ise ilk dilim %30 çıkar.</p>
      <label class="bc-onay" style="padding-top:0;margin-bottom:8px"><input type="checkbox" data-f="aktif" ${c.aktif !== false ? 'checked' : ''}> Açık</label>
      <div class="bc-alan" style="max-width:320px;margin-bottom:10px"><label>Adı</label><input type="text" data-f="isim" value="${g(c.isim || '')}"></div>
      <div class="bc-tablo-kap"><table class="bc-tablo" data-tablo><tr><th>Etiket</th><th>Tür</th><th>Miktar</th><th>Ağırlık</th><th></th></tr>${Object.entries(c[alan] || {}).map(([sid, d]) => satir(sid, d)).join('')}</table></div>
      <div class="bc-butonlar"><button class="bc-btn ikincil" data-ekle>+ Dilim ekle</button><button class="bc-btn" data-kaydet>Kaydet</button></div></div>`);
    const blok = document.getElementById('blk-' + id);
    blok.querySelector('[data-ekle]').onclick = () => blok.querySelector('[data-tablo]').insertAdjacentHTML('beforeend', satir(yeniId('d'), { etiket: '', tur: 'oyunPuani', miktar: 10, agirlik: 10 }));
    blok.querySelector('[data-tablo]').onclick = (e) => { if (e.target.closest('[data-sil]')) e.target.closest('tr').remove(); };
    blok.querySelector('[data-kaydet]').onclick = (e) => calistir(e.target, async () => {
      const dilimler = {};
      blok.querySelectorAll('tr[data-id]').forEach((tr) => {
        const etiket = tr.querySelector('[data-f=etiket]').value.trim();
        if (!etiket) return;
        dilimler[tr.dataset.id] = { etiket, tur: tr.querySelector('[data-f=tur]').value, miktar: sayi(tr.querySelector('[data-f=miktar]').value), agirlik: sayi(tr.querySelector('[data-f=agirlik]').value) };
      });
      if (!Object.values(dilimler).some((d) => d.agirlik > 0)) throw new Error('En az bir dilimin ağırlığı 0\'dan büyük olmalı.');
      await set(ref(db, `club/ayarlar/oyunlar/${id}`), { aktif: blok.querySelector('[data-f=aktif]').checked, isim: blok.querySelector('[data-f=isim]').value.trim() || ad, [alan]: dilimler });
    }, 'Kaydedildi ✓');
  }
}

// ---------- Davet & hediyeler ----------
function hediyelerCiz(k) {
  k.innerHTML = '';
  ayarBlogu(k, {
    baslik: '💌 Arkadaşını davet et', dal: 'davet',
    aciklama: 'Davet edilen kişi üye olup kasada <b>ilk alışverişini</b> yaptığında iki tarafa alışveriş puanı verilir. Sahte hesap koruması: bonus yalnızca gerçek alışverişte, kendi koduyla davet yasak, kişi başı davet sınırı var.',
    alanlar: [{ a: 'aktif', l: 'Davet programı açık', t: 'onay' }, { a: 'davetEdenPuan', l: 'Davet edene puan', t: 'sayi' }, { a: 'davetEdilenPuan', l: 'Davet edilene puan', t: 'sayi' }, { a: 'kisiBasiMaxDavet', l: 'Kişi başı en fazla davet', t: 'sayi' }],
  });
  ayarBlogu(k, {
    baslik: '👋 Hoş geldin hediyesi', dal: 'hosgeldin', aciklama: 'İlk üyelikte verilir. Hediye açıklaması boşsa kupon verilmez, yalnızca oyun puanı verilir.',
    alanlar: [{ a: 'aktif', l: 'Açık', t: 'onay' }, { a: 'oyunPuani', l: 'Oyun puanı bonusu', t: 'sayi' }, { a: 'hediyeAciklama', l: 'Hoş geldin kuponu', t: 'metin', p: 'İlk alışverişe %10 indirim', genis: true }, { a: 'gecerlilikGun', l: 'Kupon geçerliliği (gün)', t: 'sayi' }],
  });
  ayarBlogu(k, {
    baslik: '🎂 Doğum günü hediyesi', dal: 'dogumGunu', aciklama: 'Müşteri doğum gününde uygulamayı açtığında yılda bir kez kupon olarak verilir.',
    alanlar: [{ a: 'aktif', l: 'Açık', t: 'onay' }, { a: 'hediyeAciklama', l: 'Hediye', t: 'metin', genis: true }, { a: 'gecerlilikGun', l: 'Kupon geçerliliği (gün)', t: 'sayi' }],
  });
  ayarBlogu(k, {
    baslik: '📅 Günlük giriş ödülü', dal: 'gunlukGiris', aciklama: 'Müşteri uygulamayı her gün ilk açtığında verilir.',
    alanlar: [{ a: 'aktif', l: 'Açık', t: 'onay' }, { a: 'oyunPuani', l: 'Oyun puanı', t: 'sayi' }, { a: 'tohum', l: 'Tohum', t: 'sayi' }],
  });
}

// ---------- Üyeler ----------
async function uyelerCiz(k) {
  k.innerHTML = '<div class="bc-blok"><div class="bc-bos">Üyeler yükleniyor…</div></div>';
  const uyeler = (await get(ref(db, 'club/uyeler'))).val() || {};
  const sev = D.ayarlar?.seviyeler || {};
  const liste = Object.entries(uyeler).map(([uid, u]) => ({ uid, ...u })).sort((a, b) => sayi(b.kayit) - sayi(a.kayit));
  k.innerHTML = `<div class="bc-blok"><h3>Üyeler (${bicim(liste.length)})</h3><input class="bc-ara" id="bc-uye-ara" placeholder="İsim veya e-posta ara…">
    <div class="bc-tablo-kap"><table class="bc-tablo" id="bc-uye-tablo"></table></div></div><div id="bc-uye-detay"></div>`;
  const tablo = (filtre = '') => {
    const f = filtre.toLocaleLowerCase('tr');
    const s = liste.filter((u) => !f || (u.ad || '').toLocaleLowerCase('tr').includes(f) || (u.email || '').toLowerCase().includes(f)).slice(0, 200);
    $('#bc-uye-tablo').innerHTML = `<tr><th>Üye</th><th>Seviye</th><th>Alışveriş p.</th><th>Oyun p.</th><th>Alışveriş</th><th>Kayıt</th><th>Son giriş</th><th></th></tr>` +
      (s.map((u) => `<tr><td><b>${g(u.ad)}</b><br><small style="color:var(--muted)">${g(u.email || '')}</small></td><td>${g(sev[u.seviye]?.isim || u.seviye)}</td><td>${bicim(u.alisverisPuani)}</td><td>${bicim(u.oyunPuani)}</td><td>${bicim(u.alisverisSayisi)}</td><td>${tarih(u.kayit).split(' ').slice(0, 3).join(' ')}</td><td>${u.sonGiris ? tarih(u.sonGiris) : '—'}</td><td><button class="bc-btn ikincil" data-uye="${g(u.uid)}">Detay</button></td></tr>`).join('') || '<tr><td colspan="8" class="bc-bos">Üye bulunamadı.</td></tr>');
  };
  tablo();
  $('#bc-uye-ara').oninput = (e) => tablo(e.target.value);
  k.onclick = async (e) => {
    const b = e.target.closest('[data-uye]');
    if (!b) return;
    const uid = b.dataset.uye;
    const u = uyeler[uid];
    const [h, kp] = await Promise.all([get(query(ref(db, 'club/hareketler/' + uid), limitToLast(40))), get(ref(db, 'club/kuponlar/' + uid))]);
    const hareket = Object.values(h.val() || {}).sort((a, c) => c.zaman - a.zaman);
    const kupon = Object.values(kp.val() || {}).sort((a, c) => c.olusturma - a.olusturma);
    const d = $('#bc-uye-detay');
    d.innerHTML = `<div class="bc-blok"><h3>${g(u.ad)} <span class="bc-etiket">${g(sev[u.seviye]?.isim || u.seviye)}</span></h3>
      <p class="aciklama">${g(u.email || '')} · Doğum günü: ${g(u.dogumGunu || '—')} · Davet kodu: ${g(u.davetKodu)} · Davet ettiği: ${bicim(u.davetSayisi)} · Toplam kazanılan: ${bicim(u.toplamKazanilanAlisveris)} · Tohum: ${bicim(u.tohum)} · Pazarlama izni: ${u.pazarlamaIzni ? 'Evet' : 'Hayır'}</p>
      <h3 style="margin-top:12px">Puan düzelt</h3><p class="aciklama">Hatalı yüklemeleri düzeltmek için. Eksi değer puan düşer. Her düzeltme açıklamasıyla kayıt altına alınır.</p>
      <div class="bc-form"><div class="bc-alan"><label>Hesap</label><select id="pd-hesap"><option value="alisveris">Alışveriş puanı</option><option value="oyun">Oyun puanı</option><option value="tohum">Tohum</option></select></div>
      <div class="bc-alan"><label>Miktar (+/−)</label><input type="number" id="pd-miktar"></div><div class="bc-alan genis"><label>Açıklama</label><input type="text" id="pd-aciklama" placeholder="Örn. kasada yanlış ürün seçildi"></div></div>
      <div class="bc-butonlar"><button class="bc-btn" id="pd-kaydet">Düzeltmeyi uygula</button></div>
      <h3 style="margin-top:16px">Kuponlar</h3>${kupon.length ? `<table class="bc-tablo"><tr><th>Kupon</th><th>Kod</th><th>Durum</th><th>Son kullanma</th></tr>${kupon.map((c) => `<tr><td>${g(c.isim)}</td><td><code>${g(c.kod)}</code></td><td>${c.durum === 'kullanildi' ? 'Kullanıldı' : c.sonKullanma < Date.now() ? 'Süresi doldu' : 'Aktif'}</td><td>${tarih(c.sonKullanma)}</td></tr>`).join('')}</table>` : '<div class="bc-bos">Kupon yok.</div>'}
      <h3 style="margin-top:16px">Son hareketler</h3>${hareket.length ? `<table class="bc-tablo"><tr><th>Zaman</th><th>Açıklama</th><th>Hesap</th><th>Miktar</th></tr>${hareket.map((x) => `<tr><td>${tarih(x.zaman)}</td><td>${g(x.aciklama)}</td><td>${x.hesap}</td><td style="color:${x.miktar > 0 ? 'var(--green)' : 'var(--red)'};font-weight:600">${x.miktar > 0 ? '+' : ''}${bicim(x.miktar)}</td></tr>`).join('')}</table>` : '<div class="bc-bos">Hareket yok.</div>'}</div>`;
    d.scrollIntoView({ behavior: 'smooth' });
    $('#pd-kaydet').onclick = (ev) => calistir(ev.target, () => sunucu('puanDuzelt', { uid, hesap: $('#pd-hesap').value, miktar: Number($('#pd-miktar').value), aciklama: $('#pd-aciklama').value }), 'Düzeltme uygulandı ✓');
  };
}

// ---------- Raporlar ----------
async function raporlarCiz(k) {
  k.innerHTML = '<div class="bc-blok"><div class="bc-bos">Rapor hazırlanıyor…</div></div>';
  const baslangic = Date.now() - 30 * 86400e3;
  const sn = await get(query(ref(db, 'club/alisverisler'), limitToLast(5000)));
  const liste = Object.values(sn.val() || {}).filter((a) => a.zaman >= baslangic);
  const gunluk = {};
  const urun = {};
  const musteri = new Set();
  for (const a of liste) {
    const gg = gun(a.zaman);
    gunluk[gg] = gunluk[gg] || { adet: 0, puan: 0, tutar: 0, musteri: new Set() };
    gunluk[gg].adet++; gunluk[gg].puan += sayi(a.puan); gunluk[gg].tutar += sayi(a.tutar); gunluk[gg].musteri.add(a.uid);
    musteri.add(a.uid);
    for (const x of a.kalemler || []) { urun[x.isim] = (urun[x.isim] || 0) + sayi(x.adet); }
  }
  const gunler = Object.entries(gunluk).sort((a, b) => b[0].localeCompare(a[0]));
  const urunler = Object.entries(urun).sort((a, b) => b[1] - a[1]);
  const csv = () => {
    const satirlar = [['Tarih', 'Alışveriş sayısı', 'Tekil müşteri', 'Yüklenen puan', 'Tutar (₺)'], ...gunler.map(([gg, v]) => [gg, v.adet, v.musteri.size, v.puan, v.tutar])];
    const blob = new Blob(['﻿' + satirlar.map((s) => s.join(';')).join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `bella-club-rapor-${gun()}.csv`; a.click();
  };
  k.innerHTML = `<div class="bc-kartlar">
      <div class="bc-stat"><span>Son 30 gün üye alışverişi</span><b>${bicim(liste.length)}</b></div>
      <div class="bc-stat"><span>Alışveriş yapan üye</span><b>${bicim(musteri.size)}</b></div>
      <div class="bc-stat"><span>Yüklenen puan</span><b>${bicim(liste.reduce((t, a) => t + sayi(a.puan), 0))}</b></div>
      <div class="bc-stat"><span>Girilen tutar</span><b>${bicim(liste.reduce((t, a) => t + sayi(a.tutar), 0))} ₺</b></div></div>
    <div class="bc-blok"><h3>Günlük üye alışverişleri</h3><p class="aciklama">Kasada QR okutularak kaydedilen alışverişler (son 30 gün).</p>
      ${gunler.length ? `<div class="bc-tablo-kap"><table class="bc-tablo"><tr><th>Tarih</th><th>Alışveriş</th><th>Tekil müşteri</th><th>Puan</th><th>Tutar</th></tr>${gunler.map(([gg, v]) => `<tr><td>${gg}</td><td>${v.adet}</td><td>${v.musteri.size}</td><td>${bicim(v.puan)}</td><td>${bicim(v.tutar)} ₺</td></tr>`).join('')}</table></div>` : '<div class="bc-bos">Henüz veri yok.</div>'}
      <div class="bc-butonlar"><button class="bc-btn ikincil" id="bc-csv" ${gunler.length ? '' : 'disabled'}>Excel için indir (CSV)</button></div></div>
    <div class="bc-blok"><h3>En çok alınan ürünler (üyeler)</h3>${urunler.length ? `<table class="bc-tablo"><tr><th>Ürün</th><th>Adet</th></tr>${urunler.map(([i, a]) => `<tr><td>${g(i)}</td><td>${bicim(a)}</td></tr>`).join('')}</table>` : '<div class="bc-bos">Henüz veri yok.</div>'}</div>`;
  const c = $('#bc-csv');
  if (c) c.onclick = csv;
}

// ---------- Personel ----------
function personelCiz(k) {
  const liste = Object.entries(D.personel);
  k.innerHTML = `<div class="bc-blok"><h3>Personel hesapları</h3><p class="aciklama"><b>Personel</b>: kasa ve garson ekranını kullanır (QR okutma, puan yükleme, kupon kullandırma). <b>Yönetici</b>: bu paneli de kullanır. Kaldırılan kişinin oturumu kapatılır.</p>
    ${liste.length ? liste.map(([uid, p]) => `<div class="bc-liste-satir"><div class="emo">${p.rol === 'admin' ? '👑' : '🧑‍🍳'}</div><div class="bilgi"><b>${g(p.ad || p.email)}</b><span class="bc-etiket">${p.rol === 'admin' ? 'Yönetici' : 'Personel'}</span><small>Kullanıcı adı: ${g(kullaniciAdiGoster(p.email))} · eklenme ${tarih(p.eklenme)}</small></div><button class="bc-btn tehlike" data-kaldir="${g(uid)}">Kaldır</button></div>`).join('') : '<div class="bc-bos">Panelden eklenmiş personel yok.</div>'}</div>
    <div class="bc-blok"><h3>Yeni personel ekle</h3><div class="bc-form">
      <div class="bc-alan"><label>Ad</label><input type="text" id="ps-ad"></div>
      <div class="bc-alan"><label>Kullanıcı adı</label><input type="text" id="ps-email" autocapitalize="none" placeholder="örn. kasa1"></div>
      <div class="bc-alan"><label>Şifre (en az 8 karakter)</label><input type="password" id="ps-sifre" autocomplete="new-password"></div>
      <div class="bc-alan"><label>Yetki</label><select id="ps-rol"><option value="personel">Personel (kasa/garson)</option><option value="admin">Yönetici</option></select></div></div>
      <div class="bc-butonlar"><button class="bc-btn" id="ps-ekle">Personeli ekle</button></div></div>`;
  $('#ps-ekle').onclick = (e) => calistir(e.target, async () => {
    const kad = $('#ps-email').value.trim().toLowerCase();
    if (!kad.includes('@') && !/^[a-z0-9._-]{3,30}$/.test(kad)) throw new Error('Kullanıcı adı 3-30 karakter olmalı; yalnızca harf, rakam, nokta, tire (Türkçe karakter olmadan).');
    await personelEkle({ ad: $('#ps-ad').value.trim(), email: girisEposta(kad), sifre: $('#ps-sifre').value, rol: $('#ps-rol').value });
    $('#ps-sifre').value = '';
  }, 'Personel eklendi ✓ Şifreyi kendisine güvenli şekilde ilet.');
  k.onclick = (e) => {
    const b = e.target.closest('[data-kaldir]');
    if (b && confirm('Bu kişinin yetkisi kaldırılsın mı?')) calistir(b, () => personelSil(b.dataset.kaldir), 'Yetki kaldırıldı');
  };
}

// Personel hesabı sunucu fonksiyonu olmadan açılır: ikinci bir Firebase örneğiyle hesap oluşturulur,
// böylece yöneticinin kendi oturumu kapanmaz. Yetki, veritabanı kurallarının izin verdiği şekilde yönetici tarafından yazılır.
async function personelEkle({ ad, email, sifre, rol }) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Geçerli bir kullanıcı adı gir.');
  if (sifre.length < 8) throw new Error('Şifre en az 8 karakter olmalı.');
  const ikincil = getApps().find((a) => a.name === 'personel-ekle') || initializeApp(firebaseConfig, 'personel-ekle');
  const ikAuth = getAuth(ikincil);
  let uid;
  try {
    uid = (await createUserWithEmailAndPassword(ikAuth, email, sifre)).user.uid;
  } catch (e) {
    if (e.code === 'auth/email-already-in-use') {
      // Hesap zaten varsa şifresiyle doğrulanıp yetki verilir
      try { uid = (await signInWithEmailAndPassword(ikAuth, email, sifre)).user.uid; } catch (_) {
        throw new Error('Bu kullanıcı adı zaten kayıtlı ve şifre uyuşmuyor. Kişinin kendi şifresini gir.');
      }
    } else if (e.code === 'auth/weak-password') throw new Error('Şifre çok zayıf.');
    else throw new Error('Hesap oluşturulamadı: ' + (e.message || e.code));
  } finally {
    await signOut(ikAuth).catch(() => {});
  }
  const yeniRol = rol === 'admin' ? 'admin' : 'personel';
  await set(ref(db, `roller/${uid}`), yeniRol);
  await set(ref(db, `club/personel/${uid}`), { email, ad, rol: yeniRol, eklenme: Date.now(), ekleyen: auth.currentUser?.uid || '' });
}

async function personelSil(uid) {
  if (uid === auth.currentUser?.uid) throw new Error('Kendi yetkini kaldıramazsın.');
  await remove(ref(db, `roller/${uid}`));
  await remove(ref(db, `club/personel/${uid}`));
}

// ---------- Bildirim ----------
function bildirimCiz(k) {
  k.innerHTML = `<div class="bc-blok"><h3>Üyelere bildirim gönder</h3><p class="aciklama">Mesaj, üyelerin Bella Club uygulamasındaki bildirim kutusuna düşer. Kampanya bildirimlerini kapatmış üyelere gönderilmez (KVKK / izin).</p>
    <div class="bc-form"><div class="bc-alan genis"><label>Başlık</label><input type="text" id="bl-baslik" maxlength="80" placeholder="Bu hafta sonuna özel 🍓"></div>
    <div class="bc-alan genis"><label>Mesaj</label><textarea id="bl-mesaj" maxlength="300"></textarea></div>
    <div class="bc-alan"><label>Kime</label><select id="bl-seviye"><option value="">Tüm üyeler</option>${seviyeSecenekleri().map(([id, ad]) => `<option value="${g(id)}">Yalnızca ${g(ad)}</option>`).join('')}</select></div></div>
    <div class="bc-butonlar"><button class="bc-btn" id="bl-gonder">Gönder</button></div></div>`;
  $('#bl-gonder').onclick = (e) => {
    if (!confirm('Bildirim gönderilsin mi?')) return;
    calistir(e.target, async () => {
      const r = await sunucu('bildirimGonder', { baslik: $('#bl-baslik').value, mesaj: $('#bl-mesaj').value, seviye: $('#bl-seviye').value });
      bildir(`${r.gonderilen} üyeye gönderildi ✓`);
      $('#bl-baslik').value = ''; $('#bl-mesaj').value = '';
    });
  };
}

// ---------- Başlat ----------
window.bellaClubAc = function () {
  if (!D.basladi) {
    D.basladi = true;
    kabuk();
    const yeniden = () => { if (!document.activeElement?.closest('#bc-icerik input, #bc-icerik textarea, #bc-icerik select') && !$('#bc-odul-form')?.innerHTML && !$('#bc-kamp-form')?.innerHTML) ciz(); };
    onValue(ref(db, 'club/ayarlar'), (s) => { D.ayarlar = s.val(); yeniden(); });
    onValue(ref(db, 'club/oduller'), (s) => { D.oduller = s.val() || {}; if (D.aktifBolum === 'oduller') yeniden(); });
    onValue(ref(db, 'club/kampanyalar'), (s) => { D.kampanyalar = s.val() || {}; if (D.aktifBolum === 'kampanyalar') yeniden(); });
    onValue(ref(db, 'club/istatistik'), (s) => { D.istatistik = s.val() || {}; if (D.aktifBolum === 'genel') yeniden(); });
    onValue(ref(db, 'club/personel'), (s) => { D.personel = s.val() || {}; if (D.aktifBolum === 'personel') yeniden(); });
  }
  ciz();
};
