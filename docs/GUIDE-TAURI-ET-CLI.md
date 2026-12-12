# LaTeXed pour Windows

LaTeXed édite des documents LaTeX sur votre ordinateur. Le projet réunit un bureau Tauri 2, un éditeur CodeMirror, un moteur Tectonic et un aperçu PDF.js. Les fichiers restent lisibles par vos autres outils. Cette livraison de développement conserve la version 0.1.0 de l’archive initiale. Le suivi des phases et les limites de validation se trouvent dans [PHASES.md](PHASES.md).

## Premier lancement dans Git Bash

1. Utilisez Windows 10 ou 11 **x64**, avec Git for Windows et le **Programme d’installation d’application** de Microsoft (WinGet). Prévoyez une connexion Internet pour la première installation et plusieurs Go libres pour les outils Visual Studio et les compilations Rust. Les installateurs Microsoft peuvent demander des droits administrateur.
2. Extrayez entièrement le ZIP dans un dossier accessible en écriture, par exemple `C:\Projets`. Dans l’Explorateur, ouvrez le dossier **latexed**, celui qui contient **Cargo.toml**, puis choisissez **Open Git Bash here**.
3. Exécutez les commandes ci-dessous dans ce dossier. La première installe les dépendances et prépare le cache TeX. La seconde ouvre la fenêtre de l’application.

```bash
bash scripts/install-tauri-windows.sh --complet
bash scripts/start-tauri-windows.sh
```

Pour le bureau de base, exécutez le premier script sans argument. L’option `--complet` ajoute Texlab, Wasmtime et Pandoc. Les sessions suivantes nécessitent uniquement `bash scripts/start-tauri-windows.sh`. Si l’installation réclame une réouverture de Git Bash ou un redémarrage Windows, relancez la première commande ensuite.

| Besoin | Outils préparés |
|---|---|
| Construire le bureau | Visual Studio Build Tools 2022, outils C++ MSVC x64 et SDK Windows, Rust 1.95.0 MSVC, Cargo |
| Afficher la fenêtre | Microsoft Edge WebView2 Runtime |
| Construire l’interface | Node.js LTS, npm, dépendances du fichier package-lock.json installées par npm ci |
| Compiler le LaTeX | Tectonic 0.15.0 x64 dans .tools, téléchargement vérifié par SHA-256, cache de paquets sur le poste |
| Persistance | SQLite embarqué dans le binaire Rust |
| Extensions | Texlab pour les complétions, Wasmtime pour le module WASI, Pandoc pour les exports. MathLive et Harper sont inclus dans les dépendances du frontend |

## Vérifier le premier document

1. Choisissez **Choisir un fichier .tex**, puis **samples/bonjour.tex** et **Compiler**. Le PDF apparaît à côté des messages de compilation. Le fichier maître reste celui choisi dans le dialogue, même si vous éditez un chapitre dans un autre onglet.
2. Pour tester un projet complet, choisissez **samples/article/main.tex**. Ouvrez **chapitres/resultats.tex**, modifiez une phrase puis compilez. L’écriture automatique intervient après 500 ms de pause. Fermez puis rouvrez pour retrouver les onglets.
3. Dans **Ressources**, choisissez **Tableau/mesures.tab.json**. Modifiez une cellule et cliquez sur **Mettre à jour**. Le document principal inclut déjà le fichier TeX généré. Pour un nouveau dessin, choisissez **Dessin TikZ**, placez deux formes, cochez la liaison puis créez la ressource. Placez le curseur dans le corps du document avant toute insertion.
4. Choisissez **samples/arabe.tex**, puis **العربية** pour l’interface RTL. La police Amiri et sa licence sont incluses dans le dossier **samples/fonts**. Conservez ce dossier à côté de l’exemple.
5. Essayez **samples/erreur.tex** pour vérifier la navigation depuis les diagnostics. Le bouton **Source → PDF** rejoint la page correspondant au curseur et un clic dans le PDF revient à une ligne proche.

Tectonic télécharge les paquets manquants au premier usage de chaque famille de documents. Le script prépare le document simple. Pour préparer aussi l’arabe et TikZ avant un travail sans réseau, exécutez dans Git Bash les commandes suivantes depuis la racine.

```bash
export TECTONIC_CACHE_DIR="$(cygpath -aw "$(cygpath -u "$LOCALAPPDATA")/org.latexed.app/cache/tectonic")"
mkdir -p .tools/test-pdf
.tools/tectonic.exe -X compile --untrusted --outdir .tools/test-pdf samples/arabe.tex
.tools/tectonic.exe -X compile --untrusted --outdir .tools/test-pdf samples/article/main.tex
```

## Édition et extensions

