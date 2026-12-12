# Phase 0 — Fondations : bilan

**Date** : 5 décembre 2026

## Livré

- Workspace Cargo : 11 crates + `xtask` + application Tauri, versions centralisées.
- Qualité : `rustfmt`, `clippy` (unwrap/expect/panic/println interdits), `cargo-deny`, `unsafe` interdit.
- `latexed-core` : langues (fr/en/ar), sens d'écriture, erreurs. 5 tests.
- `latexed-vault` : politique de mot de passe (12 caractères, comptés en Unicode). 4 tests.
- `latexed-cli` : commande `info`.
- `xtask` : `check-deps` (sens des dépendances, Tauri isolé) et `check-i18n` (parité des langues).
- Application Tauri : CSP stricte, permissions minimales, commande IPC typée `app_info`.
- Frontend Svelte 5 + TypeScript strict : accueil trilingue, RTL, mode sombre, accessibilité clavier.
- Documentation : README (lancement), ADR 0001 (stack) et 0002 (sécurité), formats et schémas JSON, `SECURITY.md`, spécifications.
- Docker (build/test) et `justfile`.

## Vérifié dans cet environnement

| Contrôle | Résultat |
|:--|:--|
| Versions des 20 crates et des paquets npm | confirmées sur crates.io / npm (5 déc. 2026) |
| `npm run check` (svelte-check + tsc) | ✅ 0 erreur, 0 avertissement |
| `npm run lint` (ESLint) | ✅ |
| `prettier --check` | ✅ |
| `npm run test` (vitest) | ✅ 9 tests |
| `npm run build` (Vite) | ✅ |
| Détecteur `unslop-anything` | ✅ 0 résultat (1 corrigé : indicateur de focus) |
| JSON (locales, schémas, config Tauri) | ✅ valides |

> **Mise à jour du 6 décembre 2026** : le code Rust a depuis été compilé et testé avec
> Rust 1.100.1 (voir `docs/phase-1.md`). La section ci-dessous décrit l'état initial ;
> `rustfmt`, `clippy` et les tests passent désormais. Restent à vérifier chez vous :
> la fenêtre (`npm run dev`), Docker, Windows et macOS.

## NON vérifié lors de la livraison initiale

Le sandbox de développement ne peut pas installer Rust. **Aucune commande `cargo`
n'a été exécutée.** Le code Rust a été relu avec soin mais n'est pas compilé.

```bash
cargo fmt --all                                         # (1) formate : peut modifier quelques lignes
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo xtask all
npm run dev                                             # la fenêtre doit s'ouvrir
```

Points précis à surveiller à la première compilation :

- `cargo fmt --all` reformatera probablement quelques lignes (je ne pouvais pas lancer rustfmt).
- Si `clippy` signale un avertissement, le corriger : la CI du prompt maître exige `-D warnings`.
- Le répertoire de lancement supposé des commandes `beforeDevCommand` / `beforeBuildCommand` de `src-tauri/tauri.conf.json` est la **racine du dépôt** (là où se trouve `package.json`). Si Tauri se plaint de `frontend/`, ajuster ces deux lignes.
- Un `cargo clippy` ou `cargo test` en mode développement ne nécessite pas `frontend/dist` ; un `cargo build --release` oui (lancer d'abord `npm --workspace frontend run build`).

Rappel : la chaîne `1.95.0` provient du plan de réalisation et n'a pas pu être confirmée ici.
Aucune capture d'écran n'a été prise (pas de navigateur disponible) : l'interface n'a pas
été contrôlée visuellement, ni en mode sombre, ni en arabe, ni à 200 % de zoom.

## Critère de sortie (prompt maître)

- [ ] `cargo build --workspace` passe : à confirmer chez vous
- [x] `npm run build` passe
- [ ] La fenêtre Tauri s'ouvre avec « Hello LaTeX Editor » : à confirmer chez vous

## Décisions à valider

Voir `docs/adr/0001-stack.md` (corrections du plan) et `docs/adr/0002-securite.md`
(questions ouvertes : mode coffre, sens de « plausible », clé de récupération).

## Prochaine phase

**Phase 1 — Abstractions critiques** : traits `Compiler`, `BuildProfile`, `BuildHook`,
`PdfRenderer`, `AssetRepository<T>`, `DrawingBackend`, `Plugin`, `ProjectIndex`, avec
implémentations `Mock` et tests. ⏸️ Arrêt de validation obligatoire à la fin de cette phase.
