import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Loader2, MessageSquarePlus, Mic, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { CHAT_KEY, VOICE_KEY, callApi, speak, stopSpeaking, store, uid } from './lib';
import { useRecorder } from './hooks';
import { AnalysisCard, EditCard, MenuCard, OrderTicket, StatusCard } from './Cards';

const SUGGEST = {
  owner: [
    'ملخص امبارح، وأعمل إيه النهارده؟',
    'بعنا كام النهارده مقارنة بنفس اليوم الأسبوع اللي فات؟',
    'مين أحسن 5 عملاء الشهر ده؟',
    'الخميس ولا الجمعة أحسن الشهر ده؟',
    'إيه الأصناف اللي مبتتباعش آخر 30 يوم؟',
    'سجّل: طاولة 3، 2 علبة لارج وطاجن فراخ',
    'زوّد كريم كراميل على أوردر طاولة 4',
  ],
  cashier: [
    'سجّل: طاولة 3، 2 علبة لارج وطاجن فراخ',
    'زوّد كريم كراميل على أوردر طاولة 4',
    'خلّي أوردر طاولة 2 جاهز',
    'كرر آخر أوردر للعميل 01012345678',
    'فين أوردر الطاجن اللي اتطلب من شوية؟',
    'اقترح أكل لـ 4 أفراد بـ 250 جنيه',
  ],
};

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

function loadChat() {
  try { return JSON.parse(store.get(CHAT_KEY)) || []; } catch { return []; }
}

