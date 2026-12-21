// 301 redirects for the extra domains, keeping the path and query:
//   www.quran.software/x          -> https://quran.software/x
//   qurantimings.com/x (and www)  -> https://quran.software/timings/x
export const onRequest = ({ request }) => {
  const u = new URL(request.url);
  const host = u.hostname.toLowerCase();
  const to = host.endsWith("quran.software")
    ? `https://quran.software${u.pathname}${u.search}`
    : `https://quran.software/timings${u.pathname === "/" ? "/" : u.pathname}${u.search}`;
  return new Response(null, { status: 301, headers: { location: to, "cache-control": "public, max-age=86400" } });
};
