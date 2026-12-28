/* ============ Bulletins Archive & Reader ============ */
function ensureBulletinsLoaded(force = false) {
  if (!CAN_BOLETIM && !CAN_OP) return Promise.resolve();
  if (force) {
    BULLETINS_LOADED = false;
    STATIC_INDEX = null;
  }
  if (BULLETINS_LOADED) return Promise.resolve();
  if (!BULLETINS_PROMISE) {
    BULLETINS_PROMISE = fetchBulletins({ initial: true })
      .then(() => { BULLETINS_LOADED = true; })
      .finally(() => { BULLETINS_PROMISE = null; });
  }
  return BULLETINS_PROMISE;
}

async function fetchBulletins({ q = '', month = '', initial = false } = {}) {
  if (!CAN_BOLETIM && !CAN_OP) {
    ALL_BULLETINS = [];
    FILTERED_BULLETINS = [];
    return;
  }
  let data;
  if (STATIC_MODE) {
    if (!STATIC_K_INDEX) {
      ALL_BULLETINS = [];
      FILTERED_BULLETINS = [];
      return;
    }
    if (!STATIC_INDEX) {
      const idxText = await fetchAndDecryptText('./data/boletins/index.enc?t=' + (STATIC_AUTH ? STATIC_AUTH.keyId : ''), STATIC_K_INDEX);
      const idxObj = JSON.parse(idxText);
      let macroMap = {};
      if (CAN_BOLETIM && STATIC_K_BOLETIM) {
        try {
          const mText = await fetchAndDecryptText('./data/boletins/macro_index.enc?t=' + (STATIC_AUTH ? STATIC_AUTH.keyId : ''), STATIC_K_BOLETIM);
          macroMap = JSON.parse(mText);
        } catch {}
      }
      let opMap = {};
      if (CAN_OP && STATIC_K_OP) {
        try {
          const opText = await fetchAndDecryptText('./data/boletins/op_index.enc?t=' + (STATIC_AUTH ? STATIC_AUTH.keyId : ''), STATIC_K_OP);
          opMap = JSON.parse(opText);
        } catch {}
      }
      const merged = (idxObj.items || []).map(it => {
        const out = { ...it, searchText: CAN_BOLETIM ? (macroMap[it.date] || '') : '' };
        const op = CAN_OP ? opMap[it.date] : null;
        if (op) {
          out.viesDir = op.viesDir;
          out.viesText = op.viesText;
          out.levelsText = op.levelsText;
          out.hasChart = op.hasChart;
          out.searchOp = op.searchOp || '';
        }
        return out;
      });
      STATIC_INDEX = { items: merged, months: idxObj.months || [] };
    }
    const ql = (q || '').trim().toLowerCase();
    const filtered = STATIC_INDEX.items.filter(b => {
      if (month && b.yearMonth !== month) return false;
      if (!ql) return true;
      const hay = `${b.date} ${b.subtitle} ${CAN_BOLETIM ? (b.searchText || '') : ''} ${CAN_OP ? (b.searchOp || '') : ''}`.toLowerCase();
      return hay.includes(ql);
    });
    data = { items: filtered, months: STATIC_INDEX.months, canOperacional: CAN_OP, canBoletim: CAN_BOLETIM };
  } else {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (month) params.set('month', month);
    const r = await apiFetch('/api/boletins' + (params.toString() ? '?' + params.toString() : ''));
    if (!r.ok) return;
    data = await r.json();
  }
  FILTERED_BULLETINS = data.items || [];
  if (initial || (!q && !month)) {
    ALL_BULLETINS = FILTERED_BULLETINS.slice();
    const mSel = $('#bolMonth');
    if (mSel) {
      const prevM = mSel.value;
      mSel.innerHTML = `<option value="">Todos os meses (${ALL_BULLETINS.length})</option>` +
        (data.months || []).map(m => `<option value="${esc(m.yearMonth)}">${esc(fmtYM(m.yearMonth))} (${m.count})</option>`).join('');
      if (prevM) mSel.value = prevM;
    }
    if (!SELECTED_DATE && ALL_BULLETINS.length) SELECTED_DATE = ALL_BULLETINS[0].date;
  }
  renderBulletinList();
  syncOpControls();
}

function renderBulletinList() {
  if (!CAN_BOLETIM || !($('#bolList') || document.createElement('div'))) return;
  const list = FILTERED_BULLETINS;
  ($('#bolCount') || document.createElement('div')).textContent = `${list.length} ${list.length === 1 ? 'edição encontrada' : 'edições encontradas'}`;
  const sel = $('#bolSelect');
  sel.innerHTML = list.map(b => `<option value="${esc(b.date)}">${esc(fmtISOBr(b.date))}</option>`).join('');
  if (SELECTED_DATE) sel.value = SELECTED_DATE;
  ($('#bolList') || document.createElement('div')).innerHTML = list.length
    ? list.map(b => `
        <button type="button" class="ed-btn ${b.date === SELECTED_DATE ? 'active' : ''}" data-ed="${esc(b.date)}">
          <div class="ed-date"><span class="num">${esc(fmtISOBr(b.date))}</span>${CAN_OP && b.hasChart ? '<span class="badge" style="font-size:10px;padding:0 5px;">Gráfico</span>' : ''}</div>
          <div class="ed-sub">${esc(b.subtitle)}</div>
        </button>`).join('')
    : '<p class="muted" style="font-size:12.5px;padding:12px 6px;">Nenhuma edição corresponde ao filtro.</p>';

  ($('#bolList') || document.createElement('div')).querySelectorAll('.ed-btn').forEach(btn => {
    btn.onclick = () => {
      SELECTED_DATE = btn.dataset.ed;
      renderBulletinList();
      ensureBulletinFrame('macro', true);
    };
  });
  const idx = ALL_BULLETINS.findIndex(b => b.date === SELECTED_DATE);
  $('#bolPrev').disabled = idx < 0 || idx >= ALL_BULLETINS.length - 1;
  $('#bolNext').disabled = idx <= 0;
}

