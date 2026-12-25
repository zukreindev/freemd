use std::fs;
use std::io::{ErrorKind, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tempfile::NamedTempFile;

use crate::error::AppError;

const BOM: &[u8] = b"\xEF\xBB\xBF";

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Eol {
    Lf,
    Crlf,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDoc {
    pub path: String,
    pub name: String,
    pub text: String,
    pub eol: Eol,
    pub bom: bool,
    pub version: String,
}

pub fn read(path: &Path) -> Result<FileDoc, AppError> {
    let path = dunce::canonicalize(path).map_err(AppError::at(path))?;
    let bytes = fs::read(&path).map_err(AppError::at(&path))?;
    let content = bytes.strip_prefix(BOM).unwrap_or(&bytes);
    let text = str::from_utf8(content).map_err(|_| AppError::NotUtf8 {
        path: path.display().to_string(),
    })?;

    Ok(FileDoc {
        path: path.display().to_string(),
        name: name_of(&path),
        text: text.replace("\r\n", "\n"),
        eol: main_eol(text),
        bom: content.len() < bytes.len(),
        version: digest(&bytes),
    })
}

pub fn version(path: &Path) -> Result<Option<String>, AppError> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(digest(&bytes))),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(AppError::at(path)(error)),
    }
}

pub fn save(
    path: &Path,
    text: &str,
    eol: Eol,
    bom: bool,
    expected: Option<&str>,
) -> Result<String, AppError> {
    let bytes = encode(text, eol, bom);
    let folder = path.parent().unwrap_or(path);
    let mut temp = NamedTempFile::new_in(folder).map_err(AppError::at(path))?;

    temp.write_all(&bytes).map_err(AppError::at(path))?;
    temp.as_file().sync_all().map_err(AppError::at(path))?;

    if expected.is_some() && version(path)?.as_deref() != expected {
        return Err(AppError::ChangedOnDisk {
            path: path.display().to_string(),
        });
    }

    temp.persist(path)
        .map_err(|failed| AppError::at(path)(failed.error))?;

    Ok(digest(&bytes))
}

pub fn name_of(path: &Path) -> String {
    let name = path.file_name().unwrap_or(path.as_os_str());

    name.to_string_lossy().into_owned()
}

fn main_eol(text: &str) -> Eol {
    let crlf = text.matches("\r\n").count();
    let lf = text.matches('\n').count() - crlf;

    if crlf > lf { Eol::Crlf } else { Eol::Lf }
}

fn encode(text: &str, eol: Eol, bom: bool) -> Vec<u8> {
    let body = match eol {
        Eol::Lf => text.to_owned(),
        Eol::Crlf => text.replace('\n', "\r\n"),
    };

    [if bom { BOM } else { b"" }, body.as_bytes()].concat()
}

fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[cfg(test)]
mod tests {
    use std::fs::OpenOptions;
    use std::os::windows::fs::OpenOptionsExt;
    use std::path::PathBuf;

    use tempfile::TempDir;

    use super::*;

    const FILE_SHARE_NONE: u32 = 0;
    const FILE_SHARE_READ: u32 = 1;

    fn file(raw: &[u8]) -> (TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Not.md");
        fs::write(&path, raw).unwrap();

        (dir, path)
    }

    fn names(dir: &TempDir) -> Vec<String> {
        fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect()
    }

    #[test]
    fn round_trip_is_byte_identical() {
        for raw in [
            &b"a\nb\n"[..],
            b"a\r\nb\r\n",
            b"a",
            b"",
            b"\xEF\xBB\xBFa\r\n",
        ] {
            let (_d, p) = file(raw);
            let doc = read(&p).unwrap();
            assert!(!doc.text.contains("\r\n"));
            save(&p, &doc.text, doc.eol, doc.bom, Some(&doc.version)).unwrap();
            assert_eq!(fs::read(&p).unwrap(), raw);
        }
    }

    #[test]
    fn save_returns_the_new_version() {
        let (_d, p) = file(b"a\n");
        let saved = save(&p, "b\n", Eol::Lf, false, None).unwrap();
        assert_eq!(version(&p).unwrap(), Some(saved.clone()));
        assert_eq!(read(&p).unwrap().version, saved);
    }

