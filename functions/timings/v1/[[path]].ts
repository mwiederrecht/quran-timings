/**
 * The API's static files, served from R2 (bucket quran-timings-v1, binding DATA, keys "v1/<path>"),
 * with the same headers the Pages static files had: open CORS, 1-hour caching, ETag/304.
 * Moved out of the Pages deployment so the 20,000-file limit no longer applies (21 Dec 2026).
 * export/ and ayah/ have their own, more specific Functions.
 */
interface R2Obj { body: ReadableStream; httpEtag: string; size: number; httpMetadata?: { contentType?: string } }
interface Env { DATA: { get: (k: string) => Promise<R2Obj | null>; head: (k: string) => Promise<Omit<R2Obj, "body"> | null> } }
type Ctx = { request: Request; env: Env; params: { path?: string[] }; waitUntil: (p: Promise<unknown>) => void };

const base = {
  "access-control-allow-origin": "*",
  "cache-control": "public, max-age=3600",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
};
const types: Record<string, string> = { json: "application/json", txt: "text/plain; charset=utf-8" };

export const onRequest = async ({ request, env, params, waitUntil }: Ctx) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...base, "access-control-allow-methods": "GET, HEAD, OPTIONS", "access-control-max-age": "86400" } });
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD, OPTIONS" } });
  const path = (params.path || []).join("/");
  if (!path || path.includes("..") || !/^[A-Za-z0-9._\/-]+$/.test(path)) return notFound();

  const cache = (caches as any).default as Cache;
  const cacheKey = new Request(new URL(request.url).origin + new URL(request.url).pathname, { method: "GET" });
  let res = await cache.match(cacheKey);
  if (res) { res = new Response(res.body, res); res.headers.set("cache-control", base["cache-control"]); }
  else {
    const obj = await env.DATA.get("v1/" + path);
    if (!obj) return notFound();
    const ext = path.split(".").pop() || "";
    res = new Response(obj.body, { headers: { ...base, "content-type": obj.httpMetadata?.contentType || types[ext] || "application/octet-stream", etag: obj.httpEtag } });
    // the edge keeps its copy 5 minutes (so a publish shows within 5 minutes); browsers keep theirs an hour
    const edge = new Response(res.clone().body, res);
    edge.headers.set("cache-control", "public, max-age=300");
    waitUntil(cache.put(cacheKey, edge));
  }
  const etag = res.headers.get("etag");
  if (etag && request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { ...base, etag } });
  return request.method === "HEAD" ? new Response(null, { headers: res.headers }) : res;
};

function notFound() {
  return new Response(JSON.stringify({ error: "not found", docs: "https://quran.software/timings/api/" }) + "\n",
    { status: 404, headers: { ...base, "content-type": "application/json", "cache-control": "public, max-age=60" } });
}
