# 🛠️ LaTeXed — Plan de Réalisation Détaillé vers la v1.0.0

**Document** : Plan d'exécution technique (Rust, application de bureau locale)
**Base** : « Document de Spécification — LaTeX Editor (Rust, Local) v1.0 » (US-01 → US-78)
**Rédigé le** : 5 décembre 2026
**Public** : équipe de développement, relecteurs techniques, responsable qualité
**Format** : Markdown unique, diagrammes en Mermaid (rendus par GitHub, GitLab, VS Code, Typora, Obsidian)

> **Comment lire ce document.** Les sections 1 et 2 sont les plus importantes : elles contiennent le résultat de la **vérification des dépendances** (certaines décisions de la spécification d'origine ne tiennent pas) et le **périmètre exact de la 1.0.0**. Les sections 3 à 9 détaillent la réalisation. Les sections 10 à 13 définissent ce qui doit être **testé, stable et prouvé** avant de publier.

---

## 📑 Table des matières

1. [Audit de la spécification : corrections obligatoires](#1-audit-de-la-spécification--corrections-obligatoires)
2. [Périmètre figé de la v1.0.0](#2-périmètre-figé-de-la-v100)
3. [Stack technique vérifiée (versions)](#3-stack-technique-vérifiée-versions)
4. [Architecture cible](#4-architecture-cible)
5. [Organisation du dépôt et conventions Rust](#5-organisation-du-dépôt-et-conventions-rust)
6. [Conception détaillée des composants](#6-conception-détaillée-des-composants)
7. [Modules Tableaux (US-77) et Dessins (US-78)](#7-modules-tableaux-us-77-et-dessins-us-78)
8. [Contrat IPC, i18n et RTL](#8-contrat-ipc-i18n-et-rtl)
9. [Planning par jalons](#9-planning-par-jalons)
10. [Stratégie de tests](#10-stratégie-de-tests)
11. [Critères de stabilité et portes qualité de la 1.0.0](#11-critères-de-stabilité-et-portes-qualité-de-la-100)
12. [Processus de release](#12-processus-de-release)
13. [Registre des risques](#13-registre-des-risques)
14. [Checklist finale Go / No-Go](#14-checklist-finale-go--no-go)
15. [Annexes](#15-annexes)

---

## 1. Audit de la spécification : corrections obligatoires

Chaque dépendance citée dans la spécification a été **interrogée sur l'index crates.io et le registre npm le 5 décembre 2026** (version stable la plus récente non retirée, nombre de téléchargements, description officielle). Plusieurs choix doivent être corrigés **avant** d'écrire la moindre ligne de code.

### 1.1 Tableau des écarts

| # | Élément de la spec | Constat vérifié | Gravité | Décision pour la 1.0.0 |
|:-:|:-------------------|:----------------|:-------:|:-----------------------|
| 1 | `martensite-pdf` « aperçu PDF 100 % Rust » | La crate (v0.22.0, 253 téléchargements) se décrit elle-même comme un **contrat** (trait de rasterisation) avec un **backend de document vide pour les tests**. Ce n'est **pas** un moteur de rendu. | 🔴 Bloquant | **Ne pas l'utiliser** comme moteur. Aperçu via **PDF.js** (WebView). Le trait `PdfRenderer` reste côté Rust pour les miniatures futures. |
| 2 | `oxpdf-render` | v0.0.0 affichée comme version max, historique de versions incohérent (versions retirées), 58 téléchargements. Trop jeune. | 🔴 Bloquant | Écarté pour la 1.0. Candidat à réévaluer en 1.2 derrière le trait `PdfRenderer`. |
| 3 | `TeXquill` (LSP) | v1.0.0 publiée fin octobre 2026, **14 téléchargements**. Aucune maturité démontrée. | 🟠 Majeur | LSP = **`texlab` 4.3.2** (≈ 19 000 téléchargements, mature), hors périmètre 1.0 (livré en 1.1). TeXquill reste substituable via le même client LSP. |
| 4 | Profils pdflatex / xelatex / lualatex (US-33) et choix TeX Live (US-14) | **Tectonic est un moteur dérivé de XeTeX** : il ne fournit ni pdfTeX ni LuaTeX. | 🟠 Majeur | 1.0 : **un seul moteur (Tectonic/XeTeX)**. Les profils multi-moteurs nécessitent une distribution TeX Live externe → **1.1** via une 2ᵉ implémentation du trait `Compiler` (`latexmk`). |
| 5 | « Tectonic en worker subprocess, interrompable » | Faisable en **tuant le processus** (et son arbre). Pas d'annulation « douce » dans le moteur. | 🟡 Mineur | Annulation = kill de l'arbre de processus + nettoyage du répertoire de build. |
| 6 | Fonctionnement « hors-ligne » (idée n°10) | Tectonic récupère les fichiers de support depuis un **bundle distant à la première utilisation**, puis les met en cache. | 🟠 Majeur | Étape de **premier lancement** : préchauffage du cache (document de test) avec progression et message clair ; mode « cache pré-rempli » pour l'installateur hors-ligne à évaluer en M2. |
| 7 | `tree-sitter-latex` (parser unique, « 🔥 critique ») | Crate v0.1.0, publiée en février 2025, ≈ 1 750 téléchargements. Grammaire « résiliente » mais jeune. | 🟠 Majeur | **Spike obligatoire en M0** sur un corpus de 30 documents réels. Un **parser de repli** (scanner léger de commandes) est conçu derrière le même trait `LatexSyntax`. |
| 8 | `tauri-specta` pour typer l'IPC | La version **stable (1.0.2)** ne concerne que Tauri v1. Pour Tauri v2 seules des **release candidates** (2.0.0-rc.29) existent. | 🟠 Majeur | Pas de RC en 1.0. Génération des types TypeScript avec **`ts-rs` 12.0.1** (stable) + enveloppe `invoke` maison. |
| 9 | `wasmtime` pour les plugins | Stable : **48.0.11** (MSRV Rust 1.95.0) ; une 52.0.0-rc existe. Le SDK de plugins ne peut pas être gelé sans avoir été éprouvé. | 🟠 Majeur | **Hôte de plugins reporté en 1.1.** La 1.0 publie les **points d'extension Rust** (traits) et un **RFC du manifeste de plugin** marqué *expérimental*. |
| 10 | `i18n-rs` | Nom non confirmé comme crate de référence. | 🟡 Mineur | Côté Rust : **`rust-i18n` 4.2.4** (vérifié). Catalogues JSON partagés avec le frontend. |
| 11 | US-78 « rouvrir et modifier les éléments graphiques » pour tout `.tikz` déposé de l'extérieur | Le TikZ arbitraire **ne peut pas être converti fidèlement** en modèle structurel (langage Turing-complet, macros). | 🟠 Majeur | `*.tikz.json` = **modèle structuré éditable**. Un `.tikz` externe seul est importé comme **asset opaque** (édition texte + aperçu), jamais « détruit » par une régénération. |
| 12 | Périmètre : 78 User Stories dans la même version | Irréaliste pour une 1.0 stable et testée. | 🔴 Bloquant | Périmètre figé en §2. Le reste est planifié en 1.1 / 1.2 / 1.3. |
| 13 | Rendu des miniatures et du PDF | `mupdf` (FFI C, licence copyleft forte) et `pdfium-render` (binaire externe) existent mais alourdissent la distribution et la licence. | 🟡 Mineur | Miniatures = **PDF.js** (gratuit dans la WebView). Aucune dépendance FFI PDF en 1.0. |

### 1.2 Décisions d'architecture consécutives (ADR courts)

- **ADR-001 — Aperçu PDF** : PDF.js (Apache-2.0, `pdfjs-dist` 6.5.438) dans la WebView. *Raison* : sélection de texte, recherche, zoom, miniatures et accessibilité « gratuits » ; zéro FFI. *Conséquence* : SyncTeX est calculé côté Rust, les coordonnées sont transmises au viewer.
- **ADR-002 — Moteur de compilation** : Tectonic, exécuté comme **processus enfant** (`tectonic -X compile`), derrière le trait `Compiler`. L'intégration par bibliothèque (`tectonic` 0.17.0 en dépendance Rust) est écartée en 1.0 : elle impose de compiler HarfBuzz/ICU/FreeType/fontconfig dans notre build et augmente fortement la complexité CI.
- **ADR-003 — Types IPC** : `ts-rs` + `serde`. Aucune dépendance RC.
- **ADR-004 — Formats de fichiers = API publique** : `*.tab.json` et `*.tikz.json` suivent SemVer. Le schéma v1 est **gelé** à la 1.0.0 ; toute évolution passe par une migration testée.
- **ADR-005 — Pas de télémétrie réseau** : l'application est « 100 % locale ». Les rapports de crash sont des **archives locales** que l'utilisateur choisit d'envoyer.

---

## 2. Périmètre figé de la v1.0.0

### 2.1 Principe

La 1.0.0 n'est pas « tout le backlog », c'est **un sous-ensemble parfaitement stable**, testé sur les 3 systèmes d'exploitation, sans perte de données. Tout ce qui n'est pas listé ci-dessous est **hors périmètre** (mais l'architecture le permet).

### 2.2 Fonctionnalités **incluses** en 1.0.0

| Bloc | User Stories | Remarque de réalisation |
|:-----|:-------------|:------------------------|
| Édition | US-01 (CodeMirror), US-17 (snippets), US-21 (onglets + restauration), US-24 (pliage), US-52 (surlignage des paires) | Pas de Vim/Emacs, pas de multi-curseurs avancés (1.1) |
| Compilation | US-02, US-31 (erreurs cliquables), US-32 (auto-compile), US-61 (CLI `latexed-cli build`) | **Moteur unique Tectonic** |
| Aperçu | US-03, US-05 (SyncTeX bidirectionnel), US-55 (miniatures) | Via PDF.js |
| Fichiers & projets | US-04, US-06 (import/export `.zip`, images), US-20 (auto-save + crash recovery), US-28 (ouverture rapide), US-30 (recherche multi-fichiers), US-39 (multi-fichiers + fichier maître), US-43 (backups locaux), US-57 (glisser-déposer d'images) | |
| Navigation | US-25 (outline) | Alimenté par `LatexSyntax` |
| Internationalisation | US-07 (UI arabe RTL), US-08 (rédaction arabe BiDi) | Catalogues **fr / en / ar** |
| Profil | US-13 (version allégée : préférences + projets récents) | SQLite, 1 profil local par session OS |
| Apparence | US-64 (clair / sombre) | Thèmes personnalisés : 1.1 |
| **Module Tableaux** | **US-77** | Asset Repository complet |
| **Module Dessins** | **US-78 (backend TikZ uniquement)** | Trait `DrawingBackend` livré ; PGFPlots / CircuiTikZ / PSTricks en 1.1 |

### 2.3 Fonctionnalités **reportées**

| Version | Contenu | Raison du report |
|:-------:|:--------|:-----------------|
| **1.1** | LSP `texlab` (US-10, 26, 27), orthographe `harper` (US-11), équations MathLive + symboles (US-45, 46), citations `.bib` (US-49), profils de compilation multi-moteurs (US-14, 33), Vim/Emacs (US-18), thèmes JSON (US-64 complet), raccourcis personnalisés (US-63), PGFPlots/CircuiTikZ/PSTricks (US-78) | Dépendent de la stabilité du socle 1.0 |
| **1.2** | Hôte de plugins WASM + SDK (US-15, US-76, US-12 IA), Git (US-41), snapshots/diff (US-35, 42), export Pandoc (US-59), packages manquants (US-73), linter / formatage (US-36, 37) | Le SDK ne se gèle qu'après usage réel |
| **1.3+** | Collaboration (US-69 → 71), cloud (US-75), PDF/A (US-62), dictée (US-67), terminal (US-38), Pomodoro (US-68), présentation (US-56) | Valeur secondaire |

### 2.4 Critères d'acceptation (Given / When / Then) des fonctionnalités critiques

| US | Critère mesurable |
|:--:|:------------------|
| **US-20** | *Étant donné* un document modifié et non enregistré, *quand* le processus est tué brutalement (`kill -9`, coupure d'alimentation simulée), *alors* à la réouverture au plus **les 2 dernières secondes** de frappe sont perdues et **le fichier sur disque n'est jamais corrompu** (écriture atomique). |
| **US-31** | *Étant donné* une erreur `Undefined control sequence` à la ligne 42 de `chap2/intro.tex` inclus par `\input`, *quand* l'utilisateur clique sur l'erreur, *alors* le bon fichier s'ouvre, curseur ligne 42, en moins de 200 ms. |
| **US-39** | *Étant donné* un dossier contenant plusieurs `.tex`, *quand* l'utilisateur ouvre un fichier non racine, *alors* la racine est détectée (`\documentclass`) ou configurable, et la compilation s'effectue depuis la racine. |
| **US-05** | *Étant donné* un PDF compilé avec SyncTeX, *quand* l'utilisateur fait Ctrl+clic dans le PDF, *alors* l'éditeur saute à la bonne ligne (tolérance ±1 ligne sur le corpus de référence) et inversement. |
| **US-08** | *Étant donné* un document arabe (XeTeX, `polyglossia`/`bidi`, police Naskh embarquée), *alors* le PDF produit contient du texte arabe correctement ordonné et lié, **vérifié par extraction de texte** sur le corpus. |
| **US-07** | *Étant donné* la langue « ar », *alors* 100 % de la mise en page de l'UI est en RTL, **aucune clé de traduction manquante**, captures d'écran de référence validées. |
| **US-77** | *Étant donné* un `*.tab.json` valide, *quand* il est ouvert, modifié dans la grille puis sauvegardé, *alors* le `.tex` généré est **déterministe** (même entrée → mêmes octets), les champs inconnus du JSON sont **préservés**, et le document compile. |
| **US-78** | *Mêmes exigences* pour `*.tikz.json` ; un `.tikz` déposé sans JSON est affiché dans la galerie comme **opaque** et n'est **jamais réécrit**. |

---

## 3. Stack technique vérifiée (versions)

> Versions les plus récentes **stables** (hors pré-versions) relevées le 5 décembre 2026. Elles sont **épinglées** dans `Cargo.lock` / `pnpm-lock.yaml`. La compatibilité mutuelle est validée en M0 (`cargo tree -d`, `cargo build` sur 3 OS).

### 3.1 Rust (backend, CLI, bibliothèques)

| Rôle | Crate | Version | MSRV / remarque |
|:-----|:------|:-------:|:----------------|
| Shell applicatif | `tauri` | **2.13.0** | MSRV 1.92 |
| Build Tauri | `tauri-build` | 2.8.0 | |
| Base de données | `rusqlite` (feature `bundled`) | **0.43.0** | MSRV 1.89 ; SQLite embarquée |
| Alternative écartée | `sqlx` | 0.9.1 | Écartée : surcoût async inutile pour une base locale |
| Surveillance FS | `notify` | **9.0.0** | MSRV 1.91 |
| Anti-rebond FS | `notify-debouncer-full` | 0.8.0 | Vérifier la compatibilité avec `notify` 9 en M0 |
| Parsing | `tree-sitter` | 0.27.2 | |
| Grammaire LaTeX | `tree-sitter-latex` | 0.1.0 | **Spike M0 + repli** (cf. §1) |
| Sérialisation | `serde` / `serde_json` | 1.0.229 / 1.0.154 | |
| Schémas JSON | `schemars` / `jsonschema` | 1.2.3 / 0.64.1 | Génération + validation des assets |
| Types TS | `ts-rs` | **12.0.1** | |
| Async | `tokio` | 1.54.1 | |
| Erreurs | `thiserror` / `anyhow` | 2.0.21 / 1.0.105 | `thiserror` dans les libs, `anyhow` dans les binaires |
| Journalisation | `tracing` / `tracing-subscriber` | 0.1.44 / 0.3.23 | |
| CLI | `clap` | 4.6.10 | |
| Recherche multi-fichiers | `ignore`, `grep-regex`, `grep-searcher` | 0.4.35 / 0.1.15 / 0.1.18 | Briques de ripgrep |
| Recherche floue | `nucleo` | 0.5.0 | (alternative : `fuzzy-matcher` 0.3.7) |
| Diff | `similar` | 3.2.1 | |
| Hash | `blake3` | 1.8.9 | Empreintes d'assets, cache |
| Fichiers temporaires | `tempfile` | 3.27.0 | Écriture atomique |
| Répertoires OS | `directories` | 6.0.0 | |
| Dialogues natifs | `rfd` | 0.18.0 | |
| ZIP | `zip` | 9.9.0 | Import/export de projets |
| i18n backend | `rust-i18n` | 4.2.4 | |
| BiDi (utilitaires) | `unic-bidi` | 0.9.0 | Tests et sanitisation d'affichage |
| Lecture PDF pour tests | `lopdf` | 0.48.0 | Extraction de texte/pages dans les tests |
| Bibliographie (1.1) | `biblatex` | 0.12.0 | |
| Orthographe (1.1) | `harper-core` / `harper-ls` | 3.2.0 / 3.2.0 | |
| LSP (1.1) | `texlab` (binaire) / `lsp-types` | 4.3.2 / 0.97.0 | |
| Plugins (1.2) | `wasmtime` | 48.0.11 | MSRV 1.95 |
| Git (1.2) | `git2` | 0.21.0 | (0.22 est en RC) |
| Serveur local (1.3) | `axum` | 0.8.9 | |

**Outillage de qualité Rust** : `proptest` 1.12.0, `insta` 1.49.0, `criterion` 0.8.2, `cargo-fuzz` 0.13.2, `cargo-nextest` 0.9.152, `cargo-deny` 0.22.3, `cargo-audit` 0.23.0.

**Chaîne d'outils Rust épinglée** : `1.95.0` (satisfait le MSRV le plus élevé de la liste, y compris `wasmtime`). Fichier `rust-toolchain.toml` en §5.

### 3.2 Frontend (npm)

| Rôle | Paquet | Version |
|:-----|:-------|:-------:|
| UI | `svelte` (SPA + Vite, **sans SvelteKit**) | 5.60.2 |
| Bundler | `vite` | 8.4.1 |
| Langage | `typescript` | 7.0.2 (⚠️ voir note) |
| Éditeur | `codemirror` 6.0.2, `@codemirror/state` 6.7.6, `@codemirror/view` 6.44.2, `@codemirror/language` 6.13.1, `@codemirror/autocomplete` 6.20.4, `@codemirror/lint` 6.9.8 | |
| Aperçu PDF | `pdfjs-dist` | 6.5.438 |
| API Tauri | `@tauri-apps/api` / `@tauri-apps/cli` | 2.13.0 / 2.13.0 |
| Plugins Tauri | `@tauri-apps/plugin-dialog` / `plugin-fs` | 2.9.0 / 2.8.0 |
| Tests unitaires | `vitest` | 5.1.2 |
| Tests e2e / visuels | `@playwright/test` | 1.65.2 |
| Équations (1.1) | `mathlive` 0.111.4, `katex` 0.19.1 | |
| Vim (1.1) | `@replit/codemirror-vim` | 6.4.0 |

> ⚠️ **Note TypeScript 7** : version majeure récente. En M0, valider `svelte-check` et la chaîne de build avec elle ; en cas d'incompatibilité, **épingler la dernière 5.x**. La décision est consignée dans l'ADR-006 avant la fin du jalon M0.

---

## 4. Architecture cible

### 4.1 Vue d'ensemble

```mermaid
flowchart TB
  subgraph FE["Frontend — WebView Tauri (Svelte 5 + Vite)"]
    ED["Éditeur CodeMirror 6<br/>(BiDi, pliage, snippets)"]
    PV["Aperçu PDF.js<br/>(miniatures, SyncTeX)"]
    TB["Page Tableaux<br/>(grille interactive)"]
    DR["Page Dessins<br/>(canvas TikZ)"]
    UI["Outline · Explorateur · Palette · Journal d'erreurs"]
  end

  subgraph BE["Backend Rust — processus Tauri"]
    IPC["Couche IPC typée<br/>(commandes + événements)"]
    PRJ["latexed-project<br/>(workspace, racine, session)"]
    FS["latexed-fs<br/>(écriture atomique, watcher, jail de chemins)"]
    IDX["latexed-index<br/>(SQLite)"]
    SYN["latexed-syntax<br/>(tree-sitter + repli)"]
    BLD["latexed-build<br/>(trait Compiler, log, SyncTeX)"]
    AST["latexed-assets<br/>(Asset Repository)"]
    DRW["latexed-draw<br/>(trait DrawingBackend)"]
    I18["latexed-i18n"]
  end

  subgraph EXT["Processus externes"]
    TEC["tectonic (sidecar)"]
    CLI["latexed-cli (binaire séparé)"]
  end

  OS[("Workspace sur disque<br/>projet/, Tableau/, TikZ/")]

  FE <-->|"invoke / events (JSON)"| IPC
  IPC --> PRJ & BLD & AST & IDX
  PRJ --> FS
  FS <--> OS
  AST --> FS
  AST --> DRW
  IDX --> SYN
  BLD -->|"spawn + kill"| TEC
  TEC <--> OS
  CLI --> PRJ & BLD & AST
```

### 4.2 Règle de dépendances (non négociable)

```mermaid
flowchart LR
  core["latexed-core<br/>(types, erreurs, ids)"]
  fs["latexed-fs"]
  syntax["latexed-syntax"]
  index["latexed-index"]
  build["latexed-build"]
  assets["latexed-assets"]
  draw["latexed-draw"]
  i18n["latexed-i18n"]
  project["latexed-project"]
  app["latexed-app (Tauri)"]
  cli["latexed-cli"]

  fs --> core
  syntax --> core
  index --> core
  index --> syntax
  build --> core
  build --> fs
  draw --> core
  assets --> core
  assets --> fs
  assets --> draw
  project --> fs & index & build & assets & syntax
  app --> project & i18n
  cli --> project
```

**Règles** :
1. `latexed-core` ne dépend **d'aucune** autre crate du projet ni de Tauri.
2. **Aucune** crate sauf `latexed-app` ne dépend de `tauri`. Toute la logique métier est testable sans interface et utilisable par la CLI.
3. Les flèches ne remontent jamais ; un test CI (`cargo metadata` + script `xtask check-deps`) échoue si une dépendance interdite apparaît.

### 4.3 Cycle de compilation

```mermaid
sequenceDiagram
  autonumber
  participant U as Utilisateur
  participant E as Éditeur (frontend)
  participant A as latexed-app (IPC)
  participant P as latexed-project
  participant B as latexed-build
  participant T as tectonic (processus)
  U->>E: Ctrl+S (ou auto-compile)
  E->>A: save_file(path, content)
  A->>P: écriture atomique
  P-->>A: OK (hash)
  A->>B: request_compile(root, profil)
  Note over B: File « dernier gagnant » :<br/>annule le build en cours si nouveau
  B->>T: spawn: tectonic -X compile root.tex --synctex --keep-logs --outdir …
  T-->>B: stdout/stderr (flux)
  B-->>E: événement compile://progress
  T-->>B: code de sortie + PDF + .synctex.gz + log
  B->>B: parse du log → diagnostics (fichier, ligne, message)
  B-->>E: événement compile://finished {diagnostics, pdf_path}
  E->>E: rechargement PDF.js + marqueurs d'erreurs
```

### 4.4 Machine à états d'un build

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Debouncing: sauvegarde / changement FS
  Debouncing --> Debouncing: nouveau changement (< 400 ms)
  Debouncing --> Running: délai écoulé
  Running --> Running: nouvelle demande → annule et relance
  Running --> Succeeded: code 0
  Running --> Failed: code ≠ 0 / erreurs
  Running --> Cancelled: kill de l'arbre de processus
  Succeeded --> Idle
  Failed --> Idle
  Cancelled --> Debouncing
```

---

## 5. Organisation du dépôt et conventions Rust

### 5.1 Arborescence

```text
latexed/
├── Cargo.toml                  # workspace
├── rust-toolchain.toml         # chaîne épinglée 1.95.0
├── deny.toml                   # licences, vulnérabilités, doublons
├── .github/workflows/          # ci.yml, release.yml, nightly-fuzz.yml
├── xtask/                      # tâches : check-deps, check-i18n, gen-types, gen-schemas
├── crates/
│   ├── latexed-core/
│   ├── latexed-fs/
│   ├── latexed-syntax/
│   ├── latexed-index/
│   ├── latexed-build/
│   ├── latexed-draw/
│   ├── latexed-assets/
│   ├── latexed-i18n/
│   ├── latexed-project/
│   └── latexed-cli/            # binaire `latexed-cli`
├── app/
│   ├── src-tauri/              # crate latexed-app (Tauri 2)
│   └── ui/                     # Svelte 5 + Vite
├── locales/                    # fr.json · en.json · ar.json (partagés Rust + UI)
├── schemas/                    # tab.v1.schema.json, tikz.v1.schema.json (générés + versionnés)
├── tests/
│   ├── corpus/                 # documents LaTeX de référence (voir §10.3)
│   ├── golden/                 # sorties attendues (.tex générés, diagnostics JSON)
│   └── e2e/                    # Playwright / WebDriver
└── docs/                       # ADR, format des assets, guide contributeur
```

### 5.2 `rust-toolchain.toml`

```toml
[toolchain]
channel = "1.95.0"
profile = "minimal"
components = ["rustfmt", "clippy", "llvm-tools-preview"]
```

### 5.3 `Cargo.toml` racine (extrait)

```toml
[workspace]
resolver = "3"
members = ["crates/*", "app/src-tauri", "xtask"]

[workspace.package]
edition = "2024"
rust-version = "1.95"
license = "MIT OR Apache-2.0"   # à confirmer avec la revue des licences (§12.4)

[workspace.dependencies]
tauri            = { version = "2.13", default-features = false }
rusqlite         = { version = "0.43", features = ["bundled"] }
notify           = "9.0"
notify-debouncer-full = "0.8"
serde            = { version = "1.0", features = ["derive"] }
serde_json       = "1.0"
schemars         = "1.2"
jsonschema       = "0.64"
ts-rs            = { version = "12.0", features = ["serde-compat"] }
thiserror        = "2.0"
anyhow           = "1.0"
tracing          = "0.1"
tracing-subscriber = "0.3"
tokio            = { version = "1.54", features = ["rt-multi-thread", "macros", "process", "sync", "time"] }
clap             = { version = "4.6", features = ["derive"] }
blake3           = "1.8"
tempfile         = "3.27"
similar          = "3.2"
tree-sitter      = "0.27"
tree-sitter-latex = "0.1"
ignore           = "0.4"
grep-regex       = "0.1"
grep-searcher    = "0.1"
nucleo           = "0.5"
zip              = "9.9"
rust-i18n        = "4.2"
# dev
proptest = "1.12"
insta    = { version = "1.49", features = ["json", "yaml"] }
criterion = "0.8"

[workspace.lints.rust]
unsafe_code = "forbid"          # exceptions explicites par crate, documentées
missing_docs = "warn"

[workspace.lints.clippy]
all = { level = "deny", priority = -1 }
pedantic = { level = "warn", priority = -1 }
unwrap_used = "deny"
expect_used = "warn"
panic = "deny"
indexing_slicing = "warn"
dbg_macro = "deny"
todo = "deny"
```

> ℹ️ `features` exacts des dépendances (ex. `tauri`) à compléter selon les plugins retenus. Chaque crate hérite via `[lints] workspace = true`.

### 5.4 Conventions obligatoires

| Domaine | Règle |
|:--------|:------|
| **Erreurs** | `thiserror` dans les bibliothèques (enum par crate) ; `anyhow` uniquement dans `latexed-cli`, `xtask`, `latexed-app`. **Aucun `unwrap()` / `panic!` hors tests** (lint `deny`). |
| **Panics** | Le `panic = abort` n'est **pas** utilisé ; un `panic::set_hook` écrit un rapport de crash local et l'UI affiche une récupération de session. |
| **Chemins** | Tout chemin venant du frontend passe par `WorkspaceRoot::resolve` (§6.1). Interdiction d'ouvrir un `PathBuf` brut reçu par IPC. |
| **Texte** | UTF-8 strict à la lecture ; détection BOM ; fins de ligne préservées (on ne normalise jamais silencieusement). |
| **Async** | `tokio` uniquement dans `latexed-build`, `latexed-project`, `latexed-app`. Les crates de logique pure restent **synchrones**. |
| **Journal** | `tracing` avec niveaux ; fichiers rotatifs dans le dossier de données utilisateur ; **aucun contenu de document** dans les journaux. |
| **`unsafe`** | Interdit (`forbid`). Toute exception exige un ADR et un test Miri/sanitizer. |
| **Revue** | Toute PR : 1 relecteur minimum, CI verte, tests ajoutés, entrée de CHANGELOG pour tout changement visible. |
| **Commits** | Conventional Commits ; SemVer pour les crates publiées et pour l'application. |

### 5.5 Pipeline CI (GitHub Actions — description)

```mermaid
flowchart LR
  A[push / PR] --> B[fmt + clippy -D warnings]
  B --> C[cargo deny + cargo audit]
  C --> D[xtask: check-deps · check-i18n · schemas à jour]
  D --> E[cargo nextest — matrice Win / Linux / macOS]
  E --> F[tests de propriété + snapshots]
  F --> G[build front + vitest]
  G --> H[tests d'intégration compilation — tectonic installé]
  H --> I[e2e Playwright + captures LTR/RTL]
  I --> J[couverture + rapport]
  J --> K{Tout vert ?}
  K -->|oui| L[merge autorisé]
  K -->|non| M[blocage]
```

Tâches nocturnes : `cargo fuzz` (15 min par cible), benchmarks `criterion` avec comparaison à la base de référence, soak test (§10.8).

---

## 6. Conception détaillée des composants

> Les extraits de code sont des **squelettes d'architecture** : ils fixent les signatures, les invariants et les cas limites à couvrir par les tests. Ils doivent être compilés et complétés en suivant le plan de tests associé.

### 6.1 `latexed-fs` — écriture atomique, jail de chemins, watcher

**Objectifs** : ne jamais corrompre un fichier, ne jamais sortir du workspace, ne jamais déclencher de boucle de recompilation par nos propres écritures.

```rust
// crates/latexed-fs/src/atomic.rs
use std::{io::{self, Write}, path::Path};

/// Écrit `bytes` dans `path` de façon atomique :
/// fichier temporaire dans le *même* dossier → fsync → rename.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let dir = path.parent().ok_or_else(|| {
        io::Error::new(io::ErrorKind::InvalidInput, "chemin sans dossier parent")
    })?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;                 // données sur disque
    tmp.persist(path).map_err(|e| e.error)?;   // rename atomique / remplacement
    #[cfg(unix)]
    std::fs::File::open(dir)?.sync_all()?;     // durabilité du rename
    Ok(())
}
```

```rust
// crates/latexed-fs/src/jail.rs
use std::path::{Component, Path, PathBuf};

#[derive(Debug, thiserror::Error)]
pub enum FsError {
    #[error("chemin hors du workspace")]
    Escape,
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

/// Racine de workspace canonique ; seule porte d'entrée des chemins externes.
pub struct WorkspaceRoot { root: PathBuf }

impl WorkspaceRoot {
    pub fn open(root: &Path) -> Result<Self, FsError> {
        Ok(Self { root: root.canonicalize()? })
    }

    /// Résout un chemin *relatif* fourni par l'UI.
    pub fn resolve(&self, rel: &str) -> Result<PathBuf, FsError> {
        let rel = Path::new(rel);
        let suspicious = rel.is_absolute()
            || rel.components().any(|c| matches!(c, Component::ParentDir | Component::Prefix(_)));
        if suspicious { return Err(FsError::Escape); }

        let joined = self.root.join(rel);
        // Canonicalise le plus long ancêtre existant (défense contre les liens symboliques).
        let mut probe: &Path = &joined;
        while !probe.exists() {
            probe = probe.parent().ok_or(FsError::Escape)?;
        }
        if !probe.canonicalize()?.starts_with(&self.root) { return Err(FsError::Escape); }
        Ok(joined)
    }
}
```

**Watcher** (`notify` + `notify-debouncer-full`) — comportement requis :

| Exigence | Mécanisme |
|:---------|:----------|
| Anti-rebond | 300 ms ; regroupement des événements d'un même chemin |
| **Suppression des échos** de nos propres écritures | Table `HashMap<PathBuf, (Blake3Hash, Instant)>` : une modification dont le hash correspond à une écriture récente (< 2 s) est ignorée |
| Sauvegardes « rename » des éditeurs externes (Vim, VS Code) | Traiter `Create`/`Rename` comme une modification du chemin cible |
| Dossiers ignorés | `.git/`, `node_modules/`, `.latexed/build/`, fichiers auxiliaires `*.aux *.log *.synctex.gz` |
| Limites système (inotify) | Détecter l'erreur, repasser en **scan périodique** (5 s) et avertir l'utilisateur |
| Chemins Windows | Insensibilité à la casse, séparateurs `\`, chemins longs (`\\?\`) |
| Montages réseau / cloud | Pas de garantie d'événements : bouton « Rafraîchir » + scan à la prise de focus |

**Tests de `latexed-fs`** : voir §10.2 (propriétés : `resolve` ne sort jamais de la racine, quelle que soit l'entrée ; test de crash par processus enfant tué en pleine écriture ; boucle de watcher sans écho).

### 6.2 `latexed-syntax` — parser unique avec repli

```rust
// crates/latexed-syntax/src/lib.rs
pub struct OutlineItem {
    pub kind: OutlineKind,       // Part, Chapter, Section, SubSection, Label, Figure, Table…
    pub title: String,
    pub range: ByteRange,        // plage dans le texte source
    pub line: u32,
    pub children: Vec<OutlineItem>,
}

pub struct Include { pub target: String, pub kind: IncludeKind /* Input, Include, Subfile */, pub range: ByteRange }

pub trait LatexSyntax: Send + Sync {
    fn outline(&self, src: &str) -> Vec<OutlineItem>;
    fn includes(&self, src: &str) -> Vec<Include>;
    fn labels(&self, src: &str) -> Vec<LabelDef>;
    fn refs(&self, src: &str) -> Vec<LabelRef>;
    fn env_pairs(&self, src: &str) -> Vec<EnvPair>;      // begin/end pour pliage et surlignage
    fn is_root_document(&self, src: &str) -> bool;       // contient \documentclass
}

pub struct TreeSitterSyntax { /* tree-sitter-latex */ }
pub struct LightSyntax { /* scanner léger : repli et référence de comparaison */ }
```

**Stratégie de robustesse** : le texte d'un utilisateur est **souvent invalide en cours de frappe**. Le parseur doit :
- ne **jamais** paniquer (cible de fuzzing) ;
- fournir un résultat **partiel** pour une accolade ouverte ou un environnement non fermé ;
- être **incrémental** (réutiliser l'arbre précédent via `tree.edit`) pour tenir le budget de latence (§11.3) ;
- ignorer les commandes dans les commentaires (`%`) et les environnements `verbatim`/`lstlisting`.

**Spike M0 (critère de décision)** : sur 30 documents réels, `TreeSitterSyntax` doit retrouver ≥ 98 % des sections/labels/inputs identifiés par `LightSyntax` + vérification manuelle d'un échantillon ; sinon `LightSyntax` devient l'implémentation par défaut de la 1.0 et le tree-sitter reste optionnel.

### 6.3 `latexed-index` — SQLite

**Réglages à l'ouverture** : `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;`. Migrations par `PRAGMA user_version`, chacune testée (base vide → N, base N-1 → N, base corrompue → reconstruction depuis le disque).

```sql
-- migration 1
CREATE TABLE profile (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL UNIQUE,
  locale        TEXT NOT NULL DEFAULT 'fr',
  theme         TEXT NOT NULL DEFAULT 'system',
  settings_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE recent_project (
  id          INTEGER PRIMARY KEY,
  profile_id  INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
  path        TEXT NOT NULL,
  opened_at   INTEGER NOT NULL,
  UNIQUE(profile_id, path)
);
CREATE TABLE file_index (
  id          INTEGER PRIMARY KEY,
  project_id  INTEGER NOT NULL,
  rel_path    TEXT NOT NULL,
  hash        BLOB NOT NULL,          -- blake3
  mtime_ns    INTEGER NOT NULL,
  is_root     INTEGER NOT NULL DEFAULT 0,
  UNIQUE(project_id, rel_path)
);
CREATE TABLE symbol (                  -- labels, sections, macros
  id          INTEGER PRIMARY KEY,
  file_id     INTEGER NOT NULL REFERENCES file_index(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  name        TEXT NOT NULL,
  line        INTEGER NOT NULL
);
CREATE INDEX idx_symbol_name ON symbol(name);
CREATE TABLE asset (                   -- Asset Repository (§7.1)
  id          INTEGER PRIMARY KEY,
  project_id  INTEGER NOT NULL,
  kind        TEXT NOT NULL,          -- 'table' | 'tikz'
  name        TEXT NOT NULL,
  model_path  TEXT NOT NULL,
  out_path    TEXT NOT NULL,
  model_hash  BLOB NOT NULL,
  out_hash    BLOB NOT NULL,          -- hash du .tex généré, pour détecter une édition manuelle
  status      TEXT NOT NULL,          -- 'ok' | 'invalid' | 'opaque' | 'out_modified'
  UNIQUE(project_id, kind, name)
);
CREATE TABLE session (                 -- US-20 / US-21
  profile_id  INTEGER NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
  project_path TEXT NOT NULL,
  state_json  TEXT NOT NULL,          -- onglets, curseurs, plis, panneau actif
  saved_at    INTEGER NOT NULL,
  PRIMARY KEY(profile_id, project_path)
);
```

**Principe cardinal** : l'index est un **cache reconstructible**. Le disque est la source de vérité ; si la base est absente ou corrompue, elle est recréée sans perte pour l'utilisateur.

### 6.4 `latexed-build` — compilation

#### Trait `Compiler` (objet-sûr, synchrone, exécuté dans une tâche bloquante)

```rust
// crates/latexed-build/src/compiler.rs
use std::{path::PathBuf, sync::{atomic::{AtomicBool, Ordering}, Arc}};

#[derive(Clone, Default)]
pub struct CancelToken(Arc<AtomicBool>);
impl CancelToken {
    pub fn cancel(&self) { self.0.store(true, Ordering::SeqCst); }
    pub fn is_cancelled(&self) -> bool { self.0.load(Ordering::SeqCst) }
}

pub struct CompileRequest {
    pub root_file: PathBuf,        // fichier maître (déjà résolu par le jail)
    pub workdir: PathBuf,          // = dossier du fichier maître
    pub out_dir: PathBuf,          // .latexed/build/<hash>/
    pub synctex: bool,
    pub extra_args: Vec<String>,   // liste blanche uniquement
}

pub enum CompileEvent { Started, Log(String), Progress(f32) }

pub struct CompileOutcome {
    pub status: CompileStatus,     // Success | Failed | Cancelled | TimedOut
    pub pdf: Option<PathBuf>,
    pub synctex: Option<PathBuf>,
    pub diagnostics: Vec<Diagnostic>,
    pub duration_ms: u64,
}

pub trait Compiler: Send + Sync {
    fn id(&self) -> &'static str;                       // "tectonic"
    fn probe(&self) -> Result<CompilerInfo, CompileError>;  // version, chemin, cache prêt ?
    fn compile(
        &self,
        req: &CompileRequest,
        cancel: &CancelToken,
        on_event: &mut dyn FnMut(CompileEvent),
    ) -> Result<CompileOutcome, CompileError>;
}
```

#### Implémentation `TectonicCli`

| Aspect | Spécification |
|:-------|:--------------|
| Commande | `tectonic -X compile <root.tex> --synctex --keep-logs --keep-intermediates --outdir <out_dir>` (à confirmer sur le binaire livré avec `tectonic --version` + test de contrat en M2) |
| Localisation du binaire | Embarqué comme **sidecar Tauri** (`externalBin`) ; version épinglée ; somme SHA-256 vérifiée au démarrage |
| Environnement | `env_clear()` puis liste blanche (`PATH`, `HOME`/`USERPROFILE`, proxy si défini) |
| **Shell-escape** | **Désactivé**. Aucun argument libre : `extra_args` passe par une liste blanche (ex. `--reruns`, `--print`). |
| Annulation | `try_wait()` en boucle (50 ms) ; si `cancel` → tuer **tout l'arbre** (Unix : groupe de processus via `setsid` + `killpg` ; Windows : *Job Object* avec `KILL_ON_JOB_CLOSE`) ; supprimer les fichiers partiels |
| Délai maximal | 120 s par défaut (configurable), puis `TimedOut` |
| Répertoire de sortie | Isolé par projet (`.latexed/build/`) ; le PDF final est déplacé de façon atomique pour éviter que PDF.js lise un fichier partiel |
| Sortie volumineuse | Lecture en flux ; tampon plafonné (ex. 8 Mo) puis troncature signalée |
| Premier lancement | `probe()` détecte l'absence de cache ; l'UI affiche « Préparation du moteur LaTeX (téléchargement unique) » avec progression et reprise |

> ⚠️ **À valider en M2** par un test de contrat automatisé : format exact de la ligne de commande de la version de Tectonic livrée, emplacement/format du fichier SyncTeX produit, comportement hors ligne avec cache pré-rempli. Ces points ne sont **pas** supposés : ils sont mesurés.

#### File de compilation (« dernier gagnant »)

- Un **acteur** (tâche tokio) par projet, avec un canal `mpsc` de demandes.
- Une nouvelle demande pendant l'exécution → `cancel()` du build courant → attente de la fin → relance avec la dernière demande uniquement.
- Garantie : **au plus un build par projet à la fois** ; le PDF publié correspond toujours à la **dernière** source acceptée.

#### Analyse du log → diagnostics

```rust
pub struct Diagnostic {
    pub severity: Severity,         // Error | Warning | Info
    pub file: Option<PathBuf>,      // relatif au workspace
    pub line: Option<u32>,
    pub message: String,
    pub context: Option<String>,    // ligne source fautive si fournie
    pub code: Option<DiagCode>,     // UndefinedControlSequence, MissingFile, …
}
```

| Cas à couvrir (corpus d'erreurs) | Attendu |
|:---------------------------------|:--------|
| Message de Tectonic de forme `error: fichier.tex:LIGNE: message` | fichier + ligne exacts |
| Log TeX classique (`! message` puis `l.42 …`) avec **pile de fichiers** `( … )` | fichier courant reconstitué malgré la présence de parenthèses dans les messages |
| Fichier inclus manquant (`\input{absent}`) | Diagnostic de type `MissingFile` pointant la ligne de l'`\input` |
| `Overfull \hbox`, `Underfull`, avertissements de références (`undefined reference`) | `Warning` (filtrables) |
| Erreur multi-lignes, lignes tronquées à 79 colonnes par TeX | Recomposition correcte |
| Chemins Windows (`C:\…`) | Normalisation en chemins relatifs |
| Caractères non-UTF-8 dans le log | Décodage tolérant (`from_utf8_lossy`) sans panique |

Le parseur est une **fonction pure** `fn parse_log(text: &str, root: &Path) -> Vec<Diagnostic>` : cible principale des tests *golden* et du fuzzing.

#### SyncTeX

- Parser le `.synctex.gz` (en-tête, table d'entrées, enregistrements de boîtes) dans un module dédié `synctex.rs`, **fonction pure** sur le contenu décompressé.
- API : `forward(file, line, col) -> Vec<PdfRect>` et `inverse(page, x, y) -> SourceLoc`.
- Résolution des chemins d'entrée (relatifs / absolus / avec `./`).
- Tests : corpus avec positions de référence relevées une fois et gelées ; tolérance ±1 ligne documentée.
- **Plan B** si la fiabilité de SyncTeX avec Tectonic est insuffisante en M4 : la fonctionnalité passe en « bêta » en 1.0 (étiquette dans l'UI) ; le critère d'acceptation US-05 est alors relevé dans le registre des risques (R-05).

### 6.5 `latexed-project` — projets multi-fichiers, session, backups

**Détection du fichier maître** (ordre de priorité) :
1. Réglage explicite du projet (`.latexed/project.json`).
2. Commentaire magique `% !TEX root = ../main.tex` dans le fichier courant.
3. Fichier contenant `\documentclass` qui **inclut** (transitivement) le fichier courant.
4. Seul fichier du dossier contenant `\documentclass`.
5. Sinon : demander à l'utilisateur (une seule fois, mémorisé).

**Graphe d'inclusions** : construit par `LatexSyntax::includes`, résolution des extensions implicites (`\input{a}` → `a.tex`), détection des **cycles** (erreur explicite, pas de récursion infinie), chemins relatifs au maître.

**Session & auto-save (US-20/21)** :

| Élément | Règle |
|:--------|:------|
| Tampon non enregistré | Écrit toutes les **2 s** (si modifié) dans `.latexed/recovery/<hash-chemin>.swp` via `atomic_write` — **jamais** à la place du fichier d'origine |
| Enregistrement du vrai fichier | Auto-save configurable (défaut : 1 s après arrêt de frappe) ou manuel |
| Détection de conflit | Si le fichier a changé sur disque depuis le chargement (hash ≠), proposer : *garder le mien / recharger / comparer* — **jamais d'écrasement silencieux** |
| Récupération au démarrage | Si un `.swp` plus récent que le fichier existe : dialogue de récupération avec aperçu du diff |
| Session | `session.state_json` (onglets, curseur, plis, dernier PDF) restaurée ; un format de session **versionné** |

**Backups (US-43)** : copies horodatées dans `.latexed/backups/` à chaque compilation réussie, rétention configurable (défaut : 50 versions ou 30 jours), rotation testée.

### 6.6 Recherche et ouverture rapide (US-28, US-30)

- **Ctrl+P** : index `file_index` en mémoire + `nucleo` pour le classement flou.
- **Recherche multi-fichiers** : `ignore` (respect de `.gitignore`) + `grep-regex` + `grep-searcher` ; exécution dans un thread dédié, résultats **par lots** ; annulable ; remplacement avec **aperçu et confirmation**, appliqué via `atomic_write` fichier par fichier et **annulable en bloc** (journal d'opération).
- Plafonds : taille de fichier (ex. 10 Mo), nombre de résultats (ex. 10 000) avec message explicite.

### 6.7 Import / export `.zip` (US-06)

Risques à traiter par des tests dédiés : **Zip Slip** (entrées `../`), liens symboliques dans l'archive, bombes de décompression (limite de taille totale et de ratio), noms de fichiers non UTF-8, chemins absolus Windows. Chaque entrée passe par `WorkspaceRoot::resolve`.

---

## 7. Modules Tableaux (US-77) et Dessins (US-78)

### 7.1 Patron **Asset Repository** (générique)

```mermaid
flowchart LR
  subgraph Disque["Workspace"]
    M["Tableau/resultats.tab.json<br/>(modèle — source de vérité)"]
    G["Tableau/resultats.tex<br/>(généré, déterministe)"]
    X["Tableau/externe.tab.json<br/>(déposé à la main)"]
  end
  W["FS Watcher"] --> I["Index SQLite (asset)"]
  M --> W
  X --> W
  I --> GAL["Galerie UI"]
  GAL --> ED["Éditeur visuel"]
  ED -->|"sauvegarde"| V["Valider (JSON Schema + règles métier)"]
  V --> GEN["Générer .tex"]
  GEN -->|"atomic_write"| G
  V -->|"atomic_write"| M
  G --> INS["Insertion \\input{Tableau/resultats}"]
```

```rust
// crates/latexed-assets/src/kind.rs
pub trait AssetKind: Send + Sync + 'static {
    type Model: serde::Serialize + for<'de> serde::Deserialize<'de> + Clone;

    const NAME: &'static str;          // "table"
    const DIR: &'static str;           // "Tableau"
    const MODEL_EXT: &'static str;     // ".tab.json"
    const OUTPUT_EXT: &'static str;    // ".tex"
    const CURRENT_VERSION: u32;

    /// Lit, migre vers CURRENT_VERSION, valide. Conserve les champs inconnus.
    fn parse(bytes: &[u8]) -> Result<ParsedAsset<Self::Model>, AssetError>;
    fn validate(model: &Self::Model) -> Vec<Diagnostic>;
    /// Déterministe : même modèle → mêmes octets (sans horodatage).
    fn generate(model: &Self::Model) -> Result<String, AssetError>;
}

pub enum ParsedAsset<M> {
    Structured { model: M, migrated_from: Option<u32> },
    Opaque { reason: OpaqueReason },        // ex. .tikz sans JSON
}
```

**Règles transverses** (valables pour tous les assets présents et futurs) :

| Règle | Détail |
|:------|:-------|
| **Ne jamais perdre une donnée utilisateur** | Champs inconnus conservés (`#[serde(flatten)] extra: Map<String, Value>`) ; migration = copie de sauvegarde `.bak` avant réécriture |
| **Déterminisme** | Pas d'horodatage ni d'ordre de hachage dans le `.tex` ; un en-tête fixe `% Généré par LaTeXed — <nom> — modèle: <hash8>` |
| **Détection d'édition manuelle du `.tex`** | Hash du `.tex` stocké ; s'il diffère à la régénération → statut `out_modified` : l'utilisateur choisit *écraser / garder (détacher du modèle) / comparer* |
| **Noms de fichiers** | `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` côté création ; noms Windows réservés (`CON`, `NUL`, …) refusés ; unicité insensible à la casse |
| **Dépôt externe** | Détecté par le watcher ; **validé avant** d'apparaître ; statut `invalid` avec message explicite sinon (jamais d'ignorance silencieuse) |
| **Écritures concurrentes** | Écriture du modèle puis du `.tex` ; en cas d'échec intermédiaire, le modèle reste la vérité et le `.tex` est régénérable (action « Régénérer ») |
| **Versionnage** | Champ `version` obligatoire ; version > supportée → ouverture **lecture seule** avec message « créé par une version plus récente » |

### 7.2 Module Tableaux — modèle Rust

```rust
// crates/latexed-assets/src/table/model.rs
use serde::{Deserialize, Serialize};
use schemars::JsonSchema;
use ts_rs::TS;

#[derive(Serialize, Deserialize, JsonSchema, TS, Clone, Debug, PartialEq)]
pub struct TableModel {
    pub version: u32,                       // 1
    pub name: String,
    pub environment: TableEnv,              // Tabular | Tabularx | Longtable | Booktabs
    #[serde(default)] pub width: Option<String>,        // "\\textwidth" (liste blanche de longueurs)
    #[serde(default)] pub packages: Vec<String>,        // liste blanche : booktabs, multirow, array, tabularx, longtable, xcolor
    #[serde(default)] pub columns: Vec<ColumnSpec>,     // alignement, largeur, séparateurs
    #[serde(default)] pub header: Vec<Cell>,
    pub rows: Vec<Vec<Cell>>,
    #[serde(default)] pub caption: Option<String>,
    #[serde(default)] pub label: Option<String>,        // ^[A-Za-z][A-Za-z0-9:_-]*$
    #[serde(default)] pub rules: Rules,
    #[serde(flatten)] pub extra: serde_json::Map<String, serde_json::Value>, // préserve l'inconnu
}

#[derive(Serialize, Deserialize, JsonSchema, TS, Clone, Debug, PartialEq)]
pub struct Cell {
    pub content: String,
    #[serde(default)] pub mode: ContentMode,            // Text (échappé, défaut) | Latex (brut, assumé par l'utilisateur)
    #[serde(default = "one")] pub rowspan: u32,
    #[serde(default = "one")] pub colspan: u32,
    #[serde(default)] pub align: Option<Align>,
    #[serde(default)] pub bold: bool,
    #[serde(default)] pub italic: bool,
    #[serde(flatten)] pub extra: serde_json::Map<String, serde_json::Value>,
}
fn one() -> u32 { 1 }
```

> Le JSON d'exemple de la spécification d'origine (`header`, `rows`, `rules`…) reste **valide en tant que v1** : les champs ajoutés ci-dessus sont tous optionnels, ce qui garantit la rétro-compatibilité avec les fichiers déposés à la main.

**Échappement LaTeX (sécurité et exactitude)** — le contenu en mode `Text` est **toujours** échappé :

```rust
pub fn escape_latex(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str(r"\textbackslash{}"),
            '{'  => out.push_str(r"\{"),
            '}'  => out.push_str(r"\}"),
            '$'  => out.push_str(r"\$"),
            '&'  => out.push_str(r"\&"),
            '#'  => out.push_str(r"\#"),
            '^'  => out.push_str(r"\textasciicircum{}"),
            '_'  => out.push_str(r"\_"),
            '%'  => out.push_str(r"\%"),
            '~'  => out.push_str(r"\textasciitilde{}"),
            c    => out.push(c),
        }
    }
    out
}
```

**Validation métier du tableau** (liste exhaustive à tester) :
- grille **rectangulaire** après prise en compte de `rowspan`/`colspan` (aucun chevauchement, aucune cellule hors limites) ;
- `colspan` > nombre de colonnes → erreur ; `rowspan` nécessite le paquet `multirow` (ajouté automatiquement ou signalé) ;
- `environment = longtable` incompatible avec un `caption` flottant mal placé → règles de génération dédiées ;
- noms de paquets dans la **liste blanche** ; `label` conforme à l'expression régulière ;
- tableau vide (0 ligne) refusé avec message clair ; limites (ex. 200 colonnes × 5 000 lignes) pour éviter le gel de l'UI.

**Générateur** : fonction pure `fn generate(model) -> String`, couverte par des **tests d'instantanés** (`insta`) pour chaque environnement × {fusions, alignements, légende, étiquette, règles, mode brut}.

### 7.3 Module Dessins — modèle et trait `DrawingBackend`

```rust
// crates/latexed-draw/src/lib.rs
pub trait DrawingBackend: Send + Sync {
    fn id(&self) -> &'static str;                         // "tikz" (1.0) ; "pgfplots", "circuitikz", "pstricks" (1.1)
    fn required_packages(&self, doc: &Drawing) -> Vec<PackageReq>;
    fn validate(&self, doc: &Drawing) -> Vec<Diagnostic>;
    fn generate(&self, doc: &Drawing) -> Result<GeneratedSource, GenError>;
}

pub struct Drawing {
    pub version: u32,
    pub name: String,
    pub library: String,                // "tikz"
    pub packages: Vec<String>,
    pub canvas: Canvas,                 // largeur, hauteur, unité (cm|mm|pt)
    pub layers: Vec<Layer>,             // calques (ordre = ordre de dessin)
    pub elements: Vec<Element>,         // Node, Line, Arrow, Rect, Circle, Label…
    pub styles: IndexMap<String, String>,
    pub extra: serde_json::Map<String, serde_json::Value>,
}
```

**Règles de sûreté de la génération TikZ** (le canvas manipule du texte qui finit dans du code exécuté par TeX) :

| Risque | Parade |
|:-------|:-------|
| Injection via un identifiant de nœud | `id` validé : `^[A-Za-z][A-Za-z0-9_-]{0,31}$` |
| Injection via un texte de nœud | Échappement `escape_latex` par défaut ; mode `latex` brut explicitement activé par l'utilisateur |
| Injection via un style libre | Les styles sont analysés : pas de `\` ni de `%` ni d'accolades déséquilibrées ; liste d'options connues + « style personnalisé » signalé |
| Lecture/écriture de fichiers par TeX (`\openin`, `\write18`, `\input` hors projet) | Interdit dans les champs structurés ; **shell-escape désactivé** côté compilateur |
| Références orphelines (flèche vers un nœud inexistant) | Diagnostic bloquant à la validation |
| Nombres invalides (NaN, infini, valeurs géantes) | Rejetés à la validation (bornes de canvas) |

**Cas du `.tikz` externe sans JSON** : statut `opaque`. L'UI propose : afficher le code, l'éditer en texte, l'insérer, **ne jamais le réécrire automatiquement**. Une conversion « meilleur effort » vers un modèle structuré pourra venir en 1.1 pour un sous-ensemble documenté.

### 7.4 Interface des deux pages

| Page | Fonctions 1.0 | Hors 1.0 |
|:-----|:--------------|:---------|
| **Tableaux** | Galerie ; création ; grille (ajout/suppression de lignes/colonnes, fusion de cellules, alignement, gras/italique, règles booktabs, légende, étiquette) ; aperçu du code généré ; édition JSON avancée avec validation en direct ; bouton « Insérer `\input` » ; annulation/rétablissement | Import CSV/Excel (1.1) ; couleurs de cellule avancées |
| **Dessins** | Galerie ; canvas (nœuds rectangle/ellipse/cercle, flèches, lignes, étiquettes) ; styles ; calques ; grille magnétique ; aperçu du code TikZ ; aperçu rendu par compilation en arrière-plan ; édition JSON avancée | PGFPlots, CircuiTikZ, PSTricks ; courbes de Bézier éditables ; bibliothèque de symboles |

**Accessibilité** : navigation clavier complète dans la grille (flèches, Entrée, Échap), rôles ARIA `grid`/`gridcell`, annonces pour lecteurs d'écran ; le canvas expose une **liste d'éléments** textuelle équivalente.

---

## 8. Contrat IPC, i18n et RTL

### 8.1 IPC typé

- Toutes les commandes retournent `Result<T, IpcError>` ; `IpcError { code: String, message_key: String, params: Map, details: Option<String> }` — l'UI traduit via `message_key`, **aucun texte localisé ne voyage dans les erreurs**.
- Les types sont générés par **`ts-rs`** vers `app/ui/src/lib/bindings/` ; la CI vérifie que les fichiers générés sont **à jour** (`git diff --exit-code`).
- Les **événements** (flux) sont : `compile://started|progress|finished`, `fs://changed`, `asset://changed`, `session://recovered`.
- Permissions Tauri v2 : capacités minimales (lister les commandes autorisées, pas de `fs` global exposé au frontend) ; **CSP stricte** (`default-src 'self'`), aucun contenu distant.

| Commande (extrait) | Entrée | Sortie | Erreurs typiques |
|:-------------------|:-------|:-------|:-----------------|
| `project_open` | chemin | `ProjectInfo` | `NotFound`, `NotAProject` |
| `file_read` / `file_save` | chemin relatif, contenu, hash attendu | contenu / nouveau hash | `Conflict`, `Escape`, `Io` |
| `compile_request` | racine, options | `BuildId` | `CompilerMissing`, `CacheNotReady` |
| `compile_cancel` | `BuildId` | — | — |
| `synctex_forward` / `synctex_inverse` | position | rectangles / position source | `NoSynctex`, `OutOfRange` |
| `outline_get` | fichier | `OutlineItem[]` | — |
| `search_start` / `search_cancel` | motif, options | flux de résultats | `InvalidRegex` |
| `asset_list` / `asset_open` / `asset_save` / `asset_regenerate` | kind, nom | modèle / diagnostics | `Invalid`, `Opaque`, `OutModified`, `FutureVersion` |

### 8.2 Internationalisation

- Catalogues **`locales/{fr,en,ar}.json`** partagés : lus par `rust-i18n` (messages backend) et importés par le frontend.
- **Clés stables et sémantiques** (`editor.save.conflict.title`), pas de phrases en clé ; pluriels et variables via ICU-like simple.
- Tâche `xtask check-i18n` : échoue si une clé existe dans une langue et pas dans les autres, si une variable manque, ou si une clé est inutilisée.
- **Pseudo-localisation** (`en-XA`) pour détecter les textes en dur et les débordements.

### 8.3 RTL / BiDi

| Zone | Règle |
|:-----|:------|
| Mise en page UI | `dir="rtl"` sur `<html>` selon la langue ; **propriétés logiques CSS** (`margin-inline-start`, `inset-inline-end`…) exclusivement — pas de `left/right` dans les feuilles de style (règle de lint `stylelint`) |
| Icônes directionnelles | Miroir uniquement des icônes à sens (flèches, retour/avance) ; pas des logos ni des icônes de commande |
| Éditeur de code | **Le code reste LTR** ; `EditorView.perLineTextDirection` activé pour que les lignes de texte arabe s'affichent correctement ; test sur lignes mixtes (arabe + commandes LaTeX + chiffres) |
| Panneaux / tableaux | Colonnes inversées en RTL ; ordre de tabulation vérifié |
| Chemins de fichiers et code dans l'UI RTL | Isolation BiDi (`<bdi>`, `unicode-bidi: isolate`) pour éviter les inversions de ponctuation |
| Document LaTeX arabe | Document de référence XeTeX avec `polyglossia` (ou `bidi`), police arabe **embarquée dans le projet** (ex. famille Naskh sous licence libre) référencée via `Path=` pour ne pas dépendre des polices du système ; test d'extraction de texte du PDF |
| Chiffres | Option chiffres arabes-indiens / occidentaux côté document (non côté UI) |

---

## 9. Planning par jalons

**Hypothèses** : équipe de 3 personnes (2 développeurs Rust, 1 développeur frontend), semaines ouvrées, démarrage le lundi 11 janvier 2027, **25 % de marge** à ajouter pour les imprévus. Les durées sont des **estimations** à recalibrer à la fin de M2.

```mermaid
gantt
  title Plan de réalisation LaTeXed 1.0.0 (indicatif)
  dateFormat  YYYY-MM-DD
  axisFormat  %d/%m
  section Fondations
  M0 Fondations, spikes, CI            :m0, 2027-01-11, 21d
  M1 FS, index, session                :m1, 2027-02-01, 21d
  section Cœur
  M2 Compilation + diagnostics         :m2, 2027-02-01, 28d
  M3 Éditeur + shell UI                :m3, 2027-02-08, 28d
  M4 Aperçu PDF + SyncTeX              :m4, 2027-03-08, 21d
  M5 Projets multi-fichiers + recherche:m5, 2027-03-29, 21d
  M6 i18n + RTL                        :m6, 2027-03-29, 21d
  section Modules
  M7 Module Tableaux (US-77)           :m7, 2027-04-19, 28d
  M8 Module Dessins (US-78)            :m8, 2027-05-17, 28d
  section Qualité
  M9 Durcissement + perf + sécurité    :m9, 2027-06-14, 28d
  M10 RC, bêta, dogfooding             :m10, 2027-07-12, 28d
  Livraison 1.0.0                      :milestone, 2027-08-09, 0d
```

### 9.1 Détail des jalons

#### **M0 — Fondations, spikes et CI** (3 semaines)

| Livrable | Détail |
|:---------|:-------|
| Dépôt, workspace, toolchain, lints | §5 complet ; `cargo build` vert sur 3 OS |
| CI complète | fmt, clippy, deny, audit, nextest, matrice OS |
| **Spike A — Tectonic** | Compiler un corpus de 10 documents (dont arabe) via le sidecar ; mesurer premier lancement, temps à chaud, comportement hors ligne |
| **Spike B — tree-sitter-latex** | Critère §6.2 → décision `TreeSitterSyntax` vs `LightSyntax` |
| **Spike C — SyncTeX** | Fichier produit par Tectonic exploitable ? Parser prototype |
| **Spike D — PDF.js dans Tauri** | Chargement de PDF locaux (worker, CSP, protocole d'assets) sur 3 OS |
| **Spike E — TypeScript 7** | Compat. `svelte-check` / Vite 8 ; ADR-006 |
| Squelette Tauri + Svelte | Fenêtre, IPC `ping`, génération `ts-rs` dans la CI |
| ADR 001–006 | Rédigées et relues |

**Définition de terminé (DoD) M0** : spikes rapportés avec chiffres, décisions consignées, tous les risques R-01 à R-04 mis à jour, build reproductible en < 15 min en CI à froid.

#### **M1 — Fichiers, index, session** (3 semaines)

`latexed-fs` (écriture atomique, jail, watcher), `latexed-index` (migrations), `latexed-project` (ouverture de projet, fichiers récents, récupération de session, backups). Tests de crash et de propriété.
**DoD** : US-04, US-20, US-43 validées ; test « kill -9 pendant écriture » passe 1 000 itérations sans fichier corrompu.

#### **M2 — Compilation et diagnostics** (4 semaines)

Trait `Compiler`, `TectonicCli`, file « dernier gagnant », annulation avec kill d'arbre, parseur de log, premier lancement/cache, CLI `latexed-cli build`.
**DoD** : US-02, US-31 (backend), US-32, US-61 ; corpus de compilation vert ; corpus d'erreurs avec *golden files* ; fuzzing du parseur de log 1 h sans crash ; annulation testée (aucun processus orphelin après 500 cycles).

#### **M3 — Éditeur et shell UI** (4 semaines)

CodeMirror 6 (coloration LaTeX, snippets, pliage, surlignage de paires), onglets, explorateur, palette de commandes minimale, outline (US-25), état d'interface persistant.
**DoD** : US-01, 17, 21, 24, 25, 52 ; latence de frappe conforme au budget (§11.3) sur un fichier de 20 000 lignes.

#### **M4 — Aperçu PDF et SyncTeX** (3 semaines)

PDF.js intégré (zoom, recherche, miniatures US-55, rechargement sans scintillement/perte de position), SyncTeX bidirectionnel, erreurs cliquables (US-31 côté UI).
**DoD** : US-03, 05, 31, 55 ; critère §2.4 respecté ou fonctionnalité étiquetée « bêta » avec risque R-05 acté.

#### **M5 — Multi-fichiers, recherche, import/export** (3 semaines)

Détection du maître, graphe d'inclusions, cycles, Ctrl+P, recherche/remplacement multi-fichiers, `.zip`, glisser-déposer d'images (US-57).
**DoD** : US-06, 28, 30, 39, 57 ; tests *Zip Slip*/bombe ; remplacement multi-fichiers annulable.

#### **M6 — i18n et RTL** (3 semaines, en parallèle de M5)

Catalogues fr/en/ar, bascule à chaud, RTL complet, document arabe de référence, thèmes clair/sombre (US-64 minimal).
**DoD** : US-07, 08, 64 ; `check-i18n` vert ; captures LTR/RTL approuvées ; test d'extraction du texte arabe du PDF.

#### **M7 — Module Tableaux (US-77)** (4 semaines)

Asset Repository générique, `TableModel`, validation, générateur, galerie, grille interactive, édition JSON, insertion, régénération au changement, dépôt externe, migrations v1.
**DoD** : critères US-77 (§2.4) ; ≥ 40 snapshots de génération ; corpus de tableaux déposés à la main (valides et invalides) ; fuzzing de `parse` ; documentation du format publiée.

#### **M8 — Module Dessins (US-78, TikZ)** (4 semaines)

`DrawingBackend` + `TikzBackend`, modèle, validation de sûreté (§7.3), canvas interactif, calques, aperçu, galerie, assets opaques.
**DoD** : critères US-78 ; tests d'injection ; compilation de tous les dessins du corpus ; un `.tikz` externe n'est jamais modifié (test de non-régression).

#### **M9 — Durcissement, performance, sécurité** (4 semaines, **aucune nouvelle fonctionnalité**)

Gel fonctionnel (*feature freeze*) au début de M9. Audit de sécurité interne (§10.7), profilage et optimisation (§11.3), accessibilité (audit clavier + lecteur d'écran), packaging signé sur 3 OS, mise à jour automatique testée, documentation utilisateur et contributeur.
**DoD** : toutes les portes qualité de §11 vertes sur une build candidate.

#### **M10 — Release Candidate, bêta et dogfooding** (4 semaines)

RC1 → bêta fermée (≥ 15 utilisateurs réels dont ≥ 5 arabophones) → corrections → RC finale. Voir §12.

---

## 10. Stratégie de tests

### 10.1 Pyramide et objectifs

```mermaid
flowchart TB
  E2E["E2E / visuel / soak<br/>~5 %"]
  INT["Intégration (compilation réelle, FS réel, SQLite réel)<br/>~20 %"]
  PROP["Propriétés · snapshots · golden · fuzz<br/>~25 %"]
  UNIT["Unitaires purs (fonctions, parseurs, générateurs)<br/>~50 %"]
  UNIT --> PROP --> INT --> E2E
```

| Type | Outil | Où |
|:-----|:------|:---|
| Unitaires Rust | `cargo nextest` | chaque crate |
| Propriétés | `proptest` | `latexed-fs`, `latexed-syntax`, `latexed-assets` |
| Snapshots | `insta` | générateurs `.tex`/TikZ, diagnostics, outline |
| Golden files | fichiers dans `tests/golden/` | log → diagnostics, SyncTeX |
| Fuzzing | `cargo-fuzz` | parseurs (log, SyncTeX, JSON d'assets, syntaxe), `escape_latex`, `resolve` |
| Performance | `criterion` | parseur, index, recherche, génération de gros tableaux |
| Unitaires frontend | `vitest` | stores, utilitaires, validation |
| E2E UI | `@playwright/test` (IPC simulé) + WebDriver Tauri (Windows/Linux) | `tests/e2e` |
| Qualité dépendances | `cargo-deny`, `cargo-audit` | CI + nightly |

> **Remarque macOS** : le pilote WebDriver officiel de Tauri n'est pas disponible sur macOS ; sur cette plateforme, les parcours e2e s'appuient sur Playwright avec **IPC simulé** (`mockIPC`) plus une **checklist manuelle de fumée** à chaque RC.

### 10.2 Tests unitaires et propriétés — cas obligatoires par crate

| Crate | Cas obligatoires |
|:------|:-----------------|
| `latexed-fs` | `atomic_write` : fichier cible toujours soit l'ancien, soit le nouveau contenu (jamais mélangé) ; **test de crash** : processus enfant tué à un point aléatoire de l'écriture, 1 000 itérations ; `resolve` : propriété « pour toute chaîne, le résultat est sous la racine ou une erreur » (inclut `..`, `.`, chemins absolus, `\\?\`, liens symboliques, Unicode de normalisation différente, séparateurs mixtes) ; watcher : pas d'écho, rafales de 10 000 événements, renommages |
| `latexed-syntax` | Outline sur le corpus ; **jamais de panique** (proptest sur du texte arbitraire et des documents tronqués à chaque octet) ; commentaires, `verbatim`, accolades déséquilibrées ; Unicode (arabe, CJK, emojis) ; positions d'octets/lignes exactes ; incrémentalité = résultat identique au parse complet |
| `latexed-index` | Migrations (vide→N, N-1→N, base corrompue→reconstruction) ; contraintes d'unicité ; concurrence lecture/écriture (WAL) ; suppression en cascade |
| `latexed-build` | `parse_log` (golden) ; `CancelToken` ; absence de processus orphelin ; timeout ; sortie énorme ; binaire absent ; cache non prêt ; `extra_args` hors liste blanche refusés ; SyncTeX `forward`/`inverse` (golden) |
| `latexed-assets` | `escape_latex` (table de cas + proptest : le résultat compile et le texte rendu est identique à l'entrée) ; validation de grille (fusions, chevauchements) ; **déterminisme** (générer deux fois = mêmes octets) ; **aller-retour** `parse → serialize → parse` identique, champs inconnus conservés ; migrations ; noms réservés Windows ; version future → lecture seule |
| `latexed-draw` | Sûreté (identifiants, styles, nombres) ; références orphelines ; ordre des calques ; déterminisme |
| `latexed-project` | Détection du maître (5 stratégies + conflits) ; cycles d'inclusion ; conflit de modification externe ; récupération `.swp` ; rotation des backups ; `.zip` hostiles |

### 10.3 Corpus de référence (`tests/corpus/`)

Documents LaTeX **versionnés dans le dépôt** (licences compatibles ou écrits en interne), utilisés par les tests d'intégration, de performance et les spikes :

| # | Document | Objectif |
|:-:|:---------|:---------|
| 1 | `article-fr` | Français, accents, `babel`/`polyglossia`, bibliographie |
| 2 | `article-ar` | Arabe, XeTeX, police embarquée, mélange arabe/latin/chiffres |
| 3 | `thesis-multi` | 15 fichiers, `\input` + `\include`, chemins relatifs profonds |
| 4 | `beamer-basic` | Présentation |
| 5 | `tikz-gallery` | Dessins variés |
| 6 | `tables-gallery` | `tabular`, `tabularx`, `longtable`, `booktabs`, `multirow` |
| 7 | `big-200p` | 200 pages, 500 références, mesure de performance |
| 8 | `err-undefined-cs` | Erreur ligne connue |
| 9 | `err-missing-brace` | Accolade manquante en fin de fichier inclus |
| 10 | `err-missing-input` | `\input` d'un fichier absent |
| 11 | `err-nested-multi` | Erreur dans un 3ᵉ niveau d'inclusion |
| 12 | `unicode-paths` | Dossiers et fichiers aux noms accentués, espaces, arabe |
| 13 | `crlf-bom` | Fins de ligne Windows, BOM |
| 14 | `empty-and-huge-lines` | Fichier vide ; ligne de 1 Mo |
| 15 | `assets-dropins` | Tableaux et dessins déposés à la main : valides, invalides, version future, inconnus |

**Principe** : on **ne compare jamais les PDF octet par octet** (métadonnées, dates). Les assertions portent sur : code de sortie, nombre de pages, **texte extrait** (`lopdf`), diagnostics, et présence des fichiers produits.

### 10.4 Tests d'intégration

- **Compilation réelle** de l'ensemble du corpus en CI (Tectonic installé, cache mis en cache CI) sur les 3 OS.
- **Cycle complet** : créer projet → éditer → sauvegarder → compiler → erreur cliquable → corriger → PDF mis à jour.
- **Assets** : créer un tableau → générer → `\input` → compiler → modifier le JSON à la main → watcher → régénération → recompilation.
- **CLI** : `latexed-cli build corpus/thesis-multi` retourne 0 et produit le PDF ; code ≠ 0 et diagnostics JSON sur les documents en erreur.
- **Hors ligne** : tests avec réseau coupé après préchauffage du cache.

### 10.5 Tests e2e et visuels

| Parcours | Vérifications |
|:---------|:--------------|
| Premier lancement | Préparation du moteur, message, reprise après coupure |
| Édition + compilation + aperçu | Ctrl+S, auto-compile, rechargement PDF sans perte de position |
| Erreurs | Clic sur diagnostic → bon fichier/ligne |
| SyncTeX | Aller-retour source ↔ PDF |
| Multi-onglets + récupération | Tuer l'application, relancer, session et tampon restaurés |
| Tableaux | Création, fusion, sauvegarde, réouverture, insertion |
| Dessins | Création de nœuds/flèches, sauvegarde, réouverture |
| Langues | Bascule fr → ar → en à chaud ; **captures d'écran de référence** par écran et par langue (tolérance de pixels définie) |
| Accessibilité | Parcours clavier intégral ; vérification automatique (axe) + test manuel lecteur d'écran sur 1 plateforme par OS |

### 10.6 Fuzzing

Cibles : `parse_log`, `parse_synctex`, `TableModel::parse`, `Drawing::parse`, `LightSyntax`, `TreeSitterSyntax`, `escape_latex`, `WorkspaceRoot::resolve`, extraction `.zip`. Corpus initial = fichiers réels et dossiers `tests/golden`. **Critère** : 0 panique, 0 débordement mémoire, 0 boucle infinie (timeout par entrée) sur 1 heure cumulée par cible avant RC.

### 10.7 Tests de sécurité

| Menace | Test |
|:-------|:-----|
| Traversée de chemin / liens symboliques | Propriétés + cas ciblés sur chaque commande IPC acceptant un chemin |
| Zip Slip, bombe de décompression | Archives hostiles dans `tests/corpus` |
| Injection LaTeX via tableau / dessin | Contenus contenant `\write18`, `\input{/etc/passwd}`, `}\end{document}`, `%`, accolades déséquilibrées → aucun effet en mode texte ; sorties compilées sans lecture hors projet |
| Exécution de commande par le compilateur | `-shell-escape` jamais transmis ; test d'un document tentant `\write18` : **échec ou absence d'effet** |
| Projet non fiable (document téléchargé) | Aucune macro n'exécute de code hors compilateur ; scripts de build absents en 1.0 |
| Webview | CSP stricte vérifiée en test ; aucune requête réseau sortante hors téléchargement du bundle LaTeX (surveillance en test) |
| Dépendances | `cargo audit` + `cargo deny` bloquants ; `npm audit` (niveau élevé) bloquant |
| Mise à jour | Signature vérifiée ; mise à jour altérée **refusée** (test) |

### 10.8 Tests de performance et d'endurance

- **Benchmarks `criterion`** : outline sur 5 000 lignes, index de 500 fichiers, recherche sur 200 Mo, génération d'un tableau de 5 000 lignes.
- **Soak test** (nocturne et avant RC) : script pilotant l'application 8 h (éditions aléatoires, compilations, bascules de langue, ouverture/fermeture d'onglets) ; critères : mémoire stable (croissance < 10 % après stabilisation), aucun descripteur de fichier fuyant, aucun processus enfant orphelin, aucune erreur dans le journal.
- **Gros projets** : `big-200p` + projet de 300 fichiers : ouverture, recherche, compilation, SyncTeX.

### 10.9 Tests de compatibilité

| Axe | Matrice minimale |
|:----|:-----------------|
| Systèmes | Windows 11 (x64), Ubuntu 22.04 et 24.04 (x64), macOS (Intel et Apple Silicon, deux versions majeures récentes) |
| Webview | WebView2 (Windows), WebKitGTK (Linux), WKWebView (macOS) — test de PDF.js, CodeMirror BiDi et canvas sur chacune |
| Systèmes de fichiers | NTFS, ext4, APFS, dossier synchronisé par un service cloud (comportement documenté), chemins avec espaces/accents/arabe, chemins longs Windows |
| Écrans | Mise à l'échelle 100/150/200 %, écran HiDPI, multi-écrans |
| Données | Ouverture de projets créés par Overleaf (`.zip` exporté), TeXstudio, VS Code (LaTeX Workshop) |

### 10.10 Suivi de la couverture

- Couverture de lignes (outil `cargo-llvm-cov` ou équivalent à valider en M0) : **≥ 85 %** pour `latexed-fs`, `latexed-build` (hors code de spawn), `latexed-assets`, `latexed-draw`, `latexed-syntax` ; **≥ 75 %** pour `latexed-project` et `latexed-index` ; frontend (logique, hors composants visuels) ≥ 70 %.
- La couverture **n'est pas un objectif en soi** : les cas obligatoires ci-dessus priment. Aucune baisse de couverture n'est acceptée sur une PR sans justification écrite.

---

## 11. Critères de stabilité et portes qualité de la 1.0.0

> Une version ne devient « 1.0.0 » que si **toutes** les portes sont vertes sur la **même build candidate**, sans exception non signée par le responsable qualité.

### 11.1 Définition de « stable »

| Axe | Définition vérifiable |
|:----|:----------------------|
| **Intégrité des données** | Aucun scénario connu ne perd ou ne corrompt un fichier utilisateur ; toute écriture est atomique ; tout écrasement passe par une confirmation ou une sauvegarde |
| **Fiabilité** | 0 panique non rattrapée sur les parcours nominaux ; en cas de panique, rapport local + restauration de session |
| **Reproductibilité** | Mêmes sources → mêmes diagnostics ; génération d'assets déterministe |
| **Compatibilité des formats** | Schémas v1 gelés, publiés, validés par la CI ; fichiers de la spécification d'origine tous lus |
| **Sécurité** | Aucune vulnérabilité connue de gravité haute ; tests §10.7 verts |
| **Performance** | Budgets §11.3 tenus sur la machine de référence |
| **Accessibilité & i18n** | Parcours critiques utilisables au clavier ; fr/en/ar complets |

### 11.2 Portes qualité (Go / No-Go)

| # | Porte | Seuil de passage |
|:-:|:------|:-----------------|
| G1 | Tests automatiques | **100 %** verts sur les 3 OS, 0 test ignoré sans ticket |
| G2 | Couverture | Seuils de §10.10 atteints |
| G3 | Analyse statique | `clippy -D warnings`, `cargo deny`, `cargo audit`, `npm audit` : 0 problème élevé/critique |
| G4 | Fuzzing | ≥ 1 h cumulée par cible, 0 crash |
| G5 | Défauts ouverts | **0 bug P0/P1** ; P2 ≤ 10, tous documentés dans les notes de version |
| G6 | Soak test | 8 h × 3 OS sans fuite ni orphelin (critères §10.8) |
| G7 | Corpus de compilation | 100 % des documents valides compilent ; 100 % des documents en erreur produisent le bon diagnostic |
| G8 | Récupération sur crash | 1 000 itérations de kill brutal : 0 corruption ; perte ≤ 2 s de saisie |
| G9 | i18n / RTL | `check-i18n` vert ; captures approuvées ; revue par ≥ 2 locuteurs arabes natifs |
| G10 | Accessibilité | Audit clavier + lecteur d'écran des 8 parcours critiques, aucun bloquant |
| G11 | Sécurité | Revue interne des surfaces IPC/FS/compilation ; aucun risque ouvert ≥ « élevé » |
| G12 | Packaging | Installateurs signés/notarisés, installation propre + mise à jour + désinstallation testées sur machines vierges |
| G13 | Mise à jour | Mise à jour signée appliquée ; retour arrière documenté et testé |
| G14 | Documentation | Guide utilisateur (fr/en/ar pour les parcours essentiels), format des assets, guide de contribution, notes de version |
| G15 | Licences | Inventaire complet validé (§12.4) ; avis de licences intégrés au produit |
| G16 | Bêta | ≥ 15 utilisateurs réels pendant ≥ 3 semaines, **0 perte de données signalée**, retours P1 traités |

### 11.3 Budgets de performance (à calibrer à la fin de M2 sur une machine de référence documentée)

| Mesure | Objectif 1.0 |
|:-------|:-------------|
| Démarrage à froid → fenêtre utilisable | < 2 s |
| Latence de frappe (fichier 20 000 lignes), p99 | < 16 ms |
| Mise à jour de l'outline (5 000 lignes), après frappe | < 100 ms |
| Ouverture d'un projet de 300 fichiers | < 1 s (index chaud) |
| Recherche multi-fichiers (200 Mo) | premiers résultats < 300 ms |
| Clic sur une erreur → ligne affichée | < 200 ms |
| Recompilation d'un document de 20 pages, cache chaud | à fixer après mesure (cible : < 5 s) |
| Rechargement du PDF après compilation | < 300 ms, sans perte de position |
| Mémoire au repos (projet moyen) | < 400 Mo |
| Taille de l'installateur | à documenter (sidecar Tectonic inclus, cache LaTeX exclu) |

> Ces chiffres sont des **objectifs de conception**, pas des garanties : ils sont mesurés dès M2 puis suivis par le benchmark nocturne ; toute régression > 10 % bloque la fusion.

### 11.4 Politique de compatibilité à partir de la 1.0.0

- **SemVer** : la 1.x ne casse ni les formats de fichiers (`*.tab.json`, `*.tikz.json`, `project.json`, session) ni les commandes de `latexed-cli`.
- Toute évolution de format = **migration automatique + sauvegarde `.bak` + test de migration**.
- Les traits Rust internes ne sont **pas** une API publique avant la publication du SDK (1.2) : ils sont documentés comme *instables*.

---

## 12. Processus de release

### 12.1 Flux de publication

```mermaid
flowchart LR
  A[Gel fonctionnel<br/>début M9] --> B[Branche release/1.0]
  B --> C[Alpha interne<br/>build quotidienne]
  C --> D[RC1<br/>toutes portes G1–G15 évaluées]
  D --> E[Bêta fermée<br/>≥ 15 utilisateurs · 3 semaines]
  E --> F{G16 vert<br/>et 0 P0/P1 ?}
  F -->|non| G[Correctifs ciblés → RC n+1]
  G --> E
  F -->|oui| H[RC finale = 1.0.0<br/>aucun changement de code]
  H --> I[Signature + notarisation]
  I --> J[Publication + notes de version]
  J --> K[Surveillance 2 semaines<br/>plan de retour arrière prêt]
```

**Règle d'or** : la build publiée en 1.0.0 est **octet pour octet la RC finale** (seul le numéro de version peut changer dans les métadonnées, via un processus automatisé). Après le gel, seuls les correctifs P0/P1 sont acceptés, chacun avec un test de non-régression.

### 12.2 Packaging

| Plateforme | Artefacts | Remarques |
|:-----------|:----------|:----------|
| Windows | Installateur NSIS ou MSI signé | Certificat de signature de code ; installation par utilisateur (sans droits administrateur) possible ; WebView2 vérifié/installé |
| macOS | `.dmg` signé + **notarisé** (Intel et Apple Silicon) | Compte développeur Apple ; *hardened runtime* |
| Linux | `.deb`, `.AppImage` (+ `.rpm` si capacité) | Dépendances WebKitGTK documentées |

Le sidecar Tectonic est **épinglé par version et empreinte** ; son remplacement est un changement de release à part entière (passe par la CI complète).

### 12.3 Mise à jour et retour arrière

- Mise à jour avec **vérification de signature** ; canal « stable » uniquement en 1.0 (canal « bêta » séparé et optionnel).
- **Les données utilisateur ne sont jamais migrées de façon destructive** : avant toute migration de format, sauvegarde ; une version antérieure doit pouvoir ouvrir en lecture seule un fichier migré (message clair).
- Procédure de retour arrière : documentation + build précédente conservée ; tester la séquence « 1.0.0 → 1.0.1 → retour 1.0.0 » sur les 3 OS.

### 12.4 Licences (à faire valider avant G15)

`cargo deny` impose une liste blanche de licences. Points d'attention identifiés :
- **Tectonic** (MIT) est distribué comme binaire séparé : vérifier les licences de ses composants embarqués.
- **PDF.js** : Apache-2.0.
- Les bibliothèques PDF en C à licence *copyleft forte* (ex. `mupdf`) sont **exclues** de la 1.0 pour cette raison.
- Un LSP externe sous licence *copyleft* (envisagé en 1.1 : `texlab`) serait lancé comme **processus séparé** ; l'impact exact doit être **confirmé par une revue juridique** avant intégration.
- Polices embarquées (arabe) : licences libres uniquement ; fichiers de licence inclus.
- Générer et livrer un **inventaire des composants** (SBOM) et la page « Licences » de l'application.

L'entrée `license` du workspace (`MIT OR Apache-2.0`) est un **choix à confirmer** par l'équipe et, si nécessaire, un conseil juridique : ce n'est pas une recommandation légale.

### 12.5 Observabilité sans télémétrie

- Journaux locaux rotatifs (sans contenu de document) ;
- Commande « Exporter un rapport de diagnostic » (version, OS, journaux récents, configuration anonymisée) que l'utilisateur envoie **volontairement** ;
- Rapport de crash local généré par le hook de panique.

---

## 13. Registre des risques

| ID | Risque | Probabilité | Impact | Mitigation | Signal d'alerte |
|:--:|:-------|:-----------:|:------:|:-----------|:----------------|
| R-01 | Tectonic : premier lancement lent / indisponible hors ligne | Moyenne | Élevé | Préchauffage guidé ; mode cache pré-rempli ; messages clairs ; test réseau coupé | Spike A > 2 min ou échecs hors ligne |
| R-02 | Compilation Tectonic ≠ attentes (arabe, paquets non supportés) | Moyenne | Élevé | Corpus dès M0 ; liste des paquets supportés documentée ; message d'erreur dédié « paquet manquant » | Échecs sur `article-ar` |
| R-03 | `tree-sitter-latex` insuffisant | Moyenne | Moyen | Repli `LightSyntax` derrière le même trait | Spike B < 98 % |
| R-04 | PDF.js / CSP / worker dans les 3 webviews | Faible | Élevé | Spike D ; ressources locales ; tests sur WebKitGTK | Échec de chargement sur 1 OS |
| R-05 | SyncTeX peu fiable avec Tectonic | Moyenne | Moyen | Parser maison testé ; plan B : étiquette « bêta » | Écart > ±1 ligne fréquent |
| R-06 | Événements FS peu fiables (réseau, cloud, limites inotify) | Moyenne | Moyen | Scan de secours ; bouton rafraîchir ; documentation | Pertes d'événements en test |
| R-07 | Régression RTL tardive | Moyenne | Moyen | RTL testé **dès M3** (pas en M6 seulement) ; propriétés logiques CSS ; captures automatisées | Captures RTL rouges |
| R-08 | Complexité des modules (grille, canvas) sous-estimée | Élevée | Moyen | Périmètre minimal en 1.0 ; couper PGFPlots/PSTricks ; prototypes dès M3 ; revue UX à mi-parcours | Retard > 1 semaine sur M7 |
| R-09 | Incompatibilités de versions (TypeScript 7, Vite 8, Svelte 5) | Moyenne | Faible | Spike E ; épinglage ; Renovate en mode manuel avant gel | Échec `svelte-check` |
| R-10 | Dérive de périmètre | Élevée | Élevé | Gel du périmètre §2 ; tout ajout passe par un changement formel ; M9 = zéro fonctionnalité | Tickets « petit ajout » |
| R-11 | Signature / notarisation retardées (comptes, certificats) | Moyenne | Moyen | Démarrer les démarches **dès M0** | Pas de certificat à M5 |
| R-12 | Licences incompatibles découvertes tard | Faible | Élevé | `cargo deny` dès M0 ; revue juridique avant M9 | Alerte `deny` |
| R-13 | Perte de données par un bug d'écriture | Faible | **Critique** | Écriture atomique, `.swp`, `.bak`, tests de crash, bêta dédiée | Un seul cas signalé = arrêt de release |
| R-14 | Équipe réduite / absences | Moyenne | Moyen | Marge de 25 % ; connaissances partagées (revues croisées) ; documentation des ADR | Vélocité < 70 % du plan |
| R-15 | Injection via assets déposés de l'extérieur | Moyenne | Élevé | Validation stricte ; échappement ; tests §10.7 ; shell-escape désactivé | Test d'injection rouge |

---

## 14. Checklist finale Go / No-Go

Cochez chaque ligne **avec une preuve** (lien CI, rapport, capture) avant de tagger `v1.0.0`.

### 14.1 Produit
- [ ] Toutes les US du périmètre §2.2 ont leur critère d'acceptation vérifié (preuve liée)
- [ ] Aucune fonctionnalité hors périmètre n'est visible dans l'UI (ou marquée « bêta »)
- [ ] Étiquettes « bêta » justifiées et documentées (ex. SyncTeX si risque R-05 retenu)

### 14.2 Qualité technique
- [ ] G1 → G8 verts sur la **même** build candidate
- [ ] Aucun `unwrap`/`panic` hors tests (lint) ; `unsafe` : 0 occurrence
- [ ] Journaux : aucun contenu de document, rotation OK
- [ ] Benchmarks ≥ budgets §11.3 ; aucune régression > 10 %

### 14.3 Données & formats
- [ ] Schémas `tab.v1` et `tikz.v1` publiés, gelés, testés sur le corpus `assets-dropins`
- [ ] Test de migration/rétro-lecture en place pour chaque format
- [ ] Récupération sur crash validée (G8) ; bêta sans perte de données (G16)

### 14.4 Sécurité & conformité
- [ ] Tests §10.7 verts ; revue de sécurité signée
- [ ] `cargo deny` / `cargo audit` / `npm audit` propres
- [ ] SBOM et page « Licences » générés ; revue des licences signée
- [ ] Installateurs signés/notarisés ; mise à jour signée testée

### 14.5 Expérience
- [ ] fr / en / ar complets ; revue par locuteurs natifs
- [ ] Accessibilité : parcours critiques validés
- [ ] Premier lancement testé sur machine vierge, hors ligne après préchauffage

### 14.6 Organisation
- [ ] Notes de version, guide utilisateur, documentation des formats publiés
- [ ] Plan de support et de retour arrière prêt ; build précédente archivée
- [ ] Signature **go** du responsable produit, du responsable qualité et du responsable technique

---

## 15. Annexes

### Annexe A — Commandes de développement (à mettre dans `justfile` ou `xtask`)

```bash
# Qualité
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo nextest run --workspace
cargo deny check
cargo audit

# Contrôles du projet
cargo xtask check-deps        # graphe de dépendances interne autorisé
cargo xtask check-i18n        # parité des catalogues fr/en/ar
cargo xtask gen-types         # ts-rs → app/ui/src/lib/bindings
cargo xtask gen-schemas       # schemars → schemas/*.json (doit être à jour)

# Fuzzing (nocturne)
cargo fuzz run parse_log -- -max_total_time=900

# Application
pnpm --dir app/ui install
pnpm --dir app/ui tauri dev
pnpm --dir app/ui tauri build
```

### Annexe B — Format des assets (référence v1 gelée à la 1.0.0)

**`Tableau/<nom>.tab.json`** — champs : `version` (obligatoire, entier), `name`, `environment` (`tabular | tabularx | longtable | booktabs`), `width`, `packages`, `columns`, `header`, `rows`, `caption`, `label`, `rules` (`top`, `mid`, `bottom`). Tout autre champ est **conservé tel quel**. Le schéma JSON officiel est généré depuis les types Rust (`schemars`) dans `schemas/tab.v1.schema.json` et validé par la CI.

**`TikZ/<nom>.tikz.json`** — champs : `version`, `name`, `library` (`tikz` en 1.0), `packages`, `canvas` (`width`, `height`, `unit`), `layers`, `elements` (`node`, `line`, `arrow`, `rect`, `circle`, `label`), `styles`. Schéma : `schemas/tikz.v1.schema.json`.

**Fichiers générés** (`*.tex`, `*.tikz`) : jamais sources de vérité ; en-tête `% Généré par LaTeXed`. Les fichiers `.tikz` déposés **sans** JSON sont traités comme opaques.

### Annexe C — Exemple de test de propriété (`resolve` ne sort jamais du workspace)

```rust
// crates/latexed-fs/tests/jail_props.rs
use latexed_fs::WorkspaceRoot;
use proptest::prelude::*;

proptest! {
    #[test]
    fn resolve_never_escapes(rel in ".{0,80}") {
        let dir = tempfile::tempdir().unwrap();
        let root = WorkspaceRoot::open(dir.path()).unwrap();
        if let Ok(p) = root.resolve(&rel) {
            // Tout chemin accepté est situé sous la racine canonique.
            prop_assert!(p.starts_with(dir.path().canonicalize().unwrap()));
        }
    }
}
```

### Annexe D — Exemple de test d'instantané (`insta`) pour le générateur de tableaux

```rust
// crates/latexed-assets/tests/table_snapshots.rs
use latexed_assets::table::{TableKind, TableModel};

#[test]
fn booktabs_with_merge_and_caption() {
    let json = include_str!("fixtures/booktabs_merge.tab.json");
    let model: TableModel = serde_json::from_str(json).unwrap();
    let tex = TableKind::generate(&model).unwrap();
    insta::assert_snapshot!(tex);              // fichier .snap versionné
    assert_eq!(tex, TableKind::generate(&model).unwrap()); // déterminisme
}
```

### Annexe E — Modèle de fiche de ticket (Definition of Ready / Done)

| Definition of Ready | Definition of Done |
|:--------------------|:-------------------|
| Critères d'acceptation Given/When/Then écrits | Code relu (≥ 1 relecteur), CI verte |
| Cas limites et erreurs listés | Tests unitaires **et** au moins un test d'intégration si le composant touche FS/processus |
| Impact i18n/RTL évalué | Chaînes dans les 3 catalogues ; captures RTL si UI |
| Impact sur les formats évalué | Migration + test si format modifié |
| Estimation ≤ 3 jours | Documentation et CHANGELOG mis à jour |

### Annexe F — Journal des vérifications effectuées (5 décembre 2026)

| Élément | Source interrogée | Résultat clé |
|:--------|:------------------|:-------------|
| Versions Rust | Index crates.io | Voir §3.1 |
| `martensite-pdf` | API crates.io | Contrat de rasterisation + backend vide de test |
| `oxpdf-render` | API et index crates.io | Jeune, historique de versions incohérent |
| `texquill` | API crates.io | v1.0.0, 14 téléchargements |
| `texlab` | API crates.io | 4.3.2, ≈ 19 000 téléchargements |
| `tauri-specta` | Index crates.io | Stable = Tauri v1 ; v2 en RC |
| `wasmtime` | Index crates.io | Stable 48.0.11 (MSRV 1.95.0) |
| Paquets npm | Registre npm | Voir §3.2 |
| Tectonic (moteur) | API crates.io | 0.17.0 ; dérivé de XeTeX |

**Éléments volontairement non affirmés** (à mesurer pendant M0/M2) : syntaxe exacte de la ligne de commande Tectonic dans la version livrée, format/emplacement du SyncTeX produit, durée du premier lancement, taille du cache LaTeX, compatibilité mutuelle exacte `notify` 9 / `notify-debouncer-full` 0.8, compatibilité TypeScript 7 avec la chaîne Svelte.

---

**Fin du document — Plan de réalisation LaTeXed v1.0.0**

*Prochaines étapes suggérées : (1) valider le périmètre §2 avec l'équipe ; (2) lancer M0 avec les cinq spikes ; (3) transformer chaque jalon en tickets avec les critères Given/When/Then de §2.4 et §10.*
