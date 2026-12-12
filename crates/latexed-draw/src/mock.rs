//! Moteur de dessin factice, pour tester sans connaître TikZ.

use std::collections::BTreeSet;
use std::fmt::Write;

use crate::backend::{DrawError, DrawingBackend, GeneratedDrawing};
use crate::model::{Drawing, DrawingLibrary, Element};

/// Génère un pseudo-code lisible : une ligne par élément.
#[derive(Debug, Clone, Copy, Default)]
pub struct MockBackend;

impl DrawingBackend for MockBackend {
    fn id(&self) -> &'static str {
        "mock-tikz"
    }

    fn library(&self) -> DrawingLibrary {
        DrawingLibrary::Tikz
    }

    fn generate(&self, drawing: &Drawing) -> Result<GeneratedDrawing, DrawError> {
        if drawing.library != self.library() {
            return Err(DrawError::WrongLibrary {
                expected: self.library(),
                found: drawing.library,
            });
        }

        let mut ids = BTreeSet::new();
        for element in &drawing.elements {
            if let Element::Node { id, .. } = element {
                if !ids.insert(id.as_str()) {
                    return Err(DrawError::DuplicateNode(id.clone()));
                }
            }
        }

        let mut source = String::from("\\begin{tikzpicture}\n");
        for element in &drawing.elements {
            match element {
                Element::Node {
                    id, position, text, ..
                } => {
                    let [x, y] = position;
                    let _ = writeln!(source, "  \\node ({id}) at ({x:.2},{y:.2}) {{{text}}};");
                }
                Element::Arrow { from, to, .. } => {
                    for end in [from, to] {
                        if !ids.contains(end.as_str()) {
                            return Err(DrawError::UnknownNode(end.clone()));
                        }
                    }
                    let _ = writeln!(source, "  \\draw[->] ({from}) -- ({to});");
                }
                Element::Circle { radius, .. } if *radius <= 0.0 => {
                    return Err(DrawError::InvalidGeometry(format!(
                        "rayon non positif : {radius}"
                    )));
                }
                Element::Line { .. }
                | Element::Rect { .. }
                | Element::Circle { .. }
                | Element::Label { .. } => {
                    let _ = writeln!(source, "  % élément non détaillé par le mock");
                }
            }
        }
        source.push_str("\\end{tikzpicture}\n");

        Ok(GeneratedDrawing {
            source,
            required_packages: drawing.packages.clone(),
        })
    }
}
