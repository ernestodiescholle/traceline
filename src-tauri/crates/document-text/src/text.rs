// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
//! Plain text, HTML, RTF and e-mail to searchable text.

use encoding_rs::{Encoding, UTF_8, WINDOWS_1252};

/// Decodes text bytes: a byte order mark wins, valid UTF-8 is taken as is, and
/// anything else is read as Windows-1252, the usual legacy encoding of German
/// Windows files.
#[must_use]
pub fn decode(bytes: &[u8]) -> String {
    if let Some((encoding, length)) = Encoding::for_bom(bytes) {
        return encoding
            .decode_without_bom_handling(&bytes[length..])
            .0
            .into_owned();
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        Err(_) => WINDOWS_1252
            .decode_without_bom_handling(bytes)
            .0
            .into_owned(),
    }
}

/// Re-indents JSON text without parsing it into values: key order, number
/// spelling and string contents stay exactly as written. Text that is not JSON
/// is only broken into lines at its brackets and commas, never altered.
#[must_use]
pub fn indent_json(text: &str) -> String {
    const MAX_DEPTH: usize = 64;
    let mut output = String::with_capacity(text.len() + text.len() / 4);
    let mut depth = 0_usize;
    let mut in_string = false;
    let mut escaped = false;
    let newline = |output: &mut String, depth: usize| {
        output.push('\n');
        output.extend(std::iter::repeat_n("  ", depth.min(MAX_DEPTH)));
    };
    let mut characters = text.chars().peekable();
    while let Some(character) = characters.next() {
        if in_string {
            output.push(character);
            if escaped {
                escaped = false;
            } else if character == '\\' {
                escaped = true;
            } else if character == '"' {
                in_string = false;
            }
            continue;
        }
        match character {
            '"' => {
                in_string = true;
                output.push(character);
            }
            '{' | '[' => {
                output.push(character);
                while characters.peek().is_some_and(|next| next.is_whitespace()) {
                    characters.next();
                }
                // Keep empty containers on one line.
                if matches!(characters.peek(), Some('}' | ']')) {
                    output.extend(characters.next());
                } else {
                    depth += 1;
                    newline(&mut output, depth);
                }
            }
            '}' | ']' => {
                depth = depth.saturating_sub(1);
                newline(&mut output, depth);
                output.push(character);
            }
            ',' => {
                output.push(character);
                newline(&mut output, depth);
            }
            ':' => output.push_str(": "),
            character if character.is_whitespace() => {}
            character => output.push(character),
        }
    }
    output
}

fn decode_with_label(bytes: &[u8], charset: Option<&str>) -> String {
    match charset.and_then(|label| Encoding::for_label(label.trim().as_bytes())) {
        Some(encoding) if encoding != UTF_8 => {
            encoding.decode_without_bom_handling(bytes).0.into_owned()
        }
        _ => decode(bytes),
    }
}

/// Resolves one HTML or XML entity name such as `amp`, `#228` or `#xE4`.
fn entity(name: &str) -> Option<char> {
    if let Some(number) = name.strip_prefix('#') {
        let code = if let Some(hex) = number.strip_prefix(['x', 'X']) {
            u32::from_str_radix(hex, 16).ok()?
        } else {
            number.parse().ok()?
        };
        return char::from_u32(code);
    }
    Some(match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => ' ',
        "auml" => 'ä',
        "ouml" => 'ö',
        "uuml" => 'ü',
        "Auml" => 'Ä',
        "Ouml" => 'Ö',
        "Uuml" => 'Ü',
        "szlig" => 'ß',
        "euro" => '€',
        "eacute" => 'é',
        "egrave" => 'è',
        "agrave" => 'à',
        "ccedil" => 'ç',
        "ndash" => '–',
        "mdash" => '—',
        "hellip" => '…',
        "laquo" => '«',
        "raquo" => '»',
        "bdquo" => '„',
        "ldquo" => '“',
        "rdquo" => '”',
        "copy" => '©',
        "reg" => '®',
        _ => return None,
    })
}

