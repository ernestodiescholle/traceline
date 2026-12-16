// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Deleted case directories are moved intact. The live layout and ZIP format
//! are unchanged, and replacing the live tree leaves the trash in place.
use super::{backup, import_is_committed, reject_links, safe_component, validate_project};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

static NEXT_ENTRY: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct TrashEntry {
    token: String,
    deleted_at_ms: u64,
    deleted_by: Option<DeletionAuthor>,
    project: serde_json::Value,
}

#[derive(Serialize, Deserialize)]
pub(super) struct DeletionAuthor {
    id: String,
    name: String,
}

fn author_path(bucket: &Path) -> PathBuf {
    bucket.join(".deleted-by.json")
}

fn read_author(bucket: &Path) -> Result<Option<DeletionAuthor>, String> {
    let path = author_path(bucket);
    reject_links(&path)?;
    if !path.try_exists().map_err(err)? {
        return Ok(None);
    }
    serde_json::from_reader(fs::File::open(path).map_err(err)?)
        .map(Some)
        .map_err(err)
}

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn valid_case_id(id: &str) -> bool {
    !id.is_empty() && !id.starts_with('.') && safe_component(id, "") == id
}

fn trash_root(root: &Path) -> Result<PathBuf, String> {
    let path = root.parent().ok_or("Ungültige Ablage")?.join(".case-trash");
    reject_links(&path)?;
    Ok(path)
}

fn deletion_time(token: &str) -> Result<u64, String> {
    if !token.starts_with("deleted-") || safe_component(token, "") != token {
        return Err("Ungültiger Papierkorbeintrag".into());
    }
    token
        .split('-')
        .nth(1)
        .and_then(|s| s.parse().ok())
        .ok_or("Ungültiger Löschzeitpunkt".into())
}

// An interrupted move can leave an empty bucket, which has no case to list.
fn case_in_bucket(bucket: &Path) -> Result<Option<PathBuf>, String> {
    reject_links(bucket)?;
    let mut items = fs::read_dir(bucket).map_err(err)?.filter(|entry| {
        entry
            .as_ref()
            .map_or(true, |entry| entry.file_name() != ".deleted-by.json")
    });
    let Some(item) = items.next() else {
        return Ok(None);
    };
    let path = item.map_err(err)?.path();
    reject_links(&path)?;
    if items.next().is_some()
        || !path.is_dir()
        || !path
            .file_name()
            .and_then(|s| s.to_str())
            .is_some_and(valid_case_id)
    {
        return Err("Ungültiger Papierkorbeintrag".into());
    }
    Ok(Some(path))
}

fn read_project(directory: &Path, id: &str) -> Result<serde_json::Value, String> {
    let path = directory.join("project.json");
    reject_links(&path)?;
    let project = serde_json::from_reader(fs::File::open(path).map_err(err)?).map_err(err)?;
    validate_project(&project, id)?;
    Ok(project)
}

fn buckets(trash: &Path) -> Result<Vec<(String, PathBuf)>, String> {
    if !trash.try_exists().map_err(err)? {
        return Ok(Vec::new());
    }
    let mut entries = Vec::new();
    for item in fs::read_dir(trash).map_err(err)? {
        let item = item.map_err(err)?;
        let token = item.file_name().to_string_lossy().into_owned();
        if token.starts_with("deleted-") {
            entries.push((token, item.path()));
        }
    }
    Ok(entries)
}

pub(super) fn contains_case(root: &Path, id: &str) -> Result<bool, String> {
    for (_, bucket) in buckets(&trash_root(root)?)? {
        let path = bucket.join(id);
        reject_links(&path)?;
        if path.try_exists().map_err(err)? {
            return Ok(true);
        }
    }
    Ok(false)
}

