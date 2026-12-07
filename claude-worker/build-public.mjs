// Copies only the app page and its install files into ./public for Workers Static Assets (no worker source, no secrets).
import { mkdirSync, copyFileSync, rmSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "public");
const FILES = ["index.html", "manifest.webmanifest", "sw.js", "icon-192.png", "icon-512.png"];
rmSync(pub, { recursive: true, force: true });
mkdirSync(pub);
for (const f of FILES) copyFileSync(join(here, "..", f), join(pub, f));
// Recorded audio: the mp3 files and their list (not lines.json, which is only the generator's input).
const aud = join(here, "..", "audio");
let n = 0;
if (existsSync(aud)) { mkdirSync(join(pub, "audio")); for (const f of readdirSync(aud)) if (/^[0-9a-z]{7}-[fm].mp3$/.test(f) || f === "have.txt") { copyFileSync(join(aud, f), join(pub, "audio", f)); n++; } }
console.log("public/ ready: " + FILES.join(", ") + (n ? " + audio/ (" + n + " files)" : ""));