/// Visible text of an HTML document. Script and style contents are dropped;
/// block elements end a line.
#[must_use]
pub fn html_to_text(html: &str) -> String {
    let mut output = String::with_capacity(html.len() / 2);
    let mut rest = html;
    while let Some(position) = rest.find(['<', '&']) {
        output.push_str(&rest[..position]);
        rest = &rest[position..];
        if rest.starts_with('&') {
            let end = rest[1..].find(';').filter(|&end| end <= 10);
            if let Some((end, character)) =
                end.and_then(|end| entity(&rest[1..=end]).map(|character| (end, character)))
            {
                output.push(character);
                rest = &rest[end + 2..];
            } else {
                output.push('&');
                rest = &rest[1..];
            }
            continue;
        }
        if rest.starts_with("<!--") {
            rest = rest.find("-->").map_or("", |end| &rest[end + 3..]);
            continue;
        }
        let Some(end) = rest.find('>') else {
            rest = "";
            break;
        };
        let tag = rest[1..end].trim_start_matches('/').to_ascii_lowercase();
        let name = tag
            .split(|character: char| character.is_whitespace() || character == '/')
            .next()
            .unwrap_or("");
        rest = &rest[end + 1..];
        if matches!(name, "script" | "style" | "head" | "noscript") && !rest.is_empty() {
            let closing = format!("</{name}");
            let lower = rest.to_ascii_lowercase();
            rest = lower
                .find(&closing)
                .and_then(|start| rest[start..].find('>').map(|close| start + close + 1))
                .map_or("", |skip| &rest[skip..]);
            continue;
        }
        if matches!(
            name,
            "br" | "p"
                | "div"
                | "li"
                | "tr"
                | "h1"
                | "h2"
                | "h3"
                | "h4"
                | "h5"
                | "h6"
                | "table"
                | "ul"
                | "ol"
                | "section"
                | "article"
                | "blockquote"
                | "pre"
                | "title"
        ) {
            output.push('\n');
        } else if matches!(name, "td" | "th") {
            output.push('\t');
        }
    }
    output.push_str(rest);
    collapse_blank_lines(&output)
}

fn collapse_blank_lines(text: &str) -> String {
    let mut output = String::with_capacity(text.len());
    let mut blank = 0;
    for line in text.lines() {
        let line = line.trim_end();
        if line.trim().is_empty() {
            blank += 1;
            if blank > 1 {
                continue;
            }
        } else {
            blank = 0;
        }
        output.push_str(line);
        output.push('\n');
    }
    output
}

/// RTF destinations whose content is not document text.
const RTF_SKIPPED_DESTINATIONS: &[&str] = &[
    "fonttbl",
    "colortbl",
    "stylesheet",
    "info",
    "pict",
    "object",
    "themedata",
    "colorschememapping",
    "datastore",
    "latentstyles",
    "listtable",
    "listoverridetable",
    "rsidtbl",
    "generator",
    "xmlnstbl",
    "fldinst",
    "header",
    "footer",
];

