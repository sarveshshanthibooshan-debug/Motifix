/* MotifX dashboard. Plain JS, no build step. All predictions come from the FastAPI backend (PyTorch). */
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const TEAL = '#6FE3DC', ORA = '#FF5A2C', MUT = '#7C8696', GRID = '#1b2330';
const S = { res: null, metrics: null, samples: [], thr: 0.395, sel: -1, ism: [], batch: [] };
let phase = 0;

/* ---------- small utilities ---------- */
const tipEl = $('tip');
function tip(html, e) {
  tipEl.innerHTML = html; tipEl.classList.add('on');
  const w = tipEl.offsetWidth, x = Math.min(e.clientX + 14, innerWidth - w - 10);
  tipEl.style.left = x + 'px'; tipEl.style.top = (e.clientY + 14) + 'px';
}
const untip = () => tipEl.classList.remove('on');
function bindTip(host, fn) {          // fn(evt, svgX, svgY) -> html or null
  const svg = host.querySelector('svg'); if (!svg) return;
  svg.addEventListener('mousemove', e => {
    const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
    const h = fn(e, (e.clientX - r.left) * vb.width / r.width, (e.clientY - r.top) * vb.height / r.height);
    h ? tip(h, e) : untip();
  });
  svg.addEventListener('mouseleave', untip);
}
function showErr(msg, info) { const b = $('err'); b.textContent = msg; b.className = 'banner' + (info ? ' info' : ''); b.hidden = false; }
const hideErr = () => { $('err').hidden = true; };
const f2 = v => v.toFixed(2), pc = (v, d = 1) => (v * 100).toFixed(d) + '%';
async function api(path, opt) {
  let r;
  try { r = await fetch(path, opt); } catch (e) { throw new Error('Cannot reach the backend. Is `uvicorn backend.app:app` running?'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : r.status >= 500 ? 'The server hit an error while running the model.' : 'The server rejected this input.');
  return j;
}
function download(name, text) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click();
}
const csvCell = v => { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const toCsv = (cols, rows) => [cols.map(c => c.h).join(','), ...rows.map(r => cols.map(c => csvCell(c.csv ? c.csv(r) : r[c.k])).join(','))].join('\n');

/* sortable table */
function table(host, cols, rows, opt = {}) {
  let sk = opt.sort || cols[0].k, asc = !!opt.asc;
  const draw = () => {
    const d = [...rows].sort((a, b) => { const x = a[sk], y = b[sk]; return (x == null) - (y == null) || (x > y ? 1 : x < y ? -1 : 0) * (asc ? 1 : -1); });
    host.innerHTML = '<div class="tbl"><table><thead><tr>' + cols.map(c => `<th data-k="${c.k}" class="${c.k === sk ? 's' + (asc ? ' up' : '') : ''}">${c.h}</th>`).join('') +
      '</tr></thead><tbody>' + d.slice(0, opt.limit || 400).map(r => '<tr>' + cols.map(c => `<td class="${c.cls || ''}">${c.f ? c.f(r) : esc(r[c.k])}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>';
    host.querySelectorAll('th').forEach(th => th.onclick = () => { const k = th.dataset.k; asc = k === sk ? !asc : false; sk = k; draw(); });
  };
  draw(); return () => [...rows];
}

/* generic line chart with hover */
function lineChart(host, o) {
  const W = o.w || 480, H = o.h || 300, m = { l: 56, r: 16, t: 12, b: 42 };
  const [x0, x1] = o.xr, [y0, y1] = o.yr, X = v => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r), Y = v => H - m.b - (v - y0) / (y1 - y0) * (H - m.t - m.b);
  let s = `<svg viewBox="0 0 ${W} ${H}">`;
  const tk = o.ticks || 5;
  for (let i = 0; i <= tk; i++) {
    const yv = y0 + (y1 - y0) * i / tk, xv = x0 + (x1 - x0) * i / tk;
    s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(yv)}" y2="${Y(yv)}" stroke="${GRID}"/><text x="${m.l - 8}" y="${Y(yv) + 4}" fill="${MUT}" font-size="13" text-anchor="end">${(o.yfmt || f2)(yv)}</text>`;
    s += `<text x="${X(xv)}" y="${H - m.b + 18}" fill="${MUT}" font-size="13" text-anchor="middle">${(o.xfmt || f2)(xv)}</text>`;
  }
  s += `<text x="${(W + m.l) / 2}" y="${H - 4}" fill="${MUT}" font-size="13" text-anchor="middle">${o.xl || ''}</text>`;
  s += `<text transform="translate(13 ${H / 2}) rotate(-90)" fill="${MUT}" font-size="13" text-anchor="middle">${o.yl || ''}</text>`;
  if (o.diag) s += `<line x1="${X(x0)}" y1="${Y(y0)}" x2="${X(x1)}" y2="${Y(y1)}" stroke="#2c3646" stroke-dasharray="4 4"/>`;
  if (o.vline != null) s += `<line x1="${X(o.vline)}" x2="${X(o.vline)}" y1="${m.t}" y2="${H - m.b}" stroke="#fff" stroke-opacity=".55" stroke-dasharray="4 4"/>`;
  o.series.forEach((se, i) => {
    const d = se.pts.map((p, k) => (k ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1)).join('');
    if (se.area) s += `<path d="${d}L${X(se.pts.at(-1)[0])} ${Y(y0)}L${X(se.pts[0][0])} ${Y(y0)}Z" fill="${se.color}" opacity=".08"/>`;
    s += `<path class="ln" d="${d}" fill="none" stroke="${se.color}" stroke-width="${se.w || 1.8}" ${se.dots ? '' : ''} style="stroke-dasharray:3000;stroke-dashoffset:3000;animation:dash 1.1s ease forwards ${i * .12}s"/>`;
    if (se.dots) se.pts.forEach(p => s += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="3.5" fill="${se.color}"/>`);
  });
  if (o.marker) s += `<circle cx="${X(o.marker[0])}" cy="${Y(o.marker[1])}" r="6" fill="none" stroke="${ORA}" stroke-width="1.6"/><circle cx="${X(o.marker[0])}" cy="${Y(o.marker[1])}" r="2.5" fill="${ORA}"/>`;
  s += `<line id="hl" y1="${m.t}" y2="${H - m.b}" stroke="#fff" stroke-opacity=".25" style="display:none"/></svg>`;
  host.innerHTML = s;
  const hl = host.querySelector('#hl'); hl.removeAttribute('id');
  bindTip(host, (e, sx) => {
    let best = null, bd = 1e9;
    o.series.forEach(se => se.pts.forEach(p => { const d = Math.abs(X(p[0]) - sx); if (d < bd) { bd = d; best = { se, p }; } }));
    if (!best || bd > 40) { hl.style.display = 'none'; return null; }
    hl.setAttribute('x1', X(best.p[0])); hl.setAttribute('x2', X(best.p[0])); hl.style.display = '';
    return o.tip ? o.tip(best.p, best.se) : `<b>${best.se.name}</b><br>${o.xl}: ${(o.xfmt || f2)(best.p[0])}<br>${o.yl}: ${(o.yfmt || f2)(best.p[1])}`;
  });
}
document.head.insertAdjacentHTML('beforeend', '<style>@keyframes dash{to{stroke-dashoffset:0}}</style>');

/* ================= HERO: DNA helix coloured by saliency ================= */
const NS = 'http://www.w3.org/2000/svg';
function buildHelix() {
  const g = $('helix');
  g.innerHTML = `<defs>
    <radialGradient id="glow"><stop offset="0" stop-color="var(--gc)" stop-opacity=".95"/><stop offset=".35" stop-color="var(--gc)" stop-opacity=".35"/><stop offset="1" stop-color="var(--gc)" stop-opacity="0"/></radialGradient>
    <filter id="blur"><feGaussianBlur stdDeviation="3"/></filter></defs>
    <ellipse cx="380" cy="210" rx="360" ry="140" fill="#fff" opacity=".02"/>
    <g id="hx-glow"><circle cx="380" cy="210" r="150" fill="url(#glow)"/></g>
    <g id="hx-rungs"></g><path id="hx-s1b" fill="none" stroke="#fff" stroke-width="5" opacity=".08" filter="url(#blur)"/><path id="hx-s2b" fill="none" stroke="#fff" stroke-width="5" opacity=".08" filter="url(#blur)"/>
    <path id="hx-s1" fill="none" stroke="#e9edf3" stroke-width="1.3" opacity=".8"/><path id="hx-s2" fill="none" stroke="#9aa5b5" stroke-width="1.1" opacity=".6"/>
    <g id="hx-nodes"></g>
    <g id="hx-mark" transform="translate(380 210)"><circle r="11" fill="none" stroke="#fff" stroke-width="1.5"/><circle r="3" fill="#fff"/>
      <path d="M-30 0H-14M14 0H30M0-30V-14M0 14V30" stroke="#fff" stroke-width="1.2" opacity=".9"/></g>
    <g id="hx-call1"><line x1="380" y1="176" x2="380" y2="118" stroke="#fff" stroke-opacity=".5"/><rect x="298" y="78" width="164" height="40" rx="20" fill="var(--gc)"/><text x="380" y="104" text-anchor="middle" fill="#fff" class="pill" id="hx-t1">Variant site</text></g>
    <g id="hx-call2"><line x1="196" y1="372" x2="330" y2="372" stroke="#fff" stroke-opacity=".5"/><circle cx="330" cy="372" r="3.5" fill="#fff"/><rect x="10" y="352" width="188" height="40" rx="20" fill="#fff"/><text x="104" y="378" text-anchor="middle" fill="#0b0f15" class="pill">Reference window</text></g>`;
  const rg = $('hx-rungs'), ng = $('hx-nodes');
  for (let i = 0; i < 100; i++) {
    const l = document.createElementNS(NS, 'line'); l.setAttribute('stroke-width', 1); rg.appendChild(l);
    for (let k = 0; k < 2; k++) { const c = document.createElementNS(NS, 'circle'); ng.appendChild(c); }
  }
}
function drawHelix(sal) {
  const N = 100, x0 = 40, x1 = 720, cy = 210, amp = 112, rungs = $('hx-rungs').children, nodes = $('hx-nodes').children;
  const call = S.res ? S.res.prob >= S.thr : false, gc = call ? ORA : TEAL;
  $('helix').style.setProperty('--gc', gc);
  let d1 = '', d2 = '';
  for (let i = 0; i < N; i++) {
    const x = x0 + (x1 - x0) * i / (N - 1), t = i * 0.34 + phase;
    const a = amp * (0.62 + 0.38 * Math.sin(i / 99 * Math.PI)), y1 = cy + a * Math.sin(t), y2 = cy - a * Math.sin(t), dz = Math.cos(t);
    const sv = sal ? sal[i] : 0.15, r = rungs[i];
    r.setAttribute('x1', x); r.setAttribute('x2', x); r.setAttribute('y1', y1); r.setAttribute('y2', y2);
    r.setAttribute('stroke', sv > .25 ? gc : '#6b7788'); r.setAttribute('stroke-opacity', (0.12 + sv * .75).toFixed(2));
    const c1 = nodes[2 * i], c2 = nodes[2 * i + 1];
    [[c1, y1, dz], [c2, y2, -dz]].forEach(([c, y, z]) => { c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', (1.4 + sv * 3.6) * (0.8 + 0.2 * z)); c.setAttribute('fill', sv > .25 ? gc : '#cfd6e0'); c.setAttribute('opacity', (0.35 + 0.45 * sv + 0.15 * z).toFixed(2)); });
    d1 += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y1.toFixed(1); d2 += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y2.toFixed(1);
  }
  ['hx-s1', 'hx-s1b'].forEach(id => $(id).setAttribute('d', d1)); ['hx-s2', 'hx-s2b'].forEach(id => $(id).setAttribute('d', d2));
  $('hx-call1').querySelector('rect').setAttribute('fill', gc);
  $('hx-t1').textContent = S.res ? (call ? 'Pathogenic call' : 'Benign call') : 'Variant site';
}
function loop() { phase += 0.012; if (S.view === 'overview' && !matchMedia('(prefers-reduced-motion:reduce)').matches) drawHelix(S.res && S.res.saliency); requestAnimationFrame(loop); }

/* ================= RENDER RESULT ================= */
const BC = { A: '#8fd694', C: '#7fb2ff', G: '#f2c14e', T: '#ff8f7a' };
const AGGTXT = { sum4: 'sum over A,C,G,T', max4: 'max over A,C,G,T', sum5: 'sum over 5 channels' };
const MODETXT = { notebook: 'single-base edits (notebook)', document: 'peak codon (proposal, Step 4)', extended: 'extended, multi-codon' };
function stripSpans(seq, sal, col, chg) {
  return [...seq].map((b, i) => `<span class="${i === 49 || i === 50 ? 'mid' : ''}${chg && chg.has(i) ? ' chg' : ''}" style="color:${BC[b]};background:${col}${Math.round(sal[i] * 60).toString(16).padStart(2, '0')};border-color:${BC[b]}55">${b}</span>`).join('');
}
function meter(frac, n = 12) { const k = Math.round(Math.max(0, Math.min(1, frac)) * n); return '<div class="meter">' + Array.from({ length: n }, (_, i) => `<i class="${i < k ? 'f' : ''}"></i>`).join('') + '</div>'; }
function kpi(num, label, sub, frac, orange) { return `<div class="kpi">${meter(frac)}<div class="num mono-n">${num}</div><div class="klab">${label}<b class="${orange ? 'o' : ''}">${sub}</b></div></div>`; }

function renderResult(r) {
  S.res = r; const call = r.prob >= r.threshold, margin = r.prob - r.threshold;
  $('lede').innerHTML = `The model scores this window <b>${f2(r.prob)}</b>, ${Math.abs(margin).toFixed(2)} ${margin >= 0 ? 'above' : 'below'} its decision threshold of ${r.threshold}. Call: <em style="color:${call ? 'var(--ora)' : 'var(--teal)'}">${r.call}</em>.`;
  $('kpis').innerHTML =
    kpi(f2(r.prob), 'Risk score<br><span class="mut">P(pathogenic)</span>', pc(r.prob), r.prob, call) +
    kpi((margin >= 0 ? '+' : '−') + Math.abs(margin).toFixed(2), 'Margin vs threshold<br><span class="mut">thr ' + r.threshold + '</span>', call ? 'Above' : 'Below', Math.min(1, Math.abs(margin) / .6), call) +
    kpi(Math.round(r.ms), 'Inference<br><span class="mut">ms, full analysis</span>', '1 + 1 + 300 + ' + r.silent.tested + ' passes', Math.min(1, r.ms / 600));
  $('caseId').textContent = r.seq.slice(0, 6) + '…' + r.seq.slice(-4);
  if (r.note) showErr(r.note, true); else hideErr();
  drawHelix(r.saliency); renderSaliency(r); renderSilent(r); renderISM(r);
}

function renderSaliency(r) {
  const W = 620, H = 300, m = { l: 34, r: 8, t: 8, b: 26 }, bw = (W - m.l - m.r) / 100;
  let s = `<svg viewBox="0 0 ${W} ${H}">`;
  [0, .5, 1].forEach(v => s += `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b - v * (H - m.t - m.b)}" y2="${H - m.b - v * (H - m.t - m.b)}" stroke="${GRID}"/><text x="${m.l - 6}" y="${H - m.b - v * (H - m.t - m.b) + 4}" fill="${MUT}" font-size="12.5" text-anchor="end">${v}</text>`);
  [0, 25, 50, 75, 99].forEach(p => s += `<text x="${m.l + (p + .5) * bw}" y="${H - 8}" fill="${MUT}" font-size="12.5" text-anchor="middle">${p}</text>`);
  const col = r.prob >= r.threshold ? ORA : TEAL;
  r.saliency.forEach((v, i) => { const h = v * (H - m.t - m.b); s += `<rect x="${m.l + i * bw + .5}" y="${H - m.b - h}" width="${bw - 1}" height="${Math.max(h, 1)}" rx="1" fill="${col}" opacity="${(0.3 + .7 * v).toFixed(2)}" style="transform-origin:0 ${H - m.b}px;animation:grow .7s ease backwards ${i * 6}ms"/>`; });
  s += `<rect x="${m.l + 48 * bw}" y="${m.t}" width="${2 * bw}" height="${H - m.t - m.b}" fill="none" stroke="#fff" stroke-opacity=".4" stroke-dasharray="3 3"/></svg>`;
  $('salChart').innerHTML = s;
  bindTip($('salChart'), (e, x) => { const i = Math.floor((x - m.l) / bw); return i < 0 || i > 99 ? null : `<b>position ${i}</b> · base ${r.seq[i]}<br>saliency ${r.saliency[i].toFixed(3)}`; });
  const top = r.saliency.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(x => x[1]);
  $('salNote').textContent = 'Most influential positions: ' + top.join(', ');
  $('seqmap').innerHTML = stripSpans(r.seq, r.saliency, col);
}
document.head.insertAdjacentHTML('beforeend', '<style>@keyframes grow{from{transform:scaleY(0)}}</style>');

function renderSilent(r) {
  const s = r.silent, host = $('silent'); S.sel = 0;
  $('silNote').textContent = `Frame ${s.frame}${s.auto ? ' (auto)' : ''} · ${s.n_codons} editable codons · ${s.tested} protein-preserving candidates scored`;
  if (!s.candidates.length) {
    host.innerHTML = `<p class="empty">${s.n_codons === 0 ? 'No editable codons in this frame. Stop codons and single-codon amino acids (M, W) are not edited.' : 'This engine setting found no protein-preserving candidate.'}</p>`;
    renderRescue(r, 0); return;
  }
  const rows = s.candidates.slice(0, 6);
  host.innerHTML = `<div class="th"><span>Edit</span><span>Risk, original vs edited</span><span class="r">Orig</span><span class="r">Edit</span></div>` +
    rows.map((c, i) => `<div class="tr${i === 0 ? ' on' : ''}" data-i="${i}"><div>${c.edits.length} codon${c.edits.length > 1 ? 's' : ''}<span class="d">${c.edits.map(e => `${e.pos}:${e.from}→${e.to} (${e.aa})`).join(' ')}</span></div>
      <div class="bars"><i class="a" style="width:${s.orig * 100}%"></i><i class="b" style="width:${c.prob * 100}%"></i></div>
      <div class="v">${f2(s.orig)}</div><div class="v t">${f2(c.prob)}</div></div>`).join('') +
    (s.stop_in_frame ? '<p class="warn">This frame contains a stop codon, so it is probably not the reading frame of this window. Try another frame.</p>' : '');
  host.querySelectorAll('.tr').forEach(el => el.onclick = () => {
    host.querySelectorAll('.tr').forEach(x => x.classList.remove('on')); el.classList.add('on'); S.sel = +el.dataset.i; renderRescue(r, S.sel);
  });
  renderRescue(r, 0);
}

function renderRescue(r, idx) {
  const s = r.silent, c = s.candidates[idx], host = $('ba'), thr = r.threshold;
  const top = r.saliency.reduce((m, v, i) => v > r.saliency[m] ? i : m, 0), best = s.candidates[0];
  $('rescNote').textContent = `Engine: ${MODETXT[s.mode]} · saliency: ${AGGTXT[s.agg]}${s.exclude_centre ? ' · variant-site codons excluded' : ''}`;
  const step = (k, b, sub) => `<div class="step"><small>${k}</small><b>${b}</b><span>${sub}</span></div>`;
  $('steps').innerHTML = step('1 · Detect', `${r.call}, risk ${f2(r.prob)}`, `threshold ${thr}`) +
    step('2 · Explain', `Peak saliency at base ${top} (${r.seq[top]})`, AGGTXT[s.agg]) +
    step('3 · Repair', `${s.tested} protein-preserving candidates`, `frame ${s.frame}${s.auto ? ' (auto)' : ''}${s.peak != null ? ' · peak base ' + s.peak : ''}`) +
    step('4 · Verify', best ? `${best.aa_changes} amino-acid changes, best risk ${f2(best.prob)}` : 'No candidate', 're-scored by the same model');
  if (!c) { host.innerHTML = '<p class="empty">Nothing to compare. Change the frame or the rescue engine under Advanced options.</p>'; return; }
  const call0 = r.prob >= thr, call1 = c.prob >= thr, chg = new Set();
  [...r.seq].forEach((b, i) => { if (b !== c.seq[i]) chg.add(i); });
  const prot = p => p.replace(/\*/g, '<i>*</i>');
  const side = (t, p, seq, sal, ch, pr) => { const hi = p >= thr, col = hi ? ORA : TEAL;
    return `<div class="side"><h3>${t}<span class="tag ${hi ? 'P' : 'B'}">${hi ? 'Pathogenic' : 'Benign'}</span></h3>
      <div class="big"><div class="num">${f2(p)}</div><div class="klab">Risk score<b class="${hi ? 'o' : ''}">${pc(p)}</b></div></div>
      <div class="seqmap mono sm">${stripSpans(seq, sal, col, ch)}</div><div class="prot">protein, frame ${s.frame}: <b>${prot(pr)}</b></div></div>`; };
  const d = c.prob - r.prob, ok = d < 0 && c.aa_changes === 0, warns = [];
  if (c.touches_variant_site) warns.push('This edit changes a codon that overlaps the variant site (positions 48 to 50). Tick "Exclude codons that overlap the variant site" under Advanced options to avoid that.');
  if (-d > 0.2) warns.push('The score moved by more than 0.20 after a silent change. That shows how sensitive the model is to synonymous edits. It is not evidence about biology.');
  if (!call0) warns.push('The model already calls this sequence benign. The proposal applies rescue to sequences flagged as harmful, so read this comparison as informational.');
  if (s.stop_in_frame) warns.push('This frame contains a stop codon, so it may not be the true reading frame.');
  host.innerHTML = `<div class="ba">${side('Original', r.prob, r.seq, r.saliency, null, s.protein)}${side('Rescued · candidate ' + (idx + 1), c.prob, c.seq, c.saliency, chg, c.protein)}</div>
    <div class="facts"><div class="fact"><b style="color:${d < 0 ? TEAL : ORA}">${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}</b><span>Change in risk score, original ${f2(r.prob)} to edited ${f2(c.prob)}</span></div>
      <div class="fact"><b>${c.aa_changes}</b><span>Amino-acid changes out of ${s.protein.length} residues, checked by translating both sequences</span></div>
      <div class="fact"><b>${c.bases_changed}</b><span>Base${c.bases_changed > 1 ? 's' : ''} changed, at position${chg.size > 1 ? 's' : ''} ${[...chg].join(', ')}</span></div>
      <div class="fact"><b style="font-size:22px;line-height:1.7">${call0 === call1 ? 'Unchanged' : call0 ? 'Pathogenic → Benign' : 'Benign → Pathogenic'}</b><span>Call at threshold ${thr}</span></div></div>
    <div class="verdict ${ok ? 'ok' : ''}">Success under the proposal's definition (risk lowered and protein identical): <b>${ok ? 'Yes' : 'No'}</b>.
      A lower model score is not evidence of lower biological risk. Silent edits still need experimental verification, because they can affect splicing and gene expression.
      ${warns.map(w => `<span class="w">${w}</span>`).join('')}
      <button class="ghost" id="cp" style="margin:10px 0 0">Copy rescued sequence as FASTA</button></div>`;
  $('cp').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(`>rescued_candidate${idx + 1}_risk${c.prob.toFixed(3)}\n${c.seq}`); $('cp').textContent = 'Copied'; };
}

function renderISM(r) {
  S.ism = [];
  r.ism.forEach((row, p) => row.forEach((v, b) => { if (v != null) S.ism.push({ pos: p, ref: r.seq[p], alt: 'ACGT'[b], prob: v, delta: v - r.prob }); }));
  const mx = Math.max(...S.ism.map(x => Math.abs(x.delta)), 1e-6), W = 1000, cw = (W - 60) / 100, ch = 46, H = 4 * ch + 40;
  let s = `<svg viewBox="0 0 ${W} ${H}">`;
  'ACGT'.split('').forEach((b, k) => s += `<text x="20" y="${k * ch + ch / 2 + 5}" fill="${MUT}" font-size="14" text-anchor="middle">${b}</text>`);
  for (let p = 0; p < 100; p++) for (let b = 0; b < 4; b++) {
    const v = r.ism[p][b], x = 40 + p * cw, y = b * ch;
    if (v == null) { s += `<rect x="${x}" y="${y + 1}" width="${cw - 1}" height="${ch - 2}" fill="none" stroke="#3a4558" stroke-dasharray="2 2"/>`; continue; }
    const d = (v - r.prob) / mx, a = Math.sqrt(Math.abs(d)), c = d > 0 ? ORA : TEAL;
    s += `<rect x="${x}" y="${y + 1}" width="${cw - 1}" height="${ch - 2}" fill="${c}" fill-opacity="${(a * .95).toFixed(2)}" rx="1"/>`;
  }
  [0, 25, 50, 75, 99].forEach(p => s += `<text x="${40 + (p + .5) * cw}" y="${4 * ch + 20}" fill="${MUT}" font-size="13" text-anchor="middle">${p}</text>`);
  s += `<rect x="${40 + 48 * cw}" y="0" width="${2 * cw}" height="${4 * ch}" fill="none" stroke="#fff" stroke-opacity=".5"/></svg>`;
  $('ism').innerHTML = s;
  bindTip($('ism'), (e, x, y) => { const p = Math.floor((x - 40) / cw), b = Math.floor(y / ch); if (p < 0 || p > 99 || b < 0 || b > 3) return null; const v = r.ism[p][b];
    return v == null ? `<b>position ${p}</b><br>reference base ${r.seq[p]}` : `<b>${p}: ${r.seq[p]}→${'ACGT'[b]}</b><br>risk ${f2(v)} (${v - r.prob >= 0 ? '+' : ''}${(v - r.prob).toFixed(3)})`; });
  $('ismMax').textContent = 'max |Δ| ' + mx.toFixed(3);
  $('ismCount').textContent = S.ism.length + ' substitutions';
  const cols = [{ k: 'pos', h: 'Position' }, { k: 'ref', h: 'Ref' }, { k: 'alt', h: 'Alt' }, { k: 'prob', h: 'New risk', f: r => f2(r.prob) },
    { k: 'delta', h: 'Δ risk', f: r => `<span style="color:${r.delta > 0 ? ORA : TEAL}">${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(3)}</span>` },
    { k: 'flip', h: 'Flips call', f: r => r.flip ? '<span class="tag I">yes</span>' : '<span class="mut">no</span>' }];
  const call = r.prob >= r.threshold; S.ism.forEach(x => x.flip = (x.prob >= r.threshold) !== call);
  table($('ismTable'), cols, S.ism, { sort: 'delta', asc: call ? true : false, limit: 300 });
}
$('ismCsv').onclick = () => S.ism.length && download('motifx_ism.csv', toCsv([{ k: 'pos', h: 'position' }, { k: 'ref', h: 'ref' }, { k: 'alt', h: 'alt' }, { k: 'prob', h: 'risk' }, { k: 'delta', h: 'delta_risk' }, { k: 'flip', h: 'flips_call' }], S.ism));

/* ================= BENCHMARK (precomputed on the held-out test split) ================= */
function renderBench(M) {
  const T = M.test, D = M.dev;
  $('benchLede').innerHTML = `Computed once on the <b>${T.n.toLocaleString()}</b> held-out test sequences the model never saw, at the validation-selected threshold of <b>${M.thr}</b>.`;
  const k = (n, l, sub, fr) => kpi(n, l, sub, fr);
  $('benchKpis').innerHTML = k(T.auc.toFixed(3), 'ROC-AUC', 'dev ' + D.auc.toFixed(3), T.auc) + k(pc(T.acc), 'Accuracy', 'baseline ' + pc(Math.max(T.pos, 1 - T.pos)), T.acc) + k(T.mcc.toFixed(3), 'MCC', 'dev ' + D.mcc.toFixed(3), T.mcc) + k(T.f1.toFixed(3), 'F1', 'PR-AUC ' + T.prauc.toFixed(3), T.f1);
  $('rocNote').textContent = 'AUC ' + T.auc.toFixed(3); $('prNote').textContent = 'AP ' + T.prauc.toFixed(3);
  lineChart($('roc'), { xr: [0, 1], yr: [0, 1], diag: 1, xl: 'False positive rate', yl: 'True positive rate', marker: [1 - T.spec, T.rec],
    series: [{ name: 'MotifX', color: TEAL, area: 1, pts: M.roc.fpr.map((x, i) => [x, M.roc.tpr[i]]) }] });
  lineChart($('pr'), { xr: [0, 1], yr: [0, 1], xl: 'Recall', yl: 'Precision', marker: [T.rec, T.prec],
    series: [{ name: 'MotifX', color: TEAL, area: 1, pts: M.pr.rec.map((x, i) => [x, M.pr.prec[i]]) }] });
  const cell = (v, tot, col, lab) => `<div class="c" style="background:${col}${Math.round(v / tot * 90 + 8).toString(16).padStart(2, '0')}"><b>${v.toLocaleString()}</b><span>${lab} · ${pc(v / tot, 0)}</span></div>`;
  const nb = T.tn + T.fp, np = T.fn + T.tp;
  $('cm').innerHTML = `<div class="cmx"><span></span><div class="h">pred. benign</div><div class="h">pred. pathogenic</div>
    <div class="h">true<br>benign</div>${cell(T.tn, nb, '#6FE3DC', 'specificity')}${cell(T.fp, nb, '#FF5A2C', 'false pos.')}
    <div class="h">true<br>patho.</div>${cell(T.fn, np, '#FF5A2C', 'false neg.')}${cell(T.tp, np, '#6FE3DC', 'recall')}</div>
    <p class="fine mono">precision ${pc(T.prec)} · recall ${pc(T.rec)} · specificity ${pc(T.spec)}</p>`;
  // histogram
  const h = M.hist, W = 480, H = 260, m = { l: 40, r: 10, t: 10, b: 36 }, n = h.ben.length, mx = Math.max(...h.ben, ...h.pat), bw = (W - m.l - m.r) / n;
  let s = `<svg viewBox="0 0 ${W} ${H}">`;
  [0, .5, 1].forEach(v => s += `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b - v * (H - m.t - m.b)}" y2="${H - m.b - v * (H - m.t - m.b)}" stroke="${GRID}"/><text x="${m.l - 6}" y="${H - m.b - v * (H - m.t - m.b) + 4}" fill="${MUT}" font-size="12.5" text-anchor="end">${Math.round(v * mx)}</text>`);
  for (let i = 0; i < n; i++) [[h.ben[i], TEAL, 0], [h.pat[i], ORA, 1]].forEach(([v, c, o]) => { const hh = v / mx * (H - m.t - m.b); s += `<rect x="${m.l + i * bw + o * bw / 2 + 1}" y="${H - m.b - hh}" width="${bw / 2 - 1}" height="${hh}" fill="${c}" opacity=".85" rx="1"/>`; });
  [0, .25, .5, .75, 1].forEach(v => s += `<text x="${m.l + v * (W - m.l - m.r)}" y="${H - 18}" fill="${MUT}" font-size="12.5" text-anchor="middle">${v}</text>`);
  s += `<text x="${(W + m.l) / 2}" y="${H - 3}" fill="${MUT}" font-size="13" text-anchor="middle">Predicted risk</text><line x1="${m.l + M.thr * (W - m.l - m.r)}" x2="${m.l + M.thr * (W - m.l - m.r)}" y1="${m.t}" y2="${H - m.b}" stroke="#fff" stroke-dasharray="4 4" opacity=".7"/></svg>`;
  $('hist').innerHTML = s;
  bindTip($('hist'), (e, x) => { const i = Math.floor((x - m.l) / bw); return i < 0 || i >= n ? null : `<b>${h.edges[i].toFixed(2)}–${h.edges[i + 1].toFixed(2)}</b><br>benign ${h.ben[i]}<br>pathogenic ${h.pat[i]}`; });
  const sw = M.sweep;
  lineChart($('sweep'), { xr: [.1, .9], yr: [0, 1], xl: 'Threshold', yl: 'Score', vline: M.thr,
    series: [{ name: 'Accuracy', color: '#fff', pts: sw.map(p => [p.t, p.acc]) }, { name: 'F1', color: TEAL, pts: sw.map(p => [p.t, p.f1]) }, { name: 'MCC', color: ORA, pts: sw.map(p => [p.t, p.mcc]) }] });
  lineChart($('cal'), { xr: [0, 1], yr: [0, 1], diag: 1, xl: 'Mean predicted risk', yl: 'Observed pathogenic rate', tip: (p, se) => `<b>bin</b><br>predicted ${f2(p[0])}<br>observed ${f2(p[1])}<br>n = ${p[2]}`,
    series: [{ name: 'MotifX', color: TEAL, dots: 1, pts: M.calib.map(c => [c.p, c.y, c.n]) }] });
  const cv = M.curve;
  lineChart($('curve'), { xr: [1, cv.length], yr: [0.6, 0.85], xl: 'Epoch', yl: 'ROC-AUC', ticks: 5, xfmt: v => Math.round(v), yfmt: v => v.toFixed(2),
    series: [{ name: 'Train AUC', color: '#fff', pts: cv.map(c => [c.e, c.trAUC]) }, { name: 'Validation AUC', color: TEAL, pts: cv.map(c => [c.e, c.vaAUC]) }] });
  $('base').innerHTML = M.baselines.map(b => `<div class="tr" style="grid-template-columns:1.2fr 1.4fr 60px;cursor:default"><div>${b.name}<span class="d">${b.src}</span></div><div class="bars"><i class="${b.name.startsWith('MotifX') ? 'b' : 'a'}" style="width:${b.acc * 100}%;top:5px;height:3px;${b.name.startsWith('MotifX') ? '' : 'opacity:.55'}"></i></div><div class="v t">${pc(b.acc)}</div></div>`).join('');
  $('limits').innerHTML = `Honest read: the model is clearly better than guessing (AUC ${T.auc.toFixed(2)}), but a simple k-mer gradient-boosting model reaches about the same accuracy on this split. A 100 bp window carries limited information about pathogenicity, so treat scores as a ranking signal, not a diagnosis.`;
}

/* ================= BATCH ================= */
async function runBatch(file) {
  const fd = new FormData(); fd.append('file', file); $('batchMsg').textContent = 'Scoring…'; hideErr();
  try {
    const j = await api('/api/batch', { method: 'POST', body: fd });
    S.batch = j.rows; $('batchMsg').textContent = `${j.n} rows, ${j.invalid} invalid`; renderBatch();
  } catch (e) { $('batchMsg').textContent = ''; showErr(e.message); }
}
function renderBatch() {
  const rows = S.batch, ok = rows.filter(r => r.prob != null);
  $('bCount').textContent = rows.length + ' rows'; $('bCsv').disabled = !rows.length;
  const nb = 20, hist = Array(nb).fill(0); ok.forEach(r => hist[Math.min(nb - 1, Math.floor(r.prob * nb))]++);
  const W = 520, H = 230, m = { l: 36, r: 8, t: 8, b: 28 }, mx = Math.max(...hist, 1), bw = (W - m.l - m.r) / nb;
  let s = `<svg viewBox="0 0 ${W} ${H}">`;
  hist.forEach((v, i) => { const h = v / mx * (H - m.t - m.b); s += `<rect x="${m.l + i * bw + 1}" y="${H - m.b - h}" width="${bw - 2}" height="${h}" fill="${i / nb >= S.thr ? ORA : TEAL}" opacity=".85" rx="1"/>`; });
  [0, .5, 1].forEach(v => s += `<text x="${m.l + v * (W - m.l - m.r)}" y="${H - 8}" fill="${MUT}" font-size="12.5" text-anchor="middle">${v}</text>`);
  s += `<line x1="${m.l + S.thr * (W - m.l - m.r)}" x2="${m.l + S.thr * (W - m.l - m.r)}" y1="${m.t}" y2="${H - m.b}" stroke="#fff" stroke-dasharray="4 4" opacity=".7"/></svg>`;
  $('bHist').innerHTML = s;
  bindTip($('bHist'), (e, x) => { const i = Math.floor((x - m.l) / bw); return i < 0 || i >= nb ? null : `<b>${(i / nb).toFixed(2)}–${((i + 1) / nb).toFixed(2)}</b><br>${hist[i]} sequences`; });
  $('bNote').textContent = ok.length ? `${ok.filter(r => r.call === 'Pathogenic').length} of ${ok.length} called pathogenic` : '';
  table($('bTable'), [{ k: 'id', h: 'ID' }, { k: 'sequence', h: 'Sequence', cls: 'sq' }, { k: 'prob', h: 'Risk', f: r => r.prob == null ? '–' : f2(r.prob) },
    { k: 'call', h: 'Call', f: r => `<span class="tag ${r.call[0]}">${r.call}</span>` }, { k: 'note', h: 'Note', cls: 'sq' }], rows, { sort: 'prob', limit: 500 });
}
$('bCsv').onclick = () => download('motifx_batch.csv', toCsv([{ k: 'id', h: 'id' }, { k: 'sequence', h: 'sequence' }, { k: 'prob', h: 'risk' }, { k: 'call', h: 'call' }, { k: 'note', h: 'note' }], S.batch));
$('file').onchange = e => e.target.files[0] && runBatch(e.target.files[0]);
const drop = $('drop');
['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => e.dataTransfer.files[0] && runBatch(e.dataTransfer.files[0]));
$('useSamples').onclick = () => runBatch(new File(['id,sequence\n' + S.samples.map((s, i) => `sample${i + 1},${s.seq}`).join('\n')], 'samples.csv'));

/* ================= BENCHMARK: precomputed evidence (data/extras.json) ================= */
function renderExtras(M, E) {
  if (!E) { ['abl', 'alProf', 'rcTable'].forEach(id => $(id).innerHTML = '<p class="empty">data/extras.json is missing. Run scripts/precompute_extras.py.</p>'); return; }
  // ablations
  $('abl').innerHTML = `<div class="th" style="grid-template-columns:1.5fr 1.1fr 54px 54px"><span>Input given to the model</span><span>ROC-AUC (chance 0.50)</span><span class="r">AUC</span><span class="r">Acc</span></div>` +
    E.ablation.rows.map((r, i) => `<div class="tr" style="grid-template-columns:1.5fr 1.1fr 54px 54px;cursor:default"><div>${r.name}</div><div class="bars"><i class="${i ? 'a' : 'b'}" style="width:${r.auc * 100}%;top:5px;height:3px;${i ? 'opacity:.55' : ''}"></i></div><div class="v t">${r.auc.toFixed(3)}</div><div class="v">${pc(r.acc, 0)}</div></div>`).join('');
  // saliency profile
  const al = E.saliency, p = al.by_agg.sum4, prof = p.profile, W = 560, H = 230, m = { l: 34, r: 8, t: 8, b: 28 }, bw = (W - m.l - m.r) / 100, mx = Math.max(...prof);
  let s = `<svg viewBox="0 0 ${W} ${H}">`;
  [0, .5, 1].forEach(v => s += `<line x1="${m.l}" x2="${W - m.r}" y1="${H - m.b - v * (H - m.t - m.b)}" y2="${H - m.b - v * (H - m.t - m.b)}" stroke="${GRID}"/><text x="${m.l - 6}" y="${H - m.b - v * (H - m.t - m.b) + 4}" fill="${MUT}" font-size="12.5" text-anchor="end">${(v * mx).toFixed(2)}</text>`);
  [0, 25, 50, 75, 99].forEach(q => s += `<text x="${m.l + (q + .5) * bw}" y="${H - 8}" fill="${MUT}" font-size="12.5" text-anchor="middle">${q}</text>`);
  prof.forEach((v, i) => { const h = v / mx * (H - m.t - m.b); s += `<rect x="${m.l + i * bw + .5}" y="${H - m.b - h}" width="${bw - 1}" height="${h}" rx="1" fill="${i >= 45 && i <= 54 ? ORA : TEAL}" opacity=".85"/>`; });
  $('alProf').innerHTML = s + '</svg>';
  bindTip($('alProf'), (e, x) => { const i = Math.floor((x - m.l) / bw); return i < 0 || i > 99 ? null : `<b>position ${i}</b><br>mean saliency ${prof[i].toFixed(3)}`; });
  $('alNote').textContent = `mean over ${al.n.toLocaleString()} test windows`;
  const A = al.by_agg, z = E.ablation.rows;
  $('alFine').innerHTML = `The peak-saliency base falls within 5 bp of the window centre in <b>${pc(p.peak_within5)}</b> of windows (sum over A,C,G,T). The central 10 positions (orange) hold <b>${pc(p.mass_central10, 0)}</b> of the saliency, against ${pc(al.uniform_mass, 0)} if it were spread evenly. Other aggregations: max over A,C,G,T ${pc(A.max4.peak_within5)}, sum over all 5 channels ${pc(A.sum5.peak_within5)}.
    <br>Assumption: the variant sits at the window centre. The proposal builds windows around mutations, but the dataset has no position column. The as-built model also receives a centre-position input channel, so part of this alignment is by construction (zeroing that channel drops test AUC from ${z[0].auc.toFixed(3)} to ${z[1].auc.toFixed(3)}). Saliency has not been checked against annotated motifs.`;
  // rescue table
  const R = E.rescue, nm = { document: 'Peak codon (proposal, Step 4)', notebook: 'Single-base edits (notebook)', extended: 'Extended, multi-codon' };
  const rows = R.engines.map(e => ({ eng: nm[e.mode], centre: e.exclude_centre ? 'excluded' : 'allowed', ba: `${f2(e.orig_median)} → ${f2(e.best_median)}`, drop: e.drop_median, low: e.pct_lower, flip: e.pct_flip, big: e.pct_big }))
    .concat(R.random_control.map(c => ({ eng: 'Control: random ' + c.mode.replace('random ', ''), centre: 'allowed', ba: '–', drop: c.drop_median, low: c.pct_lower, flip: null, big: null })));
  const dash = v => v == null ? '<span class="mut">–</span>' : pc(v, 0);
  table($('rcTable'), [{ k: 'eng', h: 'Engine' }, { k: 'centre', h: 'Variant-site codons' }, { k: 'ba', h: 'Median risk, before → after' }, { k: 'drop', h: 'Median drop', f: r => (r.drop >= 0 ? '−' : '+') + Math.abs(r.drop).toFixed(3) },
    { k: 'low', h: 'Score lowered', f: r => pc(r.low, 0) }, { k: 'flip', h: 'Call flips to benign', f: r => dash(r.flip) }, { k: 'big', h: 'Drop over 0.20', f: r => dash(r.big) }], rows, { sort: 'drop', limit: 20 });
  $('rcNote').textContent = `${R.n} test windows called pathogenic at ${R.threshold}, random sample, seed 0`;
  const d = R.engines.find(e => e.mode === 'document' && !e.exclude_centre), n2 = R.engines.find(e => e.mode === 'notebook' && e.exclude_centre), r9 = R.random_control[1];
  $('rcFine').innerHTML = `Every candidate keeps the amino-acid sequence identical (0 changes, verified by translation). Saliency-guided engines lower the model's score more than random silent edits (best of 9: median drop ${r9.drop_median.toFixed(3)}, against ${d.drop_median.toFixed(3)} for the proposal's engine and ${n2.drop_median.toFixed(3)} for the notebook engine without variant-site codons). Guided engines score more candidates than best-of-9.
    A score that falls this far after a silent change also shows that the model is sensitive to synonymous edits. It does not show that the edit reduces biological risk. The true reading frame of these windows is unknown, so the frame with the fewest stop codons was used.`;
  // notebook baseline row
  const bn = E.baseline_notebook;
  if (bn && bn.runs[0]) { const l = bn.runs[0].at(-1);
    $('base').insertAdjacentHTML('afterbegin', `<div class="tr" style="grid-template-columns:1.2fr 1.4fr 60px;cursor:default"><div>Plain 2-layer BiLSTM, first notebook<span class="d">Copy_of_Motifix.ipynb log: validation accuracy only, that notebook's own split, not comparable to the test accuracy below</span></div><div class="bars"><i class="a" style="width:${l.val_acc * 100}%;top:5px;height:3px;opacity:.55"></i></div><div class="v t">${pc(l.val_acc)}</div></div>`); }
}

/* ================= PROJECT TAB: the document, mapped to evidence ================= */
function renderProject(M, E) {
  const T = M.test, D = M.dev, kp = (n, l, sub, f) => kpi(n, l, sub, f);
  $('projKpis').innerHTML = kp('99.6%', 'Genome identity to the reference', 'NHGRI, cited in the proposal', .996) + kp('0.4%', 'Variation between people', 'same source', .06) + kp('100', 'Base-pair window', 'around each mutation', 1) + kp('4→2', 'Severity classes to binary', '0,1 benign · 2,3 pathogenic', .5);
  $('team').innerHTML = '<b>Team.</b> Isha Uppala, Snehi Patel, Satvik Surapaneni, Sarvesh Shantibooshan, Alimukhammed Samatuly, Nour Aboul. <b>Institution.</b> BioMedizone AI/ML Internship. Text on this tab comes from the project proposal and presentation script. Numbers come from the attached model and data, never typed in by hand.';
  $('pipe').innerHTML = [['1 · Detect', 'Bi-LSTM risk score', 'The model outputs a pathogenic probability for the 100 bp window.', '#overview'], ['2 · Explain', 'Gradient saliency', 'Absolute gradient of the output with respect to the input, scaled 0 to 1 per base.', '#overview'],
    ['3 · Repair', 'Silent edit engine', 'Swap codons for synonymous codons so the protein stays the same.', '#overview'], ['4 · Verify', 'Re-score and compare', 'Feed the edited sequence back through the model and compare risk, heatmap and protein.', '#overview']]
    .map(p => `<a href="${p[3]}"><small>${p[0]}</small><b>${p[1]}</b><span>${p[2]}</span></a>`).join('');
  $('rq').innerHTML = ['How can AI identify important regions in DNA sequences that may contribute to harmful genetic effects?', 'Can gradient-based saliency methods help predict which genetic motifs are most important for biological function?', 'Can synonymous DNA edits disrupt harmful sequence patterns while also preserving the original protein sequence?', 'Can AI-generated silent edits provide a safer approach for studying potential genetic modifications in silico?', 'How effective is a combination of AI saliency analysis and codon-based editing in identifying possible rescue mutations?'].map(t => `<li>${t}</li>`).join('');
  $('hyp').textContent = 'If a bidirectional LSTM model is trained on genomic sequences and paired with gradient salience by mapping, the model will accurately identify pathogenic motif sites and automated codon editing will significantly reduce the risk score of the sequence because swapping nucleotides for synonymous codons breaks down dangerous motifs while preserving protein structure and identity overall.';
  $('eo').innerHTML = ['The Bi-LSTM model will learn context patterns between nucleotides in base-pair DNA sequences to accurately distinguish between harmful and safe variants on the ExomeBench dataset.', 'Using PyTorch and its gradient saliency mapping, the system will be able to pinpoint and highlight the exact base pairs and motifs responsible for triggering the classification as high risk for pathogenic disorders.', 'The silent codon editing algorithm will successfully generate synonymous mutations that disrupt the pathogenic motif while also maintaining the same amino acid sequence so as not to change the protein\'s fold and function, significantly reducing predicted risk scores.'].map(t => `<li>${t}</li>`).join('');

  // claims vs evidence
  const tag = (c, t) => `<span class="tag ${c}">${t}</span>`, cv = M.curve, bestV = cv.reduce((a, b) => b.vaAUC > a.vaAUC ? b : a), bn = E && E.baseline_notebook && E.baseline_notebook.runs;
  const cl = [];
  const maj = Math.max(T.pos, 1 - T.pos);
  cl.push(['A Bi-LSTM learns context patterns and accurately distinguishes harmful from safe variants.', 'Expected outcome 1 · Hypothesis',
    `Test ROC-AUC ${T.auc.toFixed(3)}, accuracy ${pc(T.acc)} against ${pc(maj)} for always predicting the majority class, MCC ${T.mcc.toFixed(3)}. ` + (E ? `Shuffling the bases inside each window drops AUC to ${E.ablation.rows[4].auc.toFixed(3)}, which is chance, so the model does use sequence order. ` : '') + 'The as-built network is a 1D CNN + BiLSTM with attention, not the plain 2-layer BiLSTM described in the proposal.', tag('W', 'Partly supported')]);
  if (E) {
    const al = E.saliency.by_agg.sum4, R = E.rescue, d = R.engines.find(e => e.mode === 'document' && !e.exclude_centre), n2 = R.engines.find(e => e.mode === 'notebook' && e.exclude_centre), r9 = R.random_control[1];
    cl.push(['Saliency pinpoints the exact base pairs and motifs responsible for a high-risk call, and the heatmap aligns with the known mutation site.', 'Expected outcome 2 · Data analysis',
      `The peak-saliency base is within 5 bp of the window centre in ${pc(al.peak_within5)} of ${E.saliency.n.toLocaleString()} test windows. The model is given a centre-position channel, and the dataset has no explicit variant position. No annotated motifs are available, so motif-level accuracy is not tested.`, tag('W', 'Partly supported')]);
    const sup = d.pct_lower > .7 && d.drop_median > r9.drop_median;
    cl.push(['Silent codon edits keep the amino-acid sequence and significantly reduce the predicted risk score.', 'Expected outcome 3 · Hypothesis',
      `On ${R.n} windows the model calls pathogenic, every candidate has 0 amino-acid changes. The proposal's engine lowers the score in ${pc(d.pct_lower, 0)} of windows (median drop ${d.drop_median.toFixed(3)}, call flips to benign in ${pc(d.pct_flip, 0)}). Random best-of-9 gives a median drop of ${r9.drop_median.toFixed(3)}. This is a change in the model's score only.`, tag(sup ? 'S' : 'W', sup ? 'Supported (model score only)' : 'Partly supported')]);
    cl.push(['Combining saliency analysis with codon-based editing identifies possible rescue mutations.', 'Research question 5',
      `The notebook engine without variant-site codons lowers the score by a median of ${n2.drop_median.toFixed(3)} and flips ${pc(n2.pct_flip, 0)} of calls, against ${r9.drop_median.toFixed(3)} for random best-of-9. Guided engines score more candidates, and none of the rescues is biologically validated.`, tag('W', 'Partly supported')]);
  }
  cl.push(['Silent edits provide a safer approach for studying potential genetic modifications in silico.', 'Research question 4 · Risk and safety',
    'Edits are generated and scored in silico, and the protein is unchanged by construction. Effects on splicing or gene expression are not modelled and no experimental data is attached. The document itself says silent edits still need experimental verification.', tag('N', 'Not testable here')]);
  cl.push(['The 20-epoch 1D CNN + Bi-LSTM run reached about 77 val_auc.', 'Presentation script, Analysis', `The notebook log's best validation AUC is ${bestV.vaAUC.toFixed(4)} (epoch ${bestV.e}). Recomputed from the checkpoint on the validation split: ${D.auc.toFixed(4)}.`, tag('S', 'Reproduced')]);
  if (bn) cl.push(['The baseline simply stopped training too early (under-convergence).', 'Presentation script, Analysis',
    `The first notebook printed validation accuracy of ${pc(bn[0][0].val_acc)} on every one of its ${bn[0].length} epochs, about the share of the majority class, and a second run is cut off after ${bn[1].length} of ${bn[1][0].of} epochs. The log shows a model that never learned. It does not show why, and it prints no AUC.`, tag('W', 'Consistent with the log')]);
  if (E) cl.push(['The 100 bp window is a structural limitation, because short views can obscure long-range genomic context.', 'Presentation script, Analysis',
    `Masking everything outside the central 50 bp lowers test AUC from ${E.ablation.rows[0].auc.toFixed(3)} to ${E.ablation.rows[2].auc.toFixed(3)}, so the outer flanks add little for this model. Longer windows were never trained, so the claim itself is not tested.`, tag('N', 'Not tested here')]);
  cl.push(['LSTM models produce false positives and false negatives, so the tool is a research guide, not a diagnostic system.', 'Risk and safety', `At threshold ${M.thr} on the test split: ${T.fp.toLocaleString()} false positives (${pc(T.fp / (T.fp + T.tn), 0)} of benign windows) and ${T.fn.toLocaleString()} false negatives (${pc(T.fn / (T.fn + T.tp), 0)} of pathogenic windows).`, tag('S', 'Observed')]);
  cl.push(['Bias in the training data may limit use on other populations or species.', 'Risk and safety', 'Only the ExomeBench splits are attached, so no other population or species could be tested.', tag('N', 'Not testable here')]);
  cl.push(['Presentation demo: the pathogenic example scored about 0.48 and a rescue brought it to 0.45 after 9 candidates. The benign example went from about 24% to 22%.', 'Presentation script, Model Demo', 'The sequences and the model that produced these figures are not in the attached files, so they cannot be reproduced. Live results for real test sequences are on Overview.', tag('X', 'Cannot be reproduced')]);
  cl.push(['Concept brief table: original 88% (high risk), rescued 12% (low risk).', 'Concept brief', 'The brief labels this as an example of the layout. It is not a measured result, and nothing here reproduces it.', tag('N', 'Illustrative only')]);
  cl.push(['Humans share about 99.6% of their genome sequence with the reference, and the 0.4% difference includes millions of variants.', 'Rationale', 'External statistic from the NHGRI fact sheet cited in the proposal. Not computed here.', tag('N', 'External citation')]);
  table($('claims'), [{ k: 'c', h: 'Claim in the document', f: r => `${r.c}<span class="src">${r.s}</span>` }, { k: 's', h: 'Source', cls: 'hide', f: () => '' }, { k: 'e', h: 'Evidence in this demo', f: r => r.e }, { k: 't', h: 'Status', f: r => r.t }]
    .filter(c => c.k !== 's'), cl.map(x => ({ c: x[0], s: x[1], e: x[2], t: x[3] })), { sort: 'none', limit: 40 });
  $('claims').querySelector('.tbl').classList.add('tall', 'claims'); $('claims').querySelectorAll('th').forEach(th => th.onclick = null);

  // proposal vs as built
  const mrows = [['Task and labels', 'Pathogenic Variant task of ExomeBench. 100 bp windows around mutations. Severity 0 and 1 are benign, 2 and 3 are pathogenic.', 'Same. Label of 2 or more is pathogenic. The official train, validation and test splits are used.'],
    ['Encoding', 'One-hot, 100 × 4. A=[1,0,0,0], C=[0,1,0,0], G=[0,0,1,0], T=[0,0,0,1].', 'One-hot plus a fifth channel, a Gaussian centred between bases 49 and 50, exp(−(j−49.5)²/200). Input is 5 × 100. Non-ACGT characters become all-zero vectors.'],
    ['Architecture', 'nn.LSTM(input 4, hidden 64, 2 layers, bidirectional), Dropout 0.3, Linear(128 → 1).', `1D CNN (Conv 5→64 kernel 7, Conv 64→96 kernel 5, BatchNorm, GELU), 1-layer BiLSTM (hidden 96), attention pooling, Linear(192 → 64), GELU, Linear(64 → 1). Dropout 0.35 in the head. ${M.params.toLocaleString()} parameters.`],
    ['Loss', 'nn.BCEWithLogitsLoss().', 'BCEWithLogitsLoss with pos_weight 1.377 (negatives divided by positives in the training split).'],
    ['Training', 'Train on a Colab GPU. No optimiser or schedule is specified.', 'AdamW, learning rate 3e-4, weight decay 1e-4, ReduceLROnPlateau (factor 0.5, patience 2), gradient clipping 1.0, batch 128, up to 20 epochs, early stopping with patience 5, seed 42. Best checkpoint by validation AUC (epoch 19).'],
    ['Decision threshold', 'Not specified.', `${M.thr}, chosen on the validation split to maximise MCC.`],
    ['Saliency', 'Absolute gradient of the output with respect to the input. Max-pool or sum across the 4 nucleotide channels, scaled to 0 to 1.', 'The notebook sums the absolute gradient over all 5 channels. This demo defaults to the proposal (sum over A,C,G,T) and offers max over A,C,G,T and the notebook\'s sum over 5 channels.'],
    ['Silent edit engine', 'Find the peak-saliency base, take its codon, try every synonymous codon, keep the lowest risk, and confirm the protein is unchanged.', 'The notebook tests every single-base synonymous edit among the 30 most salient positions and keeps the lowest ten. This demo offers the proposal\'s peak-codon engine, the notebook engine, and an extended multi-codon engine that goes beyond the document.'],
    ['Reading frame', 'Determine the reading-frame triplet.', 'The dataset gives no frame. The notebook asks for a frame offset (0, 1 or 2) and warns that the true frame is needed. This demo defaults to Auto, the frame with the fewest stop codons, and lets you pick one.'],
    ['Interface', 'Streamlit with st-annotated-text, a gauge or progress bar, a heatmap, and a before-and-after rescue panel.', 'FastAPI with PyTorch and a plain JavaScript frontend. Same content, not Streamlit. CPU inference.']];
  table($('methods'), [{ k: 'a', h: 'Item' }, { k: 'b', h: 'Proposal (document)' }, { k: 'c', h: 'As built (notebook and this demo)' }], mrows.map(r => ({ a: r[0], b: r[1], c: r[2] })), { sort: 'none', limit: 20 });
  $('methods').querySelector('.tbl').classList.add('tall', 'mtab'); $('methods').querySelectorAll('th').forEach(th => th.onclick = null);

  // data card
  if (E) { const d = E.data, sp = ['train', 'dev', 'test'], ln = (k, f) => `<div class="h">${k}</div>` + sp.map(s => `<div>${f(d[s])}</div>`).join('');
    $('dcard').innerHTML = `<div class="dgrid"><div class="h"></div><div class="h">train</div><div class="h">validation</div><div class="h">test</div>` +
      ln('Sequences', x => x.n.toLocaleString()) + ln('Raw class 0', x => x.raw[0].toLocaleString()) + ln('Raw class 1', x => x.raw[1].toLocaleString()) + ln('Raw class 2', x => x.raw[2].toLocaleString()) + ln('Raw class 3', x => x.raw[3].toLocaleString()) +
      ln('Pathogenic share', x => pc(x.pos)) + ln('Length', x => Object.keys(x.lengths).join(', ') + ' bp') + ln('Non-ACGT rows', x => x.non_acgt) + '</div>' +
      `<p class="fine">Source: cerebras/exome_bench, <i>pathogenic_variant</i>, as named in the proposal (Hugging Face, CC BY-NC 4.0). Counts are computed from the attached parquet files, because the document gives none. Preprocessing: uppercase, label of 2 or more becomes 1 (harmful), one-hot encoding, non-ACGT characters become zero vectors in training (this demo rejects them on input). The class balance differs between splits: ${pc(d.train.pos)} pathogenic in train, ${pc(d.dev.pos)} in validation, ${pc(d.test.pos)} in test. The Kaggle splice-junction link in the proposal notes is not used by the built model.</p>`; }
  $('lims').innerHTML = ['It is common for LSTM models to produce false positives and false negatives, so the tool should be a research guide for clinicians and not a diagnostic system. Predictions should be confirmed by official bioinformatics methods.', 'The heatmap lets a human check the AI\'s prediction, which reduces the black-box effect.', 'Performance depends on the diversity and quality of the training data. A biased dataset may not transfer to other populations or species.', 'Genomic sequences are sensitive, so the model and any data should be kept confidential and secure. In this demo, sequences are scored by the local server on this computer. They are not stored or sent to other services.', 'Silent edits still require experimental verification, because even silent mutations can affect splicing or gene expression.', 'The 100 bp window limits long-range genomic context.'].map(t => `<li>${t}</li>`).join('');
  $('next').innerHTML = ['Explore longer sequence windows beyond 100 base pairs.', 'Fine-tune hyperparameters: learning rates, layer size and dropout.', 'Use pre-trained genomic models to push accuracy higher.'].map(t => `<li>${t}</li>`).join('');
  $('road').innerHTML = '<div class="tbl"><table class="mtab"><thead><tr><th>Week</th><th>Phase</th><th>Key tasks</th></tr></thead><tbody><tr><td>Week 1</td><td>Data and model</td><td>Load dataset, build PyTorch DataLoader, train Bi-LSTM model on Colab GPU.</td></tr><tr><td>Week 2</td><td>Saliency and rescue logic</td><td>Implement PyTorch gradient saliency extractor and write silent edit codon logic.</td></tr><tr><td>Week 3</td><td>UI and refinement</td><td>Build Streamlit interface, connect model inference, and build demo presets.</td></tr></tbody></table></div>';
  const L = (t, u) => `<li>${t} <a href="${u}" target="_blank" rel="noopener">${u}</a></li>`;
  $('refs').innerHTML = L('Cerebras. (2025). Cerebras/exome_bench: Datasets at Hugging Face [Dataset]. Hugging Face.', 'https://huggingface.co/datasets/cerebras/exome_bench') + L('Chung, K. (2021, October 26). Explainable AI: How to implement saliency maps. Coders Kitchen.', 'https://www.coderskitchen.com/explainable-ai-how-to-implement-saliency-maps/') +
    L('Landrum, M. J., et al. (2018). ClinVar: Improving access to variant interpretations and supporting evidence. Nucleic Acids Research, 46(D1), D1062–D1067.', 'https://doi.org/10.1093/nar/gkx1153') + L('National Human Genome Research Institute. (2025). Human genomic variation. National Institutes of Health.', 'https://www.genome.gov/about-genomics/educational-resources/fact-sheets/human-genomic-variation') +
    L('National Library of Medicine. (n.d.). Article available through PubMed Central (PMC10813300). PubMed Central.', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10813300/') + L('Springer Nature. (2025). Article available through SpringerLink.', 'https://link.springer.com/article/10.1186/s40246-025-00811-z');
}

/* ================= wiring ================= */
async function run() {
  const b = $('run'); b.classList.add('loading'); b.disabled = true; b.querySelector('.t').textContent = 'Analysing…';
  try { hideErr(); renderResult(await api('/api/predict', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sequence: $('seq').value, frame: +$('frame').value, mode: $('mode').value, saliency: $('agg').value, exclude_centre: $('exc').checked }) })); }
  catch (e) { showErr(e.message); }
  b.classList.remove('loading'); b.disabled = false; b.querySelector('.t').textContent = 'Run prediction';
}
$('run').onclick = run;
['frame', 'mode', 'agg', 'exc'].forEach(id => $(id).onchange = () => $('seq').value.trim() && run());
function pick(i) {
  document.querySelectorAll('.chip').forEach((c, k) => c.classList.toggle('on', k === i));
  $('seq').value = S.samples[i].seq; run();
}
function view() {
  const t = (location.hash || '#overview').slice(1); S.view = document.getElementById(t) ? t : 'overview';
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === S.view));
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.t === S.view)); untip();
}
addEventListener('hashchange', view);
$('seq').addEventListener('input', () => document.querySelectorAll('.chip').forEach(c => c.classList.remove('on')));
$('seq').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) run(); });

