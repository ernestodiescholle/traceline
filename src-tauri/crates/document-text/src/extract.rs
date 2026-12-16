// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! One document file to searchable parts.

use crate::{DocumentKind, ExtractError, Part, office, sections, text};
use platform_documents::{self as platform, PlatformError};
use std::{io::Read, path::Path};

/// Largest plain text, HTML, RTF or e-mail file that is read.
pub const MAX_TEXT_FILE_BYTES: u64 = 256 * 1024 * 1024;
/// Most text kept per document; the rest is dropped and the file is marked.
pub const MAX_DOCUMENT_TEXT_BYTES: usize = 64 * 1024 * 1024;
/// A PDF page with fewer visible characters is treated as scanned.
const SCANNED_PAGE_CHARS: usize = 25;

#[derive(Debug, Clone, Copy)]
pub struct ExtractOptions {
    /// Recognize text on scanned pages and images.
    pub ocr: bool,
}

#[derive(Debug, Default)]
pub struct Extraction {
    pub parts: Vec<Part>,
    /// Page count for PDFs.
    pub pages: Option<u32>,
    pub ocr_pages: u32,
    /// Pages that needed recognition but could not be recognized.
    pub ocr_failures: u32,
    /// Recognition was needed but is not available on this system.
    pub ocr_unavailable: bool,
    pub truncated: bool,
}