/// Text of an RTF document: control words are dropped, `\par` ends a line and
/// `\'hh` and `\uN` escapes are decoded.
#[must_use]
#[expect(
    clippy::too_many_lines,
    reason = "one small RTF state machine reads best in one place"
)]
pub fn rtf_to_text(rtf: &[u8]) -> String {
    let mut output = String::new();
    let mut pending_bytes = Vec::new();
    // Per group: whether its text is skipped, and how many characters follow a `\u`.
    let mut stack: Vec<(bool, usize)> = vec![(false, 1)];
    let mut skip_after_unicode = 0_usize;
    let mut index = 0;
    let flush = |pending: &mut Vec<u8>, output: &mut String| {
        if !pending.is_empty() {
            output.push_str(&WINDOWS_1252.decode_without_bom_handling(pending).0);
            pending.clear();
        }
    };
    while index < rtf.len() {
        let byte = rtf[index];
        let skipping = stack.last().is_some_and(|group| group.0);
        match byte {
            b'{' => {
                flush(&mut pending_bytes, &mut output);
                let inherited = *stack.last().unwrap_or(&(false, 1));
                let ignorable = rtf.get(index + 1..index + 3) == Some(b"\\*");
                stack.push((inherited.0 || ignorable, inherited.1));
                index += 1;
            }
            b'}' => {
                flush(&mut pending_bytes, &mut output);
                if stack.len() > 1 {
                    stack.pop();
                }
                index += 1;
            }
            b'\\' => {
                let next = rtf.get(index + 1).copied().unwrap_or(b' ');
                if next == b'\'' {
                    let hex = rtf.get(index + 2..index + 4).unwrap_or(b"");
                    if let Some(value) = std::str::from_utf8(hex)
                        .ok()
                        .and_then(|hex| u8::from_str_radix(hex, 16).ok())
                        && !skipping
                    {
                        if skip_after_unicode > 0 {
                            skip_after_unicode -= 1;
                        } else {
                            pending_bytes.push(value);
                        }
                    }
                    index += 4;
                    continue;
                }
                if !next.is_ascii_alphabetic() {
                    flush(&mut pending_bytes, &mut output);
                    if !skipping {
                        match next {
                            b'\\' | b'{' | b'}' => output.push(char::from(next)),
                            b'~' => output.push(' '),
                            b'\n' | b'\r' => output.push('\n'),
                            _ => {}
                        }
                    }
                    index += 2;
                    continue;
                }
                let start = index + 1;
                let mut end = start;
                while end < rtf.len() && rtf[end].is_ascii_alphabetic() {
                    end += 1;
                }
                let word = std::str::from_utf8(&rtf[start..end]).unwrap_or("");
                let number_start = end;
                if end < rtf.len() && rtf[end] == b'-' {
                    end += 1;
                }
                while end < rtf.len() && rtf[end].is_ascii_digit() {
                    end += 1;
                }
                let parameter = std::str::from_utf8(&rtf[number_start..end])
                    .ok()
                    .and_then(|value| value.parse::<i32>().ok());
                if end < rtf.len() && rtf[end] == b' ' {
                    end += 1;
                }
                index = end;
                if RTF_SKIPPED_DESTINATIONS.contains(&word) {
                    if let Some(group) = stack.last_mut() {
                        group.0 = true;
                    }
                    continue;
                }
                if skipping {
                    continue;
                }
                match word {
                    "par" | "line" | "row" | "sect" | "page" => {
                        flush(&mut pending_bytes, &mut output);
                        output.push('\n');
                    }
                    "tab" | "cell" => {
                        flush(&mut pending_bytes, &mut output);
                        output.push('\t');
                    }
                    "uc" => {
                        if let (Some(group), Some(count)) = (stack.last_mut(), parameter) {
                            group.1 = usize::try_from(count).unwrap_or(1);
                        }
                    }
                    "u" => {
                        flush(&mut pending_bytes, &mut output);
                        if let Some(value) = parameter {
                            let code = if value < 0 { value + 65_536 } else { value };
                            if let Some(character) =
                                u32::try_from(code).ok().and_then(char::from_u32)
                            {
                                output.push(character);
                            }
                            skip_after_unicode = stack.last().map_or(1, |group| group.1);
                        }
                    }
                    _ => {}
                }
            }
            b'\r' | b'\n' => index += 1,
            _ => {
                if !skipping {
                    if skip_after_unicode > 0 {
                        skip_after_unicode -= 1;
                    } else {
                        pending_bytes.push(byte);
                    }
                }
                index += 1;
            }
        }
    }
    flush(&mut pending_bytes, &mut output);
    collapse_blank_lines(&output)
}

