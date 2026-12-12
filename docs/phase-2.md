# Phase 2 — Compilation & aperçu PDF : bilan

**Date** : 6 décembre 2026 · **Statut** : ⏸️ en attente de validation humaine

## Livré

- **`TectonicCompiler`** (`latexed-build`) : processus séparé, `--untrusted`, délai (60 s), annulation,
  environnement vidé + liste blanche, arguments en liste blanche, sortie bornée, cache local.
- **Analyse des messages** de Tectonic (`error:` / `warning:`) en diagnostics localisés.
- **Application** : `CompileService` (testable sans Tauri) et 6 commandes IPC typées :
  `engine_status`, `choose_source_file`, `compile_project`, `cancel_compilation`, `read_pdf`, `app_info`.
- **Interface** : panneau de compilation (choix du fichier, Compiler / Annuler, messages, journal),
  aperçu PDF avec PDF.js (build legacy), navigation entre les pages, trilingue fr / en / ar.
- Évolutions du contrat : `Compiler::version()`, `CompileError::Unsupported` (ADR 0003, addendum).
- **ADR 0004** : comparaison avantages / inconvénients de chaque décision.
- `samples/` : `bonjour.tex`, `erreur.tex`, `arabe.tex`.

**Écart avec le prompt maître** : la commande `render_pdf_page` et `OxpdfRenderer` sont remplacés par
`read_pdf` (octets) + PDF.js, conformément à l'ADR 0001 (aucun moteur de rendu PDF Rust mûr).

## Vérifié

| Contrôle | Résultat |
|:--|:--|
| `cargo fmt --check` · `clippy -D warnings` (tout le workspace, Tauri compris) | ✅ |
| Tests Rust | ✅ **99** (build 38, app 12, assets 15, core 11, draw 7, index 7, plugins 5, vault 4) |
| `cargo xtask all` | ✅ 14 crates · 47 clés × 3 langues |
| Frontend : `check` · `lint` · `format` · build | ✅ |
| Frontend : tests | ✅ **16**, dont le chargement **réel** d'un PDF avec PDF.js (2 pages lues, fichier invalide refusé) |
| Détecteur `unslop-anything` | ✅ 0 résultat |
| Stabilité : tests de `latexed-build` rejoués 8 fois | ✅ 8/8 |
| **Vrai Tectonic 0.15.0** | ✅ la version est lue ; compilation hors-ligne → échec propre avec diagnostic, sans blocage |

**Critère « un timeout tue la compilation après 60 s »** : vérifié avec un faux moteur (délai de 0,4 s) :
l'erreur `Timeout` est renvoyée et le **processus n'existe plus**. Idem pour l'annulation.

## NON vérifié

- **Compilation réussie d'un vrai document avec Tectonic** : le sandbox n'a pas accès à Internet (les
  paquets de Tectonic ne peuvent pas être téléchargés). La chaîne de bout en bout avec un vrai PDF produit
  par Tectonic n'a donc **jamais tourné** ici. Les tests utilisent un faux moteur qui respecte le même contrat.
- **Format exact des erreurs TeX de Tectonic** (`fichier:ligne: message`) : relevé de mémoire sur la forme
  générale ; seul le format sans position a été observé en réel. À confirmer avec votre Tectonic ;
  l'analyse précise est la phase 4.
- **L'interface dans une vraie fenêtre** : aucune capture d'écran, aucun clic réel. Le rendu du PDF sur un
  canevas, le sélecteur de fichier natif et la CSP avec le worker PDF.js n'ont **pas** été essayés dans une WebView.
- **Windows et macOS** (processus, chemins) ; les tests avec faux moteur sont réservés à Unix.
- Docker, `cargo deny`, `cargo audit` : non lancés. Version de Rust : validé avec la 1.100.1, pas la 1.95.0.

## Comment valider chez vous (5 minutes)

```bash
# 1. Installer Tectonic, puis :
npm install && npm run dev
# 2. Choisir samples/bonjour.tex → Compiler → le PDF (2 pages) s'affiche.
# 3. Choisir samples/erreur.tex → Compiler → « Messages » liste l'erreur.
# 4. Essayer Annuler pendant une compilation ; essayer le panneau en arabe.
```

Si l'aperçu reste vide ou affiche « Impossible d'afficher le PDF » : ouvrir les outils de développement de
la WebView et chercher une violation de CSP (worker ou police) ; c'est le point le plus probable à ajuster.

## Critère de sortie (prompt maître)
- [x] Délai de 60 s qui tue la compilation (testé)
- [x] `cargo test --workspace`, `clippy`, `fmt`, `npm run check`, `npm run build` verts
- [ ] **Depuis l'UI : charger un `.tex`, cliquer « Compiler », voir le PDF** : à confirmer chez vous

## Prochaine phase
**Phase 3 — Éditeur & Workspace** : CodeMirror 6, ouverture d'un dossier, écriture atomique, auto-save,
SQLite, i18n persistante, onglets et **coffre** (authentification et chiffrement).
⏸️ Ne démarre qu'après validation de cette phase.
