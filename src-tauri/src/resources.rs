//! Seed a writable user cache. Never modify the installed resources.
use std::fs;
use std::io::{self, Write};
use std::path::Path;

fn seed(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            seed(&entry.path(), &target)?;
        } else if kind.is_file() && !target.exists() {
            let mut tmp = tempfile::NamedTempFile::new_in(to)?;
            io::copy(&mut fs::File::open(entry.path())?, &mut tmp)?;
            if let Err(e) = tmp.persist_noclobber(target) {
                if e.error.kind() != io::ErrorKind::AlreadyExists {
                    return Err(e.error);
                }
            }
        }
    }
    Ok(())
}

fn xml(path: &Path) -> String {
    path.to_string_lossy()
        .trim_start_matches(r"\\?\")
        .replace('\\', "/")
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

pub(crate) fn prepare(base: &Path, cache: &Path) -> io::Result<std::path::PathBuf> {
    let target = cache.join("tectonic");
    let marker = target.join("seed-1.0.1");
    if !marker.exists() {
        seed(&base.join("cache-tex"), &target)?;
        fs::write(marker, b"ok")?;
    }
    let fonts = cache.join("fontconfig");
    fs::create_dir_all(&fonts)?;
    let mut conf = tempfile::NamedTempFile::new_in(&fonts)?;
    write!(conf, "<fontconfig><dir>{}</dir>", xml(&base.join("fonts")))?;
    for (var, suffix) in [
        ("SystemRoot", "Fonts"),
        ("LOCALAPPDATA", "Microsoft/Windows/Fonts"),
    ] {
        if let Some(dir) = std::env::var_os(var) {
            write!(conf, "<dir>{}</dir>", xml(&Path::new(&dir).join(suffix)))?;
        }
    }
    write!(conf, "<cachedir>{}</cachedir></fontconfig>", xml(&fonts))?;
    let path = fonts.join("fonts.conf");
    conf.persist(&path).map_err(|e| e.error)?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_downloads_and_seeds_nested_files() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path();
        fs::create_dir_all(base.join("cache-tex/files")).unwrap();
        fs::write(base.join("cache-tex/files/a"), "base").unwrap();
        let cache = base.join("user");
        prepare(base, &cache).unwrap();
        let file = cache.join("tectonic/files/a");
        assert_eq!(fs::read_to_string(&file).unwrap(), "base");
        fs::write(&file, "user").unwrap();
        seed(&base.join("cache-tex"), &cache.join("tectonic")).unwrap();
        assert_eq!(fs::read_to_string(file).unwrap(), "user");
    }
}
