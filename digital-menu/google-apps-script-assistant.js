/**
 * ═══════════════════════════════════════════════════════════
 *  🧅  بصلة مصر — لوحة التشغيل والمساعد الذكي (Gemini)  v4.1
 * ═══════════════════════════════════════════════════════════
 *  انسخ الملف ده كملف (assistant.gs) في نفس مشروع Apps Script
 *  بتاع google-apps-script.js. بيستخدم SH و CAT_MAP و _serveMenu و _json.
 *
 *  الإعداد (مرة واحدة):
 *    Project Settings ← Script Properties ← ضيف:
 *      GEMINI_API_KEY   = مفتاح Gemini من aistudio.google.com
 *      ASSISTANT_PIN    = باسورد صاحب المطعم (كل الصلاحيات)
 *      CASHIER_PIN      = (اختياري) باسورد الكاشير: لايف، وكاشير، وطلبات بس
 *      GEMINI_MODEL     = (اختياري) اسم الموديل، الافتراضي تحت
 *    شغّل authorizeAssistant مرة من المحرر ووافق على الصلاحيات (Gemini و Drive للصور والإيميل للملخص)
 *    (اختياري) شغّل setupDailyBrief مرة عشان يوصلك ملخص امبارح على الإيميل كل يوم الصبح
 *    وبعدين: Deploy ← Manage deployments ← Edit ← New version
 *
 *  التعديلات من الشات بتطلع «كارت» لازم يتأكد. التعديلات من شاشات اللوحة
 *  (زرار حفظ، زرار حالة) بتتنفذ على طول لأن الضغطة نفسها هي التأكيد.
 *  الأسعار دايماً بتتحسب هنا من شيت المنيو، ومش بتيجي من المتصفح أبداً.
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
  LATE_MINUTES: 20,
  POPULAR_DAYS: 14,
  POPULAR_COUNT: 12,
  HIDDEN: '✗ مخفي',
  SHOWN: '✓ متوفر',
  ORDER_COLS: 11,          // A..H زي ما هي + I اسم العميل + J موبايل العميل + K المصدر
  QR_MAX_PER_TABLE: 6,     // أقصى عدد أوردرات من منيو الزبون لنفس الطاولة في 10 دقايق
  QR_WINDOW_SEC: 600,
  CUSTOMERS_SHEET: '👥 العملاء',
  MAX_IMAGE_B64: 6 * 1024 * 1024,
  IMG_FOLDER_NAME: 'صور منيو بصلة مصر',
  BRIEF_HOUR: 9,
  VERSION: 4.1,
  LIVE_CACHE_SEC: 5,
  CUSTOMER_SYNC_SEC: 120,
};

// ───────────────────────── كاش جوه الطلب الواحد ─────────────────────────
// كل طلب من اللوحة بيشتغل لوحده، فالقراية من الشيت بتحصل مرة واحدة بس جوه الطلب
// حتى لو التقارير محتاجة نفس الداتا 7 مرات. أي كتابة بتمسحه عشان القراية اللي بعدها تبقى جديدة.
var _AI_MEMO = {};
function _aiMemo(key, fn) {
  if (!Object.prototype.hasOwnProperty.call(_AI_MEMO, key)) _AI_MEMO[key] = fn();
  return _AI_MEMO[key];
}
function _aiProps() {
  return _aiMemo('props', function() { return PropertiesService.getScriptProperties().getProperties(); });
}
function _aiProp(name) { return _aiProps()[name] || null; }
function _aiTz() { return _aiMemo('tz', function() { return Session.getScriptTimeZone(); }); }

// بعد أي كتابة: القراية الجاية تبقى من الشيت، واللايف بيتحدث على طول عند كل الأجهزة
function _aiDirty(customers) {
  _AI_MEMO = {};
  var cache = CacheService.getScriptCache();
  cache.removeAll(['ai_live_owner', 'ai_live_cashier', 'ai_cstats']);
  if (customers) cache.put('ai_csync', '1', 21600);
}

// التواريخ بتتقري بتوقيت السكريبت نفسه، فمش محتاجين Utilities.formatDate (بطيئة) جوه اللوبات
function _aiPad(n) { return n < 10 ? '0' + n : String(n); }
function _aiYmd(d) { return d.getFullYear() + '-' + _aiPad(d.getMonth() + 1) + '-' + _aiPad(d.getDate()); }
function _aiStamp(d) { return _aiYmd(d) + ' ' + _aiPad(d.getHours()) + ':' + _aiPad(d.getMinutes()); }

// (مكتوبة هنا مباشرة ومش من STATUSES، عشان ترتيب تحميل الملفات في Apps Script ميأثرش)
var AI_STATUS = {
  new: 'جديد 🔴', preparing: 'قيد التحضير 🟡', ready: 'جاهز للتسليم 🟢', delivered: 'تم التسليم ✅', cancelled: 'ملغي ❌',
};
var AI_ACTIVE_KEYS = ['new', 'preparing', 'ready'];
// مصدر الأوردر في عمود K. الأوردرات القديمة كانت بتكتب المصدر في الملاحظة الداخلية (H)
var AI_SOURCES = { qr: 'منيو QR', cashier: 'الكاشير', assistant: 'المساعد' };
var AI_LEGACY_SOURCE = { 'شاشة الكاشير': 'cashier', 'سجّله المساعد': 'assistant' };
function _aiSourceKey(label) {
  for (var k in AI_SOURCES) if (AI_SOURCES[k] === label) return k;
  return label ? 'other' : '';
}
var AI_WEEKDAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

// ───────────────────────── تفعيل الصلاحيات ─────────────────────────
// شغّلها مرة واحدة من المحرر (Run) عشان جوجل يطلب إذن الاتصال بـ Gemini
function authorizeAssistant() {
  UrlFetchApp.fetch('https://generativelanguage.googleapis.com/', { muteHttpExceptions: true });
  DriveApp.getRootFolder();
  MailApp.getRemainingDailyQuota();
  CacheService.getScriptCache().put('ai_auth_check', '1', 60);
  Logger.log('تمام، الصلاحيات اتفعّلت. اعمل New version في الـ Deploy.');
}

// ───────────────────────── نقطة الدخول ─────────────────────────
// كل action ليه أقل دور مسموح بيه
var AI_ROUTES = {
  assistantLogin:        { role: 'cashier', fn: function(ss, p, who) { return _aiBootstrap(ss, who); } },
  assistantBootstrap:    { role: 'cashier', fn: function(ss, p, who) { return _aiBootstrap(ss, who); } },
  assistantChat:         { role: 'cashier', fn: function(ss, p, who) { return _aiChat(ss, p, who); } },
  assistantConfirm:      { role: 'cashier', fn: function(ss, p, who) { return _aiConfirm(ss, p, who); } },
  assistantConfirmOrder: { role: 'cashier', fn: function(ss, p, who) { return _aiConfirm(ss, p, who); } },
  assistantLive:         { role: 'cashier', fn: function(ss, p, who) { return _aiLive(ss, who); } },
  assistantSetStatus:    { role: 'cashier', fn: function(ss, p) { return _aiLocked(function() { return _aiWriteStatus(ss, p.orderId, p.status); }); } },
  assistantCreateOrder:  { role: 'cashier', fn: function(ss, p) { return _aiLocked(function() { return _aiCreateOrderDirect(ss, p); }); } },
  assistantOrders:       { role: 'cashier', fn: function(ss, p, who) { return _aiOrdersList(ss, p.filters || {}, who); } },
  assistantOrderUpdate:  { role: 'cashier', fn: function(ss, p) { return _aiLocked(function() { return _aiUpdateOrder(ss, p.orderId, p.changes || {}); }); } },
  assistantMenuSave:     { role: 'owner',   fn: function(ss, p) { return _aiLocked(function() { return _aiMenuSave(ss, p.item || {}); }); } },
  assistantPins:         { role: 'owner',   fn: function(ss, p) { return _aiSavePins(p.pins); } },
  assistantDashboard:    { role: 'owner',   fn: function(ss, p) { return _aiDashboard(ss, p.range || {}); } },
  assistantAnalyze:      { role: 'owner',   fn: function(ss, p) { return _aiAnalyze(ss, p.query || {}); } },
  assistantCustomer:     { role: 'cashier', fn: function(ss, p, who) { return _aiCustomerLookup(ss, p.phone, who); } },
  assistantCustomers:    { role: 'cashier', fn: function(ss, p, who) { return _aiCustomersList(ss, p.filters || {}, who); } },
  assistantCustomerNote: { role: 'cashier', fn: function(ss, p) { return _aiLocked(function() { return _aiCustomerNote(ss, p.phone, p.note); }); } },
  assistantBrief:        { role: 'owner',   fn: function(ss, p) { return _aiBrief(ss, p.day || 'yesterday', !!p.fresh); } },
  assistantUploadImage:  { role: 'owner',   fn: function(ss, p) { return _aiUploadImage(p.image || {}); } },
};

function _assistantRoute(ss, payload) {
  _AI_MEMO = {};
  var auth = _aiCheckPin(payload.pin);
  if (!auth.ok) return _json({ error: auth.error, code: 'AUTH' });

  var route = AI_ROUTES[payload.action];
  if (!route) return _json({ error: 'Unknown assistant action' });
  if (route.role === 'owner' && auth.role !== 'owner') return _json({ error: 'الصلاحية دي لصاحب المطعم بس.', code: 'FORBIDDEN' });

  try {
    return _json(route.fn(ss, payload, auth.role));
  } catch (err) {
    console.error(err);
    return _json({ error: 'حصلت مشكلة في السيرفر: ' + err.message });
  }
}

function _aiLocked(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// ───────────────────────── الباسورد والأدوار ─────────────────────────
function _aiCheckPin(pin) {
  var owner = _aiProp('ASSISTANT_PIN');
  var cashier = _aiProp('CASHIER_PIN');
  if (!owner) return { ok: false, error: 'لسه محدش حط ASSISTANT_PIN في Script Properties.' };

  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('ai_fails') || 0);
  if (fails >= AI.LOCK_MAX_FAILS) return { ok: false, error: 'محاولات كتير غلط. استنى 10 دقايق وجرب تاني.' };
  var p = String(pin || '');
  if (p && p === owner) return { ok: true, role: 'owner' };
  if (p && cashier && p === cashier) return { ok: true, role: 'cashier' };
  cache.put('ai_fails', String(fails + 1), AI.LOCK_WINDOW_SEC);
  return { ok: false, error: 'الباسورد غلط.' };
}

// ───────────────────────── أول تحميل للوحة ─────────────────────────
function _aiBootstrap(ss, role) {
  var rows = _aiMenuRows(ss);
  var menu = rows
    .filter(function(r) { return role === 'owner' || !r.hidden; })
    .map(_aiMenuRowPublic);
  return {
    success: true,
    version: AI.VERSION,
    role: role,
    brand: 'بصلة مصر',
    categories: _aiCategories(rows),
    menu: menu,
    popular: _aiPopular(ss, rows),
    pins: _aiGetPins(),
  };
}

// ───────────────────────── المحادثة ─────────────────────────
function _aiChat(ss, payload, role) {
  var key = _aiProp('GEMINI_API_KEY');
  if (!key) return { error: 'لسه محدش حط GEMINI_API_KEY في Script Properties.' };

  // Gemini عايز المحادثة تبدأ بالمستخدم وتبدّل بين الطرفين: بندمج الرسايل المتتالية من نفس الطرف
  var contents = [];
  (payload.history || []).slice(-AI.MAX_HISTORY).forEach(function(m) {
    var text = String(m.text || '').slice(0, 2000);
    if (!text) return;
    var role = m.role === 'assistant' ? 'model' : 'user';
    var prev = contents[contents.length - 1];
    if (!prev && role === 'model') return;
    if (prev && prev.role === role) prev.parts[0].text += '\n' + text;
    else contents.push({ role: role, parts: [{ text: text }] });
  });
  if (contents.length && contents[contents.length - 1].role === 'user') contents.pop();

  var msg = String(payload.message || '').slice(0, 2000).trim();
  var transcript = null;
  if (payload.audio && payload.audio.data) {
    var tr = _aiTranscribe(key, payload.audio);
    if (tr.error) return { error: tr.error };
    msg = transcript = tr.text;
  }
  if (!msg) return { error: 'الرسالة فاضية.' };
  if (payload.context) msg = '[المستخدم فاتح دلوقتي: ' + String(payload.context).slice(0, 200) + ']\n' + msg;
  contents.push({ role: 'user', parts: [{ text: msg }] });

  var ctx = { ss: ss, role: role, menu: _aiMenu(ss), actions: [], report: null };
  var body = {
    systemInstruction: { parts: [{ text: _aiSystemPrompt(ctx.menu, role) }] },
    contents: contents,
    tools: [{ functionDeclarations: _aiToolDecls(role) }],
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
  var cache = CacheService.getScriptCache();
  var good = cache.get('ai_model_ok');
  // الموديل اللي اشتغل آخر مرة بيتجرب الأول، واللي رجّع 404 بيتشال يوم كامل بدل ما ندفع رحلة زيادة كل مرة
  var models = [good, _aiProp('GEMINI_MODEL') || AI.DEFAULT_MODEL].concat(AI.FALLBACK_MODELS)
    .filter(function(m, i, arr) { return m && arr.indexOf(m) === i && !cache.get('ai_model_404_' + m); });
  if (!models.length) models = AI.FALLBACK_MODELS.slice();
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
        if (cand && cand.content) {
          if (good !== models[mi]) cache.put('ai_model_ok', models[mi], 21600);
          return { content: cand.content, model: models[mi] };
        }
        lastErr = 'Gemini مردش برد مفهوم.';
        break;
      }
      if (code === 400 || code === 401 || code === 403) return { error: 'مشكلة في مفتاح Gemini أو الطلب: ' + msg };
      lastErr = msg;
      if (code === 404) { cache.put('ai_model_404_' + models[mi], '1', 86400); break; }
      if (code === 429 || code >= 500) { Utilities.sleep(1200 * (attempt + 1)); continue; }
      break;
    }
  }
  console.warn('Gemini failed on all models: ' + lastErr);
  return { error: 'الـ AI عليه ضغط دلوقتي. جرّب كمان دقيقة.' };
}

// ───────────────────────── الفويس ─────────────────────────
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
function _aiSystemPrompt(menu, role) {
  var tz = _aiTz();
  var nowD = new Date();
  var now = _aiStamp(nowD);
  var dow = AI_WEEKDAYS[nowD.getDay()];
  var lines = menu.map(function(it) {
    var p = String(it.price);
    if (it.variants) {
      var vs = it.variants.map(function(v) { return v.name + ' ' + v.price; });
      if (!it.variants.some(function(v) { return v.price === it.price; })) vs.unshift('عادي ' + it.price);
      p = vs.join(' / ');
    }
    return '- ' + it.category + ' | ' + it.name + ' | ' + p;
  });
  var owner = role === 'owner';

  return [
    'إنت المساعد الداخلي لمطعم «بصلة مصر». اللي بيكلمك ' + (owner ? 'صاحب المطعم' : 'الكاشير') + '، مش زبون.',
    'اتكلم بالعامية المصرية، مختصر وواضح، والأسعار بالجنيه. استخدم **عريض** للأرقام المهمة بس.',
    'النهارده ' + dow + '، والوقت ' + now + ' (' + tz + ').',
    '',
    'أي حاجة بتتكتب في الشيت بتطلع ككارت المستخدم بيأكده، فمتقولش أبداً إن حاجة اتسجلت أو اتغيرت. قول «راجع الكارت ودوس تأكيد».',
    'لو الطلب مش واضح (صنف مش موجود، حجم ناقص، أوردر مش معروف) اسأل سؤال واحد محدد بالاختيارات، ومتخمّنش.',
    'العملاء: الأوردر ممكن يتسجل عليه اسم وموبايل العميل (اختياري)، وفيه شيت عملاء بيتبني لوحده منهم. أي سؤال عن العملاء (أحسن عملاء، عميل معين، مين رجع تاني) جاوبه بالأدوات' + (owner ? ' (analyze مع group_by customer أو find_customer)' : ' (find_customer)') + '. لو مفيش طلبات عليها موبايل قول إن لسه مفيش عملاء متسجلين، وإن الكاشير يقدر يكتب موبايل العميل في خانة «ضيف عميل» وهو بيسجل الأوردر.',
    '',
    'الأدوات:',
    '- prepare_order: أوردر جديد. لو مفيش طاولة اسأل، أو «تيك أواي» لو قال كده. لو قال اسم أو رقم موبايل العميل حطهم، ومتسألش عنهم لو مقالهمش.',
    '- find_customer: بيانات عميل برقم موبايله أو اسمه: طلب كام مرة، وآخر مرة إمتى، وبيحب إيه، وآخر أوردراته. «كرر آخر أوردر لعميل» = find_customer وبعدها prepare_order بنفس الأصناف.',
    '- find_orders: تدوّر على أوردرات (برقم، أو طاولة، أو حالة، أو وقت، أو صنف). استخدمها قبل أي تعديل لو مش متأكد من رقم الأوردر.',
    '- propose_order_edit: تعديل أوردر موجود: تزويد أو شيل أصناف، أو تغيير الطاولة أو الملاحظات.',
    '- propose_status_change: تغيير حالة أوردر أو إلغاؤه.',
    owner ? '- propose_menu_change: أي تعديل في المنيو: إضافة صنف، تغيير الاسم أو السعر أو الأحجام أو الخصم أو الوصف أو القسم أو الصورة، إخفاء أو إظهار. «امسح الصنف» معناها إخفاء.' : '',
    owner ? '- analyze: أي سؤال أرقام أو مقارنة أو تحليل. اختار الفلاتر والتجميع المناسبين للسؤال. الحساب بيحصل في الأداة، فمتحسبش إنت ومتألفش أرقام. النتيجة بتظهر ككارت برسم، فلخّص أهم ملاحظة في سطرين وقول السبب المحتمل لو واضح.' : '- الكاشير ملوش صلاحية تقارير الفلوس ولا تعديل المنيو. لو طلبهم، قوله إنها لصاحب المطعم.',
    '- أسئلة المنيو والترشيحات: من المنيو اللي تحت بس، واحسب الإجمالي صح.',
    '',
    'المنيو المتاح دلوقتي (القسم | الصنف | السعر أو الأحجام):',
    lines.join('\n'),
  ].filter(function(l) { return l !== ''; }).join('\n');
}

function _aiToolDecls(role) {
  var statusKeys = ['new', 'preparing', 'ready', 'delivered', 'cancelled'];
  var itemsSchema = {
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
  };
  var tools = [
    {
      name: 'prepare_order',
      description: 'يجهّز كارت أوردر جديد ويحسب الأسعار من المنيو. المستخدم بيعدّله ويأكده.',
      parameters: {
        type: 'object',
        properties: {
          table: { type: 'string', description: 'رقم الطاولة، أو "تيك أواي"' },
          items: itemsSchema,
          note: { type: 'string', description: 'ملاحظات للمطبخ' },
          customer_name: { type: 'string', description: 'اسم العميل لو اتقال' },
          customer_phone: { type: 'string', description: 'موبايل العميل لو اتقال' },
        },
        required: ['items'],
      },
    },
    {
      name: 'find_orders',
      description: 'يدوّر على الأوردرات ويرجّعها بالتفاصيل.',
      parameters: {
        type: 'object',
        properties: {
          order_id: { type: 'integer' },
          table: { type: 'string' },
          status: { type: 'string', enum: ['all', 'active'].concat(statusKeys) },
          item: { type: 'string', description: 'جزء من اسم صنف' },
          period: { type: 'string', enum: ['today', 'yesterday', 'last_7_days', 'this_month'] },
          limit: { type: 'integer', description: 'الافتراضي 10' },
        },
      },
    },
    {
      name: 'find_customer',
      description: 'يجيب بيانات عميل وآخر أوردراته برقم الموبايل أو جزء من الاسم.',
      parameters: {
        type: 'object',
        properties: { phone: { type: 'string' }, name: { type: 'string' } },
      },
    },
    {
      name: 'propose_order_edit',
      description: 'يجهّز كارت لتعديل أوردر موجود. add_items بيزوّد، remove_items بيشيل كمية من صنف، set_items بيستبدل الأصناف كلها.',
      parameters: {
        type: 'object',
        properties: {
          order_id: { type: 'integer' },
          add_items: itemsSchema,
          remove_items: itemsSchema,
          set_items: itemsSchema,
          table: { type: 'string' },
          note: { type: 'string' },
          internal_note: { type: 'string', description: 'ملاحظة داخلية مش بتظهر للمطبخ' },
        },
        required: ['order_id'],
      },
    },
    {
      name: 'propose_status_change',
      description: 'يجهّز كارت لتغيير حالة أوردر أو إلغائه.',
      parameters: {
        type: 'object',
        properties: { order_id: { type: 'integer' }, status: { type: 'string', enum: statusKeys } },
        required: ['order_id', 'status'],
      },
    },
  ];
  if (role === 'owner') {
    tools.push({
      name: 'propose_menu_change',
      description: 'يجهّز كارت لتعديل المنيو. action=add لصنف جديد (لازم name و category و price). action=update لتعديل صنف موجود (item = اسمه الحالي). action=hide أو show.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['add', 'update', 'hide', 'show'] },
          item: { type: 'string', description: 'اسم الصنف الحالي (لـ update و hide و show)' },
          name: { type: 'string', description: 'الاسم الجديد أو اسم الصنف الجديد' },
          category: { type: 'string' },
          price: { type: 'number', description: 'السعر الأساسي' },
          sizes: {
            type: 'array', description: 'لحد 3 أحجام. مصفوفة فاضية تشيل الأحجام',
            items: { type: 'object', properties: { name: { type: 'string' }, price: { type: 'number' } }, required: ['name', 'price'] },
          },
          size_price: {
            type: 'object', description: 'تغيير سعر حجم واحد بس',
            properties: { size: { type: 'string' }, price: { type: 'number' } },
          },
          discount: { type: 'number', description: 'نسبة الخصم 0 لـ 90' },
          description: { type: 'string' },
          image: { type: 'string', description: 'لينك الصورة أو اسم الملف' },
        },
        required: ['action'],
      },
    });
    tools.push({
      name: 'analyze',
      description: 'يحلّل الطلبات: يفلتر ويجمّع ويقارن. group_by customer = أحسن العملاء (الطلبات اللي فيها موبايل بس). group_by source = منيو QR مقابل الكاشير مقابل المساعد. أمثلة: «الخميس ولا الجمعة» = group_by weekday. «الطاجن الشهر ده مقابل اللي فات» = items [طاجن] + compare previous_period. «إيه اللي متباعش» = group_by item + include_unsold.',
      parameters: {
        type: 'object',
        properties: {
          period: { type: 'string', enum: ['today', 'yesterday', 'this_week', 'last_7_days', 'last_30_days', 'this_month', 'last_month', 'custom', 'all'] },
          from: { type: 'string', description: 'yyyy-MM-dd لو custom' },
          to: { type: 'string', description: 'yyyy-MM-dd شامل لو custom' },
          group_by: { type: 'string', enum: ['none', 'day', 'weekday', 'hour', 'item', 'category', 'table', 'status', 'customer', 'source'] },
          metric: { type: 'string', enum: ['revenue', 'orders', 'qty', 'avg'] },
          compare: { type: 'string', enum: ['none', 'previous_period', 'same_period_last_week'] },
          weekdays: { type: 'array', items: { type: 'integer' }, description: '0=الأحد ... 6=السبت' },
          hour_from: { type: 'integer' },
          hour_to: { type: 'integer', description: 'شامل' },
          items: { type: 'array', items: { type: 'string' }, description: 'أجزاء من أسماء أصناف' },
          categories: { type: 'array', items: { type: 'string' } },
          tables: { type: 'array', items: { type: 'string' } },
          include_cancelled: { type: 'boolean' },
          include_unsold: { type: 'boolean', description: 'مع group_by item: يضيف أصناف المنيو اللي مبيعتش' },
          sort: { type: 'string', enum: ['desc', 'asc', 'natural'] },
          limit: { type: 'integer', description: 'الافتراضي 12' },
        },
        required: ['period'],
      },
    });
  }
  return tools;
}

function _aiRunTool(ctx, name, args) {
  var owner = ctx.role === 'owner';
  switch (name) {
    case 'prepare_order':         return _aiToolOrder(ctx, args);
    case 'find_orders':           return _aiFindOrdersTool(ctx, args);
    case 'find_customer':         return _aiFindCustomerTool(ctx, args);
    case 'propose_order_edit':    return _aiToolOrderEdit(ctx, args);
    case 'propose_status_change': return _aiToolStatus(ctx, args);
    case 'propose_menu_change':   return owner ? _aiToolMenu(ctx, args) : { error: 'لصاحب المطعم بس' };
    case 'analyze':
      if (!owner) return { error: 'لصاحب المطعم بس' };
      var rep = _aiAnalyze(ctx.ss, args);
      if (!rep.error) ctx.report = rep;
      return _aiTrimForModel(rep);
    default: return { error: 'أداة مش معروفة: ' + name };
  }
}

// الموديل مش محتاج كل الصفوف، كفاية أهم 15
function _aiTrimForModel(rep) {
  var copy = JSON.parse(JSON.stringify(rep));
  if (copy.rows && copy.rows.length > 15) { copy.rows = copy.rows.slice(0, 15); copy.rows_truncated = true; }
  return copy;
}

// ───────────────────────── الكروت المعلّقة ─────────────────────────
function _aiSaveAction(ctx, action) {
  action.id = Utilities.getUuid();
  CacheService.getScriptCache().put('ai_act_' + action.id, JSON.stringify(action), AI.ACTION_TTL_SEC);
  ctx.actions.push(action);
  return action;
}

function _aiConfirm(ss, payload, role) {
  var cache = CacheService.getScriptCache();
  var key = 'ai_act_' + String(payload.actionId || payload.draftId || '');
  if (!cache.get(key)) return { error: 'الكارت ده قديم أو اتنفّذ قبل كده. اطلبه تاني.' };

  return _aiLocked(function() {
    var raw = cache.get(key);
    if (!raw) return { error: 'الكارت ده اتنفّذ خلاص.' };
    var act = JSON.parse(raw);
    var out;
    if (act.type === 'order') {
      var data = payload.edits || { table: act.table, note: act.note, lines: act.lines };
      if (!data.customer) data.customer = act.customer;
      out = _aiCommitOrder(ss, data);
    } else if (act.type === 'edit') {
      out = _aiUpdateOrder(ss, act.orderId, payload.edits ? { lines: payload.edits.lines, table: payload.edits.table, note: payload.edits.note } : act.changes);
    } else if (act.type === 'status') {
      out = _aiWriteStatus(ss, act.orderId, act.to);
    } else if (act.type === 'menu') {
      if (role !== 'owner') return { error: 'تعديل المنيو لصاحب المطعم بس.' };
      out = _aiMenuSave(ss, act.item);
    } else {
      out = { error: 'نوع كارت مش معروف' };
    }
    if (out.success) cache.remove(key);
    return out;
  });
}

// ───────────────────────── المنيو ─────────────────────────
// المنيو الظاهر للزباين (من غير المخفي) بنفس منطق _serveMenu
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

function _aiClearMenuCache() {
  CacheService.getScriptCache().removeAll(['ai_menu', 'ai_popular', 'menu_json']);
  _AI_MEMO = {};
}

// كل صفوف المنيو كما هي في الشيت، والمخفي معاهم
function _aiMenuRows(ss) {
  return _aiMemo('menu_rows', function() { return _aiReadMenuRows(ss); });
}

function _aiReadMenuRows(ss) {
  var sh = ss.getSheetByName(SH.MENU);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < AI.MENU_FIRST_ROW) return [];
  return sh.getRange(AI.MENU_FIRST_ROW, 1, last - AI.MENU_FIRST_ROW + 1, 13).getValues()
    .map(function(r, i) {
      return {
        row: AI.MENU_FIRST_ROW + i,
        category: String(r[0] || '').trim(),
        name: String(r[1] || '').trim(),
        price: Number(r[2]) || 0,
        sizes: [[3, 4], [5, 6], [7, 8]].map(function(c) {
          return { name: String(r[c[0]] || '').trim(), price: Number(r[c[1]]) || 0 };
        }).filter(function(s) { return s.name; }),
        discount: Number(r[9]) || 0,
        description: String(r[10] || '').trim(),
        hidden: String(r[11] || '').trim() === AI.HIDDEN,
        image: String(r[12] || '').trim(),
      };
    })
    .filter(function(x) { return x.category && x.name; });
}

// الصنف زي ما الواجهة محتاجاه: الأحجام بعد الخصم، والسعر النهائي
function _aiMenuRowPublic(r) {
  var d = r.discount > 0 ? (1 - r.discount / 100) : 1;
  var finalPrice = Math.round(r.price * d);
  var variants = r.sizes.filter(function(s) { return s.price > 0; })
    .map(function(s) { return { name: s.name, price: Math.round(s.price * d) }; });
  var opts = null;
  if (variants.length) {
    opts = variants.slice();
    if (!opts.some(function(v) { return v.price === finalPrice; })) opts.unshift({ name: 'عادي', price: finalPrice });
    opts = opts.map(function(v) { return { name: v.name === 'عادي' ? '' : v.name, label: v.name, price: v.price }; });
  }
  return {
    row: r.row, category: r.category, name: r.name,
    basePrice: r.price, price: finalPrice, discount: r.discount,
    sizes: r.sizes, options: opts,
    description: r.description, image: r.image, hidden: r.hidden,
  };
}

function _aiCategories(rows) {
  var cats = [];
  rows.forEach(function(r) { if (cats.indexOf(r.category) === -1) cats.push(r.category); });
  Object.keys(typeof CAT_MAP === 'object' ? CAT_MAP : {}).forEach(function(c) { if (cats.indexOf(c) === -1) cats.push(c); });
  return cats;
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
    if (want === _aiNorm('وسط') || want === _aiNorm('متوسط') || (!want && req.size === '')) want = _aiNorm('عادي');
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

// بيسعّر قايمة أصناف جاية من الواجهة؛ الحجم الفاضي معناه «عادي»
function _aiPriceLines(menu, reqLines) {
  var lines = [], bad = [];
  (reqLines || []).forEach(function(l) {
    if (!(parseInt(l.qty, 10) > 0)) return;
    var r = _aiPriceLine(menu, { name: l.name, size: l.size == null ? '' : l.size, qty: l.qty });
    if (r.problem) bad.push(r.problem); else lines.push(r.line);
  });
  return { lines: lines, problems: bad };
}

// ───────────────────────── الأوردرات: كتابة ─────────────────────────
function _aiItemsString(lines) {
  return lines.map(function(l) {
    return l.qty + '× ' + l.name + (l.size ? ' (' + l.size + ')' : '') + ' - ' + l.category + (l.extra ? ' [' + l.extra + ']' : '');
  }).join('\n');
}

function _aiNextOrderId(sh) {
  var last = sh.getLastRow();
  if (last < AI.ORDERS_FIRST_ROW) return 1001;
  var ids = sh.getRange(AI.ORDERS_FIRST_ROW, 1, last - AI.ORDERS_FIRST_ROW + 1, 1).getValues();
  var max = 1000;
  ids.forEach(function(r) { var n = Number(r[0]); if (!isNaN(n) && n > max) max = n; });
  return max + 1;
}

function _aiCommitOrder(ss, data, source) {
  var priced = _aiPriceLines(_aiMenu(ss), data.lines);
  if (priced.problems.length) {
    return { error: 'أصناف مش موجودة دلوقتي في المنيو: ' + priced.problems.map(function(p) { return p.requested; }).join('، ') };
  }
  if (!priced.lines.length) return { error: 'الأوردر فاضي.' };
  var table = String(data.table || '').trim() || 'غير محدد';
  var cust = _aiCleanCustomer(data.customer);
  if (cust.error) return { error: cust.error };

  var sh = ss.getSheetByName(SH.ORDERS);
  if (!sh) return { error: 'شيت الطلبات مش موجود.' };
  _aiEnsureOrderCols(sh);
  var id = _aiNextOrderId(sh);
  var total = priced.lines.reduce(function(s, l) { return s + l.total; }, 0);
  var row = [id, new Date(), table, _aiItemsString(priced.lines), String(data.note || '').trim(), total, AI_STATUS.new, '', cust.name, cust.phone, source || AI_SOURCES.assistant];
  sh.appendRow(row);
  sh.setRowHeight(sh.getLastRow(), 34);
  _aiDirty(!!cust.phone);
  return { success: true, kind: 'order', orderId: id, total: total, table: table, order: _aiOrderPublic(_aiRowToOrder(row)) };
}

// من شاشة الكاشير: clientId بيمنع تسجيل نفس الأوردر مرتين لو الطلب اتبعت تاني
function _aiCreateOrderDirect(ss, p) {
  var cache = CacheService.getScriptCache();
  var cid = p.clientId ? 'ai_cid_' + String(p.clientId).slice(0, 60) : '';
  if (cid && cache.get(cid)) return JSON.parse(cache.get(cid));
  var out = _aiCommitOrder(ss, { table: p.table, note: p.note, lines: p.lines, customer: p.customer }, AI_SOURCES.cashier);
  if (cid && out.success) cache.put(cid, JSON.stringify(out), 21600);
  return out;
}

function _aiUpdateOrder(ss, orderId, changes) {
  var sh = ss.getSheetByName(SH.ORDERS);
  var f = sh && _aiFindOrderRow(sh, orderId);
  if (!f) return { error: 'الأوردر ' + orderId + ' مش موجود.' };
  _aiEnsureOrderCols(sh);
  var row = sh.getRange(f.row, 1, 1, AI.ORDER_COLS).getValues()[0];
  var oldPhone = _aiPhone(row[9]);
  var legacy = AI_LEGACY_SOURCE[String(row[7] || '').trim()];
  if (legacy && !row[10]) { row[10] = AI_SOURCES[legacy]; row[7] = ''; }

  if (changes.lines) {
    var priced = _aiPriceLines(_aiMenu(ss), changes.lines);
    if (priced.problems.length) {
      return { error: 'أصناف مش موجودة دلوقتي في المنيو: ' + priced.problems.map(function(p) { return p.requested; }).join('، ') };
    }
    if (!priced.lines.length) return { error: 'الأوردر لازم يفضل فيه صنف واحد على الأقل. لو عايز تلغيه، غيّر حالته لملغي.' };
    // الإضافات اللي الزبون كتبها بين [] بتفضل مع الصنف بتاعها
    var oldLines = _aiParseItems(String(row[3]));
    priced.lines.forEach(function(l) {
      var match = oldLines.filter(function(o) { return o.name === l.name && o.size === l.size && o.extra; })[0];
      if (match) l.extra = match.extra;
    });
    row[3] = _aiItemsString(priced.lines);
    row[5] = priced.lines.reduce(function(s, l) { return s + l.total; }, 0);
  }
  if (changes.table != null) row[2] = String(changes.table).trim() || row[2];
  if (changes.note != null) row[4] = String(changes.note).trim();
  if (changes.internalNote != null) row[7] = String(changes.internalNote).trim();
  if (changes.status) {
    if (!AI_STATUS[changes.status]) return { error: 'حالة مش معروفة' };
    row[6] = AI_STATUS[changes.status];
  }
  if (changes.customer) {
    var cust = _aiCleanCustomer(changes.customer);
    if (cust.error) return { error: cust.error };
    row[8] = cust.name;
    row[9] = cust.phone;
  }
  sh.getRange(f.row, 1, 1, AI.ORDER_COLS).setValues([row]);
  _aiDirty(!!(oldPhone || _aiPhone(row[9])));
  return { success: true, kind: 'edit', order: _aiOrderPublic(_aiRowToOrder(row)) };
}

function _aiWriteStatus(ss, orderId, key) {
  if (!AI_STATUS[key]) return { error: 'حالة مش معروفة' };
  var sh = ss.getSheetByName(SH.ORDERS);
  var f = sh && _aiFindOrderRow(sh, orderId);
  if (!f) return { error: 'الأوردر ' + orderId + ' مش موجود.' };
  var wasCancelled = _aiStatusKey(f.data[6]) === 'cancelled';
  sh.getRange(f.row, 7).setValue(AI_STATUS[key]);
  _aiDirty((key === 'cancelled' || wasCancelled) && !!_aiPhone(f.data[9]));
  return { success: true, kind: 'status', orderId: f.data[0], status: key, statusLabel: AI_STATUS[key] };
}

// ───────────────────────── الأوردرات: أدوات الشات ─────────────────────────
function _aiToolOrder(ctx, args) {
  var lines = [], problems = [];
  (args.items || []).forEach(function(req) {
    var r = _aiPriceLine(ctx.menu, req);
    if (r.problem) problems.push(r.problem); else lines.push(r.line);
  });
  if (problems.length) return { ok: false, problems: problems, understood: lines };
  if (!lines.length) return { ok: false, problems: [{ issue: 'مفيش أصناف في الأوردر' }] };
  var cust = _aiCleanCustomer({ name: args.customer_name, phone: args.customer_phone });
  if (cust.error) return { ok: false, problems: [{ issue: cust.error }] };

  var act = _aiSaveAction(ctx, {
    type: 'order',
    table: String(args.table || '').trim() || 'غير محدد',
    note: String(args.note || '').trim(),
    customer: cust,
    lines: lines,
    total: lines.reduce(function(s, l) { return s + l.total; }, 0),
  });
  return { ok: true, total: act.total, table: act.table, card_shown_to_user: true };
}

function _aiFindOrdersTool(ctx, args) {
  var filters = { status: args.status, table: args.table, q: args.item, limit: args.limit || 10 };
  if (args.order_id) filters.q = String(args.order_id);
  if (args.period) { var r = _aiRange({ period: args.period }); filters.fromDate = r.from; filters.toDate = r.to; }
  var res = _aiOrdersList(ctx.ss, filters);
  return { count: res.total, orders: res.orders.map(function(o) {
    return { id: o.id, time: o.time, table: o.table, items: o.itemsText, note: o.note, total: o.total, status: o.status, minutes_ago: o.minutes, customer: o.customerName || o.customerPhone || undefined };
  }) };
}

function _aiMergeLines(base, add, remove) {
  var map = {};
  var key = function(l) { return _aiNorm(l.name) + '|' + _aiNorm(l.size || ''); };
  base.forEach(function(l) { map[key(l)] = { name: l.name, size: l.size || '', qty: l.qty }; });
  (add || []).forEach(function(l) {
    var k = key(l);
    if (map[k]) map[k].qty += Number(l.qty) || 1; else map[k] = { name: l.name, size: l.size || '', qty: Number(l.qty) || 1 };
  });
  (remove || []).forEach(function(l) {
    var k = key(l);
    var target = map[k] || Object.keys(map).map(function(x) { return map[x]; })
      .filter(function(x) { return _aiNorm(x.name).indexOf(_aiNorm(l.name)) !== -1; })[0];
    if (target) target.qty -= Number(l.qty) || target.qty;
  });
  return Object.keys(map).map(function(k) { return map[k]; }).filter(function(l) { return l.qty > 0; });
}

function _aiToolOrderEdit(ctx, args) {
  var sh = ctx.ss.getSheetByName(SH.ORDERS);
  var f = sh && _aiFindOrderRow(sh, args.order_id);
  if (!f) return { ok: false, error: 'مفيش أوردر بالرقم ده: ' + args.order_id };
  var order = _aiRowToOrder(sh.getRange(f.row, 1, 1, AI.ORDER_COLS).getValues()[0]);
  var changes = {};
  var newLines = null;

  if (args.set_items || args.add_items || args.remove_items) {
    var base = args.set_items ? [] : order.lines;
    var merged = _aiMergeLines(base, args.set_items || args.add_items, args.remove_items);
    var priced = _aiPriceLines(ctx.menu, merged);
    if (priced.problems.length) return { ok: false, problems: priced.problems };
    if (!priced.lines.length) return { ok: false, error: 'الأوردر هيفضل فاضي. لو المقصود إلغاء، استخدم propose_status_change.' };
    newLines = priced.lines;
    changes.lines = newLines.map(function(l) { return { name: l.name, size: l.size, qty: l.qty }; });
  }
  if (args.table) changes.table = args.table;
  if (args.note != null) changes.note = args.note;
  if (args.internal_note != null) changes.internalNote = args.internal_note;
  if (!Object.keys(changes).length) return { ok: false, error: 'مفيش تعديل' };

  _aiSaveAction(ctx, {
    type: 'edit', orderId: order.id, oldTable: order.table, table: changes.table || order.table,
    oldLines: order.lines, lines: newLines || null,
    oldTotal: order.total, total: newLines ? newLines.reduce(function(s, l) { return s + l.total; }, 0) : order.total,
    oldNote: order.note, note: changes.note != null ? changes.note : order.note,
    internalNote: changes.internalNote != null ? changes.internalNote : null,
    changes: changes,
  });
  return { ok: true, card_shown_to_user: true };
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

// ───────────────────────── تعديل المنيو ─────────────────────────
// item: { row?, expectName?, category, name, price, sizes:[{name,price}], discount, description, hidden, image }
// من غير row = صنف جديد. الأسماء لازم تبقى مختلفة عشان الطلبات بتتربط بالاسم.
function _aiMenuSave(ss, item) {
  var sh = ss.getSheetByName(SH.MENU);
  if (!sh) return { error: 'شيت المنيو مش موجود.' };
  var rows = _aiMenuRows(ss);
  var name = String(item.name || '').trim();
  var category = String(item.category || '').trim();
  var price = Number(item.price);
  if (!name) return { error: 'اسم الصنف فاضي.' };
  if (!category) return { error: 'اختار القسم.' };
  if (!(price > 0) || price > 100000) return { error: 'السعر لازم يبقى رقم أكبر من صفر.' };
  var sizes = (item.sizes || []).filter(function(s) { return String(s.name || '').trim(); }).slice(0, 3)
    .map(function(s) { return { name: String(s.name).trim(), price: Number(s.price) || 0 }; });
  if (sizes.some(function(s) { return !(s.price > 0); })) return { error: 'كل حجم لازم يبقى ليه سعر.' };
  var discount = Math.max(0, Math.min(90, Number(item.discount) || 0));

  var existing = item.row ? rows.filter(function(r) { return r.row === Number(item.row); })[0] : null;
  if (item.row && !existing) return { error: 'الصنف ده مبقاش موجود في الشيت. اعمل تحديث.' };
  if (existing && item.expectName && existing.name !== item.expectName) {
    return { error: 'شيت المنيو اتغير من ساعة ما فتحت الصنف. اعمل تحديث وجرّب تاني.' };
  }
  var clash = rows.filter(function(r) { return _aiNorm(r.name) === _aiNorm(name) && (!existing || r.row !== existing.row); })[0];
  if (clash) return { error: 'فيه صنف تاني بنفس الاسم في «' + clash.category + '».' };

  var values = [
    category, name, price,
    sizes[0] ? sizes[0].name : '', sizes[0] ? sizes[0].price : '',
    sizes[1] ? sizes[1].name : '', sizes[1] ? sizes[1].price : '',
    sizes[2] ? sizes[2].name : '', sizes[2] ? sizes[2].price : '',
    discount || '',
    String(item.description == null ? (existing ? existing.description : '') : item.description).trim(),
    item.hidden ? AI.HIDDEN : AI.SHOWN,
    String(item.image == null ? (existing ? existing.image : '') : item.image).trim(),
  ];

  var row;
  if (existing) {
    row = existing.row;
  } else {
    // أول صف فاضي بعد آخر صنف، عشان التنسيق الجاهز في الشيت يتطبق
    var last = rows.length ? rows[rows.length - 1].row : AI.MENU_FIRST_ROW - 1;
    row = last + 1;
  }
  sh.getRange(row, 1, 1, 13).setValues([values]);
  _aiClearMenuCache();
  _aiDirty();
  // لو الاسم اتغير، التثبيت يمشي مع الاسم الجديد
  if (existing && existing.name !== name) {
    var pins = _aiGetPins().map(function(p) { return p === existing.name ? name : p; });
    PropertiesService.getScriptProperties().setProperty('AI_PINS', JSON.stringify(pins));
  }
  var saved = _aiMenuRows(ss).filter(function(r) { return r.row === row; })[0];
  return { success: true, kind: 'menu', created: !existing, item: saved ? _aiMenuRowPublic(saved) : null };
}

// الشات بيبني نفس شكل item اللي شاشة المنيو بتبعته، وبيوري الفرق في الكارت
function _aiToolMenu(ctx, args) {
  var rows = _aiMenuRows(ctx.ss);
  var cats = _aiCategories(rows).map(function(c) { return { name: c }; });
  var action = args.action;
  var before = null;
  var item;

  if (action === 'add') {
    if (!args.name || !args.category || !(Number(args.price) > 0)) {
      return { ok: false, error: 'محتاج اسم الصنف والقسم والسعر', categories: cats.map(function(c) { return c.name; }) };
    }
    var cat = _aiFind(cats, args.category, function(x) { return x.name; });
    if (!cat.item) return { ok: false, error: 'القسم مش موجود', categories: cats.map(function(c) { return c.name; }) };
    item = {
      category: cat.item.name, name: String(args.name).trim(), price: Number(args.price),
      sizes: args.sizes || [], discount: args.discount || 0, description: args.description || '',
      hidden: false, image: args.image || '',
    };
  } else {
    var found = _aiFind(rows, args.item || args.name, function(x) { return x.name; });
    if (!found.item) {
      return { ok: false, error: found.matches.length ? 'الاسم بيطابق أكتر من صنف' : 'مش موجود في المنيو',
        options: found.matches.map(function(m) { return m.name + ' (' + m.category + ')'; }) };
    }
    before = found.item;
    item = {
      row: before.row, expectName: before.name, category: before.category, name: before.name,
      price: before.price, sizes: before.sizes.slice(), discount: before.discount,
      description: before.description, hidden: before.hidden, image: before.image,
    };
    if (action === 'hide') {
      if (before.hidden) return { ok: false, error: 'الصنف مخفي أصلاً' };
      item.hidden = true;
    } else if (action === 'show') {
      if (!before.hidden) return { ok: false, error: 'الصنف ظاهر أصلاً' };
      item.hidden = false;
    } else {
      if (args.name) item.name = String(args.name).trim();
      if (args.category) {
        var c2 = _aiFind(cats, args.category, function(x) { return x.name; });
        if (!c2.item) return { ok: false, error: 'القسم مش موجود', categories: cats.map(function(c) { return c.name; }) };
        item.category = c2.item.name;
      }
      if (Number(args.price) > 0) item.price = Number(args.price);
      if (args.sizes) item.sizes = args.sizes;
      if (args.size_price && args.size_price.size) {
        var s = item.sizes.filter(function(z) { return _aiNorm(z.name) === _aiNorm(args.size_price.size); })[0];
        if (s) {
          item.sizes = item.sizes.map(function(z) { return z === s ? { name: z.name, price: Number(args.size_price.price) } : z; });
        } else if (_aiNorm(args.size_price.size) === _aiNorm('عادي')) {
          item.price = Number(args.size_price.price);
        } else {
          return { ok: false, error: 'الحجم ده مش موجود', options: ['عادي'].concat(item.sizes.map(function(z) { return z.name; })) };
        }
      }
      if (args.discount != null) item.discount = args.discount;
      if (args.description != null) item.description = args.description;
      if (args.image != null) item.image = args.image;
    }
  }

  var diff = _aiMenuDiff(before, item);
  if (before && !diff.length) return { ok: false, error: 'مفيش تغيير عن الموجود' };
  _aiSaveAction(ctx, { type: 'menu', mode: action, item: item, title: item.name, category: item.category, diff: diff });
  return { ok: true, card_shown_to_user: true };
}

function _aiMenuDiff(before, after) {
  var fmtSizes = function(s) { return (s || []).map(function(z) { return z.name + ' ' + z.price; }).join(' / ') || 'من غير'; };
  var fields = [
    ['الاسم', function(x) { return x.name; }],
    ['القسم', function(x) { return x.category; }],
    ['السعر', function(x) { return x.price + ' ج.م'; }],
    ['الأحجام', function(x) { return fmtSizes(x.sizes); }],
    ['الخصم', function(x) { return (Number(x.discount) || 0) + '%'; }],
    ['الوصف', function(x) { return x.description || '—'; }],
    ['الظهور', function(x) { return x.hidden ? 'مخفي' : 'ظاهر'; }],
    ['الصورة', function(x) { return x.image || '—'; }],
  ];
  var empty = ['—', '0%', 'من غير', 'ظاهر'];
  return fields.map(function(f) {
    return { field: f[0], from: before ? f[1](before) : null, to: f[1](after) };
  }).filter(function(d) {
    if (d.from === null) return empty.indexOf(d.to) === -1;
    return d.from !== d.to;
  });
}

// ───────────────────────── الأصناف المثبّتة والأكثر طلباً ─────────────────────────
function _aiGetPins() {
  try { return JSON.parse(_aiProp('AI_PINS') || '[]'); }
  catch (e) { return []; }
}

function _aiSavePins(pins) {
  var clean = (pins || []).map(function(p) { return String(p).trim(); }).filter(String).slice(0, 12);
  PropertiesService.getScriptProperties().setProperty('AI_PINS', JSON.stringify(clean));
  return { success: true, pins: clean };
}

// أكتر الأصناف طلباً في آخر أسبوعين، ومع كل صنف الحجم اللي بيتطلب أكتر
function _aiPopular(ss, rows) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('ai_popular');
  if (hit) return JSON.parse(hit);
  var visible = {};
  (rows || _aiMenuRows(ss)).forEach(function(r) { if (!r.hidden) visible[r.name] = true; });
  var since = new Date(Date.now() - AI.POPULAR_DAYS * 86400000);
  var count = {};
  _aiReadOrders(ss, 1500).forEach(function(o) {
    if (o.time < since || o.key === 'cancelled') return;
    o.lines.forEach(function(l) {
      if (!visible[l.name]) return;
      var c = count[l.name] || (count[l.name] = { qty: 0, sizes: {} });
      c.qty += l.qty;
      c.sizes[l.size || ''] = (c.sizes[l.size || ''] || 0) + l.qty;
    });
  });
  var list = Object.keys(count).sort(function(a, b) { return count[b].qty - count[a].qty; }).slice(0, AI.POPULAR_COUNT)
    .map(function(n) {
      var sz = count[n].sizes;
      var top = Object.keys(sz).sort(function(a, b) { return sz[b] - sz[a]; })[0];
      return { name: n, qty: count[n].qty, size: top };
    });
  cache.put('ai_popular', JSON.stringify(list), 600);
  return list;
}

// ───────────────────────── قراءة الأوردرات ─────────────────────────
function _aiFindOrderRow(sh, orderId) {
  var last = sh.getLastRow();
  if (last < AI.ORDERS_FIRST_ROW) return null;
  var n = last - AI.ORDERS_FIRST_ROW + 1;
  var ids = sh.getRange(AI.ORDERS_FIRST_ROW, 1, n, 1).getValues();
  var want = String(orderId).trim();
  for (var i = n - 1; i >= 0; i--) {
    if (String(ids[i][0]) === want) {
      var row = AI.ORDERS_FIRST_ROW + i;
      return { row: row, data: sh.getRange(row, 1, 1, AI.ORDER_COLS).getValues()[0] };
    }
  }
  return null;
}

var _AI_STATUS_PREFIX = null;
function _aiStatusKey(text) {
  if (!_AI_STATUS_PREFIX) {
    _AI_STATUS_PREFIX = Object.keys(AI_STATUS).map(function(k) { return [k, AI_STATUS[k].replace(/\s*\S+$/, '')]; });
  }
  var t = String(text);
  for (var i = 0; i < _AI_STATUS_PREFIX.length; i++) if (t.indexOf(_AI_STATUS_PREFIX[i][1]) === 0) return _AI_STATUS_PREFIX[i][0];
  return '';
}

// «2× علبة لارج (كبير) - الكشري [بدون بصل]» ← { qty, name, size, category, extra }
function _aiParseItems(text) {
  return String(text || '').split('\n').map(function(line) {
    var m = line.match(/^\s*(\d+)\s*[×x]\s*(.+?)\s*$/);
    if (!m) return null;
    var body = m[2], extra = '', category = '', size = '';
    var ex = body.match(/\s*\[([^\]]*)\]\s*$/);
    if (ex) { extra = ex[1].trim(); body = body.slice(0, ex.index).trim(); }
    var dash = body.lastIndexOf(' - ');
    if (dash > 0) { category = body.slice(dash + 3).trim(); body = body.slice(0, dash).trim(); }
    var sz = body.match(/\s*\(([^)]*)\)\s*$/);
    if (sz) { size = sz[1].trim(); body = body.slice(0, sz.index).trim(); }
    return { qty: Number(m[1]), name: body, size: size, category: category, extra: extra };
  }).filter(Boolean);
}

function _aiRowToOrder(r) {
  var h = String(r[7] || '').trim();
  var legacy = AI_LEGACY_SOURCE[h];
  var src = String(r[10] || '').trim();
  return {
    source: src ? _aiSourceKey(src) : (legacy || 'qr'),
    id: r[0], time: r[1], table: String(r[2]), itemsText: String(r[3] || ''), lines: _aiParseItems(r[3]),
    note: String(r[4] || ''), total: _aiMoney(r[5]), status: String(r[6] || ''), key: _aiStatusKey(r[6]),
    internalNote: legacy ? '' : h, customerName: String(r[8] || '').trim(), customerPhone: _aiPhone(r[9]),
  };
}

function _aiReadOrders(ss, maxRows) {
  var all = _AI_MEMO.orders_all;
  if (all) return maxRows && all.length > maxRows ? all.slice(all.length - maxRows) : all;
  if (!maxRows) return _aiMemo('orders_all', function() { return _aiReadOrderRows(ss); });
  return _aiMemo('orders_' + maxRows, function() { return _aiReadOrderRows(ss, maxRows); });
}

function _aiReadOrderRows(ss, maxRows) {
  var sh = ss.getSheetByName(SH.ORDERS);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < AI.ORDERS_FIRST_ROW) return [];
  var start = AI.ORDERS_FIRST_ROW;
  if (maxRows && last - start + 1 > maxRows) start = last - maxRows + 1;
  return sh.getRange(start, 1, last - start + 1, AI.ORDER_COLS).getValues()
    .filter(function(r) { return r[0] !== '' && r[1] instanceof Date; })
    .map(_aiRowToOrder);
}

function _aiOrderPublic(o) {
  return {
    id: o.id, time: _aiStamp(o.time),
    minutes: Math.max(0, Math.round((Date.now() - o.time.getTime()) / 60000)),
    table: o.table, lines: o.lines, itemsText: o.itemsText, note: o.note,
    total: o.total, status: o.key || o.status, internalNote: o.internalNote, source: o.source,
    customerName: o.customerName, customerPhone: o.customerPhone,
  };
}

function _aiMoney(v) {
  if (typeof v === 'number') return v;
  var s = String(v || '').replace(/[٠-٩]/g, function(d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
  var m = s.replace(/,/g, '').match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : 0;
}

// filters: { q, status, table, from, to (yyyy-MM-dd) | fromDate, toDate, limit, offset }
function _aiOrdersList(ss, f, role) {
  var list = _aiReadOrders(ss).reverse();
  var from = f.fromDate || (f.from ? _aiDay(f.from) : null);
  var to = f.toDate || (f.to ? _aiAddDays(_aiDay(f.to), 1) : null);
  if (from) list = list.filter(function(o) { return o.time >= from; });
  if (to) list = list.filter(function(o) { return o.time < to; });
  if (f.status === 'active') list = list.filter(function(o) { return AI_ACTIVE_KEYS.indexOf(o.key) !== -1; });
  else if (AI_STATUS[f.status]) list = list.filter(function(o) { return o.key === f.status; });
  if (f.table) list = list.filter(function(o) { return o.table === String(f.table); });
  if (f.phone) { var ph = _aiPhone(f.phone); list = list.filter(function(o) { return o.customerPhone === ph; }); }
  if (f.q) {
    var q = _aiNorm(f.q);
    list = list.filter(function(o) {
      var digits = _aiPhone(f.q);
      if (digits && o.customerPhone && o.customerPhone.indexOf(digits) !== -1) return true;
      return String(o.id) === String(f.q).trim() || _aiNorm(o.itemsText + ' ' + o.note + ' ' + o.internalNote + ' ' + o.customerName).indexOf(q) !== -1;
    });
  }
  var total = list.length;
  var revenue = list.filter(function(o) { return o.key !== 'cancelled'; }).reduce(function(s, o) { return s + o.total; }, 0);
  var offset = Math.max(0, Number(f.offset) || 0);
  var limit = Math.max(1, Math.min(200, Number(f.limit) || 60));
  return { success: true, total: total, revenue: role === 'cashier' ? null : revenue, orders: list.slice(offset, offset + limit).map(_aiOrderPublic) };
}

// ───────────────────────── الفترات ─────────────────────────
function _aiDay(str) { var p = String(str).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
function _aiAddDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
function _aiToday() {
  var d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function _aiRange(args) {
  var t = _aiToday();
  var dow = t.getDay(); // 0 = الأحد
  var weekStart = _aiAddDays(t, -((dow + 1) % 7)); // الأسبوع في مصر بيبدأ السبت
  switch (args.period) {
    case 'yesterday':    return { from: _aiAddDays(t, -1), to: t, label: 'امبارح' };
    case 'this_week':    return { from: weekStart, to: _aiAddDays(t, 1), label: 'الأسبوع ده' };
    case 'last_7_days':  return { from: _aiAddDays(t, -6), to: _aiAddDays(t, 1), label: 'آخر 7 أيام' };
    case 'last_30_days': return { from: _aiAddDays(t, -29), to: _aiAddDays(t, 1), label: 'آخر 30 يوم' };
    case 'this_month':   return { from: new Date(t.getFullYear(), t.getMonth(), 1), to: _aiAddDays(t, 1), label: 'الشهر ده' };
    case 'last_month':   return { from: new Date(t.getFullYear(), t.getMonth() - 1, 1), to: new Date(t.getFullYear(), t.getMonth(), 1), label: 'الشهر اللي فات' };
    case 'all':          return { from: new Date(2000, 0, 1), to: _aiAddDays(t, 1), label: 'من الأول' };
    case 'custom':
      if (!args.from) return null;
      return { from: _aiDay(args.from), to: _aiAddDays(_aiDay(args.to || args.from), 1), label: args.from + (args.to && args.to !== args.from ? ' ← ' + args.to : '') };
    default:             return { from: t, to: _aiAddDays(t, 1), label: 'النهارده' };
  }
}

function _aiCompareRange(r, mode) {
  var days = Math.round((r.to - r.from) / 86400000);
  if (mode === 'same_period_last_week') return { from: _aiAddDays(r.from, -7), to: _aiAddDays(r.to, -7), label: 'نفس الفترة الأسبوع اللي فات' };
  if (mode === 'previous_period') {
    // لو الفترة لسه شغالة (زي الشهر ده)، بنقارن بنفس عدد الأيام من الفترة اللي قبلها
    var end = r.to > _aiAddDays(_aiToday(), 1) ? _aiAddDays(_aiToday(), 1) : r.to;
    var span = Math.round((end - r.from) / 86400000) || days;
    return { from: _aiAddDays(r.from, -days), to: _aiAddDays(r.from, -days + span), label: 'الفترة اللي قبلها' };
  }
  return null;
}

// ───────────────────────── التحليل ─────────────────────────
// بيفرد كل أوردر لسطور أصناف، وبيقدّر إيراد كل صنف من سعره الحالي في المنيو
function _aiAnalyze(ss, q) {
  q = q || {};
  var r = _aiRange(q);
  if (!r) return { error: 'محتاج تاريخ البداية' };
  var cmp = q.compare && q.compare !== 'none' ? _aiCompareRange(r, q.compare) : null;
  var all = _aiReadOrders(ss);
  var rows = _aiMenuRows(ss);
  var priceOf = {}, catOf = {}, custName = {};
  rows.forEach(function(m) { priceOf[m.name] = m.price; catOf[m.name] = m.category; });
  var groupBy = q.group_by || 'none';
  var metric = q.metric || (groupBy === 'item' || groupBy === 'category' ? 'qty' : 'revenue');
  if (groupBy === 'customer') all.forEach(function(o) { if (o.customerPhone && o.customerName) custName[o.customerPhone] = o.customerName; });

  var itemNeedles = (q.items || []).map(_aiNorm).filter(String);
  var catNeedles = (q.categories || []).map(_aiNorm).filter(String);
  var lineLevel = groupBy === 'item' || groupBy === 'category' || itemNeedles.length > 0 || catNeedles.length > 0;

  function keep(o, range) {
    if (o.time < range.from || o.time >= range.to) return false;
    if (!q.include_cancelled && o.key === 'cancelled') return false;
    if (q.weekdays && q.weekdays.length && q.weekdays.indexOf(o.time.getDay()) === -1) return false;
    if (q.hour_from != null || q.hour_to != null) {
      var h = o.time.getHours();
      if (q.hour_from != null && h < q.hour_from) return false;
      if (q.hour_to != null && h > q.hour_to) return false;
    }
    if (q.tables && q.tables.length && q.tables.map(String).indexOf(o.table) === -1) return false;
    return true;
  }
  function lineMatches(l) {
    var cat = l.category || catOf[l.name] || '';
    if (itemNeedles.length && !itemNeedles.some(function(n) { return _aiNorm(l.name).indexOf(n) !== -1; })) return false;
    if (catNeedles.length && !catNeedles.some(function(n) { return _aiNorm(cat).indexOf(n) !== -1; })) return false;
    return true;
  }
  function keyOf(o, l) {
    switch (groupBy) {
      case 'day':      return _aiYmd(o.time);
      case 'weekday':  return String(o.time.getDay());
      case 'hour':     return _aiPad(o.time.getHours());
      case 'item':     return l.name;
      case 'category': return l.category || catOf[l.name] || 'غير معروف';
      case 'table':    return o.table;
      case 'status':   return o.key || 'other';
      case 'customer': return o.customerPhone;
      case 'source':   return o.source;
      default:         return 'all';
    }
  }
  function aggregate(range) {
    var groups = {}, totals = { orders: 0, revenue: 0, qty: 0 };
    all.forEach(function(o) {
      if (!keep(o, range)) return;
      if (groupBy === 'customer' && !o.customerPhone) return;
      if (lineLevel) {
        var matched = o.lines.filter(lineMatches);
        if (!matched.length) return;
        var seen = {};
        totals.orders++;
        matched.forEach(function(l) {
          var k = keyOf(o, l);
          var g = groups[k] || (groups[k] = { orders: 0, revenue: 0, qty: 0 });
          var rev = (priceOf[l.name] || 0) * l.qty;
          g.qty += l.qty; g.revenue += rev;
          totals.qty += l.qty; totals.revenue += rev;
          if (!seen[k]) { g.orders++; seen[k] = true; }
        });
      } else {
        var k2 = keyOf(o);
        var g2 = groups[k2] || (groups[k2] = { orders: 0, revenue: 0, qty: 0 });
        var q2 = o.lines.reduce(function(s, l) { return s + l.qty; }, 0);
        g2.orders++; g2.revenue += o.total; g2.qty += q2;
        totals.orders++; totals.revenue += o.total; totals.qty += q2;
      }
    });
    Object.keys(groups).forEach(function(k) { groups[k].avg = groups[k].orders ? Math.round(groups[k].revenue / groups[k].orders) : 0; });
    totals.avg = totals.orders ? Math.round(totals.revenue / totals.orders) : 0;
    totals.revenue = Math.round(totals.revenue);
    return { groups: groups, totals: totals };
  }

  var cur = aggregate(r);
  var prev = cmp ? aggregate(cmp) : null;

  if (groupBy === 'item' && q.include_unsold) {
    rows.forEach(function(m) {
      if (m.hidden || cur.groups[m.name]) return;
      if (itemNeedles.length && !itemNeedles.some(function(n) { return _aiNorm(m.name).indexOf(n) !== -1; })) return;
      if (catNeedles.length && !catNeedles.some(function(n) { return _aiNorm(m.category).indexOf(n) !== -1; })) return;
      cur.groups[m.name] = { orders: 0, revenue: 0, qty: 0, avg: 0 };
    });
  }

  var label = function(k) {
    if (groupBy === 'weekday') return AI_WEEKDAYS[Number(k)];
    if (groupBy === 'hour') return Number(k) + ':00';
    if (groupBy === 'status') return { new: 'جديد', preparing: 'بيتحضّر', ready: 'جاهز', delivered: 'اتسلّم', cancelled: 'ملغي' }[k] || k;
    if (groupBy === 'table') return 'طاولة ' + k;
    if (groupBy === 'customer') return custName[k] ? custName[k] + ' · ' + k : k;
    if (groupBy === 'source') return AI_SOURCES[k] || 'تاني';
    return k;
  };
  var out = Object.keys(cur.groups).map(function(k) {
    var g = cur.groups[k];
    var row = { key: k, label: label(k), value: Math.round(g[metric]), orders: g.orders, qty: g.qty, revenue: Math.round(g.revenue) };
    if (prev) row.compare = prev.groups[k] ? Math.round(prev.groups[k][metric]) : 0;
    return row;
  });
  var natural = groupBy === 'day' || groupBy === 'hour' || groupBy === 'weekday';
  var sort = q.sort || (natural ? 'natural' : 'desc');
  if (sort === 'natural') out.sort(function(a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
  else out.sort(function(a, b) { return sort === 'asc' ? a.value - b.value : b.value - a.value; });
  var limit = Math.max(1, Math.min(60, q.limit || (natural ? 60 : 12)));
  out = out.slice(0, limit);

  var filtersText = [];
  if (itemNeedles.length) filtersText.push('أصناف: ' + q.items.join('، '));
  if (catNeedles.length) filtersText.push('أقسام: ' + q.categories.join('، '));
  if (q.weekdays && q.weekdays.length) filtersText.push('أيام: ' + q.weekdays.map(function(d) { return AI_WEEKDAYS[d]; }).join('، '));
  if (q.hour_from != null || q.hour_to != null) filtersText.push('من ' + (q.hour_from != null ? q.hour_from : 0) + ' لـ ' + (q.hour_to != null ? q.hour_to : 23));
  if (q.tables && q.tables.length) filtersText.push('طاولات: ' + q.tables.join('، '));

  return {
    kind: 'analysis',
    period: r.label,
    from: _aiYmd(r.from),
    to: _aiYmd(_aiAddDays(r.to, -1)),
    compare_label: cmp ? cmp.label : null,
    group_by: groupBy, metric: metric, filters: filtersText,
    totals: cur.totals, compare_totals: prev ? prev.totals : null,
    rows: groupBy === 'none' ? [] : out,
    revenue_is_estimate: lineLevel,
    note: groupBy === 'customer' && !out.length ? 'مفيش ولا أوردر في الفترة دي متسجل عليه موبايل عميل. العملاء بيتسجلوا لما الكاشير يكتب الموبايل مع الأوردر.' : undefined,
  };
}

// كل أرقام قسم التقارير في طلب واحد
function _aiDashboard(ss, range) {
  var base = { period: range.period || 'last_7_days', from: range.from, to: range.to };
  var cmp = range.compare || 'previous_period';
  var a = function(extra) {
    var q = {}, k;
    for (k in base) q[k] = base[k];
    for (k in extra) q[k] = extra[k];
    return _aiAnalyze(ss, q);
  };
  var head = a({ group_by: 'none', compare: cmp });
  if (head.error) return head;
  return {
    success: true,
    period: head.period, from: head.from, to: head.to, compare_label: head.compare_label,
    totals: head.totals, compare_totals: head.compare_totals,
    byDay: a({ group_by: 'day', metric: 'revenue' }).rows,
    byWeekday: a({ group_by: 'weekday', metric: 'revenue' }).rows,
    byHour: a({ group_by: 'hour', metric: 'orders' }).rows,
    topItems: a({ group_by: 'item', metric: 'qty', limit: 10 }).rows,
    byCategory: a({ group_by: 'category', metric: 'revenue', limit: 12 }).rows,
    unsold: a({ group_by: 'item', metric: 'qty', include_unsold: true, sort: 'asc', limit: 60 }).rows
      .filter(function(x) { return x.value === 0; }).map(function(x) { return x.label; }),
  };
}

// ───────────────────────── اللوحة اللايف ─────────────────────────
function _aiLive(ss, role) {
  _aiMaybeSyncCustomers(ss);
  var cache = CacheService.getScriptCache();
  var ck = 'ai_live_' + role;
  var hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  var out = _aiBuildLive(ss, role);
  try { cache.put(ck, JSON.stringify(out), AI.LIVE_CACHE_SEC); } catch (e) { /* كبير */ }
  return out;
}

