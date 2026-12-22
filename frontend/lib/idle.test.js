import { describe, expect, it } from "vitest";

import { IDLE_DAYS, IDLE_MINUTES, isIdle } from "./idle.js";

const MINUTE = 60_000;

describe("idle logout", () => {
  it("is idle only after more than the limit", () => {
    const now = 10_000_000;

    expect(isIdle(now, now, 30)).toBe(false);
    expect(isIdle(now - 29 * MINUTE, now, 30)).toBe(false);
    expect(isIdle(now - 30 * MINUTE, now, 30)).toBe(false);
    expect(isIdle(now - 30 * MINUTE - 1, now, 30)).toBe(true);
    expect(isIdle(now - 5 * 60 * MINUTE, now, 30)).toBe(true);
  });

  it("waits 7 days by default", () => {
    expect(IDLE_DAYS).toBe(7);
    expect(IDLE_MINUTES).toBe(7 * 24 * 60);
  });

  it("with the default, 6 days is fine and a little over 7 days is idle", () => {
    const now = 10_000_000_000;
    const day = 24 * 60 * MINUTE;

    expect(isIdle(now - 6 * day, now, IDLE_MINUTES)).toBe(false);
    expect(isIdle(now - 7 * day - MINUTE, now, IDLE_MINUTES)).toBe(true);
  });
});
