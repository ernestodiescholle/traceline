// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Portable, streamed desktop snapshots. Existing storage layout stays authoritative.
//! A restore replaces cases/profiles only after validation; the previous tree is retained.
use super::{
    import_is_committed, reject_links, safe_component, safe_relative_path, validate_project,
    write_json_atomic,
};
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

const MAX_FILES: usize = 50_000;
const MAX_TOTAL: u64 = 20 * 1024 * 1024 * 1024;
pub(super) const MAX_FILE: u64 = 2 * 1024 * 1024 * 1024;
const MAX_JSON: u64 = 64 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Debug)]
struct Entry {
    path: String,
    size: u64,
    sha256: String,
}
#[derive(Serialize, Deserialize)]
struct Manifest {
    kind: String,
    version: u32,
    application_version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    handover: Option<serde_json::Value>,
    entries: Vec<Entry>,
}
#[derive(Serialize, Deserialize)]
struct Journal {
    transaction: String,
    had_profiles: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupOrigin {
    created_at_ms: u64,
}

pub(super) fn now_ms() -> Result<u64, String> {
    Ok(std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(err)?
        .as_millis() as u64)
}

pub(super) fn id() -> Result<String, String> {
    static NEXT_ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    Ok(format!(
        "restore-{}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_nanos(),
        NEXT_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    ))
}
pub(super) fn valid_restore_token(value: &str) -> bool {
    let Some(parts) = value.strip_prefix("restore-") else {
        return false;
    };
    let parts = parts.split('-').collect::<Vec<_>>();
    parts.len() == 3
        && parts.iter().all(|part| {
            !part.is_empty() && part.len() <= 39 && part.bytes().all(|byte| byte.is_ascii_digit())
        })
}

pub(super) fn retention_path(base: &Path, kind: &str, name: &str) -> Result<PathBuf, String> {
    const INVALID: &str = "Ungültiger Eintrag der Speicherübersicht.";
    let path = match kind {
        "fallback" if name.strip_prefix('.').is_some_and(valid_restore_token) => {
            let directory = base.join(name);
            reject_links(&directory)?;
            directory.join("previous")
        }
        "backup"
            if name
                .strip_prefix("TraceLine-vor-")
                .and_then(|name| name.strip_suffix(".zip"))
                .is_some_and(valid_restore_token) =>
        {
            let directory = base.join(".restore-backups");
            reject_links(&directory)?;
            directory.join(name)
        }
        _ => return Err(INVALID.into()),
    };
    reject_links(&path)?;
    let metadata = fs::symlink_metadata(&path).map_err(err)?;
    if (kind == "fallback" && !metadata.is_dir()) || (kind == "backup" && !metadata.is_file()) {
        return Err(INVALID.into());
    }
    Ok(path)
}

pub(super) fn retention_usage(base: &Path, kind: &str) -> Result<serde_json::Value, String> {
    let directory = if kind == "backup" {
        base.join(".restore-backups")
    } else {
        base.to_owned()
    };
    let mut usage = if kind == "backup" {
        super::case_trash::storage_usage(&directory)?
    } else {
        serde_json::json!({"path":base,"bytes":0})
    };
    let mut entries = Vec::new();
    if directory.try_exists().map_err(err)? {
        for entry in fs::read_dir(&directory).map_err(err)? {
            let entry = entry.map_err(err)?;
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(path) = retention_path(base, kind, &name) else {
                continue;
            };
            let bytes = super::case_trash::storage_usage(&path)?["bytes"]
                .as_u64()
                .unwrap_or(0);
            let created_ms = name
                .split('-')
                .rev()
                .nth(1)
                .and_then(|value| value.parse::<u128>().ok())
                .map(|value| (value / 1_000_000) as u64);
            entries.push(
                serde_json::json!({"name":name,"path":path,"bytes":bytes,"createdAtMs":created_ms}),
            );
        }
    }
    entries.sort_unstable_by_key(|entry| std::cmp::Reverse(entry["createdAtMs"].as_u64()));
    usage["count"] = serde_json::json!(entries.len());
    if kind == "fallback" {
        usage["bytes"] = serde_json::json!(entries
            .iter()
            .filter_map(|entry| entry["bytes"].as_u64())
            .fold(0, u64::saturating_add));
    }
    usage["entries"] = serde_json::json!(entries);
    Ok(usage)
}

pub(super) fn purge_retention(
    base: &Path,
    kind: &str,
    name: &str,
    confirmation: &str,
) -> Result<(), String> {
    if confirmation != "LÖSCHEN" {
        return Err("Die Bestätigung zum Löschen fehlt.".into());
    }
    let journal = base.join("restore-pending.json");
    reject_links(&journal)?;
    if journal.try_exists().map_err(err)? {
        return Err(
            "Eine ZIP-Wiederherstellung ist noch offen. Bitte TraceLine neu starten.".into(),
        );
    }
    let path = retention_path(base, kind, name)?;
    if kind == "fallback" {
        super::case_trash::storage_usage(&path)?;
        fs::remove_dir_all(&path).map_err(err)?;
    } else {
        fs::remove_file(&path).map_err(err)?;
    }
    sync_dir(path.parent().ok_or("Ungültiger Speicherort.")?)
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub(super) fn sync_dir(path: &Path) -> Result<(), String> {
    #[cfg(unix)]
    fs::File::open(path)
        .and_then(|f| f.sync_all())
        .map_err(err)?;
    #[cfg(not(unix))]
    let _ = path;
    Ok(())
}
pub(super) fn read_json(path: &Path) -> Result<serde_json::Value, String> {
    reject_links(path)?;
    if fs::metadata(path).map_err(err)?.len() > MAX_JSON {
        return Err("JSON-Datei zu groß".into());
    }
    parse_json(&fs::read(path).map_err(err)?)
}
fn parse_json(bytes: &[u8]) -> Result<serde_json::Value, String> {
    let value: serde_json::Value = serde_json::from_slice(bytes).map_err(err)?;
    fn safe(value: &serde_json::Value, depth: usize) -> bool {
        if depth > 64 {
            return false;
        }
        match value {
            serde_json::Value::Object(map) => map.iter().all(|(k, v)| {
                !["__proto__", "prototype", "constructor"].contains(&k.as_str())
                    && safe(v, depth + 1)
            }),
            serde_json::Value::Array(items) => items.iter().all(|v| safe(v, depth + 1)),
            _ => true,
        }
    }
    if !safe(&value, 0) {
        return Err("Unzulässige JSON-Struktur".into());
    }
    Ok(value)
}
fn allowed_path(name: &str) -> Result<PathBuf, String> {
    let path = safe_relative_path(name)?;
    let parts: Vec<_> = name.split('/').collect();
    if name == "profiles.json" {
        return Ok(path);
    }
    if parts.len() < 3
        || parts[0] != "Vorgaenge"
        || parts[1].starts_with('.')
        || safe_component(parts[1], "") != parts[1]
    {
        return Err("Datei außerhalb des Sicherungsumfangs".into());
    }
    if (parts.len() == 3 && parts[2] == "project.json")
        || (parts.len() >= 4 && ["Screenshots", "Belege", "Exporte"].contains(&parts[2]))
    {
        if name.to_ascii_lowercase().ends_with(".gguf") {
            return Err("Modelle gehören nicht in eine Vorgangssicherung".into());
        }
        return Ok(path);
    }
    Err("Unzulässiger Sicherungspfad".into())
}
fn walk(base: &Path, directory: &Path, paths: &mut Vec<String>) -> Result<(), String> {
    if directory
        .strip_prefix(base)
        .map_err(err)?
        .components()
        .count()
        > 64
    {
        return Err("Ordnerstruktur zu tief".into());
    }
    reject_links(directory)?;
    for entry in fs::read_dir(directory).map_err(err)? {
        let path = entry.map_err(err)?.path();
        reject_links(&path)?;
        let metadata = fs::symlink_metadata(&path).map_err(err)?;
        if metadata.is_dir() {
            walk(base, &path, paths)?;
        } else if metadata.is_file() {
            let relative = path
                .strip_prefix(base)
                .map_err(err)?
                .to_str()
                .ok_or("Dateiname ist nicht UTF-8")?
                .replace('\\', "/");
            allowed_path(&relative)?;
            paths.push(relative);
            if paths.len() > MAX_FILES {
                return Err("Zu viele Dateien in der Sicherung".into());
            }
        } else {
            return Err("Spezialdateien sind nicht zulässig".into());
        }
    }
    Ok(())
}
// ZIP members are checked by CRC on the last read; name that failure plainly
// so a damaged backup is not reported as a write or disk problem.
struct ArchiveReader<R>(R);
impl<R: Read> Read for ArchiveReader<R> {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        self.0.read(buffer).map_err(|error| {
            std::io::Error::new(
                error.kind(),
                format!("Beschädigte Sicherung: Eine Datei in der ZIP ist nicht lesbar ({error})"),
            )
        })
    }
}

pub(super) fn copy_hash(
    reader: &mut impl Read,
    writer: &mut impl Write,
    limit: u64,
) -> Result<(u64, String), String> {
    let mut hash = Sha256::new();
    let mut count = 0;
    let mut buffer = [0u8; 65536];
    loop {
        let n = reader.read(&mut buffer).map_err(err)?;
        if n == 0 {
            break;
        }
        count += n as u64;
        if count > limit {
            return Err("Dateigrößengrenze überschritten".into());
        }
        hash.update(&buffer[..n]);
        writer.write_all(&buffer[..n]).map_err(err)?;
    }
    Ok((count, format!("{:x}", hash.finalize())))
}
fn validate_tree(base: &Path, known_types: &[String]) -> Result<usize, String> {
    let profiles = read_json(&base.join("profiles.json"))?;
    super::validate_profile_store(&profiles)?;
    let list = profiles["profiles"]
        .as_array()
        .ok_or("Profilbestand fehlt")?;
    let mut profile_ids = HashSet::new();
    for profile in list {
        let pid = profile["id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("Profil-ID fehlt")?;
        if !profile_ids.insert(pid) || !profile["values"].is_object() {
            return Err("Ungültiger Profilbestand".into());
        }
        if let Some(logo) = profile["values"].get("logo").filter(|v| !v.is_null()) {
            let data = logo["dataUrl"]
                .as_str()
                .ok_or("Logo ist nicht in der Sicherung eingebettet")?;
            if !(data.starts_with("data:image/png;base64,")
                || data.starts_with("data:image/jpeg;base64,"))
            {
                return Err("Ungültiges Profil-Logo".into());
            }
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(data.split_once(',').ok_or("Ungültiges Logo")?.1)
                .map_err(err)?;
            if bytes.len() > 12 * 1024 * 1024
                || !(bytes.starts_with(b"\x89PNG\r\n\x1a\n")
                    || bytes.starts_with(&[0xff, 0xd8, 0xff]))
            {
                return Err("Logo ist kein unterstütztes Bild".into());
            }
        }
    }
    let mut count = 0;
    for entry in fs::read_dir(base.join("Vorgaenge")).map_err(err)? {
        let directory = entry.map_err(err)?.path();
        reject_links(&directory)?;
        let cid = directory
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or("Ungültige Vorgangs-ID")?;
        let project = read_json(&directory.join("project.json"))?;
        validate_project(&project, cid)?;
        if project["version"].as_u64().is_none_or(|v| v > 6) {
            return Err("Unbekannte Vorgangsversion".into());
        }
        let modules = project["modules"].as_array().ok_or("Bausteine fehlen")?;
        if modules.len() > 5000 {
            return Err("Zu viele Bausteine".into());
        }
        let mut mids = HashSet::new();
        let mut aids = HashSet::new();
        for module in modules {
            let mid = module["id"]
                .as_str()
                .filter(|s| !s.is_empty())
                .ok_or("Baustein-ID fehlt")?;
            if !mids.insert(mid)
                || !module["values"].is_object()
                || !module["type"]
                    .as_str()
                    .is_some_and(|t| known_types.iter().any(|known| known == t))
            {
                return Err("Ungültiger Baustein".into());
            }
            for field in ["images", "attachments"] {
                if let Some(assets) = module.get(field) {
                    for asset in assets.as_array().ok_or("Ungültige Anlagenliste")? {
                        let aid = asset["id"]
                            .as_str()
                            .filter(|s| !s.is_empty())
                            .ok_or("Anlagen-ID fehlt")?;
                        if !aids.insert(aid)
                            || asset["storageRef"]["kind"] != "desktop-file"
                            || asset.get("dataUrl").is_some()
                        {
                            return Err("Ungültige Anlagenreferenz".into());
                        }
                        let relative = asset["storageRef"]["path"]
                            .as_str()
                            .ok_or("Anlagenpfad fehlt")?;
                        let path = safe_relative_path(relative)?;
                        if !relative.starts_with(if field == "images" {
                            "Screenshots/"
                        } else {
                            "Belege/"
                        }) {
                            return Err("Anlage außerhalb des Belegordners".into());
                        }
                        reject_links(&directory.join(&path))?;
                        let file = directory.join(path);
                        if !file.is_file() {
                            return Err("Referenzierte Anlage fehlt".into());
                        }
                        if let Some(expected) = asset["sha256"].as_str().filter(|s| !s.is_empty()) {
                            let (_, actual) = copy_hash(
                                &mut fs::File::open(file).map_err(err)?,
                                &mut std::io::sink(),
                                MAX_FILE,
                            )?;
                            if actual != expected.to_ascii_lowercase() {
                                let name: String = asset["name"]
                                    .as_str()
                                    .unwrap_or(aid)
                                    .chars()
                                    .take(100)
                                    .collect();
                                return Err(format!("Anlage „{name}“ weicht von ihrem dokumentierten SHA-256 ab. Originalbeleg prüfen; es wurde keine Sicherung veröffentlicht."));
                            }
                        }
                    }
                }
            }
        }
        if let Some(pid) = project["case"]["reportProfileId"]
            .as_str()
            .filter(|s| !s.is_empty())
        {
            if !profile_ids.contains(pid) {
                return Err("Das zugehörige Berichtsprofil fehlt".into());
            }
        }
        count += 1;
        if count > 500 {
            return Err("Mehr als 500 Vorgänge".into());
        }
    }
    Ok(count)
}

pub fn create(
    base: &Path,
    destination: &Path,
    portable_profiles: &str,
    known_types: &[String],
) -> Result<serde_json::Value, String> {
    reject_links(base)?;
    reject_links(destination)?;
    let parent = fs::canonicalize(destination.parent().ok_or("Zielordner fehlt")?).map_err(err)?;
    if parent.starts_with(fs::canonicalize(base).map_err(err)?) {
        return Err("Sicherung bitte außerhalb der verwalteten Ablage speichern".into());
    }
    create_zip(base, destination, &parent, portable_profiles, known_types)
}

pub(super) const HANDOVER_KIND: &str = "traceline-case-handover-zip";
const BACKUP_KIND: &str = "osint-full-backup";
/// Full backups with an OSINT To-do card carry manifest version 2. TraceLine
/// 0.21.0 v251 and older accept their module types, but lock the whole store
/// after the restore; they refuse every manifest version except 1 in the preview,
/// before anything is replaced.
const OSINT_TODO_BACKUP_VERSION: u32 = 2;
/// Older clients overwrite profiles.json without the checklist catalog.
const CHECKLIST_CATALOG_BACKUP_VERSION: u32 = 3;
/// Older clients overwrite profiles.json without personal workspace tasks and notes.
const WORKSPACE_DESK_BACKUP_VERSION: u32 = 4;
/// TraceLine v259–v261 know a single workspace note only; note sections (v262) need 5.
const WORKSPACE_NOTE_SECTIONS_BACKUP_VERSION: u32 = 5;

fn max_manifest_version(kind: &str) -> u32 {
    if kind == BACKUP_KIND {
        WORKSPACE_NOTE_SECTIONS_BACKUP_VERSION
    } else {
        1
    }
}

fn is_case_project_path(name: &str) -> bool {
    matches!(
        name.split('/').collect::<Vec<_>>().as_slice(),
        ["Vorgaenge", _, "project.json"]
    )
}

/// Same rule as the frontend: only documentation modes may hold To-do cards
/// in v251; every other case is an OSINT case.
fn has_osint_todo(project: &serde_json::Value) -> bool {
    !matches!(
        project["mode"].as_str(),
        Some("documentation" | "documentationReport")
    ) && project["modules"]
        .as_array()
        .is_some_and(|modules| modules.iter().any(|module| module["type"] == "todoCard"))
}

pub(super) struct HandoverArchive<'a> {
    pub case_id: &'a str,
    pub project: &'a serde_json::Value,
    pub metadata: &'a serde_json::Value,
}

pub(super) fn create_handover(
    base: &Path,
    destination: &Path,
    profiles: &str,
    known: &[String],
    handover: HandoverArchive<'_>,
) -> Result<serde_json::Value, String> {
    reject_links(base)?;
    reject_links(destination)?;
    let parent = fs::canonicalize(destination.parent().ok_or("Zielordner fehlt")?).map_err(err)?;
    if parent.starts_with(fs::canonicalize(base).map_err(err)?) {
        return Err("Weitergabe bitte außerhalb der verwalteten Ablage speichern".into());
    }
    create_archive(base, destination, &parent, profiles, known, Some(handover))
}

fn create_zip(
    base: &Path,
    destination: &Path,
    parent: &Path,
    portable_profiles: &str,
    known_types: &[String],
) -> Result<serde_json::Value, String> {
    create_archive(
        base,
        destination,
        parent,
        portable_profiles,
        known_types,
        None,
    )
}

fn create_archive(
    base: &Path,
    destination: &Path,
    parent: &Path,
    portable_profiles: &str,
    known_types: &[String],
    handover: Option<HandoverArchive<'_>>,
) -> Result<serde_json::Value, String> {
    let stage = base.join(format!(".{}", id()?));
    fs::create_dir(&stage).map_err(err)?;
    // Staging only metadata; bulk files stream directly into the archive under the caller's storage lock.
    let temporary = parent.join(format!(".{}.zip.partial", id()?));
    let result = (|| {
        fs::create_dir(stage.join("Vorgaenge")).map_err(err)?;
        fs::write(stage.join("profiles.json"), portable_profiles).map_err(err)?;
        let mut paths = vec!["profiles.json".to_string()];
        let selected = handover
            .as_ref()
            .map(|h| format!("Vorgaenge/{}/project.json", h.case_id));
        if let Some(h) = handover.as_ref() {
            fs::write(
                stage.join("project.json"),
                serde_json::to_vec(h.project).map_err(err)?,
            )
            .map_err(err)?;
        }
        for item in fs::read_dir(base.join("Vorgaenge")).map_err(err)? {
            let directory = item.map_err(err)?.path();
            if handover.as_ref().is_some_and(|h| {
                directory.file_name().and_then(|id| id.to_str()) != Some(h.case_id)
            }) {
                continue;
            }
            if directory
                .file_name()
                .is_some_and(|s| s.to_string_lossy().starts_with('.'))
            {
                continue;
            }
            reject_links(&directory)?;
            if !import_is_committed(&base.join("Vorgaenge"), &directory)? {
                return Err("Unvollständiger Import: zuerst die Ablage prüfen".into());
            }
            let cid = directory
                .file_name()
                .and_then(|s| s.to_str())
                .ok_or("Vorgangsname ungültig")?;
            let project = directory.join("project.json");
            if !project.is_file() {
                return Err("Vorgangsordner ohne project.json".into());
            }
            paths.push(format!("Vorgaenge/{cid}/project.json"));
            for folder in ["Screenshots", "Belege", "Exporte"] {
                if directory.join(folder).exists() {
                    walk(base, &directory.join(folder), &mut paths)?;
                }
            }
        }
        let mut folded = HashSet::new();
        let file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)
            .map_err(err)?;
        let mut writer = ZipWriter::new(file);
        writer
            .set_comment(
                serde_json::to_string(&BackupOrigin {
                    created_at_ms: now_ms()?,
                })
                .map_err(err)?,
            )
            .map_err(err)?;
        let mut entries = vec![];
        let mut total = 0;
        let mut version = 1;
        if handover.is_none() {
            let profiles = read_json(&stage.join("profiles.json"))?;
            if super::workspace_desk::requires_note_sections_backup(&profiles) {
                version = WORKSPACE_NOTE_SECTIONS_BACKUP_VERSION;
            } else if super::workspace_desk::requires_new_backup(&profiles) {
                version = WORKSPACE_DESK_BACKUP_VERSION;
            } else if profiles["checklistTemplates"]
                .as_array()
                .is_some_and(|templates| !templates.is_empty())
            {
                version = CHECKLIST_CATALOG_BACKUP_VERSION;
            }
        }
        let options = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored)
            .unix_permissions(0o600);
        paths.sort();
        for name in paths {
            allowed_path(&name)?;
            if !folded.insert(name.to_lowercase()) {
                return Err("Dateinamen kollidieren auf anderen Plattformen".into());
            }
            let source = if name == "profiles.json" {
                stage.join(&name)
            } else if selected.as_deref() == Some(name.as_str()) {
                stage.join("project.json")
            } else {
                base.join(&name)
            };
            reject_links(&source)?;
            let mut source_file = fs::File::open(&source).map_err(err)?;
            let size = source_file.metadata().map_err(err)?.len();
            if size > MAX_FILE || entries.len() >= MAX_FILES || total + size > MAX_TOTAL {
                return Err("Sicherung überschreitet die Größen-/Dateigrenzen".into());
            }
            writer.start_file(&name, options).map_err(err)?;
            // Decide the manifest version from the exact project bytes written to the ZIP.
            let (actual, sha256) =
                if handover.is_none() && version == 1 && is_case_project_path(&name) {
                    if size > MAX_JSON {
                        return Err("JSON-Datei zu groß".into());
                    }
                    let mut bytes = Vec::new();
                    let result = copy_hash(&mut source_file, &mut bytes, size)?;
                    if has_osint_todo(&parse_json(&bytes)?) {
                        version = OSINT_TODO_BACKUP_VERSION;
                    }
                    writer.write_all(&bytes).map_err(err)?;
                    result
                } else {
                    copy_hash(&mut source_file, &mut writer, size)?
                };
            if actual != size {
                return Err("Datei während der Sicherung verändert".into());
            }
            total += size;
            entries.push(Entry {
                path: name,
                size,
                sha256,
            });
        }
        let manifest = Manifest {
            kind: if handover.is_some() {
                HANDOVER_KIND
            } else {
                BACKUP_KIND
            }
            .into(),
            version,
            application_version: env!("CARGO_PKG_VERSION").into(),
            handover: handover.as_ref().map(|h| h.metadata.clone()),
            entries,
        };
        writer.start_file("manifest.json", options).map_err(err)?;
        writer
            .write_all(&serde_json::to_vec_pretty(&manifest).map_err(err)?)
            .map_err(err)?;
        let file = writer.finish().map_err(err)?;
        file.sync_all().map_err(err)?;
        drop(file);
        // Re-read every ZIP member, verify hashes/references before publishing the finished file.
        let checked = stage.join("checked");
        let cases = extract_archive(&temporary, &checked, known_types, None, &manifest.kind)?;
        if handover.is_some() && cases != 1 {
            return Err("Die Weitergabe muss genau einen Vorgang enthalten.".into());
        }
        fs::rename(&temporary, destination).map_err(err)?;
        sync_dir(parent)?;
        Ok(
            serde_json::json!({"path":destination,"cases":cases,"files":manifest.entries.len(),"bytes":total}),
        )
    })();
    let _ = fs::remove_file(&temporary);
    // Exact internally generated temporary directory, never a user-selected path.
    let _ = fs::remove_dir_all(&stage);
    result
}

