# ADR 0003 — Abstractions de la phase 1 : traits asynchrones, flux d'événements, mocks

- **Statut** : accepté (phase 1), en attente de validation humaine
- **Date** : 6 décembre 2026
- **Impact** : toutes les phases suivantes (ce sont les contrats du projet)

## Contexte

La phase 1 définit les contrats (traits) avant toute implémentation : `Compiler`,
`BuildProfile`, `BuildHook`, `PdfRenderer`, `DrawingBackend`, `AssetRepository<T>`,
`ProjectIndex`, `Plugin`. Plusieurs choix transversaux conditionnent leur forme.

## Décisions

### 1. `async-trait` pour les traits asynchrones
Les `async fn` natives des traits ne permettent pas l'objet (`Box<dyn Compiler>`).
Or l'application choisit un moteur à l'exécution (Tectonic, TeX Live, distant) et
les plugins sont, par nature, dynamiques. **`async-trait` 0.1.92** est la solution
standard et stable. Les tests utilisent déjà chaque trait sous forme d'objet : si un
trait cessait d'être utilisable ainsi, un test échouerait.

*Contrepartie* : une allocation par appel asynchrone, négligeable ici (compilation,
disque, rendu PDF).

### 2. Un seul mécanisme de flux : `EventStream` (dans `latexed-core`)
`Compiler::watch` et `AssetRepository::watch_changes` renvoient un `EventStream<E>`.
**Pas de fonction « stop »** : on ferme le flux en l'abandonnant, et le producteur le
détecte (`sender.is_closed()`). Cela évite les écoutes oubliées.

### 3. Erreur LaTeX ≠ erreur Rust
Une erreur de LaTeX est un **résultat** (`CompileOutput.diagnostics`, `pdf = None`).
`CompileError` ne contient que des échecs du **moteur** : annulation, délai dépassé,
moteur absent, requête invalide, E/S. L'interface peut ainsi afficher les erreurs
cliquables sans traiter une faute de frappe comme une panne.

### 4. L'appelant choisit le `JobId`
Il peut annuler une compilation avant même que `compile` ait répondu.

### 5. Mocks derrière la feature `mock`
Chaque crate de contrat expose ses implémentations factices avec
`--features mock`. Les crates qui en dépendent (application, CLI, futurs tests
d'intégration) testent sans moteur LaTeX, sans disque, sans réseau.

### 6. Emplacement des traits (écarts avec le prompt maître)
| Trait | Prompt maître | Retenu | Raison |
|:--|:--|:--|:--|
| `PdfRenderer` | crate `latexed-pdf` | `latexed-build` | l'aperçu utilise PDF.js (ADR 0001) ; le trait ne sert qu'aux miniatures et à la CLI |
| `DrawingBackend` | `latexed-assets` | `latexed-draw` | le plan sépare modèle de dessin et dépôt ; `assets` n'a pas besoin de connaître TikZ |
| `Plugin` | crate `latexed-plugins` | `latexed-plugins` (créée) | trait seul ; hôte WASM après le MVP |

### 7. Garde-fous de sécurité inscrits dans les contrats
- `BuildSettings` n'a **aucun** champ d'exécution de commandes externes.
- `AssetName` est le seul moyen de nommer un asset ; il refuse séparateurs, `..`, points,
  caractères de contrôle, marques de direction Unicode et noms réservés Windows, mais
  accepte toutes les écritures (arabe compris).
- Un asset **externe** (sans modèle JSON) n'est jamais réécrit (`ProtectedExternal`).
- `Plugin::init` doit échouer si une capacité demandée n'est pas accordée.

### 8. Dépendances `tokio` par fonctionnalité
`tokio` n'a plus de features par défaut au niveau du workspace : chaque crate déclare
les siennes (`latexed-core` : `sync` seulement). Le cœur reste léger.

## Limites connues
- `Drawing` ne conserve que les champs inconnus du **niveau racine** ; ceux à l'intérieur
  d'un élément sont perdus à la réécriture. À traiter en phase 6.
- `ProjectIndex::index` reçoit le texte : l'appelant lit le fichier. Voulu (contenu non
  enregistré de l'éditeur), mais il faudra veiller à ne pas relire le disque deux fois.
- Les mocks utilisent une analyse volontairement naïve : ils ne valident pas la future
  grammaire tree-sitter.

## Conséquences
Toute modification d'un trait exige un nouvel ADR, car elle touche plusieurs crates.

## Addendum (phase 2, 6 décembre 2026)
Deux ajouts **non cassants** au contrat de la phase 1, décidés avec l'ADR 0004 :
- `Compiler::version()` : version lisible du moteur (« tectonic 0.15.0 »).
- `CompileError::Unsupported` : fonction non disponible pour ce moteur (ex. `watch`).
