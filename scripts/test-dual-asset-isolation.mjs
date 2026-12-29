// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";

const root = resolve(import.meta.dirname, "..");
const storage = readFileSync(resolve(root, "app-storage.js"), "utf8");
const start = storage.indexOf("function assetStorageSignature(");
const end = storage.indexOf("function normalizeImportedProject(");
assert(start >= 0 && end > start, "Asset isolation helpers missing in app-storage.js");

const ctx = {
  projectAssets: (p) => (p.modules || []).flatMap((m) => [
    ...(m.images || []),
    ...(m.attachments || []),
  ].map((asset) => ({ module: m, asset })),
  ),
};
vm.createContext(ctx);
vm.runInContext(storage.slice(start, end), ctx);

// 1. Different cases, same asset ID, different bytes and checksums (Codex P1 repro).
const caseA = {
  id: "case-A",
  workspaceId: "ws-1",
  modules: [{
    id: "m1",
    images: [{ id: "pic", name: "a.png", type: "image/png", size: 10, sha256: "hashA", dataUrl: "data:image/png;base64,AAAA", storageRef: { kind: "desktop-file", path: "cases/case-A/pic.png" } }],
    attachments: [{ id: "att", name: "a.pdf", type: "application/pdf", size: 20, sha256: "attHashA", dataUrl: "data:application/pdf;base64,BBBB" }],
  }],
};
const caseB = {
  id: "case-B",
  workspaceId: "ws-1",
  modules: [{
    id: "m1",
    images: [{ id: "pic", name: "b.png", type: "image/png", size: 12, sha256: "hashB", storageRef: { kind: "desktop-file", path: "cases/case-B/pic.png" } }],
    attachments: [{ id: "att", name: "b.pdf", type: "application/pdf", size: 22, sha256: "attHashB" }],
  }],
};
const mergedB = ctx.mergeHydratedAssets(structuredClone(caseB), caseA);
assert.equal(mergedB.modules[0].images[0].dataUrl, undefined, "Case B must never inherit Case A image bytes");
assert.equal(mergedB.modules[0].images[0].storageRef.path, "cases/case-B/pic.png", "Case B must keep its own storageRef");
assert.equal(mergedB.modules[0].attachments[0].dataUrl, undefined, "Case B must never inherit Case A attachment bytes");

// 2. Different cases, same asset ID, missing checksums.
const legacyA = { id: "legacy-A", modules: [{ id: "m1", images: [{ id: "pic", name: "x.png", type: "image/png", size: 10, dataUrl: "data:image/png;base64,AAAA" }], attachments: [] }] };
const legacyB = { id: "legacy-B", modules: [{ id: "m1", images: [{ id: "pic", name: "x.png", type: "image/png", size: 10 }], attachments: [] }] };
assert.equal(ctx.mergeHydratedAssets(structuredClone(legacyB), legacyA).modules[0].images[0].dataUrl, undefined, "Legacy assets must not cross case boundary");

// 3. Different workspaces with identical caseId, assetId and sha256.
const ws1 = structuredClone(caseA);
const ws2 = structuredClone(caseA);
ws2.workspaceId = "ws-2";
delete ws2.modules[0].images[0].dataUrl;
assert.equal(ctx.mergeHydratedAssets(ws2, ws1).modules[0].images[0].dataUrl, undefined, "Assets must never cross workspace boundary");

// 4. Same case, replaced asset with same ID and different checksum / size / storageRef.
const replacedHash = structuredClone(caseA);
delete replacedHash.modules[0].images[0].dataUrl;
replacedHash.modules[0].images[0].sha256 = "hashA-new";
assert.equal(ctx.mergeHydratedAssets(replacedHash, caseA).modules[0].images[0].dataUrl, undefined, "Replaced checksum must invalidate cached bytes");

const replacedNoHash = { id: "legacy-A", modules: [{ id: "m1", images: [{ id: "pic", name: "x.png", type: "image/png", size: 99, storageRef: { kind: "indexeddb", key: "legacy-A/pic-v2" } }], attachments: [] }] };
const legacySourceWithRef = { id: "legacy-A", modules: [{ id: "m1", images: [{ id: "pic", name: "x.png", type: "image/png", size: 10, dataUrl: "data:image/png;base64,OLD", storageRef: { kind: "indexeddb", key: "legacy-A/pic-v1" } }], attachments: [] }] };
assert.equal(ctx.mergeHydratedAssets(replacedNoHash, legacySourceWithRef).modules[0].images[0].dataUrl, undefined, "Replaced legacy storageRef/size must not reuse old bytes");

// 5. Same unchanged case + matching identity DOES reuse hydrated bytes (efficient undo/redo & delta sync).
const sameCaseCopy = structuredClone(caseA);
delete sameCaseCopy.modules[0].images[0].dataUrl;
assert.equal(ctx.mergeHydratedAssets(sameCaseCopy, caseA).modules[0].images[0].dataUrl, "data:image/png;base64,AAAA", "Same unchanged asset in same case should reuse hydrated bytes");

// 6. Same legacy case without checksums but identical storageRef still works.
const legacySame = { id: "legacy-A", modules: [{ id: "m1", images: [{ id: "pic", name: "x.png", type: "image/png", size: 10, storageRef: { kind: "indexeddb", key: "legacy-A/pic-v1" } }], attachments: [] }] };
assert.equal(ctx.mergeHydratedAssets(legacySame, legacySourceWithRef).modules[0].images[0].dataUrl, "data:image/png;base64,OLD", "Unchanged legacy asset in same case remains usable");

console.log("Dual asset isolation: cross-case, cross-workspace, replaced-checksum, legacy and same-case reuse verified: ok");
