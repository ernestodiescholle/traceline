// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Range extraction is bounded by what is selected, never by an XLSX or ODS
//! worksheet's advertised dimensions. All indices here are one-based.
use super::{
    attribute, column_of, open, push_reference, read_entry, shared_strings, workbook_sheets,
};
use crate::ExtractError;
use quick_xml::{
    Reader,
    events::{BytesStart, Event},
};
use serde::Serialize;
use std::{
    collections::{BTreeSet, HashMap},
    path::Path,
};

mod xls;

const MAX_ROW: u32 = 1_048_576;
const MAX_COL: u32 = 16_384;
const MAX_CELLS: u32 = 2_000;
const MAX_TEXT: usize = 32_767;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Region {
    top: u32,
    left: u32,
    bottom: u32,
    right: u32,
}

fn address(value: &str) -> Option<(u32, u32)> {
    let split = value.bytes().take_while(u8::is_ascii_uppercase).count();
    let (letters, digits) = value.split_at(split);
    if !(1..=3).contains(&letters.len())
        || digits.starts_with('0')
        || !digits.bytes().all(|byte| byte.is_ascii_digit())
    {
        return None;
    }
    let col = u32::try_from(column_of(letters)?).ok()? + 1;
    let row = digits.parse::<u32>().ok()?;
    (row > 0 && row <= MAX_ROW && col <= MAX_COL).then_some((row, col))
}

impl Region {
    fn parse(value: &str) -> Option<Self> {
        let (start, end) = value.split_once(':').unwrap_or((value, value));
        let (top, left) = address(start)?;
        let (bottom, right) = address(end)?;
        (top <= bottom && left <= right).then_some(Self {
            top,
            left,
            bottom,
            right,
        })
    }

    pub fn selection(value: &str) -> Option<Self> {
        let region = Self::parse(value)?;
        (u64::from(region.bottom - region.top + 1) * u64::from(region.right - region.left + 1)
            <= u64::from(MAX_CELLS))
        .then_some(region)
    }

    pub fn contains_cell(self, cell: &str) -> bool {
        address(cell).is_some_and(|(row, col)| self.contains(row, col))
    }

    fn contains(self, row: u32, col: u32) -> bool {
        (self.top..=self.bottom).contains(&row) && (self.left..=self.right).contains(&col)
    }

