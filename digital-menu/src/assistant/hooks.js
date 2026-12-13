import { useCallback, useEffect, useRef, useState } from 'react';
import { LIVE_POLL_MS, MAX_RECORD_SEC, blobToBase64, callApi, pickMime } from './lib';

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

// اللوحة اللايف: بتتحدث كل 15 ثانية والتاب مفتوح، وبتقف لما التاب يبقى في الخلفية
export function useLive(pin, onAuthFail) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const seen = useRef(null);
  const [fresh, setFresh] = useState([]);

  const refresh = useCallback(async () => {
    if (!pin || busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const r = await callApi({ action: 'assistantLive', pin });
      if (r.code === 'AUTH') { onAuthFail(); return; }
      if (!r.success) { setError(r.error || 'مش قادر أجيب الطلبات.'); return; }
      const ids = r.active.map((o) => o.id);
      if (seen.current) setFresh(ids.filter((id) => !seen.current.has(id)));
      seen.current = new Set(ids);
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

  // تحديث فوري للشاشة قبل ما السيرفر يرد
  const patchOrder = (id, status) => setData((d) => d && ({
    ...d,
    active: d.active
      .map((o) => (o.id === id ? { ...o, status } : o))
      .filter((o) => ['new', 'preparing', 'ready'].includes(o.status)),
  }));

  return { data, error, loading, refresh, fresh, patchOrder };
}
