import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ACTIVE_KEYS, LIVE_POLL_MS, MAX_RECORD_SEC, blobToBase64, callApi, netError, pickMime } from './lib';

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

// بيانات أول تحميل: الدور والمنيو والأقسام والأكثر طلباً والمثبّت
export function useBoot(pin, initial, onAuthFail) {
  const [boot, setBoot] = useState(initial);
  const refresh = useCallback(async () => {
    if (!pin) return;
    try {
      const r = await callApi({ action: 'assistantBootstrap', pin });
      if (r.code === 'AUTH') { onAuthFail(); return; }
      if (r.success) setBoot(r);
    } catch { /* هيتجرب تاني مع أول تحديث */ }
  }, [pin, onAuthFail]);

  useEffect(() => {
    if (boot || !pin) return undefined;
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
      setData(r);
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
      .filter((o) => ACTIVE_KEYS.includes(o.status)),
  })), []);

  return { data, error, loading, refresh, fresh, patchOrder, markSeen };
}

// طلب لمرة واحدة مع حالة التحميل والخطأ
export function useRequest(pin, onAuthFail) {
  return useCallback(async (payload) => {
    try {
      const r = await callApi({ ...payload, pin });
      if (r.code === 'AUTH') { onAuthFail(); return { error: 'الباسورد اتغير. ادخل تاني.' }; }
      return r;
    } catch (e) {
      return { error: netError(e) };
    }
  }, [pin, onAuthFail]);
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
