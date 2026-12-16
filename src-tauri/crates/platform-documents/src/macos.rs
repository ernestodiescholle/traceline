// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! `PDFKit` and Vision. Every call runs in its own autorelease pool, so long scans
//! over hundreds of files do not accumulate Objective-C temporaries.
#![allow(
    unsafe_code,
    reason = "PDFKit, AppKit and Vision are only reachable through objc2 calls"
)]

use crate::{Capabilities, PlatformError, fit_scale};
use objc2::{AnyThread, rc::Retained, rc::autoreleasepool};
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
use objc2_foundation::{NSArray, NSData, NSDictionary, NSSize, NSString, NSURL};
use objc2_pdf_kit::{PDFDisplayBox, PDFDocument, PDFPage};
use objc2_vision::{
    VNImageRequestHandler, VNRecognizeTextRequest, VNRequest, VNRequestTextRecognitionLevel,
};
use std::path::Path;

pub const CAPABILITIES: Capabilities = Capabilities {
    pdf_text: true,
    ocr: true,
    render: true,
};

/// Pixels on the longer side used for recognition: about 240 dpi on A4.
const OCR_PIXELS: u32 = 2_800;

fn file_url(path: &Path) -> Result<Retained<NSURL>, PlatformError> {
    let text = path.to_str().ok_or(PlatformError::Unreadable)?;
    Ok(NSURL::fileURLWithPath(&NSString::from_str(text)))
}

fn open_pdf(path: &Path) -> Result<Retained<PDFDocument>, PlatformError> {
    if !path.is_file() {
        return Err(PlatformError::Unreadable);
    }
    let url = file_url(path)?;
    unsafe { PDFDocument::initWithURL(PDFDocument::alloc(), &url) }.ok_or(PlatformError::Unreadable)
}

fn page_at(document: &PDFDocument, page: u32) -> Result<Retained<PDFPage>, PlatformError> {
    let count = unsafe { document.pageCount() };
    let index = usize::try_from(page).map_err(|_| PlatformError::PageOutOfRange)?;
    if index >= count {
        return Err(PlatformError::PageOutOfRange);
    }
    unsafe { document.pageAtIndex(index) }.ok_or(PlatformError::PageOutOfRange)
}

pub fn pdf_page_count(path: &Path) -> Result<u32, PlatformError> {
    autoreleasepool(|_| {
        let document = open_pdf(path)?;
        u32::try_from(unsafe { document.pageCount() }).map_err(|_| PlatformError::Unreadable)
    })
}

pub fn pdf_page_texts(path: &Path) -> Result<Option<Vec<String>>, PlatformError> {
    autoreleasepool(|_| {
        let document = open_pdf(path)?;
        let count = unsafe { document.pageCount() };
        let mut pages = Vec::with_capacity(count);
        for index in 0..count {
            let text = autoreleasepool(|_| {
                unsafe { document.pageAtIndex(index) }
                    .and_then(|page| unsafe { page.string() })
                    .map(|text| text.to_string())
                    .unwrap_or_default()
            });
            pages.push(text);
        }
        Ok(Some(pages))
    })
}

/// Renders a page as an `NSImage` whose longer side is about `max_pixels`.
fn render_page(page: &PDFPage, max_pixels: u32) -> Retained<NSImage> {
    let bounds = unsafe { page.boundsForBox(PDFDisplayBox::CropBox) };
    let rotated = unsafe { page.rotation() }.rem_euclid(180) == 90;
    let (width, height) = if rotated {
        (bounds.size.height, bounds.size.width)
    } else {
        (bounds.size.width, bounds.size.height)
    };
    let scale = fit_scale(width, height, max_pixels);
    unsafe {
        page.thumbnailOfSize_forBox(
            NSSize::new((width * scale).round(), (height * scale).round()),
            PDFDisplayBox::CropBox,
        )
    }
}

fn jpeg(image: &NSImage) -> Result<Vec<u8>, PlatformError> {
    let tiff = image
        .TIFFRepresentation()
        .ok_or(PlatformError::Failed("image representation"))?;
    jpeg_from_data(&tiff)
}

fn jpeg_from_data(data: &NSData) -> Result<Vec<u8>, PlatformError> {
    let bitmap = NSBitmapImageRep::imageRepWithData(data).ok_or(PlatformError::Failed("bitmap"))?;
    let encoded = unsafe {
        bitmap.representationUsingType_properties(NSBitmapImageFileType::JPEG, &NSDictionary::new())
    }
    .ok_or(PlatformError::Failed("jpeg encoding"))?;
    Ok(encoded.to_vec())
}

fn recognize(handler: &VNImageRequestHandler) -> Result<String, PlatformError> {
    let request = VNRecognizeTextRequest::new();
    request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
    request.setUsesLanguageCorrection(true);
    request.setRecognitionLanguages(&NSArray::from_retained_slice(&[
        NSString::from_str("de-DE"),
        NSString::from_str("en-US"),
    ]));
    let requests: Retained<NSArray<VNRequest>> =
        NSArray::from_retained_slice(&[Retained::into_super(Retained::into_super(
            request.clone(),
        ))]);
    handler
        .performRequests_error(&requests)
        .map_err(|_| PlatformError::Failed("text recognition"))?;
    let mut lines = Vec::new();
    if let Some(results) = request.results() {
        for observation in &results {
            if let Some(candidate) = observation.topCandidates(1).firstObject() {
                lines.push(candidate.string().to_string());
            }
        }
    }
    Ok(lines.join("\n"))
}

pub fn recognize_pdf_page(path: &Path, page: u32) -> Result<String, PlatformError> {
    autoreleasepool(|_| {
        let document = open_pdf(path)?;
        let page = page_at(&document, page)?;
        let image = render_page(&page, OCR_PIXELS);
        let tiff = image
            .TIFFRepresentation()
            .ok_or(PlatformError::Failed("page rendering"))?;
        let handler = VNImageRequestHandler::initWithData_options(
            VNImageRequestHandler::alloc(),
            &tiff,
            &NSDictionary::new(),
        );
        recognize(&handler)
    })
}

pub fn recognize_image(path: &Path) -> Result<String, PlatformError> {
    if !path.is_file() {
        return Err(PlatformError::Unreadable);
    }
    autoreleasepool(|_| {
        let url = file_url(path)?;
        let handler = unsafe {
            VNImageRequestHandler::initWithURL_options(
                VNImageRequestHandler::alloc(),
                &url,
                &NSDictionary::new(),
            )
        };
        recognize(&handler)
    })
}

pub fn render_pdf_page_jpeg(
    path: &Path,
    page: u32,
    max_pixels: u32,
) -> Result<Vec<u8>, PlatformError> {
    autoreleasepool(|_| {
        let document = open_pdf(path)?;
        let page = page_at(&document, page)?;
        jpeg(&render_page(&page, max_pixels))
    })
}

/// Images are converted at their own resolution; the web view scales them.
pub fn render_image_jpeg(path: &Path, _max_pixels: u32) -> Result<Vec<u8>, PlatformError> {
    if !path.is_file() {
        return Err(PlatformError::Unreadable);
    }
    autoreleasepool(|_| {
        let url = file_url(path)?;
        let image = NSImage::initWithContentsOfURL(NSImage::alloc(), &url)
            .ok_or(PlatformError::Unreadable)?;
        jpeg(&image)
    })
}
