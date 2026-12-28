/* ============ Core Helpers ============ */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
const nf = (v, d = 2) => v == null || isNaN(v) ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (v, d = 2) => nf(v, d) + '%';
const sgn = (v, d = 2) => (v > 0 ? '+' : '') + nf(v, d);
const MESES = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const fmtMes = d => `${MESES[d.getMonth()]}/${String(d.getFullYear()).slice(2)}`;
const fmtMesAno = d => `${MESES[d.getMonth()]}/${d.getFullYear()}`;
const fmtDiaMes = d => `${String(d.getDate()).padStart(2,'0')}/${MESES[d.getMonth()]}`;
const fmtDia = d => `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
const fmtISOBr = s => /^\d{4}-\d{2}-\d{2}/.test(s || '') ? `${s.slice(8,10)}/${s.slice(5,7)}/${s.slice(0,4)}` : (s || '—');
const fmtYM = ym => { const [y, m] = String(ym).split('-').map(Number); return `${MESES[(m||1)-1]}/${y}`; };
const brDate = d => fmtDia(d);
const isoDate = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const parseISO = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const parseBR = s => { const [d, m, y] = String(s).split('/').map(Number); return new Date(y, m - 1, d); };
const last = a => a[a.length - 1];
const previous = (a, n = 1) => a.length > n ? a[a.length - 1 - n] : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let today = new Date();
const monthsAgo = n => new Date(today.getFullYear(), today.getMonth() - n, 1);
const minDailyDate = () => {
  const y = today.getFullYear() - 10;
  const base = (today.getMonth() === 1 && today.getDate() === 29) ? new Date(y, 2, 1) : new Date(y, today.getMonth(), today.getDate());
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + 2);
};

const STATIC_MODE = window.PORTAL_STATIC_MODE === true;
const GH_SESS_KEY = 'portal:gh_session:v2';
let STATIC_AUTH = null;
let STATIC_K_INDEX = null;
let STATIC_K_BOLETIM = null;
let STATIC_K_OP = null;
let STATIC_INDEX = null;
let STATIC_FRAME_CACHE = {};

const PERM_DEFS = [
  { key: 'monitor', label: 'Monitor Macro (Home)', short: 'Monitor', view: 'monitor' },
  { key: 'macro_br', label: 'Macro & Carry (BR)', short: 'BR', view: 'macro' },
  { key: 'macro_eua', label: 'Macro & Carry (EUA)', short: 'EUA', view: 'eua' },
  { key: 'boletim', label: 'Boletim Diário (Macro)', short: 'Macro', view: 'boletim' },
  { key: 'operacional', label: 'Boletim Diário (Operacional)', short: 'DOLFUT', view: 'operacional' },
  { key: 'noticias', label: 'Últimas Notícias', short: 'Notícias', view: 'noticias' }
];
let CURRENT_USER = null;
let CAN_MACRO_BR = false;
let CAN_MACRO_EUA = false;
let CAN_BOLETIM = false;
let CAN_NOTICIAS = false;
let CAN_OP = false;
let CAN_MONITOR = false;
let IS_ADMIN = false;
let IS_GUEST = false;
let ACTIVE_VIEW = 'monitor';
let ALL_BULLETINS = [];
let FILTERED_BULLETINS = [];
let SELECTED_DATE = null;
let LOADED_MACRO_FRAME_DATE = null;
let LOADED_OP_FRAME_DATE = null;
let FULL_API_KEY = '';
let KEY_VISIBLE = false;
window.MACRO_SNAPSHOT = null;
window.MACRO_EUA_SNAPSHOT = null;
let BR_LOADED = false;
let BR_PROMISE = null;
let US_LOADED = false;
let US_PROMISE = null;
let BULLETINS_LOADED = false;
let BULLETINS_PROMISE = null;

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
function bytesToHex(u8) {
  return Array.from(u8, b => b.toString(16).padStart(2, '0')).join('');
}
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return bytesToHex(new Uint8Array(buf));
}
async function derivePbkdf2(password, saltHex, iters) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: iters, hash: 'SHA-256' }, base, 256);
  return new Uint8Array(bits);
}
async function hmacSha256(keyBytes, label) {
  const k = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(label));
  return new Uint8Array(sig);
}
async function importAesGcm(keyBytes) {
  return crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
}
async function decryptAesGcmBytes(cryptoKey, blobBytes) {
  const iv = blobBytes.slice(0, 12);
  const ct = blobBytes.slice(12);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv, tagLength: 128 }, cryptoKey, ct);
}
async function gunzipText(arrayBuf) {
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([arrayBuf]).stream().pipeThrough(ds);
  return new Response(stream).text();
}
async function fetchAndDecryptText(relUrl, cryptoKey) {
  const r = await fetch(relUrl, { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const ab = await r.arrayBuffer();
  const plain = await decryptAesGcmBytes(cryptoKey, new Uint8Array(ab));
  return gunzipText(plain);
}
async function loadStaticAuth() {
  const r = await fetch('./data/auth.json?t=' + Date.now(), { cache: 'no-cache' });
  if (!r.ok) throw new Error('Falha ao carregar autenticação (' + r.status + ').');
  STATIC_AUTH = await r.json();
  return STATIC_AUTH;
}
async function staticAttemptLogin(username, password) {
  const auth = await loadStaticAuth();
  const uid = await sha256Hex('mb-user:' + String(username || '').trim().toLowerCase());
  const entry = (auth.users || []).find(u => u.uid === uid);
  if (!entry) throw new Error('Usuário ou senha inválidos (ou conta bloqueada).');
  const dk = await derivePbkdf2(password, entry.salt, entry.iters || 260000);
  let profile;
  try {
    const kwProfile = await importAesGcm(await hmacSha256(dk, 'wrap-profile'));
    const plainProfile = await decryptAesGcmBytes(kwProfile, b64ToBytes(entry.wrapProfile));
    profile = JSON.parse(new TextDecoder().decode(plainProfile));
  } catch {
    throw new Error('Usuário ou senha inválidos (ou conta bloqueada).');
  }
  let kBoletimHex = null;
  if (entry.wrapBoletim) {
    const kwBol = await importAesGcm(await hmacSha256(dk, 'wrap-boletim'));
    const plainBol = await decryptAesGcmBytes(kwBol, b64ToBytes(entry.wrapBoletim));
    kBoletimHex = bytesToHex(new Uint8Array(plainBol));
  }
  let kOpHex = null;
  if (entry.wrapOp) {
    const kwOp = await importAesGcm(await hmacSha256(dk, 'wrap-op'));
    const plainOp = await decryptAesGcmBytes(kwOp, b64ToBytes(entry.wrapOp));
    kOpHex = bytesToHex(new Uint8Array(plainOp));
  }
  const sess = {
    keyId: auth.keyId,
    kIndex: profile.kIndex || null,
    kBoletim: kBoletimHex,
    kOp: kOpHex,
    user: profile.user,
    exp: Date.now() + 7 * 86400 * 1000
  };
  try { localStorage.setItem(GH_SESS_KEY, JSON.stringify(sess)); } catch {}
  return sess;
}
async function staticTryRestoreSession() {
  const auth = await loadStaticAuth();
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(GH_SESS_KEY) || 'null'); } catch {}
  if (!raw || !raw.user || raw.keyId !== auth.keyId || !raw.exp || raw.exp <= Date.now()) {
    try { localStorage.removeItem(GH_SESS_KEY); } catch {}
    return null;
  }
  return raw;
}

async function apiFetch(url, opts = {}) {
  const r = await fetch(url, { credentials: 'same-origin', ...opts });
  if (!STATIC_MODE && r.status === 401) {
    window.location.href = '/login';
    throw new Error('Sessão expirada.');
  }
  return r;
}

/* ============ Theme Sync (Shell + Iframes) ============ */
function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}
const FRAME_THEME_OVERRIDE_CSS = `html, body {
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif !important;
  -webkit-font-smoothing: antialiased;
}
body, button, input, select, textarea, table, th, td, h1, h2, h3, h4, p, li, a, code, pre,
.hdr-title, .hdr-sub, .part-hdr, .sec-hdr-dark, .portal-subbar, .wdo-pill, .hero-metric, .legend-bar {
  font-family: inherit !important;
}
.num, table, th, td, .hero-metric, .wdo-pill, .bridge-levels {
  font-variant-numeric: tabular-nums;
}
html, body {
  overflow-x: hidden !important;
  background: var(--bg-page, var(--bg, #f1f5f9)) !important;
  color: var(--text-main, var(--ink, #0f172a));
}
.portal-subbar {
  background: var(--bg-card, var(--surface, var(--card, #ffffff))) !important;
  border-color: var(--border-color, var(--border, #cbd5e1)) !important;
  color: var(--text-main, var(--ink, #0f172a)) !important;
}
.portal-subbar a, .portal-subbar button {
  background: transparent !important;
  border-color: var(--border-color, var(--border, #cbd5e1)) !important;
  color: var(--text-main, var(--ink, #0f172a)) !important;
}
html[data-theme="dark"], html[data-theme="dark"] body {
  --bg-page: #090d16;
  --bg-card: #111827;
  --bg-subtle: #1e293b;
  --text-main: #f1f5f9;
  --text-muted: #94a3b8;
  --border-color: #334155;
  --bg: #090d16;
  --surface: #111827;
  --card: #111827;
  --ink: #f1f5f9;
  --text: #f1f5f9;
  --border: #334155;
  background: #090d16 !important;
  color: #f1f5f9 !important;
}
html[data-theme="dark"] .portal-subbar {
  background: #111827 !important;
  border-color: #334155 !important;
  color: #f1f5f9 !important;
}
html[data-theme="dark"] .portal-subbar a,
html[data-theme="dark"] .portal-subbar button {
  background: #1e293b !important;
  border-color: #334155 !important;
  color: #e2e8f0 !important;
}
html[data-theme="dark"] .portal-subbar a:hover,
html[data-theme="dark"] .portal-subbar button:hover {
  border-color: #60a5fa !important;
  color: #60a5fa !important;
}`;
function _applyFrameThemeCss(fr) {
  if (!fr) return;
  const theme = currentTheme();
  try {
    const doc = fr.contentDocument || (fr.contentWindow && fr.contentWindow.document);
    if (!doc || !doc.documentElement) return;
    doc.documentElement.setAttribute('data-theme', theme);
    if (doc.head) {
      let st = doc.getElementById('portal-frame-theme-fix');
      if (!st) {
        st = doc.createElement('style');
        st.id = 'portal-frame-theme-fix';
        st.textContent = FRAME_THEME_OVERRIDE_CSS;
        doc.head.appendChild(st);
      }
    }
  } catch {}
}
function _injectHtmlThemeCss(rawHtml, theme) {
  let out = rawHtml.replace(/<html\b([^>]*)>/i, (_, attrs) => `<html${attrs.replace(/\sdata-theme="[^"]*"/i, '')} data-theme="${theme}">`);
  const tag = `<style id="portal-frame-theme-fix">${FRAME_THEME_OVERRIDE_CSS}  /* ===== Aba Notícias ao Vivo, Drivers & Brief 08h30 ===== */
  .static-boot #view-noticias { display: none !important; }
  .news-tab-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--error); margin-left: 5px; vertical-align: middle; animation: newsPulse 1.6s infinite; }
  @keyframes newsPulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: .45; transform: scale(1.25); } }
  .news-brief-card { background: var(--card); border: 1px solid var(--card-border); border-left: 4px solid var(--primary); border-radius: 14px; padding: 14px 16px; margin-bottom: 14px; }
    .news-brief-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
  @media (max-width: 900px) { .news-brief-grid { grid-template-columns: 1fr; } }
  .news-brief-col { background: var(--card-soft); border: 1px solid var(--card-border); border-top: 3px solid var(--primary); border-radius: 10px; padding: 11px 13px; }
  .news-brief-col.br { border-top-color: var(--success); }
  .news-brief-col.ext { border-top-color: var(--warning); }
  .news-brief-col-h { font-size: 12.5px; font-weight: 700; margin-bottom: 6px; color: var(--fg); display: flex; align-items: center; gap: 6px; }
  .news-brief-col-p { margin: 0; font-size: 13px; line-height: 1.52; color: var(--fg); }
  .news-brief-callout { margin-top: 10px; padding: 10px 13px; border-radius: 10px; background: var(--primary-soft); border: 1px solid var(--card-border); border-left: 3px solid var(--primary); font-size: 13px; line-height: 1.5; color: var(--fg); }
    .news-brief-resumo { margin: 8px 0 10px; font-size: 13.5px; line-height: 1.52; color: var(--fg); background: var(--card-soft); border: 1px solid var(--card-border); border-radius: 10px; padding: 10px 13px; }
  .news-brief-sub { font-size: 12px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: .03em; margin: 0 0 6px; }
  .news-brief-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .news-brief-li { display: flex; align-items: flex-start; gap: 8px; font-size: 13px; line-height: 1.44; color: var(--fg); }
  .news-brief-li .news-flag-svg { margin-top: 4px; }
  .news-brief-body { margin: 10px 0 0; font-size: 13.5px; line-height: 1.55; white-space: pre-line; color: var(--fg); }
  .news-drivers-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 10px; }
  @media (max-width: 960px) { .news-drivers-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 540px) { .news-drivers-grid { grid-template-columns: 1fr; } }
  .news-driver-btn { text-align: left; background: var(--card-soft); border: 1px solid var(--card-border); border-radius: 10px; padding: 9px 11px; transition: border-color .15s, background .15s, transform .1s; }
  .news-driver-btn:hover { border-color: var(--primary); transform: translateY(-1px); }
  .news-driver-btn.active { background: var(--primary-soft); border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
  .news-driver-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12.5px; font-weight: 650; }
  .news-driver-meta { display: flex; justify-content: space-between; font-size: 11px; color: var(--muted); margin-top: 4px; }
  .news-trending-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--card-border); font-size: 12px; }
  .news-list { display: flex; flex-direction: column; gap: 7px; }
  .news-item { background: var(--card); border: 1px solid var(--card-border); border-left: 4px solid var(--primary); border-radius: 11px; padding: 10px 14px; transition: border-color .15s, background .15s, box-shadow .15s; }
  .news-item:hover { border-color: var(--primary); box-shadow: 0 2px 10px rgba(15, 23, 42, .06); }
  .news-item.urgente { border-left-color: var(--error); background: linear-gradient(90deg, var(--error-soft) 0%, var(--card) 26%); }
  .news-item.fresh { animation: newsFlash 1.8s ease-out; }
  @keyframes newsFlash { 0% { background: var(--primary-soft); } 100% { background: var(--card); } }
  .news-meta { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--muted); margin-bottom: 5px; }
  .news-title { display: block; font-size: 15px; font-weight: 700; line-height: 1.35; letter-spacing: -0.01em; color: var(--fg); }
  .news-title:hover { color: var(--primary); text-decoration: underline; text-underline-offset: 2px; }
  .news-summary { margin: 4px 0 0; font-size: 12.6px; color: var(--muted); line-height: 1.44; }
  .news-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; }
  .news-tag { border: 1px solid var(--border); background: var(--card-soft); color: var(--muted); border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 600; cursor: pointer; }
  .news-tag:hover { border-color: var(--primary); color: var(--primary); }
  .news-flag-svg { display: inline-block; width: 16px; height: 11px; border-radius: 2px; vertical-align: -1px; box-shadow: 0 0 0 1px rgba(0, 0, 0, .14); flex-shrink: 0; }
  .news-open-link { display: inline-flex; align-items: center; gap: 3px; font-size: 11.5px; font-weight: 600; color: var(--muted); padding: 2px 7px; border-radius: 6px; text-decoration: none; white-space: nowrap; transition: color .15s, background .15s; }
  .news-open-link:hover { color: var(--primary); background: var(--primary-soft); }
</style>`;
  if (/<\/head>/i.test(out)) return out.replace(/<\/head>/i, tag + '</head>');
  return tag + out;
}
function broadcastTheme() {
  const theme = currentTheme();
  $('#themeBtn').textContent = theme === 'dark' ? '☀ Claro' : '☾ Escuro';
  const msgTarget = STATIC_MODE ? '*' : window.location.origin;
  ['#frame-macro', '#frame-operacional'].forEach(sel => {
    const fr = $(sel);
    if (!fr) return;
    _applyFrameThemeCss(fr);
    if (fr.contentWindow) {
      try { fr.contentWindow.postMessage({ type: 'portal-theme', theme }, msgTarget); } catch {}
    }
  });
}
$('#themeBtn').onclick = () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('portal:theme', next);
  broadcastTheme();
  if (typeof refreshMonitorTheme === 'function') refreshMonitorTheme();
};
broadcastTheme();

window.addEventListener('message', ev => {
  const validWins = ['#frame-macro', '#frame-operacional']
    .map(sel => { const f = $(sel); return f ? f.contentWindow : null; })
    .filter(Boolean);
  if (!ev.data || !validWins.includes(ev.source)) return;
  const map = { macro: '#frame-macro', operacional: '#frame-operacional' };
  const fr = $(map[ev.data.kind] || '#frame-macro');
  if (!fr) return;
  if (ev.data.type === 'portal-frame-height' && typeof ev.data.height === 'number') {
    fr.style.height = Math.max(620, Math.ceil(ev.data.height)) + 'px';
  } else if (ev.data.type === 'portal-frame-scroll' && typeof ev.data.offsetTop === 'number') {
    const top = window.scrollY + fr.getBoundingClientRect().top + ev.data.offsetTop - 70;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }
});

/* ============ View Switching ============ */
function firstAllowedView() {
  const order = [
    ['monitor', CAN_MONITOR],
    ['macro', CAN_MACRO_BR || CAN_MACRO_EUA],
    ['boletim', CAN_BOLETIM || CAN_OP],
    ['noticias', CAN_NOTICIAS],
    ['admin', IS_ADMIN]
  ];
  const hit = order.find(([, ok]) => ok);
  return hit ? hit[0] : 'macro';
}
function isViewAllowed(view) {
  if (view === 'macro') return CAN_MACRO_BR || CAN_MACRO_EUA;
  if (view === 'eua') return CAN_MACRO_BR || CAN_MACRO_EUA;
  if (view === 'boletim') return CAN_BOLETIM || CAN_OP;
  if (view === 'noticias') return CAN_NOTICIAS;
  if (view === 'operacional') return CAN_BOLETIM || CAN_OP;
  if (view === 'monitor') return CAN_MONITOR;
  if (view === 'admin') return IS_ADMIN;
  return false;
}
function switchView(view, editionDate = null) {
  if (view === 'operacional') view = 'boletim';
  if (view === 'eua') { MACRO_SUB_VIEW = 'eua'; view = 'macro'; }
  if (!isViewAllowed(view)) return;
  ACTIVE_VIEW = view;
  document.querySelectorAll('.mod-tab').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  ['macro', 'eua', 'boletim', 'noticias', 'operacional', 'monitor', 'admin'].forEach(v => {
    const el = $('#view-' + v);
    if (el) el.hidden = (v !== view);
  });
  if (typeof syncMacroSubVisibility === 'function') syncMacroSubVisibility();
  if (editionDate) SELECTED_DATE = editionDate;
  if (view === 'macro') {
    const tks = [];
    if (CAN_MACRO_BR && !BR_LOADED) tks.push(reloadMacro(false));
    if (CAN_MACRO_EUA && !US_LOADED) tks.push(reloadMacroUS(false));
    if (tks.length) {
      Promise.all(tks).then(() => { if (typeof buildCarryTrade === 'function') buildCarryTrade(); });
    } else if (typeof buildCarryTrade === 'function') {
      buildCarryTrade();
    }
  } else if (view === 'boletim') {
    ensureBulletinsLoaded().then(() => {
      if (ACTIVE_VIEW === 'boletim') { renderBulletinList(); ensureBulletinFrame('macro'); }
    });
  } else if (view === 'operacional') {
    ensureBulletinsLoaded().then(() => {
      if (ACTIVE_VIEW === 'operacional') { syncOpControls(); ensureBulletinFrame('operacional'); }
    });
  } else if (view === 'noticias') {
    initNoticiasView();
  } else if (view === 'monitor') {
    initMonitorView();
  } else if (view === 'admin') {
    ensureBulletinsLoaded().then(() => {
      if (ACTIVE_VIEW === 'admin') loadAdmin();
    });
  }
  window.scrollTo({ top: 0, behavior: 'auto' });
  if (typeof syncSubnavActive === 'function') syncSubnavActive();
}
$('#brandHome').onclick = ev => { ev.preventDefault(); switchView(firstAllowedView()); };
document.querySelectorAll('.mod-tab').forEach(b => {
  b.onclick = () => switchView(b.dataset.view);
});

/* ============ Auth & Password Modal ============ */
$('#logoutBtn').onclick = async () => {
  if (IS_GUEST) {
    if (STATIC_MODE) {
      showStaticLoginGate();
    } else {
      window.location.href = '/login';
    }
    return;
  }
  if (STATIC_MODE) {
    try { localStorage.removeItem(GH_SESS_KEY); } catch {}
    window.location.reload();
    return;
  }
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  window.location.href = '/';
};
const pwDialog = $('#pwDialog');
const closePw = () => { pwDialog.close(); $('#pwForm').reset(); $('#pwMsg').hidden = true; };
$('#pwModalBtn').onclick = () => pwDialog.showModal();
$('#pwCancel').onclick = closePw;
$('#pwCancelX').onclick = closePw;
$('#pwForm').onsubmit = async ev => {
  ev.preventDefault();
  const msg = $('#pwMsg');
  msg.hidden = true;
  const r = await apiFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword: $('#pwCur').value, newPassword: $('#pwNew').value })
  });
  const d = await r.json().catch(() => ({}));
  msg.hidden = false;
  if (!r.ok) {
    msg.className = 'toast err';
    msg.textContent = d.error || 'Erro ao alterar senha.';
    return;
  }
  msg.className = 'toast ok';
  msg.textContent = 'Senha alterada com sucesso!';
  $('#pwForm').reset();
  setTimeout(closePw, 900);
};

