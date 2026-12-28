/* ============ Notícias ao Vivo (Render Direto + SSE), Drivers & Brief 08h30 ============ */
const NEWS_API_BASE = 'https://radar-noticias-f5sv.onrender.com'.replace(/\/+$/, '');

const NEWS_FLAGS_SVG = {
  '🇧🇷': '<svg class="news-flag-svg" viewBox="0 0 20 14" aria-label="Brasil"><rect width="20" height="14" fill="#009c3b"/><polygon points="10,1.6 18.2,7 10,12.4 1.8,7" fill="#ffdf00"/><circle cx="10" cy="7" r="3.1" fill="#002776"/><path d="M7.1,6.3 Q10,5.2 12.9,7.3" fill="none" stroke="#fff" stroke-width="0.7"/></svg>',
  '🇺🇸': '<svg class="news-flag-svg" viewBox="0 0 20 14" aria-label="EUA"><rect width="20" height="14" fill="#b22234"/><rect y="2" width="20" height="1.6" fill="#fff"/><rect y="5.2" width="20" height="1.6" fill="#fff"/><rect y="8.4" width="20" height="1.6" fill="#fff"/><rect y="11.6" width="20" height="1.6" fill="#fff"/><rect width="8.6" height="7.6" fill="#3c3b6e"/></svg>',
  '🇨🇳': '<svg class="news-flag-svg" viewBox="0 0 20 14" aria-label="China"><rect width="20" height="14" fill="#de2910"/><circle cx="4.6" cy="4.4" r="1.9" fill="#ffde00"/><circle cx="8.2" cy="2.3" r="0.6" fill="#ffde00"/><circle cx="9.2" cy="4.1" r="0.6" fill="#ffde00"/><circle cx="9.1" cy="6.1" r="0.6" fill="#ffde00"/><circle cx="7.9" cy="7.5" r="0.6" fill="#ffde00"/></svg>',
  '🇪🇺': '<svg class="news-flag-svg" viewBox="0 0 20 14" aria-label="Europa"><rect width="20" height="14" fill="#003399"/><circle cx="10" cy="7" r="4.2" fill="none" stroke="#ffcc00" stroke-width="1.15" stroke-dasharray="1 1.2"/></svg>',
  '🇬🇧': '<svg class="news-flag-svg" viewBox="0 0 20 14" aria-hidden="true"><rect width="20" height="14" fill="#012169"/><path d="M0,0 L20,14 M20,0 L0,14" stroke="#fff" stroke-width="2.6"/><path d="M0,0 L20,14 M20,0 L0,14" stroke="#c8102e" stroke-width="1.2"/><path d="M10,0 V14 M0,7 H20" stroke="#fff" stroke-width="4"/><path d="M10,0 V14 M0,7 H20" stroke="#c8102e" stroke-width="2.2"/></svg>',
  '🇯🇵': '<svg class="news-flag-svg" viewBox="0 0 20 14" aria-label="Japão"><rect width="20" height="14" fill="#ffffff"/><circle cx="10" cy="7" r="4" fill="#bc002d"/></svg>'
};
function _newsFlag(ico) {
  return NEWS_FLAGS_SVG[ico] || esc(ico || '🌎');
}
const NEWS_THEME_META = {
  FLASH_MERCADO:     { nome: 'Flashes de Mercado',   cor: '#f59e0b', icone: '⚡' },
  GUERRA:            { nome: 'Guerra / Geopolítica', cor: '#ef4444', icone: '⚔️' },
  FISCAL_BR:         { nome: 'Risco Fiscal BR',      cor: '#f97316', icone: '🏛️' },
  INFLACAO_BR:       { nome: 'Inflação Brasil',      cor: '#eab308', icone: '🇧🇷' },
  INFLACAO_EUA:      { nome: 'Inflação EUA',         cor: '#f59e0b', icone: '🇺🇸' },
  JUROS_BR:          { nome: 'Juros / Copom BR',     cor: '#15803d', icone: '🏦' },
  JUROS_EUA:         { nome: 'Juros / Fed EUA',      cor: '#2563eb', icone: '🏦' },
  ATIVIDADE_EUA:     { nome: 'Emprego & PIB EUA',    cor: '#0891b2', icone: '📊' },
  TARIFAS:           { nome: 'Tarifas & Comércio',   cor: '#7c3aed', icone: '🚢' },
  COMMODITIES:       { nome: 'Commodities & Energia', cor: '#db2777', icone: '🛢️' },
  CHINA:             { nome: 'China & Ásia',          cor: '#e11d48', icone: '🇨🇳' },
  CHINA_COMMODITIES: { nome: 'Commodities & Energia', cor: '#db2777', icone: '🛢️' },
  CAMBIO_FX:         { nome: 'Dólar & Câmbio',       cor: '#0f766e', icone: '💵' },
  POLITICA_BR:       { nome: 'Política & Brasília',  cor: '#64748b', icone: '⚖️' },
  EUROPA_BCE:        { nome: 'Europa / BCE',         cor: '#4f46e5', icone: '🇪🇺' },
  CRIPTO:            { nome: 'Cripto',               cor: '#ca8a04', icone: '₿' },
  MACRO_GERAL:       { nome: 'Macro Geral',          cor: '#64748b', icone: '🌎' }
};

const NEWS_OFFICIAL_BR_RX = /\b(banco central|bcb|ibge|fazenda|tesouro|receita federal|planalto|mdic|conab|anp|aneel|c[aâ]mara|senado|ag[eê]ncia brasil|cvm)\b/i;
const NEWS_STOPWORDS = new Set([
  'para','como','sobre','mais','pelo','pela','apos','entre','contra','pode','deve','esta','isso',
  'esse','essa','hoje','ontem','semana','anos','brasil','mercado','mercados','noticias','afirma','enquanto','diante','antes','ainda','mesmo','segue','opera','busca','mantem','recua','sobe','avanca','podem','devem',
  'segundo','alta','queda','abre','fecha','milhoes','bilhoes','banco','central','federal',
  'economia','economico','governo','presidente','dizem','nesta','desta','neste','deste','tambem'
]);

const NEWS_PREFS_KEY = 'vm_news_prefs_v2';
const NEWS_FAVS_KEY = 'vm_news_favs_v1';

function _loadNewsJson(k, def) {
  try { const raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : def; } catch { return def; }
}
function _saveNewsJson(k, val) {
  try { localStorage.setItem(k, JSON.stringify(val)); } catch {}
}

let NEWS_PREFS = Object.assign({
  zoom: 0,
  compact: false,
  barCollapsed: false,
  exactMatch: true,
  soundTone: 'alerta',
  soundVol: 0.09,
  voiceName: '',
  voiceRate: 1.10,
  voiceLevel: 'ALTO',
  readerStyle: 'padrao',
  readerSize: 15,
  readerBold: false,
  markers: [],
  blocks: []
}, _loadNewsJson(NEWS_PREFS_KEY, {}));

let NEWS_FAVS = _loadNewsJson(NEWS_FAVS_KEY, {});

let NEWS_ITEMS = [], NEWS_HIST_ITEMS = null, NEWS_BRIEF = null, NEWS_RISK = null, NEWS_SSE = null;
let NEWS_RT_STARTED = false, NEWS_UI_BOUND = false;
let NEWS_WINDOW_HOURS = 24, NEWS_QUICK_FILTER = 'ALL', NEWS_ACTIVE_THEME = null;
let NEWS_SEARCH_TAGS = [];
let NEWS_HIST_MODE = 'LIVE', NEWS_HIST_LABEL = '';
let NEWS_PENDING_NEW = [];
let NEWS_EXPANDED_VERS = new Set();
let NEWS_RENDER_MAP = new Map();
let NEWS_READER_ITEM = null;
let NEWS_SOUND_ON = false, NEWS_VOICE_ON = false, NEWS_BRIEF_COLLAPSED = false;
let NEWS_SPEECH_QUEUE = [], NEWS_SPEECH_BUSY = false;

function _saveNewsPrefs() { _saveNewsJson(NEWS_PREFS_KEY, NEWS_PREFS); }
function _saveNewsFavs() { _saveNewsJson(NEWS_FAVS_KEY, NEWS_FAVS); }

function _normAscii(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function _escapeRx(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function _isFlashItem(n) {
  return Boolean(n && (n.fonte === 'Flash Mercado' || (n.temas || []).includes('FLASH_MERCADO')));
}
function _isOfficialBrItem(n) {
  if (!n) return false;
  return NEWS_OFFICIAL_BR_RX.test(n.fonte || '') || /:\s*(IBGE|BCB|Fazenda|Tesouro|Receita|Planalto|MDIC|Conab|ANP|Aneel|C[aâ]mara|Senado)\b/i.test(n.titulo || '');
}
function _newsChave(n) {
  if (!n) return '';
  return n.link || `id:${n.id}`;
}
function _isFavItem(n) {
  return Boolean(NEWS_FAVS[_newsChave(n)]);
}
function _matchTerm(hayNorm, termRaw, exact) {
  const t = _normAscii(termRaw).trim();
  if (!t) return true;
  if (!exact) return hayNorm.includes(t);
  try {
    return new RegExp(`(^|[^a-z0-9])${_escapeRx(t)}([^a-z0-9]|$)`).test(hayNorm);
  } catch {
    return hayNorm.includes(t);
  }
}
function _isBlockedItem(n) {
  const blocks = NEWS_PREFS.blocks || [];
  if (!blocks.length || !n) return false;
  const fonteNorm = _normAscii(n.fonte || '');
  const hayNorm = _normAscii(`${n.titulo || ''} ${n.resumo || ''}`);
  for (const raw of blocks) {
    const b = String(raw || '').trim();
    if (!b) continue;
    if (b.startsWith('$')) {
      const f = _normAscii(b.slice(1)).trim();
      if (f && fonteNorm.includes(f)) return true;
    } else {
      const w = _normAscii(b);
      if (w && hayNorm.includes(w)) return true;
    }
  }
  return false;
}
function _findMarkerMatch(n) {
  const markers = NEWS_PREFS.markers || [];
  if (!markers.length || !n) return null;
  const hayNorm = _normAscii(n.titulo || '');
  for (const mk of markers) {
    const words = Array.isArray(mk.words) ? mk.words : [];
    if (words.some(w => _matchTerm(hayNorm, w, true))) return mk;
  }
  return null;
}

function _newsBeep(urgente, force = false) {
  if (!NEWS_SOUND_ON && !force) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const vol = Number(NEWS_PREFS.soundVol) || 0.09;
    const tone = NEWS_PREFS.soundTone || 'alerta';
    const playTone = (freq, startOff, dur, type = 'sine') => {
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime + startOff);
      gain.gain.setValueAtTime(vol, ctx.currentTime + startOff);
      gain.gain.exponentialRampToValueAtTime(0.0008, ctx.currentTime + startOff + dur);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(ctx.currentTime + startOff);
      osc.stop(ctx.currentTime + startOff + dur + 0.02);
    };
    if (tone === 'sino') {
      playTone(urgente ? 1046 : 784, 0, 0.42, 'sine');
      playTone(urgente ? 1568 : 1175, 0.05, 0.35, 'triangle');
    } else if (tone === 'ding') {
      playTone(urgente ? 988 : 659, 0, 0.25, 'sine');
    } else if (tone === 'click') {
      playTone(urgente ? 1200 : 800, 0, 0.07, 'square');
    } else if (tone === 'duplo') {
      playTone(urgente ? 880 : 620, 0, 0.14, 'triangle');
      playTone(urgente ? 1100 : 780, 0.16, 0.18, 'triangle');
    } else {
      playTone(urgente ? 880 : 540, 0, urgente ? 0.32 : 0.16, urgente ? 'triangle' : 'sine');
    }
  } catch {}
}