pub(super) fn list(root: &Path) -> Result<Vec<TrashEntry>, String> {
    let mut entries = Vec::new();
    for (token, bucket) in buckets(&trash_root(root)?)? {
        let Some(directory) = case_in_bucket(&bucket)? else {
            continue;
        };
        let id = directory
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or("Ungültige Vorgangs-ID")?;
        let deleted_at_ms = deletion_time(&token)?;
        let project = read_project(&directory, id)?;
        entries.push(TrashEntry {
            token,
            deleted_at_ms,
            deleted_by: read_author(&bucket)?,
            project,
        });
    }
    entries.sort_by(|a, b| {
        b.deleted_at_ms
            .cmp(&a.deleted_at_ms)
            .then_with(|| b.token.cmp(&a.token))
    });
    Ok(entries)
}

pub(super) fn move_case(
    root: &Path,
    id: &str,
    author: Option<DeletionAuthor>,
    expected_updated_at: Option<&str>,
) -> Result<(), String> {
    if !valid_case_id(id) {
        return Err("Ungültige interne Vorgangs-ID".into());
    }
    if author.as_ref().is_some_and(|author| {
        [&author.id, &author.name].iter().any(|field| {
            field.trim().is_empty()
                || field.chars().count() > 160
                || field.chars().any(char::is_control)
        })
    }) {
        return Err("Ungültiger Bearbeiter-Vermerk".into());
    }
    let source = root.join(id);
    let project = read_project(&source, id)?;
    if expected_updated_at.is_some_and(|expected| project["updatedAt"].as_str() != Some(expected)) {
        return Err("Die lokale Fassung hat sich auf dem Datenträger geändert.".into());
    }
    if !import_is_committed(root, &source)? {
        return Err("Der Vorgang wurde noch nicht vollständig importiert.".into());
    }
    let trash = trash_root(root)?;
    fs::create_dir_all(&trash).map_err(err)?;
    let base = trash.parent().ok_or("Ungültige Ablage")?;
    let bucket = trash.join(format!(
        "deleted-{}-{}-{}",
        backup::now_ms()?,
        std::process::id(),
        NEXT_ENTRY.fetch_add(1, Ordering::Relaxed)
    ));
    fs::create_dir(&bucket).map_err(err)?;
    let result = (|| {
        if let Some(author) = author {
            super::write_json_atomic(
                &author_path(&bucket),
                &serde_json::to_string(&author).map_err(err)?,
            )?;
        }
        backup::sync_dir(&trash)?;
        // Invalidate the WebView cache before any change to the active cases.
        backup::invalidate_frontend_cache(base)?;
        move_directory(&source, &bucket.join(id))
    })();
    if result.is_err() && source.exists() {
        let _ = fs::remove_file(author_path(&bucket));
        let _ = fs::remove_dir(&bucket);
    }
    result
}

fn move_directory(source: &Path, destination: &Path) -> Result<(), String> {
    fs::rename(source, destination).map_err(err)?;
    let synced = backup::sync_dir(destination.parent().ok_or("Zielordner fehlt")?)
        .and_then(|_| backup::sync_dir(source.parent().ok_or("Quellordner fehlt")?));
    if let Err(error) = synced {
        fs::rename(destination, source).map_err(|rollback_error| {
            format!("{error}. Rücknahme fehlgeschlagen: {rollback_error}. TraceLine neu starten und die Ablage prüfen.")
        })?;
        return Err(error);
    }
    Ok(())
}

pub(super) fn storage_usage(path: &Path) -> Result<serde_json::Value, String> {
    fn bytes(path: &Path) -> Result<u64, String> {
        let metadata = fs::symlink_metadata(path).map_err(err)?;
        reject_links(path)?;
        if metadata.is_dir() {
            fs::read_dir(path)
                .map_err(err)?
                .try_fold(0u64, |total, item| {
                    Ok(total.saturating_add(bytes(&item.map_err(err)?.path())?))
                })
        } else {
            Ok(metadata.len())
        }
    }
    reject_links(path)?;
    let total = if path.try_exists().map_err(err)? {
        bytes(path)?
    } else {
        0
    };
    Ok(serde_json::json!({"path":path,"bytes":total}))
}

