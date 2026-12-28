import type { CityData } from "../lib/types";

const files = import.meta.glob<{ default: CityData }>("../data/*.json", { eager: true });

export function GET() {
  return Response.json(files["../data/antalya.json"]?.default ?? null);
}