function _newsSpeechShouldSpeak(item) {
  if (!item) return false;
  const lvl = NEWS_PREFS.voiceLevel || 'ALTO';
  if (lvl === 'ALL') return true;
  if (lvl === 'FLASH_ALTO') return _isFlashItem(item) || item.urgente || item.impacto === 'ALTO';
  return Boolean(item.urgente || item.impacto === 'ALTO');
}
function _pumpSpeechQueue() {
  if (NEWS_SPEECH_BUSY || !NEWS_SPEECH_QUEUE.length || !('speechSynthesis' in window)) return;
  const txt = NEWS_SPEECH_QUEUE.shift();
  NEWS_SPEECH_BUSY = true;
  try {
    const u = new SpeechSynthesisUtterance(txt);
    u.lang = 'pt-BR';
    u.rate = Number(NEWS_PREFS.voiceRate) || 1.10;
    const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
    if (NEWS_PREFS.voiceName) {
      const found = voices.find(v => v.name === NEWS_PREFS.voiceName);
      if (found) u.voice = found;
    } else {
      const pt = voices.find(v => /pt[-_]br/i.test(v.lang));
      if (pt) u.voice = pt;
    }
    u.onend = u.onerror = () => { NEWS_SPEECH_BUSY = false; setTimeout(_pumpSpeechQueue, 180); };
    window.speechSynthesis.speak(u);
  } catch {
    NEWS_SPEECH_BUSY = false;
  }
}
function _newsSpeak(item, force = false) {
  if ((!NEWS_VOICE_ON && !force) || !item || !('speechSynthesis' in window)) return;
  if (!force && !_newsSpeechShouldSpeak(item)) return;
  if (NEWS_SPEECH_QUEUE.length >= 4) NEWS_SPEECH_QUEUE.shift();
  const prefix = _isFlashItem(item) ? 'Flash de mercado. ' : (item.fonte ? `${item.fonte}. ` : '');
  NEWS_SPEECH_QUEUE.push(`${prefix}${item.titulo}`);
  _pumpSpeechQueue();
}

function _newsRelTime(iso) {
  const diff = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diff < 60) return 'agora';
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)}h`;
  return `há ${Math.floor(diff / 86400)}d`;
}
function _newsClockBrt(iso) {
  try { return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); }
  catch { return ''; }
}
function _newsDayKeyBrt(iso) {
  try {
    const d = new Date(iso);
    const parts = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'long' }).formatToParts(d);
    const get = t => (parts.find(p => p.type === t) || {}).value || '';
    const key = `${get('year')}-${get('month')}-${get('day')}`;
    const hojeKey = (() => {
      const hp = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
      const hg = t => (hp.find(p => p.type === t) || {}).value || '';
      return `${hg('year')}-${hg('month')}-${hg('day')}`;
    })();
    const prefix = key === hojeKey ? 'Hoje · ' : '';
    return { key, label: `${prefix}${get('day')}/${get('month')}/${get('year')} · ${get('weekday')}` };
  } catch {
    return { key: '', label: '' };
  }
}
function _fmtBriefInline(str) {
  return esc(str || '')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.+?)\*/g, '<i>$1</i>');
}

function _renderRiskBadge() {
  const el = $('#newsRiskBadge');
  if (!el) return;
  if (!NEWS_RISK || NEWS_RISK.score === null || NEWS_RISK.score === undefined) {
    el.hidden = true;
    return;
  }
  const sc = Number(NEWS_RISK.score);
  const cls = sc >= 58 ? 'r-hi' : (sc >= 32 ? 'r-mid' : 'r-low');
  el.className = `news-risk-pill ${cls}`;
  el.textContent = `Risco ${sc}/100 · ${NEWS_RISK.regime || ''}`;
  el.hidden = false;
}

function _isBlockedClickLink(u) {
  var low = String(u || '').toLowerCase();
  return !low || low.indexOf('reporterpb.com.br') !== -1 || low.indexOf('t.me/') !== -1 || low.indexOf('telegram.me/') !== -1;
}
function _isHormuzGeoItem(n) {
  var f = String((n && n.fonte) || '').toLowerCase();
  if (/hormuz|ukmto|crisiswatch|crisis group|atlantic council|castellum|isw|cfr|acled|liveuamap|deepstate|world monitor|gdelt|armedconflicts|portwatch|seavantage|polymarket|kalshi/.test(f)) return true;
  var txt = String((n && n.titulo) || '') + ' ' + String((n && n.resumo) || '');
  if (/(hormuz|bab el-?mandeb|mar vermelho|red sea|ukmto|petroleiro|tanker|suez|chokepoint|san\u00e7\u00f5es|sanctions|polymarket|kalshi)/i.test(txt)) return true;
  return Array.isArray(n && n.temas) && n.temas.indexOf('GUERRA') !== -1;
}


function _renderBriefCard() {
  const titleEl = $('#newsBriefTitle'), badgeEl = $('#newsBriefBadge'), bodyEl = $('#newsBriefBody'), drvEl = $('#newsBriefDrivers');
  if (!titleEl || !bodyEl) return;
  if (!NEWS_BRIEF) {
    titleEl.textContent = 'Resumo do momento';
    badgeEl.textContent = 'Atualizando…'; badgeEl.className = 'badge';
    drvEl.innerHTML = '';
    bodyEl.innerHTML = '<span class="muted">O resumo do momento analisa automaticamente as últimas 25 notícias com os assuntos mais citados do mercado.</span>';
    bodyEl.hidden = NEWS_BRIEF_COLLAPSED;
    return;
  }
  const mHora = (NEWS_BRIEF.titulo || '').match(/\((\d{2}h\d{2})\)/);
  let horaBrief = mHora ? mHora[1] : '';
  if (!horaBrief && NEWS_BRIEF.criado_em) {
    try { horaBrief = new Date(NEWS_BRIEF.criado_em).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).replace(':', 'h'); } catch {}
  }
  titleEl.textContent = 'Resumo do momento';
  badgeEl.textContent = horaBrief ? `${fmtISOBr(NEWS_BRIEF.data_ref)} · ${horaBrief}` : fmtISOBr(NEWS_BRIEF.data_ref);
  badgeEl.className = 'badge live';

  let parsed = null;
  const raw = (NEWS_BRIEF.conteudo || '').trim();
  if (raw.startsWith('{')) { try { parsed = JSON.parse(raw); } catch {} }

  let sentPill = '';
  if (parsed && parsed.sentimento) {
    const s = parsed.sentimento.toUpperCase();
    const sCls = s.includes('ON') ? 'up' : (s.includes('OFF') ? 'dn' : 'neu');
    const sIco = s.includes('ON') ? '🟢' : (s.includes('OFF') ? '🔴' : '🟡');
    sentPill = `<span class="badge ${sCls}" style="font-weight:700;">${sIco} Tom: ${esc(s)}</span>`;
  }
  drvEl.innerHTML = sentPill;
  drvEl.hidden = !sentPill || NEWS_BRIEF_COLLAPSED;

  bodyEl.style.whiteSpace = 'normal';
  if (parsed && (parsed.resumo || Array.isArray(parsed.destaques))) {
    const resumoHtml = parsed.resumo ? `<p class="news-brief-resumo">${_fmtBriefInline(parsed.resumo)}</p>` : '';
    const dests = Array.isArray(parsed.destaques) ? parsed.destaques : [];
    const listHtml = dests.length ? `
      <div class="news-brief-sub">📌 Assuntos mais citados (últimas 25 notícias)</div>
      <ul class="news-brief-list">
        ${dests.map(d => `<li class="news-brief-li">${_newsFlag(d.bandeira || '🌎')}<span>${_fmtBriefInline(d.texto || '')}</span></li>`).join('')}
      </ul>` : '';
    bodyEl.innerHTML = resumoHtml + listHtml;
  } else if (parsed && parsed.drivers) {
    const itens = [
      { b: '🌎', t: parsed.drivers },
      parsed.brasil ? { b: '🇧🇷', t: parsed.brasil } : null,
      parsed.exterior ? { b: '🇺🇸', t: parsed.exterior } : null
    ].filter(Boolean);
    bodyEl.innerHTML = `<ul class="news-brief-list">${itens.map(d => `<li class="news-brief-li">${_newsFlag(d.b)}<span>${_fmtBriefInline(d.t)}</span></li>`).join('')}</ul>`;
  } else {
    const linhas = raw.split(/\r?\n/).filter(l => l.trim() && !/brief(?:ing)?\s+de\s+abertura/i.test(l));
    bodyEl.innerHTML = linhas.map(l => `<p style="margin:0 0 6px;">${_fmtBriefInline(l)}</p>`).join('');
  }
  bodyEl.hidden = NEWS_BRIEF_COLLAPSED;
}

function _renderDriversPanel() {
  const grid = $('#newsDriversGrid'), trendBar = $('#newsTrendingBar');
  if (!grid) return;
  const corte = Date.now() - NEWS_WINDOW_HOURS * 3600 * 1000;
  const recentes = NEWS_ITEMS.filter(n => !_isBlockedItem(n) && new Date(n.publicado_em).getTime() >= corte);
  const counts = {}; let totalTags = 0;
  for (const n of recentes) {
    for (const t of (n.temas || [])) {
      if (t === 'MACRO_GERAL' || t === 'FLASH_MERCADO') continue;
      counts[t] = (counts[t] || 0) + 1; totalTags++;
    }
  }
  const ranked = Object.entries(counts).map(([cod, qtd]) => ({
    cod, qtd, pct: totalTags ? Math.round((qtd / totalTags) * 100) : 0,
    ...(NEWS_THEME_META[cod] || { nome: cod, cor: 'var(--primary)', icone: '📌' })
  })).sort((a, b) => b.qtd - a.qtd).slice(0, 8);

  grid.innerHTML = ranked.length ? ranked.map(d => `
    <button type="button" class="news-driver-btn ${NEWS_ACTIVE_THEME === d.cod ? 'active' : ''}" data-driver="${esc(d.cod)}">
      <div class="news-driver-top"><span style="display:inline-flex;align-items:center;gap:5px;">${_newsFlag(d.icone)} ${esc(d.nome)}</span><span class="num" style="color:${d.cor};">${d.pct}%</span></div>
      <div class="bar-track" style="margin-top:6px;"><div class="bar-fill" style="width:${Math.max(6, d.pct)}%;background:${d.cor};"></div></div>
      <div class="news-driver-meta num"><span>${d.qtd} ${d.qtd === 1 ? 'notícia' : 'notícias'}</span><span>${NEWS_WINDOW_HOURS === 24 ? '24h' : '7 dias'}</span></div>
    </button>`).join('')
    : '<div class="muted" style="font-size:12.5px;padding:6px 0;">Aguardando fluxo de notícias neste período para calcular os drivers.</div>';
  grid.querySelectorAll('[data-driver]').forEach(b => { b.onclick = () => selectNewsTheme(b.dataset.driver); });

  const freq = {};
  for (const n of recentes) {
    const words = _normAscii(n.titulo || '').match(/\b[a-z]{4,}\b/g) || [];
    for (const w of new Set(words)) { if (!NEWS_STOPWORDS.has(w)) freq[w] = (freq[w] || 0) + 1; }
  }
  const topTerms = Object.entries(freq).filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1]).slice(0, 7);
  if (topTerms.length && trendBar) {
    trendBar.hidden = false;
    trendBar.innerHTML = '<span class="muted" style="font-weight:600;">⚡ Em alta:</span>' +
      topTerms.map(([w, c]) => `<button type="button" class="news-tag" data-trend="${esc(w)}">#${esc(w)} (${c})</button>`).join('');
    trendBar.querySelectorAll('[data-trend]').forEach(b => {
      b.onclick = () => { _addSearchTag(b.dataset.trend); };
    });
  } else if (trendBar) { trendBar.hidden = true; }
}

