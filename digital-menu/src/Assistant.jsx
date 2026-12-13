import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, Loader2, LogOut, Lock, MessageSquarePlus, Mic, ReceiptText, Volume2, VolumeX, X } from 'lucide-react';
import { BRAND_CONFIG } from './config';
import './Assistant.css';

const PIN_KEY = 'basla_assistant_pin';
const CHAT_KEY = 'basla_assistant_chat';
const VOICE_KEY = 'basla_assistant_voice';
const MAX_RECORD_SEC = 60;

const SUGGESTIONS = [
  'بعنا كام النهارده؟',
  'إيه الطلبات اللي لسه مخلصتش؟',
  'سجّل: طاولة 3، 2 علبة لارج وطاجن فراخ',
  'اقترح أكل لـ 4 أفراد بـ 250 جنيه',
];

// sessionStorage ممكن يكون مقفول في بعض المتصفحات، فكل استخدام جوه try
const store = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* تجاهل */ } },
  del(k) { try { sessionStorage.removeItem(k); } catch { /* تجاهل */ } },
};

async function callApi(payload) {
  const url = BRAND_CONFIG.googleSheetApiUrl;
  if (!url) throw new Error('رابط Google Apps Script مش متظبط في config.js');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

const money = (n) => `${Number(n || 0).toLocaleString('en-US')} ج.م`;

// تنسيق بسيط: سطور جديدة و **عريض**
function RichText({ text }) {
  return text.split('\n').map((line, i) => (
    <p key={i}>
      {line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
        part.startsWith('**') && part.endsWith('**')
          ? <strong key={j}>{part.slice(2, -2)}</strong>
          : part
      )}
    </p>
  ));
}

// ── تسجيل الصوت: MediaRecorder بيطلع webm على كروم/أندرويد و mp4 على آيفون، والاتنين Gemini بيقبلهم
function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

function useRecorder(onAudio, onError) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const rec = useRef(null);

  const cleanup = () => {
    const r = rec.current;
    if (!r) return;
    clearInterval(r.timer);
    r.stream.getTracks().forEach((t) => t.stop());
    rec.current = null;
    setRecording(false);
    setSeconds(0);
  };

  const stop = (send = true) => {
    const r = rec.current;
    if (!r) return;
    r.send = send;
    if (r.media.state !== 'inactive') r.media.stop();
  };

  const start = async () => {
    if (rec.current) return;
    const mime = pickMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) {
      onError('المتصفح ده مش بيدعم تسجيل الصوت. جرّب كروم.');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      onError('محتاج إذن المايك. اسمح بيه من إعدادات المتصفح.');
      return;
    }
    const media = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    const startedAt = Date.now();
    media.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    media.onstop = async () => {
      const send = rec.current?.send;
      const type = media.mimeType || mime || 'audio/webm';
      cleanup();
      if (!send || Date.now() - startedAt < 600) return;
      const blob = new Blob(chunks, { type });
      onAudio({ mimeType: type, data: await blobToBase64(blob) });
    };
    rec.current = {
      media, stream, send: true,
      timer: setInterval(() => {
        const sec = Math.floor((Date.now() - startedAt) / 1000);
        setSeconds(sec);
        if (sec >= MAX_RECORD_SEC) stop(true);
      }, 250),
    };
    media.start();
    setRecording(true);
  };

  useEffect(() => () => stop(false), []);
  return { recording, seconds, start, stop };
}

// ── قراءة الرد بصوت (من المتصفح نفسه، ببلاش)
function speak(text) {
  if (!('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\*\*/g, ''));
  const voices = window.speechSynthesis.getVoices();
  u.voice = voices.find((v) => v.lang === 'ar-EG') || voices.find((v) => v.lang?.startsWith('ar')) || null;
  u.lang = u.voice?.lang || 'ar-EG';
  u.rate = 1.05;
  window.speechSynthesis.speak(u);
}

function Login({ onDone }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!pin || busy) return;
    setBusy(true); setErr('');
    try {
      const r = await callApi({ action: 'assistantLogin', pin });
      if (r.success) { store.set(PIN_KEY, pin); onDone(pin); }
      else setErr(r.error || 'الباسورد غلط.');
    } catch {
      setErr('مش قادر أوصل للسيرفر. اتأكد من النت.');
    } finally { setBusy(false); }
  };

  return (
    <div className="as-login">
      <form className="as-login__card" onSubmit={submit}>
        <img src={BRAND_CONFIG.logo} alt={BRAND_CONFIG.name} className="as-login__logo" />
        <h1>مساعد {BRAND_CONFIG.name}</h1>
        <p>للصاحب والكاشير بس</p>
        <label className="as-login__field">
          <Lock size={18} />
          <input
            type="password" inputMode="numeric" autoFocus placeholder="الباسورد"
            value={pin} onChange={(e) => setPin(e.target.value)}
          />
        </label>
        {err && <div className="as-login__err">{err}</div>}
        <button className="as-btn as-btn--primary" disabled={busy || !pin}>
          {busy ? <Loader2 size={18} className="as-spin" /> : 'دخول'}
        </button>
      </form>
    </div>
  );
}

