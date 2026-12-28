/* ============ Macro Brasil Engine (Zero-CORS Snapshot-First) ============ */
const IMP = { alto: ['Alto', 'var(--error)'], medio: ['Médio', 'var(--warning)'], baixo: ['Baixo', 'var(--muted)'] };
const D = {};
let BR_RAW_PTS = {};

function rebuildBRPointsCache() {
  BR_RAW_PTS = {};
  const sgsObj = (window.MACRO_SNAPSHOT && window.MACRO_SNAPSHOT.sgs) || {};
  Object.entries(sgsObj).forEach(([k, raw]) => {
    if (!Array.isArray(raw) || !raw.length) { BR_RAW_PTS[k] = []; return; }
    BR_RAW_PTS[k] = raw
      .map(pair => ({ t: parseBR(pair[0]), v: Number(pair[1]) }))
      .filter(p => !isNaN(p.v));
  });
}

function brPts(snapKey, fromDate = null, filterFuture = false) {
  const base = BR_RAW_PTS[snapKey];
  if (!Array.isArray(base) || !base.length) return [];
  if (!fromDate && !filterFuture) return base;
  return base.filter(p => (!fromDate || p.t >= fromDate) && (!filterFuture || p.t <= today));
}

const SPARK_REG = new Map();
let SPARK_SEQ = 0;

function sparkline(pts, opts = {}) {
  const w = opts.w || 120, h = opts.h || 42;
  if (!pts || pts.length < 2) return '';
  if (SPARK_REG.size > 140) {
    for (const k of SPARK_REG.keys()) {
      if (!document.querySelector(`[data-spark-id="${k}"]`)) SPARK_REG.delete(k);
    }
  }
  const vs = pts.map(p => p.v), mn = Math.min(...vs), mx = Math.max(...vs), r = mx - mn || 1;
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${(i / (pts.length - 1) * w).toFixed(1)},${(h - 4 - (p.v - mn) / r * (h - 8)).toFixed(1)}`).join('');
  const id = 'sp' + (++SPARK_SEQ);
  const fmtVal = opts.fmtVal || (v => nf(v));
  const fmtDate = opts.fmtDate || (dt => fmtDia(dt));
  SPARK_REG.set(id, { pts, mn, r, h, fmtVal, fmtDate });
  return `<div class="spark-box" data-spark-id="${id}"><svg viewBox="0 0 ${w} ${h}" style="width:100%;height:${h}px;display:block;pointer-events:none" preserveAspectRatio="none"><path d="${d}" fill="none" style="stroke:var(--primary)" stroke-width="1.8" vector-effect="non-scaling-stroke"/></svg><span class="sp-vline"></span><span class="sp-dot"></span><div class="sp-tip" aria-live="polite"></div></div>`;
}

function _sparkShow(box, clientX) {
  const cfg = SPARK_REG.get(box.dataset.sparkId);
  if (!cfg || !cfg.pts.length) return;
  const rect = box.getBoundingClientRect();
  if (!rect.width) return;
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  const n = cfg.pts.length;
  const idx = Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1))));
  const pt = cfg.pts[idx];
  const xPct = (idx / (n - 1)) * 100;
  const yPx = cfg.h - 4 - ((pt.v - cfg.mn) / cfg.r) * (cfg.h - 8);
  const yPct = (yPx / cfg.h) * 100;
  const vline = box.querySelector('.sp-vline');
  const dot = box.querySelector('.sp-dot');
  const tip = box.querySelector('.sp-tip');
  if (vline) { vline.style.left = xPct + '%'; vline.style.opacity = '.65'; }
  if (dot) { dot.style.left = xPct + '%'; dot.style.top = yPct + '%'; dot.style.opacity = '1'; }
  if (tip) {
    tip.style.display = 'block';
    tip.innerHTML = `<span class="muted">${esc(cfg.fmtDate(pt.t))}</span> · <b class="num">${esc(cfg.fmtVal(pt.v))}</b>`;
    const tw = tip.offsetWidth || 120;
    const xPx = (xPct / 100) * rect.width;
    tip.style.left = Math.max(0, Math.min(xPx - tw / 2, rect.width - tw)) + 'px';
  }
}
function _sparkHide(box) {
  const vline = box.querySelector('.sp-vline');
  const dot = box.querySelector('.sp-dot');
  const tip = box.querySelector('.sp-tip');
  if (vline) vline.style.opacity = '0';
  if (dot) dot.style.opacity = '0';
  if (tip) tip.style.display = 'none';
}
document.addEventListener('pointermove', ev => {
  const box = ev.target && ev.target.closest ? ev.target.closest('.spark-box[data-spark-id]') : null;
  if (box) _sparkShow(box, ev.clientX);
});
document.addEventListener('pointerdown', ev => {
  const box = ev.target && ev.target.closest ? ev.target.closest('.spark-box[data-spark-id]') : null;
  if (box) _sparkShow(box, ev.clientX);
});
document.addEventListener('pointerout', ev => {
  const box = ev.target && ev.target.closest ? ev.target.closest('.spark-box[data-spark-id]') : null;
  if (!box) return;
  if (!ev.relatedTarget || !box.contains(ev.relatedTarget)) _sparkHide(box);
});

function lineChart(el, series, opts = {}) {
  const draw = () => {
    const W = Math.max(el.clientWidth, 300), H = opts.h || 265, m = { l: 52, r: 14, t: 12, b: 28 };
    const all = series.flatMap(s => s.pts);
    if (!all.length) {
      const retry = opts.retry === 'us' ? 'reloadMacroUS(true)' : 'reloadMacro(true)';
      el.innerHTML = `<div class="muted" style="padding:30px;text-align:center;font-size:13px;" role="alert"><p>Dados indisponíveis para este gráfico.</p><button type="button" class="chip" onclick="${retry}">Tentar novamente</button></div>`;
      return;
    }
    const xs = all.map(p => +p.t), x0 = Math.min(...xs), x1 = Math.max(...xs);
    let y0 = Math.min(...all.map(p => p.v)), y1 = Math.max(...all.map(p => p.v));
    if (opts.zero) { y0 = Math.min(y0, 0); y1 = Math.max(y1, 0); }
    const pad = (y1 - y0) * .08 || 1; y0 -= pad; y1 += pad;
    const X = t => m.l + (+t - x0) / ((x1 - x0) || 1) * (W - m.l - m.r);
    const Y = v => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
    const f = opts.fmt || (v => nf(v));
    const tf = opts.tipfmt || f;
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = y0 + (y1 - y0) * i / 4, y = Y(v);
      g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" style="stroke:var(--border)" stroke-dasharray="3 3"/><text x="${m.l - 6}" y="${y + 4}" text-anchor="end">${f(v)}</text>`;
    }
    if (opts.zero) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}" style="stroke:var(--muted)" opacity=".6"/>`;
    const xf = opts.xfmt || (t => fmtMes(new Date(t)));
    for (let i = 0; i <= 4; i++) {
      const t = x0 + (x1 - x0) * i / 4;
      g += `<text x="${X(t)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${xf(t)}</text>`;
    }
    const paths = series.map(s => {
      const d = s.pts.map((p, j) => `${j ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join('');
      const dash = s.dash ? 'stroke-dasharray="5 4"' : '';
      return `<path d="${d}" fill="none" style="stroke:${s.color}" stroke-width="2" stroke-linejoin="round" ${dash}/>` +
        (s.pts.length < 40 ? s.pts.map(p => `<circle cx="${X(p.t)}" cy="${Y(p.v)}" r="2.5" style="fill:${s.color}"/>`).join('') : '');
    }).join('');
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block;touch-action:pan-y;cursor:crosshair" role="img" tabindex="0">${g}${paths}<line class="cx" y1="${m.t}" y2="${H - m.b}" style="stroke:var(--muted)" opacity="0"/><g class="hl-dots"></g></svg><div class="tip" style="display:none" aria-live="polite"></div>`;
    const svg = el.firstChild, tip = el.lastChild, cx = svg.querySelector('.cx'), hlDots = svg.querySelector('.hl-dots');
    const showAt = t => {
      const rows = [], dots = []; let tx = null;
      series.forEach(s => {
        let b = null;
        s.pts.forEach(p => { if (!b || Math.abs(+p.t - t) < Math.abs(+b.t - t)) b = p; });
        if (b) {
          rows.push(`<div><span style="color:${s.color}">●</span> ${esc(s.name)}: <b class="num">${tf(b.v)}</b></div>`);
          dots.push(`<circle cx="${X(b.t).toFixed(1)}" cy="${Y(b.v).toFixed(1)}" r="4" style="fill:${s.color};stroke:var(--card);stroke-width:2"/>`);
          tx = b.t;
        }
      });
      if (tx == null) return;
      cx.setAttribute('x1', X(tx)); cx.setAttribute('x2', X(tx)); cx.setAttribute('opacity', '.7');
      hlDots.innerHTML = dots.join('');
      tip.style.display = 'block';
      tip.innerHTML = `<div class="muted">${opts.tipx ? opts.tipx(tx) : fmtDia(new Date(tx))}</div>${rows.join('')}`;
      const maxLeft = Math.max(4, el.clientWidth - tip.offsetWidth - 4);
      tip.style.left = Math.max(4, Math.min(X(tx) + 12, maxLeft)) + 'px';
      tip.style.top = '8px';
    };
    const hide = () => { tip.style.display = 'none'; cx.setAttribute('opacity', '0'); hlDots.innerHTML = ''; };
    const onPtr = ev => { const rc = svg.getBoundingClientRect(); if (!rc.width) return; const px = (ev.clientX - rc.left) / rc.width * W; showAt(x0 + (px - m.l) / (W - m.l - m.r) * (x1 - x0)); };
    svg.onpointermove = onPtr; svg.onpointerdown = onPtr; svg.onpointerleave = hide; svg.onblur = hide;
  };
  if (el._ro) el._ro.disconnect();
  if (el._raf) { cancelAnimationFrame(el._raf); el._raf = 0; }
  let lastW = Math.round(el.clientWidth);
  if (lastW > 0) draw();
  el._ro = new ResizeObserver(() => {
    const w = Math.round(el.clientWidth);
    if (w > 0 && w !== lastW) {
      lastW = w;
      if (el._raf) cancelAnimationFrame(el._raf);
      el._raf = requestAnimationFrame(() => { el._raf = 0; draw(); });
    }
  });
  el._ro.observe(el);
}

function _cardTipValFmt(o) {
  if (o.fmtTip) return o.fmtTip;
  const u = String(o.unit || '');
  if (u === 'tri') return v => 'R$ ' + nf(v / 1e6, 2) + ' tri';
  if (u === 'por US$') return v => 'R$ ' + nf(v, 4);
  if (u === 'mil vagas') return v => sgn(v, 0) + ' mil vagas';
  if (u === 'mil pedidos') return v => nf(v, 0) + ' mil pedidos';
  if (u === 'mi vagas') return v => nf(v, 2) + ' mi vagas';
  if (u.includes('%')) {
    const dec = u === '%' || u.includes('t/t') ? 1 : 2;
    return v => pct(v, o.tipDec != null ? o.tipDec : dec);
  }
  return v => nf(v, 2) + (u ? ' ' + u : '');
}
function _cardTipDateFmt(o, pts) {
  if (o.fmtTipDate) return o.fmtTipDate;
  if (o.fmtDate === fmtQuarter) return d => fmtQuarter(d);
  if (pts.some(p => p.t instanceof Date && p.t.getDate() !== 1)) return d => fmtDia(d);
  return d => fmtMesAno(d);
}
function cardHTML(o) {
  const s = o.pts || [];
  const loPt = s.length ? s.reduce((a, b) => b.v < a.v ? b : a) : null;
  const hiPt = s.length ? s.reduce((a, b) => b.v > a.v ? b : a) : null;
  const rf = o.fmtRange || (v => nf(v)), df = o.fmtDate || fmtMes;
  const dcls = o.delta == null ? '' : o.delta > 0 ? 'up' : o.delta < 0 ? 'down' : '';
  const sp = sparkline(s, { fmtVal: _cardTipValFmt(o), fmtDate: _cardTipDateFmt(o, s) });
  return `<article class="card kpi-card">
    <div class="row-between"><span style="font-size:13.5px;font-weight:600;">${o.title}</span><span class="badge live">ao vivo</span></div>
    <div style="display:flex;align-items:baseline;gap:6px;"><span class="kpi-val num">${o.value}</span><span class="muted" style="font-size:12px;">${o.unit || ''}</span></div>
    <div class="${dcls} num" style="font-size:12px;min-height:16px;">${o.deltaText || ''}</div>
    ${sp}
    ${loPt && hiPt ? `<div class="kpi-range num"><span>Mín ${rf(loPt.v)} (${df(loPt.t)})</span><span>Máx ${rf(hiPt.v)} (${df(hiPt.t)})</span></div>` : ''}
    <p class="kpi-note"><b>Por que importa —</b> ${o.why}</p>
    <p class="kpi-note" style="font-size:11.5px;">${o.src}</p>
  </article>`;
}

const deltaPP = a => { const l = last(a), p = previous(a); return l && p ? { delta: l.v - p.v, text: `${sgn(l.v - p.v)} p.p. vs. ${fmtMes(p.t)}` } : {}; };

function loadMacroSeries() {
  const m24 = monthsAgo(24);
  const m19 = monthsAgo(19);
  D.ipca = brPts('ipca', m24);
  D.ipca12 = brPts('ipca12', m24);
  D.meta = brPts('meta', new Date(today.getFullYear() - 2, 0, 1));
  D.ipca15 = brPts('ipca15', m24);
  D.igpm = brPts('igpm', m24);
  D.selic = brPts('selic', m19, true);
  D.cdi = brPts('cdi', m19);
  D.ptax = brPts('ptax', monthsAgo(3));
  D.euro = brPts('euro', monthsAgo(1));
  D.varejo = brPts('varejo', m24);
  D.pib = brPts('pib', m24);
  D.ibc = brPts('ibc', m24);
  D.divida = brPts('divida', m24);
  D.primario = brPts('primario', m24);
}

function loadDI() {
  const snap = window.MACRO_SNAPSHOT && window.MACRO_SNAPSHOT.di;
  if (snap && Array.isArray(snap.vertices) && snap.vertices.length) {
    D.di = snap.vertices; D.diAsOf = snap.asOf || ''; D.diMode = 'snapshot'; return;
  }
  D.di = []; D.diAsOf = ''; D.diMode = 'empty';
}

function buildFocus() {
  const inds = ['IPCA', 'Selic', 'PIB Total', 'Câmbio'];
  const yr = today.getFullYear();
  const sr = window.MACRO_SNAPSHOT && window.MACRO_SNAPSHOT.focus && window.MACRO_SNAPSHOT.focus.rows;
  const rows = Array.isArray(sr) && sr.length ? sr : null;
  if (!rows) {
    $('#focus').innerHTML = '<p class="muted" style="padding:12px;">Boletim Focus indisponível no momento.</p>';
    return;
  }
  const dates = [...new Set(rows.map(r => r.Data))].sort().reverse();
  const latest = dates[0], ld = parseISO(latest);
  const near = days => { const t = ld.getTime() - days * 864e5; return dates.reduce((b, d) => Math.abs(parseISO(d) - t) < Math.abs(parseISO(b) - t) ? d : b, dates[0]); };
  const d1 = near(7), d4 = near(28);
  const get = (ind, y, d) => { const r = rows.find(x => x.Indicador === ind && String(x.DataReferencia) === String(y) && x.Data === d); return r ? r.Mediana : null; };
  const fm = (ind, v) => v == null ? '—' : ind === 'Câmbio' ? 'R$ ' + nf(v) : pct(v);
  let h = '<table class="t"><thead><tr><th>Indicador</th><th>Ano</th><th>Agora</th><th>1 semana</th><th>4 semanas</th></tr></thead><tbody>';
  inds.forEach(ind => {
    for (let y = yr; y < yr + 5; y++) {
      const a = get(ind, y, latest);
      if (a == null) continue;
      h += `<tr><td>${ind}</td><td>${y}</td><td><b>${fm(ind, a)}</b></td><td>${fm(ind, get(ind, y, d1))}</td><td>${fm(ind, get(ind, y, d4))}</td></tr>`;
    }
  });
  $('#focus').innerHTML = h + '</tbody></table>';
  $('#focus-src').textContent = `Relatório Focus · ${fmtDia(ld)} · Fonte: BCB (Olinda)`;
  D.focusSelic = get('Selic', yr, latest);
}

function buildTicker() {
  const it = (n, v, ex = '') => `<span class="ticker-item"><span class="muted">${n}</span> <b>${v}</b> ${ex}</span>`;
  const chg = a => { const l = last(a), p = previous(a); if (!l || !p || !p.v) return ''; const c = (l.v / p.v - 1) * 100; return `<span class="${c > 0 ? 'up' : c < 0 ? 'down' : ''}">${sgn(c)}%</span>`; };
  const items = [];
  if (D.igpm.length) items.push(it('IGP-M (mês)', pct(last(D.igpm).v)));
  if (D.ipca12.length) items.push(it('IPCA 12m', pct(last(D.ipca12).v)));
  if (D.selic.length) items.push(it('SELIC', pct(last(D.selic).v)));
  if (D.cdi.length) items.push(it('CDI', pct(last(D.cdi).v)));
  if (D.ptax.length) items.push(it('DÓLAR PTAX', 'R$ ' + nf(last(D.ptax).v, 4), chg(D.ptax)));
  if (D.euro.length) items.push(it('EURO PTAX', 'R$ ' + nf(last(D.euro).v, 4), chg(D.euro)));
  if (D.meta.length) items.push(it('META INFLAÇÃO', pct(last(D.meta).v)));
  if (!items.length) { $('#ticker').innerHTML = '<span class="ticker-empty">Indicadores indisponíveis.</span>'; return; }
  const h = items.join('');
  $('#ticker').innerHTML = `<div class="ticker-track">${h}</div><div class="ticker-track ticker-dup" aria-hidden="true">${h}</div>`;
}

function getCalEvents() {
  const brEv = (window.MACRO_SNAPSHOT && window.MACRO_SNAPSHOT.calendar && Array.isArray(window.MACRO_SNAPSHOT.calendar.events))
    ? window.MACRO_SNAPSHOT.calendar.events : [];
  const usEv = (window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.calendar && Array.isArray(window.MACRO_EUA_SNAPSHOT.calendar.events))
    ? window.MACRO_EUA_SNAPSHOT.calendar.events : [];
  if (!usEv.length) return brEv;
  const seen = new Set(), merged = [];
  for (const e of brEv.concat(usEv)) {
    const k = `${e.date || ''}|${e.time || ''}|${String(e.country || '').toUpperCase()}|${String(e.title || '').toLowerCase()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    merged.push(e);
  }
  merged.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : String(a.time || '').localeCompare(String(b.time || ''))));
  return merged;
}

function buildHero() {
  const ip12 = last(D.ipca12), meta = last(D.meta), ipm = last(D.ipca), ipmP = previous(D.ipca), sel = last(D.selic);
  if (ip12 && meta) {
    const dif = ip12.v - meta.v;
    $('#hero-title').textContent = dif > 1.5 ? 'Inflação acima do teto da meta' : dif > .05 ? 'Inflação permanece acima da meta' : dif < -.05 ? 'Inflação abaixo da meta' : 'Inflação em linha com a meta';
    $('#hero-sub').textContent = `O IPCA em 12 meses está em ${pct(ip12.v)} e ${dif >= 0 ? 'supera a meta' : 'fica abaixo da meta'} em ${nf(Math.abs(dif))} p.p.`;
  } else {
    $('#hero-title').textContent = 'Painel macroeconômico do Brasil';
  }
  const mo = [];
  if (ip12 && meta) mo.push(`<b>${esc($('#hero-title').textContent)}.</b> IPCA em 12 meses em ${pct(ip12.v)}, contra meta de ${pct(meta.v)}.`);
  if (ipm && ipmP) mo.push(`<b>Inflação mensal ${ipm.v < ipmP.v ? 'desacelerou' : 'acelerou'} ${nf(Math.abs(ipm.v - ipmP.v))} p.p.</b> Passou de ${pct(ipmP.v)} para ${pct(ipm.v)} (${fmtMes(ipm.t)}).`);
  if (sel && D.focusSelic != null) mo.push(`<b>Selic ${Math.abs(sel.v - D.focusSelic) < .13 ? 'próxima da' : 'distante da'} projeção Focus do ano.</b> Atual ${pct(sel.v)}, mediana ${pct(D.focusSelic)}.`);
  $('#moment').innerHTML = mo.length ? mo.map(x => `<li>${x}</li>`).join('') : '<li class="muted">Resumo indisponível.</li>';

  const evs = getCalEvents(), td = isoDate(today);
  const upc = evs.filter(c => !c.date || c.date >= td);
  const pool = upc.length ? upc : evs;
  const list = (pool.filter(c => c.impact !== 'baixo' || c.country === 'BRA').slice(0, 4));
  const finalList = list.length ? list : pool.slice(0, 4);
  const tlbl = c => c.date && c.date !== td ? `${fmtDiaMes(parseISO(c.date))} ${c.time}` : c.time;
  $('#agenda-high').innerHTML = finalList.length
    ? finalList.map(c => `<li style="display:flex;gap:12px;"><span class="num muted" style="min-width:48px;white-space:nowrap;">${esc(tlbl(c))}</span><span>${esc(c.title)} <span class="muted" style="font-size:12px;">· ${esc(c.country)}</span></span></li>`).join('') + '<li class="muted" style="font-size:12px;">Horário de Brasília.</li>'
    : '<li class="muted">Sem eventos carregados no snapshot.</li>';
}

function buildCards() {
  const { ipca: ipm, ipca12: ip12, meta, selic: sel, cdi, varejo: var_, pib, ibc, divida: div, primario: pri, ptax } = D;
  const cs = {};
  if (ipm.length) { const d = deltaPP(ipm); cs.ipm = { title: 'IPCA mensal', value: nf(last(ipm).v), unit: '% a.m.', delta: d.delta, deltaText: d.text, pts: ipm, why: 'Mostra a pressão dos preços no mês e influencia as decisões de juros.', src: `IBGE · ${fmtMes(last(ipm).t)}` }; }
  if (ip12.length) { const d = deltaPP(ip12); cs.ip12 = { title: 'IPCA em 12 meses', value: nf(last(ip12).v), unit: '% em 12m', delta: d.delta, deltaText: d.text, pts: ip12, why: 'Permite comparar a inflação acumulada com a meta perseguida pelo Banco Central.', src: `IBGE · ${fmtMes(last(ip12).t)}` }; }
  if (meta.length) cs.meta = { title: 'Meta de inflação', value: nf(last(meta).v), unit: '% a.a.', deltaText: 'Tolerância de ±1,5 p.p.', pts: meta, why: 'Referência usada para avaliar se a inflação está dentro do objetivo.', src: `BCB-DEPEC · ${fmtMes(last(meta).t)}` };
  if (sel.length) { const l = last(sel); let ci = -1; for (let i = sel.length - 1; i >= 0; i--) if (sel[i].v !== l.v) { ci = i; break; } const ch = ci >= 0 ? sel[ci] : null; cs.sel = { title: 'Selic', value: nf(l.v), unit: '% a.a.', delta: ch ? l.v - ch.v : 0, deltaText: ch ? `${sgn(l.v - ch.v)} p.p. desde ${fmtDia(sel[ci + 1].t)}` : 'Sem mudança no período', pts: sel.filter((_, i, a) => i % 5 === 0 || i === a.length - 1), why: 'Referência da renda fixa e custo do crédito na economia.', src: `Copom · ${fmtDia(l.t)}` }; }
  if (cdi.length) { const l = last(cdi); cs.cdi = { title: 'CDI', value: nf(l.v), unit: '% a.a.', deltaText: `Atualizado em ${fmtDia(l.t)}`, pts: cdi.filter((_, i, a) => i % 5 === 0 || i === a.length - 1), why: 'Referência para a maior parte dos investimentos pós-fixados.', src: `BCB (SGS) · ${fmtDia(l.t)}` }; }
  if (var_.length) { const l = last(var_), p = previous(var_); cs.var = { title: 'Vendas no varejo', value: nf(l.v), unit: 'pontos', delta: p ? (l.v / p.v - 1) * 100 : 0, deltaText: p ? `${sgn((l.v / p.v - 1) * 100)}% vs. ${fmtMes(p.t)}` : '', pts: var_, why: 'Mede a força do consumo das famílias.', src: `IBGE · ${fmtMes(l.t)}` }; }
  if (pib.length) { const l = last(pib), p = previous(pib); cs.pib = { title: 'PIB mensal (corrente)', value: 'R$ ' + nf(l.v / 1e6, 2), unit: 'tri', delta: p ? (l.v / p.v - 1) * 100 : 0, deltaText: p ? `${sgn((l.v / p.v - 1) * 100)}% vs. ${fmtMes(p.t)}` : '', pts: pib, fmtRange: v => nf(v / 1e6, 2) + ' tri', why: 'Acompanha o ritmo nominal da economia entre os PIBs trimestrais.', src: `BCB-DEPEC · ${fmtMes(l.t)}` }; }
  if (ibc.length) { const l = last(ibc), p = previous(ibc); cs.ibc = { title: 'IBC-Br (dessazonalizado)', value: nf(l.v), unit: 'pontos', delta: p ? (l.v / p.v - 1) * 100 : 0, deltaText: p ? `${sgn((l.v / p.v - 1) * 100)}% vs. ${fmtMes(p.t)}` : '', pts: ibc, why: 'Prévia mensal da tendência de atividade econômica.', src: `BCB-DEPEC · ${fmtMes(l.t)}` }; }
  if (div.length) { const d = deltaPP(div); cs.div = { title: 'Dívida líquida / PIB', value: nf(last(div).v), unit: '% do PIB', delta: d.delta, deltaText: d.text, pts: div, fmtRange: v => nf(v) + '%', why: 'Mostra a trajetória do endividamento líquido frente ao tamanho da economia.', src: `BCB-DEPEC · ${fmtMes(last(div).t)}` }; }
  if (pri.length) { const d = deltaPP(pri); cs.pri = { title: 'Resultado primário 12m / PIB', value: nf(last(pri).v), unit: '% do PIB', delta: d.delta, deltaText: d.text, pts: pri, fmtRange: v => nf(v) + '%', why: 'Saldo antes dos juros (NFSP: positivo = déficit, negativo = superávit).', src: `BCB-DEPEC · ${fmtMes(last(pri).t)}` }; }
  if (ptax.length) { const l = last(ptax), p = previous(ptax); cs.fx = { title: 'Dólar PTAX venda', value: 'R$ ' + nf(l.v, 4), unit: 'por US$', delta: p ? (l.v / p.v - 1) * 100 : 0, deltaText: p ? `${sgn((l.v / p.v - 1) * 100)}% vs. ${fmtDia(p.t)}` : '', pts: ptax, fmtRange: v => 'R$ ' + nf(v, 2), fmtDate: fmtDiaMes, why: 'Referência cambial oficial divulgada diariamente pelo BCB.', src: `Sisbacen PTAX800 · ${fmtDia(l.t)}` }; }
  const errC = '<article class="card muted" style="font-size:13px;">Dados indisponíveis no momento.</article>';
  const put = (id, ks) => { $(id).innerHTML = ks.map(k => cs[k] ? cardHTML(cs[k]) : errC).join(''); };
  put('#sixty', ['ipm', 'sel', 'var', 'div', 'fx']);
  put('#infl-cards', ['ipm', 'ip12', 'meta']);
  put('#juros-cards', ['sel', 'cdi']);
  put('#ativ-cards', ['var', 'pib', 'ibc']);
  put('#fisc-cards', ['div', 'pri']);
}

function buildInflation() {
  const S = {
    ipca: { name: 'IPCA mensal', color: 'var(--chart-1)', pts: D.ipca },
    ipca15: { name: 'IPCA-15 mensal', color: 'var(--chart-2)', pts: D.ipca15 },
    igpm: { name: 'IGP-M mensal', color: 'var(--chart-3)', pts: D.igpm }
  };
  const on = new Set(['ipca']);
  const render = () => {
    $('#infl-chips').innerHTML = Object.entries(S).map(([k, s]) => `<button type="button" class="chip ${on.has(k) ? 'on' : ''}" data-k="${k}">${s.name}</button>`).join('');
    $('#infl-chips').querySelectorAll('button').forEach(b => b.onclick = () => { on.has(b.dataset.k) ? (on.size > 1 && on.delete(b.dataset.k)) : on.add(b.dataset.k); render(); });
    lineChart($('#chart-infl'), [...on].map(k => S[k]), { fmt: v => nf(v) + '%', zero: true, tipx: t => fmtMesAno(new Date(t)) });
    const a = last(D.ipca), p = previous(D.ipca);
    $('#infl-headline').textContent = a && p ? `IPCA ${a.v < p.v ? 'desacelerou' : 'acelerou'} de ${pct(p.v)} para ${pct(a.v)} no mês (${sgn(a.v - p.v)} p.p.)` : 'Inflação mensal';
  };
  render();
}

function buildJuros() {
  const sel = D.selic.filter((_, i, a) => i % 3 === 0 || i === a.length - 1);
  const cdi = D.cdi.filter((_, i, a) => i % 3 === 0 || i === a.length - 1);
  lineChart($('#chart-juros'), [{ name: 'Selic (% a.a.)', color: 'var(--chart-1)', pts: sel }, { name: 'CDI (% a.a.)', color: 'var(--chart-2)', pts: cdi, dash: true }], { fmt: v => nf(v) + '%' });
}

let diView = 'atual';
function buildDI() {
  const rows = D.di || [];
  const badge = $('#di-badge'), sub = $('#di-sub');
  const asOfFmt = /^\d{4}-\d{2}-\d{2}/.test(D.diAsOf || '') ? `${fmtISOBr(D.diAsOf)}${D.diAsOf.length >= 16 ? ' ' + D.diAsOf.slice(11, 16) : ''}` : '';
  if (D.diMode === 'live') { badge.textContent = 'ao vivo · TradingView'; badge.className = 'badge live'; }
  else if (D.diMode === 'snapshot') { badge.textContent = 'TradingView · DI1'; badge.className = 'badge live'; }
  else { badge.textContent = 'indisponível'; badge.className = 'badge'; }
  sub.textContent = `Cotações por vencimento, taxas implícitas (base 252 DU) e variação frente ao ajuste anterior.${asOfFmt ? ' Referência TradingView: ' + asOfFmt + '.' : ''}`;
  if (!rows.length) { $('#di-kpis').innerHTML = ''; $('#di-table').innerHTML = ''; lineChart($('#chart-di'), [{ name: 'DI', color: 'var(--chart-1)', pts: [] }]); return; }
  const sel = last(D.selic), cdi = last(D.cdi), ip = last(D.ipca12);
  const mn = rows.reduce((a, b) => b[2] < a[2] ? b : a);
  const slope = (last(rows)[2] - rows[0][2]) * 100;
  const realRate = ip && sel ? pct(((1 + sel.v / 100) / (1 + ip.v / 100) - 1) * 100, 2) : '—';
  const kp = (l, v) => `<div class="mini-kpi"><div class="l">${l}</div><div class="v num">${v}</div></div>`;
  $('#di-kpis').innerHTML =
    kp('Selic meta', sel ? pct(sel.v) : '—') + kp('CDI', cdi ? pct(cdi.v) : '—') +
    kp('Ponta curta · ' + rows[0][0], pct(rows[0][2], 3)) + kp('Inclinação curto → longo', sgn(slope, 1) + ' bps') +
    kp('Juro real (ex-post)', realRate) + kp('Menor taxa · ' + mn[0], pct(mn[2], 3)) +
    kp('IPCA 12 meses', ip ? pct(ip.v, 2) : '—') + kp('Contratos negociados', rows.reduce((a, b) => a + (b[5] || 0), 0).toLocaleString('pt-BR'));
  const draw = () => {
    const idx = { atual: 2, fwd: 3, chg: 4 }[diView], names = { atual: 'Taxa atual', fwd: 'Forward', chg: 'Δ D-1 (bps)' };
    lineChart($('#chart-di'), [{ name: names[diView], color: 'var(--chart-1)', pts: rows.map((r, i) => ({ t: i, v: r[idx] })) }], {
      fmt: v => diView === 'chg' ? nf(v, 1) : nf(v, 2) + '%',
      tipfmt: v => diView === 'chg' ? sgn(v, 1) + ' bps' : pct(v, 3),
      xfmt: t => (rows[Math.round(t)] || [''])[0],
      tipx: t => {
        const r = rows[Math.round(t)];
        if (!r) return '';
        return r[7] ? `${r[0]} · Venc. ${fmtISOBr(r[7])} (${r[1]} DU)` : `${r[0]} (${r[1]} DU)`;
      },
      zero: diView === 'chg'
    });
  };
  document.querySelectorAll('[data-di]').forEach(b => {
    b.classList.toggle('on', b.dataset.di === diView);
    b.onclick = () => { diView = b.dataset.di; document.querySelectorAll('[data-di]').forEach(x => x.classList.toggle('on', x === b)); draw(); };
  });
  draw();
  $('#di-table').innerHTML = '<table class="t"><thead><tr><th>Mês</th><th>DU</th><th>Atual</th><th>Forward</th><th>Δ D-1</th><th>Contratos</th></tr></thead><tbody>' +
    rows.map(r => `<tr><td>${esc(r[0])}</td><td>${r[1]}</td><td>${nf(r[2], 3)}%</td><td>${nf(r[3], 3)}%</td><td class="${r[4] > 0 ? 'up' : r[4] < 0 ? 'down' : ''}">${sgn(r[4], 1)} bps</td><td>${(r[5] || 0).toLocaleString('pt-BR')}</td></tr>`).join('') + '</tbody></table>';
}

function buildFX() {
  const p = D.ptax;
  if (p.length < 2) { $('#fx-val').textContent = '—'; $('#fx-stats').innerHTML = ''; lineChart($('#chart-fx'), [{ name: 'PTAX', color: 'var(--chart-1)', pts: [] }]); return; }
  const l = last(p), prev = previous(p), vs = p.map(x => x.v);
  $('#fx-val').innerHTML = `R$ ${nf(l.v, 4)} <span class="${l.v >= prev.v ? 'up' : 'down'}" style="font-size:14px;">${sgn((l.v / prev.v - 1) * 100)}%</span>`;
  const st = (n, v) => `<div><div class="muted" style="font-size:12px;">${n}</div><div class="num" style="font-weight:600;">R$ ${nf(v, 4)}</div></div>`;
  $('#fx-stats').innerHTML = st('Mínima', Math.min(...vs)) + st('Máxima', Math.max(...vs)) + st('Média', vs.reduce((a, b) => a + b, 0) / vs.length);
  lineChart($('#chart-fx'), [{ name: 'PTAX venda', color: 'var(--chart-1)', pts: p }], { fmt: v => nf(v, 2), tipfmt: v => 'R$ ' + nf(v, 4), h: 235, xfmt: t => fmtDiaMes(new Date(t)) });
}

let calFilter = 'all', calScope = null;
let calCountryFlt = 'all', calImpactSet = new Set(), calMonthFlt = 'all', calSearchQ = '', calOnlyActual = false;
function _calFilled(v) { const s = String(v || '').trim(); return s !== '' && s !== '-' && s !== '\u2014' && s !== 'null' && s !== 'None'; }
function _calFmtDateShort(iso) {
  if (!iso || iso.length < 10) return iso || '\u2014';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y.slice(2)}`;
}
function _calMonthLabel(ym) {
  const ms = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const [y, m] = ym.split('-');
  return `${ms[parseInt(m, 10) - 1] || m}/${y}`;
}
function _calScopeLabel(sc) {
  if (sc === 'today') return 'hoje';
  if (sc === 'week') return 'nos pr\u00f3ximos 7 dias';
  if (sc === 'last7') return 'nos \u00faltimos 7 dias';
  if (sc === 'last30') return 'nos \u00faltimos 30 dias';
  if (sc === 'past') return 'no hist\u00f3rico passado';
  return 'no per\u00edodo (passado + D+7)';
}
function _calFilterByScope(list, sc, td) {
  const d7 = isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7));
  const m7 = isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7));
  const m30 = isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 30));
  const base = list.filter(c => !c.date || c.date <= d7);
  if (sc === 'today') return base.filter(c => c.date === td);
  if (sc === 'week') return base.filter(c => c.date >= td && c.date <= d7);
  if (sc === 'last7') return base.filter(c => c.date >= m7 && c.date < td);
  if (sc === 'last30') return base.filter(c => c.date >= m30 && c.date < td);
  if (sc === 'past') return base.filter(c => c.date && c.date < td);
  return base;
}

