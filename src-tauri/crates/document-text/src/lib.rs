// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Text from one document file, for the cards of a documentation case.
//!
//! Adapted from earlier work by the same author. This crate handles only the
//! extraction of a single file, without the search index and catalog. Scanned
//! PDF pages and images are recognized with the operating system's OCR
//! (Vision on macOS, Windows.Media.Ocr on Windows).

pub mod extract;
pub mod formats;
pub mod legacy;
pub mod mail;
mod office;
mod sections;
mod text;

pub use formats::DocumentKind;
pub use office::sheet;
pub use platform_documents::Capabilities;

/// A readable piece of a document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Part {
    /// Where the part is in the document, such as `Seite 3` or `Folie 2`.
    pub label: String,
    /// 1-based page for PDFs and images.
    pub page: Option<u32>,
    pub text: String,
    /// The text was recognized from an image.
    pub ocr: bool,
}

impl Part {
    #[must_use]
    pub const fn new(label: String, page: Option<u32>, text: String) -> Self {
        Self {
            label,
            page,
            text,
            ocr: false,
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ExtractError {
    #[error("file cannot be read")]
    Io(#[from] std::io::Error),
    #[error("file is damaged or not in the expected format")]
    Malformed,
    #[error("file exceeds a size limit")]
    TooLarge,
}

impl ExtractError {
    /// Stable code shown by the user interface.
    #[must_use]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Io(_) => "unreadable",
            Self::Malformed => "damaged",
            Self::TooLarge => "too_large",
        }
    }
}
