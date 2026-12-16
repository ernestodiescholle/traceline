// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Apply case assignments and the workspace registry as one recoverable change.
use super::{backup, import_is_committed, reject_links, validate_profile_store, workspace_import};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};

const JOURNAL: &str = "workspace-catalog-pending.json";

#[derive(Deserialize, Serialize)]
struct Journal {
    token: String,
    ids: Vec<String>,
}

fn error(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn stage(base: &Path, token: &str) -> PathBuf {
    base.join(format!(".workspace-catalog-{token}"))
}

fn replace(source: &Path, target: &Path) -> Result<(), String> {
    reject_links(source)?;
    reject_links(target)?;
    reject_links(target.parent().ok_or("Ordner fehlt")?)?;
    fs::rename(source, target).map_err(error)?;
    backup::sync_dir(target.parent().ok_or("Ordner fehlt")?)?;
    backup::sync_dir(source.parent().ok_or("Ordner fehlt")?)
}

pub(super) fn recover(base: &Path) -> Result<(), String> {
    let path = base.join(JOURNAL);
    reject_links(&path)?;
    if !path.try_exists().map_err(error)? {
        return Ok(());
    }
    let journal: Journal = serde_json::from_value(backup::read_json(&path)?).map_err(error)?;
    let mut ids = HashSet::new();
    if !backup::valid_restore_token(&journal.token)
        || journal
            .ids
            .iter()
            .any(|id| !workspace_import::valid_id(id) || !ids.insert(id))
    {
        return Err("Ungültiges Journal für die Arbeitsbereiche.".into());
    }
    let stage = stage(base, &journal.token);
    let before = stage.join("before");
    let commit = stage.join("committed.json");
    for path in [&stage, &before, &commit] {
        reject_links(path)?;
    }
    if !commit.try_exists().map_err(error)? {
        for id in journal.ids {
            let source = before.join(format!("{id}.json"));
            if source.try_exists().map_err(error)? {
                replace(
                    &source,
                    &base.join("Vorgaenge").join(id).join("project.json"),
                )?;
            }
        }
        let profiles = before.join(".profiles.json");
        if profiles.try_exists().map_err(error)? {
            replace(&profiles, &base.join("profiles.json"))?;
        }
    } else if backup::read_json(&commit)? != journal.token {
        return Err("Ungültiger Abschluss für die Arbeitsbereiche.".into());
    }
    fs::remove_file(path).map_err(error)?;
    backup::sync_dir(base)?;
    let _ = fs::remove_dir_all(stage);
    Ok(())
}

pub(super) fn remove(
    base: &Path,
    id: &str,
    destination: Option<&str>,
    updated_at: &str,
) -> Result<Value, String> {
    recover(base)?;
    let profile_path = base.join("profiles.json");
    let previous_profiles = backup::read_json(&profile_path)?;
    validate_profile_store(&previous_profiles)?;
    let mut profiles = previous_profiles.clone();
    let registry = profiles["workspaces"]
        .as_array_mut()
        .ok_or("Arbeitsbereiche fehlen.")?;
    let person = |id: &str| {
        registry
            .iter()
            .any(|entry| entry["id"] == id && entry["kind"] == "person")
    };
    if !person(id)
        || destination.is_some_and(|target| target == id || (!target.is_empty() && !person(target)))
    {
        return Err("Arbeitsbereich oder Ziel ist nicht mehr verfügbar.".into());
    }
    registry.retain(|entry| entry["id"] != id);
    super::case_templates::move_templates(&mut profiles, id, destination.unwrap_or_default());
    validate_profile_store(&profiles)?;
    let root = base.join("Vorgaenge");
    reject_links(&root)?;
    let stage_id = backup::id()?;
    let stage = stage(base, &stage_id);
    fs::create_dir(&stage).map_err(error)?;
    let before = stage.join("before");
    let after = stage.join("after");
    let journal_path = base.join(JOURNAL);
    let result = (|| {
        fs::create_dir(&before).map_err(error)?;
        fs::create_dir(&after).map_err(error)?;
        let mut journal = Journal {
            token: stage_id,
            ids: Vec::new(),
        };
        for entry in fs::read_dir(&root).map_err(error)? {
            let entry = entry.map_err(error)?;
            let path = entry.path();
            let name = entry.file_name();
            let Some(case_id) = name.to_str().filter(|name| !name.starts_with('.')) else {
                continue;
            };
            reject_links(&path)?;
            if !entry.file_type().map_err(error)?.is_dir() || !import_is_committed(&root, &path)? {
                continue;
            }
            let path = path.join("project.json");
            if !path.try_exists().map_err(error)? {
                continue;
            }
            let mut project = backup::read_json(&path)?;
            if project["workspaceId"] != id {
                continue;
            }
            if !workspace_import::valid_id(case_id) || project["id"] != case_id {
                return Err("Ungültige Vorgangs-ID in der Ablage.".into());
            }
            let file = format!("{case_id}.json");
            workspace_import::write(&before.join(&file), &project)?;
            project["workspaceId"] = json!(destination
                .ok_or("Der Bereich enthält inzwischen Vorgänge. Bitte ein Ziel auswählen.")?);
            project["updatedAt"] = json!(updated_at);
            workspace_import::write(&after.join(file), &project)?;
            journal.ids.push(case_id.into());
        }
        workspace_import::write(&before.join(".profiles.json"), &previous_profiles)?;
        workspace_import::write(&after.join(".profiles.json"), &profiles)?;
        backup::sync_dir(&stage)?;
        workspace_import::write(&journal_path, &journal)?;
        for id in &journal.ids {
            replace(
                &after.join(format!("{id}.json")),
                &root.join(id).join("project.json"),
            )?;
        }
        replace(&after.join(".profiles.json"), &profile_path)?;
        workspace_import::write(&stage.join("committed.json"), &journal.token)?;
        Ok(json!({"profiles":profiles,"moved":journal.ids}))
    })();
    if journal_path.try_exists().map_err(error)? {
        recover(base).map_err(|cause| format!("Arbeitsbereiche konnten nicht konsistent gespeichert werden. TraceLine neu starten. {cause}"))?;
    } else {
        let _ = fs::remove_dir_all(&stage);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Store(PathBuf);

    impl Store {
        fn new() -> Self {
            let path = std::env::temp_dir().join(backup::id().unwrap());
            fs::create_dir(&path).unwrap();
            Self(fs::canonicalize(path).unwrap())
        }
    }

    impl Drop for Store {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn removes_person_after_moving_active_and_archived_cases_and_keeps_trash() {
        let store = Store::new();
        let base = &store.0;
        let profiles = json!({"profiles":[],"workspaces":[
            {"id":"alice","name":"QA Alice","kind":"person","color":"#aabbcc"},
            {"id":"bob","name":"QA Bob","kind":"person","color":"#123456"}
        ]});
        workspace_import::write(&base.join("profiles.json"), &profiles).unwrap();
        for (id, archived) in [("open", false), ("archive", true)] {
            let case = base.join("Vorgaenge").join(id);
            fs::create_dir_all(&case).unwrap();
            fs::write(case.join("beleg.bin"), [1, 2, 3]).unwrap();
            workspace_import::write(
                &case.join("project.json"),
                &json!({"id":id,"workspaceId":"alice","archived":archived}),
            )
            .unwrap();
        }
        let trash = base.join(".case-trash");
        fs::create_dir(&trash).unwrap();
        fs::write(trash.join("synthetic.txt"), "QA Alice").unwrap();
        let result = remove(base, "alice", Some("bob"), "2026-11-20T11:00:00.000Z").unwrap();
        assert_eq!(result["moved"].as_array().unwrap().len(), 2);
        assert_eq!(result["profiles"]["workspaces"][0]["id"], "bob");
        for (id, archived) in [("open", false), ("archive", true)] {
            let case = base.join("Vorgaenge").join(id);
            let project = backup::read_json(&case.join("project.json")).unwrap();
            assert_eq!(project["workspaceId"], "bob");
            assert_eq!(project["archived"], archived);
            assert_eq!(fs::read(case.join("beleg.bin")).unwrap(), [1, 2, 3]);
        }
        assert_eq!(
            fs::read_to_string(trash.join("synthetic.txt")).unwrap(),
            "QA Alice"
        );
    }

    #[test]
    fn recovers_partial_publication() {
        let store = Store::new();
        let base = &store.0;
        let token = backup::id().unwrap();
        let before = stage(base, &token).join("before");
        let case = base.join("Vorgaenge/qa");
        fs::create_dir_all(&before).unwrap();
        fs::create_dir_all(&case).unwrap();
        workspace_import::write(&before.join("qa.json"), &json!({"workspaceId":"alice"})).unwrap();
        workspace_import::write(&before.join(".profiles.json"), &json!(["alice"])).unwrap();
        workspace_import::write(&case.join("project.json"), &json!({"workspaceId":""})).unwrap();
        workspace_import::write(&base.join("profiles.json"), &json!([])).unwrap();
        workspace_import::write(
            &base.join(JOURNAL),
            &Journal {
                token,
                ids: vec!["qa".into()],
            },
        )
        .unwrap();
        recover(base).unwrap();
        recover(base).unwrap();
        assert_eq!(
            backup::read_json(&case.join("project.json")).unwrap()["workspaceId"],
            "alice"
        );
        assert_eq!(
            backup::read_json(&base.join("profiles.json")).unwrap(),
            json!(["alice"])
        );
    }
}