function buildCal() {
  const events = getCalEvents(), td = isoDate(today);
  const badge = $('#cal-badge');
  badge.textContent = events.length ? `agenda real \u00b7 ${events.length}` : 'sem eventos';
  badge.className = events.length ? 'badge live' : 'badge';
  if (calScope === null) calScope = 'all';

  const mSel = $('#cal-month');
  if (mSel) {
    const months = [...new Set(events.map(e => (e.date || '').slice(0, 7)).filter(Boolean))].sort().reverse();
    mSel.innerHTML = '<option value="all">Todos os meses</option>' + months.map(ym => `<option value="${ym}">${_calMonthLabel(ym)}</option>`).join('');
    mSel.value = months.includes(calMonthFlt) ? calMonthFlt : 'all';
    if (mSel.value !== calMonthFlt) calMonthFlt = 'all';
  }

  const draw = () => {
    const scoped = _calFilterByScope(events, calScope, td);
    const q = (calSearchQ || '').trim().toLowerCase();
    const rows = scoped.filter(c => {
      if (calCountryFlt !== 'all' && c.country !== calCountryFlt) return false;
      if (calImpactSet.size > 0 && !calImpactSet.has(c.impact)) return false;
      if (calMonthFlt !== 'all' && !(c.date || '').startsWith(calMonthFlt)) return false;
      if (calOnlyActual && !_calFilled(c.actual)) return false;
      if (q && !(String(c.title || '').toLowerCase().includes(q))) return false;
      return true;
    }).slice();

    if (calScope === 'week' || calScope === 'today') {
      rows.sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || ''));
    } else {
      rows.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || ''));
    }

    const cntEl = $('#cal-count');
    if (cntEl) cntEl.textContent = `Exibindo ${rows.length.toLocaleString('pt-BR')} de ${events.length.toLocaleString('pt-BR')} eventos`;

    if (!rows.length) {
      $('#cal').innerHTML = '<p class="muted" style="padding:22px;text-align:center;font-size:13px;">Nenhuma divulga\u00e7\u00e3o encontrada para estes filtros.</p>';
    } else {
      const head = `<tr><th>Data</th><th>Hor\u00e1rio</th><th>Pa\u00eds</th><th class="tl">Indicador</th><th class="tl">Impacto</th><th>Anterior</th><th>Proje\u00e7\u00e3o</th><th>Realizado</th></tr>`;
      const body = rows.map(c => {
        const imp = IMP[c.impact] || IMP.baixo;
        const rCls = c.date === td ? 'cal-row-today' : (c.date && c.date < td ? 'cal-row-past' : '');
        const actTxt = _calFilled(c.actual) ? `<b>${esc(c.actual)}</b>` : '\u2014';
        return `<tr class="${rCls}"><td class="num" style="white-space:nowrap;">${_calFmtDateShort(c.date)}</td><td class="num" style="white-space:nowrap;">${esc(c.time || '\u2014')}</td><td><span class="chip-sm">${esc(c.country || '\u2014')}</span></td><td class="tl">${esc(c.title || '\u2014')}</td><td class="tl" style="white-space:nowrap;"><span style="color:${imp[1]}">\u25cf</span> ${imp[0]}</td><td class="num">${esc(_calFilled(c.prev) ? c.prev : '\u2014')}</td><td class="num">${esc(_calFilled(c.forecast) ? c.forecast : '\u2014')}</td><td class="num">${actTxt}</td></tr>`;
      }).join('');
      $('#cal').innerHTML = `<table class="t"><thead>${head}</thead><tbody>${body}</tbody></table>`;
    }

    const n = rows.length, denom = n || 1;
    const cnt = k => rows.filter(c => c.impact === k).length;
    const cc = k => rows.filter(c => c.country === k).length;
    const bar = (l, c, col) => `<div style="margin-bottom:8px;"><div class="row-between" style="font-size:13px;"><span style="color:${col}">\u25cf ${l}</span><span class="num">${c} (${Math.round(c / denom * 100)}%)</span></div><div class="bar"><i style="width:${Math.round(c / denom * 100)}%;background:${col}"></i></div></div>`;
    $('#cal-radar').innerHTML =
      `<div class="card"><h4 style="margin:0 0 8px;font-size:14px;">Radar da agenda</h4><div class="num" style="font-size:28px;font-weight:800;">${n.toLocaleString('pt-BR')}</div><p class="muted" style="margin:4px 0 0;font-size:13px;">divulga\u00e7\u00f5es ${_calScopeLabel(calScope)}</p></div>` +
      `<div class="card"><h4 style="margin:0 0 8px;font-size:14px;">Distribui\u00e7\u00e3o por impacto</h4>${bar('Alto', cnt('alto'), IMP.alto[1])}${bar('M\u00e9dio', cnt('medio'), IMP.medio[1])}${bar('Baixo', cnt('baixo'), IMP.baixo[1])}</div>` +
      `<div class="card"><h4 style="margin:0 0 8px;font-size:14px;">Mercados mais presentes</h4>${bar('Estados Unidos', cc('EUA'), '#2563eb')}${bar('Brasil', cc('BRA'), '#f59e0b')}</div>`;
  };

  document.querySelectorAll('#cal-scope .chip').forEach(b => { b.classList.toggle('on', b.dataset.s === calScope); b.onclick = () => { calScope = b.dataset.s; document.querySelectorAll('#cal-scope .chip').forEach(x => x.classList.toggle('on', x === b)); draw(); }; });
  document.querySelectorAll('#cal-country .chip').forEach(b => { b.classList.toggle('on', b.dataset.c === calCountryFlt); b.onclick = () => { calCountryFlt = b.dataset.c; document.querySelectorAll('#cal-country .chip').forEach(x => x.classList.toggle('on', x === b)); draw(); }; });
  const _syncCalImp = () => {
    document.querySelectorAll('#cal-impact .chip').forEach(x => {
      const iv = x.dataset.i;
      x.classList.toggle('on', iv === 'all' ? calImpactSet.size === 0 : calImpactSet.has(iv));
    });
  };
  _syncCalImp();
  document.querySelectorAll('#cal-impact .chip').forEach(b => {
    b.onclick = () => {
      const iv = b.dataset.i;
      if (iv === 'all') { calImpactSet.clear(); }
      else {
        if (calImpactSet.has(iv)) calImpactSet.delete(iv);
        else calImpactSet.add(iv);
        if (calImpactSet.size === 3) calImpactSet.clear();
      }
      _syncCalImp();
      draw();
    };
  });
  if ($('#cal-only-actual')) { $('#cal-only-actual').classList.toggle('on', calOnlyActual); $('#cal-only-actual').onclick = () => { calOnlyActual = !calOnlyActual; $('#cal-only-actual').classList.toggle('on', calOnlyActual); draw(); }; }
  if (mSel) mSel.onchange = () => { calMonthFlt = mSel.value; draw(); };
  if ($('#cal-search')) { $('#cal-search').value = calSearchQ; $('#cal-search').oninput = () => { calSearchQ = $('#cal-search').value; draw(); }; }
  if ($('#cal-reset')) $('#cal-reset').onclick = () => {
    calScope = 'all'; calCountryFlt = 'all'; calImpactSet.clear(); calMonthFlt = 'all'; calSearchQ = ''; calOnlyActual = false;
    buildCal();
  };
  draw();
}

const EX = {
  selic: { name: 'Selic', snap: 'selic_ad', kind: 'daily_rate' },
  cdi: { name: 'CDI', snap: 'cdi_ad', kind: 'daily_rate' },
  ipca: { name: 'IPCA', snap: 'ipca', kind: 'monthly_rate' },
  ipca15: { name: 'IPCA-15', snap: 'ipca15', kind: 'monthly_rate' },
  igpm: { name: 'IGP-M', snap: 'igpm', kind: 'monthly_rate' },
  ptax: { name: 'Dólar PTAX venda', snap: 'ptax', kind: 'daily_level' }
};
const exSel = ['ipca', 'selic']; let exPeriod = 3;
function buildExplore() {
  $('#ex-series').innerHTML = Object.entries(EX).map(([k, s]) => `<button type="button" class="chip ${exSel.includes(k) ? 'on' : ''}" data-k="${k}">${s.name}</button>`).join('');
  $('#ex-series').querySelectorAll('button').forEach(b => b.onclick = () => {
    const k = b.dataset.k, i = exSel.indexOf(k);
    if (i >= 0) { if (exSel.length > 1) exSel.splice(i, 1); } else { if (exSel.length >= 2) exSel.shift(); exSel.push(k); }
    buildExplore();
  });
  document.querySelectorAll('#ex-period .chip').forEach(b => { b.classList.toggle('on', +b.dataset.p === exPeriod); b.onclick = () => { exPeriod = +b.dataset.p; buildExplore(); }; });
  const cols = ['var(--chart-1)', 'var(--chart-2)'];
  const series = exSel.map((k, i) => {
    const isDaily = EX[k].kind !== 'monthly_rate', isRate = EX[k].kind !== 'daily_level';
    const rawFrom = new Date(today.getFullYear() - exPeriod, today.getMonth(), 1);
    const from = isDaily && exPeriod >= 10 ? minDailyDate() : rawFrom;
    let pts = brPts(EX[k].snap, from, isDaily);
    if (isRate) { let acc = 100; pts = pts.map(p => ({ t: p.t, v: (acc *= 1 + p.v / 100) })); }
    else if (pts.length) { const bp = pts.find(p => p.v !== 0); const b = bp ? bp.v : 1; pts = pts.map(p => ({ t: p.t, v: p.v / b * 100 })); }
    if (pts.length > 700) { const step = Math.ceil(pts.length / 700); pts = pts.filter((_, j) => j % step === 0 || j === pts.length - 1); }
    return { name: EX[k].name + (isRate ? ' (acumulado)' : ''), color: cols[i], pts, dash: i === 1 };
  });
  $('#ex-legend').innerHTML = series.map(s => `<span><span style="color:${s.color}">●</span> ${s.name} · <b class="num">${s.pts.length ? sgn(last(s.pts).v - 100, 1) + '%' : '—'}</b> no período</span>`).join('');
  lineChart($('#chart-ex'), series, { fmt: v => nf(v, 0), tipfmt: v => nf(v, 1), tipx: t => fmtDia(new Date(t)) });
}

const _SHARED_MACRO_CACHE = { br: { data: null, ts: 0, inflight: null }, us: { data: null, ts: 0, inflight: null } };
let _CARRY_RAF = 0;
function _scheduleBuildCarryTrade() {
  if (typeof buildCarryTrade !== 'function') return;
  if (_CARRY_RAF) return;
  _CARRY_RAF = requestAnimationFrame(() => {
    _CARRY_RAF = 0;
    try { buildCarryTrade(); } catch {}
  });
}
function _fetchSharedMacroSnap(kind, forceRefresh = false) {
  const slot = _SHARED_MACRO_CACHE[kind];
  const now = Date.now();
  const ttl = STATIC_MODE ? 300000 : 60000;
  if (!forceRefresh && slot.data && (now - slot.ts) < ttl) {
    return Promise.resolve(slot.data);
  }
  if (!forceRefresh && slot.inflight) return slot.inflight;
  const baseUrl = kind === 'us'
    ? (STATIC_MODE ? './data/macro_eua.json' : '/api/macro-eua')
    : (STATIC_MODE ? './data/macro.json' : '/api/macro');
  const bustBucket = forceRefresh ? now : Math.floor(now / ttl);
  const url = baseUrl + (STATIC_MODE ? ('?v=' + bustBucket) : ('?v=' + bustBucket));
  const opts = STATIC_MODE ? { cache: forceRefresh ? 'no-store' : 'default' } : { credentials: 'same-origin', cache: 'no-store' };
  const fetcher = (typeof apiFetch === 'function') ? apiFetch : fetch;
  const p = fetcher(url, opts).then(async r => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    slot.data = data;
    slot.ts = Date.now();
    if (kind === 'br') window.MACRO_SNAPSHOT = data;
    else window.MACRO_EUA_SNAPSHOT = data;
    return data;
  }).finally(() => {
    if (slot.inflight === p) slot.inflight = null;
  });
  slot.inflight = p;
  return p;
}

function reloadMacro(forceRefresh = false, triggerServerRefresh = false) {
  if (!CAN_MACRO_BR || !$('#sixty')) return Promise.resolve();
  if (!forceRefresh && BR_PROMISE) return BR_PROMISE;
  const run = (async () => {
    today = new Date();
    D.focusSelic = null;
    if (!BR_LOADED || forceRefresh) {
      $('#sixty').innerHTML = Array.from({ length: 5 }, () => '<div class="skeleton"></div>').join('');
    }
    const st = $('#status');
    try {
      if (forceRefresh && triggerServerRefresh && !STATIC_MODE && IS_ADMIN) {
        await apiFetch('/api/admin/refresh-macro', { method: 'POST' });
      }
      window.MACRO_SNAPSHOT = await _fetchSharedMacroSnap('br', forceRefresh);
      if (typeof MON_BR_SNAP !== 'undefined') MON_BR_SNAP = window.MACRO_SNAPSHOT;
      rebuildBRPointsCache();
      BR_LOADED = true;
      buildCal();
      loadMacroSeries();
      buildFocus();
      loadDI();
      buildTicker(); buildCards(); buildHero(); buildInflation(); buildJuros(); buildDI(); buildFX(); buildExplore(); _scheduleBuildCarryTrade();
      if (st) { st.hidden = true; st.innerHTML = ''; }
      const snapAt = window.MACRO_SNAPSHOT && window.MACRO_SNAPSHOT.updatedAt
        ? new Date(window.MACRO_SNAPSHOT.updatedAt).toLocaleString('pt-BR')
        : new Date().toLocaleString('pt-BR');
      $('#updated').innerHTML = `Snapshot Macro Brasil: ${snapAt} · <button type="button" class="btn-link" onclick="reloadMacro(true, true)">Recarregar</button>`;
    } catch {
      if (st) {
        st.hidden = false;
        st.innerHTML = `<div class="toast err" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;"><span>Não foi possível carregar os dados do Macro Brasil.</span><button type="button" class="btn sm" onclick="reloadMacro(true, false)">Tentar novamente</button></div>`;
      }
    }
  })();
  BR_PROMISE = run.finally(() => { if (BR_PROMISE === run) BR_PROMISE = null; });
  return BR_PROMISE;
}

