// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Publish a reviewed ZIP beside the current cases. Existing case directories
//! stay in place. The existing import marker commits the new cases and catalog.
use super::{
    backup, case_templates, normalize_case_mode, reject_links, validate_profile_store,
    validate_project, workspace_desk, write_json_atomic,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};

const JOURNAL: &str = "workspace-import-pending.json";

#[derive(Deserialize, Serialize)]
struct Journal {
    batch: String,
    ids: Vec<String>,
    had_profiles: bool,
    // Checksums of the catalog before and after this import. Journals written
    // up to 0.25.1 do not have them; their catalogs are compared by content.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    previous: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    next: Option<String>,
}

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

pub(super) fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 96
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

pub(super) fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.trim() == name
        && name.encode_utf16().count() <= 100
        && !name.chars().any(char::is_control)
}

pub(super) fn validate_registry(store: &Value) -> Result<(), String> {
    let Some(list) = store.get("workspaces").filter(|value| !value.is_null()) else {
        return Ok(());
    };
    let list = list
        .as_array()
        .filter(|list| list.len() <= 1000)
        .ok_or("Ungültige Arbeitsbereichsliste.")?;
    let mut ids = HashSet::new();
    for item in list {
        let color = item["color"].as_str().unwrap_or_default();
        if !item["id"]
            .as_str()
            .is_some_and(|id| valid_id(id) && ids.insert(id))
            || !item["name"].as_str().is_some_and(valid_name)
            || !matches!(item["kind"].as_str(), Some("person" | "backup"))
            || !(item["closed"].is_null()
                || item["closed"]
                    .as_bool()
                    .is_some_and(|closed| !closed || item["kind"].as_str() == Some("backup")))
            || color.len() != 7
            || !color.starts_with('#')
            || !color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
        {
            return Err("Ungültiger Arbeitsbereich.".into());
        }
        workspace_desk::validate_workspace(item)?;
    }
    Ok(())
}

fn transaction(base: &Path, batch: &str) -> PathBuf {
    base.join(format!(".workspace-{batch}"))
}

fn cases(root: &Path, batch: &str) -> PathBuf {
    root.join(".imports").join(format!("{batch}.json"))
}

pub(super) fn write(path: &Path, value: &impl Serialize) -> Result<(), String> {
    write_json_atomic(path, &serde_json::to_string(value).map_err(err)?)
}

const UNCLEAR: &str = "Ein unterbrochener ZIP-Import lässt sich nicht eindeutig zuordnen. Es wurde nichts verändert oder gelöscht.";

/// Every rename of an import and its recovery, so that tests can stop at each.
fn step(from: &Path, to: &Path) -> Result<(), String> {
    #[cfg(test)]
    tests::power()?;
    fs::rename(from, to).map_err(err)
}

/// A profile catalog found on disk. An unreadable or invalid one is no evidence.
struct Catalog {
    hash: String,
    value: Value,
}

fn checksum(path: &Path) -> Result<String, String> {
    Ok(format!(
        "{:x}",
        Sha256::digest(fs::read(path).map_err(err)?)
    ))
}

fn catalog(path: &Path) -> Result<Option<Catalog>, String> {
    reject_links(path)?;
    if !path.try_exists().map_err(err)? {
        return Ok(None);
    }
    let value = backup::read_json(path).map_err(|_| UNCLEAR)?;
    validate_profile_store(&value).map_err(|_| UNCLEAR)?;
    let hash = checksum(path)?;
    Ok(Some(Catalog { hash, value }))
}

fn ids_of<'a>(value: &'a Value, list: &str) -> HashSet<&'a str> {
    let list = value[list].as_array().into_iter().flatten();
    list.filter_map(|item| item["id"].as_str()).collect()
}

/// An import only ever appends to a catalog.
fn extends(new: &Value, old: &Value) -> bool {
    old.as_object().is_some_and(|old| {
        old.iter().all(|(key, before)| match before {
            Value::Null => true,
            Value::Array(list) => new[key]
                .as_array()
                .is_some_and(|new| list.iter().all(|item| new.contains(item))),
            _ => new[key] == *before,
        })
    })
}

/// What to do with an import that has no commit marker.
enum Outcome {
    /// The former catalog is active; only cases have to go back. False if the
    /// staged catalog still has something else than this one and the import.
    Active(bool),
    /// Put the former catalog back.
    Restore,
    /// There was no catalog before; take the new one away again.
    Remove,
    /// The former catalog is lost, but everything imported has arrived.
    Finish,
}

pub(super) fn recover(base: &Path) -> Result<(), String> {
    #[cfg(test)]
    tests::power()?;
    let path = base.join(JOURNAL);
    reject_links(&path)?;
    if !path.try_exists().map_err(err)? {
        return Ok(());
    }
    let journal: Journal = serde_json::from_value(backup::read_json(&path)?).map_err(err)?;
    let batch = journal.batch.as_str();
    if !batch.starts_with("import-") || !valid_id(batch) || !own_ids(batch, &journal.ids) {
        return Err("Ungültiges Journal des ZIP-Imports.".into());
    }
    let stage = transaction(base, batch);
    let root = base.join("Vorgaenge");
    let commit = cases(&root, batch);
    reject_links(&stage)?;
    reject_links(&commit)?;
    let disposable = if commit.try_exists().map_err(err)? {
        check_committed(base, &stage, &root, &commit, &journal)?
    } else {
        undo_or_finish(base, &stage, &root, &commit, journal)?
    };
    backup::sync_dir(base)?;
    #[cfg(test)]
    tests::power()?;
    fs::remove_file(path).map_err(err)?;
    backup::sync_dir(base)?;
    if disposable && known_staging_layout(&stage) {
        let _ = fs::remove_dir_all(stage);
    }
    Ok(())
}

// A misplaced case or another backup next to the expected files is not ours
// to delete. Staged cases themselves were checked before the first move.
fn known_staging_layout(stage: &Path) -> bool {
    fn known(directory: &Path, child: &str, files: &[&str]) -> bool {
        fs::read_dir(directory).is_ok_and(|mut entries| {
            entries.all(|entry| {
                let Ok(entry) = entry else { return false };
                let Ok(kind) = entry.file_type() else {
                    return false;
                };
                let name = entry.file_name();
                if kind.is_dir() {
                    name == child
                } else {
                    kind.is_file() && name.to_str().is_some_and(|name| files.contains(&name))
                }
            })
        })
    }
    known(
        stage,
        "incoming",
        &[
            "commit.json",
            "commit.json.bak",
            "previous-profiles.json",
            "next-profiles.json",
            "aborted-profiles.json",
        ],
    ) && known(&stage.join("incoming"), "Vorgaenge", &["profiles.json"])
}

/// Distinct ids of this import. Up to 0.25.1 they were sorted as text
/// ("case-10" before "case-2"), so the order means nothing.
fn own_ids(batch: &str, ids: &[String]) -> bool {
    let found: HashSet<_> = ids.iter().collect();
    ids.len() <= 500
        && found.len() == ids.len()
        && ids
            .iter()
            .all(|id| (0..500).any(|index| *id == case_id(batch, index)))
}

/// Exactly the ids 0..n, in any order.
fn complete(batch: &str, ids: &[String]) -> bool {
    let found: HashSet<_> = ids.iter().cloned().collect();
    own_ids(batch, ids) && (0..ids.len()).all(|index| found.contains(&case_id(batch, index)))
}

fn same_ids(left: &[String], right: &[String]) -> bool {
    left.iter().collect::<HashSet<_>>() == right.iter().collect::<HashSet<_>>()
}

/// Folders of this import below a directory, whatever any list says.
fn folders(directory: &Path, batch: &str, staging: bool) -> Result<HashSet<String>, String> {
    reject_links(directory)?;
    let mut found = HashSet::new();
    if directory.try_exists().map_err(err)? {
        let prefix = format!("{batch}-case-");
        for entry in fs::read_dir(directory).map_err(err)? {
            let name = entry.map_err(err)?.file_name();
            if let Some(id) = name.to_str().filter(|name| name.starts_with(&prefix)) {
                found.insert(id.to_owned());
            } else if staging {
                // Cleanup removes the entire staging tree. Never discard unknown entries.
                return Err(UNCLEAR.into());
            }
        }
    }
    Ok(found)
}

fn checked_project(directory: &Path, id: &str) -> Result<Value, String> {
    let path = directory.join("project.json");
    let project = backup::read_json(&path).map_err(|_| UNCLEAR)?;
    validate_project(&project, id).map_err(|_| UNCLEAR)?;
    Ok(project)
}

