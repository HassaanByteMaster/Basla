import { ArrowLeft, Check, Eye, EyeOff, Loader2, Minus, Plus, ReceiptText, Tag, Trash2, X } from 'lucide-react';
import { STATUS, money } from './lib';

function CardActions({ state, confirmLabel, onConfirm, onCancel, disabled, danger }) {
  if (state === 'sending') return <div className="ax-card__status"><Loader2 size={16} className="ax-spin" /> بيتنفّذ…</div>;
  if (state === 'cancelled') return <div className="ax-card__status">اتلغى، ومحصلش أي تغيير.</div>;
  if (state !== 'pending') return null;
  return (
    <div className="ax-card__actions">
      <button className={`ax-btn ${danger ? 'ax-btn--danger' : 'ax-btn--primary'}`} onClick={onConfirm} disabled={disabled}>
        <Check size={17} /> {confirmLabel}
      </button>
      <button className="ax-btn ax-btn--quiet" onClick={onCancel}><X size={17} /> إلغاء</button>
    </div>
  );
}

// ── تيكت الأوردر: يتعدّل قبل التأكيد، والسعر النهائي بيتحسب تاني على السيرفر
export function OrderTicket({ action, onEdit, onConfirm, onCancel }) {
  const edit = action.edit || { table: action.table, note: action.note || '', lines: action.lines.map((l) => ({ ...l })) };
  const pending = action.state === 'pending';
  const lines = edit.lines.filter((l) => l.qty > 0);
  const total = lines.reduce((s, l) => s + l.unit * l.qty, 0);

  const setLine = (i, changes) => {
    const next = edit.lines.map((l, j) => {
      if (j !== i) return l;
      const merged = { ...l, ...changes };
      if ('size' in changes && l.sizes) {
        const s = l.sizes.find((x) => x.name === changes.size);
        if (s) merged.unit = s.price;
      }
      return merged;
    });
    onEdit({ ...edit, lines: next });
  };

  return (
    <div className={`ax-ticket ax-ticket--${action.state}`}>
      <div className="ax-ticket__head">
        <span className="ax-ticket__title"><ReceiptText size={16} /> أوردر جديد</span>
        <label className="ax-ticket__table">
          طاولة
          <input
            value={edit.table} disabled={!pending}
            onChange={(e) => onEdit({ ...edit, table: e.target.value })}
          />
        </label>
      </div>

      <ul className="ax-ticket__lines">
        {edit.lines.map((l, i) => (
          <li key={i} className={l.qty === 0 ? 'is-removed' : ''}>
            {pending ? (
              <div className="ax-qty">
                <button onClick={() => setLine(i, { qty: l.qty + 1 })} aria-label="زوّد"><Plus size={14} /></button>
                <b>{l.qty}</b>
                <button onClick={() => setLine(i, { qty: Math.max(0, l.qty - 1) })} aria-label="قلّل"><Minus size={14} /></button>
              </div>
            ) : <span className="ax-ticket__qty">{l.qty}×</span>}
            <div className="ax-ticket__name">
              {l.name}
              {pending && l.sizes ? (
                <select value={l.size} onChange={(e) => setLine(i, { size: e.target.value })}>
                  {l.sizes.map((s) => <option key={s.label} value={s.name}>{s.label} · {s.price}</option>)}
                </select>
              ) : l.size && <em> ({l.size})</em>}
            </div>
            <span className="ax-ticket__price">{money(l.unit * l.qty)}</span>
            {pending && (
              <button className="ax-ticket__rm" onClick={() => setLine(i, { qty: 0 })} aria-label="شيل الصنف"><Trash2 size={15} /></button>
            )}
          </li>
        ))}
      </ul>

      {pending ? (
        <input
          className="ax-ticket__note-input" placeholder="ملاحظة للمطبخ (اختياري)"
          value={edit.note} onChange={(e) => onEdit({ ...edit, note: e.target.value })}
        />
      ) : edit.note && <div className="ax-ticket__note">ملاحظة: {edit.note}</div>}

      <div className="ax-ticket__total"><span>الإجمالي</span><b>{money(total)}</b></div>

      <CardActions
        state={action.state} confirmLabel="أكّد وابعته للمطبخ" disabled={!lines.length || !String(edit.table).trim()}
        onConfirm={() => onConfirm({ table: edit.table, note: edit.note, lines: lines.map((l) => ({ name: l.name, size: l.size, qty: l.qty })) })}
        onCancel={onCancel}
      />
      {action.state === 'done' && <div className="ax-stamp">اتسجّل · رقم {action.result?.orderId}</div>}
    </div>
  );
}