// شيت العملاء مش لازم يتحدث مع كل أوردر (الأرقام بتتحسب من الطلبات نفسها)،
// فبيتحدث هنا في الخلفية مع تحديث اللايف، مرة كل دقيقتين بالكتير ولو فيه تغيير بس
function _aiMaybeSyncCustomers(ss) {
  var cache = CacheService.getScriptCache();
  if (!cache.get('ai_csync') || cache.get('ai_csync_at')) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(500)) return;
  try {
    cache.put('ai_csync_at', '1', AI.CUSTOMER_SYNC_SEC);
    _aiSyncCustomers(ss);
    cache.remove('ai_csync');
  } catch (e) {
    console.warn('customers sync: ' + e.message);
  } finally {
    lock.releaseLock();
  }
}

// للتشغيل اليدوي من المحرر لو عايز تحدّث شيت العملاء دلوقتي
function syncCustomersNow() {
  var n = _aiSyncCustomers(SpreadsheetApp.getActiveSpreadsheet());
  CacheService.getScriptCache().remove('ai_csync');
  Logger.log('شيت العملاء اتحدث: ' + n + ' عميل');
}

function _aiBuildLive(ss, role) {
  var now = new Date();
  var recent = _aiReadOrders(ss, AI.LIVE_SCAN_ROWS);
  var r = _aiRange({ period: 'today' });
  var today = recent.filter(function(o) { return o.time >= r.from && o.time < r.to; });
  var valid = today.filter(function(o) { return o.key !== 'cancelled'; });
  var revenue = valid.reduce(function(s, o) { return s + o.total; }, 0);

  var active = recent.filter(function(o) { return AI_ACTIVE_KEYS.indexOf(o.key) !== -1; }).map(_aiOrderPublic);
  var late = active.filter(function(o) { return o.status !== 'ready' && o.minutes >= AI.LATE_MINUTES; });
  var owner = role === 'owner';

  return {
    success: true,
    role: role,
    updatedAt: _aiPad(now.getHours()) + ':' + _aiPad(now.getMinutes()) + ':' + _aiPad(now.getSeconds()),
    kpis: {
      revenue: owner ? revenue : null,
      orders: valid.length,
      avg: owner && valid.length ? Math.round(revenue / valid.length) : null,
      active: active.length,
      cancelled: today.length - valid.length,
    },
    active: active,
    alerts: late.map(function(o) { return { type: 'late', orderId: o.id, table: o.table, minutes: o.minutes }; }),
  };
}

