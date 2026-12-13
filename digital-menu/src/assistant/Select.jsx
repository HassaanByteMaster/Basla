import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

const GAP = 6;
const ROW = 42;

// قايمة منسدلة بدل الـ select العادي: بتتفتح فوق العناصر (portal) فمش بتتقص جوه الدرج أو التيكت،
// وبتشتغل بالكيبورد (الأسهم و Enter و Esc وأول حرف)
export default function Select({
  value, onChange, options, placeholder = 'اختار', size = 'md', variant = '', block = false,
  ariaLabel, icon, minWidth = 190, className = '', trigger, title,
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const list = useRef(null);
  const typed = useRef({ q: '', t: 0 });

  const idx = options.findIndex((o) => o.value === value);
  const current = options[idx];

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return null;
    const width = Math.max(r.width, minWidth);
    const height = Math.min(310, options.length * ROW + 12);
    const below = window.innerHeight - r.bottom - GAP - 8;
    const up = below < height && r.top > below;
    const left = Math.min(Math.max(8, r.right - width), window.innerWidth - width - 8);
    return {
      left, width,
      ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }),
      maxHeight: Math.max(140, Math.min(310, up ? r.top - GAP - 8 : below)),
      origin: up ? 'bottom' : 'top',
    };
  };

  const show = () => {
    setPos({ ...place(), root: btn.current.closest('.ax-root') || document.body });
    setActive(Math.max(0, idx));
    setOpen(true);
  };
  const hide = (focusBack = true) => {
    setOpen(false);
    if (focusBack) btn.current?.focus();
  };
  const choose = (o) => {
    if (o.disabled) return;
    if (o.value !== value) onChange(o.value);
    hide();
  };

  // بيقفل لو ضغطت برّه، وبيتحرك مع الـ scroll وتغيير حجم الشاشة
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!list.current?.contains(e.target) && !btn.current?.contains(e.target)) hide(false);
    };
    const onMove = () => setPos((p) => ({ ...place(), root: p?.root || document.body }));
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    list.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  });

  useEffect(() => {
    if (open) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const step = (from, dir) => {
    for (let k = 1; k <= options.length; k++) {
      const i = (from + dir * k + options.length * 2) % options.length;
      if (!options[i].disabled) return i;
    }
    return from;
  };

  const onListKey = (e) => {
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'ArrowDown') { stop(); setActive((a) => step(a, 1)); }
    else if (e.key === 'ArrowUp') { stop(); setActive((a) => step(a, -1)); }
    else if (e.key === 'Home') { stop(); setActive(step(-1, 1)); }
    else if (e.key === 'End') { stop(); setActive(step(options.length, -1)); }
    else if (e.key === 'Enter' || e.key === ' ') { stop(); if (options[active]) choose(options[active]); }
    else if (e.key === 'Escape') { stop(); hide(); }
    else if (e.key === 'Tab') hide(false);
    else if (e.key.length === 1) {
      const now = e.timeStamp;
      typed.current = { q: (now - typed.current.t < 700 ? typed.current.q : '') + e.key, t: now };
      const i = options.findIndex((o) => !o.disabled && String(o.label).startsWith(typed.current.q));
      if (i !== -1) setActive(i);
    }
  };

  const onBtnKey = (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); }
  };

  const cls = trigger
    ? [className, open && 'is-open'].filter(Boolean).join(' ')
    : ['ax-dd', `ax-dd--${size}`, variant && `ax-dd--${variant}`, block && 'ax-dd--block', open && 'is-open', className].filter(Boolean).join(' ');

  return (
    <>
      <button
        ref={btn} type="button" className={cls} aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel} title={title}
        onClick={(e) => { e.stopPropagation(); if (open) hide(); else show(); }} onKeyDown={onBtnKey}
      >
        {trigger || <>
        {icon}
        {current?.tone && <i className={`ax-dd__dot is-${current.tone}`} />}
        <span className={`ax-dd__val${current ? '' : ' is-ph'}`}>{current ? current.label : placeholder}</span>
        {current?.hint != null && <small className="ax-dd__hint">{current.hint}</small>}
        <ChevronDown size={size === 'sm' ? 14 : 16} className="ax-dd__chev" />
        </>}
      </button>
      {open && pos && createPortal(
        <ul
          ref={list} role="listbox" tabIndex={-1} className={`ax-dd-list from-${pos.origin}`} aria-label={ariaLabel}
          aria-activedescendant={`ax-opt-${active}`} onKeyDown={onListKey}
          style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight }}
        >
          {options.map((o, i) => (
            <li
              key={String(o.value)} id={`ax-opt-${i}`} data-i={i} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
              className={`ax-opt${i === active ? ' is-active' : ''}${o.value === value ? ' is-sel' : ''}${o.disabled ? ' is-off' : ''}`}
              onPointerEnter={() => !o.disabled && setActive(i)}
              onClick={() => choose(o)}
            >
              <span className="ax-opt__check">{o.icon || (o.value === value && <Check size={15} strokeWidth={2.6} />)}</span>
              {o.tone && <i className={`ax-dd__dot is-${o.tone}`} />}
              <span className="ax-opt__label">{o.label}{o.sub && <small>{o.sub}</small>}</span>
              {o.hint != null && <span className="ax-opt__hint">{o.hint}</span>}
            </li>
          ))}
        </ul>,
        pos.root,
      )}
    </>
  );
}