function Ticket({ draft, state, orderId, onConfirm, onCancel }) {
  return (
    <div className={`as-ticket as-ticket--${state}`}>
      <div className="as-ticket__head">
        <span><ReceiptText size={16} /> ملخص الأوردر</span>
        <span className="as-ticket__table">طاولة {draft.table}</span>
      </div>
      <ul className="as-ticket__lines">
        {draft.lines.map((l, i) => (
          <li key={i}>
            <span className="as-ticket__qty">{l.qty}×</span>
            <span className="as-ticket__name">{l.name}{l.size && <em> ({l.size})</em>}</span>
            <span className="as-ticket__price">{money(l.total)}</span>
          </li>
        ))}
      </ul>
      {draft.note && <div className="as-ticket__note">ملاحظة: {draft.note}</div>}
      <div className="as-ticket__total"><span>الإجمالي</span><b>{money(draft.total)}</b></div>

      {state === 'pending' && (
        <div className="as-ticket__actions">
          <button className="as-btn as-btn--primary" onClick={onConfirm}><Check size={18} /> أكّد وابعته للمطبخ</button>
          <button className="as-btn as-btn--ghost" onClick={onCancel}><X size={18} /> إلغاء</button>
        </div>
      )}
      {state === 'sending' && <div className="as-ticket__status"><Loader2 size={16} className="as-spin" /> بيتسجل...</div>}
      {state === 'done' && <div className="as-ticket__stamp">اتسجّل · رقم {orderId}</div>}
      {state === 'cancelled' && <div className="as-ticket__status">اتلغى، متسجلش.</div>}
    </div>
  );
}