function syncOpControls() {
  if (!CAN_OP) return;
  const sel = $('#opSelect');
  if (!sel) return;
  sel.innerHTML = ALL_BULLETINS.map(b => `<option value="${esc(b.date)}">${esc(fmtISOBr(b.date))}${b.hasChart ? ' · mapa' : ''}</option>`).join('');
  if (SELECTED_DATE) sel.value = SELECTED_DATE;
  const idx = ALL_BULLETINS.findIndex(b => b.date === SELECTED_DATE);
  $('#opPrev').disabled = idx < 0 || idx >= ALL_BULLETINS.length - 1;
  $('#opNext').disabled = idx <= 0;
  const cur = ALL_BULLETINS[idx];
  const box = $('#opSummary');
  if (!cur) {
    box.innerHTML = '<span class="muted">Nenhuma edição selecionada.</span>';
    return;
  }
  const vCls = ['up', 'dn', 'neu'].includes(cur.viesDir) ? cur.viesDir : 'neu';
  box.innerHTML = `
    <div class="row-between">
      <div>
        <strong class="num">Edição ${esc(fmtISOBr(cur.date))}</strong>
        <span class="muted" style="font-size:12.5px;margin-left:8px;">${esc(cur.subtitle)}</span>
      </div>
      ${cur.viesText ? `<span class="badge ${vCls}">${esc(cur.viesText)}</span>` : ''}
    </div>
    ${cur.levelsText ? `<div class="bridge-levels num" style="margin-top:8px;">${esc(cur.levelsText)}</div>` : ''}`;
}


