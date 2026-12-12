# latexed-draw

Dessins structurés : le **modèle** `Drawing` (identique au fichier `TikZ/*.tikz.json`,
voir `docs/formats/tikz.md`) et le trait `DrawingBackend` qui le transforme en code.

Règle : la génération est **déterministe** (mêmes entrées, mêmes octets). Les champs inconnus
de la racine d'un fichier JSON sont conservés.

| | |
|:--|:--|
| **Phase** | 1 (trait, modèle, mock) · 6 (TikZ) |
| **Dépendances internes** | aucune |

```bash
cargo test -p latexed-draw
```
