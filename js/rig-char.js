/* Pixanim – Rig 2D : personnage d'exemple « Awa », dessiné et riggé par programme (création originale).
   Tête : cheveux, chignon et mèches à ressort, oreilles et boucles (profondeur), yeux (blanc, iris masqué, paupières),
   sourcils sur treillis, nez, bouche à 9 dessins (dents, langue) pilotée par un os, menton ; contrôle du visage avec
   Limite de distance + contraintes Action (4 actions) ; corps : bras en IK avec pôles, jambes en os souples avec Étirer vers. */
'use strict';
(function (PA) {
  const RG = PA.RG, { mul, inv, frame } = RG.M;
  const C = { skin: '#a0613f', line: '#2b1b17', hair: '#231815', white: '#fbf7f2', iris: '#5a3420', pupil: '#1a0f0a', lips: '#8c4339', mouth: '#4a1219', teeth: '#fffaf5', tongue: '#d9707e', tunic: '#ff7a45', teal: '#1aa39a', pants: '#2d3e5c', shoe: '#3b2620', gold: '#e5a823' };

  /* ---------- Géométrie ---------- */
  const cr = (pts, closed, n = 6) => { // Catmull-Rom : liste de [x,y] → tableau plat lissé
    const out = [], L = pts.length, P = i => closed ? pts[(i + L) % L] : pts[Math.max(0, Math.min(L - 1, i))];
    const segs = closed ? L : L - 1;
    for (let i = 0; i < segs; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        out.push(0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3));
      }
    }
    if (!closed) out.push(pts[L - 1][0], pts[L - 1][1]);
    return out.map(v => Math.round(v * 100) / 100);
  };
  const ell = (cx, cy, rx, ry, n = 36, rot = 0) => { const o = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, x = Math.cos(a) * rx, y = Math.sin(a) * ry; o.push(cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)); } return o.map(v => Math.round(v * 100) / 100); };
  const line = (pts, step = 8) => { // rééchantillonne une polyligne tous les « step » px
    const o = [pts[0][0], pts[0][1]];
    for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], d = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(d / step)); for (let k = 1; k <= n; k++) o.push(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n); }
    return o.map(v => Math.round(v * 100) / 100);
  };
  const S = (p, w, m, c = false, nl = false, pr = null) => { const s = RG.stroke(p, w, m, c, pr); s.nl = nl; return s; };
  const taper = (n, a = 0.35, b = 1, c = 0.35) => Array.from({ length: n }, (_, i) => { const t = i / Math.max(1, n - 1); return t < 0.5 ? a + (b - a) * (t / 0.5) : b + (c - b) * ((t - 0.5) / 0.5); });
  const ribbon = (center, w0, w1) => { // forme pleine effilée autour d'une ligne médiane [x,y]
    const p = cr(center, false, 6), n = p.length / 2, L = [], R = [];
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = p[2 * b] - p[2 * a], dy = p[2 * b + 1] - p[2 * a + 1], l = Math.hypot(dx, dy) || 1, t = i / (n - 1), w = (w0 + (w1 - w0) * t) / 2 * Math.sin(Math.min(1, (t + 0.08) / 0.2) * Math.PI / 2); L.push(p[2 * i] - dy / l * w, p[2 * i + 1] + dx / l * w); R.unshift(p[2 * i] + dy / l * w, p[2 * i + 1] - dx / l * w); }
    for (let i = 0; i < R.length; i += 2) L.push(R[i], R[i + 1]); return L.map(v => Math.round(v * 100) / 100);
  };
  const mats = list => list.map(([n, sc, fc, so, fo]) => RG.mat(n, sc, fc, so, fo));
  const L = (o, name, strokes, f = 1) => { const l = RG.layer(name); l.frames = [{ f, s: strokes }]; o.layers.push(l); return l; };
  const weigh = (o, layer, group, fn = () => 1) => { // poids d'un groupe sur les points d'un calque (fn(x,y) → poids)
    if (!o.groups.includes(group)) o.groups.push(group);
    for (const l of o.layers) if (!layer || l.name === layer) for (const fr of l.frames) for (const s of fr.s) { const a = s.p.length >> 1, w = s.wg[group] || new Array(a).fill(0); for (let i = 0; i < a; i++) w[i] = Math.round(Math.max(w[i], fn(s.p[2 * i], s.p[2 * i + 1])) * 1000) / 1000; s.wg[group] = w; }
  };

  /* ---------- Bouches : 9 dessins (A à H + X, convention Rhubarb) ---------- */
  const MOUTH = { A: { w: 66, h: 0 }, B: { w: 76, h: 12, top: 1, bot: 1 }, C: { w: 74, h: 26, top: 1, tg: 'd' }, D: { w: 82, h: 44, top: 1, tg: 'd' }, E: { w: 56, h: 32, rd: 0.7, tg: 'd' }, F: { w: 36, h: 18, rd: 1 }, G: { w: 70, h: 10, top: 1, gv: 1 }, H: { w: 72, h: 30, top: 1, tg: 'u' }, X: { w: 62, h: 0, sm: 3 } };
  function mouthLayers(o, cx, cy) {
    const names = ['levres', 'interieur', 'dents', 'langue', 'contour'], frames = names.map(() => []);
    RG.VORDER.forEach((v, k) => {
      const m = MOUTH[v], w = m.w, h = m.h, hw = w / 2, up = h / 2, sm = m.sm || 0, f = k + 1;
      const outer = cr([[-hw, -sm], [-hw * 0.5, -8 - up], [-6, -9 - up], [0, -6 - up], [6, -9 - up], [hw * 0.5, -8 - up], [hw, -sm], [hw * 0.5, 9 + up], [0, 11 + up], [-hw * 0.5, 9 + up]], true, 5).map((q, i) => q + (i % 2 ? cy : cx));
      frames[0].push({ f, s: [S(outer, 2, 2, true, true)] });
      let open = [];
      if (h > 0) { const rx = (hw - 7) + ((up + 4) - (hw - 7)) * (m.rd || 0) * 0.6; open = ell(cx, cy, rx, up, 32); }
      frames[1].push({ f, s: open.length ? [S(open, 2, 3, true, true)] : [] });
      const teeth = [];
      if (m.top) { const y0 = cy - up - 3, y1 = cy - up + Math.min(10, h * (m.gv ? 1.2 : 0.4)), x = hw - 9; teeth.push(S([cx - x, y0, cx + x, y0, cx + x, y1, cx - x, y1], 1, 4, true, true)); }
      if (m.bot) { const y0 = cy + up - 6, y1 = cy + up + 3, x = hw - 12; teeth.push(S([cx - x, y0, cx + x, y0, cx + x, y1, cx - x, y1], 1, 4, true, true)); }
      frames[2].push({ f, s: teeth });
      const tg = m.tg === 'd' ? [S(ell(cx, cy + up - 1, w * 0.26, Math.max(6, h * 0.3), 24), 1, 5, true, true)] : m.tg === 'u' ? [S(ell(cx, cy - up + 10, w * 0.2, 10, 24), 1, 5, true, true)] : [];
      frames[3].push({ f, s: tg });
      const ct = [S(outer, 2.6, 0, true)];
      if (h > 0) ct.push(S(open.concat(open.slice(0, 2)), 2.4, 0, false));
      else ct.push(S(cr([[-hw + 4, -sm + 1], [0, 3], [hw - 4, -sm + 1]], false, 8).map((q, i) => q + (i % 2 ? cy : cx)), 3.2, 0, false, false, taper(17, 0.4, 1, 0.4)));
      frames[4].push({ f, s: ct });
    });
    o.layers = names.map((n, i) => { const l = RG.layer(n); l.frames = frames[i]; return l; });
    o.layers[2].mask = { inv: false, ids: [o.layers[1].id] }; o.layers[3].mask = { inv: false, ids: [o.layers[1].id] };
  }

  RG.template = () => {
    const P = RG.project({ name: 'Awa – personnage riggé', w: 1080, h: 1350, fps: 24 });
    P.end = 96; P.bg = { type: 'color', color: '#f6efe6' };
    const A = RG.arm('Squelette', 540, 0); A.disp = 'octa'; P.objs.push(A);
    const colls = { ctrl: { id: PA.uid(), name: 'Contrôles', vis: true }, face: { id: PA.uid(), name: 'Visage (mécanique)', vis: false }, body: { id: PA.uid(), name: 'Corps', vis: true } };
    A.colls = [colls.ctrl, colls.face, colls.body];
    const B = {}, bone = (name, h, t, parent = null, conn = false, o = {}) => { const b = RG.bone(name, h, t, parent ? B[parent].id : null, conn); Object.assign(b, o); if (!o.coll) b.coll = colls.body.id; A.bones.push(b); B[name] = b; return b; };
    const ctl = { deform: false, coll: colls.ctrl.id, color: 3 }, face = { coll: colls.face.id, color: 5 };
    /* --- os du corps --- */
    bone('racine', [0, 1300], [0, 1255], null, false, { ...ctl, shape: 'arrows', shs: 2.4, color: 2 });
    bone('bassin', [0, 930], [0, 840], 'racine');
    bone('torse', [0, 840], [0, 680], 'bassin', true);
    bone('cou', [0, 680], [0, 600], 'torse', true);
    bone('tete', [0, 600], [0, 330], 'cou', true, { color: 6 });
    bone('menton', [0, 500], [0, 592], 'tete', false, face);
    bone('bouche', [0, 540], [0, 520], 'menton', false, { ...face, deform: false });
    bone('nez', [0, 478], [0, 445], 'tete', false, face);
    bone('cheveux', [0, 292], [0, 252], 'tete', false, face);
    bone('chignon', [0, 262], [0, 160], 'tete', false, { ...face, cons: [RG.con('spring', { k: 0.12, d: 0.3 })] });
    for (const [s, sd] of [[1, 'G'], [-1, 'D']]) {
      bone('oeil.' + sd, [62 * s, 420], [62 * s, 396], 'tete', false, face);
      bone('paupiere.' + sd, [62 * s, 403], [62 * s, 383], 'oeil.' + sd, false, { ...face, cons: [RG.con('limitLoc', { minY: -34, maxY: 3 })] });
      bone('iris.' + sd, [62 * s, 420], [62 * s, 406], 'oeil.' + sd, false, face);
      bone('sourcil_int.' + sd, [34 * s, 376], [34 * s, 352], 'tete', false, { ...face, coll: colls.ctrl.id, shape: 'circle', shs: 0.32, color: 4 });
      bone('sourcil_ext.' + sd, [100 * s, 368], [100 * s, 344], 'tete', false, { ...face, coll: colls.ctrl.id, shape: 'circle', shs: 0.32, color: 4 });
      bone('oreille.' + sd, [166 * s, 440], [166 * s, 414], 'tete', false, face);
      bone('boucle.' + sd, [168 * s, 478], [168 * s, 528], 'oreille.' + sd, false, { ...face, cons: [RG.con('spring', { k: 0.18, d: 0.12, g: 0.6 })] });
      bone('meche.' + sd, [150 * s, 322], [168 * s, 470], 'tete', false, { ...face, cons: [RG.con('spring', { k: 0.22, d: 0.22 })] });
      bone('epaule.' + sd, [30 * s, 684], [120 * s, 690], 'torse');
      bone('bras.' + sd, [120 * s, 690], [160 * s, 800], 'epaule.' + sd, true, { ikMin: -170, ikMax: 170 });
      bone('avant_bras.' + sd, [160 * s, 800], [185 * s, 915], 'bras.' + sd, true);
      bone('main.' + sd, [185 * s, 915], [190 * s, 962], 'avant_bras.' + sd, true);
      bone('ik_main.' + sd, [185 * s, 915], [185 * s, 955], 'racine', false, { ...ctl, shape: 'circle', shs: 0.62, color: 1 });
      bone('pole_coude.' + sd, [262 * s, 790], [262 * s, 770], 'racine', false, { ...ctl, shape: 'diamond', shs: 0.7, color: 1 });
      bone('poignee_hanche.' + sd, [55 * s, 900], [55 * s, 945], 'bassin', false, { deform: false, coll: colls.ctrl.id, color: 7 });
      bone('jambe.' + sd, [55 * s, 945], [55 * s, 1215], 'poignee_hanche.' + sd, true, { segs: 10, hs: { type: 'abs', bone: B['poignee_hanche.' + sd].id }, he: { type: 'abs', bone: null } });
      bone('poignee_pied.' + sd, [55 * s, 1215], [55 * s, 1245], 'racine', false, { ...ctl, shape: 'square', shs: 0.9, color: 7 });
      B['jambe.' + sd].he.bone = B['poignee_pied.' + sd].id;
      B['jambe.' + sd].cons.push(RG.con('stretch', { target: B['poignee_pied.' + sd].id }));
      bone('pied.' + sd, [55 * s, 1245], [92 * s, 1262], 'poignee_pied.' + sd, true);
      B['avant_bras.' + sd].cons.push(RG.con('ik', { target: B['ik_main.' + sd].id, pole: B['pole_coude.' + sd].id, len: 2 }));
    }
    /* --- contrôles du visage --- */
    bone('base_visage', [300, 330], [300, 300], 'tete', false, { ...ctl, shape: 'circle', shs: 2, color: 8 });
    bone('ctrl_visage', [300, 330], [300, 300], 'tete', false, { ...ctl, shape: 'face', shs: 1, color: 3 });
    B.ctrl_visage.cons.push(RG.con('limitDist', { target: B.base_visage.id, dist: 60, mode: 'inside' }));
    bone('ctrl_yeux', [0, 420], [0, 340], 'tete', false, { ...ctl, shape: 'oval', shs: 1.4, color: 5 });
    B.ctrl_yeux.cons.push(RG.con('limitLoc', { minX: -14, maxX: 14, minY: -8, maxY: 8 }));
    bone('ctrl_cligne', [300, 470], [300, 440], 'tete', false, { ...ctl, shape: 'eye', shs: 1, color: 5 });
    B.ctrl_cligne.cons.push(RG.con('limitLoc', { minX: 0, maxX: 0, minY: -34, maxY: 0 }));
    bone('ctrl_bouche', [300, 580], [300, 550], 'tete', false, { ...ctl, shape: 'mouth', shs: 1, color: 2 });
    B.ctrl_bouche.cons.push(RG.con('limitScale', { min: 1, max: 9 }));
    for (const sd of ['G', 'D']) B['iris.' + sd].cons.push(RG.con('copyLoc', { target: B.ctrl_yeux.id, space: 'local' }));

    /* ---------- Dessins ---------- */
    const gp = (name, z, ms) => { const o = RG.gp(name); o.t.x = 0; o.t.y = 0; o.parent = { id: A.id, inv: null }; o.z = z; o.layers = []; o.mats = mats(ms); o.mods.push(RG.mod('armature', { obj: A.id })); P.objs.push(o); return o; };
    // Chignon (derrière la tête)
    const bun = gp('Chignon', 0.5, [['Contour', C.line, C.hair, true, true], ['Attache', C.line, C.teal, true, true]]);
    L(bun, 'chignon', [S(ell(0, 190, 82, 76, 44), 4, 0, true), S(cr([[-50, 150], [-10, 128], [40, 150]], false, 8), 2.5, 0, false, false), S(cr([[-56, 205], [0, 232], [52, 200]], false, 8), 2.5, 0)]);
    L(bun, 'attache', [S(cr([[-36, 255], [0, 250], [36, 255], [34, 272], [0, 268], [-34, 272]], true, 4), 3, 1, true)]);
    weigh(bun, 'chignon', 'chignon'); weigh(bun, 'attache', 'tete');
    // Corps (cou, tunique, jambes, pieds)
    const body = gp('Corps', 1, [['Contour', C.line, C.line, true, false], ['Peau', C.skin, C.skin, true, false], ['Tunique', C.line, C.tunic, true, true], ['Motif', C.teal, C.teal, true, false], ['Pantalon', C.pants, C.pants, true, false], ['Chaussure', C.line, C.shoe, true, true]]);
    const leg = s => line([[55 * s, 940], [55 * s, 1080], [55 * s, 1222]], 7);
    L(body, 'jambes', [S(leg(1), 50, 0), S(leg(1), 42, 4), S(leg(-1), 50, 0), S(leg(-1), 42, 4), S(ell(80, 1248, 42, 20, 32), 4, 5, true), S(ell(-80, 1248, 42, 20, 32), 4, 5, true)]);
    L(body, 'cou', [S(line([[0, 560], [0, 700]], 7), 72, 0), S(line([[0, 560], [0, 700]], 7), 64, 1)]);
    const tunic = cr([[-60, 682], [0, 690], [60, 682], [118, 694], [126, 760], [112, 880], [138, 978], [0, 990], [-138, 978], [-112, 880], [-126, 760], [-118, 694]], true, 6);
    const zig = (y, n = 9) => { const o = []; for (let i = 0; i <= n; i++) o.push([-112 + 224 * i / n, y + (i % 2 ? 12 : -12)]); return line(o, 7); };
    L(body, 'tunique', [S(tunic, 4, 2, true), S(zig(820), 6, 3), S(zig(905, 10), 6, 3), S(cr([[-42, 684], [0, 748], [42, 684]], false, 8), 9, 3)]);
    RG.autoWeights(P, body, A, 'auto', { only: ['bassin', 'torse', 'cou', 'tete', 'jambe.G', 'jambe.D', 'pied.G', 'pied.D'] });
    // Bras (devant)
    for (const [s, sd] of [[1, 'G'], [-1, 'D']]) {
      const arm = gp('Bras.' + sd, 7, [['Contour', C.line, C.line, true, false], ['Peau', C.skin, C.skin, true, false], ['Manche', C.tunic, C.tunic, true, false], ['Main', C.line, C.skin, true, true]]);
      const cl = line([[120 * s, 690], [160 * s, 800], [185 * s, 915]], 6), sl = line([[116 * s, 688], [138 * s, 742]], 6);
      L(arm, 'bras', [S(cl, 38, 0), S(cl, 30, 1)]);
      L(arm, 'manche', [S(sl, 50, 0), S(sl, 42, 2)]);
      L(arm, 'main', [S(ell(190 * s, 940, 22, 25, 30), 3.5, 3, true), S(ell(176 * s, 930, 8, 11, 16, 0.5 * s), 3, 3, true)]);
      RG.autoWeights(P, arm, A, 'auto', { only: ['epaule.' + sd, 'bras.' + sd, 'avant_bras.' + sd, 'main.' + sd] });
    }
    // Oreilles + boucles (profondeur liée à l'os de l'oreille)
    for (const [s, sd] of [[1, 'G'], [-1, 'D']]) {
      const ear = gp('Oreille.' + sd, 2.5, [['Oreille', C.line, C.skin, true, true], ['Pli', C.line, C.line, true, false], ['Or', C.gold, C.gold, true, false]]);
      L(ear, 'oreille', [S(ell(166 * s, 440, 24, 38, 32, -0.12 * s), 3.5, 0, true)]);
      L(ear, 'pli', [S(cr([[160 * s, 418], [174 * s, 428], [172 * s, 452], [162 * s, 462]], false, 6), 2.5, 1)]);
      L(ear, 'boucle', [S(ell(170 * s, 505, 20, 22, 36).concat(ell(170 * s, 505, 20, 22, 36).slice(0, 2)), 5, 2), S(ell(170 * s, 527, 5, 5, 12), 4, 2, true)]);
      weigh(ear, 'oreille', 'oreille.' + sd); weigh(ear, 'pli', 'oreille.' + sd); weigh(ear, 'boucle', 'boucle.' + sd);
      ear.zb = { arm: A.id, bone: B['oreille.' + sd].id };
    }
    // Tête (forme du visage, menton pondéré 1 / 0,7 / 0,5)
    const head = gp('Tête', 3, [['Visage', C.line, C.skin, true, true], ['Joues', '#c9765a', '#c9765a', false, true]]);
    L(head, 'visage', [S(cr([[0, 238], [95, 250], [148, 310], [161, 400], [151, 482], [118, 550], [62, 594], [0, 608], [-62, 594], [-118, 550], [-151, 482], [-161, 400], [-148, 310], [-95, 250]], true, 6), 4.5, 0, true)]);
    L(head, 'joues', [S(ell(98, 505, 22, 12, 20), 1, 1, true, true), S(ell(-98, 505, 22, 12, 20), 1, 1, true, true)]).op = 0.35;
    weigh(head, null, 'menton', (x, y) => y < 505 ? 0 : y < 540 ? 0.5 : y < 570 ? 0.7 : 1);
    weigh(head, null, 'tete', (x, y) => y < 505 ? 1 : y < 540 ? 0.5 : y < 570 ? 0.3 : 0);
    // Yeux : blanc, iris (masqué par le blanc), paupière (masquée), cils, contour bas
    const eyes = gp('Yeux', 4, [['Blanc', C.white, C.white, false, true], ['Iris', C.iris, C.iris, false, true], ['Pupille', C.pupil, C.pupil, false, true], ['Reflet', '#ffffff', '#ffffff', false, true], ['Peau', C.skin, C.skin, false, true], ['Cils', C.line, C.line, true, false], ['Ligne', C.line, C.line, true, false]]);
    const eye = s => { const x = 62 * s, ic = x - 36 * s, oc = x + 36 * s; return { up: [[ic, 422], [x - 16 * s, 405], [x + 4 * s, 402], [x + 22 * s, 408], [oc, 418]], lo: [[oc, 418], [x + 18 * s, 432], [x - 2 * s, 436], [x - 20 * s, 431], [ic, 422]], x }; };
    const E = [eye(1), eye(-1)];
    L(eyes, 'blanc', E.map(e => S(cr(e.up.concat(e.lo.slice(1, -1)), true, 6), 1, 0, true, true)));
    const iris = L(eyes, 'iris', E.flatMap(e => [S(ell(e.x, 420, 15, 15, 28), 1, 1, true, true), S(ell(e.x, 420, 7.5, 7.5, 20), 1, 2, true, true), S(ell(e.x - 4, 415, 3.5, 3.5, 12), 1, 3, true, true)]));
    const lid = L(eyes, 'paupiere', E.map(e => S(cr(e.up.concat([[e.up[4][0], 370], [e.up[0][0], 370]]), true, 5), 1, 4, true, true)));
    L(eyes, 'cils', E.map(e => S(cr(e.up.concat([[e.up[4][0] + 9 * Math.sign(e.x), 410]]), false, 6), 5.5, 5, false, false, taper(31, 0.45, 1, 0.55))));
    L(eyes, 'ligne', E.map(e => S(cr(e.lo, false, 6), 2.2, 6, false, false, taper(25, 0.3, 1, 0.3))));
    iris.mask = { inv: false, ids: [eyes.layers[0].id] }; lid.mask = { inv: false, ids: [eyes.layers[0].id] };
    for (const [s, sd] of [[1, 'G'], [-1, 'D']]) {
      const side = x => Math.sign(x) === s ? 1 : 0;
      weigh(eyes, 'blanc', 'oeil.' + sd, side); weigh(eyes, 'ligne', 'oeil.' + sd, side);
      weigh(eyes, 'iris', 'iris.' + sd, side); weigh(eyes, 'paupiere', 'paupiere.' + sd, side); weigh(eyes, 'cils', 'paupiere.' + sd, side);
    }
    // Sourcils : déformés par deux treillis, eux-mêmes pondérés aux os des sourcils
    const brows = RG.gp('Sourcils'); brows.parent = { id: A.id }; brows.z = 4.5; brows.layers = []; brows.mats = mats([['Sourcil', C.line, C.line, false, true]]); P.objs.push(brows);
    L(brows, 'sourcils', [1, -1].map(s => S(ribbon([[28 * s, 382], [52 * s, 366], [78 * s, 362], [108 * s, 372]], 11, 3), 1, 0, true, true)));
    for (const [s, sd] of [[1, 'G'], [-1, 'D']]) {
      weigh(brows, null, 'sourcil.' + sd, x => Math.sign(x) === s ? 1 : 0);
      const lat = RG.lat('Treillis sourcil.' + sd, 68 * s, 372, 120, 44, 4, 2); lat.parent = { id: A.id }; lat.hide = true;
      lat.groups = ['sourcil_int.' + sd, 'sourcil_ext.' + sd];
      const xs = RG.latRest(lat).filter((v, i) => i % 2 === 0).map(x => (x + 68 * s) * s);
      lat.wg['sourcil_int.' + sd] = xs.map(x => Math.round(Math.max(0, Math.min(1, (100 - x) / 66)) * 100) / 100);
      lat.wg['sourcil_ext.' + sd] = xs.map(x => Math.round(Math.max(0, Math.min(1, (x - 34) / 66)) * 100) / 100);
      lat.mods.push(RG.mod('armature', { obj: A.id })); P.objs.push(lat);
      brows.mods.push(RG.mod('lattice', { obj: lat.id, grp: 'sourcil.' + sd }));
    }
    // Nez
    const nose = gp('Nez', 4.2, [['Trait', C.line, C.line, true, false]]);
    L(nose, 'nez', [S(cr([[-4, 438], [-10, 466], [-20, 486], [-8, 494]], false, 6), 3.2, 0, false, false, taper(19, 0.3, 1, 0.8)), S(cr([[8, 494], [20, 486]], false, 4), 3, 0)]);
    weigh(nose, null, 'nez');
    // Bouche : 9 dessins, décalage temporel en image fixe piloté par l'échelle X de « ctrl_bouche »
    const mouth = RG.gp('Bouche'); mouth.z = 4.3; mouth.mats = mats([['Contour', C.line, C.line, true, false], ['Inutilisé', C.line, C.line, true, false], ['Lèvres', C.lips, C.lips, false, true], ['Intérieur', C.mouth, C.mouth, false, true], ['Dents', C.teeth, C.teeth, false, true], ['Langue', C.tongue, C.tongue, false, true]]);
    mouthLayers(mouth, 0, 540);
    const bm = B.bouche, dl = Math.hypot(bm.tail[0] - bm.head[0], bm.tail[1] - bm.head[1]);
    mouth.parent = { id: A.id, bone: bm.id, inv: inv(frame(bm.head[0], bm.head[1], (bm.tail[0] - bm.head[0]) / dl, (bm.tail[1] - bm.head[1]) / dl)) };
    const tmod = RG.mod('time', { mode: 'fixed', frame: 9 }); mouth.mods.push(tmod); P.objs.push(mouth);
    // Cheveux avant + mèches
    const hair = gp('Cheveux', 6, [['Cheveux', C.line, C.hair, true, true]]);
    const cap = cr([[-166, 438], [-170, 330], [-120, 236], [0, 205], [120, 236], [170, 330], [166, 438], [150, 432], [142, 334], [96, 286], [40, 272], [6, 296], [-40, 272], [-96, 286], [-142, 334], [-150, 432]], true, 5);
    L(hair, 'cheveux', [S(cap, 4, 0, true)]);
    L(hair, 'meches', [1, -1].map(s => S(ribbon([[146 * s, 318], [164 * s, 360], [152 * s, 410], [172 * s, 470]], 16, 4), 3, 0, true)));
    weigh(hair, 'cheveux', 'tete', (x, y) => Math.abs(x) < 70 && y < 300 ? 0.4 : 1); weigh(hair, 'cheveux', 'cheveux', (x, y) => Math.abs(x) < 70 && y < 300 ? 0.6 : 0);
    weigh(hair, 'meches', 'meche.G', (x, y) => x > 0 ? Math.min(1, Math.max(0, (y - 330) / 60)) : 0); weigh(hair, 'meches', 'meche.D', (x, y) => x < 0 ? Math.min(1, Math.max(0, (y - 330) / 60)) : 0);
    weigh(hair, 'meches', 'tete', (x, y) => Math.max(0, Math.min(1, 1 - (y - 330) / 60)));

    /* ---------- Actions du visage (tourner la tête : parallaxe et profondeur) ---------- */
    const act = (name, vals) => { const a = { id: PA.uid(), name, fake: true, curves: {} }; for (const [bn, ch] of Object.entries(vals)) for (const [c, v] of Object.entries(ch)) { RG.setKey(a, RG.bpath(A, B[bn], c), 1, c === 'sx' || c === 'sy' ? 1 : 0); RG.setKey(a, RG.bpath(A, B[bn], c), 24, v); } P.actions.push(a); return a; };
    const right = { 'oeil.G': { lx: 26, sx: 0.82 }, 'oeil.D': { lx: 34 }, nez: { lx: 48 }, bouche: { lx: 34, sx: 0.9 }, menton: { lx: -14 }, cheveux: { lx: 22 }, 'sourcil_int.G': { lx: 24 }, 'sourcil_ext.G': { lx: 20 }, 'sourcil_int.D': { lx: 34 }, 'sourcil_ext.D': { lx: 34 },
      'oreille.G': { lx: -26, lz: -2, sx: 0.75 }, 'oreille.D': { lx: 40, lz: 2.2 }, chignon: { lx: -24 }, 'meche.G': { lx: 6, lz: -1 }, 'meche.D': { lx: -22 } };
    const mirror = v => { const o = {}; for (const [bn, ch] of Object.entries(v)) { const n = RG.flipName(bn); o[n] = {}; for (const [c, x] of Object.entries(ch)) o[n][c] = c === 'lx' ? -x : x; } return o; };
    const aR = act('Tête droite', right), aL = act('Tête gauche', mirror(right));
    const aU = act('Tête haut', { 'oeil.G': { ly: 16 }, 'oeil.D': { ly: 16 }, nez: { ly: 24 }, bouche: { ly: 18 }, menton: { ly: -10 }, 'sourcil_int.G': { ly: 20 }, 'sourcil_ext.G': { ly: 20 }, 'sourcil_int.D': { ly: 20 }, 'sourcil_ext.D': { ly: 20 }, 'oreille.G': { ly: -18 }, 'oreille.D': { ly: -18 }, chignon: { ly: -22 }, cheveux: { ly: 6 } });
    const aD = act('Tête bas', { 'oeil.G': { ly: -16 }, 'oeil.D': { ly: -16 }, nez: { ly: -22 }, bouche: { ly: -18 }, menton: { ly: 8 }, 'sourcil_int.G': { ly: -14 }, 'sourcil_ext.G': { ly: -14 }, 'sourcil_int.D': { ly: -14 }, 'sourcil_ext.D': { ly: -14 }, 'oreille.G': { ly: 18 }, 'oreille.D': { ly: 18 }, chignon: { ly: 16 }, cheveux: { ly: -12 } });
    const featured = new Set([right, mirror(right)].flatMap(Object.keys).concat(['oeil.G', 'oeil.D', 'nez', 'bouche', 'menton', 'oreille.G', 'oreille.D', 'chignon', 'cheveux']));
    for (const bn of featured) {
      const b = B[bn]; if (!b) continue;
      b.cons.push(RG.con('action', { name: 'Gauche', target: B.ctrl_visage.id, act: aL.id, ch: 'lx', min: 0, max: -60, fs: 1, fe: 24 }), RG.con('action', { name: 'Droite', target: B.ctrl_visage.id, act: aR.id, ch: 'lx', min: 0, max: 60, fs: 1, fe: 24 }),
        RG.con('action', { name: 'Haut', target: B.ctrl_visage.id, act: aU.id, ch: 'ly', min: 0, max: 60, fs: 1, fe: 24 }), RG.con('action', { name: 'Bas', target: B.ctrl_visage.id, act: aD.id, ch: 'ly', min: 0, max: -60, fs: 1, fe: 24 }));
    }
    /* ---------- Pilotes : clignement et bouche ---------- */
    P.drivers.push({ id: PA.uid(), on: true, name: 'Paupière G ← clignement', t: { t: 'bone', arm: A.id, bone: B['paupiere.G'].id, ch: 'ly' }, type: 'expr', expr: 'var', vars: [{ n: 'var', arm: A.id, bone: B.ctrl_cligne.id, ch: 'ly' }] });
    P.drivers.push({ id: PA.uid(), on: true, name: 'Paupière D ← clignement', t: { t: 'bone', arm: A.id, bone: B['paupiere.D'].id, ch: 'ly' }, type: 'expr', expr: 'var', vars: [{ n: 'var', arm: A.id, bone: B.ctrl_cligne.id, ch: 'ly' }] });
    P.drivers.push({ id: PA.uid(), on: true, name: 'Bouche ← échelle X de ctrl_bouche', t: { t: 'mod', obj: mouth.id, mod: tmod.id, prop: 'frame' }, type: 'expr', expr: 'clamp(round(var), 1, 9)', vars: [{ n: 'var', arm: A.id, bone: B.ctrl_bouche.id, ch: 'sx' }] });
    /* Actions de bouche (une clé chacune, comme mouth_a … mouth_x) */
    RG.VORDER.forEach((v, i) => { const a = { id: PA.uid(), name: 'bouche_' + v.toLowerCase(), fake: true, curves: {} }; RG.setKey(a, RG.bpath(A, B.ctrl_bouche, 'sx'), 1, i + 1, 'c'); P.actions.push(a); });
    P.lip = { arm: A.id, bone: B.ctrl_bouche.id, ch: 'sx', map: Object.fromEntries(RG.VORDER.map((v, i) => [v, i + 1])) };
    /* ---------- Animation de démonstration (4 s) ---------- */
    const main = RG.action(P), k = (bn, ch, f, v, i = 'b') => RG.setKey(main, RG.bpath(A, B[bn], ch), f, v, i);
    [[1, 9], [10, 1], [13, 5], [16, 5], [18, 2], [20, 6], [23, 2], [27, 9]].forEach(([f, v]) => k('ctrl_bouche', 'sx', f, v, 'c'));
    [[1, 0, 0], [12, 0, 0], [30, -52, 6], [54, 50, 22], [76, 0, 0], [96, 0, 0]].forEach(([f, x, y]) => { k('ctrl_visage', 'lx', f, x); k('ctrl_visage', 'ly', f, y); });
    [[1, 0], [38, 0], [40, -34], [43, 0], [80, 0], [82, -34], [85, 0]].forEach(([f, v]) => k('ctrl_cligne', 'ly', f, v));
    [[1, 0], [30, 0.06], [54, -0.05], [76, 0], [96, 0]].forEach(([f, v]) => k('tete', 'r', f, v));
    [[1, 0, 0], [44, 0, 0], [54, 70, -280], [60, 110, -270], [66, 60, -285], [72, 110, -270], [80, 70, -280], [92, 0, 0], [96, 0, 0]].forEach(([f, x, y]) => { k('ik_main.D', 'lx', f, x); k('ik_main.D', 'ly', f, y); });
    [[1, 0], [24, 6], [48, 0], [72, 6], [96, 0]].forEach(([f, v]) => k('bassin', 'ly', f, v));
    [[1, 0], [30, -6], [54, 6], [76, 0]].forEach(([f, v]) => k('ctrl_yeux', 'lx', f, v));
    P.poses.push({ id: PA.uid(), name: 'Surprise', arm: A.id, bones: { [B['sourcil_int.G'].id]: { ly: 16 }, [B['sourcil_ext.G'].id]: { ly: 10 }, [B['sourcil_int.D'].id]: { ly: 16 }, [B['sourcil_ext.D'].id]: { ly: 10 }, [B.ctrl_bouche.id]: { sx: 4 }, [B.menton.id]: { ly: 8 } } });
    P.poses.push({ id: PA.uid(), name: 'Colère', arm: A.id, bones: { [B['sourcil_int.G'].id]: { ly: -12, r: -0.25 }, [B['sourcil_ext.G'].id]: { ly: 2 }, [B['sourcil_int.D'].id]: { ly: -12, r: 0.25 }, [B['sourcil_ext.D'].id]: { ly: 2 }, [B.ctrl_bouche.id]: { sx: 2 } } });
    P.poses.push({ id: PA.uid(), name: 'Clin d\'œil', arm: A.id, bones: { [B['paupiere.G'].id]: { ly: -34 }, [B['sourcil_ext.G'].id]: { ly: -6 } } });
    P.active = A.id; RG.applyAction(P, 1);
    return P;
  };
})(window.PA);
