import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp, LayoutList, Loader2, Lock, LogOut, MessageSquarePlus, Mic, Moon, Sun, Volume2, VolumeX, X,
} from 'lucide-react';
import { BRAND_CONFIG } from './config';
import {
  CHAT_KEY, PIN_KEY, THEME_KEY, VOICE_KEY, callApi, local, speak, stopSpeaking, store, uid,
} from './assistant/lib';
import { useLive, useRecorder } from './assistant/hooks';
import { MenuCard, OrderTicket, ReportCard, StatusCard } from './assistant/Cards';
import LivePanel from './assistant/LivePanel';
import './Assistant.css';

const SUGGESTIONS = [
  'بعنا كام النهارده؟',
  'سجّل: طاولة 3، 2 علبة لارج وطاجن فراخ',
  'إيه أكتر صنف اتباع الأسبوع ده؟',
  'خلّي أوردر طاولة 4 جاهز',
  'اقترح أكل لـ 4 أفراد بـ 250 جنيه',
  'اخفي المهلبية من المنيو',
];

// تنسيق بسيط: سطور جديدة و **عريض**
function RichText({ text }) {
  return text.split('\n').map((line, i) => (
    <p key={i}>
      {line.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
        part.startsWith('**') && part.endsWith('**') ? <strong key={j}>{part.slice(2, -2)}</strong> : part
      )}
    </p>
  ));
}

function Login({ onDone, theme }) {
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
    <div className="ax-root ax-login" data-theme={theme}>
      <form className="ax-login__card" onSubmit={submit}>
        <img src={BRAND_CONFIG.logo} alt={BRAND_CONFIG.name} className="ax-login__logo" />
        <h1>مساعد {BRAND_CONFIG.name}</h1>
        <p>الطلبات والمبيعات والمنيو، بالكلام</p>
        <label className="ax-login__field">
          <Lock size={18} />
          <input
            type="password" inputMode="numeric" autoFocus placeholder="الباسورد"
            value={pin} onChange={(e) => setPin(e.target.value)}
          />
        </label>
        {err && <div className="ax-login__err">{err}</div>}
        <button className="ax-btn ax-btn--primary ax-btn--block" disabled={busy || !pin}>
          {busy ? <Loader2 size={18} className="ax-spin" /> : 'دخول'}
        </button>
      </form>
    </div>
  );
}

function loadChat() {
  try { return JSON.parse(store.get(CHAT_KEY)) || []; } catch { return []; }
}

