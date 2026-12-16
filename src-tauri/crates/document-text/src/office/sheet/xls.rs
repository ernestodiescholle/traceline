// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Calamine reads BIFF values and the cached results of formulas. Read the
//! workbook's display records separately for hidden rows/columns and styles.
//! Preflight the dense ranges Calamine allocates before handing over the file.
use super::{Region, Table, built_in_format, format_number};
use crate::ExtractError;
use calamine::{Data, Reader, Xls, open_workbook};
use std::{
    collections::HashMap,
    fs::File,
    io::{BufReader, Read},
    path::Path,
};

const MAX_WORKBOOK_BYTES: u64 = 16 * 1024 * 1024;
const MAX_DENSE_CELLS: u64 = 1_000_000;
type Result<T> = std::result::Result<T, ExtractError>;

fn u16_at(data: &[u8], offset: usize) -> Result<u16> {
    Ok(u16::from_le_bytes(
        data.get(offset..offset + 2)
            .ok_or(ExtractError::Malformed)?
            .try_into()
            .map_err(|_| ExtractError::Malformed)?,
    ))
}

fn u32_at(data: &[u8], offset: usize) -> Result<u32> {
    Ok(u32::from_le_bytes(
        data.get(offset..offset + 4)
            .ok_or(ExtractError::Malformed)?
            .try_into()
            .map_err(|_| ExtractError::Malformed)?,
    ))
}

fn records(mut data: &[u8]) -> impl Iterator<Item = Result<(u16, &[u8])>> {
    std::iter::from_fn(move || {
        if data.is_empty() {
            return None;
        }
        let record = (|| {
            let kind = u16_at(data, 0)?;
            let end = usize::from(u16_at(data, 2)?) + 4;
            let payload = data.get(4..end).ok_or(ExtractError::Malformed)?;
            data = &data[end..];
            Ok((kind, payload))
        })();
        if record.is_err() {
            data = &[];
        }
        Some(record)
    })
}

fn sheet_records(data: &[u8]) -> impl Iterator<Item = Result<(u16, &[u8])>> {
    records(data)
        .scan(0usize, |depth, record| match record {
            Ok((0x0809, _)) => {
                *depth += 1;
                Some(None)
            }
            Ok((0x000a, _)) if *depth <= 1 => None,
            Ok((0x000a, _)) => {
                *depth -= 1;
                Some(None)
            }
            Ok(_) if *depth > 1 => Some(None),
            _ => Some(Some(record)),
        })
        .flatten()
}

fn check_size(first_row: u32, first_col: u32, end_row: u32, end_col: u32) -> Result<u64> {
    if end_row < first_row || end_col < first_col || end_row > 65_536 || end_col > 256 {
        return Err(ExtractError::Malformed);
    }
    Ok(u64::from(end_row - first_row) * u64::from(end_col - first_col))
}

fn coordinates(record: u16, data: &[u8]) -> Result<Option<(u32, u32, u32)>> {
    let mul = record == 0x00bd;
    if !matches!(
        record,
        0x0006 | 0x0203..=0x0205 | 0x00d6 | 0x027e | 0x00fd | 0x00bd
    ) {
        return Ok(None);
    }
    let row = u32::from(u16_at(data, 0)?);
    let left = u32::from(u16_at(data, 2)?);
    let right = if mul {
        if data.len() < 12 || !(data.len() - 6).is_multiple_of(6) {
            return Err(ExtractError::Malformed);
        }
        let length = ((data.len() - 6) / 6) as u32;
        let right = u32::from(u16_at(data, data.len() - 2)?);
        if right.checked_sub(left) != Some(length - 1) {
            return Err(ExtractError::Malformed);
        }
        right
    } else {
        left
    };
    if right >= 256 {
        return Err(ExtractError::Malformed);
    }
    Ok(Some((row, left, right)))
}

fn preflight(bytes: &[u8], offsets: &[usize]) -> Result<()> {
    let mut total = 0;
    for offset in offsets {
        let (mut first_row, mut first_col, mut end_row, mut end_col) = (65_536, 256, 0, 0);
        let mut advertised = 0;
        for record in sheet_records(bytes.get(*offset..).ok_or(ExtractError::Malformed)?) {
            let (kind, data) = record?;
            if kind == 0x0200 {
                let dims = if data.len() == 10 {
                    (
                        u32::from(u16_at(data, 0)?),
                        u32::from(u16_at(data, 4)?),
                        u32::from(u16_at(data, 2)?),
                        u32::from(u16_at(data, 6)?),
                    )
                } else {
                    (
                        u32_at(data, 0)?,
                        u32::from(u16_at(data, 8)?),
                        u32_at(data, 4)?,
                        u32::from(u16_at(data, 10)?),
                    )
                };
                advertised = advertised.max(check_size(dims.0, dims.1, dims.2, dims.3)?);
            } else if let Some((row, left, right)) = coordinates(kind, data)? {
                first_row = first_row.min(row);
                first_col = first_col.min(left);
                end_row = end_row.max(row + 1);
                end_col = end_col.max(right + 1);
            }
        }
        let actual = if end_row > 0 {
            check_size(first_row, first_col, end_row, end_col)?
        } else {
            0
        };
        total += advertised.max(actual);
        if total > MAX_DENSE_CELLS {
            return Err(ExtractError::TooLarge);
        }
    }
    Ok(())
}

