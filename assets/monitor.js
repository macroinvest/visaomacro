/* ============ Monitor Macro Engine ============ */
let MONITOR_INITED = false;
let MONITOR_CLOCK_TIMER = null;
let MONITOR_DATA_TIMER = null;
let MON_AUTO_6L = true;
let MON_CURRENT_CHART_MODE = 'split';
let MON_LWC_PROMISE = null;
const MON_SCAN_TICKERS = [
  'TVC:DJI', 'TVC:SPX', 'TVC:NDX', 'TVC:RUT', 'TVC:VIX', 'CBOT_MINI:YM1!', 'CME_MINI:ES1!', 'CME_MINI:NQ1!', 'CME_MINI:RTY1!', 'EUREX:FESX1!', 'SGX:CN1!', 'CME:6L1!', 'BMFBOVESPA:WDO1!', 'BMFBOVESPA:WIN1!', 'TVC:SX5E', 'FTSE:UKX', 'TVC:CAC40', 'XETR:DAX', 'TVC:FTMIB', 'SIX:SMI', 'OMXSTO:OMXS30', 'RUS:IRUS', 'TVC:NI225', 'KRX:KOSPI', 'HSI:HSI', 'TWSE:IX0001', 'SSE:000001', 'NYMEX:CL1!', 'ICEEUR:BRN1!', 'COMEX:GC1!', 'COMEX:SI1!', 'COMEX:HG1!', 'SGX:FEF1!', 'NYMEX:NG1!', 'CBOT:ZC1!', 'CBOT:ZS1!', 'ICEUS:KC1!', 'TVC:US10Y', 'TVC:US30Y', 'TVC:DXY', 'FX_IDC:EURUSD', 'FX_IDC:USDJPY', 'FX_IDC:GBPUSD', 'FX_IDC:USDCAD', 'FX_IDC:USDSEK', 'FX_IDC:USDCHF', 'FX_IDC:USDBRL', 'FX_IDC:USDMXN', 'FX_IDC:USDZAR', 'FX:AUDUSD', 'BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'BINANCE:SOLUSDT', 'AMEX:EWZ'
];
function _monTheme() {
  if (typeof currentTheme === 'function') return currentTheme();
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}
let MON_6L_TF = '5';
let MON_6L_STYLE = 'area';
let MON_BARS_CACHE = {};
let MON_EWZ_MODE = 'canvas';
let MON_EWZ_TF = '5';
let MON_EWZ_STYLE = 'area';
let MON_LAST_SCAN_EWZ = null;
let MON_EWZ_FALLBACK_TMR = null;
let MON_CANVAS_RO = {};
let MON_LAST_FETCH_BY_KEY = {};
let MON_LAST_SCAN_BY_KEY = {};
let MON_LAST_STATIC_CHARTS_TS = 0;

function _saveBarsCache() {
  try { localStorage.setItem('mon:bars_cache_v2', JSON.stringify(MON_BARS_CACHE)); } catch {}
}
function _loadBarsCache() {
  try {
    const raw = localStorage.getItem('mon:bars_cache_v2');
    const obj = raw ? JSON.parse(raw) : null;
    if (obj && typeof obj === 'object') MON_BARS_CACHE = Object.assign({}, obj, MON_BARS_CACHE);
  } catch {}
}

function _drawCandleChart(containerId, rawBars, opts) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (MON_CANVAS_RO[containerId]) {
    try { MON_CANVAS_RO[containerId].disconnect(); } catch {}
    delete MON_CANVAS_RO[containerId];
  }
  const bars = (Array.isArray(rawBars) ? rawBars : []).filter(b => Array.isArray(b) && b.length >= 5 && Number(b[1]) > 0);
  if (!bars.length) {
    el.innerHTML = '<div style="padding:14px;font-size:12px;color:var(--muted);">Aguardando dados de ' + esc(opts.symbol || '') + '...</div>';
    return;
  }

  const vis = bars.slice(-115);
  el.innerHTML = '';
  el.style.position = 'relative';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;';
  const tip = document.createElement('div');
  tip.style.cssText = 'position:absolute;top:6px;left:8px;font:12px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-variant-numeric:tabular-nums;pointer-events:none;padding:2px 7px;border-radius:4px;background:var(--card);border:1px solid var(--border);color:var(--fg);opacity:.94;z-index:2;';
  el.appendChild(canvas);
  el.appendChild(tip);

  const dec = opts.dec || 5;
  const style = opts.style || 'area';
  const isArea = (style === 'area');
  const isDaily = (opts.tf === '1D');
  const fmtT = ts => {
    const dt = new Date(Number(ts) * 1000);
    return isDaily
      ? dt.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' })
      : dt.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false });
  };
  const fmtFull = ts => new Date(Number(ts) * 1000).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });

  let lastW = 0;
  const render = (hoverIdx) => {
    const w = Math.max(200, el.clientWidth || 620);
    const h = Math.max(200, el.clientHeight || 390);
    lastW = w;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const isDark = (_monTheme() === 'dark');
    const bg = isDark ? '#0f1622' : '#ffffff';
    const gridCol = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.07)';
    const txtCol = isDark ? '#94a3b8' : '#475569';
    const upCol = '#16a34a';
    const dnCol = '#dc2626';
    const areaCol = '#2563eb';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const pad = { top: 28, right: 66, bottom: 24, left: 8 };
    const pw = Math.max(80, w - pad.left - pad.right);
    const ph = Math.max(80, h - pad.top - pad.bottom);
    const priceH = isArea ? ph * 0.88 : ph * 0.80;
    const volTop = pad.top + priceH + 6;
    const volH = ph - priceH - 6;

    let minP = Infinity, maxP = -Infinity, maxV = 0;
    for (const b of vis) {
      const loVal = isArea ? b[4] : b[3];
      const hiVal = isArea ? b[4] : b[2];
      if (loVal < minP) minP = loVal;
      if (hiVal > maxP) maxP = hiVal;
      const v = b[5] || 0;
      if (v > maxV) maxV = v;
    }
    const span = (maxP - minP) || (maxP * 0.002) || 0.0005;
    minP -= span * 0.08;
    maxP += span * 0.08;
    const p2y = p => pad.top + ((maxP - p) / (maxP - minP)) * priceH;

    ctx.font = '10px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const p = minP + ((maxP - minP) * i) / steps;
      const y = Math.round(p2y(p)) + 0.5;
      ctx.strokeStyle = gridCol;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + pw, y);
      ctx.stroke();
      ctx.fillStyle = txtCol;
      ctx.fillText(Number(p).toFixed(dec), pad.left + pw + 5, y);
    }

    const stepW = pw / vis.length;
    const barW = Math.max(2, Math.min(9, stepW * 0.68));
    const labelEvery = Math.max(1, Math.floor(vis.length / 7));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let i = 0; i < vis.length; i += labelEvery) {
      const x = pad.left + (i + 0.5) * stepW;
      ctx.strokeStyle = gridCol;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, pad.top);
      ctx.lineTo(Math.round(x) + 0.5, pad.top + ph);
      ctx.stroke();
      ctx.fillStyle = txtCol;
      ctx.fillText(fmtT(vis[i][0]), x, pad.top + ph + 5);
    }

    if (isArea) {
      const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + priceH);
      grad.addColorStop(0, isDark ? 'rgba(37, 99, 235, 0.36)' : 'rgba(37, 99, 235, 0.24)');
      grad.addColorStop(1, 'rgba(37, 99, 235, 0.01)');

      ctx.beginPath();
      for (let i = 0; i < vis.length; i++) {
        const cx = pad.left + (i + 0.5) * stepW;
        const cy = p2y(vis[i][4]);
        if (i === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      }
      ctx.lineTo(pad.left + (vis.length - 0.5) * stepW, pad.top + priceH);
      ctx.lineTo(pad.left + 0.5 * stepW, pad.top + priceH);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i < vis.length; i++) {
        const cx = pad.left + (i + 0.5) * stepW;
        const cy = p2y(vis[i][4]);
        if (i === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      }
      ctx.strokeStyle = areaCol;
      ctx.lineWidth = 2;
      ctx.stroke();

      const lx = pad.left + (vis.length - 0.5) * stepW;
      const ly = p2y(vis[vis.length - 1][4]);
      ctx.beginPath();
      ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = areaCol;
      ctx.fill();
    } else {
      for (let i = 0; i < vis.length; i++) {
        const [, o, hi, lo, c, vol] = vis[i];
        const cx = pad.left + (i + 0.5) * stepW;
        const col = c >= o ? upCol : dnCol;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(cx) + 0.5, p2y(hi));
        ctx.lineTo(Math.round(cx) + 0.5, p2y(lo));
        ctx.stroke();

        const yO = p2y(o), yC = p2y(c);
        const yTop = Math.min(yO, yC);
        const bH = Math.max(1.5, Math.abs(yC - yO));
        ctx.fillStyle = col;
        ctx.fillRect(cx - barW / 2, yTop, barW, bH);

        if (maxV > 0 && vol > 0) {
          const vh = (vol / maxV) * volH;
          ctx.fillStyle = c >= o ? 'rgba(22,163,74,0.35)' : 'rgba(220,38,38,0.35)';
          ctx.fillRect(cx - barW / 2, volTop + (volH - vh), barW, vh);
        }
      }
    }

    const lastB = vis[vis.length - 1];
    const lastY = p2y(lastB[4]);
    const badgeCol = isArea ? areaCol : (lastB[4] >= lastB[1] ? upCol : dnCol);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = badgeCol;
    ctx.beginPath();
    ctx.moveTo(pad.left, lastY);
    ctx.lineTo(pad.left + pw, lastY);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = badgeCol;
    ctx.fillRect(pad.left + pw + 2, lastY - 8, 62, 16);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(Number(lastB[4]).toFixed(dec), pad.left + pw + 5, lastY);

    const idx = (hoverIdx >= 0 && hoverIdx < vis.length) ? hoverIdx : (vis.length - 1);
    const hb = vis[idx];
    if (hoverIdx >= 0 && hoverIdx < vis.length) {
      const hx = Math.round(pad.left + (idx + 0.5) * stepW) + 0.5;
      const hy = Math.round(p2y(hb[4])) + 0.5;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = isDark ? 'rgba(226,232,240,0.45)' : 'rgba(15,23,42,0.4)';
      ctx.beginPath();
      ctx.moveTo(hx, pad.top); ctx.lineTo(hx, pad.top + ph);
      ctx.moveTo(pad.left, hy); ctx.lineTo(pad.left + pw, hy);
      ctx.stroke();
      ctx.restore();
    }
    tip.textContent = `${opts.symbol} (${opts.tf}) · ${fmtFull(hb[0])} BRT · A:${Number(hb[1]).toFixed(dec)} M:${Number(hb[2]).toFixed(dec)} m:${Number(hb[3]).toFixed(dec)} F:${Number(hb[4]).toFixed(dec)}`;
  };

  render(-1);

  canvas.onmousemove = (ev) => {
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const pw = Math.max(80, (el.clientWidth || 620) - 74);
    const idx = Math.floor(((x - 8) / pw) * vis.length);
    render(Math.max(0, Math.min(vis.length - 1, idx)));
  };
  canvas.onmouseleave = () => render(-1);

  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => {
      const nw = el.clientWidth || 0;
      if (nw > 50 && Math.abs(nw - lastW) > 2) render(-1);
    });
    ro.observe(el);
    MON_CANVAS_RO[containerId] = ro;
  }
}

async function _loadSymbolBars(sym, tf, usSnap, forceApi) {
  _loadBarsCache();
  const key = sym + '|' + tf;
  if (usSnap && usSnap.cme6l) {
    _ingestBarsSnap(usSnap);
  }
  const nowMs = Date.now();
  const lastF = MON_LAST_FETCH_BY_KEY[key] || 0;
  const wantRemote = forceApi || !MON_BARS_CACHE[key] || (nowMs - lastF) >= 5000;
  if (wantRemote) {
    const apiBase = STATIC_MODE ? 'https://visaomacro-api.onrender.com/api/public-bars' : (IS_GUEST ? '/api/public-bars' : '/api/6l-bars');
    try {
      MON_LAST_FETCH_BY_KEY[key] = nowMs;
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tmr = ctrl ? setTimeout(() => ctrl.abort(), STATIC_MODE ? 5000 : 8000) : null;
      const respBars = await fetch(
        `${apiBase}?sym=${encodeURIComponent(sym)}&tf=${encodeURIComponent(tf)}`,
        STATIC_MODE ? { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined } : { credentials: 'same-origin' }
      );
      if (tmr) clearTimeout(tmr);
      if (respBars.ok) {
        const d = await respBars.json();
        if (sym === 'CME:6L1!' && d?.vol) _set6lVolBadge(d.vol);
        if (Array.isArray(d?.bars) && d.bars.length) {
          MON_BARS_CACHE[key] = d.bars;
          _saveBarsCache();
        }
      }
    } catch {}
  }
  return MON_BARS_CACHE[key] || [];
}
function _advanceBarSeries(sym, tf, delaySec, price) {
  if (!STATIC_MODE || !(price > 0)) return null;
  const p = Number(price);
  const key = sym + '|' + tf;
  const arr = MON_BARS_CACHE[key];
  if (!Array.isArray(arr) || !arr.length) return null;
  const last = arr[arr.length - 1];
  const bucketSec = (tf === '1') ? 60 : (tf === '5' ? 300 : (tf === '15' ? 900 : (tf === '60' ? 3600 : 86400)));
  if (tf !== '1D') {
    const delayedNow = Math.floor(Date.now() / 1000) - delaySec;
    const targetTs = Math.floor(delayedNow / bucketSec) * bucketSec;
    if (targetTs <= Number(last[0]) && MON_LAST_SCAN_BY_KEY[key] === p) return null;
    MON_LAST_SCAN_BY_KEY[key] = p;
    if (targetTs > Number(last[0])) {
      arr.push([targetTs, p, p, p, p, 0]);
      if (arr.length > 260) arr.shift();
    } else {
      last[2] = Math.max(Number(last[2]), p);
      last[3] = Math.min(Number(last[3]), p);
      last[4] = p;
    }
  } else {
    if (MON_LAST_SCAN_BY_KEY[key] === p) return null;
    MON_LAST_SCAN_BY_KEY[key] = p;
    last[2] = Math.max(Number(last[2]), p);
    last[3] = Math.min(Number(last[3]), p);
    last[4] = p;
  }
  _saveBarsCache();
  return arr;
}

function _ingestBarsSnap(snap) {
  if (!snap || !snap.cme6l) return;
  _loadBarsCache();
  for (const sym of ['CME:6L1!', 'AMEX:EWZ']) {
    const srcMap = (sym === 'AMEX:EWZ') ? (snap.cme6l.ewz || {}) : snap.cme6l;
    for (const k of ['1', '5', '15', '60', '1D']) {
      const incoming = srcMap[k];
      const ck = sym + '|' + k;
      const cur = MON_BARS_CACHE[ck];
      if (Array.isArray(incoming) && incoming.length) {
        if (sym === 'CME:6L1!') {
          MON_BARS_CACHE[ck] = incoming.slice(-260);
        } else {
          const incLast = Number(incoming[incoming.length - 1][0]);
          const extra = Array.isArray(cur)
            ? cur.filter(b => Array.isArray(b) && Number(b[0]) > incLast && (Number(b[0]) - incLast) <= 7200)
            : [];
          MON_BARS_CACHE[ck] = [...incoming, ...extra].slice(-260);
        }
      }
    }
  }
  _saveBarsCache();
}

function _getReal6lQuote(fallbackQ) {
  _loadBarsCache();
  const bInt = MON_BARS_CACHE['CME:6L1!|1'] || MON_BARS_CACHE['CME:6L1!|' + MON_6L_TF] || MON_BARS_CACHE['CME:6L1!|5'];
  const b1d = MON_BARS_CACHE['CME:6L1!|1D'];
  if (Array.isArray(bInt) && bInt.length) {
    const lastBar = bInt[bInt.length - 1];
    const px = Number(lastBar[4]);
    const prevC = (Array.isArray(b1d) && b1d.length >= 2 && Number(b1d[b1d.length - 2][4]) > 0)
      ? Number(b1d[b1d.length - 2][4])
      : 0;
    const chg = prevC > 0 ? (((px / prevC) - 1) * 100) : (fallbackQ ? fallbackQ.chg : 0);
    const tm = new Date(Number(lastBar[0]) * 1000).toLocaleTimeString('pt-BR', {
      timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
    });
    return { price: px, chg: chg, abs: prevC > 0 ? (px - prevC) : 0, time: tm };
  }
  return fallbackQ || null;
}

function _set6lVolBadge(vol) {
  const el = document.getElementById('mon6lVolBadge');
  if (!el) return;
  const n = Number(vol);
  if (Number.isFinite(n) && n >= 0) {
    const cor = n < 250 ? 'var(--dn,#dc2626)' : 'var(--primary)';
    el.innerHTML = '<span class="mon-hdr-lbl">\u00b7 VOLUME CME:</span> <span style="color:' + cor + ';font-weight:700;">' + Math.round(n).toLocaleString('pt-BR') + '</span>';
  }
}
function _push6lTick(price) {
  // Desativado para CME:6L1! porque o scanner devolve 0.1729 congelado; usa apenas candles reais
}
async function _render6lNativeChart(forceApi) {
  const tfBar = document.getElementById('mon6lTfBar');
  if (tfBar) tfBar.style.display = 'flex';
  document.querySelectorAll('#mon6lTfBar .mon-btn[data-tf]').forEach(b => b.classList.toggle('active', b.dataset.tf === MON_6L_TF));
  const stBtn = document.getElementById('mon6lStyleBtn');
  if (stBtn) stBtn.textContent = (MON_6L_STYLE === 'area') ? 'Candles' : 'Área';
  const bars = await _loadSymbolBars('CME:6L1!', MON_6L_TF, null, Boolean(forceApi));
  _drawCandleChart('monChartA', bars, { symbol: 'CME:6L1!', tf: MON_6L_TF, dec: 5, style: MON_6L_STYLE });
}

