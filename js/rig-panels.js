/* Pixanim – Rig 2D : panneau de propriétés (scène, objet, calques, matériaux, groupes, modificateurs, os, contraintes, squelette, pilotes, poses) */
'use strict';
(function (PA) {
  const { $, $$, esc, icon, toast, clamp, uid, openSheet, closeSheet } = PA;
  const RG = PA.RG, S = PA.Rig, D2R = Math.PI / 180;
  let B = [], pend = null, lastKey = '';
  /* ---------- petits constructeurs de champs (liés par index) ---------- */
  const bind = (get, set, o = {}) => { B.push({ get, set, o }); return B.length - 1; };
  const r2 = v => Math.round(v * 100) / 100;
  const num = (label, get, set, o = {}) => { const i = bind(get, set, o), v = get(); return `<label class="pf"><span>${label}</span><input type="number" data-b="${i}" value="${v == null || !Number.isFinite(+v) ? '' : r2(v)}" step="${o.step ?? 1}" ${o.min != null ? `min="${o.min}"` : ''} ${o.max != null ? `max="${o.max}"` : ''} placeholder="${o.ph || ''}"></label>`; };
  const rng = (label, get, set, o = {}) => { const i = bind(get, set, o), v = get(); const p = ((v - o.min) / (o.max - o.min) * 100) || 0; return `<label class="pf pr"><span>${label}</span><input type="range" data-b="${i}" min="${o.min}" max="${o.max}" step="${o.step ?? 0.01}" value="${v}" style="--p:${clamp(p, 0, 100)}%"><b>${r2(v)}${o.unit || ''}</b></label>`; };
  const chk = (label, get, set) => { const i = bind(get, set); return `<label class="pc"><input type="checkbox" data-b="${i}" ${get() ? 'checked' : ''}><span>${label}</span></label>`; };
  const txt = (label, get, set) => { const i = bind(get, set); return `<label class="pf"><span>${label}</span><input type="text" data-b="${i}" value="${esc(get() ?? '')}"></label>`; };
  const col = (label, get, set) => { const i = bind(get, set); return `<label class="pf pcol"><span>${label}</span><button class="swatch" data-col="${i}" style="background:${esc(get())}"></button></label>`; };
  const sel = (label, get, set, opts) => { const i = bind(get, set), v = get(); return `<label class="pf"><span>${label}</span><select data-b="${i}">${opts.map(([k, n]) => `<option value="${esc(k ?? '')}" ${String(k ?? '') === String(v ?? '') ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`; };
  const btn = (label, fn, cls = '') => { const i = bind(() => 0, fn); return `<button class="pbtn ${cls}" data-btn="${i}">${label}</button>`; };
  const ibtn = (ic, fn, title, cls = '') => { const i = bind(() => 0, fn); return `<button class="pib ${cls}" data-btn="${i}" title="${esc(title)}" aria-label="${esc(title)}">${icon(ic)}</button>`; };
  const sec = (title, body, extra = '') => `<section class="psec"><h4>${title}${extra}</h4>${body}</section>`;
  const row = (...a) => `<div class="prow">${a.join('')}</div>`;
  const note = t => `<p class="pnote">${t}</p>`;

  const TABS = [['scene', 'Scène', 'film'], ['object', 'Objet', 'move'], ['layers', 'Calques', 'layers'], ['mats', 'Matériaux', 'palette'], ['groups', 'Groupes', 'weight'], ['mods', 'Modificateurs', 'modifier'],
    ['bone', 'Os', 'bone'], ['cons', 'Contraintes', 'link'], ['arm', 'Squelette', 'rig'], ['drivers', 'Pilotes', 'sliders'], ['poses', 'Poses', 'kf']];
  const tabOk = (k, o) => ({ layers: o && o.kind === 'gp', mats: o && o.kind === 'gp', groups: o && o.kind !== 'arm', mods: o && o.kind !== 'arm', bone: o && o.kind === 'arm', cons: o && o.kind === 'arm', arm: o && o.kind === 'arm', poses: o && o.kind === 'arm', object: !!o }[k] ?? true);
  S.openSide = () => { $('#rig').classList.add('side-open'); S.panel(); };
  S.panel = () => {
    if (!S.P) return; const o = S.active();
    if (!tabOk(S.tab, o)) S.tab = o ? (o.kind === 'arm' ? (S.mode === 'pose' || S.mode === 'armedit' ? 'bone' : 'object') : o.kind === 'gp' && S.mode === 'draw' ? 'layers' : 'object') : 'scene';
    $('#rgTabs').innerHTML = TABS.filter(([k]) => tabOk(k, o)).map(([k, n, ic]) => `<button class="rtab ${S.tab === k ? 'on' : ''}" data-tab="${k}" title="${n}">${icon(ic)}<span>${n}</span></button>`).join('');
    B = []; let h = '';
    try { h = ({ scene, object, layers, mats, groups, mods, bone, cons, arm: armPanel, drivers, poses })[S.tab](o) || ''; } catch (e) { console.error(e); h = note('Erreur d\'affichage : ' + esc(e.message)); }
    const pnl = $('#rgPanel'), key = S.tab + '|' + (o ? o.id : '') + '|' + (S.tab === 'bone' || S.tab === 'cons' ? S.ab || '' : ''), st = key === lastKey ? pnl.scrollTop : 0; lastKey = key; pnl.innerHTML = h; pnl.scrollTop = st;
  };
  /* ---------- liaison des événements ---------- */
  function setup() {
    const pnl = $('#rgPanel');
    $('#rgTabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { S.tab = b.dataset.tab; S.panel(); } };
    pnl.addEventListener('focusin', () => { pend = S.snapshot(); });
    pnl.addEventListener('pointerdown', () => { pend = S.snapshot(); }, true);
    const val = el => el.type === 'checkbox' ? el.checked : el.type === 'number' || el.type === 'range' ? (el.value === '' ? null : +el.value) : el.value;
    pnl.addEventListener('input', e => { const el = e.target, k = el.dataset.b; if (k == null || el.type !== 'range') return; const b = B[k]; b.set(val(el)); const l = el.parentElement.querySelector('b'); if (l) l.textContent = r2(+el.value) + (b.o.unit || ''); el.style.setProperty('--p', clamp((el.value - el.min) / (el.max - el.min) * 100, 0, 100) + '%'); S.redraw(); });
    pnl.addEventListener('change', e => {
      const el = e.target, k = el.dataset.b; if (k == null) return; const b = B[k]; S.pushSnap(pend || S.snapshot()); pend = S.snapshot();
      const v = val(el); if (el.type === 'number' && v != null && !Number.isFinite(v)) return; b.set(v); S.save(); S.redraw(); S.drawTL(); if (!b.o.keep) S.panel();
    });
    pnl.addEventListener('click', e => {
      const bt = e.target.closest('[data-btn]'); if (bt) { B[bt.dataset.btn].set(); return; }
      const sw = e.target.closest('[data-col]'); if (sw) { const b = B[sw.dataset.col]; PA.ColorPicker.open(b.get(), null, c => { S.pushSnap(S.snapshot()); b.set(c); S.save(); S.redraw(); S.panel(); }); }
    });
  }
  /* exécute une modification avec historique */
  const act = (fn, o) => () => S.commit(fn, o);

  /* ======================= Scène ======================= */
  function scene() {
    const P = S.P;
    return sec('Scène', txt('Nom', () => P.name, v => { P.name = v.slice(0, 40) || P.name; $('#rgTitle').textContent = P.name; }) +
      row(num('Largeur', () => P.w, v => (P.w = clamp(v | 0, 64, 4096))), num('Hauteur', () => P.h, v => (P.h = clamp(v | 0, 64, 4096)))) +
      row(num('Images/s', () => P.fps, v => (P.fps = clamp(v | 0, 1, 60))), num('Début', () => P.start, v => (P.start = Math.max(-999, v | 0))), num('Fin', () => P.end, v => (P.end = Math.max(P.start, v | 0)))) +
      sel('Fond', () => P.bg.type === 'color' ? 'color' : P.bg.type === 'transparent' ? 'transparent' : 'paper:' + P.bg.paper, v => { P.bg = v === 'color' ? { type: 'color', color: P.bg.color || '#ffffff' } : v === 'transparent' ? { type: 'transparent' } : { type: 'paper', paper: v.slice(6) }; },
        [['color', 'Couleur unie'], ['transparent', 'Transparent'], ...Object.keys(PA.PAPERS || {}).map(k => ['paper:' + k, 'Papier : ' + (PA.PAPERS[k].name || k)])]) +
      (P.bg.type === 'color' ? col('Couleur du fond', () => P.bg.color, v => (P.bg.color = v)) : '')) +
      sec('Pelure d\'oignon', row(num('Avant', () => (P.onion || {}).before ?? 1, v => { P.onion = P.onion || { on: true }; P.onion.before = clamp(v | 0, 0, 5); }, { min: 0, max: 5 }), num('Après', () => (P.onion || {}).after ?? 1, v => { P.onion = P.onion || { on: true }; P.onion.after = clamp(v | 0, 0, 5); }, { min: 0, max: 5 })) + note('Activez-la avec le bouton oignon sous la vue.')) +
      sec('Image de référence', P.ref ? chk('Afficher', () => P.ref.on !== false, v => (P.ref.on = v)) + rng('Opacité', () => P.ref.op ?? 0.35, v => (P.ref.op = v), { min: 0, max: 1 }) + row(num('X', () => P.ref.x ?? 0, v => (P.ref.x = v)), num('Y', () => P.ref.y ?? 0, v => (P.ref.y = v)), num('Largeur', () => P.ref.w, v => { const k = v / P.ref.w; P.ref.w = v; P.ref.h *= k; })) + btn('Retirer', act(() => (P.ref = null))) : btn('Choisir une image…', () => S.pickRef())) +
      sec('Objets', `<div class="plist">${P.objs.map(x => `<button class="pli ${x.id === P.active ? 'on' : ''}" data-obj="${x.id}">${icon({ gp: 'brush', arm: 'bone', lat: 'grid', img: 'image' }[x.kind])}<span>${esc(x.name)}</span><small>${x.kind === 'gp' ? 'z ' + r2(x.z || 0) : ''}</small>${x.hide ? icon('eyeoff') : ''}</button>`).join('')}</div>` + note('Profondeur (z) : plus elle est grande, plus l\'objet passe devant.'));
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#rgPanel [data-obj]'); if (b) { S.P.active = b.dataset.obj; S.bsel.clear(); if (S.mode !== 'object') S.mode = 'object'; S.ui(); } });

  /* ======================= Objet ======================= */
  const KIND = { gp: 'Dessin', arm: 'Squelette', lat: 'Treillis', img: 'Image' };
  function object(o) {
    const P = S.P, t = o.t, others = P.objs.filter(x => x !== o);
    let h = sec(KIND[o.kind], txt('Nom', () => o.name, v => { const old = o.name; o.name = RG.uniqueName(v || old, others.map(x => x.name)); }) +
      row(num('X', () => t.x, v => (t.x = v)), num('Y', () => t.y, v => (t.y = v))) +
      row(num('Rotation°', () => (t.r || 0) / D2R, v => (t.r = v * D2R)), num('Échelle X', () => t.sx ?? 1, v => (t.sx = v), { step: 0.05 }), num('Échelle Y', () => t.sy ?? 1, v => (t.sy = v), { step: 0.05 })) +
      row(chk('Visible', () => !o.hide, v => (o.hide = !v)), o.kind !== 'lat' ? chk('Devant tout', () => !!o.front, v => (o.front = v)) : '') +
      (o.kind === 'gp' || o.kind === 'img' ? rng('Opacité', () => o.op ?? 1, v => (o.op = v), { min: 0, max: 1 }) : '') +
      (o.kind !== 'arm' && o.kind !== 'lat' ? num('Profondeur (z)', () => o.z || 0, v => (o.z = v), { step: 0.1 }) : ''));
    if (o.kind !== 'arm' && o.kind !== 'lat') {
      const arms = P.objs.filter(x => x.kind === 'arm'), zb = o.zb || {};
      h += sec('Profondeur liée à un os', note('L\'objet passe devant ou derrière selon la profondeur (Z) animée d\'un os — utile pour les oreilles, mèches, bras qui passent derrière la tête.') +
        sel('Squelette', () => zb.arm || '', v => { o.zb = v ? { arm: v, bone: null } : null; }, [['', '—'], ...arms.map(a => [a.id, a.name])]) +
        (zb.arm ? sel('Os', () => zb.bone || '', v => (o.zb.bone = v || null), [['', '—'], ...((S.byId(zb.arm) || { bones: [] }).bones.map(b => [b.id, b.name]))]) : ''));
    }
    const par = o.parent, po = par && S.byId(par.id);
    h += sec('Parent', po ? `<p class="pnote">Parent : <b>${esc(po.name)}</b>${par.bone ? ' · os <b>' + esc((S.bone(po, par.bone) || {}).name || '?') + '</b>' : ''}</p>` + btn('Détacher (garder la position)', act(() => clearParent(o, true))) : note('Aucun parent.') + btn('Parenter…', () => S.parentMenu()));
    if (o.kind === 'lat') h += sec('Grille', row(num('Largeur', () => o.w, v => (o.w = Math.max(10, v))), num('Hauteur', () => o.h, v => (o.h = Math.max(10, v)))) + row(num('Colonnes', () => o.u, v => resizeLat(o, clamp(v | 0, 2, 12), o.v)), num('Rangées', () => o.v, v => resizeLat(o, o.u, clamp(v | 0, 2, 12)))) + sel('Interpolation', () => o.interp, v => (o.interp = v), [['bspline', 'B-spline (douce)'], ['linear', 'Linéaire']]) + btn('Réinitialiser les points', act(() => (o.d = o.d.map(() => 0)))));
    if (o.kind === 'img') h += sec('Image', row(num('Largeur', () => o.w, v => { const k = v / o.w; o.w = v; o.px *= k; }), num('Hauteur', () => o.h, v => { const k = v / o.h; o.h = v; o.py *= k; })) + row(num('Pivot X', () => o.px, v => (o.px = v)), num('Pivot Y', () => o.py, v => (o.py = v))) + (o.mesh ? row(num('Maillage col.', () => o.mesh.c, v => setMesh(o, clamp(v | 0, 1, 24), o.mesh.r)), num('rangées', () => o.mesh.r, v => setMesh(o, o.mesh.c, clamp(v | 0, 1, 24)))) + btn('Retirer le maillage', act(() => (o.mesh = null))) : btn('Maillage déformable…', () => S.meshSheet(o))));
    if (o.kind === 'arm') h += sec('Affichage', chk('Noms des os', () => o.names, v => (o.names = v)) + chk('Devant les dessins', () => o.front !== false, v => (o.front = v)));
    h += sec('Animation', row(btn('◆ Clé position/rotation/échelle', () => { const m = S.mode; if (o.kind === 'arm' && m === 'pose') S.mode = 'object'; S.insertKey(); S.mode = m; }), btn('Supprimer la clé', () => S.deleteKey())));
    return h;
  }
  function resizeLat(o, u, v) { const old = o.d, ou = o.u, ov = o.v; o.d = new Array(u * v * 2).fill(0); for (let j = 0; j < Math.min(v, ov); j++) for (let i = 0; i < Math.min(u, ou); i++) { o.d[(j * u + i) * 2] = old[(j * ou + i) * 2]; o.d[(j * u + i) * 2 + 1] = old[(j * ou + i) * 2 + 1]; } o.u = u; o.v = v; o.wg = {}; toast('Grille modifiée : les poids du treillis sont remis à zéro'); }
  function setMesh(o, c, r) { o.mesh = { c, r }; o.wg = {}; }
  function clearParent(o, keep) {
    if (keep) { const EV = RG.evaluate(S.P, S.P.frame, { rest: S.restSet() }), W = RG.worldOf(o, EV), d = RG.M.dec(W); o.t.x = d.lx; o.t.y = d.ly; o.t.r = -d.r; o.t.sx = d.sx; o.t.sy = d.sy * Math.sign(RG.M.det(W) || 1); }
    o.parent = null;
  }
  S.clearParent = clearParent;

  /* ======================= Calques (dessin) ======================= */
  const BLENDS = [['source-over', 'Normal'], ['multiply', 'Produit'], ['screen', 'Écran'], ['overlay', 'Incrustation'], ['darken', 'Obscurcir'], ['lighten', 'Éclaircir'], ['color-dodge', 'Densité couleur −'], ['color-burn', 'Densité couleur +'], ['hard-light', 'Lumière crue'], ['soft-light', 'Lumière tamisée'], ['difference', 'Différence'], ['hue', 'Teinte'], ['saturation', 'Saturation'], ['color', 'Couleur'], ['luminosity', 'Luminosité']];
  function layers(o) {
    const L = o.layers[o.al];
    let h = sec('Calques', `<div class="plist">${o.layers.map((x, i) => i).reverse().map(i => { const x = o.layers[i]; return `<div class="pli ${i === o.al ? 'on' : ''}"><button class="pgrow" data-lay="${i}"><span>${esc(x.name)}</span>${x.mask && x.mask.ids.length ? '<small>masqué</small>' : ''}<small>${x.frames.length} dessin${x.frames.length > 1 ? 's' : ''}</small></button>${ibtn(x.hide ? 'eyeoff' : 'eye', act(() => (x.hide = !x.hide)), 'Visibilité')}${ibtn(x.lock ? 'lock' : 'unlock', act(() => (x.lock = !x.lock)), 'Verrou')}</div>`; }).join('')}</div>` +
      row(ibtn('plus', act(() => { o.layers.splice(o.al + 1, 0, RG.layer(RG.uniqueName('Calque', o.layers.map(x => x.name)))); o.al++; }), 'Nouveau calque'), ibtn('dup', act(() => { const c = JSON.parse(JSON.stringify(L)); c.id = uid(); c.name = RG.uniqueName(L.name, o.layers.map(x => x.name)); o.layers.splice(o.al + 1, 0, c); o.al++; }), 'Dupliquer'),
        ibtn('up', act(() => { if (o.al < o.layers.length - 1) { [o.layers[o.al], o.layers[o.al + 1]] = [o.layers[o.al + 1], o.layers[o.al]]; o.al++; } }), 'Monter'), ibtn('down', act(() => { if (o.al > 0) { [o.layers[o.al], o.layers[o.al - 1]] = [o.layers[o.al - 1], o.layers[o.al]]; o.al--; } }), 'Descendre'),
        ibtn('trash', act(() => { if (o.layers.length < 2) return toast('Un objet garde au moins un calque'); const id = o.layers[o.al].id; o.layers.splice(o.al, 1); for (const x of o.layers) if (x.mask) x.mask.ids = x.mask.ids.filter(k => k !== id); o.al = Math.max(0, o.al - 1); }), 'Supprimer', 'danger')));
    if (L) h += sec('Calque actif', txt('Nom', () => L.name, v => (L.name = v || L.name)) + rng('Opacité', () => L.op ?? 1, v => (L.op = v), { min: 0, max: 1 }) + sel('Fusion', () => L.blend || 'source-over', v => (L.blend = v), BLENDS) +
      `<div class="pf"><span>Masque (le calque n'apparaît que dans ces calques)</span><div class="pchips">${o.layers.filter(x => x !== L).map(x => { const on = L.mask && L.mask.ids.includes(x.id); return `<button class="pchip ${on ? 'on' : ''}" data-btn="${bind(() => 0, act(() => { L.mask = L.mask || { inv: false, ids: [] }; L.mask.ids = on ? L.mask.ids.filter(k => k !== x.id) : [...L.mask.ids, x.id]; if (!L.mask.ids.length) L.mask = null; }))}">${esc(x.name)}</button>`; }).join('') || '<small>—</small>'}</div></div>` +
      (L.mask ? chk('Inverser le masque', () => L.mask.inv, v => (L.mask.inv = v)) : '') +
      sec('Dessins (images clés) du calque', `<div class="pchips">${L.frames.map(fr => `<button class="pchip ${RG.frameAt(L, RG.timeFrame(S.P, o, S.P.frame, S.EV)) === fr ? 'on' : ''}" data-btn="${bind(() => 0, () => S.setFrame(fr.f))}">${fr.f}</button>`).join('')}</div>` + row(btn('◆ Dupliquer ici', () => S.newDrawing(true)), btn('◇ Vide ici', () => S.newDrawing(false))) + note('Comme dans Grease Pencil, chaque calque a ses propres dessins dans le temps ; un dessin reste affiché jusqu\'au suivant.')));
    return h;
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#rgPanel [data-lay]'); if (b) { const o = S.active(); o.al = +b.dataset.lay; S.panel(); S.renderTools(); S.drawTL(); } });

  /* ======================= Matériaux ======================= */
  function mats(o) {
    const m = o.mats[o.am];
    let h = sec('Matériaux', `<div class="plist">${o.mats.map((x, i) => `<button class="pli ${i === o.am ? 'on' : ''}" data-mat="${i}"><i class="msw" style="background:${x.so ? x.sc : 'transparent'};box-shadow:inset 0 0 0 7px ${x.fo ? x.fc : 'transparent'}"></i><span>${esc(x.name)}</span><small>${[x.so ? 'trait' : '', x.fo ? 'aplat' : ''].filter(Boolean).join(' + ')}</small></button>`).join('')}</div>` +
      row(ibtn('plus', act(() => { o.mats.push(RG.mat(RG.uniqueName('Matériau', o.mats.map(x => x.name)), m ? m.sc : '#1b1b1f', m ? m.fc : '#ffffff', true, false)); o.am = o.mats.length - 1; }), 'Nouveau'), ibtn('dup', act(() => { const c = { ...m, id: uid(), name: RG.uniqueName(m.name, o.mats.map(x => x.name)) }; o.mats.push(c); o.am = o.mats.length - 1; }), 'Dupliquer'),
        ibtn('trash', act(() => { if (o.mats.length < 2) return; const used = o.layers.some(L => L.frames.some(f => f.s.some(s => s.m === o.am))); if (used) return toast('Matériau utilisé par des traits'); o.mats.splice(o.am, 1); for (const L of o.layers) for (const f of L.frames) for (const s of f.s) if (s.m > o.am) s.m--; o.am = Math.max(0, o.am - 1); }), 'Supprimer', 'danger')));
    if (m) h += sec('Matériau actif', txt('Nom', () => m.name, v => (m.name = v || m.name)) + row(chk('Trait', () => m.so, v => (m.so = v)), chk('Aplat (remplissage)', () => m.fo, v => (m.fo = v))) +
      (m.so ? row(col('Couleur du trait', () => m.sc, v => (m.sc = v)), num('Opacité', () => m.sa ?? 1, v => (m.sa = clamp(v, 0, 1)), { step: 0.1 })) : '') + (m.fo ? row(col('Couleur de l\'aplat', () => m.fc, v => (m.fc = v)), num('Opacité', () => m.fa ?? 1, v => (m.fa = clamp(v, 0, 1)), { step: 0.1 })) : '') +
      (S.mode === 'edit' ? btn('Appliquer aux traits sélectionnés', act(() => { for (const [s] of S.selPoints(o)) s.m = o.am; })) : ''));
    return h;
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#rgPanel [data-mat]'); if (b) { const o = S.active(); o.am = +b.dataset.mat; S.panel(); S.renderTools(); } });

  /* ======================= Groupes de sommets ======================= */
  function groups(o) {
    const g = o.groups[o.ag], arm = S.armOf(o);
    let h = sec('Groupes de sommets', note('Un groupe porte le nom d\'un os : ses poids (0 à 1) disent quelle part du point suit cet os.') + `<div class="plist">${o.groups.map((n, i) => { const bone = arm && arm.bones.find(b => b.name === n); return `<button class="pli ${i === o.ag ? 'on' : ''}" data-grp="${i}">${icon(bone ? 'bone' : 'weight')}<span>${esc(n)}</span>${bone ? '' : '<small>sans os</small>'}</button>`; }).join('') || '<small class="pnote">Aucun groupe.</small>'}</div>` +
      row(ibtn('plus', async () => { const n = await PA.promptBox('Nom du groupe (nom d\'un os)', S.activeBone() ? S.activeBone().name : 'Groupe'); if (!n) return; S.commit(() => { if (!o.groups.includes(n)) o.groups.push(n); o.ag = o.groups.indexOf(n); }); }, 'Nouveau groupe'),
        ibtn('trash', act(() => { if (!g) return; for (const s of RG.pointSets(o)) delete s.wg[g]; o.groups.splice(o.ag, 1); o.ag = Math.max(0, o.ag - 1); }), 'Supprimer le groupe', 'danger'), ibtn('sparkle', () => S.autoWeightSheet(), 'Poids automatiques')));
    if (g && o.kind === 'gp' && S.mode === 'edit') h += sec('Points sélectionnés', row(btn('Assigner', act(() => assign(o, g, S.weightV ?? 1))), btn('Retirer', act(() => assign(o, g, 0)))) + rng('Poids', () => S.weightV ?? 1, v => (S.weightV = v), { min: 0, max: 1, keep: true }) + btn('Sélectionner les points du groupe', () => { S.psel.clear(); for (const [L, s] of S.editable(o)) { const w = s.wg && s.wg[g]; if (!w) continue; const m = new Set(); w.forEach((v, i) => v > 0 && m.add(i)); if (m.size) S.psel.set(s, m); } S.redraw(); }));
    if (g && o.kind === 'lat' && S.mode === 'edit') h += sec('Points sélectionnés', row(btn('Assigner', act(() => { const m = S.psel.get(o) || new Set(), a = o.wg[g] || (o.wg[g] = new Array(o.u * o.v).fill(0)); for (const i of m) a[i] = S.weightV ?? 1; })), btn('Retirer', act(() => { const m = S.psel.get(o) || new Set(), a = o.wg[g]; if (a) for (const i of m) a[i] = 0; }))) + rng('Poids', () => S.weightV ?? 1, v => (S.weightV = v), { min: 0, max: 1, keep: true }));
    if (g) h += sec('Opérations', `<div class="pgrid">${[['normAll', 'Normaliser tout'], ['normalize', 'Normaliser le groupe'], ['invert', 'Inverser'], ['smooth', 'Lisser'], ['clean', 'Nettoyer (< 0,01)'], ['mirror', 'Miroir depuis l\'autre côté']].map(([k, n]) => btn(n, () => S.weightOp(k))).join('')}</div>`);
    return h;
  }
  function assign(o, g, v) { for (const [s, m] of S.selPoints(o)) { const a = (s.wg || (s.wg = {}))[g] || (s.wg[g] = new Array(s.p.length >> 1).fill(0)); for (const i of m) a[i] = v; if (!a.some(x => x > 0)) delete s.wg[g]; } if (!o.groups.includes(g)) o.groups.push(g); }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#rgPanel [data-grp]'); if (b) { const o = S.active(); o.ag = +b.dataset.grp; const arm = S.armOf(o), bn = arm && arm.bones.find(x => x.name === o.groups[o.ag]); if (bn) S.ab = bn.id; S.panel(); S.renderTools(); S.redraw(); } });
  S.weightOp = k => {
    const o = S.active(), g = o.groups[o.ag], arm = S.armOf(o), deform = arm ? arm.bones.filter(b => b.deform !== false).map(b => b.name) : o.groups;
    const layerOk = L => !L.lock;
    S.commit(() => { if (k === 'mirror') { if (RG.flipName(g) === g) return toast('Le nom du groupe n\'a pas de côté (.G/.D, .L/.R…)'); RG.mirrorWeights(o, g); } else RG.weightOp(o, k, g, { deform, layerOk }); });
    toast('Opération appliquée');
  };
  S.weightOps = () => openSheet(`<h3>Poids</h3>${[['normAll', 'Normaliser tout', 'Chaque point : somme des poids des os = 1'], ['normalize', 'Normaliser le groupe', 'Le poids maximal du groupe devient 1'], ['invert', 'Inverser', '1 − poids'], ['smooth', 'Lisser', 'Adoucit les transitions le long des traits'], ['clean', 'Nettoyer', 'Supprime les poids inférieurs à 0,01'], ['mirror', 'Miroir', 'Copie les poids du groupe opposé (.G ↔ .D)']].map(([k, n, d]) => `<button class="mi" data-k="${k}">${icon('weight')}<span>${n}<br><small style="color:var(--mute);font-weight:400">${d}</small></span></button>`).join('')}`, s => (s.onclick = e => { const b = e.target.closest('[data-k]'); if (b) { closeSheet(); S.weightOp(b.dataset.k); } }));

  /* ======================= Modificateurs ======================= */
  const MODFOR = { gp: ['armature', 'lattice', 'mirror', 'time', 'noise', 'thick', 'opacity', 'tint'], lat: ['armature'], img: ['armature', 'lattice'] };
  function mods(o) {
    const P = S.P, arms = P.objs.filter(x => x.kind === 'arm'), lats = P.objs.filter(x => x.kind === 'lat' && x !== o);
    let h = sec('Modificateurs', note('Ils s\'appliquent de haut en bas, comme la pile de Grease Pencil : Armature puis Treillis, puis effets.') + `<div class="pchips">${MODFOR[o.kind].map(k => `<button class="pchip" data-btn="${bind(() => 0, act(() => { const m = RG.mod(k); if (k === 'armature') m.obj = (S.armOf(o) || arms[0] || {}).id || null; if (k === 'lattice') m.obj = (lats[0] || {}).id || null; o.mods.push(m); }))}">+ ${RG.MODS[k]}</button>`).join('')}</div>`);
    o.mods.forEach((m, i) => {
      let b = row(chk('Actif', () => m.on !== false, v => (m.on = v)), ibtn('up', act(() => { if (i > 0) [o.mods[i - 1], o.mods[i]] = [o.mods[i], o.mods[i - 1]]; }), 'Monter'), ibtn('down', act(() => { if (i < o.mods.length - 1) [o.mods[i + 1], o.mods[i]] = [o.mods[i], o.mods[i + 1]]; }), 'Descendre'), ibtn('trash', act(() => o.mods.splice(i, 1)), 'Supprimer', 'danger'));
      if (m.type === 'armature') b += sel('Squelette', () => m.obj || '', v => (m.obj = v || null), [['', '—'], ...arms.map(a => [a.id, a.name])]) + chk('Groupes de sommets', () => m.grp !== false, v => (m.grp = v)) + chk('Enveloppes (points sans poids)', () => !!m.env, v => (m.env = v));
      if (m.type === 'lattice') b += sel('Treillis', () => m.obj || '', v => (m.obj = v || null), [['', '—'], ...lats.map(a => [a.id, a.name])]) + rng('Force', () => m.k ?? 1, v => (m.k = v), { min: 0, max: 1 }) + sel('Groupe (limite)', () => m.grp || '', v => (m.grp = v), [['', 'Tous les points'], ...o.groups.map(g => [g, g])]);
      if (m.type === 'mirror') b += row(chk('Axe X', () => m.x, v => (m.x = v)), chk('Axe Y', () => m.y, v => (m.y = v))) + note('Les poids sont copiés vers le groupe opposé (.G ↔ .D).');
      if (m.type === 'time') b += sel('Mode', () => m.mode, v => (m.mode = v), [['fixed', 'Image fixe (choix du dessin)'], ['normal', 'Normal (décalage)'], ['reverse', 'Inversé'], ['ping', 'Aller-retour']]) + (m.mode === 'fixed' ? num('Dessin affiché (image)', () => m.frame, v => (m.frame = v | 0)) + note('Chaque dessin du calque est une « pose » (bouche A, B, C…). Pilotez ce nombre avec un os : onglet Pilotes.') : row(num('Décalage', () => m.off || 0, v => (m.off = v | 0)), num('Début', () => m.fs, v => (m.fs = v | 0)), num('Fin', () => m.fe, v => (m.fe = v | 0))) + chk('Boucle', () => m.loop !== false, v => (m.loop = v)));
      if (m.type === 'noise') b += row(num('Amplitude', () => m.amt, v => (m.amt = v), { step: 0.5 }), num('Échelle', () => m.sc, v => (m.sc = v), { step: 0.05 }), num('Pas (images)', () => m.step, v => (m.step = Math.max(1, v | 0))), num('Graine', () => m.seed, v => (m.seed = v | 0)));
      if (m.type === 'thick') b += num('Facteur', () => m.k, v => (m.k = v), { step: 0.1 });
      if (m.type === 'opacity') b += rng('Facteur', () => m.k, v => (m.k = v), { min: 0, max: 1 });
      if (m.type === 'tint') b += col('Couleur', () => m.color, v => (m.color = v)) + rng('Force', () => m.k, v => (m.k = v), { min: 0, max: 1 });
      h += sec(`${icon('modifier')} ${RG.MODS[m.type]}`, b);
    });
    return h;
  }

  /* ======================= Os ======================= */
  function bone(arm) {
    const b = S.activeBone(); if (!b || !arm.bones.includes(b)) return sec('Os', note(S.mode === 'pose' || S.mode === 'armedit' ? 'Touchez un os dans la vue.' : 'Passez en mode Pose ou Édition du squelette, puis touchez un os.') + boneList(arm));
    const p = arm.pose[b.id] || RG.rest0(), others = arm.bones.filter(x => x !== b), isPose = S.mode === 'pose';
    const setP = (ch, f = v => v) => v => { const q = arm.pose[b.id] || (arm.pose[b.id] = RG.rest0()); q[ch] = f(v); S.autoKey(arm, [b.id]); };
    let h = sec(`${icon('bone')} ${esc(b.name)}`, txt('Nom', () => b.name, v => renameBone(arm, b, v)) +
      sel('Parent', () => b.parent || '', v => { b.parent = v || null; if (!v) b.conn = false; }, [['', '— aucun —'], ...others.filter(x => !isDesc(arm, x, b)).map(x => [x.id, x.name])]) +
      row(chk('Connecté', () => b.conn, v => { b.conn = v; const pb = S.bone(arm, b.parent); if (v && pb) b.head = pb.tail.slice(); }), chk('Hériter rotation', () => b.inhR !== false, v => (b.inhR = v)), chk('Déforme', () => b.deform !== false, v => (b.deform = v))) +
      row(chk('Masqué', () => !!b.hide, v => (b.hide = v)), sel('Collection', () => b.coll || '', v => (b.coll = v || null), [['', '—'], ...(arm.colls || []).map(c => [c.id, c.name])])));
    h += sec(isPose ? 'Pose (transformations animables)' : 'Pose', row(num('Pos. X', () => p.lx, setP('lx')), num('Pos. Y', () => p.ly, setP('ly'))) + row(num('Rotation°', () => p.r / D2R, setP('r', v => v * D2R)), num('Éch. X', () => p.sx, setP('sx'), { step: 0.05 }), num('Éch. Y', () => p.sy, setP('sy'), { step: 0.05 })) +
      num('Profondeur Z (passer devant/derrière)', () => p.lz || 0, setP('lz'), { step: 0.1 }) + row(btn('◆ Clé', () => { S.bsel.add(b.id); S.insertKey(); }), btn('Repos', act(() => (arm.pose[b.id] = RG.rest0())))) +
      (b.conn ? note('Os connecté : sa position suit le parent (seules rotation et échelle comptent).') : ''));
    h += sec('Repos (édition)', row(num('Tête X', () => b.head[0], v => setJoint(arm, b, 'head', 0, v)), num('Tête Y', () => b.head[1], v => setJoint(arm, b, 'head', 1, v))) + row(num('Queue X', () => b.tail[0], v => setJoint(arm, b, 'tail', 0, v)), num('Queue Y', () => b.tail[1], v => setJoint(arm, b, 'tail', 1, v))) + note('Longueur : ' + r2(Math.hypot(b.tail[0] - b.head[0], b.tail[1] - b.head[1]))));
    h += sec('Os souple (B-bone)', num('Segments', () => b.segs || 1, v => (b.segs = clamp(v | 0, 1, 32)), { min: 1, max: 32 }) + ((b.segs || 1) > 1 ? row(num('Douceur entrée', () => b.ein ?? 1, v => (b.ein = v), { step: 0.1 }), num('Douceur sortie', () => b.eout ?? 1, v => (b.eout = v), { step: 0.1 })) +
      sel('Poignée de début', () => b.hs.type, v => (b.hs.type = v), [['auto', 'Automatique'], ['abs', 'Absolue (os)'], ['none', 'Aucune']]) + (b.hs.type === 'abs' ? sel('Os de la poignée de début', () => b.hs.bone || '', v => (b.hs.bone = v || null), [['', '—'], ...others.map(x => [x.id, x.name])]) : '') +
      sel('Poignée de fin', () => b.he.type, v => (b.he.type = v), [['auto', 'Automatique'], ['abs', 'Absolue (os)'], ['none', 'Aucune']]) + (b.he.type === 'abs' ? sel('Os de la poignée de fin', () => b.he.bone || '', v => (b.he.bone = v || null), [['', '—'], ...others.map(x => [x.id, x.name])]) : '') + note('Méthode des bras/jambes souples : poignées absolues pilotées par deux os de contrôle, plus « Étirer vers ».') : note('Augmentez les segments pour courber l\'os (bras et jambes en caoutchouc).')));
    h += sec('Forme de contrôle', sel('Forme', () => b.shape || '', v => (b.shape = v || null), [['', '— os normal —'], ...Object.entries(RG.SHAPES).map(([k, [n]]) => [k, n])]) + (b.shape ? row(num('Taille', () => b.shs || 1, v => (b.shs = v), { step: 0.1 }), num('Rotation°', () => b.shr || 0, v => (b.shr = v))) : '') +
      `<div class="pf"><span>Couleur</span><div class="pchips">${RG.BCOL.map((c, i) => `<button class="pchip csw ${(b.color || 0) === i ? 'on' : ''}" style="background:${c || '#8a8a94'}" data-btn="${bind(() => 0, act(() => (b.color = i)))}"></button>`).join('')}</div></div>`);
    h += sec('Limites pour l\'IK', row(num('Min°', () => b.ikMin, v => (b.ikMin = v), { ph: 'libre' }), num('Max°', () => b.ikMax, v => (b.ikMax = v), { ph: 'libre' })) + num('Enveloppe (rayon)', () => b.env || 0, v => (b.env = Math.max(0, v)), { ph: 'auto' }));
    return h + boneList(arm);
  }
  const isDesc = (arm, x, b) => { let c = x; while (c) { if (c === b) return true; c = c.parent && S.bone(arm, c.parent); } return false; };
  function setJoint(arm, b, k, i, v) { b[k][i] = v; if (k === 'tail') for (const c of arm.bones) if (c.parent === b.id && c.conn) c.head = b.tail.slice(); if (k === 'head' && b.conn) { const pb = S.bone(arm, b.parent); if (pb) pb.tail = b.head.slice(); } }
  function renameBone(arm, b, v) {
    v = (v || '').trim(); if (!v || v === b.name) return; v = RG.uniqueName(v, arm.bones.filter(x => x !== b).map(x => x.name)); const old = b.name; b.name = v;
    // les groupes de sommets portent le nom de l'os : on les renomme aussi
    for (const o of S.P.objs) if (o.groups && o.groups.includes(old) && (S.armOf(o) === arm)) { o.groups[o.groups.indexOf(old)] = v; for (const s of RG.pointSets(o)) { const wg = s.wg; if (wg[old]) { wg[v] = wg[old]; delete wg[old]; } } for (const m of o.mods) if (m.grp === old) m.grp = v; }
  }
  function boneList(arm) {
    const kids = id => arm.bones.filter(b => (b.parent || null) === id), out = [];
    const walk = (b, d) => { out.push([b, d]); kids(b.id).forEach(c => walk(c, d + 1)); };
    kids(null).forEach(b => walk(b, 0)); arm.bones.filter(b => b.parent && !S.bone(arm, b.parent)).forEach(b => walk(b, 0));
    return sec('Hiérarchie', `<div class="plist tree">${out.map(([b, d]) => `<button class="pli ${S.ab === b.id ? 'on' : ''} ${S.bsel.has(b.id) ? 'sel' : ''}" data-bone="${b.id}" style="padding-left:${8 + d * 12}px">${icon(b.shape ? 'target' : 'bone')}<span>${esc(b.name)}</span>${b.cons.length ? `<small>${b.cons.length} ⛓</small>` : ''}${b.hide || S.collHidden(arm, b) ? icon('eyeoff') : ''}</button>`).join('')}</div>`);
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#rgPanel [data-bone]'); if (b) { const arm = S.active(); S.ab = b.dataset.bone; arm.ab = S.ab; if (!(S.opt.multi)) S.bsel = new Set([S.ab]); else S.bsel.add(S.ab); S.panel(); S.redraw(); S.drawTL(); } });

  /* ======================= Contraintes ======================= */
  function cons(arm) {
    const b = S.activeBone(); if (!b || !arm.bones.includes(b)) return sec('Contraintes', note('Choisissez un os (mode Pose ou liste ci-dessous).') + boneList(arm));
    const bones = arm.bones.filter(x => x !== b), opts = [['', '—'], ...bones.map(x => [x.id, x.name])];
    let h = sec(`Contraintes de ${esc(b.name)}`, `<div class="pchips">${Object.entries(RG.CONS).map(([k, n]) => `<button class="pchip" data-btn="${bind(() => 0, act(() => addCon(arm, b, k)))}">+ ${n}</button>`).join('')}</div>` + note('Ordre d\'évaluation : de haut en bas, après le parent. L\'IK est résolue à la fin, puis la chaîne est recalculée.'));
    b.cons.forEach((c, i) => {
      let x = row(chk('Active', () => c.on !== false, v => (c.on = v)), ibtn('up', act(() => { if (i > 0) [b.cons[i - 1], b.cons[i]] = [b.cons[i], b.cons[i - 1]]; }), 'Monter'), ibtn('down', act(() => { if (i < b.cons.length - 1) [b.cons[i + 1], b.cons[i]] = [b.cons[i], b.cons[i + 1]]; }), 'Descendre'), ibtn('trash', act(() => b.cons.splice(i, 1)), 'Supprimer', 'danger'));
      const tgt = !['limitLoc', 'limitRot', 'limitScale'].includes(c.type);
      if (tgt) x += sel('Cible (os)', () => c.target || '', v => (c.target = v || null), opts);
      switch (c.type) {
        case 'copyLoc': x += row(chk('X', () => c.x !== false, v => (c.x = v)), chk('Y', () => c.y !== false, v => (c.y = v)), chk('Inv. X', () => c.ix, v => (c.ix = v)), chk('Inv. Y', () => c.iy, v => (c.iy = v))) + row(chk('Décalage', () => c.off, v => (c.off = v)), sel('Espace', () => c.space, v => (c.space = v), [['world', 'Monde'], ['local', 'Local']])) + (c.space !== 'local' ? rng('Tête ↔ queue', () => c.ht || 0, v => (c.ht = v), { min: 0, max: 1 }) : ''); break;
        case 'copyRot': x += row(sel('Mélange', () => c.mix, v => (c.mix = v), [['replace', 'Remplacer'], ['add', 'Ajouter']]), sel('Espace', () => c.space, v => (c.space = v), [['world', 'Monde'], ['local', 'Local']])) + chk('Inverser', () => c.inv, v => (c.inv = v)); break;
        case 'copyScale': x += row(chk('X', () => c.x !== false, v => (c.x = v)), chk('Y', () => c.y !== false, v => (c.y = v)), chk('Décalage (multiplier)', () => c.off, v => (c.off = v))) + sel('Espace', () => c.space, v => (c.space = v), [['world', 'Monde'], ['local', 'Local']]); break;
        case 'limitLoc': x += row(num('Min X', () => c.minX, v => (c.minX = v), { ph: '—' }), num('Max X', () => c.maxX, v => (c.maxX = v), { ph: '—' })) + row(num('Min Y', () => c.minY, v => (c.minY = v), { ph: '—' }), num('Max Y', () => c.maxY, v => (c.maxY = v), { ph: '—' })) + note('Bornes du déplacement local (vide = libre). Idéal pour les contrôleurs du visage.'); break;
        case 'limitRot': x += row(num('Min°', () => c.min, v => (c.min = v)), num('Max°', () => c.max, v => (c.max = v))); break;
        case 'limitScale': x += row(num('Min', () => c.min, v => (c.min = v), { step: 0.1 }), num('Max', () => c.max, v => (c.max = v), { step: 0.1 })); break;
        case 'limitDist': x += row(num('Distance', () => c.dist, v => (c.dist = Math.max(0, v)), { ph: 'auto' }), sel('Mode', () => c.mode, v => (c.mode = v), [['inside', 'À l\'intérieur'], ['outside', 'À l\'extérieur'], ['surface', 'Sur le cercle']])) + rng('Tête ↔ queue', () => c.ht || 0, v => (c.ht = v), { min: 0, max: 1 }); break;
        case 'track': x += sel('Axe', () => c.axis || 'Y', v => (c.axis = v), [['Y', 'Y (le long de l\'os)'], ['-Y', '−Y'], ['X', 'X'], ['-X', '−X']]) + rng('Tête ↔ queue', () => c.ht || 0, v => (c.ht = v), { min: 0, max: 1 }); break;
        case 'stretch': x += row(num('Longueur de repos', () => c.rest, v => (c.rest = Math.max(0, v)), { ph: 'auto' }), chk('Volume', () => c.vol !== false, v => (c.vol = v))) + rng('Tête ↔ queue', () => c.ht || 0, v => (c.ht = v), { min: 0, max: 1 }) + btn('Réinitialiser la longueur', act(() => (c.rest = 0))); break;
        case 'ik': x += row(num('Longueur de chaîne', () => c.len, v => (c.len = Math.max(0, v | 0)), { min: 0 }), num('Itérations', () => c.it || 30, v => (c.it = clamp(v | 0, 1, 200)))) + sel('Cible du pôle (coude/genou)', () => c.pole || '', v => (c.pole = v || null), opts) + row(chk('Inverser le pli', () => c.flip, v => (c.flip = v)), chk('Étirer', () => c.stretch, v => (c.stretch = v)), chk('Rotation de la cible', () => c.rot, v => (c.rot = v))) + note('0 = toute la chaîne jusqu\'à la racine. Le pôle choisit de quel côté plie l\'articulation.'); break;
        case 'action': x += sel('Action', () => c.act || '', v => (c.act = v || null), [['', '—'], ...S.P.actions.map(a => [a.id, a.name])]) + sel('Canal de la cible', () => c.ch, v => (c.ch = v), [['lx', 'Position X'], ['ly', 'Position Y'], ['r', 'Rotation (°)'], ['sx', 'Échelle X'], ['sy', 'Échelle Y']]) + row(num('Min', () => c.min, v => (c.min = v)), num('Max', () => c.max, v => (c.max = v))) + row(num('Image début', () => c.fs, v => (c.fs = v | 0)), num('Image fin', () => c.fe, v => (c.fe = v | 0))) + note('Quand la cible va de Min à Max, l\'os rejoue l\'action de l\'image début à l\'image fin (tête qui tourne, expressions…).'); break;
        case 'childOf': x += note('L\'os suit la cible comme un enfant, sans changer la hiérarchie.'); break;
        case 'spring': x += row(num('Raideur', () => c.k, v => (c.k = clamp(v, 0.01, 1)), { step: 0.05 }), num('Amorti', () => c.d, v => (c.d = clamp(v, 0, 0.99)), { step: 0.05 }), num('Gravité', () => c.g || 0, v => (c.g = v), { step: 0.5 })) + note('Simulation image par image : lisez depuis le début pour un résultat stable (cheveux, boucles d\'oreilles).'); break;
      }
      x += rng('Influence', () => c.inf ?? 1, v => (c.inf = v), { min: 0, max: 1 });
      h += sec(`${icon(c.type === 'ik' ? 'chain' : 'link')} ${RG.CONS[c.type]}`, x);
    });
    return h + boneList(arm);
  }
  function addCon(arm, b, k) {
    const c = RG.con(k);
    if (k === 'ik') { const t = arm.bones.find(x => x !== b && !x.parent && x.shape) || null; c.target = t ? t.id : null; }
    if (k === 'limitRot') { c.min = -45; c.max = 45; }
    b.cons.push(c);
  }

  /* ======================= Squelette (collections, aide) ======================= */
  function armPanel(arm) {
    let h = sec('Collections d\'os', `<div class="plist">${(arm.colls || []).map((c, i) => `<div class="pli"><span class="pgrow">${esc(c.name)} <small>${arm.bones.filter(b => b.coll === c.id).length} os</small></span>${ibtn(c.vis === false ? 'eyeoff' : 'eye', act(() => (c.vis = c.vis === false)), 'Visibilité')}${ibtn('edit', async () => { const n = await PA.promptBox('Nom de la collection', c.name); if (n) S.commit(() => (c.name = n)); }, 'Renommer')}${ibtn('trash', act(() => { arm.colls.splice(i, 1); for (const b of arm.bones) if (b.coll === c.id) b.coll = null; }), 'Supprimer', 'danger')}</div>`).join('')}</div>` +
      row(btn('+ Collection', act(() => arm.colls.push({ id: uid(), name: RG.uniqueName('Collection', arm.colls.map(c => c.name)), vis: true }))), S.bsel.size ? btn(`Assigner ${S.bsel.size} os à…`, () => assignColl(arm)) : '') + note('Rangez les os (Contrôles, Visage, Déformation) et masquez ceux qui gênent l\'animation.'));
    h += sec('Statistiques', note(`${arm.bones.length} os · ${arm.bones.filter(b => b.deform !== false).length} déformants · ${arm.bones.reduce((s, b) => s + b.cons.length, 0)} contraintes · ${arm.bones.filter(b => (b.segs || 1) > 1).length} os souples`));
    h += sec('Méthode', note('1. Dessinez le personnage en calques (Dessin). 2. Créez le squelette (Édition du squelette). 3. Parentez le dessin au squelette avec poids automatiques. 4. Corrigez les poids (Peinture de poids). 5. Ajoutez contrôleurs, contraintes et IK. 6. Animez en mode Pose avec des clés.'));
    return h;
  }
  function assignColl(arm) { openSheet(`<h3>Collection</h3>${arm.colls.map(c => `<button class="mi" data-c="${c.id}">${icon('layers')}<span>${esc(c.name)}</span></button>`).join('')}`, s => (s.onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; closeSheet(); S.commit(() => { for (const id of S.bsel) { const x = S.bone(arm, id); if (x) x.coll = b.dataset.c; } }); })); }

  /* ======================= Pilotes ======================= */
  function drivers() {
    const P = S.P, arms = P.objs.filter(x => x.kind === 'arm');
    let h = sec('Pilotes', note('Un pilote calcule une valeur (os, objet, modificateur, calque) à partir d\'autres os : un curseur peut ainsi commander paupières, bouche ou expressions.') + row(btn('+ Pilote', act(() => P.drivers.push(newDriver()))), S.activeBone() ? btn('+ depuis l\'os actif', act(() => { const d = newDriver(); d.vars[0].bone = S.ab; d.vars[0].arm = S.armOf(S.active()).id; P.drivers.push(d); })) : ''));
    (P.drivers || []).forEach((d, i) => {
      const t = d.t, tarm = t.t === 'bone' ? S.byId(t.arm) : null, tobj = t.obj ? S.byId(t.obj) : null;
      let x = row(chk('Actif', () => d.on !== false, v => (d.on = v)), ibtn('trash', act(() => P.drivers.splice(i, 1)), 'Supprimer', 'danger')) + txt('Nom', () => d.name || '', v => (d.name = v));
      x += sel('Propriété pilotée', () => t.t, v => { d.t = v === 'bone' ? { t: 'bone', arm: (arms[0] || {}).id, bone: null, ch: 'r' } : v === 'obj' ? { t: 'obj', obj: (P.objs[0] || {}).id, ch: 'x' } : v === 'mod' ? { t: 'mod', obj: null, mod: null, prop: 'frame' } : { t: 'layer', obj: null, layer: null, prop: 'op' }; }, [['bone', 'Os'], ['obj', 'Objet'], ['mod', 'Modificateur'], ['layer', 'Calque']]);
      if (t.t === 'bone') x += row(sel('Squelette', () => t.arm || '', v => (t.arm = v), arms.map(a => [a.id, a.name])), sel('Os', () => t.bone || '', v => (t.bone = v || null), [['', '—'], ...((tarm || { bones: [] }).bones.map(b => [b.id, b.name]))])) + sel('Canal', () => t.ch, v => (t.ch = v), [['lx', 'Position X'], ['ly', 'Position Y'], ['lz', 'Profondeur Z'], ['r', 'Rotation (°)'], ['sx', 'Échelle X'], ['sy', 'Échelle Y']]);
      else if (t.t === 'obj') x += row(sel('Objet', () => t.obj || '', v => (t.obj = v), P.objs.map(o => [o.id, o.name])), sel('Canal', () => t.ch, v => (t.ch = v), [['x', 'X'], ['y', 'Y'], ['r', 'Rotation (rad)'], ['sx', 'Échelle X'], ['sy', 'Échelle Y']]));
      else if (t.t === 'mod') x += row(sel('Objet', () => t.obj || '', v => { t.obj = v; t.mod = null; }, [['', '—'], ...P.objs.filter(o => o.mods && o.mods.length).map(o => [o.id, o.name])]), sel('Modificateur', () => t.mod || '', v => (t.mod = v || null), [['', '—'], ...((tobj && tobj.mods) || []).map(m => [m.id, RG.MODS[m.type]])])) + sel('Propriété', () => t.prop, v => (t.prop = v), [['frame', 'Dessin affiché (Décalage temporel)'], ['off', 'Décalage'], ['k', 'Facteur'], ['amt', 'Amplitude (bruit)']]);
      else x += row(sel('Objet', () => t.obj || '', v => { t.obj = v; t.layer = null; }, [['', '—'], ...P.objs.filter(o => o.kind === 'gp').map(o => [o.id, o.name])]), sel('Calque', () => t.layer || '', v => (t.layer = v || null), [['', '—'], ...((tobj && tobj.layers) || []).map(L => [L.id, L.name])])) + sel('Propriété', () => t.prop, v => (t.prop = v), [['op', 'Opacité'], ['hide', 'Masqué (> 0,5)']]);
      x += sel('Type', () => d.type, v => (d.type = v), [['expr', 'Expression'], ['avg', 'Moyenne'], ['sum', 'Somme'], ['min', 'Minimum'], ['max', 'Maximum']]);
      if (d.type === 'expr') x += txt('Expression', () => d.expr, v => (d.expr = v)) + note('Ex. : <code>var*2</code>, <code>clamp(round(var),1,9)</code>, <code>-var/60</code>, <code>sin(frame/6)*10</code>. Fonctions : min max abs round floor ceil sqrt sin cos clamp lerp…');
      d.vars.forEach((v, j) => {
        const va = S.byId(v.arm);
        x += `<div class="pvar">` + row(txt('Variable', () => v.n, val => (v.n = (val || 'var').replace(/\W/g, '') || 'var')), ibtn('close', act(() => d.vars.splice(j, 1)), 'Retirer')) + row(sel('Squelette', () => v.arm || '', val => (v.arm = val), arms.map(a => [a.id, a.name])), sel('Os', () => v.bone || '', val => (v.bone = val || null), [['', '—'], ...((va || { bones: [] }).bones.map(b => [b.id, b.name]))]), sel('Canal', () => v.ch, val => (v.ch = val), [['lx', 'Pos. X'], ['ly', 'Pos. Y'], ['lz', 'Z'], ['r', 'Rot. °'], ['sx', 'Éch. X'], ['sy', 'Éch. Y'], ['frame', 'Image']])) + `</div>`;
      });
      x += btn('+ Variable', act(() => d.vars.push({ n: 'var' + (d.vars.length + 1), arm: (arms[0] || {}).id, bone: null, ch: 'ly' })));
      const EV = S.EV, r = EV ? RG.driverValue(P, EV, d) : NaN;
      x += `<p class="pnote">Valeur actuelle : <b style="color:${Number.isFinite(r) ? 'var(--ink)' : '#ff6b6b'}">${Number.isFinite(r) ? r2(t.t === 'bone' && t.ch === 'r' ? r / D2R : r) : 'erreur'}</b></p>`;
      h += sec(`${icon('sliders')} ${esc(d.name || 'Pilote ' + (i + 1))}`, x);
    });
    return h;
  }
  const newDriver = () => { const arm = S.P.objs.find(x => x.kind === 'arm'); return { id: uid(), on: true, name: 'Pilote', t: { t: 'bone', arm: arm && arm.id, bone: null, ch: 'r' }, type: 'expr', expr: 'var', vars: [{ n: 'var', arm: arm && arm.id, bone: null, ch: 'ly' }] }; };

  /* ======================= Bibliothèque de poses ======================= */
  function poses(arm) {
    const P = S.P, list = (P.poses || []).filter(p => p.arm === arm.id);
    let h = sec('Bibliothèque de poses', note('Enregistrez des poses (expressions, mains, bouches) et appliquez-les d\'un geste. Elles ne touchent que les os enregistrés.') +
      row(btn('+ Enregistrer la pose', async () => { const ids = S.bsel.size ? [...S.bsel] : Object.keys(arm.pose).filter(id => S.bone(arm, id)); if (!ids.length) return toast('Rien à enregistrer'); const n = await PA.promptBox('Nom de la pose', 'Pose ' + (list.length + 1)); if (!n) return; S.commit(() => { P.poses = P.poses || []; const bones = {}; for (const id of ids) { const q = { ...RG.rest0(), ...(arm.pose[id] || {}) }, d = {}; for (const ch of RG.CH) if (Math.abs(q[ch] - RG.rest0()[ch]) > 1e-6) d[ch] = q[ch]; bones[id] = d; } P.poses.push({ id: uid(), name: n, arm: arm.id, bones }); }); })));
    h += `<div class="plist">${list.map(p => `<div class="pli"><span class="pgrow">${esc(p.name)} <small>${Object.keys(p.bones).length} os</small></span>${btn('Appliquer', act(() => applyPose(arm, p, 1)), 'sm')}${btn('Miroir', act(() => applyPose(arm, p, 1, true)), 'sm')}${ibtn('trash', act(() => P.poses.splice(P.poses.indexOf(p), 1)), 'Supprimer', 'danger')}</div>`).join('') || '<small class="pnote">Aucune pose.</small>'}</div>`;
    h += sec('Coller la pose', row(btn('Coller', () => S.pastePose(false)), btn('Coller en miroir', () => S.pastePose(true))) + note('Copiez d\'abord avec « Copier » dans la barre du mode Pose.'));
    return h;
  }
  function applyPose(arm, p, k, mirror) {
    const ids = [];
    for (const id in p.bones) {
      const b = S.bone(arm, id); if (!b) continue; const tb = mirror ? arm.bones.find(x => x.name === RG.flipName(b.name)) || b : b;
      const q = arm.pose[tb.id] || (arm.pose[tb.id] = RG.rest0()), d = { ...RG.rest0(), ...p.bones[id] };
      if (mirror) { d.lx = -d.lx; d.r = -d.r; }
      for (const ch of RG.CH) q[ch] = q[ch] + (d[ch] - q[ch]) * k; // la pose fixe tous les canaux des os enregistrés
      ids.push(tb.id);
    }
    S.autoKey(arm, ids);
  }

  if (document.readyState !== 'loading') setTimeout(setup, 0); else document.addEventListener('DOMContentLoaded', setup);
})(window.PA);