fn custom_format(data: &[u8]) -> Result<String> {
    let length = usize::from(u16_at(data, 2)?);
    let wide = data.get(4).ok_or(ExtractError::Malformed)? & 1 != 0;
    if wide {
        let content = data.get(5..5 + length * 2).ok_or(ExtractError::Malformed)?;
        Ok(String::from_utf16_lossy(
            &content
                .as_chunks::<2>()
                .0
                .iter()
                .map(|pair| u16::from_le_bytes(*pair))
                .collect::<Vec<_>>(),
        ))
    } else {
        Ok(data
            .get(5..5 + length)
            .ok_or(ExtractError::Malformed)?
            .iter()
            .map(|byte| char::from(*byte))
            .collect())
    }
}

pub(super) fn read(path: &Path, name: Option<&str>, area: Region) -> Result<Table> {
    if path.metadata()?.len() > MAX_WORKBOOK_BYTES || area.bottom > 65_536 || area.right > 256 {
        return Err(ExtractError::TooLarge);
    }
    let mut compound = cfb::open(path)?;
    let stream = if compound.is_stream("/Workbook") {
        "/Workbook"
    } else {
        "/Book"
    };
    let mut bytes = Vec::new();
    compound
        .open_stream(stream)?
        .take(MAX_WORKBOOK_BYTES + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() as u64 > MAX_WORKBOOK_BYTES {
        return Err(ExtractError::TooLarge);
    }
    let mut offsets = Vec::new();
    let mut styles = Vec::new();
    let mut custom_formats = HashMap::new();
    for record in records(&bytes) {
        let (kind, data) = record?;
        match kind {
            0x000a => break,
            0x0085 => offsets.push(u32_at(data, 0)? as usize),
            0x00e0 => styles.push(u32::from(u16_at(data, 2)?)),
            0x041e => {
                if let Ok(format) = custom_format(data) {
                    custom_formats.insert(u32::from(u16_at(data, 0)?), format);
                }
            }
            0x00fc if u32_at(data, 4)? > 500_000 => return Err(ExtractError::TooLarge),
            _ => {}
        }
    }
    if offsets.len() > 256 {
        return Err(ExtractError::TooLarge);
    }
    preflight(&bytes, &offsets)?;
    let mut workbook: Xls<BufReader<File>> = std::panic::catch_unwind(|| open_workbook(path))
        .map_err(|_| ExtractError::Malformed)?
        .map_err(|_| ExtractError::Malformed)?;
    let mut table = Table::new(workbook.sheet_names(), name, area)?;
    let sheet_index = table
        .sheets
        .iter()
        .position(|name| *name == table.sheet)
        .ok_or(ExtractError::Malformed)?;
    let offset = *offsets.get(sheet_index).ok_or(ExtractError::Malformed)?;
    let mut cell_formats = HashMap::new();
    for record in sheet_records(bytes.get(offset..).ok_or(ExtractError::Malformed)?) {
        let (kind, data) = record?;
        match kind {
            0x0208 if u16_at(data, 12)? & 0x20 != 0 => {
                let row = u32::from(u16_at(data, 0)?) + 1;
                if (area.top..=area.bottom).contains(&row) {
                    table.hidden_rows.insert(row);
                }
            }
            0x007d if u16_at(data, 8)? & 1 != 0 => {
                let start = u32::from(u16_at(data, 0)?) + 1;
                let end = u32::from(u16_at(data, 2)?) + 1;
                table
                    .hidden_columns
                    .extend(start.max(area.left)..=end.min(area.right));
            }
            _ => {
                if let Some((row, left, right)) = coordinates(kind, data)? {
                    for col in left..=right {
                        if area.contains(row + 1, col + 1) {
                            let offset = if kind == 0x00bd {
                                4 + 6 * (col - left) as usize
                            } else {
                                4
                            };
                            cell_formats.insert((row, col), usize::from(u16_at(data, offset)?));
                        }
                    }
                }
            }
        }
    }
    let range = workbook
        .worksheet_range(&table.sheet)
        .map_err(|_| ExtractError::Malformed)?;
    let is_1904 = workbook.has_1904_epoch();
    if let Some((first_row, first_col)) = range.start() {
        for (row, col, _) in range.used_cells() {
            table.note_used(first_row + row as u32 + 1, first_col + col as u32 + 1);
        }
    }
    for row in area.top..=area.bottom {
        for col in area.left..=area.right {
            let index = (row - 1, col - 1);
            let Some(data) = range.get_value(index) else {
                continue;
            };
            let code = cell_formats
                .get(&index)
                .and_then(|i| styles.get(*i))
                .map_or("", |id| {
                    custom_formats
                        .get(id)
                        .map_or_else(|| built_in_format(*id), String::as_str)
                });
            let value = match data {
                Data::Empty => continue,
                Data::Float(value) => format_number(&value.to_string(), code, is_1904),
                Data::Int(value) => format_number(&value.to_string(), code, is_1904),
                Data::DateTime(value) => format_number(&value.as_f64().to_string(), code, is_1904),
                Data::Bool(value) => (if *value { "WAHR" } else { "FALSCH" }).into(),
                other => other.to_string(),
            };
            table.set(area, row, col, &value);
        }
    }
    for merge in workbook
        .merge_cells_by_sheet_name(&table.sheet)
        .unwrap_or_default()
    {
        table.add_merge(
            area,
            Region {
                top: merge.start.0 + 1,
                left: merge.start.1 + 1,
                bottom: merge.end.0 + 1,
                right: merge.end.1 + 1,
            },
        );
    }
    Ok(table)
}
