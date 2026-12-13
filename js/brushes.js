/* Pixanim – moteur de pinceaux (tampons interpolés) */
'use strict';
(function (PA) {
  const TAU = Math.PI * 2;
  // Générateur pseudo-aléatoire déterministe par trait (aperçus stables)
  // son état (f.s) se lit et se remet : un trait retouché reprend le même hasard après la partie modifiée
  function rng(seed) { const f = () => ((f.s = (f.s * 1664525 + 1013904223) >>> 0) / 4294967296); f.s = seed >>> 0 || 1; return f; }
  const VIVID = ['#FF4D6D', '#FFD23F', '#3BCEAC', '#4D96FF', '#B15EFF', '#FF8C42', '#7CFC00', '#FF66C4'];

  function dot(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(r, 0.35), 0, TAU); ctx.fill(); }

  /* Chaque pinceau : size [min,max,défaut], opacité par défaut, espacement (fraction de la taille ou px fixes),
     pressure : la pression/vitesse module la taille, stamp(ctx,x,y,r,st) dessine un tampon. */
  const B = [
    { id: 'pen', name: 'Stylo', size: [1, 80, 6], op: 1, sp: 0.08, pressure: true,
      stamp(c, x, y, r) { dot(c, x, y, r); } },
    { id: 'pencil', rnd: true, name: 'Crayon à papier', size: [1, 24, 3], op: 0.9, sp: 0.2, pressure: true,
      stamp(c, x, y, r, st) {
        c.globalAlpha = 0.35; dot(c, x, y, r * 0.75); c.globalAlpha = 0.7;
        const n = Math.ceil(r * r * 1.6) + 2;
        for (let i = 0; i < n; i++) { const a = st.rand() * TAU, d = Math.sqrt(st.rand()) * r; c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 1, 1); }
        c.globalAlpha = 1;
      } },
    { id: 'brush', name: 'Pinceau', size: [2, 120, 14], op: 1, sp: 0.06, pressure: true, taper: true, velo: true,
      stamp(c, x, y, r) { dot(c, x, y, r); } },
    { id: 'ink', name: 'Encre', size: [1, 60, 8], op: 1, sp: 0.05, pressure: true, taper: true, velo: true, strong: true,
      stamp(c, x, y, r) { dot(c, x, y, r); } },
    { id: 'marker', name: 'Feutre', size: [2, 80, 12], op: 0.85, sp: 0.06, pressure: false,
      stamp(c, x, y, r) { dot(c, x, y, r); } },
    { id: 'highlighter', name: 'Surligneur', size: [6, 100, 26], op: 0.45, sp: 0.05, pressure: false,
      stamp(c, x, y, r) { c.save(); c.translate(x, y); c.rotate(-0.5); c.fillRect(-r * 0.28, -r, r * 0.56, r * 2); c.restore(); } },
    { id: 'calligraphy', name: 'Calligraphie', size: [2, 80, 16], op: 1, sp: 0.04, pressure: true,
      stamp(c, x, y, r, st) { c.save(); c.translate(x, y); c.rotate(st.mirrored ? Math.PI / 4 : -Math.PI / 4); c.beginPath(); c.ellipse(0, 0, r, Math.max(r * 0.16, 0.8), 0, 0, TAU); c.fill(); c.restore(); } },
    { id: 'pixel', name: 'Pixel', size: [1, 64, 4], op: 1, sp: 0, fixed: 1, pressure: false, pixel: true,
      stamp(c, x, y, r) { const s = Math.max(1, Math.round(r * 2)); c.fillRect(Math.floor(x - s / 2), Math.floor(y - s / 2), s, s); } },
    { id: 'airbrush', name: 'Aérographe', size: [8, 300, 60], op: 0.8, sp: 0.12, pressure: true,
      stamp(c, x, y, r, st) {
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${st.rgb.r},${st.rgb.g},${st.rgb.b},0.16)`); g.addColorStop(1, `rgba(${st.rgb.r},${st.rgb.g},${st.rgb.b},0)`);
        const f = c.fillStyle; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.fillStyle = f;
      } },
    { id: 'spray', rnd: true, name: 'Bombe', size: [6, 200, 40], op: 1, sp: 0.15, pressure: true,
      stamp(c, x, y, r, st) { const n = Math.ceil(r * 0.7) + 3; for (let i = 0; i < n; i++) { const a = st.rand() * TAU, d = Math.sqrt(st.rand()) * r; const s = st.rand() < 0.2 ? 2 : 1.2; c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, s, s); } } },
    { id: 'stipple', rnd: true, name: 'Pointillé', size: [6, 160, 30], op: 1, sp: 0.5, pressure: false,
      stamp(c, x, y, r, st) { const n = 4 + Math.ceil(r / 8); for (let i = 0; i < n; i++) { const a = st.rand() * TAU, d = Math.sqrt(st.rand()) * r; dot(c, x + Math.cos(a) * d, y + Math.sin(a) * d, 0.8 + st.rand() * Math.max(1, r / 14)); } } },
    { id: 'chalk', rnd: true, name: 'Craie', size: [4, 120, 22], op: 0.95, sp: 0.18, pressure: true,
      stamp(c, x, y, r, st) {
        const n = Math.ceil(r * r * 0.55) + 4;
        for (let i = 0; i < n; i++) { const a = st.rand() * TAU, d = Math.pow(st.rand(), 0.7) * r; c.globalAlpha = 0.25 + st.rand() * 0.6; c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.4, 1.4); }
        c.globalAlpha = 1;
      } },
    { id: 'rainbow', name: 'Arc-en-ciel', size: [2, 120, 18], op: 1, sp: 0.06, pressure: true, ownColor: true,
      stamp(c, x, y, r, st) { c.fillStyle = `hsl(${(st.dist * 0.6) % 360},95%,58%)`; dot(c, x, y, r); } },
    { id: 'neon', name: 'Néon 3D', size: [4, 120, 20], op: 1, sp: 0.06, pressure: false, ownColor: true,
      stamp(c, x, y, r, st) {
        const { r: R, g: G, b: Bc } = st.rgb;
        const g = c.createRadialGradient(x - r * 0.25, y - r * 0.3, r * 0.05, x, y, r);
        g.addColorStop(0, '#fff'); g.addColorStop(0.35, `rgb(${R},${G},${Bc})`); g.addColorStop(1, `rgb(${R * 0.45 | 0},${G * 0.45 | 0},${Bc * 0.45 | 0})`);
        c.fillStyle = g; dot(c, x, y, r);
      } },
    { id: 'candy', name: 'Sucre d\'orge', size: [6, 120, 24], op: 1, sp: 0.05, pressure: false, ownColor: true,
      stamp(c, x, y, r, st) { c.fillStyle = Math.floor(st.dist / Math.max(4, r * 0.9)) % 2 ? '#ffffff' : st.color; dot(c, x, y, r); } },
    { id: 'dots', name: 'Points', size: [2, 80, 12], op: 1, sp: 2.4, pressure: false,
      stamp(c, x, y, r) { dot(c, x, y, r); } },
    { id: 'squares', name: 'Carrés', size: [2, 80, 12], op: 1, sp: 2.4, pressure: false,
      stamp(c, x, y, r, st) { c.save(); c.translate(x, y); c.rotate(st.angle); c.fillRect(-r, -r, r * 2, r * 2); c.restore(); } },
    { id: 'sprinkles', rnd: true, name: 'Confettis', size: [6, 120, 30], op: 1, sp: 0.35, pressure: false, ownColor: true,
      stamp(c, x, y, r, st) {
        c.lineCap = 'round'; c.lineWidth = Math.max(1.5, r * 0.16);
        for (let i = 0; i < 2; i++) {
          const a = st.rand() * TAU, d = st.rand() * r, ang = st.rand() * TAU, l = r * 0.35;
          const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
          c.strokeStyle = VIVID[(st.rand() * VIVID.length) | 0];
          c.beginPath(); c.moveTo(px - Math.cos(ang) * l / 2, py - Math.sin(ang) * l / 2); c.lineTo(px + Math.cos(ang) * l / 2, py + Math.sin(ang) * l / 2); c.stroke();
        }
      } },
    { id: 'leaves', rnd: true, name: 'Feuillage', size: [6, 120, 30], op: 1, sp: 0.45, pressure: false,
      stamp(c, x, y, r, st) {
        const a = st.rand() * TAU, d = st.rand() * r * 0.8, s = r * (0.35 + st.rand() * 0.35);
        c.save(); c.translate(x + Math.cos(a) * d, y + Math.sin(a) * d); c.rotate(st.rand() * TAU);
        c.globalAlpha = 0.7 + st.rand() * 0.3;
        c.beginPath(); c.moveTo(-s, 0); c.quadraticCurveTo(0, -s * 0.7, s, 0); c.quadraticCurveTo(0, s * 0.7, -s, 0); c.fill();
        c.restore();
      } },
    { id: 'hair', name: 'Poils', size: [4, 80, 18], op: 1, sp: 0, fixed: 1.2, pressure: false,
      stamp(c, x, y, r, st) {
        const nx = -Math.sin(st.angle), ny = Math.cos(st.angle);
        for (let i = 0; i < st.bristles.length; i++) { const o = st.bristles[i] * r; dot(c, x + nx * o, y + ny * o, Math.max(0.5, r * 0.045)); }
      } },
    { id: 'fur', rnd: true, name: 'Fourrure', size: [6, 100, 24], op: 1, sp: 0.25, pressure: false,
      stamp(c, x, y, r, st) {
        c.lineCap = 'round'; c.lineWidth = Math.max(1, r * 0.07);
        for (let i = 0; i < 3; i++) {
          const ang = st.angle + Math.PI / 2 + (st.rand() - 0.5) * 0.9, l = r * (0.4 + st.rand() * 0.8);
          const ox = (st.rand() - 0.5) * r * 0.5, oy = (st.rand() - 0.5) * r * 0.5;
          c.beginPath(); c.moveTo(x + ox, y + oy); c.lineTo(x + ox + Math.cos(ang) * l, y + oy + Math.sin(ang) * l); c.strokeStyle = st.color; c.stroke();
        }
      } },
    { id: 'grunge', rnd: true, name: 'Grunge', size: [6, 160, 34], op: 0.9, sp: 0.3, pressure: false,
      stamp(c, x, y, r, st) {
        c.globalAlpha = 0.35 + st.rand() * 0.5; c.beginPath();
        const n = 7; for (let i = 0; i < n; i++) { const a = i / n * TAU, d = r * (0.4 + st.rand() * 0.6); const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d; i ? c.lineTo(px, py) : c.moveTo(px, py); }
        c.closePath(); c.fill(); c.globalAlpha = 1;
      } }
  ];
  const ERASERS = [
    { id: 'e-hard', name: 'Gomme dure', size: [2, 200, 24], op: 1, sp: 0.06, pressure: true, stamp(c, x, y, r) { dot(c, x, y, r); } },
    { id: 'e-soft', name: 'Gomme douce', size: [8, 300, 60], op: 1, sp: 0.1, pressure: true, stamp: B.find(b => b.id === 'airbrush').stamp },
    { id: 'e-pixel', name: 'Gomme pixel', size: [1, 64, 6], op: 1, sp: 0, fixed: 1, pressure: false, pixel: true, stamp: B.find(b => b.id === 'pixel').stamp }
  ];
  const byId = {}; [...B, ...ERASERS].forEach(b => (byId[b.id] = b));
  // contexte muet : fait avancer le hasard des tampons hors de la zone redessinée sans rien dessiner
  const noop = () => { }, NULLC = { beginPath: noop, arc: noop, fill: noop, fillRect: noop, save: noop, restore: noop, translate: noop, rotate: noop, ellipse: noop, moveTo: noop, lineTo: noop, stroke: noop, quadraticCurveTo: noop, closePath: noop, createRadialGradient: () => ({ addColorStop: noop }) };

  /* ---------- Trait ---------- */
  class Stroke {
    /* o: { brush, ctx, color, size, opacity, stabilizer(0..1), simPressure, mirror(fn(x,y)->{x,y}|null), snap(fn(x,y)->{x,y}|null), seed } */
    constructor(o) {
      Object.assign(this, o);
      this.rgb = PA.hexToRgb(o.color);
      this.seed = o.seed || ((Math.random() * 1e9) | 0) || 1;
      this.rand = rng(this.seed);
      this.rec = o.record ? [] : null; // chemin réel (après lissage et aimant) : x, y, pression, vitesse, épaisseur
      this.dist = 0; this.left = 0; this.last = null; this.sm = null; this.box = null; this.vp = 1;
      const nb = 7; this.bristles = Array.from({ length: nb }, (_, i) => (i / (nb - 1) - 0.5) * 1.8 + (this.rand() - 0.5) * 0.15);
      this.st = { color: o.color, rgb: this.rgb, dist: 0, angle: 0, rand: this.rand, bristles: this.bristles, mirrored: false };
      const c = this.ctx; c.fillStyle = o.color; c.strokeStyle = o.color; c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      c.imageSmoothingEnabled = !this.brush.pixel;
    }
    radius(p) {
      const b = this.brush; let r = this.size / 2;
      if (b.pressure) {
        let pr = p;
        if (b.velo) pr = pr * this.vp;
        r *= b.strong ? 0.15 + 0.85 * pr : 0.35 + 0.65 * pr;
        if (b.taper) r *= Math.min(1, 0.3 + this.dist / Math.max(12, this.size * 2.5));
      }
      return Math.max(r, 0.4);
    }
    extend(x, y, r) {
      const b = this.box, pad = r + 3;
      if (!b) this.box = { x0: x - pad, y0: y - pad, x1: x + pad, y1: y + pad };
      else { b.x0 = Math.min(b.x0, x - pad); b.y0 = Math.min(b.y0, y - pad); b.x1 = Math.max(b.x1, x + pad); b.y1 = Math.max(b.y1, y + pad); }
    }
    stampAt(x, y, p, angle, k = 1) {
      const r = Math.max(this.radius(p) * k, 0.4), c = this.ctx, b = this.brush, st = this.st;
      st.dist = this.dist; st.angle = angle; st.mirrored = !!this.mr;
      const C = this.cull;
      if (C) { const m = r * 1.6 + 2; if (x + m < C.x0 || x - m > C.x1 || y + m < C.y0 || y - m > C.y1) { if (b.rnd) b.stamp(NULLC, x, y, r, st); return; } }
      if (b.ownColor) c.fillStyle = this.color; // les autres pinceaux ne changent pas la couleur de remplissage
      b.stamp(c, x, y, r, st); if (!C) this.extend(x, y, r * 1.6);
      if (this.mirror) {
        const m = this.mirror(x, y, angle); st.mirrored = true; st.angle = m.angle;
        if (b.ownColor) c.fillStyle = this.color; b.stamp(c, m.x, m.y, r, st); this.extend(m.x, m.y, r * 1.6);
      }
    }
    begin(x, y, p, t) {
      if (this.snap) ({ x, y } = this.snap(x, y));
      this.sm = { x, y }; this.last = { x, y, p, t, k: 1 }; this.dist = 0; this.left = 0;
      if (this.rec) this.rec.push(x, y, p, this.vp, 1);
      this.stampAt(x, y, p, 0);
    }
    move(x, y, p, t, final) {
      if (!this.last) return this.begin(x, y, p, t);
      if (!final) { this.rx = x; this.ry = y; }
      // stabilisateur
      const k = final ? 1 : 1 - Math.min(0.92, this.stabilizer * 0.92);
      this.sm.x += (x - this.sm.x) * k; this.sm.y += (y - this.sm.y) * k;
      let nx = this.sm.x, ny = this.sm.y;
      if (this.snap) ({ x: nx, y: ny } = this.snap(nx, ny));
      const L = this.last, dx = nx - L.x, dy = ny - L.y, d = Math.hypot(dx, dy);
      if (d < 0.01) return;
      if (this.brush.velo || this.simPressure) {
        const dt = Math.max(1, (t || 0) - (L.t || 0)), v = d / dt;
        const target = PA.clamp(1.25 - v * 0.28, 0.3, 1);
        this.vp += (target - this.vp) * 0.25;
      }
      if (this.rec) this.rec.push(nx, ny, p, this.vp, 1);
      this.seg(nx, ny, p, 1, t);
    }
    /* tampons le long du segment depuis le dernier point (k : facteur d'épaisseur, interpolé comme la pression) */
    seg(nx, ny, p, k, t) {
      const L = this.last, dx = nx - L.x, dy = ny - L.y, d = Math.hypot(dx, dy);
      if (d < 0.01) { this.last = { x: nx, y: ny, p, t, k }; return; }
      const angle = Math.atan2(dy, dx);
      const step = this.brush.fixed || Math.max(0.5, this.size * this.brush.sp);
      let pos = step - this.left;
      while (pos <= d) {
        const f = pos / d;
        this.dist += step;
        this.stampAt(L.x + dx * f, L.y + dy * f, PA.lerp(L.p, p, f), angle, L.k + (k - L.k) * f);
        pos += step;
      }
      this.left = d - (pos - step);
      this.last = { x: nx, y: ny, p, t, k };
    }
    end() {
      if (this.last && this.sm) {
        // rattrape le retard du stabilisateur
        if (this.stabilizer > 0 && this.rx !== undefined) this.move(this.rx, this.ry, this.last.p, this.last.t, true);
      }
      return this.box;
    }
  }

  /* Aperçu d'un pinceau (courbe en S) */
  function preview(cv, brush, color = '#ffffff', size) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth || 300, h = cv.clientHeight || 44;
    cv.width = w * dpr; cv.height = h * dpr;
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
    const sz = size || Math.min(brush.size[2] * 1.2, h * 0.55);
    const s = new Stroke({ brush, ctx: c, color, size: sz, opacity: 1, stabilizer: 0, seed: 7 });
    const n = 40; let t = 0;
    for (let i = 0; i <= n; i++) {
      const f = i / n, x = 12 + f * (w - 24), y = h / 2 + Math.sin(f * Math.PI * 2) * h * 0.18;
      const p = 0.35 + 0.65 * Math.sin(f * Math.PI);
      t += 6; i ? s.move(x, y, p, t, true) : s.begin(x, y, p, t);
    }
    c.globalAlpha = 1;
  }

  /* Rejoue un trait enregistré (it.p : x, y, pression, vitesse, épaisseur par point), à l'identique du tracé d'origine.
     cull : zone à redessiner ; les tampons en dehors ne sont pas dessinés (le hasard avance quand même).
     it.sy : points de reprise [indice, reste, distance, hasard]… : après ce point, le trait reprend exactement l'espacement
     des tampons et le hasard qu'il avait avant une retouche (seule la partie retouchée change).
     onPt(i, s) : appelé après chaque point (état du trait à cet endroit). */
  function replay(ctx, it, cull, onPt) {
    const brush = byId[it.b] || byId.pen, P = it.p, n = (P.length / 5) | 0; if (!n) return;
    const s = new Stroke({ brush, ctx, color: it.e ? '#000000' : it.c, size: it.w, opacity: 1, stabilizer: 0, seed: it.sd });
    s.cull = cull || null; s.mr = !!it.mr;
    if (it.f && n > 2) { // forme pleine : l'intérieur sous le contour
      ctx.beginPath(); for (let i = 0; i < n; i++) ctx[i ? 'lineTo' : 'moveTo'](P[i * 5], P[i * 5 + 1]); ctx.closePath(); ctx.fillStyle = it.c; ctx.fill();
      if (it.f === 2) return; // remplissage seul
    }
    const sy = it.sy; let q = 0;
    const at = i => {
      if (sy && q < sy.length && sy[q] === i) { s.left = sy[q + 1]; s.dist = sy[q + 2]; s.rand.s = sy[q + 3]; q += 4; }
      if (onPt) onPt(i, s);
    };
    s.vp = P[3]; s.sm = { x: P[0], y: P[1] }; s.last = { x: P[0], y: P[1], p: P[2], t: 0, k: P[4] }; s.dist = it.d0 || 0; s.left = 0;
    s.stampAt(P[0], P[1], P[2], 0, P[4]); at(0);
    for (let i = 1; i < n; i++) { const j = i * 5; s.vp = P[j + 3]; s.seg(P[j], P[j + 1], P[j + 2], P[j + 4], 0); at(i); }
    if (it.cl && n > 2) { s.vp = P[3]; s.seg(P[0], P[1], P[2], P[4], 0); }
  }
  // état du trait après chaque point (reste avant le prochain tampon, distance, hasard), sans rien dessiner
  const NOWHERE = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
  function phases(it) {
    const n = (it.p.length / 5) | 0, ph = new Float64Array(n * 3);
    replay(NULLC, it, NOWHERE, (i, s) => { ph[i * 3] = s.left; ph[i * 3 + 1] = s.dist; ph[i * 3 + 2] = s.rand.s; });
    return ph;
  }

  PA.Brushes = { list: B, erasers: ERASERS, byId, Stroke, preview, replay, phases };
})(window.PA);
