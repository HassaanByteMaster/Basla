/**
 * ═══════════════════════════════════════════════════════════
 *  🧅  بصلة مصر — المساعد الذكي (Gemini)  v2
 * ═══════════════════════════════════════════════════════════
 *  انسخ الملف ده كملف (assistant.gs) في نفس مشروع Apps Script
 *  بتاع google-apps-script.js. بيستخدم نفس الثوابت SH و STATUSES ونفس
 *  الدوال _serveMenu و _json.
 *
 *  الإعداد (مرة واحدة):
 *    Project Settings ← Script Properties ← ضيف:
 *      GEMINI_API_KEY   = مفتاح Gemini من aistudio.google.com
 *      ASSISTANT_PIN    = باسورد صفحة المساعد (للصاحب والكاشير)
 *      GEMINI_MODEL     = (اختياري) اسم الموديل، الافتراضي تحت
 *    شغّل authorizeAssistant مرة من المحرر ووافق على الصلاحيات
 *    وبعدين: Deploy ← Manage deployments ← Edit ← New version
 *
 *  كل حاجة بتكتب في الشيت من الشات (أوردر، حالة، منيو) بتطلع كـ «كارت»
 *  والمستخدم لازم يدوس تأكيد. أزرار اللوحة اللايف بتغيّر الحالة على طول.
 * ═══════════════════════════════════════════════════════════
 */

var AI = {
  DEFAULT_MODEL: 'gemini-3.8-flash',
  // بيتجربوا بالترتيب لو الموديل الأساسي زحمة أو مش متاح
  FALLBACK_MODELS: ['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'],
  MAX_TOOL_ROUNDS: 6,
  MAX_AUDIO_B64: 4 * 1024 * 1024,
  AUDIO_TYPES: ['audio/webm', 'audio/ogg', 'audio/opus', 'audio/wav', 'audio/mp3', 'audio/mpeg', 'audio/m4a', 'audio/aac', 'audio/flac'],
  MAX_HISTORY: 16,
  ACTION_TTL_SEC: 900,
  LOCK_MAX_FAILS: 8,
  LOCK_WINDOW_SEC: 600,
  ORDERS_FIRST_ROW: 4,
  MENU_FIRST_ROW: 4,
  LIVE_SCAN_ROWS: 400,
  HIDDEN: '✗ مخفي',
  SHOWN: '✓ متوفر',
};

// مفاتيح الحالات اللي الواجهة والموديل بيستخدموها ← نص الحالة في الشيت
// (مكتوبة هنا مباشرة ومش من STATUSES، عشان ترتيب تحميل الملفات في Apps Script ميأثرش)
var AI_STATUS = {
  new: 'جديد 🔴', preparing: 'قيد التحضير 🟡', ready: 'جاهز للتسليم 🟢', delivered: 'تم التسليم ✅', cancelled: 'ملغي ❌',
};
var AI_ACTIVE_KEYS = ['new', 'preparing', 'ready'];

// ───────────────────────── تفعيل الصلاحيات ─────────────────────────
// شغّلها مرة واحدة من المحرر (Run) عشان جوجل يطلب إذن الاتصال بـ Gemini
function authorizeAssistant() {
  UrlFetchApp.fetch('https://generativelanguage.googleapis.com/', { muteHttpExceptions: true });
  CacheService.getScriptCache().put('ai_auth_check', '1', 60);
  Logger.log('تمام، الصلاحيات اتفعّلت. اعمل New version في الـ Deploy.');
}

// ───────────────────────── نقطة الدخول ─────────────────────────
// بتتنادي من doPost في google-apps-script.js
function _assistantRoute(ss, payload) {
  var auth = _aiCheckPin(payload.pin);
  if (!auth.ok) return _json({ error: auth.error, code: 'AUTH' });

  try {
    switch (payload.action) {
      case 'assistantLogin':        return _json({ success: true, brand: 'بصلة مصر' });
      case 'assistantChat':         return _json(_aiChat(ss, payload));
      case 'assistantConfirm':
      case 'assistantConfirmOrder': return _json(_aiConfirm(ss, payload));
      case 'assistantLive':         return _json(_aiLive(ss));
      case 'assistantSetStatus':    return _json(_aiSetStatusDirect(ss, payload));
      default:                      return _json({ error: 'Unknown assistant action' });
    }
  } catch (err) {
    console.error(err);
    return _json({ error: 'حصلت مشكلة في السيرفر: ' + err.message });
  }
}

