/* Pixanim – Rig automatique.
   Les modèles de référence reprennent la structure commune des rigs Toon Boom Harmony analysés (SODA, MARTINA, Brayo, Ekisha) :
   Master → bassin → buste → cou → tête → visage (yeux, pupilles, sourcils, bouche) ; bras et jambes en chaînes de 3 points ;
   contrôleurs séparés (cibles IK, pôles, regard, clignement, bouche). L'utilisateur relie chaque point de rig à la partie du corps
   de son personnage ; l'outil construit le squelette, les contrôles, les poids et des animations prêtes. Tout reste modifiable. */
'use strict';
(function (PA) {
  const { $, esc, icon, toast, clamp, uid, openSheet, closeSheet, makeCanvas } = PA;
  const RG = PA.RG, S = PA.Rig, { mul, ap } = RG.M;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const r2 = v => Math.round(v * 100) / 100, P2 = p => [r2(p[0]), r2(p[1])];
  const segDist = (p, h, t) => { const dx = t[0] - h[0], dy = t[1] - h[1], l2 = dx * dx + dy * dy || 1, u = clamp(((p[0] - h[0]) * dx + (p[1] - h[1]) * dy) / l2, 0, 1); return Math.hypot(p[0] - h[0] - u * dx, p[1] - h[1] - u * dy); };
  const COL = { G: '#4f8ef7', D: '#ff8c42', C: '#f5d33a', F: '#3ddc97' };
  const FACE = /^(oeil|pupille|sourcil|bouche)(\.[GD])?$/;

  /* ======================= Modèles de référence =======================
     Point : [clé, libellé, genre (m/f), x, y, côté, partie optionnelle]
     x : −0,5 … 0,5 de la largeur du dessin (gauche du personnage = +x, donc à droite à l'écran), y : 0 (haut) … 1 (sol).
     côté 'G' : le point est dupliqué en .D (miroir pour les modèles de face, décalé pour les modèles de profil). */
  const TPL = {
    humain: {
      name: 'Humain (bipède)', sub: 'De face : tête, buste, bras et jambes', sym: true,
      parts: { visage: ['Visage : yeux, sourcils, bouche', 1], oreilles: ['Oreilles', 0] },
      opts: { ik: ['Bras et jambes en IK (cibles et pôles)', 1], souple: ['Membres souples (style caoutchouc)', 0], ressort: ['Oreilles à ressort', 1] },
      pts: [['sommet', 'Sommet de la tête', 'm', 0, 0], ['cou_haut', 'Base de la tête (menton)', 'f', 0, 0.235], ['cou_bas', 'Base du cou', 'f', 0, 0.27],
        ['torse', 'Milieu du buste', 'm', 0, 0.38], ['bassin', 'Bassin (entre les hanches)', 'm', 0, 0.5],
        ['epaule', 'Épaule', 'f', 0.22, 0.29, 'G'], ['coude', 'Coude', 'm', 0.33, 0.42, 'G'], ['poignet', 'Poignet', 'm', 0.4, 0.53, 'G'], ['main', 'Bout de la main', 'm', 0.44, 0.6, 'G'],
        ['hanche', 'Hanche', 'f', 0.1, 0.52, 'G'], ['genou', 'Genou', 'm', 0.12, 0.72, 'G'], ['cheville', 'Cheville', 'f', 0.13, 0.92, 'G'], ['orteils', 'Bout du pied', 'm', 0.2, 0.985, 'G'],
        ['oeil', 'Œil', 'm', 0.11, 0.13, 'G', 'visage'], ['sourcil', 'Sourcil', 'm', 0.11, 0.095, 'G', 'visage'], ['bouche', 'Bouche', 'f', 0, 0.2, null, 'visage'],
        ['oreille', 'Oreille', 'f', 0.2, 0.13, 'G', 'oreilles']]
    },
    tete: {
      name: 'Tête parlante', sub: 'Portrait de face : regard, clignement, synchro labiale', sym: true,
      parts: { buste: ['Épaules (buste)', 1], oreilles: ['Oreilles', 0] },
      opts: { ressort: ['Oreilles à ressort', 1] },
      pts: [['sommet', 'Sommet de la tête', 'm', 0, 0], ['cou_haut', 'Base de la tête (menton)', 'f', 0, 0.66], ['cou_bas', 'Base du cou', 'f', 0, 0.84],
        ['oeil', 'Œil', 'm', 0.15, 0.36, 'G'], ['sourcil', 'Sourcil', 'm', 0.15, 0.27, 'G'], ['bouche', 'Bouche', 'f', 0, 0.56],
        ['epaule', 'Épaule', 'f', 0.38, 0.94, 'G', 'buste'], ['oreille', 'Oreille', 'f', 0.36, 0.4, 'G', 'oreilles']]
    },
    quadrupede: {
      name: 'Quadrupède', sub: 'Animal de profil : 4 pattes, queue, oreille', sym: false, far: 0.06,
      parts: { queue: ['Queue', 1], oreilles: ['Oreille', 1], visage: ['Œil (clignement)', 1] },
      opts: { ik: ['Pattes en IK', 1], ressort: ['Queue et oreille à ressort', 1], gauche: ['Tourné vers la gauche', 0] },
      pts: [['museau', 'Bout du museau', 'm', 0.48, 0.28], ['crane', 'Haut du crâne', 'm', 0.33, 0.08], ['cou_haut', 'Nuque (base de la tête)', 'f', 0.27, 0.22],
        ['garrot', 'Garrot (base du cou)', 'm', 0.17, 0.4], ['dos', 'Milieu du dos', 'm', -0.04, 0.4], ['bassin', 'Bassin (croupe)', 'm', -0.26, 0.4],
        ['epaule_av', 'Épaule avant', 'f', 0.16, 0.5, 'G'], ['coude_av', 'Coude avant', 'm', 0.15, 0.68, 'G'], ['poignet_av', 'Poignet avant', 'm', 0.15, 0.88, 'G'], ['pied_av', 'Bout de la patte avant', 'm', 0.2, 0.99, 'G'],
        ['hanche_ar', 'Hanche arrière', 'f', -0.25, 0.5, 'G'], ['genou_ar', 'Genou arrière', 'm', -0.2, 0.66, 'G'], ['jarret', 'Jarret', 'm', -0.3, 0.85, 'G'], ['pied_ar', 'Bout de la patte arrière', 'm', -0.25, 0.99, 'G'],
        ['queue1', 'Base de la queue', 'f', -0.34, 0.38, null, 'queue'], ['queue2', 'Milieu de la queue', 'm', -0.42, 0.3, null, 'queue'], ['queue3', 'Bout de la queue', 'm', -0.5, 0.2, null, 'queue'],
        ['oreille', 'Bout de l\'oreille', 'm', 0.27, 0, null, 'oreilles'], ['oeil', 'Œil', 'm', 0.36, 0.16, null, 'visage']]
    },
    oiseau: {
      name: 'Oiseau', sub: 'De profil : ailes, bec, pattes, queue', sym: false, far: 0.05,
      parts: { queue: ['Queue', 1], visage: ['Œil (clignement)', 1] },
      opts: { ik: ['Pattes en IK', 1], ressort: ['Queue à ressort', 1], gauche: ['Tourné vers la gauche', 0] },
      pts: [['sommet', 'Haut de la tête', 'm', 0.22, 0], ['bec', 'Bout du bec', 'm', 0.48, 0.15], ['cou_haut', 'Base de la tête', 'f', 0.16, 0.22], ['cou_bas', 'Base du cou', 'f', 0.08, 0.4],
        ['corps', 'Milieu du corps', 'm', -0.04, 0.55], ['bassin', 'Bassin', 'm', -0.12, 0.66],
        ['aile', 'Attache de l\'aile', 'f', 0.04, 0.45, 'G'], ['aile_coude', 'Pli de l\'aile', 'm', -0.14, 0.5, 'G'], ['aile_bout', 'Bout de l\'aile', 'm', -0.36, 0.62, 'G'],
        ['hanche', 'Haut de la patte', 'm', -0.02, 0.72, 'G'], ['talon', 'Talon', 'm', 0, 0.87, 'G'], ['doigts', 'Bout des doigts', 'm', 0.08, 0.99, 'G'],
        ['queue', 'Bout de la queue', 'm', -0.5, 0.6, null, 'queue'], ['oeil', 'Œil', 'm', 0.26, 0.1, null, 'visage']]
    },
    chaine: {
      name: 'Objet articulé (chaîne)', sub: 'Queue, tentacule, plante, corde, cheveux, serpent…', chain: true,
      parts: {}, opts: { ik: ['Contrôle IK au bout', 0], ressort: ['Dynamique (ressort)', 1] }, pts: []
    },
    rigide: {
      name: 'Objet rigide', sub: 'Accessoire, logo, ballon : pivot, rebond, étirement',
      parts: {}, opts: { etire: ['Étirement (squash & stretch)', 1] },
      pts: [['pivot', 'Pivot (base de l\'objet)', 'm', 0, 1], ['haut', 'Haut de l\'objet', 'm', 0, 0]]
    }
  };
  RG.AUTORIG = TPL;
  const ORDER = ['humain', 'tete', 'quadrupede', 'oiseau', 'chaine', 'rigide'];

  /* Liste des points d'un modèle selon les parties activées */
  function pointDefs(key, st) {
    const t = TPL[key], flip = st.opts.gauche ? -1 : 1;
    if (t.chain) return Array.from({ length: st.n }, (_, i) => ({ k: 'p' + (i + 1), label: i === 0 ? 'Point 1 (base)' : i === st.n - 1 ? `Point ${st.n} (bout)` : `Point ${i + 1}`, x: 0, y: 1 - i / (st.n - 1), side: null, col: i === 0 ? COL.C : COL.G }));
    const C = [], G = [], D = [], F = [];
    for (const [k, l, g, x, y, sd, part] of t.pts) {
      if (part && !st.parts[part]) continue;
      const face = part === 'visage' || ['oeil', 'sourcil', 'bouche'].includes(k);
      if (!sd) { (face ? F : C).push({ k, label: l, x: x * flip, y, side: null, part, col: face ? COL.F : COL.C }); continue; }
      const [a, b] = t.sym ? ['gauche', g === 'f' ? 'droite' : 'droit'] : ['(côté proche)', '(côté éloigné)'];
      const dg = { k: k + '.G', label: `${l} ${a}`, x: x * flip, y, side: 'G', part, base: k, col: face ? COL.F : COL.G };
      const dd = { k: k + '.D', label: `${l} ${b}`, x: t.sym ? -x : (x - t.far) * flip, y: t.sym ? y : y - 0.01, side: 'D', part, base: k, col: face ? COL.F : COL.D };
      if (face) F.push(dg, dd); else { G.push(dg); D.push(dd); }
    }
    return [...C, ...G, ...D, ...F];
  }
  const defaultState = key => { const t = TPL[key]; return { key, n: 5, parts: Object.fromEntries(Object.entries(t.parts).map(([k, v]) => [k, !!v[1]])), opts: Object.fromEntries(Object.entries(t.opts).map(([k, v]) => [k, !!v[1]])) }; };

  /* ======================= Construction du squelette (commune : aperçu et rig final) ======================= */
  function context(st, pos, H, P, A, tag) {
    const B = {};
    const colls = { ctrl: A.colls[0], body: A.colls[1], face: A.colls[2] };
    const c = {
      st, opts: st.opts, parts: st.parts, H, P, A, B, tag,
      p: k => (pos[k] ? pos[k].slice() : null), has: k => !!pos[k],
      bone(name, h, t, parent, o = {}) {
        const b = RG.bone(name, P2(h), P2(t), parent && B[parent] ? B[parent].id : null, !!o.conn); const coll = o.coll || 'body';
        const x = { ...o }; delete x.conn; delete x.coll; Object.assign(b, x); b.coll = colls[coll].id;
        if (dist(b.head, b.tail) < 0.5) b.tail = [b.head[0], b.head[1] - Math.max(2, H * 0.02)];
        A.bones.push(b); B[name] = b; return b;
      },
      ctrl(name, at, parent, o = {}) { const L = o.len || H * 0.045, x = { ...o }; delete x.len; return c.bone(name, at, [at[0], at[1] - L], parent, { deform: false, coll: 'ctrl', ...x }); },
      con(bn, type, o = {}) { if (!B[bn]) return; const x = { ...o }; for (const k of ['target', 'pole']) if (typeof x[k] === 'string') x[k] = B[x[k]] ? B[x[k]].id : null; B[bn].cons.push(RG.con(type, x)); },
      pole(a, j, b, out) { const m = lerp(a, b, 0.5), v = [j[0] - m[0], j[1] - m[1]], L = dist(a, j) + dist(j, b), n = Math.hypot(v[0], v[1]); const d = n > L * 0.04 ? [v[0] / n, v[1] / n] : out; return [j[0] + d[0] * L * 0.55, j[1] + d[1] * L * 0.55]; },
      drive(name, bone, ch, expr, src, sch) { P.drivers.push({ id: uid(), on: true, name, auto: tag, t: { t: 'bone', arm: A.id, bone: B[bone].id, ch }, type: 'expr', expr, vars: [{ n: 'var', arm: A.id, bone: B[src].id, ch: sch }] }); }
    };
    return c;
  }
  const ground = (c, keys, fb) => { const ys = keys.filter(c.has).map(k => c.p(k)[1]); return ys.length ? Math.max(...ys) : fb; };

  function buildFace(c, hb) {
    const { p, has, B } = c; if (!B[hb]) return;
    const hs = dist(B[hb].head, B[hb].tail) || c.H * 0.2;
    const eyes = has('oeil') ? ['oeil'] : ['oeil.G', 'oeil.D'].filter(has);
    for (const k of eyes) { const e = p(k), pk = k.replace('oeil', 'pupille'); c.bone(k, e, [e[0], e[1] - hs * 0.12], hb, { coll: 'face', color: 5 }); c.bone(pk, e, [e[0], e[1] - hs * 0.07], k, { coll: 'face', color: 5 }); }
    for (const k of ['sourcil.G', 'sourcil.D'].filter(has)) { const b = p(k); c.bone(k, b, [b[0], b[1] - hs * 0.06], hb, { coll: 'ctrl', shape: 'brow', shs: 1.8, color: 4 }); }
    if (has('bouche')) { const m = p('bouche'); c.bone('bouche', m, [m[0], m[1] - hs * 0.06], hb, { coll: 'ctrl', shape: 'mouth', shs: 2, color: 2 }); }
    if (eyes.length) {
      const E = eyes.map(p), mid = [E.reduce((s, e) => s + e[0], 0) / E.length, E.reduce((s, e) => s + e[1], 0) / E.length];
      const side = c.opts.gauche ? -1 : 1, xs = E.map(e => e[0]), bx = (side > 0 ? Math.max(...xs) : Math.min(...xs)) + side * hs * 0.45;
      c.ctrl('ctrl_yeux', mid, hb, { shape: 'oval', shs: eyes.length > 1 ? 2.2 : 1.2, color: 5, len: hs * 0.1 });
      const lx = r2(hs * 0.06), ly = r2(hs * 0.04);
      c.con('ctrl_yeux', 'limitLoc', { minX: -lx, maxX: lx, minY: -ly, maxY: ly });
      for (const k of eyes) c.con(k.replace('oeil', 'pupille'), 'copyLoc', { target: 'ctrl_yeux', space: 'local' });
      c.ctrl('ctrl_cligne', [bx, mid[1]], hb, { shape: 'eye', shs: 1.4, color: 5, len: hs * 0.08 });
      const K = Math.max(4, Math.round(hs * 0.12)); c.blinkK = K; c.lookX = lx;
      c.con('ctrl_cligne', 'limitLoc', { minX: 0, maxX: 0, minY: -K, maxY: 0 });
      for (const k of eyes) c.drive('Clignement → ' + k, k, 'sy', `clamp(1 + var / ${K} * 0.92, 0.08, 1)`, 'ctrl_cligne', 'ly');
    }
    if (B.bouche) c.lip = { arm: c.A.id, bone: B.bouche.id, ch: 'sy', map: { A: 0.35, B: 0.7, C: 1.3, D: 1.75, E: 1.4, F: 0.8, G: 0.6, H: 1.2, X: 1 }, auto: c.tag };
  }
  function buildEars(c, hb) {
    const { p, has, B } = c; if (!B[hb]) return; const hc = lerp(B[hb].head, B[hb].tail, 0.5);
    for (const k of ['oreille.G', 'oreille.D'].filter(has)) { const e = p(k); c.bone(k, lerp(e, hc, 0.3), e, hb); if (c.opts.ressort) c.con(k, 'spring', { k: 0.2, d: 0.22 }); }
  }
  const BUILD = {
    humain(c) {
      const { p, has, H, B } = c, o = c.opts, base = p('bassin');
      c.ctrl('racine', [base[0], ground(c, ['orteils.G', 'orteils.D', 'cheville.G', 'cheville.D'], base[1] + H * 0.5) + H * 0.01], null, { shape: 'arrows', shs: 2.6, color: 2, len: H * 0.05 });
      c.ctrl('corps', base, 'racine', { shape: 'circle', shs: 2.6, color: 3, len: H * 0.05 });
      c.bone('bassin', base, [base[0], base[1] + H * 0.05], 'corps', { color: 6 });
      c.bone('ventre', base, p('torse'), 'corps');
      c.bone('poitrine', p('torse'), p('cou_bas'), 'ventre', { conn: true });
      c.bone('cou', p('cou_bas'), p('cou_haut'), 'poitrine', { conn: true });
      c.bone('tete', p('cou_haut'), p('sommet'), 'cou', { conn: true, color: 6 });
      for (const [sd, s] of [['G', 1], ['D', -1]]) {
        const E = p('epaule.' + sd), N = p('cou_bas');
        c.bone('epaule.' + sd, [N[0] + (E[0] - N[0]) * 0.25, N[1] + (E[1] - N[1]) * 0.5], E, 'poitrine');
        c.bone('bras.' + sd, E, p('coude.' + sd), 'epaule.' + sd, { conn: true });
        c.bone('avant_bras.' + sd, p('coude.' + sd), p('poignet.' + sd), 'bras.' + sd, { conn: true });
        c.bone('main.' + sd, p('poignet.' + sd), p('main.' + sd), 'avant_bras.' + sd, { conn: true });
        c.bone('cuisse.' + sd, p('hanche.' + sd), p('genou.' + sd), 'bassin');
        c.bone('jambe.' + sd, p('genou.' + sd), p('cheville.' + sd), 'cuisse.' + sd, { conn: true });
        if (o.ik) {
          c.ctrl('ik_main.' + sd, p('poignet.' + sd), 'corps', { shape: 'circle', shs: 0.9, color: 1 });
          c.ctrl('pole_coude.' + sd, c.pole(E, p('coude.' + sd), p('poignet.' + sd), [s, 0]), 'corps', { shape: 'diamond', shs: 0.6, color: 1 });
          c.con('avant_bras.' + sd, 'ik', { target: 'ik_main.' + sd, pole: 'pole_coude.' + sd, len: 2 });
          c.ctrl('ik_pied.' + sd, p('cheville.' + sd), 'racine', { shape: 'square', shs: 0.9, color: 7 });
          c.ctrl('pole_genou.' + sd, c.pole(p('hanche.' + sd), p('genou.' + sd), p('cheville.' + sd), [s, 0]), 'ik_pied.' + sd, { shape: 'diamond', shs: 0.6, color: 7 });
          c.con('jambe.' + sd, 'ik', { target: 'ik_pied.' + sd, pole: 'pole_genou.' + sd, len: 2 });
          c.bone('pied.' + sd, p('cheville.' + sd), p('orteils.' + sd), 'ik_pied.' + sd);
        } else c.bone('pied.' + sd, p('cheville.' + sd), p('orteils.' + sd), 'jambe.' + sd, { conn: true });
        if (o.souple) for (const n of ['bras', 'avant_bras', 'cuisse', 'jambe']) B[n + '.' + sd].segs = 6;
      }
      if (c.parts.visage) buildFace(c, 'tete');
      if (c.parts.oreilles) buildEars(c, 'tete');
      void has;
    },
    tete(c) {
      const { p, has, H } = c, bot = p('cou_bas');
      c.ctrl('racine', [bot[0], ground(c, ['epaule.G', 'epaule.D'], bot[1]) + H * 0.06], null, { shape: 'arrows', shs: 2.4, color: 2, len: H * 0.06 });
      c.bone('buste', bot, [bot[0], bot[1] + H * 0.12], 'racine');
      for (const sd of ['G', 'D']) if (has('epaule.' + sd)) { const E = p('epaule.' + sd); c.bone('epaule.' + sd, lerp(bot, E, 0.2), E, 'buste'); }
      c.bone('cou', bot, p('cou_haut'), 'buste');
      c.bone('tete', p('cou_haut'), p('sommet'), 'cou', { conn: true, color: 6 });
      buildFace(c, 'tete');
      if (c.parts.oreilles) buildEars(c, 'tete');
    },
    quadrupede(c) {
      const { p, has, H } = c, o = c.opts, f = o.gauche ? -1 : 1, D = p('dos');
      c.ctrl('racine', [D[0], ground(c, ['pied_av.G', 'pied_av.D', 'pied_ar.G', 'pied_ar.D'], D[1] + H * 0.6) + H * 0.01], null, { shape: 'arrows', shs: 3, color: 2, len: H * 0.06 });
      c.ctrl('corps', D, 'racine', { shape: 'circle', shs: 3, color: 3, len: H * 0.06 });
      c.bone('hanches', p('bassin'), [p('bassin')[0], p('bassin')[1] + H * 0.1], 'corps', { color: 6 });
      c.bone('lombes', p('bassin'), D, 'corps');
      c.bone('thorax', D, p('garrot'), 'lombes', { conn: true });
      c.bone('cou', p('garrot'), p('cou_haut'), 'thorax', { conn: true });
      c.bone('tete', p('cou_haut'), p('museau'), 'cou', { conn: true, color: 6 });
      for (const sd of ['G', 'D']) {
        const e = p('epaule_av.' + sd), co = p('coude_av.' + sd), w = p('poignet_av.' + sd);
        c.bone('epaule_av.' + sd, e, co, 'thorax');
        c.bone('avant_bras_av.' + sd, co, w, 'epaule_av.' + sd, { conn: true });
        const h = p('hanche_ar.' + sd), g = p('genou_ar.' + sd), j = p('jarret.' + sd);
        c.bone('cuisse_ar.' + sd, h, g, 'hanches');
        c.bone('jambe_ar.' + sd, g, j, 'cuisse_ar.' + sd, { conn: true });
        if (o.ik) {
          c.ctrl('ik_av.' + sd, w, 'racine', { shape: 'square', shs: 0.8, color: 7 });
          c.ctrl('pole_av.' + sd, c.pole(e, co, w, [-f, 0]), 'ik_av.' + sd, { shape: 'diamond', shs: 0.5, color: 7 });
          c.con('avant_bras_av.' + sd, 'ik', { target: 'ik_av.' + sd, pole: 'pole_av.' + sd, len: 2 });
          c.bone('patte_av.' + sd, w, p('pied_av.' + sd), 'ik_av.' + sd);
          c.ctrl('ik_ar.' + sd, j, 'racine', { shape: 'square', shs: 0.8, color: 1 });
          c.ctrl('pole_ar.' + sd, c.pole(h, g, j, [f, 0]), 'ik_ar.' + sd, { shape: 'diamond', shs: 0.5, color: 1 });
          c.con('jambe_ar.' + sd, 'ik', { target: 'ik_ar.' + sd, pole: 'pole_ar.' + sd, len: 2 });
          c.bone('canon_ar.' + sd, j, p('pied_ar.' + sd), 'ik_ar.' + sd);
        } else { c.bone('patte_av.' + sd, w, p('pied_av.' + sd), 'avant_bras_av.' + sd, { conn: true }); c.bone('canon_ar.' + sd, j, p('pied_ar.' + sd), 'jambe_ar.' + sd, { conn: true }); }
      }
      if (has('queue1')) { c.bone('queue.1', p('queue1'), p('queue2'), 'hanches'); c.bone('queue.2', p('queue2'), p('queue3'), 'queue.1', { conn: true }); if (o.ressort) { c.con('queue.1', 'spring', { k: 0.25, d: 0.25 }); c.con('queue.2', 'spring', { k: 0.18, d: 0.22 }); } }
      if (has('oreille')) { c.bone('oreille', p('crane'), p('oreille'), 'tete'); if (o.ressort) c.con('oreille', 'spring', { k: 0.22, d: 0.22 }); }
      if (c.parts.visage) buildFace(c, 'tete');
    },
    oiseau(c) {
      const { p, has, H } = c, o = c.opts, M = p('corps');
      c.ctrl('racine', [M[0], ground(c, ['doigts.G', 'doigts.D'], M[1] + H * 0.45) + H * 0.01], null, { shape: 'arrows', shs: 2.6, color: 2, len: H * 0.06 });
      c.ctrl('centre', M, 'racine', { shape: 'circle', shs: 2.8, color: 3, len: H * 0.06 });
      c.bone('ventre', p('bassin'), M, 'centre');
      c.bone('poitrine', M, p('cou_bas'), 'ventre', { conn: true });
      c.bone('cou', p('cou_bas'), p('cou_haut'), 'poitrine', { conn: true });
      c.bone('tete', p('cou_haut'), p('sommet'), 'cou', { conn: true, color: 6 });
      c.bone('bec', lerp(p('cou_haut'), p('bec'), 0.55), p('bec'), 'tete');
      for (const sd of ['G', 'D']) {
        c.bone('aile.' + sd, p('aile.' + sd), p('aile_coude.' + sd), 'poitrine');
        c.bone('aile_main.' + sd, p('aile_coude.' + sd), p('aile_bout.' + sd), 'aile.' + sd, { conn: true });
        c.bone('patte.' + sd, p('hanche.' + sd), p('talon.' + sd), 'ventre');
        if (o.ik) { c.ctrl('ik_pied.' + sd, p('talon.' + sd), 'racine', { shape: 'square', shs: 0.8, color: 7 }); c.con('patte.' + sd, 'ik', { target: 'ik_pied.' + sd, len: 1 }); c.bone('pied.' + sd, p('talon.' + sd), p('doigts.' + sd), 'ik_pied.' + sd); }
        else c.bone('pied.' + sd, p('talon.' + sd), p('doigts.' + sd), 'patte.' + sd, { conn: true });
      }
      if (has('queue')) { c.bone('queue', p('bassin'), p('queue'), 'ventre'); if (o.ressort) c.con('queue', 'spring', { k: 0.22, d: 0.25 }); }
      if (c.parts.visage) buildFace(c, 'tete');
    },
    chaine(c) {
      const n = c.st.n, o = c.opts;
      c.ctrl('racine', c.p('p1'), null, { shape: 'arrows', shs: 2, color: 2, len: c.H * 0.06 });
      for (let i = 1; i < n; i++) c.bone('os.' + i, c.p('p' + i), c.p('p' + (i + 1)), i === 1 ? 'racine' : 'os.' + (i - 1), { conn: i > 1, color: 6 });
      if (o.ik) { c.ctrl('ik_bout', c.p('p' + n), 'racine', { shape: 'circle', shs: 1, color: 1 }); c.con('os.' + (n - 1), 'ik', { target: 'ik_bout', len: n - 1 }); }
      else if (o.ressort) for (let i = 2; i < n; i++) c.con('os.' + i, 'spring', { k: r2(0.3 - 0.14 * (i - 1) / Math.max(1, n - 2)), d: 0.24 });
    },
    rigide(c) {
      c.ctrl('racine', c.p('pivot'), null, { shape: 'arrows', shs: 2.2, color: 2, len: c.H * 0.08 });
      c.bone('objet', c.p('pivot'), c.p('haut'), 'racine', { color: 6 });
      if (c.opts.etire) { c.ctrl('ctrl_haut', c.p('haut'), 'racine', { shape: 'circle', shs: 1, color: 3, len: c.H * 0.08 }); c.con('objet', 'stretch', { target: 'ctrl_haut', vol: true }); }
    }
  };
  function newArm(name) { const A = RG.arm(name, 0, 0); A.disp = 'octa'; A.colls = [{ id: uid(), name: 'Contrôles', vis: true }, { id: uid(), name: 'Corps', vis: true }, { id: uid(), name: 'Visage (mécanique)', vis: false }]; return A; }
  const heightOf = pos => { const ys = Object.values(pos).map(p => p[1]); return Math.max(1, Math.max(...ys) - Math.min(...ys)); };
  /* Construction « à blanc » : sert à l'aperçu des os pendant le placement et au personnage de référence */
  function dryRun(st, pos, H) { const A = newArm('aperçu'), c = context(st, pos, H || heightOf(pos), { drivers: [], fps: 24 }, A, ''); try { BUILD[st.key](c); } catch (e) { console.warn(e); } return { A, c }; }

  /* ======================= Personnage de référence (SVG) ======================= */
  function mannequin(key, st, act, h = 150) {
    st = st || defaultState(key); const defs = pointDefs(key, st), pos = {};
    for (const d of defs) pos[d.k] = [d.x * 100, d.y * 100];
    if (TPL[key].chain) defs.forEach((d, i) => { const t = i / (defs.length - 1); pos[d.k] = [Math.sin(t * 2.6) * 14, 100 - t * 100]; });
    const { A } = dryRun(st, pos, 100); let body = '', lines = '';
    const thick = n => /^(ventre|poitrine|lombes|thorax|buste|corps|objet)$/.test(n) ? 16 : /^(bassin|hanches)$/.test(n) ? 13 : /^(cou)$/.test(n) ? 8 : /^os\./.test(n) ? 10 - Math.min(5, +n.slice(3)) : /^(aile|aile_main)\./.test(n) ? 9 : 6.5;
    for (const b of A.bones) {
      if (b.deform === false) continue; const [x0, y0] = b.head, [x1, y1] = b.tail;
      if (!FACE.test(b.name)) {
        if (b.name === 'tete') { const m = lerp(b.head, b.tail, 0.5), r = dist(b.head, b.tail) * (key === 'quadrupede' ? 0.42 : 0.55); body += `<ellipse cx="${r2(m[0])}" cy="${r2(m[1])}" rx="${r2(r)}" ry="${r2(r * (key === 'quadrupede' ? 0.8 : 1))}" fill="#3b3b45"/>`; }
        else body += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="#3b3b45" stroke-width="${thick(b.name)}" stroke-linecap="round"/>`;
      }
      lines += `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="#7a7a86" stroke-width="1.1"/>`;
    }
    const dots = defs.map(d => { const [x, y] = pos[d.k], on = d.k === act; return `${on ? `<circle cx="${r2(x)}" cy="${r2(y)}" r="7" fill="none" stroke="${d.col}" stroke-width="1.6" class="on"/>` : ''}<circle data-k="${d.k}" cx="${r2(x)}" cy="${r2(y)}" r="${on ? 4.2 : 3}" fill="${d.col}" stroke="#111" stroke-width=".8"><title>${esc(d.label)}</title></circle>`; }).join('');
    const xs = [], ys = []; for (const b of A.bones) for (const q of [b.head, b.tail]) { xs.push(q[0]); ys.push(q[1]); } for (const d of defs) { xs.push(pos[d.k][0]); ys.push(pos[d.k][1]); }
    const x0 = Math.min(...xs) - 12, y0 = Math.min(...ys) - 12, w = Math.max(...xs) - x0 + 12, hh = Math.max(...ys) - y0 + 12;
    return `<svg viewBox="${r2(x0)} ${r2(y0)} ${r2(w)} ${r2(hh)}" style="height:${h}px;width:${Math.round(h * w / hh)}px" aria-hidden="true">${body}${lines}${dots}</svg>`;
  }

  /* ======================= Reconnaissance des pièces (noms de calques) ======================= */
  const SYN = [
    ['avant_bras', ['avant_bras', 'avantbras', 'forearm', 'fore_arm', 'lower_arm', 'lowerarm', 'lo_arm', 'arm_lower']],
    ['bras', ['bras', 'upper_arm', 'upperarm', 'up_arm', 'arm', 'biceps', 'manche', 'sleeve']],
    ['main', ['main', 'mains', 'hand', 'hands', 'paume', 'poing', 'fist', 'gant', 'glove', 'doigts', 'fingers']],
    ['epaule', ['epaule', 'shoulder', 'clavicule', 'clavicle']],
    ['cuisse', ['cuisse', 'thigh', 'upper_leg', 'upperleg', 'up_leg']],
    ['jambe', ['jambe', 'mollet', 'shin', 'calf', 'lower_leg', 'lowerleg', 'lo_leg', 'tibia', 'leg']],
    ['pied', ['pied', 'pieds', 'foot', 'feet', 'chaussure', 'shoe', 'boot', 'botte', 'basket', 'sabot', 'hoof']],
    ['pupille', ['pupille', 'pupil', 'iris']], ['sourcil', ['sourcil', 'sourcils', 'eyebrow', 'brow']], ['oeil', ['oeil', 'yeux', 'eye', 'eyes', 'paupiere', 'eyelid']], ['bouche', ['bouche', 'mouth', 'levres', 'levre', 'lips', 'lip']],
    ['oreille', ['oreille', 'oreilles', 'ear', 'ears']], ['queue', ['queue', 'tail']], ['aile', ['aile', 'ailes', 'wing', 'wings']], ['bec', ['bec', 'beak']],
    ['tete', ['tete', 'head', 'crane', 'skull', 'visage', 'face', 'noggin', 'cheveux', 'hair']],
    ['cou', ['cou', 'neck', 'nuque']],
    ['ventre', ['ventre', 'belly', 'abdomen', 'taille', 'waist']],
    ['bassin', ['bassin', 'hanches', 'hips', 'hip', 'pelvis', 'short', 'shorts', 'ceinture', 'belt', 'jupe', 'skirt']],
    ['poitrine', ['torse', 'poitrine', 'chest', 'torso', 'body', 'corps', 'buste', 'tronc', 'shirt', 'chemise', 'tshirt', 'veste', 'jacket', 'robe', 'dress', 'trunk']]
  ];
  const SIDE_G = ['g', 'gauche', 'l', 'left', 'lft', 'gch'], SIDE_D = ['d', 'droite', 'droit', 'r', 'right', 'rgt', 'dr'], NOISE = ['p', 'peg', 'grp', 'group', 'calque', 'layer', 'art', 'dessin', 'all', 'mc', 'ctrl'];
  function ident(name) {
    let side = null;
    const toks = (name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
      .filter(t => { if (SIDE_G.includes(t)) { side = 'G'; return false; } if (SIDE_D.includes(t)) { side = 'D'; return false; } return !/^\d+$/.test(t) && !NOISE.includes(t); });
    const j = toks.join('_'); if (!j) return null;
    for (const [base, list] of SYN) if (list.some(w => toks.includes(w) || j === w || (w.includes('_') && j.includes(w)) || (w.length >= 5 && j.includes(w)))) return { base, side };
    return null;
  }
  RG.identPart = ident;
  const ALIAS = { bras: ['epaule_av', 'aile'], avant_bras: ['avant_bras_av', 'aile_main'], main: ['patte_av', 'aile_main'], cuisse: ['cuisse_ar', 'patte'], jambe: ['jambe_ar', 'patte'], pied: ['canon_ar', 'pied'], poitrine: ['thorax', 'buste', 'objet'], ventre: ['lombes'], bassin: ['hanches', 'ventre'], cou: ['cou'], tete: ['tete'] };
  function guessLink(part, bones, axis) {
    const names = bones.filter(b => b.deform !== false).map(b => b.name), nm = part.name.trim().toLowerCase();
    const exact = names.find(n => n.toLowerCase() === nm); if (exact) return exact;
    const id = ident(part.name);
    if (id) {
      const sd = id.side || (part.c[0] >= axis ? 'G' : 'D');
      for (const b of [id.base, ...(ALIAS[id.base] || [])]) for (const cand of [b + '.' + sd, b]) if (names.includes(cand)) return cand;
    }
    let best = null, bd = Infinity;
    for (const b of bones) { if (b.deform === false || FACE.test(b.name)) continue; const d = segDist(part.c, b.head, b.tail); if (d < bd) { bd = d; best = b.name; } }
    return best;
  }

  /* ======================= Géométrie du dessin ======================= */
  const targetsOf = P => P.objs.filter(o => (o.kind === 'gp' || o.kind === 'img') && !o.hide);
  const liveLayers = o => o.layers.filter(L => !L.hide && L.frames.some(f => f.s.length));
  function geom(pts) {
    let sx = 0, sy = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const n = pts.length;
    for (const [x, y] of pts) { sx += x; sy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const c = [sx / n, sy / n]; let a = 0, b = 0, d = 0; for (const [x, y] of pts) { const u = x - c[0], v = y - c[1]; a += u * u; b += u * v; d += v * v; }
    const th = 0.5 * Math.atan2(2 * b, a - d), ax = [Math.cos(th), Math.sin(th)], pr = pts.map(p => (p[0] - c[0]) * ax[0] + (p[1] - c[1]) * ax[1]);
    const lo = Math.min(...pr), hi = Math.max(...pr), span = hi - lo || 1, end = side => { let ex = 0, ey = 0, k = 0; pts.forEach((p, i) => { if (side ? pr[i] > hi - span * 0.06 : pr[i] < lo + span * 0.06) { ex += p[0]; ey += p[1]; k++; } }); return [ex / k, ey / k]; };
    return { c, bb: [x0, y0, x1, y1], e0: end(0), e1: end(1) };
  }
  function partsOf(objs, EV) {
    const out = [];
    for (const o of objs) {
      if (o.kind !== 'gp') continue; const L0 = liveLayers(o); if (L0.length < 2) continue; const W = RG.worldOf(o, EV);
      for (const L of L0) { const pts = []; const fr = L.frames[0]; for (const s of fr.s) for (let i = 0; i < s.p.length; i += 2) pts.push(ap(W, s.p[i], s.p[i + 1])); if (pts.length < 3) continue; out.push({ id: o.id + '/' + L.id, o, L, name: L.name, pts, ...geom(pts) }); }
    }
    return out;
  }
  /* masque (silhouette) du dessin, ~220 px de haut */
  function maskOf(objs, EV, bb, res = 220) {
    const k = res / Math.max(bb[2] - bb[0], bb[3] - bb[1], 1), pad = 3, w = Math.ceil((bb[2] - bb[0]) * k) + pad * 2, h = Math.ceil((bb[3] - bb[1]) * k) + pad * 2;
    const cv = makeCanvas(w, h), c = cv.getContext('2d', { willReadFrequently: true }), V = [k, 0, 0, k, pad - bb[0] * k, pad - bb[1] * k];
    for (const o of objs) { try { RG.drawObject(c, o, EV, V, 1); } catch (e) { console.warn(e); } }
    const d = c.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) m[i] = d[i * 4 + 3] > 40 ? 1 : 0;
    const runs = y => { const out = []; let s = -1; for (let x = 0; x <= w; x++) { const on = x < w && m[y * w + x]; if (on && s < 0) s = x; else if (!on && s >= 0) { out.push([s, x - 1]); s = -1; } } return out; };
    return { m, w, h, runs, on: (x, y) => x >= 0 && y >= 0 && x < w && y < h && !!m[(y | 0) * w + (x | 0)], toW: (x, y) => [(x - V[4]) / k, (y - V[5]) / k], toM: (x, y) => [x * k + V[4], y * k + V[5]] };
  }
  const lum = hex => { const c = PA.hexToRgb(hex || '#000000'); return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255; };
  const sat = hex => { const c = PA.hexToRgb(hex || '#000000'), mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b); return mx ? (mx - mn) / mx : 0; };

  /* ======================= Placement automatique (estimation) ======================= */
  function guess(st, objs) {
    const P = S.P, EV = RG.evaluate(P, P.frame, { rest: new Set(P.objs.map(o => o.id)) }), defs = pointDefs(st.key, st);
    let bb = null; for (const o of objs) { const b = S.bbox(o, EV); if (b) bb = bb ? [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])] : b.slice(); }
    if (!bb) bb = [P.w * 0.3, P.h * 0.1, P.w * 0.7, P.h * 0.9];
    const W = Math.max(1, bb[2] - bb[0]), H = Math.max(1, bb[3] - bb[1]), cx = (bb[0] + bb[2]) / 2, pos = {};
    for (const d of defs) pos[d.k] = [cx + d.x * W, bb[1] + d.y * H];
    const ctx = { st, EV, objs, bb, W, H, cx, pos, defs, set: (k, p) => { if (pos[k] && p && Number.isFinite(p[0]) && Number.isFinite(p[1])) pos[k] = [p[0], p[1]]; } };
    try { if (REFINE[st.key]) REFINE[st.key](ctx); } catch (e) { console.warn('placement auto', e); }
    return { pos, bb, cx: ctx.axis ?? cx, dbg: ctx.dbg };
  }
  function silhouetteHuman(ctx) {
    const M = maskOf(ctx.objs, ctx.EV, ctx.bb); let top = -1, bot = -1;
    for (let y = 0; y < M.h; y++) if (M.runs(y).length) { if (top < 0) top = y; bot = y; }
    const h = bot - top; if (top < 0 || h < 30) return; ctx.dbg = { top, bot, w: M.w };
    const set = (k, x, y) => ctx.set(k, M.toW(x, y));
    let sx = 0, n = 0; for (let y = top; y < top + h * 0.15; y++) for (let x = 0; x < M.w; x++) if (M.m[y * M.w + x]) { sx += x; n++; }
    const cx = n ? sx / n : M.w / 2; ctx.axis = M.toW(cx, 0)[0];
    const near = (y, test) => { let best = null, bd = Infinity; for (const q of M.runs(y | 0)) { const m = (q[0] + q[1]) / 2; if (test && !test(q, m)) continue; const d = cx < q[0] ? q[0] - cx : cx > q[1] ? cx - q[1] : 0; if (d < bd) { bd = d; best = q; } } return best; };
    const central = y => { const q = near(y); return q && (cx >= q[0] - h * 0.05 && cx <= q[1] + h * 0.05) ? q : null; };
    // entrejambe : premier vide sous l'axe en partant des pieds, avec de la matière des deux côtés
    let crotch = null;
    for (let y = bot - Math.round(h * 0.03); y > top + h * 0.35; y--) {
      const gap = !M.on(cx, y) && !M.on(cx - 1, y) && !M.on(cx + 1, y), r = M.runs(y);
      const L = r.some(q => q[1] < cx && cx - q[1] < h * 0.3), R = r.some(q => q[0] > cx && q[0] - cx < h * 0.3);
      if (gap && L && R) crotch = y; else if (crotch !== null) break;
    }
    const legRun = (y, s) => near(y, (q, m) => s > 0 ? m > cx : m < cx);
    if (crotch !== null && bot - crotch > h * 0.15) {
      const ank = bot - h * 0.07, knee = (crotch + ank) / 2, hipY = crotch - h * 0.035;
      for (const [sd, s] of [['G', 1], ['D', -1]]) {
        const mid = y => { const q = legRun(y, s); return q ? (q[0] + q[1]) / 2 : cx + s * h * 0.05; };
        set('hanche.' + sd, mid(crotch + h * 0.02), hipY); set('genou.' + sd, mid(knee), knee); set('cheville.' + sd, mid(ank), ank);
        let ex = null; for (let y = bot; y > bot - h * 0.04; y--) { const q = legRun(y, s); if (q) { const x = s > 0 ? q[1] : q[0]; if (ex === null || s * x > s * ex) ex = x; } }
        if (ex !== null) set('orteils.' + sd, ex - s * h * 0.012, bot - h * 0.012);
      }
      set('bassin', cx, crotch - h * 0.06);
    }
    // cou : sous la partie la plus large de la tête, la silhouette se resserre (menton → base du cou) puis s'élargit (épaules)
    const wAt = y => { const q = central(y); return q ? q[1] - q[0] + 1 : 0; };
    let wh = 0, yh = top, best = null;
    for (let y = top; y < top + h * 0.5; y++) {
      const w = wAt(y); if (!w) continue;
      if (!best && w >= wh) { wh = w; yh = y; }
      if (wh && w < wh * 0.85 && (!best || w < best.w)) best = { y, w };
      if (best && w > best.w * 1.5) break;
    }
    let nTop = null, nBot = null, ys = null;
    if (best) for (let y = yh; y < top + h * 0.5; y++) { const w = wAt(y); if (w && w <= best.w * 1.12) { if (nTop === null) nTop = y; nBot = y; } else if (nTop !== null && w > best.w * 1.4) { ys = y; break; } }
    set('sommet', cx, top); const neck = nTop;
    if (nTop !== null) { set('cou_haut', cx, nTop); ctx.neck = true; set('cou_bas', cx, Math.max(nTop + h * 0.012, nBot)); }
    const yq = (ys !== null ? ys : top + h * 0.3) + h * 0.03, q = central(yq);
    if (q) { const half = (q[1] - q[0]) / 2, c0 = (q[0] + q[1]) / 2; for (const [sd, s] of [['G', 1], ['D', -1]]) set('epaule.' + sd, c0 + s * Math.max(half - h * 0.045, half * 0.55), yq); }
    ctx.head = [M.toW(cx - wh / 2, top)[0], M.toW(0, top)[1], M.toW(cx + wh / 2, 0)[0], M.toW(0, neck !== null ? neck : top + h * 0.24)[1]];
    Object.assign(ctx.dbg, { cx, yh, wh, neck: nTop, nBot, ys });
    // mains : point le plus éloigné de l'épaule, hors buste et hors jambes
    for (const [sd, s] of [['G', 1], ['D', -1]]) {
      if (!ctx.pos['epaule.' + sd]) continue;
      const E = M.toM(...ctx.pos['epaule.' + sd]), inner = Math.abs(E[0] - cx) * 0.75, yB = Math.min(bot - h * 0.12, top + h * 0.74);
      let best = null, bd = 0;
      for (let y = Math.round(E[1]); y < yB; y++) {
        const lr = crotch !== null && y > crotch ? legRun(y, s) : null;
        for (const r of M.runs(y)) for (let x = r[0]; x <= r[1]; x++) {
          if (s * (x - cx) < inner) continue; if (lr && x >= lr[0] && x <= lr[1]) continue;
          const d = Math.hypot(x - E[0], y - E[1]); if (d > bd) { bd = d; best = [x, y]; }
        }
      }
      if (best && bd > h * 0.16) {
        const v = [best[0] - E[0], best[1] - E[1]];
        const snap = (pt, rad) => { let ax = 0, ay = 0, k = 0; for (let y = Math.round(pt[1] - rad); y <= pt[1] + rad; y++) for (let x = Math.round(pt[0] - rad); x <= pt[0] + rad; x++) if (M.on(x, y) && s * (x - cx) >= inner) { ax += x; ay += y; k++; } return k ? [ax / k, ay / k] : pt; };
        const co = snap([E[0] + v[0] * 0.47, E[1] + v[1] * 0.47], h * 0.035), po = snap([E[0] + v[0] * 0.82, E[1] + v[1] * 0.82], h * 0.03);
        set('coude.' + sd, ...co); set('poignet.' + sd, ...po); set('main.' + sd, best[0] - v[0] * 0.02, best[1] - v[1] * 0.02);
      } else { set('coude.' + sd, E[0] + s * h * 0.05, E[1] + h * 0.13); set('poignet.' + sd, E[0] + s * h * 0.08, E[1] + h * 0.25); set('main.' + sd, E[0] + s * h * 0.09, E[1] + h * 0.31); }
    }
    const tb = ctx.pos.torse, a = ctx.pos.cou_bas, b = ctx.pos.bassin; if (tb && a && b) ctx.set('torse', [ctx.axis, (a[1] + b[1]) / 2]);
  }
  /* personnages en pièces détachées : les extrémités des pièces nommées donnent les articulations */
  function partsHuman(ctx) {
    const parts = partsOf(ctx.objs, ctx.EV); if (!parts.length) return;
    const axis = ctx.axis ?? ctx.cx, by = {}, SIDED = ['epaule', 'bras', 'avant_bras', 'main', 'cuisse', 'jambe', 'pied', 'oeil', 'sourcil', 'oreille', 'pupille'];
    for (const p of parts) { const id = ident(p.name); if (!id) continue; const k = SIDED.includes(id.base) ? id.base + '.' + (id.side || (p.c[0] >= axis ? 'G' : 'D')) : id.base; if (!by[k] || p.pts.length > by[k].pts.length) by[k] = p; }
    const set = ctx.set, pos = ctx.pos, ends = (p, ref) => (dist(p.e0, ref) <= dist(p.e1, ref) ? [p.e0, p.e1] : [p.e1, p.e0]);
    const far = (p, ref) => { let b = null, bd = -1; for (const q of p.pts) { const d = dist(q, ref); if (d > bd) { bd = d; b = q; } } return b; };
    const T = by.tete, N = by.cou, C = by.poitrine || by.ventre, Bs = by.bassin;
    const neckOk = ctx.neck && T && pos.cou_haut[1] > T.bb[1] + (T.bb[3] - T.bb[1]) * 0.5 && pos.cou_haut[1] < T.bb[3] + (T.bb[3] - T.bb[1]) * 0.3;
    if (T) { const h = T.bb[3] - T.bb[1]; set('sommet', [T.c[0], T.bb[1]]); if (!neckOk) set('cou_haut', [T.c[0], T.bb[3] - h * 0.1]); else set('cou_haut', [T.c[0], pos.cou_haut[1]]); ctx.head = [T.bb[0], T.bb[1], T.bb[2], Math.min(T.bb[3], pos.cou_haut[1] + h * 0.04)]; }
    if (N) { const h = N.bb[3] - N.bb[1]; set('cou_haut', [N.c[0], N.bb[1] + h * 0.25]); set('cou_bas', [N.c[0], N.bb[3] - h * 0.15]); }
    if (C) { const w = C.bb[2] - C.bb[0], h = C.bb[3] - C.bb[1]; if (!N && !neckOk) set('cou_bas', [C.c[0], C.bb[1] + h * 0.04]); set('epaule.G', [C.bb[2] - w * 0.14, C.bb[1] + h * 0.12]); set('epaule.D', [C.bb[0] + w * 0.14, C.bb[1] + h * 0.12]); if (!Bs) set('bassin', [C.c[0], C.bb[3] - h * 0.06]); }
    if (T && pos.cou_bas[1] - pos.cou_haut[1] < (T.bb[3] - T.bb[1]) * 0.08) set('cou_bas', [pos.cou_haut[0], pos.cou_haut[1] + (T.bb[3] - T.bb[1]) * 0.08]);
    if (Bs) { const h = Bs.bb[3] - Bs.bb[1], w = Bs.bb[2] - Bs.bb[0]; set('bassin', [Bs.c[0], Bs.bb[1] + h * 0.3]); set('hanche.G', [Bs.c[0] + w * 0.22, Bs.bb[1] + h * 0.6]); set('hanche.D', [Bs.c[0] - w * 0.22, Bs.bb[1] + h * 0.6]); }
    if (pos.cou_bas && pos.bassin) set('torse', [(pos.cou_bas[0] + pos.bassin[0]) / 2, (pos.cou_bas[1] + pos.bassin[1]) / 2]);
    for (const sd of ['G', 'D']) {
      const A = by['bras.' + sd], F = by['avant_bras.' + sd], Hn = by['main.' + sd];
      let el = null, wr = null;
      if (A) { const [a0, a1] = ends(A, pos['epaule.' + sd] || pos.cou_bas); set('epaule.' + sd, a0); el = a1; if (!F) { set('coude.' + sd, lerp(a0, a1, 0.48)); set('poignet.' + sd, lerp(a0, a1, 0.84)); set('main.' + sd, a1); } }
      if (F) { const [f0, f1] = ends(F, el || pos['coude.' + sd]); el = el ? lerp(el, f0, 0.5) : f0; set('coude.' + sd, el); wr = f1; if (!Hn) { set('poignet.' + sd, lerp(el, f1, 0.8)); set('main.' + sd, f1); } }
      if (Hn) { const [h0, h1] = ends(Hn, wr || pos['poignet.' + sd]); set('poignet.' + sd, wr ? lerp(wr, h0, 0.5) : h0); set('main.' + sd, h1); }
      const Th = by['cuisse.' + sd], Sh = by['jambe.' + sd], Ft = by['pied.' + sd];
      let kn = null, an = null;
      if (Th) { const [t0, t1] = ends(Th, pos.bassin); set('hanche.' + sd, t0); kn = t1; if (!Sh) set('genou.' + sd, t1); }
      if (Sh) { const [s0, s1] = ends(Sh, kn || pos['genou.' + sd]); kn = kn ? lerp(kn, s0, 0.5) : s0; set('genou.' + sd, kn); an = s1; if (!Ft) set('cheville.' + sd, lerp(kn, s1, 0.9)); }
      if (Ft) { // cheville : dans le haut du pied, dans l'axe de la jambe
        const fh = Ft.bb[3] - Ft.bb[1], ref = an || pos['cheville.' + sd], ch = [clamp(ref[0], Ft.bb[0], Ft.bb[2]), Math.min(ref[1], Ft.bb[1] + fh * 0.35)];
        set('cheville.' + sd, ch); const tip = far(Ft, ch); set('orteils.' + sd, [tip[0] - Math.sign(tip[0] - ch[0]) * fh * 0.1, Ft.bb[1] + fh * 0.72]);
      }
    }
    for (const k of ['oeil', 'sourcil', 'oreille']) for (const sd of ['G', 'D']) if (by[k + '.' + sd]) set(k + '.' + sd, by[k + '.' + sd].c);
    if (by.bouche) set('bouche', by.bouche.c);
  }
  /* yeux, sourcils, bouche : formes du dessin dans la tête (blanc des yeux, traits sombres allongés, bouche centrée) */
  function faceFromStrokes(ctx) {
    const hb = ctx.head; if (!hb) return; const hw = hb[2] - hb[0], hh = hb[3] - hb[1]; if (hw <= 0 || hh <= 0) return;
    const hx = ctx.axis ?? (hb[0] + hb[2]) / 2, cands = [];
    for (const o of ctx.objs) {
      if (o.kind !== 'gp') continue; const W = RG.worldOf(o, ctx.EV);
      for (const L of liveLayers(o)) for (const s of L.frames[0].s) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < s.p.length; i += 2) { const p = ap(W, s.p[i], s.p[i + 1]); x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
        const m = o.mats[s.m] || {}, c = [(x0 + x1) / 2, (y0 + y1) / 2], bw = x1 - x0, bh = y1 - y0, col = m.fo ? m.fc : m.so ? m.sc : null;
        if (!col || c[0] < hb[0] || c[0] > hb[2] || c[1] < hb[1] || c[1] > hb[3] || bw > hw * 0.6) continue;
        cands.push({ c, bw, bh, area: Math.max(1, bw * bh), l: lum(col), sat: sat(col) });
      }
    }
    // yeux : une paire symétrique de formes compactes, d'abord des blancs d'yeux, sinon des points sombres
    const eyeLike = q => q.bw > hw * 0.025 && q.bw < hw * 0.38 && q.bh < hh * 0.4 && q.bw / Math.max(1, q.bh) > 0.35 && q.bw / Math.max(1, q.bh) < 2.8 && q.c[1] > hb[1] + hh * 0.2 && q.c[1] < hb[1] + hh * 0.85 && Math.abs(q.c[0] - hx) > hw * 0.04 && Math.abs(q.c[0] - hx) < hw * 0.42;
    const pair = test => {
      const L = cands.filter(q => eyeLike(q) && test(q)); let best = null, bs = 1;
      for (const a of L) for (const b of L) {
        if (a.c[0] <= hx || b.c[0] >= hx) continue;
        const sc = Math.abs(a.c[1] - b.c[1]) / hh * 4 + Math.abs((a.c[0] + b.c[0]) / 2 - hx) / hw * 3 + Math.abs(a.area - b.area) / Math.max(a.area, b.area) * 0.6;
        if (sc < bs || sc === bs && best && a.area > best[0].area) { bs = sc; best = [a, b]; }
      }
      return best;
    };
    const P = pair(q => q.l > 0.82 && q.sat < 0.2) || pair(q => q.l < 0.32);
    if (!P) return;
    const eyes = { G: P[0], D: P[1] }; ctx.set('oeil.G', P[0].c); ctx.set('oeil.D', P[1].c);
    for (const sd of ['G', 'D']) {
      const e = eyes[sd];
      const br = cands.filter(q => q.l < 0.5 && q.bw > q.bh * 1.4 && q.bw > Math.max(hw * 0.04, e.bw * 0.6) && q.c[1] < e.c[1] - e.bh * 0.35 && e.c[1] - q.c[1] < hh * 0.3 && Math.abs(q.c[0] - e.c[0]) < hw * 0.2 && q !== e).sort((a, b) => dist(a.c, e.c) - dist(b.c, e.c))[0];
      ctx.set('sourcil.' + sd, br ? br.c : [e.c[0], e.c[1] - e.bh * 0.5 - hh * 0.07]);
    }
    const ey = Math.max(P[0].c[1] + P[0].bh * 0.5, P[1].c[1] + P[1].bh * 0.5), ed = Math.abs(P[0].c[0] - P[1].c[0]);
    const mo = cands.filter(q => q.c[1] > ey + hh * 0.03 && q.c[1] < ey + ed * 1.6 && Math.abs(q.c[0] - hx) < ed * 0.45 && q.bw > q.bh * 1.15 && q.bw < ed * 1.4 && q.l < 0.9).sort((a, b) => b.bw - a.bw)[0];
    ctx.set('bouche', mo ? mo.c : [hx, ey + ed * 0.55]);
  }
  const REFINE = {
    humain(ctx) { silhouetteHuman(ctx); partsHuman(ctx); if (ctx.st.parts.visage) faceFromStrokes(ctx); },
    tete(ctx) {
      const M = maskOf(ctx.objs, ctx.EV, ctx.bb); let top = -1, bot = -1; for (let y = 0; y < M.h; y++) if (M.runs(y).length) { if (top < 0) top = y; bot = y; } if (top < 0) return;
      const h = bot - top, cx = M.toM(ctx.cx, 0)[0], wAt = y => { let b = 0; for (const q of M.runs(y | 0)) if (cx >= q[0] - 2 && cx <= q[1] + 2) b = q[1] - q[0]; return b; };
      let yh = top, wh = 0; for (let y = top; y < top + h * 0.6; y++) { const w = wAt(y); if (w > wh) { wh = w; yh = y; } }
      let neck = null, wn = Infinity; for (let y = yh; y < top + h * 0.95; y++) { const w = wAt(y); if (w && w < wn) { wn = w; neck = y; } if (neck !== null && w > wn * 1.5) break; }
      if (neck !== null && wn < wh * 0.85) { ctx.set('cou_haut', M.toW(cx, neck - h * 0.03)); ctx.set('cou_bas', M.toW(cx, Math.min(bot - h * 0.04, neck + h * 0.08))); }
      ctx.head = [M.toW(cx - wh / 2, 0)[0], M.toW(0, top)[1], M.toW(cx + wh / 2, 0)[0], ctx.pos.cou_haut[1]];
      faceFromStrokes(ctx);
    },
    chaine(ctx) {
      const M = maskOf(ctx.objs, ctx.EV, ctx.bb, 200), pts = []; for (let y = 0; y < M.h; y++) for (let x = 0; x < M.w; x++) if (M.m[y * M.w + x]) pts.push([x, y]); if (pts.length < 10) return;
      const g = geom(pts), ax = [g.e1[0] - g.e0[0], g.e1[1] - g.e0[1]], L = Math.hypot(ax[0], ax[1]) || 1, u = [ax[0] / L, ax[1] / L];
      const base = g.e0[1] >= g.e1[1] ? g.e0 : g.e1, sg = base === g.e0 ? 1 : -1, pr = q => ((q[0] - g.c[0]) * u[0] + (q[1] - g.c[1]) * u[1]) * sg;
      const prs = pts.map(pr), lo = Math.min(...prs), hi = Math.max(...prs), n = ctx.st.n, step = (hi - lo) / n;
      for (let i = 0; i < n; i++) { const t = lo + (hi - lo) * (0.03 + 0.94 * i / (n - 1)); let sx = 0, sy = 0, k = 0; pts.forEach((q, j) => { if (Math.abs(prs[j] - t) < step * 0.5) { sx += q[0]; sy += q[1]; k++; } }); if (k) ctx.set('p' + (i + 1), M.toW(sx / k, sy / k)); }
    }
  };

  /* ======================= État de l'outil ======================= */
  let AR = null, last = null;
  function start(st, objIds) {
    const P = S.P, objs = (objIds || []).map(id => S.byId(id)).filter(Boolean); const list = objs.length ? objs : targetsOf(P);
    if (!list.length) return toast('Aucun dessin à rigger : importez d\'abord un SVG ou une image');
    S.stop(); S.mode = 'object'; S.bsel.clear();
    AR = S.AR = { st, objs: list.map(o => o.id), defs: [], pts: {}, est: {}, act: null, names: innerWidth > 760, tab: 'pts', hl: null, links: {}, fold: false, axis: 0 };
    const keep = st.saved || null, okSet = st.savedOk ? new Set(st.savedOk) : null; delete st.saved; delete st.savedOk;
    regen(keep, okSet);
    $('#rig').classList.add('ar'); ensurePanel();
    ui(); requestAnimationFrame(fitView);
  }
  /* Chaque point est indépendant : seuls les points que l'utilisateur n'a pas encore placés reçoivent l'estimation automatique.
     keep : positions enregistrées (retour aux points) ; okSet : clés réellement placées à la main (sinon toutes). */
  function regen(keep, okSet) {
    const st = AR.st, objs = AR.objs.map(id => S.byId(id)).filter(Boolean), g = guess(st, objs);
    AR.defs = pointDefs(st.key, st); AR.bb = g.bb; AR.axis = g.cx; AR.est = {};
    const old = AR.pts; AR.pts = {};
    for (const d of AR.defs) {
      const k = keep && keep[d.k], o = old[d.k], e = g.pos[d.k]; AR.est[d.k] = [e[0], e[1]];
      AR.pts[d.k] = k ? { x: k[0], y: k[1], ok: !okSet || okSet.has(d.k) } : o && o.ok ? o : { x: e[0], y: e[1], ok: false };
    }
    AR.parts = partsOf(objs, RG.evaluate(S.P, S.P.frame, { rest: new Set(S.P.objs.map(o => o.id)) }));
    if (!AR.defs.some(d => d.k === AR.act)) AR.act = (AR.defs.find(d => !AR.pts[d.k].ok) || AR.defs[0] || {}).k || null;
  }
  const posMap = () => Object.fromEntries(Object.entries(AR.pts).map(([k, v]) => [k, [v.x, v.y]]));
  const axisX = () => { const cs = AR.defs.filter(d => !d.side && !d.part && AR.pts[d.k]); return cs.length && TPL[AR.st.key].sym ? cs.reduce((s, d) => s + AR.pts[d.k].x, 0) / cs.length : AR.axis; };
  const twin = k => (k.endsWith('.G') ? k.slice(0, -2) + '.D' : k.endsWith('.D') ? k.slice(0, -2) + '.G' : null);
  // Déplacer un point ne touche jamais aux autres (pas de symétrie automatique, pas de squelette relié pendant le placement)
  function setPt(k, x, y, ok = true) { const p = AR.pts[k]; if (!p) return; p.x = x; p.y = y; if (ok) p.ok = true; }
  const placed = d => !!(AR.pts[d.k] && AR.pts[d.k].ok);
  const label = k => (AR.defs.find(d => d.k === k) || {}).label || k;
  // Miroir ponctuel, à la demande : copie le point actif sur son symétrique (qui reste ensuite libre)
  function mirror(k) {
    const t = twin(k), p = AR.pts[k], q = t && AR.pts[t];
    if (!q) return toast('Ce point n\'a pas de symétrique');
    q.x = 2 * axisX() - p.x; q.y = p.y; q.ok = true; toast(`Copié en miroir sur « ${label(t)} » : ajustez-le si besoin`);
  }
  /* Ajustement à la validation : chaque point non placé suit le déplacement des points placés voisins
     (interpolation pondérée par la distance, sans effet au-delà d'un quart de la hauteur du personnage). */
  function adjust() {
    const done = AR.defs.filter(placed), todo = AR.defs.filter(d => !placed(d)); if (!done.length || !todo.length) return 0;
    const ys = AR.defs.map(d => AR.est[d.k][1]), H = Math.max(1, Math.max(...ys) - Math.min(...ys)), R = 0.25 * H, e2 = (0.02 * H) ** 2;
    const dsp = done.map(d => { const e = AR.est[d.k], p = AR.pts[d.k]; return { e, dx: p.x - e[0], dy: p.y - e[1] }; });
    for (const d of todo) {
      const e = AR.est[d.k]; let sw = 1 / (R * R), sx = 0, sy = 0; // le terme 1/R² garde immobiles les points éloignés
      for (const q of dsp) { const dd = Math.hypot(e[0] - q.e[0], e[1] - q.e[1]), f = Math.max(0, 1 - dd / R), w = f * f / (dd * dd + e2); sw += w; sx += w * q.dx; sy += w * q.dy; }
      AR.pts[d.k].x = e[0] + sx / sw; AR.pts[d.k].y = e[1] + sy / sw;
    }
    return todo.length;
  }
  function advance() { const i = AR.defs.findIndex(d => d.k === AR.act); for (let j = 1; j <= AR.defs.length; j++) { const d = AR.defs[(i + j) % AR.defs.length]; if (!placed(d)) { AR.act = d.k; return; } } }
  function fitView() {
    if (!AR) return; const cv = $('#rgView'), dpr = S.dpr(), pn = $('#arPanel'), xs = [], ys = [];
    for (const p of Object.values(AR.pts)) { xs.push(p.x); ys.push(p.y); } if (AR.bb) { xs.push(AR.bb[0], AR.bb[2]); ys.push(AR.bb[1], AR.bb[3]); }
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), mobile = innerWidth <= 760;
    const hn = $('#rgHint'), pw = pn && !mobile ? (pn.offsetWidth + 16) * dpr : 0, ph = pn && mobile ? (pn.offsetHeight + 16) * dpr : 0, top = ((hn && hn.offsetHeight) || 22) * dpr + 14 * dpr;
    const aw = cv.width - pw, ah = cv.height - ph - top, z = Math.min(aw / ((x1 - x0) || 1), ah / ((y1 - y0) || 1)) * 0.86;
    S.view = { z, x: (aw - (x1 + x0) * z) / 2, y: top + (ah - (y1 + y0) * z) / 2 }; S.redraw();
  }

  /* ======================= Vue : points, aperçu des os, pièces ======================= */
  function draw(c, V, EV, dpr) {
    if (!AR) return; c.setTransform(1, 0, 0, 1, 0, 0);
    const P = q => ap(V, q[0], q[1]);
    // Pas de squelette ni de lignes entre les points pendant le placement : les os sont calculés à la validation.
    // pièce surlignée (onglet Pièces)
    if (AR.hl) { const pt = AR.parts.find(q => q.id === AR.hl); if (pt) { const a = P([pt.bb[0], pt.bb[1]]), b = P([pt.bb[2], pt.bb[3]]); c.setLineDash([5 * dpr, 4 * dpr]); c.strokeStyle = '#ff5277'; c.lineWidth = 2 * dpr; c.strokeRect(a[0] - 3, a[1] - 3, b[0] - a[0] + 6, b[1] - a[1] + 6); c.setLineDash([]); } }
    // points : plein = placé par vous ; contour pointillé = position estimée, à vérifier
    c.font = `600 ${10.5 * dpr}px Poppins,sans-serif`; c.textBaseline = 'middle';
    for (const d of AR.defs) {
      const q = AR.pts[d.k], p = P([q.x, q.y]), on = d.k === AR.act, r = (on ? 8 : 6) * dpr;
      if (on) { c.strokeStyle = d.col; c.lineWidth = 2 * dpr; c.beginPath(); c.arc(p[0], p[1], r + 5 * dpr, 0, 7); c.stroke(); }
      c.globalAlpha = q.ok ? 1 : 0.75; c.fillStyle = q.ok ? d.col : 'rgba(20,20,24,.6)'; c.strokeStyle = q.ok ? '#111' : d.col; c.lineWidth = 2 * dpr;
      c.setLineDash(q.ok ? [] : [3 * dpr, 2.5 * dpr]); c.beginPath(); c.arc(p[0], p[1], r, 0, 7); c.fill(); c.stroke(); c.setLineDash([]);
      c.globalAlpha = 1;
      if (AR.names || on) {
        const txt = d.label, w = c.measureText(txt).width, tx = p[0] + r + 6 * dpr, ty = p[1];
        c.fillStyle = on ? 'rgba(255,82,119,.92)' : 'rgba(18,18,22,.72)'; c.beginPath(); c.roundRect ? c.roundRect(tx - 4 * dpr, ty - 8 * dpr, w + 8 * dpr, 16 * dpr, 6 * dpr) : c.rect(tx - 4 * dpr, ty - 8 * dpr, w + 8 * dpr, 16 * dpr); c.fill();
        c.fillStyle = '#fff'; c.fillText(txt, tx, ty);
      }
    }
  }
  /* ======================= Saisie dans la vue ======================= */
  function op(p) {
    if (!AR) return null; const dpr = S.dpr(), V = S.VM(); let hit = null, bd = 18 * dpr;
    // les points estimés (non placés) n'attrapent le doigt que de très près : on peut poser le point actif juste à côté
    for (const d of AR.defs) { const q = AR.pts[d.k], s = ap(V, q.x, q.y), dd = Math.hypot(s[0] - p[0], s[1] - p[1]), lim = q.ok || d.k === AR.act ? bd : Math.min(bd, 9 * dpr); if (dd < lim) { bd = dd; hit = d.k; } }
    const sc = S.toScene(p[0], p[1]);
    if (!hit || (hit === AR.act && !AR.pts[hit].ok)) { // toucher le dessin (ou le point actif non placé) : place le point actif à cet endroit (glisser pour affiner), puis passe au suivant
      if (!AR.act) return null; const k = AR.act; setPt(k, sc[0], sc[1]); S.redraw();
      return { move: pp => { const s = S.toScene(pp[0], pp[1]); setPt(k, s[0], s[1]); }, up: () => { if (AR && AR.act === k) advance(); panel(); hint(true); S.redraw(); } };
    }
    AR.act = hit; const q = AR.pts[hit], off = [q.x - sc[0], q.y - sc[1]]; let moved = false; panel(); S.redraw();
    return { move: pp => { const s = S.toScene(pp[0], pp[1]); setPt(hit, s[0] + off[0], s[1] + off[1]); moved = true; }, up: () => { if (moved) { AR.pts[hit].ok = true; panel(); } hint(); } };
  }
  function hint(justPlaced) {
    if (!AR) return; const d = AR.defs.find(x => x.k === AR.act), n = AR.defs.filter(placed).length, N = AR.defs.length, sym = TPL[AR.st.key].sym;
    const txt = AR.tab === 'parts' ? 'Choisissez pour chaque pièce la partie du corps qu\'elle suit. Touchez une pièce dans la liste pour la repérer.'
      : n === N ? `✓ Les ${N} points sont placés. Vérifiez-les, puis touchez « Valider » : l'outil construit le squelette d'après vos points.`
      : d ? `${justPlaced ? '✓ ' : ''}Touchez l'endroit « ${d.label} »${sym && d.side ? ` (${d.side === 'G' ? 'à droite' : 'à gauche'} à l'écran)` : ''} · glissez un point pour l'ajuster · ${n}/${N} placés` : '';
    $('#rgHint').textContent = txt;
  }

  /* ======================= Panneau : personnage de référence, points, pièces ======================= */
  function ensurePanel() {
    let pn = $('#arPanel'); if (pn) return pn;
    pn = document.createElement('div'); pn.id = 'arPanel'; pn.className = 'arpanel'; $('#rgStage').appendChild(pn);
    pn.addEventListener('click', e => {
      const b = e.target.closest('[data-k],[data-a],[data-tab],[data-part],[data-hl]'); if (!b || !AR) return;
      if (b.dataset.tab) { AR.tab = b.dataset.tab; AR.hl = null; panel(); hint(); S.redraw(); return; }
      if (b.dataset.hl) { AR.hl = AR.hl === b.dataset.hl ? null : b.dataset.hl; panel(); S.redraw(); return; }
      if (b.dataset.k) { AR.act = b.dataset.k; panel(); hint(); S.redraw(); return; }
      const a = b.dataset.a;
      if (a === 'prev' || a === 'next') { const i = AR.defs.findIndex(d => d.k === AR.act), n = AR.defs.length; AR.act = AR.defs[(i + (a === 'next' ? 1 : n - 1)) % n].k; panel(); hint(); S.redraw(); }
      if (a === 'fold') { AR.fold = !AR.fold; panel(); requestAnimationFrame(fitView); }
      if (a === 'keep' || a === 'mirror' || a === 'unset' || a === 'reset') click(a);
      if (a === 'more' || a === 'less') { AR.st.n = clamp(AR.st.n + (a === 'more' ? 1 : -1), 2, 12); for (const k of Object.keys(AR.pts)) if (/^p\d+$/.test(k)) AR.pts[k].ok = false; regen(); panel(); hint(); S.redraw(); }
    });
    pn.addEventListener('change', e => {
      const t = e.target; if (!AR) return;
      if (t.dataset.part) { AR.st.parts[t.dataset.part] = t.checked; regen(); panel(); hint(); S.redraw(); }
      if (t.dataset.opt) { const was = AR.st.opts.gauche; AR.st.opts[t.dataset.opt] = t.checked; if (t.dataset.opt === 'gauche' && was !== t.checked) { for (const p of Object.values(AR.pts)) p.ok = false; regen(); } panel(); S.redraw(); }
      if (t.dataset.link) { AR.links[t.dataset.link] = t.value; }
    });
    return pn;
  }
  function panel() {
    const pn = ensurePanel(); if (!AR) return; const st = AR.st, t = TPL[st.key], d = AR.defs.find(x => x.k === AR.act), n = AR.defs.filter(placed).length;
    const multi = AR.parts.length > 1; if (!multi && AR.tab === 'parts') AR.tab = 'pts';
    let h = `<div class="arph"><b>${esc(t.name)}</b><span class="cnt">${n}/${AR.defs.length}</span><button class="ib" data-a="fold" aria-label="Replier">${icon(AR.fold ? 'up' : 'down')}</button></div>`;
    if (multi) h += `<div class="artabs"><button data-tab="pts" class="${AR.tab === 'pts' ? 'on' : ''}">Points de rig</button><button data-tab="parts" class="${AR.tab === 'parts' ? 'on' : ''}">Pièces (${AR.parts.length})</button></div>`;
    h += '<div class="arbody">';
    if (AR.tab === 'pts') {
      h += `<div class="arref">${mannequin(st.key, st, AR.act, innerWidth <= 760 ? 96 : 150)}</div>`;
      if (d) {
        h += `<div class="aract"><button class="ib" data-a="prev" aria-label="Point précédent">${icon('left')}</button><span><b style="color:${d.col}">${esc(d.label)}</b><small>${placed(d) ? 'placé · glissez pour ajuster' : 'position estimée · touchez votre personnage au bon endroit'}</small></span><button class="ib" data-a="next" aria-label="Point suivant">${icon('right')}</button></div>`;
        const tw = t.sym && twin(d.k) && AR.pts[twin(d.k)];
        h += `<div class="arbtns">${placed(d) ? '' : `<button data-a="keep">${icon('check')}<span>Garder ici</span></button>`}${tw ? `<button data-a="mirror">${icon('mirror')}<span>Copier en miroir</span></button>` : ''}${placed(d) ? `<button data-a="unset">${icon('undo')}<span>Retirer</span></button>` : ''}</div>`;
      }
      h += `<div class="arlist">${AR.defs.map(x => `<button class="arpt ${placed(x) ? 'ok' : ''} ${x.k === AR.act ? 'act' : ''}" data-k="${x.k}" style="color:${x.col}"><i></i><span style="color:#d7d7de">${esc(x.label)}</span></button>`).join('')}</div>`;
      if (t.chain) h += `<div class="arsec">Nombre de points</div><div class="arnum"><button class="ib" data-a="less" aria-label="Moins">${icon('minus')}</button><b>${st.n}</b><button class="ib" data-a="more" aria-label="Plus">${icon('plus')}</button></div>`;
      h += `<button class="arreset" data-a="reset">${icon('redo')}<span>Tout réinitialiser</span></button>`;
      if (Object.keys(t.parts).length) h += `<div class="arsec">Parties du modèle (ajouter / enlever)</div>` + Object.entries(t.parts).map(([k, [l]]) => `<label class="archk"><input type="checkbox" data-part="${k}" ${st.parts[k] ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('');
      h += `<div class="arsec">Options du rig</div>` + Object.entries(t.opts).map(([k, [l]]) => `<label class="archk"><input type="checkbox" data-opt="${k}" ${st.opts[k] ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('');
    } else {
      const { A } = dryRun(st, posMap()), bones = A.bones.filter(b => b.deform !== false), ax = axisX();
      h += `<p class="pnote" style="margin:4px 0 8px">Chaque pièce suivra à 100 % l'os choisi. « Auto » : d'après le nom du calque, sinon l'os le plus proche.</p>`;
      h += AR.parts.map(pt => { const g = guessLink(pt, bones, ax), cur = AR.links[pt.id] || ''; return `<div class="arpc ${AR.hl === pt.id ? 'hl' : ''}"><button class="arpcn" data-hl="${pt.id}">${icon('eye')}<span>${esc(pt.name)}</span></button><select data-link="${pt.id}"><option value="">Auto → ${esc(g || '—')}</option>${bones.map(b => `<option ${cur === b.name ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>`; }).join('');
    }
    h += '</div>'; pn.innerHTML = h; pn.classList.toggle('fold', AR.fold);
    const sv = pn.querySelector('.arref svg'); if (sv) sv.onclick = e => { const c2 = e.target.closest('[data-k]'); if (c2) { AR.act = c2.dataset.k; panel(); hint(); S.redraw(); } };
  }
  function tools() {
    const t = TPL[AR.st.key], b = (a, ic, l, on) => `<button class="rtb ${on ? 'on' : ''}" data-a="${a}">${icon(ic)}<span>${l}</span></button>`;
    $('#rgTools').innerHTML = b('auto', 'sparkle', 'Placement auto') + (t.sym ? b('mirror', 'mirror', 'Miroir') : '') + b('names', 'font', 'Noms', AR.names) + b('fit', 'ratio', 'Cadrer') + '<i class="rsep"></i>' + b('cancel', 'close', 'Annuler') + `<button class="rtb ardone" data-a="done">${icon('check')}<span>Valider</span></button>`;
    $('#rgOpt').hidden = true;
  }
  function ui() { if (!AR.objs.some(id => S.byId(id))) { stop(); return S.ui(); } $('#rgModeName').textContent = 'Rig automatique'; $('#rgTitle').textContent = S.P.name; tools(); panel(); hint(); S.drawTL(); S.redraw(); }
  function click(a) {
    if (!AR) return;
    const refresh = () => { panel(); hint(); S.redraw(); };
    if (a === 'auto') { const n = AR.defs.filter(placed).length; regen(); refresh(); toast(n ? `Points non placés ré-estimés · vos ${n} point(s) placé(s) ne bougent pas` : 'Points estimés automatiquement : vérifiez-les un par un'); }
    else if (a === 'mirror') { if (AR.act) { mirror(AR.act); refresh(); } }
    else if (a === 'keep') { if (AR.act) { AR.pts[AR.act].ok = true; advance(); refresh(); } }
    else if (a === 'unset') { const k = AR.act, e = k && AR.est[k]; if (e) { Object.assign(AR.pts[k], { x: e[0], y: e[1], ok: false }); refresh(); } }
    else if (a === 'reset') PA.confirmBox('Tout réinitialiser ?', 'Tous les points reviennent à leur position estimée. Les points que vous avez placés seront perdus.', 'Réinitialiser').then(ok => { if (!ok || !AR) return; for (const p of Object.values(AR.pts)) p.ok = false; regen(); AR.act = AR.defs[0] && AR.defs[0].k; refresh(); });
    else if (a === 'names') { AR.names = !AR.names; tools(); S.redraw(); }
    else if (a === 'fit') fitView();
    else if (a === 'cancel') cancel();
    else if (a === 'done') validate();
  }
  /* Valider : si des points n'ont pas été placés à la main, on le signale avant de construire */
  function validate() {
    if (!AR) return; const todo = AR.defs.filter(d => !placed(d));
    if (!todo.length) return finish();
    const names = todo.slice(0, 8).map(d => esc(d.label)).join(', ') + (todo.length > 8 ? '…' : '');
    openSheet(`<h3>${todo.length} point(s) non placé(s)</h3><p class="pnote">Vous n'avez pas encore placé : ${names}.<br>Si vous validez maintenant, ces points seront ajustés automatiquement d'après ceux que vous avez placés.</p>
      <button class="mi" data-x="place">${icon('target')}<span>Les placer maintenant</span></button>
      <button class="mi" data-x="go">${icon('check')}<span>Valider quand même</span></button>`, s => (s.onclick = e => {
      const b = e.target.closest('[data-x]'); if (!b) return; closeSheet(); if (!AR) return;
      if (b.dataset.x === 'go') return finish();
      AR.act = todo[0].k; AR.tab = 'pts'; panel(); hint(); S.redraw();
    }));
  }
  function stop() { AR = S.AR = null; $('#rig').classList.remove('ar'); const pn = $('#arPanel'); if (pn) pn.remove(); }
  function cancel() { if (!AR) return; stop(); S.mode = 'object'; S.ui(); S.fit(); toast('Rig automatique annulé'); }

  /* ======================= Construction finale ======================= */
  function clearOld(P) {
    const old = P.autorig; if (!old) return;
    const arm = old.arm && S.byId(old.arm);
    if (arm) { P.objs = P.objs.filter(o => o !== arm); for (const o of P.objs) { if (o.parent && o.parent.id === arm.id) o.parent = null; if (o.mods) o.mods = o.mods.filter(m => !(m.type === 'armature' && m.obj === arm.id)); } }
    P.drivers = (P.drivers || []).filter(d => d.auto !== old.tag); P.actions = P.actions.filter(a => a.auto !== old.tag || a.id === P.act && (P.act = null));
    if (!P.actions.length) { const a = { id: uid(), name: 'Animation', curves: {} }; P.actions.push(a); }
    if (!P.actions.some(a => a.id === P.act)) P.act = P.actions[0].id;
    if (P.lip && P.lip.auto === old.tag) P.lip = null;
  }
  function bind(c, objs) {
    const P = S.P, A = c.A, deform = A.bones.filter(b => b.deform !== false), body = deform.filter(b => !FACE.test(b.name)).map(b => b.name), ax = axisX();
    let pieces = 0, auto = 0; const linked = {};
    for (const o of objs) {
      o.mods = (o.mods || []).filter(m => m.type !== 'armature'); o.groups = [];
      for (const set of RG.pointSets(o)) { const wg = set.wg; for (const k of Object.keys(wg)) delete wg[k]; }
      if (o.kind === 'img') { o.wg = {}; if (!o.mesh) { const r = o.w / o.h; o.mesh = { c: clamp(Math.round(10 * Math.sqrt(r)), 3, 16), r: clamp(Math.round(10 / Math.sqrt(r)), 3, 16) }; } }
      S.setParent(o, A, null);
      o.mods.unshift(RG.mod('armature', { obj: A.id }));
      const multi = o.kind === 'gp' && liveLayers(o).length > 1;
      if (multi) {
        for (const pt of AR.parts.filter(q => q.o === o)) {
          const bn = AR.links[pt.id] || guessLink(pt, A.bones, ax); if (!bn) continue; linked[pt.id] = bn;
          for (const fr of pt.L.frames) for (const s of fr.s) s.wg = { [bn]: new Array(s.p.length >> 1).fill(1) };
          pieces++;
        }
      } else if (body.length === 1) { for (const set of RG.pointSets(o)) set.wg[body[0]] = new Array(set.pts.length >> 1).fill(1); auto++; }
      else { RG.autoWeights(P, o, A, 'auto', { only: body }); auto++; }
      if (o.kind === 'gp') faceAssign(c, o, multi ? linked : null);
      for (const b of deform) if (!o.groups.includes(b.name)) o.groups.push(b.name);
      o.ag = 0;
    }
    return { pieces, auto, linked };
  }
  function faceAssign(c, o, linked) {
    const A = c.A, B = c.B, hb = B.tete; if (!hb) return 0;
    const feats = []; for (const b of A.bones) { const m = b.name.match(/^(oeil|sourcil|bouche)(\.[GD])?$/); if (m) feats.push({ b: b.name, kind: m[1], at: b.head }); }
    if (!feats.length) return 0;
    const P = S.P, EV = RG.evaluate(P, P.frame, { rest: new Set([A.id, o.id]) }), Ae = EV.arms.get(A.id), K = mul(Ae.Wi, RG.worldOf(o, EV));
    const hs = dist(hb.head, hb.tail), hc = lerp(hb.head, hb.tail, 0.5), R = { oeil: 0.2, sourcil: 0.16, bouche: 0.26 }, eyes = new Map(); let n = 0;
    for (const L of o.layers) {
      if (linked && !['tete', 'cou'].includes(linked[o.id + '/' + L.id])) continue;
      for (const fr of L.frames) for (const s of fr.s) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let i = 0; i < s.p.length; i += 2) { const q = ap(K, s.p[i], s.p[i + 1]); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
        const cen = [(x0 + x1) / 2, (y0 + y1) / 2]; if (Math.hypot(x1 - x0, y1 - y0) > hs * 0.5 || dist(cen, hc) > hs * 0.85) continue;
        let best = null, bd = 1; for (const f of feats) { const d = dist(cen, f.at) / (hs * R[f.kind]); if (d < bd) { bd = d; best = f; } }
        if (!best) continue;
        s.wg = { [best.b]: new Array(s.p.length >> 1).fill(1) }; n++;
        if (best.kind === 'oeil') { if (!eyes.has(best.b)) eyes.set(best.b, []); eyes.get(best.b).push({ s, area: (x1 - x0) * (y1 - y0), bb: [x0, y0, x1, y1], cen }); }
      }
    }
    for (const [eb, list] of eyes) {
      const pb = eb.replace('oeil', 'pupille'); if (!B[pb] || list.length < 2) continue; list.sort((a, b) => b.area - a.area); const big = list[0];
      for (const it of list.slice(1)) if (it.area < big.area * 0.6 && it.cen[0] > big.bb[0] && it.cen[0] < big.bb[2] && it.cen[1] > big.bb[1] && it.cen[1] < big.bb[3]) it.s.wg = { [pb]: new Array(it.s.p.length >> 1).fill(1) };
    }
    return n;
  }
  function finish() {
    if (!AR) return; const P = S.P, st = AR.st, objs = AR.objs.map(id => S.byId(id)).filter(Boolean); if (!objs.length) { stop(); return toast('Les dessins ont disparu'); }
    const done = AR.defs.filter(placed).map(d => d.k); adjust();
    const pos = posMap(), H = heightOf(pos), tag = (P.autorig && P.autorig.tag) || uid(); let res = null;
    const saveSt = JSON.parse(JSON.stringify({ key: st.key, n: st.n, parts: st.parts, opts: st.opts })), links = { ...AR.links };
    try {
      S.commit(() => {
        clearOld(P);
        const A = newArm('Rig auto · ' + TPL[st.key].name.replace(/ \(.*\)$/, '')); A.z = 99; P.objs.push(A);
        const c = context(st, pos, H, P, A, tag); BUILD[st.key](c);
        const b = bind(c, objs); if (c.lip) P.lip = c.lip;
        const acts = makeAnims(c);
        P.autorig = { tag, arm: A.id, ...saveSt, pts: Object.fromEntries(Object.entries(pos).map(([k, v]) => [k, P2(v)])), done, links, objs: objs.map(o => o.id) };
        P.active = A.id; A.ab = null;
        res = { A, c, b, acts };
      }, { panel: false });
    } catch (e) { console.error(e); toast('Construction impossible : ' + (e.message || e)); return; }
    last = { st: saveSt, objs: objs.map(o => o.id), pts: pos, done };
    stop(); S.mode = 'pose'; S.ab = null; S.bsel.clear(); S.ui(); S.fit();
    resultSheet(res);
  }
  function resultSheet({ A, c, b, acts }) {
    const ctl = A.bones.filter(x => x.deform === false).length, ik = A.bones.reduce((s, x) => s + x.cons.filter(k => k.type === 'ik').length, 0), dr = (S.P.drivers || []).filter(d => d.auto === c.tag).length;
    openSheet(`<h3>${icon('check')} Rig créé</h3><p class="pnote">${A.bones.length} os dont ${ctl} contrôles · ${ik} chaîne(s) IK${dr ? ` · ${dr} pilote(s) (clignement)` : ''}${b.pieces ? ` · ${b.pieces} pièce(s) reliée(s)` : ''}${c.lip ? ' · bouche prête pour la synchro labiale' : ''}. Tout reste modifiable : mode Pose pour animer, Édition du squelette, Peinture de poids, ⋮ → « Rig automatique : replacer les points ».</p>
      ${acts.length ? `<div class="arsec">Essayer une animation prête</div>${acts.map(a => `<button class="mi" data-act="${a.id}">${icon('play')}<span>${esc(a.name)}<br><small style="color:var(--mute);font-weight:400">${a.len} images · ${(a.len / S.P.fps).toFixed(1).replace('.', ',')} s</small></span></button>`).join('')}` : ''}
      <button class="mi" data-x="anim">${icon('play')}<span>Animer dans un projet</span></button>
      <button class="mi" data-x="redo">${icon('undo')}<span>Revenir aux points de rig</span></button>`, s => (s.onclick = e => {
      const t = e.target.closest('[data-act],[data-x]'); if (!t) return; closeSheet();
      if (t.dataset.act) return playAction(t.dataset.act);
      if (t.dataset.x === 'redo') { S.undo(); restartLast(); }
      if (t.dataset.x === 'anim' && PA.Char) PA.Char.animateIn(S.P.id);
    }));
  }
  function playAction(id) {
    const P = S.P, a = P.actions.find(x => x.id === id); if (!a) return;
    S.commit(() => { P.act = a.id; P.start = 1; P.end = Math.max(2, a.len || P.end); for (const o of P.objs) if (o.kind === 'arm') for (const k in o.pose) o.pose[k] = RG.rest0(); RG.applyAction(P, 1); }, { panel: false });
    S.setFrame(1); S.play(); toast('Animation : ' + a.name + ' (modifiable dans la timeline)');
  }
  function restartLast() { if (!last) return; const st = { ...JSON.parse(JSON.stringify(last.st)), saved: last.pts, savedOk: last.done }; start(st, last.objs); }

  /* ======================= Animations prêtes ======================= */
  function makeAnims(c) {
    const P = c.P, list = (ANIM[c.st.key] || (() => []))(c), out = [];
    for (const [name, len, fn] of list) {
      const a = { id: uid(), name: RG.uniqueName(name, P.actions.map(x => x.name)), curves: {}, auto: c.tag, len };
      const k = (bn, ch, f, v, i = 'b') => { const b = c.B[bn]; if (b) RG.setKey(a, RG.bpath(c.A, b, ch), Math.round(f), r2(v * 1000) / 1000 === 0 ? 0 : Math.round(v * 1000) / 1000, i); };
      try { fn(k, len); } catch (e) { console.warn(name, e); continue; }
      if (Object.keys(a.curves).length) { P.actions.push(a); out.push(a); }
    }
    return out;
  }
  const bl = (c, n) => (c.B[n] ? dist(c.B[n].head, c.B[n].tail) : 0);
  const sec = (c, s) => Math.max(4, Math.round(s * c.P.fps));
  const keys = (k, bn, ch, n, list, i) => list.forEach(([t, v]) => k(bn, ch, 1 + t * n, v, i));
  function faceAnims(c, out) {
    const { B } = c;
    if (B.ctrl_cligne) out.push(['Clignement et regard', sec(c, 3), (k, n) => {
      const K = -c.blinkK; keys(k, 'ctrl_cligne', 'ly', n, [[0, 0], [0.3, 0], [0.33, K], [0.37, 0], [0.74, 0], [0.77, K], [0.81, 0], [1, 0]], 'l');
      const X = c.lookX; keys(k, 'ctrl_yeux', 'lx', n, [[0, 0], [0.12, X], [0.45, X], [0.55, -X], [0.88, -X], [1, 0]]);
    }]);
    if (B.bouche) out.push(['Parole (démo)', sec(c, 2), (k, n) => { const seq = [1, 1.3, 0.35, 1.75, 0.7, 1.4, 0.35, 1.2, 0.8, 1.75, 0.6, 1.3, 1]; seq.forEach((v, i) => k('bouche', 'sy', 1 + Math.round(i * n / (seq.length - 1)), v, 'c')); }]);
  }
  const ANIM = {
    humain(c) {
      // amplitudes tirées des longueurs réelles de chaque côté (morphologies asymétriques : on prend le côté le plus court)
      const side = (a, b2, sd) => bl(c, a + sd) + bl(c, b2 + sd), m2 = (x, y) => Math.min(x || y, y || x);
      const { B, H } = c, leg = m2(side('cuisse.', 'jambe.', 'G'), side('cuisse.', 'jambe.', 'D')), arm = m2(side('bras.', 'avant_bras.', 'G'), side('bras.', 'avant_bras.', 'D')), armD = side('bras.', 'avant_bras.', 'D') || arm, out = [], ik = !!B['ik_pied.G'];
      out.push(['Repos (respiration)', sec(c, 2), (k, n) => {
        keys(k, 'poitrine', 'sx', n, [[0, 1], [0.5, 1.03], [1, 1]]); keys(k, 'tete', 'r', n, [[0, 0], [0.5, 0.025], [1, 0]]);
        if (ik) keys(k, 'corps', 'ly', n, [[0, 0], [0.5, -leg * 0.012], [1, 0]]);
        if (B['ik_main.G']) for (const sd of 'GD') keys(k, 'ik_main.' + sd, 'ly', n, [[0, 0], [0.5, H * 0.008], [1, 0]]);
      }]);
      if (ik) out.push(['Marche sur place', sec(c, 1), (k, n) => {
        const up = leg * 0.2, bob = leg * 0.04, sw = arm * 0.14;
        keys(k, 'ik_pied.G', 'ly', n, [[0, 0], [0.25, up], [0.5, 0], [1, 0]]); keys(k, 'ik_pied.D', 'ly', n, [[0, 0], [0.5, 0], [0.75, up], [1, 0]]);
        if (B['ik_main.G']) { keys(k, 'ik_main.G', 'ly', n, [[0, 0], [0.25, -sw * 0.3], [0.5, 0], [0.75, sw], [1, 0]]); keys(k, 'ik_main.D', 'ly', n, [[0, 0], [0.25, sw], [0.5, 0], [0.75, -sw * 0.3], [1, 0]]); }
        keys(k, 'corps', 'ly', n, [[0, -bob], [0.25, 0], [0.5, -bob], [0.75, 0], [1, -bob]]); keys(k, 'corps', 'r', n, [[0, 0], [0.25, -0.035], [0.5, 0], [0.75, 0.035], [1, 0]]); keys(k, 'tete', 'r', n, [[0, 0], [0.25, 0.03], [0.5, 0], [0.75, -0.03], [1, 0]]);
      }]);
      if (B['ik_main.D']) out.push(['Coucou (salut)', sec(c, 2), (k, n) => {
        const w = B['ik_main.D'].head, e = B['bras.D'].head, tg = [e[0] - armD * 0.32, e[1] - armD * 0.78], dx = tg[0] - w[0], dy = -(tg[1] - w[1]), sw = armD * 0.13;
        keys(k, 'ik_main.D', 'lx', n, [[0, 0], [0.2, dx], [0.3, dx - sw], [0.4, dx + sw], [0.5, dx - sw], [0.6, dx + sw], [0.7, dx - sw], [0.8, dx], [1, 0]]);
        keys(k, 'ik_main.D', 'ly', n, [[0, 0], [0.2, dy], [0.8, dy], [1, 0]]);
        keys(k, 'main.D', 'r', n, [[0, 0], [0.2, 0], [0.3, 0.3], [0.4, -0.3], [0.5, 0.3], [0.6, -0.3], [0.7, 0.3], [0.8, 0], [1, 0]]);
        keys(k, 'tete', 'r', n, [[0, 0], [0.25, 0.06], [0.8, 0.06], [1, 0]]);
      }]);
      if (ik) out.push(['Saut', sec(c, 1.5), (k, n) => {
        keys(k, 'corps', 'ly', n, [[0, 0], [0.2, -leg * 0.2], [0.3, 0], [0.45, leg * 0.5], [0.55, leg * 0.5], [0.7, 0], [0.78, -leg * 0.15], [0.9, 0], [1, 0]], 'l');
        for (const sd of 'GD') {
          keys(k, 'ik_pied.' + sd, 'ly', n, [[0, 0], [0.3, 0], [0.45, leg * 0.58], [0.55, leg * 0.58], [0.7, 0], [1, 0]], 'l');
          if (B['ik_main.' + sd]) keys(k, 'ik_main.' + sd, 'ly', n, [[0, 0], [0.2, -arm * 0.12], [0.45, arm * 0.7], [0.55, arm * 0.7], [0.72, 0], [0.8, -arm * 0.08], [1, 0]]);
        }
      }]);
      faceAnims(c, out); return out;
    },
    tete(c) {
      const hs = bl(c, 'tete'), out = [];
      faceAnims(c, out);
      out.push(['Oui (hochement)', sec(c, 1.5), (k, n) => { keys(k, 'tete', 'ly', n, [[0, 0], [0.2, -hs * 0.05], [0.4, 0], [0.6, -hs * 0.05], [0.8, 0], [1, 0]]); keys(k, 'tete', 'sy', n, [[0, 1], [0.2, 0.97], [0.4, 1], [0.6, 0.97], [0.8, 1], [1, 1]]); }]);
      out.push(['Non (de la tête)', sec(c, 1.5), (k, n) => { keys(k, 'tete', 'r', n, [[0, 0], [0.2, 0.08], [0.45, -0.08], [0.7, 0.06], [0.88, 0], [1, 0]]); keys(k, 'cou', 'r', n, [[0, 0], [0.2, 0.03], [0.45, -0.03], [0.7, 0.02], [1, 0]]); }]);
      return out;
    },
    quadrupede(c) {
      const { B } = c, f = c.opts.gauche ? -1 : 1, leg = bl(c, 'epaule_av.G') + bl(c, 'avant_bras_av.G'), out = [];
      if (B['ik_av.G']) out.push(['Marche', sec(c, 1), (k, n) => {
        const stride = leg * 0.3, lift = leg * 0.16;
        for (const [bn, ph] of [['ik_ar.G', 0], ['ik_av.G', 0.25], ['ik_ar.D', 0.5], ['ik_av.D', 0.75]]) for (let i = 0; i <= 8; i++) { const t = i / 8, a = 2 * Math.PI * (t + ph); k(bn, 'lx', 1 + t * n, -f * stride * Math.cos(a)); k(bn, 'ly', 1 + t * n, lift * Math.max(0, Math.sin(a))); }
        keys(k, 'corps', 'ly', n, [[0, 0], [0.25, -leg * 0.03], [0.5, 0], [0.75, -leg * 0.03], [1, 0]]); keys(k, 'tete', 'r', n, [[0, 0], [0.25, 0.04 * f], [0.5, 0], [0.75, 0.04 * f], [1, 0]]);
        if (B['queue.1']) keys(k, 'queue.1', 'r', n, [[0, 0.1], [0.5, -0.1], [1, 0.1]]);
      }]);
      if (B['queue.1']) out.push(['Remuer la queue', sec(c, 1), (k, n) => { keys(k, 'queue.1', 'r', n, [[0, 0], [0.25, 0.35], [0.75, -0.35], [1, 0]]); keys(k, 'queue.2', 'r', n, [[0, 0], [0.35, 0.45], [0.85, -0.45], [1, 0]]); }]);
      faceAnims(c, out); return out;
    },
    oiseau(c) {
      const { B } = c, f = c.opts.gauche ? -1 : 1, out = [], L = bl(c, 'patte.G') || c.H * 0.15;
      out.push(['Battement d\'ailes', sec(c, 0.5), (k, n) => {
        for (const sd of 'GD') { keys(k, 'aile.' + sd, 'r', n, [[0, 0], [0.25, -0.9 * f], [0.5, 0], [0.75, 0.5 * f], [1, 0]]); keys(k, 'aile_main.' + sd, 'r', n, [[0, 0], [0.35, -0.5 * f], [0.6, 0], [0.85, 0.35 * f], [1, 0]]); }
        if (B.centre) keys(k, 'centre', 'ly', n, [[0, 0], [0.25, -L * 0.08], [0.75, L * 0.08], [1, 0]]);
      }]);
      out.push(['Picorer', sec(c, 1.5), (k, n) => { keys(k, 'cou', 'r', n, [[0, 0], [0.3, -0.5 * f], [0.4, -0.55 * f], [0.55, 0], [1, 0]]); keys(k, 'tete', 'r', n, [[0, 0], [0.3, -0.3 * f], [0.55, 0], [1, 0]]); if (B.queue) keys(k, 'queue', 'r', n, [[0, 0], [0.3, -0.15 * f], [0.6, 0], [1, 0]]); }]);
      faceAnims(c, out); return out;
    },
    chaine(c) {
      const n0 = c.st.n, out = [];
      out.push(['Ondulation', sec(c, 1.5), (k, n) => { for (let i = 1; i < n0; i++) for (let s = 0; s <= 12; s++) { const t = s / 12; k('os.' + i, 'r', 1 + t * n, 0.22 * Math.sin(2 * Math.PI * t - (i - 1) * 0.8)); } }]);
      out.push(['Balancement', sec(c, 2), (k, n) => keys(k, 'os.1', 'r', n, [[0, 0], [0.25, 0.25], [0.75, -0.25], [1, 0]])]);
      return out;
    },
    rigide(c) {
      const L = bl(c, 'objet'), out = [], et = !!c.B.ctrl_haut;
      out.push(['Rebond', sec(c, 1), (k, n) => {
        keys(k, 'racine', 'ly', n, [[0, 0], [0.5, L * 0.9], [1, 0]]);
        if (et) keys(k, 'ctrl_haut', 'ly', n, [[0, -L * 0.22], [0.08, L * 0.12], [0.5, 0], [0.92, L * 0.12], [1, -L * 0.22]]);
        else { keys(k, 'objet', 'sy', n, [[0, 0.8], [0.08, 1.12], [0.5, 1], [0.92, 1.12], [1, 0.8]]); keys(k, 'objet', 'sx', n, [[0, 1.2], [0.08, 0.92], [0.5, 1], [0.92, 0.92], [1, 1.2]]); }
      }]);
      out.push(['Balancement', sec(c, 2), (k, n) => keys(k, 'objet', 'r', n, [[0, 0], [0.25, 0.25], [0.75, -0.25], [1, 0]])]);
      return out;
    }
  };
  /* Animations prêtes : choisir parmi les actions générées (menu ⋮) */
  S.presetSheet = () => {
    const P = S.P, tag = P.autorig && P.autorig.tag, list = P.actions.filter(a => tag && a.auto === tag);
    if (!list.length) return toast('Créez d\'abord un rig automatique (⋮ → Rig automatique)');
    openSheet(`<h3>Animations prêtes</h3><p class="pnote">Chaque animation est une action modifiable : clés dans la timeline, interpolation, contrôles.</p>${list.map(a => `<button class="mi" data-act="${a.id}">${icon(a.id === P.act ? 'check' : 'play')}<span>${esc(a.name)}<br><small style="color:var(--mute);font-weight:400">${a.len || '?'} images</small></span></button>`).join('')}`, s => (s.onclick = e => { const b = e.target.closest('[data-act]'); if (b) { closeSheet(); playAction(b.dataset.act); } }));
  };

  /* Retirer le rig automatique en gardant le dessin (annulable) */
  S.removeAutoRig = async () => {
    const P = S.P, R = P && P.autorig; if (!R) return;
    if (!await PA.confirmBox('Retirer le rig automatique ?', 'Le squelette, les contrôles, les pilotes et les animations prêtes seront supprimés. Le dessin est conservé (annulable avec ↶).', 'Retirer')) return;
    S.commit(() => {
      clearOld(P);
      for (const id of R.objs || []) { const o = S.byId(id); if (!o) continue; o.groups = []; for (const set of RG.pointSets(o)) for (const k of Object.keys(set.wg)) delete set.wg[k]; }
      delete P.autorig; P.active = (R.objs || []).find(id => S.byId(id)) || null; S.mode = 'object'; S.ab = null; S.bsel.clear();
    }, { panel: false });
    S.ui(); S.fit(); toast('Rig automatique retiré : le dessin est conservé');
  };

  /* ======================= Assistant : type, parties, dessin ======================= */
  S.autoRig = () => {
    const P = S.P; if (!P) return;
    if (P.autorig && S.byId(P.autorig.arm)) {
      return openSheet(`<h3>Rig automatique</h3>
        <button class="mi" data-x="re">${icon('target')}<span>Replacer les points et reconstruire<br><small style="color:var(--mute);font-weight:400">Reprend les points enregistrés ; le squelette, les poids et les animations prêtes sont recréés</small></span></button>
        <button class="mi" data-x="new">${icon('sparkle')}<span>Nouveau rig automatique<br><small style="color:var(--mute);font-weight:400">Autre type ou autre dessin (remplace le rig automatique actuel)</small></span></button>`, s => (s.onclick = e => {
        const b = e.target.closest('[data-x]'); if (!b) return; closeSheet();
        if (b.dataset.x === 'new') return wizard();
        const R = P.autorig, st = { key: R.key, n: R.n || 5, parts: { ...R.parts }, opts: { ...R.opts }, saved: R.pts, savedOk: R.done }; AR = null; start(st, R.objs); AR.links = { ...(R.links || {}) }; panel();
      }));
    }
    wizard();
  };
  function wizard() {
    const P = S.P, have = targetsOf(P), w = { key: 'humain', src: have.length ? 'scene' : 'svg' }; let st = defaultState(w.key);
    PA.openFull(`<div class="form arwiz"><div class="formtop"><button class="ib" id="awClose" aria-label="Fermer">${icon('close')}</button><span>Rig automatique</span></div>
      <p class="pnote">1. Choisissez le type de personnage ou d'objet. 2. Importez votre dessin (SVG conseillé, idéalement un calque par partie du corps). 3. Placez chaque point de rig au bon endroit sur votre dessin, en vous aidant du personnage de référence. Les points sont indépendants : aucun ne déplace les autres, quelle que soit la morphologie. 4. « Valider » : l'outil ajuste le squelette, les contrôles, les poids et les animations prêtes d'après vos points. Tout reste modifiable.</p>
      <div class="lab">Type</div><div class="awtypes" id="awT"></div>
      <div class="lab">Parties et options</div><div id="awO"></div>
      <div class="lab">Dessin à rigger</div><div class="awsrc" id="awS"></div>
      <div class="grow"></div><button class="cta" id="awGo">Placer les points de rig</button></div>`, f => {
      const render = () => {
        $('#awT', f).innerHTML = ORDER.map(k => `<button class="awt ${w.key === k ? 'on' : ''}" data-t="${k}">${mannequin(k, null, null, 84)}<b>${esc(TPL[k].name)}</b><small>${esc(TPL[k].sub)}</small></button>`).join('');
        const t = TPL[w.key];
        $('#awO', f).innerHTML = [...Object.entries(t.parts).map(([k, [l]]) => `<label class="archk"><input type="checkbox" data-part="${k}" ${st.parts[k] ? 'checked' : ''}><span>${esc(l)}</span></label>`), ...Object.entries(t.opts).map(([k, [l]]) => `<label class="archk"><input type="checkbox" data-opt="${k}" ${st.opts[k] ? 'checked' : ''}><span>${esc(l)}</span></label>`)].join('') || '<p class="pnote">Aucune option.</p>';
        const src = [have.length ? ['scene', 'layers', `Dessins déjà dans la scène (${have.length})`, have.map(o => o.name).slice(0, 4).join(', ')] : null, ['svg', 'upload', 'Importer un SVG…', 'Groupes → pièces (calques), couleurs → matériaux'], ['png', 'image', 'Importer une image PNG/JPG…', 'Déformée par un maillage'], ['demo', 'sparkle', 'Exemple : garçon en pièces détachées', 'SVG fourni avec Pixanim']].filter(Boolean);
        $('#awS', f).innerHTML = src.map(([k, ic, l, sub]) => `<button class="mi ${w.src === k ? 'on' : ''}" data-s="${k}">${icon(ic)}<span>${esc(l)}<br><small style="color:var(--mute);font-weight:400">${esc(sub)}</small></span>${w.src === k ? icon('check') : ''}</button>`).join('');
      };
      f.onclick = async e => {
        const b = e.target.closest('[data-t],[data-s],#awGo,#awClose'); if (!b) return;
        if (b.id === 'awClose') return PA.closeFull();
        if (b.dataset.t) { w.key = b.dataset.t; st = defaultState(w.key); render(); return; }
        if (b.dataset.s) { w.src = b.dataset.s; render(); return; }
        if (b.id === 'awGo') { const ids = await source(w.src); if (!ids) return; PA.closeFull(); start(st, ids); }
      };
      f.onchange = e => { const t = e.target; if (t.dataset.part) st.parts[t.dataset.part] = t.checked; if (t.dataset.opt) st.opts[t.dataset.opt] = t.checked; };
      render();
    });
  }
  async function source(kind) {
    const P = S.P;
    if (kind === 'scene') return targetsOf(P).map(o => o.id);
    let o = null;
    try {
      if (kind === 'svg' || kind === 'demo') {
        let text, name;
        if (kind === 'svg') { const f = await PA.pickFile('.svg,image/svg+xml'); if (!f) return null; text = await f.text(); name = (f.name || 'SVG').replace(/\.svg$/i, ''); }
        else { const r = await fetch('exemples/personnage-pieces-detachees.svg'); if (!r.ok) throw new Error('exemple introuvable'); text = await r.text(); name = 'Garçon (exemple)'; }
        o = RG.importSVG(text, P, name.slice(0, 24)); if (!o.layers.length) { toast('Aucun tracé dans ce SVG'); return null; }
      } else if (kind === 'png') {
        const f = await PA.pickFile('image/*'); if (!f) return null; const img = await PA.loadImage(URL.createObjectURL(f)), key = `${P.id}/~img/${uid()}`;
        await PA.DB.putMany([[key, f]]); RG.imgCache.set(key, img); const k = Math.min(1, P.w * 0.7 / img.width, P.h * 0.8 / img.height);
        o = RG.img((f.name || 'Image').replace(/\.\w+$/, '').slice(0, 24), key, Math.round(img.width * k), Math.round(img.height * k), P.w / 2, P.h / 2);
      }
    } catch (e) { console.error(e); toast(e.message || 'Fichier illisible'); return null; }
    if (!o) return null;
    S.commit(() => { o.z = Math.round((Math.max(0, ...P.objs.filter(x => x.kind !== 'arm').map(x => x.z || 0)) + 1) * 10) / 10; P.objs.push(o); P.active = o.id; S.mode = 'object'; }, { panel: false });
    return [o.id];
  }

  /* Quitter le rig (bouton retour) ou en ouvrir un autre met fin au placement en cours */
  $('#rgBack').addEventListener('click', () => { if (AR) stop(); });
  const open0 = S.open; S.open = async P => { if (AR) stop(); return open0(P); };

  /* API de l'outil (appelée par rig.js) */
  const API = { draw, op, click, cancel, ui: () => ui() };
  Object.defineProperty(S, 'AR', { configurable: true, get: () => (AR ? Object.assign(AR, API) : null), set: v => { AR = v; } });
  RG.autoRigGuess = (key, ids) => { const st = defaultState(key); return guess(st, ids.map(id => S.byId(id))); };
  RG.autoRigBuild = (P, st, pos) => { const A = newArm('test'), c = context(st, pos, heightOf(pos), P, A, 'test'); BUILD[st.key](c); return { A, c }; };
})(window.PA);
