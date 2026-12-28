import * as cheerio from "cheerio/slim";
import { extractText } from "unpdf";
import { dutyDateAt } from "./duty.ts";
import type { CityData, Pharmacy } from "./types.ts";
import { dutyCardPhones } from "./duty-card.ts";
import type { fetchSources } from "./chamber.ts";

const GOOGLE_MAPS_COORDS_RE =
  /maps\.google\.com\/maps\?q=([\d.-]+),([\d.-]+)/;

function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^0-9]/g, "");
  return digits.length > 0 ? digits : null;
}

function parseCoordinates(
  href: string | undefined,
): { lat: number; lng: number } | null {
  if (!href) return null;
  const match = href.match(GOOGLE_MAPS_COORDS_RE);
  if (!match) return null;
  const lat = Number.parseFloat(match[1]);
  const lng = Number.parseFloat(match[2]);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
  return { lat, lng };
}

function parsePharmacies(html: string, province: string): Pharmacy[] {
  if (!/<\/html>\s*$/i.test(html)) throw new Error("Incomplete chamber document");
  const $ = cheerio.load(html);
  const pharmacies: Pharmacy[] = [];

  $(".ilce").each((_, ilceEl) => {
    const district = $(ilceEl).find(".ilcebas").first().text().trim();

    $(ilceEl)
      .find(".nobetciDiv")
      .each((_, card) => {
        const $card = $(card);

        // Each .nobetciDiv has exactly two direct child <div> columns: a
        // name/phone column followed by an address column. We navigate via
        // .children("div") (direct children only) rather than cheerio's
        // .find("div:first-child > div ...", which matches :first-child /
        // :last-child anywhere in the subtree -- not just among the card's
        // direct children -- and on some cards ends up pulling the address
        // out of the name/phone column instead.
        const columns = $card.children("div");
        const nameColumn = columns.first();
        const addressColumn = columns.last();

        const name = nameColumn.find("a").first().text().trim();

        const rawPhone = nameColumn.find("a").last().text().trim();
        const phone = rawPhone ? normalizePhone(rawPhone) : null;

        const addressContainer = addressColumn.children("div").first();
        let address = addressContainer.text().trim();

        const href = addressContainer.find("a").first().attr("href");
        const coordinates = parseCoordinates(href);

        // Guard against the address column collapsing back into the
        // name/phone content (e.g. malformed markup on a card): if what we
        // extracted looks like the name+phone pair rather than a street
        // address, fall back to the raw address column text, and failing
        // that, an explicit placeholder rather than an empty string.
        const looksLikeNamePhone =
          address.length === 0 ||
          (name.length > 0 &&
            address.includes(name) &&
            rawPhone.length > 0 &&
            address.includes(rawPhone));
        if (looksLikeNamePhone) {
          const fallback = addressColumn.text().trim();
          address =
            fallback.length > 0 && fallback !== `${name}\n${rawPhone}`
              ? fallback
              : "Adres bilgisi bulunamadı";
        }

        if (!name || !district) throw new Error("Incomplete pharmacy card");

        pharmacies.push({
          name,
          address,
          phone,
          province,
          district,
          coordinates,
        });
      });
  });

  // The PDF covers central Antalya only. A matching city centre alone
  // cannot establish that the province list arrived intact.
  const districts = new Set(pharmacies.map(p => p.district));
  for (const district of ["Muratpaşa", "Konyaaltı", "Kepez", "Alanya", "Manavgat"]) {
    if (!districts.has(district)) throw new Error(`Missing district: ${district}`);
  }
  return pharmacies;
}

export async function verifyRoster(
  { dutyDate, pdf, html, updatedAt }: Awaited<ReturnType<typeof fetchSources>>,
  province: string,
): Promise<CityData> {
  const { text: pages } = await extractText(new Uint8Array(pdf), { mergePages: false });
  return verifyPages({ dutyDate, html, updatedAt }, pages, province, Date.now());
}

export function verifyPages(
  { dutyDate, html, updatedAt }: Omit<Awaited<ReturnType<typeof fetchSources>>, "pdf">,
  pages: string[],
  province: string,
  now: number,
): CityData {
  const phones = dutyCardPhones(pages, dutyDate);
  const pharmacies = parsePharmacies(html, province);
  // The card covers central districts. Allow late edits only while a
  // strict majority of its distinct phones still appears in the HTML.
  const listed = new Set(pharmacies.map((p) => p.phone));
  const matched = phones.filter((phone) => listed.has(phone)).length;
  if (matched * 2 <= phones.length) {
    throw new Error(
      `The list matches ${matched} of ${phones.length} phones on the ${dutyDate} duty card.`,
    );
  }

  if (dutyDate !== dutyDateAt(now) || dutyDate !== dutyDateAt(Date.parse(updatedAt))) {
    throw new Error("Duty card is outside the current shift");
  }
  return { province, updatedAt, dutyDate, pharmacies };
}
