// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Native single-case handover. The WebView handles the existing content hash
//! and decision dialog. Attachment bytes remain on the native storage path.
use super::{
    backup, case_templates, import_is_committed, normalize_case_mode, reject_links,
    safe_relative_path, valid_case_handover, validate_profile_store, validate_project,
    workspace_import,
};
use serde_json::{json, Value};
use std::{fs, path::Path};

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

pub(super) fn prepare(base: &Path, case_id: &str) -> Result<Value, String> {
    if !workspace_import::valid_id(case_id) {
        return Err("Ungültige Vorgangs-ID".into());
    }
    let root = base.join("Vorgaenge");
    let directory = root.join(case_id);
    reject_links(&directory)?;
    if !import_is_committed(&root, &directory)? {
        return Err("Vorgang wurde noch nicht vollständig importiert".into());
    }
    let mut project = backup::read_json(&directory.join("project.json"))?;
    validate_project(&project, case_id)?;
    for module in project["modules"]
        .as_array_mut()
        .ok_or("Bausteine fehlen")?
    {
        for field in ["images", "attachments"] {
            for asset in module
                .get_mut(field)
                .and_then(Value::as_array_mut)
                .into_iter()
                .flatten()
            {
                let relative = asset["storageRef"]["path"]
                    .as_str()
                    .ok_or("Anlagenpfad fehlt")?;
                let category = if field == "images" {
                    "Screenshots/"
                } else {
                    "Belege/"
                };
                if asset["storageRef"]["kind"] != "desktop-file"
                    || asset.get("dataUrl").is_some()
                    || !relative.starts_with(category)
                {
                    return Err("Ungültige Anlagenreferenz.".into());
                }
                let source = directory.join(safe_relative_path(relative)?);
                reject_links(&source)?;
                if !source.is_file() {
                    return Err("Referenzierte Anlage fehlt.".into());
                }
                if asset["sha256"].as_str().is_none_or(str::is_empty) {
                    let (_, hash) = backup::copy_hash(
                        &mut fs::File::open(source).map_err(err)?,
                        &mut std::io::sink(),
                        backup::MAX_FILE,
                    )?;
                    asset["sha256"] = json!(hash);
                }
            }
        }
    }
    Ok(project)
}

fn valid_hash(value: &Value) -> bool {
    value.as_str().is_some_and(|text| {
        text.len() == 64
            && text
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    })
}

pub(super) fn validate_metadata(value: &Value) -> Result<(), String> {
    if value["kind"] != backup::HANDOVER_KIND
        || value["version"] != 1
        || !value["lineageId"]
            .as_str()
            .is_some_and(workspace_import::valid_id)
        || !valid_hash(&value["contentHash"])
        || (!value["baseHash"].is_null() && !valid_hash(&value["baseHash"]))
        || !value["ancestors"]
            .as_array()
            .is_some_and(|items| items.len() <= 50 && items.iter().all(valid_hash))
        || !value["createdAt"]
            .as_str()
            .is_some_and(|date| date.len() <= 40 && !date.chars().any(char::is_control))
        || !value["from"].as_str().is_some_and(|name| {
            name.encode_utf16().count() <= 100 && !name.chars().any(char::is_control)
        })
    {
        return Err("Ungültige Metadaten der Weitergabe.".into());
    }
    case_templates::validate_handover_extras(&value["extras"], &value["phraseLabels"])
}

pub(super) fn create(
    base: &Path,
    destination: &Path,
    prepared: &Value,
    metadata: &Value,
    profile: Value,
    known: &[String],
) -> Result<Value, String> {
    validate_metadata(metadata)?;
    let case_id = prepared["id"].as_str().ok_or("Vorgangs-ID fehlt")?;
    let mut project = prepare(base, case_id)?;
    if &project != prepared {
        return Err(
            "Der Vorgang wurde während der Weitergabe geändert. Bitte erneut öffnen.".into(),
        );
    }
    if !metadata["extras"]["template"].is_null()
        && metadata["extras"]["template"]["id"] != project["templateId"]
    {
        return Err("Die Vorlage gehört zu einem anderen Vorgang.".into());
    }
    normalize_case_mode(&mut project);
    project
        .as_object_mut()
        .ok_or("Vorgang fehlt")?
        .remove("handover");
    if !profile.is_null() && profile["id"] != project["case"]["reportProfileId"] {
        return Err("Das Berichtsprofil gehört zu einem anderen Vorgang.".into());
    }
    let profiles =
        json!({"version":2,"profiles":if profile.is_null() { vec![] } else { vec![profile] }});
    backup::create_handover(
        base,
        destination,
        &profiles.to_string(),
        known,
        backup::HandoverArchive {
            case_id,
            project: &project,
            metadata,
        },
    )
}

