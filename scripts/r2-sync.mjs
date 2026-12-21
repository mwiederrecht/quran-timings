#!/usr/bin/env node
/**
 * Upload the API files (dist-data/v1, made by build-site.mjs) to the R2 bucket that
 * quran.software/timings/v1/* is served from. Only changed files are sent; files no longer
 * built are deleted. A manifest of sha256 per key is kept in the bucket at "_manifest.json"
 * (outside v1/, so it is never served).
 *
 *   CLOUDFLARE_API_TOKEN=... node scripts/r2-sync.mjs [--bucket quran-timings-v1]
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "dist-data");
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID || "23c4ed86016680e63c6c038a14a9806b";
const i = process.argv.indexOf("--bucket");
const BUCKET = i > 0 ? process.argv[i + 1] : "quran-timings-v1";
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
if (!TOKEN) { console.error("CLOUDFLARE_API_TOKEN missing"); process.exit(1); }
const API = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/r2/buckets/${BUCKET}/objects/`;
const TYPES = { json: "application/json", txt: "text/plain; charset=utf-8" };

async function call(method, key, body, type) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(API + key.split("/").map(encodeURIComponent).join("/"), {
      method, body, headers: { Authorization: `Bearer ${TOKEN}`, ...(type ? { "Content-Type": type } : {}) },
    });
    if (r.ok || (method === "GET" && r.status === 404) || (method === "DELETE" && r.status === 404)) return r;
    if (attempt >= 5) throw new Error(`${method} ${key}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    await new Promise((res) => setTimeout(res, 1000 * attempt));
  }
}

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk(SRC).map((f) => ({ f, key: relative(SRC, f).split(sep).join("/") }));
const local = {};
for (const x of files) { x.body = readFileSync(x.f); local[x.key] = createHash("sha256").update(x.body).digest("hex"); }

const mres = await call("GET", "_manifest.json");
const remote = mres.status === 404 ? {} : await mres.json().catch(() => ({}));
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
  if (++done % 500 === 0) console.log(`  ${done}/${todo.length}`);
});
await pool(gone, 16, (k) => call("DELETE", k));
await call("PUT", "_manifest.json", JSON.stringify(local), "application/json");
console.log(`r2-sync: done (${todo.length} uploaded, ${gone.length} deleted)`);
