use std::fs;
use std::io::{Error, ErrorKind, Write};
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tempfile::{NamedTempFile, TempPath};
use windows_sys::Win32::Storage::FileSystem::ReplaceFileW;

use crate::error::{AppError, describe};

const BOM: &[u8] = b"\xEF\xBB\xBF";
const ERROR_UNABLE_TO_MOVE_REPLACEMENT_2: i32 = 1177;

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
    let mut temp = temp_beside(path)?;

    // the errors of the wrapper have no code
    let file = temp.as_file_mut();
    file.write_all(&bytes).map_err(AppError::at(path))?;
    file.sync_all().map_err(AppError::at(path))?;

    // an empty version is the one of a file that does not exist
    if let Some(expected) = expected
        && version(path)?.unwrap_or_default() != expected
    {
        return Err(AppError::ChangedOnDisk {
            path: path.display().to_string(),
        });
    }

    put(path, temp.into_temp_path())?;

    Ok(digest(&bytes))
}

pub fn temp_beside(path: &Path) -> Result<NamedTempFile, AppError> {
    let folder = path.parent().unwrap_or(path);

    NamedTempFile::new_in(folder).map_err(AppError::at(path))
}

pub fn put(path: &Path, temp: TempPath) -> Result<(), AppError> {
    match replace(path, &temp) {
        Err(error) if error.kind() == ErrorKind::NotFound => {
            temp.persist(path).map_err(|failed| failed.error)
        }
        replaced => replaced,
    }
    .map_err(AppError::at(path))
}

pub fn name_of(path: &Path) -> String {
    let name = path.file_name().unwrap_or(path.as_os_str());

    name.to_string_lossy().into_owned()
}

fn replace(path: &Path, temp: &Path) -> Result<(), Error> {
    // without a backup a failed replace can leave no file under the original name
    let backup = temp.with_extension("bak");

    match replace_file(path, temp, &backup) {
        Err(error) if error.raw_os_error() == Some(ERROR_UNABLE_TO_MOVE_REPLACEMENT_2) => {
            Err(put_back(&backup, path, error))
        }
        Err(error) => Err(error),
        Ok(()) => {
            // the new text is already in place, a leftover backup must not look like a failed save
            let _ = fs::remove_file(&backup);
            Ok(())
        }
    }
}

fn put_back(backup: &Path, path: &Path, error: Error) -> Error {
    match fs::rename(backup, path) {
        Ok(()) => error,
        Err(_) => Error::other(format!(
            "{} Dosyanın önceki hali burada duruyor: {}",
            describe(&error),
            backup.display()
        )),
    }
}