// ───────────────────────── العملاء ─────────────────────────
// الموبايل هو مفتاح العميل. الأرقام العربي بتتحول، و +20 بتبقى 0
function _aiPhone(v) {
  var s = String(v == null ? '' : v)
    .replace(/[٠-٩]/g, function(d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); })
    .replace(/[۰-۹]/g, function(d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
    .replace(/\D/g, '');
  if (s.indexOf('0020') === 0) s = '0' + s.slice(4);
  else if (s.indexOf('20') === 0 && s.length === 12) s = '0' + s.slice(2);
  if (s.length === 10 && s.charAt(0) === '1') s = '0' + s;
  return s.length >= 7 ? s.slice(0, 15) : '';
}

function _aiCleanCustomer(c) {
  c = c || {};
  var name = String(c.name || '').trim().slice(0, 60);
  var raw = String(c.phone || '').trim();
  var phone = _aiPhone(raw);
  if (raw && !phone) return { error: 'رقم الموبايل مش مظبوط.' };
  if (phone && /^01/.test(phone) && phone.length !== 11) return { error: 'رقم الموبايل لازم يبقى 11 رقم.' };
  return { name: name, phone: phone };
}

// عمودين للعميل في شيت الطلبات (I و J)، بيتضافوا لوحدهم أول مرة
function _aiEnsureOrderCols(sh) {
  var cache = CacheService.getScriptCache();
  if (cache.get('ai_ordcols')) return;
  var h = sh.getRange(3, 9, 1, 3).getValues()[0];
  if (!h[0] || !h[1] || !h[2]) {
    sh.getRange(3, 9, 1, 3).setValues([['اسم العميل', 'موبايل العميل', 'المصدر']]);
    try {
      sh.getRange(3, 8).copyFormatToRange(sh, 9, 11, 3, 3);
      sh.setColumnWidth(9, 140);
      sh.setColumnWidth(10, 130);
      sh.setColumnWidth(11, 100);
    } catch (e) { console.warn(e); }
  }
  try { sh.getRange('J4:J').setNumberFormat('@'); } catch (e) { console.warn(e); }
  cache.put('ai_ordcols', '1', 21600);
}

// كل العملاء محسوبين من الطلبات نفسها، فالأرقام دايماً مظبوطة حتى لو أوردر اتعدّل أو اتلغى
function _aiCustomerStats(ss) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('ai_cstats');
  if (hit) { try { return JSON.parse(hit); } catch (e) { /* هنحسب تاني */ } }
  var map = {};
  _aiReadOrders(ss).forEach(function(o) {
    if (!o.customerPhone) return;
    var c = map[o.customerPhone] || (map[o.customerPhone] = { phone: o.customerPhone, name: '', orders: 0, total: 0, first: 0, last: 0, items: {}, cancelled: 0, lastOrderId: null });
    if (o.customerName) c.name = o.customerName;
    if (o.key === 'cancelled') { c.cancelled++; return; }
    var t = o.time.getTime();
    c.orders++;
    c.total += o.total;
    if (!c.first || t < c.first) c.first = t;
    if (t >= c.last) { c.last = t; c.lastOrderId = o.id; }
    o.lines.forEach(function(l) { c.items[l.name] = (c.items[l.name] || 0) + l.qty; });
  });
  var list = Object.keys(map).map(function(k) {
    var c = map[k];
    var fav = Object.keys(c.items).sort(function(a, b) { return c.items[b] - c.items[a]; })[0] || '';
    return {
      phone: c.phone, name: c.name, orders: c.orders, total: Math.round(c.total),
      avg: c.orders ? Math.round(c.total / c.orders) : 0, first: c.first, last: c.last,
      favorite: fav, lastOrderId: c.lastOrderId, cancelled: c.cancelled,
    };
  });
  try { cache.put('ai_cstats', JSON.stringify(list), 120); } catch (e) { /* أكبر من حد الكاش */ }
  return list;
}