/// The import is committed. Says whether the staging folder is disposable: it
/// may still hold the last copy of a case or catalog, then nothing is removed.
fn check_committed(
    base: &Path,
    stage: &Path,
    root: &Path,
    commit: &Path,
    journal: &Journal,
) -> Result<bool, String> {
    let batch = journal.batch.as_str();
    let ids: Vec<String> = serde_json::from_value(backup::read_json(commit)?).map_err(err)?;
    if !complete(batch, &ids) || !same_ids(&ids, &journal.ids) {
        return Err("Ungültiger Abschluss des ZIP-Imports.".into());
    }
    // A listed case may be gone: a store that 0.25.1 refused to reopen stayed
    // usable until it was closed. A case still waiting here never arrived.
    let active = catalog(&base.join("profiles.json"))?.ok_or(UNCLEAR)?;
    if !folders(&stage.join("incoming/Vorgaenge"), batch, true)?.is_empty()
        || ["next-profiles.json", "aborted-profiles.json"]
            .iter()
            .any(|name| stage.join(name).exists())
    {
        return Err(UNCLEAR.into());
    }
    // The catalog has to be the one these cases came with.
    let workspaces = ids_of(&active.value, "workspaces");
    for id in folders(root, batch, false)? {
        let directory = root.join(&id);
        reject_links(&directory)?;
        let marker = backup::read_json(&directory.join("import.json")).map_err(|_| UNCLEAR)?;
        let project = checked_project(&directory, &id)?;
        let workspace = project["workspaceId"].as_str().unwrap_or_default();
        if !ids.contains(&id)
            || marker != batch
            || !(workspace.is_empty() || workspaces.contains(workspace))
        {
            return Err(UNCLEAR.into());
        }
    }
    // The former catalog is only superseded if the active one has its profiles.
    let previous = stage.join("previous-profiles.json");
    if !previous.try_exists().map_err(err)? {
        return Ok(true);
    }
    Ok(catalog(&previous)
        .ok()
        .flatten()
        .is_some_and(|previous| extends(&active.value, &previous.value)))
}

/// No commit marker: return to the previous state. All evidence is read and
/// compared before the first rename; a contradiction leaves everything as is.
/// Says whether the staging folder is disposable afterwards.
fn undo_or_finish(
    base: &Path,
    stage: &Path,
    root: &Path,
    commit: &Path,
    mut journal: Journal,
) -> Result<bool, String> {
    let batch = journal.batch.clone();
    let prepared_path = stage.join("commit.json");
    reject_links(&prepared_path)?;
    let prepared: Option<Vec<String>> = if prepared_path.try_exists().map_err(err)? {
        Some(serde_json::from_value(backup::read_json(&prepared_path)?).map_err(|_| UNCLEAR)?)
    } else {
        None
    };
    // A store refused by 0.25.1 stayed usable until it was closed, also for a
    // full restore. That replaces all cases and the catalog, but not this
    // journal: nothing here belongs to the import any more.
    let incoming = stage.join("incoming/Vorgaenge");
    let waiting = folders(&incoming, &batch, true)?;
    let mut unfinished = prepared.is_some() || !waiting.is_empty() || journal.ids.is_empty();
    let arrived = folders(root, &batch, false)?;
    for id in &arrived {
        let marker = root.join(id).join("import.json");
        reject_links(&marker)?;
        unfinished |= marker.try_exists().map_err(err)?;
    }
    let profiles = base.join("profiles.json");
    let active = catalog(&profiles)?;
    if !unfinished && active.is_some() {
        return Ok(false);
    }
    // Every rollback needs this directory before the catalog may be moved.
    if !incoming.is_dir() {
        return Err(UNCLEAR.into());
    }
    // Each list has to be sound by itself. Only then may they complement each
    // other and the folders on disk, which are independent of both.
    if prepared.as_ref().is_some_and(|ids| !own_ids(&batch, ids)) {
        return Err(UNCLEAR.into());
    }
    let mut ids: HashSet<String> = journal.ids.iter().cloned().collect();
    ids.extend(prepared.iter().flatten().cloned());
    ids.extend(arrived);
    ids.extend(waiting);
    let ids: Vec<_> = ids.into_iter().collect();
    if !complete(&batch, &ids) {
        return Err(UNCLEAR.into());
    }
    let mut published = Vec::new();
    let mut projects = Vec::new();
    for id in &ids {
        let (live, staged) = (root.join(id), incoming.join(id));
        reject_links(&live)?;
        reject_links(&staged)?;
        let (arrived, waiting) = (
            live.try_exists().map_err(err)?,
            staged.try_exists().map_err(err)?,
        );
        let directory = match (arrived, waiting) {
            (true, false) => &live,
            (false, true) => &staged,
            (false, false) => continue,
            (true, true) => return Err(UNCLEAR.into()),
        };
        let marker = backup::read_json(&directory.join("import.json")).map_err(|_| UNCLEAR)?;
        if marker != batch {
            return Err(UNCLEAR.into());
        }
        projects.push(checked_project(directory, id)?);
        if arrived {
            published.push((live, staged));
        }
    }
    let everything_arrived =
        published.len() == ids.len() && prepared.as_ref().is_some_and(|list| same_ids(list, &ids));
    let previous = stage.join("previous-profiles.json");
    let aborted = stage.join("aborted-profiles.json");
    match outcome(
        &journal,
        [
            active,
            catalog(&previous)?,
            catalog(&stage.join("next-profiles.json"))?,
            catalog(&aborted)?,
        ],
        &projects,
        everything_arrived,
    )? {
        Outcome::Finish => {
            // The journal first: a stop between both writes then meets two
            // lists that agree, whatever the journal had missed before.
            journal.ids = prepared.ok_or(UNCLEAR)?;
            #[cfg(test)]
            tests::power()?;
            write(&base.join(JOURNAL), &journal)?;
            step(&prepared_path, commit)?;
            backup::sync_dir(commit.parent().ok_or("Importordner fehlt")?)?;
            return Ok(true);
        }
        Outcome::Active(superseded) => unfinished &= superseded,
        Outcome::Remove => {
            if profiles.try_exists().map_err(err)? {
                step(&profiles, &aborted)?;
            }
        }
        Outcome::Restore => {
            if profiles.try_exists().map_err(err)? {
                step(&profiles, &aborted)?;
            }
            step(&previous, &profiles)?;
        }
    }
    for (live, staged) in published {
        step(&live, &staged)?;
    }
    backup::sync_dir(root)?;
    backup::sync_dir(&incoming)?;
    backup::sync_dir(stage)?;
    Ok(unfinished)
}

/// Which catalog is the former one? Only the states an import or its rollback
/// passes through are accepted; what the files contain decides, not their name.
fn outcome(
    journal: &Journal,
    [active, previous, next, aborted]: [Option<Catalog>; 4],
    projects: &[Value],
    everything_arrived: bool,
) -> Result<Outcome, String> {
    let batch = journal.batch.as_str();
    let used = |field: &str| -> HashSet<&str> {
        projects
            .iter()
            .filter_map(|project| match field {
                "profiles" => project["case"]["reportProfileId"].as_str(),
                _ => project["workspaceId"].as_str(),
            })
            .filter(|id| !id.is_empty())
            .collect()
    };
    let imported = |id: &str| id == batch || id.starts_with(&format!("{batch}-"));
    let is_new = |found: &Catalog| match &journal.next {
        Some(hash) => found.hash == *hash,
        None => ids_of(&found.value, "workspaces").contains(batch),
    };
    // The new catalog is the former one and what this import added to it.
    let explains = |old: &Catalog, new: &Catalog| {
        let mut lists = ["profiles", "workspaces"].iter();
        extends(&new.value, &old.value)
            && lists.all(|list| {
                let (old, used) = (ids_of(&old.value, list), used(list));
                let mut new = ids_of(&new.value, list).into_iter();
                new.all(|id| old.contains(id) || imported(id) || used.contains(id))
            })
    };
    // Before the active catalog is replaced both have to be proven.
    let replaces = |old: &Catalog, new: &Catalog| match (&journal.previous, &journal.next) {
        (Some(before), Some(after)) => old.hash == *before && new.hash == *after,
        _ => !is_new(old) && explains(old, new),
    };
    let nothing = Catalog {
        hash: String::new(),
        value: json!({"profiles":[]}),
    };
    let had_profiles = journal.had_profiles || journal.previous.is_some();
    let started_empty = |new: &Catalog| !had_profiles && explains(&nothing, new);
    let decision = match (&active, &previous, &next, &aborted) {
        (Some(old), None, Some(new), None) | (Some(old), None, None, Some(new)) => {
            (!is_new(old)).then(|| Outcome::Active(explains(old, new)))
        }
        (None, Some(old), Some(new), None)
        | (None, Some(old), None, Some(new))
        | (Some(new), Some(old), None, None) => replaces(old, new).then_some(Outcome::Restore),
        (None, Some(old), None, None) => (!is_new(old)
            && journal
                .previous
                .as_ref()
                .is_none_or(|hash| old.hash == *hash))
        .then_some(Outcome::Restore),
        (Some(found), None, None, None) if !is_new(found) => match &journal.previous {
            Some(hash) => (found.hash == *hash).then_some(Outcome::Active(true)),
            // Undoing only takes the imported cases back; this catalog stays.
            None => Some(Outcome::Active(true)),
        },
        (Some(new), None, None, None) if started_empty(new) => Some(Outcome::Remove),
        (Some(new), None, None, None) => {
            let known = |list: &str| used(list).is_subset(&ids_of(&new.value, list));
            (everything_arrived && known("profiles") && known("workspaces"))
                .then_some(Outcome::Finish)
        }
        (None, None, Some(new), None) | (None, None, None, Some(new)) => {
            started_empty(new).then_some(Outcome::Remove)
        }
        _ => None,
    };
    decision.ok_or_else(|| UNCLEAR.into())
}

