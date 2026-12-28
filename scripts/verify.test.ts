import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyPages } from "../src/lib/verify.ts";

const center = ["Muratpaşa", "Konyaaltı", "Kepez"];
const districts = [...center, "Alanya", "Manavgat"];
const page = `28 ARALIK 2026 PAZARTESİ
NÖBETÇİ ECZANELER LİSTESİ
0(242) 100-00-00
0(242) 100-00-01`;
const updatedAt = "2026-12-28T05:00:00Z";
const now = Date.parse(updatedAt);

function documentFor(names: string[]) {
  return `<html>${names.map((district, i) => `
    <div class="ilce"><h2 class="ilcebas">${district}</h2>
      <div class="nobetciDiv">
        <div><a>Test</a><a>0242100000${i}</a></div>
        <div><div>Address</div></div>
      </div>
    </div>`).join("")}</html>`;
}

function verify(html: string, time = now) {
  return verifyPages({ html, dutyDate: "2026-12-28", updatedAt }, [page], "Antalya", time);
}

test("a full province list must match more than half of the dated phones", () => {
  const html = documentFor(districts);
  assert.equal(verify(html).pharmacies.length, 5);
  assert.throws(() => verify(html.replace("02421000001", "02429999999")), /matches 1 of 2/);
});

test("matching phones cannot validate a truncated or central-only list", () => {
  assert.throws(() => verify(documentFor(districts).slice(0, -7)), /Incomplete/);
  assert.throws(() => verify(documentFor(center)), /Missing district/);
});

test("reject a matching roster before its shift or if verification crosses rollover", () => {
  const html = documentFor(districts);
  assert.throws(() => verify(html, now - 1), /outside/);
  assert.throws(() => verify(html, now + 86_400_000), /outside/);
});
