// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Office Open XML (Word, Excel, `PowerPoint`) and `OpenDocument` text extraction.
//!
//! Both are ZIP archives of XML parts. Every part is read with a size cap, so a
//! compressed archive cannot expand without bound.

use crate::{ExtractError, Part, sections};
use quick_xml::{
    Reader,
    events::{BytesRef, BytesStart, Event},
};
use std::{collections::HashMap, fs::File, io::Read, path::Path};
use zip::ZipArchive;

pub mod sheet;

/// Largest uncompressed XML part that is read.
const MAX_PART_BYTES: u64 = 256 * 1024 * 1024;
/// Rows of a worksheet that form one search part.
const ROWS_PER_PART: usize = 500;

type Archive = ZipArchive<File>;
/// Paragraphs of one named group, such as a slide or table.
type Group = (Option<String>, Vec<String>);

fn open(path: &Path) -> Result<Archive, ExtractError> {
    ZipArchive::new(File::open(path)?).map_err(|_| ExtractError::Malformed)
}

fn read_entry(archive: &mut Archive, name: &str) -> Result<Option<Vec<u8>>, ExtractError> {
    let Ok(entry) = archive.by_name(name) else {
        return Ok(None);
    };
    if entry.size() > MAX_PART_BYTES {
        return Err(ExtractError::TooLarge);
    }
    let mut bytes = Vec::with_capacity(usize::try_from(entry.size()).unwrap_or(0));
    entry.take(MAX_PART_BYTES + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_PART_BYTES {
        return Err(ExtractError::TooLarge);
    }
    Ok(Some(bytes))
}

fn is_xml(name: &str) -> bool {
    Path::new(name)
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("xml"))
}

fn entry_names(archive: &Archive) -> Vec<String> {
    archive.file_names().map(str::to_owned).collect()
}

/// Trailing number of a part name such as `ppt/slides/slide12.xml`.
fn part_number(name: &str, prefix: &str) -> Option<u32> {
    name.strip_prefix(prefix)?
        .strip_suffix(".xml")?
        .parse()
        .ok()
}

fn push_reference(output: &mut String, reference: &BytesRef<'_>) {
    if let Ok(Some(character)) = reference.resolve_char_ref() {
        output.push(character);
        return;
    }
    if let Ok(name) = reference.decode() {
        output.push(match name.as_ref() {
            "amp" => '&',
            "lt" => '<',
            "gt" => '>',
            "apos" => '\'',
            "quot" => '"',
            _ => return,
        });
    }
}

fn attribute(event: &BytesStart<'_>, local: &[u8]) -> Option<String> {
    event.attributes().flatten().find_map(|attribute| {
        (attribute.key.local_name().as_ref() == local).then(|| {
            attribute
                .normalized_value(quick_xml::XmlVersion::Implicit1_0)
                .map(std::borrow::Cow::into_owned)
                .unwrap_or_default()
        })
    })
}

/// Which elements carry text, end a paragraph or stand for whitespace.
#[derive(Clone, Copy)]
enum Dialect {
    /// `WordprocessingML`: text only inside `w:t`.
    Word,
    /// `DrawingML` (`PowerPoint`): text only inside `a:t`.
    Drawing,
    /// `OpenDocument`: all text inside `text:p` and `text:h`.
    OpenDocument,
}