pub(super) fn case_id(batch: &str, index: usize) -> String {
    format!("{batch}-case-{index}")
}

fn append_catalog(
    current: &mut Value,
    incoming: &Value,
    workspace: &Value,
    batch: &str,
) -> Result<HashMap<String, String>, String> {
    let registry = current
        .as_object_mut()
        .ok_or("Profilbestand fehlt")?
        .entry("workspaces")
        .or_insert(json!([]));
    if registry.is_null() {
        *registry = json!([]);
    }
    registry
        .as_array_mut()
        .ok_or("Arbeitsbereichsliste fehlt")?
        .push(workspace.clone());
    let destination = current["profiles"]
        .as_array_mut()
        .ok_or("Profilbestand fehlt")?;
    let mut names: HashSet<String> = destination
        .iter()
        .filter_map(|profile| profile["name"].as_str().map(str::to_lowercase))
        .collect();
    let mut id_map = HashMap::new();
    for (index, profile) in incoming["profiles"]
        .as_array()
        .ok_or("Profilbestand der ZIP fehlt")?
        .iter()
        .enumerate()
    {
        let old_id = profile["id"].as_str().ok_or("Profil-ID fehlt")?;
        let id = format!("{batch}-profile-{index}");
        let label = format!(
            "{} – {}",
            profile["name"].as_str().unwrap_or("Berichtsprofil"),
            workspace["name"]
                .as_str()
                .ok_or("Arbeitsbereichsname fehlt")?
        );
        let mut name = label.clone();
        let mut suffix = 2;
        while !names.insert(name.to_lowercase()) {
            name = format!("{label} ({suffix})");
            suffix += 1;
        }
        let mut added = profile.clone();
        added["id"] = json!(id);
        added["name"] = json!(name);
        destination.push(added);
        id_map.insert(old_id.to_owned(), id);
    }
    validate_profile_store(current)?;
    Ok(id_map)
}