/* ============ Macro EUA Engine ============ */
const US_SERIES = {};
function usPts(key, fromDate = null) {
  const raw = window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.series && window.MACRO_EUA_SNAPSHOT.series[key];
  if (!Array.isArray(raw) || !raw.length) return [];
  const pts = raw.map(p => ({ t: parseBR(p[0]), v: Number(p[1]) })).filter(p => !isNaN(p.v));
  return fromDate ? pts.filter(p => p.t >= fromDate) : pts;
}
function usFomcRangeText() {
  const fm = window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.fomc;
  if (!fm || fm.targetFrom == null || fm.targetTo == null) return '—';
  return `${pct(fm.targetFrom)}–${pct(fm.targetTo)}`;
}
function usCalEvents() {
  const cal = window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.calendar;
  return cal && Array.isArray(cal.events) ? cal.events : [];
}
function fmtQuarter(d) {
  const q = Math.floor(d.getMonth() / 3) + 1;
  return `T${q}/${String(d.getFullYear()).slice(2)}`;
}
function buildUSTicker() {
  const it = (n, v, ex = '') => `<span class="ticker-item"><span class="muted">${n}</span> <b>${v}</b> ${ex}</span>`;
  const chg = a => { const l = last(a), p = previous(a); if (!l || !p || !p.v) return ''; const c = (l.v / p.v - 1) * 100; return `<span class="${c > 0 ? 'up' : c < 0 ? 'down' : ''}">${sgn(c)}%</span>`; };
  const S = US_SERIES, items = [];
  if (S.core_pce_yoy.length) items.push(it('CORE PCE 12m', pct(last(S.core_pce_yoy).v)));
  if (S.pce_yoy.length) items.push(it('PCE 12m', pct(last(S.pce_yoy).v)));
  if (S.cpi_yoy.length) items.push(it('CPI 12m', pct(last(S.cpi_yoy).v)));
  if (S.ppi_yoy.length) items.push(it('PPI 12m', pct(last(S.ppi_yoy).v)));
  const rangeTxt = usFomcRangeText();
  if (rangeTxt !== '—') items.push(it('FED FUNDS', rangeTxt));
  if (S.effr.length) items.push(it('EFFR', pct(last(S.effr).v)));
  if (S.sofr.length) items.push(it('SOFR', pct(last(S.sofr).v)));
  if (S.us2y.length) items.push(it('TREASURY 2Y', pct(last(S.us2y).v)));
  if (S.us10y.length) items.push(it('TREASURY 10Y', pct(last(S.us10y).v)));
  if (S.tips10y.length) items.push(it('JURO REAL 10Y (TIPS)', pct(last(S.tips10y).v)));
  if (S.breakeven10y.length) items.push(it('BREAKEVEN 10Y', pct(last(S.breakeven10y).v)));
  if (S.payroll.length) items.push(it('PAYROLL', sgn(last(S.payroll).v, 0) + ' mil'));
  if (S.unrate.length) items.push(it('DESEMPREGO', pct(last(S.unrate).v, 1)));
  if (S.ahe_yoy.length) items.push(it('GANHO MÉDIO 12m', pct(last(S.ahe_yoy).v)));
  if (S.jolts.length) items.push(it('JOLTS', nf(last(S.jolts).v, 2) + ' mi'));
  if (S.initial_claims.length) {
    const lc = last(S.initial_claims), pc = previous(S.initial_claims);
    const dc = pc ? lc.v - pc.v : 0;
    const dHtml = pc ? `<span class="${dc > 0 ? 'down' : dc < 0 ? 'up' : ''}">${sgn(dc, 0)} mil</span>` : '';
    items.push(it('SEGURO-DESEMPREGO', nf(lc.v, 0) + ' mil', dHtml));
  }
  if (S.eia_crude_chg.length) {
    const lo = last(S.eia_crude_chg);
    items.push(it('PETRÓLEO EIA', sgn(lo.v, 2) + ' mi bbl'));
  }
  if (S.dxy.length) items.push(it('DXY', nf(last(S.dxy).v, 2), chg(S.dxy)));
  if (S.vix.length) items.push(it('VIX', nf(last(S.vix).v, 2), chg(S.vix)));
  items.push(it('META FED', '2,00%'));
  if (!items.length) { $('#us-ticker').innerHTML = '<span class="ticker-empty">Indicadores EUA indisponíveis.</span>'; return; }
  const h = items.join('');
  $('#us-ticker').innerHTML = `<div class="ticker-track">${h}</div><div class="ticker-track ticker-dup" aria-hidden="true">${h}</div>`;
}
function buildUSHero() {
  const S = US_SERIES;
  const cpce = last(S.core_pce_yoy), meta = 2.0, un = last(S.unrate), pay = last(S.payroll), clm = last(S.initial_claims), clm4 = last(S.initial_claims_ma4);
  const y2 = last(S.us2y), y10 = last(S.us10y), t10 = last(S.tips10y);
  if (cpce) {
    const dif = cpce.v - meta;
    $('#us-hero-title').textContent = dif > 1.0 ? 'Core PCE pressionado bem acima da meta do Fed'
      : dif > 0.05 ? 'Inflação nos EUA segue acima da meta de 2%'
      : dif < -0.05 ? 'Inflação nos EUA abaixo da meta do Fed'
      : 'Core PCE em linha com a meta de 2% do Fed';
    $('#us-hero-sub').textContent = `O núcleo do PCE em 12 meses está em ${pct(cpce.v)} (${fmtMes(cpce.t)}) e ${dif >= 0 ? 'supera a meta' : 'fica abaixo da meta'} de 2,00% em ${nf(Math.abs(dif))} p.p.`;
  } else {
    $('#us-hero-title').textContent = 'Painel macroeconômico dos Estados Unidos';
    $('#us-hero-sub').textContent = 'Inflação, juros oficiais do Fed, curva de Treasuries, atividade, fiscal e dólar global.';
  }
  const mo = [];
  if (cpce) mo.push(`<b>Core PCE em ${pct(cpce.v)} (12m).</b> Faixa meta atual do FOMC em ${esc(usFomcRangeText())}.`);
  if (un || pay || clm) {
    const parts = [];
    if (un) parts.push(`desemprego em ${pct(un.v, 1)} (${fmtMes(un.t)})`);
    if (pay) parts.push(`Payroll de ${sgn(pay.v, 0)} mil vagas (${fmtMes(pay.t)})`);
    if (clm) parts.push(`Pedidos Iniciais por Seguro-Desemprego em ${nf(clm.v, 0)} mil${clm4 ? ` (média 4 sem.: ${nf(clm4.v, 1)} mil)` : ''}`);
    mo.push(`<b>Mercado de trabalho:</b> ${parts.join(', ')}.`);
  }
  if (y2 && y10) {
    const sp = (y10.v - y2.v) * 100;
    const state = sp < 0 ? 'invertida' : 'positivamente inclinada';
    mo.push(`<b>Curva de Treasuries ${state}:</b> spread 2Y → 10Y em ${sgn(sp, 1)} bps${t10 ? ` e juro real 10Y (TIPS) em ${pct(t10.v)}` : ''}.`);
  }
  $('#us-moment').innerHTML = mo.length ? mo.map(x => `<li>${x}</li>`).join('') : '<li class="muted">Resumo indisponível.</li>';

  const evs = usCalEvents(), td = isoDate(today);
  const upc = evs.filter(c => !c.date || c.date >= td);
  const pool = upc.length ? upc : evs;
  const hi = pool.filter(c => c.impact !== 'baixo').slice(0, 4);
  const finalList = hi.length ? hi : pool.slice(0, 4);
  const tlbl = c => c.date && c.date !== td ? `${fmtDiaMes(parseISO(c.date))} ${c.time}` : c.time;
  $('#us-agenda-high').innerHTML = finalList.length
    ? finalList.map(c => `<li style="display:flex;gap:12px;"><span class="num muted" style="min-width:48px;white-space:nowrap;">${esc(tlbl(c))}</span><span>${esc(c.title)}</span></li>`).join('') + '<li class="muted" style="font-size:12px;">Horário de Brasília.</li>'
    : '<li class="muted">Sem eventos dos EUA nos próximos dias.</li>';
}
function buildUSKeyMonitor() {
  const S = US_SERIES;
  const oil = (window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.oil) || {};
  const bb = (window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.beigeBook) || {};
  const nth = (k, back = 0) => {
    const arr = S[k] || [];
    return arr.length > back ? arr[arr.length - 1 - back] : null;
  };
  const rCell = (mainHtml, subTxt, bold = false) => {
    if (!mainHtml) return '<td class="tl muted">—</td>';
    const body = bold ? `<b>${mainHtml}</b>` : mainHtml;
    const sub = subTxt ? `<div class="muted" style="font-size:11.5px;margin-top:1px;">${esc(subTxt)}</div>` : '';
    return `<td class="tl num">${body}${sub}</td>`;
  };
  const makeSeries3 = (fn) => [0, 1, 2].map(b => fn(b));

  const bbRecent = Array.isArray(bb.recentEditions) && bb.recentEditions.length
    ? bb.recentEditions
    : ((bb.schedule || []).filter(s => s.published).slice(-3).reverse().map(s => ({ edition: s.date, date: s.date, htmlUrl: s.htmlUrl, shortPt: '' })));

  const rows = [
    {
      name: 'PCE & Core PCE',
      href: '#us-inflacao',
      src: 'BEA NIPA',
      cols: makeSeries3(b => {
        const cp = nth('core_pce_yoy', b), p = nth('pce_yoy', b), cpm = nth('core_pce_mom', b);
        if (!cp) return [null, ''];
        return [
          `Core ${pct(cp.v)} · Cheio ${p ? pct(p.v) : '—'}`,
          `${fmtMes(cp.t)}${cpm ? ' · Core ' + sgn(cpm.v) + '% m/m' : ''}`
        ];
      })
    },
    {
      name: 'CPI & Core CPI',
      href: '#us-inflacao',
      src: 'BLS',
      cols: makeSeries3(b => {
        const c = nth('cpi_yoy', b), cc = nth('core_cpi_yoy', b), cm = nth('cpi_mom', b);
        if (!c) return [null, ''];
        return [
          `Cheio ${pct(c.v)} · Core ${cc ? pct(cc.v) : '—'}`,
          `${fmtMes(c.t)}${cm ? ' · Cheio ' + sgn(cm.v) + '% m/m' : ''}`
        ];
      })
    },
    {
      name: 'PPI (Inflação ao Produtor)',
      href: '#us-inflacao',
      src: 'BLS',
      cols: makeSeries3(b => {
        const py = nth('ppi_yoy', b), pm = nth('ppi_mom', b);
        if (!py) return [null, ''];
        return [
          `${pct(py.v)} (12m)`,
          `${fmtMes(py.t)}${pm ? ' · ' + sgn(pm.v) + '% m/m' : ''}`
        ];
      })
    },
    {
      name: 'JOLTS (Ofertas de Emprego)',
      href: '#us-atividade',
      src: 'BLS JOLTS',
      cols: makeSeries3(b => {
        const j = nth('jolts', b), jc = nth('jolts_chg', b);
        if (!j) return [null, ''];
        return [
          `${nf(j.v, 2)} mi vagas`,
          `${fmtMes(j.t)}${jc ? ' · ' + sgn(jc.v, 0) + ' mil' : ''}`
        ];
      })
    },
    {
      name: 'Pedidos Iniciais Seguro-Desemprego',
      href: '#us-atividade',
      src: 'U.S. DOL',
      cols: makeSeries3(b => {
        const ic = nth('initial_claims', b), ma4 = nth('initial_claims_ma4', b);
        if (!ic) return [null, ''];
        return [
          `${nf(ic.v, 0)} mil`,
          `${fmtDia(ic.t)}${b === 0 && ma4 ? ' · Média 4s: ' + nf(ma4.v, 1) + ' mil' : ''}`
        ];
      })
    },
    {
      name: 'Payroll Não-Agrícola',
      href: '#us-atividade',
      src: 'BLS',
      cols: makeSeries3(b => {
        const pay = nth('payroll', b);
        if (!pay) return [null, ''];
        return [`${sgn(pay.v, 0)} mil vagas`, fmtMes(pay.t)];
      })
    },
    {
      name: 'Taxa de Desemprego',
      href: '#us-atividade',
      src: 'BLS',
      cols: makeSeries3(b => {
        const un = nth('unrate', b);
        if (!un) return [null, ''];
        return [pct(un.v, 1), fmtMes(un.t)];
      })
    },
    {
      name: 'Ganho Médio por Hora (AHE)',
      href: '#us-atividade',
      src: 'BLS',
      cols: makeSeries3(b => {
        const ay = nth('ahe_yoy', b), am = nth('ahe_mom', b), au = nth('ahe_usd', b);
        if (!ay) return [null, ''];
        return [
          `${pct(ay.v)} (12m)`,
          `${fmtMes(ay.t)}${am ? ' · ' + sgn(am.v) + '% m/m' : ''}${au ? ' · US$ ' + nf(au.v, 2) + '/h' : ''}`
        ];
      })
    },
    {
      name: 'Estoque de Petróleo (EIA)',
      href: '#us-externo',
      src: 'EIA / DOE',
      cols: makeSeries3(b => {
        const op = nth('eia_crude_chg', b);
        if (!op) return [null, ''];
        const extra = b === 0 && oil.cushing != null ? ` · Cushing ${sgn(oil.cushing, 2)} mi` : '';
        return [`${sgn(op.v, 2)} mi barris`, `${fmtDia(op.t)}${extra}`];
      })
    },
    {
      name: 'Livro Bege (Beige Book)',
      href: '#us-beigebook',
      src: 'Federal Reserve',
      isHtml: true,
      cols: [0, 1, 2].map(b => {
        const ed = bbRecent[b];
        if (!ed) return [null, ''];
        const lbl = ed.htmlUrl
          ? `<a href="${esc(ed.htmlUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;text-underline-offset:2px;">${esc(ed.edition)} ↗</a>`
          : esc(ed.edition);
        return [lbl, `${ed.date}${ed.shortPt ? ' · ' + ed.shortPt : ''}`];
      })
    }
  ];

  const html = '<table class="t"><thead><tr><th class="tl">Indicador</th><th class="tl">Última leitura</th><th class="tl">Penúltima</th><th class="tl">Antepenúltima</th><th class="tl">Fonte</th></tr></thead><tbody>' +
    rows.map(r => {
      const cells = r.cols.map(([m, s], idx) => rCell(r.isHtml ? m : (m != null ? esc(m) : null), s, idx === 0)).join('');
      return `<tr><td class="tl"><a href="${r.href}" style="font-weight:650;color:var(--primary);text-decoration:underline;text-underline-offset:2px;">${esc(r.name)}</a></td>${cells}<td class="tl muted" style="font-size:12px;white-space:nowrap;">${esc(r.src)}</td></tr>`;
    }).join('') +
    '</tbody></table>';
  $('#us-key-monitor').innerHTML = html;
}

