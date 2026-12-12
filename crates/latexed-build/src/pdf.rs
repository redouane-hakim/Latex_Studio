//! Le trait [`PdfRenderer`] : transformer une page de PDF en image.
//!
//! L'interface affiche le PDF avec PDF.js. Ce trait sert au reste : miniatures,
//! rendu en ligne de commande, tests visuels.

use std::path::Path;

use async_trait::async_trait;
use thiserror::Error;

/// Format d'image produit.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ImageFormat {
    /// PNG (sans perte).
    Png,
    /// WebP (plus léger).
    Webp,
}

/// Options de rendu d'une page.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RenderOptions {
    /// Facteur d'échelle (1.0 = 72 points par pouce).
    pub scale: f32,
    /// Format de sortie.
    pub format: ImageFormat,
}

impl Default for RenderOptions {
    fn default() -> Self {
        Self {
            scale: 1.0,
            format: ImageFormat::Png,
        }
    }
}

/// Image rendue, encodée dans `format`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderedImage {
    /// Largeur en pixels.
    pub width: u32,
    /// Hauteur en pixels.
    pub height: u32,
    /// Format d'encodage de `data`.
    pub format: ImageFormat,
    /// Octets de l'image.
    pub data: Vec<u8>,
}

/// Échecs de rendu.
#[derive(Debug, Error)]
pub enum PdfError {
    /// La page demandée n'existe pas.
    #[error("page {page} hors limites (le document compte {count} pages)")]
    PageOutOfRange {
        /// Page demandée (à partir de 0).
        page: u32,
        /// Nombre de pages du document.
        count: u32,
    },
    /// Le fichier n'est pas un PDF lisible.
    #[error("PDF illisible : {0}")]
    Unreadable(String),
    /// Erreur d'entrée/sortie.
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

/// Un moteur de rendu PDF. Les pages sont numérotées **à partir de 0**.
#[async_trait]
pub trait PdfRenderer: Send + Sync {
    /// Identifiant stable du moteur de rendu.
    fn id(&self) -> &str;

    /// Nombre de pages du document.
    async fn page_count(&self, pdf: &Path) -> Result<u32, PdfError>;

    /// Rend une page entière.
    async fn render_page(
        &self,
        pdf: &Path,
        page: u32,
        options: RenderOptions,
    ) -> Result<RenderedImage, PdfError>;

    /// Rend une miniature dont le plus grand côté vaut au plus `max_edge` pixels.
    async fn render_thumbnail(
        &self,
        pdf: &Path,
        page: u32,
        max_edge: u32,
    ) -> Result<RenderedImage, PdfError>;
}
