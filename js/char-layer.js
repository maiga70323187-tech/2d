/* Pixanim – calque « personnage » d'une animation image par image.
   Un personnage créé dans l'atelier Personnages (rig 2D) est importé dans une animation comme un calque à part.
   On le pose en glissant ses points : une clé est enregistrée sur l'image actuelle et les images intermédiaires
   sont calculées (mouvement doux ou linéaire). Le calque n'a pas de pixels : il est dessiné à la volée
   (écran, vignettes, pelure d'oignon, lecture, film, montage). Les images du personnage sont copiées dans le projet. */
'use strict';
(function (PA) {
  const { $, $$, esc, icon, toast, openSheet, closeSheet } = PA;
  const RG = PA.RG, E = PA.E, { mul, inv, ap, det, wrap } = RG.M;
  const C = PA.Char = { rev: 0, part: 'body', live: null, drag: null, clip: null };
  const HIT = 26;
  const clone = o => JSON.parse(JSON.stringify(o));
  const lerp = (a, b, u) => a + (b - a) * u;
  const isChar = L => !!(L && L.rig && L.rig.ch);
  C.isChar = isChar;
  C.has = P => !!(P && P.layers.some(isChar));

  /* ======================= Personnage prêt à dessiner (copie de travail) ======================= */
  const RT = new Map();
  function rtOf(P, L) {
    const k = P.id + '|' + L.id; let r = RT.get(k);
    if (r && r.src === L.rig.ch) return r;
    const ch = L.rig.ch, objs = clone(ch.objs);
    for (const o of objs) { if (o.kind === 'arm') o.pose = {}; if (o.key && o.key.startsWith('~char/')) o.key = P.id + '/' + o.key; }
    const Pc = { id: 'char:' + k, type: 'rig', name: ch.name, w: ch.w, h: ch.h, fps: P.fps || 12, start: 1, end: 1, frame: 1, objs, drivers: ch.drivers || [], actions: ch.actions || [], act: null, poses: ch.poses || [], lip: ch.lip || null, bg: { type: 'transparent' } };
    r = { src: ch, P: Pc, arms: objs.filter(o => o.kind === 'arm'), loaded: !objs.some(o => o.kind === 'img'), loading: null, cand: null };
    RT.set(k, r); return r;
  }
  C.ready = async (P, L) => { const r = rtOf(P, L); if (!r.loaded) { r.loading = r.loading || RG.loadImages(r.P).then(() => { r.loaded = true; }); await r.loading; } return r; };
  C.readyAll = async P => { for (const L of P.layers) if (isChar(L)) await C.ready(P, L); };
  C.reset = () => { RT.clear(); vcache.clear(); C.live = null; C.drag = null; };

  /* ======================= Clés et interpolation ======================= */
  function keyList(P, L) {
    const idx = new Map(P.frames.map((f, i) => [f.id, i])), out = [];
    for (const fid in L.rig.keys) { const i = idx.get(fid); if (i !== undefined) out.push({ i, fid, k: L.rig.keys[fid] }); }
    return out.sort((a, b) => a.i - b.i);
  }
  const ease = (u, m) => (m === 'linear' ? u : u * u * (3 - 2 * u));
  const full = (L, k) => ({ t: { ...L.rig.base, ...(k.t || {}) }, p: clone(k.p || {}) });
  function mix(L, A, B, u) {
    const lip = L.rig.ch.lip, t = { x: lerp(A.t.x, B.t.x, u), y: lerp(A.t.y, B.t.y, u), s: lerp(A.t.s, B.t.s, u), flip: A.t.flip };
    const p = {};
    for (const aid of new Set([...Object.keys(A.p), ...Object.keys(B.p)])) {
      const pa = A.p[aid] || {}, pb = B.p[aid] || {}, out = (p[aid] = {});
      for (const bid of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
        const x = { ...RG.rest0(), ...pa[bid] }, y = { ...RG.rest0(), ...pb[bid] }, o = (out[bid] = {});
        for (const c of RG.CH) o[c] = lip && lip.bone === bid && lip.ch === c ? x[c] : x[c] + (y[c] - x[c]) * u; // la bouche change d'un coup
      }
    }
    return { t, p };
  }
  function stateAt(P, L, fi, ks = keyList(P, L)) {
    if (!ks.length) return { t: { ...L.rig.base }, p: {} };
    let a = null, b = null;
    for (const x of ks) { if (x.i <= fi) a = x; else { b = x; break; } }
    if (!a) return full(L, b.k);
    if (!b || a.i === fi) return full(L, a.k);
    return mix(L, full(L, a.k), full(L, b.k), ease((fi - a.i) / (b.i - a.i), L.rig.ease));
  }
  C.stateAt = stateAt;
  /* ne garde que les valeurs différentes du repos */
  function prune(p) {
    const R = RG.rest0(), out = {};
    for (const aid in p) for (const bid in p[aid]) {
      const v = p[aid][bid], o = {};
      for (const c of RG.CH) if (v[c] !== undefined && Math.abs(v[c] - R[c]) > 1e-4) o[c] = Math.round(v[c] * 1e4) / 1e4;
      if (Object.keys(o).length) (out[aid] = out[aid] || {})[bid] = o;
    }
    return out;
  }
  function applyState(r, st) {
    for (const A of r.arms) { A.pose = {}; const ps = st.p[A.id]; if (ps) for (const id in ps) A.pose[id] = { ...RG.rest0(), ...ps[id] }; }
  }
  /* repère personnage → document : pieds (bas-centre au repos) posés en (x, y), échelle s, miroir */
  function charM(L, t) {
    const b = L.rig.box, ax = (b[0] + b[2]) / 2, ay = b[3], f = t.flip ? -1 : 1;
    return [t.s * f, 0, 0, t.s, t.x - t.s * f * ax, t.y - t.s * ay];
  }
  /* boîte englobante du personnage au repos (repère du personnage) */
  function sceneBox(r) {
    applyState(r, { p: {} }); const EV = RG.evaluate(r.P, 1, {});
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const add = q => { if (!Number.isFinite(q[0]) || !Number.isFinite(q[1])) return; x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); };
    for (const o of r.P.objs) {
      if (o.hide) continue;
      if (o.kind === 'gp') {
        const W = RG.worldOf(o, EV), ev = EV.gp.get(o.id); if (!ev) continue;
        ev.forEach((l, li) => { if (!o.layers[li] || o.layers[li].hide) return; for (const s of l.s) for (let i = 0; i < s.p.length; i += 2) add(ap(W, s.p[i], s.p[i + 1])); });
      } else if (o.kind === 'img') {
        const W = RG.worldOf(o, EV), pts = EV.imgs.get(o.id);
        if (pts) { for (let i = 0; i < pts.length; i += 2) add(ap(W, pts[i], pts[i + 1])); }
        else for (const [x, y] of [[-o.px, -o.py], [o.w - o.px, -o.py], [-o.px, o.h - o.py], [o.w - o.px, o.h - o.py]]) add(ap(W, x, y));
      }
    }
    if (!Number.isFinite(x0) || x1 - x0 < 1 || y1 - y0 < 1) return [0, 0, r.P.w || 100, r.P.h || 100];
    return [x0, y0, x1, y1].map(v => Math.round(v * 10) / 10);
  }

  /* ======================= Rendu ======================= */
  function paint(c, r, L, st, M) {
    applyState(r, st); const EV = RG.evaluate(r.P, 1, {});
    c.save(); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    RG.drawScene(c, r.P, EV, mul(M, charM(L, st.t)), { transparent: true });
    c.restore(); return EV;
  }
  const pool = new Map();
  function surf(tag, w, h) {
    let c = pool.get(tag); if (!c) { c = document.createElement('canvas'); pool.set(tag, c); }
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h); return c;
  }
  const plain = L => (L.opacity ?? 1) >= 0.999 && (!L.blend || L.blend === 'source-over');
  /* Dessine le calque L (image fid) sur c ; M : document → pixels de c. Les images du personnage doivent être chargées (C.ready). */
  C.drawInto = (c, P, L, fid, M) => {
    const r = rtOf(P, L), fi = P.frames.findIndex(f => f.id === fid); if (fi < 0 || !r.loaded) return;
    const st = stateAt(P, L, fi);
    if (plain(L)) { paint(c, r, L, st, M); return; }
    const S = surf('into', c.canvas.width, c.canvas.height); paint(S.getContext('2d'), r, L, st, M);
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = L.opacity ?? 1; c.globalCompositeOperation = L.blend || 'source-over'; c.drawImage(S, 0, 0); c.restore();
  };
  /* Vue de l'éditeur : image mise en cache tant que rien ne change */
  const vcache = new Map();
  C.drawView = (c, P, L, fi, M, onReady) => {
    const r = rtOf(P, L); if (!r.loaded) { C.ready(P, L).then(onReady); return; }
    const live = C.live && C.live.lid === L.id && C.live.fi === fi ? C.live.st : null, w = c.canvas.width, h = c.canvas.height;
    const ks = keyList(P, L), key = live ? null : `${C.rev}|${fi}|${P.frames[fi].id}|${ks.map(x => x.i).join(',')}|${M.map(v => v.toFixed(3)).join(',')}|${w}x${h}`;
    let e = vcache.get(L.id); if (!e) { e = { key: null, cv: document.createElement('canvas') }; vcache.set(L.id, e); }
    if (live || e.key !== key) {
      if (e.cv.width !== w || e.cv.height !== h) { e.cv.width = w; e.cv.height = h; }
      const x = e.cv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h);
      paint(x, r, L, live || stateAt(P, L, fi, ks), M); e.key = key;
    }
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = L.opacity ?? 1; c.globalCompositeOperation = L.blend || 'source-over'; c.drawImage(e.cv, 0, 0); c.restore();
  };
  /* Vignette (panneau des calques) */
  C.thumb = async (cv, P, L, fid) => {
    await C.ready(P, L); const c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height);
    C.drawInto(c, P, L, fid, [cv.width / P.w, 0, 0, cv.height / P.h, 0, 0]);
  };

  /* ======================= Points de pose ======================= */
  function candidates(r) {
    if (r.cand) return r.cand;
    const out = [];
    for (const A of r.arms) {
      const by = new Map(A.bones.map(b => [b.id, b])), driven = new Set(), targets = new Set();
      const hidden = b => b.hide || (A.colls || []).some(c => c.id === b.coll && c.vis === false);
      const poles = new Set();
      for (const b of A.bones) for (const c of b.cons || []) {
        if (c.on === false) continue;
        if (c.target) targets.add(c.target); if (c.pole) { targets.add(c.pole); poles.add(c.pole); }
        if (c.type === 'ik') { let cur = b, n = 0; const len = c.len || 2; while (cur && n < len) { driven.add(cur.id); cur = by.get(cur.parent); n++; } }
        if (['stretch', 'copyLoc', 'copyRot', 'copyTrans', 'copyScale', 'track', 'childOf'].includes(c.type)) driven.add(b.id);
      }
      for (const d of r.P.drivers || []) if (d.on !== false && d.t && d.t.t === 'bone' && d.t.arm === A.id) driven.add(d.t.bone);
      const headB = A.bones.find(b => /^(t[eê]te|head|cr[aâ]ne)$/i.test(b.name)) || A.bones.find(b => /t[eê]te|head/i.test(b.name));
      const isFace = b => { if (!headB || b === headB) return false; let cur = by.get(b.parent); while (cur) { if (cur === headB) return true; cur = by.get(cur.parent); } return false; };
      const list = [];
      const lip = r.P.lip;
      for (const b of A.bones) {
        if (hidden(b) || driven.has(b.id)) continue;
        if (lip && lip.bone === b.id && b.deform === false) continue; // forme de bouche : bouton « Bouche »
        const kind = !b.conn && (b.shape || !b.parent || targets.has(b.id) || b.deform === false) ? 'move' : 'rot';
        const adv = poles.has(b.id) || (kind === 'move' && b.deform === false && !b.shape && !targets.has(b.id) && !!b.parent);
        list.push({ arm: A.id, bid: b.id, b, kind, adv, at: kind === 'move' ? 'head' : 'tail', face: isFace(b), col: RG.BCOL[b.color] || (kind === 'move' ? '#ff5277' : '#2f9bff') });
      }
      // doublons exacts (ex. base et contrôle au même endroit) : on garde le dernier
      applyState(r, { p: {} }); const EV = RG.evaluate(r.P, 1, {}), Ae = EV.arms.get(A.id);
      const pos = h => { const e = Ae && Ae.bones.get(h.bid); return e ? (h.at === 'head' ? e.head : e.tail) : [0, 0]; };
      list.forEach((h, i) => { const q = pos(h); if (!list.slice(i + 1).some(o => { const s = pos(o); return Math.hypot(s[0] - q[0], s[1] - q[1]) < 2; })) out.push(h); });
    }
    return (r.cand = out);
  }
  /* nom parlant d'un point (affiché quand on le touche) */
  const NAMES = [[/^racine|^root/, 'Tout le corps'], [/ctrl_visage|^visage/, 'Tourner la tête'], [/ctrl_yeux|regard/, 'Regard'], [/cligne/, 'Cligner des yeux'], [/ctrl_bouche|^bouche/, 'Bouche', 1],
    [/sourcil/, 'Sourcil'], [/ik_main|^main/, 'Main', 1], [/pole_coude|coude/, 'Coude'], [/poignee_hanche|hanche/, 'Hanche', 1], [/poignee_pied|^pied|ik_pied/, 'Pied'], [/genou/, 'Genou'],
    [/^t[eê]te|head/, 'Tête', 1], [/^cou|neck/, 'Cou'], [/torse|poitrine|chest/, 'Torse'], [/bassin|hips|pelvis/, 'Bassin'], [/epaule|shoulder/, 'Épaule', 1], [/avant_bras/, 'Avant-bras'], [/^bras/, 'Bras'],
    [/cuisse/, 'Cuisse', 1], [/jambe|tibia/, 'Jambe', 1], [/queue|tail/, 'Queue', 1], [/oreille/, 'Oreille', 1], [/oeil|œil/, 'Œil']];
  const nice = n => {
    const x = NAMES.find(([re]) => re.test(n.toLowerCase())), base = x ? x[1] : n.replace(/[_.]/g, ' '), f = x && x[2];
    const sd = /[._](G|L)$/.test(n) ? (f ? ' gauche' : ' gauche') : /[._](D|R)$/.test(n) ? (f ? ' droite' : ' droit') : '';
    return base + sd;
  };
  C.niceName = nice;
  C.hasFace = (P, L) => candidates(rtOf(P, L)).some(h => h.face);
  function handles(P, L, fi) {
    const r = rtOf(P, L), st = C.live && C.live.lid === L.id && C.live.fi === fi ? C.live.st : stateAt(P, L, fi);
    applyState(r, st); const EV = RG.evaluate(r.P, 1, {}), Mc = mul(E.viewMatrix(), charM(L, st.t));
    const cands = candidates(r), face = cands.some(h => h.face), list = [];
    for (const h of cands) {
      if (face && h.face !== (C.part === 'face')) continue;
      if (h.adv && !L.rig.adv) continue;
      const A = EV.arms.get(h.arm), e = A && A.bones.get(h.bid); if (!e) continue;
      const Wm = mul(Mc, A.W), pt = h.at === 'head' ? e.head : e.tail, s = ap(Wm, pt[0], pt[1]), s0 = ap(Wm, e.head[0], e.head[1]);
      list.push({ ...h, x: s[0], y: s[1], hx: s0[0], hy: s0[1] });
    }
    const hS = Math.abs((L.rig.box[3] - L.rig.box[1]) * st.t.s * E.view.s);
    return { list, EV, st, Mc, r, R: Math.max(6, Math.min(10, hS / 40)) };
  }
  C.handleList = () => { const P = E.proj, L = P && E.curLayer(); if (!isChar(L)) return []; return handles(P, L, E.fi).list.map(h => ({ name: h.b.name, kind: h.kind, face: h.face, x: h.x, y: h.y })); };
  C.drawHandles = c => {
    const P = E.proj, L = P && E.curLayer(); if (!isChar(L) || !L.visible || E.playing) return;
    const r = rtOf(P, L); if (!r.loaded) return;
    const { list, R: R0 } = handles(P, L, E.fi);
    c.save(); c.lineCap = 'round';
    const seg = h => { c.beginPath(); c.moveTo(h.hx, h.hy); c.lineTo(h.x, h.y); c.stroke(); };
    c.strokeStyle = 'rgba(20,20,24,.5)'; c.lineWidth = R0 > 7 ? 5 : 4; list.forEach(h => h.kind === 'rot' && seg(h));
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = R0 > 7 ? 2 : 1.5; list.forEach(h => h.kind === 'rot' && seg(h));
    for (const h of list) {
      const on = C.drag && C.drag.h && C.drag.h.bid === h.bid && C.drag.h.arm === h.arm, R = (h.kind === 'move' ? R0 : R0 - 2) + (on ? 5 : 0);
      c.beginPath(); c.arc(h.x, h.y, R, 0, 7);
      if (h.kind === 'move') { c.fillStyle = h.col; c.fill(); c.lineWidth = 2.5; c.strokeStyle = '#fff'; c.stroke(); }
      else { c.fillStyle = '#fff'; c.fill(); c.lineWidth = 3; c.strokeStyle = h.col; c.stroke(); }
    }
    c.restore();
  };
  /* Cadrer : zoom de la vue sur le personnage (petit écran) */
  C.focus = () => {
    const P = E.proj, L = P && E.curLayer(); if (!isChar(L)) return;
    const st = stateAt(P, L, E.fi), M = charM(L, st.t), b = L.rig.box, pts = [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(([x, y]) => ap(M, x, y));
    const x0 = Math.min(...pts.map(p => p[0])), x1 = Math.max(...pts.map(p => p[0])), y0 = Math.min(...pts.map(p => p[1])), y1 = Math.max(...pts.map(p => p[1]));
    const r = $('#stage').getBoundingClientRect(), v = E.view, s = Math.min(r.width * 0.86 / Math.max(1, x1 - x0), r.height * 0.86 / Math.max(1, y1 - y0), v.fit * 40);
    Object.assign(v, { s, r: 0, tx: r.width / 2 - (x0 + x1) / 2 * s, ty: r.height / 2 - (y0 + y1) / 2 * s, auto: false });
    $('#resetView').hidden = false; E.redraw();
  };
  C.small = () => { const P = E.proj, L = P && E.curLayer(); if (!isChar(L)) return false; const st = stateAt(P, L, E.fi), h = Math.abs((L.rig.box[3] - L.rig.box[1]) * st.t.s * E.view.s); return h < $('#stage').getBoundingClientRect().height * 0.55; };
  function screenBox(H, L) {
    const b = L.rig.box, pts = [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]].map(([x, y]) => ap(H.Mc, x, y));
    return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
  }

  /* ======================= Historique ======================= */
  const snap = L => JSON.stringify({ keys: L.rig.keys, base: L.rig.base, ease: L.rig.ease, ik: !!L.rig.ik });
  function restore(lid, json) { const L = E.proj && E.proj.layers.find(l => l.id === lid); if (!isChar(L)) return; Object.assign(L.rig, JSON.parse(json)); changed(L); }
  function commit(L, before, fi) {
    const after = snap(L); if (after === before) { E.redraw(); return; }
    const lid = L.id; E.push({ undo: async () => restore(lid, before), redo: async () => restore(lid, after) });
    changed(L, fi);
  }
  function changed(L, fi) {
    C.rev++; E.dirtyMeta = true; E.saveSoon();
    const P = E.proj;
    if (fi === undefined) P.frames.forEach(f => E.invalidateFlat(f.id));
    else {
      let a = -1, b = P.frames.length;
      for (const x of keyList(P, L)) { if (x.i < fi) a = Math.max(a, x.i); else if (x.i > fi) b = Math.min(b, x.i); }
      for (let i = a + 1; i < b; i++) E.invalidateFlat(P.frames[i].id);
    }
    C.sync(); E.redraw();
  }
  /* modifie la clé de l'image actuelle (créée à partir de la pose calculée si besoin) */
  function editKey(fn) {
    const P = E.proj, L = E.curLayer(); if (!isChar(L)) return;
    const before = snap(L), fi = E.fi, fid = P.frames[fi].id, st = stateAt(P, L, fi);
    if (fn(st, L) === false) return;
    L.rig.keys[fid] = { t: st.t, p: prune(st.p) }; commit(L, before, fi);
  }

  /* ======================= Glisser les points ======================= */
  C.action = (p) => {
    const P = E.proj, L = E.curLayer(); if (!isChar(L)) return null;
    if (!L.visible) { toast('Calque masqué'); return null; }
    if (L.locked) { toast('Calque verrouillé'); return null; }
    const r = rtOf(P, L); if (!r.loaded) { C.ready(P, L).then(E.redraw); return null; }
    const fi = E.fi, fid = P.frames[fi].id, H = handles(P, L, fi);
    let best = null, bd = HIT;
    for (const h of H.list) { const d = Math.hypot(h.x - p.x, h.y - p.y); if (d <= bd) { bd = d; best = h; } }
    const before = snap(L), st = clone(H.st); let moved = false, move;
    if (best) {
      const A = H.EV.arms.get(best.arm), e0 = A.bones.get(best.bid), Wv = mul(H.Mc, A.W);
      const ps = (st.p[best.arm] = st.p[best.arm] || {}), cur = (ps[best.bid] = { ...RG.rest0(), ...(ps[best.bid] || {}) }), s0 = { ...cur };
      const hd = ap(Wv, e0.head[0], e0.head[1]), a0 = Math.atan2(p.y - hd[1], p.x - hd[0]);
      const M = mul(Wv, e0.base), Mi = inv(M), q0 = ap(Mi, p.x, p.y), b = best.b;
      const useIK = best.kind === 'rot' && L.rig.ik && b.parent && b.conn;
      move = q => {
        if (best.kind === 'move') { const q1 = ap(Mi, q.x, q.y); cur.lx = s0.lx + (q1[0] - q0[0]); cur.ly = s0.ly + (q1[1] - q0[1]); }
        else if (useIK) {
          applyState(r, st); const EV = RG.evaluate(r.P, 1, {}), A2 = EV.arms.get(best.arm), goal = ap(inv(mul(H.Mc, A2.W)), q.x, q.y);
          for (const [id, th] of RG.reach(A2, b, goal, 2)) { const o = (ps[id] = { ...RG.rest0(), ...(ps[id] || {}) }); o.r = th; }
        } else { const a = Math.atan2(q.y - hd[1], q.x - hd[0]), d = wrap(a - a0); cur.r = s0.r + (det(M) < 0 ? -d : d); }
      };
      C.drag = { h: best }; E.badge((best.kind === 'move' ? 'Déplacer : ' : 'Tourner : ') + nice(best.b.name));
    } else {
      const bx = screenBox(H, L), m = 12;
      if (p.x < bx[0] - m || p.x > bx[2] + m || p.y < bx[1] - m || p.y > bx[3] + m) { hint(); return null; }
      const d0 = E.toDoc(p.x, p.y), t0 = { ...st.t };
      move = q => { const d = E.toDoc(q.x, q.y); st.t.x = t0.x + d.x - d0.x; st.t.y = t0.y + d.y - d0.y; };
      C.drag = { h: null };
    }
    E.redraw();
    return {
      move(q) { if (!moved && Math.hypot(q.x - p.x, q.y - p.y) < 3) return; if (!moved) { moved = true; C.live = { lid: L.id, fi, st }; } move(q); E.redraw(); },
      up() { C.drag = null; if (!moved) { E.redraw(); return; } C.live = null; L.rig.keys[fid] = { t: st.t, p: prune(st.p) }; commit(L, before, fi); },
      cancel() { C.drag = null; C.live = null; E.redraw(); }
    };
  };
  let hintT = 0;
  function hint() { const now = Date.now(); if (now - hintT < 4000) return; hintT = now; toast('Glissez un point du personnage (ou le personnage lui-même). Deux doigts : zoomer.'); }

  /* ======================= Barre du personnage ======================= */
  function bar() {
    let b = $('#charBar');
    if (!b) { b = document.createElement('div'); b.id = 'charBar'; b.className = 'charbar'; $('#toolRow').appendChild(b); b.onclick = e => { const x = e.target.closest('[data-c]'); if (x) onBar(x.dataset.c); }; }
    return b;
  }
  const cb = (c, ic, label, cls = '') => `<button class="cbtn ${cls}" data-c="${c}" aria-label="${esc(label)}">${icon(ic)}<span>${esc(label)}</span></button>`;
  C.sync = () => {
    const P = E.proj, L = P && E.curLayer(), on = isChar(L), ed = $('#editor');
    const was = ed.classList.contains('charmode'); ed.classList.toggle('charmode', on);
    const b = bar();
    if (on) {
      const r = rtOf(P, L), face = candidates(r).some(h => h.face), ch = L.rig.ch, key = !!L.rig.keys[P.frames[E.fi].id];
      b.innerHTML = cb('key', 'kf', key ? 'Clé ✓' : 'Clé', key ? 'on' : '') + cb('focus', 'target', 'Cadrer') + cb('flip', 'fliph', 'Retourner') + cb('size', 'zoomin', 'Taille') +
        (face ? cb('part', C.part === 'face' ? 'bone' : 'mouth', C.part === 'face' ? 'Corps' : 'Visage') : '') +
        (ch.lip && ch.lip.bone ? cb('mouth', 'mouth', 'Bouche') : '') + ((ch.poses || []).length ? cb('expr', 'sparkle', 'Émotion') : '') + cb('more', 'more', 'Plus');
      if (!was && !localStorage.getItem('pixanim.charHint')) { localStorage.setItem('pixanim.charHint', '1'); toast('Glissez les points pour poser le personnage. Changez d\'image et reposez-le : les images entre deux sont calculées.', 5000); }
    } else { b.innerHTML = ''; C.part = 'body'; }
    C.markKeys();
  };
  C.onFrame = () => { const P = E.proj, L = P && E.curLayer(); if (!isChar(L)) return; const k = $('#charBar [data-c="key"]'); if (!k) return; const on = !!L.rig.keys[P.frames[E.fi].id]; k.classList.toggle('on', on); $('span', k).textContent = on ? 'Clé ✓' : 'Clé'; };
  C.markKeys = () => {
    const P = E.proj, L = P && E.curLayer(), on = isChar(L);
    $$('#strip .fr[data-fid]').forEach(b => b.classList.toggle('k', on && !!L.rig.keys[b.dataset.fid]));
  };
  C.isKey = fid => { const P = E.proj, L = P && E.curLayer(); return isChar(L) && !!L.rig.keys[fid]; };

  function onBar(c) {
    const P = E.proj, L = E.curLayer(); if (!isChar(L)) return; E.closePopover();
    const fid = P.frames[E.fi].id;
    if (c === 'key') {
      if (!L.rig.keys[fid]) { editKey(() => true); toast('Clé posée sur cette image'); return; }
      openSheet(`<h3>Clé de l'image ${E.fi + 1}</h3><p class="pnote">Une clé garde la pose de cette image. Entre deux clés, le mouvement est calculé.</p>
        <button class="mi" data-k="del" style="color:#ff6b6b">${icon('trash')}<span>Supprimer la clé</span></button>
        <button class="mi" data-k="prev">${icon('left')}<span>Aller à la clé précédente</span></button>
        <button class="mi" data-k="next">${icon('right')}<span>Aller à la clé suivante</span></button>`, s => {
        s.onclick = e => {
          const b = e.target.closest('[data-k]'); if (!b) return; closeSheet();
          if (b.dataset.k === 'del') { const before = snap(L), fi = E.fi; delete L.rig.keys[fid]; commit(L, before, fi); toast('Clé supprimée'); return; }
          const ks = keyList(P, L), dir = b.dataset.k === 'next' ? 1 : -1, t = dir > 0 ? ks.find(x => x.i > E.fi) : [...ks].reverse().find(x => x.i < E.fi);
          if (t) E.gotoFrame(t.i); else toast('Aucune autre clé');
        };
      });
      return;
    }
    if (c === 'rest') return editKey(st => { st.p = {}; });
    if (c === 'focus') { if (C.small()) C.focus(); else E.fitView(); return; }
    if (c === 'flip') return editKey(st => { st.t.flip = !st.t.flip; });
    if (c === 'size') return sizePop(L);
    if (c === 'part') { C.part = C.part === 'face' ? 'body' : 'face'; C.sync(); E.redraw(); toast(C.part === 'face' ? 'Points du visage' : 'Points du corps'); return; }
    if (c === 'mouth') return mouthSheet(L);
    if (c === 'expr') return exprSheet(L);
    if (c === 'more') return moreSheet(L);
  }
  function sizePop(L) {
    const P = E.proj, fi = E.fi, fid = P.frames[fi].id, s0 = L.rig.s0 || L.rig.base.s, st = stateAt(P, L, fi); let before = snap(L);
    const pct = () => Math.round(st.t.s / s0 * 100);
    const p = $('#popover'); p.dataset.k = 'charsize';
    p.innerHTML = `<h4>Taille du personnage <b id="csV">${pct()} %</b></h4><input type="range" id="csR" min="10" max="400" value="${pct()}"><p style="font-size:12px;color:var(--mute);margin-top:6px">Une clé est posée sur cette image.</p>`;
    p.hidden = false; const r = $('#csR', p); PA.paintRange && PA.paintRange(r);
    r.oninput = () => { st.t.s = s0 * r.value / 100; $('#csV', p).textContent = r.value + ' %'; L.rig.keys[fid] = { t: { ...st.t }, p: prune(st.p) }; C.rev++; E.redraw(); };
    r.onchange = () => { commit(L, before, fi); before = snap(L); };
  }
  function mouthSheet(L) {
    const lip = L.rig.ch.lip, vs = RG.VORDER.filter(v => lip.map[v] !== undefined);
    openSheet(`<h3>Bouche</h3><p class="pnote">La forme choisie reste jusqu'à la clé suivante.</p>${vs.map(v => `<button class="mi" data-v="${v}">${icon('mouth')}<span>${esc((RG.VISEMES || {})[v] || v)}</span></button>`).join('')}`, s => {
      s.onclick = e => {
        const b = e.target.closest('[data-v]'); if (!b) return; closeSheet();
        editKey(st => { const a = (st.p[lip.arm] = st.p[lip.arm] || {}), o = (a[lip.bone] = { ...RG.rest0(), ...(a[lip.bone] || {}) }); o[lip.ch] = lip.map[b.dataset.v]; });
      };
    });
  }
  function exprSheet(L) {
    const poses = L.rig.ch.poses || [];
    openSheet(`<h3>Expressions</h3><p class="pnote">Appliquée sur l'image actuelle (une clé est posée).</p>
      <button class="mi" data-x="-1">${icon('sparkle')}<span>Neutre</span></button>${poses.map((x, i) => `<button class="mi" data-x="${i}">${icon('sparkle')}<span>${esc(x.name)}</span></button>`).join('')}`, s => {
      s.onclick = e => {
        const b = e.target.closest('[data-x]'); if (!b) return; closeSheet(); const i = +b.dataset.x;
        editKey(st => {
          for (const x of poses) { const a = st.p[x.arm]; if (a) for (const id in x.bones) delete a[id]; } // efface l'expression précédente
          const x = poses[i]; if (!x) return;
          const a = (st.p[x.arm] = st.p[x.arm] || {}); for (const id in x.bones) a[id] = { ...RG.rest0(), ...x.bones[id] };
        });
      };
    });
  }
  function moreSheet(L) {
    const sw = on => `<i class="sw ${on ? 'on' : ''}"></i>`;
    openSheet(`<h3>${esc(L.name)}</h3>
      <button class="mi" data-m="rest">${icon('undo')}<span>Remettre au repos</span><small>pose de départ sur cette image</small></button>
      <button class="mi" data-m="copy">${icon('copy')}<span>Copier la pose</span></button>
      <button class="mi" data-m="paste">${icon('paste')}<span>Coller la pose</span></button>
      <div class="fld"><span>Mouvement entre les clés</span><div class="seg" id="chEase"><button data-v="smooth" class="${L.rig.ease !== 'linear' ? 'on' : ''}">Doux</button><button data-v="linear" class="${L.rig.ease === 'linear' ? 'on' : ''}">Régulier</button></div></div>
      <button class="mi" data-m="ik"><span>Bras et jambes : tirer le bout entraîne tout le membre</span>${sw(L.rig.ik)}</button>
      <button class="mi" data-m="adv"><span>Points avancés (coudes, hanches)</span>${sw(L.rig.adv)}</button>
      <button class="mi" data-m="pick">${icon('rig')}<span>Ajouter un autre personnage</span></button>
      <button class="mi" data-m="bake">${icon('brush')}<span>Convertir en dessin</span><small>pour retoucher au pinceau</small></button>
      <button class="mi" data-m="help">${icon('help')}<span>Comment animer un personnage</span></button>`, s => {
      $('#chEase', s).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; const before = snap(L); L.rig.ease = b.dataset.v; $$('#chEase button', s).forEach(x => x.classList.toggle('on', x === b)); commit(L, before); };
      s.onclick = e => {
        const b = e.target.closest('[data-m]'); if (!b) return; const m = b.dataset.m;
        if (m === 'ik') { const before = snap(L); L.rig.ik = !L.rig.ik; b.querySelector('.sw').classList.toggle('on', L.rig.ik); commit(L, before); return; }
        if (m === 'adv') { L.rig.adv = !L.rig.adv; b.querySelector('.sw').classList.toggle('on', L.rig.adv); E.dirtyMeta = true; E.saveSoon(); E.redraw(); return; }
        closeSheet();
        if (m === 'rest') return onBar('rest');
        if (m === 'copy') return C.copyPose();
        if (m === 'paste') return C.pastePose();
        if (m === 'pick') return C.pick();
        if (m === 'bake') return bake(L);
        if (m === 'help') return helpSheet();
      };
    });
  }
  C.copyPose = () => { const P = E.proj, L = E.curLayer(); if (!isChar(L)) return; C.clip = { src: L.rig.src, p: stateAt(P, L, E.fi).p }; toast('Pose copiée'); };
  C.pastePose = () => {
    const L = E.curLayer(); if (!isChar(L)) return; if (!C.clip) return toast('Copiez d\'abord une pose');
    if (C.clip.src !== L.rig.src) return toast('Cette pose vient d\'un autre personnage');
    editKey(st => { st.p = clone(C.clip.p); }); toast('Pose collée');
  };
  function helpSheet() {
    openSheet(`<h3>Animer un personnage</h3><div class="article" style="padding:0"><ol>
      <li>Placez-vous sur une image (bande du bas).</li>
      <li>Glissez les points : <b>rond plein</b> = déplacer, <b>rond blanc</b> = tourner le membre. Glissez le corps pour déplacer tout le personnage.</li>
      <li>Une <b>clé</b> est posée automatiquement (losange jaune sur l'image).</li>
      <li>Allez quelques images plus loin et changez la pose : les images entre les deux clés sont calculées.</li>
      <li>« Visage » montre les points du visage (sourcils, yeux, regard…), « Bouche » change la forme de la bouche.</li>
      <li>Deux doigts : zoomer et déplacer la vue pour voir les petits points.</li></ol>
      <p>Astuce : ajoutez des images vides (+) avant d'animer ; une seconde = ${E.proj ? E.proj.fps : 12} images.</p></div>`);
  }

  /* ======================= Import ======================= */
  C.pick = async () => {
    const P = E.proj; if (!P) return;
    let ps = []; try { ps = (await PA.DB.all('projects')).filter(p => p.type === 'rig'); } catch (e) { }
    ps.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    openSheet(`<h3>Ajouter un personnage</h3><p class="pnote">Il arrive sur son propre calque. Vous le posez ensuite en glissant ses points, image par image.</p>
      ${ps.length ? `<div class="mfilms">${ps.map(p => `<button data-id="${esc(p.id)}"><img src="${p.thumb || ''}" alt=""><span>${esc(p.name)}</span></button>`).join('')}</div>` : '<p class="pnote"><b>Aucun personnage pour l\'instant.</b></p>'}
      <button class="mi" data-new>${icon('plus')}<span>Créer un nouveau personnage</span></button>
      <button class="mi" data-conv>${icon('layers')}<span>Transformer mes calques en personnage<br><small style="color:var(--mute);font-weight:400">Ce que vous avez dessiné ici reçoit un squelette</small></span></button>`, s => {
      s.onclick = async e => {
        const b = e.target.closest('[data-id]'); if (b) { closeSheet(); await C.importInto(b.dataset.id); return; }
        if (e.target.closest('[data-new]')) { closeSheet(); C.returnTo = P.id; await E.close(); PA.App.createRig('guide'); }
        if (e.target.closest('[data-conv]')) { closeSheet(); C.fromLayers(); }
      };
    });
  };
  /* opt.src (calques transformés en personnage) : le personnage se pose exactement sur le dessin d'origine, au-dessus des calques sources, qui sont masqués */
  C.importInto = async (charId, opt = {}) => {
    const P = E.proj; if (!P) return; const src = opt.src || null;
    const R = await PA.DB.get('projects', charId); if (!R || R.type !== 'rig') return toast('Personnage introuvable');
    if (!(R.objs || []).some(o => o.kind === 'gp' || o.kind === 'img')) return toast('Ce personnage est vide');
    const prog = PA.progress('Import du personnage…'); let L, hid = false;
    try {
      await E.commitFloating();
      const asset = PA.uid(), objs = clone(R.objs), entries = [];
      for (const o of objs) {
        if (o.kind === 'arm') o.pose = {};
        if (o.kind === 'img' && o.key) { const b = await PA.DB.get('cells', o.key); const nk = `~char/${asset}/${o.id}`; if (b) entries.push([`${P.id}/${nk}`, b]); o.key = nk; }
      }
      if (entries.length) await PA.DB.putMany(entries);
      const used = new Set(); for (const o of objs) for (const b of o.bones || []) for (const c of b.cons || []) if (c.act) used.add(c.act);
      const ch = { name: R.name, w: R.w, h: R.h, objs, drivers: clone(R.drivers || []), actions: clone((R.actions || []).filter(a => used.has(a.id))), poses: clone(R.poses || []), lip: R.lip ? clone(R.lip) : null };
      L = { id: PA.uid(), name: (R.name || 'Personnage').slice(0, 30), visible: true, opacity: 1, locked: false, blend: 'source-over', rig: { v: 1, src: R.id, asset, ch, box: [0, 0, 1, 1], base: null, keys: {}, ease: 'smooth', ik: false } };
      const r = await C.ready(P, L), box = sceneBox(r); L.rig.box = box;
      const bw = box[2] - box[0], bh = box[3] - box[1];
      if (src && R.w === P.w && R.h === P.h) {
        // même cadre que l'animation : échelle 1, pieds au même endroit → le personnage recouvre exactement le dessin
        L.rig.s0 = 1; L.rig.base = { x: (box[0] + box[2]) / 2, y: box[3], s: 1, flip: false };
      } else {
        const s = Math.min(0.8 * P.h / bh, 0.9 * P.w / bw);
        L.rig.s0 = s; L.rig.base = { x: P.w / 2, y: Math.round(P.h * 0.92), s, flip: false };
      }
      L.rig.keys[E.curFrame().id] = { t: { ...L.rig.base }, p: {} };
      const ids = src ? P.layers.map((x, i) => (src.layers || []).includes(x.id) ? i : -1).filter(i => i >= 0) : [];
      const at = ids.length ? Math.max(...ids) + 1 : E.li + 1;
      P.layers.splice(at, 0, L); E.li = at;
      if (ids.length && src.hide !== false) for (const x of P.layers) if (src.layers.includes(x.id)) x.visible = false;
      hid = ids.length > 0 && src.hide !== false;
    } catch (e) { console.error(e); toast('Import impossible'); return; } finally { prog.close(); }
    C.rev++; PA.Layers.changed(); if (C.small()) C.focus();
    if (hid) { toast(`« ${L.name} » remplace votre dessin. Les calques d'origine sont masqués, pas supprimés. Glissez ses points pour l'animer.`, 5000); }
    else toast(`« ${L.name} » ajouté : glissez ses points pour le poser`, 3500);
    return L;
  };
  /* « Animer dans un projet… » (atelier Personnages, menu d'une carte) : choisir ou créer l'animation, puis importer */
  C.animateIn = async charId => {
    const R = PA.Rig && PA.Rig.P && PA.Rig.P.id === charId ? PA.Rig.P : await PA.DB.get('projects', charId); if (!R) return toast('Personnage introuvable');
    if (PA.Rig && PA.Rig.P === R) await PA.Rig.saveNow(true);
    let ps = []; try { ps = (await PA.DB.all('projects')).filter(p => p.type !== 'rig' && p.type !== 'montage'); } catch (e) { }
    ps.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    openSheet(`<h3>Animer « ${esc(R.name)} »</h3><p class="pnote">Le personnage arrive sur son propre calque dans l'animation choisie. Vous le posez ensuite image par image.</p>
      <button class="mi" data-n="h">${icon('plus')}<span>Nouvelle animation horizontale<br><small style="color:var(--mute);font-weight:400">16:9 · YouTube, Facebook (1280×720)</small></span></button>
      <button class="mi" data-n="v">${icon('plus')}<span>Nouvelle animation verticale<br><small style="color:var(--mute);font-weight:400">9:16 · statut WhatsApp, Reels, TikTok (720×1280)</small></span></button>
      ${ps.length ? `<p class="pnote" style="margin-top:10px">Ou ajoutez-le à une animation existante :</p><div class="mfilms">${ps.map(p => `<button data-id="${esc(p.id)}"><img src="${p.thumb || ''}" alt=""><span>${esc(p.name)}</span></button>`).join('')}</div>` : ''}`, s => {
      s.onclick = async e => {
        const n = e.target.closest('[data-n]'), b = e.target.closest('[data-id]'); if (!n && !b) return; closeSheet();
        let P;
        if (n) {
          const v = n.dataset.n === 'v', uid = PA.uid;
          P = { id: uid(), name: `Animation – ${R.name}`.slice(0, 40), w: v ? 720 : 1280, h: v ? 1280 : 720, fps: 12, bg: { type: 'paper', paper: 'white' }, bgVisible: true,
            layers: [{ id: uid(), name: 'Décor', visible: true, opacity: 1, locked: false, blend: 'source-over' }], frames: Array.from({ length: 24 }, () => ({ id: uid() })), created: Date.now(), updated: Date.now() };
          await PA.DB.put('projects', P);
        } else P = await PA.DB.get('projects', b.dataset.id);
        if (!P) return toast('Projet introuvable');
        await C.addTo(P, charId);
      };
    });
  };
  /* Ouvrir l'animation P (en quittant l'atelier Personnages) et y ajouter le personnage */
  C.addTo = async (P, charId, opt) => {
    if (PA.Rig && PA.Rig.P) { PA.Rig.stop && PA.Rig.stop(); await PA.Rig.saveNow(true); $('#rig').classList.remove('active'); PA.Rig.P = null; }
    if (E.proj && E.proj.id !== P.id) await E.close();
    if (!E.proj) await E.open(P);
    const fi = opt && opt.src ? E.proj.frames.findIndex(f => f.id === opt.src.frame) : -1;
    if (fi >= 0 && fi !== E.fi) await E.gotoFrame(fi, true);
    return C.importInto(charId, opt || {});
  };

  /* ======================= Calques de dessin → personnage ======================= */
  /* Le dessin de l'image actuelle, sur les calques choisis, devient un personnage (une pièce par calque, même cadre
     que l'animation). L'assistant pas à pas s'ouvre aux articulations ; à la fin, le personnage revient dans
     l'animation, posé exactement sur le dessin, et les calques d'origine sont masqués (pas supprimés). */
  const DECOR = /d[ée]cor|fond|arri[eè]re|paysage|ciel|\bsol\b|background|\bbg\b/i;
  function inkBox(cv) {
    const w = cv.width, h = cv.height, d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      let r = y * w * 4 + 3, a = -1, b = -1;
      for (let x = 0; x < w; x++, r += 4) if (d[r] > 8) { if (a < 0) a = x; b = x; }
      if (a >= 0) { if (y0 > y) y0 = y; y1 = y; if (a < x0) x0 = a; if (b > x1) x1 = b; }
    }
    return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
  }
  C.fromLayers = async pre => {
    const P = E.proj; if (!P) return;
    await E.commitFloating();
    const fid = E.curFrame().id; await E.ensureFrame(fid);
    const rows = [];
    for (let i = P.layers.length - 1; i >= 0; i--) {
      const L = P.layers[i]; if (isChar(L)) continue;
      const ce = E.cells.get(E.ckey(fid, L.id)), cv = ce && ce.cv;
      rows.push({ L, cv, box: cv ? inkBox(cv) : null });
    }
    const full = rows.filter(r => r.box);
    if (!full.length) return toast('Rien à transformer : dessinez d\'abord votre personnage sur cette image', 3500);
    const on = new Set(pre && pre.length ? full.filter(r => pre.includes(r.L.id)).map(r => r.L.id) : full.filter(r => r.L.visible && !DECOR.test(r.L.name)).map(r => r.L.id));
    if (!on.size) full.forEach(r => on.add(r.L.id));
    let hide = true;
    const sw = v => `<i class="sw ${v ? 'on' : ''}"></i>`;
    openSheet(`<h3>Transformer en personnage</h3>
      <p class="pnote">Le dessin de l'<b>image ${E.fi + 1}</b> sur les calques cochés devient un personnage. Vous placerez ensuite ses articulations avec l'assistant, puis il revient ici, au même endroit, prêt à animer.</p>
      ${rows.map(r => `<button class="mi cfl" data-l="${esc(r.L.id)}" ${r.box ? '' : 'disabled'}><canvas width="56" height="56"></canvas><span>${esc(r.L.name)}<br><small style="color:var(--mute);font-weight:400"></small></span>${r.box ? sw(on.has(r.L.id)) : ''}</button>`).join('')}
      <p class="pnote">Astuce : un calque par partie (tête, corps, bras gauche, jambe droite…) donne des membres qui bougent proprement ; les calques ainsi nommés se relient tout seuls. Un seul calque marche aussi : le dessin se plie autour des os.</p>
      <button class="mi" id="cfHide"><span>Masquer les calques d'origine à la fin<br><small style="color:var(--mute);font-weight:400">ils restent dans le projet</small></span>${sw(hide)}</button>
      <button class="cta" id="cfGo" style="margin-top:10px">Continuer</button>`, s => {
      const sub = (b, r) => { $('small', b).textContent = !r.box ? 'vide sur cette image' : on.has(r.L.id) ? 'fait partie du personnage' : r.L.visible ? 'reste un dessin' : 'calque masqué'; };
      $$('.cfl', s).forEach(b => {
        // vignette recadrée sur le dessin du calque, pour le reconnaître même s'il est petit dans l'image
        const r = rows.find(x => x.L.id === b.dataset.l), cv = $('canvas', b), c = cv.getContext('2d'); sub(b, r);
        c.fillStyle = '#fff'; c.fillRect(0, 0, 56, 56); if (!r.cv || !r.box) return;
        const [x0, y0, x1, y1] = r.box, m = Math.max(8, (x1 - x0) * 0.08, (y1 - y0) * 0.08), w = x1 - x0 + 2 * m, h = y1 - y0 + 2 * m, k = Math.min(52 / w, 52 / h, 2);
        c.drawImage(r.cv, x0 - m, y0 - m, w, h, (56 - w * k) / 2, (56 - h * k) / 2, w * k, h * k);
      });
      const sync = () => { $$('.cfl', s).forEach(b => sub(b, rows.find(x => x.L.id === b.dataset.l))); $('#cfGo', s).disabled = !on.size; $('#cfGo', s).textContent = on.size ? `Continuer avec ${on.size} calque${on.size > 1 ? 's' : ''}` : 'Cochez au moins un calque'; };
      sync();
      s.onclick = async e => {
        const b = e.target.closest('.cfl'); if (b && !b.disabled) { const id = b.dataset.l; on.has(id) ? on.delete(id) : on.add(id); $('.sw', b).classList.toggle('on', on.has(id)); return sync(); }
        if (e.target.closest('#cfHide')) { hide = !hide; $('#cfHide .sw', s).classList.toggle('on', hide); return; }
        if (e.target.closest('#cfGo') && on.size) { closeSheet(); await convert(P, fid, full.filter(r => on.has(r.L.id)), hide); }
      };
    });
  };
  async function convert(P, fid, list, hide) {
    let n = 1; try { n = (await PA.DB.all('projects')).filter(p => p.type === 'rig').length + 1; } catch (e) { }
    const def = list.length === 1 && !/^calque\s*\d*$/i.test(list[0].L.name) ? list[0].L.name : 'Personnage ' + n;
    const name = await PA.promptBox('Nom du personnage', def, 'Nom'); if (name === null || name === undefined) return;
    const prog = PA.progress('Création du personnage…');
    let R, fromSkel = false;
    try {
      R = RG.project({ name: (name || '').trim().slice(0, 40) || 'Personnage ' + n, w: P.w, h: P.h, fps: P.fps || 12 });
      const entries = [], names = [], objOf = new Map();
      // du calque du bas vers celui du haut : l'ordre d'empilement est conservé
      list.slice().reverse().forEach((r, z) => {
        const [x0, y0, x1, y1] = r.box, p = 2, a = Math.max(0, x0 - p), b = Math.max(0, y0 - p), w = Math.min(P.w, x1 + p) - a, h = Math.min(P.h, y1 + p) - b;
        const cv = PA.makeCanvas(w, h), c = cv.getContext('2d'); c.globalAlpha = r.L.opacity ?? 1; c.drawImage(r.cv, a, b, w, h, 0, 0, w, h);
        const key = `${R.id}/~img/${PA.uid()}`, nm = RG.uniqueName((r.L.name || 'Dessin').slice(0, 24), names); names.push(nm);
        const o = RG.img(nm, key, w, h, a + w / 2, b + h / 2); o.z = z + 1; R.objs.push(o); objOf.set(r.L.id, o);
        entries.push([key, cv]);
      });
      const blobs = [];
      for (const [key, cv] of entries) blobs.push([key, await PA.canvasToBlob(cv)]);
      await PA.DB.putMany(blobs);
      R.active = R.objs[R.objs.length - 1].id;
      R.guide = { v: 1, step: 'joints', mode: null, joints: [], skip: [], links: {}, arm: null, n: 0, imgK: 1, returnTo: P.id, src: { layers: list.map(r => r.L.id), frame: fid, hide } };
      // squelette déjà posé sur cette image (outil Squelette) : ses os deviennent les articulations, les calques attachés gardent leur os
      fromSkel = skelJoints(P, fid, R.guide, objOf);
      await PA.DB.put('projects', R);
    } catch (e) { console.error(e); prog.close(); return toast('Transformation impossible'); }
    prog.close();
    await E.close();
    try {
      await PA.Rig.open(R); await PA.Rig.saveNow(true);
      // squelette repris : on construit tout de suite (étape « Pièces »), rien à replacer
      if (fromSkel && PA.Rig.GD && PA.Rig.builderActive && PA.Rig.builderActive()) { await PA.Rig.GD.click('next'); toast('Squelette de votre image repris : vérifiez les pièces, puis « Suivant »', 3500); }
    } catch (e) { console.error(e); toast('Ouverture de l\'atelier impossible'); PA.App.home(); }
  }
  /* Os de l'outil Squelette (frame.sk) → articulations libres de l'assistant.
     Un os = de son articulation de départ à son bout ; un os parti du bout de son parent y reste accroché. */
  function skelJoints(P, fid, d, objOf) {
    const fi = P.frames.findIndex(f => f.id === fid), g = PA.Skel && fi >= 0 ? PA.Skel.get(fi) : null;
    if (!g || !g.sk.b.length) return false;
    const B = g.sk.b, byId = new Map(B.map(b => [b.id, b])), J = [], r1 = v => Math.round(v * 10) / 10, near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 4;
    let n = 0;
    const add = (x, y, p, named) => { const j = { id: PA.uid(), k: null, x: r1(x), y: r1(y), p: p ? p.id : null }; if (named) j.n = ++n; J.push(j); return j; };
    const head = new Map(), tail = new Map(), roots = B.filter(b => !b.p || !byId.has(b.p));
    const R0 = add(roots[0].x, roots[0].y, null, false);
    const headOf = b => {
      if (head.has(b.id)) return head.get(b.id);
      let j; const pb = b.p && byId.get(b.p);
      if (!pb) j = near([b.x, b.y], [R0.x, R0.y]) ? R0 : add(b.x, b.y, R0, true);
      else if (near([b.x, b.y], [pb.ex, pb.ey])) j = tailOf(pb);
      else if (near([b.x, b.y], [pb.x, pb.y])) j = headOf(pb);
      else j = add(b.x, b.y, tailOf(pb), true);
      head.set(b.id, j); return j;
    };
    const tailOf = b => { if (tail.has(b.id)) return tail.get(b.id); const h = headOf(b), j = add(b.ex, b.ey, h, true); tail.set(b.id, j); return j; };
    for (const b of B) tailOf(b);
    d.mode = 'free'; d.joints = J; d.n = n; d.fromSkel = true;
    // calques attachés en bloc à un os → la pièce suit cet os (nom de l'os construit : « os » + numéro de son bout)
    for (const [lid, bid] of Object.entries(P.skBind || {})) { const o = objOf.get(lid), t = tail.get(bid); if (o && t) d.links[o.id] = 'os' + t.n; }
    return true;
  }
  /* Les images copiées ne sont supprimées que si plus aucun calque ne les utilise */
  C.removed = async (P, L) => {
    if (!isChar(L)) return; RT.delete(P.id + '|' + L.id); vcache.delete(L.id);
    if (P.layers.some(x => x !== L && isChar(x) && x.rig.asset === L.rig.asset)) return;
    try { await PA.DB.delPrefix(`${P.id}/~char/${L.rig.asset}/`); } catch (e) { console.warn(e); }
  };
  C.cloneRig = rig => clone(rig);
  C.bakeLayer = L => bake(L);

  /* Convertir en dessin : chaque image devient une cellule normale (retouchable au pinceau) */
  async function bake(L) {
    if (!await PA.confirmBox('Convertir en dessin', 'Le personnage devient un calque de dessin normal : vous pourrez le retoucher au pinceau, mais plus le poser avec les points. L\'historique d\'annulation sera vidé.', 'Convertir', false)) return;
    const P = E.proj, prog = PA.progress('Conversion en dessin…');
    try {
      await C.ready(P, L); const cv = PA.makeCanvas(P.w, P.h), c = cv.getContext('2d');
      for (let i = 0; i < P.frames.length; i++) {
        const f = P.frames[i]; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, P.w, P.h);
        const r = rtOf(P, L); paint(c, r, L, stateAt(P, L, i), [1, 0, 0, 1, 0, 0]);
        const blob = await PA.canvasToBlob(cv), k = E.ckey(f.id, L.id);
        E.cells.set(k, { cv: null, blob, dirty: true }); E.pendingDel.delete(k); prog.set((i + 1) / P.frames.length);
      }
      const asset = L.rig.asset; delete L.rig;
      if (!P.layers.some(x => isChar(x) && x.rig.asset === asset)) await PA.DB.delPrefix(`${P.id}/~char/${asset}/`);
    } finally { prog.close(); }
    vcache.delete(L.id); E.clearHistory(); PA.Layers.changed(); await E.saveNow(); toast('Personnage converti en dessin');
  }
})(window.PA);