// ───────────────────────── الباسورد ─────────────────────────
function _aiCheckPin(pin) {
  var real = PropertiesService.getScriptProperties().getProperty('ASSISTANT_PIN');
  if (!real) return { ok: false, error: 'لسه محدش حط ASSISTANT_PIN في Script Properties.' };

  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('ai_fails') || 0);
  if (fails >= AI.LOCK_MAX_FAILS) return { ok: false, error: 'محاولات كتير غلط. استنى 10 دقايق وجرب تاني.' };
  if (String(pin || '') !== real) {
    cache.put('ai_fails', String(fails + 1), AI.LOCK_WINDOW_SEC);
    return { ok: false, error: 'الباسورد غلط.' };
  }
  return { ok: true };
}

// ───────────────────────── المحادثة ─────────────────────────
function _aiChat(ss, payload) {
  var key = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!key) return { error: 'لسه محدش حط GEMINI_API_KEY في Script Properties.' };

  var contents = [];
  (payload.history || []).slice(-AI.MAX_HISTORY).forEach(function(m) {
    var text = String(m.text || '').slice(0, 2000);
    if (text) contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: text }] });
  });

  var msg = String(payload.message || '').slice(0, 2000).trim();
  var transcript = null;
  if (payload.audio && payload.audio.data) {
    var tr = _aiTranscribe(key, payload.audio);
    if (tr.error) return { error: tr.error };
    msg = transcript = tr.text;
  }
  if (!msg) return { error: 'الرسالة فاضية.' };
  contents.push({ role: 'user', parts: [{ text: msg }] });

  var ctx = { ss: ss, menu: _aiMenu(ss), actions: [], report: null };
  var body = {
    systemInstruction: { parts: [{ text: _aiSystemPrompt(ctx.menu) }] },
    contents: contents,
    tools: [{ functionDeclarations: _aiToolDecls() }],
    generationConfig: { temperature: 0.3 },
  };

  var done = function(reply) {
    return { success: true, reply: reply, actions: ctx.actions, report: ctx.report, transcript: transcript };
  };

  for (var round = 0; round < AI.MAX_TOOL_ROUNDS; round++) {
    var res = _aiCallGemini(key, body);
    if (res.error) return { error: res.error, transcript: transcript };

    var content = res.content;
    var parts = content.parts || [];
    var calls = parts.filter(function(p) { return p.functionCall; });
    if (!calls.length) {
      return done(parts.map(function(p) { return p.text || ''; }).join('').trim() || 'تمام.');
    }

    // رد الموديل بيرجع زي ما هو عشان thought signatures، وبعده نتايج الأدوات
    body.contents.push(content);
    body.contents.push({ role: 'user', parts: calls.map(function(p) {
      var fc = p.functionCall, out;
      try { out = _aiRunTool(ctx, fc.name, fc.args || {}); }
      catch (e) { out = { error: e.message }; }
      var fr = { name: fc.name, response: { result: out } };
      if (fc.id) fr.id = fc.id;
      return { functionResponse: fr };
    }) });
  }
  return done('الطلب ده محتاج خطوات كتير. ممكن تقسّمه على كذا رسالة؟');
}

// لو الموديل زحمة أو مش متاح، بيجرب تاني وبعدين بيجرب الموديل اللي بعده في القايمة
function _aiCallGemini(key, body) {
  var props = PropertiesService.getScriptProperties();
  var models = [props.getProperty('GEMINI_MODEL') || AI.DEFAULT_MODEL].concat(AI.FALLBACK_MODELS)
    .filter(function(m, i, arr) { return m && arr.indexOf(m) === i; });
  var lastErr = '';

  for (var mi = 0; mi < models.length; mi++) {
    for (var attempt = 0; attempt < 2; attempt++) {
      var resp = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + models[mi] + ':generateContent', {
        method: 'post',
        contentType: 'application/json',
        headers: { 'x-goog-api-key': key },
        payload: JSON.stringify(body),
        muteHttpExceptions: true,
      });
      var code = resp.getResponseCode();
      var data;
      try { data = JSON.parse(resp.getContentText()); } catch (e) { data = {}; }
      var msg = (data.error && data.error.message) || ('HTTP ' + code);

      if (code === 200) {
        var cand = data.candidates && data.candidates[0];
        if (cand && cand.content) return { content: cand.content, model: models[mi] };
        lastErr = 'Gemini مردش برد مفهوم.';
        break;
      }
      if (code === 400 || code === 401 || code === 403) {
        return { error: 'مشكلة في مفتاح Gemini أو الطلب: ' + msg };
      }
      lastErr = msg;
      if (code === 404) break;                                   // الموديل مش موجود: جرّب اللي بعده
      if (code === 429 || code >= 500) { Utilities.sleep(1200 * (attempt + 1)); continue; }  // زحمة: استنى وجرّب
      break;
    }
  }
  console.warn('Gemini failed on all models: ' + lastErr);
  return { error: 'الـ AI عليه ضغط دلوقتي. جرّب كمان دقيقة.' };
}

