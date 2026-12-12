# latexed-i18n

Charge les catalogues du dossier `locales/` et fournit la traduction côté Rust.

| | |
|:--|:--|
| **Rôle** | Catalogues de traduction fr / en / ar, partagés avec le frontend. |
| **Phase** | 3 |
| **Dépendances internes** | latexed-core |

Règle d'architecture : les dépendances ne remontent jamais.
`cargo xtask check-deps` échoue si une dépendance interdite apparaît.

```bash
cargo test -p latexed-i18n
```
