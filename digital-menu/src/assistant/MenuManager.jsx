import { useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, ImageIcon, ImageUp, Loader2, Pencil, Pin, Plus, Search, Trash2, X } from 'lucide-react';
import { money, norm, shrinkImage } from './lib';
import { Drawer, Empty, Seg, Thumb } from './ui';
import Select from './Select';

const blank = (category) => ({ category: category || '', name: '', price: '', sizes: [], discount: 0, description: '', image: '', hidden: false });

function MenuForm({ item, categories, request, onClose, onSaved }) {
  const isNew = !item.row;
  const [f, setF] = useState(() => ({
    ...item,
    price: item.basePrice ?? item.price ?? '',
    sizes: (item.sizes || []).map((s) => ({ ...s })),
  }));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const setSize = (i, k, v) => setF({ ...f, sizes: f.sizes.map((s, j) => (j === i ? { ...s, [k]: v } : s)) });

  const d = Math.max(0, Math.min(90, Number(f.discount) || 0));
  const after = (p) => Math.round((Number(p) || 0) * (1 - d / 100));

  // الصورة بتتصغّر على الجهاز الأول، وبعدين تترفع على Drive وترجع بلينك
  const upload = async (file) => {
    if (!file) return;
    setUploading(true); setErr('');
    try {
      const img = await shrinkImage(file);
      const r = await request({ action: 'assistantUploadImage', image: { ...img, name: f.name || 'صنف' } });
      if (r.success) setF((x) => ({ ...x, image: r.url }));
      else setErr(r.error || 'محصلش الرفع.');
    } catch {
      setErr('مش قادر أقرا الصورة دي. جرّب JPG أو PNG.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const save = async () => {
    setSaving(true); setErr('');
    const r = await request({
      action: 'assistantMenuSave',
      item: {
        row: item.row, expectName: item.row ? item.name : undefined,
        category: f.category, name: f.name.trim(), price: Number(f.price),
        sizes: f.sizes.filter((s) => String(s.name).trim()).map((s) => ({ name: s.name.trim(), price: Number(s.price) })),
        discount: d, description: f.description, image: f.image.trim(), hidden: !!f.hidden,
      },
    });
    setSaving(false);
    if (r.success) onSaved(r.item, item);
    else setErr(r.error || 'محصلش الحفظ.');
  };

  return (
    <Drawer
      open onClose={onClose} title={isNew ? 'صنف جديد' : item.name} sub={isNew ? 'هيظهر في المنيو أول ما تحفظ' : item.category}
      footer={(
        <>
          {err && <div className="ax-banner ax-banner--err">{err}</div>}
          <div className="ax-editor__btns">
            <button className="ax-btn ax-btn--primary" onClick={save} disabled={saving || uploading || !f.name.trim() || !(Number(f.price) > 0) || !f.category}>
              {saving && <Loader2 size={18} className="ax-spin" />} {isNew ? 'ضيف للمنيو' : 'احفظ'}
            </button>
            <button className="ax-btn ax-btn--quiet" onClick={onClose}>إلغاء</button>
          </div>
        </>
      )}
    >
      <div className="ax-form">
        <label className="ax-form__f">
          <span>اسم الصنف</span>
          <span className="ax-box"><input value={f.name} onChange={set('name')} autoFocus={isNew} placeholder="مثلاً: طاجن فراخ بالمشروم" /></span>
        </label>
        <div className="ax-form__f">
          <span>القسم</span>
          <Select
            block ariaLabel="القسم" placeholder="اختار القسم" value={f.category} onChange={(v) => setF({ ...f, category: v })}
            options={categories.map((c) => ({ value: c, label: c }))}
          />
        </div>
        <div className="ax-form__row">
          <label className="ax-form__f">
            <span>السعر الأساسي</span>
            <span className="ax-box"><input inputMode="decimal" value={f.price} onChange={set('price')} placeholder="0" /><em className="ax-box__suf">ج.م</em></span>
          </label>
          <label className="ax-form__f">
            <span>خصم</span>
            <span className="ax-box"><input inputMode="numeric" value={f.discount || ''} placeholder="0" onChange={set('discount')} /><em className="ax-box__suf">%</em></span>
          </label>
        </div>
        {d > 0 && Number(f.price) > 0 && <div className="ax-form__hint">السعر بعد الخصم: <b>{money(after(f.price))}</b></div>}

        <div className="ax-label">
          الأحجام <small>(لحد 3، اختياري)</small>
          {f.sizes.length < 3 && <button className="ax-link" onClick={() => setF({ ...f, sizes: [...f.sizes, { name: '', price: '' }] })}><Plus size={14} /> حجم</button>}
        </div>
        {f.sizes.map((s, i) => (
          <div key={i} className="ax-form__size">
            <span className="ax-box"><em className="ax-box__num">{i + 1}</em><input placeholder="الاسم (صغير، كبير…)" value={s.name} onChange={(e) => setSize(i, 'name', e.target.value)} /></span>
            <span className="ax-box"><input placeholder="السعر" inputMode="decimal" value={s.price} onChange={(e) => setSize(i, 'price', e.target.value)} /><em className="ax-box__suf">ج.م</em></span>
            <button className="ax-icon ax-icon--sm" onClick={() => setF({ ...f, sizes: f.sizes.filter((_, j) => j !== i) })} aria-label="شيل الحجم"><Trash2 size={15} /></button>
          </div>
        ))}

        <label className="ax-form__f">
          <span>الوصف <small>(بيظهر للزبون تحت اسم الصنف)</small></span>
          <span className="ax-box ax-box--area"><textarea rows={2} value={f.description} onChange={set('description')} placeholder="اختياري" /></span>
        </label>
        <div className="ax-form__f">
          <span>الصورة <small>(بتظهر للزبون في المنيو)</small></span>
          <div className={`ax-upload${f.image ? ' has-img' : ''}`}>
            {f.image ? (
              <img src={f.image} alt="" onError={(e) => { e.currentTarget.style.opacity = '0.15'; }} />
            ) : (
              <span className="ax-upload__empty"><ImageIcon size={26} /> مفيش صورة</span>
            )}
            <div className="ax-upload__actions">
              <button type="button" className="ax-btn ax-btn--ghost" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <><Loader2 size={16} className="ax-spin" /> بيرفع…</> : <><ImageUp size={16} /> {f.image ? 'غيّر الصورة' : 'ارفع من الجهاز'}</>}
              </button>
              {f.image && !uploading && (
                <button type="button" className="ax-btn ax-btn--ghost" onClick={() => setF({ ...f, image: '' })}><Trash2 size={15} /> شيلها</button>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files?.[0])} />
          </div>
          <span className="ax-box ax-box--sm"><ImageIcon size={15} className="ax-box__icon" /><input dir="ltr" value={f.image} onChange={set('image')} placeholder="أو حط لينك صورة" /></span>
        </div>
        <label className="ax-switch">
          <input type="checkbox" checked={!f.hidden} onChange={(e) => setF({ ...f, hidden: !e.target.checked })} />
          <i /> {f.hidden ? 'مخفي من المنيو' : 'ظاهر في المنيو'}
        </label>
      </div>
    </Drawer>
  );
}

export default function MenuManager({ boot, request, onItemSaved, onTogglePin, toast, limited }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [vis, setVis] = useState('all');
  const [editing, setEditing] = useState(null);
  const [busyRow, setBusyRow] = useState(null);

  const menu = useMemo(() => boot?.menu || [], [boot]);
  const categories = boot?.categories || [];
  const pins = boot?.pins || [];
  const counts = useMemo(() => menu.reduce((c, m) => ({ ...c, [m.category]: (c[m.category] || 0) + 1 }), {}), [menu]);

  const query = norm(q);
  const shown = menu.filter((m) =>
    (cat === 'all' || m.category === cat)
    && (vis === 'all' || (vis === 'hidden' ? m.hidden : !m.hidden))
    && (!query || norm(m.name).includes(query)));

  const toggleHidden = async (m) => {
    setBusyRow(m.row);
    const r = await request({
      action: 'assistantMenuSave',
      item: { row: m.row, expectName: m.name, category: m.category, name: m.name, price: m.basePrice, sizes: m.sizes, discount: m.discount, description: m.description, image: m.image, hidden: !m.hidden },
    });
    setBusyRow(null);
    if (r.success) { onItemSaved(r.item, m); toast(r.item.hidden ? `${m.name} اتخفى من المنيو` : `${m.name} رجع المنيو`); }
    else toast(r.error || 'محصلش التغيير', 'err');
  };

  return (
    <div className="ax-page ax-menu">
      <aside className="ax-menu__cats">
        <button className={cat === 'all' ? 'on' : ''} onClick={() => setCat('all')}>كل الأصناف <i>{menu.length}</i></button>
        {categories.filter((c) => counts[c]).map((c) => (
          <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c} <i>{counts[c]}</i></button>
        ))}
      </aside>

      <div className="ax-menu__main">
        <div className="ax-filters">
          <label className="ax-search ax-search--sm">
            <Search size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر على صنف" />
            {q && <button onClick={() => setQ('')} aria-label="امسح"><X size={14} /></button>}
          </label>
          <Seg value={vis} onChange={setVis} options={[{ key: 'all', label: 'الكل' }, { key: 'shown', label: 'الظاهر' }, { key: 'hidden', label: 'المخفي', count: menu.filter((m) => m.hidden).length }]} />
          {!limited && <button className="ax-btn ax-btn--primary" onClick={() => setEditing(blank(cat === 'all' ? '' : cat))}><Plus size={17} /> صنف جديد</button>}
        </div>
        {!limited && <p className="ax-menu__hint"><Pin size={13} /> المثبّت بيظهر أول حاجة في «الأكثر طلباً» عند الكاشير ({pins.length}/12)</p>}

        <div className="ax-menu__list">
          {shown.length === 0 && <Empty title="مفيش أصناف هنا" />}
          {shown.map((m) => {
            const pinned = pins.includes(m.name);
            return (
              <article key={m.row} className={`ax-mi${m.hidden ? ' is-hidden' : ''}`}>
                <Thumb src={m.image} name={m.name} size={52} />
                <div className="ax-mi__txt">
                  <b>{m.name}</b>
                  <span>{m.category}{m.description && ` · ${m.description}`}</span>
                  <div className="ax-mi__tags">
                    {m.hidden && <i className="is-hidden">مخفي</i>}
                    {m.discount > 0 && <i className="is-off">خصم {m.discount}%</i>}
                    {m.sizes.map((s) => <i key={s.name}>{s.name} {s.price}</i>)}
                  </div>
                </div>
                <div className="ax-mi__price">
                  {m.discount > 0 && <s>{money(m.basePrice)}</s>}
                  <b>{money(m.price)}</b>
                </div>
                <div className="ax-mi__btns">
                  {onTogglePin && <button className={`ax-icon ax-icon--sm${pinned ? ' is-on' : ''}`} onClick={() => onTogglePin(m.name)} disabled={m.hidden} title={pinned ? 'شيل التثبيت' : 'ثبّت عند الكاشير'}><Pin size={16} /></button>}
                  <button className="ax-icon ax-icon--sm" onClick={() => toggleHidden(m)} disabled={busyRow === m.row} title={m.hidden ? 'أظهره' : 'اخفيه'}>
                    {busyRow === m.row ? <Loader2 size={16} className="ax-spin" /> : m.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                  {!limited && <button className="ax-icon ax-icon--sm" onClick={() => setEditing(m)} title="تعديل"><Pencil size={16} /></button>}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {editing && (
        <MenuForm
          item={editing} categories={categories} request={request} onClose={() => setEditing(null)}
          onSaved={(saved, before) => { onItemSaved(saved, before); setEditing(null); toast(before.row ? 'الصنف اتعدّل' : `${saved.name} اتضاف للمنيو`); }}
        />
      )}
    </div>
  );
}