// ───────────────────────── الفويس ─────────────────────────
// بيحوّل التسجيل لنص الأول، وبعدين النص بيمشي في نفس طريق المحادثة العادي
function _aiTranscribe(key, audio) {
  var data = String(audio.data || '');
  if (data.length > AI.MAX_AUDIO_B64) return { error: 'التسجيل طويل. خليه أقل من دقيقة.' };
  var mime = String(audio.mimeType || '').split(';')[0].trim().toLowerCase();
  if (mime === 'audio/mp4' || mime === 'audio/x-m4a') mime = 'audio/m4a';
  if (AI.AUDIO_TYPES.indexOf(mime) === -1) return { error: 'نوع التسجيل ده مش مدعوم: ' + mime };

  var res = _aiCallGemini(key, {
    contents: [{ role: 'user', parts: [
      { inlineData: { mimeType: mime, data: data } },
      { text: 'ده تسجيل صوتي من كاشير مطعم مصري. اكتب الكلام اللي اتقال بالظبط بالعامية المصرية، والأرقام بالأرقام. ' +
              'لو مفيش كلام واضح اكتب كلمة واحدة: EMPTY. متكتبش أي حاجة غير الكلام.' },
    ] }],
    generationConfig: { temperature: 0 },
  });
  if (res.error) return { error: res.error };
  var text = (res.content.parts || []).map(function(p) { return p.text || ''; }).join('').trim();
  if (!text || text === 'EMPTY') return { error: 'مسمعتش كلام واضح. قرّب الموبايل وجرّب تاني.' };
  return { text: text.slice(0, 2000) };
}

// ───────────────────────── التعليمات ─────────────────────────
function _aiSystemPrompt(menu) {
  var tz = Session.getScriptTimeZone();
  var now = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm (EEEE)');
  var lines = menu.map(function(it) {
    var p = String(it.price);
    if (it.variants) {
      var vs = it.variants.map(function(v) { return v.name + ' ' + v.price; });
      if (!it.variants.some(function(v) { return v.price === it.price; })) vs.unshift('عادي ' + it.price);
      p = vs.join(' / ');
    }
    return '- ' + it.category + ' | ' + it.name + ' | ' + p;
  });

  return [
    'إنت مساعد داخلي لمطعم «بصلة مصر». اللي بيكلمك صاحب المطعم أو الكاشير، مش زبون.',
    'اتكلم بالعامية المصرية، ردود قصيرة وواضحة. الأسعار بالجنيه. استخدم **عريض** للأرقام المهمة بس.',
    'الوقت دلوقتي: ' + now + ' (' + tz + ').',
    '',
    'أي حاجة بتتكتب في الشيت بتطلع للمستخدم ككارت يأكده، فمتقولش أبداً إن حاجة اتسجلت أو اتغيرت. قول «راجع الكارت ودوس تأكيد».',
    '1) أوردر جديد: prepare_order. لو رجعت مشاكل (صنف مش موجود أو حجم ناقص) اسأل عنها بالاسم. لو مفيش طاولة اسأل، أو «تيك أواي» لو قال كده.',
    '2) تغيير حالة أو إلغاء أوردر: propose_status_change برقم الأوردر. لو مش عارف الرقم استخدم list_orders الأول.',
    '3) تعديل المنيو (سعر، إخفاء صنف، إظهاره): propose_menu_change.',
    '4) أرقام وتقارير: sales_report و list_orders. متألفش أي رقم من دماغك. التقرير بيظهر للمستخدم ككارت، فلخّص أهم حاجة في سطرين بس.',
    '5) أسئلة المنيو والترشيحات: من المنيو اللي تحت بس، واحسب الإجمالي صح.',
    'لو حاجة برا الشغل ده، قول باختصار إنك مساعد المطعم.',
    '',
    'المنيو المتاح دلوقتي (القسم | الصنف | السعر أو الأحجام):',
    lines.join('\n'),
  ].join('\n');
}

