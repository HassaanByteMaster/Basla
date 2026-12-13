import { useCallback, useEffect, useState } from 'react';
import {
  AlarmClock, BarChart3, Bell, BellOff, ClipboardList, CloudOff, LayoutDashboard, Loader2, Lock, LogOut, Moon,
  Settings2, ShoppingCart, Sparkles, Sun, Users, UtensilsCrossed,
} from 'lucide-react';
import { BRAND_CONFIG } from './config';
import {
  ALERTS_KEY, PIN_KEY, SECTION_KEY, THEME_KEY, callApi, linesFromOrder, linesTotal, loadSettings, local, makeLine, notify, nowIso,
  playChime, store, tableLabel, uid, unlockAudio,
} from './assistant/lib';
import { useBoot, useLive, useOnline, useOutbox, useRequest, useToast } from './assistant/hooks';
import { printOrder } from './assistant/print';
import { CustomerDrawer, CustomersPage } from './assistant/Customer';
import { OutboxDrawer, SettingsDrawer } from './assistant/Device';
import BriefCard from './assistant/Brief';
import LiveBoard from './assistant/LiveBoard';
import Cashier from './assistant/Cashier';
import Orders, { OrderEditor } from './assistant/Orders';
import MenuManager from './assistant/MenuManager';
import Reports from './assistant/Reports';
import Chat from './assistant/Chat';
import './Assistant.css';

const SECTIONS = [
  { key: 'live', label: 'اللايف', title: 'الطلبات الشغالة', icon: LayoutDashboard, role: 'cashier' },
  { key: 'pos', label: 'الكاشير', title: 'أوردر جديد', icon: ShoppingCart, role: 'cashier' },
  { key: 'orders', label: 'الطلبات', title: 'كل الطلبات', icon: ClipboardList, role: 'cashier' },
  { key: 'customers', label: 'العملاء', title: 'العملاء', icon: Users, role: 'cashier' },
  { key: 'menu', label: 'المنيو', title: 'إدارة المنيو', icon: UtensilsCrossed, role: 'owner' },
  { key: 'reports', label: 'التقارير', title: 'التقارير والأرقام', icon: BarChart3, role: 'owner' },
];

function useMedia(query) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}

function Login({ onDone, theme }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!pin || busy) return;
    unlockAudio();
    setBusy(true); setErr('');
    try {
      const r = await callApi({ action: 'assistantLogin', pin });
      if (r.success) { store.set(PIN_KEY, pin); onDone(pin, r); }
      else setErr(r.error || 'الباسورد غلط.');
    } catch (e2) {
      setErr(e2?.message?.startsWith('رد غريب') ? e2.message : 'مش قادر أوصل للسيرفر. اتأكد من النت.');
    } finally { setBusy(false); }
  };

  return (
    <div className="ax-root ax-login" data-theme={theme}>
      <form className="ax-login__card" onSubmit={submit}>
        <img src={BRAND_CONFIG.logo} alt={BRAND_CONFIG.name} className="ax-login__logo" />
        <h1>لوحة {BRAND_CONFIG.name}</h1>
        <p>الكاشير والطلبات والمنيو والتقارير، ومعاهم مساعد بيفهم كلامك</p>
        <label className="ax-login__field">
          <Lock size={18} />
          <input type="password" inputMode="numeric" autoFocus placeholder="الباسورد" value={pin} onChange={(e) => setPin(e.target.value)} />
        </label>
        {err && <div className="ax-login__err">{err}</div>}
        <button className="ax-btn ax-btn--primary ax-btn--block ax-btn--xl" disabled={busy || !pin}>
          {busy ? <Loader2 size={18} className="ax-spin" /> : 'دخول'}
        </button>
        <small className="ax-login__foot">باسورد صاحب المطعم بيفتح كل حاجة، وباسورد الكاشير بيفتح الكاشير والطلبات بس.</small>
      </form>
    </div>
  );
}