window.selectNewsTheme = function(tema) {
  NEWS_ACTIVE_THEME = (NEWS_ACTIVE_THEME === tema) ? null : tema;
  _renderDriversPanel(); renderNoticiasFeed();
};

function _renderSearchTags() {
  const box = $('#newsSearchTags');
  if (!box) return;
  box.innerHTML = NEWS_SEARCH_TAGS.map((t, idx) =>
    `<span class="news-qtag">${esc(t)}<button type="button" data-rmtag="${idx}" aria-label="Remover">×</button></span>`
  ).join('');
  box.querySelectorAll('[data-rmtag]').forEach(btn => {
    btn.onclick = () => {
      NEWS_SEARCH_TAGS.splice(Number(btn.dataset.rmtag), 1);
      _renderSearchTags();
      renderNoticiasFeed();
    };
  });
}
function _addSearchTag(raw) {
  const parts = String(raw || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const p of parts) {
    if (NEWS_SEARCH_TAGS.length >= 25) break;
    if (!NEWS_SEARCH_TAGS.some(x => _normAscii(x) === _normAscii(p))) NEWS_SEARCH_TAGS.push(p.slice(0, 50));
  }
  _renderSearchTags();
  renderNoticiasFeed();
}

function _applyNewsVisualPrefs() {
  const list = $('#newsFeedList');
  if (list) {
    list.style.setProperty('--news-zoom', `${NEWS_PREFS.zoom || 0}px`); var _vn = document.getElementById('view-noticias'); if (_vn) _vn.style.setProperty('--news-zoom', `${NEWS_PREFS.zoom || 0}px`);
    list.classList.toggle('compact', Boolean(NEWS_PREFS.compact));
  }
  const denBtn = $('#newsDensityBtn');
  if (denBtn) denBtn.textContent = NEWS_PREFS.compact ? '☰ Compacto' : '☰ Normal';
  const matchBtn = $('#newsMatchModeBtn');
  if (matchBtn) {
    matchBtn.textContent = NEWS_PREFS.exactMatch ? 'Exata' : 'Parcial';
    matchBtn.classList.toggle('primary', Boolean(NEWS_PREFS.exactMatch));
  }
  const fCard = $('#newsFilterCard'), fBody = $('#newsFilterBody'), fStrip = $('#newsCollapsedStrip');
  if (fCard && fBody && fStrip) {
    const col = Boolean(NEWS_PREFS.barCollapsed);
    fCard.classList.toggle('collapsed', col);
    fBody.hidden = col;
    fStrip.hidden = !col;
    const sumEl = $('#newsCollapsedSummary');
    if (sumEl) {
      const parts = [];
      if (NEWS_QUICK_FILTER !== 'ALL') parts.push(`Filtro: ${NEWS_QUICK_FILTER}`);
      if (NEWS_ACTIVE_THEME) parts.push(`Tema: ${(NEWS_THEME_META[NEWS_ACTIVE_THEME] || {}).nome || NEWS_ACTIVE_THEME}`);
      if (NEWS_SEARCH_TAGS.length) parts.push(`Busca: ${NEWS_SEARCH_TAGS.join(', ')}`);
      if (NEWS_HIST_MODE !== 'LIVE') parts.push(`Histórico: ${NEWS_HIST_LABEL}`);
      sumEl.textContent = parts.length ? `🔍 ${parts.join(' · ')}` : 'Barra de filtros recolhida — clique para expandir';
    }
  }
}

function _newsPassaFiltroAtual(n) {
  if (!n || _isBlockedItem(n)) return false;
  if (NEWS_QUICK_FILTER === 'FAV') {
    if (!_isFavItem(n)) return false;
  } else {
    if (NEWS_ACTIVE_THEME && !(n.temas || []).includes(NEWS_ACTIVE_THEME)) return false;
    if (NEWS_QUICK_FILTER === 'FLASH' && !_isFlashItem(n)) return false;
    if (NEWS_QUICK_FILTER === 'URGENTE' && !(n.urgente && n.impacto !== 'BAIXO' && n.impacto !== 'MEDIO')) return false;
    if (NEWS_QUICK_FILTER === 'ALTO' && n.impacto !== 'ALTO' && !(n.urgente && n.impacto !== 'BAIXO' && n.impacto !== 'MEDIO')) return false;
    if (NEWS_QUICK_FILTER === 'WDO_ALTA' && n.vies_wdo !== 'ALTA') return false;
    if (NEWS_QUICK_FILTER === 'WDO_BAIXA' && n.vies_wdo !== 'BAIXA') return false;
    if (NEWS_QUICK_FILTER === 'OFICIAL_BR' && !_isOfficialBrItem(n)) return false;
    if (NEWS_QUICK_FILTER === 'HORMUZ_GEO' && !_isHormuzGeoItem(n)) return false;
    if (['🇧🇷', '🇺🇸', '🇨🇳', '🇪🇺', '🇯🇵'].includes(NEWS_QUICK_FILTER) && n.bandeira !== NEWS_QUICK_FILTER) return false;
  }
  const typed = ($('#newsSearchInput') ? $('#newsSearchInput').value : '').trim();
  const terms = [...NEWS_SEARCH_TAGS, ...(typed ? [typed] : [])];
  if (terms.length) {
    const hay = _normAscii(`${n.titulo || ''} ${n.resumo || ''} ${n.fonte || ''} ${(n.temas || []).join(' ')} ${n.vies_wdo || ''} ${n.tom_bc || ''}`);
    const exact = Boolean(NEWS_PREFS.exactMatch);
    if (!terms.some(t => _matchTerm(hay, t, exact))) return false;
  }
  return true;
}

function _tokenSetTitle(tit) {
  const words = _normAscii(tit).match(/\b[a-z0-9]{3,}\b/g) || [];
  return new Set(words.filter(w => !NEWS_STOPWORDS.has(w)));
}
function _groupDuplicateVersions(list) {
  const out = [];
  const _seenL = new Set();
  for (const raw of list) {
    const lk = (raw.link || '').replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
    if (lk && _seenL.has(lk)) continue;
    if (lk) _seenL.add(lk);
    const n = { ...raw, _allVers: Array.isArray(raw.versoes) ? raw.versoes.slice() : [] };
    const ts = new Date(n.publicado_em).getTime() || 0;
    const tokN = _tokenSetTitle(n.titulo);
    let merged = false;
    if (!_isFlashItem(n) && tokN.size >= 3) {
      for (const prev of out.slice(-45)) {
        if (_isFlashItem(prev)) continue;
        const dt = Math.abs((new Date(prev.publicado_em).getTime() || 0) - ts);
        if (dt > 4 * 3600 * 1000) continue;
        const tokP = prev._toks;
        if (!tokP || tokP.size < 3) continue;
        let inter = 0;
        for (const w of tokN) { if (tokP.has(w)) inter++; }
        const menor = Math.min(tokN.size, tokP.size);
        if (inter >= 3 && (inter / menor) >= 0.72) {
          const already = prev._allVers.some(v => (v.fonte || '').toLowerCase() === (n.fonte || '').toLowerCase()) ||
                          (prev.fonte || '').toLowerCase() === (n.fonte || '').toLowerCase();
          if (!already && prev._allVers.length < 8) {
            prev._allVers.push({ fonte: n.fonte || 'Fonte', link: n.link || '', titulo: n.titulo, publicado_em: n.publicado_em });
          }
          merged = true;
          break;
        }
      }
    }
    if (!merged) {
      n._toks = tokN;
      out.push(n);
    }
  }
  return out;
}

