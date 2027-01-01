import { describe, expect, it } from "vitest";

import {
  countByDay,
  dayKey,
  percent,
  startOfRange,
  topValues,
} from "./analytics.js";

const now = new Date("2026-12-06T15:30:00Z");

describe("startOfRange", () => {
  it("starts at midnight, counting today as one of the days", () => {
    const one = startOfRange(1, now);
    const seven = startOfRange(7, now);

    expect(one.toISOString()).toBe("2026-12-06T00:00:00.000Z");
    expect(seven.toISOString()).toBe("2026-11-30T00:00:00.000Z");
  });
});

describe("countByDay", () => {
  it("has one entry per day, oldest first, with zero for quiet days", () => {
    const dates = [
      new Date("2026-12-06T01:00:00Z"),
      new Date("2026-12-06T23:00:00Z"),
      new Date("2026-12-04T10:00:00Z"),
    ];

    const result = countByDay(dates, 3, now);

    expect(result).toEqual([
      { day: "2026-12-04", count: 1 },
      { day: "2026-12-05", count: 0 },
      { day: "2026-12-06", count: 2 },
    ]);
  });

  it("ignores dates outside the range", () => {
    const dates = [new Date("2026-11-01T10:00:00Z")];

    const result = countByDay(dates, 7, now);

    let total = 0;
    for (let i = 0; i < result.length; i++) {
      total = total + result[i].count;
    }
    expect(total).toBe(0);
    expect(result).toHaveLength(7);
    expect(result[6].day).toBe(dayKey(now));
  });
});

describe("topValues", () => {
  it("counts values, most common first, ties in A to Z order", () => {
    const subjects = [
      "Physics",
      "Maths",
      "Physics",
      "Biology",
      "Maths",
      "Physics",
    ];

    const result = topValues(subjects, 2);
    const ties = topValues(["b", "a"], 5);

    expect(result).toEqual([
      { name: "Physics", count: 3 },
      { name: "Maths", count: 2 },
    ]);
    expect(ties).toEqual([
      { name: "a", count: 1 },
      { name: "b", count: 1 },
    ]);
  });
});

describe("percent", () => {
  it("rounds to a whole percent and gives null for nothing", () => {
    expect(percent(2, 3)).toBe(67);
    expect(percent(0, 0)).toBeNull();
  });
});