function Shell({ pin, initialBoot, theme, setTheme, logout }) {
  const { boot, setBoot, refresh: refreshBoot, menuByName } = useBoot(pin, initialBoot, logout);
  const role = boot?.role;
  const owner = role === 'owner';
  const sections = SECTIONS.filter((s) => s.role === 'cashier' || owner);
  const [section, setSectionRaw] = useState(() => local.get(SECTION_KEY) || '');
  const current = sections.find((s) => s.key === section) || sections.find((s) => s.key === (owner ? 'live' : 'pos'));
  const setSection = (k) => { setSectionRaw(k); local.set(SECTION_KEY, k); };

  const docked = useMedia('(min-width: 1360px)');
  const [chatOpen, setChatOpen] = useState(false);
  const [seed, setSeed] = useState(null);
  const [editing, setEditing] = useState(null);
  const [ordersVersion, setOrdersVersion] = useState(0);
  const [alertsOn, setAlertsOn] = useState(() => local.get(ALERTS_KEY) !== '0');
  const [settings, setSettings] = useState(loadSettings);
  const [panel, setPanel] = useState(null); // settings | outbox
  const [customerPhone, setCustomerPhone] = useState(null);
  const [draft, setDraft] = useState(null);
  const [toast, showToast] = useToast();
  const request = useRequest(pin, logout);
  const online = useOnline();

  const doPrint = useCallback((order, kind, tag) => printOrder(order, kind, {
    paper: settings.paper, menuByName, footer: settings.receiptFooter, tag,
  }), [settings, menuByName]);

  const onNewOrders = useCallback((list) => {
    if (alertsOn) {
      playChime();
      notify(list.length > 1 ? `${list.length} أوردرات جديدة` : `أوردر جديد #${list[0].id}`, list.map((o) => `${tableLabel(o.table)} · ${o.total} ج.م`).join('\n'));
    }
    showToast(list.length > 1 ? `${list.length} أوردرات جديدة وصلت` : `أوردر جديد #${list[0].id} · ${tableLabel(list[0].table)}`, 'new', 4500);
    // الأوردرات اللي جاية من منيو الـ QR بس (ملاحظتها الداخلية فاضية)
    if (settings.autoKitchenIncoming) {
      list.filter((o) => !o.internalNote).reduce((p, o) => p.then(() => doPrint(o, 'kitchen')), Promise.resolve());
    }
  }, [alertsOn, showToast, settings.autoKitchenIncoming, doPrint]);

  const live = useLive(pin, logout, onNewOrders);
  const lateCount = live.data?.alerts?.length || 0;
  const newCount = (live.data?.active || []).filter((o) => o.status === 'new').length;

  // عدد الأوردرات الجديدة في عنوان التاب، عشان يبان حتى لو التاب في الخلفية
  useEffect(() => {
    document.title = `${newCount ? `(${newCount}) ` : ''}لوحة ${BRAND_CONFIG.name}`;
  }, [newCount]);

  // الصوت محتاج أول ضغطة من المستخدم عشان المتصفح يسمح بيه
  useEffect(() => {
    const once = () => unlockAudio();
    window.addEventListener('pointerdown', once, { once: true });
    return () => window.removeEventListener('pointerdown', once);
  }, []);

  // المنيو والأكثر طلباً بيتحدثوا كل 10 دقايق
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') refreshBoot(); }, 600000);
    return () => clearInterval(t);
  }, [refreshBoot]);

  // بيخلّي اللوحة تفتح حتى لو النت فاصل (بيجيب آخر نسخة محفوظة)
  useEffect(() => {
    if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);

  // Ctrl+K للمساعد، و Alt+رقم للأقسام
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setChatOpen((o) => !o); }
      if (e.altKey && /^[1-6]$/.test(e.key)) {
        const s = sections[Number(e.key) - 1];
        if (s) { e.preventDefault(); setSection(s.key); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toggleAlerts = () => {
    const next = !alertsOn;
    setAlertsOn(next);
    local.set(ALERTS_KEY, next ? '1' : '0');
    if (next) {
      unlockAudio();
      playChime();
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    }
  };

  const changed = () => { live.refresh(); setOrdersVersion((v) => v + 1); };

  const setStatus = async (orderId, status) => {
    live.patchOrder(orderId, { status });
    const r = await request({ action: 'assistantSetStatus', orderId, status });
    if (!r.success) showToast(r.error || 'محصلش التغيير', 'err');
    changed();
  };

  const autoPrint = (order, tag) => {
    if (order && settings.autoPrintCashier !== 'none') doPrint(order, settings.autoPrintCashier, tag);
  };

  const onCreated = (r) => {
    live.markSeen(r.orderId);
    showToast(`أوردر ${r.orderId} اتبعت للمطبخ · ${tableLabel(r.table)}`);
    autoPrint(r.order);
    changed();
  };

  const box = useOutbox(request, (r, it) => {
    live.markSeen(r.orderId);
    showToast(`أوردر ${it.localNo} اتبعت لما النت رجع · رقمه ${r.orderId}`);
    changed();
  });

  const asOrder = (it) => ({
    id: it.localNo, time: nowIso(), table: it.table, lines: it.lines, note: it.note,
    customerName: it.customer?.name, customerPhone: it.customer?.phone, total: it.total,
  });
  const onQueued = (item) => {
    const it = box.add(item);
    showToast(`النت فاصل: الأوردر ${it.localNo} اتحفظ على الجهاز وهيتبعت لوحده`, 'warn', 5000);
    if (settings.autoPrintCashier !== 'none') doPrint(asOrder(it), 'kitchen', 'أوفلاين');
  };

  const testPrint = (kind) => {
    const items = (boot?.menu || []).filter((m) => !m.hidden).slice(0, 3);
    const lines = items.map((m, i) => ({ ...makeLine(m, null, i + 1), extra: i === 0 ? 'من غير بصل' : '' }));
    doPrint({ id: 'تجربة', time: nowIso(), table: '5', lines, note: 'دي ورقة تجربة', total: linesTotal(lines), customerName: 'عميل تجريبي' }, kind);
  };

  const newOrderFor = ({ customer, order }) => {
    const lines = order ? linesFromOrder(order, menuByName).filter((l) => !l.missing).map((l) => ({ ...l, extra: undefined })) : [];
    setDraft({ id: uid(), customer, lines });
    setCustomerPhone(null);
    setSection('pos');
    if (!docked) setChatOpen(false);
  };

  const togglePin = async (name) => {
    const pins = boot?.pins || [];
    const next = pins.includes(name) ? pins.filter((p) => p !== name) : [...pins, name];
    if (next.length > 12) { showToast('أقصى حاجة 12 صنف مثبّت', 'err'); return; }
    setBoot((b) => ({ ...b, pins: next }));
    const r = await request({ action: 'assistantPins', pins: next });
    if (r.success) setBoot((b) => ({ ...b, pins: r.pins }));
    else { setBoot((b) => ({ ...b, pins })); showToast(r.error || 'محصلش التثبيت', 'err'); }
  };

  const onItemSaved = (item, before) => {
    if (!item) { refreshBoot(); return; }
    setBoot((b) => {
      const exists = b.menu.some((m) => m.row === item.row);
      return {
        ...b,
        menu: exists ? b.menu.map((m) => (m.row === item.row ? item : m)) : [...b.menu, item],
        pins: before?.name && before.name !== item.name ? b.pins.map((p) => (p === before.name ? item.name : p)) : b.pins,
      };
    });
    refreshBoot();
  };

  const ask = (text) => { setChatOpen(true); setSeed({ text, id: Date.now() }); };
  const chatContext = editing ? `أوردر #${editing.id} مفتوح للتعديل` : current ? `قسم ${current.label}` : '';

  if (!boot) {
    return <div className="ax-root ax-splash" data-theme={theme}><img src={BRAND_CONFIG.logo} alt="" /><Loader2 size={22} className="ax-spin" /></div>;
  }

  const Section = current.key;
  const connection = !online || live.error ? 'off' : live.data ? 'on' : 'wait';
  const failedBox = box.items.filter((x) => x.status === 'failed').length;

  return (
    <div className={`ax-root ax-shell${chatOpen && docked ? ' has-dock' : ''}${current.key === 'pos' ? ' is-pos' : ''}`} data-theme={theme}>
      <nav className="ax-rail" aria-label="الأقسام">
        <img src={BRAND_CONFIG.logo} alt={BRAND_CONFIG.name} className="ax-rail__logo" />
        {sections.map((s, i) => {
          const Icon = s.icon;
          return (
            <button key={s.key} className={`ax-rail__btn${current.key === s.key ? ' on' : ''}`} onClick={() => setSection(s.key)} title={`${s.label} (Alt+${i + 1})`}>
              <Icon size={21} />
              <span>{s.label}</span>
              {s.key === 'live' && newCount > 0 && <i className="ax-badge">{newCount}</i>}
            </button>
          );
        })}
        <button className={`ax-rail__btn ax-rail__ai${chatOpen ? ' on' : ''}`} onClick={() => setChatOpen(!chatOpen)} title="المساعد (Ctrl+K)">
          <Sparkles size={21} /><span>المساعد</span>
        </button>
      </nav>

      <div className="ax-main">
        <header className="ax-top">
          <div className="ax-top__title">
            <h1>{current.title}</h1>
            <span className={`ax-conn is-${connection}`} title={live.error || ''}>
              <i />{!online ? 'مفيش نت' : connection === 'off' ? 'مش متوصل' : connection === 'on' ? 'متوصل بالشيت' : 'بيتصل…'}
              <em>· {owner ? 'صاحب المطعم' : 'الكاشير'}</em>
            </span>
          </div>
          {box.items.length > 0 && (
            <button className={`ax-pend${failedBox ? ' is-failed' : ''}`} onClick={() => setPanel('outbox')}>
              <CloudOff size={16} /> <b>{box.items.length}</b><span>{failedBox ? 'محتاج مراجعة' : 'مستني النت'}</span>
            </button>
          )}
          {lateCount > 0 && (
            <button className="ax-late" onClick={() => setSection('live')}>
              <AlarmClock size={16} /> <b>{lateCount}</b><span>{lateCount === 1 ? 'أوردر متأخر' : 'أوردرات متأخرة'}</span>
            </button>
          )}
          <div className="ax-top__tools">
            <button className={`ax-icon${alertsOn ? ' is-on' : ''}`} onClick={toggleAlerts} title={alertsOn ? 'اقفل رنة الأوردرات' : 'شغّل رنة وإشعار الأوردرات الجديدة'}>
              {alertsOn ? <Bell size={18} /> : <BellOff size={18} />}
            </button>
            <button className="ax-icon" onClick={() => setPanel('settings')} title="إعدادات الجهاز ده (الطباعة والتنبيهات)"><Settings2 size={18} /></button>
            <button className="ax-icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الغامق'}>
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button className="ax-icon" onClick={logout} title="خروج"><LogOut size={18} /></button>
          </div>
        </header>

        <main className="ax-content">
          {!boot.fromCache && (boot.version || 0) < 4.1 && (
            <div className="ax-banner ax-banner--err ax-banner--page">
              السيرفر لسه شغال بنسخة قديمة{boot.version ? ` (${boot.version})` : ''}، فالعملاء والطباعة والملخص مش هيشتغلوا.
              حط الملفين الجداد (google-apps-script.js و assistant.gs) في Apps Script، وشغّل authorizeAssistant،
              وبعدين Deploy ← Manage deployments ← ✏️ على «AI Assistant» ← New version.
            </div>
          )}
          {Section === 'live' && (
            <LiveBoard
              live={live} role={role} onStatus={setStatus} onEdit={setEditing} onPrint={doPrint}
              brief={owner ? <BriefCard request={request} onReports={() => setSection('reports')} onAsk={ask} /> : null}
            />
          )}
          {Section === 'pos' && (
            <Cashier
              key={draft?.id || 'pos'} draft={draft} boot={boot} menuByName={menuByName} request={request}
              onCreated={onCreated} onQueued={onQueued} onTogglePin={owner ? togglePin : undefined}
            />
          )}
          {Section === 'orders' && <Orders request={request} onEdit={setEditing} version={ordersVersion} />}
          {Section === 'customers' && <CustomersPage request={request} role={role} onOpen={setCustomerPhone} version={ordersVersion} />}
          {Section === 'menu' && owner && <MenuManager boot={boot} request={request} onItemSaved={onItemSaved} onTogglePin={togglePin} toast={showToast} />}
          {Section === 'reports' && owner && <Reports request={request} onAsk={ask} />}
        </main>
      </div>

      {!chatOpen && (
        <button className="ax-fab" onClick={() => setChatOpen(true)} title="المساعد (Ctrl+K)">
          <Sparkles size={20} /> <span>المساعد</span>
        </button>
      )}

      <Chat
        pin={pin} role={role} open={chatOpen} docked={docked} onClose={() => setChatOpen(false)}
        context={chatContext} seed={seed} onAuthFail={logout} toast={showToast}
        onDone={(r) => {
          if (r.kind === 'order') { live.markSeen(r.orderId); autoPrint(r.order); }
          changed();
          if (r.kind === 'menu') onItemSaved(r.item);
        }}
        onOpenReports={owner ? () => { setSection('reports'); if (!docked) setChatOpen(false); } : undefined}
      />
      {chatOpen && !docked && <div className="ax-chat-scrim" onClick={() => setChatOpen(false)} />}

      {customerPhone && (
        <CustomerDrawer
          key={customerPhone} phone={customerPhone} request={request} role={role} onClose={() => setCustomerPhone(null)}
          onOrder={setEditing} onNewOrder={newOrderFor} onChanged={changed}
        />
      )}

      {editing && (
        <OrderEditor
          key={editing.id} order={editing} boot={boot} menuByName={menuByName} request={request} onPrint={doPrint}
          onTogglePin={owner ? togglePin : undefined}
          onClose={() => setEditing(null)}
          onSaved={(o) => { setEditing(null); showToast(`أوردر ${o.id} اتعدّل`); changed(); }}
        />
      )}

      {panel === 'settings' && (
        <SettingsDrawer
          settings={settings} setSettings={setSettings} alertsOn={alertsOn} toggleAlerts={toggleAlerts}
          onTestPrint={testPrint} onClose={() => setPanel(null)}
        />
      )}
      {panel === 'outbox' && (
        <OutboxDrawer
          items={box.items} online={online} onRetry={box.retry} onRemove={box.remove} onFlush={box.flush}
          onPrint={(it) => doPrint(asOrder(it), 'kitchen', 'أوفلاين')} onClose={() => setPanel(null)}
        />
      )}

      {toast && <div key={toast.id} className={`ax-toast ax-toast--${toast.tone}`} role="status">{toast.text}</div>}
    </div>
  );
}

export default function Assistant() {
  const [theme, setThemeRaw] = useState(() => local.get(THEME_KEY) || BRAND_CONFIG.defaultTheme || 'dark');
  const [auth, setAuth] = useState(() => {
    const pin = store.get(PIN_KEY);
    return pin ? { pin, boot: null } : null;
  });
  const setTheme = (t) => { setThemeRaw(t); local.set(THEME_KEY, t); };
  const logout = useCallback(() => { store.del(PIN_KEY); setAuth(null); }, []);

  if (!auth) return <Login theme={theme} onDone={(pin, boot) => setAuth({ pin, boot })} />;
  return <Shell key={auth.pin} pin={auth.pin} initialBoot={auth.boot} theme={theme} setTheme={setTheme} logout={logout} />;
}