function _aiToolDecls() {
  var statusKeys = ['new', 'preparing', 'ready', 'delivered', 'cancelled'];
  return [
    {
      name: 'prepare_order',
      description: 'يجهّز كارت أوردر جديد ويحسب الأسعار من المنيو. الكارت بيظهر للمستخدم يعدّله ويأكده.',
      parameters: {
        type: 'object',
        properties: {
          table: { type: 'string', description: 'رقم الطاولة، أو "تيك أواي"' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'اسم الصنف زي ما هو في المنيو' },
                size: { type: 'string', description: 'الحجم لو الصنف ليه أحجام' },
                qty: { type: 'integer' },
              },
              required: ['name', 'qty'],
            },
          },
          note: { type: 'string', description: 'ملاحظات للمطبخ' },
        },
        required: ['items'],
      },
    },
    {
      name: 'propose_status_change',
      description: 'يجهّز كارت لتغيير حالة أوردر موجود أو إلغائه. المستخدم بيأكد.',
      parameters: {
        type: 'object',
        properties: {
          order_id: { type: 'integer' },
          status: { type: 'string', enum: statusKeys },
        },
        required: ['order_id', 'status'],
      },
    },
    {
      name: 'propose_menu_change',
      description: 'يجهّز كارت لتعديل صنف في المنيو: تغيير السعر، أو إخفاؤه، أو إظهاره. المستخدم بيأكد.',
      parameters: {
        type: 'object',
        properties: {
          item: { type: 'string', description: 'اسم الصنف' },
          change: { type: 'string', enum: ['price', 'hide', 'show'] },
          new_price: { type: 'number', description: 'السعر الجديد لو change = price' },
          size: { type: 'string', description: 'الحجم لو التعديل على سعر حجم معين' },
        },
        required: ['item', 'change'],
      },
    },
    {
      name: 'sales_report',
      description: 'تقرير مبيعات لفترة: الطلبات، الإيراد من غير الملغي، المتوسط، الحالات، أكتر الأصناف، أزحم ساعة.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'yesterday', 'last_7_days', 'this_month', 'last_month', 'custom'] },
          from: { type: 'string', description: 'yyyy-MM-dd لو custom' },
          to: { type: 'string', description: 'yyyy-MM-dd لو custom (شامل)' },
        },
        required: ['period'],
      },
    },
    {
      name: 'list_orders',
      description: 'يعرض آخر الطلبات، ويقدر يفلتر بالحالة أو الطاولة.',
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['all', 'active'].concat(statusKeys) },
          table: { type: 'string' },
          limit: { type: 'integer', description: 'الافتراضي 10' },
        },
      },
    },
  ];
}

function _aiRunTool(ctx, name, args) {
  switch (name) {
    case 'prepare_order':         return _aiToolOrder(ctx, args);
    case 'propose_status_change': return _aiToolStatus(ctx, args);
    case 'propose_menu_change':   return _aiToolMenu(ctx, args);
    case 'sales_report':
      var rep = _aiSalesReport(ctx.ss, args);
      if (!rep.error) ctx.report = rep;
      return rep;
    case 'list_orders':           return _aiListOrders(ctx.ss, args);
    default:                      return { error: 'أداة مش معروفة: ' + name };
  }
}

// ───────────────────────── الكروت المعلّقة ─────────────────────────
function _aiSaveAction(ctx, action) {
  action.id = Utilities.getUuid();
  CacheService.getScriptCache().put('ai_act_' + action.id, JSON.stringify(action), AI.ACTION_TTL_SEC);
  ctx.actions.push(action);
  return action;
}

function _aiConfirm(ss, payload) {
  var cache = CacheService.getScriptCache();
  var id = String(payload.actionId || payload.draftId || '');
  var key = 'ai_act_' + id;
  if (!cache.get(key)) return { error: 'الكارت ده قديم أو اتنفّذ قبل كده. اطلبه تاني.' };

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var raw = cache.get(key);
    if (!raw) return { error: 'الكارت ده اتنفّذ خلاص.' };
    var act = JSON.parse(raw);
    var out;
    if (act.type === 'order')       out = _aiCommitOrder(ss, act, payload.edits);
    else if (act.type === 'status') out = _aiWriteStatus(ss, act.orderId, act.to);
    else if (act.type === 'menu')   out = _aiCommitMenu(ss, act);
    else                            out = { error: 'نوع كارت مش معروف' };
    if (out.success) cache.remove(key);
    return out;
  } finally {
    lock.releaseLock();
  }
}

// ───────────────────────── المنيو ─────────────────────────
function _aiMenu(ss) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('ai_menu');
  if (hit) return JSON.parse(hit);
  var flat = [];
  (JSON.parse(_serveMenu(ss).getContent()).categories || []).forEach(function(c) {
    (c.items || []).forEach(function(it) {
      flat.push({ category: c.name, name: it.name, price: it.price, variants: it.variants || null });
    });
  });
  cache.put('ai_menu', JSON.stringify(flat), 300);
  return flat;
}