function _pushEwzTick(price) {
  if (MON_EWZ_MODE !== 'canvas') return;
  const arr = _advanceBarSeries('AMEX:EWZ', MON_EWZ_TF, 900, price);
  if (arr && MON_CURRENT_CHART_MODE === 'split') {
    _drawCandleChart('monChartB', arr, { symbol: 'AMEX:EWZ', tf: MON_EWZ_TF, dec: 2, style: MON_EWZ_STYLE });
  }
}
async function _renderEwzChart(forceApi) {
  MON_EWZ_MODE = 'canvas';
  const btn = document.getElementById('monEwzToggleBtn');
  if (btn) btn.textContent = (MON_EWZ_MODE === 'canvas') ? 'TV' : 'Área';
  const stBtn = document.getElementById('monEwzStyleBtn');
  if (stBtn) {
    stBtn.style.display = (MON_EWZ_MODE === 'canvas') ? '' : 'none';
    stBtn.textContent = (MON_EWZ_STYLE === 'area') ? 'Candles' : 'Área';
  }
  document.querySelectorAll('#monEwzTfBar .mon-btn[data-tf]').forEach(b => {
    b.style.display = (MON_EWZ_MODE === 'canvas') ? '' : 'none';
    b.classList.toggle('active', b.dataset.tf === MON_EWZ_TF);
  });
  if (MON_EWZ_FALLBACK_TMR) { clearTimeout(MON_EWZ_FALLBACK_TMR); MON_EWZ_FALLBACK_TMR = null; }
  if (MON_EWZ_MODE === 'canvas') {
    const bars = await _loadSymbolBars('AMEX:EWZ', MON_EWZ_TF, null, Boolean(forceApi));
    _drawCandleChart('monChartB', bars, { symbol: 'AMEX:EWZ', tf: MON_EWZ_TF, dec: 2, style: MON_EWZ_STYLE });
    return;
  }
  _tvChart('monChartB', 'AMEX:EWZ');
}
function _tvEmbed(containerEl, scriptUrl, configObj) {
  if (!containerEl) return;
  containerEl.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'tradingview-widget-container';
  wrap.style.width = '100%';
  wrap.style.height = '100%';
  const inner = document.createElement('div');
  inner.className = 'tradingview-widget-container__widget';
  inner.style.width = '100%';
  inner.style.height = '100%';
  const sc = document.createElement('script');
  sc.type = 'text/javascript';
  sc.async = true;
  sc.src = scriptUrl;
  sc.text = JSON.stringify(configObj);
  wrap.appendChild(inner);
  wrap.appendChild(sc);
  containerEl.appendChild(wrap);
}

function _tvChart(containerId, symbol) {
  if (containerId === 'monChartA') {
    const tfBar = document.getElementById('mon6lTfBar');
    if (tfBar) tfBar.style.display = 'none';
  }

  const th = _monTheme();
  _tvEmbed(document.getElementById(containerId), 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js', {
    autosize: true,
    symbol: symbol,
    interval: '5',
    timezone: 'America/Sao_Paulo',
    theme: th,
    style: '1',
    locale: 'br',
    allow_symbol_change: true,
    hide_side_toolbar: false,
    support_host: 'https://www.tradingview.com'
  });
}

function setMonitorChartMode(mode) {
  MON_CURRENT_CHART_MODE = mode;
  const grid = document.getElementById('monChartsGrid');
  const boxB = document.getElementById('monBoxB');
  const hdrA = document.getElementById('monHdrA');
  document.querySelectorAll('#monChartModeBar .mon-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));

  if (mode === 'split') {
    if (grid) grid.classList.remove('single');
    if (boxB) boxB.style.display = '';
    if (hdrA) hdrA.textContent = 'CME:6L1! — Real Brasileiro Futuro';
    _render6lNativeChart(true);
    MON_EWZ_MODE = 'canvas';
    _renderEwzChart(true);
  } else if (mode === '6L1_ONLY') {
    if (grid) grid.classList.add('single');
    if (boxB) boxB.style.display = 'none';
    if (hdrA) hdrA.textContent = 'CME:6L1! — Real Brasileiro Futuro';
    _render6lNativeChart(true);
  } else {
    if (grid) grid.classList.add('single');
    if (boxB) boxB.style.display = 'none';
    if (hdrA) hdrA.textContent = mode + ' — Gráfico Operacional';
    _tvChart('monChartA', mode);
  }
}

function refreshMonitorTheme() {
  if (!MONITOR_INITED) return;
  setMonitorChartMode(MON_CURRENT_CHART_MODE);
}

function _update6lParity() {
  const inp = document.getElementById('mon6lInput');
  const out = document.getElementById('mon6lParity');
  if (!inp || !out) return;
  const v = parseFloat(String(inp.value).replace(',', '.'));
  out.textContent = (v > 0) ? ('R$ ' + (1 / v).toFixed(4).replace('.', ',')) : '--';
}

function _tickMonitorClock() {
  const el = document.getElementById('monClock');
  if (el) {
    try {
      const now = new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false });
      el.textContent = now + ' BRT';
    } catch {}
  }
  if (typeof _monTickDeskClocks === 'function') _monTickDeskClocks();
}

function _fmtPx(v, dec) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '--';
  const n = Number(v);
  const d = (dec !== undefined) ? dec : (Math.abs(n) < 2 ? 4 : (Math.abs(n) >= 1000 ? 0 : 2));
  return n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function _fmtChg(c) {
  if (c === null || c === undefined || Number.isNaN(Number(c))) return ['--', 'mon-neu'];
  const n = Number(c);
  const sign = n > 0 ? '+' : '';
  const cls = n > 0.005 ? 'mon-up' : (n < -0.005 ? 'mon-dn' : 'mon-neu');
  return [sign + n.toFixed(2).replace('.', ',') + '%', cls];
}

function _renderQuotePanel(title, rows, quotes, b3) {
  const trs = rows.map(r => {
    let q = quotes[r.sym] || null;
    if (r.b3 && b3 && b3[r.b3]) q = b3[r.b3];
    const px = q ? _fmtPx(q.price, r.dec) : '--';
    const [chgTxt, cls] = q ? _fmtChg(q.chg) : ['--', 'mon-neu'];
    const tm = q ? (q.time || '') : '';
    const lbl = (r.b3 && b3 && b3[r.b3]) ? `${r.name} (${b3[r.b3].symb})` : r.name;
    return `<tr><td title="${esc(lbl)}">${esc(lbl)}</td><td class="mon-val">${px}</td><td class="${cls}">${chgTxt}</td><td class="mon-tm">${esc(tm)}</td></tr>`;
  }).join('');
  return `<div class="mon-panel"><div class="mon-panel-h"><span>${esc(title)}</span></div><table class="mon-tbl"><thead><tr><th>Nome</th><th>Último</th><th>Var.%</th><th>Hora</th></tr></thead><tbody>${trs}</tbody></table></div>`;
}

function _fmtUnixBrt(sec) {
  if (!sec) return '';
  try {
    return new Date(Number(sec) * 1000).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false });
  } catch { return ''; }
}

let MON_LAST_CLOUD_OP = null;
let MON_LAST_CLOUD_TS = 0;

async function _fetchLocalPublicOp() {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tmr = ctrl ? setTimeout(() => ctrl.abort(), 6000) : null;
  try {
    const r = await fetch('https://visaomacro-api.onrender.com/api/public-op', {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (tmr) clearTimeout(tmr);
    if (!r.ok) return null;
    const d = await r.json();
    if (d && d.quotes && Object.keys(d.quotes).length) {
      MON_LAST_CLOUD_OP = d;
      MON_LAST_CLOUD_TS = Date.now();
      return d;
    }
    return null;
  } catch {
    if (tmr) clearTimeout(tmr);
    return null;
  }
}

async function _fetchDirectScanner() {
  const nowBrt = new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false });
  const payload = JSON.stringify({
    symbols: { tickers: Array.from(new Set([...MON_SCAN_TICKERS, 'DJ:DJI', 'SP:SPX', 'NASDAQ:NDX', 'CBOT_MINI:YM1!', 'CME_MINI:ES1!', 'CME_MINI:NQ1!', 'CME_MINI:RTY1!', 'EUREX:FESX1!', 'EUREX:FESXH2027', 'SGX:CN1!', 'ICEEUR:BRN1!', 'COMEX:GC1!', 'COMEX:SI1!', 'FTSE:UKX', 'TVC:CAC40', 'XETR:DAX', 'SIX:SMI', 'TVC:NI225', 'HSI:HSI', 'SSE:000001', 'NYMEX:CL1!', 'COMEX:HG1!', 'NYMEX:NG1!', 'CBOT:ZC1!', 'CBOT:ZS1!', 'ICEUS:KC1!'])) },
    columns: ['name', 'close', 'change', 'change_abs', 'premarket_close', 'premarket_change', 'postmarket_close', 'postmarket_change', 'time', 'premarket_volume']
  });
  const [tvRes, binRes] = await Promise.allSettled([
    fetch('https://scanner.tradingview.com/global/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: payload
    }).then(r => r.ok ? r.json() : null),
    fetch('https://api.binance.com/api/v3/ticker/24hr?symbols=' + encodeURIComponent('["BTCUSDT","ETHUSDT","SOLUSDT"]'), {
      cache: 'no-store'
    }).then(r => r.ok ? r.json() : null).catch(() => null)
  ]);

  const data = (tvRes.status === 'fulfilled') ? tvRes.value : null;
  if (!data) throw new Error('scanner indisponivel');
  const quotes = {};
  for (const it of (data?.data || [])) {
    const sym = it?.s;
    const d = it?.d || [];
    if (sym && d.length >= 3 && d[1] !== null && d[1] !== undefined) {
      const tsReal = (d.length >= 9 && d[8]) ? _fmtUnixBrt(d[8]) : '';
      const qitem = {
        price: Number(d[1]),
        chg: d[2] !== null && d[2] !== undefined ? Number(d[2]) : 0,
        abs: d.length >= 4 && d[3] !== null ? Number(d[3]) : 0,
        time: tsReal || nowBrt
      };
      const preVol = (d.length >= 10 && d[9] !== null && d[9] !== undefined) ? Number(d[9]) : 0;
      qitem.preVol = preVol;
      if (preVol > 0 && d.length >= 5 && d[4] !== null && d[4] !== undefined) {
        qitem.pre = Number(d[4]);
        if (d.length >= 6 && d[5] !== null && d[5] !== undefined) qitem.preChg = Number(d[5]);
      }
      if (d.length >= 7 && d[6] !== null && d[6] !== undefined) qitem.post = Number(d[6]);
      if (d.length >= 8 && d[7] !== null && d[7] !== undefined) qitem.postChg = Number(d[7]);
      quotes[sym] = qitem;
    }
  }
  for (const [fxSym, invSym] of [['FX_IDC:EURUSD', 'FX_IDC:USDEUR'], ['FX_IDC:GBPUSD', 'FX_IDC:USDGBP'], ['FX:AUDUSD', 'FX_IDC:USDAUD']]) {
    const fq = quotes[fxSym];
    if (fq && fq.price > 0) {
      const den = 1 + (fq.chg || 0) / 100;
      const invChg = den !== 0 ? ((1 / den) - 1) * 100 : 0;
      quotes[invSym] = { price: 1 / fq.price, chg: Number(invChg.toFixed(2)), abs: 0, time: fq.time };
    }
  }
  const binRows = (binRes.status === 'fulfilled' && Array.isArray(binRes.value)) ? binRes.value : [];
  for (const b of binRows) {
    if (b && b.symbol && Number(b.lastPrice) > 0) {
      quotes['BINANCE:' + b.symbol] = {
        price: Number(b.lastPrice),
        chg: Number(b.priceChangePercent || 0),
        abs: Number(b.priceChange || 0),
        time: nowBrt
      };
    }
  }
  return { updatedAt: nowBrt, quotes, b3: {} };
}

function _renderMonitorTables(op, br, us) {
  const q = Object.assign({}, op?.quotes || {});
  for (const [fxS, invS] of [['FX_IDC:EURUSD', 'FX_IDC:USDEUR'], ['FX_IDC:GBPUSD', 'FX_IDC:USDGBP'], ['FX:AUDUSD', 'FX_IDC:USDAUD']]) {
    if (!q[invS] && q[fxS] && q[fxS].price > 0) {
      const den = 1 + (q[fxS].chg || 0) / 100;
      const invChg = den !== 0 ? ((1 / den) - 1) * 100 : 0;
      q[invS] = { price: 1 / q[fxS].price, chg: Number(invChg.toFixed(2)), abs: 0, time: q[fxS].time };
    }
  }
  const fbMap = {
    'TVC:DJI': 'DJ:DJI',
    'TVC:SPX': 'SP:SPX',
    'TVC:NDX': 'NASDAQ:NDX',
    'CBOT_MINI:YM1!': 'PEPPERSTONE:US30',
    'CME_MINI:ES1!': 'PEPPERSTONE:US500',
    'CME_MINI:NQ1!': 'PEPPERSTONE:NAS100',
    'CME_MINI:RTY1!': 'PEPPERSTONE:US2000',
    'EUREX:FESX1!': 'EUREX:FESXH2027',
    'SGX:CN1!': 'PEPPERSTONE:CN50',
    'NYMEX:CL1!': 'CAPITALCOM:OIL_CRUDE',
    'ICEEUR:BRN1!': 'TVC:UKOIL',
    'COMEX:GC1!': 'TVC:GOLD',
    'COMEX:SI1!': 'TVC:SILVER',
    'COMEX:HG1!': 'CAPITALCOM:COPPER',
    'NYMEX:NG1!': 'PEPPERSTONE:NATGAS',
    'CBOT:ZC1!': 'CAPITALCOM:CORN',
    'CBOT:ZS1!': 'CAPITALCOM:SOYBEAN',
    'ICEUS:KC1!': 'CAPITALCOM:COFFEE',
  };
  for (const [prim, fb] of Object.entries(fbMap)) {
    if (!q[prim] && q[fb]) q[prim] = q[fb];
  }
  if (!q['EUREX:FESX1!'] && q['PEPPERSTONE:EUSTX50']) {
    q['EUREX:FESX1!'] = q['PEPPERSTONE:EUSTX50'];
  }
  const real6l = _getReal6lQuote(q['CME:6L1!']);
  if (real6l) q['CME:6L1!'] = real6l;
  const b3 = op?.b3 || {};

  const sig = document.getElementById('monSigBadge');
  const wsOk = (op?.source === 'ws') ? (op?.wsLive !== false) : true;
  const hasLive = Object.keys(q).length > 0 && wsOk && (typeof navigator === 'undefined' || navigator.onLine !== false);
  if (hasLive) {
    try {
      const parts = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit', month: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false
      }).formatToParts(new Date());
      const gp = t => (parts.find(x => x.type === t) || {}).value || '';
      const stamp = `${gp('day')}/${gp('month')} ${gp('hour')}:${gp('minute')} BRT`;
      localStorage.setItem('mon:last_live_brt', stamp);
    } catch {}
  }
  if (sig) {
    if (hasLive) {
      sig.textContent = 'AO VIVO';
    } else {
      let lastLive = '';
      try { lastLive = localStorage.getItem('mon:last_live_brt') || ''; } catch {}
      sig.textContent = lastLive ? ('OFFLINE · Último: ' + lastLive) : 'OFFLINE';
    }
    sig.classList.toggle('off', !hasLive);
  }

  const fesxSym = (function() {
    const now = new Date();
    const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
    for (const [qm, code] of [[3, 'H'], [6, 'M'], [9, 'U'], [12, 'Z']]) {
      if (m < qm || (m === qm && d <= 17)) {
        const cand = 'EUREX:FESX' + code + y;
        if (q[cand]) return cand;
      }
    }
    return q['EUREX:FESXH' + (y + 1)] ? ('EUREX:FESXH' + (y + 1)) : (q['EUREX:FESXH2027'] ? 'EUREX:FESXH2027' : 'EUREX:FESXZ2026');
  })();

  const c1 = document.getElementById('monCol1');
  const c2 = document.getElementById('monCol2');
  const c3 = document.getElementById('monCol3');
  const c4 = document.getElementById('monCol4');

  if (c1) c1.innerHTML = [
    _renderQuotePanel('Américas', [
      { sym: 'TVC:DJI', name: 'Dow Jones', dec: 2 },
      { sym: 'TVC:SPX', name: 'S&P 500', dec: 2 },
      { sym: 'TVC:NDX', name: 'Nasdaq-100', dec: 2 },
      { sym: 'TVC:RUT', name: 'Russell 2000', dec: 2 },
      { sym: 'TVC:VIX', name: 'S&P 500 VIX', dec: 2 },
    ], q, b3),
    _renderQuotePanel('Futuros', [
      { sym: 'CBOT_MINI:YM1!', name: 'Dow Jones Fut', dec: 0 },
      { sym: 'CME_MINI:ES1!', name: 'S&P 500 Fut', dec: 2 },
      { sym: 'CME_MINI:NQ1!', name: 'Nasdaq-100 Fut', dec: 2 },
      { sym: 'CME_MINI:RTY1!', name: 'Russell 2000 Fut', dec: 1 },
      { sym: 'EUREX:FESX1!', name: 'E. Stoxx 50 Fut', dec: 1 },
      { sym: 'SGX:CN1!', name: 'China A50 Fut', dec: 1 },
    ], q, b3),
  ].join('');

  if (c2) c2.innerHTML = [
    _renderQuotePanel('Europa', [
      { sym: 'TVC:SX5E', name: 'Euro Stoxx 50', dec: 2 },
      { sym: 'FTSE:UKX', name: 'Inglaterra', dec: 2 },
      { sym: 'TVC:CAC40', name: 'França', dec: 2 },
      { sym: 'XETR:DAX', name: 'Alemanha', dec: 2 },
      { sym: 'TVC:FTMIB', name: 'Itália', dec: 0 },
      { sym: 'SIX:SMI', name: 'Suíça', dec: 2 },
      { sym: 'OMXSTO:OMXS30', name: 'Suécia', dec: 2 },
      { sym: 'RUS:IRUS', name: 'Rússia', dec: 2 },
    ], q, b3),
    _renderQuotePanel('Ásia e Oceania', [
      { sym: 'TVC:NI225', name: 'Japão', dec: 2 },
      { sym: 'KRX:KOSPI', name: 'Coreia do Sul', dec: 2 },
      { sym: 'HSI:HSI', name: 'Hong Kong', dec: 2 },
      { sym: 'TWSE:IX0001', name: 'Taiwan', dec: 2 },
      { sym: 'SSE:000001', name: 'China', dec: 2 },
    ], q, b3),
  ].join('');

  if (c3) c3.innerHTML = [
    _renderQuotePanel('Commodities', [
      { sym: 'NYMEX:CL1!', name: 'Petróleo WTI', dec: 2 },
      { sym: 'ICEEUR:BRN1!', name: 'Petróleo Brent', dec: 2 },
      { sym: 'COMEX:GC1!', name: 'Ouro', dec: 2 },
      { sym: 'COMEX:SI1!', name: 'Prata', dec: 3 },
      { sym: 'COMEX:HG1!', name: 'Cobre', dec: 4 },
      { sym: 'SGX:FEF1!', name: 'Minério Ferro', dec: 2 },
      { sym: 'NYMEX:NG1!', name: 'Gás Natural', dec: 3 },
      { sym: 'CBOT:ZC1!', name: 'Milho', dec: 2 },
      { sym: 'CBOT:ZS1!', name: 'Soja', dec: 2 },
      { sym: 'ICEUS:KC1!', name: 'Café', dec: 2 },
    ], q, b3),
    _renderQuotePanel('Treasuries', [
      { sym: 'TVC:US10Y', name: 'U.S. 10 Treasury', dec: 3 },
      { sym: 'TVC:US30Y', name: 'U.S. 30 Treasury', dec: 3 },
    ], q, b3),
  ].join('');

  if (c4) c4.innerHTML = [
    _renderQuotePanel('Cesta DXY', [
      { sym: 'TVC:DXY', name: 'Índice Dólar DXY', dec: 2 },
      { sym: 'FX_IDC:USDEUR', name: 'USD/EUR (57,6%)', dec: 4 },
      { sym: 'FX_IDC:USDJPY', name: 'USD/JPY (13,6%)', dec: 2 },
      { sym: 'FX_IDC:USDGBP', name: 'USD/GBP (11,9%)', dec: 4 },
      { sym: 'FX_IDC:USDCAD', name: 'USD/CAD (9,1%)', dec: 4 },
      { sym: 'FX_IDC:USDSEK', name: 'USD/SEK (4,2%)', dec: 4 },
      { sym: 'FX_IDC:USDCHF', name: 'USD/CHF (3,6%)', dec: 4 },
    ], q, b3),
    _renderQuotePanel('Dólar x Emergentes', [
      { sym: 'FX_IDC:USDMXN', name: 'USD/MXN', dec: 4 },
      { sym: 'FX_IDC:USDZAR', name: 'USD/ZAR', dec: 4 },
      { sym: 'FX_IDC:USDAUD', name: 'USD/AUD', dec: 4 },
    ], q, b3),
    _renderQuotePanel('Criptomoedas', [
      { sym: 'BINANCE:BTCUSDT', name: 'Bitcoin', dec: 2 },
      { sym: 'BINANCE:ETHUSDT', name: 'Ethereum', dec: 2 },
      { sym: 'BINANCE:SOLUSDT', name: 'Solana', dec: 2 },
    ], q, b3),
  ].join('');

  const q6l = q['CME:6L1!'];
  const qEwz = q['AMEX:EWZ'];
  if (q6l) {
    _push6lTick(q6l.price);
    if (q6l.vol) _set6lVolBadge(q6l.vol);
    const [cTxt, cCls] = _fmtChg(q6l.chg);
    const b = document.getElementById('mon6lLiveBadge');
    if (b) b.innerHTML = `${_fmtPx(q6l.price, 5)} <span class="${cCls}">(${cTxt})</span>`;
    const h = document.getElementById('mon6lHdrPrice');
    if (h) h.innerHTML = `R$ ${_fmtPx(1000 / q6l.price, 2)} (<span class="${cCls}">${cTxt}</span>)`;
    if (MON_AUTO_6L && document.getElementById('mon6lInput')) {
      document.getElementById('mon6lInput').value = q6l.price.toFixed(5);
      _update6lParity();
    }
  }
  if (qEwz) {
    _pushEwzTick(qEwz.price);
    const [eTxt, eCls] = _fmtChg(qEwz.chg);
    const eh = document.getElementById('monEwzHdrPrice');
    if (eh) eh.innerHTML = `US$ ${_fmtPx(qEwz.price, 2)} (<span class="${eCls}">${eTxt}</span>)`;
  }
  if (typeof _monUpdateDeskModules === 'function') _monUpdateDeskModules(q, b3, br, us);
}


