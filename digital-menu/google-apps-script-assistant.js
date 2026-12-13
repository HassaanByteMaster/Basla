/**
 * ═══════════════════════════════════════════════════════════
 *  🧅  بصلة مصر — المساعد الذكي (Gemini)
 * ═══════════════════════════════════════════════════════════
 *  انسخ الملف ده كملف جديد (assistant.gs) في نفس مشروع Apps Script
 *  بتاع google-apps-script.js. بيستخدم نفس الثوابت SH و STATUSES ونفس
 *  الدوال _serveMenu و _json.
 *
 *  الإعداد (مرة واحدة):
 *    Project Settings ← Script Properties ← ضيف:
 *      GEMINI_API_KEY   = مفتاح Gemini من aistudio.google.com
 *      ASSISTANT_PIN    = باسورد صفحة المساعد (للصاحب والكاشير)
 *      GEMINI_MODEL     = (اختياري) اسم الموديل، الافتراضي تحت
 *    وبعدين: Deploy ← Manage deployments ← Edit ← New version
 * ═══════════════════════════════════════════════════════════
 */

var AI = {
  DEFAULT_MODEL: 'gemini-3.8-flash',
  MAX_TOOL_ROUNDS: 5,
  MAX_AUDIO_B64: 4 * 1024 * 1024, // حوالي 3 ميجا صوت (دقيقة ونص تقريباً)
  AUDIO_TYPES: ['audio/webm', 'audio/ogg', 'audio/opus', 'audio/wav', 'audio/mp3', 'audio/mpeg', 'audio/m4a', 'audio/aac', 'audio/flac'],
  MAX_HISTORY: 16,          // آخر كام رسالة من المحادثة نبعتها للموديل
  DRAFT_TTL_SEC: 900,       // مسودة الأوردر بتفضل صالحة 15 دقيقة
  LOCK_MAX_FAILS: 8,        // محاولات باسورد غلط قبل القفل
  LOCK_WINDOW_SEC: 600,
  ORDERS_FIRST_ROW: 4,
  CANCELLED: 'ملغي ❌',
};

// ───────────────────────── نقطة الدخول ─────────────────────────
// بتتنادي من doPost في google-apps-script.js
function _assistantRoute(ss, payload) {
  var auth = _aiCheckPin(payload.pin);
  if (!auth.ok) return _json({ error: auth.error, code: 'AUTH' });

  try {
    if (payload.action === 'assistantLogin')        return _json({ success: true, brand: 'بصلة مصر' });
    if (payload.action === 'assistantChat')         return _json(_aiChat(ss, payload));
    if (payload.action === 'assistantConfirmOrder') return _json(_aiConfirmOrder(ss, payload));
    return _json({ error: 'Unknown assistant action' });
  } catch (err) {
    console.error(err);
    return _json({ error: 'حصلت مشكلة في السيرفر: ' + err.message });
  }
}

// ───────────────────────── الباسورد ─────────────────────────
function _aiCheckPin(pin) {
  var props = PropertiesService.getScriptProperties();
  var real = props.getProperty('ASSISTANT_PIN');
  if (!real) return { ok: false, error: 'لسه محدش حط ASSISTANT_PIN في Script Properties.' };

  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('ai_fails') || 0);
  if (fails >= AI.LOCK_MAX_FAILS) {
    return { ok: false, error: 'محاولات كتير غلط. استنى 10 دقايق وجرب تاني.' };
  }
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

  var history = (payload.history || []).slice(-AI.MAX_HISTORY);
  var contents = [];
  history.forEach(function(m) {
    var text = String(m.text || '').slice(0, 2000);
    if (!text) return;
    contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: text }] });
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

  var menu = _aiMenu(ss);
  var ctx = { ss: ss, menu: menu, draft: null };
  var body = {
    systemInstruction: { parts: [{ text: _aiSystemPrompt(menu) }] },
    contents: contents,
    tools: [{ functionDeclarations: _aiToolDecls() }],
    generationConfig: { temperature: 0.3 },
  };

  for (var round = 0; round < AI.MAX_TOOL_ROUNDS; round++) {
    var res = _aiCallGemini(key, body);
    if (res.error) return { error: res.error };

    var content = res.content;
    var parts = content.parts || [];
    var calls = parts.filter(function(p) { return p.functionCall; });

    if (!calls.length) {
      var reply = parts.map(function(p) { return p.text || ''; }).join('').trim();
      return { success: true, reply: reply || 'تمام.', draft: ctx.draft, transcript: transcript };
    }

    // نرجّع رد الموديل زي ما هو (عشان thought signatures) وبعده نتايج الأدوات
    body.contents.push(content);
    var responses = calls.map(function(p) {
      var fc = p.functionCall;
      var out;
      try { out = _aiRunTool(ctx, fc.name, fc.args || {}); }
      catch (e) { out = { error: e.message }; }
      var fr = { name: fc.name, response: { result: out } };
      if (fc.id) fr.id = fc.id;
      return { functionResponse: fr };
    });
    body.contents.push({ role: 'user', parts: responses });
  }
  return { success: true, reply: 'الطلب ده محتاج خطوات كتير. ممكن تقسّمه على كذا رسالة؟', draft: ctx.draft, transcript: transcript };
}

