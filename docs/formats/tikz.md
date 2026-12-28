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

## Atelier TikZ P0 — format Studio v2

Le modèle graphique réellement utilisé dans le Studio v1 (rectangles/cercles avec
`x`, `y`, `text`, et flèches `from`/`to` numériques) reste lisible. Les constructions
externes de l'ancien schéma théorique que l'atelier ne comprend pas sont refusées
sans réécriture. Le fichier généré par le Studio a l'extension `.tex`.

La version 2 (`schemas/tikz.v2.schema.json`) ajoute les types `diamond` et `text`,
les dimensions indépendantes, propriétés de formes et styles de connecteurs.
Les coordonnées et dimensions internes sont en unités logiques (40 unités = 1 cm),
avec l'axe vertical du canevas opposé à celui de TikZ. Les liens utilisent les
indices des formes dans l'ordre enregistré, et sont remappés lors d'une suppression.
`fromAnchor` et `toAnchor` valent `auto`, `north`, `east`, `south` ou `west`.
Les couleurs sont des chaînes `#RRGGBB` ; `fill: "none"` désactive le remplissage.
Le champ `libraries` indique les bibliothèques TikZ nécessaires en plus de `packages`.

Un modèle créé par le Studio comporte des `elements` de type forme, suivis des
connecteurs `arrow`, et peut contenir les mêmes connexions dans `stroke.links`
pour les styles et l'édition. Le chargement vérifie leur cohérence, les indices,
les dimensions et les valeurs des styles. Les champs inconnus au niveau racine
sont préservés. Le code `.tex` modifié à la main doit être conservé : utilisez
**Enregistrer sous** pour générer une copie au lieu de l'écraser.

Exemple minimal v2 :

```json
{
  "version": 2,
  "name": "protocole",
  "library": "tikz",
  "packages": ["tikz"],
  "libraries": ["shapes.geometric"],
  "arrows": true,
  "elements": [
    {"type":"rect","x":40,"y":80,"width":96,"height":44,"text":"Collecte","rounded":true},
    {"type":"diamond","x":200,"y":80,"width":80,"height":64,"text":"Valide ?"},
    {"type":"arrow","from":0,"to":1,"fromAnchor":"east","toAnchor":"west","direction":"->","lineStyle":"dashed","label":"Vérifier"}
  ]
}
```

Les libellés restent littéraux ; le Studio n'interprète pas le TikZ arbitraire,
les macros ou les bibliothèques spécialisées de dessin.

### Tracés personnalisés (extension compatible du format v2)

Une liaison sans champ `route` reste droite, avec le même code exporté qu'avant.
Le champ optionnel peut contenir :

- `{"type":"polyline","points":[{"x":120,"y":40},{"x":160,"y":90}]}` :
  succession de points libres (1 à 32) ;
- `{"type":"orthogonal","axis":"x","position":150}` : coude à 90° ;
  `axis: "x"` signifie un segment central vertical, `axis: "y"` un segment
  central horizontal ;
- `{"type":"curve","points":[{"x":100,"y":20},{"x":160,"y":20}]}` :
  courbe de Bézier à deux poignées.

Les coordonnées sont absolues dans le canevas (40 unités = 1 cm, axe Y orienté
vers le bas). Les extrémités suivent les points d'ancrage des formes. Un déplacement
groupé des deux extrémités translate également les points du tracé. L'export
TikZ utilise les liaisons `--`, des projections orthogonales `|-` ou
`.. controls ... and ... ..` sans bibliothèque additionnelle.
Les anciens dessins v1/v2 restent lisibles ; les dessins comportant ces
nouveaux tracés nécessitent une version du Studio qui les prend en charge.
Sélectionnez un lien pour choisir le type de tracé, puis glissez les poignées.
Les coordonnées sont modifiables au clavier dans l'inspecteur ; un double-clic
sur une liaison droite ou à segments libres ajoute un point libre.
