// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! One request / response per private stdio worker. Never parse mixed CLI logs.
use serde::Deserialize;

pub const MAGIC: &[u8; 8] = b"OSLLM001";
pub const INPUT_LIMIT: usize = 512 * 1024;
pub const OUTPUT_LIMIT: usize = 2 * 1024 * 1024;

pub fn encode_request(value: &serde_json::Value) -> Result<Vec<u8>, String> {
    let body = serde_json::to_vec(value).map_err(|_| "Modellauftrag nicht serialisierbar")?;
    if body.is_empty() || body.len() > INPUT_LIMIT {
        return Err("Der strukturierte Modellinput ist zu groß.".into());
    }
    let mut frame = Vec::with_capacity(body.len() + 12);
    frame.extend_from_slice(MAGIC);
    frame.extend_from_slice(&(body.len() as u32).to_be_bytes());
    frame.extend_from_slice(&body);
    Ok(frame)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Response {
    protocol: u32,
    request_id: String,
    status: String,
    finish_reason: String,
    content: String,
}

pub fn decode_response(bytes: &[u8], request_id: &str) -> Result<String, String> {
    let invalid =
        || "Die lokale Runtime hat eine ungültige Protokollantwort geliefert.".to_string();
    if bytes.len() < 12 || &bytes[..8] != MAGIC {
        return Err(invalid());
    }
    let count = u32::from_be_bytes(bytes[8..12].try_into().map_err(|_| invalid())?) as usize;
    // Exactly one complete frame, no prefix/suffix logs, echo, or second response.
    if count == 0 || count > OUTPUT_LIMIT - 12 || bytes.len() != count + 12 {
        return Err(invalid());
    }
    let response: Response = serde_json::from_slice(&bytes[12..]).map_err(|_| invalid())?;
    if response.protocol != 1 || response.request_id != request_id {
        return Err(invalid());
    }
    if response.status != "ok" {
        return Err("Das lokale Sprachmodell konnte keinen Text erzeugen.".into());
    }
    if response.finish_reason != "eos" {
        return Err("MODEL_OUTPUT_INCOMPLETE: Die Modellantwort wurde nicht regulär beendet. Vorhandene Texte bleiben erhalten.".into());
    }
    extract_report_text(&response.content)
}

fn extract_report_text(content: &str) -> Result<String, String> {
    // This is a content-format check only. The protocol has already proved that
    // content comes from generated tokens, not stdin, process logs or a template.
    let text = content.trim();
    if !text.contains('\0') {
        for (open, close) in [
            ("<berichtstext>", "</berichtstext>"),
            ("<bericht>", "</bericht>"),
        ] {
            if let Some(body) = text
                .strip_prefix(open)
                .and_then(|tail| tail.strip_suffix(close))
            {
                let body = body.trim();
                if !body.is_empty()
                    && ![
                        "<berichtstext>",
                        "</berichtstext>",
                        "<bericht>",
                        "</bericht>",
                    ]
                    .iter()
                    .any(|tag| body.contains(tag))
                {
                    return Ok(body.to_string());
                }
            }
        }
    }
    Err("MODEL_OUTPUT_INCOMPLETE: Das lokale Sprachmodell hat keinen vollständig abgegrenzten Berichtstext ausgegeben. Bitte wiederhole den Versuch oder verwende den regelbasierten Generator.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn frame(content: &str) -> Vec<u8> {
        encode_request(&serde_json::json!({"protocol":1,"requestId":"synthetic-id","status":"ok","finishReason":"eos","content":content})).unwrap()
    }
    #[test]
    fn only_completed_matching_response_is_accepted() {
        let valid = frame("<berichtstext>Unveränderte Tatsache.</berichtstext>");
        assert_eq!(
            decode_response(&valid, "synthetic-id").unwrap(),
            "Unveränderte Tatsache."
        );
        assert!(decode_response(&valid, "another-id").is_err());
        for end in 0..valid.len() {
            assert!(decode_response(&valid[..end], "synthetic-id").is_err());
        }
        for extra in [b"LOG".as_slice(), valid.as_slice()] {
            let mut mixed = valid.clone();
            mixed.extend_from_slice(extra);
            assert!(decode_response(&mixed, "synthetic-id").is_err());
            let mut prefix = extra.to_vec();
            prefix.extend_from_slice(&valid);
            assert!(decode_response(&prefix, "synthetic-id").is_err());
        }
        for content in [
            "",
            " ",
            "Unmarkierte Modellantwort.",
            "<berichtstext>abgebrochen",
            "LOG<berichtstext>x</berichtstext>",
            "<berichtstext>x</berichtstext>LOG",
            "<berichtstext><bericht>x</bericht></berichtstext>",
        ] {
            assert!(decode_response(&frame(content), "synthetic-id").is_err());
        }
        for (status, finish) in [("error", "error"), ("ok", "limit"), ("ok", "unknown")] {
            let bytes = encode_request(&serde_json::json!({"protocol":1,"requestId":"synthetic-id","status":status,"finishReason":finish,"content":"<berichtstext>x</berichtstext>"})).unwrap();
            assert!(decode_response(&bytes, "synthetic-id").is_err());
        }
    }
    #[test]
    fn exact_audit_echo_and_runtime_logs_never_become_output() {
        let echo = "<berichtstext>SYNTHETIC_ECHO_NOT_MODEL_OUTPUT</berichtstext>";
        let request = encode_request(&serde_json::json!({"protocol":1,"requestId":"synthetic-id","modelPath":"synthetic.gguf","system":"SYNTHETIC","user":echo,"maxTokens":32,"seed":42,"topK":40})).unwrap();
        assert!(decode_response(&request, "synthetic-id").is_err());
        let response = frame("Unmarkierte Modellantwort.");
        assert!(decode_response(&response, "synthetic-id").is_err());
        let mut echoed = request;
        echoed.extend_from_slice(&response);
        assert!(decode_response(&echoed, "synthetic-id").is_err());
        let raw = format!("> DATEN: {echo}\nUnmarkierte Modellantwort.\nExiting...");
        assert!(decode_response(raw.as_bytes(), "synthetic-id").is_err());
    }
    #[test]
    fn strict_utf8_schema_and_size_bounds() {
        assert!(encode_request(&serde_json::json!({"user":"x".repeat(INPUT_LIMIT)})).is_err());
        let mut bytes = frame("<berichtstext>ü</berichtstext>");
        let position = bytes.iter().position(|byte| *byte == 0xc3).unwrap();
        bytes[position] = 0xff;
        assert!(decode_response(&bytes, "synthetic-id").is_err());
        let mut bytes = frame("<bericht>x</bericht>");
        bytes[8..12].copy_from_slice(&u32::MAX.to_be_bytes());
        assert!(decode_response(&bytes, "synthetic-id").is_err());
        let extra = encode_request(&serde_json::json!({"protocol":1,"requestId":"synthetic-id","status":"ok","finishReason":"eos","content":"<bericht>x</bericht>","logs":"should not be here"})).unwrap();
        assert!(decode_response(&extra, "synthetic-id").is_err());
    }
}
