/* Pixanim – Rig 2D : opérations à la souris / au doigt (dessin, sculpture, édition, squelette, pose, poids) et actions des barres */
'use strict';
(function (PA) {
  const { toast, clamp, openSheet, closeSheet, icon, esc, uid } = PA;
  const RG = PA.RG, S = PA.Rig, { mul, inv, ap, det, wrap } = RG.M, D2R = Math.PI / 180;
  const ops = S.ops;
  const scenePt = p => S.toScene(p[0], p[1]);
  /* repère de l'objet actif (au repos en mode dessin/édition, comme Grease Pencil) */
  const objM = o => RG.worldOf(o, S.EV);
  const toLocal = (o, p) => ap(inv(mul(S.VM(), objM(o))), p[0], p[1]);
  const toScreen = (o, x, y) => ap(mul(S.VM(), objM(o)), x, y);
  const layerOf = o => o.layers[o.al];
  /* dessin (image clé) du calque actif à l'image en cours ; le crée si besoin */
  function drawFrame(o, create) {
    const L = layerOf(o); if (!L) return null; if (L.lock) { toast('Calque verrouillé'); return null; } if (L.hide) { toast('Calque masqué'); return null; }
    const f = RG.timeFrame(S.P, o, S.P.frame, S.EV); let fr = RG.frameAt(L, f);
    if (!fr && create) { fr = { f, s: [] }; L.frames.push(fr); L.frames.sort((a, b) => a.f - b.f); }
    return fr;
  }

  /* ======================= Objet ======================= */
  ops.object = (p, e, tool) => {
    const P = S.P, hit = S.hitObject(p[0], p[1]);
    let hitArm = null; if (!hit) for (const o of P.objs) if (o.kind === 'arm' && !o.hide) { const h = S.hitBone(o, p[0], p[1]); if (h) { hitArm = o; break; } }
    const tgt = hit || hitArm;
    if (tgt) { if (S.opt.multi || e.shiftKey) { const k = 'o:' + tgt.id; S.bsel.has(k) ? S.bsel.delete(k) : S.bsel.add(k); } else S.bsel.clear(); P.active = tgt.id; S.ui(); }
    else if (tool === 'select') { if (!S.opt.multi) { S.bsel.clear(); } return null; }
    const o = S.active(); if (!o) return null;
    const list = [o, ...[...S.bsel].map(k => S.byId(k.slice(2))).filter(x => x && x !== o)];
    const W = objM(o), c0 = ap(S.VM(), W[4], W[5]), s0 = scenePt(p), t0 = list.map(x => ({ ...x.t })), pinv = list.map(x => { const Wp = RG.worldOf(x, S.EV), L = RG.M.trs(x.t.x, x.t.y, x.t.r || 0, x.t.sx ?? 1, x.t.sy ?? 1); return inv(mul(Wp, inv(L))); });
    const a0 = Math.atan2(p[1] - c0[1], p[0] - c0[0]), d0 = Math.hypot(p[0] - c0[0], p[1] - c0[1]) || 1; let moved = false, pushed = false;
    const mode = tool === 'select' ? 'move' : tool;
    return {
      move(q) {
        if (!moved && Math.hypot(q[0] - p[0], q[1] - p[1]) < 4 * S.dpr()) return; moved = true; if (!pushed) { S.push(); pushed = true; }
        const s1 = scenePt(q); S._last = q;
        list.forEach((x, i) => {
          const t = x.t, b = t0[i];
          if (mode === 'move') { const B = pinv[i], dx = s1[0] - s0[0], dy = s1[1] - s0[1], lx = B[0] * dx + B[2] * dy, ly = B[1] * dx + B[3] * dy; t.x = b.x + lx; t.y = b.y + ly; }
          else if (mode === 'rotate') { const a = Math.atan2(q[1] - c0[1], q[0] - c0[0]); t.r = b.r - wrap(a - a0); }
          else if (mode === 'scale') { const k = Math.hypot(q[0] - c0[0], q[1] - c0[1]) / d0; t.sx = b.sx * k; t.sy = b.sy * k; }
        });
      },
      up() { if (moved) { if (S.opt.autoKey) S.insertKey(); S.commit(null, { noHist: true }); } },
      draw(c, V) { if (mode !== 'move' && moved) { c.strokeStyle = 'rgba(255,255,255,.5)'; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(c0[0], c0[1]); c.lineTo(...(S._last || c0)); c.stroke(); c.setLineDash([]); } }
    };
  };

  /* ======================= Dessin ======================= */
  ops.pen = (p, e, tool) => {
    const o = S.active(); if (!o || o.kind !== 'gp') return null; const L = layerOf(o); if (!L || L.lock || L.hide) { toast(L && L.lock ? 'Calque verrouillé' : 'Calque masqué'); return null; }
    const pts = [], pr = [], st = S.opt.stab, z = S.view.z * Math.hypot(objM(o)[0], objM(o)[1]);
    let sm = toLocal(o, p);
    const pres = ev => tool === 'marker' ? 1 : S.opt.pressure && ev.pointerType === 'pen' && ev.pressure > 0 ? clamp(ev.pressure * 1.6, 0.15, 1.6) : 1;
    pts.push(sm[0], sm[1]); pr.push(pres(e));
    return {
      move(q, ev) {
        const l = toLocal(o, q); sm = [sm[0] + (l[0] - sm[0]) * (1 - st), sm[1] + (l[1] - sm[1]) * (1 - st)];
        const n = pts.length; if (Math.hypot(sm[0] - pts[n - 2], sm[1] - pts[n - 1]) * z < 1.6) return; pts.push(sm[0], sm[1]); pr.push(pres(ev));
      },
      up(q) { const l = toLocal(o, q); pts.push(l[0], l[1]); pr.push(pr[pr.length - 1] || 1); finish(o, pts, pr, tool === 'marker' ? S.opt.width * 1.8 : S.opt.width, false); },
      draw(c) { c.setTransform(...mul(S.VM(), objM(o))); const tmp = { p: pts, pr, w: tool === 'marker' ? S.opt.width * 1.8 : S.opt.width, m: o.am, c: false, a: tool === 'marker' ? 0.75 : 1 }; RG.drawStrokes(c, o, [tmp]); }
    };
  };
  function finish(o, pts, pr, w, closed, exact) {
    if (pts.length < 2) return; const simp = pts.length > 8 && !exact ? smoothPts(pts) : pts;
    const pr2 = simp === pts ? pr : resamplePr(pr, simp.length >> 1);
    S.commit(() => {
      const fr = drawFrame(o, true); if (!fr) return; const s = RG.stroke(simp.map(v => Math.round(v * 100) / 100), w, o.am, closed, pr2.map(v => Math.round(v * 100) / 100));
      if (S.opt.assign && o.groups[o.ag]) s.wg[o.groups[o.ag]] = new Array(simp.length >> 1).fill(1);
      fr.s.push(s);
    }, { panel: false });
  }
  const smoothPts = p => { const out = p.slice(); for (let i = 2; i < p.length - 2; i += 2) { out[i] = (p[i - 2] + 2 * p[i] + p[i + 2]) / 4; out[i + 1] = (p[i - 1] + 2 * p[i + 1] + p[i + 3]) / 4; } return out; };
  /* points réguliers le long d'un contour (pour qu'il puisse plier avec les os) */
  const resamplePoly = (p, closed, step) => { const n = p.length >> 1, out = []; for (let i = 0; i < n; i++) { out.push(p[2 * i], p[2 * i + 1]); if (!closed && i === n - 1) break; const j = (i + 1) % n, dx = p[2 * j] - p[2 * i], dy = p[2 * j + 1] - p[2 * i + 1], k = Math.floor(Math.hypot(dx, dy) / step); for (let m = 1; m <= k; m++) { const u = m / (k + 1); out.push(p[2 * i] + dx * u, p[2 * i + 1] + dy * u); } } return out; };
  S.resamplePoly = resamplePoly;
  const resamplePr = (pr, n) => { const out = []; for (let i = 0; i < n; i++) out.push(pr[Math.round(i / Math.max(1, n - 1) * (pr.length - 1))] ?? 1); return out; };
  ops.shape = (p, t) => {
    const o = S.active(); if (!o || o.kind !== 'gp') return null; const L = layerOf(o); if (!L || L.lock || L.hide) return null;
    const a = toLocal(o, p); let b = a.slice();
    const build = () => {
      if (t === 'line') return [[a[0], a[1], b[0], b[1]], false];
      if (t === 'rect') return [[a[0], a[1], b[0], a[1], b[0], b[1], a[0], b[1]], true];
      if (t === 'diamond') { const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2; return [[cx, a[1], b[0], cy, cx, b[1], a[0], cy], true]; }
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2, n = 48, out = [];
      for (let i = 0; i < n; i++) { const u = i / n * Math.PI * 2; out.push(cx + Math.cos(u) * rx, cy + Math.sin(u) * ry); } return [out, true];
    };
    return {
      move(q, ev) { b = toLocal(o, q); if (ev.shiftKey && t !== 'line') { const d = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); b = [a[0] + Math.sign(b[0] - a[0]) * d, a[1] + Math.sign(b[1] - a[1]) * d]; } },
      up() { let [pts, cl] = build(); if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1) return; if (t !== 'ellipse') pts = resamplePoly(pts, cl, 12); finish(o, pts, new Array(pts.length >> 1).fill(1), S.opt.width, cl, true); },
      draw(c) { const [pts, cl] = build(); c.setTransform(...mul(S.VM(), objM(o))); RG.drawStrokes(c, o, [{ p: pts, pr: new Array(pts.length >> 1).fill(1), w: S.opt.width, m: o.am, c: cl }]); }
    };
  };
  ops.fill = p => {
    const o = S.active(); if (!o || o.kind !== 'gp') return null; const L = layerOf(o); if (!L || L.lock || L.hide) return null;
    const sp = scenePt(p), layers = S.opt.fillAll ? o.layers.filter(x => !x.hide) : [L];
    const r = RG.bucketFill(S.P, o, layers, sp[0], sp[1], { dilate: 2 }); if (r.err) { toast(r.err); return null; }
    let mi = o.am; const m = o.mats[mi]; if (!m || !m.fo) { mi = o.mats.findIndex(x => x.fo); if (mi < 0) { o.mats.push(RG.mat('Aplat', '#1b1b1f', '#f2c29b', false, true)); mi = o.mats.length - 1; } toast('Matériau d\'aplat utilisé : ' + o.mats[mi].name); }
    const pts = resamplePoly(r.pts, true, 10).map(v => Math.round(v * 100) / 100);
    S.commit(() => { const fr = drawFrame(o, true); if (!fr) return; const s = RG.stroke(pts, 1, mi, true); s.nl = true; if (S.opt.assign && o.groups[o.ag]) s.wg[o.groups[o.ag]] = new Array(pts.length >> 1).fill(1); fr.s.unshift(s); });
    return null;
  };
  /* resserre les points d'un trait (pour gommer au milieu d'un long segment) */
  function densify(s, step) {
    const n = s.p.length >> 1, segs = s.c ? n : n - 1, t = { ...s, p: [], pr: [], wg: {} }; const gs = Object.keys(s.wg || {}); gs.forEach(g => (t.wg[g] = []));
    const push = (x, y, pr, w) => { t.p.push(x, y); t.pr.push(pr); gs.forEach((g, k) => t.wg[g].push(w[k])); };
    for (let i = 0; i < n; i++) {
      const wi = gs.map(g => (s.wg[g] || [])[i] || 0); push(s.p[2 * i], s.p[2 * i + 1], s.pr[i] ?? 1, wi);
      if (i >= segs) continue; const j = (i + 1) % n, dx = s.p[2 * j] - s.p[2 * i], dy = s.p[2 * j + 1] - s.p[2 * i + 1], k = Math.floor(Math.hypot(dx, dy) / step);
      for (let m = 1; m <= k; m++) { const u = m / (k + 1), wj = gs.map(g => (s.wg[g] || [])[j] || 0); push(s.p[2 * i] + dx * u, s.p[2 * i + 1] + dy * u, (s.pr[i] ?? 1) + ((s.pr[j] ?? 1) - (s.pr[i] ?? 1)) * u, wi.map((v, q) => v + (wj[q] - v) * u)); }
    }
    return t;
  }
  ops.erase = p => {
    const o = S.active(); if (!o || o.kind !== 'gp') return null; const L = layerOf(o); if (!L || L.lock || L.hide) return null;
    const fr = drawFrame(o, false); if (!fr) return null; let pushed = false;
    const segDist = (s, x, y) => { const n = s.p.length >> 1; let d = Infinity; if (n === 1) return Math.hypot(s.p[0] - x, s.p[1] - y); for (let i = 0; i < (s.c ? n : n - 1); i++) { const j = (i + 1) % n, ax = s.p[2 * i], ay = s.p[2 * i + 1], bx = s.p[2 * j], by = s.p[2 * j + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, u = clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1); d = Math.min(d, Math.hypot(x - ax - u * dx, y - ay - u * dy)); } return d; };
    const run = q => {
      const l = toLocal(o, q), z = S.view.z * Math.hypot(objM(o)[0], objM(o)[1]), R = S.opt.eraseR * S.dpr() / z; let changed = false; const out = [];
      for (const s0 of fr.s) {
        if (segDist(s0, l[0], l[1]) > R + s0.w * 0.25) { out.push(s0); continue; }
        if (!pushed) { S.push(); pushed = true; } changed = true;
        if (S.opt.eraseMode === 'stroke') continue;
        const s = densify(s0, Math.max(0.5, R / 3)), n = s.p.length >> 1, hit = []; for (let i = 0; i < n; i++) hit.push(Math.hypot(s.p[2 * i] - l[0], s.p[2 * i + 1] - l[1]) < R + s.w * 0.25);
        if (s.nl) { const keep = []; for (let i = 0; i < n; i++) if (!hit[i]) keep.push(i); if (keep.length >= 3) out.push(sub(s, keep, true)); continue; }
        // trait (ouvert ou fermé) : on garde les morceaux non gommés ; un contour fermé gommé devient ouvert
        let start = 0; if (s.c) { const f = hit.indexOf(true); start = f < 0 ? 0 : f; }
        let run0 = []; const flush = () => { if (run0.length >= 2) out.push(sub(s, run0, false)); run0 = []; };
        for (let k = 0; k < n; k++) { const i = (start + k) % n; if (hit[i]) flush(); else run0.push(i); } flush();
      }
      if (changed) { fr.s = out; S.redraw(); }
    };
    const sub = (s, idx, closed) => { const t = { ...s, p: [], pr: [], c: closed, wg: {} }; for (const i of idx) { t.p.push(s.p[2 * i], s.p[2 * i + 1]); t.pr.push(s.pr[i] ?? 1); } for (const g in s.wg || {}) t.wg[g] = idx.map(i => s.wg[g][i] || 0); return t; };
    run(p);
    return { move: run, up() { if (pushed) { for (const s of fr.s) { s.p = s.p.map(v => Math.round(v * 100) / 100); } S.commit(null, { noHist: true, panel: false }); } } };
  };

  /* ======================= Sculpture ======================= */
  ops.sculpt = (p, t) => {
    const o = S.active(); if (!o || o.kind !== 'gp') return null;
    const layers = S.opt.sAll ? o.layers.filter(L => !L.hide && !L.lock) : [layerOf(o)].filter(L => L && !L.hide && !L.lock); if (!layers.length) { toast('Calque verrouillé ou masqué'); return null; }
    const f = RG.timeFrame(S.P, o, S.P.frame, S.EV), strokes = []; for (const L of layers) { const fr = RG.frameAt(L, f); if (fr) strokes.push(...fr.s); }
    if (!strokes.length) return null;
    S.push(); let last = toLocal(o, p);
    const z = S.view.z * Math.hypot(objM(o)[0], objM(o)[1]);
    const step = q => {
      const l = toLocal(o, q), R = S.opt.sR * S.dpr() / z, K = S.opt.sK * (S.opt.inv ? -1 : 1), dx = l[0] - last[0], dy = l[1] - last[1];
      for (const s of strokes) {
        const n = s.p.length >> 1, src = s.p.slice();
        for (let i = 0; i < n; i++) {
          const x = src[2 * i], y = src[2 * i + 1], d = Math.hypot(x - l[0], y - l[1]); if (d > R) continue; const w = Math.pow(1 - d / R, 2), fall = w * Math.abs(S.opt.sK);
          if (t === 'grab') { const g = w * Math.min(1, Math.abs(S.opt.sK) * 2); s.p[2 * i] = x + dx * g; s.p[2 * i + 1] = y + dy * g; }
          else if (t === 'smooth' && i > 0 && i < n - 1) { const mx = (src[2 * i - 2] + src[2 * i + 2]) / 2, my = (src[2 * i - 1] + src[2 * i + 3]) / 2; s.p[2 * i] = x + (mx - x) * fall; s.p[2 * i + 1] = y + (my - y) * fall; if (s.pr) s.pr[i] = s.pr[i] + (((s.pr[i - 1] ?? 1) + (s.pr[i + 1] ?? 1)) / 2 - s.pr[i]) * fall * 0.5; }
          else if (t === 'thick') s.pr[i] = clamp((s.pr[i] ?? 1) * (1 + 0.08 * fall * Math.sign(K || 1)), 0.05, 6);
          else if (t === 'push') { const v = Math.hypot(dx, dy) || 1, k = fall * 2; s.p[2 * i] = x + dx / v * k * Math.min(v, 8) * Math.sign(K || 1); s.p[2 * i + 1] = y + dy / v * k * Math.min(v, 8) * Math.sign(K || 1); }
          else if (t === 'pinch') { const k = 0.06 * fall * Math.sign(K || 1); s.p[2 * i] = x + (l[0] - x) * k; s.p[2 * i + 1] = y + (l[1] - y) * k; }
          else if (t === 'twist') { const a = 0.05 * fall * Math.sign(K || 1), c = Math.cos(a), sn = Math.sin(a), rx = x - l[0], ry = y - l[1]; s.p[2 * i] = l[0] + rx * c - ry * sn; s.p[2 * i + 1] = l[1] + rx * sn + ry * c; }
        }
      }
      last = l; S.redraw();
    };
    step(p);
    return { move: step, up() { for (const s of strokes) { s.p = s.p.map(v => Math.round(v * 100) / 100); } S.commit(null, { noHist: true, panel: false }); } };
  };

  /* ======================= Édition des points (dessin) ======================= */
  const selOf = s => { let m = S.psel.get(s); if (!m) { m = new Set(); S.psel.set(s, m); } return m; };
  S.selPoints = o => { const out = []; for (const [L, s] of S.editable(o)) { const m = S.psel.get(s); if (m && m.size) out.push([s, m, L]); } return out; };
  ops.editGP = (p, e, tool) => {
    const o = S.active(), W = mul(S.VM(), objM(o)), R = 9 * S.dpr();
    let hit = null; for (const [L, s] of S.editable(o)) for (let i = 0; i < s.p.length; i += 2) { const q = ap(W, s.p[i], s.p[i + 1]); if (Math.hypot(q[0] - p[0], q[1] - p[1]) < R) hit = [s, i >> 1]; }
    const add = S.opt.multi || e.shiftKey;
    const sel = S.selPoints(o), onSel = hit && S.psel.get(hit[0]) && S.psel.get(hit[0]).has(hit[1]);
    if (hit && !onSel) { if (!add) S.psel.clear(); selOf(hit[0]).add(hit[1]); }
    else if (hit && onSel && add && tool === 'select') { S.psel.get(hit[0]).delete(hit[1]); return null; }
    if (!hit && tool === 'select') { // cadre de sélection
      if (!add) S.psel.clear(); let q2 = p;
      return {
        move(q) { q2 = q; },
        up() { const x0 = Math.min(p[0], q2[0]), x1 = Math.max(p[0], q2[0]), y0 = Math.min(p[1], q2[1]), y1 = Math.max(p[1], q2[1]); for (const [L, s] of S.editable(o)) for (let i = 0; i < s.p.length; i += 2) { const q = ap(W, s.p[i], s.p[i + 1]); if (q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1) selOf(s).add(i >> 1); } S.panel(); },
        draw(c) { c.strokeStyle = '#ffb347'; c.setLineDash([4, 3]); c.lineWidth = 1; c.strokeRect(p[0], p[1], q2[0] - p[0], q2[1] - p[1]); c.setLineDash([]); }
      };
    }
    const list = S.selPoints(o); if (!list.length) return null;
    return transformPts(o, p, list.map(([s, m]) => ({ arr: s.p, idx: [...m] })), tool === 'select' ? 'move' : tool);
  };
  /* transformation de points (déplacer / pivoter / échelle) dans le repère local d'un objet */
  function transformPts(o, p, sets, mode) {
    let cx = 0, cy = 0, n = 0; for (const s of sets) for (const i of s.idx) { cx += s.arr[2 * i]; cy += s.arr[2 * i + 1]; n++; } cx /= n || 1; cy /= n || 1;
    const orig = sets.map(s => s.arr.slice()), l0 = toLocal(o, p), c0 = toScreen(o, cx, cy), a0 = Math.atan2(p[1] - c0[1], p[0] - c0[0]), d0 = Math.hypot(p[0] - c0[0], p[1] - c0[1]) || 1;
    let pushed = false, moved = false; const fl = det(objM(o)) < 0 ? -1 : 1;
    return {
      move(q) {
        if (!moved && Math.hypot(q[0] - p[0], q[1] - p[1]) < 3 * S.dpr()) return; moved = true; if (!pushed) { S.push(); pushed = true; }
        const l = toLocal(o, q), dx = l[0] - l0[0], dy = l[1] - l0[1], a = Math.atan2(q[1] - c0[1], q[0] - c0[0]) - a0, k = Math.hypot(q[0] - c0[0], q[1] - c0[1]) / d0;
        const c = Math.cos(a * fl), sn = Math.sin(a * fl);
        sets.forEach((s, j) => { for (const i of s.idx) { const x = orig[j][2 * i], y = orig[j][2 * i + 1]; if (mode === 'move') { s.arr[2 * i] = x + dx; s.arr[2 * i + 1] = y + dy; } else if (mode === 'rotate') { const rx = x - cx, ry = y - cy; s.arr[2 * i] = cx + rx * c - ry * sn; s.arr[2 * i + 1] = cy + rx * sn + ry * c; } else { s.arr[2 * i] = cx + (x - cx) * k; s.arr[2 * i + 1] = cy + (y - cy) * k; } } });
        S._last = q;
      },
      up() { if (moved) S.commit(null, { noHist: true }); },
      draw(cx2) { if (mode !== 'move' && moved) { cx2.strokeStyle = 'rgba(255,179,71,.7)'; cx2.setLineDash([4, 4]); cx2.beginPath(); cx2.moveTo(c0[0], c0[1]); cx2.lineTo(...(S._last || c0)); cx2.stroke(); cx2.setLineDash([]); cx2.fillStyle = '#ffb347'; cx2.beginPath(); cx2.arc(c0[0], c0[1], 4, 0, 7); cx2.fill(); } }
    };
  }
  S.transformPts = transformPts;
  /* treillis */
  ops.editLat = (p, e, tool) => {
    const o = S.active(), L = S.EV.lats.get(o.id); if (!L) return null; const M = mul(S.VM(), L.W), R = 11 * S.dpr();
    let hit = -1; for (let i = 0; i < o.u * o.v; i++) { const q = ap(M, L.def[2 * i], L.def[2 * i + 1]); if (Math.hypot(q[0] - p[0], q[1] - p[1]) < R) hit = i; }
    let m = S.psel.get(o); if (!m) { m = new Set(); S.psel.set(o, m); }
    if (hit >= 0 && !m.has(hit)) { if (!(S.opt.multi || e.shiftKey)) m.clear(); m.add(hit); }
    if (hit < 0) { if (!(S.opt.multi || e.shiftKey)) m.clear(); S.redraw(); return null; }
    // déplacement des décalages d (repère local du treillis)
    const Wi = inv(M), q0 = ap(Wi, p[0], p[1]), orig = o.d.slice(); let pushed = false;
    return {
      move(q) { if (!pushed) { S.push(); pushed = true; } const l = ap(Wi, q[0], q[1]), dx = l[0] - q0[0], dy = l[1] - q0[1]; for (const i of m) { o.d[2 * i] = orig[2 * i] + dx; o.d[2 * i + 1] = orig[2 * i + 1] + dy; } },
      up() { if (pushed) { if (S.opt.autoKey) { } S.commit(null, { noHist: true }); } }
    };
  };
  ops.editImg = p => {
    const o = S.active(), Wi = inv(mul(S.VM(), objM(o))); let pushed = false; const W0 = objM(o).slice(), px0 = o.px, py0 = o.py, t0 = { ...o.t };
    return {
      move(q) {
        if (!pushed) { S.push(); pushed = true; } const l = ap(Wi, q[0], q[1]);
        // déplacer le pivot sans bouger l'image : px/py changent, la position compense
        o.px = clamp(px0 + l[0], -o.w, 2 * o.w); o.py = clamp(py0 + l[1], -o.h, 2 * o.h);
        const dl = [o.px - px0, o.py - py0], wd = [W0[0] * dl[0] + W0[2] * dl[1], W0[1] * dl[0] + W0[3] * dl[1]];
        const pm = mul(W0, inv(RG.M.trs(t0.x, t0.y, t0.r || 0, t0.sx ?? 1, t0.sy ?? 1))), pi = inv(pm), ld = [pi[0] * wd[0] + pi[2] * wd[1], pi[1] * wd[0] + pi[3] * wd[1]];
        o.t.x = t0.x + ld[0]; o.t.y = t0.y + ld[1];
      },
      up() { if (pushed) S.commit(null, { noHist: true }); }
    };
  };

  /* ======================= Édition du squelette ======================= */
  const armLocal = (arm, p) => { const A = S.EV.arms.get(arm.id); return ap(inv(mul(S.VM(), A.W)), p[0], p[1]); };
  ops.armedit = (p, e, tool) => {
    const arm = S.active(); if (!arm || arm.kind !== 'arm') return null; const add = S.opt.multi || e.shiftKey;
    if (tool === 'addbone') {
      const ab = S.bone(arm, S.ab), A = S.EV.arms.get(arm.id), W = mul(S.VM(), A.W);
      let head = armLocal(arm, p), parent = null, conn = false;
      if (ab) { const t = ap(W, ...ab.tail); if (Math.hypot(t[0] - p[0], t[1] - p[1]) < 14 * S.dpr()) { head = ab.tail.slice(); parent = ab.id; conn = true; } }
      let tail = head.slice();
      return {
        move(q, ev) { tail = armLocal(arm, q); if (ev.shiftKey) { const dx = tail[0] - head[0], dy = tail[1] - head[1], a = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * Math.PI / 12, l = Math.hypot(dx, dy); tail = [head[0] + Math.cos(a) * l, head[1] + Math.sin(a) * l]; } },
        up() {
          if (Math.hypot(tail[0] - head[0], tail[1] - head[1]) * S.view.z < 6) return;
          S.commit(() => {
            const names = arm.bones.map(b => b.name), nb = RG.bone(RG.uniqueName(parent ? S.bone(arm, parent).name.replace(/(\.\d{3})?$/, '') : 'Os', names), head.map(Math.round), tail.map(Math.round), parent, conn);
            if (!parent && ab && !add) nb.parent = null; nb.coll = (arm.colls[0] || {}).id || null; arm.bones.push(nb); S.ab = nb.id; arm.ab = nb.id; S.bsel = new Set([nb.id]); S.jsel = new Set([nb.id + ':t']);
          });
        },
        draw(c) { const A2 = S.EV.arms.get(arm.id), M = mul(S.VM(), A2.W), h = ap(M, ...head), t = ap(M, ...tail); c.strokeStyle = '#9fd8ff'; c.lineWidth = 2; c.beginPath(); c.moveTo(h[0], h[1]); c.lineTo(t[0], t[1]); c.stroke(); c.fillStyle = '#9fd8ff'; c.beginPath(); c.arc(h[0], h[1], 4, 0, 7); c.arc(t[0], t[1], 4, 0, 7); c.fill(); }
      };
    }
    const hit = S.hitBone(arm, p[0], p[1], true);
    if (!hit) { if (!add) { S.jsel.clear(); S.bsel.clear(); } let q2 = p; return { move(q) { q2 = q; }, up() { const A = S.EV.arms.get(arm.id), W = mul(S.VM(), A.W), x0 = Math.min(p[0], q2[0]), x1 = Math.max(p[0], q2[0]), y0 = Math.min(p[1], q2[1]), y1 = Math.max(p[1], q2[1]), inR = v => v[0] >= x0 && v[0] <= x1 && v[1] >= y0 && v[1] <= y1; for (const b of arm.bones) { if (b.hide || S.collHidden(arm, b)) continue; const h = ap(W, ...b.head), t = ap(W, ...b.tail); if (inR(h)) S.jsel.add(b.id + ':h'); if (inR(t)) S.jsel.add(b.id + ':t'); if (inR(h) && inR(t)) S.bsel.add(b.id); } S.panel(); S.renderTools(); }, draw(c) { c.strokeStyle = '#4fb3ff'; c.setLineDash([4, 3]); c.lineWidth = 1; c.strokeRect(p[0], p[1], q2[0] - p[0], q2[1] - p[1]); c.setLineDash([]); } }; }
    const { b, part } = hit, keys = part === 'b' ? [b.id + ':h', b.id + ':t'] : [b.id + ':' + part];
    if (!keys.every(k => S.jsel.has(k))) { if (!add) { S.jsel.clear(); S.bsel.clear(); } keys.forEach(k => S.jsel.add(k)); }
    if (part === 'b') S.bsel.add(b.id); S.ab = b.id; arm.ab = b.id; S.panel(); S.renderTools && S.renderTools();
    // déplacer les articulations sélectionnées (les os connectés suivent)
    const l0 = armLocal(arm, p), orig = new Map(arm.bones.map(x => [x.id, [x.head.slice(), x.tail.slice()]])); let pushed = false;
    return {
      move(q) {
        if (!pushed) { if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 3 * S.dpr()) return; S.push(); pushed = true; }
        const l = armLocal(arm, q), dx = l[0] - l0[0], dy = l[1] - l0[1];
        for (const x of arm.bones) { const [h, t] = orig.get(x.id); const mh = S.jsel.has(x.id + ':h'), mt = S.jsel.has(x.id + ':t'); if (mh) x.head = [h[0] + dx, h[1] + dy]; else x.head = h.slice(); if (mt) x.tail = [t[0] + dx, t[1] + dy]; else x.tail = t.slice(); }
        // connexions : la tête d'un os connecté suit la queue de son parent (et inversement)
        for (const x of arm.bones) if (x.conn && x.parent) { const pb = S.bone(arm, x.parent); if (!pb) continue; if (S.jsel.has(x.id + ':h') && !S.jsel.has(pb.id + ':t')) pb.tail = x.head.slice(); else x.head = pb.tail.slice(); }
      },
      up() { if (pushed) { for (const x of arm.bones) { x.head = x.head.map(v => Math.round(v * 10) / 10); x.tail = x.tail.map(v => Math.round(v * 10) / 10); } S.commit(null, { noHist: true }); } }
    };
  };

  /* ======================= Pose ======================= */
  const poseOf = (arm, id) => arm.pose[id] || (arm.pose[id] = RG.rest0());
  ops.pose = (p, e, tool) => {
    const arm = S.active(); if (!arm || arm.kind !== 'arm') return null; const add = S.opt.multi || e.shiftKey;
    const hit = S.hitBone(arm, p[0], p[1], false);
    if (!hit) { if (!add) { S.bsel.clear(); S.ab = null; S.panel(); S.drawTL(); } return null; }
    const b = hit.b; if (add) { S.bsel.has(b.id) && S.ab === b.id ? S.bsel.delete(b.id) : S.bsel.add(b.id); } else if (!S.bsel.has(b.id)) S.bsel = new Set([b.id]);
    S.ab = b.id; arm.ab = b.id; S.panel(); S.drawTL();
    const A = S.EV.arms.get(arm.id), Wv = mul(S.VM(), A.W), e0 = A.bones.get(b.id);
    const ids = [...S.bsel].filter(id => S.bone(arm, id)), start = new Map(ids.map(id => [id, { ...RG.rest0(), ...(arm.pose[id] || {}) }]));
    let mode = tool;
    if (tool === 'manip') { // forme de contrôle, os racine ou cible de contrainte → déplacer ; os de chaîne → pivoter
      const isTarget = arm.bones.some(x => (x.cons || []).some(c => c.target === b.id || c.pole === b.id));
      mode = S.opt.autoIK && b.parent && !b.shape ? 'autoik' : !b.conn && (b.shape || !b.parent || isTarget) ? 'move' : 'rotate';
    }
    const hd = ap(Wv, ...e0.head), a0 = Math.atan2(p[1] - hd[1], p[0] - hd[0]), d0 = Math.hypot(p[0] - hd[0], p[1] - hd[1]) || 1; let pushed = false;
    const beginOnce = () => { if (!pushed) { S.push(); pushed = true; } };
    return {
      move(q) {
        if (!pushed && Math.hypot(q[0] - p[0], q[1] - p[1]) < 3 * S.dpr()) return; beginOnce(); S._last = q;
        if (mode === 'move') {
          // déplacement dans le repère du parent : delta écran → delta local de l'os (repère « base »)
          for (const id of ids) {
            const e = A.bones.get(id), bb = S.bone(arm, id); if (!e || bb.conn) continue;
            const M = mul(Wv, e.base), Mi = inv(M), s = start.get(id), q0 = ap(Mi, p[0], p[1]), q1 = ap(Mi, q[0], q[1]);
            const pp = poseOf(arm, id); // basis = T(lx,ly)·R(r)·S : la translation s'exprime dans le repère « base »
            pp.lx = s.lx + (q1[0] - q0[0]); pp.ly = s.ly + (q1[1] - q0[1]);
          }
        } else if (mode === 'rotate') {
          const a = Math.atan2(q[1] - hd[1], q[0] - hd[0]), d = wrap(a - a0);
          for (const id of ids) { const e = A.bones.get(id); if (!e) continue; const pp = poseOf(arm, id), s = start.get(id), M = mul(Wv, e.base); pp.r = s.r + (det(M) < 0 ? -d : d); }
        } else if (mode === 'scale') {
          const k = Math.hypot(q[0] - hd[0], q[1] - hd[1]) / d0; for (const id of ids) { const pp = poseOf(arm, id), s = start.get(id); pp.sx = s.sx * k; pp.sy = s.sy * k; }
        } else if (mode === 'autoik') {
          const goal = ap(inv(Wv), q[0], q[1]), EV = RG.evaluate(S.P, S.P.frame, { rest: S.restSet() }), A2 = EV.arms.get(arm.id);
          // longueur de chaîne : jusqu'au premier os non connecté (max 4)
          let n = 1, cur = b; while (cur.parent && cur.conn && n < 4) { cur = S.bone(arm, cur.parent); n++; } if (n === 1 && b.parent) n = 2;
          const tailGoal = goal; for (const [id, th] of RG.reach(A2, b, tailGoal, n)) poseOf(arm, id).r = th;
        }
        S.redraw();
      },
      up() { if (pushed) { S.autoKey(arm, mode === 'autoik' ? arm.bones.map(x => x.id).filter(id => arm.pose[id]) : ids); S.commit(null, { noHist: true }); } },
      draw(c) { if ((mode === 'rotate' || mode === 'scale') && pushed) { c.strokeStyle = 'rgba(159,216,255,.7)'; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(hd[0], hd[1]); c.lineTo(...(S._last || hd)); c.stroke(); c.setLineDash([]); } }
    };
  };

  /* ======================= Peinture de poids ======================= */
  ops.pickBone = p => {
    const o = S.active(), arm = S.armOf(o); if (!arm) return null; const h = S.hitBone(arm, p[0], p[1], false); S.setPickBone(false);
    if (!h) { toast('Aucun os ici'); return null; }
    let gi = o.groups.indexOf(h.b.name); if (gi < 0) { S.push(); o.groups.push(h.b.name); gi = o.groups.length - 1; }
    o.ag = gi; S.ab = h.b.id; S.ui(); toast('Groupe actif : ' + h.b.name); return null;
  };
  ops.weight = (p, t) => {
    const o = S.active(); if (!o) return null; const g = o.groups[o.ag]; if (!g) { toast('Créez ou choisissez un groupe de sommets'); return null; }
    S.push();
    const deform = (() => { const arm = S.armOf(o); return arm ? new Set(arm.bones.filter(b => b.deform !== false).map(b => b.name)) : new Set(o.groups); })();
    const step = q => {
      const EV = S.EV, R = S.opt.wR * S.dpr(), K = S.opt.wK, V = S.opt.wV;
      const sets = [];
      if (o.kind === 'gp') { const W = mul(S.VM(), RG.worldOf(o, EV)), ev = EV.gp.get(o.id) || []; ev.forEach((l, li) => { if (!l || o.layers[li].hide || o.layers[li].lock) return; for (const s of l.s) if (!s.mir) sets.push({ src: s.src, pos: i => ap(W, s.p[2 * i], s.p[2 * i + 1]), n: s.p.length >> 1, wg: () => s.src.wg || (s.src.wg = {}) }); }); }
      else if (o.kind === 'img' && o.mesh) { const W = mul(S.VM(), RG.worldOf(o, EV)), pts = EV.imgs.get(o.id) || RG.meshRest(o); sets.push({ pos: i => ap(W, pts[2 * i], pts[2 * i + 1]), n: pts.length >> 1, wg: () => o.wg }); }
      else if (o.kind === 'lat') { const L = EV.lats.get(o.id), M = mul(S.VM(), L.W); sets.push({ pos: i => ap(M, L.def[2 * i], L.def[2 * i + 1]), n: o.u * o.v, wg: () => o.wg }); }
      for (const s of sets) {
        const wg = s.wg(); let a = wg[g]; const hits = [];
        for (let i = 0; i < s.n; i++) { const pp = s.pos(i), d = Math.hypot(pp[0] - q[0], pp[1] - q[1]); if (d < R) hits.push([i, Math.pow(1 - d / R, 1.5) * K]); }
        if (!hits.length) continue; if (!a) a = wg[g] = new Array(s.n).fill(0);
        if (t === 'wblur') { const avg = hits.reduce((x, [i]) => x + (a[i] || 0), 0) / hits.length; for (const [i, f] of hits) a[i] = (a[i] || 0) + (avg - (a[i] || 0)) * f; }
        else for (const [i, f] of hits) { const v = a[i] || 0; a[i] = clamp(t === 'wadd' ? v + V * f * 0.5 : t === 'wsub' ? v - V * f * 0.5 : v + (V - v) * f, 0, 1); }
        if (S.opt.autoNorm) for (const [i] of hits) { // auto-normaliser : les autres groupes déformants se partagent 1 − poids
          let other = 0; for (const k in wg) if (k !== g && deform.has(k)) other += wg[k][i] || 0; const rem = 1 - a[i];
          if (other > 1e-6) { const f = rem / other; for (const k in wg) if (k !== g && deform.has(k) && wg[k][i]) wg[k][i] *= f; }
          else if (rem > 1e-3 && a[i] < 1 && t !== 'wblur') { /* rien d'autre : le point reste partiellement libre */ }
        }
      }
      S.redraw();
    };
    step(p);
    return { move: step, up() { const sets = RG.pointSets(o); for (const s of sets) for (const k in s.wg) s.wg[k] = s.wg[k].map(v => Math.round(v * 1000) / 1000); S.commit(null, { noHist: true }); } };
  };

  /* ======================= Actions des barres d'outils ======================= */
  S.action = k => {
    const P = S.P, o = S.active(), m = S.mode;
    const A = {
      add: () => S.addMenu(), autorig: () => S.autoRig(), parent: () => S.parentMenu(), dupo: dupObject, delo: delObject,
      layers: () => { S.tab = 'layers'; S.openSide(); }, mats: () => { S.tab = 'mats'; S.openSide(); }, grp: () => { S.tab = 'groups'; S.openSide(); },
      newdraw: () => S.newDrawing(true),
      all: () => selectAll(true), none: () => selectAll(false),
      del: delPoints, dupp: dupPoints, mirx: mirrorPoints, more: () => S.moreMenu(),
      mesh: () => S.meshSheet(o), latreset: () => S.commit(() => { o.d = o.d.map(() => 0); }),
      extrude: extrude, delb: delBones, subdiv: subdivBone, sym: symmetrize,
      key: S.insertKey, autoik: () => { S.opt.autoIK = !S.opt.autoIK; S.renderTools(); S.toastMode(); toast(S.opt.autoIK ? 'IK automatique activée' : 'IK automatique désactivée'); },
      restpose: () => S.commit(() => { const ids = S.bsel.size ? [...S.bsel] : Object.keys(o.pose); for (const id of ids) o.pose[id] = RG.rest0(); }),
      copyp: copyPose, pastep: () => pastePose(false),
      autow: () => S.autoWeightSheet(), pickb: () => { S.setPickBone(!S.isPickBone()); if (S.isPickBone()) toast('Touchez un os pour choisir son groupe'); },
      wops: () => S.weightOps(),
      clearg: () => clearTr('loc'), clearr: () => clearTr('rot'), clears: () => clearTr('scale')
    };
    (A[k] || (() => { }))();
  };
  function clearTr(what) {
    const o = S.active(); if (!o) return;
    S.commit(() => {
      if (S.mode === 'pose' && o.kind === 'arm') { for (const id of S.bsel) { const p = poseOf(o, id); if (what === 'loc') { p.lx = 0; p.ly = 0; } if (what === 'rot') p.r = 0; if (what === 'scale') { p.sx = 1; p.sy = 1; } } }
      else if (S.mode === 'object') { if (what === 'loc') { o.t.x = 0; o.t.y = 0; } if (what === 'rot') o.t.r = 0; if (what === 'scale') { o.t.sx = 1; o.t.sy = 1; } }
    });
  }
  function selectAll(on) {
    const o = S.active(); if (!o) return;
    if (S.mode === 'edit' && o.kind === 'gp') { S.psel.clear(); if (on) { const any = S.selPoints(o).length; if (!any) for (const [L, s] of S.editable(o)) S.psel.set(s, new Set(Array.from({ length: s.p.length >> 1 }, (_, i) => i))); } }
    else if (S.mode === 'edit' && o.kind === 'lat') { const m = new Set(); if (on && !(S.psel.get(o) || new Set()).size) for (let i = 0; i < o.u * o.v; i++) m.add(i); S.psel.set(o, m); }
    else if (S.mode === 'armedit' || S.mode === 'pose') { const vis = o.bones.filter(b => !b.hide && !S.collHidden(o, b)); if (on && S.bsel.size < vis.length) { S.bsel = new Set(vis.map(b => b.id)); if (S.mode === 'armedit') S.jsel = new Set(vis.flatMap(b => [b.id + ':h', b.id + ':t'])); } else { S.bsel.clear(); S.jsel.clear(); } }
    else if (S.mode === 'object') { if (on) S.P.objs.forEach(x => S.bsel.add('o:' + x.id)); else S.bsel.clear(); }
    S.redraw(); S.panel(); S.drawTL();
  }
  function dupObject() {
    const o = S.active(); if (!o) return;
    S.commit(() => { const c = JSON.parse(JSON.stringify(o)); c.id = uid(); c.name = RG.uniqueName(o.name, S.P.objs.map(x => x.name)); c.t.x += 30; c.t.y += 30; if (c.kind === 'arm') { const map = new Map(); c.bones.forEach(b => { const n = uid(); map.set(b.id, n); }); c.bones.forEach(b => { b.id = map.get(b.id); b.parent = b.parent && map.get(b.parent); for (const cn of b.cons) { cn.target = cn.target && (map.get(cn.target) || cn.target); if (cn.pole) cn.pole = map.get(cn.pole) || cn.pole; } }); const pose = {}; for (const k in c.pose) if (map.has(k)) pose[map.get(k)] = c.pose[k]; c.pose = pose; } S.P.objs.push(c); S.P.active = c.id; });
    toast('Objet dupliqué');
  }
  async function delObject() {
    const o = S.active(); if (!o) return; if (!await PA.confirmBox(`Supprimer « ${o.name} » ?`, 'Les modificateurs et contraintes qui le visent seront détachés.')) return;
    S.commit(() => {
      const P = S.P; P.objs = P.objs.filter(x => x !== o);
      for (const x of P.objs) { if (x.parent && x.parent.id === o.id) { x.parent = null; } for (const m of x.mods || []) if (m.obj === o.id) m.obj = null; if (x.zb && x.zb.arm === o.id) x.zb = null; }
      P.drivers = (P.drivers || []).filter(d => !(d.t && (d.t.arm === o.id || d.t.obj === o.id)));
      const act = RG.action(P); for (const a of P.actions) for (const k in a.curves) if (k.split('|')[1] === o.id) delete a.curves[k]; void act;
      P.active = P.objs.length ? P.objs[P.objs.length - 1].id : null; S.mode = 'object';
    });
    S.ui();
  }
  function delPoints() {
    const o = S.active(); if (!o || o.kind !== 'gp') return; const list = S.selPoints(o); if (!list.length) return toast('Aucun point sélectionné');
    S.commit(() => {
      for (const L of o.layers) for (const fr of L.frames) {
        const out = [];
        for (const s of fr.s) {
          const m = S.psel.get(s); if (!m || !m.size) { out.push(s); continue; }
          const n = s.p.length >> 1, keep = []; for (let i = 0; i < n; i++) if (!m.has(i)) keep.push(i);
          if (s.c || s.nl) { if (keep.length >= 3) out.push(subStroke(s, keep, s.c)); continue; }
          let run = []; const flush = () => { if (run.length >= 2) out.push(subStroke(s, run, false)); run = []; };
          for (let i = 0; i < n; i++) { if (m.has(i)) flush(); else run.push(i); } flush();
        }
        fr.s = out;
      }
      S.psel.clear();
    });
  }
  const subStroke = (s, idx, closed) => { const t = { ...s, p: [], pr: [], c: closed, wg: {} }; for (const i of idx) { t.p.push(s.p[2 * i], s.p[2 * i + 1]); t.pr.push(s.pr[i] ?? 1); } for (const g in s.wg || {}) t.wg[g] = idx.map(i => (s.wg[g] || [])[i] || 0); return t; };
  S.subStroke = subStroke;
  function dupPoints() {
    const o = S.active(); if (!o || o.kind !== 'gp') return; const list = S.selPoints(o); if (!list.length) return toast('Aucun point sélectionné');
    S.commit(() => { const nsel = new Map(); for (const [s, m, L] of list) { const fr = L.frames.find(f => f.s.includes(s)); const idx = [...m].sort((a, b) => a - b), whole = idx.length === s.p.length >> 1; const t = subStroke(s, idx, whole && s.c); t.p = t.p.map((v, i) => v + 20); fr.s.push(t); nsel.set(t, new Set(t.p.map((_, i) => i >> 1))); } S.psel = nsel; S.tool.edit = 'move'; });
    toast('Points dupliqués : glissez pour les placer');
  }
  function mirrorPoints() {
    const o = S.active(); if (!o || o.kind !== 'gp') return; const list = S.selPoints(o); if (!list.length) return toast('Aucun point sélectionné');
    S.commit(() => { let cx = 0, n = 0; for (const [s, m] of list) for (const i of m) { cx += s.p[2 * i]; n++; } cx /= n; for (const [s, m] of list) for (const i of m) s.p[2 * i] = 2 * cx - s.p[2 * i]; });
  }
  /* ---------- Squelette ---------- */
  function extrude() {
    const arm = S.active(), b = S.bone(arm, S.ab); if (!b) return toast('Choisissez un os');
    S.commit(() => { const dx = b.tail[0] - b.head[0], dy = b.tail[1] - b.head[1], k = 0.6; const nb = RG.bone(RG.uniqueName(b.name.replace(/(\.\d{3})?$/, ''), arm.bones.map(x => x.name)), b.tail.slice(), [b.tail[0] + dx * k, b.tail[1] + dy * k], b.id, true); nb.coll = b.coll; nb.color = b.color; arm.bones.push(nb); S.ab = nb.id; arm.ab = nb.id; S.bsel = new Set([nb.id]); S.jsel = new Set([nb.id + ':t']); });
    toast('Os extrudé : glissez sa queue pour l\'orienter');
  }
  async function delBones() {
    const arm = S.active(); const ids = S.bsel.size ? [...S.bsel] : S.ab ? [S.ab] : []; if (!ids.length) return toast('Aucun os sélectionné');
    S.commit(() => {
      const del = new Set(ids);
      for (const b of arm.bones) if (del.has(b.parent)) { let p = S.bone(arm, b.parent); while (p && del.has(p.id)) p = S.bone(arm, p.parent); b.parent = p ? p.id : null; b.conn = b.conn && !!p && p.tail[0] === b.head[0] && p.tail[1] === b.head[1]; }
      arm.bones = arm.bones.filter(b => !del.has(b.id));
      for (const b of arm.bones) b.cons = b.cons.filter(c => !del.has(c.target)).map(c => (c.pole && del.has(c.pole) ? { ...c, pole: null } : c));
      for (const id of del) delete arm.pose[id];
      S.P.drivers = (S.P.drivers || []).filter(d => !(d.t && del.has(d.t.bone)) && !(d.vars || []).some(v => del.has(v.bone)));
      for (const a of S.P.actions) for (const k in a.curves) if (del.has(k.split('|')[2])) delete a.curves[k];
      for (const x of S.P.objs) if (x.parent && x.parent.bone && del.has(x.parent.bone)) x.parent = { id: arm.id, bone: null, inv: x.parent.inv };
      S.bsel.clear(); S.jsel.clear(); S.ab = null;
    });
  }
  function subdivBone() {
    const arm = S.active(), b = S.bone(arm, S.ab); if (!b) return toast('Choisissez un os');
    S.commit(() => {
      const mid = [(b.head[0] + b.tail[0]) / 2, (b.head[1] + b.tail[1]) / 2], t = b.tail.slice(); b.tail = mid;
      const nb = RG.bone(RG.uniqueName(b.name.replace(/(\.\d{3})?$/, ''), arm.bones.map(x => x.name)), mid, t, b.id, true); nb.coll = b.coll; nb.color = b.color;
      for (const c of arm.bones) if (c.parent === b.id && c !== nb) c.parent = nb.id;
      arm.bones.splice(arm.bones.indexOf(b) + 1, 0, nb);
    });
  }
  function symmetrize() {
    const arm = S.active(); const ids = S.bsel.size ? [...S.bsel] : S.ab ? [S.ab] : []; if (!ids.length) return toast('Sélectionnez les os d\'un côté (noms en .G / .L / _gauche…)');
    let made = 0;
    S.commit(() => {
      const map = new Map();
      for (const id of ids) { const b = S.bone(arm, id), fn = RG.flipName(b.name); if (fn === b.name) continue; let t = arm.bones.find(x => x.name === fn); if (!t) { t = RG.bone(fn, [0, 0], [0, 1]); arm.bones.push(t); made++; } map.set(b.id, t); }
      for (const [sid, t] of map) {
        const b = S.bone(arm, sid); t.head = [-b.head[0], b.head[1]]; t.tail = [-b.tail[0], b.tail[1]];
        const pp = b.parent && S.bone(arm, b.parent); t.parent = pp ? (map.get(pp.id) || arm.bones.find(x => x.name === RG.flipName(pp.name)) || pp).id : null; t.conn = b.conn;
        for (const k of ['deform', 'inhR', 'segs', 'ein', 'eout', 'env', 'shape', 'shs', 'shr', 'color', 'coll', 'ikMin', 'ikMax']) t[k] = b[k];
        const fid = id => { if (!id) return id; const x = S.bone(arm, id); if (!x) return id; return (map.get(id) || arm.bones.find(y => y.name === RG.flipName(x.name)) || x).id; };
        t.hs = { ...b.hs, bone: fid(b.hs.bone) }; t.he = { ...b.he, bone: fid(b.he.bone) };
        t.cons = b.cons.map(c => { const n = JSON.parse(JSON.stringify(c)); n.id = uid(); n.target = fid(c.target); if (c.pole) n.pole = fid(c.pole); if (c.type === 'limitLoc') { const a = c.minX, z = c.maxX; n.minX = z == null ? null : -z; n.maxX = a == null ? null : -a; } return n; });
      }
    });
    toast(made ? `${made} os créé(s) en miroir` : 'Côté opposé mis à jour');
  }
  /* ---------- Copier / coller la pose ---------- */
  let poseClip = null;
  function copyPose() { const arm = S.active(); const ids = S.bsel.size ? [...S.bsel] : arm.bones.map(b => b.id); poseClip = ids.map(id => { const b = S.bone(arm, id); return [b.name, { ...RG.rest0(), ...(arm.pose[id] || {}) }]; }); toast(`Pose copiée (${ids.length} os)`); }
  function pastePose(mirror) {
    const arm = S.active(); if (!poseClip) return toast('Copiez d\'abord une pose');
    S.commit(() => {
      for (const [name, p] of poseClip) {
        const tn = mirror ? RG.flipName(name) : name, b = arm.bones.find(x => x.name === tn); if (!b) continue;
        const q = { ...p }; if (mirror) { q.lx = -q.lx; q.r = -q.r; }
        arm.pose[b.id] = q;
      }
      S.autoKey(arm, poseClip.map(([n]) => (arm.bones.find(x => x.name === (mirror ? RG.flipName(n) : n)) || {}).id).filter(Boolean));
    });
  }
  S.pastePose = pastePose;
})(window.PA);
