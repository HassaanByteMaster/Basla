import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check, ChefHat, Crown, Dices, Eye, EyeOff, History, KeyRound, Loader2, Plus, RefreshCw, Search, ShieldCheck, UserCog,
  UserRound, Users, Wallet, X,
} from 'lucide-react';
import { money, num } from './lib';
import { Drawer, Empty, Seg } from './ui';
import Select from './Select';
import { ShiftDrawer } from './Money';

const ROLE_ICON = { owner: Crown, manager: ShieldCheck, cashier: UserRound, kitchen: ChefHat };
const ROLE_HINT = {
  owner: 'كل حاجة: المنيو والتقارير والفريق والفلوس',
  manager: 'الكاشير + الإلغاء والخصم والمرتجع وموافقة الكاشير، وكل الورديات والسجل',
  cashier: 'يسجّل ويعدّل ويحصّل، والإلغاء والخصم بموافقة المدير',
  kitchen: 'يشوف الأوردرات من غير أسعار ويحرّكها لحد «جاهز»',
};

function RoleChip({ role, label }) {
  const Icon = ROLE_ICON[role] || UserRound;
  return <span className={`ax-role ax-role--${role}`}><Icon size={13} /> {label}</span>;
}

// ── الفريق
function StaffForm({ user, roles, request, onClose, onSaved }) {
  const isNew = !user.id;
  const [f, setF] = useState({ name: user.name || '', role: user.role || 'cashier', pin: '', active: user.active !== false });
  const [show, setShow] = useState(isNew);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const randomPin = () => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    setF((x) => ({ ...x, pin: String(1000 + (a[0] % 9000)) }));
    setShow(true);
  };
  const save = async () => {
    setBusy(true); setErr('');
    const r = await request({ action: 'assistantStaffSave', user: { id: user.id, name: f.name, role: f.role, pin: f.pin || undefined, active: f.active } });
    setBusy(false);
    if (r.success) onSaved(r, f);
    else setErr(r.error || 'محصلش الحفظ.');
  };

  return (
    <Drawer
      open onClose={onClose} title={isNew ? 'موظف جديد' : user.name} sub={isNew ? 'كل واحد بباسورد لوحده، وكل اللي بيعمله بيتسجل باسمه' : user.roleLabel}
      footer={(
        <>
          {err && <div className="ax-banner ax-banner--err">{err}</div>}
          <div className="ax-editor__btns">
            <button className="ax-btn ax-btn--primary" onClick={save} disabled={busy || !f.name.trim() || (isNew && f.pin.length < 4)}>
              {busy ? <Loader2 size={18} className="ax-spin" /> : <Check size={18} />} {isNew ? 'ضيفه' : 'احفظ'}
            </button>
            <button className="ax-btn ax-btn--quiet" onClick={onClose}>إلغاء</button>
          </div>
        </>
      )}
    >
      <div className="ax-staffform">
        <label className="ax-label" htmlFor="ax-sname">الاسم</label>
        <span className="ax-box"><UserRound size={16} className="ax-box__icon" /><input id="ax-sname" autoFocus={isNew} value={f.name} placeholder="مثلاً: أحمد" onChange={(e) => setF({ ...f, name: e.target.value })} /></span>

        <div className="ax-label">الدور</div>
        <div className="ax-rolepick">
          {roles.map((r) => {
            const Icon = ROLE_ICON[r.key] || UserRound;
            return (
              <button key={r.key} type="button" className={`ax-rolepick__opt${f.role === r.key ? ' on' : ''}`} onClick={() => setF({ ...f, role: r.key })} aria-pressed={f.role === r.key}>
                <Icon size={18} /><b>{r.label}</b><small>{ROLE_HINT[r.key]}</small>
              </button>
            );
          })}
        </div>

        <label className="ax-label" htmlFor="ax-spin">{isNew ? 'الباسورد' : 'باسورد جديد'} <small>{isNew ? '4 لـ 8 أرقام' : 'سيبه فاضي لو مش هتغيّره'}</small></label>
        <div className="ax-pinrow">
          <span className="ax-box">
            <KeyRound size={16} className="ax-box__icon" />
            <input id="ax-spin" type={show ? 'text' : 'password'} inputMode="numeric" value={f.pin} placeholder="••••" onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, '').slice(0, 8) })} />
            <button type="button" className="ax-box__clear" onClick={() => setShow(!show)} aria-label={show ? 'اخفي' : 'اظهر'}>{show ? <EyeOff size={14} /> : <Eye size={14} />}</button>
          </span>
          <button type="button" className="ax-btn ax-btn--ghost" onClick={randomPin}><Dices size={16} /> عشوائي</button>
        </div>
        <p className="ax-modal__hint">الباسورد بيتحفظ متشفّر في الشيت، فمحدش يقدر يقراه. اديه للموظف بنفسك.</p>

        {!isNew && (
          <label className="ax-switch">
            <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
            <i /> {f.active ? 'الحساب شغال' : 'الحساب موقوف (مش هيقدر يدخل)'}
          </label>
        )}
      </div>
    </Drawer>
  );
}

