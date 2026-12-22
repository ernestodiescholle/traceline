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

pub(super) fn recover(base: &Path) -> Result<(), String> {
    let path = base.join(JOURNAL);
    reject_links(&path)?;
    if !path.try_exists().map_err(err)? {
        return Ok(());
    }
    let journal: Journal = serde_json::from_value(backup::read_json(&path)?).map_err(err)?;
    let batch = journal.batch.as_str();
    if !batch.starts_with("import-") || !valid_id(batch) || !complete(batch, &journal.ids) {
        return Err("Ungültiges Journal des ZIP-Imports.".into());
    }
    let stage = transaction(base, batch);
    let root = base.join("Vorgaenge");
    let commit = cases(&root, batch);
    reject_links(&stage)?;
    reject_links(&commit)?;
    if commit.try_exists().map_err(err)? {
        // Committed. A case may be gone: a store that 0.25.1 refused to reopen
        // stayed usable until it was closed, so nothing is concluded from that.
        if backup::read_json(&commit)? != json!(journal.ids) {
            return Err("Ungültiger Abschluss des ZIP-Imports.".into());
        }
    } else {
        undo_or_finish(base, &stage, &root, &commit, &journal)?;
    }
    backup::sync_dir(base)?;
    fs::remove_file(path).map_err(err)?;
    backup::sync_dir(base)?;
    let _ = fs::remove_dir_all(stage);
    Ok(())
}

/// Exactly the ids 0..n of this import. Up to 0.25.1 they were sorted as text
/// ("case-10" before "case-2"), so the set decides and not the order.
fn complete(batch: &str, ids: &[String]) -> bool {
    let found: HashSet<_> = ids.iter().cloned().collect();
    ids.len() <= 500
        && found.len() == ids.len()
        && (0..ids.len()).all(|index| found.contains(&case_id(batch, index)))
}

/// Every case this import is known to have, not only those the journal names:
/// the prepared commit list and the folders on disk are independent of it.
fn known_cases(
    stage: &Path,
    root: &Path,
    journal: &Journal,
    prepared: Option<&[String]>,
) -> Result<Vec<String>, String> {
    let mut ids: HashSet<String> = journal.ids.iter().cloned().collect();
    ids.extend(prepared.unwrap_or_default().iter().cloned());
    let prefix = format!("{}-case-", journal.batch);
    for directory in [root.to_path_buf(), stage.join("incoming/Vorgaenge")] {
        if !directory.try_exists().map_err(err)? {
            continue;
        }
        for entry in fs::read_dir(directory).map_err(err)? {
            let name = entry.map_err(err)?.file_name();
            ids.extend(
                name.to_str()
                    .filter(|name| name.starts_with(&prefix))
                    .map(str::to_owned),
            );
        }
    }
    let ids: Vec<_> = ids.into_iter().collect();
    if !complete(&journal.batch, &ids) {
        return Err(UNCLEAR.into());
    }
    Ok(ids)
}

const UNCLEAR: &str = "Ein unterbrochener ZIP-Import lässt sich nicht eindeutig zuordnen. Es wurde nichts verändert oder gelöscht.";

