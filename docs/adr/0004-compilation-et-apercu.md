# ADR 0004 — Compilation et aperçu PDF : comparaison des options

- **Statut** : accepté (phase 2)
- **Date** : 6 décembre 2026
- **Principe directeur** : pour chaque décision, comparer les options et retenir celle qui est
  **stable, robuste et la plus utilisée** pour l'usage visé (éditeur local, hors-ligne, multi-OS,
  documents non fiables).

## 1. Comment lancer Tectonic

| Option | Avantages | Inconvénients |
|:--|:--|:--|
| Crate `tectonic` dans le processus | un seul binaire ; pas de fichier externe | compile HarfBuzz/ICU/FreeType (build long, dépendances C) ; un moteur bloqué ou planté entraîne **toute l'application** ; impossible à tuer proprement |
| **Processus enfant (`tectonic` CLI)** ✅ | arrêt net par `kill` ; l'appli survit à un plantage ; pas de dépendance C ; mêmes options que la ligne de commande | un binaire à fournir ; analyse des messages sur du texte |
| TeX Live (`pdflatex`, `xelatex`) | distribution complète, paquets hors-ligne | ~4 Go ; installation lourde ; exécution de commandes externes possible ; pas autonome |

**Retenu : processus enfant.** C'est la règle d'architecture n° 3 (« worker kill-able, timeout »).
TeX Live reste possible plus tard derrière le même trait `Compiler`.

## 2. Arrêter un moteur bloqué

| Option | Avantages | Inconvénients |
|:--|:--|:--|
| **Tuer le processus + `kill_on_drop`** ✅ | aucun `unsafe` ; aucune dépendance ; multi-OS ; testé (le PID disparaît) | ne tue pas d'éventuels petits-enfants |
| Tuer tout le groupe de processus (`nix`, `process-wrap`) | arbre complet arrêté | dépendance en plus ; code propre à chaque OS (groupes Unix, *job objects* Windows) ; `unsafe` ou crate dédiée |
| Seulement `kill_on_drop` | le plus simple | pas de contrôle de l'instant ni de l'attente de la mort |

**Retenu : tuer le processus.** Avec `--untrusted`, Tectonic ne lance **aucun** sous-processus :
le cas qui justifierait l'arbre complet n'existe pas. *À revoir si on ajoute TeX Live.*

## 3. Annuler une compilation

| Option | Avantages | Inconvénients |
|:--|:--|:--|
| **`CancellationToken` (`tokio-util`)** ✅ | l'annulation « reste vraie » : annuler **avant** le démarrage fonctionne ; très utilisé | une dépendance (tokio-util, déjà dans l'écosystème tokio) |
| `tokio::sync::Notify` | aucune dépendance | une notification envoyée avant l'attente est perdue : course possible |
| Drapeau atomique + sondage | trivial | attente active ; latence |

## 4. Fournir le binaire Tectonic

| Option | Avantages | Inconvénients |
|:--|:--|:--|
| **Variable `LATEXED_TECTONIC` ou `PATH`** ✅ (maintenant) | aucun binaire dans le dépôt ; simple à tester | l'utilisateur doit l'installer ; message d'erreur guidé si absent |
| Sidecar embarqué dans l'installateur | fonctionne tout seul, hors-ligne | un binaire par plateforme à télécharger et signer ; installateur plus lourd (~15 Mo) |
| Téléchargement au premier lancement | installateur léger | réseau au premier lancement ; vérification d'intégrité à concevoir |

**Retenu : `PATH` maintenant, sidecar en phase 7** (installateurs). Le chemin est déjà abstrait
(`TectonicConfig`), donc le passage au sidecar ne change aucun contrat.

## 5. Transmettre le PDF à l'interface

| Option | Avantages | Inconvénients |
|:--|:--|:--|
| **IPC binaire (`tauri::ipc::Response`)** ✅ | octets bruts, rapide ; l'interface n'a **aucun accès disque** | API propre à Tauri 2 |
| Protocole `asset:` (`convertFileSrc`) | URL directe, mise en cache | ouvre une partie du disque à l'interface ; CSP à élargir |
| Base64 dans du JSON | simple | +33 % ; très lent au-delà de quelques Mio |
| Tableau de nombres JSON (`Vec<u8>`) | aucun code spécial | des dizaines de fois plus lent et plus volumineux |