function _updatePendingBanner() {
  const bar = $('#newsPendingBar'), btn = $('#newsPendingBtn');
  if (!bar || !btn) return;
  const qtd = NEWS_PENDING_NEW.length;
  bar.hidden = qtd === 0 || NEWS_HIST_MODE !== 'LIVE';
  if (qtd > 0) btn.textContent = `↑ ${qtd} ${qtd === 1 ? 'nova notícia' : 'novas notícias'} — clique para ver`;
}

function _flushPendingNews() {
  if (!NEWS_PENDING_NEW.length) return;
  const newestId = NEWS_PENDING_NEW[0]?.id || null;
  for (let i = NEWS_PENDING_NEW.length - 1; i >= 0; i--) {
    const it = NEWS_PENDING_NEW[i];
    if (!NEWS_ITEMS.some(x => x.id === it.id || (it.link && x.link === it.link))) {
      NEWS_ITEMS.unshift(it);
    }
  }
  if (NEWS_ITEMS.length > 700) NEWS_ITEMS.length = 700;
  NEWS_PENDING_NEW = [];
  _updatePendingBanner();
  _renderDriversPanel();
  renderNoticiasFeed(newestId);
  const feedEl = $('#newsFeedList');
  if (feedEl) feedEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function _isFeedScrolledDown() {
  const feedEl = $('#newsFeedList');
  if (!feedEl) return false;
  return feedEl.getBoundingClientRect().top < -120;
}

function renderNoticiasFeed(freshId = null) {
  const listEl = $('#newsFeedList'); if (!listEl) return;
  _applyNewsVisualPrefs();
  _renderRiskBadge();

  const sourceList = NEWS_QUICK_FILTER === 'FAV'
    ? Object.values(NEWS_FAVS).sort((a, b) => new Date(b.publicado_em) - new Date(a.publicado_em))
    : (NEWS_HIST_MODE !== 'LIVE' && Array.isArray(NEWS_HIST_ITEMS) ? NEWS_HIST_ITEMS : NEWS_ITEMS);

  const favCountEl = $('#newsFavCount');
  const favTotal = Object.keys(NEWS_FAVS).length;
  if (favCountEl) favCountEl.textContent = favTotal ? `(${favTotal})` : '';

  const flashCountEl = $('#newsFlashCount');
  const flashTotal = NEWS_ITEMS.filter(_isFlashItem).length;
  if (flashCountEl) flashCountEl.textContent = flashTotal ? `(${flashTotal})` : '';

  const typed = ($('#newsSearchInput') ? $('#newsSearchInput').value : '').trim();
  const clearBtn = $('#newsClearFilterBtn');
  if (clearBtn) clearBtn.hidden = !(NEWS_ACTIVE_THEME || NEWS_QUICK_FILTER !== 'ALL' || typed || NEWS_SEARCH_TAGS.length);

  const filtradas = sourceList.filter(_newsPassaFiltroAtual);
  const metaEl = $('#newsCounterMeta');
  const corte4h = Date.now() - 4 * 3600 * 1000;
  const rec4h = NEWS_ITEMS.filter(n => !_isBlockedItem(n) && new Date(n.publicado_em).getTime() >= corte4h);
  const dolAlta4h = rec4h.filter(n => n.vies_wdo === 'ALTA').length;
  const dolBaixa4h = rec4h.filter(n => n.vies_wdo === 'BAIXA').length;
  const dolResumo = (dolAlta4h || dolBaixa4h) ? ` · Dólar 4h: ▲ ${dolAlta4h} / ▼ ${dolBaixa4h}` : '';
  const blkInfo = (NEWS_PREFS.blocks || []).length ? ` · ${NEWS_PREFS.blocks.length} bloq.` : '';
  if (metaEl) metaEl.textContent = `${filtradas.length} exibidas · ${sourceList.length} total · ${NEWS_ITEMS.filter(n => (n.urgente && n.impacto !== 'BAIXO' && n.impacto !== 'MEDIO') || n.impacto === 'ALTO').length} alto impacto${dolResumo}${blkInfo}`;

  if (!filtradas.length) {
    listEl.innerHTML = '<div class="card muted" style="text-align:center;padding:28px;">Nenhuma notícia encontrada para o filtro selecionado.</div>';
    return;
  }

  const agrupadas = _groupDuplicateVersions(filtradas);
  NEWS_RENDER_MAP.clear();
  let lastDayKey = '';
  const htmlParts = [];

  for (const n of agrupadas.slice(0, 180)) {
    const rKey = _newsChave(n);
    NEWS_RENDER_MAP.set(rKey, n);

    const dayInfo = _newsDayKeyBrt(n.publicado_em);
    if (dayInfo.key && dayInfo.key !== lastDayKey) {
      lastDayKey = dayInfo.key;
      htmlParts.push(`<div class="news-day-sep">${esc(dayInfo.label)}</div>`);
    }

    const isFlash = _isFlashItem(n);
    const isUrg = (n.urgente && n.impacto !== 'BAIXO' && n.impacto !== 'MEDIO') || n.impacto === 'ALTO';
    const mk = _findMarkerMatch(n);
    const isFav = _isFavItem(n);

    const tagsHtml = (n.temas || []).map(t => {
      const m = NEWS_THEME_META[t] || { nome: t, icone: '📌' };
      return `<button type="button" class="news-tag" onclick="selectNewsTheme('${esc(t)}')">${_newsFlag(m.icone)} ${esc(m.nome)}</button>`;
    }).join('');

    const aiBadges = [];
    if (isFlash) aiBadges.push('<span class="badge" style="background:rgba(245,158,11,.18);color:#b45309;border-color:rgba(245,158,11,.45);font-weight:700;">⚡ FLASH</span>');
    if (n.impacto === 'ALTO') aiBadges.push('<span class="badge dn">🔴 Alto Impacto</span>');
    if (n.vies_wdo === 'ALTA') aiBadges.push('<span class="mon-wdo-pill wdo-alta" style="padding:1px 8px;font-size:11px;">▲ Alta Dólar</span>');
    else if (n.vies_wdo === 'BAIXA') aiBadges.push('<span class="mon-wdo-pill wdo-baixa" style="padding:1px 8px;font-size:11px;">▼ Baixa Dólar</span>');
    if (n.tom_bc === 'HAWKISH') aiBadges.push('<span class="badge neu">🦅 Hawkish</span>');
    else if (n.tom_bc === 'DOVISH') aiBadges.push('<span class="badge up">🕊️ Dovish</span>');

    const vers = n._allVers || [];
    const verOpen = NEWS_EXPANDED_VERS.has(rKey);
    const verBtnHtml = vers.length
      ? `<button type="button" class="news-ver-btn" data-verkey="${esc(rKey)}">+${vers.length} ${vers.length === 1 ? 'versão' : 'versões'}</button>`
      : '';
    const verListHtml = (vers.length && verOpen) ? `<div class="news-ver-list">${vers.map(v => {
      const vl = (v.link && v.link.startsWith('http')) ? v.link : `https://news.google.com/search?q=${encodeURIComponent(v.titulo || n.titulo)}&hl=pt-BR&gl=BR`;
      return `<div class="news-ver-row"><span><b>${esc(v.fonte || 'Outra fonte')}:</b> ${esc(v.titulo || '')}</span><a class="news-open-link" href="${esc(vl)}" target="_blank" rel="noopener noreferrer">Abrir ↗</a></div>`;
    }).join('')}</div>` : '';

    const temLinkReal = Boolean(n.link && n.link.startsWith('http') && !n.link.includes('t.me/'));
    const _okLnk = temLinkReal && !_isBlockedClickLink(n.link);
    const linkFinal = _okLnk ? n.link : `https://news.google.com/search?q=${encodeURIComponent(n.titulo)}&hl=pt-BR&gl=BR`;
    const btnTexto = isFlash ? 'Detalhes' : (temLinkReal ? 'Matéria ↗' : 'Cobertura ↗');
    const mkStyle = mk ? `style="background:${esc(mk.bg)};color:${esc(mk.fg)};border-left-color:${esc(mk.fg)};"` : '';
    const titleColorStyle = mk ? `style="color:${esc(mk.fg)};"` : '';

    htmlParts.push(`<article class="news-item ${isFlash ? 'flash' : ''} ${isUrg && !mk ? 'urgente' : ''} ${mk ? 'marked' : ''} ${freshId && n.id === freshId ? 'fresh' : ''}" ${mkStyle}>
      <div class="news-meta">
        <span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${(n.urgente && n.impacto !== 'BAIXO' && n.impacto !== 'MEDIO') ? '<span class="badge dn">🚨 URGENTE</span>' : ''}
          ${_newsFlag(n.bandeira || '🌎')}${n.fonte ? ` <b style="color:${mk ? esc(mk.fg) : 'var(--fg)'};">${esc(n.fonte)}</b>` : ''}
          ${aiBadges.join('')}
          ${verBtnHtml}
        </span>
        <span class="row" style="gap:6px;">
          <span class="num">${esc(_newsClockBrt(n.publicado_em))} · ${esc(_newsRelTime(n.publicado_em))}</span>
          <button type="button" class="news-fav-btn ${isFav ? 'on' : ''}" data-favkey="${esc(rKey)}" title="${isFav ? 'Remover dos favoritos' : 'Salvar nos favoritos'}">${isFav ? '★' : '☆'}</button>
        </span>
      </div>
      <a class="news-title" data-readkey="${esc(rKey)}" href="${esc(linkFinal)}" ${titleColorStyle}>${esc(n.titulo)}</a>
      ${n.resumo ? `<p class="news-summary" ${mk ? `style="color:${esc(mk.fg)};opacity:.88;"` : ''}>${esc(n.resumo)}</p>` : ''}
      ${verListHtml}
      <div class="row-between news-row-foot" style="margin-top:8px;gap:8px;">
        <div class="news-tags" style="margin-top:0;">${tagsHtml}</div>
        ${isFlash
          ? `<button type="button" class="news-open-link" style="border:none;background:transparent;cursor:pointer;" data-readkey="${esc(rKey)}">${btnTexto}</button>`
          : `<a class="news-open-link" href="${esc(linkFinal)}" target="_blank" rel="noopener noreferrer">${btnTexto}</a>`}
      </div>
    </article>`);
  }

  listEl.innerHTML = htmlParts.join('');

  listEl.querySelectorAll('[data-readkey]').forEach(el => {
    el.onclick = ev => {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
      ev.preventDefault();
      const item = NEWS_RENDER_MAP.get(el.dataset.readkey);
      if (item) _openNewsReader(item);
    };
  });
  listEl.querySelectorAll('[data-favkey]').forEach(el => {
    el.onclick = () => {
      const k = el.dataset.favkey;
      const item = NEWS_RENDER_MAP.get(k);
      if (NEWS_FAVS[k]) {
        delete NEWS_FAVS[k];
      } else if (item) {
        const snap = { ...item }; delete snap._toks;
        NEWS_FAVS[k] = snap;
      }
      _saveNewsFavs();
      renderNoticiasFeed();
    };
  });
  listEl.querySelectorAll('[data-verkey]').forEach(el => {
    el.onclick = () => {
      const k = el.dataset.verkey;
      if (NEWS_EXPANDED_VERS.has(k)) NEWS_EXPANDED_VERS.delete(k); else NEWS_EXPANDED_VERS.add(k);
      renderNoticiasFeed();
    };
  });
}