function _aiCustomersSheet(ss) {
  var sh = ss.getSheetByName(AI.CUSTOMERS_SHEET);
  if (sh) return sh;
  sh = ss.insertSheet(AI.CUSTOMERS_SHEET);
  var C = typeof CLR === 'object' ? CLR : {};
  try {
    sh.getRange('A1:I1').merge()
      .setValue('👥   العملاء  —  بيتحدث لوحده من الطلبات اللي فيها رقم موبايل')
      .setBackground(C.DARK || '#0F0F0F').setFontColor(C.BRAND || '#F5890A').setFontWeight('bold').setFontSize(14)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    sh.setRowHeight(1, 50);
    sh.getRange('A2:I2').merge()
      .setValue('الأرقام بتتحسب تلقائي من شيت الطلبات. عمود «ملاحظات» بس هو اللي تقدر تكتب فيه.')
      .setBackground(C.SLATE || '#1E293B').setFontColor('#94A3B8').setFontSize(9).setFontWeight('bold')
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    sh.getRange(3, 1, 1, 9)
      .setValues([['الموبايل', 'الاسم', 'عدد الطلبات', 'إجمالي الصرف', 'متوسط الطلب', 'أول طلب', 'آخر طلب', 'الصنف المفضل', 'ملاحظات']])
      .setBackground(C.BRAND || '#F5890A').setFontColor('#000').setFontWeight('bold').setFontSize(10)
      .setHorizontalAlignment('center').setVerticalAlignment('middle');
    sh.setRowHeight(3, 36);
    sh.getRange('A1:I2000').setFontFamily('Cairo');
    sh.getRange('A4:I2000').setHorizontalAlignment('center').setVerticalAlignment('middle');
    sh.getRange('A4:A2000').setNumberFormat('@');
    sh.getRange('D4:E2000').setNumberFormat('"ج.م " #,##0');
    sh.getRange('F4:G2000').setNumberFormat('dd/MM/yyyy  HH:mm');
    [130, 150, 95, 120, 110, 140, 140, 170, 260].forEach(function(w, i) { sh.setColumnWidth(i + 1, w); });
    sh.setFrozenRows(3);
  } catch (e) { console.warn(e); }
  return sh;
}

