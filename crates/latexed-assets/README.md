# latexed-assets

Le patron **Asset Repository** : un dossier du workspace (`Tableau/`, `TikZ/`…) qui contient,
par asset, un modèle JSON éditable et un fichier LaTeX généré.

| Élément | Rôle |
|:--|:--|
| `Asset` | décrit un type d'asset (dossier, extensions, génération) |
| `AssetRepository<T>` | `list`, `load`, `save`, `delete`, `watch_changes` |
| `AssetName` | nom **validé** : impossible de sortir du dossier, l'arabe est accepté |

Règles : un asset externe sans modèle n'est jamais réécrit ; enregistrer un contenu identique
ne demande pas de recompilation.

| | |
|:--|:--|
| **Phase** | 1 (traits, dépôt en mémoire) · 5 (Tableaux) · 6 (Dessins) |
| **Dépendances internes** | latexed-core |

```bash
cargo test -p latexed-assets
```