/// Paragraph texts of one XML part. `group` names an element (local name) that
/// starts a new group, such as `draw:page`; without it everything is one group.
fn paragraphs(
    xml: &[u8],
    dialect: Dialect,
    group: Option<&[u8]>,
) -> Result<Vec<Group>, ExtractError> {
    let mut reader = Reader::from_reader(xml);
    let mut buffer = Vec::new();
    let mut groups: Vec<Group> = Vec::new();
    if group.is_none() {
        groups.push((None, Vec::new()));
    }
    let mut current = String::new();
    let mut text_depth = 0_usize;
    let mut paragraph_depth = 0_usize;
    loop {
        let event = reader
            .read_event_into(&mut buffer)
            .map_err(|_| ExtractError::Malformed)?;
        match event {
            Event::Start(ref start) | Event::Empty(ref start) => {
                let empty = matches!(event, Event::Empty(_));
                let name = start.local_name();
                let name = name.as_ref();
                if group == Some(name) {
                    finish_paragraph(&mut current, &mut groups);
                    groups.push((attribute(start, b"name"), Vec::new()));
                    if empty {
                        continue;
                    }
                }
                match (dialect, name) {
                    (Dialect::Word | Dialect::Drawing, b"t") if !empty => text_depth += 1,
                    (Dialect::Word | Dialect::OpenDocument, b"tab") => {
                        current.push('\t');
                    }
                    (Dialect::Drawing, b"tab") if empty => current.push('\t'),
                    (Dialect::Word, b"br" | b"cr")
                    | (Dialect::Drawing, b"br")
                    | (Dialect::OpenDocument, b"line-break") => current.push('\n'),
                    (Dialect::OpenDocument, b"s") => {
                        let count = attribute(start, b"c")
                            .and_then(|value| value.parse::<usize>().ok())
                            .unwrap_or(1)
                            .min(64);
                        current.extend(std::iter::repeat_n(' ', count));
                    }
                    (Dialect::OpenDocument, b"p" | b"h") if !empty => paragraph_depth += 1,
                    _ => {}
                }
            }
            Event::End(end) => match (dialect, end.local_name().as_ref()) {
                (Dialect::Word | Dialect::Drawing, b"t") => {
                    text_depth = text_depth.saturating_sub(1);
                }
                (Dialect::Word | Dialect::Drawing, b"p") => {
                    finish_paragraph(&mut current, &mut groups);
                }
                (Dialect::OpenDocument, b"p" | b"h") => {
                    paragraph_depth = paragraph_depth.saturating_sub(1);
                    if paragraph_depth == 0 {
                        finish_paragraph(&mut current, &mut groups);
                    }
                }
                _ => {}
            },
            Event::Text(text) if text_depth > 0 || paragraph_depth > 0 => {
                if let Ok(decoded) = text.decode() {
                    current.push_str(&decoded);
                }
            }
            Event::CData(text) if text_depth > 0 || paragraph_depth > 0 => {
                current.push_str(&String::from_utf8_lossy(&text));
            }
            Event::GeneralRef(reference) if text_depth > 0 || paragraph_depth > 0 => {
                push_reference(&mut current, &reference);
            }
            Event::Eof => break,
            _ => {}
        }
        buffer.clear();
    }
    finish_paragraph(&mut current, &mut groups);
    Ok(groups)
}

fn finish_paragraph(current: &mut String, groups: &mut [Group]) {
    let paragraph = std::mem::take(current);
    if paragraph.trim().is_empty() {
        return;
    }
    if let Some((_, paragraphs)) = groups.last_mut() {
        paragraphs.push(paragraph);
    }
}

fn flatten(groups: Vec<Group>) -> Vec<String> {
    groups
        .into_iter()
        .flat_map(|(_, paragraphs)| paragraphs)
        .collect()
}

/// Word: body, then footnotes, endnotes, comments, headers and footers.
pub fn word(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let mut archive = open(path)?;
    let body = read_entry(&mut archive, "word/document.xml")?.ok_or(ExtractError::Malformed)?;
    let mut parts = sections::paragraph_parts(
        flatten(paragraphs(&body, Dialect::Word, None)?),
        "Absatz",
        "Absätze",
    );
    let mut extras = Vec::new();
    for name in entry_names(&archive) {
        let label = if name == "word/footnotes.xml" {
            "Fußnoten"
        } else if name == "word/endnotes.xml" {
            "Endnoten"
        } else if name == "word/comments.xml" {
            "Kommentare"
        } else if name.starts_with("word/header") && is_xml(&name) {
            "Kopfzeile"
        } else if name.starts_with("word/footer") && is_xml(&name) {
            "Fußzeile"
        } else {
            continue;
        };
        if let Some(xml) = read_entry(&mut archive, &name)? {
            let text = flatten(paragraphs(&xml, Dialect::Word, None)?).join("\n");
            extras.push((label, text));
        }
    }
    // Headers and footers repeat on every page; one part per label is enough.
    let mut seen = HashMap::<&str, String>::new();
    for (label, text) in extras {
        let entry = seen.entry(label).or_default();
        if !text.trim().is_empty() && !entry.contains(&text) {
            if !entry.is_empty() {
                entry.push('\n');
            }
            entry.push_str(&text);
        }
    }
    for label in [
        "Fußnoten",
        "Endnoten",
        "Kommentare",
        "Kopfzeile",
        "Fußzeile",
    ] {
        if let Some(text) = seen.remove(label).filter(|text| !text.trim().is_empty()) {
            parts.push(Part::new(label.to_owned(), None, text));
        }
    }
    Ok(parts)
}