fn open_archive(
    archive: &Path,
    kind: &str,
) -> Result<(ZipArchive<fs::File>, Manifest, String), String> {
    reject_links(archive)?;
    let mut zip = ZipArchive::new(fs::File::open(archive).map_err(err)?).map_err(err)?;
    if zip.len() > MAX_FILES + 1 {
        return Err("Zu viele ZIP-Einträge".into());
    }
    let manifest_bytes = {
        let file = zip.by_name("manifest.json").map_err(err)?;
        if file.size() > MAX_JSON {
            return Err("Manifest zu groß".into());
        }
        let mut bytes = Vec::new();
        file.take(MAX_JSON + 1)
            .read_to_end(&mut bytes)
            .map_err(err)?;
        bytes
    };
    let manifest: Manifest = serde_json::from_slice(&manifest_bytes).map_err(err)?;
    if manifest.kind == BACKUP_KIND && kind == HANDOVER_KIND {
        return Err(
            "Diese Datei ist eine Vollsicherung. Bitte „ZIP wiederherstellen“ verwenden.".into(),
        );
    }
    if manifest.kind == HANDOVER_KIND && kind == BACKUP_KIND {
        return Err(
            "Diese Datei enthält einen einzelnen Vorgang. Bitte „Vorgang importieren“ verwenden."
                .into(),
        );
    }
    if manifest.kind == kind && manifest.version > max_manifest_version(kind) {
        return Err("Diese ZIP stammt aus einer neueren TraceLine-Version. Bitte TraceLine aktualisieren. Es wurde nichts übernommen.".into());
    }
    if manifest.kind != kind || manifest.version == 0 || manifest.entries.len() + 1 != zip.len() {
        return Err("Keine vollständige unterstützte ZIP-Sicherung".into());
    }
    let mut names = HashSet::new();
    let mut exact_names = HashSet::new();
    let mut total = 0;
    for entry in &manifest.entries {
        allowed_path(&entry.path)?;
        if !names.insert(entry.path.to_lowercase())
            || entry.size > MAX_FILE
            || entry.sha256.len() != 64
            || !entry.sha256.bytes().all(|byte| byte.is_ascii_hexdigit())
        {
            return Err("Ungültiges Manifest".into());
        }
        total += entry.size;
        if total > MAX_TOTAL {
            return Err("Entpackte Sicherung zu groß".into());
        }
        exact_names.insert(entry.path.as_str());
    }
    let mut zip_names = HashSet::new();
    for index in 0..zip.len() {
        let file = zip.by_index(index).map_err(err)?;
        if !zip_names.insert(file.name().to_lowercase())
            || file.is_dir()
            || file
                .unix_mode()
                .is_some_and(|m| m & 0o170000 != 0 && m & 0o170000 != 0o100000)
        {
            return Err("Doppelte ZIP-Pfade, Links oder Spezialdateien".into());
        }
        if file.name() != "manifest.json" && !exact_names.contains(file.name()) {
            return Err("Nicht deklarierte ZIP-Datei".into());
        }
    }
    if kind == HANDOVER_KIND {
        let mut ids = manifest
            .entries
            .iter()
            .filter_map(|entry| entry.path.split('/').nth(1));
        let id = ids.next().ok_or("Vorgang fehlt")?;
        if ids.any(|other| other != id)
            || !exact_names.contains(format!("Vorgaenge/{id}/project.json").as_str())
            || !exact_names.contains("profiles.json")
            || manifest.handover.is_none()
        {
            return Err("Die Weitergabe muss genau einen Vorgang enthalten.".into());
        }
    }
    let mut hash = Sha256::new();
    hash.update(zip.comment());
    hash.update([0]);
    hash.update(&manifest_bytes);
    Ok((zip, manifest, format!("{:x}", hash.finalize())))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Overlap {
    label: String,
    same_id: bool,
    same_label: bool,
}

fn overlaps(archive: &[(String, String)], current: &[(String, String)]) -> Vec<Overlap> {
    archive
        .iter()
        .filter_map(|(id, label)| {
            let same_id = current.iter().any(|(current_id, _)| current_id == id);
            let same_label = !label.is_empty()
                && current
                    .iter()
                    .any(|(_, current_label)| current_label.to_lowercase() == label.to_lowercase());
            (same_id || same_label).then(|| Overlap {
                label: if label.is_empty() {
                    id.clone()
                } else {
                    label.clone()
                },
                same_id,
                same_label,
            })
        })
        .collect()
}

fn project_identity(id: &str, project: &serde_json::Value) -> (String, String) {
    (
        id.to_owned(),
        project["case"]["caseNumber"]
            .as_str()
            .unwrap_or_default()
            .trim()
            .to_owned(),
    )
}

fn profile_identities(profiles: &serde_json::Value) -> Result<Vec<(String, String)>, String> {
    super::validate_profile_store(profiles)?;
    Ok(profiles["profiles"]
        .as_array()
        .ok_or("Profilbestand fehlt")?
        .iter()
        .map(|profile| {
            (
                profile["id"].as_str().unwrap_or_default().to_owned(),
                profile["name"]
                    .as_str()
                    .unwrap_or_default()
                    .trim()
                    .to_owned(),
            )
        })
        .collect())
}

fn archive_json(
    zip: &mut ZipArchive<fs::File>,
    entry: &Entry,
) -> Result<serde_json::Value, String> {
    if entry.size > MAX_JSON {
        return Err("JSON-Datei zu groß".into());
    }
    let mut file = zip.by_name(&entry.path).map_err(err)?;
    if file.size() != entry.size {
        return Err("ZIP-Größe stimmt nicht mit Manifest überein".into());
    }
    let mut bytes = Vec::new();
    let (size, hash) = copy_hash(&mut ArchiveReader(&mut file), &mut bytes, entry.size)?;
    if size != entry.size || hash != entry.sha256 {
        return Err("Beschädigte Sicherung: SHA-256 stimmt nicht überein".into());
    }
    parse_json(&bytes)
}

pub fn preview(base: &Path, archive: &Path) -> Result<serde_json::Value, String> {
    let (mut zip, manifest, fingerprint) = open_archive(archive, BACKUP_KIND)?;
    let mut cases = Vec::new();
    for entry in &manifest.entries {
        let parts: Vec<_> = entry.path.split('/').collect();
        if let ["Vorgaenge", id, "project.json"] = parts.as_slice() {
            let project = archive_json(&mut zip, entry)?;
            validate_project(&project, id)?;
            cases.push(project_identity(id, &project));
            if cases.len() > 500 {
                return Err("Mehr als 500 Vorgänge".into());
            }
        }
    }
    let profile_entry = manifest
        .entries
        .iter()
        .find(|entry| entry.path == "profiles.json")
        .ok_or("Profilbestand fehlt")?;
    let profiles = profile_identities(&archive_json(&mut zip, profile_entry)?)?;
    let current = (|| {
        let root = base.join("Vorgaenge");
        let mut current_cases = Vec::new();
        for item in fs::read_dir(&root).map_err(err)? {
            let directory = item.map_err(err)?.path();
            let Some(id) = directory.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            if id.starts_with('.') || !import_is_committed(&root, &directory)? {
                continue;
            }
            let path = directory.join("project.json");
            let project = read_json(&path)?;
            validate_project(&project, id)?;
            current_cases.push(project_identity(id, &project));
        }
        let profile_path = base.join("profiles.json");
        reject_links(&profile_path)?;
        let current_profiles = if profile_path.try_exists().map_err(err)? {
            profile_identities(&read_json(&profile_path)?)?
        } else {
            Vec::new()
        };
        Ok::<_, String>((current_cases, current_profiles))
    })();
    let comparison = current.ok().map(|(current_cases, current_profiles)| {
        serde_json::json!({
            "currentCases": current_cases.len(),
            "currentProfiles": current_profiles.len(),
            "caseOverlaps": overlaps(&cases, &current_cases),
            "profileOverlaps": overlaps(&profiles, &current_profiles),
        })
    });
    let date = serde_json::from_slice::<BackupOrigin>(zip.comment())
        .ok()
        .map(|origin| origin.created_at_ms);
    let file_date = fs::metadata(archive)
        .ok()
        .and_then(|m| m.created().or_else(|_| m.modified()).ok())
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64);
    Ok(serde_json::json!({
        "source": archive,
        "applicationVersion": manifest.application_version,
        "createdAtMs": date,
        "fileDateMs": file_date,
        "cases": cases.len(),
        "profiles": profiles.len(),
        "comparison": comparison,
        "fingerprint": fingerprint,
    }))
}

