use std::fmt::Display;
use std::io::{Error, ErrorKind};
use std::path::Path;
use std::sync::PoisonError;

use serde::Serialize;
use windows_core::HRESULT;

const ERROR_SHARING_VIOLATION: i32 = 32;
const ERROR_LOCK_VIOLATION: i32 = 33;

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AppError {
    NotFound { path: String },
    Denied { path: String },
    NotUtf8 { path: String },
    ChangedOnDisk { path: String },
    NotAllowed { path: String },
    Other { message: String },
}

impl AppError {
    pub fn at(path: &Path) -> impl FnOnce(Error) -> Self {
        let path = path.display().to_string();

        |error| match (error.kind(), error.raw_os_error()) {
            (ErrorKind::NotFound, _) => Self::NotFound { path },
            (ErrorKind::PermissionDenied, _)
            | (_, Some(ERROR_SHARING_VIOLATION | ERROR_LOCK_VIOLATION)) => Self::Denied { path },
            _ => Self::Other {
                message: format!("{path}: {}", describe(&error)),
            },
        }
    }

    pub fn other(error: impl Display) -> Self {
        Self::Other {
            message: error.to_string(),
        }
    }
}

impl<T> From<PoisonError<T>> for AppError {
    fn from(error: PoisonError<T>) -> Self {
        Self::other(error)
    }
}

impl From<tauri_plugin_opener::Error> for AppError {
    fn from(error: tauri_plugin_opener::Error) -> Self {
        Self::other(error)
    }
}

// std asks for the language of the system instead of the user, and adds English of its own
pub fn describe(error: &Error) -> String {
    match error.raw_os_error() {
        Some(code) => format!("{} ({code})", HRESULT::from_win32(code as u32).message()),
        None => error.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ERROR_DISK_FULL: i32 = 112;

    #[test]
    fn unknown_errors_carry_the_message_of_windows() {
        let error =
            AppError::at(Path::new("C:\\Not.md"))(Error::from_raw_os_error(ERROR_DISK_FULL));
        let AppError::Other { message } = error else {
            panic!("{error:?}");
        };
        let text = HRESULT::from_win32(112).message();
        assert!(!text.is_empty());
        assert_eq!(message, format!("C:\\Not.md: {text} (112)"));
    }

    #[test]
    fn errors_without_a_code_keep_their_text() {
        assert_eq!(describe(&Error::other("Metin.")), "Metin.");
    }
}