pub(super) fn preview(archive: &Path) -> Result<Value, String> {
    let data = backup::preview_handover(archive)?;
    validate_metadata(&data)?;
    if !data["extras"]["template"].is_null()
        && data["extras"]["template"]["id"] != data["case"]["templateId"]
    {
        return Err("Die Vorlage gehört zu einem anderen Vorgang.".into());
    }
    Ok(data)
}

pub(super) fn import(
    base: &Path,
    archive: &Path,
    known: &[String],
    fingerprint: &str,
    overrides: &Value,
) -> Result<Value, String> {
    let reviewed = preview(archive)?;
    if reviewed["fingerprint"] != fingerprint
        || !valid_case_handover(&overrides["handover"])
        || overrides["handover"]["lineageId"] != reviewed["lineageId"]
        || overrides["handover"]["base"] != reviewed["contentHash"]
    {
        return Err("Die Weitergabe passt nicht mehr zur Vorschau. Bitte erneut prüfen.".into());
    }
    workspace_import::publish_import(base, |stage, root, batch, profiles| {
        let extracted = stage.join("incoming");
        if backup::extract_archive(
            archive,
            &extracted,
            known,
            Some(fingerprint),
            backup::HANDOVER_KIND,
        )? != 1
        {
            return Err("Die Weitergabe muss genau einen Vorgang enthalten.".into());
        }
        let source_id = reviewed["case"]["id"].as_str().ok_or("Vorgangs-ID fehlt")?;
        let directory = extracted.join("Vorgaenge").join(source_id);
        let mut project = backup::read_json(&directory.join("project.json"))?;
        for module in project["modules"].as_array().into_iter().flatten() {
            for field in ["images", "attachments"] {
                for asset in module[field].as_array().into_iter().flatten() {
                    if !asset["sha256"]
                        .as_str()
                        .is_some_and(|hash| valid_hash(&json!(hash.to_ascii_lowercase())))
                    {
                        return Err("Eine Anlage hat keine gültige SHA-256-Prüfsumme.".into());
                    }
                }
            }
        }
        let id = workspace_import::case_id(batch, 0);
        let target = extracted.join("Vorgaenge").join(&id);
        for path in [&target, &root.join(&id)] {
            reject_links(path)?;
            if path.try_exists().map_err(err)? {
                return Err("Vorgangs-ID bereits belegt.".into());
            }
        }
        normalize_case_mode(&mut project);
        project["id"] = json!(id);
        if let Some(workspace) = overrides.get("workspaceId") {
            project["workspaceId"] = workspace.clone();
        } else {
            project
                .as_object_mut()
                .ok_or("Vorgang fehlt")?
                .remove("workspaceId");
        }
        project["archived"] = json!(overrides["archived"]
            .as_bool()
            .ok_or("Ungültiger Archivstatus")?);
        project["handover"] = overrides["handover"].clone();
        validate_project(&project, &id)?;
        let profile_data = backup::read_json(&extracted.join("profiles.json"))?;
        let incoming = profile_data["profiles"]
            .as_array()
            .ok_or("Ungültiger Profilbestand")?;
        if incoming.len() > 1
            || incoming
                .first()
                .is_some_and(|item| item["id"] != project["case"]["reportProfileId"])
        {
            return Err("Ungültiges Berichtsprofil in der Weitergabe.".into());
        }
        let list = profiles["profiles"]
            .as_array_mut()
            .ok_or("Ungültiger Profilbestand")?;
        if let Some(profile) = incoming
            .first()
            .filter(|item| !list.iter().any(|old| old["id"] == item["id"]))
        {
            let mut profile = profile.clone();
            if let Some(name) = profile["name"].as_str() {
                if list.iter().any(|old| {
                    old["name"]
                        .as_str()
                        .is_some_and(|other| other.to_lowercase() == name.to_lowercase())
                }) {
                    profile["name"] = json!(format!("{name} (Weitergabe)"));
                }
            }
            list.push(profile);
        }
        case_templates::apply_handover_plan(
            profiles,
            &mut project,
            &reviewed,
            &overrides["extraPlan"],
        )?;
        validate_profile_store(profiles)?;
        workspace_import::write(&directory.join("project.json"), &project)?;
        workspace_import::write(&directory.join("import.json"), &batch)?;
        fs::rename(directory, target).map_err(err)?;
        backup::sync_dir(&extracted.join("Vorgaenge"))?;
        Ok((vec![id], json!({"case":project,"profiles":profiles})))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Seek, SeekFrom, Write};

    struct Fixtures(std::path::PathBuf);
    impl Fixtures {
        fn new() -> Self {
            let root = fs::canonicalize(std::env::temp_dir())
                .unwrap()
                .join(backup::id().unwrap());
            let case = root.join("source/Vorgaenge/qa");
            fs::create_dir_all(case.join("Belege")).unwrap();
            fs::create_dir_all(case.join("Exporte")).unwrap();
            fs::create_dir_all(root.join("receiver/Vorgaenge")).unwrap();
            fs::write(case.join("Belege/qa.txt"), b"synthetic evidence").unwrap();
            fs::write(case.join("Exporte/qa.txt"), b"synthetic export").unwrap();
            fs::write(case.join("project.json"), json!({"id":"qa","version":6,"case":{"caseNumber":"QA","reportProfileId":"qa-profile"},
                "modules":[{"id":"m","type":"person","values":{},"attachments":[{"id":"a","name":"qa.txt","storageRef":{"kind":"desktop-file","path":"Belege/qa.txt"}}]}]}).to_string()).unwrap();
            Self(root)
        }
        fn metadata() -> Value {
            json!({"kind":backup::HANDOVER_KIND,"version":1,"lineageId":"qa","contentHash":"a".repeat(64),
                "baseHash":null,"ancestors":[],"createdAt":"2026-11-20T12:00:00.000Z","from":"QA"})
        }
        fn export(&self, dest: &Path) -> Result<Value, String> {
            let base = self.0.join("source");
            let project = prepare(&base, "qa")?;
            create(
                &base,
                dest,
                &project,
                &Self::metadata(),
                json!({"id":"qa-profile","name":"QA","values":{}}),
                &["person".into()],
            )
        }
        fn receive(&self, archive: &Path, data: &Value) -> Result<Value, String> {
            import(
                &self.0.join("receiver"),
                archive,
                &["person".into()],
                data["fingerprint"].as_str().unwrap(),
                &json!({"archived":false,"workspaceId":"","handover":{"lineageId":"qa","base":"a".repeat(64),"seen":["a".repeat(64)]}}),
            )
        }
    }
    impl Drop for Fixtures {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn zip_publishes_one_case_and_preserves_other_profiles() {
        let f = Fixtures::new();
        let archive = f.0.join("handover.zip");
        f.export(&archive).unwrap();
        let data = preview(&archive).unwrap();
        assert_eq!(
            backup::preview(&f.0.join("receiver"), &archive).unwrap_err(),
            "Diese Datei enthält einen einzelnen Vorgang. Bitte „Vorgang importieren“ verwenden."
        );
        let full = f.0.join("full.zip");
        backup::create(
            &f.0.join("source"),
            &full,
            r#"{"version":2,"profiles":[{"id":"qa-profile","name":"QA","values":{}}]}"#,
            &["person".into()],
        )
        .unwrap();
        assert_eq!(
            preview(&full).unwrap_err(),
            "Diese Datei ist eine Vollsicherung. Bitte „ZIP wiederherstellen“ verwenden."
        );
        assert_eq!(
            data["case"]["modules"][0]["attachments"][0]["sha256"]
                .as_str()
                .unwrap()
                .len(),
            64
        );
        assert!(data["case"]["modules"][0]["attachments"][0]
            .get("dataUrl")
            .is_none());
        let target = f.0.join("receiver");
        fs::write(
            target.join("profiles.json"),
            r#"{"version":2,"profiles":[{"id":"qa-profile","name":"Unverändert","values":{}}]}"#,
        )
        .unwrap();
        let result = f.receive(&archive, &data).unwrap();
        assert_eq!(result["profiles"]["profiles"][0]["name"], "Unverändert");
        let id = result["case"]["id"].as_str().unwrap();
        assert_ne!(id, "qa");
        let published = target.join("Vorgaenge").join(id);
        assert!(import_is_committed(&target.join("Vorgaenge"), &published).unwrap());
        assert_eq!(
            fs::read(published.join("Belege/qa.txt")).unwrap(),
            b"synthetic evidence"
        );
        assert_eq!(
            fs::read(published.join("Exporte/qa.txt")).unwrap(),
            b"synthetic export"
        );
        assert!(f.export(&f.0.join("source/forbidden.zip")).is_err());
    }

    #[test]
    fn zip_publishes_confirmed_template_and_phrases_with_the_case() {
        let f = Fixtures::new();
        let source = f.0.join("source");
        let target = f.0.join("receiver");
        let archive = f.0.join("extras.zip");
        let template = crate::case_templates::test_template("");
        let mut portable = template.clone();
        portable.as_object_mut().unwrap().remove("workspaceId");
        let phrase = json!({"id":"qa-auswertung","text":"Synthetischer Berichtssatz."});
        let mut metadata = Fixtures::metadata();
        metadata["extras"] = json!({"template":portable,"phrases":[phrase]});
        metadata["phraseLabels"] =
            json!([{"id":"qa-auswertung","title":"Auswertung","category":"Digitale Belege"}]);
        let labeled_phrase = json!({"id":"qa-auswertung","text":"Synthetischer Berichtssatz.","title":"Auswertung","category":"Digitale Belege"});
        let project_path = source.join("Vorgaenge/qa/project.json");
        let mut stored = backup::read_json(&project_path).unwrap();
        stored["templateId"] = template["id"].clone();
        workspace_import::write(&project_path, &stored).unwrap();
        let project = prepare(&source, "qa").unwrap();
        create(
            &source,
            &archive,
            &project,
            &metadata,
            json!({"id":"qa-profile","name":"QA","values":{}}),
            &["person".into()],
        )
        .unwrap();
        let data = preview(&archive).unwrap();
        assert_eq!(data["extras"], metadata["extras"]);
        assert_eq!(data["phraseLabels"], metadata["phraseLabels"]);
        let mut invalid_metadata = metadata.clone();
        invalid_metadata["phraseLabels"][0]["id"] = json!("qa-nicht-ausgewaehlt");
        assert!(validate_metadata(&invalid_metadata).is_err());
        invalid_metadata["phraseLabels"][0]["id"] = json!("qa-auswertung");
        invalid_metadata["phraseLabels"][0]["title"] = json!("x".repeat(81));
        assert!(validate_metadata(&invalid_metadata).is_err());
        let mut plan = json!({"archived":false,"workspaceId":"","handover":{"lineageId":"qa","base":"a".repeat(64),"seen":[]},
            "extraPlan":{"templateId":"qa-vorlage","template":template,"phrases":[labeled_phrase]}});
        plan["extraPlan"]["template"]["structure"]["cards"][0]["title"] =
            json!("QA Nicht bestätigtes Gerüst");
        assert!(import(
            &target,
            &archive,
            &["person".into()],
            data["fingerprint"].as_str().unwrap(),
            &plan
        )
        .is_err());
        assert!(!target.join("profiles.json").exists());
        plan["extraPlan"]["template"] = template.clone();
        plan["workspaceId"] = json!("qa-other-workspace");
        assert!(import(
            &target,
            &archive,
            &["person".into()],
            data["fingerprint"].as_str().unwrap(),
            &plan,
        )
        .is_err());
        assert!(!target.join("profiles.json").exists());
        plan["workspaceId"] = json!("");
        plan["extraPlan"]["phrases"][0]["category"] = json!("Nicht bestätigt");
        assert!(import(
            &target,
            &archive,
            &["person".into()],
            data["fingerprint"].as_str().unwrap(),
            &plan,
        )
        .is_err());
        assert!(!target.join("profiles.json").exists());
        plan["extraPlan"]["phrases"][0] = labeled_phrase.clone();
        let result = import(
            &target,
            &archive,
            &["person".into()],
            data["fingerprint"].as_str().unwrap(),
            &plan,
        )
        .unwrap();
        assert_eq!(result["case"]["templateId"], "qa-vorlage");
        assert_eq!(result["profiles"]["caseTemplates"], json!([template]));
        assert_eq!(result["profiles"]["phrases"], json!([labeled_phrase]));
        metadata["extras"]["template"]["structure"]["cards"][0]["attachments"] = json!([]);
        assert!(validate_metadata(&metadata).is_err());
    }

    #[test]
    fn legacy_zip_case_is_published_in_the_canonical_documentation_mode() {
        let f = Fixtures::new();
        let base = f.0.join("source");
        let archive = f.0.join("legacy.zip");
        let mut project = prepare(&base, "qa").unwrap();
        project["mode"] = json!("documentation");
        let profiles =
            json!({"version":2,"profiles":[{"id":"qa-profile","name":"QA","values":{}}]});
        backup::create_handover(
            &base,
            &archive,
            &profiles.to_string(),
            &["person".into()],
            backup::HandoverArchive {
                case_id: "qa",
                project: &project,
                metadata: &Fixtures::metadata(),
            },
        )
        .unwrap();
        let data = preview(&archive).unwrap();
        assert_eq!(data["case"]["mode"], "documentation");
        let result = f.receive(&archive, &data).unwrap();
        assert_eq!(result["case"]["mode"], "documentationReport");
        let saved =
            f.0.join("receiver/Vorgaenge")
                .join(result["case"]["id"].as_str().unwrap());
        assert_eq!(
            backup::read_json(&saved.join("project.json")).unwrap(),
            result["case"]
        );
        assert_eq!(
            fs::read(saved.join("Belege/qa.txt")).unwrap(),
            b"synthetic evidence"
        );
    }

    #[test]
    fn tampered_bytes_and_untrusted_members_are_rejected() {
        let f = Fixtures::new();
        let archive = f.0.join("handover.zip");
        f.export(&archive).unwrap();
        let data = preview(&archive).unwrap();
        let start = {
            let mut archive = zip::ZipArchive::new(fs::File::open(&archive).unwrap()).unwrap();
            let entry = archive.by_name("Vorgaenge/qa/Belege/qa.txt").unwrap();
            entry.data_start().unwrap()
        };
        let mut file = fs::OpenOptions::new().write(true).open(&archive).unwrap();
        file.seek(SeekFrom::Start(start)).unwrap();
        file.write_all(b"x").unwrap();
        drop(file);
        assert!(f.receive(&archive, &data).is_err());
        assert!(fs::read_dir(f.0.join("receiver/Vorgaenge"))
            .unwrap()
            .all(|entry| entry.unwrap().file_name() == ".imports"));
        for (path, link) in [
            ("foreign.txt", false),
            ("Vorgaenge/qa/Belege/../../out.txt", false),
            ("Vorgaenge/qa/Belege/link", true),
        ] {
            let mut writer = zip::ZipWriter::new(fs::File::create(&archive).unwrap());
            let opts = zip::write::SimpleFileOptions::default();
            if link {
                writer.add_symlink(path, "target", opts).unwrap();
            } else {
                writer.start_file(path, opts).unwrap();
                writer.write_all(b"x").unwrap();
            }
            writer.start_file("manifest.json", opts).unwrap();
            let listed = if path == "foreign.txt" {
                "profiles.json"
            } else {
                path
            };
            writer.write_all(json!({"kind":backup::HANDOVER_KIND,"version":1,"application_version":"qa","handover":Fixtures::metadata(),
                "entries":[{"path":listed,"size":1,"sha256":"a".repeat(64)}]}).to_string().as_bytes()).unwrap();
            writer.finish().unwrap();
            assert!(preview(&archive).is_err(), "{path}");
        }
    }

    #[test]
    #[ignore = "600 MiB stream fixture, writes about 1.8 GiB including staging"]
    fn streams_large_evidence() {
        let f = Fixtures::new();
        let bytes = 600 * 1024 * 1024;
        fs::OpenOptions::new()
            .write(true)
            .open(f.0.join("source/Vorgaenge/qa/Belege/qa.txt"))
            .unwrap()
            .set_len(bytes)
            .unwrap();
        let archive = f.0.join("large.zip");
        f.export(&archive).unwrap();
        let result = f.receive(&archive, &preview(&archive).unwrap()).unwrap();
        let id = result["case"]["id"].as_str().unwrap();
        assert_eq!(
            fs::metadata(
                f.0.join("receiver/Vorgaenge")
                    .join(id)
                    .join("Belege/qa.txt")
            )
            .unwrap()
            .len(),
            bytes
        );
    }
}
