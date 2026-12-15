import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine, ArrowUpFromLine, Banknote, BadgePercent, Check, CreditCard, KeyRound, Loader2, Lock, Printer,
  ShieldCheck, Smartphone, Wallet, Zap,
} from 'lucide-react';
import { PAY_KEYS, PAY_LABEL, hoursText, itemLabel, money, num, tableLabel } from './lib';
import { Drawer, Modal, PinPad } from './ui';

const PAY_ICON = { cash: Banknote, vf: Smartphone, instapay: Zap, card: CreditCard };

// ── موافقة المدير: الكاشير يدّي التابلت للمدير يكتب باسورده
export function ApprovalModal({ info, onDone }) {
  const [pin, setPin] = useState('');
  const submit = () => { if (pin.length >= 4) onDone(pin); };
  return (
    <Modal
      title="محتاج موافقة المدير" icon={<ShieldCheck size={20} />}
      sub={info?.permLabel ? `«${info.permLabel}» مش من صلاحيات الكاشير` : info?.error}
      onClose={() => onDone(null)}
    >
      {info?.bad && <div className="ax-banner ax-banner--err">باسورد الموافقة غلط، جرّب تاني.</div>}
      {!info?.bad && info?.error && info?.permLabel && <p className="ax-modal__hint">{info.error}</p>}
      <p className="ax-modal__hint">المدير أو صاحب المطعم يكتب الباسورد بتاعه هنا. الموافقة بتتسجل باسمه في السجل.</p>
      <PinPad value={pin} onChange={setPin} onSubmit={submit} />
    </Modal>
  );
}

