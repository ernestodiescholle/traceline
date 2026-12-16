// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { readAppSource } from './app-source.mjs';

const source = readAppSource();
const match = source.match(/const entityPresets = Object\.freeze\((\{[\s\S]*?\})\);\r?\n\r?\nfunction entityPickerOptions/u);
assert(match, "Die zentrale Preset-Registry wurde nicht gefunden.");

const presets = vm.runInNewContext(`(${match[1]})`);
for (const key of ["paypal", "paymentAccount", "marketplace", "ebay", "kleinanzeigen", "amazon", "etsy", "whatsapp", "signal", "messenger", "cloudStorage", "gaming", "streaming", "dating", "rating", "maps"]) {
  assert(presets[key], `Preset ${key} fehlt.`);
  assert.equal(presets[key].type, "genericAccount");
  assert(presets[key].label);
  assert(presets[key].category);
}

for (const type of ["searchResult", "contentEntry", "dnsRecord", "whoisRecord", "emailInfrastructure", "transactionReference"]) {
  assert(new RegExp(`^  ${type}: \\{`, "mu").test(source), `Entitätstyp ${type} fehlt.`);
}

console.log("Central OSINT entity presets and generic entity types: ok");
