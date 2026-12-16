/* Pixanim – Rig 2D : moteur (objets dessin, squelette, poids, treillis, contraintes, IK, actions, pilotes, modificateurs, rendu)
   Même procédé que Grease Pencil : dessins vectoriels par calques → os → groupes de sommets → modificateurs Armature/Treillis
   → contraintes (IK, Étirer vers, Action…) → actions et pilotes → rendu. Tout est calculé en 2D sur le canevas. */
'use strict';
(function (PA) {
  const { clamp, uid } = PA;
  const RG = PA.RG = {};
  const PI = Math.PI, D2R = PI / 180;

  /* ======================= Matrices 2D [a,b,c,d,e,f] (convention du canevas) ======================= */
  const I = () => [1, 0, 0, 1, 0, 0];
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const inv = m => { let d = m[0] * m[3] - m[1] * m[2]; if (Math.abs(d) < 1e-12) d = 1e-12; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
  const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const T = (x, y) => [1, 0, 0, 1, x, y];
  const Rc = a => { const c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; };
  const det = m => m[0] * m[3] - m[1] * m[2];
  const wrap = a => { a = (a + PI) % (2 * PI); if (a < 0) a += 2 * PI; return a - PI; };
  /* Objet : rotation positive = sens antihoraire à l'écran */
  const trs = (x, y, r, sx, sy) => { const c = Math.cos(-r), s = Math.sin(-r); return [c * sx, s * sx, -s * sy, c * sy, x, y]; };
  /* Os : repère X à droite d'un os vertical, Y le long de l'os (comme Blender vu de face) */
  const frame = (hx, hy, dx, dy) => [-dy, dx, dx, dy, hx, hy];
  const basisM = (lx, ly, r, sx, sy) => { const c = Math.cos(r), s = Math.sin(r); return [c * sx, s * sx, -s * sy, c * sy, lx, ly]; };
  const yAng = m => Math.atan2(m[3], m[2]);
  const rotAbout = (m, x, y, a) => mul(mul(T(x, y), Rc(a)), mul(T(-x, -y), m));
  const lerpM = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const dec = L => ({ lx: L[4], ly: L[5], r: Math.atan2(L[1], L[0]), sx: Math.hypot(L[0], L[1]), sy: Math.hypot(L[2], L[3]) });
  RG.M = { I, mul, inv, ap, T, Rc, det, wrap, trs, frame, basisM, yAng, rotAbout, lerpM, dec };

  /* ======================= Données ======================= */
  RG.CH = ['lx', 'ly', 'lz', 'r', 'sx', 'sy'];
  RG.OCH = ['x', 'y', 'r', 'sx', 'sy', 'z', 'op'];
  const rest0 = () => ({ lx: 0, ly: 0, lz: 0, r: 0, sx: 1, sy: 1 });
  RG.rest0 = rest0;
  RG.mat = (name, sc = '#1b1b1f', fc = '#ffffff', so = true, fo = false) => ({ id: uid(), name, sc, fc, so, fo, sa: 1, fa: 1 });
  RG.layer = name => ({ id: uid(), name, hide: false, lock: false, op: 1, blend: 'source-over', mask: null, frames: [{ f: 1, s: [] }] });
  const tr0 = (x = 0, y = 0) => ({ x, y, r: 0, sx: 1, sy: 1 });
  RG.gp = (name, x = 0, y = 0) => ({ id: uid(), kind: 'gp', name, t: tr0(x, y), parent: null, z: 0, zb: null, front: false, hide: false, op: 1,
    mats: [RG.mat('Trait', '#1b1b1f', '#ffffff', true, false), RG.mat('Aplat', '#1b1b1f', '#f2c29b', false, true)], layers: [RG.layer('Trait')], groups: [], mods: [], al: 0, am: 0, ag: 0 });
  RG.arm = (name, x = 0, y = 0) => ({ id: uid(), kind: 'arm', name, t: tr0(x, y), parent: null, z: 0, front: true, hide: false, bones: [], pose: {}, disp: 'octa', names: false, colls: [{ id: uid(), name: 'Os', vis: true }], ab: null });
  RG.bone = (name, head, tail, parent = null, conn = false) => ({ id: uid(), name, head: head.slice(), tail: tail.slice(), parent, conn, deform: true, inhR: true,
    segs: 1, ein: 1, eout: 1, hs: { type: 'auto', bone: null }, he: { type: 'auto', bone: null }, env: 0, shape: null, shs: 1, shr: 0, color: 0, coll: null, hide: false, ikMin: null, ikMax: null, cons: [] });
  RG.lat = (name, x, y, w, h, u = 4, v = 4) => ({ id: uid(), kind: 'lat', name, t: tr0(x, y), parent: null, z: 0, front: false, hide: false, w, h, u, v, d: new Array(u * v * 2).fill(0), interp: 'bspline', groups: [], wg: {}, mods: [], ag: 0 });
  RG.img = (name, key, iw, ih, x = 0, y = 0) => ({ id: uid(), kind: 'img', name, key, iw, ih, w: iw, h: ih, px: iw / 2, py: ih / 2, t: tr0(x, y), parent: null, z: 0, zb: null, front: false, hide: false, op: 1, mesh: null, groups: [], wg: {}, mods: [], ag: 0 });
  RG.stroke = (pts, w = 4, m = 0, closed = false, pr = null) => ({ p: pts, pr: pr || new Array(pts.length / 2).fill(1), w, m, c: closed, nl: false, wg: {} });
  RG.project = ({ name = 'Personnage', w = 1280, h = 720, fps = 24 } = {}) => {
    const a = { id: uid(), name: 'Animation', curves: {} };
    return { id: uid(), type: 'rig', name, w, h, fps, start: 1, end: 48, frame: 1, bg: { type: 'color', color: '#ffffff' }, objs: [], actions: [a], act: a.id,
      drivers: [], poses: [], audio: null, cues: [], ref: null, onion: { on: false, before: 1, after: 1 }, active: null, created: Date.now(), updated: Date.now(), thumb: '' };
  };
  RG.CONS = {
    copyLoc: 'Copier la position', copyRot: 'Copier la rotation', copyScale: "Copier l'échelle", copyTrans: 'Copier les transformations',
    limitLoc: 'Limiter la position', limitRot: 'Limiter la rotation', limitScale: "Limiter l'échelle", limitDist: 'Limiter la distance',
    track: 'Suivre (orienter vers)', stretch: 'Étirer vers', ik: 'Cinématique inverse (IK)', action: 'Action', childOf: 'Enfant de', spring: 'Ressort (dynamique)'
  };
  RG.con = (type, o = {}) => Object.assign({ id: uid(), type, on: true, inf: 1, target: null }, {
    copyLoc: { x: true, y: true, ix: false, iy: false, off: false, space: 'world', ht: 0 },
    copyRot: { mix: 'replace', inv: false, space: 'world' },
    copyScale: { x: true, y: true, off: false, space: 'world' },
    copyTrans: {},
    limitLoc: { minX: null, maxX: null, minY: null, maxY: null },
    limitRot: { min: -45, max: 45 },
    limitScale: { min: 0.5, max: 2 },
    limitDist: { dist: 0, mode: 'inside', ht: 0 },
    track: { axis: 'Y', ht: 0 },
    stretch: { rest: 0, vol: true, ht: 0 },
    ik: { len: 2, pole: null, flip: false, stretch: false, rot: false, it: 30 },
    action: { act: null, ch: 'lx', min: 0, max: 1, fs: 1, fe: 24 },
    childOf: {},
    spring: { k: 0.22, d: 0.25, g: 0 }
  }[type] || {}, o);
  RG.MODS = { armature: 'Armature', lattice: 'Treillis', mirror: 'Miroir', time: 'Décalage temporel', tint: 'Teinte', thick: 'Épaisseur', opacity: 'Opacité', noise: 'Bruit (ligne vivante)' };
  RG.mod = (type, o = {}) => Object.assign({ id: uid(), type, on: true }, {
    armature: { obj: null, grp: true, env: false },
    lattice: { obj: null, k: 1, grp: '' },
    mirror: { x: true, y: false },
    time: { mode: 'fixed', frame: 1, off: 0, fs: 1, fe: 24, loop: true },
    tint: { color: '#ff5277', k: 0.5 },
    thick: { k: 1.5 },
    opacity: { k: 0.5 },
    noise: { amt: 2, sc: 0.15, step: 4, seed: 1 }
  }[type] || {}, o);

  /* Noms gauche/droite (pour symétriser, coller en miroir, miroir des poids) */
  const PAIRS = [['.L', '.R'], ['.l', '.r'], ['_L', '_R'], ['_l', '_r'], ['-L', '-R'], ['.G', '.D'], ['_G', '_D'], ['_left', '_right'], ['_Left', '_Right'], ['Left', 'Right'], ['left', 'right'], ['gauche', 'droite'], ['Gauche', 'Droite']];
  RG.flipName = n => {
    const m = n.match(/^(.+?)(\.\d{3})$/); if (m) { const f = RG.flipName(m[1]); return f === m[1] ? n : f + m[2]; } // bras.G.001 → bras.D.001
    for (const [a, b] of PAIRS) { if (n.endsWith(a)) return n.slice(0, -a.length) + b; if (n.endsWith(b)) return n.slice(0, -b.length) + a; }
    for (const [a, b] of PAIRS) { if (a.length > 2 && n.includes(a)) return n.replace(a, b); if (b.length > 2 && n.includes(b)) return n.replace(b, a); }
    return n;
  };
  /* Clés de stockage (images, son, référence) quand un projet change d'identifiant (copie, import) */
  RG.remapKeys = (P, a, b) => { const f = k => (k && k.startsWith(a + '/') ? b + k.slice(a.length) : k); for (const o of P.objs || []) if (o.key) o.key = f(o.key); if (P.ref) P.ref.key = f(P.ref.key); if (P.audio) P.audio.key = f(P.audio.key); return P; };
  RG.uniqueName = (base, list) => { if (!list.includes(base)) return base; let i = 1; const root = base.replace(/\.\d{3}$/, ''); while (list.includes(`${root}.${String(i).padStart(3, '0')}`)) i++; return `${root}.${String(i).padStart(3, '0')}`; };

  /* ======================= Courbes d'animation ======================= */
  RG.action = P => P.actions.find(a => a.id === P.act) || P.actions[0];
  const ktan = (k, i) => {
    if (i <= 0 || i >= k.length - 1) return 0;
    const a = k[i - 1], b = k[i], c = k[i + 1], d0 = (b.v - a.v) / (b.f - a.f || 1), d1 = (c.v - b.v) / (c.f - b.f || 1);
    if (d0 * d1 <= 0) return 0; // extremum : tangente plate (pas de dépassement)
    const m = (c.v - a.v) / (c.f - a.f || 1), lim = 3 * Math.min(Math.abs(d0), Math.abs(d1));
    return Math.sign(m) * Math.min(Math.abs(m), lim);
  };
  RG.curveAt = (k, f) => {
    const n = k.length; if (!n) return undefined;
    if (f <= k[0].f) return k[0].v; if (f >= k[n - 1].f) return k[n - 1].v;
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (k[m].f <= f) lo = m; else hi = m; }
    const a = k[lo], b = k[hi], h = b.f - a.f, u = (f - a.f) / h;
    if (a.i === 'c') return a.v;
    if (a.i === 'l') return a.v + (b.v - a.v) * u;
    const m0 = ktan(k, lo), m1 = ktan(k, hi), u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * a.v + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * b.v + (u3 - u2) * h * m1;
  };
  RG.setKey = (act, path, f, v, i = 'b') => {
    const k = act.curves[path] || (act.curves[path] = []);
    const e = k.find(x => x.f === f); if (e) { e.v = v; return; }
    k.push({ f, v, i: k.length ? (k[k.length - 1].i || i) : i }); k.sort((a, b) => a.f - b.f);
  };
  RG.delKey = (act, path, f) => { const k = act.curves[path]; if (!k) return; const i = k.findIndex(x => x.f === f); if (i >= 0) k.splice(i, 1); if (!k.length) delete act.curves[path]; };
  RG.bpath = (arm, b, ch) => `b|${arm.id}|${b.id}|${ch}`;
  RG.opath = (o, ch) => `o|${o.id}|${ch}`;
  /* Applique l'action active : chaque canal animé prend sa valeur à l'image f (les autres gardent la pose en cours) */
  RG.applyAction = (P, f, act = RG.action(P)) => {
    if (!act) return;
    const byId = new Map(P.objs.map(o => [o.id, o]));
    for (const path in act.curves) {
      const v = RG.curveAt(act.curves[path], f); if (v === undefined) continue;
      const s = path.split('|');
      if (s[0] === 'b') { const a = byId.get(s[1]); if (!a || a.kind !== 'arm') continue; const p = a.pose[s[2]] || (a.pose[s[2]] = rest0()); p[s[3]] = v; }
      else if (s[0] === 'o') { const o = byId.get(s[1]); if (!o) continue; if (s[2] === 'z' || s[2] === 'op') o[s[2]] = v; else o.t[s[2]] = v; }
    }
  };
  /* Sauvegarde / restauration de la pose en cours (pour rendre d'autres images sans perdre les réglages non enregistrés) */
  RG.poseState = P => ({ arms: P.objs.filter(o => o.kind === 'arm').map(o => [o, JSON.stringify(o.pose)]), objs: P.objs.map(o => [o, { ...o.t }, o.z, o.op]) });
  RG.restoreState = (P, st) => { for (const [o, j] of st.arms) o.pose = JSON.parse(j); for (const [o, t, z, op] of st.objs) { o.t = t; o.z = z; if (op !== undefined) o.op = op; } };
  /* Valeurs d'une action pour un os à une image (pour la contrainte Action et la bibliothèque) */
  const actBone = (act, arm, b, f) => {
    const o = rest0(); if (!act) return o;
    for (const ch of RG.CH) { const k = act.curves[`b|${arm.id}|${b.id}|${ch}`]; if (k && k.length) o[ch] = RG.curveAt(k, f); }
    return o;
  };

  /* ======================= Expressions des pilotes (analyse sûre, sans eval) ======================= */
  const FN = { min: Math.min, max: Math.max, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
    clamp: (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp: (a, b, t) => a + (b - a) * t, int: Math.trunc, sign: Math.sign, pow: Math.pow, deg: x => x / D2R, rad: x => x * D2R };
  RG.compile = src => {
    const s = String(src ?? '').trim() || '0', toks = []; const re = /\s*(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z_]\w*|\*\*|[-+*/%^(),])/gy; let m, pos = 0;
    while (pos < s.length) { re.lastIndex = pos; m = re.exec(s); if (!m) throw new Error('Caractère inattendu : « ' + s[pos] + ' »'); toks.push(m[1]); pos = re.lastIndex; if (/^\s*$/.test(s.slice(pos))) break; }
    let i = 0; const peek = () => toks[i], eat = t => { if (toks[i] !== t) throw new Error('« ' + t + ' » attendu'); i++; };
    const expr = () => { let a = term(); while (peek() === '+' || peek() === '-') { const o = toks[i++], b = term(), x = a; a = o === '+' ? v => x(v) + b(v) : v => x(v) - b(v); } return a; };
    const term = () => { let a = power(); while (peek() === '*' || peek() === '/' || peek() === '%') { const o = toks[i++], b = power(), x = a; a = o === '*' ? v => x(v) * b(v) : o === '/' ? v => x(v) / b(v) : v => x(v) % b(v); } return a; };
    const power = () => { const a = unary(); if (peek() === '^' || peek() === '**') { i++; const b = power(); return v => Math.pow(a(v), b(v)); } return a; };
    const unary = () => { if (peek() === '-') { i++; const a = unary(); return v => -a(v); } if (peek() === '+') { i++; return unary(); } return prim(); };
    const prim = () => {
      const t = toks[i++]; if (t === undefined) throw new Error('Expression incomplète');
      if (t === '(') { const a = expr(); eat(')'); return a; }
      if (/^[\d.]/.test(t)) { const n = parseFloat(t); return () => n; }
      if (/^[A-Za-z_]/.test(t)) {
        if (peek() === '(') { const f = FN[t]; if (!f) throw new Error('Fonction inconnue : ' + t); i++; const args = []; if (peek() !== ')') { args.push(expr()); while (peek() === ',') { i++; args.push(expr()); } } eat(')'); return v => f(...args.map(a => a(v))); }
        if (t === 'pi') return () => PI;
        return v => { const x = v[t]; if (x === undefined) throw new Error('Variable inconnue : ' + t); return x; };
      }
      throw new Error('Symbole inattendu : ' + t);
    };
    const f = expr(); if (i < toks.length) throw new Error('Symbole en trop : ' + toks[i]);
    return f;
  };
  const exprCache = new Map();
  const runExpr = (src, vars) => { let f = exprCache.get(src); if (!f) { try { f = RG.compile(src); } catch (e) { f = () => NaN; } exprCache.set(src, f); } try { const r = f(vars); return Number.isFinite(r) ? r : NaN; } catch (e) { return NaN; } };
  RG.runExpr = runExpr;

  /* ======================= Évaluation ======================= */
  const restCache = new WeakMap();
  function restOf(arm) {
    const sig = arm.bones.map(b => `${b.id}:${b.head}:${b.tail}:${b.parent}:${b.conn ? 1 : 0}:${b.inhR === false ? 0 : 1}:${(b.cons || []).map(c => c.type + (c.target || '')).join(',')}`).join('|');
    let R = restCache.get(arm); if (R && R.sig === sig) return R;
    R = { sig, info: new Map(), order: [], byId: new Map(arm.bones.map(b => [b.id, b])) };
    for (const b of arm.bones) {
      const dx = b.tail[0] - b.head[0], dy = b.tail[1] - b.head[1], len = Math.hypot(dx, dy) || 1;
      const M = frame(b.head[0], b.head[1], dx / len, dy / len); R.info.set(b.id, { M, Mi: inv(M), len });
    }
    for (const b of arm.bones) { const r = R.info.get(b.id), p = b.parent && R.info.get(b.parent); r.rel = p ? mul(p.Mi, r.M) : r.M; }
    const st = new Map(), visit = b => {
      if (st.get(b.id)) return; st.set(b.id, 1);
      const deps = [b.parent]; for (const c of b.cons || []) if (c.type !== 'ik') deps.push(c.target);
      for (const id of deps) { const d = id && R.byId.get(id); if (d && d !== b) visit(d); }
      R.order.push(b);
    };
    arm.bones.forEach(visit);
    restCache.set(arm, R); return R;
  }
  RG.restOf = restOf;

  RG.evaluate = (P, f, opt = {}) => {
    const EV = { P, f, W: new Map(), arms: new Map(), lats: new Map(), gp: new Map(), imgs: new Map(), ov: new Map(), byId: new Map(P.objs.map(o => [o.id, o])), sim: opt.sim || null, restIds: opt.rest || null };
    drivers(P, EV);
    for (const o of P.objs) if (o.kind === 'arm') armEval(o, EV);
    for (const o of P.objs) if (o.kind === 'lat') evalLat(o, EV);
    for (const o of P.objs) if (o.kind === 'gp') EV.gp.set(o.id, evalGP(P, o, f, EV));
    for (const o of P.objs) if (o.kind === 'img') EV.imgs.set(o.id, evalImg(o, EV));
    return EV;
  };
  const ovr = (EV, key, v) => { const x = EV.ov.get(key); return x === undefined ? v : x; };

  function worldOf(o, EV) {
    let W = EV.W.get(o.id); if (W) return W;
    EV.W.set(o.id, trs(o.t.x, o.t.y, o.t.r || 0, o.t.sx ?? 1, o.t.sy ?? 1)); // garde-fou contre les cycles
    const k = 'o|' + o.id + '|', t = o.t;
    const L = trs(ovr(EV, k + 'x', t.x), ovr(EV, k + 'y', t.y), ovr(EV, k + 'r', t.r || 0), ovr(EV, k + 'sx', t.sx ?? 1), ovr(EV, k + 'sy', t.sy ?? 1));
    let base = null; const pr = o.parent, po = pr && EV.byId.get(pr.id);
    if (po && po !== o) {
      if (pr.bone && po.kind === 'arm') { const A = armEval(po, EV), e = A.bones.get(pr.bone); base = e ? mul(A.W, e.P) : A.W; }
      else base = worldOf(po, EV);
      base = mul(base, pr.inv || I());
    }
    W = base ? mul(base, L) : L; EV.W.set(o.id, W); return W;
  }
  RG.worldOf = worldOf;

  /* ---------- Pilotes ---------- */
  function readVar(P, EV, v) {
    if (v.ch === 'frame') return EV.f;
    const arm = EV.byId.get(v.arm); if (!arm || arm.kind !== 'arm') return 0;
    const b = arm.bones.find(x => x.id === v.bone); if (!b) return 0;
    const p = { ...rest0(), ...(arm.pose[b.id] || {}) };
    for (const c of b.cons || []) { // limites locales appliquées (valeur « évaluée » comme dans Blender)
      if (c.on === false) continue;
      if (c.type === 'limitLoc') { if (c.minX != null) p.lx = Math.max(p.lx, c.minX); if (c.maxX != null) p.lx = Math.min(p.lx, c.maxX); if (c.minY != null) p.ly = Math.max(p.ly, c.minY); if (c.maxY != null) p.ly = Math.min(p.ly, c.maxY); }
      if (c.type === 'limitRot') p.r = clamp(p.r, c.min * D2R, c.max * D2R);
      if (c.type === 'limitScale') { p.sx = clamp(p.sx, c.min, c.max); p.sy = clamp(p.sy, c.min, c.max); }
    }
    return v.ch === 'r' ? p.r / D2R : p[v.ch] ?? 0;
  }
  RG.driverKey = t => t.t === 'bone' ? `b|${t.arm}|${t.bone}|${t.ch}` : t.t === 'obj' ? `o|${t.obj}|${t.ch}` : t.t === 'mod' ? `m|${t.obj}|${t.mod}|${t.prop}` : `l|${t.obj}|${t.layer}|${t.prop}`;
  RG.driverValue = (P, EV, d) => {
    const vals = (d.vars || []).map(v => readVar(P, EV, v)), vars = { frame: EV.f };
    (d.vars || []).forEach((v, i) => (vars[v.n || 'var'] = vals[i]));
    let r;
    if (d.type === 'avg') r = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    else if (d.type === 'sum') r = vals.reduce((a, b) => a + b, 0);
    else if (d.type === 'min') r = Math.min(...vals); else if (d.type === 'max') r = Math.max(...vals);
    else r = runExpr(d.expr || 'var', vars);
    if (d.t && d.t.t === 'bone' && d.t.ch === 'r') r *= D2R;
    return r;
  };
  function drivers(P, EV) {
    for (const d of P.drivers || []) { if (d.on === false || !d.t) continue; const r = RG.driverValue(P, EV, d); if (Number.isFinite(r)) EV.ov.set(RG.driverKey(d.t), r); }
  }

  /* ---------- Squelette ---------- */
  function armEval(arm, EV) {
    let A = EV.arms.get(arm.id); if (A) return A;
    const R = restOf(arm), W = worldOf(arm, EV);
    A = { arm, R, W, Wi: inv(W), bones: new Map() }; EV.arms.set(arm.id, A);
    const rest = EV.restIds && EV.restIds.has(arm.id);
    const basis = b => {
      const o = { ...rest0(), ...(rest ? {} : arm.pose[b.id] || {}) }, k = `b|${arm.id}|${b.id}|`;
      if (!rest) for (const ch of RG.CH) { const v = EV.ov.get(k + ch); if (v !== undefined) o[ch] = v; }
      return o;
    };
    pass(A, basis, null, EV, rest);
    if (!rest) {
      const ik = new Map(); let any = false;
      for (const b of R.order) for (const c of b.cons || []) if (c.type === 'ik' && c.on !== false && (c.inf ?? 1) > 0) { any = true; solveIK(A, b, c, ik); }
      if (any) pass(A, basis, ik, EV, false);
    }
    for (const b of arm.bones) if ((b.segs || 1) > 1) bbone(A, b);
    return A;
  }
  RG.armEval = armEval;
  function baseOf(b, r, pe) {
    if (!pe) return r.M;
    const m = mul(pe.P, r.rel);
    if (b.inhR === false) { const M = r.M.slice(); M[4] = m[4]; M[5] = m[5]; return M; }
    return m;
  }
  const bmat = (b, s) => basisM(b.conn ? 0 : s.lx, b.conn ? 0 : s.ly, s.r, s.sx, s.sy);
  function pass(A, basis, ik, EV, rest) {
    const { arm, R } = A;
    for (const b of R.order) {
      const r = R.info.get(b.id), bs = basis(b);
      if (ik && ik.has(b.id)) { const o = ik.get(b.id); bs.r = o.r; if (o.sy) bs.sy *= o.sy; }
      const pe = b.parent ? A.bones.get(b.parent) : null, base = baseOf(b, r, pe);
      const e = { b, r, base, bs, P: mul(base, bmat(b, bs)), len: r.len, lzw: (pe ? pe.lzw : 0) + (bs.lz || 0) };
      A.bones.set(b.id, e);
      if (!rest) for (const c of b.cons || []) if (c.on !== false && c.type !== 'ik' && (c.inf ?? 1) > 0) { try { applyCon(A, e, c, EV); } catch (err) { console.warn(err); } }
      e.head = [e.P[4], e.P[5]]; e.tail = ap(e.P, 0, r.len); e.D = mul(e.P, r.Mi); e.Dk = null;
    }
  }
  const localOf = e => dec(mul(inv(e.base), e.P));
  RG.localOf = localOf;
  const tpoint = (t, ht) => ht ? [t.head[0] + (t.tail[0] - t.head[0]) * ht, t.head[1] + (t.tail[1] - t.head[1]) * ht] : t.head;
  const restPoint = (t, ht) => { const M = t.r.M; return ap(M, 0, t.len * (ht || 0)); };
  function setBasis(e, nb, k) {
    if (k < 1) for (const ch of RG.CH) nb[ch] = e.bs[ch] + (nb[ch] - e.bs[ch]) * k;
    e.P = mul(mul(e.P, inv(bmat(e.b, e.bs))), bmat(e.b, nb)); e.bs = nb;
  }
  function aim(e, des, axis, k) {
    let cur = yAng(e.P); if (axis === '-Y') cur += PI; else if (axis === 'X') cur += det(e.P) < 0 ? PI / 2 : -PI / 2; else if (axis === '-X') cur += det(e.P) < 0 ? -PI / 2 : PI / 2;
    e.P = rotAbout(e.P, e.P[4], e.P[5], k * wrap(des - cur));
  }
  function applyCon(A, e, c, EV) {
    const k = clamp(c.inf ?? 1, 0, 1), t = c.target ? A.bones.get(c.target) : null;
    switch (c.type) {
      case 'copyLoc': {
        if (!t) return;
        if (c.space === 'local') { const tl = localOf(t), nb = { ...e.bs }; if (c.x !== false) nb.lx = (c.off ? e.bs.lx : 0) + (c.ix ? -tl.lx : tl.lx); if (c.y !== false) nb.ly = (c.off ? e.bs.ly : 0) + (c.iy ? -tl.ly : tl.ly); setBasis(e, nb, k); return; }
        const p = tpoint(t, c.ht); let nx = c.ix ? -p[0] : p[0], ny = c.iy ? -p[1] : p[1];
        if (c.off) { const rp = restPoint(t, c.ht), oh = [e.r.M[4], e.r.M[5]]; nx += oh[0] - (c.ix ? -rp[0] : rp[0]); ny += oh[1] - (c.iy ? -rp[1] : rp[1]); }
        if (c.x !== false) e.P[4] += (nx - e.P[4]) * k; if (c.y !== false) e.P[5] += (ny - e.P[5]) * k; return;
      }
      case 'copyRot': {
        if (!t) return;
        if (c.space === 'local') { const tl = localOf(t), nb = { ...e.bs }; nb.r = (c.mix === 'add' ? e.bs.r : 0) + (c.inv ? -tl.r : tl.r); setBasis(e, nb, k); return; }
        const at = yAng(t.P), rt = yAng(t.r.M), cur = yAng(e.P);
        let des = c.mix === 'add' ? cur + wrap(at - rt) * (c.inv ? -1 : 1) : (c.inv ? 2 * cur - at : at);
        e.P = rotAbout(e.P, e.P[4], e.P[5], k * wrap(des - cur)); return;
      }
      case 'copyScale': {
        if (!t) return;
        if (c.space === 'local') { const tl = localOf(t), nb = { ...e.bs }; if (c.x !== false) nb.sx = c.off ? e.bs.sx * tl.sx : tl.sx; if (c.y !== false) nb.sy = c.off ? e.bs.sy * tl.sy : tl.sy; setBasis(e, nb, k); return; }
        const tx = Math.hypot(t.P[0], t.P[1]), ty = Math.hypot(t.P[2], t.P[3]), ox = Math.hypot(e.P[0], e.P[1]) || 1, oy = Math.hypot(e.P[2], e.P[3]) || 1;
        const fx = c.x !== false ? 1 + (tx / ox - 1) * k : 1, fy = c.y !== false ? 1 + (ty / oy - 1) * k : 1;
        e.P[0] *= fx; e.P[1] *= fx; e.P[2] *= fy; e.P[3] *= fy; return;
      }
      case 'copyTrans': { if (!t) return; e.P = lerpM(e.P, mul(t.P, mul(t.r.Mi, e.r.M)), k); return; }
      case 'childOf': { if (!t) return; e.P = lerpM(e.P, mul(mul(t.P, t.r.Mi), e.P), k); return; }
      case 'limitLoc': { const nb = { ...e.bs }; if (c.minX != null) nb.lx = Math.max(nb.lx, c.minX); if (c.maxX != null) nb.lx = Math.min(nb.lx, c.maxX); if (c.minY != null) nb.ly = Math.max(nb.ly, c.minY); if (c.maxY != null) nb.ly = Math.min(nb.ly, c.maxY); setBasis(e, nb, k); return; }
      case 'limitRot': { const nb = { ...e.bs }; nb.r = clamp(nb.r, c.min * D2R, c.max * D2R); setBasis(e, nb, k); return; }
      case 'limitScale': { const nb = { ...e.bs }; nb.sx = clamp(nb.sx, c.min, c.max); nb.sy = clamp(nb.sy, c.min, c.max); setBasis(e, nb, k); return; }
      case 'limitDist': {
        if (!t) return; const ctr = tpoint(t, c.ht);
        let d0 = c.dist; if (!d0) { const rp = restPoint(t, c.ht); d0 = Math.hypot(e.r.M[4] - rp[0], e.r.M[5] - rp[1]); }
        const vx = e.P[4] - ctr[0], vy = e.P[5] - ctr[1], d = Math.hypot(vx, vy);
        let nd = d; if (c.mode === 'inside') nd = Math.min(d, d0); else if (c.mode === 'outside') nd = Math.max(d, d0); else nd = d0;
        if (d < 1e-6) return; const s = nd / d; e.P[4] += (ctr[0] + vx * s - e.P[4]) * k; e.P[5] += (ctr[1] + vy * s - e.P[5]) * k; return;
      }
      case 'track': { if (!t) return; const p = tpoint(t, c.ht); aim(e, Math.atan2(p[1] - e.P[5], p[0] - e.P[4]), c.axis || 'Y', k); return; }
      case 'stretch': {
        if (!t) return; const p = tpoint(t, c.ht), dx = p[0] - e.P[4], dy = p[1] - e.P[5], d = Math.hypot(dx, dy); if (d < 1e-6) return;
        let L0 = c.rest; if (!L0) { const rp = restPoint(t, c.ht); L0 = Math.hypot(rp[0] - e.r.M[4], rp[1] - e.r.M[5]) || e.len; }
        aim(e, Math.atan2(dy, dx), 'Y', k);
        const cur = Math.hypot(e.P[2], e.P[3]) * e.len, s = 1 + (d / cur - 1) * k; e.P[2] *= s; e.P[3] *= s;
        if (c.vol !== false) { const v = 1 + (1 / Math.sqrt(Math.max(0.05, d / L0)) - 1) * k; e.P[0] *= v; e.P[1] *= v; }
        return;
      }
      case 'action': {
        if (!t) return; const act = EV.P.actions.find(a => a.id === c.act); if (!act) return;
        const tl = localOf(t), val = c.ch === 'r' ? tl.r / D2R : tl[c.ch] ?? 0, span = (c.max - c.min) || 1e-9;
        const u = clamp((val - c.min) / span, 0, 1), fr = c.fs + u * (c.fe - c.fs), v = actBone(act, A.arm, e.b, fr), nb = { ...e.bs };
        nb.lx += v.lx * k; nb.ly += v.ly * k; nb.lz += v.lz * k; nb.r += v.r * k; nb.sx *= 1 + (v.sx - 1) * k; nb.sy *= 1 + (v.sy - 1) * k;
        setBasis(e, nb, 1); e.lzw += v.lz * k; return;
      }
      case 'spring': {
        const S = EV.sim; if (!S) return; const key = A.arm.id + '|' + e.b.id + '|' + c.id, tail = ap(e.P, 0, e.len);
        let st = S.get(key);
        if (!st || (st.f !== EV.f && st.f !== EV.f - 1)) st = { p: tail.slice(), v: [0, 0], f: EV.f };
        else if (st.f === EV.f - 1) {
          const kk = clamp(c.k ?? 0.22, 0.01, 1), dd = clamp(c.d ?? 0.25, 0, 0.99);
          st.v[0] = (st.v[0] + (tail[0] - st.p[0]) * kk) * (1 - dd); st.v[1] = (st.v[1] + (tail[1] - st.p[1]) * kk + (c.g || 0)) * (1 - dd);
          st.p = [st.p[0] + st.v[0], st.p[1] + st.v[1]]; st.f = EV.f;
        }
        S.set(key, st);
        aim(e, Math.atan2(st.p[1] - e.P[5], st.p[0] - e.P[4]), 'Y', k); return;
      }
    }
  }

  /* ---------- Cinématique inverse (CCD avec limites, pôle, étirement) ---------- */
  function chainOf(A, b, n) { const out = []; let cur = b; while (cur && (!n || out.length < n)) { out.unshift(cur); cur = cur.parent ? A.R.byId.get(cur.parent) : null; } return out; }
  function solveChain(A, E, goal, o = {}) {
    const th = E.map(e => e.bs.r), sy = E.map(() => 1);
    const fk = () => { const Ps = []; for (let i = 0; i < E.length; i++) { const e = E[i], base = i === 0 ? e.base : baseOf(e.b, e.r, { P: Ps[i - 1] }); Ps.push(mul(base, basisM(e.b.conn ? 0 : e.bs.lx, e.b.conn ? 0 : e.bs.ly, th[i], e.bs.sx, e.bs.sy * sy[i]))); } return Ps; };
    const endOf = Ps => ap(Ps[Ps.length - 1], 0, E[E.length - 1].len);
    const lim = i => { const b = E[i].b; return [b.ikMin == null ? -Infinity : b.ikMin * D2R, b.ikMax == null ? Infinity : b.ikMax * D2R]; };
    let Ps = fk();
    if (o.stretch) { const j0 = [Ps[0][4], Ps[0][5]], tot = E.reduce((s, e, i) => s + e.len * Math.hypot(Ps[i][2], Ps[i][3]), 0), d = Math.hypot(goal[0] - j0[0], goal[1] - j0[1]); if (d > tot) for (let i = 0; i < E.length; i++) sy[i] = d / tot; Ps = fk(); }
    for (let it = 0; it < (o.it || 30); it++) {
      for (let i = E.length - 1; i >= 0; i--) {
        const end = endOf(Ps), j = [Ps[i][4], Ps[i][5]];
        const d = wrap(Math.atan2(goal[1] - j[1], goal[0] - j[0]) - Math.atan2(end[1] - j[1], end[0] - j[0]));
        const [mn, mx] = lim(i); th[i] = clamp(th[i] + (det(Ps[i]) < 0 ? -d : d), mn, mx); Ps = fk();
      }
      const end = endOf(Ps); if (Math.hypot(end[0] - goal[0], end[1] - goal[1]) < 0.05) break;
    }
    if (o.pole && E.length >= 2) {
      const j0 = [Ps[0][4], Ps[0][5]], j1 = [Ps[1][4], Ps[1][5]], gx = goal[0] - j0[0], gy = goal[1] - j0[1];
      const side = (x, y) => gx * (y - j0[1]) - gy * (x - j0[0]);
      let sp = Math.sign(side(o.pole[0], o.pole[1])); if (o.flip) sp = -sp;
      const sj = Math.sign(side(j1[0], j1[1]));
      if (sp && sj && sp !== sj) { // inverser le pli : refléter les articulations autour de l'axe racine → cible
        const gl = Math.hypot(gx, gy) || 1, ux = gx / gl, uy = gy / gl;
        const refl = p => { const x = p[0] - j0[0], y = p[1] - j0[1], d = x * ux + y * uy; return [j0[0] + 2 * d * ux - x, j0[1] + 2 * d * uy - y]; };
        const pts = Ps.map(P => refl([P[4], P[5]])); pts[0] = j0; pts.push(refl(endOf(Ps)));
        const save = th.slice(), e0 = endOf(Ps), err0 = Math.hypot(e0[0] - goal[0], e0[1] - goal[1]);
        for (let i = 0; i < E.length; i++) {
          Ps = fk(); const P = Ps[i], cur = yAng(P), des = Math.atan2(pts[i + 1][1] - P[5], pts[i + 1][0] - P[4]), d = wrap(des - cur);
          const [mn, mx] = lim(i); th[i] = clamp(th[i] + (det(P) < 0 ? -d : d), mn, mx);
        }
        Ps = fk(); const e1 = endOf(Ps);
        if (Math.hypot(e1[0] - goal[0], e1[1] - goal[1]) > err0 + 2) { th.splice(0, th.length, ...save); Ps = fk(); } // les limites empêchent l'inversion : on garde l'ancienne solution
      }
    }
    if (o.rot && o.rotAng !== undefined) { Ps = fk(); const i = E.length - 1, P = Ps[i], d = wrap(o.rotAng - yAng(P)); th[i] += det(P) < 0 ? -d : d; }
    return { th, sy };
  }
  function solveIK(A, b, c, ikOv) {
    const t = c.target && A.bones.get(c.target); if (!t) return;
    const chain = chainOf(A, b, c.len || 0), E = chain.map(x => A.bones.get(x.id)), k = clamp(c.inf ?? 1, 0, 1);
    const pole = c.pole && A.bones.get(c.pole);
    const r = solveChain(A, E, t.head.slice(), { pole: pole ? pole.head : null, flip: !!c.flip, stretch: !!c.stretch, it: c.it || 30, rot: !!c.rot, rotAng: yAng(t.P) });
    E.forEach((e, i) => ikOv.set(e.b.id, { r: e.bs.r + wrap(r.th[i] - e.bs.r) * k, sy: 1 + (r.sy[i] - 1) * k }));
  }
  /* IK automatique (glisser un os en mode Pose) : renvoie les rotations locales de la chaîne */
  RG.reach = (A, b, goal, n = 0) => { const chain = chainOf(A, b, n), E = chain.map(x => A.bones.get(x.id)); const r = solveChain(A, E, goal, { it: 40 }); return chain.map((x, i) => [x.id, r.th[i]]); };

  /* ---------- Os souples (B-bones) : courbe de Bézier entre tête et queue ---------- */
  const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
  function bbone(A, b) {
    const e = A.bones.get(b.id); if (!e) return; const n = Math.max(1, Math.min(32, b.segs | 0));
    const own = unit(e.P[2], e.P[3]);
    const dirOf = (h, end) => {
      if (!h || h.type === 'none') return null; let hb = null;
      if (h.type === 'abs' && h.bone) hb = A.bones.get(h.bone);
      else if (h.type === 'auto') { if (end) { const ch = A.arm.bones.find(x => x.parent === b.id && x.conn); hb = ch && A.bones.get(ch.id); } else if (b.conn && b.parent) hb = A.bones.get(b.parent); }
      return hb ? unit(hb.P[2], hb.P[3]) : null;
    };
    const h0 = e.head, h1 = e.tail, d0 = dirOf(b.hs, false) || own, d1 = dirOf(b.he, true) || own;
    const hl = Math.hypot(h1[0] - h0[0], h1[1] - h0[1]) * 0.39;
    const c0 = [h0[0] + d0[0] * hl * (b.ein ?? 1), h0[1] + d0[1] * hl * (b.ein ?? 1)], c1 = [h1[0] - d1[0] * hl * (b.eout ?? 1), h1[1] - d1[1] * hl * (b.eout ?? 1)];
    const sx = Math.hypot(e.P[0], e.P[1]), Dk = [], pts = [];
    for (let k = 0; k <= n; k++) {
      const u = k / n, v = 1 - u;
      const px = v * v * v * h0[0] + 3 * v * v * u * c0[0] + 3 * v * u * u * c1[0] + u * u * u * h1[0], py = v * v * v * h0[1] + 3 * v * v * u * c0[1] + 3 * v * u * u * c1[1] + u * u * u * h1[1];
      let tx = 3 * v * v * (c0[0] - h0[0]) + 6 * v * u * (c1[0] - c0[0]) + 3 * u * u * (h1[0] - c1[0]), ty = 3 * v * v * (c0[1] - h0[1]) + 6 * v * u * (c1[1] - c0[1]) + 3 * u * u * (h1[1] - c1[1]);
      [tx, ty] = unit(tx, ty);
      const Mk = det(e.P) < 0 ? [-ty * sx, tx * sx, tx, ty, px, py] : [ty * sx, -tx * sx, tx, ty, px, py];
      const R0 = e.r.M.slice(); const rp = ap(e.r.M, 0, e.len * u); R0[4] = rp[0]; R0[5] = rp[1];
      Dk.push(mul(Mk, inv(R0))); pts.push([px, py]);
    }
    e.Dk = Dk; e.curve = pts; e.n = n;
  }
  function boneD(e, x, y) {
    if (!e.Dk) return e.D;
    const L = e.r.Mi, u = clamp((L[1] * x + L[3] * y + L[5]) / e.len, 0, 1) * e.n, k = Math.min(e.n - 1, Math.floor(u));
    return lerpM(e.Dk[k], e.Dk[k + 1], u - k);
  }

  /* ---------- Déformation des points (Armature, Treillis) ---------- */
  function envW(e, x, y) {
    const b = e.b, rr = e.r, L = rr.Mi, ly = L[1] * x + L[3] * y + L[5], lx = L[0] * x + L[2] * y + L[4];
    const u = clamp(ly / e.len, 0, 1), dy = ly - u * e.len, d = Math.hypot(lx, dy), rad = (b.env || e.len * 0.18), fall = e.len * 0.35;
    if (d <= rad) return 1; if (d >= rad + fall) return 0; return 1 - (d - rad) / fall;
  }
  function deformArm(pts, wg, m, Wobj, EV) {
    const ao = EV.byId.get(m.obj); if (!ao || ao.kind !== 'arm') return;
    const A = armEval(ao, EV), K = mul(A.Wi, Wobj), Ki = inv(K), list = [], env = [];
    for (const b of ao.bones) { if (b.deform === false) continue; const e = A.bones.get(b.id); if (!e) continue; env.push(e); const w = m.grp !== false && wg && wg[b.name]; if (w) list.push([e, w]); }
    if (!list.length && !m.env) return;
    const n = pts.length >> 1;
    for (let i = 0; i < n; i++) {
      const p = ap(K, pts[2 * i], pts[2 * i + 1]); let sx = 0, sy = 0, sw = 0;
      for (const [e, w] of list) { const wi = w[i]; if (!wi) continue; const D = boneD(e, p[0], p[1]); sx += wi * (D[0] * p[0] + D[2] * p[1] + D[4]); sy += wi * (D[1] * p[0] + D[3] * p[1] + D[5]); sw += wi; }
      if (sw < 1e-6 && m.env) for (const e of env) { const wi = envW(e, p[0], p[1]); if (!wi) continue; const D = boneD(e, p[0], p[1]); sx += wi * (D[0] * p[0] + D[2] * p[1] + D[4]); sy += wi * (D[1] * p[0] + D[3] * p[1] + D[5]); sw += wi; }
      if (sw > 1e-6) { const q = ap(Ki, sx / sw, sy / sw); pts[2 * i] = q[0]; pts[2 * i + 1] = q[1]; }
    }
  }
  const bsw = t => { t = Math.abs(t); return t < 1 ? (4 - 6 * t * t + 3 * t * t * t) / 6 : t < 2 ? (2 - t) * (2 - t) * (2 - t) / 6 : 0; };
  function deformLat(pts, wg, m, Wobj, EV) {
    const L = EV.lats.get(m.obj); if (!L) return;
    const o = L.o, u = o.u, v = o.v, K = mul(L.Wi, Wobj), Ki = inv(K), k = m.k ?? 1, gw = m.grp ? wg && wg[m.grp] : null, n = pts.length >> 1;
    for (let i = 0; i < n; i++) {
      const f = k * (m.grp ? (gw ? gw[i] || 0 : 0) : 1); if (!f) continue;
      const p = ap(K, pts[2 * i], pts[2 * i + 1]), gx = (p[0] + o.w / 2) / o.w * (u - 1), gy = (p[1] + o.h / 2) / o.h * (v - 1);
      let dx = 0, dy = 0;
      if (o.interp === 'linear') {
        const i0 = clamp(Math.floor(gx), 0, u - 2), j0 = clamp(Math.floor(gy), 0, v - 2), fx = clamp(gx - i0, 0, 1), fy = clamp(gy - j0, 0, 1);
        for (const [a, b, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) { const id = ((j0 + b) * u + i0 + a) * 2; dx += w * (L.def[id] - L.rest[id]); dy += w * (L.def[id + 1] - L.rest[id + 1]); }
      } else {
        const i0 = Math.floor(gx), j0 = Math.floor(gy);
        for (let b = -1; b <= 2; b++) {
          const wy = bsw(gy - (j0 + b)); if (!wy) continue; const jj = clamp(j0 + b, 0, v - 1);
          for (let a = -1; a <= 2; a++) { const wx = bsw(gx - (i0 + a)); if (!wx) continue; const ii = clamp(i0 + a, 0, u - 1), id = (jj * u + ii) * 2; dx += wx * wy * (L.def[id] - L.rest[id]); dy += wx * wy * (L.def[id + 1] - L.rest[id + 1]); }
        }
      }
      const q = ap(Ki, p[0] + dx * f, p[1] + dy * f); pts[2 * i] = q[0]; pts[2 * i + 1] = q[1];
    }
  }
  RG.latRest = o => { const r = []; for (let j = 0; j < o.v; j++) for (let i = 0; i < o.u; i++) r.push(-o.w / 2 + o.w * i / (o.u - 1), -o.h / 2 + o.h * j / (o.v - 1)); return r; };
  function evalLat(o, EV) {
    const W = worldOf(o, EV), rest = RG.latRest(o), def = rest.map((x, i) => x + (o.d[i] || 0));
    const L = { o, W, Wi: inv(W), rest, def }; EV.lats.set(o.id, L);
    for (const m of o.mods || []) if (m.on !== false && m.type === 'armature') deformArm(def, o.wg, m, W, EV);
  }

  /* ---------- Objets dessin ---------- */
  RG.frameAt = (L, f) => { let r = null; for (const fr of L.frames) if (fr.f <= f && (!r || fr.f > r.f)) r = fr; return r; };
  RG.timeFrame = (P, o, f, EV) => {
    const m = (o.mods || []).find(x => x.type === 'time' && x.on !== false); if (!m) return f;
    const mode = m.mode || 'fixed', key = `m|${o.id}|${m.id}|`;
    if (mode === 'fixed') return Math.round(EV ? ovr(EV, key + 'frame', m.frame) : m.frame);
    const s = m.fs ?? P.start, e = Math.max(s, m.fe ?? P.end), len = e - s + 1, x = f + (EV ? ovr(EV, key + 'off', m.off || 0) : m.off || 0) - s;
    if (mode === 'normal') return m.loop !== false ? s + ((x % len) + len) % len : x + s;
    if (mode === 'reverse') return e - (((x % len) + len) % len);
    const per = Math.max(1, 2 * len - 2), q = ((x % per) + per) % per; return s + (q < len ? q : per - q);
  };
  const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  const vnoise = x => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return (hash(i) * (1 - u) + hash(i + 1) * u) * 2 - 1; };
  function evalGP(P, o, f, EV) {
    const W = worldOf(o, EV), tf = RG.timeFrame(P, o, f, EV), out = [], restMode = EV.restIds && EV.restIds.has(o.id);
    for (const L of o.layers) {
      const fr = RG.frameAt(L, tf); if (!fr) { out.push({ L, s: [] }); continue; }
      let list = fr.s.map(s => ({ src: s, p: s.p.slice(), pr: s.pr, w: s.w, m: s.m, c: s.c, nl: s.nl, a: 1, tint: null, tf: 0, wg: s.wg }));
      for (const m of o.mods || []) {
        if (m.on === false) continue; const mk = `m|${o.id}|${m.id}|`;
        if (m.type === 'mirror') {
          const add = [];
          for (const s of list) {
            const mk2 = (fx, fy) => { const p = s.p.slice(); for (let i = 0; i < p.length; i += 2) { if (fx) p[i] = -p[i]; if (fy) p[i + 1] = -p[i + 1]; } const wg = {}; for (const g in s.wg || {}) wg[RG.flipName(g)] = s.wg[g]; return { ...s, p, wg, mir: true }; };
            if (m.x) add.push(mk2(true, false)); if (m.y) add.push(mk2(false, true)); if (m.x && m.y) add.push(mk2(true, true));
          }
          list = list.concat(add);
        } else if (restMode) continue;
        else if (m.type === 'armature') for (const s of list) deformArm(s.p, s.wg, m, W, EV);
        else if (m.type === 'lattice') for (const s of list) deformLat(s.p, s.wg, m, W, EV);
        else if (m.type === 'noise') { const step = Math.max(1, m.step | 0), seed = (m.seed || 1) * 17.13 + Math.floor(f / step) * 7.77, a = ovr(EV, mk + 'amt', m.amt); list.forEach((s, si) => { const p = s.p; for (let i = 0; i < p.length; i += 2) { const t = i / 2 * (m.sc || 0.15) + si * 3.1; p[i] += vnoise(t + seed) * a; p[i + 1] += vnoise(t + seed + 91.7) * a; } }); }
        else if (m.type === 'thick') { const k = ovr(EV, mk + 'k', m.k); list.forEach(s => (s.w *= k)); }
        else if (m.type === 'opacity') { const k = ovr(EV, mk + 'k', m.k); list.forEach(s => (s.a *= clamp(k, 0, 1))); }
        else if (m.type === 'tint') { const k = ovr(EV, mk + 'k', m.k); list.forEach(s => { s.tint = m.color; s.tf = clamp(k, 0, 1); }); }
      }
      out.push({ L, s: list });
    }
    return out;
  }
  function evalImg(o, EV) {
    if (!o.mesh || EV.restIds && EV.restIds.has(o.id)) return null;
    const W = worldOf(o, EV), pts = RG.meshRest(o);
    for (const m of o.mods || []) { if (m.on === false) continue; if (m.type === 'armature') deformArm(pts, o.wg, m, W, EV); else if (m.type === 'lattice') deformLat(pts, o.wg, m, W, EV); }
    return pts;
  }
  RG.meshRest = o => { const c = o.mesh.c, r = o.mesh.r, out = []; for (let j = 0; j <= r; j++) for (let i = 0; i <= c; i++) out.push(-o.px + o.w * i / c, -o.py + o.h * j / r); return out; };

  /* ======================= Rendu ======================= */
  const colCache = new Map();
  const rgb = h => { let c = colCache.get(h); if (!c) { const x = PA.hexToRgb(h || '#000000'); c = [x.r, x.g, x.b]; colCache.set(h, c); } return c; };
  const css = (h, a, tint, tf) => { let [r, g, b] = rgb(h); if (tint && tf) { const t = rgb(tint); r += (t[0] - r) * tf; g += (t[1] - g) * tf; b += (t[2] - b) * tf; } return `rgba(${r | 0},${g | 0},${b | 0},${a})`; };
  const pool = [];
  RG.tmp = (i, w, h) => { let c = pool[i]; if (!c) c = pool[i] = document.createElement('canvas'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, w, h); return c; };
  function polyPath(c, p, closed) { c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); if (closed) c.closePath(); }
  function varLine(c, p, pr, w, closed) {
    const n = p.length >> 1; c.beginPath();
    const rad = i => Math.max(0.05, w * (pr[i] ?? 1) / 2);
    for (let i = 0; i < n; i++) { const r = rad(i); c.moveTo(p[2 * i] + r, p[2 * i + 1]); c.arc(p[2 * i], p[2 * i + 1], r, 0, 2 * PI); }
    const seg = (i, j) => {
      const x0 = p[2 * i], y0 = p[2 * i + 1], x1 = p[2 * j], y1 = p[2 * j + 1], dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy); if (l < 1e-6) return;
      const nx = -dy / l, ny = dx / l, r0 = rad(i), r1 = rad(j);
      let q = [x0 + nx * r0, y0 + ny * r0, x1 + nx * r1, y1 + ny * r1, x1 - nx * r1, y1 - ny * r1, x0 - nx * r0, y0 - ny * r0];
      let ar = 0; for (let k = 0; k < 8; k += 2) { const kk = (k + 2) % 8; ar += q[k] * q[kk + 1] - q[kk] * q[k + 1]; }
      if (ar < 0) q = [q[6], q[7], q[4], q[5], q[2], q[3], q[0], q[1]];
      c.moveTo(q[0], q[1]); c.lineTo(q[2], q[3]); c.lineTo(q[4], q[5]); c.lineTo(q[6], q[7]); c.closePath();
    };
    for (let i = 0; i < n - 1; i++) seg(i, i + 1); if (closed && n > 2) seg(n - 1, 0);
    c.fill('nonzero');
  }
  RG.drawStrokes = (c, o, list, a = 1, solid = null) => {
    for (const s of list) {
      const n = s.p.length >> 1; if (!n) continue; const mat = o.mats[s.m] || o.mats[0]; if (!mat) continue; const al = a * (s.a ?? 1);
      if (mat.fo && n > 2) { c.fillStyle = solid || css(mat.fc, (mat.fa ?? 1) * al, s.tint, s.tf); polyPath(c, s.p, true); c.fill(); }
      if (mat.so && !s.nl) {
        const col = solid || css(mat.sc, (mat.sa ?? 1) * al, s.tint, s.tf); let mn = Infinity, mx = -Infinity; for (const v of s.pr) { if (v < mn) mn = v; if (v > mx) mx = v; }
        if (n === 1) { c.fillStyle = col; c.beginPath(); c.arc(s.p[0], s.p[1], Math.max(0.3, s.w * (s.pr[0] ?? 1) / 2), 0, 2 * PI); c.fill(); continue; }
        if (mx - mn < 0.06) { c.strokeStyle = col; c.lineWidth = Math.max(0.1, s.w * mx); c.lineCap = 'round'; c.lineJoin = 'round'; polyPath(c, s.p, s.c); c.stroke(); }
        else { c.fillStyle = col; varLine(c, s.p, s.pr, s.w, s.c); }
      }
    }
  };
  const imgCache = new Map();
  RG.imgCache = imgCache;
  RG.loadImages = async P => {
    for (const o of P.objs) if (o.kind === 'img' && o.key && !imgCache.has(o.key)) { try { const b = await PA.DB.get('cells', o.key); if (b) { const url = URL.createObjectURL(b); imgCache.set(o.key, await PA.loadImage(url)); } } catch (e) { console.warn(e); } }
    if (P.ref && P.ref.key && !imgCache.has(P.ref.key)) { try { const b = await PA.DB.get('cells', P.ref.key); if (b) imgCache.set(P.ref.key, await PA.loadImage(URL.createObjectURL(b))); } catch (e) { } }
  };
  RG.depthOf = (o, EV) => {
    let z = (o.z || 0) + (o.front ? 1e6 : 0); const zb = o.zb;
    if (zb && zb.arm) { const A = EV.arms.get(zb.arm), e = A && A.bones.get(zb.bone); if (e) z += e.lzw; }
    return z;
  };
  function drawImg(c, o, EV, V, a) {
    const img = imgCache.get(o.key); if (!img) return; const W = mul(V, worldOf(o, EV)), al = a * (o.op ?? 1);
    c.save(); c.globalAlpha = al;
    const pts = EV.imgs.get(o.id);
    if (!pts) { c.setTransform(...W); c.drawImage(img, -o.px, -o.py, o.w, o.h); c.restore(); return; }
    const cc = o.mesh.c, rr = o.mesh.r, sx = img.width / o.w, sy = img.height / o.h, rest = RG.meshRest(o);
    // pièce qui suit un seul os (ou ne bouge pas) : la grille n'est qu'une transformation affine → une seule image, sans coutures
    {
      const n = rest.length, i1 = cc * 2, i2 = rr * (cc + 1) * 2;
      const du = rest[i1] - rest[0], dv = rest[i2 + 1] - rest[1];
      if (du && dv) {
        const a = (pts[i1] - pts[0]) / du, b = (pts[i1 + 1] - pts[1]) / du, cq = (pts[i2] - pts[0]) / dv, dq = (pts[i2 + 1] - pts[1]) / dv;
        const ex = pts[0] - a * rest[0] - cq * rest[1], ey = pts[1] - b * rest[0] - dq * rest[1];
        let ok = true; for (let k = 0; k < n && ok; k += 2) ok = Math.abs(a * rest[k] + cq * rest[k + 1] + ex - pts[k]) < 0.05 && Math.abs(b * rest[k] + dq * rest[k + 1] + ey - pts[k + 1]) < 0.05;
        if (ok) { c.setTransform(...W); c.transform(a, b, cq, dq, ex, ey); c.drawImage(img, -o.px, -o.py, o.w, o.h); c.restore(); return; }
      }
    }
    const gpx = 0.6 / Math.sqrt(Math.abs(W[0] * W[3] - W[1] * W[2]) || 1);
    const tri = (a1, b1, c1) => {
      const u0 = (rest[a1] + o.px) * sx, v0 = (rest[a1 + 1] + o.py) * sy, u1 = (rest[b1] + o.px) * sx, v1 = (rest[b1 + 1] + o.py) * sy, u2 = (rest[c1] + o.px) * sx, v2 = (rest[c1 + 1] + o.py) * sy;
      const x0 = pts[a1], y0 = pts[a1 + 1], x1 = pts[b1], y1 = pts[b1 + 1], x2 = pts[c1], y2 = pts[c1 + 1];
      const d = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0); if (Math.abs(d) < 1e-9) return;
      const A2 = ((x1 - x0) * (v2 - v0) - (x2 - x0) * (v1 - v0)) / d, B2 = ((y1 - y0) * (v2 - v0) - (y2 - y0) * (v1 - v0)) / d;
      const C2 = ((x2 - x0) * (u1 - u0) - (x1 - x0) * (u2 - u0)) / d, D2 = ((y2 - y0) * (u1 - u0) - (y1 - y0) * (u2 - u0)) / d;
      const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3, g = gpx;
      const ex = (x, y) => { const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1; return [x + dx / l * g, y + dy / l * g]; };
      c.save(); c.setTransform(...W); c.beginPath(); const p0 = ex(x0, y0), p1 = ex(x1, y1), p2 = ex(x2, y2); c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]); c.lineTo(p2[0], p2[1]); c.closePath(); c.clip();
      c.transform(A2, B2, C2, D2, x0 - A2 * u0 - C2 * v0, y0 - B2 * u0 - D2 * v0); c.drawImage(img, 0, 0); c.restore();
    };
    for (let j = 0; j < rr; j++) for (let i = 0; i < cc; i++) { const a0 = (j * (cc + 1) + i) * 2, b0 = a0 + 2, c0 = a0 + (cc + 1) * 2, d0 = c0 + 2; tri(a0, b0, d0); tri(a0, d0, c0); }
    c.restore();
  }
  function drawGP(c, o, EV, V, a, solid) {
    const layers = EV.gp.get(o.id); if (!layers) return; const W = mul(V, worldOf(o, EV)), oa = a * (o.op ?? 1);
    const cw = c.canvas.width, ch = c.canvas.height;
    for (let li = 0; li < o.layers.length; li++) {
      const L = o.layers[li], ev = layers[li]; if (!ev || L.hide || !ev.s.length) continue;
      const lop = (EV.ov.get(`l|${o.id}|${L.id}|op`) ?? L.op ?? 1) * oa; if (EV.ov.get(`l|${o.id}|${L.id}|hide`) > 0.5) continue;
      const masked = L.mask && L.mask.ids && L.mask.ids.length;
      if (!masked && lop >= 0.999 && (!L.blend || L.blend === 'source-over')) { c.setTransform(...W); RG.drawStrokes(c, o, ev.s, 1, solid); continue; }
      const A = RG.tmp(0, cw, ch), ac = A.getContext('2d'); ac.setTransform(...W); RG.drawStrokes(ac, o, ev.s, 1, solid);
      if (masked) {
        const M = RG.tmp(1, cw, ch), mc = M.getContext('2d'); mc.setTransform(...W);
        for (const id of L.mask.ids) { const mi = o.layers.findIndex(x => x.id === id); if (mi >= 0 && layers[mi]) RG.drawStrokes(mc, o, layers[mi].s, 1, '#000'); }
        ac.setTransform(1, 0, 0, 1, 0, 0); ac.globalCompositeOperation = L.mask.inv ? 'destination-out' : 'destination-in'; ac.drawImage(M, 0, 0); ac.globalCompositeOperation = 'source-over';
      }
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = clamp(lop, 0, 1); c.globalCompositeOperation = L.blend || 'source-over'; c.drawImage(A, 0, 0); c.restore();
    }
  }
  RG.drawObject = (c, o, EV, V, a = 1, solid = null) => { if (o.kind === 'gp') drawGP(c, o, EV, V, a, solid); else if (o.kind === 'img') drawImg(c, o, EV, V, a); };
  const bgCache = { key: '', c: null };
  RG.drawScene = (c, P, EV, V, o = {}) => {
    // fond (zone de l'image)
    c.save(); c.setTransform(...V);
    if (!o.transparent) {
      const bg = P.bg || { type: 'color', color: '#ffffff' };
      if (bg.type === 'color') { c.fillStyle = bg.color; c.fillRect(0, 0, P.w, P.h); }
      else if (bg.type !== 'transparent') {
        const key = JSON.stringify(bg) + P.w + 'x' + P.h; if (bgCache.key !== key) { const cv = PA.makeCanvas(Math.min(P.w, 1600), Math.min(P.h, 1600 * P.h / P.w)); PA.paintBackground(cv.getContext('2d'), cv.width, cv.height, bg); bgCache.key = key; bgCache.c = cv; }
        c.drawImage(bgCache.c, 0, 0, P.w, P.h);
      }
    }
    if (o.ref && P.ref && P.ref.on !== false) { const im = imgCache.get(P.ref.key); if (im) { c.globalAlpha = P.ref.op ?? 0.35; const r = P.ref; c.drawImage(im, r.x ?? 0, r.y ?? 0, (r.w ?? im.width), (r.h ?? im.height)); c.globalAlpha = 1; } }
    c.restore();
    const list = P.objs.filter(x => (x.kind === 'gp' || x.kind === 'img') && !x.hide && !(o.skip && o.skip.has(x.id)));
    const dz = new Map(list.map((x, i) => [x.id, RG.depthOf(x, EV) + i * 1e-6]));
    list.sort((p, q) => dz.get(p.id) - dz.get(q.id));
    for (const x of list) { c.save(); RG.drawObject(c, x, EV, V, o.alpha ?? 1, o.solid || null); c.restore(); }
    c.setTransform(1, 0, 0, 1, 0, 0);
  };

  /* ======================= Formes personnalisées des os (repère : x à droite, y vers la queue) ======================= */
  const circ = (r, n = 40, cx = 0, cy = 0, sx = 1) => { const p = []; for (let i = 0; i < n; i++) { const a = i / n * 2 * PI; p.push(cx + Math.cos(a) * r * sx, cy + Math.sin(a) * r); } return p; };
  const arc = (cx, cy, r, a0, a1, n = 16) => { const p = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; p.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } return p; };
  RG.SHAPES = {
    circle: ['Cercle', [[circ(1), 1]]],
    ring: ['Anneau', [[circ(1), 1], [circ(0.78), 1]]],
    square: ['Carré', [[[-1, -1, 1, -1, 1, 1, -1, 1], 1]]],
    diamond: ['Losange', [[[0, 1, 1, 0, 0, -1, -1, 0], 1]]],
    oval: ['Ovale', [[circ(0.55, 40, 0, 0, 2), 1]]],
    eye: ['Œil', [[[-1, 0, -0.5, 0.45, 0, 0.55, 0.5, 0.45, 1, 0, 0.5, -0.38, 0, -0.48, -0.5, -0.38], 1], [circ(0.28, 20), 1]]],
    face: ['Visage', [[circ(1), 1], [circ(0.12, 14, -0.36, 0.28), 1], [circ(0.12, 14, 0.36, 0.28), 1], [arc(0, 0.1, 0.5, -2.4, -0.74), 0]]],
    mouth: ['Bouche', [[[-1, 0, -0.5, 0.35, 0, 0.2, 0.5, 0.35, 1, 0, 0.5, -0.45, 0, -0.55, -0.5, -0.45], 1], [[-1, 0, 1, 0], 0]]],
    brow: ['Sourcil', [[[-1, -0.25, -0.5, 0.25, 0.2, 0.35, 1, 0.05, 0.9, -0.12, 0.2, 0.12, -0.5, 0.05, -1, -0.25], 1]]],
    arrows: ['Flèches', [[[0, 1, 0.3, 0.7, 0.1, 0.7, 0.1, 0.1, 0.7, 0.1, 0.7, 0.3, 1, 0, 0.7, -0.3, 0.7, -0.1, 0.1, -0.1, 0.1, -0.7, 0.3, -0.7, 0, -1, -0.3, -0.7, -0.1, -0.7, -0.1, -0.1, -0.7, -0.1, -0.7, -0.3, -1, 0, -0.7, 0.3, -0.7, 0.1, -0.1, 0.1, -0.1, 0.7, -0.3, 0.7], 1]]],
    cross: ['Croix', [[[-1, 0, 1, 0], 0], [[0, -1, 0, 1], 0]]],
    hand: ['Main', [[[-0.6, -1, 0.6, -1, 0.7, 0.2, 1, 0.9, 0.55, 0.9, 0.35, 0.45, 0.2, 1, -0.15, 1, -0.25, 0.45, -0.6, 0.85, -0.9, 0.6, -0.7, 0.1], 1]]],
    foot: ['Pied', [[[-0.5, -1, 0.5, -1, 0.55, 0.4, 1, 0.75, 1, 1, -0.5, 1], 1]]],
    triangle: ['Triangle', [[[0, 1, 0.87, -0.5, -0.87, -0.5], 1]]]
  };
  /* Matrice d'une forme personnalisée : à la tête de l'os, orientée comme l'os, taille = longueur × échelle */
  RG.shapeMatrix = (e, b) => { const s = e.len * (b.shs || 1); return mul(mul(e.P, Rc(-(b.shr || 0) * D2R)), [s, 0, 0, s, 0, 0]); };
  RG.BCOL = [null, '#e5484d', '#f5a524', '#f2d33a', '#3ddc97', '#35c4d8', '#4f8ef7', '#a37cf0', '#f06ab8'];
})(window.PA);
