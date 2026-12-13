import { useEffect, useState } from 'react';
import { ArrowUpRight, CalendarClock, Clock3, Flame, Sparkles, UserPlus, X, XCircle } from 'lucide-react';
import { BRIEF_KEY, local, money, num, todayKey } from './lib';
import { Delta } from './ui';

function readCache() {
  try {
    const c = JSON.parse(local.get(BRIEF_KEY) || 'null');
    return c && c.date === todayKey() ? c : null;
  } catch { return null; }
}

// ملخص امبارح لصاحب المطعم: بيظهر أول اللايف مرة كل يوم، وتقدر تقفله
export default function BriefCard({ request, onReports, onAsk }) {
  const [state, setState] = useState(readCache);

  useEffect(() => {
    if (state) return undefined;
    let alive = true;
    const t = setTimeout(async () => {
      const r = await request({ action: 'assistantBrief', day: 'yesterday' });
      if (!alive || !r.success) return;
      const next = { date: todayKey(), data: r, hidden: false };
      local.set(BRIEF_KEY, JSON.stringify(next));
      setState(next);
    }, 600);
    return () => { alive = false; clearTimeout(t); };
  }, [state, request]);

  if (!state || state.hidden || !state.data?.totals) return null;
  const b = state.data;
  const t = b.totals;
  const c = b.compare;
  const hide = () => {
    const next = { ...state, hidden: true };
    local.set(BRIEF_KEY, JSON.stringify(next));
    setState(next);
  };

  return (
    <section className="ax-brief">
      <header>
        <span className="ax-brief__mark"><CalendarClock size={17} /></span>
        <div><b>ملخص {b.label}</b><span>مقارنة بنفس اليوم الأسبوع اللي فات</span></div>
        <button className="ax-icon ax-icon--sm" onClick={hide} title="اقفل لحد بكره"><X size={15} /></button>
      </header>
      <div className="ax-brief__body">
        <div className="ax-brief__nums">
          <div><small>الإيراد</small><b>{money(t.revenue)}</b><Delta cur={t.revenue} prev={c?.revenue} /></div>
          <div><small>الطلبات</small><b>{num(t.orders)}</b><Delta cur={t.orders} prev={c?.orders} /></div>
          <div><small>المتوسط</small><b>{money(t.avg)}</b><Delta cur={t.avg} prev={c?.avg} /></div>
        </div>
        <div className="ax-brief__side">
          {b.insight ? (
            <p className="ax-brief__insight"><Sparkles size={15} />
              <span>{b.insight.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p))}</span>
            </p>
          ) : t.orders === 0 ? <p className="ax-brief__insight">مفيش طلبات اتسجلت امبارح.</p> : null}
          <div className="ax-brief__chips">
            {b.topItems?.[0] && <span><Flame size={13} /> {b.topItems.slice(0, 3).map((x) => `${x.label} ${x.value}`).join(' · ')}</span>}
            {b.peakHour && <span><Clock3 size={13} /> الذروة {b.peakHour.hour}:00 ({b.peakHour.orders})</span>}
            {b.newCustomers > 0 && <span><UserPlus size={13} /> {b.newCustomers} عميل جديد</span>}
            {b.cancelled > 0 && <span className="is-warn"><XCircle size={13} /> {b.cancelled} ملغي</span>}
            {b.unsold7Count > 0 && <span className="is-muted">{b.unsold7Count} صنف متباعش آخر أسبوع</span>}
          </div>
        </div>
      </div>
      <footer>
        <button className="ax-link" onClick={onReports}>التقارير <ArrowUpRight size={14} /></button>
        <button className="ax-link" onClick={() => onAsk('حلّل يوم امبارح بالتفصيل، وقولي أعمل إيه النهارده')}>اسأل المساعد <Sparkles size={14} /></button>
      </footer>
    </section>
  );
}
