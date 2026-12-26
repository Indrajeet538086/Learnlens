import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

import sharp from "sharp";

// a board picture and its moment in the video
export type Frame = { time: number; path: string };

const run = promisify(execFile);

// ffmpeg and ffprobe read the video from a storage link

export async function getDuration(url: string) {
  const result = await run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "json",
    url,
  ]);
  return Number(JSON.parse(result.stdout).format.duration);
}

// small mono mp3, about 15 MB an hour (the speech API limit is 25 MB)
export async function extractAudio(
  url: string,
  start: number,
  length: number,
  outPath: string,
) {
  await run("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-ss",
    String(start),
    "-t",
    String(length),
    "-i",
    url,
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-b:a",
    "32k",
    outPath,
  ]);
}

async function grabFrame(url: string, second: number, outPath: string) {
  await run("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-ss",
    String(second),
    "-i",
    url,
    "-frames:v",
    "1",
    "-vf",
    "scale=1024:-2",
    outPath,
  ]);
}

// 32x32 grey pixels, similar pictures give similar pixels
async function tinyGrey(path: string) {
  return sharp(path)
    .grayscale()
    .resize(32, 32, { fit: "fill" })
    .raw()
    .toBuffer();
}

async function looksSame(first: string, second: string) {
  const a = await tinyGrey(first);
  const b = await tinyGrey(second);
  let difference = 0;
  for (let i = 0; i < a.length; i++) {
    difference += Math.abs(a[i] - b[i]);
  }
  return difference / a.length < 8;
}

// takes a picture every few seconds and keeps the ones where the board changed
export async function boardFrames(
  url: string,
  start: number,
  end: number,
  folder: string,
  maxFrames?: number,
) {
  if (maxFrames === undefined) {
    maxFrames = 6;
  }
  const step = Math.max(20, (end - start) / 10);
  const kept: Frame[] = [];

  // first picture 5 s in (or halfway for a very short part)
  for (
    let second = start + Math.min(5, (end - start) / 2);
    second < end && kept.length < maxFrames;
    second += step
  ) {
    const path = join(folder, `frame_${Math.floor(second)}.jpg`);
    await grabFrame(url, second, path);
    if (!existsSync(path)) continue;

    let isNew = true;
    if (kept.length > 0) {
      const last = kept[kept.length - 1];
      isNew = !(await looksSame(last.path, path));
    }
    if (isNew) {
      kept.push({ time: second, path });
    }
  }
  return kept;
}
