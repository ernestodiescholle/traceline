// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Mail formats beyond a single `.eml`: Outlook messages (`.msg`, `.oft`),
//! mailbox archives (`.mbox`) and Apple Mail files (`.emlx`).
//!
//! Every message becomes the same readable text as an `.eml`: a header block
//! (`Betreff`, `Von`, `An`, `Kopie`, `Datum`), the body, and the names of the
//! attachments. Attachment contents are not read.

use crate::{ExtractError, Part, sections, text};
use std::{
    fs::File,
    io::{BufRead, BufReader, Read},
    path::Path,
};

/// Largest property stream or single mailbox message that is read.
const MAX_MESSAGE_BYTES: u64 = 32 * 1024 * 1024;
/// Embedded messages are followed this deep.
const MAX_EMBEDDED_DEPTH: usize = 3;
/// Most messages taken from one mailbox archive.
const MAX_MAILBOX_MESSAGES: usize = 200_000;
/// Most attachments or recipients listed for one message.
const MAX_LISTED: usize = 500;

type Compound = cfb::CompoundFile<File>;

fn read_stream(compound: &mut Compound, path: &str) -> Option<Vec<u8>> {
    let stream = compound.open_stream(path).ok()?;
    let mut bytes = Vec::new();
    stream
        .take(MAX_MESSAGE_BYTES)
        .read_to_end(&mut bytes)
        .ok()?;
    Some(bytes)
}

fn utf16(bytes: &[u8]) -> String {
    let units = bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| u16::from_le_bytes(*pair))
        .collect::<Vec<_>>();
    String::from_utf16_lossy(&units)
        .trim_end_matches('\0')
        .to_owned()
}

/// A text property of a message or sub-object: Unicode first, then the 8-bit
/// form, which Outlook writes in the Windows code page.
fn text_property(compound: &mut Compound, base: &str, id: &str) -> Option<String> {
    let value = if let Some(bytes) = read_stream(compound, &format!("{base}/__substg1.0_{id}001F"))
    {
        utf16(&bytes)
    } else {
        let bytes = read_stream(compound, &format!("{base}/__substg1.0_{id}001E"))?;
        text::decode(&bytes).trim_end_matches('\0').to_owned()
    };
    let value = value.trim();
    (!value.is_empty()).then(|| value.to_owned())
}

