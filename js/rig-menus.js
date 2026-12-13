/* Pixanim – Rig 2D : menus (ajouter, parenter, poids auto, maillage, plus), actions, synchronisation labiale, export, guide */
'use strict';
(function (PA) {
  const { $, $$, esc, icon, toast, clamp, uid, openSheet, closeSheet, makeCanvas } = PA;
  const RG = PA.RG, S = PA.Rig, { mul, inv, ap } = RG.M;
  const mi = (k, ic, label, sub = '', extra = '') => `<button class="mi" data-k="${k}" ${extra}>${icon(ic)}<span>${label}${sub ? `<br><small style="color:var(--mute);font-weight:400">${sub}</small>` : ''}</span></button>`;
  const sheet = (html, map) => openSheet(html, s => (s.onclick = e => { const b = e.target.closest('[data-k]'); if (!b || b.disabled) return; closeSheet(); const f = map[b.dataset.k]; f && f(b.dataset); }));

  /* ======================= Ajouter ======================= */
  S.addMenu = () => sheet(`<h3>Ajouter</h3>${mi('auto', 'sparkle', 'Rig automatique…', 'Importer un SVG, placer les points de rig : squelette, IK, poids et animations créés')}${mi('gp', 'brush', 'Dessin vierge', 'Objet de traits vectoriels (calques, matériaux)')}${mi('arm', 'bone', 'Squelette', 'Un os à étendre en mode Édition du squelette')}${mi('lat', 'grid', 'Treillis', 'Grille 4×4 pour déformer en douceur (sourcils, joues…)')}${mi('img', 'image', 'Image (pièce découpée)', 'PNG/JPG à animer rigide ou avec maillage')}${mi('svg', 'upload', 'Importer un SVG', 'Groupes → calques, couleurs → matériaux')}`, {
    gp: () => S.commit(() => { const o = RG.gp(RG.uniqueName('Dessin', S.P.objs.map(x => x.name)), S.P.w / 2, S.P.h / 2); o.z = nextZ(); S.P.objs.push(o); S.P.active = o.id; S.mode = 'draw'; }),
    arm: () => S.commit(() => { const a = RG.arm(RG.uniqueName('Squelette', S.P.objs.map(x => x.name)), S.P.w / 2, S.P.h * 0.75); const b = RG.bone('racine', [0, 0], [0, -Math.round(S.P.h * 0.15)]); b.coll = a.colls[0].id; a.bones.push(b); S.P.objs.push(a); S.P.active = a.id; S.ab = b.id; S.mode = 'armedit'; S.tool.armedit = 'addbone'; }),
    lat: () => S.commit(() => { const a = S.active(), bb = a && a.kind === 'gp' ? S.bbox(a, S.EV) : null; const w = bb ? Math.max(40, bb[2] - bb[0]) * 1.15 : 300, h = bb ? Math.max(40, bb[3] - bb[1]) * 1.3 : 300; const o = RG.lat(RG.uniqueName('Treillis', S.P.objs.map(x => x.name)), bb ? (bb[0] + bb[2]) / 2 : S.P.w / 2, bb ? (bb[1] + bb[3]) / 2 : S.P.h / 2, Math.round(w), Math.round(h)); S.P.objs.push(o); if (a && a.kind === 'gp') { a.mods.push(RG.mod('lattice', { obj: o.id })); toast('Modificateur Treillis ajouté à « ' + a.name + ' »'); } S.P.active = o.id; S.mode = 'edit'; }),
    img: addImage, svg: importSVG, auto: () => S.autoRig()
  });
  const nextZ = () => Math.round((Math.max(0, ...S.P.objs.filter(o => o.kind !== 'arm').map(o => o.z || 0)) + 1) * 10) / 10;
  async function addImage() {
    const f = await PA.pickFile('image/*'); if (!f) return; let img; try { img = await PA.loadImage(URL.createObjectURL(f)); } catch (e) { return toast('Image illisible'); }
    const key = `${S.P.id}/~img/${uid()}`; await PA.DB.put('cells', f, key).catch(() => PA.DB.putMany([[key, f]]));
    RG.imgCache.set(key, img); const k = Math.min(1, S.P.w * 0.6 / img.width, S.P.h * 0.6 / img.height);
    S.commit(() => { const o = RG.img(RG.uniqueName((f.name || 'Image').replace(/\.\w+$/, '').slice(0, 24), S.P.objs.map(x => x.name)), key, Math.round(img.width * k), Math.round(img.height * k), S.P.w / 2, S.P.h / 2); o.z = nextZ(); S.P.objs.push(o); S.P.active = o.id; S.mode = 'object'; });
  }
  async function importSVG() {
    const f = await PA.pickFile('.svg,image/svg+xml'); if (!f) return;
    try { const o = RG.importSVG(await f.text(), S.P, (f.name || 'SVG').replace(/\.svg$/i, '').slice(0, 24)); if (!o.layers.length) return toast('Aucun tracé trouvé dans ce SVG'); S.commit(() => { o.z = nextZ(); S.P.objs.push(o); S.P.active = o.id; S.mode = 'object'; }); toast(`${o.layers.length} calque(s), ${o.mats.length} matériau(x) importés`); }
    catch (e) { console.error(e); toast(e.message || 'SVG illisible'); }
  }
  S.pickRef = async () => {
    const f = await PA.pickFile('image/*'); if (!f) return; let img; try { img = await PA.loadImage(URL.createObjectURL(f)); } catch (e) { return toast('Image illisible'); }
    const key = `${S.P.id}/~ref`; await PA.DB.putMany([[key, f]]); RG.imgCache.delete(key); RG.imgCache.set(key, img); const k = Math.min(S.P.w / img.width, S.P.h / img.height);
    S.commit(() => (S.P.ref = { key, on: true, op: 0.35, x: (S.P.w - img.width * k) / 2, y: (S.P.h - img.height * k) / 2, w: img.width * k, h: img.height * k }));
  };

  /* ======================= Parenter ======================= */
  S.parentMenu = () => {
    const o = S.active(); if (!o) return; const others = S.P.objs.filter(x => x !== o && !isChildOf(x, o));
    sheet(`<h3>Parenter « ${esc(o.name)} » à…</h3>${o.parent ? mi('clear', 'unlock', 'Détacher du parent', 'Garde la position actuelle') : ''}${others.map(x => mi('p:' + x.id, { gp: 'brush', arm: 'bone', lat: 'grid', img: 'image' }[x.kind], esc(x.name), x.kind === 'arm' ? 'Squelette : poids automatiques, enveloppes, groupes vides ou os' : 'Parent simple : suit ses déplacements')).join('') || '<p class="pnote">Aucun autre objet.</p>'}`, Object.assign({ clear: () => S.commit(() => S.clearParent(o, true)) }, Object.fromEntries(others.map(x => ['p:' + x.id, () => (x.kind === 'arm' && o.kind !== 'arm' ? armParent(o, x) : S.commit(() => setParent(o, x, null)))]))));
  };
  const isChildOf = (x, o) => { let c = x, n = 0; while (c && c.parent && n++ < 50) { if (c.parent.id === o.id) return true; c = S.byId(c.parent.id); } return false; };
  function setParent(o, par, bone) {
    const EV = RG.evaluate(S.P, S.P.frame, { sim: S.sim }); let base = RG.worldOf(par, EV);
    if (bone) { const A = EV.arms.get(par.id), e = A && A.bones.get(bone); if (e) base = mul(A.W, e.P); }
    const W = RG.worldOf(o, EV), L = RG.M.trs(o.t.x, o.t.y, o.t.r || 0, o.t.sx ?? 1, o.t.sy ?? 1), Wp = mul(W, inv(L)); // monde du parent actuel × inverse
    // on garde la position : W = base · inv · L  ⇒  inv = base⁻¹ · W · L⁻¹
    o.parent = { id: par.id, bone: bone || null, inv: mul(inv(base), mul(W, inv(L))) }; void Wp;
  }
  S.setParent = setParent;
  function armParent(o, arm) {
    const ab = S.bone(arm, S.ab || arm.ab);
    sheet(`<h3>« ${esc(o.name)} » → ${esc(arm.name)}</h3>${o.kind !== 'img' || o.mesh ? mi('auto', 'sparkle', 'Avec poids automatiques', 'Crée un groupe par os et calcule les poids') + (o.kind === 'gp' && o.layers.length > 1 ? mi('layer', 'layers', 'Par calque (pièces détachées)', 'Chaque calque suit à 100 % l\'os du même nom, sinon l\'os le plus proche') : '') + mi('env', 'circle', 'Avec enveloppes', 'Poids selon la distance aux os') + mi('empty', 'weight', 'Avec groupes vides', 'Vous peindrez les poids vous-même') : ''}${mi('bone', 'link', 'À l\'os actif' + (ab ? ' : ' + esc(ab.name) : ''), 'Suit l\'os rigidement (tête, bouche, accessoire)', ab ? '' : 'disabled style="opacity:.4"')}${mi('obj', 'move', 'Objet (simple)', 'Suit le squelette sans déformation')}`, {
      auto: () => withArm(o, arm, 'auto'), layer: () => withArm(o, arm, 'layer'), env: () => withArm(o, arm, 'env'), empty: () => withArm(o, arm, 'empty'),
      bone: () => ab && S.commit(() => setParent(o, arm, ab.id)), obj: () => S.commit(() => setParent(o, arm, null))
    });
  }
  function withArm(o, arm, mode) {
    S.commit(() => {
      setParent(o, arm, null);
      let m = o.mods.find(x => x.type === 'armature'); if (!m) { m = RG.mod('armature', { obj: arm.id }); o.mods.unshift(m); } m.obj = arm.id; m.env = mode === 'env';
      const opt = { layerOk: L => !L.lock }, n = RG.autoWeights(S.P, o, arm, mode === 'env' ? 'env' : mode, opt);
      o.ag = 0;
      if (mode === 'layer') { const r = opt.report || [], prox = r.filter(x => x[2] !== 'nom'); toast(`${r.length} calques attachés` + (prox.length ? ` (${prox.length} par proximité : ${prox.map(x => x[0] + ' → ' + x[1]).slice(0, 4).join(', ')}${prox.length > 4 ? '…' : ''})` : ' (par nom)'), 5000); }
      else toast(mode === 'empty' ? `${o.groups.length} groupes créés (vides)` : `Poids calculés pour ${n} points`);
    });
  }
  S.autoWeightSheet = () => {
    const o = S.active(); if (!o || o.kind === 'arm') return; if (o.kind === 'img' && !o.mesh) return toast('Créez d\'abord le maillage de l\'image');
    const arm = S.armOf(o) || S.P.objs.find(x => x.kind === 'arm'); if (!arm) return toast('Aucun squelette dans la scène');
    const sel = [...S.bsel].map(id => S.bone(arm, id)).filter(Boolean);
    sheet(`<h3>Poids automatiques · ${esc(arm.name)}</h3>${mi('all', 'sparkle', 'Tous les os déformants', 'Remplace les poids existants de ces groupes')}${o.kind === 'gp' && o.layers.length > 1 ? mi('layer', 'layers', 'Par calque (pièces détachées)', 'Calque → os du même nom, sinon l\'os le plus proche') : ''}${sel.length ? mi('sel', 'bone', `Seulement les ${sel.length} os sélectionnés`, sel.map(b => esc(b.name)).join(', ')) : ''}${mi('env', 'circle', 'Par enveloppes', 'Rayon d\'enveloppe des os (onglet Os)')}<p class="pnote">Les calques verrouillés sont protégés. Corrigez ensuite au pinceau (mode Peinture de poids).</p>`, {
      all: () => run(null, 'auto'), layer: () => run(null, 'layer'), sel: () => run(sel.map(b => b.name), 'auto'), env: () => run(null, 'env')
    });
    function run(only, mode) { S.commit(() => { let m = o.mods.find(x => x.type === 'armature'); if (!m) { m = RG.mod('armature', { obj: arm.id }); o.mods.unshift(m); } if (!m.obj) m.obj = arm.id; const n = RG.autoWeights(S.P, o, arm, mode, { only, layerOk: L => !L.lock }); toast(`Poids calculés pour ${n} points`); }); }
  };
  S.meshSheet = o => {
    if (!o || o.kind !== 'img') return;
    PA.dialog({ title: 'Maillage déformable', ok: 'Créer', html: `<p class="pnote">L'image est découpée en triangles qui suivent les os (comme une marionnette). Plus de cases = déformation plus souple.</p><div class="fld"><span>Colonnes × rangées</span><div class="row" style="gap:8px"><input type="number" id="mC" value="${o.mesh ? o.mesh.c : 6}" min="1" max="24" style="width:80px"><input type="number" id="mR" value="${o.mesh ? o.mesh.r : 8}" min="1" max="24" style="width:80px"></div></div>`, onOpen: (d, setVal) => setVal(() => [+$('#mC', d).value, +$('#mR', d).value]) })
      .then(v => { if (!v) return; S.commit(() => { o.mesh = { c: clamp(v[0] | 0, 1, 24), r: clamp(v[1] | 0, 1, 24) }; o.wg = {}; }); toast('Maillage créé : parentez l\'image au squelette avec poids automatiques'); });
  };

  /* ======================= Plus (selon le mode) ======================= */
  S.moreMenu = () => {
    const m = S.mode, o = S.active();
    if (m === 'edit' && o.kind === 'gp') return sheet(`<h3>Traits</h3>${mi('inv', 'check', 'Inverser la sélection')}${mi('linked', 'link', 'Sélectionner les traits entiers')}${mi('close', 'circle', 'Fermer / ouvrir le trait')}${mi('subdiv', 'split', 'Subdiviser')}${mi('smooth', 'wave', 'Lisser')}${mi('simp', 'line', 'Simplifier')}${mi('thick', 'brush', 'Épaisseur…')}${mi('mat', 'palette', 'Matériau actif → sélection')}${mi('sep', 'layers', 'Déplacer vers un nouveau calque')}${mi('ord', 'up', 'Premier plan du calque')}${mi('ordb', 'down', 'Arrière-plan du calque')}`, {
      inv: () => { for (const [L, s] of S.editable(o)) { const c = S.psel.get(s) || new Set(), n = new Set(); for (let i = 0; i < s.p.length >> 1; i++) if (!c.has(i)) n.add(i); S.psel.set(s, n); } S.redraw(); },
      linked: () => { for (const [s, set] of S.selPoints(o)) for (let i = 0; i < s.p.length >> 1; i++) set.add(i); S.redraw(); },
      close: () => S.commit(() => { for (const [s] of S.selPoints(o)) s.c = !s.c; }),
      subdiv: () => S.commit(() => { for (const [s, set] of S.selPoints(o)) { const p = [], pr = [], wg = {}, n = s.p.length >> 1, ns = new Set(); for (const g in s.wg || {}) wg[g] = []; for (let i = 0; i < n; i++) { p.push(s.p[2 * i], s.p[2 * i + 1]); pr.push(s.pr[i] ?? 1); for (const g in wg) wg[g].push(s.wg[g][i] || 0); ns.add((p.length >> 1) - 1); const j = s.c ? (i + 1) % n : i + 1; if (j < n && j !== 0 || s.c && j === 0) { if (set.has(i) && set.has(j)) { p.push((s.p[2 * i] + s.p[2 * j]) / 2, (s.p[2 * i + 1] + s.p[2 * j + 1]) / 2); pr.push(((s.pr[i] ?? 1) + (s.pr[j] ?? 1)) / 2); for (const g in wg) wg[g].push(((s.wg[g][i] || 0) + (s.wg[g][j] || 0)) / 2); ns.add((p.length >> 1) - 1); } } } s.p = p; s.pr = pr; s.wg = wg; S.psel.set(s, ns); } }),
      smooth: () => S.commit(() => { for (const [s, set] of S.selPoints(o)) { const src = s.p.slice(), n = src.length >> 1; for (const i of set) { if (!s.c && (i === 0 || i === n - 1)) continue; const a = (i - 1 + n) % n, b = (i + 1) % n; s.p[2 * i] = (src[2 * a] + 2 * src[2 * i] + src[2 * b]) / 4; s.p[2 * i + 1] = (src[2 * a + 1] + 2 * src[2 * i + 1] + src[2 * b + 1]) / 4; } } }),
      simp: () => S.commit(() => { for (const [s] of S.selPoints(o)) { const keep = rdpIdx(s.p, 1.5); if (keep.length >= 2) Object.assign(s, S.subStroke(s, keep, s.c)); } S.psel.clear(); }),
      thick: async () => { const v = await PA.promptBox('Épaisseur des traits sélectionnés', String(S.opt.width)); if (v && +v > 0) S.commit(() => { for (const [s] of S.selPoints(o)) s.w = +v; }); },
      mat: () => S.commit(() => { for (const [s] of S.selPoints(o)) s.m = o.am; }),
      sep: () => S.commit(() => { const L = RG.layer(RG.uniqueName('Calque', o.layers.map(x => x.name))); L.frames = []; const f = RG.timeFrame(S.P, o, S.P.frame, S.EV); const fr = { f, s: [] }; L.frames.push(fr); for (const [s, set, L0] of S.selPoints(o)) { const fr0 = RG.frameAt(L0, f); const whole = set.size === s.p.length >> 1; const idx = [...set].sort((a, b) => a - b); fr.s.push(whole ? s : S.subStroke(s, idx, false)); if (whole) fr0.s.splice(fr0.s.indexOf(s), 1); } o.layers.push(L); o.al = o.layers.length - 1; S.psel.clear(); }),
      ord: () => S.commit(() => order(o, true)), ordb: () => S.commit(() => order(o, false))
    });
    if (m === 'armedit') return sheet(`<h3>Os</h3>${mi('flip', 'rotate', 'Inverser le sens', 'Échange tête et queue')}${mi('conn', 'link', 'Connecter au parent')}${mi('disc', 'unlock', 'Déconnecter')}${mi('par', 'chain', 'Parenter la sélection à l\'os actif')}${mi('clr', 'close', 'Retirer le parent')}${mi('ik', 'target', 'Créer une chaîne IK', 'Ajoute une cible et un pôle à l\'os actif')}${mi('names', 'font', S.active().names ? 'Masquer les noms' : 'Afficher les noms')}${mi('mirn', 'mirror', 'Renommer en miroir', '.G ↔ .D sur la sélection')}`, {
      flip: () => S.commit(() => { for (const id of selIds()) { const b = S.bone(o, id); [b.head, b.tail] = [b.tail, b.head]; b.conn = false; for (const c of o.bones) if (c.parent === b.id) c.conn = false; } }),
      conn: () => S.commit(() => { for (const id of selIds()) { const b = S.bone(o, id), pb = b && S.bone(o, b.parent); if (pb) { b.conn = true; b.head = pb.tail.slice(); } } }),
      disc: () => S.commit(() => { for (const id of selIds()) { const b = S.bone(o, id); if (b) b.conn = false; } }),
      par: () => { const ab = S.bone(o, S.ab); if (!ab) return toast('Os actif manquant'); S.commit(() => { for (const id of selIds()) { const b = S.bone(o, id); if (b && b !== ab && !isAnc(o, b, ab)) { b.parent = ab.id; b.conn = false; } } }); },
      clr: () => S.commit(() => { for (const id of selIds()) { const b = S.bone(o, id); if (b) { b.parent = null; b.conn = false; } } }),
      ik: () => makeIK(o), names: () => S.commit(() => (o.names = !o.names)),
      mirn: () => S.commit(() => { for (const id of selIds()) { const b = S.bone(o, id); const n = RG.flipName(b.name); if (n !== b.name && !o.bones.some(x => x.name === n)) b.name = n; } })
    });
    if (m === 'pose') return sheet(`<h3>Pose</h3>${mi('pm', 'mirror', 'Coller en miroir', 'Applique la pose copiée au côté opposé')}${mi('selm', 'fliph', 'Sélectionner le côté opposé')}${mi('cg', 'move', 'Effacer la position')}${mi('cr', 'rotate', 'Effacer la rotation')}${mi('cs', 'zoomin', 'Effacer l\'échelle')}${mi('keyall', 'kf', 'Clé sur tous les os')}${mi('lib', 'kf', 'Bibliothèque de poses')}${mi('ikto', 'chain', 'IK vers l\'os sélectionné', 'L\'os actif vise l\'autre os sélectionné')}`, {
      pm: () => S.pastePose(true), selm: () => { const ns = new Set(); for (const id of S.bsel) { const b = S.bone(o, id), t = o.bones.find(x => x.name === RG.flipName(b.name)); ns.add((t || b).id); } S.bsel = ns; S.redraw(); S.panel(); },
      cg: () => S.action('clearg'), cr: () => S.action('clearr'), cs: () => S.action('clears'),
      keyall: () => { const keep = new Set(S.bsel); S.bsel.clear(); S.insertKey(); S.bsel = keep; },
      lib: () => { S.tab = 'poses'; S.openSide(); },
      ikto: () => { const ab = S.bone(o, S.ab), t = [...S.bsel].map(id => S.bone(o, id)).find(b => b && b !== ab); if (!ab || !t) return toast('Sélectionnez la cible puis l\'os (actif) qui doit l\'atteindre'); S.commit(() => { const c = RG.con('ik', { target: t.id, len: 2 }); ab.cons.push(c); }); S.tab = 'cons'; S.openSide(); toast('Contrainte IK ajoutée'); }
    });
  };
  const selIds = () => (S.bsel.size ? [...S.bsel] : S.ab ? [S.ab] : []);
  const isAnc = (arm, a, b) => { let c = b; while (c) { if (c === a) return true; c = c.parent && S.bone(arm, c.parent); } return false; };
  function order(o, front) { const f = RG.timeFrame(S.P, o, S.P.frame, S.EV); for (const L of o.layers) { const fr = RG.frameAt(L, f); if (!fr) continue; const sel = fr.s.filter(s => S.psel.get(s) && S.psel.get(s).size), rest = fr.s.filter(s => !sel.includes(s)); fr.s = front ? rest.concat(sel) : sel.concat(rest); } }
  const rdpIdx = (p, eps) => { const n = p.length >> 1; if (n < 3) return [...Array(n).keys()]; const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [[0, n - 1]]; while (st.length) { const [a, b] = st.pop(); let md = 0, mi2 = -1; const ax = p[2 * a], ay = p[2 * a + 1], bx = p[2 * b], by = p[2 * b + 1], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1; for (let i = a + 1; i < b; i++) { const d = Math.abs((p[2 * i] - ax) * dy - (p[2 * i + 1] - ay) * dx) / l; if (d > md) { md = d; mi2 = i; } } if (md > eps) { keep[mi2] = 1; st.push([a, mi2], [mi2, b]); } } const out = []; keep.forEach((k, i) => k && out.push(i)); return out; };
  /* chaîne IK prête à l'emploi : cible au bout de l'os actif + pôle sur le côté (comme le tutoriel) */
  function makeIK(arm) {
    const b = S.bone(arm, S.ab); if (!b || !b.parent) return toast('Choisissez le dernier os d\'une chaîne (ex. avant-bras)');
    S.commit(() => {
      const pb = S.bone(arm, b.parent), names = arm.bones.map(x => x.name), side = /\.(G|L)$|_gauche$/i.test(b.name) ? 1 : /\.(D|R)$|_droite$/i.test(b.name) ? -1 : 1;
      const dx = b.tail[0] - b.head[0], dy = b.tail[1] - b.head[1], l = Math.hypot(dx, dy) || 1;
      const t = RG.bone(RG.uniqueName('ik_' + b.name, names), b.tail.slice(), [b.tail[0] + dx / l * l * 0.35, b.tail[1] + dy / l * l * 0.35]); t.deform = false; t.shape = 'circle'; t.shs = 0.9; t.color = 1; t.coll = b.coll;
      const mid = b.head, nx = -dy / l * side, ny = dx / l * side, ph = [mid[0] + nx * l * 1.2, mid[1] + ny * l * 1.2];
      const p = RG.bone(RG.uniqueName('pole_' + pb.name, names.concat(t.name)), ph, [ph[0], ph[1] - l * 0.25]); p.deform = false; p.shape = 'diamond'; p.shs = 1.4; p.color = 2; p.coll = b.coll;
      arm.bones.push(t, p); b.cons.push(RG.con('ik', { target: t.id, pole: p.id, len: 2 }));
    });
    toast('Chaîne IK créée : déplacez le cercle (cible) et le losange (pôle) en mode Pose');
  }

  /* ======================= Actions (clips d'animation) ======================= */
  S.actionMenu = () => {
    const P = S.P, used = new Set(); for (const o of P.objs) if (o.kind === 'arm') for (const b of o.bones) for (const c of b.cons) if (c.type === 'action' && c.act) used.add(c.act);
    openSheet(`<h3>Actions</h3><p class="pnote">Une action est un clip de clés. L'action active est jouée ; les autres peuvent être pilotées par des contraintes Action (tête qui tourne, bouches…).</p>
      ${P.actions.map(a => `<div class="pli ${a.id === P.act ? 'on' : ''}"><button class="pgrow" data-a="set" data-id="${a.id}"><span>${esc(a.name)}</span><small>${Object.keys(a.curves).length} courbes${used.has(a.id) ? ' · contrainte' : ''}</small></button><button class="pib" data-a="ren" data-id="${a.id}" aria-label="Renommer">${icon('edit')}</button><button class="pib" data-a="dup" data-id="${a.id}" aria-label="Dupliquer">${icon('dup')}</button><button class="pib danger" data-a="del" data-id="${a.id}" aria-label="Supprimer">${icon('trash')}</button></div>`).join('')}
      <div class="btnrow"><button class="btn" data-a="new">Nouvelle action</button><button class="btn" data-a="range">Plage = clés</button></div>`, s => (s.onclick = async e => {
      const b = e.target.closest('[data-a]'); if (!b) return; const a = P.actions.find(x => x.id === b.dataset.id), k = b.dataset.a;
      if (k === 'set') { closeSheet(); switchAction(a); return; }
      if (k === 'ren') { const n = await PA.promptBox('Nom de l\'action', a.name); if (n) S.commit(() => (a.name = n)); return S.actionMenu(); }
      if (k === 'dup') { S.commit(() => { const c = JSON.parse(JSON.stringify(a)); c.id = uid(); c.name = RG.uniqueName(a.name, P.actions.map(x => x.name)); P.actions.push(c); }); return S.actionMenu(); }
      if (k === 'del') { if (P.actions.length < 2) return toast('Il faut au moins une action'); if (used.has(a.id) && !await PA.confirmBox('Action utilisée', 'Une contrainte Action l\'utilise. Supprimer quand même ?')) return; S.commit(() => { P.actions.splice(P.actions.indexOf(a), 1); if (P.act === a.id) P.act = P.actions[0].id; }); return S.actionMenu(); }
      if (k === 'new') { const n = await PA.promptBox('Nom de la nouvelle action', 'Action'); if (!n) return; closeSheet(); const a2 = { id: uid(), name: RG.uniqueName(n, P.actions.map(x => x.name)), curves: {} }; S.commit(() => P.actions.push(a2)); switchAction(a2); return; }
      if (k === 'range') { closeSheet(); const act = RG.action(P); let lo = Infinity, hi = -Infinity; for (const p in act.curves) for (const q of act.curves[p]) { lo = Math.min(lo, q.f); hi = Math.max(hi, q.f); } if (lo < hi) S.commit(() => { P.start = lo; P.end = hi; S.setFrame(clamp(P.frame, lo, hi)); }); }
    }));
  };
  function switchAction(a) {
    const P = S.P; S.commit(() => { P.act = a.id; for (const o of P.objs) if (o.kind === 'arm') for (const id in o.pose) o.pose[id] = RG.rest0(); RG.applyAction(P, P.frame); });
    toast('Action active : ' + a.name);
  }

  /* ======================= Synchronisation labiale ======================= */
  S.lipSheet = () => {
    const P = S.P, arms = P.objs.filter(o => o.kind === 'arm');
    P.lip = P.lip || { arm: (arms[0] || {}).id || null, bone: null, ch: 'sx', map: Object.fromEntries(RG.VORDER.map((v, i) => [v, i + 1])) };
    const L = P.lip, arm = S.byId(L.arm), a = P.audio;
    PA.openFull(`<div class="form"><div class="formtop"><button class="ib" id="lsBack" aria-label="Retour">${icon('back')}</button><span>Synchronisation labiale</span></div>
      <p class="pnote">Comme la méthode Rhubarb du tutoriel : le son est découpé en formes de bouche A à H et X. <b>Ici l'analyse est faite dans l'appareil à partir de l'énergie et du timbre de la voix</b> (et du texte si vous le donnez) : ce n'est pas une reconnaissance vocale. Vérifiez et corrigez la liste avant de créer les clés.</p>
      <div class="lab">1. Le son</div>
      <p class="pnote">${a ? `<b>${esc(a.name || 'Son')}</b> · ${S.abuf ? S.abuf.duration.toFixed(1).replace('.', ',') + ' s' : 'chargement…'} · débute à l'image ${a.off || 1}` : 'Aucun son.'}</p>
      <div class="btnrow"><button class="btn" id="lsFile">${icon('music')} Fichier audio</button><button class="btn" id="lsRec">${icon('mic')} Enregistrer</button>${a ? `<button class="btn" id="lsDel">${icon('trash')}</button>` : ''}</div>
      ${a ? `<div class="fld"><span>Image de départ du son</span><input type="number" id="lsOff" value="${a.off || 1}"></div>` : ''}
      <div class="lab">2. Le texte (facultatif, améliore le résultat)</div>
      <div class="fld"><textarea id="lsText" placeholder="Tapez ce qui est dit, en français.">${esc(P.lipText || '')}</textarea></div>
      <div class="fld"><span>Sensibilité <b id="lsSensV">${P.lipSens ?? 0.12}</b></span><input type="range" id="lsSens" min="0.03" max="0.4" step="0.01" value="${P.lipSens ?? 0.12}"></div>
      <button class="cta" id="lsGo" ${S.abuf ? '' : 'disabled'}>Analyser le son</button>
      <div class="lab">3. Les formes trouvées (${P.cues.length})</div>
      <div class="lscues" id="lsCues">${cueList()}</div>
      <div class="lab">4. Le contrôleur de bouche</div>
      <div class="fld"><span>Squelette</span><select id="lsArm">${arms.map(x => `<option value="${x.id}" ${x.id === L.arm ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
      <div class="fld"><span>Os de contrôle</span><select id="lsBone"><option value="">—</option>${(arm ? arm.bones : []).map(b => `<option value="${b.id}" ${b.id === L.bone ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>
      <div class="fld"><span>Canal</span><select id="lsCh">${[['sx', 'Échelle X'], ['sy', 'Échelle Y'], ['lx', 'Position X'], ['ly', 'Position Y']].map(([k, n]) => `<option value="${k}" ${k === L.ch ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="fld"><span>Valeur de chaque forme</span><div class="lsmap">${RG.VORDER.map(v => `<label><b>${v}</b><input type="number" data-v="${v}" value="${L.map[v]}" step="0.5"></label>`).join('')}</div></div>
      <p class="pnote">Le modèle « Awa » est prêt : l'os ctrl_bouche (échelle X de 1 à 9) choisit le dessin de bouche via un pilote et le modificateur Décalage temporel.</p>
      <button class="cta" id="lsBake" ${P.cues.length && L.bone ? '' : 'disabled'}>Créer les clés de bouche</button>
      <div class="grow"></div></div>`, f => {
      const re = () => { PA.closeFull(); setTimeout(S.lipSheet, 30); };
      $('#lsBack', f).onclick = () => { PA.closeFull(); S.drawTL(); };
      $('#lsFile', f).onclick = async () => { const fl = await PA.pickFile('audio/*,video/*'); if (!fl) return; await setAudio(fl, fl.name); re(); };
      $('#lsRec', f).onclick = () => record(re);
      if ($('#lsDel', f)) $('#lsDel', f).onclick = () => { S.commit(() => { P.audio = null; }); S.abuf = null; re(); };
      if ($('#lsOff', f)) $('#lsOff', f).onchange = e => { S.commit(() => (P.audio.off = e.target.value | 0)); };
      $('#lsText', f).onchange = e => { P.lipText = e.target.value; S.save(); };
      $('#lsSens', f).oninput = e => { P.lipSens = +e.target.value; $('#lsSensV', f).textContent = e.target.value; S.save(); };
      $('#lsGo', f).onclick = async () => {
        if (!S.abuf) return; const prog = PA.progress('Analyse du son…'); await PA.sleep(30);
        try { const r = RG.lipsync(S.abuf, { text: $('#lsText', f).value, fps: P.fps, sens: P.lipSens ?? 0.12 }); S.commit(() => (P.cues = r.cues)); prog.close(); toast(`${r.cues.length} changements de bouche · ${r.segs} phrases détectées`); re(); }
        catch (e) { prog.close(); console.error(e); toast('Analyse impossible'); }
      };
      $('#lsArm', f).onchange = e => { S.commit(() => { L.arm = e.target.value; L.bone = null; }); re(); };
      $('#lsBone', f).onchange = e => { S.commit(() => (L.bone = e.target.value || null)); re(); };
      $('#lsCh', f).onchange = e => S.commit(() => (L.ch = e.target.value));
      $$('.lsmap input', f).forEach(i => (i.onchange = () => S.commit(() => (L.map[i.dataset.v] = +i.value))));
      $('#lsCues', f).onchange = e => { const i = e.target.closest('[data-i]'); if (!i) return; const k = +i.dataset.i; S.commit(() => { if (e.target.dataset.f === 's') P.cues[k].s = e.target.value; else { P.cues[k].t = Math.max(0, +e.target.value); P.cues.sort((x, y) => x.t - y.t); } }); };
      $('#lsCues', f).onclick = e => { const b = e.target.closest('[data-del]'); if (b) { S.commit(() => P.cues.splice(+b.dataset.del, 1)); re(); } const ad = e.target.closest('#lsAdd'); if (ad) { const t = Math.max(0, (P.frame - ((P.audio && P.audio.off) || 1)) / P.fps); S.commit(() => { P.cues.push({ t: Math.round(t * 1000) / 1000, s: 'A' }); P.cues.sort((x, y) => x.t - y.t); }); re(); } };
      $('#lsBake', f).onclick = () => bake();
    });
  };
  const cueList = () => { const P = S.P; return `<table class="lst"><tr><th>Temps (s)</th><th>Image</th><th>Forme</th><th></th></tr>${P.cues.map((c, i) => `<tr data-i="${i}"><td><input type="number" data-f="t" value="${c.t}" step="0.01" min="0"></td><td>${Math.round(c.t * P.fps) + ((P.audio && P.audio.off) || 1)}</td><td><select data-f="s">${RG.VORDER.map(v => `<option value="${v}" ${v === c.s ? 'selected' : ''}>${esc(RG.VISEMES[v])}</option>`).join('')}</select></td><td><button class="pib danger" data-del="${i}" aria-label="Supprimer">${icon('close')}</button></td></tr>`).join('')}</table><button class="btn" id="lsAdd" style="margin-top:8px">+ Forme à l'image ${P.frame}</button>`; };
  async function setAudio(blob, name) {
    const key = `${S.P.id}/~audio`; await PA.DB.putMany([[key, blob]]);
    S.commit(() => (S.P.audio = { key, name: (name || 'Son').slice(0, 40), off: (S.P.audio && S.P.audio.off) || S.P.start }));
    await S.loadAudio(); if (S.abuf) { const need = S.P.audio.off + Math.ceil(S.abuf.duration * S.P.fps) - 1; if (need > S.P.end) S.commit(() => (S.P.end = need)); }
  }
  async function record(done) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return toast('Micro indisponible ici');
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { return toast('Accès au micro refusé'); }
    const r = new MediaRecorder(stream), chunks = []; r.ondataavailable = e => e.data.size && chunks.push(e.data); r.start(250); const t0 = Date.now();
    const stopped = new Promise(res => (r.onstop = res)); let tm = 0;
    const ok = await PA.dialog({ title: 'Enregistrement…', ok: 'Arrêter et garder', cancel: 'Annuler', html: '<p class="pnote">Parlez près du micro. <b id="recT">0 s</b></p>', onOpen: d => { tm = setInterval(() => { const x = $('#recT', d); if (x) x.textContent = Math.round((Date.now() - t0) / 1000) + ' s'; }, 300); } });
    clearInterval(tm); r.stop(); await stopped; stream.getTracks().forEach(t => t.stop());
    if (!ok) return; await setAudio(new Blob(chunks, { type: r.mimeType || 'audio/webm' }), 'Voix ' + new Date().toLocaleTimeString().slice(0, 5)); done && done();
  }
  function bake() {
    const P = S.P, L = P.lip, arm = S.byId(L.arm), b = arm && S.bone(arm, L.bone); if (!b) return toast('Choisissez l\'os de contrôle');
    const act = RG.action(P), path = RG.bpath(arm, b, L.ch), off = (P.audio && P.audio.off) || 1;
    S.commit(() => {
      const fr = P.cues.map((c, i) => [Math.round(c.t * P.fps) + off, c.s, i]);
      const lo = fr.length ? fr[0][0] : off, hi = fr.length ? Math.max(fr[fr.length - 1][0], off + Math.ceil((S.abuf ? S.abuf.duration : 0) * P.fps)) : off;
      if (act.curves[path]) act.curves[path] = act.curves[path].filter(k => k.f < lo || k.f > hi);
      let last = -1e9; for (const [f, s] of fr) { if (f === last) continue; RG.setKey(act, path, f, L.map[s] ?? 1, 'c'); last = f; }
      for (const k of act.curves[path] || []) if (k.f >= lo && k.f <= hi) k.i = 'c';
      RG.setKey(act, path, hi + 1, L.map.X ?? 9, 'c');
      if (hi + 1 > P.end) P.end = hi + 1;
    });
    PA.closeFull(); S.setFrame(off); toast(`${P.cues.length} clés de bouche créées sur « ${b.name} »`);
  }

  /* ======================= Menu principal : film, conversion, import ======================= */
  S.mainMenu = () => sheet(`<h3>${esc(S.P.name)}</h3>${mi('auto', 'sparkle', S.P.autorig ? 'Rig automatique : replacer les points' : 'Rig automatique…', S.P.autorig ? 'Reconstruit le squelette à partir des points' : 'Importer un SVG et le rigger automatiquement')}${mi('presets', 'play', 'Animations prêtes', 'Marche, salut, saut, respiration… sur votre rig')}${mi('mont', 'montage', 'Monter cette animation', 'L\'envoyer dans un montage (texte, musique, transitions)')}${mi('film', 'film', 'Créer le film', 'MP4/WebM avec le son, GIF ou PNG')}${mi('fbf', 'layers', 'Convertir en animation image par image', 'Nouveau projet Pixanim (une image par image du rig)')}${mi('img', 'image', 'Ajouter une image')}${mi('svg', 'upload', 'Importer un SVG')}${mi('ref', 'viewer', 'Image de référence')}${mi('scene', 'settings', 'Réglages de la scène')}${mi('keys', 'help', 'Raccourcis clavier')}${mi('ren', 'font', 'Renommer le rig', esc(S.P.name))}${S.P.autorig ? mi('unrig', 'close', 'Retirer le rig automatique', 'Supprime squelette, contrôles et animations prêtes ; garde le dessin') : ''}${mi('del', 'trash', 'Supprimer le rig', 'Supprime ce projet de l\'appareil', 'style="color:#ff6b6b"')}`, {
    ren: renameRig, del: () => PA.App.deleteProject(S.P, () => S.close()), unrig: () => S.removeAutoRig(),
    auto: () => S.autoRig(), presets: () => S.presetSheet(), mont: () => PA.AnimLink.toMontage(S.P.id), film: filmSheet, fbf: convertFBF, img: addImage, svg: importSVG, ref: () => S.pickRef(), scene: () => { S.tab = 'scene'; S.openSide(); }, keys: shortcuts
  });
  function renameRig() { if (S.P) PA.App.renameProject(S.P, async p => { $('#rgTitle').textContent = p.name; await S.saveNow(); }); }
  $('#rgTitle').addEventListener('click', renameRig); $('#rgTitle').title = 'Renommer';
  function shortcuts() {
    PA.dialog({ title: 'Raccourcis clavier', cancel: null, html: `<table class="lst">${[['Tab', 'Objet ↔ Édition (dessin) / Édition du squelette'], ['Ctrl+Tab', 'Objet ↔ Pose (squelette)'], ['G / R / S', 'Outil déplacer / pivoter / échelle'], ['I', 'Insérer une clé'], ['A · Alt+A', 'Tout sélectionner · rien'], ['Alt+G / R / S', 'Effacer position / rotation / échelle (Pose)'], ['E', 'Extruder un os'], ['X · Suppr', 'Supprimer'], ['← →', 'Image précédente / suivante'], ['Ctrl+Z · Ctrl+Y', 'Annuler · Rétablir'], ['Espace + glisser · molette', 'Déplacer · zoomer la vue'], ['Début', 'Recadrer la vue']].map(([k, d]) => `<tr><td><b>${k}</b></td><td>${d}</td></tr>`).join('')}</table>` });
  }
  /* rendu image par image (les ressorts sont simulés dans l'ordre) */
  function renderer(scale, transparent) {
    const P = S.P, W = Math.round(P.w * scale) & ~1, H = Math.round(P.h * scale) & ~1, cv = makeCanvas(W, H), c = cv.getContext('2d', { willReadFrequently: true }), sim = new Map(), V = [W / P.w, 0, 0, H / P.h, 0, 0];
    return { cv, W, H, draw: f => { RG.applyAction(P, f); const EV = RG.evaluate(P, f, { sim }); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); RG.drawScene(c, P, EV, V, { transparent }); return cv; } };
  }
  function filmSheet() {
    const P = S.P, vm = PA.Enc.videoMime(), st = { fmt: vm ? 'video' : 'gif', scale: 1, transparent: false, name: P.name };
    const n = P.end - P.start + 1;
    PA.openFull(`<div class="form"><div class="formtop"><button class="ib" id="fxClose" aria-label="Fermer">${icon('close')}</button><span>Créer le film</span></div>
      <label class="lab" for="fxName">Nom du film</label><input id="fxName" class="bigin" maxlength="40" value="${esc(P.name)}">
      <div class="fld"><span>Taille</span><select id="fxSize">${[[1, `Originale (${P.w}×${P.h})`], ...[1080, 720, 480].map(h => [h / Math.min(P.w, P.h), `${h}p (${Math.round(P.w * h / Math.min(P.w, P.h))}×${Math.round(P.h * h / Math.min(P.w, P.h))})`]).filter(([s]) => s < 0.999)].map(([s, t]) => `<option value="${s}">${t}</option>`).join('')}</select></div>
      <div class="fld"><span>Format</span><div class="seg" id="fxFmt"><button data-v="video" ${vm ? '' : 'disabled'}>${vm && vm.includes('mp4') ? 'MP4' : 'Vidéo WebM'}</button><button data-v="gif">GIF</button><button data-v="png">PNG (.zip)</button></div></div>
      <button class="mi" id="fxTr"><span>Arrière-plan transparent (GIF, PNG)</span><i class="sw"></i></button>
      <p class="pnote" id="fxNote"></p><div class="grow"></div><button class="cta" id="fxGo">Créer le film</button>
      <p style="text-align:center;font-size:11px;color:var(--mute);margin:10px 0 0">${P.fps} images/s · images ${P.start} à ${P.end} · ${(n / P.fps).toFixed(1).replace('.', ',')} s</p></div>`, f => {
      const sync = () => { $$('#fxFmt button', f).forEach(b => b.classList.toggle('on', b.dataset.v === st.fmt)); $('#fxTr .sw', f).classList.toggle('on', st.transparent); $('#fxTr', f).hidden = st.fmt === 'video'; $('#fxNote', f).textContent = st.fmt === 'video' ? `Enregistrement en temps réel (${(n / P.fps).toFixed(1).replace('.', ',')} s).${S.abuf ? ' Le son est inclus.' : ''}` : st.fmt === 'gif' ? 'GIF en boucle, sans son.' : 'Une image PNG par image, dans un .zip.'; };
      $('#fxClose', f).onclick = PA.closeFull; $('#fxSize', f).onchange = e => (st.scale = +e.target.value);
      $('#fxFmt', f).onclick = e => { const b = e.target.closest('[data-v]'); if (b && !b.disabled) { st.fmt = b.dataset.v; sync(); } };
      $('#fxTr', f).onclick = () => { st.transparent = !st.transparent; sync(); };
      $('#fxGo', f).onclick = () => { st.name = $('#fxName', f).value.trim() || P.name; makeFilm(st); };
      sync();
    });
  }
  async function makeFilm(st) {
    const P = S.P; S.stop(); await S.saveNow(true); const st0 = RG.poseState(P), n = P.end - P.start + 1, R = renderer(st.scale, st.transparent && st.fmt !== 'video');
    const prog = PA.progress(st.fmt === 'video' ? 'Enregistrement du film…' : 'Création du fichier…'); let blob, ext;
    try {
      if (st.fmt === 'gif') { blob = await PA.Enc.encodeGIF({ w: R.W, h: R.H, count: n, delayCs: Math.max(2, Math.round(100 / P.fps)), transparent: st.transparent, getFrame: async i => R.draw(P.start + i).getContext('2d').getImageData(0, 0, R.W, R.H), onProgress: x => prog.set(x) }); ext = 'gif'; }
      else if (st.fmt === 'png') { const files = []; for (let i = 0; i < n; i++) { R.draw(P.start + i); files.push({ name: `${safe(st.name)}_${String(i + 1).padStart(4, '0')}.png`, data: new Uint8Array(await (await PA.canvasToBlob(R.cv)).arrayBuffer()) }); prog.set((i + 1) / n); } blob = PA.Enc.makeZip(files); ext = 'zip'; }
      else {
        const out = makeCanvas(R.W, R.H), oc = out.getContext('2d');
        blob = await PA.Enc.recordVideo({ canvas: out, fps: P.fps, total: n, draw: i => oc.drawImage(R.draw(P.start + i), 0, 0), audio: S.abuf ? { buffer: S.abuf, startSec: (((P.audio && P.audio.off) || 1) - P.start) / P.fps, volume: 1 } : null, onProgress: x => prog.set(x) });
        ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      }
    } catch (e) { prog.close(); console.error(e); RG.restoreState(P, st0); return PA.dialog({ title: 'Impossible de créer le film', html: `<p>${esc(e.message || e)}</p>`, cancel: null }); }
    prog.close(); const th = renderer(160 / P.h, false).draw(P.start).toDataURL('image/jpeg', 0.8); RG.restoreState(P, st0); S.redraw();
    const movie = { id: uid(), name: st.name, blob, mime: blob.type, ext, created: Date.now(), w: R.W, h: R.H, frames: n, fps: P.fps, thumb: th, size: blob.size };
    try { await PA.DB.put('movies', movie); } catch (e) { console.warn(e); }
    PA.closeFull(); PA.Export.showMovie(movie);
  }
  const safe = s => (s || 'film').replace(/[^\w\-àâäéèêëîïôöùûüç ]+/gi, '').trim().replace(/\s+/g, '_') || 'film';
  async function convertFBF() {
    const P = S.P, n = P.end - P.start + 1; if (n > 600 && !await PA.confirmBox('Animation longue', `${n} images vont être créées. Continuer ?`, 'Continuer', false)) return;
    S.stop(); await S.saveNow(true); const st0 = RG.poseState(P), prog = PA.progress('Conversion image par image…'), R = renderer(1, true);
    const Q = { id: uid(), name: (P.name + ' (images)').slice(0, 40), w: P.w, h: P.h, fps: P.fps, bg: P.bg && P.bg.type !== 'transparent' ? JSON.parse(JSON.stringify(P.bg)) : { type: 'paper', paper: 'white' }, bgVisible: true, layers: [{ id: uid(), name: 'Rig', visible: true, opacity: 1, locked: false, blend: 'source-over' }], frames: [], created: Date.now(), updated: Date.now(), onion: { on: false, prev: 1, next: 0, opacity: 0.3, tint: true, prevColor: '#FF3B5C', nextColor: '#2FA84F' } };
    try { const entries = []; for (let i = 0; i < n; i++) { const fid = uid(); Q.frames.push({ id: fid }); R.draw(P.start + i); entries.push([Q.id + '/' + fid + '/' + Q.layers[0].id, await PA.canvasToBlob(R.cv)]); prog.set((i + 1) / n * 0.9); if (entries.length >= 24) await PA.DB.putMany(entries.splice(0)); } await PA.DB.putMany(entries); Q.thumb = P.thumb; await PA.DB.put('projects', Q); }
    catch (e) { prog.close(); console.error(e); RG.restoreState(P, st0); return toast('Conversion impossible'); }
    prog.close(); RG.restoreState(P, st0);
    if (await PA.confirmBox('Projet créé', `« ${Q.name} » contient ${n} images. Le son n'est pas copié : ajoutez-le dans la timeline audio. L'ouvrir maintenant ?`, 'Ouvrir', false)) { await S.saveNow(true); $('#rig').classList.remove('active'); S.P = null; PA.App.openProject(Q.id); }
  }

  /* ======================= Guide ======================= */
  S.guide = () => PA.openFull(`<div class="formtop"><button class="ib" id="rgGBack" aria-label="Retour">${icon('back')}</button><span>Guide du rig 2D</span></div><div class="article">${GUIDE}</div>`, f => ($('#rgGBack', f).onclick = PA.closeFull));
  const GUIDE = `<h2>Le procédé, étape par étape</h2>
  <p>Le module reprend la méthode Grease Pencil : on <b>dessine</b>, on construit un <b>squelette</b>, on relie le dessin aux os par des <b>poids</b>, on ajoute des <b>contrôleurs et contraintes</b>, puis on <b>anime en mode Pose</b>. Tout se fait en 2D, dans le navigateur.</p>
  <h3>1. Dessiner en calques</h3><p>Ajoutez un <b>Dessin</b> (+). En mode <b>Dessin</b> : crayon (pression du stylet), marqueur, ligne, rectangle, ellipse, <b>Remplir</b> (zone fermée) et gomme. Séparez les parties qui bougent : tête, yeux, bouche, sourcils, cheveux, bras, jambes. Les <b>matériaux</b> (trait / aplat) et les <b>masques de calque</b> gèrent l'iris dans le blanc de l'œil ou la langue dans la bouche.</p>
  <h3>2. Construire le squelette</h3><p>+ → <b>Squelette</b>. En <b>Édition du squelette</b>, glissez pour tracer un os ; partir de la queue de l'os actif crée un os enfant connecté. <b>Extruder</b> (E), <b>Subdiviser</b>, <b>Symétriser</b> (noms en .G/.D ou .L/.R). Un os <b>déformant</b> plie le dessin ; un os de <b>contrôle</b> (« Déforme » décoché, forme personnalisée) sert seulement à piloter.</p>
  <h3>3. Relier le dessin (poids)</h3><p>Mode Objet, dessin actif → <b>Parenter</b> → le squelette → <b>poids automatiques</b>. Chaque os devient un <b>groupe de sommets</b>. Corrigez au pinceau en <b>Peinture de poids</b> (rouge = 1, bleu = 0), avec <b>Normaliser tout</b>, <b>Lisser</b>, <b>Miroir</b>. Verrouillez les calques à protéger. Pour une partie rigide (bouche, accessoire) : <b>Parenter à l'os actif</b>. Pour un personnage en <b>pièces détachées</b> (SVG découpé, un groupe par membre) : <b>Par calque</b> — chaque calque suit à 100 % l'os du même nom (bras.G, avant_bras.G…), sinon l'os le plus proche.</p>
  <h3>4. Visage : paupières, sourcils, bouche, langue</h3><p><b>Paupières</b> : un calque de peau masqué par le blanc de l'œil, déplacé par un os limité (Limiter la position) et piloté par un curseur de clignement. <b>Sourcils</b> : un <b>Treillis</b> dont les points suivent les os de sourcil. <b>Bouche</b> : plusieurs dessins (A à H, X) dans le même calque, choisis par le modificateur <b>Décalage temporel</b> en mode « image fixe », lui-même piloté par l'échelle d'un os (onglet <b>Pilotes</b>). La <b>langue</b> et les <b>dents</b> sont des calques masqués par l'intérieur de la bouche.</p>
  <h3>5. Tête qui tourne (fausse 3D)</h3><p>Un contrôleur de visage limité dans un cercle (<b>Limiter la distance</b>) commande quatre <b>contraintes Action</b> : tête à droite, à gauche, en haut, en bas. Chaque action décale les éléments (parallaxe) et change leur <b>profondeur Z</b> : l'oreille passe derrière la tête, la mèche devant.</p>
  <h3>6. Bras et jambes : IK et os souples</h3><p>Sur l'avant-bras : <b>⋮ → Créer une chaîne IK</b> (cible + pôle). Le pôle choisit le sens du coude ; <b>Limites pour l'IK</b> dans l'onglet Os. Pour des membres en caoutchouc : os <b>souple</b> (segments &gt; 1, poignées absolues) + <b>Étirer vers</b> la poignée du pied ou de la main. Cheveux et boucles d'oreilles : contrainte <b>Ressort</b>.</p>
  <h3>7. Animer</h3><p>Mode <b>Pose</b> : touchez un os ou une forme de contrôle et glissez. <b>◆</b> (ou I) enregistre une clé ; <b>Clé auto</b> enregistre à chaque geste. Appui long sur une clé de la timeline : interpolation constante / linéaire / Bézier, copier, supprimer. <b>Bibliothèque de poses</b> pour les expressions, <b>Coller en miroir</b> pour l'autre côté. <b>Synchro labiale</b> : bouton bouche sous la vue. Enfin ⋮ → <b>Créer le film</b>.</p>
  <h2>Dépannage</h2><ul>
  <li><b>Le dessin ne bouge pas</b> : vérifiez le modificateur Armature (onglet Modificateurs) et que le groupe porte exactement le nom de l'os.</li>
  <li><b>Des points restent en arrière</b> : leurs poids sont trop faibles → Peinture de poids, puis Normaliser tout.</li>
  <li><b>Le coude plie du mauvais côté</b> : déplacez le pôle ou cochez « Inverser le pli ».</li>
  <li><b>Une partie traverse l'autre</b> : réglez la profondeur Z (objet) ou liez-la à un os (Profondeur liée à un os).</li>
  <li><b>Le ressort s'agite</b> : lisez depuis le début ; augmentez l'amorti.</li></ul>
  <h2>Ce qui diffère de Blender</h2><ul>
  <li>Tout est en <b>2D</b> : la « profondeur » est un ordre d'affichage animable, pas un vrai espace 3D.</li>
  <li>La synchro labiale analyse l'<b>énergie et le timbre</b> de la voix (+ le texte) ; ce n'est pas la reconnaissance vocale de Rhubarb. Corrigez la liste avant de créer les clés.</li>
  <li>Les poids automatiques sont <b>approximatifs</b> (distance aux os) : prévoyez une retouche au pinceau.</li>
  <li>Pas d'éditeur NLA : les clés sont écrites dans l'action active ; les autres actions servent aux contraintes Action.</li></ul>`;
})(window.PA);
