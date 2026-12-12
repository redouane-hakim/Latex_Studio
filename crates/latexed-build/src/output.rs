//! Analyse des messages de Tectonic (`error: …`, `warning: …`) en diagnostics.
//!
//! Format observé sur Tectonic 0.15 : une ligne par message, préfixée par sa
//! gravité, avec une position quand le moteur la connaît :
//!
//! ```text
//! error: /chemin/section2.tex:42: Undefined control sequence
//! error: error sending request for url (…)          ← sans position
//! ```
//!
//! La position `fichier:ligne:` n'a été confirmée que pour la forme générale ;
//! l'analyse fine du journal TeX (`--keep-logs`) est l'objet de la phase 4.

use std::path::{Component, Path, PathBuf};

use latexed_core::{Diagnostic, Severity, SourceLocation};

/// Message de fin que Tectonic ajoute après une vraie erreur : sans intérêt.
const NOISE_PREFIX: &str = "halted on potentially-recoverable error";

/// Extrait les diagnostics d'une sortie de Tectonic. Les chemins relatifs sont
/// résolus par rapport à `base` (le dossier du fichier maître).
pub(crate) fn parse_tectonic_output(text: &str, base: &Path) -> Vec<Diagnostic> {
    let mut diagnostics = Vec::new();
    for line in text.lines() {
        let (severity, rest) = if let Some(rest) = line.strip_prefix("error: ") {
            (Severity::Error, rest)
        } else if let Some(rest) = line.strip_prefix("warning: ") {
            (Severity::Warning, rest)
        } else {
            continue;
        };
        let rest = rest.trim();
        if rest.is_empty() || rest.starts_with(NOISE_PREFIX) {
            continue;
        }
        let diagnostic = match split_location(rest) {
            Some((path, line_number, message)) => Diagnostic::new(severity, message.trim())
                .at(SourceLocation::new(resolve(path, base), line_number)),
            None => Diagnostic::new(severity, rest),
        };
        diagnostics.push(diagnostic);
    }
    diagnostics
}

/// Sépare `chemin:ligne: message`. Gère les chemins Windows (`C:\x\a.tex:7: …`).
fn split_location(text: &str) -> Option<(&str, u32, &str)> {
    for (index, _) in text.match_indices(':') {
        if index == 0 {
            continue;
        }
        let after = &text[index + 1..];
        let digits = after.bytes().take_while(u8::is_ascii_digit).count();
        if digits == 0 {
            continue;
        }
        let Some(message) = after[digits..].strip_prefix(": ") else {
            continue;
        };
        let Ok(line) = after[..digits].parse::<u32>() else {
            continue;
        };
        return Some((&text[..index], line, message));
    }
    None
}

/// Rend le chemin absolu et retire les `./` inutiles.
fn resolve(path: &str, base: &Path) -> PathBuf {
    let path = Path::new(path);
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else {
        base.join(path)
    };
    joined
        .components()
        .filter(|component| !matches!(component, Component::CurDir))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base() -> PathBuf {
        PathBuf::from("/proj")
    }

    #[test]
    fn error_with_absolute_location() {
        let diagnostics = parse_tectonic_output(
            "error: /proj/section2.tex:42: Undefined control sequence\n",
            &base(),
        );
        assert_eq!(diagnostics.len(), 1);
        assert_eq!(diagnostics[0].severity, Severity::Error);
        assert_eq!(diagnostics[0].message, "Undefined control sequence");
        let location = diagnostics[0].location.clone().unwrap();
        assert_eq!(location.file, PathBuf::from("/proj/section2.tex"));
        assert_eq!(location.line, 42);
    }

    #[test]
    fn relative_path_is_resolved_against_the_main_file_directory() {
        let diagnostics =
            parse_tectonic_output("error: ./chap/a.tex:7: Missing $ inserted\n", &base());
        let location = diagnostics[0].location.clone().unwrap();
        assert_eq!(location.file, PathBuf::from("/proj/chap/a.tex"));
        assert_eq!(location.line, 7);
    }

    #[test]
    fn windows_drive_letter_is_not_mistaken_for_a_line_separator() {
        let diagnostics =
            parse_tectonic_output("error: C:\\proj\\a.tex:7: Missing $ inserted\n", &base());
        let location = diagnostics[0].location.clone().unwrap();
        assert_eq!(location.line, 7);
        assert_eq!(diagnostics[0].message, "Missing $ inserted");
        // Sous Linux ce chemin n'est pas absolu : il est simplement préfixé par `base`.
        assert!(location.file.to_string_lossy().ends_with("C:\\proj\\a.tex"));
    }

    #[test]
    fn message_without_location_is_kept_as_is() {
        let diagnostics = parse_tectonic_output(
            "note: connecting to https://example.org/bundle.tar\nerror: error sending request for url (https://example.org/bundle.tar)\n",
            &base(),
        );
        assert_eq!(diagnostics.len(), 1);
        assert_eq!(diagnostics[0].location, None);
        assert!(diagnostics[0].message.starts_with("error sending request"));
    }

    #[test]
    fn warnings_are_kept_and_noise_is_dropped() {
        let text = "warning: /proj/a.tex:3: Overfull \\hbox\n\
                    note: something\n\
                    caused by: dns error\n\
                    error: halted on potentially-recoverable error as specified\n";
        let diagnostics = parse_tectonic_output(text, &base());
        assert_eq!(diagnostics.len(), 1);
        assert_eq!(diagnostics[0].severity, Severity::Warning);
    }

    #[test]
    fn colon_inside_the_message_does_not_confuse_the_parser() {
        let diagnostics = parse_tectonic_output(
            "error: /proj/a.tex:5: Package foo Error: bad option: 12: x\n",
            &base(),
        );
        let location = diagnostics[0].location.clone().unwrap();
        assert_eq!(location.line, 5);
        assert_eq!(
            diagnostics[0].message,
            "Package foo Error: bad option: 12: x"
        );
    }

    #[test]
    fn empty_input_gives_no_diagnostics() {
        assert_eq!(parse_tectonic_output("", &base()), Vec::new());
    }
}
