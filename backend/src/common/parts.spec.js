import { partAt, partRange, partsNeeded } from "./parts.js";

describe("video parts", () => {
  it("splits a video into 4 equal quarters", () => {
    expect(partRange(400, 1)).toEqual({ start: 0, end: 100 });
    expect(partRange(400, 4)).toEqual({ start: 300, end: 400 });
  });

  it("finds the part for a moment in the video", () => {
    expect(partAt(400, 0)).toBe(1);
    expect(partAt(400, 150)).toBe(2);
    // the very end still belongs to part 4
    expect(partAt(400, 400)).toBe(4);
    // length not known yet
    expect(partAt(0, 50)).toBe(1);
  });

  it("always wants the current part and the next one", () => {
    expect(partsNeeded(400, 10)).toEqual([1, 2]);
    expect(partsNeeded(400, 250)).toEqual([3, 4]);
    expect(partsNeeded(400, 390)).toEqual([4]);
  });
});
