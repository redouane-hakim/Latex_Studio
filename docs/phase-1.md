# Phase 1 — Abstractions critiques : bilan

**Date** : 6 décembre 2026 · **Statut** : ⏸️ en attente de validation humaine

## Livré

| Crate | Contrats | Mock (feature `mock`) | Tests |
|:--|:--|:--|:-:|
| `latexed-core` | `SourceLocation`, `Diagnostic`, `Severity`, `EventStream` | — | 11 |
| `latexed-build` | `Compiler`, `BuildProfile`, `BuildHook`, `PdfRenderer` | `MockCompiler`, `MockProfile`, `MockHook`, `MockPdfRenderer` | 12 |
| `latexed-draw` | `DrawingBackend`, modèle `Drawing` | `MockBackend` | 7 |
| `latexed-assets` | `AssetRepository<T>`, `Asset`, `AssetName` | `InMemoryRepository`, `NoteAsset` | 15 |
| `latexed-index` | `ProjectIndex` | `InMemoryIndex` | 7 |
| `latexed-plugins` *(nouvelle)* | `Plugin`, `Capability`, `PluginManifest` | `EchoPlugin` | 5 |
| `latexed-vault` | politique de mot de passe (phase 0) | — | 4 |
| `latexed-app` | commande IPC `app_info` (phase 0) | — | 1 |

**Total : 62 tests.**

Documentation : `docs/adr/0003-abstractions.md`. Corrections de la phase 0 : formatage,
dépendances inutilisées, exception ciblée pour `generate_context!`.

## Vérifié (Rust 1.100.1, Linux)

| Contrôle | Résultat |
|:--|:--|
| `cargo build` (hors Tauri) | ✅ 0 avertissement |
| `cargo clippy --workspace --all-targets --all-features -- -D warnings` | ✅ |
| `cargo test` (toutes les crates, features `mock`) | ✅ 62 tests |
| `cargo fmt --all -- --check` | ✅ |
| `cargo xtask all` | ✅ 14 crates, 15 clés × 3 langues |
| `cargo check` / `clippy` / `test` de `latexed-app` (Tauri) | ✅ |
| `cargo run -p latexed-cli -- info` | ✅ |
| Frontend : check, lint, format, 9 tests, build | ✅ (phase 0, inchangé) |

Chaque trait est testé **sous forme d'objet** (`Box<dyn …>`), ce qui prouve qu'il est utilisable
avec plusieurs implémentations choisies à l'exécution.

## Corrigé grâce à la compilation réelle
- `unnecessary_literal_bound`, `assert_is_empty`, `trivially_copy_pass_by_ref`, `doc_markdown`
  (clippy 1.100) dans le code de la phase 1.
- `rustfmt` : plusieurs fichiers de la phase 0 n'étaient pas formatés.
- `generate_context!` utilise `eprintln!` : exception limitée à une ligne.
- Dépendances déclarées mais inutilisées (avertissements cargo) : retirées des manifestes,
  versions conservées en commentaire dans `Cargo.toml`.

## NON vérifié
- **Version de Rust** : validé avec la **1.100.1**, pas avec la 1.95.0 de `rust-toolchain.toml`
  (aucun `rustup` dans le sandbox). Si la 1.95.0 donne un avertissement différent, le signaler.
- **Fenêtre Tauri** : le code compile et ses tests passent, mais la fenêtre n'a jamais été
  **affichée** (pas d'écran). `npm run dev` reste à essayer chez vous.
- **Docker** : `Dockerfile` et `docker-compose.yml` n'ont pas été exécutés.
- **`cargo deny` / `cargo audit`** : non lancés.
- **Windows et macOS** : non testés.

## Points à valider (voir ADR 0003)
1. `async-trait` plutôt que les `async fn` natives.
2. `EventStream` unique, fermé en l'abandonnant.
3. Erreur LaTeX = résultat, pas erreur Rust.
4. `PdfRenderer` dans `latexed-build`, `DrawingBackend` dans `latexed-draw`.
5. Crate `latexed-plugins` créée dès maintenant (trait seul).
6. Limite : champs inconnus conservés seulement à la racine d'un `Drawing`.

## Critère de sortie (prompt maître)
- [x] Tous les traits compilent
- [x] Tous les mocks passent leurs tests
- [x] `cargo test --workspace` vert

## Prochaine phase
**Phase 2 — Compilation & PDF** : `TectonicCompiler` (processus enfant, délai de 60 s, arrêt de
l'arbre de processus), commandes IPC `compile_project` / `render_pdf_page` / `cancel_compilation`,
bouton « Compiler » et aperçu avec PDF.js.
⏸️ **Ne démarre qu'après validation de cette phase.**
