//! Import et export de projets dans une nouvelle destination.
use anyhow::{ensure, Context, Result};
use std::{
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

fn append(writer: &mut ZipWriter<fs::File>, root: &Path, dir: &Path) -> Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let kind = entry.file_type()?;
        if kind.is_symlink()
            || !path.canonicalize()?.starts_with(root)
            || entry.file_name().to_string_lossy().starts_with('.')
        {
            continue;
        }
        if kind.is_dir() {
            append(writer, root, &path)?;
        } else if kind.is_file() {
            let name = path
                .strip_prefix(root)?
                .to_str()
                .context("Nom non UTF-8")?
                .replace('\\', "/");
            writer.start_file(name, SimpleFileOptions::default())?;
            io::copy(&mut fs::File::open(path)?, writer)?;
        }
    }
    Ok(())
}
pub(super) fn pack(project: &Path, output: &Path) -> Result<()> {
    let root = project.canonicalize()?;
    let dest = std::path::absolute(output)?;
    let parent = dest.parent().context("Dossier invalide")?.canonicalize()?;
    ensure!(
        !parent.starts_with(&root),
        "Placez l’archive en dehors du projet"
    );
    let tmp = tempfile::NamedTempFile::new_in(parent)?;
    let mut writer = ZipWriter::new(tmp.reopen()?);
    append(&mut writer, &root, &root)?;
    writer.finish()?.sync_all()?;
    tmp.persist_noclobber(dest)?;
    Ok(())
}

pub(super) fn unpack(source: &Path, output: &Path) -> Result<()> {
    let dest = std::path::absolute(output)?;
    ensure!(
        !dest.exists(),
        "Le dossier de destination doit être nouveau"
    );
    let stage = tempfile::tempdir_in(dest.parent().context("Dossier invalide")?)?;
    let mut zip = ZipArchive::new(fs::File::open(source)?)?;
    ensure!(zip.len() <= 10000, "Trop de fichiers");
    let mut remaining = 512 * 1024 * 1024_u64;
    for i in 0..zip.len() {
        let file = zip.by_index(i)?;
        let relative: PathBuf = file.enclosed_name().context("Chemin non autorisé")?.clone();
        ensure!(
            !file.name()?.contains([':', '\\'])
                && !file
                    .name()?
                    .split('/')
                    .any(|s| s.starts_with('.') || s.ends_with([' ', '.'])),
            "Nom non autorisé"
        );
        let path = stage.path().join(relative);
        if file.is_dir() {
            fs::create_dir_all(path)?;
            continue;
        }
        ensure!(file.size() <= remaining, "Archive trop volumineuse");
        fs::create_dir_all(path.parent().context("Chemin invalide")?)?;
        let mut out = fs::File::create_new(path)?;
        let bytes = io::copy(&mut file.take(remaining + 1), &mut out)?;
        remaining = remaining
            .checked_sub(bytes)
            .context("Archive trop volumineuse")?;
        out.flush()?;
    }
    fs::rename(stage.path(), dest)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn project_round_trip_preserves_binary_files() -> Result<()> {
        let base = tempfile::tempdir()?;
        let project = base.path().join("projet");
        fs::create_dir_all(project.join("Images"))?;
        fs::write(project.join("Images/figure.png"), [0, 255, 10])?;
        fs::write(project.join("main.tex"), "مرحبا")?;
        let zip = base.path().join("projet.zip");
        pack(&project, &zip)?;
        let dest = base.path().join("copie");
        unpack(&zip, &dest)?;
        assert_eq!(fs::read(dest.join("Images/figure.png"))?, [0, 255, 10]);
        assert_eq!(fs::read_to_string(dest.join("main.tex"))?, "مرحبا");
        assert!(unpack(&zip, &dest).is_err());
        Ok(())
    }
}