pub(super) fn preview_handover(archive: &Path) -> Result<serde_json::Value, String> {
    let (mut zip, manifest, fingerprint) = open_archive(archive, HANDOVER_KIND)?;
    let case_entry = manifest
        .entries
        .iter()
        .find(|entry| entry.path.ends_with("/project.json") && entry.path.split('/').count() == 3)
        .ok_or("Vorgang fehlt")?;
    let profiles = manifest
        .entries
        .iter()
        .find(|entry| entry.path == "profiles.json")
        .ok_or("Profilbestand fehlt")?;
    let project = archive_json(&mut zip, case_entry)?;
    validate_project(
        &project,
        case_entry.path.split('/').nth(1).ok_or("Vorgang fehlt")?,
    )?;
    let profiles = archive_json(&mut zip, profiles)?;
    super::validate_profile_store(&profiles)?;
    let profile = profiles["profiles"]
        .as_array()
        .and_then(|profiles| profiles.first());
    let mut result = manifest.handover.ok_or("Weitergabedaten fehlen")?;
    let result_map = result.as_object_mut().ok_or("Ungültige Weitergabedaten")?;
    result_map.insert("fingerprint".into(), serde_json::json!(fingerprint));
    result_map.insert("case".into(), project);
    result_map.insert("profile".into(), serde_json::json!(profile));
    Ok(result)
}

