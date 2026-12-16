// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Ernst Schollenberger
// This file is part of TraceLine by Scholle.
import { createServer } from "node:http";
import { readFile, stat, realpath } from "node:fs/promises";
import { extname, join, normalize, relative, isAbsolute } from "node:path";

const root = await realpath(process.cwd());
const port = Number(process.env.PORT || 4273);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

createServer(async (request, response) => {
  try {
    if (![ `127.0.0.1:${port}`, `localhost:${port}` ].includes(request.headers.host)) throw new Error("Invalid host");
    const pathname = decodeURIComponent(new URL(request.url, `http://${request.headers.host}`).pathname);
    const candidate = normalize(join(root, pathname === "/" ? "index.html" : pathname));
    const resolved = await realpath(candidate);
    const withinRoot = relative(root, resolved);
    if (withinRoot === ".." || withinRoot.startsWith("../") || withinRoot.startsWith("..\\") || isAbsolute(withinRoot)) throw new Error("Invalid path");
    const info = await stat(resolved);
    const file = await realpath(info.isDirectory() ? join(resolved, "index.html") : resolved);
    const fileRelative = relative(root, file);
    if (fileRelative === ".." || fileRelative.startsWith("../") || fileRelative.startsWith("..\\") || isAbsolute(fileRelative)) throw new Error("Invalid path");
    const body = await readFile(file);
    response.writeHead(200, { "Content-Type": mime[extname(file)] || "application/octet-stream" });
    response.end(body);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Nicht gefunden");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`TraceLine: http://127.0.0.1:${port}`);
});