fn decode_base64(input: &[u8]) -> Vec<u8> {
    let mut output = Vec::with_capacity(input.len() * 3 / 4);
    let mut buffer = 0_u32;
    let mut bits = 0;
    for &byte in input {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => continue,
        };
        buffer = (buffer << 6) | u32::from(value);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            output.push(u8::try_from((buffer >> bits) & 0xFF).unwrap_or(0));
        }
    }
    output
}

fn decode_quoted_printable(input: &[u8], underscore_is_space: bool) -> Vec<u8> {
    let mut output = Vec::with_capacity(input.len());
    let mut index = 0;
    while index < input.len() {
        match input[index] {
            b'=' => {
                let hex = input.get(index + 1..index + 3).unwrap_or(b"");
                if let Some(value) = std::str::from_utf8(hex)
                    .ok()
                    .and_then(|hex| u8::from_str_radix(hex, 16).ok())
                {
                    output.push(value);
                    index += 3;
                } else if hex.starts_with(b"\r\n") {
                    index += 3;
                } else if hex.starts_with(b"\n") {
                    index += 2;
                } else {
                    output.push(b'=');
                    index += 1;
                }
            }
            b'_' if underscore_is_space => {
                output.push(b' ');
                index += 1;
            }
            byte => {
                output.push(byte);
                index += 1;
            }
        }
    }
    output
}

/// Decodes RFC 2047 encoded words (`=?utf-8?B?...?=`) in a header value.
fn decode_header(value: &str) -> String {
    let mut output = String::new();
    let mut rest = value;
    while let Some(start) = rest.find("=?") {
        let (before, candidate) = rest.split_at(start);
        let parts = candidate[2..].splitn(3, '?').collect::<Vec<_>>();
        let decoded = (parts.len() == 3)
            .then(|| parts[2].find("?=").map(|end| (end, &parts[2][..end])))
            .flatten()
            .map(|(end, payload)| {
                let bytes = if parts[1].eq_ignore_ascii_case("b") {
                    decode_base64(payload.as_bytes())
                } else {
                    decode_quoted_printable(payload.as_bytes(), true)
                };
                let consumed = 2 + parts[0].len() + 1 + parts[1].len() + 1 + end + 2;
                (decode_with_label(&bytes, Some(parts[0])), consumed)
            });
        if let Some((text, consumed)) = decoded {
            if !before.trim().is_empty() {
                output.push_str(before);
            }
            output.push_str(&text);
            rest = &candidate[consumed..];
        } else {
            output.push_str(&rest[..start + 2]);
            rest = &rest[start + 2..];
        }
    }
    output.push_str(rest);
    output
}

struct MimeHeaders {
    fields: Vec<(String, String)>,
}

impl MimeHeaders {
    fn parse(block: &str) -> Self {
        let mut fields: Vec<(String, String)> = Vec::new();
        for line in block.lines() {
            if line.starts_with([' ', '\t']) {
                if let Some(last) = fields.last_mut() {
                    last.1.push(' ');
                    last.1.push_str(line.trim());
                }
            } else if let Some((name, value)) = line.split_once(':') {
                fields.push((name.trim().to_ascii_lowercase(), value.trim().to_owned()));
            }
        }
        Self { fields }
    }

    fn get(&self, name: &str) -> Option<&str> {
        self.fields
            .iter()
            .find(|(field, _)| field == name)
            .map(|(_, value)| value.as_str())
    }

    fn parameter(&self, header: &str, parameter: &str) -> Option<String> {
        self.get(header)?.split(';').skip(1).find_map(|part| {
            let (name, value) = part.split_once('=')?;
            name.trim()
                .eq_ignore_ascii_case(parameter)
                .then(|| value.trim().trim_matches('"').to_owned())
        })
    }

    fn media_type(&self) -> String {
        self.get("content-type")
            .and_then(|value| value.split(';').next())
            .unwrap_or("text/plain")
            .trim()
            .to_ascii_lowercase()
    }
}

