export interface CityDefinition {
  /** URL-safe identifier, also used as the data file name (src/data/<slug>.json). */
  slug: string;
  /** Display name of the province. */
  name: string;
  /** Source page to scrape for on-duty pharmacy listings. */
  sourceUrl: string;
  /**
   * URL that redirects to the chamber's current duty card, whose file name
   * starts with the duty date (/Upload/Nobet/YYYYMMDD-<region>.pdf).
   */
  dutyCardUrl: string;
}

export const cities: CityDefinition[] = [
  {
    slug: "antalya",
    name: "Antalya",
    sourceUrl: "https://www.antalyaeo.org.tr/tr/nobetci-eczaneler",
    dutyCardUrl: "https://www.antalyaeo.org.tr/tr/nobetyazdir?bolgeIdleri=18",
  },
];

export function getCity(slug: string): CityDefinition | undefined {
  return cities.find((city) => city.slug === slug);
}