function buildUSCards() {
  const S = US_SERIES, cs = {};
  const rangeTxt = usFomcRangeText();
  if (S.core_pce_yoy.length) {
    const d = deltaPP(S.core_pce_yoy), l = last(S.core_pce_yoy), lm = last(S.core_pce_mom);
    cs.cpce12 = { title: 'Core PCE em 12 meses', value: nf(l.v), unit: '% em 12m', delta: d.delta, deltaText: `${lm ? sgn(lm.v) + '% m/m · ' : ''}${d.text || ''}`, pts: S.core_pce_yoy, fmtRange: v => nf(v) + '%', why: 'Métrica oficial de inflação perseguida pelo Federal Reserve (meta de 2,00%).', src: `BEA NIPA · ${fmtMes(l.t)}` };
  }
  if (S.pce_yoy.length) {
    const d = deltaPP(S.pce_yoy), l = last(S.pce_yoy), lm = last(S.pce_mom);
    cs.pce12 = { title: 'PCE em 12 meses (cheio)', value: nf(l.v), unit: '% em 12m', delta: d.delta, deltaText: `${lm ? sgn(lm.v) + '% m/m · ' : ''}${d.text || ''}`, pts: S.pce_yoy, fmtRange: v => nf(v) + '%', why: 'Índice amplo de preços de despesas de consumo pessoal (inclui alimentos e energia).', src: `BEA NIPA · ${fmtMes(l.t)}` };
  }
  if (S.cpi_yoy.length) {
    const d = deltaPP(S.cpi_yoy), l = last(S.cpi_yoy), lm = last(S.cpi_mom);
    cs.cpi12 = { title: 'CPI em 12 meses', value: nf(l.v), unit: '% em 12m', delta: d.delta, deltaText: `${lm ? sgn(lm.v) + '% m/m · ' : ''}${d.text || ''}`, pts: S.cpi_yoy, fmtRange: v => nf(v) + '%', why: 'Principal índice de inflação ao consumidor acompanhado pelo mercado (BLS).', src: `BLS · ${fmtMes(l.t)}` };
  }
  if (S.core_cpi_yoy.length) {
    const d = deltaPP(S.core_cpi_yoy), l = last(S.core_cpi_yoy), lm = last(S.core_cpi_mom);
    cs.ccpi12 = { title: 'Core CPI em 12 meses', value: nf(l.v), unit: '% em 12m', delta: d.delta, deltaText: `${lm ? sgn(lm.v) + '% m/m · ' : ''}${d.text || ''}`, pts: S.core_cpi_yoy, fmtRange: v => nf(v) + '%', why: 'Exclui alimentos e energia para capturar a inflação subjacente ao consumidor.', src: `BLS · ${fmtMes(l.t)}` };
  }
  if (S.ppi_yoy.length) {
    const d = deltaPP(S.ppi_yoy), l = last(S.ppi_yoy), lm = last(S.ppi_mom);
    cs.ppi12 = { title: 'PPI em 12 meses (Produtor)', value: nf(l.v), unit: '% em 12m', delta: d.delta, deltaText: `${lm ? sgn(lm.v) + '% m/m · ' : ''}${d.text || ''}`, pts: S.ppi_yoy, fmtRange: v => nf(v) + '%', why: 'Preços na porta da fábrica/atacado — antecede repasses de custos para o CPI e o PCE.', src: `BLS · ${fmtMes(l.t)}` };
  }
  if (S.fed_meta.length) {
    cs.fmeta = { title: 'Meta de inflação (FOMC)', value: '2,00', unit: '% a.a.', deltaText: 'Referência de longo prazo (PCE)', pts: S.fed_meta, fmtRange: v => nf(v) + '%', why: 'Âncora nominal do duplo mandato do Federal Reserve.', src: 'Federal Reserve · FOMC' };
  }
  if (S.effr.length) {
    const l = last(S.effr);
    cs.effr = { title: 'Fed Funds (EFFR)', value: nf(l.v), unit: '% a.a.', deltaText: rangeTxt !== '—' ? `Faixa FOMC: ${rangeTxt}` : `Atualizado em ${fmtDia(l.t)}`, pts: S.effr.filter((_, i, a) => i % 5 === 0 || i === a.length - 1), fmtRange: v => nf(v) + '%', why: 'Taxa básica efetiva do mercado interbancário de dólares — base global de custo de capital.', src: `NY Fed · ${fmtDia(l.t)}` };
  }
  if (S.sofr.length) {
    const l = last(S.sofr), p = previous(S.sofr);
    const diffBps = p ? (l.v - p.v) * 100 : 0;
    cs.sofr = { title: 'SOFR (Secured Overnight)', value: nf(l.v), unit: '% a.a.', delta: diffBps, deltaText: p ? `${sgn(diffBps, 1)} bps vs. ${fmtDia(p.t)}` : '', pts: S.sofr.filter((_, i, a) => i % 5 === 0 || i === a.length - 1), fmtRange: v => nf(v) + '%', why: 'Taxa compromissada lastreada em Treasuries; substituiu a LIBOR em contratos globais.', src: `NY Fed · ${fmtDia(l.t)}` };
  }
  if (S.initial_claims.length) {
    const c52 = S.initial_claims.slice(-52), l = last(c52), p = previous(c52), ma4 = last(S.initial_claims_ma4);
    const dif = p ? l.v - p.v : null;
    const parts = [];
    if (p) parts.push(`${sgn(dif, 0)} mil vs. ${fmtDiaMes(p.t)}`);
    if (ma4) parts.push(`Média 4s: ${nf(ma4.v, 1)} mil`);
    cs.claims = {
      title: 'EUA - Pedidos Iniciais por Seguro-Desemprego',
      value: nf(l.v, 0),
      unit: 'mil pedidos',
      delta: dif,
      deltaText: parts.join(' · '),
      pts: c52,
      fmtDate: fmtDiaMes,
      fmtRange: v => nf(v, 0) + 'k',
      why: 'Termômetro semanal de alta frequência das demissões nos EUA; antecede inflexões no Payroll e na taxa de desemprego.',
      src: `U.S. Dept. of Labor (ETA) · ${fmtDia(l.t)}`
    };
  }
  if (S.payroll.length) {
    const l = last(S.payroll), p = previous(S.payroll);
    const dif = p ? l.v - p.v : null;
    cs.payroll = { title: 'Payroll não-agrícola', value: sgn(l.v, 0), unit: 'mil vagas', delta: dif, deltaText: p ? `${sgn(dif, 0)} mil vs. ${fmtMes(p.t)}` : '', pts: S.payroll, fmtRange: v => nf(v, 0) + 'k', why: 'Principal termômetro mensal da criação de empregos e ritmo salarial nos EUA.', src: `BLS · ${fmtMes(l.t)}` };
  }
  if (S.unrate.length) {
    const d = deltaPP(S.unrate), l = last(S.unrate);
    cs.unrate = { title: 'Taxa de desemprego', value: nf(l.v, 1), unit: '%', delta: d.delta, deltaText: d.text, pts: S.unrate, fmtRange: v => nf(v, 1) + '%', why: 'Segundo pilar do duplo mandato do Fed (máximo emprego).', src: `BLS · ${fmtMes(l.t)}` };
  }
  if (S.ahe_yoy.length) {
    const d = deltaPP(S.ahe_yoy), l = last(S.ahe_yoy), lm = last(S.ahe_mom), lu = last(S.ahe_usd);
    const parts = [];
    if (lm) parts.push(`${sgn(lm.v, 2)}% m/m`);
    if (lu) parts.push(`US$ ${nf(lu.v, 2)}/h`);
    cs.ahe = { title: 'Ganho médio por hora (AHE)', value: nf(l.v, 2), unit: '% em 12m', delta: d.delta, deltaText: parts.join(' · ') || d.text, pts: S.ahe_yoy, fmtRange: v => nf(v, 2) + '%', why: 'Mede a inflação salarial nos EUA — determinante para a persistência da inflação de serviços.', src: `BLS · ${fmtMes(l.t)}` };
  }
  if (S.jolts.length) {
    const l = last(S.jolts), chg = last(S.jolts_chg);
    cs.jolts = { title: 'Ofertas de emprego (JOLTS)', value: nf(l.v, 2), unit: 'mi vagas', delta: chg ? chg.v : null, deltaText: chg ? `${sgn(chg.v, 0)} mil vagas vs. mês ant.` : '', pts: S.jolts, fmtRange: v => nf(v, 2) + ' mi', why: 'Mede a demanda por mão de obra (vagas em aberto); muito acompanhado pelo Fed para calibrar aperto do mercado de trabalho.', src: `BLS JOLTS · ${fmtMes(l.t)}` };
  }
  if (S.gdp_qoq.length) {
    const l = last(S.gdp_qoq), p = previous(S.gdp_qoq);
    const dif = p ? l.v - p.v : null;
    cs.gdp = { title: 'PIB real trimestral (SAAR)', value: sgn(l.v, 1), unit: '% t/t anual.', delta: dif, deltaText: p ? `${sgn(dif, 1)} p.p. vs. ${fmtQuarter(p.t)}` : '', pts: S.gdp_qoq, fmtDate: fmtQuarter, fmtRange: v => nf(v, 1) + '%', why: 'Mede o crescimento real anualizado da maior economia do mundo.', src: `BEA NIPA · ${fmtQuarter(l.t)}` };
  }
  if (S.pce_real_idx.length) {
    const l = last(S.pce_real_idx), pm = last(S.pce_real_mom);
    cs.cons = { title: 'Consumo pessoal real (PCE)', value: nf(l.v, 2), unit: 'índice', delta: pm ? pm.v : null, deltaText: pm ? `${sgn(pm.v, 2)}% m/m em ${fmtMes(pm.t)}` : '', pts: S.pce_real_idx, why: 'O consumo das famílias responde por cerca de dois terços do PIB dos EUA.', src: `BEA NIPA · ${fmtMes(l.t)}` };
  }
  if (S.debt_gdp.length) {
    const d = deltaPP(S.debt_gdp), l = last(S.debt_gdp), lt = last(S.debt_tri);
    cs.debt = { title: 'Dívida pública federal / PIB', value: nf(l.v, 1), unit: '% do PIB', delta: d.delta, deltaText: lt ? `Estoque: US$ ${nf(lt.v, 2)} tri (${d.text || fmtMes(l.t)})` : d.text, pts: S.debt_gdp, fmtRange: v => nf(v, 1) + '%', why: 'Pressiona a emissão líquida de Treasuries e o prêmio de prazo longo.', src: `U.S. Treasury / BEA · ${fmtMes(l.t)}` };
  }
  if (S.fiscal_bal_12m_gdp.length) {
    const d = deltaPP(S.fiscal_bal_12m_gdp), l = last(S.fiscal_bal_12m_gdp), lt = last(S.fiscal_bal_12m_tri);
    cs.fbal = { title: 'Resultado fiscal 12m / PIB', value: sgn(l.v, 2), unit: '% do PIB', delta: d.delta, deltaText: lt ? `Saldo 12m: US$ ${sgn(lt.v, 2)} tri` : d.text, pts: S.fiscal_bal_12m_gdp, fmtRange: v => nf(v, 1) + '%', why: 'Convenção padrão: negativo indica déficit federal e positivo indica superávit.', src: `U.S. Treasury MTS · ${fmtMes(l.t)}` };
  }
  if (S.dxy.length) {
    const d3 = S.dxy.slice(-66), l = last(d3), p = previous(d3);
    const ch = p && p.v ? (l.v / p.v - 1) * 100 : 0;
    cs.dxy = { title: 'Índice Dólar (DXY)', value: nf(l.v, 2), unit: 'pontos', delta: ch, deltaText: p ? `${sgn(ch, 2)}% vs. ${fmtDia(p.t)}` : '', pts: d3, fmtDate: fmtDiaMes, fmtRange: v => nf(v, 1), why: 'Mede o dólar contra cesta de moedas fortes (EUR, JPY, GBP, CAD, SEK, CHF).', src: `Investing.com / TradingView · ${fmtDia(l.t)}` };
  }
  const errC = '<article class="card muted" style="font-size:13px;">Dados indisponíveis no momento.</article>';
  const put = (id, ks) => { $(id).innerHTML = ks.map(k => cs[k] ? cardHTML(cs[k]) : errC).join(''); };
  put('#us-sixty', ['cpce12', 'effr', 'payroll', 'claims', 'debt', 'dxy']);
  put('#us-infl-cards', ['cpce12', 'pce12', 'cpi12', 'ccpi12', 'ppi12', 'fmeta']);
  put('#us-juros-cards', ['effr', 'sofr']);
  put('#us-ativ-cards', ['claims', 'payroll', 'unrate', 'ahe', 'jolts', 'gdp', 'cons']);
  put('#us-fisc-cards', ['debt', 'fbal']);
}
function buildUSClaims() {
  const c = US_SERIES.initial_claims || [], m4 = US_SERIES.initial_claims_ma4 || [];
  const l = last(c), p = previous(c), lm4 = last(m4);
  if (l) {
    const dif = p ? `${sgn(l.v - p.v, 0)} mil frente à semana anterior (${fmtDia(p.t)})` : '';
    const maTxt = lm4 ? ` · Média móvel 4 semanas: ${nf(lm4.v, 1)} mil` : '';
    $('#us-claims-headline').textContent = `Última divulgação (${fmtDia(l.t)}): ${nf(l.v, 0)} mil pedidos${dif ? ' (' + dif + ')' : ''}${maTxt}.`;
  } else {
    $('#us-claims-headline').textContent = 'Série semanal de pedidos iniciais por seguro-desemprego nos EUA (U.S. Dept. of Labor).';
  }
  lineChart($('#us-chart-claims'), [
    { name: 'Pedidos Iniciais (mil)', color: 'var(--chart-1)', pts: c },
    { name: 'Média 4 semanas (mil)', color: 'var(--chart-2)', pts: m4, dash: true }
  ], { fmt: v => nf(v, 0) + 'k', tipfmt: v => nf(v, 1) + ' mil', h: 245, tipx: t => fmtDia(new Date(t)), retry: 'us' });

  const ahe = US_SERIES.ahe_yoy || [], un = US_SERIES.unrate || [];
  const la = last(ahe), lu = last(US_SERIES.ahe_usd || []), lun = last(un);
  $('#us-wage-headline').textContent = la
    ? `Ganho médio em ${pct(la.v)} (12m · ${fmtMes(la.t)})${lu ? ` · US$ ${nf(lu.v, 2)}/hora` : ''}${lun ? ` · Desemprego: ${pct(lun.v, 1)}` : ''}.`
    : 'Evolução comparada de ganho médio por hora (12m) e taxa de desemprego.';
  lineChart($('#us-chart-wage'), [
    { name: 'Ganho Médio 12m (%)', color: 'var(--chart-1)', pts: ahe },
    { name: 'Taxa de Desemprego (%)', color: 'var(--chart-2)', pts: un, dash: true }
  ], { fmt: v => nf(v, 1) + '%', tipfmt: v => pct(v, 2), h: 245, tipx: t => fmtMesAno(new Date(t)), retry: 'us' });
}
function buildUSBeigeBook() {
  const bb = window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.beigeBook;
  const badge = $('#us-bb-badge'), sub = $('#us-bb-sub'), links = $('#us-bb-links'), cards = $('#us-bb-cards'), full = $('#us-bb-full'), sched = $('#us-bb-schedule');
  if (!bb || !bb.releaseDate) {
    badge.textContent = 'indisponível'; badge.className = 'badge';
    cards.innerHTML = '<article class="card muted" style="font-size:13px;">Livro Bege indisponível no momento.</article>';
    links.innerHTML = ''; full.innerHTML = ''; sched.innerHTML = '';
    return;
  }
  badge.textContent = `${bb.edition || 'Fed'} · ${bb.releaseDate}`;
  badge.className = 'badge live';
  sub.textContent = `Edição oficial ${bb.editionRaw || bb.edition} publicada em ${bb.releaseDate} pelo Federal Reserve.${bb.nextRelease ? ' Próxima divulgação: ' + bb.nextRelease + '.' : ''}`;
  links.innerHTML =
    (bb.htmlUrl ? `<a class="btn sm primary" href="${esc(bb.htmlUrl)}" target="_blank" rel="noopener noreferrer">Relatório oficial (HTML) ↗</a>` : '') +
    (bb.pdfUrl ? `<a class="btn sm" href="${esc(bb.pdfUrl)}" target="_blank" rel="noopener noreferrer">PDF oficial (Fed) ↗</a>` : '');
  const pt = bb.summaryPt || {};
  cards.innerHTML = [
    ['Atividade Econômica (12 Distritos)', pt.activity || '—', 'var(--primary)'],
    ['Mercado de Trabalho & Salários', pt.labor || '—', '#0f766e'],
    ['Preços & Pressões de Custos', pt.prices || '—', 'var(--warning)']
  ].map(([t, body, col]) => `<article class="card" style="border-top:3px solid ${col};"><h3 class="card-h3" style="margin-bottom:8px;">${esc(t)}</h3><p style="margin:0;font-size:13px;line-height:1.5;">${esc(body)}</p></article>`).join('');
  const en = bb.nationalSummaryEn || {};
  full.innerHTML =
    (en.activity ? `<div><b>Overall Economic Activity:</b><p class="muted" style="margin:4px 0 0;">${esc(en.activity)}</p></div>` : '') +
    (en.labor ? `<div><b>Labor Markets:</b><p class="muted" style="margin:4px 0 0;">${esc(en.labor)}</p></div>` : '') +
    (en.prices ? `<div><b>Prices:</b><p class="muted" style="margin:4px 0 0;">${esc(en.prices)}</p></div>` : '');
  const sc = Array.isArray(bb.schedule) ? bb.schedule : [];
  sched.innerHTML = sc.length
    ? '<span class="muted" style="font-weight:600;">Edições do ano:</span>' + sc.map(s =>
        s.published && s.htmlUrl
          ? `<a class="chip" href="${esc(s.htmlUrl)}" target="_blank" rel="noopener noreferrer">${esc(s.date)}</a>`
          : `<span class="badge">${esc(s.date)}</span>`
      ).join('')
    : '';
}
function buildUSInflation() {
  const S = {
    core_pce_mom: { name: 'Core PCE mensal', color: 'var(--chart-1)', pts: US_SERIES.core_pce_mom },
    pce_mom: { name: 'PCE mensal', color: 'var(--chart-5)', pts: US_SERIES.pce_mom },
    cpi_mom: { name: 'CPI mensal', color: 'var(--chart-2)', pts: US_SERIES.cpi_mom },
    core_cpi_mom: { name: 'Core CPI mensal', color: 'var(--chart-3)', pts: US_SERIES.core_cpi_mom },
    ppi_mom: { name: 'PPI mensal', color: 'var(--chart-4)', pts: US_SERIES.ppi_mom }
  };
  const on = new Set(['core_pce_mom', 'cpi_mom', 'ppi_mom']);
  const render = () => {
    $('#us-infl-chips').innerHTML = Object.entries(S).map(([k, s]) => `<button type="button" class="chip ${on.has(k) ? 'on' : ''}" data-k="${k}">${s.name}</button>`).join('');
    $('#us-infl-chips').querySelectorAll('button').forEach(b => b.onclick = () => { on.has(b.dataset.k) ? (on.size > 1 && on.delete(b.dataset.k)) : on.add(b.dataset.k); render(); });
    lineChart($('#us-chart-infl'), [...on].map(k => S[k]), { fmt: v => nf(v) + '%', zero: true, tipx: t => fmtMesAno(new Date(t)), retry: 'us' });
    const a = last(US_SERIES.core_pce_mom), p = previous(US_SERIES.core_pce_mom);
    $('#us-infl-headline').textContent = a && p
      ? `Core PCE ${a.v < p.v ? 'desacelerou' : a.v > p.v ? 'acelerou' : 'manteve-se'} de ${pct(p.v)} para ${pct(a.v)} em ${fmtMes(a.t)} (${sgn(a.v - p.v)} p.p.)`
      : 'Inflação mensal nos EUA';
  };
  render();
}
function buildUSJuros() {
  const sample = a => a.filter((_, i, arr) => i % 3 === 0 || i === arr.length - 1);
  lineChart($('#us-chart-juros'), [
    { name: 'EFFR (% a.a.)', color: 'var(--chart-1)', pts: sample(US_SERIES.effr) },
    { name: 'SOFR (% a.a.)', color: 'var(--chart-2)', pts: sample(US_SERIES.sofr), dash: true },
    { name: 'Treasury 10Y (% a.a.)', color: 'var(--chart-3)', pts: sample(US_SERIES.us10y) }
  ], { fmt: v => nf(v) + '%', retry: 'us' });
}
function buildUSExpectations() {
  const exp = window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.expectations;
  const rows = exp && Array.isArray(exp.rows) ? exp.rows : [];
  if (!rows.length) {
    $('#us-expect').innerHTML = '<p class="muted" style="padding:12px;">Dados de expectativas TIPS/Breakeven indisponíveis.</p>';
    $('#us-expect-src').textContent = '';
    return;
  }
  const fm = (v, unit) => v == null ? '—' : unit === 'bps' ? sgn(v, 1) + ' bps' : pct(v, 2);
  const body = rows.map(r => `<tr>
    <td class="tl">${esc(r.label)}</td>
    <td><b>${fm(r.now, r.unit)}</b></td>
    <td>${fm(r.w1, r.unit)}</td>
    <td>${fm(r.w4, r.unit)}</td>
    <td>${fm(r.y1, r.unit)}</td>
  </tr>`).join('');
  $('#us-expect').innerHTML = `<table class="t"><thead><tr><th class="tl">Indicador de mercado</th><th>Agora</th><th>1 semana</th><th>4 semanas</th><th>1 ano</th></tr></thead><tbody>${body}</tbody></table>`;
  $('#us-expect-src').textContent = `Referência: ${fmtISOBr(exp.asOf)} · Fonte: U.S. Department of the Treasury (Curvas Nominal e Real TIPS)`;
}
let tsyView = 'atual';
function buildUSTreasury() {
  const tsy = window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.treasury;
  const rows = tsy && Array.isArray(tsy.vertices) ? tsy.vertices : [];
  const badge = $('#us-tsy-badge'), sub = $('#us-tsy-sub');
  if (rows.length) { badge.textContent = 'Treasury · oficial'; badge.className = 'badge live'; }
  else { badge.textContent = 'indisponível'; badge.className = 'badge'; }
  sub.textContent = `Taxas constantes por maturidade (1M a 30Y), forward implícito e variação frente ao fechamento anterior.${tsy && tsy.asOf ? ' Referência: ' + fmtISOBr(tsy.asOf) + '.' : ''}`;
  if (!rows.length) {
    $('#us-tsy-kpis').innerHTML = ''; $('#us-tsy-table').innerHTML = '';
    lineChart($('#us-chart-tsy'), [{ name: 'Treasury', color: 'var(--chart-1)', pts: [] }], { retry: 'us' });
    return;
  }
  const byLbl = Object.fromEntries(rows.map(r => [r[0], r[2]]));
  const effr = last(US_SERIES.effr), t10 = last(US_SERIES.tips10y), be10 = last(US_SERIES.breakeven10y);
  const sp210 = (byLbl['10Y'] != null && byLbl['2Y'] != null) ? (byLbl['10Y'] - byLbl['2Y']) * 100 : null;
  const sp3m10 = (byLbl['10Y'] != null && byLbl['3M'] != null) ? (byLbl['10Y'] - byLbl['3M']) * 100 : null;
  const kp = (l, v) => `<div class="mini-kpi"><div class="l">${l}</div><div class="v num">${v}</div></div>`;
  $('#us-tsy-kpis').innerHTML =
    kp('Faixa Fed Funds', usFomcRangeText()) +
    kp('EFFR', effr ? pct(effr.v) : '—') +
    kp('Treasury 2Y', byLbl['2Y'] != null ? pct(byLbl['2Y'], 3) : '—') +
    kp('Treasury 10Y', byLbl['10Y'] != null ? pct(byLbl['10Y'], 3) : '—') +
    kp('Spread 2Y → 10Y', sp210 != null ? sgn(sp210, 1) + ' bps' : '—') +
    kp('Spread 3M → 10Y', sp3m10 != null ? sgn(sp3m10, 1) + ' bps' : '—') +
    kp('Juro real 10Y (TIPS)', t10 ? pct(t10.v) : '—') +
    kp('Inflação implícita 10Y', be10 ? pct(be10.v) : '—');
  const draw = () => {
    const idx = { atual: 2, fwd: 3, chg: 4 }[tsyView];
    const names = { atual: 'Taxa atual', fwd: 'Forward', chg: 'Δ D-1 (bps)' };
    lineChart($('#us-chart-tsy'), [{ name: names[tsyView], color: 'var(--chart-1)', pts: rows.map((r, i) => ({ t: i, v: r[idx] })) }], {
      fmt: v => tsyView === 'chg' ? nf(v, 1) : nf(v, 2) + '%',
      tipfmt: v => tsyView === 'chg' ? sgn(v, 1) + ' bps' : pct(v, 3),
      xfmt: t => (rows[Math.round(t)] || [''])[0],
      tipx: t => {
        const r = rows[Math.round(t)];
        return r ? `Vértice ${r[0]}${tsy && tsy.asOf ? ' · Ref. ' + fmtISOBr(tsy.asOf) : ''}` : '';
      },
      zero: tsyView === 'chg',
      retry: 'us'
    });
  };
  document.querySelectorAll('[data-tsy]').forEach(b => {
    b.classList.toggle('on', b.dataset.tsy === tsyView);
    b.onclick = () => { tsyView = b.dataset.tsy; document.querySelectorAll('[data-tsy]').forEach(x => x.classList.toggle('on', x === b)); draw(); };
  });
  draw();
  $('#us-tsy-table').innerHTML = '<table class="t"><thead><tr><th class="tl">Vértice</th><th>DU aprox.</th><th>Atual</th><th>Forward</th><th>Δ D-1</th></tr></thead><tbody>' +
    rows.map(r => `<tr><td class="tl">${esc(r[0])}</td><td>${Number(r[1]).toLocaleString('pt-BR')}</td><td>${nf(r[2], 3)}%</td><td>${nf(r[3], 3)}%</td><td class="${r[4] > 0 ? 'up' : r[4] < 0 ? 'down' : ''}">${sgn(r[4], 1)} bps</td></tr>`).join('') + '</tbody></table>';
}
function buildUSOil() {
  const pts = US_SERIES.eia_crude_chg || [], m4 = US_SERIES.eia_crude_ma4 || [];
  const oil = (window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.oil) || {};
  if (!pts.length) {
    $('#us-oil-val').textContent = '—'; $('#us-oil-stats').innerHTML = '';
    $('#us-oil-note').textContent = 'Dados semanais da EIA indisponíveis no momento.';
    lineChart($('#us-chart-oil'), [{ name: 'EIA Estoque Petróleo', color: 'var(--chart-1)', pts: [] }], { retry: 'us' });
    return;
  }
  const l = last(pts), p = previous(pts), lm4 = last(m4);
  const cls = l.v > 0 ? 'down' : l.v < 0 ? 'up' : '';
  $('#us-oil-val').innerHTML = `${sgn(l.v, 2)} <span style="font-size:15px;font-weight:600;" class="muted">mi barris</span> <span class="${cls}" style="font-size:13px;">(${fmtDia(l.t)})</span>`;
  const st = (n, v) => `<div><div class="muted" style="font-size:11.5px;">${n}</div><div class="num" style="font-weight:600;font-size:13px;">${v}</div></div>`;
  $('#us-oil-stats').innerHTML =
    st('Anterior', p ? sgn(p.v, 2) + ' mi' : (oil.prev != null ? sgn(oil.prev, 2) + ' mi' : '—')) +
    st('Consenso', oil.forecast != null ? sgn(oil.forecast, 2) + ' mi' : '—') +
    st('Média 4 sem.', lm4 ? sgn(lm4.v, 2) + ' mi' : '—') +
    st('Cushing (EIA)', oil.cushing != null ? sgn(oil.cushing, 2) + ' mi' : '—') +
    st('Prévia API', oil.api != null ? sgn(oil.api, 2) + ' mi' : '—');
  $('#us-oil-note').textContent = 'Leitura semanal às quartas-feiras (EIA/DOE): acúmulo positivo (+) indica alta de estoques (pressão baixista no petróleo/inflação); queda (-) indica retirada de estoques (aperto de oferta).';
  lineChart($('#us-chart-oil'), [
    { name: 'Variação semanal EIA (mi bbl)', color: 'var(--chart-1)', pts },
    { name: 'Média 4 semanas (mi bbl)', color: 'var(--chart-2)', pts: m4, dash: true }
  ], { fmt: v => sgn(v, 1) + 'M', tipfmt: v => sgn(v, 2) + ' mi barris', zero: true, h: 235, tipx: t => fmtDia(new Date(t)), retry: 'us' });
}
function buildUSFX() {
  const renderPair = (pts, valSel, statsSel, chartSel, label, color) => {
    if (pts.length < 2) {
      $(valSel).textContent = '—'; $(statsSel).innerHTML = '';
      lineChart($(chartSel), [{ name: label, color, pts: [] }], { retry: 'us' });
      return;
    }
    const l = last(pts), p = previous(pts), vs = pts.map(x => x.v);
    const ch = p.v ? (l.v / p.v - 1) * 100 : 0;
    $(valSel).innerHTML = `${nf(l.v, 2)} <span class="${ch >= 0 ? 'up' : 'down'}" style="font-size:13.5px;">${sgn(ch, 2)}%</span>`;
    const st = (n, v) => `<div><div class="muted" style="font-size:11.5px;">${n}</div><div class="num" style="font-weight:600;font-size:13px;">${nf(v, 2)}</div></div>`;
    $(statsSel).innerHTML = st('Mín', Math.min(...vs)) + st('Máx', Math.max(...vs)) + st('Média', vs.reduce((a, b) => a + b, 0) / vs.length);
    lineChart($(chartSel), [{ name: label, color, pts }], { fmt: v => nf(v, 1), tipfmt: v => nf(v, 2), h: 225, xfmt: t => fmtDiaMes(new Date(t)), retry: 'us' });
  };
  const m3 = monthsAgo(3);
  renderPair(US_SERIES.dxy.filter(p => p.t >= m3), '#us-fx-val', '#us-fx-stats', '#us-chart-fx', 'DXY', 'var(--chart-1)');
  renderPair(US_SERIES.vix.filter(p => p.t >= m3), '#us-vix-val', '#us-vix-stats', '#us-chart-vix', 'VIX', 'var(--chart-2)');
}
let usCalFilter = 'all', usCalScope = null;
let usCalImpactSet = new Set(), usCalMonthFlt = 'all', usCalSearchQ = '', usCalOnlyActual = false;
function buildUSCal() {
  const events = usCalEvents(), td = isoDate(today);
  const badge = $('#us-cal-badge');
  badge.textContent = events.length ? `agenda real \u00b7 ${events.length}` : 'sem eventos';
  badge.className = events.length ? 'badge live' : 'badge';
  if (usCalScope === null) usCalScope = 'all';

  const mSel = $('#us-cal-month');
  if (mSel) {
    const months = [...new Set(events.map(e => (e.date || '').slice(0, 7)).filter(Boolean))].sort().reverse();
    mSel.innerHTML = '<option value="all">Todos os meses</option>' + months.map(ym => `<option value="${ym}">${_calMonthLabel(ym)}</option>`).join('');
    mSel.value = months.includes(usCalMonthFlt) ? usCalMonthFlt : 'all';
    if (mSel.value !== usCalMonthFlt) usCalMonthFlt = 'all';
  }

  const draw = () => {
    const scoped = _calFilterByScope(events, usCalScope, td);
    const q = (usCalSearchQ || '').trim().toLowerCase();
    const rows = scoped.filter(c => {
      if (usCalImpactSet.size > 0 && !usCalImpactSet.has(c.impact)) return false;
      if (usCalMonthFlt !== 'all' && !(c.date || '').startsWith(usCalMonthFlt)) return false;
      if (usCalOnlyActual && !_calFilled(c.actual)) return false;
      if (q && !(String(c.title || '').toLowerCase().includes(q))) return false;
      return true;
    }).slice();

    if (usCalScope === 'week' || usCalScope === 'today') {
      rows.sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || ''));
    } else {
      rows.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || ''));
    }

    const cntEl = $('#us-cal-count');
    if (cntEl) cntEl.textContent = `Exibindo ${rows.length.toLocaleString('pt-BR')} de ${events.length.toLocaleString('pt-BR')} eventos`;

    if (!rows.length) {
      $('#us-cal').innerHTML = '<p class="muted" style="padding:22px;text-align:center;font-size:13px;">Nenhuma divulga\u00e7\u00e3o dos EUA encontrada para estes filtros.</p>';
    } else {
      const head = `<tr><th>Data</th><th>Hor\u00e1rio</th><th class="tl">Indicador</th><th class="tl">Impacto</th><th>Anterior</th><th>Proje\u00e7\u00e3o</th><th>Realizado</th></tr>`;
      const body = rows.map(c => {
        const imp = IMP[c.impact] || IMP.baixo;
        const rCls = c.date === td ? 'cal-row-today' : (c.date && c.date < td ? 'cal-row-past' : '');
        const actTxt = _calFilled(c.actual) ? `<b>${esc(c.actual)}</b>` : '\u2014';
        return `<tr class="${rCls}"><td class="num" style="white-space:nowrap;">${_calFmtDateShort(c.date)}</td><td class="num" style="white-space:nowrap;">${esc(c.time || '\u2014')}</td><td class="tl">${esc(c.title || '\u2014')}</td><td class="tl" style="white-space:nowrap;"><span style="color:${imp[1]}">\u25cf</span> ${imp[0]}</td><td class="num">${esc(_calFilled(c.prev) ? c.prev : '\u2014')}</td><td class="num">${esc(_calFilled(c.forecast) ? c.forecast : '\u2014')}</td><td class="num">${actTxt}</td></tr>`;
      }).join('');
      $('#us-cal').innerHTML = `<table class="t"><thead>${head}</thead><tbody>${body}</tbody></table>`;
    }

    const n = rows.length, denom = n || 1;
    const cnt = k => rows.filter(c => c.impact === k).length;
    const bar = (l, c, col) => `<div style="margin-bottom:8px;"><div class="row-between" style="font-size:13px;"><span style="color:${col}">\u25cf ${l}</span><span class="num">${c} (${Math.round(c / denom * 100)}%)</span></div><div class="bar"><i style="width:${Math.round(c / denom * 100)}%;background:${col}"></i></div></div>`;
    $('#us-cal-radar').innerHTML =
      `<div class="card"><h4 style="margin:0 0 8px;font-size:14px;">Radar da agenda EUA</h4><div class="num" style="font-size:28px;font-weight:800;">${n.toLocaleString('pt-BR')}</div><p class="muted" style="margin:4px 0 0;font-size:13px;">divulga\u00e7\u00f5es ${_calScopeLabel(usCalScope)}</p></div>` +
      `<div class="card"><h4 style="margin:0 0 8px;font-size:14px;">Distribui\u00e7\u00e3o por impacto</h4>${bar('Alto', cnt('alto'), IMP.alto[1])}${bar('M\u00e9dio', cnt('medio'), IMP.medio[1])}${bar('Baixo', cnt('baixo'), IMP.baixo[1])}</div>`;
  };

  document.querySelectorAll('#us-cal-scope .chip').forEach(b => { b.classList.toggle('on', b.dataset.s === usCalScope); b.onclick = () => { usCalScope = b.dataset.s; document.querySelectorAll('#us-cal-scope .chip').forEach(x => x.classList.toggle('on', x === b)); draw(); }; });
  const _syncUsCalImp = () => {
    document.querySelectorAll('#us-cal-impact .chip').forEach(x => {
      const iv = x.dataset.i;
      x.classList.toggle('on', iv === 'all' ? usCalImpactSet.size === 0 : usCalImpactSet.has(iv));
    });
  };
  _syncUsCalImp();
  document.querySelectorAll('#us-cal-impact .chip').forEach(b => {
    b.onclick = () => {
      const iv = b.dataset.i;
      if (iv === 'all') { usCalImpactSet.clear(); }
      else {
        if (usCalImpactSet.has(iv)) usCalImpactSet.delete(iv);
        else usCalImpactSet.add(iv);
        if (usCalImpactSet.size === 3) usCalImpactSet.clear();
      }
      _syncUsCalImp();
      draw();
    };
  });
  if ($('#us-cal-only-actual')) { $('#us-cal-only-actual').classList.toggle('on', usCalOnlyActual); $('#us-cal-only-actual').onclick = () => { usCalOnlyActual = !usCalOnlyActual; $('#us-cal-only-actual').classList.toggle('on', usCalOnlyActual); draw(); }; }
  if (mSel) mSel.onchange = () => { usCalMonthFlt = mSel.value; draw(); };
  if ($('#us-cal-search')) { $('#us-cal-search').value = usCalSearchQ; $('#us-cal-search').oninput = () => { usCalSearchQ = $('#us-cal-search').value; draw(); }; }
  if ($('#us-cal-reset')) $('#us-cal-reset').onclick = () => {
    usCalScope = 'all'; usCalImpactSet.clear(); usCalMonthFlt = 'all'; usCalSearchQ = ''; usCalOnlyActual = false;
    buildUSCal();
  };
  draw();
}
const US_EX = {
  effr_ad: { name: 'Fed Funds (EFFR)', kind: 'rate' },
  sofr_ad: { name: 'SOFR', kind: 'rate' },
  core_pce_mom: { name: 'Core PCE', kind: 'rate' },
  cpi_mom: { name: 'CPI EUA', kind: 'rate' },
  sp500: { name: 'S&P 500', kind: 'level' },
  dxy: { name: 'Índice Dólar (DXY)', kind: 'level' }
};
const usExSel = ['cpi_mom', 'effr_ad']; let usExPeriod = 3;
function buildUSExplore() {
  $('#us-ex-series').innerHTML = Object.entries(US_EX).map(([k, s]) => `<button type="button" class="chip ${usExSel.includes(k) ? 'on' : ''}" data-k="${k}">${s.name}</button>`).join('');
  $('#us-ex-series').querySelectorAll('button').forEach(b => b.onclick = () => {
    const k = b.dataset.k, i = usExSel.indexOf(k);
    if (i >= 0) { if (usExSel.length > 1) usExSel.splice(i, 1); } else { if (usExSel.length >= 2) usExSel.shift(); usExSel.push(k); }
    buildUSExplore();
  });
  document.querySelectorAll('#us-ex-period .chip').forEach(b => { b.classList.toggle('on', +b.dataset.p === usExPeriod); b.onclick = () => { usExPeriod = +b.dataset.p; buildUSExplore(); }; });
  const cols = ['var(--chart-1)', 'var(--chart-2)'];
  const from = new Date(today.getFullYear() - usExPeriod, today.getMonth(), 1);
  const series = usExSel.map((k, i) => {
    const isRate = US_EX[k].kind === 'rate';
    let pts = usPts(k, from);
    if (isRate) { let acc = 100; pts = pts.map(p => ({ t: p.t, v: (acc *= 1 + p.v / 100) })); }
    else if (pts.length) { const bp = pts.find(p => p.v !== 0); const b = bp ? bp.v : 1; pts = pts.map(p => ({ t: p.t, v: p.v / b * 100 })); }
    if (pts.length > 700) { const step = Math.ceil(pts.length / 700); pts = pts.filter((_, j) => j % step === 0 || j === pts.length - 1); }
    return { name: US_EX[k].name + (isRate ? ' (acumulado)' : ''), color: cols[i], pts, dash: i === 1 };
  });
  $('#us-ex-legend').innerHTML = series.map(s => `<span><span style="color:${s.color}">●</span> ${s.name} · <b class="num">${s.pts.length ? sgn(last(s.pts).v - 100, 1) + '%' : '—'}</b> no período</span>`).join('');
  lineChart($('#us-chart-ex'), series, { fmt: v => nf(v, 0), tipfmt: v => nf(v, 1), tipx: t => fmtDia(new Date(t)), retry: 'us' });
}
function reloadMacroUS(forceRefresh = false, triggerServerRefresh = false) {
  if (!CAN_MACRO_EUA || !$('#us-sixty')) return Promise.resolve();
  if (!forceRefresh && US_PROMISE) return US_PROMISE;
  const run = (async () => {
    if (!US_LOADED || forceRefresh) {
      $('#us-sixty').innerHTML = Array.from({ length: 6 }, () => '<div class="skeleton"></div>').join('');
    }
    const st = $('#us-status');
    try {
      if (forceRefresh && triggerServerRefresh && !STATIC_MODE && IS_ADMIN) {
        await apiFetch('/api/admin/refresh-macro-eua', { method: 'POST' });
      }
      window.MACRO_EUA_SNAPSHOT = await _fetchSharedMacroSnap('us', forceRefresh);
      if (typeof MON_US_SNAP !== 'undefined') MON_US_SNAP = window.MACRO_EUA_SNAPSHOT;
      US_LOADED = true;
      const m24 = monthsAgo(24);
      ['core_pce_mom', 'core_pce_yoy', 'pce_mom', 'pce_yoy', 'cpi_mom', 'cpi_yoy', 'core_cpi_mom', 'core_cpi_yoy', 'ppi_mom', 'ppi_yoy', 'unrate', 'payroll', 'ahe_usd', 'ahe_mom', 'ahe_yoy', 'jolts', 'jolts_chg', 'initial_claims', 'initial_claims_ma4', 'eia_crude_chg', 'eia_crude_ma4', 'pce_real_idx', 'pce_real_mom', 'fed_meta', 'effr', 'sofr', 'us3m', 'us2y', 'us10y', 'us30y', 'tips10y', 'breakeven10y', 'debt_tri', 'debt_gdp', 'fiscal_bal_12m_tri', 'fiscal_bal_12m_gdp', 'vix'].forEach(k => {
        US_SERIES[k] = usPts(k, m24);
      });
      US_SERIES.gdp_qoq = usPts('gdp_qoq', monthsAgo(48));
      US_SERIES.dxy = usPts('dxy', monthsAgo(12));
      buildUSTicker(); buildUSHero(); buildUSKeyMonitor(); buildUSCards(); buildUSInflation(); buildUSJuros(); buildUSExpectations(); buildUSTreasury(); buildUSClaims(); buildUSBeigeBook(); buildUSOil(); buildUSFX(); buildUSCal(); buildUSExplore(); if (BR_LOADED && typeof buildCal === 'function') buildCal(); _scheduleBuildCarryTrade();
      if (st) { st.hidden = true; st.innerHTML = ''; }
      const snapAt = window.MACRO_EUA_SNAPSHOT && window.MACRO_EUA_SNAPSHOT.updatedAt
        ? new Date(window.MACRO_EUA_SNAPSHOT.updatedAt).toLocaleString('pt-BR')
        : new Date().toLocaleString('pt-BR');
      $('#us-updated').innerHTML = `Snapshot Macro EUA: ${snapAt} · <button type="button" class="btn-link" onclick="reloadMacroUS(true, true)">Recarregar</button>`;
    } catch {
      if (st) {
        st.hidden = false;
        st.innerHTML = `<div class="toast err" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;"><span>Não foi possível carregar os dados do Macro EUA.</span><button type="button" class="btn sm" onclick="reloadMacroUS(true, false)">Tentar novamente</button></div>`;
      }
    }
  })();
  US_PROMISE = run.finally(() => { if (US_PROMISE === run) US_PROMISE = null; });
  return US_PROMISE;
}