fn split_head(message: &[u8]) -> (&[u8], &[u8]) {
    // A message that starts with the empty line has no header block at all.
    for start in [&b"\r\n"[..], b"\n"] {
        if let Some(body) = message.strip_prefix(start) {
            return (b"", body);
        }
    }
    for separator in [&b"\r\n\r\n"[..], b"\n\n"] {
        if let Some(position) = message
            .windows(separator.len())
            .position(|window| window == separator)
        {
            return (&message[..position], &message[position + separator.len()..]);
        }
    }
    (message, b"")
}

/// Collects readable body text of a MIME entity, preferring `text/plain` over
/// `text/html` inside `multipart/alternative`. Attachments are named only.
fn mime_text(entity: &[u8], depth: usize, output: &mut String) {
    let (head, body) = split_head(entity);
    let headers = MimeHeaders::parse(&String::from_utf8_lossy(head));
    let media_type = headers.media_type();
    if media_type.starts_with("multipart/") && depth < 8 {
        let Some(boundary) = headers.parameter("content-type", "boundary") else {
            return;
        };
        let delimiter = format!("--{boundary}");
        let text = body;
        let mut parts = Vec::new();
        let mut rest = text;
        while let Some(position) = find(rest, delimiter.as_bytes()) {
            rest = &rest[position + delimiter.len()..];
            if rest.starts_with(b"--") {
                break;
            }
            let end = find(rest, delimiter.as_bytes()).unwrap_or(rest.len());
            parts.push(&rest[..end]);
        }
        let alternative = media_type == "multipart/alternative";
        let has_plain = alternative
            && parts.iter().any(|part| {
                MimeHeaders::parse(&String::from_utf8_lossy(split_head(trim_newline(part)).0))
                    .media_type()
                    == "text/plain"
            });
        for part in parts {
            let part = trim_newline(part);
            if has_plain {
                let kind =
                    MimeHeaders::parse(&String::from_utf8_lossy(split_head(part).0)).media_type();
                if kind == "text/html" {
                    continue;
                }
            }
            mime_text(part, depth + 1, output);
        }
        return;
    }
    let disposition = headers.get("content-disposition").unwrap_or("");
    let file_name = headers
        .parameter("content-disposition", "filename")
        .or_else(|| headers.parameter("content-type", "name"));
    if disposition.to_ascii_lowercase().starts_with("attachment")
        || !(media_type.starts_with("text/") || media_type == "message/rfc822")
    {
        if let Some(name) = file_name {
            output.push_str("Anhang: ");
            output.push_str(&decode_header(&name));
            output.push('\n');
        }
        return;
    }
    if media_type == "message/rfc822" && depth < 8 {
        output.push_str(&email_to_text_inner(body, depth + 1));
        return;
    }
    let encoding = headers
        .get("content-transfer-encoding")
        .unwrap_or("")
        .to_ascii_lowercase();
    let bytes = match encoding.trim() {
        "base64" => decode_base64(body),
        "quoted-printable" => decode_quoted_printable(body, false),
        _ => body.to_vec(),
    };
    let charset = headers.parameter("content-type", "charset");
    let text = decode_with_label(&bytes, charset.as_deref());
    if media_type == "text/html" {
        output.push_str(&html_to_text(&text));
    } else {
        output.push_str(&text);
    }
    output.push('\n');
}

fn trim_newline(part: &[u8]) -> &[u8] {
    part.strip_prefix(b"\r\n")
        .or_else(|| part.strip_prefix(b"\n"))
        .unwrap_or(part)
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack
        .windows(needle.len())
        .position(|window| window == needle)
}