function _aiCallGemini(key, body) {
  var model = PropertiesService.getScriptProperties().getProperty('GEMINI_MODEL') || AI.DEFAULT_MODEL;
  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent';
  var resp = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': key },
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
  });
  var code = resp.getResponseCode();
  var data;
  try { data = JSON.parse(resp.getContentText()); } catch (e) { data = {}; }
  if (code === 429) return { error: 'الـ AI مشغول أو خلص الحد المجاني دلوقتي. جرّب كمان شوية.' };
  if (code !== 200) {
    var m = (data.error && data.error.message) || ('HTTP ' + code);
    return { error: 'مشكلة في الاتصال بـ Gemini: ' + m };
  }
  var cand = data.candidates && data.candidates[0];
  if (!cand || !cand.content) return { error: 'Gemini مردش برد مفهوم. جرّب تاني.' };
  return { content: cand.content };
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
  var lines = [];
  menu.forEach(function(it) {
    var p = String(it.price);
    if (it.variants) {
      var vs = it.variants.map(function(v) { return v.name + ' ' + v.price; });
      var baseIsSize = it.variants.some(function(v) { return v.price === it.price; });
      if (!baseIsSize) vs.unshift('عادي ' + it.price);
      p = vs.join(' / ');
    }
    lines.push('- ' + it.category + ' | ' + it.name + ' | ' + p);
  });

  return [
    'إنت مساعد داخلي لمطعم «بصلة مصر». اللي بيكلمك صاحب المطعم أو الكاشير، مش زبون.',
    'اتكلم بالعامية المصرية، ردود قصيرة وواضحة. الأسعار بالجنيه.',
    'الوقت دلوقتي: ' + now + ' (' + tz + ').',
    '',
    'شغلك:',
    '1) تسجيل أوردر: لما يقولك أصناف وطاولة، نادي prepare_order. متكتبش إن الأوردر اتسجل؛ هو بيتسجل بس لما المستخدم يدوس «تأكيد» على الملخص. لو prepare_order رجّع أصناف مش موجودة أو حجم ناقص، اسأل عنها بالاسم. لو مفيش رقم طاولة، اسأل أو اعتبره «تيك أواي» لو قال كده.',
    '2) أرقام وتقارير: استخدم sales_report و list_orders. متألفش أي رقم من دماغك أبداً.',
    '3) أسئلة عن المنيو والترشيحات: جاوب من المنيو اللي تحت بس، واحسب الإجمالي صح.',
    'لو حاجة برا الشغل ده، قول باختصار إنك مساعد المطعم.',
    '',
    'المنيو (القسم | الصنف | السعر أو الأحجام):',
    lines.join('\n'),
  ].join('\n');
}

function _aiToolDecls() {
  return [
    {
      name: 'prepare_order',
      description: 'يجهّز مسودة أوردر من الأصناف ويحسب الأسعار من المنيو. المسودة بتظهر للمستخدم يأكدها، ومش بتتسجل لوحدها.',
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
                size: { type: 'string', description: 'الحجم لو الصنف ليه أحجام (مثلاً صغير/كبير)' },
                qty:  { type: 'integer', description: 'الكمية' },
              },
              required: ['name', 'qty'],
            },
          },
          note: { type: 'string', description: 'ملاحظات للمطبخ، مثلاً بدون بصل' },
        },
        required: ['items'],
      },
    },
    {
      name: 'sales_report',
      description: 'تقرير مبيعات لفترة: عدد الطلبات، الإيراد (من غير الملغي)، متوسط الطلب، الحالات، أكتر الأصناف، وأكتر ساعة زحمة.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'yesterday', 'last_7_days', 'this_month', 'last_month', 'custom'] },
          from: { type: 'string', description: 'yyyy-MM-dd لو custom' },
          to:   { type: 'string', description: 'yyyy-MM-dd لو custom (شامل)' },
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
          status: { type: 'string', enum: ['all', 'new', 'preparing', 'ready', 'delivered', 'cancelled', 'active'] },
          table:  { type: 'string' },
          limit:  { type: 'integer', description: 'أقصى عدد، الافتراضي 10' },
        },
      },
    },
  ];
}