const macroSecs = [...document.querySelectorAll('#view-macro main section[id]')];
const macroLinks = [...document.querySelectorAll('#macroSubnav a')];
const usSecs = [...document.querySelectorAll('#view-eua main section[id]')];
const usLinks = [...document.querySelectorAll('#usSubnav a')];
let UNI_SPY_LOCK_UNTIL = 0;
let UNI_FORCED_SEC = null;

function _uniStickyOffset() {
  const bar = document.getElementById('macroUnifiedBar');
  if (bar && !bar.hidden) {
    const r = bar.getBoundingClientRect();
    if (r.height > 0) return Math.ceil(r.bottom);
  }
  return 118;
}

function _setUniActivePill(secId) {
  document.querySelectorAll('#uniMacroNav a[data-uni-sec]').forEach(a => {
    a.classList.toggle('active', a.dataset.uniSec === secId);
  });
}

function _bindUniNavClicks() {
  const nav = document.getElementById('uniMacroNav');
  if (!nav || nav.dataset.boundSpy) return;
  nav.dataset.boundSpy = '1';
  nav.querySelectorAll('a[data-uni-sec]').forEach(a => {
    a.addEventListener('click', (ev) => {
      const secId = a.dataset.uniSec;
      const target = document.getElementById(secId);
      if (!target) return;
      ev.preventDefault();
      UNI_FORCED_SEC = secId;
      UNI_SPY_LOCK_UNTIL = Date.now() + 800;
      _setUniActivePill(secId);
      const offset = _uniStickyOffset() + 14;
      const y = Math.max(0, window.scrollY + target.getBoundingClientRect().top - offset);
      window.scrollTo({ top: y, behavior: 'smooth' });
      try { history.replaceState(null, '', '#' + secId); } catch(e) {}
    });
  });
}

function syncSubnavActive() {
  if (ACTIVE_VIEW !== 'macro') return;
  _bindUniNavClicks();
  if (Date.now() < UNI_SPY_LOCK_UNTIL && UNI_FORCED_SEC) {
    _setUniActivePill(UNI_FORCED_SEC);
    return;
  }
  const ids = ['uni-carry', 'uni-inflacao', 'uni-juros', 'uni-trabalho', 'uni-fiscal', 'uni-risco', 'uni-dados'];
  const atBottom = (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 40);
  if (atBottom) {
    _setUniActivePill('uni-dados');
    return;
  }
  const threshold = _uniStickyOffset() + 90;
  let cur = ids[0];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el && el.getBoundingClientRect().top <= threshold) cur = id;
  });
  _setUniActivePill(cur);
}

/* ============ Unified Macro (BR x EUA) + Carry Trade Engine ============ */
let MACRO_SUB_VIEW = 'carry';
let CARRY_RANGE_MONTHS = 24;

function syncMacroSubVisibility() {
  if (typeof _mountUnifiedMacroLayout === 'function') _mountUnifiedMacroLayout();
  const bar = $('#macroUnifiedBar');
  const vCarry = $('#view-carry');
  const inMacro = (ACTIVE_VIEW === 'macro');
  if (bar) bar.hidden = !inMacro;
  if (vCarry) vCarry.hidden = !inMacro;
  ['view-macro', 'view-eua', 'carryDivBr', 'carryDivEua'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.hidden = true; el.style.display = 'none'; }
  });
  if (inMacro) {
    const fltBar = $('#uniCountryFilter');
    if (fltBar) fltBar.hidden = !(CAN_MACRO_BR && CAN_MACRO_EUA);
    if (CAN_MACRO_BR && !CAN_MACRO_EUA) setUniCountryFilter('br');
    else if (!CAN_MACRO_BR && CAN_MACRO_EUA) setUniCountryFilter('us');
  }
}

function switchMacroSub(sub) {
  if (ACTIVE_VIEW !== 'macro') switchView('macro');
  if (sub === 'br') { setUniCountryFilter('br'); }
  else if (sub === 'eua' || sub === 'us') { setUniCountryFilter('us'); }
  else { setUniCountryFilter('both'); }
  const t = document.getElementById('uni-carry');
  if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

document.querySelectorAll('#macroUnifiedBar .uni-pill').forEach(btn => {
  btn.onclick = () => switchMacroSub(btn.dataset.macroSub);
});
document.querySelectorAll('#carryRangeBtns .carry-range-btn').forEach(btn => {
  btn.onclick = () => {
    CARRY_RANGE_MONTHS = parseInt(btn.dataset.months || '24', 10) || 24;
    document.querySelectorAll('#carryRangeBtns .carry-range-btn').forEach(b => b.classList.toggle('active', b === btn));
    if (typeof buildCarryChart === 'function') buildCarryChart();
  };
});

function _cParseDate(str) {
  if (!str || typeof str !== 'string') return null;
  const p = str.split('/');
  if (p.length === 3) {
    const d = parseInt(p[0], 10), m = parseInt(p[1], 10) - 1, y = parseInt(p[2], 10);
    if (!isNaN(d) && !isNaN(m) && !isNaN(y)) return new Date(y, m, d);
  }
  const iso = new Date(str);
  return isNaN(iso.getTime()) ? null : iso;
}
function _cLast(arr) {
  if (!Array.isArray(arr) || !arr.length) return null;
  for (let i = arr.length - 1; i >= 0; i--) {
    const it = arr[i];
    if (Array.isArray(it) && it.length >= 2 && it[1] !== null && it[1] !== undefined && !isNaN(Number(it[1]))) {
      return { date: it[0], val: Number(it[1]) };
    }
  }
  return null;
}
function _cPrevDays(arr, daysBack) {
  if (!Array.isArray(arr) || arr.length < 2) return null;
  const last = _cLast(arr);
  if (!last) return null;
  const dLast = _cParseDate(last.date);
  if (!dLast) return null;
  const target = dLast.getTime() - daysBack * 86400000;
  let best = null;
  for (let i = arr.length - 2; i >= 0; i--) {
    const d = _cParseDate(arr[i][0]);
    const v = Number(arr[i][1]);
    if (!d || isNaN(v)) continue;
    best = { date: arr[i][0], val: v };
    if (d.getTime() <= target) break;
  }
  return best;
}
function _cFmt(v, dec = 2, sign = false) {
  if (v === null || v === undefined || isNaN(v)) return '\u2014';
  const s = (sign && v > 0 ? '+' : '') + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return s;
}
function _cFindDIVertex(vertices, targetYears) {
  if (!Array.isArray(vertices) || !vertices.length) return null;
  const targetDU = targetYears * 252;
  let best = null, bestDiff = Infinity;
  vertices.forEach(v => {
    if (!Array.isArray(v) || v.length < 3) return;
    const du = Number(v[1]);
    const rate = Number(v[2]);
    if (isNaN(du) || isNaN(rate) || du <= 0) return;
    const diff = Math.abs(du - targetDU);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = { label: v[0], du, rate, ticker: v[6] || v[0] };
    }
  });
  return best;
}

function buildCarryTrade() {
  const br = window.MACRO_SNAPSHOT;
  const us = window.MACRO_EUA_SNAPSHOT;
  if (typeof _mountUnifiedMacroLayout === 'function') _mountUnifiedMacroLayout();
  if (!br || !us || !$('#carry-sixty')) return;

  const sgs = br.sgs || {};
  const ser = us.series || {};
  const diVerts = (br.di && br.di.vertices) || [];

  const selic = _cLast(sgs.selic);
  const cdi = _cLast(sgs.cdi);
  const ipca12 = _cLast(sgs.ipca12);
  const metaBr = _cLast(sgs.meta) || { val: 3.0, date: '' };
  const ptax = _cLast(sgs.ptax);
  const ptax30 = _cPrevDays(sgs.ptax, 30);
  const divBr = _cLast(sgs.divida);
  const primBr = _cLast(sgs.primario);
  const ibc = _cLast(sgs.ibc);

  const effr = _cLast(ser.effr);
  const sofr = _cLast(ser.sofr);
  const us2y = _cLast(ser.us2y);
  const us10y = _cLast(ser.us10y);
  const tips10y = _cLast(ser.tips10y);
  const be10y = _cLast(ser.breakeven10y);
  const pceCore = _cLast(ser.core_pce_yoy);
  const cpiYoy = _cLast(ser.cpi_yoy);
  const dxy = _cLast(ser.dxy);
  const dxy30 = _cPrevDays(ser.dxy, 30);
  const vix = _cLast(ser.vix);
  const unrate = _cLast(ser.unrate);
  const payroll = _cLast(ser.payroll);
  const divUs = _cLast(ser.debt_gdp);
  const fiscUs = _cLast(ser.fiscal_bal_12m_gdp);

  const di2y = _cFindDIVertex(diVerts, 2) || _cFindDIVertex(diVerts, 1);
  const di5y = _cFindDIVertex(diVerts, 5) || _cFindDIVertex(diVerts, 3);

  const selicV = selic ? selic.val : null;
  const effrV = effr ? effr.val : (us.fomc ? (Number(us.fomc.targetFrom) + Number(us.fomc.targetTo)) / 2 : null);
  const spreadNom = (selicV !== null && effrV !== null) ? (selicV - effrV) : null;

  // Juro real ex-post (Fisher simplificado)
  const realBr = (selicV !== null && ipca12) ? (((1 + selicV/100)/(1 + ipca12.val/100) - 1) * 100) : null;
  const realUsShort = (effrV !== null && pceCore) ? (((1 + effrV/100)/(1 + pceCore.val/100) - 1) * 100) : null;
  const realUsRef = tips10y ? tips10y.val : realUsShort;
  const spreadReal = (realBr !== null && realUsRef !== null) ? (realBr - realUsRef) : null;

  const spread2y = (di2y && us2y) ? (di2y.rate - us2y.val) : null;
  const spreadLong = (di5y && us10y) ? (di5y.rate - us10y.val) : null;
  const carryToVol = (spreadNom !== null && vix && vix.val > 0) ? (spreadNom / vix.val) : null;

  const ptaxChg30 = (ptax && ptax30 && ptax30.val) ? ((ptax.val / ptax30.val - 1) * 100) : null;
  const dxyChg30 = (dxy && dxy30 && dxy30.val) ? ((dxy.val / dxy30.val - 1) * 100) : null;
  const dailyCarryBps = spreadNom !== null ? (spreadNom * 100 / 252) : null;

  // Score objetivo de Atratividade do Carry Trade (0 a 100)
  let score = 50;
  if (spreadNom !== null) score += Math.max(-18, Math.min(24, (spreadNom - 5.5) * 4.2));
  if (spreadReal !== null) score += Math.max(-14, Math.min(18, (spreadReal - 3.0) * 3.6));
  if (vix) {
    if (vix.val <= 15) score += 10;
    else if (vix.val <= 20) score += 4;
    else if (vix.val <= 26) score -= 7;
    else score -= 18;
  }
  if (dxy) {
    if (dxy.val <= 101) score += 7;
    else if (dxy.val <= 105) score += 1;
    else if (dxy.val <= 108) score -= 6;
    else score -= 12;
  }
  if (us10y) {
    if (us10y.val >= 5.0) score -= 10;
    else if (us10y.val >= 4.6) score -= 5;
    else if (us10y.val <= 4.0) score += 6;
  }
  if (ipca12 && metaBr) {
    const devBr = ipca12.val - metaBr.val;
    if (devBr > 1.5) score -= 5;
    else if (devBr <= 0.5) score += 4;
  }
  score = Math.round(Math.max(5, Math.min(96, score)));

  let regimeCls = 'neu', regimeTxt = 'Carry Atrativo com Cautela', biasTxt = 'D\u00f3lar Futuro: Lateral / Fluxo seletivo', headline = '';
  if (score >= 66) {
    regimeCls = 'bull';
    regimeTxt = 'Carry Trade Forte';
    biasTxt = 'D\u00f3lar Futuro: Press\u00e3o de Baixa (Pr\u00f3-BRL)';
    headline = `Diferencial de ${_cFmt(spreadNom, 2, true)} p.p. sustenta apetite por Carry Trade no Real`;
  } else if (score <= 42) {
    regimeCls = 'bear';
    regimeTxt = 'Risco de Desmontagem';
    biasTxt = 'D\u00f3lar Futuro: Press\u00e3o de Alta (Risk-off)';
    headline = `Risco global / juros longos EUA pressionam desmontagem de Carry Trade`;
  } else {
    regimeCls = 'neu';
    regimeTxt = 'Carry Alto com Filtro de Risco';
    biasTxt = 'D\u00f3lar Futuro: Equil\u00edbrio (Carrego \u00d7 DXY/US10Y)';
    headline = `Carrego elevado (${_cFmt(spreadNom, 2, true)} p.p.) disputa tra\u00e7\u00e3o contra DXY (${_cFmt(dxy && dxy.val, 2)}) e US10Y (${_cFmt(us10y && us10y.val, 2)}%)`;
  }

  // Barra rapida + Ticker cruzado
  const qm = $('#carryQuickMeta');
  if (qm) {
    qm.innerHTML = `Spread Selic\u2212EFFR: <strong>${_cFmt(spreadNom, 2, true)} p.p.</strong> \u00b7 Real BR\u2212EUA: <strong>${_cFmt(spreadReal, 2, true)} p.p.</strong> \u00b7 Carry/VIX: <strong>${_cFmt(carryToVol, 2)}</strong> \u00b7 Score: <strong>${score}/100</strong>`;
  }
  const tk = $('#carry-ticker');
  if (tk) {
    const items = [
      ['SELIC BR', _cFmt(selicV, 2) + '%'],
      ['FED EFFR', _cFmt(effrV, 2) + '%'],
      ['SPREAD NOMINAL', _cFmt(spreadNom, 2, true) + ' p.p.', spreadNom >= 6 ? 'up' : 'dn'],
      ['JURO REAL BR', _cFmt(realBr, 2) + '%'],
      ['TIPS 10Y EUA', _cFmt(tips10y && tips10y.val, 2) + '%'],
      ['SPREAD REAL', _cFmt(spreadReal, 2, true) + ' p.p.', spreadReal >= 4 ? 'up' : 'dn'],
      ['DI 2A \u2212 US 2Y', _cFmt(spread2y, 2, true) + ' p.p.'],
      ['US 10Y', _cFmt(us10y && us10y.val, 2) + '%'],
      ['PTAX', 'R$ ' + _cFmt(ptax && ptax.val, 4)],
      ['DXY', _cFmt(dxy && dxy.val, 2)],
      ['VIX', _cFmt(vix && vix.val, 2)],
      ['CARRY / VIX', _cFmt(carryToVol, 2), carryToVol >= 0.45 ? 'up' : 'dn'],
      ['CARREGO DI\u00c1RIO', _cFmt(dailyCarryBps, 1, true) + ' bps/dia'],
    ];
    const htmlOne = items.map(([k, v, cls]) => `<span class="tick"><span class="k">${k}</span> <strong class="${cls || ''}">${v}</strong></span>`).join('');
    tk.innerHTML = htmlOne + htmlOne;
  }

  // Hero + Termometro
  if ($('#carry-title')) $('#carry-title').textContent = headline;
  if ($('#carry-sub')) {
    $('#carry-sub').textContent =
      `Com a Selic em ${_cFmt(selicV, 2)}% contra Fed Funds efetivo (EFFR) de ${_cFmt(effrV, 2)}%, o Brasil oferece um diferencial nominal de ${_cFmt(spreadNom, 2, true)} p.p. ` +
      `(juro real relativo de ${_cFmt(spreadReal, 2, true)} p.p. frente ao TIPS 10Y). ` +
      `O filtro externo marca US 10Y em ${_cFmt(us10y && us10y.val, 2)}%, DXY em ${_cFmt(dxy && dxy.val, 2)} e VIX em ${_cFmt(vix && vix.val, 2)} (rela\u00e7\u00e3o Carry/VIX de ${_cFmt(carryToVol, 2)}).`;
  }
  const rBadge = $('#carry-regime-badge');
  if (rBadge) { rBadge.className = 'carry-badge ' + regimeCls; rBadge.textContent = regimeTxt; }
  const bBadge = $('#carry-dolfut-bias');
  if (bBadge) { bBadge.className = 'carry-badge ' + regimeCls; bBadge.textContent = biasTxt; }
  if ($('#carry-score-num')) $('#carry-score-num').textContent = String(score);
  if ($('#carry-meter-pin')) $('#carry-meter-pin').style.left = score + '%';
  if ($('#carry-score-note')) {
    $('#carry-score-note').textContent =
      score >= 66
        ? 'O colch\u00e3o de juros favorece a entrada de capital estrangeiro em renda fixa/derivativos BRL, amortecendo repiques do d\u00f3lar em dias sem choque externo.'
        : (score <= 42
          ? 'Mesmo com Selic alta, a combina\u00e7\u00e3o de juros americanos/DXY/volatilidade eleva o risco de zeragem de posi\u00e7\u00f5es vendidas em d\u00f3lar (unwind de carry).'
          : 'O carrego do Real \u00e9 expressivo e ancora o c\u00e2mbio na margem, mas US10Y e DXY elevados mant\u00eam o estrangeiro exigente quanto ao risco fiscal local.');
  }

  // 6 KPI Cards
  const cSixty = $('#carry-sixty');
  if (cSixty) {
    const devBr = (ipca12 && metaBr) ? (ipca12.val - metaBr.val) : null;
    const devUs = pceCore ? (pceCore.val - 2.0) : null;
    const cards = [
      {
        lbl: 'Diferencial Nominal (Selic \u2212 EFFR)',
        badge: spreadNom >= 7 ? ['bull', 'Carrego Alto'] : (spreadNom >= 4.5 ? ['neu', 'Moderado'] : ['bear', 'Comprimido']),
        val: _cFmt(spreadNom, 2, true) + ' p.p.',
        sub: `Selic ${_cFmt(selicV, 2)}% vs. EFFR ${_cFmt(effrV, 2)}% \u00b7 Carrego bruto: ~${_cFmt(dailyCarryBps, 1)} bps/dia \u00fatil (~${_cFmt(spreadNom / 12, 2)}% ao m\u00eas).`,
        why: 'Por que importa \u2014 \u00c9 o ganho bruto de financiar em d\u00f3lar e aplicar em real. Quanto maior, mais caro fica carregar posi\u00e7\u00e3o comprada em d\u00f3lar futuro.'
      },
      {
        lbl: 'Diferencial de Juro Real (BR \u2212 EUA)',
        badge: spreadReal >= 4.5 ? ['bull', 'Pr\u00eamio Real Forte'] : (spreadReal >= 2.5 ? ['neu', 'Equilibrado'] : ['bear', 'Apertado']),
        val: _cFmt(spreadReal, 2, true) + ' p.p.',
        sub: `Real BR ex-post: ${_cFmt(realBr, 2)}% (Selic vs. IPCA 12m ${_cFmt(ipca12 && ipca12.val, 2)}%) \u00b7 EUA TIPS 10Y: ${_cFmt(tips10y && tips10y.val, 2)}% (EFFR\u2212PCE: ${_cFmt(realUsShort, 2)}%).`,
        why: 'Por que importa \u2014 Investidores institucionais descontam a infla\u00e7\u00e3o antes de alocar; spread real acima de 4,5 p.p. costuma atrair fluxo estrutural.'
      },
      {
        lbl: 'Spread de Curva Futura (DI 2A \u2212 US 2Y)',
        badge: spread2y >= 7.5 ? ['bull', 'Curva Pr\u00f3-Carry'] : (spread2y >= 5 ? ['neu', 'Est\u00e1vel'] : ['bear', 'Fechando']),
        val: _cFmt(spread2y, 2, true) + ' p.p.',
        sub: `${di2y ? di2y.ticker + ' (' + _cFmt(di2y.rate, 2) + '%)' : 'DI 2A'} vs. US 2Y ${_cFmt(us2y && us2y.val, 2)}% \u00b7 Longo (${di5y ? di5y.ticker : 'DI'} \u2212 US10Y): ${_cFmt(spreadLong, 2, true)} p.p.`,
        why: 'Por que importa \u2014 Mostra se o mercado precifica manuten\u00e7\u00e3o ou fechamento do carry nos pr\u00f3ximos 24 meses.'
      },
      {
        lbl: '\u00cdndice Carry-to-Vol (Spread \u00f7 VIX)',
        badge: carryToVol >= 0.50 ? ['bull', 'Alta Efici\u00eancia'] : (carryToVol >= 0.35 ? ['neu', 'Seletivo'] : ['bear', 'Vol Alta']),
        val: _cFmt(carryToVol, 2) + 'x',
        sub: `VIX atual: ${_cFmt(vix && vix.val, 2)} pts \u00b7 US 10Y: ${_cFmt(us10y && us10y.val, 2)}% \u00b7 Quanto menor o VIX, mais eficiente \u00e9 o carrego ajustado ao risco.`,
        why: 'Por que importa \u2014 Fundos sistem\u00e1ticos dimensionam posi\u00e7\u00f5es por Carry/Volatilidade; picos de VIX acima de 22 costumam disparar desmontagem.'
      },
      {
        lbl: 'PTAX \u00d7 DXY (Descolamento 30d)',
        badge: (ptaxChg30 !== null && dxyChg30 !== null)
          ? ((ptaxChg30 < dxyChg30 - 0.5) ? ['bull', 'BRL Supera DXY'] : (ptaxChg30 > dxyChg30 + 0.8 ? ['bear', 'Pr\u00eamio Local'] : ['neu', 'Em Linha']))
          : ['neu', 'C\u00e2mbio'],
        val: 'R$ ' + _cFmt(ptax && ptax.val, 4),
        sub: `PTAX 30d: ${_cFmt(ptaxChg30, 2, true)}% \u00b7 DXY: ${_cFmt(dxy && dxy.val, 2)} (${_cFmt(dxyChg30, 2, true)}% em 30d).`,
        why: 'Por que importa \u2014 Quando o DXY sobe mas a PTAX cai (ou sobe menos), o carry trade est\u00e1 atuando como amortecedor ativo do Real.'
      },
      {
        lbl: 'Risco Relativo: Infla\u00e7\u00e3o & Fiscal',
        badge: (devBr !== null && devBr > 1.5) ? ['bear', 'Aten\u00e7\u00e3o Fiscal/IPCA'] : ['neu', 'Monitorar'],
        val: `${_cFmt(divBr && divBr.val, 1)}% vs ${_cFmt(divUs && divUs.val, 1)}%`,
        sub: `D\u00edvida/PIB BR vs. EUA \u00b7 Desvio da meta: BR ${_cFmt(devBr, 2, true)} p.p. | EUA ${_cFmt(devUs, 2, true)} p.p. \u00b7 Prim\u00e1rio BR: ${_cFmt(primBr && primBr.val, 2)}%.`,
        why: 'Por que importa \u2014 Deteriora\u00e7\u00e3o fiscal ou desancoragem de infla\u00e7\u00e3o corrompe o carry porque o estrangeiro exige um d\u00f3lar mais alto para entrar.'
      }
    ];
    cSixty.innerHTML = cards.map(c => `
      <div class="carry-kpi">
        <div class="carry-kpi-top">
          <span class="carry-kpi-lbl">${c.lbl}</span>
          <span class="carry-badge ${c.badge[0]}" style="font-size:11px;padding:2px 8px;">${c.badge[1]}</span>
        </div>
        <div class="carry-kpi-val num">${c.val}</div>
        <div class="carry-kpi-sub num">${c.sub}</div>
        <div class="carry-kpi-why">${c.why}</div>
      </div>
    `).join('');
  }

  // Regua de Carrego & Breakeven Cambial
  const beGrid = $('#carryBreakevenGrid');
  if (beGrid && spreadNom !== null && ptax) {
    const horizons = [
      { lbl: '1 M\u00eas (21 d.u.)', frac: 1 / 12 },
      { lbl: '3 Meses (63 d.u.)', frac: 3 / 12 },
      { lbl: '6 Meses (126 d.u.)', frac: 6 / 12 },
      { lbl: '12 Meses (252 d.u.)', frac: 1 }
    ];
    beGrid.innerHTML = horizons.map(h => {
      const carryPct = (Math.pow(1 + spreadNom / 100, h.frac) - 1) * 100;
      const beFx = ptax.val * (1 + carryPct / 100);
      const ptsBuf = (beFx - ptax.val) * 1000;
      return `
        <div class="carry-be-item">
          <div class="muted" style="font-size:12px;font-weight:700;">${h.lbl}</div>
          <div style="font-size:21px;font-weight:800;margin:4px 0;">+${_cFmt(carryPct, 2)}%</div>
          <div style="font-size:12.5px;color:var(--text);">Breakeven: <strong>R$ ${_cFmt(beFx, 4)}</strong></div>
          <div class="muted" style="font-size:11.5px;margin-top:2px;">Colch\u00e3o de +${Math.round(ptsBuf)} pts no d\u00f3lar</div>
        </div>
      `;
    }).join('');
  }

  // Matriz Comparativa Brasil x EUA
  const tbody = $('#carryMatrixBody');
  if (tbody) {
    const rows = [
      [
        'Taxa B\u00e1sica (Pol\u00edtica Monet\u00e1ria)',
        `Selic ${_cFmt(selicV, 2)}% (CDI ${_cFmt(cdi && cdi.val, 2)}%)`,
        `EFFR ${_cFmt(effrV, 2)}% (Faixa ${us.fomc ? _cFmt(us.fomc.targetFrom, 2) + '\u2013' + _cFmt(us.fomc.targetTo, 2) + '%' : '\u2014'})`,
        `${_cFmt(spreadNom, 2, true)} p.p.`,
        spreadNom >= 7 ? ['bull', 'Pr\u00f3-Carry / Baixa D\u00f3lar', 'Diferencial nominal robusto incentiva tomada em USD e aplica\u00e7\u00e3o em BRL.']
          : ['neu', 'Neutro / Moderado', 'Carrego menor reduz o custo de carregar posi\u00e7\u00e3o comprada em d\u00f3lar.']
      ],
      [
        'Infla\u00e7\u00e3o 12m vs. Meta',
        `IPCA ${_cFmt(ipca12 && ipca12.val, 2)}% (Meta ${_cFmt(metaBr.val, 2)}%)`,
        `Core PCE ${_cFmt(pceCore && pceCore.val, 2)}% ? CPI ${_cFmt(cpiYoy && cpiYoy.val, 2)}% (Meta 2,00%)`,
        `BR ${_cFmt(ipca12 && (ipca12.val - metaBr.val), 2, true)} vs EUA ${_cFmt(pceCore && (pceCore.val - 2), 2, true)} p.p.`,
        (pceCore && pceCore.val > 2.8)
          ? ['bear', 'Press\u00e3o EUA / Alerta', 'Core PCE bem acima de 2% mant\u00e9m o Fed travado (higher-for-longer), limitando al\u00edvio do d\u00f3lar.']
          : ['bull', 'Desinfla\u00e7\u00e3o / Pr\u00f3-Carry', 'Al\u00edvio inflacion\u00e1rio nos EUA abre espa\u00e7o para queda dos juros americanos e fortalecimento do carry.']
      ],
      [
        'Juro Real',
        `${_cFmt(realBr, 2)}% a.a. (ex-post)`,
        `TIPS 10Y ${_cFmt(tips10y && tips10y.val, 2)}% (Curto ${_cFmt(realUsShort, 2)}%)`,
        `${_cFmt(spreadReal, 2, true)} p.p.`,
        spreadReal >= 4.5 ? ['bull', 'Atrativo p/ Estrangeiro', 'Retorno real brasileiro continua entre os maiores do mundo emergente.']
          : ['neu', 'Competitivo c/ Ressalva', 'TIPS 10Y elevado compete diretamente por capital global de renda fixa.']
      ],
      [
        'Curva Curta (2 Anos)',
        di2y ? `${di2y.ticker}: ${_cFmt(di2y.rate, 2)}%` : '\u2014',
        `Treasury 2Y: ${_cFmt(us2y && us2y.val, 2)}%`,
        `${_cFmt(spread2y, 2, true)} p.p.`,
        spread2y >= 7.5 ? ['bull', 'Carry Blindado 24M', 'Mercado precifica diferencial elevado mantido no horizonte de 2 anos.']
          : ['neu', 'Em Transi\u00e7\u00e3o', 'Estreitamento da ponta curta reduz o atrativo para novos fluxos de carry.']
      ],
      [
        'Curva Longa (Pr\u00eamio de Prazo)',
        di5y ? `${di5y.ticker}: ${_cFmt(di5y.rate, 2)}%` : '\u2014',
        `Treasury 10Y: ${_cFmt(us10y && us10y.val, 2)}% (Breakeven ${_cFmt(be10y && be10y.val, 2)}%)`,
        `${_cFmt(spreadLong, 2, true)} p.p.`,
        (us10y && us10y.val >= 4.75)
          ? ['bear', 'US10Y Alto / Freio', 'Treasury 10Y pr\u00f3ximo de 5% suga liquidez global e pressiona moedas emergentes.']
          : ['bull', 'Janela Favor\u00e1vel', 'Juros longos EUA comportados liberam apetite a risco em emergentes.']
      ],
      [
        'C\u00e2mbio & D\u00f3lar Global',
        `PTAX R$ ${_cFmt(ptax && ptax.val, 4)} (${_cFmt(ptaxChg30, 2, true)}% 30d)`,
        `DXY ${_cFmt(dxy && dxy.val, 2)} (${_cFmt(dxyChg30, 2, true)}% 30d)`,
        (ptaxChg30 !== null && dxyChg30 !== null) ? `${_cFmt(ptaxChg30 - dxyChg30, 2, true)} p.p. (BRL vs DXY)` : '\u2014',
        (dxy && dxy.val >= 105.5)
          ? ['bear', 'DXY Forte / Vento Contra', 'D\u00f3lar global forte acima de 105,5 exige maior fluxo de carry para derrubar o USD/BRL.']
          : ['bull', 'DXY Comportado', 'D\u00f3lar global mais fraco potencializa o efeito do carry na queda do USD/BRL.']
      ],
      [
        'Volatilidade & Apetite a Risco',
        `Carry/VIX: ${_cFmt(carryToVol, 2)}x`,
        `VIX: ${_cFmt(vix && vix.val, 2)} pts`,
        vix && vix.val < 18 ? 'Ambiente prop\u00edcio' : 'Volatilidade elevada',
        (vix && vix.val <= 18.5)
          ? ['bull', 'Pr\u00f3-Carry', 'VIX controlado favorece alavancagem gradual em opera\u00e7\u00f5es de carrego.']
          : ['bear', 'Risco de Unwind', 'Aumento de volatilidade derruba a raz\u00e3o retorno/risco do carry trade.']
      ],
      [
        'Atividade & Mercado de Trabalho',
        `IBC-Br ${_cFmt(ibc && ibc.val, 2)} pts`,
        `Desemprego ${_cFmt(unrate && unrate.val, 1)}% ? Payroll ${_cFmt(payroll && payroll.val, 0, true)} mil`,
        'Diverg\u00eancia c\u00edclica',
        (payroll && payroll.val < 80)
          ? ['bull', 'EUA Desacelerando', 'Arrefecimento no trabalho americano aumenta chance de cortes do Fed (positivo p/ carry BR).']
          : ['neu', 'Atividade Resiliente', 'Emprego firme nos EUA adia cortes de juros e mant\u00e9m o d\u00f3lar sustentado.']
      ],
      [
        'Fiscal & Solv\u00eancia',
        `D\u00edvida/PIB ${_cFmt(divBr && divBr.val, 2)}% ? Prim\u00e1rio ${_cFmt(primBr && primBr.val, 2)}%`,
        `D\u00edvida/PIB ${_cFmt(divUs && divUs.val, 1)}% ? D\u00e9ficit 12m ${_cFmt(fiscUs && fiscUs.val, 2)}%`,
        'Pr\u00eamio soberano',
        (divBr && divBr.val >= 68)
          ? ['neu', 'Risco Fiscal no Radar', 'Embora a d\u00edvida EUA seja maior, o Brasil paga pr\u00eamio cambial imediato a cada ru\u00eddo fiscal.']
          : ['bull', 'Fiscal Ancorado', 'Trajet\u00f3ria fiscal controlada reduz o pr\u00eamio exigido sobre o Real.']
      ]
    ];

    tbody.innerHTML = rows.map(([pilar, cBr, cUs, diff, eff]) => `
      <tr>
        <td><strong>${pilar}</strong></td>
        <td class="num">${cBr}</td>
        <td class="num">${cUs}</td>
        <td class="num"><strong>${diff}</strong></td>
        <td>
          <span class="carry-badge ${eff[0]}" style="font-size:11px;padding:2px 8px;margin-bottom:4px;">${eff[1]}</span>
          <div class="muted" style="font-size:12.5px;line-height:1.4;">${eff[2]}</div>
        </td>
      </tr>
    `).join('');
  }

  // Leitura Estrategica
  const stEl = $('#carryStrategicText');
  if (stEl) {
    stEl.innerHTML =
      `<p style="margin:0 0 10px;"><strong>1. For\u00e7a do Carrego Hoje:</strong> Com spread nominal de <strong>${_cFmt(spreadNom, 2, true)} p.p.</strong> (Selic ${_cFmt(selicV, 2)}% \u2212 EFFR ${_cFmt(effrV, 2)}%) e spread real de <strong>${_cFmt(spreadReal, 2, true)} p.p.</strong> frente ao TIPS 10Y, o investidor estrangeiro recebe cerca de <strong>${_cFmt(dailyCarryBps, 1)} bps por dia \u00fatil</strong> para permanecer aplicado em Real. Na pr\u00e1tica, isso cria um <em>colch\u00e3o natural</em> contra altas cont\u00ednuas do d\u00f3lar enquanto o cen\u00e1rio externo n\u00e3o sofrer choque de liquidez.</p>` +
      `<p style="margin:0 0 10px;"><strong>2. O Filtro Americano (Onde o Carry pode travar):</strong> Do lado dos EUA, o Core PCE em <strong>${_cFmt(pceCore && pceCore.val, 2)}%</strong> (acima da meta de 2%) mant\u00e9m o Treasury 10Y em <strong>${_cFmt(us10y && us10y.val, 2)}%</strong> e o DXY em <strong>${_cFmt(dxy && dxy.val, 2)}</strong>. Se o US 10Y romper com for\u00e7a acima de 5,00% ou o VIX saltar acima de 20\u201322 pts, a raz\u00e3o Carry/VIX (hoje em <strong>${_cFmt(carryToVol, 2)}x</strong>) cai rapidamente e dispara zeragem t\u00e1tica de posi\u00e7\u00f5es vendidas em DOLFUT.</p>` +
      `<p style="margin:0;"><strong>3. Regra Pr\u00e1tica para Operar D\u00f3lar Futuro:</strong> <em>Carry Trade vence em dias de VIX baixo + US 10Y est\u00e1vel/em queda + aus\u00eancia de ru\u00eddo fiscal BR</em> (priorizando vendas em repiques). <em>Desmontagem de Carry vence em dias de VIX subindo + US 10Y/DXY acelerando + curva DI abrindo por risco local</em> (quando o carrego deixa de segurar o c\u00e2mbio).</p>`;
  }

  const upEl = $('#carryUpdatedLine');
  if (upEl) {
    const brAt = br.updatedAt ? new Date(br.updatedAt).toLocaleString('pt-BR') : '\u2014';
    const usAt = us.updatedAt ? new Date(us.updatedAt).toLocaleString('pt-BR') : '\u2014';
    upEl.innerHTML = `Fontes ao vivo sincronizadas \u00b7 Macro Brasil: ${brAt} \u00b7 Macro EUA: ${usAt} \u00b7 <button type="button" class="btn-link" onclick="Promise.all([reloadMacro(true), reloadMacroUS(true)]).then(buildCarryTrade)">Atualizar ambos agora</button>`;
  }

  if (typeof buildCarryPillarBridges === 'function') buildCarryPillarBridges();
  buildCarryChart();
}