function _aiNorm(s) {
  return String(s || '').trim()
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[ً-ْ]/g, '').replace(/[-–_/+]/g, ' ').replace(/\s+/g, ' ');
}

function _aiFind(list, name, getName) {
  var n = _aiNorm(name);
  if (!n) return { matches: [] };
  var exact = list.filter(function(x) { return _aiNorm(getName(x)) === n; });
  if (exact.length === 1) return { item: exact[0] };
  if (exact.length > 1) return { matches: exact };
  var part = list.filter(function(x) {
    var m = _aiNorm(getName(x));
    return m.indexOf(n) !== -1 || n.indexOf(m) !== -1;
  });
  if (part.length === 1) return { item: part[0] };
  return { matches: part.slice(0, 5) };
}

// السعر الأساسي في الشيت بيتعامل كحجم «عادي» جنب الأحجام الاختيارية
function _aiSizeOptions(it) {
  if (!it.variants || !it.variants.length) return null;
  var opts = it.variants.slice();
  if (!opts.some(function(x) { return x.price === it.price; })) opts.unshift({ name: 'عادي', price: it.price });
  return opts;
}

// بيسعّر سطر واحد من المنيو؛ بيرجّع line أو problem
function _aiPriceLine(menu, req) {
  var qty = Math.max(1, Math.min(50, parseInt(req.qty, 10) || 1));
  var found = _aiFind(menu, req.name, function(x) { return x.name; });
  if (!found.item) {
    return { problem: {
      requested: req.name,
      issue: found.matches.length ? 'الاسم بيطابق أكتر من صنف' : 'مش موجود في المنيو',
      options: found.matches.map(function(m) { return m.name; }),
    } };
  }
  var it = found.item, size = '', price = it.price;
  var opts = _aiSizeOptions(it);
  if (opts) {
    var want = _aiNorm(req.size);
    if (want === _aiNorm('وسط') || want === _aiNorm('متوسط')) want = _aiNorm('عادي');
    var v = want && opts.filter(function(x) { return _aiNorm(x.name) === want; })[0];
    if (!v) {
      return { problem: {
        requested: it.name,
        issue: req.size ? 'الحجم ده مش موجود' : 'لازم يختار حجم',
        options: opts.map(function(x) { return x.name + ' (' + x.price + ')'; }),
      } };
    }
    size = v.name === 'عادي' ? '' : v.name;
    price = v.price;
  }
  return { line: {
    name: it.name, category: it.category, size: size, qty: qty, unit: price, total: price * qty,
    sizes: opts ? opts.map(function(x) { return { name: x.name === 'عادي' ? '' : x.name, label: x.name, price: x.price }; }) : null,
  } };
}

// ───────────────────────── أوردر جديد ─────────────────────────
function _aiToolOrder(ctx, args) {
  var lines = [], problems = [];
  (args.items || []).forEach(function(req) {
    var r = _aiPriceLine(ctx.menu, req);
    if (r.problem) problems.push(r.problem); else lines.push(r.line);
  });
  if (problems.length) return { ok: false, problems: problems, understood: lines };
  if (!lines.length) return { ok: false, problems: [{ issue: 'مفيش أصناف في الأوردر' }] };

  var act = _aiSaveAction(ctx, {
    type: 'order',
    table: String(args.table || '').trim() || 'غير محدد',
    note: String(args.note || '').trim(),
    lines: lines,
    total: lines.reduce(function(s, l) { return s + l.total; }, 0),
  });
  return { ok: true, total: act.total, table: act.table, card_shown_to_user: true };
}

// بيعيد التسعير من المنيو لو المستخدم عدّل الكارت، عشان السعر ميجيش أبداً من المتصفح
function _aiCommitOrder(ss, act, edits) {
  var table = act.table, note = act.note, lines = act.lines;
  if (edits) {
    table = String(edits.table || '').trim() || table;
    note = String(edits.note || '').trim();
    var menu = _aiMenu(ss), priced = [], bad = [];
    (edits.lines || []).forEach(function(l) {
      if (!(parseInt(l.qty, 10) > 0)) return;
      var r = _aiPriceLine(menu, { name: l.name, size: l.size || 'عادي', qty: l.qty });
      if (r.problem) bad.push(l.name); else priced.push(r.line);
    });
    if (bad.length) return { error: 'أصناف مش موجودة دلوقتي في المنيو: ' + bad.join('، ') };
    if (!priced.length) return { error: 'الأوردر فاضي.' };
    lines = priced;
  }

  var sh = ss.getSheetByName(SH.ORDERS);
  if (!sh) return { error: 'شيت الطلبات مش موجود.' };
  var lastRow = sh.getLastRow();
  var newId = 1001;
  if (lastRow >= AI.ORDERS_FIRST_ROW) {
    var lastId = sh.getRange(lastRow, 1).getValue();
    if (lastId !== '' && !isNaN(lastId)) newId = Number(lastId) + 1;
  }
  var total = lines.reduce(function(s, l) { return s + l.total; }, 0);
  var itemsStr = lines.map(function(l) {
    return l.qty + '× ' + l.name + (l.size ? ' (' + l.size + ')' : '') + ' - ' + l.category;
  }).join('\n');

  sh.appendRow([newId, new Date(), table, itemsStr, note, total, AI_STATUS.new, 'سجّله المساعد']);
  sh.setRowHeight(sh.getLastRow(), 34);
  return { success: true, kind: 'order', orderId: newId, total: total, table: table };
}

