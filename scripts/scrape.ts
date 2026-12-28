import { fetchSources } from "../src/lib/chamber.ts";
import { verifyRoster } from "../src/lib/verify.ts";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { type CityDefinition, getCity } from "../src/lib/cities.ts";
import type { CityData } from "../src/lib/types.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../src/data");

const ATTEMPTS = 10;
const RETRY_DELAY_MS = 60_000;

async function scrapeCity(city: CityDefinition): Promise<CityData> {
  const data = await verifyRoster(await fetchSources(city), city.name);
  const { pharmacies, dutyDate } = data;
  const withCoords = pharmacies.filter((p) => p.coordinates !== null).length;
  console.log(
    `Parsed ${pharmacies.length} pharmacies (${withCoords} with coordinates) across ${
      new Set(pharmacies.map((p) => p.district)).size
    } districts, on duty ${dutyDate}.`,
  );

  return data;
}

async function scrapeWithRetry(city: CityDefinition): Promise<CityData> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await scrapeCity(city);
    } catch (err) {
      if (attempt === ATTEMPTS) throw err;
      console.warn(`Attempt ${attempt}/${ATTEMPTS} failed: ${err}`);
      await sleep(RETRY_DELAY_MS);
    }
  }
}

async function main() {
  const slug = process.argv[2];
  if (!slug) {
    console.error("Usage: npm run scrape -- <city-slug>");
    console.error(
      `Known cities: ${(await import("../src/lib/cities.ts")).cities
        .map((c) => c.slug)
        .join(", ")}`,
    );
    process.exit(1);
  }

  const city = getCity(slug);
  if (!city) {
    console.error(`Unknown city slug: "${slug}"`);
    process.exit(1);
  }

  const cityData = await scrapeWithRetry(city);

  await mkdir(DATA_DIR, { recursive: true });
  const outPath = path.join(DATA_DIR, `${city.slug}.json`);
  await writeFile(outPath, JSON.stringify(cityData, null, 2) + "\n", "utf8");
  console.log(`Wrote ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