fn stage_cases(
    stage: &Path,
    root: &Path,
    batch: &str,
    workspace_id: &str,
    profiles: &HashMap<String, String>,
) -> Result<HashMap<String, workspace_desk::ImportedCase>, String> {
    let incoming = stage.join("incoming/Vorgaenge");
    let mut source = fs::read_dir(&incoming)
        .map_err(err)?
        .map(|entry| entry.map(|item| item.path()))
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    source.sort();
    let mut case_map = HashMap::with_capacity(source.len());
    for (index, directory) in source.into_iter().enumerate() {
        let id = case_id(batch, index);
        for target in [root.join(&id), incoming.join(&id)] {
            reject_links(&target)?;
            if target.try_exists().map_err(err)? {
                return Err("Vorgangs-ID bereits belegt".into());
            }
        }
        let mut project = backup::read_json(&directory.join("project.json"))?;
        let original_id = project["id"]
            .as_str()
            .ok_or("Vorgangs-ID fehlt")?
            .to_owned();
        let original_workspace = project["workspaceId"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        normalize_case_mode(&mut project);
        project["id"] = json!(id);
        project["workspaceId"] = json!(workspace_id);
        if let Some(old) = project["case"]["reportProfileId"]
            .as_str()
            .filter(|id| !id.is_empty())
        {
            project["case"]["reportProfileId"] =
                json!(profiles.get(old).ok_or("Berichtsprofil fehlt")?);
        }
        validate_project(&project, &id)?;
        write(&directory.join("project.json"), &project)?;
        write(&directory.join("import.json"), &batch)?;
        fs::rename(directory, incoming.join(&id)).map_err(err)?;
        case_map.insert(
            original_id,
            workspace_desk::ImportedCase {
                id,
                original_workspace,
            },
        );
    }
    backup::sync_dir(&incoming)?;
    Ok(case_map)
}

fn unique_workspace_name(store: &Value, name: &str) -> String {
    let used = |label: &str| {
        let label = label.to_lowercase();
        label == "bisherige vorgänge"
            || store["workspaces"].as_array().is_some_and(|workspaces| {
                workspaces.iter().any(|item| {
                    item["name"]
                        .as_str()
                        .is_some_and(|name| name.to_lowercase() == label)
                })
            })
    };
    let mut label = name.to_owned();
    let mut number = 2;
    while used(&label) {
        let suffix = format!(" ({number})");
        let mut room = 100 - suffix.len();
        let stem: String = name
            .chars()
            .take_while(|ch| {
                let width = ch.len_utf16();
                if width > room {
                    return false;
                }
                room -= width;
                true
            })
            .collect();
        label = format!("{}{suffix}", stem.trim_end());
        number += 1;
    }
    label
}

pub(super) fn import(
    base: &Path,
    archive: &Path,
    known: &[String],
    fingerprint: &str,
    name: &str,
) -> Result<Value, String> {
    if !valid_name(name) || fingerprint.len() != 64 {
        return Err("Arbeitsbereichsname oder ZIP-Vorschau fehlt.".into());
    }
    publish_import(base, |stage, root, batch, current| {
        backup::extract(archive, &stage.join("incoming"), known, Some(fingerprint))?;
        let mut workspace = json!({"id":batch,"name":name,"color":"#546787","kind":"backup"});
        workspace["name"] = json!(unique_workspace_name(current, name));
        let incoming = backup::read_json(&stage.join("incoming/profiles.json"))?;
        case_templates::merge_checklists(current, &incoming, batch)?;
        let profiles = append_catalog(current, &incoming, &workspace, batch)?;
        let case_map = stage_cases(stage, root, batch, batch, &profiles)?;
        let saved = workspace_desk::saved_desks(&incoming, &case_map);
        if !saved.is_empty() {
            workspace["savedDesks"] = json!(saved);
            let added = current["workspaces"]
                .as_array_mut()
                .and_then(|list| list.last_mut())
                .ok_or("Importierter Arbeitsbereich fehlt")?;
            *added = workspace.clone();
        }
        let count = case_map.len();
        let ids = (0..count).map(|index| case_id(batch, index)).collect();
        Ok((ids, json!({"workspace":workspace,"cases":count})))
    })
}

pub(super) fn publish_import(
    base: &Path,
    prepare: impl FnOnce(&Path, &Path, &str, &mut Value) -> Result<(Vec<String>, Value), String>,
) -> Result<Value, String> {
    recover(base)?;
    let root = base.join("Vorgaenge");
    let active_profiles = base.join("profiles.json");
    reject_links(&root)?;
    reject_links(&active_profiles)?;
    let batch = backup::id()?.replacen("restore-", "import-", 1);
    let stage = transaction(base, &batch);
    let commit = cases(&root, &batch);
    reject_links(&commit)?;
    let commits = commit.parent().ok_or("Importordner fehlt")?;
    fs::create_dir_all(commits).map_err(err)?;
    fs::create_dir(&stage).map_err(err)?;
    let preparation = (|| {
        let had_profiles = active_profiles.try_exists().map_err(err)?;
        let mut current = if had_profiles {
            backup::read_json(&active_profiles)?
        } else {
            json!({"version":2,"profiles":[]})
        };
        validate_profile_store(&current)?;
        let previous = if had_profiles {
            Some(checksum(&active_profiles)?)
        } else {
            None
        };
        let (ids, result) = prepare(&stage, &root, &batch, &mut current)?;
        validate_profile_store(&current)?;
        write(&stage.join("next-profiles.json"), &current)?;
        let next = checksum(&stage.join("next-profiles.json"))?;
        write(&stage.join("commit.json"), &ids)?;
        backup::sync_dir(&stage)?;
        backup::sync_dir(&root)?;
        backup::invalidate_frontend_cache(base)?;
        let journal = Journal {
            batch: batch.clone(),
            ids,
            had_profiles,
            previous,
            next: Some(next),
        };
        write(&base.join(JOURNAL), &journal)?;
        Ok::<_, String>((journal, result))
    })();
    let (journal, result) = match preparation {
        Ok(journal) => journal,
        Err(error) => {
            // An I/O error during an atomic journal write can follow its rename.
            if base.join(JOURNAL).try_exists().map_err(err)? {
                recover(base)?;
            } else {
                let _ = fs::remove_dir_all(&stage);
            }
            return Err(error);
        }
    };
    let published = (|| {
        for id in &journal.ids {
            step(&stage.join("incoming/Vorgaenge").join(id), &root.join(id))?;
        }
        backup::sync_dir(&root)?;
        if journal.had_profiles {
            step(&active_profiles, &stage.join("previous-profiles.json"))?;
        }
        step(&stage.join("next-profiles.json"), &active_profiles)?;
        backup::sync_dir(&stage)?;
        backup::sync_dir(base)?;
        step(&stage.join("commit.json"), &commit)?;
        backup::sync_dir(commits)
    })();
    recover(base)?;
    published?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io;

    struct Store(PathBuf);
    impl Store {
        fn new() -> Self {
            let base = fs::canonicalize(std::env::temp_dir())
                .unwrap()
                .join(backup::id().unwrap());
            fs::create_dir_all(base.join("Vorgaenge")).unwrap();
            Self(base)
        }
        fn root(&self) -> PathBuf {
            self.0.join("Vorgaenge")
        }
    }
    impl Drop for Store {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn only_backup_workspaces_can_be_closed() {
        let mut registry = json!({"workspaces":[{"id":"qa","name":"Sicherung QA","color":"#546787","kind":"backup","closed":true}]});
        assert!(validate_registry(&registry).is_ok());
        registry["workspaces"][0]["kind"] = json!("person");
        assert!(validate_registry(&registry).is_err());
        registry["workspaces"][0]["closed"] = json!(false);
        assert!(validate_registry(&registry).is_ok());
        registry["workspaces"][0]["closed"] = json!("true");
        assert!(validate_registry(&registry).is_err());
    }

    fn fixture(store: &Store, label: &str) -> (Value, Value) {
        let profiles = json!({"version":2,"defaultProfileId":"same-profile","profiles":[{"id":"same-profile","name":"QA-Profil","values":{"organization":label}}]});
        let directory = store.root().join("same-case");
        fs::create_dir_all(directory.join("Belege")).unwrap();
        fs::create_dir_all(directory.join("Exporte")).unwrap();
        fs::write(directory.join("Belege/qa.txt"), label).unwrap();
        fs::write(directory.join("Exporte/qa.pdf"), label).unwrap();
        let project = json!({"id":"same-case","version":6,"case":{"caseNumber":"QA","subject":label,"reportProfileId":"same-profile"},"modules":[
            {"id":"person", "type":"person", "values":{"name":"QA"}, "images":[], "attachments":[
                {"id":"qa-file","storageRef":{"kind":"desktop-file","path":"Belege/qa.txt"}}
            ]}
        ],"canvas":{}});
        write(&directory.join("project.json"), &project).unwrap();
        write(&store.0.join("profiles.json"), &profiles).unwrap();
        (project, profiles)
    }

    #[test]
    fn zip_becomes_separate_workspace_with_original_cases_profiles_and_files_intact() {
        let current = Store::new();
        let (prior_case, prior_profiles) = fixture(&current, "Bestehend");
        let source = Store::new();
        let (mut legacy_case, source_profiles) = fixture(&source, "Aus der ZIP");
        legacy_case["mode"] = json!("documentation");
        write(&source.root().join("same-case/project.json"), &legacy_case).unwrap();
        let out = Store::new();
        let zip = out.0.join("legacy.zip");
        let types = ["person".into()];
        backup::create(&source.0, &zip, &source_profiles.to_string(), &types).unwrap();
        let preview = backup::preview(&current.0, &zip).unwrap();
        let fp = preview["fingerprint"].as_str().unwrap();
        let result = import(&current.0, &zip, &types, fp, "Sicherung QA").unwrap();
        let duplicate = import(&current.0, &zip, &types, fp, "Sicherung QA").unwrap();
        assert_ne!(result["workspace"]["id"], duplicate["workspace"]["id"]);
        assert_eq!(duplicate["workspace"]["name"], "Sicherung QA (2)");
        let batch = result["workspace"]["id"].as_str().unwrap();
        let directory = current.root().join(case_id(batch, 0));
        assert!(super::super::import_is_committed(&current.root(), &directory).unwrap());
        let imported = backup::read_json(&directory.join("project.json")).unwrap();
        assert_eq!(imported["workspaceId"], batch);
        assert_eq!(imported["mode"], "documentationReport");
        assert_ne!(imported["id"], prior_case["id"]);
        assert_ne!(
            imported["case"]["reportProfileId"],
            prior_case["case"]["reportProfileId"]
        );
        assert_eq!(
            fs::read(directory.join("Belege/qa.txt")).unwrap(),
            b"Aus der ZIP"
        );
        assert_eq!(
            fs::read(directory.join("Exporte/qa.pdf")).unwrap(),
            b"Aus der ZIP"
        );
        assert_eq!(
            backup::read_json(&current.root().join("same-case/project.json")).unwrap(),
            prior_case
        );
        let catalog = backup::read_json(&current.0.join("profiles.json")).unwrap();
        assert_eq!(catalog["profiles"][0], prior_profiles["profiles"][0]);
        assert_eq!(
            catalog["defaultProfileId"],
            prior_profiles["defaultProfileId"]
        );
        assert_eq!(catalog["workspaces"][0], result["workspace"]);
        assert_eq!(catalog["workspaces"].as_array().unwrap().len(), 2);
        let new_zip = out.0.join("with-workspaces.zip");
        backup::create(&current.0, &new_zip, &catalog.to_string(), &types).unwrap();
        let extracted = out.0.join("checked");
        assert_eq!(
            backup::extract(&new_zip, &extracted, &types, None).unwrap(),
            3
        );
        assert_eq!(
            backup::read_json(&extracted.join("profiles.json")).unwrap()["workspaces"],
            catalog["workspaces"]
        );
        assert!(!current.0.join(JOURNAL).exists());
    }

    #[test]
    fn backup_with_more_than_ten_cases_opens_and_the_next_start_works() {
        let source = Store::new();
        let (_, profiles) = fixture(&source, "Sicherung");
        let types = ["person".into()];
        for index in 0..11 {
            let id = format!("weiterer-{index}");
            let directory = source.root().join(&id);
            fs::create_dir_all(&directory).unwrap();
            let mut project =
                backup::read_json(&source.root().join("same-case/project.json")).unwrap();
            project["id"] = json!(id);
            project["modules"] = json!([]);
            write(&directory.join("project.json"), &project).unwrap();
        }
        let out = Store::new();
        let archive = out.0.join("backup.zip");
        backup::create(&source.0, &archive, &profiles.to_string(), &types).unwrap();
        let current = Store::new();
        let (_, before) = fixture(&current, "Bestehend");
        let review = backup::preview(&current.0, &archive).unwrap();
        let result = import(
            &current.0,
            &archive,
            &types,
            review["fingerprint"].as_str().unwrap(),
            "QA",
        )
        .unwrap();
        assert_eq!(result["cases"], 12);
        assert!(!current.0.join(JOURNAL).exists());
        let batch = result["workspace"]["id"].as_str().unwrap();
        let ids: Vec<_> = (0..12).map(|index| case_id(batch, index)).collect();
        assert!(ids.iter().all(|id| current.root().join(id).is_dir()));

        // Versions up to 0.25.1 left this journal behind, sorted as text, and
        // then refused every further start. Such a store has to open again.
        let mut sorted = ids.clone();
        sorted.sort();
        assert_ne!(sorted, ids);
        write(&cases(&current.root(), batch), &sorted).unwrap();
        let mut journal = Journal {
            batch: batch.into(),
            ids: sorted,
            had_profiles: true,
            previous: None,
            next: None,
        };
        write(&current.0.join(JOURNAL), &journal).unwrap();
        recover(&current.0).unwrap();
        assert!(!current.0.join(JOURNAL).exists());
        assert!(ids.iter().all(|id| current.root().join(id).is_dir()));
        assert!(current.root().join("same-case/project.json").is_file());
        let profiles = backup::read_json(&current.0.join("profiles.json")).unwrap();
        assert_ne!(profiles, before);

        // A foreign or repeated id is still refused.
        for wrong in [ids[0].clone(), "same-case".into()] {
            journal.ids[1] = wrong;
            write(&current.0.join(JOURNAL), &journal).unwrap();
            assert!(recover(&current.0).is_err());
        }
    }

    /// An import stopped right before its commit marker: every case and the new
    /// catalog are in place, the previous catalog waits in the staging folder.
    fn stopped_before_commit(current: &Store, count: usize) -> (Journal, PathBuf, Value) {
        let (_, before) = fixture(current, "Bestehend");
        let batch = "import-synthetic";
        let stage = transaction(&current.0, batch);
        fs::create_dir_all(stage.join("incoming/Vorgaenge")).unwrap();
        fs::create_dir_all(cases(&current.root(), batch).parent().unwrap()).unwrap();
        let ids: Vec<_> = (0..count).map(|index| case_id(batch, index)).collect();
        for id in &ids {
            fs::create_dir(current.root().join(id)).unwrap();
            write(&current.root().join(id).join("import.json"), &batch).unwrap();
            let project = json!({"id":id,"version":6,"workspaceId":batch,"case":{},"modules":[]});
            write(&current.root().join(id).join("project.json"), &project).unwrap();
        }
        let profiles = current.0.join("profiles.json");
        fs::rename(&profiles, stage.join("previous-profiles.json")).unwrap();
        let mut next = before.clone();
        next["workspaces"] = json!([{"id":batch,"name":"QA","color":"#546787","kind":"backup"}]);
        write(&profiles, &next).unwrap();
        write(&stage.join("commit.json"), &ids).unwrap();
        let journal = Journal {
            batch: batch.into(),
            ids,
            had_profiles: true,
            previous: None,
            next: None,
        };
        write(&current.0.join(JOURNAL), &journal).unwrap();
        (journal, stage, before)
    }

    fn published(store: &Store) -> usize {
        fs::read_dir(store.root())
            .unwrap()
            .filter(|entry| {
                let name = entry.as_ref().unwrap().file_name();
                name.to_string_lossy().starts_with("import-synthetic-case-")
            })
            .count()
    }

    #[test]
    fn a_wrong_profile_flag_never_costs_the_previous_catalog() {
        // Before and after the catalog has already been moved back.
        for restored in [false, true] {
            let current = Store::new();
            let (mut journal, stage, before) = stopped_before_commit(&current, 12);
            let profiles = current.0.join("profiles.json");
            if restored {
                fs::rename(&profiles, stage.join("aborted-profiles.json")).unwrap();
                fs::rename(stage.join("previous-profiles.json"), &profiles).unwrap();
            }
            journal.had_profiles = false;
            write(&current.0.join(JOURNAL), &journal).unwrap();
            for _ in 0..2 {
                recover(&current.0).unwrap();
                assert_eq!(backup::read_json(&profiles).unwrap(), before);
                assert_eq!(published(&current), 0);
                assert!(current.root().join("same-case/Belege/qa.txt").is_file());
            }
        }
    }

    #[test]
    fn cases_missing_from_the_journal_are_rolled_back_as_well() {
        for kept in [11, 0] {
            let current = Store::new();
            let (mut journal, _, before) = stopped_before_commit(&current, 12);
            journal.ids.truncate(kept);
            write(&current.0.join(JOURNAL), &journal).unwrap();
            recover(&current.0).unwrap();
            assert_eq!(published(&current), 0);
            assert_eq!(
                backup::read_json(&current.0.join("profiles.json")).unwrap(),
                before
            );
        }
    }

    /// Everything below the store, so that "nothing changed" can be compared.
    fn snapshot(directory: &Path) -> Vec<(PathBuf, Vec<u8>)> {
        let mut found = Vec::new();
        for entry in fs::read_dir(directory).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                found.push((path.clone(), Vec::new()));
                found.extend(snapshot(&path));
            } else {
                let content = fs::read(&path).unwrap();
                found.push((path, content));
            }
        }
        found.sort();
        found
    }

    #[test]
    fn contradictory_evidence_stops_before_anything_is_moved() {
        type Damage = fn(&Store, &Path);
        let damages: [Damage; 5] = [
            |store, _| {
                let marker = store.root().join("import-synthetic-case-5/import.json");
                write(&marker, &"import-other").unwrap();
            },
            |_, stage| {
                fs::create_dir(stage.join("incoming/Vorgaenge/import-synthetic-case-5")).unwrap();
            },
            |store, _| fs::create_dir(store.root().join("import-synthetic-case-40")).unwrap(),
            |_, stage| write(&stage.join("commit.json"), &["same-case"]).unwrap(),
            |_, stage| fs::write(stage.join("previous-profiles.json"), "{").unwrap(),
        ];
        for (index, damage) in damages.into_iter().enumerate() {
            let current = Store::new();
            let (_, stage, _) = stopped_before_commit(&current, 12);
            damage(&current, &stage);
            let before = snapshot(&current.0);
            for _ in 0..2 {
                assert!(recover(&current.0).is_err(), "{index}");
                assert_eq!(snapshot(&current.0), before, "{index}");
            }
        }
    }

    #[test]
    fn an_interrupted_rollback_can_be_continued_at_every_step() {
        // Steps: new catalog aside, old catalog back, then one case at a time.
        for sorted in [false, true] {
            for step in 0..=14 {
                let current = Store::new();
                let (mut journal, stage, before) = stopped_before_commit(&current, 12);
                if sorted {
                    journal.ids.sort();
                    write(&current.0.join(JOURNAL), &journal).unwrap();
                    write(&stage.join("commit.json"), &journal.ids).unwrap();
                }
                let profiles = current.0.join("profiles.json");
                if step >= 1 {
                    fs::rename(&profiles, stage.join("aborted-profiles.json")).unwrap();
                }
                if step >= 2 {
                    fs::rename(stage.join("previous-profiles.json"), &profiles).unwrap();
                }
                for id in journal.ids.iter().take(step.max(2) - 2) {
                    let staged = stage.join("incoming/Vorgaenge").join(id);
                    fs::rename(current.root().join(id), staged).unwrap();
                }
                for _ in 0..2 {
                    recover(&current.0).unwrap();
                    assert_eq!(backup::read_json(&profiles).unwrap(), before, "{step}");
                    assert_eq!(published(&current), 0, "{step}");
                    assert!(current.root().join("same-case/Belege/qa.txt").is_file());
                    assert!(!current.0.join(JOURNAL).exists() && !stage.exists());
                }
            }
        }
    }

    #[test]
    fn a_missing_previous_catalog_completes_the_import_or_changes_nothing() {
        let current = Store::new();
        let (journal, stage, _) = stopped_before_commit(&current, 12);
        let profiles = current.0.join("profiles.json");
        let active = backup::read_json(&profiles).unwrap();
        fs::remove_file(stage.join("previous-profiles.json")).unwrap();
        for _ in 0..2 {
            recover(&current.0).unwrap();
            assert_eq!(backup::read_json(&profiles).unwrap(), active);
            assert_eq!(published(&current), 12);
            let marker = cases(&current.root(), &journal.batch);
            assert_eq!(backup::read_json(&marker).unwrap(), json!(journal.ids));
        }

        // Not every case has arrived: neither state can be proven.
        let current = Store::new();
        let (journal, stage, _) = stopped_before_commit(&current, 12);
        fs::remove_file(stage.join("previous-profiles.json")).unwrap();
        let missing = &journal.ids[4];
        fs::rename(
            current.root().join(missing),
            stage.join("incoming/Vorgaenge").join(missing),
        )
        .unwrap();
        assert!(recover(&current.0).is_err());
        assert_eq!(published(&current), 11);
        assert!(stage.join("incoming/Vorgaenge").join(missing).is_dir());
        assert!(current.0.join(JOURNAL).exists() && current.0.join("profiles.json").exists());
    }

    #[test]
    fn replaced_zip_never_publishes_a_workspace() {
        let current = Store::new();
        let (prior_case, prior_profiles) = fixture(&current, "Bestehend");
        let source = Store::new();
        let (_, profiles) = fixture(&source, "Aus der ZIP");
        let out = Store::new();
        let zip = out.0.join("selected.zip");
        let types = ["person".into()];
        backup::create(&source.0, &zip, &profiles.to_string(), &types).unwrap();
        let review = backup::preview(&current.0, &zip).unwrap();
        fs::remove_file(&zip).unwrap();
        backup::create(&current.0, &zip, &prior_profiles.to_string(), &types).unwrap();
        let result = import(
            &current.0,
            &zip,
            &types,
            review["fingerprint"].as_str().unwrap(),
            "QA",
        );
        assert!(result.unwrap_err().contains("nach der Vorschau geändert"));
        assert_eq!(
            backup::read_json(&current.0.join("profiles.json")).unwrap(),
            prior_profiles
        );
        assert_eq!(
            backup::read_json(&current.root().join("same-case/project.json")).unwrap(),
            prior_case
        );
        assert!(!current.0.join(JOURNAL).exists());
    }

    #[test]
    fn interrupted_import_of_first_workspace_does_not_create_live_profiles() {
        let current = Store::new();
        let batch = "import-synthetic";
        let stage = transaction(&current.0, batch);
        fs::create_dir_all(stage.join("incoming/Vorgaenge")).unwrap();
        let active_profiles = current.0.join("profiles.json");
        write(
            &active_profiles,
            &json!({"profiles":[], "workspaces":[{"id":batch,"name":"QA","color":"#546787","kind":"backup"}]}),
        )
        .unwrap();
        let journal = Journal {
            batch: batch.into(),
            ids: vec![],
            had_profiles: false,
            previous: None,
            next: None,
        };
        write(&current.0.join(JOURNAL), &journal).unwrap();
        recover(&current.0).unwrap();
        assert!(!active_profiles.exists());
        assert!(!current.0.join(JOURNAL).exists());
    }

    #[test]
    fn journal_recovers_after_each_publication_step() -> Result<(), io::Error> {
        for step in 0..=4 {
            let current = Store::new();
            let (_, before) = fixture(&current, "Bestehend");
            let batch = "import-synthetic";
            let id = case_id(batch, 0);
            let stage = transaction(&current.0, batch);
            let staged_case = stage.join("incoming/Vorgaenge").join(&id);
            fs::create_dir_all(&staged_case)?;
            write(&staged_case.join("import.json"), &batch).unwrap();
            write(
                &staged_case.join("project.json"),
                &json!({"id":id,"version":6,"case":{},"modules":[]}),
            )
            .unwrap();
            write(&stage.join("next-profiles.json"), &{
                let mut next = before.clone();
                next["workspaces"] =
                    json!([{"id":batch,"name":"QA","color":"#546787","kind":"backup"}]);
                next
            })
            .unwrap();
            let commit = cases(&current.root(), batch);
            fs::create_dir_all(commit.parent().unwrap())?;
            let journal = Journal {
                batch: batch.into(),
                ids: vec![id.clone()],
                had_profiles: true,
                previous: None,
                next: None,
            };
            write(&current.0.join(JOURNAL), &journal).unwrap();
            let profiles = current.0.join("profiles.json");
            if step >= 1 {
                fs::rename(&staged_case, current.root().join(&id))?;
            }
            if step >= 2 {
                fs::rename(&profiles, stage.join("previous-profiles.json"))?;
            }
            if step >= 3 {
                fs::rename(stage.join("next-profiles.json"), &profiles)?;
            }
            if step == 4 {
                write(&commit, &journal.ids).unwrap();
            }
            recover(&current.0).unwrap();
            assert_eq!(current.root().join(&id).exists(), step == 4);
            assert_eq!(backup::read_json(&profiles).unwrap() == before, step < 4);
            assert!(current.root().join("same-case/Belege/qa.txt").is_file());
            assert!(!current.0.join(JOURNAL).exists());
            recover(&current.0).unwrap();
        }
        Ok(())
    }

    thread_local! {
        static POWER: std::cell::Cell<Option<usize>> = const { std::cell::Cell::new(None) };
    }

    /// Fails for good once the allowed number of steps is used up, like a power cut.
    pub(super) fn power() -> Result<(), String> {
        POWER.with(|left| match left.get() {
            Some(0) => Err("Strom weg".into()),
            Some(steps) => {
                left.set(Some(steps - 1));
                Ok(())
            }
            None => Ok(()),
        })
    }

    fn with_power<T>(steps: usize, run: impl FnOnce() -> T) -> T {
        POWER.with(|left| left.set(Some(steps)));
        let result = run();
        POWER.with(|left| left.set(None));
        result
    }

    /// A ZIP with this many cases, each with its own profile, evidence and export.
    fn archive(count: usize) -> (Store, PathBuf, String) {
        let source = Store::new();
        let (project, _) = fixture(&source, "0");
        let mut profiles = Vec::new();
        for index in 0..count {
            let (id, profile) = (format!("x-{index}"), format!("prof-{index}"));
            let directory = source.root().join(&id);
            for (folder, file) in [("Belege", "qa.txt"), ("Exporte", "qa.pdf")] {
                fs::create_dir_all(directory.join(folder)).unwrap();
                fs::write(directory.join(folder).join(file), index.to_string()).unwrap();
            }
            let mut copy = project.clone();
            copy["id"] = json!(id);
            copy["case"]["subject"] = json!(index.to_string());
            copy["case"]["reportProfileId"] = json!(profile);
            write(&directory.join("project.json"), &copy).unwrap();
            let values = json!({"organization":index.to_string()});
            profiles.push(json!({"id":profile,"name":id,"values":values}));
        }
        fs::remove_dir_all(source.root().join("same-case")).unwrap();
        let profiles = json!({"version":2,"profiles":profiles});
        write(&source.0.join("profiles.json"), &profiles).unwrap();
        let out = Store::new();
        let zip = out.0.join("backup.zip");
        backup::create(&source.0, &zip, &profiles.to_string(), &["person".into()]).unwrap();
        let review = backup::preview(&source.0, &zip).unwrap();
        let fingerprint = review["fingerprint"].as_str().unwrap().to_owned();
        (out, zip, fingerprint)
    }

    fn open_zip(
        store: &Store,
        (_, zip, fingerprint): &(Store, PathBuf, String),
    ) -> Result<Value, String> {
        import(&store.0, zip, &["person".into()], fingerprint, "QA")
    }

    fn copy_store(from: &Store) -> Store {
        let copy = Store::new();
        for (path, content) in snapshot(&from.0) {
            let target = copy.0.join(path.strip_prefix(&from.0).unwrap());
            if path.is_dir() {
                fs::create_dir_all(target).unwrap();
            } else {
                fs::create_dir_all(target.parent().unwrap()).unwrap();
                fs::write(target, content).unwrap();
            }
        }
        copy
    }

    fn journal_of(store: &Store) -> Journal {
        serde_json::from_value(backup::read_json(&store.0.join(JOURNAL)).unwrap()).unwrap()
    }

    /// Journals up to v304 have no checksums.
    fn without_checksums(store: &Store) {
        let mut journal = journal_of(store);
        (journal.previous, journal.next) = (None, None);
        write(&store.0.join(JOURNAL), &journal).unwrap();
    }

    #[derive(Clone, Copy, Debug, PartialEq)]
    enum Expected {
        Before,
        Imported(usize),
        Untouched,
    }

    /// Either everything of the import is there or nothing, and what existed stays.
    fn state(store: &Store, had_profiles: bool) -> Expected {
        assert!(!store.0.join(JOURNAL).exists(), "Journal liegt noch");
        let old = store.root().join("same-case");
        assert_eq!(had_profiles, old.join("Belege/qa.txt").is_file());
        let profiles = store.0.join("profiles.json");
        let imported: Vec<_> = fs::read_dir(store.root())
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .filter(|path| path.join("import.json").exists())
            .collect();
        if !profiles.exists() {
            assert!(!had_profiles && imported.is_empty());
            return Expected::Before;
        }
        let found = backup::read_json(&profiles).unwrap();
        validate_profile_store(&found).unwrap();
        let ids = ids_of(&found, "profiles");
        assert_eq!(had_profiles, ids.contains("same-profile"));
        assert_eq!(had_profiles, found["defaultProfileId"] == "same-profile");
        if imported.is_empty() {
            assert_eq!(ids.len(), usize::from(had_profiles));
            assert!(ids_of(&found, "workspaces").is_empty());
            return Expected::Before;
        }
        for directory in &imported {
            assert!(super::super::import_is_committed(&store.root(), directory).unwrap());
            let project = backup::read_json(&directory.join("project.json")).unwrap();
            let profile = project["case"]["reportProfileId"].as_str().unwrap();
            assert!(ids.contains(profile));
            let workspace = project["workspaceId"].as_str().unwrap();
            assert!(ids_of(&found, "workspaces").contains(workspace));
            let evidence = fs::read_to_string(directory.join("Belege/qa.txt")).unwrap();
            assert_eq!(project["case"]["subject"], evidence);
            assert!(directory.join("Exporte/qa.pdf").is_file());
        }
        Expected::Imported(imported.len())
    }

    /// Stops the import at each step and then the recovery at each of its own.
    fn interrupt_everywhere(count: usize, had_profiles: bool, old_journal: bool) {
        let zip = archive(count);
        for stop in 0.. {
            let current = Store::new();
            if had_profiles {
                fixture(&current, "Bestehend");
            }
            if with_power(stop, || open_zip(&current, &zip)).is_ok() {
                assert_eq!(state(&current, had_profiles), Expected::Imported(count));
                assert!(stop > count + 2);
                break;
            }
            if old_journal && current.0.join(JOURNAL).exists() {
                without_checksums(&current);
            }
            let commits = current.root().join(".imports");
            let committed = commits.exists() && fs::read_dir(commits).unwrap().count() > 0;
            let expected = if committed {
                Expected::Imported(count)
            } else {
                Expected::Before
            };
            for again in 0.. {
                let copy = copy_store(&current);
                let done = with_power(again, || recover(&copy.0)).is_ok();
                recover(&copy.0).unwrap();
                recover(&copy.0).unwrap();
                assert_eq!(state(&copy, had_profiles), expected, "{stop}/{again}");
                if done {
                    break;
                }
            }
        }
    }

    #[test]
    fn every_interruption_beside_existing_cases_is_recovered() {
        interrupt_everywhere(3, true, false);
    }

    #[test]
    fn every_interruption_beside_existing_cases_is_recovered_from_an_old_journal() {
        interrupt_everywhere(3, true, true);
    }

    #[test]
    fn every_interruption_of_a_first_import_is_recovered() {
        interrupt_everywhere(3, false, false);
    }

    #[test]
    fn every_interruption_of_a_first_import_is_recovered_from_an_old_journal() {
        interrupt_everywhere(3, false, true);
    }

    struct Damaged<'a> {
        store: &'a Store,
        stage: PathBuf,
        root: PathBuf,
        batch: String,
    }
    impl Damaged<'_> {
        fn profiles(&self) -> PathBuf {
            self.store.0.join("profiles.json")
        }
        fn previous(&self) -> PathBuf {
            self.stage.join("previous-profiles.json")
        }
        fn journal(&self, change: impl FnOnce(&mut Journal)) {
            let mut journal = journal_of(self.store);
            change(&mut journal);
            write(&self.store.0.join(JOURNAL), &journal).unwrap();
        }
        fn commit(&self) {
            let marker = cases(&self.root, &self.batch);
            fs::rename(self.stage.join("commit.json"), marker).unwrap();
        }
        fn unpublish(&self, index: usize) -> PathBuf {
            let id = case_id(&self.batch, index);
            let waiting = self.stage.join("incoming/Vorgaenge").join(&id);
            fs::rename(self.root.join(&id), &waiting).unwrap();
            waiting
        }
    }

    /// Damaged states after an import that stopped before its commit marker.
    /// A copy that may be the last one is never removed, and an outcome once
    /// chosen is still reached after a further stop at any step.
    fn damage(old_journal: bool, half: usize) {
        use Expected::{Before, Imported, Untouched};
        type Damage = fn(&Damaged);
        let damages: Vec<(&str, Damage, Expected)> = vec![
            ("unverändert", |_| {}, Before),
            (
                "Vorgängerkopie leer",
                |d| write(&d.previous(), &json!({})).unwrap(),
                Untouched,
            ),
            (
                "Vorgängerkopie ohne Profile",
                |d| write(&d.previous(), &json!({"version":2,"profiles":[]})).unwrap(),
                Untouched,
            ),
            (
                "Vorgängerkopie abgeschnitten",
                |d| fs::write(d.previous(), "{\"ver").unwrap(),
                Untouched,
            ),
            (
                "Kennzeichen falsch, Vorgängerkopie fehlt",
                |d| {
                    d.journal(|journal| journal.had_profiles = false);
                    fs::remove_file(d.previous()).unwrap();
                },
                Imported(12),
            ),
            (
                "Kennzeichen falsch",
                |d| d.journal(|journal| journal.had_profiles = false),
                Before,
            ),
            (
                "Abschluss, aktiver Katalog fehlt",
                |d| {
                    d.commit();
                    fs::remove_file(d.profiles()).unwrap();
                },
                Untouched,
            ),
            (
                "Abschluss, aktiver Katalog beschädigt",
                |d| {
                    d.commit();
                    fs::write(d.profiles(), "{}").unwrap();
                },
                Untouched,
            ),
            (
                "Abschluss, ein Vorgang wartet noch",
                |d| {
                    d.commit();
                    d.unpublish(5);
                },
                Untouched,
            ),
            (
                "Abschluss, neuer Katalog wartet noch",
                |d| {
                    d.commit();
                    fs::rename(d.profiles(), d.stage.join("next-profiles.json")).unwrap();
                    fs::rename(d.previous(), d.profiles()).unwrap();
                },
                Untouched,
            ),
            (
                "Abschluss, nur der alte Katalog vorhanden",
                |d| {
                    d.commit();
                    fs::copy(d.previous(), d.profiles()).unwrap();
                },
                Untouched,
            ),
            (
                "Abschluss, fremde Kennung am Ziel",
                |d| {
                    d.commit();
                    let directory = d.root.join(case_id(&d.batch, 5));
                    write(&directory.join("import.json"), &"import-wrong").unwrap();
                },
                Untouched,
            ),
            (
                "bestehendes Profil im neuen Katalog geändert",
                |d| {
                    let mut changed = backup::read_json(&d.profiles()).unwrap();
                    changed["profiles"][0]["values"]["organization"] = json!("Geändert");
                    write(&d.profiles(), &changed).unwrap();
                },
                Untouched,
            ),
            (
                "Abschluss, Vorgang bewusst gelöscht",
                |d| {
                    d.commit();
                    fs::remove_dir_all(d.root.join(case_id(&d.batch, 5))).unwrap();
                },
                Imported(11),
            ),
            (
                "Vorgängerkopie fehlt, Journal vertauscht",
                |d| {
                    d.journal(|journal| journal.ids.swap(0, 4));
                    fs::remove_file(d.previous()).unwrap();
                },
                Imported(12),
            ),
            (
                "Vorgängerkopie fehlt, Journal unvollständig",
                |d| {
                    d.journal(|journal| journal.ids.truncate(11));
                    fs::remove_file(d.previous()).unwrap();
                },
                Imported(12),
            ),
            (
                "Vorgängerkopie fehlt, Abschlussliste mit Dublette",
                |d| {
                    let mut ids = journal_of(d.store).ids;
                    ids[11] = ids[0].clone();
                    write(&d.stage.join("commit.json"), &ids).unwrap();
                    fs::remove_file(d.previous()).unwrap();
                },
                Untouched,
            ),
            (
                "Vorgängerkopie fehlt, Abschlussliste unvollständig",
                |d| {
                    let ids = &journal_of(d.store).ids[..11];
                    write(&d.stage.join("commit.json"), &ids).unwrap();
                    fs::remove_file(d.previous()).unwrap();
                },
                Untouched,
            ),
            (
                "nur der alte Katalog vorhanden",
                |d| {
                    fs::remove_file(d.profiles()).unwrap();
                    fs::rename(d.previous(), d.profiles()).unwrap();
                },
                Before,
            ),
            (
                "Vorgängerkopie fehlt, aktiver Katalog ungültig",
                |d| {
                    fs::remove_file(d.previous()).unwrap();
                    write(&d.profiles(), &json!({})).unwrap();
                },
                Untouched,
            ),
            (
                "Vorgängerkopie fehlt, ein Vorgang ohne project.json",
                |d| {
                    fs::remove_file(d.previous()).unwrap();
                    let directory = d.root.join(case_id(&d.batch, 5));
                    fs::remove_file(directory.join("project.json")).unwrap();
                },
                Untouched,
            ),
            (
                "fremde Kennung im temporären Ordner",
                |d| write(&d.unpublish(5).join("import.json"), &"import-wrong").unwrap(),
                Untouched,
            ),
            (
                "fremde Kennung am Ziel",
                |d| {
                    let directory = d.root.join(case_id(&d.batch, 5));
                    write(&directory.join("import.json"), &"import-wrong").unwrap();
                },
                Untouched,
            ),
            (
                "beide Kataloge fehlen",
                |d| {
                    fs::remove_file(d.previous()).unwrap();
                    fs::remove_file(d.profiles()).unwrap();
                },
                Untouched,
            ),
        ];
        let zip = archive(12);
        let stopped = Store::new();
        fixture(&stopped, "Bestehend");
        // Start, twelve cases, both catalogs; the commit marker is next.
        assert!(with_power(15, || open_zip(&stopped, &zip)).is_err());
        let mut wrong = Vec::new();
        for (name, damage, expected) in damages.into_iter().skip(half).step_by(2) {
            {
                let damaged = copy_store(&stopped);
                if old_journal {
                    without_checksums(&damaged);
                }
                let batch = journal_of(&damaged).batch;
                damage(&Damaged {
                    store: &damaged,
                    stage: transaction(&damaged.0, &batch),
                    root: damaged.root(),
                    batch,
                });
                for stop in 0.. {
                    let current = copy_store(&damaged);
                    let before = snapshot(&current.0);
                    let done = with_power(stop, || recover(&current.0)).is_ok();
                    let result = recover(&current.0).and_then(|()| recover(&current.0));
                    let found = std::panic::catch_unwind(|| match &result {
                        Err(_) if snapshot(&current.0) == before => Untouched,
                        Err(error) => panic!("{error}"),
                        Ok(()) => state(&current, true),
                    });
                    if !matches!(found, Ok(found) if found == expected) {
                        wrong.push(format!("{name} (Stopp {stop}): {result:?}"));
                    }
                    if done || stop > 40 || expected == Untouched {
                        break;
                    }
                }
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }

    #[test]
    fn damaged_states_keep_every_last_copy_and_a_chosen_outcome() {
        damage(false, 0);
    }

    #[test]
    fn more_damaged_states_keep_every_last_copy_and_a_chosen_outcome() {
        damage(false, 1);
    }

    #[test]
    fn damaged_states_of_an_old_journal_keep_every_last_copy() {
        damage(true, 0);
    }

    #[test]
    fn more_damaged_states_of_an_old_journal_keep_every_last_copy() {
        damage(true, 1);
    }

    #[test]
    fn a_full_restore_beside_an_old_journal_stays_as_it_is() {
        let types = ["person".into()];
        let zip = archive(12);
        for contains_import in [false, true] {
            let current = Store::new();
            let (_, before) = fixture(&current, "Bestehend");
            assert!(with_power(16, || open_zip(&current, &zip)).is_err());
            without_checksums(&current);
            let mut journal = journal_of(&current);
            journal.ids.sort();
            write(&current.0.join(JOURNAL), &journal).unwrap();
            let marker = cases(&current.root(), &journal.batch);
            write(&marker, &journal.ids).unwrap();

            // In the same session a backup with a changed profile is restored.
            let source = Store::new();
            let mut profiles = if contains_import {
                fs::remove_dir_all(source.root()).unwrap();
                let copy = copy_store(&current);
                fs::rename(copy.root(), source.root()).unwrap();
                backup::read_json(&current.0.join("profiles.json")).unwrap()
            } else {
                fixture(&source, "Sicherung");
                before
            };
            profiles["profiles"][0]["values"]["organization"] = json!("Wiederhergestellt");
            write(&source.0.join("profiles.json"), &profiles).unwrap();
            let out = Store::new();
            let archive = out.0.join("full.zip");
            backup::create(&source.0, &archive, &profiles.to_string(), &types).unwrap();
            let review = backup::preview(&current.0, &archive).unwrap();
            let fingerprint = review["fingerprint"].as_str().unwrap();
            let known = backup::read_json(&current.0.join("profiles.json")).unwrap();
            backup::restore_confirmed(
                &current.0,
                &archive,
                &types,
                fingerprint,
                &known.to_string(),
            )
            .unwrap();
            assert!(!marker.exists() && current.0.join(JOURNAL).exists());

            let restored = snapshot(&current.root());
            let catalog = backup::read_json(&current.0.join("profiles.json")).unwrap();
            for _ in 0..2 {
                recover(&current.0).unwrap();
                assert!(!current.0.join(JOURNAL).exists());
                assert_eq!(snapshot(&current.root()), restored);
                assert_eq!(
                    backup::read_json(&current.0.join("profiles.json")).unwrap(),
                    catalog
                );
            }
            assert_eq!(
                catalog["profiles"][0]["values"]["organization"],
                "Wiederhergestellt"
            );
            let stage = transaction(&current.0, &journal.batch);
            assert!(stage.join("previous-profiles.json").is_file());
        }
    }

    #[test]
    fn a_catalog_changed_after_the_commit_keeps_the_former_copy() {
        // 0.25.1 refused to reopen such a store, but it stayed usable until it
        // was closed. A profile deleted meanwhile is only left in the copy.
        let current = Store::new();
        fixture(&current, "Bestehend");
        let zip = archive(12);
        assert!(with_power(16, || open_zip(&current, &zip)).is_err());
        without_checksums(&current);
        let stage = transaction(&current.0, &journal_of(&current).batch);
        let profiles = current.0.join("profiles.json");
        let mut changed = backup::read_json(&profiles).unwrap();
        changed["profiles"].as_array_mut().unwrap().remove(0);
        write(&profiles, &changed).unwrap();
        recover(&current.0).unwrap();
        recover(&current.0).unwrap();
        assert!(!current.0.join(JOURNAL).exists());
        assert_eq!(backup::read_json(&profiles).unwrap(), changed);
        assert!(stage.join("previous-profiles.json").is_file());
    }

    #[test]
    fn cleanup_preserves_unexpected_content_beside_staged_cases() {
        let store = Store::new();
        let zip = archive(12);
        fixture(&store, "Bestehend");
        assert!(with_power(16, || open_zip(&store, &zip)).is_err());
        let journal = journal_of(&store);
        let stage = transaction(&store.0, &journal.batch);
        let misplaced = stage.join("incoming/recovered");
        fs::rename(store.root().join(&journal.ids[5]), &misplaced).unwrap();
        let before = snapshot(&misplaced);
        for _ in 0..2 {
            recover(&store.0).unwrap();
            assert_eq!(snapshot(&misplaced), before);
        }
    }

    #[test]
    fn recovery_preserves_earlier_profile_contents() {
        let zip = archive(12);
        for legacy in [false, true] {
            let store = Store::new();
            let (_, before) = fixture(&store, "Bestehend");
            assert!(with_power(16, || open_zip(&store, &zip)).is_err());
            if legacy {
                without_checksums(&store);
            }
            let stage = transaction(&store.0, &journal_of(&store).batch);
            let path = store.0.join("profiles.json");
            let mut active = backup::read_json(&path).unwrap();
            active["profiles"][0]["values"] = json!({});
            write(&path, &active).unwrap();
            for _ in 0..2 {
                recover(&store.0).unwrap();
                assert_eq!(backup::read_json(&path).unwrap(), active);
                assert_eq!(
                    backup::read_json(&stage.join("previous-profiles.json")).unwrap(),
                    before
                );
            }
        }
    }

    #[test]
    fn recovery_checks_case_contents_and_destination_before_renaming() {
        let zip = archive(12);
        let source = Store::new();
        fixture(&source, "Bestehend");
        assert!(with_power(15, || open_zip(&source, &zip)).is_err());
        for legacy in [false, true] {
            for fault in [
                "directory",
                "short",
                "foreign",
                "renamed",
                "committed",
                "staged",
            ] {
                let store = copy_store(&source);
                if legacy {
                    without_checksums(&store);
                }
                let mut journal = journal_of(&store);
                let stage = transaction(&store.0, &journal.batch);
                let incoming = stage.join("incoming/Vorgaenge");
                let live = store.root().join(&journal.ids[5]);
                match fault {
                    "directory" | "short" => {
                        fs::remove_dir(&incoming).unwrap();
                        if fault == "short" {
                            journal.ids.pop();
                            write(&store.0.join(JOURNAL), &journal).unwrap();
                        }
                    }
                    "foreign" | "staged" => {
                        let path = live.join("project.json");
                        let mut project = backup::read_json(&path).unwrap();
                        project["id"] = json!("foreign");
                        write(&path, &project).unwrap();
                        if fault == "staged" {
                            fs::rename(live, incoming.join(&journal.ids[5])).unwrap();
                        }
                    }
                    _ => {
                        fs::rename(live, incoming.join("recovered")).unwrap();
                        if fault == "committed" {
                            fs::rename(
                                stage.join("commit.json"),
                                cases(&store.root(), &journal.batch),
                            )
                            .unwrap();
                        } else {
                            write(&incoming.join("recovered/import.json"), &"import-wrong")
                                .unwrap();
                        }
                    }
                }
                let before = snapshot(&store.0);
                for _ in 0..2 {
                    assert!(recover(&store.0).is_err(), "{fault}");
                    assert!(before == snapshot(&store.0), "{fault}");
                }
            }
        }
    }
}
