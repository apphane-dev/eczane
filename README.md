# Nöbetçi Eczane

Find the closest pharmacy open after hours in Antalya. The site lists today's
on-duty (nöbetçi) pharmacies on a map and sorts them by distance from you. The
Antalya Chamber of Pharmacists publishes the same roster as a Turkish-only list
grouped by district. This site adds the map, the distance sort, and English,
Russian and German.

**Live at [eczane.apphane.dev](https://eczane.apphane.dev).**

- **Nearest first.** One tap sorts the province's on-duty pharmacies by
  distance from your location.
- **Map or list.** Pins on a MapLibre map, or a list grouped by district.
- **One-tap actions.** Call, WhatsApp (mobile numbers), or directions in Google
  Maps, Yandex Maps or OpenStreetMap.
- **Four languages.** Turkish, English, Russian, German. Pharmacy names and
  addresses stay as the chamber publishes them.
- Duty changes at 08:00 Turkey time. The app removes expired lists and links
  to the chamber until it can verify the current shift.
- The installed app can show a verified list offline until the shift ends.
  The map needs a connection.

<p>
  <img src="docs/screenshot-list.webp" width="300" alt="List view: on-duty pharmacies grouped by district, each with a call button and a directions button">
  <img src="docs/screenshot-map.webp" width="300" alt="Map view: pharmacy pins along the Antalya coast, with a swipeable pharmacy card at the bottom">
</p>

[Run locally](#run-locally) · [How it works](#how-it-works) ·
[Deployment](#deployment) · [Adding a province](#adding-a-province)

---

## Run locally

Requires Node.js 22.12 or newer.

```sh
git clone https://github.com/apphane-dev/eczane.git
cd eczane
npm ci
npm run scrape -- antalya   # writes src/data/antalya.json
npm run dev                 # http://localhost:4321/antalya
```

The dev server serves the local snapshot. Outside CI, the dev and build
commands discard data from other shifts. To test live recovery, run
`npm run build` after scraping. Then run
`npx wrangler@4 pages dev dist --ip 127.0.0.1 --port 8791` from the repository root.
Run `npm run test:browser` in another terminal with Chromium installed for
Playwright. The live test needs access to the chamber. `npm test` runs offline.

With [mise](https://mise.jdx.dev), `mise run dev` first runs `npm ci` if
`node_modules` is missing or older than `package-lock.json`.

| Command                    | Action                                              |
| :------------------------- | :-------------------------------------------------- |
| `npm run scrape -- <slug>` | Scrape a province into `src/data/<slug>.json`       |
| `npm run dev`              | Start the dev server                                |
| `npm run build`            | Build the static site into `dist/`                  |
| `npm run preview`          | Serve `dist/` locally                               |

---

## How it works

The scraper checks the chamber's PDF redirect, region and dated page headings.
A strict majority of distinct phone numbers on the current central duty card
must appear in the province list. The verifier checks the HTML ending and
requires Muratpaşa, Konyaaltı, Kepez, Alanya and Manavgat. The build retries a
failed scrape every minute for up to ten attempts.

The browser checks the shift before showing a saved list or the deployed
`/antalya.json`. If neither is current, it requests `/api/antalya`. This Pages
Function fetches the two chamber documents and caches them for one minute
per shift at each edge location. The browser loads the PDF reader on demand
and runs the same verifier as the scraper. It retries every minute while
data is unavailable and checks again on reconnect. Without JavaScript the
page shows the chamber link.

```
scripts/
  scrape.ts         scraper, one province per run
  drop-outdated.ts  deletes local data from other shifts
src/
  data/             scraped JSON, git-ignored
  lib/
    cities.ts       province registry: slug, name, source URL
    duty.ts         08:00 shift boundaries
    types.ts        Pharmacy / CityData shape shared by scraper and UI
    i18n.ts         UI strings for tr, en, ru, de
    pharmacy.ts     phone formatting, call/WhatsApp/directions links
  components/       CityPage, PharmacyCard, MapView
  pages/            antalya.astro, plus en/, ru/, de/ copies
public/             icons, PWA manifest, service worker (sw.js)
```

Both deployment workflows run from the repository root so the CLI bundles
`functions/api/antalya.ts` with the site. No storage binding is required.

---

## Deployment

Two GitHub Actions workflows scrape, build, and deploy `dist/` to the
Cloudflare Pages project `eczane` with `wrangler`:

| Workflow          | Trigger (Turkey time)                                       |
| :---------------- | :---------------------------------------------------------- |
| `deploy.yml`      | push to `main`, manual                                      |
| `update-data.yml` | every 10 minutes 08:01–08:51, hourly 09:10–13:10, manual    |

Both share the `prod-deploy` concurrency group, so a push deploy queues behind
a running data deploy instead of racing it. They need the
`CLOUDFLARE_API_TOKEN` secret and the `CLOUDFLARE_ACCOUNT_ID` repository
variable.

> **Never commit scraped data.** `src/data/*.json` is git-ignored on purpose.
> Rosters change daily, and a committed snapshot ships to production whenever a
> build runs before the scraper.

---

## Adding a province

The source checks and site routes are specific to Antalya.

1. Add an entry to `src/lib/cities.ts` with a `slug`, a display `name`, and the
   province's on-duty pharmacy page URL, and a `dutyCardUrl` that redirects to
   a PDF card named by duty date.
2. Run `npm run scrape -- <slug>`. It exits with an error if it parses zero
   pharmacies. Adapt the district checks and selectors in `src/lib/verify.ts` (`.ilce`,
   `.ilcebas`, `.nobetciDiv`) to the new page's markup and rerun.
3. Check the scraper's summary line: a plausible pharmacy count, with
   coordinates on most of them.

Update the page and function routes, `src/lib/roster.ts`, `src/lib/i18n.ts`
and the precache list in `public/sw.js`. Once the site renders the province, add
`npm run scrape -- <slug>` to both workflows.
