import assert from "node:assert/strict";
import { test } from "node:test";

import { dutyCardPhones } from "../src/lib/duty-card.ts";

import { cardDate } from "../src/lib/chamber.ts";
import { getCity } from "../src/lib/cities.ts";
import { dutyDateAt, dutyEnd } from "../src/lib/duty.ts";

const first = "TEL:0(242) 111-22-33";
const second = "TEL:0(242) 444-55-66";
const page = (date: string, ...phones: string[]) =>
  [date, "NÖBETÇİ ECZANELER LİSTESİ", ...phones].join("\n");
const dec25 = "25 ARALIK 2026 CUMA";
const dec26 = "26 ARALIK 2026 CUMARTESİ";
const dec27 = "27 ARALIK 2026 PAZAR";
const target = "2026-12-26";

test("reads a single-day card", () => {
  assert.deepEqual(dutyCardPhones([page(dec26, first)], target), ["02421112233"]);
});

test("reads the requested date, not the first page or the whole card", () => {
  const today = page(dec26, first);
  const tomorrow = page(dec27, second);
  for (const pages of [[today, tomorrow], [page(dec25, second), today, tomorrow]]) {
    assert.deepEqual(dutyCardPhones(pages, target), ["02421112233"]);
  }
});

test("combines multiple confirmed pages for one day without duplicate votes", () => {
  assert.deepEqual(
    dutyCardPhones([page(dec26, first), page(dec26, first, second)], target),
    ["02421112233", "02424445566"],
  );
});

test("handles Turkish month names and single-digit days at year rollover", () => {
  const pages = [page("31 ARALIK 2026 PERŞEMBE", first), page("1 OCAK 2027 CUMA", second)];
  assert.deepEqual(dutyCardPhones(pages, "2027-01-01"), ["02424445566"]);
  assert.deepEqual(
    dutyCardPhones([page("3 AĞUSTOS 2026 PAZARTESİ", first).normalize("NFD")], "2026-08-03"),
    ["02421112233"],
  );
});

test("rejects missing or ambiguous dates on pages with phones", () => {
  assert.throws(() => dutyCardPhones([first], target), /Cannot identify one duty date/);
  assert.throws(
    () => dutyCardPhones([page(dec26, first) + "\n" + page(dec27, second)], target),
    /Cannot identify one duty date/,
  );
});

test("rejects a different date or a target page with no phones", () => {
  assert.throws(() => dutyCardPhones([page(dec27, second)], target), /No pharmacy phones/);
  assert.throws(
    () => dutyCardPhones([page(dec26), page(dec27, second)], target),
    /No pharmacy phones/,
  );
});

test("08:00 in Istanbul starts a new shift, including at the year boundary", () => {
  const end = Date.parse("2027-01-01T08:00:00+03:00");
  assert.equal(dutyEnd("2026-12-31"), end);
  assert.equal(dutyDateAt(end - 1), "2026-12-31");
  assert.equal(dutyDateAt(end), "2027-01-01");
});

test("only follow dated PDF redirects within the chamber origin", () => {
  const city = getCity("antalya")!;
  const path = "/Upload/Nobet/20261228-18.pdf?t=123";
  assert.equal(cardDate(path, city), "2026-12-28");
  for (const url of ["https://example.org" + path, "//example.org" + path,
    "/Upload/Nobet/today.pdf", "/Upload/Nobet/20261228-1.pdf", "/other" + path]) {
    assert.throws(() => cardDate(url, city));
  }
});
