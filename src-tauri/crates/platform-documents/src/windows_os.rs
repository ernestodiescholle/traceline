// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! `Windows.Data.Pdf` renders pages, `Windows.Media.Ocr` recognizes text. Both are
//! part of Windows 10 and 11. Text recognition uses the languages installed for
//! the user profile. PDF text layers are read by the portable parser instead,
//! because Windows offers no PDF text extraction.
#![allow(
    unsafe_code,
    reason = "WinRT must be initialized per thread through the Win32 API"
)]

use crate::{Capabilities, PlatformError, fit_scale};
use std::path::Path;
use windows::{
    Data::Pdf::{PdfDocument, PdfPage, PdfPageRenderOptions},
    Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapEncoder, BitmapInterpolationMode, BitmapPixelFormat,
        BitmapTransform, ColorManagementMode, ExifOrientationMode, SoftwareBitmap,
    },
    Media::Ocr::OcrEngine,
    Storage::{
        FileAccessMode, StorageFile,
        Streams::{DataReader, IRandomAccessStream, InMemoryRandomAccessStream},
    },
    Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize},
    core::HSTRING,
};

pub const CAPABILITIES: Capabilities = Capabilities {
    pdf_text: false,
    ocr: true,
    render: true,
};

/// Pixels on the longer side used for recognition: about 240 dpi on A4.
const OCR_PIXELS: u32 = 2_800;

fn initialize() {
    // A thread already initialized in another apartment mode keeps working; the
    // error only says so.
    let _ = unsafe { RoInitialize(RO_INIT_MULTITHREADED) };
}

fn failed(step: &'static str) -> impl Fn(windows::core::Error) -> PlatformError {
    move |_| PlatformError::Failed(step)
}

fn storage_file(path: &Path) -> Result<StorageFile, PlatformError> {
    if !path.is_file() {
        return Err(PlatformError::Unreadable);
    }
    let absolute = std::path::absolute(path).map_err(|_| PlatformError::Unreadable)?;
    StorageFile::GetFileFromPathAsync(&HSTRING::from(absolute.as_os_str()))
        .and_then(|operation| operation.join())
        .map_err(|_| PlatformError::Unreadable)
}

fn open_pdf(path: &Path) -> Result<PdfDocument, PlatformError> {
    initialize();
    let file = storage_file(path)?;
    PdfDocument::LoadFromFileAsync(&file)
        .and_then(|operation| operation.join())
        .map_err(|_| PlatformError::Unreadable)
}

fn page_at(document: &PdfDocument, page: u32) -> Result<PdfPage, PlatformError> {
    let count = document.PageCount().map_err(failed("page count"))?;
    if page >= count {
        return Err(PlatformError::PageOutOfRange);
    }
    document.GetPage(page).map_err(failed("page"))
}

/// Renders a page into an in-memory stream, as PNG for recognition or JPEG.
fn render(
    page: &PdfPage,
    max_pixels: u32,
    jpeg: bool,
) -> Result<InMemoryRandomAccessStream, PlatformError> {
    let size = page.Size().map_err(failed("page size"))?;
    let scale = fit_scale(f64::from(size.Width), f64::from(size.Height), max_pixels);
    let options = PdfPageRenderOptions::new().map_err(failed("render options"))?;
    options
        .SetDestinationWidth(pixels(f64::from(size.Width) * scale))
        .and_then(|()| options.SetDestinationHeight(pixels(f64::from(size.Height) * scale)))
        .map_err(failed("render size"))?;
    if jpeg {
        let encoder = BitmapEncoder::JpegEncoderId().map_err(failed("jpeg encoder"))?;
        options
            .SetBitmapEncoderId(encoder)
            .map_err(failed("jpeg encoder"))?;
    }
    let stream = InMemoryRandomAccessStream::new().map_err(failed("stream"))?;
    page.RenderWithOptionsToStreamAsync(&stream, &options)
        .and_then(|action| action.join())
        .map_err(failed("page rendering"))?;
    Ok(stream)
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "value is clamped to the render limit first"
)]
fn pixels(value: f64) -> u32 {
    value
        .round()
        .clamp(1.0, f64::from(crate::MAX_RENDER_PIXELS)) as u32
}

fn stream_bytes(stream: &IRandomAccessStream) -> Result<Vec<u8>, PlatformError> {
    let size = stream.Size().map_err(failed("stream size"))?;
    let length = u32::try_from(size).map_err(|_| PlatformError::Failed("stream too large"))?;
    let input = stream.GetInputStreamAt(0).map_err(failed("stream"))?;
    let reader = DataReader::CreateDataReader(&input).map_err(failed("stream reader"))?;
    reader
        .LoadAsync(length)
        .and_then(|operation| operation.join())
        .map_err(failed("stream read"))?;
    let mut bytes = vec![0; length as usize];
    reader
        .ReadBytes(&mut bytes)
        .map_err(failed("stream read"))?;
    Ok(bytes)
}

