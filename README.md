# Pixanim – animation 2D image par image

Application web d'animation 2D « flipbook », pensée d'abord pour le téléphone. Elle fonctionne dans le navigateur, sans compte ni serveur : les projets sont enregistrés sur l'appareil.

## Lancer l'application

- **Sur un ordinateur** : ouvrir `index.html`, ou mieux, servir le dossier (`python3 -m http.server` puis http://localhost:8000).
- **En ligne (recommandé pour le téléphone)** : activer GitHub Pages sur ce dépôt (Settings → Pages → branche). Sur Android, menu du navigateur → « Ajouter à l'écran d'accueil » : l'application s'installe et marche hors connexion.

## Application Android (APK)

- **Installer** : copier `Pixanim.apk` sur le téléphone, l'ouvrir, autoriser l'installation depuis cette source (Android 7.0 minimum). L'application fonctionne entièrement hors connexion ; rien n'est envoyé sur Internet.
- **Fichiers** : films, GIF, PNG et sauvegardes sont rangés dans *Téléchargements › Pixanim* ; « Partager » ouvre le menu de partage d'Android (WhatsApp, etc.). Le bouton « Photo » ouvre l'appareil photo (Android 10 et plus ; sinon la galerie).
- **Autorisations** : micro (voix off, synchro labiale), demandé à la première utilisation ; stockage seulement sur Android 7 à 9.
- **Bouton retour** : ferme le panneau ou la fenêtre ouverte, puis revient à l'accueil.
- **Projets** : ils sont stockés dans l'application. Une désinstallation les efface : exportez une sauvegarde (.json) avant.
- **Construire** : `android/build.sh` (sans Gradle : aapt, javac, dx, zipalign, apksigner ; voir l'en-tête du script). La clé de signature n'est pas versionnée : conservez-la, elle est indispensable pour installer une mise à jour par-dessus la version existante.

## Fonctionnalités

| Domaine | Contenu |
|---|---|
| Accueil | Onglets Projets / Personnages / Films ; Projets réunit animations et montages (filtres Tout, Animations, Montages ; « + » : animation image par image, animation avec un personnage ou montage vidéo), recherche, menu par projet ou par personnage — bouton ⋮ sous chaque carte, appui long ou clic droit — (ouvrir, monter, renommer, dupliquer, sauvegarde .json, supprimer avec confirmation) ; renommer et supprimer aussi depuis l'éditeur ouvert (⋮ de l'éditeur image par image, ⋮ ou titre du rig, nom du montage), et « Retirer le rig automatique » en gardant le dessin ; onglet Découvrir (tutoriels, projet d'exemple) |
| Nouveau projet | Nom, arrière-plan (couleurs, papiers, ciels, transparent, image, photo), 15 formats (YouTube, Instagram, TikTok, Statut WhatsApp…) ou taille libre, 1 à 60 images/s avec démonstration de la balle |
| Outils | Pinceau (21 pinceaux), gomme (3 types), formes, lasso libre ou rectangulaire, pot de peinture (tolérance, tous les calques), texte (7 polices) |
| Traits vectoriels | Chaque trait de pinceau est gardé point par point (position, pression, vitesse, épaisseur), comme les traits de Grease Pencil et de l'atelier Personnages ; l'image reste une image ordinaire pour la lecture, l'export et la pelure d'oignon. La gomme dure coupe les traits, le lasso soulève des traits entiers ou des morceaux (ils restent des traits), le remplissage va dans le fond, sous les traits. Un ancien dessin en pixels devient le fond de l'image au premier nouveau trait. |
| Formes | Outil de la barre (touche U) : ligne, ellipse, rectangle, losange ; options : plein (intérieur de la couleur du trait), depuis le centre, proportions égales (cercle, carré, angles de 15° pour la ligne), pinceau du contour. Les formes sont des traits vectoriels : on les sculpte ensuite comme un trait à main levée. |
| Sculpture | Outil de la barre (touche S), brosses affichées sous la barre : les brosses de sculpture de Grease Pencil, comme dans l'atelier Personnages. Elles déplacent les points des traits : le trait est redessiné net avec son pinceau et garde son épaisseur, sans flou ; seule la partie touchée change (le reste du trait garde exactement ses pixels). Le fond en pixels (ancien dessin, remplissages) suit avec un moteur en pixels. **Saisir** (attrape et déplace), **Pousser**, **Lisser** (traits tremblés ou crénelés, le trait reste net), **Épaisseur** (épaissir / amincir), **Intensité** (plus opaque / estomper, sur tout le trait touché), **Aléatoire** (fait onduler), **Torsion** (garder le doigt appuyé), **Pincer** (resserrer / gonfler), **Cloner** (toucher la source, puis peindre ailleurs). Options : rayon mesuré à l'écran (zoomer pour un travail fin), force, inversion (+/−), atténuation douce, linéaire ou dure, pression du stylet, tous les calques, plusieurs images à la fois (±1, ±2, ±5 ou toutes, effet plus faible sur les images éloignées), symétrie avec la règle miroir. Un geste = une annulation, même sur plusieurs images et calques. |
| Squelette | Outil de la barre (touche K), dans l'animation image par image, sans SVG ni atelier à part : le procédé des tutoriels Blender / Grease Pencil (dessin en parties → os → poids → IK → objet tenu en main → poses → images intermédiaires) directement sur le dessin de l'image. **Os** : glisser pour tracer un os ; il part du bout de l'os le plus proche (bassin, tronc, puis bras, avant-bras, main…). **Ajuster** : déplacer les articulations sans toucher au dessin. **Pose** : tourner un os (ses enfants suivent), tirer le bout d'un membre (IK sur 2 os, épaule fixe, longueurs gardées), déplacer l'os racine ; les traits et le fond en pixels (remplissages, ancien dessin) suivent, avec des poids automatiques (un trait se plie en douceur près du coude). **Attacher** : un trait, ou un calque entier (« Calque entier »), suit un seul os en bloc, sans se déformer : objet tenu en main, tête rigide, bras devant le corps. **Image suiv.** : copie l'image avec son squelette pour la pose suivante. **Intervalles** : 1 à 6 images calculées entre la pose précédente et celle-ci (mouvement doux ou régulier), à retoucher ensuite. Options : IK oui/non, tous les calques visibles et non verrouillés (verrouillez le décor) ou le calque actif. Chaque image garde son squelette ; une image sans squelette reprend celui de l'image précédente. **Nouvelle image sans redessiner** : avec l'outil Squelette, « + » copie l'image (dessin et squelette) ; et poser sur une image vide y reprend d'abord le dessin de l'image précédente. **Transformer en personnage** reprend le squelette de l'image : ses os deviennent les articulations, les calques attachés gardent leur os, le rig est construit directement. Une pose = une annulation. |
| Réglages du trait | Taille, opacité, lissage (stabilisateur), pression du stylet ou simulée par la vitesse |
| Couleurs | Roue, classique, harmonies, valeurs (TSL, RVB, hexadécimal), nuanciers modifiables, couleurs récentes, pipette |
| Règles | Droite, cercle, rectangle, symétrie (miroir), verrouillage |
| Transformation | Déplacer, redimensionner, pivoter, miroirs, copier/coller, retirer un fond uni |
| Images | Ajouter, dupliquer, insérer, copier/coller, déplacer, supprimer, effacer le calque |
| Calques | Nombre illimité : visibilité, verrou, opacité, 10 modes de fusion, renommer, dupliquer, fusionner ; ordre de superposition : glisser la poignée d'un calque dans la liste (en haut = devant), ou ⋮ → Tout devant, Monter d'un cran, Descendre d'un cran, Tout derrière (annulable) |
| Aides | Pelure d'oignon (avant/après, couleurs, opacité), grille, visionneuse plein écran |
| Import | Image, photo, vidéo découpée en images sur un calque (rotoscopie) |
| Timeline | Piste vidéo (vignettes des images) + jusqu'à 4 pistes audio ; défilement à la tête de lecture avec écoute, zoom (boutons, pincement, Ctrl + molette), lecture synchronisée |
| Son | Import de fichiers audio ou du son d'une vidéo, enregistrement au micro pendant la lecture ; déplacer, raccourcir (poignées), couper à la tête de lecture, dupliquer, supprimer, volume 0–200 %, fondus d'entrée/sortie, couper une piste ; export de la bande son en WAV ; annuler/rétablir |
| Montage vidéo | Dans « Projets » (filtre Montages) : projets de montage multipiste (piste principale magnétique, incrustations, textes/autocollants, audio), formats 16:9, 9:16, 1:1, 4:5, 4:3, 3:4, 21:9 |
| Outils de montage | Diviser, rogner (poignées), réordonner, dupliquer, supprimer, vitesse 0,1×–10×, volume et fondus, figer une image, extraire le son, remplacer, changer de piste, miroir, rotation, remplir/ajuster, opacité, images clés (position, taille, rotation, opacité), annuler/rétablir |
| Recadrage | Cadre libre ou aux proportions (original, projet, 16:9, 9:16, 1:1, 4:5, 4:3, 3:4), poignées sur l'aperçu, grille des tiers, réinitialisation |
| Fond vert | Incrustation par couleur (vert, vert studio, bleu, bleu vif ou pipette sur l'image), tolérance, douceur des bords, anti-reflet ; calcul WebGL (repli processeur) |
| Lecture inversée | Vidéo (≤ 60 s) ou son lu à l'envers, avec le son inversé ; nouveau média « (inversé) », retour à l'original d'un geste ; le calcul prend environ 2 fois la durée du plan |
| Habillage | Textes stylés (polices, couleur, fond, contour, ombre, alignement), 47 autocollants, animations d'entrée/sortie (12), effets (8), filtres (12) avec intensité, réglages (luminosité, contraste, saturation, température, teinte, vignette, flou), 12 transitions, arrière-plan flou ou couleur |
| Son du montage | Musique, son d'une vidéo, voix off au micro, 8 effets sonores générés, sourdine par piste, formes d'onde |
| Export du montage | MP4 (ou WebM) 480p, 720p ou 1080p, 24 à 60 i/s, calculé en temps réel, rangé dans « Films » ; un film Pixanim peut être envoyé au montage |
| Animation → montage | « Monter cette animation » (menu ⋮ de l'éditeur ou d'une carte projet) : l'animation est enregistrée en vidéo avec son son, puis posée dans un nouveau montage (au format le plus proche) ou à la fin d'un montage existant. Dans le montage : Médias → « Mes animations Pixanim ». Le clip garde le lien : « Actualiser » le recalcule après modification de l'animation |
| Personnages | Onglet « Personnages » : on y **crée** les personnages ; on les **anime dans un projet**. « + » → Créer mon personnage pas à pas (conseillé), Garçon cartoon · 8 vues, Awa (exemple), Rig automatique (essai), SVG ou dessin vierge (atelier avancé). Personnage prêt : « Animer dans un projet » (nouvelle animation 16:9 ou 9:16, ou animation existante). « Tester la pose » bouge le squelette sans rien enregistrer |
| Assistant pas à pas | Pensé pour le téléphone, en 4 étapes à grands boutons. **1 Dessin** : image, photo, SVG ou exemple, à glisser pour le placer. **2 Articulations** : l'assistant demande chaque point l'un après l'autre (bassin, base du cou, haut de la tête, épaule, coude, poignet, bout de la main, hanche, genou, cheville, bout du pied), avec un mannequin qui montre où toucher et une loupe au-dessus du doigt ; « Passer » (points facultatifs), « Symétrie » (copie le côté gauche sur le droit), « Annuler » ; « Autre forme » (animal, objet) pour poser les points librement ; « + Os » pour une queue, des cheveux… **3 Pièces** : chaque pièce est reliée automatiquement (nom du calque, sinon partie parente ou la plus proche ; un dessin d'un seul morceau ou un membre d'un seul tenant se déforme en souplesse) ; touchez une pièce pour changer. **4 Tester** : glisser les ronds, « Remettre droit », « Terminer » → Animer dans un projet. La progression est gardée ; bouton retour d'Android = étape précédente. Lancé depuis une animation (« Créer un nouveau personnage »), le personnage y revient tout seul à la fin |
| Calque personnage | Dans une animation image par image : ⋮ → « Ajouter un personnage » ou Calques → « + Personnage ». Le personnage arrive sur son propre calque ; on le pose en glissant ses points (pivoter un membre, déplacer une main ou tout le corps) ; chaque pose crée une clé (losange jaune sous l'image) et les images entre deux clés sont calculées (doux ou régulier). Barre du personnage : Clé, Cadrer, Retourner, Taille, Visage/Corps, Bouche (A–H, X), Émotion, Plus (repos, copier/coller la pose, IK, points avancés, convertir en dessin). Film, export et montage incluent le personnage |
| Calques → personnage | Dans une animation : menu d'un calque → « Transformer en personnage », ou ⋮ (ou Calques → « + Personnage ») → « Transformer mes calques en personnage ». On coche les calques (le décor est décoché d'office) ; le dessin de l'image affichée devient un personnage, une pièce par calque, au même format que l'animation. L'assistant s'ouvre directement aux articulations ; des calques nommés tête, corps, bras gauche, jambe droite… se relient tout seuls, un calque unique se plie autour des os. À la fin, le personnage revient dans l'animation, sur la même image, exactement à la place du dessin ; les calques d'origine sont masqués (pas supprimés). « Retour » dans l'assistant ramène à l'animation sans rien changer. |
| Rig 2D (procédé) | Atelier avancé de l'onglet « Personnages » : même procédé que Grease Pencil — dessins vectoriels en calques → squelette → poids → contraintes → actions → film. 7 modes : Objet, Dessin, Sculpture, Édition, Édition du squelette, Pose, Peinture de poids |
| Rig : dessin | Crayon (pression), marqueur, ligne, rectangle, ellipse, losange, remplissage d'une zone fermée, gomme (points ou traits entiers) ; matériaux trait/aplat ; calques (opacité, fusion, masques) ; plusieurs dessins par calque ; import SVG ; images avec maillage déformable |
| Rig : sculpture et édition | Saisir, lisser, épaisseur, pousser, pincer, torsion ; sélection de points (cadre, liés, inverser), déplacer/pivoter/échelle, fermer, subdiviser, lisser, simplifier, séparer |
| Rig : squelette | Tracer des os, extruder, subdiviser, symétriser (.G/.D, .L/.R, gauche/droite), connecter, parenter, collections et couleurs, formes de contrôle, os souples (segments, poignées), chaîne IK automatique (cible + pôle) |
| Rig : attache et poids | Poids automatiques, enveloppes ou groupes vides, **par calque** (pièces détachées : chaque calque suit l'os du même nom, sinon le plus proche), parenté à un os ; peinture de poids (mélanger, ajouter, soustraire, flouter), normaliser, miroir, lisser, inverser ; calques verrouillables |
| Rig : contraintes | IK (longueur de chaîne, pôle, limites), IK auto, Étirer vers, Copier position/rotation/échelle/transformations, Limiter position/rotation/échelle/distance, Suivre, Action, Enfant de, Ressort |
| Rig : modificateurs | Armature, Treillis, Miroir, Décalage temporel (fixe, normal, inverse, aller-retour), Teinte, Épaisseur, Opacité, Bruit |
| Rig : animation | Clés par canal (constante, linéaire, Bézier), clé auto, actions, pilotes (os, objet, modificateur, calque), bibliothèque de poses, coller en miroir, pelure d'oignon, timeline (résumé, os, dessins, son, bouche), annuler/rétablir |
| Rig : visage | Paupières (masques + Limiter la position + curseur), sourcils (treillis), bouches A–H et X choisies par Décalage temporel piloté par un os, langue et dents masquées, tête qui tourne (Limiter la distance + 4 contraintes Action), cheveux et boucles d'oreilles à ressort |
| Synchro labiale | Voix importée ou enregistrée au micro ; formes de bouche estimées par l'énergie et le timbre du son, affinées par le texte en français ; table modifiable, puis création des clés |
| Rig automatique | Personnages → « + » → Rig automatique (essai) (ou ⋮ → Rig automatique) : 6 modèles de référence tirés de l'analyse de rigs professionnels — humain de face, tête parlante, quadrupède, oiseau, objet articulé (2 à 12 points), objet rigide ; parties à ajouter ou enlever (visage, oreilles, épaules, queue…) et options (IK, membres souples, ressorts, sens du profil). Les points de rig sont posés automatiquement sur le dessin (silhouette, noms des calques en français ou en anglais, yeux, sourcils et bouche reconnus) ; on touche le dessin pour placer le point actif, on glisse pour ajuster ; les points sont indépendants pendant le placement (aucune ligne entre eux, aucune symétrie automatique, « Miroir » copie un point sur son symétrique à la demande), mannequin de référence avec le point actif, « Garder ici », « Retirer », « Tout réinitialiser ». « Placement auto » ne ré-estime que les points non placés. Onglet « Pièces » : chaque calque relié à l'os de son choix. « Valider » ajuste les points non placés d'après ceux que vous avez placés, puis crée le squelette d'après vos points (contrôles racine, corps, cibles IK et pôles, regard, clignement piloté, bouche prête pour la synchro labiale), les poids et des animations prêtes (respiration, marche sur place, salut, saut, clignement, parole, oui/non, marche à 4 pattes, queue, battement d'ailes, picorer, ondulation, rebond…). Tout reste modifiable ; « Replacer les points » reconstruit le rig |
| Rig d'exemple | « Awa » : visage complet, cheveux, bras en IK avec pôles, jambes en os souples |
| Garçon cartoon · 8 vues | « + » → Garçon cartoon · 8 vues : 8 personnages (face, 3/4 face gauche et droite, profils gauche et droit, 3/4 dos gauche et droit, dos), assemblés à partir des PNG d'origine (pièces seulement placées et mises à l'échelle) et riggés (19 os : bassin, torse, tête, épaules, bras, avant-bras, mains, hanches, cuisses, jambes, pieds). Données dans `exemples/garcon-cartoon-8-vues.js` (chargé comme script, sans requête réseau) |
| Personnage en pièces détachées | `exemples/personnage-pieces-detachees.svg` : 13 pièces (tête, torse, bassin, bras, avant-bras, cuisses, jambes, pieds) déjà assemblées, un groupe par pièce nommé comme l'os à créer (bras.G, avant_bras.G…) ; à importer par ⋮ → Importer un SVG, ou directement depuis le Rig automatique (« Exemple : garçon en pièces détachées ») |
| Export du personnage | Le film se crée dans l'animation où le personnage est posé (MP4/WebM, GIF, PNG) ; dans l'animation, « Convertir en dessin » transforme le calque personnage en images |
| Icônes | Jeu d'icônes duotone homogène (trait 1,8 px + aplats légers), dessiné pour Pixanim |
| Export | MP4 (ou WebM selon le navigateur) avec son, GIF animé, séquence PNG en .zip, image PNG ; taille de sortie, répétitions, fond transparent, filigrane facultatif |
| Gestes | 2 doigts : zoom/rotation/déplacement ; tap 2 doigts : annuler ; tap 3 doigts : rétablir ; raccourcis clavier |

## À savoir

- Interface et identité visuelle originales : la logique d'usage s'inspire des applications de flipbook courantes, mais le nom, le logo, les icônes, les textes et les pinceaux sont propres à Pixanim.
- Polices sous licence SIL Open Font (voir `fonts/`).
- Le détourage automatique par intelligence artificielle n'est pas reproduit ; il est remplacé par « Retirer le fond uni ».
- Rig automatique : le placement des points est une estimation (silhouette, noms des calques, formes du visage) ; placez chaque point au bon endroit avant « Valider » (un avertissement liste les points non placés). Un SVG avec un groupe par partie du corps donne le meilleur résultat.
- Assistant pas à pas : un personnage debout, de face, bras un peu écartés donne le meilleur résultat ; les pièces sont reliées d'après leur nom ou leur position : vérifiez-les à l'étape 3. Une photo d'un dessin sur papier garde son fond (rectangle déformé avec le personnage).
- Squelette image par image : les poids sont automatiques (os le plus proche) ; un bras dessiné devant le corps sur le même calque entraîne un peu le corps : mettez-le sur son propre calque et attachez le calque. Un pli très serré (plus de 110° environ) peut abîmer un peu le fond en pixels au coude ; les traits restent nets. Les intervalles plient le dessin de la première pose : ils n'inventent pas de dessin caché.
- Module Rig : tout est calculé en 2D (la profondeur est un ordre d'affichage animable) ; la synchro labiale est une estimation à corriger, pas une reconnaissance vocale ; les poids automatiques demandent une retouche ; il n'y a pas d'éditeur NLA.
- Les projets restent dans le navigateur de l'appareil : utilisez « Exporter une sauvegarde » pour les conserver ou les transférer.

## Structure

```
index.html          écrans et icônes
css/app.css         thème sombre, accent rose corail
js/util.js          utilitaires, dialogues, téléchargements
js/store.js         stockage IndexedDB
js/brushes.js       moteur de pinceaux
js/color.js         sélecteur de couleurs
js/encoders.js      GIF, ZIP, vidéo
js/editor.js        canevas, saisie, outils, historique, lecture
js/tools.js         règles, texte, import image/vidéo, calques
js/timeline.js      timeline, moteur audio (mixage, fondus, WAV)
js/montage-engine.js montage : données, médias, rendu, son, export
js/montage.js       montage : écran, timeline multipiste, outils, panneaux
js/ui.js            barres et panneaux de l'éditeur
js/vector.js        traits vectoriels de l'image par image : rejeu exact, gomme, lasso, formes, enregistrement
js/skel.js          squelette image par image : os, pose (IK), poids automatiques, attache, image suivante, intervalles
js/sculpt.js        sculpture image par image : 9 brosses (points des traits + pixels du fond), plusieurs images, miroir
js/export.js        « Créer le film »
js/rig-core.js      rig : moteur (os, poids, treillis, contraintes, IK, actions, pilotes, rendu)
js/rig-io.js        rig : poids automatiques, remplissage, import SVG, synchro labiale
js/rig-char.js      rig : personnage d'exemple « Awa »
js/rig.js           rig : écran, vue, modes, timeline, lecture
js/rig-ops.js       rig : gestes (dessin, sculpture, édition, os, pose, poids) et actions
js/rig-panels.js    rig : panneaux de propriétés
js/rig-menus.js     rig : menus, synchro labiale, film, conversion, guide
js/rig-auto.js      rig automatique : modèles de référence, points de rig, placement, construction, animations prêtes
js/rig-guide.js     assistant pas à pas : dessin, articulations guidées (loupe), pièces, test
js/char-layer.js    calque personnage : import, points de pose, clés, interpolation, rendu
js/anim-link.js     animation → montage : rendu vidéo sans ouvrir l'éditeur, lien « Actualiser »
js/app.js           accueil, création de projet, Découvrir
android/            application Android : coquille native (WebView), icônes, script de construction
exemples/           fichiers d'exemple (personnage SVG en pièces détachées, garçon cartoon 8 vues)
docs/               analyses : rig de référence, rigs Toon Boom Harmony (base du rig automatique)
```
