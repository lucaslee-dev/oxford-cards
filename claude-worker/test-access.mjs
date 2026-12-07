// Offline tests for worker-access.js (no network, no Cloudflare, no Anthropic calls).
// Run: node claude-worker/test-access.mjs
import worker, { verifyAccess, reserveQuota, cleanResult, validInput, validImage, userContent, IMAGE_MAX, validTalk, cleanTalk } from "./worker-access.js";
const { subtle } = globalThis.crypto;
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n); };
const b64u = b => Buffer.from(b).toString("base64url");
const TEAM = "oxtest.cloudflareaccess.com", AUD = "a".repeat(64), OWNER = "owner@example.com";
const env = { TEAM_DOMAIN: TEAM, POLICY_AUD: AUD, OWNER_EMAIL: OWNER };
const kp = await subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const other = await subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await subtle.exportKey("jwk", kp.publicKey)), kid: "k1" };
const fetcher = async url => { if (url !== `https://${TEAM}/cdn-cgi/access/certs`) throw Error("unexpected url " + url); return new Response(JSON.stringify({ keys: [jwk] })); };
const now = Date.now(), t = Math.floor(now / 1000);
async function sign(payload, { key = kp.privateKey, header = { alg: "RS256", kid: "k1", typ: "JWT" } } = {}) {
  const h = b64u(JSON.stringify(header)), p = b64u(JSON.stringify(payload));
  const s = await subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(h + "." + p));
  return h + "." + p + "." + b64u(new Uint8Array(s));
}
const good = { aud: [AUD], iss: `https://${TEAM}`, email: OWNER, exp: t + 3600, iat: t - 10, nbf: t - 10, type: "app" };
const v = (tok, e = env) => verifyAccess(tok, e, now, fetcher);

ok("valid owner token accepted", !!(await v(await sign(good))));
ok("email match is case-insensitive", !!(await v(await sign({ ...good, email: "Owner@Example.com" }))));
ok("other email rejected", !(await v(await sign({ ...good, email: "someone@example.com" }))));
ok("wrong audience rejected", !(await v(await sign({ ...good, aud: ["b".repeat(64)] }))));
ok("wrong issuer rejected", !(await v(await sign({ ...good, iss: "https://evil.cloudflareaccess.com" }))));
ok("expired token rejected", !(await v(await sign({ ...good, exp: t - 1 }))));
ok("future nbf rejected", !(await v(await sign({ ...good, nbf: t + 600 }))));
ok("token signed by other key rejected", !(await v(await sign(good, { key: other.privateKey }))));
ok("unknown kid rejected", !(await v(await sign(good, { header: { alg: "RS256", kid: "nope" } }))));
ok("alg none rejected", !(await v(b64u(JSON.stringify({ alg: "none", kid: "k1" })) + "." + b64u(JSON.stringify(good)) + ".")));
ok("tampered payload rejected", !(await v((await sign(good)).replace(/\.[^.]+\./, "." + b64u(JSON.stringify({ ...good, email: OWNER, exp: t + 99999 })) + "."))));
ok("missing config fails closed", !(await v(await sign(good), { ...env, POLICY_AUD: "" })));
ok("REQUIRE_AMR enforced when set", !(await v(await sign(good), { ...env, REQUIRE_AMR: "mfa" })) && !!(await v(await sign({ ...good, amr: ["pwd", "mfa"] }), { ...env, REQUIRE_AMR: "mfa" })));
ok("empty token rejected", !(await v("")));

