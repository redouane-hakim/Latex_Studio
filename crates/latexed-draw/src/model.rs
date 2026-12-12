//! Modèle d'un dessin : exactement le contenu d'un fichier `TikZ/<nom>.tikz.json`
//! (format version 1, voir `docs/formats/tikz.md`).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// Version du format de fichier prise en charge.
pub const FORMAT_VERSION: u32 = 1;

/// Bibliothèque de dessin visée par un fichier.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DrawingLibrary {
    /// TikZ (seule bibliothèque implémentée en 1.0).
    Tikz,
    /// PGFPlots (graphiques de données).
    Pgfplots,
    /// CircuiTikZ (schémas électriques).
    Circuitikz,
    /// PSTricks.
    Pstricks,
}

/// Zone de dessin.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Canvas {
    /// Largeur.
    pub width: f64,
    /// Hauteur.
    pub height: f64,
    /// Unité (`cm`, `mm`, `pt`…).
    pub unit: String,
}

/// Un élément graphique. Le champ JSON `type` choisit la variante.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Element {
    /// Nœud (boîte, cercle…) identifié par `id`.
    Node {
        /// Identifiant, utilisé par les flèches.
        id: String,
        /// Position `[x, y]` dans l'unité du canevas.
        position: [f64; 2],
        /// Texte affiché.
        text: String,
        /// Forme (`rectangle`, `circle`…).
        #[serde(default)]
        shape: Option<String>,
        /// Options TikZ (`draw, rounded corners`).
        #[serde(default)]
        style: Option<String>,
    },
    /// Flèche entre deux nœuds.
    Arrow {
        /// Identifiant du nœud de départ.
        from: String,
        /// Identifiant du nœud d'arrivée.
        to: String,
        /// Options TikZ (`-{Latex}`).
        #[serde(default)]
        style: Option<String>,
        /// Étiquette au milieu de la flèche.
        #[serde(default)]
        label: Option<String>,
    },
    /// Segment libre.
    Line {
        /// Point de départ.
        from: [f64; 2],
        /// Point d'arrivée.
        to: [f64; 2],
        /// Options TikZ.
        #[serde(default)]
        style: Option<String>,
    },
    /// Rectangle.
    Rect {
        /// Coin inférieur gauche.
        from: [f64; 2],
        /// Coin supérieur droit.
        to: [f64; 2],
        /// Options TikZ.
        #[serde(default)]
        style: Option<String>,
    },
    /// Cercle.
    Circle {
        /// Centre.
        center: [f64; 2],
        /// Rayon.
        radius: f64,
        /// Options TikZ.
        #[serde(default)]
        style: Option<String>,
    },
    /// Texte libre.
    Label {
        /// Position.
        position: [f64; 2],
        /// Texte.
        text: String,
        /// Options TikZ.
        #[serde(default)]
        style: Option<String>,
    },
}

/// Un dessin complet.
///
/// Les champs inconnus de l'objet racine sont **conservés** dans `extra` : un
/// fichier écrit par une version plus récente ou par un outil externe ne perd
/// rien quand on l'enregistre.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Drawing {
    /// Version du format.
    pub version: u32,
    /// Nom du dessin (= nom de fichier).
    pub name: String,
    /// Bibliothèque visée.
    pub library: DrawingLibrary,
    /// Bibliothèques TikZ / paquets requis (`positioning`, `arrows.meta`…).
    #[serde(default)]
    pub packages: Vec<String>,
    /// Zone de dessin.
    #[serde(default)]
    pub canvas: Option<Canvas>,
    /// Éléments, dans l'ordre de tracé.
    pub elements: Vec<Element>,
    /// Styles globaux (`"every node": "font=\\small"`).
    #[serde(default)]
    pub styles: BTreeMap<String, String>,
    /// Champs inconnus, conservés tels quels.
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_json::Value>,
}