let MON_CAL_D1_SNAP = null;
let MON_CAL_IMP_FILTER = 'all';
let MON_LAST_CAL_SIG = '';

function _parseCalNumJs(raw) {
  let s = String(raw || '').trim();
  if (!s || s === '?' || s === '-' || s.toLowerCase() === 'a divulgar') return null;
  let mult = 1;
  const low = s.toLowerCase();
  if (low.endsWith('k')) { mult = 1e3; s = s.slice(0, -1); }
  else if (low.endsWith('m')) { mult = 1e6; s = s.slice(0, -1); }
  else if (low.endsWith('b')) { mult = 1e9; s = s.slice(0, -1); }
  else if (low.endsWith('t')) { mult = 1e12; s = s.slice(0, -1); }
  s = s.replace(/%|p\.p\./gi, '').trim();
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  const m = s.match(/[-+]?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) * mult : null;
}

function _fmtIsoBr(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '--');
}

function _monCalEsc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function _monSpeakerSvg() {
  return '<svg class="mon-speaker-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" title="Pronunciamento / Evento sem resultado num\u00e9rico"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path><path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path></svg>';
}

function _monFlagSvg(ccRaw) {
  var cc = String(ccRaw || '').toUpperCase().split(' ')[0];
  if (cc === 'EZ' || cc === 'EUR') cc = 'EU';
  if (cc === 'UK' || cc === 'GBP') cc = 'GB';
  if (cc === 'BRL') cc = 'BR';
  if (cc === 'USD') cc = 'US';
  if (cc === 'CNY') cc = 'CN';
  if (cc === 'JPY') cc = 'JP';
  var svg = '';
  if (cc === 'BR') {
    svg = '<svg class="mon-flag-svg" viewBox="0 0 24 16"><rect width="24" height="16" fill="#009c3b"/><polygon points="12,2 22,8 12,14 2,8" fill="#ffdf00"/><circle cx="12" cy="8" r="3.4" fill="#002776"/></svg>';
  } else if (cc === 'US') {
    svg = '<svg class="mon-flag-svg" viewBox="0 0 24 16"><rect width="24" height="16" fill="#ffffff"/><rect width="24" height="2.3" y="0" fill="#b22234"/><rect width="24" height="2.3" y="4.6" fill="#b22234"/><rect width="24" height="2.3" y="9.2" fill="#b22234"/><rect width="24" height="2.3" y="13.7" fill="#b22234"/><rect width="11" height="8.8" fill="#3c3b6e"/></svg>';
  } else if (cc === 'EU') {
    svg = '<svg class="mon-flag-svg" viewBox="0 0 24 16"><rect width="24" height="16" fill="#003399"/><circle cx="12" cy="8" r="4.6" fill="none" stroke="#ffcc00" stroke-width="1.5" stroke-dasharray="1.3 1.7"/></svg>';
  } else if (cc === 'CN') {
    svg = '<svg class="mon-flag-svg" viewBox="0 0 24 16"><rect width="24" height="16" fill="#de2910"/><polygon points="5,2.5 5.9,5.2 8.7,5.2 6.4,6.8 7.3,9.5 5,7.9 2.7,9.5 3.6,6.8 1.3,5.2 4.1,5.2" fill="#ffde00"/></svg>';
  } else if (cc === 'GB') {
    svg = '<svg class="mon-flag-svg" viewBox="0 0 24 16"><rect width="24" height="16" fill="#012169"/><path d="M0,0 L24,16 M24,0 L0,16" stroke="#ffffff" stroke-width="3"/><rect x="10" width="4" height="16" fill="#ffffff"/><rect y="6" width="24" height="4" fill="#ffffff"/><rect x="10.8" width="2.4" height="16" fill="#c8102e"/><rect y="6.8" width="24" height="2.4" fill="#c8102e"/></svg>';
  } else if (cc === 'JP') {
    svg = '<svg class="mon-flag-svg" viewBox="0 0 24 16"><rect width="24" height="16" fill="#ffffff"/><circle cx="12" cy="8" r="4.2" fill="#bc002d"/></svg>';
  }
  return '<span class="mon-cc-cell">' + svg + '<span>' + _monCalEsc(cc) + '</span></span>';
}

