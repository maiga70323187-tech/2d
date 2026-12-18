/* Pixanim – éditeur : données, rendu, saisie, outils, historique */
'use strict';
(function (PA) {
  const { $, $$, clamp, uid, icon, makeCanvas, toast } = PA;
  const FLAT_MAX = 640, HIST_MAX = 40, CELL_LRU = 36;

  const E = PA.E = {
    proj: null, cells: new Map(), fi: 0, li: 0, tool: 'brush', showOpts: false,
    color: '#1B1B1B', brushId: 'pen', eraserId: 'e-hard',
    opts: {
      brush: {}, eraser: {}, fill: { tol: 20, all: true }, lasso: { mode: 'free' },
      text: { font: 'Patrick Hand', size: 64 }, shape: { type: 'line', fill: false, center: false, eq: false }, stabilizer: 0.25, stylusOnly: false, simPressure: true
    },
    view: { s: 1, r: 0, tx: 0, ty: 0, fit: 1 }, moveMode: false,
    hist: [], fut: [], flats: new Map(), flatScale: 1, floating: null, guide: null, clip: null,
    playing: false, dirtyMeta: false, pendingDel: new Set()
  };
  const ckey = (fid, lid) => E.proj.id + '/' + fid + '/' + lid;
  const curFrame = () => E.proj.frames[E.fi];
  const curLayer = () => E.proj.layers[E.li];
  E.ckey = ckey; E.curFrame = curFrame; E.curLayer = curLayer;

  /* ======================= Réglages persistants ======================= */
  function loadPrefs() {
    try { const p = JSON.parse(localStorage.getItem('pixanim.prefs')); if (p) { Object.assign(E.opts, p.opts || {}); E.color = p.color || E.color; E.brushId = p.brushId || E.brushId; E.eraserId = p.eraserId || E.eraserId; } } catch (e) { }
    for (const b of [...PA.Brushes.list, ...PA.Brushes.erasers]) {
      const tgt = b.id.startsWith('e-') ? E.opts.eraser : E.opts.brush;
      if (!tgt[b.id]) tgt[b.id] = { size: b.size[2], op: b.op };
    }
  }
  E.savePrefs = PA.debounce(() => { try { localStorage.setItem('pixanim.prefs', JSON.stringify({ opts: E.opts, color: E.color, brushId: E.brushId, eraserId: E.eraserId })); } catch (e) { } }, 400);
  E.brushSet = () => E.tool === 'eraser' ? E.opts.eraser[E.eraserId] : E.opts.brush[E.brushId];
  E.brush = () => PA.Brushes.byId[E.tool === 'eraser' ? E.eraserId : E.brushId];

  /* ======================= Cellules (calque × image) ======================= */
  function cell(fid, lid) { return E.cells.get(ckey(fid, lid)); }
  async function ensureCanvas(fid, lid) {
    const c = cell(fid, lid); if (!c) return null;
    c.used = performance.now();
    if (c.cv) return c.cv;
    if (c.loading) return c.loading;
    c.loading = (async () => {
      const cv = makeCanvas(E.proj.w, E.proj.h);
      try { const bmp = await createImageBitmap(c.blob); cv.getContext('2d').drawImage(bmp, 0, 0); bmp.close && bmp.close(); } catch (e) { console.warn('décodage', e); }
      c.cv = cv; c.loading = null; return cv;
    })();
    return c.loading;
  }
  async function ensureFrame(fid) { await Promise.all(E.proj.layers.map(l => ensureCanvas(fid, l.id))); if (PA.Vec) await PA.Vec.loadFrame(fid); evict(); }
  E.ensureFrame = ensureFrame;
  function evict() {
    const loaded = [...E.cells.entries()].filter(([, c]) => c.cv && !c.dirty && c.blob);
    if (loaded.length <= CELL_LRU) return;
    const cur = curFrame() && curFrame().id;
    loaded.sort((a, b) => (a[1].used || 0) - (b[1].used || 0));
    for (const [k, c] of loaded.slice(0, loaded.length - CELL_LRU)) if (!k.includes('/' + cur + '/')) c.cv = null;
    if (PA.Vec && cur) PA.Vec.evict(cur);
  }
  /* Écriture directe en pixels dans une cellule. Une cellule à traits vectoriels redevient une simple image
     (les outils qui connaissent les traits passent par PA.Vec et E.cellCv). */
  function writable(fid, lid) {
    if (PA.Vec && E.vec.size && E.vec.has(PA.Vec.key(fid, lid))) PA.Vec.drop(fid, lid);
    return cellCv(fid, lid);
  }
  function cellCv(fid, lid) {
    const k = ckey(fid, lid); let c = E.cells.get(k);
    if (!c) { c = { cv: makeCanvas(E.proj.w, E.proj.h), blob: null, dirty: false }; E.cells.set(k, c); E.pendingDel.delete(k); }
    if (!c.cv) throw new Error('cellule non chargée');
    c.used = performance.now();
    return c.cv;
  }
  E.writable = writable; E.cellCv = cellCv;
  function touched(fid, lid) {
    const c = cell(fid, lid); if (c) { c.dirty = true; c.ver = (c.ver || 0) + 1; }
    invalidateFlat(fid); E.saveSoon();
  }
  E.touched = touched;
  function cloneCanvas(cv) { const n = makeCanvas(cv.width, cv.height); n.getContext('2d').drawImage(cv, 0, 0); return n; }
  E.cloneCanvas = cloneCanvas;

  /* ======================= Images aplaties (lecture, oignon, vignettes) ======================= */
  function invalidateFlat(fid) { E.flats.delete(fid); thumbSoon(fid); PA.Timeline && PA.Timeline.redrawSoon(); }
  E.invalidateFlat = invalidateFlat;
  async function getFlat(fid) {
    let f = E.flats.get(fid); if (f) return f;
    const P = E.proj, s = E.flatScale, cv = makeCanvas(P.w * s, P.h * s), c = cv.getContext('2d');
    c.imageSmoothingQuality = 'high';
    for (const L of P.layers) {
      if (!L.visible) continue;
      if (PA.Char && PA.Char.isChar(L)) { await PA.Char.ready(P, L); PA.Char.drawInto(c, P, L, fid, [cv.width / P.w, 0, 0, cv.height / P.h, 0, 0]); continue; }
      const k = ckey(fid, L.id), ce = E.cells.get(k); if (!ce) continue;
      let src = ce.cv; let tmp = null;
      if (!src) { if (!ce.blob) continue; tmp = await createImageBitmap(ce.blob); src = tmp; }
      c.globalAlpha = L.opacity; c.globalCompositeOperation = L.blend || 'source-over';
      c.drawImage(src, 0, 0, cv.width, cv.height); if (tmp && tmp.close) tmp.close();
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    E.flats.set(fid, cv); return cv;
  }
  E.getFlat = getFlat;
  async function ensureFlats(onProg) {
    const fr = E.proj.frames;
    for (let i = 0; i < fr.length; i++) { if (!E.flats.has(fr[i].id)) await getFlat(fr[i].id); if (onProg) onProg((i + 1) / fr.length); }
  }
  E.ensureFlats = ensureFlats;

  /* ======================= Arrière-plan ======================= */
  let bgCanvas = null, bgImg = null;
  const PAPERS = {
    white: { name: 'Blanc', color: '#FFFFFF' }, cream: { name: 'Crème', color: '#F7F1E3', grain: 10 },
    grey: { name: 'Gris clair', color: '#E6E6E8', grain: 6 }, kraft: { name: 'Kraft', color: '#D6B98C', grain: 22 },
    sketch: { name: 'Carnet', color: '#FBFAF6', grain: 14 }, lined: { name: 'Ligné', color: '#FDFDFB', lines: 'h' },
    squared: { name: 'Quadrillé', color: '#FDFDFB', lines: 'grid' }, dots: { name: 'Pointillé', color: '#FBFBF8', lines: 'dots' },
    night: { name: 'Nuit', color: '#1D2233', grain: 8 }, black: { name: 'Noir', color: '#111111' },
    sky: { name: 'Ciel', grad: ['#7EC8F2', '#DFF3FF'] }, sunset: { name: 'Couchant', grad: ['#FF8A5B', '#FFD6A5'] }
  };
  PA.PAPERS = PAPERS;
  function paintBackground(c, w, h, bg, img) {
    if (!bg || bg.type === 'transparent') return;
    if (bg.type === 'color') { c.fillStyle = bg.color; c.fillRect(0, 0, w, h); return; }
    if (bg.type === 'image' && img) {
      c.fillStyle = '#fff'; c.fillRect(0, 0, w, h);
      const s = Math.max(w / img.width, h / img.height); c.drawImage(img, (w - img.width * s) / 2, (h - img.height * s) / 2, img.width * s, img.height * s); return;
    }
    const p = PAPERS[bg.paper] || PAPERS.white;
    if (p.grad) { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, p.grad[0]); g.addColorStop(1, p.grad[1]); c.fillStyle = g; c.fillRect(0, 0, w, h); return; }
    c.fillStyle = p.color; c.fillRect(0, 0, w, h);
    if (p.grain) {
      const n = Math.floor(w * h / 18), rnd = (() => { let s = 12345; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); })();
      for (let i = 0; i < n; i++) { const v = rnd(); c.fillStyle = v > 0.5 ? `rgba(255,255,255,${p.grain / 400})` : `rgba(0,0,0,${p.grain / 500})`; c.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.5, 1 + rnd() * 1.5); }
    }
    if (p.lines) {
      const step = Math.round(h / 18); c.strokeStyle = 'rgba(90,140,200,.35)'; c.fillStyle = 'rgba(90,140,200,.45)'; c.lineWidth = Math.max(1, h / 720);
      if (p.lines === 'dots') { for (let y = step; y < h; y += step) for (let x = step; x < w; x += step) { c.beginPath(); c.arc(x, y, Math.max(1.2, h / 500), 0, 7); c.fill(); } }
      else {
        c.beginPath(); for (let y = step; y < h; y += step) { c.moveTo(0, y); c.lineTo(w, y); }
        if (p.lines === 'grid') for (let x = step; x < w; x += step) { c.moveTo(x, 0); c.lineTo(x, h); }
        c.stroke();
        if (p.lines === 'h') { c.strokeStyle = 'rgba(230,90,110,.45)'; c.beginPath(); c.moveTo(step * 2.2, 0); c.lineTo(step * 2.2, h); c.stroke(); }
      }
    }
  }
  PA.paintBackground = paintBackground;
  async function buildBackground() {
    const P = E.proj; bgImg = null;
    if (P.bg.type === 'image' && P.bg.image) { try { bgImg = await PA.loadImage(P.bg.image); } catch (e) { } }
    bgCanvas = makeCanvas(P.w, P.h); paintBackground(bgCanvas.getContext('2d'), P.w, P.h, P.bg, bgImg);
    E.bgCanvas = bgCanvas; E.flats.clear(); redraw(); drawStrip();
  }
  E.buildBackground = buildBackground;
  let checker = null;
  function checkerPattern(c) {
    if (!checker) { const t = makeCanvas(16, 16), x = t.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#ddd'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8); checker = t; }
    return c.createPattern(checker, 'repeat');
  }

  /* ======================= Vue (zoom / rotation / déplacement) ======================= */
  const view = $('#view'); let vctx = null, dpr = 1, VW = 0, VH = 0;
  function resize() {
    const r = $('#stage').getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1);
    const firstFit = !VW;
    VW = r.width; VH = r.height; view.width = Math.round(VW * dpr); view.height = Math.round(VH * dpr);
    vctx = view.getContext('2d');
    if (E.proj && (firstFit || E.view.auto)) fitView();
    redraw();
  }
  function fitView() {
    const P = E.proj; if (!P || !VW) return;
    const s = Math.min((VW - 16) / P.w, (VH - 16) / P.h);
    Object.assign(E.view, { s, r: 0, tx: (VW - P.w * s) / 2, ty: (VH - P.h * s) / 2, fit: s, auto: true });
    $('#resetView').hidden = true; redraw();
  }
  E.fitView = fitView;
  const toDoc = (sx, sy) => { const v = E.view, dx = sx - v.tx, dy = sy - v.ty, c = Math.cos(-v.r), s = Math.sin(-v.r); return { x: (dx * c - dy * s) / v.s, y: (dx * s + dy * c) / v.s }; };
  const toScr = (x, y) => { const v = E.view, c = Math.cos(v.r), s = Math.sin(v.r); return { x: v.tx + (x * c - y * s) * v.s, y: v.ty + (x * s + y * c) * v.s }; };
  E.toDoc = toDoc; E.toScr = toScr;
  function setDocTransform(c) { const v = E.view, cs = Math.cos(v.r) * v.s * dpr, sn = Math.sin(v.r) * v.s * dpr; c.setTransform(cs, sn, -sn, cs, v.tx * dpr, v.ty * dpr); }
  /* document → pixels CSS de la vue (points de pose du calque personnage) ; docMatrix : document → pixels du canevas */
  E.viewMatrix = () => { const v = E.view, cs = Math.cos(v.r) * v.s, sn = Math.sin(v.r) * v.s; return [cs, sn, -sn, cs, v.tx, v.ty]; };
  const docMatrix = () => E.viewMatrix().map(x => x * dpr);

  let badgeT;
  function badge(txt) { const b = $('#infoBadge'); b.textContent = txt; b.hidden = false; clearTimeout(badgeT); badgeT = setTimeout(() => (b.hidden = true), 1400); }
  E.badge = badge;
  function viewBadge() { const v = E.view; badge(`${Math.round(v.s / v.fit * 100)}% x:${Math.round(v.tx)} y:${Math.round(v.ty)} ${((v.r * 180 / Math.PI) % 360 + 360) % 360 | 0}°`); $('#resetView').hidden = false; }

  /* ======================= Rendu ======================= */
  let rq = false;
  function redraw() { if (!rq) { rq = true; requestAnimationFrame(render); } }
  E.redraw = redraw;
  const tintCache = new Map();
  function tinted(flat, color, fid) {
    const k = fid + color; let t = tintCache.get(k);
    if (t && t.src === flat) return t.cv;
    const cv = makeCanvas(flat.width, flat.height), c = cv.getContext('2d');
    c.drawImage(flat, 0, 0); c.globalCompositeOperation = 'source-in'; c.fillStyle = color; c.fillRect(0, 0, cv.width, cv.height);
    tintCache.set(k, { cv, src: flat }); if (tintCache.size > 24) tintCache.delete(tintCache.keys().next().value);
    return cv;
  }
  let work = null;
  function render() {
    rq = false; if (!vctx || !E.proj) return;
    const c = vctx, P = E.proj;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#232326'; c.fillRect(0, 0, view.width, view.height);
    setDocTransform(c);
    c.save(); c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 12 * dpr; c.fillStyle = P.bg.type === 'transparent' ? checkerPattern(c) : '#fff'; c.fillRect(0, 0, P.w, P.h); c.restore();
    c.save(); c.beginPath(); c.rect(0, 0, P.w, P.h); c.clip();
    if (bgCanvas && P.bg.type !== 'transparent' && P.bgVisible !== false) c.drawImage(bgCanvas, 0, 0);
    const fr = curFrame();
    if (E.playing) {
      const f = E.flats.get(P.frames[E.playFrame].id); if (f) c.drawImage(f, 0, 0, P.w, P.h);
      c.restore(); return;
    }
    // Pelure d'oignon
    const on = P.onion;
    if (on.on) {
      const draw = (k, dir) => {
        const idx = E.fi + dir * k; if (idx < 0 || idx >= P.frames.length) return;
        const fid = P.frames[idx].id, flat = E.flats.get(fid);
        if (!flat) { getFlat(fid).then(redraw); return; }
        c.globalAlpha = on.opacity * (1 - (k - 1) / (dir < 0 ? on.prev : on.next) * 0.55);
        c.drawImage(on.tint ? tinted(flat, dir < 0 ? on.prevColor : on.nextColor, fid) : flat, 0, 0, P.w, P.h);
      };
      for (let k = on.prev; k >= 1; k--) draw(k, -1);
      for (let k = on.next; k >= 1; k--) draw(k, 1);
      c.globalAlpha = 1;
    }
    // Calques
    P.layers.forEach((L, i) => {
      if (!L.visible) return;
      if (PA.Char && PA.Char.isChar(L)) { PA.Char.drawView(c, P, L, E.fi, docMatrix(), redraw); return; }
      const ce = cell(fr.id, L.id); let src = ce && ce.cv;
      if (ce && !ce.cv) { ensureCanvas(fr.id, L.id).then(redraw); }
      const active = i === E.li && stroke;
      if (active && stroke.eraser) {
        if (!work || work.width !== P.w || work.height !== P.h) work = makeCanvas(P.w, P.h);
        const w = work.getContext('2d'); w.globalCompositeOperation = 'source-over'; w.globalAlpha = 1; w.clearRect(0, 0, P.w, P.h);
        if (src) w.drawImage(src, 0, 0);
        w.globalCompositeOperation = 'destination-out'; w.globalAlpha = stroke.opacity; w.drawImage(strokeCv, 0, 0);
        src = work;
      }
      c.globalAlpha = L.opacity; c.globalCompositeOperation = L.blend || 'source-over';
      if (src) c.drawImage(src, 0, 0);
      if (active && !stroke.eraser) { c.globalAlpha = L.opacity * stroke.opacity; c.drawImage(strokeCv, 0, 0); }
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    });
    // Objet flottant (sélection, texte, image collée)
    const F = E.floating;
    if (F) { c.save(); c.translate(F.cx, F.cy); c.rotate(F.rot); c.scale(F.sx * (F.fx ? -1 : 1), F.sy * (F.fy ? -1 : 1)); c.drawImage(F.cv, -F.w / 2, -F.h / 2); c.restore(); }
    // Grille
    const G = P.grid;
    if (G.on) {
      c.globalAlpha = G.opacity; c.strokeStyle = G.color; c.lineWidth = 1 / E.view.s; c.beginPath();
      for (let x = G.size; x < P.w; x += G.size) { c.moveTo(x, 0); c.lineTo(x, P.h); }
      for (let y = G.size; y < P.h; y += G.size) { c.moveTo(0, y); c.lineTo(P.w, y); }
      c.stroke(); c.globalAlpha = 1;
    }
    c.restore();
    // Repères à l'écran
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (F) drawFloatingUI(c, F);
    if (E.guide) drawGuide(c);
    if (PA.Char) PA.Char.drawHandles(c);
    if (lassoPath && lassoPath.length > 1) {
      c.setLineDash([6, 5]); c.lineWidth = 1.5; c.strokeStyle = '#ff5277'; c.beginPath();
      lassoPath.forEach((p, i) => { const s = toScr(p.x, p.y); i ? c.lineTo(s.x, s.y) : c.moveTo(s.x, s.y); });
      if (E.opts.lasso.mode === 'rect') c.closePath(); c.stroke(); c.setLineDash([]);
    }
    if (E.tool === 'sculpt' && PA.Sculpt) PA.Sculpt.drawUI(c, hover);
    if (E.tool === 'skel' && PA.Skel) PA.Skel.drawUI(c);
    if (hover && !stroke && (E.tool === 'brush' || E.tool === 'eraser')) {
      const r = (E.brushSet().size / 2) * E.view.s; c.beginPath(); c.arc(hover.x, hover.y, Math.max(2, r), 0, 7);
      c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1.5; c.stroke(); c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 0.75; c.stroke();
    }
  }

  /* ======================= Historique ======================= */
  function push(entry) { E.hist.push(entry); if (E.hist.length > HIST_MAX) E.hist.shift(); E.fut.length = 0; updateUndo(); }
  E.push = push;
  async function undo() { const h = E.hist.pop(); if (!h) return; await commitFloating(); await h.undo(); E.fut.push(h); updateUndo(); redraw(); }
  async function redo() { const h = E.fut.pop(); if (!h) return; await commitFloating(); await h.redo(); E.hist.push(h); updateUndo(); redraw(); }
  E.undo = undo; E.redo = redo;
  function updateUndo() { $('#eUndo').disabled = !E.hist.length; $('#eRedo').disabled = !E.fut.length; }
  E.updateUndo = updateUndo;
  E.clearHistory = () => { E.hist.length = 0; E.fut.length = 0; updateUndo(); };
  function pixelEntry(fid, lid, x, y, before, after) {
    const apply = async (img) => {
      const idx = E.proj.frames.findIndex(f => f.id === fid); if (idx < 0) return;
      if (idx !== E.fi) await gotoFrame(idx, true);
      await ensureFrame(fid); const cv = writable(fid, lid); cv.getContext('2d').putImageData(img, x, y); touched(fid, lid);
    };
    return { undo: () => apply(before), redo: () => apply(after) };
  }
  E.pixelEntry = pixelEntry;
  function region(box) {
    const P = E.proj; const x = clamp(Math.floor(box.x0), 0, P.w), y = clamp(Math.floor(box.y0), 0, P.h);
    const x1 = clamp(Math.ceil(box.x1), 0, P.w), y1 = clamp(Math.ceil(box.y1), 0, P.h);
    return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
  }
  /* Applique fn(ctx) sur le calque actif avec enregistrement de l'historique de la zone touchée */
  function editLayer(box, fn) {
    const fr = curFrame(), L = curLayer(), rg = region(box); if (!rg) return;
    if (PA.Vec && PA.Vec.editBase(fr.id, L.id, rg, fn)) return; // cellule à traits : sur le fond, sous les traits
    const cv = writable(fr.id, L.id), c = cv.getContext('2d');
    const before = c.getImageData(rg.x, rg.y, rg.w, rg.h);
    c.save(); fn(c); c.restore();
    const after = c.getImageData(rg.x, rg.y, rg.w, rg.h);
    push(pixelEntry(fr.id, L.id, rg.x, rg.y, before, after)); touched(fr.id, L.id); redraw();
  }
  E.editLayer = editLayer;

  /* ======================= Saisie (pointeurs, gestes) ======================= */
  const pts = new Map(); let gesture = null, stroke = null, strokeCv = null, hover = null, action = null, lassoPath = null, penSeen = false;
  E.isStroking = () => !!stroke;
  function rel(e) { const r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function pressure(e) { if (e.pointerType === 'pen') return e.pressure || 0.5; return 1; }

  view.addEventListener('pointerdown', async e => {
    if (E.playing) { E.stop(); return; }
    closePopover();
    if (e.pointerType === 'pen') penSeen = true;
    try { view.setPointerCapture(e.pointerId); } catch (err) { }
    const p = rel(e); pts.set(e.pointerId, { ...p, x0: p.x, y0: p.y, t0: performance.now() });
    hover = null;
    if (pts.size === 2 || (pts.size === 1 && (e.button === 1 || E.moveMode || spaceDown || (E.opts.stylusOnly && penSeen && e.pointerType === 'touch')))) {
      cancelAction(); startGesture(); return;
    }
    if (pts.size >= 3) { if (gesture) gesture.max = Math.max(gesture.max, pts.size); return; }
    if (e.button === 2) return;
    const id = e.pointerId, tok = { off: false }; pending = tok;
    beginAction(e, p).then(a => {
      if (pending === tok) pending = null;
      if (!a) return;
      if (gesture || tok.off) { a.cancel && a.cancel(); return; }
      if (!pts.has(id)) { const r = released.get(id) || p; a.up && a.up(r, e); return; } // relâché pendant le chargement
      action = a;
    });
  });
  let pending = null; const released = new Map();
  view.addEventListener('pointermove', e => {
    const p = rel(e);
    if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse') { hover = p; redraw(); } return; }
    Object.assign(pts.get(e.pointerId), p);
    if (gesture) { moveGesture(); return; }
    if (action && action.move) {
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of (evs.length ? evs : [e])) action.move(rel(ev), ev);
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    released.set(e.pointerId, rel(e)); if (released.size > 20) released.clear();
    pts.delete(e.pointerId);
    if (gesture) {
      if (!pts.size) {
        const quick = performance.now() - gesture.t < 280 && gesture.moved < 12;
        if (quick && gesture.max === 2 && !gesture.single) undo();
        else if (quick && gesture.max >= 3) redo();
        gesture = null;
      } else startGesture(true);
      return;
    }
    if (action && action.up) { const a = action; action = null; a.up(rel(e), e); }
    action = null;
  };
  view.addEventListener('pointerup', up); view.addEventListener('pointercancel', e => { if (action && action.cancel) action.cancel(); action = null; up(e); });
  view.addEventListener('pointerleave', () => { hover = null; redraw(); });
  view.addEventListener('contextmenu', e => e.preventDefault());
  view.addEventListener('wheel', e => {
    e.preventDefault(); const p = rel(e), v = E.view;
    const mouseWheel = e.deltaMode !== 0 || (!e.deltaX && Math.abs(e.deltaY) >= 50);
    if (e.ctrlKey || e.metaKey || (mouseWheel && !e.shiftKey)) {
      const dy = e.deltaMode ? e.deltaY * 40 : e.deltaY;
      zoomAt(p, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0015)));
    } else { v.tx -= e.deltaX || (e.shiftKey ? e.deltaY : 0); v.ty -= e.shiftKey ? 0 : e.deltaY; }
    v.auto = false; viewBadge(); redraw();
  }, { passive: false });
  function zoomAt(p, k) {
    const v = E.view, d = toDoc(p.x, p.y); v.s = clamp(v.s * k, v.fit * 0.1, v.fit * 40);
    const s = toScr(d.x, d.y); v.tx += p.x - s.x; v.ty += p.y - s.y;
  }
  E.zoomAt = zoomAt;
  function startGesture(keep) {
    const arr = [...pts.values()], v = E.view;
    const m = arr.length > 1 ? { x: (arr[0].x + arr[1].x) / 2, y: (arr[0].y + arr[1].y) / 2 } : { x: arr[0].x, y: arr[0].y };
    const d = arr.length > 1 ? Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) : 1;
    const a = arr.length > 1 ? Math.atan2(arr[1].y - arr[0].y, arr[1].x - arr[0].x) : 0;
    gesture = { m, d, a, n: arr.length, v: { ...v }, doc: toDoc(m.x, m.y), t: keep && gesture ? gesture.t : performance.now(), moved: keep && gesture ? gesture.moved : 0, max: Math.max(arr.length, keep && gesture ? gesture.max : 0), single: arr.length === 1 && !keep };
  }
  function moveGesture() {
    const arr = [...pts.values()], g = gesture, v = E.view;
    if (arr.length !== g.n) { startGesture(true); return; }
    const m = arr.length > 1 ? { x: (arr[0].x + arr[1].x) / 2, y: (arr[0].y + arr[1].y) / 2 } : { x: arr[0].x, y: arr[0].y };
    g.moved = Math.max(g.moved, Math.hypot(m.x - g.m.x, m.y - g.m.y));
    if (arr.length > 1) {
      const d = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y), a = Math.atan2(arr[1].y - arr[0].y, arr[1].x - arr[0].x);
      g.moved = Math.max(g.moved, Math.abs(d - g.d));
      v.s = clamp(g.v.s * d / g.d, v.fit * 0.1, v.fit * 40);
      let r = g.v.r + (a - g.a); const deg = ((r * 180 / Math.PI) % 360 + 360) % 360;
      if (deg < 4 || deg > 356) r = Math.round(r / (2 * Math.PI)) * 2 * Math.PI; // aimant à 0°
      v.r = r;
    }
    const s = toScr(g.doc.x, g.doc.y); v.tx += m.x - s.x; v.ty += m.y - s.y; v.auto = false;
    if (g.moved > 12) viewBadge();
    redraw();
  }
  function cancelAction() {
    if (action && action.cancel) action.cancel();
    if (pending) pending.off = true;
    action = null; lassoPath = null;
  }

  /* ---------- Démarrage d'une action selon l'outil ---------- */
  async function beginAction(e, p) {
    const d = toDoc(p.x, p.y);
    // 1. Poignées des guides
    if (E.guide && !E.guide.locked) { const a = guideHandleAction(p); if (a) return a; }
    // 2. Objet flottant
    if (E.floating) { const a = floatingAction(p, d); if (a) return a; await commitFloating(); return null; }
    if (E.mode === 'picker') return { up: () => pickColor(d) };
    const L = curLayer();
    if (E.tool === 'skel' && PA.Skel) { await ensureFrame(curFrame().id); if (PA.Skel.carry) await PA.Skel.carry(); return PA.Skel.action(e, d, p); }
    if (PA.Char && PA.Char.isChar(L)) return PA.Char.action(p, e);
    const needLayer = ['brush', 'eraser', 'fill', 'lasso', 'text', 'sculpt', 'shape'].includes(E.tool);
    if (needLayer && (L.locked || !L.visible)) { toast(L.locked ? 'Calque verrouillé' : 'Calque masqué'); return null; }
    await ensureFrame(curFrame().id);
    if (E.tool === 'brush' || E.tool === 'eraser') return strokeAction(e, d);
    if (E.tool === 'sculpt') return PA.Sculpt.action(e, d);
    if (E.tool === 'shape') return shapeAction(e, d);
    if (E.tool === 'fill') return { up: (q) => { const dd = toDoc(q.x, q.y); floodFill(Math.floor(dd.x), Math.floor(dd.y)); } };
    if (E.tool === 'lasso') return lassoAction(d);
    if (E.tool === 'text') return { up: () => PA.Tools.newText(d) };
    return null;
  }

  /* ---------- Trait ---------- */
  function strokeAction(e, d) {
    const P = E.proj; if (!strokeCv || strokeCv.width !== P.w || strokeCv.height !== P.h) strokeCv = makeCanvas(P.w, P.h);
    const sc = strokeCv.getContext('2d'); sc.setTransform(1, 0, 0, 1, 0, 0); sc.clearRect(0, 0, P.w, P.h);
    const set = E.brushSet(), br = E.brush(), eraser = E.tool === 'eraser';
    const G = E.guide; let snap = null, mirror = null;
    if (G) {
      if (G.type === 'mirror') mirror = PA.Guides.mirrorFn(G);
      else if (PA.Guides.dist(G, d) * E.view.s < 34) snap = PA.Guides.snapFn(G);
    }
    const s = new PA.Brushes.Stroke({ brush: br, ctx: sc, color: eraser ? '#000000' : E.color, size: set.size, opacity: set.op, stabilizer: E.opts.stabilizer, simPressure: E.opts.simPressure && e.pointerType !== 'pen', snap, mirror, record: !!PA.Vec });
    stroke = { s, eraser, opacity: set.op }; const fr = curFrame(), L = curLayer();
    s.begin(d.x, d.y, pressure(e), e.timeStamp); redraw();
    return {
      move(q, ev) { const dd = toDoc(q.x, q.y); s.move(dd.x, dd.y, pressure(ev), ev.timeStamp); redraw(); },
      up() {
        const box = s.end(); const st = stroke; stroke = null;
        // le trait est gardé point par point (sculptable) ; la gomme coupe les traits
        const vec = box && PA.Vec && fr === curFrame() && L === curLayer() && (st.eraser ? PA.Vec.erase(fr.id, L.id, s, st.opacity, strokeCv) : PA.Vec.addItems(fr.id, L.id, PA.Vec.fromStroke(s, st.opacity)));
        if (box && !vec) editLayer(box, c => { c.globalAlpha = st.opacity; c.globalCompositeOperation = st.eraser ? 'destination-out' : 'source-over'; c.drawImage(strokeCv, 0, 0); });
        redraw();
      },
      cancel() { stroke = null; redraw(); }
    };
  }

  /* ---------- Formes : ligne, ellipse, rectangle, losange (traits vectoriels, avec le pinceau choisi) ---------- */
  function shapeAction(e, d) {
    const P = E.proj; if (!strokeCv || strokeCv.width !== P.w || strokeCv.height !== P.h) strokeCv = makeCanvas(P.w, P.h);
    const sc = strokeCv.getContext('2d'), br = PA.Brushes.byId[E.brushId] || PA.Brushes.byId.pen, set = E.opts.brush[br.id], O = E.opts.shape;
    const fr = curFrame(), L = curLayer(); let items = [];
    stroke = { eraser: false, opacity: set.op };
    const build = (q, ev) => {
      items = PA.Vec.shape(O, d, q, ev && ev.shiftKey, { b: br.id, c: E.color, w: set.size, o: set.op });
      sc.setTransform(1, 0, 0, 1, 0, 0); sc.globalAlpha = 1; sc.globalCompositeOperation = 'source-over'; sc.clearRect(0, 0, P.w, P.h);
      for (const it of items) PA.Vec.render(sc, it);
      const t = O.type, dx = q.x - d.x, dy = q.y - d.y;
      if (items.length) badge(t === 'line' ? `${Math.round(Math.hypot(dx, dy))} px  ${Math.round(((Math.atan2(-dy, dx) * 180 / Math.PI) + 360) % 360)}°` : `${Math.round(Math.abs(dx) * (O.center ? 2 : 1))} × ${Math.round(Math.abs(dy) * (O.center ? 2 : 1))}`);
      redraw();
    };
    build(d);
    return {
      move(q, ev) { build(toDoc(q.x, q.y), ev); },
      up() { stroke = null; if (items.length && fr === curFrame() && L === curLayer()) PA.Vec.addItems(fr.id, L.id, items); redraw(); },
      cancel() { stroke = null; redraw(); }
    };
  }

  /* ---------- Pipette ---------- */
  async function pickColor(d) {
    E.mode = null; const P = E.proj, x = Math.floor(d.x), y = Math.floor(d.y);
    if (x < 0 || y < 0 || x >= P.w || y >= P.h) return;
    const c = makeCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    if (bgCanvas && P.bg.type !== 'transparent') c.drawImage(bgCanvas, -x, -y);
    await ensureFrame(curFrame().id);
    for (const L of P.layers) {
      if (!L.visible) continue;
      if (PA.Char && PA.Char.isChar(L)) { await PA.Char.ready(P, L); PA.Char.drawInto(c, P, L, curFrame().id, [1, 0, 0, 1, -x, -y]); continue; }
      const ce = cell(curFrame().id, L.id); if (ce && ce.cv) { c.globalAlpha = L.opacity; c.drawImage(ce.cv, -x, -y); c.globalAlpha = 1; }
    }
    const px = c.getImageData(0, 0, 1, 1).data;
    if (px[3] < 10) { toast('Aucune couleur ici'); return; }
    E.setColor(PA.rgbToHex(px[0], px[1], px[2])); toast('Couleur prélevée');
  }
  E.setColor = hex => { E.color = hex; E.savePrefs(); PA.UI && PA.UI.refreshOpts(); };

  /* ---------- Pot de peinture (remplissage par diffusion) ---------- */
  async function floodFill(x, y) {
    const P = E.proj; if (x < 0 || y < 0 || x >= P.w || y >= P.h) return;
    const fr = curFrame(), L = curLayer(), W = P.w, H = P.h;
    const ref = makeCanvas(W, H), rc = ref.getContext('2d', { willReadFrequently: true });
    if (E.opts.fill.all) for (const l of P.layers) {
      if (!l.visible) continue;
      if (PA.Char && PA.Char.isChar(l)) { await PA.Char.ready(P, l); PA.Char.drawInto(rc, P, l, fr.id, [1, 0, 0, 1, 0, 0]); continue; }
      const ce = cell(fr.id, l.id); if (ce && ce.cv) { rc.globalAlpha = l.opacity; rc.drawImage(ce.cv, 0, 0); rc.globalAlpha = 1; }
    }
    else { const ce = cell(fr.id, L.id); if (ce && ce.cv) rc.drawImage(ce.cv, 0, 0); }
    const d = rc.getImageData(0, 0, W, H).data, i0 = (y * W + x) * 4;
    const tr = d[i0], tg = d[i0 + 1], tb = d[i0 + 2], ta = d[i0 + 3], tol = E.opts.fill.tol * 2.55;
    const same = i => Math.abs(d[i] - tr) <= tol && Math.abs(d[i + 1] - tg) <= tol && Math.abs(d[i + 2] - tb) <= tol && Math.abs(d[i + 3] - ta) <= tol;
    const mask = new Uint8Array(W * H); const stack = [x, y];
    let x0 = W, y0 = H, x1 = 0, y1 = 0, count = 0;
    while (stack.length) {
      const sy = stack.pop(); let sx = stack.pop();
      let i = sy * W + sx;
      while (sx >= 0 && !mask[i] && same(i * 4)) { sx--; i--; }
      sx++; i++;
      let upOk = false, dnOk = false;
      while (sx < W && !mask[i] && same(i * 4)) {
        mask[i] = 1; count++;
        if (sx < x0) x0 = sx; if (sx > x1) x1 = sx; if (sy < y0) y0 = sy; if (sy > y1) y1 = sy;
        if (sy > 0) { const u = i - W; if (!mask[u] && same(u * 4)) { if (!upOk) { stack.push(sx, sy - 1); upOk = true; } } else upOk = false; }
        if (sy < H - 1) { const dn = i + W; if (!mask[dn] && same(dn * 4)) { if (!dnOk) { stack.push(sx, sy + 1); dnOk = true; } } else dnOk = false; }
        sx++; i++;
      }
    }
    if (!count) return;
    // dilatation d'1 px pour passer sous les bords anticrénelés
    const m2 = mask.slice();
    for (let yy = Math.max(0, y0 - 1); yy <= Math.min(H - 1, y1 + 1); yy++) for (let xx = Math.max(0, x0 - 1); xx <= Math.min(W - 1, x1 + 1); xx++) {
      const k = yy * W + xx; if (mask[k]) continue;
      if ((xx > 0 && mask[k - 1]) || (xx < W - 1 && mask[k + 1]) || (yy > 0 && mask[k - W]) || (yy < H - 1 && mask[k + W])) m2[k] = 1;
    }
    const bx = Math.max(0, x0 - 1), by = Math.max(0, y0 - 1), bw = Math.min(W - 1, x1 + 1) - bx + 1, bh = Math.min(H - 1, y1 + 1) - by + 1;
    const col = PA.hexToRgb(E.color);
    editLayer({ x0: bx, y0: by, x1: bx + bw, y1: by + bh }, c => {
      const img = c.getImageData(bx, by, bw, bh), o = img.data;
      for (let yy = 0; yy < bh; yy++) for (let xx = 0; xx < bw; xx++) {
        if (!m2[(by + yy) * W + bx + xx]) continue; const j = (yy * bw + xx) * 4;
        o[j] = col.r; o[j + 1] = col.g; o[j + 2] = col.b; o[j + 3] = 255;
      }
      c.putImageData(img, bx, by);
    });
  }

  /* ---------- Lasso ---------- */
  function lassoAction(d) {
    const rect = E.opts.lasso.mode === 'rect'; const start = d;
    lassoPath = [d];
    return {
      move(q) { const dd = toDoc(q.x, q.y); if (rect) lassoPath = [start, { x: dd.x, y: start.y }, dd, { x: start.x, y: dd.y }]; else lassoPath.push(dd); redraw(); },
      up() { const path = lassoPath; lassoPath = null; liftSelection(path); redraw(); },
      cancel() { lassoPath = null; redraw(); }
    };
  }
  function liftSelection(path) {
    if (!path || path.length < 3) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; path.forEach(p => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
    const rg = region({ x0, y0, x1, y1 }); if (!rg || rg.w < 2 || rg.h < 2) return;
    const fr = curFrame(), L = curLayer(), ce = cell(fr.id, L.id);
    if (!ce || !ce.cv) { toast('Rien à sélectionner sur ce calque'); return; }
    if (PA.Vec && PA.Vec.getSync(fr.id, L.id)) { // traits vectoriels : ils restent des traits (sculptables) une fois déplacés
      const F = PA.Vec.liftSel(fr.id, L.id, path); if (!F) { toast('Sélection vide'); return; }
      setFloating(F); return;
    }
    const src = ce.cv, sc = src.getContext('2d');
    const crop = makeCanvas(rg.w, rg.h), cc = crop.getContext('2d');
    cc.drawImage(src, -rg.x, -rg.y);
    cc.globalCompositeOperation = 'destination-in'; cc.beginPath(); path.forEach((p, i) => i ? cc.lineTo(p.x - rg.x, p.y - rg.y) : cc.moveTo(p.x - rg.x, p.y - rg.y)); cc.closePath(); cc.fill();
    // sélection vide ?
    const px = cc.getImageData(0, 0, rg.w, rg.h).data; let any = false; for (let i = 3; i < px.length; i += 16) if (px[i]) { any = true; break; }
    if (!any) { toast('Sélection vide'); return; }
    const before = sc.getImageData(0, 0, src.width, src.height);
    sc.save(); sc.beginPath(); path.forEach((p, i) => i ? sc.lineTo(p.x, p.y) : sc.moveTo(p.x, p.y)); sc.closePath(); sc.clip(); sc.clearRect(rg.x - 1, rg.y - 1, rg.w + 2, rg.h + 2); sc.restore();
    setFloating({ kind: 'sel', cv: crop, w: rg.w, h: rg.h, cx: rg.x + rg.w / 2, cy: rg.y + rg.h / 2, before, fid: fr.id, lid: L.id });
    touched(fr.id, L.id);
  }

  /* ======================= Objet flottant ======================= */
  function setFloating(F) {
    E.floating = Object.assign({ sx: 1, sy: 1, rot: 0, fx: false, fy: false }, F);
    if (!E.floating.fid) { E.floating.fid = curFrame().id; E.floating.lid = curLayer().id; }
    PA.UI && PA.UI.showActionBar('floating'); redraw();
  }
  E.setFloating = setFloating;
  function floatCorners(F) {
    const hw = F.w / 2 * F.sx, hh = F.h / 2 * F.sy, c = Math.cos(F.rot), s = Math.sin(F.rot);
    const P = (lx, ly) => toScr(F.cx + lx * c - ly * s, F.cy + lx * s + ly * c);
    return { tl: P(-hw, -hh), tr: P(hw, -hh), br: P(hw, hh), bl: P(-hw, hh), t: P(0, -hh), r: P(hw, 0), b: P(0, hh), l: P(-hw, 0), rot: P(0, -hh - 34 / E.view.s), c: P(0, 0) };
  }
  function drawFloatingUI(c, F) {
    const k = floatCorners(F);
    c.setLineDash([6, 5]); c.strokeStyle = '#ff5277'; c.lineWidth = 1.6; c.beginPath();
    [k.tl, k.tr, k.br, k.bl].forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.closePath(); c.stroke(); c.setLineDash([]);
    c.beginPath(); c.moveTo(k.t.x, k.t.y); c.lineTo(k.rot.x, k.rot.y); c.stroke();
    for (const n of ['tl', 'tr', 'br', 'bl', 't', 'r', 'b', 'l', 'rot']) { const p = k[n]; c.beginPath(); c.arc(p.x, p.y, n === 'rot' ? 7 : 5.5, 0, 7); c.fillStyle = '#ff5277'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke(); }
  }
  function floatingAction(p, d) {
    const F = E.floating, k = floatCorners(F);
    let hit = null; for (const n of ['rot', 'tl', 'tr', 'br', 'bl', 't', 'r', 'b', 'l']) if (Math.hypot(k[n].x - p.x, k[n].y - p.y) < 22) { hit = n; break; }
    const c = Math.cos(-F.rot), s = Math.sin(-F.rot);
    const local = q => { const dx = q.x - F.cx, dy = q.y - F.cy; return { x: dx * c - dy * s, y: dx * s + dy * c }; };
    const l0 = local(d); const inside = Math.abs(l0.x) <= F.w / 2 * F.sx + 4 / E.view.s && Math.abs(l0.y) <= F.h / 2 * F.sy + 4 / E.view.s;
    if (!hit && !inside) return null;
    const start = { ...F };
    return {
      move(q) {
        const dd = toDoc(q.x, q.y);
        if (!hit) { F.cx = start.cx + dd.x - d.x; F.cy = start.cy + dd.y - d.y; badge(`x:${Math.round(F.cx - F.w * F.sx / 2)} y:${Math.round(F.cy - F.h * F.sy / 2)}`); }
        else if (hit === 'rot') {
          let a = Math.atan2(dd.y - F.cy, dd.x - F.cx) + Math.PI / 2; const deg = a * 180 / Math.PI;
          const snapDeg = Math.round(deg / 45) * 45; if (Math.abs(deg - snapDeg) < 3) a = snapDeg * Math.PI / 180;
          F.rot = a; badge(`${(((a * 180 / Math.PI) % 360 + 360) % 360).toFixed(2)}°`);
        } else {
          const cc = Math.cos(-start.rot), ss = Math.sin(-start.rot), dx = dd.x - start.cx, dy = dd.y - start.cy;
          const lx = dx * cc - dy * ss, ly = dx * ss + dy * cc;
          if (hit.length === 2) { const k0 = Math.hypot(F.w / 2 * start.sx, F.h / 2 * start.sy), k1 = Math.hypot(lx, ly); const f = Math.max(0.02, k1 / k0); F.sx = start.sx * f; F.sy = start.sy * f; }
          else if (hit === 'l' || hit === 'r') F.sx = Math.max(0.02, Math.abs(lx) / (F.w / 2));
          else F.sy = Math.max(0.02, Math.abs(ly) / (F.h / 2));
          badge(`w:${Math.round(F.w * F.sx)} h:${Math.round(F.h * F.sy)}`);
        }
        redraw();
      },
      up() { redraw(); }
    };
  }
  async function commitFloating() {
    const F = E.floating; if (!F) return;
    E.floating = null; PA.UI && PA.UI.showActionBar(null);
    const fi = E.proj.frames.findIndex(f => f.id === F.fid); if (fi < 0) return;
    await ensureFrame(F.fid);
    if (PA.Vec && E.proj.layers.some(l => l.id === F.lid) && PA.Vec.commitFloat(F)) return;
    const cv = writable(F.fid, F.lid), c = cv.getContext('2d');
    const before = F.before || c.getImageData(0, 0, cv.width, cv.height);
    c.save(); c.translate(F.cx, F.cy); c.rotate(F.rot); c.scale(F.sx * (F.fx ? -1 : 1), F.sy * (F.fy ? -1 : 1)); c.drawImage(F.cv, -F.w / 2, -F.h / 2); c.restore();
    const after = c.getImageData(0, 0, cv.width, cv.height);
    push(pixelEntry(F.fid, F.lid, 0, 0, before, after)); touched(F.fid, F.lid); redraw();
  }
  E.commitFloating = commitFloating;
  async function dropFloating(keepDeleted) { // supprimer (sel : pixels retirés) ou annuler
    const F = E.floating; if (!F) return; E.floating = null; PA.UI && PA.UI.showActionBar(null);
    if (F.vb) { await ensureFrame(F.fid); if (PA.Vec.dropFloat(F, keepDeleted)) return; }
    if (F.kind === 'sel' && F.before) {
      await ensureFrame(F.fid); const cv = writable(F.fid, F.lid), c = cv.getContext('2d');
      if (keepDeleted) { const after = c.getImageData(0, 0, cv.width, cv.height); push(pixelEntry(F.fid, F.lid, 0, 0, F.before, after)); }
      else c.putImageData(F.before, 0, 0);
      touched(F.fid, F.lid);
    }
    redraw();
  }
  E.dropFloating = dropFloating;

  /* ======================= Guides ======================= */
  function drawGuide(c) {
    const G = E.guide, hs = PA.Guides.handles(G).map(h => ({ ...h, s: toScr(h.x, h.y) }));
    c.save(); c.setLineDash([7, 6]); c.strokeStyle = G.locked ? 'rgba(255,82,119,.55)' : '#ff5277'; c.lineWidth = 1.6; c.beginPath();
    PA.Guides.path(G, (x, y, move) => { const s = toScr(x, y); move ? c.moveTo(s.x, s.y) : c.lineTo(s.x, s.y); });
    c.stroke(); c.setLineDash([]);
    if (!G.locked) hs.forEach(h => { c.beginPath(); c.arc(h.s.x, h.s.y, 6, 0, 7); c.fillStyle = '#ff5277'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke(); });
    c.restore();
  }
  function guideHandleAction(p) {
    const G = E.guide, hs = PA.Guides.handles(G);
    const h = hs.find(h => { const s = toScr(h.x, h.y); return Math.hypot(s.x - p.x, s.y - p.y) < 24; });
    if (!h) return null;
    return { move(q) { const d = toDoc(q.x, q.y); PA.Guides.drag(G, h.id, d); redraw(); const info = PA.Guides.info(G); if (info) badge(info); } };
  }

  /* ======================= Navigation dans les images ======================= */
  async function gotoFrame(i, silent) {
    const P = E.proj; i = clamp(i, 0, P.frames.length - 1);
    if (E.floating && !silent) await commitFloating();
    E.fi = i; await ensureFrame(P.frames[i].id);
    redraw(); PA.UI && PA.UI.markStrip(); PA.Char && PA.Char.onFrame();
  }
  E.gotoFrame = gotoFrame;

  /* ======================= Bande d'images ======================= */
  const strip = $('#strip'); const thumbQ = new Set(); let thumbBusy = false;
  function thumbSoon(fid) { thumbQ.add(fid); if (!thumbBusy) setTimeout(runThumbs, 250); }
  async function runThumbs() {
    if (thumbBusy) return; thumbBusy = true;
    while (thumbQ.size) {
      const fid = thumbQ.values().next().value; thumbQ.delete(fid);
      const el = strip.querySelector(`[data-fid="${fid}"] canvas`); if (!el || !E.proj) continue;
      const flat = await getFlat(fid); const c = el.getContext('2d');
      c.clearRect(0, 0, el.width, el.height);
      if (bgCanvas && E.proj.bg.type !== 'transparent') c.drawImage(bgCanvas, 0, 0, el.width, el.height); else { c.fillStyle = '#fff'; c.fillRect(0, 0, el.width, el.height); }
      c.drawImage(flat, 0, 0, el.width, el.height);
      await PA.sleep(0);
    }
    thumbBusy = false;
  }
  function drawStrip() {
    const P = E.proj; if (!P) return;
    const h = 56, w = clamp(Math.round(h * P.w / P.h), 32, 120), dp = Math.min(2, devicePixelRatio || 1);
    strip.innerHTML = P.frames.map((f, i) => `<button class="fr${i === E.fi ? ' on' : ''}" data-fid="${f.id}" data-i="${i}" aria-label="Image ${i + 1}"><canvas width="${w * dp}" height="${h * dp}" style="width:${w}px"></canvas><i>${i + 1}</i></button>`).join('') +
      `<button class="fr add" id="addFrame" style="width:${w}px" aria-label="Ajouter une image">${icon('plus')}</button>`;
    P.frames.forEach(f => thumbQ.add(f.id)); runThumbs();
    markStripScroll(); PA.Timeline && PA.Timeline.redraw(); PA.Char && PA.Char.markKeys();
  }
  E.drawStrip = drawStrip;
  function markStripScroll() { const on = strip.querySelector('.fr.on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }
  E.markStripScroll = markStripScroll;

  /* ======================= Opérations sur les images ======================= */
  function snapshotFrameCells(fid) {
    return E.proj.layers.map(L => { const c = cell(fid, L.id); return c ? { lid: L.id, cv: c.cv ? cloneCanvas(c.cv) : null, blob: c.blob, vec: PA.Vec ? PA.Vec.snap(fid, L.id) : null } : null; }).filter(Boolean);
  }
  function restoreFrameCells(fid, snaps) {
    for (const s of snaps) { const k = ckey(fid, s.lid); E.cells.set(k, { cv: s.cv ? cloneCanvas(s.cv) : null, blob: s.blob, dirty: true }); E.pendingDel.delete(k); if (s.vec) PA.Vec.restore(fid, s.lid, s.vec); }
    invalidateFlat(fid);
  }
  function removeFrameCells(fid) { for (const L of E.proj.layers) { const k = ckey(fid, L.id); if (E.cells.has(k)) { E.cells.delete(k); E.pendingDel.add(k); } PA.Vec && PA.Vec.drop(fid, L.id); } E.flats.delete(fid); }
  async function insertFrame(at, snaps, rec = true, extra) {
    await commitFloating();
    const f = { id: uid(), ...(extra || {}) }; E.proj.frames.splice(at, 0, f);
    if (snaps) restoreFrameCells(f.id, snaps);
    if (rec) push({
      undo: async () => { const i = E.proj.frames.findIndex(x => x.id === f.id); removeFrameCells(f.id); E.proj.frames.splice(i, 1); E.fi = clamp(E.fi, 0, E.proj.frames.length - 1); afterFrames(); },
      redo: async () => { E.proj.frames.splice(at, 0, f); if (snaps) restoreFrameCells(f.id, snaps); E.fi = at; afterFrames(); }
    });
    E.fi = at; afterFrames(); return f;
  }
  // avec l'outil Squelette, « + » reprend l'image (dessin et squelette) : on pose aussitôt, sans redessiner
  E.addFrame = () => E.tool === 'skel' && PA.Skel && PA.Skel.get() ? E.duplicateFrame() : insertFrame(E.fi + 1);
  E.insertBefore = () => insertFrame(E.fi);
  E.duplicateFrame = async () => { const cf = curFrame(); await ensureFrame(cf.id); return insertFrame(E.fi + 1, snapshotFrameCells(cf.id), true, cf.sk ? { sk: JSON.parse(JSON.stringify(cf.sk)) } : null); };
  Object.assign(E, { insertFrameAt: insertFrame, snapshotFrameCells, restoreFrameCells, removeFrameCells });
  E.copyFrame = async () => { await ensureFrame(curFrame().id); E.frameClip = snapshotFrameCells(curFrame().id); toast('Image copiée'); };
  E.pasteFrame = async () => { if (!E.frameClip) return toast('Aucune image copiée'); return insertFrame(E.fi + 1, E.frameClip); };
  E.deleteFrame = async () => {
    await commitFloating();
    const P = E.proj, at = E.fi, f = P.frames[at];
    if (P.frames.length === 1) { // dernière image : on la vide
      await ensureFrame(f.id); const snaps = snapshotFrameCells(f.id); removeFrameCells(f.id); afterFrames();
      push({ undo: async () => { restoreFrameCells(f.id, snaps); afterFrames(); }, redo: async () => { removeFrameCells(f.id); afterFrames(); } });
      return;
    }
    await ensureFrame(f.id); const snaps = snapshotFrameCells(f.id);
    const del = () => { removeFrameCells(f.id); const i = P.frames.indexOf(f); P.frames.splice(i, 1); E.fi = clamp(i, 0, P.frames.length - 1); afterFrames(); };
    del();
    push({ undo: async () => { P.frames.splice(at, 0, f); restoreFrameCells(f.id, snaps); E.fi = at; afterFrames(); }, redo: async () => del() });
  };
  E.moveFrame = async dir => {
    const P = E.proj, a = E.fi, b = a + dir; if (b < 0 || b >= P.frames.length) return;
    await commitFloating();
    const sw = (i, j) => { [P.frames[i], P.frames[j]] = [P.frames[j], P.frames[i]]; };
    sw(a, b); E.fi = b; afterFrames();
    push({ undo: async () => { sw(a, b); E.fi = a; afterFrames(); }, redo: async () => { sw(a, b); E.fi = b; afterFrames(); } });
  };
  E.clearFrameLayer = async () => {
    const fr = curFrame(), L = curLayer(); await ensureFrame(fr.id); const ce = cell(fr.id, L.id);
    if (!ce || !ce.cv) return;
    if (PA.Vec && PA.Vec.clear(fr.id, L.id)) return;
    editLayer({ x0: 0, y0: 0, x1: E.proj.w, y1: E.proj.h }, c => c.clearRect(0, 0, E.proj.w, E.proj.h));
  };
  E.afterFrames = () => afterFrames();
  async function afterFrames() { E.dirtyMeta = true; if (PA.Char && PA.Char.has(E.proj)) { PA.Char.rev++; E.flats.clear(); } drawStrip(); await ensureFrame(curFrame().id); redraw(); E.saveSoon(); PA.UI && PA.UI.updateHeader(); }
  E.afterFrames = afterFrames;

  /* ======================= Copier / coller ======================= */
  E.copy = async () => {
    const F = E.floating;
    if (F) {
      const cv = makeCanvas(F.w, F.h); cv.getContext('2d').drawImage(F.cv, 0, 0);
      E.clip = { cv, w: F.w, h: F.h, cx: F.cx, cy: F.cy, sx: F.sx, sy: F.sy, rot: F.rot, fx: F.fx, fy: F.fy, vec: F.vec ? { ...F.vec, raster: F.vec.raster ? cloneCanvas(F.vec.raster) : null } : null }; toast('Sélection copiée'); return;
    }
    await ensureFrame(curFrame().id); const ce = cell(curFrame().id, curLayer().id);
    if (!ce || !ce.cv) return toast('Calque vide');
    E.clip = { cv: cloneCanvas(ce.cv), w: E.proj.w, h: E.proj.h, cx: E.proj.w / 2, cy: E.proj.h / 2, vec: PA.Vec ? PA.Vec.layerClip(curFrame().id, curLayer().id) : null }; toast('Calque copié');
  };
  E.paste = async () => {
    if (!E.clip) return toast('Rien à coller');
    await commitFloating(); await ensureFrame(curFrame().id);
    const C = E.clip; setFloating({ kind: 'paste', cv: cloneCanvas(C.cv), w: C.w, h: C.h, cx: C.cx, cy: C.cy, sx: C.sx || 1, sy: C.sy || 1, rot: C.rot || 0, fx: C.fx, fy: C.fy, vec: C.vec ? { ...C.vec, raster: C.vec.raster ? cloneCanvas(C.vec.raster) : null } : null });
  };

  /* ======================= Lecture ======================= */
  let playRAF = 0;
  E.play = async () => {
    if (E.playing) return E.stop();
    await commitFloating();
    const P = E.proj;
    if (P.frames.length < 2) return toast('Ajoutez au moins 2 images');
    const missing = P.frames.filter(f => !E.flats.has(f.id)).length;
    if (missing > 8) toast('Préparation de la lecture…', 1200);
    await ensureFlats();
    E.playing = true; E.playFrame = E.fi; PA.UI.setPlaying(true);
    const fps = P.fps, n = P.frames.length; let t0 = performance.now(), start = E.fi, lastIdx = -1, loops = 0;
    PA.Audio && PA.Audio.start(start);
    const tick = () => {
      if (!E.playing) return;
      const el = (performance.now() - t0) / 1000, k = Math.floor(el * fps), idx = (start + k) % n;
      const lp = Math.floor((start + k) / n);
      if (lp !== loops) { loops = lp; PA.Audio && PA.Audio.start(0); }
      if (idx !== lastIdx) { lastIdx = idx; E.playFrame = idx; render(); PA.UI.markStrip(idx, true); }
      PA.Timeline && PA.Timeline.follow(((start / fps + el) % (n / fps)));
      playRAF = requestAnimationFrame(tick);
    };
    tick();
  };
  E.stop = () => {
    if (!E.playing) return; E.playing = false; cancelAnimationFrame(playRAF); PA.Audio && PA.Audio.stop();
    E.fi = E.playFrame; PA.UI.setPlaying(false); gotoFrame(E.fi); markStripScroll();
  };

  /* ======================= Sauvegarde ======================= */

  E.saveSoon = PA.debounce(() => E.saveNow(), 1200);
  // Une sauvegarde à la fois : un appel pendant une sauvegarde attend qu'elle finisse puis enregistre à nouveau
  // (fermer l'éditeur pendant une sauvegarde ne perd plus la dernière modification).
  let saveP = null;
  E.saveNow = async () => {
    while (saveP) await saveP;
    if (!E.proj) return;
    saveP = doSave(); try { await saveP; } finally { saveP = null; }
  };
  async function doSave() {
    try {
      const P = E.proj, entries = [];
      for (const [k, c] of E.cells) {
        if (!c.dirty) continue;
        if (!c.cv) { if (c.blob) entries.push([k, c.blob]); c.dirty = false; continue; }
        const ver = c.ver; const b = await PA.canvasToBlob(c.cv);
        if (c.ver === ver) c.dirty = false; c.blob = b; entries.push([k, b]);
      }
      if (PA.Vec) await PA.Vec.saveInto(entries);
      for (const k of E.pendingDel) if (!E.cells.has(k) && !E.vec.has(k)) entries.push([k, null]);
      E.pendingDel.clear();
      if (entries.length) await PA.DB.putMany(entries);
      P.updated = Date.now(); P.thumb = await makeThumb();
      await PA.DB.put('projects', metaOf(P));
    } catch (e) { console.error(e); toast('Échec de la sauvegarde'); }
  }
  function metaOf(P) { const m = { ...P }; return JSON.parse(JSON.stringify(m)); }
  async function makeThumb() {
    const P = E.proj, h = 150, w = Math.round(h * P.w / P.h), cv = makeCanvas(w, h), c = cv.getContext('2d');
    if (bgCanvas && P.bg.type !== 'transparent') c.drawImage(bgCanvas, 0, 0, w, h); else { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); }
    c.drawImage(await getFlat(P.frames[0].id), 0, 0, w, h);
    return cv.toDataURL('image/jpeg', 0.8);
  }

  /* ======================= Ouverture / fermeture d'un projet ======================= */
  E.open = async (proj) => {
    loadPrefs();
    E.proj = proj; E.cells = new Map(); E.flats = new Map(); E.fi = 0; E.li = Math.max(0, proj.layers.length - 1);
    E.hist = []; E.fut = []; E.floating = null; E.guide = null; E.pendingDel = new Set();
    proj.onion = Object.assign({ on: true, prev: 1, next: 0, opacity: 0.35, tint: true, prevColor: '#FF3B5C', nextColor: '#2FA84F' }, proj.onion || {});
    proj.grid = Object.assign({ on: false, size: Math.round(proj.h / 12), opacity: 0.35, color: '#4D96FF' }, proj.grid || {});
    E.flatScale = Math.min(1, FLAT_MAX / Math.max(proj.w, proj.h));
    const blobs = await PA.DB.cellsByPrefix(proj.id + '/');
    for (const [k, b] of blobs) { if (k.includes('/~audio') || k.includes('/~char/') || k.includes('/~vec/')) continue; E.cells.set(k, { cv: null, blob: b, dirty: false }); }
    PA.Vec && PA.Vec.reset(blobs);
    PA.Char && PA.Char.reset();
    PA.Timeline && PA.Timeline.reset();
    PA.Audio && await PA.Audio.loadProject(blobs);
    VW = 0; await buildBackground();
    PA.UI.enterEditor();
    resize(); await gotoFrame(0); drawStrip(); updateUndo();
  };
  E.close = async () => {
    if (PA.Audio && PA.Audio.rec) await PA.Audio.rec.stop();
    E.stop(); await commitFloating(); PA.Timeline && PA.Timeline.reset(); await E.saveNow();
    E.proj = null; E.cells = new Map(); E.vec = new Map(); E.flats = new Map(); tintCache.clear(); PA.Char && PA.Char.reset();
  };

  /* ======================= Clavier ======================= */
  let spaceDown = false;
  window.addEventListener('keydown', e => {
    if (!E.proj || !$('#editor').classList.contains('active') || e.target.matches('input,textarea,select') || $('#full').classList.contains('active') || !$('#dialog').hidden) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); redo(); return; }
    if (mod && k === 'c') { e.preventDefault(); E.copy(); return; }
    if (mod && k === 'v') { e.preventDefault(); E.paste(); return; }
    if (mod) return;
    if (k === ' ') { spaceDown = true; e.preventDefault(); return; }
    const map = { b: 'brush', e: 'eraser', s: 'sculpt', k: 'skel', u: 'shape', l: 'lasso', g: 'fill', t: 'text' };
    if (map[k]) { PA.UI.selectTool(map[k]); return; }
    if (k === 'arrowright' || k === '.') gotoFrame(E.fi + 1);
    else if (k === 'arrowleft' || k === ',') gotoFrame(E.fi - 1);
    else if (k === 'enter') E.play();
    else if (k === 'n') E.addFrame();
    else if (k === 'o') { E.proj.onion.on = !E.proj.onion.on; E.dirtyMeta = true; redraw(); }
    else if (k === '[' || k === ']') { const s = E.brushSet(), b = E.brush(); s.size = clamp(Math.round(s.size * (k === ']' ? 1.15 : 0.87)) + (k === ']' ? 1 : 0), b.size[0], b.size[1]); badge(s.size + ' px'); redraw(); PA.UI.refreshOpts(); }
    else if (k === 'delete' || k === 'backspace') { if (E.floating) dropFloating(true); }
    else if (k === 'escape') { if (E.floating) dropFloating(false); }
    else if (k === '0') fitView();
  });
  window.addEventListener('keyup', e => { if (e.key === ' ') spaceDown = false; });

  new ResizeObserver(() => { if (E.proj) resize(); }).observe($('#stage'));
  window.addEventListener('visibilitychange', () => { if (document.hidden && E.proj) E.saveNow(); });
  window.addEventListener('pagehide', () => { if (E.proj) E.saveNow(); });

  function closePopover() { const p = $('#popover'); if (!p.hidden) { p.hidden = true; p.innerHTML = ''; } }
  E.closePopover = closePopover;
})(window.PA);