/// Names of the direct children of a storage that start with `prefix`.
fn children(compound: &Compound, base: &str, prefix: &str) -> Vec<String> {
    let storage = if base.is_empty() { "/" } else { base };
    let mut names = compound
        .read_storage(storage)
        .map(|entries| {
            entries
                .filter(|entry| entry.is_storage() && entry.name().starts_with(prefix))
                .map(|entry| entry.name().to_owned())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    names.sort();
    names.truncate(MAX_LISTED);
    names
}

/// Sent or delivery time from the fixed-size property stream, as UTC text.
fn message_time(compound: &mut Compound, base: &str, top_level: bool) -> Option<String> {
    const CLIENT_SUBMIT_TIME: u32 = 0x0039_0040;
    const MESSAGE_DELIVERY_TIME: u32 = 0x0E06_0040;
    // Seconds between 1601-01-01 and 1970-01-01.
    const EPOCH_DIFFERENCE: i64 = 11_644_473_600;
    let bytes = read_stream(compound, &format!("{base}/__properties_version1.0"))?;
    // The top-level message has a 32-byte header, embedded ones 24 bytes.
    let header = if top_level { 32 } else { 24 };
    let mut found = None;
    for entry in bytes.get(header..)?.as_chunks::<16>().0 {
        let tag = u32::from_le_bytes([entry[0], entry[1], entry[2], entry[3]]);
        if tag == CLIENT_SUBMIT_TIME || (tag == MESSAGE_DELIVERY_TIME && found.is_none()) {
            let ticks = u64::from_le_bytes(entry[8..16].try_into().ok()?);
            found = Some(ticks);
            if tag == CLIENT_SUBMIT_TIME {
                break;
            }
        }
    }
    let seconds = i64::try_from(found? / 10_000_000).ok()? - EPOCH_DIFFERENCE;
    let time = time::OffsetDateTime::from_unix_timestamp(seconds).ok()?;
    Some(format!(
        "{:04}-{:02}-{:02} {:02}:{:02} UTC",
        time.year(),
        u8::from(time.month()),
        time.day(),
        time.hour(),
        time.minute()
    ))
}

fn push_header(output: &mut String, label: &str, value: Option<String>) {
    if let Some(value) = value {
        output.push_str(label);
        output.push_str(": ");
        output.push_str(&value.replace(['\r', '\n'], " "));
        output.push('\n');
    }
}

/// Name and address of the sender, without repeating an address that already
/// is the name.
fn sender(compound: &mut Compound, base: &str) -> Option<String> {
    let name =
        text_property(compound, base, "0C1A").or_else(|| text_property(compound, base, "0042"));
    let address = ["5D01", "5D02", "0C1F", "0065"]
        .iter()
        .find_map(|id| text_property(compound, base, id))
        .filter(|address| address.contains('@'));
    match (name, address) {
        (Some(name), Some(address)) if !name.contains(&address) => {
            Some(format!("{name} <{address}>"))
        }
        (Some(name), _) => Some(name),
        (None, address) => address,
    }
}

/// Addresses of the recipient table, for search by address when the display
/// line only shows names.
fn recipient_addresses(compound: &mut Compound, base: &str) -> Vec<String> {
    let mut addresses = Vec::new();
    for recipient in children(compound, base, "__recip_version1.0_") {
        let path = format!("{base}/{recipient}");
        if let Some(address) = ["39FE", "5FE5", "3003"]
            .iter()
            .find_map(|id| text_property(compound, &path, id))
            .filter(|address| address.contains('@'))
            && !addresses.contains(&address)
        {
            addresses.push(address);
        }
    }
    addresses
}

fn outlook_message(compound: &mut Compound, base: &str, depth: usize, output: &mut String) {
    push_header(output, "Betreff", text_property(compound, base, "0037"));
    push_header(output, "Von", sender(compound, base));
    push_header(output, "An", text_property(compound, base, "0E04"));
    push_header(output, "Kopie", text_property(compound, base, "0E03"));
    push_header(output, "Blindkopie", text_property(compound, base, "0E02"));
    let addresses = recipient_addresses(compound, base);
    if !addresses.is_empty() {
        push_header(output, "Empfängeradressen", Some(addresses.join(", ")));
    }
    push_header(output, "Datum", message_time(compound, base, depth == 0));
    output.push('\n');

    let body = text_property(compound, base, "1000").or_else(|| {
        // HTML is stored as bytes or as text, depending on the Outlook version.
        read_stream(compound, &format!("{base}/__substg1.0_10130102"))
            .map(|bytes| text::decode(&bytes))
            .or_else(|| text_property(compound, base, "1013"))
            .map(|html| text::html_to_text(&html))
    });
    if let Some(body) = body {
        output.push_str(body.trim_end());
        output.push('\n');
    }

    for attachment in children(compound, base, "__attach_version1.0_") {
        let path = format!("{base}/{attachment}");
        let name = ["3707", "3704", "3001"]
            .iter()
            .find_map(|id| text_property(compound, &path, id));
        let embedded = format!("{path}/__substg1.0_3701000D");
        if compound.is_storage(&embedded) && depth < MAX_EMBEDDED_DEPTH {
            output.push_str("\nAngehängte Nachricht");
            if let Some(name) = &name {
                output.push_str(": ");
                output.push_str(name);
            }
            output.push('\n');
            outlook_message(compound, &embedded, depth + 1, output);
        } else if let Some(name) = name {
            output.push_str("Anhang: ");
            output.push_str(&name);
            output.push('\n');
        }
    }
}

/// An Outlook message or template (`.msg`, `.oft`).
///
/// # Errors
/// Fails when the file is no compound file or holds no message properties.
pub fn outlook(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let mut compound = cfb::open(path).map_err(|_| ExtractError::Malformed)?;
    if !compound.is_stream("/__properties_version1.0") {
        return Err(ExtractError::Malformed);
    }
    let mut output = String::new();
    outlook_message(&mut compound, "", 0, &mut output);
    Ok(sections::line_parts(&output))
}

/// Subject line of a readable message text, for the part label.
fn subject_of(message: &str) -> Option<&str> {
    message
        .lines()
        .take(8)
        .find_map(|line| line.strip_prefix("Betreff: "))
        .map(str::trim)
        .filter(|subject| !subject.is_empty())
}

fn shorten(text: &str, characters: usize) -> String {
    if text.chars().count() <= characters {
        return text.to_owned();
    }
    let mut cut = text.chars().take(characters).collect::<String>();
    cut.push('…');
    cut
}

fn push_mailbox_message(raw: &[u8], number: usize, parts: &mut Vec<Part>) {
    if raw.iter().all(u8::is_ascii_whitespace) {
        return;
    }
    let message = text::email_to_text(raw);
    let title = subject_of(&message).map_or_else(
        || format!("Nachricht {number}"),
        |subject| format!("Nachricht {number}: {}", shorten(subject, 80)),
    );
    let sections = sections::line_parts(&message);
    let many = sections.len() > 1;
    for (index, mut part) in sections.into_iter().enumerate() {
        part.label = if many {
            format!("{title} (Teil {})", index + 1)
        } else {
            title.clone()
        };
        parts.push(part);
    }
}

/// A mailbox archive (`.mbox`): messages separated by lines starting with
/// `From `. Each message becomes its own part, labeled with its subject.
///
/// # Errors
/// Fails when the file cannot be read.
pub fn mailbox(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let mut reader = BufReader::with_capacity(256 * 1024, File::open(path)?);
    let mut parts = Vec::new();
    let mut message = Vec::new();
    let mut line = Vec::new();
    let mut number = 0_usize;
    let mut oversized = false;
    loop {
        line.clear();
        let read = reader
            .by_ref()
            .take(MAX_MESSAGE_BYTES)
            .read_until(b'\n', &mut line)?;
        let boundary = read == 0 || line.starts_with(b"From ");
        if boundary && (!message.is_empty() || oversized) {
            number += 1;
            push_mailbox_message(&message, number, &mut parts);
            message.clear();
            oversized = false;
        }
        if read == 0 || number >= MAX_MAILBOX_MESSAGES {
            break;
        }
        if boundary {
            continue;
        }
        if message.len() as u64 + line.len() as u64 > MAX_MESSAGE_BYTES {
            // Keep the readable beginning of an oversized message.
            oversized = true;
            continue;
        }
        // mboxrd escapes body lines that start with "From " as ">From ".
        let quoted = line.iter().take_while(|byte| **byte == b'>').count();
        let unescaped = if quoted > 0 && line[quoted..].starts_with(b"From ") {
            &line[1..]
        } else {
            &line[..]
        };
        message.extend_from_slice(unescaped);
    }
    Ok(parts)
}

/// An Apple Mail message (`.emlx`): a byte count on the first line, then the
/// message, then a property list that is not part of the mail.
///
/// # Errors
/// Fails when the file cannot be read or exceeds the size limit.
pub fn apple_mail(path: &Path) -> Result<Vec<Part>, ExtractError> {
    let file = File::open(path)?;
    if file.metadata()?.len() > MAX_MESSAGE_BYTES {
        return Err(ExtractError::TooLarge);
    }
    let mut bytes = Vec::new();
    BufReader::new(file).read_to_end(&mut bytes)?;
    let newline = bytes
        .iter()
        .position(|byte| *byte == b'\n')
        .ok_or(ExtractError::Malformed)?;
    let length = std::str::from_utf8(&bytes[..newline])
        .ok()
        .and_then(|count| count.trim().parse::<usize>().ok());
    let body = &bytes[newline + 1..];
    let message = match length {
        Some(length) if length <= body.len() => &body[..length],
        // Without a valid count the whole rest is read as the message.
        _ => body,
    };
    Ok(sections::line_parts(&text::email_to_text(message)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn wide(text: &str) -> Vec<u8> {
        text.encode_utf16().flat_map(u16::to_le_bytes).collect()
    }

    fn stream(compound: &mut Compound, path: &str, bytes: &[u8]) {
        compound
            .create_stream(path)
            .unwrap()
            .write_all(bytes)
            .unwrap();
    }

    /// A synthetic Outlook message with the streams Outlook writes.
    pub(crate) fn write_outlook_message(path: &Path) {
        let mut compound = cfb::create(path).unwrap();
        // 32-byte header, then PR_CLIENT_SUBMIT_TIME = 2026-11-03 10:00:00 UTC.
        let mut properties = vec![0_u8; 32];
        properties.extend_from_slice(&0x0039_0040_u32.to_le_bytes());
        properties.extend_from_slice(&6_u32.to_le_bytes());
        let ticks = (1_793_700_000_u64 + 11_644_473_600) * 10_000_000;
        properties.extend_from_slice(&ticks.to_le_bytes());
        stream(&mut compound, "/__properties_version1.0", &properties);
        stream(
            &mut compound,
            "/__substg1.0_0037001F",
            &wide("Prüfbericht Brücke Süd"),
        );
        stream(
            &mut compound,
            "/__substg1.0_0C1A001F",
            &wide("Hanna Hausmeister"),
        );
        stream(
            &mut compound,
            "/__substg1.0_5D01001F",
            &wide("hanna@example.invalid"),
        );
        stream(
            &mut compound,
            "/__substg1.0_0E04001F",
            &wide("Team Statik; Rudi Rost"),
        );
        // The body only exists in the 8-bit form, in Windows-1252.
        stream(
            &mut compound,
            "/__substg1.0_1000001E",
            b"Hallo zusammen,\r\ndie Messung am Pfeiler 7 ist auff\xe4llig.\r\nGru\xdf Hanna",
        );
        compound
            .create_storage("/__recip_version1.0_#00000000")
            .unwrap();
        stream(
            &mut compound,
            "/__recip_version1.0_#00000000/__substg1.0_39FE001F",
            &wide("rudi.rost@example.invalid"),
        );
        compound
            .create_storage("/__attach_version1.0_#00000000")
            .unwrap();
        stream(
            &mut compound,
            "/__attach_version1.0_#00000000/__substg1.0_3707001F",
            &wide("Messprotokoll Pfeiler 7.xlsx"),
        );
        // An attached message with an HTML-only body.
        compound
            .create_storage_all("/__attach_version1.0_#00000001/__substg1.0_3701000D")
            .unwrap();
        let embedded = "/__attach_version1.0_#00000001/__substg1.0_3701000D";
        stream(
            &mut compound,
            &format!("{embedded}/__properties_version1.0"),
            &[0; 24],
        );
        stream(
            &mut compound,
            &format!("{embedded}/__substg1.0_0037001F"),
            &wide("WG: Freigabe Gutachten"),
        );
        stream(
            &mut compound,
            &format!("{embedded}/__substg1.0_10130102"),
            b"<html><body><p>Freigabe erteilt f&uuml;r Abschnitt Zeta.</p></body></html>",
        );
        compound.flush().unwrap();
    }

    #[test]
    fn outlook_message_yields_headers_body_recipients_and_attachments() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("Bericht.msg");
        write_outlook_message(&path);
        let text = outlook(&path)
            .unwrap()
            .into_iter()
            .map(|part| part.text)
            .collect::<String>();
        for expected in [
            "Betreff: Prüfbericht Brücke Süd\n",
            "Von: Hanna Hausmeister <hanna@example.invalid>\n",
            "An: Team Statik; Rudi Rost\n",
            "Empfängeradressen: rudi.rost@example.invalid\n",
            "Datum: 2026-11-03 10:00 UTC\n",
            "die Messung am Pfeiler 7 ist auffällig.",
            "Gruß Hanna",
            "Anhang: Messprotokoll Pfeiler 7.xlsx\n",
            "Angehängte Nachricht\nBetreff: WG: Freigabe Gutachten\n",
            "Freigabe erteilt für Abschnitt Zeta.",
        ] {
            assert!(text.contains(expected), "{expected:?} missing in:\n{text}");
        }
    }

    /// Writes the synthetic message into `TRACELINE_SAMPLE_DIR` for manual tests.
    #[test]
    #[ignore = "writes a sample file for manual testing"]
    fn write_sample_outlook_message() {
        let directory = std::env::var("TRACELINE_SAMPLE_DIR").unwrap();
        write_outlook_message(&Path::new(&directory).join("Prüfbericht Brücke.msg"));
    }

    #[test]
    fn a_compound_file_without_message_properties_is_rejected() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("keine.msg");
        let mut compound = cfb::create(&path).unwrap();
        stream(&mut compound, "/WordDocument", b"kein Outlook");
        compound.flush().unwrap();
        assert!(matches!(outlook(&path), Err(ExtractError::Malformed)));
        std::fs::write(&path, b"kein Verbunddokument").unwrap();
        assert!(matches!(outlook(&path), Err(ExtractError::Malformed)));
    }

    #[test]
    fn mailbox_messages_become_parts_labeled_with_their_subject() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("Archiv.mbox");
        std::fs::write(
            &path,
            "From absender@example.invalid Tue Nov  3 10:00:00 2026\n\
             Subject: Erste Nachricht\nFrom: a@example.invalid\n\n\
             Text der ersten Nachricht.\n>From hier beginnt keine neue Nachricht\n\n\
             From zweiter@example.invalid Wed Nov  4 11:00:00 2026\n\
             Subject: =?utf-8?Q?Zweite_=C3=9Cbersicht?=\n\nInhalt Zwei mit Stichwort Zimtstern.\n\n\
             From dritter@example.invalid Thu Nov  5 12:00:00 2026\n\nOhne Betreff.\n",
        )
        .unwrap();
        let parts = mailbox(&path).unwrap();
        assert_eq!(
            parts
                .iter()
                .map(|part| part.label.as_str())
                .collect::<Vec<_>>(),
            [
                "Nachricht 1: Erste Nachricht",
                "Nachricht 2: Zweite Übersicht",
                "Nachricht 3"
            ]
        );
        assert!(
            parts[0]
                .text
                .contains("From hier beginnt keine neue Nachricht")
        );
        assert!(!parts[0].text.contains("Zimtstern"));
        assert!(parts[1].text.contains("Zimtstern"));
    }

    #[test]
    fn apple_mail_reads_only_the_counted_message() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("12345.emlx");
        let message = "Subject: Apfelpost\nFrom: b@example.invalid\n\nInhalt der Nachricht.\n";
        std::fs::write(
            &path,
            format!(
                "{}\n{message}<?xml version=\"1.0\"?><plist><dict><key>flags</key></dict></plist>",
                message.len()
            ),
        )
        .unwrap();
        let text = apple_mail(&path).unwrap().remove(0).text;
        assert!(text.contains("Betreff: Apfelpost"));
        assert!(text.contains("Inhalt der Nachricht."));
        assert!(!text.contains("plist"));
    }
}
