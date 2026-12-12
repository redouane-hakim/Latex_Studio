# latexed-index

Le contrat `ProjectIndex` : titres (outline), labels, références, inclusions
(`\input` / `\include`). L'index reçoit le **texte** à analyser, donc il fonctionne aussi
sur le contenu non enregistré de l'éditeur.

| | |
|:--|:--|
| **Phase** | 1 (trait, mock naïf) · 4 (tree-sitter + SQLite) |
| **Dépendances internes** | latexed-core |

```bash
cargo test -p latexed-index
```
