// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
use base64::{engine::general_purpose::STANDARD, Engine as _};
use std::{
    fs,
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;
mod backup;
mod case_handover;
mod case_templates;
mod case_trash;
mod llm_protocol;
mod workspace_catalog;
mod workspace_desk;
mod workspace_import;

// Coordinate native snapshots/restores with all commands that touch managed files.
static STORAGE_IO_LOCK: Mutex<()> = Mutex::new(());
fn storage_io_guard() -> Result<std::sync::MutexGuard<'static, ()>, String> {
    STORAGE_IO_LOCK
        .lock()
        .map_err(|_| "Ablagesperre nicht verfügbar".into())
}

// Serialize replacement of the shared temporary name, including concurrent IPC calls.
static JSON_WRITE_LOCK: Mutex<()> = Mutex::new(());

// Reject symlinks/reparse points in managed storage, including missing-path parents.
// This is not a sandbox against an administrator racing filesystem changes.
fn reject_links(path: &Path) -> Result<(), String> {
    for part in path.ancestors() {
        match fs::symlink_metadata(part) {
            Ok(metadata) => {
                #[cfg(windows)]
                let linked = {
                    use std::os::windows::fs::MetadataExt;
                    metadata.file_attributes() & 0x400 != 0
                };
                #[cfg(not(windows))]
                let linked = metadata.file_type().is_symlink();
                if linked {
                    return Err("Verknüpfungen in der lokalen Ablage sind nicht zulässig.".into());
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => return Err("Speicherpfad konnte nicht geprüft werden.".into()),
        }
    }
    Ok(())
}

fn reserved_component(value: &str) -> bool {
    let stem = value.split('.').next().unwrap_or("").to_ascii_uppercase();
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || stem
            .strip_prefix("COM")
            .or_else(|| stem.strip_prefix("LPT"))
            .is_some_and(|suffix| {
                matches!(
                    suffix,
                    "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                )
            })
}

fn write_json_atomic(destination: &Path, content: &str) -> Result<(), String> {
    serde_json::from_str::<serde_json::Value>(content).map_err(|error| error.to_string())?;
    let _guard = JSON_WRITE_LOCK
        .lock()
        .map_err(|_| "Speichersperre nicht verfügbar")?;
    let temporary = destination.with_extension("json.tmp");
    reject_links(destination)?;
    reject_links(&temporary)?;
    let backup = destination.with_extension("json.bak");
    reject_links(&backup)?;
    let result = (|| -> std::io::Result<()> {
        let mut file = fs::File::create(&temporary)?;
        file.write_all(content.as_bytes())?;
        file.sync_all()?;
        drop(file);
        if let Ok(previous) = fs::read_to_string(destination) {
            if serde_json::from_str::<serde_json::Value>(&previous).is_ok() {
                let mut saved = fs::File::create(&backup)?;
                saved.write_all(previous.as_bytes())?;
                saved.sync_all()?;
            }
        }
        // rename replaces an existing file on both Windows and Unix. Never unlink
        // the last valid destination before the replacement has succeeded.
        fs::rename(&temporary, destination)?;
        #[cfg(unix)]
        fs::File::open(
            destination
                .parent()
                .ok_or(std::io::ErrorKind::InvalidInput)?,
        )?
        .sync_all()?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result.map_err(|error| error.to_string())
}

fn safe_component(value: &str, fallback: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|character| {
            if character.is_alphanumeric() || matches!(character, '-' | '_' | '.') {
                character
            } else {
                '_'
            }
        })
        .take(100)
        .collect();
    let cleaned = cleaned.trim_end_matches('.');
    if cleaned.trim_matches(['_', '.']).is_empty() {
        fallback.to_string()
    } else if reserved_component(cleaned) {
        format!("_{cleaned}")
    } else {
        cleaned.to_string()
    }
}

fn app_storage_base(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    ensure_storage_base(&base)
}

fn ensure_storage_base(base: &Path) -> Result<PathBuf, String> {
    fs::create_dir_all(base).map_err(|error| error.to_string())?;
    // macOS itself aliases /var and /tmp; trust the resolved OS app-data base,
    // then forbid links within the application's managed subtree.
    let root = fs::canonicalize(base)
        .map_err(|error| error.to_string())?
        .join("TraceLine");
    reject_links(&root)?;
    fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    Ok(root)
}

fn storage_root(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app_storage_base(app)?.join("Vorgaenge");
    reject_links(&root)?;
    fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    Ok(root)
}

fn app_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    // Settings are outside the snapshot. A model/status request must never
    // recreate Vorgaenge while restore is swapping that directory.
    Ok(app_storage_base(app)?.join("settings.json"))
}

fn read_app_settings(app: &AppHandle) -> Result<serde_json::Value, String> {
    let path = app_settings_path(app)?;
    reject_links(&path)?;
    if !path.exists() {
        return Ok(serde_json::json!({}));
    }
    serde_json::from_str(&fs::read_to_string(path).map_err(|error| error.to_string())?)
        .map_err(|error| error.to_string())
}

fn write_app_settings(app: &AppHandle, settings: &serde_json::Value) -> Result<(), String> {
    write_json_atomic(
        &app_settings_path(app)?,
        &serde_json::to_string_pretty(settings).map_err(|error| error.to_string())?,
    )
}

fn validate_gguf(path: &Path) -> Result<fs::Metadata, String> {
    if path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| !value.eq_ignore_ascii_case("gguf"))
        .unwrap_or(true)
    {
        return Err("Bitte wähle eine Datei mit der Endung .gguf aus.".into());
    }
    let metadata = fs::metadata(path)
        .map_err(|_| "Die gewählte Modelldatei wurde nicht gefunden.".to_string())?;
    if !metadata.is_file() {
        return Err("Der gewählte Pfad ist keine Modelldatei.".into());
    }
    let mut file = fs::File::open(path).map_err(|error| error.to_string())?;
    let mut magic = [0_u8; 4];
    file.read_exact(&mut magic)
        .map_err(|_| "Die Modelldatei ist unvollständig.".to_string())?;
    if &magic != b"GGUF" {
        return Err("Die Datei ist kein kompatibles GGUF-Modell.".into());
    }
    Ok(metadata)
}

/// Settings key of a model slot: the main model, or the optional model used
/// only for documentation cases ("Modell je Modus").
fn model_setting_key(slot: Option<&str>) -> Result<&'static str, String> {
    match slot {
        None | Some("") | Some("default") => Ok("localLlmModelPath"),
        Some("documentation") => Ok("localLlmDocumentationModelPath"),
        Some(_) => Err("Unbekannter Modellplatz.".into()),
    }
}

fn configured_model_path(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    configured_slot_path(app, None)
}

fn configured_slot_path(app: &AppHandle, slot: Option<&str>) -> Result<Option<PathBuf>, String> {
    Ok(read_app_settings(app)?
        .get(model_setting_key(slot)?)
        .and_then(|value| value.as_str())
        .filter(|value| !value.is_empty())
        .map(PathBuf::from))
}

fn runtime_directory(app: &AppHandle) -> Result<PathBuf, String> {
    let platform = if cfg!(target_os = "windows") {
        "windows-x64"
    } else if cfg!(target_os = "linux") {
        "linux-x64"
    } else {
        "macos-universal"
    };
    let packaged = app
        .path()
        .resource_dir()
        .map_err(|error| error.to_string())?
        .join("resources")
        .join("llama")
        .join(platform);
    if packaged.exists() {
        return Ok(packaged);
    }
    // Only development builds may resolve resources from the source checkout.
    #[cfg(debug_assertions)]
    {
        Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("llama")
            .join(platform))
    }
    #[cfg(not(debug_assertions))]
    {
        Err("Die lokale Sprachmodell-Runtime fehlt im installierten Anwendungspaket.".into())
    }
}

fn runtime_executable(app: &AppHandle) -> Result<PathBuf, String> {
    let directory = runtime_directory(app)?;
    let executable = directory.join(if cfg!(target_os = "windows") {
        "osint-llm-worker.exe"
    } else {
        "osint-llm-worker"
    });
    if executable.is_file() {
        Ok(executable)
    } else {
        Err("Die lokale Sprachmodell-Runtime ist in dieser Installation nicht enthalten.".into())
    }
}

fn model_info(path: &Path, size: u64) -> serde_json::Value {
    serde_json::json!({
        "path": path.to_string_lossy(),
        "fileName": path.file_name().and_then(|value| value.to_str()).unwrap_or("Modell.gguf"),
        "modelName": path.file_stem().and_then(|value| value.to_str()).unwrap_or("Lokales GGUF-Modell"),
        "size": size,
    })
}

fn local_llm_status_value(app: &AppHandle) -> Result<serde_json::Value, String> {
    let runtime_available = runtime_executable(app).is_ok();
    let model_path = configured_model_path(app)?;
    let documentation_model = match configured_slot_path(app, Some("documentation"))? {
        None => serde_json::Value::Null,
        Some(path) => match validate_gguf(&path) {
            Ok(metadata) => {
                let mut info = model_info(&path, metadata.len());
                info["status"] = "available".into();
                info
            }
            Err(_) => {
                let mut info = model_info(&path, 0);
                info["status"] = "notFound".into();
                info
            }
        },
    };
    let (status, model) = match model_path {
        None => ("missing", serde_json::Value::Null),
        Some(path) => match validate_gguf(&path) {
            Ok(metadata) => (
                if runtime_available {
                    "available"
                } else {
                    "error"
                },
                serde_json::json!({
                    "path": path.to_string_lossy(),
                    "fileName": path.file_name().and_then(|value| value.to_str()).unwrap_or("Modell.gguf"),
                    "modelName": path.file_stem().and_then(|value| value.to_str()).unwrap_or("Lokales GGUF-Modell"),
                    "size": metadata.len(),
                }),
            ),
            Err(_) => (
                "notFound",
                serde_json::json!({
                    "path": path.to_string_lossy(),
                    "fileName": path.file_name().and_then(|value| value.to_str()).unwrap_or("Modell.gguf"),
                    "modelName": path.file_stem().and_then(|value| value.to_str()).unwrap_or("Lokales GGUF-Modell"),
                    "size": 0,
                }),
            ),
        },
    };
    Ok(
        serde_json::json!({ "status": status, "runtimeAvailable": runtime_available, "model": model, "documentationModel": documentation_model }),
    )
}

const MODEL_OUTPUT_LIMIT: usize = llm_protocol::OUTPUT_LIMIT;
static MODEL_RUN_LOCK: Mutex<()> = Mutex::new(());
static MODEL_CANCEL: AtomicBool = AtomicBool::new(false);
static MODEL_CANCEL_EPOCH: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn model_run_guard() -> Result<std::sync::MutexGuard<'static, ()>, String> {
    MODEL_RUN_LOCK.try_lock().map_err(|_| {
        "Eine lokale Textgenerierung läuft bereits. Bitte zuerst beenden oder abbrechen.".into()
    })
}

fn begin_model_generation(cancel_epoch: u64) -> Result<std::sync::MutexGuard<'static, ()>, String> {
    let guard = model_run_guard()?;
    MODEL_CANCEL.store(false, Ordering::SeqCst);
    // The epoch is captured BEFORE spawn_blocking queues the request. A cancel
    // received while it was queued must not be erased by the reset above.
    if MODEL_CANCEL_EPOCH.load(Ordering::SeqCst) != cancel_epoch {
        return Err(
            "Lokale Textgenerierung abgebrochen. Vorhandene Texte bleiben erhalten.".into(),
        );
    }
    Ok(guard)
}

fn drain_model_pipe(mut pipe: impl Read) -> std::io::Result<(Vec<u8>, bool)> {
    let mut kept = Vec::new();
    let mut exceeded = false;
    let mut buffer = [0_u8; 8192];
    loop {
        let count = pipe.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        let retain = count.min(MODEL_OUTPUT_LIMIT.saturating_sub(kept.len()));
        kept.extend_from_slice(&buffer[..retain]);
        exceeded |= retain < count;
    }
    Ok((kept, exceeded))
}

