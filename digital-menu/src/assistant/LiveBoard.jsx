import { useState } from 'react';
import { AlarmClock, ChefHat, Clock, Pencil, Printer, ReceiptText, RefreshCw, ShoppingBag, UserRound, Wallet, X } from 'lucide-react';
import Select from './Select';
import { PAY_LABEL, STATUS, TAKEAWAY, itemLabel, money, num } from './lib';
import { CountUp, Empty, Seg } from './ui';

const COL_TITLE = { new: 'جديد', preparing: 'بيتحضّر', ready: 'جاهز للتسليم', bill: 'مستني الحساب' };
const COL_SHORT = { new: 'جديد', preparing: 'بيتحضّر', ready: 'جاهز', bill: 'الحساب' };

const PRINT_OPTS = [
  { value: 'kitchen', label: 'تيكت المطبخ', sub: 'من غير أسعار، خط كبير', icon: <ChefHat size={15} /> },
  { value: 'receipt', label: 'إيصال للعميل', sub: 'بالأسعار والإجمالي', icon: <ReceiptText size={15} /> },
  { value: 'both', label: 'الاتنين', icon: <Printer size={15} /> },
];

// التيكت: ورق حراري، فوقه شريط بلون الحالة بيتملي مع الوقت لحد 20 دقيقة (وقت التأخير)
const LATE_MIN = 20;

function OrderCard({ order, fresh, late, onStatus, onEdit, onPrint, onPay, can }) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const s = STATUS[order.status];
  const kitchen = !can('prices.view');
  const next = s?.next && (order.status !== 'ready' || can('orders.status')) ? s.next : null;
  const unpaid = order.paid === false && !order.refunded;
  const payable = unpaid && can('orders.pay');
  const isBill = order.status === 'delivered';
  const takeaway = order.table === TAKEAWAY;
  const printOpts = kitchen ? PRINT_OPTS.slice(0, 1) : PRINT_OPTS;
  // التيك أواي بيدفع عند الاستلام: لما يجهز، زرار واحد بيحاسب ويسلّم
  const handover = payable && takeaway && order.status === 'ready';
  const pct = isBill ? 100 : Math.min(100, Math.max(4, (order.minutes / LATE_MIN) * 100));
  return (
    <div className="ax-hang" style={{ viewTransitionName: `tk-${order.id}` }}>
      <article className={`ax-order ax-order--${isBill ? 'bill' : order.status}${fresh ? ' is-fresh' : ''}${late ? ' is-late' : ''}`}>
        <div className="ax-order__band" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>
        <header>
          <div className="ax-order__head">
            <span className="ax-order__id">#{order.id}</span>
            <span className="ax-order__tags">
              {order.source === 'qr' && <i className="ax-src" title="من منيو الزبون">QR</i>}
              {!kitchen && order.paid && order.payMethod && <i className="ax-tstamp ax-tstamp--paid" title="اتدفع">مدفوع · {PAY_LABEL[order.payMethod] || ''}</i>}
            </span>
          </div>
          <span className={`ax-order__table${takeaway ? ' is-ta' : ''}`}>
            {takeaway ? <><ShoppingBag size={15} /> تيك أواي</> : <><small>طاولة</small><b>{order.table}</b></>}
          </span>
        </header>
        <div className="ax-order__meta">
          <span className={`ax-order__time${late ? ' late' : order.minutes >= 12 ? ' warn' : ''}`}>
            {late ? <AlarmClock size={13} /> : <Clock size={13} />} {order.minutes} د
          </span>
          {order.customerName && <span className="ax-order__cust"><UserRound size={13} /> {order.customerName}</span>}
          {late && <i className="ax-tstamp ax-tstamp--late">متأخر</i>}
        </div>
        <ul>
          {order.lines.map((l, i) => (
            <li key={i}><b>{l.qty}×</b> <span>{itemLabel(l)}{l.extra && <em> · {l.extra}</em>}</span></li>
          ))}
        </ul>
        {order.note && <div className="ax-order__note">{order.note}</div>}
        {order.internalNote && (
          <div className={`ax-order__inote${order.internalNote.startsWith('⚠️') ? ' is-warn' : ''}`}>{order.internalNote}</div>
        )}
        <div className="ax-order__tear" aria-hidden="true" />
        <footer>
          {kitchen ? <span /> : (
            <b className="ax-order__amt">
              {money(order.total)}
              {order.discount > 0 && <small>خصم {money(order.discount)}</small>}
            </b>
          )}
          {confirmCancel ? (
            <span className="ax-order__confirm">
              متأكد؟
              <button className="ax-mini ax-mini--danger" onClick={() => onStatus(order.id, 'cancelled')}>ألغي</button>
              <button className="ax-mini" onClick={() => setConfirmCancel(false)}>لأ</button>
            </span>
          ) : (
            <span className="ax-order__btns">
              {!kitchen && !isBill && <button className="ax-mini ax-mini--ghost" onClick={() => setConfirmCancel(true)} aria-label="إلغاء الأوردر" title="إلغاء"><X size={14} /></button>}
              {can('orders.edit') && !isBill && <button className="ax-mini ax-mini--ghost" onClick={() => onEdit(order)} aria-label="تعديل الأوردر" title="تعديل"><Pencil size={14} /></button>}
              {(can('print') || can('print.kitchen')) && (
                <Select
                  trigger={<Printer size={14} />} className="ax-mini ax-mini--ghost" title="طباعة" ariaLabel="طباعة" minWidth={210}
                  value={null} options={printOpts} onChange={(k) => onPrint(order, k)}
                />
              )}
              {handover && (
                <button className="ax-mini ax-mini--pay" onClick={() => onPay(order)}><Wallet size={14} /> حاسب وسلّم</button>
              )}
              {payable && !handover && (isBill || !next) && (
                <button className="ax-mini ax-mini--pay" onClick={() => onPay(order)}><Wallet size={14} /> حاسب</button>
              )}
              {payable && !handover && !isBill && next && (
                <button className="ax-mini ax-mini--ghost" onClick={() => onPay(order)} title="حاسب دلوقتي" aria-label="حاسب"><Wallet size={14} /></button>
              )}
              {next && !handover && <button className={`ax-mini ax-mini--to-${next}`} onClick={() => onStatus(order.id, next)}>{s.nextLabel}</button>}
            </span>
          )}
        </footer>
      </article>
    </div>
  );
}

