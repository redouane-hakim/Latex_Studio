//! `cargo xtask` : contrôles propres au projet, lancés en local ou en CI.
//!
//! - `check-deps` : vérifie le sens autorisé des dépendances entre crates.
//! - `check-i18n` : vérifie que `fr`, `en` et `ar` ont exactement les mêmes clés.

// La sortie standard est l'interface de cet outil.
#![allow(clippy::print_stdout, clippy::print_stderr, clippy::disallowed_macros)]

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{bail, Context, Result};
use serde::Deserialize;
use serde_json::Value;

/// Dépendances internes autorisées pour chaque crate (sens unique, jamais de retour).
const ALLOWED: &[(&str, &[&str])] = &[
    ("latexed-core", &[]),
    ("latexed-vault", &[]),
    ("latexed-plugins", &[]),
    ("latexed-fs", &["latexed-core"]),
    ("latexed-syntax", &["latexed-core"]),
    ("latexed-index", &["latexed-core", "latexed-syntax"]),
    ("latexed-build", &["latexed-core", "latexed-fs"]),
    ("latexed-draw", &["latexed-core"]),
    (
        "latexed-assets",
        &["latexed-core", "latexed-fs", "latexed-draw"],
    ),
    ("latexed-i18n", &["latexed-core"]),
    (
        "latexed-project",
        &[
            "latexed-core",
            "latexed-fs",
            "latexed-index",
            "latexed-build",
            "latexed-assets",
            "latexed-syntax",
        ],
    ),
    (
        "latexed-cli",
        &["latexed-core", "latexed-project", "latexed-build"],
    ),
    (
        "latexed-app",
        &[
            "latexed-core",
            "latexed-build",
            "latexed-project",
            "latexed-i18n",
            "latexed-vault",
        ],
    ),
];

/// Seule crate autorisée à dépendre de Tauri.
const TAURI_CRATE: &str = "latexed-app";

/// Langues dont les catalogues doivent avoir les mêmes clés.
const LOCALES: &[&str] = &["fr", "en", "ar"];

#[derive(Deserialize)]
struct Metadata {
    packages: Vec<Package>,
}

#[derive(Deserialize)]
struct Package {
    name: String,
    dependencies: Vec<Dependency>,
}

#[derive(Deserialize)]
struct Dependency {
    name: String,
}

fn main() -> Result<()> {
    let command = std::env::args().nth(1).unwrap_or_default();
    match command.as_str() {
        "check-deps" => check_deps(),
        "check-i18n" => check_i18n(),
        "all" => {
            check_deps()?;
            check_i18n()
        }
        _ => {
            eprintln!("usage : cargo xtask <check-deps | check-i18n | all>");
            std::process::exit(2);
        }
    }
}

/// Racine du dépôt (le dossier qui contient `xtask/`).
fn repo_root() -> Result<PathBuf> {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .map(Path::to_path_buf)
        .context("impossible de trouver la racine du dépôt")
}

fn check_deps() -> Result<()> {
    let cargo = std::env::var("CARGO").unwrap_or_else(|_| "cargo".to_owned());
    let output = Command::new(cargo)
        .args(["metadata", "--format-version", "1", "--no-deps"])
        .current_dir(repo_root()?)
        .output()
        .context("échec de `cargo metadata`")?;
    if !output.status.success() {
        bail!(
            "`cargo metadata` a échoué : {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
    let metadata: Metadata =
        serde_json::from_slice(&output.stdout).context("sortie de `cargo metadata` illisible")?;

    let allowed: BTreeMap<&str, &[&str]> = ALLOWED.iter().copied().collect();
    let mut violations = Vec::new();

    for package in &metadata.packages {
        let is_internal = package.name.starts_with("latexed-");
        if is_internal && !allowed.contains_key(package.name.as_str()) {
            violations.push(format!(
                "{} : crate inconnue (à déclarer dans ALLOWED)",
                package.name
            ));
            continue;
        }
        for dependency in &package.dependencies {
            // Règle 2 : seule `latexed-app` dépend de Tauri.
            if dependency.name.starts_with("tauri") && package.name != TAURI_CRATE {
                violations.push(format!(
                    "{} dépend de `{}` : seule {TAURI_CRATE} peut dépendre de Tauri",
                    package.name, dependency.name
                ));
            }
            // Règle 3 : le sens des dépendances internes est figé.
            if dependency.name.starts_with("latexed-") && is_internal {
                let permitted = allowed.get(package.name.as_str()).copied().unwrap_or(&[]);
                if !permitted.contains(&dependency.name.as_str()) {
                    violations.push(format!(
                        "{} -> {} : dépendance interdite",
                        package.name, dependency.name
                    ));
                }
            }
        }
    }

    if violations.is_empty() {
        println!(
            "check-deps : OK ({} crates vérifiées)",
            metadata.packages.len()
        );
        Ok(())
    } else {
        for violation in &violations {
            eprintln!("  ✗ {violation}");
        }
        bail!("check-deps : {} violation(s)", violations.len())
    }
}

/// Liste à plat des clés d'un catalogue (`status.ok`, `language.fr`, ...).
fn flatten(prefix: &str, value: &Value, keys: &mut BTreeSet<String>) {
    match value {
        Value::Object(map) => {
            for (name, child) in map {
                let path = if prefix.is_empty() {
                    name.clone()
                } else {
                    format!("{prefix}.{name}")
                };
                flatten(&path, child, keys);
            }
        }
        _ => {
            keys.insert(prefix.to_owned());
        }
    }
}

fn load_keys(root: &Path, locale: &str) -> Result<BTreeSet<String>> {
    let path = root.join("locales").join(format!("{locale}.json"));
    let text =
        std::fs::read_to_string(&path).with_context(|| format!("lecture de {}", path.display()))?;
    let value: Value = serde_json::from_str(&text)
        .with_context(|| format!("JSON invalide : {}", path.display()))?;
    let mut keys = BTreeSet::new();
    flatten("", &value, &mut keys);
    Ok(keys)
}

fn check_i18n() -> Result<()> {
    let root = repo_root()?;
    let reference_locale = LOCALES.first().copied().unwrap_or("fr");
    let reference = load_keys(&root, reference_locale)?;
    let mut problems = 0_usize;

    for locale in LOCALES.iter().skip(1) {
        let keys = load_keys(&root, locale)?;
        for missing in reference.difference(&keys) {
            eprintln!("  ✗ {locale}.json : clé manquante `{missing}`");
            problems += 1;
        }
        for extra in keys.difference(&reference) {
            eprintln!(
                "  ✗ {locale}.json : clé en trop `{extra}` (absente de {reference_locale}.json)"
            );
            problems += 1;
        }
    }

    if problems == 0 {
        println!(
            "check-i18n : OK ({} clés × {} langues)",
            reference.len(),
            LOCALES.len()
        );
        Ok(())
    } else {
        bail!("check-i18n : {problems} problème(s)")
    }
}