function _aiRunTool(ctx, name, args) {
  if (name === 'prepare_order') return _aiPrepareOrder(ctx, args);
  if (name === 'sales_report')  return _aiSalesReport(ctx.ss, args);
  if (name === 'list_orders')   return _aiListOrders(ctx.ss, args);
  return { error: 'أداة مش معروفة: ' + name };
}

// ───────────────────────── المنيو ─────────────────────────
function _aiMenu(ss) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('ai_menu');
  if (hit) return JSON.parse(hit);
  var cats = JSON.parse(_serveMenu(ss).getContent()).categories || [];
  var flat = [];
  cats.forEach(function(c) {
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

function _aiFindItem(menu, name) {
  var n = _aiNorm(name);
  if (!n) return { matches: [] };
  var exact = menu.filter(function(it) { return _aiNorm(it.name) === n; });
  if (exact.length === 1) return { item: exact[0] };
  if (exact.length > 1) return { matches: exact };
  var part = menu.filter(function(it) {
    var m = _aiNorm(it.name);
    return m.indexOf(n) !== -1 || n.indexOf(m) !== -1;
  });
  if (part.length === 1) return { item: part[0] };
  return { matches: part.slice(0, 5) };
}

// ───────────────────────── مسودة الأوردر ─────────────────────────
function _aiPrepareOrder(ctx, args) {
  var lines = [], problems = [];
  (args.items || []).forEach(function(req) {
    var qty = Math.max(1, Math.min(50, parseInt(req.qty, 10) || 1));
    var found = _aiFindItem(ctx.menu, req.name);
    if (!found.item) {
      problems.push({
        requested: req.name,
        issue: found.matches.length ? 'الاسم بيطابق أكتر من صنف' : 'مش موجود في المنيو',
        options: found.matches.map(function(m) { return m.name; }),
      });
      return;
    }
    var it = found.item, size = '', price = it.price;
    if (it.variants && it.variants.length) {
      // السعر الأساسي في الشيت بيتعامل كحجم «عادي» جنب الأحجام الاختيارية
      var opts = it.variants.slice();
      var baseIsSize = opts.some(function(x) { return x.price === it.price; });
      if (!baseIsSize) opts.unshift({ name: 'عادي', price: it.price });
      var want = _aiNorm(req.size);
      if (want === _aiNorm('وسط') || want === _aiNorm('متوسط')) want = _aiNorm('عادي');
      var v = want && opts.filter(function(x) { return _aiNorm(x.name) === want; })[0];
      if (!v) {
        problems.push({
          requested: it.name,
          issue: req.size ? 'الحجم ده مش موجود' : 'لازم يختار حجم',
          options: opts.map(function(x) { return x.name + ' (' + x.price + ')'; }),
        });
        return;
      }
      size = v.name === 'عادي' ? '' : v.name; price = v.price;
    }
    lines.push({ name: it.name, category: it.category, size: size, qty: qty, unit: price, total: price * qty });
  });

  if (problems.length) return { ok: false, problems: problems, understood: lines };
  if (!lines.length)   return { ok: false, problems: [{ issue: 'مفيش أصناف في الأوردر' }] };

  var total = lines.reduce(function(s, l) { return s + l.total; }, 0);
  var draft = {
    id: Utilities.getUuid(),
    table: String(args.table || '').trim() || 'غير محدد',
    note: String(args.note || '').trim(),
    lines: lines,
    total: total,
  };
  CacheService.getScriptCache().put('ai_draft_' + draft.id, JSON.stringify(draft), AI.DRAFT_TTL_SEC);
  ctx.draft = draft;
  return { ok: true, total: total, table: draft.table, shown_to_user_for_confirmation: true };
}

function _aiConfirmOrder(ss, payload) {
  var cache = CacheService.getScriptCache();
  var key = 'ai_draft_' + String(payload.draftId || '');
  var raw = cache.get(key);
  if (!raw) return { error: 'الملخص ده قديم أو اتسجّل قبل كده. اطلب الأوردر تاني.' };
  var d = JSON.parse(raw);

  var sh = ss.getSheetByName(SH.ORDERS);
  if (!sh) return { error: 'شيت الطلبات مش موجود.' };

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (!cache.get(key)) return { error: 'الأوردر ده اتسجّل خلاص.' };
    var lastRow = sh.getLastRow();
    var newId = 1001;
    if (lastRow >= AI.ORDERS_FIRST_ROW) {
      var lastId = sh.getRange(lastRow, 1).getValue();
      if (lastId !== '' && !isNaN(lastId)) newId = Number(lastId) + 1;
    }
    var itemsStr = d.lines.map(function(l) {
      return l.qty + '× ' + l.name + (l.size ? ' (' + l.size + ')' : '') + ' - ' + l.category;
    }).join('\n');

    sh.appendRow([newId, new Date(), d.table, itemsStr, d.note, d.total, STATUSES[0], 'سجّله المساعد']);
    sh.setRowHeight(sh.getLastRow(), 34);
    cache.remove(key);
    return { success: true, orderId: newId, total: d.total, table: d.table };
  } finally {
    lock.releaseLock();
  }
}

// ───────────────────────── قراءة الطلبات ─────────────────────────
function _aiReadOrders(ss) {
  var sh = ss.getSheetByName(SH.ORDERS);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < AI.ORDERS_FIRST_ROW) return [];
  var rows = sh.getRange(AI.ORDERS_FIRST_ROW, 1, last - AI.ORDERS_FIRST_ROW + 1, 7).getValues();
  return rows.filter(function(r) { return r[0] !== '' && r[1] instanceof Date; }).map(function(r) {
    return {
      id: r[0], time: r[1], table: String(r[2]), items: String(r[3] || ''),
      note: String(r[4] || ''), total: _aiMoney(r[5]), status: String(r[6] || ''),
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
      return { from: day(args.from), to: add(day(args.to || args.from), 1), label: args.from + ' → ' + (args.to || args.from) };
    default:            return { from: t, to: add(t, 1), label: 'النهارده' };
  }
}

function _aiSalesReport(ss, args) {
  var r = _aiRange(args || {});
  if (!r) return { error: 'محتاج تاريخ البداية' };
  var tz = Session.getScriptTimeZone();
  var orders = _aiReadOrders(ss).filter(function(o) { return o.time >= r.from && o.time < r.to; });
  var valid = orders.filter(function(o) { return o.status !== AI.CANCELLED; });
  var revenue = valid.reduce(function(s, o) { return s + o.total; }, 0);

  var byStatus = {}, byItem = {}, byHour = {};
  orders.forEach(function(o) { byStatus[o.status || 'بدون حالة'] = (byStatus[o.status || 'بدون حالة'] || 0) + 1; });
  valid.forEach(function(o) {
    var h = Utilities.formatDate(o.time, tz, 'HH');
    byHour[h] = (byHour[h] || 0) + 1;
    o.items.split('\n').forEach(function(line) {
      var m = line.match(/^\s*(\d+)\s*[×x]\s*(.+?)\s*$/);
      if (!m) return;
      var name = m[2].replace(/\s+-\s+[^-]+$/, '').trim();
      byItem[name] = (byItem[name] || 0) + Number(m[1]);
    });
  });
  var top = Object.keys(byItem).sort(function(a, b) { return byItem[b] - byItem[a]; }).slice(0, 5)
    .map(function(k) { return { item: k, qty: byItem[k] }; });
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
    peak_hour: peak ? peak + ':00' : null,
  };
}

function _aiListOrders(ss, args) {
  var map = {
    new: 'جديد', preparing: 'قيد التحضير', ready: 'جاهز', delivered: 'تم التسليم', cancelled: 'ملغي',
  };
  var tz = Session.getScriptTimeZone();
  var list = _aiReadOrders(ss).reverse();
  var st = (args && args.status) || 'all';
  if (st === 'active') {
    list = list.filter(function(o) { return /جديد|قيد التحضير|جاهز/.test(o.status); });
  } else if (map[st]) {
    list = list.filter(function(o) { return o.status.indexOf(map[st]) !== -1; });
  }
  if (args && args.table) list = list.filter(function(o) { return o.table === String(args.table); });
  var limit = Math.max(1, Math.min(30, (args && args.limit) || 10));
  return {
    count: list.length,
    orders: list.slice(0, limit).map(function(o) {
      return {
        id: o.id, time: Utilities.formatDate(o.time, tz, 'yyyy-MM-dd HH:mm'), table: o.table,
        items: o.items, note: o.note, total_egp: o.total, status: o.status,
      };
    }),
  };
}