export default function LiveBoard({ live, can, onStatus, onEdit, onPrint, onPay, brief }) {
  const [col, setCol] = useState('new');
  const { data, error, loading, refresh, fresh } = live;
  const active = data?.active || [];
  const lateIds = new Set((data?.alerts || []).map((a) => a.orderId));
  const bills = can('orders.pay');
  const cols = bills ? ['new', 'preparing', 'ready', 'bill'] : ['new', 'preparing', 'ready'];
  const byKey = (o) => (o.status === 'delivered' ? 'bill' : o.status);
  const by = Object.fromEntries(cols.map((c) => [c, active.filter((o) => byKey(o) === c).sort((a, b) => b.minutes - a.minutes)]));
  const k = data?.kpis;
  const rev = can('revenue.view');

  return (
    <div className={`ax-page ax-live${bills ? ' has-bills' : ''}`}>
      <div className="ax-live__top">
        <div className={`ax-kpis${rev ? '' : ' ax-kpis--cashier'}`}>
          {rev && <div className="ax-kpi ax-kpi--hero"><small>مبيعات النهارده</small><b>{k ? <CountUp value={k.revenue} format={money} /> : '—'}</b></div>}
          <div className="ax-kpi"><small>طلبات النهارده</small><b>{k ? <CountUp value={k.orders} format={num} /> : '—'}</b></div>
          {rev && <div className="ax-kpi"><small>متوسط الطلب</small><b>{k ? <CountUp value={k.avg} format={money} /> : '—'}</b></div>}
          <div className="ax-kpi"><small>شغالين دلوقتي</small><b>{k ? num(k.active) : '—'}</b></div>
          {bills && <div className={`ax-kpi${k?.unpaid ? ' ax-kpi--pay' : ''}`}><small>مش مدفوع</small><b>{k ? num(k.unpaid || 0) : '—'}</b></div>}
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
        options={cols.map((c) => ({ key: c, label: COL_SHORT[c], count: by[c].length }))}
      />

      <div className="ax-board">
        {cols.map((c) => (
          <section key={c} className={`ax-col ax-col--${c}${col === c ? ' is-current' : ''}`}>
            <header><i />{COL_TITLE[c]}<span>{by[c].length}</span></header>
            <div className="ax-col__list">
              {by[c].length === 0 ? (
                <Empty title={c === 'new' ? 'مفيش أوردرات جديدة' : c === 'bill' ? 'كل الترابيزات محاسبة' : 'فاضي'}>
                  {c === 'new' ? 'أول ما أوردر يوصل هتسمع رنة.' : c === 'bill' ? 'الأوردرات اللي اتسلمت ولسه متدفعتش بتظهر هنا.' : null}
                </Empty>
              ) : by[c].map((o) => (
                <OrderCard key={o.id} order={o} fresh={fresh.includes(o.id)} late={lateIds.has(o.id)} onStatus={onStatus} onEdit={onEdit} onPrint={onPrint} onPay={onPay} can={can} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
