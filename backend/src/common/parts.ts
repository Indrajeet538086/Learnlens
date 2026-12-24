// a video is split into 4 equal parts, quiz N comes at the end of part N

export const PART_COUNT = 4;

export function partRange(duration: number, part: number) {
  const size = duration / PART_COUNT;
  return { start: (part - 1) * size, end: part * size };
}

// which part (1 to 4) a moment of the video belongs to
export function partAt(duration: number, seconds: number) {
  if (duration <= 0) return 1;
  const part = Math.floor(seconds / (duration / PART_COUNT)) + 1;
  return Math.min(Math.max(part, 1), PART_COUNT);
}

// current part and the next one, so the next quiz is ready in time
export function partsNeeded(duration: number, seconds: number) {
  const current = partAt(duration, seconds);
  if (current < PART_COUNT) {
    return [current, current + 1];
  }
  return [current];
}
