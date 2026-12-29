// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
// The app's classic scripts in load order (see index.html). Tests that inspect
// app source read all of them, so moving code between these files keeps them working.
import fs from 'node:fs';

export const APP_SCRIPT_FILES = ['app-settings.js', 'app-documentation.js', 'app-investigation-evidence.js', 'app-investigation-spreadsheet.js', 'app-canvas.js', 'app-overview.js', 'app-report-workspace.js',
  'app-inspector.js', 'app-storage.js', 'app-report-export.js', 'app-document-editor.js', 'app-workspaces.js', 'app-workspace-desk.js', 'app-evidence-gallery.js', 'app-case-search.js', 'app-wiki.js', 'app.js'];

// Separates the files, so a test can cut "from function X to the end of its file".
export const END_OF_FILE = '// <end of app script file>';

export function readAppSource() {
  return APP_SCRIPT_FILES.map(file => `${fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')}\n${END_OF_FILE}\n`).join('');
}