function _aiCustomerNotes(ss, sh) {
  sh = sh || ss.getSheetByName(AI.CUSTOMERS_SHEET);
  var out = {};
  if (!sh || sh.getLastRow() < 4) return out;
  sh.getRange(4, 1, sh.getLastRow() - 3, 9).getValues().forEach(function(r) {
    var ph = _aiPhone(r[0]);
    if (ph && String(r[8] || '').trim()) out[ph] = String(r[8]).trim();
  });
  return out;
}

// بيعيد كتابة شيت العملاء من الطلبات، ومحافظ على الملاحظات
function _aiSyncCustomers(ss) {
  CacheService.getScriptCache().remove('ai_cstats');
  var sh = _aiCustomersSheet(ss);
  var notes = _aiCustomerNotes(ss, sh);
  var list = _aiCustomerStats(ss).slice().sort(function(a, b) { return (b.last || 0) - (a.last || 0); });
  var rows = list.map(function(c) {
    return [c.phone, c.name, c.orders, c.total, c.avg, c.first ? new Date(c.first) : '', c.last ? new Date(c.last) : '', c.favorite, notes[c.phone] || ''];
  });
  var last = sh.getLastRow();
  if (last >= 4) sh.getRange(4, 1, last - 3, 9).clearContent();
  if (rows.length) sh.getRange(4, 1, rows.length, 9).setValues(rows);
  return rows.length;
}