fn email_to_text_inner(message: &[u8], depth: usize) -> String {
    let (head, _) = split_head(message);
    let headers = MimeHeaders::parse(&String::from_utf8_lossy(head));
    let mut output = String::new();
    for (name, label) in [
        ("subject", "Betreff"),
        ("from", "Von"),
        ("to", "An"),
        ("cc", "Kopie"),
        ("date", "Datum"),
    ] {
        if let Some(value) = headers.get(name) {
            output.push_str(label);
            output.push_str(": ");
            output.push_str(&decode_header(value));
            output.push('\n');
        }
    }
    output.push('\n');
    mime_text(message, depth, &mut output);
    collapse_blank_lines(&output)
}

/// Header summary and readable body of an RFC 822 e-mail (`.eml`).
#[must_use]
pub fn email_to_text(message: &[u8]) -> String {
    email_to_text_inner(message, 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decoding_prefers_bom_then_utf8_then_windows_1252() {
        assert_eq!(decode("Grüße".as_bytes()), "Grüße");
        assert_eq!(decode(b"Gr\xfc\xdfe"), "Grüße");
        assert_eq!(decode(b"\xff\xfeA\x00\xe4\x00"), "Aä");
    }

    #[test]
    fn json_is_indented_without_changing_keys_strings_or_numbers() {
        let minified = r#"{"b":1.50,"a":{"text":"a, {b}: \"c\"","leer":{},"liste":[1,2]}}"#;
        let indented = indent_json(minified);
        assert_eq!(
            indented,
            "{\n  \"b\": 1.50,\n  \"a\": {\n    \"text\": \"a, {b}: \\\"c\\\"\",\n    \"leer\": {},\n    \"liste\": [\n      1,\n      2\n    ]\n  }\n}"
        );
        // Removing the added whitespace outside strings gives the input back.
        assert_eq!(indent_json(&indented), indented);
    }

    #[test]
    fn html_keeps_visible_text_only() {
        let text = html_to_text(
            "<html><head><title>T</title><style>p{}</style></head><body><p>Hallo&nbsp;M&uuml;ller &amp; Co</p><script>var x='geheim';</script><div>Zweite&#x20;Zeile</div></body></html>",
        );
        assert!(text.contains("Hallo Müller & Co"));
        assert!(text.contains("Zweite Zeile"));
        assert!(!text.contains("geheim"));
        assert!(!text.contains("p{}"));
    }

    #[test]
    fn rtf_drops_control_words_and_decodes_escapes() {
        let rtf = b"{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}{\\*\\generator Test;}\\f0 Sehr geehrter Herr M\\'fcller,\\par Ihr Zeichen \\u8364? 12\\par}";
        let text = rtf_to_text(rtf);
        assert!(text.contains("Sehr geehrter Herr Müller,"), "{text}");
        assert!(text.contains("Ihr Zeichen € 12"), "{text}");
        assert!(!text.contains("Arial"));
        assert!(!text.contains("Test;"));
    }

    #[test]
    fn email_shows_headers_plain_body_and_attachment_names() {
        let message = b"Subject: =?utf-8?B?UHLDvGZ1bmc=?=\r\nFrom: a@example.invalid\r\nContent-Type: multipart/mixed; boundary=\"X\"\r\n\r\n--X\r\nContent-Type: multipart/alternative; boundary=\"Y\"\r\n\r\n--Y\r\nContent-Type: text/plain; charset=iso-8859-1\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nGr=FC=DFe aus K=F6ln\r\n--Y\r\nContent-Type: text/html\r\n\r\n<p>HTML-Kopie</p>\r\n--Y--\r\n--X\r\nContent-Type: application/pdf; name=\"vertrag.pdf\"\r\nContent-Disposition: attachment; filename=\"vertrag.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0=\r\n--X--\r\n";
        let text = email_to_text(message);
        assert!(text.contains("Betreff: Prüfung"), "{text}");
        assert!(text.contains("Grüße aus Köln"), "{text}");
        assert!(!text.contains("HTML-Kopie"), "{text}");
        assert!(text.contains("Anhang: vertrag.pdf"), "{text}");
    }
}
