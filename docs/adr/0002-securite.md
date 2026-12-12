# ADR 0002 — Sécurité : authentification unique et chiffrement du contenu

- **Statut** : accepté (phase 0) ; implémentation en phase 3
- **Date** : 5 décembre 2026

## Besoin exprimé

> Sécuriser l'accès aux images et au code stockés dans la base de données :
> un seul accès, par authentification, plausible.

## Interprétations retenues (à confirmer, voir « Questions ouvertes »)

- **« Plausible »** = crédible et robuste (cryptographie standard, auditée). Le
  *déni plausible* (second mot de passe qui ouvre un contenu leurre) n'est **pas**
  dans le périmètre : il change le modèle de données et se décide séparément.
- **« Un seul accès »** = un utilisateur par profil, une seule instance de
  l'application à la fois, déverrouillage obligatoire avant toute lecture.

## Décisions

### 1. Hiérarchie de clés
```
mot de passe ──Argon2id──▶ clé de déverrouillage (KEK)
                                │ déchiffre
                                ▼
                  clé de données aléatoire (DEK, 256 bits)
                                │ chiffre chaque contenu
                                ▼
         XChaCha20-Poly1305, nonce aléatoire de 24 octets par contenu
```
- Changer de mot de passe ne rechiffre que la DEK, pas toutes les données.
- Une **clé de récupération** (aléatoire, affichée une seule fois) protège aussi la DEK.
  Sans mot de passe ni clé de récupération, les données sont **irrécupérables**, par conception.

### 2. Ce qui est chiffré
| Donnée | Chiffrée |
|:--|:-:|
| Code et instantanés stockés dans SQLite | ✅ |
| Images stockées dans SQLite | ✅ |
| Fichiers du workspace sur disque | ❌ par défaut : dossier OS ordinaire (interopérabilité Git/VS Code) ; **mode coffre** optionnel envisagé en 1.1 |
| Index de projet (labels, sections dérivés du code) | à trancher en phase 4 : chiffré, ou reconstruit en mémoire (il révèle du contenu) |

### 3. Pas de dépendance C pour la cryptographie
SQLCipher est écarté (dépendance C). Le chiffrement est **applicatif**, en Rust
pur : `argon2`, `chacha20poly1305`, `zeroize`, `secrecy`, `rand`.
Paramètres Argon2id de départ : mémoire 64 MiB, 3 itérations, parallélisme 1,
à ajuster par mesure en phase 3 (cible : 0,5 à 1 s sur un poste courant).

### 4. Authentification et session
- Politique de mot de passe : 12 caractères minimum (déjà codée et testée dans `latexed-vault`).
- Verrouillage après inactivité (défaut : 10 minutes) et à la fermeture.
- Ralentissement exponentiel après échecs répétés (le compteur est persisté).
- **Instance unique** : un second lancement ramène la fenêtre existante.
- Tant que le coffre est verrouillé, **toute commande IPC sensible est refusée côté Rust**.
  Le frontend n'est jamais la barrière de sécurité.

### 5. Durcissement de l'application (déjà en place en phase 0)
- Politique CSP stricte : pas de script ni de style inline en production, pas d'`eval`, `object-src 'none'`.
- `freezePrototype` activé, `withGlobalTauri` désactivé.
- Permissions Tauri en liste blanche (`core:default` seulement).
- **Aucun `plugin-fs` exposé au frontend** : le plan le prévoyait, c'est écarté. Tout accès disque passe par `latexed-fs`, qui confine les chemins au workspace.
- `unsafe_code = "forbid"` ; `unwrap`/`expect`/`panic` interdits en production.
- Dépendances : `cargo deny` (licences, vulnérabilités, sources) et `cargo audit`.
- Compilation LaTeX : Tectonic avec exécution de commandes externes désactivée
  (option `--untrusted` à confirmer en phase 2), exécuté dans un répertoire de build dédié.

## Hors périmètre / risques résiduels
- Un logiciel malveillant qui s'exécute avec les droits de l'utilisateur **pendant que le coffre est déverrouillé**.
- Lecture de la mémoire vive pendant la session (atténué par `zeroize`, pas éliminé).
- Oubli du mot de passe **et** de la clé de récupération : perte définitive.
- Fichiers du workspace en clair sur disque tant que le mode coffre n'existe pas.

## Questions ouvertes
1. Mode coffre pour les fichiers du workspace : en 1.1 ou plus tôt ?
2. Confirmer l'interprétation de « plausible » (robuste, pas déni plausible).
3. Confirmer la clé de récupération.
