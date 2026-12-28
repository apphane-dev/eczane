import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

// The first page load has no controlling worker. Include the modules and
// styles referenced by the HTML, leaving map and PDF code on demand.
const page = await readFile("dist/antalya/index.html", "utf8");
const assets = [...page.matchAll(/(?:src|href)="(\/_astro\/[^"]+)"/g)].map(m => m[1]);
if (!assets.some(file => file.endsWith(".js"))) throw new Error("Missing city script");
const worker = await readFile("dist/sw.js", "utf8");
const version = createHash("sha256").update(page).update(worker).digest("hex").slice(0, 16);
await writeFile("dist/sw.js", worker
  .replace('"dev"', JSON.stringify(version))
  .replace("/* build assets */", assets.map(file => JSON.stringify(file) + ",").join("\n")));
