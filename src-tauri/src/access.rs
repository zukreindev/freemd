use std::collections::HashSet;
use std::io::ErrorKind;
use std::path::{self, Path, PathBuf};
use std::sync::Mutex;

use tauri::Url;

use crate::error::AppError;

const LINK_SCHEMES: [&str; 3] = ["http", "https", "mailto"];

#[derive(Default)]
struct Allowed {
    files: HashSet<PathBuf>,
    folders: HashSet<PathBuf>,
}

impl Allowed {
    fn covers(&self, path: &Path) -> bool {
        self.files.contains(path) || self.folders.iter().any(|folder| path.starts_with(folder))
    }
}

// paths are resolved before the lock, a drive that does not answer must not hold up the others.
// nothing is ever taken out of the sets, so that leaves no gap between resolving and checking
#[derive(Default)]
pub struct Access(Mutex<Allowed>);

impl Access {
    pub fn allow_file(&self, p: &Path) -> Result<PathBuf, AppError> {
        let path = resolve(p)?;
        self.0.lock()?.files.insert(path.clone());

        Ok(path)
    }

    pub fn allow_folder(&self, p: &Path) -> Result<PathBuf, AppError> {
        let path = dunce::canonicalize(p).map_err(AppError::at(p))?;
        self.0.lock()?.folders.insert(path.clone());

        Ok(path)
    }

    pub fn check(&self, p: &Path) -> Result<PathBuf, AppError> {
        let path = resolve(p).ok();
        let allowed = self.0.lock()?;

        path.filter(|path| allowed.covers(path))
            .ok_or_else(|| not_allowed(p.display().to_string()))
    }

    // stored paths are allowed at the next start, so a refused one must not reach the disk
    pub fn check_stored(&self, path: Option<String>) -> Option<String> {
        let path = self.check(Path::new(&path?)).ok()?;

        Some(path.display().to_string())
    }
}

pub fn check_link(url: &str) -> Result<Url, AppError> {
    Url::parse(url)
        .ok()
        .filter(|link| LINK_SCHEMES.contains(&link.scheme()))
        .ok_or_else(|| not_allowed(url.to_owned()))
}

fn not_allowed(path: String) -> AppError {
    AppError::NotAllowed { path }
}

fn resolve(path: &Path) -> Result<PathBuf, AppError> {
    match dunce::canonicalize(path) {
        Err(error) if error.kind() == ErrorKind::NotFound => resolve_missing(path),
        resolved => resolved.map_err(AppError::at(path)),
    }
}

