/* Pixanim – traits vectoriels de l'animation image par image.
   Chaque trait de pinceau (et chaque forme) est gardé comme une suite de points : position, pression, vitesse, épaisseur,
   comme les traits de Grease Pencil et de l'atelier Personnages. La sculpture déplace ces points et le trait est redessiné
   net avec son pinceau, sans flou. La cellule (calque × image) reste une image ordinaire pour la lecture, l'export,
   la pelure d'oignon : fond en pixels (dessin d'avant, remplissages) + traits rejoués dans l'ordre.
   Un trait n'est jamais modifié après coup : on le remplace par une copie (l'historique garde les anciennes listes). */
'use strict';
(function (PA) {
  const { makeCanvas, clamp } = PA;
  const E = PA.E;
  const VX = PA.Vec = {};
  E.vec = new Map();

  const BB = new WeakMap(), IB = new WeakMap(); // boîtes englobantes ; PNG des images
  const q2 = v => Math.round(v * 100) / 100, q3 = v => Math.round(v * 1000) / 1000;
  VX.quant = p => { for (let i = 0; i < p.length; i += 5) { p[i] = q2(p[i]); p[i + 1] = q2(p[i + 1]); p[i + 2] = q3(p[i + 2]); p[i + 3] = q3(p[i + 3]); p[i + 4] = q3(p[i + 4]); } return p; };
  const key = (fid, lid) => E.proj.id + '/~vec/' + fid + '/' + lid;
  VX.key = key;

  /* ======================= Géométrie ======================= */
  function bbox(it) {
    let b = BB.get(it); if (b) return b;
    if (it.im) b = { x0: it.x, y0: it.y, x1: it.x + it.im.width, y1: it.y + it.im.height };
    else {
      const P = it.p; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, km = 0;
      for (let i = 0; i < P.length; i += 5) { const x = P[i], y = P[i + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (P[i + 4] > km) km = P[i + 4]; }
      const m = it.f === 2 ? 2 : it.w / 2 * Math.max(km, 0.05) * 1.6 + 3;
      b = { x0: x0 - m, y0: y0 - m, x1: x1 + m, y1: y1 + m };
    }
    BB.set(it, b); return b;
  }
  const isect = (a, b) => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
  const inter = (a, b) => !!a && !!b && a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
  const union = (a, b) => !a ? (b ? { ...b } : null) : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
  function region(b) {
    if (!b) return null; const P = E.proj;
    const x = clamp(Math.floor(b.x0), 0, P.w), y = clamp(Math.floor(b.y0), 0, P.h), x1 = clamp(Math.ceil(b.x1), 0, P.w), y1 = clamp(Math.ceil(b.y1), 0, P.h);
    return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
  }
  const full = () => ({ x0: 0, y0: 0, x1: E.proj.w, y1: E.proj.h });
  Object.assign(VX, { bbox, inter, union, region, dirtyBox: it => BB.delete(it) });
  // un point du trait à moins de R de (x, y) ?
  VX.near = (P, x, y, R) => { const R2 = R * R; for (let i = 0; i < P.length; i += 5) { const dx = P[i] - x, dy = P[i + 1] - y; if (dx * dx + dy * dy < R2) return true; } return false; };

  /* Resserre les points d'un trait sans changer son dessin : les tampons tombent aux mêmes endroits
     (la vitesse d'un point inséré est celle de la fin du segment, comme au tracé).
     near, R : seulement les segments à moins de R de ces centres ; qz : points ajoutés arrondis (ils changent alors un peu le dessin).
     Renvoie { it, src } : src[j] = indice d'origine du point j (−1 : point ajouté), null si rien n'est ajouté. */
  function densifyMap(it, step, near, R, qz) {
    const P = it.p, n = P.length / 5, segs = it.cl ? n : n - 1;
    const close = (a, b) => {
      if (!near) return true;
      const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], l2 = dx * dx + dy * dy || 1;
      for (const c of near) { const u = clamp(((c.x - P[a]) * dx + (c.y - P[a + 1]) * dy) / l2, 0, 1); if (Math.hypot(c.x - P[a] - u * dx, c.y - P[a + 1] - u * dy) < R) return true; }
      return false;
    };
    const long = i => { const a = i * 5, b = ((i + 1) % n) * 5; return Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1]) > step && close(a, b); };
    let need = false; for (let i = 0; i < segs && !need; i++) if (long(i)) need = true;
    if (!need) return { it, src: null };
    const out = [], src = [], pos = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const a = i * 5; pos[i] = src.length; out.push(P[a], P[a + 1], P[a + 2], P[a + 3], P[a + 4]); src.push(i);
      if (i >= segs || !long(i)) continue;
      const b = ((i + 1) % n) * 5, m = Math.floor(Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1]) / step);
      for (let q = 1; q <= m; q++) {
        const u = q / (m + 1), x = P[a] + (P[b] - P[a]) * u, y = P[a + 1] + (P[b + 1] - P[a + 1]) * u, pr = P[a + 2] + (P[b + 2] - P[a + 2]) * u, k = P[a + 4] + (P[b + 4] - P[a + 4]) * u;
        if (qz) out.push(q2(x), q2(y), q3(pr), P[b + 3], q3(k)); else out.push(x, y, pr, P[b + 3], k);
        src.push(-1);
      }
    }
    const o = { ...it, p: out };
    if (it.sy) { o.sy = it.sy.slice(); for (let q = 0; q < o.sy.length; q += 4) o.sy[q] = pos[o.sy[q]]; }
    return { it: o, src };
  }
  const densify = (it, step) => densifyMap(it, step).it;
  Object.assign(VX, { densify, densifyMap });
  /* Morceau d'un trait coupé (gomme, lasso) : il reprend l'espacement des tampons et le hasard du trait entier,
     le morceau qui reste est donc dessiné exactement comme avant (sauf son nouveau bout). ph : PA.Brushes.phases(it) */
  function piece(it, idx, ph) {
    const p = [], sy = [], I = it.sy, has = new Set(); if (I) for (let q = 0; q < I.length; q += 4) has.add(I[q]);
    idx.forEach((i, k) => {
      for (let c = 0; c < 5; c++) p.push(it.p[i * 5 + c]);
      if (k === 0 || i === 0 || has.has(i)) sy.push(k, ph[i * 3], ph[i * 3 + 1], ph[i * 3 + 2]); // départ, tour du contour fermé, reprises
    });
    const o = { ...it, p, sy, d0: ph[idx[0] * 3 + 1] }; delete o.cl; return o;
  }
  // découpe en morceaux les points gardés (keep[i]) ; un contour fermé coupé devient ouvert
  function runs(it, keep) {
    const n = keep.length, out = [];
    let start = 0; if (it.cl) { const f = keep.indexOf(0); if (f < 0) return [it]; start = f; }
    const ph = PA.Brushes.phases(it);
    let run = []; const flush = () => { if (run.length >= 2) out.push(piece(it, run, ph)); run = []; };
    for (let m = 0; m < n; m++) { const i = (start + m) % n; if (keep[i]) run.push(i); else flush(); }
    flush(); return out;
  }
  // zone qui change quand on retire les points non gardés d'un trait (points retirés et leurs voisins, avec l'épaisseur)
  function cutBox(it, keep) {
    const P = it.p, n = keep.length; let b = null, km = 0;
    const add = i => { const x = P[i * 5], y = P[i * 5 + 1]; if (P[i * 5 + 4] > km) km = P[i * 5 + 4]; b = b ? { x0: Math.min(b.x0, x), y0: Math.min(b.y0, y), x1: Math.max(b.x1, x), y1: Math.max(b.y1, y) } : { x0: x, y0: y, x1: x, y1: y }; };
    for (let i = 0; i < n; i++) if (!keep[i]) { add(i); if (i > 0 || it.cl) add((i - 1 + n) % n); if (i < n - 1 || it.cl) add((i + 1) % n); }
    if (!b) return null;
    if (it.cl) add(0); // contour fermé ouvert : le tampon de départ disparaît
    const m = it.w / 2 * Math.max(km, 0.05) * 1.6 + 3;
    return { x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m };
  }
  /* Nouvelle version nu d'un trait qui remplace prev sur la cellule (src : comme densifyMap ; null : mêmes indices).
     Renvoie la zone où le dessin change (null : rien) et pose les points de reprise de nu : après chaque partie modifiée,
     le trait reprend l'état qu'avait prev, si bien que hors de ces parties ses tampons ne bougent pas d'un pixel. */
  function patch(prev, nu, src) {
    const P = prev.p, Q = nu.p, n = Q.length / 5, m = P.length / 5;
    const whole = () => { delete nu.sy; BB.delete(nu); return union(bbox(prev), bbox(nu)); };
    if (prev.im || nu.im || prev.f || nu.f || (!src && n !== m) || nu.b !== prev.b || nu.w !== prev.w || nu.sd !== prev.sd || (nu.d0 || 0) !== (prev.d0 || 0) || !!nu.cl !== !!prev.cl || !!nu.mr !== !!prev.mr || !!nu.e !== !!prev.e) return whole();
    const sp = j => src ? src[j] : j, ch = new Uint8Array(n); let nch = 0;
    for (let j = 0; j < n; j++) {
      const i = sp(j); if (i < 0) { ch[j] = 1; nch++; continue; }
      const a = i * 5, b = j * 5;
      if (P[a] !== Q[b] || P[a + 1] !== Q[b + 1] || P[a + 2] !== Q[b + 2] || P[a + 3] !== Q[b + 3] || P[a + 4] !== Q[b + 4]) { ch[j] = 1; nch++; }
    }
    const look = nu.o !== prev.o || nu.c !== prev.c; // couleur, opacité : tout le trait
    const cyc = !!nu.cl && n > 2;
    if (nch === n) return whole();
    // reprises d'avant, sur les points inchangés
    const pos = new Int32Array(m).fill(-1); for (let j = 0; j < n; j++) { const i = sp(j); if (i >= 0) pos[i] = j; }
    const sy = new Map();
    if (prev.sy) for (let q = 0; q < prev.sy.length; q += 4) { const j = pos[prev.sy[q]]; if (j >= 0 && !ch[j]) sy.set(j, [prev.sy[q + 1], prev.sy[q + 2], prev.sy[q + 3]]); }
    let bb = null, ph = null;
    const span = (A, a, b, cyc2) => { // boîte des points a..b (en tournant si besoin), avec l'épaisseur
      const N = A.length / 5; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, km = 0;
      for (let t = 0, i = a; t <= N; t++, i = (i + 1) % N) { const o = i * 5; if (A[o] < x0) x0 = A[o]; if (A[o] > x1) x1 = A[o]; if (A[o + 1] < y0) y0 = A[o + 1]; if (A[o + 1] > y1) y1 = A[o + 1]; if (A[o + 4] > km) km = A[o + 4]; if ((i === b && t > 0) || (!cyc2 && i === N - 1)) break; }
      return { x0, y0, x1, y1, km };
    };
    const addBox = (it, r) => { const mg = it.w / 2 * Math.max(r.km, 0.05) * 1.6 + 3; bb = union(bb, { x0: r.x0 - mg, y0: r.y0 - mg, x1: r.x1 + mg, y1: r.y1 + mg }); };
    if (nch) {
      let s0 = 0; if (cyc) { s0 = ch.indexOf(0); }
      for (let t = 0; t < n;) {
        const j = cyc ? (s0 + t) % n : t; if (!ch[j]) { t++; continue; }
        let e = t; while (e + 1 < n && ch[cyc ? (s0 + e + 1) % n : e + 1]) e++;
        const a = j, b = cyc ? (s0 + e) % n : e; t = e + 1;
        const hasB = cyc || a > 0, hasA = cyc || b < n - 1, ja = (a - 1 + n) % n, jb = (b + 1) % n;
        addBox(nu, span(Q, hasB ? ja : 0, hasA ? jb : n - 1, cyc));
        addBox(prev, span(P, hasB ? sp(ja) : 0, hasA ? sp(jb) : m - 1, cyc));
        if (hasA && jb !== 0) { // reprise juste après la partie modifiée
          if (!ph) ph = PA.Brushes.phases(prev);
          const i = sp(jb); sy.set(jb, [ph[i * 3], ph[i * 3 + 1], ph[i * 3 + 2]]);
        }
      }
    }
    if (sy.size) { const o = []; for (const j of [...sy.keys()].sort((x, y) => x - y)) o.push(j, ...sy.get(j)); nu.sy = o; } else delete nu.sy;
    BB.delete(nu);
    return look ? union(bb, union(bbox(prev), bbox(nu))) : bb;
  }
  VX.patch = patch; VX._runs = runs; VX._cutBox = cutBox;
  const inPoly = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
  VX.inPoly = inPoly;

  /* ======================= Rendu ======================= */
  /* Rendu. L'anticrénelage d'un tampon change si on décale le dessin (dégradés, ellipses tournées) ou si on le découpe
     (clip) : les traits sont donc rendus sur un brouillon de la taille du document, sans décalage ni découpe, puis seule la
     zone voulue est posée sur la cellule. Les traits opaques qui se suivent dans la liste partagent le même brouillon
     (une seule copie par zone) ; un trait transparent, une gomme ou une image coupent le groupe, toujours aux mêmes endroits
     de la liste : un trait redessiné dans n'importe quelle zone donne donc exactement les mêmes pixels. */
  const SCR = new Map();
  function scr(w, h) {
    const W = Math.ceil(w / 256) * 256, H = Math.ceil(h / 256) * 256, k = W + 'x' + H;
    let c = SCR.get(k); if (c) { SCR.delete(k); SCR.set(k, c); return c; }
    c = makeCanvas(W, H); SCR.set(k, c);
    if (SCR.size > 3) SCR.delete(SCR.keys().next().value);
    return c;
  }
  const clip = (b, rg) => { const x0 = Math.max(rg.x, Math.floor(b.x0)), y0 = Math.max(rg.y, Math.floor(b.y0)), x1 = Math.min(rg.x + rg.w, Math.ceil(b.x1)), y1 = Math.min(rg.y + rg.h, Math.ceil(b.y1)); return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null; };
  // un groupe de traits sur le brouillon, posé sur c (zone rg) avec l'opacité o (gomme : retire)
  function layer(c, items, rg, o, e) {
    let u = null; for (const it of items) u = union(u, bbox(it));
    const z = u && clip(u, rg); if (!z) return;
    const s = scr(z.x + z.w, z.y + z.h), x = s.getContext('2d'), cull = { x0: z.x, y0: z.y, x1: z.x + z.w, y1: z.y + z.h };
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(z.x, z.y, z.w, z.h);
    for (const it of items) { x.save(); PA.Brushes.replay(x, it, cull); x.restore(); }
    c.globalAlpha = o; c.globalCompositeOperation = e ? 'destination-out' : 'source-over';
    c.drawImage(s, z.x, z.y, z.w, z.h, z.x, z.y, z.w, z.h);
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  }
  function drawIm(c, it, rg) {
    const z = clip({ x0: it.x, y0: it.y, x1: it.x + it.im.width, y1: it.y + it.im.height }, rg); if (!z) return;
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.drawImage(it.im, z.x - it.x, z.y - it.y, z.w, z.h, z.x, z.y, z.w, z.h);
  }
  const solid = it => !it.im && !it.e && (it.o ?? 1) >= 1;
  // pose la liste d'éléments dans la zone rg de c (par-dessus ce qui y est)
  function paint(c, list, rg) {
    const b = { x0: rg.x, y0: rg.y, x1: rg.x + rg.w, y1: rg.y + rg.h }; let g = [];
    const flushG = () => { if (g.length) layer(c, g, rg, 1, false); g = []; };
    for (const it of list) {
      if (solid(it)) { if (inter(bbox(it), b)) g.push(it); continue; }
      flushG(); // coupe le groupe même si l'élément est hors zone (mêmes groupes partout)
      if (!inter(bbox(it), b)) continue;
      if (it.im) drawIm(c, it, rg); else layer(c, [it], rg, it.o ?? 1, it.e);
    }
    flushG();
  }
  // aperçu d'un élément seul (objet flottant)
  function drawItem(c, it, rg) { if (it.im) drawIm(c, it, rg); else layer(c, [it], rg, it.o ?? 1, it.e); }
  VX.render = (c, it) => { if (it.im) c.drawImage(it.im, it.x, it.y); else PA.Brushes.replay(c, it, null); };
  /* Redessine la zone rg de la cellule : fond puis éléments dans l'ordre */
  function recomposite(fid, lid, V, rg) {
    if (!rg) return; const cv = E.cellCv(fid, lid), c = cv.getContext('2d');
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.clearRect(rg.x, rg.y, rg.w, rg.h);
    if (V.base) c.drawImage(V.base, rg.x, rg.y, rg.w, rg.h, rg.x, rg.y, rg.w, rg.h);
    paint(c, V.s, rg);
    c.restore();
  }
  VX.recomposite = recomposite;

  /* ======================= Stockage ======================= */
  VX.reset = blobs => { E.vec = new Map(); if (blobs) for (const [k, b] of blobs) if (k.includes('/~vec/')) E.vec.set(k, { blob: b, loaded: false, s: null, base: null }); };
  const touch = V => { V.dirty = true; V.ver = (V.ver || 0) + 1; V.used = performance.now(); };
  VX.touch = touch;
  async function toCanvas(b) { const bm = await createImageBitmap(b), cv = makeCanvas(bm.width, bm.height); cv.getContext('2d').drawImage(bm, 0, 0); bm.close && bm.close(); return cv; }
  /* Format : 4 octets (taille du JSON) + JSON + images PNG à la suite (un seul Blob par cellule) */
  async function pack(V) {
    const s = V.s.slice(), base = V.base, parts = [], lens = [], json = { v: 1, base: -1, s: [] };
    const add = b => { parts.push(b); lens.push(b.size); return parts.length - 1; };
    if (base) { if (!V.baseBlob) V.baseBlob = await PA.canvasToBlob(base); json.base = add(V.baseBlob); }
    for (const it of s) {
      if (it.im) { let b = IB.get(it); if (!b) { b = await PA.canvasToBlob(it.im); IB.set(it, b); } json.s.push({ im: add(b), x: it.x, y: it.y }); }
      else json.s.push(it);
    }
    json.l = lens;
    const txt = new TextEncoder().encode(JSON.stringify(json)), h = new ArrayBuffer(4); new DataView(h).setUint32(0, txt.length, true);
    return new Blob([h, txt, ...parts], { type: 'application/octet-stream' });
  }
  async function unpack(V) {
    const buf = await V.blob.arrayBuffer(), n = new DataView(buf).getUint32(0, true);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
    let off = 4 + n; const blobs = (json.l || []).map(len => { const b = V.blob.slice(off, off + len, 'image/png'); off += len; return b; });
    V.base = json.base >= 0 ? await toCanvas(blobs[json.base]) : null; V.baseBlob = json.base >= 0 ? blobs[json.base] : null;
    V.s = await Promise.all(json.s.map(async it => { if (it.im === undefined) return it; const im = { im: await toCanvas(blobs[it.im]), x: it.x, y: it.y }; IB.set(im, blobs[it.im]); return im; }));
  }
  async function load(V) {
    if (V.loaded) return V; if (V.loading) return V.loading;
    V.loading = (async () => {
      try { await unpack(V); } catch (e) { console.warn('traits illisibles', e); V.bad = true; V.s = []; V.base = null; }
      V.loaded = true; V.loading = null; V.used = performance.now(); return V;
    })();
    return V.loading;
  }
  VX.loadFrame = async fid => {
    const P = E.proj; if (!P || !E.vec.size) return;
    await Promise.all(P.layers.map(async L => {
      const k = key(fid, L.id), V = E.vec.get(k); if (!V) return;
      await load(V); V.used = performance.now();
      if (V.bad) { E.vec.delete(k); E.pendingDel.add(k); } // illisible : l'image de la cellule fait foi
    }));
  };
  VX.get = async (fid, lid) => { const V = E.vec.get(key(fid, lid)); if (!V) return null; await load(V); return V.bad ? null : V; };
  VX.getSync = (fid, lid) => { const V = E.vec.get(key(fid, lid)); return V && V.loaded && !V.bad ? V : null; };
  VX.drop = (fid, lid) => { const k = key(fid, lid); if (E.vec.has(k)) { E.vec.delete(k); E.pendingDel.add(k); } };
  // garde en mémoire les traits des images récentes ; les autres sont relus depuis leur sauvegarde
  VX.evict = curFid => {
    const list = [...E.vec.entries()].filter(([k, V]) => V.loaded && !V.dirty && V.blob && !k.includes('/' + curFid + '/'));
    if (list.length <= 16) return;
    list.sort((a, b) => (a[1].used || 0) - (b[1].used || 0));
    for (const [, V] of list.slice(0, list.length - 16)) { V.loaded = false; V.s = null; V.base = null; }
  };
  VX.saveInto = async entries => {
    for (const [k, V] of E.vec) {
      if (!V.dirty) continue;
      if (!V.loaded) { if (V.blob) entries.push([k, V.blob]); V.dirty = false; continue; }
      const ver = V.ver, b = await pack(V);
      if (V.ver === ver) V.dirty = false; V.blob = b; entries.push([k, b]);
    }
  };
  // copies pour les opérations sur les images (dupliquer, copier, supprimer puis annuler)
  VX.snap = (fid, lid) => { const V = VX.getSync(fid, lid); return V ? { s: V.s.slice(), base: V.base ? E.cloneCanvas(V.base) : null } : null; };
  VX.restore = (fid, lid, sn) => { const k = key(fid, lid); E.vec.set(k, { s: sn.s.slice(), base: sn.base ? E.cloneCanvas(sn.base) : null, loaded: true, dirty: true, ver: 1, used: performance.now() }); E.pendingDel.delete(k); };
  VX.copyLayer = (fid, from, to) => {
    const V = E.vec.get(key(fid, from)); if (!V) return; const k = key(fid, to);
    if (V.loaded && !V.bad) E.vec.set(k, { s: V.s.slice(), base: V.base ? E.cloneCanvas(V.base) : null, loaded: true, dirty: true, ver: 1 });
    else if (V.blob) E.vec.set(k, { blob: V.blob, loaded: false, dirty: true });
    E.pendingDel.delete(k);
  };

  /* Crée les traits d'une cellule qui n'en a pas encore : le dessin déjà présent devient le fond */
  function hasInk(cv) { const d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cv.width, cv.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; }
  function ensure(fid, lid) {
    const k = key(fid, lid); let V = E.vec.get(k);
    if (V) return V.loaded && !V.bad ? { V, created: false } : null;
    const ce = E.cells.get(E.ckey(fid, lid));
    V = { s: [], base: null, loaded: true, dirty: true, ver: 1, used: performance.now() };
    if (ce && ce.cv && hasInk(ce.cv)) V.base = E.cloneCanvas(ce.cv);
    E.vec.set(k, V); E.pendingDel.delete(k); return { V, created: true };
  }
  VX.ensure = ensure;

  /* ======================= Historique ======================= */
  /* B, A : { s: liste, base?: canevas (remplacé entier), b?: ImageData du fond (bx, by), cv?: ImageData de la cellule (cx, cy) }
     created : la cellule n'avait pas de traits avant (annuler la remet en simple image) */
  function diffBox(a, b) { const sa = new Set(a), sb = new Set(b); let u = null; for (const it of a) if (!sb.has(it)) u = union(u, bbox(it)); for (const it of b) if (!sa.has(it)) u = union(u, bbox(it)); return u; }
  function entry(fid, lid, created, B, A, rg) {
    const apply = async (st, nav = true) => {
      const P = E.proj, idx = P.frames.findIndex(f => f.id === fid); if (idx < 0 || !P.layers.some(l => l.id === lid)) return;
      if (nav && idx !== E.fi) await E.gotoFrame(idx, true);
      await E.ensureFrame(fid);
      let V = await VX.get(fid, lid);
      if (!V) { if (created && st === B) return; const r = ensure(fid, lid); if (!r) return; V = r.V; }
      const old = V.s; V.s = st.s.slice(); let u = rg || diffBox(old, V.s); // rg : zone donnée par l'opération (seul endroit qui change)
      if ('base' in st) { V.base = st.base; V.baseBlob = null; if (!rg) u = full(); }
      if (st.b) { if (!V.base) V.base = makeCanvas(P.w, P.h); V.base.getContext('2d').putImageData(st.b, st.bx, st.by); V.baseBlob = null; u = union(u, { x0: st.bx, y0: st.by, x1: st.bx + st.b.width, y1: st.by + st.b.height }); }
      if (st.cv) E.cellCv(fid, lid).getContext('2d').putImageData(st.cv, st.cx, st.cy);
      else recomposite(fid, lid, V, region(u));
      touch(V);
      if (created && st === B) VX.drop(fid, lid);
      E.touched(fid, lid); E.redraw();
    };
    return { fid, lid, undo: nav => apply(B, nav), redo: nav => apply(A, nav) };
  }
  VX.entry = entry;

  /* ======================= Opérations ======================= */
  /* Ajoute des éléments au-dessus de la cellule (trait, forme) : on les pose sur l'image sans tout redessiner */
  VX.addItems = (fid, lid, items) => {
    const r = ensure(fid, lid); if (!r || !items.length) return false; const { V, created } = r;
    let bb = null; for (const it of items) bb = union(bb, bbox(it));
    const rg = region(bb), before = V.s.slice(), c = E.cellCv(fid, lid).getContext('2d');
    const cvB = rg ? c.getImageData(rg.x, rg.y, rg.w, rg.h) : null;
    V.s.push(...items);
    recomposite(fid, lid, V, rg);
    const cvA = rg ? c.getImageData(rg.x, rg.y, rg.w, rg.h) : null;
    touch(V); E.touched(fid, lid);
    E.push(entry(fid, lid, created, { s: before, cv: cvB, cx: rg && rg.x, cy: rg && rg.y }, { s: V.s.slice(), cv: cvA, cx: rg && rg.x, cy: rg && rg.y }));
    return true;
  };
  /* Trait du pinceau terminé (s : PA.Brushes.Stroke avec enregistrement) → élément(s) vectoriel(s) */
  VX.fromStroke = (s, op, extra) => {
    if (!s.rec || !s.rec.length) return [];
    const it = { b: s.brush.id, c: s.color, w: s.size, o: op, sd: s.seed, p: VX.quant(s.rec.slice()), ...extra }, out = [it];
    if (s.mirror) {
      const m = it.p.slice(); for (let i = 0; i < m.length; i += 5) { const q = s.mirror(m[i], m[i + 1], 0); m[i] = q2(q.x); m[i + 1] = q2(q.y); }
      out.push({ ...it, p: m, mr: 1 });
    }
    return out;
  };

  /* Gomme sur une cellule à traits. Gomme dure : coupe les traits (comme la gomme de Grease Pencil) et efface les pixels du fond.
     Gomme douce ou transparente : garde la trace de la gomme comme un élément (elle s'applique à ce qui est dessous). */
  VX.erase = (fid, lid, s, op, mask) => {
    const V = VX.getSync(fid, lid); if (!V || !s.rec || !s.rec.length) return false;
    const br = s.brush;
    if (br.id === 'e-soft' || op < 0.95) return VX.addItems(fid, lid, VX.fromStroke(s, op, { e: 1, c: '#000000' }));
    const R = s.rec, ne = R.length / 5, rad = i => br.pressure ? Math.max(0.4, s.size / 2 * (0.35 + 0.65 * R[i * 5 + 2])) : s.size / 2;
    let eb = null; for (let i = 0; i < ne; i++) { const r = rad(i) + 2; eb = union(eb, { x0: R[i * 5] - r, y0: R[i * 5 + 1] - r, x1: R[i * 5] + r, y1: R[i * 5 + 1] + r }); }
    let rmin = 1e9; for (let i = 0; i < ne; i++) rmin = Math.min(rmin, rad(i));
    // distance du point (x, y) au chemin de la gomme, moins le rayon de la gomme à cet endroit
    const gap = (x, y) => {
      let best = 1e9;
      if (ne === 1) return Math.hypot(x - R[0], y - R[1]) - rad(0);
      for (let i = 0; i < ne - 1; i++) {
        const ax = R[i * 5], ay = R[i * 5 + 1], dx = R[i * 5 + 5] - ax, dy = R[i * 5 + 6] - ay, l2 = dx * dx + dy * dy || 1, u = clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1);
        const d = Math.hypot(x - ax - u * dx, y - ay - u * dy) - (rad(i) + (rad(i + 1) - rad(i)) * u); if (d < best) best = d;
      }
      return best;
    };
    const before = V.s.slice(), out = []; let bb = null, changed = false;
    const pixErase = (it) => { // image (ou remplissage converti en image) : on efface ses pixels sous la gomme
      const b = bbox(it), rg = region(b); if (!rg) return null;
      const cv = makeCanvas(rg.w, rg.h), c = cv.getContext('2d');
      c.translate(-rg.x, -rg.y); VX.render(c, it); c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'destination-out'; c.globalAlpha = op; c.drawImage(mask, -rg.x, -rg.y);
      return { im: cv, x: rg.x, y: rg.y };
    };
    for (const it of V.s) {
      const b = bbox(it);
      if (!inter(b, eb) || it.e) { out.push(it); continue; }
      if (it.im) { const n = pixErase(it); if (n) { out.push(n); bb = union(bb, isect(b, eb)); changed = true; } continue; }
      if (it.f === 2) { // intérieur d'une forme pleine : touché ? il devient une image gommée
        const P = it.p, poly = []; for (let i = 0; i < P.length; i += 5) poly.push({ x: P[i], y: P[i + 1] });
        let hit = false; for (let i = 0; i < ne && !hit; i++) if (inPoly(poly, R[i * 5], R[i * 5 + 1])) hit = true;
        if (!hit) for (let i = 0; i < P.length && !hit; i += 5) if (gap(P[i], P[i + 1]) < 0) hit = true;
        if (!hit) { out.push(it); continue; }
        const n = pixErase({ ...it, o: 1 }); if (n) { out.push({ ...n, o: it.o }); } bb = union(bb, b); changed = true; continue;
      }
      const d = densify(it, Math.max(0.75, Math.min(rmin, it.w / 2) / 2)), P = d.p, n = P.length / 5, keep = new Uint8Array(n); let any = false;
      for (let i = 0; i < n; i++) { const rs = it.w / 2 * P[i * 5 + 4] * 0.9; if (gap(P[i * 5], P[i * 5 + 1]) < rs) any = true; else keep[i] = 1; }
      if (!any) { out.push(it); continue; }
      changed = true; bb = union(bb, cutBox(d, keep)); out.push(...runs(d, keep));
    }
    // les images de remplissage gardent l'opacité de la forme
    for (let i = 0; i < out.length; i++) if (out[i].im && out[i].o !== undefined && out[i].o !== 1) { /* opacité d'une image : appliquée à ses pixels */ const it = out[i], c = it.im.getContext('2d'); c.globalCompositeOperation = 'destination-in'; c.globalAlpha = 1; c.fillStyle = `rgba(0,0,0,${it.o})`; c.fillRect(0, 0, it.im.width, it.im.height); out[i] = { im: it.im, x: it.x, y: it.y }; }
    let B = { s: before }, A;
    const brg = V.base ? region(eb) : null;
    if (brg) {
      const c = V.base.getContext('2d'); B.b = c.getImageData(brg.x, brg.y, brg.w, brg.h); B.bx = brg.x; B.by = brg.y;
      c.save(); c.globalCompositeOperation = 'destination-out'; c.globalAlpha = op; c.drawImage(mask, 0, 0); c.restore(); V.baseBlob = null;
      bb = union(bb, eb);
    }
    if (!changed && !brg) return true;
    V.s = out;
    recomposite(fid, lid, V, region(bb));
    A = { s: V.s.slice() }; if (brg) { A.b = V.base.getContext('2d').getImageData(brg.x, brg.y, brg.w, brg.h); A.bx = brg.x; A.by = brg.y; }
    touch(V); E.touched(fid, lid); E.push(entry(fid, lid, false, B, A, bb));
    return true;
  };

  /* Remplissage et autres retouches en pixels : sur le fond, sous les traits */
  VX.editBase = (fid, lid, rg, fn) => {
    const V = VX.getSync(fid, lid); if (!V) return false;
    const P = E.proj, B = { s: V.s.slice() }, A = { s: B.s };
    if (!V.base) { B.base = null; V.base = makeCanvas(P.w, P.h); const c = V.base.getContext('2d'); c.save(); fn(c); c.restore(); A.base = V.base; }
    else {
      const c = V.base.getContext('2d'); B.b = c.getImageData(rg.x, rg.y, rg.w, rg.h); B.bx = rg.x; B.by = rg.y;
      c.save(); fn(c); c.restore(); A.b = c.getImageData(rg.x, rg.y, rg.w, rg.h); A.bx = rg.x; A.by = rg.y;
    }
    V.baseBlob = null; recomposite(fid, lid, V, rg);
    touch(V); E.touched(fid, lid); E.push(entry(fid, lid, false, B, A)); E.redraw();
    return true;
  };
  VX.clear = (fid, lid) => {
    const V = VX.getSync(fid, lid); if (!V) return false;
    const B = { s: V.s.slice(), base: V.base }, A = { s: [], base: null };
    V.s = []; V.base = null; V.baseBlob = null; recomposite(fid, lid, V, region(full()));
    touch(V); E.touched(fid, lid); E.push(entry(fid, lid, false, B, A)); E.redraw();
    return true;
  };

  /* ======================= Sélection (lasso) et objet flottant ======================= */
  /* Soulève ce qui est dans le chemin : traits entiers ou morceaux de traits (restent vectoriels), pixels du fond */
  VX.liftSel = (fid, lid, path) => {
    const V = VX.getSync(fid, lid); if (!V) return null;
    let pb = null; for (const p of path) pb = union(pb, { x0: p.x, y0: p.y, x1: p.x, y1: p.y });
    const vb = { s: V.s.slice(), base: V.base }, keep = [], lifted = []; let rtop = false, fb = region(pb) && { ...pb }, cb = null;
    const nb = V.base ? E.cloneCanvas(V.base) : null;
    const clipPath = c => { c.beginPath(); path.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.closePath(); };
    const rasterParts = [];
    for (const it of V.s) {
      const b = bbox(it);
      if (!inter(b, pb) || it.e) { keep.push(it); continue; }
      if (it.im) { // image : la partie dans le chemin part avec la sélection
        const inC = makeCanvas(it.im.width, it.im.height), ic = inC.getContext('2d'); ic.translate(-it.x, -it.y); clipPath(ic); ic.clip(); ic.drawImage(it.im, it.x, it.y);
        const outC = E.cloneCanvas(it.im), oc = outC.getContext('2d'); oc.translate(-it.x, -it.y); clipPath(oc); oc.globalCompositeOperation = 'destination-out'; oc.fill();
        keep.push({ im: outC, x: it.x, y: it.y }); rasterParts.push({ cv: inC, x: it.x, y: it.y }); rtop = true; continue;
      }
      const d = densify(it, 2), P = d.p, n = P.length / 5, ins = new Uint8Array(n); let ni = 0;
      for (let i = 0; i < n; i++) if (inPoly(path, P[i * 5], P[i * 5 + 1])) { ins[i] = 1; ni++; }
      if (!ni) { keep.push(it); continue; }
      if (ni === n || it.f === 2) { (ni * 2 >= n ? lifted : keep).push(it); continue; }
      const out = ins.map(v => 1 - v); lifted.push(...runs(d, ins)); keep.push(...runs(d, out)); cb = union(cb, cutBox(d, out));
    }
    let raster = null;
    if (nb) { // pixels du fond dans le chemin
      const rg = region(pb);
      if (rg) {
        const c = makeCanvas(rg.w, rg.h), x = c.getContext('2d'); x.translate(-rg.x, -rg.y); clipPath(x); x.clip(); x.drawImage(nb, 0, 0);
        const d = x.getImageData(0, 0, rg.w, rg.h).data; let any = false; for (let i = 3; i < d.length; i += 16) if (d[i]) { any = true; break; }
        if (any) { const bc = nb.getContext('2d'); bc.save(); clipPath(bc); bc.clip(); bc.clearRect(rg.x - 1, rg.y - 1, rg.w + 2, rg.h + 2); bc.restore(); rasterParts.unshift({ cv: c, x: rg.x, y: rg.y }); }
      }
    }
    if (!lifted.length && !rasterParts.length) return null;
    for (const it of lifted) fb = union(fb, bbox(it));
    const rg = region(fb); if (!rg) return null;
    if (rasterParts.length) { raster = makeCanvas(rg.w, rg.h); const c = raster.getContext('2d'); for (const r of rasterParts) c.drawImage(r.cv, r.x - rg.x, r.y - rg.y); }
    // aperçu de l'objet flottant : pixels puis traits
    const cv = makeCanvas(rg.w, rg.h), c = cv.getContext('2d');
    if (raster) c.drawImage(raster, 0, 0);
    for (const it of lifted) drawItem(c, { ...it, p: it.p.map((v, i) => i % 5 === 0 ? v - rg.x : i % 5 === 1 ? v - rg.y : v) }, { x: 0, y: 0, w: rg.w, h: rg.h });
    V.s = keep; V.base = nb; V.baseBlob = null;
    const zone = union(union(pb, fb), cb);
    recomposite(fid, lid, V, region(zone));
    touch(V); E.touched(fid, lid);
    return { kind: 'sel', cv, w: rg.w, h: rg.h, cx: rg.x + rg.w / 2, cy: rg.y + rg.h / 2, vec: { items: lifted, raster, ox: rg.x, oy: rg.y, rtop, zone }, vb, fid, lid };
  };
  /* Pose l'objet flottant dans une cellule à traits. false : la cellule n'a pas de traits et l'objet est une simple image */
  VX.commitFloat = F => {
    const fid = F.fid, lid = F.lid; let r = null;
    if (F.vec) r = ensure(fid, lid); else { const V = VX.getSync(fid, lid); if (V) r = { V, created: false }; }
    if (!r) return false;
    const { V, created } = r, P = E.proj;
    const cs = Math.cos(F.rot), sn = Math.sin(F.rot), kx = F.sx * (F.fx ? -1 : 1), ky = F.sy * (F.fy ? -1 : 1);
    const M = (lx, ly) => { const x = (lx - F.w / 2) * kx, y = (ly - F.h / 2) * ky; return { x: F.cx + x * cs - y * sn, y: F.cy + x * sn + y * cs }; };
    const draw = (c, cv) => { c.save(); c.translate(F.cx, F.cy); c.rotate(F.rot); c.scale(kx, ky); c.drawImage(cv, -F.w / 2, -F.h / 2); c.restore(); };
    const B = F.vb ? { s: F.vb.s, base: F.vb.base } : { s: V.s.slice(), base: V.base };
    const added = [], ws = Math.sqrt(Math.abs(F.sx * F.sy)), flip = !!F.fx !== !!F.fy;
    if (F.vec) for (const it of F.vec.items) {
      const p = it.p.slice(); for (let i = 0; i < p.length; i += 5) { const q = M(p[i] - F.vec.ox, p[i + 1] - F.vec.oy); p[i] = q2(q.x); p[i + 1] = q2(q.y); }
      const n = { ...it, p, w: q2(it.w * ws) }; if (flip) { if (n.mr) delete n.mr; else n.mr = 1; } if (n.w !== it.w) delete n.sy; added.push(n);
    }
    const ras = F.vec ? F.vec.raster : F.cv;
    let top = null;
    if (ras) {
      if (F.vec && !F.vec.rtop) { // pixels du fond : retournent dans le fond (sous les traits)
        const nb = V.base ? E.cloneCanvas(V.base) : makeCanvas(P.w, P.h); draw(nb.getContext('2d'), ras); V.base = nb; V.baseBlob = null;
      } else { // texte, image collée : posés au-dessus de tout
        let bb = null; for (const [x, y] of [[0, 0], [F.w, 0], [F.w, F.h], [0, F.h]]) { const q = M(x, y); bb = union(bb, { x0: q.x - 1, y0: q.y - 1, x1: q.x + 1, y1: q.y + 1 }); }
        const rg = region(bb);
        if (rg) { const cv = makeCanvas(rg.w, rg.h), c = cv.getContext('2d'); c.translate(-rg.x, -rg.y); draw(c, ras); top = { im: cv, x: rg.x, y: rg.y }; }
      }
    }
    if (F.vec && F.vec.rtop) { V.s.push(...added); if (top) V.s.push(top); } else { if (top) V.s.push(top); V.s.push(...added); }
    // zone : l'objet posé (coins transformés, traits) ; pour l'historique, aussi l'endroit d'où il a été soulevé
    let zone = null; for (const [x, y] of [[0, 0], [F.w, 0], [F.w, F.h], [0, F.h]]) { const q = M(x, y); zone = union(zone, { x0: q.x - 2, y0: q.y - 2, x1: q.x + 2, y1: q.y + 2 }); }
    for (const n of added) zone = union(zone, bbox(n));
    recomposite(fid, lid, V, region(zone));
    if (F.vb) zone = union(zone, F.vec && F.vec.zone ? F.vec.zone : full());
    const A = { s: V.s.slice(), base: V.base };
    touch(V); E.touched(fid, lid); E.push(entry(fid, lid, created && !F.vb, B, A, zone)); E.redraw();
    return true;
  };
  // annuler (remettre en place) ou supprimer la sélection soulevée
  VX.dropFloat = (F, keepDeleted) => {
    const V = VX.getSync(F.fid, F.lid); if (!V || !F.vb) return false;
    const zone = F.vec && F.vec.zone ? F.vec.zone : full();
    if (keepDeleted) E.push(entry(F.fid, F.lid, false, { s: F.vb.s, base: F.vb.base }, { s: V.s.slice(), base: V.base }, zone));
    else { V.s = F.vb.s.slice(); V.base = F.vb.base; V.baseBlob = null; recomposite(F.fid, F.lid, V, region(zone)); touch(V); }
    E.touched(F.fid, F.lid); E.redraw(); return true;
  };
  // copie d'un calque entier (Copier sans sélection) : traits + fond
  VX.layerClip = (fid, lid) => {
    const V = VX.getSync(fid, lid); if (!V || V.s.some(it => it.im || it.e)) return null;
    return { items: V.s.slice(), raster: V.base ? E.cloneCanvas(V.base) : null, ox: 0, oy: 0, rtop: false };
  };

  /* ======================= Formes ======================= */
  /* o : { type: line|ellipse|rect|diamond, fill, center, eq } ; a, b : points du geste ; st : { b, c, w, o } */
  VX.shape = (o, a, b, shift, st) => {
    const t = o.type || 'line', eq = o.eq || shift;
    let pts = [], closed = true;
    if (t === 'line') {
      let x1 = b.x, y1 = b.y; closed = false;
      if (eq) { const L = Math.hypot(x1 - a.x, y1 - a.y), an = Math.round(Math.atan2(y1 - a.y, x1 - a.x) / (Math.PI / 12)) * (Math.PI / 12); x1 = a.x + Math.cos(an) * L; y1 = a.y + Math.sin(an) * L; }
      if (o.center) pts = [2 * a.x - x1, 2 * a.y - y1, x1, y1]; else pts = [a.x, a.y, x1, y1];
      if (Math.hypot(pts[2] - pts[0], pts[3] - pts[1]) < 2) return [];
    } else {
      let dx = b.x - a.x, dy = b.y - a.y;
      if (eq) { const d = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * d; dy = Math.sign(dy || 1) * d; }
      let cx, cy, rx, ry;
      if (o.center) { cx = a.x; cy = a.y; rx = Math.abs(dx); ry = Math.abs(dy); } else { cx = a.x + dx / 2; cy = a.y + dy / 2; rx = Math.abs(dx) / 2; ry = Math.abs(dy) / 2; }
      if (rx < 1 && ry < 1) return [];
      if (t === 'rect') pts = [cx - rx, cy - ry, cx + rx, cy - ry, cx + rx, cy + ry, cx - rx, cy + ry];
      else if (t === 'diamond') pts = [cx, cy - ry, cx + rx, cy, cx, cy + ry, cx - rx, cy];
      else { const per = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry))), n = clamp(Math.ceil(per / 5), 24, 900); for (let i = 0; i < n; i++) { const u = i / n * Math.PI * 2 - Math.PI / 2; pts.push(cx + Math.cos(u) * rx, cy + Math.sin(u) * ry); } }
    }
    const p = []; for (let i = 0; i < pts.length; i += 2) p.push(pts[i], pts[i + 1], 1, 1, 1);
    const it = densify({ p, cl: closed ? 1 : undefined }, 5);
    VX.quant(it.p);
    const base = { b: st.b, c: st.c, w: st.w, o: st.o, sd: (Math.random() * 1e9) | 0 || 1, p: it.p, d0: 1e4 };
    if (closed) base.cl = 1;
    const out = [];
    if (closed && o.fill) out.push({ ...base, f: 2, p: it.p.slice() });
    out.push(base);
    return out;
  };
})(window.PA);
