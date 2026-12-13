import { useState } from 'react';
import { AlarmClock, ChefHat, Clock, Pencil, Printer, ReceiptText, RefreshCw, UserRound, X } from 'lucide-react';
import Select from './Select';
import { STATUS, itemLabel, money, num, tableLabel } from './lib';
import { Empty, Seg } from './ui';

const COLS = ['new', 'preparing', 'ready'];
const COL_TITLE = { new: 'جديد', preparing: 'بيتحضّر', ready: 'جاهز للتسليم' };

const PRINT_OPTS = [
  { value: 'kitchen', label: 'تيكت المطبخ', sub: 'من غير أسعار، خط كبير', icon: <ChefHat size={15} /> },
  { value: 'receipt', label: 'إيصال للعميل', sub: 'بالأسعار والإجمالي', icon: <ReceiptText size={15} /> },
  { value: 'both', label: 'الاتنين', icon: <Printer size={15} /> },
];

function OrderCard({ order, fresh, late, onStatus, onEdit, onPrint }) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const s = STATUS[order.status];
  return (
    <article className={`ax-order ax-order--${order.status}${fresh ? ' is-fresh' : ''}${late ? ' is-late' : ''}`}>
      <header>
        <span className="ax-order__id">#{order.id}</span>
        <span className="ax-order__table">{tableLabel(order.table)}</span>
        {order.source === 'qr' && <i className="ax-src" title="من منيو الزبون">QR</i>}
        <span className={`ax-order__time${late ? ' late' : order.minutes >= 12 ? ' warn' : ''}`}>
          {late ? <AlarmClock size={13} /> : <Clock size={13} />} {order.minutes} د
        </span>
      </header>
      {order.customerName && <div className="ax-order__cust"><UserRound size={13} /> {order.customerName}</div>}
      <ul>
        {order.lines.map((l, i) => (
          <li key={i}><b>{l.qty}×</b> {itemLabel(l)}{l.extra && <em> · {l.extra}</em>}</li>
        ))}
      </ul>
      {order.note && <div className="ax-order__note">{order.note}</div>}
      {order.internalNote && (
        <div className={`ax-order__inote${order.internalNote.startsWith('⚠️') ? ' is-warn' : ''}`}>{order.internalNote}</div>
      )}
      <footer>
        <b>{money(order.total)}</b>
        {confirmCancel ? (
          <span className="ax-order__confirm">
            متأكد؟
            <button className="ax-mini ax-mini--danger" onClick={() => onStatus(order.id, 'cancelled')}>ألغي</button>
            <button className="ax-mini" onClick={() => setConfirmCancel(false)}>لأ</button>
          </span>
        ) : (
          <span className="ax-order__btns">
            <button className="ax-mini ax-mini--ghost" onClick={() => setConfirmCancel(true)} aria-label="إلغاء الأوردر" title="إلغاء"><X size={14} /></button>
            <button className="ax-mini ax-mini--ghost" onClick={() => onEdit(order)} aria-label="تعديل الأوردر" title="تعديل"><Pencil size={14} /></button>
            <Select
              trigger={<Printer size={14} />} className="ax-mini ax-mini--ghost" title="طباعة" ariaLabel="طباعة" minWidth={210}
              value={null} options={PRINT_OPTS} onChange={(k) => onPrint(order, k)}
            />
            {s?.next && <button className={`ax-mini ax-mini--${s.tone}`} onClick={() => onStatus(order.id, s.next)}>{s.nextLabel}</button>}
          </span>
        )}
      </footer>
    </article>
  );
}

export default function LiveBoard({ live, role, onStatus, onEdit, onPrint, brief }) {
  const [col, setCol] = useState('new');
  const { data, error, loading, refresh, fresh } = live;
  const active = data?.active || [];
  const lateIds = new Set((data?.alerts || []).map((a) => a.orderId));
  const by = Object.fromEntries(COLS.map((c) => [c, active.filter((o) => o.status === c).sort((a, b) => b.minutes - a.minutes)]));
  const k = data?.kpis;
  const owner = role === 'owner';

  return (
    <div className="ax-page ax-live">
      <div className="ax-live__top">
        <div className={`ax-kpis${owner ? '' : ' ax-kpis--cashier'}`}>
          {owner && <div className="ax-kpi ax-kpi--hero"><small>مبيعات النهارده</small><b>{k ? money(k.revenue) : '—'}</b></div>}
          <div className="ax-kpi"><small>طلبات النهارده</small><b>{k ? num(k.orders) : '—'}</b></div>
          {owner && <div className="ax-kpi"><small>متوسط الطلب</small><b>{k ? money(k.avg) : '—'}</b></div>}
          <div className="ax-kpi"><small>شغالين دلوقتي</small><b>{k ? num(k.active) : '—'}</b></div>
          <div className={`ax-kpi${lateIds.size ? ' ax-kpi--alert' : ''}`}><small>متأخرين</small><b>{num(lateIds.size)}</b></div>
        </div>
        <button className="ax-btn ax-btn--ghost" onClick={refresh} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'ax-spin' : ''} /> {data ? `آخر تحديث ${data.updatedAt}` : 'بيحمّل…'}
        </button>
      </div>
      {error && <div className="ax-banner ax-banner--err">{error}</div>}
      {brief}

      <Seg
        className="ax-live__seg" value={col} onChange={setCol}
        options={COLS.map((c) => ({ key: c, label: COL_TITLE[c], count: by[c].length }))}
      />

      <div className="ax-board">
        {COLS.map((c) => (
          <section key={c} className={`ax-col ax-col--${c}${col === c ? ' is-current' : ''}`}>
            <header><i />{COL_TITLE[c]}<span>{by[c].length}</span></header>
            <div className="ax-col__list">
              {by[c].length === 0 ? (
                <Empty title={c === 'new' ? 'مفيش أوردرات جديدة' : 'فاضي'}>{c === 'new' ? 'أول ما أوردر يوصل هتسمع رنة.' : null}</Empty>
              ) : by[c].map((o) => (
                <OrderCard key={o.id} order={o} fresh={fresh.includes(o.id)} late={lateIds.has(o.id)} onStatus={onStatus} onEdit={onEdit} onPrint={onPrint} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
