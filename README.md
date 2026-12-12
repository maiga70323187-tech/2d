# Pixanim – animation 2D image par image

Application web d'animation 2D « flipbook », pensée d'abord pour le téléphone. Elle fonctionne dans le navigateur, sans compte ni serveur : les projets sont enregistrés sur l'appareil.

## Lancer l'application

- **Sur un ordinateur** : ouvrir `index.html`, ou mieux, servir le dossier (`python3 -m http.server` puis http://localhost:8000).
- **En ligne (recommandé pour le téléphone)** : activer GitHub Pages sur ce dépôt (Settings → Pages → branche). Sur Android, menu du navigateur → « Ajouter à l'écran d'accueil » : l'application s'installe et marche hors connexion.

## Fonctionnalités

| Domaine | Contenu |
|---|---|
| Accueil | Onglets Projets / Films, recherche, menu par projet (renommer, dupliquer, sauvegarde .json, supprimer), onglet Découvrir (tutoriels, projet d'exemple) |
| Nouveau projet | Nom, arrière-plan (couleurs, papiers, ciels, transparent, image, photo), 15 formats (YouTube, Instagram, TikTok, Statut WhatsApp…) ou taille libre, 1 à 60 images/s avec démonstration de la balle |
| Outils | Pinceau (21 pinceaux), gomme (3 types), lasso libre ou rectangulaire, pot de peinture (tolérance, tous les calques), texte (7 polices) |
| Réglages du trait | Taille, opacité, lissage (stabilisateur), pression du stylet ou simulée par la vitesse |
| Couleurs | Roue, classique, harmonies, valeurs (TSL, RVB, hexadécimal), nuanciers modifiables, couleurs récentes, pipette |
| Règles | Droite, cercle, rectangle, symétrie (miroir), verrouillage |
| Transformation | Déplacer, redimensionner, pivoter, miroirs, copier/coller, retirer un fond uni |
| Images | Ajouter, dupliquer, insérer, copier/coller, déplacer, supprimer, effacer le calque |
| Calques | Jusqu'à 10 : visibilité, verrou, opacité, 10 modes de fusion, renommer, dupliquer, monter/descendre, fusionner |
| Aides | Pelure d'oignon (avant/après, couleurs, opacité), grille, visionneuse plein écran |
| Import | Image, photo, vidéo découpée en images sur un calque (rotoscopie) |
| Timeline | Piste vidéo (vignettes des images) + jusqu'à 4 pistes audio ; défilement à la tête de lecture avec écoute, zoom (boutons, pincement, Ctrl + molette), lecture synchronisée |
| Son | Import de fichiers audio ou du son d'une vidéo, enregistrement au micro pendant la lecture ; déplacer, raccourcir (poignées), couper à la tête de lecture, dupliquer, supprimer, volume 0–200 %, fondus d'entrée/sortie, couper une piste ; export de la bande son en WAV ; annuler/rétablir |
| Montage vidéo | Onglet « Montages » : projets de montage multipiste (piste principale magnétique, incrustations, textes/autocollants, audio), formats 16:9, 9:16, 1:1, 4:5, 4:3, 3:4, 21:9 |
| Outils de montage | Diviser, rogner (poignées), réordonner, dupliquer, supprimer, vitesse 0,1×–10×, volume et fondus, figer une image, extraire le son, remplacer, changer de piste, miroir, rotation, remplir/ajuster, opacité, images clés (position, taille, rotation, opacité), annuler/rétablir |
| Recadrage | Cadre libre ou aux proportions (original, projet, 16:9, 9:16, 1:1, 4:5, 4:3, 3:4), poignées sur l'aperçu, grille des tiers, réinitialisation |
| Fond vert | Incrustation par couleur (vert, vert studio, bleu, bleu vif ou pipette sur l'image), tolérance, douceur des bords, anti-reflet ; calcul WebGL (repli processeur) |
| Lecture inversée | Vidéo (≤ 60 s) ou son lu à l'envers, avec le son inversé ; nouveau média « (inversé) », retour à l'original d'un geste ; le calcul prend environ 2 fois la durée du plan |
| Habillage | Textes stylés (polices, couleur, fond, contour, ombre, alignement), 47 autocollants, animations d'entrée/sortie (12), effets (8), filtres (12) avec intensité, réglages (luminosité, contraste, saturation, température, teinte, vignette, flou), 12 transitions, arrière-plan flou ou couleur |
| Son du montage | Musique, son d'une vidéo, voix off au micro, 8 effets sonores générés, sourdine par piste, formes d'onde |
| Export du montage | MP4 (ou WebM) 480p, 720p ou 1080p, 24 à 60 i/s, calculé en temps réel, rangé dans « Films » ; un film Pixanim peut être envoyé au montage |
| Icônes | Jeu d'icônes duotone homogène (trait 1,8 px + aplats légers), dessiné pour Pixanim |
| Export | MP4 (ou WebM selon le navigateur) avec son, GIF animé, séquence PNG en .zip, image PNG ; taille de sortie, répétitions, fond transparent, filigrane facultatif |
| Gestes | 2 doigts : zoom/rotation/déplacement ; tap 2 doigts : annuler ; tap 3 doigts : rétablir ; raccourcis clavier |

## À savoir

- Interface et identité visuelle originales : la logique d'usage s'inspire des applications de flipbook courantes, mais le nom, le logo, les icônes, les textes et les pinceaux sont propres à Pixanim.
- Polices sous licence SIL Open Font (voir `fonts/`).
- Le détourage automatique par intelligence artificielle n'est pas reproduit ; il est remplacé par « Retirer le fond uni ».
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
js/export.js        « Créer le film »
js/app.js           accueil, création de projet, Découvrir
```
