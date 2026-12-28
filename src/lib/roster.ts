import { renderCards } from "./cards";
import { dutyDateAt, dutyEnd } from "./duty";
import { formatUpdatedAt, translations, type Locale } from "./i18n";
import type { CityData } from "./types";

const savedKey = "eczane.antalya.verified";
const retryMs = 60_000;

function current(data: CityData | null): data is CityData {
  return !!data && data.dutyDate === dutyDateAt(Date.now()) &&
    Number.isFinite(Date.parse(data.updatedAt)) &&
    dutyDateAt(Date.parse(data.updatedAt)) === data.dutyDate &&
    Array.isArray(data.pharmacies) && data.pharmacies.length > 0;
}

function saved(): CityData | null {
  try {
    return JSON.parse(localStorage.getItem(savedKey) || "null");
  } catch {
    return null;
  }
}

async function deployed(): Promise<CityData | null> {
  const response = await fetch("/antalya.json", {
    cache: "no-store", signal: AbortSignal.timeout(5000),
  });
  return response.ok ? response.json() : null;
}

async function recover() {
  const response = await fetch("/api/antalya", {
    cache: "no-store", signal: AbortSignal.timeout(35_000),
  });
  if (!response.ok) throw new Error(`Chamber relay HTTP ${response.status}`);
  const body = await response.formData();
  const pdf = body.get("pdf");
  const html = body.get("html");
  const dutyDate = body.get("dutyDate");
  const updatedAt = body.get("updatedAt");
  if (!(pdf instanceof Blob) || typeof html !== "string" ||
      dutyDate !== dutyDateAt(Date.now()) || typeof updatedAt !== "string") {
    throw new Error("Missing current duty documents");
  }
  const { verifyRoster } = await import("./verify");
  return verifyRoster({ pdf: await pdf.arrayBuffer(), html, dutyDate, updatedAt }, "Antalya");
}

export function watchDuty(locale: Locale, onShow: () => void, onHide: () => void) {
  const t = translations[locale];
  const meta = document.querySelector<HTMLElement>(".site-header__meta")!;
  const notice = document.getElementById("stale-notice")!;
  const toolbar = document.querySelector<HTMLElement>(".toolbar")!;
  const main = document.querySelector("main")!;
  let active: CityData | null = null;
  let lifetime: AbortController;
  let pending = false;
  let revalidate = false;
  let timer: number;

  function show(data: CityData) {
    const points = renderCards(data.pharmacies, t);
    const count = document.createElement("strong");
    count.textContent = t.onDutyCount(data.pharmacies.length);
    meta.replaceChildren(count, ` · ${t.lastUpdated}: ${formatUpdatedAt(data.updatedAt, locale)}`);
    onShow();
    active = data;
    clearTimeout(timer);
    timer = window.setTimeout(check, dutyEnd(data.dutyDate) - Date.now());
    notice.hidden = true;
    toolbar.hidden = main.hidden = meta.hidden = false;
    lifetime = new AbortController();
    const { signal } = lifetime;
    import("./map").then(({ mountMap }) => {
      if (!signal.aborted) mountMap(points, signal);
    }).catch(console.warn);
  }

  function expire() {
    active = null;
    toolbar.hidden = main.hidden = meta.hidden = true;
    notice.hidden = false;
    lifetime.abort();
    onHide();
    for (const id of ["grouped", "map-cards", "map-status", "nearest-count"]) {
      document.getElementById(id)!.replaceChildren();
    }
    meta.replaceChildren();
  }

  async function refresh() {
    const local = saved();
    if (!active && current(local)) {
      try { show(local); } catch (error) { console.warn(error); }
    }
    const snapshot = await deployed().catch(() => null);
    if (active && !current(active)) expire();
    if (active && (!current(snapshot) || snapshot.updatedAt <= active.updatedAt)) return;
    const data = current(snapshot) ? snapshot : await recover();
    if (!current(data)) return;
    if (active) expire();
    show(data);
    try { localStorage.setItem(savedKey, JSON.stringify(data)); } catch {}
  }

  async function check(event?: Event) {
    if (event?.type === "online") revalidate = true;
    if (active && !current(active)) expire();
    if (pending) return;
    pending = true;
    try {
      if (!active || revalidate) {
        revalidate = false;
        await refresh();
      }
    } catch (error) {
      console.warn("Duty refresh failed", error);
    } finally {
      pending = false;
      clearTimeout(timer);
      const delay = revalidate ? 0 : active ? dutyEnd(active.dutyDate) - Date.now() : retryMs;
      timer = window.setTimeout(check, Math.max(0, Math.min(delay, retryMs)));
    }
  }

  // A suspended tab can receive a tap before its overdue timer runs.
  function guard(event: Event) {
    if (active && current(active)) return;
    if (!(event.target instanceof Element) ||
        !event.target.closest("main, .toolbar, #directions-dialog")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    check();
  }
  for (const event of ["click", "auxclick", "contextmenu", "keydown"]) {
    document.addEventListener(event, guard, true);
  }
  for (const event of ["pageshow", "online", "focus"]) window.addEventListener(event, check);
  document.addEventListener("visibilitychange", check);
  check();
}
