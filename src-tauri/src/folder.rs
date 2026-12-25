use std::fs;
use std::path::Path;

use icu_collator::Collator;
use icu_collator::options::CollatorOptions;
use icu_locale_core::locale;
use serde::Serialize;

use crate::error::AppError;
use crate::files;

pub const EXTENSIONS: [&str; 2] = ["md", "markdown"];

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

pub fn list(folder: &Path) -> Result<Vec<Entry>, AppError> {
    let mut entries = Vec::new();
    for item in fs::read_dir(folder).map_err(AppError::at(folder))? {
        let path = item.map_err(AppError::at(folder))?.path();
        entries.extend(entry(&path));
    }

    // kn puts 2.md before 10.md
    let collator = Collator::try_new(locale!("tr-u-kn").into(), CollatorOptions::default())
        .map_err(AppError::other)?;
    entries.sort_by(|a, b| {
        let folders_first = b.is_dir.cmp(&a.is_dir);
        folders_first.then_with(|| collator.compare(&a.name, &b.name))
    });

    Ok(entries)
}

fn entry(path: &Path) -> Option<Entry> {
    let name = files::name_of(path);
    let is_dir = fs::metadata(path).ok()?.is_dir();
    let hidden = name.starts_with('.') || name == "node_modules";

    (!hidden && (is_dir || is_markdown(path))).then(|| Entry {
        name,
        path: path.display().to_string(),
        is_dir,
    })
}

pub fn is_markdown(path: &Path) -> bool {
    path.extension()
        .is_some_and(|found| EXTENSIONS.iter().any(|e| found.eq_ignore_ascii_case(e)))
}

#[cfg(test)]
mod tests {
    use std::process::Command;

    use tempfile::TempDir;

    use super::*;

    fn folder(folders: &[&str], files: &[&str]) -> TempDir {
        let dir = tempfile::tempdir().unwrap();
        for name in folders {
            fs::create_dir(dir.path().join(name)).unwrap();
        }
        for name in files {
            fs::write(dir.path().join(name), "a").unwrap();
        }

        dir
    }

    fn names(dir: &TempDir) -> Vec<String> {
        let entries = list(dir.path()).unwrap();

        entries.into_iter().map(|entry| entry.name).collect()
    }

    fn junction(link: &Path, target: &Path) {
        let output = Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .args([link, target])
            .output()
            .unwrap();
        assert!(output.status.success());
    }

    #[test]
    fn names_are_in_turkish_order() {
        let sorted = ["Çay.md", "Dağ.md", "Iğdır.md", "İnce.md", "Şu.md", "Zil.md"];
        let mut shuffled = sorted;
        shuffled.reverse();
        assert_eq!(names(&folder(&[], &shuffled)), sorted);
    }

    #[test]
    fn letter_case_does_not_split_the_order() {
        let sorted = ["cam.md", "Çay.md", "ılık.md", "Irmak.md", "iz.md", "Zil.md"];
        assert_eq!(names(&folder(&[], &sorted)), sorted);
    }

    #[test]
    fn numbers_are_in_natural_order() {
        let sorted = ["2.md", "10.md", "Bölüm 1.md", "Bölüm 9.md", "Bölüm 10.md"];
        assert_eq!(names(&folder(&[], &sorted)), sorted);
    }

    #[test]
    fn folders_come_first() {
        let dir = folder(&["zeytin", "Arşiv", "eski.md"], &["b.md", "a.markdown"]);
        assert_eq!(
            names(&dir),
            ["Arşiv", "eski.md", "zeytin", "a.markdown", "b.md"]
        );

        let entries = list(dir.path()).unwrap();
        let folders = entries.iter().map(|entry| entry.is_dir);
        assert!(folders.eq([true, true, true, false, false]));
        assert_eq!(
            Path::new(&entries[3].path),
            dir.path().join("a.markdown").as_path()
        );
    }

    #[test]
    fn only_markdown_files_and_visible_folders_are_listed() {
        let dir = folder(
            &[".git", "node_modules", "alt"],
            &["a.txt", "md", ".gizli.md", "B.MD", "c.Markdown", "d.md.bak"],
        );
        fs::write(dir.path().join("alt/ic.md"), "a").unwrap();
        assert_eq!(names(&dir), ["alt", "B.MD", "c.Markdown"]);
    }

    #[test]
    fn links_are_listed_as_their_target() {
        let dir = folder(&["dis", "silinen"], &[]);
        junction(&dir.path().join("bag"), &dir.path().join("dis"));
        junction(&dir.path().join("kopuk"), &dir.path().join("silinen"));
        fs::remove_dir(dir.path().join("silinen")).unwrap();

        assert_eq!(names(&dir), ["bag", "dis"]);
        assert!(list(dir.path()).unwrap()[0].is_dir);
    }

    #[test]
    fn missing_folder_is_an_error() {
        let dir = folder(&[], &[]);
        let result = list(&dir.path().join("yok"));
        assert!(matches!(result, Err(AppError::NotFound { .. })));
    }
}