export default function Assistant() {
  const [theme, setTheme] = useState(() => local.get(THEME_KEY) || BRAND_CONFIG.defaultTheme || 'dark');
  const [pin, setPin] = useState(() => store.get(PIN_KEY));
  const [messages, setMessages] = useState(loadChat);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [voiceOn, setVoiceOn] = useState(() => store.get(VOICE_KEY) === '1');
  const [panelOpen, setPanelOpen] = useState(false);
  const [toast, setToast] = useState('');
  const endRef = useRef(null);
  const inputRef = useRef(null);

  const logout = useCallback(() => { store.del(PIN_KEY); setPin(null); }, []);
  const live = useLive(pin, logout);

  useEffect(() => { store.set(CHAT_KEY, JSON.stringify(messages.slice(-40))); }, [messages]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length, busy]);
  useEffect(() => { local.set(THEME_KEY, theme); }, [theme]);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // «/» يروح على خانة الكتابة
  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (e.key === '/' && tag !== 'TEXTAREA' && tag !== 'INPUT' && tag !== 'SELECT') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const patchMsg = (id, fn) => setMessages((ms) => ms.map((m) => (m.id === id ? fn(m) : m)));
  const patchAction = (msgId, actId, changes) => patchMsg(msgId, (m) => ({
    ...m, actions: m.actions.map((a) => (a.id === actId ? { ...a, ...changes } : a)),
  }));
  const say = (text) => setMessages((ms) => [...ms, { id: uid(), role: 'assistant', text, error: true }]);

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    store.set(VOICE_KEY, next ? '1' : '0');
    if (!next) stopSpeaking();
  };

  // بيبعت رسالة نصية أو صوتية، والصوتية بتتحول لنص على السيرفر
  const ask = async ({ message = '', audio = null }) => {
    if (busy) return;
    const history = messages.filter((m) => m.text).map((m) => ({ role: m.role, text: m.text }));
    const userId = uid();
    setMessages((ms) => [...ms, { id: userId, role: 'user', text: message, voice: !!audio, pending: !!audio }]);
    setBusy(true);
    try {
      const r = await callApi({ action: 'assistantChat', pin, message, audio, history });
      if (r.code === 'AUTH') { logout(); return; }
      if (audio) {
        if (r.transcript) patchMsg(userId, (m) => ({ ...m, text: r.transcript, pending: false }));
        else setMessages((ms) => ms.filter((m) => m.id !== userId));
      }
      setMessages((ms) => [...ms, {
        id: uid(), role: 'assistant', text: r.reply || r.error || 'حصلت مشكلة.', error: !r.success,
        actions: (r.actions || []).map((a) => ({ ...a, state: 'pending' })),
        report: r.report || null,
      }]);
      if (voiceOn && r.success) speak(r.reply);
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

  const confirm = async (msgId, action, edits) => {
    patchAction(msgId, action.id, { state: 'sending' });
    try {
      const r = await callApi({ action: 'assistantConfirm', pin, actionId: action.id, edits });
      if (r.code === 'AUTH') { logout(); return; }
      if (r.success) {
        patchAction(msgId, action.id, { state: 'done', result: r });
        setToast(r.kind === 'order' ? `أوردر ${r.orderId} وصل المطبخ` : r.kind === 'menu' ? 'المنيو اتعدّل' : 'الحالة اتغيرت');
        live.refresh();
      } else {
        patchAction(msgId, action.id, { state: 'pending' });
        say(r.error || 'محصلش التنفيذ.');
      }
    } catch {
      patchAction(msgId, action.id, { state: 'pending' });
      say('مش قادر أوصل للسيرفر. جرّب تاني.');
    }
  };

  const setStatus = async (orderId, status) => {
    live.patchOrder(orderId, status);
    try {
      const r = await callApi({ action: 'assistantSetStatus', pin, orderId, status });
      if (r.code === 'AUTH') { logout(); return; }
      if (!r.success) setToast(r.error || 'محصلش التغيير');
    } catch {
      setToast('النت فاصل، الحالة متغيرتش');
    }
    live.refresh();
  };

  const recorder = useRecorder((audio) => ask({ audio }), say);
  const startRecording = () => { stopSpeaking(); recorder.start(); };

  if (!pin) return <Login onDone={setPin} theme={theme} />;

  const renderAction = (m, a) => {
    const onCancel = () => patchAction(m.id, a.id, { state: 'cancelled' });
    if (a.type === 'order') {
      return (
        <OrderTicket
          key={a.id} action={a} onCancel={onCancel}
          onEdit={(edit) => patchAction(m.id, a.id, { edit })}
          onConfirm={(edits) => confirm(m.id, a, edits)}
        />
      );
    }
    if (a.type === 'status') return <StatusCard key={a.id} action={a} onCancel={onCancel} onConfirm={() => confirm(m.id, a)} />;
    if (a.type === 'menu') return <MenuCard key={a.id} action={a} onCancel={onCancel} onConfirm={() => confirm(m.id, a)} />;
    return null;
  };

  const activeCount = live.data?.kpis?.active;

  return (
    <div className="ax-root ax-app" data-theme={theme}>
      <header className="ax-head">
        <img src={BRAND_CONFIG.logo} alt="" className="ax-head__logo" />
        <div className="ax-head__title">
          <b>مساعد {BRAND_CONFIG.name}</b>
          <span title={live.error || ''}>
            <i className={`ax-dot${live.error ? ' is-off' : live.data ? '' : ' is-wait'}`} />
            {live.error ? 'مش متوصل' : live.data ? 'متوصل بشيت الطلبات' : 'بيتصل…'}
          </span>
        </div>
        <div className="ax-head__tools">
          <button className="ax-icon ax-head__panel" onClick={() => setPanelOpen(true)} aria-label="الطلبات الشغالة">
            <LayoutList size={18} />{activeCount > 0 && <i className="ax-badge">{activeCount}</i>}
          </button>
          <button className={`ax-icon${voiceOn ? ' is-on' : ''}`} onClick={toggleVoice} title={voiceOn ? 'اقفل قراءة الردود' : 'اقرا الردود بصوت'}>
            {voiceOn ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
          <button className="ax-icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الغامق'}>
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button className="ax-icon" onClick={() => setMessages([])} title="محادثة جديدة"><MessageSquarePlus size={18} /></button>
          <button className="ax-icon" onClick={logout} title="خروج"><LogOut size={18} /></button>
        </div>
      </header>

      <div className="ax-body">
        <section className="ax-chat">
          <main className="ax-feed">
            {messages.length === 0 && (
              <div className="ax-empty">
                <span className="ax-empty__kicker">أهلاً بيك</span>
                <h2>قول أو اكتب اللي محتاجه،<br />والباقي عليّا.</h2>
                <div className="ax-empty__grid">
                  <div><b>سجّل أوردر</b><span>«طاولة 5، 2 لارج وطاجن فراخ»</span></div>
                  <div><b>تابع الطلبات</b><span>«خلّي 1214 جاهز» أو «ألغي أوردر طاولة 2»</span></div>
                  <div><b>اسأل عن الأرقام</b><span>«بعنا كام النهارده؟»</span></div>
                  <div><b>عدّل المنيو</b><span>«اللارج بقى بـ 22»</span></div>
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={`ax-msg ax-msg--${m.role}${m.error ? ' ax-msg--error' : ''}`}>
                {m.pending && <div className="ax-bubble ax-bubble--voice"><Mic size={16} /> بسمع التسجيل…</div>}
                {m.text && (
                  <div className="ax-bubble">
                    {m.voice && <Mic size={14} className="ax-bubble__mic" />}
                    <RichText text={m.text} />
                  </div>
                )}
                {m.report && <ReportCard report={m.report} />}
                {m.actions?.map((a) => renderAction(m, a))}
              </div>
            ))}

            {busy && (
              <div className="ax-msg ax-msg--assistant">
                <div className="ax-bubble ax-typing"><span /><span /><span /></div>
              </div>
            )}
            <div ref={endRef} />
          </main>

          <div className="ax-compose">
            {!recorder.recording && (
              <div className="ax-chips">
                {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} disabled={busy}>{s}</button>)}
              </div>
            )}

            {recorder.recording ? (
              <div className="ax-input ax-rec">
                <button type="button" className="ax-round ax-round--quiet" onClick={() => recorder.stop(false)} aria-label="إلغاء التسجيل"><X size={20} /></button>
                <div className="ax-rec__bar">
                  <span className="ax-rec__dot" />
                  <span>بيسجّل…</span>
                  <span className="ax-rec__wave"><i /><i /><i /><i /><i /><i /><i /></span>
                  <span className="ax-rec__time">{`${Math.floor(recorder.seconds / 60)}:${String(recorder.seconds % 60).padStart(2, '0')}`}</span>
                </div>
                <button type="button" className="ax-round" onClick={() => recorder.stop(true)} aria-label="ابعت التسجيل"><ArrowUp size={20} /></button>
              </div>
            ) : (
              <form className="ax-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
                <textarea
                  ref={inputRef} rows={1} value={input} placeholder="اكتب أو اتكلم… (اضغط / للكتابة)"
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                />
                {input.trim() || busy ? (
                  <button className="ax-round" disabled={busy || !input.trim()} aria-label="إرسال">
                    {busy ? <Loader2 size={20} className="ax-spin" /> : <ArrowUp size={20} />}
                  </button>
                ) : (
                  <button type="button" className="ax-round ax-round--mic" onClick={startRecording} aria-label="سجّل بصوتك">
                    <Mic size={21} />
                  </button>
                )}
              </form>
            )}
          </div>
        </section>

        <LivePanel live={live} onStatus={setStatus} open={panelOpen} onClose={() => setPanelOpen(false)} />
        {panelOpen && <div className="ax-scrim" onClick={() => setPanelOpen(false)} />}
      </div>

      {toast && <div className="ax-toast" role="status">{toast}</div>}
    </div>
  );
}
