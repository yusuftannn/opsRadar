import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deadline, addMissing, taskReport } from "./tasks.js";

test("deadlines exclude resolved and legacy records", () => {
  const today = "2026-12-17";
  assert.equal(deadline({}, today), null);
  assert.equal(deadline({ due: today }, today), "dueToday");
  assert.equal(deadline({ due: "2026-12-16" }, today), "overdue");
  assert.equal(deadline({ due: "2026-12-18" }, today), null);
  assert.equal(deadline({ due: "2026-12-16", status: "resolved" }, today), null);
});

test("queue addition is idempotent and preserves assignments", () => {
  const previous = new Map([[1, { owner: "Ali", note: "OK" }]]);
  const next = addMissing(previous, [1,2,2], id => id, { status: "pending" });
  assert.equal(previous.size, 1);
  assert.equal(next.size, 2);
  assert.deepEqual(next.get(1), previous.get(1));
  assert.equal(next.get(2).status, "pending");
});

test("localized CSV escapes quotes and formula prefixes", () => {
  const t = JSON.parse(readFileSync(new URL("./locales/tr.json", import.meta.url), "utf8"));
  const csv = taskReport([{ order_id: "A", order_date: "2026-01-01", delivery_date: "2026-01-03", risk: .82 }],
    () => ({ status: "pending", owner: "Işıl", note: '=1,"x"' }), t);
  assert.ok(csv.includes('"Işıl"'));
  assert.ok(csv.includes("'=1," + '""x""'));
  assert.ok(!csv.includes("undefined"));
});