function _aiCustomerPublic(c, role, notes) {
  var out = {
    phone: c.phone, name: c.name, orders: c.orders, favorite: c.favorite, cancelled: c.cancelled,
    first: c.first ? _aiYmd(new Date(c.first)) : '',
    last: c.last ? _aiStamp(new Date(c.last)) : '',
    daysAgo: c.last ? Math.floor((Date.now() - c.last) / 86400000) : null,
    notes: notes || '',
  };
  if (role === 'owner') { out.total = c.total; out.avg = c.avg; }
  return out;
}

function _aiCustomerLookup(ss, phone, role) {
  var ph = _aiPhone(phone);
  if (!ph) return { error: 'اكتب رقم موبايل صحيح.' };
  var c = _aiCustomerStats(ss).filter(function(x) { return x.phone === ph; })[0];
  if (!c) return { success: true, found: false, phone: ph };
  var orders = _aiReadOrders(ss).filter(function(o) { return o.customerPhone === ph; }).reverse().slice(0, 8).map(_aiOrderPublic);
  return { success: true, found: true, customer: _aiCustomerPublic(c, role, _aiCustomerNotes(ss)[ph]), orders: orders };
}

// filters: { q, sort: recent | orders | spent, limit, offset }
function _aiCustomersList(ss, f, role) {
  var notes = _aiCustomerNotes(ss);
  var list = _aiCustomerStats(ss).slice();
  if (f.q) {
    var q = _aiNorm(f.q), digits = _aiPhone(f.q) || String(f.q).replace(/\D/g, '');
    list = list.filter(function(c) {
      return (digits && c.phone.indexOf(digits) !== -1) || (q && _aiNorm(c.name).indexOf(q) !== -1);
    });
  }
  var sort = f.sort === 'spent' && role !== 'owner' ? 'orders' : (f.sort || 'recent');
  list.sort(function(a, b) {
    if (sort === 'orders') return b.orders - a.orders || b.last - a.last;
    if (sort === 'spent') return b.total - a.total;
    return (b.last || 0) - (a.last || 0);
  });
  var offset = Math.max(0, Number(f.offset) || 0);
  var limit = Math.max(1, Math.min(200, Number(f.limit) || 60));
  var weekAgo = Date.now() - 7 * 86400000;
  return {
    success: true, total: list.length,
    summary: {
      customers: list.length,
      returning: list.filter(function(c) { return c.orders > 1; }).length,
      newThisWeek: list.filter(function(c) { return c.first >= weekAgo; }).length,
    },
    customers: list.slice(offset, offset + limit).map(function(c) { return _aiCustomerPublic(c, role, notes[c.phone]); }),
  };
}

