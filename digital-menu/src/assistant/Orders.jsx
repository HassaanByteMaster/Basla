import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, BadgeCheck, ChefHat, ChevronLeft, Filter, Inbox, Loader2, Lock, MessageSquareText, Plus, ReceiptText, Search, Undo2, Wallet, X } from 'lucide-react';
import {
  PAY_LABEL, STATUS, STATUS_KEYS, TAKEAWAY, addLine, itemLabel, linesFromOrder, linesPayload, linesTotal, makeLine, money, normPhone, num, tableLabel,
} from './lib';
import { Catalog } from './Picker';
import { Drawer, Empty, LineList, Seg, StatusChip } from './ui';
import Select from './Select';
import { CustomerBox } from './Customer';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const PERIODS = [
  { key: 'today', label: 'النهارده', range: () => ({ from: daysAgo(0), to: daysAgo(0) }) },
  { key: 'yesterday', label: 'امبارح', range: () => ({ from: daysAgo(1), to: daysAgo(1) }) },
  { key: '7', label: '7 أيام', range: () => ({ from: daysAgo(6), to: daysAgo(0) }) },
  { key: '30', label: '30 يوم', range: () => ({ from: daysAgo(29), to: daysAgo(0) }) },
  { key: 'all', label: 'الكل', range: () => ({}) },
];
const PAGE = 50;

function PayCell({ o }) {
  if (o.refunded) return <span className="ax-paychip is-ref"><Undo2 size={12} /> مرتجع</span>;
  if (o.paid) return <span className="ax-paychip is-paid">{o.legacyPaid ? 'قديم' : PAY_LABEL[o.payMethod] || 'مدفوع'}</span>;
  if (o.status === 'cancelled') return <span className="ax-muted">—</span>;
  return <span className="ax-paychip is-due">مش مدفوع</span>;
}