/* ============ Costura Unificada (Modelo 11/12/2026) ============ */
function _stitchUnifiedBulletin(macroHtml, opHtml) {
  const parser = new DOMParser();
  const mDoc = parser.parseFromString(macroHtml || '', 'text/html');
  const oDoc = parser.parseFromString(opHtml || '', 'text/html');

  const isSkipTag = (el) => {
    if (!el || el.nodeType !== 1) return true;
    const tag = el.tagName.toUpperCase();
    if (tag === 'NAV' || tag === 'HEADER' || tag === 'FOOTER' || tag === 'SCRIPT' || tag === 'STYLE') return true;
    if (el.classList.contains('portal-subbar')) return true;
    return false;
  };

  function collectFrom(doc) {
    const out = { header: null, hero: null, legend: null, blocks: [], footer: null };
    out.header = doc.querySelector('header.hdr, header');
    out.footer = doc.querySelector('footer');
    const root = doc.querySelector('.container, #topo, main') || doc.body;
    Array.from(root.children).forEach(el => {
      if (isSkipTag(el)) return;
      if (el.id === 'op-abertura') {
        const innerHero = el.querySelector('section.hero, div.hero');
        if (innerHero) { if (!out.hero) out.hero = innerHero; }
        else if (!out.hero) out.hero = el;
        return;
      }
      if ((el.tagName === 'SECTION' || el.tagName === 'DIV') && el.classList.contains('hero')) {
        if (!out.hero) out.hero = el;
        return;
      }
      if (el.classList.contains('legend-bar')) {
        if (!out.legend) out.legend = el;
        return;
      }
      out.blocks.push(el);
    });
    return out;
  }

  const m = collectFrom(mDoc);
  const o = collectFrom(oDoc);

  // Header preferencial: o que tiver .hdr-badge (vi?s + Fech/Ajuste/POC/FRP0/CME)
  let headerEl = (o.header && o.header.querySelector('.hdr-badge')) ? o.header.cloneNode(true)
    : (m.header && m.header.querySelector('.hdr-badge')) ? m.header.cloneNode(true)
    : ((o.header || m.header) ? (o.header || m.header).cloneNode(true) : null);
  if (headerEl) {
    const hTitle = headerEl.querySelector('.hdr-title');
    if (hTitle) hTitle.textContent = 'Boletim Estrat\u00e9gico | Macro & Pol\u00edtica';
  }

  // Hero: garante paineis recolhiveis mesmo nas edicoes antigas
  let heroEl = o.hero || m.hero;
  let heroHtml = '';
  if (heroEl) {
    if (!heroEl.querySelector('.hero-panel-block')) {
      const topGrid = heroEl.querySelector('.hero-top-grid');
      const cardsGrid = heroEl.querySelector('.hero-cards-grid');
      if (topGrid || cardsGrid) {
        const wrap = [];
        if (topGrid) {
          wrap.push(
            '<div class="part-block hero-panel-block" id="painel-cotacoes">' +
            '<div class="part-hdr" onclick="togglePart(this)"><h2>PAINEL DE COTA\u00c7\u00d5ES (6 MERCADOS)</h2><span class="toggle-icon">\u25be RECOLHER</span></div>' +
            '<div class="part-body">' + topGrid.outerHTML + '</div></div>'
          );
        }
        if (cardsGrid) {
          const nCards = cardsGrid.querySelectorAll('.hero-card').length;
          wrap.push(
            '<div class="part-block hero-panel-block" id="painel-leitura-dolfut">' +
            '<div class="part-hdr" onclick="togglePart(this)"><h2>DIAGN\u00d3STICO E LEITURA DOLFUT (' + nCards + ' PILARES)</h2><span class="toggle-icon">\u25be RECOLHER</span></div>' +
            '<div class="part-body">' + cardsGrid.outerHTML + '</div></div>'
          );
        }
        heroHtml = '<section class="hero">' + wrap.join('\n') + '</section>';
      } else {
        heroHtml = heroEl.outerHTML;
      }
    } else {
      heroHtml = heroEl.outerHTML;
    }
  }

  // Legenda
  let legendHtml = (m.legend || o.legend) ? (m.legend || o.legend).outerHTML : (
    '<div class="legend-bar">' +
    '<strong>Legenda Direcional (\u00d3tica Exclusiva DOLFUT):</strong> ' +
    '<span><span class="wdo-pill up">\u25b2 Alta DOLFUT</span> Fator pressiona d\u00f3lar para cima (enfraquece BRL / risk-off)</span> ' +
    '<span><span class="wdo-pill dn">\u25bc Baixa DOLFUT</span> Fator pressiona d\u00f3lar para baixo (fortalece BRL / entrada de fluxo)</span> ' +
    '<span><span class="wdo-pill neu">\u2194 Neutro / Lateral</span> Fator em equil\u00edbrio ou vetores opostos</span>' +
    '</div>'
  );
  legendHtml = legendHtml.replace(/\u25b2 Alta WDO/g, '\u25b2 Alta DOLFUT').replace(/\u25bc Baixa WDO/g, '\u25bc Baixa DOLFUT');

  // Junta estilos unicos de ambos os documentos
  const seenCss = new Set();
  const cssParts = [];
  [mDoc, oDoc].forEach(d => {
    d.querySelectorAll('style').forEach(st => {
      const txt = (st.textContent || '').trim();
      if (txt && !seenCss.has(txt)) { seenCss.add(txt); cssParts.push(txt); }
    });
  });

  // Ordem exata: macro blocks (Parte 1, Parte 2, [Matriz]) -> operacional blocks (Parte 3 Agenda, Parte 4 Operacional)
  const orderedBlocks = [...m.blocks, ...o.blocks];
  const findAnchor = (sel) => orderedBlocks.some(b => b.matches(sel) || b.querySelector(sel));

  // Identifica IDs de Agenda (Parte 3) e Operacional (Parte 4) em edicoes 4 ou 5 partes
  const opFirstId = o.blocks[0] && o.blocks[0].id ? o.blocks[0].id : '';
  const opSecondId = o.blocks[1] && o.blocks[1].id ? o.blocks[1].id : '';
  const agendaId = findAnchor('#parte3') && o.blocks.some(b => b.id === 'parte3') ? 'parte3'
    : (findAnchor('#parte4') && o.blocks.some(b => b.id === 'parte4') ? 'parte4' : opFirstId);
  const operId = o.blocks.some(b => b.id === 'parte5') ? 'parte5'
    : (o.blocks.some(b => b.id === 'parte4') && agendaId !== 'parte4' ? 'parte4' : opSecondId);

  const navLinks = ['<a href="#topo">TOPO</a>'];
  if (findAnchor('#parte1')) navLinks.push('<a href="#parte1">1. CRONOLOGIA</a>');
  if (findAnchor('#parte2')) navLinks.push('<a href="#parte2">2. MACRO &amp; POL\u00cdTICA</a>');
  if (findAnchor('#secao-brasil')) navLinks.push('<a href="#secao-brasil">BRASIL</a>');
  if (findAnchor('#secao-eua')) navLinks.push('<a href="#secao-eua">EUA</a>');
  if (findAnchor('#secao-china')) navLinks.push('<a href="#secao-china">CHINA</a>');
  if (findAnchor('#secao-mundo')) navLinks.push('<a href="#secao-mundo">MUNDO</a>');
  if (findAnchor('#secao-commodities')) navLinks.push('<a href="#secao-commodities">COMMODITIES</a>');
  if (agendaId) navLinks.push('<a href="#' + agendaId + '">3. AGENDA</a>');
  if (operId && operId !== agendaId) navLinks.push('<a href="#' + operId + '">4. OPERACIONAL</a>');

  const dtTitle = (mDoc.title || oDoc.title || 'Boletim Di\u00e1rio').replace(/</g, '&lt;');
  const mDateMatch = (oDoc.body.textContent || mDoc.body.textContent || '').match(/\b\d{2}\/\d{2}\/\d{4}\b/);
  const dtBrand = (typeof SELECTED_DATE === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(SELECTED_DATE)) ? fmtISOBr(SELECTED_DATE) : (mDateMatch ? mDateMatch[0] : '');

  const themeNow = (typeof currentTheme === 'function' ? currentTheme() : 'light');
  const unifiedCss = [
    '.hero-panel-block { margin-bottom: 10px; border-radius: 6px; box-shadow: none; }',
    '.hero-panel-block .part-hdr { padding: 8px 14px; }',
    '.hero-panel-block .part-hdr h2 { font-size: 13.5px; letter-spacing: 0.4px; margin: 0; }',
    '.hero-panel-block .part-body { padding: 0; }',
    '.collapsed > .part-body, .collapsed > .sec-body, .collapsed-body { display: none !important; }',
    '.portal-unified-nav { position: sticky; top: 0; z-index: 999; display: flex; flex-wrap: nowrap; align-items: center; gap: 6px; padding: 6px 12px; font-size: 12px; overflow-x: auto; }',
    '.portal-unified-nav .brand { font-size: 12px; white-space: nowrap; flex-shrink: 0; margin-right: 4px; }',
    '.portal-unified-nav a { font-size: 11.5px; padding: 4px 6px; white-space: nowrap; flex-shrink: 0; }',
    '.portal-unified-nav .nav-right { display: flex; align-items: center; gap: 6px; margin-left: auto; flex-shrink: 0; white-space: nowrap; }',
    '.portal-unified-nav .btn-theme, .portal-unified-nav .btn-collapse-all { font-size: 11.5px; padding: 4px 8px; white-space: nowrap; flex-shrink: 0; }',
    'body { padding-top: 0 !important; }'
  ].join('\n');

  const unifiedScript = [
    'function _sendH(){',
    '  try {',
    '    var h = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, 620);',
    '    parent.postMessage({ type: "portal-frame-height", kind: "macro", height: h + 16 }, "*");',
    '  } catch(e) {}',
    '}',
    'function _syncIcon(hdr, isCollapsed){',
    '  var ic = hdr ? hdr.querySelector(".toggle-icon") : null;',
    '  if (ic) ic.textContent = isCollapsed ? "\\u25b8 EXPANDIR" : "\\u25be RECOLHER";',
    '}',
    'function togglePart(hdrEl){',
    '  var blk = hdrEl.parentElement; if (!blk) return;',
    '  var body = blk.querySelector(":scope > .part-body");',
    '  var col = blk.classList.toggle("collapsed");',
    '  if (body) body.classList.toggle("collapsed-body", col);',
    '  _syncIcon(hdrEl, col); setTimeout(_sendH, 30);',
    '}',
    'function toggleSec(hdrEl){',
    '  var blk = hdrEl.parentElement; if (!blk) return;',
    '  var body = blk.querySelector(":scope > .sec-body");',
    '  var col = blk.classList.toggle("collapsed");',
    '  if (body) body.classList.toggle("collapsed-body", col);',
    '  _syncIcon(hdrEl, col); setTimeout(_sendH, 30);',
    '}',
    'function toggleAllParts(){',
    '  var btn = document.getElementById("btnCollapseAll");',
    '  var blks = Array.from(document.querySelectorAll(".part-block"));',
    '  var anyOpen = blks.some(function(b){ return !b.classList.contains("collapsed"); });',
    '  blks.forEach(function(b){',
    '    b.classList.toggle("collapsed", anyOpen);',
    '    var bd = b.querySelector(":scope > .part-body");',
    '    if (bd) bd.classList.toggle("collapsed-body", anyOpen);',
    '    _syncIcon(b.querySelector(":scope > .part-hdr"), anyOpen);',
    '  });',
    '  if (btn) btn.textContent = anyOpen ? "\\u25b8 EXPANDIR TUDO" : "\\u25be RECOLHER TUDO";',
    '  setTimeout(_sendH, 40);',
    '}',
    'function toggleTheme(){',
    '  var cur = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";',
    '  document.documentElement.setAttribute("data-theme", cur);',
    '  setTimeout(_sendH, 20);',
    '}',
    'window.addEventListener("message", function(ev){',
    '  if (ev.data && ev.data.type === "portal-theme" && (ev.data.theme === "dark" || ev.data.theme === "light")){',
    '    document.documentElement.setAttribute("data-theme", ev.data.theme);',
    '  }',
    '});',
    'document.addEventListener("click", function(ev){',
    '  var a = ev.target.closest("a[href^=\\"#\\"]");',
    '  if (!a) return;',
    '  var id = (a.getAttribute("href") || "").slice(1);',
    '  var t = id ? document.getElementById(id) : null;',
    '  if (!t) return;',
    '  ev.preventDefault();',
    '  var p = t;',
    '  while (p && p !== document.body) {',
    '    if (p.classList && (p.classList.contains("part-block") || p.classList.contains("sec-block"))) {',
    '      p.classList.remove("collapsed");',
    '      var bd = p.querySelector(":scope > .part-body, :scope > .sec-body");',
    '      if (bd) bd.classList.remove("collapsed-body");',
    '      _syncIcon(p.querySelector(":scope > .part-hdr, :scope > .sec-hdr-dark"), false);',
    '    }',
    '    p = p.parentElement;',
    '  }',
    '  setTimeout(function(){',
    '    _sendH();',
    '    var off = t.getBoundingClientRect().top + window.scrollY;',
    '    parent.postMessage({ type: "portal-frame-scroll", kind: "macro", offsetTop: off }, "*");',
    '  }, 40);',
    '});',
    'window.addEventListener("load", function(){ setTimeout(_sendH, 60); setTimeout(_sendH, 400); });',
    'window.addEventListener("resize", function(){ setTimeout(_sendH, 80); });',
    'try { new ResizeObserver(_sendH).observe(document.body); } catch(e) {}'
  ].join('\n');

  return '<!DOCTYPE html><html lang="pt-BR" data-theme="' + themeNow + '"><head>' +
    '<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    '<title>' + dtTitle + '</title>' +
    '<style>\n' + cssParts.join('\n') + '\n' + unifiedCss + '\n</style>' +
    '</head><body>' +
    '<nav class="top-nav portal-unified-nav">' +
      '<div class="brand">BOLETIM DI\u00c1RIO' + (dtBrand ? ' \u00b7 ' + dtBrand : '') + '</div>' +
      navLinks.join('\n') +
      '<div class="nav-right">' +
        '<button type="button" class="btn-theme" onclick="toggleTheme()" title="Alternar Claro/Escuro">\u25d0</button>' +
        '<button type="button" class="btn-collapse-all" id="btnCollapseAll" onclick="toggleAllParts()">\u25be RECOLHER TUDO</button>' +
      '</div>' +
    '</nav>' +
    '<div class="container" id="topo">' +
      (headerEl ? headerEl.outerHTML : '') +
      heroHtml +
      legendHtml +
      orderedBlocks.map(b => b.outerHTML).join('\n') +
      ((m.footer || o.footer) ? (m.footer || o.footer).outerHTML : '') +
    '</div>' +
    '<script>\n' + unifiedScript + '\n<\/script>' +
    '</body></html>';
}

