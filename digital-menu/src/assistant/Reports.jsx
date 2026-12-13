import { useEffect, useState } from 'react';
import { GitCompareArrows, Loader2, PackageX, Sparkles } from 'lucide-react';
import { money, num } from './lib';
import { BarList, ChartCard, ColumnChart } from './Charts';
import { Delta, Seg } from './ui';
import Select from './Select';

const PERIODS = [
  { key: 'today', label: 'النهارده' },
  { key: 'yesterday', label: 'امبارح' },
  { key: 'this_week', label: 'الأسبوع ده' },
  { key: 'last_7_days', label: '7 أيام' },
  { key: 'last_30_days', label: '30 يوم' },
  { key: 'this_month', label: 'الشهر ده' },
  { key: 'last_month', label: 'الشهر اللي فات' },
];
const SHORT = ['today', 'yesterday'];
const dayLabel = (r) => `${r.key.slice(8)}/${r.key.slice(5, 7)}`;
const hourLabel = (r) => String(Number(r.key));

export default function Reports({ request, onAsk }) {
  const [period, setPeriod] = useState('last_7_days');
  const [compare, setCompare] = useState('previous_period');
  const [d, setD] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      setLoading(true);
      const r = await request({ action: 'assistantDashboard', range: { period, compare } });
      if (!alive) return;
      setLoading(false);
      if (r.success) { setD(r); setErr(''); } else setErr(r.error || 'مش قادر أجيب الأرقام.');
    }, 0);
    return () => { alive = false; clearTimeout(t); };
  }, [period, compare, request]);

  const t = d?.totals;
  const c = d?.compare_totals;
  const short = SHORT.includes(period);
  const label = PERIODS.find((p) => p.key === period)?.label;
  const asks = [
    `ليه المبيعات ${label} ${c && t && t.revenue < c.revenue ? 'أقل' : 'مختلفة'} عن الفترة اللي قبلها؟`,
    `إيه أكتر صنف زاد ${label} مقارنة باللي قبلها؟`,
    'أنهي ساعة محتاجة أكتر كاشير؟',
  ];

  return (
    <div className="ax-page ax-reports">
      <div className="ax-filters">
        <Seg value={period} onChange={setPeriod} options={PERIODS} className="ax-seg--scroll" />
        <Select
          ariaLabel="المقارنة" value={compare} onChange={setCompare} minWidth={260}
          icon={<GitCompareArrows size={15} className="ax-dd__icon" />}
          options={[
            { value: 'previous_period', label: 'قارن بالفترة اللي قبلها', sub: 'نفس عدد الأيام بالظبط قبلها' },
            { value: 'same_period_last_week', label: 'قارن بالأسبوع اللي فات', sub: 'نفس الأيام والساعات من أسبوع' },
          ]}
        />
        {loading && <Loader2 size={18} className="ax-spin ax-muted" />}
      </div>
      {err && <div className="ax-banner ax-banner--err">{err}</div>}

      {d && (
        <div className={`ax-reports__body${loading ? ' is-dim' : ''}`}>
          <p className="ax-reports__range">{d.from === d.to ? d.from : `${d.from} ← ${d.to}`} <span>· مقارنة بـ {d.compare_label}</span></p>
          <div className="ax-stats">
            <div className="ax-stat ax-stat--hero"><small>الإيراد</small><b>{money(t.revenue)}</b><span><Delta cur={t.revenue} prev={c?.revenue} /> <em>كان {money(c?.revenue)}</em></span></div>
            <div className="ax-stat"><small>الطلبات</small><b>{num(t.orders)}</b><span><Delta cur={t.orders} prev={c?.orders} /> <em>كان {num(c?.orders)}</em></span></div>
            <div className="ax-stat"><small>متوسط الطلب</small><b>{money(t.avg)}</b><span><Delta cur={t.avg} prev={c?.avg} /> <em>كان {money(c?.avg)}</em></span></div>
            <div className="ax-stat"><small>أصناف اتباعت</small><b>{num(t.qty)}</b><span><Delta cur={t.qty} prev={c?.qty} /> <em>كان {num(c?.qty)}</em></span></div>
          </div>

          <div className="ax-charts">
            {short ? (
              <ChartCard title="الطلبات حسب الساعة" hint="عشان تعرف وقت الزحمة" rows={d.byHour} className="span-2" tableProps={{ labelFmt: (r) => `${hourLabel(r)}:00` }}>
                <ColumnChart rows={d.byHour} labelFmt={hourLabel} height={200} />
              </ChartCard>
            ) : (
              <ChartCard title="الإيراد كل يوم" rows={d.byDay} className="span-2" tableProps={{ fmt: money, labelFmt: dayLabel }}>
                <ColumnChart rows={d.byDay} fmt={money} labelFmt={dayLabel} height={200} />
              </ChartCard>
            )}

            <ChartCard title="أكتر الأصناف" hint="بالكمية" rows={d.topItems}>
              <BarList rows={d.topItems} sub={(r) => `≈ ${money(r.revenue)}`} />
            </ChartCard>

            <ChartCard title="الإيراد حسب القسم" hint="تقديري بأسعار المنيو" rows={d.byCategory} tableProps={{ fmt: money }}>
              <BarList rows={d.byCategory} fmt={money} />
            </ChartCard>

            {!short && (
              <ChartCard title="الطلبات حسب الساعة" rows={d.byHour} tableProps={{ labelFmt: (r) => `${hourLabel(r)}:00` }}>
                <ColumnChart rows={d.byHour} labelFmt={hourLabel} />
              </ChartCard>
            )}
            {!short && (
              <ChartCard title="الإيراد حسب يوم الأسبوع" rows={d.byWeekday} tableProps={{ fmt: money }}>
                <ColumnChart rows={d.byWeekday} fmt={money} />
              </ChartCard>
            )}

            <section className="ax-chart-card span-2">
              <header><div><b><PackageX size={16} /> أصناف متباعتش خالص</b><span>{label} · من الأصناف الظاهرة في المنيو</span></div></header>
              {d.unsold.length ? (
                <div className="ax-unsold">{d.unsold.map((n) => <span key={n}>{n}</span>)}</div>
              ) : <div className="ax-chart-card__empty">كل الأصناف اتباعت في الفترة دي 👌</div>}
            </section>
          </div>

          <div className="ax-ask">
            <span><Sparkles size={16} /> اسأل المساعد عن الأرقام دي</span>
            {asks.map((a) => <button key={a} onClick={() => onAsk(a)}>{a}</button>)}
          </div>
        </div>
      )}
    </div>
  );
}