// Router: without a valid JWT nothing is served and no upstream fetch happens.
let upstream = 0; const realFetch = globalThis.fetch; globalThis.fetch = async (...a) => { upstream++; return realFetch(...a); };
const r1 = await worker.fetch(new Request("https://oxford.example.workers.dev/"), { ...env, ASSETS: { fetch: async () => new Response("app") } });
ok("app page blocked without Access JWT (403)", r1.status === 403);
const r2 = await worker.fetch(new Request("https://oxford.example.workers.dev/api/correct", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://oxford.example.workers.dev" }, body: "{}" }), { ...env, AI_ENABLED: "yes", ANTHROPIC_API_KEY: "x" });
ok("API blocked without Access JWT (403)", r2.status === 403);
ok("no upstream call made for blocked requests", upstream <= 0);
// Authorized requests (JWKS served by a stub; Anthropic never reached)
globalThis.fetch = async (url) => { if (String(url).includes("/cdn-cgi/access/certs")) return fetcher(String(url)); upstream++; throw Error("upstream must not be called"); };
const tok = await sign(good), O = "https://oxford.example.workers.dev";
const r3 = await worker.fetch(new Request(O + "/", { headers: { "Cf-Access-Jwt-Assertion": tok } }), { ...env, ASSETS: { fetch: async () => new Response("app") } });
ok("owner gets the app page", r3.status === 200 && (await r3.text()) === "app" && r3.headers.get("X-Frame-Options") === "DENY");
const r4 = await worker.fetch(new Request(O + "/api/health", { headers: { "Cf-Access-Jwt-Assertion": tok } }), env);
ok("owner health check works (free, no upstream)", r4.status === 200 && (await r4.json()).mode === "access");
const r5 = await worker.fetch(new Request(O + "/api/correct", { method: "POST", headers: { "Cf-Access-Jwt-Assertion": tok, "Content-Type": "application/json", Origin: "https://evil.example" }, body: "{}" }), { ...env, AI_ENABLED: "yes", ANTHROPIC_API_KEY: "x" });
ok("cross-origin POST rejected even with valid login", r5.status === 403);
const r6 = await worker.fetch(new Request(O + "/api/correct", { method: "POST", headers: { "Cf-Access-Jwt-Assertion": tok, "Content-Type": "application/json", Origin: O }, body: JSON.stringify({ answer: "Hi", context: "" }) }), env);
ok("paid call refused until AI_ENABLED=yes (503)", r6.status === 503);
ok("still no upstream calls", upstream === 0);
globalThis.fetch = realFetch;

// Existing safeguards kept
ok("quota: 7th call within a minute refused", (() => { let s = null; for (let i = 0; i < 6; i++) s = reserveQuota(s, now + i); return reserveQuota(s, now + 7) === null; })());
ok("quota: daily cap 100", (() => { const s = { day: new Date(now + 9 * 3600000).toISOString().slice(0, 10), month: new Date(now + 9 * 3600000).toISOString().slice(0, 7), dayCount: 100, monthCount: 100, recent: [] }; return reserveQuota(s, now) === null; })());
ok("input validation bounds", validInput({ answer: "I go school.", context: "x" }) && !validInput({ answer: "x".repeat(501), context: "" }));
ok("result cleaning drops extra keys", (() => { const y = cleanResult({ verdict: "improve", corrected: "a", explanation: "b", chunk: "c", ipa: "d", retry: "e", focus: "weird", extra: 1 }); return !("extra" in y) && y.focus === "unclear"; })());

// Image input
const JPG = { media_type: "image/jpeg", data: "/9j/" + "A".repeat(200) };
ok("image: valid jpeg accepted", validImage(JPG));
ok("image: png/webp signatures accepted", validImage({ media_type: "image/png", data: "iVBORw0KGgo" + "A".repeat(100) }) && validImage({ media_type: "image/webp", data: "UklGR" + "A".repeat(100) }));
ok("image: type/content mismatch rejected", !validImage({ media_type: "image/png", data: JPG.data }));
ok("image: gif and svg rejected", !validImage({ media_type: "image/gif", data: "R0lGOD" + "A".repeat(100) }) && !validImage({ media_type: "image/svg+xml", data: "PHN2Zz" + "A".repeat(100) }));
ok("image: oversize rejected", !validImage({ media_type: "image/jpeg", data: "/9j/" + "A".repeat(IMAGE_MAX) }));
ok("image: non-base64 rejected", !validImage({ media_type: "image/jpeg", data: "/9j/" + "A".repeat(100) + "<script>" }));
ok("input: empty answer allowed only with a valid image", validInput({ answer: "", context: "", image: JPG }) && !validInput({ answer: "", context: "" }) && !validInput({ answer: "  ", context: "", image: { media_type: "image/jpeg", data: "x" } }));
ok("input: bad image rejects even with text", !validInput({ answer: "Hi", context: "", image: { media_type: "text/html", data: "x" } }));
ok("content: image block first, then JSON text", (() => { const c = userContent({ answer: "", context: "diary", image: JPG }); return Array.isArray(c) && c[0].type === "image" && c[0].source.type === "base64" && c[0].source.media_type === "image/jpeg" && c[1].type === "text" && JSON.parse(c[1].text).image === "attached"; })());
ok("content: text-only request unchanged", typeof userContent({ answer: "Hi", context: "x" }) === "string");
{ // full authorized request with an image, upstream stubbed
  let sent = null;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("/cdn-cgi/access/certs")) return fetcher(String(url));
    if (String(url) === "https://api.anthropic.com/v1/messages") { sent = JSON.parse(init.body); return new Response(JSON.stringify({ model: "claude-sonnet-5-5", content: [{ type: "text", text: JSON.stringify({ verdict: "improve", corrected: "I went to school.", explanation: "과거", chunk: "went to", ipa: "x", retry: "y", focus: "tense" }) }] })); }
    throw Error("unexpected " + url);
  };
  const tok = await sign(good), O = "https://oxford.example.workers.dev";
  const env2 = { ...env, AI_ENABLED: "yes", ANTHROPIC_API_KEY: "x", TUTOR_LIMIT: { limit: async () => ({ success: true }) }, TUTOR_QUOTA: { idFromName: () => "id", get: () => ({ fetch: async () => new Response(null, { status: 204 }) }) } };
  const r = await worker.fetch(new Request(O + "/api/correct", { method: "POST", headers: { "Cf-Access-Jwt-Assertion": tok, "Content-Type": "application/json", Origin: O, "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify({ answer: "", context: "손글씨 일기", image: JPG }) }), env2);
  const j = await r.json();
  ok("image request reaches Claude with an image block and returns feedback", r.status === 200 && j.feedback.verdict === "improve" && sent.messages[0].content[0].type === "image" && sent.messages[0].content[0].source.data === JPG.data);
  const big = await worker.fetch(new Request(O + "/api/correct", { method: "POST", headers: { "Cf-Access-Jwt-Assertion": tok, "Content-Type": "application/json", Origin: O }, body: JSON.stringify({ answer: "", context: "", image: { media_type: "image/jpeg", data: "/9j/" + "A".repeat(IMAGE_MAX + 20000) } }) }), env2);
  ok("oversized body refused (413) before any paid call", big.status === 413);
  globalThis.fetch = realFetch;
}

// v2: two-step correction fields
{
  const base = { verdict: "improve", corrected: "I went to school.", explanation: "e", chunk: "c", ipa: "i", retry: "r", focus: "tense" };
  const y = cleanResult({ ...base, praise: "좋아요", hint: "시간을 보세요", marks: ["go", 5, "  ", "a", "b", "c"], natural: "n", polite: "p", ko_tip: "k", say_ko: "s", retry_answer: "ra", extra: 1 });
  ok("v2: optional fields kept, extra dropped", y.praise === "좋아요" && y.hint === "시간을 보세요" && y.natural === "n" && y.polite === "p" && y.ko_tip === "k" && y.say_ko === "s" && y.retry_answer === "ra" && !("extra" in y));
  ok("v2: marks filtered to 3 strings", JSON.stringify(y.marks) === JSON.stringify(["go", "a", "b"]));
  const old = cleanResult(base);
  ok("v2: old-style reply still accepted with empty extras", old.hint === "" && Array.isArray(old.marks) && old.marks.length === 0);
  ok("v2: no hint shown when correct", cleanResult({ ...base, verdict: "correct", hint: "x" }).hint === "");
  const m = cleanResult({ ...base, fit: "off", meaning: "질문과 다른 대답이에요" });
  ok("v13: fit and meaning kept", m.fit === "off" && m.meaning === "질문과 다른 대답이에요");
  ok("v13: unknown fit dropped, missing meaning empty", cleanResult({ ...base, fit: "maybe" }).fit === "" && old.meaning === "" && old.fit === "");
}
// v2: conversation partner
ok("talk: first turn may be empty", validTalk({ scene: "카페 주문", history: [], text: "" }));
ok("talk: later turns need text", !validTalk({ scene: "카페", history: [{ r: "ai", t: "Hi" }], text: " " }));
ok("talk: bounds enforced", !validTalk({ scene: "x".repeat(201), history: [], text: "" }) && !validTalk({ scene: "a", history: Array(17).fill({ r: "me", t: "a" }), text: "b" }) && !validTalk({ scene: "a", history: [{ r: "system", t: "x" }], text: "b" }) && !validTalk({ scene: "a", history: [], text: "x".repeat(301) }));
ok("talk: result cleaned", (() => { const y = cleanTalk({ reply: "Hi!", reply_ko: "안녕", fix: "", done: "yes", hack: 1 }); return y.reply === "Hi!" && y.done === false && !("hack" in y) && y.suggest === ""; })());
{
  let sent = null;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("/cdn-cgi/access/certs")) return fetcher(String(url));
    if (String(url) === "https://api.anthropic.com/v1/messages") { sent = JSON.parse(init.body); return new Response(JSON.stringify({ model: "claude-sonnet-5-5", content: [{ type: "text", text: JSON.stringify({ reply: "Hot or iced?", reply_ko: "뜨거운 거요, 아이스요?", fix: "I'd like a latte, please.", fix_ko: "공손하게", suggest: "Iced, please.", done: false }) }] })); }
    throw Error("unexpected " + url);
  };
  const tok = await sign(good), O = "https://oxford.example.workers.dev";
  const env2 = { ...env, AI_ENABLED: "yes", ANTHROPIC_API_KEY: "x", TUTOR_LIMIT: { limit: async () => ({ success: true }) }, TUTOR_QUOTA: { idFromName: () => "id", get: () => ({ fetch: async () => new Response(null, { status: 204 }) }) } };
  const hist = Array.from({ length: 16 }, (_, i) => ({ r: i % 2 ? "me" : "ai", t: "line " + i }));
  const r = await worker.fetch(new Request(O + "/api/talk", { method: "POST", headers: { "Cf-Access-Jwt-Assertion": tok, "Content-Type": "application/json", Origin: O }, body: JSON.stringify({ scene: "☕ 카페에서 주문하기", history: hist, text: "I want latte." }) }), env2);
  const j = await r.json();
  const sentUser = sent && JSON.parse(sent.messages[0].content);
  ok("talk: request returns cleaned reply", r.status === 200 && j.talk.reply === "Hot or iced?" && j.talk.fix === "I'd like a latte, please.");
  ok("talk: low effort, small max_tokens, last 12 turns only", sent.output_config.effort === "low" && sent.max_tokens === 900 && sentUser.history.length === 12 && sentUser.learner === "I want latte." && /conversation partner/.test(sent.system));
  const bad = await worker.fetch(new Request(O + "/api/talk", { method: "POST", headers: { "Cf-Access-Jwt-Assertion": tok, "Content-Type": "application/json", Origin: O }, body: JSON.stringify({ scene: "", history: [], text: "" }) }), env2);
  ok("talk: invalid input refused before paid call", bad.status === 400);
  const cross = await worker.fetch(new Request(O + "/api/talk", { method: "POST", headers: { "Cf-Access-Jwt-Assertion": tok, "Content-Type": "application/json", Origin: "https://evil.example" }, body: "{}" }), env2);
  ok("talk: cross-origin refused", cross.status === 403);
  const anon = await worker.fetch(new Request(O + "/api/talk", { method: "POST", headers: { "Content-Type": "application/json", Origin: O }, body: "{}" }), env2);
  ok("talk: needs Access login", anon.status === 403);
  globalThis.fetch = realFetch;
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