async function _fetchBulletinRawHtml(targetDate, kind) {
  if (STATIC_MODE) {
    const key = kind === 'operacional' ? STATIC_K_OP : STATIC_K_BOLETIM;
    if (!key) throw new Error('Sem chave para ' + kind);
    const cacheKey = `${targetDate}|${kind}`;
    let rawHtml = STATIC_FRAME_CACHE[cacheKey];
    if (!rawHtml) {
      const encUrl = `./data/boletins/${encodeURIComponent(targetDate)}/${kind}.enc?v=${encodeURIComponent(STATIC_AUTH ? STATIC_AUTH.keyId : '')}`;
      rawHtml = await fetchAndDecryptText(encUrl, key);
      STATIC_FRAME_CACHE[cacheKey] = rawHtml;
    }
    return rawHtml;
  }
  const resp = await fetch(`/api/boletins/${encodeURIComponent(targetDate)}/${kind}?theme=${currentTheme()}`, { credentials: 'same-origin' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return await resp.text();
}

async function ensureBulletinFrame(kind, force = false) {
  if (!SELECTED_DATE) return;
  const targetDate = SELECTED_DATE;

  // Modo unificado: se o usuario tem ambas permissoes, costura em 1 unico iframe na ordem do modelo 11/12/2026
  if (CAN_BOLETIM && CAN_OP) {
    const frame = $('#frame-macro');
    const opFrame = $('#frame-operacional');
    const opSum = $('#opSummary');
    const opShell = $('#opUnifiedShell');
    if (opShell) { opShell.hidden = true; opShell.style.display = 'none'; opShell.style.minHeight = '0px'; opShell.style.height = '0px'; }
    if (opFrame) { opFrame.hidden = true; opFrame.style.display = 'none'; opFrame.style.height = '0px'; opFrame.removeAttribute('srcdoc'); opFrame.removeAttribute('src'); }
    if (opSum) { opSum.hidden = true; opSum.style.display = 'none'; }
    if (!frame) return;
    frame.hidden = false;
    frame.style.display = 'block';
    if (!force && LOADED_MACRO_FRAME_DATE === targetDate && LOADED_OP_FRAME_DATE === targetDate) {
      broadcastTheme();
      return;
    }
    frame.style.height = '760px';
    try {
      const [macroHtml, opHtml] = await Promise.all([
        _fetchBulletinRawHtml(targetDate, 'macro'),
        _fetchBulletinRawHtml(targetDate, 'operacional'),
      ]);
      if (SELECTED_DATE !== targetDate) return;
      const unified = _stitchUnifiedBulletin(macroHtml, opHtml);
      frame.onload = () => { _applyFrameThemeCss(frame); };
      frame.srcdoc = unified;
      LOADED_MACRO_FRAME_DATE = targetDate;
      LOADED_OP_FRAME_DATE = targetDate;
    } catch (e) {
      frame.srcdoc = `<!DOCTYPE html><html lang="pt-BR"><body style="font-family:system-ui;padding:24px;color:#b91c1c;">Erro ao montar Boletim Diário unificado (${esc(e.message || e)}).</body></html>`;
    }
    return;
  }

  // Modo restrito (apenas 1 permissao): comportamento original
  if (kind === 'macro' && !CAN_BOLETIM) return;
  if (kind === 'operacional' && !CAN_OP) return;
  const frameMap = { macro: '#frame-macro', operacional: '#frame-operacional' };
  const frame = $(frameMap[kind]);
  const loaded = kind === 'operacional' ? LOADED_OP_FRAME_DATE : LOADED_MACRO_FRAME_DATE;
  if (!frame) return;
  frame.hidden = false;
  if (!force && loaded === targetDate) {
    broadcastTheme();
    return;
  }
  frame.style.height = '720px';
  if (STATIC_MODE) {
    const key = kind === 'operacional' ? STATIC_K_OP : STATIC_K_BOLETIM;
    if (!key) return;
    try {
      const rawHtml = await _fetchBulletinRawHtml(targetDate, kind);
      if (SELECTED_DATE !== targetDate) return;
      frame.onload = () => _applyFrameThemeCss(frame);
      frame.srcdoc = _injectHtmlThemeCss(rawHtml, currentTheme());
    } catch (e) {
      frame.srcdoc = `<!DOCTYPE html><html lang="pt-BR"><body style="font-family:system-ui;padding:24px;color:#b91c1c;">Erro ao descriptografar documento (${esc(e.message || e)}).</body></html>`;
    }
  } else {
    frame.onload = () => _applyFrameThemeCss(frame);
    frame.src = `/api/boletins/${encodeURIComponent(targetDate)}/${kind}?theme=${currentTheme()}`;
  }
  if (kind === 'operacional') LOADED_OP_FRAME_DATE = targetDate;
  else LOADED_MACRO_FRAME_DATE = targetDate;
}

let searchTimer = null;
if ($('#bolSearch')) $('#bolSearch').oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => fetchBulletins({ q: '', month: $('#bolMonth').value }), 240);
};
if ($('#bolMonth')) $('#bolMonth').onchange = () => fetchBulletins({ q: '', month: $('#bolMonth').value });
if ($('#bolSelect')) $('#bolSelect').onchange = () => { SELECTED_DATE = $('#bolSelect').value; renderBulletinList(); ensureBulletinFrame('macro', true); };
if ($('#bolPrev')) $('#bolPrev').onclick = () => {
  const i = ALL_BULLETINS.findIndex(b => b.date === SELECTED_DATE);
  if (i >= 0 && i < ALL_BULLETINS.length - 1) { SELECTED_DATE = ALL_BULLETINS[i + 1].date; renderBulletinList(); ensureBulletinFrame('macro', true); }
};
if ($('#bolNext')) $('#bolNext').onclick = () => {
  const i = ALL_BULLETINS.findIndex(b => b.date === SELECTED_DATE);
  if (i > 0) { SELECTED_DATE = ALL_BULLETINS[i - 1].date; renderBulletinList(); ensureBulletinFrame('macro', true); }
};
if ($('#jumpToOpBtn')) $('#jumpToOpBtn').onclick = () => switchView('operacional', SELECTED_DATE);
if ($('#jumpToMacroBtn')) $('#jumpToMacroBtn').onclick = () => switchView('boletim', SELECTED_DATE);
if ($('#opSelect')) $('#opSelect').onchange = () => { SELECTED_DATE = $('#opSelect').value; syncOpControls(); ensureBulletinFrame('operacional', true); };
if ($('#opPrev')) $('#opPrev').onclick = () => {
  const i = ALL_BULLETINS.findIndex(b => b.date === SELECTED_DATE);
  if (i >= 0 && i < ALL_BULLETINS.length - 1) { SELECTED_DATE = ALL_BULLETINS[i + 1].date; syncOpControls(); ensureBulletinFrame('operacional', true); }
};
if ($('#opNext')) $('#opNext').onclick = () => {
  const i = ALL_BULLETINS.findIndex(b => b.date === SELECTED_DATE);
  if (i > 0) { SELECTED_DATE = ALL_BULLETINS[i - 1].date; syncOpControls(); ensureBulletinFrame('operacional', true); }
};

