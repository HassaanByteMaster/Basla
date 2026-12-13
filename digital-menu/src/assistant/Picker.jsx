import { useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Minus, Pin, PinOff, Plus, Search, X } from 'lucide-react';
import { defaultOption, money, norm } from './lib';
import { usePress } from './hooks';
import { Thumb } from './ui';

// اختيار الحجم والكمية: بيفتح بالضغطة الطويلة أو لما الصنف ليه أحجام
export function SizeSheet({ item, preferSize, onAdd, onClose, pinned, onTogglePin }) {
  const [qty, setQty] = useState(1);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const options = item.options || [{ name: '', label: 'عادي', price: item.price }];
  const def = defaultOption(item, preferSize);
  return (
    <div className="ax-sheet-wrap" onClick={onClose}>
      <div className="ax-sheet" role="dialog" aria-label={item.name} onClick={(e) => e.stopPropagation()}>
        <header>
          <Thumb src={item.image} name={item.name} size={48} />
          <div><b>{item.name}</b><span>{item.category}</span></div>
          <button className="ax-icon ax-icon--sm" onClick={onClose} aria-label="اقفل"><X size={16} /></button>
        </header>
        <div className="ax-sheet__qty">
          <span>الكمية</span>
          <div className="ax-qty ax-qty--lg">
            <button onClick={() => setQty(qty + 1)} aria-label="زوّد"><Plus size={18} /></button>
            <b>{qty}</b>
            <button onClick={() => setQty(Math.max(1, qty - 1))} aria-label="قلّل"><Minus size={18} /></button>
          </div>
        </div>
        <div className="ax-sheet__opts">
          {options.map((o) => (
            <button key={o.label} className={o.name === def.name ? 'is-def' : ''} onClick={() => { onAdd(o, qty); onClose(); }}>
              <b>{o.label || 'عادي'}</b>
              <span>{money(o.price * qty)}</span>
            </button>
          ))}
        </div>
        {onTogglePin && (
          <button className="ax-link ax-sheet__pin" onClick={() => onTogglePin(item.name)}>
            {pinned ? <><PinOff size={15} /> شيله من المثبّت</> : <><Pin size={15} /> ثبّته في «الأكثر طلباً»</>}
          </button>
        )}
      </div>
    </div>
  );
}

function PopularTile({ entry, onQuick, onLong }) {
  const press = usePress(onQuick, onLong);
  const { item, size, pinned, qty } = entry;
  const opt = defaultOption(item, size);
  return (
    <button className={`ax-pop${pinned ? ' is-pinned' : ''}`} {...press}>
      <span className="ax-pop__top">
        {pinned ? <Pin size={13} /> : <Flame size={13} />}
        {!pinned && qty ? <small>{qty}</small> : null}
      </span>
      <b>{item.name}</b>
      <span className="ax-pop__meta">
        {opt.label && opt.name ? <em>{opt.label}</em> : null}
        <span>{money(opt.price)}</span>
      </span>
    </button>
  );
}

function ItemTile({ item, onTap, onLong }) {
  const press = usePress(onTap, onLong);
  const min = item.options ? Math.min(...item.options.map((o) => o.price)) : item.price;
  return (
    <button className="ax-item" {...press}>
      <Thumb src={item.image} name={item.name} size={46} />
      <span className="ax-item__txt">
        <b>{item.name}</b>
        <span>{item.options ? `من ${money(min)} · ${item.options.length} أحجام` : money(item.price)}</span>
      </span>
      {item.discount > 0 && <i className="ax-item__off">-{item.discount}%</i>}
    </button>
  );
}

// كتالوج الأصناف: الأكثر طلباً + بحث + أقسام. بيرجّع الصنف والحجم والكمية
export function Catalog({ boot, onAdd, popular = true, onTogglePin, autoFocus }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [sheet, setSheet] = useState(null);
  const searchRef = useRef(null);

  const menu = useMemo(() => (boot?.menu || []).filter((m) => !m.hidden), [boot]);
  const byName = useMemo(() => Object.fromEntries(menu.map((m) => [m.name, m])), [menu]);
  const cats = useMemo(() => (boot?.categories || []).filter((c) => menu.some((m) => m.category === c)), [boot, menu]);
  const pins = useMemo(() => boot?.pins || [], [boot]);

  // المثبّت الأول، وبعده الأكثر طلباً في آخر أسبوعين، لحد 12 صنف
  const quick = useMemo(() => {
    const pop = boot?.popular || [];
    const sizeOf = Object.fromEntries(pop.map((p) => [p.name, p.size]));
    const out = [];
    pins.forEach((n) => { if (byName[n]) out.push({ item: byName[n], size: sizeOf[n], pinned: true }); });
    pop.forEach((p) => {
      if (out.length < 12 && byName[p.name] && !pins.includes(p.name)) out.push({ item: byName[p.name], size: p.size, qty: p.qty });
    });
    return out.slice(0, 12);
  }, [boot, byName, pins]);

  const query = norm(q);
  const shown = query
    ? menu.filter((m) => norm(m.name).includes(query) || norm(m.category).includes(query))
    : menu.filter((m) => m.category === (cat || cats[0]));

  const add = (item, option, qty = 1) => {
    onAdd(item, option || defaultOption(item), qty);
  };
  const tapItem = (item) => (item.options ? setSheet({ item }) : add(item));

  useEffect(() => {
    if (!autoFocus) return undefined;
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [autoFocus]);

  return (
    <div className="ax-catalog">
      <label className="ax-search">
        <Search size={18} />
        <input
          ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر على صنف…"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && shown.length === 1) { tapItem(shown[0]); setQ(''); }
            if (e.key === 'Escape') setQ('');
          }}
        />
        {q ? <button onClick={() => setQ('')} aria-label="امسح"><X size={16} /></button> : autoFocus && <kbd className="ax-kbd">/</kbd>}
      </label>

      {popular && !query && quick.length > 0 && (
        <section className="ax-quick">
          <div className="ax-quick__head">
            <b>الأكثر طلباً</b>
            <span>ضغطة تضيف · ضغطة طويلة للحجم</span>
          </div>
          <div className="ax-quick__grid">
            {quick.map((e) => (
              <PopularTile
                key={e.item.name} entry={e}
                onQuick={() => add(e.item, defaultOption(e.item, e.size))}
                onLong={() => setSheet({ item: e.item, size: e.size })}
              />
            ))}
          </div>
        </section>
      )}

      {!query && (
        <div className="ax-cats" role="tablist">
          {cats.map((c) => (
            <button key={c} role="tab" aria-selected={(cat || cats[0]) === c} className={(cat || cats[0]) === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>
          ))}
        </div>
      )}

      <div className="ax-items">
        {shown.map((m) => (
          <ItemTile key={m.name} item={m} onTap={() => tapItem(m)} onLong={() => setSheet({ item: m })} />
        ))}
        {query && !shown.length && <div className="ax-items__none">مفيش صنف بالاسم ده</div>}
      </div>

      {sheet && (
        <SizeSheet
          item={sheet.item} preferSize={sheet.size} onClose={() => setSheet(null)}
          onAdd={(o, qty) => add(sheet.item, o, qty)}
          pinned={pins.includes(sheet.item.name)} onTogglePin={onTogglePin}
        />
      )}
    </div>
  );
}
