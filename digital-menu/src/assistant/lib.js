import { BRAND_CONFIG } from '../config';

export const PIN_KEY = 'basla_assistant_pin';
export const CHAT_KEY = 'basla_assistant_chat_v3';
export const VOICE_KEY = 'basla_assistant_voice';
export const THEME_KEY = 'basla_assistant_theme';
export const ALERTS_KEY = 'basla_assistant_alerts';
export const SECTION_KEY = 'basla_assistant_section';
export const MAX_RECORD_SEC = 60;
export const LIVE_POLL_MS = 12000;

export const STATUS = {
  new: { label: 'جديد', tone: 'red', next: 'preparing', nextLabel: 'ابدأ التحضير' },
  preparing: { label: 'بيتحضّر', tone: 'amber', next: 'ready', nextLabel: 'جاهز' },
  ready: { label: 'جاهز للتسليم', tone: 'green', next: 'delivered', nextLabel: 'اتسلّم' },
  delivered: { label: 'اتسلّم', tone: 'muted' },
  cancelled: { label: 'ملغي', tone: 'muted' },
};
export const STATUS_KEYS = ['new', 'preparing', 'ready', 'delivered', 'cancelled'];
export const ACTIVE_KEYS = ['new', 'preparing', 'ready'];
export const TAKEAWAY = 'تيك أواي';

// sessionStorage ممكن يكون مقفول في بعض المتصفحات، فكل استخدام جوه try
export const store = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* تجاهل */ } },
  del(k) { try { sessionStorage.removeItem(k); } catch { /* تجاهل */ } },
};
// الإعدادات اللي بتفضل حتى بعد قفل المتصفح
export const local = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* تجاهل */ } },
};

export async function callApi(payload) {
  const url = BRAND_CONFIG.googleSheetApiUrl;
  if (!url) throw new Error('رابط Google Apps Script مش متظبط في config.js');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    // Apps Script بيرجّع صفحة HTML لما يحصل خطأ في السكريبت نفسه أو لما يخلص الحد اليومي
    const hint = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
    throw new Error(`رد غريب من Apps Script: ${hint || res.status}`);
  }
}

export const netError = (e) => (e?.message?.startsWith('رد غريب') ? e.message : 'مش قادر أوصل للسيرفر. اتأكد من النت.');

export const money = (n) => `${Math.round(Number(n || 0)).toLocaleString('en-US')} ج.م`;
export const num = (n) => Math.round(Number(n || 0)).toLocaleString('en-US');
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
export const itemLabel = (l) => (l.size ? `${l.name} (${l.size})` : l.name);
export const tableLabel = (t) => (/^\d+$/.test(String(t)) ? `طاولة ${t}` : String(t || '—'));

export function pctChange(cur, prev) {
  if (prev == null) return null;
  if (!prev) return cur ? 100 : 0;
  return Math.round(((cur - prev) / prev) * 100);
}

// ── المنيو: الصنف ومعاه اختيارات الحجم ─────────────────────────
// options: [{ name: '' | 'كبير', label: 'عادي' | 'كبير', price }] أو null
export function defaultOption(item, preferSize) {
  if (!item.options) return { name: '', label: '', price: item.price };
  return item.options.find((o) => o.name === (preferSize ?? '')) || item.options[0];
}

export function makeLine(item, option, qty = 1) {
  const o = option || defaultOption(item);
  return { name: item.name, category: item.category, size: o.name, qty, unit: o.price, sizes: item.options };
}

// أصناف الأوردر القديم بأسعار المنيو الحالية (لو الصنف اتشال بيتعلّم missing)
export function linesFromOrder(order, menuByName) {
  return (order.lines || []).map((l) => {
    const item = menuByName[l.name];
    if (!item) return { ...l, unit: 0, sizes: null, missing: true };
    const o = item.options ? item.options.find((x) => x.name === (l.size || '')) : null;
    return { name: l.name, category: item.category, size: l.size || '', qty: l.qty, unit: o ? o.price : item.price, sizes: item.options, extra: l.extra };
  });
}

export function addLine(lines, line) {
  const i = lines.findIndex((l) => l.name === line.name && (l.size || '') === (line.size || ''));
  if (i === -1) return [...lines, line];
  return lines.map((l, j) => (j === i ? { ...l, qty: l.qty + line.qty } : l));
}

export const linesTotal = (lines) => lines.reduce((s, l) => s + (l.unit || 0) * l.qty, 0);
export const linesPayload = (lines) => lines.filter((l) => l.qty > 0).map((l) => ({ name: l.name, size: l.size || '', qty: l.qty }));

// بحث بالعربي من غير ما يفرق في الهمزات والتاء المربوطة
export function norm(s) {
  return String(s || '').trim()
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[ً-ْ]/g, '').replace(/\s+/g, ' ');
}

// ── تسجيل الصوت: MediaRecorder بيطلع webm على كروم/أندرويد و mp4 على آيفون، والاتنين Gemini بيقبلهم
export function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// ── قراءة الرد بصوت (من المتصفح نفسه، ببلاش)
export function speak(text) {
  if (!('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\*\*/g, ''));
  const voices = window.speechSynthesis.getVoices();
  u.voice = voices.find((v) => v.lang === 'ar-EG') || voices.find((v) => v.lang?.startsWith('ar')) || null;
  u.lang = u.voice?.lang || 'ar-EG';
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}

export function stopSpeaking() {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

// ── رنة الأوردر الجديد: بتتعمل بالكود، فمش محتاجين ملف صوت
let audioCtx = null;
export function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* المتصفح مش بيدعم */ }
}

export function playChime() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  [[880, 0], [1320, 0.16], [1760, 0.32]].forEach(([f, d]) => {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + d);
    g.gain.exponentialRampToValueAtTime(0.35, t + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.5);
    o.connect(g).connect(audioCtx.destination);
    o.start(t + d);
    o.stop(t + d + 0.55);
  });
}

export function notify(title, body) {
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(title, { body, icon: BRAND_CONFIG.logo, tag: 'basla-order' });
      n.onclick = () => { window.focus(); n.close(); };
    }
  } catch { /* بعض المتصفحات بتمنع الإشعار من الصفحة */ }
}