fn copy_case_files(source: &Path, destination: &Path) -> Result<(), String> {
    for item in fs::read_dir(source).map_err(err)? {
        let item = item.map_err(err)?;
        let from = item.path();
        reject_links(&from)?;
        let to = destination.join(item.file_name());
        let kind = item.file_type().map_err(err)?;
        if kind.is_dir() {
            fs::create_dir(&to).map_err(err)?;
            copy_case_files(&from, &to)?;
            backup::sync_dir(&to)?;
        } else if kind.is_file() {
            let mut input = fs::File::open(from).map_err(err)?;
            let mut output = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(to)
                .map_err(err)?;
            std::io::copy(&mut input, &mut output).map_err(err)?;
            output.sync_all().map_err(err)?;
        } else {
            return Err("Spezialdatei im Vorgangsordner".into());
        }
    }
    Ok(())
}

fn restore_copy(
    root: &Path,
    source: &Path,
    token: &str,
    project: &mut serde_json::Value,
) -> Result<(), String> {
    let id = format!("restored-{token}");
    project["id"] = serde_json::json!(id);
    let case = project["case"].as_object_mut().ok_or("Falldaten fehlen")?;
    let subject = case
        .get("subject")
        .and_then(|value| value.as_str())
        .filter(|subject| !subject.trim().is_empty())
        .or_else(|| {
            case.get("caseNumber")
                .and_then(|value| value.as_str())
                .filter(|number| !number.trim().is_empty())
        })
        .unwrap_or("Vorgang");
    case.insert(
        "subject".into(),
        serde_json::json!(format!("{subject} (wiederhergestellte Kopie)")),
    );
    publish_case_copy(root, source, &id, project)
}

pub(super) fn publish_case_copy(
    root: &Path,
    source: &Path,
    id: &str,
    project: &serde_json::Value,
) -> Result<(), String> {
    validate_project(project, id)?;
    let destination = root.join(id);
    reject_links(&destination)?;
    if destination.try_exists().map_err(err)? {
        return Err("Für den wiederhergestellten Vorgang existiert bereits ein Ordner.".into());
    }
    let stage = root.join(format!(".{id}"));
    fs::create_dir(&stage).map_err(err)?;
    let result = (|| {
        for folder in ["Screenshots", "Belege", "Exporte"] {
            let from = source.join(folder);
            reject_links(&from)?;
            if from.try_exists().map_err(err)? {
                let to = stage.join(folder);
                fs::create_dir(&to).map_err(err)?;
                copy_case_files(&from, &to)?;
                backup::sync_dir(&to)?;
            }
        }
        super::write_json_atomic(
            &stage.join("project.json"),
            &serde_json::to_string(project).map_err(err)?,
        )?;
        move_directory(&stage, &destination)
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&stage);
    }
    result
}

fn detach_missing_profile(base: &Path, project: &mut serde_json::Value) -> Result<bool, String> {
    let Some(id) = project["case"]["reportProfileId"]
        .as_str()
        .filter(|id| !id.is_empty())
    else {
        return Ok(false);
    };
    let path = base.join("profiles.json");
    reject_links(&path)?;
    if path.try_exists().map_err(err)? {
        let profiles: serde_json::Value =
            serde_json::from_reader(fs::File::open(path).map_err(err)?).map_err(err)?;
        super::validate_profile_store(&profiles)?;
        if profiles["profiles"].as_array().is_some_and(|profiles| {
            profiles
                .iter()
                .any(|profile| profile["id"].as_str() == Some(id))
        }) {
            return Ok(false);
        }
    }
    project["case"]
        .as_object_mut()
        .ok_or("Falldaten fehlen")?
        .remove("reportProfileId");
    Ok(true)
}

