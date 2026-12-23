import {
  decodeEntities,
  findVideoId,
  parseDuration,
  topicFromTitle,
} from "./youtube-utils.js";

describe("youtube helpers", () => {
  it("finds the video id in every kind of link", () => {
    const watch = "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s";
    const short = "https://youtu.be/dQw4w9WgXcQ";
    const shorts = "https://www.youtube.com/shorts/dQw4w9WgXcQ";

    expect(findVideoId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(findVideoId(watch)).toBe("dQw4w9WgXcQ");
    expect(findVideoId(short)).toBe("dQw4w9WgXcQ");
    expect(findVideoId(shorts)).toBe("dQw4w9WgXcQ");
    expect(findVideoId("https://example.com/video")).toBeNull();
  });

  it("reads YouTube durations", () => {
    expect(parseDuration("PT1H2M30S")).toBe(3750);
    expect(parseDuration("PT45S")).toBe(45);
    expect(parseDuration("PT10M")).toBe(600);
    expect(parseDuration("bad")).toBe(0);
  });

  it("decodes HTML codes in titles", () => {
    const result = decodeEntities("Newton&#39;s laws &amp; motion");

    expect(result).toBe("Newton's laws & motion");
  });

  it("makes a short search phrase from a long title", () => {
    const title =
      "Lec-53: Binary Search Tree in Data Structure | Insertion and Traversal";

    const result = topicFromTitle(title);

    expect(result).toBe("Binary Search Tree in Data Structure");
  });
});