function RolesMatrix({ roles, labels, approvable }) {
  const perms = Object.keys(labels);
  return (
    <div className="ax-matrix-wrap">
      <table className="ax-table ax-matrix">
        <thead><tr><th>الصلاحية</th>{roles.map((r) => <th key={r.key}><RoleChip role={r.key} label={r.label} /></th>)}</tr></thead>
        <tbody>
          {perms.map((p) => (
            <tr key={p}>
              <td>{labels[p]}</td>
              {roles.map((r) => {
                const has = r.perms.includes(p);
                const viaApproval = !has && approvable.includes(p) && r.perms.includes('orders.pay');
                return <td key={r.key} className={has ? 'is-yes' : viaApproval ? 'is-approve' : 'is-no'}>{has ? <Check size={15} /> : viaApproval ? 'بموافقة' : '—'}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StaffPage({ request, me, toast }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(null);
  const [view, setView] = useState('staff');

  const [ver, setVer] = useState(0);
  const load = useCallback(() => setVer((v) => v + 1), []);
  useEffect(() => {
    let alive = true;
    request({ action: 'assistantStaff' }).then((r) => {
      if (!alive) return;
      if (r.success) { setData(r); setErr(''); } else setErr(r.error || 'مش قادر أجيب الفريق.');
    });
    return () => { alive = false; };
  }, [request, ver]);

  const staff = data?.staff || [];
  const legacy = staff.filter((u) => u.legacy);
  const people = staff.filter((u) => !u.legacy);

  return (
    <div className="ax-admin__body">
      <div className="ax-admin__bar">
        <Seg value={view} onChange={setView} options={[{ key: 'staff', label: 'الموظفين', count: people.length }, { key: 'roles', label: 'الصلاحيات' }]} />
        <button className="ax-btn ax-btn--primary" onClick={() => setEditing({})}><Plus size={17} /> موظف جديد</button>
      </div>
      {err && <div className="ax-banner ax-banner--err">{err}</div>}
      {!data && !err && <div className="ax-loading"><Loader2 size={20} className="ax-spin" /></div>}

      {data && view === 'staff' && (
        <>
          {people.length === 0 ? (
            <Empty icon={<Users size={30} />} title="لسه مفيش موظفين">
              ضيف كل واحد بباسورد لوحده عشان تعرف مين سجّل ومين لغى ومين حصّل. بعد كده تقدر تشيل CASHIER_PIN القديم.
            </Empty>
          ) : (
            <div className="ax-staff">
              {people.map((u) => (
                <button key={u.id} className={`ax-staff__card${u.active ? '' : ' is-off'}`} onClick={() => setEditing(u)}>
                  <span className={`ax-avatar ax-avatar--${u.role}`}>{u.name.slice(0, 1)}</span>
                  <div className="ax-staff__info">
                    <b>{u.name}{u.id === me?.id && <small> (إنت)</small>}</b>
                    <RoleChip role={u.role} label={u.roleLabel} />
                  </div>
                  <div className="ax-staff__meta">
                    {!u.active && <span className="ax-paychip is-ref">موقوف</span>}
                    <small>{u.lastLogin ? `آخر دخول ${u.lastLogin}` : 'لسه مدخلش'}</small>
                  </div>
                </button>
              ))}
            </div>
          )}
          {legacy.length > 0 && (
            <div className="ax-legacy">
              <div className="ax-label">باسوردات قديمة (من Script Properties)</div>
              {legacy.map((u) => (
                <div key={u.id} className="ax-legacy__row">
                  <RoleChip role={u.role} label={u.roleLabel} />
                  <span>{u.note}</span>
                  {u.role === 'cashier' && people.some((p) => p.role === 'cashier') && <small>تقدر تمسحه من Script Properties دلوقتي.</small>}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {data && view === 'roles' && <RolesMatrix roles={data.roles} labels={data.permLabels} approvable={data.approvable} />}

      {editing && (
        <StaffForm
          user={editing} roles={data?.roles || []} request={request} onClose={() => setEditing(null)}
          onSaved={(r, f) => { setEditing(null); toast(editing.id ? `${f.name} اتعدّل` : `${f.name} اتضاف. اديله الباسورد.`); load(); }}
        />
      )}
    </div>
  );
}

// ── السجل
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const AUDIT_PERIODS = [
  { key: 'today', label: 'النهارده', range: () => ({ from: daysAgo(0) }) },
  { key: '7', label: '7 أيام', range: () => ({ from: daysAgo(6) }) },
  { key: '30', label: '30 يوم', range: () => ({ from: daysAgo(29) }) },
  { key: 'all', label: 'الكل', range: () => ({}) },
];
const actionTone = (a) => (/إلغاء|ملغي|استرجاع|سحب|خصم/.test(a) ? 'red' : /دفع|إيداع|أوردر جديد/.test(a) ? 'green' : /وردية|الفريق|الباسورد|المنيو|صنف/.test(a) ? 'amber' : 'muted');

function AuditPage({ request }) {
  const [period, setPeriod] = useState('today');
  const [user, setUser] = useState('');
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(150);
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [opts, setOpts] = useState({ users: [], actions: [] });

  const filters = useMemo(() => ({ ...AUDIT_PERIODS.find((p) => p.key === period).range(), user, action, q: q.trim(), limit }), [period, user, action, q, limit]);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      setLoading(true);
      const r = await request({ action: 'assistantAudit', filters });
      if (!alive) return;
      setLoading(false);
      if (r.success) {
        setRes(r); setErr('');
        setOpts((o) => ({ users: [...new Set([...o.users, ...r.users])], actions: [...new Set([...o.actions, ...r.actions])] }));
      } else setErr(r.error || 'مش قادر أجيب السجل.');
    }, q ? 350 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [filters, request, q]);

  return (
    <div className="ax-admin__body">
      <div className="ax-filters">
        <label className="ax-search ax-search--sm">
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="رقم أوردر، اسم صنف، سبب…" />
          {q && <button onClick={() => setQ('')} aria-label="امسح"><X size={14} /></button>}
        </label>
        <Seg value={period} onChange={setPeriod} options={AUDIT_PERIODS.map((p) => ({ key: p.key, label: p.label }))} />
        <Select ariaLabel="الموظف" value={user} onChange={setUser} icon={<UserRound size={15} className="ax-dd__icon" />}
          options={[{ value: '', label: 'كل الموظفين' }, ...opts.users.map((u) => ({ value: u, label: u }))]} />
        <Select ariaLabel="العملية" value={action} onChange={setAction} icon={<History size={15} className="ax-dd__icon" />}
          options={[{ value: '', label: 'كل العمليات' }, ...opts.actions.map((a) => ({ value: a, label: a }))]} />
      </div>
      <div className="ax-orders__sum">
        {res && <><b>{num(res.total)}</b> عملية</>}
        {loading && <Loader2 size={16} className="ax-spin" />}
      </div>
      {err && <div className="ax-banner ax-banner--err">{err}</div>}
      {res && res.entries.length === 0 && <Empty icon={<History size={30} />} title="مفيش عمليات بالفلاتر دي">كل تسجيل وتعديل وإلغاء وتحصيل بيتكتب هنا لوحده.</Empty>}
      {res && res.entries.length > 0 && (
        <ol className={`ax-audit${loading ? ' is-dim' : ''}`}>
          {res.entries.map((e, i) => (
            <li key={`${e.time}-${i}`} className={`ax-audit__item tone-${actionTone(e.action)}`}>
              <time>{e.time.slice(11)}<small>{e.time.slice(5, 10).replace('-', '/')}</small></time>
              <i className="ax-audit__dot" />
              <div className="ax-audit__body">
                <div className="ax-audit__head">
                  <b>{e.action}</b>
                  {e.target && <span className="ax-audit__target">{e.target}</span>}
                  {e.approver && <span className="ax-audit__appr"><ShieldCheck size={12} /> بموافقة {e.approver}</span>}
                </div>
                {e.details && <p>{e.details}</p>}
                <small>{e.user} · {e.role}</small>
              </div>
            </li>
          ))}
        </ol>
      )}
      {res && res.entries.length < res.total && (
        <button className="ax-btn ax-btn--ghost ax-more" onClick={() => setLimit(limit + 150)} disabled={loading}>اعرض أكتر</button>
      )}
    </div>
  );
}

// ── الورديات
function ShiftsPage({ request, onPrint }) {
  const [status, setStatus] = useState('');
  const [res, setRes] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);
  const [ver, setVer] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      const r = await request({ action: 'assistantShifts', filters: { status, limit: 80 } });
      if (!alive) return;
      setLoading(false);
      if (r.success) { setRes(r); setErr(''); } else setErr(r.error || 'مش قادر أجيب الورديات.');
    })();
    return () => { alive = false; };
  }, [request, status, ver]);

  const shifts = res?.shifts || [];
  const openCount = shifts.filter((s) => s.open).length;

  return (
    <div className="ax-admin__body">
      <div className="ax-admin__bar">
        <Seg value={status} onChange={setStatus} options={[{ key: '', label: 'كل الورديات' }, { key: 'open', label: 'المفتوحة', count: status === 'open' ? shifts.length : openCount || undefined }]} />
        <button className="ax-btn ax-btn--ghost" onClick={() => setVer((v) => v + 1)} disabled={loading}><RefreshCw size={16} className={loading ? 'ax-spin' : ''} /> تحديث</button>
      </div>
      {err && <div className="ax-banner ax-banner--err">{err}</div>}
      {res && shifts.length === 0 && <Empty icon={<Wallet size={30} />} title="مفيش ورديات لسه">أول ما الكاشير يفتح ورديته هتظهر هنا.</Empty>}
      {shifts.length > 0 && (
        <table className={`ax-table ax-table--shifts${loading ? ' is-dim' : ''}`}>
          <thead><tr><th>الوردية</th><th>الكاشير</th><th>فتح</th><th>المدة</th><th>أوردرات</th><th>المبيعات</th><th>الكاش المتوقع</th><th>الفرق</th></tr></thead>
          <tbody>
            {shifts.map((s) => (
              <tr key={s.id} onClick={() => setOpen(s)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setOpen(s); }}>
                <td className="ax-num"><b>{s.id}</b></td>
                <td>{s.user}</td>
                <td className="ax-num ax-muted">{s.openedAt.slice(5).replace('-', '/')}</td>
                <td>{s.open ? <span className="ax-paychip is-open">مفتوحة · {Math.round(s.minutes / 60 * 10) / 10} س</span> : <span className="ax-muted">{Math.round(s.minutes / 60 * 10) / 10} س</span>}</td>
                <td className="ax-num">{num(s.orders)}</td>
                <td className="ax-num"><b>{money(s.sales)}</b></td>
                <td className="ax-num">{money(s.expectedCash)}</td>
                <td className="ax-num">
                  {s.open || s.variance == null ? <span className="ax-muted">—</span> : (
                    <span className={`ax-var ${s.variance === 0 ? 'is-ok' : s.variance > 0 ? 'is-over' : 'is-short'}`}>{s.variance > 0 ? '+' : ''}{money(s.variance)}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open && (
        <ShiftDrawer
          shift={open} request={request} readOnly onPrint={onPrint} onClose={() => setOpen(null)}
          onChange={(s) => { setOpen(s); setVer((v) => v + 1); }}
        />
      )}
    </div>
  );
}

export default function Admin({ can, request, me, toast, onPrintShift }) {
  const tabs = [
    can('staff.manage') && { key: 'staff', label: 'الفريق', icon: UserCog },
    can('shifts.all') && { key: 'shifts', label: 'الورديات', icon: Wallet },
    can('audit.view') && { key: 'audit', label: 'السجل', icon: History },
  ].filter(Boolean);
  const [tab, setTab] = useState(tabs[0]?.key);
  const cur = tabs.find((t) => t.key === tab) || tabs[0];
  if (!cur) return null;
  return (
    <div className="ax-page ax-admin">
      <div className="ax-admin__tabs" role="tablist">
        {tabs.map((t) => {
          const Icon = t.icon;
          return <button key={t.key} role="tab" aria-selected={cur.key === t.key} className={cur.key === t.key ? 'on' : ''} onClick={() => setTab(t.key)}><Icon size={17} /> {t.label}</button>;
        })}
      </div>
      {cur.key === 'staff' && <StaffPage request={request} me={me} toast={toast} />}
      {cur.key === 'shifts' && <ShiftsPage request={request} onPrint={onPrintShift} />}
      {cur.key === 'audit' && <AuditPage request={request} />}
    </div>
  );
}