// ── فتح وردية
export function OpenShiftModal({ request, reason, onDone }) {
  const [opening, setOpening] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const open = async () => {
    setBusy(true); setErr('');
    const r = await request({ action: 'assistantShiftOpen', opening: Number(opening) || 0 });
    setBusy(false);
    if (r.success) onDone(r.shift);
    else setErr(r.error || 'محصلش.');
  };
  return (
    <Modal
      title="افتح ورديتك" icon={<Wallet size={20} />} sub={reason || 'عد الفلوس اللي في الدرج دلوقتي واكتبها'}
      onClose={() => onDone(null)}
      footer={(
        <button className="ax-btn ax-btn--primary ax-btn--xl ax-btn--block" onClick={open} disabled={busy}>
          {busy ? <Loader2 size={18} className="ax-spin" /> : <Check size={18} />} افتح الوردية
        </button>
      )}
    >
      <label className="ax-label" htmlFor="ax-opening">الفلوس اللي في الدرج (الفكّة)</label>
      <span className="ax-box ax-box--money">
        <input id="ax-opening" inputMode="numeric" autoFocus value={opening} placeholder="0"
          onChange={(e) => setOpening(e.target.value.replace(/[^\d]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') open(); }} />
        <em className="ax-box__suf">ج.م</em>
      </span>
      {err && <div className="ax-banner ax-banner--err">{err}</div>}
    </Modal>
  );
}

function MethodPicker({ value, onChange, methods = PAY_KEYS }) {
  return (
    <div className="ax-methods" role="radiogroup" aria-label="طريقة الدفع">
      {methods.map((k) => {
        const Icon = PAY_ICON[k];
        return (
          <button key={k} type="button" role="radio" aria-checked={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>
            <Icon size={20} /> {PAY_LABEL[k]}
          </button>
        );
      })}
    </div>
  );
}

// الكاش: اللي الزبون دفعه والباقي
function CashTendered({ total, value, onChange }) {
  const quick = [...new Set([total, ...[50, 100, 200, 500].filter((x) => x > total)].slice(0, 4))];
  const change = Number(value) - total;
  return (
    <div className="ax-tender">
      <div className="ax-tender__row">
        <span className="ax-box ax-box--money">
          <span className="ax-box__pre">دفع</span>
          <input inputMode="numeric" value={value} placeholder={String(total)} onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ''))} />
          <em className="ax-box__suf">ج.م</em>
        </span>
        <div className={`ax-tender__change${change > 0 ? ' is-on' : ''}`}>
          <small>الباقي</small><b>{change > 0 ? money(change) : '—'}</b>
        </div>
      </div>
      <div className="ax-tender__quick">
        {quick.map((q) => <button key={q} type="button" className={Number(value) === q ? 'on' : ''} onClick={() => onChange(String(q))}>{q === total ? 'مظبوط' : num(q)}</button>)}
      </div>
    </div>
  );
}

// في التيكت (لو زبون التيك أواي عايز يدفع وهو بيطلب)
export function TicketPay({ total, pay, onChange }) {
  return (
    <div className="ax-tkpay">
      <MethodPicker value={pay.method} onChange={(method) => onChange({ ...pay, method })} />
      {pay.method === 'cash' && total > 0 && <CashTendered total={total} value={pay.tendered} onChange={(tendered) => onChange({ ...pay, tendered })} />}
    </div>
  );
}

// ── التحصيل: أوردر واحد أو حساب طاولة كاملة
export function PayModal({ orders, related = [], request, canDiscount, onDone, onClose, printReceipt }) {
  const [picked, setPicked] = useState(() => new Set(orders.map((o) => o.id)));
  const [list, setList] = useState(() => [...orders, ...related.filter((r) => !orders.some((o) => o.id === r.id))]);
  const [method, setMethod] = useState('cash');
  const [tendered, setTendered] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [disc, setDisc] = useState(null); // { id, value, mode, reason }
  const [print, setPrint] = useState(!!printReceipt);

  const chosen = list.filter((o) => picked.has(o.id));
  const total = chosen.reduce((s, o) => s + (o.total || 0), 0);
  const table = chosen[0]?.table;
  // لو كله جاهز أو اتسلّم، التحصيل بيقفل الأوردر (تسليم التيك أواي أو حساب الطاولة)
  const deliver = chosen.length > 0 && chosen.every((o) => o.status === 'ready' || o.status === 'delivered');
  const handsOver = deliver && chosen.some((o) => o.status === 'ready');

  const toggle = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const applyDiscount = async () => {
    const isPct = disc.mode === 'pct';
    const r = await request({ action: 'assistantDiscount', orderId: disc.id, [isPct ? 'percent' : 'amount']: Number(disc.value) || 0, reason: disc.reason });
    if (r.success) { setList((l) => l.map((o) => (o.id === disc.id ? { ...o, ...r.order } : o))); setDisc(null); setErr(''); }
    else if (!r.cancelled) setErr(r.error || 'محصلش الخصم.');
  };

  const pay = async () => {
    if (!chosen.length) return;
    setBusy(true); setErr('');
    const r = await request({ action: 'assistantPay', orderIds: chosen.map((o) => o.id), method, tendered: Number(tendered) || undefined, deliver });
    setBusy(false);
    if (r.success) onDone(r, print, handsOver);
    else if (!r.cancelled) setErr(r.error || 'محصلش التحصيل.');
  };

  return (
    <Modal
      wide title={chosen.length > 1 ? `حساب ${tableLabel(table)}` : `${handsOver ? 'حاسب وسلّم' : 'تحصيل'} أوردر #${chosen[0]?.id || orders[0]?.id}`}
      icon={<Wallet size={20} />} sub={list.length > 1 ? 'علّم الأوردرات اللي هتتحاسب مع بعض' : tableLabel(table)}
      onClose={onClose}
      footer={(
        <>
          {err && <div className="ax-banner ax-banner--err">{err}</div>}
          <div className="ax-pay__foot">
            <label className="ax-check"><input type="checkbox" checked={print} onChange={(e) => setPrint(e.target.checked)} /><i />اطبع إيصال</label>
            <button className="ax-btn ax-btn--primary ax-btn--xl" onClick={pay} disabled={busy || !chosen.length}>
              {busy ? <Loader2 size={18} className="ax-spin" /> : <Check size={18} />} حصّل {money(total)}{handsOver ? ' وسلّم' : ''}
            </button>
          </div>
        </>
      )}
    >
      <ul className="ax-pay__orders">
        {list.map((o) => (
          <li key={o.id} className={picked.has(o.id) ? 'on' : ''}>
            {list.length > 1 && <label className="ax-check"><input type="checkbox" checked={picked.has(o.id)} onChange={() => toggle(o.id)} /><i /></label>}
            <div className="ax-pay__info">
              <b>#{o.id} <span>{o.time?.slice(11)}</span></b>
              <small>{o.lines.map((l) => `${l.qty}× ${itemLabel(l)}`).join(' · ')}</small>
            </div>
            <div className="ax-pay__amt">
              {o.discount > 0 && <s>{money(o.total + o.discount)}</s>}
              <b>{money(o.total)}</b>
              {canDiscount && picked.has(o.id) && (
                <button className="ax-link" onClick={() => setDisc({ id: o.id, value: o.discount || '', mode: 'amt', reason: '' })}><BadgePercent size={13} /> خصم</button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {disc && (
        <div className="ax-disc">
          <div className="ax-disc__row">
            <span className="ax-box ax-box--sm">
              <input inputMode="numeric" autoFocus value={disc.value} placeholder="0" onChange={(e) => setDisc({ ...disc, value: e.target.value.replace(/[^\d]/g, '') })} />
              <em className="ax-box__suf">{disc.mode === 'pct' ? '%' : 'ج.م'}</em>
            </span>
            <div className="ax-seg ax-seg--sm">
              <button className={disc.mode === 'amt' ? 'on' : ''} onClick={() => setDisc({ ...disc, mode: 'amt' })}>جنيه</button>
              <button className={disc.mode === 'pct' ? 'on' : ''} onClick={() => setDisc({ ...disc, mode: 'pct' })}>%</button>
            </div>
          </div>
          <span className="ax-box ax-box--sm"><input value={disc.reason} placeholder="السبب (مثلاً: زبون دايم)" onChange={(e) => setDisc({ ...disc, reason: e.target.value })} /></span>
          <div className="ax-disc__btns">
            <button className="ax-btn ax-btn--primary" onClick={applyDiscount}><BadgePercent size={16} /> طبّق الخصم على #{disc.id}</button>
            <button className="ax-btn ax-btn--quiet" onClick={() => setDisc(null)}>إلغاء</button>
          </div>
        </div>
      )}

      <div className="ax-label">طريقة الدفع</div>
      <MethodPicker value={method} onChange={setMethod} />
      {method === 'cash' && total > 0 && <CashTendered total={total} value={tendered} onChange={setTendered} />}
    </Modal>
  );
}

// ── الوردية: ملخص + إيداع/سحب + قفل
function ShiftNumbers({ s }) {
  const rows = [
    ['بداية الدرج', s.opening], ['كاش', s.cash], ['فودافون كاش', s.vf], ['إنستاباي', s.instapay], ['فيزا', s.card],
    ['مرتجع', s.refunds ? -s.refunds : 0], ['إيداع', s.cashIn], ['سحب', s.cashOut ? -s.cashOut : 0], ['خصومات', s.discounts ? -s.discounts : 0],
  ];
  return (
    <div className="ax-shiftnums">
      <div className="ax-shiftnums__hero">
        <div><small>المبيعات</small><b>{money(s.sales)}</b><span>{num(s.orders)} أوردر</span></div>
        <div><small>الكاش المفروض في الدرج</small><b>{money(s.expectedCash)}</b><span>بداية + كاش + إيداع − سحب</span></div>
      </div>
      <dl>
        {rows.map(([k, v]) => <div key={k} className={v < 0 ? 'neg' : ''}><dt>{k}</dt><dd>{money(v)}</dd></div>)}
      </dl>
    </div>
  );
}

export function ShiftDrawer({ shift, request, onChange, onClose, onPrint, readOnly }) {
  const [mode, setMode] = useState(null); // in | out | close
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [counted, setCounted] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [closed, setClosed] = useState(null);
  const s = closed || shift;
  const variance = counted === '' ? null : Number(counted) - s.expectedCash;

  const cash = async () => {
    setBusy(true); setErr('');
    const r = await request({ action: 'assistantShiftCash', type: mode, amount: Number(amount), reason });
    setBusy(false);
    if (r.success) { onChange(r.shift); setMode(null); setAmount(''); setReason(''); }
    else if (!r.cancelled) setErr(r.error || 'محصلش.');
  };
  const close = async () => {
    setBusy(true); setErr('');
    const r = await request({ action: 'assistantShiftClose', shiftId: shift.id, counted: Number(counted), notes: reason });
    setBusy(false);
    if (r.success) { setClosed(r.shift); onChange(r.shift); setMode(null); }
    else if (!r.cancelled) setErr(r.error || 'محصلش القفل.');
  };

  return (
    <Drawer
      open onClose={onClose} title={`وردية ${s.id}`}
      sub={`${s.user} · ${s.open ? `مفتوحة من ${hoursText(s.minutes)}` : `اتقفلت ${s.closedAt}`}`}
      footer={err ? <div className="ax-banner ax-banner--err">{err}</div> : null}
    >
      <div className="ax-shift">
        {!s.open && s.variance != null && (
          <div className={`ax-variance ${s.variance === 0 ? 'is-ok' : s.variance > 0 ? 'is-over' : 'is-short'}`}>
            <small>{s.variance === 0 ? 'الدرج مظبوط' : s.variance > 0 ? 'زيادة في الدرج' : 'عجز في الدرج'}</small>
            <b>{s.variance > 0 ? '+' : ''}{money(s.variance)}</b>
            <span>المتوقع {money(s.expectedCash)} · الفعلي {money(s.counted)}{s.closedBy ? ` · قفلها ${s.closedBy}` : ''}</span>
          </div>
        )}
        <ShiftNumbers s={s} />

        {s.open && !readOnly && !mode && (
          <div className="ax-shift__actions">
            <button className="ax-btn ax-btn--ghost" onClick={() => setMode('in')}><ArrowDownToLine size={16} /> إيداع</button>
            <button className="ax-btn ax-btn--ghost" onClick={() => setMode('out')}><ArrowUpFromLine size={16} /> سحب (مصروف)</button>
            <button className="ax-btn ax-btn--primary" onClick={() => setMode('close')}><Lock size={16} /> اقفل الوردية</button>
          </div>
        )}
        {s.open && readOnly && !mode && (
          <div className="ax-shift__actions">
            <button className="ax-btn ax-btn--primary" onClick={() => setMode('close')}><Lock size={16} /> اقفلها بدله</button>
          </div>
        )}

        {(mode === 'in' || mode === 'out') && (
          <div className="ax-shift__form">
            <div className="ax-label">{mode === 'in' ? 'إيداع في الدرج' : 'سحب من الدرج'}</div>
            <span className="ax-box ax-box--money"><input inputMode="numeric" autoFocus value={amount} placeholder="0" onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} /><em className="ax-box__suf">ج.م</em></span>
            <span className="ax-box"><input value={reason} placeholder={mode === 'out' ? 'لإيه؟ (عيش، بنزين، سلفة…)' : 'ملاحظة (اختياري)'} onChange={(e) => setReason(e.target.value)} /></span>
            <div className="ax-editor__btns">
              <button className="ax-btn ax-btn--primary" onClick={cash} disabled={busy || !Number(amount)}>{busy ? <Loader2 size={16} className="ax-spin" /> : <Check size={16} />} سجّل</button>
              <button className="ax-btn ax-btn--quiet" onClick={() => setMode(null)}>إلغاء</button>
            </div>
          </div>
        )}

        {mode === 'close' && (
          <div className="ax-shift__form">
            <div className="ax-label">عد الكاش اللي في الدرج واكتبه</div>
            <span className="ax-box ax-box--money"><input inputMode="numeric" autoFocus value={counted} placeholder="0" onChange={(e) => setCounted(e.target.value.replace(/[^\d]/g, ''))} /><em className="ax-box__suf">ج.م</em></span>
            {variance != null && (
              <div className={`ax-variance ax-variance--sm ${variance === 0 ? 'is-ok' : variance > 0 ? 'is-over' : 'is-short'}`}>
                <small>{variance === 0 ? 'مظبوط' : variance > 0 ? 'زيادة' : 'عجز'}</small><b>{variance > 0 ? '+' : ''}{money(variance)}</b>
              </div>
            )}
            <span className="ax-box"><input value={reason} placeholder="ملاحظة (اختياري)" onChange={(e) => setReason(e.target.value)} /></span>
            <div className="ax-editor__btns">
              <button className="ax-btn ax-btn--primary" onClick={close} disabled={busy || counted === ''}>{busy ? <Loader2 size={16} className="ax-spin" /> : <Lock size={16} />} اقفل الوردية</button>
              <button className="ax-btn ax-btn--quiet" onClick={() => setMode(null)}>إلغاء</button>
            </div>
          </div>
        )}

        {!s.open && onPrint && (
          <button className="ax-btn ax-btn--ghost" onClick={() => onPrint(s)}><Printer size={16} /> اطبع تقرير الوردية</button>
        )}
      </div>
    </Drawer>
  );
}

// الشريحة اللي فوق: وردية مفتوحة ولا لأ
export function ShiftChip({ shift, onClick }) {
  if (!shift || !shift.open) {
    return <button className="ax-shiftchip is-closed" onClick={onClick}><Wallet size={15} /><span>افتح وردية</span></button>;
  }
  return (
    <button className="ax-shiftchip" onClick={onClick} title="ورديتك">
      <i /><span>{hoursText(shift.minutes)}</span><b>{money(shift.sales)}</b>
    </button>
  );
}

// تغيير الباسورد (في إعدادات الجهاز)
export function MyPinForm({ request, user }) {
  const [pin, setPin] = useState('');
  const [msg, setMsg] = useState(null);
  const ref = useRef(null);
  useEffect(() => () => clearTimeout(ref.current), []);
  if (user?.legacy) return <p className="ax-settings__hint">ده الباسورد الأساسي من Script Properties. لو عايز حساب باسمك، اعمله من «الإدارة ← الفريق».</p>;
  const save = async () => {
    const r = await request({ action: 'assistantMyPin', newPin: pin });
    setMsg(r.success ? { ok: true, text: 'اتغير. استخدمه المرة الجاية.' } : { ok: false, text: r.error || 'محصلش.' });
    if (r.success) setPin('');
  };
  return (
    <div className="ax-mypin">
      <span className="ax-box ax-box--sm"><KeyRound size={15} className="ax-box__icon" /><input type="password" inputMode="numeric" value={pin} placeholder="باسورد جديد (4-8 أرقام)" onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} /></span>
      <button className="ax-btn ax-btn--ghost" onClick={save} disabled={pin.length < 4}>غيّر</button>
      {msg && <small className={msg.ok ? 'ax-ok' : 'ax-err'}>{msg.text}</small>}
    </div>
  );
}