/// `PowerPoint`: one part per slide, in slide order, with its speaker notes.
pub fn presentation(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let mut archive = open(path)?;
    let mut slides = entry_names(&archive)
        .into_iter()
        .filter_map(|name| part_number(&name, "ppt/slides/slide").map(|number| (number, name)))
        .collect::<Vec<_>>();
    slides.sort_unstable();
    let mut parts = Vec::new();
    for (position, (number, name)) in slides.into_iter().enumerate() {
        let Some(xml) = read_entry(&mut archive, &name)? else {
            continue;
        };
        let mut text = flatten(paragraphs(&xml, Dialect::Drawing, None)?).join("\n");
        let notes = format!("ppt/notesSlides/notesSlide{number}.xml");
        if let Some(xml) = read_entry(&mut archive, &notes)? {
            let notes = flatten(paragraphs(&xml, Dialect::Drawing, None)?).join("\n");
            if !notes.trim().is_empty() {
                text.push_str("\nNotizen:\n");
                text.push_str(&notes);
            }
        }
        if !text.trim().is_empty() {
            parts.push(Part::new(format!("Folie {}", position + 1), None, text));
        }
    }
    Ok(parts)
}

fn relationships(
    archive: &mut Archive,
    name: &str,
) -> Result<HashMap<String, String>, ExtractError> {
    let mut targets = HashMap::new();
    let Some(xml) = read_entry(archive, name)? else {
        return Ok(targets);
    };
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut buffer = Vec::new();
    loop {
        match reader
            .read_event_into(&mut buffer)
            .map_err(|_| ExtractError::Malformed)?
        {
            Event::Start(start) | Event::Empty(start)
                if start.local_name().as_ref() == b"Relationship" =>
            {
                if let (Some(id), Some(target)) =
                    (attribute(&start, b"Id"), attribute(&start, b"Target"))
                {
                    targets.insert(id, target);
                }
            }
            Event::Eof => break,
            _ => {}
        }
        buffer.clear();
    }
    Ok(targets)
}

fn shared_strings(archive: &mut Archive) -> Result<Vec<String>, ExtractError> {
    let Some(xml) = read_entry(archive, "xl/sharedStrings.xml")? else {
        return Ok(Vec::new());
    };
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut buffer = Vec::new();
    let mut values = Vec::new();
    let mut current = String::new();
    let mut inside_text = false;
    let mut phonetic = false;
    loop {
        match reader
            .read_event_into(&mut buffer)
            .map_err(|_| ExtractError::Malformed)?
        {
            Event::Start(start) => match start.local_name().as_ref() {
                b"si" => current.clear(),
                b"t" if !phonetic => inside_text = true,
                b"rPh" => phonetic = true,
                _ => {}
            },
            Event::Empty(start) if start.local_name().as_ref() == b"si" => {
                values.push(String::new());
            }
            Event::End(end) => match end.local_name().as_ref() {
                b"si" => values.push(std::mem::take(&mut current)),
                b"t" => inside_text = false,
                b"rPh" => phonetic = false,
                _ => {}
            },
            Event::Text(text) if inside_text => {
                if let Ok(decoded) = text.decode() {
                    current.push_str(&decoded);
                }
            }
            Event::GeneralRef(reference) if inside_text => push_reference(&mut current, &reference),
            Event::Eof => break,
            _ => {}
        }
        buffer.clear();
    }
    Ok(values)
}

/// Rows of one worksheet as tab-joined cell text, with their 1-based row number.
/// Most columns of a row that are kept; wider rows are cut.
const MAX_SHEET_COLUMNS: usize = 256;
/// Longest run of empty rows kept inside a part. A longer gap starts a new part.
const MAX_BLANK_ROWS: u64 = 20;