function _applyReaderStyle() {
  const body = $('#newsReaderBody');
  if (!body) return;
  body.className = 'news-reader-body';
  if (NEWS_PREFS.readerStyle && NEWS_PREFS.readerStyle !== 'padrao') body.classList.add(`st-${NEWS_PREFS.readerStyle}`);
  if (NEWS_PREFS.readerBold) body.classList.add('bold-on');
  body.style.fontSize = `${Number(NEWS_PREFS.readerSize) || 15}px`;
  document.querySelectorAll('#newsReaderStyles .chip').forEach(b => b.classList.toggle('on', b.dataset.rst === (NEWS_PREFS.readerStyle || 'padrao')));
  const sz = $('#newsReaderSize'); if (sz) sz.value = Number(NEWS_PREFS.readerSize) || 15;
  const bb = $('#newsReaderBoldBtn'); if (bb) bb.classList.toggle('primary', Boolean(NEWS_PREFS.readerBold));
}

function _openNewsReader(item) {
  NEWS_READER_ITEM = item;
  const modal = $('#newsReaderModal');
  if (!modal) return;
  const k = _newsChave(item);
  const temLinkReal = Boolean(item.link && item.link.startsWith('http') && !item.link.includes('t.me/'));
  const _okLnkR = temLinkReal && !_isBlockedClickLink(item.link);
  const linkFinal = _okLnkR ? item.link : `https://news.google.com/search?q=${encodeURIComponent(item.titulo)}&hl=pt-BR&gl=BR`;

  $('#newsReaderMetaTop').innerHTML = `
    ${_newsFlag(item.bandeira || '🌎')}
    <b>${esc(item.fonte || 'Fonte')}</b>
    <span class="muted num">${esc(_newsClockBrt(item.publicado_em))} · ${esc(_newsRelTime(item.publicado_em))}</span>
    ${item.impacto === 'ALTO' ? '<span class="badge dn">🔴 Alto Impacto</span>' : ''}
    ${item.vies_wdo === 'ALTA' ? '<span class="mon-wdo-pill wdo-alta" style="padding:1px 8px;font-size:11px;">▲ Alta Dólar</span>' : ''}
    ${item.vies_wdo === 'BAIXA' ? '<span class="mon-wdo-pill wdo-baixa" style="padding:1px 8px;font-size:11px;">▼ Baixa Dólar</span>' : ''}
  `;
  const favBtn = $('#newsReaderFavBtn');
  if (favBtn) {
    const on = _isFavItem(item);
    favBtn.textContent = on ? '★ Favoritado' : '☆ Favoritar';
    favBtn.onclick = () => {
      if (NEWS_FAVS[k]) delete NEWS_FAVS[k];
      else { const snap = { ...item }; delete snap._toks; NEWS_FAVS[k] = snap; }
      _saveNewsFavs();
      _openNewsReader(item);
      renderNoticiasFeed();
    };
  }
  const ext = $('#newsReaderExtLink');
  if (ext) {
    ext.href = linkFinal;
    ext.textContent = temLinkReal ? 'Abrir original ↗' : 'Pesquisar cobertura ↗';
    ext.hidden = _isFlashItem(item);
  }
  const resumoBlock = item.resumo
    ? `<p style="margin:12px 0 0;">${esc(item.resumo)}</p>`
    : `<p class="muted" style="margin:12px 0 0;">Manchete direta sem resumo adicional. Use o botão acima para abrir a cobertura completa.</p>`;
  $('#newsReaderBody').innerHTML = `<h3 style="margin:0;line-height:1.35;">${esc(item.titulo)}</h3>${resumoBlock}`;
  _applyReaderStyle();

  const vers = item._allVers || item.versoes || [];
  $('#newsReaderVersions').innerHTML = vers.length ? `
    <div class="muted" style="font-size:11.5px;font-weight:700;margin-bottom:5px;">OUTRAS FONTES SOBRE ESTE FATO (${vers.length})</div>
    <div class="news-ver-list">${vers.map(v => {
      const vl = (v.link && v.link.startsWith('http')) ? v.link : `https://news.google.com/search?q=${encodeURIComponent(v.titulo || item.titulo)}&hl=pt-BR&gl=BR`;
      return `<div class="news-ver-row"><span><b>${esc(v.fonte || 'Fonte')}:</b> ${esc(v.titulo || '')}</span><a class="news-open-link" href="${esc(vl)}" target="_blank" rel="noopener noreferrer">Abrir ↗</a></div>`;
    }).join('')}</div>` : '';

  $('#newsReaderTags').innerHTML = (item.temas || []).map(t => {
    const m = NEWS_THEME_META[t] || { nome: t, icone: '📌' };
    return `<button type="button" class="news-tag" data-rtema="${esc(t)}">${_newsFlag(m.icone)} ${esc(m.nome)}</button>`;
  }).join('');
  $('#newsReaderTags').querySelectorAll('[data-rtema]').forEach(b => {
    b.onclick = () => { modal.hidden = true; selectNewsTheme(b.dataset.rtema); };
  });

  modal.hidden = false;
}

function _renderSettingsLists() {
  const mkList = $('#newsMkList');
  if (mkList) {
    const mks = NEWS_PREFS.markers || [];
    mkList.innerHTML = mks.length ? mks.map((m, i) => `
      <div class="news-rule-row">
        <span class="news-swatch" style="background:${esc(m.bg)};color:${esc(m.fg)};">${esc((m.words || []).join(', '))}</span>
        <button type="button" class="btn sm" data-delmk="${i}">Remover</button>
      </div>`).join('') : '<div class="muted" style="font-size:12px;">Nenhum marcador cadastrado ainda.</div>';
    mkList.querySelectorAll('[data-delmk]').forEach(b => {
      b.onclick = () => {
        NEWS_PREFS.markers.splice(Number(b.dataset.delmk), 1);
        _saveNewsPrefs(); _renderSettingsLists(); renderNoticiasFeed();
      };
    });
  }
  const blkList = $('#newsBlkList');
  if (blkList) {
    const blks = NEWS_PREFS.blocks || [];
    blkList.innerHTML = blks.length ? blks.map((w, i) => `
      <div class="news-rule-row">
        <code>${esc(w)}</code>
        <button type="button" class="btn sm" data-delblk="${i}">Desbloquear</button>
      </div>`).join('') : '<div class="muted" style="font-size:12px;">Nenhum bloqueio ativo.</div>';
    blkList.querySelectorAll('[data-delblk]').forEach(b => {
      b.onclick = () => {
        NEWS_PREFS.blocks.splice(Number(b.dataset.delblk), 1);
        _saveNewsPrefs(); _renderSettingsLists(); _renderDriversPanel(); renderNoticiasFeed();
      };
    });
  }
  const toneSel = $('#newsSoundTone'); if (toneSel) toneSel.value = NEWS_PREFS.soundTone || 'alerta';
  const volRng = $('#newsSoundVol'); if (volRng) volRng.value = NEWS_PREFS.soundVol || 0.09;
  const rateRng = $('#newsVoiceRate'); if (rateRng) rateRng.value = NEWS_PREFS.voiceRate || 1.10;
  const rateLbl = $('#newsVoiceRateLbl'); if (rateLbl) rateLbl.textContent = `${Number(NEWS_PREFS.voiceRate || 1.10).toFixed(2)}x`;
  const lvlSel = $('#newsVoiceLevel'); if (lvlSel) lvlSel.value = NEWS_PREFS.voiceLevel || 'ALTO';
  _populateVoicesSelect();
}

function _populateVoicesSelect() {
  const sel = $('#newsVoiceSelect');
  if (!sel || !('speechSynthesis' in window)) return;
  const voices = (window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [])
    .filter(v => /pt|en/i.test(v.lang));
  const cur = NEWS_PREFS.voiceName || '';
  sel.innerHTML = '<option value="">Automática (PT-BR)</option>' +
    voices.map(v => `<option value="${esc(v.name)}" ${v.name === cur ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('');
}

