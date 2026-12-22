const DAY_MS = 24 * 60 * 60 * 1000;

/** Duty shifts start at 08:00 in Turkey (UTC+3 all year). */
function dutyStart(dutyDate: string): number {
  return Date.parse(`${dutyDate}T08:00:00+03:00`);
}

/** Date (YYYY-MM-DD) of the duty shift running at `now`. */
export function dutyDateAt(now: number): string {
  // 08:00 in Turkey is 05:00 UTC, so shifting by 5h aligns shifts to UTC days.
  return new Date(now - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Epoch ms when the roster for `dutyDate` stops being current. */
export function dutyEnd(dutyDate: string): number {
  return dutyStart(dutyDate) + DAY_MS;
}
