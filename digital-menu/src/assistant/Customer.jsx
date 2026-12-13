import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft, Heart, Loader2, MessageCircle, Phone, Plus, Repeat2, Search, Sparkles, StickyNote, UserRound, UserRoundPlus, X,
} from 'lucide-react';
import { agoText, itemLabel, money, normPhone, num, waLink } from './lib';
import { Drawer, Empty, Seg, StatusChip } from './ui';

// خانة العميل في الكاشير وتعديل الأوردر: اختيارية، ولما الرقم يكمل بيدوّر على العميل لوحده
export function CustomerBox({ value, onChange, request, onRepeat, startOpen }) {
  const [open, setOpen] = useState(() => startOpen || !!(value.name || value.phone));
  const [info, setInfo] = useState({ state: 'idle' });
  const timer = useRef(null);
  const seq = useRef(0);

  const lookup = async (phone) => {
    const id = ++seq.current;
    setInfo({ state: 'loading' });
    const r = await request({ action: 'assistantCustomer', phone });
    if (id !== seq.current) return;
    if (!r.success) { setInfo({ state: r.network ? 'offline' : 'idle' }); return; }
    if (!r.found) { setInfo({ state: 'new' }); return; }
    setInfo({ state: 'found', customer: r.customer, orders: r.orders });
    if (!value.name && r.customer.name) onChange({ phone, name: r.customer.name });
  };

  const setPhone = (raw) => {
    onChange({ ...value, phone: raw });
    clearTimeout(timer.current);
    const p = normPhone(raw);
    if (p.length === 11) timer.current = setTimeout(() => lookup(p), 250);
    else setInfo({ state: 'idle' });
  };

  const clear = () => { onChange({ name: '', phone: '' }); setInfo({ state: 'idle' }); setOpen(false); };

  if (!open) {
    return (
      <button type="button" className="ax-cust-add" onClick={() => setOpen(true)}>
        <UserRoundPlus size={16} /> ضيف عميل <small>(اختياري)</small>
      </button>
    );
  }

  const c = info.customer;
  const last = info.orders?.[0];
  return (
    <div className="ax-cust">
      <div className="ax-cust__fields">
        <label className="ax-box ax-box--sm">
          <Phone size={15} className="ax-box__icon" />
          <input
            dir="ltr" type="tel" inputMode="tel" placeholder="01xxxxxxxxx" value={value.phone}
            onChange={(e) => setPhone(e.target.value)}
            onBlur={() => { const p = normPhone(value.phone); if (p.length >= 7 && p.length !== 11 && info.state === 'idle') lookup(p); }}
          />
          {info.state === 'loading' && <Loader2 size={15} className="ax-spin ax-muted" />}
        </label>
        <label className="ax-box ax-box--sm">
          <UserRound size={15} className="ax-box__icon" />
          <input placeholder="الاسم" value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} />
        </label>
        <button type="button" className="ax-icon ax-icon--sm" onClick={clear} title="شيل العميل"><X size={15} /></button>
      </div>

      {info.state === 'new' && <div className="ax-cust__new"><Sparkles size={14} /> عميل جديد، هيتسجّل مع الأوردر</div>}
      {info.state === 'offline' && <div className="ax-cust__new is-off">النت فاصل، العميل هيتسجّل لما الأوردر يتبعت</div>}
      {info.state === 'found' && c && (
        <div className="ax-cust__card">
          <div className="ax-cust__top">
            <span className="ax-avatar">{(c.name || '؟').trim().charAt(0)}</span>
            <div>
              <b>{c.name || 'من غير اسم'}</b>
              <span>طلب {c.orders} {c.orders === 1 ? 'مرة' : 'مرات'} · آخر مرة {agoText(c.daysAgo)}</span>
            </div>
          </div>
          {c.favorite && <div className="ax-cust__fav"><Heart size={13} /> بيحب {c.favorite}</div>}
          {c.notes && <div className="ax-cust__note"><StickyNote size={13} /> {c.notes}</div>}
          {last && onRepeat && (
            <button type="button" className="ax-cust__repeat" onClick={() => onRepeat(last)}>
              <Repeat2 size={15} />
              <span>كرر آخر أوردر<small>{last.lines.map((l) => `${l.qty}× ${itemLabel(l)}`).join(' · ')}</small></span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ═════════ قسم العملاء ═════════
const SORTS_OWNER = [{ key: 'recent', label: 'آخر زيارة' }, { key: 'orders', label: 'الأكثر طلبات' }, { key: 'spent', label: 'الأكثر صرفاً' }];
const SORTS_CASHIER = SORTS_OWNER.slice(0, 2);

export function CustomersPage({ request, role, onOpen, version }) {
  const owner = role === 'owner';
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recent');
  const [limit, setLimit] = useState(60);
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      setLoading(true);
      const r = await request({ action: 'assistantCustomers', filters: { q: q.trim(), sort, limit } });
      if (!alive) return;
      setLoading(false);
      if (r.success) { setRes(r); setErr(''); } else setErr(r.error || 'مش قادر أجيب العملاء.');
    }, q ? 300 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [q, sort, limit, request, version]);

  const s = res?.summary;
  return (
    <div className="ax-page ax-customers">
      {s && (
        <div className="ax-stats ax-stats--3">
          <div className="ax-stat ax-stat--hero"><small>كل العملاء</small><b>{num(s.customers)}</b><span><em>اللي اتسجل ليهم رقم مع أوردر</em></span></div>
          <div className="ax-stat"><small>بيرجعوا تاني</small><b>{num(s.returning)}</b><span><em>{s.customers ? Math.round((s.returning / s.customers) * 100) : 0}% طلبوا أكتر من مرة</em></span></div>
          <div className="ax-stat"><small>جداد الأسبوع ده</small><b>{num(s.newThisWeek)}</b><span><em>أول أوردر في آخر 7 أيام</em></span></div>
        </div>
      )}
      <div className="ax-filters">
        <label className="ax-search ax-search--sm">
          <Search size={16} />
          <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(60); }} placeholder="اسم أو رقم موبايل" />
          {q && <button onClick={() => setQ('')} aria-label="امسح"><X size={14} /></button>}
        </label>
        <Seg value={sort} onChange={(v) => { setSort(v); setLimit(60); }} options={owner ? SORTS_OWNER : SORTS_CASHIER} />
        {loading && <Loader2 size={18} className="ax-spin ax-muted" />}
      </div>
      {err && <div className="ax-banner ax-banner--err">{err}</div>}

      <div className={`ax-orders__list${loading && res ? ' is-dim' : ''}`}>
        {res && res.customers.length === 0 && (
          <Empty icon={<UserRound size={30} />} title={q ? 'مفيش عميل بالاسم أو الرقم ده' : 'لسه مفيش عملاء'}>
            {!q && 'أول ما الكاشير يكتب رقم موبايل مع أوردر، العميل هيظهر هنا.'}
          </Empty>
        )}
        {res && res.customers.length > 0 && (
          <table className="ax-table ax-table--orders ax-table--cust">
            <thead><tr><th>العميل</th><th>الموبايل</th><th>الطلبات</th>{owner && <th>الصرف</th>}<th>آخر زيارة</th><th>بيحب</th><th aria-label="فتح" /></tr></thead>
            <tbody>
              {res.customers.map((c) => (
                <tr key={c.phone} onClick={() => onOpen(c.phone)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(c.phone); }}>
                  <td>
                    <span className="ax-cust-cell">
                      <span className="ax-avatar ax-avatar--sm">{(c.name || '؟').trim().charAt(0)}</span>
                      <span><b>{c.name || 'من غير اسم'}</b>{c.notes && <small>{c.notes}</small>}</span>
                    </span>
                  </td>
                  <td className="ax-num" dir="ltr">{c.phone}</td>
                  <td className="ax-num"><b>{num(c.orders)}</b>{c.orders > 1 && <i className="ax-loyal">دايم</i>}</td>
                  {owner && <td className="ax-num"><b>{money(c.total)}</b></td>}
                  <td className="ax-muted">{agoText(c.daysAgo)}</td>
                  <td className="ax-muted">{c.favorite || '—'}</td>
                  <td><ChevronLeft size={16} className="ax-muted" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {res && res.customers.length < res.total && (
          <button className="ax-btn ax-btn--ghost ax-more" onClick={() => setLimit(limit + 60)} disabled={loading}>
            اعرض أكتر ({num(res.total - res.customers.length)} فاضلين)
          </button>
        )}
      </div>
    </div>
  );
}

export function CustomerDrawer({ phone, request, role, onClose, onOrder, onNewOrder, onChanged }) {
  const [d, setD] = useState(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      const r = await request({ action: 'assistantCustomer', phone });
      if (!alive) return;
      if (r.success && r.found) { setD(r); setNote(r.customer.notes || ''); } else setErr(r.error || 'العميل مش موجود.');
    }, 0);
    return () => { alive = false; clearTimeout(t); };
  }, [phone, request]);

  const saveNote = async () => {
    setSaving(true);
    const r = await request({ action: 'assistantCustomerNote', phone, note });
    setSaving(false);
    if (r.success) { setD((x) => ({ ...x, customer: { ...x.customer, notes: r.notes } })); onChanged?.(); }
    else setErr(r.error || 'محصلش الحفظ.');
  };

  const c = d?.customer;
  return (
    <Drawer open onClose={onClose} title={c ? (c.name || 'من غير اسم') : 'العميل'} sub={<span dir="ltr">{phone}</span>}>
      {!d && !err && <div className="ax-empty-state"><Loader2 size={22} className="ax-spin" /></div>}
      {err && <div className="ax-banner ax-banner--err" style={{ marginTop: 16 }}>{err}</div>}
      {c && (
        <div className="ax-cdetail">
          <div className="ax-cdetail__actions">
            <a className="ax-btn ax-btn--ghost" href={`tel:${phone}`}><Phone size={15} /> اتصل</a>
            <a className="ax-btn ax-btn--ghost" href={waLink(phone)} target="_blank" rel="noreferrer"><MessageCircle size={15} /> واتساب</a>
            <button className="ax-btn ax-btn--primary" onClick={() => onNewOrder({ customer: { name: c.name, phone } })}><Plus size={16} /> أوردر جديد ليه</button>
          </div>
          <div className="ax-cdetail__stats">
            <div><small>الطلبات</small><b>{num(c.orders)}</b></div>
            {role === 'owner' && <div><small>إجمالي الصرف</small><b>{money(c.total)}</b></div>}
            {role === 'owner' && <div><small>متوسط الطلب</small><b>{money(c.avg)}</b></div>}
            <div><small>آخر زيارة</small><b>{agoText(c.daysAgo)}</b></div>
            <div><small>أول طلب</small><b className="ax-num">{c.first || '—'}</b></div>
            <div><small>بيحب</small><b>{c.favorite || '—'}</b></div>
          </div>

          <label className="ax-label" htmlFor="ax-cnote">ملاحظات عن العميل <small>(بتظهر للكاشير لما يكتب رقمه)</small></label>
          <div className="ax-cdetail__note">
            <span className="ax-box ax-box--area">
              <textarea id="ax-cnote" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: بيحب الأكل حار، بيدفع فودافون كاش…" />
            </span>
            {note !== (c.notes || '') && (
              <button className="ax-btn ax-btn--primary" onClick={saveNote} disabled={saving}>{saving ? <Loader2 size={16} className="ax-spin" /> : 'احفظ'}</button>
            )}
          </div>

          <div className="ax-label">آخر الأوردرات</div>
          <ul className="ax-corders">
            {d.orders.map((o) => (
              <li key={o.id}>
                <button className="ax-corders__main" onClick={() => onOrder(o)}>
                  <span className="ax-corders__head"><b>#{o.id}</b><StatusChip status={o.status} /><span className="ax-muted ax-num">{o.time.slice(5).replace('-', '/')}</span></span>
                  <span className="ax-corders__items">{o.lines.map((l) => `${l.qty}× ${itemLabel(l)}`).join(' · ')}</span>
                </button>
                <span className="ax-corders__side">
                  <b className="ax-num">{money(o.total)}</b>
                  <button className="ax-mini" onClick={() => onNewOrder({ customer: { name: c.name, phone }, order: o })}><Repeat2 size={13} /> كرره</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Drawer>
  );
}