async function _loadNewsHistory(mode, fromIso = null, toIso = null, label = '') {
  const banner = $('#newsHistBanner'), bannerTxt = $('#newsHistBannerTxt');
  const presets = document.querySelectorAll('#newsHistPresets .chip');
  presets.forEach(x => x.classList.toggle('on', x.dataset.hist === mode));
  const customRow = $('#newsCustomRangeRow');
  if (customRow) customRow.hidden = (mode !== 'CUSTOM');

  if (mode === 'LIVE') {
    NEWS_HIST_MODE = 'LIVE'; NEWS_HIST_ITEMS = null; NEWS_HIST_LABEL = '';
    if (banner) banner.hidden = true;
    _updatePendingBanner();
    renderNoticiasFeed();
    return;
  }

  let qs = 'limit=600';
  if (mode === '1H') { qs += '&hours=1'; label = 'Última 1 hora'; }
  else if (mode === 'TODAY') {
    const nowBr = new Date();
    const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(nowBr);
    qs += `&from=${encodeURIComponent(ymd + 'T00:00:00-03:00')}`;
    label = 'Hoje (desde 00h BRT)';
  } else if (mode === '7D') { qs += '&hours=168'; label = 'Últimos 7 dias'; }
  else if (mode === '30D') { qs += '&hours=720'; label = 'Últimos 30 dias'; }
  else if (mode === 'CUSTOM') {
    if (!fromIso && !toIso) return;
    if (fromIso) qs += `&from=${encodeURIComponent(fromIso)}`;
    if (toIso) qs += `&to=${encodeURIComponent(toIso)}`;
    label = label || 'Período personalizado';
  }

  NEWS_HIST_MODE = mode; NEWS_HIST_LABEL = label;
  if (banner && bannerTxt) {
    bannerTxt.textContent = `📅 Modo Histórico: ${label} (tempo real pausado)`;
    banner.hidden = false;
  }
  const listEl = $('#newsFeedList');
  if (listEl) listEl.innerHTML = '<div class="card muted" style="text-align:center;padding:24px;">Consultando histórico…</div>';
  try {
    const r = await fetch(`${NEWS_API_BASE}/api/news?${qs}&_=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    NEWS_HIST_ITEMS = Array.isArray(data.items) ? data.items : [];
    renderNoticiasFeed();
  } catch {
    if (listEl) listEl.innerHTML = '<div class="card muted" style="text-align:center;padding:24px;">Não foi possível carregar o histórico.</div>';
  }
}

const NEWS_SEEN_KEYS = new Set();
let NEWS_LAST_BEEP_TS = 0;

function _newsEhRecente(n) {
  if (!n || !n.publicado_em) return false;
  const idadeMs = Date.now() - new Date(n.publicado_em).getTime();
  return idadeMs >= -120000 && idadeMs <= 10 * 60 * 1000;
}

function _newsNotificarSeValida(listaNovas) {
  const validas = (listaNovas || []).filter(n => {
    const k = _newsChave(n);
    if (NEWS_SEEN_KEYS.has(k)) return false;
    NEWS_SEEN_KEYS.add(k);
    return _newsEhRecente(n) && _newsPassaFiltroAtual(n);
  });
  if (!validas.length) return;
  const temUrg = validas.some(x => x.urgente || x.impacto === 'ALTO' || _isFlashItem(x));
  if (ACTIVE_VIEW !== 'noticias' && temUrg && $('#newsUnreadDot')) $('#newsUnreadDot').hidden = false;
  const agora = Date.now();
  if (agora - NEWS_LAST_BEEP_TS >= 2800) {
    NEWS_LAST_BEEP_TS = agora;
    _newsBeep(temUrg);
    const paraFalar = validas.find(_newsSpeechShouldSpeak);
    if (paraFalar) _newsSpeak(paraFalar);
  }
}

let NEWS_SYNC_BUSY = false;
let NEWS_STATE_VER = 0;
async function fetchNoticiasInitial(silencioso = false) {
  if (NEWS_SYNC_BUSY) return;
  NEWS_SYNC_BUSY = true;
  const badge = $('#newsStatusBadge');
  try {
    const verParam = (silencioso && NEWS_STATE_VER) ? `&since_ver=${NEWS_STATE_VER}` : '';
    const r = await fetch(`${NEWS_API_BASE}/api/news?limit=450${verParam}&_=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    if (silencioso && data.changed === false) return;

    if (typeof data.ver === 'number') NEWS_STATE_VER = data.ver;
    if (data.risk) NEWS_RISK = data.risk;
    let newestId = null;
    if (Array.isArray(data.items)) {
      const primeiraCarga = NEWS_SEEN_KEYS.size === 0;
      const novas = (!primeiraCarga && silencioso)
        ? data.items.filter(x => !NEWS_SEEN_KEYS.has(_newsChave(x)))
        : [];
      if (!primeiraCarga && silencioso && novas.length && ACTIVE_VIEW === 'noticias' && NEWS_HIST_MODE === 'LIVE' && _isFeedScrolledDown()) {
        for (const nv of novas) {
          if (!NEWS_PENDING_NEW.some(x => _newsChave(x) === _newsChave(nv))) NEWS_PENDING_NEW.unshift(nv);
        }
        _newsNotificarSeValida(novas);
        _updatePendingBanner();
      } else {
        NEWS_ITEMS = data.items;
        if (primeiraCarga) {
          data.items.forEach(x => NEWS_SEEN_KEYS.add(_newsChave(x)));
        } else if (novas.length) {
          newestId = novas[0].id;
          _newsNotificarSeValida(novas);
        }
      }
    }
    if (data.brief) NEWS_BRIEF = data.brief;
    const hora = new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false });
    if (badge) { badge.textContent = `🟢 Última: ${hora}`; badge.className = 'badge live'; }
    if ((ACTIVE_VIEW === 'noticias' || !silencioso) && NEWS_HIST_MODE === 'LIVE') {
      _renderBriefCard(); _renderDriversPanel(); renderNoticiasFeed(newestId);
    } else {
      _renderRiskBadge();
    }
  } catch {
    if (badge && !silencioso) { badge.textContent = 'Acordando servidor…'; badge.className = 'badge neu'; }
  } finally {
    NEWS_SYNC_BUSY = false;
  }
}

let NEWS_SSE_RETRY_MS = 4000; window.NEWS_SSE_FAILS = 0;
let NEWS_LAST_POLL_TS = 0;

function _connectNoticiasSSE() {
  try {
    if (NEWS_SSE) { try { NEWS_SSE.close(); } catch {} }
    NEWS_SSE = new EventSource(`${NEWS_API_BASE}/api/stream`);
    NEWS_SSE.onopen = () => {
      NEWS_SSE_RETRY_MS = 4000; window.NEWS_SSE_FAILS = 0;
      const badge = $('#newsStatusBadge');
      if (badge && !badge.textContent.includes('Última:')) {
        badge.textContent = '🟢 Conectado'; badge.className = 'badge live';
      }
    };
    NEWS_SSE.addEventListener('news', ev => {
      try {
        const nova = JSON.parse(ev.data);
        if (typeof nova?.ver === 'number') NEWS_STATE_VER = Math.max(NEWS_STATE_VER, nova.ver);
        if (!nova || NEWS_ITEMS.some(x => x.id === nova.id || (nova.link && x.link === nova.link))) return;
        const hora = new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false });
        const badge = $('#newsStatusBadge');
        if (badge) { badge.textContent = `🟢 Última: ${hora}`; badge.className = 'badge live'; }
        _newsNotificarSeValida([nova]);
        if (ACTIVE_VIEW === 'noticias' && NEWS_HIST_MODE === 'LIVE' && _isFeedScrolledDown()) {
          if (!NEWS_PENDING_NEW.some(x => _newsChave(x) === _newsChave(nova))) NEWS_PENDING_NEW.unshift(nova);
          _updatePendingBanner();
        } else {
          NEWS_ITEMS.unshift(nova); if (NEWS_ITEMS.length > 700) NEWS_ITEMS.pop();
          if (ACTIVE_VIEW === 'noticias' && NEWS_HIST_MODE === 'LIVE') { _renderDriversPanel(); renderNoticiasFeed(nova.id); }
        }
      } catch {}
    });
    NEWS_SSE.addEventListener('news_update', ev => {
      try {
        const u = JSON.parse(ev.data);
        if (typeof u?.ver === 'number') NEWS_STATE_VER = Math.max(NEWS_STATE_VER, u.ver);
        const it = NEWS_ITEMS.find(x => x.id === u.id);
        if (it) {
          let mudou = false;
          if (u.resumo) { it.resumo = u.resumo; mudou = true; }
          if (Array.isArray(u.versoes)) { it.versoes = u.versoes; mudou = true; }
          if (mudou && ACTIVE_VIEW === 'noticias' && NEWS_HIST_MODE === 'LIVE') renderNoticiasFeed();
        }
      } catch {}
    });
    NEWS_SSE.addEventListener('refresh', ev => {
      try {
        const d = JSON.parse(ev.data || '{}');
        if (typeof d?.ver === 'number' && d.ver === NEWS_STATE_VER) return;
      } catch {}
      fetchNoticiasInitial(true);
    });
    NEWS_SSE.addEventListener('brief', ev => {
      try {
        const b = JSON.parse(ev.data);
        if (typeof b?.ver === 'number') NEWS_STATE_VER = Math.max(NEWS_STATE_VER, b.ver);
        NEWS_BRIEF = b; _renderBriefCard();
      } catch {}
    });
    NEWS_SSE.onerror = () => {
      const badge = $('#newsStatusBadge');
      if (badge) { badge.textContent = 'Reconectando…'; badge.className = 'badge neu'; }
      try { NEWS_SSE.close(); } catch {}
      const wait = NEWS_SSE_RETRY_MS;
      NEWS_SSE_RETRY_MS = Math.min(NEWS_SSE_RETRY_MS * 2, 20000);
      setTimeout(() => { if (!document.hidden) _connectNoticiasSSE(); }, wait);
    };
  } catch {}
}

function initNoticiasRealtime() {
  if (NEWS_RT_STARTED) return;
  NEWS_RT_STARTED = true;
  fetchNoticiasInitial();
  _connectNoticiasSSE();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      fetchNoticiasInitial(true);
      if (!NEWS_SSE || NEWS_SSE.readyState === 2) _connectNoticiasSSE();
    }
  });
}