pub(super) fn restore(root: &Path, token: &str) -> Result<serde_json::Value, String> {
    deletion_time(token)?;
    let bucket = trash_root(root)?.join(token);
    let source = case_in_bucket(&bucket)?.ok_or("Der Vorgang ist nicht mehr im Papierkorb.")?;
    let id = source
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("Ungültige Vorgangs-ID")?;
    let target = root.join(id);
    reject_links(&target)?;
    let mut project = read_project(&source, id)?;
    let base = root.parent().ok_or("Ungültige Ablage")?;
    let profile_missing = detach_missing_profile(base, &mut project)?;
    backup::invalidate_frontend_cache(base)?;
    let copied = target.try_exists().map_err(err)?;
    if copied {
        restore_copy(root, &source, token, &mut project)?;
    } else if profile_missing {
        publish_case_copy(root, &source, id, &project)?;
    } else {
        // A full ZIP restore can replace the old import registry. This case was
        // already committed before going to the trash.
        let import_marker = source.join("import.json");
        reject_links(&import_marker)?;
        if import_marker.try_exists().map_err(err)? {
            fs::remove_file(import_marker).map_err(err)?;
        }
        move_directory(&source, &target)?;
        let _ = fs::remove_file(author_path(&bucket));
        let _ = fs::remove_dir(&bucket);
    }
    if copied || profile_missing {
        // The clone is durable. Keep the trash copy if its removal cannot start.
        let _ = remove_bucket(&bucket, token);
    }
    Ok(serde_json::json!({"project":project,"copied":copied,"profileMissing":profile_missing}))
}

pub(super) fn purge(root: &Path, token: &str, confirmation: &str) -> Result<(), String> {
    deletion_time(token)?;
    if confirmation != "LÖSCHEN" {
        return Err("Die Bestätigung zum endgültigen Löschen fehlt.".into());
    }
    let trash = trash_root(root)?;
    let bucket = trash.join(token);
    if case_in_bucket(&bucket)?.is_none() {
        return Err("Der Vorgang ist nicht mehr im Papierkorb.".into());
    }
    remove_bucket(&bucket, token)
}

fn remove_bucket(bucket: &Path, token: &str) -> Result<(), String> {
    let trash = bucket.parent().ok_or("Ungültiger Papierkorb")?;
    // Hide a possibly partial deletion from the recoverable entries.
    let removing = trash.join(format!(".removing-{token}"));
    reject_links(&removing)?;
    if removing.try_exists().map_err(err)? {
        return Err("Der Zielordner der Löschung existiert bereits.".into());
    }
    fs::rename(bucket, &removing).map_err(err)?;
    fs::remove_dir_all(&removing).map_err(|error| {
        format!(
            "Endgültiges Löschen fehlgeschlagen. Verbliebene Dateien: {} ({error})",
            removing.display()
        )
    })?;
    backup::sync_dir(trash)
}

pub(super) fn empty_selection(
    root: &Path,
    confirmation: &str,
    tokens: &[String],
) -> Result<(), String> {
    if confirmation != "LEEREN" {
        return Err("Die Bestätigung zum Leeren fehlt.".into());
    }
    let selected: std::collections::HashSet<_> = tokens.iter().collect();
    if selected.len() != tokens.len() {
        return Err("Papierkorbeinträge wurden doppelt ausgewählt.".into());
    }
    let trash = trash_root(root)?;
    for token in tokens {
        deletion_time(token)?;
        if case_in_bucket(&trash.join(token))?.is_none() {
            return Err("Ein ausgewählter Vorgang fehlt im Papierkorb.".into());
        }
    }
    for token in tokens {
        remove_bucket(&trash.join(token), token)?;
    }
    Ok(())
}