function _fmtPtFullDateJs(iso) {
  if (!iso || typeof iso !== 'string') return '';
  var p = iso.split('-');
  if (p.length !== 3) return iso;
  var y = parseInt(p[0], 10), m = parseInt(p[1], 10) - 1, d = parseInt(p[2], 10);
  var dt = new Date(Date.UTC(y, m, d, 12, 0, 0));
  var wds = ['domingo', 'segunda-feira', 'ter\u00e7a-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 's\u00e1bado'];
  var mos = ['janeiro', 'fevereiro', 'mar\u00e7o', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var dd = d < 10 ? ('0' + d) : String(d);
  return wds[dt.getUTCDay()] + ', ' + dd + ' de ' + mos[m] + ' de ' + y;
}

function _fmtPtWeekdaySlashJs(iso) {
  if (!iso || typeof iso !== 'string') return '';
  var p = iso.split('-');
  if (p.length !== 3) return iso;
  var y = parseInt(p[0], 10), m = parseInt(p[1], 10) - 1, d = parseInt(p[2], 10);
  var dt = new Date(Date.UTC(y, m, d, 12, 0, 0));
  var wds = ['Domingo', 'Segunda-feira', 'Ter\u00e7a-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'S\u00e1bado'];
  var dd = d < 10 ? ('0' + d) : String(d);
  var mm = (m + 1) < 10 ? ('0' + (m + 1)) : String(m + 1);
  return wds[dt.getUTCDay()] + ', ' + dd + '/' + mm + '/' + y;
}

function _isSpeechEvent(ev) {
  if (!ev) return false;
  if (ev.actualTone === 'speech' || ev.wdoPillCls === 'wdo-speech') return true;
  var act = String(ev.actual || '').trim();
  var fc = String(ev.forecast || '').trim();
  var pr = String(ev.prev || '').trim();
  if (act === '?' || act === '-' || act === '\u2014') act = '';
  if (fc === '?' || fc === '-' || fc === '\u2014') fc = '';
  if (pr === '?' || pr === '-' || pr === '\u2014') pr = '';
  var tl = String(ev.title || '').toLowerCase();
  var kw = /discurso|c\u00fapula|cupula|pronunciamento|coletiva|depoimento|audi\u00eancia|livro bege|feriado|\bfala\b/.test(tl);
  if ((!act && !fc && !pr) || (kw && !act)) return true;
  return false;
}

function _parseMonCalNum(v) {
  if (v === null || v === undefined) return NaN;
  var s = String(v).trim();
  if (!s || s === '-' || s === '--' || s === '\u2014' || s === '?' || s === 'Pendente' || s === 'Aguardando') return NaN;
  s = s.replace(/[%R$US\u20ac\u00a3\u00a5]/g, '').trim();
  var mult = 1;
  if (/[Bb]$/.test(s)) { mult = 1e9; s = s.slice(0, -1); }
  else if (/[Mm]$/.test(s)) { mult = 1e6; s = s.slice(0, -1); }
  else if (/[Kk]$/.test(s)) { mult = 1e3; s = s.slice(0, -1); }
  s = s.replace(/\s+/g, '');
  if (s.indexOf(',') !== -1 && s.indexOf('.') !== -1) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (s.indexOf(',') !== -1) {
    s = s.replace(',', '.');
  }
  var m = s.match(/[-+]?\d+(?:\.\d+)?/);
  return m ? parseFloat(m[0]) * mult : NaN;
}

function _computeWdoResultFallback(ev) {
  if (_isSpeechEvent(ev)) {
    return { txt: '', cls: 'wdo-speech', tone: 'speech', reason: 'Pronunciamento / evento institucional (sem resultado num\u00e9rico)' };
  }
  if (ev && ev.wdoPillTxt && ev.wdoPillCls && ev.wdoPillCls !== 'wdo-speech') {
    return {
      txt: ev.wdoPillTxt,
      cls: ev.wdoPillCls,
      tone: ev.actualTone || 'flat',
      reason: ev.wdoReason || ''
    };
  }
  var act = String((ev && ev.actual) || '').trim();
  var fc = String((ev && ev.forecast) || '').trim();
  if (act === '?' || act === '-') act = '';
  if (fc === '?' || fc === '-') fc = '';
  if (!act) {
    return { txt: '\u25f7 Aguardando', cls: 'wdo-pend', tone: 'pend', reason: 'Aguardando divulga\u00e7\u00e3o oficial' };
  }
  var aN = _parseMonCalNum(act);
  var fN = _parseMonCalNum(fc);
  if (isNaN(aN) || isNaN(fN)) {
    return { txt: '\u2194 Neutro WDO', cls: 'wdo-neutro', tone: 'flat', reason: 'Divulgado sem proje\u00e7\u00e3o de consenso' };
  }
  var diff = aN - fN;
  if (Math.abs(diff) < 1e-9) {
    return { txt: '\u2194 Neutro WDO', cls: 'wdo-neutro', tone: 'flat', reason: 'Em linha com a proje\u00e7\u00e3o (' + act + ' vs ' + fc + ')' };
  }
  var above = diff > 0;
  var tl = String((ev && ev.title) || '').toLowerCase();
  var cu = String((ev && ev.country) || '').toUpperCase();
  var isUnemp = /desemprego|unemployment|seguro-desemprego|jobless|pedidos iniciais|pedidos cont/.test(tl);
  var isCrude = (/petr|crude|eia/.test(tl)) && (/estoque|stocks|inventories/.test(tl));
  var isBrInf = (cu.indexOf('BR') !== -1) && (/ipca|igp-m|igp-10|inpc|ipc-fipe/.test(tl));
  var econBetter = (isUnemp || isCrude || isBrInf) ? !above : above;
  var tone = econBetter ? 'pos' : 'neg';
  var wdoUp = false;
  if (cu.indexOf('US') !== -1) {
    wdoUp = isCrude ? above : (isUnemp ? !above : above);
  } else if (cu.indexOf('BR') !== -1) {
    wdoUp = (isBrInf || isUnemp) ? above : !above;
  } else {
    wdoUp = isUnemp ? above : !above;
  }
  return {
    txt: wdoUp ? '\u25b2 Alta DOLFUT' : '\u25bc Baixa DOLFUT',
    cls: wdoUp ? 'wdo-alta' : 'wdo-baixa',
    tone: tone,
    reason: 'Atual ' + act + ' vs Proje\u00e7\u00e3o ' + fc
  };
}

function _renderMonitorCalD1(calD1, br) {
  const body = document.getElementById('monCalD1Body');
  const badge = document.getElementById('monCalD1DateBadge');
  if (!body) return;

  var rows = [];
  var d1Iso = '';
  var fullDateLbl = '';
  if (calD1 && Array.isArray(calD1.events) && calD1.events.length) {
    rows = calD1.events.slice();
    d1Iso = calD1.d1Date || '';
    fullDateLbl = calD1.d1DateLabel || _fmtPtFullDateJs(d1Iso);
  } else if (br && br.calendar && Array.isArray(br.calendar.events)) {
    var todayIso = new Date().toISOString().slice(0, 10);
    var pastDates = {};
    br.calendar.events.forEach(function(e) {
      if (e && e.date && e.date < todayIso) pastDates[e.date] = true;
    });
    var sortedPast = Object.keys(pastDates).sort();
    d1Iso = sortedPast.length ? sortedPast[sortedPast.length - 1] : '';
    fullDateLbl = _fmtPtFullDateJs(d1Iso);
    if (d1Iso) {
      rows = br.calendar.events.filter(function(e) { return e.date === d1Iso; });
    }
  }

  var actBtns = Array.prototype.slice.call(document.querySelectorAll('#monCalD1Filters .mon-btn.active'));
  var actVals = actBtns.map(function(x) { return String(x.getAttribute('data-imp') || 'all').toLowerCase(); });
  var impFilter = (!actVals.length || actVals.indexOf('all') >= 0) ? 'all' : actVals.join(',');

  var filtered = rows.filter(function(r) {
    return typeof _monMatchImpFilter === 'function' ? _monMatchImpFilter(r, impFilter) : true;
  });

  var indTotal = 0, indReleased = 0;
  for (var k = 0; k < rows.length; k++) {
    if (_isSpeechEvent(rows[k])) continue;
    indTotal++;
    var av = String(rows[k].actual || '').trim();
    if (av && av !== '-' && av !== '--' && av !== '\u2014' && av !== '?') indReleased++;
  }

  if (badge) {
    var pillDate = _fmtPtWeekdaySlashJs(d1Iso) || fullDateLbl || 'D-1';
    badge.textContent = pillDate + ' \u2022 ' + indReleased + '/' + indTotal + ' divulgados';
  }

  if (!filtered.length) {
    body.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:18px;opacity:0.7;">Nenhum evento D-1 encontrado para o filtro selecionado.</td></tr>';
    return;
  }

  var htmlRows = '';
  if (fullDateLbl) {
    htmlRows += '<tr class="mon-cal-date-row"><td colspan="8">' + _monCalEsc(fullDateLbl) + '</td></tr>';
  }

  for (var i = 0; i < filtered.length; i++) {
    var ev = filtered[i];
    var impLow = String(ev.impact || '').toLowerCase();
    var isHigh = (ev.stars === 3 || impLow === 'high' || impLow === 'alto');
    var starsHtml = isHigh
      ? '<span title="Volatilidade esperada alta"><span class="mon-star-on">\u2605\u2605\u2605</span></span>'
      : '<span title="Volatilidade esperada moderada"><span class="mon-star-on">\u2605\u2605</span><span class="mon-star-off">\u2605</span></span>';

    var wdo = _computeWdoResultFallback(ev);
    var isSpeech = (wdo.tone === 'speech');
    var actRaw = String(ev.actual || '').trim();
    var fcRaw = String(ev.forecast || '').trim();
    var prRaw = String(ev.prev || '').trim();
    if (actRaw === '?' || actRaw === '-') actRaw = '';
    if (fcRaw === '?' || fcRaw === '-') fcRaw = '';
    if (prRaw === '?' || prRaw === '-') prRaw = '';

    var titleHtml = _monCalEsc(ev.title || '') + (isSpeech ? _monSpeakerSvg() : '');
    var actTd = '';
    var fcTd = '';
    var prTd = '';
    var wdoTd = '';

    if (isSpeech) {
      actTd = '<td class="num"></td>';
      fcTd = '<td class="num"></td>';
      prTd = '<td class="num"></td>';
      wdoTd = '<td class="wdo-col"><span class="mon-speech-dash" title="Pronunciamento / evento institucional sem resultado num\u00e9rico">&mdash;</span></td>';
    } else {
      var actCls = 'mon-val-flat';
      var actDisp = actRaw;
      if (!actRaw) {
        actCls = 'mon-val-pend';
        actDisp = 'Aguardando';
      } else if (wdo.tone === 'pos') {
        actCls = 'mon-val-pos';
      } else if (wdo.tone === 'neg') {
        actCls = 'mon-val-neg';
      }
      var tip = _monCalEsc(wdo.reason || '');
      actTd = '<td class="num ' + actCls + '">' + _monCalEsc(actDisp) + '</td>';
      fcTd = '<td class="num">' + (fcRaw ? _monCalEsc(fcRaw) : '') + '</td>';
      prTd = '<td class="num">' + (prRaw ? _monCalEsc(prRaw) : '') + '</td>';
      wdoTd = '<td class="wdo-col"><span class="mon-wdo-pill ' + _monCalEsc(wdo.cls) + '"' + (tip ? ' title="' + tip + '"' : '') + '>' + _monCalEsc(wdo.txt) + '</span></td>';
    }

    htmlRows += '<tr>'
      + '<td style="white-space:nowrap;font-variant-numeric:tabular-nums;">' + _monCalEsc(ev.time || '--:--') + '</td>'
      + '<td>' + _monFlagSvg(ev.country || '') + '</td>'
      + '<td style="font-weight:600;">' + titleHtml + '</td>'
      + '<td class="imp-col">' + starsHtml + '</td>'
      + actTd + fcTd + prTd + wdoTd
      + '</tr>';
  }
  body.innerHTML = htmlRows;
}

let MON_LOAD_BUSY = false;
let MON_BR_SNAP = null;
let MON_US_SNAP = null;
let MON_LAST_MACRO_TS = 0;
const MON_LAST_CHART_SIG = {};

function _renderSpotEl(px, chg) {
  const el = document.getElementById('monSpotRt');
  if (el && px > 0) {
    const inv = 1 / Number(px);
    const [cTxt, cCls] = _fmtChg(chg);
    el.innerHTML = `| Spot 0-Delay: <span class="${cCls}">R$ ${Number(px).toFixed(4).replace('.', ',')} (${cTxt})</span> · 1/USD=${inv.toFixed(5)}`;
  }
}

function _drawIfChanged(canvasId, bars, opts) {
  if (!Array.isArray(bars) || !bars.length) return;
  const box = document.getElementById(canvasId);
  const cw = box?.clientWidth || 0;
  if (!cw) return;
  const hasCanvas = Boolean(box.querySelector('canvas'));
  const last = bars[bars.length - 1];
  const sig = [opts.symbol, opts.tf, opts.style, MON_CURRENT_CHART_MODE, _monTheme(), cw, hasCanvas, bars.length, last.join(',')].join('|');
  if (hasCanvas && MON_LAST_CHART_SIG[canvasId] === sig) return;
  MON_LAST_CHART_SIG[canvasId] = sig;
  _drawCandleChart(canvasId, bars, opts);
}

async function _loadMonitorData() {
  if (MON_LOAD_BUSY) return;
  MON_LOAD_BUSY = true;
  try {
    const bust = Date.now();
    const fetchOpts = STATIC_MODE ? { cache: 'no-store' } : { credentials: 'same-origin' };
    const macroTtl = STATIC_MODE ? 300000 : 60000;
    const needMacro = !MON_BR_SNAP || !MON_US_SNAP || (bust - MON_LAST_MACRO_TS) >= macroTtl;

    const opPromise = STATIC_MODE
      ? _fetchLocalPublicOp().then(d => {
          if (d) return d;
          if (MON_LAST_CLOUD_OP && (Date.now() - MON_LAST_CLOUD_TS) < 25000) return MON_LAST_CLOUD_OP;
          return _fetchDirectScanner();
        }).catch(() => (MON_LAST_CLOUD_OP && (Date.now() - MON_LAST_CLOUD_TS) < 25000) ? MON_LAST_CLOUD_OP : _fetchDirectScanner().catch(() => null))
      : fetch(IS_GUEST ? '/api/public-op' : '/api/operational', { credentials: 'same-origin', cache: 'no-store' })
          .then(r => r.ok ? r.json() : null)
          .catch(() => _fetchDirectScanner().catch(() => null));

    const brPromise = (needMacro && CAN_MACRO_BR)
      ? _fetchSharedMacroSnap('br', false).catch(() => MON_BR_SNAP)
      : Promise.resolve(MON_BR_SNAP);
    const calD1Promise = (needMacro || !MON_CAL_D1_SNAP)
      ? (STATIC_MODE ? fetch(`./data/cal_d1.json?v=${Math.floor(bust / 300000)}`, { cache: 'default' }).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null))
      : Promise.resolve(MON_CAL_D1_SNAP);
    const usPromise = (needMacro && CAN_MACRO_EUA)
      ? _fetchSharedMacroSnap('us', false).catch(() => MON_US_SNAP)
      : Promise.resolve(MON_US_SNAP);

    const chartsPromise = (STATIC_MODE && (MON_LAST_STATIC_CHARTS_TS === 0 || (bust - MON_LAST_STATIC_CHARTS_TS) >= 300000))
      ? fetch(`./data/charts.json?t=${bust}`, { cache: 'no-store' }).then(r => {
          if (r.ok) { MON_LAST_STATIC_CHARTS_TS = bust; return r.json(); }
          return null;
        }).catch(() => null)
      : Promise.resolve(null);

    const [rBr, rUs, rOp, rCh, rCal] = await Promise.allSettled([
      brPromise,
      usPromise,
      opPromise,
      chartsPromise,
      calD1Promise,
    ]);
    if (rCal.status === 'fulfilled' && rCal.value) MON_CAL_D1_SNAP = rCal.value;
    if (rCh.status === 'fulfilled' && rCh.value && rCh.value.vol6l) _set6lVolBadge(rCh.value.vol6l);
    const br = (rBr.status === 'fulfilled' && rBr.value) ? rBr.value : MON_BR_SNAP;
    const us = (rUs.status === 'fulfilled' && rUs.value) ? rUs.value : MON_US_SNAP;
    if (needMacro && (br || us)) {
      if (br) MON_BR_SNAP = br;
      if (us) MON_US_SNAP = us;
      MON_LAST_MACRO_TS = bust;
    }
    const op = (rOp.status === 'fulfilled') ? rOp.value : null;
    const ch = (rCh.status === 'fulfilled') ? rCh.value : null;
    const chartSnap = ch ? { cme6l: ch } : us;
    if (chartSnap && chartSnap.cme6l) _ingestBarsSnap(chartSnap);

    _loadSymbolBars('CME:6L1!', MON_6L_TF, chartSnap, true).then(b => {
      if (MON_CURRENT_CHART_MODE === 'split' || MON_CURRENT_CHART_MODE === '6L1_ONLY') {
        _drawIfChanged('monChartA', b, { symbol: 'CME:6L1!', tf: MON_6L_TF, dec: 5, style: MON_6L_STYLE });
      }
    });
    _loadSymbolBars('AMEX:EWZ', MON_EWZ_TF, chartSnap, true).then(b => {
      if (MON_CURRENT_CHART_MODE === 'split' && MON_EWZ_MODE === 'canvas') {
        _drawIfChanged('monChartB', b, { symbol: 'AMEX:EWZ', tf: MON_EWZ_TF, dec: 2, style: MON_EWZ_STYLE });
      }
    });

    _renderMonitorTables(op, br, us);
    if (typeof _renderMonitorCalMaster === 'function') _renderMonitorCalMaster(MON_CAL_D1_SNAP, br, us);
    else _renderMonitorCalD1(MON_CAL_D1_SNAP, br);

    const qLive = op?.quotes || {};
    if (document.getElementById('monSpotRt')) {
      if (qLive['FX_IDC:USDBRL']?.price > 0) {
        _renderSpotEl(qLive['FX_IDC:USDBRL'].price, qLive['FX_IDC:USDBRL'].chg);
      } else {
        _fetchSpotRealtime();
      }
    }

    const _nyPhase = (() => {
      try {
        const parts = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false
        }).formatToParts(new Date());
        const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
        if (map.weekday === 'Sat' || map.weekday === 'Sun') return 'CLOSED';
        const hm = Number(map.hour) * 60 + Number(map.minute);
        if (hm >= 240 && hm < 570) return 'PRE';
        if (hm >= 570 && hm < 960) return 'REG';
        if (hm >= 960 && hm < 1200) return 'POST';
        return 'CLOSED';
      } catch { return 'PRE'; }
    })();
    const ewzQ = qLive['AMEX:EWZ'];
    const _ewzHasRealPre = Boolean(ewzQ && ewzQ.pre > 0 && (ewzQ.preVol === undefined || Number(ewzQ.preVol) > 0));
    const ewzPreEl = document.getElementById('monEwzPreMarket');
    if (ewzPreEl) {
      const chunks = [];
      if (_nyPhase === 'PRE') {
        if (_ewzHasRealPre) {
          const [pTxt, pCls] = _fmtChg(ewzQ.preChg);
          const vNum = Number(ewzQ.preVol) || 0;
          const vTip = vNum > 0 ? ` title="Volume pré-market: ${vNum.toLocaleString('pt-BR')} ações (NYSE Arca)"` : '';
          chunks.push(`<span${vTip}><span class="mon-hdr-lbl">PRÉ-MARKET:</span> US$ ${_fmtPx(ewzQ.pre, 2)} (<span class="${pCls}">${pTxt}</span>)</span>`);
          if (vNum > 0) {
            chunks.push(`<span class="mon-hdr-lbl">VOL PRÉ:</span> ${vNum.toLocaleString('pt-BR')}`);
          }
        } else {
          chunks.push(`<span class="mon-hdr-lbl">PRÉ-MARKET: Sem negociações</span>`);
        }
      } else if (_nyPhase === 'POST' && ewzQ && ewzQ.post > 0) {
        const [aTxt, aCls] = _fmtChg(ewzQ.postChg);
        chunks.push(`<span class="mon-hdr-lbl">PÓS-MARKET:</span> US$ ${_fmtPx(ewzQ.post, 2)} (<span class="${aCls}">${aTxt}</span>)`);
      } else if (_nyPhase === 'CLOSED' && ewzQ && ewzQ.post > 0) {
        const [aTxt, aCls] = _fmtChg(ewzQ.postChg);
        chunks.push(`<span class="mon-hdr-lbl">PÓS:</span> US$ ${_fmtPx(ewzQ.post, 2)} (<span class="${aCls}">${aTxt}</span>)`);
      }
      ewzPreEl.innerHTML = chunks.length
        ? `<span class="mon-hdr-lbl">·</span> ` + chunks.join(` <span class="mon-hdr-lbl">·</span> `)
        : `<span class="mon-hdr-lbl">· PRÉ-MARKET: --</span>`;
    }

    const ptaxPts = br?.sgs?.ptax || [];
    const lastPtax = ptaxPts.length ? ptaxPts[ptaxPts.length - 1] : null;
    if (lastPtax && document.getElementById('monPtaxRef')) {
      document.getElementById('monPtaxRef').textContent = `| PTAX BCB: R$ ${Number(lastPtax[1]).toFixed(4).replace('.', ',')} (${lastPtax[0]})`;
    }

    const readEl = document.getElementById('monReadText');
    if (readEl) {
      const q = qLive;
      const parts = [];
      const rq6 = _getReal6lQuote(q['CME:6L1!']);
      if (rq6) parts.push(`CME 6L1! ${_fmtPx(rq6.price, 5)} (${_fmtChg(rq6.chg)[0]})`);
      if (q['AMEX:EWZ']) {
        let ewzStr = `EWZ $${_fmtPx(q['AMEX:EWZ'].price, 2)} (${_fmtChg(q['AMEX:EWZ'].chg)[0]})`;
        if (_nyPhase === 'PRE' && _ewzHasRealPre) ewzStr += ` [Pré $${_fmtPx(q['AMEX:EWZ'].pre, 2)} ${_fmtChg(q['AMEX:EWZ'].preChg)[0]}]`;
        parts.push(ewzStr);
      }
      if (q['TVC:DXY']) parts.push(`DXY ${_fmtPx(q['TVC:DXY'].price, 2)} (${_fmtChg(q['TVC:DXY'].chg)[0]})`);
      if (q['CME_MINI:ES1!']) parts.push(`S&P Fut ${_fmtPx(q['CME_MINI:ES1!'].price, 2)} (${_fmtChg(q['CME_MINI:ES1!'].chg)[0]})`);
      if (lastPtax) parts.push(`PTAX R$ ${Number(lastPtax[1]).toFixed(4)}`);
      readEl.textContent = parts.length ? parts.join('  ·  ') : 'Sem sinal no momento.';
    }
  } catch {} finally {
    MON_LOAD_BUSY = false;
  }
}

async function _fetchSpotRealtime() {
  try {
    const r = await fetch('https://scanner.tradingview.com/global/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: '{"symbols":{"tickers":["FX_IDC:USDBRL"]},"columns":["name","close","change"]}'
    });
    if (!r.ok) return;
    const d = await r.json();
    const row = (d?.data || []).find(x => x.s === 'FX_IDC:USDBRL');
    const px = row?.d?.[1];
    const chg = row?.d?.[2];
    if (px > 0) _renderSpotEl(px, chg);
  } catch {}
}

function initMonitorView() {
  if (STATIC_MODE) fetch('https://visaomacro-api.onrender.com/api/health', { cache: 'no-store' }).catch(() => {});
  _loadMonitorData();
  if (MONITOR_INITED) return;
  MONITOR_INITED = true;

  _tickMonitorClock();
  MONITOR_CLOCK_TIMER = setInterval(() => {
    if (!document.hidden) _tickMonitorClock();
  }, 1000);
  MONITOR_DATA_TIMER = setInterval(() => {
    if (ACTIVE_VIEW === 'monitor' && !document.hidden) _loadMonitorData();
  }, 4000);
  window.addEventListener('offline', () => {
    const sig = document.getElementById('monSigBadge');
    if (sig) {
      let lastLive = '';
      try { lastLive = localStorage.getItem('mon:last_live_brt') || ''; } catch {}
      sig.textContent = lastLive ? ('OFFLINE · Último: ' + lastLive) : 'OFFLINE';
      sig.classList.add('off');
    }
  });
  window.addEventListener('online', () => {
    if (ACTIVE_VIEW === 'monitor') _loadMonitorData();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && ACTIVE_VIEW === 'monitor') {
      _tickMonitorClock();
      _loadMonitorData();
    }
  });

  _update6lParity();
  const inp = document.getElementById('mon6lInput');
  if (inp) inp.addEventListener('input', () => { MON_AUTO_6L = false; _update6lParity(); });

  document.querySelectorAll('#monChartModeBar .mon-btn').forEach(b => {
    b.onclick = () => setMonitorChartMode(b.dataset.mode);
  });
  document.querySelectorAll('#mon6lTfBar .mon-btn[data-tf]').forEach(b => {
    b.onclick = () => {
      MON_6L_TF = b.dataset.tf;
      _render6lNativeChart(true);
      if (MON_CURRENT_CHART_MODE === 'split' && MON_EWZ_MODE === 'canvas') _renderEwzChart(true);
    };
  });
  const stBtn = document.getElementById('mon6lStyleBtn');
  if (stBtn) stBtn.onclick = () => {
    MON_6L_STYLE = (MON_6L_STYLE === 'area') ? 'candles' : 'area';
    _render6lNativeChart(false);
  };
  document.querySelectorAll('#monEwzTfBar .mon-btn[data-tf]').forEach(b => {
    b.onclick = () => {
      MON_EWZ_TF = b.dataset.tf;
      _renderEwzChart(true);
    };
  });
  const ewzStBtn = document.getElementById('monEwzStyleBtn');
  if (ewzStBtn) ewzStBtn.onclick = () => {
    MON_EWZ_STYLE = (MON_EWZ_STYLE === 'area') ? 'candles' : 'area';
    _renderEwzChart(false);
  };
  const ewzBtn = document.getElementById('monEwzToggleBtn');
  if (ewzBtn) ewzBtn.onclick = () => {
    MON_EWZ_MODE = (MON_EWZ_MODE === 'canvas') ? 'tv' : 'canvas';
    _renderEwzChart(true);
  };

  document.querySelectorAll('#monCalD1Filters .mon-btn[data-imp]').forEach(b => {
    b.onclick = () => {
      MON_CAL_IMP_FILTER = (typeof _monToggleImpFilter === 'function')
        ? _monToggleImpFilter(MON_CAL_IMP_FILTER, b.dataset.imp || 'all')
        : (b.dataset.imp || 'all');
      if (typeof MON_LAST_D1_KEY !== 'undefined') MON_LAST_D1_KEY = '';
      if (typeof _monSyncImpButtons === 'function') _monSyncImpButtons('#monCalD1Filters', MON_CAL_IMP_FILTER);
      else document.querySelectorAll('#monCalD1Filters .mon-btn[data-imp]').forEach(x => x.classList.toggle('active', x === b));
      if (typeof _renderMonitorCalMaster === 'function') _renderMonitorCalMaster(MON_CAL_D1_SNAP, MON_BR_SNAP, MON_US_SNAP);
      else _renderMonitorCalD1(MON_CAL_D1_SNAP, MON_BR_SNAP);
    };
  });
  if (typeof _initMonitorPhase3 === 'function') _initMonitorPhase3();
  setMonitorChartMode('split');
}

