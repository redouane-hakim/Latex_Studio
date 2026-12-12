# latexed-core

Socle commun : langues, direction du texte, erreurs. Aucune dépendance interne, aucune interface graphique.

| | |
|:--|:--|
| **Rôle** | Types, erreurs et identifiants partagés. Ne dépend d'aucune autre crate du projet. |
| **Phase** | 0 (langues) · 1 (diagnostics, flux d'événements) |
| **Dépendances internes** | aucune |

Règle d'architecture : les dépendances ne remontent jamais.
`cargo xtask check-deps` échoue si une dépendance interdite apparaît.

```bash
cargo test -p latexed-core
```
