//! Seed a writable user cache. Never modify the installed resources.
use std::collections::HashSet;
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

// A cache already seeded by an older installer has its own manifest. Append only
// new bundled entries; never replace downloaded content or mutate installed files.
fn merge_manifests(from: &Path, to: &Path) -> io::Result<()> {
    let files = match fs::read_dir(from) {
        Ok(files) => files,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    for entry in files {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let target = to.join(entry.file_name());
        let seed = fs::read_to_string(entry.path())?;
        let current = fs::read_to_string(&target)?;
        let mut present: HashSet<&str> = current.lines().collect();
        let extra: Vec<_> = seed.lines().filter(|row| present.insert(row)).collect();
        if !extra.is_empty() {
            let mut tmp = tempfile::NamedTempFile::new_in(to)?;
            tmp.write_all(current.as_bytes())?;
            if !current.is_empty() && !current.ends_with('\n') {
                tmp.write_all(b"\n")?;
            }
            for line in extra {
                writeln!(tmp, "{line}")?;
            }
            tmp.as_file().sync_all()?;
            tmp.persist(target).map_err(|error| error.error)?;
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
    let marker = target.join("seed-1.0.1-workshops-p0");
    if !marker.exists() {
        seed(&base.join("cache-tex"), &target)?;
        merge_manifests(&base.join("cache-tex/manifests"), &target.join("manifests"))?;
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

    #[test]
    fn upgrades_previous_seed_without_erasing_downloaded_manifest_entries() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().join("bundle");
        let cache = dir.path().join("user");
        fs::create_dir_all(base.join("cache-tex/manifests")).unwrap();
        fs::create_dir_all(base.join("cache-tex/files")).unwrap();
        fs::create_dir_all(cache.join("tectonic/manifests")).unwrap();
        fs::create_dir_all(cache.join("tectonic/files")).unwrap();
        fs::write(
            base.join("cache-tex/manifests/index.txt"),
            "common\nnew-workshop\n",
        )
        .unwrap();
        fs::write(base.join("cache-tex/files/new"), "new").unwrap();
        fs::write(
            cache.join("tectonic/manifests/index.txt"),
            "common\nuser-download",
        )
        .unwrap();
        fs::write(cache.join("tectonic/seed-1.0.1"), "ok").unwrap();
        prepare(&base, &cache).unwrap();
        assert_eq!(
            fs::read_to_string(cache.join("tectonic/manifests/index.txt")).unwrap(),
            "common\nuser-download\nnew-workshop\n"
        );
        assert_eq!(
            fs::read_to_string(cache.join("tectonic/files/new")).unwrap(),
            "new"
        );
        prepare(&base, &cache).unwrap();
        assert_eq!(
            fs::read_to_string(cache.join("tectonic/manifests/index.txt")).unwrap(),
            "common\nuser-download\nnew-workshop\n"
        );
    }
}