fn read_bounded(path: &Path) -> Result<Vec<u8>, ExtractError> {
    let file = std::fs::File::open(path)?;
    if file.metadata()?.len() > MAX_TEXT_FILE_BYTES {
        return Err(ExtractError::TooLarge);
    }
    let mut bytes = Vec::new();
    file.take(MAX_TEXT_FILE_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_TEXT_FILE_BYTES {
        return Err(ExtractError::TooLarge);
    }
    Ok(bytes)
}

fn visible_chars(text: &str) -> usize {
    text.chars()
        .filter(|character| character.is_alphanumeric())
        .count()
}

/// Text layers per page: the operating system first, the portable parser as
/// fallback. The portable parser can panic on damaged files; that is contained.
fn pdf_texts(path: &Path) -> Option<Vec<String>> {
    if let Ok(Some(pages)) = platform::pdf_page_texts(path) {
        return Some(pages);
    }
    let owned = path.to_owned();
    std::panic::catch_unwind(move || pdf_extract::extract_text_by_pages(&owned))
        .ok()
        .and_then(Result::ok)
}

fn pdf(path: &Path, options: ExtractOptions) -> Result<Extraction, ExtractError> {
    let texts = pdf_texts(path);
    let page_count = match &texts {
        Some(pages) => u32::try_from(pages.len()).map_err(|_| ExtractError::TooLarge)?,
        None => platform::pdf_page_count(path).map_err(|_| ExtractError::Malformed)?,
    };
    let mut extraction = Extraction {
        pages: Some(page_count),
        ..Extraction::default()
    };
    let can_recognize = options.ocr && platform::capabilities().ocr;
    for page in 0..page_count {
        let mut page_text = texts
            .as_ref()
            .and_then(|pages| pages.get(page as usize))
            .cloned()
            .unwrap_or_default();
        let mut recognized = false;
        if visible_chars(&page_text) < SCANNED_PAGE_CHARS {
            if can_recognize {
                match platform::recognize_pdf_page(path, page) {
                    Ok(text) if !text.trim().is_empty() => {
                        page_text = text;
                        recognized = true;
                        extraction.ocr_pages += 1;
                    }
                    Ok(_) => {}
                    Err(PlatformError::NoRecognitionLanguage) => extraction.ocr_unavailable = true,
                    Err(_) => extraction.ocr_failures += 1,
                }
            } else if options.ocr {
                extraction.ocr_unavailable = true;
            }
        }
        if !page_text.trim().is_empty() {
            let mut part = Part::new(format!("Seite {}", page + 1), Some(page + 1), page_text);
            part.ocr = recognized;
            extraction.parts.push(part);
        }
    }
    Ok(extraction)
}

fn image(path: &Path, options: ExtractOptions) -> Result<Extraction, ExtractError> {
    let mut extraction = Extraction {
        pages: Some(1),
        ..Extraction::default()
    };
    if !options.ocr {
        return Ok(extraction);
    }
    match platform::recognize_image(path) {
        Ok(text) => {
            extraction.ocr_pages = 1;
            if !text.trim().is_empty() {
                let mut part = Part::new("Bild".to_owned(), Some(1), text);
                part.ocr = true;
                extraction.parts.push(part);
            }
        }
        Err(PlatformError::Unsupported | PlatformError::NoRecognitionLanguage) => {
            extraction.ocr_unavailable = true;
        }
        Err(PlatformError::Unreadable) => return Err(ExtractError::Malformed),
        Err(_) => extraction.ocr_failures = 1,
    }
    Ok(extraction)
}

fn from_parts(parts: Vec<Part>) -> Extraction {
    Extraction {
        parts,
        ..Extraction::default()
    }
}

/// A line longer than this marks machine-written JSON that is re-indented for
/// reading; hand-formatted files stay exactly as they are.
const MINIFIED_LINE_BYTES: usize = 400;

/// Plain text as shown in the viewer: minified JSON gets one value per line.
fn readable_text(path: &Path, text: String) -> String {
    let json = path.extension().is_some_and(|extension| {
        ["json", "geojson"]
            .iter()
            .any(|known| extension.eq_ignore_ascii_case(known))
    });
    if json && text.lines().any(|line| line.len() > MINIFIED_LINE_BYTES) {
        text::indent_json(&text)
    } else {
        text
    }
}

/// Mail formats share one kind; the extension selects the container.
fn email(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let extension = path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    match extension.as_str() {
        "msg" | "oft" => crate::mail::outlook(path),
        "mbox" | "mbx" => crate::mail::mailbox(path),
        "emlx" => crate::mail::apple_mail(path),
        _ => Ok(sections::line_parts(&text::email_to_text(&read_bounded(
            path,
        )?))),
    }
}

/// Keeps at most [`MAX_DOCUMENT_TEXT_BYTES`] of text.
fn bound(mut extraction: Extraction) -> Extraction {
    let mut total = 0_usize;
    let mut keep = extraction.parts.len();
    for (index, part) in extraction.parts.iter_mut().enumerate() {
        if total + part.text.len() > MAX_DOCUMENT_TEXT_BYTES {
            let mut cut = MAX_DOCUMENT_TEXT_BYTES.saturating_sub(total);
            while !part.text.is_char_boundary(cut) {
                cut -= 1;
            }
            part.text.truncate(cut);
            keep = if cut == 0 { index } else { index + 1 };
            extraction.truncated = true;
            break;
        }
        total += part.text.len();
    }
    extraction.parts.truncate(keep);
    extraction
}

/// Reads one document.
///
/// # Errors
/// Fails when the file cannot be read, is damaged, or exceeds a size limit.
pub fn extract(
    path: &Path,
    kind: DocumentKind,
    options: ExtractOptions,
) -> Result<Extraction, ExtractError> {
    let extraction = match kind {
        DocumentKind::Pdf => pdf(path, options)?,
        DocumentKind::Image => image(path, options)?,
        DocumentKind::Word => from_parts(office::word(path)?),
        DocumentKind::Spreadsheet => from_parts(office::spreadsheet(path)?),
        DocumentKind::Presentation => from_parts(office::presentation(path)?),
        DocumentKind::OpenDocumentText => from_parts(office::open_document_text(path)?),
        DocumentKind::OpenDocumentSpreadsheet => {
            from_parts(office::open_document_spreadsheet(path)?)
        }
        DocumentKind::OpenDocumentPresentation => {
            from_parts(office::open_document_presentation(path)?)
        }
        DocumentKind::Text => from_parts(sections::line_parts(&readable_text(
            path,
            text::decode(&read_bounded(path)?),
        ))),
        DocumentKind::LegacyOffice => from_parts(sections::line_parts(
            &crate::legacy::salvage_text(&read_bounded(path)?),
        )),
        DocumentKind::Ebook => from_parts(office::ebook(path)?),
        DocumentKind::Html => from_parts(sections::line_parts(&text::html_to_text(&text::decode(
            &read_bounded(path)?,
        )))),
        DocumentKind::Rtf => from_parts(sections::line_parts(&text::rtf_to_text(&read_bounded(
            path,
        )?))),
        DocumentKind::Email => from_parts(email(path)?),
    };
    Ok(bound(extraction))
}
