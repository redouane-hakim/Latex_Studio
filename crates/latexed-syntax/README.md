# latexed-syntax

Interface unique `LatexSyntax` : outline, labels, références, \input/\include.

| | |
|:--|:--|
| **Rôle** | Analyse syntaxique LaTeX (tree-sitter) avec analyseur de repli. |
| **Phase** | 4 |
| **Dépendances internes** | latexed-core |

Règle d'architecture : les dépendances ne remontent jamais.
`cargo xtask check-deps` échoue si une dépendance interdite apparaît.

```bash
cargo test -p latexed-syntax
```
