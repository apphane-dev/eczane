import type { CityDefinition } from "./cities.ts";
import { dutyDateAt } from "./duty.ts";

async function request(url: string) {
  return fetch(url, {
    redirect: "manual",
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36" },
    signal: AbortSignal.timeout(15_000),
  });
}

export function cardDate(location: string, city: CityDefinition) {
  const url = new URL(location, city.dutyCardUrl);
  const match = url.pathname.match(/^\/Upload\/Nobet\/(\d{4})(\d{2})(\d{2})-(\d+)\.pdf$/);
  const source = new URL(city.dutyCardUrl);
  if (!match || url.origin !== source.origin || url.username || url.password ||
      match[4] !== source.searchParams.get("bolgeIdleri")) {
    throw new Error("Unexpected chamber duty card URL");
  }
  return match.slice(1, 4).join("-");
}

export async function fetchSources(city: CityDefinition) {
  const redirect = await request(city.dutyCardUrl);
  const location = redirect.headers.get("location");
  if (redirect.status < 300 || redirect.status >= 400 || !location) {
    throw new Error(`Missing duty card redirect (HTTP ${redirect.status})`);
  }
  const dutyDate = cardDate(location, city);
  const expected = dutyDateAt(Date.now());
  if (dutyDate !== expected) {
    throw new Error(`The chamber lists duty for ${dutyDate}, expected ${expected}.`);
  }

  const [card, list] = await Promise.all([
    request(new URL(location, city.dutyCardUrl).href),
    request(city.sourceUrl),
  ]);
  if (!card.ok || !list.ok) {
    throw new Error(`Chamber HTTP status: card ${card.status}, list ${list.status}`);
  }
  const [pdf, html] = await Promise.all([card.arrayBuffer(), list.text()]);
  return { dutyDate, pdf, html, updatedAt: new Date().toISOString() };
}