// ───────────────────────── حالة الأوردر ─────────────────────────
function _aiFindOrderRow(sh, orderId) {
  var last = sh.getLastRow();
  if (last < AI.ORDERS_FIRST_ROW) return null;
  var n = last - AI.ORDERS_FIRST_ROW + 1;
  var rows = sh.getRange(AI.ORDERS_FIRST_ROW, 1, n, 7).getValues();
  for (var i = n - 1; i >= 0; i--) {
    if (String(rows[i][0]) === String(orderId)) return { row: AI.ORDERS_FIRST_ROW + i, data: rows[i] };
  }
  return null;
}

function _aiStatusKey(text) {
  for (var k in AI_STATUS) if (String(text).indexOf(AI_STATUS[k].replace(/\s*\S+$/, '')) === 0) return k;
  return '';
}

function _aiToolStatus(ctx, args) {
  var to = AI_STATUS[args.status] ? args.status : '';
  if (!to) return { ok: false, error: 'حالة مش معروفة' };
  var sh = ctx.ss.getSheetByName(SH.ORDERS);
  var f = sh && _aiFindOrderRow(sh, args.order_id);
  if (!f) return { ok: false, error: 'مفيش أوردر بالرقم ده: ' + args.order_id };
  var from = _aiStatusKey(f.data[6]);
  if (from === to) return { ok: false, error: 'الأوردر أصلاً في الحالة دي' };
  _aiSaveAction(ctx, {
    type: 'status', orderId: f.data[0], from: from, to: to,
    fromLabel: String(f.data[6]), toLabel: AI_STATUS[to],
    table: String(f.data[2]), items: String(f.data[3]), total: _aiMoney(f.data[5]),
  });
  return { ok: true, card_shown_to_user: true };
}

function _aiWriteStatus(ss, orderId, key) {
  if (!AI_STATUS[key]) return { error: 'حالة مش معروفة' };
  var sh = ss.getSheetByName(SH.ORDERS);
  var f = sh && _aiFindOrderRow(sh, orderId);
  if (!f) return { error: 'الأوردر ' + orderId + ' مش موجود.' };
  sh.getRange(f.row, 7).setValue(AI_STATUS[key]);
  return { success: true, kind: 'status', orderId: f.data[0], status: key, statusLabel: AI_STATUS[key] };
}

// من أزرار اللوحة اللايف: من غير كارت، لأن الضغطة نفسها هي التأكيد
function _aiSetStatusDirect(ss, payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return _aiWriteStatus(ss, payload.orderId, payload.status); }
  finally { lock.releaseLock(); }
}

// ───────────────────────── تعديل المنيو ─────────────────────────
function _aiMenuRows(ss) {
  var sh = ss.getSheetByName(SH.MENU);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < AI.MENU_FIRST_ROW) return [];
  return sh.getRange(AI.MENU_FIRST_ROW, 1, last - AI.MENU_FIRST_ROW + 1, 12).getValues()
    .map(function(r, i) {
      return {
        row: AI.MENU_FIRST_ROW + i, category: String(r[0] || '').trim(), name: String(r[1] || '').trim(),
        price: Number(r[2]) || 0,
        sizes: [[3, 4], [5, 6], [7, 8]].map(function(c) {
          return { name: String(r[c[0]] || '').trim(), price: Number(r[c[1]]) || 0, col: c[1] + 1 };
        }).filter(function(s) { return s.name; }),
        hidden: String(r[11] || '').trim() === AI.HIDDEN,
      };
    })
    .filter(function(x) { return x.category && x.name; });
}

