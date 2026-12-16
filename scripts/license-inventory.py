# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Ernst Schollenberger
# This file is part of TraceLine by Scholle.
"""Generate a local lockfile inventory after npm ci and cargo fetch --locked."""
import json
import os
import tomllib
from pathlib import Path

root = Path(__file__).resolve().parents[1]
registry = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo")) / "registry/src"
packages = []
for key, data in json.loads((root / "package-lock.json").read_text())["packages"].items():
    if not key:
        continue
    name = key.split("node_modules/")[-1]
    manifest = root / key / "package.json"
    license_id = data.get("license")
    if not license_id and manifest.exists():
        license_id = json.loads(manifest.read_text()).get("license")
    packages.append(dict(ecosystem="npm", name=name, version=data["version"],
                         license=license_id, source=f"https://www.npmjs.com/package/{name}/v/{data['version']}"))
for data in tomllib.loads((root / "src-tauri/Cargo.lock").read_text())["package"]:
    if not data.get("source"):
        continue
    name, version = data["name"], data["version"]
    if data["source"] != "registry+https://github.com/rust-lang/crates.io-index":
        raise ValueError(f"Unknown registry for {name}")
    manifest = next(registry.glob(f"index.crates.io-*/{name}-{version}/Cargo.toml"))
    packages.append(dict(ecosystem="cargo", name=name, version=version,
                         license=tomllib.loads(manifest.read_text())["package"].get("license"),
                         source=f"https://crates.io/api/v1/crates/{name}/{version}/download"))
print(len(packages), "entries, missing license", [p["name"] for p in packages if not p["license"]])
(root / "licenses/dependencies.json").write_text(json.dumps(packages, indent=2) + "\n")