function initNoticiasView() {
  if ($('#newsUnreadDot')) $('#newsUnreadDot').hidden = true;
  if (!NEWS_UI_BOUND) {
    NEWS_UI_BOUND = true;

    $('#newsSoundBtn').onclick = () => {
      NEWS_SOUND_ON = !NEWS_SOUND_ON;
      $('#newsSoundBtn').textContent = NEWS_SOUND_ON ? '🔊 Som ON' : '🔇 Som OFF';
      if (NEWS_SOUND_ON) _newsBeep(false, true);
    };
    $('#newsVoiceBtn').onclick = () => {
      NEWS_VOICE_ON = !NEWS_VOICE_ON;
      $('#newsVoiceBtn').textContent = NEWS_VOICE_ON ? '🎙️ Voz ON' : '🎙️ Voz OFF';
      if (!NEWS_VOICE_ON && 'speechSynthesis' in window) { NEWS_SPEECH_QUEUE = []; try { window.speechSynthesis.cancel(); } catch {} }
    };
    $('#newsZoomInBtn').onclick = () => { NEWS_PREFS.zoom = Math.min(8, (NEWS_PREFS.zoom || 0) + 1); _saveNewsPrefs(); _applyNewsVisualPrefs(); };
    $('#newsZoomOutBtn').onclick = () => { NEWS_PREFS.zoom = Math.max(-3, (NEWS_PREFS.zoom || 0) - 1); _saveNewsPrefs(); _applyNewsVisualPrefs(); };
    $('#newsDensityBtn').onclick = () => { NEWS_PREFS.compact = !NEWS_PREFS.compact; _saveNewsPrefs(); _applyNewsVisualPrefs(); };
    $('#newsCollapseBarBtn').onclick = () => { NEWS_PREFS.barCollapsed = true; _saveNewsPrefs(); _applyNewsVisualPrefs(); };
    $('#newsExpandBarBtn').onclick = ev => { ev.stopPropagation(); NEWS_PREFS.barCollapsed = false; _saveNewsPrefs(); _applyNewsVisualPrefs(); };
    $('#newsCollapsedStrip').onclick = () => { NEWS_PREFS.barCollapsed = false; _saveNewsPrefs(); _applyNewsVisualPrefs(); };
    $('#newsPendingBtn').onclick = _flushPendingNews;

    $('#newsRefreshBtn').onclick = async () => {
      const btn = $('#newsRefreshBtn');
      if (!btn || btn.disabled) return;
      btn.disabled = true; btn.textContent = '↻ Atualizando…';
      try {
        NEWS_PENDING_NEW = []; _updatePendingBanner();
        await fetchNoticiasInitial(false);
        _renderBriefCard(); _renderDriversPanel(); renderNoticiasFeed();
        btn.textContent = '✓ Atualizado';
      } catch {
        btn.textContent = '⚠ Erro';
      } finally {
        setTimeout(() => { btn.disabled = false; btn.textContent = '↻ Atualizar'; }, 1200);
      }
    };
    $('#newsBriefToggle').onclick = () => {
      NEWS_BRIEF_COLLAPSED = !NEWS_BRIEF_COLLAPSED;
      $('#newsBriefToggle').textContent = NEWS_BRIEF_COLLAPSED ? 'Expandir' : 'Recolher';
      _renderBriefCard();
    };
    document.querySelectorAll('#newsWindowBar .chip').forEach(b => {
      b.onclick = () => {
        NEWS_WINDOW_HOURS = Number(b.dataset.win) || 24;
        document.querySelectorAll('#newsWindowBar .chip').forEach(x => x.classList.toggle('on', x === b));
        _renderDriversPanel();
      };
    });
    document.querySelectorAll('#newsQuickFilters .chip').forEach(b => {
      b.onclick = () => {
        NEWS_QUICK_FILTER = b.dataset.qf;
        document.querySelectorAll('#newsQuickFilters .chip').forEach(x => x.classList.toggle('on', x === b));
        renderNoticiasFeed();
      };
    });

    const inp = $('#newsSearchInput');
    inp.oninput = () => {
      if (inp.value.includes(',')) {
        _addSearchTag(inp.value);
        inp.value = '';
      } else {
        renderNoticiasFeed();
      }
    };
    inp.onkeydown = ev => {
      if (ev.key === 'Enter' && inp.value.trim()) {
        ev.preventDefault();
        _addSearchTag(inp.value);
        inp.value = '';
      } else if (ev.key === 'Backspace' && !inp.value && NEWS_SEARCH_TAGS.length) {
        NEWS_SEARCH_TAGS.pop();
        _renderSearchTags();
        renderNoticiasFeed();
      }
    };
    $('#newsMatchModeBtn').onclick = () => {
      NEWS_PREFS.exactMatch = !NEWS_PREFS.exactMatch;
      _saveNewsPrefs();
      renderNoticiasFeed();
    };
    $('#newsClearFilterBtn').onclick = () => {
      NEWS_ACTIVE_THEME = null; NEWS_QUICK_FILTER = 'ALL'; NEWS_SEARCH_TAGS = [];
      $('#newsSearchInput').value = '';
      _renderSearchTags();
      document.querySelectorAll('#newsQuickFilters .chip').forEach(x => x.classList.toggle('on', x.dataset.qf === 'ALL'));
      _renderDriversPanel(); renderNoticiasFeed();
    };

    document.querySelectorAll('#newsHistPresets .chip').forEach(b => {
      b.onclick = () => _loadNewsHistory(b.dataset.hist);
    });
    $('#newsHistApplyBtn').onclick = () => {
      const f = $('#newsHistFrom').value, t = $('#newsHistTo').value;
      if (!f && !t) return;
      const fIso = f ? `${f}:00-03:00` : null;
      const tIso = t ? `${t}:59-03:00` : null;
      _loadNewsHistory('CUSTOM', fIso, tIso, `${f ? f.replace('T', ' ') : '...'} até ${t ? t.replace('T', ' ') : 'agora'}`);
    };
    $('#newsBackLiveBtn').onclick = () => _loadNewsHistory('LIVE');

    const rModal = $('#newsReaderModal');
    $('#newsReaderCloseBtn').onclick = () => { rModal.hidden = true; };
    rModal.onclick = ev => { if (ev.target === rModal) rModal.hidden = true; };
    document.querySelectorAll('#newsReaderStyles .chip').forEach(b => {
      b.onclick = () => { NEWS_PREFS.readerStyle = b.dataset.rst; _saveNewsPrefs(); _applyReaderStyle(); };
    });
    $('#newsReaderSize').oninput = ev => { NEWS_PREFS.readerSize = Number(ev.target.value) || 15; _saveNewsPrefs(); _applyReaderStyle(); };
    $('#newsReaderBoldBtn').onclick = () => { NEWS_PREFS.readerBold = !NEWS_PREFS.readerBold; _saveNewsPrefs(); _applyReaderStyle(); };

    const sModal = $('#newsSettingsModal');
    $('#newsSettingsBtn').onclick = () => { _renderSettingsLists(); sModal.hidden = false; };
    $('#newsSettingsCloseBtn').onclick = () => { sModal.hidden = true; };
    sModal.onclick = ev => { if (ev.target === sModal) sModal.hidden = true; };
    document.querySelectorAll('#newsCfgTabs .chip').forEach(b => {
      b.onclick = () => {
        const tab = b.dataset.ctab;
        document.querySelectorAll('#newsCfgTabs .chip').forEach(x => x.classList.toggle('on', x === b));
        $('#newsCfgPaneMarcadores').hidden = tab !== 'marcadores';
        $('#newsCfgPaneBloqueios').hidden = tab !== 'bloqueios';
        $('#newsCfgPaneSom').hidden = tab !== 'som';
      };
    });
    const addMarker = (wordsStr, bg, fg) => {
      const words = String(wordsStr || '').split(',').map(s => s.trim()).filter(Boolean);
      if (!words.length) return;
      NEWS_PREFS.markers = [{ words, bg, fg }, ...(NEWS_PREFS.markers || [])].slice(0, 20);
      _saveNewsPrefs(); _renderSettingsLists(); renderNoticiasFeed();
    };
    $('#newsMkAddBtn').onclick = () => {
      addMarker($('#newsMkWords').value, $('#newsMkBg').value, $('#newsMkFg').value);
      $('#newsMkWords').value = '';
    };
    document.querySelectorAll('[data-mkpreset]').forEach(b => {
      b.onclick = () => {
        const p = b.dataset.mkpreset;
        if (p === 'bc') addMarker('copom, selic, fed, fomc, powell, galipolo, juros', '#dbeafe', '#1e40af');
        else if (p === 'fiscal') addMarker('fiscal, arcabouco, haddad, tesouro, ptax, dolar, wdofut', '#dcfce7', '#166534');
        else if (p === 'trump') addMarker('trump, tarifa, tarifas, sancoes, hormuz, guerra', '#fee2e2', '#991b1b');
      };
    });
    $('#newsBlkAddBtn').onclick = () => {
      const val = ($('#newsBlkInput').value || '').trim();
      if (!val) return;
      if (!(NEWS_PREFS.blocks || []).includes(val)) {
        NEWS_PREFS.blocks = [val, ...(NEWS_PREFS.blocks || [])].slice(0, 100);
        _saveNewsPrefs(); _renderSettingsLists(); _renderDriversPanel(); renderNoticiasFeed();
      }
      $('#newsBlkInput').value = '';
    };
    $('#newsSoundTone').onchange = ev => { NEWS_PREFS.soundTone = ev.target.value; _saveNewsPrefs(); _newsBeep(false, true); };
    $('#newsSoundVol').onchange = ev => { NEWS_PREFS.soundVol = Number(ev.target.value) || 0.09; _saveNewsPrefs(); _newsBeep(false, true); };
    $('#newsSoundTestBtn').onclick = () => _newsBeep(true, true);
    $('#newsVoiceSelect').onchange = ev => { NEWS_PREFS.voiceName = ev.target.value; _saveNewsPrefs(); };
    $('#newsVoiceRate').oninput = ev => {
      NEWS_PREFS.voiceRate = Number(ev.target.value) || 1.10;
      $('#newsVoiceRateLbl').textContent = `${NEWS_PREFS.voiceRate.toFixed(2)}x`;
      _saveNewsPrefs();
    };
    $('#newsVoiceLevel').onchange = ev => { NEWS_PREFS.voiceLevel = ev.target.value; _saveNewsPrefs(); };
    $('#newsVoiceTestBtn').onclick = () => _newsSpeak({ fonte: 'Visão Macro', titulo: 'Teste de voz do Squawk de notícias em tempo real.' }, true);

    if ('speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = _populateVoicesSelect;
    }
    document.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') {
        if (!rModal.hidden) rModal.hidden = true;
        if (!sModal.hidden) sModal.hidden = true;
      }
    });

    setInterval(() => {
      if (document.hidden || NEWS_HIST_MODE !== 'LIVE') return;
      const sseOk = NEWS_SSE && NEWS_SSE.readyState === 1;
      if (ACTIVE_VIEW !== 'noticias') {
        if (sseOk) return;
        if (Date.now() - NEWS_LAST_POLL_TS >= 120000) { NEWS_LAST_POLL_TS = Date.now(); fetchNoticiasInitial(true); }
        return;
      }
      const gap = sseOk ? 90000 : 15000;
      if (Date.now() - NEWS_LAST_POLL_TS >= gap) { NEWS_LAST_POLL_TS = Date.now(); fetchNoticiasInitial(true); }
    }, 5000);
  }
  _renderSearchTags();
  _applyNewsVisualPrefs();
  initNoticiasRealtime(); _renderBriefCard(); _renderDriversPanel(); renderNoticiasFeed();
}

