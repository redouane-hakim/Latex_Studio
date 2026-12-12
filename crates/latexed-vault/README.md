# latexed-vault

Contrôle d'accès unique au contenu stocké (code, images, instantanés). Argon2id + XChaCha20-Poly1305 en Rust pur, effacement mémoire des secrets.

| | |
|:--|:--|
| **Rôle** | Coffre local : authentification, dérivation de clé, chiffrement des données sensibles. |
| **Phase** | 0 (politique de mot de passe) · 3 (coffre complet) |
| **Dépendances internes** | aucune |

Règle d'architecture : les dépendances ne remontent jamais.
`cargo xtask check-deps` échoue si une dépendance interdite apparaît.

```bash
cargo test -p latexed-vault
```
