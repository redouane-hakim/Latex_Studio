//! # latexed-fs
//!
//! Accès disque sécurisé.
//!
//! - Confinement de tout chemin au workspace ouvert (aucune sortie par `..`, lien symbolique ou chemin absolu).
//! - Écriture atomique : fichier temporaire puis renommage, pour ne jamais corrompre un fichier.
//! - Surveillance des changements externes (`notify`).
//!
//! **État** : squelette (phase 0). Implémentation en phase 3.
