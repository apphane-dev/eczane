import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { dutyDateAt, dutyEnd } from "../src/lib/duty.ts";

const repo = "apphane-dev/eczane";
const workflow = "update-data.yml";

export function isCurrent(stamp: { end?: number; updatedAt?: string } | null, now: number) {
  const updated = Date.parse(stamp?.updatedAt ?? "");
  return stamp?.end === dutyEnd(dutyDateAt(now)) &&
    Number.isFinite(updated) && dutyDateAt(updated) === dutyDateAt(now);
}

function gh(args: string[]) {
  return execFileSync("gh", [...args, "--repo", repo], {
    encoding: "utf8", timeout: 20_000,
  });
}

export async function refresh(dispatch: boolean, get = fetch, run = gh) {
  const response = await get("https://eczane.apphane.dev/duty.json", {
    cache: "no-store", signal: AbortSignal.timeout(15_000),
  });
  // A transient read failure must not cause repeated deployments.
  if (!response.ok) throw new Error(`Publication check failed: HTTP ${response.status}`);
  const stamp = await response.json();
  if (isCurrent(stamp, Date.now())) return "Current";

  const runs: { status: string }[] = JSON.parse(run([
    "run", "list", "--workflow", workflow, "--branch", "main", "--json", "status",
  ]));
  if (runs.some(r => r.status !== "completed")) return "Update already pending";
  if (!dispatch) return "Would request update";
  run(["workflow", "run", workflow, "--ref", "main"]);
  return "Requested update";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "--check-build") {
    const stamp = JSON.parse(await readFile("dist/duty.json", "utf8"));
    if (!isCurrent(stamp, Date.now())) throw new Error("Build has no current duty list");
  } else {
    console.log(await refresh(process.argv[2] === "--dispatch"));
  }
}