function _aiCustomerNote(ss, phone, note) {
  var ph = _aiPhone(phone);
  if (!ph) return { error: 'رقم الموبايل مش مظبوط.' };
  var sh = _aiCustomersSheet(ss);
  var find = function() {
    if (sh.getLastRow() < 4) return -1;
    var col = sh.getRange(4, 1, sh.getLastRow() - 3, 1).getValues();
    for (var i = 0; i < col.length; i++) if (_aiPhone(col[i][0]) === ph) return i + 4;
    return -1;
  };
  var row = find();
  if (row === -1) { _aiSyncCustomers(ss); row = find(); }
  if (row === -1) return { error: 'العميل ده ملوش أوردرات لسه.' };
  sh.getRange(row, 9).setValue(String(note || '').trim().slice(0, 300));
  return { success: true, phone: ph, notes: String(note || '').trim().slice(0, 300) };
}

function _aiFindCustomerTool(ctx, args) {
  var out;
  if (args.phone) out = _aiCustomerLookup(ctx.ss, args.phone, ctx.role);
  else if (args.name) {
    var res = _aiCustomersList(ctx.ss, { q: args.name, limit: 5 }, ctx.role);
    if (res.total === 1) out = _aiCustomerLookup(ctx.ss, res.customers[0].phone, ctx.role);
    else return { found: res.total > 0, matches: res.customers.map(function(c) { return c.name + ' · ' + c.phone; }) };
  } else return { error: 'محتاج رقم موبايل أو اسم' };
  if (out.error || !out.found) return out;
  return {
    found: true, customer: out.customer,
    recent_orders: out.orders.slice(0, 5).map(function(o) {
      return { id: o.id, time: o.time, status: o.status, items: o.lines.map(function(l) { return { name: l.name, size: l.size, qty: l.qty }; }) };
    }),
  };
}

