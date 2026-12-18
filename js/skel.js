/* Pixanim – Squelette dans l'animation image par image.
   Le procédé des tutoriels Blender / Grease Pencil (dessin en parties → os → poids → IK → objet attaché à une main →
   poses → images intermédiaires), sans SVG ni atelier à part : on trace les os directement sur le dessin de l'image.
   - Os : glisser pour tracer un os (il part du bout de l'os le plus proche : chaîne bras, avant-bras, main…).
   - Ajuster : déplacer les articulations sans toucher au dessin.
   - Pose : tourner un os (ses enfants suivent), tirer le bout d'un membre (IK sur 2 os), déplacer l'os racine.
     Les traits et le fond en pixels de l'image suivent les os (poids automatiques : un trait près du coude se plie).
   - Attacher : un trait ou un calque entier suit un seul os en bloc (le violoncelle dans la main, une tête rigide).
   - Image suivante : copie l'image avec son squelette pour la pose suivante.
   - Intervalles : images calculées entre deux poses (le dessin de la première image est plié vers la seconde).
   Le squelette est gardé par image (frame.sk) : chaque image le garde à la place de son dessin ; une image sans
   squelette reprend celui de l'image précédente. */
'use strict';
(function (PA) {
  const { $, $$, icon, toast, clamp, openSheet, closeSheet, makeCanvas } = PA;
  const E = PA.E;
  const SK = PA.Skel = { mode: 'bone', sel: null, live: null };
  const X = () => PA.Vec;
  const DEF = { ik: true, layers: 'all', n: 2, ease: 'smooth' };
  SK.opts = () => { const o = E.opts.skel || (E.opts.skel = {}); for (const k in DEF) if (o[k] === undefined) o[k] = DEF[k]; return o; };
  // [id, nom, icône, aide]
  SK.MODES = [
    ['bone', 'Os', 'bone', 'Glissez pour tracer un os ; il part du bout de l\'os le plus proche'],
    ['edit', 'Ajuster', 'move', 'Déplacez les articulations : le dessin ne bouge pas'],
    ['pose', 'Pose', 'rig', 'Tournez un os ou tirez le bout d\'un membre : le dessin suit'],
    ['bind', 'Attacher', 'link', 'Touchez un os, puis les traits qui doivent le suivre en bloc']
  ];
  const COL = ['#ff5277', '#4fc3f7', '#ffd54f', '#81c784', '#ba68c8', '#ff8a65', '#4db6ac', '#f06292', '#9575cd', '#aed581'];
  const q2 = v => Math.round(v * 100) / 100;

  /* ======================= Squelette d'une image ======================= */
  const cloneSk = sk => ({ b: sk.b.map(b => ({ ...b })) });
  // squelette de l'image i (le sien, sinon celui de l'image précédente la plus proche)
  SK.get = (i = E.fi) => {
    const F = E.proj.frames;
    for (let j = i; j >= 0; j--) if (F[j].sk) return F[j].sk.b.length ? { sk: F[j].sk, own: j === i, from: j } : null;
    return null;
  };
  const ang = b => Math.atan2(b.ey - b.y, b.ex - b.x);
  const blen = b => Math.hypot(b.ex - b.x, b.ey - b.y);
  function segD2(px, py, b) {
    const dx = b.ex - b.x, dy = b.ey - b.y, l2 = dx * dx + dy * dy || 1, u = clamp(((px - b.x) * dx + (py - b.y) * dy) / l2, 0, 1);
    const qx = b.x + u * dx - px, qy = b.y + u * dy - py; return qx * qx + qy * qy;
  }
  const kids = (sk, id) => sk.b.filter(b => b.p === id);
  function subtree(sk, id) { const out = [], st = [id]; while (st.length) { const k = st.pop(); out.push(k); for (const c of kids(sk, k)) st.push(c.id); } return out; }
  const byId = (sk, id) => sk.b.find(b => b.id === id);
  // parents avant enfants
  function order(sk) {
    const ids = new Set(sk.b.map(b => b.id)), out = [], seen = new Set();
    const visit = b => { if (seen.has(b.id)) return; seen.add(b.id); if (b.p && ids.has(b.p)) visit(byId(sk, b.p)); out.push(b); };
    sk.b.forEach(visit); return out;
  }
  function rotSub(sk, id, a, px, py) {
    const c = Math.cos(a), s = Math.sin(a), r = (x, y) => [px + c * (x - px) - s * (y - py), py + s * (x - px) + c * (y - py)];
    for (const k of subtree(sk, id)) { const b = byId(sk, k); [b.x, b.y] = r(b.x, b.y); [b.ex, b.ey] = r(b.ex, b.ey); }
  }
  function movSub(sk, id, dx, dy) { for (const k of subtree(sk, id)) { const b = byId(sk, k); b.x += dx; b.y += dy; b.ex += dx; b.ey += dy; } }

  /* ======================= Poids et déformation ======================= */
  // matrices repos → pose de chaque os (rotation autour de la tête + déplacement de la tête)
  function mats(R, Q) {
    return R.b.map((r, i) => {
      const q = Q.b[i], t = ang(q) - ang(r), c = Math.cos(t), s = Math.sin(t);
      const m = [c, s, -s, c, q.x - (c * r.x - s * r.y), q.y - (s * r.x + c * r.y)];
      m.id = Math.abs(t) < 1e-7 && Math.abs(m[4]) < 1e-4 && Math.abs(m[5]) < 1e-4; return m;
    });
  }
  function invM(m) { const d = m[0] * m[3] - m[1] * m[2] || 1; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; }
  /* Poids d'un point : les 2 os les plus proches ; le second compte surtout près d'une articulation
     (zone de pliage d'environ un quart de la longueur de l'os). [os0, poids0, os1, poids1] */
  function weights(sk, x, y, force) {
    if (force >= 0) return [force, 1, -1, 0];
    const B = sk.b; let i0 = -1, d0 = 1e18, i1 = -1, d1 = 1e18;
    for (let i = 0; i < B.length; i++) { const d = segD2(x, y, B[i]); if (d < d0) { i1 = i0; d1 = d0; i0 = i; d0 = d; } else if (d < d1) { i1 = i; d1 = d; } }
    if (i1 < 0) return [i0, 1, -1, 0];
    const k = Math.max(4, blen(B[i0]) * 0.25), r = Math.pow((Math.sqrt(d0) + k) / (Math.sqrt(d1) + k), 6);
    if (r < 0.004) return [i0, 1, -1, 0];
    return [i0, 1 / (1 + r), i1, r / (1 + r)];
  }
  const OUT = [0, 0];
  function blend(M, w, x, y) {
    const a = M[w[0]]; let X = a[0] * x + a[2] * y + a[4], Y = a[1] * x + a[3] * y + a[5];
    if (w[2] >= 0 && w[3] > 0) { const b = M[w[2]]; X = X * w[1] + (b[0] * x + b[2] * y + b[4]) * w[3]; Y = Y * w[1] + (b[1] * x + b[3] * y + b[5]) * w[3]; }
    OUT[0] = X; OUT[1] = Y; return OUT;
  }

  /* ---------- Cibles : les calques de l'image qui suivent le squelette ---------- */
  function layersFor(P) {
    const ok = L => L.visible && !L.locked && !(PA.Char && PA.Char.isChar(L)), cur = E.curLayer();
    return SK.opts().layers === 'cur' ? (ok(cur) ? [cur] : []) : P.layers.filter(ok);
  }
  const boneIdx = (R, id) => id ? R.b.findIndex(b => b.id === id) : -1;
  function prepare(fid, R) {
    const P = E.proj, bind = P.skBind || {}, out = [];
    for (const L of layersFor(P)) {
      const force = boneIdx(R, bind[L.id]), V = PA.Vec && PA.Vec.getSync(fid, L.id);
      if (V) {
        const T = { fid, lid: L.id, V, s0: V.s.slice(), items: prepItems(V, R, force), pix: V.base ? pixPrep(V.base, force) : null, all: null };
        if (T.items.length || T.pix) out.push(T);
        continue;
      }
      const ce = E.cells.get(E.ckey(fid, L.id));
      if (ce && ce.cv) { const px = pixPrep(ce.cv, force); if (px) out.push({ fid, lid: L.id, pix: px, all: null }); }
    }
    return out;
  }
  function prepItems(V, R, force) {
    const items = [];
    for (let i = 0; i < V.s.length; i++) {
      const it = V.s[i], fb = boneIdx(R, it.bn), rig = fb >= 0 ? fb : force;
      if (it.im) {
        const w = weights(R, it.x + it.im.width / 2, it.y + it.im.height / 2, rig);
        items.push({ i, im: true, src: it, b: w[3] > w[1] ? w[2] : w[0] }); continue;
      }
      let src = it;
      if (rig < 0) { // un trait qui passe d'un os à l'autre : points resserrés pour qu'il se plie en douceur
        let first = -1, vary = false;
        for (let j = 0; j < it.p.length; j += 5) { const w = weights(R, it.p[j], it.p[j + 1], -1); if (w[3] > 0.02 || (first >= 0 && w[0] !== first)) { vary = true; break; } first = w[0]; }
        if (vary) src = X().densify(it, 6);
      }
      const n = src.p.length / 5, W = new Float32Array(n * 4), used = new Set();
      for (let j = 0; j < n; j++) { const w = weights(R, src.p[j * 5], src.p[j * 5 + 1], rig); W[j * 4] = w[0]; W[j * 4 + 1] = w[1]; W[j * 4 + 2] = w[2]; W[j * 4 + 3] = w[3]; used.add(w[0]); if (w[2] >= 0 && w[3] > 0) used.add(w[2]); }
      items.push({ i, src, W, used: [...used] });
    }
    return items;
  }
  function imgTf(it, m) {
    if (m.id) return it;
    const w = it.im.width, h = it.im.height, xs = [], ys = [];
    for (const [x, y] of [[it.x, it.y], [it.x + w, it.y], [it.x, it.y + h], [it.x + w, it.y + h]]) { xs.push(m[0] * x + m[2] * y + m[4]); ys.push(m[1] * x + m[3] * y + m[5]); }
    const bx = Math.floor(Math.min(...xs)), by = Math.floor(Math.min(...ys)), bw = Math.max(1, Math.ceil(Math.max(...xs)) - bx), bh = Math.max(1, Math.ceil(Math.max(...ys)) - by);
    const cv = makeCanvas(bw, bh), c = cv.getContext('2d'); c.imageSmoothingQuality = 'high';
    c.setTransform(m[0], m[1], m[2], m[3], m[4] - bx, m[5] - by); c.drawImage(it.im, it.x, it.y);
    return { im: cv, x: bx, y: by };
  }
  function applyItems(T, M) {
    const V = T.V, VX = X(); let rg = null;
    for (const I of T.items) {
      const old = V.s[I.i]; let nu;
      if (I.im) nu = imgTf(I.src, M[I.b]);
      else if (I.used.every(k => M[k].id)) nu = T.s0[I.i]; // os immobiles : le trait d'origine, intact
      else {
        const s = I.src.p, p = s.slice(), W = I.W, w = [0, 0, 0, 0];
        for (let j = 0, o = 0; o < s.length; j++, o += 5) { w[0] = W[j * 4]; w[1] = W[j * 4 + 1]; w[2] = W[j * 4 + 2]; w[3] = W[j * 4 + 3]; const r = blend(M, w, s[o], s[o + 1]); p[o] = q2(r[0]); p[o + 1] = q2(r[1]); }
        nu = { ...I.src, p }; delete nu.sy;
      }
      if (nu === old) continue;
      rg = VX.union(rg, VX.union(VX.bbox(old), VX.bbox(nu))); V.s[I.i] = nu;
    }
    return rg;
  }

  /* ---------- Fond en pixels : chaque pixel va chercher sa source (inverse de la déformation) ---------- */
  function pixPrep(cv, force) {
    const W = cv.width, H = cv.height, c = cv.getContext('2d', { willReadFrequently: true }), img = c.getImageData(0, 0, W, H), S = img.data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) { const r = y * W * 4; let any = false; for (let x = 0; x < W; x++) if (S[r + x * 4 + 3]) { any = true; if (x < x0) x0 = x; if (x > x1) x1 = x; } if (any) { if (y < y0) y0 = y; y1 = y; } }
    if (x1 < 0) return null;
    return { cv, c, W, H, img, src: new Uint8ClampedArray(S), box: { x0, y0, x1: x1 + 1, y1: y1 + 1 }, force, last: null, all: null, t: 0 };
  }
  /* source du point q : on part de l'os le plus proche (pose), puis on corrige ; on vérifie que la source revient bien en q
     (un pli serré a plusieurs solutions, une mauvaise laisserait un morceau de dessin au mauvais endroit). Échec : NaN */
  function invPt(R, Q, M, Mi, force, qx, qy, o) {
    const w0 = weights(Q, qx, qy, force), starts = [w0, [w0[0], 1, -1, 0]]; if (w0[2] >= 0) starts.push([w0[2], 1, -1, 0]);
    let bx = NaN, by = NaN, be = 9; // tolérance : 3 pixels
    for (const ws of starts) {
      let r = blend(Mi, ws, qx, qy), px = r[0], py = r[1], e2 = 1e9;
      for (let k = 0; k < 10; k++) {
        const w = weights(R, px, py, force); r = blend(M, w, px, py);
        const ex = qx - r[0], ey = qy - r[1]; e2 = ex * ex + ey * ey; if (e2 < 1e-4) break;
        const a = M[w[0]], b = w[2] >= 0 && w[3] > 0 ? M[w[2]] : null, u = w[1], v = b ? w[3] : 0;
        const A0 = a[0] * u + (b ? b[0] * v : 0), A1 = a[1] * u + (b ? b[1] * v : 0), A2 = a[2] * u + (b ? b[2] * v : 0), A3 = a[3] * u + (b ? b[3] * v : 0), d = A0 * A3 - A1 * A2;
        if (Math.abs(d) < 0.05) { px += ex * 0.5; py += ey * 0.5; continue; } // pli : pas prudent
        let sx = (A3 * ex - A2 * ey) / d, sy = (-A1 * ex + A0 * ey) / d; const L = Math.hypot(sx, sy), mx = 40; if (L > mx) { sx *= mx / L; sy *= mx / L; }
        px += sx; py += sy;
      }
      if (e2 < be) { be = e2; bx = px; by = py; if (e2 < 1e-4) break; }
    }
    o[0] = bx; o[1] = by; return bx === bx;
  }
  function warp(T, R, Q, M) {
    const VX = X(), { W, H, src: S, box, force } = T, D = T.img.data, Mi = M.map(invM);
    // zone à refaire : là où le dessin part et là où il arrive (seulement les parties qui suivent un os qui bouge)
    let dest = null; const st = 12, o = [0, 0], m = st + 2;
    const xs = [], ys = []; for (let x = box.x0; x < box.x1; x += st) xs.push(x); xs.push(box.x1); for (let y = box.y0; y < box.y1; y += st) ys.push(y); ys.push(box.y1);
    for (const y of ys) for (const x of xs) {
      const w = weights(R, x, y, force); if (M[w[0]].id && (w[2] < 0 || !w[3] || M[w[2]].id)) continue;
      const r = blend(M, w, x, y);
      dest = VX.union(dest, { x0: Math.min(x, r[0]) - m, y0: Math.min(y, r[1]) - m, x1: Math.max(x, r[0]) + m, y1: Math.max(y, r[1]) + m });
    }
    const zone = VX.union(dest, T.last); T.last = dest; if (!zone) return null;
    const rx = clamp(Math.floor(zone.x0), 0, W), ry = clamp(Math.floor(zone.y0), 0, H), rw = clamp(Math.ceil(zone.x1), 0, W) - rx, rh = clamp(Math.ceil(zone.y1), 0, H) - ry;
    if (rw <= 0 || rh <= 0) return null;
    const G = 8, gw = Math.ceil(rw / G) + 1, gh = Math.ceil(rh / G) + 1, GX = new Float32Array(gw * gh), GY = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { invPt(R, Q, M, Mi, force, rx + i * G + 0.5, ry + j * G + 0.5, o); GX[j * gw + i] = o[0]; GY[j * gw + i] = o[1]; }
    const bx0 = box.x0 - 1, by0 = box.y0 - 1, bx1 = box.x1 + 1, by1 = box.y1 + 1;
    for (let y = 0; y < rh; y++) {
      const gy = y / G, j = gy | 0, fy = gy - j, j1 = Math.min(j + 1, gh - 1);
      for (let x = 0; x < rw; x++) {
        const gx = x / G, i = gx | 0, fx = gx - i, i1 = Math.min(i + 1, gw - 1);
        const a = j * gw + i, b = j * gw + i1, c = j1 * gw + i, d = j1 * gw + i1;
        let sx = (GX[a] * (1 - fx) + GX[b] * fx) * (1 - fy) + (GX[c] * (1 - fx) + GX[d] * fx) * fy - 0.5;
        let sy = (GY[a] * (1 - fx) + GY[b] * fx) * (1 - fy) + (GY[c] * (1 - fx) + GY[d] * fx) * fy - 0.5;
        if (sx !== sx) { invPt(R, Q, M, Mi, force, rx + x + 0.5, ry + y + 0.5, o); sx = o[0] - 0.5; sy = o[1] - 0.5; } // près d'un pli : calcul exact
        const k = ((ry + y) * W + rx + x) * 4;
        if (sx !== sx) { D[k] = D[k + 1] = D[k + 2] = D[k + 3] = 0; continue; }
        if (sx < bx0 || sy < by0 || sx > bx1 || sy > by1) { D[k] = D[k + 1] = D[k + 2] = D[k + 3] = 0; continue; }
        const x0 = Math.floor(sx), y0 = Math.floor(sy), ax = sx - x0, ay = sy - y0;
        let r = 0, g = 0, bl = 0, al = 0;
        for (let v = 0; v < 2; v++) {
          const yy = y0 + v; if (yy < 0 || yy >= H) continue; const wy = v ? ay : 1 - ay; if (!wy) continue;
          for (let u = 0; u < 2; u++) {
            const xx = x0 + u; if (xx < 0 || xx >= W) continue; const w = (u ? ax : 1 - ax) * wy; if (!w) continue;
            const q = (yy * W + xx) * 4, aa = S[q + 3] * w; r += S[q] * aa; g += S[q + 1] * aa; bl += S[q + 2] * aa; al += aa;
          }
        }
        if (al < 0.5) { D[k] = D[k + 1] = D[k + 2] = D[k + 3] = 0; continue; }
        D[k] = r / al; D[k + 1] = g / al; D[k + 2] = bl / al; D[k + 3] = al;
      }
    }
    T.c.putImageData(T.img, 0, 0, rx, ry, rw, rh);
    const z = { x0: rx, y0: ry, x1: rx + rw, y1: ry + rh }; T.all = VX.union(T.all, z); return z;
  }
  /* Applique la pose Q (repos R) à toutes les cibles. live : le fond en pixels n'est recalculé que s'il est rapide */
  function applyAll(targets, R, Q, live) {
    const M = mats(R, Q), VX = X();
    for (const T of targets) {
      let rg = null;
      if (T.pix) {
        const now = performance.now();
        if (!live || T.pix.t < 45 || now - (T.pix.at || 0) > 250) { const t0 = performance.now(); rg = warp(T.pix, R, Q, M); T.pix.t = performance.now() - t0; T.pix.at = now; if (T.V) T.V.baseBlob = null; }
      }
      if (T.V) { rg = VX.union(rg, applyItems(T, M)); if (rg) { T.all = VX.union(T.all, rg); VX.recomposite(T.fid, T.lid, T.V, VX.region(rg)); } }
    }
  }
  function imgData(buf, W, z) {
    const w = z.x1 - z.x0, h = z.y1 - z.y0, o = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) { const s = ((z.y0 + y) * W + z.x0) * 4; o.set(buf.subarray(s, s + w * 4), y * w * 4); }
    return new ImageData(o, w, h);
  }
  // fin du geste : entrées d'historique (null : rien n'a changé)
  function finish(targets, hist) {
    const VX = X(), ents = [];
    for (const T of targets) {
      const pz = T.pix && T.pix.all;
      if (T.V) {
        const changed = T.V.s.some((it, i) => it !== T.s0[i]);
        if (!changed && !pz) continue;
        VX.touch(T.V); E.touched(T.fid, T.lid);
        if (!hist) continue;
        const B = { s: T.s0 }, A = { s: T.V.s.slice() };
        if (pz) { B.b = imgData(T.pix.src, T.pix.W, pz); A.b = imgData(T.pix.img.data, T.pix.W, pz); B.bx = A.bx = pz.x0; B.by = A.by = pz.y0; }
        ents.push(VX.entry(T.fid, T.lid, false, B, A, VX.union(T.all, pz)));
      } else if (pz) {
        E.touched(T.fid, T.lid);
        if (hist) ents.push(E.pixelEntry(T.fid, T.lid, pz.x0, pz.y0, imgData(T.pix.src, T.pix.W, pz), imgData(T.pix.img.data, T.pix.W, pz)));
      }
    }
    return ents;
  }
  function restore(targets) {
    const VX = X();
    for (const T of targets) {
      if (T.pix && T.pix.all) { T.pix.img.data.set(T.pix.src); const z = T.pix.all; T.pix.c.putImageData(T.pix.img, 0, 0, z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0); }
      if (T.V) { T.V.s = T.s0.slice(); const z = VX.union(T.all, T.pix && T.pix.all); if (z) VX.recomposite(T.fid, T.lid, T.V, VX.region(z)); }
    }
  }

  /* ======================= Historique ======================= */
  function skEntry(fid, before, after) {
    const apply = async (st, nav = true) => {
      const P = E.proj, i = P.frames.findIndex(f => f.id === fid); if (i < 0) return;
      if (st) P.frames[i].sk = cloneSk(st); else delete P.frames[i].sk;
      E.dirtyMeta = true; E.saveSoon();
      if (nav && i !== E.fi) await E.gotoFrame(i, true);
      E.redraw();
    };
    return { undo: nav => apply(before, nav), redo: nav => apply(after, nav) };
  }
  function compound(fid, ents) {
    const go = async k => {
      const i = E.proj.frames.findIndex(f => f.id === fid);
      if (i >= 0 && i !== E.fi) await E.gotoFrame(i, true);
      await E.ensureFrame(fid);
      for (const en of (k === 'undo' ? [...ents].reverse() : ents)) await en[k](false);
      E.redraw();
    };
    return { undo: () => go('undo'), redo: () => go('redo') };
  }
  // remplace le squelette de l'image courante (une annulation)
  function commitSk(nu) {
    const fr = E.curFrame(), before = fr.sk ? cloneSk(fr.sk) : null;
    fr.sk = nu; E.dirtyMeta = true; E.saveSoon();
    E.push(skEntry(fr.id, before, cloneSk(nu))); E.redraw();
  }
  const ownCopy = () => { const g = SK.get(); return g ? cloneSk(g.sk) : { b: [] }; };

  /* ======================= Toucher ======================= */
  function scrB(b) { const h = E.toScr(b.x, b.y), t = E.toScr(b.ex, b.ey); return { h, t }; }
  // os sous le doigt : bout (t), tête (h) ou corps
  function pick(sk, p, rad = 22) {
    let best = null;
    sk.b.forEach((b, i) => {
      const { h, t } = scrB(b), dt = Math.hypot(p.x - t.x, p.y - t.y), dh = Math.hypot(p.x - h.x, p.y - h.y);
      const body = Math.sqrt(segD2(p.x, p.y, { x: h.x, y: h.y, ex: t.x, ey: t.y }));
      const c = dt < rad ? { i, end: 't', d: dt * 0.8 } : dh < rad ? { i, end: 'h', d: dh * 0.9 } : body < rad * 0.8 ? { i, end: 'b', d: body } : null;
      if (c && (!best || c.d < best.d)) best = c;
    });
    return best;
  }
  SK.action = (e, d, p) => {
    if (!E.proj) return null;
    if (SK.mode === 'bone') return boneAction(d, p);
    if (SK.mode === 'edit') return editAction(d, p);
    if (SK.mode === 'pose') return poseAction(d, p);
    if (SK.mode === 'bind') return bindAction(d, p);
    return null;
  };
  // Os : glisser = nouvel os (accroché au bout de l'os le plus proche) ; toucher = choisir un os
  function boneAction(d, p) {
    const g = SK.get(); let par = null, s = { x: d.x, y: d.y };
    if (g) { let bd = 26; for (const b of g.sk.b) { const t = E.toScr(b.ex, b.ey), dd = Math.hypot(p.x - t.x, p.y - t.y); if (dd < bd) { bd = dd; par = b; } } }
    if (par) s = { x: par.ex, y: par.ey };
    SK.live = { x: s.x, y: s.y, ex: s.x, ey: s.y }; let moved = false; E.redraw();
    return {
      move(q) { const dd = E.toDoc(q.x, q.y); SK.live.ex = dd.x; SK.live.ey = dd.y; if (Math.hypot(q.x - p.x, q.y - p.y) > 8) moved = true; E.redraw(); },
      up(q) {
        const L = SK.live; SK.live = null;
        const a = E.toScr(L.x, L.y), b = E.toScr(L.ex, L.ey);
        if (!moved || Math.hypot(b.x - a.x, b.y - a.y) < 12) { const h = g && pick(g.sk, q || p); SK.sel = h ? g.sk.b[h.i].id : null; E.redraw(); PA.UI.sculptRow(); return; }
        const sk = ownCopy(), id = PA.uid();
        sk.b.push({ id, x: q2(L.x), y: q2(L.y), ex: q2(L.ex), ey: q2(L.ey), p: par ? par.id : null });
        SK.sel = id; commitSk(sk); PA.UI.sculptRow();
        if (sk.b.length === 1) toast('Premier os (racine) : commencez par le bassin ou le tronc, puis tracez les membres depuis ses bouts', 3500);
      },
      cancel() { SK.live = null; E.redraw(); }
    };
  }
  // Ajuster : déplacer une articulation (les os accrochés suivent) ou un os entier
  function editAction(d, p) {
    const g = SK.get(); if (!g) { toast('Tracez d\'abord des os (Os)'); return null; }
    const h = pick(g.sk, p); if (!h) return null;
    const sk = cloneSk(g.sk), b0 = g.sk.b[h.i], b = sk.b[h.i]; SK.sel = b.id;
    const linked = (x, y) => sk.b.filter(c => c !== b && Math.abs(c.x - x) < 0.01 && Math.abs(c.y - y) < 0.01);
    const tailKids = linked(b0.ex, b0.ey).map(c => c.id), headPar = b.p && byId(sk, b.p) && Math.abs(byId(sk, b.p).ex - b0.x) < 0.01 && Math.abs(byId(sk, b.p).ey - b0.y) < 0.01 ? byId(sk, b.p) : null;
    const headSib = linked(b0.x, b0.y).filter(c => c.p === b.p).map(c => c.id);
    const orig = cloneSk(g.sk);
    SK.edit = sk; let moved = false;
    return {
      move(q) {
        const dd = E.toDoc(q.x, q.y), d0 = E.toDoc(p.x, p.y), dx = dd.x - d0.x, dy = dd.y - d0.y; moved = true;
        sk.b.forEach((c, i) => Object.assign(c, { x: orig.b[i].x, y: orig.b[i].y, ex: orig.b[i].ex, ey: orig.b[i].ey }));
        const mvH = () => { b.x += dx; b.y += dy; if (headPar) { headPar.ex += dx; headPar.ey += dy; } for (const id of headSib) { const c = byId(sk, id); c.x += dx; c.y += dy; } };
        const mvT = () => { b.ex += dx; b.ey += dy; for (const id of tailKids) { const c = byId(sk, id); c.x += dx; c.y += dy; } };
        if (h.end === 'h') mvH(); else if (h.end === 't') mvT(); else { mvH(); mvT(); }
        E.redraw();
      },
      up() { SK.edit = null; if (!moved) { E.redraw(); PA.UI.sculptRow(); return; } sk.b.forEach(c => { c.x = q2(c.x); c.y = q2(c.y); c.ex = q2(c.ex); c.ey = q2(c.ey); }); commitSk(sk); },
      cancel() { SK.edit = null; E.redraw(); }
    };
  }
  // Pose : le dessin suit les os
  function poseAction(d, p) {
    const fr = E.curFrame(), g = SK.get(); if (!g) { toast('Tracez d\'abord des os (Os), puis posez'); return null; }
    const h = pick(g.sk, p); if (!h) return null;
    const R = cloneSk(g.sk), Q = cloneSk(g.sk), b = Q.b[h.i], O = SK.opts(); SK.sel = b.id;
    const par = b.p ? byId(Q, b.p) : null;
    const kind = h.end === 't' && O.ik && par ? 'ik' : h.end === 'h' && !par ? 'move' : 'rot';
    const targets = prepare(fr.id, R); SK.edit = Q;
    const d0 = E.toDoc(p.x, p.y); let raf = 0, last = d0, moved = false;
    const solve = () => {
      Q.b.forEach((c, i) => Object.assign(c, { x: R.b[i].x, y: R.b[i].y, ex: R.b[i].ex, ey: R.b[i].ey }));
      const dx = last.x - d0.x, dy = last.y - d0.y, r = R.b[h.i];
      if (kind === 'move') movSub(Q, b.id, dx, dy);
      else if (kind === 'rot') { const a0 = Math.atan2(d0.y - r.y, d0.x - r.x), a1 = Math.atan2(last.y - r.y, last.x - r.x); if (Math.hypot(d0.x - r.x, d0.y - r.y) > 2) rotSub(Q, b.id, a1 - a0, r.x, r.y); }
      else { // IK (CCD) : l'os et son parent s'orientent pour amener le bout sous le doigt
        const tx = r.ex + dx, ty = r.ey + dy, chain = [b, par];
        for (let it = 0; it < 12; it++) for (const j of chain) {
          const a0 = Math.atan2(b.ey - j.y, b.ex - j.x), a1 = Math.atan2(ty - j.y, tx - j.x); rotSub(Q, j.id, a1 - a0, j.x, j.y);
        }
      }
    };
    const upd = () => { raf = 0; solve(); applyAll(targets, R, Q, true); E.redraw(); };
    return {
      move(q) { last = E.toDoc(q.x, q.y); moved = true; if (!raf) raf = requestAnimationFrame(upd); },
      up() {
        cancelAnimationFrame(raf); SK.edit = null; if (!moved) { E.redraw(); PA.UI.sculptRow(); return; }
        solve(); applyAll(targets, R, Q, false);
        Q.b.forEach(c => { c.x = q2(c.x); c.y = q2(c.y); c.ex = q2(c.ex); c.ey = q2(c.ey); });
        const ents = finish(targets, true), before = fr.sk ? cloneSk(fr.sk) : null;
        fr.sk = cloneSk(Q); E.dirtyMeta = true; E.saveSoon();
        ents.push(skEntry(fr.id, before, cloneSk(Q)));
        E.push(compound(fr.id, ents)); E.redraw();
      },
      cancel() { cancelAnimationFrame(raf); SK.edit = null; restore(targets); E.redraw(); }
    };
  }
  // Attacher : toucher un os le choisit ; toucher un trait du calque actif l'attache à cet os (ou le détache)
  function bindAction(d, p) {
    return {
      up() {
        const g = SK.get(); if (!g) { toast('Tracez d\'abord des os (Os)'); return; }
        const h = pick(g.sk, p, 18); if (h) { SK.sel = g.sk.b[h.i].id; E.redraw(); PA.UI.sculptRow(); return; }
        if (!SK.sel || !byId(g.sk, SK.sel)) { toast('Touchez d\'abord l\'os à suivre'); return; }
        const fr = E.curFrame(), L = E.curLayer(), V = PA.Vec && PA.Vec.getSync(fr.id, L.id);
        if (!V || !V.s.length) { toast('Pas de traits sur ce calque : « Calque entier » attache tout le calque'); return; }
        const R = 14 / E.view.s; let hit = -1, bd = R * R;
        for (let i = V.s.length - 1; i >= 0; i--) { const it = V.s[i]; if (it.im || it.e) continue; for (let j = 0; j < it.p.length; j += 5) { const dx = it.p[j] - d.x, dy = it.p[j + 1] - d.y, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; hit = i; } } if (hit >= 0 && hit === i) break; }
        if (hit < 0) { toast('Touchez un trait (ou un os)'); return; }
        const before = V.s.slice(), it = V.s[hit], nu = { ...it };
        if (it.bn === SK.sel) delete nu.bn; else nu.bn = SK.sel;
        V.s[hit] = nu; X().touch(V); E.touched(fr.id, L.id);
        E.push(X().entry(fr.id, L.id, false, { s: before }, { s: V.s.slice() }, X().bbox(nu)));
        toast(nu.bn ? 'Trait attaché à l\'os : il le suit en bloc' : 'Trait détaché : il se plie avec les os proches', 1800); E.redraw();
      }
    };
  }

  /* ======================= Boutons ======================= */
  SK.row = () => {
    const P = E.proj, bind = (P.skBind || {})[E.curLayer().id], O = SK.opts();
    const m = SK.MODES.map(([id, n, ic]) => `<button class="rtb ${id === SK.mode ? 'on' : ''}" data-k="m-${id}" aria-label="${n}">${icon(ic)}<span>${n}</span></button>`).join('');
    const sep = '<i class="rsep"></i>';
    let a = '';
    if (SK.mode === 'pose') a += `<button class="rtb ${O.ik ? 'on' : ''}" data-k="ik" aria-label="IK">${icon('chain')}<span>IK ${O.ik ? 'oui' : 'non'}</span></button>`;
    if (SK.mode === 'bind') a += `<button class="rtb ${bind ? 'on' : ''}" data-k="lay" aria-label="Calque entier">${icon('layers')}<span>${bind ? 'Calque attaché' : 'Calque entier'}</span></button>`;
    if (SK.mode === 'bone' || SK.mode === 'edit') a += `<button class="rtb" data-k="del" aria-label="Supprimer l'os"${SK.sel ? '' : ' disabled'}>${icon('trash')}<span>Suppr. os</span></button>`;
    a += `<button class="rtb" data-k="next" aria-label="Image suivante">${icon('plus')}<span>Image suiv.</span></button>
      <button class="rtb" data-k="tween" aria-label="Intervalles">${icon('kf')}<span>Intervalles</span></button>
      <button class="rtb" data-k="opt" aria-label="Options">${icon('sliders')}<span>Options</span></button>`;
    return m + sep + a;
  };
  SK.click = async k => {
    const O = SK.opts();
    if (k.startsWith('m-')) { SK.mode = k.slice(2); const M = SK.MODES.find(x => x[0] === SK.mode); toast(M[3], 2200); }
    else if (k === 'ik') { O.ik = !O.ik; E.savePrefs(); toast(O.ik ? 'IK : tirer le bout d\'un membre plie les 2 os (bras, jambe)' : 'IK coupé : chaque os tourne seul', 2200); }
    else if (k === 'del') delBone();
    else if (k === 'lay') layBind();
    else if (k === 'next') await nextFrame();
    else if (k === 'tween') tweenSheet();
    else if (k === 'opt') optSheet();
    PA.UI.sculptRow(); E.redraw();
  };
  function delBone() {
    const g = SK.get(); if (!g || !SK.sel || !byId(g.sk, SK.sel)) return toast('Touchez d\'abord un os');
    const sk = cloneSk(g.sk), b = byId(sk, SK.sel);
    for (const c of sk.b) if (c.p === b.id) c.p = b.p || null;
    sk.b.splice(sk.b.indexOf(b), 1); SK.sel = null; commitSk(sk); toast('Os supprimé');
  }
  function layBind() {
    const P = E.proj, L = E.curLayer(), g = SK.get(), cur = (P.skBind || {})[L.id];
    if (!cur && (!g || !SK.sel || !byId(g.sk, SK.sel))) return toast('Touchez d\'abord l\'os que le calque doit suivre');
    const before = { ...(P.skBind || {}) }, after = { ...before };
    if (cur) delete after[L.id]; else after[L.id] = SK.sel;
    const set = m => { P.skBind = { ...m }; E.dirtyMeta = true; E.saveSoon(); PA.UI.sculptRow(); E.redraw(); };
    set(after); E.push({ undo: async () => set(before), redo: async () => set(after) });
    toast(cur ? `Calque « ${L.name} » détaché` : `Calque « ${L.name} » attaché à l'os : il le suit en bloc (objet tenu en main)`, 2600);
  }
  /* Image vide (nouvelle image) dont le squelette vient d'une image précédente : avant de poser, on y reprend le dessin
     de cette image (calques déformables vides seulement). Plus besoin de redessiner ni de refaire le rig. */
  SK.carry = async () => {
    if (SK.mode !== 'pose' || !E.proj) return false;
    const g = SK.get(); if (!g || g.own) return false;
    const P = E.proj, fr = E.curFrame(), src = P.frames[g.from]; if (!src || src === fr) return false;
    if (prepare(fr.id, cloneSk(g.sk)).length) return false; // l'image a déjà son propre dessin
    await E.ensureFrame(src.id);
    const ids = new Set(layersFor(P).map(L => L.id)), snaps = E.snapshotFrameCells(src.id).filter(x => ids.has(x.lid));
    if (!snaps.length) return false;
    const before = E.snapshotFrameCells(fr.id).filter(x => ids.has(x.lid)), fid = fr.id;
    const put = list => {
      for (const id of ids) { const k = E.ckey(fid, id); if (E.cells.has(k)) { E.cells.delete(k); E.pendingDel.add(k); } PA.Vec && PA.Vec.drop(fid, id); }
      E.restoreFrameCells(fid, list); E.flats && E.flats.delete(fid); E.dirtyMeta = true; E.saveSoon(); E.redraw(); E.drawStrip && E.drawStrip();
    };
    put(snaps);
    E.push({ undo: async () => put(before), redo: async () => put(snaps) });
    toast(`Dessin de l'image ${g.from + 1} repris avec son squelette : posez-le`, 2200);
    return true;
  };
  async function nextFrame() {
    await E.duplicateFrame();
    toast('Image copiée avec son squelette : posez-la', 1800);
  }

  /* ======================= Intervalles ======================= */
  const lerpA = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; };
  function local(b, par) { const th = ang(par), c = Math.cos(-th), s = Math.sin(-th), dx = b.x - par.x, dy = b.y - par.y; return { ox: c * dx - s * dy, oy: s * dx + c * dy, a: ang(b) - th }; }
  // squelette entre A (t = 0) et B (t = 1) : angles relatifs au parent interpolés (les membres tournent, sans s'écraser)
  function interp(SA, SB, t) {
    const out = cloneSk(SA), mB = new Map(SB.b.map(b => [b.id, b])), mA = new Map(SA.b.map(b => [b.id, b])), mO = new Map(out.b.map(b => [b.id, b]));
    for (const a0 of order(SA)) {
      const a = mA.get(a0.id), b = mB.get(a.id) || a, o = mO.get(a.id), L = blen(a) + (blen(b) - blen(a)) * t;
      const pa = a.p && mA.get(a.p), pb = pa && (mB.get(a.p) || pa), po = pa && mO.get(a.p);
      let th;
      if (!pa) { o.x = a.x + (b.x - a.x) * t; o.y = a.y + (b.y - a.y) * t; th = lerpA(ang(a), ang(b), t); }
      else {
        const A = local(a, pa), B = local(b, pb), ox = A.ox + (B.ox - A.ox) * t, oy = A.oy + (B.oy - A.oy) * t, tp = ang(po), c = Math.cos(tp), s = Math.sin(tp);
        o.x = po.x + c * ox - s * oy; o.y = po.y + s * ox + c * oy; th = tp + lerpA(A.a, B.a, t);
      }
      o.ex = o.x + Math.cos(th) * L; o.ey = o.y + Math.sin(th) * L;
    }
    out.b.forEach(c => { c.x = q2(c.x); c.y = q2(c.y); c.ex = q2(c.ex); c.ey = q2(c.ey); });
    return out;
  }
  SK._t = { interp, weights, mats, prepare, applyAll, finish, warp }; // pour les tests
  function prevPosed() {
    const F = E.proj.frames; for (let j = E.fi - 1; j >= 0; j--) if (F[j].sk && F[j].sk.b.length) return j; return -1;
  }
  function tweenSheet() {
    const P = E.proj, B = E.curFrame(), j = prevPosed(), O = SK.opts();
    if (!B.sk || !B.sk.b.length) return toast('Posez d\'abord cette image avec le squelette (Pose)', 2600);
    if (j < 0) return toast('Il faut une image posée avant celle-ci : « Image suiv. » puis Pose', 3000);
    const A = P.frames[j], ids = new Set(A.sk.b.map(b => b.id));
    if (!B.sk.b.some(b => ids.has(b.id))) return toast('Les deux images n\'ont pas le même squelette', 2600);
    const seg = (id, opts, cur) => `<div class="seg" id="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    openSheet(`<h3>Intervalles</h3><p class="pnote">Images calculées entre l'image ${j + 1} et l'image ${E.fi + 1} : le dessin de l'image ${j + 1} est plié pas à pas vers la pose de l'image ${E.fi + 1}. Retouchez-les ensuite au pinceau ou à la sculpture.</p>
      <div class="fld"><span>Nombre d'images à ajouter</span>${seg('twN', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [6, '6']], O.n)}</div>
      <div class="fld"><span>Mouvement</span>${seg('twE', [['smooth', 'Doux'], ['lin', 'Régulier']], O.ease)}</div>
      <button class="btn pri" id="twGo" style="width:100%;margin-top:8px">Créer les intervalles</button>`, s => {
      const sg = (id, set) => { $('#' + id, s).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; $$('#' + id + ' button', s).forEach(x => x.classList.toggle('on', x === b)); set(b.dataset.v); E.savePrefs(); }; };
      sg('twN', v => O.n = +v); sg('twE', v => O.ease = v);
      $('#twGo', s).onclick = async () => { closeSheet(); await tween(j, E.fi, O.n, O.ease); };
    });
  }
  async function tween(ja, jb, n, ease) {
    const P = E.proj, A = P.frames[ja], B = P.frames[jb];
    const prog = n > 2 ? PA.progress('Calcul des intervalles…') : null, made = [];
    try {
      await E.ensureFrame(A.id); const snaps = E.snapshotFrameCells(A.id);
      for (let k = 1; k <= n; k++) {
        let t = k / (n + 1); if (ease === 'smooth') t = t * t * (3 - 2 * t);
        const Q = interp(A.sk, B.sk, t), at = P.frames.indexOf(B);
        const f = await E.insertFrameAt(at, snaps, false, { sk: Q });
        await E.ensureFrame(f.id);
        const R = cloneSk(A.sk), tg = prepare(f.id, R);
        applyAll(tg, R, Q, false); finish(tg, false);
        made.push(f); if (prog) prog.set(k / n); await PA.nextFrame();
      }
    } finally { prog && prog.close(); }
    const after = made.map(f => ({ f, at: P.frames.indexOf(f), snaps: E.snapshotFrameCells(f.id) }));
    E.push({
      undo: async () => { for (const m of after) { E.removeFrameCells(m.f.id); P.frames.splice(P.frames.indexOf(m.f), 1); } E.fi = P.frames.indexOf(B); await E.afterFrames(); },
      redo: async () => { for (const m of after) { P.frames.splice(m.at, 0, m.f); E.restoreFrameCells(m.f.id, m.snaps); } E.fi = P.frames.indexOf(B); await E.afterFrames(); }
    });
    E.fi = P.frames.indexOf(B); await E.afterFrames();
    toast(`${n} image${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''} entre les deux poses`, 2200);
  }

  function optSheet() {
    const O = SK.opts(), sw = v => `<i class="sw ${v ? 'on' : ''}"></i>`;
    openSheet(`<h3>Squelette</h3>
      <p class="pnote">Comme dans Blender / Grease Pencil, mais directement sur le dessin de l'image : <b>Os</b> pour tracer (bassin, tronc, puis bras et jambes depuis leurs bouts), <b>Pose</b> pour plier, <b>Image suiv.</b> pour la pose suivante, <b>Intervalles</b> pour les images entre deux poses.</p>
      <button class="mi" id="skIk">${icon('chain')}<span>IK : tirer le bout d'un membre plie l'os et son parent<br><small style="color:var(--mute);font-weight:400">sinon chaque os tourne seul autour de sa base</small></span>${sw(O.ik)}</button>
      <button class="mi" id="skAll">${icon('layers')}<span>Tous les calques suivent<br><small style="color:var(--mute);font-weight:400">visibles et non verrouillés ; verrouillez le décor. Sinon : calque actif seulement</small></span>${sw(O.layers === 'all')}</button>
      <p class="pnote">Poids automatiques : chaque trait suit l'os le plus proche et se plie près des articulations. Un bras qui passe devant le corps : mettez-le sur son propre calque et attachez le calque à l'os (Attacher → Calque entier), comme un objet tenu en main.</p>
      <button class="mi" id="skClr">${icon('trash')}<span>Retirer le squelette de cette image</span></button>`, s => {
      $('#skIk', s).onclick = () => { O.ik = !O.ik; $('#skIk .sw', s).classList.toggle('on', O.ik); E.savePrefs(); PA.UI.sculptRow(); };
      $('#skAll', s).onclick = () => { O.layers = O.layers === 'all' ? 'cur' : 'all'; $('#skAll .sw', s).classList.toggle('on', O.layers === 'all'); E.savePrefs(); };
      $('#skClr', s).onclick = () => { closeSheet(); if (!SK.get()) return toast('Pas de squelette ici'); SK.sel = null; commitSk({ b: [] }); PA.UI.sculptRow(); toast('Squelette retiré de cette image'); };
    });
  }

  /* ======================= Affichage ======================= */
  SK.drawUI = c => {
    if (E.tool !== 'skel' || !E.proj) return;
    const g = SK.get(), sk = SK.edit || (g && g.sk), inh = g && !g.own && !SK.edit;
    const P = E.proj, bindL = (P.skBind || {})[E.curLayer().id];
    c.save(); c.lineJoin = 'round';
    if (sk) {
      // traits attachés (mode Attacher) : surlignés de la couleur de leur os
      if (SK.mode === 'bind') {
        const fr = E.curFrame(), V = PA.Vec && PA.Vec.getSync(fr.id, E.curLayer().id);
        if (V) for (const it of V.s) {
          const bn = it.bn || bindL; if (!bn || it.im) continue; const i = sk.b.findIndex(b => b.id === bn); if (i < 0) continue;
          c.strokeStyle = COL[i % COL.length]; c.globalAlpha = 0.85; c.lineWidth = 3; c.beginPath();
          for (let j = 0; j < it.p.length; j += 5) { const s = E.toScr(it.p[j], it.p[j + 1]); j ? c.lineTo(s.x, s.y) : c.moveTo(s.x, s.y); } c.stroke(); c.globalAlpha = 1;
        }
      }
      sk.b.forEach((b, i) => {
        const { h, t } = scrB(b), dx = t.x - h.x, dy = t.y - h.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, w = Math.min(11, Math.max(4, L * 0.13));
        const m = { x: h.x + dx * 0.18, y: h.y + dy * 0.18 }, sel = b.id === SK.sel, col = COL[i % COL.length];
        if (inh) c.setLineDash([5, 4]);
        c.beginPath(); c.moveTo(h.x, h.y); c.lineTo(m.x - uy * w, m.y + ux * w); c.lineTo(t.x, t.y); c.lineTo(m.x + uy * w, m.y - ux * w); c.closePath();
        c.fillStyle = sel ? 'rgba(255,82,119,.45)' : 'rgba(255,255,255,.35)'; c.fill();
        c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.55)'; c.stroke(); c.lineWidth = 1.6; c.strokeStyle = sel ? '#ff5277' : col; c.stroke();
        c.setLineDash([]);
        for (const [pt, r] of [[h, 5.5], [t, 4.5]]) { c.beginPath(); c.arc(pt.x, pt.y, r, 0, 7); c.fillStyle = sel ? '#ff5277' : '#fff'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = 'rgba(0,0,0,.6)'; c.stroke(); }
        if (bindL === b.id) { c.font = '600 11px system-ui,sans-serif'; c.fillStyle = '#fff'; c.strokeStyle = 'rgba(0,0,0,.7)'; c.lineWidth = 3; const tx = '⛓ ' + E.curLayer().name; c.strokeText(tx, m.x + 8, m.y - 8); c.fillText(tx, m.x + 8, m.y - 8); }
      });
    }
    if (SK.live) {
      const a = E.toScr(SK.live.x, SK.live.y), b = E.toScr(SK.live.ex, SK.live.ey);
      c.lineWidth = 3; c.strokeStyle = '#ff5277'; c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
      c.beginPath(); c.arc(a.x, a.y, 5, 0, 7); c.fillStyle = '#fff'; c.fill();
    }
    c.restore();
  };
})(window.PA);