/* ============ PHASE 3: MONITOR MACRO DESK BAR, B3 ROLLOVER, PREP & REACAO ============ */
var MON_CAL_SCOPE = 'today';
var MON_CAL_CC_FILTER = 'all';
var MON_CAL_CURRENT_LIST = [];
var MON_CAL_ALL_HIST = [];
var MON_ALERT_ENABLED = false;
var MON_ALERT_FIRED = {};
var MON_FOCUS_UNTIL = 0;
var MON_FOCUS_LABEL = '';
var MON_LAST_D1_KEY = ''; MON_LAST_LIVE_KEY = '';
var MON_P3_INITED = false;

var MON_COPOM_DATES = [
  '2025-01-29','2025-03-19','2025-05-07','2025-06-18','2025-07-30','2025-09-17','2025-11-05','2025-12-10',
  '2026-01-28','2026-03-18','2026-04-29','2026-06-17','2026-08-05','2026-09-16','2026-11-04','2026-12-09',
  '2027-01-27','2027-03-17','2027-04-28','2027-06-16','2027-08-04','2027-09-15','2027-11-03','2027-12-08'
];
var MON_FOMC_DATES = [
  '2025-01-29','2025-03-19','2025-05-07','2025-06-18','2025-07-30','2025-09-17','2025-10-29','2025-12-10',
  '2026-01-28','2026-03-18','2026-04-29','2026-06-17','2026-07-29','2026-09-16','2026-10-28','2026-12-09',
  '2027-01-27','2027-03-17','2027-04-28','2027-06-09','2027-07-28','2027-09-22','2027-10-27','2027-12-08'
];

function _monLoadPrefs() {
  try {
    var p = JSON.parse(localStorage.getItem('vm_mon_prefs_v1') || '{}');
    MON_ALERT_ENABLED = Boolean(p.alert5m);
    if (p.compact) document.body.classList.add('mon-compact-mode');
  } catch {}
}
function _monSavePrefs() {
  try {
    localStorage.setItem('vm_mon_prefs_v1', JSON.stringify({
      alert5m: MON_ALERT_ENABLED,
      compact: document.body.classList.contains('mon-compact-mode')
    }));
  } catch {}
}
function _monLoadPrepNotes() {
  try { return JSON.parse(localStorage.getItem('vm_mon_prep_v1') || '{}') || {}; } catch { return {}; }
}
function _monSavePrepNote(key, data) {
  var all = _monLoadPrepNotes();
  all[key] = Object.assign({ savedAt: new Date().toISOString() }, data);
  try { localStorage.setItem('vm_mon_prep_v1', JSON.stringify(all)); } catch {}
}
function _monPrepKey(ev) {
  return (_monNormCountry(ev.country) + '|' + _monNormEventTitle(ev.title)).toLowerCase();
}
function _monNormCountry(c) {
  var u = String(c || '').toUpperCase().trim();
  if (u === 'BRASIL' || u === 'BRAZIL' || u === 'BRL' || u === 'BR' || u === 'BRA') return 'BR';
  if (u === 'EUA' || u === 'USA' || u === 'US' || u === 'USD' || u === 'ESTADOS UNIDOS') return 'US';
  if (u === 'ZONA DO EURO' || u === 'EUR' || u === 'EU' || u === 'EZ' || u === 'ALEMANHA' || u === 'EUROPA') return 'EU';
  if (u === 'REINO UNIDO' || u === 'GBP' || u === 'UK' || u === 'GB') return 'GB';
  if (u === 'CHINA' || u === 'CNY' || u === 'CN') return 'CN';
  if (u === 'JAP\u00c3O' || u === 'JAPAO' || u === 'JPY' || u === 'JP') return 'JP';
  return u.slice(0, 4) || 'GLB';
}
function _monNormEventTitle(t) {
  var s = String(t || '').trim();
  s = s.replace(/\s*\((?:Jan|Fev|Feb|Mar|Abr|Apr|Mai|May|Jun|Jul|Ago|Aug|Set|Sep|Out|Oct|Nov|Dez|Dec|Q[1-4]|T[1-4]|1T|2T|3T|4T|Prelim|Final|Rev)[^)]*\)/gi, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}
function _monTodayBrtParts() {
  var parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).formatToParts(new Date());
  var m = {};
  parts.forEach(function(p) { m[p.type] = p.value; });
  var y = Number(m.year), mo = Number(m.month), d = Number(m.day);
  var h = Number(m.hour) % 24, mi = Number(m.minute), s = Number(m.second);
  return { iso: m.year + '-' + m.month + '-' + m.day, y: y, m: mo, d: d, h: h, min: mi, sec: s, totalSec: h * 3600 + mi * 60 + s };
}
function _monAddDaysIso(iso, delta) {
  var p = iso.split('-').map(Number);
  var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + delta));
  return dt.toISOString().slice(0, 10);
}
function _monBusinessDaysBetween(isoA, isoB) {
  if (!isoA || !isoB || isoB <= isoA) return 0;
  var pA = isoA.split('-').map(Number), pB = isoB.split('-').map(Number);
  var cur = new Date(Date.UTC(pA[0], pA[1] - 1, pA[2]));
  var end = new Date(Date.UTC(pB[0], pB[1] - 1, pB[2]));
  var cnt = 0;
  while (cur < end && cnt < 90) {
    cur.setUTCDate(cur.getUTCDate() + 1);
    var wd = cur.getUTCDay();
    if (wd !== 0 && wd !== 6) cnt++;
  }
  return cnt;
}
function _monLastBizDayOfMonth(y, m1) {
  var dt = new Date(Date.UTC(y, m1, 0));
  while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}
function _monThirdFridayOfMonth(y, m1) {
  var dt = new Date(Date.UTC(y, m1 - 1, 1));
  var fridays = 0;
  while (dt.getUTCMonth() === m1 - 1) {
    if (dt.getUTCDay() === 5) {
      fridays++;
      if (fridays === 3) return dt.toISOString().slice(0, 10);
    }
    dt.setUTCDate(dt.getUTCDate() + 1);
  }
  return '';
}
function _monWinExpiry(y, m1) {
  var em = (m1 % 2 === 0) ? m1 : (m1 + 1);
  var ey = y;
  if (em > 12) { em = 2; ey++; }
  function calcFor(yy, mm) {
    var d15 = new Date(Date.UTC(yy, mm - 1, 15));
    var wd = d15.getUTCDay(); // 3 = Wed
    var diff = 3 - wd;
    if (diff > 3) diff -= 7;
    if (diff < -3) diff += 7;
    d15.setUTCDate(15 + diff);
    return { iso: d15.toISOString().slice(0, 10), y: yy, m: mm };
  }
  var todayIso = _monTodayBrtParts().iso;
  var cand = calcFor(ey, em);
  if (cand.iso < todayIso) {
    em += 2;
    if (em > 12) { em = 2; ey++; }
    cand = calcFor(ey, em);
  }
  var codes = { 2: 'G', 4: 'J', 6: 'M', 8: 'Q', 10: 'V', 12: 'Z' };
  cand.ticker = 'WIN' + (codes[cand.m] || 'G') + String(cand.y).slice(-2);
  return cand;
}
function _monWdoActiveContract(todayIso, y, m1) {
  var letters = ['', 'F', 'G', 'H', 'J', 'K', 'M', 'N', 'Q', 'U', 'V', 'X', 'Z'];
  var ptaxCur = _monLastBizDayOfMonth(y, m1);
  var nextM = m1 + 1, nextY = y;
  if (nextM > 12) { nextM = 1; nextY++; }
  var rollIso = ptaxCur;
  if (todayIso > ptaxCur) {
    var nm2 = nextM + 1, ny2 = nextY;
    if (nm2 > 12) { nm2 = 1; ny2++; }
    return { ticker: 'WDO' + letters[nm2] + String(ny2).slice(-2), nextTicker: 'WDO' + letters[(nm2 % 12) + 1] + String(nm2 === 12 ? ny2 + 1 : ny2).slice(-2), rollIso: _monLastBizDayOfMonth(nextY, nextM) };
  }
  var nmAfter = (nextM % 12) + 1;
  var nyAfter = (nextM === 12) ? (nextY + 1) : nextY;
  return {
    ticker: 'WDO' + letters[nextM] + String(nextY).slice(-2),
    nextTicker: 'WDO' + letters[nmAfter] + String(nyAfter).slice(-2),
    rollIso: rollIso
  };
}
function _monPlayBeep(kind) {
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    var ctx = new AC();
    var freqs = kind === '1m' ? [880, 1175] : (kind === 'release' ? [1046, 1318, 1568] : [660, 880]);
    freqs.forEach(function(fr, idx) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = fr;
      g.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.14);
      g.gain.exponentialRampToValueAtTime(0.11, ctx.currentTime + idx * 0.14 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.14 + 0.12);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + idx * 0.14);
      o.stop(ctx.currentTime + idx * 0.14 + 0.13);
    });
  } catch {}
}

function _monStartFocusLock(label, seconds) {
  MON_FOCUS_UNTIL = Date.now() + (seconds || 300) * 1000;
  MON_FOCUS_LABEL = label || 'Divulga\u00e7\u00e3o macro relevante';
  var b = document.getElementById('monFocusBanner');
  var tx = document.getElementById('monFocusText');
  var btn = document.getElementById('monFocusLockBtn');
  if (tx) tx.textContent = MON_FOCUS_LABEL + ' \u2014 evite entradas impulsivas nos primeiros 5 minutos; observe absor\u00e7\u00e3o e fechamento do candle de 5m.';
  if (b) b.hidden = false;
  if (btn) btn.classList.add('focus-on');
}
function _monStopFocusLock() {
  MON_FOCUS_UNTIL = 0;
  var b = document.getElementById('monFocusBanner');
  var btn = document.getElementById('monFocusLockBtn');
  if (b) b.hidden = true;
  if (btn) btn.classList.remove('focus-on');
}

function _monRenderDeskChips(brt) {
  var el = document.getElementById('monDeskChips');
  if (!el) return;
  var chips = [];
  var today = brt.iso;
  // Copom Blackout (7 days before decision)
  for (var i = 0; i < MON_COPOM_DATES.length; i++) {
    var cd = MON_COPOM_DATES[i];
    if (cd >= today) {
      var diffC = Math.round((Date.parse(cd + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86400000);
      if (diffC === 0) chips.push('<span class="mon-chip alert" title="Decis\u00e3o do Copom hoje ap\u00f3s 18h30 BRT">🏛\ufe0f COPOM HOJE</span>');
      else if (diffC <= 7) chips.push('<span class="mon-chip warn" title="Per\u00edodo de sil\u00eancio do Banco Central (Copom em ' + _fmtIsoBr(cd) + ')">🤫 Sil\u00eancio Copom (D-' + diffC + ')</span>');
      break;
    }
  }
  // FOMC Blackout (10 days before decision)
  for (var j = 0; j < MON_FOMC_DATES.length; j++) {
    var fd = MON_FOMC_DATES[j];
    if (fd >= today) {
      var diffF = Math.round((Date.parse(fd + 'T12:00:00Z') - Date.parse(today + 'T12:00:00Z')) / 86400000);
      if (diffF === 0) chips.push('<span class="mon-chip alert" title="Decis\u00e3o do FOMC / Fed hoje">🇺🇸 FOMC HOJE</span>');
      else if (diffF <= 10) chips.push('<span class="mon-chip warn" title="Fed Blackout Period (FOMC em ' + _fmtIsoBr(fd) + ')">🤫 Blackout Fed (D-' + diffF + ')</span>');
      break;
    }
  }
  // PTAX & Expiries
  var wdoC = _monWdoActiveContract(today, brt.y, brt.m);
  var duPtax = _monBusinessDaysBetween(today, wdoC.rollIso);
  if (today === wdoC.rollIso) chips.push('<span class="mon-chip alert" title="Forma\u00e7\u00e3o da PTAX de fechamento do m\u00eas e rolagem WDOFUT">\u26a1 PTAX HOJE (' + wdoC.ticker + ')</span>');
  else if (duPtax <= 3) chips.push('<span class="mon-chip warn" title="PTAX em ' + _fmtIsoBr(wdoC.rollIso) + '">PTAX em ' + duPtax + ' du</span>');

  var winC = _monWinExpiry(brt.y, brt.m);
  var duWin = _monBusinessDaysBetween(today, winC.iso);
  if (today === winC.iso) chips.push('<span class="mon-chip alert">Venc. ' + winC.ticker + ' HOJE</span>');
  else if (duWin <= 2) chips.push('<span class="mon-chip info">' + winC.ticker + ' em ' + duWin + ' du</span>');

  var optIso = _monThirdFridayOfMonth(brt.y, brt.m);
  if (optIso >= today) {
    var duOpt = _monBusinessDaysBetween(today, optIso);
    var isTW = (brt.m % 3 === 0);
    if (today === optIso) chips.push('<span class="mon-chip alert">' + (isTW ? 'Triple Witching HOJE' : 'Venc. Op\u00e7\u00f5es HOJE') + '</span>');
    else if (duOpt <= 2) chips.push('<span class="mon-chip info">' + (isTW ? 'Triple Witching' : 'Op\u00e7\u00f5es') + ' em ' + duOpt + ' du</span>');
  }
  el.innerHTML = chips.join('');
}

function _monTickDeskClocks() {
  var now = new Date();
  function tzInfo(tz, openMin, closeMin, preMin) {
    try {
      var parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false
      }).formatToParts(now);
      var m = {};
      parts.forEach(function(p) { m[p.type] = p.value; });
      var hm = Number(m.hour) * 60 + Number(m.minute);
      var wk = (m.weekday === 'Sat' || m.weekday === 'Sun');
      var st = 'closed';
      if (!wk) {
        if (hm >= openMin && hm < closeMin) st = 'open';
        else if (preMin && hm >= preMin && hm < openMin) st = 'pre';
      }
      return { txt: m.hour + ':' + m.minute, st: st };
    } catch { return { txt: '--:--', st: 'closed' }; }
  }
  var ny = tzInfo('America/New_York', 570, 960, 240);
  var ldn = tzInfo('Europe/London', 480, 990, 420);
  var elNy = document.getElementById('monTimeNy'), dotNy = document.getElementById('monDotNy');
  var elLdn = document.getElementById('monTimeLdn'), dotLdn = document.getElementById('monDotLdn');
  if (elNy) elNy.textContent = ny.txt;
  if (dotNy) dotNy.className = 'mon-tz-dot ' + (ny.st === 'open' ? 'open' : (ny.st === 'pre' ? 'pre' : ''));
  if (elLdn) elLdn.textContent = ldn.txt;
  if (dotLdn) dotLdn.className = 'mon-tz-dot ' + (ldn.st === 'open' ? 'open' : (ldn.st === 'pre' ? 'pre' : ''));

  var brt = _monTodayBrtParts();
  if (brt.sec === 0 || !document.getElementById('monDeskChips')?.children.length) {
    _monRenderDeskChips(brt);
  }

  // Focus lock countdown
  if (MON_FOCUS_UNTIL > 0) {
    var remMs = MON_FOCUS_UNTIL - Date.now();
    if (remMs <= 0) {
      _monStopFocusLock();
    } else {
      var rs = Math.ceil(remMs / 1000);
      var mm = String(Math.floor(rs / 60)).padStart(2, '0');
      var ss = String(rs % 60).padStart(2, '0');
      var cdEl = document.getElementById('monFocusCountdown');
      if (cdEl) cdEl.textContent = mm + ':' + ss;
    }
  }

  // Next high-impact event countdown + 5m / 1m alerts
  _monTickNextEventCountdown(brt);
}

function _monTickNextEventCountdown(brt) {
  var bar = document.getElementById('monCalNextBar');
  var txEl = document.getElementById('monCalNextText');
  var cdEl = document.getElementById('monCalNextCd');
  if (!bar || !MON_CAL_ALL_HIST.length) return;

  var todayEvs = MON_CAL_ALL_HIST.filter(function(e) {
    if (e.date !== brt.iso) return false;
    var imp = String(e.impact || '').toLowerCase();
    return (e.stars === 3 || imp === 'high' || imp === 'alto') && /^\d{2}:\d{2}/.test(String(e.time || ''));
  });
  if (!todayEvs.length) { bar.hidden = true; return; }

  var best = null;
  var bestDiff = 1e9;
  for (var i = 0; i < todayEvs.length; i++) {
    var e = todayEvs[i];
    var hm = String(e.time).slice(0, 5).split(':').map(Number);
    var evSec = hm[0] * 3600 + hm[1] * 60;
    var diff = evSec - brt.totalSec;
    // Trigger sound alerts & auto focus lock
    var evId = e.date + '|' + e.time + '|' + e.title;
    if (MON_ALERT_ENABLED) {
      if (diff <= 300 && diff > 295 && !MON_ALERT_FIRED[evId + ':5m']) {
        MON_ALERT_FIRED[evId + ':5m'] = true;
        _monPlayBeep('5m');
      }
      if (diff <= 60 && diff > 55 && !MON_ALERT_FIRED[evId + ':1m']) {
        MON_ALERT_FIRED[evId + ':1m'] = true;
        _monPlayBeep('1m');
      }
    }
    if (diff <= 0 && diff > -5 && !MON_ALERT_FIRED[evId + ':rel']) {
      MON_ALERT_FIRED[evId + ':rel'] = true;
      if (MON_ALERT_ENABLED) _monPlayBeep('release');
      _monStartFocusLock(_monNormCountry(e.country) + ' \u2022 ' + e.title + ' (' + e.time + ')', 300);
    }
    if (diff >= -300 && diff < bestDiff) {
      bestDiff = diff;
      best = e;
    }
  }
  if (!best) { bar.hidden = true; return; }
  bar.hidden = false;
  var cc = _monNormCountry(best.country);
  if (bestDiff > 0) {
    var h = Math.floor(bestDiff / 3600);
    var m = Math.floor((bestDiff % 3600) / 60);
    var s = bestDiff % 60;
    var cd = (h > 0 ? (h + 'h ') : '') + String(m).padStart(2, '0') + 'm ' + String(s).padStart(2, '0') + 's';
    if (txEl) txEl.innerHTML = '<strong>\u23f1\ufe0f Pr\u00f3ximo \u2605\u2605\u2605:</strong> ' + _monCalEsc(best.time) + ' [' + _monCalEsc(cc) + '] ' + _monCalEsc(best.title) + (best.forecast && best.forecast !== '\u2014' ? ' &middot; Consenso: <strong>' + _monCalEsc(best.forecast) + '</strong>' : '');
    if (cdEl) { cdEl.textContent = 'em ' + cd; cdEl.style.color = bestDiff <= 300 ? '#f59e0b' : '#60a5fa'; }
  } else {
    var ago = Math.abs(bestDiff);
    var am = Math.floor(ago / 60), as = ago % 60;
    if (txEl) txEl.innerHTML = '<strong>🔴 REC\u00c9M-DIVULGADO:</strong> [' + _monCalEsc(cc) + '] ' + _monCalEsc(best.title);
    if (cdEl) { cdEl.textContent = 'h\u00e1 ' + String(am).padStart(2, '0') + 'm ' + String(as).padStart(2, '0') + 's'; cdEl.style.color = '#ef4444'; }
  }
}

