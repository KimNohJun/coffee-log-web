import assert from "node:assert/strict";
import test from "node:test";
import { roastDay } from "../dates.mjs";

test("로스팅 당일부터 달력 일수를 세고 잘못된 날짜를 거부한다", () => {
  const dates = [
    ["2026-12-03", "2026-12-03"],
    ["2024-02-28", "2024-03-01"],
    ["2026-12-31", "2027-01-01"],
    ["2026-03-07", "2026-03-09"],
    ["2026-12-03", "2026-12-02"],
    ["2026-02-30", "2026-03-03"],
  ];

  assert.deepEqual(dates.map(([roast, brew]) => roastDay(roast, brew)), [
    0, 2, 1, 2, null, null,
  ]);
});