pub(super) fn empty(root: &Path, confirmation: &str) -> Result<(), String> {
    if confirmation != "LEEREN" {
        return Err("Die Bestätigung zum Leeren fehlt.".into());
    }
    let trash = trash_root(root)?;
    if !trash.try_exists().map_err(err)? {
        return Ok(());
    }
    for item in fs::read_dir(&trash).map_err(err)? {
        let item = item.map_err(err)?;
        let name = item.file_name();
        if let Some(token) = name
            .to_str()
            .and_then(|name| name.strip_prefix(".removing-"))
        {
            deletion_time(token)?;
            reject_links(&item.path())?;
            fs::remove_dir_all(item.path()).map_err(err)?;
        }
    }
    for (token, bucket) in buckets(&trash)? {
        deletion_time(&token)?;
        remove_bucket(&bucket, &token)?;
    }
    backup::sync_dir(&trash)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct Store(PathBuf);
    impl Store {
        fn new() -> Self {
            let base = fs::canonicalize(std::env::temp_dir())
                .unwrap()
                .join(format!(
                    "traceline-trash-test-{}-{}-{}",
                    std::process::id(),
                    backup::now_ms().unwrap(),
                    NEXT_ENTRY.fetch_add(1, Ordering::Relaxed)
                ));
            fs::create_dir_all(base.join("Vorgaenge")).unwrap();
            Self(base)
        }

        fn root(&self) -> PathBuf {
            self.0.join("Vorgaenge")
        }

        fn case(&self, subject: &str) -> serde_json::Value {
            let case = json!({"id":"qa","version":6,"case":{"caseNumber":"QA","subject":subject},"modules":[],"canvas":{}});
            let dir = self.root().join("qa");
            fs::create_dir_all(dir.join("Belege")).unwrap();
            fs::create_dir_all(dir.join("Exporte")).unwrap();
            fs::write(dir.join("project.json"), case.to_string()).unwrap();
            fs::write(dir.join("Belege/qa.txt"), subject).unwrap();
            fs::write(dir.join("Exporte/qa.pdf"), b"export").unwrap();
            case
        }
    }

    impl Drop for Store {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn fallback_usage_counts_restore_folders_but_not_safety_zips() {
        let store = Store::new();
        fs::create_dir_all(store.0.join(".restore-1-1000000000-0/previous/Vorgaenge")).unwrap();
        fs::write(
            store
                .0
                .join(".restore-1-1000000000-0/previous/Vorgaenge/a.bin"),
            [0u8; 10],
        )
        .unwrap();
        fs::create_dir_all(store.0.join(".restore-backups")).unwrap();
        fs::write(store.0.join(".restore-backups/x.zip"), [0u8; 99]).unwrap();
        let usage = backup::retention_usage(&store.0, "fallback").unwrap();
        assert_eq!(
            (usage["bytes"].as_u64(), usage["count"].as_u64()),
            (Some(10), Some(1))
        );
    }

    #[test]
    fn storage_retention_only_purges_the_confirmed_entry() {
        let store = Store::new();
        let fallback = store.0.join(".restore-1-1000000000-0/previous");
        fs::create_dir_all(&fallback).unwrap();
        fs::write(fallback.join("qa.bin"), "previous").unwrap();
        let zip = "TraceLine-vor-restore-1-2000000000-1.zip";
        let backups = store.0.join(".restore-backups");
        fs::create_dir(&backups).unwrap();
        fs::write(backups.join(zip), "backup").unwrap();
        let usage = backup::retention_usage(&store.0, "backup").unwrap();
        assert_eq!(usage["entries"][0]["createdAtMs"], 2000);
        assert!(
            backup::purge_retention(&store.0, "backup", "../profiles.json", "LÖSCHEN").is_err()
        );
        assert!(backup::purge_retention(&store.0, "backup", zip, "LEEREN").is_err());
        let journal = store.0.join("restore-pending.json");
        fs::write(&journal, "{}").unwrap();
        assert!(backup::purge_retention(&store.0, "backup", zip, "LÖSCHEN").is_err());
        fs::remove_file(journal).unwrap();
        backup::purge_retention(&store.0, "backup", zip, "LÖSCHEN").unwrap();
        assert!(!backups.join(zip).exists());
        assert!(fallback.exists());
        backup::purge_retention(&store.0, "fallback", ".restore-1-1000000000-0", "LÖSCHEN")
            .unwrap();
        assert!(!fallback.exists());
        assert_eq!(
            backup::retention_usage(&store.0, "fallback").unwrap()["count"],
            0
        );
    }

    #[test]
    fn handover_cannot_trash_a_newer_local_revision() {
        let store = Store::new();
        let root = store.root();
        let mut project = store.case("Lokale Änderung");
        project["updatedAt"] = json!("2026-11-20T12:00:01.000Z");
        fs::write(root.join("qa/project.json"), project.to_string()).unwrap();
        let obsolete = move_case(&root, "qa", None, Some("2026-11-20T12:00:00.000Z"));
        assert!(obsolete.is_err());
        assert_eq!(read_project(&root.join("qa"), "qa").unwrap(), project);
        assert!(list(&root).unwrap().is_empty());
    }

    #[test]
    fn rejected_demo_directory_can_be_opened_as_copy_or_restored() {
        for id in ["osint-kamerakauf-v1", "muster-dokumentation-v1"] {
            let store = Store::new();
            let root = store.root();
            let directory = crate::case_directory_at(&root, id).unwrap();
            let project = json!({"id":id,"version":6,"case":{"caseNumber":"QA-DEMO"},"modules":[]});
            fs::write(directory.join("project.json"), project.to_string()).unwrap();
            fs::write(directory.join("Belege/qa.txt"), b"unveraenderter Beleg").unwrap();
            move_case(&root, id, None, None).unwrap();
            assert_eq!(
                crate::case_directory_at(&root, id).unwrap_err(),
                "Der Vorgang liegt im Papierkorb."
            );
            assert!(!directory.exists());
            let entry = &list(&root).unwrap()[0];
            assert_eq!(entry.project, project);

            let copy_id = format!("{id}-copy");
            let copy = crate::case_directory_at(&root, &copy_id).unwrap();
            let mut copy_project = project.clone();
            copy_project["id"] = json!(copy_id);
            fs::write(copy.join("project.json"), copy_project.to_string()).unwrap();
            assert_eq!(list(&root).unwrap()[0].project, project);

            assert_eq!(restore(&root, &entry.token).unwrap()["project"], project);
            assert_eq!(crate::case_directory_at(&root, id).unwrap(), directory);
            assert_eq!(
                fs::read(directory.join("Belege/qa.txt")).unwrap(),
                b"unveraenderter Beleg"
            );
            assert_eq!(read_project(&copy, &copy_id).unwrap(), copy_project);
        }
    }

    #[test]
    fn timestamp_and_optional_author_follow_an_intact_case() {
        let store = Store::new();
        let root = store.root();
        let project = store.case("Beispiel");
        let before = backup::now_ms().unwrap();
        move_case(
            &root,
            "qa",
            Some(DeletionAuthor {
                id: "person-1".into(),
                name: "QA-Bearbeitung".into(),
            }),
            None,
        )
        .unwrap();
        assert!(!root.join("qa").exists());
        assert!(contains_case(&root, "qa").unwrap());
        let entry = list(&root).unwrap().pop().unwrap();
        assert!(entry.deleted_at_ms >= before);
        assert_eq!(entry.deleted_by.unwrap().name, "QA-Bearbeitung");
        assert_eq!(entry.project, project);
        assert!(
            storage_usage(&trash_root(&root).unwrap()).unwrap()["bytes"]
                .as_u64()
                .unwrap()
                > 0
        );
        let recovered = restore(&root, &entry.token).unwrap();
        assert_eq!(recovered["project"], project);
        assert_eq!(recovered["copied"], false);
        assert_eq!(fs::read(root.join("qa/Exporte/qa.pdf")).unwrap(), b"export");
        assert!(list(&root).unwrap().is_empty());
    }

    #[test]
    fn restoring_same_id_publishes_labelled_copy_and_keeps_original_bytes() {
        let store = Store::new();
        let root = store.root();
        store.case("Papierkorb");
        move_case(&root, "qa", None, None).unwrap();
        let entry = list(&root).unwrap().pop().unwrap();
        let live = store.case("Aktiver Vorgang");
        let restored = restore(&root, &entry.token).unwrap();
        let id = restored["project"]["id"].as_str().unwrap();
        assert_ne!(id, "qa");
        assert_eq!(restored["copied"], true);
        assert_eq!(restored["project"]["case"]["caseNumber"], "QA");
        assert_eq!(
            restored["project"]["case"]["subject"],
            "Papierkorb (wiederhergestellte Kopie)"
        );
        assert_eq!(read_project(&root.join("qa"), "qa").unwrap(), live);
        assert_eq!(
            fs::read(root.join(id).join("Belege/qa.txt")).unwrap(),
            b"Papierkorb"
        );
        assert_eq!(
            fs::read(root.join(id).join("Exporte/qa.pdf")).unwrap(),
            b"export"
        );
        assert!(list(&root).unwrap().is_empty());
    }

    #[test]
    fn full_zip_restore_keeps_trash_and_old_case_can_be_restored_after_profile_change() {
        let store = Store::new();
        let root = store.root();
        let mut project = store.case("Archivierter Beleg");
        project["case"]["reportProfileId"] = json!("old-profile");
        fs::write(root.join("qa/project.json"), project.to_string()).unwrap();
        move_case(&root, "qa", None, None).unwrap();
        let token = list(&root).unwrap().pop().unwrap().token;
        let incoming = Store::new();
        let destination = Store::new();
        let zip = destination.0.join("incoming.zip");
        let profiles = r#"{"version":2,"profiles":[]}"#;
        backup::create(&incoming.0, &zip, profiles, &[]).unwrap();
        let preview = backup::preview(&store.0, &zip).unwrap();
        let restored = backup::restore_confirmed(
            &store.0,
            &zip,
            &[],
            preview["fingerprint"].as_str().unwrap(),
            profiles,
        );
        restored.unwrap();
        assert_eq!(list(&root).unwrap().len(), 1);
        let recovered = restore(&root, &token).unwrap();
        assert_eq!(recovered["copied"], false);
        assert_eq!(recovered["profileMissing"], true);
        assert_eq!(recovered["project"]["id"], "qa");
        assert!(recovered["project"]["case"]
            .get("reportProfileId")
            .is_none());
        assert_eq!(
            fs::read(root.join("qa/Belege/qa.txt")).unwrap(),
            b"Archivierter Beleg"
        );
    }

    #[test]
    fn interrupted_copy_keeps_trash_and_live_case() {
        let store = Store::new();
        let root = store.root();
        store.case("Papierkorb");
        move_case(&root, "qa", None, None).unwrap();
        let entry = list(&root).unwrap().pop().unwrap();
        let live = store.case("Aktiv");
        fs::create_dir(root.join(format!(".restored-{}", entry.token))).unwrap();
        assert!(restore(&root, &entry.token).is_err());
        assert_eq!(read_project(&root.join("qa"), "qa").unwrap(), live);
        assert_eq!(list(&root).unwrap().len(), 1);
    }

    #[test]
    fn confirm_purge_and_empty_leave_active_case_alone() {
        let store = Store::new();
        let root = store.root();
        store.case("Papierkorb");
        move_case(&root, "qa", None, None).unwrap();
        let entry = list(&root).unwrap().pop().unwrap();
        store.case("Papierkorb 2");
        move_case(&root, "qa", None, None).unwrap();
        let live = store.case("Aktiv");
        assert!(purge(&root, &entry.token, "löschen").is_err());
        assert!(empty(&root, "").is_err());
        assert_eq!(list(&root).unwrap().len(), 2);
        purge(&root, &entry.token, "LÖSCHEN").unwrap();
        assert_eq!(list(&root).unwrap().len(), 1);
        empty(&root, "LEEREN").unwrap();
        assert!(list(&root).unwrap().is_empty());
        assert_eq!(read_project(&root.join("qa"), "qa").unwrap(), live);
    }
}
