# LaTeXed Studio pour Windows x64

**Version stable 1.1.0.** Ouvrez vos projets depuis un tableau de bord, modifiez vos fichiers puis compilez le document maître. Le kit inclut Node.js, Tectonic, ChkTeX, Harper, les polices Latin Modern et un cache de paquets pour les articles courants, notamment les rapports en français.

![Espace de rédaction sur un document de démonstration](docs/apercu-studio.png)

## Installer l’application Desktop (Windows x64)

Dans la [release](https://github.com/redouane-hakim/Latex_Studio/releases) correspondant à votre version, téléchargez et ouvrez `LaTeXed_<version>_x64-setup.exe` (pas l’archive du code source). Le fichier `SHA256SUMS.txt` permet de vérifier l’intégrité de l’installateur. Au démarrage, **Vos projets** affiche les projets récents. **Nouveau projet** crée le dossier et son `main.tex` ; **Réglages → Fichier maître** permet de choisir une autre source du projet.

Le kit portable ci-dessous est distinct de l’installateur Desktop.

## Lancer le studio

1. Sous Windows 10 ou 11 x64, extrayez **tout** le ZIP dans un nouveau dossier. Vous pouvez conserver le dossier de l’édition précédente.
2. Ouvrez **LaTeXed-Studio** et double-cliquez sur **Lancer-LaTeXed.cmd**. Gardez la console ouverte. Si le navigateur ne s’ouvre pas, copiez le lien complet affiché dans la console.
3. Dans **Vos projets**, choisissez **Mon premier article** pour un essai ou **Importer un .tex** pour copier une seule source. Chaque import crée un dossier appelé **New Project**, **New Project (1)**, **New Project (2)**, etc. Le nom du fichier est conservé. Pour inclure les images, les chapitres et la bibliographie d’un projet existant, choisissez **Dossier / ZIP** puis **Ouvrir un dossier** ou **Importer un ZIP**.
4. Remplacez « Votre nom » dans l’article de démonstration. Cliquez sur **Compiler**, puis **Télécharger le PDF**. Pour revenir au tableau de bord, choisissez **Fichier → Vos projets**.
5. Attendez l’indication **Enregistré** avant de fermer la console. Les projets créés ou importés se trouvent dans `%LOCALAPPDATA%\LaTeXed-Studio\Projets`. Un projet ouvert depuis un dossier existant est enregistré à son emplacement d’origine. Le cache et les réglages restent disponibles après une mise à jour du kit.

![Tableau de bord des projets](docs/projets-studio.png)

### Lancer depuis Git Bash

Dans le dossier contenant le lanceur Windows, exécutez ces deux commandes.

```bash
bash scripts/install-windows.sh
bash scripts/start-windows.sh
```

La première vérifie les exécutables inclus et l’intégrité des polices et de ChkTeX. Pour installer les extensions facultatives Texlab, Wasmtime et Pandoc, utilisez `bash scripts/install-windows.sh --complet` avec Internet et WinGet. Vous pouvez aussi ouvrir directement une source avec `bash scripts/start-windows.sh "/c/Mes Documents/Article/main.tex"`.

## Autocomplétion LaTeX locale

- Tapez une barre oblique inverse suivie des premières lettres d'une commande. Utilisez les flèches, Entrée ou Tab pour choisir une proposition (Tab sélectionne la première proposition même après une saisie rapide). Échap ferme la liste, Ctrl+Espace la rouvre. Hors suggestions, Tab conserve l’indentation.
- Les commandes connues et les macros définies dans les sources du document maître, du fichier en cours et de leurs imports locaux (.tex, .sty, .cls, .tikz) sont proposées. Les fichiers non enregistrés sont pris en compte dans l'éditeur actif.
- Dans les arguments de `\includegraphics{...` et `\input{...`, saisissez le début du chemin d'une image, d'un schéma TikZ ou d'un tableau LaTeX. Les suggestions utilisent les chemins relatifs à la racine du projet (ainsi que les dossiers de `\graphicspath` déclarés dans la source active) et n'incluent pas les modèles JSON des ateliers. Les chemins dynamiques construits par des macros LaTeX ne sont pas interprétés.
- Le classement lexical favorise le contexte récent, la fréquence et la date d'utilisation. Au plus 256 noms de commandes (pas le texte des documents) sont mémorisés localement. Aucun modèle ni connexion Internet ne sont nécessaires. Une commande personnalisée utilisée dans un autre projet n'apparaît pas si elle n'est pas définie dans le projet actuel.

## Vérifier un document

**Outils** ouvre un menu dans la barre supérieure, à côté de **Fichier** et **Code**. La section **Outils sur ce poste** affiche les versions détectées à chaque ouverture. **Actualiser** relance la détection après installation. Pour que le studio voie un changement du PATH Windows, fermez sa console et relancez-le.

![Menu Outils et état des composants](docs/outils-studio.png)

**Lint logs** se trouve à côté de **PDF**. Le raccourci **Ctrl + Maj + M** ouvre cet onglet. Le menu **Analyseur** permet de choisir une seule sortie à la fois.

- **ChkTeX · LaTeX** analyse le fichier .tex actif. Il signale des problèmes typographiques et de syntaxe. Les numéros entre crochets identifient ses règles.
- **Harper · Anglais** vérifie le texte anglais du fichier actif sur le poste. Il peut aussi relever des commandes LaTeX ou du vocabulaire technique.
- **Compilation LaTeX** affiche les diagnostics de la dernière compilation du document maître. Dépliez **Journal complet** pour lire la sortie du moteur. Le studio regroupe les avertissements répétitifs liés au chargement des polices.

Cliquez sur un résultat pour ouvrir la source à la ligne indiquée. Le filtre et les flèches permettent de parcourir les messages. Après une modification, utilisez **Analyser** pour vérifier de nouveau le texte. Cliquez sur **PDF** pour reprendre la lecture. Sur petit écran, les quatre volets sont accessibles directement en haut.

![Résultats ChkTeX avec navigation dans la source](docs/lint-studio.png)

## Rédiger et naviguer

| Besoin | Action |
|---|---|
| Retrouver un projet | Recherchez son nom dans **Vos projets** ou basculez entre liste et grille. |
| Parcourir le dossier | Dépliez les sous-dossiers de **Fichiers**. Le bouton **＋** crée une source et **↑** importe une image ou un PDF. Choisissez son chemin relatif pour respecter les références du document. |
| Insérer une image | Dans **Code → Ajouter une image**, choisissez une ressource du dossier ou téléversez-en une. Le studio insère la commande à la position du curseur et ajoute graphicx au préambule lorsque nécessaire. |
| Insérer des mathématiques | Le menu **Code** insère une fraction, une racine, une somme ou une intégrale en ligne. **Palette mathématique** ouvre l’éditeur visuel. Pour les blocs et les figures, placez d’abord le curseur dans le corps du document. |
| Créer et reprendre un tableau ou un dessin | **Code → Créer un tableau** ou **Dessiner en TikZ** ouvre un espace de travail dédié dans le Studio. Enregistrez le modèle et le code, puis insérez la référence dans le document. Cliquez ensuite sur le fichier `.tab.json` ou `.tikz.json` dans l’arborescence pour le modifier. |
| Trouver un mot | **Rechercher**, au pied du code, ou **Ctrl+F** dans l’éditeur, ouvre la recherche du fichier actif. **Dans le projet** recherche aussi dans les autres sources et ouvre la ligne choisie. |
| Se déplacer | Le plan du document ouvre une section. Une citation ou une référence peut être insérée depuis le volet latéral. **Source → PDF** utilise les correspondances SyncTeX disponibles. |
| Travailler sur un petit écran | Les onglets **Fichiers**, **Source**, **PDF** et **Lint logs** occupent chacun la largeur disponible. Toucher une source ou une erreur ouvre automatiquement l’éditeur. |
| Retrouver les outils existants | **Outils** donne accès à la révision précédente, à la coédition locale, aux extensions et à la correction de l’anglais. **Assistant local** utilise un modèle Ollama installé sur le poste. |

Pour élargir la source ou le PDF sur grand écran, faites glisser le séparateur central ou sélectionnez-le au clavier et appuyez sur les flèches. Un double-clic rétablit les proportions initiales. Le bouton à côté de **Réglages** masque ou affiche les fichiers.

## Ateliers Tableau et TikZ

Les deux ateliers partagent l’explorateur du projet, mais disposent d’outils adaptés à chaque tâche.

- **Tableau** : sélection de plage au clavier (Maj + flèches) ou à la souris, collage Excel/Sheets et import CSV/TSV, réorganisation des lignes et colonnes, annulation/rétablissement, fusion ou scission de cellules, styles et bordures Booktabs, sélecteur graphique **Bordures** en haut par cellule/ligne/colonne/tableau (le dernier réglage décide des arêtes communes), largeur `\linewidth`, retours à la ligne, légende et étiquette. Une fusion de cellules non vides nécessite une action explicite qui conserve leurs textes. Les limites de taille sont indiquées dans l’atelier ; un tableau très dense ou composé de mots indivisibles peut encore déborder.
- **TikZ** : canevas zoomable, grille magnétique, rectangles, cercles, losanges et textes, déplacement/redimensionnement, sélection multiple, alignement et distribution. Dessinez un connecteur entre deux formes puis personnalisez ses ancrages, son sens, son style, son épaisseur, sa couleur et son libellé. Utilisez les icônes du haut pour le type de tracé (droit, points intermédiaires, orthogonal, courbe), le sens et la pointe de la flèche ; les coordonnées des points sont repliées dans l’inspecteur. Déplacez les poignées du tracé sur le canevas ; les connecteurs restent liés aux formes après un déplacement. Ctrl+Z/Ctrl+Y annule/rétablit les modifications.
- **Code LaTeX et aperçu compilé** : le code est généré immédiatement. **Compiler l’aperçu** utilise Tectonic dans un document d’article indépendant, sans remplacer le PDF du document maître. Par défaut, **Contenu** ajuste l’affichage aux éléments réellement rendus, sans modifier le PDF. **Page entière** rétablit la feuille complète. Le rendu final dépend du document maître ; compilez-le après insertion. Sur ordinateur, l’inspecteur et l’aperçu défilent indépendamment du canevas. Faites glisser le séparateur du code (ou utilisez Haut/Bas), ou repliez le panneau pour gagner de la hauteur. Les paquets de base des deux ateliers sont dans le cache fourni (Booktabs, Tabularx, Multirow, Makecell, bibliothèques TikZ Shapes Geometric et Arrows Meta).
- **Enregistrer** écrit le modèle et son fichier `.tex` associé. **Insérer dans …** ajoute une référence `\input{...}` au document actif et les dépendances manquantes au maître. **Enregistrer sous** crée une copie si le `.tex` associé a été modifié manuellement. Un conflit de nom ou une modification externe ouvre un message d’erreur et préserve le brouillon. Avant de quitter un atelier modifié, choisissez Enregistrer et quitter, Continuer l’édition ou Quitter sans enregistrer. La version précédente des modèles reste lisible ; les changements structurés nécessitant les nouveaux champs utilisent le format v2.

Le bouton **?** ouvre la documentation intégrée, disponible hors ligne : démarrage dans l’éditeur, tableaux et TikZ, avec captures agrandissables et raccourcis.

Les ateliers n’interprètent pas automatiquement du code LaTeX/TikZ arbitraire. Les fichiers externes sans modèle restent éditables comme sources, sans régénération forcée. Les tableaux multipages et les importations LaTeX complètes sont hors du périmètre P0.

## Compilation et réglages du dossier

**Réglages** permet de choisir le fichier maître, le moteur LaTeX, l’apparence, la disposition, la compilation automatique et la politique de téléchargement. Quand vous éditez un chapitre, **Compiler** continue de construire le maître choisi pour ce dossier.

- **Polices.** Le moteur fourni utilise une configuration Fontconfig propre au studio et les fichiers OpenType livrés dans `runtime/fonts/latin-modern`. La commande `\setmainfont{Latin Modern Roman}` fonctionne avec `\usepackage{fontspec}` et Tectonic. Les autres moteurs utilisent leur propre configuration.
- **Tectonic** est inclus. Le mode **Télécharger si nécessaire** essaie d’abord le cache local. Le moteur peut ensuite chercher les dépendances publiques du document dans son dépôt. La première récupération nécessite Internet.
- **Cache hors ligne** limite la compilation aux ressources déjà présentes. **Paquets LaTeX → Télécharger les paquets et compiler** autorise une récupération ponctuelle. Les fichiers obtenus restent dans `%LOCALAPPDATA%\LaTeXed-Studio\Cache-TeX`.
- **pdfLaTeX, XeLaTeX et LuaLaTeX** utilisent une distribution MiKTeX ou TeX Live installée séparément. Le moteur choisi doit être accessible dans le PATH et ses formats initialisés. Après l’installation, relancez le studio. La distribution choisie gère alors ses propres paquets. Pour utiliser le compilateur livré, choisissez Tectonic.
- **Si la compilation échoue**, consultez la carte dans le volet PDF. Cliquez sur **fichier · ligne** pour ouvrir et surligner l’emplacement signalé. **Journal détaillé** montre la sortie du moteur. Un paquet public, une figure personnelle manquante et une erreur de syntaxe demandent des corrections différentes. Une figure manquante doit être importée au chemin attendu. Une erreur sans ligne de source reste consultable dans l’aperçu.
- Le dernier PDF réussi reste accessible après une erreur. Une nouvelle compilation réussie le remplace.

## Historique des versions

Consultez le [changelog](CHANGELOG.md) pour les fonctionnalités, corrections et informations de compatibilité.

## Développement

Utilisez Node.js 24. Les sources du studio local sont dans **studio/** et l’interface Svelte dans **frontend/**. Les commandes de vérification sont `npm ci`, `npm run check`, `npm run lint`, `npm test` et `npm --workspace frontend run build`. Pour la recette du studio, exécutez `npx playwright install chromium`, puis `node scripts/test-studio.mjs`. Ce scénario utilise des données de démonstration temporaires et télécharge un paquet public pour vérifier son installation. Sous Linux, définissez **LATEXED_CHKTEX** pour indiquer le chemin de ChkTeX et **LATEXED_TECTONIC** pour utiliser le binaire Tectonic 0.15.0 et éventuellement **CHROMIUM_PATH** pour votre Chromium. La version de bureau Tauri reste disponible dans les sources.

- [Périmètre actuel et validation](docs/CIBLE-STUDIO.md)
- [Historique des phases](docs/PHASES.md)
- [Développement du bureau Tauri et de la CLI](docs/GUIDE-TAURI-ET-CLI.md)
- [Plan de réalisation initial](docs/specs/plan-realisation-v1.0.0.md)

## Tester et publier via GitHub Actions

Le workflow **Windows desktop: Manual Test or Release** se lance uniquement à la demande. Les pushes, fusions et créations de tags ne le déclenchent pas.

1. Fusionnez la branche de travail dans `master`. Dans **Actions → Windows desktop: Manual Test or Release → Run workflow**, sélectionnez `master` et laissez `release_tag` vide. Le workflow construit l’installateur et le teste sur un autre runner Windows, sans publier de release.
2. Une fois les deux jobs verts, ouvrez une pull request de `master` vers `main` et fusionnez-la.
3. Relancez le workflow sur `main` avec un `release_tag` tel que `v1.1.0`. Le tag doit correspondre à la version du projet. Après les tests, le workflow publie l’installateur et `SHA256SUMS.txt`, sans déplacer de tag existant.
