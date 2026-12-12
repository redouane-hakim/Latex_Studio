# latexed-cli

Binaire en ligne de commande, sans interface graphique.

| | |
|:--|:--|
| **Phase** | 0 (`info`) · 2 (`build`) · 12 (export) |
| **Dépendances internes** | latexed-core, latexed-project |

```bash
cargo run -p latexed-cli -- info
```

Seule crate autorisée à écrire sur la sortie standard avec `println!`.
