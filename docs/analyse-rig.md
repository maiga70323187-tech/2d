# Analyse des tutoriels de rigging 2D – base du module « Rig » de Pixanim

## 1. Méthode

| Source | Traitement |
|---|---|
| 7 vidéos (Blender Grease Pencil, tête en 3 parties, os souples, rig complet, Adobe Animate/After Effects) | Décodage intégral image par image avec ffmpeg : **195 798 images décodées**. Conservation de **852 images-clés** (changement de plan + 1 image toutes les 15 s), puis examen de 14 planches-contacts (448 images). |
| 6 transcriptions horodatées (.txt) | Lecture intégrale, segment par segment (1 542 segments). |
| PDF « Transcriptions horodatées » (29 p.) | Contrôle automatique : contenu identique aux .txt (0 segment manquant). Les deux exemplaires sont le même fichier. |
| PDF « Guide pratique Grease Pencil rig 2D » (11 p.) | Lecture intégrale. |

Limite : 195 798 images ne peuvent pas être regardées une à une. Elles ont toutes été décodées et filtrées automatiquement ; l'examen visuel porte sur les images-clés. Les réglages chiffrés viennent des transcriptions.

## 2. Ce que montrent les sources

### Dessin (tête, partie 1)
- Image de référence en transparence, dessin au trait noir puis aplats (peau, cheveux, iris).
- Un objet par élément : tête, chignon, yeux, sourcils, nez, lèvres, oreilles, boucles d'oreilles. Calques « encrage », « remplissage », « cheveux », « iris ».
- Matériaux trait/remplissage, modificateur Miroir appliqué ensuite, sculpture (saisir, lisser, épaisseur).
- Masque de calque (cheveux limités à la tête), ordre de profondeur, « devant tout », duplication en miroir des éléments gauche/droite.

### Squelette (tête, partie 2)
- Un os par élément, noms `_left` / `_right`. Groupes de sommets nommés comme les os ; verrouillage des calques (œil / iris) pendant l'affectation.
- Modificateur Armature, « copier vers la sélection ».
- Sourcils : 2 os chacun + treillis (résolution ~10) déformé par le squelette.
- Tête : treillis 11 × 12, groupes tête/menton, poids 1 / 0,7 / 0,5. Os du menton parenté avec décalage.
- Os de contrôle à formes personnalisées (cercles, ovales, icône de visage) : sourcils, yeux, iris (enfants du contrôle des yeux), oreilles + boucles, visage, « tout ».
- 4 actions (gauche, droite, haut, bas ; images 1 à 24) avec parallaxe : oreilles rentrées et passées derrière, boucles masquées, chignon à l'opposé.
- Contrôle du visage : contrainte Limite de distance 0,5 autour d'un os de base. Contraintes Action sur chaque os : X local −0,5 → gauche, +0,5 → droite, Y +0,5 → haut, −0,5 → bas.

### Synchronisation labiale (tête, partie 3)
- 9 bouches (formes A à H + X de Rhubarb), un dessin par image 1 à 9.
- Modificateur Décalage temporel en image fixe, piloté par l'échelle X de l'os `mouth_control` (non déformant).
- 9 actions `mouth_a` … `mouth_x`. Rhubarb : son WAV → repères → table de correspondance → pistes NLA, puis retouches.

### Os souples (bendy bones)
- Import SVG : groupes → calques. Tronc 2 os + tête.
- Membre : poignée haute / os souple (10 segments, poignées absolues) / poignée basse (sans parent) / main.
- Étirer vers (Stretch To) sur la poignée basse ; poignées non déformantes.
- Parent avec groupes vides puis peinture de poids, calques verrouillés.
- Jambes : Copier la position (décalage, espace pose) + Suivi verrouillé (−Y). Collections et couleurs d'os, os racine.

### Rig complet en 10 minutes
- Export SVG par pièce, import, réassemblage, profondeur. Os « devant tout », tête = pivot.
- Bras parentés au haut du tronc, jambes au bas. Os de contrôle IK, IK sur l'os inférieur, longueur de chaîne 2.
- Poids automatiques puis retouche : rayon, force, poids ; rouge = 1, bleu = 0. Test en pose.

### Adobe Animate / After Effects
- Symboles par pièce, répartition sur calques, points d'ancrage (pivots), chaîne parent-enfant (cinématique directe), outil Os (IK) avec contraintes d'articulation.

