// Copies only the app page into ./public for Workers Static Assets (no worker source, no secrets).
import { mkdirSync, copyFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "public");
rmSync(pub, { recursive: true, force: true });
mkdirSync(pub);
copyFileSync(join(here, "..", "index.html"), join(pub, "index.html"));
console.log("public/index.html ready");