export default function Chat({ pin, request, advanced, open, docked, onClose, context, seed, onDone, onAuthFail, toast, onOpenReports }) {
  const [messages, setMessages] = useState(loadChat);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [voiceOn, setVoiceOn] = useState(() => store.get(VOICE_KEY) === '1');
  const feedRef = useRef(null);
  const inputRef = useRef(null);
  const lastSeed = useRef(null);

  useEffect(() => { store.set(CHAT_KEY, JSON.stringify(messages.slice(-40))); }, [messages]);
  // بنحرّك المحادثة نفسها بس (scrollIntoView كان بيحرّك الصفحة كلها)
  useEffect(() => {
    const f = feedRef.current;
    if (f) f.scrollTo({ top: f.scrollHeight, behavior: 'smooth' });
  }, [messages.length, busy, open]);
  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 120); }, [open]);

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
      const r = await callApi({ action: 'assistantChat', pin, message, audio, history, context });
      if (r.code === 'AUTH') { onAuthFail(); return; }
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

  // سؤال جاي من قسم تاني (زي «اسأل عن الأرقام دي» في التقارير)
  useEffect(() => {
    if (!seed || seed.id === lastSeed.current) return undefined;
    lastSeed.current = seed.id;
    const t = setTimeout(() => ask({ message: seed.text }), 0);
    return () => clearTimeout(t);
  });

  const send = (text) => {
    const msg = (text ?? input).trim();
    if (!msg || busy) return;
    setInput('');
    ask({ message: msg });
  };

  const confirm = async (msgId, action, edits) => {
    patchAction(msgId, action.id, { state: 'sending' });
    try {
      // من خلال request عشان لو محتاج موافقة المدير أو وردية مفتوحة النافذة تظهر وتكمّل
      const r = await request({ action: 'assistantConfirm', actionId: action.id, edits });
      if (r.cancelled) { patchAction(msgId, action.id, { state: 'pending' }); return; }
      if (r.success) {
        patchAction(msgId, action.id, { state: 'done', result: r });
        toast(r.kind === 'order' ? `أوردر ${r.orderId} وصل المطبخ` : r.kind === 'menu' ? 'المنيو اتعدّل' : r.kind === 'edit' ? 'الأوردر اتعدّل' : 'الحالة اتغيرت');
        onDone(r);
      } else {
        patchAction(msgId, action.id, { state: 'pending' });
        say(r.error || 'محصلش التنفيذ.');
      }
    } catch {
      patchAction(msgId, action.id, { state: 'pending' });
      say('مش قادر أوصل للسيرفر. جرّب تاني.');
    }
  };

  const recorder = useRecorder((audio) => ask({ audio }), say);
  const startRecording = () => { stopSpeaking(); recorder.start(); };

  const renderAction = (m, a) => {
    const onCancel = () => patchAction(m.id, a.id, { state: 'cancelled' });
    const onConfirm = (edits) => confirm(m.id, a, edits);
    if (a.type === 'order') return <OrderTicket key={a.id} action={a} onCancel={onCancel} onEdit={(edit) => patchAction(m.id, a.id, { edit })} onConfirm={onConfirm} />;
    if (a.type === 'edit') return <EditCard key={a.id} action={a} onCancel={onCancel} onConfirm={onConfirm} />;
    if (a.type === 'status') return <StatusCard key={a.id} action={a} onCancel={onCancel} onConfirm={onConfirm} />;
    if (a.type === 'menu') return <MenuCard key={a.id} action={a} onCancel={onCancel} onConfirm={onConfirm} />;
    return null;
  };

  return (
    <aside className={`ax-chat${open ? ' is-open' : ''}${docked ? ' is-docked' : ''}`} aria-hidden={!open}>
      <header className="ax-chat__head">
        <span className="ax-chat__mark"><Sparkles size={17} /></span>
        <div><b>المساعد</b><span>{context || 'اسأل أو اطلب أي حاجة'}</span></div>
        <button className={`ax-icon ax-icon--sm${voiceOn ? ' is-on' : ''}`} onClick={toggleVoice} title={voiceOn ? 'اقفل قراءة الردود' : 'اقرا الردود بصوت'}>
          {voiceOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
        </button>
        <button className="ax-icon ax-icon--sm" onClick={() => setMessages([])} title="محادثة جديدة"><MessageSquarePlus size={16} /></button>
        <button className="ax-icon ax-icon--sm" onClick={onClose} title="اقفل (Esc)"><X size={16} /></button>
      </header>

      <main className="ax-feed" ref={feedRef}>
        {messages.length === 0 && (
          <div className="ax-hello">
            <h3>قول أو اكتب، وأنا أجهّزلك الكارت.</h3>
            <p>أي حاجة بتتكتب في الشيت بتستنى تأكيدك الأول.</p>
            <div className="ax-hello__list">
              {SUGGEST[advanced ? 'owner' : 'cashier'].map((s) => (
                <button key={s} onClick={() => send(s)} disabled={busy}>{s}</button>
              ))}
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
            {m.report && <AnalysisCard report={m.report} onAsk={onOpenReports} />}
            {m.actions?.map((a) => renderAction(m, a))}
          </div>
        ))}

        {busy && (
          <div className="ax-msg ax-msg--assistant">
            <div className="ax-bubble ax-typing"><span /><span /><span /></div>
          </div>
        )}
      </main>

      <div className="ax-compose">
        {recorder.recording ? (
          <div className="ax-input ax-rec">
            <button type="button" className="ax-round ax-round--quiet" onClick={() => recorder.stop(false)} aria-label="إلغاء التسجيل"><X size={20} /></button>
            <div className="ax-rec__bar">
              <span className="ax-rec__dot" />
              <span className="ax-rec__wave"><i /><i /><i /><i /><i /><i /><i /></span>
              <span className="ax-rec__time">{`${Math.floor(recorder.seconds / 60)}:${String(recorder.seconds % 60).padStart(2, '0')}`}</span>
            </div>
            <button type="button" className="ax-round" onClick={() => recorder.stop(true)} aria-label="ابعت التسجيل"><ArrowUp size={20} /></button>
          </div>
        ) : (
          <form className="ax-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <textarea
              ref={inputRef} rows={1} value={input} placeholder="اكتب أو اتكلم…"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
                if (e.key === 'Escape') onClose();
              }}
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
        <div className="ax-compose__hint"><kbd>Ctrl</kbd>+<kbd>K</kbd> تفتح وتقفل المساعد من أي مكان</div>
      </div>
    </aside>
  );
}
