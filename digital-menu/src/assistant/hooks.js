import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ACTIVE_KEYS, BOOT_KEY, LIVE_POLL_MS, MAX_RECORD_SEC, blobToBase64, callApi, isNetworkFail, local, netError, outbox, pickMime, viewTransition } from './lib';

export function useRecorder(onAudio, onError) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const rec = useRef(null);

  const cleanup = () => {
    const r = rec.current;
    if (!r) return;
    clearInterval(r.timer);
    r.stream.getTracks().forEach((t) => t.stop());
    rec.current = null;
    setRecording(false);
    setSeconds(0);
  };

  const stop = useCallback((send = true) => {
    const r = rec.current;
    if (!r) return;
    r.send = send;
    if (r.media.state !== 'inactive') r.media.stop();
  }, []);

  const start = async () => {
    if (rec.current) return;
    const mime = pickMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) {
      onError('المتصفح ده مش بيدعم تسجيل الصوت. جرّب كروم.');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      onError('محتاج إذن المايك. اسمح بيه من إعدادات المتصفح.');
      return;
    }
    const media = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks = [];
    const startedAt = Date.now();
    media.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    media.onstop = async () => {
      const send = rec.current?.send;
      const type = media.mimeType || mime || 'audio/webm';
      cleanup();
      if (!send || Date.now() - startedAt < 600) return;
      onAudio({ mimeType: type, data: await blobToBase64(new Blob(chunks, { type })) });
    };
    rec.current = {
      media, stream, send: true,
      timer: setInterval(() => {
        const sec = Math.floor((Date.now() - startedAt) / 1000);
        setSeconds(sec);
        if (sec >= MAX_RECORD_SEC) stop(true);
      }, 250),
    };
    media.start();
    setRecording(true);
  };

  useEffect(() => () => stop(false), [stop]);
  return { recording, seconds, start, stop };
}

// مفتاح بسيط للكاش عشان منيو باسورد ميظهرش لباسورد تاني (مش للحماية)
const pinKey = (pin) => [...String(pin)].reduce((h, c) => ((h * 31) + c.charCodeAt(0)) | 0, 7).toString(36);
function cachedBoot(pin) {
  try {
    const c = JSON.parse(local.get(BOOT_KEY) || 'null');
    return c && c.k === pinKey(pin) ? { ...c.boot, fromCache: true } : null;
  } catch { return null; }
}

// بيانات أول تحميل: الدور والمنيو والأقسام والأكثر طلباً والمثبّت
// بتتحفظ على الجهاز، فلو النت فاصل والصفحة اتفتحت تاني الكاشير يقدر يكمل شغل
export function useBoot(pin, initial, onAuthFail) {
  const [boot, setBoot] = useState(() => initial || cachedBoot(pin));
  const refresh = useCallback(async () => {
    if (!pin) return;
    try {
      const r = await callApi({ action: 'assistantBootstrap', pin });
      if (r.code === 'AUTH') { onAuthFail(); return; }
      if (r.success) {
        setBoot(r);
        local.set(BOOT_KEY, JSON.stringify({ k: pinKey(pin), boot: r }));
      }
    } catch { /* هيتجرب تاني مع أول تحديث */ }
  }, [pin, onAuthFail]);

  useEffect(() => {
    if (initial?.success) local.set(BOOT_KEY, JSON.stringify({ k: pinKey(pin), boot: initial }));
  }, [initial, pin]);

  useEffect(() => {
    if ((boot && !boot.fromCache) || !pin) return undefined;
    const t = setTimeout(refresh, 0);
    return () => clearTimeout(t);
  }, [boot, pin, refresh]);

  const menuByName = useMemo(() => Object.fromEntries((boot?.menu || []).map((m) => [m.name, m])), [boot]);
  return { boot, setBoot, refresh, menuByName };
}