function _aiToolMenu(ctx, args) {
  var rows = _aiMenuRows(ctx.ss);
  var found = _aiFind(rows, args.item, function(x) { return x.name; });
  if (!found.item) {
    return { ok: false, error: found.matches.length ? 'الاسم بيطابق أكتر من صنف' : 'مش موجود في المنيو',
      options: found.matches.map(function(m) { return m.name + ' (' + m.category + ')'; }) };
  }
  var it = found.item;
  var act = { type: 'menu', row: it.row, item: it.name, category: it.category, change: args.change };

  if (args.change === 'hide' || args.change === 'show') {
    if ((args.change === 'hide') === it.hidden) return { ok: false, error: it.hidden ? 'الصنف مخفي أصلاً' : 'الصنف ظاهر أصلاً' };
    act.col = 12;
    act.from = it.hidden ? 'مخفي' : 'ظاهر';
    act.to = args.change === 'hide' ? 'مخفي' : 'ظاهر';
    act.value = args.change === 'hide' ? AI.HIDDEN : AI.SHOWN;
  } else if (args.change === 'price') {
    var price = Number(args.new_price);
    if (!(price > 0) || price > 100000) return { ok: false, error: 'محتاج سعر جديد صحيح' };
    var col = 3, oldPrice = it.price, sizeName = '';
    if (args.size && _aiNorm(args.size) !== _aiNorm('عادي')) {
      var s = it.sizes.filter(function(z) { return _aiNorm(z.name) === _aiNorm(args.size); })[0];
      if (!s) return { ok: false, error: 'الحجم ده مش موجود', options: it.sizes.map(function(z) { return z.name; }) };
      col = s.col; oldPrice = s.price; sizeName = s.name;
    } else if (it.sizes.length && !args.size) {
      return { ok: false, error: 'الصنف ليه أحجام، أنهي حجم؟',
        options: ['عادي (' + it.price + ')'].concat(it.sizes.map(function(z) { return z.name + ' (' + z.price + ')'; })) };
    }
    act.col = col; act.size = sizeName; act.from = oldPrice; act.to = price; act.value = price;
  } else {
    return { ok: false, error: 'نوع تعديل مش معروف' };
  }
  _aiSaveAction(ctx, act);
  return { ok: true, card_shown_to_user: true };
}

function _aiCommitMenu(ss, act) {
  var sh = ss.getSheetByName(SH.MENU);
  if (!sh) return { error: 'شيت المنيو مش موجود.' };
  // نتأكد إن الصف لسه هو نفس الصنف (لو حد زوّد أو مسح صفوف في النص)
  if (String(sh.getRange(act.row, 2).getValue()).trim() !== act.item) {
    return { error: 'شيت المنيو اتغير من ساعة ما الكارت طلع. اطلب التعديل تاني.' };
  }
  sh.getRange(act.row, act.col).setValue(act.value);
  CacheService.getScriptCache().remove('ai_menu');
  return { success: true, kind: 'menu', item: act.item, change: act.change };
}

// ───────────────────────── قراءة الطلبات ─────────────────────────
function _aiReadOrders(ss, maxRows) {
  var sh = ss.getSheetByName(SH.ORDERS);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < AI.ORDERS_FIRST_ROW) return [];
  var start = AI.ORDERS_FIRST_ROW;
  if (maxRows && last - start + 1 > maxRows) start = last - maxRows + 1;
  return sh.getRange(start, 1, last - start + 1, 7).getValues()
    .filter(function(r) { return r[0] !== '' && r[1] instanceof Date; })
    .map(function(r) {
      return {
        id: r[0], time: r[1], table: String(r[2]), items: String(r[3] || ''),
        note: String(r[4] || ''), total: _aiMoney(r[5]), status: String(r[6] || ''), key: _aiStatusKey(r[6]),
      };
    });
}

