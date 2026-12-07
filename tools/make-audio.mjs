// Makes the app's recorded English audio with Google Cloud Text-to-Speech (Chirp 3 HD, en-US).
// Reads audio/lines.json ([{id,t,tier}]), writes audio/<id>-f.mp3 (Kore) and audio/<id>-m.mp3 (Charon),
// skips files that already exist, then rewrites audio/have.txt (one "id flags" line per recorded text).
// Sign-in: gcloud application-default credentials (no API key). Usage:
//   node tools/make-audio.mjs --tier A --voices f,m --cap 100000 [--limit 20] [--rpm 80] [--dry]
// --rpm keeps under Google's per-minute request limit; a 429 answer waits and tries again.
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "audio");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : true); };
const TIERS = String(arg("tier", "A")).split(","), VOICES = String(arg("voices", "f,m")).split(",");
const CAP = +arg("cap", 100000), LIMIT = +arg("limit", 1e9), DRY = !!arg("dry", false), RPM = +arg("rpm", 80);
let slot = 0;
const pace = async () => { const now = Date.now(), at = Math.max(now, slot); slot = at + 60000 / RPM; if (at > now) await new Promise(s => setTimeout(s, at - now)); };
const PROJECT = process.env.TTS_PROJECT || "black-heading-517012-s2";
const NAME = { f: "en-US-Chirp3-HD-Kore", m: "en-US-Chirp3-HD-Charon" };

function writeHave() {
  const have = new Map();
  for (const f of readdirSync(dir)) { const m = /^([0-9a-z]{7})-([fm])\.mp3$/.exec(f); if (m) have.set(m[1], (have.get(m[1]) || "") + m[2]); }
  const lines = [...have].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([id, v]) => id + " " + [...v].sort().join(""));
  writeFileSync(join(dir, "have.txt"), lines.join("\n") + "\n");
  return lines.length;
}

mkdirSync(dir, { recursive: true });
const all = JSON.parse(readFileSync(join(dir, "lines.json"), "utf8"));
const jobs = [];
for (const x of all) if (TIERS.includes(x.tier)) for (const v of VOICES) if (!existsSync(join(dir, `${x.id}-${v}.mp3`))) jobs.push({ ...x, v });
const todo = jobs.slice(0, LIMIT);
const chars = todo.reduce((s, j) => s + j.t.length, 0);
console.log(`to make: ${todo.length} files, ${chars} characters (cap ${CAP})`);
if (chars > CAP) { console.log("Over the character cap. Nothing was made. Raise --cap or lower --limit."); process.exit(1); }
if (DRY || !todo.length) { console.log("recorded texts: " + writeHave()); process.exit(0); }

const gcloud = process.platform === "win32" ? "gcloud.cmd" : "gcloud";
let token = "", tokenAt = 0;
const getToken = () => { if (Date.now() - tokenAt > 30 * 60e3) { token = execSync(`${gcloud} auth application-default print-access-token`, { encoding: "utf8" }).trim(); tokenAt = Date.now(); } return token; };

async function make(j) {
  for (let tryN = 0; tryN < 8; tryN++) {
    await pace();
    const r = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
      method: "POST",
      headers: { Authorization: "Bearer " + getToken(), "x-goog-user-project": PROJECT, "Content-Type": "application/json" },
      body: JSON.stringify({ input: { text: j.t }, voice: { languageCode: "en-US", name: NAME[j.v] }, audioConfig: { audioEncoding: "MP3" } }),
    });
    if (r.ok) { const { audioContent } = await r.json(); writeFileSync(join(dir, `${j.id}-${j.v}.mp3`), Buffer.from(audioContent, "base64")); return true; }
    const body = await r.text();
    if (r.status === 429 || r.status >= 500) { console.error(`HTTP ${r.status}, waiting`); await new Promise(s => setTimeout(s, (r.status === 429 ? 20000 : 3000) * (tryN + 1))); continue; }
    throw new Error(`HTTP ${r.status} for "${j.t}": ${body.slice(0, 300)}`);
  }
  throw new Error(`gave up on "${j.t}"`);
}

let done = 0, failed = 0, next = 0;
async function worker() {
  while (next < todo.length) {
    const j = todo[next++];
    try { await make(j); done++; } catch (e) { failed++; console.error(e.message); if (failed > 10) { console.error("Too many failures, stopping."); next = todo.length; } }
    if ((done + failed) % 100 === 0) console.log(`${done + failed}/${todo.length}`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
console.log(`made ${done}, failed ${failed}; recorded texts: ${writeHave()}`);
process.exit(failed ? 1 : 0);
