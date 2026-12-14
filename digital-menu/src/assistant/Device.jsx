import { Bell, ChefHat, CloudOff, Printer, ReceiptText, RotateCcw, Send, Trash2 } from 'lucide-react';
import { SETTINGS_KEY, itemLabel, local, money, tableLabel } from './lib';
import { Drawer, Seg } from './ui';

// إعدادات الجهاز ده بس (كل جهاز ليه طابعته وتنبيهاته)
export function SettingsDrawer({ settings, setSettings, alertsOn, toggleAlerts, onTestPrint, onClose, account }) {
  const set = (k, v) => {
    const next = { ...settings, [k]: v };
    setSettings(next);
    local.set(SETTINGS_KEY, JSON.stringify(next));
  };
  return (
    <Drawer open onClose={onClose} title="إعدادات الجهاز ده" sub="بتتحفظ على الجهاز ده بس، وكل جهاز ليه إعداداته">
      <div className="ax-settings">
        <section>
          <h4><Bell size={16} /> التنبيهات</h4>
          <label className="ax-switch">
            <input type="checkbox" checked={alertsOn} onChange={toggleAlerts} />
            <i /> رنة وإشعار لما أوردر جديد يوصل
          </label>
        </section>

        <section>
          <h4><Printer size={16} /> الطباعة</h4>
          <div className="ax-label">مقاس ورق الطابعة</div>
          <Seg value={String(settings.paper)} onChange={(v) => set('paper', Number(v))} options={[{ key: '80', label: '80 مم' }, { key: '58', label: '58 مم' }]} />

          <div className="ax-label">بعد ما الكاشير يبعت أوردر</div>
          <Seg
            value={settings.autoPrintCashier} onChange={(v) => set('autoPrintCashier', v)}
            options={[{ key: 'none', label: 'متطبعش' }, { key: 'kitchen', label: 'تيكت المطبخ' }, { key: 'both', label: 'المطبخ + الإيصال' }]}
          />

          <label className="ax-switch ax-settings__sw">
            <input type="checkbox" checked={settings.autoKitchenIncoming} onChange={(e) => set('autoKitchenIncoming', e.target.checked)} />
            <i /> اطبع تيكت المطبخ لوحده لما أوردر يوصل من المنيو (QR)
          </label>

          <label className="ax-label" htmlFor="ax-footer">آخر سطر في الإيصال</label>
          <span className="ax-box"><input id="ax-footer" value={settings.receiptFooter} onChange={(e) => set('receiptFooter', e.target.value)} /></span>

          <div className="ax-settings__test">
            <button className="ax-btn ax-btn--ghost" onClick={() => onTestPrint('kitchen')}><ChefHat size={16} /> جرّب تيكت المطبخ</button>
            <button className="ax-btn ax-btn--ghost" onClick={() => onTestPrint('receipt')}><ReceiptText size={16} /> جرّب الإيصال</button>
          </div>
          <p className="ax-settings__hint">
            كروم بيفتح نافذة الطباعة كل مرة. عشان الطباعة تبقى أوتوماتيك من غير نافذة على جهاز الكاشير:
            اعمل اختصار لكروم واكتب في آخر الـ Target <code dir="ltr">--kiosk-printing</code>، وخلّي الطابعة الحرارية هي الافتراضية.
          </p>
        </section>
        {account}
      </div>
    </Drawer>
  );
}

const since = (t) => {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  return m < 1 ? 'دلوقتي' : `من ${m} دقيقة`;
};

// الأوردرات اللي مستنية النت
export function OutboxDrawer({ items, onRetry, onRemove, onPrint, onClose, online, onFlush }) {
  return (
    <Drawer
      open onClose={onClose} title="أوردرات مستنية النت"
      sub={online ? 'بتتبعت لوحدها كل 20 ثانية لحد ما السيرفر يرد' : 'مفيش نت. هتتبعت لوحدها أول ما يرجع'}
      footer={items.some((x) => x.status !== 'failed') ? <button className="ax-btn ax-btn--primary" onClick={onFlush}><Send size={16} /> ابعت دلوقتي</button> : null}
    >
      <div className="ax-outbox">
        {!items.length && <div className="ax-empty-state"><b>كله اتبعت ✓</b></div>}
        {items.map((it) => (
          <article key={it.clientId} className={`ax-outbox__item${it.status === 'failed' ? ' is-failed' : ''}`}>
            <header>
              <span className="ax-outbox__no"><CloudOff size={14} /> {it.localNo}</span>
              <b>{tableLabel(it.table)}</b>
              <span className="ax-muted">{since(it.createdAt)}</span>
            </header>
            <div className="ax-outbox__lines">{it.lines.map((l) => `${l.qty}× ${itemLabel(l)}`).join(' · ')}</div>
            {it.error && <div className="ax-banner ax-banner--err">{it.error}</div>}
            <footer>
              <b>{money(it.total)}</b>
              <span>
                <button className="ax-mini" onClick={() => onPrint(it)}><ChefHat size={13} /> اطبع للمطبخ</button>
                {it.status === 'failed' && <button className="ax-mini" onClick={() => onRetry(it.clientId)}><RotateCcw size={13} /> جرّب تاني</button>}
                <button className="ax-mini ax-mini--ghost" onClick={() => onRemove(it.clientId)} title="امسحه"><Trash2 size={14} /></button>
              </span>
            </footer>
          </article>
        ))}
      </div>
    </Drawer>
  );
}