/* ============ Integrated 6-Pillar Macro DOM Mount & Carry Bridges ============ */
let UNI_MOUNTED = false;
let UNI_COUNTRY_FILTER = 'both';

function _mountUnifiedMacroLayout() {
  if (UNI_MOUNTED) return;
  const moveInto = (secId, slotId, tagCls, tagLabel) => {
    const sec = document.getElementById(secId);
    const slot = document.getElementById(slotId);
    if (!sec || !slot) return;
    if (tagLabel) {
      const tag = document.createElement('div');
      tag.className = 'uni-country-tag ' + tagCls;
      tag.textContent = tagLabel;
      slot.appendChild(tag);
    }
    slot.appendChild(sec);
  };

  moveInto('geral', 'slot-geral-br', 'br', 'Brasil \u00b7 Vis\u00e3o em 60s');
  moveInto('us-geral', 'slot-geral-us', 'us', 'Estados Unidos \u00b7 Vis\u00e3o em 60s');
  moveInto('inflacao', 'slot-inflacao-br', 'br', 'Brasil \u00b7 IPCA / IGP-M / Meta');
  moveInto('us-inflacao', 'slot-inflacao-us', 'us', 'Estados Unidos \u00b7 PCE / CPI / PPI');
  moveInto('juros', 'slot-juros-br', 'br', 'Brasil \u00b7 Selic / Focus / Curva DI B3');
  moveInto('us-juros', 'slot-juros-us', 'us', 'Estados Unidos \u00b7 FOMC / Treasuries / TIPS');
  moveInto('atividade', 'slot-trabalho-br', 'br', 'Brasil \u00b7 IBC-Br / Varejo / PIB');
  moveInto('us-atividade', 'slot-trabalho-us', 'us', 'Estados Unidos \u00b7 Payroll / Desemprego / JOLTS');
  moveInto('us-beigebook', 'slot-beigebook-us', 'us', 'Estados Unidos \u00b7 Livro Bege (Fed)');
  moveInto('fiscal', 'slot-fiscal-br', 'br', 'Brasil \u00b7 D\u00edvida/PIB & Resultado Prim\u00e1rio');
  moveInto('us-fiscal', 'slot-fiscal-us', 'us', 'Estados Unidos \u00b7 D\u00edvida Federal & D\u00e9ficit');
  moveInto('externo', 'slot-risco-br', 'br', 'Brasil \u00b7 PTAX / C\u00e2mbio / Externo');
  moveInto('us-externo', 'slot-risco-us', 'us', 'Estados Unidos \u00b7 DXY / VIX / Petr\u00f3leo & Risco');
  moveInto('calendario', 'slot-cal-br', 'br', 'Brasil \u00b7 Calend\u00e1rio');
  moveInto('us-calendario', 'slot-cal-us', 'us', 'Estados Unidos \u00b7 Calend\u00e1rio');
  moveInto('explorar', 'slot-exp-br', 'br', 'Brasil \u00b7 Explorador de S\u00e9ries');
  moveInto('us-explorar', 'slot-exp-us', 'us', 'Estados Unidos \u00b7 Explorador de S\u00e9ries');

  const metaSlot = document.getElementById('slot-footer-meta');
  if (metaSlot) {
    ['status', 'us-status', 'updated', 'us-updated'].forEach(id => {
      const el = document.getElementById(id);
      if (el) metaSlot.appendChild(el);
    });
  }

  // Esconde definitivamente os containers antigos duplicados (tickers/subnavs velhos)
  ['view-macro', 'view-eua', 'carryDivBr', 'carryDivEua'].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.hidden = true; el.style.display = 'none'; }
  });

  // Garante anchor id="uni-carry" no primeiro pilar
  const cHero = document.getElementById('carry-hero');
  if (cHero && !document.getElementById('uni-carry')) {
    cHero.id = 'uni-carry';
    cHero.classList.add('uni-pillar');
  }

  // Remova botoes antigos de trocar sub-tela dentro do hero (agora tudo flui numa pagina unica)
  const qa = document.getElementById('carry-quick-actions');
  if (qa) {
    qa.innerHTML =
      '<a href="#uni-inflacao" class="btn sm">2. Infla\u00e7\u00e3o \u2193</a>' +
      '<a href="#uni-juros" class="btn sm">3. Juros \u2193</a>' +
      '<a href="#uni-trabalho" class="btn sm">4. Trabalho \u2193</a>' +
      '<a href="#uni-fiscal" class="btn sm">5. Fiscal \u2193</a>' +
      '<a href="#uni-risco" class="btn sm">6. Risco \u2193</a>';
  }

  UNI_MOUNTED = true;
}

function setUniCountryFilter(flt) {
  if (flt === 'both' && !(CAN_MACRO_BR && CAN_MACRO_EUA)) {
    flt = CAN_MACRO_BR ? 'br' : 'us';
  }
  UNI_COUNTRY_FILTER = flt;
  document.body.classList.remove('uni-filter-br', 'uni-filter-us');
  if (flt === 'br') document.body.classList.add('uni-filter-br');
  else if (flt === 'us') document.body.classList.add('uni-filter-us');
  document.querySelectorAll('#uniCountryFilter .uni-flt-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.flt === flt);
  });
}

document.querySelectorAll('#uniCountryFilter .uni-flt-btn').forEach(b => {
  b.onclick = () => setUniCountryFilter(b.dataset.flt);
});

function _renderBridge(id, badgeCls, badgeTxt, cols, theoryHtml) {
  const b = document.getElementById(id + '-badge');
  if (b) { b.className = 'carry-badge ' + badgeCls; b.textContent = badgeTxt; }
  const box = document.getElementById(id);
  if (!box) return;
  box.innerHTML =
    '<div class="uni-bridge-grid num">' +
      cols.map(c => `<div class="uni-bridge-col"><div class="lbl">${c.lbl}</div><div class="val">${c.val}</div><div class="sub">${c.sub}</div></div>`).join('') +
    '</div>' +
    '<div class="uni-bridge-theory">' + theoryHtml + '</div>';
}

