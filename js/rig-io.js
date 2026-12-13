/* Pixanim – Rig 2D : poids automatiques, remplissage par zone, import SVG, analyse de la voix (synchro labiale) */
'use strict';
(function (PA) {
  const { clamp } = PA, RG = PA.RG, { mul, inv, ap } = RG.M;

  /* ======================= Poids automatiques / enveloppes / groupes vides ======================= */
  const segDist = (p, h, t) => { const dx = t[0] - h[0], dy = t[1] - h[1], l2 = dx * dx + dy * dy || 1, u = clamp(((p[0] - h[0]) * dx + (p[1] - h[1]) * dy) / l2, 0, 1); return Math.hypot(p[0] - h[0] - u * dx, p[1] - h[1] - u * dy); };
  RG.pointSets = o => {
    // renvoie des « ensembles de points » modifiables : { pts (tableau x,y), wg (objet groupe → poids) }
    if (o.kind === 'gp') { const out = []; for (const L of o.layers) for (const fr of L.frames) for (const s of fr.s) out.push({ pts: s.p, get wg() { return s.wg || (s.wg = {}); }, L, s }); return out; }
    if (o.kind === 'lat') return [{ pts: RG.latRest(o), get wg() { return o.wg; } }];
    if (o.kind === 'img' && o.mesh) return [{ pts: RG.meshRest(o), get wg() { return o.wg; } }];
    return [];
  };
  RG.autoWeights = (P, o, arm, mode = 'auto', opt = {}) => {
    const bones = arm.bones.filter(b => b.deform !== false && (!opt.only || opt.only.includes(b.name))); if (!bones.length) return 0;
    for (const b of bones) if (!o.groups.includes(b.name)) o.groups.push(b.name);
    if (mode === 'empty') return 0;
    const EV = RG.evaluate(P, P.frame, { rest: new Set([arm.id, o.id]) }), A = EV.arms.get(arm.id), K = mul(A.Wi, RG.worldOf(o, EV));
    let count = 0;
    if (mode === 'layer') {
      /* pièces détachées (SVG découpé) : chaque calque suit à 100 % l'os du même nom, sinon l'os le plus proche du centre de la pièce */
      const byName = new Map(bones.map(b => [b.name.trim().toLowerCase(), b])), sets = new Map();
      for (const set of RG.pointSets(o)) { if (!set.L || (opt.layerOk && !opt.layerOk(set.L))) continue; if (!sets.has(set.L)) sets.set(set.L, []); sets.get(set.L).push(set); }
      opt.report = [];
      for (const [L, list] of sets) {
        let b = byName.get(L.name.trim().toLowerCase()), how = 'nom';
        if (!b) {
          let sx = 0, sy = 0, n = 0;
          for (const set of list) for (let i = 0; i < set.pts.length; i += 2) { const p = ap(K, set.pts[i], set.pts[i + 1]); sx += p[0]; sy += p[1]; n++; }
          if (n) { const c = [sx / n, sy / n]; let bd = Infinity; for (const x of bones) { const d = segDist(c, x.head, x.tail); if (d < bd) { bd = d; b = x; } } }
          how = 'proximité';
        }
        if (!b) continue;
        for (const set of list) { const wg = set.wg; for (const g of Object.keys(wg)) delete wg[g]; wg[b.name] = new Array(set.pts.length >> 1).fill(1); count += set.pts.length >> 1; }
        opt.report.push([L.name, b.name, how]);
      }
      return count;
    }
    for (const set of RG.pointSets(o)) {
      if (opt.layerOk && set.L && !opt.layerOk(set.L)) continue;
      const n = set.pts.length >> 1, wg = set.wg, arr = bones.map(() => new Array(n).fill(0));
      for (let i = 0; i < n; i++) {
        const p = ap(K, set.pts[2 * i], set.pts[2 * i + 1]); let sum = 0; const w = [];
        bones.forEach((b, k) => {
          const d = segDist(p, b.head, b.tail), len = Math.hypot(b.tail[0] - b.head[0], b.tail[1] - b.head[1]);
          let v; if (mode === 'env') { const rad = b.env || len * 0.18, fall = len * 0.35; v = d <= rad ? 1 : d >= rad + fall ? 0 : 1 - (d - rad) / fall; }
          else v = 1 / Math.pow(Math.max(d, 1) / 10 + 1, 5);
          w.push(v); sum += v;
        });
        if (sum <= 0) continue;
        const mx = Math.max(...w);
        bones.forEach((b, k) => { const v = w[k] / sum; arr[k][i] = w[k] < mx * 0.04 ? 0 : v; });
        const s2 = arr.reduce((s, a) => s + a[i], 0) || 1; arr.forEach(a => (a[i] = Math.round(a[i] / s2 * 1000) / 1000)); count++;
      }
      bones.forEach((b, k) => { if (arr[k].some(v => v > 0)) wg[b.name] = arr[k]; else delete wg[b.name]; });
    }
    return count;
  };
  /* Opérations sur les poids d'un groupe (comme le menu Poids de Blender) */
  RG.weightOp = (o, op, g, opt = {}) => {
    const sets = RG.pointSets(o).filter(s => !opt.layerOk || !s.L || opt.layerOk(s.L)), deform = new Set(opt.deform || o.groups);
    for (const s of sets) {
      const wg = s.wg, n = s.pts.length >> 1;
      if (op === 'normAll') { for (let i = 0; i < n; i++) { let sum = 0; for (const k in wg) if (deform.has(k)) sum += wg[k][i] || 0; if (sum > 0) for (const k in wg) if (deform.has(k)) wg[k][i] = Math.round((wg[k][i] || 0) / sum * 1000) / 1000; } continue; }
      if (op === 'clean') { for (const k in wg) { wg[k] = wg[k].map(v => v < (opt.eps ?? 0.01) ? 0 : v); if (!wg[k].some(v => v)) delete wg[k]; } continue; }
      if (!g) continue;
      const a = wg[g] || new Array(n).fill(0);
      if (op === 'invert') for (let i = 0; i < n; i++) a[i] = Math.round((1 - (a[i] || 0)) * 1000) / 1000;
      else if (op === 'smooth') { const b = a.slice(); for (let it = 0; it < 2; it++) for (let i = 0; i < n; i++) { const l = b[Math.max(0, i - 1)] || 0, r = b[Math.min(n - 1, i + 1)] || 0; a[i] = (l + 2 * (b[i] || 0) + r) / 4; } }
      else if (op === 'normalize') { const m = Math.max(...a.map(v => v || 0)); if (m > 0) for (let i = 0; i < n; i++) a[i] = (a[i] || 0) / m; }
      if (a.some(v => v > 0)) wg[g] = a; else delete wg[g];
    }
    if (op === 'normalize' && g) { let m = 0; for (const s of sets) for (const v of s.wg[g] || []) m = Math.max(m, v); if (m > 0) for (const s of sets) if (s.wg[g]) s.wg[g] = s.wg[g].map(v => v / m); }
  };
  /* Miroir des poids : chaque point prend le poids du groupe opposé au point symétrique (axe X de l'objet) */
  RG.mirrorWeights = (o, g) => {
    const og = RG.flipName(g), all = []; for (const s of RG.pointSets(o)) { const n = s.pts.length >> 1; for (let i = 0; i < n; i++) all.push([s, i]); }
    const src = all.map(([s, i]) => [s.pts[2 * i], s.pts[2 * i + 1], (s.wg[og] || [])[i] || 0]);
    for (const [s, i] of all) {
      const x = -s.pts[2 * i], y = s.pts[2 * i + 1]; let best = Infinity, w = 0;
      for (const q of src) { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < best) { best = d; w = q[2]; } }
      const a = s.wg[g] || (s.wg[g] = new Array(s.pts.length >> 1).fill(0)); a[i] = best < 400 ? w : 0;
    }
    if (!o.groups.includes(g)) o.groups.push(g);
  };

  /* ======================= Remplissage d'une zone fermée (comme l'outil Remplir) ======================= */
  RG.bucketFill = (P, o, layers, sx, sy, opt = {}) => {
    const EV = RG.evaluate(P, P.frame, { rest: new Set([o.id]) }), W = RG.worldOf(o, EV);
    const sc = Math.min(2, 2400 / Math.max(P.w, P.h)), mg = 0.15, W0 = Math.ceil(P.w * (1 + 2 * mg) * sc), H0 = Math.ceil(P.h * (1 + 2 * mg) * sc);
    const cv = PA.makeCanvas(W0, H0), c = cv.getContext('2d', { willReadFrequently: true });
    const V = [sc, 0, 0, sc, P.w * mg * sc, P.h * mg * sc], M = mul(V, W);
    c.setTransform(...M); c.lineCap = 'round'; c.lineJoin = 'round';
    const ev = EV.gp.get(o.id) || [];
    o.layers.forEach((L, i) => {
      if (!layers.includes(L) || !ev[i]) return;
      for (const s of ev[i].s) { const mat = o.mats[s.m]; if (!mat || s.nl || !mat.so) continue; c.strokeStyle = '#000'; c.lineWidth = Math.max(s.w * Math.max(...s.pr), 1.2 / sc); c.beginPath(); c.moveTo(s.p[0], s.p[1]); for (let k = 2; k < s.p.length; k += 2) c.lineTo(s.p[k], s.p[k + 1]); if (s.c) c.closePath(); c.stroke(); }
    });
    const data = c.getImageData(0, 0, W0, H0).data, wall = new Uint8Array(W0 * H0);
    for (let i = 0; i < W0 * H0; i++) wall[i] = data[i * 4 + 3] > 40 ? 1 : 0;
    const s0 = ap(V, sx, sy), x0 = Math.round(s0[0]), y0 = Math.round(s0[1]);
    if (x0 < 0 || y0 < 0 || x0 >= W0 || y0 >= H0 || wall[y0 * W0 + x0]) return { err: 'Touchez l\'intérieur d\'une zone fermée.' };
    const reg = new Uint8Array(W0 * H0), st = [x0, y0]; let leak = false, cnt = 0;
    while (st.length) {
      const y = st.pop(), x = st.pop(); let l = x; while (l > 0 && !wall[y * W0 + l - 1] && !reg[y * W0 + l - 1]) l--;
      let r = x; while (r < W0 - 1 && !wall[y * W0 + r + 1] && !reg[y * W0 + r + 1]) r++;
      if (l === 0 || r === W0 - 1 || y === 0 || y === H0 - 1) { leak = true; break; }
      for (let i = l; i <= r; i++) {
        reg[y * W0 + i] = 1; cnt++;
        if (!wall[(y - 1) * W0 + i] && !reg[(y - 1) * W0 + i]) st.push(i, y - 1);
        if (!wall[(y + 1) * W0 + i] && !reg[(y + 1) * W0 + i]) st.push(i, y + 1);
      }
      if (cnt > W0 * H0 * 0.8) { leak = true; break; }
    }
    if (leak) return { err: 'La zone n\'est pas fermée : fermez le contour puis réessayez.' };
    // dilatation (le remplissage passe sous le trait)
    const dil = Math.max(1, Math.round((opt.dilate ?? 2) * sc)), r2 = new Uint8Array(reg);
    for (let it = 0; it < dil; it++) { const src = r2.slice(); for (let y = 1; y < H0 - 1; y++) for (let x = 1; x < W0 - 1; x++) { const i = y * W0 + x; if (!src[i] && (src[i - 1] || src[i + 1] || src[i - W0] || src[i + W0])) r2[i] = 1; } }
    // contour extérieur (suivi de Moore)
    let start = -1; for (let i = 0; i < r2.length; i++) if (r2[i]) { start = i; break; }
    if (start < 0) return { err: 'Zone vide' };
    const on = (x, y) => x >= 0 && y >= 0 && x < W0 && y < H0 && r2[y * W0 + x];
    const N8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    let cx = start % W0, cy = (start / W0) | 0, dir = 6; const pts = [cx, cy], sxp = cx, syp = cy;
    for (let guard = 0; guard < 400000; guard++) {
      let found = false;
      for (let k = 0; k < 8; k++) { const d = (dir + 6 + k) % 8, nx = cx + N8[d][0], ny = cy + N8[d][1]; if (on(nx, ny)) { cx = nx; cy = ny; dir = d; found = true; break; } }
      if (!found || (cx === sxp && cy === syp)) break; pts.push(cx, cy);
    }
    const simp = RG.rdp(pts, 0.9); if (simp.length < 6) return { err: 'Zone trop petite' };
    const Mi = inv(M), out = []; for (let i = 0; i < simp.length; i += 2) { const q = ap(Mi, simp[i] + 0.5, simp[i + 1] + 0.5); out.push(Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100); }
    return { pts: out };
  };
  /* Simplification de Ramer-Douglas-Peucker sur un tableau x,y */
  RG.rdp = (p, eps) => {
    const n = p.length >> 1; if (n < 3) return p.slice(); const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let md = 0, mi = -1; const ax = p[2 * a], ay = p[2 * a + 1], bx = p[2 * b], by = p[2 * b + 1], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((p[2 * i] - ax) * dy - (p[2 * i + 1] - ay) * dx) / l; if (d > md) { md = d; mi = i; } }
      if (md > eps && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(p[2 * i], p[2 * i + 1]); return o;
  };

  /* ======================= Import SVG : groupes → calques, couleurs → matériaux ======================= */
  const toHex = c => { if (!c || c === 'none' || c.startsWith('url')) return null; const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(',').map(x => parseFloat(x)); if (v.length > 3 && v[3] === 0) return null; return PA.rgbToHex(v[0], v[1], v[2]); };
  RG.importSVG = (text, P, name = 'SVG') => {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), root0 = doc.documentElement;
    if (!root0 || root0.nodeName.toLowerCase() !== 'svg') throw new Error('Fichier SVG illisible');
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:800px;opacity:0;pointer-events:none';
    const svg = document.importNode(root0, true);
    // la feuille de style des icônes (svg{fill:none;stroke:currentColor…}) ne doit pas s'appliquer au fichier importé : valeurs SVG par défaut, sauf attributs du fichier
    svg.setAttribute('style', ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-opacity', 'fill-opacity'].map(k => `${k}:${svg.getAttribute(k) || 'initial'}`).join(';') + ';' + (svg.getAttribute('style') || ''));
    host.appendChild(svg); document.body.appendChild(host);
    try {
      const NS = 'http://www.w3.org/2000/svg', tmp = document.createElementNS(NS, 'path'); svg.appendChild(tmp);
      const o = RG.gp(name), mats = [], matIdx = (sc, fc, so, fo) => { const k = [sc, fc, so, fo].join(); let i = mats.findIndex(m => m.k === k); if (i < 0) { mats.push({ k, m: RG.mat('Couleur ' + (mats.length + 1), sc || '#1b1b1f', fc || '#ffffff', so, fo) }); i = mats.length - 1; } return i; };
      const rootInv = (svg.getScreenCTM() || svg.getCTM()).inverse();
      const groups = [...svg.children].filter(e => e.nodeName === 'g');
      const top = groups.length ? groups : [svg]; o.layers = [];
      const raw = [];
      const subs = d => {
        const parts = d.match(/[Mm][^Mm]*/g) || [], out = []; let prefix = '';
        for (const part of parts) {
          let seg = part.trim();
          if (seg[0] === 'm' && prefix) {
            tmp.setAttribute('d', prefix); const L = tmp.getTotalLength(), pt = tmp.getPointAtLength(L);
            const m = seg.slice(1).match(/^[\s,]*([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)[\s,]*([-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?)/);
            if (m) { const rest = seg.slice(1 + m[0].length); seg = `M${pt.x + +m[1]},${pt.y + +m[2]}` + (/^[\s,]*[-+.\d]/.test(rest) ? ' l' + rest : rest); }
          }
          out.push({ d: seg, closed: /[zZ]\s*$/.test(seg) }); prefix += ' ' + part;
        }
        return out;
      };
      const shapeD = e => {
        const n = e.nodeName.toLowerCase(), g = a => parseFloat(e.getAttribute(a) || 0);
        if (n === 'path') return e.getAttribute('d') || '';
        if (n === 'rect') { const x = g('x'), y = g('y'), w = g('width'), h = g('height'); return `M${x},${y}H${x + w}V${y + h}H${x}Z`; }
        if (n === 'circle' || n === 'ellipse') { const cx = g('cx'), cy = g('cy'), rx = n === 'circle' ? g('r') : g('rx'), ry = n === 'circle' ? g('r') : g('ry'); return `M${cx - rx},${cy}A${rx},${ry} 0 1 0 ${cx + rx},${cy}A${rx},${ry} 0 1 0 ${cx - rx},${cy}Z`; }
        if (n === 'line') return `M${g('x1')},${g('y1')}L${g('x2')},${g('y2')}`;
        if (n === 'polygon' || n === 'polyline') { const p = (e.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number); if (p.length < 4) return ''; let d = `M${p[0]},${p[1]}`; for (let i = 2; i + 1 < p.length; i += 2) d += `L${p[i]},${p[i + 1]}`; return d + (n === 'polygon' ? 'Z' : ''); }
        return '';
      };
      top.forEach((g, gi) => {
        const L = RG.layer(g === svg ? 'SVG' : (g.getAttribute('inkscape:label') || g.getAttribute('id') || 'Calque ' + (gi + 1)));
        const list = g.querySelectorAll('path,rect,circle,ellipse,line,polygon,polyline');
        for (const e of list) {
          if (e === tmp) continue; // chemin de mesure interne : ne pas l'importer (sinon doublon noir quand le SVG n'a pas de groupe)
          const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const d = shapeD(e); if (!d) continue;
          const fc = toHex(cs.fill), scol = toHex(cs.stroke), fo = !!fc && parseFloat(cs.fillOpacity || 1) > 0, so = !!scol && parseFloat(cs.strokeWidth || 1) > 0;
          if (!fo && !so) continue;
          const sm = (e.getScreenCTM ? rootInv.multiply(e.getScreenCTM()) : null);
          const sw = parseFloat(cs.strokeWidth) || 1, scale = sm ? Math.sqrt(Math.abs(sm.a * sm.d - sm.b * sm.c)) : 1;
          for (const sp of subs(d)) {
            tmp.setAttribute('d', sp.d); const len = tmp.getTotalLength(); if (!(len > 0)) continue;
            const n = clamp(Math.ceil(len / 4), 2, 400), pts = [];
            for (let i = 0; i <= n; i++) { if (sp.closed && i === n) break; let q = tmp.getPointAtLength(len * i / n); if (sm) q = q.matrixTransform(sm); pts.push(q.x, q.y); }
            raw.push({ L, pts, w: sw * scale, m: matIdx(scol, fc, so, fo), c: sp.closed || (fo && !so), nl: !so });
          }
        }
        o.layers.push(L);
      });
      if (!raw.length) throw new Error('Aucune forme trouvée dans ce SVG');
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const r of raw) for (let i = 0; i < r.pts.length; i += 2) { x0 = Math.min(x0, r.pts[i]); x1 = Math.max(x1, r.pts[i]); y0 = Math.min(y0, r.pts[i + 1]); y1 = Math.max(y1, r.pts[i + 1]); }
      const k = Math.min(P.w * 0.8 / (x1 - x0 || 1), P.h * 0.8 / (y1 - y0 || 1)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      for (const r of raw) { const p = r.pts.map((v, i) => Math.round((i % 2 ? (v - cy) : (v - cx)) * k * 100) / 100); const s = RG.stroke(p, Math.max(0.5, r.w * k), r.m, r.c); s.nl = r.nl; r.L.frames[0].s.push(s); }
      o.layers = o.layers.filter(L => L.frames[0].s.length);
      o.mats = mats.map(m => m.m); o.t.x = P.w / 2; o.t.y = P.h / 2; o.al = Math.max(0, o.layers.length - 1);
      return o;
    } finally { host.remove(); }
  };

  /* ======================= Synchronisation labiale ======================= */
  /* Formes de bouche (convention Rhubarb) : A fermée (M B P), B entrouverte dents serrées (K S T, i), C ouverte (é è),
     D grande ouverte (a), E arrondie (o), F lèvres en avant (ou, w), G dents sur la lèvre (F V), H langue levée (L), X repos. */
  RG.VISEMES = { A: 'A · fermée (m, b, p)', B: 'B · dents serrées (s, t, k, i)', C: 'C · ouverte (é, è)', D: 'D · grande ouverte (a)', E: 'E · arrondie (o)', F: 'F · en avant (ou, w)', G: 'G · lèvre mordue (f, v)', H: 'H · langue levée (l)', X: 'X · repos' };
  RG.VORDER = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'X'];
  const DIG = [['eau', 'E'], ['oin', 'FC'], ['ain', 'C'], ['ein', 'C'], ['aim', 'C'], ['au', 'E'], ['ou', 'F'], ['où', 'F'], ['oi', 'FD'], ['on', 'E'], ['om', 'E'], ['an', 'D'], ['am', 'D'], ['en', 'D'], ['em', 'D'], ['in', 'C'], ['im', 'C'], ['un', 'C'], ['ai', 'C'], ['ei', 'C'], ['eu', 'E'], ['œu', 'E'], ['ch', 'B'], ['ph', 'G'], ['gn', 'B'], ['qu', 'B'], ['ll', 'H'], ['th', 'B']];
  const ONE = { a: 'D', à: 'D', â: 'D', e: 'C', é: 'C', è: 'C', ê: 'C', ë: 'C', i: 'B', î: 'B', ï: 'B', y: 'B', o: 'E', ô: 'E', u: 'F', û: 'F', ü: 'F', b: 'A', m: 'A', p: 'A', f: 'G', v: 'G', l: 'H', w: 'F', h: '' };
  RG.textVisemes = text => {
    const out = [];
    for (let w of (text || '').toLowerCase().split(/[^a-zàâäéèêëîïôöùûüçœ']+/)) {
      if (!w) continue; w = w.replace(/'/g, '');
      if (w.length > 2) w = w.replace(/(e|es|ent)$/, m => (m === 'ent' && w.length > 4 ? '' : m === 'e' || m === 'es' ? '' : m)).replace(/[stdxzp]$/, '');
      let i = 0; while (i < w.length) {
        const d = DIG.find(([g]) => w.startsWith(g, i)); if (d) { for (const v of d[1]) out.push({ v, w: 1 }); i += d[0].length; continue; }
        const ch = w[i++]; const v = ONE[ch]; if (v === '') continue;
        const vow = 'aàâeéèêëiîïyoôuûü'.includes(ch); out.push({ v: v || 'B', w: vow ? 1 : v === 'A' ? 0.5 : 0.55 });
      }
      out.push({ v: '|', w: 0 });
    }
    return out;
  };
  function fft(re, im) {
    const n = re.length; for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a); for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) { const ur = re[i + j], ui = im[i + j], xr = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci, xi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr; re[i + j] = ur + xr; im[i + j] = ui + xi; re[i + j + len / 2] = ur - xr; im[i + j + len / 2] = ui - xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
  }
  const pct = (a, q) => { const s = Array.from(a).sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))] || 0; };
  RG.lipsync = (buf, o = {}) => {
    const sr = buf.sampleRate, n = buf.length, ch = buf.numberOfChannels, mono = new Float32Array(n);
    for (let c = 0; c < ch; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / ch; }
    const hop = Math.round(sr * 0.01), N = 1024, F = Math.max(0, Math.floor((n - N) / hop) + 1), rms = new Float32Array(F), lo = new Float32Array(F), mid = new Float32Array(F), hi = new Float32Array(F);
    const re = new Float32Array(N), im = new Float32Array(N), bin = sr / N, b1 = Math.round(900 / bin), b2 = Math.round(2500 / bin), b3 = Math.min(N / 2, Math.round(8000 / bin)), b0 = Math.max(1, Math.round(80 / bin));
    for (let f = 0; f < F; f++) {
      let s = 0; const o0 = f * hop;
      for (let i = 0; i < N; i++) { const v = mono[o0 + i] || 0; s += v * v; re[i] = v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1))); im[i] = 0; }
      rms[f] = Math.sqrt(s / N); fft(re, im);
      let a = 0, b = 0, c = 0; for (let k = b0; k < b3; k++) { const p = re[k] * re[k] + im[k] * im[k]; if (k < b1) a += p; else if (k < b2) b += p; else c += p; }
      lo[f] = a; mid[f] = b; hi[f] = c;
    }
    const floor = pct(rms, 0.1), peak = pct(rms, 0.97) || 1e-6, thr = floor + (peak - floor) * (o.sens ?? 0.12);
    const voiced = new Uint8Array(F); for (let f = 0; f < F; f++) voiced[f] = rms[f] > thr ? 1 : 0;
    const fill = (val, maxLen) => { let f = 0; while (f < F) { if (voiced[f] === val) { let g = f; while (g < F && voiced[g] === val) g++; if (g - f < maxLen && f > 0 && g < F) for (let k = f; k < g; k++) voiced[k] = 1 - val; f = g; } else f++; } };
    fill(0, 9); fill(1, 6);
    const segs = []; for (let f = 0; f < F;) { if (voiced[f]) { let g = f; while (g < F && voiced[g]) g++; segs.push([f, g]); f = g; } else f++; }
    const lab = new Array(F).fill('X');
    const units = o.text ? RG.textVisemes(o.text).filter(u => u.v !== '|') : null;
    if (units && units.length && segs.length) {
      const vf = []; for (const [a, b] of segs) for (let k = a; k < b; k++) vf.push(k);
      const wt = units.reduce((s, u) => s + u.w, 0) || 1; let pos = 0;
      for (const u of units) { const e = pos + u.w / wt * vf.length; for (let k = Math.round(pos); k < Math.round(e) && k < vf.length; k++) lab[vf[k]] = u.v; pos = e; }
    } else {
      for (const [a, b] of segs) {
        let pk = 0; for (let f = a; f < b; f++) pk = Math.max(pk, rms[f]);
        for (let f = a; f < b; f++) {
          const e = clamp((rms[f] - thr) / ((pk - thr) || 1e-6), 0, 1), tot = lo[f] + mid[f] + hi[f] || 1e-9, h = hi[f] / tot, l = lo[f] / tot;
          let v; if (h > 0.55 && e < 0.35) v = e < 0.12 ? 'G' : 'B'; else if (l > 0.82 && e > 0.3) v = e > 0.65 ? 'E' : 'F';
          else v = e < 0.1 ? 'A' : e < 0.32 ? 'B' : e < 0.62 ? 'C' : 'D';
          lab[f] = v;
        }
        for (let f = a + 1; f < b - 1; f++) if (rms[f] < rms[f - 1] * 0.55 && rms[f] < rms[f + 1] * 0.55) lab[f] = 'A';
      }
    }
    const fps = o.fps || 24, step = 1 / fps, cues = []; let last = null;
    for (let f = 0; f < F; f++) { const t = f * 0.01; if (lab[f] !== last) { cues.push({ t: Math.round(t * 1000) / 1000, s: lab[f] }); last = lab[f]; } }
    const out = []; for (let i = 0; i < cues.length; i++) { const c = cues[i], nx = cues[i + 1], d = nx ? nx.t - c.t : 1; if (d < step * 0.9 && out.length && c.s !== 'X') continue; if (out.length && out[out.length - 1].s === c.s) continue; out.push(c); }
    if (!out.length || out[0].t > 0) out.unshift({ t: 0, s: 'X' });
    return { cues: out, dur: n / sr, segs: segs.length };
  };
})(window.PA);