/// No commit marker: return to the previous state. All evidence is read and
/// compared before the first rename; a contradiction leaves everything as is.
fn undo_or_finish(
    base: &Path,
    stage: &Path,
    root: &Path,
    commit: &Path,
    journal: &Journal,
) -> Result<(), String> {
    let profiles = base.join("profiles.json");
    let previous = stage.join("previous-profiles.json");
    let next = stage.join("next-profiles.json");
    let aborted = stage.join("aborted-profiles.json");
    let prepared_path = stage.join("commit.json");
    for target in [&profiles, &previous, &next, &aborted, &prepared_path] {
        reject_links(target)?;
    }
    let prepared: Option<Vec<String>> = if prepared_path.try_exists().map_err(err)? {
        Some(serde_json::from_value(backup::read_json(&prepared_path)?).map_err(err)?)
    } else {
        None
    };
    let incoming = stage.join("incoming/Vorgaenge");
    let ids = known_cases(stage, root, journal, prepared.as_deref())?;
    let mut published = Vec::new();
    for id in &ids {
        let (live, staged) = (root.join(id), incoming.join(id));
        reject_links(&live)?;
        reject_links(&staged)?;
        if live.try_exists().map_err(err)? {
            if staged.try_exists().map_err(err)?
                || backup::read_json(&live.join("import.json"))? != journal.batch
            {
                return Err(UNCLEAR.into());
            }
            published.push((live, staged));
        }
    }
    let active = profiles.try_exists().map_err(err)?;
    let kept = previous.try_exists().map_err(err)?;
    let waiting = next.try_exists().map_err(err)?;
    let undone = aborted.try_exists().map_err(err)?;
    // A kept copy proves that a catalog existed, whatever the journal says.
    if kept {
        backup::read_json(&previous)?;
    } else if journal.had_profiles && !waiting && !undone {
        // The new catalog is active and the old one is gone. It contains every
        // former profile, so a completely published import can be finished.
        let finished = active
            && published.len() == ids.len()
            && prepared.is_some_and(|list| list.len() == ids.len());
        if !finished {
            return Err(UNCLEAR.into());
        }
        fs::rename(&prepared_path, commit).map_err(err)?;
        return backup::sync_dir(commit.parent().ok_or("Importordner fehlt")?);
    }
    // With "undone" and no kept copy, an earlier attempt already put it back.
    if kept || (!journal.had_profiles && !waiting && !undone) {
        if active {
            fs::rename(&profiles, &aborted).map_err(err)?;
        }
        if kept {
            fs::rename(&previous, &profiles).map_err(err)?;
        }
    }
    for (live, staged) in published {
        fs::rename(live, staged).map_err(err)?;
    }
    backup::sync_dir(root)?;
    backup::sync_dir(&incoming)?;
    backup::sync_dir(stage)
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
        let (ids, result) = prepare(&stage, &root, &batch, &mut current)?;
        validate_profile_store(&current)?;
        write(&stage.join("next-profiles.json"), &current)?;
        write(&stage.join("commit.json"), &ids)?;
        backup::sync_dir(&stage)?;
        backup::sync_dir(&root)?;
        backup::invalidate_frontend_cache(base)?;
        let journal = Journal {
            batch: batch.clone(),
            ids,
            had_profiles,
        };
        write(&base.join(JOURNAL), &journal)?;
        Ok::<_, String>((journal, result))
    })();
    let (journal, result) = match preparation {
        Ok(journal) => journal,
        Err(error) => {
            // An I/O error during an atomic journal write can follow its rename.
            recover(base)?;
            let _ = fs::remove_dir_all(&stage);
            return Err(error);
        }
    };
    let published = (|| {
        for id in &journal.ids {
            fs::rename(stage.join("incoming/Vorgaenge").join(id), root.join(id)).map_err(err)?;
        }
        backup::sync_dir(&root)?;
        if journal.had_profiles {
            fs::rename(&active_profiles, stage.join("previous-profiles.json")).map_err(err)?;
        }
        fs::rename(stage.join("next-profiles.json"), &active_profiles).map_err(err)?;
        backup::sync_dir(&stage)?;
        backup::sync_dir(base)?;
        fs::rename(stage.join("commit.json"), &commit).map_err(err)?;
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
            &json!({"profiles":[], "workspaces":[{"id":batch}]}),
        )
        .unwrap();
        let journal = Journal {
            batch: batch.into(),
            ids: vec![],
            had_profiles: false,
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
                &stage.join("next-profiles.json"),
                &json!({"profiles":[], "workspaces":[]}),
            )
            .unwrap();
            let commit = cases(&current.root(), batch);
            fs::create_dir_all(commit.parent().unwrap())?;
            let journal = Journal {
                batch: batch.into(),
                ids: vec![id.clone()],
                had_profiles: true,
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
}