/* ============ Admin Panel ============ */
function showAdminToast(text, ok = true) {
  const el = $('#adminToast');
  el.textContent = text;
  el.className = 'toast ' + (ok ? 'ok' : 'err');
  el.hidden = false;
}
async function loadAdmin() {
  if (!IS_ADMIN) return;
  if (STATIC_MODE) {
    const auth = STATIC_AUTH || {};
    const brAt = window.MACRO_SNAPSHOT && window.MACRO_SNAPSHOT.updatedAt ? new Date(window.MACRO_SNAPSHOT.updatedAt).toLocaleString('pt-BR') : '—';
    const usAt = window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.updatedAt ? new Date(window.MACRO_EUA_SNAPSHOT.updatedAt).toLocaleString('pt-BR') : '—';
    $('#adminStats').innerHTML = [
      ['Boletins criptografados', ALL_BULLETINS.length],
      ['Usuários ativos no cofre', auth.usersCount ?? '—'],
      ['Última edição', fmtISOBr(ALL_BULLETINS[0] && ALL_BULLETINS[0].date)],
      ['Criptografia', 'AES-256-GCM']
    ].map(([l, v]) => `<div class="card" style="padding:12px 14px;"><div class="muted" style="font-size:12px;">${l}</div><div class="num" style="font-size:21px;font-weight:750;margin-top:2px;">${esc(v)}</div></div>`).join('');
    $('#adminSyncCard').hidden = true;
    $('#adminCreateUserCard').hidden = true;
    $('#adminUsersCard').hidden = true;
    const pubBtn = $('#btnPublishGithub');
    if (pubBtn) pubBtn.hidden = true;
    $('#adminGithubMeta').innerHTML =
      `<b>Modo GitHub Pages (somente leitura na nuvem)</b> · Key ID: <code class="mono">${esc(auth.keyId || '—')}</code>` +
      ` · Publicado em: ${auth.updatedAt ? new Date(auth.updatedAt).toLocaleString('pt-BR') : '—'}` +
      `<br>Macro Brasil (Actions horário): <b>${esc(brAt)}</b> · Macro EUA (Actions horário): <b>${esc(usAt)}</b>` +
      `<br>Para criar/bloquear usuários, trocar senhas ou publicar o boletim de hoje, abra seu painel local (<code>http://localhost:8780/</code> → <b>Publicar no GitHub Pages</b>) ou dê duplo clique em <code>Publicar-GitHub.bat</code>.`;
    return;
  }
  const r = await apiFetch('/api/admin/users');
  if (!r.ok) return;
  const data = await r.json();
  const st = data.stats || {};
  $('#adminStats').innerHTML = [
    ['Boletins no acervo', st.bulletinsTotal ?? 0],
    ['Edições com mapa', st.bulletinsWithChart ?? 0],
    ['Usuários ativos', `${st.usersActive ?? 0} / ${st.usersTotal ?? 0}`],
    ['Última edição', fmtISOBr(st.latestEdition)]
  ].map(([l, v]) => `<div class="card" style="padding:12px 14px;"><div class="muted" style="font-size:12px;">${l}</div><div class="num" style="font-size:21px;font-weight:750;margin-top:2px;">${esc(v)}</div></div>`).join('');

  const ghUrl = data.githubPagesUrl || 'https://macroinvest.github.io/visaomacro/';
  const ghLast = data.lastGithubPublish ? new Date(data.lastGithubPublish).toLocaleString('pt-BR') : 'Ainda não publicado';
  $('#adminGithubMeta').innerHTML = `URL pública: <a href="${esc(ghUrl)}" target="_blank" rel="noopener" style="color:var(--primary);text-decoration:underline;">${esc(ghUrl)}</a> · Última publicação: <b>${esc(ghLast)}</b>`;

  $('#adminDirs').innerHTML = 'Pastas monitoradas (somente leitura): ' + (data.readonlyDirs || []).map(d =>
    `<code>${esc(d.path)}</code> <span class="${d.exists ? 'up' : 'muted'}">(${d.exists ? 'disponível' : 'ausente neste host'})</span>`
  ).join(' · ')
    + (data.macroUpdatedAt ? ` · Snapshot BR: ${new Date(data.macroUpdatedAt).toLocaleString('pt-BR')}` : '')
    + (data.macroEuaUpdatedAt ? ` · Snapshot EUA: ${new Date(data.macroEuaUpdatedAt).toLocaleString('pt-BR')}` : '');

  FULL_API_KEY = data.syncApiKey || '';
  $('#apiKeyVal').textContent = KEY_VISIBLE ? FULL_API_KEY : '••••••••••••••••••••••••';
  $('#pushCmdHint').textContent = `python scripts/sync_boletins.py --push-url ${window.location.origin} --api-key "<SUA_API_KEY>" --latest 1`;

  const rows = (data.users || []).map(u => {
    const isSelf = u.id === CURRENT_USER.id;
    const lastAt = u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('pt-BR') : 'Nunca entrou';
    const uAdmin = Boolean(u.isAdmin || u.role === 'admin');
    const uPerms = Array.isArray(u.permissions) ? u.permissions : [];
    const tabChecks = PERM_DEFS.map(p => {
      const checked = uAdmin || uPerms.includes(p.key);
      const disabled = isSelf || uAdmin;
      const cls = `perm-chk${p.isOp ? ' op' : ''}${disabled ? ' disabled' : ''}`;
      return `<label class="${cls}"><input type="checkbox" data-perm-uid="${u.id}" data-perm-key="${p.key}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}> ${esc(p.label)}</label>`;
    }).join('');
    const selfBadge = isSelf ? '<span class="badge-self">Você</span>' : '';
    const adminCheck = `<label class="perm-chk adm adm-cell${isSelf ? ' disabled' : ''}" title="Acesso total + gestão de usuários"><input type="checkbox" data-admin-uid="${u.id}" ${uAdmin ? 'checked' : ''} ${isSelf ? 'disabled' : ''}> Administrador</label>`;
    const selfTip = isSelf ? ' title="Não é possível aplicar na própria conta"' : '';
    return `<tr>
      <td class="tl"><span class="admin-user-name"><b>${esc(u.displayName)}</b>${selfBadge}</span></td>
      <td class="tl mono" style="white-space:nowrap;">${esc(u.username)}</td>
      <td class="tl"><div class="perm-group">${tabChecks}</div>${adminCheck}</td>
      <td class="tl"><span class="badge ${u.isActive ? 'live' : 'dn'}">${u.isActive ? 'Ativo' : 'Bloqueado'}</span></td>
      <td class="tl muted" style="font-size:12px;white-space:nowrap;">${esc(lastAt)}</td>
      <td style="white-space:nowrap;">
        <button type="button" class="btn sm" data-toggle-id="${u.id}" data-active="${u.isActive ? '1' : '0'}" ${isSelf ? 'disabled' : ''}${selfTip}>${u.isActive ? 'Bloquear' : 'Ativar'}</button>
        <button type="button" class="btn sm" data-reset-id="${u.id}" data-uname="${esc(u.username)}">Senha</button>
        <button type="button" class="btn sm danger" data-del-id="${u.id}" data-uname="${esc(u.username)}" ${isSelf ? 'disabled' : ''}${selfTip}>Excluir</button>
      </td>
    </tr>`;
  }).join('');
  $('#usersTable').innerHTML = `<table class="t"><thead><tr><th class="tl">Nome</th><th class="tl">Login</th><th class="tl">Abas liberadas (acesso)</th><th class="tl">Status</th><th class="tl">Último acesso</th><th>Ações</th></tr></thead><tbody>${rows}</tbody></table>`;

  $('#usersTable').querySelectorAll('[data-perm-uid]').forEach(cb => {
    cb.onchange = async () => {
      const uid = cb.dataset.permUid;
      const checkedPerms = [...$('#usersTable').querySelectorAll(`[data-perm-uid="${uid}"]:checked`)].map(el => el.dataset.permKey);
      if (!checkedPerms.length) {
        cb.checked = true;
        showAdminToast('Mantenha ao menos uma aba marcada (ou clique em Bloquear para suspender o usuário).', false);
        return;
      }
      const r = await apiFetch('/api/admin/users/' + uid, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissions: checkedPerms, isAdmin: false })
      });
      const d = await r.json().catch(() => ({}));
      showAdminToast(r.ok ? `Abas liberadas para ${d.user.username} atualizadas.` : (d.error || 'Erro ao atualizar acessos.'), r.ok);
      loadAdmin();
    };
  });
  $('#usersTable').querySelectorAll('[data-admin-uid]').forEach(cb => {
    cb.onchange = async () => {
      const uid = cb.dataset.adminUid;
      const nextAdmin = cb.checked;
      const payload = nextAdmin
        ? { isAdmin: true, permissions: ['macro_br', 'macro_eua', 'boletim', 'noticias', 'operacional', 'monitor'] }
        : { isAdmin: false, permissions: ['macro_br', 'macro_eua', 'boletim'] };
      const r = await apiFetch('/api/admin/users/' + uid, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const d = await r.json().catch(() => ({}));
      showAdminToast(r.ok ? `Perfil de ${d.user.username} atualizado (${nextAdmin ? 'Administrador' : 'Usuário padrão'}).` : (d.error || 'Erro ao alterar perfil.'), r.ok);
      loadAdmin();
    };
  });
  $('#usersTable').querySelectorAll('[data-toggle-id]').forEach(btn => {
    btn.onclick = async () => {
      const nextActive = btn.dataset.active !== '1';
      const r = await apiFetch('/api/admin/users/' + btn.dataset.toggleId, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: nextActive })
      });
      const d = await r.json().catch(() => ({}));
      showAdminToast(r.ok ? `Usuário ${d.user.username} ${nextActive ? 'ativado' : 'bloqueado (sessões revogadas)'}.` : (d.error || 'Erro.'), r.ok);
      loadAdmin();
    };
  });
  $('#usersTable').querySelectorAll('[data-reset-id]').forEach(btn => {
    btn.onclick = () => {
      const dlg = $('#adminResetPwDialog');
      if (!dlg) return;
      dlg.dataset.uid = btn.dataset.resetId;
      dlg.dataset.uname = btn.dataset.uname;
      $('#arTargetUser').textContent = btn.dataset.uname;
      $('#arNewPw').value = '';
      $('#arMsg').hidden = true;
      dlg.showModal();
      setTimeout(() => $('#arNewPw').focus(), 40);
    };
  });
  $('#usersTable').querySelectorAll('[data-del-id]').forEach(btn => {
    btn.onclick = () => {
      const dlg = $('#adminDelUserDialog');
      if (!dlg) return;
      dlg.dataset.uid = btn.dataset.delId;
      dlg.dataset.uname = btn.dataset.uname;
      $('#adTargetUser').textContent = btn.dataset.uname;
      dlg.showModal();
    };
  });
}

