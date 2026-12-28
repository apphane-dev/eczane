import { dutyEnd } from "../lib/duty";
import type { CityData } from "../lib/types";

const files = import.meta.glob<{ default: CityData }>("../data/*.json", { eager: true });

export function GET() {
  const data = files["../data/antalya.json"]?.default;
  return Response.json(data?.pharmacies.length
    ? { end: dutyEnd(data.dutyDate), updatedAt: data.updatedAt }
    : { end: 0 });
}
