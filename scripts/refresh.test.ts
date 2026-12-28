import assert from "node:assert/strict";
import { test } from "node:test";
import { isCurrent, refresh } from "../ops/refresh.mts";
import { dutyDateAt, dutyEnd } from "../src/lib/duty.ts";

test("the published shift must include both the build time and the current time", () => {
  const end = Date.parse("2027-01-01T05:00:00Z");
  const stamp = { end, updatedAt: "2026-12-31T12:00:00Z" };
  assert.ok(isCurrent(stamp, end - 1));
  assert.ok(!isCurrent(stamp, end));
  assert.ok(!isCurrent(stamp, end - 86_400_001));
  assert.ok(!isCurrent({ ...stamp, updatedAt: "2026-12-30T12:00:00Z" }, end - 1));
});

test("request the existing workflow only when stale and idle", async () => {
  const calls: string[][] = [];
  let status = "completed";
  const run = (args: string[]) => {
    calls.push(args);
    return JSON.stringify([{ status }]);
  };
  const stale = async () => Response.json({ end: 0 });
  const live = async () => Response.json({
    end: dutyEnd(dutyDateAt(Date.now())), updatedAt: new Date().toISOString(),
  });
  await refresh(true, live, run);
  await assert.rejects(refresh(true, async () => new Response(null, {status: 503}), run));
  assert.deepEqual(calls, []);
  await refresh(false, stale, run);
  for (status of ["queued", "in_progress", "waiting"]) await refresh(true, stale, run);
  assert.ok(calls.every(call => call[0] === "run"));
  status = "completed";
  await refresh(true, stale, run);
  assert.deepEqual(calls.at(-1), ["workflow", "run", "update-data.yml", "--ref", "main"]);
});
