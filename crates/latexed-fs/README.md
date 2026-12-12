# latexed-fs

Toute lecture/écriture de fichier passe ici. Un chemin ne peut jamais sortir du workspace ouvert.

| | |
|:--|:--|
| **Rôle** | Accès disque sécurisé : confinement des chemins au workspace, écriture atomique, surveillance. |
| **Phase** | 3 |
| **Dépendances internes** | latexed-core |

Règle d'architecture : les dépendances ne remontent jamais.
`cargo xtask check-deps` échoue si une dépendance interdite apparaît.

```bash
cargo test -p latexed-fs
```
