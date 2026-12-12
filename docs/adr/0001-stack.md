# ADR 0001 — Choix de la stack technique

- **Statut** : accepté (phase 0)
- **Date** : 5 décembre 2026
- **Principe directeur** : pour chaque besoin, retenir l'outil **stable, robuste et le plus utilisé**.

## Contexte

Le prompt maître fixait une stack « non négociable ». Le plan de réalisation
(`docs/specs/plan-realisation-v1.0.0.md`) a ensuite audité chaque dépendance et
trouvé plusieurs éléments inutilisables en 1.0. Les versions ci-dessous ont été
**revérifiées sur crates.io et npm le 5 décembre 2026**.

## Décisions

| Besoin | Prévu dans le prompt | Retenu | Raison |
|:--|:--|:--|:--|
| Aperçu PDF | `oxpdf-render` / `martensite-pdf` | **PDF.js** (`pdfjs-dist`) dans la WebView | `martensite-pdf` est un contrat sans moteur de rendu ; `oxpdf-render` est trop jeune (58 téléchargements). PDF.js apporte sélection de texte, recherche, zoom et accessibilité. Le trait `PdfRenderer` reste côté Rust pour l'avenir. |
| Base de données | `sqlx` | **`rusqlite`** (`bundled`) | Base locale mono-utilisateur : pas besoin d'async côté SQL. Plus simple, plus utilisé, SQLite embarquée. |
| Compilation | crate `tectonic` | **`tectonic` en processus enfant** | Évite de compiler HarfBuzz/ICU/FreeType dans notre build ; permet l'arrêt brutal et le délai maximal (règle d'architecture n° 3). |
| i18n Rust | `i18n-rs` | **`rust-i18n`** | Crate de référence confirmée. Catalogues JSON partagés avec le frontend. |
| Types IPC | — | **`ts-rs`** (à partir de la phase 1) | `tauri-specta` n'a que des versions candidates pour Tauri 2. |
| Parser LaTeX | `tree-sitter-latex` | `tree-sitter-latex` **+ analyseur de repli** (phase 4) | Crate jeune : un spike valide la grammaire sur un corpus réel. |
| LSP | TeXquill | **`texlab`** (phase 8) | TeXquill : 14 téléchargements. |
| Plugins | `wasmtime` en 1.0 | hôte WASM reporté après le MVP ; **trait `Plugin` défini en phase 1** (crate `latexed-plugins`) | Un SDK ne se fige qu'après usage réel, mais le contrat doit exister tôt (voir ADR 0003). |
| TypeScript | — | **5.9.3** (pas 7.0.2) | Version majeure récente ; 5.9 est la plus répandue et compatible avec `svelte-check`. À réévaluer. |
| Gestionnaire npm | — | **npm** (workspaces) | Imposé par le prompt ; une seule commande `npm install` pour tout le dépôt. |
| Dossiers | — | `src-tauri/` et `frontend/` à la racine | Convention du prompt. Les crates suivent le plan (11 crates, voir README). |
| Lint JS | `.eslintrc` | **`eslint.config.js`** (format *flat*) | `.eslintrc` est déprécié. |

## Dépendances Rust (versions fixées dans `Cargo.toml`)

`tauri` 2.13.0 · `rusqlite` 0.43.0 · `serde` 1.0.229 · `serde_json` 1.0.154 ·
`thiserror` 2.0.21 · `anyhow` 1.0.105 · `tracing` 0.1.44 · `tokio` 1.54.1 ·
`clap` 4.6.10 · `rust-i18n` 4.2.4 · `ts-rs` 12.0.1 · `blake3` 1.8.9 ·
`tempfile` 3.27.0 · `argon2` 0.6.0 · `chacha20poly1305` 0.11.0 · `zeroize` 1.9.2 ·
`secrecy` 0.10.3 · `rand` 0.10.4 · `proptest` 1.12.0 · `insta` 1.49.0.

## Dépendances npm (versions exactes dans `frontend/package.json`)

`svelte` 5.60.2 · `vite` 8.4.1 · `typescript` 5.9.3 · `vitest` 5.1.2 ·
`@tauri-apps/api` et `@tauri-apps/cli` 2.13.0 · `eslint` 10.16.0 · `prettier` 3.10.2.

## Conséquences

- Aucune dépendance C/C++ en dehors de SQLite embarquée (`rusqlite/bundled`) et des
  bibliothèques système de la WebView, imposées par Tauri.
- La chaîne Rust est épinglée à **1.95.0** (`rust-toolchain.toml`), valeur reprise du plan.
- Toute évolution de ce tableau passe par un nouvel ADR.
