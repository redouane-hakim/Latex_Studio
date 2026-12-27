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

## Atelier Tableau v2

Le format v1 effectivement émis par le Studio (environnement `tabular`,
`rows` rectangulaire, `format` optionnel) reste lisible. Sans fonctionnalité
avancée, le générateur conserve la version 1 et le même code LaTeX. Lorsque
l'utilisateur ajoute une fusion, un contenu multiligne, un alignement propre à
une cellule, un style Booktabs, une largeur adaptée ou une légende, le fichier
enregistré passe en version 2. Le schéma est `schemas/tab.v2.schema.json`.

Les champs directement gérés dans v2 :

- `rows` : matrice de cellules, 500 lignes, 100 colonnes et 5 000 cellules au
  maximum. Le texte est toujours échappé pour LaTeX, y compris après un import.
- `format.align` : alignement des colonnes (l, c, r) ; une cellule peut définir
  son propre alignement.
- `format.borders` : none, rows, grid, booktabs.
- `format.header` : première ligne affichée en gras et séparée du corps.
- `format.width` : natural (largeur naturelle) ou linewidth (largeur du texte).
  `format.wrap` active le retour automatique et génère un `tabularx`;
  sans retour automatique, linewidth génère un `tabular*`.
- `format.caption` et `format.label` : légende et référence facultatives.
  Une étiquette nécessite une légende, afin de référencer le compteur correct.
- `packages` : dépendances déduites lors de la génération. Le préambule du
  document maître peut être complété lors de l'enregistrement et de l'insertion.

Les fusions sont représentées uniquement par leur cellule supérieure gauche
(`rowspan`, `colspan`). Les autres positions restent présentes dans la
matrice mais vides, sans attribut de style ni fusion; aucune fusion ne peut
chevaucher une autre. Fusionner des cellules non vides nécessite une
confirmation : les contenus sont regroupés avec des retours à la ligne,
la présentation de la première cellule est conservée. L'annulation restaure
les cellules et leurs styles. Une opération structurelle qui pourrait couper
une fusion est refusée tant qu'elle n'est pas scindée.

Exemple :

```json
{
  "version": 2,
  "name": "resultats",
  "environment": "tabularx",
  "rows": [
    [{"content": "Méthode"}, {"content": "Résultats", "colspan": 2}, {"content": ""}],
    [{"content": "Baseline"}, {"content": "0,82"}, {"content": "50%"}]
  ],
  "format": {
    "align": ["l", "c", "r"],
    "borders": "booktabs",
    "header": true,
    "width": "linewidth",
    "wrap": true,
    "caption": "Résultats comparatifs",
    "label": "tab:resultats"
  },
  "packages": ["array", "booktabs", "tabularx"]
}
```

Les dispositions v1 théoriques non générées par l'ancien atelier (par exemple
un en-tête séparé ou `longtable`) ne sont pas converties silencieusement : leur
modèle original reste intact et l'atelier signale le format incompatible.
La pagination et l'import arbitraire de code TeX ne font pas partie de cette
évolution P0. L'aperçu PDF compilé reste nécessaire pour vérifier les
dimensions réelles, notamment lorsqu'un mot non sécable dépasse une colonne.


### Bordures ciblées (v2)

`format.borders` est le style global (`none`, `rows`, `columns`, `grid` ou
`booktabs`). Une cellule peut posséder `border: {"style":"grid","revision":3}`.
Les styles ciblés sont `none`, `rows`, `columns` et `grid`. Booktabs reste un
style global de publication ; les personnalisations locales utilisent des traits standards.

Sélectionnez la portée **Cellule(s)**, **Ligne(s)**, **Colonne(s)** ou **Tout le tableau**.
L'application à une zone attribue une révision identique aux cellules de cette zone.
Quand deux cellules revendiquent la même arête, le réglage de plus grande révision
s'applique ; il peut aussi supprimer le trait. Aucun trait n'est doublé. L'application
globale efface les personnalisations locales. Les révisions sont conservées dans le
JSON, l'historique et les déplacements/duplications de cellules ; les fusions masquent
les arêtes intérieures sans supprimer leurs réglages si elles sont scindées.

Le code produit utilise `\multicolumn` pour les traits verticaux variables et
`\cline` pour les segments horizontaux. La grille fine de l'éditeur est un repère ;
les traits renforcés représentent les bordures à imprimer. Les anciens modèles v1/v2
sans champ `border` gardent leur rendu.
