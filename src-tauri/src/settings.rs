use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::access::Access;
use crate::error::AppError;
use crate::export::{HtmlOptions, PdfOptions};
use crate::files::{self, Eol};

const FILE: &str = "settings.json";

#[derive(Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Tab {
    #[default]
    Files,
    Outline,
}

#[derive(Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct WindowBox {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub theme: Theme,
    pub last_folder: Option<String>,
    pub last_file: Option<String>,
    pub sidebar_open: bool,
    pub sidebar_tab: Tab,
    pub window: Option<WindowBox>,
    pub export_pdf: PdfOptions,
    pub export_html: HtmlOptions,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: Theme::default(),
            last_folder: None,
            last_file: None,
            sidebar_open: true,
            sidebar_tab: Tab::default(),
            window: None,
            export_pdf: PdfOptions::default(),
            export_html: HtmlOptions::default(),
        }
    }
}

impl Settings {
    pub fn checked(self, access: &Access) -> Result<Self, AppError> {
        Ok(Self {
            last_folder: access.check_stored(self.last_folder)?,
            last_file: access.check_stored(self.last_file)?,
            ..self
        })
    }
}

pub fn load(dir: &Path) -> Settings {
    fs::read(dir.join(FILE))
        .ok()
        .and_then(|json| serde_json::from_slice(&json).ok())
        .unwrap_or_default()
}

pub fn store(dir: &Path, settings: &Settings) -> Result<(), AppError> {
    let json = serde_json::to_string_pretty(settings).map_err(AppError::other)?;
    fs::create_dir_all(dir).map_err(AppError::at(dir))?;
    files::save(&dir.join(FILE), &json, Eol::Lf, false, None)?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use tempfile::TempDir;

    use super::*;

    fn stored(raw: &str) -> TempDir {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(FILE), raw).unwrap();

        dir
    }

    fn defaults() -> Value {
        json!({
            "theme": "system",
            "lastFolder": null,
            "lastFile": null,
            "sidebarOpen": true,
            "sidebarTab": "files",
            "window": null,
            "exportPdf": {
                "paper": "a4",
                "landscape": false,
                "margins": { "top": 20, "right": 20, "bottom": 20, "left": 20 },
                "fontPt": 11,
                "pageNumbers": true,
            },
            "exportHtml": {
                "margins": { "top": 48, "right": 48, "bottom": 48, "left": 48 },
                "textWidth": "medium",
                "fontPx": 17,
            },
        })
    }

    #[test]
    fn unreadable_settings_give_the_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let settings = load(&dir.path().join("yok"));
        assert_eq!(serde_json::to_value(settings).unwrap(), defaults());

        for raw in ["", "{\"theme\":", "[]", "{\"theme\":\"mor\"}", "\0"] {
            assert_eq!(load(stored(raw).path()), Settings::default());
        }
    }

    #[test]
    fn settings_come_back_as_stored() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("yeni\\ayar");
        let settings: Settings = serde_json::from_value(json!({
            "theme": "dark",
            "lastFolder": "C:\\Notlar",
            "lastFile": "C:\\Notlar\\Ekşi maya İĞÜ.md",
            "sidebarOpen": false,
            "sidebarTab": "outline",
            "window": { "x": -8, "y": 4, "width": 900, "height": 700, "maximized": true },
            "exportPdf": {
                "paper": "letter",
                "landscape": true,
                "margins": { "top": 1, "right": 2, "bottom": 3, "left": 4 },
                "fontPt": 9,
                "pageNumbers": false,
            },
            "exportHtml": {
                "margins": { "top": 5, "right": 6, "bottom": 7, "left": 8 },
                "textWidth": "narrow",
                "fontPx": 20,
            },
        }))
        .unwrap();

        store(&folder, &Settings::default()).unwrap();
        store(&folder, &settings).unwrap();
        assert_eq!(load(&folder), settings);
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
    }

    #[test]
    fn missing_and_unknown_fields_keep_the_rest() {
        let dir = stored(
            r#"{
                "theme": "light",
                "yeni": 1,
                "window": { "width": 900 },
                "exportPdf": { "landscape": true, "margins": { "left": 40 }, "yeni": {} },
                "exportHtml": { "textWidth": "full" }
            }"#,
        );

        let mut expected = defaults();
        expected["theme"] = json!("light");
        expected["window"] =
            json!({ "x": 0, "y": 0, "width": 900, "height": 0, "maximized": false });
        expected["exportPdf"]["landscape"] = json!(true);
        expected["exportPdf"]["margins"] = json!({ "top": 0, "right": 0, "bottom": 0, "left": 40 });
        expected["exportHtml"]["textWidth"] = json!("full");
        assert_eq!(serde_json::to_value(load(dir.path())).unwrap(), expected);
    }

    #[test]
    fn only_allowed_paths_can_be_stored() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir(root.join("Klasor")).unwrap();
        fs::write(root.join("Klasor/Not.md"), "a").unwrap();
        fs::write(root.join("gizli.md"), "b").unwrap();
        let mut access = Access::default();
        access.allow_folder(&root.join("Klasor")).unwrap();

        let settings = |folder: Option<&str>, file: Option<&str>| Settings {
            last_folder: folder.map(|name| root.join(name).display().to_string()),
            last_file: file.map(|name| root.join(name).display().to_string()),
            ..Settings::default()
        };
        assert_eq!(
            settings(None, None).checked(&access).unwrap(),
            Settings::default()
        );
        assert_eq!(
            settings(Some("klasor\\..\\KLASOR"), Some("klasor\\not.md"))
                .checked(&access)
                .unwrap(),
            settings(Some("Klasor"), Some("Klasor\\Not.md"))
        );

        for (folder, file) in [
            (Some(""), None),
            (Some("C:\\"), Some("Klasor\\Not.md")),
            (Some("Klasor"), Some("gizli.md")),
            (Some("Klasor"), Some("Klasor\\..\\gizli.md")),
        ] {
            assert!(matches!(
                settings(folder, file).checked(&access),
                Err(AppError::NotAllowed { .. })
            ));
        }
    }
}