fn run_model_process(
    command: &mut Command,
    timeout: Duration,
    input: Option<Vec<u8>>,
) -> Result<Vec<u8>, String> {
    let started = Instant::now();
    let mut child = command
        .spawn()
        .map_err(|_| "Die lokale Runtime konnte nicht gestartet werden.")?;
    let pipes = (child.stdout.take(), child.stderr.take(), child.stdin.take());
    let (Some(stdout), Some(stderr), stdin) = pipes else {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Runtime-Ausgabekanal fehlt.".into());
    };
    if input.is_some() && stdin.is_none() {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Runtime-Eingabekanal fehlt.".into());
    }
    // Drain both pipes while the process runs; waiting first can deadlock on a full pipe.
    let out = thread::spawn(move || drain_model_pipe(stdout));
    let err = thread::spawn(move || drain_model_pipe(stderr));
    // Writing must also be covered by timeout/cancel if a worker stops reading.
    let writer = thread::spawn(move || -> std::io::Result<()> {
        if let (Some(mut pipe), Some(bytes)) = (stdin, input) {
            pipe.write_all(&bytes)?;
            pipe.flush()?;
        }
        Ok(()) // Drop the pipe: the one-shot worker requires EOF after its frame.
    });
    let status = loop {
        if MODEL_CANCEL.load(Ordering::SeqCst) {
            let _ = child.kill();
            let _ = child.wait();
            break Err("Lokale Textgenerierung abgebrochen. Vorhandene Texte bleiben erhalten.");
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) if started.elapsed() < timeout => thread::sleep(Duration::from_millis(25)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break Err("Die lokale Textgenerierung wurde wegen Zeitüberschreitung oder eines Prozessfehlers beendet.");
            }
        }
    };
    // Join all channels before returning, including on process errors.
    let output = out.join();
    let errors = err.join();
    let written = writer.join();
    let status = status?;
    let output = output.map_err(|_| "Runtime-Ausgabe konnte nicht gelesen werden")?;
    let errors = errors.map_err(|_| "Runtime-Fehlerausgabe konnte nicht gelesen werden")?;
    let (output, too_large) = output.map_err(|_| "Runtime-Ausgabe konnte nicht gelesen werden")?;
    let (_, errors_too_large) =
        errors.map_err(|_| "Runtime-Fehlerausgabe konnte nicht gelesen werden")?;
    if !status.success() {
        // Runtime diagnostics may contain prompts and local paths. Do not expose them.
        return Err("Das lokale Sprachmodell konnte keinen Text erzeugen. Bitte Modelldatei und verfügbaren Arbeitsspeicher prüfen.".into());
    }
    written
        .map_err(|_| "Modellauftrag konnte nicht übertragen werden")?
        .map_err(|_| "Modellauftrag konnte nicht übertragen werden")?;
    if too_large || errors_too_large {
        return Err("Die lokale Runtime hat zu viele Ausgabedaten erzeugt.".into());
    }
    Ok(output)
}

fn configure_local_model_environment(
    command: &mut Command,
    keys: impl IntoIterator<Item = std::ffi::OsString>,
) {
    command.arg("--offline");
    for key in keys {
        let name = key.to_string_lossy().to_ascii_uppercase();
        if name.starts_with("LLAMA_")
            || name.starts_with("GGML_")
            || name.starts_with("HF_")
            || name.starts_with("HUGGINGFACE_")
            || name == "HUGGING_FACE_HUB_TOKEN"
            || name.starts_with("LD_")
            || name.starts_with("DYLD_")
        {
            command.env_remove(key);
        }
    }
}

fn model_worker_command(executable: &Path) -> Result<Command, String> {
    let runtime = executable.parent().ok_or("Ungültiger Runtime-Pfad")?;
    let mut command = Command::new(executable);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW; private pipes remain available.
    }
    command.arg("--stdio-v1");
    configure_local_model_environment(&mut command, std::env::vars_os().map(|(key, _)| key));
    command
        .current_dir(runtime)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    Ok(command)
}

fn run_local_llm(
    app: &AppHandle,
    system_prompt: &str,
    user_prompt: &str,
    max_tokens: u32,
    cancel_epoch: u64,
    slot: Option<&str>,
) -> Result<String, String> {
    let _guard = begin_model_generation(cancel_epoch)?;
    // The documentation slot is optional: without it the main model is used.
    let model = match slot {
        Some("documentation") => match configured_slot_path(app, slot)? {
            Some(path) => path,
            None => {
                configured_model_path(app)?.ok_or("Noch kein lokales Sprachmodell eingerichtet.")?
            }
        },
        other => {
            model_setting_key(other)?;
            configured_model_path(app)?.ok_or("Noch kein lokales Sprachmodell eingerichtet.")?
        }
    };
    validate_gguf(&model)?;
    let executable = runtime_executable(app)?;
    static NEXT_REQUEST: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let request_id = format!(
        "{}-{}",
        std::process::id(),
        NEXT_REQUEST.fetch_add(1, Ordering::Relaxed)
    );
    let input = llm_protocol::encode_request(&serde_json::json!({
        "protocol": 1, "requestId": request_id, "modelPath": model,
        "system": system_prompt, "user": user_prompt,
        "maxTokens": max_tokens.clamp(32, 768), "seed": u32::MAX, "topK": 40,
    }))?;
    let mut command = model_worker_command(&executable)?;
    let output = run_model_process(&mut command, Duration::from_secs(240), Some(input))?;
    if MODEL_CANCEL.load(Ordering::SeqCst) {
        return Err(
            "Lokale Textgenerierung abgebrochen. Vorhandene Texte bleiben erhalten.".into(),
        );
    }
    llm_protocol::decode_response(&output, &request_id)
}

fn case_directory(app: &AppHandle, case_id: &str) -> Result<PathBuf, String> {
    if case_id.is_empty() || case_id.starts_with('.') || safe_component(case_id, "") != case_id {
        return Err("Ungültige interne Vorgangs-ID".into());
    }
    case_directory_at(&storage_root(app)?, case_id)
}

fn case_directory_at(root: &Path, case_id: &str) -> Result<PathBuf, String> {
    let directory = root.join(case_id);
    reject_links(&directory)?;
    if !directory.exists() && case_trash::contains_case(root, case_id)? {
        return Err("Der Vorgang liegt im Papierkorb.".into());
    }
    for child in ["Belege", "Screenshots", "Exporte"] {
        reject_links(&directory.join(child))?;
        fs::create_dir_all(directory.join(child)).map_err(|error| error.to_string())?;
    }
    Ok(directory)
}

fn safe_relative_path(value: &str) -> Result<PathBuf, String> {
    let path = Path::new(value);
    if value.is_empty()
        || value.contains(['\\', ':', '\0'])
        || value.chars().any(|character| {
            character.is_control() || matches!(character, '<' | '>' | '"' | '|' | '?' | '*')
        })
        || value.split('/').any(|part| {
            part.is_empty()
                || part == "."
                || part == ".."
                || part.ends_with(['.', ' '])
                || reserved_component(part)
        })
        || path.is_absolute()
        || path
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
    {
        return Err("Ungültiger relativer Dateipfad".into());
    }
    Ok(path.to_path_buf())
}

fn asset_relative_path(category: &str, asset_id: &str, file_name: &str) -> PathBuf {
    let folder = if category == "Screenshots" {
        "Screenshots"
    } else {
        "Belege"
    };
    PathBuf::from(folder).join(format!(
        "{}_{}",
        safe_component(asset_id, "datei"),
        safe_component(file_name, "anlage")
    ))
}

fn asset_bytes(data_url: &str) -> Result<Vec<u8>, String> {
    let encoded = data_url
        .split_once(',')
        .map(|(_, data)| data)
        .ok_or("Ungültige Dateidaten")?;
    STANDARD.decode(encoded).map_err(|error| error.to_string())
}

// Flush evidence bytes before its project.json can publish the storage reference.
// A failed write never truncates the existing evidence file.
fn write_binary_atomic(destination: &Path, bytes: &[u8]) -> Result<(), String> {
    static NEXT_BINARY: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let parent = destination.parent().ok_or("Ungültiger Dateipfad")?;
    reject_links(destination)?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let temporary = parent.join(format!(
        ".asset-{}-{}.partial",
        std::process::id(),
        NEXT_BINARY.fetch_add(1, Ordering::Relaxed)
    ));
    reject_links(&temporary)?;
    let mut owns_temporary = false;
    let result = (|| -> std::io::Result<()> {
        let mut file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&temporary)?;
        owns_temporary = true;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, destination)?;
        #[cfg(unix)]
        fs::File::open(parent)?.sync_all()?;
        Ok(())
    })();
    if result.is_err() && owns_temporary {
        let _ = fs::remove_file(&temporary);
    }
    result.map_err(|error| error.to_string())
}

fn write_asset(
    directory: &Path,
    category: &str,
    asset_id: &str,
    file_name: &str,
    data_url: &str,
) -> Result<String, String> {
    let relative = asset_relative_path(category, asset_id, file_name);
    let bytes = asset_bytes(data_url)?;
    write_binary_atomic(&directory.join(&relative), &bytes)?;
    Ok(relative.to_string_lossy().replace('\\', "/"))
}

fn read_asset(directory: &Path, relative_path: &str, mime_type: &str) -> Result<String, String> {
    let path = directory.join(safe_relative_path(relative_path)?);
    reject_links(&path)?;
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    Ok(format!(
        "data:{};base64,{}",
        if mime_type.is_empty() {
            "application/octet-stream"
        } else {
            mime_type
        },
        STANDARD.encode(bytes)
    ))
}

fn write_export(directory: &Path, file_name: &str, base64_data: &str) -> Result<PathBuf, String> {
    let destination = directory
        .join("Exporte")
        .join(safe_component(file_name, "OSINT-Bericht.docx"));
    reject_links(&destination)?;
    let bytes = STANDARD
        .decode(base64_data)
        .map_err(|error| error.to_string())?;
    fs::create_dir_all(directory.join("Exporte")).map_err(|error| error.to_string())?;
    write_binary_atomic(&destination, &bytes)?;
    Ok(destination)
}

