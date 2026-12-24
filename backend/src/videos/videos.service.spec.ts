import { looksLikeVideo } from "./videos.service.js";

describe("looksLikeVideo", () => {
  it("accepts real mp4 and webm headers", () => {
    const mp4 = Buffer.concat([
      Buffer.from([0, 0, 0, 0x18]),
      Buffer.from("ftypmp42"),
      Buffer.from([0, 0, 0, 0]),
    ]);
    const webm = Buffer.from([
      0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);

    expect(looksLikeVideo(mp4)).toBe(true);
    expect(looksLikeVideo(webm)).toBe(true);
  });

  it("rejects a text file renamed to .mp4", () => {
    const text = Buffer.from("this is just text, not a video");

    const result = looksLikeVideo(text);

    expect(result).toBe(false);
  });
});