function _monComputeLiveRiskScore(q) {
  var vix = q['TVC:VIX']?.price;
  var vixChg = q['TVC:VIX']?.chg || 0;
  var dxyChg = q['TVC:DXY']?.chg || 0;
  var spxChg = (q['CME_MINI:ES1!'] || q['TVC:SPX'])?.chg || 0;
  var us10Chg = q['TVC:US10Y']?.chg || 0;
  var brlChg = q['FX_IDC:USDBRL'] ? q['FX_IDC:USDBRL'].chg : (q['CME:6L1!'] ? -(q['CME:6L1!'].chg || 0) : 0);
  var mxnChg = q['FX_IDC:USDMXN']?.chg || 0;
  if (vix === undefined && !dxyChg && !spxChg) return null;
  var s = 22;
  if (vix !== undefined) s += Math.max(0, Math.min(34, (vix - 13) * 2.1));
  if (vixChg > 0) s += Math.min(14, vixChg * 1.1);
  if (dxyChg > 0) s += Math.min(12, dxyChg * 10);
  if (spxChg < 0) s += Math.min(16, Math.abs(spxChg) * 8);
  if (us10Chg > 0) s += Math.min(8, us10Chg * 2.2);
  if (brlChg > 0) s += Math.min(10, brlChg * 6);
  if (mxnChg > 0) s += Math.min(6, mxnChg * 5);
  s = Math.max(0, Math.min(100, Math.round(s)));
  var lbl = s >= 70 ? 'ALTO (Risk-Off)' : (s >= 45 ? 'MODERADO' : 'BAIXO (Risk-On)');
  var cls = s >= 70 ? 'high' : (s >= 45 ? 'mod' : 'low');
  return { score: s, lbl: lbl, cls: cls };
}

function _monUpdateDeskModules(q, b3, br, us) {
  // 1. Live Risk Pill
  var rk = _monComputeLiveRiskScore(q || {});
  var rkEl = document.getElementById('monRiskPill');
  if (rkEl && rk) {
    rkEl.className = 'mon-risk-pill ' + rk.cls;
    rkEl.textContent = 'Risco ' + rk.score + '/100 \u00b7 ' + rk.lbl;
  }

  // 2. B3 Parity & PTAX Window
  var brt = _monTodayBrtParts();
  var q6l = q ? q['CME:6L1!'] : null;
  var qSpot = q ? q['FX_IDC:USDBRL'] : null;
  var ptaxArr = (br && br.sgs && Array.isArray(br.sgs.ptax)) ? br.sgs.ptax : [];
  var lastPtax = ptaxArr.length ? ptaxArr[ptaxArr.length - 1] : null;
  var parPrice = (q6l && q6l.price > 0) ? (1 / q6l.price) : null;
  var spotPrice = (qSpot && qSpot.price > 0) ? qSpot.price : null;
  var ptaxVal = lastPtax ? Number(lastPtax[1]) : null;
  var spreadPts = (parPrice && spotPrice) ? ((parPrice - spotPrice) * 1000) : null;
  var vsPtaxPts = (parPrice && ptaxVal) ? ((parPrice - ptaxVal) * 1000) : null;

  var ptaxSlots = [
    { h: 10, lbl: '1\u00aa 10h' },
    { h: 11, lbl: '2\u00aa 11h' },
    { h: 12, lbl: '3\u00aa 12h' },
    { h: 13, lbl: '4\u00aa 13h' }
  ];
  var curMin = brt.h * 60 + brt.min;
  var ptaxSt = 'Fora da janela';
  var slotsHtml = ptaxSlots.map(function(sl) {
    var sm = sl.h * 60;
    var cls = 'mon-ptax-slot';
    if (curMin >= sm && curMin <= sm + 12) { cls += ' now'; ptaxSt = sl.lbl + ' ATIVA'; }
    else if (curMin > sm + 12 && curMin < 1140) { cls += ' done'; }
    return '<div class="' + cls + '">' + sl.lbl + '</div>';
  }).join('');
  if (curMin >= 793 && curMin < 1140) ptaxSt = 'PTAX Fechada';
  else if (curMin < 600 && curMin >= 480) ptaxSt = 'Pr\u00f3x. 10h00';

  var stEl = document.getElementById('monPtaxStatus');
  if (stEl) {
    stEl.textContent = ptaxSt;
    stEl.className = 'mon-chip ' + (ptaxSt.indexOf('ATIVA') >= 0 ? 'alert' : 'info');
  }
  var parBody = document.getElementById('monB3ParityBody');
  if (parBody) {
    parBody.innerHTML = ''
      + '<div class="mon-b3-kv"><span class="k">WDOFUT impl\u00edcito (1000/6L1!)</span><span class="v">' + (parPrice ? (parPrice * 1000).toFixed(1).replace('.', ',') + ' pts' : '--') + '</span></div>'
      + '<div class="mon-b3-kv"><span class="k">D\u00f3lar Spot (USD/BRL)</span><span class="v">' + (spotPrice ? 'R$ ' + spotPrice.toFixed(4).replace('.', ',') : '--') + '</span></div>'
      + '<div class="mon-b3-kv"><span class="k">Pr\u00eamio 6L1! vs Spot</span><span class="v ' + (spreadPts > 0 ? 'mon-up' : (spreadPts < 0 ? 'mon-dn' : '')) + '">' + (spreadPts !== null ? ((spreadPts > 0 ? '+' : '') + spreadPts.toFixed(1).replace('.', ',') + ' pts') : '--') + '</span></div>'
      + '<div class="mon-b3-kv"><span class="k">\u00daltima PTAX (' + (lastPtax ? _monCalEsc(lastPtax[0]) : '--') + ')</span><span class="v">' + (ptaxVal ? 'R$ ' + ptaxVal.toFixed(4).replace('.', ',') : '--') + (vsPtaxPts !== null ? ' (' + (vsPtaxPts > 0 ? '+' : '') + vsPtaxPts.toFixed(0) + ' pts)' : '') + '</span></div>'
      + '<div class="mon-ptax-strip">' + slotsHtml + '</div>';
  }

  // 3. Active Contracts & Rollover (WDO / WIN / Options)
  var wdoC = _monWdoActiveContract(brt.iso, brt.y, brt.m);
  var duWdo = _monBusinessDaysBetween(brt.iso, wdoC.rollIso);
  var winC = _monWinExpiry(brt.y, brt.m);
  var duWin = _monBusinessDaysBetween(brt.iso, winC.iso);
  var optIso = _monThirdFridayOfMonth(brt.y, brt.m);
  var duOpt = optIso >= brt.iso ? _monBusinessDaysBetween(brt.iso, optIso) : 0;
  var rollChip = document.getElementById('monRollAlertChip');
  if (rollChip) {
    if (duWdo <= 2) { rollChip.textContent = 'ROLAGEM WDO'; rollChip.className = 'mon-chip alert'; }
    else if (duWin <= 2) { rollChip.textContent = 'ROLAGEM WIN'; rollChip.className = 'mon-chip warn'; }
    else { rollChip.textContent = 'Ciclo Regular'; rollChip.className = 'mon-chip'; }
  }
  var rollBody = document.getElementById('monB3RollBody');
  if (rollBody) {
    var b3Flux = (br && br.b3_fluxo) ? br.b3_fluxo : null;
    var flLastObj = (b3Flux && b3Flux.lastDay && typeof b3Flux.lastDay === 'object') ? b3Flux.lastDay : ((b3Flux && Array.isArray(b3Flux.days) && b3Flux.days.length) ? b3Flux.days[0] : null);
    var flDate = (b3Flux && b3Flux.lastDateBr) || (flLastObj && (flLastObj.dateBr || flLastObj.date)) || '';
    var flValRaw = flLastObj ? (flLastObj.estrangeiro ?? flLastObj.est ?? null) : null;
    var flVal = (flValRaw !== null && flValRaw !== undefined && !Number.isNaN(Number(flValRaw))) ? Number(flValRaw) : null;
    var flMesObj = b3Flux ? b3Flux.monthSum : null;
    var flMesRaw = (flMesObj && typeof flMesObj === 'object') ? (flMesObj.estrangeiro ?? flMesObj.est ?? null) : flMesObj;
    var flMes = (flMesRaw !== null && flMesRaw !== undefined && !Number.isNaN(Number(flMesRaw))) ? Number(flMesRaw) : null;
    rollBody.innerHTML = ''
      + '<div class="mon-b3-kv"><span class="k">Mini D\u00f3lar vigente</span><span class="v">' + wdoC.ticker + ' \u2192 ' + wdoC.nextTicker + '</span></div>'
      + '<div class="mon-b3-kv"><span class="k">PTAX / Rolagem WDOFUT</span><span class="v">' + _fmtIsoBr(wdoC.rollIso) + ' (' + (duWdo === 0 ? 'HOJE' : duWdo + ' du') + ')</span></div>'
      + '<div class="mon-b3-kv"><span class="k">Mini \u00cdndice vigente</span><span class="v">' + winC.ticker + ' (' + _fmtIsoBr(winC.iso) + ' \u00b7 ' + (duWin === 0 ? 'HOJE' : duWin + ' du') + ')</span></div>'
      + '<div class="mon-b3-kv"><span class="k">Venc. Op\u00e7\u00f5es (3\u00aa sex)</span><span class="v">' + (optIso ? _fmtIsoBr(optIso) + (optIso >= brt.iso ? ' (' + duOpt + ' du)' : ' (passou)') : '--') + '</span></div>'
      + '<div class="mon-b3-kv"><span class="k">Fluxo Estrang. B3 (' + (flDate ? _monCalEsc(flDate) : '--') + ')</span><span class="v ' + (flVal !== null ? (flVal >= 0 ? 'mon-up' : 'mon-dn') : '') + '">' + (flVal !== null ? ((flVal >= 0 ? '+' : '') + flVal.toFixed(0) + ' mi') : '--') + (flMes !== null ? ' | M\u00eas: ' + (flMes >= 0 ? '+' : '') + (flMes / 1000).toFixed(1).replace('.', ',') + ' bi' : '') + '</span></div>';
  }

  // 4. Top 5 Liquid DI1 Vertices (real B3 data from br.di.vertices)
  var diVerts = (br && br.di && Array.isArray(br.di.vertices)) ? br.di.vertices : [];
  var diAsOfEl = document.getElementById('monDiAsOf');
  if (diAsOfEl && br && br.di && br.di.asOf) diAsOfEl.textContent = String(br.di.asOf).slice(0, 16);
  var diBody = document.getElementById('monB3DiBody');
  var b3Badge = document.getElementById('monB3DeskBadge');
  if (diBody) {
    if (!diVerts.length) {
      diBody.innerHTML = '<span style="opacity:.7;">Curva DI1 indispon\u00edvel no snapshot.</span>';
    } else {
      var sorted = diVerts.slice().filter(function(v) { return Array.isArray(v) && Number(v[5] || 0) > 0; }).sort(function(a, b) { return Number(b[5] || 0) - Number(a[5] || 0); });
      var top5 = sorted.slice(0, 5);
      var maxVol = top5.length ? Number(top5[0][5] || 1) : 1;
      var totVol = sorted.reduce(function(acc, v) { return acc + Number(v[5] || 0); }, 0);
      if (b3Badge) b3Badge.textContent = 'DI1 Vol: ' + Math.round(totVol).toLocaleString('pt-BR') + ' cts \u00b7 ' + wdoC.ticker;
      diBody.innerHTML = '<div class="mon-di-mini">' + top5.map(function(v) {
        var tk = v[6] || v[0] || 'DI1';
        var rate = Number(v[2] || 0);
        var bps = Number(v[4] || 0);
        var vol = Number(v[5] || 0);
        var pct = Math.max(8, Math.round((vol / maxVol) * 100));
        var bCls = bps > 0.2 ? 'mon-up' : (bps < -0.2 ? 'mon-dn' : 'mon-neu');
        var bTxt = (bps > 0 ? '+' : '') + bps.toFixed(1).replace('.', ',') + ' bp';
        return '<div class="mon-di-row" title="' + _monCalEsc(tk) + ' \u2022 Vol: ' + Math.round(vol).toLocaleString('pt-BR') + ' contratos">'
          + '<strong>' + _monCalEsc(tk) + '</strong>'
          + '<span>' + rate.toFixed(2).replace('.', ',') + '%</span>'
          + '<span class="' + bCls + '">' + bTxt + '</span>'
          + '<div class="mon-di-barwrap"><div class="mon-di-bar" style="width:' + pct + '%"></div></div>'
          + '</div>';
      }).join('') + '</div>';
    }
  }
}

function _monMergeCalendarSources(br, us) {
  var map = {};
  function ingest(list) {
    if (!Array.isArray(list)) return;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (!e || !e.date || !e.title) continue;
      var k = e.date + '|' + String(e.time || '').slice(0, 5) + '|' + _monNormCountry(e.country) + '|' + String(e.title).trim().toLowerCase();
      if (!map[k]) map[k] = e;
      else {
        // prefer entry with filled actual
        var curA = String(map[k].actual || '').trim();
        var newA = String(e.actual || '').trim();
        if ((!curA || curA === '\u2014' || curA === '-') && newA && newA !== '\u2014' && newA !== '-') map[k] = e;
      }
    }
  }
  if (br && br.calendar) ingest(br.calendar.events);
  if (us && us.calendar) ingest(us.calendar.events);
  var out = Object.keys(map).map(function(k) { return map[k]; });
  out.sort(function(a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return String(a.time || '').localeCompare(String(b.time || ''));
  });
  return out;
}

var MON_CAL_LIVE_IMP = 'all';
var MON_CAL_D1_LIST = [];
var MON_CAL_LIVE_LIST = [];
var MON_LAST_D1_KEY = '';
var MON_LAST_LIVE_KEY = '';

function _monBuildCalTableRows(list, srcTag, notes, emptyMsg) {
  if (!list.length) {
    return '<tr><td colspan="8" style="text-align:center;padding:18px;opacity:0.72;">' + emptyMsg + '</td></tr>';
  }
  var htmlRows = '';
  var lastDateShown = '';
  for (var i = 0; i < list.length; i++) {
    var ev = list[i];
    if (ev.date && ev.date !== lastDateShown) {
      lastDateShown = ev.date;
      var dtTitle = (typeof _fmtPtFullDateJs === 'function') ? _fmtPtFullDateJs(ev.date) : _fmtIsoBr(ev.date);
      htmlRows += '<tr class="mon-cal-date-row"><td colspan="8">' + _monCalEsc(dtTitle) + '</td></tr>';
    }
    var evStars = _monGetEventStars(ev);
    var starsHtml = evStars === 3
      ? '<span title="Alta volatilidade esperada"><span class="mon-star-on">\u2605\u2605\u2605</span></span>'
      : (evStars === 2
        ? '<span title="Volatilidade moderada"><span class="mon-star-on">\u2605\u2605</span><span class="mon-star-off">\u2605</span></span>'
        : '<span title="Baixo impacto"><span class="mon-star-on">\u2605</span><span class="mon-star-off">\u2605\u2605</span></span>');

    var wdo = (typeof _computeWdoResultFallback === 'function') ? _computeWdoResultFallback(ev) : { tone: 'neu', cls: '', txt: '--', reason: '' };
    var isSpeech = (wdo.tone === 'speech');
    var actRaw = String(ev.actual || '').trim();
    var fcRaw = String(ev.forecast || '').trim();
    var prRaw = String(ev.prev || '').trim();
    if (actRaw === '?' || actRaw === '-' || actRaw === '\u2014') actRaw = '';
    if (fcRaw === '?' || fcRaw === '-' || fcRaw === '\u2014') fcRaw = '';
    if (prRaw === '?' || prRaw === '-' || prRaw === '\u2014') prRaw = '';

    var titleHtml = _monCalEsc(ev.title || '') + (isSpeech && typeof _monSpeakerSvg === 'function' ? _monSpeakerSvg() : '');
    var actTd = '', fcTd = '', prTd = '', wdoTd = '';
    if (isSpeech) {
      actTd = '<td class="num"></td>'; fcTd = '<td class="num"></td>'; prTd = '<td class="num"></td>';
      wdoTd = '<td class="wdo-col"><span class="mon-speech-dash">&mdash;</span></td>';
    } else if (!actRaw) {
      actTd = '<td class="num mon-val-pend">Aguard.</td>';
      fcTd = '<td class="num">' + _monCalEsc(fcRaw) + '</td>';
      prTd = '<td class="num">' + _monCalEsc(prRaw) + '</td>';
      wdoTd = '<td class="wdo-col"><span class="mon-pend-pill">Aguard.</span></td>';
    } else {
      var actCls = (wdo.tone === 'pos' ? 'mon-val-pos' : (wdo.tone === 'neg' ? 'mon-val-neg' : 'mon-val-flat'));
      actTd = '<td class="num ' + actCls + '">' + _monCalEsc(actRaw) + '</td>';
      fcTd = '<td class="num">' + _monCalEsc(fcRaw) + '</td>';
      prTd = '<td class="num">' + _monCalEsc(prRaw) + '</td>';
      wdoTd = '<td class="wdo-col"><span class="mon-wdo-pill ' + _monCalEsc(wdo.cls) + '" title="' + _monCalEsc(wdo.reason || '') + '">' + _monCalEsc(wdo.txt) + '</span></td>';
    }

    var pk = _monPrepKey(ev);
    var hasNote = Boolean(notes[pk] && (notes[pk].myConsensus || notes[pk].note));
    var actBtns = '<td class="mon-act-cell"><span class="mon-act-wrap">'
      + '<button type="button" class="mon-act-btn prep' + (hasNote ? ' has-note' : '') + '" data-mon-prep="' + i + '" data-mon-src="' + srcTag + '" title="Cen\u00e1rios pr\u00e9-divulga\u00e7\u00e3o e consenso pessoal">PREP</button>'
      + '<button type="button" class="mon-act-btn react" data-mon-react="' + i + '" data-mon-src="' + srcTag + '" title="Hist\u00f3rico de surpresas e rea\u00e7\u00e3o real da PTAX">REA\u00c7.</button>'
      + '</span></td>';

    htmlRows += '<tr>'
      + '<td style="white-space:nowrap;font-variant-numeric:tabular-nums;">' + _monCalEsc(ev.time || '--:--') + '</td>'
      + '<td>' + (typeof _monFlagSvg === 'function' ? _monFlagSvg(_monNormCountry(ev.country)) : _monCalEsc(ev.country || '')) + '</td>'
      + '<td style="font-weight:600;">' + titleHtml + '</td>'
      + '<td class="imp-col">' + starsHtml + '</td>'
      + actTd + fcTd + prTd + actBtns
      + '</tr>';
  }
  return htmlRows;
}