fn replace_file(path: &Path, temp: &Path, backup: &Path) -> Result<(), Error> {
    let [path, temp, backup] = [path, temp, backup].map(|p| {
        let units = p.as_os_str().encode_wide();
        units.chain([0]).collect::<Vec<u16>>()
    });

    // SAFETY: all three names are null-terminated and outlive the call
    let replaced = unsafe {
        ReplaceFileW(
            path.as_ptr(),
            temp.as_ptr(),
            backup.as_ptr(),
            0,
            ptr::null(),
            ptr::null(),
        )
    };

    if replaced == 0 {
        return Err(Error::last_os_error());
    }

    Ok(())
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
    use std::fs::{File, FileTimes, OpenOptions};
    use std::os::windows::fs::{FileTimesExt, MetadataExt, OpenOptionsExt};
    use std::path::PathBuf;
    use std::process::Command;
    use std::time::{Duration, SystemTime};

    use tempfile::TempDir;

    use super::*;

    const FILE_ATTRIBUTE_HIDDEN: u32 = 2;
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

    fn icacls(path: &Path, args: &[&str]) -> String {
        let output = Command::new("icacls")
            .arg(path)
            .args(args)
            .output()
            .unwrap();
        assert!(output.status.success());

        String::from_utf8_lossy(&output.stdout).into_owned()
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
    fn empty_version_only_creates() {
        let (d, p) = file(b"disk\n");
        let result = save(&p, "mine\n", Eol::Lf, false, Some(""));
        assert!(matches!(result, Err(AppError::ChangedOnDisk { .. })));
        assert_eq!(fs::read(&p).unwrap(), b"disk\n");
        assert_eq!(names(&d), ["Not.md"]);

        fs::remove_file(&p).unwrap();
        save(&p, "mine\n", Eol::Lf, false, Some("")).unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"mine\n");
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
    fn save_keeps_the_creation_date() {
        let (d, p) = file(b"a\n");
        let old = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000_000);
        File::options()
            .write(true)
            .open(&p)
            .unwrap()
            .set_times(FileTimes::new().set_created(old).set_modified(old))
            .unwrap();

        save(&p, "b\n", Eol::Lf, false, None).unwrap();
        let metadata = fs::metadata(&p).unwrap();
        assert_eq!(metadata.created().unwrap(), old);
        assert!(metadata.modified().unwrap() > old);
        assert_eq!(fs::read(&p).unwrap(), b"b\n");
        assert_eq!(names(&d), ["Not.md"]);
    }

    #[test]
    fn save_keeps_the_attributes() {
        let (d, p) = file(b"a\n");
        fs::remove_file(&p).unwrap();
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .attributes(FILE_ATTRIBUTE_HIDDEN)
            .open(&p)
            .unwrap();
        let before = fs::metadata(&p).unwrap().file_attributes();
        assert_ne!(before & FILE_ATTRIBUTE_HIDDEN, 0);

        save(&p, "b\n", Eol::Lf, false, None).unwrap();
        assert_eq!(fs::metadata(&p).unwrap().file_attributes(), before);
        assert_eq!(fs::read(&p).unwrap(), b"b\n");
        assert_eq!(names(&d), ["Not.md"]);
    }

    #[test]
    fn save_keeps_other_streams() {
        let (d, p) = file(b"a\n");
        let stream = p.with_file_name("Not.md:etiket");
        fs::write(&stream, "mavi").unwrap();

        save(&p, "b\n", Eol::Lf, false, None).unwrap();
        assert_eq!(fs::read(&stream).unwrap(), b"mavi");
        assert_eq!(fs::read(&p).unwrap(), b"b\n");
        assert_eq!(names(&d), ["Not.md"]);
    }

    #[test]
    fn save_keeps_the_permissions() {
        let (d, p) = file(b"a\n");
        let inherited = icacls(&p, &[]);
        icacls(&p, &["/grant", "*S-1-1-0:(R)"]);
        let before = icacls(&p, &[]);
        assert_ne!(before, inherited);

        save(&p, "b\n", Eol::Lf, false, None).unwrap();
        assert_eq!(icacls(&p, &[]), before);
        assert_eq!(fs::read(&p).unwrap(), b"b\n");
        assert_eq!(names(&d), ["Not.md"]);
    }

    #[test]
    fn half_done_replace_gives_the_original_its_name_back() {
        let (d, p) = file(b"a\n");
        let backup = p.with_file_name(".tmp.bak");
        fs::rename(&p, &backup).unwrap();

        let failure = Error::from_raw_os_error(ERROR_UNABLE_TO_MOVE_REPLACEMENT_2);
        let error = put_back(&backup, &p, failure);
        assert_eq!(
            error.raw_os_error(),
            Some(ERROR_UNABLE_TO_MOVE_REPLACEMENT_2)
        );
        assert_eq!(fs::read(&p).unwrap(), b"a\n");
        assert_eq!(names(&d), ["Not.md"]);
    }

    #[test]
    fn original_that_cannot_get_its_name_back_is_kept_and_named() {
        let (d, p) = file(b"a\n");
        let backup = p.with_file_name(".tmp.bak");
        fs::rename(&p, &backup).unwrap();
        fs::create_dir_all(p.join("dolu")).unwrap();

        let failure = Error::from_raw_os_error(ERROR_UNABLE_TO_MOVE_REPLACEMENT_2);
        let error = put_back(&backup, &p, failure);
        assert_eq!(
            error.to_string(),
            format!(
                "{} Dosyanın önceki hali burada duruyor: {}",
                describe(&Error::from_raw_os_error(
                    ERROR_UNABLE_TO_MOVE_REPLACEMENT_2
                )),
                backup.display()
            )
        );
        assert_eq!(fs::read(&backup).unwrap(), b"a\n");
        assert_eq!(names(&d), [".tmp.bak", "Not.md"]);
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
