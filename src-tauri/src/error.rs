use std::fmt::Display;
use std::io::{Error, ErrorKind};
use std::path::Path;
use std::sync::PoisonError;

use serde::Serialize;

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
                message: format!("{path}: {error}"),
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
