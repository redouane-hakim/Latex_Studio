# latexed-build

Compilation LaTeX et rendu PDF : les **contrats**, leurs mocks, et l'implémentation Tectonic.

| Élément | Rôle |
|:--|:--|
| `Compiler` | `version`, `compile`, `watch`, `cancel` |
| `TectonicCompiler` | lance `tectonic` comme **processus séparé** (voir ADR 0004) |
| `BuildProfile` | choisir un moteur et ses options (jamais de `shell-escape`) |
| `BuildHook` | actions avant / après compilation |
| `PdfRenderer` | page de PDF → image (miniatures, CLI) |

Garanties de `TectonicCompiler` : `--untrusted` toujours actif · délai maximal (60 s) · annulation ·
environnement vidé + liste blanche · arguments limités à une liste blanche · sortie bornée (4 Mio).

Une erreur **LaTeX** est un résultat (`CompileOutput.diagnostics`, avec fichier et ligne), pas une
erreur Rust. `CompileError` ne décrit que des pannes du moteur.

| | |
|:--|:--|
| **Phase** | 1 (traits, mocks) · 2 (`TectonicCompiler`) |
| **Dépendances internes** | latexed-core |

```bash
cargo test -p latexed-build
# Avec un vrai Tectonic :
LATEXED_REAL_TECTONIC=/chemin/vers/tectonic cargo test -p latexed-build real_tectonic
```
Les tests qui simulent un moteur (`FAKE_ENGINE`) ne tournent que sous Unix (Linux, macOS).
