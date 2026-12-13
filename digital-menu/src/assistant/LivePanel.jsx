import { useState } from 'react';
import { Clock, Loader2, RefreshCw, X } from 'lucide-react';
import { STATUS, money } from './lib';

const FILTERS = [
  { key: 'all', label: 'الكل' },
  { key: 'new', label: 'جديد' },
  { key: 'preparing', label: 'بيتحضّر' },
  { key: 'ready', label: 'جاهز' },
];

function OrderCard({ order, isFresh, onStatus }) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const s = STATUS[order.status];
  const late = order.minutes >= 25 ? 'late' : order.minutes >= 15 ? 'warn' : '';

  return (
    <article className={`ax-order ax-order--${order.status}${isFresh ? ' is-fresh' : ''}`}>
      <header>
        <span className="ax-order__id">#{order.id}</span>
        <span className="ax-order__table">طاولة {order.table}</span>
        <span className={`ax-order__time ${late}`}><Clock size={13} /> {order.minutes} د</span>
      </header>
      <ul>
        {order.items.map((it, i) => <li key={i}>{it.replace(/\s+-\s+[^-]+$/, '')}</li>)}
      </ul>
      {order.note && <div className="ax-order__note">{order.note}</div>}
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
            <button className="ax-mini ax-mini--ghost" onClick={() => setConfirmCancel(true)} aria-label="إلغاء الأوردر"><X size={14} /></button>
            {s?.next && <button className={`ax-mini ax-mini--${s.tone}`} onClick={() => onStatus(order.id, s.next)}>{s.nextLabel}</button>}
          </span>
        )}
      </footer>
    </article>
  );
}

export default function LivePanel({ live, onStatus, open, onClose }) {
  const [filter, setFilter] = useState('all');
  const { data, error, loading, refresh, fresh } = live;
  const active = data?.active || [];
  const counts = active.reduce((c, o) => ({ ...c, [o.status]: (c[o.status] || 0) + 1 }), {});
  const shown = filter === 'all' ? active : active.filter((o) => o.status === filter);
  const k = data?.kpis;

  return (
    <aside className={`ax-live${open ? ' is-open' : ''}`}>
      <div className="ax-live__head">
        <div>
          <b>النهارده لايف</b>
          <span>{data ? `آخر تحديث ${data.updatedAt}` : 'بيحمّل…'}</span>
        </div>
        <button className="ax-icon" onClick={refresh} aria-label="تحديث" disabled={loading}>
          {loading ? <Loader2 size={17} className="ax-spin" /> : <RefreshCw size={17} />}
        </button>
        <button className="ax-icon ax-live__close" onClick={onClose} aria-label="قفل"><X size={17} /></button>
      </div>

      <div className="ax-kpis">
        <div className="ax-kpi ax-kpi--hero"><small>مبيعات النهارده</small><b>{k ? money(k.revenue) : '—'}</b></div>
        <div className="ax-kpi"><small>طلبات</small><b>{k ? k.orders : '—'}</b></div>
        <div className="ax-kpi"><small>متوسط</small><b>{k ? k.avg : '—'}</b></div>
        <div className="ax-kpi"><small>شغالة دلوقتي</small><b>{k ? k.active : '—'}</b></div>
      </div>

      <div className="ax-seg" role="tablist">
        {FILTERS.map((f) => (
          <button key={f.key} role="tab" aria-selected={filter === f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)}>
            {f.label}
            <i>{f.key === 'all' ? active.length : counts[f.key] || 0}</i>
          </button>
        ))}
      </div>

      {error && <div className="ax-live__err">{error}</div>}

      <div className="ax-live__list">
        {data && shown.length === 0 && (
          <div className="ax-live__empty">{filter === 'all' ? 'مفيش طلبات شغالة دلوقتي.' : 'مفيش طلبات في الحالة دي.'}</div>
        )}
        {shown.map((o) => <OrderCard key={o.id} order={o} isFresh={fresh.includes(o.id)} onStatus={onStatus} />)}
      </div>
    </aside>
  );
}
