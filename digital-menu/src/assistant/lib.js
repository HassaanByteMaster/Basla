import { flushSync } from 'react-dom';
import { BRAND_CONFIG } from '../config';

export const PIN_KEY = 'basla_assistant_pin';
export const CHAT_KEY = 'basla_assistant_chat_v3';
export const VOICE_KEY = 'basla_assistant_voice';
export const THEME_KEY = 'basla_assistant_theme';
export const ALERTS_KEY = 'basla_assistant_alerts';
export const SECTION_KEY = 'basla_assistant_section';
export const SETTINGS_KEY = 'basla_device_settings';
export const OUTBOX_KEY = 'basla_outbox_v1';
export const BOOT_KEY = 'basla_boot_cache';
export const BRIEF_KEY = 'basla_brief_v1';
export const MAX_RECORD_SEC = 60;
export const LIVE_POLL_MS = 12000;

// حركة التيكت من عمود لعمود (View Transitions في كروم). من غيرها التحديث بيحصل عادي
export function viewTransition(update) {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduce || document.visibilityState !== 'visible') { update(); return; }
  document.startViewTransition(() => flushSync(update));
}

export const STATUS = {
  new: { label: 'جديد', tone: 'red', next: 'preparing', nextLabel: 'ابدأ التحضير' },
  preparing: { label: 'بيتحضّر', tone: 'amber', next: 'ready', nextLabel: 'جاهز' },
  ready: { label: 'جاهز للتسليم', tone: 'green', next: 'delivered', nextLabel: 'اتسلّم' },
  delivered: { label: 'اتسلّم', tone: 'muted' },
  cancelled: { label: 'ملغي', tone: 'muted' },
};
export const STATUS_KEYS = ['new', 'preparing', 'ready', 'delivered', 'cancelled'];
export const PAY_LABEL = { cash: 'كاش', vf: 'فودافون كاش', instapay: 'إنستاباي', card: 'فيزا' };
export const PAY_KEYS = ['cash', 'vf', 'instapay', 'card'];

// الصلاحيات جاية من السيرفر. لو السيرفر قديم (من غير perms) بنرجع للأدوار القديمة
const LEGACY_PERMS = {
  owner: null,
  cashier: ['app', 'chat', 'live', 'print', 'orders.view', 'orders.create', 'orders.edit', 'orders.status', 'orders.cancel', 'prices.view', 'customers.view'],
};
export function makeCan(boot) {
  if (!boot) return () => false;
  if (boot.perms) {
    const set = new Set(boot.perms);
    return (p) => set.has(p);
  }
  const legacy = LEGACY_PERMS[boot.role];
  return (p) => (legacy === null ? true : !!legacy?.includes(p));
}
export function hoursText(min) {
  if (!min || min < 60) return `${min || 0} د`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}س ${m}د` : `${h} ساعة`;
}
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
export const isNetworkFail = (e) => !e?.message?.startsWith('رد غريب');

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

// ── العملاء: نفس تنظيف الرقم اللي على السيرفر
export function normPhone(v) {
  let s = String(v ?? '')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/\D/g, '');
  if (s.startsWith('0020')) s = `0${s.slice(4)}`;
  else if (s.startsWith('20') && s.length === 12) s = `0${s.slice(2)}`;
  if (s.length === 10 && s[0] === '1') s = `0${s}`;
  return s.length >= 7 ? s.slice(0, 15) : '';
}
export const waLink = (phone) => `https://wa.me/2${normPhone(phone)}`;
export function agoText(days) {
  if (days == null) return '—';
  if (days === 0) return 'النهارده';
  if (days === 1) return 'امبارح';
  if (days < 30) return `من ${days} يوم`;
  const m = Math.round(days / 30);
  return m === 1 ? 'من شهر' : `من ${m} شهور`;
}

// ── إعدادات الجهاز ده (طباعة وتنبيهات): بتتحفظ على الجهاز نفسه
export const DEFAULT_SETTINGS = {
  paper: 80,
  autoPrintCashier: 'none', // none | kitchen | both
  autoKitchenIncoming: false,
  receiptFooter: 'شكراً لزيارتكم، مستنيينكم تاني 🧅',
};
export function loadSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(local.get(SETTINGS_KEY) || '{}') }; } catch { return { ...DEFAULT_SETTINGS }; }
}

// ── صندوق الأوردرات اللي مستنية النت
export const outbox = {
  all() { try { return JSON.parse(local.get(OUTBOX_KEY) || '[]'); } catch { return []; } },
  save(list) { local.set(OUTBOX_KEY, JSON.stringify(list)); return list; },
  add(item) { return outbox.save([...outbox.all(), { createdAt: Date.now(), ...item }]); },
  remove(id) { return outbox.save(outbox.all().filter((x) => x.clientId !== id)); },
  patch(id, changes) { return outbox.save(outbox.all().map((x) => (x.clientId === id ? { ...x, ...changes } : x))); },
  nextNo() { const n = Number(local.get('basla_outbox_no') || 0) + 1; local.set('basla_outbox_no', String(n)); return `A${n}`; },
};

// تصغير الصورة قبل الرفع (أقصى ضلع 1000 بكسل) عشان الرفع يبقى سريع
export async function shrinkImage(file, max = 1000) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.84));
  return { mimeType: 'image/jpeg', data: await blobToBase64(blob) };
}

export const todayKey = () => new Date().toLocaleDateString('en-CA');
export const nowIso = () => {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
