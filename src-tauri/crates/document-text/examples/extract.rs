// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Manual check: `cargo run --example extract -- <file>` prints the parts.
fn main() {
    let path = std::env::args().nth(1).expect("path");
    let path = std::path::Path::new(&path);
    let document_text::formats::FileClass::Supported(kind) = document_text::formats::classify(path)
    else {
        panic!("unsupported")
    };
    let extraction = document_text::extract::extract(
        path,
        kind,
        document_text::extract::ExtractOptions { ocr: true },
    )
    .expect("extract");
    println!(
        "pages={:?} ocr_pages={} unavailable={}",
        extraction.pages, extraction.ocr_pages, extraction.ocr_unavailable
    );
    for part in extraction.parts {
        println!(
            "[{}{}] {}",
            part.label,
            if part.ocr { " OCR" } else { "" },
            part.text.replace('\n', " ")
        );
    }
}