pub(super) fn extract(
    archive: &Path,
    destination: &Path,
    known_types: &[String],
    expected: Option<&str>,
) -> Result<usize, String> {
    extract_archive(archive, destination, known_types, expected, BACKUP_KIND)
}

pub(super) fn extract_archive(
    archive: &Path,
    destination: &Path,
    known_types: &[String],
    expected: Option<&str>,
    kind: &str,
) -> Result<usize, String> {
    let (mut zip, manifest, fingerprint) = open_archive(archive, kind)?;
    if expected.is_some_and(|expected| expected != fingerprint) {
        return Err(
            "Die ausgewählte ZIP wurde nach der Vorschau geändert. Bitte erneut prüfen.".into(),
        );
    }
    fs::create_dir_all(destination.join("Vorgaenge")).map_err(err)?;
    let mut directories = HashSet::new();
    directories.insert(destination.to_path_buf());
    directories.insert(destination.join("Vorgaenge"));
    for entry in &manifest.entries {
        let target = destination.join(allowed_path(&entry.path)?);
        reject_links(&target)?;
        fs::create_dir_all(target.parent().ok_or("Ungültiger ZIP-Pfad")?).map_err(err)?;
        for parent in target
            .ancestors()
            .skip(1)
            .take_while(|p| p.starts_with(destination))
        {
            directories.insert(parent.to_path_buf());
        }
        let mut input = zip.by_name(&entry.path).map_err(err)?;
        if input.size() != entry.size {
            return Err("ZIP-Größe stimmt nicht mit Manifest überein".into());
        }
        let mut output = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)
            .map_err(err)?;
        let (size, hash) = copy_hash(&mut ArchiveReader(&mut input), &mut output, entry.size)?;
        if size != entry.size || hash != entry.sha256 {
            return Err("Beschädigte Sicherung: SHA-256 stimmt nicht überein".into());
        }
        output.sync_all().map_err(err)?;
    }
    let count = validate_tree(destination, known_types)?;
    let mut directories: Vec<_> = directories.into_iter().collect();
    directories.sort_by_key(|path| std::cmp::Reverse(path.components().count()));
    for directory in directories {
        sync_dir(&directory)?;
    }
    Ok(count)
}

pub fn generation(base: &Path) -> Result<String, String> {
    let path = base.join("generation.json");
    if !path.exists() {
        return Ok(String::new());
    }
    read_json(&path)?
        .as_str()
        .map(str::to_owned)
        .ok_or("Ungültige Ablagegeneration".into())
}

pub fn invalidate_frontend_cache(base: &Path) -> Result<(), String> {
    write_json_atomic(
        &base.join("generation.json"),
        &serde_json::to_string(&id()?).map_err(err)?,
    )
}
pub fn recover(base: &Path) -> Result<(), String> {
    let journal_path = base.join("restore-pending.json");
    if !journal_path.exists() {
        return Ok(());
    }
    let j: Journal = serde_json::from_value(read_json(&journal_path)?).map_err(err)?;
    if !j.transaction.starts_with("restore-") || safe_component(&j.transaction, "") != j.transaction
    {
        return Err("Ungültiges Restore-Journal".into());
    }
    let transaction = base.join(format!(".{}", j.transaction));
    reject_links(&transaction)?;
    if generation(base)? != j.transaction {
        // Idempotent rollback if the durable generation commit was never reached.
        for (name, existed) in [("Vorgaenge", true), ("profiles.json", j.had_profiles)] {
            let previous = transaction.join("previous").join(name);
            let active = base.join(name);
            reject_links(&previous)?;
            reject_links(&active)?;
            if previous.exists() {
                if active.exists() {
                    fs::rename(&active, transaction.join(format!("aborted-{name}")))
                        .map_err(err)?;
                }
                fs::rename(previous, &active).map_err(err)?;
            } else if !existed
                && active.exists()
                && !transaction.join("incoming").join(name).exists()
            {
                fs::rename(&active, transaction.join(format!("aborted-{name}"))).map_err(err)?;
            }
        }
    }
    sync_dir(base)?;
    fs::rename(journal_path, transaction.join("finished.json")).map_err(err)?;
    sync_dir(base)
}
#[cfg(test)]
fn restore(
    base: &Path,
    archive: &Path,
    known_types: &[String],
) -> Result<serde_json::Value, String> {
    restore_with_backup(base, archive, known_types, None, || Ok(None))
}

pub fn restore_confirmed(
    base: &Path,
    archive: &Path,
    known_types: &[String],
    fingerprint: &str,
    portable_profiles: &str,
) -> Result<serde_json::Value, String> {
    restore_with_backup(base, archive, known_types, Some(fingerprint), || {
        let directory = base.join(".restore-backups");
        reject_links(&directory)?;
        fs::create_dir_all(&directory).map_err(err)?;
        sync_dir(base)?;
        let destination = directory.join(format!("TraceLine-vor-{}.zip", id()?));
        create_zip(base, &destination, &directory, portable_profiles, known_types)
            .map_err(|error| format!("Automatische Sicherung fehlgeschlagen. Der aktuelle Bestand bleibt erhalten. {error}"))?;
        Ok(Some(destination))
    })
}

