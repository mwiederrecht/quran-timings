#!/usr/bin/env node
/**
 * Upload the API files (dist-data/v1, made by build-site.mjs) to the R2 bucket that
 * quran.software/timings/v1/* is served from. Only changed files are sent; files no longer
 * built are deleted. Uses R2's S3 API. A manifest of sha256 per key is kept in the bucket at "_manifest.json"
 * (outside v1/, so it is never served).
 *
 *   CLOUDFLARE_API_TOKEN=... node scripts/r2-sync.mjs [--bucket quran-timings-v1]
 */
import { createHash, createHmac } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "dist-data");
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID || "23c4ed86016680e63c6c038a14a9806b";
const i = process.argv.indexOf("--bucket");
const BUCKET = i > 0 ? process.argv[i + 1] : "quran-timings-v1";
// trim: a token piped from Windows arrives with a carriage return; it passes "verify" but spoils sha256(token)
const TOKEN = process.env.CLOUDFLARE_API_TOKEN?.trim();
if (!TOKEN) { console.error("CLOUDFLARE_API_TOKEN missing"); process.exit(1); }
const TYPES = { json: "application/json", txt: "text/plain; charset=utf-8" };

// R2's S3 API (no per-account REST rate limit). S3 keys are derived from the API token:
// access key = the token's id, secret = sha256(token).
const tv = await (await fetch("https://api.cloudflare.com/client/v4/user/tokens/verify", { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
if (!tv.success) { console.error("token verify failed", tv.errors); process.exit(1); }
const AK = tv.result.id, SK = createHash("sha256").update(TOKEN).digest("hex");
const HOST = `${ACCOUNT}.r2.cloudflarestorage.com`;
const hmac = (k, d) => createHmac("sha256", k).update(d).digest();
const sha = (d) => createHash("sha256").update(d).digest("hex");
const enc = (k) => k.split("/").map((p) => encodeURIComponent(p).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())).join("/");

async function call(method, key, body, type) {
  const path = `/${BUCKET}/${enc(key)}`;
  for (let attempt = 1; ; attempt++) {
    const amz = new Date().toISOString().replace(/[-:]|\.\d{3}/g, ""), day = amz.slice(0, 8);
    const h = { host: HOST, "x-amz-content-sha256": "UNSIGNED-PAYLOAD", "x-amz-date": amz, ...(type ? { "content-type": type } : {}) };
    const names = Object.keys(h).sort();
    const creq = [method, path, "", names.map((n) => `${n}:${h[n]}\n`).join(""), names.join(";"), "UNSIGNED-PAYLOAD"].join("\n");
    const scope = `${day}/auto/s3/aws4_request`;
    const key4 = hmac(hmac(hmac(hmac("AWS4" + SK, day), "auto"), "s3"), "aws4_request");
    const sig = createHmac("sha256", key4).update(["AWS4-HMAC-SHA256", amz, scope, sha(creq)].join("\n")).digest("hex");
    const { host, ...send } = h;
    let r;
    try {
      r = await fetch(`https://${HOST}${path}`, { method, body, headers: { ...send, authorization: `AWS4-HMAC-SHA256 Credential=${AK}/${scope}, SignedHeaders=${names.join(";")}, Signature=${sig}` } });
      if (r.ok || r.status === 404) return r;
    } catch (e) { if (attempt >= 5) throw e; }
    if (attempt >= 5) throw new Error(`${method} ${key}: HTTP ${r?.status} ${(await r?.text())?.slice(0, 200)}`);
    await new Promise((res) => setTimeout(res, 1000 * attempt));
  }
}

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk(SRC).map((f) => ({ f, key: relative(SRC, f).split(sep).join("/") }));
const local = {};
for (const x of files) { x.body = readFileSync(x.f); local[x.key] = createHash("sha256").update(x.body).digest("hex"); }

const mres = await call("GET", "_manifest.json");
const remote = mres.status === 404 ? {} : await mres.json().catch(() => ({}));
// save progress every 1,000 uploads so an interrupted run resumes instead of starting over
const saveManifest = () => call("PUT", "_manifest.json", JSON.stringify(remote), "application/json");
const todo = files.filter((x) => remote[x.key] !== local[x.key]);
const gone = Object.keys(remote).filter((k) => !(k in local));
console.log(`r2-sync: ${files.length} files, ${todo.length} to upload, ${gone.length} to delete`);

let done = 0;
async function pool(items, n, fn) {
  const q = items.slice();
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); }));
}
await pool(todo, 16, async (x) => {
  await call("PUT", x.key, x.body, TYPES[x.key.split(".").pop()] || "application/octet-stream");
  remote[x.key] = local[x.key];
  if (++done % 1000 === 0) { console.log(`  ${done}/${todo.length}`); await saveManifest(); }
});
await pool(gone, 16, async (k) => { await call("DELETE", k); delete remote[k]; });
await saveManifest();
console.log(`r2-sync: done (${todo.length} uploaded, ${gone.length} deleted)`);