/// Zero-based column of an `A1` style reference such as `AB12`.
fn column_of(reference: &str) -> Option<usize> {
    let mut column = 0_usize;
    for byte in reference.bytes().take_while(u8::is_ascii_alphabetic) {
        column = column
            .checked_mul(26)?
            .checked_add(usize::from(byte.to_ascii_uppercase() - b'A') + 1)?;
    }
    column.checked_sub(1)
}

/// Puts `text` into its column, leaving skipped columns empty so that the
/// viewer can show the row as a table.
fn place(cells: &mut Vec<String>, column: usize, text: String) {
    if column >= MAX_SHEET_COLUMNS {
        return;
    }
    if cells.len() <= column {
        cells.resize(column + 1, String::new());
    }
    cells[column] = text;
}

/// One table row as tab-separated cells without trailing empty cells.
fn row_line(cells: &[String]) -> Option<String> {
    let used = cells.iter().rposition(|cell| !cell.trim().is_empty())? + 1;
    Some(
        cells[..used]
            .iter()
            .map(|cell| cell.trim().replace(['\t', '\n', '\r'], " "))
            .collect::<Vec<_>>()
            .join("\t"),
    )
}

/// Rows of one worksheet as tab-separated cells in their columns, with their
/// 1-based row number.
fn worksheet_rows(xml: &[u8], shared: &[String]) -> Result<Vec<(u64, String)>, ExtractError> {
    let mut reader = Reader::from_reader(xml);
    let mut buffer = Vec::new();
    let mut rows = Vec::new();
    let mut cells: Vec<String> = Vec::new();
    let mut row_number = 0_u64;
    let mut column = 0_usize;
    let mut cell_type = String::new();
    let mut value = String::new();
    let mut capture = false;
    loop {
        match reader
            .read_event_into(&mut buffer)
            .map_err(|_| ExtractError::Malformed)?
        {
            Event::Start(start) => match start.local_name().as_ref() {
                b"row" => {
                    cells.clear();
                    column = 0;
                    row_number = attribute(&start, b"r")
                        .and_then(|value| value.parse().ok())
                        .unwrap_or(row_number + 1);
                }
                b"c" => {
                    cell_type = attribute(&start, b"t").unwrap_or_default();
                    if let Some(position) =
                        attribute(&start, b"r").and_then(|reference| column_of(&reference))
                    {
                        column = position;
                    }
                    value.clear();
                }
                b"v" | b"t" => capture = true,
                _ => {}
            },
            Event::Empty(start) if start.local_name().as_ref() == b"c" => column += 1,
            Event::End(end) => match end.local_name().as_ref() {
                b"v" | b"t" => capture = false,
                b"c" => {
                    let text = if cell_type == "s" {
                        value
                            .trim()
                            .parse::<usize>()
                            .ok()
                            .and_then(|index| shared.get(index))
                            .cloned()
                            .unwrap_or_default()
                    } else {
                        std::mem::take(&mut value)
                    };
                    if !text.trim().is_empty() {
                        place(&mut cells, column, text);
                    }
                    column += 1;
                }
                b"row" => {
                    if let Some(line) = row_line(&cells) {
                        rows.push((row_number, line));
                    }
                }
                _ => {}
            },
            Event::Text(text) if capture => {
                if let Ok(decoded) = text.decode() {
                    value.push_str(&decoded);
                }
            }
            Event::GeneralRef(reference) if capture => push_reference(&mut value, &reference),
            Event::Eof => break,
            _ => {}
        }
        buffer.clear();
    }
    Ok(rows)
}

