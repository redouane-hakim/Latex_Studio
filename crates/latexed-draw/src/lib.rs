//! # latexed-draw
//!
//! Dessins structurés : le **modèle** d'un dessin ([`Drawing`], identique au
//! fichier `*.tikz.json`) et le **contrat** [`DrawingBackend`] qui le transforme
//! en code. L'implémentation TikZ arrive en phase 6 ; PGFPlots, CircuiTikZ et
//! PSTricks sont prévus ensuite, sans changer ce contrat.

mod backend;
mod model;

#[cfg(any(test, feature = "mock"))]
pub mod mock;

pub use backend::{DrawError, DrawingBackend, GeneratedDrawing};
pub use model::{Canvas, Drawing, DrawingLibrary, Element, FORMAT_VERSION};

#[cfg(test)]
mod tests {
    use super::mock::MockBackend;
    use super::*;

    /// Exemple exact de `docs/formats/tikz.md`.
    const DOC_EXAMPLE: &str = r#"{
      "version": 1,
      "name": "schema-architecture",
      "library": "tikz",
      "packages": ["tikz", "positioning", "arrows.meta"],
      "canvas": { "width": 12, "height": 8, "unit": "cm" },
      "elements": [
        { "type": "node", "id": "A", "position": [2, 6], "text": "Client", "shape": "rectangle", "style": "draw, rounded corners" },
        { "type": "node", "id": "B", "position": [6, 6], "text": "Serveur", "shape": "rectangle", "style": "draw" },
        { "type": "arrow", "from": "A", "to": "B", "style": "-{Latex}", "label": "HTTP" }
      ],
      "styles": { "every node": "font=\\small" }
    }"#;

    fn parse(json: &str) -> Drawing {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn documented_example_parses() {
        let drawing = parse(DOC_EXAMPLE);
        assert_eq!(drawing.version, FORMAT_VERSION);
        assert_eq!(drawing.library, DrawingLibrary::Tikz);
        assert_eq!(drawing.elements.len(), 3);
        assert_eq!(drawing.styles["every node"], "font=\\small");
        assert_eq!(drawing.extra, std::collections::BTreeMap::new());
    }

    #[test]
    fn unknown_root_fields_survive_a_round_trip() {
        let json = DOC_EXAMPLE.replacen('{', r#"{ "x-author-note": {"a": [1, 2]},"#, 1);
        let drawing = parse(&json);
        assert!(drawing.extra.contains_key("x-author-note"));
        let again: serde_json::Value = serde_json::to_value(&drawing).unwrap();
        assert_eq!(again["x-author-note"]["a"][1], 2);
    }

    #[test]
    fn generation_is_deterministic() {
        let backend: Box<dyn DrawingBackend> = Box::new(MockBackend);
        let drawing = parse(DOC_EXAMPLE);
        let first = backend.generate(&drawing).unwrap();
        let second = backend.generate(&drawing).unwrap();
        assert_eq!(first, second);
        assert!(first.source.contains("\\node (A) at (2.00,6.00) {Client};"));
        assert!(first.source.contains("\\draw[->] (A) -- (B);"));
        assert_eq!(
            first.required_packages,
            ["tikz", "positioning", "arrows.meta"]
        );
    }

    #[test]
    fn arrow_to_unknown_node_is_rejected() {
        let mut drawing = parse(DOC_EXAMPLE);
        drawing.elements.remove(1); // supprime le nœud B
        assert_eq!(
            MockBackend.generate(&drawing),
            Err(DrawError::UnknownNode("B".to_owned()))
        );
    }

    #[test]
    fn duplicate_node_ids_are_rejected() {
        let mut drawing = parse(DOC_EXAMPLE);
        let copy = drawing.elements[0].clone();
        drawing.elements.push(copy);
        assert_eq!(
            MockBackend.generate(&drawing),
            Err(DrawError::DuplicateNode("A".to_owned()))
        );
    }

    #[test]
    fn wrong_library_is_rejected() {
        let mut drawing = parse(DOC_EXAMPLE);
        drawing.library = DrawingLibrary::Pgfplots;
        assert_eq!(
            MockBackend.generate(&drawing),
            Err(DrawError::WrongLibrary {
                expected: DrawingLibrary::Tikz,
                found: DrawingLibrary::Pgfplots
            })
        );
    }

    #[test]
    fn non_positive_radius_is_rejected() {
        let mut drawing = parse(DOC_EXAMPLE);
        drawing.elements.push(Element::Circle {
            center: [0.0, 0.0],
            radius: -1.0,
            style: None,
        });
        assert!(matches!(
            MockBackend.generate(&drawing),
            Err(DrawError::InvalidGeometry(_))
        ));
    }
}
