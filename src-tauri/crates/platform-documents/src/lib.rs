// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Operating-system services for the document search: PDF text layers, page
//! rendering and text recognition (OCR) for scanned pages and images.
//!
//! macOS uses `PDFKit` and Vision, Windows uses `Windows.Data.Pdf` and
//! `Windows.Media.Ocr`. Both ship with the operating system, so no OCR engine or
//! language model is bundled. Other platforms report [`PlatformError::Unsupported`].

use std::path::Path;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
use macos as backend;

#[cfg(windows)]
mod windows_os;
#[cfg(windows)]
use windows_os as backend;

#[cfg(not(any(target_os = "macos", windows)))]
mod unsupported;
#[cfg(not(any(target_os = "macos", windows)))]
use unsupported as backend;

/// Longest side of a rendered page or image, in pixels.
pub const MAX_RENDER_PIXELS: u32 = 4_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlatformError {
    /// This operating system offers no such service to `TraceLine`.
    Unsupported,
    /// The file could not be opened as a PDF or image.
    Unreadable,
    /// The page number is outside the document.
    PageOutOfRange,
    /// No text recognition language is installed (Windows).
    NoRecognitionLanguage,
    /// The operating system service failed.
    Failed(&'static str),
}

impl std::fmt::Display for PlatformError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unsupported => formatter.write_str("not supported on this operating system"),
            Self::Unreadable => formatter.write_str("file is not a readable PDF or image"),
            Self::PageOutOfRange => formatter.write_str("page is outside the document"),
            Self::NoRecognitionLanguage => {
                formatter.write_str("no text recognition language is installed")
            }
            Self::Failed(step) => write!(formatter, "operating system service failed: {step}"),
        }
    }
}

impl std::error::Error for PlatformError {}

/// What the platform can do, for the user interface.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Capabilities {
    pub pdf_text: bool,
    pub ocr: bool,
    pub render: bool,
}

#[must_use]
pub const fn capabilities() -> Capabilities {
    backend::CAPABILITIES
}

/// Number of pages of a PDF.
///
/// # Errors
/// Fails when the file is no readable PDF or the platform has no PDF service.
pub fn pdf_page_count(path: &Path) -> Result<u32, PlatformError> {
    backend::pdf_page_count(path)
}

/// Text layer of every page, in page order. `Ok(None)` means this platform has
/// no text extraction of its own; the caller then uses a portable parser.
///
/// # Errors
/// Fails when the file is no readable PDF.
pub fn pdf_page_texts(path: &Path) -> Result<Option<Vec<String>>, PlatformError> {
    backend::pdf_page_texts(path)
}

/// Recognizes the text of one rendered PDF page (`page` counts from 0).
///
/// # Errors
/// Fails when the page cannot be rendered or recognized.
pub fn recognize_pdf_page(path: &Path, page: u32) -> Result<String, PlatformError> {
    backend::recognize_pdf_page(path, page)
}

/// Recognizes the text of an image file.
///
/// # Errors
/// Fails when the image cannot be decoded or recognized.
pub fn recognize_image(path: &Path) -> Result<String, PlatformError> {
    backend::recognize_image(path)
}

/// Renders one PDF page (`page` counts from 0) as JPEG whose longer side is at
/// most `max_pixels`.
///
/// # Errors
/// Fails when the page cannot be rendered.
pub fn render_pdf_page_jpeg(
    path: &Path,
    page: u32,
    max_pixels: u32,
) -> Result<Vec<u8>, PlatformError> {
    backend::render_pdf_page_jpeg(path, page, max_pixels.clamp(64, MAX_RENDER_PIXELS))
}

/// Converts an image file to JPEG whose longer side is at most `max_pixels`.
///
/// # Errors
/// Fails when the image cannot be decoded.
pub fn render_image_jpeg(path: &Path, max_pixels: u32) -> Result<Vec<u8>, PlatformError> {
    backend::render_image_jpeg(path, max_pixels.clamp(64, MAX_RENDER_PIXELS))
}

/// Scale factor that fits `width × height` into `max_pixels` on the longer side,
/// enlarging small pages up to twice their size for legible recognition.
#[must_use]
#[cfg_attr(not(any(target_os = "macos", windows)), allow(dead_code))]
pub(crate) fn fit_scale(width: f64, height: f64, max_pixels: u32) -> f64 {
    let longest = width.max(height);
    if longest <= 0.0 || !longest.is_finite() {
        return 1.0;
    }
    (f64::from(max_pixels) / longest).min(2.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scale_fits_the_longer_side_and_never_enlarges_more_than_twice() {
        assert!((fit_scale(595.0, 842.0, 2_000) - 2.0).abs() < f64::EPSILON);
        assert!((fit_scale(4_000.0, 1_000.0, 2_000) - 0.5).abs() < f64::EPSILON);
        assert!((fit_scale(0.0, 0.0, 2_000) - 1.0).abs() < f64::EPSILON);
    }

    #[test]
    fn missing_files_are_reported_without_panicking() {
        let directory = tempfile::tempdir().unwrap();
        let missing = directory.path().join("missing.pdf");
        assert!(pdf_page_count(&missing).is_err());
        assert!(recognize_image(&directory.path().join("missing.png")).is_err());
    }
}
