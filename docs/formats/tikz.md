# Format `TikZ/<nom>.tikz.json` — version 1

Modèle structuré d'un dessin. Fichier **source de vérité** ; `TikZ/<nom>.tikz`
est **généré**. Un fichier `.tikz` déposé **sans** JSON est traité comme **opaque** :
affiché, éditable en texte, mais **jamais réécrit** par une régénération.

> Statut : **schéma v1 gelé à la 1.0.0**. Schéma JSON : `schemas/tikz.v1.schema.json`.
> En phase 0 ce document est un squelette ; il sera complété en phase 6.

| Champ | Type | Obligatoire | Description |
|:--|:--|:-:|:--|
| `version` | entier | oui | Version du format (`1`). |
| `name` | texte | oui | Nom du dessin. |
| `library` | `tikz` | oui | Bibliothèque (`pgfplots`, `circuitikz`, `pstricks` : 1.1). |
| `packages` | liste de textes | non | Bibliothèques TikZ (`positioning`, `arrows.meta`…). |
| `canvas` | `{width, height, unit}` | non | Dimensions de la zone de dessin. |
| `elements` | liste | oui | `node`, `line`, `arrow`, `rect`, `circle`, `label`. |
| `styles` | objet | non | Styles globaux (ex. `"every node": "font=\\small"`). |

## Exemple
```json
{
  "version": 1,
  "name": "schema-architecture",
  "library": "tikz",
  "packages": ["tikz", "positioning", "arrows.meta"],
  "canvas": { "width": 12, "height": 8, "unit": "cm" },
  "elements": [
    { "type": "node", "id": "A", "position": [2, 6], "text": "Client", "shape": "rectangle", "style": "draw, rounded corners" },
    { "type": "node", "id": "B", "position": [6, 6], "text": "Serveur", "shape": "rectangle", "style": "draw" },
    { "type": "arrow", "from": "A", "to": "B", "style": "-{Latex}", "label": "HTTP" }
  ],
  "styles": { "every node": "font=\\small" }
}
```
