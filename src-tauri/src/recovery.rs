use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::access::Access;
use crate::error::AppError;
use crate::files::{self, Eol};

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecoveryDoc {
    pub id: String,
    pub path: Option<String>,
    pub name: String,
    pub text: String,
    pub eol: Eol,
    pub bom: bool,
    pub version: Option<String>,
}

impl RecoveryDoc {
    pub fn checked(self, access: &Access) -> Result<Self, AppError> {
        Ok(Self {
            path: access.check_stored(self.path)?,
            ..self
        })
    }
}

pub fn write(dir: &Path, doc: &RecoveryDoc) -> Result<(), AppError> {
    let path = file_of(dir, &doc.id)?;
    let json = serde_json::to_string(doc).map_err(AppError::other)?;
    fs::create_dir_all(dir).map_err(AppError::at(dir))?;
    files::save(&path, &json, Eol::Lf, false, None)?;

    Ok(())
}

pub fn list_all(dir: &Path) -> Vec<RecoveryDoc> {
    let items = fs::read_dir(dir).into_iter().flatten();
    let paths = items.map_while(Result::ok).map(|item| item.path());
    // an interrupted write leaves the same document under a temporary name
    let copies = paths.filter(|path| path.extension().is_some_and(|e| e == "json"));
    let mut docs: Vec<RecoveryDoc> = copies
        .filter_map(|path| serde_json::from_slice(&fs::read(path).ok()?).ok())
        .collect();
    docs.sort_by(|a, b| a.id.cmp(&b.id));

    docs
}

pub fn remove(dir: &Path, id: &str) -> Result<(), AppError> {
    let path = file_of(dir, id)?;

    match fs::remove_file(&path) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(AppError::at(&path)(error)),
        _ => Ok(()),
    }
}

fn file_of(dir: &Path, id: &str) -> Result<PathBuf, AppError> {
    let valid = |c: char| c.is_ascii_alphanumeric() || c == '-';
    if id.is_empty() || !id.chars().all(valid) {
        return Err(AppError::NotAllowed {
            path: id.to_owned(),
        });
    }

    // the prefix keeps a device name such as CON from being the whole name
    Ok(dir.join(format!("copy-{id}.json")))
}

#[cfg(test)]
mod tests {
    use super::*;

    const BAD_IDS: [&str; 8] = ["", "..\\x", "../x", "a.b", "a b", "a:b", "ş", "a\0"];

    fn doc(id: &str) -> RecoveryDoc {
        RecoveryDoc {
            id: id.to_owned(),
            path: Some("C:\\Notlar\\Ekşi maya.md".to_owned()),
            name: "Ekşi maya.md".to_owned(),
            text: "çğış\n\"\\\u{0}\r\n".to_owned(),
            eol: Eol::Crlf,
            bom: true,
            version: Some("1a".to_owned()),
        }
    }

    fn ids(dir: &Path) -> Vec<String> {
        list_all(dir).into_iter().map(|doc| doc.id).collect()
    }

    #[test]
    fn copy_is_written_listed_and_removed() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("yeni\\recovery");
        assert!(list_all(&folder).is_empty());

        let untitled = RecoveryDoc {
            path: None,
            version: None,
            ..doc("b-2")
        };
        write(&folder, &untitled).unwrap();
        write(&folder, &doc("A-1")).unwrap();
        assert_eq!(list_all(&folder), [doc("A-1"), untitled]);

        remove(&folder, "A-1").unwrap();
        assert_eq!(ids(&folder), ["b-2"]);
        remove(&folder, "A-1").unwrap();
        remove(&dir.path().join("yok"), "A-1").unwrap();
    }

    #[test]
    fn second_copy_replaces_the_first() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), &doc("a")).unwrap();
        let newer = RecoveryDoc {
            text: "yeni".to_owned(),
            ..doc("a")
        };
        write(dir.path(), &newer).unwrap();
        assert_eq!(list_all(dir.path()), [newer]);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn broken_copy_is_skipped_and_kept() {
        let dir = tempfile::tempdir().unwrap();
        for id in ["a", "b", "c"] {
            write(dir.path(), &doc(id)).unwrap();
        }
        let broken = dir.path().join("copy-b.json");
        fs::write(&broken, "{\"id\":\"b\",").unwrap();
        fs::create_dir(dir.path().join("copy-d.json")).unwrap();

        assert_eq!(ids(dir.path()), ["a", "c"]);
        assert_eq!(fs::read(&broken).unwrap(), b"{\"id\":\"b\",");
    }

    #[test]
    fn leftovers_of_a_broken_write_are_not_listed() {
        let dir = tempfile::tempdir().unwrap();
        write(dir.path(), &doc("a")).unwrap();
        for leftover in [".tmpAbC123", ".tmpAbC123.bak"] {
            fs::copy(dir.path().join("copy-a.json"), dir.path().join(leftover)).unwrap();
        }
        assert_eq!(ids(dir.path()), ["a"]);
    }

    #[test]
    fn id_cannot_leave_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("recovery");
        for id in BAD_IDS {
            assert!(matches!(
                write(&folder, &doc(id)),
                Err(AppError::NotAllowed { .. })
            ));
            assert!(matches!(
                remove(&folder, id),
                Err(AppError::NotAllowed { .. })
            ));
        }
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn device_names_are_harmless() {
        let dir = tempfile::tempdir().unwrap();
        let devices = ["AUX", "COM1", "CON", "LPT1", "NUL", "PRN"];
        for id in devices {
            write(dir.path(), &doc(id)).unwrap();
        }
        assert_eq!(ids(dir.path()), devices);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), devices.len());

        for id in devices {
            remove(dir.path(), id).unwrap();
        }
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn only_allowed_paths_can_be_stored() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::write(root.join("Not.md"), "a").unwrap();
        let mut access = Access::default();
        access.allow_file(&root.join("Not.md")).unwrap();

        let at = |name: &str| RecoveryDoc {
            path: Some(root.join(name).display().to_string()),
            ..doc("a")
        };
        assert_eq!(at("NOT.md").checked(&access).unwrap(), at("Not.md"));
        assert!(matches!(
            at("gizli.md").checked(&access),
            Err(AppError::NotAllowed { .. })
        ));

        let untitled = RecoveryDoc {
            path: None,
            ..doc("a")
        };
        assert!(untitled.checked(&access).is_ok());
    }
}
