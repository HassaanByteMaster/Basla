import { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus, Plus, Trash2, X } from 'lucide-react';
import { STATUS, money, pctChange } from './lib';
import Select from './Select';

export function StatusChip({ status, label }) {
  const s = STATUS[status];
  return <span className={`ax-chip ax-chip--${s?.tone || 'muted'}`}>{s?.label || label || status}</span>;
}

export function Seg({ value, onChange, options, className = '' }) {
  return (
    <div className={`ax-seg ${className}`} role="tablist">
      {options.map((o) => (
        <button key={o.key} type="button" role="tab" aria-selected={value === o.key} className={value === o.key ? 'on' : ''} onClick={() => onChange(o.key)}>
          {o.icon}{o.label}{o.count != null && <i>{o.count}</i>}
        </button>
      ))}
    </div>
  );
}

// درج جانبي للتعديل: بيقفل بـ Esc أو بالضغط برّه
export function Drawer({ open, onClose, title, sub, children, footer, wide }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="ax-drawer-wrap">
      <div className="ax-drawer-scrim" onClick={onClose} />
      <aside className={`ax-drawer${wide ? ' ax-drawer--wide' : ''}`} role="dialog" aria-label={title}>
        <header className="ax-drawer__head">
          <div><b>{title}</b>{sub && <span>{sub}</span>}</div>
          <button className="ax-icon" onClick={onClose} aria-label="اقفل"><X size={18} /></button>
        </header>
        <div className="ax-drawer__body">{children}</div>
        {footer && <footer className="ax-drawer__foot">{footer}</footer>}
      </aside>
    </div>
  );
}

export function Delta({ cur, prev, invert }) {
  const p = pctChange(cur, prev);
  if (p == null) return null;
  const up = p > 0;
  const good = invert ? !up : up;
  if (p === 0) return <span className="ax-delta">— زي اللي قبلها</span>;
  return (
    <span className={`ax-delta ${good ? 'is-up' : 'is-down'}`}>
      {up ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
      {Math.abs(p)}%
    </span>
  );
}

// سطور الأوردر: الكمية والحجم والحذف، مشتركة بين الكاشير وتعديل الأوردر
export function LineList({ lines, onChange, compact }) {
  const set = (i, changes) => onChange(lines.map((l, j) => {
    if (j !== i) return l;
    const next = { ...l, ...changes };
    if ('size' in changes && l.sizes) {
      const o = l.sizes.find((s) => s.name === changes.size);
      if (o) next.unit = o.price;
    }
    return next;
  }));
  const remove = (i) => onChange(lines.filter((_, j) => j !== i));

  if (!lines.length) return null;
  return (
    <ul className={`ax-lines${compact ? ' ax-lines--compact' : ''}`}>
      {lines.map((l, i) => (
        <li key={`${l.name}|${l.size}|${i}`} className={l.missing ? 'is-missing' : ''}>
          <div className="ax-qty">
            <button type="button" onClick={() => set(i, { qty: l.qty + 1 })} aria-label="زوّد"><Plus size={14} /></button>
            <b>{l.qty}</b>
            <button type="button" onClick={() => (l.qty > 1 ? set(i, { qty: l.qty - 1 }) : remove(i))} aria-label="قلّل"><Minus size={14} /></button>
          </div>
          <div className="ax-lines__name">
            <span>{l.name}</span>
            {l.sizes ? (
              <Select
                size="sm" ariaLabel="الحجم" minWidth={170} value={l.size || ''} onChange={(v) => set(i, { size: v })}
                options={l.sizes.map((s) => ({ value: s.name, label: s.label || 'عادي', hint: money(s.price) }))}
              />
            ) : l.size ? <em>{l.size}</em> : null}
            {l.extra && <small className="ax-lines__extra">{l.extra}</small>}
            {l.missing && <small className="ax-lines__warn">مش موجود في المنيو دلوقتي، شيله</small>}
          </div>
          <span className="ax-lines__price">{money((l.unit || 0) * l.qty)}</span>
          <button type="button" className="ax-lines__rm" onClick={() => remove(i)} aria-label="شيل الصنف"><Trash2 size={15} /></button>
        </li>
      ))}
    </ul>
  );
}

export function Empty({ icon, title, children }) {
  return (
    <div className="ax-empty-state">
      {icon}
      <b>{title}</b>
      {children && <span>{children}</span>}
    </div>
  );
}

export function Thumb({ src, name, size = 44 }) {
  const letter = String(name || '').trim().charAt(0);
  return (
    <span className="ax-thumb" style={{ width: size, height: size }}>
      {src ? <img src={src} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} /> : null}
      <i>{letter}</i>
    </span>
  );
}

// نافذة في النص (للموافقات والدفع والوردية)
export function Modal({ title, sub, icon, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="ax-sheet-wrap ax-modal-wrap" onClick={onClose}>
      <div className={`ax-sheet ax-modal${wide ? ' ax-modal--wide' : ''}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header>
          {icon && <span className="ax-modal__icon">{icon}</span>}
          <div><b>{title}</b>{sub && <span>{sub}</span>}</div>
          <button className="ax-icon ax-icon--sm" onClick={onClose} aria-label="اقفل"><X size={16} /></button>
        </header>
        <div className="ax-modal__body">{children}</div>
        {footer && <footer className="ax-modal__foot">{footer}</footer>}
      </div>
    </div>
  );
}

// لوحة أرقام كبيرة للباسورد (أسهل على التابلت من الكيبورد)
export function PinPad({ value, onChange, onSubmit, length = 8 }) {
  const press = (k) => {
    if (k === 'del') onChange(value.slice(0, -1));
    else if (k === 'ok') onSubmit?.();
    else if (value.length < length) onChange(value + k);
  };
  return (
    <div className="ax-pinpad">
      <div className="ax-pinpad__dots" aria-live="polite">
        {Array.from({ length: Math.max(4, value.length) }).map((_, i) => <i key={i} className={i < value.length ? 'on' : ''} />)}
      </div>
      <div className="ax-pinpad__keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'].map((k) => (
          <button key={k} type="button" className={`k-${k}`} onClick={() => press(k)} disabled={k === 'ok' && value.length < 4}>
            {k === 'del' ? '⌫' : k === 'ok' ? '✓' : k}
          </button>
        ))}
      </div>
    </div>
  );
}

// رقم بيعد لحد قيمته (أول ما الأرقام توصل، ومع كل تغيير)
export function CountUp({ value, format = (v) => v }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (typeof value !== 'number') return undefined;
    const start = from.current;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const t0 = performance.now();
    const d = start === 0 ? 900 : 550;
    const tick = (t) => {
      const k = reduce ? 1 : Math.min(1, (t - t0) / d);
      const e = 1 - (1 - k) ** 3;
      setShown(Math.round(start + (value - start) * e));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value]);
  return typeof value === 'number' ? format(shown) : value;
}