function buildCarryPillarBridges() {
  const br = window.MACRO_SNAPSHOT || {};
  const us = window.MACRO_EUA_SNAPSHOT || {};
  if (typeof renderCarryInstitutionalModules === 'function') {
    try { renderCarryInstitutionalModules(br, us); } catch (e) { console.warn('Macro panels:', e); }
  }
  const sgs = br.sgs || {};
  const ser = us.series || {};
  const diVerts = (br.di && br.di.vertices) || [];

  const selic = _cLast(sgs.selic);
  const cdi = _cLast(sgs.cdi);
  const ipca12 = _cLast(sgs.ipca12);
  const ipcaM = _cLast(sgs.ipca);
  const igpm = _cLast(sgs.igpm);
  const metaBr = _cLast(sgs.meta) || { val: 3.0 };
  const ptax = _cLast(sgs.ptax);
  const ptax30 = _cPrevDays(sgs.ptax, 30);
  const euro = _cLast(sgs.euro);
  const divBr = _cLast(sgs.divida);
  const primBr = _cLast(sgs.primario);
  const ibc = _cLast(sgs.ibc);
  const varejo = _cLast(sgs.varejo);

  const effr = _cLast(ser.effr);
  const sofr = _cLast(ser.sofr);
  const us2y = _cLast(ser.us2y);
  const us10y = _cLast(ser.us10y);
  const tips10y = _cLast(ser.tips10y);
  const be10y = _cLast(ser.breakeven10y);
  const pceCore = _cLast(ser.core_pce_yoy);
  const cpiYoy = _cLast(ser.cpi_yoy);
  const ppiYoy = _cLast(ser.ppi_yoy);
  const payroll = _cLast(ser.payroll);
  const unrate = _cLast(ser.unrate);
  const jolts = _cLast(ser.jolts);
  const claims = _cLast(ser.initial_claims);
  const ahe = _cLast(ser.ahe_yoy);
  const dxy = _cLast(ser.dxy);
  const dxy30 = _cPrevDays(ser.dxy, 30);
  const vix = _cLast(ser.vix);
  const oilChg = _cLast(ser.eia_crude_chg);
  const divUs = _cLast(ser.debt_gdp);
  const fiscUs = _cLast(ser.fiscal_bal_12m_gdp);

  const di2y = _cFindDIVertex(diVerts, 2) || _cFindDIVertex(diVerts, 1);
  const di5y = _cFindDIVertex(diVerts, 5) || _cFindDIVertex(diVerts, 3);
  const selicV = selic ? selic.val : null;
  const effrV = effr ? effr.val : (us.fomc ? (Number(us.fomc.targetFrom) + Number(us.fomc.targetTo)) / 2 : null);
  const spreadNom = (selicV !== null && effrV !== null) ? (selicV - effrV) : null;
  const realBr = (selicV !== null && ipca12) ? (((1 + selicV/100)/(1 + ipca12.val/100) - 1) * 100) : null;
  const realUs = tips10y ? tips10y.val : ((effrV !== null && pceCore) ? (effrV - pceCore.val) : null);
  const spreadReal = (realBr !== null && realUs !== null) ? (realBr - realUs) : null;
  const spread2y = (di2y && us2y) ? (di2y.rate - us2y.val) : null;
  const carryToVol = (spreadNom !== null && vix && vix.val > 0) ? (spreadNom / vix.val) : null;
  const ptax30Pct = (ptax && ptax30 && ptax30.val) ? ((ptax.val / ptax30.val - 1) * 100) : null;
  const dxy30Pct = (dxy && dxy30 && dxy30.val) ? ((dxy.val / dxy30.val - 1) * 100) : null;

  // 2. INFLACAO -> CARRY
  const devBr = ipca12 ? (ipca12.val - metaBr.val) : null;
  const devUs = pceCore ? (pceCore.val - 2.0) : null;
  const infCls = (pceCore && pceCore.val > 2.8) ? 'bear' : ((ipca12 && ipca12.val <= 4.5 && pceCore && pceCore.val <= 2.5) ? 'bull' : 'neu');
  const infLbl = infCls === 'bear' ? 'Infla\u00e7\u00e3o EUA trava Fed (Alerta Carry)' : (infCls === 'bull' ? 'Desinfla\u00e7\u00e3o Pr\u00f3-Carry' : 'Infla\u00e7\u00e3o Pressionada nos Dois Pa\u00edses');
  _renderBridge('bridge-inflacao', infCls, infLbl, [
    { lbl: 'Brasil \u00b7 IPCA 12m', val: _cFmt(ipca12 && ipca12.val, 2) + '%', sub: `Meta ${_cFmt(metaBr.val, 2)}% (desvio ${_cFmt(devBr, 2, true)} p.p.) \u00b7 M\u00eas ${_cFmt(ipcaM && ipcaM.val, 2)}% \u00b7 IGP-M ${_cFmt(igpm && igpm.val, 2)}%` },
    { lbl: 'EUA \u00b7 Core PCE 12m', val: _cFmt(pceCore && pceCore.val, 2) + '%', sub: `Meta Fed 2,00% (desvio ${_cFmt(devUs, 2, true)} p.p.) \u00b7 CPI ${_cFmt(cpiYoy && cpiYoy.val, 2)}% \u00b7 PPI ${_cFmt(ppiYoy && ppiYoy.val, 2)}%` },
    { lbl: 'Diferencial de Infla\u00e7\u00e3o (BR \u2212 EUA)', val: _cFmt((ipca12 && pceCore) ? (ipca12.val - pceCore.val) : null, 2, true) + ' p.p.', sub: `Corros\u00e3o relativa do poder de compra; define o juro real l\u00edquido do carry.` }
  ],
    `<strong>Conex\u00e3o com a Teoria do Carry Trade:</strong> Na pr\u00e1tica, o investidor estrangeiro compara o <em>juro real</em> (juro nominal menos infla\u00e7\u00e3o) e antecipa a rea\u00e7\u00e3o dos bancos centrais. ` +
    `Com o Core PCE americano em <strong>${_cFmt(pceCore && pceCore.val, 2)}%</strong> (acima de 2%), o Fed resiste a cortar juros \u2014 o que mant\u00e9m alto o custo de financiamento em d\u00f3lar. ` +
    `No Brasil, o IPCA 12m em <strong>${_cFmt(ipca12 && ipca12.val, 2)}%</strong> obriga o BC a manter a Selic alta (segurando o spread), mas infla\u00e7\u00e3o desancorada corrompe o carrego real se o mercado passar a cobrar pr\u00eamio cambial.`
  );

  // 3. JUROS -> CARRY
  const jurCls = (spreadNom !== null && spreadNom >= 7 && (!us10y || us10y.val < 4.9)) ? 'bull' : ((us10y && us10y.val >= 4.9) ? 'neu' : 'bear');
  const jurLbl = jurCls === 'bull' ? 'Motor do Carry Ligado (Spread Forte)' : (jurCls === 'neu' ? 'Spread Alto \u00d7 US10Y Pressionando' : 'Diferencial Comprimido');
  _renderBridge('bridge-juros', jurCls, jurLbl, [
    { lbl: 'Brasil \u00b7 Selic & Curva DI', val: `Selic ${_cFmt(selicV, 2)}%`, sub: `CDI ${_cFmt(cdi && cdi.val, 2)}% \u00b7 ${di2y ? di2y.ticker + ' ' + _cFmt(di2y.rate, 2) + '%' : ''} \u00b7 Real ex-post ${_cFmt(realBr, 2)}%` },
    { lbl: 'EUA \u00b7 Fed & Treasuries', val: `EFFR ${_cFmt(effrV, 2)}%`, sub: `SOFR ${_cFmt(sofr && sofr.val, 2)}% \u00b7 US 2Y ${_cFmt(us2y && us2y.val, 2)}% \u00b7 US 10Y ${_cFmt(us10y && us10y.val, 2)}% \u00b7 TIPS 10Y ${_cFmt(tips10y && tips10y.val, 2)}%` },
    { lbl: 'Spreads (Nominal / Real / 2A)', val: `${_cFmt(spreadNom, 2, true)} / ${_cFmt(spreadReal, 2, true)} p.p.`, sub: `Curva 2A (DI \u2212 US2Y): ${_cFmt(spread2y, 2, true)} p.p. \u00b7 Longo vs US10Y: ${_cFmt((di5y && us10y) ? (di5y.rate - us10y.val) : null, 2, true)} p.p.` }
  ],
    `<strong>Conex\u00e3o com a Teoria do Carry Trade (Paridade Descoberta de Juros \u2014 UIP):</strong> \u00c9 o cora\u00e7\u00e3o do carry trade. ` +
    `Tomar financiamento em USD perto de <strong>${_cFmt(effrV, 2)}%</strong> (EFFR/SOFR) e aplicar em BRL a <strong>${_cFmt(selicV, 2)}%</strong> gera <strong>${_cFmt(spreadNom, 2, true)} p.p.</strong> de carrego bruto (${_cFmt(spreadNom ? spreadNom*100/252 : null, 1)} bps/dia \u00fatil). ` +
    `Ponto de aten\u00e7\u00e3o: quando o Treasury 10Y (${_cFmt(us10y && us10y.val, 2)}%) e o TIPS 10Y (${_cFmt(tips10y && tips10y.val, 2)}%) sobem juntos, o t\u00edtulo americano passa a competir por capital global e reduz a for\u00e7a de queda do DOLFUT.`
  );

  // 4. TRABALHO & ATIVIDADE -> CARRY
  const trbCls = (payroll && payroll.val < 80) ? 'bull' : ((unrate && unrate.val < 3.9) ? 'bear' : 'neu');
  const trbLbl = trbCls === 'bull' ? 'Arrefecimento EUA favorece cortes do Fed' : (trbCls === 'bear' ? 'Trabalho EUA aquecido trava Fed' : 'Ciclo Equilibrado (Monitorar Fed/BC)');
  _renderBridge('bridge-trabalho', trbCls, trbLbl, [
    { lbl: 'Brasil \u00b7 Atividade', val: `IBC-Br ${_cFmt(ibc && ibc.val, 2)}`, sub: `Varejo ${_cFmt(varejo && varejo.val, 2)} pts \u00b7 Atividade firme prolonga Selic restritiva` },
    { lbl: 'EUA \u00b7 Mercado de Trabalho', val: `Payroll ${_cFmt(payroll && payroll.val, 0, true)} mil`, sub: `Desemprego ${_cFmt(unrate && unrate.val, 1)}% \u00b7 JOLTS ${_cFmt(jolts && jolts.val, 2)} mi \u00b7 Claims ${_cFmt(claims && claims.val, 0)} mil \u00b7 Sal\u00e1rios ${_cFmt(ahe && ahe.val, 2)}%` },
    { lbl: 'Diverg\u00eancia C\u00edclica', val: (payroll && payroll.val < 50) ? 'EUA em desacelera\u00e7\u00e3o' : 'EUA resiliente', sub: `Define quem corta juros primeiro (Fed vs. Copom) e para onde vai o spread.` }
  ],
    `<strong>Conex\u00e3o com a Teoria do Carry Trade:</strong> O mercado de trabalho americano \u00e9 o principal gatilho para precifica\u00e7\u00e3o do Fed. ` +
    `Um <em>soft landing</em> nos EUA (Payroll fraco em <strong>${_cFmt(payroll && payroll.val, 0, true)} mil</strong> com desemprego comportado em <strong>${_cFmt(unrate && unrate.val, 1)}%</strong>, sem recess\u00e3o aguda) \u00e9 o cen\u00e1rio dos sonhos do Carry Trade: derruba os Treasuries e amplia o apetite por Real. ` +
    `J\u00e1 uma recess\u00e3o abrupta nos EUA eleva o VIX e dispara desmontagem; e superaquecimento americano adia cortes do Fed.`
  );

  // 5. FISCAL -> CARRY
  const fisCls = (divBr && divBr.val >= 70) ? 'bear' : ((divBr && divBr.val >= 67) ? 'neu' : 'bull');
  const fisLbl = fisCls === 'bear' ? 'Risco Fiscal eleva pr\u00eamio cambial' : (fisCls === 'neu' ? 'Fiscal sob Vigil\u00e2ncia do Estrangeiro' : 'Fiscal Ancorado (Pr\u00f3-Carry)');
  _renderBridge('bridge-fiscal', fisCls, fisLbl, [
    { lbl: 'Brasil \u00b7 D\u00edvida & Prim\u00e1rio', val: `D\u00edvida/PIB ${_cFmt(divBr && divBr.val, 2)}%`, sub: `Resultado prim\u00e1rio: ${_cFmt(primBr && primBr.val, 2)}% \u00b7 Sensibilidade alta na ponta longa do DI` },
    { lbl: 'EUA \u00b7 D\u00edvida & D\u00e9ficit', val: `D\u00edvida/PIB ${_cFmt(divUs && divUs.val, 1)}%`, sub: `D\u00e9ficit 12m: ${_cFmt(fiscUs && fiscUs.val, 2)}% do PIB \u00b7 Pressiona emiss\u00e3o de Treasuries` },
    { lbl: 'Assimetria de Pr\u00eamio', val: 'Moeda Reserva vs. Emergente', sub: `D\u00e9ficit EUA empina US10Y; ru\u00eddo fiscal BR bate direto no c\u00e2mbio e anula o carrego.` }
  ],
    `<strong>Conex\u00e3o com a Teoria do Carry Trade:</strong> O risco fiscal \u00e9 o <em>"freio de m\u00e3o"</em> do Carry Trade em emergentes. ` +
    `Mesmo com diferencial de <strong>${_cFmt(spreadNom, 2, true)} p.p.</strong>, se o investidor perceber trajet\u00f3ria insustent\u00e1vel da d\u00edvida brasileira (<strong>${_cFmt(divBr && divBr.val, 2)}% do PIB</strong>), ele exige pr\u00eamio de risco soberano maior \u2014 abrindo a curva DI e empurrando o d\u00f3lar para cima apesar da Selic alta. ` +
    `Nos EUA, a d\u00edvida em <strong>${_cFmt(divUs && divUs.val, 1)}% do PIB</strong> n\u00e3o gera fuga do d\u00f3lar, mas aumenta o <em>term premium</em> do US10Y, apertando a liquidez global.`
  );

  // 6. RISCO & CAMBIO -> CARRY
  const rskCls = (vix && vix.val <= 18.5 && dxy && dxy.val < 105.5) ? 'bull' : ((vix && vix.val > 21) || (dxy && dxy.val >= 106.5) ? 'bear' : 'neu');
  const rskLbl = rskCls === 'bull' ? 'Ambiente Pr\u00f3-Carry (Vol Baixa)' : (rskCls === 'bear' ? 'Risco Externo / DXY Forte (Alerta Unwind)' : 'Vol Controlada \u00d7 DXY Elevado');
  _renderBridge('bridge-risco', rskCls, rskLbl, [
    { lbl: 'Brasil \u00b7 C\u00e2mbio (PTAX / Euro)', val: `PTAX R$ ${_cFmt(ptax && ptax.val, 4)}`, sub: `Var. 30d: ${_cFmt(ptax30Pct, 2, true)}% \u00b7 Euro PTAX: R$ ${_cFmt(euro && euro.val, 4)}` },
    { lbl: 'EUA \u00b7 DXY, VIX & Petr\u00f3leo', val: `DXY ${_cFmt(dxy && dxy.val, 2)} \u00b7 VIX ${_cFmt(vix && vix.val, 2)}`, sub: `DXY 30d: ${_cFmt(dxy30Pct, 2, true)}% \u00b7 Estoques EIA: ${_cFmt(oilChg && oilChg.val, 2, true)} mi bbl` },
    { lbl: 'Raz\u00e3o Carry-to-Vol', val: _cFmt(carryToVol, 2) + 'x', sub: `Spread ${_cFmt(spreadNom, 2)} \u00f7 VIX ${_cFmt(vix && vix.val, 2)} (ideal > 0,50x p/ entrada sistem\u00e1tica)` }
  ],
    `<strong>Conex\u00e3o com a Teoria do Carry Trade (Estrat\u00e9gia "Short Volatility"):</strong> Carry Trade ganha dinheiro de forma constante em ambientes calmos ("sobe de escada") e devolve r\u00e1pido em choques ("desce de elevador"). ` +
    `Com VIX em <strong>${_cFmt(vix && vix.val, 2)}</strong> e rela\u00e7\u00e3o Carry/VIX em <strong>${_cFmt(carryToVol, 2)}x</strong>, a volatilidade ainda permite captura do carrego; por\u00e9m, com o DXY em <strong>${_cFmt(dxy && dxy.val, 2)}</strong>, o Real enfrenta vento contr\u00e1rio global. ` +
    `Acompanhe a diverg\u00eancia <strong>PTAX (${_cFmt(ptax30Pct, 2, true)}%) vs. DXY (${_cFmt(dxy30Pct, 2, true)}%)</strong>: ela entrega se o fluxo de carry est\u00e1 realmente entrando no Brasil.`
  );
}


/* ============ Fase 2: Paineis Institucionais Macro & Carry ============ */
let MC_COT_GROUP = 'ALL', MC_COT_SORT = { col: 'pct52w', dir: -1 };
let MC_SEASON_YEARS = 10, MC_SEASON_ELEC = 'all';
let MC_EXP_BOUND = false;

function _mcFmtBr(v, dec = 2, sign = false) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '--';
  const n = Number(v);
  const s = Math.abs(n).toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  if (n < 0) return '-' + s;
  return (sign && n > 0 ? '+' : '') + s;
}
function _mcFmtMoneyMi(mi, sign = true) {
  if (mi === null || mi === undefined || Number.isNaN(Number(mi))) return '--';
  const n = Number(mi);
  const pre = n < 0 ? '-R$ ' : (sign && n > 0 ? '+R$ ' : 'R$ ');
  const a = Math.abs(n);
  if (a >= 1000) return pre + (a / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' bi';
  return pre + a.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' mi';
}
function _mcParseBrDate(s) {
  if (!s) return null;
  const m1 = String(s).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m1) return { y: +m1[3], m: +m1[2], d: +m1[1], ym: `${m1[3]}-${m1[2]}` };
  const m2 = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m2) return { y: +m2[1], m: +m2[2], d: +m2[3], ym: `${m2[1]}-${m2[2]}` };
  return null;
}
function _mcSparkSvg(vals, stroke = '#2563eb', zeroLine = false, w = 86, h = 24) {
  if (!vals || vals.length < 2) return '';
  const lo = Math.min(...vals, zeroLine ? 0 : Infinity);
  const hi = Math.max(...vals, zeroLine ? 0 : -Infinity);
  const span = (hi - lo) || 1;
  const pts = vals.map((v, i) => {
    const x = (i / (vals.length - 1)) * (w - 4) + 2;
    const y = h - 3 - ((v - lo) / span) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const y0 = zeroLine ? (h - 3 - ((0 - lo) / span) * (h - 6)) : null;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="vertical-align:middle;">
    ${zeroLine ? `<line x1="0" y1="${y0.toFixed(1)}" x2="${w}" y2="${y0.toFixed(1)}" stroke="currentColor" stroke-opacity="0.22" stroke-dasharray="2 2"/>` : ''}
    <polyline fill="none" stroke="${stroke}" stroke-width="1.6" points="${pts}"/>
  </svg>`;
}

function _renderMcDiBps(br) {
  const di = br.di || {};
  const verts = Array.isArray(di.vertices) ? di.vertices : [];
  const kpiEl = $('#mcDiKpis'), chartEl = $('#mcDiBpsChart'), tblEl = $('#mcCopomFocusTbl'), asOfEl = $('#mcDiAsOf');
  if (!kpiEl || !chartEl || !tblEl) return;
  if (asOfEl) asOfEl.textContent = di.asOf ? di.asOf : 'Sem dados';
  if (!verts.length) {
    kpiEl.innerHTML = '<div class="mc-kpi"><div class="lbl">Curva DI</div><div class="val">--</div></div>';
    chartEl.innerHTML = '<div class="muted" style="font-size:12px;">Sem vértices DI1 disponíveis.</div>';
    return;
  }

  // Seleciona vertices liquidos (todos os jan/XX + top contratos)
  const janVerts = verts.filter(v => /^jan\//i.test(String(v[0] || '')) && v[1] >= 100);
  const liquid = verts.filter(v => /^jan\//i.test(String(v[0] || '')) || (Number(v[5]) || 0) >= 80000).slice(0, 14);
  const vShort = janVerts[0] || verts.find(v => v[1] >= 180) || verts[0];
  const vLong = janVerts.find(v => v[1] >= 900) || janVerts[janVerts.length - 1] || verts[verts.length - 1];
  const slopeBps = (vShort && vLong) ? Math.round((Number(vLong[2]) - Number(vShort[2])) * 100) : null;
  const slopeLbl = slopeBps === null ? '--' : (slopeBps > 20 ? 'Inclinada (Steep)' : (slopeBps < -20 ? 'Invertida' : 'Neutra / Flat'));
  const totVol = verts.reduce((acc, v) => acc + (Number(v[5]) || 0), 0);
  const medBps = liquid.length ? (liquid.reduce((a, v) => a + (Number(v[4]) || 0), 0) / liquid.length) : 0;

  kpiEl.innerHTML = `
    <div class="mc-kpi">
      <div class="lbl">Inclinação (${esc(vLong[0])} − ${esc(vShort[0])})</div>
      <div class="val ${slopeBps > 0 ? 'mc-neg' : 'mc-pos'}">${slopeBps === null ? '--' : (slopeBps > 0 ? '+' : '') + slopeBps + ' bps'}</div>
      <div class="sub">${esc(slopeLbl)}</div>
    </div>
    <div class="mc-kpi">
      <div class="lbl">DI Curto (${esc(vShort[0])})</div>
      <div class="val">${_mcFmtBr(vShort[2], 2)}%</div>
      <div class="sub">Var: ${_mcFmtBr(vShort[4], 1, true)} bps</div>
    </div>
    <div class="mc-kpi">
      <div class="lbl">DI Longo (${esc(vLong[0])})</div>
      <div class="val">${_mcFmtBr(vLong[2], 2)}%</div>
      <div class="sub">Var: ${_mcFmtBr(vLong[4], 1, true)} bps</div>
    </div>
    <div class="mc-kpi">
      <div class="lbl">Média da Curva / Giro</div>
      <div class="val ${medBps > 0.5 ? 'mc-neg' : (medBps < -0.5 ? 'mc-pos' : '')}">${_mcFmtBr(medBps, 1, true)} bps</div>
      <div class="sub">${totVol.toLocaleString('pt-BR')} contratos DI1</div>
    </div>`;

  // Grafico SVG de barras em bps
  const W = Math.max(420, liquid.length * 42), H = 178, midY = 92;
  const maxAbs = Math.max(5, ...liquid.map(v => Math.abs(Number(v[4]) || 0)));
  const bars = liquid.map((v, i) => {
    const bps = Number(v[4]) || 0;
    const x = 18 + i * ((W - 36) / liquid.length);
    const bw = Math.min(26, ((W - 36) / liquid.length) * 0.65);
    const bh = Math.max(2, (Math.abs(bps) / maxAbs) * 62);
    const y = bps >= 0 ? (midY - bh) : midY;
    const col = bps > 0 ? '#ef4444' : (bps < 0 ? '#16a34a' : '#94a3b8');
    const txtY = bps >= 0 ? (y - 4) : (y + bh + 11);
    return `<g>
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${col}" fill-opacity="0.88">
        <title>${esc(v[6] || v[0])}: ${_mcFmtBr(v[2], 3)}% (${_mcFmtBr(bps, 1, true)} bps)</title>
      </rect>
      <text x="${(x + bw / 2).toFixed(1)}" y="${txtY.toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${col}">${_mcFmtBr(bps, 1, true)}</text>
      <text x="${(x + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.72">${esc(v[0])}</text>
    </g>`;
  }).join('');
  chartEl.innerHTML = `<svg width="100%" viewBox="0 0 ${W} ${H}" style="display:block;min-width:360px;">
    <line x1="10" y1="${midY}" x2="${W - 10}" y2="${midY}" stroke="currentColor" stroke-opacity="0.25"/>
    ${bars}
  </svg>`;

  // Tabela DI Implicito vs Mediana Focus (Selic)
  const focusRows = ((br.focus || {}).rows || []).filter(r => String(r.Indicador || '').toLowerCase() === 'selic');
  const latestFocusDt = focusRows.reduce((m, r) => (r.Data > m ? r.Data : m), '');
  const selicFocusByYear = {};
  for (const r of focusRows) {
    if (r.Data === latestFocusDt && r.DataReferencia) selicFocusByYear[String(r.DataReferencia)] = Number(r.Mediana);
  }
  const sgsSelic = (br.sgs && br.sgs.selic && br.sgs.selic.length) ? Number(br.sgs.selic[br.sgs.selic.length - 1][1]) : null;
  const years = Object.keys(selicFocusByYear).sort().slice(0, 4);
  const cmpRows = years.map(yr => {
    const nxtJan = `jan/${String(Number(yr) + 1).slice(-2)}`;
    const diV = verts.find(v => String(v[0] || '').toLowerCase() === nxtJan);
    const foc = selicFocusByYear[yr];
    const diTaxa = diV ? Number(diV[2]) : null;
    const premioBps = (diTaxa !== null && !Number.isNaN(foc)) ? Math.round((diTaxa - foc) * 100) : null;
    return `<tr>
      <td><b>${esc(yr)}</b></td>
      <td class="r num">${_mcFmtBr(foc, 2)}%</td>
      <td class="r num">${diV ? `${_mcFmtBr(diTaxa, 2)}% <span class="muted">(${esc(diV[0])})</span>` : '--'}</td>
      <td class="r num ${premioBps > 15 ? 'mc-neg' : (premioBps < -15 ? 'mc-pos' : '')}">${premioBps === null ? '--' : (premioBps > 0 ? '+' : '') + premioBps + ' bps'}</td>
    </tr>`;
  }).join('');
  tblEl.innerHTML = `<table class="mc-tbl">
    <thead><tr><th>Horizonte</th><th class="r">Focus Selic</th><th class="r">DI Implícito</th><th class="r">Prêmio Mercado</th></tr></thead>
    <tbody>
      <tr><td><b>Selic Atual</b></td><td class="r num">${_mcFmtBr(sgsSelic, 2)}%</td><td class="r num muted">Meta BCB</td><td class="r num muted">${latestFocusDt ? 'Focus ' + esc(latestFocusDt) : ''}</td></tr>
      ${cmpRows || '<tr><td colspan="4" class="muted">Sem projeções Focus disponíveis.</td></tr>'}
    </tbody>
  </table>`;
}

function _renderMcCot(us) {
  const cot = us.cftcCot || {};
  const rows = Array.isArray(cot.rows) ? cot.rows : [];
  const tblEl = $('#mcCotTable'), asOfEl = $('#mcCotAsOf');
  if (!tblEl) return;
  if (asOfEl) asOfEl.textContent = cot.asOf ? `Posição de ${cot.asOf}` : 'Sem dados';
  if (!rows.length) {
    tblEl.innerHTML = '<div class="muted" style="padding:14px;font-size:12.5px;">Dados CFTC COT indisponíveis no snapshot atual.</div>';
    return;
  }
  const filtrados = rows.filter(r => MC_COT_GROUP === 'ALL' || r.group === MC_COT_GROUP).slice();
  const { col, dir } = MC_COT_SORT;
  filtrados.sort((a, b) => {
    const va = a[col], vb = b[col];
    if (typeof va === 'string') return va.localeCompare(vb) * dir;
    return ((Number(va) || 0) - (Number(vb) || 0)) * dir;
  });

  const thSort = (key, label, cls = '') => {
    const arr = MC_COT_SORT.col === key ? (MC_COT_SORT.dir > 0 ? ' ▴' : ' ▾') : '';
    return `<th class="sort-th ${cls}" data-cotsort="${key}">${label}${arr}</th>`;
  };

  tblEl.innerHTML = `<table class="mc-tbl">
    <thead><tr>
      ${thSort('name', 'Mercado')}
      ${thSort('group', 'Classe')}
      ${thSort('openInterest', 'Open Interest', 'r')}
      ${thSort('netPctOi', 'Líquida % OI', 'r')}
      ${thSort('weekChgPp', 'Semana (p.p.)', 'r')}
      ${thSort('pct52w', 'Percentil 52s')}
      <th>26s</th>
      <th>Viés</th>
    </tr></thead>
    <tbody>
      ${filtrados.map(r => {
        const pct = Number(r.pct52w) || 0;
        const fillCls = pct >= 80 ? 'crowd-hi' : (pct <= 20 ? 'crowd-lo' : '');
        const bCls = r.bias === 'Comprado Lotado' ? 'crowd-buy'
                   : r.bias === 'Vendido Lotado' ? 'crowd-sell'
                   : r.bias === 'Comprado' ? 'buy'
                   : r.bias === 'Vendido' ? 'sell' : '';
        const hVals = (r.history || []).map(p => Number(p[1]) || 0);
        const spCol = r.netPctOi >= 0 ? '#16a34a' : '#ef4444';
        return `<tr>
          <td><b>${esc(r.name)}</b> <span class="muted num" style="font-size:11px;">${esc(r.code)}</span></td>
          <td class="muted">${esc(r.group)}</td>
          <td class="r num">${Number(r.openInterest || 0).toLocaleString('pt-BR')}<div class="muted" style="font-size:10.5px;">${_mcFmtBr(r.oiChg, 0, true)}</div></td>
          <td class="r num ${r.netPctOi > 0 ? 'mc-pos' : (r.netPctOi < 0 ? 'mc-neg' : '')}" style="font-weight:750;">${_mcFmtBr(r.netPctOi, 1, true)}%</td>
          <td class="r num ${r.weekChgPp > 0 ? 'mc-pos' : (r.weekChgPp < 0 ? 'mc-neg' : '')}">${_mcFmtBr(r.weekChgPp, 1, true)}</td>
          <td class="num"><span class="mc-pct-bar"><span class="mc-pct-fill ${fillCls}" style="width:${Math.max(4, pct)}%;"></span></span><b>${pct}</b></td>
          <td>${_mcSparkSvg(hVals, spCol, true, 74, 22)}</td>
          <td><span class="mc-pill ${bCls}">${esc(r.bias)}</span></td>
        </tr>`;
      }).join('')}
    </tbody>
  </table>`;

  tblEl.querySelectorAll('[data-cotsort]').forEach(th => {
    th.onclick = () => {
      const k = th.dataset.cotsort;
      MC_COT_SORT = { col: k, dir: (MC_COT_SORT.col === k ? -MC_COT_SORT.dir : -1) };
      _renderMcCot(us);
    };
  });
}

function _renderMcFlows(br, us) {
  const b3 = br.b3_fluxo || {};
  const ext = br.externo_bcb || {};
  const rrp = us.nyfedRrp || {};
  const kpiEl = $('#mcFlowsKpis'), chartEl = $('#mcB3Chart'), extEl = $('#mcExtRrpBox'), asOfEl = $('#mcB3AsOf');
  if (!kpiEl || !chartEl || !extEl) return;
  if (asOfEl) asOfEl.textContent = b3.lastDateBr ? `B3 ${b3.lastDateBr}` : '';

  const last = b3.lastDay || {};
  const est = last.estrangeiro;
  const mes = b3.monthSum;
  const s20 = b3.sum20d;
  const tagDir = v => (v === null || v === undefined) ? '' : (Number(v) >= 0 ? 'ENTRADA' : 'SAÍDA');

  kpiEl.innerHTML = `
    <div class="mc-kpi">
      <div class="lbl">Estrangeiro · Último Pregão</div>
      <div class="val ${est >= 0 ? 'mc-pos' : 'mc-neg'}">${_mcFmtMoneyMi(est)}</div>
      <div class="sub">${esc(b3.lastDateBr || '--')} · ${tagDir(est)}</div>
    </div>
    <div class="mc-kpi">
      <div class="lbl">Estrangeiro · Acum. Mês</div>
      <div class="val ${mes >= 0 ? 'mc-pos' : 'mc-neg'}">${_mcFmtMoneyMi(mes)}</div>
      <div class="sub">${tagDir(mes)} no mês</div>
    </div>
    <div class="mc-kpi">
      <div class="lbl">Estrangeiro · 20 Pregões</div>
      <div class="val ${s20 >= 0 ? 'mc-pos' : 'mc-neg'}">${_mcFmtMoneyMi(s20)}</div>
      <div class="sub">Inst: ${_mcFmtMoneyMi(last.institucional)} · PF: ${_mcFmtMoneyMi(last.pf)}</div>
    </div>
    <div class="mc-kpi">
      <div class="lbl">Fed NY · Reverse Repo (RRP)</div>
      <div class="val">${rrp.lastBi !== undefined ? 'US$ ' + _mcFmtBr(rrp.lastBi, 2) + ' bi' : '--'}</div>
      <div class="sub">5d: ${rrp.chg5dBi !== undefined ? _mcFmtBr(rrp.chg5dBi, 2, true) + ' bi' : '--'} ${rrp.asOf ? '· ' + esc(rrp.asOf) : ''}</div>
    </div>`;

  // Grafico de barras B3 25 dias
  const days = (b3.days || []).slice(0, 25).reverse();
  if (days.length) {
    const W = 500, H = 162, midY = 82;
    const maxA = Math.max(500, ...days.map(d => Math.abs(Number(d.estrangeiro) || 0)));
    const step = (W - 24) / days.length;
    const bw = Math.max(6, step * 0.68);
    const bars = days.map((d, i) => {
      const v = Number(d.estrangeiro) || 0;
      const bh = Math.max(2, (Math.abs(v) / maxA) * 62);
      const x = 12 + i * step;
      const y = v >= 0 ? (midY - bh) : midY;
      const col = v >= 0 ? '#16a34a' : '#ef4444';
      const lbl = (i === 0 || i === days.length - 1 || i % 5 === 0) ? `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" font-size="9" fill="currentColor" opacity="0.68">${esc((d.dateBr || '').slice(0, 5))}</text>` : '';
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${col}" fill-opacity="0.88"><title>${esc(d.dateBr)}: ${_mcFmtMoneyMi(v)}</title></rect>${lbl}`;
    }).join('');
    chartEl.innerHTML = `<svg width="100%" viewBox="0 0 ${W} ${H}" style="display:block;">
      <line x1="8" y1="${midY}" x2="${W - 8}" y2="${midY}" stroke="currentColor" stroke-opacity="0.25"/>
      ${bars}
    </svg>`;
  } else {
    chartEl.innerHTML = '<div class="muted" style="font-size:12px;">Sem histórico diário B3 disponível.</div>';
  }

  // Tabela resumo Setor Externo BCB + Sparkline RRP
  const sum12 = arr => Array.isArray(arr) ? arr.slice(-12).reduce((a, p) => a + (Number(p[1]) || 0), 0) : null;
  const lastPt = arr => (Array.isArray(arr) && arr.length) ? arr[arr.length - 1] : null;
  const com12 = sum12(ext.comercial), cc12 = sum12(ext.conta_corrente);
  const comL = lastPt(ext.comercial), ccL = lastPt(ext.conta_corrente);
  const rrpVals = (rrp.series || []).map(p => Number(p[1]) || 0);
  extEl.innerHTML = `<div class="mc-tbl-wrap"><table class="mc-tbl">
    <thead><tr><th>Fluxo / Liquidez</th><th class="r">Último Dado</th><th class="r">Acum. 12m / Tend.</th></tr></thead>
    <tbody>
      <tr>
        <td><b>Balança Comercial (BCB)</b></td>
        <td class="r num ${comL && comL[1] >= 0 ? 'mc-pos' : 'mc-neg'}">${comL ? 'US$ ' + _mcFmtBr(comL[1] / 1000, 2, true) + ' bi' : '--'} <span class="muted" style="font-size:10.5px;">${comL ? esc(comL[0].slice(3)) : ''}</span></td>
        <td class="r num ${com12 >= 0 ? 'mc-pos' : 'mc-neg'}">${com12 !== null ? 'US$ ' + _mcFmtBr(com12 / 1000, 1, true) + ' bi' : '--'}</td>
      </tr>
      <tr>
        <td><b>Transações Correntes (BCB)</b></td>
        <td class="r num ${ccL && ccL[1] >= 0 ? 'mc-pos' : 'mc-neg'}">${ccL ? 'US$ ' + _mcFmtBr(ccL[1] / 1000, 2, true) + ' bi' : '--'} <span class="muted" style="font-size:10.5px;">${ccL ? esc(ccL[0].slice(3)) : ''}</span></td>
        <td class="r num ${cc12 >= 0 ? 'mc-pos' : 'mc-neg'}">${cc12 !== null ? 'US$ ' + _mcFmtBr(cc12 / 1000, 1, true) + ' bi' : '--'}</td>
      </tr>
      <tr>
        <td><b>Fed NY · ON RRP (30d)</b></td>
        <td class="r num">${rrp.lastBi !== undefined ? 'US$ ' + _mcFmtBr(rrp.lastBi, 2) + ' bi' : '--'}</td>
        <td class="r">${_mcSparkSvg(rrpVals, '#2563eb', false, 88, 22)}</td>
      </tr>
    </tbody>
  </table></div>`;
}

