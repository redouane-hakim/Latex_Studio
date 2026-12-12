# latexed-project

Assemble les crates métier. Utilisée par l'application ET par la CLI.

| | |
|:--|:--|
| **Rôle** | Orchestration : workspace, fichier maître, session, sauvegarde. |
| **Phase** | 3 |
| **Dépendances internes** | latexed-core, latexed-fs, latexed-index, latexed-build, latexed-assets, latexed-syntax |

Règle d'architecture : les dépendances ne remontent jamais.
`cargo xtask check-deps` échoue si une dépendance interdite apparaît.

```bash
cargo test -p latexed-project
```
