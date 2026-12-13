import { BRAND_CONFIG } from '../config';

export const PIN_KEY = 'basla_assistant_pin';
export const CHAT_KEY = 'basla_assistant_chat_v2';
export const VOICE_KEY = 'basla_assistant_voice';
export const THEME_KEY = 'basla_assistant_theme';
export const MAX_RECORD_SEC = 60;
export const LIVE_POLL_MS = 15000;

export const STATUS = {
  new: { label: 'جديد', tone: 'red', next: 'preparing', nextLabel: 'ابدأ التحضير' },
  preparing: { label: 'بيتحضّر', tone: 'amber', next: 'ready', nextLabel: 'جاهز' },
  ready: { label: 'جاهز للتسليم', tone: 'green', next: 'delivered', nextLabel: 'اتسلّم' },
  delivered: { label: 'اتسلّم', tone: 'muted' },
  cancelled: { label: 'ملغي', tone: 'muted' },
};

// sessionStorage ممكن يكون مقفول في بعض المتصفحات، فكل استخدام جوه try
export const store = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* تجاهل */ } },
  del(k) { try { sessionStorage.removeItem(k); } catch { /* تجاهل */ } },
};
// الثيم بيتفضل محفوظ حتى بعد قفل المتصفح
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

export const money = (n) => `${Math.round(Number(n || 0)).toLocaleString('en-US')} ج.م`;
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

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