fn restore_with_backup(
    base: &Path,
    archive: &Path,
    known_types: &[String],
    expected: Option<&str>,
    backup_current: impl FnOnce() -> Result<Option<PathBuf>, String>,
) -> Result<serde_json::Value, String> {
    recover(base)?;
    let token = id()?;
    let transaction = base.join(format!(".{token}"));
    fs::create_dir(&transaction).map_err(err)?;
    let incoming = transaction.join("incoming");
    let previous = transaction.join("previous");
    let preparation = (|| {
        let count = extract(archive, &incoming, known_types, expected)?;
        let backup_path = backup_current()?;
        fs::create_dir(&previous).map_err(err)?;
        sync_dir(&transaction)?;
        sync_dir(base)?;
        let journal = Journal {
            transaction: token.clone(),
            had_profiles: base.join("profiles.json").exists(),
        };
        write_json_atomic(
            &base.join("restore-pending.json"),
            &serde_json::to_string(&journal).map_err(err)?,
        )?;
        Ok::<_, String>((count, backup_path))
    })();
    let (count, backup_path) = match preparation {
        Ok(prepared) => prepared,
        Err(error) => {
            // If writing the journal reached its rename before an I/O error,
            // retire it through recovery before removing its staging tree.
            recover(base)?;
            let _ = fs::remove_dir_all(&transaction);
            return Err(error);
        }
    };
    let switched = (|| {
        for name in ["Vorgaenge", "profiles.json"] {
            let active = base.join(name);
            reject_links(&active)?;
            if active.exists() {
                fs::rename(&active, previous.join(name)).map_err(err)?;
            }
            fs::rename(incoming.join(name), active).map_err(err)?;
        }
        sync_dir(&previous)?;
        sync_dir(base)?;
        write_json_atomic(
            &base.join("generation.json"),
            &serde_json::to_string(&token).map_err(err)?,
        )?;
        Ok::<(), String>(())
    })();
    recover(base)?;
    if let Err(error) = switched {
        return Err(backup_path.as_ref().map_or_else(
            || error.clone(),
            |path| format!("{error}\nAutomatische Sicherung: {}", path.display()),
        ));
    }
    Ok(
        serde_json::json!({"cases":count,"previousPath":previous,"backupPath":backup_path,"generation":token}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn create(
        base: &Path,
        destination: &Path,
        profiles: &str,
    ) -> Result<serde_json::Value, String> {
        super::create(base, destination, profiles, &["person".into()])
    }
    fn restore(base: &Path, archive: &Path) -> Result<serde_json::Value, String> {
        super::restore(base, archive, &["person".into()])
    }

    struct Sandbox(PathBuf);
    impl Sandbox {
        fn new() -> Self {
            let path = fs::canonicalize(std::env::temp_dir())
                .unwrap()
                .join(format!("osint-backup-test-{}", id().unwrap()));
            fs::create_dir(&path).unwrap();
            Self(path)
        }
        fn base(&self, name: &str) -> PathBuf {
            let base = self.0.join(name);
            fs::create_dir_all(base.join("Vorgaenge")).unwrap();
            base
        }
    }
    impl Drop for Sandbox {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn profiles() -> String {
        json!({"version":1,"defaultProfileId":"qa-profile","profiles":[{"id":"qa-profile","name":"QA","values":{}}]}).to_string()
    }
    fn fixture(base: &Path, cid: &str) -> serde_json::Value {
        let dir = base.join("Vorgaenge").join(cid);
        for folder in ["Screenshots", "Belege", "Exporte"] {
            fs::create_dir_all(dir.join(folder)).unwrap();
        }
        fs::write(base.join("profiles.json"), profiles()).unwrap();
        fs::write(dir.join("Screenshots/image.png"), b"synthetic image bytes").unwrap();
        fs::write(dir.join("Belege/source.html"), b"<p>synthetic evidence</p>").unwrap();
        fs::write(dir.join("Exporte/report.pdf"), b"synthetic export").unwrap();
        let project = json!({"id":cid,"version":6,"case":{"caseNumber":"QA","reportProfileId":"qa-profile"},"modules":[{"id":"m1","type":"person","values":{"name":"Synthetic Person","pinnedFindingIds":["m2"]},"narrative":"Manueller Text","images":[{"id":"a1","storageRef":{"kind":"desktop-file","path":"Screenshots/image.png"}}],"attachments":[{"id":"a2","storageRef":{"kind":"desktop-file","path":"Belege/source.html"}}]}],"canvas":{"groups":[{"id":"g1","members":["m1"]}],"positions":{"m1":{"x":-12000,"y":20000}}}});
        fs::write(dir.join("project.json"), project.to_string()).unwrap();
        project
    }
    fn archive(path: &Path, files: Vec<(&str, Vec<u8>)>, mutate: impl FnOnce(&mut Manifest)) {
        let mut manifest = Manifest {
            kind: "osint-full-backup".into(),
            version: 1,
            application_version: "0.18.0".into(),
            handover: None,
            entries: files
                .iter()
                .map(|(path, bytes)| Entry {
                    path: (*path).into(),
                    size: bytes.len() as u64,
                    sha256: format!("{:x}", Sha256::digest(bytes)),
                })
                .collect(),
        };
        mutate(&mut manifest);
        let mut zip = ZipWriter::new(fs::File::create(path).unwrap());
        let options =
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (name, bytes) in files {
            zip.start_file(name, options).unwrap();
            zip.write_all(&bytes).unwrap();
        }
        zip.start_file("manifest.json", options).unwrap();
        zip.write_all(&serde_json::to_vec(&manifest).unwrap())
            .unwrap();
        zip.finish().unwrap();
    }

    #[test]
    fn preview_reads_legacy_zip_and_distinguishes_number_and_id_overlaps() {
        let s = Sandbox::new();
        let current = s.base("current");
        fixture(&current, "active");
        let zip = s.0.join("old.zip");
        let project =
            json!({"id":"legacy","version":6,"case":{"caseNumber":"QA"},"modules":[],"canvas":{}});
        archive(
            &zip,
            vec![
                ("profiles.json", profiles().into_bytes()),
                (
                    "Vorgaenge/legacy/project.json",
                    project.to_string().into_bytes(),
                ),
            ],
            |_| {},
        );
        let result = preview(&current, &zip).unwrap();
        assert_eq!(result["applicationVersion"], "0.18.0");
        assert!(result["createdAtMs"].is_null());
        assert!(result["fileDateMs"].is_u64());
        assert_eq!(
            (result["cases"].as_u64(), result["profiles"].as_u64()),
            (Some(1), Some(1))
        );
        assert_eq!(
            result["comparison"]["caseOverlaps"][0],
            json!({"label":"QA","sameId":false,"sameLabel":true})
        );
        assert_eq!(
            result["comparison"]["profileOverlaps"][0],
            json!({"label":"QA","sameId":true,"sameLabel":true})
        );
        assert!(current.join("Vorgaenge/active/project.json").is_file());
        assert!(!current.join(".restore-backups").exists());
    }

    #[test]
    fn confirmed_restore_keeps_verified_backup_of_the_previous_store() {
        let s = Sandbox::new();
        let current = s.base("current");
        let incoming = s.base("incoming");
        let previous = fixture(&current, "old");
        fixture(&incoming, "new");
        let zip = s.0.join("incoming.zip");
        create(&incoming, &zip, &profiles()).unwrap();
        let reviewed = preview(&current, &zip).unwrap();
        assert!(reviewed["createdAtMs"].is_u64());
        let fingerprint = reviewed["fingerprint"].as_str().unwrap();
        let result =
            restore_confirmed(&current, &zip, &["person".into()], fingerprint, &profiles())
                .unwrap();
        let safety_zip = Path::new(result["backupPath"].as_str().unwrap());
        assert!(safety_zip.starts_with(current.join(".restore-backups")));
        assert!(current.join("Vorgaenge/new/project.json").is_file());
        assert!(Path::new(result["previousPath"].as_str().unwrap())
            .join("Vorgaenge/old/Exporte/report.pdf")
            .is_file());
        let recovered = s.base("recovered");
        restore(&recovered, safety_zip).unwrap();
        assert_eq!(
            read_json(&recovered.join("Vorgaenge/old/project.json")).unwrap(),
            previous
        );
        assert_eq!(
            fs::read(recovered.join("Vorgaenge/old/Belege/source.html")).unwrap(),
            b"<p>synthetic evidence</p>"
        );
    }

    #[test]
    fn changed_zip_after_preview_aborts_before_safety_backup() {
        let s = Sandbox::new();
        let current = s.base("current");
        let previous = fixture(&current, "old");
        let zip = s.0.join("incoming.zip");
        archive(
            &zip,
            vec![("profiles.json", profiles().into_bytes())],
            |_| {},
        );
        let reviewed = preview(&current, &zip).unwrap();
        archive(
            &zip,
            vec![("profiles.json", profiles().into_bytes())],
            |manifest| {
                manifest.application_version = "0.18.1".into();
            },
        );
        let result = restore_confirmed(
            &current,
            &zip,
            &["person".into()],
            reviewed["fingerprint"].as_str().unwrap(),
            &profiles(),
        );
        assert!(result.unwrap_err().contains("nach der Vorschau geändert"));
        assert!(!current.join(".restore-backups").exists());
        assert_eq!(
            read_json(&current.join("Vorgaenge/old/project.json")).unwrap(),
            previous
        );
    }

    #[test]
    fn safety_destination_io_error_blocks_replacement() {
        let s = Sandbox::new();
        let current = s.base("current");
        let previous = fixture(&current, "old");
        let zip = s.0.join("incoming.zip");
        archive(
            &zip,
            vec![("profiles.json", profiles().into_bytes())],
            |_| {},
        );
        let reviewed = preview(&current, &zip).unwrap();
        fs::write(current.join(".restore-backups"), "synthetic path collision").unwrap();
        let result = restore_confirmed(
            &current,
            &zip,
            &["person".into()],
            reviewed["fingerprint"].as_str().unwrap(),
            &profiles(),
        );
        assert!(result.is_err());
        assert_eq!(
            read_json(&current.join("Vorgaenge/old/project.json")).unwrap(),
            previous
        );
        assert_eq!(generation(&current).unwrap(), "");
        assert!(!current.join("restore-pending.json").exists());
    }

    #[test]
    fn disk_full_during_safety_backup_preserves_live_cases_and_profiles() {
        let s = Sandbox::new();
        let current = s.base("current");
        let previous = fixture(&current, "old");
        let zip = s.0.join("incoming.zip");
        archive(
            &zip,
            vec![(
                "profiles.json",
                json!({"profiles":[]}).to_string().into_bytes(),
            )],
            |_| {},
        );
        let reviewed = preview(&current, &zip).unwrap();
        let full = std::io::Error::from(std::io::ErrorKind::StorageFull).to_string();
        let result = restore_with_backup(
            &current,
            &zip,
            &["person".into()],
            reviewed["fingerprint"].as_str(),
            || Err(full.clone()),
        );
        assert_eq!(result.unwrap_err(), full);
        assert_eq!(
            read_json(&current.join("Vorgaenge/old/project.json")).unwrap(),
            previous
        );
        assert_eq!(
            fs::read_to_string(current.join("profiles.json")).unwrap(),
            profiles()
        );
        assert_eq!(generation(&current).unwrap(), "");
        assert!(!current.join("restore-pending.json").exists());
        assert_eq!(fs::read_dir(&current).unwrap().count(), 2);
    }

    #[test]
    fn full_round_trip_preserves_files_profiles_and_previous_state() {
        let s = Sandbox::new();
        let source = s.base("source");
        let target = s.base("target");
        let expected = fixture(&source, "qa-case");
        fixture(&source, "qa-second");
        fixture(&target, "previous-case");
        fs::write(source.join("settings.json"), b"excluded model path").unwrap();
        let zip = s.0.join("backup.zip");
        let result = create(&source, &zip, &profiles()).unwrap();
        assert_eq!(result["cases"], 2);
        assert_eq!(result["files"], 9);
        let result = restore(&target, &zip).unwrap();
        assert_eq!(
            read_json(&target.join("Vorgaenge/qa-case/project.json")).unwrap(),
            expected
        );
        assert_eq!(
            fs::read(target.join("Vorgaenge/qa-case/Exporte/report.pdf")).unwrap(),
            b"synthetic export"
        );
        assert!(!target.join("Vorgaenge/previous-case").exists());
        assert!(!target.join("settings.json").exists());
        assert!(Path::new(result["previousPath"].as_str().unwrap())
            .join("Vorgaenge/previous-case/project.json")
            .is_file());
        assert_eq!(generation(&target).unwrap(), result["generation"]);
        recover(&target).unwrap();
    }
    #[test]
    fn profiles_with_templates_and_phrases_travel_unchanged_through_the_zip() {
        let s = Sandbox::new();
        let source = s.base("phrase-source");
        let target = s.base("phrase-target");
        let current: Vec<String> = ["instagram", "person", "docCard"]
            .map(String::from)
            .to_vec();
        fixture(&source, "phrase-case");
        let store = json!({"version":2,"defaultProfileId":"qa-profile","profiles":[{"id":"qa-profile","name":"QA","values":{}}],
            "workspaces":[{"id":"qa-person","kind":"person","name":"QA Person","color":"#224466"}],
            "caseTemplates":[crate::case_templates::test_template("qa-person")],
            "phrases":[{"id":"p1","title":"Auswertung","category":"Digitale Belege","text":"Die Auswertung erfolgte mit forensischer Software."},{"id":"p2","text":"Die Rohdaten liegen gesichert vor."}]});
        fs::write(source.join("profiles.json"), store.to_string()).unwrap();
        let zip = s.0.join("phrases.zip");
        super::create(&source, &zip, &store.to_string(), &current).unwrap();
        super::restore(&target, &zip, &current).unwrap();
        assert_eq!(read_json(&target.join("profiles.json")).unwrap(), store);
        let mut invalid = store.clone();
        invalid["caseTemplates"][0]["workspaceId"] = json!("qa-unknown");
        assert!(super::create(
            &source,
            &s.0.join("invalid-template.zip"),
            &invalid.to_string(),
            &current
        )
        .is_err());
        recover(&target).unwrap();
    }
    #[test]
    fn mixed_store_with_all_three_modes_round_trips_and_old_versions_refuse_whole_backup() {
        let s = Sandbox::new();
        let source = s.base("mixed-source");
        let target = s.base("mixed-target");
        let current: Vec<String> = ["instagram", "person", "docCard"]
            .map(String::from)
            .to_vec();
        let mut expected = Vec::new();
        for (cid, project) in [
            (
                "osint-case",
                json!({"id":"osint-case","version":6,"mode":"osint","reportEnabled":false,"case":{"caseNumber":"OSINT-QA"},"modules":[{"id":"o1","type":"instagram","values":{"username":"synthetisch.qa"}}],"canvas":{}}),
            ),
            (
                "doc-case",
                json!({"id":"doc-case","version":6,"mode":"documentation","case":{"caseNumber":"DOK-QA"},"modules":[{"id":"d1","type":"docCard","values":{"title":"Vermerk","cardNote":"Synthetische Notiz","attachmentNumber":1},"attachments":[{"id":"f1","name":"Vermerk.txt","storageRef":{"kind":"desktop-file","path":"Belege/f1_Vermerk.txt"},"content":{"status":"ok","kind":"text","parts":[{"label":"Text","page":null,"ocr":false,"text":"Synthetischer Inhalt"}]}}]}],"canvas":{}}),
            ),
            (
                "report-case",
                json!({"id":"report-case","version":6,"mode":"documentationReport","case":{"caseNumber":"BER-QA"},"modules":[{"id":"r1","type":"docCard","values":{"title":"Anzeige","cardNote":"Synthetisch"}}],"canvas":{},"investigation":{"paragraphs":{"r1":{"status":"accepted","text":"Ausgangspunkt ist „Anzeige“.","fingerprint":"0a1b2c3d","confirmedIssues":false}},"results":"Ergebnis","assessment":""}}),
            ),
        ] {
            let dir = source.join("Vorgaenge").join(cid);
            fs::create_dir_all(dir.join("Belege")).unwrap();
            if cid == "doc-case" {
                fs::write(dir.join("Belege/f1_Vermerk.txt"), b"Synthetischer Inhalt").unwrap();
            }
            fs::write(dir.join("project.json"), project.to_string()).unwrap();
            expected.push((cid, project));
        }
        fs::write(source.join("profiles.json"), profiles()).unwrap();
        let zip = s.0.join("mixed.zip");
        assert_eq!(
            super::create(&source, &zip, &profiles(), &current).unwrap()["cases"],
            3
        );
        // An older app without the card type refuses the whole backup and changes nothing.
        fixture(&target, "previous-case");
        let old: Vec<String> = ["instagram", "person"].map(String::from).to_vec();
        assert!(super::restore(&target, &zip, &old).is_err());
        assert!(target
            .join("Vorgaenge/previous-case/project.json")
            .is_file());
        // The current app restores all three modes with cards, file text and report paragraphs.
        assert_eq!(super::restore(&target, &zip, &current).unwrap()["cases"], 3);
        for (cid, project) in expected {
            assert_eq!(
                read_json(&target.join("Vorgaenge").join(cid).join("project.json")).unwrap(),
                project
            );
        }
        assert_eq!(
            fs::read(target.join("Vorgaenge/doc-case/Belege/f1_Vermerk.txt")).unwrap(),
            b"Synthetischer Inhalt"
        );
        recover(&target).unwrap();
    }

    fn todo_types() -> Vec<String> {
        ["instagram", "docCard", "todoCard"]
            .map(String::from)
            .to_vec()
    }
    fn todo_case(base: &Path, cid: &str, mode: Option<&str>, todo: bool) -> serde_json::Value {
        let dir = base.join("Vorgaenge").join(cid);
        fs::create_dir_all(dir.join("Screenshots")).unwrap();
        fs::write(dir.join("Screenshots/beleg.png"), b"synthetic QA evidence").unwrap();
        let mut modules = vec![
            json!({"id":"i1","type":"instagram","values":{"username":"qa.synthetisch"},
            "images":[{"id":"b1","name":"beleg.png","sha256":format!("{:x}", Sha256::digest(b"synthetic QA evidence")),
            "storageRef":{"kind":"desktop-file","path":"Screenshots/beleg.png"}}]}),
        ];
        if todo {
            modules.push(json!({"id":"t1","type":"todoCard","values":{"title":"QA-TODO",
                "items":[{"id":"a","text":"ALPHA","done":true},{"id":"b","text":"BETA","done":false}],"includeInReport":true}}));
        }
        let mut project =
            json!({"id":cid,"version":6,"case":{"caseNumber":cid},"modules":modules,"canvas":{}});
        if let Some(mode) = mode {
            project["mode"] = json!(mode);
        }
        fs::write(base.join("profiles.json"), profiles()).unwrap();
        fs::write(dir.join("project.json"), project.to_string()).unwrap();
        project
    }
    fn manifest_version(path: &Path) -> u64 {
        let mut zip = ZipArchive::new(fs::File::open(path).unwrap()).unwrap();
        let manifest: serde_json::Value =
            serde_json::from_reader(zip.by_name("manifest.json").unwrap()).unwrap();
        manifest["version"].as_u64().unwrap()
    }

    #[test]
    fn backups_without_a_checklist_catalog_use_the_osint_todo_compatibility_rule() {
        let s = Sandbox::new();
        for (index, (cases, expected)) in [
            (vec![(Some("osint"), true)], 2),
            (vec![(None, true)], 2),
            (vec![(Some("osint"), false)], 1),
            (vec![(Some("documentationReport"), true)], 1),
            (vec![(Some("documentation"), true)], 1),
            (
                vec![(Some("documentationReport"), true), (Some("osint"), false)],
                1,
            ),
            (
                vec![(Some("documentationReport"), true), (Some("osint"), true)],
                2,
            ),
        ]
        .into_iter()
        .enumerate()
        {
            let base = s.base(&format!("store-{index}"));
            for (case, (mode, todo)) in cases.into_iter().enumerate() {
                todo_case(&base, &format!("case-{case}"), mode, todo);
            }
            let zip = s.0.join(format!("backup-{index}.zip"));
            super::create(&base, &zip, &profiles(), &todo_types()).unwrap();
            assert_eq!(manifest_version(&zip), expected, "case set {index}");
        }
        // The single-case handover keeps its own format and version.
        let base = s.base("handover");
        let project = todo_case(&base, "osint-todo", Some("osint"), true);
        let zip = s.0.join("handover.zip");
        create_handover(
            &base,
            &zip,
            &profiles(),
            &todo_types(),
            HandoverArchive {
                case_id: "osint-todo",
                project: &project,
                metadata: &json!({"qa": true}),
            },
        )
        .unwrap();
        assert_eq!(manifest_version(&zip), 1);
    }

    #[test]
    fn checklist_catalog_survives_both_restore_paths_and_automatic_backup() {
        let s = Sandbox::new();
        let source = s.base("checklist-source");
        let link_task = "Beleg zuordnen https://example.test/mail?q=qa";
        let stored =
            json!({"id":"qa","title":"E-Mail-Recherche","tasks":["Quelle notieren",link_task]});
        let incoming = json!({"version":2,"profiles":[],"checklistTemplates":[stored]});
        let empty = s.0.join("catalog-only.zip");
        super::create(&source, &empty, &incoming.to_string(), &todo_types()).unwrap();
        assert_eq!(manifest_version(&empty), 3);

        let mut project = todo_case(&source, "osint-todo", Some("osint"), true);
        project["modules"][1]["values"]["items"][0]["text"] = json!(link_task);
        fs::write(
            source.join("Vorgaenge/osint-todo/project.json"),
            project.to_string(),
        )
        .unwrap();
        let file = s.0.join("checklists.zip");
        super::create(&source, &file, &incoming.to_string(), &todo_types()).unwrap();
        assert_eq!(manifest_version(&file), 3);

        let target = s.base("checklist-target");
        let local = json!({"id":"qa","title":"E-Mail-Recherche","tasks":["Andere Aufgabe"]});
        let current = json!({"version":2,"profiles":[],"checklistTemplates":[local]});
        fs::write(target.join("profiles.json"), current.to_string()).unwrap();
        let reviewed = preview(&target, &file).unwrap();
        let fingerprint = reviewed["fingerprint"].as_str().unwrap();
        for name in ["Testimport", "Erneuter Import"] {
            let result =
                crate::workspace_import::import(&target, &file, &todo_types(), fingerprint, name)
                    .unwrap();
            let batch = result["workspace"]["id"].as_str().unwrap();
            let copy = read_json(
                &target
                    .join("Vorgaenge")
                    .join(crate::workspace_import::case_id(batch, 0))
                    .join("project.json"),
            )
            .unwrap();
            assert_eq!(copy["modules"], project["modules"]);
        }
        let imported = read_json(&target.join("profiles.json")).unwrap();
        assert_eq!(imported["checklistTemplates"].as_array().unwrap().len(), 2);
        assert_eq!(imported["checklistTemplates"][0], local);
        let copy = &imported["checklistTemplates"][1];
        assert_ne!(copy["id"], stored["id"]);
        assert_eq!(copy["title"], stored["title"]);
        assert_eq!(copy["tasks"], stored["tasks"]);

        let result = restore_confirmed(
            &target,
            &file,
            &todo_types(),
            fingerprint,
            &imported.to_string(),
        )
        .unwrap();
        assert_eq!(
            read_json(&target.join("profiles.json")).unwrap()["checklistTemplates"],
            incoming["checklistTemplates"]
        );
        assert_eq!(
            read_json(&target.join("Vorgaenge/osint-todo/project.json")).unwrap(),
            project
        );
        let safety = Path::new(result["backupPath"].as_str().unwrap());
        assert_eq!(manifest_version(safety), 3);
        let extracted = s.0.join("extracted");
        extract(safety, &extracted, &todo_types(), None).unwrap();
        assert_eq!(
            read_json(&extracted.join("profiles.json")).unwrap(),
            imported
        );
    }

    #[test]
    fn personal_desk_backup_preserves_notes_tasks_and_remaps_only_imported_case_links() {
        let s = Sandbox::new();
        let source = s.base("desk-source");
        let mut project = fixture(&source, "qa-case");
        project["workspaceId"] = json!("alice");
        fs::write(
            source.join("Vorgaenge/qa-case/project.json"),
            project.to_string(),
        )
        .unwrap();
        let source_profiles = json!({
            "version":2, "profiles":[{"id":"qa-profile","name":"QA","values":{}}],
            "workspaces":[{"id":"alice","name":"QA Alice","kind":"person","color":"#546787",
                "desk":{"note":"Erste Zeile\nZweite Zeile","tasks":[
                    {"id":"a","text":"Quelle dokumentieren","done":true,"dueDate":"2028-02-29","caseId":"qa-case"},
                    {"id":"b","text":"Rückfrage notieren","done":false,"dueDate":"","caseId":"not-archived"}
                ]}},
                {"id":"bob","name":"QA Bob","kind":"person","color":"#123456",
                    "desk":{"note":"Eigene Notiz","tasks":[
                        {"id":"c","text":"Verschobener Vorgang","done":false,"dueDate":"","caseId":"qa-case"}
                    ]}}]
        });
        let zip = s.0.join("workspace-desk.zip");
        create(&source, &zip, &source_profiles.to_string()).unwrap();
        assert_eq!(manifest_version(&zip), 4);

        let target = s.base("desk-target");
        fixture(&target, "qa-case");
        let fp = preview(&target, &zip).unwrap()["fingerprint"]
            .as_str()
            .unwrap()
            .to_owned();
        let imported = crate::workspace_import::import(
            &target,
            &zip,
            &["person".into()],
            &fp,
            "Gesicherte Vorgänge",
        )
        .unwrap();
        let workspace = &imported["workspace"];
        let batch = workspace["id"].as_str().unwrap();
        let entries = &workspace["savedDesks"];
        assert_eq!(entries[0]["name"], "QA Alice");
        assert_eq!(
            entries[0]["desk"]["tasks"][0]["caseId"],
            crate::workspace_import::case_id(batch, 0)
        );
        assert_eq!(entries[0]["desk"]["tasks"][0]["done"], true);
        assert_eq!(entries[0]["desk"]["tasks"][0]["dueDate"], "2028-02-29");
        assert_eq!(entries[0]["desk"]["tasks"][1]["caseId"], "");
        assert_eq!(entries[1]["desk"]["note"], "Eigene Notiz");
        assert_eq!(entries[1]["desk"]["tasks"][0]["caseId"], "");
        let current = read_json(&target.join("profiles.json")).unwrap();
        assert_eq!(current["workspaces"][0], *workspace);

        let result =
            restore_confirmed(&target, &zip, &["person".into()], &fp, &current.to_string())
                .unwrap();
        assert_eq!(
            read_json(&target.join("profiles.json")).unwrap(),
            source_profiles
        );
        assert_eq!(
            manifest_version(Path::new(result["backupPath"].as_str().unwrap())),
            4
        );

        let mut malformed = source_profiles;
        malformed["workspaces"][0]["desk"]["tasks"][0]["dueDate"] = json!("2026-02-29");
        let invalid = s.0.join("invalid-desk.zip");
        assert!(create(&source, &invalid, &malformed.to_string()).is_err());
        assert!(!invalid.exists());
    }

    #[test]
    fn workspace_note_sections_use_manifest_five_and_reject_malformed_entries() {
        let s = Sandbox::new();
        let source = s.base("notes-source");
        fixture(&source, "qa-case");
        let note = |id: &str, text: &str, at: &str| json!({"id":id,"text":text,"createdAt":at,"updatedAt":""});
        let source_profiles = json!({
            "version":2, "profiles":[{"id":"qa-profile","name":"QA","values":{}}],
            "workspaces":[{"id":"alice","name":"QA Alice","kind":"person","color":"#546787",
                "desk":{"tasks":[],"notes":[
                    note("legacy-note", "Frühere Notiz", ""),
                    note("n2", "Rückfrage <QA>\nZweite Zeile", "2026-12-08T19:41:50.884Z")
                ]}}]
        });
        let zip = s.0.join("workspace-notes.zip");
        create(&source, &zip, &source_profiles.to_string()).unwrap();
        assert_eq!(manifest_version(&zip), 5);

        let target = s.base("notes-target");
        fixture(&target, "qa-case");
        let fp = preview(&target, &zip).unwrap()["fingerprint"]
            .as_str()
            .unwrap()
            .to_owned();
        let imported = crate::workspace_import::import(
            &target,
            &zip,
            &["person".into()],
            &fp,
            "Gesicherte Vorgänge",
        )
        .unwrap();
        assert_eq!(
            imported["workspace"]["savedDesks"][0]["desk"]["notes"],
            source_profiles["workspaces"][0]["desk"]["notes"]
        );
        let current = read_json(&target.join("profiles.json")).unwrap();
        restore_confirmed(&target, &zip, &["person".into()], &fp, &current.to_string()).unwrap();
        assert_eq!(
            read_json(&target.join("profiles.json")).unwrap(),
            source_profiles
        );

        // An empty section list still carries the v262 field that v259–v261 reject.
        let mut empty = source_profiles.clone();
        empty["workspaces"][0]["desk"]["notes"] = json!([]);
        let empty_zip = s.0.join("empty-notes.zip");
        create(&source, &empty_zip, &empty.to_string()).unwrap();
        assert_eq!(manifest_version(&empty_zip), 5);

        for (index, broken) in [
            note("n2", "   ", "2026-12-08T19:41:50.884Z"),
            note("n2", "\u{feff}", ""),
            note("n2", "Text", "2026-12-08 19:41"),
            note("n2", "Text", "2026-02-30T10:00:00Z"),
            note("legacy-note", "Doppelte Kennung", ""),
            json!({"id":"n2","text":"Text","createdAt":"","updatedAt":"","extra":true}),
        ]
        .into_iter()
        .enumerate()
        {
            let mut malformed = source_profiles.clone();
            malformed["workspaces"][0]["desk"]["notes"][1] = broken;
            let invalid = s.0.join(format!("invalid-notes-{index}.zip"));
            assert!(
                create(&source, &invalid, &malformed.to_string()).is_err(),
                "case {index}"
            );
            assert!(!invalid.exists());
        }

        let mut too_many = source_profiles.clone();
        too_many["workspaces"][0]["desk"] = json!({
            "tasks": [],
            "note": "Noch eine alte Notiz",
            "notes": (0..200).map(|id| note(&format!("qa-{id}"), "Abschnitt", "")).collect::<Vec<_>>(),
        });
        let invalid = s.0.join("too-many-migrated-notes.zip");
        assert!(create(&source, &invalid, &too_many.to_string()).is_err());
        assert!(!invalid.exists());
    }

    #[test]
    fn osint_todo_backups_restore_both_ways_and_safety_backup_uses_version_two() {
        let s = Sandbox::new();
        let source = s.base("source");
        let project = todo_case(&source, "osint-todo", Some("osint"), true);
        let zip = s.0.join("osint-todo.zip");
        super::create(&source, &zip, &profiles(), &todo_types()).unwrap();
        assert_eq!(manifest_version(&zip), 2);
        // Replace the whole store: the previous store already holds an OSINT To-do
        // card, so its automatic safety backup needs version 2 as well.
        let target = s.base("target");
        let previous = todo_case(&target, "previous", None, true);
        let reviewed = preview(&target, &zip).unwrap();
        let result = restore_confirmed(
            &target,
            &zip,
            &todo_types(),
            reviewed["fingerprint"].as_str().unwrap(),
            &profiles(),
        )
        .unwrap();
        assert_eq!(
            read_json(&target.join("Vorgaenge/osint-todo/project.json")).unwrap(),
            project
        );
        assert_eq!(
            fs::read(target.join("Vorgaenge/osint-todo/Screenshots/beleg.png")).unwrap(),
            b"synthetic QA evidence"
        );
        let safety = Path::new(result["backupPath"].as_str().unwrap());
        assert_eq!(manifest_version(safety), 2);
        let recovered = s.base("recovered");
        super::restore(&recovered, safety, &todo_types()).unwrap();
        assert_eq!(
            read_json(&recovered.join("Vorgaenge/previous/project.json")).unwrap(),
            previous
        );
        recover(&target).unwrap();
        // Open as separate workspace: the same extraction path as the import.
        let extracted = s.0.join("workspace");
        assert_eq!(
            extract(
                &zip,
                &extracted,
                &todo_types(),
                Some(reviewed["fingerprint"].as_str().unwrap())
            )
            .unwrap(),
            1
        );
        assert_eq!(
            read_json(&extracted.join("Vorgaenge/osint-todo/project.json")).unwrap(),
            project
        );
        // A store without OSINT To-do keeps a version-1 safety backup.
        let plain = s.base("plain");
        todo_case(&plain, "plain", Some("osint"), false);
        let reviewed = preview(&plain, &zip).unwrap();
        let result = restore_confirmed(
            &plain,
            &zip,
            &todo_types(),
            reviewed["fingerprint"].as_str().unwrap(),
            &profiles(),
        )
        .unwrap();
        assert_eq!(
            manifest_version(Path::new(result["backupPath"].as_str().unwrap())),
            1
        );
        recover(&plain).unwrap();
    }

    #[test]
    fn existing_version_one_backups_with_osint_todo_still_restore() {
        // ZIPs written by v252 carry version 1 although they hold an OSINT To-do card.
        let s = Sandbox::new();
        let source = s.base("v252");
        let project = todo_case(&source, "osint-todo", Some("osint"), true);
        let zip = s.0.join("v252.zip");
        archive(
            &zip,
            vec![
                ("profiles.json", profiles().into_bytes()),
                (
                    "Vorgaenge/osint-todo/project.json",
                    project.to_string().into_bytes(),
                ),
                (
                    "Vorgaenge/osint-todo/Screenshots/beleg.png",
                    b"synthetic QA evidence".to_vec(),
                ),
            ],
            |manifest| manifest.application_version = "0.21.0".into(),
        );
        assert_eq!(manifest_version(&zip), 1);
        let target = s.base("target");
        assert_eq!(preview(&target, &zip).unwrap()["cases"], 1);
        assert_eq!(
            super::restore(&target, &zip, &todo_types()).unwrap()["cases"],
            1
        );
        assert_eq!(
            read_json(&target.join("Vorgaenge/osint-todo/project.json")).unwrap(),
            project
        );
        recover(&target).unwrap();
    }

    #[test]
    fn unknown_manifest_versions_are_refused_before_anything_changes() {
        let s = Sandbox::new();
        let target = s.base("target");
        let old = fixture(&target, "previous");
        let zip = s.0.join("future.zip");
        for version in [0, 6, 999] {
            archive(
                &zip,
                vec![("profiles.json", profiles().into_bytes())],
                |manifest| manifest.version = version,
            );
            let error = preview(&target, &zip).unwrap_err();
            if version > 0 {
                assert!(error.contains("neueren TraceLine-Version"), "{error}");
            }
            assert!(restore(&target, &zip).is_err());
        }
        // Handovers stay at version 1; version 2 is not a handover format.
        archive(
            &zip,
            vec![("profiles.json", profiles().into_bytes())],
            |manifest| {
                manifest.kind = HANDOVER_KIND.into();
                manifest.version = 2;
                manifest.handover = Some(json!({"qa": true}));
            },
        );
        assert!(preview_handover(&zip)
            .unwrap_err()
            .contains("neueren TraceLine-Version"));
        assert_eq!(
            read_json(&target.join("Vorgaenge/previous/project.json")).unwrap(),
            old
        );
        assert!(!target.join(".restore-backups").exists());
    }

    /// Opt-in: ZIPs from desktop stores written by older app versions
    /// (OSINT_LEGACY_ROOT/<version>/desktop-store) restore unchanged with the
    /// current module types (OSINT_KNOWN_TYPES).
    #[test]
    #[ignore = "needs synthetic legacy stores from tmp/legacy-backups-*/generate.mjs"]
    fn legacy_desktop_stores_restore_with_current_types() {
        let root = PathBuf::from(std::env::var("OSINT_LEGACY_ROOT").unwrap());
        let types: Vec<String> = std::env::var("OSINT_KNOWN_TYPES")
            .unwrap()
            .split(',')
            .filter(|t| !t.is_empty())
            .map(String::from)
            .collect();
        assert!(types.iter().any(|t| t == "docCard"));
        let s = Sandbox::new();
        for version in ["v158", "v174", "v176", "v179"] {
            let store = fs::canonicalize(root.join(version).join("desktop-store")).unwrap();
            // Exactly what the old app handed to the ZIP writer in its own "Vollsicherung".
            let call = root.join(version).join("backup-call");
            let old_types: Vec<String> =
                serde_json::from_slice(&fs::read(call.join("known-types.json")).unwrap()).unwrap();
            assert!(!old_types.iter().any(|t| t == "docCard"), "{version}");
            let zip = root.join(version).join("desktop-backup.zip");
            let _ = fs::remove_file(&zip);
            let created = super::create(
                &store,
                &zip,
                &fs::read_to_string(call.join("profiles.json")).unwrap(),
                &old_types,
            )
            .unwrap();
            let target = s.base(&format!("legacy-{version}"));
            let restored = super::restore(&target, &zip, &types).unwrap();
            assert_eq!(restored["cases"], created["cases"], "{version}");
            assert_eq!(restored["cases"], 2, "{version}");
            for entry in fs::read_dir(store.join("Vorgaenge")).unwrap() {
                let case = entry.unwrap().path();
                let name = case.file_name().unwrap();
                for file in fs::read_dir(&case).unwrap().map(|e| e.unwrap().path()) {
                    if file.is_file() {
                        assert_eq!(
                            fs::read(&file).unwrap(),
                            fs::read(
                                target
                                    .join("Vorgaenge")
                                    .join(name)
                                    .join(file.file_name().unwrap())
                            )
                            .unwrap(),
                            "{version}"
                        );
                    }
                }
                for folder in ["Screenshots", "Belege"] {
                    for file in fs::read_dir(case.join(folder))
                        .into_iter()
                        .flatten()
                        .map(|e| e.unwrap().path())
                    {
                        assert_eq!(
                            fs::read(&file).unwrap(),
                            fs::read(
                                target
                                    .join("Vorgaenge")
                                    .join(name)
                                    .join(folder)
                                    .join(file.file_name().unwrap())
                            )
                            .unwrap(),
                            "{version}"
                        );
                    }
                }
            }
            // Copy the restored store next to the input for the browser-side check.
            let copy = root.join(version).join("restored-store");
            let _ = fs::remove_dir_all(&copy);
            copy_tree(&target, &copy);
            println!(
                "{version}: {} cases, {} files",
                restored["cases"], created["files"]
            );
        }
    }

    /// Opt-in: restore a backup the user explicitly provided (OSINT_USER_BACKUP)
    /// into OSINT_RESTORE_TARGET with the current module types. Prints counts only.
    #[test]
    #[ignore = "needs a backup file explicitly provided by the user"]
    fn user_provided_backup_restores_with_current_types() {
        let zip = PathBuf::from(std::env::var("OSINT_USER_BACKUP").unwrap());
        let target = PathBuf::from(std::env::var("OSINT_RESTORE_TARGET").unwrap());
        let types: Vec<String> = std::env::var("OSINT_KNOWN_TYPES")
            .unwrap()
            .split(',')
            .filter(|t| !t.is_empty())
            .map(String::from)
            .collect();
        fs::create_dir_all(&target).unwrap();
        let restored = super::restore(&fs::canonicalize(&target).unwrap(), &zip, &types).unwrap();
        println!(
            "restored cases={} files={}",
            restored["cases"], restored["files"]
        );
    }

    fn copy_tree(from: &Path, to: &Path) {
        fs::create_dir_all(to).unwrap();
        for entry in fs::read_dir(from).unwrap() {
            let path = entry.unwrap().path();
            let name = path.file_name().unwrap().to_string_lossy().to_string();
            if name.starts_with('.') {
                continue;
            }
            if path.is_dir() {
                copy_tree(&path, &to.join(&name));
            } else {
                fs::copy(&path, to.join(&name)).unwrap();
            }
        }
    }

    #[test]
    fn empty_store_round_trip() {
        let s = Sandbox::new();
        let source = s.base("empty");
        let target = s.base("target");
        let zip = s.0.join("empty.zip");
        let p = json!({"profiles":[]}).to_string();
        create(&source, &zip, &p).unwrap();
        assert_eq!(restore(&target, &zip).unwrap()["cases"], 0);
    }

    #[test]
    fn complete_synthetic_demo_round_trip_with_33_assets_and_logo() {
        let s = Sandbox::new();
        let source = s.base("source");
        let target = s.base("target");
        let logo =
            base64::engine::general_purpose::STANDARD.encode(include_bytes!("../../assets/qa.png"));
        let profiles = json!({"version":2,"profiles":[{"id":"qa","name":"QA","values":{"logo":{"name":"QA","type":"image/png","dataUrl":format!("data:image/png;base64,{logo}")}}}]}).to_string();
        let cid = "qa-roundtrip";
        let directory = source.join("Vorgaenge").join(cid);
        let types = vec!["person".to_string()];
        let mut demo = json!({"id":cid,"version":6,"case":{"caseNumber":"QA","reportProfileId":"qa"},"modules":[{"id":"qa-card","type":"person","values":{},"images":[],"attachments":[]}],"canvas":{}});
        let mut legacy_html = None;
        for i in 0..33 {
            let (field, folder, ext, bytes) = if i % 2 == 0 {
                (
                    "attachments",
                    "Belege",
                    "html",
                    format!("<p>Test {i}</p>").into_bytes(),
                )
            } else {
                (
                    "images",
                    "Screenshots",
                    "png",
                    include_bytes!("../../assets/qa.png").to_vec(),
                )
            };
            let name = format!("qa-{i}.{ext}");
            let relative = format!("{folder}/{name}");
            fs::create_dir_all(directory.join(folder)).unwrap();
            fs::write(directory.join(&relative), &bytes).unwrap();
            if i == 0 {
                legacy_html = Some((directory.join(&relative), b"<p>Changed</p>".to_vec()));
            }
            demo["modules"][0][field]
                .as_array_mut()
                .unwrap()
                .push(json!({
                    "id":format!("qa-{i}"), "name":name, "size":bytes.len(),
                    "sha256":format!("{:x}",Sha256::digest(&bytes)),
                    "storageRef":{"kind":"desktop-file","path":relative}
                }));
        }
        assert_eq!(
            demo["modules"][0]["images"].as_array().unwrap().len()
                + demo["modules"][0]["attachments"].as_array().unwrap().len(),
            33
        );
        fs::write(directory.join("project.json"), demo.to_string()).unwrap();
        let zip = s.0.join("demo.zip");
        super::create(&source, &zip, &profiles, &types).unwrap();
        super::restore(&target, &zip, &types).unwrap();
        assert_eq!(
            read_json(&target.join("Vorgaenge").join(cid).join("project.json")).unwrap(),
            demo
        );
        assert_eq!(
            fs::read_to_string(target.join("profiles.json")).unwrap(),
            profiles
        );
        // Reproduce the old desktop import: CSP-processed HTML with the original hash.
        // Only the isolated fixture is changed, never a user's evidence or hash.
        let (path, rewritten) = legacy_html.unwrap();
        assert_ne!(fs::read(&path).unwrap(), rewritten);
        fs::write(path, rewritten).unwrap();
        let rejected = s.0.join("rewritten-demo.zip");
        let error = super::create(&source, &rejected, &profiles, &types).unwrap_err();
        assert!(error.contains("SHA-256"), "{error}");
        assert!(
            error.contains(".html"),
            "Missing affected filename: {error}"
        );
        assert!(!rejected.exists());
    }
    #[test]
    fn corrupt_or_unsafe_archives_leave_active_store_unchanged() {
        let s = Sandbox::new();
        let target = s.base("target");
        let old = fixture(&target, "previous");
        let zip = s.0.join("bad.zip");
        for name in [
            "../escape",
            "/absolute",
            "Vorgaenge/qa/Belege/../escape",
            "Vorgaenge/qa/Belege/CON",
            "Vorgaenge/qa/Belege/a:stream",
            "Vorgaenge/qa/Belege/a\\b",
            "settings.json",
            "Vorgaenge/qa/Belege/model.gguf",
        ] {
            archive(&zip, vec![(name, b"x".to_vec())], |_| {});
            assert!(restore(&target, &zip).is_err(), "{name}");
        }
        for mode in 0..4 {
            archive(
                &zip,
                vec![("profiles.json", profiles().into_bytes())],
                |m| match mode {
                    0 => m.entries[0].sha256 = "0".repeat(64),
                    1 => m.entries[0].size = MAX_FILE + 1,
                    2 => m.version = 999,
                    _ => m.entries[0].size += 1,
                },
            );
            assert!(restore(&target, &zip).is_err());
        }
        archive(
            &zip,
            vec![
                ("profiles.json", profiles().into_bytes()),
                ("Profiles.json", profiles().into_bytes()),
            ],
            |_| {},
        );
        assert!(restore(&target, &zip).is_err());
        assert_eq!(
            read_json(&target.join("Vorgaenge/previous/project.json")).unwrap(),
            old
        );
        assert_eq!(generation(&target).unwrap(), "");
        assert!(!target.join("restore-pending.json").exists());
    }
    #[test]
    fn invalid_json_and_missing_or_changed_evidence_abort_backup() {
        let s = Sandbox::new();
        let base = s.base("source");
        let zip = s.0.join("backup.zip");
        let original = fixture(&base, "qa");
        for mode in 0..6 {
            let mut p = original.clone();
            match mode {
                0 => p["version"] = json!(999),
                1 => p["modules"][0]["values"]["__proto__"] = json!({}),
                2 => {
                    p["modules"][0]["images"][0]["storageRef"]["path"] =
                        json!("Screenshots/missing.png")
                }
                3 => p["modules"][0]["images"][0]["sha256"] = json!("0".repeat(64)),
                4 => p["canvas"]["positions"]["m1"]["x"] = json!("\"><img src=x onerror=alert(1)>"),
                _ => p["modules"][0]["type"] = json!("unknown-future-type"),
            }
            fs::write(base.join("Vorgaenge/qa/project.json"), p.to_string()).unwrap();
            assert!(create(&base, &zip, &profiles()).is_err());
            assert!(!zip.exists());
        }
        assert!(create(&base, &base.join("nested.zip"), &profiles()).is_err());
    }
    #[test]
    fn unsupported_zip_module_or_metadata_cannot_replace_current_store() {
        let s = Sandbox::new();
        let target = s.base("target");
        let original = fixture(&target, "previous");
        let zip = s.0.join("unsupported.zip");
        for mode in 0..5 {
            let mut incoming = original.clone();
            let mut incoming_profiles: serde_json::Value =
                serde_json::from_str(&profiles()).unwrap();
            match mode {
                0 => incoming["modules"][0]["type"] = json!("unknown-future-type"),
                1 => incoming["case"]["caseNumber"] = json!({"invalid":"object"}),
                2 => incoming["modules"][0]["images"][0]["sha256"] = json!(42),
                3 => incoming_profiles["version"] = json!(99),
                _ => {
                    incoming_profiles["profiles"] = json!([
                        incoming_profiles["profiles"][0],
                        incoming_profiles["profiles"][0]
                    ])
                }
            }
            archive(
                &zip,
                vec![
                    ("profiles.json", incoming_profiles.to_string().into_bytes()),
                    (
                        "Vorgaenge/previous/project.json",
                        incoming.to_string().into_bytes(),
                    ),
                    (
                        "Vorgaenge/previous/Screenshots/image.png",
                        b"synthetic image bytes".to_vec(),
                    ),
                    (
                        "Vorgaenge/previous/Belege/source.html",
                        b"<p>synthetic evidence</p>".to_vec(),
                    ),
                ],
                |_| {},
            );
            assert!(restore(&target, &zip).is_err());
            assert_eq!(
                read_json(&target.join("Vorgaenge/previous/project.json")).unwrap(),
                original
            );
            assert_eq!(generation(&target).unwrap(), "");
            assert!(!target.join("restore-pending.json").exists());
        }
    }
    #[cfg(unix)]
    #[test]
    fn source_symlinks_are_never_followed() {
        let s = Sandbox::new();
        let base = s.base("source");
        fixture(&base, "qa");
        let secret = s.0.join("not-in-scope");
        fs::write(&secret, b"do not include").unwrap();
        std::os::unix::fs::symlink(&secret, base.join("Vorgaenge/qa/Belege/link")).unwrap();
        assert!(create(&base, &s.0.join("backup.zip"), &profiles()).is_err());
    }
    #[test]
    fn interrupted_switch_rolls_back_at_every_rename_and_commit_is_retained() {
        for step in 0..=5 {
            let s = Sandbox::new();
            let base = s.base("active");
            fixture(&base, "old-case");
            let token = id().unwrap();
            let tx = base.join(format!(".{token}"));
            let incoming = tx.join("incoming");
            fs::create_dir_all(incoming.join("Vorgaenge")).unwrap();
            fixture(&incoming, "new-case");
            fs::create_dir(tx.join("previous")).unwrap();
            write_json_atomic(
                &base.join("restore-pending.json"),
                &serde_json::to_string(&Journal {
                    transaction: token.clone(),
                    had_profiles: true,
                })
                .unwrap(),
            )
            .unwrap();
            if step >= 1 {
                fs::rename(base.join("Vorgaenge"), tx.join("previous/Vorgaenge")).unwrap();
            }
            if step >= 2 {
                fs::rename(incoming.join("Vorgaenge"), base.join("Vorgaenge")).unwrap();
            }
            if step >= 3 {
                fs::rename(
                    base.join("profiles.json"),
                    tx.join("previous/profiles.json"),
                )
                .unwrap();
            }
            if step >= 4 {
                fs::rename(incoming.join("profiles.json"), base.join("profiles.json")).unwrap();
            }
            if step >= 5 {
                write_json_atomic(&base.join("generation.json"), &json!(token).to_string())
                    .unwrap();
            }
            recover(&base).unwrap();
            recover(&base).unwrap();
            assert_eq!(base.join("Vorgaenge/old-case").exists(), step < 5);
            assert_eq!(base.join("Vorgaenge/new-case").exists(), step == 5);
            assert!(base.join("profiles.json").is_file());
        }
    }
}
