// Online sipariş sesi: garson ekranı ve admin paneli ("Sesi dene") aynı sesi çalar.
// Ayarlar veritabanında ayarlar/siparisSesi altında durur, admin → Ayarlar → "Sipariş Sesi"nden değiştirilir.

export const SES_VARSAYILAN = { aktif: true, tur: 'bip', seviye: 70, aralikSn: 1 };

export const SES_TURLERI = [
  ['bip', 'Bip-bip (kısa, dikkat çekici)'],
  ['zil', 'Kapı zili (ding-dong)'],
  ['melodi', 'Melodi (yumuşak, do-mi-sol)'],
  ['alarm', 'Alarm (yüksek, gürültülü ortam için)'],
];

// Her tür: [frekans, başlangıç sn, süre sn, dalga] notaları
const NOTALAR = {
  bip: [[880, 0, 0.2, 'sine'], [660, 0.2, 0.3, 'sine']],
  zil: [[784, 0, 0.7, 'sine'], [622, 0.45, 0.9, 'sine']],
  melodi: [[1046.5, 0, 0.45, 'sine'], [1318.5, 0.13, 0.45, 'sine'], [1568, 0.26, 0.65, 'sine']],
  alarm: [[988, 0, 0.18, 'square'], [740, 0.2, 0.18, 'square'], [988, 0.4, 0.18, 'square'], [740, 0.6, 0.18, 'square']],
};

// Ayarı varsayılanlarla tamamlar ve sınırlar içinde tutar
export function sesAyari(kayitli) {
  const a = { ...SES_VARSAYILAN, ...(kayitli || {}) };
  const seviye = Number(a.seviye);
  const aralik = Number(a.aralikSn);
  return {
    aktif: a.aktif !== false,
    tur: NOTALAR[a.tur] ? a.tur : SES_VARSAYILAN.tur,
    seviye: Number.isFinite(seviye) ? Math.min(100, Math.max(0, seviye)) : SES_VARSAYILAN.seviye,
    aralikSn: Number.isFinite(aralik) ? Math.min(60, Math.max(0, aralik)) : SES_VARSAYILAN.aralikSn,
  };
}

// Bir kez çalar. Süresini (sn) döner.
export function sesiBirKezCal(ctx, ayar) {
  const a = sesAyari(ayar);
  const notalar = NOTALAR[a.tur];
  const tepe = Math.max(0.0002, (a.seviye / 100) * (a.tur === 'alarm' ? 0.35 : 0.8));
  let bitis = 0;
  for (const [frekans, bas, sure, dalga] of notalar) {
    const t0 = ctx.currentTime + bas;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = dalga;
    osc.frequency.value = frekans;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(tepe, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + sure);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + sure);
    bitis = Math.max(bitis, bas + sure);
  }
  return bitis;
}

// Tek seferlik deneme (admin "Sesi dene")
export function sesiDene(ayar) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const sure = sesiBirKezCal(ctx, { ...ayar, aktif: true });
  setTimeout(() => { try { ctx.close(); } catch (_) { /* yoksay */ } }, (sure + 0.3) * 1000);
}
