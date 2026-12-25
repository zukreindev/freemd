mod html;
mod pdf;

use std::panic::{self, UnwindSafe};

use serde::{Deserialize, Serialize};

use crate::error::AppError;

pub use pdf::write_pdf;

const HTML_PREVIEW: (u16, u16) = (1100, 760);

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Margins {
    pub top: u16,
    pub right: u16,
    pub bottom: u16,
    pub left: u16,
}

impl Margins {
    fn even(size: u16) -> Self {
        Self {
            top: size,
            right: size,
            bottom: size,
            left: size,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Paper {
    #[default]
    A4,
    A5,
    Letter,
}

#[derive(Debug, Default, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TextWidth {
    Narrow,
    #[default]
    Medium,
    Full,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct PdfOptions {
    pub paper: Paper,
    pub landscape: bool,
    pub margins: Margins,
    pub font_pt: u8,
    pub page_numbers: bool,
}

impl Default for PdfOptions {
    fn default() -> Self {
        Self {
            paper: Paper::default(),
            landscape: false,
            margins: Margins::even(20),
            font_pt: 11,
            page_numbers: true,
        }
    }
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(default, rename_all = "camelCase")]
pub struct HtmlOptions {
    pub margins: Margins,
    pub text_width: TextWidth,
    pub font_px: u8,
}

impl Default for HtmlOptions {
    fn default() -> Self {
        Self {
            margins: Margins::even(48),
            text_width: TextWidth::default(),
            font_px: 17,
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "format", rename_all = "camelCase")]
pub enum ExportOptions {
    Pdf(PdfOptions),
    Html(HtmlOptions),
}

pub fn render(text: &str, title: &str, options: &ExportOptions) -> Result<String, AppError> {
    caught(|| html::render(text, title, options))
}

// a command that panics never answers, and the page would wait for it without an end
fn caught(render: impl FnOnce() -> String + UnwindSafe) -> Result<String, AppError> {
    panic::catch_unwind(render).map_err(|_| AppError::other("Metin dönüştürülemedi."))
}

pub fn paper_mm(p: Paper, landscape: bool) -> (u16, u16) {
    let (width, height) = match p {
        Paper::A4 => (210, 297),
        Paper::A5 => (148, 210),
        Paper::Letter => (216, 279),
    };

    if landscape {
        (height, width)
    } else {
        (width, height)
    }
}

pub fn clamp(m: Margins, options: &ExportOptions) -> Margins {
    let (width, height) = match options {
        ExportOptions::Pdf(pdf) => paper_mm(pdf.paper, pdf.landscape),
        ExportOptions::Html(_) => HTML_PREVIEW,
    };
    let [side, end] = [width, height].map(|size| size * 2 / 5);

    Margins {
        top: m.top.min(end),
        right: m.right.min(side),
        bottom: m.bottom.min(end),
        left: m.left.min(side),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_panic_while_rendering_is_an_error() {
        let result = caught(|| panic!("a"));
        assert!(matches!(result, Err(AppError::Other { .. })));
        assert_eq!(caught(|| "a".to_owned()).unwrap(), "a");
    }
}
