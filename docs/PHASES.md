# Bilan de la livraison de base de LaTeXed

Ce bilan décrit la version antérieure au Studio portable. La refonte, les parcours disponibles et la qualification de la nouvelle édition sont décrits dans [CIBLE-STUDIO.md](CIBLE-STUDIO.md).

Le projet livré prolonge l’archive de phase 2. La numérotation 0 à 13 reprend le cahier des charges. Les jalons M0 à M10 correspondent au plan détaillé de la v1.0. La version de développement reste 0.1.0.

| Phase | Fonctionnalités présentes | Comment les essayer |
|---|---|---|
| 0 — Fondations | Workspace Rust, bureau Tauri, frontend Svelte, fichiers de verrouillage, Docker, workflow Windows | Démarrage dans le README |
| 1 — Contrats | Traits et tests pour le compilateur, le rendu, l’index, les ressources et les plugins | Tests Cargo du workspace |
| 2 — Compilation et aperçu | Tectonic en processus séparé, annulation, délai maximal, journal, PDF.js | Compiler samples/bonjour.tex, puis samples/erreur.tex |
| 3 — Éditeur et projet | CodeMirror, fichiers et onglets, création de source, écriture atomique, sauvegarde différée, copie précédente, restauration de session SQLite, français/anglais/arabe | Éditer un chapitre, fermer puis rouvrir |
| 4 — Navigation et index | Plan du fichier actif, recherche dans le projet, diagnostics cliquables, document maître explicite, navigation SyncTeX et miniatures | Cliquer sur un titre, un résultat de recherche, puis sur le PDF |
| 5 — Tableaux | Grille de cellules, modèle JSON v1, génération tabular, insertion et mise à jour de ressources | Modifier Tableau/mesures.tab.json depuis le sélecteur dans l’exemple article |
| 6 — Dessins | Canevas, rectangles, cercles, libellés, liaisons successives, modèle JSON et génération TikZ | Ouvrir TikZ/protocole.tikz.json dans le même exemple |
| 7 — Distribution | Commandes de construction NSIS, inclusion du moteur PDF, workflow Windows, scénario Playwright, documentation de lancement | Exécuter scripts/build-windows.sh sous Windows |
| 8 — Assistance | Complétion contextuelle par Texlab via JSON-RPC et relecture anglaise avec Harper | Demander une complétion dans une référence ou vérifier un paragraphe anglais |
| 9 — Préférences | Thème système, clair ou sombre, langue mémorisée, raccourci de compilation configurable | Choisir le thème et sélectionner Ctrl + Entrée ou Ctrl + F9 |
| 10 — Équations | MathLive avec polices locales, insertion du LaTeX dans la source | Cliquer sur ∑ MathLive puis + LaTeX |
| 11 — Plugins | Module WASI livré sous forme source et compilée, exécution Wasmtime, temporisation dans le bureau, budget de calcul | Utiliser WASI · Suggestion ou scripts/plugin.sh |
| 12 — CLI et exports | Compilation PDF, export par Pandoc, import et export ZIP | Commandes build, export, pack et unpack du README |
| 13 — Versions et collaboration | Instantanés ZIP, consultation de l’état et des différences Git, édition simultanée Yjs dans deux navigateurs locaux | Lancer npm run partager sur un fichier .tex |

## Correspondance avec le plan v1.0

M0 et M1 couvrent les fondations, le disque et la session. M2 à M4 couvrent la compilation, l’éditeur et l’aperçu. M5 et M6 couvrent le projet multi-fichiers et l’interface multilingue. M7 et M8 couvrent les ressources tableaux et dessins. M9 et M10 concernent le durcissement et la qualification d’une diffusion stable.

## Vérifications effectuées pendant la réalisation

- Tests Rust du workspace, intégration avec un vrai Tectonic, essai du serveur Texlab sur une référence locale, contrôles de dépendances internes et de parité des catalogues.
- Contrôles TypeScript/Svelte, ESLint, tests Vitest et construction du frontend. Le scénario Playwright utilise un pont IPC simulé, modifie le projet, insère un tableau et affiche un PDF réel.
- Compilation en PDF d’un document simple, d’un article multi-fichiers avec tableau et dessin TikZ et d’un exemple arabe. Amiri et sa licence OFL accompagnent l’exemple.
- Aller-retour d’une archive projet avec comparaison des fichiers. Deux fenêtres Chromium ont échangé une modification par le serveur de collaboration, puis le test a relu le fichier enregistré.
- La recette sur une installation Windows vierge, la signature du binaire et la campagne bêta restent à effectuer.

## Écarts ouverts

- Le plan détaillé demande un index syntaxique persistant, un suivi continu des fichiers et des opérations complètes de renommage/suppression. La navigation livrée parcourt les sources, extrait les titres courants et actualise les fichiers au retour du focus. Le choix du fichier maître est manuel.
- Les modèles de tableau avancés (fusions, longtable, tabularx) et la manipulation libre des calques et flèches demandent une implémentation supplémentaire. L’éditeur de ressources couvre les modèles simples livrés. Les deux fichiers JSON et TeX d’une ressource sont enregistrés successivement.
- Les préférences utilisent le profil de l’utilisateur Windows. Le coffre chiffré, la gestion de plusieurs profils applicatifs, le registre d’extensions et un assistant fondé sur un grand modèle de langage restent ouverts. Le module de suggestion utilise les occurrences de mots de la sélection.
- La collaboration livrée concerne un fichier UTF-8 sur le poste local. Le partage réseau distant avec identités et droits, les branches collaboratives et le service cloud relèvent du backlog.
- La couverture cible, la précision SyncTeX sur le corpus complet, les seuils de performance, l’endurance, les tests de coupure électrique et les contrôles de publication M9/M10 restent à certifier. Une validation de ces critères est nécessaire avant de déclarer la v1.0 stable.