if ($('#toggleKeyBtn')) $('#toggleKeyBtn').onclick = () => {
  KEY_VISIBLE = !KEY_VISIBLE;
  $('#apiKeyVal').textContent = KEY_VISIBLE ? FULL_API_KEY : '••••••••••••••••••••••••';
  $('#toggleKeyBtn').textContent = KEY_VISIBLE ? 'Ocultar' : 'Mostrar';
};
if ($('#copyKeyBtn')) $('#copyKeyBtn').onclick = async () => {
  try { await navigator.clipboard.writeText(FULL_API_KEY); showAdminToast('API Key copiada para a área de transferência.'); } catch {}
};
/* admin-v2-binds */
const _closeAr = () => { const d = $('#adminResetPwDialog'); if (d && d.open) d.close(); };
if ($('#arCancel')) $('#arCancel').onclick = _closeAr;
if ($('#arCancelX')) $('#arCancelX').onclick = _closeAr;
if ($('#adminResetPwForm')) $('#adminResetPwForm').onsubmit = async ev => {
  ev.preventDefault();
  const dlg = $('#adminResetPwDialog');
  const msg = $('#arMsg');
  const npw = $('#arNewPw').value;
  if (npw.length < 6) {
    msg.className = 'toast err';
    msg.textContent = 'A senha deve ter pelo menos 6 caracteres.';
    msg.hidden = false;
    return;
  }
  const r = await apiFetch('/api/admin/users/' + dlg.dataset.uid, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: npw })
  });
  const d = await r.json().catch(() => ({}));
  if (r.ok) {
    _closeAr();
    showAdminToast(`Senha de ${dlg.dataset.uname} redefinida.`, true);
  } else {
    msg.className = 'toast err';
    msg.textContent = d.error || 'Erro ao redefinir senha.';
    msg.hidden = false;
  }
};
const _closeAd = () => { const d = $('#adminDelUserDialog'); if (d && d.open) d.close(); };
if ($('#adCancel')) $('#adCancel').onclick = _closeAd;
if ($('#adCancelX')) $('#adCancelX').onclick = _closeAd;
if ($('#adConfirm')) $('#adConfirm').onclick = async () => {
  const dlg = $('#adminDelUserDialog');
  const b = $('#adConfirm'); b.disabled = true; b.textContent = 'Excluindo\u2026';
  try {
    const r = await apiFetch('/api/admin/users/' + dlg.dataset.uid, { method: 'DELETE' });
    const d = await r.json().catch(() => ({}));
    _closeAd();
    showAdminToast(r.ok ? `Usu\u00e1rio ${dlg.dataset.uname} exclu\u00eddo.` : (d.error || 'Erro ao excluir.'), r.ok);
    loadAdmin();
  } finally {
    b.disabled = false; b.textContent = 'Excluir permanentemente';
  }
};
document.querySelectorAll('[data-nu-preset]').forEach(btn => {
  btn.onclick = () => {
    const mode = btn.dataset.nuPreset;
    const adm = $('#nuIsAdmin');
    if (adm) adm.checked = false;
    const sets = {
      padrao: ['monitor', 'macro_br', 'macro_eua', 'boletim', 'noticias'],
      todos: PERM_DEFS.map(x => x.key),
      monitor: ['monitor']
    };
    const pick = new Set(sets[mode] || sets.padrao);
    document.querySelectorAll('input[name="nuPerm"]').forEach(cb => {
      cb.disabled = false;
      cb.checked = pick.has(cb.value);
      if (cb.parentElement) cb.parentElement.classList.remove('disabled');
    });
  };
});
if ($('#nuIsAdmin')) $('#nuIsAdmin').onchange = () => {
  const adm = $('#nuIsAdmin').checked;
  document.querySelectorAll('input[name="nuPerm"]').forEach(cb => {
    if (adm) cb.checked = true;
    cb.disabled = adm;
    if (cb.parentElement) cb.parentElement.classList.toggle('disabled', adm);
  });
};
if ($('#createUserForm')) $('#createUserForm').onsubmit = async ev => {
  ev.preventDefault();
  const isAdmin = Boolean($('#nuIsAdmin') && $('#nuIsAdmin').checked);
  const permissions = isAdmin
    ? ['macro_br', 'macro_eua', 'boletim', 'noticias', 'operacional', 'monitor']
    : [...document.querySelectorAll('input[name="nuPerm"]:checked')].map(el => el.value);
  if (!isAdmin && !permissions.length) {
    showAdminToast('Selecione pelo menos uma aba para liberar o acesso.', false);
    return;
  }
  const r = await apiFetch('/api/admin/users', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      displayName: $('#nuName').value.trim(),
      username: $('#nuUser').value.trim(),
      password: $('#nuPass').value,
      permissions,
      isAdmin
    })
  });
  const d = await r.json().catch(() => ({}));
  showAdminToast(r.ok ? `Usuário "${d.user.username}" criado com sucesso.` : (d.error || 'Erro ao criar usuário.'), r.ok);
  if (r.ok) {
    $('#createUserForm').reset();
    document.querySelectorAll('input[name="nuPerm"]').forEach(cb => {
      cb.disabled = false;
      if (cb.parentElement) cb.parentElement.classList.remove('disabled');
    });
    loadAdmin();
  }
};
if ($('#btnSyncDrive')) $('#btnSyncDrive').onclick = async () => {
  const b = $('#btnSyncDrive'); b.disabled = true; b.textContent = 'Sincronizando…';
  try {
    const r = await apiFetch('/api/admin/sync-boletins', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const d = await r.json();
    showAdminToast(`Sincronização concluída: ${d.imported} importado(s), ${d.unchanged} inalterado(s), ${d.totalInDb} no banco.`, r.ok);
    LOADED_MACRO_FRAME_DATE = null; LOADED_OP_FRAME_DATE = null;
    await ensureBulletinsLoaded(true);
    loadAdmin();
  } finally { b.disabled = false; b.textContent = 'Sincronizar novos do Drive'; }
};
if ($('#uploadHtmlInput')) $('#uploadHtmlInput').onchange = async ev => {
  const file = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  const html = await file.text();
  const r = await apiFetch('/api/admin/upload-boletim', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: file.name, html, force: true })
  });
  const d = await r.json().catch(() => ({}));
  showAdminToast(r.ok ? `Boletim ${fmtISOBr(d.date)} importado com sucesso (${d.status}).` : (d.error || 'Erro no upload.'), r.ok);
  if (r.ok) {
    LOADED_MACRO_FRAME_DATE = null; LOADED_OP_FRAME_DATE = null;
    await ensureBulletinsLoaded(true);
    loadAdmin();
  }
};
if ($('#btnRefreshMacro')) $('#btnRefreshMacro').onclick = async () => {
  const b = $('#btnRefreshMacro'); b.disabled = true; b.textContent = 'Coletando BR…';
  try {
    const r = await apiFetch('/api/admin/refresh-macro', { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    showAdminToast(d.ok ? `Macro Brasil atualizado: ${d.sgsCount} séries SGS, ${d.diVertices} vértices DI1, ${d.calendarEvents} eventos.` : 'Falha parcial ao atualizar Macro Brasil.', !!d.ok);
    if (CAN_MACRO_BR) await reloadMacro(true, false);
    loadAdmin();
  } finally { b.disabled = false; b.textContent = 'Atualizar Macro Brasil'; }
};
if ($('#btnPublishGithub')) $('#btnPublishGithub').onclick = async () => {
  const b = $('#btnPublishGithub'); b.disabled = true; b.textContent = 'Publicando no GitHub…';
  try {
    const r = await apiFetch('/api/admin/publish-github', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.ok) {
      const rot = d.rotatedKeys ? ' · chaves AES rotacionadas' : '';
      showAdminToast(d.pushed
        ? `Publicado no GitHub Pages (commit ${d.commit}): ${d.bulletinsTotal} boletins, ${d.usersPublished} usuário(s)${rot}.`
        : `GitHub Pages já está sincronizado (${d.bulletinsTotal} boletins, ${d.usersPublished} usuário(s)).`, true);
    } else {
      showAdminToast(d.error || 'Erro ao publicar no GitHub Pages.', false);
    }
    await ensureBulletinsLoaded(true);
    loadAdmin();
  } finally { b.disabled = false; b.textContent = 'Publicar no GitHub Pages'; }
};
if ($('#btnRefreshMacroEua')) $('#btnRefreshMacroEua').onclick = async () => {
  const b = $('#btnRefreshMacroEua'); b.disabled = true; b.textContent = 'Coletando EUA…';
  try {
    const r = await apiFetch('/api/admin/refresh-macro-eua', { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    showAdminToast(d.ok ? `Macro EUA atualizado: ${d.seriesCount} séries, ${d.treasuryVertices} vértices Treasury, ${d.calendarEvents} eventos.` : 'Falha parcial ao atualizar Macro EUA.', !!d.ok);
    if (CAN_MACRO_EUA) await reloadMacroUS(true, false);
    loadAdmin();
  } finally { b.disabled = false; b.textContent = 'Atualizar Macro EUA'; }
};