/// Groups the rows of a sheet into parts. Inside a part every line is one sheet
/// row: short gaps become empty lines, so line `n` of a part labeled
/// `Zeilen a–b` is sheet row `a + n`.
fn sheet_parts(name: &str, rows: &[(u64, String)]) -> Vec<Part> {
    fn flush(name: &str, first: u64, last: u64, lines: &mut Vec<&str>, parts: &mut Vec<Part>) {
        if lines.is_empty() {
            return;
        }
        let label = if first == last {
            format!("Blatt „{name}“, Zeile {first}")
        } else {
            format!("Blatt „{name}“, Zeilen {first}–{last}")
        };
        parts.push(Part::new(label, None, lines.join("\n")));
        lines.clear();
    }
    let mut parts = Vec::new();
    let mut lines: Vec<&str> = Vec::new();
    let (mut first, mut last) = (0_u64, 0_u64);
    for (number, line) in rows {
        let gap = number.saturating_sub(last + 1);
        if !lines.is_empty()
            && (lines.len() >= ROWS_PER_PART || gap > MAX_BLANK_ROWS || *number <= last)
        {
            flush(name, first, last, &mut lines, &mut parts);
        }
        if lines.is_empty() {
            first = *number;
        } else {
            lines.extend(std::iter::repeat_n("", usize::try_from(gap).unwrap_or(0)));
        }
        lines.push(line);
        last = *number;
    }
    flush(name, first, last, &mut lines, &mut parts);
    parts
}

/// Excel: one part per block of rows, labeled with sheet name and row range.
fn workbook_sheets(archive: &mut Archive) -> Result<(Vec<(String, String)>, bool), ExtractError> {
    let workbook = read_entry(archive, "xl/workbook.xml")?.ok_or(ExtractError::Malformed)?;
    let targets = relationships(archive, "xl/_rels/workbook.xml.rels")?;
    let mut is_1904 = false;
    let mut sheets = Vec::new();
    let mut reader = Reader::from_reader(workbook.as_slice());
    let mut buffer = Vec::new();
    loop {
        match reader
            .read_event_into(&mut buffer)
            .map_err(|_| ExtractError::Malformed)?
        {
            Event::Start(start) | Event::Empty(start)
                if start.local_name().as_ref() == b"sheet" =>
            {
                let name = attribute(&start, b"name").unwrap_or_default();
                if let Some(target) = attribute(&start, b"id").and_then(|id| targets.get(&id)) {
                    let target = target.trim_start_matches('/');
                    let path = if target.starts_with("xl/") {
                        target.to_owned()
                    } else {
                        format!("xl/{target}")
                    };
                    sheets.push((name, path));
                }
            }
            Event::Start(start) | Event::Empty(start)
                if start.local_name().as_ref() == b"workbookPr" =>
            {
                is_1904 = attribute(&start, b"date1904")
                    .is_some_and(|value| value == "1" || value == "true");
            }
            Event::Eof => break,
            _ => {}
        }
        buffer.clear();
    }
    Ok((sheets, is_1904))
}

pub fn spreadsheet(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let mut archive = open(path)?;
    let (sheets, _) = workbook_sheets(&mut archive)?;
    let shared = shared_strings(&mut archive)?;
    let mut parts = Vec::new();
    for (name, entry) in sheets {
        if let Some(xml) = read_entry(&mut archive, &entry)? {
            parts.extend(sheet_parts(&name, &worksheet_rows(&xml, &shared)?));
        }
    }
    Ok(parts)
}

/// `OpenDocument` text: paragraphs in sections.
pub fn open_document_text(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let mut archive = open(path)?;
    let xml = read_entry(&mut archive, "content.xml")?.ok_or(ExtractError::Malformed)?;
    Ok(sections::paragraph_parts(
        flatten(paragraphs(&xml, Dialect::OpenDocument, None)?),
        "Absatz",
        "Absätze",
    ))
}

/// `OpenDocument` presentation: one part per page (slide).
pub fn open_document_presentation(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let mut archive = open(path)?;
    let xml = read_entry(&mut archive, "content.xml")?.ok_or(ExtractError::Malformed)?;
    Ok(paragraphs(&xml, Dialect::OpenDocument, Some(b"page"))?
        .into_iter()
        .enumerate()
        .filter(|(_, (_, paragraphs))| !paragraphs.is_empty())
        .map(|(index, (_, paragraphs))| {
            Part::new(format!("Folie {}", index + 1), None, paragraphs.join("\n"))
        })
        .collect())
}

