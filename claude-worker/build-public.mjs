// Copies only the app page and its install files into ./public for Workers Static Assets (no worker source, no secrets).
import { mkdirSync, copyFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "public");
const FILES = ["index.html", "manifest.webmanifest", "sw.js", "icon-192.png", "icon-512.png"];
rmSync(pub, { recursive: true, force: true });
mkdirSync(pub);
for (const f of FILES) copyFileSync(join(here, "..", f), join(pub, f));
console.log("public/ ready: " + FILES.join(", "));