function _renderMcSeasonality(br) {
  const pts = ((br.sgs || {}).ptax) || [];
  const gridEl = $('#mcSeasonGrid'), noteEl = $('#mcSeasonNote');
  if (!gridEl) return;
  if (pts.length < 30) {
    gridEl.innerHTML = '<div class="muted" style="padding:14px;font-size:12px;">Histórico PTAX insuficiente para sazonalidade.</div>';
    return;
  }
  // Pega o ultimo fechamento PTAX de cada mes (YYYY-MM)
  const monthClose = new Map();
  for (const [dtStr, val] of pts) {
    const p = _mcParseBrDate(dtStr);
    const v = Number(val);
    if (!p || Number.isNaN(v)) continue;
    monthClose.set(p.ym, { y: p.y, m: p.m, v });
  }
  const sortedYm = Array.from(monthClose.keys()).sort();
  const byYear = new Map();
  for (let i = 1; i < sortedYm.length; i++) {
    const prev = monthClose.get(sortedYm[i - 1]);
    const cur = monthClose.get(sortedYm[i]);
    if (!prev || !cur || !prev.v) continue;
    const chg = ((cur.v / prev.v) - 1) * 100;
    if (!byYear.has(cur.y)) byYear.set(cur.y, {});
    byYear.get(cur.y)[cur.m] = chg;
  }
  const allYears = Array.from(byYear.keys()).sort((a, b) => b - a);
  const curYear = allYears[0];
  const isElecYear = y => (y % 4 === 2); // 2018, 2022, 2026...
  let years = allYears.slice(0, MC_SEASON_YEARS + 1);
  if (MC_SEASON_ELEC === 'elec') years = allYears.filter(isElecYear);
  else if (MC_SEASON_ELEC === 'noelec') years = allYears.filter(y => !isElecYear(y)).slice(0, MC_SEASON_YEARS);

  const meses = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const cellBg = v => {
    const a = Math.min(1, Math.abs(v) / 6.5);
    if (v > 0.05) return `background:rgba(239,68,68,${(0.10 + a * 0.42).toFixed(2)});color:var(--fg);`;
    if (v < -0.05) return `background:rgba(22,163,74,${(0.10 + a * 0.42).toFixed(2)});color:var(--fg);`;
    return 'background:var(--card-soft);color:var(--muted);';
  };
  const stats = meses.map((_, idx) => {
    const m = idx + 1;
    const vals = years.filter(y => y !== curYear).map(y => byYear.get(y)[m]).filter(v => v !== undefined);
    if (!vals.length) return { avg: null, med: null, upPct: null };
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const s = vals.slice().sort((a, b) => a - b);
    const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    const upPct = Math.round((vals.filter(v => v > 0).length / vals.length) * 100);
    return { avg, med, upPct, mName: meses[idx] };
  });

  gridEl.innerHTML = `<table class="mc-hm-tbl num">
    <thead><tr><th style="text-align:left;padding-left:6px;">Ano</th>${meses.map(m => `<th>${m}</th>`).join('')}<th>Ano</th></tr></thead>
    <tbody>
      ${years.map(y => {
        const row = byYear.get(y) || {};
        let comp = 1;
        const tds = meses.map((_, idx) => {
          const v = row[idx + 1];
          if (v === undefined) return '<td class="muted">--</td>';
          comp *= (1 + v / 100);
          return `<td style="${cellBg(v)}">${_mcFmtBr(v, 1, true)}%</td>`;
        }).join('');
        const yChg = (comp - 1) * 100;
        return `<tr>
          <td class="mc-hm-yr">${y}${isElecYear(y) ? '<span class="mc-hm-elec" title="Ano de eleição presidencial no Brasil">E</span>' : ''}</td>
          ${tds}
          <td style="${cellBg(yChg)}font-weight:750;">${_mcFmtBr(yChg, 1, true)}%</td>
        </tr>`;
      }).join('')}
      <tr class="mc-hm-foot">
        <td class="mc-hm-yr">Média</td>
        ${stats.map(s => `<td class="${s.avg > 0 ? 'mc-neg' : (s.avg < 0 ? 'mc-pos' : '')}">${s.avg === null ? '--' : _mcFmtBr(s.avg, 1, true) + '%'}</td>`).join('')}
        <td></td>
      </tr>
      <tr class="mc-hm-foot">
        <td class="mc-hm-yr">Alta %</td>
        ${stats.map(s => `<td>${s.upPct === null ? '--' : s.upPct + '%'}</td>`).join('')}
        <td></td>
      </tr>
    </tbody>
  </table>`;

  const validS = stats.filter(s => s.avg !== null).sort((a, b) => b.avg - a.avg);
  if (noteEl && validS.length >= 2) {
    const topUp = validS.slice(0, 2).map(s => `<b>${s.mName}</b> (${_mcFmtBr(s.avg, 2, true)}%)`).join(' e ');
    const topDn = validS.slice(-2).reverse().map(s => `<b>${s.mName}</b> (${_mcFmtBr(s.avg, 2, true)}%)`).join(' e ');
    noteEl.innerHTML = `Padrão histórico (excluindo ano em curso): maiores altas médias do dólar em ${topUp}; maiores alívios em ${topDn}.`;
  }
}

function _buildMonthlyMap(pts, mode = 'last') {
  const m = new Map();
  if (!Array.isArray(pts)) return m;
  for (const [dtStr, val] of pts) {
    const p = _mcParseBrDate(dtStr);
    const v = Number(val);
    if (!p || Number.isNaN(v)) continue;
    m.set(p.ym, v);
  }
  if (mode === 'pct') {
    const out = new Map();
    const ks = Array.from(m.keys()).sort();
    for (let i = 1; i < ks.length; i++) {
      const a = m.get(ks[i - 1]), b = m.get(ks[i]);
      if (a) out.set(ks[i], ((b / a) - 1) * 100);
    }
    return out;
  }
  return m;
}
function _shiftYm(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const tot = y * 12 + (m - 1) + delta;
  const ny = Math.floor(tot / 12), nm = (tot % 12) + 1;
  return `${ny}-${String(nm).padStart(2, '0')}`;
}
function _pearson(xs, ys) {
  const n = xs.length;
  if (n < 6) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const ax = xs[i] - mx, ay = ys[i] - my;
    num += ax * ay; dx += ax * ax; dy += ay * ay;
  }
  return (dx > 0 && dy > 0) ? (num / Math.sqrt(dx * dy)) : null;
}

function _renderMcExplorer(br, us) {
  const selA = $('#mcExpA'), selB = $('#mcExpB'), selP = $('#mcExpPeriod'), selL = $('#mcExpLag');
  const kpiEl = $('#mcExpKpis'), chartEl = $('#mcExpChart');
  if (!selA || !selB || !kpiEl || !chartEl) return;

  const sgs = br.sgs || {}, ext = br.externo_bcb || {}, ser = us.series || {};
  const catalog = {
    ptax_pct: { label: 'Dólar PTAX (Var. % mensal)', map: _buildMonthlyMap(sgs.ptax, 'pct'), unit: '%' },
    ptax:     { label: 'Dólar PTAX (R$ fim de mês)', map: _buildMonthlyMap(sgs.ptax), unit: 'R$' },
    selic:    { label: 'Selic Meta (% a.a.)', map: _buildMonthlyMap(sgs.selic), unit: '%' },
    ipca:     { label: 'IPCA Mensal (%)', map: _buildMonthlyMap(sgs.ipca), unit: '%' },
    ipca12:   { label: 'IPCA 12 Meses (%)', map: _buildMonthlyMap(sgs.ipca12), unit: '%' },
    divida:   { label: 'Dívida Bruta BR (% PIB)', map: _buildMonthlyMap(sgs.divida), unit: '%' },
    comercial:{ label: 'Balança Comercial BCB (US$ mi)', map: _buildMonthlyMap(ext.comercial), unit: 'US$ mi' },
    cc:       { label: 'Transações Correntes BCB (US$ mi)', map: _buildMonthlyMap(ext.conta_corrente), unit: 'US$ mi' },
    dxy:      { label: 'Índice DXY (EUA)', map: _buildMonthlyMap(ser.dxy), unit: 'pts' },
    dxy_pct:  { label: 'Índice DXY (Var. % mensal)', map: _buildMonthlyMap(ser.dxy, 'pct'), unit: '%' },
    us10y:    { label: 'Treasury 10Y EUA (% a.a.)', map: _buildMonthlyMap(ser.us10y), unit: '%' },
    vix:      { label: 'VIX Volatilidade (pts)', map: _buildMonthlyMap(ser.vix), unit: 'pts' },
    cpi_us:   { label: 'CPI 12m EUA (%)', map: _buildMonthlyMap(ser.cpi_yoy), unit: '%' }
  };

  if (!selA.options.length) {
    const opts = Object.entries(catalog).map(([k, o]) => `<option value="${k}">${esc(o.label)}</option>`).join('');
    selA.innerHTML = opts; selB.innerHTML = opts;
    selA.value = 'dxy_pct'; selB.value = 'ptax_pct';
  }

  const runCalc = () => {
    const aObj = catalog[selA.value], bObj = catalog[selB.value];
    const maxMonths = Number(selP.value) || 60;
    const lag = Number(selL.value) || 0;
    const collectPairs = lg => {
      const yms = Array.from(bObj.map.keys()).sort().slice(-maxMonths);
      const pairs = [];
      for (const ymB of yms) {
        const ymA = _shiftYm(ymB, lg);
        if (aObj.map.has(ymA) && bObj.map.has(ymB)) pairs.push({ ym: ymB, a: aObj.map.get(ymA), b: bObj.map.get(ymB) });
      }
      return pairs;
    };
    const pairs = collectPairs(lag);
    const r = _pearson(pairs.map(p => p.a), pairs.map(p => p.b));

    let bestLag = 0, bestR = 0;
    for (let lg = -6; lg <= 6; lg++) {
      const ps = collectPairs(lg);
      const rl = _pearson(ps.map(p => p.a), ps.map(p => p.b));
      if (rl !== null && Math.abs(rl) > Math.abs(bestR)) { bestR = rl; bestLag = lg; }
    }
    const rTxt = r === null ? 'Amostra curta (<6m)'
               : Math.abs(r) >= 0.65 ? (r > 0 ? 'Forte positiva' : 'Forte inversa')
               : Math.abs(r) >= 0.35 ? (r > 0 ? 'Moderada positiva' : 'Moderada inversa') : 'Fraca / sem padrão';
    const lagLbl = bestLag === 0 ? 'Mesmo mês' : (bestLag < 0 ? `A ${Math.abs(bestLag)}m antes` : `B ${bestLag}m antes`);

    kpiEl.innerHTML = `
      <div class="mc-kpi">
        <div class="lbl">Correlação (Pearson)</div>
        <div class="val ${r !== null && r > 0.3 ? 'mc-pos' : (r !== null && r < -0.3 ? 'mc-neg' : '')}">${r === null ? '--' : _mcFmtBr(r, 2, true)}</div>
        <div class="sub">${esc(rTxt)}</div>
      </div>
      <div class="mc-kpi">
        <div class="lbl">Meses Comparados</div>
        <div class="val">${pairs.length}</div>
        <div class="sub">${pairs.length ? `${pairs[0].ym} → ${pairs[pairs.length - 1].ym}` : '--'}</div>
      </div>
      <div class="mc-kpi">
        <div class="lbl">Defasagem Mais Forte</div>
        <div class="val">${bestR ? _mcFmtBr(bestR, 2, true) : '--'}</div>
        <div class="sub">${esc(lagLbl)} ${bestLag !== lag ? `<button type="button" class="btn sm" id="mcExpApplyBest" style="padding:1px 6px;font-size:10.5px;margin-left:4px;">Usar</button>` : '(ativa)'}</div>
      </div>
      <div class="mc-kpi">
        <div class="lbl">Último Ponto</div>
        <div class="val" style="font-size:13.5px;">A: ${pairs.length ? _mcFmtBr(pairs[pairs.length - 1].a, 2) : '--'}</div>
        <div class="sub">B: ${pairs.length ? _mcFmtBr(pairs[pairs.length - 1].b, 2) : '--'}</div>
      </div>`;

    const applyBtn = $('#mcExpApplyBest');
    if (applyBtn) applyBtn.onclick = () => { selL.value = String(bestLag); runCalc(); };

    if (pairs.length < 4) {
      chartEl.innerHTML = '<div class="muted" style="font-size:12px;padding:12px;">Poucos meses em comum para traçar o gráfico. Aumente o período ou troque uma série.</div>';
      return;
    }
    const W = 720, H = 185, padL = 34, padR = 34, padT = 16, padB = 26;
    const minA = Math.min(...pairs.map(p => p.a)), maxA = Math.max(...pairs.map(p => p.a));
    const minB = Math.min(...pairs.map(p => p.b)), maxB = Math.max(...pairs.map(p => p.b));
    const spanA = (maxA - minA) || 1, spanB = (maxB - minB) || 1;
    const xAt = i => padL + (i / (pairs.length - 1)) * (W - padL - padR);
    const yA = v => H - padB - ((v - minA) / spanA) * (H - padT - padB);
    const yB = v => H - padB - ((v - minB) / spanB) * (H - padT - padB);
    const ptsA = pairs.map((p, i) => `${xAt(i).toFixed(1)},${yA(p.a).toFixed(1)}`).join(' ');
    const ptsB = pairs.map((p, i) => `${xAt(i).toFixed(1)},${yB(p.b).toFixed(1)}`).join(' ');
    const xLbls = [0, Math.floor(pairs.length / 2), pairs.length - 1].map(i =>
      `<text x="${xAt(i).toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.65">${esc(pairs[i].ym)}</text>`
    ).join('');
    chartEl.innerHTML = `
      <div class="row" style="gap:14px;font-size:12px;margin-bottom:4px;">
        <span style="color:#2563eb;font-weight:700;">▬ Série A: ${esc(aObj.label)}</span>
        <span style="color:#f59e0b;font-weight:700;">▬ Série B: ${esc(bObj.label)}</span>
      </div>
      <svg width="100%" viewBox="0 0 ${W} ${H}" style="display:block;">
        <polyline fill="none" stroke="#2563eb" stroke-width="2" points="${ptsA}"/>
        <polyline fill="none" stroke="#f59e0b" stroke-width="2" points="${ptsB}"/>
        ${xLbls}
      </svg>`;
  };

  if (!MC_EXP_BOUND) {
    MC_EXP_BOUND = true;
    selA.onchange = selB.onchange = selP.onchange = selL.onchange = runCalc;
    const sw = $('#mcExpSwap');
    if (sw) sw.onclick = () => {
      const tmp = selA.value; selA.value = selB.value; selB.value = tmp;
      selL.value = String(-(Number(selL.value) || 0));
      runCalc();
    };
  }
  runCalc();
}

function renderCarryInstitutionalModules(br, us) {
  _renderMcDiBps(br || {});
  _renderMcCot(us || {});
  _renderMcFlows(br || {}, us || {});
  _renderMcSeasonality(br || {});
  _renderMcExplorer(br || {}, us || {});

  document.querySelectorAll('#mcCotGroupBtns .chip').forEach(b => {
    b.onclick = () => {
      MC_COT_GROUP = b.dataset.cotg || 'ALL';
      document.querySelectorAll('#mcCotGroupBtns .chip').forEach(x => x.classList.toggle('on', x === b));
      _renderMcCot(window.MACRO_EUA_SNAPSHOT || {});
    };
  });
  document.querySelectorAll('#mcSeasonYears .chip').forEach(b => {
    b.onclick = () => {
      MC_SEASON_YEARS = Number(b.dataset.sy) || 10;
      document.querySelectorAll('#mcSeasonYears .chip').forEach(x => x.classList.toggle('on', x === b));
      _renderMcSeasonality(window.MACRO_SNAPSHOT || {});
    };
  });
  document.querySelectorAll('#mcSeasonElec .chip').forEach(b => {
    b.onclick = () => {
      MC_SEASON_ELEC = b.dataset.se || 'all';
      document.querySelectorAll('#mcSeasonElec .chip').forEach(x => x.classList.toggle('on', x === b));
      _renderMcSeasonality(window.MACRO_SNAPSHOT || {});
    };
  });
}

function buildCarryChart() {
  const box = $('#carryChartBox');
  const br = window.MACRO_SNAPSHOT;
  const us = window.MACRO_EUA_SNAPSHOT;
  if (!box || !br || !us) return;

  const selicArr = (br.sgs && br.sgs.selic) || [];
  const ptaxArr = (br.sgs && br.sgs.ptax) || [];
  const effrArr = (us.series && us.series.effr) || [];
  if (!selicArr.length || !ptaxArr.length || !effrArr.length) {
    box.innerHTML = '<div class="muted" style="padding:24px;text-align:center;">S\u00e9ries insuficientes para montar o gr\u00e1fico hist\u00f3rico.</div>';
    return;
  }

  // Agrupa por mes (YYYY-MM) pegando o ultimo valor de cada mes
  const toMonthly = (arr) => {
    const map = new Map();
    arr.forEach(it => {
      if (!Array.isArray(it) || it.length < 2) return;
      const d = _cParseDate(it[0]);
      const v = Number(it[1]);
      if (!d || isNaN(v)) return;
      const ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      map.set(ym, { ym, date: it[0], val: v });
    });
    return map;
  };

  const mSelic = toMonthly(selicArr);
  const mPtax = toMonthly(ptaxArr);
  const mEffr = toMonthly(effrArr);

  const allMonths = [...new Set([...mSelic.keys(), ...mPtax.keys(), ...mEffr.keys()])].sort();
  let lastS = null, lastE = null, lastP = null;
  const pts = [];
  allMonths.forEach(ym => {
    if (mSelic.has(ym)) lastS = mSelic.get(ym).val;
    if (mEffr.has(ym)) lastE = mEffr.get(ym).val;
    if (mPtax.has(ym)) lastP = mPtax.get(ym).val;
    if (lastS !== null && lastE !== null && lastP !== null) {
      pts.push({ ym, spread: lastS - lastE, ptax: lastP, selic: lastS, effr: lastE });
    }
  });

  const sliced = pts.slice(-CARRY_RANGE_MONTHS);
  if (sliced.length < 3) {
    box.innerHTML = '<div class="muted" style="padding:24px;text-align:center;">Poucos pontos comuns no per\u00edodo selecionado.</div>';
    return;
  }

  // Correlacao de Pearson entre spread e PTAX no periodo
  const n = sliced.length;
  const meanS = sliced.reduce((a, p) => a + p.spread, 0) / n;
  const meanP = sliced.reduce((a, p) => a + p.ptax, 0) / n;
  let num = 0, denS = 0, denP = 0;
  sliced.forEach(p => {
    const ds = p.spread - meanS, dp = p.ptax - meanP;
    num += ds * dp; denS += ds * ds; denP += dp * dp;
  });
  const corr = (denS > 0 && denP > 0) ? (num / Math.sqrt(denS * denP)) : null;
  const corrEl = $('#carryChartCorr');
  if (corrEl) {
    corrEl.textContent = corr !== null ? `Correla\u00e7\u00e3o (${CARRY_RANGE_MONTHS}M): ${_cFmt(corr, 2)}` : '';
  }

  const W = 980, H = 270, padL = 52, padR = 56, padT = 18, padB = 32;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const sVals = sliced.map(p => p.spread);
  const pVals = sliced.map(p => p.ptax);
  let sMin = Math.min(...sVals), sMax = Math.max(...sVals);
  let pMin = Math.min(...pVals), pMax = Math.max(...pVals);
  const sPad = Math.max(0.4, (sMax - sMin) * 0.14); sMin -= sPad; sMax += sPad;
  const pPad = Math.max(0.15, (pMax - pMin) * 0.14); pMin -= pPad; pMax += pPad;

  const xOf = (i) => padL + (i / (n - 1)) * plotW;
  const yS = (v) => padT + (1 - (v - sMin) / (sMax - sMin)) * plotH;
  const yP = (v) => padT + (1 - (v - pMin) / (pMax - pMin)) * plotH;

  const pathS = sliced.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yS(p.spread).toFixed(1)}`).join(' ');
  const areaS = pathS + ` L${xOf(n - 1).toFixed(1)},${(padT + plotH).toFixed(1)} L${xOf(0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
  const pathP = sliced.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yP(p.ptax).toFixed(1)}`).join(' ');

  const ticks = 4;
  let gridSvg = '';
  for (let t = 0; t <= ticks; t++) {
    const frac = t / ticks;
    const y = padT + frac * plotH;
    const sv = sMax - frac * (sMax - sMin);
    const pv = pMax - frac * (pMax - pMin);
    gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="currentColor" stroke-opacity="0.10" stroke-dasharray="3,3"/>`;
    gridSvg += `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#2563eb" font-size="11" font-weight="600">${_cFmt(sv, 1)}%</text>`;
    gridSvg += `<text x="${W - padR + 8}" y="${(y + 4).toFixed(1)}" text-anchor="start" fill="#ea580c" font-size="11" font-weight="600">${_cFmt(pv, 2)}</text>`;
  }

  const xTickCount = Math.min(6, n);
  let xLabels = '';
  for (let k = 0; k < xTickCount; k++) {
    const idx = Math.round(k * (n - 1) / (xTickCount - 1));
    const ym = sliced[idx].ym.split('-');
    const lbl = ym[1] + '/' + ym[0].slice(2);
    xLabels += `<text x="${xOf(idx).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="currentColor" fill-opacity="0.55" font-size="11">${lbl}</text>`;
  }

  box.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" id="carrySvg">
      <defs>
        <linearGradient id="carryAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#2563eb" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="#2563eb" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      ${gridSvg}
      ${xLabels}
      <path d="${areaS}" fill="url(#carryAreaGrad)"/>
      <path d="${pathS}" fill="none" stroke="#2563eb" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="${pathP}" fill="none" stroke="#ea580c" stroke-width="2.4" stroke-linejoin="round"/>
      <line id="carryHoverLine" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="currentColor" stroke-opacity="0.35" stroke-dasharray="3,3" style="display:none;"/>
      <circle id="carryDotS" r="4.5" fill="#2563eb" stroke="#fff" stroke-width="2" style="display:none;"/>
      <circle id="carryDotP" r="4.5" fill="#ea580c" stroke="#fff" stroke-width="2" style="display:none;"/>
      <rect id="carryHitArea" x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair;"/>
    </svg>
    <div class="carry-chart-tip num" id="carryChartTip"></div>
  `;

  const hit = $('#carryHitArea');
  const tip = $('#carryChartTip');
  const hLine = $('#carryHoverLine');
  const dotS = $('#carryDotS');
  const dotP = $('#carryDotP');
  if (hit && tip) {
    hit.addEventListener('mousemove', (ev) => {
      const rect = hit.getBoundingClientRect();
      const rel = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const idx = Math.round(rel * (n - 1));
      const p = sliced[idx];
      const cx = xOf(idx), cys = yS(p.spread), cyp = yP(p.ptax);
      hLine.setAttribute('x1', cx); hLine.setAttribute('x2', cx); hLine.style.display = '';
      dotS.setAttribute('cx', cx); dotS.setAttribute('cy', cys); dotS.style.display = '';
      dotP.setAttribute('cx', cx); dotP.setAttribute('cy', cyp); dotP.style.display = '';
      const [yy, mm] = p.ym.split('-');
      tip.innerHTML =
        `<div style="font-weight:700;margin-bottom:4px;">${mm}/${yy}</div>` +
        `<div style="color:#2563eb;">Spread: <strong>${_cFmt(p.spread, 2, true)} p.p.</strong></div>` +
        `<div class="muted" style="font-size:11px;">Selic ${_cFmt(p.selic, 2)}% \u2212 EFFR ${_cFmt(p.effr, 2)}%</div>` +
        `<div style="color:#ea580c;margin-top:3px;">PTAX: <strong>R$ ${_cFmt(p.ptax, 4)}</strong></div>`;
      tip.style.display = 'block';
      const boxRect = box.getBoundingClientRect();
      const leftPx = ev.clientX - boxRect.left + 14;
      tip.style.left = (leftPx + 185 > boxRect.width ? Math.max(8, leftPx - 205) : leftPx) + 'px';
      tip.style.top = '16px';
    });
    hit.addEventListener('mouseleave', () => {
      hLine.style.display = 'none';
      dotS.style.display = 'none';
      dotP.style.display = 'none';
      tip.style.display = 'none';
    });
  }
}

window.addEventListener('scroll', syncSubnavActive, { passive: true });