fn engine() -> Result<OcrEngine, PlatformError> {
    OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| PlatformError::NoRecognitionLanguage)
}

/// Decodes a stream so that its longer side is at most `maximum` pixels.
fn bitmap(
    stream: &IRandomAccessStream,
    maximum: u32,
    alpha: BitmapAlphaMode,
) -> Result<SoftwareBitmap, PlatformError> {
    let decoder = BitmapDecoder::CreateAsync(stream)
        .and_then(|operation| operation.join())
        .map_err(|_| PlatformError::Unreadable)?;
    let width = decoder.PixelWidth().map_err(failed("image size"))?;
    let height = decoder.PixelHeight().map_err(failed("image size"))?;
    let transform = BitmapTransform::new().map_err(failed("image transform"))?;
    if width.max(height) > maximum {
        let scale = f64::from(maximum) / f64::from(width.max(height));
        transform
            .SetScaledWidth(pixels(f64::from(width) * scale).min(maximum))
            .and_then(|()| {
                transform.SetScaledHeight(pixels(f64::from(height) * scale).min(maximum))
            })
            .and_then(|()| transform.SetInterpolationMode(BitmapInterpolationMode::Fant))
            .map_err(failed("image transform"))?;
    }
    decoder
        .GetSoftwareBitmapTransformedAsync(
            BitmapPixelFormat::Bgra8,
            alpha,
            &transform,
            ExifOrientationMode::RespectExifOrientation,
            ColorManagementMode::DoNotColorManage,
        )
        .and_then(|operation| operation.join())
        .map_err(failed("image decoding"))
}

fn recognize(stream: &IRandomAccessStream) -> Result<String, PlatformError> {
    let engine = engine()?;
    let maximum = OcrEngine::MaxImageDimension().map_err(failed("ocr limits"))?;
    let bitmap = bitmap(stream, maximum, BitmapAlphaMode::Premultiplied)?;
    let result = engine
        .RecognizeAsync(&bitmap)
        .and_then(|operation| operation.join())
        .map_err(failed("text recognition"))?;
    let lines = result.Lines().map_err(failed("text recognition"))?;
    let mut text = Vec::new();
    for line in lines {
        if let Ok(value) = line.Text() {
            text.push(value.to_string_lossy());
        }
    }
    Ok(text.join("\n"))
}

pub fn pdf_page_count(path: &Path) -> Result<u32, PlatformError> {
    open_pdf(path)?.PageCount().map_err(failed("page count"))
}

#[expect(clippy::unnecessary_wraps, reason = "shared backend signature")]
pub fn pdf_page_texts(_path: &Path) -> Result<Option<Vec<String>>, PlatformError> {
    Ok(None)
}

pub fn recognize_pdf_page(path: &Path, page: u32) -> Result<String, PlatformError> {
    let document = open_pdf(path)?;
    let page = page_at(&document, page)?;
    let stream = render(&page, OCR_PIXELS, false)?;
    let stream: IRandomAccessStream = stream.into();
    stream.Seek(0).map_err(failed("stream"))?;
    recognize(&stream)
}

pub fn recognize_image(path: &Path) -> Result<String, PlatformError> {
    initialize();
    let file = storage_file(path)?;
    let stream = file
        .OpenAsync(FileAccessMode::Read)
        .and_then(|operation| operation.join())
        .map_err(|_| PlatformError::Unreadable)?;
    recognize(&stream)
}

pub fn render_pdf_page_jpeg(
    path: &Path,
    page: u32,
    max_pixels: u32,
) -> Result<Vec<u8>, PlatformError> {
    let document = open_pdf(path)?;
    let page = page_at(&document, page)?;
    let stream: IRandomAccessStream = render(&page, max_pixels, true)?.into();
    stream_bytes(&stream)
}

pub fn render_image_jpeg(path: &Path, max_pixels: u32) -> Result<Vec<u8>, PlatformError> {
    initialize();
    let file = storage_file(path)?;
    let input = file
        .OpenAsync(FileAccessMode::Read)
        .and_then(|operation| operation.join())
        .map_err(|_| PlatformError::Unreadable)?;
    let bitmap = bitmap(&input, max_pixels, BitmapAlphaMode::Ignore)?;
    let output = InMemoryRandomAccessStream::new().map_err(failed("stream"))?;
    let encoder_id = BitmapEncoder::JpegEncoderId().map_err(failed("jpeg encoder"))?;
    let encoder = BitmapEncoder::CreateAsync(encoder_id, &output)
        .and_then(|operation| operation.join())
        .map_err(failed("jpeg encoder"))?;
    encoder
        .SetSoftwareBitmap(&bitmap)
        .map_err(failed("jpeg encoding"))?;
    encoder
        .FlushAsync()
        .and_then(|action| action.join())
        .map_err(failed("jpeg encoding"))?;
    let output: IRandomAccessStream = output.into();
    stream_bytes(&output)
}
