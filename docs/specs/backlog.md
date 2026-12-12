# 📘 Document de Spécification — LaTeX Editor (Rust, Local)

**Version** : 1.0  
**Format** : Markdown (convertible PDF via Pandoc / Typora / VS Code)  
**Périmètre** : Vision, architecture, backlog complet (US-01 → US-78), idées structurantes, roadmap

---

## 📑 Table des Matières

1. [Vision & Positionnement](#1-vision--positionnement)
2. [Choix Technologiques](#2-choix-technologiques)
3. [Architecture Globale](#3-architecture-globale)
4. [Backlog Complet — User Stories](#4-backlog-complet--user-stories)
   - 4.1 Socle initial (US-01 → US-15)
   - 4.2 Édition avancée (US-16 → US-24)
   - 4.3 Navigation (US-25 → US-30)
   - 4.4 Compilation & Diagnostics (US-31 → US-38)
   - 4.5 Gestion multi-fichiers (US-39 → US-44)
   - 4.6 Rédaction assistée (US-45 → US-52)
   - 4.7 Aperçu PDF (US-53 → US-58)
   - 4.8 Export & Interopérabilité (US-59 → US-62)
   - 4.9 Utilisateur & Accessibilité (US-63 → US-68)
   - 4.10 Collaboration locale (US-69 → US-71)
   - 4.11 Extensibilité avancée (US-72 → US-76)
   - 4.12 Modules Tableaux & Dessins persistants (US-77 → US-78)
5. [Idées Structurantes du Corps du Projet](#5-idées-structurantes-du-corps-du-projet)
6. [Roadmap par Phases](#6-roadmap-par-phases)
7. [Recommandations Prioritaires](#7-recommandations-prioritaires)
8. [Légende](#8-légende)

---

## 1. Vision & Positionnement

Créer une **application de bureau locale en Rust** pour l'édition LaTeX, alternative crédible à **Overleaf** et **Prism LaTeX**, avec les atouts suivants :

- **100 % local** (compilation autonome, pas de serveur requis)
- **Support natif du monde arabe** (interface RTL, rédaction BiDi, polices)
- **Extensible par conception** (plugins IA, TikZ, tableaux, LSP, exports)
- **Multilingue** (arabe, français, anglais par défaut)
- **Stockage par utilisateur** (profils, préférences, espaces de travail)
- **Écosystème d'assets persistants** (dossiers dédiés pour tableaux et dessins, éditables en aller-retour)

---

## 2. Choix Technologiques

| Couche | Choix Recommandé | Justification | Extensible |
|:-------|:-----------------|:--------------|:----------:|
| **Shell applicatif** | **Tauri** | Léger, backend Rust, WebView pour UI riche | ✅ |
| **Frontend** | **Svelte** ou **React** + **CodeMirror 6** | Éditeur mature, i18n et RTL faciles | ✅ |
| **Compilation** | **`tectonic`** (worker subprocess) | Autonome, interrompable, cache offline | ⚠️ via trait `Compiler` |
| **Aperçu PDF** | **`martensite-pdf`** ou **`oxpdf-render`** | 100 % Rust, pas de FFI C++ | ✅ |
| **Intelligence** | **TeXquill** (LSP, subprocess) | Complétion, diagnostics, refs, formatage | ✅ |
| **Orthographe** | **`harper`** (Rust) ou LSP dédié | Rapide, natif | ✅ |
| **Parsing LaTeX** | **`tree-sitter-latex`** | Base unique pour outline, folding, refs, LSP | 🔥 Critique |
| **Base de données** | **SQLite** (`rusqlite`/`sqlx`) | Embarquée, locale, zéro config | ✅ |
| **i18n / RTL** | **`i18n-rs`** + CSS `direction: rtl` | Détection de script, gestion BiDi | ✅ |
| **Dessin vectoriel** | Éditeur web TikZ (WebView) ou générateur maison | Pas de lib Rust native équivalente | ✅ |
| **IA** | **Plugin** → API externe ou **Ollama** local | Découplé, pas de vendor lock-in | ✅ |
| **Plugins tiers** | **WASM** (`wasmtime`) ou subprocess | Isolation, sécurité, portabilité | ✅ |

---

## 3. Architecture Globale

```
┌───────────────────────────────────────────────────────────────┐
│                      FRONTEND (Tauri WebView)                 │
│  Svelte/React + CodeMirror 6 + i18n-rs + MathLive + Thèmes    │
│  ┌──────────────┐ ┌──────────────┐ ┌───────────────────────┐  │
│  │ Éditeur      │ │ Aperçu PDF   │ │ Pages de modules :    │  │
│  │ CodeMirror   │ │ thumbnails   │ │ - Éditeur Tableaux    │  │
│  │              │ │              │ │ - Éditeur TikZ        │  │
│  └──────────────┘ └──────────────┘ └───────────────────────┘  │
└───────────────────────────────────────────────────────────────┘
                    ▲ IPC typé (commandes Tauri)
                    │
┌───────────────────────────────────────────────────────────────┐
│                     BACKEND (Rust — cœur)                     │
│                                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────────┐   │
│  │ Compiler     │  │ PDF Renderer │  │ Project Index      │   │
│  │ (tectonic in │  │ (martensite/ │  │ (SQLite +          │   │
│  │  worker)     │  │  oxpdf)      │  │  tree-sitter)      │   │
│  └──────────────┘  └──────────────┘  └────────────────────┘   │
│                                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────────┐   │
│  │ LSP Client   │  │ Asset Repo   │  │ Plugin Host        │   │
│  │ (TeXquill)   │  │ Tableau/     │  │ (WASM wasmtime)    │   │
│  │              │  │ TikZ/        │  │                    │   │
│  └──────────────┘  └──────────────┘  └────────────────────┘   │
│                                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────────────┐   │
│  │ FS Watcher   │  │ Session/     │  │ CLI Binaire        │   │
│  │ (notify)     │  │ Snapshots    │  │ (latexed-cli)      │   │
│  └──────────────┘  └──────────────┘  └────────────────────┘   │
└───────────────────────────────────────────────────────────────┘
                    │
                    ▼
        ┌──────────────────────────────┐
        │  Workspace utilisateur (OS)  │
        │  ├── projet-1/               │
        │  │   ├── main.tex            │
        │  │   ├── Tableau/            │
        │  │   │   ├── tab1.tab.json   │
        │  │   │   └── tab1.tex        │
        │  │   └── TikZ/               │
        │  │       ├── fig1.tikz.json  │
        │  │       └── fig1.tikz       │
        │  └── projet-2/               │
        └──────────────────────────────┘
```

---

## 4. Backlog Complet — User Stories

### 4.1 Socle initial (US-01 → US-15)

| # | User Story | Acteur | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:------:|:--------:|:----------:|:----:|:----------|
| **US-01** | En tant qu'utilisateur, je veux **écrire du LaTeX** dans un éditeur avec coloration syntaxique, pour rédiger mes documents. | Utilisateur | 🔴 Must | ❌ | Cœur | CodeMirror 6 |
| **US-02** | En tant qu'utilisateur, je veux **compiler mon document** en local avec une distribution LaTeX autonome. | Utilisateur | 🔴 Must | ⚠️ | Cœur | `tectonic` (worker) |
| **US-03** | En tant qu'utilisateur, je veux **voir un aperçu PDF** de mon document compilé. | Utilisateur | 🔴 Must | ❌ | Cœur | `martensite-pdf` / `oxpdf-render` |
| **US-04** | En tant qu'utilisateur, je veux **gérer mes fichiers** (arborescence, création, suppression, renommage). | Utilisateur | 🔴 Must | ✅ | Cœur | FS + SQLite index |
| **US-05** | En tant qu'utilisateur, je veux **synchroniser source ↔ PDF** (SyncTeX). | Utilisateur | 🟠 Should | ❌ | Cœur | SyncTeX Tectonic |
| **US-06** | En tant qu'utilisateur, je veux **uploader et télécharger des documents** (PDF, `.tex`, images, `.zip`). | Utilisateur | 🟠 Should | ✅ | Cœur | Commandes Tauri |
| **US-07** | En tant qu'utilisateur arabophone, je veux **basculer l'interface en arabe (RTL)** depuis les paramètres. | Utilisateur | 🟠 Should | ✅ | Extension i18n | `i18n-rs` |
| **US-08** | En tant qu'utilisateur, je veux **rédiger un document LaTeX en arabe** avec un rendu correct (BiDi). | Utilisateur | 🟠 Should | ⚠️ | Extension i18n | `polyglossia` + WebView RTL |
| **US-09** | En tant qu'utilisateur, je veux **créer des diagrammes TikZ** via un éditeur visuel ou dédié. | Utilisateur | 🟡 Could | ✅ | Extension plugin | WebView TikZ Editor |
| **US-10** | En tant qu'utilisateur, je veux **bénéficier d'autocomplétion LaTeX** (commandes, environnements). | Utilisateur | 🟡 Could | ✅ | Extension LSP | TeXquill |
| **US-11** | En tant qu'utilisateur, je veux **détecter mes fautes d'orthographe** dans le texte LaTeX. | Utilisateur | 🟡 Could | ✅ | Extension LSP | `harper` |
| **US-12** | En tant qu'utilisateur, je veux **utiliser l'IA** pour m'assister (génération, correction). | Utilisateur | 🟡 Could | ✅ | Extension plugin | API externe / Ollama |
| **US-13** | En tant qu'utilisateur, je veux **créer un profil** et stocker mes préférences et projets récents. | Utilisateur | 🟡 Could | ✅ | Cœur persistance | SQLite |
| **US-14** | En tant qu'utilisateur, je veux **choisir ma version de compilateur** (Tectonic, TeX Live). | Utilisateur | 🟢 Won't v1 | ✅ | Extension | Trait `Compiler` |
| **US-15** | En tant qu'utilisateur, je veux **installer des plugins tiers** (IA, thèmes, outils). | Utilisateur | 🟢 Won't v1 | ✅ | Extension | WASM / subprocess |

---

### 4.2 Édition avancée (US-16 → US-24)

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-16** | Palette de commandes (Ctrl+Shift+P) avec recherche floue. | 🟠 Should | ✅ | Cœur | `cmdk`/`fuzzysort` |
| **US-17** | Snippets LaTeX personnalisés (ex : `beg` → environnement). | 🟠 Should | ✅ | Extension | CodeMirror snippets |
| **US-18** | Keybindings Vim / Emacs. | 🟡 Could | ✅ | Extension | CodeMirror `vim`/`emacs` |
| **US-19** | Multi-curseurs et édition en mode colonne. | 🟡 Could | ✅ | Extension | CodeMirror multi-cursor |
| **US-20** | Auto-save + récupération après crash (session restore). | 🔴 Must | ❌ | Cœur | Écriture atomique + SQLite |
| **US-21** | Onglets multiples + restauration de session au démarrage. | 🟠 Should | ❌ | Cœur | State persisté |
| **US-22** | Mode focus / sans distraction. | 🟡 Could | ❌ | Extension UI | State frontend |
| **US-23** | Signets dans l'éditeur. | 🟡 Could | ❌ | Extension | CodeMirror gutter |
| **US-24** | Plier/déplier les environnements (`\begin{}...\end{}`). | 🟠 Should | ✅ | Cœur | CodeMirror folding + parser |

---

### 4.3 Navigation & Structure (US-25 → US-30)

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-25** | Panneau **outline** (sections, labels, figures) pour naviguer. | 🔴 Must | ✅ | Cœur | `tree-sitter-latex` |
| **US-26** | Aller à la définition d'une macro, label ou commande. | 🟠 Should | ✅ | Extension LSP | TeXquill |
| **US-27** | Voir toutes les références d'un label + renommage global. | 🟠 Should | ✅ | Extension LSP | TeXquill |
| **US-28** | Ouverture rapide de fichier (Ctrl+P) avec recherche floue. | 🟠 Should | ✅ | Cœur | SQLite + fuzzy |
| **US-29** | Visualiseur de références croisées (labels/refs orphelins). | 🟡 Could | ✅ | Extension | Parser + graphe |
| **US-30** | Rechercher/remplacer multi-fichiers avec regex et aperçu. | 🟠 Should | ❌ | Cœur | `grep` (ripgrep) |

---

### 4.4 Compilation & Diagnostics (US-31 → US-38)

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-31** | Cliquer sur une erreur du log pour sauter à la ligne fautive. | 🔴 Must | ✅ | Cœur | Parseur log → SyncTeX |
| **US-32** | Mode watch / auto-compile à chaque sauvegarde. | 🟠 Should | ❌ | Cœur | `notify` + debounce |
| **US-33** | Profils de compilation (pdflatex/xelatex/lualatex + args). | 🟠 Should | ✅ | Extension | Trait `BuildProfile` |
| **US-34** | Compilation incrémentale (réutilisation aux/PDF). | 🟡 Could | ✅ | Extension | Cache hash + Tectonic |
| **US-35** | Historique des compilations (durée, taille) + diff PDF. | 🟡 Could | ✅ | Extension | SQLite + diff PDF |
| **US-36** | Linter LaTeX (chktex/lacheck) avec diagnostics. | 🟡 Could | ✅ | Extension LSP | Wrapper chktex |
| **US-37** | Formatage automatique (latexindent). | 🟡 Could | ✅ | Extension | Wrapper `latexindent` |
| **US-38** | Terminal intégré. | 🟢 Won't v1 | ✅ | Extension | `portable-pty` + `xterm.js` |

---

### 4.5 Gestion multi-fichiers (US-39 → US-44)

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-39** | Projets multi-fichiers (`\input`, `\include`) avec fichier maître. | 🔴 Must | ✅ | Cœur | Détection racine + index |
| **US-40** | Templates (article, thèse, CV, Beamer, lettre) depuis galerie. | 🟠 Should | ✅ | Extension | Bundle templates |
| **US-41** | Intégration Git (init, status, commit, diff). | 🟡 Could | ✅ | Extension | `git2` |
| **US-42** | Historique de versions par fichier + diff visuel. | 🟡 Could | ✅ | Extension | Snapshots + `similar` |
| **US-43** | Backups locaux automatiques (rétention configurable). | 🟠 Should | ❌ | Cœur | FS watcher + rotation |
| **US-44** | Tableau de bord statistiques projet. | 🟡 Could | ✅ | Extension | Parser + SQLite |

---

### 4.6 Rédaction assistée (US-45 → US-52)

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-45** | Éditeur d'équations WYSIWYG (MathLive). | 🟠 Should | ✅ | Extension | MathLive (WebView) |
| **US-46** | Panneau de symboles mathématiques cliquables. | 🟠 Should | ✅ | Extension UI | Catalogue JSON |
| **US-47** | Générateur visuel de tableaux (rows/cols/fusion). | 🟡 Could | ✅ | Extension | Voir US-77 |
| **US-48** | Aperçu inline des équations au survol. | 🟡 Could | ✅ | Extension | KaTeX/MathJax |
| **US-49** | Autocomplétion des citations depuis `.bib`. | 🟠 Should | ✅ | Extension LSP | `biblatex` crate |
| **US-50** | Sync gestionnaire de références (Zotero/Mendeley). | 🟡 Could | ✅ | Extension | Sync JSON / API |
| **US-51** | Gestion glossaire, index, acronymes. | 🟡 Could | ✅ | Extension | Parse `\newglossaryentry` |
| **US-52** | Surlignage des paires `\begin`/`\end` et `{}`. | 🟠 Should | ❌ | Cœur | Parser + highlight |

---

### 4.7 Aperçu PDF & Présentation (US-53 → US-58)

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-53** | Annotation PDF (commentaires, surlignage) persistante. | 🟡 Could | ✅ | Extension | `pdf-annot` |
| **US-54** | Mode nuit PDF (inversion couleurs). | 🟡 Could | ❌ | Extension UI | Filtre CSS/GPU |
| **US-55** | Miniatures de pages pour navigation rapide. | 🟠 Should | ❌ | Cœur | Rendu thumbnails |
| **US-56** | Mode présentation plein écran (Beamer). | 🟡 Could | ✅ | Extension | Slide view + keybindings |
| **US-57** | Insertion d'images par drag-drop + `\includegraphics` auto. | 🟠 Should | ✅ | Cœur | Drag-drop + `image` |
| **US-58** | Gestionnaire de polices (arabe/custom). | 🟠 Should | ✅ | Extension | `font-kit` + preview |

---

### 4.8 Export & Interopérabilité (US-59 → US-62)

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-59** | Export Markdown / HTML / DOCX via Pandoc. | 🟡 Could | ✅ | Extension | Wrapper Pandoc |
| **US-60** | Import Markdown / DOCX → squelette LaTeX. | 🟢 Won't v1 | ✅ | Extension | Pandoc inverse |
| **US-61** | Mode CLI headless (`latexed-cli build projet/`). | 🟠 Should | ✅ | Cœur | Binaire `clap` |
| **US-62** | Vérification conformité PDF/A. | 🟢 Won't v1 | ✅ | Extension | `veraPDF` wrapper |

---

### 4.9 Utilisateur, Accessibilité & Bien-être (US-63 → US-68)

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-63** | Personnalisation des raccourcis clavier. | 🟠 Should | ✅ | Extension | Keymap JSON |
| **US-64** | Thèmes clair/sombre/personnalisés. | 🟠 Should | ✅ | Extension | Thèmes JSON/CSS |
| **US-65** | Options d'accessibilité (contraste, taille, lecteur écran). | 🟡 Could | ✅ | Extension | ARIA + CSS |
| **US-66** | Traduction des messages d'erreur LaTeX (arabe/français). | 🟡 Could | ✅ | Extension i18n | Dictionnaire erreurs |
| **US-67** | Dictée vocale (speech-to-text). | 🟢 Won't v1 | ✅ | Extension IA | STT API / Whisper |
| **US-68** | Minuteur Pomodoro / suivi de session. | 🟢 Won't v1 | ✅ | Extension UI | Timer front |

---

### 4.10 Collaboration locale (US-69 → US-71)

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-69** | Partage d'aperçu PDF lecture seule (HTTP local / QR). | 🟢 Won't v1 | ✅ | Extension | `axum` local |
| **US-70** | Mode révision avec commentaires superviseur (`.review.json`). | 🟢 Won't v1 | ✅ | Extension | Format JSON + UI |
| **US-71** | Édition collaborative locale (CRDT). | 🟢 Won't v1 | ✅ | Extension | `automerge`/`yjs` |

---

### 4.11 Extensibilité avancée (US-72 → US-76)

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-72** | Documentation LaTeX hors-ligne + recherche intégrée. | 🟡 Could | ✅ | Extension | `texdoc` / dataset |
| **US-73** | Voir/installer les packages LaTeX manquants depuis l'UI. | 🟠 Should | ✅ | Extension | Wrapper Tectonic/tlmgr |
| **US-74** | Scripts de build custom (hooks avant/après). | 🟡 Could | ✅ | Extension | Trait `BuildHook` + sandbox |
| **US-75** | Sync projets vers cloud (Dropbox/OneDrive/Nextcloud/git). | 🟡 Could | ✅ | Extension | `rclone` / API |
| **US-76** | API de plugins documentée (WASM ou subprocess) avec exemples. | 🟠 Should | ✅ | Extension **fondamentale** | `wasmtime` + SDK Rust |

---

### 4.12 Modules Tableaux & Dessins persistants (US-77 → US-78)

> **Nouveaux modules demandés** : pages de personnalisation dédiées, générant du LaTeX, avec sauvegarde dans des **dossiers dédiés** (`Tableau/` et `TikZ/`), permettant la **réédition en aller-retour** (round-trip) et l'**ajout d'éléments externes**.

| # | User Story | Priorité | Extensible | Type | Composant |
|:-:|:-----------|:--------:|:----------:|:----:|:----------|
| **US-77** | En tant qu'utilisateur, je veux **une page de personnalisation de tableaux** (grille interactive : lignes, colonnes, fusions, styles, bordures, alignements, légendes) qui **génère du code LaTeX** (`tabular`, `tabularx`, `longtable`, `booktabs`) et **sauvegarde le modèle** dans un **dossier dédié `Tableau/`** du workspace, afin de pouvoir **rouvrir, modifier et réutiliser** mes tableaux ultérieurement, et d'**ajouter de nouveaux modèles depuis l'extérieur** (dépôt manuel de fichiers). | Utilisateur | 🟠 Should | ✅ Oui | Extension (module cœur Tableaux) | UI grille + générateur LaTeX + **FS Asset Repository** (`Tableau/*.tab.json` + `.tex` sidecar) + inclusions `\input{Tableau/...}` |
| **US-78** | En tant qu'utilisateur, je veux **une page de dessin (TikZ ou autre bibliothèque : PGFPlots, CircuiTikZ, Pstricks)** avec canvas interactif (formes, flèches, nœuds, labels, styles, calques), qui **génère le code de la bibliothèque choisie** et **sauvegarde le dessin** dans un **dossier dédié `TikZ/`** du workspace, afin de pouvoir **rouvrir et modifier les éléments graphiques** (aller-retour structurel) et d'**ajouter d'autres dessins depuis l'extérieur** (fichiers `.tikz` déposés manuellement). | Utilisateur | 🟠 Should | ✅ Oui | Extension (module cœur Dessins) | Canvas WebView + générateur TikZ/PGF + **FS Asset Repository** (`TikZ/*.tikz.json` + `.tikz` sidecar) + inclusions `\input{TikZ/...}` |

#### 🔍 Détails structurants pour US-77 (Tableaux)

**Format de fichier proposé** : `Tableau/<nom>.tab.json` (structure éditable) + `Tableau/<nom>.tex` (code LaTeX généré, régénérable).

```json
{
  "version": 1,
  "name": "resultats-experience",
  "environment": "tabularx",
  "width": "\\textwidth",
  "packages": ["booktabs", "multirow"],
  "header": [
    {"content": "Méthode", "align": "l", "bold": true},
    {"content": "Précision", "align": "c"},
    {"content": "Rappel", "align": "c"}
  ],
  "rows": [
    [{"content": "Baseline", "rowspan": 1, "colspan": 1}, {"content": "0.82"}, {"content": "0.79"}],
    [{"content": "Ours", "rowspan": 1, "colspan": 1, "bold": true}, {"content": "0.91"}, {"content": "0.88"}]
  ],
  "caption": "Résultats comparatifs",
  "label": "tab:results",
  "rules": {"top": "toprule", "mid": "midrule", "bottom": "bottomrule"}
}
```

**Workflow** :
1. Création / ouverture via la page Tableaux.
2. Édition visuelle (grille) ou édition JSON avancée.
3. Génération `\input{Tableau/resultats-experience}` (inséré au clic dans l'éditeur).
4. Recompilation automatique si le `.tab.json` change (FS watcher).
5. Dépôt externe de `.tab.json` → détecté et proposé dans la galerie.

---

#### 🔍 Détails structurants pour US-78 (Dessins)

**Format de fichier proposé** : `TikZ/<nom>.tikz.json` (modèle structurel) + `TikZ/<nom>.tikz` (code source généré).

```json
{
  "version": 1,
  "name": "schema-architecture",
  "library": "tikz",
  "packages": ["tikz", "positioning", "arrows.meta"],
  "canvas": {"width": 12, "height": 8, "unit": "cm"},
  "elements": [
    {"type": "node", "id": "A", "position": [2, 6], "text": "Client", "shape": "rectangle", "style": "draw, rounded corners"},
    {"type": "node", "id": "B", "position": [6, 6], "text": "Serveur", "shape": "rectangle", "style": "draw"},
    {"type": "arrow", "from": "A", "to": "B", "style": "-{Latex}", "label": "HTTP"}
  ],
  "styles": {"every node": "font=\\small"}
}
```

**Workflow** :
1. Création via canvas visuel (formes, flèches, nœuds).
2. Édition JSON avancée possible (power-users).
3. Génération `\input{TikZ/schema-architecture}` (ou environnement `tikzpicture` inline).
4. Recompilation automatique si le `.tikz.json` change.
5. Dépôt externe de `.tikz` / `.tikz.json` → détecté dans la galerie.
6. Support multi-bibliothèques : `tikz`, `pgfplots`, `circuitikz`, `pstricks` via un **trait `DrawingBackend`**.

---

#### 🏗️ Idée structurante associée : **Asset Repository**

Les dossiers `Tableau/` et `TikZ/` ne sont pas des cas isolés : ils illustrent un **patron d'architecture** réutilisable pour tout futur module (ex : `Bib/`, `Figures/`, `Glossaire/`).

| Aspect | Spécification |
|:-------|:--------------|
| **Localisation** | Sous-dossier du workspace (`<workspace>/Tableau/`, `<workspace>/TikZ/`) |
| **Format** | Sidecar JSON (structure éditable) + fichier texte généré (LaTeX/TikZ) |
| **Versionnage** | Champ `version` dans JSON pour migrations futures |
| **Détection** | FS watcher → index SQLite → galerie UI |
| **Extensibilité externe** | Tout fichier déposé manuellement est détecté et proposé |
| **Inclusion LaTeX** | `\input{Tableau/<nom>}` ou `\input{TikZ/<nom>}` inséré au clic |
| **Édition** | UI visuelle + édition JSON brute (mode avancé) |

Cette architecture d'**Asset Repository** est **extensible à l'infini** : chaque nouveau module (US-45, US-47, US-77, US-78, futures US) réutilise le même patron.

---

## 5. Idées Structurantes du Corps du Projet

| Idée Structurante | Rôle | Impact |
|:------------------|:-----|:-------|
| **1. Worker de compilation séparé** | Isoler Tectonic dans un sous-processus | 🔥 Critique |
| **2. Trait `Compiler` abstrait** | Interface commune (Tectonic, TeX Live, distant) | 🔑 Permet US-14 |
| **3. Trait `PdfRenderer` abstrait** | Backend PDF interchangeable | 🔑 `martensite` → `mupdf` → `oxpdf` |
| **4. Communication IPC Tauri structurée** | Commandes Rust ↔ Frontend typées | 🔥 Critique |
| **5. LSP comme service séparé** | Complétion/orthographe externalisées | 🔑 Multi-LSP |
| **6. Système de plugins (WASM/subprocess)** | IA, thèmes, outils tiers | 🔑 Extensibilité (US-12, US-15, US-76) |
| **7. Persistance SQLite multi-profil** | Utilisateurs, préférences, sessions | 🔑 US-13 |
| **8. Workspace = dossier OS** | Pas de "vault" propriétaire | 🔑 Interop Git/VS Code |
| **9. i18n + directionnalité dès le départ** | Pas ajouté "après coup" | 🔥 Critique arabe |
| **10. Cache local Tectonic + paquets** | Fonctionnement hors-ligne | 🔑 Autonomie |
| **11. Parser LaTeX unifié (tree-sitter-latex)** | Base commune outline/folding/refs/LSP | 🔥 Critique |
| **12. Index de projet persistant (SQLite)** | Cache labels, refs, macros, bib | 🔑 Scalabilité |
| **13. Système de snapshots + diff** | Version history sans Git | 🔑 Récupération |
| **14. Traits `BuildProfile` + `BuildHook`** | Chaîne compilation configurable | 🔑 CI/CD |
| **15. Binaire CLI séparé (`latexed-cli`)** | Réutilise cœur Rust pour scripting | 🔑 Testabilité |
| **16. Serveur HTTP local optionnel** | Partage, aperçu mobile | 🔑 Collaboration |
| **17. SDK de plugins documenté** | Écosystème tiers | 🔑 Effet réseau |
| **18. Format de session JSON standardisé** | Portable entre profils | 🔑 Reprise |
| **19. Asset Repository (Tableau/, TikZ/, ...)** | **Patron réutilisable** : sidecar JSON + fichier généré + FS watcher + galerie | 🔥 **Critique pour US-77/US-78 et futurs modules** |
| **20. Trait `DrawingBackend`** | Support TikZ/PGFPlots/CircuiTikZ/Pstricks | 🔑 Multi-bibliothèques (US-78) |

---

## 6. Roadmap par Phases

| Phase | Objectif | User Stories |
|:-----:|:---------|:-------------|
| **Phase 1 – MVP** | Éditeur + compile + preview + fichiers + auto-save + outline + erreurs cliquables + multi-fichiers | US-01, 02, 03, 04, 20, 25, 31, 39 |
| **Phase 2 – Confort & Modules** | SyncTeX + upload/download + i18n arabe + snippets + tabs + recherche + folding + paires + drag-drop + **Tableaux (US-77)** | US-05, 06, 07, 08, 17, 21, 28, 30, 32, 52, 57, **US-77** |
| **Phase 3 – Intelligence & Dessin** | LSP + orthographe + profils + équations + symboles + citations + thèmes + raccourcis + **Dessins (US-78)** | US-10, 11, 13, 26, 27, 45, 46, 49, 63, 64, **US-78** |
| **Phase 4 – Écosystème** | Git + snapshots + export + CLI + packages + SDK plugins + TikZ (base US-09) | US-41, 42, 59, 61, 73, 76, US-09 |
| **Phase 5 – Avancé** | Thumbnails + présentation + collaboration + cloud + accessibilité + templates | US-55, 56, 69 → 75, 65 |

---

## 7. Recommandations Prioritaires

### 🎯 Top 7 des US à intégrer dans le socle initial

1. **US-25 (outline)** — structure visuelle indispensable.
2. **US-31 (erreurs cliquables)** — gain de temps massif vs Overleaf.
3. **US-39 (multi-fichiers)** — tout vrai projet LaTeX est multi-fichiers.
4. **US-20 (auto-save + crash recovery)** — non négociable.
5. **US-76 (SDK plugins documenté)** — verrouille l'extensibilité dès le départ.
6. **US-77 (module Tableaux)** — très demandé, illustration parfaite de l'Asset Repository.
7. **US-78 (module Dessins)** — différenciateur fort vs Overleaf, illustration du trait `DrawingBackend`.

### 🏛️ Décisions architecturales à prendre tôt

- **Adopter tree-sitter-latex** comme parser unique (évite le refactoring).
- **Définir les traits `Compiler`, `PdfRenderer`, `BuildProfile`, `BuildHook`, `DrawingBackend`** avant d'écrire l'UI (permet l'extensibilité).
- **Créer le patron Asset Repository** dès US-77, puis le réutiliser pour US-78 et tous les futurs modules.
- **Documenter le format JSON des assets** (`*.tab.json`, `*.tikz.json`) dès la v1 — les utilisateurs externes doivent pouvoir en déposer.

---

## 8. Légende

| Symbole | Signification |
|:-------:|:--------------|
| 🔴 **Must** | Indispensable pour un MVP |
| 🟠 **Should** | Important, à inclure en v1.x |
| 🟡 **Could** | Nice-to-have, extensible |
| 🟢 **Won't v1** | Reporté, mais architecture doit le permettre |
| ✅ **Extensible** | Prévu pour être étendu sans refonte |
| ⚠️ **Partiel** | Extensible via abstraction mais pas trivial |
| 🔥 / 🔑 | Idées **critiques** / **structurantes** |
| 🏗️ **Asset Repository** | Patron réutilisable pour modules à fichiers persistants |

---

## 📎 Annexes — Conversion du document en PDF

**Via Pandoc** :
```bash
pandoc latex-editor-spec.md -o latex-editor-spec.pdf \
  --pdf-engine=xelatex \
  -V geometry:margin=2cm \
  -V mainfont="DejaVu Sans" \
  --toc --toc-depth=2
```

**Via Typora / Obsidian** : exporter directement en PDF (Ctrl+P → PDF).

**Via VS Code** : extension **Markdown PDF** ou **Markdown Preview Enhanced** → Export PDF.

---

**Fin du document — Version 1.0**  
*Prêt pour revue, découpage en tickets (Jira/Linear/GitHub Issues) et démarrage de la Phase 1.*

Souhaitez-vous que je produise **un découpage en tickets atomiques** (ex : pour chaque US, une série de tâches dev), ou que je détaille **le format JSON complet et le SDK** pour US-77/US-78 (schémas, validateurs, exemples) ?