/// `OpenDocument` spreadsheet: rows per table, cells separated by tabs.
pub fn open_document_spreadsheet(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let mut archive = open(path)?;
    let xml = read_entry(&mut archive, "content.xml")?.ok_or(ExtractError::Malformed)?;
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut buffer = Vec::new();
    let mut tables: Vec<(String, Vec<(u64, String)>)> = Vec::new();
    let mut cells = Vec::<String>::new();
    let mut cell = String::new();
    let mut paragraph_depth = 0_usize;
    let mut row_number = 0_u64;
    let mut repeated_rows = 0_u64;
    let mut column = 0_usize;
    let mut repeated_columns = 1_usize;
    let repeat = |start: &BytesStart<'_>, name: &[u8]| {
        attribute(start, name)
            .and_then(|value| value.parse::<usize>().ok())
            .unwrap_or(1)
            .clamp(1, MAX_SHEET_COLUMNS)
    };
    loop {
        match reader
            .read_event_into(&mut buffer)
            .map_err(|_| ExtractError::Malformed)?
        {
            Event::Start(start) => match start.local_name().as_ref() {
                b"table" => {
                    tables.push((attribute(&start, b"name").unwrap_or_default(), Vec::new()));
                    row_number = 0;
                }
                b"table-row" => {
                    cells.clear();
                    column = 0;
                    row_number += 1;
                    repeated_rows = attribute(&start, b"number-rows-repeated")
                        .and_then(|value| value.parse::<u64>().ok())
                        .map_or(0, |count| count.saturating_sub(1));
                }
                b"table-cell" | b"covered-table-cell" => {
                    cell.clear();
                    repeated_columns = repeat(&start, b"number-columns-repeated");
                }
                b"p" | b"h" => {
                    if paragraph_depth == 0 && !cell.is_empty() {
                        cell.push(' ');
                    }
                    paragraph_depth += 1;
                }
                _ => {}
            },
            Event::Empty(start) => match start.local_name().as_ref() {
                b"s" if paragraph_depth > 0 => cell.push(' '),
                // An empty cell, possibly standing for several empty columns.
                b"table-cell" | b"covered-table-cell" => {
                    column = column.saturating_add(repeat(&start, b"number-columns-repeated"));
                }
                _ => {}
            },
            Event::End(end) => match end.local_name().as_ref() {
                b"p" | b"h" => paragraph_depth = paragraph_depth.saturating_sub(1),
                b"table-cell" | b"covered-table-cell" => {
                    if !cell.trim().is_empty() {
                        place(&mut cells, column, std::mem::take(&mut cell));
                    }
                    column = column.saturating_add(repeated_columns);
                }
                b"table-row" => {
                    if let (Some(line), Some((_, rows))) = (row_line(&cells), tables.last_mut()) {
                        rows.push((row_number, line));
                    }
                    row_number = row_number.saturating_add(repeated_rows);
                }
                _ => {}
            },
            Event::Text(text) if paragraph_depth > 0 => {
                if let Ok(decoded) = text.decode() {
                    cell.push_str(&decoded);
                }
            }
            Event::GeneralRef(reference) if paragraph_depth > 0 => {
                push_reference(&mut cell, &reference);
            }
            Event::Eof => break,
            _ => {}
        }
        buffer.clear();
    }
    Ok(tables
        .into_iter()
        .flat_map(|(name, rows)| sheet_parts(&name, &rows))
        .collect())
}

/// EPUB: the text of every chapter file, in archive name order.
pub fn ebook(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let mut archive = open(path)?;
    let mut chapters = entry_names(&archive)
        .into_iter()
        .filter(|name| {
            Path::new(name).extension().is_some_and(|extension| {
                ["xhtml", "html", "htm"]
                    .iter()
                    .any(|known| extension.eq_ignore_ascii_case(known))
            })
        })
        .collect::<Vec<_>>();
    if chapters.is_empty() {
        return Err(ExtractError::Malformed);
    }
    chapters.sort();
    let mut text = String::new();
    for name in chapters {
        if let Some(bytes) = read_entry(&mut archive, &name)? {
            text.push_str(&crate::text::html_to_text(&crate::text::decode(&bytes)));
            text.push('\n');
        }
    }
    Ok(sections::line_parts(&text))
}
