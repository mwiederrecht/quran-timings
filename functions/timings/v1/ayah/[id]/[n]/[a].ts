/**
 * One ayah, cut from the static surah file: ayah/{id}/{n}/{a}.json
 */
import type { SurahTimings } from "../../../../../../client/src/types";

interface Env { ASSETS: { fetch: (r: Request | string) => Promise<Response> } }
type Ctx = { request: Request; env: Env; params: { id: string; n: string; a: string } };

const headers = { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "public, max-age=3600", "x-content-type-options": "nosniff" };
const notFound = (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 404, headers });

export const onRequest = async ({ request, env, params }: Ctx) => {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  const { id, n } = params;
  const m = params.a.match(/^(\d{1,3})\.json$/);
  if (!/^[a-z0-9-]+$/.test(id) || !/^\d{1,3}$/.test(n) || !m) return notFound("use ayah/{recording}/{surah}/{ayah}.json");
  const src = await env.ASSETS.fetch(new URL(`/timings/v1/recordings/${id}/surahs/${Number(n)}.json`, request.url).toString());
  if (!src.ok || !(src.headers.get("content-type") || "").includes("json")) return notFound(`no surah ${n} in recording ${id}`);
  const t = (await src.json()) as SurahTimings;
  const a = t.ayahs.find((x) => x.ayah === Number(m[1]));
  if (!a) return notFound(`no ayah ${n}:${m[1]} in recording ${id}`);
  const repeats = t.repeats.map((p) => ({ ...p, words: p.words.filter((w) => w[0] === a.ayah) })).filter((p) => p.words.length);
  return new Response(JSON.stringify({ recording: t.recording, surah: t.surah, version: t.version, audio: t.audio, ...a, repeats, flags: t.flags }), { headers });
};