function _monGetEventStars(r) {
  if (!r) return 1;
  var imp = String(r.impact || '').toLowerCase();
  var st = Number(r.stars);
  if (st === 3 || imp === 'high' || imp === 'alto' || imp === 'alta' || imp === '3') return 3;
  if (st === 2 || imp === 'medium' || imp === 'med' || imp === 'medio' || imp === 'm\u00e9dio' || imp === 'moderado' || imp === 'moderada' || imp === '2') return 2;
  return 1;
}

function _monToggleImpFilter(currentVal, clickedImp) {
  var c = String(clickedImp || 'all').toLowerCase().trim();
  if (!c || c === 'all') return 'all';
  if (c === 'high' || c === 'alto') c = '3';
  if (c === 'medium' || c === 'med' || c === 'medio') c = '2';
  if (c === 'low' || c === 'baixo') c = '1';
  var cur = String(currentVal || 'all').toLowerCase().trim();
  var set = {};
  if (cur && cur !== 'all') {
    cur.split(',').forEach(function(p) {
      p = p.trim();
      if (p === 'high' || p === 'alto') p = '3';
      if (p === 'medium' || p === 'med' || p === 'medio') p = '2';
      if (p === 'low' || p === 'baixo') p = '1';
      if (p === '1' || p === '2' || p === '3') set[p] = true;
    });
  }
  if (set[c]) delete set[c];
  else set[c] = true;
  var keys = Object.keys(set).sort();
  if (!keys.length || keys.length >= 3) return 'all';
  return keys.join(',');
}

function _monSyncImpButtons(containerSel, filterVal) {
  var f = String(filterVal || 'all').toLowerCase().trim();
  var activeSet = {};
  if (f && f !== 'all') {
    f.split(',').forEach(function(p) {
      p = p.trim();
      if (p === '1' || p === '2' || p === '3') activeSet[p] = true;
    });
  }
  var isAll = !Object.keys(activeSet).length;
  document.querySelectorAll(containerSel + ' .mon-btn[data-imp]').forEach(function(btn) {
    var v = String(btn.getAttribute('data-imp') || 'all').toLowerCase();
    btn.classList.toggle('active', v === 'all' ? isAll : Boolean(activeSet[v]));
  });
}

function _monMatchImpFilter(r, flt) {
  var f = String(flt || 'all').toLowerCase().trim();
  if (!f || f === 'all') return true;
  var st = String(_monGetEventStars(r));
  var parts = f.split(',');
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i].trim();
    if (p === st) return true;
    if (st === '3' && (p === 'high' || p === 'alto')) return true;
    if (st === '2' && (p === 'medium' || p === 'med' || p === 'medio')) return true;
    if (st === '1' && (p === 'low' || p === 'baixo')) return true;
  }
  return false;
}

function _renderMonitorCalMaster(calD1, br, us) {
  MON_CAL_ALL_HIST = _monMergeCalendarSources(br, us);
  var brt = _monTodayBrtParts();
  var todayIso = brt.iso;
  var tomIso = _monAddDaysIso(todayIso, 1);
  var weekEndIso = _monAddDaysIso(todayIso, 7);
  var notes = _monLoadPrepNotes();
  var noteCount = Object.keys(notes).length;

  // --- 1. ESQUERDA: D-1 (Boletim Anterior) ---
  var d1Body = document.getElementById('monCalD1Body');
  var d1Badge = document.getElementById('monCalD1DateBadge');
  if (d1Body) {
    var d1Rows = [];
    var d1Iso = '';
    if (calD1 && Array.isArray(calD1.events) && calD1.events.length) {
      d1Rows = calD1.events.slice();
      d1Iso = calD1.d1Date || (d1Rows[0] && d1Rows[0].date) || '';
    } else {
      var past = MON_CAL_ALL_HIST.filter(function(e) { return e.date < todayIso; });
      d1Iso = past.length ? past[past.length - 1].date : '';
      d1Rows = d1Iso ? past.filter(function(e) { return e.date === d1Iso; }) : [];
    }
    var d1Filt = d1Rows.filter(function(r) {
      return _monMatchImpFilter(r, MON_CAL_IMP_FILTER);
    });
    var d1Tot = 0, d1Rel = 0;
    for (var k = 0; k < d1Filt.length; k++) {
      if (typeof _isSpeechEvent === 'function' && _isSpeechEvent(d1Filt[k])) continue;
      d1Tot++;
      var av = String(d1Filt[k].actual || '').trim();
      if (av && av !== '-' && av !== '--' && av !== '\u2014' && av !== '?') d1Rel++;
    }
    if (d1Badge) d1Badge.textContent = (_fmtIsoBr(d1Iso) || 'D-1') + ' \u2022 ' + d1Rel + '/' + d1Tot + ' divulgados';
    var d1Key = MON_CAL_IMP_FILTER + '|' + d1Iso + '|' + d1Filt.length + '|' + d1Rel + '|' + noteCount;
    if (d1Key !== MON_LAST_D1_KEY || !d1Body.children.length || d1Body.querySelector('td[colspan="8"]')) {
      MON_LAST_D1_KEY = d1Key;
      MON_CAL_D1_LIST = d1Filt;
      d1Body.innerHTML = _monBuildCalTableRows(d1Filt, 'd1', notes, 'Nenhum evento D-1 para o filtro selecionado.');
    }
  }

  // --- 2. DIREITA: AGENDA AO VIVO (Hoje / Amanha / Semana) ---
  var liveBody = document.getElementById('monCalLiveBody');
  var liveBadge = document.getElementById('monCalLiveDateBadge');
  var titleEl = document.getElementById('monCalPanelTitle');
  if (liveBody) {
    var lRows = [];
    var lLabel = '';
    if (MON_CAL_SCOPE === 'tomorrow') {
      if (titleEl) titleEl.textContent = 'AGENDA MACRO \u2022 AMANH\u00c3';
      lRows = MON_CAL_ALL_HIST.filter(function(e) { return e.date === tomIso; });
      lLabel = _fmtIsoBr(tomIso);
    } else if (MON_CAL_SCOPE === 'week') {
      if (titleEl) titleEl.textContent = 'AGENDA MACRO \u2022 7 DIAS';
      lRows = MON_CAL_ALL_HIST.filter(function(e) { return e.date >= todayIso && e.date <= weekEndIso; });
      lLabel = _fmtIsoBr(todayIso) + ' a ' + _fmtIsoBr(weekEndIso);
    } else {
      if (titleEl) titleEl.textContent = 'AGENDA MACRO \u2022 HOJE';
      lRows = MON_CAL_ALL_HIST.filter(function(e) { return e.date === todayIso; });
      lLabel = _fmtIsoBr(todayIso);
    }
    var lFilt = lRows.filter(function(r) {
      if (!_monMatchImpFilter(r, MON_CAL_LIVE_IMP)) return false;
      if (MON_CAL_CC_FILTER !== 'all') {
        if (_monNormCountry(r.country) !== MON_CAL_CC_FILTER) return false;
      }
      return true;
    });
    var lTot = 0, lRel = 0;
    for (var j = 0; j < lFilt.length; j++) {
      if (typeof _isSpeechEvent === 'function' && _isSpeechEvent(lFilt[j])) continue;
      lTot++;
      var av2 = String(lFilt[j].actual || '').trim();
      if (av2 && av2 !== '-' && av2 !== '--' && av2 !== '\u2014' && av2 !== '?') lRel++;
    }
    if (liveBadge) liveBadge.textContent = lLabel + ' \u2022 ' + lRel + '/' + lTot + ' divulgados';
    var lKey = MON_CAL_SCOPE + '|' + MON_CAL_LIVE_IMP + '|' + MON_CAL_CC_FILTER + '|' + lFilt.length + '|' + lRel + '|' + noteCount;
    if (lKey !== MON_LAST_LIVE_KEY || !liveBody.children.length || liveBody.querySelector('td[colspan="8"]')) {
      MON_LAST_LIVE_KEY = lKey;
      MON_CAL_LIVE_LIST = lFilt;
      liveBody.innerHTML = _monBuildCalTableRows(lFilt, 'live', notes, 'Nenhum evento encontrado para este filtro. Tente <strong>Semana</strong>.');
    }
  }
}

function _monClassifyIndicator(title, cc) {
  var t = String(title || '').toLowerCase();
  if (/ipca|igp|inpc|cpi|pce|ppi|infla\u00e7|pre\u00e7o|price/.test(t)) return 'inflation';
  if (/selic|copom|fomc|fed|juros|interest rate|taxa b\u00e1sica|bce|boe|boj/.test(t)) return 'rates';
  if (/payroll|emprego|desemprego|caged|pnad|adp|jolts|jobless|seguro-desemprego|claims|sal\u00e1rio|earnings/.test(t)) return 'labor';
  if (/pib|gdp|ibc|pmi|ism|varejo|retail|ind\u00fastria|industrial|servi\u00e7os|services/.test(t)) return 'activity';
  if (/fiscal|prim\u00e1rio|d\u00edvida|balan\u00e7a|comercial|trade|conta corrente|tesouro/.test(t)) return 'fiscal';
  if (/petr\u00f3leo|oil|eia|api|estoques|crude/.test(t)) return 'energy';
  return 'general';
}

function _monBuildPrepScenarios(ev) {
  var cc = _monNormCountry(ev.country);
  var kind = _monClassifyIndicator(ev.title, cc);
  var isBr = (cc === 'BR');
  if (kind === 'inflation') {
    return isBr ? [
      { t: 'Acima do Consenso (Infla\u00e7\u00e3o mais forte)', cls: 'up', b: '<strong>DI Futuro:</strong> abertura de taxa (Copom mais duro).<br><strong>D\u00f3lar futuro:</strong> press\u00e3o mista \u2014 tende a ceder se juro real subir (carry), mas sobe se vier com desancoragem fiscal/servi\u00e7os.<br><strong>Aten\u00e7\u00e3o:</strong> n\u00facleos e servi\u00e7os subjacentes.' },
      { t: 'Em Linha com o Consenso', cls: 'mid', b: '<strong>DI &amp; D\u00f3lar futuro:</strong> movimento inicial contido; mercado gira rapidamente para a composi\u00e7\u00e3o (difus\u00e3o e servi\u00e7os) e fluxo externo.' },
      { t: 'Abaixo do Consenso (Al\u00edvio inflacion\u00e1rio)', cls: 'dn', b: '<strong>DI Futuro:</strong> fechamento da curva (al\u00edvio de pr\u00eamio).<br><strong>D\u00f3lar futuro:</strong> tende a aliviar com apetite a risco local, salvo se derrubar o diferencial de juros rapidamente.' }
    ] : [
      { t: 'Acima do Consenso (Infla\u00e7\u00e3o EUA quente)', cls: 'up', b: '<strong>Treasuries &amp; DXY:</strong> alta forte (Fed mais hawkish).<br><strong>D\u00f3lar futuro (BR):</strong> vi\u00e9s de <strong>ALTA</strong> por aperto de liquidez global e queda de emergentes.<br><strong>DI Futuro:</strong> abertura acompanhando US10Y.' },
      { t: 'Em Linha com o Consenso', cls: 'mid', b: '<strong>DXY &amp; D\u00f3lar futuro:</strong> volatilidade curta nos primeiros 2 min; dire\u00e7\u00e3o definida pelo n\u00facleo (Core) e servi\u00e7os ex-habita\u00e7\u00e3o.' },
      { t: 'Abaixo do Consenso (Desinfla\u00e7\u00e3o EUA)', cls: 'dn', b: '<strong>Treasuries &amp; DXY:</strong> queda (espa\u00e7o para cortes do Fed).<br><strong>D\u00f3lar futuro (BR):</strong> vi\u00e9s de <strong>BAIXA</strong> (risk-on global + carry favorece BRL).' }
    ];
  }
  if (kind === 'labor' || kind === 'activity') {
    var inv = /desemprego|unemployment|claims|seguro-desemprego/.test(String(ev.title || '').toLowerCase());
    return isBr ? [
      { t: 'Acima do Consenso', cls: inv ? 'up' : 'dn', b: inv ? 'Mercado de trabalho mais fraco: <strong>DI</strong> fecha e <strong>d\u00f3lar futuro</strong> tende a ganhar for\u00e7a defensiva.' : 'Atividade/emprego mais aquecido no BR: <strong>DI Futuro</strong> abre (press\u00e3o sobre Copom); <strong>d\u00f3lar futuro</strong> pode ceder via carry, mas monitorar press\u00e3o fiscal.' },
      { t: 'Em Linha com o Consenso', cls: 'mid', b: 'Impacto limitado; mesa acompanha revis\u00f5es dos meses anteriores e o humor do DXY/Treasuries.' },
      { t: 'Abaixo do Consenso', cls: inv ? 'dn' : 'up', b: inv ? 'Menos desemprego/pedidos: atividade firme, <strong>DI</strong> sustenta pr\u00eamio.' : 'Desacelera\u00e7\u00e3o local: <strong>DI Futuro</strong> fecha e <strong>d\u00f3lar futuro</strong> tende a subir se o carry encolher.' }
    ] : [
      { t: 'Acima do Consenso', cls: inv ? 'dn' : 'up', b: inv ? 'Mais pedidos/desemprego nos EUA: <strong>Treasuries &amp; DXY</strong> caem (Fed dovish) \u2192 vi\u00e9s de <strong>BAIXA</strong> para o d\u00f3lar futuro.' : 'Economia/emprego EUA forte: <strong>Treasuries &amp; DXY</strong> sobem (juros altos por mais tempo) \u2192 vi\u00e9s de <strong>ALTA</strong> para o d\u00f3lar futuro e abertura no DI.' },
      { t: 'Em Linha com o Consenso', cls: 'mid', b: 'Aten\u00e7\u00e3o a revis\u00f5es do m\u00eas anterior e componentes de sal\u00e1rio/pre\u00e7os pagos.' },
      { t: 'Abaixo do Consenso', cls: inv ? 'up' : 'dn', b: inv ? 'Mercado de trabalho EUA apertado: <strong>DXY</strong> sobe \u2192 press\u00e3o de <strong>ALTA</strong> no d\u00f3lar futuro.' : 'Economia EUA esfriando: <strong>Treasuries &amp; DXY</strong> caem \u2192 vi\u00e9s de <strong>BAIXA</strong> para o d\u00f3lar futuro (desde que n\u00e3o dispare p\u00e2nico recessivo no S&amp;P).' }
    ];
  }
  if (kind === 'rates') {
    return [
      { t: 'Decis\u00e3o / Comunicado Mais Duro (Hawkish)', cls: isBr ? 'dn' : 'up', b: isBr ? '<strong>DI Futuro:</strong> abertura na ponta curta. <strong>D\u00f3lar futuro:</strong> tende a recuar com aumento do diferencial de juros (carry).' : '<strong>DXY &amp; US2Y:</strong> alta forte. <strong>D\u00f3lar futuro (BR):</strong> press\u00e3o de <strong>ALTA</strong> por aperto financeiro global.' },
      { t: 'Em Linha / Tom Neutro', cls: 'mid', b: 'Foco 100% nas mudan\u00e7as de texto do comunicado, placar da vota\u00e7\u00e3o e entrevista coletiva.' },
      { t: 'Decis\u00e3o / Comunicado Mais Brando (Dovish)', cls: isBr ? 'up' : 'dn', b: isBr ? '<strong>DI Futuro:</strong> fechamento. <strong>D\u00f3lar futuro:</strong> press\u00e3o de <strong>ALTA</strong> se mercado enxergar perda de credibilidade/carry.' : '<strong>DXY &amp; Treasuries:</strong> queda. <strong>D\u00f3lar futuro (BR):</strong> al\u00edvio / <strong>BAIXA</strong> com fluxo para emergentes.' }
    ];
  }
  return [
    { t: 'Acima do Consenso', cls: isBr ? 'dn' : 'up', b: isBr ? 'Dado acima do esperado no Brasil: monitorar rea\u00e7\u00e3o imediata no DI futuro e no fluxo de estrangeiros.' : 'Dado mais forte no exterior: acompanhar DXY, US10Y e apetite a risco no S&amp;P 500 para calibrar o d\u00f3lar futuro.' },
    { t: 'Em Linha com o Consenso', cls: 'mid', b: 'Sem surpresa direcional prim\u00e1ria; preservar disciplina e aguardar o fluxo dos primeiros 5 minutos.' },
    { t: 'Abaixo do Consenso', cls: isBr ? 'up' : 'dn', b: isBr ? 'Dado abaixo do esperado no Brasil: aten\u00e7\u00e3o \u00e0 percep\u00e7\u00e3o de risco local e inclina\u00e7\u00e3o da curva DI.' : 'Dado mais fraco no exterior: avaliar se gera al\u00edvio de juros (risk-on) ou avers\u00e3o a risco (risk-off).' }
  ];
}

