/**
 * Generated endpoints, cut and converted from the static surah file:
 *   recordings/{id}/surahs/{n}/ayahs/{a}.json
 *   recordings/{id}/surahs/{n}/words.vtt | ayahs.vtt | words.srt | ayahs.srt | lyrics.lrc
 *   recordings/{id}/surahs/{n}/qf.json | tanzil.txt
 * Subtitles carry the Tanzil Uthmani words unless ?text=keys.
 */
import { toVTT, toSRT, toLRC, toQF, toTanzil } from "../../../../../../../client/src/exports";
import { tanzilWords } from "../../../../../../../client/src/text";
import type { SurahTimings } from "../../../../../../../client/src/types";

interface Env { ASSETS: { fetch: (r: Request | string) => Promise<Response> } }
type Ctx = { request: Request; env: Env; params: { id: string; n: string; rest: string[] } };

let TEXT: Record<number, Record<number, string[]>> | null = null;
const TANZIL_NOTE = "Quran text: Tanzil Uthmani, tanzil.net, CC BY 3.0 (verbatim).";

const headers = (type: string) => ({
  "content-type": type,
  "access-control-allow-origin": "*",
  "cache-control": "public, max-age=3600",
  "x-content-type-options": "nosniff",
});
const notFound = (msg: string) => new Response(JSON.stringify({ error: msg }), { status: 404, headers: headers("application/json; charset=utf-8") });

export const onRequestGet = async ({ request, env, params }: Ctx) => {
  const { id, n } = params;
  const rest = (params.rest || []).join("/");
  if (!/^[a-z0-9-]+$/.test(id) || !/^\d{1,3}$/.test(n)) return notFound("bad id or surah");
  const src = await env.ASSETS.fetch(new URL(`/timings/v1/recordings/${id}/surahs/${Number(n)}.json`, request.url).toString());
  if (!src.ok || !(src.headers.get("content-type") || "").includes("json")) return notFound(`no surah ${n} in recording ${id}`);
  const t = (await src.json()) as SurahTimings;

  const ay = rest.match(/^ayahs\/(\d{1,3})\.json$/);
  if (ay) {
    const a = t.ayahs.find((x) => x.ayah === Number(ay[1]));
    if (!a) return notFound(`no ayah ${n}:${ay[1]}`);
    const reps = t.repeats.map((p) => ({ ...p, words: p.words.filter((w) => w[0] === a.ayah) })).filter((p) => p.words.length);
    return new Response(JSON.stringify({ recording: t.recording, surah: t.surah, version: t.version, audio: t.audio, ...a, repeats: reps, flags: t.flags }),
      { headers: headers("application/json; charset=utf-8") });
  }

  const keys = new URL(request.url).searchParams.get("text") === "keys";
  let text: ((a: number, w?: number) => string) | undefined;
  if (!keys && /\.(vtt|srt|lrc)$/.test(rest)) {
    if (!TEXT) {
      const f = await env.ASSETS.fetch(new URL("/timings/text/quran-uthmani.txt", request.url).toString());
      TEXT = tanzilWords(await f.text());
    }
    const S = TEXT[t.surah];
    text = (a, w) => (w ? S[a]?.[w - 1] ?? `${t.surah}:${a}:${w}` : (S[a] || []).join(" "));
  }
  const fname = `${id}-${String(t.surah).padStart(3, "0")}`;
  const dl = (body: string, type: string, ext: string) => new Response(body, {
    headers: { ...headers(type), "content-disposition": `inline; filename="${fname}${ext}"` },
  });
  switch (rest) {
    case "words.vtt": case "ayahs.vtt": {
      let v = toVTT(t, { level: rest.startsWith("words") ? "word" : "ayah", text });
      if (text) v = v.replace("\n\nNOTE ", `\n\nNOTE ${TANZIL_NOTE} `);
      return dl(v, "text/vtt; charset=utf-8", rest.startsWith("words") ? "-words.vtt" : "-ayahs.vtt");
    }
    case "words.srt": case "ayahs.srt":
      return dl(toSRT(t, { level: rest.startsWith("words") ? "word" : "ayah", text }), "application/x-subrip; charset=utf-8", rest.startsWith("words") ? "-words.srt" : "-ayahs.srt");
    case "lyrics.lrc": {
      let l = toLRC(t, { text });
      if (text) l = l.replace("\n", `\n[by:${TANZIL_NOTE}]\n`);
      return dl(l, "text/plain; charset=utf-8", ".lrc");
    }
    case "qf.json":
      return new Response(JSON.stringify(toQF(t)), { headers: headers("application/json; charset=utf-8") });
    case "tanzil.txt":
      return dl(toTanzil(t), "text/plain; charset=utf-8", "-tanzil.txt");
  }
  return notFound(`unknown endpoint ${rest}`);
};
