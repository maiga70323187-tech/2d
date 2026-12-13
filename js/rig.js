/* Pixanim – Rig 2D : écran, modes (Objet, Dessin, Sculpture, Édition, Squelette, Pose, Poids), outils, vue, timeline */
'use strict';
(function (PA) {
  const { $, $$, esc, icon, toast, clamp, openSheet, closeSheet, makeCanvas } = PA;
  const RG = PA.RG, { mul, inv, ap, det, wrap } = RG.M;
  const S = PA.Rig = {
    P: null, mode: 'object', EV: null, view: { x: 0, y: 0, z: 1 }, bsel: new Set(), ab: null, jsel: new Set(), psel: new Map(),
    tool: { object: 'select', draw: 'pen', sculpt: 'grab', edit: 'select', armedit: 'select', pose: 'manip', weight: 'wmix' },
    opt: { width: 6, stab: 0.45, pressure: true, eraseMode: 'point', eraseR: 18, sR: 46, sK: 0.5, sAll: false, wR: 40, wK: 0.6, wV: 1, autoIK: false, autoNorm: true, autoKey: false, assign: false, fillAll: true, inv: false, multi: false },
    tab: 'scene', sim: new Map(), abuf: null
  };
  const MODES = {
    object: ['Objet', 'move', null], draw: ['Dessin', 'brush', ['gp']], sculpt: ['Sculpture', 'sculpt', ['gp']], edit: ['Édition', 'edit', ['gp', 'lat', 'img']],
    armedit: ['Édition du squelette', 'bone', ['arm']], pose: ['Tester la pose', 'rig', ['arm']], weight: ['Peinture de poids', 'weight', ['gp', 'lat', 'img']]
  };
  S.MODES = MODES;
  let cv, ctx, tl, tlc, dpr = 1, need = true, raf = 0, playing = false, hist = [], fut = [], saveT = 0, op = null, hover = null, pickBone = false;
  const pointers = new Map(); let gest = null;

  /* ======================= Ouverture / fermeture / sauvegarde ======================= */
  S.active = () => S.P && S.P.objs.find(o => o.id === S.P.active) || null;
  S.byId = id => S.P.objs.find(o => o.id === id);
  S.armOf = o => { if (!o) return null; if (o.kind === 'arm') return o; const m = (o.mods || []).find(x => x.type === 'armature' && x.obj); return m ? S.byId(m.obj) : (o.parent && S.byId(o.parent.id) && S.byId(o.parent.id).kind === 'arm' ? S.byId(o.parent.id) : null); };
  S.bone = (arm, id) => arm && arm.bones.find(b => b.id === id);
  S.activeBone = () => { const a = S.armOf(S.active()); return a && S.bone(a, S.ab); };
  S.open = async P => {
    S.P = P; P.objs = P.objs || []; S.mode = 'object'; S.bsel.clear(); S.jsel.clear(); S.psel.clear(); S.ab = null; hist = []; fut = []; S.sim.clear(); S.abuf = null;
    $$('.screen').forEach(s => s.classList.remove('active')); $('#rig').classList.add('active');
    await RG.loadImages(P); RG.applyAction(P, P.frame || 1);
    const a = S.active(); if (a && a.kind === 'arm') S.mode = 'pose'; else if (a && a.kind === 'gp' && P.objs.length === 1) S.mode = 'draw';
    resize(); S.ui(); fit(); loadAudio(); setFrame(P.frame || 1);
  };
  S.close = async () => { stop(); await S.saveNow(true); $('#rig').classList.remove('active'); S.P = null; PA.App.home(); };
  S.save = () => { clearTimeout(saveT); saveT = setTimeout(() => S.saveNow(), 700); };
  S.saveNow = async thumb => {
    clearTimeout(saveT); const P = S.P; if (!P) return; P.updated = Date.now();
    if (thumb) { const st = RG.poseState(P); try { const h = 220, c = makeCanvas(Math.round(h * P.w / P.h), h), x = c.getContext('2d'); RG.applyAction(P, P.start); const EV = RG.evaluate(P, P.start, { sim: new Map() }); RG.drawScene(x, P, EV, [h / P.h, 0, 0, h / P.h, 0, 0], {}); P.thumb = c.toDataURL('image/jpeg', 0.8); } catch (e) { console.warn(e); } RG.restoreState(P, st); }
    try { await PA.DB.put('projects', P); } catch (e) { console.warn(e); toast('Enregistrement impossible'); }
  };
  /* Historique : instantanés JSON */
  const snapshot = () => JSON.stringify(S.P);
  S.push = () => { hist.push(snapshot()); if (hist.length > 60) hist.shift(); fut = []; syncUndo(); };
  S.snapshot = snapshot;
  S.pushSnap = j => { hist.push(j); if (hist.length > 60) hist.shift(); fut = []; syncUndo(); };
  S.commit = (fn, o = {}) => { if (!o.noHist) S.push(); const m0 = S.mode, a0 = S.P.active; fn && fn(); S.save(); if (S.mode !== m0 || S.P.active !== a0) { S.ui(); return; } S.redraw(); if (o.panel !== false) S.panel(); if (o.tl !== false) drawTL(); };
  function restore(json) { const keep = { frame: S.P.frame, active: S.P.active }; S.P = JSON.parse(json); S.P.frame = keep.frame; S.psel.clear(); S.jsel.clear(); RG.applyAction(S.P, S.P.frame); S.save(); S.ui(); }
  S.undo = () => { if (!hist.length) return; fut.push(snapshot()); restore(hist.pop()); syncUndo(); };
  S.redo = () => { if (!fut.length) return; hist.push(snapshot()); restore(fut.pop()); syncUndo(); };
  const syncUndo = () => { $('#rgUndo').disabled = !hist.length; $('#rgRedo').disabled = !fut.length; };

  /* ======================= Vue ======================= */
  function resize() { const st = $('#rgStage'), r = st.getBoundingClientRect(); dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = Math.max(10, Math.round(r.width * dpr)); cv.height = Math.max(10, Math.round(r.height * dpr)); cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px'; const t = $('#rgTl'), tr = t.parentElement.getBoundingClientRect(); t.width = Math.round(tr.width * dpr); t.height = Math.round(t.clientHeight * dpr); S.redraw(); drawTL(); }
  function fit() { const P = S.P, w = cv.width, ob = $('#rgOpt'), oh = ob.hidden ? 0 : (ob.offsetHeight + 12) * dpr, top = 26 * dpr, h = Math.max(50, cv.height - oh - top), z = Math.min(w / P.w, h / P.h) * 0.94; S.view = { z, x: (w - P.w * z) / 2, y: top + (h - P.h * z) / 2 }; S.redraw(); }
  S.fit = fit;
  const VM = () => [S.view.z, 0, 0, S.view.z, S.view.x, S.view.y];
  S.VM = VM;
  const toScene = (px, py) => [(px - S.view.x) / S.view.z, (py - S.view.y) / S.view.z];
  const evPos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr]; };
  S.redraw = () => { need = true; if (!raf) raf = requestAnimationFrame(loop); };
  function loop() { raf = 0; if (playing) tick(); if (need) { need = false; try { draw(); } catch (e) { console.error(e); } } if (playing) raf = requestAnimationFrame(loop); }

  /* Objets affichés au repos (édition de l'objet actif, squelette en édition) */
  function restSet() {
    const s = new Set(), a = S.active();
    const ov = S.overlay(); if (ov) for (const id of ov.objs) s.add(id); // rig automatique, assistant : dessins au repos
    if (!a) return s;
    if (['draw', 'sculpt', 'edit'].includes(S.mode)) s.add(a.id);
    if (S.mode === 'armedit') s.add(a.id);
    return s;
  }
  S.restSet = restSet;
  /* outil qui prend la main sur la vue : assistant pas à pas (S.GD) ou rig automatique (S.AR) */
  S.overlay = () => S.GD || S.AR || null;
  S.evaluate = () => (S.EV = RG.evaluate(S.P, S.P.frame, { sim: S.sim, rest: restSet() }));

  /* ======================= Dessin de la vue ======================= */
  const heat = w => { w = clamp(w, 0, 1); const h = (1 - w) * 240; return `hsl(${h},95%,${w > 0 ? 52 : 38}%)`; };
  S.heat = heat;
  function draw() {
    const P = S.P; if (!P) return; const c = ctx, V = VM();
    c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#18181b'; c.fillRect(0, 0, cv.width, cv.height);
    const EV = S.evaluate();
    if (P.onion && P.onion.on && !playing && S.mode !== 'armedit') onion(c, V);
    RG.drawScene(c, P, EV, V, { ref: true });
    // passe-partout autour de l'image
    c.setTransform(1, 0, 0, 1, 0, 0); const [x0, y0] = ap(V, 0, 0), [x1, y1] = ap(V, P.w, P.h);
    c.fillStyle = 'rgba(16,16,19,.62)'; c.beginPath(); c.rect(0, 0, cv.width, cv.height); c.rect(x0, y1, x1 - x0, y0 - y1); c.fill('evenodd');
    c.strokeStyle = 'rgba(255,255,255,.25)'; c.lineWidth = 1; c.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
    const ov = S.overlay(); if (ov) ov.draw(c, V, EV, dpr); else overlays(c, V, EV);
    if (op && op.draw) { c.setTransform(1, 0, 0, 1, 0, 0); op.draw(c, V); }
    if (hover && ['sculpt', 'weight'].includes(S.mode) || hover && S.mode === 'draw' && S.tool.draw === 'erase') {
      const r = (S.mode === 'sculpt' ? S.opt.sR : S.mode === 'weight' ? S.opt.wR : S.opt.eraseR) * dpr;
      c.setTransform(1, 0, 0, 1, 0, 0); c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1.5 * dpr; c.beginPath(); c.arc(hover[0], hover[1], r, 0, 7); c.stroke();
      c.strokeStyle = 'rgba(0,0,0,.5)'; c.beginPath(); c.arc(hover[0], hover[1], r + 1.5 * dpr, 0, 7); c.stroke();
    }
    $('#rgFrame').textContent = `${P.frame}`;
  }
  function onion(c, V) {
    const P = S.P, o = P.onion, cw = cv.width, ch = cv.height, cur = P.frame;
    const st = RG.poseState(P);
    const put = (f, col, a) => { if (f < P.start || f > P.end) return; RG.applyAction(P, f); const EV = RG.evaluate(P, f, { rest: restSet() }); const T = RG.tmp(3, cw, ch), tc = T.getContext('2d'); RG.drawScene(tc, P, EV, V, { transparent: true }); tc.setTransform(1, 0, 0, 1, 0, 0); tc.globalCompositeOperation = 'source-in'; tc.fillStyle = col; tc.fillRect(0, 0, cw, ch); tc.globalCompositeOperation = 'source-over'; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = a; c.drawImage(T, 0, 0); c.restore(); };
    for (let i = o.before || 1; i >= 1; i--) put(cur - i, '#ff3b5c', 0.28 / i);
    for (let i = o.after || 0; i >= 1; i--) put(cur + i, '#2fa84f', 0.28 / i);
    RG.restoreState(P, st);
  }
  function overlays(c, V, EV) {
    const P = S.P, a = S.active(), m = S.mode;
    // treillis
    for (const o of P.objs) if (o.kind === 'lat' && (!o.hide || o === a)) {
      const L = EV.lats.get(o.id); if (!L) continue; const M = mul(V, L.W); c.setTransform(1, 0, 0, 1, 0, 0);
      c.strokeStyle = o === a ? 'rgba(255,170,60,.95)' : 'rgba(255,170,60,.45)'; c.lineWidth = 1.2 * dpr; c.beginPath();
      const pt = i => ap(M, L.def[2 * i], L.def[2 * i + 1]);
      for (let j = 0; j < o.v; j++) for (let i = 0; i < o.u; i++) { const p = pt(j * o.u + i); if (i < o.u - 1) { const q = pt(j * o.u + i + 1); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); } if (j < o.v - 1) { const q = pt((j + 1) * o.u + i); c.moveTo(p[0], p[1]); c.lineTo(q[0], q[1]); } }
      c.stroke();
      if (o === a && (m === 'edit' || m === 'weight')) for (let i = 0; i < o.u * o.v; i++) { const p = pt(i), sel = S.psel.get(o) && S.psel.get(o).has(i); const w = m === 'weight' ? ((o.wg[o.groups[o.ag]] || [])[i] || 0) : 0; c.fillStyle = m === 'weight' ? heat(w) : sel ? '#ffb347' : '#111'; c.strokeStyle = '#fff'; c.lineWidth = dpr; c.beginPath(); c.arc(p[0], p[1], 4.5 * dpr, 0, 7); c.fill(); c.stroke(); }
    }
    // sélection d'objets
    if (m === 'object') for (const o of P.objs) if (o.id === P.active || S.bsel.has('o:' + o.id)) { const bb = S.bbox(o, EV); if (!bb) continue; c.setTransform(1, 0, 0, 1, 0, 0); const p0 = ap(V, bb[0], bb[1]), p1 = ap(V, bb[2], bb[3]); c.setLineDash([5 * dpr, 4 * dpr]); c.strokeStyle = o.id === P.active ? '#ffb347' : '#ff8c42'; c.lineWidth = 1.4 * dpr; c.strokeRect(p0[0] - 4, p0[1] - 4, p1[0] - p0[0] + 8, p1[1] - p0[1] + 8); c.setLineDash([]); const W = mul(V, RG.worldOf(o, EV)); c.fillStyle = '#ffb347'; c.beginPath(); c.arc(W[4], W[5], 4 * dpr, 0, 7); c.fill(); }
    // points (édition)
    if (m === 'edit' && a && a.kind === 'gp') {
      const W = mul(V, RG.worldOf(a, EV)); c.setTransform(1, 0, 0, 1, 0, 0);
      for (const [L, s] of S.editable(a)) { const sel = S.psel.get(s); for (let i = 0; i < s.p.length; i += 2) { const p = ap(W, s.p[i], s.p[i + 1]), on = sel && sel.has(i >> 1); c.fillStyle = on ? '#ffb347' : 'rgba(20,20,24,.85)'; c.fillRect(p[0] - 2.5 * dpr, p[1] - 2.5 * dpr, 5 * dpr, 5 * dpr); if (on) { c.strokeStyle = '#fff'; c.lineWidth = dpr * 0.8; c.strokeRect(p[0] - 2.5 * dpr, p[1] - 2.5 * dpr, 5 * dpr, 5 * dpr); } } }
    }
    if (m === 'edit' && a && a.kind === 'img') { const W = mul(V, RG.worldOf(a, EV)); c.setTransform(1, 0, 0, 1, 0, 0); c.strokeStyle = '#ffb347'; c.lineWidth = 1.5 * dpr; const p = ap(W, 0, 0); c.beginPath(); c.arc(p[0], p[1], 9 * dpr, 0, 7); c.moveTo(p[0] - 14 * dpr, p[1]); c.lineTo(p[0] + 14 * dpr, p[1]); c.moveTo(p[0], p[1] - 14 * dpr); c.lineTo(p[0], p[1] + 14 * dpr); c.stroke(); }
    // poids
    if (m === 'weight' && a && a.kind !== 'lat') {
      const g = a.groups[a.ag]; c.setTransform(1, 0, 0, 1, 0, 0);
      if (a.kind === 'gp') { const W = mul(V, RG.worldOf(a, EV)), ev = EV.gp.get(a.id) || []; ev.forEach((l, li) => { if (!l || a.layers[li].hide) return; const lock = a.layers[li].lock; for (const s of l.s) { if (s.mir) continue; const w = s.src.wg && s.src.wg[g]; for (let i = 0; i < s.p.length; i += 2) { const p = ap(W, s.p[i], s.p[i + 1]); c.fillStyle = lock ? 'rgba(120,120,130,.5)' : heat(w ? w[i >> 1] || 0 : 0); c.beginPath(); c.arc(p[0], p[1], 3.2 * dpr, 0, 7); c.fill(); } } }); }
      else if (a.kind === 'img' && a.mesh) { const W = mul(V, RG.worldOf(a, EV)), pts = EV.imgs.get(a.id) || RG.meshRest(a), w = a.wg[g] || []; for (let i = 0; i < pts.length; i += 2) { const p = ap(W, pts[i], pts[i + 1]); c.fillStyle = heat(w[i >> 1] || 0); c.beginPath(); c.arc(p[0], p[1], 5 * dpr, 0, 7); c.fill(); } }
    }
    // squelettes
    for (const o of P.objs) if (o.kind === 'arm' && !o.hide) {
      const show = m === 'object' || (m === 'pose' || m === 'armedit') && o === a || m === 'weight' && S.armOf(a) === o || ['draw', 'sculpt', 'edit'].includes(m) && o.front && S.opt.showBones;
      if (!show) continue; const A = EV.arms.get(o.id); if (!A) continue;
      S.drawArm(c, A, V, { edit: m === 'armedit' && o === a, pose: (m === 'pose' && o === a) || m === 'weight', dim: m === 'object' || m === 'weight' });
    }
  }
  S.bbox = (o, EV) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
    if (o.kind === 'gp') { const W = RG.worldOf(o, EV); for (const l of EV.gp.get(o.id) || []) for (const s of l.s) for (let i = 0; i < s.p.length; i += 4) { const p = ap(W, s.p[i], s.p[i + 1]); add(p[0], p[1]); } }
    else if (o.kind === 'img') { const W = RG.worldOf(o, EV); for (const [x, y] of [[-o.px, -o.py], [o.w - o.px, -o.py], [o.w - o.px, o.h - o.py], [-o.px, o.h - o.py]]) { const p = ap(W, x, y); add(p[0], p[1]); } }
    else if (o.kind === 'lat') { const L = EV.lats.get(o.id); if (L) for (let i = 0; i < L.def.length; i += 2) { const p = ap(L.W, L.def[i], L.def[i + 1]); add(p[0], p[1]); } }
    else if (o.kind === 'arm') { const A = EV.arms.get(o.id); if (A) for (const e of A.bones.values()) { const p = ap(A.W, ...e.head), q = ap(A.W, ...e.tail); add(p[0], p[1]); add(q[0], q[1]); } }
    return x0 < Infinity ? [x0, y0, x1, y1] : null;
  };
  const collHidden = (arm, b) => { const c = b.coll && (arm.colls || []).find(x => x.id === b.coll); return c && c.vis === false; };
  S.collHidden = collHidden;
  S.drawArm = (c, A, V, o) => {
    const arm = A.arm, W = mul(V, A.W); c.setTransform(1, 0, 0, 1, 0, 0);
    for (const b of arm.bones) {
      if (b.hide || collHidden(arm, b)) continue;
      const e = A.bones.get(b.id), sel = S.bsel.has(b.id) && (o.edit || o.pose), act = S.ab === b.id && (o.edit || o.pose);
      const pal = RG.BCOL[b.color || 0], base = o.dim ? 'rgba(190,190,200,.55)' : pal || 'rgba(205,205,214,.9)';
      const col = act ? '#9fd8ff' : sel ? '#4fb3ff' : base;
      if (!o.edit && b.shape && RG.SHAPES[b.shape]) {
        const Pm = e.P.slice(), kx = Math.hypot(Pm[0], Pm[1]), ky = Math.hypot(Pm[2], Pm[3]);
        if (kx > 1.5) { Pm[0] *= 1.5 / kx; Pm[1] *= 1.5 / kx; } if (ky > 1.5) { Pm[2] *= 1.5 / ky; Pm[3] *= 1.5 / ky; }
        const M = mul(W, RG.shapeMatrix({ P: Pm, len: e.len }, b));
        c.strokeStyle = col; c.lineWidth = (act || sel ? 2.6 : 1.8) * dpr; c.lineJoin = 'round';
        for (const [pts, closed] of RG.SHAPES[b.shape][1]) { c.beginPath(); for (let i = 0; i < pts.length; i += 2) { const p = ap(M, pts[i], pts[i + 1]); i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); } if (closed) c.closePath(); c.stroke(); }
        continue;
      }
      const h = ap(W, ...(o.edit ? b.head : e.head)), t = ap(W, ...(o.edit ? b.tail : e.tail)), dx = t[0] - h[0], dy = t[1] - h[1], len = Math.hypot(dx, dy) || 1;
      if (!o.edit && e.curve && (b.segs || 1) > 1) {
        const pts = e.curve.map(p => ap(W, p[0], p[1])); c.strokeStyle = 'rgba(0,0,0,.45)'; c.lineWidth = 9 * dpr; c.lineCap = 'round'; c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.stroke();
        c.strokeStyle = col; c.lineWidth = 6 * dpr; c.stroke(); c.fillStyle = '#222'; for (const p of pts) { c.beginPath(); c.arc(p[0], p[1], 1.6 * dpr, 0, 7); c.fill(); } continue;
      }
      const nx = -dy / len, ny = dx / len, w = Math.min(len * 0.12, 10 * dpr), m0 = [h[0] + dx * 0.12, h[1] + dy * 0.12];
      c.beginPath(); c.moveTo(h[0], h[1]); c.lineTo(m0[0] + nx * w, m0[1] + ny * w); c.lineTo(t[0], t[1]); c.lineTo(m0[0] - nx * w, m0[1] - ny * w); c.closePath();
      c.fillStyle = o.dim ? 'rgba(150,150,160,.25)' : sel || act ? 'rgba(79,179,255,.35)' : 'rgba(160,160,172,.32)'; c.fill();
      c.strokeStyle = b.deform === false && !sel ? 'rgba(255,214,102,.9)' : col; c.lineWidth = (act ? 2.2 : 1.4) * dpr; c.stroke();
      if (o.edit) { for (const [k, p] of [['h', h], ['t', t]]) { const on = S.jsel.has(b.id + ':' + k); c.fillStyle = on ? '#ffb347' : '#1d1d22'; c.strokeStyle = on ? '#fff' : col; c.lineWidth = 1.4 * dpr; c.beginPath(); c.arc(p[0], p[1], 4.5 * dpr, 0, 7); c.fill(); c.stroke(); } }
      if (b.parent && !b.conn && o.edit) { const pb = S.bone(arm, b.parent); if (pb) { const q = ap(W, ...pb.tail); c.setLineDash([3 * dpr, 3 * dpr]); c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = dpr; c.beginPath(); c.moveTo(h[0], h[1]); c.lineTo(q[0], q[1]); c.stroke(); c.setLineDash([]); } }
      if (arm.names) { c.fillStyle = '#fff'; c.font = `${11 * dpr}px Poppins,sans-serif`; c.fillText(b.name, (h[0] + t[0]) / 2 + 8 * dpr, (h[1] + t[1]) / 2); }
    }
  };

  /* ======================= Sélections et tests ======================= */
  S.editable = o => { const out = []; if (!o || o.kind !== 'gp') return out; const tf = RG.timeFrame(S.P, o, S.P.frame, S.EV); for (const L of o.layers) { if (L.hide || L.lock) continue; const fr = RG.frameAt(L, tf); if (fr) for (const s of fr.s) out.push([L, s]); } return out; };
  const segD = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, u = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1); return Math.hypot(px - ax - u * dx, py - ay - u * dy); };
  const inPoly = (x, y, p, M) => { let c = false; const n = p.length >> 1; for (let i = 0, j = n - 1; i < n; j = i++) { const a = ap(M, p[2 * i], p[2 * i + 1]), b = ap(M, p[2 * j], p[2 * j + 1]); if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  S.hitObject = (px, py) => {
    const P = S.P, EV = S.EV, V = VM(), list = P.objs.filter(o => !o.hide && (o.kind === 'gp' || o.kind === 'img'));
    list.sort((a, b) => RG.depthOf(b, EV) - RG.depthOf(a, EV));
    for (const o of list) {
      const M = mul(V, RG.worldOf(o, EV));
      if (o.kind === 'img') { const q = ap(inv(M), px, py); if (q[0] >= -o.px && q[0] <= o.w - o.px && q[1] >= -o.py && q[1] <= o.h - o.py) return o; continue; }
      for (const l of EV.gp.get(o.id) || []) { if (!l || l.L.hide) continue; for (const s of l.s) { const mat = o.mats[s.m]; if (mat && mat.fo && s.p.length > 4 && inPoly(px, py, s.p, M)) return o; for (let i = 0; i + 3 < s.p.length; i += 2) { const a = ap(M, s.p[i], s.p[i + 1]), b = ap(M, s.p[i + 2], s.p[i + 3]); if (segD(px, py, a[0], a[1], b[0], b[1]) < Math.max(7 * dpr, s.w * S.view.z / 2)) return o; } } }
    }
    return null;
  };
  let lastHit = null;
  S.hitBone = (arm, px, py, edit) => {
    const A = S.EV.arms.get(arm.id); if (!A) return null; const W = mul(VM(), A.W), list = arm.bones.slice().reverse();
    if (edit) {
      let best = null, bd = 12 * dpr;
      for (const b of list) { if (b.hide || collHidden(arm, b)) continue; const h = ap(W, ...b.head), t = ap(W, ...b.tail); const dh = Math.hypot(px - h[0], py - h[1]), dt = Math.hypot(px - t[0], py - t[1]); if (dt < bd) { bd = dt; best = { b, part: 't' }; } if (dh < bd) { bd = dh; best = { b, part: 'h' }; } }
      if (!best) for (const b of list) { if (b.hide || collHidden(arm, b)) continue; const h = ap(W, ...b.head), t = ap(W, ...b.tail), d = segD(px, py, h[0], h[1], t[0], t[1]); if (d < 9 * dpr) return { b, part: 'b' }; }
      return best;
    }
    // candidats : intérieur d'une forme de contrôle (priorité, la plus petite d'abord), puis distance au trait de l'os
    const cand = [];
    for (const b of list) {
      if (b.hide || collHidden(arm, b)) continue; const e = A.bones.get(b.id);
      if (b.shape && RG.SHAPES[b.shape]) {
        const Pm = e.P.slice(), kx = Math.hypot(Pm[0], Pm[1]), ky = Math.hypot(Pm[2], Pm[3]); if (kx > 1.5) { Pm[0] *= 1.5 / kx; Pm[1] *= 1.5 / kx; } if (ky > 1.5) { Pm[2] *= 1.5 / ky; Pm[3] *= 1.5 / ky; }
        const M = mul(W, RG.shapeMatrix({ P: Pm, len: e.len }, b)), rad = Math.hypot(M[0], M[1]); let d = Infinity, inside = false;
        for (const [pts, closed] of RG.SHAPES[b.shape][1]) { const n = pts.length >> 1; for (let i = 0; i < n - (closed ? 0 : 1); i++) { const a = ap(M, pts[2 * i], pts[2 * i + 1]), c2 = ap(M, pts[2 * ((i + 1) % n)], pts[2 * ((i + 1) % n) + 1]); d = Math.min(d, segD(px, py, a[0], a[1], c2[0], c2[1])); } if (closed && inPoly(px, py, pts, M)) inside = true; }
        if (inside || d < 12 * dpr) cand.push({ b, k: inside ? rad * 1e-3 : 10 + d }); continue;
      }
      const h = ap(W, ...e.head), t = ap(W, ...e.tail), d = segD(px, py, h[0], h[1], t[0], t[1]);
      if (d < 12 * dpr) cand.push({ b, k: 10 + d + (b.deform === false ? 0 : 0.5) });
    }
    if (!cand.length) { lastHit = null; return null; }
    cand.sort((x, y) => x.k - y.k);
    let pick = cand[0];
    // second toucher au même endroit : os suivant sous le doigt (comme le clic répété de Blender)
    if (lastHit && Math.hypot(px - lastHit.x, py - lastHit.y) < 6 * dpr) { const i = cand.findIndex(c => c.b.id === lastHit.id); if (i >= 0) pick = cand[(i + 1) % cand.length]; }
    lastHit = { x: px, y: py, id: pick.b.id };
    return { b: pick.b, part: 'b' };
  };
  /* ======================= Interface : barre, outils, options ======================= */
  const TOOLS = {
    object: [['select', 'Sélection', 'hand'], ['move', 'Déplacer', 'move'], ['rotate', 'Pivoter', 'rotate'], ['scale', 'Échelle', 'selrect']],
    draw: [['pen', 'Crayon', 'brush'], ['marker', 'Marqueur', 'edit'], ['line', 'Ligne', 'line'], ['rect', 'Rectangle', 'rect'], ['ellipse', 'Ellipse', 'circle'], ['diamond', 'Losange', 'shdiamond'], ['fill', 'Remplir', 'fill'], ['erase', 'Gomme', 'eraser']],
    sculpt: [['grab', 'Saisir', 'hand'], ['smooth', 'Lisser', 'wave'], ['thick', 'Épaisseur', 'line'], ['push', 'Pousser', 'move'], ['pinch', 'Pincer', 'zoomout'], ['twist', 'Torsion', 'rotate']],
    edit: [['select', 'Sélection', 'selrect'], ['move', 'Déplacer', 'move'], ['rotate', 'Pivoter', 'rotate'], ['scale', 'Échelle', 'zoomin']],
    armedit: [['select', 'Sélection', 'hand'], ['addbone', 'Tracer un os', 'bone']],
    pose: [['manip', 'Manipuler', 'hand'], ['rotate', 'Pivoter', 'rotate'], ['move', 'Déplacer', 'move'], ['scale', 'Échelle', 'zoomin']],
    weight: [['wmix', 'Peindre', 'brush'], ['wadd', 'Ajouter', 'plus'], ['wsub', 'Soustraire', 'minus'], ['wblur', 'Flouter', 'wave']]
  };
  S.TOOLS = TOOLS;
  S.ui = () => { if (!S.P) return; if (S.overlay()) return S.overlay().ui(); $('#rgModeName').textContent = MODES[S.mode][0]; $('#rgTest span').textContent = S.mode === 'pose' ? 'Fin du test' : 'Tester la pose'; $('#rgTest').classList.toggle('on', S.mode === 'pose'); $('#rgTitle').textContent = S.P.name; renderTools(); S.panel(); drawTL(); syncUndo(); S.redraw(); hint(); };
  function hint() {
    const a = S.active(), m = S.mode, t = S.tool[m], k = a && a.kind;
    const H = {
      object: a ? `« ${a.name} » actif. Touchez un objet pour le choisir ; glissez pour le déplacer.` : 'Auto-rig : importez un SVG et laissez l\'outil construire le squelette. Ou ajoutez un dessin, un squelette ou une image avec +.',
      draw: 'Dessinez sur le calque actif de l\'image en cours. L\'objet est affiché au repos pendant le dessin.',
      sculpt: 'Glissez sur les traits pour les modeler (rayon et force dans les options).',
      edit: k === 'lat' ? 'Déplacez les points du treillis.' : k === 'img' ? 'Glissez pour placer le pivot (point d\'ancrage).' : 'Touchez des points ou tracez un cadre ; glissez la sélection pour la transformer.',
      armedit: t === 'addbone' ? 'Glissez de la tête vers la queue. Partir de la queue de l\'os actif crée un os enfant connecté.' : 'Touchez une tête, une queue ou le corps d\'un os ; glissez pour déplacer.',
      pose: (S.opt.autoIK ? 'IK automatique : glissez un os, la chaîne suit. ' : 'Glissez un os ou un contrôle pour essayer le personnage. ') + 'Rien n\'est enregistré comme animation : « Animer dans un projet » pour l\'animer.',
      weight: 'Peignez le poids du groupe actif (rouge = 1, bleu = 0). Les calques verrouillés sont protégés.'
    };
    $('#rgHint').textContent = H[m] || '';
  }
  function renderTools() {
    const m = S.mode, a = S.active();
    const acts = {
      object: [['autorig', 'Auto-rig', 'sparkle'], ['add', 'Ajouter', 'plus'], ['parent', 'Parenter', 'link'], ['dupo', 'Dupliquer', 'dup'], ['delo', 'Supprimer', 'trash']],
      draw: [['layers', 'Calques', 'layers'], ['mats', 'Matériaux', 'palette'], ['newdraw', 'Dessin ◆', 'kf']],
      sculpt: [['layers', 'Calques', 'layers']],
      edit: a && a.kind === 'gp' ? [['all', 'Tout', 'check'], ['del', 'Supprimer', 'trash'], ['dupp', 'Dupliquer', 'dup'], ['mirx', 'Miroir X', 'fliph'], ['grp', 'Groupes', 'weight'], ['more', 'Plus', 'more']] : a && a.kind === 'img' ? [['mesh', 'Maillage', 'grid']] : [['all', 'Tout', 'check'], ['latreset', 'Réinitialiser', 'undo']],
      armedit: [['extrude', 'Extruder', 'plus'], ['delb', 'Supprimer', 'trash'], ['subdiv', 'Subdiviser', 'split'], ['sym', 'Symétriser', 'mirror'], ['more', 'Plus', 'more']],
      pose: [['restpose', 'Repos', 'undo'], ['autoik', 'IK auto', 'link'], ['copyp', 'Copier', 'copy'], ['pastep', 'Coller', 'paste'], ['more', 'Plus', 'more']],
      weight: [['autow', 'Poids auto', 'sparkle'], ['pickb', 'Choisir os', 'bone'], ['wops', 'Opérations', 'more']]
    }[m] || [];
    $('#rgTools').innerHTML = TOOLS[m].map(([k, n, ic]) => `<button class="rtb tool ${S.tool[m] === k ? 'on' : ''}" data-t="${k}">${icon(ic)}<span>${n}</span></button>`).join('') + '<i class="rsep"></i>' +
      acts.map(([k, n, ic]) => `<button class="rtb ${k === 'autoik' && S.opt.autoIK || k === 'pickb' && pickBone ? 'on' : ''}" data-a="${k}">${icon(ic)}<span>${n}</span></button>`).join('');
    renderOpt();
  }
  function renderOpt() {
    const m = S.mode, t = S.tool[m], o = S.opt, a = S.active(); let h = '';
    const sl = (k, label, min, max, step, unit = '') => `<label class="ropt"><span>${label}</span><input type="range" data-o="${k}" min="${min}" max="${max}" step="${step}" value="${o[k]}" style="--p:${(o[k] - min) / (max - min) * 100}%"><b>${o[k]}${unit}</b></label>`;
    const ck = (k, label) => `<label class="rchk"><input type="checkbox" data-o="${k}" ${o[k] ? 'checked' : ''}><span>${label}</span></label>`;
    if (m === 'draw') {
      if (t === 'erase') h = sl('eraseR', 'Rayon', 4, 80, 1) + `<select data-o="eraseMode"><option value="point" ${o.eraseMode === 'point' ? 'selected' : ''}>Points</option><option value="stroke" ${o.eraseMode === 'stroke' ? 'selected' : ''}>Traits entiers</option></select>`;
      else if (t === 'fill') h = ck('fillAll', 'Limites : tous les calques');
      else h = sl('width', 'Épaisseur', 1, 80, 1) + (t === 'pen' || t === 'marker' ? sl('stab', 'Lissage', 0, 0.9, 0.05) : '') + (t === 'pen' ? ck('pressure', 'Pression') : '') + ck('assign', 'Au groupe actif');
      if (a && a.kind === 'gp') { const mat = a.mats[a.am]; h += `<button class="rmat" data-a="mats" title="Matériau actif"><i style="background:${mat ? (mat.so ? mat.sc : mat.fc) : '#000'}"></i><i style="background:${mat && mat.fo ? mat.fc : 'transparent'}"></i><span>${esc(mat ? mat.name : '—')}</span></button><button class="rmat" data-a="layers"><span>${esc((a.layers[a.al] || {}).name || '—')}</span></button>`; }
    } else if (m === 'sculpt') h = sl('sR', 'Rayon', 6, 160, 1) + sl('sK', 'Force', 0.05, 1, 0.05) + ck('inv', 'Inverser') + ck('sAll', 'Tous les calques');
    else if (m === 'weight') {
      const g = a && a.groups ? a.groups : [];
      h = sl('wR', 'Rayon', 6, 160, 1) + sl('wK', 'Force', 0.05, 1, 0.05) + sl('wV', 'Poids', 0, 1, 0.05) + `<select data-g="1">${g.length ? g.map((n, i) => `<option value="${i}" ${a.ag === i ? 'selected' : ''}>${esc(n)}</option>`).join('') : '<option>Aucun groupe</option>'}</select>` + ck('autoNorm', 'Auto-normaliser');
    } else if (m === 'pose') h = ck('multi', 'Sélection multiple');
    else if (m === 'object' || m === 'edit' || m === 'armedit') h = ck('multi', 'Sélection multiple');
    $('#rgOpt').innerHTML = h; $('#rgOpt').hidden = !h;
  }
  S.renderTools = renderTools;

  /* ======================= Modes ======================= */
  S.setMode = m => {
    const a = S.active(), k = MODES[m][2];
    if (k && (!a || !k.includes(a.kind))) {
      if (m === 'pose' || m === 'armedit') { const arm = S.armOf(a) || S.P.objs.find(o => o.kind === 'arm'); if (!arm) return toast('Ajoutez d\'abord un squelette (+ → Squelette).'); S.P.active = arm.id; }
      else if (m === 'weight' && a && a.kind === 'arm') { const o = S.P.objs.find(x => x.kind === 'gp' && S.armOf(x) === a); if (!o) return toast('Aucun dessin n\'est relié à ce squelette.'); S.P.active = o.id; }
      else return toast(`Le mode ${MODES[m][0]} s'applique à ${k.map(x => ({ gp: 'un dessin', lat: 'un treillis', img: 'une image', arm: 'un squelette' })[x]).join(' ou ')}.`);
    }
    if (m === 'weight') { const o = S.active(); if (o.kind === 'img' && !o.mesh) return toast('Activez d\'abord le maillage déformable de l\'image (mode Édition → Maillage).'); if (!o.groups.length) toast('Créez un groupe (Poids auto ou onglet Groupes).'); }
    S.mode = m; S.psel.clear(); S.jsel.clear(); pickBone = false; S.ui();
  };
  function modeMenu() {
    const a = S.active();
    openSheet(`<h3>Mode</h3>${Object.entries(MODES).map(([k, [n, ic, kinds]]) => { const ok = !kinds || (a && kinds.includes(a.kind)) || ((k === 'pose' || k === 'armedit') && S.P.objs.some(o => o.kind === 'arm')); return `<button class="mi" data-m="${k}" ${ok ? '' : 'style="opacity:.45"'}>${icon(ic)}<span>${n}</span>${S.mode === k ? icon('check') : ''}</button>`; }).join('')}
      <p class="hint" style="font-size:12px;color:var(--mute);margin:8px 4px">Raccourci clavier : Tab bascule Objet ↔ mode d'édition, Ctrl+Tab bascule Pose.</p>`, s => (s.onclick = e => { const b = e.target.closest('[data-m]'); if (b) { closeSheet(); S.setMode(b.dataset.m); } }));
  }

  /* ======================= Saisie dans la vue ======================= */
  function down(e) {
    if (!S.P) return; cv.setPointerCapture(e.pointerId); const p = evPos(e); pointers.set(e.pointerId, p);
    if (pointers.size === 2) { if (op && op.cancel) op.cancel(); op = null; const [a, b] = [...pointers.values()]; gest = { a, b, v: { ...S.view } }; return; }
    if (pointers.size > 2) return;
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceDown)) { op = panOp(p); return; }
    op = startOp(p, e); S.redraw();
  }
  function move(e) {
    const p = evPos(e); hover = p;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (gest && pointers.size >= 2) { const [a, b] = [...pointers.values()], d0 = Math.hypot(gest.b[0] - gest.a[0], gest.b[1] - gest.a[1]) || 1, d1 = Math.hypot(b[0] - a[0], b[1] - a[1]); const m0 = [(gest.a[0] + gest.b[0]) / 2, (gest.a[1] + gest.b[1]) / 2], m1 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; const z = clamp(gest.v.z * d1 / d0, 0.05, 40); S.view = { z, x: m1[0] - (m0[0] - gest.v.x) * z / gest.v.z, y: m1[1] - (m0[1] - gest.v.y) * z / gest.v.z }; S.redraw(); return; }
    if (op && op.move && pointers.has(e.pointerId)) { op.move(p, e); S.redraw(); return; }
    if (['sculpt', 'weight'].includes(S.mode) || S.mode === 'draw' && S.tool.draw === 'erase') S.redraw();
  }
  function up(e) {
    pointers.delete(e.pointerId); if (gest) { if (pointers.size < 2) gest = null; return; }
    if (op && op.up) { const o = op; op = null; o.up(evPos(e), e); } op = null; S.redraw();
  }
  let spaceDown = false;
  const panOp = p0 => { const v0 = { ...S.view }; return { move: p => { S.view.x = v0.x + p[0] - p0[0]; S.view.y = v0.y + p[1] - p0[1]; } }; };
  function wheel(e) { e.preventDefault(); const p = evPos(e); if (e.shiftKey && !e.ctrlKey) { S.view.x -= e.deltaY; S.redraw(); return; } const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), z = clamp(S.view.z * k, 0.05, 40); S.view.x = p[0] - (p[0] - S.view.x) * z / S.view.z; S.view.y = p[1] - (p[1] - S.view.y) * z / S.view.z; S.view.z = z; S.redraw(); }

  function startOp(p, e) {
    const m = S.mode, t = S.tool[m], a = S.active();
    if (S.overlay()) return S.overlay().op(p, e);
    if (m === 'object') return S.ops.object(p, e, t);
    if (!a) return null;
    if (m === 'draw') return t === 'fill' ? S.ops.fill(p) : t === 'erase' ? S.ops.erase(p) : ['line', 'rect', 'ellipse', 'diamond'].includes(t) ? S.ops.shape(p, t) : S.ops.pen(p, e, t);
    if (m === 'sculpt') return S.ops.sculpt(p, t);
    if (m === 'edit') return a.kind === 'gp' ? S.ops.editGP(p, e, t) : a.kind === 'lat' ? S.ops.editLat(p, e, t) : S.ops.editImg(p);
    if (m === 'armedit') return S.ops.armedit(p, e, t);
    if (m === 'pose') return S.ops.pose(p, e, t);
    if (m === 'weight') { if (pickBone) return S.ops.pickBone(p); return S.ops.weight(p, t); }
    return null;
  }
  S.ops = {};
  S.toScene = toScene; S.dpr = () => dpr;
  S.isPickBone = () => pickBone; S.setPickBone = v => { pickBone = v; renderTools(); };

  /* ======================= Image courante, lecture, son ======================= */
  function setFrame(f, seq) {
    const P = S.P; f = clamp(Math.round(f), P.start, Math.max(P.start, P.end)); const prev = P.frame; P.frame = f; RG.applyAction(P, f);
    if (!seq && f !== prev + 1) simWarm(f);
    S.redraw(); drawTL();
  }
  S.setFrame = setFrame;
  function simWarm(f) {
    const P = S.P; S.sim.clear(); const hasSpring = P.objs.some(o => o.kind === 'arm' && o.bones.some(b => (b.cons || []).some(c => c.type === 'spring' && c.on !== false))); if (!hasSpring) return;
    for (let k = Math.max(P.start, f - 48); k < f; k++) { RG.applyAction(P, k); RG.evaluate(P, k, { sim: S.sim }); }
    RG.applyAction(P, f);
  }
  let t0 = 0, f0 = 0, asrc = null, actx = null;
  function play() {
    if (playing) return stop(); const P = S.P; if (P.end <= P.start) return; playing = true; $('#rgPlay').innerHTML = icon('pause');
    t0 = performance.now(); f0 = P.frame; if (f0 >= P.end) f0 = P.start; S.sim.clear();
    if (S.abuf) { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); asrc = actx.createBufferSource(); asrc.buffer = S.abuf; asrc.connect(actx.destination); const off = (f0 - (P.audio.off || 1)) / P.fps; asrc.start(actx.currentTime + Math.max(0, -off), Math.max(0, off)); } catch (e) { console.warn(e); } }
    S.redraw();
  }
  function stop() { if (!playing) return; playing = false; $('#rgPlay').innerHTML = icon('play'); if (asrc) { try { asrc.stop(); } catch (e) { } asrc = null; } setFrame(S.P.frame); }
  S.play = play; S.stop = stop; S.isPlaying = () => playing;
  function tick() {
    const P = S.P, n = P.end - P.start + 1, el = (performance.now() - t0) / 1000, k = Math.floor(el * P.fps);
    if (S.abuf && f0 + k > P.end) { stop(); return; }
    const f = P.start + ((f0 - P.start + k) % n); if (f !== P.frame) { P.frame = f; RG.applyAction(P, f); need = true; drawTL(); }
  }
  async function loadAudio() {
    S.abuf = null; const a = S.P.audio; if (!a || !a.key) return drawTL();
    try { const b = await PA.DB.get('cells', a.key); if (!b) return; const ac = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 2, 44100); S.abuf = await ac.decodeAudioData(await b.arrayBuffer()); S.wave = null; } catch (e) { console.warn(e); toast('Son illisible'); }
    drawTL();
  }
  S.loadAudio = loadAudio;

  /* ======================= Timeline (feuille d'exposition) ======================= */
  const TL = { pps: 14, scroll: 0, sel: null, rows: [] };
  S.TL = TL;
  const LAB = 104;
  function tlRows() {
    const P = S.P, a = S.active(), act = RG.action(P), rows = [];
    const frames = test => { const s = new Set(); for (const p in act.curves) if (test(p)) for (const k of act.curves[p]) s.add(k.f); return s; };
    rows.push({ id: 'sum', label: 'Résumé', keys: frames(() => true), paths: p => true });
    if (a && a.kind === 'arm' && (S.mode === 'pose' || S.mode === 'object')) {
      const ids = S.bsel.size ? [...S.bsel] : []; for (const id of ids.slice(0, 5)) { const b = S.bone(a, id); if (!b) continue; const pre = `b|${a.id}|${id}|`; rows.push({ id: 'b:' + id, label: b.name, keys: frames(p => p.startsWith(pre)), paths: p => p.startsWith(pre) }); }
    } else if (a) { const pre = `o|${a.id}|`; rows.push({ id: 'o:' + a.id, label: a.name, keys: frames(p => p.startsWith(pre)), paths: p => p.startsWith(pre) }); }
    if (a && a.kind === 'gp') { const L = a.layers[a.al]; if (L) rows.push({ id: 'd', label: 'Dessins · ' + L.name, keys: new Set(L.frames.map(f => f.f)), draw: true, L }); }
    if (S.abuf) rows.push({ id: 'snd', label: 'Son', wave: true });
    if (P.cues && P.cues.length) rows.push({ id: 'lip', label: 'Bouche', cues: true });
    return rows;
  }
  const fx = f => LAB * dpr + (f - S.P.start) * TL.pps * dpr - TL.scroll;
  const xf = x => Math.round((x - LAB * dpr + TL.scroll) / (TL.pps * dpr)) + S.P.start;
  function drawTL() {
    if (!S.P || !tl) return; const P = S.P, c = tlc, W = tl.width, H = tl.height, rh = 21 * dpr, top = 18 * dpr;
    TL.rows = tlRows(); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#202024'; c.fillRect(0, 0, W, H);
    c.font = `${10 * dpr}px Poppins,sans-serif`; c.textBaseline = 'middle';
    // règle
    const step = TL.pps >= 12 ? 5 : TL.pps >= 6 ? 10 : 20;
    c.fillStyle = '#2a2a2f'; c.fillRect(0, 0, W, top);
    for (let f = P.start; f <= P.end; f++) { const x = fx(f); if (x < LAB * dpr - 2 || x > W) continue; const big = (f - P.start) % step === 0 || f === P.start; c.fillStyle = big ? '#8d8d96' : '#4a4a52'; c.fillRect(x, big ? top - 7 * dpr : top - 4 * dpr, 1, big ? 7 * dpr : 4 * dpr); if (big) { c.fillStyle = '#b5b5bd'; c.fillText(String(f), x + 3 * dpr, 8 * dpr); } }
    TL.rows.forEach((r, i) => {
      const y = top + i * rh; c.fillStyle = i % 2 ? '#242428' : '#27272c'; c.fillRect(0, y, W, rh);
      c.fillStyle = '#c9c9d1'; c.save(); c.beginPath(); c.rect(0, y, LAB * dpr - 4, rh); c.clip(); c.fillText(r.label, 8 * dpr, y + rh / 2); c.restore();
      c.save(); c.beginPath(); c.rect(LAB * dpr, y, W, rh); c.clip();
      if (r.wave && S.abuf) {
        const off = (P.audio.off || 1), d = S.abuf.getChannelData(0), sr = S.abuf.sampleRate; c.fillStyle = '#3ddc97';
        for (let x = LAB * dpr; x < W; x += 2) { const f = (x - LAB * dpr + TL.scroll) / (TL.pps * dpr) + P.start - off, i0 = Math.floor(f / P.fps * sr), i1 = Math.floor((f + 2 / (TL.pps * dpr)) / P.fps * sr); if (i0 < 0 || i0 >= d.length) continue; let mx = 0; for (let k = i0; k < Math.min(i1, d.length); k += 8) mx = Math.max(mx, Math.abs(d[k])); const h = Math.max(1, mx * rh * 0.9); c.fillRect(x, y + rh / 2 - h / 2, 1.5, h); }
      }
      if (r.cues) { const off = (P.audio && P.audio.off) || 1; P.cues.forEach((q, k) => { const f0 = q.t * P.fps + off, f1 = k + 1 < P.cues.length ? P.cues[k + 1].t * P.fps + off : f0 + 2; const x0 = fx(f0), x1 = fx(f1); c.fillStyle = q.s === 'X' ? '#3a3a42' : `hsl(${'ABCDEFGH'.indexOf(q.s) * 40},55%,45%)`; c.fillRect(x0, y + 3, Math.max(2, x1 - x0 - 1), rh - 6); if (x1 - x0 > 9 * dpr) { c.fillStyle = '#fff'; c.fillText(q.s, x0 + 3 * dpr, y + rh / 2); } }); }
      if (r.keys) for (const f of r.keys) { const x = fx(f), cy = y + rh / 2, s = 5 * dpr, on = TL.sel && TL.sel.row === r.id && TL.sel.f === f; c.fillStyle = on ? '#ffb347' : r.draw ? '#9aa3ff' : '#e6e6ee'; c.beginPath(); if (r.draw) c.rect(x - s * 0.8, cy - s * 0.8, s * 1.6, s * 1.6); else { c.moveTo(x, cy - s); c.lineTo(x + s, cy); c.lineTo(x, cy + s); c.lineTo(x - s, cy); c.closePath(); } c.fill(); c.strokeStyle = '#111'; c.lineWidth = dpr; c.stroke(); }
      c.restore();
    });
    // plage et tête de lecture
    const xe = fx(P.end + 1); if (xe < W) { c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(xe, 0, W - xe, H); }
    const x = fx(P.frame); if (x >= LAB * dpr) { c.fillStyle = '#ff5277'; c.fillRect(x - 1, 0, 2 * dpr, H); c.beginPath(); c.roundRect ? c.roundRect(x - 13 * dpr, 1, 26 * dpr, 15 * dpr, 4 * dpr) : c.rect(x - 13 * dpr, 1, 26 * dpr, 15 * dpr); c.fill(); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText(String(P.frame), x, 9 * dpr); c.textAlign = 'left'; }
    c.fillStyle = '#1c1c20'; c.fillRect(0, 0, LAB * dpr - 4, top); c.fillStyle = '#8d8d96'; c.fillText(`${P.start}–${P.end} · ${P.fps} i/s`, 8 * dpr, 9 * dpr);
    $('#rgFrame').textContent = P.frame; $('#rgAct').textContent = RG.action(P).name;
  }
  S.drawTL = drawTL;
  function tlDown(e) {
    tl.setPointerCapture(e.pointerId); const r = tl.getBoundingClientRect(), x = (e.clientX - r.left) * dpr, y = (e.clientY - r.top) * dpr, top = 18 * dpr, rh = 21 * dpr;
    if (x < LAB * dpr) return;
    const ri = Math.floor((y - top) / rh), row = y > top && TL.rows[ri];
    if (row && row.keys) { let hit = null; for (const f of row.keys) if (Math.abs(fx(f) - x) < 7 * dpr) hit = f; if (hit != null) { TL.sel = { row: row.id, f: hit }; const sx = x; let df = 0; drawTL(); tlOp = { move: (x2) => { df = Math.round((x2 - sx) / (TL.pps * dpr)); TL.sel.df = df; }, up: () => { if (df) moveKeys(row, hit, df); else { setFrame(hit); } TL.sel = df ? { row: row.id, f: hit + df } : TL.sel; drawTL(); }, long: () => keyMenu(row, hit) }; tlT = setTimeout(() => { if (tlOp && !TL.sel.df) { const o = tlOp; tlOp = null; o.long(); } }, 550); return; } }
    TL.sel = null; setFrame(xf(x)); tlOp = { move: x2 => setFrame(xf(x2)), up: () => { } };
  }
  let tlOp = null, tlT = 0;
  function moveKeys(row, f, df) {
    const P = S.P;
    S.commit(() => {
      if (row.draw) { const fr = row.L.frames.find(q => q.f === f); if (fr && !row.L.frames.some(q => q.f === f + df)) { fr.f = Math.max(1, f + df); row.L.frames.sort((a, b) => a.f - b.f); } return; }
      const act = RG.action(P); for (const p in act.curves) if (row.paths(p)) { const k = act.curves[p], e = k.find(q => q.f === f); if (e && !k.some(q => q.f === f + df)) { e.f = Math.max(-1000, f + df); k.sort((a, b) => a.f - b.f); } }
    }, { panel: false });
    RG.applyAction(P, P.frame);
  }
  function keyMenu(row, f) {
    const P = S.P;
    openSheet(`<h3>Clé · image ${f}</h3>${row.draw ? '' : `<button class="mi" data-i="c">${icon('rect')}<span>Interpolation constante</span></button><button class="mi" data-i="l">${icon('line')}<span>Interpolation linéaire</span></button><button class="mi" data-i="b">${icon('wave')}<span>Interpolation Bézier (adoucie)</span></button>`}
      <button class="mi" data-i="dup">${icon('dup')}<span>Copier à l'image ${P.frame}</span></button><button class="mi" data-i="del" style="color:#ff6b6b">${icon('trash')}<span>Supprimer</span></button>`, s => (s.onclick = e => {
      const b = e.target.closest('[data-i]'); if (!b) return; closeSheet(); const k = b.dataset.i, act = RG.action(P);
      S.commit(() => {
        if (row.draw) { const L = row.L, fr = L.frames.find(q => q.f === f); if (!fr) return; if (k === 'del') { if (L.frames.length > 1) L.frames.splice(L.frames.indexOf(fr), 1); else toast('Un calque garde au moins un dessin'); } if (k === 'dup' && f !== P.frame) { L.frames = L.frames.filter(q => q.f !== P.frame); L.frames.push({ f: P.frame, s: JSON.parse(JSON.stringify(fr.s)) }); L.frames.sort((a, b) => a.f - b.f); } return; }
        for (const p in act.curves) if (row.paths(p)) { const ks = act.curves[p], e = ks.find(q => q.f === f); if (!e) continue; if (k === 'del') RG.delKey(act, p, f); else if (k === 'dup') RG.setKey(act, p, P.frame, e.v, e.i); else e.i = k; }
      }, { panel: false });
      RG.applyAction(P, P.frame); S.redraw();
    }));
  }
  S.keyMenu = keyMenu;

  /* ======================= Clés ======================= */
  S.insertKey = () => {
    const P = S.P, a = S.active(), act = RG.action(P), f = P.frame; if (!a) return;
    if (['draw', 'sculpt', 'edit'].includes(S.mode) && a.kind === 'gp') return S.newDrawing(true);
    S.commit(() => {
      if (a.kind === 'arm' && (S.mode === 'pose' || S.bsel.size)) {
        const ids = S.bsel.size ? [...S.bsel] : a.bones.map(b => b.id);
        for (const id of ids) { const b = S.bone(a, id); if (!b) continue; const p = { ...RG.rest0(), ...(a.pose[id] || {}) }; for (const ch of RG.CH) if (ch !== 'lz' || p.lz || act.curves[RG.bpath(a, b, ch)]) RG.setKey(act, RG.bpath(a, b, ch), f, p[ch]); }
      } else { for (const ch of ['x', 'y', 'r', 'sx', 'sy']) RG.setKey(act, RG.opath(a, ch), f, a.t[ch] ?? (ch[0] === 's' ? 1 : 0)); if (act.curves[RG.opath(a, 'z')]) RG.setKey(act, RG.opath(a, 'z'), f, a.z || 0); }
    }, { panel: false });
    toast('Clé enregistrée à l\'image ' + f);
  };
  S.deleteKey = () => {
    const P = S.P, a = S.active(), act = RG.action(P), f = P.frame; if (!a) return;
    S.commit(() => { for (const p in act.curves) { const s = p.split('|'); const mine = s[1] === a.id && (s[0] === 'o' || !S.bsel.size || S.bsel.has(s[2])); if (mine) RG.delKey(act, p, f); } }, { panel: false });
  };
  S.autoKey = (arm, ids) => { if (!S.opt.autoKey) return; const act = RG.action(S.P); for (const id of ids) { const b = S.bone(arm, id), p = { ...RG.rest0(), ...(arm.pose[id] || {}) }; if (b) for (const ch of RG.CH) if (ch !== 'lz' || p.lz) RG.setKey(act, RG.bpath(arm, b, ch), S.P.frame, p[ch]); } };
  S.newDrawing = copy => {
    const P = S.P, a = S.active(); if (!a || a.kind !== 'gp') return; const L = a.layers[a.al]; if (!L) return;
    const f = RG.timeFrame(P, a, P.frame); if (L.frames.some(q => q.f === f)) return toast('Ce calque a déjà un dessin à cette image');
    const cur = RG.frameAt(L, f);
    S.commit(() => { L.frames.push({ f, s: copy && cur ? JSON.parse(JSON.stringify(cur.s)) : [] }); L.frames.sort((x, y) => x.f - y.f); });
    toast(copy ? 'Dessin dupliqué à l\'image ' + f : 'Nouveau dessin vide à l\'image ' + f);
  };

  /* ======================= Construction de l'écran ======================= */
  function build() {
    cv = $('#rgView'); ctx = cv.getContext('2d'); tl = $('#rgTl'); tlc = tl.getContext('2d');
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', () => { hover = null; S.redraw(); }); cv.addEventListener('wheel', wheel, { passive: false }); cv.addEventListener('contextmenu', e => e.preventDefault());
    tl.addEventListener('pointerdown', tlDown); tl.addEventListener('pointermove', e => { if (!tlOp || !(e.buttons & 1)) return; const r = tl.getBoundingClientRect(); clearTimeout(tlT); tlOp.move((e.clientX - r.left) * dpr); drawTL(); });
    tl.addEventListener('pointerup', () => { clearTimeout(tlT); if (tlOp) { const o = tlOp; tlOp = null; o.up(); } });
    tl.addEventListener('wheel', e => { e.preventDefault(); if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX) && !e.shiftKey) { TL.pps = clamp(TL.pps * Math.exp(-e.deltaY * 0.002), 3, 60); } else TL.scroll = Math.max(0, TL.scroll + (e.deltaX || e.deltaY)); drawTL(); }, { passive: false });
    $('#rgAnimate').onclick = () => PA.Char.animateIn(S.P.id);
    $('#rgTest').onclick = () => {
      if (S.mode !== 'pose') return S.setMode('pose');
      S.commit(() => { for (const o of S.P.objs) if (o.kind === 'arm') for (const id in o.pose) o.pose[id] = RG.rest0(); }); S.setMode('object');
    };
    $('#rgBack').onclick = S.close; $('#rgModeBtn').onclick = () => { if (!S.overlay()) modeMenu(); }; $('#rgUndo').onclick = S.undo; $('#rgRedo').onclick = S.redo;
    $('#rgProps').onclick = () => $('#rig').classList.toggle('side-open'); $('#rgSideClose').onclick = () => $('#rig').classList.remove('side-open');
    $('#rgPlay').onclick = play; $('#rgFirst').onclick = () => { stop(); setFrame(S.P.start); }; $('#rgLast').onclick = () => { stop(); setFrame(S.P.end); };
    $('#rgPrev').onclick = () => setFrame(S.P.frame - 1); $('#rgNext').onclick = () => setFrame(S.P.frame + 1, true);
    $('#rgKey').onclick = S.insertKey; $('#rgDelKey').onclick = S.deleteKey; $('#rgFit').onclick = fit;
    $('#rgOnion').onclick = () => { S.P.onion = S.P.onion || { on: false, before: 1, after: 1 }; S.P.onion.on = !S.P.onion.on; $('#rgOnion').classList.toggle('on', S.P.onion.on); S.save(); S.redraw(); };
    $('#rgActBtn').onclick = () => S.actionMenu && S.actionMenu(); $('#rgLip').onclick = () => S.lipSheet && S.lipSheet(); $('#rgGuide').onclick = () => S.guide && S.guide(); $('#rgMenu').onclick = () => S.mainMenu && S.mainMenu();
    $('#rgTools').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (S.overlay()) return S.overlay().click(b.dataset.a, b); if (b.dataset.t) { S.tool[S.mode] = b.dataset.t; renderTools(); hint(); S.redraw(); } else if (b.dataset.a) S.action(b.dataset.a); };
    $('#rgOpt').addEventListener('input', e => { const k = e.target.dataset.o; if (k) { S.opt[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value; const b = e.target.parentElement.querySelector('b'); if (b) b.textContent = e.target.value; if (e.target.type === 'range') e.target.style.setProperty('--p', (e.target.value - e.target.min) / (e.target.max - e.target.min) * 100 + '%'); hint(); S.redraw(); } if (e.target.dataset.g) { const a = S.active(); a.ag = +e.target.value; const arm = S.armOf(a), b = arm && arm.bones.find(x => x.name === a.groups[a.ag]); if (b) S.ab = b.id; S.redraw(); S.panel(); } });
    $('#rgOpt').onclick = e => { const b = e.target.closest('[data-a]'); if (b) S.action(b.dataset.a); };
    new ResizeObserver(() => { if (S.P) resize(); }).observe($('#rgStage'));
    window.addEventListener('keydown', e => {
      if (!S.P || !$('#rig').classList.contains('active') || /input|textarea|select/i.test(e.target.tagName) || !$('#sheet').hidden || !$('#dialog').hidden) return;
      const k = e.key.toLowerCase();
      if (k === ' ') { spaceDown = true; e.preventDefault(); return; }
      const ov = S.overlay(); if (ov) { if (k === 'escape') ov.cancel(); if (k === 'enter') ov.click('done'); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? S.redo() : S.undo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); S.redo(); return; }
      if (k === 'tab') { e.preventDefault(); const a = S.active(); if (!a) return; if (e.ctrlKey && a.kind === 'arm') return S.setMode(S.mode === 'pose' ? 'object' : 'pose'); if (S.mode !== 'object') return S.setMode('object'); return S.setMode(a.kind === 'arm' ? 'armedit' : 'edit'); }
      if (k === 'i') { e.preventDefault(); S.insertKey(); return; }
      if (k === 'arrowright') { setFrame(S.P.frame + 1, true); return; } if (k === 'arrowleft') { setFrame(S.P.frame - 1); return; }
      if (k === 'home') { fit(); return; }
      if (e.altKey && k === 'a' || e.altKey && k === 'g' || e.altKey && k === 'r' || e.altKey && k === 's') { e.preventDefault(); return S.action(k === 'a' ? 'none' : 'clear' + k); }
      if (k === 'a') { e.preventDefault(); return S.action('all'); }
      if (k === 'x' || k === 'delete') { e.preventDefault(); return S.action(S.mode === 'armedit' ? 'delb' : S.mode === 'edit' ? 'del' : S.mode === 'object' ? 'delo' : ''); }
      if (k === 'e' && S.mode === 'armedit') return S.action('extrude');
      const T = { g: 'move', r: 'rotate', s: 'scale' }[k]; if (T && TOOLS[S.mode].some(t => t[0] === T)) { S.tool[S.mode] = T; renderTools(); hint(); }
    });
    window.addEventListener('keyup', e => { if (e.key === ' ') spaceDown = false; });
    // appli mise en arrière-plan (Android peut la fermer) : enregistrer tout de suite
    document.addEventListener('visibilitychange', () => { if (document.hidden && S.P) { S.stop(); S.saveNow(); } });
    window.addEventListener('pagehide', () => { if (S.P) S.saveNow(); });
  }
  if (document.readyState !== 'loading') setTimeout(build, 0); else document.addEventListener('DOMContentLoaded', build);
  S.toastMode = () => hint();
})(window.PA);
