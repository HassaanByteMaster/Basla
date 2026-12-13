import { useState } from 'react';
import { Table2, BarChart3 } from 'lucide-react';
import { num } from './lib';

// لون الفترة الحالية --c1 والفترة اللي قبلها --c2 (الاتنين متجربين لعمى الألوان في الثيمين)

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

export function Legend({ items }) {
  return (
    <div className="ax-legend">
      {items.map((it) => <span key={it.label}><i style={{ background: it.color }} />{it.label}</span>)}
    </div>
  );
}

// أعمدة رأسية، ومعاها عمود المقارنة لو موجود. كل عمود عليه tooltip بالماوس وبالكيبورد
export function ColumnChart({ rows, fmt = num, labelFmt = (r) => r.label, height = 170, compareLabel, currentLabel = 'الفترة دي' }) {
  const [hover, setHover] = useState(null);
  const hasCmp = rows.some((r) => r.compare != null);
  const max = niceMax(Math.max(0, ...rows.map((r) => Math.max(r.value, r.compare || 0))));
  const peak = rows.reduce((b, r, i) => (r.value > (rows[b]?.value ?? -1) ? i : b), 0);
  const ticks = [max, max / 2, 0];

  return (
    <div className="ax-cols" style={{ '--h': `${height}px` }}>
      {hasCmp && <Legend items={[{ label: currentLabel, color: 'var(--c1)' }, { label: compareLabel || 'اللي قبلها', color: 'var(--c2)' }]} />}
      <div className="ax-cols__plot">
        <div className="ax-cols__grid">
          {ticks.map((t) => <span key={t}><em>{fmt(t)}</em></span>)}
        </div>
        <div className="ax-cols__bars">
          {rows.map((r, i) => (
            <div
              key={r.key} className={`ax-cols__slot${hover === i ? ' is-hover' : ''}`} tabIndex={0}
              onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              aria-label={`${labelFmt(r)}: ${fmt(r.value)}`}
            >
              <div className="ax-cols__pair">
                <i className="c1" style={{ height: `${(r.value / max) * 100}%` }} />
                {hasCmp && <i className="c2" style={{ height: `${((r.compare || 0) / max) * 100}%` }} />}
              </div>
              {i === peak && r.value > 0 && !hasCmp && rows.length > 1 && <b className="ax-cols__peak" style={{ bottom: `calc(${(r.value / max) * 100}% + 4px)` }}>{fmt(r.value)}</b>}
              {hover === i && (
                <div className={`ax-tip${i > rows.length / 2 ? ' ax-tip--end' : ''}`} role="tooltip">
                  <small>{labelFmt(r)}</small>
                  <span><i style={{ background: 'var(--c1)' }} /><b>{fmt(r.value)}</b></span>
                  {hasCmp && <span><i style={{ background: 'var(--c2)' }} /><b>{fmt(r.compare || 0)}</b></span>}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="ax-cols__axis">
        {rows.map((r, i) => (
          <span key={r.key}>{rows.length > 16 && i % Math.ceil(rows.length / 12) ? '' : labelFmt(r)}</span>
        ))}
      </div>
    </div>
  );
}

// قايمة مترتبة بأشرطة أفقية والرقم مكتوب جنب كل شريط
export function BarList({ rows, fmt = num, compareLabel, sub }) {
  const [hover, setHover] = useState(null);
  const hasCmp = rows.some((r) => r.compare != null);
  const max = Math.max(1, ...rows.map((r) => Math.max(r.value, r.compare || 0)));
  return (
    <div className="ax-barlist">
      {hasCmp && <Legend items={[{ label: 'الفترة دي', color: 'var(--c1)' }, { label: compareLabel || 'اللي قبلها', color: 'var(--c2)' }]} />}
      {rows.map((r, i) => (
        <div
          key={r.key} className={`ax-barlist__row${hover === i ? ' is-hover' : ''}`} tabIndex={0}
          onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(i)} onBlur={() => setHover(null)}
        >
          <span className="ax-barlist__label" title={r.label}>{r.label}</span>
          <span className="ax-barlist__track">
            <i className="c1" style={{ width: `${(r.value / max) * 100}%` }} />
            {hasCmp && <i className="c2" style={{ width: `${((r.compare || 0) / max) * 100}%` }} />}
          </span>
          <span className="ax-barlist__val">
            <b>{fmt(r.value)}</b>
            {hasCmp && <small>{fmt(r.compare || 0)}</small>}
            {sub && !hasCmp && <small>{sub(r)}</small>}
          </span>
        </div>
      ))}
    </div>
  );
}

export function ChartTable({ rows, fmt = num, labelFmt = (r) => r.label, compareLabel }) {
  const hasCmp = rows.some((r) => r.compare != null);
  return (
    <table className="ax-table ax-table--mini">
      <thead><tr><th>البند</th><th>القيمة</th>{hasCmp && <th>{compareLabel || 'اللي قبلها'}</th>}</tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}><td>{labelFmt(r)}</td><td>{fmt(r.value)}</td>{hasCmp && <td>{fmt(r.compare || 0)}</td>}</tr>
        ))}
      </tbody>
    </table>
  );
}

// كارت فيه رسم وزرار يحوّله لجدول
export function ChartCard({ title, hint, rows, children, tableProps, className = '' }) {
  const [table, setTable] = useState(false);
  return (
    <section className={`ax-chart-card ${className}`}>
      <header>
        <div><b>{title}</b>{hint && <span>{hint}</span>}</div>
        {rows?.length > 0 && (
          <button className="ax-icon ax-icon--sm" onClick={() => setTable(!table)} title={table ? 'اعرض الرسم' : 'اعرض كجدول'}>
            {table ? <BarChart3 size={16} /> : <Table2 size={16} />}
          </button>
        )}
      </header>
      {!rows?.length ? <div className="ax-chart-card__empty">مفيش بيانات في الفترة دي</div>
        : table ? <ChartTable rows={rows} {...tableProps} /> : children}
    </section>
  );
}
