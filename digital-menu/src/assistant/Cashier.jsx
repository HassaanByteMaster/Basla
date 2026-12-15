import { useRef, useState } from 'react';
import { ChevronUp, Clock3, Loader2, MessageSquareText, ReceiptText, Send, ShoppingBag, Trash2, Wallet } from 'lucide-react';
import { TAKEAWAY, addLine, linesFromOrder, linesPayload, linesTotal, makeLine, money, outbox, uid } from './lib';
import { Catalog } from './Picker';
import { CustomerBox } from './Customer';
import { Empty, LineList } from './ui';
import { TicketPay } from './Money';

const fresh = (draft) => ({
  lines: draft?.lines || [],
  table: draft?.table || '',
  note: '',
  customer: draft?.customer || { name: '', phone: '' },
  clientId: uid(),
  pay: { method: 'cash', tendered: '', now: false },
});

export default function Cashier({ boot, menuByName, request, onCreated, onQueued, onTogglePin, draft, canPay }) {
  const [t, setT] = useState(() => fresh(draft));
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [bump, setBump] = useState(0);
  const tableRef = useRef(null);

  const count = t.lines.reduce((s, l) => s + l.qty, 0);
  const total = linesTotal(t.lines);
  const takeaway = t.table === TAKEAWAY;
  // الدفع عند الاستلام: التيك أواي بيتحاسب لما ياخد الأوردر، إلا لو الزبون عايز يدفع دلوقتي
  const payNow = canPay && takeaway && !!t.pay.now;
  const shortCash = payNow && t.pay.method === 'cash' && t.pay.tendered !== '' && Number(t.pay.tendered) < total;

  const add = (item, option, qty) => {
    setT((x) => ({ ...x, lines: addLine(x.lines, makeLine(item, option, qty)) }));
    setBump((b) => b + 1);
    setErr('');
  };

  const repeat = (order) => {
    const lines = linesFromOrder(order, menuByName).filter((l) => !l.missing);
    setT((x) => ({ ...x, lines: lines.reduce((acc, l) => addLine(acc, { ...l, extra: undefined }), x.lines) }));
    setBump((b) => b + 1);
  };

  const send = async () => {
    if (!t.lines.length || sending) return;
    if (!String(t.table).trim()) {
      setErr('اكتب رقم الطاولة أو اختار تيك أواي.');
      setSheetOpen(true);
      setTimeout(() => tableRef.current?.focus(), 50);
      return;
    }
    if (shortCash) { setErr('المبلغ المدفوع أقل من الإجمالي.'); return; }
    setSending(true); setErr('');
    const payload = linesPayload(t.lines);
    const customer = t.customer.phone || t.customer.name ? t.customer : undefined;
    const pay = payNow ? { method: t.pay.method, tendered: Number(t.pay.tendered) || undefined } : undefined;
    const r = await request({ action: 'assistantCreateOrder', clientId: t.clientId, table: t.table, note: t.note, lines: payload, customer, pay });
    setSending(false);
    if (r.success) {
      onCreated(r);
    } else if (r.network) {
      // النت فاصل: الأوردر بيتحفظ على الجهاز ويتبعت لوحده بعدين بنفس clientId
      onQueued({
        clientId: t.clientId, localNo: outbox.nextNo(), status: 'pending',
        table: t.table, note: t.note, customer, payload, pay,
        lines: t.lines.map((l) => ({ name: l.name, size: l.size, qty: l.qty, category: l.category })), total,
      });
    } else {
      if (!r.cancelled) setErr(r.error || 'محصلش التسجيل. جرّب تاني.');
      return;
    }
    setT(fresh());
    setSheetOpen(false);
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
            {(t.lines.length > 0 || t.customer.phone) && (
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

          <CustomerBox
            key={t.clientId} value={t.customer} request={request} startOpen={!!draft?.customer}
            onChange={(customer) => setT((x) => ({ ...x, customer }))} onRepeat={repeat}
          />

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

          <div className="ax-tk__total"><span>الإجمالي · {count} صنف</span><b>{money(total)}</b></div>

          {canPay && takeaway && t.lines.length > 0 && (
            <div className={`ax-tk__pay${t.pay.now ? '' : ' is-cod'}`}>
              <div className="ax-tk__payhead">
                <span>{t.pay.now ? <><Wallet size={15} /> الدفع دلوقتي</> : <><Clock3 size={15} /> الدفع عند الاستلام</>}</span>
                <button className={`ax-chip${t.pay.now ? ' on' : ''}`} onClick={() => { setT({ ...t, pay: { ...t.pay, now: !t.pay.now } }); setErr(''); }}>
                  {t.pay.now ? 'خليه عند الاستلام' : <><Wallet size={13} /> يدفع دلوقتي</>}
                </button>
              </div>
              {t.pay.now && <TicketPay total={total} pay={t.pay} onChange={(pay) => { setT({ ...t, pay }); setErr(''); }} />}
            </div>
          )}

          {err && <div className="ax-banner ax-banner--err">{err}</div>}

          <button className="ax-btn ax-btn--primary ax-btn--xl" onClick={send} disabled={!t.lines.length || sending}>
            {sending ? <Loader2 size={20} className="ax-spin" /> : payNow ? <Wallet size={19} /> : <Send size={19} />}
            {payNow ? `حصّل ${money(total)} وابعت` : 'ابعت للمطبخ'}
          </button>
        </div>
      </aside>
      {sheetOpen && <div className="ax-tk__scrim" onClick={() => setSheetOpen(false)} />}
    </div>
  );
}