function StatusChip({ status, label }) {
  const s = STATUS[status];
  return <span className={`ax-chip ax-chip--${s?.tone || 'muted'}`}>{s?.label || label}</span>;
}

export function StatusCard({ action, onConfirm, onCancel }) {
  const cancel = action.to === 'cancelled';
  return (
    <div className={`ax-card ax-card--${action.state}`}>
      <div className="ax-card__eyebrow">{cancel ? 'إلغاء أوردر' : 'تغيير حالة'}</div>
      <div className="ax-card__title">أوردر #{action.orderId} <span>· طاولة {action.table}</span></div>
      <div className="ax-card__sub">{action.items.split('\n').join(' · ')}</div>
      <div className="ax-flow">
        <StatusChip status={action.from} label={action.fromLabel} />
        <ArrowLeft size={16} />
        <StatusChip status={action.to} label={action.toLabel} />
      </div>
      <CardActions
        state={action.state} danger={cancel} confirmLabel={cancel ? 'ألغي الأوردر' : 'غيّر الحالة'}
        onConfirm={() => onConfirm()} onCancel={onCancel}
      />
      {action.state === 'done' && <div className="ax-card__done"><Check size={16} /> اتغيرت</div>}
    </div>
  );
}

export function MenuCard({ action, onConfirm, onCancel }) {
  const icon = action.change === 'price' ? <Tag size={16} /> : action.change === 'hide' ? <EyeOff size={16} /> : <Eye size={16} />;
  const what = action.change === 'price' ? `سعر ${action.size ? `الحجم ${action.size}` : ''}` : 'الظهور في المنيو';
  const fmt = (v) => (action.change === 'price' ? money(v) : v);
  return (
    <div className={`ax-card ax-card--${action.state}`}>
      <div className="ax-card__eyebrow">{icon} تعديل المنيو</div>
      <div className="ax-card__title">{action.item} <span>· {action.category}</span></div>
      <div className="ax-card__sub">{what}</div>
      <div className="ax-flow ax-flow--values">
        <s>{fmt(action.from)}</s>
        <ArrowLeft size={16} />
        <b>{fmt(action.to)}</b>
      </div>
      <CardActions state={action.state} confirmLabel="نفّذ التعديل" onConfirm={() => onConfirm()} onCancel={onCancel} />
      {action.state === 'done' && <div className="ax-card__done"><Check size={16} /> اتعدّل في الشيت والمنيو</div>}
    </div>
  );
}

export function ReportCard({ report }) {
  const maxItem = Math.max(1, ...report.top_items.map((t) => t.qty));
  const maxHour = Math.max(1, ...report.by_hour.map((h) => h.orders));
  return (
    <div className="ax-report">
      <div className="ax-report__head">
        <span>تقرير {report.period}</span>
        {report.cancelled > 0 && <span className="ax-report__muted">{report.cancelled} ملغي مش محسوب</span>}
      </div>
      <div className="ax-report__kpis">
        <div><small>الإيراد</small><b>{money(report.revenue_egp)}</b></div>
        <div><small>الطلبات</small><b>{report.orders_counted}</b></div>
        <div><small>متوسط الطلب</small><b>{money(report.avg_order_egp)}</b></div>
      </div>
      {report.top_items.length > 0 && (
        <div className="ax-report__block">
          <small>أكتر الأصناف</small>
          {report.top_items.map((t) => (
            <div key={t.item} className="ax-bar">
              <span className="ax-bar__label">{t.item}</span>
              <span className="ax-bar__track"><i style={{ width: `${(t.qty / maxItem) * 100}%` }} /></span>
              <span className="ax-bar__val">{t.qty}</span>
            </div>
          ))}
        </div>
      )}
      {report.by_hour.length > 1 && (
        <div className="ax-report__block">
          <small>الطلبات حسب الساعة{report.peak_hour && ` · الذروة ${report.peak_hour}`}</small>
          <div className="ax-hours">
            {report.by_hour.map((h) => (
              <div key={h.hour} className="ax-hours__col" title={`${h.hour}:00 · ${h.orders} طلب`}>
                <i style={{ height: `${(h.orders / maxHour) * 100}%` }} />
                <span>{Number(h.hour)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
