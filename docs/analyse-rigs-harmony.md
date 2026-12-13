# Analyse de 4 rigs Toon Boom Harmony → modèles du rig automatique

Objet : comprendre comment des rigs 2D professionnels sont construits, pour en tirer les **modèles de référence** du rig automatique de Pixanim (`js/rig-auto.js`). Les dessins (`.tvg`) n'ont pas été repris : seule la structure (nœuds, liaisons, pivots) a été étudiée.

## 1. Fichiers étudiés

| Rig | Personnage | Version d'Harmony | Nœuds | PEG | Déformation (Curve / Offset) | Autres nœuds notables |
|---|---|---|---|---|---|---|
| MARTINA | oiseau | 21.0 | 489 | 59 | 93 / 37 | 7 KinematicOutput, 6 StaticConstraint, 6 TransformationSwitch |
| SODA | humain « chibi » | 25.0 | 2 108 | 76 | 800 / 210 | 31 DeformationComposite, 30 TransformationSwitch, 10 MasterController |
| Brayo | humain | 24.0 | 1 456 | 103 | 363 / 81 | 16 BendyBone, 12 MasterController |
| Ekisha | animal à fourrure | 22.0 | 2 314 | 142 | 316 / 78 | 12 MasterController |

Méthode : lecture du fichier `.xstage` (XML) ; chaque `<module>` est un nœud, chaque `<link out in>` une liaison ; reconstruction de la hiérarchie des PEG (nœuds de transformation) et relevé des pivots.

## 2. Ce que les 4 rigs ont en commun

**Hiérarchie** (identique sur les 4, aux noms près) :

```
MASTER / sol
└─ hanches (bassin)
   ├─ buste → cou → tête → visage
   │                       ├─ yeux : œil, pupille, reflet, paupières haute/basse, sourcil, cils
   │                       ├─ nez
   │                       ├─ bouche : lèvres, dents, langue, commissures, intérieur
   │                       └─ mâchoire, oreilles, mèches, joues
   ├─ bras (×2) : épaule → coude → poignet → main
   └─ jambes (×2) : hanche → genou → cheville → pied
```

- **Membres = chaînes de 3 points** (articulation haute, intermédiaire, extrémité). Harmony les déforme avec des chaînes Curve/Offset ; Brayo utilise des « Bendy Bones » (os souples).
- **Côtés** : NEAR/FAR (SODA) ou _01/_02 (Brayo, Ekisha). Pixanim utilise `.G` (gauche du personnage) et `.D`.
- **Contrôleurs maîtres** (MasterController) séparés de la déformation : vues de rotation (face, 3/4, profil, dos), clignement, tableau des bouches, changement de main.
- **Contrôles et déformation sont séparés** : on anime des contrôleurs, pas directement les dessins.

## 3. Proportions relevées (pivots, unités de champ Harmony)

| Point | Brayo | SODA |
|---|---|---|
| Sol | −8,17 | −9,24 |
| Bassin | −1,33 | −0,02 |
| Cou | 2,00 | 4,35 |
| Tête | 2,80 | 5,04 |
| Yeux | 4,45 | 5,96 à 6,00 |
| Sourcils | 5,53 | 6,67 |
| Bouche | 3,10 | 5,39 |
| Épaule | (0,59 ; 1,68) | (±0,7 ; 3,8) |
| Coude | (1,20 ; 0,22) | y 1,86 |
| Poignet | (1,46 ; −1,49) | y 0,30 |
| Hanche (jambe) | (0,36 ; −1,98) | (±0,5 ; −0,6) |
| Genou | (0,58 ; −4,59) | −4,06 |
| Cheville | (0,79 ; −7,22) | −5,8 |

MARTINA (oiseau) : aile en 2 segments (attache → pli → bout), patte en 3 points, bec, yeux avec paupières et cils.

Ces valeurs, ramenées entre 0 (haut de la tête) et 1 (sol), donnent les positions par défaut des points du modèle « Humain » ; SODA (grosse tête) et Brayo (proportions réalistes) encadrent les cas courants.

## 4. Traduction dans Pixanim

| Harmony | Pixanim (rig automatique) |
|---|---|
| MASTER / sol | os de contrôle `racine` (flèches) |
| PEG des hanches | contrôle `corps` (cercle) qui porte le bassin et le buste |
| chaîne Curve/Offset d'un membre | 2 os connectés + contrainte IK (cible `ik_main` / `ik_pied`, pôle `pole_coude` / `pole_genou`) |
| Bendy Bones | option « Membres souples » (os à 6 segments) |
| MasterController de clignement | contrôle `ctrl_cligne` + pilotes : `oeil sy = clamp(1 + var/K × 0,92 ; 0,08 ; 1)` |
| regard (pupilles) | contrôle `ctrl_yeux` (position limitée) + Copier la position sur les pupilles |
| tableau des bouches | os `bouche` relié à la synchro labiale (formes A–H, X) |
| mèches, oreilles, queue | os à ressort (dynamique) |
| NEAR / FAR, _01 / _02 | `.G` / `.D` ; modèles de profil : « côté proche » / « côté éloigné » |
| collections de nœuds | collections d'os : Contrôles, Corps, Visage (mécanique, masquée) |

## 5. Les 6 modèles de référence

| Modèle | Points | Parties à ajouter / enlever | Options |
|---|---|---|---|
| Humain (de face) | 26 avec le visage | visage, oreilles | IK, membres souples, oreilles à ressort |
| Tête parlante | 8 à 12 | épaules, oreilles | oreilles à ressort |
| Quadrupède (profil) | 27 | queue, oreille, œil | IK, ressorts, tourné vers la gauche |
| Oiseau (profil) | 20 | queue, œil | IK, ressort, tourné vers la gauche |
| Objet articulé | 2 à 12 | — | contrôle IK au bout, dynamique |
| Objet rigide | 2 | — | étirement (squash & stretch) |

## 6. Limites

- Pas de changement de vue (face / 3/4 / profil) ni de remplacement de dessins : c'est propre aux rigs Harmony à « drawing substitution ».
- Le placement automatique des points est une estimation : silhouette, noms des calques (en français ou en anglais), formes du visage. L'utilisateur vérifie et ajuste chaque point avant de terminer.