fn resolve_missing(path: &Path) -> Result<PathBuf, AppError> {
    let folder = path.parent().and_then(|p| dunce::canonicalize(p).ok());

    match (folder, path.file_name()) {
        (Some(folder), Some(name)) => Ok(folder.join(name)),
        // nothing can be read or written without the folder, so the plain path is safe
        _ => path::absolute(path).map_err(AppError::at(path)),
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::process::Command;
    use std::thread;
    use std::time::Duration;

    use tempfile::TempDir;

    use super::*;

    fn tree() -> (TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir(root.join("klasor")).unwrap();
        fs::write(root.join("klasor/Not.md"), "a").unwrap();
        fs::write(root.join("gizli.md"), "b").unwrap();

        (dir, root)
    }

    fn assert_blocked(access: &Access, path: PathBuf) {
        assert!(matches!(
            access.check(&path),
            Err(AppError::NotAllowed { .. })
        ));
    }

    #[test]
    fn access_blocks_outside_paths() {
        let (_d, root) = tree();
        let access = Access::default();
        assert_blocked(&access, root.join("klasor\\Not.md"));

        access.allow_folder(&root.join("klasor")).unwrap();
        assert!(access.check(&root.join("klasor\\Not.md")).is_ok());

        for outside in [
            "gizli.md",
            "klasor\\..\\gizli.md",
            "klasor\\yok\\..\\..\\gizli.md",
            "yeni.md",
            "klasor\\..\\yeni.md",
            "klasor\\yok\\..\\..\\yok\\yeni.md",
            "klasor2\\Not.md",
            "",
        ] {
            assert_blocked(&access, root.join(outside));
        }
        assert_blocked(&access, PathBuf::from("Not.md"));
        assert_blocked(&access, PathBuf::from("bozuk\0ad.md"));
    }

    #[test]
    fn access_blocks_links_that_lead_outside() {
        let (_d, root) = tree();
        fs::create_dir(root.join("dis")).unwrap();
        fs::write(root.join("dis/a.md"), "c").unwrap();
        let output = Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(root.join("klasor\\bag"))
            .arg(root.join("dis"))
            .output()
            .unwrap();
        assert!(output.status.success());

        let access = Access::default();
        access.allow_folder(&root.join("klasor")).unwrap();
        assert_blocked(&access, root.join("klasor\\bag\\a.md"));
        assert_blocked(&access, root.join("klasor\\bag\\yeni.md"));
    }

    #[test]
    fn access_allows_new_file_in_allowed_folder() {
        let (_d, root) = tree();
        let access = Access::default();
        let folder = access.allow_folder(&root.join("KLASOR")).unwrap();
        assert_eq!(folder, root.join("klasor"));
        assert_eq!(
            access.check(&root.join("klasor\\yeni.md")).unwrap(),
            folder.join("yeni.md")
        );
    }

    #[test]
    fn allowed_file_does_not_open_its_folder() {
        let (_d, root) = tree();
        let access = Access::default();
        let path = access.allow_file(&root.join("klasor\\NOT.md")).unwrap();
        assert_eq!(path, root.join("klasor\\Not.md"));
        assert_eq!(access.check(&root.join("klasor\\not.md")).unwrap(), path);
        assert_blocked(&access, root.join("klasor\\yeni.md"));
    }

    #[test]
    fn save_path_may_not_exist_yet() {
        let (_d, root) = tree();
        let access = Access::default();
        let path = access
            .allow_file(&root.join("klasor\\..\\KLASOR\\Yeni.md"))
            .unwrap();
        assert_eq!(path, root.join("klasor\\Yeni.md"));
        assert_eq!(access.check(&path).unwrap(), path);

        fs::write(&path, "a").unwrap();
        assert_eq!(access.check(&path).unwrap(), path);
    }

    #[test]
    fn allowed_file_stays_allowed_when_its_folder_is_deleted() {
        let (_d, root) = tree();
        let access = Access::default();
        let path = access.allow_file(&root.join("klasor\\Not.md")).unwrap();
        fs::remove_dir_all(root.join("klasor")).unwrap();
        assert_eq!(access.check(&path).unwrap(), path);
    }

    #[test]
    fn paths_are_resolved_before_the_lock() {
        let (_d, root) = tree();
        let access = Access::default();
        let path = access.allow_file(&root.join("klasor\\Not.md")).unwrap();

        let lock = access.0.lock().unwrap();
        let checked = thread::scope(|scope| {
            let check = scope.spawn(|| access.check(&root.join("klasor\\NOT.md")));
            thread::sleep(Duration::from_millis(500));
            // from now on the path no longer leads to the real name of the file
            fs::rename(root.join("klasor"), root.join("eski")).unwrap();
            drop(lock);

            check.join().unwrap()
        });
        assert_eq!(checked.unwrap(), path);
    }

    #[test]
    fn only_web_and_mail_links_open() {
        for url in [
            "http://a.com",
            "https://a.com/ç?x=1#b",
            "HTTPS://a.com",
            "mailto:a@b.com",
        ] {
            assert!(check_link(url).is_ok());
        }
        for url in [
            "javascript:alert(1)",
            "file:///C:/Windows/System32/calc.exe",
            "C:\\Windows\\System32\\calc.exe",
            "\\\\sunucu\\pay\\a.exe",
            "ms-settings:about",
            "not.md",
            "",
        ] {
            assert!(matches!(check_link(url), Err(AppError::NotAllowed { .. })));
        }
    }
}
