import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

// maplibre-gl v6 is ESM-only: under a bundler the worker URL must be wired
// up once (?worker&url emits a self-contained chunk; plain ?url does not).
maplibregl.setWorkerUrl(workerUrl);

interface Point {
  name: string;
  address: string;
  phone: string | null;
  lat: number;
  lng: number;
}

export function mountMap(points: Point[], signal: AbortSignal) {
  const el = document.getElementById("map");
  const shell = document.querySelector<HTMLElement>(".map-shell");
  const cardsEl = document.getElementById("map-cards")!;
  const statusEl = document.getElementById("map-status");
  if (!el || !shell || !cardsEl) {
    throw new Error("Map container missing");
  }

  const intlLocale = shell.dataset.intlLocale || "en";
  const distanceSuffix = shell.dataset.distanceSuffix || "";
  const selectedTpl = shell.dataset.selectedTpl || "%NAME%";

  const kmFmt = new Intl.NumberFormat(intlLocale, {
    style: "unit",
    unit: "kilometer",
    maximumFractionDigits: 1,
  });

  function haversineKm(
    lat1: number,
    lon1: number,
    lat2: number,
    lon2: number,
  ): number {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // The horizontal carousel (mobile) selects on swipe; the vertical sidebar
  // (desktop, ≥820px) selects only on explicit click/focus.
  const desktopMq = window.matchMedia("(min-width: 820px)");
  const darkMq = window.matchMedia("(prefers-color-scheme: dark)");
  const mapStyle = () =>
    `https://tiles.openfreemap.org/styles/${darkMq.matches ? "fiord" : "liberty"}`;

  const map = new maplibregl.Map({
    container: el,
    style: mapStyle(),
    center: [30.7, 36.88],
    zoom: 10,
    attributionControl: false,
  });
  darkMq.addEventListener("change", () => map.setStyle(mapStyle()), { signal });

  // The carousel covers the bottom edge on mobile.
  map.addControl(
    new maplibregl.AttributionControl({ compact: true }),
    "top-left",
  );

  map.addControl(
    new maplibregl.NavigationControl({ showCompass: false }),
    "top-right",
  );
  // One-shot geolocation: show the user's dot and accuracy circle once, sort
  // cards by distance, and fly to the nearest — then stop. We deliberately do
  // NOT use trackUserLocation: with tracking on, the first fix enters the
  // ACTIVE_LOCK state and MapLibre recenters the camera on the user on every
  // subsequent GPS sample, which fights our card flyTo (the dot snaps back to
  // the user ~1s after each swipe). One-shot mode uses getCurrentPosition, so
  // the camera is ours to pan freely afterward. The dot stays on the map
  // because showUserLocation keeps the marker alive.
  const geolocate = new maplibregl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true },
    trackUserLocation: false,
    showUserLocation: true,
  });
  map.addControl(geolocate, "top-right");

  interface Entry {
    card: HTMLElement;
    marker: maplibregl.Marker;
    lng: number;
    lat: number;
    name: string;
  }
  const entries: Entry[] = [];
  const cards = Array.from(cardsEl.querySelectorAll<HTMLElement>(".mapcard"));
  // Remember the original (list-order) card sequence so nearest mode can be
  // reverted exactly when the user leaves it.
  const originalCardOrder = cards.slice();

  // Shared nearest-mode state. `pendingNearest` holds coordinates that arrived
  // (e.g. from the list's find-me button) before the markers finished loading.
  let mapNearestActive = false;
  let pendingNearest: { lat: number; lng: number } | null = null;

  let activeIdx = -1;

  function flyToActive(duration: number) {
    const { lng, lat } = entries[activeIdx];
    map.flyTo({
      center: [lng, lat],
      zoom: Math.max(map.getZoom(), 14),
      duration,
    });
  }

  function setActive(
    idx: number,
    opts: { scroll?: boolean; fly?: boolean } = {},
  ) {
    if (idx < 0 || idx >= entries.length) return;
    const changed = idx !== activeIdx;
    if (activeIdx >= 0 && activeIdx !== idx) {
      const prev = entries[activeIdx];
      prev.card.setAttribute("aria-selected", "false");
      prev.card.classList.remove("mapcard--active");
      prev.marker.getElement().classList.remove("map-marker--active");
    }
    activeIdx = idx;
    const cur = entries[idx];
    cur.card.setAttribute("aria-selected", "true");
    cur.card.classList.add("mapcard--active");
    cur.marker.getElement().classList.add("map-marker--active");

    if (opts.scroll) {
      cur.card.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    }
    if (opts.fly) {
      flyToActive(600);
    }
    if (changed && statusEl) {
      statusEl.textContent = selectedTpl.replace("%NAME%", cur.name);
    }
  }

  // Reorder cards nearest-first, fill in distances, and select the closest.
  // Does not re-broadcast; callers decide whether to notify the list view.
  function applyNearest(lat: number, lng: number) {
    if (entries.length === 0) {
      pendingNearest = { lat, lng };
      return;
    }
    const ranked = entries
      .map((entry) => ({
        entry,
        d: haversineKm(lat, lng, entry.lat, entry.lng),
      }))
      .sort((a, b) => a.d - b.d);

    for (const { entry, d } of ranked) {
      const row = entry.card.querySelector<HTMLElement>(".mapcard__distance");
      const val = entry.card.querySelector<HTMLElement>(
        ".mapcard__distance-value",
      );
      if (row && val) {
        val.textContent = `${kmFmt.format(d)} ${distanceSuffix}`;
        row.hidden = false;
      }
      cardsEl.appendChild(entry.card);
    }

    mapNearestActive = true;
    if (ranked[0]) {
      const idx = entries.indexOf(ranked[0].entry);
      setActive(idx, { fly: true });
      // Instant: the carousel stays snapped to its old card after a reorder,
      // and a slow scroll would let scrollend select that one.
      ranked[0].entry.card.scrollIntoView({
        behavior: "instant",
        inline: "center",
        block: "nearest",
      });
    }
  }

  // Restore the original list order and hide the distance rows.
  function resetNearest() {
    for (const card of originalCardOrder) {
      const row = card.querySelector<HTMLElement>(".mapcard__distance");
      if (row) row.hidden = true;
      cardsEl.appendChild(card);
    }
    mapNearestActive = false;
    pendingNearest = null;
  }

  // Mirror nearest mode toggled from the list's find-me button. Ignore our own
  // broadcasts (source "map") to avoid a feedback loop.
  window.addEventListener("nearest:sync", (ev) => {
    const d = (ev as CustomEvent).detail as {
      active: boolean;
      lat?: number;
      lng?: number;
      source: string;
    };
    if (d.source === "map") return;
    if (d.active && d.lat != null && d.lng != null) {
      applyNearest(d.lat, d.lng);
    } else if (!d.active) {
      resetNearest();
    }
  }, { signal });

  // White cross on a red pin, the same mark as the header sign.
  const pinSvg =
    '<svg viewBox="0 0 28 36" aria-hidden="true">' +
    '<path d="M14 1C6.8 1 1 6.7 1 13.8 1 23 14 35 14 35s13-12 13-21.2C27 6.7 21.2 1 14 1Z" stroke="#fff" stroke-width="1.5"/>' +
    '<path d="M14 8v12M8 14h12" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>' +
    "</svg>";

  const bounds = new maplibregl.LngLatBounds();
  let fitted = false;

  // The map starts in a hidden view with no size, so the overview waits until
  // the map is on screen.
  function layoutMap() {
    if (!el!.offsetWidth) return;
    map.resize();
    // Center on the part of the map the carousel leaves free. Setting the
    // padding stops a running flight, so do it only when it changes.
    const overlaid = getComputedStyle(cardsEl!).position === "absolute";
    const bottom = overlaid ? cardsEl!.offsetHeight : 0;
    if (map.getPadding().bottom !== bottom) {
      map.setPadding({ top: 0, right: 0, bottom, left: 0 });
      if (activeIdx >= 0) flyToActive(600);
    }
    if (fitted || bounds.isEmpty()) return;
    fitted = true;
    if (activeIdx < 0) {
      map.fitBounds(bounds, {
        padding: { top: 60, right: 40, bottom: 30, left: 40 },
        maxZoom: 14,
        duration: 0,
      });
    }
  }

  map.on("load", () => {
    points.forEach((p, i) => {
      const pin = document.createElement("div");
      pin.className = "map-marker";
      pin.innerHTML = pinSvg;
      const marker = new maplibregl.Marker({ element: pin, anchor: "bottom" })
        .setLngLat([p.lng, p.lat])
        .addTo(map);
      const card = cards[i];
      const mEl = marker.getElement();
      mEl.setAttribute("aria-label", p.name);
      mEl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        setActive(i, { scroll: true, fly: true });
      });
      entries.push({ card, marker, lng: p.lng, lat: p.lat, name: p.name });
      bounds.extend([p.lng, p.lat]);
    });

    layoutMap();

    // Apply nearest ordering requested before the markers were ready.
    if (pendingNearest) {
      const { lat, lng } = pendingNearest;
      pendingNearest = null;
      applyNearest(lat, lng);
    }
  });

  // Card interactions: click/focus/keyboard select and sync the map.
  cards.forEach((card, i) => {
    card.addEventListener("click", (ev) => {
      // Let action links/buttons (call/directions) behave normally.
      if ((ev.target as HTMLElement).closest("a, button")) return;
      setActive(i, { scroll: true, fly: true });
    });
    card.addEventListener("focus", () => setActive(i, { fly: true }));
    card.addEventListener("keydown", (ev) => {
      const k = (ev as KeyboardEvent).key;
      if (k === "Enter" || k === " ") {
        // Let nested action buttons/links handle their own activation.
        if ((ev.target as HTMLElement).closest("a, button")) return;
        ev.preventDefault();
        setActive(i, { scroll: true, fly: true });
      } else if (k === "ArrowRight" || k === "ArrowDown") {
        ev.preventDefault();
        const n = entries[i + 1] ? i + 1 : i;
        entries[n]?.card.focus();
      } else if (k === "ArrowLeft" || k === "ArrowUp") {
        ev.preventDefault();
        const n = entries[i - 1] ? i - 1 : i;
        entries[n]?.card.focus();
      }
    });
  });

  // On the mobile horizontal carousel, swiping settles on a card and flies the
  // map to it. We react only once the scroll comes to rest — that's the card
  // the user meant — so a programmatic scrollIntoView (which also fires the
  // settled position) just re-selects the already-active card, a harmless no-op.
  // The desktop vertical sidebar ignores this and selects on click/focus only.
  function syncActiveToScrollPosition() {
    if (desktopMq.matches) return;
    const r = cardsEl.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let best = -1;
    let bestDist = Infinity;
    entries.forEach((e, i) => {
      const cr = e.card.getBoundingClientRect();
      const d = Math.hypot(
        cr.left + cr.width / 2 - cx,
        cr.top + cr.height / 2 - cy,
      );
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    if (best >= 0 && best !== activeIdx) setActive(best, { fly: true });
  }

  cardsEl.addEventListener("scrollend", syncActiveToScrollPosition, { signal });

  // Fallback for browsers without scrollend support.
  if (!("onscrollend" in window)) {
    let scrollTimeout: number | undefined;
    cardsEl.addEventListener("scroll", () => {
      if (scrollTimeout !== undefined) {
        window.clearTimeout(scrollTimeout);
      }
      scrollTimeout = window.setTimeout(() => {
        syncActiveToScrollPosition();
      }, 120);
    }, { signal });
    signal.addEventListener("abort", () => clearTimeout(scrollTimeout));
  }

  // When the user shares location via the map's own control, reorder cards by
  // distance, fly to the nearest one, and tell the list view so nearest mode
  // stays in sync across tabs. In one-shot mode `geolocate` fires exactly once
  // per tap, so no re-entrancy guard is needed.
  geolocate.on("geolocate", (e: { coords: GeolocationCoordinates }) => {
    if (signal.aborted) return;
    const { latitude, longitude } = e.coords;
    applyNearest(latitude, longitude);
    window.dispatchEvent(
      new CustomEvent("nearest:sync", {
        detail: { active: true, lat: latitude, lng: longitude, source: "map" },
      }),
    );
  });

  // Recompute size when the map view becomes visible.
  window.addEventListener("resize", layoutMap, { signal });
  // Distances can add a line to the cards.
  const observer = new ResizeObserver(layoutMap);
  observer.observe(cardsEl);
  signal.addEventListener("abort", () => {
    observer.disconnect();
    map.remove();
  });
}
