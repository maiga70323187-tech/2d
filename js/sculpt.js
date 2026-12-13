/* Pixanim – Sculpture dans l'animation image par image.
   Les brosses de sculpture de Grease Pencil (Saisir, Pousser, Lisser, Épaisseur, Intensité, Aléatoire, Torsion,
   Pincer, Cloner), adaptées au dessin en pixels : on modèle le dessin déjà fait au lieu de redessiner.
   Rayon à l'écran (comme Grease Pencil : on zoome pour travailler fin), force, inversion, atténuation,
   pression du stylet, symétrie (guide miroir), tous les calques et plusieurs images à la fois.
   Les pixels sont lus une fois au début du geste, modifiés en mémoire, puis réécrits par zones. */
'use strict';
(function (PA) {
  const { $, $$, esc, icon, toast, clamp, openSheet, closeSheet } = PA;
  const E = PA.E;
  const SC = PA.Sculpt = { live: null, src: null };

  // [id, nom, icône, rôle, rôle inversé (null : pas d'inversion)]
  SC.TOOLS = [
    ['grab', 'Saisir', 'hand', 'Attrape le dessin sous le doigt et le déplace', null],
    ['push', 'Pousser', 'move', 'Pousse le dessin dans le sens du geste', null],
    ['smooth', 'Lisser', 'wave', 'Adoucit les traits tremblés ou crénelés', null],
    ['thick', 'Épaisseur', 'line', 'Épaissit les traits', 'Amincit les traits'],
    ['strength', 'Intensité', 'opacity', 'Rend les traits plus opaques', 'Estompe les traits'],
    ['random', 'Aléatoire', 'sparkle', 'Fait onduler les traits', null],
    ['twist', 'Torsion', 'rotate', 'Fait tourner le dessin sous le doigt', 'Tourne dans l\'autre sens'],
    ['pinch', 'Pincer', 'zoomout', 'Resserre le dessin vers le doigt', 'Gonfle le dessin autour du doigt'],
    ['clone', 'Cloner', 'dup', 'Recopie une partie du dessin ailleurs', null]
  ];
  SC.byId = Object.fromEntries(SC.TOOLS.map(t => [t[0], t]));
  const RMAX = 300; // rayon maximal sur le dessin (en pixels du document) : les grosses brosses restent fluides sur téléphone
  const DEF = { tool: 'grab', r: 40, k: 0.5, inv: false, fall: 'smooth', press: true, all: false, frames: 0, ffall: true };
  SC.opts = () => { const o = E.opts.sculpt || (E.opts.sculpt = {}); for (const k in DEF) if (o[k] === undefined) o[k] = DEF[k]; return o; };
  SC._t = { dab, target, grab }; // pour les tests
  SC.hasInv = id => !!(SC.byId[id] && SC.byId[id][4]);

  /* ======================= Atténuation et bruit ======================= */
  const FALL = {
    smooth: t => { const u = 1 - t * t; return u * u; },
    lin: t => 1 - t,
    hard: t => t < 0.8 ? 1 : (1 - t) / 0.2
  };
  function hash(ix, iy, s) { let h = (ix * 374761393 + iy * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295 * 2 - 1; }
  function noise(x, y, cs, s) {
    const gx = x / cs, gy = y / cs, ix = Math.floor(gx), iy = Math.floor(gy); let fx = gx - ix, fy = gy - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }

  /* ======================= Cible : pixels d'un calque sur une image ======================= */
  function target(fid, lid, cv) {
    const c = cv.getContext('2d'), W = cv.width, H = cv.height, img = c.getImageData(0, 0, W, H);
    return { fid, lid, cv, c, W, H, img, buf: img.data, orig: new Uint8ClampedArray(img.data), box: null, dirty: null, gbox: null };
  }
  function mark(T, x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(T.W, x1); y1 = Math.min(T.H, y1); if (x1 <= x0 || y1 <= y0) return;
    const u = (b) => b ? [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)] : [x0, y0, x1, y1];
    T.box = u(T.box); T.dirty = u(T.dirty);
  }
  function flush(T) { const d = T.dirty; if (!d) return; T.c.putImageData(T.img, 0, 0, d[0], d[1], d[2] - d[0], d[3] - d[1]); T.dirty = null; }

  // échantillon bilinéaire en alpha prémultiplié (pas de franges sombres) ; hors du canevas : transparent
  const smp = new Float32Array(4);
  function sample(S, W, H, x, y) {
    x -= 0.5; y -= 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < 2; j++) {
      const yy = y0 + j; if (yy < 0 || yy >= H) continue; const wy = j ? fy : 1 - fy;
      for (let i = 0; i < 2; i++) {
        const xx = x0 + i; if (xx < 0 || xx >= W) continue;
        const w = (i ? fx : 1 - fx) * wy; if (!w) continue;
        const k = (yy * W + xx) * 4, al = S[k + 3] * w; r += S[k] * al; g += S[k + 1] * al; b += S[k + 2] * al; a += al;
      }
    }
    if (a > 0.001) { smp[0] = r / a; smp[1] = g / a; smp[2] = b / a; } else smp[0] = smp[1] = smp[2] = 0;
    smp[3] = a; return smp;
  }
  // mélange prémultiplié de la valeur actuelle vers (r, g, b, a) avec la part s
  function blendTo(o, k, r, g, b, a, s) {
    const a0 = o[k + 3], na = a0 + (a - a0) * s;
    if (na < 0.5) { o[k + 3] = 0; return; }
    o[k] = (o[k] * a0 * (1 - s) + r * a * s) / na; o[k + 1] = (o[k + 1] * a0 * (1 - s) + g * a * s) / na; o[k + 2] = (o[k + 2] * a0 * (1 - s) + b * a * s) / na; o[k + 3] = na;
  }

  /* ======================= Une touche de brosse (dab) ======================= */
  /* d = { t: outil, x, y (centre, repère du document), vx, vy (geste, Pousser), k (force), inv, R (rayon), fall, seed, ox, oy (décalage, Cloner) } */
  function dab(T, d) {
    const { W, H, buf } = T, R = d.R, f = FALL[d.fall] || FALL.smooth;
    const x0 = Math.max(0, Math.floor(d.x - R)), y0 = Math.max(0, Math.floor(d.y - R)), x1 = Math.min(W, Math.ceil(d.x + R)), y1 = Math.min(H, Math.ceil(d.y + R));
    const rw = x1 - x0, rh = y1 - y0; if (rw <= 0 || rh <= 0) return;
    const out = new Uint8ClampedArray(rw * rh * 4), R2 = R * R;
    // copie de la zone : les pixels hors du disque restent tels quels
    for (let y = 0; y < rh; y++) out.set(buf.subarray(((y0 + y) * W + x0) * 4, ((y0 + y) * W + x1) * 4), y * rw * 4);
    const t = d.t, k = d.k;
    let blur = null, mxa = null, bw = 0, bx0 = 0, by0 = 0;
    if (t === 'smooth') { ({ blur, mx: mxa, bw, bx0, by0 } = blurZone(T, x0, y0, x1, y1)); }
    let any = false;
    for (let y = y0; y < y1; y++) {
      const qy = y + 0.5, dy = qy - d.y;
      for (let x = x0; x < x1; x++) {
        const qx = x + 0.5, dx = qx - d.x, r2 = dx * dx + dy * dy; if (r2 >= R2) continue;
        const w = f(Math.sqrt(r2) / R); if (w <= 0.001) continue;
        const o = ((y - y0) * rw + (x - x0)) * 4, i = (y * W + x) * 4;
        let sx = qx, sy = qy, warp = true;
        if (t === 'push') { sx = qx - d.vx * w * k; sy = qy - d.vy * w * k; }
        else if (t === 'twist') { const a = (d.inv ? -1 : 1) * 0.12 * k * w, c = Math.cos(a), s = Math.sin(a); sx = d.x + c * dx + s * dy; sy = d.y - s * dx + c * dy; }
        else if (t === 'pinch') { const m = 1 + (d.inv ? -1 : 1) * 0.045 * k * w; sx = d.x + dx * m; sy = d.y + dy * m; }
        else if (t === 'random') { const amp = Math.max(1.2, R * 0.07) * k * w, cs = Math.max(5, R / 2.5); sx = qx + noise(qx, qy, cs, d.seed) * amp; sy = qy + noise(qx, qy, cs, d.seed + 7) * amp; }
        else warp = false;
        if (warp) { const p = sample(buf, W, H, sx, sy); out[o] = p[0]; out[o + 1] = p[1]; out[o + 2] = p[2]; out[o + 3] = p[3]; any = true; continue; }
        if (t === 'strength') {
          const a0 = buf[i + 3]; if (!a0) continue; const s = 0.22 * k * w;
          out[o + 3] = d.inv ? a0 * (1 - s) : a0 + (255 - a0) * s; any = true;
        } else if (t === 'thick') {
          // dilatation (ou érosion) d'environ un demi-pixel par touche : on prend le voisin le plus (ou le moins) opaque
          let ba = buf[i + 3], bk = i;
          for (let j = -1; j <= 1; j++) { const yy = y + j; if (yy < 0 || yy >= H) continue; for (let l = -1; l <= 1; l++) { const xx = x + l; if (xx < 0 || xx >= W || (!j && !l)) continue; const n = (yy * W + xx) * 4, na = buf[n + 3]; if (d.inv ? na < ba : na > ba) { ba = na; bk = n; } } }
          if (bk === i) continue; const s = 0.6 * k * w;
          if (d.inv) out[o + 3] = buf[i + 3] + (ba - buf[i + 3]) * s; else blendTo(out, o, buf[bk], buf[bk + 1], buf[bk + 2], ba, s);
          any = true;
        } else if (t === 'smooth') {
          const q = (y - by0) * bw + (x - bx0), b = q * 4, pa = blur[b + 3]; let na = pa;
          // traits nets (pixels opaques autour) : on redonne du contraste au bord, le trait reste net et garde sa largeur
          if (mxa[q] > 200) na = clamp((pa / 255 - 0.5) * 1.35 + 0.5, 0, 1) * 255;
          const inv = pa > 0.01 ? 1 / pa : 0;
          blendTo(out, o, blur[b] * inv, blur[b + 1] * inv, blur[b + 2] * inv, na, 0.55 * k * w); any = true;
        } else if (t === 'clone') {
          const sx2 = Math.round(qx - d.ox - 0.5), sy2 = Math.round(qy - d.oy - 0.5); if (sx2 < 0 || sy2 < 0 || sx2 >= W || sy2 >= H) continue;
          const n = (sy2 * W + sx2) * 4; blendTo(out, o, T.orig[n], T.orig[n + 1], T.orig[n + 2], T.orig[n + 3], Math.min(1, k * 1.6) * w); any = true;
        }
      }
    }
    if (!any) return;
    for (let y = 0; y < rh; y++) buf.set(out.subarray(y * rw * 4, (y + 1) * rw * 4), ((y0 + y) * W + x0) * 4);
    mark(T, x0, y0, x1, y1);
  }
  // flou binomial 5×5 en alpha prémultiplié sur la zone (+2 px de marge) et alpha maximal des 3×3 voisins
  function blurZone(T, x0, y0, x1, y1) {
    const { W, H, buf } = T, bx0 = Math.max(0, x0 - 2), by0 = Math.max(0, y0 - 2), bx1 = Math.min(W, x1 + 2), by1 = Math.min(H, y1 + 2), bw = bx1 - bx0, bh = by1 - by0, n = bw * bh;
    const P = new Float32Array(n * 4), Q = new Float32Array(n * 4), A = new Uint8Array(n), M = new Uint8Array(n), mx = new Uint8Array(n);
    for (let y = 0; y < bh; y++) { let i = ((by0 + y) * W + bx0) * 4, o = y * bw * 4, q = y * bw; for (let x = 0; x < bw; x++, i += 4, o += 4, q++) { const a = buf[i + 3]; A[q] = a; P[o] = buf[i] * a; P[o + 1] = buf[i + 1] * a; P[o + 2] = buf[i + 2] * a; P[o + 3] = a; } }
    for (let y = 0; y < bh; y++) {
      const r = y * bw;
      for (let x = 0; x < bw; x++) {
        const a = (r + (x > 1 ? x - 2 : 0)) * 4, b = (r + (x > 0 ? x - 1 : 0)) * 4, c = (r + x) * 4, d = (r + (x < bw - 1 ? x + 1 : bw - 1)) * 4, e = (r + (x < bw - 2 ? x + 2 : bw - 1)) * 4;
        for (let ch = 0; ch < 4; ch++) Q[c + ch] = (P[a + ch] + 4 * P[b + ch] + 6 * P[c + ch] + 4 * P[d + ch] + P[e + ch]) * 0.0625;
        const l = r + (x > 0 ? x - 1 : 0), rr = r + (x < bw - 1 ? x + 1 : bw - 1); M[r + x] = Math.max(A[l], A[r + x], A[rr]);
      }
    }
    for (let y = 0; y < bh; y++) {
      const ra = (y > 1 ? y - 2 : 0) * bw, rb = (y > 0 ? y - 1 : 0) * bw, rc = y * bw, rd = (y < bh - 1 ? y + 1 : bh - 1) * bw, re = (y < bh - 2 ? y + 2 : bh - 1) * bw;
      for (let x = 0; x < bw; x++) {
        const a = (ra + x) * 4, b = (rb + x) * 4, c = (rc + x) * 4, d = (rd + x) * 4, e = (re + x) * 4;
        for (let ch = 0; ch < 4; ch++) P[c + ch] = (Q[a + ch] + 4 * Q[b + ch] + 6 * Q[c + ch] + 4 * Q[d + ch] + Q[e + ch]) * 0.0625;
        mx[rc + x] = Math.max(M[rb + x], M[rc + x], M[rd + x]);
      }
    }
    // P : couleur × alpha et alpha (0..255), flous ; couleur = P / alpha
    return { blur: P, mx, bw, bx0, by0 };
  }

  /* ======================= Saisir : déplacement de tout ce qui était sous le doigt au départ ======================= */
  /* Chaque point p du disque de départ (centre c0) avance de d × atténuation(|p − c0|). Pour chaque pixel on cherche
     d'où il vient (recherche sur le segment, le point le plus avancé passe devant), en relisant l'état d'origine. */
  function grab(T, list, R, fall) {
    const { W, H, buf, orig } = T, f = FALL[fall] || FALL.smooth;
    if (T.gbox) { const [a, b, c, e] = T.gbox; for (let y = b; y < e; y++) buf.set(orig.subarray((y * W + a) * 4, (y * W + c) * 4), (y * W + a) * 4); mark(T, a, b, c, e); }
    let gb = null;
    for (const g of list) {
      const L = Math.hypot(g.dx, g.dy); if (L < 0.3) continue;
      const ux = g.dx / L, uy = g.dy / L, ex = g.x + g.dx, ey = g.y + g.dy;
      const x0 = Math.max(0, Math.floor(Math.min(g.x, ex) - R)), y0 = Math.max(0, Math.floor(Math.min(g.y, ey) - R)), x1 = Math.min(W, Math.ceil(Math.max(g.x, ex) + R)), y1 = Math.min(H, Math.ceil(Math.max(g.y, ey) + R));
      const gfun = (qx, qy, s) => { const px = qx - s * ux - g.x, py = qy - s * uy - g.y, r = Math.sqrt(px * px + py * py) / R; return s - L * (r < 1 ? f(r) : 0); };
      const solve = (qx, qy) => {
        const rx = qx - g.x, ry = qy - g.y, along = clamp(rx * ux + ry * uy, 0, L), px = rx - along * ux, py = ry - along * uy;
        if (px * px + py * py >= R * R) return 0; // hors du « tube » balayé : inchangé
        // plus grande racine de s − L·f(|q − s·u − c0| / R) = 0 sur [0, L]
        let hi = L, lo = -1; const N = 8;
        for (let n = N - 1; n >= 0; n--) { const s = L * n / N; if (gfun(qx, qy, s) < 0) { lo = s; hi = L * (n + 1) / N; break; } }
        if (lo < 0) return 0;
        for (let it = 0; it < 10; it++) { const m = (lo + hi) / 2; if (gfun(qx, qy, m) < 0) lo = m; else hi = m; }
        return (lo + hi) / 2;
      };
      // le déplacement varie en douceur : on le calcule sur une grille (pas ≈ R/32) puis on interpole (grosses brosses rapides)
      const gs = Math.max(1, Math.round(R / 32)), nx = Math.ceil((x1 - x0) / gs) + 2, ny = Math.ceil((y1 - y0) / gs) + 2, S = new Float32Array(nx * ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) S[j * nx + i] = solve(x0 + i * gs + 0.5, y0 + j * gs + 0.5);
      for (let y = y0; y < y1; y++) {
        const fy = (y - y0) / gs, j = fy | 0, v = fy - j;
        for (let x = x0; x < x1; x++) {
          const fx = (x - x0) / gs, i = fx | 0, u = fx - i, k = j * nx + i;
          const s = gs === 1 ? S[k] : S[k] * (1 - u) * (1 - v) + S[k + 1] * u * (1 - v) + S[k + nx] * (1 - u) * v + S[k + nx + 1] * u * v;
          if (s < 0.05) continue;
          const p = sample(orig, W, H, x + 0.5 - s * ux, y + 0.5 - s * uy), o = (y * W + x) * 4;
          buf[o] = p[0]; buf[o + 1] = p[1]; buf[o + 2] = p[2]; buf[o + 3] = p[3];
        }
      }
      mark(T, x0, y0, x1, y1);
      gb = gb ? [Math.min(gb[0], x0), Math.min(gb[1], y0), Math.max(gb[2], x1), Math.max(gb[3], y1)] : [x0, y0, x1, y1];
    }
    T.gbox = gb;
  }

  /* ======================= Geste ======================= */
  function layersFor(P, fid, all) {
    const cur = E.curLayer();
    if (!all) return [cur];
    return P.layers.filter(L => L.visible && !L.locked && !(PA.Char && PA.Char.isChar(L)));
  }
  SC.action = (e, d0) => {
    const P = E.proj, O = SC.opts(), fr = E.curFrame(), tool = O.tool;
    if (tool === 'clone' && !SC.src) { SC.src = { x: d0.x, y: d0.y }; toast('Source placée : touchez ailleurs pour recopier ce qui est ici', 3000); E.redraw(); return null; }
    const R = Math.min(RMAX, Math.max(1.5, O.r / E.view.s)), seed = (Math.random() * 1e6) | 0;
    const targets = [];
    for (const L of layersFor(P, fr.id, O.all)) {
      const ce = E.cells.get(E.ckey(fr.id, L.id));
      if (!ce || !ce.cv) { if (L === E.curLayer() && tool === 'clone' && !O.all) targets.push(target(fr.id, L.id, E.writable(fr.id, L.id))); continue; }
      targets.push(target(fr.id, L.id, ce.cv));
    }
    if (!targets.length) { toast('Rien à sculpter sur cette image : dessinez d\'abord'); return null; }
    const G = E.guide, mir = G && G.type === 'mirror' ? PA.Guides.mirrorFn(G) : null;
    const pen = e.pointerType === 'pen', press = ev => (O.press && pen ? clamp(ev.pressure || 0.5, 0.05, 1) : 1);
    const ops = [], base = { R, fall: O.fall, inv: O.inv, seed };
    const ofs = tool === 'clone' ? { ox: d0.x - SC.src.x, oy: d0.y - SC.src.y } : {};
    // une touche + sa copie en miroir (le geste et le sens de rotation sont retournés)
    const put = (x, y, vx, vy, k) => {
      const list = [{ ...base, ...ofs, t: tool, x, y, vx, vy, k }];
      if (mir) { const m = mir(x, y, 0), mv = mir(x + vx, y + vy, 0), mo = tool === 'clone' ? mir(x - ofs.ox, y - ofs.oy, 0) : null;
        list.push({ ...base, t: tool, x: m.x, y: m.y, vx: mv.x - m.x, vy: mv.y - m.y, k, inv: tool === 'twist' ? !O.inv : O.inv, ox: mo ? m.x - mo.x : 0, oy: mo ? m.y - mo.y : 0 }); }
      for (const dd of list) { ops.push(dd); for (const T of targets) dab(T, dd); }
    };
    const grabs = () => { const g = [{ x: d0.x, y: d0.y, dx: last.x - d0.x, dy: last.y - d0.y }]; if (mir) { const a = mir(d0.x, d0.y, 0), b = mir(last.x, last.y, 0); g.push({ x: a.x, y: a.y, dx: b.x - a.x, dy: b.y - a.y }); } return g; };
    const show = () => { for (const T of targets) flush(T); E.redraw(); };
    let last = { x: d0.x, y: d0.y }, lastDab = { x: d0.x, y: d0.y }, k = O.k * press(e), timer = null, raf = 0;
    SC.live = { x: d0.x, y: d0.y };
    const step = Math.max(1, R * (tool === 'push' ? 0.15 : 0.25));
    if (['smooth', 'thick', 'strength', 'random', 'clone'].includes(tool)) put(d0.x, d0.y, 0, 0, k);
    if (tool === 'twist' || tool === 'pinch') {
      put(d0.x, d0.y, 0, 0, k);
      const tick = () => { const t0 = performance.now(); put(last.x, last.y, 0, 0, k); show(); timer = setTimeout(tick, Math.max(40, performance.now() - t0)); };
      timer = setTimeout(tick, 40);
    }
    show();
    const finish = async (cancel) => {
      clearTimeout(timer); timer = null; cancelAnimationFrame(raf); SC.live = null;
      if (tool === 'grab') { for (const T of targets) grab(T, grabs(), R, O.fall); }
      for (const T of targets) flush(T);
      if (cancel) { for (const T of targets) { if (T.box) { T.buf.set(T.orig); mark(T, 0, 0, T.W, T.H); flush(T); } } E.redraw(); return; }
      const ents = [];
      for (const T of targets) if (T.box) { ents.push(entry(T)); E.touched(T.fid, T.lid); }
      // plusieurs images : on rejoue le même geste sur les images voisines du ou des mêmes calques
      if (O.frames && ents.length) await others(P, fr, targets.map(T => T.lid), tool === 'grab' ? { grab: grabs(), R, fall: O.fall } : { ops }, O, ents);
      if (ents.length) E.push(compound(ents));
      E.redraw();
    };
    return {
      move(q, ev) {
        const d = E.toDoc(q.x, q.y); last = { x: d.x, y: d.y }; SC.live = last; k = O.k * press(ev);
        if (tool === 'grab') { if (!raf) raf = requestAnimationFrame(() => { raf = 0; for (const T of targets) grab(T, grabs(), R, O.fall); show(); }); return; }
        if (tool === 'twist' || tool === 'pinch') { E.redraw(); return; }
        let dx = d.x - lastDab.x, dy = d.y - lastDab.y, L = Math.hypot(dx, dy);
        while (L >= step) {
          const nx = lastDab.x + dx / L * step, ny = lastDab.y + dy / L * step;
          put(nx, ny, nx - lastDab.x, ny - lastDab.y, k); lastDab = { x: nx, y: ny };
          dx = d.x - lastDab.x; dy = d.y - lastDab.y; L = Math.hypot(dx, dy);
        }
        show();
      },
      up() { finish(false); },
      cancel() { finish(true); }
    };
  };

  /* ======================= Historique ======================= */
  function entry(T) {
    const [x0, y0, x1, y1] = T.box, w = x1 - x0, h = y1 - y0, b = new Uint8ClampedArray(w * h * 4), a = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) { const s = ((y0 + y) * T.W + x0) * 4; b.set(T.orig.subarray(s, s + w * 4), y * w * 4); a.set(T.buf.subarray(s, s + w * 4), y * w * 4); }
    return { fid: T.fid, lid: T.lid, x: x0, y: y0, before: new ImageData(b, w, h), after: new ImageData(a, w, h) };
  }
  function compound(ents) {
    const apply = async key => {
      const P = E.proj, i = P.frames.findIndex(f => f.id === ents[0].fid);
      if (i >= 0 && i !== E.fi) await E.gotoFrame(i, true);
      for (const en of ents) { if (!P.frames.some(f => f.id === en.fid) || !P.layers.some(l => l.id === en.lid)) continue; await E.ensureFrame(en.fid); E.writable(en.fid, en.lid).getContext('2d').putImageData(en[key], en.x, en.y); E.touched(en.fid, en.lid); }
      E.redraw();
    };
    return { undo: () => apply('before'), redo: () => apply('after') };
  }

  /* ======================= Plusieurs images ======================= */
  async function others(P, fr, lids, rec, O, ents) {
    const fi = P.frames.indexOf(fr), n = O.frames < 0 ? P.frames.length : O.frames, list = [];
    for (let i = Math.max(0, fi - n); i <= Math.min(P.frames.length - 1, fi + n); i++) if (i !== fi) list.push(i);
    if (!list.length) return;
    const prog = list.length > 3 ? PA.progress('Sculpture des autres images…') : null; let done = 0;
    try {
      for (const i of list) {
        const f = P.frames[i], kf = O.ffall ? 1 - Math.abs(i - fi) / (n + 1) : 1;
        await E.ensureFrame(f.id);
        for (const lid of lids) {
          const ce = E.cells.get(E.ckey(f.id, lid)); if (!ce || !ce.cv) continue;
          const T = target(f.id, lid, ce.cv);
          if (rec.grab) grab(T, rec.grab.map(g => ({ ...g, dx: g.dx * kf, dy: g.dy * kf })), rec.R, rec.fall);
          else for (const d of rec.ops) dab(T, { ...d, k: d.k * kf });
          flush(T); if (T.box) { ents.push(entry(T)); E.touched(f.id, lid); }
        }
        done++; if (prog) prog.set(done / list.length);
        await PA.nextFrame();
      }
    } finally { prog && prog.close(); }
  }

  /* ======================= Affichage : cercle de la brosse, source du clonage ======================= */
  SC.drawUI = (c, hover) => {
    if (E.tool !== 'sculpt') return;
    const O = SC.opts();
    if (O.tool === 'clone' && SC.src) {
      const s = E.toScr(SC.src.x, SC.src.y); c.save(); c.lineWidth = 2; c.strokeStyle = '#fff'; c.beginPath(); c.moveTo(s.x - 10, s.y); c.lineTo(s.x + 10, s.y); c.moveTo(s.x, s.y - 10); c.lineTo(s.x, s.y + 10); c.stroke();
      c.lineWidth = 1; c.strokeStyle = '#ff5277'; c.stroke(); c.beginPath(); c.arc(s.x, s.y, 5, 0, 7); c.stroke(); c.restore();
    }
    const cw = c.canvas.width / (window.devicePixelRatio || 1), ch = c.canvas.height / (window.devicePixelRatio || 1);
    const peek = SC.peek && performance.now() - SC.peek < 1500 ? { x: c.canvas.clientWidth / 2 || cw / 2, y: c.canvas.clientHeight / 2 || ch / 2 } : null;
    const p = SC.live ? E.toScr(SC.live.x, SC.live.y) : hover || peek; if (!p) return;
    c.save(); c.beginPath(); c.arc(p.x, p.y, Math.min(O.r, RMAX * E.view.s), 0, 7);
    c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 2; c.stroke(); c.strokeStyle = SC.live ? '#ff5277' : 'rgba(0,0,0,.6)'; c.lineWidth = 1; c.stroke();
    c.beginPath(); c.arc(p.x, p.y, 2, 0, 7); c.fillStyle = '#ff5277'; c.fill(); c.restore();
  };

  /* ======================= Panneaux ======================= */
  SC.toolSheet = () => {
    const O = SC.opts();
    openSheet(`<h3>Brosses de sculpture</h3><p class="pnote">Elles modèlent le dessin déjà fait sur le calque actif (comme la sculpture de Grease Pencil).</p>
      ${SC.TOOLS.map(([id, n, ic, d, di]) => `<button class="mi ${id === O.tool ? 'on' : ''}" data-s="${id}">${icon(ic)}<span>${n}<br><small style="color:var(--mute);font-weight:400">${d}${di ? ' · Inverser : ' + di.charAt(0).toLowerCase() + di.slice(1) : ''}</small></span>${id === O.tool ? icon('check') : ''}</button>`).join('')}`, s => {
      s.onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; O.tool = b.dataset.s; E.savePrefs(); closeSheet(); PA.UI.refreshOpts(); if (O.tool === 'clone') toast(SC.src ? 'Cloner : touchez pour recopier depuis la source (+)' : 'Cloner : touchez d\'abord l\'endroit à recopier', 3000); E.redraw(); };
    });
  };
  SC.optSheet = () => {
    const O = SC.opts(), sw = v => `<i class="sw ${v ? 'on' : ''}"></i>`;
    const seg = (id, opts, cur) => `<div class="seg" id="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    openSheet(`<h3>Options de sculpture</h3>
      <div class="fld"><span>Rayon (à l'écran) <b id="soRv">${O.r} px</b></span><input type="range" id="soR" min="5" max="150" value="${O.r}"></div>
      <p class="pnote" style="margin-top:-4px">Zoomez à deux doigts pour un travail fin : le cercle garde sa taille à l'écran.</p>
      <div class="fld"><span>Force <b id="soKv">${Math.round(O.k * 100)} %</b></span><input type="range" id="soK" min="5" max="100" value="${Math.round(O.k * 100)}"></div>
      <div class="fld"><span>Atténuation vers le bord</span>${seg('soF', [['smooth', 'Douce'], ['lin', 'Linéaire'], ['hard', 'Dure']], O.fall)}</div>
      <button class="mi" id="soP"><span>Pression du stylet → force</span>${sw(O.press)}</button>
      <button class="mi" id="soA"><span>Tous les calques<br><small style="color:var(--mute);font-weight:400">visibles et non verrouillés, sinon le calque actif seulement</small></span>${sw(O.all)}</button>
      <div class="fld"><span>Plusieurs images à la fois</span>${seg('soM', [[0, 'Non'], [1, '±1'], [2, '±2'], [5, '±5'], [-1, 'Toutes']], O.frames)}</div>
      <p class="pnote" style="margin-top:-4px">Le même geste est appliqué aux images voisines du même calque (corriger une forme sur toute une animation).</p>
      <button class="mi" id="soFF"><span>Effet plus faible sur les images éloignées</span>${sw(O.ffall)}</button>
      ${O.tool === 'clone' ? `<button class="mi" id="soSrc">${icon('target')}<span>Choisir une nouvelle source à recopier</span></button>` : ''}
      <p class="pnote">Le symétrique (règle → miroir) s'applique aussi à la sculpture. Toucher à deux doigts : annuler.</p>`, s => {
      const rng = (id, fmt, set) => { const r = $('#' + id, s); PA.paintRange(r); r.oninput = () => { set(+r.value); $('#' + id + 'v', s).textContent = fmt(+r.value); E.savePrefs(); PA.UI.refreshOpts(); }; };
      rng('soR', v => v + ' px', v => O.r = v); rng('soK', v => v + ' %', v => O.k = v / 100);
      const tog = (id, key) => { $('#' + id, s).onclick = () => { O[key] = !O[key]; $('#' + id + ' .sw', s).classList.toggle('on', O[key]); E.savePrefs(); PA.UI.refreshOpts(); }; };
      tog('soP', 'press'); tog('soA', 'all'); tog('soFF', 'ffall');
      const sg = (id, set) => { $('#' + id, s).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; $$('#' + id + ' button', s).forEach(x => x.classList.toggle('on', x === b)); set(b.dataset.v); E.savePrefs(); PA.UI.refreshOpts(); }; };
      sg('soF', v => O.fall = v); sg('soM', v => O.frames = +v);
      const src = $('#soSrc', s); if (src) src.onclick = () => { SC.src = null; closeSheet(); toast('Touchez l\'endroit à recopier', 2500); E.redraw(); };
    });
  };
})(window.PA);