- La liste du projet recense les sources TeX, BibTeX et JSON. Utilisez le filtre pour ouvrir rapidement un fichier. La recherche affiche au plus 150 résultats dans le projet. Les titres de section sous l’éditeur conduisent à leur ligne.
- L’option de compilation automatique recompile après sauvegarde. Le bouton de restauration remet la version précédente du fichier dans l’éditeur. Un conflit avec une modification externe interrompt l’écriture et affiche un message.
- Le bouton **+ Image** copie un PNG, JPEG ou PDF dans **Images/**. Ajoutez `\usepackage{graphicx}` au préambule. Les dessins demandent `\usepackage{tikz}`.
- **MathLive** insère une équation d’affichage. **Harper · EN** vérifie la prose anglaise sélectionnée, ou le texte actif si la sélection est vide. **Texlab** interroge le serveur local à la position du curseur. Les résultats dépendent du contexte de saisie.
- **WASI · Suggestion** exécute le module fourni. Il cherche dans le texte les occurrences précédentes du dernier mot et propose le mot qui les suit le plus souvent. Testez avec « le résultat puis le résultat et le ». Le clic sur la proposition l’insère dans le document.
- Le thème et la langue sont mémorisés pour le profil Windows courant. Les raccourcis de recherche et d’annulation de CodeMirror sont disponibles. Le raccourci de compilation par défaut est **Ctrl + Entrée**.

## Ligne de commande, export et instantanés

Depuis Git Bash, préparez les exécutables pour les commandes de cette section.

```bash
export PATH="$PWD/.tools:$HOME/.cargo/bin:$PATH"
export LATEXED_TECTONIC="$(cygpath -aw .tools/tectonic.exe)"
cargo run -p latexed-cli -- build samples/article/main.tex --output sortie
cargo run -p latexed-cli -- export samples/bonjour.tex --output sortie/bonjour.docx
cargo run -p latexed-cli -- pack samples/article article.zip
cargo run -p latexed-cli -- unpack article.zip article-importe
bash scripts/snapshot.sh samples/article copies
```

La destination ZIP doit être extérieure au projet. L’import demande un nouveau dossier. Pour un projet déjà suivi par Git, `bash scripts/git-projet.sh samples/article etat` accepte aussi `diff` et `historique`. Initialisez votre propre dépôt dans le dossier du document si vous souhaitez le versionner.

## Rédaction simultanée locale

Fermez le document dans les autres éditeurs pour que le serveur soit le seul à écrire le fichier. Donnez-lui le chemin d’une source existante.

```bash
npm --workspace frontend run build
npm run partager -- samples/article/chapitres/resultats.tex
```

Ouvrez le lien imprimé dans deux fenêtres de navigateur sur le même poste. Les insertions et suppressions sont fusionnées via Yjs et enregistrées dans la source. Le serveur écoute sur **127.0.0.1:1431**. Gardez la console ouverte, puis utilisez **Ctrl + C** après la dernière sauvegarde. Une écriture externe détectée ferme la session pour préserver le fichier sur disque.

## Construire l’installateur Windows

```bash
bash scripts/build-windows.sh
```

L’installeur NSIS se trouve dans **target/release/bundle/nsis/**. Cette commande inclut Tectonic. Le système cible a besoin de WebView2 et d’Internet pour initialiser son cache de paquets. Le mode développement inclut les outils optionnels dans le PATH du processus. Pour les utiliser depuis une installation NSIS, ajoutez aussi le chemin absolu de **.tools** au PATH utilisateur. La livraison est une archive source. La recette d’un installateur signé pour diffusion publique reste à effectuer.

## Tests

```bash
cargo fmt --all -- --check
cargo test --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo xtask all
npm run check
npm run lint
npm test
npm --workspace frontend run build
npx playwright install chromium
(cd frontend && npx playwright test)
node scripts/test-collaboration.mjs
```

Pour activer les tests des exécutables réels, ajoutez **.tools** au PATH, définissez `LATEXED_REAL_TECTONIC` avec le chemin Windows absolu de tectonic.exe et `LATEXED_TEST_TEXLAB=1`. Le scénario Playwright du bureau simule les commandes IPC et rend un vrai PDF. Le test de collaboration démarre un vrai serveur et deux pages. Le workflow **.github/workflows/windows.yml** construit l’installeur sur un runner Windows lorsqu’il est exécuté dans un dépôt GitHub.

## Docker

Avec Docker Desktop en mode conteneurs Linux, lancez `docker compose run --rm frontend` pour les contrôles Svelte et `docker compose run --rm rust` pour Rust. `docker compose run --rm cli` affiche les informations du programme. Le bureau Windows se lance avec Git Bash.

## Dépannage

| Symptôme | Action |
|---|---|
| winget.exe introuvable | Mettez à jour « Programme d’installation d’application » dans le Microsoft Store, puis rouvrez Git Bash. |
| MSVC, link.exe ou SDK absent | Ouvrez Visual Studio Installer, activez « Développement Desktop en C++ », les outils x64 et un SDK Windows. Reprenez le script. |
| cargo ou npm introuvable après installation | Rouvrez Git Bash dans le dossier du projet. Vérifiez `rustup -V`, `node -v` et `npm -v`. |
| Compilation interrompue à 60 s | Préparez le cache avec Tectonic en ligne de commande, comme indiqué plus haut. Vérifiez le proxy et l’accès au dépôt de paquets si le téléchargement échoue. |
| Texlab ou Wasmtime introuvable | Exécutez `bash scripts/install-extensions.sh`, puis redémarrez avec le script de lancement. |
| Le port 1420 ou 1431 est occupé | Fermez la précédente session correspondante et relancez la commande. |
| Le document comporte déjà un tableau du même nom | Modifiez la ressource existante dans le sélecteur ou choisissez un nouveau nom. |

Les sources des choix techniques et les spécifications originales se trouvent dans **docs/adr/** et **docs/specs/**.
