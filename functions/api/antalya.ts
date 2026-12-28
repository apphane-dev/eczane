import { fetchSources } from "../../src/lib/chamber";
import { getCity } from "../../src/lib/cities";
import { dutyDateAt } from "../../src/lib/duty";

// Share the two documents across visitors at this edge. Only the client or
// build scraper can turn them into a roster after checking the PDF contents.
export async function onRequestGet({ request }: { request: Request }) {
  const cache = (caches as CacheStorage & { default: Cache }).default;
  const shift = dutyDateAt(Date.now());
  const key = new URL(`/api/antalya?shift=${shift}`, request.url).href;
  const hit = await cache.match(key);
  if (hit) return hit;

  try {
    const { pdf, html, updatedAt, dutyDate } = await fetchSources(getCity("antalya")!);
    const body = new FormData();
    body.set("pdf", new Blob([pdf], { type: "application/pdf" }), "card.pdf");
    body.set("html", html);
    body.set("updatedAt", updatedAt);
    body.set("dutyDate", dutyDate);
    const result = new Response(body, {
      headers: { "Cache-Control": "public, max-age=0, s-maxage=60" },
    });
    await cache.put(key, result.clone()).catch(console.warn);
    return result;
  } catch (error) {
    console.warn(error);
    return new Response("Duty data unavailable", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