(async function init() {
  buildHelix(); view(); drawHelix(null); requestAnimationFrame(loop);
  try {
    const [h, M, smp] = await Promise.all([api('/api/health'), api('/api/metrics'), api('/api/samples')]);
    S.metrics = M; S.samples = smp; S.thr = h.threshold;
    $('dot').className = 'dot ok'; $('statusTxt').textContent = `Model loaded · ${(h.params / 1000).toFixed(0)}k params`;
    $('samples').innerHTML = smp.map((s, i) => `<button class="chip" data-i="${i}">${s.name}<small>true: ${s.label ? 'pathogenic' : 'benign'} · test row ${s.row}</small></button>`).join('');
    document.querySelectorAll('.chip').forEach(c => c.onclick = () => pick(+c.dataset.i));
    renderBench(M);
    let E = null; try { E = await api('/api/extras'); } catch (e) { /* extras are optional; the sections say so */ }
    S.extras = E; renderExtras(M, E); renderProject(M, E);
    $('benchLede').insertAdjacentHTML('beforeend', ` The presentation script reports about 77 val_auc after 20 epochs. This checkpoint's validation AUC is <b>${M.dev.auc.toFixed(4)}</b>.`);
    pick(0);
  } catch (e) { $('dot').className = 'dot bad'; $('statusTxt').textContent = 'Backend offline'; $('lede').textContent = ''; showErr(e.message); }
})();