export default function Orders({ request, onEdit, version }) {
  const [period, setPeriod] = useState('today');
  const [status, setStatus] = useState('all');
  const [paid, setPaid] = useState('');
  const [q, setQ] = useState('');
  const [table, setTable] = useState('');
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const filters = useMemo(() => ({
    ...PERIODS.find((p) => p.key === period).range(),
    status: status === 'all' ? '' : status, q: q.trim(), table: table.trim(), limit, paid,
  }), [period, status, q, table, limit, paid]);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      setLoading(true);
      const r = await request({ action: 'assistantOrders', filters });
      if (!alive) return;
      setLoading(false);
      if (r.success) { setRes(r); setErr(''); } else setErr(r.error || 'مش قادر أجيب الطلبات.');
    }, q || table ? 350 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [filters, request, version, q, table]);

  const reset = (fn) => (v) => { fn(v); setLimit(PAGE); };

  return (
    <div className="ax-page ax-orders">
      <div className="ax-filters">
        <label className="ax-search ax-search--sm">
          <Search size={16} />
          <input value={q} onChange={(e) => reset(setQ)(e.target.value)} placeholder="رقم الأوردر أو صنف أو ملاحظة" />
          {q && <button onClick={() => reset(setQ)('')} aria-label="امسح"><X size={14} /></button>}
        </label>
        <Seg value={period} onChange={reset(setPeriod)} options={PERIODS.map((p) => ({ key: p.key, label: p.label }))} />
        <Select
          ariaLabel="الحالة" value={status} onChange={reset(setStatus)} icon={<Filter size={15} className="ax-dd__icon" />}
          options={[
            { value: 'all', label: 'كل الحالات' },
            { value: 'active', label: 'الشغالين بس', sub: 'جديد وبيتحضّر وجاهز' },
            ...STATUS_KEYS.map((k) => ({ value: k, label: STATUS[k].label, tone: STATUS[k].tone })),
          ]}
        />
        <Select
          ariaLabel="الدفع" value={paid} onChange={reset(setPaid)} icon={<Wallet size={15} className="ax-dd__icon" />}
          options={[
            { value: '', label: 'مدفوع وغير مدفوع' },
            { value: 'unpaid', label: 'مش مدفوع بس', sub: 'محتاج يتحاسب' },
            { value: 'paid', label: 'المدفوع بس' },
          ]}
        />
        <label className="ax-box ax-box--sm ax-box--table">
          <span className="ax-box__pre">طاولة</span>
          <input value={table} onChange={(e) => reset(setTable)(e.target.value)} placeholder="الكل" inputMode="numeric" />
          {table && <button type="button" className="ax-box__clear" onClick={() => reset(setTable)('')} aria-label="امسح"><X size={13} /></button>}
        </label>
      </div>

      <div className="ax-orders__sum">
        {res && <><b>{num(res.total)}</b> أوردر{res.revenue != null && <> <span>·</span> إيراد <b>{money(res.revenue)}</b> <small>(من غير الملغي)</small></>}</>}
        {loading && <Loader2 size={16} className="ax-spin" />}
      </div>
      {err && <div className="ax-banner ax-banner--err">{err}</div>}

      <div className={`ax-orders__list${loading && res ? ' is-dim' : ''}`}>
        {res && res.orders.length === 0 && <Empty icon={<Inbox size={30} />} title="مفيش أوردرات بالفلاتر دي" />}
        {res && res.orders.length > 0 && (
          <table className="ax-table ax-table--orders">
            <thead><tr><th>#</th><th>الوقت</th><th>الطاولة</th><th>الأصناف</th><th>الإجمالي</th><th>الدفع</th><th>الحالة</th><th aria-label="فتح" /></tr></thead>
            <tbody>
              {res.orders.map((o) => (
                <tr key={o.id} onClick={() => onEdit(o)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onEdit(o); }}>
                  <td className="ax-num"><b>{o.id}</b></td>
                  <td className="ax-num ax-muted">{o.time.slice(5).replace('-', '/')}</td>
                  <td>{tableLabel(o.table)}{o.source === 'qr' && <i className="ax-src">QR</i>}{o.customerName && <small className="ax-cell-sub">{o.customerName}</small>}</td>
                  <td className="ax-orders__items">{o.lines.map((l) => `${l.qty}× ${itemLabel(l)}`).join(' · ')}{o.note && <em> — {o.note}</em>}</td>
                  <td className="ax-num"><b>{money(o.total)}</b>{o.discount > 0 && <small className="ax-cell-sub">خصم {money(o.discount)}</small>}</td>
                  <td><PayCell o={o} /></td>
                  <td><StatusChip status={o.status} /></td>
                  <td><ChevronLeft size={16} className="ax-muted" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {res && res.orders.length < res.total && (
          <button className="ax-btn ax-btn--ghost ax-more" onClick={() => setLimit(limit + PAGE)} disabled={loading}>
            اعرض أكتر ({num(res.total - res.orders.length)} فاضلين)
          </button>
        )}
      </div>
    </div>
  );
}

// ── تعديل أوردر: الأصناف والطاولة والملاحظات والحالة، والسعر بيتحسب على السيرفر
export function OrderEditor({ order, boot, menuByName, request, onClose, onSaved, onTogglePin, onPrint, onPay, can }) {
  const initial = useMemo(() => linesFromOrder(order, menuByName), [order, menuByName]);
  const [lines, setLines] = useState(initial);
  const [table, setTable] = useState(String(order.table));
  const [note, setNote] = useState(order.note || '');
  const [inote, setInote] = useState(order.internalNote || '');
  const [status, setStatus] = useState(order.status);
  const [cust, setCust] = useState({ name: order.customerName || '', phone: order.customerPhone || '' });
  const [picker, setPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const linesChanged = JSON.stringify(linesPayload(lines)) !== JSON.stringify(linesPayload(initial));
  const changes = {};
  if (linesChanged) changes.lines = linesPayload(lines);
  if (table.trim() !== String(order.table)) changes.table = table.trim();
  if (note !== (order.note || '')) changes.note = note;
  if (inote !== (order.internalNote || '')) changes.internalNote = inote;
  if (status !== order.status) changes.status = status;
  if (cust.name.trim() !== (order.customerName || '') || normPhone(cust.phone) !== (order.customerPhone || '')) changes.customer = cust;
  const dirty = Object.keys(changes).length > 0;
  const missing = lines.some((l) => l.missing);
  const disc = order.discount || 0;
  const newTotal = linesChanged ? Math.max(0, linesTotal(lines) - disc) : order.total;
  // الأوردر المدفوع أصنافه مقفولة: أي تغيير في الفلوس لازم يعدّي على الوردية
  const paid = !!order.paid && !order.refunded;
  const payable = order.paid === false && order.status !== 'cancelled' && can?.('orders.pay') && onPay;

  const save = async () => {
    if (!dirty || saving) return;
    setSaving(true); setErr('');
    const r = await request({ action: 'assistantOrderUpdate', orderId: order.id, changes });
    setSaving(false);
    if (r.success) onSaved(r.order, r);
    else if (!r.cancelled) setErr(r.error || 'محصلش الحفظ.');
  };

  return (
    <Drawer
      open onClose={onClose} wide={picker}
      title={`أوردر #${order.id}`} sub={`${order.time} · ${order.minutes < 600 ? `من ${order.minutes} دقيقة` : ''}`}
      footer={(
        <>
          {err && <div className="ax-banner ax-banner--err">{err}</div>}
          <div className="ax-editor__total">
            <span>الإجمالي{disc > 0 && <small> بعد خصم {money(disc)}</small>}</span>
            <b>{linesChanged && newTotal !== order.total && <><s>{money(order.total)}</s> <ArrowLeft size={13} /> </>}{money(newTotal)}</b>
          </div>
          <div className="ax-editor__btns">
            {payable && !dirty ? (
              <button className="ax-btn ax-btn--pay" onClick={() => onPay(order)}><Wallet size={18} /> حاسب {money(order.total)}</button>
            ) : (
              <button className="ax-btn ax-btn--primary" onClick={save} disabled={!dirty || saving || missing || !lines.length}>
                {saving ? <Loader2 size={18} className="ax-spin" /> : null} احفظ التعديل
              </button>
            )}
            {onPrint && !dirty && (
              <>
                <button className="ax-btn ax-btn--quiet" onClick={() => onPrint(order, 'kitchen')} title="اطبع تيكت المطبخ"><ChefHat size={17} /></button>
                <button className="ax-btn ax-btn--quiet" onClick={() => onPrint(order, 'receipt')} title="اطبع الإيصال"><ReceiptText size={17} /></button>
              </>
            )}
            <button className="ax-btn ax-btn--quiet" onClick={onClose}>إلغاء</button>
          </div>
        </>
      )}
    >
      <div className={`ax-editor${picker ? ' with-picker' : ''}`}>
        <div className="ax-editor__main">
          {(paid || order.refunded) && (
            <div className={`ax-paystate${order.refunded ? ' is-ref' : ''}`}>
              {order.refunded ? <Undo2 size={18} /> : <BadgeCheck size={18} />}
              <div>
                <b>{order.refunded ? 'الفلوس اترجعت' : order.legacyPaid ? 'أوردر قديم (قبل نظام الدفع)' : `مدفوع ${PAY_LABEL[order.payMethod] || ''}`}</b>
                {order.shiftId && <span>وردية {order.shiftId}</span>}
              </div>
              {paid && !order.legacyPaid && <small>الأصناف مقفولة. لو محتاج تغيّر، الغي الأوردر (الفلوس بترجع من الوردية) واعمل واحد جديد.</small>}
            </div>
          )}
          <div className="ax-label">الحالة</div>
          <div className="ax-status-pick">
            {STATUS_KEYS.map((s) => (
              <button key={s} className={`ax-chip ax-chip--${STATUS[s].tone}${status === s ? ' is-on' : ''}`} onClick={() => setStatus(s)}>{STATUS[s].label}</button>
            ))}
          </div>

          <div className="ax-editor__row">
            <label className={`ax-box ax-box--table-lg${table === TAKEAWAY ? ' is-dim' : ''}`}>
              <span className="ax-box__pre">طاولة</span>
              <input inputMode="numeric" value={table === TAKEAWAY ? '' : table} placeholder={table === TAKEAWAY ? TAKEAWAY : '—'} onChange={(e) => setTable(e.target.value)} />
            </label>
            <button className={`ax-toggle${table === TAKEAWAY ? ' on' : ''}`} onClick={() => setTable(table === TAKEAWAY ? String(order.table === TAKEAWAY ? '' : order.table) : TAKEAWAY)}>تيك أواي</button>
          </div>

          <div className="ax-label">
            الأصناف
            {!(paid && !order.legacyPaid) && <button className="ax-link" onClick={() => setPicker(!picker)}>{picker ? <><X size={14} /> اقفل المنيو</> : <><Plus size={14} /> ضيف صنف</>}</button>}
          </div>
          {paid && !order.legacyPaid ? (
            <ul className="ax-lines-ro">{lines.map((l, i) => <li key={i}><b>{l.qty}×</b> {itemLabel(l)}{l.extra && <em> · {l.extra}</em>}</li>)}</ul>
          ) : <LineList lines={lines} onChange={setLines} />}
          {!lines.length && <div className="ax-banner">الأوردر لازم يفضل فيه صنف. لو عايز تلغيه اختار «ملغي» فوق.</div>}

          <div className="ax-label">العميل</div>
          <CustomerBox value={cust} onChange={setCust} request={request} />

          <label className="ax-label" htmlFor="ax-note">ملاحظة للمطبخ</label>
          <label className="ax-box">
            <MessageSquareText size={17} className="ax-box__icon" />
            <input id="ax-note" value={note} placeholder="من غير بصل، صلصة زيادة…" onChange={(e) => setNote(e.target.value)} />
          </label>
          <label className="ax-label" htmlFor="ax-inote">ملاحظة داخلية <small>(مش بتظهر للمطبخ)</small></label>
          <label className="ax-box">
            <Lock size={16} className="ax-box__icon" />
            <input id="ax-inote" value={inote} placeholder="للإدارة بس" onChange={(e) => setInote(e.target.value)} />
          </label>
        </div>
        {picker && (
          <div className="ax-editor__picker">
            <Catalog boot={boot} onTogglePin={onTogglePin} onAdd={(item, option, qty) => setLines((ls) => addLine(ls, makeLine(item, option, qty)))} />
          </div>
        )}
      </div>
    </Drawer>
  );
}