function _aiMoney(v) {
  if (typeof v === 'number') return v;
  var s = String(v || '').replace(/[٠-٩]/g, function(d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
  var m = s.replace(/,/g, '').match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : 0;
}

function _aiRange(args) {
  var tz = Session.getScriptTimeZone();
  var today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  function day(str) { var p = str.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function add(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  var t = day(today);
  switch (args.period) {
    case 'yesterday':   return { from: add(t, -1), to: t, label: 'امبارح' };
    case 'last_7_days': return { from: add(t, -6), to: add(t, 1), label: 'آخر 7 أيام' };
    case 'this_month':  return { from: new Date(t.getFullYear(), t.getMonth(), 1), to: add(t, 1), label: 'الشهر ده' };
    case 'last_month':  return { from: new Date(t.getFullYear(), t.getMonth() - 1, 1), to: new Date(t.getFullYear(), t.getMonth(), 1), label: 'الشهر اللي فات' };
    case 'custom':
      if (!args.from) return null;
      return { from: day(args.from), to: add(day(args.to || args.from), 1), label: args.from + ' ← ' + (args.to || args.from) };
    default:            return { from: t, to: add(t, 1), label: 'النهارده' };
  }
}

function _aiItemName(line) {
  var m = line.match(/^\s*(\d+)\s*[×x]\s*(.+?)\s*$/);
  if (!m) return null;
  return { qty: Number(m[1]), name: m[2].replace(/\s+-\s+[^-]+$/, '').trim() };
}

function _aiSalesReport(ss, args) {
  var r = _aiRange(args || {});
  if (!r) return { error: 'محتاج تاريخ البداية' };
  var tz = Session.getScriptTimeZone();
  var orders = _aiReadOrders(ss).filter(function(o) { return o.time >= r.from && o.time < r.to; });
  var valid = orders.filter(function(o) { return o.key !== 'cancelled'; });
  var revenue = valid.reduce(function(s, o) { return s + o.total; }, 0);

  var byStatus = {}, byItem = {}, byHour = {};
  orders.forEach(function(o) { var k = o.key || 'other'; byStatus[k] = (byStatus[k] || 0) + 1; });
  valid.forEach(function(o) {
    var h = Utilities.formatDate(o.time, tz, 'HH');
    byHour[h] = (byHour[h] || 0) + 1;
    o.items.split('\n').forEach(function(line) {
      var it = _aiItemName(line);
      if (it) byItem[it.name] = (byItem[it.name] || 0) + it.qty;
    });
  });
  var top = Object.keys(byItem).sort(function(a, b) { return byItem[b] - byItem[a]; }).slice(0, 5)
    .map(function(k) { return { item: k, qty: byItem[k] }; });
  var hours = Object.keys(byHour).sort().map(function(h) { return { hour: h, orders: byHour[h] }; });
  var peak = Object.keys(byHour).sort(function(a, b) { return byHour[b] - byHour[a]; })[0];

  return {
    period: r.label,
    from: Utilities.formatDate(r.from, tz, 'yyyy-MM-dd'),
    to_exclusive: Utilities.formatDate(r.to, tz, 'yyyy-MM-dd'),
    orders_total: orders.length,
    orders_counted: valid.length,
    cancelled: orders.length - valid.length,
    revenue_egp: revenue,
    avg_order_egp: valid.length ? Math.round(revenue / valid.length) : 0,
    by_status: byStatus,
    top_items: top,
    by_hour: hours,
    peak_hour: peak ? peak + ':00' : null,
  };
}

function _aiListOrders(ss, args) {
  args = args || {};
  var tz = Session.getScriptTimeZone();
  var list = _aiReadOrders(ss).reverse();
  var st = args.status || 'all';
  if (st === 'active') list = list.filter(function(o) { return AI_ACTIVE_KEYS.indexOf(o.key) !== -1; });
  else if (AI_STATUS[st]) list = list.filter(function(o) { return o.key === st; });
  if (args.table) list = list.filter(function(o) { return o.table === String(args.table); });
  var limit = Math.max(1, Math.min(30, args.limit || 10));
  return {
    count: list.length,
    orders: list.slice(0, limit).map(function(o) {
      return {
        id: o.id, time: Utilities.formatDate(o.time, tz, 'yyyy-MM-dd HH:mm'), table: o.table,
        items: o.items, note: o.note, total_egp: o.total, status: o.key || o.status,
      };
    }),
  };
}

// ───────────────────────── اللوحة اللايف ─────────────────────────
function _aiLive(ss) {
  var now = new Date();
  var recent = _aiReadOrders(ss, AI.LIVE_SCAN_ROWS);
  var r = _aiRange({ period: 'today' });
  var today = recent.filter(function(o) { return o.time >= r.from && o.time < r.to; });
  var valid = today.filter(function(o) { return o.key !== 'cancelled'; });
  var revenue = valid.reduce(function(s, o) { return s + o.total; }, 0);

  var active = recent.filter(function(o) { return AI_ACTIVE_KEYS.indexOf(o.key) !== -1; })
    .map(function(o) {
      return {
        id: o.id, table: o.table, note: o.note, total: o.total, status: o.key,
        minutes: Math.max(0, Math.round((now - o.time) / 60000)),
        items: o.items.split('\n').filter(String),
      };
    });

  return {
    success: true,
    updatedAt: Utilities.formatDate(now, Session.getScriptTimeZone(), 'HH:mm:ss'),
    kpis: {
      revenue: revenue,
      orders: valid.length,
      avg: valid.length ? Math.round(revenue / valid.length) : 0,
      active: active.length,
      cancelled: today.length - valid.length,
    },
    active: active,
  };
}
