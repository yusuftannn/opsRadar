import test from "node:test";
import assert from "node:assert/strict";
import { cheapestThreshold } from "./cost.js";

const trials = [
  { percent: 65, missed: 2, false_alarms: 0 },
  { percent: 25, missed: 0, false_alarms: 4 },
];
test("costs change the recommended threshold and ties favor fewer misses", () => {
  assert.equal(cheapestThreshold(trials, 1, 1).percent, 65);
  assert.equal(cheapestThreshold(trials, 2, 1).percent, 25);
  assert.equal(cheapestThreshold(trials, 5, 1).cost, 4);
});
test("invalid costs and empty trials produce no suggestion", () => {
  for (const value of [NaN, Infinity, -1, 0, 1e10])
    assert.equal(cheapestThreshold(trials, value, 1), null);
  assert.equal(cheapestThreshold([], 1, 1), null);
});