export default function Assistant() {
  const [pin, setPin] = useState(() => store.get(PIN_KEY));
  const [messages, setMessages] = useState(() => {
    try { return JSON.parse(store.get(CHAT_KEY)) || []; } catch { return []; }
  });
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef(null);

  useEffect(() => { store.set(CHAT_KEY, JSON.stringify(messages.slice(-40))); }, [messages]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  const logout = () => { store.del(PIN_KEY); setPin(null); };

  const patch = (id, changes) =>
    setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, ...changes } : m)));

  const [voiceOn, setVoiceOn] = useState(() => store.get(VOICE_KEY) === '1');
  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    store.set(VOICE_KEY, next ? '1' : '0');
    if (!next && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  };

  const say = (text) =>
    setMessages((ms) => [...ms, { id: crypto.randomUUID(), role: 'assistant', text, error: true }]);

  // بيبعت رسالة نصية أو صوتية، والصوتية بتتحول لنص على السيرفر
  const ask = async ({ message = '', audio = null }) => {
    if (busy) return;
    const history = messages.filter((m) => m.text).map((m) => ({ role: m.role, text: m.text }));
    const userId = crypto.randomUUID();
    setMessages((ms) => [...ms, { id: userId, role: 'user', text: message, voice: !!audio, pending: !!audio }]);
    setBusy(true);
    try {
      const r = await callApi({ action: 'assistantChat', pin, message, audio, history });
      if (r.code === 'AUTH') { logout(); return; }
      if (audio) {
        if (r.transcript) patch(userId, { text: r.transcript, pending: false });
        else setMessages((ms) => ms.filter((m) => m.id !== userId));
      }
      const reply = { id: crypto.randomUUID(), role: 'assistant', text: r.reply || r.error || 'حصلت مشكلة.', error: !r.success };
      if (r.draft) { reply.draft = r.draft; reply.ticket = 'pending'; }
      setMessages((ms) => [...ms, reply]);
      if (voiceOn && r.success) speak(reply.text);
    } catch {
      if (audio) setMessages((ms) => ms.filter((m) => m.id !== userId));
      say('مش قادر أوصل للسيرفر. جرّب تاني.');
    } finally { setBusy(false); }
  };

  const send = (text) => {
    const msg = (text ?? input).trim();
    if (!msg || busy) return;
    setInput('');
    ask({ message: msg });
  };

  const recorder = useRecorder((audio) => ask({ audio }), say);
  const startRecording = () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    recorder.start();
  };

  const confirm = async (m) => {
    patch(m.id, { ticket: 'sending' });
    try {
      const r = await callApi({ action: 'assistantConfirmOrder', pin, draftId: m.draft.id });
      if (r.code === 'AUTH') { logout(); return; }
      if (r.success) patch(m.id, { ticket: 'done', orderId: r.orderId });
      else {
        patch(m.id, { ticket: 'pending' });
        setMessages((ms) => [...ms, { id: crypto.randomUUID(), role: 'assistant', text: r.error, error: true }]);
      }
    } catch {
      patch(m.id, { ticket: 'pending' });
    }
  };

  if (!pin) return <Login onDone={setPin} />;

  return (
    <div className="as-app">
      <header className="as-head">
        <img src={BRAND_CONFIG.logo} alt="" className="as-head__logo" />
        <div className="as-head__title">
          <b>مساعد {BRAND_CONFIG.name}</b>
          <span><i className="as-dot" /> متوصل بشيت الطلبات</span>
        </div>
        <button className={`as-icon${voiceOn ? ' as-icon--on' : ''}`} onClick={toggleVoice} title={voiceOn ? 'اقفل قراءة الردود' : 'اقرا الردود بصوت'}>
          {voiceOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
        <button className="as-icon" onClick={() => setMessages([])} title="محادثة جديدة"><MessageSquarePlus size={18} /></button>
        <button className="as-icon" onClick={logout} title="خروج"><LogOut size={18} /></button>
      </header>

      <main className="as-feed">
        {messages.length === 0 && (
          <div className="as-empty">
            <h2>أهلاً 👋 أقدر أساعدك في إيه؟</h2>
            <p>اكتب أو دوس على المايك واتكلم: سجّل أوردر، اسأل عن المبيعات، أو عن المنيو.</p>
            <div className="as-chips">
              {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`as-msg as-msg--${m.role}${m.error ? ' as-msg--error' : ''}`}>
            {m.pending && <div className="as-bubble as-bubble--voice"><Mic size={16} /> بسمع التسجيل…</div>}
            {m.text && (
              <div className="as-bubble">
                {m.voice && <Mic size={14} className="as-bubble__mic" />}
                <RichText text={m.text} />
              </div>
            )}
            {m.draft && (
              <Ticket
                draft={m.draft} state={m.ticket} orderId={m.orderId}
                onConfirm={() => confirm(m)} onCancel={() => patch(m.id, { ticket: 'cancelled' })}
              />
            )}
          </div>
        ))}

        {busy && (
          <div className="as-msg as-msg--assistant">
            <div className="as-bubble as-typing"><span /><span /><span /></div>
          </div>
        )}
        <div ref={endRef} />
      </main>

      {recorder.recording ? (
        <div className="as-input as-rec">
          <button type="button" className="as-rec__cancel" onClick={() => recorder.stop(false)} aria-label="إلغاء التسجيل"><X size={20} /></button>
          <div className="as-rec__bar">
            <span className="as-rec__dot" />
            <span>بيسجّل…</span>
            <span className="as-rec__time">{`${Math.floor(recorder.seconds / 60)}:${String(recorder.seconds % 60).padStart(2, '0')}`}</span>
            <span className="as-rec__wave"><i /><i /><i /><i /><i /></span>
          </div>
          <button type="button" className="as-send" onClick={() => recorder.stop(true)} aria-label="ابعت التسجيل"><ArrowUp size={20} /></button>
        </div>
      ) : (
        <form className="as-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <textarea
            rows={1} value={input} placeholder="اكتب أو اتكلم… مثلاً: طاولة 5، 2 لارج"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
          />
          {input.trim() || busy ? (
            <button className="as-send" disabled={busy || !input.trim()} aria-label="إرسال">
              {busy ? <Loader2 size={20} className="as-spin" /> : <ArrowUp size={20} />}
            </button>
          ) : (
            <button type="button" className="as-send as-send--mic" onClick={startRecording} aria-label="سجّل بصوتك">
              <Mic size={21} />
            </button>
          )}
        </form>
      )}
    </div>
  );
}