    fn intersect(self, other: Self) -> Option<Self> {
        let region = Self {
            top: self.top.max(other.top),
            left: self.left.max(other.left),
            bottom: self.bottom.min(other.bottom),
            right: self.right.min(other.right),
        };
        (region.top <= region.bottom && region.left <= region.right).then_some(region)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cell {
    row: u32,
    column: u32,
    text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    merge: Option<[u32; 4]>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Table {
    sheets: Vec<String>,
    sheet: String,
    cells: Vec<Cell>,
    hidden_rows: BTreeSet<u32>,
    hidden_columns: BTreeSet<u32>,
    /// Last row and column holding a value anywhere on the sheet, so a whole
    /// column or row can be selected up to the real end of the data.
    used_rows: u32,
    used_columns: u32,
}

impl Table {
    fn new(
        sheets: Vec<String>,
        requested: Option<&str>,
        range: Region,
    ) -> Result<Self, ExtractError> {
        let sheet = match requested {
            Some(name) => sheets.iter().find(|sheet| sheet.as_str() == name),
            None => sheets.first(),
        }
        .ok_or(ExtractError::Malformed)?
        .clone();
        let cells = (range.top..=range.bottom)
            .flat_map(|row| {
                (range.left..=range.right).map(move |column| Cell {
                    row,
                    column,
                    text: String::new(),
                    merge: None,
                })
            })
            .collect();
        Ok(Self {
            sheets,
            sheet,
            cells,
            hidden_rows: BTreeSet::new(),
            hidden_columns: BTreeSet::new(),
            used_rows: 0,
            used_columns: 0,
        })
    }

    fn note_used(&mut self, row: u32, col: u32) {
        self.used_rows = self.used_rows.max(row.min(MAX_ROW));
        self.used_columns = self.used_columns.max(col.min(MAX_COL));
    }

    fn set(&mut self, area: Region, row: u32, col: u32, value: &str) {
        if !area.contains(row, col) {
            return;
        }
        let index = ((row - area.top) * (area.right - area.left + 1) + col - area.left) as usize;
        self.cells[index].text = value.chars().take(MAX_TEXT).collect();
    }

    fn add_merge(&mut self, area: Region, merge: Region) {
        if let Some(visible) = area.intersect(merge) {
            for cell in &mut self.cells {
                if visible.contains(cell.row, cell.column) {
                    cell.merge = Some([merge.top, merge.left, merge.bottom, merge.right]);
                }
            }
        }
    }
}

pub fn extract(
    path: &Path,
    extension: &str,
    sheet: Option<&str>,
    range: Region,
) -> Result<Table, ExtractError> {
    match extension {
        "xlsx" => xlsx(path, sheet, range),
        "ods" => ods(path, sheet, range),
        "xls" => xls::read(path, sheet, range),
        _ => Err(ExtractError::Malformed),
    }
}

pub fn valid_sheet_name(name: &str) -> bool {
    !name
        .trim_matches(|ch: char| ch.is_whitespace() || ch == '\u{feff}')
        .is_empty()
        && name.encode_utf16().count() <= 255
        && !name.chars().any(char::is_control)
}

fn number_at(event: &BytesStart<'_>, name: &[u8]) -> Option<u32> {
    attribute(event, name)?.parse().ok()
}

fn hidden(event: &BytesStart<'_>, name: &[u8]) -> bool {
    attribute(event, name)
        .is_some_and(|value| matches!(value.as_str(), "1" | "true" | "collapse" | "filter"))
}

fn built_in_format(index: u32) -> &'static str {
    match index {
        1 => "0",
        2 => "0.00",
        3 => "#,##0",
        4 => "#,##0.00",
        5 | 7 => "$#,##0",
        6 | 8 => "$#,##0.00",
        9 => "0%",
        10 => "0.00%",
        11 | 48 => "0.00E+00",
        14 => "mm-dd-yy",
        15 => "d-mmm-yy",
        16 => "d-mmm",
        17 => "mmm-yy",
        18 => "h:mm AM/PM",
        19 => "h:mm:ss AM/PM",
        20 => "h:mm",
        21 => "h:mm:ss",
        22 => "m/d/yy h:mm",
        37 | 38 => "#,##0;(#,##0)",
        39 | 40 => "#,##0.00;(#,##0.00)",
        41 | 42 => "#,##0",
        43 | 44 => "#,##0.00",
        45 => "mm:ss",
        46 => "[h]:mm:ss",
        47 => "mm:ss.0",
        _ => "",
    }
}

fn xlsx_formats(xml: &[u8]) -> Result<Vec<String>, ExtractError> {
    let mut reader = Reader::from_reader(xml);
    let mut formats = HashMap::new();
    let mut ids = Vec::new();
    let mut inside = false;
    loop {
        match reader.read_event().map_err(|_| ExtractError::Malformed)? {
            Event::Start(start) | Event::Empty(start) => match start.local_name().as_ref() {
                b"numFmt" => {
                    if let (Some(id), Some(format)) = (
                        number_at(&start, b"numFmtId"),
                        attribute(&start, b"formatCode"),
                    ) {
                        formats.insert(id, format);
                    }
                }
                b"cellXfs" => inside = true,
                b"xf" if inside => ids.push(number_at(&start, b"numFmtId").unwrap_or(0)),
                _ => {}
            },
            Event::End(end) if end.local_name().as_ref() == b"cellXfs" => inside = false,
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(ids
        .into_iter()
        .map(|id| {
            formats
                .get(&id)
                .cloned()
                .unwrap_or_else(|| built_in_format(id).into())
        })
        .collect())
}

fn xlsx(path: &Path, sheet: Option<&str>, area: Region) -> Result<Table, ExtractError> {
    let mut archive = open(path)?;
    let (sheets, is_1904) = workbook_sheets(&mut archive)?;
    let mut table = Table::new(
        sheets.iter().map(|(name, _)| name.clone()).collect(),
        sheet,
        area,
    )?;
    let entry = &sheets
        .iter()
        .find(|(name, _)| *name == table.sheet)
        .ok_or(ExtractError::Malformed)?
        .1;
    let formats = xlsx_formats(&read_entry(&mut archive, "xl/styles.xml")?.unwrap_or_default())?;
    let shared = shared_strings(&mut archive)?;
    let xml = read_entry(&mut archive, entry)?.ok_or(ExtractError::Malformed)?;
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut row = 0u32;
    let mut col = 0u32;
    let mut row_hidden = false;
    let mut value = String::new();
    let mut cell_type = String::new();
    let mut style = 0;
    let mut capture = false;
    let mut selected = false;
    let mut phonetic = false;
    loop {
        let event = reader.read_event().map_err(|_| ExtractError::Malformed)?;
        let empty = matches!(event, Event::Empty(_));
        match event {
            Event::Start(start) | Event::Empty(start) => match start.local_name().as_ref() {
                b"row" => {
                    row = number_at(&start, b"r").unwrap_or(row.saturating_add(1));
                    col = 0;
                    row_hidden = hidden(&start, b"hidden");
                    if empty && row_hidden && (area.top..=area.bottom).contains(&row) {
                        table.hidden_rows.insert(row);
                    }
                }
                b"col" if hidden(&start, b"hidden") => {
                    if let (Some(min), Some(max)) =
                        (number_at(&start, b"min"), number_at(&start, b"max"))
                    {
                        table
                            .hidden_columns
                            .extend(min.max(area.left)..=max.min(area.right));
                    }
                }
                b"mergeCell" => {
                    if let Some(merge) =
                        attribute(&start, b"ref").and_then(|reference| Region::parse(&reference))
                    {
                        table.add_merge(area, merge);
                    }
                }
                b"c" => {
                    let reference = attribute(&start, b"r");
                    let coordinates = reference.as_deref().and_then(address);
                    if let Some((address_row, address_col)) = coordinates {
                        row = address_row;
                        col = address_col;
                    } else {
                        col = col.saturating_add(1);
                    }
                    if !empty && (reference.is_none() || coordinates.is_some()) {
                        table.note_used(row, col);
                    }
                    selected = !empty
                        && (reference.is_none() || coordinates.is_some())
                        && area.contains(row, col);
                    if selected {
                        cell_type = attribute(&start, b"t").unwrap_or_default();
                        style = number_at(&start, b"s").unwrap_or(0) as usize;
                        value.clear();
                    }
                }
                b"rPh" if !empty => phonetic = true,
                b"v" | b"t" if selected && !empty && !phonetic => capture = true,
                _ => {}
            },
            Event::End(end) => match end.local_name().as_ref() {
                b"v" | b"t" => capture = false,
                b"rPh" => phonetic = false,
                b"row" if row_hidden && (area.top..=area.bottom).contains(&row) => {
                    table.hidden_rows.insert(row);
                }
                b"c" if selected => {
                    let text = match cell_type.as_str() {
                        "s" => value
                            .trim()
                            .parse::<usize>()
                            .ok()
                            .and_then(|index| shared.get(index))
                            .cloned()
                            .unwrap_or_default(),
                        "b" => {
                            if value == "1" {
                                "WAHR".into()
                            } else {
                                "FALSCH".into()
                            }
                        }
                        "" | "n" => format_number(
                            &value,
                            formats.get(style).map_or("", String::as_str),
                            is_1904,
                        ),
                        _ => value.clone(),
                    };
                    table.set(area, row, col, &text);
                    selected = false;
                }
                _ => {}
            },
            Event::Text(text) if capture => {
                value.push_str(&text.decode().map_err(|_| ExtractError::Malformed)?)
            }
            Event::GeneralRef(reference) if capture => push_reference(&mut value, &reference),
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(table)
}

fn sections(format: &str) -> Vec<&str> {
    let mut quoted = false;
    let mut escaped = false;
    let mut start = 0;
    let mut parts = Vec::new();
    for (index, ch) in format.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        match ch {
            '\\' if !quoted => escaped = true,
            '"' => quoted = !quoted,
            ';' if !quoted => {
                parts.push(&format[start..index]);
                start = index + 1;
            }
            _ => {}
        }
    }
    parts.push(&format[start..]);
    parts
}

fn format_number(raw: &str, format: &str, is_1904: bool) -> String {
    let Ok(value) = raw.parse::<f64>() else {
        return raw.into();
    };
    if !value.is_finite() || format.is_empty() {
        return raw.into();
    }
    let parts = sections(format);
    let separate_negative = value < 0.0 && parts.len() >= 2;
    let code = if separate_negative {
        parts[1]
    } else if value == 0.0 && parts.len() >= 3 {
        parts[2]
    } else {
        parts[0]
    };
    if code.eq_ignore_ascii_case("general") || code == "@" {
        return raw.into();
    }
    let Some(tokens) = format_tokens(code) else {
        return raw.into();
    };
    let lower = tokens
        .iter()
        .filter(|(_, literal)| !literal)
        .map(|(ch, _)| ch.to_ascii_lowercase())
        .collect::<String>();
    let value = if separate_negative {
        value.abs()
    } else {
        value
    };
    if lower
        .chars()
        .any(|ch| matches!(ch, 'y' | 'd' | 'h' | 's' | 'm'))
        && value >= 0.0
    {
        return format_date(value, &tokens, &lower, is_1904).unwrap_or_else(|| raw.into());
    }
    let first = tokens
        .iter()
        .position(|(ch, literal)| !literal && matches!(ch, '0' | '#' | '?'));
    let last = tokens
        .iter()
        .rposition(|(ch, literal)| !literal && matches!(ch, '0' | '#' | '?'));
    let (Some(first), Some(last)) = (first, last) else {
        return tokens.iter().map(|(ch, _)| ch).collect();
    };
    let pattern_tokens = &tokens[first..=last];
    if pattern_tokens.iter().any(|(ch, literal)| {
        *literal || !matches!(ch, '0' | '#' | ',' | '.' | 'E' | 'e' | '+' | '-')
    }) || tokens.get(last + 1) == Some(&(',', false))
    {
        // Retain the stored value for unsupported masks such as fractions,
        // internal literals and scaled thousands.
        return raw.into();
    }
    let pattern = pattern_tokens.iter().map(|(ch, _)| *ch).collect::<String>();
    let precision = usize::min(
        15,
        pattern.split_once('.').map_or(0, |(_, fraction)| {
            fraction
                .chars()
                .take_while(|ch| matches!(ch, '0' | '#' | '?'))
                .count()
        }),
    );
    let minimum = pattern
        .split('.')
        .next()
        .unwrap_or("")
        .chars()
        .filter(|ch| *ch == '0')
        .count()
        .min(40);
    let percent = tokens
        .iter()
        .filter(|(ch, literal)| !literal && *ch == '%')
        .count()
        .min(10);
    let value = value.abs() * 100_f64.powi(percent as i32);
    let mut number = if pattern.contains(['E', 'e']) {
        let scientific = format!("{value:.precision$e}");
        if let Some((mantissa, exponent)) = scientific.split_once('e') {
            let exponent = exponent.parse::<i32>().unwrap_or(0);
            format!("{mantissa}E{exponent:+03}")
        } else {
            scientific
        }
    } else {
        let decimal = format!("{value:.precision$}");
        let (whole, fraction) = decimal.split_once('.').unwrap_or((&decimal, ""));
        let mut whole = format!("{whole:0>minimum$}");
        if pattern
            .split('.')
            .next()
            .is_some_and(|part| part.contains(','))
        {
            let mut position = whole.len().saturating_sub(3);
            while position > 0 {
                whole.insert(position, ',');
                position = position.saturating_sub(3);
            }
        }
        let optional = pattern.split_once('.').map_or(0, |(_, part)| {
            part.chars().rev().take_while(|ch| *ch == '#').count()
        });
        let fraction = &fraction[..fraction
            .len()
            .saturating_sub(optional.min(fraction.len() - fraction.trim_end_matches('0').len()))];
        if fraction.is_empty() {
            whole
        } else {
            format!("{whole}.{fraction}")
        }
    };
    let prefix = tokens[..first].iter().map(|(ch, _)| ch).collect::<String>();
    let suffix = tokens[last + 1..]
        .iter()
        .map(|(ch, _)| ch)
        .collect::<String>();
    if !separate_negative && raw.starts_with('-') && value != 0.0 {
        number.insert(0, '-');
    }
    format!("{prefix}{number}{suffix}")
}

fn format_tokens(code: &str) -> Option<Vec<(char, bool)>> {
    let mut tokens = Vec::new();
    let mut raw = code.chars().peekable();
    let mut quoted = false;
    while let Some(ch) = raw.next() {
        match ch {
            '"' => quoted = !quoted,
            '\\' if !quoted => tokens.push((raw.next()?, true)),
            '*' | '_' if !quoted => {
                raw.next();
            }
            '[' if !quoted => {
                let block = raw.by_ref().take_while(|ch| *ch != ']').collect::<String>();
                if let Some(currency) = block.strip_prefix('$') {
                    tokens.extend(currency.split('-').next()?.chars().map(|ch| (ch, true)));
                } else if matches!(
                    block.to_ascii_lowercase().as_str(),
                    "h" | "hh" | "m" | "mm" | "s" | "ss"
                ) {
                    tokens.push(('[', false));
                    tokens.extend(block.chars().map(|ch| (ch, false)));
                    tokens.push((']', false));
                } else if block.starts_with(['<', '>', '=']) {
                    return None;
                }
            }
            _ => tokens.push((ch, quoted)),
        }
    }
    (!quoted).then_some(tokens)
}

fn format_date(value: f64, tokens: &[(char, bool)], lower: &str, is_1904: bool) -> Option<String> {
    use time::{Date, Duration, Month};
    let base = if is_1904 {
        Date::from_calendar_date(1904, Month::January, 1)
    } else {
        Date::from_calendar_date(1899, Month::December, 31)
    }
    .ok()?;
    if value > 3_000_000.0 {
        return None;
    }
    let precision = lower
        .split_once("s.")
        .map_or(0, |(_, rest)| {
            rest.chars().take_while(|ch| *ch == '0').count()
        })
        .min(6);
    let factor = 10_u64.pow(precision as u32);
    let ticks = (value * 86_400.0 * factor as f64).round() as u64;
    let day = (ticks / (86_400 * factor)) as i64;
    let date = base.checked_add(Duration::days(if !is_1904 && day >= 60 {
        day - 1
    } else {
        day
    }))?;
    let fake_leap_day = !is_1904 && day == 60;
    let seconds = ticks / factor % 86_400;
    let hour = seconds / 3600;
    let minute = seconds / 60 % 60;
    let second = seconds % 60;
    let am_pm = lower.contains("am/pm");
    let mut output = String::new();
    let mut i = 0;
    let mut previous = ' ';
    while i < tokens.len() {
        let (ch, literal) = tokens[i];
        if literal {
            output.push(ch);
            i += 1;
            continue;
        }
        let ch = ch.to_ascii_lowercase();
        if am_pm
            && ch == 'a'
            && tokens.get(i..i + 5).is_some_and(|part| {
                part.iter()
                    .map(|(ch, _)| ch.to_ascii_lowercase())
                    .eq("am/pm".chars())
            })
        {
            output.push_str(if hour < 12 { "AM" } else { "PM" });
            i += 5;
            continue;
        }
        if ch == '[' {
            let end = tokens[i + 1..].iter().position(|(ch, _)| *ch == ']')? + i + 1;
            let multiplier = match tokens[i + 1].0.to_ascii_lowercase() {
                'h' => 24.0,
                'm' => 1440.0,
                _ => 86_400.0,
            };
            output.push_str(&format!(
                "{:0width$}",
                (value * multiplier).floor() as u64,
                width = end - i - 1
            ));
            previous = tokens[i + 1].0.to_ascii_lowercase();
            i = end + 1;
            continue;
        }
        if ch == '.' && previous == 's' && precision > 0 {
            output.push_str(&format!(".{:0precision$}", ticks % factor));
            i += precision + 1;
            continue;
        }
        if !matches!(ch, 'y' | 'm' | 'd' | 'h' | 's') {
            output.push(tokens[i].0);
            i += 1;
            continue;
        }
        let width = tokens[i..]
            .iter()
            .take_while(|(next, literal)| !literal && next.eq_ignore_ascii_case(&ch))
            .count();
        let next_code = tokens[i + width..]
            .iter()
            .find(|(next, literal)| !literal && next.is_ascii_alphabetic())
            .map(|(ch, _)| ch.to_ascii_lowercase());
        let is_minute = ch == 'm' && (previous == 'h' || next_code == Some('s'));
        let number = match ch {
            'y' => {
                if width <= 2 {
                    date.year() as u64 % 100
                } else {
                    date.year() as u64
                }
            }
            'd' if width >= 3 => {
                let label = date.weekday().to_string();
                output.push_str(if width == 3 { &label[..3] } else { &label });
                i += width;
                previous = ch;
                continue;
            }
            'd' => {
                if fake_leap_day {
                    29
                } else {
                    u64::from(date.day())
                }
            }
            'h' => {
                if am_pm {
                    (hour + 11) % 12 + 1
                } else {
                    hour
                }
            }
            's' => second,
            'm' if is_minute => minute,
            'm' if width >= 3 => {
                let label = date.month().to_string();
                output.push_str(if width == 3 { &label[..3] } else { &label });
                i += width;
                previous = ch;
                continue;
            }
            _ => u64::from(u8::from(date.month())),
        };
        output.push_str(&format!("{number:0width$}", width = width.min(8)));
        previous = ch;
        i += width;
    }
    Some(output)
}

fn ods(path: &Path, sheet: Option<&str>, area: Region) -> Result<Table, ExtractError> {
    let mut archive = open(path)?;
    let xml = read_entry(&mut archive, "content.xml")?.ok_or(ExtractError::Malformed)?;
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut sheets = Vec::new();
    let mut depth = 0;
    loop {
        match reader.read_event().map_err(|_| ExtractError::Malformed)? {
            Event::Start(start) if start.local_name().as_ref() == b"table" => {
                if depth == 0 {
                    sheets.extend(attribute(&start, b"name"));
                }
                depth += 1;
            }
            Event::Empty(start) if depth == 0 && start.local_name().as_ref() == b"table" => {
                sheets.extend(attribute(&start, b"name"))
            }
            Event::End(end) if end.local_name().as_ref() == b"table" => depth -= 1,
            Event::Eof => break,
            _ => {}
        }
    }
    let mut table = Table::new(sheets, sheet, area)?;
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut depth = 0;
    let mut selected = false;
    let mut row = 1u32;
    let mut col = 1u32;
    let mut column_definition = 1u32;
    let mut repeated_rows = 1u32;
    let mut repeated_columns = 1u32;
    let mut row_span = 1u32;
    let mut col_span = 1u32;
    let mut in_paragraph = false;
    let mut annotations = 0usize;
    let mut text = String::new();
    let mut cached = String::new();
    loop {
        let event = reader.read_event().map_err(|_| ExtractError::Malformed)?;
        match &event {
            Event::Eof if annotations > 0 => return Err(ExtractError::Malformed),
            Event::Start(element) if element.local_name().as_ref() == b"annotation" => {
                annotations += 1;
            }
            Event::End(element) if element.local_name().as_ref() == b"annotation" => {
                annotations = annotations.saturating_sub(1);
                continue;
            }
            _ => {}
        }
        if annotations > 0 {
            continue;
        }
        let empty = matches!(event, Event::Empty(_));
        match event {
            Event::Start(event) | Event::Empty(event) => match event.local_name().as_ref() {
                b"table" => {
                    if depth == 0 {
                        selected =
                            attribute(&event, b"name").as_deref() == Some(&table.sheet) && !empty;
                    }
                    if !empty {
                        depth += 1;
                    }
                }
                b"table-column" if depth == 1 && selected => {
                    let end = column_definition.saturating_add(
                        number_at(&event, b"number-columns-repeated")
                            .unwrap_or(1)
                            .max(1),
                    );
                    if hidden(&event, b"visibility") {
                        table.hidden_columns.extend(
                            column_definition.max(area.left)
                                ..=end.saturating_sub(1).min(area.right),
                        );
                    }
                    column_definition = end;
                }
                b"table-row" if depth == 1 && selected => {
                    repeated_rows = number_at(&event, b"number-rows-repeated")
                        .unwrap_or(1)
                        .max(1);
                    if hidden(&event, b"visibility") {
                        table.hidden_rows.extend(
                            row.max(area.top)
                                ..=row.saturating_add(repeated_rows - 1).min(area.bottom),
                        );
                    }
                    col = 1;
                    if empty {
                        row = row.saturating_add(repeated_rows);
                    }
                }
                b"table-cell" | b"covered-table-cell" if depth == 1 && selected => {
                    repeated_columns = number_at(&event, b"number-columns-repeated")
                        .unwrap_or(1)
                        .max(1);
                    row_span = number_at(&event, b"number-rows-spanned")
                        .unwrap_or(1)
                        .max(1);
                    col_span = number_at(&event, b"number-columns-spanned")
                        .unwrap_or(1)
                        .max(1);
                    cached = [
                        b"date-value".as_slice(),
                        b"time-value",
                        b"boolean-value",
                        b"string-value",
                        b"value",
                    ]
                    .into_iter()
                    .find_map(|attr| attribute(&event, attr))
                    .unwrap_or_default();
                    text.clear();
                    if empty {
                        ods_cells(
                            &mut table,
                            area,
                            row,
                            col,
                            repeated_rows,
                            repeated_columns,
                            row_span,
                            col_span,
                            &cached,
                        );
                        col = col.saturating_add(repeated_columns);
                    }
                }
                b"p" | b"h" if depth == 1 && selected && !empty => {
                    if !text.is_empty() {
                        text.push('\n');
                    }
                    in_paragraph = true;
                }
                b"s" if in_paragraph => text.extend(std::iter::repeat_n(
                    ' ',
                    number_at(&event, b"c").unwrap_or(1).min(1000) as usize,
                )),
                b"tab" if in_paragraph => text.push('\t'),
                b"line-break" if in_paragraph => text.push('\n'),
                _ => {}
            },
            Event::End(end) => match end.local_name().as_ref() {
                b"table" => {
                    depth -= 1;
                    if depth == 0 && selected {
                        break;
                    }
                }
                b"p" | b"h" if depth == 1 && selected => in_paragraph = false,
                b"table-cell" | b"covered-table-cell" if depth == 1 && selected => {
                    let value = if text.is_empty() { &cached } else { &text };
                    ods_cells(
                        &mut table,
                        area,
                        row,
                        col,
                        repeated_rows,
                        repeated_columns,
                        row_span,
                        col_span,
                        value,
                    );
                    col = col.saturating_add(repeated_columns);
                }
                b"table-row" if depth == 1 && selected => row = row.saturating_add(repeated_rows),
                _ => {}
            },
            Event::Text(value) if in_paragraph && depth == 1 => {
                text.push_str(&value.decode().map_err(|_| ExtractError::Malformed)?)
            }
            Event::GeneralRef(value) if in_paragraph && depth == 1 => {
                push_reference(&mut text, &value)
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(table)
}

// One call per repeated ODS cell run; the arguments are the run's position and content.
#[allow(clippy::too_many_arguments)]
fn ods_cells(
    table: &mut Table,
    area: Region,
    row: u32,
    col: u32,
    rows: u32,
    columns: u32,
    row_span: u32,
    col_span: u32,
    value: &str,
) {
    let cells = Region {
        top: row,
        left: col,
        bottom: row.saturating_add(rows - 1),
        right: col.saturating_add(columns - 1),
    };
    if !value.is_empty() {
        table.note_used(cells.bottom, cells.right);
    }
    if let Some(visible) = area.intersect(cells) {
        for row in visible.top..=visible.bottom {
            for col in visible.left..=visible.right {
                table.set(area, row, col, value);
            }
        }
    }
    if row_span > 1 || col_span > 1 {
        // Only starts of a merged block overlapping the selection matter.
        for row in
            cells.top.max(area.top.saturating_sub(row_span - 1))..=cells.bottom.min(area.bottom)
        {
            for col in
                cells.left.max(area.left.saturating_sub(col_span - 1))..=cells.right.min(area.right)
            {
                table.add_merge(
                    area,
                    Region {
                        top: row,
                        left: col,
                        bottom: row.saturating_add(row_span - 1),
                        right: col.saturating_add(col_span - 1),
                    },
                );
                // Legal ODS does not repeat spanning cells inside the span.
                if col_span > 1 {
                    break;
                }
            }
            if row_span > 1 {
                break;
            }
        }
    }
}
