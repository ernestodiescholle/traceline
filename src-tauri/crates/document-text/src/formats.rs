// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Which files the document search reads, decided by file extension.

use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DocumentKind {
    Pdf,
    Word,
    Spreadsheet,
    Presentation,
    OpenDocumentText,
    OpenDocumentSpreadsheet,
    OpenDocumentPresentation,
    Text,
    Html,
    Rtf,
    Email,
    Image,
    /// Binary Office formats before 2007 (`.doc`, `.xls`, `.ppt`): their
    /// text is salvaged without structure.
    LegacyOffice,
    Ebook,
}

impl DocumentKind {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Pdf => "pdf",
            Self::Word => "word",
            Self::Spreadsheet => "spreadsheet",
            Self::Presentation => "presentation",
            Self::OpenDocumentText => "open_document_text",
            Self::OpenDocumentSpreadsheet => "open_document_spreadsheet",
            Self::OpenDocumentPresentation => "open_document_presentation",
            Self::Text => "text",
            Self::Html => "html",
            Self::Rtf => "rtf",
            Self::Email => "email",
            Self::Image => "image",
            Self::LegacyOffice => "legacy_office",
            Self::Ebook => "ebook",
        }
    }

    #[must_use]
    pub fn parse(value: &str) -> Option<Self> {
        ALL_KINDS.into_iter().find(|kind| kind.as_str() == value)
    }

    /// Whether pages of this kind can be shown as an image in the viewer.
    #[must_use]
    pub const fn has_page_images(self) -> bool {
        matches!(self, Self::Pdf | Self::Image)
    }
}

const ALL_KINDS: [DocumentKind; 14] = [
    DocumentKind::Pdf,
    DocumentKind::Word,
    DocumentKind::Spreadsheet,
    DocumentKind::Presentation,
    DocumentKind::OpenDocumentText,
    DocumentKind::OpenDocumentSpreadsheet,
    DocumentKind::OpenDocumentPresentation,
    DocumentKind::Text,
    DocumentKind::Html,
    DocumentKind::Rtf,
    DocumentKind::Email,
    DocumentKind::Image,
    DocumentKind::LegacyOffice,
    DocumentKind::Ebook,
];

/// How a file found in a folder is treated.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileClass {
    Supported(DocumentKind),
    /// A document format the search recognizes but cannot read, such as Apple
    /// Pages or Numbers. Listed with an explanation instead of ignored.
    Legacy,
    Ignored,
}

#[must_use]
pub fn classify(path: &Path) -> FileClass {
    let Some(extension) = path
        .extension()
        .and_then(|value| value.to_str())
        .map(str::to_ascii_lowercase)
    else {
        return FileClass::Ignored;
    };
    let name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    // Office lock files (`~$Bericht.docx`) and macOS resource forks (`._x.pdf`).
    if name.starts_with("~$") || name.starts_with("._") {
        return FileClass::Ignored;
    }
    let kind = match extension.as_str() {
        "pdf" => DocumentKind::Pdf,
        "docx" | "docm" | "dotx" => DocumentKind::Word,
        "xlsx" | "xlsm" => DocumentKind::Spreadsheet,
        "pptx" | "pptm" | "ppsx" => DocumentKind::Presentation,
        "odt" | "ott" => DocumentKind::OpenDocumentText,
        "ods" | "ots" => DocumentKind::OpenDocumentSpreadsheet,
        "odp" | "otp" => DocumentKind::OpenDocumentPresentation,
        "txt" | "text" | "md" | "markdown" | "csv" | "tsv" | "tab" | "log" | "json" | "jsonl"
        | "ndjson" | "xml" | "yaml" | "yml" | "ini" | "cfg" | "conf" | "toml" | "srt" | "vtt"
        | "sql" | "vcf" | "ics" | "tex" | "rst" | "adoc" | "org" | "nfo" | "properties" | "reg"
        | "bat" | "cmd" | "ps1" | "sh" | "py" | "js" | "ts" | "java" | "c" | "h" | "cpp" | "cs"
        | "go" | "rs" | "php" | "rb" | "pl" | "lua" | "css" | "svg" | "kml" | "gpx" | "geojson" => {
            DocumentKind::Text
        }
        "html" | "htm" | "xhtml" => DocumentKind::Html,
        "rtf" => DocumentKind::Rtf,
        "eml" | "emlx" | "msg" | "oft" | "mbox" | "mbx" | "mht" | "mhtml" => DocumentKind::Email,
        "png" | "jpg" | "jpeg" | "tif" | "tiff" | "heic" | "heif" | "bmp" | "gif" | "webp" => {
            DocumentKind::Image
        }
        "doc" | "dot" | "xls" | "xlt" | "ppt" | "pps" => DocumentKind::LegacyOffice,
        "epub" => DocumentKind::Ebook,
        "pages" | "numbers" | "key" | "pst" | "ost" => return FileClass::Legacy,
        _ => return FileClass::Ignored,
    };
    FileClass::Supported(kind)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extensions_are_classified_case_insensitively() {
        assert_eq!(
            classify(Path::new("/a/Bericht.PDF")),
            FileClass::Supported(DocumentKind::Pdf)
        );
        assert_eq!(
            classify(Path::new("liste.xlsx")),
            FileClass::Supported(DocumentKind::Spreadsheet)
        );
        assert_eq!(
            classify(Path::new("alt.doc")),
            FileClass::Supported(DocumentKind::LegacyOffice)
        );
        assert_eq!(
            classify(Path::new("Buch.EPUB")),
            FileClass::Supported(DocumentKind::Ebook)
        );
        assert_eq!(classify(Path::new("brief.pages")), FileClass::Legacy);
        for mail in ["a.msg", "b.OFT", "c.mbox", "d.emlx", "e.eml", "f.mht"] {
            assert_eq!(
                classify(Path::new(mail)),
                FileClass::Supported(DocumentKind::Email),
                "{mail}"
            );
        }
        assert_eq!(classify(Path::new("archiv.pst")), FileClass::Legacy);
        assert_eq!(classify(Path::new("programm.exe")), FileClass::Ignored);
        assert_eq!(classify(Path::new("~$Bericht.docx")), FileClass::Ignored);
        assert_eq!(classify(Path::new("ohne-endung")), FileClass::Ignored);
    }

    #[test]
    fn kind_names_round_trip() {
        for kind in ALL_KINDS {
            assert_eq!(DocumentKind::parse(kind.as_str()), Some(kind));
        }
    }
}
