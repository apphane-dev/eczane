/** Deletes local scraped data that is not for the current duty shift. */
import { readdir, readFile, unlink } from "node:fs/promises";
import { dutyDateAt } from "../src/lib/duty.ts";

const DATA_DIR = new URL("../src/data/", import.meta.url);

// CI scrapes right before it builds. If the shift ends in between, a flagged
// list is better than deploying an empty page.
if (!process.env.CI) {
  for (const file of await readdir(DATA_DIR)) {
    if (!file.endsWith(".json")) continue;
    const url = new URL(file, DATA_DIR);
    const { dutyDate } = JSON.parse(await readFile(url, "utf8"));
    if (dutyDate === dutyDateAt(Date.now())) continue;
    await unlink(url);
    console.warn(
      `Dropped outdated src/data/${file}. Run: npm run scrape -- ${file.slice(0, -5)}`,
    );
  }
}
