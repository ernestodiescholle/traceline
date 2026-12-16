// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
use super::workspace_import::{valid_id, valid_name};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

const INVALID: &str = "Ungültige Arbeitsaufgaben oder Notizen. Originaldaten bleiben erhalten.";

/// `note` is the single note of v259–v261; since v262 notes are sections.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Desk {
    tasks: Vec<Task>,
    #[serde(default)]
    note: String,
    #[serde(default)]
    notes: Vec<Note>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Note {
    id: String,
    text: String,
    created_at: String,
    updated_at: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Task {
    id: String,
    text: String,
    #[serde(rename = "done")]
    _done: bool,
    due_date: String,
    case_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SavedDesk {
    name: String,
    desk: Desk,
}

fn valid_due_date(value: &str) -> bool {
    if value.is_empty() {
        return true;
    }
    let mut parts = value.split('-');
    let mut number = |width| {
        parts
            .next()
            .filter(|part| part.len() == width && part.bytes().all(|byte| byte.is_ascii_digit()))?
            .parse::<u32>()
            .ok()
    };
    let (Some(year), Some(month), Some(day)) = (number(4), number(2), number(2)) else {
        return false;
    };
    let leap = year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400));
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    parts.next().is_none() && year > 0 && (1..=days).contains(&day)
}

fn valid_note_text(text: &str) -> bool {
    text.encode_utf16().count() <= 4000
        && text
            .chars()
            .all(|ch| matches!(ch, '\t' | '\n') || !ch.is_control())
}

fn has_desk_text(text: &str) -> bool {
    !text
        .trim_matches(|ch: char| ch.is_whitespace() || ch == '\u{feff}')
        .is_empty()
}

/// Empty (a migrated v259–v261 note) or `YYYY-MM-DDTHH:MM:SS[.mmm]Z` as written by toISOString.
fn valid_timestamp(value: &str) -> bool {
    if value.is_empty() {
        return true;
    }
    let Some((date, time)) = value.split_once('T') else {
        return false;
    };
    let Some(time) = time.strip_suffix('Z') else {
        return false;
    };
    let (clock, millis) = time.split_once('.').unwrap_or((time, "000"));
    let parts: Vec<&str> = clock.split(':').collect();
    let number = |part: &str, max: u32| {
        part.len() == 2
            && part.bytes().all(|byte| byte.is_ascii_digit())
            && part.parse::<u32>().is_ok_and(|n| n <= max)
    };
    valid_due_date(date)
        && !date.is_empty()
        && parts.len() == 3
        && number(parts[0], 23)
        && number(parts[1], 59)
        && number(parts[2], 59)
        && millis.len() == 3
        && millis.bytes().all(|byte| byte.is_ascii_digit())
}

fn valid_desk(desk: Desk) -> bool {
    let mut ids = HashSet::new();
    let mut note_ids = HashSet::new();
    valid_note_text(&desk.note)
        && desk.notes.len() + usize::from(has_desk_text(&desk.note)) <= 200
        && desk.notes.into_iter().all(|note| {
            valid_id(&note.id)
                && note_ids.insert(note.id)
                && valid_note_text(&note.text)
                && has_desk_text(&note.text)
                && valid_timestamp(&note.created_at)
                && valid_timestamp(&note.updated_at)
        })
        && desk.tasks.len() <= 400
        && desk.tasks.into_iter().all(|task| {
            valid_id(&task.id)
                && ids.insert(task.id)
                && has_desk_text(&task.text)
                && task.text.encode_utf16().count() <= 300
                && !task.text.chars().any(char::is_control)
                && valid_due_date(&task.due_date)
                && (task.case_id.is_empty() || valid_id(&task.case_id))
        })
}

pub(super) fn validate_workspace(workspace: &Value) -> Result<(), String> {
    if let Some(raw) = workspace.get("desk").filter(|value| !value.is_null()) {
        if workspace["kind"] != "person"
            || !valid_desk(serde_json::from_value(raw.clone()).map_err(|_| INVALID)?)
        {
            return Err(INVALID.into());
        }
    }
    if let Some(raw) = workspace.get("savedDesks").filter(|value| !value.is_null()) {
        let entries = raw
            .as_array()
            .filter(|list| list.len() <= 1000)
            .ok_or(INVALID)?;
        if workspace["kind"] != "backup" {
            return Err(INVALID.into());
        }
        for raw in entries {
            let entry: SavedDesk = serde_json::from_value(raw.clone()).map_err(|_| INVALID)?;
            if !valid_name(&entry.name) || !valid_desk(entry.desk) {
                return Err(INVALID.into());
            }
        }
    }
    Ok(())
}

fn has_content(desk: &Value) -> bool {
    desk["tasks"]
        .as_array()
        .is_some_and(|tasks| !tasks.is_empty())
        || desk["note"].as_str().is_some_and(|note| !note.is_empty())
        || desk["notes"]
            .as_array()
            .is_some_and(|notes| !notes.is_empty())
}

fn any_desk(store: &Value, check: impl Fn(&Value) -> bool) -> bool {
    store["workspaces"].as_array().is_some_and(|list| {
        list.iter().any(|workspace| {
            check(&workspace["desk"])
                || workspace["savedDesks"]
                    .as_array()
                    .is_some_and(|entries| entries.iter().any(|entry| check(&entry["desk"])))
        })
    })
}

pub(super) fn requires_new_backup(store: &Value) -> bool {
    any_desk(store, has_content)
}

/// v259–v261 reject the `notes` field of a desk; such a backup needs a newer manifest.
pub(super) fn requires_note_sections_backup(store: &Value) -> bool {
    any_desk(store, |desk| desk.get("notes").is_some())
}

pub(super) struct ImportedCase {
    pub id: String,
    pub original_workspace: String,
}

/// A separate backup workspace retains personal entries under their source names.
/// A link must resolve inside its original workspace as well as this import.
pub(super) fn saved_desks(
    incoming: &Value,
    case_map: &HashMap<String, ImportedCase>,
) -> Vec<Value> {
    let Some(workspaces) = incoming["workspaces"].as_array() else {
        return Vec::new();
    };
    let mut entries = Vec::new();
    for workspace in workspaces {
        let start = entries.len();
        if has_content(&workspace["desk"]) {
            entries.push(json!({"name":workspace["name"],"desk":workspace["desk"]}));
        }
        if let Some(saved) = workspace["savedDesks"].as_array() {
            entries.extend(
                saved
                    .iter()
                    .filter(|entry| has_content(&entry["desk"]))
                    .cloned(),
            );
        }
        for entry in &mut entries[start..] {
            if let Some(tasks) = entry["desk"]["tasks"].as_array_mut() {
                for task in tasks {
                    task["caseId"] = task["caseId"]
                        .as_str()
                        .and_then(|id| case_map.get(id))
                        .filter(|case| workspace["id"] == case.original_workspace)
                        .map(|case| case.id.as_str())
                        .unwrap_or_default()
                        .into();
                }
            }
        }
    }
    entries
}
