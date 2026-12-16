// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
use crate::{Capabilities, PlatformError};
use std::path::Path;

pub const CAPABILITIES: Capabilities = Capabilities {
    pdf_text: false,
    ocr: false,
    render: false,
};

pub fn pdf_page_count(_path: &Path) -> Result<u32, PlatformError> {
    Err(PlatformError::Unsupported)
}

#[expect(clippy::unnecessary_wraps, reason = "shared backend signature")]
pub fn pdf_page_texts(_path: &Path) -> Result<Option<Vec<String>>, PlatformError> {
    Ok(None)
}

pub fn recognize_pdf_page(_path: &Path, _page: u32) -> Result<String, PlatformError> {
    Err(PlatformError::Unsupported)
}

pub fn recognize_image(_path: &Path) -> Result<String, PlatformError> {
    Err(PlatformError::Unsupported)
}

pub fn render_pdf_page_jpeg(
    _path: &Path,
    _page: u32,
    _max_pixels: u32,
) -> Result<Vec<u8>, PlatformError> {
    Err(PlatformError::Unsupported)
}

pub fn render_image_jpeg(_path: &Path, _max_pixels: u32) -> Result<Vec<u8>, PlatformError> {
    Err(PlatformError::Unsupported)
}
