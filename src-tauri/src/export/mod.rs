use serde::{Deserialize, Serialize};

#[derive(Debug, Default, Deserialize, PartialEq, Serialize)]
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

#[derive(Debug, Default, Deserialize, PartialEq, Serialize)]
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

#[derive(Debug, Deserialize, PartialEq, Serialize)]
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
