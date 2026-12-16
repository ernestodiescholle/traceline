// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Long texts become several search parts, so a hit points to a place in the
//! document and the viewer shows a readable excerpt instead of the whole file.

use crate::Part;

/// Characters after which a section is closed at the next paragraph or line.
pub const SECTION_CHARS: usize = 6_000;
const SECTION_LINES: usize = 300;

fn range_label(singular: &str, plural: &str, first: usize, last: usize) -> String {
    if first == last {
        format!("{singular} {first}")
    } else {
        format!("{plural} {first}–{last}")
    }
}

/// Groups paragraphs into sections labeled with their 1-based paragraph range.
#[must_use]
pub fn paragraph_parts(paragraphs: Vec<String>, singular: &str, plural: &str) -> Vec<Part> {
    let mut parts = Vec::new();
    let mut text = String::new();
    let mut first = 1;
    let mut last = 0;
    for (index, paragraph) in paragraphs.into_iter().enumerate() {
        last = index + 1;
        if text.is_empty() {
            first = index + 1;
        } else {
            text.push('\n');
        }
        text.push_str(paragraph.trim_end());
        if text.len() >= SECTION_CHARS {
            parts.push(Part::new(
                range_label(singular, plural, first, index + 1),
                None,
                std::mem::take(&mut text),
            ));
        }
    }
    if !text.trim().is_empty() {
        parts.push(Part::new(
            range_label(singular, plural, first, last),
            None,
            text,
        ));
    }
    parts
}

/// Groups the lines of a plain text into sections labeled with their line range.
#[must_use]
pub fn line_parts(text: &str) -> Vec<Part> {
    let mut parts = Vec::new();
    let mut section = String::new();
    let mut first = 1;
    let mut lines_in_section = 0;
    let mut line_number = 0;
    for line in text.lines() {
        line_number += 1;
        if lines_in_section == 0 {
            first = line_number;
        }
        section.push_str(line);
        section.push('\n');
        lines_in_section += 1;
        if section.len() >= SECTION_CHARS || lines_in_section >= SECTION_LINES {
            if !section.trim().is_empty() {
                parts.push(Part::new(
                    range_label("Zeile", "Zeilen", first, line_number),
                    None,
                    std::mem::take(&mut section),
                ));
            }
            section.clear();
            lines_in_section = 0;
        }
    }
    if !section.trim().is_empty() {
        parts.push(Part::new(
            range_label("Zeile", "Zeilen", first, line_number),
            None,
            section,
        ));
    }
    parts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lines_are_grouped_with_their_range() {
        let text = (1..=650)
            .map(|number| format!("Zeile {number}"))
            .collect::<Vec<_>>()
            .join("\n");
        let parts = line_parts(&text);
        assert_eq!(parts.len(), 3);
        assert_eq!(parts[0].label, "Zeilen 1–300");
        assert_eq!(parts[2].label, "Zeilen 601–650");
        assert!(parts[2].text.starts_with("Zeile 601\n"));
    }

    #[test]
    fn paragraphs_close_a_section_after_enough_text() {
        let long = "x".repeat(SECTION_CHARS);
        let parts = paragraph_parts(
            vec!["Erster".into(), long, "Dritter".into(), "Vierter".into()],
            "Absatz",
            "Absätze",
        );
        assert_eq!(parts.len(), 2);
        assert_eq!(parts[0].label, "Absätze 1–2");
        assert_eq!(parts[1].label, "Absätze 3–4");
        let single = paragraph_parts(vec!["Nur einer".into()], "Absatz", "Absätze");
        assert_eq!(single[0].label, "Absatz 1");
    }
}