// ───────────────────────── ملخص اليوم ─────────────────────────
function _aiBrief(ss, day, fresh) {
  var period = day === 'today' ? 'today' : 'yesterday';
  var r = _aiRange({ period: period });
  var dateKey = _aiYmd(r.from);
  var cache = CacheService.getScriptCache();
  var ck = 'ai_brief_' + dateKey;
  if (!fresh && period === 'yesterday') {
    var hit = cache.get(ck);
    if (hit) return JSON.parse(hit);
  }
  var head = _aiAnalyze(ss, { period: period, compare: 'same_period_last_week' });
  var hours = _aiAnalyze(ss, { period: period, group_by: 'hour', metric: 'orders' }).rows;
  var peak = hours.slice().sort(function(a, b) { return b.value - a.value; })[0];
  var cancelled = _aiAnalyze(ss, { period: period, group_by: 'status', metric: 'orders', include_cancelled: true }).rows
    .filter(function(x) { return x.key === 'cancelled'; })[0];
  var from = r.from.getTime(), to = r.to.getTime();
  var unsold = _aiAnalyze(ss, { period: 'last_7_days', group_by: 'item', metric: 'qty', include_unsold: true, sort: 'asc', limit: 60 }).rows
    .filter(function(x) { return x.value === 0; }).map(function(x) { return x.label; });

  var brief = {
    success: true, kind: 'brief', day: period, date: dateKey,
    label: (period === 'today' ? 'النهارده' : 'امبارح') + ' · ' + AI_WEEKDAYS[r.from.getDay()],
    totals: head.totals, compare: head.compare_totals, compare_label: head.compare_label,
    topItems: _aiAnalyze(ss, { period: period, group_by: 'item', metric: 'qty', limit: 5 }).rows,
    peakHour: peak && peak.value ? { hour: Number(peak.key), orders: peak.value } : null,
    cancelled: cancelled ? cancelled.value : 0,
    newCustomers: _aiCustomerStats(ss).filter(function(c) { return c.first >= from && c.first < to; }).length,
    unsold7: unsold.slice(0, 8), unsold7Count: unsold.length,
    insight: '',
  };
  brief.insight = _aiBriefInsight(brief);
  if (period === 'yesterday' && brief.insight) cache.put(ck, JSON.stringify(brief), 21600);
  return brief;
}

// الـ AI بيكتب جملتين بس من الأرقام الجاهزة، ومش بيحسب حاجة بنفسه
function _aiBriefInsight(b) {
  var key = _aiProp('GEMINI_API_KEY');
  if (!key || !b.totals.orders) return '';
  var data = {
    اليوم: b.label, الإيراد: b.totals.revenue, الطلبات: b.totals.orders, المتوسط: b.totals.avg,
    نفس_اليوم_الأسبوع_اللي_فات: b.compare ? { الإيراد: b.compare.revenue, الطلبات: b.compare.orders, المتوسط: b.compare.avg } : null,
    أكتر_الأصناف: b.topItems.map(function(x) { return x.label + ': ' + x.value; }),
    ساعة_الذروة: b.peakHour, الملغي: b.cancelled, عملاء_جداد: b.newCustomers,
    أصناف_متباعتش_آخر_7_أيام: b.unsold7Count,
  };
  var res = _aiCallGemini(key, {
    contents: [{ role: 'user', parts: [{ text:
      'إنت محلل لمطعم «بصلة مصر». دي أرقام يوم واحد. اكتب لصاحب المطعم بالعامية المصرية جملتين أو تلاتة بس: ' +
      'أهم ملاحظة (مع رقمها)، وبعدها اقتراح عملي واحد للنهارده. متكتبش عناوين ولا نقط، ومتألفش أي رقم مش موجود هنا.\n' +
      JSON.stringify(data) }] }],
    generationConfig: { temperature: 0.4 },
  });
  if (res.error) return '';
  return (res.content.parts || []).map(function(p) { return p.text || ''; }).join('').trim().slice(0, 600);
}

// للتشغيل اليومي: setupDailyBrief بيعمل trigger يبعت ملخص امبارح على الإيميل
function sendDailyBrief() {
  _AI_MEMO = {};
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var b = _aiBrief(ss, 'yesterday', true);
  var to = _aiProp('BRIEF_EMAIL') || Session.getEffectiveUser().getEmail();
  if (!to) return;
  MailApp.sendEmail({
    to: to,
    subject: '🧅 ملخص ' + b.label + ' — ' + Math.round(b.totals.revenue).toLocaleString('en-US') + ' ج.م',
    htmlBody: _aiBriefHtml(b),
    name: 'بصلة مصر',
  });
}

function setupDailyBrief() {
  stopDailyBrief();
  ScriptApp.newTrigger('sendDailyBrief').timeBased().everyDays(1).atHour(AI.BRIEF_HOUR).create();
  Logger.log('تمام، ملخص امبارح هيوصلك كل يوم الساعة ' + AI.BRIEF_HOUR + ' الصبح.');
}

function stopDailyBrief() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'sendDailyBrief') ScriptApp.deleteTrigger(t);
  });
}

function _aiBriefHtml(b) {
  var m = function(n) { return Math.round(n || 0).toLocaleString('en-US') + ' ج.م'; };
  var d = function(cur, prev) {
    if (!prev) return '';
    var p = Math.round(((cur - prev) / prev) * 100);
    return ' <span style="color:' + (p >= 0 ? '#16a34a' : '#dc2626') + ';font-size:13px">(' + (p >= 0 ? '+' : '') + p + '%)</span>';
  };
  var t = b.totals, c = b.compare || {};
  var cell = function(label, value) {
    return '<td style="padding:12px;border:1px solid #eee;border-radius:10px;text-align:center"><div style="color:#888;font-size:12px">' + label + '</div><div style="font-size:20px;font-weight:800">' + value + '</div></td>';
  };
  return '<div dir="rtl" style="font-family:Cairo,Tahoma,sans-serif;max-width:560px;margin:auto;color:#1c1712">' +
    '<h2 style="margin:0 0 4px">🧅 ملخص ' + b.label + '</h2><div style="color:#888;margin-bottom:14px">' + b.date + ' · مقارنة بنفس اليوم الأسبوع اللي فات</div>' +
    '<table style="width:100%;border-collapse:separate;border-spacing:6px"><tr>' +
    cell('الإيراد', m(t.revenue) + d(t.revenue, c.revenue)) + cell('الطلبات', t.orders + d(t.orders, c.orders)) + cell('المتوسط', m(t.avg) + d(t.avg, c.avg)) +
    '</tr></table>' +
    (b.insight ? '<p style="background:#fff7ed;border-right:4px solid #f5890a;padding:12px 14px;border-radius:8px;line-height:1.9">' + b.insight.replace(/\*\*/g, '') + '</p>' : '') +
    '<p><b>أكتر الأصناف:</b> ' + (b.topItems.map(function(x) { return x.label + ' (' + x.value + ')'; }).join('، ') || '—') + '</p>' +
    (b.peakHour ? '<p><b>ساعة الذروة:</b> ' + b.peakHour.hour + ':00 (' + b.peakHour.orders + ' أوردر)</p>' : '') +
    '<p><b>ملغي:</b> ' + b.cancelled + ' · <b>عملاء جداد:</b> ' + b.newCustomers + '</p>' +
    (b.unsold7Count ? '<p style="color:#888"><b>متباعوش خالص آخر 7 أيام:</b> ' + b.unsold7.join('، ') + (b.unsold7Count > b.unsold7.length ? '…' : '') + '</p>' : '') +
    '</div>';
}

// ───────────────────────── رفع صور المنيو ─────────────────────────
function _aiImageFolder() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('AI_IMG_FOLDER');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* الفولدر اتمسح */ } }
  var f = DriveApp.createFolder(AI.IMG_FOLDER_NAME);
  props.setProperty('AI_IMG_FOLDER', f.getId());
  return f;
}

function _aiUploadImage(img) {
  var data = String(img.data || '');
  if (!data) return { error: 'مفيش صورة.' };
  if (data.length > AI.MAX_IMAGE_B64) return { error: 'الصورة كبيرة. جرّب صورة أصغر.' };
  var mime = String(img.mimeType || '').toLowerCase();
  var ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[mime];
  if (!ext) return { error: 'نوع الصورة مش مدعوم. استخدم JPG أو PNG.' };
  var name = String(img.name || 'صنف').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 60) + ' ' +
    Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss') + ext;
  var file = _aiImageFolder().createFile(Utilities.newBlob(Utilities.base64Decode(data), mime, name));
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    return { error: 'الصورة اترفعت على Drive بس مش قادر أخليها ظاهرة للناس: ' + e.message };
  }
  return { success: true, url: 'https://lh3.googleusercontent.com/d/' + file.getId() + '=w1000', fileId: file.getId() };
}

// ───────────────────────── تعديلات إيد في الشيت ─────────────────────────
// لو حد عدّل المنيو أو الطلبات من الشيت نفسه، الكاش بيتمسح عشان اللوحة والمنيو يشوفوا التغيير على طول
function onEdit(e) {
  try {
    var name = e && e.range ? e.range.getSheet().getName() : '';
    var cache = CacheService.getScriptCache();
    if (name === SH.MENU) cache.removeAll(['ai_menu', 'ai_popular', 'menu_json']);
    else if (name === SH.ORDERS) {
      cache.removeAll(['ai_live_owner', 'ai_live_cashier', 'ai_cstats']);
      cache.put('ai_csync', '1', 21600);
    }
  } catch (err) { /* simple trigger: مفيش حاجة نعملها */ }
}

// ───────────────────────── أوردرات منيو الزبون (QR) ─────────────────────────
// السعر بيتحسب هنا من شيت المنيو (مش من موبايل الزبون)، والرقم بيتاخد جوه قفل عشان ميتكررش
function _aiSubmitCustomerOrder(ss, payload) {
  _AI_MEMO = {};
  var reqLines = (payload.items || []).slice(0, 40).map(function(it) {
    var parsed = _aiParseItems((Math.max(1, Math.min(50, parseInt(it.qty, 10) || 1))) + '× ' + String(it.name || '').slice(0, 200))[0] || {};
    return {
      name: parsed.name || String(it.name || ''), size: it.variant != null ? String(it.variant) : (parsed.size || ''),
      qty: parsed.qty || 1, extra: parsed.extra || '', clientPrice: Math.max(0, Number(it.price) || 0),
    };
  }).filter(function(l) { return l.name; });
  if (!reqLines.length) return { error: 'السلة فاضية.' };
  var table = String(payload.table || '').trim().slice(0, 20) || '1';

  // حماية بسيطة من الإزعاج: نفس الطاولة متقدرش تبعت أكتر من 6 أوردرات في 10 دقايق
  var cache = CacheService.getScriptCache();
  var rk = 'ai_qr_' + _aiNorm(table);
  var sent = Number(cache.get(rk) || 0);
  if (sent >= AI.QR_MAX_PER_TABLE) return { error: 'اتبعت طلبات كتير من الطاولة دي. لو محتاج حاجة كلّم الكاشير.' };

  return _aiLocked(function() {
    var sh = ss.getSheetByName(SH.ORDERS);
    if (!sh) return { error: 'Orders sheet not found. Run setupDatabase() first.' };
    _aiEnsureOrderCols(sh);
    var menu = _aiMenu(ss);
    var missing = [];
    // كل سطر بيتسعّر من المنيو. لو صنف مش موجود (اتشال أو اتغير اسمه) بيتسجل بسعر الزبون وعليه علامة للمراجعة
    var lines = reqLines.map(function(l) {
      var r = _aiPriceLine(menu, l);
      if (r.line) { r.line.extra = l.extra.slice(0, 120); return r.line; }
      missing.push(l.name);
      return { name: l.name, size: l.size, qty: l.qty, category: '', extra: l.extra.slice(0, 120), total: l.clientPrice * l.qty };
    });
    var total = Math.round(lines.reduce(function(s, l) { return s + l.total; }, 0));
    var internal = missing.length ? '⚠️ راجع السعر: ' + missing.join('، ') : '';
    var id = _aiNextOrderId(sh);
    sh.appendRow([id, new Date(), table, _aiItemsString(lines), String(payload.note || '').trim().slice(0, 300), total, AI_STATUS.new, internal, '', '', AI_SOURCES.qr]);
    sh.setRowHeight(sh.getLastRow(), 34);
    cache.put(rk, String(sent + 1), AI.QR_WINDOW_SEC);
    _aiDirty();
    return { success: true, orderId: id, total: total };
  });
}