    #[test]
    fn mixed_eol_uses_majority() {
        let (_d, p) = file(b"a\r\nb\r\nc\n");
        let doc = read(&p).unwrap();
        assert_eq!(doc.eol, Eol::Crlf);
        assert_eq!(doc.text, "a\nb\nc\n");
        assert_eq!(fs::read(&p).unwrap(), b"a\r\nb\r\nc\n");

        save(&p, "a\nb\nd\n", doc.eol, doc.bom, Some(&doc.version)).unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"a\r\nb\r\nd\r\n");
    }

    #[test]
    fn lone_carriage_return_stays() {
        let (_d, p) = file(b"a\rb\r\nc\r\r\n");
        let doc = read(&p).unwrap();
        assert_eq!(doc.eol, Eol::Crlf);
        assert_eq!(doc.text, "a\rb\nc\r\n");
        save(&p, &doc.text, doc.eol, doc.bom, Some(&doc.version)).unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"a\rb\r\nc\r\r\n");
    }

    #[test]
    fn rejects_non_utf8() {
        let (_d, p) = file(b"\xFF\xFEa\0");
        assert!(matches!(read(&p), Err(AppError::NotUtf8 { .. })));
        assert_eq!(fs::read(&p).unwrap(), b"\xFF\xFEa\0");
    }

    #[test]
    fn refuses_when_changed_on_disk() {
        let (d, p) = file(b"a\n");
        let doc = read(&p).unwrap();
        fs::write(&p, "disk\n").unwrap();

        let result = save(&p, "mine\n", doc.eol, doc.bom, Some(&doc.version));
        assert!(matches!(result, Err(AppError::ChangedOnDisk { .. })));
        assert_eq!(fs::read(&p).unwrap(), b"disk\n");
        assert_eq!(names(&d), ["Not.md"]);
    }

    #[test]
    fn refuses_when_deleted_on_disk() {
        let (d, p) = file(b"a\n");
        let doc = read(&p).unwrap();
        fs::remove_file(&p).unwrap();

        let result = save(&p, "mine\n", doc.eol, doc.bom, Some(&doc.version));
        assert!(matches!(result, Err(AppError::ChangedOnDisk { .. })));
        assert!(names(&d).is_empty());
    }

    #[test]
    fn expected_none_overwrites() {
        let (_d, p) = file(b"a\n");
        save(&p, "b\n", Eol::Lf, false, None).unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"b\n");
    }

    #[test]
    fn expected_none_creates() {
        let (d, p) = file(b"a\n");
        let new = p.with_file_name("Yeni.md");
        save(&new, "b\n", Eol::Crlf, true, None).unwrap();
        assert_eq!(fs::read(&new).unwrap(), b"\xEF\xBB\xBFb\r\n");
        assert_eq!(names(&d), ["Not.md", "Yeni.md"]);
    }

    #[test]
    fn deleted_file_has_no_version() {
        let (_d, p) = file(b"a\n");
        assert!(version(&p).unwrap().is_some());
        fs::remove_file(&p).unwrap();
        assert!(matches!(version(&p), Ok(None)));
        assert!(matches!(read(&p), Err(AppError::NotFound { .. })));
    }

    #[test]
    fn read_only_target_keeps_file_and_leaves_no_temp() {
        let (d, p) = file(b"a\n");
        let writable = fs::metadata(&p).unwrap().permissions();
        let mut read_only = writable.clone();
        read_only.set_readonly(true);
        fs::set_permissions(&p, read_only).unwrap();

        let result = save(&p, "b\n", Eol::Lf, false, None);
        assert!(matches!(result, Err(AppError::Denied { .. })));
        assert_eq!(fs::read(&p).unwrap(), b"a\n");
        assert!(fs::metadata(&p).unwrap().permissions().readonly());
        assert_eq!(names(&d), ["Not.md"]);

        fs::set_permissions(&p, writable).unwrap();
    }

    #[test]
    fn locked_target_keeps_file_and_leaves_no_temp() {
        for share in [FILE_SHARE_NONE, FILE_SHARE_READ] {
            let (d, p) = file(b"a\n");
            let doc = read(&p).unwrap();
            let lock = OpenOptions::new()
                .read(true)
                .share_mode(share)
                .open(&p)
                .unwrap();

            for expected in [None, Some(doc.version.as_str())] {
                let result = save(&p, "b\n", doc.eol, doc.bom, expected);
                assert!(matches!(result, Err(AppError::Denied { .. })));
                assert_eq!(names(&d), ["Not.md"]);
            }

            drop(lock);
            assert_eq!(fs::read(&p).unwrap(), b"a\n");
        }
    }

    #[test]
    fn turkish_names_work() {
        let (_d, p) = file(b"");
        let p = p.with_file_name("Ekşi maya İĞÜ.md");
        save(&p, "çğış\n", Eol::Lf, false, None).unwrap();

        let doc = read(&p).unwrap();
        assert_eq!(doc.name, "Ekşi maya İĞÜ.md");
        assert_eq!(doc.text, "çğış\n");
        assert_eq!(read(Path::new(&doc.path)).unwrap().path, doc.path);
    }

    #[test]
    fn same_file_in_other_case_has_one_path() {
        let (_d, p) = file(b"a\n");
        let doc = read(&p).unwrap();
        let other = read(&p.with_file_name("NOT.md")).unwrap();
        assert_eq!(other.path, doc.path);
        assert_eq!(other.name, "Not.md");
        assert!(!doc.path.starts_with(r"\\?\"));
    }
}