### Guide pratique (PDF)
- 3 méthodes d'attache : groupes de sommets + Armature, enveloppes d'os, parenté calque/objet.
- Normaliser, Normaliser tout, Inverser, Lisser.
- Limite de position pour le clignement, IK auto, cible de pôle et angle de pôle, clavicule.
- Décalage temporel (fixe, normal, inverse, aller-retour, chaîne), pilotes pour le clignement, masques et inversion pour yeux et pupilles.
- Procédure en 7 étapes et tableau de dépannage.

## 3. Choix pour Pixanim

Le module reproduit **le même procédé** que Grease Pencil, en 2D dans le navigateur :
dessiner → séparer en objets/calques → squelette → attacher (groupes de sommets, enveloppes, parenté) → poids → contraintes / IK / actions / pilotes → animer → exporter.

Non reproduit à l'identique (et indiqué dans l'application) :
- la reconnaissance vocale de Rhubarb, remplacée par une analyse du son (énergie, spectre) et, si un texte est fourni, un découpage graphème → forme de bouche en français ;
- la 3D de Blender : la profondeur est un ordre de superposition animable ;
- les pistes NLA, remplacées par des clés écrites directement dans l'action.

## 4. Correspondance sources → Pixanim (état livré)

| Élément des sources | Dans Pixanim | État |
|---|---|---|
| Image de référence en transparence | Scène → Image de référence (afficher, opacité, position, largeur) | Fait |
| Objets séparés, calques encrage/remplissage, matériaux trait/aplat | Objets « Dessin », calques, matériaux | Fait |
| Masques de calque (iris dans l'œil, cheveux dans la tête) | Calques → Masques (et inversion) | Fait |
| Miroir, sculpture (saisir, lisser, épaisseur) | Modificateur Miroir ; mode Sculpture (6 outils) | Fait |
| Profondeur, « devant tout » | Profondeur Z animable, liée à un os ; option « Devant tout » par objet | Adapté (2D) |
| Os nommés `_left/_right`, `.L/.R`, symétrie | Symétriser, coller en miroir, miroir des poids (.G/.D aussi) | Fait |
| Groupes de sommets + modificateur Armature, calques verrouillés | Parenter → Squelette (automatique, enveloppes, groupes vides) ; Peinture de poids | Fait |
| Treillis pour sourcils et tête | Objet Treillis + modificateur, points suivant les os | Fait |
| Os de contrôle à formes personnalisées, couleurs, collections | Onglet Os (forme, couleur, collection, déforme) | Fait |
| Tête qui tourne : Limite de distance + 4 contraintes Action | Contraintes Limiter la distance et Action ; rig « Awa » | Fait |
| 9 bouches + Décalage temporel fixe piloté par l'échelle d'un os | Modificateur Décalage temporel + Pilotes ; rig « Awa » | Fait |
| Rhubarb (son → repères → clés) | Synchro labiale : analyse du son + texte français, table modifiable, clés | Adapté (pas de reconnaissance vocale) |
| Pistes NLA | Clés écrites dans l'action active | Non reproduit |
| Os souples (10 segments, poignées absolues) + Étirer vers | Os souple (segments, poignées) + contrainte Étirer vers | Fait |
| Copier la position + Suivi verrouillé | Copier position/rotation/échelle, Suivre | Fait |
| IK, longueur de chaîne 2, cible de pôle, IK auto | Contrainte IK, ⋮ → Créer une chaîne IK, outil IK auto | Fait |
| Limite de position pour le clignement | Limiter la position + curseur de clignement | Fait |
| Normaliser, Normaliser tout, Inverser, Lisser | Groupes → opérations sur les poids | Fait |
| Import SVG par pièces | + → Importer un SVG (groupes → calques) | Fait |
| Points d'ancrage et cinématique directe (Animate/After Effects) | Pivot des images, parenté objet/os, mode Pose | Fait |
| Ressort pour cheveux et boucles | Contrainte Ressort (simulée image par image) | Fait |
| Export du film | MP4/WebM avec son, GIF, PNG .zip, conversion image par image | Fait |

Contrôles effectués : parcours complet dans un navigateur automatisé (bureau 1280 × 860 et téléphone 390 × 844) — création du rig d'exemple, clignement, regard, IK, annuler, lecture, panneaux, dessin → squelette → poids → pose, sculpture, treillis, extruder / subdiviser / symétriser, synchro labiale, export GIF, conversion image par image ; non-régression de l'éditeur et du montage. Aucune erreur JavaScript.
