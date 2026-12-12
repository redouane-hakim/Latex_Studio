# Format `Tableau/<nom>.tab.json` — version 1

Modèle éditable d'un tableau LaTeX. Fichier **source de vérité** ; le fichier
`Tableau/<nom>.tex` est **généré** (jamais édité à la main, régénérable).

> Statut : **schéma v1 gelé à la 1.0.0** (SemVer). Toute évolution passe par une
> migration testée. Schéma JSON : `schemas/tab.v1.schema.json`.
> En phase 0 ce document est un squelette ; il sera complété en phase 5.

| Champ | Type | Obligatoire | Description |
|:--|:--|:-:|:--|
| `version` | entier | oui | Version du format (`1`). |
| `name` | texte | oui | Nom du tableau (= nom de fichier). |
| `environment` | `tabular` \| `tabularx` \| `longtable` | oui | Environnement LaTeX généré. |
| `width` | texte \| `null` | non | Largeur (ex. `\\textwidth`). |
| `packages` | liste de textes | non | Paquets requis (`booktabs`, `multirow`…). |
| `header` | liste de cellules | non | Ligne d'en-tête. |
| `rows` | liste de listes de cellules | oui | Lignes du tableau. |
| `caption` | texte \| `null` | non | Légende. |
| `label` | texte \| `null` | non | Étiquette `\\label`. |
| `rules` | `{top, mid, bottom}` | non | Filets (`toprule`, `midrule`, `bottomrule`). |

**Cellule** : `{ "content": "texte", "align": "l|c|r", "bold": false, "rowspan": 1, "colspan": 1 }`.

## Règles de compatibilité
1. Les **champs inconnus sont conservés tels quels** à l'enregistrement.
2. La génération est **déterministe** : même entrée, mêmes octets.
3. Un fichier déposé de l'extérieur est détecté et proposé dans la galerie.

## Exemple
```json
{
  "version": 1,
  "name": "resultats-experience",
  "environment": "tabularx",
  "width": "\\textwidth",
  "packages": ["booktabs", "multirow"],
  "header": [
    { "content": "Méthode", "align": "l", "bold": true },
    { "content": "Précision", "align": "c" }
  ],
  "rows": [
    [{ "content": "Baseline" }, { "content": "0.82" }],
    [{ "content": "Ours", "bold": true }, { "content": "0.91" }]
  ],
  "caption": "Résultats comparatifs",
  "label": "tab:results",
  "rules": { "top": "toprule", "mid": "midrule", "bottom": "bottomrule" }
}
```
