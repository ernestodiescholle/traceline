// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Portable documentation skeletons and reusable checklist tasks in profiles.json.
use super::workspace_import::valid_id;
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashSet;

const INVALID: &str = "Ungültige oder zu große Vorgangsvorlagen. Originaldaten bleiben erhalten.";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Template {
    id: String,
    workspace_id: String,
    name: String,
    structure: Structure,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Structure {
    cards: Vec<Card>,
    connections: Vec<Connection>,
    groups: Vec<Group>,
    group_arrows: Vec<Arrow>,
    steps: Vec<Step>,
    arrows: Vec<Word>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Card {
    #[serde(rename = "type")]
    kind: String,
    title: String,
    x: f64,
    y: f64,
    step_kind: String,
    arrow_wording: String,
    parent: Option<usize>,
    from_side: String,
    to_side: String,
    tasks: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Connection {
    from: usize,
    to: usize,
    from_side: String,
    to_side: String,
    label: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Group {
    title: String,
    color: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    members: Vec<usize>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Arrow {
    from: usize,
    to: usize,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Step {
    id: String,
    label: String,
    color: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Word {
    id: String,
    label: String,
}

fn text(value: &str, limit: usize) -> bool {
    value.encode_utf16().count() <= limit && !value.chars().any(char::is_control)
}

fn point(value: f64) -> bool {
    value.is_finite() && value.abs() <= 10_000_000.0
}

fn color(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
}

fn side(value: &str) -> bool {
    matches!(value, "" | "left" | "right" | "top" | "bottom")
}

fn vocabulary<'a>(entries: impl Iterator<Item = (&'a str, &'a str)>) -> Option<HashSet<&'a str>> {
    let mut ids = HashSet::new();
    for (id, label) in entries {
        if ids.len() >= 500
            || !valid_id(id)
            || id.len() > 80
            || !ids.insert(id)
            || !text(label, 60)
            || label.trim().is_empty()
        {
            return None;
        }
    }
    Some(ids)
}

fn word(value: &str, ids: &HashSet<&str>) -> bool {
    text(value, 86)
        && value
            .strip_prefix("eigen:")
            .is_none_or(|id| ids.contains(id))
}

fn valid_structure(value: &Structure) -> bool {
    let Some(steps) = vocabulary(
        value
            .steps
            .iter()
            .map(|item| (item.id.as_str(), item.label.as_str())),
    ) else {
        return false;
    };
    let Some(arrows) = vocabulary(
        value
            .arrows
            .iter()
            .map(|item| (item.id.as_str(), item.label.as_str())),
    ) else {
        return false;
    };
    let is_card = |index| {
        value
            .cards
            .get(index)
            .is_some_and(|card: &Card| card.kind == "docCard")
    };
    let mut grouped = HashSet::new();
    value.cards.len() <= 500
        && value.groups.len() <= 200
        && value.connections.len() <= 2000
        && value.group_arrows.len() <= 1000
        && value.steps.iter().all(|item| color(&item.color))
        && value.cards.iter().enumerate().all(|(i, item)| {
            text(&item.title, 200)
                && point(item.x)
                && point(item.y)
                && word(&item.step_kind, &steps)
                && word(&item.arrow_wording, &arrows)
                && item.parent.is_none_or(|index| index != i && is_card(index))
                && side(&item.from_side)
                && side(&item.to_side)
                && match item.kind.as_str() {
                    "docCard" => item.tasks.is_empty(),
                    "todoCard" => {
                        item.parent.is_none()
                            && item.step_kind.is_empty()
                            && item.arrow_wording.is_empty()
                            && item.tasks.len() <= 200
                            && item.tasks.iter().all(|task| text(task, 500))
                    }
                    _ => false,
                }
        })
        && value.groups.iter().all(|group| {
            text(&group.title, 120)
                && color(&group.color)
                && [group.x, group.y, group.width, group.height]
                    .into_iter()
                    .all(point)
                && group.width >= 240.0
                && group.height >= 160.0
                && group
                    .members
                    .iter()
                    .all(|index| *index < value.cards.len() && grouped.insert(*index))
        })
        && value.connections.iter().all(|edge| {
            edge.from != edge.to
                && is_card(edge.from)
                && is_card(edge.to)
                && side(&edge.from_side)
                && side(&edge.to_side)
                && text(&edge.label, 200)
        })
        && value.group_arrows.iter().all(|edge| {
            is_card(edge.from)
                && value
                    .groups
                    .get(edge.to)
                    .is_some_and(|group| !group.members.contains(&edge.from))
        })
}

pub(super) fn validate_catalog(store: &Value) -> Result<(), String> {
    let Some(raw) = store.get("caseTemplates").filter(|value| !value.is_null()) else {
        return Ok(());
    };
    let list = raw
        .as_array()
        .filter(|list| list.len() <= 200)
        .ok_or(INVALID)?;
    if raw.to_string().encode_utf16().count() > 2_000_000 {
        return Err(INVALID.into());
    }
    let mut ids = HashSet::new();
    for raw in list {
        let item: Template = serde_json::from_value(raw.clone()).map_err(|_| INVALID)?;
        if !valid_id(&item.id)
            || !ids.insert(item.id)
            || !text(&item.name, 100)
            || item.name.is_empty()
            || item.name.trim() != item.name
            || (!item.workspace_id.is_empty()
                && !store["workspaces"]
                    .as_array()
                    .is_some_and(|list| list.iter().any(|entry| entry["id"] == item.workspace_id)))
            || !valid_structure(&item.structure)
        {
            return Err(INVALID.into());
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ChecklistTemplate {
    id: String,
    title: String,
    tasks: Vec<String>,
}

pub(super) fn validate_checklists(store: &Value) -> Result<(), String> {
    const ERROR: &str =
        "Ungültige oder zu große Checklisten-Vorlagen. Originaldaten bleiben erhalten.";
    let Some(raw) = store
        .get("checklistTemplates")
        .filter(|value| !value.is_null())
    else {
        return Ok(());
    };
    let list = raw
        .as_array()
        .filter(|list| list.len() <= 200)
        .ok_or(ERROR)?;
    if raw.to_string().encode_utf16().count() > 2_000_000 {
        return Err(ERROR.into());
    }
    let mut ids = HashSet::new();
    for raw in list {
        let item: ChecklistTemplate = serde_json::from_value(raw.clone()).map_err(|_| ERROR)?;
        if !valid_id(&item.id)
            || !ids.insert(item.id)
            || !text(&item.title, 200)
            || item.title.trim().is_empty()
            || item.tasks.len() > 500
            || !item.tasks.iter().all(|task| text(task, 2000))
        {
            return Err(ERROR.into());
        }
    }
    Ok(())
}

pub(super) fn merge_checklists(
    current: &mut Value,
    incoming: &Value,
    batch: &str,
) -> Result<(), String> {
    let Some(incoming) = incoming["checklistTemplates"]
        .as_array()
        .filter(|list| !list.is_empty())
    else {
        return Ok(());
    };
    let catalog = list_mut(current, "checklistTemplates")?;
    for (index, template) in incoming.iter().enumerate() {
        if catalog
            .iter()
            .any(|entry| entry["title"] == template["title"] && entry["tasks"] == template["tasks"])
        {
            continue;
        }
        let mut copy = template.clone();
        copy["id"] = format!("{batch}-checklist-{index}").into();
        catalog.push(copy);
    }
    Ok(())
}

#[test]
fn malformed_checklist_catalog_is_rejected() {
    let template = serde_json::json!({"id":"qa","title":"Recherche","tasks":["Aufgabe"]});
    let mut store = serde_json::json!({"checklistTemplates":[template]});
    assert!(validate_checklists(&store).is_ok());
    store["checklistTemplates"][0]["done"] = true.into();
    assert!(validate_checklists(&store).is_err());
    store["checklistTemplates"] = serde_json::json!([template, template]);
    assert!(validate_checklists(&store).is_err());
}

pub(super) fn move_templates(store: &mut Value, from: &str, destination: &str) {
    if let Some(list) = store.get_mut("caseTemplates").and_then(Value::as_array_mut) {
        for template in list.iter_mut().filter(|item| item["workspaceId"] == from) {
            template["workspaceId"] = destination.into();
        }
    }
}

#[cfg(test)]
pub(super) fn test_template(workspace: &str) -> Value {
    serde_json::json!({
        "id":"qa-vorlage","workspaceId":workspace,"name":"Synthetisches Gerüst",
        "structure":{"cards":[{"type":"docCard","title":"QA Anlass","x":0,"y":0,"stepKind":"","arrowWording":"",
            "parent":null,"fromSide":"","toSide":"","tasks":[]}],
            "connections":[],"groups":[],"groupArrows":[],"steps":[],"arrows":[]}
    })
}

fn valid_phrase_labels(value: &Value) -> bool {
    [("title", 80), ("category", 60)]
        .into_iter()
        .all(|(field, limit)| {
            value.get(field).is_none_or(|label| {
                label.as_str().is_some_and(|label| {
                    !label.is_empty()
                        && label == label.trim()
                        && text(label, limit)
                        && !label.chars().any(format_mark)
                })
            })
        })
}

pub(super) fn validate_profile_phrase_labels(store: &Value) -> Result<(), String> {
    if store["phrases"]
        .as_array()
        .is_some_and(|phrases| phrases.iter().any(|phrase| !valid_phrase_labels(phrase)))
    {
        return Err(
            "Ungültiger Titel oder ungültige Kategorie eines Formulierungsbausteins.".into(),
        );
    }
    Ok(())
}

fn format_mark(ch: char) -> bool {
    matches!(ch, '\u{061c}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')
}

fn valid_phrases(raw: &Value, labeled: bool) -> bool {
    let mut ids = HashSet::new();
    raw.as_array().is_some_and(|list| {
        list.len() <= 300
            && list.iter().all(|item| {
                item.as_object().is_some_and(|object| {
                    object.keys().all(|key| {
                        matches!(key.as_str(), "id" | "text")
                            || labeled && matches!(key.as_str(), "title" | "category")
                    })
                }) && valid_phrase_labels(item)
                    && item["id"]
                        .as_str()
                        .is_some_and(|id| valid_id(id) && ids.insert(id))
                    && item["text"].as_str().is_some_and(|value| {
                        !value.trim().is_empty()
                            && value.encode_utf16().count() <= 1000
                            && !value.chars().any(|ch| {
                                (ch.is_control() && !matches!(ch, '\t' | '\r' | '\n'))
                                    || format_mark(ch)
                            })
                    })
            })
    })
}

pub(super) fn validate_handover_extras(raw: &Value, labels: &Value) -> Result<(), String> {
    if raw.is_null() && labels.is_null() {
        return Ok(());
    }
    if !raw.as_object().is_some_and(|object| {
        object
            .keys()
            .all(|key| matches!(key.as_str(), "phrases" | "template"))
    }) {
        return Err(INVALID.into());
    }
    if !raw["template"].is_null() {
        let mut template = raw["template"].clone();
        let fields = template.as_object_mut().ok_or(INVALID)?;
        if fields.insert("workspaceId".into(), "".into()).is_some() {
            return Err(INVALID.into());
        }
        validate_catalog(&serde_json::json!({"caseTemplates":[template]}))?;
    }
    handover_phrases(&raw["phrases"], labels)?;
    Ok(())
}

fn handover_phrases(raw: &Value, labels: &Value) -> Result<Vec<Value>, String> {
    if !raw.is_null() && !valid_phrases(raw, false) {
        return Err(INVALID.into());
    }
    let mut phrases = raw.as_array().cloned().unwrap_or_default();
    if !labels.is_null() {
        let labels = labels
            .as_array()
            .filter(|list| list.len() <= phrases.len())
            .ok_or(INVALID)?;
        let mut ids = HashSet::new();
        for label in labels {
            let id = label["id"]
                .as_str()
                .filter(|id| ids.insert(*id))
                .ok_or(INVALID)?;
            let fields = label
                .as_object()
                .filter(|fields| {
                    fields.len() >= 2
                        && fields
                            .keys()
                            .all(|key| matches!(key.as_str(), "id" | "title" | "category"))
                })
                .ok_or(INVALID)?;
            if !valid_phrase_labels(label) {
                return Err(INVALID.into());
            }
            let phrase = phrases
                .iter_mut()
                .find(|phrase| phrase["id"] == id)
                .ok_or(INVALID)?;
            phrase.as_object_mut().ok_or(INVALID)?.extend(
                fields
                    .iter()
                    .filter(|(key, _)| *key != "id")
                    .map(|(key, value)| (key.clone(), value.clone())),
            );
        }
    }
    Ok(phrases)
}

fn same_phrase_payload(left: &Value, right: &Value) -> bool {
    ["text", "title", "category"]
        .into_iter()
        .all(|field| left[field] == right[field])
}

pub(super) fn apply_handover_plan(
    store: &mut Value,
    project: &mut Value,
    metadata: &Value,
    plan: &Value,
) -> Result<(), String> {
    project.as_object_mut().ok_or(INVALID)?.remove("templateId");
    if plan.is_null() {
        return Ok(());
    }
    let extras = &metadata["extras"];
    let template_id = plan["templateId"].as_str().ok_or(INVALID)?;
    if !template_id.is_empty() {
        if !valid_id(template_id) || extras["template"].is_null() {
            return Err(INVALID.into());
        }
        let workspace_id = project["workspaceId"].as_str().unwrap_or_default();
        let catalog = list_mut(store, "caseTemplates")?;
        if plan["template"].is_null() {
            if !catalog.iter().any(|item| {
                item["id"] == template_id
                    && item["workspaceId"] == workspace_id
                    && item["structure"] == extras["template"]["structure"]
            }) {
                return Err(INVALID.into());
            }
        } else {
            let template = &plan["template"];
            let name = template["name"].as_str().ok_or(INVALID)?.to_lowercase();
            if template["id"] != template_id
                || template["workspaceId"] != workspace_id
                || template["structure"] != extras["template"]["structure"]
                || catalog.iter().any(|item| {
                    item["id"] == template_id
                        || (item["workspaceId"] == template["workspaceId"]
                            && item["name"]
                                .as_str()
                                .is_some_and(|existing| existing.to_lowercase() == name))
                })
            {
                return Err(INVALID.into());
            }
            catalog.push(template.clone());
        }
        project["templateId"] = template_id.into();
    }
    if !valid_phrases(&plan["phrases"], true) {
        return Err(INVALID.into());
    }
    let selected = plan["phrases"].as_array().ok_or(INVALID)?;
    if !selected.is_empty() {
        let incoming = handover_phrases(&extras["phrases"], &metadata["phraseLabels"])?;
        let phrases = list_mut(store, "phrases")?;
        for item in selected {
            if !incoming
                .iter()
                .any(|phrase| same_phrase_payload(phrase, item))
            {
                return Err(INVALID.into());
            }
            if phrases.iter().any(|phrase| {
                same_phrase_payload(phrase, item)
                    || (item["title"].is_null()
                        && item["category"].is_null()
                        && phrase["text"] == item["text"])
            }) {
                continue;
            }
            if phrases.len() >= 300 || phrases.iter().any(|phrase| phrase["id"] == item["id"]) {
                return Err(INVALID.into());
            }
            phrases.push(item.clone());
        }
    }
    Ok(())
}

fn list_mut<'a>(store: &'a mut Value, key: &str) -> Result<&'a mut Vec<Value>, String> {
    let list = store
        .as_object_mut()
        .ok_or(INVALID)?
        .entry(key)
        .or_insert(serde_json::json!([]));
    if list.is_null() {
        *list = serde_json::json!([]);
    }
    list.as_array_mut().ok_or_else(|| INVALID.into())
}
