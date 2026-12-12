# latexed-plugins

Le **contrat** des extensions tierces (IA, thèmes, outils) : le trait `Plugin`.
L'hôte WASM (`wasmtime`) et le SDK arrivent après le MVP (phase 11).

| | |
|:--|:--|
| **Rôle** | Définir ce qu'est un plugin, ce qu'il demande (`Capability`) et ce qu'on peut lui demander (`PluginCall`). |
| **Phase** | 1 (trait) · 11 (hôte WASM, SDK) |
| **Dépendances internes** | aucune |

Principe de sécurité : un plugin ne reçoit **que** les capacités déclarées dans
son manifeste **et** accordées par l'hôte. `init` échoue sinon.

```bash
cargo test -p latexed-plugins
```
