/* Pixanim – Atelier Personnages : assistant pas à pas, pensé pour le téléphone.
   1 Dessin → 2 Articulations (guidées une par une, avec loupe) → 3 Pièces (reliées automatiquement) → 4 Tester → Animer dans un projet.
   Les points sont posés sur le dessin, un par un : rien n'est relié tant que le point n'est pas à sa place ; le squelette est construit d'après les points. */
(PA => {
  'use strict';
  const { $, esc, icon, toast, clamp, uid, openSheet, closeSheet } = PA;
  const RG = PA.RG, S = PA.Rig, { mul, inv, ap, det } = RG.M;
  const r1 = v => Math.round(v * 10) / 10;
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const segDist = (p, h, t) => { const dx = t[0] - h[0], dy = t[1] - h[1], l2 = dx * dx + dy * dy || 1, u = clamp(((p[0] - h[0]) * dx + (p[1] - h[1]) * dy) / l2, 0, 1); return Math.hypot(p[0] - h[0] - u * dx, p[1] - h[1] - u * dy); };

  /* ======================= Articulations d'un personnage humain ======================= */
  // ordre de placement ; .G = gauche du personnage (à droite sur l'écran, il nous fait face)
  const BASES = ['bassin', 'cou', 'tete', 'epaule.G', 'coude.G', 'poignet.G', 'doigts.G', 'epaule.D', 'coude.D', 'poignet.D', 'doigts.D',
    'hanche.G', 'genou.G', 'cheville.G', 'orteils.G', 'hanche.D', 'genou.D', 'cheville.D', 'orteils.D'];
  const PARENT = { cou: 'bassin', tete: 'cou', epaule: 'cou', coude: 'epaule', poignet: 'coude', doigts: 'poignet', hanche: 'bassin', genou: 'hanche', cheville: 'genou', orteils: 'cheville' };
  const SIDED = new Set(['epaule', 'coude', 'poignet', 'doigts', 'hanche', 'genou', 'cheville', 'orteils']);
  const BONE = { cou: 'torse', tete: 'tete', epaule: 'epaule', coude: 'bras', poignet: 'avant_bras', doigts: 'main', hanche: 'hanche', genou: 'cuisse', cheville: 'jambe', orteils: 'pied' };
  // nom affiché, féminin (pour « droite »), précision
  const LBL = {
    bassin: ['le bassin', 0, 'le centre des hanches, juste sous le nombril'], cou: ['la base du cou', 0, 'entre les deux épaules'], tete: ['le haut de la tête', 0, ''],
    epaule: ["l'épaule", 1, ''], coude: ['le coude', 0, ''], poignet: ['le poignet', 0, ''], doigts: ['le bout de la main', 1, 'facultatif'],
    hanche: ['la hanche', 1, 'en haut de la cuisse'], genou: ['le genou', 0, ''], cheville: ['la cheville', 1, ''], orteils: ['le bout du pied', 0, 'facultatif']
  };
  const OPTIONAL = new Set(['doigts', 'orteils']);
  const base = k => k.split('.')[0], side = k => k.split('.')[1] || null;
  const twin = k => side(k) === 'G' ? base(k) + '.D' : side(k) === 'D' ? base(k) + '.G' : null;
  const parentKey = k => { const pb = PARENT[base(k)]; return pb ? (SIDED.has(pb) ? pb + '.' + side(k) : pb) : null; };
  function label(k, cap) {
    const [n, fem] = LBL[base(k)] || [k, 0], sd = side(k), t = n + (sd === 'G' ? ' gauche' : sd === 'D' ? (fem ? ' droite' : ' droit') : '');
    return cap ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  }
  const shortLabel = k => label(k).replace(/^(le |la |l')/, '').replace(/^./, c => c.toUpperCase());
  // petit mannequin de repère (vue de face) : coordonnées sur 100 × 104
  const MAN = { bassin: [50, 54], cou: [50, 24], tete: [50, 3], 'epaule.G': [62, 26], 'coude.G': [68, 40], 'poignet.G': [72, 52], 'doigts.G': [74, 60],
    'hanche.G': [57, 56], 'genou.G': [59, 76], 'cheville.G': [60, 93], 'orteils.G': [67, 99] };
  for (const k of Object.keys(MAN)) if (side(k) === 'G') MAN[twin(k)] = [100 - MAN[k][0], MAN[k][1]];
  const COL = { G: '#4f8ef7', D: '#ff8c42', C: '#f5d33a', F: '#b18cff' };
  const colOf = k => !k ? COL.F : side(k) ? COL[side(k)] : COL.C;
  const IDX = { draw: 1, joints: 2, parts: 3, test: 4 }, TITLE = { draw: 'Dessin', joints: 'Articulations', parts: 'Pièces', test: 'Tester' };
  const nice = n => (PA.Char && PA.Char.niceName ? PA.Char.niceName(n) : n);

  /* ======================= État ======================= */
  let G = null; // état de l'écran (non enregistré)
  const D = () => S.P.guide; // état enregistré avec le personnage
  const drawings = () => S.P.objs.filter(o => (o.kind === 'gp' || o.kind === 'img') && !o.hide);
  const jByK = k => D().joints.find(j => j.k === k);
  const jById = id => D().joints.find(j => j.id === id);
  const armObj = () => { const d = D(); return d.arm ? S.byId(d.arm) : null; };

  const OV = { // branché sur l'atelier (S.GD, prioritaire sur le rig automatique) : dessin, saisie, interface
    get objs() { return G && (G.step === 'draw' || G.step === 'joints') ? drawings().map(o => o.id) : []; },
    draw: (c, V, EV, dpr) => draw(c, V, EV, dpr), op: (p, e) => op(p, e), ui: () => ui(),
    click: a => act(a), cancel: () => back()
  };

  S.builder = async () => {
    const P = S.P; if (!P) return;
    if (G) return ui();
    const d = P.guide || (P.guide = { v: 1, step: 'draw', mode: null, joints: [], skip: [], links: {}, arm: null, n: 0 });
    d.skip = d.skip || []; d.links = d.links || {}; d.joints = d.joints || [];
    if (PA.Char && PA.Char.returnTo) { d.returnTo = PA.Char.returnTo; PA.Char.returnTo = null; }
    const foreign = P.objs.filter(o => o.kind === 'arm' && o.id !== d.arm);
    if (foreign.length && !d.replace) {
      const ok = await PA.confirmBox('Remplacer le squelette ?', 'Ce personnage a déjà un squelette (atelier avancé ou rig automatique). L\'assistant va en construire un nouveau à partir de vos points : les expressions et la bouche existantes seront perdues.', 'Continuer');
      if (!ok) { if (!P.objs.some(o => o.kind === 'arm')) delete P.guide; return; }
      d.replace = true;
    }
    if (d.step === 'done') d.step = drawings().length ? 'joints' : 'draw';
    start(d.step);
  };
  function start(step) {
    S.stop(); S.mode = 'object'; S.bsel.clear(); S.ab = null;
    G = { step, cur: null, sel: null, add: false, hist: [], lens: null, pieces: [], links: {}, pc: null, drag: null };
    S.GD = OV; $('#rig').classList.add('ar', 'gd'); els();
    go(step);
  }
  function stop() {
    G = null; if (S.GD === OV) S.GD = null;
    $('#rig').classList.remove('ar', 'gd'); const t = $('#gdTop'), b = $('#gdBar'); if (t) t.hidden = true; if (b) b.hidden = true;
  }
  S.builderActive = () => !!G;
  const open0 = S.open; S.open = async P => { if (G) stop(); const r = await open0(P); if (P.guide && P.guide.step && P.guide.step !== 'done' && S.P === P) await S.builder(); return r; };
  const close0 = S.close; S.close = async () => { if (G) stop(); return close0(); };

  function go(step) {
    const d = D(); if (!G) return;
    if ((step === 'parts' || step === 'test') && !armObj()) step = 'joints';
    if (step === 'joints' && !drawings().length) step = 'draw';
    d.step = step; G.step = step; G.sel = null; G.lens = null; G.pc = null;
    if (step === 'joints') { G.add = d.mode === 'free'; refreshCur(); restPose(); }
    if (step === 'parts' || step === 'test') { G.pieces = piecesOf(); computeLinks(); }
    if (step === 'parts') restPose();
    ui(); requestAnimationFrame(fitView); S.save();
    if (step === 'draw' && !drawings().length) setTimeout(addSheet, 250);
    if (step === 'joints' && !d.mode) setTimeout(typeSheet, 250);
  }
  // Retour (bouton Android, Échap) : étape précédente ; à la première étape, on quitte (la progression est gardée)
  function back() {
    if (!G) return;
    if (G.step === 'test') return go(G.pieces.length > 1 ? 'parts' : 'joints');
    if (G.step === 'parts') return go('joints');
    if (G.step === 'joints') return go('draw');
    const d = D();
    if (d.returnTo) return leave(d.returnTo); // venu d'une animation (calques transformés) : on y retourne, rien n'est perdu
    S.close();
  }
  async function leave(id) {
    stop(); S.stop && S.stop(); await S.saveNow(true); $('#rig').classList.remove('active'); S.P = null;
    const bp = await PA.DB.get('projects', id).catch(() => null);
    if (bp) PA.App.openProject(id); else PA.App.home();
  }
  function restPose() { const A = armObj(); if (A) for (const id of Object.keys(A.pose)) A.pose[id] = RG.rest0(); }

  /* ======================= Étape 1 : dessin ======================= */
  function addSheet() {
    if (!G || G.step !== 'draw' || !$('#sheet').hidden) return;
    const mi = (x, ic, t, s) => `<button class="mi" data-x="${x}">${icon(ic)}<span>${t}<br><small style="color:var(--mute);font-weight:400">${s}</small></span></button>`;
    openSheet(`<h3>Le dessin de votre personnage</h3><p class="pnote">Debout, de face, bras un peu écartés : c'est la position la plus simple à animer.</p>
      ${mi('img', 'image', 'Image de la galerie', 'PNG ou JPG, le personnage entier')}
      ${mi('photo', 'camera', 'Prendre une photo', 'd\'un dessin sur papier, bien éclairé')}
      ${mi('svg', 'upload', 'Fichier SVG', 'idéal : un groupe par partie (tete, torse, bras.G…)')}
      ${mi('ex', 'sparkle', 'Utiliser l\'exemple', 'personnage en pièces détachées, pour essayer')}`, s => (s.onclick = e => {
      const b = e.target.closest('[data-x]'); if (!b) return; closeSheet();
      const x = b.dataset.x; if (x === 'img' || x === 'photo') addImage(x === 'photo'); else if (x === 'svg') addSVG(); else addExample();
    }));
  }
  const nextZ = () => S.P.objs.reduce((m, o) => Math.max(m, o.kind === 'arm' ? 0 : o.z || 0), 0) + 1;
  async function addImage(photo) {
    const f = await PA.pickFile('image/*', photo ? 'environment' : undefined); if (!f || !G) return;
    let img; try { img = await PA.loadImage(URL.createObjectURL(f)); } catch (e) { return toast('Image illisible'); }
    const P = S.P, d = D(), key = `${P.id}/~img/${uid()}`;
    await PA.DB.put('cells', f, key).catch(() => PA.DB.putMany([[key, f]]));
    RG.imgCache.set(key, img);
    // la première image remplit 80 % du cadre ; les suivantes (pièces) gardent la même échelle
    const k = d.imgK && drawings().length ? d.imgK : Math.min(P.w * 0.8 / img.width, P.h * 0.8 / img.height); d.imgK = k;
    S.commit(() => { const o = RG.img(RG.uniqueName((f.name || 'Dessin').replace(/\.\w+$/, '').slice(0, 24) || 'Dessin', P.objs.map(x => x.name)), key, Math.round(img.width * k), Math.round(img.height * k), P.w / 2, P.h / 2); o.z = nextZ(); P.objs.push(o); P.active = o.id; }, { panel: false });
    added();
  }
  async function addSVG() {
    const f = await PA.pickFile('.svg,image/svg+xml'); if (!f || !G) return;
    try { putSVG(await f.text(), (f.name || 'SVG').replace(/\.svg$/i, '').slice(0, 24)); } catch (e) { console.error(e); toast(e.message || 'SVG illisible'); }
  }
  async function addExample() {
    try { const r = await fetch('exemples/personnage-pieces-detachees.svg'); if (!r.ok) throw new Error('Exemple introuvable'); putSVG(await r.text(), 'Exemple'); }
    catch (e) { console.error(e); toast(e.message || 'Exemple introuvable'); }
  }
  function putSVG(text, name) {
    if (!G) return; const P = S.P, o = RG.importSVG(text, P, name);
    if (!o.layers.length) return toast('Aucun tracé trouvé dans ce SVG');
    S.commit(() => { o.z = nextZ(); P.objs.push(o); P.active = o.id; }, { panel: false });
    added(o.layers.length > 1 ? `${o.layers.length} pièces importées` : null);
  }
  function added(msg) { if (!G) return; ui(); requestAnimationFrame(fitView); toast(msg || 'Dessin ajouté : touchez « Suivant »'); }
  async function clearDrawings() {
    if (!(await PA.confirmBox('Retirer le dessin ?', 'Tous les dessins de ce personnage seront retirés. Vous pourrez en ajouter un autre.', 'Retirer'))) return;
    const ids = new Set(drawings().map(o => o.id)); S.commit(() => { S.P.objs = S.P.objs.filter(o => !ids.has(o.id)); S.P.active = null; D().imgK = null; }, { panel: false });
    ui(); requestAnimationFrame(fitView);
  }

  /* ======================= Étape 2 : articulations ======================= */
  function typeSheet() {
    if (!G || G.step !== 'joints' || D().mode || !$('#sheet').hidden) return;
    let chosen = false;
    openSheet(`<h3>Quel genre de personnage ?</h3><p class="pnote">Vous allez poser les articulations sur le dessin, une par une.</p>
      <button class="mi" data-m="human">${icon('rig')}<span>Humain ou humanoïde<br><small style="color:var(--mute);font-weight:400">Guidé point par point : bassin, cou, tête, bras, jambes</small></span></button>
      <button class="mi" data-m="free">${icon('bone')}<span>Autre forme<br><small style="color:var(--mute);font-weight:400">Animal, objet, plante… vous placez les points librement</small></span></button>`, s => (s.onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) return; chosen = true; closeSheet(); setMode(b.dataset.m);
    }), () => { if (!chosen && G && !D().mode) setMode('human'); });
  }
  function setMode(m) { const d = D(); d.mode = m; G.add = m === 'free'; refreshCur(); ui(); S.save(); }
  function refreshCur() {
    const d = D(), was = G.cur;
    G.cur = d.mode === 'human' ? BASES.find(k => !jByK(k) && !d.skip.includes(k)) || null : null;
    if (was && !G.cur && d.mode === 'human') toast('✓ Toutes les articulations sont placées', 2500);
  }
  const snap = () => { const d = D(); G.hist.push(JSON.stringify({ joints: d.joints, skip: d.skip, n: d.n })); if (G.hist.length > 80) G.hist.shift(); };
  function undo(silent) {
    const s = G.hist.pop(); if (!s) { if (!silent) toast('Rien à annuler'); return; }
    const d = D(), o = JSON.parse(s); d.joints = o.joints; d.skip = o.skip; d.n = o.n; G.sel = null; refreshCur(); ui(); S.save();
  }
  function parentFor(k) { let q = parentKey(k); while (q && !jByK(q)) q = parentKey(q); const j = q && jByK(q); return j ? j.id : (rootJ() || {}).id || null; }
  const rootJ = () => D().joints.find(j => !j.p);
  function axisX() {
    const cs = ['bassin', 'cou', 'tete'].map(jByK).filter(Boolean); if (cs.length) return cs.reduce((s, j) => s + j.x, 0) / cs.length;
    const bb = drawBox(); return bb ? (bb[0] + bb[2]) / 2 : S.P.w / 2;
  }
  function mirrorAll() {
    const d = D(), ax = axisX(); let n = 0; snap();
    for (const k of BASES) { if (side(k) !== 'D' || jByK(k) || d.skip.includes(k)) continue; const t = jByK(twin(k)); if (!t) continue; d.joints.push({ id: uid(), k, x: r1(2 * ax - t.x), y: t.y, p: parentFor(k) }); n++; }
    if (!n) { G.hist.pop(); return toast('Placez d\'abord le côté gauche'); }
    refreshCur(); ui(); S.save(); toast(`${n} point(s) copiés en miroir : glissez-les si besoin`, 3000);
  }
  function skipCur() {
    if (!G.cur) return; if (G.cur === 'bassin') return toast('Le bassin est nécessaire : c\'est le centre du personnage');
    snap(); D().skip.push(G.cur); refreshCur(); ui(); S.save();
  }
  function delJoint() {
    const d = D(), j = G.sel && jById(G.sel); if (!j) return toast('Touchez d\'abord un point pour le choisir');
    if (!j.p && d.joints.length > 1) return toast('Le point central porte tous les autres : déplacez-le plutôt');
    snap(); for (const c of d.joints) if (c.p === j.id) c.p = j.p;
    d.joints = d.joints.filter(x => x !== j); if (j.k && d.mode === 'human' && j.k !== 'bassin') d.skip.push(j.k);
    G.sel = null; refreshCur(); ui(); S.save();
  }
  function jointName(j) { return j.k ? shortLabel(j.k) : `Os ${j.n || ''}`.trim(); }

  /* ======================= Construction du squelette et liaison des pièces ======================= */
  // retire les anciens squelettes (celui de l'assistant, ou tous s'il remplace un rig existant)
  function clearArms(ids) {
    if (!ids.size) return; const P = S.P, d = D();
    P.objs = P.objs.filter(o => !ids.has(o.id));
    for (const o of P.objs) { if (o.parent && ids.has(o.parent.id)) o.parent = null; if (o.mods) o.mods = o.mods.filter(m => !(m.type === 'armature' && ids.has(m.obj))); }
    for (const a of P.actions || []) for (const k of Object.keys(a.curves || {})) if (ids.has(k.split('|')[1])) delete a.curves[k];
    if (d.replace) { P.drivers = []; P.poses = []; P.lip = null; delete P.autorig; d.replace = false; }
  }
  function buildArm() {
    const d = D(), js = d.joints, root = rootJ(); if (!root) return null;
    const A = RG.arm('Squelette', 0, 0); A.disp = 'octa'; A.z = 99;
    let y0 = Infinity, y1 = -Infinity; for (const j of js) { y0 = Math.min(y0, j.y); y1 = Math.max(y1, j.y); } const H = Math.max(40, y1 - y0);
    const names = [], nm = n => { const u = RG.uniqueName(n, names); names.push(u); return u; };
    const rb = RG.bone(nm(d.mode === 'human' ? 'bassin' : 'racine'), [root.x, root.y], [root.x, r1(root.y + Math.max(8, H * 0.08))]); rb.color = 4; A.bones.push(rb);
    const boneOf = new Map([[root.id, rb]]), queue = [root], seen = new Set([root.id]);
    while (queue.length) {
      const j = queue.shift(), pb = boneOf.get(j.id);
      for (const c of js) {
        if (c.p !== j.id || seen.has(c.id)) continue; seen.add(c.id);
        const conn = j !== root, head = conn ? pb.tail.slice() : [j.x, j.y];
        let tail = [c.x, c.y]; if (Math.hypot(tail[0] - head[0], tail[1] - head[1]) < 3) tail = [head[0], head[1] - 6];
        const n = c.k ? BONE[base(c.k)] + (side(c.k) ? '.' + side(c.k) : '') : 'os' + (c.n || 1);
        const b = RG.bone(nm(n), head, tail, pb.id, conn); b.color = c.k ? (side(c.k) === 'G' ? 6 : side(c.k) === 'D' ? 2 : 3) : 7;
        A.bones.push(b); boneOf.set(c.id, b); queue.push(c);
      }
    }
    return A;
  }
  // pièces du dessin : un calque par pièce (SVG en pièces détachées), sinon un objet par pièce
  function piecesOf() {
    const P = S.P, EV = RG.evaluate(P, P.frame, { rest: new Set(P.objs.map(o => o.id)) }), out = [];
    const box = (pts, x) => { if (!pts.length) return null; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [a, b] of pts) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); } return { ...x, bb: [x0, y0, x1, y1], c: [(x0 + x1) / 2, (y0 + y1) / 2] }; };
    for (const o of drawings()) {
      const W = RG.worldOf(o, EV);
      if (o.kind === 'gp') {
        const LL = o.layers.filter(L => !L.hide && L.frames.some(f => f.s.length));
        const pts = Ls => { const r = []; for (const L of Ls) { const fr = L.frames[0]; for (const s of fr.s) for (let i = 0; i < s.p.length; i += 2) r.push(ap(W, s.p[i], s.p[i + 1])); } return r; };
        if (LL.length > 1) { for (const L of LL) { const pc = box(pts([L]), { id: o.id + '/' + L.id, o, L, name: L.name }); if (pc) out.push(pc); } }
        else { const pc = box(pts(LL), { id: o.id, o, L: null, name: o.name }); if (pc) out.push(pc); }
      } else {
        const pc = box([[-o.px, -o.py], [o.w - o.px, -o.py], [o.w - o.px, o.h - o.py], [-o.px, o.h - o.py]].map(q => ap(W, q[0], q[1])), { id: o.id, o, L: null, name: o.name }); if (pc) out.push(pc);
      }
    }
    return out;
  }
  function drawBox() { let bb = null; for (const pc of piecesOf()) bb = bb ? [Math.min(bb[0], pc.bb[0]), Math.min(bb[1], pc.bb[1]), Math.max(bb[2], pc.bb[2]), Math.max(bb[3], pc.bb[3])] : pc.bb.slice(); return bb; }
  // pièce reconnue par son nom : sa partie, sinon la partie parente (jambe → cuisse → hanche → bassin…)
  const ALIAS = { avant_bras: ['avant_bras', 'bras', 'epaule', 'torse'], bras: ['bras', 'epaule', 'torse'], main: ['main', 'avant_bras', 'bras', 'epaule', 'torse'], epaule: ['epaule', 'torse'],
    cuisse: ['cuisse', 'hanche', 'bassin'], jambe: ['jambe', 'cuisse', 'hanche', 'bassin'], pied: ['pied', 'jambe', 'cuisse', 'hanche', 'bassin'],
    tete: ['tete', 'torse'], cou: ['tete', 'torse'], poitrine: ['torse', 'bassin'], ventre: ['torse', 'bassin'], bassin: ['bassin', 'racine'],
    oeil: ['tete', 'torse'], pupille: ['tete', 'torse'], sourcil: ['tete', 'torse'], bouche: ['tete', 'torse'], oreille: ['tete', 'torse'] };
  const LIMB = new Set(['bras', 'avant_bras', 'main', 'cuisse', 'jambe', 'pied']);
  function guessLink(pc, A, n) {
    if (n <= 1) return '*'; // dessin d'un seul morceau : déformation souple
    const names = A.bones.map(x => x.name), lo = pc.name.trim().toLowerCase();
    const ex = names.find(x => x.toLowerCase() === lo); if (ex) return ex;
    const js = D().joints, b = pc.bb, inJ = js.filter(j => j.x >= b[0] && j.x <= b[2] && j.y >= b[1] && j.y <= b[3]);
    const id = RG.identPart ? RG.identPart(pc.name) : null;
    if (id) {
      // membre dessiné d'un seul tenant (les deux jambes, ou bras + avant-bras + main) : il doit plier → déformation souple
      if (LIMB.has(id.base)) { const sides = new Set(inJ.map(j => j.k && side(j.k)).filter(Boolean)); if (sides.size > 1 || inJ.length >= 3) return '*'; }
      const sd = id.side || (pc.c[0] >= axisX() ? 'G' : 'D'); for (const bn of ALIAS[id.base] || [id.base]) for (const cand of [bn + '.' + sd, bn]) if (names.includes(cand)) return cand;
    }
    // pièce sans nom reconnu qui couvre presque tout le personnage : déformation souple
    if (inJ.length >= Math.max(3, js.length * 0.6)) return '*';
    let best = null, bd = Infinity; for (const x of A.bones) { const d = segDist(pc.c, x.head, x.tail); if (d < bd) { bd = d; best = x.name; } }
    return best || '*';
  }
  function computeLinks() {
    const A = armObj(), d = D(); G.links = {}; if (!A) return;
    for (const pc of G.pieces) { const v = d.links[pc.id]; G.links[pc.id] = v && (v === '*' || A.bones.some(b => b.name === v)) ? v : guessLink(pc, A, G.pieces.length); }
  }
  function bindAll(A) {
    const P = S.P, names = A.bones.map(b => b.name), byObj = new Map();
    for (const pc of G.pieces) { if (!byObj.has(pc.o.id)) byObj.set(pc.o.id, []); byObj.get(pc.o.id).push(pc); }
    for (const o of drawings()) {
      o.mods = (o.mods || []).filter(m => m.type !== 'armature'); o.groups = [];
      if (o.kind === 'img') { o.wg = {}; if (!o.mesh) { const r = o.w / o.h; o.mesh = { c: clamp(Math.round(10 * Math.sqrt(r)), 3, 16), r: clamp(Math.round(10 / Math.sqrt(r)), 3, 16) }; } }
      for (const set of RG.pointSets(o)) { const wg = set.wg; for (const k of Object.keys(wg)) delete wg[k]; }
      S.setParent(o, A, null); o.mods.unshift(RG.mod('armature', { obj: A.id }));
      const list = byObj.get(o.id) || [], soft = new Set(); let whole = false;
      for (const pc of list) {
        const bn = G.links[pc.id] || '*';
        if (bn === '*') { if (pc.L) soft.add(pc.L); else whole = true; continue; }
        for (const set of RG.pointSets(o)) if (!pc.L || set.L === pc.L) set.wg[bn] = new Array(set.pts.length >> 1).fill(1);
      }
      if (whole) RG.autoWeights(P, o, A, 'auto', {}); else if (soft.size) RG.autoWeights(P, o, A, 'auto', { layerOk: L => soft.has(L) });
      for (const n of names) if (!o.groups.includes(n)) o.groups.push(n);
      o.ag = 0;
    }
  }
  function build() {
    const d = D(), P = S.P; let A = null;
    try {
      S.commit(() => {
        G.pieces = piecesOf();
        const old = new Set(P.objs.filter(o => o.kind === 'arm' && (o.id === d.arm || d.replace)).map(o => o.id));
        for (const o of P.objs) if (old.has(o.id)) o.pose = {}; // positions de repos
        A = buildArm(); if (!A) return; P.objs.push(A);
        // les objets rattachés à un ancien squelette passent au nouveau sans bouger
        for (const o of P.objs) if (o.kind !== 'arm' && o.parent && old.has(o.parent.id)) S.setParent(o, A, null);
        clearArms(old); d.arm = A.id; P.active = A.id;
        computeLinks(); bindAll(A);
      }, { panel: false });
    } catch (e) { console.error(e); toast('Construction impossible : ' + (e.message || e)); return false; }
    if (!A) { toast('Placez d\'abord le point central'); return false; }
    return true;
  }
  function setLink(pc, v) {
    const A = armObj(); if (!A) return; D().links[pc.id] = v; G.links[pc.id] = v;
    S.commit(() => bindAll(A), { panel: false }); ui();
    toast(`« ${pc.name} » suit : ${v === '*' ? 'tout le corps' : nice(v)}`);
  }

  /* ======================= Étapes suivantes ======================= */
  async function next() {
    if (!G) return; const d = D();
    if (G.step === 'draw') { if (!drawings().length) return addSheet(); return go('joints'); }
    if (G.step === 'joints') {
      if (!d.mode) return typeSheet();
      if (d.joints.length < 2) return toast(d.joints.length ? 'Placez au moins une deuxième articulation' : 'Touchez le dessin pour placer le premier point');
      if (G.cur) {
        const left = BASES.filter(k => !jByK(k) && !d.skip.includes(k)), req = left.filter(k => !OPTIONAL.has(base(k)));
        if (req.length) {
          const ok = await PA.confirmBox(`${req.length} point(s) non placé(s)`, `Il reste : ${req.slice(0, 6).map(k => label(k)).join(', ')}${req.length > 6 ? '…' : ''}. Continuer sans eux ? Ces parties suivront le point le plus proche.`, 'Continuer');
          if (!ok || !G) return;
        }
        snap(); d.skip.push(...left); refreshCur();
      }
      if (!build()) return;
      return go(G.pieces.length > 1 ? 'parts' : 'test');
    }
    if (G.step === 'parts') return go('test');
    if (G.step === 'test') return finish();
  }
  async function finish() {
    const d = D(), A = armObj(), P = S.P; if (!A) return go('joints');
    S.commit(() => { for (const id of Object.keys(A.pose)) A.pose[id] = RG.rest0(); d.step = 'done'; P.active = A.id; }, { panel: false });
    const back = d.returnTo || null, src = d.src || null; delete d.returnTo; delete d.src;
    stop(); S.mode = 'object'; S.ui(); S.fit(); await S.saveNow(true);
    const bp = back ? await PA.DB.get('projects', back).catch(() => null) : null;
    openSheet(`<h3>${icon('check')} Personnage prêt</h3><p class="pnote">« ${esc(P.name)} » a ${A.bones.length} os. ${bp ? (src ? `Il retourne dans « ${esc(bp.name)} », exactement à la place de votre dessin : vous l'animerez image par image en glissant ses points.` : `Il va être ajouté à « ${esc(bp.name)} » sur son propre calque : vous le poserez image par image en glissant ses points.`) : 'Pour l\'animer, ajoutez-le à un projet : vous le poserez image par image en glissant ses points.'}</p>
      <button class="mi" data-x="go">${icon('play')}<span>${bp ? `Retourner à « ${esc(bp.name)} »` : 'Animer dans un projet'}</span></button>
      <button class="mi" data-x="stay">${icon('rig')}<span>Rester dans l'atelier</span></button>`, s => (s.onclick = async e => {
      const b = e.target.closest('[data-x]'); if (!b) return; closeSheet(); if (b.dataset.x !== 'go') return;
      if (bp && PA.Char.addTo) await PA.Char.addTo(bp, P.id, src ? { src } : undefined); else PA.Char.animateIn(P.id);
    }));
  }

  /* ======================= Interface : carte du haut, barre du bas ======================= */
  function els() {
    if (!$('#gdTop')) {
      // au-dessus de la zone de dessin (pas par-dessus) : la carte ne cache jamais le personnage ni le doigt
      const t = document.createElement('div'); t.id = 'gdTop'; t.className = 'gdtop'; $('#rig').insertBefore(t, $('#rig .rbody'));
      t.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) act(b.dataset.a); });
      // la zone change de taille (texte plus long, rotation) : on recadre, sauf si l'utilisateur a zoomé lui-même
      new ResizeObserver(() => { if (G && G.fv === JSON.stringify(S.view)) requestAnimationFrame(fitView); }).observe($('#rgStage'));
    }
    if (!$('#gdBar')) {
      const b = document.createElement('div'); b.id = 'gdBar'; b.className = 'gdbar'; const rig = $('#rig'), foot = rig.querySelector('.rfoot'); rig.insertBefore(b, foot || null);
      b.addEventListener('click', e => { const x = e.target.closest('button[data-a]'); if (x && !x.disabled) act(x.dataset.a); });
    }
    $('#gdTop').hidden = false; $('#gdBar').hidden = false;
  }
  function mannequin() {
    const d = D(), line = (a, b) => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`;
    let h = '<svg class="gdman" viewBox="-4 -4 108 112" aria-hidden="true"><g stroke="#5a5a64" stroke-width="3" stroke-linecap="round" fill="none"><circle cx="50" cy="13" r="10"/>';
    for (const k of BASES) { const p = parentKey(k); if (p) h += line(MAN[p], MAN[k]); }
    h += '</g>';
    for (const k of BASES) {
      if (k === G.cur) continue; const [x, y] = MAN[k], ok = !!jByK(k), sk = d.skip.includes(k);
      h += `<circle cx="${x}" cy="${y}" r="${ok ? 4.2 : 3.4}" fill="${ok ? '#3ddc97' : sk ? '#2c2c33' : '#8c8c96'}"/>`;
    }
    if (G.cur) { const [x, y] = MAN[G.cur]; h += `<circle cx="${x}" cy="${y}" r="10" fill="rgba(255,82,119,.28)"/><circle cx="${x}" cy="${y}" r="6" fill="#ff5277" stroke="#fff" stroke-width="2"/>`; }
    return h + '</svg>';
  }
  function topCard() {
    const el = $('#gdTop'), d = D(), st = G.step; let msg = '', sub = '', man = '';
    if (st === 'draw') {
      const n = drawings().length;
      msg = n ? 'Glissez le dessin pour le placer dans le cadre, puis touchez <b>Suivant</b>.' : 'Ajoutez le dessin de votre personnage : <b>image, photo ou SVG</b>.';
      sub = n ? `${n} dessin${n > 1 ? 's' : ''} · pincez à deux doigts pour zoomer` : 'Un personnage debout, de face, bras un peu écartés.';
    } else if (st === 'joints') {
      const placed = d.joints.length;
      if (!d.mode) msg = 'Choisissez le genre de personnage.';
      else if (G.cur) {
        const i = BASES.indexOf(G.cur), [, , extra] = LBL[base(G.cur)], sd = side(G.cur);
        msg = `Touchez <b>${esc(label(G.cur))}</b>${sd ? ` <span class="gdside">(à ${sd === 'G' ? 'droite' : 'gauche'} sur l'écran)</span>` : ''}`;
        sub = `Point ${i + 1}/${BASES.length}${extra ? ' · ' + extra : ''} · glissez pour ajuster`;
        man = mannequin();
      } else if (d.mode === 'free') {
        msg = !placed ? 'Touchez le <b>centre</b> du personnage : ce point portera tous les autres.' : 'Touchez le dessin pour ajouter une articulation reliée au <b>point rose</b>.';
        sub = placed ? 'Touchez un point pour le choisir · glissez-le pour l\'ajuster' : 'Exemple : le ventre d\'un animal, le pied d\'une lampe…';
      } else if (G.add) { msg = 'Touchez le dessin pour ajouter un os qui part du <b>point rose</b>.'; sub = 'Queue, cheveux, accessoire… Touchez un autre point pour en partir.'; }
      else { msg = '✓ Articulations placées. Glissez un point pour l\'ajuster, puis touchez <b>Suivant</b>.'; sub = 'La loupe apparaît sous le doigt pendant que vous glissez.'; man = mannequin(); }
    } else if (st === 'parts') {
      const n = G.pieces.length, soft = G.pieces.filter(pc => G.links[pc.id] === '*').length;
      msg = `${n} pièces reliées au squelette. Si une pièce suit la mauvaise partie, <b>touchez-la</b>.`;
      sub = soft ? `${soft} pièce(s) en déformation souple` : 'Les noms des calques (tete, bras.G…) sont reconnus automatiquement.';
    } else if (st === 'test') {
      msg = d.mode === 'free' ? 'Glissez les <b>ronds</b> pour tester les mouvements.' : 'Glissez les <b>ronds</b> pour bouger la tête, les bras, les jambes.';
      sub = 'Le grand rond jaune déplace tout le personnage. Si une partie se déforme mal, revenez en arrière.';
    }
    el.innerHTML = `<div class="gdtx"><div class="gdst">Étape ${IDX[st]}/4 · ${TITLE[st]}</div><div class="gdmsg">${msg}</div>${sub ? `<div class="gdsub">${sub}</div>` : ''}<div class="gdsteps">${[1, 2, 3, 4].map(i => `<i class="${i <= IDX[st] ? 'on' : ''}"></i>`).join('')}</div></div>${man}<button class="ib gdfit" data-a="fit" aria-label="Cadrer le personnage">${icon('ratio')}</button>`;
  }
  function bar() {
    const d = D(), st = G.step, b = (a, ic, l, o = {}) => `<button data-a="${a}" class="${o.cta ? 'cta' : ''} ${o.on ? 'on' : ''}" ${o.off ? 'disabled' : ''}>${icon(ic)}<span>${l}</span></button>`;
    let h = '';
    if (st === 'draw') { const n = drawings().length; h = b('add', 'plus', n ? 'Ajouter' : 'Choisir un dessin', { cta: !n }) + (n ? b('clear', 'trash', 'Retirer') + b('next', 'right', 'Suivant', { cta: true }) : ''); }
    else if (st === 'joints') {
      const canMirror = G.cur && side(G.cur) === 'D' && jByK(twin(G.cur));
      h = b('back', 'back', 'Retour') + b('undo', 'undo', 'Annuler', { off: !G.hist.length });
      if (G.cur) h += canMirror ? b('mirror', 'mirror', 'Symétrie') : b('skip', 'right', 'Passer', { off: G.cur === 'bassin' });
      else if (d.mode) h += (d.mode === 'human' ? b('addb', 'plus', '+ Os', { on: G.add }) : '') + b('del', 'trash', 'Supprimer', { off: !G.sel });
      h += b('next', 'check', 'Suivant', { cta: true, off: d.joints.length < 2 });
    }
    else if (st === 'parts') h = b('back', 'back', 'Retour') + b('list', 'layers', 'Pièces') + b('next', 'right', 'Tester', { cta: true });
    else if (st === 'test') h = b('back', 'back', 'Retour') + b('rest', 'undo', 'Remettre droit') + b('next', 'check', 'Terminer', { cta: true });
    $('#gdBar').innerHTML = h;
  }
  function ui() {
    if (!G || !S.P) return;
    $('#rgModeName').textContent = `Assistant · ${IDX[G.step]}/4`; $('#rgTitle').textContent = S.P.name;
    topCard(); bar(); S.redraw();
  }
  function act(a) {
    if (!G) return; const d = D();
    if (a === 'fit') return fitView();
    if (a === 'done' || a === 'next') return next();
    if (a === 'back') return back();
    if (a === 'add') return addSheet();
    if (a === 'clear') return clearDrawings();
    if (a === 'undo') return undo();
    if (a === 'skip') return skipCur();
    if (a === 'mirror') return mirrorAll();
    if (a === 'del') return delJoint();
    if (a === 'addb') { G.add = !G.add; if (G.add && !G.sel) G.sel = (rootJ() || {}).id || null; ui(); return; }
    if (a === 'list') return listSheet();
    if (a === 'rest') { const A = armObj(); if (A) { restPose(); S.save(); S.redraw(); } return; }
    if (a === 'cancel') return back();
    if (d && a === 'type') return typeSheet();
  }
  function fitView() {
    if (!G || !S.P) return; const cv = $('#rgView'), dpr = S.dpr(), d = D();
    let bb = drawBox(); for (const j of d.joints) bb = bb ? [Math.min(bb[0], j.x), Math.min(bb[1], j.y), Math.max(bb[2], j.x), Math.max(bb[3], j.y)] : [j.x, j.y, j.x, j.y];
    if (!bb || bb[2] - bb[0] < 1 && bb[3] - bb[1] < 1) bb = [0, 0, S.P.w, S.P.h];
    const top = 12 * dpr, pad = 12 * dpr;
    const aw = cv.width - 2 * pad, ah = Math.max(40, cv.height - top - pad), w = Math.max(1, bb[2] - bb[0]), h = Math.max(1, bb[3] - bb[1]), z = Math.min(aw / w, ah / h) * 0.92;
    S.view = { z, x: (cv.width - (bb[0] + bb[2]) * z) / 2, y: top + (ah - (bb[1] + bb[3]) * z) / 2 }; G.fv = JSON.stringify(S.view); S.redraw();
  }

  /* ======================= Pièces : choisir la partie suivie ======================= */
  function pieceSheet(pc) {
    const A = armObj(); if (!A) return; const cur = G.links[pc.id];
    const list = A.bones.map(b => ({ b, d: segDist(pc.c, b.head, b.tail) })).sort((x, y) => x.d - y.d);
    openSheet(`<h3>Pièce « ${esc(pc.name)} »</h3><p class="pnote">Quelle partie du squelette cette pièce doit-elle suivre ? (de la plus proche à la plus éloignée)</p>
      ${list.map(({ b }) => `<button class="mi" data-b="${esc(b.name)}">${icon('bone')}<span>${esc(nice(b.name))}</span>${cur === b.name ? icon('check') : ''}</button>`).join('')}
      <button class="mi" data-b="*">${icon('sparkle')}<span>Tout le corps<br><small style="color:var(--mute);font-weight:400">déformation souple, pour un dessin d'un seul morceau</small></span>${cur === '*' ? icon('check') : ''}</button>`, s => (s.onclick = e => {
      const b = e.target.closest('[data-b]'); if (!b) return; closeSheet(); setLink(pc, b.dataset.b);
    }), () => { if (G) { G.pc = null; S.redraw(); } });
  }
  function listSheet() {
    openSheet(`<h3>Pièces du personnage</h3><p class="pnote">Touchez une pièce pour changer la partie du squelette qu'elle suit.</p>${G.pieces.map(pc => { const v = G.links[pc.id]; return `<button class="mi" data-p="${esc(pc.id)}">${icon('layers')}<span>${esc(pc.name)}<br><small style="color:var(--mute);font-weight:400">suit : ${esc(v === '*' ? 'tout le corps (souple)' : nice(v || '?'))}</small></span></button>`; }).join('')}`, s => (s.onclick = e => {
      const b = e.target.closest('[data-p]'); if (!b) return; const pc = G.pieces.find(x => x.id === b.dataset.p); closeSheet(); if (pc) { G.pc = pc.id; S.redraw(); setTimeout(() => pieceSheet(pc), 200); }
    }));
  }

  /* ======================= Dessin de la vue ======================= */
  function draw(c, V, EV, dpr) {
    if (!G) return; c.setTransform(1, 0, 0, 1, 0, 0); c.lineCap = 'round'; c.lineJoin = 'round';
    if (G.step === 'joints') drawJoints(c, V, dpr);
    else if (G.step === 'parts') { drawParts(c, V, EV, dpr); drawBones(c, V, EV, dpr, false); }
    else if (G.step === 'test') drawBones(c, V, EV, dpr, true);
    if (G.lens) drawLens(c, dpr);
  }
  function drawJoints(c, V, dpr) {
    const d = D(), at = j => ap(V, j.x, j.y), byId = new Map(d.joints.map(j => [j.id, j]));
    for (const j of d.joints) {
      const q = j.p && byId.get(j.p); if (!q) continue; const a = at(q), b = at(j);
      c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 7 * dpr; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
      c.strokeStyle = colOf(j.k); c.lineWidth = 3.5 * dpr; c.stroke();
    }
    // aide à la symétrie : où tomberait le point en miroir
    if (G.cur && side(G.cur) === 'D') { const t = jByK(twin(G.cur)); if (t) { const s = ap(V, 2 * axisX() - t.x, t.y); c.setLineDash([4 * dpr, 4 * dpr]); c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 2 * dpr; c.beginPath(); c.arc(s[0], s[1], 9 * dpr, 0, 7); c.stroke(); c.setLineDash([]); } }
    c.font = `600 ${11.5 * dpr}px Poppins,sans-serif`; c.textBaseline = 'middle';
    for (const j of d.joints) {
      const s = at(j), on = j.id === G.sel, r = (on ? 9 : 7.5) * dpr;
      if (on) { c.fillStyle = 'rgba(255,82,119,.3)'; c.beginPath(); c.arc(s[0], s[1], r + 8 * dpr, 0, 7); c.fill(); c.strokeStyle = '#ff5277'; c.lineWidth = 2.5 * dpr; c.stroke(); }
      c.fillStyle = colOf(j.k); c.strokeStyle = '#111'; c.lineWidth = 2 * dpr; c.beginPath(); c.arc(s[0], s[1], r, 0, 7); c.fill(); c.stroke();
      if (on) label2(c, jointName(j), s[0] + r + 8 * dpr, s[1], dpr, true);
    }
  }
  function label2(c, txt, x, y, dpr, hot) {
    const w = c.measureText(txt).width; if (x + w + 10 * dpr > c.canvas.width) x = x - w - 40 * dpr;
    c.fillStyle = hot ? 'rgba(255,82,119,.95)' : 'rgba(18,18,22,.8)'; c.beginPath(); c.roundRect ? c.roundRect(x - 5 * dpr, y - 10 * dpr, w + 10 * dpr, 20 * dpr, 7 * dpr) : c.rect(x - 5 * dpr, y - 10 * dpr, w + 10 * dpr, 20 * dpr); c.fill();
    c.fillStyle = '#fff'; c.fillText(txt, x, y);
  }
  function handles(EV) {
    const A = armObj(), Ae = A && EV && EV.arms.get(A.id); if (!Ae) return [];
    const W = mul(S.VM(), Ae.W), out = [];
    for (const b of A.bones) {
      const e = Ae.bones.get(b.id); if (!e) continue;
      if (!b.parent) out.push({ b, e, W, kind: 'move', at: ap(W, ...e.head) });
      else out.push({ b, e, W, kind: 'rot', at: ap(W, ...e.tail), hd: ap(W, ...e.head) });
    }
    return out;
  }
  function drawBones(c, V, EV, dpr, withHandles) {
    const A = armObj(), Ae = A && EV.arms.get(A.id); if (!Ae) return; const W = mul(V, Ae.W);
    for (const b of A.bones) {
      const e = Ae.bones.get(b.id); if (!e) continue; const h = ap(W, ...e.head), t = ap(W, ...e.tail), col = RG.BCOL[b.color] || '#9fd8ff';
      c.strokeStyle = 'rgba(0,0,0,.5)'; c.lineWidth = 6 * dpr; c.beginPath(); c.moveTo(h[0], h[1]); c.lineTo(t[0], t[1]); c.stroke();
      c.strokeStyle = col; c.globalAlpha = 0.9; c.lineWidth = 3 * dpr; c.stroke(); c.globalAlpha = 1;
    }
    if (!withHandles) return;
    for (const x of handles(EV)) {
      const on = G.drag === x.b.id, big = x.kind === 'move', r = (big ? 13 : 10) * dpr * (on ? 1.2 : 1), col = big ? COL.C : RG.BCOL[x.b.color] || '#fff';
      c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.arc(x.at[0], x.at[1], r + 3 * dpr, 0, 7); c.fill();
      c.fillStyle = col; c.globalAlpha = on ? 1 : 0.88; c.beginPath(); c.arc(x.at[0], x.at[1], r, 0, 7); c.fill(); c.globalAlpha = 1;
      c.strokeStyle = '#fff'; c.lineWidth = 2 * dpr; c.stroke();
      if (big) { c.strokeStyle = '#111'; c.lineWidth = 2 * dpr; const k = r * 0.5; c.beginPath(); c.moveTo(x.at[0] - k, x.at[1]); c.lineTo(x.at[0] + k, x.at[1]); c.moveTo(x.at[0], x.at[1] - k); c.lineTo(x.at[0], x.at[1] + k); c.stroke(); }
    }
    if (G.drag) { const x = handles(EV).find(q => q.b.id === G.drag); if (x) { c.font = `600 ${11.5 * dpr}px Poppins,sans-serif`; c.textBaseline = 'middle'; label2(c, x.kind === 'move' ? 'Tout le corps' : nice(x.b.name), x.at[0] + 20 * dpr, x.at[1] - 22 * dpr, dpr, true); } }
  }
  function drawParts(c, V, EV, dpr) {
    const A = armObj(); if (!A) return; const Ae = EV.arms.get(A.id); if (!Ae) return; const W = mul(V, Ae.W);
    for (const pc of G.pieces) {
      const bn = G.links[pc.id], on = G.pc === pc.id, s = ap(V, pc.c[0], pc.c[1]);
      if (on) { const a = ap(V, pc.bb[0], pc.bb[1]), b = ap(V, pc.bb[2], pc.bb[3]); c.setLineDash([6 * dpr, 4 * dpr]); c.strokeStyle = '#ff5277'; c.lineWidth = 2.5 * dpr; c.strokeRect(a[0] - 4, a[1] - 4, b[0] - a[0] + 8, b[1] - a[1] + 8); c.setLineDash([]); }
      if (bn && bn !== '*') {
        const b = A.bones.find(x => x.name === bn), e = b && Ae.bones.get(b.id); if (e) { const m = ap(W, (e.head[0] + e.tail[0]) / 2, (e.head[1] + e.tail[1]) / 2); c.strokeStyle = on ? '#ff5277' : 'rgba(255,255,255,.45)'; c.lineWidth = (on ? 2.5 : 1.2) * dpr; c.setLineDash([3 * dpr, 3 * dpr]); c.beginPath(); c.moveTo(s[0], s[1]); c.lineTo(m[0], m[1]); c.stroke(); c.setLineDash([]); }
      }
      c.fillStyle = on ? '#ff5277' : bn === '*' ? COL.F : '#fff'; c.strokeStyle = '#111'; c.lineWidth = 1.5 * dpr; c.beginPath(); c.arc(s[0], s[1], (on ? 6 : 4.5) * dpr, 0, 7); c.fill(); c.stroke();
    }
  }
  // loupe au-dessus du doigt : on voit exactement où tombe le point
  let lensCv = null;
  function drawLens(c, dpr) {
    const p = G.lens, cv = c.canvas, R = Math.round(54 * dpr), Z = 2.5, s = R / Z;
    let cx = p[0], cy = p[1] - 104 * dpr; if (cy - R < 6 * dpr) cy = p[1] + 104 * dpr; cx = clamp(cx, R + 6 * dpr, cv.width - R - 6 * dpr);
    lensCv = lensCv || document.createElement('canvas'); if (lensCv.width !== 2 * R) { lensCv.width = lensCv.height = 2 * R; }
    const lc = lensCv.getContext('2d'); lc.setTransform(1, 0, 0, 1, 0, 0); lc.fillStyle = '#18181b'; lc.fillRect(0, 0, 2 * R, 2 * R);
    const sx = p[0] - s, sy = p[1] - s, x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(cv.width, p[0] + s), y1 = Math.min(cv.height, p[1] + s);
    if (x1 > x0 && y1 > y0) lc.drawImage(cv, x0, y0, x1 - x0, y1 - y0, (x0 - sx) * Z, (y0 - sy) * Z, (x1 - x0) * Z, (y1 - y0) * Z);
    c.save(); c.beginPath(); c.arc(cx, cy, R, 0, 7); c.clip(); c.drawImage(lensCv, cx - R, cy - R); c.restore();
    c.strokeStyle = 'rgba(0,0,0,.6)'; c.lineWidth = 5 * dpr; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.stroke();
    c.strokeStyle = '#fff'; c.lineWidth = 2.5 * dpr; c.stroke();
    c.strokeStyle = '#ff5277'; c.lineWidth = 1.5 * dpr; const k = 12 * dpr, g = 4 * dpr;
    c.beginPath(); c.moveTo(cx - k, cy); c.lineTo(cx - g, cy); c.moveTo(cx + g, cy); c.lineTo(cx + k, cy); c.moveTo(cx, cy - k); c.lineTo(cx, cy - g); c.moveTo(cx, cy + g); c.lineTo(cx, cy + k); c.stroke();
  }

  /* ======================= Saisie au doigt ======================= */
  const panOp = p => { const v0 = { ...S.view }; let moved = false; return { move: q => { if (!moved && Math.hypot(q[0] - p[0], q[1] - p[1]) < 4 * S.dpr()) return; moved = true; S.view.x = v0.x + q[0] - p[0]; S.view.y = v0.y + q[1] - p[1]; } }; };
  function op(p, e) {
    if (!G || !S.P) return null;
    if (G.step === 'draw') { const o = S.hitObject && S.hitObject(p[0], p[1]); return o && (o.kind === 'gp' || o.kind === 'img') ? S.ops.object(p, e, 'move') : panOp(p); }
    if (G.step === 'joints') return opJoints(p);
    if (G.step === 'parts') return opParts(p);
    if (G.step === 'test') return opTest(p);
    return null;
  }
  function opJoints(p) {
    const d = D(), dpr = S.dpr(), V = S.VM(), sc = S.toScene(p[0], p[1]);
    if (!d.mode) { typeSheet(); return null; }
    let hit = null, bd = 18 * dpr;
    for (const j of d.joints) { const s = ap(V, j.x, j.y), dd = Math.hypot(s[0] - p[0], s[1] - p[1]); if (dd < bd) { bd = dd; hit = j; } }
    if (hit) { // glisser un point l'ajuste ; pendant le placement guidé, un simple toucher pose le point demandé (épaule collée au cou…)
      const off = [hit.x - sc[0], hit.y - sc[1]]; let moved = false; if (!G.cur) { G.sel = hit.id; ui(); }
      return {
        move(q) { if (!moved && Math.hypot(q[0] - p[0], q[1] - p[1]) < 6 * dpr) return; if (!moved) { snap(); moved = true; G.sel = hit.id; } const s = S.toScene(q[0], q[1]); hit.x = r1(s[0] + off[0]); hit.y = r1(s[1] + off[1]); G.lens = q; },
        up() {
          G.lens = null;
          if (!moved && G.cur) { snap(); const k = G.cur, j = { id: uid(), k, x: r1(sc[0]), y: r1(sc[1]), p: k === 'bassin' ? null : parentFor(k) }; d.joints.push(j); G.sel = j.id; refreshCur(); S.save(); ui(); return; }
          if (moved) { S.save(); bar(); } S.redraw();
        },
        cancel() { G.lens = null; if (moved) undo(true); }
      };
    }
    let j;
    if (G.cur) { snap(); j = { id: uid(), k: G.cur, x: r1(sc[0]), y: r1(sc[1]), p: G.cur === 'bassin' ? null : parentFor(G.cur) }; }
    else if (d.mode === 'free' || G.add) {
      snap(); const par = (G.sel && jById(G.sel)) || rootJ(); d.n = (d.n || 0) + 1;
      j = { id: uid(), k: null, n: d.n, x: r1(sc[0]), y: r1(sc[1]), p: par ? par.id : null };
    } else { toast('Touchez un point pour l\'ajuster, ou « + Os » pour en ajouter un'); return panOp(p); }
    d.joints.push(j); G.sel = j.id; G.lens = p; S.redraw();
    return {
      move(q) { const s = S.toScene(q[0], q[1]); j.x = r1(s[0]); j.y = r1(s[1]); G.lens = q; },
      up() { G.lens = null; refreshCur(); S.save(); ui(); },
      cancel() { G.lens = null; undo(true); }
    };
  }
  function opParts(p) {
    const s = S.toScene(p[0], p[1]); let best = null, ba = Infinity;
    for (const pc of G.pieces) { const b = pc.bb; if (s[0] >= b[0] && s[0] <= b[2] && s[1] >= b[1] && s[1] <= b[3]) { const a = (b[2] - b[0]) * (b[3] - b[1]); if (a < ba) { ba = a; best = pc; } } }
    const v0 = { ...S.view }; let moved = false;
    return {
      move(q) { if (!moved && Math.hypot(q[0] - p[0], q[1] - p[1]) < 6 * S.dpr()) return; moved = true; S.view.x = v0.x + q[0] - p[0]; S.view.y = v0.y + q[1] - p[1]; },
      up() { if (!moved && best) { G.pc = best.id; S.redraw(); pieceSheet(best); } }
    };
  }
  function opTest(p) {
    const dpr = S.dpr(), hs = handles(S.EV); let h = null, bd = 28 * dpr;
    for (const x of hs) { const dd = Math.hypot(x.at[0] - p[0], x.at[1] - p[1]); if (dd < bd) { bd = dd; h = x; } }
    if (!h) return panOp(p);
    const A = armObj(), b = h.b, s0 = { ...RG.rest0(), ...(A.pose[b.id] || {}) }, pp = () => A.pose[b.id] || (A.pose[b.id] = RG.rest0()), M = mul(h.W, h.e.base);
    G.drag = b.id; const end = () => { G.drag = null; S.save(); S.redraw(); };
    if (h.kind === 'move') { const Mi = inv(M), q0 = ap(Mi, p[0], p[1]); return { move(q) { const q1 = ap(Mi, q[0], q[1]), o = pp(); o.lx = s0.lx + q1[0] - q0[0]; o.ly = s0.ly + q1[1] - q0[1]; }, up: end, cancel: end }; }
    const hd = h.hd, a0 = Math.atan2(p[1] - hd[1], p[0] - hd[0]), sg = det(M) < 0 ? -1 : 1;
    return { move(q) { pp().r = s0.r + sg * wrap(Math.atan2(q[1] - hd[1], q[0] - hd[0]) - a0); }, up: end, cancel: end };
  }

  // pour les tests
  S.builderState = () => G && { step: G.step, cur: G.cur, sel: G.sel, add: G.add, pieces: G.pieces.map(pc => ({ id: pc.id, name: pc.name, link: G.links[pc.id] })), handles: S.EV ? handles(S.EV).map(x => ({ name: x.b.name, kind: x.kind, at: x.at })) : [] };
  S.builderLabel = label;
})(window.PA);
