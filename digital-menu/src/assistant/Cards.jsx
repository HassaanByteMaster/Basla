import { ArrowLeft, Check, Loader2, Minus, Pencil, Plus, ReceiptText, Sparkles, Trash2, UtensilsCrossed, X } from 'lucide-react';
import { itemLabel, money, num, tableLabel } from './lib';
import { BarList, ColumnChart } from './Charts';
import { Delta, StatusChip } from './ui';
import Select from './Select';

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
          <input value={edit.table} disabled={!pending} onChange={(e) => onEdit({ ...edit, table: e.target.value })} />
        </label>
      </div>

      <ul className="ax-ticket__lines">
        {edit.lines.map((l, i) => (
          <li key={i} className={l.qty === 0 ? 'is-removed' : ''}>
            {pending ? (
              <div className="ax-qty ax-qty--paper">
                <button onClick={() => setLine(i, { qty: l.qty + 1 })} aria-label="زوّد"><Plus size={14} /></button>
                <b>{l.qty}</b>
                <button onClick={() => setLine(i, { qty: Math.max(0, l.qty - 1) })} aria-label="قلّل"><Minus size={14} /></button>
              </div>
            ) : <span className="ax-ticket__qty">{l.qty}×</span>}
            <div className="ax-ticket__name">
              {l.name}
              {pending && l.sizes ? (
                <Select
                  size="sm" variant="paper" ariaLabel="الحجم" minWidth={170} value={l.size} onChange={(v) => setLine(i, { size: v })}
                  options={l.sizes.map((s) => ({ value: s.name, label: s.label || 'عادي', hint: money(s.price) }))}
                />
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

// ── تعديل أوردر موجود: بيوري اللي اتزاد واللي اتشال
function linesDiff(oldLines, newLines) {
  const key = (l) => `${l.name}|${l.size || ''}`;
  const map = {};
  oldLines.forEach((l) => { map[key(l)] = { ...l, from: l.qty, to: 0 }; });
  newLines.forEach((l) => {
    const k = key(l);
    map[k] = map[k] ? { ...map[k], to: l.qty } : { ...l, from: 0, to: l.qty };
  });
  return Object.values(map);
}

export function EditCard({ action, onConfirm, onCancel }) {
  const rows = action.lines ? linesDiff(action.oldLines || [], action.lines) : [];
  return (
    <div className={`ax-card ax-card--${action.state}`}>
      <div className="ax-card__eyebrow"><Pencil size={14} /> تعديل أوردر</div>
      <div className="ax-card__title">أوردر #{action.orderId} <span>· {tableLabel(action.oldTable)}</span></div>
      {rows.length > 0 && (
        <ul className="ax-diff">
          {rows.map((r) => {
            const tone = r.from === 0 ? 'add' : r.to === 0 ? 'rm' : r.from !== r.to ? 'chg' : 'same';
            return (
              <li key={`${r.name}|${r.size}`} className={`is-${tone}`}>
                <span className="ax-diff__mark">{tone === 'add' ? '+' : tone === 'rm' ? '−' : tone === 'chg' ? '±' : ''}</span>
                <span className="ax-diff__name">{itemLabel(r)}</span>
                <span className="ax-diff__qty">{tone === 'chg' ? <>{r.from} <ArrowLeft size={12} /> {r.to}</> : tone === 'rm' ? <s>{r.from}</s> : r.to}</span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="ax-kv">
        {action.table !== action.oldTable && <div><span>الطاولة</span><b>{tableLabel(action.oldTable)} <ArrowLeft size={12} /> {tableLabel(action.table)}</b></div>}
        {action.note !== action.oldNote && <div><span>ملاحظة المطبخ</span><b>{action.note || '—'}</b></div>}
        {action.internalNote != null && <div><span>ملاحظة داخلية</span><b>{action.internalNote || '—'}</b></div>}
        {action.total !== action.oldTotal && <div><span>الإجمالي</span><b><s>{money(action.oldTotal)}</s> <ArrowLeft size={12} /> {money(action.total)}</b></div>}
      </div>
      <CardActions state={action.state} confirmLabel="احفظ التعديل" onConfirm={() => onConfirm()} onCancel={onCancel} />
      {action.state === 'done' && <div className="ax-card__done"><Check size={16} /> الأوردر اتعدّل</div>}
    </div>
  );
}

export function StatusCard({ action, onConfirm, onCancel }) {
  const cancel = action.to === 'cancelled';
  return (
    <div className={`ax-card ax-card--${action.state}`}>
      <div className="ax-card__eyebrow">{cancel ? 'إلغاء أوردر' : 'تغيير حالة'}</div>
      <div className="ax-card__title">أوردر #{action.orderId} <span>· {tableLabel(action.table)}</span></div>
      <div className="ax-card__sub">{String(action.items || '').split('\n').map((s) => s.replace(/\s+-\s+[^[\]]+?(?=\s*(\[|$))/, '')).join(' · ')}</div>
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

const MENU_MODE = { add: 'صنف جديد', update: 'تعديل صنف', hide: 'إخفاء صنف', show: 'إظهار صنف' };

export function MenuCard({ action, onConfirm, onCancel }) {
  return (
    <div className={`ax-card ax-card--${action.state}`}>
      <div className="ax-card__eyebrow"><UtensilsCrossed size={14} /> {MENU_MODE[action.mode] || 'تعديل المنيو'}</div>
      <div className="ax-card__title">{action.title} <span>· {action.category}</span></div>
      <div className="ax-kv">
        {(action.diff || []).map((d) => (
          <div key={d.field}>
            <span>{d.field}</span>
            <b>{d.from != null && <><s>{d.from}</s> <ArrowLeft size={12} /> </>}{d.to}</b>
          </div>
        ))}
      </div>
      <CardActions
        state={action.state} danger={action.mode === 'hide'}
        confirmLabel={action.mode === 'add' ? 'ضيف للمنيو' : action.mode === 'hide' ? 'اخفيه' : 'نفّذ التعديل'}
        onConfirm={() => onConfirm()} onCancel={onCancel}
      />
      {action.state === 'done' && <div className="ax-card__done"><Check size={16} /> اتعدّل في الشيت والمنيو</div>}
    </div>
  );
}

const METRIC = { revenue: 'الإيراد', orders: 'عدد الطلبات', qty: 'الكمية', avg: 'متوسط الطلب' };
const isMoney = (m) => m === 'revenue' || m === 'avg';
const dayLabel = (r) => (r.key.length === 10 ? `${r.key.slice(8)}/${r.key.slice(5, 7)}` : r.label);

export function AnalysisCard({ report, onAsk }) {
  const t = report.totals;
  const c = report.compare_totals;
  const fmt = isMoney(report.metric) ? money : num;
  const timeLike = ['day', 'hour', 'weekday'].includes(report.group_by);
  return (
    <div className="ax-report">
      <div className="ax-report__head">
        <span><Sparkles size={15} /> {report.period}</span>
        <small>{report.from === report.to ? report.from : `${report.from} ← ${report.to}`}</small>
      </div>
      {(report.filters?.length > 0 || report.compare_label) && (
        <div className="ax-report__tags">
          {report.filters.map((f) => <span key={f}>{f}</span>)}
          {report.compare_label && <span className="is-cmp">مقارنة بـ {report.compare_label}</span>}
        </div>
      )}
      <div className="ax-report__kpis">
        <div><small>الإيراد</small><b>{money(t.revenue)}</b>{c && <Delta cur={t.revenue} prev={c.revenue} />}</div>
        <div><small>الطلبات</small><b>{num(t.orders)}</b>{c && <Delta cur={t.orders} prev={c.orders} />}</div>
        <div><small>{report.revenue_is_estimate ? 'الكمية' : 'المتوسط'}</small><b>{report.revenue_is_estimate ? num(t.qty) : money(t.avg)}</b>{c && <Delta cur={report.revenue_is_estimate ? t.qty : t.avg} prev={report.revenue_is_estimate ? c.qty : c.avg} />}</div>
      </div>
      {report.rows?.length > 0 && (
        <div className="ax-report__block">
          <small>{METRIC[report.metric]} حسب {({ day: 'اليوم', weekday: 'يوم الأسبوع', hour: 'الساعة', item: 'الصنف', category: 'القسم', table: 'الطاولة', status: 'الحالة' })[report.group_by]}</small>
          {timeLike
            ? <ColumnChart rows={report.rows} fmt={fmt} labelFmt={report.group_by === 'day' ? dayLabel : (r) => r.label} height={130} compareLabel={report.compare_label} />
            : <BarList rows={report.rows} fmt={fmt} compareLabel={report.compare_label} />}
        </div>
      )}
      {report.revenue_is_estimate && <p className="ax-report__foot">إيراد الأصناف تقديري بأسعار المنيو الحالية.</p>}
      {onAsk && <button className="ax-link" onClick={onAsk}>افتح التقارير الكاملة</button>}
    </div>
  );
}