#[tauri::command]
fn desktop_storage_info(app: AppHandle) -> Result<String, String> {
    let _guard = storage_io_guard()?;
    Ok(storage_root(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
fn open_storage_directory(app: AppHandle) -> Result<(), String> {
    let root = app_storage_base(&app)?;
    app.opener()
        .open_path(root.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|e| e.to_string())
}

fn parse_checklist_url(value: &str) -> Result<tauri::Url, String> {
    let url = tauri::Url::parse(value).map_err(|_| "Ungültige Webadresse.")?;
    if !matches!(url.scheme(), "https" | "http")
        || !url.has_host()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Ungültige Webadresse.".into());
    }
    Ok(url)
}

#[tauri::command]
fn open_checklist_url(app: AppHandle, url: String) -> Result<(), String> {
    app.opener()
        .open_url(parse_checklist_url(&url)?.as_str(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn ensure_case_directory(app: AppHandle, case_id: String) -> Result<String, String> {
    let _guard = storage_io_guard()?;
    Ok(case_directory(&app, &case_id)?
        .to_string_lossy()
        .into_owned())
}

#[tauri::command]
fn save_case_project(app: AppHandle, case_id: String, project_json: String) -> Result<(), String> {
    let _guard = storage_io_guard()?;
    validate_project(
        &serde_json::from_str(&project_json).map_err(|_| "Ungültiges Vorgangs-JSON")?,
        &case_id,
    )?;
    let directory = case_directory(&app, &case_id)?;
    write_json_atomic(&directory.join("project.json"), &project_json)
}

// Match the optional compact evidence geometry validated by InvestigationReport.
fn valid_investigation_evidence(value: &serde_json::Value) -> bool {
    fn natural(value: &serde_json::Value) -> Option<u64> {
        value
            .as_f64()
            .filter(|n| n.fract() == 0.0 && (0.0..=9_007_199_254_740_991.0).contains(n))
            .map(|n| n as u64)
    }

    fn rectangle(value: &serde_json::Value) -> bool {
        if value.is_null() {
            return true;
        }
        let Some([x, y, width, height]) = value.as_array().map(Vec::as_slice) else {
            return false;
        };
        match (natural(x), natural(y), natural(width), natural(height)) {
            (Some(x), Some(y), Some(w), Some(h)) => {
                w > 0 && h > 0 && x + w <= 10_000 && y + h <= 10_000
            }
            _ => false,
        }
    }

    fn table(item: &serde_json::Value) -> bool {
        use document_text::sheet::{valid_sheet_name, Region};
        if item["sheet"].is_null() && item["range"].is_null() && item["marks"].is_null() {
            return true;
        }
        if !item["sheet"].as_str().is_some_and(valid_sheet_name)
            || !item["page"].is_null()
            || !item["crop"].is_null()
            || !item["mark"].is_null()
        {
            return false;
        }
        let Some(region) = item["range"].as_str().and_then(Region::selection) else {
            return false;
        };
        item["marks"].is_null()
            || item["marks"].as_array().is_some_and(|marks| {
                let mut seen = std::collections::HashSet::new();
                marks.len() <= 2_000
                    && marks.iter().all(|mark| {
                        mark.as_str()
                            .is_some_and(|mark| region.contains_cell(mark) && seen.insert(mark))
                    })
            })
    }

    value.as_array().is_some_and(|list| {
        list.len() <= 100
            && list.iter().all(|item| {
                ["paragraphId", "sourceId", "assetId"]
                    .iter()
                    .all(|field| item[*field].as_str().is_some_and(|id| !id.is_empty()))
                    && item["sha256"].as_str().is_some_and(|hash| {
                        hash.len() == 64
                            && hash
                                .bytes()
                                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
                    })
                    && item.get("page").is_some_and(|page| {
                        page.is_null() || natural(page).is_some_and(|page| page > 0)
                    })
                    && rectangle(&item["crop"])
                    && rectangle(&item["mark"])
                    && table(item)
            })
    })
}

// lineage and hand-over hashes, as checked by validCaseHandover().
fn valid_case_handover(value: &serde_json::Value) -> bool {
    let hash = |value: &serde_json::Value| {
        value.as_str().is_some_and(|hash| {
            hash.len() == 64
                && hash
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        })
    };
    value["lineageId"]
        .as_str()
        .is_some_and(workspace_import::valid_id)
        && hash(&value["base"])
        && value["seen"]
            .as_array()
            .is_some_and(|seen| seen.len() <= 50 && seen.iter().all(hash))
        && (value["parallelFrom"].is_null()
            || value["parallelFrom"].as_str().is_some_and(|name| {
                name.encode_utf16().count() <= 100 && !name.chars().any(char::is_control)
            }))
}

fn normalize_case_mode(project: &mut serde_json::Value) {
    if project["mode"] == "documentation" {
        project["mode"] = serde_json::json!("documentationReport");
    }
}

fn validate_project(value: &serde_json::Value, id: &str) -> Result<(), String> {
    let text_fields = |value: &serde_json::Value, fields: &[&str]| {
        fields.iter().all(|field| {
            value
                .get(*field)
                .is_none_or(|field| field.is_null() || field.is_string())
        })
    };
    if id.is_empty()
        || id.starts_with('.')
        || safe_component(id, "") != id
        || value.get("id").and_then(|v| v.as_str()) != Some(id)
        || value.get("workspaceId").is_some_and(|value| {
            !value.is_null()
                && !value
                    .as_str()
                    .is_some_and(|id| id.is_empty() || workspace_import::valid_id(id))
        })
        || value.get("templateId").is_some_and(|value| {
            !value.is_null() && !value.as_str().is_some_and(workspace_import::valid_id)
        })
        || !value.get("case").is_some_and(|v| v.is_object())
        || !value.get("modules").is_some_and(|v| v.is_array())
        || value
            .get("version")
            .is_some_and(|v| !v.is_null() && v.as_u64().is_none_or(|version| version > 6))
        || !text_fields(
            &value["case"],
            &[
                "caseNumber",
                "subject",
                "caseOfficer",
                "department",
                "author",
                "extension",
                "date",
                "providedInfo",
                "standardAssignment",
                "assignmentSupplement",
                "authority",
                "directorate",
                "organizationalUnit",
                "organizationExtra",
                "organization",
                "reportProfileId",
                "assignment",
            ],
        )
    {
        return Err("Ungültige Vorgangsstruktur oder interne ID.".into());
    }
    if value
        .get("handover")
        .is_some_and(|handover| !handover.is_null() && !valid_case_handover(handover))
    {
        return Err("Ungültige Angaben zur Weitergabe des Vorgangs.".into());
    }
    if value["investigation"]
        .get("evidence")
        .filter(|evidence| !evidence.is_null())
        .is_some_and(|evidence| !valid_investigation_evidence(evidence))
    {
        return Err("Ungültige Auswahl von Berichtsanlagen.".into());
    }
    if let Some(positions) = value
        .get("canvas")
        .and_then(|canvas| canvas.get("positions"))
        .filter(|positions| !positions.is_null())
    {
        for point in positions
            .as_object()
            .ok_or("Ungültige Canvas-Positionen")?
            .values()
        {
            for axis in ["x", "y"] {
                let coordinate = point.get(axis).and_then(|value| {
                    value.as_f64().or_else(|| {
                        value
                            .as_str()
                            .and_then(|text| text.trim().parse::<f64>().ok())
                    })
                });
                if coordinate.is_none_or(|number| {
                    !number.is_finite() || number.abs() > 9_007_199_254_740_991.0
                }) {
                    return Err("Ungültige Canvas-Koordinate".into());
                }
            }
        }
    }
    let mut ids = std::collections::HashSet::new();
    let mut assets = std::collections::HashSet::new();
    for module in value["modules"].as_array().ok_or("Bausteine fehlen")? {
        let mid = module["id"]
            .as_str()
            .filter(|id| !id.is_empty())
            .ok_or("Baustein-ID fehlt")?;
        if mid == "case-information-root"
            || !ids.insert(mid)
            || !module["values"].is_object()
            || !module["type"].is_string()
        {
            return Err("Ungültiger Baustein oder doppelte ID".into());
        }
        for field in ["images", "attachments"] {
            if let Some(list) = module.get(field) {
                for asset in list.as_array().ok_or("Ungültige Anlagenliste")? {
                    let aid = asset["id"]
                        .as_str()
                        .filter(|id| !id.is_empty())
                        .ok_or("Anlagen-ID fehlt")?;
                    if !assets.insert(aid) {
                        return Err("Doppelte Anlagen-ID".into());
                    }
                    if !text_fields(asset, &["name", "type", "sha256", "dataUrl", "caption"]) {
                        return Err("Ungültige Anlagenmetadaten".into());
                    }
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
fn validate_import_assets(project: &serde_json::Value) -> Result<(), String> {
    use sha2::{Digest, Sha256};
    let mut paths = std::collections::HashSet::new();
    for module in project["modules"].as_array().ok_or("Bausteine fehlen")? {
        for (field, category) in [("images", "Screenshots"), ("attachments", "Belege")] {
            for asset in module[field].as_array().into_iter().flatten() {
                let path = asset_relative_path(
                    category,
                    asset["id"].as_str().ok_or("Anlagen-ID fehlt")?,
                    asset["name"].as_str().unwrap_or("anlage"),
                );
                if !paths.insert(path.to_string_lossy().to_lowercase()) {
                    return Err(
                        "Anlagen-Dateinamen kollidieren nach plattformneutraler Normalisierung."
                            .into(),
                    );
                }
                let bytes = asset_bytes(
                    asset["dataUrl"]
                        .as_str()
                        .ok_or("Import enthält eine Anlage ohne eingebettete Daten")?,
                )?;
                if let Some(expected) = asset["sha256"].as_str().filter(|s| !s.is_empty()) {
                    if format!("{:x}", Sha256::digest(&bytes)) != expected.to_ascii_lowercase() {
                        return Err(
                            "Importierte Anlage weicht von ihrem dokumentierten SHA-256 ab.".into(),
                        );
                    }
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
fn quarantine_failed_import(commits: &Path, batch: &str, created: &[PathBuf]) {
    // Never hide a successfully published batch, including a post-rename fsync error.
    if commits.join(format!("{batch}.json")).is_file() {
        return;
    }
    let quarantine = commits.join(format!("{batch}.failed"));
    if reject_links(&quarantine).is_err() || fs::create_dir_all(&quarantine).is_err() {
        return;
    }
    for directory in created {
        if let Some(name) = directory.file_name() {
            let _ = fs::rename(directory, quarantine.join(name));
        }
    }
}

#[cfg(test)]
fn import_batch(
    root: &Path,
    mut projects: Vec<serde_json::Value>,
) -> Result<Vec<serde_json::Value>, String> {
    if projects.is_empty() || projects.len() > 500 {
        return Err("Die Sicherung muss 1 bis 500 Vorgänge enthalten.".into());
    }
    let mut ids = std::collections::HashSet::new();
    for project in &projects {
        let id = project["id"].as_str().ok_or("Vorgangs-ID fehlt")?;
        validate_project(project, id)?;
        validate_import_assets(project)?;
        if !ids.insert(id.to_owned()) || root.join(id).exists() {
            return Err("Importkonflikt: bestehende Vorgänge werden nicht überschrieben.".into());
        }
    }
    let batch = format!(
        "import-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|_| "Systemzeit ungültig")?
            .as_nanos()
    );
    let commits = root.join(".imports");
    reject_links(&commits)?;
    fs::create_dir_all(&commits).map_err(|e| e.to_string())?;
    let mut created = Vec::new();
    let result = (|| {
        for project in &mut projects {
            let directory = root.join(project["id"].as_str().ok_or("Vorgangs-ID fehlt")?);
            reject_links(&directory)?;
            fs::create_dir(&directory).map_err(|e| e.to_string())?;
            created.push(directory.clone());
            write_json_atomic(
                &directory.join("import.json"),
                &serde_json::to_string(&batch).map_err(|e| e.to_string())?,
            )?;
            for module in project["modules"]
                .as_array_mut()
                .ok_or("Bausteine fehlen")?
            {
                for (field, category) in [("images", "Screenshots"), ("attachments", "Belege")] {
                    if let Some(assets) = module[field].as_array_mut() {
                        for asset in assets {
                            let data = asset["dataUrl"]
                                .as_str()
                                .ok_or("Import enthält eine Anlage ohne eingebettete Daten")?;
                            let path = write_asset(
                                &directory,
                                category,
                                asset["id"].as_str().ok_or("Anlagen-ID fehlt")?,
                                asset["name"].as_str().unwrap_or("anlage"),
                                data,
                            )?;
                            let object = asset.as_object_mut().ok_or("Ungültige Anlage")?;
                            object.remove("dataUrl");
                            object.insert(
                                "storageRef".into(),
                                serde_json::json!({"kind":"desktop-file", "path":path}),
                            );
                        }
                    }
                }
            }
            write_json_atomic(
                &directory.join("project.json"),
                &serde_json::to_string(project).map_err(|e| e.to_string())?,
            )?;
        }
        // Publication point: the entire batch becomes visible with one atomic file.
        // Interrupted/uncommitted directories are retained, never silently published/deleted.
        write_json_atomic(
            &commits.join(format!("{batch}.json")),
            &serde_json::to_string(&ids).map_err(|e| e.to_string())?,
        )?;
        Ok::<(), String>(())
    })();
    if let Err(error) = result {
        // Only this invocation's unpublished directories may be quarantined.
        // Retain their bytes; unrelated or earlier interrupted imports are untouched.
        quarantine_failed_import(&commits, &batch, &created);
        return Err(error);
    }
    Ok(projects)
}

fn import_is_committed(root: &Path, directory: &Path) -> Result<bool, String> {
    let marker = directory.join("import.json");
    reject_links(&marker)?;
    if !marker.exists() {
        return Ok(true);
    }
    let batch: String =
        serde_json::from_str(&fs::read_to_string(marker).map_err(|e| e.to_string())?)
            .map_err(|_| "Ungültiger Importstatus")?;
    if !batch.starts_with("import-") || safe_component(&batch, "") != batch {
        return Err("Ungültiger Importstatus".into());
    }
    let commit = root.join(".imports").join(format!("{batch}.json"));
    reject_links(&commit)?;
    if !commit.exists() {
        return Ok(false);
    }
    let ids: Vec<String> =
        serde_json::from_str(&fs::read_to_string(commit).map_err(|e| e.to_string())?)
            .map_err(|_| "Ungültiger Importabschluss")?;
    Ok(directory
        .file_name()
        .and_then(|s| s.to_str())
        .is_some_and(|id| ids.iter().any(|item| item == id)))
}

#[tauri::command]
fn load_case_projects(app: AppHandle) -> Result<Vec<String>, String> {
    let _guard = storage_io_guard()?;
    let mut projects = Vec::new();
    let root = storage_root(&app)?;
    for entry in fs::read_dir(&root).map_err(|error| error.to_string())? {
        let directory = entry.map_err(|error| error.to_string())?.path();
        if directory
            .file_name()
            .is_some_and(|s| s.to_string_lossy().starts_with('.'))
        {
            continue;
        }
        reject_links(&directory)?;
        if !import_is_committed(&root, &directory)? {
            continue;
        }
        let path = directory.join("project.json");
        reject_links(&path)?;
        if path.is_file() {
            let content = fs::read_to_string(path).map_err(|_| {
                "Ein gespeicherter Vorgang konnte nicht gelesen werden.".to_string()
            })?;
            let value = serde_json::from_str::<serde_json::Value>(&content)
                .map_err(|_| "Ein gespeicherter Vorgang enthält ungültige Daten.".to_string())?;
            validate_project(
                &value,
                directory
                    .file_name()
                    .and_then(|s| s.to_str())
                    .ok_or("Ungültige Vorgangs-ID")?,
            )?;
            projects.push(content);
        }
    }
    Ok(projects)
}

#[tauri::command]
fn save_case_asset(
    app: AppHandle,
    case_id: String,
    category: String,
    asset_id: String,
    file_name: String,
    data_url: String,
) -> Result<String, String> {
    let _guard = storage_io_guard()?;
    write_asset(
        &case_directory(&app, &case_id)?,
        &category,
        &asset_id,
        &file_name,
        &data_url,
    )
}

#[tauri::command]
fn read_case_asset(
    app: AppHandle,
    case_id: String,
    relative_path: String,
    mime_type: String,
) -> Result<String, String> {
    let _guard = storage_io_guard()?;
    read_asset(&case_directory(&app, &case_id)?, &relative_path, &mime_type)
}

#[tauri::command]
fn trash_case(
    app: AppHandle,
    case_id: String,
    deleted_by: Option<case_trash::DeletionAuthor>,
    expected_updated_at: Option<String>,
) -> Result<(), String> {
    let _guard = storage_io_guard()?;
    case_trash::move_case(
        &storage_root(&app)?,
        &case_id,
        deleted_by,
        expected_updated_at.as_deref(),
    )
}

#[tauri::command]
fn list_case_trash(app: AppHandle) -> Result<String, String> {
    let _guard = storage_io_guard()?;
    serde_json::to_string(&case_trash::list(&storage_root(&app)?)?)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn restore_trashed_case(app: AppHandle, token: String) -> Result<String, String> {
    let _guard = storage_io_guard()?;
    serde_json::to_string(&case_trash::restore(&storage_root(&app)?, &token)?)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn purge_trashed_case(app: AppHandle, token: String, confirmation: String) -> Result<(), String> {
    let _guard = storage_io_guard()?;
    case_trash::purge(&storage_root(&app)?, &token, &confirmation)
}

#[tauri::command]
fn empty_case_trash(
    app: AppHandle,
    confirmation: String,
    tokens: Option<Vec<String>>,
) -> Result<(), String> {
    let _guard = storage_io_guard()?;
    let root = storage_root(&app)?;
    if let Some(tokens) = tokens {
        return case_trash::empty_selection(&root, &confirmation, &tokens);
    }
    case_trash::empty(&root, &confirmation)
}

/// Windows canonical paths carry the verbatim prefix `\\?\`. It is valid but
/// confusing in the storage overview, so "path" fields are shown without it.
fn display_paths(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Object(map) => {
            for (key, item) in map.iter_mut() {
                if key == "path" {
                    if let serde_json::Value::String(text) = item {
                        if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
                            *text = format!(r"\\{rest}");
                        } else if let Some(rest) = text.strip_prefix(r"\\?\") {
                            *text = rest.to_string();
                        }
                    }
                }
                display_paths(item);
            }
        }
        serde_json::Value::Array(items) => items.iter_mut().for_each(display_paths),
        _ => {}
    }
}

#[tauri::command]
async fn desktop_safety_storage(app: AppHandle) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        let base = app_storage_base(&app)?;
        let trash = case_trash::storage_usage(&base.join(".case-trash"))?;
        let backups = backup::retention_usage(&base, "backup")?;
        let fallback = backup::retention_usage(&base, "fallback")?;
        let mut usage = serde_json::json!({"trash":trash,"backups":backups,"fallback":fallback});
        display_paths(&mut usage);
        serde_json::to_string(&usage).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn reveal_storage_retention(app: AppHandle, kind: String, name: String) -> Result<(), String> {
    let _guard = storage_io_guard()?;
    let path = backup::retention_path(&app_storage_base(&app)?, &kind, &name)?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn purge_storage_retention(
    app: AppHandle,
    kind: String,
    name: String,
    confirmation: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        backup::purge_retention(&app_storage_base(&app)?, &kind, &name, &confirmation)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn open_case_directory(app: AppHandle, case_id: String) -> Result<String, String> {
    let _guard = storage_io_guard()?;
    let directory = case_directory(&app, &case_id)?;
    let display_path = directory.to_string_lossy().into_owned();
    // The detached default opener reports only spawning, not launch failures.
    // Explicitly target Finder and check the launch result on macOS.
    #[cfg(target_os = "macos")]
    {
        let status = Command::new("/usr/bin/open")
            .args(["-a", "Finder", "--"])
            .arg(&directory)
            .status()
            .map_err(|error| format!("Finder konnte nicht gestartet werden: {error}"))?;
        if !status.success() {
            return Err("Finder hat den Vorgangsordner nicht geöffnet.".into());
        }
    }
    #[cfg(not(target_os = "macos"))]
    app.opener()
        .open_path(display_path.clone(), None::<&str>)
        .map_err(|error| error.to_string())?;
    Ok(display_path)
}

#[tauri::command]
fn save_case_export(
    app: AppHandle,
    case_id: String,
    file_name: String,
    base64_data: String,
) -> Result<String, String> {
    let _guard = storage_io_guard()?;
    Ok(
        write_export(&case_directory(&app, &case_id)?, &file_name, &base64_data)?
            .to_string_lossy()
            .into_owned(),
    )
}

fn write_selected_export(base: &Path, destination: &Path, base64_data: &str) -> Result<(), String> {
    let name = destination.file_name().ok_or("Ungültiger Speicherpfad")?;
    let parent = fs::canonicalize(destination.parent().ok_or("Der Zielordner fehlt.")?)
        .map_err(|error| error.to_string())?;
    if parent.starts_with(base)
        || fs::canonicalize(base).is_ok_and(|managed| parent.starts_with(managed))
    {
        return Err("Bitte einen Zielordner außerhalb der TraceLine-Ablage wählen.".into());
    }
    let bytes = STANDARD
        .decode(base64_data)
        .map_err(|error| error.to_string())?;
    write_binary_atomic(&parent.join(name), &bytes)
}

#[tauri::command]
fn save_export_to_path(
    app: AppHandle,
    file_path: String,
    base64_data: String,
) -> Result<String, String> {
    let destination = PathBuf::from(file_path);
    // This writes outside managed storage, so recovery can run without its lock.
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    let managed = fs::canonicalize(&app_data)
        .unwrap_or(app_data)
        .join("TraceLine");
    write_selected_export(&managed, &destination, &base64_data)?;
    Ok(destination.to_string_lossy().into_owned())
}

#[tauri::command]
fn save_profiles(app: AppHandle, profiles_json: String) -> Result<(), String> {
    let _guard = storage_io_guard()?;
    validate_profile_store(
        &serde_json::from_str::<serde_json::Value>(&profiles_json)
            .map_err(|_| "Ungültiges Profil-JSON")?,
    )?;
    let path = storage_root(&app)?
        .parent()
        .ok_or("Ungültiger Speicherort")?
        .join("profiles.json");
    write_json_atomic(&path, &profiles_json)
}

fn validate_profile_store(value: &serde_json::Value) -> Result<(), String> {
    if value
        .get("version")
        .is_some_and(|version| !version.is_null() && !matches!(version.as_u64(), Some(1 | 2)))
    {
        return Err("Nicht unterstützte Profilversion".into());
    }
    let profiles = value["profiles"]
        .as_array()
        .ok_or("Ungültiger Profilbestand")?;
    let mut ids = std::collections::HashSet::new();
    for profile in profiles {
        let id = profile["id"]
            .as_str()
            .filter(|id| !id.is_empty())
            .ok_or("Profil-ID fehlt")?;
        if !ids.insert(id)
            || !profile["values"].is_object()
            || profile
                .get("name")
                .is_some_and(|name| !name.is_null() && !name.is_string())
        {
            return Err("Ungültiges Profil oder doppelte Profil-ID".into());
        }
    }
    workspace_import::validate_registry(value)?;
    case_templates::validate_profile_phrase_labels(value)?;
    case_templates::validate_checklists(value)?;
    case_templates::validate_catalog(value)
}

#[tauri::command]
async fn remove_person_workspace(
    app: AppHandle,
    workspace_id: String,
    destination: Option<String>,
    updated_at: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        let root = storage_root(&app)?;
        let base = root.parent().ok_or("Ungültige Ablage")?;
        Ok(
            workspace_catalog::remove(base, &workspace_id, destination.as_deref(), &updated_at)?
                .to_string(),
        )
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
fn load_profiles(app: AppHandle) -> Result<Option<String>, String> {
    let _guard = storage_io_guard()?;
    let path = storage_root(&app)?
        .parent()
        .ok_or("Ungültiger Speicherort")?
        .join("profiles.json");
    reject_links(&path)?;
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path)
        .map(Some)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn local_llm_status(app: AppHandle) -> Result<String, String> {
    serde_json::to_string(&local_llm_status_value(&app)?).map_err(|error| error.to_string())
}

#[tauri::command]
fn desktop_storage_generation(app: AppHandle) -> Result<String, String> {
    let _guard = storage_io_guard()?;
    let root = storage_root(&app)?;
    backup::generation(root.parent().ok_or("Ungültige Ablage")?)
}

#[tauri::command]
async fn prepare_case_handover(app: AppHandle, case_id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        Ok(case_handover::prepare(&app_storage_base(&app)?, &case_id)?.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn create_case_handover(
    app: AppHandle,
    file_path: String,
    project_json: String,
    metadata_json: String,
    profile_json: String,
    known_module_types: Vec<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        let parse = |value: &str| {
            serde_json::from_str(value)
                .map_err(|error| format!("Ungültige Weitergabedaten: {error}"))
        };
        Ok(case_handover::create(
            &app_storage_base(&app)?,
            Path::new(&file_path),
            &parse(&project_json)?,
            &parse(&metadata_json)?,
            parse(&profile_json)?,
            &known_module_types,
        )?
        .to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn preview_case_handover(file_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        Ok(case_handover::preview(Path::new(&file_path))?.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn import_case_handover(
    app: AppHandle,
    file_path: String,
    fingerprint: String,
    overrides_json: String,
    known_module_types: Vec<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        let overrides =
            serde_json::from_str(&overrides_json).map_err(|_| "Ungültige Weitergabedaten")?;
        Ok(case_handover::import(
            &app_storage_base(&app)?,
            Path::new(&file_path),
            &known_module_types,
            &fingerprint,
            &overrides,
        )?
        .to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn create_full_backup(
    app: AppHandle,
    file_path: String,
    profiles_json: String,
    known_module_types: Vec<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        let root = storage_root(&app)?;
        let result = backup::create(
            root.parent().ok_or("Ungültige Ablage")?,
            Path::new(&file_path),
            &profiles_json,
            &known_module_types,
        )?;
        serde_json::to_string(&result).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn preview_full_backup(app: AppHandle, file_path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        let root = storage_root(&app)?;
        let result = backup::preview(
            root.parent().ok_or("Ungültige Ablage")?,
            Path::new(&file_path),
        )?;
        serde_json::to_string(&result).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn import_backup_workspace(
    app: AppHandle,
    file_path: String,
    known_module_types: Vec<String>,
    fingerprint: String,
    name: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        let root = storage_root(&app)?;
        let base = root.parent().ok_or("Ungültige Ablage")?;
        let result = workspace_import::import(
            base,
            Path::new(&file_path),
            &known_module_types,
            &fingerprint,
            &name,
        )?;
        serde_json::to_string(&result).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn restore_full_backup(
    app: AppHandle,
    file_path: String,
    known_module_types: Vec<String>,
    fingerprint: String,
    confirmation: String,
    profiles_json: Option<String>,
) -> Result<String, String> {
    if confirmation != "ERSETZEN" || fingerprint.len() != 64 {
        return Err("Vorschau oder Bestätigung zum Ersetzen fehlt.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = storage_io_guard()?;
        let root = storage_root(&app)?;
        let base = root.parent().ok_or("Ungültige Ablage")?;
        let profile_path = base.join("profiles.json");
        reject_links(&profile_path)?;
        let profiles = match profiles_json {
            Some(portable) => portable,
            None if profile_path.exists() => {
                fs::read_to_string(profile_path).map_err(|e| e.to_string())?
            }
            None => r#"{"version":2,"profiles":[]}"#.into(),
        };
        let result = backup::restore_confirmed(
            base,
            Path::new(&file_path),
            &known_module_types,
            &fingerprint,
            &profiles,
        )?;
        serde_json::to_string(&result).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn local_llm_set_model(
    app: AppHandle,
    model_path: String,
    slot: Option<String>,
) -> Result<String, String> {
    let _guard = model_run_guard()?;
    let key = model_setting_key(slot.as_deref())?;
    let path = PathBuf::from(model_path);
    validate_gguf(&path)?;
    let mut settings = read_app_settings(&app)?;
    settings[key] = serde_json::Value::String(path.to_string_lossy().into_owned());
    write_app_settings(&app, &settings)?;
    local_llm_status(app)
}

#[tauri::command]
fn local_llm_remove_model(app: AppHandle, slot: Option<String>) -> Result<(), String> {
    let _guard = model_run_guard()?;
    let key = model_setting_key(slot.as_deref())?;
    let mut settings = read_app_settings(&app)?;
    if let Some(object) = settings.as_object_mut() {
        object.remove(key);
    }
    write_app_settings(&app, &settings)
}

#[tauri::command]
fn local_llm_cancel() {
    MODEL_CANCEL_EPOCH.fetch_add(1, Ordering::SeqCst);
    MODEL_CANCEL.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn local_llm_generate(
    app: AppHandle,
    system_prompt: String,
    user_prompt: String,
    max_tokens: u32,
    slot: Option<String>,
) -> Result<String, String> {
    if system_prompt.len() > 8_000 || user_prompt.len() > 48_000 {
        return Err("Der strukturierte Modellinput ist zu groß.".into());
    }
    let cancel_epoch = MODEL_CANCEL_EPOCH.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        run_local_llm(
            &app,
            &system_prompt,
            &user_prompt,
            max_tokens,
            cancel_epoch,
            slot.as_deref(),
        )
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Most characters of document text handed to the case; the rest is marked as cut off.
const MAX_CARD_TEXT_CHARS: usize = 150_000;

/// Reads the text of one stored case file; scanned PDF pages and images go
/// through the operating system's OCR. Returns JSON for the card.
fn extract_document_text(path: &Path, file_name: &str) -> Result<serde_json::Value, String> {
    use document_text::{extract, formats};
    let kind = match formats::classify(Path::new(file_name)) {
        formats::FileClass::Supported(kind) => kind,
        formats::FileClass::Legacy => {
            return Ok(serde_json::json!({ "status": "unsupported", "reason": "legacy" }))
        }
        formats::FileClass::Ignored => {
            return Ok(serde_json::json!({ "status": "unsupported", "reason": "format" }))
        }
    };
    let extraction = match extract::extract(path, kind, extract::ExtractOptions { ocr: true }) {
        Ok(extraction) => extraction,
        Err(error) => return Ok(serde_json::json!({ "status": "error", "reason": error.code() })),
    };
    let mut remaining = MAX_CARD_TEXT_CHARS;
    let mut truncated = extraction.truncated;
    let mut parts = Vec::new();
    let spreadsheet = matches!(
        kind,
        formats::DocumentKind::Spreadsheet | formats::DocumentKind::OpenDocumentSpreadsheet
    );
    for part in &extraction.parts {
        let text = if spreadsheet {
            part.text.as_str()
        } else {
            part.text.trim()
        };
        if text.trim().is_empty() {
            continue;
        }
        if remaining == 0 {
            truncated = true;
            break;
        }
        let kept: String = text.chars().take(remaining).collect();
        let count = kept.chars().count();
        if count < text.chars().count() {
            truncated = true;
        }
        remaining -= count;
        parts.push(serde_json::json!({ "label": part.label, "page": part.page, "ocr": part.ocr, "text": kept }));
    }
    Ok(serde_json::json!({
        "status": if parts.is_empty() { "empty" } else { "ok" },
        "kind": kind.as_str(),
        "pages": extraction.pages,
        "ocrPages": extraction.ocr_pages,
        "ocrFailures": extraction.ocr_failures,
        "ocrUnavailable": extraction.ocr_unavailable,
        "truncated": truncated,
        "parts": parts,
    }))
}

#[tauri::command]
async fn extract_case_asset_text(
    app: AppHandle,
    case_id: String,
    relative_path: String,
    file_name: String,
) -> Result<String, String> {
    let path = {
        let _guard = storage_io_guard()?;
        let path = case_directory(&app, &case_id)?.join(safe_relative_path(&relative_path)?);
        reject_links(&path)?;
        path
    };
    tauri::async_runtime::spawn_blocking(move || {
        extract_document_text(&path, &file_name).map(|value| value.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn extract_case_sheet_range(
    app: AppHandle,
    case_id: String,
    relative_path: String,
    file_name: String,
    sheet: Option<String>,
    range: String,
    expected_sha256: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use document_text::sheet::{self, Region};
        let _guard = storage_io_guard()?;
        let relative = safe_relative_path(&relative_path)?;
        if !(relative.starts_with("Belege") || relative.starts_with("Screenshots")) {
            return Err("Die Tabelle muss ein Beleg des Vorgangs sein.".into());
        }
        let path = case_directory(&app, &case_id)?.join(relative);
        reject_links(&path)?;
        let extension = Path::new(&file_name)
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        let actual_extension = path
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        if extension != actual_extension || !matches!(extension.as_str(), "xlsx" | "xls" | "ods") {
            return Err("Die Datei ist keine unterstützte Tabelle.".into());
        }
        if sheet
            .as_deref()
            .is_some_and(|name| !sheet::valid_sheet_name(name))
        {
            return Err("Ungültiger Name für das Tabellenblatt.".into());
        }
        let region = Region::selection(&range)
            .ok_or("Einen gültigen Zellbereich mit höchstens 2.000 Zellen eingeben.")?;
        extract_verified_case_sheet(
            &path,
            &extension,
            sheet.as_deref(),
            region,
            expected_sha256.as_deref(),
        )
    })
    .await
    .map_err(|error| error.to_string())?
}

fn extract_verified_case_sheet(
    path: &Path,
    extension: &str,
    name: Option<&str>,
    region: document_text::sheet::Region,
    expected_sha256: Option<&str>,
) -> Result<String, String> {
    use document_text::sheet;
    let fingerprint = || {
        let mut file = fs::File::open(path)
            .map_err(|_| "Originaldatei fehlt oder kann nicht gelesen werden.")?;
        backup::copy_hash(&mut file, &mut std::io::sink(), 64 * 1024 * 1024)
            .map(|(_, hash)| hash)
            .map_err(|error| format!("Originaltabelle konnte nicht geprüft werden. {error}"))
    };
    let sha256 = fingerprint()?;
    const CHANGED: &str = "Die Originaldatei hat sich seit der Auswahl geändert.";
    if expected_sha256.is_some_and(|expected| expected != sha256) {
        return Err(CHANGED.into());
    }
    let table = sheet::extract(path, extension, name, region).map_err(|error| match error {
        document_text::ExtractError::TooLarge => {
            "Die Tabelle überschreitet eine Größen- oder Formatgrenze.".to_string()
        }
        _ => "Tabelle oder Tabellenblatt konnte nicht gelesen werden.".to_string(),
    })?;
    if fingerprint()? != sha256 {
        return Err(CHANGED.into());
    }
    let mut result = serde_json::to_value(table).map_err(|error| error.to_string())?;
    result["sha256"] = serde_json::Value::String(sha256);
    serde_json::to_string(&result).map_err(|error| error.to_string())
}

#[tauri::command]
async fn local_llm_test(app: AppHandle, slot: Option<String>) -> Result<String, String> {
    let system_prompt = "Du bist eine lokale Redaktionshilfe. Ergänze keine Fakten. Gib ausschließlich Text zwischen <berichtstext> und </berichtstext> aus. Arbeite ohne sichtbaren Denkprozess.".to_string();
    let user_prompt = "Formuliere aus diesen synthetischen Angaben einen kurzen sachlichen Satz: Plattform ExampleNet; Benutzername test_profil; Bewertungsstufe Nur Existenznachweis.".to_string();
    let cancel_epoch = MODEL_CANCEL_EPOCH.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        run_local_llm(
            &app,
            &system_prompt,
            &user_prompt,
            96,
            cancel_epoch,
            slot.as_deref(),
        )
    })
    .await
    .map_err(|error| error.to_string())?
}

static ALLOW_MAIN_CLOSE: AtomicBool = AtomicBool::new(false);

#[tauri::command]
async fn companion_main_confirm_close(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Nur im Hauptfenster verfügbar".into());
    }
    ALLOW_MAIN_CLOSE.store(true, Ordering::SeqCst);
    window.close().map_err(|e| e.to_string())
}

fn main_window_browser_args(config: &tauri::Config) -> Option<&str> {
    config
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .and_then(|window| window.additional_browser_args.as_deref())
        .map(str::trim)
        .filter(|args| !args.is_empty())
}

#[tauri::command]
async fn companion_report(window: tauri::WebviewWindow, channel: String) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Nur im Hauptfenster verfügbar".into());
    }
    let app = window.app_handle();
    if channel.is_empty() {
        if let Some(old) = app.get_webview_window("report-window") {
            old.destroy().map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    if channel.len() != 32 || !channel.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Ungültige Fensterkennung".into());
    }
    if let Some(existing) = app.get_webview_window("report-window") {
        let _ = existing.unminimize();
        existing.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    let mut builder = tauri::WebviewWindowBuilder::new(
        app,
        "report-window",
        tauri::WebviewUrl::App(format!("index.html?dual=report&channel={channel}").into()),
    )
    .title("TraceLine · Bericht")
    .inner_size(1360.0, 900.0)
    .min_inner_size(900.0, 600.0)
    .disable_drag_drop_handler();
    if let Some(args) = main_window_browser_args(app.config()) {
        builder = builder.additional_browser_args(args);
    }
    builder.build().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn companion_report_focus(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Nur im Hauptfenster verfügbar".into());
    }
    if let Some(existing) = window.app_handle().get_webview_window("report-window") {
        let _ = existing.unminimize();
        existing.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn application_context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if window.label() == "report-window" {
                    if window.app_handle().get_webview_window("main").is_some()
                        && window
                            .app_handle()
                            .emit_to("main", "dual-report-close-requested", ())
                            .is_ok()
                    {
                        api.prevent_close();
                    }
                } else if window.label() == "main"
                    && window.app_handle().get_webview_window("report-window").is_some()
                    && !ALLOW_MAIN_CLOSE.swap(false, Ordering::SeqCst)
                    && window
                        .app_handle()
                        .emit_to("main", "dual-main-close-requested", ())
                        .is_ok()
                {
                    api.prevent_close();
                }
            }
            tauri::WindowEvent::Destroyed if window.label() == "report-window" => {
                let _ = window
                    .app_handle()
                    .emit_to("main", "dual-report-destroyed", ());
            }
            tauri::WindowEvent::Destroyed if window.label() == "main" => {
                if let Some(child) = window.app_handle().get_webview_window("report-window") {
                    let _ = child.destroy();
                }
            }
            _ => {}
        })
        .setup(|app| {
            let path = app_storage_base(app.handle())?.join("instance.lock");
            reject_links(&path)?;
            let lock = fs::OpenOptions::new().create(true).truncate(false).read(true).write(true).open(&path)?;
            if lock.try_lock().is_err() {
                use tauri_plugin_dialog::DialogExt;
                app.dialog().message("Diese Ablage ist bereits in einer anderen App-Instanz geöffnet. Bitte das vorhandene Fenster verwenden.").blocking_show();
                return Err("Ablage bereits geöffnet".into());
            }
            app.manage(lock);
            // Recover only our explicit restore journal after taking the instance lock.
            let base = path.parent().ok_or("Ungültige Ablage")?;
            if let Err(error) = backup::recover(base)
                .and_then(|()| workspace_import::recover(base))
                .and_then(|()| workspace_catalog::recover(base))
            {
                use tauri_plugin_dialog::DialogExt;
                app.dialog().message(format!("TraceLine wurde nicht geöffnet, damit in der Ablage nichts verloren geht. Bitte den Ordner sichern, bevor daran etwas geändert wird.\n\n{error}\n\n{}", base.display())).blocking_show();
                return Err(error.into());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            companion_report,
            companion_report_focus,
            companion_main_confirm_close,
            desktop_storage_info,
            desktop_storage_generation,
            create_full_backup,
            prepare_case_handover,
            create_case_handover,
            preview_case_handover,
            import_case_handover,
            preview_full_backup,
            import_backup_workspace,
            restore_full_backup,
            open_storage_directory,
            open_checklist_url,
            ensure_case_directory,
            save_case_project,
            load_case_projects,
            save_case_asset,
            read_case_asset,
            extract_case_asset_text,
            extract_case_sheet_range,
            trash_case,
            list_case_trash,
            restore_trashed_case,
            purge_trashed_case,
            empty_case_trash,
            desktop_safety_storage,
            reveal_storage_retention,
            purge_storage_retention,
            remove_person_workspace,
            open_case_directory,
            save_case_export,
            save_export_to_path,
            save_profiles,
            load_profiles,
            local_llm_status,
            local_llm_set_model,
            local_llm_remove_model,
            local_llm_generate,
            local_llm_cancel,
            local_llm_test
        ])
        .run(application_context())
        .expect("Fehler beim Start von TraceLine");
}

#[cfg(test)]
mod tests {
    #[test]
    fn checklist_links_accept_only_web_addresses_without_credentials() {
        for value in ["https://example.test/mail?q=qa", "http://example.test/"] {
            assert_eq!(parse_checklist_url(value).unwrap().as_str(), value);
        }
        for value in [
            "file:///synthetic.txt",
            "mailto:qa@example.test",
            "data:text/plain,synthetic",
            "javascript:0",
            "https://qa@example.test/",
            "/relative",
        ] {
            assert!(parse_checklist_url(value).is_err(), "{value}");
        }
    }

    #[test]
    fn storage_overview_paths_hide_windows_verbatim_prefix() {
        let mut value = serde_json::json!({
            "trash": {"path": r"\\?\C:\Users\QA\AppData\Roaming\org.traceline.community\TraceLine\.case-trash", "bytes": 0},
            "backups": {"path": r"\\?\UNC\server\share\TraceLine", "entries": [{"name": r"\\?\keep", "path": "/Users/qa/TraceLine"}]}
        });
        display_paths(&mut value);
        assert_eq!(
            value["trash"]["path"],
            r"C:\Users\QA\AppData\Roaming\org.traceline.community\TraceLine\.case-trash"
        );
        assert_eq!(value["backups"]["path"], r"\\server\share\TraceLine");
        assert_eq!(
            value["backups"]["entries"][0]["path"],
            "/Users/qa/TraceLine"
        );
        assert_eq!(value["backups"]["entries"][0]["name"], r"\\?\keep");
    }

    use super::*;

    fn spreadsheet_fixture(path: &Path, parts: &[(&str, &str)]) {
        let mut writer = zip::ZipWriter::new(fs::File::create(path).unwrap());
        for (name, markup) in parts {
            writer
                .start_file(*name, zip::write::SimpleFileOptions::default())
                .unwrap();
            writer.write_all(markup.as_bytes()).unwrap();
        }
        writer.finish().unwrap();
    }

    #[test]
    fn extracts_sparse_xlsx_cells_cached_values_formats_merges_and_visibility() {
        let root = test_directory("synthetic-xlsx");
        let path = root.join("sparse.xlsx");
        let parts = [
            (
                "xl/workbook.xml",
                r#"<workbook xmlns:r="urn:qa"><sheets><sheet name="Zahlungsabgleich" r:id="r1"/><sheet name="Übersicht" r:id="r2"/></sheets></workbook>"#,
            ),
            (
                "xl/_rels/workbook.xml.rels",
                r#"<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="/xl/worksheets/sheet2.xml"/></Relationships>"#,
            ),
            (
                "xl/sharedStrings.xml",
                r#"<sst><si><t>Verbundene &amp; gebuchte Position</t></si></sst>"#,
            ),
            (
                "xl/styles.xml",
                r##"<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd.mm.yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00 &quot;EUR&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>"##,
            ),
            (
                "xl/worksheets/sheet1.xml",
                r#"<worksheet><cols><col min="3" max="3" hidden="1"/></cols><sheetData><row r="4"><c r="B4" t="s"><v>0</v></c><c r="E4" s="1"><v>46082</v></c></row><row r="6" hidden="1"><c r="F6" s="2"><f>1000+250.25</f><v>1250.25</v></c></row></sheetData><mergeCells><mergeCell ref="B4:C5"/></mergeCells></worksheet>"#,
            ),
            (
                "xl/worksheets/sheet2.xml",
                r#"<worksheet><sheetData><row><c r="H12" t="inlineStr"><is><t>Übersicht</t></is></c></row></sheetData></worksheet>"#,
            ),
        ];
        spreadsheet_fixture(&path, &parts);
        let range = document_text::sheet::Region::selection("B4:F6").unwrap();
        let json: serde_json::Value = serde_json::from_str(
            &extract_verified_case_sheet(&path, "xlsx", None, range, None).unwrap(),
        )
        .unwrap();
        assert_eq!(
            json["sheets"],
            serde_json::json!(["Zahlungsabgleich", "Übersicht"])
        );
        assert_eq!(json["hiddenRows"], serde_json::json!([6]));
        assert_eq!(json["hiddenColumns"], serde_json::json!([3]));
        // The end of the data is reported for the whole sheet, not the window.
        assert_eq!(
            (json["usedRows"].as_u64(), json["usedColumns"].as_u64()),
            (Some(6), Some(6))
        );
        let corner: serde_json::Value = serde_json::from_str(
            &extract_verified_case_sheet(
                &path,
                "xlsx",
                None,
                document_text::sheet::Region::selection("A1").unwrap(),
                None,
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(
            (corner["usedRows"].as_u64(), corner["usedColumns"].as_u64()),
            (Some(6), Some(6))
        );
        let cells = json["cells"].as_array().unwrap();
        assert_eq!(cells.len(), 15);
        assert_eq!(cells[0]["text"], "Verbundene & gebuchte Position");
        assert_eq!(cells[1]["text"], "");
        assert_eq!(cells[1]["merge"], serde_json::json!([4, 2, 5, 3]));
        assert_eq!(cells[3]["text"], "01.03.2026");
        assert_eq!(cells[14]["text"], "1,250.25 EUR");
        let sparse = document_text::sheet::Region::selection("G11:H12").unwrap();
        let other: serde_json::Value = serde_json::from_str(
            &extract_verified_case_sheet(
                &path,
                "xlsx",
                Some("Übersicht"),
                sparse,
                json["sha256"].as_str(),
            )
            .unwrap(),
        )
        .unwrap();
        assert_eq!(
            other["cells"][3],
            serde_json::json!({"row":12,"column":8,"text":"Übersicht"})
        );
        fs::write(&path, b"synthetic replacement").unwrap();
        assert!(
            extract_verified_case_sheet(&path, "xlsx", None, range, json["sha256"].as_str())
                .unwrap_err()
                .contains("seit der Auswahl geändert")
        );
        fs::remove_file(path).unwrap();
        assert!(extract_verified_case_sheet(
            &root.join("sparse.xlsx"),
            "xlsx",
            None,
            range,
            json["sha256"].as_str()
        )
        .unwrap_err()
        .contains("Originaldatei fehlt"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn extracts_ods_addresses_from_repeated_empty_rows_and_columns() {
        let root = test_directory("synthetic-ods");
        let path = root.join("zahlungen.ods");
        let xml = r#"<office:document-content xmlns:office="urn:office" xmlns:table="urn:table" xmlns:text="urn:text">
            <office:body><office:spreadsheet><table:table table:name="Zahlungen">
            <table:table-column table:number-columns-repeated="2"/>
            <table:table-column table:visibility="collapse"/>
            <table:table-row table:number-rows-repeated="3"/>
            <table:table-row table:visibility="filter"><table:table-cell/>
            <table:table-cell table:number-columns-spanned="2" office:value-type="date" office:date-value="2026-03-01"><text:p>01.03.2026</text:p></table:table-cell>
            <table:covered-table-cell/><table:table-cell table:formula="of:=2+3" office:value-type="currency" office:value="5"><text:p>5,00 EUR</text:p><office:annotation><text:p>Interner Testkommentar</text:p></office:annotation></table:table-cell>
            </table:table-row><table:table-row table:number-rows-repeated="1000"><table:table-cell table:number-columns-repeated="3"/></table:table-row>
            </table:table><table:table table:name="Zweites Blatt"/></office:spreadsheet></office:body></office:document-content>"#;
        spreadsheet_fixture(&path, &[("content.xml", xml)]);
        let range = document_text::sheet::Region::selection("B3:D5").unwrap();
        let data: serde_json::Value = serde_json::from_str(
            &extract_verified_case_sheet(&path, "ods", Some("Zahlungen"), range, None).unwrap(),
        )
        .unwrap();
        assert_eq!(
            data["sheets"],
            serde_json::json!(["Zahlungen", "Zweites Blatt"])
        );
        assert_eq!(data["hiddenRows"], serde_json::json!([4]));
        assert_eq!(data["hiddenColumns"], serde_json::json!([3]));
        assert_eq!(
            data["cells"][0],
            serde_json::json!({"row":3,"column":2,"text":""})
        );
        assert_eq!(data["cells"][3]["text"], "01.03.2026");
        assert_eq!(data["cells"][4]["merge"], serde_json::json!([4, 2, 4, 3]));
        assert_eq!(data["cells"][5]["text"], "5,00 EUR");
        // 1.000 repeated empty rows do not count as data.
        assert_eq!(
            (data["usedRows"].as_u64(), data["usedColumns"].as_u64()),
            (Some(4), Some(4))
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn extracts_legacy_xls_with_cached_formula_and_cell_format() {
        fn record(output: &mut Vec<u8>, kind: u16, payload: &[u8]) {
            output.extend(kind.to_le_bytes());
            output.extend((payload.len() as u16).to_le_bytes());
            output.extend(payload);
        }

        let root = test_directory("synthetic-xls");
        let path = root.join("zahlungsabgleich.xls");
        let mut workbook = Vec::new();
        record(&mut workbook, 0x0809, &[0, 6, 5, 0]);
        let mut style = [0; 20];
        style[2] = 4;
        record(&mut workbook, 0x00e0, &style);
        let sheet_offset_field = workbook.len() + 4;
        let mut sheet = vec![0, 0, 0, 0, 0, 0, 9, 0];
        sheet.extend_from_slice(b"Zahlungen");
        record(&mut workbook, 0x0085, &sheet);
        record(&mut workbook, 0x000a, &[]);
        let offset = (workbook.len() as u32).to_le_bytes();
        workbook[sheet_offset_field..sheet_offset_field + 4].copy_from_slice(&offset);
        record(&mut workbook, 0x0809, &[0, 6, 16, 0]);
        let mut row = [0; 16];
        row[0] = 3;
        row[12] = 0x20;
        record(&mut workbook, 0x0208, &row);
        record(&mut workbook, 0x007d, &[2, 0, 2, 0, 0, 0, 0, 0, 1, 0, 0, 0]);
        record(&mut workbook, 0x00e5, &[1, 0, 3, 0, 3, 0, 1, 0, 2, 0]);
        let mut cached = vec![3, 0, 1, 0, 0, 0];
        cached.extend(1250.25_f64.to_le_bytes());
        cached.extend_from_slice(&[0; 6]);
        cached.extend_from_slice(&[3, 0, 0x1e, 1, 0]);
        record(&mut workbook, 0x0006, &cached);
        record(&mut workbook, 0x000a, &[]);
        let mut compound = cfb::create(&path).unwrap();
        compound
            .create_stream("/Workbook")
            .unwrap()
            .write_all(&workbook)
            .unwrap();
        compound.flush().unwrap();
        drop(compound);

        let range = document_text::sheet::Region::selection("B4:D5").unwrap();
        let data: serde_json::Value = serde_json::from_str(
            &extract_verified_case_sheet(&path, "xls", Some("Zahlungen"), range, None).unwrap(),
        )
        .unwrap();
        assert_eq!(data["hiddenRows"], serde_json::json!([4]));
        assert_eq!(data["hiddenColumns"], serde_json::json!([3]));
        assert_eq!(data["cells"][0]["text"], "1,250.25");
        assert_eq!(
            (data["usedRows"].as_u64(), data["usedColumns"].as_u64()),
            (Some(4), Some(2))
        );
        assert_eq!(data["cells"][1]["merge"], serde_json::json!([4, 2, 4, 3]));
        assert_eq!(
            data["cells"][5],
            serde_json::json!({"row":5,"column":4,"text":""})
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn validates_sheet_evidence_and_keeps_page_geometry_exclusive() {
        let mut evidence = serde_json::json!([{"paragraphId":"p","sourceId":"src","assetId":"file",
            "sha256":"0".repeat(64),"page":null,"sheet":"Zahlungen","range":"B4:F12","marks":["F4","B12"]}]);
        assert!(valid_investigation_evidence(&evidence));
        evidence[0]["marks"] = serde_json::json!(["F4", "F4"]);
        assert!(!valid_investigation_evidence(&evidence));
        evidence[0]["marks"] = serde_json::json!(["A4"]);
        assert!(!valid_investigation_evidence(&evidence));
        evidence[0]["marks"] = serde_json::Value::Null;
        evidence[0]["range"] = serde_json::json!("A1:Z200");
        assert!(!valid_investigation_evidence(&evidence));
        evidence[0]["range"] = serde_json::json!("B4");
        evidence[0]["page"] = serde_json::json!(1);
        assert!(!valid_investigation_evidence(&evidence));
    }

    #[test]
    fn project_handover_is_optional_and_checked() {
        let mut project = serde_json::json!({"version":6,"id":"case","case":{},"modules":[]});
        assert!(validate_project(&project, "case").is_ok());
        let hash = "b".repeat(64);
        project["handover"] = serde_json::json!({"lineageId":"case","base":hash,"seen":[hash]});
        assert!(validate_project(&project, "case").is_ok());
        project["handover"]["base"] = serde_json::json!("ABC");
        assert!(validate_project(&project, "case").is_err());
        project["handover"] = serde_json::json!({"lineageId":"../x","base":hash,"seen":[]});
        assert!(validate_project(&project, "case").is_err());
    }

    #[test]
    fn project_evidence_accepts_legacy_and_rejects_invalid_rectangles() {
        let mut project = serde_json::json!({"version":6,"id":"case","case":{},"modules":[]});
        assert!(validate_project(&project, "case").is_ok());
        project["investigation"] = serde_json::json!({"evidence":[{
            "paragraphId":"p","sourceId":"s","assetId":"file","sha256":"a".repeat(64),
            "page":37,"crop":[1200,1500,6500,6500],"mark":[1900,2000,1600,1700]
        }]});
        assert!(validate_project(&project, "case").is_ok());
        project["investigation"]["evidence"][0]["crop"][0] = serde_json::json!(9000);
        assert!(validate_project(&project, "case").is_err());
        project["investigation"]["evidence"][0]["crop"] = serde_json::Value::Null;
        project["investigation"]["evidence"][0]["page"] = serde_json::json!(0);
        assert!(validate_project(&project, "case").is_err());
    }

    #[test]
    fn model_slots_are_fixed_keys() {
        assert_eq!(model_setting_key(None).unwrap(), "localLlmModelPath");
        assert_eq!(
            model_setting_key(Some("default")).unwrap(),
            "localLlmModelPath"
        );
        assert_eq!(
            model_setting_key(Some("documentation")).unwrap(),
            "localLlmDocumentationModelPath"
        );
        assert!(model_setting_key(Some("../other")).is_err());
    }

    #[test]
    fn document_text_reads_text_and_reports_unsupported_formats() {
        let directory = test_directory("document-text");
        fs::create_dir_all(&directory).unwrap();
        let text = directory.join("asset-1.txt");
        fs::write(
            &text,
            "Synthetischer Vermerk\nÜberweisung 1.200 Euro am 12.03.2026",
        )
        .unwrap();
        let value = extract_document_text(&text, "Vermerk.txt").unwrap();
        assert_eq!(value["status"], "ok");
        assert_eq!(value["kind"], "text");
        let joined: String = value["parts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|part| part["text"].as_str().unwrap())
            .collect();
        assert!(joined.contains("12.03.2026"));
        assert_eq!(
            extract_document_text(&text, "Programm.exe").unwrap()["status"],
            "unsupported"
        );
        assert_eq!(
            extract_document_text(&text, "Präsentation.key").unwrap()["reason"],
            "legacy"
        );
        let broken = directory.join("asset-2.docx");
        fs::write(&broken, "kein zip").unwrap();
        assert_eq!(
            extract_document_text(&broken, "Bericht.docx").unwrap()["status"],
            "error"
        );
        let long = directory.join("asset-3.txt");
        fs::write(&long, "a".repeat(MAX_CARD_TEXT_CHARS + 500)).unwrap();
        let value = extract_document_text(&long, "lang.txt").unwrap();
        assert_eq!(value["truncated"], true);
        let kept: usize = value["parts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|part| part["text"].as_str().unwrap().chars().count())
            .sum();
        assert!(kept <= MAX_CARD_TEXT_CHARS);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn document_text_preserves_spreadsheet_columns() {
        let example = Path::new(env!("CARGO_MANIFEST_DIR")).join("../scripts/e2e/fixtures/qa.xlsx");
        let value = extract_document_text(&example, "Zahlungsabgleich.xlsx").unwrap();
        assert_eq!(value["kind"], "spreadsheet");
        let text = value["parts"][0]["text"].as_str().unwrap();
        assert!(text.contains("01.03.2026\t1250\tQA Test\t4711"));

        let directory = test_directory("sparse-spreadsheet");
        let path = directory.join("sparse.xlsx");
        let mut archive = zip::ZipWriter::new(fs::File::create(&path).unwrap());
        for (name, xml) in [
            (
                "xl/workbook.xml",
                r#"<workbook><sheets><sheet name="Tabelle" id="rId1"/></sheets></workbook>"#,
            ),
            (
                "xl/_rels/workbook.xml.rels",
                r#"<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>"#,
            ),
            (
                "xl/worksheets/sheet1.xml",
                r#"<worksheet><sheetData><row r="1"><c r="B1"><v>42</v></c></row></sheetData></worksheet>"#,
            ),
        ] {
            archive
                .start_file(name, zip::write::SimpleFileOptions::default())
                .unwrap();
            archive.write_all(xml.as_bytes()).unwrap();
        }
        archive.finish().unwrap();
        let value = extract_document_text(&path, "sparse.xlsx").unwrap();
        assert_eq!(value["parts"][0]["text"], "\t42");
        fs::remove_dir_all(directory).unwrap();
    }
    use std::time::{SystemTime, UNIX_EPOCH};
    static MODEL_TEST_LOCK: Mutex<()> = Mutex::new(());

    fn test_directory(label: &str) -> PathBuf {
        let path = fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!(
                "osint-{label}-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
        fs::create_dir(&path).unwrap();
        path
    }

    #[test]
    fn settings_base_does_not_recreate_case_tree_during_restore() {
        let directory = test_directory("settings-base");
        let base = ensure_storage_base(&directory).unwrap();
        fs::create_dir(base.join("Vorgaenge")).unwrap();
        fs::write(base.join("Vorgaenge/original"), b"original").unwrap();
        fs::rename(base.join("Vorgaenge"), base.join("previous")).unwrap();
        for _ in 0..3 {
            assert_eq!(ensure_storage_base(&directory).unwrap(), base);
            assert!(!base.join("Vorgaenge").exists());
        }
        assert_eq!(
            fs::read(base.join("previous/original")).unwrap(),
            b"original"
        );
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn imports_publish_together_and_never_replace_conflicts() {
        let root = test_directory("import");
        assert!(import_batch(&root, vec![]).is_err());
        let project = |id: &str| serde_json::json!({"id":id,"case":{},"modules":[]});
        let successful = import_batch(&root, vec![project("one"), project("two")]).unwrap();
        assert_eq!(successful.len(), 2);
        assert!(import_is_committed(&root, &root.join("one")).unwrap());
        assert!(import_is_committed(&root, &root.join("two")).unwrap());
        let original = fs::read(root.join("one/project.json")).unwrap();
        assert!(import_batch(&root, vec![project("three"), project("one")]).is_err());
        assert!(!root.join("three").exists());
        assert_eq!(fs::read(root.join("one/project.json")).unwrap(), original);
        let broken = serde_json::json!({"id":"bad","case":{},"modules":[{"id":"m1","type":"person","values":{},"images":[{"id":"asset","dataUrl":"data:image/png;base64,INVALID!"}]}]});
        assert!(import_batch(&root, vec![project("four"), broken]).is_err());
        assert!(!root.join("four").exists());
        assert!(!root.join("bad").exists());
        assert!(
            validate_project(&serde_json::json!({"id":"x", "case":[], "modules":[]}), "x").is_err()
        );
        assert!(validate_project(&serde_json::json!({"id":"legacy", "version":2, "case":{}, "modules":[{"id":"m", "type":"person", "values":{}}], "canvas":{"positions":null}}), "legacy").is_ok());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn managed_paths_reject_links_and_windows_special_names() {
        for value in [
            "C:/secret",
            "Screenshots/a:stream",
            "Screenshots/CON.png",
            "Belege/LPT1",
            "Belege/a.",
            "Belege/a ",
            "Belege\\x",
            "./x",
            "a//b",
            "Belege/COM¹.txt",
            "Belege/question?.png",
            "Belege/pipe|name",
            "Belege/line\nfeed",
        ] {
            assert!(safe_relative_path(value).is_err(), "{value}");
        }
        assert_eq!(safe_component("CON.pdf", "file"), "_CON.pdf");
        let root = test_directory("links");
        let outside = root.join("outside");
        let link = root.join("link");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("secret"), b"synthetic").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, &link).unwrap();
        #[cfg(windows)]
        assert!(Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(&outside)
            .output()
            .unwrap()
            .status
            .success());
        assert!(read_asset(&root, "link/secret", "text/plain").is_err());
        assert!(write_json_atomic(&link.join("project.json"), "{}").is_err());
        #[cfg(unix)]
        fs::remove_file(&link).unwrap();
        #[cfg(windows)]
        fs::remove_dir(&link).unwrap();
        assert_eq!(fs::read(outside.join("secret")).unwrap(), b"synthetic");
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn import_rejects_normalized_asset_collisions_hash_changes_and_future_versions() {
        let root = test_directory("strict-import");
        let original = serde_json::json!({"id":"qa","version":6,"case":{},"modules":[{"id":"m","type":"person","values":{},"images":[
            {"id":"a/b","name":"same.png","dataUrl":"data:image/png;base64,AQID"},
            {"id":"a?b","name":"same.png","dataUrl":"data:image/png;base64,BAUG"}
        ]}]});
        for mode in 0..4 {
            let mut project = original.clone();
            match mode {
                0 => {}
                1 => {
                    project["modules"][0]["images"][0]["id"] = serde_json::json!("A");
                    project["modules"][0]["images"][1]["id"] = serde_json::json!("a");
                }
                2 => {
                    project["modules"][0]["images"][1]["id"] = serde_json::json!("other");
                    project["modules"][0]["images"][0]["sha256"] =
                        serde_json::json!("0".repeat(64));
                }
                _ => project["version"] = serde_json::json!(7),
            }
            assert!(import_batch(&root, vec![project]).is_err());
            assert!(!root.join("qa").exists());
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn moving_to_trash_invalidates_old_webview_cache_generation() {
        let base = test_directory("delete-generation");
        let directory = base.join("Vorgaenge/qa");
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("project.json"),
            r#"{"id":"qa","version":6,"case":{},"modules":[]}"#,
        )
        .unwrap();
        let before = backup::generation(&base).unwrap();
        case_trash::move_case(&base.join("Vorgaenge"), "qa", None, None).unwrap();
        let after = backup::generation(&base).unwrap();
        assert_ne!(before, after);
        assert!(!directory.exists());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn failed_import_quarantine_retains_only_its_unpublished_directories() {
        let root = test_directory("import-quarantine");
        let commits = root.join(".imports");
        fs::create_dir(&commits).unwrap();
        for name in ["current-a", "current-b", "unrelated"] {
            fs::create_dir(root.join(name)).unwrap();
            fs::write(root.join(name).join("project.json"), b"synthetic original").unwrap();
        }
        quarantine_failed_import(
            &commits,
            "import-qa",
            &[root.join("current-a"), root.join("current-b")],
        );
        assert!(root.join("unrelated/project.json").is_file());
        for name in ["current-a", "current-b"] {
            assert!(!root.join(name).exists());
            assert_eq!(
                fs::read(
                    commits
                        .join("import-qa.failed")
                        .join(name)
                        .join("project.json")
                )
                .unwrap(),
                b"synthetic original"
            );
        }
        fs::write(commits.join("import-published.json"), b"[]").unwrap();
        quarantine_failed_import(&commits, "import-published", &[root.join("unrelated")]);
        assert!(root.join("unrelated/project.json").is_file());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn binary_atomic_replacement_preserves_existing_file_on_invalid_input() {
        let root = test_directory("atomic-evidence");
        let path = write_asset(
            &root,
            "Screenshots",
            "a",
            "image.png",
            "data:image/png;base64,AQID",
        )
        .unwrap();
        assert!(write_asset(
            &root,
            "Screenshots",
            "a",
            "image.png",
            "data:image/png;base64,INVALID!"
        )
        .is_err());
        assert_eq!(fs::read(root.join(&path)).unwrap(), [1, 2, 3]);
        write_asset(
            &root,
            "Screenshots",
            "a",
            "image.png",
            "data:image/png;base64,BAUG",
        )
        .unwrap();
        assert_eq!(fs::read(root.join(&path)).unwrap(), [4, 5, 6]);
        assert_eq!(fs::read_dir(root.join("Screenshots")).unwrap().count(), 1);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn model_environment_is_offline_and_ignores_inherited_model_network_settings() {
        let mut command = Command::new("synthetic-not-executed");
        command.env("PATH", "synthetic-path");
        let blocked = [
            "LLAMA_ARG_RPC",
            "LLAMA_ARG_MODEL_URL",
            "LLAMA_LOG_FILE",
            "GGML_RPC_SERVER_HOST",
            "HF_TOKEN",
            "HUGGING_FACE_HUB_TOKEN",
            "DYLD_INSERT_LIBRARIES",
            "LD_PRELOAD",
        ];
        configure_local_model_environment(
            &mut command,
            blocked
                .iter()
                .chain(["PATH"].iter())
                .map(std::ffi::OsString::from),
        );
        assert!(command.get_args().any(|arg| arg == "--offline"));
        for key in blocked {
            assert!(command
                .get_envs()
                .any(|(name, value)| name == key && value.is_none()));
        }
        assert!(command
            .get_envs()
            .any(|(name, value)| name == "PATH"
                && value == Some(std::ffi::OsStr::new("synthetic-path"))));
    }

    #[test]
    fn exclusive_storage_lock_releases_on_close() {
        let root = test_directory("lock");
        let path = root.join("instance.lock");
        let first = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(&path)
            .unwrap();
        first.try_lock().unwrap();
        let second = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(&path)
            .unwrap();
        assert!(second.try_lock().is_err());
        drop(first);
        second.try_lock().unwrap();
        drop(second);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn model_cancellation_reaps_running_child() {
        let _guard = MODEL_TEST_LOCK.lock().unwrap();
        MODEL_CANCEL.store(false, Ordering::SeqCst);
        let mut command = Command::new(std::env::current_exe().unwrap());
        command
            .args([
                "--exact",
                "tests::model_process_fixture",
                "--ignored",
                "--nocapture",
            ])
            .env("OSINT_TEST_PROCESS_MODE", "timeout")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let cancel = thread::spawn(|| {
            thread::sleep(Duration::from_millis(100));
            local_llm_cancel();
        });
        let started = Instant::now();
        let result = run_model_process(&mut command, Duration::from_secs(10), None);
        cancel.join().unwrap();
        MODEL_CANCEL.store(false, Ordering::SeqCst);
        assert!(result.unwrap_err().contains("abgebrochen"));
        assert!(started.elapsed() < Duration::from_secs(4));
    }

    #[test]
    fn atomic_json_replacement_preserves_valid_data_on_invalid_input() {
        let directory = fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!(
                "osint-atomic-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join("project.json");
        write_json_atomic(&path, "{\"revision\":1}").unwrap();
        assert!(write_json_atomic(&path, "{broken").is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"revision\":1}");
        write_json_atomic(&path, "{\"revision\":2}").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"revision\":2}");
        assert!(!path.with_extension("json.tmp").exists());
        // Deterministic write failure without changing host disk permissions or quota.
        fs::create_dir(path.with_extension("json.tmp")).unwrap();
        assert!(write_json_atomic(&path, "{\"revision\":3}").is_err());
        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"revision\":2}");
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    #[ignore = "Subprocess fixture invoked by the process lifecycle test"]
    fn model_process_fixture() {
        match std::env::var("OSINT_TEST_PROCESS_MODE").as_deref() {
            Ok("timeout") => thread::sleep(Duration::from_secs(5)),
            Ok("failure") => {
                std::io::stderr()
                    .write_all(b"synthetic allocation failure PRIVATE_PROMPT")
                    .unwrap();
                std::process::exit(23);
            }
            Ok("overflow") => std::io::stdout()
                .write_all(&vec![b'x'; MODEL_OUTPUT_LIMIT + 1])
                .unwrap(),
            _ => {
                let bytes = vec![b'x'; 256 * 1024];
                std::io::stdout().write_all(&bytes).unwrap();
                std::io::stderr().write_all(&bytes).unwrap();
            }
        }
    }

    #[test]
    fn model_process_drains_both_pipes_and_reaps_timeout() {
        let _guard = MODEL_TEST_LOCK.lock().unwrap();
        for mode in ["output", "timeout", "failure", "overflow", "output"] {
            let mut command = Command::new(std::env::current_exe().unwrap());
            command
                .args([
                    "--exact",
                    "tests::model_process_fixture",
                    "--ignored",
                    "--nocapture",
                ])
                .env("OSINT_TEST_PROCESS_MODE", mode)
                .stdin(Stdio::null())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            let started = Instant::now();
            let result = run_model_process(
                &mut command,
                Duration::from_millis(if mode == "timeout" { 100 } else { 5000 }),
                None,
            );
            if mode == "output" {
                assert!(result.unwrap().len() >= 256 * 1024);
            } else if mode == "timeout" {
                assert!(result.is_err());
                assert!(started.elapsed() < Duration::from_secs(4));
            } else {
                let message = result.unwrap_err();
                assert!(!message.contains("PRIVATE_PROMPT"));
                assert!(!message.contains("allocation failure"));
            }
        }
    }

    #[test]
    fn missing_model_executable_is_a_readable_error() {
        let mut command = Command::new(
            std::env::temp_dir()
                .join("osint-nonexistent-runtime-test")
                .join("missing"),
        );
        assert_eq!(
            run_model_process(&mut command, Duration::from_secs(1), None).unwrap_err(),
            "Die lokale Runtime konnte nicht gestartet werden."
        );
    }

    #[test]
    #[ignore = "Subprocess fixture for interrupted atomic replacement"]
    fn atomic_process_fixture() {
        let directory = PathBuf::from(std::env::var("OSINT_TEST_ATOMIC_DIR").unwrap());
        println!("READY");
        std::io::stdout().flush().unwrap();
        let payload = "x".repeat(256 * 1024);
        for revision in 0..10000 {
            let json = serde_json::json!({ "revision": revision, "payload": payload }).to_string();
            write_json_atomic(&directory.join("project.json"), &json).unwrap();
        }
    }

    #[test]
    fn forced_process_exit_keeps_a_complete_json_revision() {
        use std::io::{BufRead, BufReader};
        let directory = fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!(
                "osint-kill-test-{}-{}",
                std::process::id(),
                SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
        fs::create_dir_all(&directory).unwrap();
        write_json_atomic(&directory.join("project.json"), "{\"revision\":-1}").unwrap();
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "tests::atomic_process_fixture",
                "--ignored",
                "--nocapture",
            ])
            .env("OSINT_TEST_ATOMIC_DIR", &directory)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();
        let mut reader = BufReader::new(child.stdout.take().unwrap());
        let mut line = String::new();
        loop {
            assert!(reader.read_line(&mut line).unwrap() > 0);
            if line.contains("READY") {
                break;
            }
            line.clear();
        }
        thread::sleep(Duration::from_millis(50));
        child.kill().unwrap();
        child.wait().unwrap();
        let saved: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(directory.join("project.json")).unwrap())
                .unwrap();
        assert!(saved["revision"].is_i64());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn model_pipe_memory_is_bounded() {
        let (output, exceeded) =
            drain_model_pipe(std::io::Cursor::new(vec![b'x'; MODEL_OUTPUT_LIMIT + 1])).unwrap();
        assert_eq!(output.len(), MODEL_OUTPUT_LIMIT);
        assert!(exceeded);
    }

    #[test]
    fn case_ids_and_file_names_are_safe_components() {
        assert_eq!(
            safe_component("Fall 01/../../Beleg", "vorgang"),
            "Fall_01_.._.._Beleg"
        );
        assert_eq!(safe_component("", "vorgang"), "vorgang");
    }

    #[test]
    fn stored_asset_paths_must_remain_relative() {
        assert!(safe_relative_path("Screenshots/a.png").is_ok());
        assert!(safe_relative_path("../project.json").is_err());
        assert!(safe_relative_path("/tmp/project.json").is_err());
    }

    #[test]
    fn desktop_assets_are_written_and_restored_without_json_embedding() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory = fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("osint-asset-test-{}-{unique}", std::process::id()));
        fs::create_dir_all(&directory).unwrap();
        let relative = write_asset(
            &directory,
            "Screenshots",
            "bild-1",
            "profil.png",
            "data:image/png;base64,AQIDBA==",
        )
        .unwrap();
        assert_eq!(relative, "Screenshots/bild-1_profil.png");
        assert_eq!(
            fs::read(directory.join(&relative)).unwrap(),
            vec![1, 2, 3, 4]
        );
        assert_eq!(
            read_asset(&directory, &relative, "image/png").unwrap(),
            "data:image/png;base64,AQIDBA=="
        );
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn desktop_docx_exports_are_written_to_the_case_export_folder() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory = fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("osint-export-test-{}-{unique}", std::process::id()));
        fs::create_dir_all(&directory).unwrap();
        let destination = write_export(&directory, "Bericht 01.docx", "UEsDBA==").unwrap();
        assert_eq!(destination.file_name().unwrap(), "Bericht_01.docx");
        assert_eq!(fs::read(destination).unwrap(), b"PK\x03\x04");
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn selected_export_path_is_written_exactly() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory = fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("osint-selected-export-{unique}"));
        fs::create_dir_all(&directory).unwrap();
        let destination = directory.join("Bericht.pdf");
        let managed = directory.join("TraceLine");
        write_selected_export(&managed, &destination, "JVBERg==").unwrap();
        assert!(!managed.exists());
        fs::create_dir(&managed).unwrap();
        assert!(write_selected_export(&managed, &destination, "ungültig").is_err());
        assert_eq!(fs::read(&destination).unwrap(), b"%PDF");
        let project = managed.join("project.json");
        fs::write(&project, "{}").unwrap();
        assert!(write_selected_export(&managed, &project, "JVBERg==").is_err());
        assert_eq!(fs::read_to_string(&project).unwrap(), "{}");
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn gguf_validation_checks_extension_and_magic_header() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory = fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("osint-gguf-test-{unique}"));
        fs::create_dir_all(&directory).unwrap();
        let valid = directory.join("model.gguf");
        let invalid = directory.join("invalid.gguf");
        fs::write(&valid, b"GGUFsynthetic").unwrap();
        fs::write(&invalid, b"NOPEsynthetic").unwrap();
        assert!(validate_gguf(&valid).is_ok());
        assert!(validate_gguf(&invalid).is_err());
        assert!(validate_gguf(&directory.join("model.bin")).is_err());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn model_change_and_parallel_jobs_share_exclusive_guard() {
        let _tests = MODEL_TEST_LOCK.lock().unwrap();
        let generation = model_run_guard().unwrap();
        assert!(model_run_guard().is_err());
        drop(generation);
        assert!(model_run_guard().is_ok());
    }

    #[test]
    fn cancellation_before_queued_generation_starts_is_not_erased() {
        let _tests = MODEL_TEST_LOCK.lock().unwrap();
        let queued_epoch = MODEL_CANCEL_EPOCH.load(Ordering::SeqCst);
        local_llm_cancel();
        assert!(begin_model_generation(queued_epoch)
            .unwrap_err()
            .contains("abgebrochen"));
        let next = begin_model_generation(MODEL_CANCEL_EPOCH.load(Ordering::SeqCst)).unwrap();
        assert!(!MODEL_CANCEL.load(Ordering::SeqCst));
        drop(next);
    }

    #[test]
    fn timeout_also_reaps_worker_that_does_not_read_stdin() {
        let _tests = MODEL_TEST_LOCK.lock().unwrap();
        MODEL_CANCEL.store(false, Ordering::SeqCst);
        let mut command = Command::new(std::env::current_exe().unwrap());
        command
            .args([
                "--exact",
                "tests::model_process_fixture",
                "--ignored",
                "--nocapture",
            ])
            .env("OSINT_TEST_PROCESS_MODE", "timeout")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let start = Instant::now();
        let result = run_model_process(
            &mut command,
            Duration::from_millis(100),
            Some(vec![b'x'; llm_protocol::INPUT_LIMIT]),
        );
        assert!(result.unwrap_err().contains("Zeitüberschreitung"));
        assert!(start.elapsed() < Duration::from_secs(4));
    }

    #[test]
    #[ignore = "Explicit synthetic native probe; requires OSINT_TEST_MODEL and OSINT_TEST_WORKER, no app data"]
    fn real_worker_uses_production_rust_transport() {
        let _tests = MODEL_TEST_LOCK.lock().unwrap();
        let model = PathBuf::from(
            std::env::var_os("OSINT_TEST_MODEL").expect("explicit model path required"),
        );
        let worker = PathBuf::from(
            std::env::var_os("OSINT_TEST_WORKER").expect("explicit worker path required"),
        );
        validate_gguf(&model).unwrap();
        let _job = begin_model_generation(MODEL_CANCEL_EPOCH.load(Ordering::SeqCst)).unwrap();
        let input = llm_protocol::encode_request(&serde_json::json!({
            "protocol":1, "requestId":"rust-native-synthetic", "modelPath":model,
            "system":"Repeat only the requested synthetic output. No reasoning or extra text.",
            "user":"Reply exactly: <berichtstext>Das synthetische Profil wurde dokumentiert.</berichtstext>",
            "maxTokens":128, "seed":42, "topK":20,
        })).unwrap();
        let mut command = model_worker_command(&worker).unwrap();
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            ["--stdio-v1", "--offline"]
        );
        let bytes = run_model_process(&mut command, Duration::from_secs(240), Some(input)).unwrap();
        let result = llm_protocol::decode_response(&bytes, "rust-native-synthetic").unwrap();
        assert!(result.contains("synthetische Profil"));
        assert!(!result.contains("<berichtstext>"));
    }

    #[test]
    fn companion_report_reuses_main_window_browser_args() {
        let config: tauri::Config = serde_json::from_str(include_str!("../tauri.conf.json"))
            .expect("tauri.conf.json should parse");
        let args = main_window_browser_args(&config)
            .expect("main window must define non-empty additionalBrowserArgs");
        assert!(args.contains("--disable-features="));
        assert!(args.contains("--disable-background-networking"));
    }
}
