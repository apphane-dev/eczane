import {
  formatPhone, googleMapsHref, googleSearchHref, groupByDistrict,
  isMobilePhone, osmHref, telHref, whatsappHref, yandexMapsHref,
} from "./pharmacy";
import type { Pharmacy } from "./types";
import type { Strings } from "./i18n";

function clone(id: string) {
  const template = document.getElementById(id) as HTMLTemplateElement;
  return template.content.firstElementChild!.cloneNode(true) as HTMLElement;
}

function card(p: Pharmacy, t: Strings, mapIndex?: number) {
  const map = mapIndex !== undefined;
  const el = clone(map ? "map-card-template" : "card-template");
  const prefix = map ? ".mapcard" : ".card";
  const { name, address, phone, coordinates } = p;
  el.querySelector(prefix + "__name")!.textContent = name;
  el.querySelector(prefix + "__address")!.textContent = address;
  el.querySelector(prefix + "__district")!.textContent = p.district;
  if (map) {
    el.id = `mapcard-${mapIndex}`;
    el.dataset.idx = String(mapIndex);
  }

  const actions = clone("actions-template");
  const call = actions.querySelector(".card__call")!;
  if (phone) {
    const link = call.querySelector("a")!;
    link.href = telHref(phone);
    link.setAttribute("aria-label", `${t.call}: ${formatPhone(phone)}`);
    link.querySelector(".btn__label")!.textContent = formatPhone(phone);
    const chat = call.querySelector<HTMLAnchorElement>(".btn--icon")!;
    if (isMobilePhone(phone)) chat.href = whatsappHref(phone);
    else chat.remove();
  } else {
    call.replaceChildren();
  }

  const directions = actions.querySelector("button")!;
  const search = actions.querySelector<HTMLAnchorElement>(":scope > a")!;
  if (coordinates) {
    const { lat, lng } = coordinates;
    el.dataset.lat = String(lat);
    el.dataset.lng = String(lng);
    directions.dataset.google = googleMapsHref(lat, lng);
    directions.dataset.yandex = yandexMapsHref(lat, lng);
    directions.dataset.osm = osmHref(lat, lng);
    search.remove();
  } else {
    el.classList.add("card--no-coords");
    directions.remove();
    search.href = googleSearchHref(`${name} ${address}`);
  }
  el.append(actions);
  return el;
}

export function renderCards(pharmacies: Pharmacy[], t: Strings) {
  const list = document.createDocumentFragment();
  const map = document.createDocumentFragment();
  const points = [];
  for (const group of groupByDistrict(pharmacies)) {
    const district = document.createElement("div");
    district.className = "district";
    district.innerHTML = '<div class="district__head"><h2 class="district__name"></h2><span class="district__count"></span></div><div class="cards"></div>';
    district.querySelector("h2")!.textContent = group.district;
    district.querySelector("span")!.textContent = String(group.pharmacies.length);
    for (const p of group.pharmacies) {
      district.querySelector(".cards")!.append(card(p, t));
      if (p.coordinates) {
        map.append(card(p, t, points.length));
        points.push({ ...p, ...p.coordinates });
      }
    }
    list.append(district);
  }
  document.getElementById("grouped")!.replaceChildren(list);
  document.getElementById("map-cards")!.replaceChildren(map);
  return points;
}