/* ============ Bootstrap ============ */
function formatUserBadge(user, perms) {
  if (IS_ADMIN) return '<span class="role-tag role-admin">Admin</span>';
  const shorts = PERM_DEFS.filter(p => perms.includes(p.key)).map(p => p.short);
  const tagCls = perms.includes('operacional') ? 'role-operacional' : 'role-macro';
  return `<span class="role-tag ${tagCls}">${esc(shorts.join(' · ') || 'Personalizado')}</span>`;
}
async function startPortalWithUser(user) {
  CURRENT_USER = user;
  IS_ADMIN = Boolean(user.isAdmin || user.role === 'admin');
  IS_GUEST = Boolean(user.isGuest || user.role === 'guest');
  const perms = IS_ADMIN
    ? ['macro_br', 'macro_eua', 'boletim', 'noticias', 'operacional', 'monitor']
    : (Array.isArray(user.permissions) && user.permissions.length
        ? user.permissions
        : (user.role === 'operacional' ? ['macro_br', 'macro_eua', 'boletim', 'noticias', 'operacional', 'monitor'] : ['macro_br', 'macro_eua', 'boletim', 'noticias']));
  CURRENT_USER.permissions = perms;
  CAN_MACRO_BR = IS_ADMIN || perms.includes('macro_br');
  CAN_MACRO_EUA = IS_ADMIN || perms.includes('macro_eua');
  CAN_BOLETIM = IS_ADMIN || perms.includes('boletim');
  CAN_OP = IS_ADMIN || perms.includes('operacional');
  CAN_MONITOR = IS_ADMIN || perms.includes('monitor');
  CAN_NOTICIAS = IS_ADMIN || perms.includes('noticias') || perms.includes('macro_br');

  document.documentElement.classList.remove('static-boot');
  $('#staticLoginScreen').hidden = true;
  if ($('#pwModalBtn')) $('#pwModalBtn').hidden = (STATIC_MODE || IS_GUEST);

  if (IS_GUEST) {
    if ($('#userPill')) $('#userPill').hidden = true;
    if ($('#logoutBtn')) {
      $('#logoutBtn').textContent = 'Entrar';
      $('#logoutBtn').className = 'btn sm primary';
    }
  } else {
    if ($('#userPill')) { $('#userPill').hidden = false; $('#userPill').innerHTML = `<span>${esc(CURRENT_USER.displayName)}</span>${formatUserBadge(CURRENT_USER, perms)}`; }
    if ($('#logoutBtn')) {
      $('#logoutBtn').textContent = 'Sair';
      $('#logoutBtn').className = 'btn sm';
    }
  }

  const toggleMod = (tabSel, viewSel, ok) => {
    const t = tabSel ? $(tabSel) : null;
    const v = viewSel ? $(viewSel) : null;
    if (ok) {
      if (t) t.hidden = false;
    } else if (IS_GUEST) {
      if (t) t.hidden = true;
      if (v) v.hidden = true;
    } else {
      if (t) t.remove();
      if (v) v.remove();
    }
  };
  toggleMod('#tabMacroBr', '#view-macro', CAN_MACRO_BR || CAN_MACRO_EUA);
  if ($('#tabMacroEua')) { $('#tabMacroEua').hidden = true; $('#tabMacroEua').style.display = 'none'; }
  if (typeof syncMacroSubVisibility === 'function') syncMacroSubVisibility();
  toggleMod('#tabBoletim', '#view-boletim', CAN_BOLETIM || CAN_OP);
  if ($('#tabOperacional')) $('#tabOperacional').hidden = true;
  if ($('#view-operacional')) $('#view-operacional').hidden = true;
  if ($('#opSummary')) $('#opSummary').hidden = !CAN_OP;
  if ($('#opUnifiedShell')) $('#opUnifiedShell').hidden = !(CAN_OP && !CAN_BOLETIM);
  if ($('#macroUnifiedShell')) $('#macroUnifiedShell').hidden = !CAN_BOLETIM;
  if ($('#bolLayout')) $('#bolLayout').hidden = !CAN_BOLETIM;
  toggleMod('#tabNoticias', '#view-noticias', CAN_NOTICIAS);
  toggleMod('#tabMonitor', '#view-monitor', CAN_MONITOR);
  toggleMod('#tabAdmin', '#view-admin', IS_ADMIN);

  const firstView = firstAllowedView();
  ACTIVE_VIEW = firstView;
  document.querySelectorAll('.mod-tab').forEach(b => b.classList.toggle('active', b.dataset.view === firstView));
  ['macro', 'eua', 'boletim', 'noticias', 'operacional', 'monitor', 'admin'].forEach(v => {
    const el = $('#view-' + v);
    if (el) el.hidden = (v !== firstView);
  });

  if (firstView === 'macro') {
    await reloadMacro(false);
  } else if (firstView === 'eua') {
    await reloadMacroUS(false);
  } else if (firstView === 'monitor') {
    switchView('monitor');
  } else if (firstView === 'boletim' || firstView === 'operacional' || firstView === 'admin') {
    await ensureBulletinsLoaded();
    switchView(firstView);
  }

  // Pré-carrega os demais módulos permitidos em segundo plano sem travar a abertura
  setTimeout(() => {
    if (CAN_MACRO_BR && !BR_LOADED) reloadMacro(false);
    if (CAN_MACRO_EUA && !US_LOADED) reloadMacroUS(false);
    if ((CAN_BOLETIM || CAN_OP) && !BULLETINS_LOADED) ensureBulletinsLoaded();
    if (CAN_NOTICIAS) initNoticiasRealtime();
  }, 120);
}

async function activateStaticSession(sess) {
  STATIC_K_INDEX = sess.kIndex ? await importAesGcm(hexToBytes(sess.kIndex)) : null;
  STATIC_K_BOLETIM = sess.kBoletim ? await importAesGcm(hexToBytes(sess.kBoletim)) : null;
  STATIC_K_OP = sess.kOp ? await importAesGcm(hexToBytes(sess.kOp)) : null;
  await startPortalWithUser(sess.user);
}

function showStaticLoginGate() {
  document.documentElement.classList.add('static-boot');
  const scr = $('#staticLoginScreen');
  scr.hidden = false;
  const backBtn = $('#stBackGuestBtn');
  if (backBtn) {
    backBtn.onclick = () => {
      document.documentElement.classList.remove('static-boot');
      scr.hidden = true;
    };
  }
  const form = $('#staticLoginForm');
  const errEl = $('#staticLoginErr');
  const btn = $('#stSubmitBtn');
  form.onsubmit = async ev => {
    ev.preventDefault();
    errEl.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Verificando chaves…';
    try {
      await staticAttemptLogin($('#stUser').value, $('#stPass').value);
      window.location.reload();
    } catch (e) {
      errEl.textContent = (e && e.message) ? e.message : 'Erro ao autenticar.';
      errEl.hidden = false;
      btn.disabled = false;
      btn.textContent = 'Entrar no portal';
    }
  };
}

async function boot() {
  if (STATIC_MODE) {
    try {
      const restored = await staticTryRestoreSession();
      if (restored) {
        await activateStaticSession(restored);
        return;
      }
    } catch {}
    await startPortalWithUser({
      username: 'guest',
      displayName: 'Acesso livre',
      role: 'guest',
      isAdmin: false,
      isGuest: true,
      permissions: ['monitor', 'noticias']
    });
    return;
  }
  const meRes = await apiFetch('/api/auth/me');
  const meData = await meRes.json();
  await startPortalWithUser(meData.user);
}
boot();

(function _bindNewsRefreshFix() {
  const attach = () => {
    const btn = document.getElementById('newsRefreshBtn');
    if (!btn || btn.dataset.refreshFixed) return;
    btn.dataset.refreshFixed = '1';
    const origOnclick = btn.onclick;
    btn.onclick = async (ev) => {
      if (btn.disabled) return;
      const origTxt = btn.textContent;
      btn.disabled = true;
      btn.textContent = '\u21bb Atualizando\u2026';
      try {
        if (typeof loadNoticias === 'function') {
          await loadNoticias(true);
        } else if (typeof fetchNoticias === 'function') {
          await fetchNoticias(true);
        } else if (typeof origOnclick === 'function') {
          await origOnclick.call(btn, ev);
        } else if (typeof initNoticiasView === 'function') {
          await initNoticiasView(true);
        }
        btn.textContent = '\u2713 Atualizado';
      } catch (e) {
        btn.textContent = '\u26a0 Tente novamente';
      } finally {
        setTimeout(() => { btn.disabled = false; btn.textContent = origTxt || '\u21bb Atualizar'; }, 1200);
      }
    };
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach);
  else attach();
  setTimeout(attach, 400);
})();