// الطلبات الشغالة: بتتحدث كل 12 ثانية والتاب ظاهر، وبتنبّه على الأوردرات الجديدة
export function useLive(pin, onAuthFail, onNewOrders) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const seen = useRef(null);
  const [fresh, setFresh] = useState([]);
  const onNew = useRef(onNewOrders);
  useEffect(() => { onNew.current = onNewOrders; });
  const statusOf = useRef(new Map());
  useEffect(() => { statusOf.current = new Map((data?.active || []).map((o) => [o.id, o.status])); }, [data]);

  const refresh = useCallback(async () => {
    if (!pin || busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const r = await callApi({ action: 'assistantLive', pin });
      if (r.code === 'AUTH') { onAuthFail(); return; }
      if (!r.success) { setError(r.error || 'مش قادر أجيب الطلبات.'); return; }
      const ids = r.active.map((o) => o.id);
      if (seen.current) {
        const added = r.active.filter((o) => !seen.current.has(o.id));
        setFresh(added.map((o) => o.id));
        const incoming = added.filter((o) => o.status === 'new');
        if (incoming.length) onNew.current?.(incoming);
      }
      seen.current = new Set([...(seen.current || []), ...ids]);
      // لو تيكت اتنقل أو اتضاف أو اتشال، الحركة بتبان على كل الأجهزة مش بس اللي داس
      const before = statusOf.current;
      const changed = before.size > 0 && (r.active.some((o) => before.get(o.id) !== o.status) || [...before.keys()].some((id) => !ids.includes(id)));
      if (changed) viewTransition(() => setData(r)); else setData(r);
      setError('');
    } catch (e) {
      setError(e?.message?.startsWith('رد غريب') ? e.message : 'النت فاصل؟ هحاول تاني بعد شوية.');
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [pin, onAuthFail]);

  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') refresh(); };
    const first = setTimeout(refresh, 0);
    const t = setInterval(tick, LIVE_POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearTimeout(first); clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [refresh]);

  // الأوردر اللي الجهاز ده سجّله مش محتاج رنة
  const markSeen = useCallback((id) => { if (seen.current) seen.current.add(id); }, []);

  // تحديث فوري للشاشة قبل ما السيرفر يرد
  const patchOrder = useCallback((id, changes) => setData((d) => d && ({
    ...d,
    active: d.active
      .map((o) => (o.id === id ? { ...o, ...changes } : o))
      .filter((o) => ACTIVE_KEYS.includes(o.status) || (o.status === 'delivered' && o.paid === false)),
  })), []);
  const patchShift = useCallback((shift) => setData((d) => d && ({ ...d, shift })), []);

  return { data, error, loading, refresh, fresh, patchOrder, patchShift, markSeen };
}

// طلب للسيرفر. لو محتاج موافقة المدير أو وردية مفتوحة، guard بيفتح النافذة المناسبة
// ويعيد نفس الطلب بعدها لوحده، فكل الأزرار في اللوحة مش محتاجة تعرف حاجة عن الموافقات
export function useRequest(pin, onAuthFail, guard) {
  return useCallback(async function run(payload) {
    let r;
    try {
      r = await callApi({ ...payload, pin });
    } catch (e) {
      return { error: netError(e), network: isNetworkFail(e) };
    }
    if (r.code === 'AUTH') { onAuthFail(); return { error: 'الباسورد اتغير. ادخل تاني.' }; }
    const g = payload.noGuard ? null : guard?.current;
    if (r.code === 'APPROVAL' && g?.approve) {
      const approverPin = await g.approve(r);
      if (!approverPin) return { error: 'اتلغت.', cancelled: true };
      return run({ ...payload, approverPin });
    }
    if (r.code === 'NO_SHIFT' && g?.openShift) {
      const ok = await g.openShift(r);
      if (!ok) return { error: r.error, cancelled: true };
      return run(payload);
    }
    return r;
  }, [pin, onAuthFail, guard]);
}

// الأوردرات اللي اتسجلت والنت فاصل: بتتبعت لوحدها أول ما النت يرجع (نفس clientId، فمش بتتكرر)
export function useOutbox(request, onSent) {
  const [items, setItems] = useState(() => outbox.all());
  const busy = useRef(false);
  const sentCb = useRef(onSent);
  useEffect(() => { sentCb.current = onSent; });

  const flush = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      for (const it of outbox.all()) {
        if (it.status === 'failed') continue;
        const r = await request({ action: 'assistantCreateOrder', clientId: it.clientId, table: it.table, note: it.note, lines: it.payload, customer: it.customer, pay: it.pay, noGuard: true });
        if (r.success) { outbox.remove(it.clientId); sentCb.current?.(r, it); }
        else if (r.network) break;
        else outbox.patch(it.clientId, { status: 'failed', error: r.error || 'السيرفر رفض الأوردر' });
      }
    } finally {
      busy.current = false;
      setItems(outbox.all());
    }
  }, [request]);

  useEffect(() => {
    const first = setTimeout(flush, 1500);
    const t = setInterval(flush, 20000);
    window.addEventListener('online', flush);
    return () => { clearTimeout(first); clearInterval(t); window.removeEventListener('online', flush); };
  }, [flush]);

  const add = useCallback((item) => { const list = outbox.add(item); setItems(list); return list[list.length - 1]; }, []);
  const remove = useCallback((id) => setItems(outbox.remove(id)), []);
  const retry = useCallback((id) => { setItems(outbox.patch(id, { status: 'pending', error: '' })); setTimeout(flush, 0); }, [flush]);
  return { items, add, remove, retry, flush };
}

export function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

// ضغطة طويلة (أو كليك يمين) بتفتح اختيار الحجم، والضغطة العادية بتضيف على طول
export function usePress(onTap, onLong, ms = 420) {
  const timer = useRef(null);
  const fired = useRef(false);
  const start = useRef(null);
  const clear = () => { clearTimeout(timer.current); timer.current = null; };
  return {
    onPointerDown: (e) => {
      if (e.button > 0) return;
      fired.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      clear();
      timer.current = setTimeout(() => { fired.current = true; onLong(); }, ms);
    },
    onPointerMove: (e) => {
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) clear();
    },
    onPointerUp: () => { clear(); },
    onPointerLeave: clear,
    onPointerCancel: clear,
    onClick: (e) => {
      if (fired.current) { e.preventDefault(); fired.current = false; return; }
      onTap();
    },
    onContextMenu: (e) => { e.preventDefault(); clear(); fired.current = false; onLong(); },
  };
}

export function useToast() {
  const [toast, setToast] = useState(null);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), toast.ms || 2800);
    return () => clearTimeout(t);
  }, [toast]);
  const show = useCallback((text, tone = 'ok', ms) => setToast({ text, tone, ms, id: Date.now() }), []);
  return [toast, show];
}
