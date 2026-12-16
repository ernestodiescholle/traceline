// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Text salvage for the binary Office formats before 2007.
//!
//! `.doc`, `.xls`, `.ppt` and `.msg` are compound files whose text sits in
//! runs of Windows-1252 or UTF-16LE characters between binary structures. A
//! full parser for every format is out of proportion for search; instead the
//! readable runs are collected in file order. The result has no layout and may
//! contain a few stray words such as font names, but names, numbers and
//! sentences of the document are found.

/// Shortest run of 8-bit characters that is kept.
const MIN_NARROW_RUN: usize = 12;
/// Shortest run of UTF-16 characters that is kept.
const MIN_WIDE_RUN: usize = 6;

fn narrow_char(byte: u8) -> Option<char> {
    match byte {
        b'\r' | b'\n' => Some('\n'),
        b'\t' => Some('\t'),
        0x20..=0x7E => Some(char::from(byte)),
        // Typographic quotes, dashes and the euro sign of Windows-1252.
        0x80 => Some('€'),
        0x84 => Some('„'),
        0x91 => Some('‘'),
        0x92 => Some('’'),
        0x93 => Some('“'),
        0x94 => Some('”'),
        0x96 => Some('–'),
        0x97 => Some('—'),
        0xA0 => Some(' '),
        // 0xFE and 0xFF are the filler bytes of compound files, not þ and ÿ.
        0xC0..=0xFD if byte != 0xD7 && byte != 0xF7 => char::from_u32(u32::from(byte)),
        _ => None,
    }
}

/// UTF-16 code units of European text. Restricting the range keeps 8-bit text
/// from being misread as East Asian characters.
fn wide_char(unit: u16) -> Option<char> {
    match unit {
        0x000D | 0x000A => Some('\n'),
        0x0009 => Some('\t'),
        0x0020..=0x007E
        | 0x00A1..=0x00FD
        | 0x0100..=0x024F
        | 0x0370..=0x04FF
        | 0x2010..=0x2026
        | 0x20AC => char::from_u32(u32::from(unit)),
        0x00A0 => Some(' '),
        _ => None,
    }
}

/// Whether a run reads like text rather than a table of bytes that happen to
/// be printable: mostly letters, digits and spaces, with one real word.
fn plausible(run: &str) -> bool {
    let total = run.chars().count();
    let wordy = run
        .chars()
        .filter(|character| character.is_alphanumeric() || character.is_whitespace())
        .count();
    let mut longest = 0;
    let mut current = 0;
    for character in run.chars() {
        if character.is_alphabetic() {
            current += 1;
            longest = longest.max(current);
        } else {
            current = 0;
        }
    }
    // Padding and tables repeat one character; text uses several.
    let mut distinct = run.chars().collect::<Vec<_>>();
    distinct.sort_unstable();
    distinct.dedup();
    wordy * 10 >= total * 7 && longest >= 3 && distinct.len() >= 4
}

fn narrow_runs(bytes: &[u8], runs: &mut Vec<(usize, String)>) {
    let mut start = 0;
    let mut current = String::new();
    for (index, &byte) in bytes.iter().enumerate() {
        if let Some(character) = narrow_char(byte) {
            if current.is_empty() {
                start = index;
            }
            current.push(character);
        } else if !current.is_empty() {
            if current.chars().count() >= MIN_NARROW_RUN && plausible(&current) {
                runs.push((start, std::mem::take(&mut current)));
            }
            current.clear();
        }
    }
    if current.chars().count() >= MIN_NARROW_RUN && plausible(&current) {
        runs.push((start, current));
    }
}

fn wide_runs(bytes: &[u8], runs: &mut Vec<(usize, String)>) {
    // Text can start at an even or odd file offset.
    for alignment in 0..2 {
        let mut start = 0;
        let mut current = String::new();
        let mut index = alignment;
        while index + 1 < bytes.len() {
            let unit = u16::from_le_bytes([bytes[index], bytes[index + 1]]);
            if let Some(character) = wide_char(unit) {
                if current.is_empty() {
                    start = index;
                }
                current.push(character);
            } else if !current.is_empty() {
                if current.chars().count() >= MIN_WIDE_RUN && plausible(&current) {
                    runs.push((start, std::mem::take(&mut current)));
                }
                current.clear();
            }
            index += 2;
        }
        if current.chars().count() >= MIN_WIDE_RUN && plausible(&current) {
            runs.push((start, current));
        }
    }
}

/// The readable text of a legacy Office file, in file order.
#[must_use]
pub fn salvage_text(bytes: &[u8]) -> String {
    let mut runs = Vec::new();
    narrow_runs(bytes, &mut runs);
    wide_runs(bytes, &mut runs);
    runs.sort_by_key(|(offset, _)| *offset);
    let mut text = String::new();
    let mut previous = String::new();
    for (_, run) in runs {
        let run = run.trim();
        // The same string is often stored twice in a row (8-bit and summary copy).
        if run.is_empty() || run == previous {
            continue;
        }
        text.push_str(run);
        text.push('\n');
        run.clone_into(&mut previous);
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utf16(text: &str) -> Vec<u8> {
        text.encode_utf16().flat_map(u16::to_le_bytes).collect()
    }

    #[test]
    fn narrow_and_wide_text_is_found_between_binary_data() {
        let mut bytes = vec![0xD0, 0xCF, 0x11, 0xE0, 0x00, 0x01, 0x02, 0x03];
        bytes.extend_from_slice(b"Sehr geehrte Frau M\xfcller,\rIhr Vertrag Nr. 4711 endet.");
        bytes.extend_from_slice(&[0x00, 0x07, 0xFF, 0xFE, 0x01]);
        // One byte of padding puts the UTF-16 text at an odd offset.
        bytes.push(0x00);
        bytes.extend(utf16("Angebot für Köln – Übergabe im März"));
        bytes.extend_from_slice(&[0x00, 0x00, 0x13, 0x37]);
        let text = salvage_text(&bytes);
        assert!(
            text.contains("Sehr geehrte Frau Müller,\nIhr Vertrag Nr. 4711 endet."),
            "{text}"
        );
        assert!(
            text.contains("Angebot für Köln – Übergabe im März"),
            "{text}"
        );
    }

    #[test]
    fn printable_noise_and_short_fragments_are_dropped() {
        let mut bytes = b"\x01\x02ab\x03\x04".to_vec();
        bytes.extend_from_slice(b"%%$$##@@!!((&&**++==//");
        bytes.extend_from_slice(&[0x00; 8]);
        bytes.extend_from_slice(b"kurz");
        assert_eq!(salvage_text(&bytes), "");
    }

    #[test]
    fn filler_bytes_and_repeated_characters_are_not_text() {
        let mut bytes = vec![0xFF; 600];
        bytes.extend_from_slice(b"\x00Notizen zum Workshop am Montag\x00");
        bytes.extend_from_slice(&[0xFE, 0xFF, 0xFF, 0xFF].repeat(40));
        bytes.extend_from_slice(&[b'a'; 40]);
        assert_eq!(salvage_text(&bytes), "Notizen zum Workshop am Montag\n");
    }

    #[test]
    fn eight_bit_text_is_not_misread_as_wide_characters() {
        let text = salvage_text(b"\x00\x00Rechnung an Herrn Otto Normalverbraucher\x00\x00");
        assert_eq!(text, "Rechnung an Herrn Otto Normalverbraucher\n");
    }
}