## 6. Choisir le fichier à compiler

| Option | Avantages | Inconvénients |
|:--|:--|:--|
| Plugin dialog côté JavaScript | usage courant | l'interface obtient le **chemin** et peut le renvoyer : une interface compromise pourrait compiler n'importe quel `.tex` |
| **Sélecteur ouvert par Rust** ✅ | l'interface n'envoie **jamais de chemin** ; elle ne peut compiler que ce que l'utilisateur a choisi | un peu plus de code côté Rust |
| Champ de saisie du chemin | trivial | aucune barrière, mauvaise ergonomie |

*Provisoire* : la phase 3 remplace ce mécanisme par un workspace dont `latexed-fs` confine les chemins.

## 7. Build de PDF.js

| Option | Avantages | Inconvénients |
|:--|:--|:--|
| Build moderne | plus léger, plus rapide | exige des fonctions JavaScript récentes : les WebView (WebKitGTK de certaines distributions, anciens macOS) peuvent ne pas les avoir |
| **Build « legacy »** ✅ | fonctionne sur toutes les WebView visées | environ 30 % plus lourd (worker de 1,3 Mo) |

PDF.js 6.5.438 ; l'option `isEvalSupported` n'existe plus, donc **aucun `eval`** n'est requis par la CSP.

## 8. Forme de la commande de compilation

| Option | Avantages | Inconvénients |
|:--|:--|:--|
| **Commande bloquante, `job` choisi par l'interface** ✅ | une requête, une réponse typée ; l'annulation marche car l'id est connu d'avance | l'interface attend la réponse (acceptable : 60 s au maximum) |
| Démarrer + recevoir un événement de fin | non bloquant | état et événements à synchroniser ; plus de code d'erreur à gérer |

## 9. Garde-fous de sécurité du lancement
- `--untrusted` toujours présent (aucune commande externe, aucun `shell-escape`).
- **Liste blanche d'arguments** : seuls `--synctex`, `--keep-intermediates`, `--only-cached` passent.
  Les cas `-Z shell-escape`, `--outdir=…`, `--bundle` sont refusés (testés).
- **Environnement vidé** puis liste blanche (`PATH`, `HOME`, proxy…) : un jeton ou une clé présents
  dans l'environnement de l'application ne sont jamais transmis au moteur (testé).
- **Délai** (60 s par défaut) et **sortie bornée** (4 Mio par flux) : un document qui boucle ou inonde
  le journal ne peut ni bloquer ni saturer la mémoire (testé).
- **Dossier de build** réservé à l'application, vidé avant chaque compilation ; refus de vider une racine ;
  le PDF lu doit se trouver dans ce dossier (testé).
- **Une seule compilation à la fois.**
- CSP : ajout de `worker-src 'self' blob:`, `font-src data:`, `img-src blob:` pour PDF.js. Aucun
  `unsafe-inline` ni `unsafe-eval` en production.

## Évolutions du contrat (ADR 0003)
- `Compiler::version()` : permet d'afficher l'état du moteur et de le tester avec un mock.
- `CompileError::Unsupported` : le mode `watch` n'est pas encore implémenté.

## Limites connues
- **Format des erreurs TeX** : seuls les messages `error:` / `warning:` de Tectonic sont analysés.
  Le format `fichier:ligne:` a été relevé sur la forme générale ; l'analyse précise du journal TeX
  (`--keep-logs`) est l'objet de la phase 4. Vérifié avec un vrai Tectonic uniquement pour l'échec réseau.
- **Premier lancement** : Tectonic télécharge ses paquets ; sans Internet, la première compilation échoue
  avec un message d'erreur clair (comportement vérifié).
- **JPEG 2000 / profils ICC** : PDF.js peut avoir besoin de fichiers WASM non embarqués ; rare dans un PDF LaTeX.
- **Accessibilité du PDF** : l'aperçu est une image (canevas) ; la couche de texte (sélection, recherche) viendra plus tard.
