import { BRAND_CONFIG } from '../config';
import { itemLabel, tableLabel } from './lib';

// طباعة على طابعة حرارية 80مم (أو 58مم): الصفحة بتتبني في iframe مخفي وبعدين print()
// للطباعة من غير نافذة: شغّل كروم على جهاز الكاشير بـ --kiosk-printing

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = (v) => Math.round(Number(v || 0)).toLocaleString('en-US');
const clock = (time) => String(time || '').slice(11, 16);
const day = (time) => { const d = String(time || '').slice(0, 10).split('-'); return d.length === 3 ? `${d[2]}/${d[1]}/${d[0]}` : ''; };

function page(body, width) {
  const pad = width === 58 ? 2 : 4;
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cairo:wght@500;700;900&display=swap" rel="stylesheet">
<style>
@page { size: ${width}mm auto; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: #fff; }
body { width: ${width}mm; padding: 3mm ${pad}mm 8mm; font-family: 'Cairo', Tahoma, Arial, sans-serif; color: #000; font-size: ${width === 58 ? 11 : 12.5}px; line-height: 1.5; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.c { text-align: center; }
.muted { color: #333; font-size: .85em; }
.cut { border-top: 1.5px dashed #000; margin: 2.5mm 0; }
.row { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
.big { font-size: 1.6em; font-weight: 900; }
.huge { font-size: 2.4em; font-weight: 900; line-height: 1.15; }
.tag { display: inline-block; border: 1.5px solid #000; border-radius: 4px; padding: 0 6px; font-weight: 900; font-size: .9em; }
.inv { background: #000; color: #fff; border-radius: 6px; padding: 1.5mm 2mm; text-align: center; }
.k-items { list-style: none; }
.k-items li { display: flex; gap: 6px; align-items: baseline; padding: 1.4mm 0; border-bottom: 1px dotted #000; font-size: 1.35em; font-weight: 700; line-height: 1.35; }
.k-items li:last-child { border-bottom: 0; }
.k-items b { font-size: 1.15em; font-weight: 900; min-width: 2.2em; }
.k-items em { display: block; font-style: normal; font-size: .72em; font-weight: 700; }
.note { border: 2px solid #000; border-radius: 6px; padding: 1.5mm 2mm; font-weight: 900; font-size: 1.15em; margin-top: 2mm; }
table { width: 100%; border-collapse: collapse; }
td { padding: 1mm 0; vertical-align: top; }
td.q { width: 2.2em; font-weight: 900; }
td.p { text-align: left; white-space: nowrap; font-variant-numeric: tabular-nums; }
.logo { width: 16mm; height: 16mm; object-fit: cover; border-radius: 50%; display: block; margin: 0 auto 1mm; filter: grayscale(1) contrast(1.4); }
.total { font-size: 1.5em; font-weight: 900; }
</style></head><body>${body}</body></html>`;
}

// سعر كل سطر من المنيو الحالي؛ لو مجموعهم مش طالع زي إجمالي الأوردر (السعر اتغير بعدها)
// بنطبع الكميات من غير أسعار السطور، والإجمالي من الأوردر نفسه
function pricedLines(order, menuByName) {
  const lines = (order.lines || []).map((l) => {
    const item = menuByName?.[l.name];
    const opt = item?.options?.find((o) => o.name === (l.size || ''));
    const unit = opt ? opt.price : item ? item.price : null;
    return { ...l, unit };
  });
  const ok = lines.every((l) => l.unit != null) && Math.round(lines.reduce((s, l) => s + l.unit * l.qty, 0)) === Math.round(order.total);
  return { lines, withPrices: ok };
}

export function kitchenHtml(order, { paper = 80, tag } = {}) {
  const items = (order.lines || []).map((l) => `<li><b>${l.qty}×</b><span>${esc(itemLabel(l))}${l.extra ? `<em>⟵ ${esc(l.extra)}</em>` : ''}</span></li>`).join('');
  const count = (order.lines || []).reduce((s, l) => s + l.qty, 0);
  return page(`
    <div class="row"><span class="tag">المطبخ</span><span class="muted">${esc(clock(order.time))} · ${esc(day(order.time))}</span></div>
    <div class="inv" style="margin-top:2mm"><div class="huge">${esc(tableLabel(order.table))}</div></div>
    <div class="row" style="margin-top:1.5mm"><span class="big">#${esc(order.id)}</span>${tag ? `<span class="tag">${esc(tag)}</span>` : ''}<span class="muted">${count} صنف</span></div>
    ${order.customerName ? `<div class="muted">العميل: ${esc(order.customerName)}</div>` : ''}
    <div class="cut"></div>
    <ul class="k-items">${items}</ul>
    ${order.note ? `<div class="note">📝 ${esc(order.note)}</div>` : ''}
    <div class="cut"></div>
    <div class="c muted">اتطبع ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>
  `, paper);
}

export function receiptHtml(order, { paper = 80, menuByName, footer, tag } = {}) {
  const { lines, withPrices } = pricedLines(order, menuByName);
  const logo = BRAND_CONFIG.logo ? new URL(BRAND_CONFIG.logo, window.location.origin).href : '';
  const phones = [BRAND_CONFIG.phone, ...(BRAND_CONFIG.phones || [])].filter(Boolean).join(' · ');
  const rows = lines.map((l) => `<tr><td class="q">${l.qty}×</td><td>${esc(itemLabel(l))}</td>${withPrices ? `<td class="p">${n(l.unit * l.qty)}</td>` : ''}</tr>`).join('');
  return page(`
    <div class="c">
      ${logo ? `<img class="logo" src="${esc(logo)}" alt="">` : ''}
      <div class="big">${esc(BRAND_CONFIG.name || '')}</div>
      ${phones ? `<div class="muted">${esc(phones)}</div>` : ''}
      ${BRAND_CONFIG.address && BRAND_CONFIG.address !== 'مصر' ? `<div class="muted">${esc(BRAND_CONFIG.address)}</div>` : ''}
    </div>
    <div class="cut"></div>
    <div class="row"><b>إيصال #${esc(order.id)}</b>${tag ? `<span class="tag">${esc(tag)}</span>` : ''}<span>${esc(day(order.time))} ${esc(clock(order.time))}</span></div>
    <div class="row"><span>${esc(tableLabel(order.table))}</span>${order.customerName || order.customerPhone ? `<span>${esc(order.customerName || '')} ${order.customerPhone ? `<span dir="ltr">${esc(order.customerPhone)}</span>` : ''}</span>` : ''}</div>
    <div class="cut"></div>
    <table>${rows}</table>
    <div class="cut"></div>
    <div class="row total"><span>الإجمالي</span><span>${n(order.total)} ${esc(BRAND_CONFIG.currency || 'ج.م')}</span></div>
    <div class="cut"></div>
    <div class="c">${esc(footer || '')}</div>
  `, paper);
}

// بيطبع صفحة واحدة ويستنى لحد ما الخطوط تحمّل (لو مفيش نت بيكمل بخط Tahoma)
export function printHtml(html) {
  return new Promise((resolve) => {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    document.body.appendChild(f);
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      try { f.contentWindow.focus(); f.contentWindow.print(); } catch { /* المتصفح منع الطباعة */ }
      setTimeout(() => { f.remove(); resolve(); }, 1200);
    };
    const doc = f.contentDocument;
    doc.open();
    doc.write(html);
    doc.close();
    const ready = () => {
      const imgs = [...doc.images].map((im) => (im.complete ? null : new Promise((r) => { im.onload = r; im.onerror = r; })));
      Promise.all([doc.fonts?.ready, ...imgs]).then(() => setTimeout(go, 60));
    };
    if (doc.readyState === 'complete') ready(); else f.addEventListener('load', ready);
    setTimeout(go, 3500);
  });
}

export async function printOrder(order, kind, opts = {}) {
  if (kind === 'kitchen' || kind === 'both') await printHtml(kitchenHtml(order, opts));
  if (kind === 'receipt' || kind === 'both') await printHtml(receiptHtml(order, opts));
}

// تقرير قفل الوردية
export function shiftHtml(s, { paper = 80 } = {}) {
  const line = (k, v, neg) => `<div class="row"><span>${esc(k)}</span><span>${neg && v ? '-' : ''}${n(Math.abs(v || 0))}</span></div>`;
  return page(`
    <div class="c"><div class="big">${esc(BRAND_CONFIG.name || '')}</div><div class="tag">تقرير وردية ${esc(s.id)}</div></div>
    <div class="cut"></div>
    <div class="row"><span>الكاشير</span><b>${esc(s.user)}</b></div>
    <div class="row"><span>فتح</span><span>${esc(s.openedAt)}</span></div>
    <div class="row"><span>قفل</span><span>${esc(s.closedAt || '—')}</span></div>
    <div class="cut"></div>
    ${line('بداية الدرج', s.opening)}
    ${line('كاش', s.cash)}${line('فودافون كاش', s.vf)}${line('إنستاباي', s.instapay)}${line('فيزا', s.card)}
    ${line('مرتجع', s.refunds, true)}${line('إيداع', s.cashIn)}${line('سحب', s.cashOut, true)}${line('خصومات', s.discounts, true)}
    <div class="cut"></div>
    <div class="row total"><span>المبيعات</span><span>${n(s.sales)}</span></div>
    <div class="row"><span>عدد الأوردرات</span><span>${n(s.orders)}</span></div>
    <div class="cut"></div>
    <div class="row"><span>الكاش المتوقع</span><b>${n(s.expectedCash)}</b></div>
    <div class="row"><span>الكاش الفعلي</span><b>${s.counted == null ? '—' : n(s.counted)}</b></div>
    <div class="inv" style="margin-top:2mm"><div class="big">${s.variance == null ? '—' : (s.variance > 0 ? 'زيادة +' : s.variance < 0 ? 'عجز ' : 'مظبوط ') + n(s.variance)}</div></div>
    ${s.notes ? `<div class="note">${esc(s.notes)}</div>` : ''}
    <div class="cut"></div>
    <div class="row"><span>توقيع الكاشير</span><span>.................</span></div>
    <div class="row" style="margin-top:4mm"><span>توقيع المدير</span><span>.................</span></div>
  `, paper);
}
