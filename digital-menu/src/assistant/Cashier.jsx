import { useRef, useState } from 'react';
import { ChevronUp, Loader2, MessageSquareText, ReceiptText, Send, ShoppingBag, Trash2 } from 'lucide-react';
import { TAKEAWAY, addLine, linesPayload, linesTotal, makeLine, money, uid } from './lib';
import { Catalog } from './Picker';
import { Empty, LineList } from './ui';

const fresh = () => ({ lines: [], table: '', note: '', clientId: uid() });

export default function Cashier({ boot, request, onCreated, onTogglePin }) {
  const [t, setT] = useState(fresh);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [bump, setBump] = useState(0);
  const tableRef = useRef(null);

  const count = t.lines.reduce((s, l) => s + l.qty, 0);
  const total = linesTotal(t.lines);
  const takeaway = t.table === TAKEAWAY;

  const add = (item, option, qty) => {
    setT((x) => ({ ...x, lines: addLine(x.lines, makeLine(item, option, qty)) }));
    setBump((b) => b + 1);
    setErr('');
  };

  const send = async () => {
    if (!t.lines.length || sending) return;
    if (!String(t.table).trim()) {
      setErr('اكتب رقم الطاولة أو اختار تيك أواي.');
      setSheetOpen(true);
      setTimeout(() => tableRef.current?.focus(), 50);
      return;
    }
    setSending(true); setErr('');
    const r = await request({ action: 'assistantCreateOrder', clientId: t.clientId, table: t.table, note: t.note, lines: linesPayload(t.lines) });
    setSending(false);
    if (r.success) {
      onCreated(r);
      setT(fresh());
      setSheetOpen(false);
    } else {
      setErr(r.error || 'محصلش التسجيل. جرّب تاني.');
    }
  };

  return (
    <div className="ax-page ax-pos">
      <Catalog boot={boot} onAdd={add} onTogglePin={onTogglePin} autoFocus />

      <aside className={`ax-tk${sheetOpen ? ' is-open' : ''}`}>
        <button className="ax-tk__bar" onClick={() => setSheetOpen(!sheetOpen)} aria-expanded={sheetOpen}>
          <span key={bump} className="ax-tk__count">{count}</span>
          <span>الأوردر</span>
          <b>{money(total)}</b>
          <ChevronUp size={18} />
        </button>

        <div className="ax-tk__panel">
          <header className="ax-tk__head">
            <ReceiptText size={18} />
            <b>أوردر جديد</b>
            {t.lines.length > 0 && (
              <button className="ax-link ax-link--muted" onClick={() => { setT(fresh()); setErr(''); }}><Trash2 size={14} /> امسح</button>
            )}
          </header>

          <div className="ax-tk__table">
            <label className={`ax-box ax-box--table-lg${takeaway ? ' is-dim' : ''}`}>
              <span className="ax-box__pre">طاولة</span>
              <input
                ref={tableRef} inputMode="numeric" placeholder="—" value={takeaway ? '' : t.table} disabled={takeaway}
                onChange={(e) => { setT({ ...t, table: e.target.value }); setErr(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
              />
            </label>
            <button className={`ax-toggle${takeaway ? ' on' : ''}`} onClick={() => { setT({ ...t, table: takeaway ? '' : TAKEAWAY }); setErr(''); }}>
              <ShoppingBag size={16} /> تيك أواي
            </button>
          </div>

          <div className="ax-tk__lines">
            {t.lines.length ? (
              <LineList lines={t.lines} onChange={(lines) => setT({ ...t, lines })} />
            ) : (
              <Empty title="التيكت فاضي">اضغط على أي صنف يتضاف هنا.</Empty>
            )}
          </div>

          <label className="ax-box">
            <MessageSquareText size={17} className="ax-box__icon" />
            <input placeholder="ملاحظة للمطبخ (اختياري)" value={t.note} onChange={(e) => setT({ ...t, note: e.target.value })} />
          </label>

          {err && <div className="ax-banner ax-banner--err">{err}</div>}

          <div className="ax-tk__total"><span>الإجمالي · {count} صنف</span><b>{money(total)}</b></div>
          <button className="ax-btn ax-btn--primary ax-btn--xl" onClick={send} disabled={!t.lines.length || sending}>
            {sending ? <Loader2 size={20} className="ax-spin" /> : <Send size={19} />} ابعت للمطبخ
          </button>
        </div>
      </aside>
      {sheetOpen && <div className="ax-tk__scrim" onClick={() => setSheetOpen(false)} />}
    </div>
  );
}