function _monOpenPrepModal(idx, srcTag) {
  var list = (srcTag === 'd1') ? MON_CAL_D1_LIST : MON_CAL_LIVE_LIST;
  var ev = list[idx];
  if (!ev) return;
  var modal = document.getElementById('monPrepModal');
  var titleEl = document.getElementById('monPrepTitle');
  var subEl = document.getElementById('monPrepSub');
  var bodyEl = document.getElementById('monPrepBody');
  if (!modal || !bodyEl) return;

  var cc = _monNormCountry(ev.country);
  var pk = _monPrepKey(ev);
  var saved = _monLoadPrepNotes()[pk] || {};
  var scens = _monBuildPrepScenarios(ev);

  if (titleEl) titleEl.textContent = 'PREP \u2022 ' + (ev.title || '');
  if (subEl) subEl.textContent = '[' + cc + '] ' + _fmtIsoBr(ev.date || '') + ' \u00e0s ' + (ev.time || '--:--') + ' BRT \u2022 Proje\u00e7\u00e3o: ' + (ev.forecast || '\u2014') + ' \u2022 Anterior: ' + (ev.prev || '\u2014');

  var html = '<div class="mon-react-kpis">'
    + '<div class="mon-react-kpi"><div class="l">Proje\u00e7\u00e3o Consenso</div><div class="v">' + _monCalEsc(ev.forecast || '\u2014') + '</div></div>'
    + '<div class="mon-react-kpi"><div class="l">Leitura Anterior</div><div class="v">' + _monCalEsc(ev.prev || '\u2014') + '</div></div>'
    + '<div class="mon-react-kpi"><div class="l">Resultado Atual</div><div class="v">' + _monCalEsc(ev.actual && ev.actual !== '\u2014' ? ev.actual : 'Aguardando') + '</div></div>'
    + '<div class="mon-react-kpi"><div class="l">Meu Consenso</div><div class="v" id="monPrepSavedVal">' + _monCalEsc(saved.myConsensus || '\u2014') + '</div></div>'
    + '</div>'
    + '<div class="mon-scen-grid">' + scens.map(function(sc) {
        return '<div class="mon-scen-box ' + sc.cls + '"><h5>' + sc.t + '</h5><div>' + sc.b + '</div></div>';
      }).join('') + '</div>'
    + '<div class="mon-prep-form">'
    + '<div><label for="monPrepMyCons">Meu Consenso / N\u00famero-Alvo</label><input id="monPrepMyCons" type="text" placeholder="Ex.: 0,35% ou 185K" value="' + _monCalEsc(saved.myConsensus || '') + '"></div>'
    + '<div><label for="monPrepNote">Nota T\u00e1tica da Mesa</label><input id="monPrepNote" type="text" placeholder="Ex.: observar n\u00facleo de servi\u00e7os / n\u00e3o operar 1\u00ba min" value="' + _monCalEsc(saved.note || '') + '"></div>'
    + '<div><button type="button" class="btn sm primary" id="monPrepSaveBtn">Salvar PREP</button></div>'
    + '</div>';

  bodyEl.innerHTML = html;
  modal.hidden = false;

  var saveBtn = document.getElementById('monPrepSaveBtn');
  if (saveBtn) {
    saveBtn.onclick = function() {
      var mc = (document.getElementById('monPrepMyCons')?.value || '').trim();
      var nt = (document.getElementById('monPrepNote')?.value || '').trim();
      _monSavePrepNote(pk, { myConsensus: mc, note: nt });
      var sv = document.getElementById('monPrepSavedVal');
      if (sv) sv.textContent = mc || '\u2014';
      saveBtn.textContent = 'Salvo \u2713';
      MON_LAST_D1_KEY = ''; MON_LAST_LIVE_KEY = '';
      _renderMonitorCalMaster(MON_CAL_D1_SNAP, MON_BR_SNAP, MON_US_SNAP);
    };
  }
}

function _monBuildPtaxMap(br) {
  var arr = (br && br.sgs && Array.isArray(br.sgs.ptax)) ? br.sgs.ptax : [];
  var map = {};
  for (var i = 1; i < arr.length; i++) {
    var dStr = String(arr[i][0] || '');
    var m = dStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) continue;
    var iso = m[3] + '-' + m[2] + '-' + m[1];
    var cur = Number(arr[i][1]), prev = Number(arr[i - 1][1]);
    if (cur > 0 && prev > 0) {
      map[iso] = { val: cur, chgPct: ((cur / prev) - 1) * 100 };
    }
  }
  return map;
}

function _monOpenReactModal(idx, srcTag) {
  var list = (srcTag === 'd1') ? MON_CAL_D1_LIST : MON_CAL_LIVE_LIST;
  var ev = list[idx];
  if (!ev) return;
  var modal = document.getElementById('monReactModal');
  var titleEl = document.getElementById('monReactTitle');
  var subEl = document.getElementById('monReactSub');
  var bodyEl = document.getElementById('monReactBody');
  if (!modal || !bodyEl) return;

  var cc = _monNormCountry(ev.country);
  var normT = _monNormEventTitle(ev.title).toLowerCase();
  var ptaxMap = _monBuildPtaxMap(MON_BR_SNAP);

  var hist = MON_CAL_ALL_HIST.filter(function(x) {
    if (_monNormCountry(x.country) !== cc) return false;
    var nt = _monNormEventTitle(x.title).toLowerCase();
    return nt === normT || (normT.length >= 8 && (nt.indexOf(normT) === 0 || normT.indexOf(nt) === 0));
  }).filter(function(x) {
    var a = String(x.actual || '').trim();
    return a && a !== '-' && a !== '--' && a !== '\u2014' && a !== '?';
  }).sort(function(a, b) { return a.date > b.date ? -1 : 1; });

  if (titleEl) titleEl.textContent = 'REA\u00c7\u00c3O & Hist\u00f3rico \u2022 ' + _monNormEventTitle(ev.title);
  if (subEl) subEl.textContent = '[' + cc + '] ' + hist.length + ' divulga\u00e7\u00f5es reais encontradas nos \u00faltimos 6 meses (cruzadas com PTAX BCB no dia D0)';

  if (!hist.length) {
    bodyEl.innerHTML = '<div style="padding:18px;text-align:center;opacity:.75;">Ainda n\u00e3o h\u00e1 divulga\u00e7\u00f5es anteriores com valor num\u00e9rico para este indicador no hist\u00f3rico de 6 meses.</div>';
    modal.hidden = false;
    return;
  }

  var surpList = [];
  var beatCnt = 0, missCnt = 0, ptaxAbsSum = 0, ptaxN = 0;
  var enriched = hist.slice(0, 16).map(function(h) {
    var av = _parseCalNumJs(h.actual), fv = _parseCalNumJs(h.forecast);
    var surp = (av !== null && fv !== null) ? (av - fv) : null;
    if (surp !== null) {
      surpList.push({ date: h.date, surp: surp });
      if (surp > 1e-6) beatCnt++;
      else if (surp < -1e-6) missCnt++;
    }
    var px = ptaxMap[h.date] || null;
    if (px) { ptaxAbsSum += Math.abs(px.chgPct); ptaxN++; }
    return { ev: h, surp: surp, px: px };
  });

  var avgPtaxMove = ptaxN ? (ptaxAbsSum / ptaxN) : null;
  var beatRate = surpList.length ? Math.round((beatCnt / surpList.length) * 100) : null;

  // SVG bar chart of historical surprises (oldest -> newest)
  var svgHtml = '';
  var chartPts = surpList.slice(0, 12).reverse();
  if (chartPts.length >= 2) {
    var maxAbs = Math.max.apply(null, chartPts.map(function(p) { return Math.abs(p.surp); }).concat([0.0001]));
    var W = 680, H = 110, midY = 55, bw = Math.floor((W - 30) / chartPts.length) - 6;
    var bars = chartPts.map(function(p, idx) {
      var x = 15 + idx * (bw + 6);
      var bh = Math.max(3, Math.round((Math.abs(p.surp) / maxAbs) * 40));
      var y = p.surp >= 0 ? (midY - bh) : midY;
      var col = p.surp > 0 ? '#22c55e' : (p.surp < 0 ? '#ef4444' : '#94a3b8');
      return '<rect x="' + x + '" y="' + y + '" width="' + Math.max(8, bw) + '" height="' + bh + '" rx="3" fill="' + col + '" opacity="0.88"><title>' + _fmtIsoBr(p.date) + ': desvio ' + (p.surp > 0 ? '+' : '') + p.surp.toFixed(3) + '</title></rect>'
        + '<text x="' + (x + Math.max(8, bw) / 2) + '" y="' + (H - 4) + '" text-anchor="middle" font-size="9" fill="currentColor" opacity="0.65">' + p.date.slice(5) + '</text>';
    }).join('');
    svgHtml = '<div style="margin:6px 0 12px;padding:8px;border-radius:8px;background:rgba(148,163,184,.05);border:1px solid rgba(148,163,184,.16);">'
      + '<div style="font-size:11px;opacity:.75;margin-bottom:4px;">Hist\u00f3rico de Surpresas (Atual &minus; Consenso)</div>'
      + '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:110px;display:block;">'
      + '<line x1="10" y1="' + midY + '" x2="' + (W - 10) + '" y2="' + midY + '" stroke="rgba(148,163,184,.35)" stroke-dasharray="3,3"/>'
      + bars + '</svg></div>';
  }

  var rowsHtml = enriched.map(function(it) {
    var sTxt = '\u2014', sCls = 'mon-neu';
    if (it.surp !== null) {
      sTxt = (it.surp > 0 ? '+' : '') + (Math.abs(it.surp) >= 100 ? it.surp.toFixed(0) : it.surp.toFixed(2).replace('.', ','));
      sCls = it.surp > 1e-6 ? 'mon-up' : (it.surp < -1e-6 ? 'mon-dn' : 'mon-neu');
    }
    var pxTxt = '\u2014', pxCls = 'mon-neu';
    if (it.px) {
      pxTxt = (it.px.chgPct > 0 ? '+' : '') + it.px.chgPct.toFixed(2).replace('.', ',') + '%';
      pxCls = it.px.chgPct > 0.05 ? 'mon-up' : (it.px.chgPct < -0.05 ? 'mon-dn' : 'mon-neu');
    }
    return '<tr>'
      + '<td style="white-space:nowrap;">' + _fmtIsoBr(it.ev.date) + '</td>'
      + '<td class="num"><strong>' + _monCalEsc(it.ev.actual || '') + '</strong></td>'
      + '<td class="num">' + _monCalEsc(it.ev.forecast || '\u2014') + '</td>'
      + '<td class="num">' + _monCalEsc(it.ev.prev || '\u2014') + '</td>'
      + '<td class="num ' + sCls + '"><strong>' + sTxt + '</strong></td>'
      + '<td class="num ' + pxCls + '" title="Varia\u00e7\u00e3o real da PTAX BCB no dia da divulga\u00e7\u00e3o">' + pxTxt + '</td>'
      + '</tr>';
  }).join('');

  bodyEl.innerHTML = '<div class="mon-react-kpis">'
    + '<div class="mon-react-kpi"><div class="l">Divulga\u00e7\u00f5es (6m)</div><div class="v">' + hist.length + '</div></div>'
    + '<div class="mon-react-kpi"><div class="l">Acima do Consenso</div><div class="v">' + (beatRate !== null ? beatRate + '% (' + beatCnt + '/' + surpList.length + ')' : '\u2014') + '</div></div>'
    + '<div class="mon-react-kpi"><div class="l">Abaixo do Consenso</div><div class="v">' + (surpList.length ? missCnt + '/' + surpList.length : '\u2014') + '</div></div>'
    + '<div class="mon-react-kpi"><div class="l">Oscila\u00e7\u00e3o M\u00e9dia PTAX</div><div class="v">' + (avgPtaxMove !== null ? '\u00b1' + avgPtaxMove.toFixed(2).replace('.', ',') + '%' : '\u2014') + '</div></div>'
    + '</div>'
    + svgHtml
    + '<div style="overflow-x:auto;"><table class="mon-tbl"><thead><tr><th>Data</th><th class="num">Atual</th><th class="num">Consenso</th><th class="num">Anterior</th><th class="num">Surpresa</th><th class="num">PTAX D0</th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div>';
  modal.hidden = false;
}

function _initMonitorPhase3() {
  if (MON_P3_INITED) return;
  MON_P3_INITED = true;
  _monLoadPrefs();

  // Sync top buttons
  var alBtn = document.getElementById('monAlertToggleBtn');
  function syncAlertBtn() {
    if (!alBtn) return;
    alBtn.textContent = MON_ALERT_ENABLED ? '🔔 Alerta 5m/1m: ON' : '🔔 Alerta 5m/1m: OFF';
    alBtn.classList.toggle('on', MON_ALERT_ENABLED);
  }
  syncAlertBtn();
  if (alBtn) alBtn.onclick = function() {
    MON_ALERT_ENABLED = !MON_ALERT_ENABLED;
    _monSavePrefs();
    syncAlertBtn();
    if (MON_ALERT_ENABLED) _monPlayBeep('5m');
  };

  var fBtn = document.getElementById('monFocusLockBtn');
  if (fBtn) fBtn.onclick = function() {
    if (MON_FOCUS_UNTIL > 0) _monStopFocusLock();
    else _monStartFocusLock('Trava manual da mesa', 300);
  };
  var fDis = document.getElementById('monFocusDismissBtn');
  if (fDis) fDis.onclick = _monStopFocusLock;

  var cBtn = document.getElementById('monCompactBtn');
  function syncCompactBtn() {
    if (!cBtn) return;
    cBtn.classList.toggle('on', document.body.classList.contains('mon-compact-mode'));
  }
  syncCompactBtn();
  if (cBtn) cBtn.onclick = function() {
    document.body.classList.toggle('mon-compact-mode');
    _monSavePrefs();
    syncCompactBtn();
  };

  var kBtn = document.getElementById('monKeysBtn');
  if (kBtn) kBtn.onclick = function() {
    var m = document.getElementById('monKeysModal');
    if (m) m.hidden = !m.hidden;
  };

  var rkEl = document.getElementById('monRiskPill');
  if (rkEl) rkEl.onclick = function() {
    var tabN = document.getElementById('tabNoticias');
    if (tabN && !tabN.hidden) tabN.click();
  };

  // Calendar scope tabs
  document.querySelectorAll('#monCalScopeTabs .mon-btn[data-scope]').forEach(function(b) {
    b.onclick = function() {
      MON_CAL_SCOPE = b.dataset.scope || 'today';
      document.querySelectorAll('#monCalScopeTabs .mon-btn[data-scope]').forEach(function(x) { x.classList.toggle('active', x === b); });
      MON_LAST_D1_KEY = ''; MON_LAST_LIVE_KEY = '';
      _renderMonitorCalMaster(MON_CAL_D1_SNAP, MON_BR_SNAP, MON_US_SNAP);
    };
  });
  // Country filter tabs
  document.querySelectorAll('#monCalCountryFilters .mon-btn[data-cc]').forEach(function(b) {
    b.onclick = function() {
      MON_CAL_CC_FILTER = b.dataset.cc || 'all';
      document.querySelectorAll('#monCalCountryFilters .mon-btn[data-cc]').forEach(function(x) { x.classList.toggle('active', x === b); });
      MON_LAST_D1_KEY = ''; MON_LAST_LIVE_KEY = '';
      _renderMonitorCalMaster(MON_CAL_D1_SNAP, MON_BR_SNAP, MON_US_SNAP);
    };
  });

  // Live panel importance filter
  document.querySelectorAll('#monCalLiveImpFilters .mon-btn[data-imp]').forEach(function(b) {
    b.onclick = function() {
      MON_CAL_LIVE_IMP = _monToggleImpFilter(MON_CAL_LIVE_IMP, b.dataset.imp || 'all');
      _monSyncImpButtons('#monCalLiveImpFilters', MON_CAL_LIVE_IMP);
      MON_LAST_LIVE_KEY = '';
      _renderMonitorCalMaster(MON_CAL_D1_SNAP, MON_BR_SNAP, MON_US_SNAP);
    };
  });

  // Delegated click for PREP & REACAO buttons on BOTH tables
  ['monCalD1Body', 'monCalLiveBody'].forEach(function(bid) {
    var tb = document.getElementById(bid);
    if (!tb) return;
    tb.addEventListener('click', function(ev) {
      var pBtn = ev.target.closest('[data-mon-prep]');
      if (pBtn) { _monOpenPrepModal(Number(pBtn.getAttribute('data-mon-prep')), pBtn.getAttribute('data-mon-src') || 'live'); return; }
      var rBtn = ev.target.closest('[data-mon-react]');
      if (rBtn) { _monOpenReactModal(Number(rBtn.getAttribute('data-mon-react')), rBtn.getAttribute('data-mon-src') || 'live'); return; }
    });
  });

  // Modal close buttons + backdrop click
  ['monPrepModal', 'monReactModal', 'monKeysModal'].forEach(function(mid) {
    var m = document.getElementById(mid);
    if (!m) return;
    m.addEventListener('click', function(ev) {
      if (ev.target === m || ev.target.closest('[data-close-modal="' + mid + '"]')) m.hidden = true;
    });
  });

  // Global desk keyboard shortcuts
  document.addEventListener('keydown', function(ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (ev.target && ev.target.isContentEditable)) return;
    if (ev.key === 'Escape') {
      ['monPrepModal', 'monReactModal', 'monKeysModal'].forEach(function(mid) {
        var m = document.getElementById(mid);
        if (m) m.hidden = true;
      });
      return;
    }
    var k = String(ev.key || '').toLowerCase();
    if (k === '1') { document.getElementById('tabMonitor')?.click(); }
    else if (k === '2') { document.getElementById('tabMacroBr')?.click(); }
    else if (k === '3') { document.getElementById('tabBoletim')?.click(); }
    else if (k === '4') { var tn = document.getElementById('tabNoticias'); if (tn && !tn.hidden) tn.click(); }
    else if (k === 't') { document.getElementById('themeBtn')?.click(); }
    else if (k === 'c') { document.getElementById('monCompactBtn')?.click(); }
    else if (k === 'f') { document.getElementById('monFocusLockBtn')?.click(); }
    else if (k === 'r') {
      if (typeof ACTIVE_VIEW !== 'undefined' && ACTIVE_VIEW === 'noticias') document.getElementById('newsRefreshBtn')?.click();
      else if (typeof _loadMonitorData === 'function') _loadMonitorData();
    } else if (ev.key === '?') {
      var km = document.getElementById('monKeysModal');
      if (km) km.hidden = !km.hidden;
    }
  });

  _monTickDeskClocks();
}

