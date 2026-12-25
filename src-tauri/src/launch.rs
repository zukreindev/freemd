use std::mem;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::access::Access;
use crate::error::AppError;
use crate::folder;

// the paths wait here until the page asks, a second start can come before it is ready
#[derive(Default)]
pub struct LaunchPaths(Mutex<Vec<String>>);

impl LaunchPaths {
    pub fn add(&self, args: &[String], cwd: &Path, access: &Mutex<Access>) -> Result<(), AppError> {
        let mut access = access.lock()?;
        let paths = paths_from_args(args, cwd);
        let allowed = paths.iter().filter_map(|path| access.allow_file(path).ok());

        self.0
            .lock()?
            .extend(allowed.map(|path| path.display().to_string()));

        Ok(())
    }

    pub fn take(&self) -> Result<Vec<String>, AppError> {
        Ok(mem::take(&mut *self.0.lock()?))
    }
}

pub fn paths_from_args(args: &[String], cwd: &Path) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .filter(|arg| !arg.starts_with("--"))
        .map(|arg| cwd.join(arg))
        .filter(|path| folder::is_markdown(path) && path.is_file())
        .collect()
}

#[cfg(test)]
mod tests {
    use std::fs;

    use tempfile::TempDir;

    use super::*;

    const EXE: &str = "C:\\Program Files\\FreeMD\\freemd.exe";

    fn tree() -> (TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir(root.join("Çalışma notları")).unwrap();
        for name in ["a.md", "b.markdown", "c.txt", "--d.md"] {
            fs::write(root.join(name), "a").unwrap();
        }
        fs::write(root.join("Çalışma notları\\Iğdır İçin Şöyle.MD"), "a").unwrap();

        (dir, root)
    }

    fn args(paths: &[&Path]) -> Vec<String> {
        let paths = paths.iter().map(|path| path.display().to_string());

        [EXE.to_owned()].into_iter().chain(paths).collect()
    }

    #[test]
    fn the_program_itself_is_not_a_document() {
        let (_d, root) = tree();
        let note = root.join("a.md").display().to_string();
        assert!(paths_from_args(&[], &root).is_empty());
        assert!(paths_from_args(std::slice::from_ref(&note), &root).is_empty());
        assert_eq!(
            paths_from_args(&[note.clone(), note], &root),
            [root.join("a.md")]
        );
    }

    #[test]
    fn only_existing_markdown_files_are_taken() {
        let (_d, root) = tree();
        fs::create_dir(root.join("klasor.md")).unwrap();
        let args = args(&[
            Path::new("--d.md"),
            Path::new("--flag"),
            Path::new(""),
            &root.join("yok.md"),
            &root.join("c.txt"),
            &root.join("klasor.md"),
            &root.join("bozuk\0ad.md"),
            &root.join("b.markdown"),
            &root.join("a.md"),
        ]);
        assert_eq!(
            paths_from_args(&args, &root),
            [root.join("b.markdown"), root.join("a.md")]
        );
    }

    #[test]
    fn relative_paths_start_at_the_working_folder() {
        let (_d, root) = tree();
        let folder = root.join("Çalışma notları");
        let args = args(&[Path::new("Iğdır İçin Şöyle.MD"), Path::new("..\\a.md")]);
        assert_eq!(
            paths_from_args(&args, &folder),
            [folder.join("Iğdır İçin Şöyle.MD"), folder.join("..\\a.md")]
        );
        assert!(paths_from_args(&args, &root).is_empty());
    }

    #[test]
    fn paths_are_allowed_before_they_are_handed_out() {
        let (_d, root) = tree();
        let access = Mutex::default();
        let launched = LaunchPaths::default();
        let folder = root.join("Çalışma notları");
        launched
            .add(&args(&[Path::new("..\\A.md")]), &folder, &access)
            .unwrap();
        launched
            .add(&args(&[&root.join("c.txt")]), &root, &access)
            .unwrap();

        let paths = launched.take().unwrap();
        assert_eq!(paths, [root.join("a.md").display().to_string()]);

        let access = access.lock().unwrap();
        assert!(access.check(Path::new(&paths[0])).is_ok());
        for blocked in ["b.markdown", "c.txt", "Çalışma notları"] {
            assert!(access.check(&root.join(blocked)).is_err());
        }
    }

    #[test]
    fn paths_wait_until_they_are_taken_and_are_taken_once() {
        let (_d, root) = tree();
        let access = Mutex::default();
        let launched = LaunchPaths::default();
        for name in ["a.md", "b.markdown"] {
            launched
                .add(&args(&[Path::new(name)]), &root, &access)
                .unwrap();
        }

        let expected = ["a.md", "b.markdown"].map(|name| root.join(name).display().to_string());
        assert_eq!(launched.take().unwrap(), expected);
        assert!(launched.take().unwrap().is_empty());
    }
}
