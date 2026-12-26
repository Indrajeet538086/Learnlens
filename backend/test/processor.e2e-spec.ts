import { existsSync } from "node:fs";

import Groq from "groq-sdk";
import { vi } from "vitest";

// fake YouTube captions (the real ones would need the internet)
vi.mock("../src/processing/captions.js", () => ({ youtubeCaptions: vi.fn() }));

import { PrismaService } from "../src/common/prisma.service.js";
import { StorageService } from "../src/common/storage.service.js";
import { youtubeCaptions } from "../src/processing/captions.js";

import { VideoProcessor } from "../src/processing/video.processor.js";
import { fakeAi, resetData, videoFixture } from "./helpers.js";
import type { Job } from "bullmq";
import type { AiService, QuestionDraft } from "../src/processing/ai.service.js";
import type { Segment } from "../src/processing/captions.js";
import type { ProcessingService } from "../src/processing/processing.service.js";
import type { JobData } from "../src/processing/video.processor.js";

const prisma = new PrismaService();
const storage = new StorageService();
// the processing service is only asked to pause the AI after a rate limit
const processing = { pauseAi: vi.fn(async () => {}) };
const processor = new VideoProcessor(
  prisma,
  storage,
  fakeAi as unknown as AiService,
  processing as unknown as ProcessingService,
);

function job(name: string, data: JobData) {
  return {
    name,
    data,
    attemptsMade: 0,
    opts: { attempts: 3 },
  } as unknown as Job<JobData>;
}

function retryJob(name: string, data: JobData, made: number, max: number) {
  return {
    name,
    data,
    attemptsMade: made,
    opts: { attempts: max },
  } as unknown as Job<JobData>;
}

const material = {
  topics: [{ name: "Graphs", summary: "Nodes and edges" }],
  slides: [
    {
      title: "What is a graph",
      bullets: ["nodes", "edges"],
      start_seconds: 12,
      picture_number: 1,
    },
  ],
  questions: [] as Partial<QuestionDraft>[],
};
for (let i = 0; i < 5; i++) {
  material.questions.push({
    question: "Q" + i,
    options: ["a", "b", "c", "d"],
    correct_index: 2,
    explanation: "e",
    topic: "Graphs",
  });
}

const captions: Segment[] = [];
for (let i = 0; i < 40; i++) {
  captions.push({ start: i * 10, end: i * 10 + 9, text: "line " + i });
}

// same as material, but the AI says it is not academic
function notAcademic() {
  return {
    topics: material.topics,
    slides: material.slides,
    questions: material.questions,
    is_academic: false,
  };
}

beforeAll(async () => {
  await resetData(prisma);
  await storage.makeBucketIfMissing();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(() => {
  vi.clearAllMocks();
  fakeAi.makePartMaterial.mockResolvedValue(material);
});

async function youtubeVideo(duration: number) {
  return prisma.video.create({
    data: {
      source: "youtube",
      youtubeId: `yt${Math.random().toString(36).slice(2, 11)}`,
      title: "Graphs",
      duration: duration,
    },
  });
}

// makes an upload video row with its file already in storage
async function uploadedVideo(title: string) {
  const video = await prisma.video.create({
    data: { source: "upload", title: title },
  });
  const key = `videos/${video.id}/source.webm`;
  await storage.uploadFile(videoFixture(), key, "video/webm");
  await prisma.video.update({
    where: { id: video.id },
    data: { storageKey: key },
  });
  return video;
}

function findPart(videoId: string, number: number) {
  return prisma.videoPart.findUnique({
    where: { videoId_number: { videoId: videoId, number: number } },
  });
}

describe("preparing a video", () => {
  it("YouTube: saves the captions, creates 4 parts and is ready to watch", async () => {
    vi.mocked(youtubeCaptions).mockResolvedValue(captions);
    const video = await youtubeVideo(0);
    await processor.process(job("prepare", { videoId: video.id }));

    const saved = await prisma.video.findUnique({ where: { id: video.id } });
    expect(saved).toMatchObject({ status: "ready", duration: 399 }); // length from the captions

    const count = await prisma.transcriptSegment.count({
      where: { videoId: video.id },
    });
    expect(count).toBe(40);

    const parts = await prisma.videoPart.findMany({
      where: { videoId: video.id },
    });
    expect(parts.map((p) => p.status)).toEqual([
      "waiting",
      "waiting",
      "waiting",
      "waiting",
    ]);
    expect(fakeAi.makePartMaterial).not.toHaveBeenCalled(); // no AI until someone watches
  });

  it("YouTube without captions: fails with a clear message", async () => {
    vi.mocked(youtubeCaptions).mockResolvedValue(null);
    const video = await youtubeVideo(300);
    await processor.process(job("prepare", { videoId: video.id }));

    const saved = await prisma.video.findUnique({ where: { id: video.id } });
    expect(saved!.status).toBe("failed");
    expect(saved!.error).toMatch(/no captions/);
  });

  it("upload: reads the length with ffprobe from storage", async () => {
    const video = await uploadedVideo("Upload");

    await processor.process(job("prepare", { videoId: video.id }));

    const saved = await prisma.video.findUnique({ where: { id: video.id } });
    expect(saved!.status).toBe("ready");
    expect(saved!.duration).toBeGreaterThan(7);
    expect(saved!.duration).toBeLessThan(9);
  });
});

describe("processing one part", () => {
  async function readyYoutubeVideo() {
    vi.mocked(youtubeCaptions).mockResolvedValue(captions);
    const video = await youtubeVideo(400);
    await processor.process(job("prepare", { videoId: video.id }));
    return video;
  }

  it("YouTube: one AI request makes the topics, slides and 5 questions of that quarter", async () => {
    const video = await readyYoutubeVideo();
    await processor.process(job("part", { videoId: video.id, number: 2 }));

    expect(fakeAi.makePartMaterial).toHaveBeenCalledTimes(1);
    const args = fakeAi.makePartMaterial.mock.calls[0];
    const segments = args[0] as Segment[];
    const part = args[4];

    expect(part).toBe(2);
    // only the second quarter
    expect(segments.every((s) => s.start >= 100 && s.start < 200)).toBe(true);

    const p = await findPart(video.id, 2);
    expect(p).toMatchObject({ status: "ready", topics: material.topics });

    const questions = await prisma.question.count({
      where: { videoId: video.id, part: 2 },
    });
    expect(questions).toBe(5);

    const slides = await prisma.slide.count({
      where: { videoId: video.id, part: 2 },
    });
    expect(slides).toBe(1);
  });

  it("running the same part again replaces, never duplicates", async () => {
    const video = await readyYoutubeVideo();
    await processor.process(job("part", { videoId: video.id, number: 1 }));
    await processor.process(job("part", { videoId: video.id, number: 1 }));

    const count = await prisma.question.count({
      where: { videoId: video.id, part: 1 },
    });
    expect(count).toBe(5);
  });

  it("a silent quarter is ready with no quiz and costs no AI", async () => {
    vi.mocked(youtubeCaptions).mockResolvedValue([
      { start: 1, end: 5, text: "only at the start" },
    ]);
    const video = await youtubeVideo(400);
    await processor.process(job("prepare", { videoId: video.id }));
    await processor.process(job("part", { videoId: video.id, number: 3 }));

    const p = await findPart(video.id, 3);
    expect(p!.status).toBe("ready");
    expect(fakeAi.makePartMaterial).not.toHaveBeenCalled();
  });

  it("a part that isn't academic gets no slides or quiz", async () => {
    const video = await readyYoutubeVideo();
    fakeAi.makePartMaterial.mockResolvedValueOnce(notAcademic());
    await processor.process(job("part", { videoId: video.id, number: 1 }));

    const p = await findPart(video.id, 1);
    expect(p!.status).toBe("failed");
    expect(p!.error).toMatch(/academic/);

    const count = await prisma.question.count({
      where: { videoId: video.id, part: 1 },
    });
    expect(count).toBe(0);

    const saved = await prisma.video.findUnique({ where: { id: video.id } });
    expect(saved!.status).toBe("ready"); // YouTube video stays
  });

  it("an uploaded video that isn't academic can't be watched", async () => {
    const video = await uploadedVideo("Holiday vlog");
    await processor.process(job("prepare", { videoId: video.id }));

    fakeAi.transcribe.mockResolvedValueOnce([
      { start: 0, end: 2, text: "welcome to my holiday" },
    ]);
    fakeAi.makePartMaterial.mockResolvedValueOnce(notAcademic());
    await processor.process(job("part", { videoId: video.id, number: 1 }));

    const saved = await prisma.video.findUnique({ where: { id: video.id } });
    expect(saved!.status).toBe("failed");
    expect(saved!.error).toMatch(/only supports academic videos/);
  });

  it("an AI error marks the part failed with the reason", async () => {
    const video = await readyYoutubeVideo();
    fakeAi.makePartMaterial.mockRejectedValueOnce(
      new Error("The quiz came back with too few valid questions"),
    );
    await processor.process(job("part", { videoId: video.id, number: 1 }));

    const p = await findPart(video.id, 1);
    expect(p).toMatchObject({
      status: "failed",
      error: "The quiz came back with too few valid questions",
    });
  });

  it("an AI rate limit puts the part back in the queue, until the last try", async () => {
    const video = await readyYoutubeVideo();
    const rateLimit = Object.create(Groq.RateLimitError.prototype);
    rateLimit.message = "429 rate limit";

    fakeAi.makePartMaterial.mockRejectedValueOnce(rateLimit);
    await expect(
      processor.process(
        retryJob("part", { videoId: video.id, number: 1 }, 0, 3),
      ),
    ).rejects.toBe(rateLimit);
    let p = await findPart(video.id, 1);
    expect(p!.status).toBe("queued"); // BullMQ will run it again later
    // no new work is started for a few minutes
    expect(processing.pauseAi).toHaveBeenCalledTimes(1);

    fakeAi.makePartMaterial.mockRejectedValueOnce(rateLimit);
    // the last try
    await processor.process(
      retryJob("part", { videoId: video.id, number: 1 }, 2, 3),
    );
    p = await findPart(video.id, 1);
    expect(p!.status).toBe("failed");
  });

  it("upload: speech to text for that quarter, board pictures, slides with a picture", async () => {
    const video = await uploadedVideo("Upload");
    await processor.process(job("prepare", { videoId: video.id }));

    fakeAi.transcribe.mockImplementationOnce(async (audioPath, offset) => {
      expect(existsSync(audioPath)).toBe(true); // ffmpeg cut the audio of this quarter
      return [
        {
          start: offset + 0.5,
          end: offset + 1.5,
          text: "today we learn graphs",
        },
      ];
    });
    fakeAi.describeBoard.mockResolvedValueOnce(["G = (V, E)"]);

    const oldSlide = material.slides[0];
    fakeAi.makePartMaterial.mockResolvedValueOnce({
      topics: material.topics,
      slides: [
        {
          title: oldSlide.title,
          bullets: oldSlide.bullets,
          start_seconds: 0.5,
          picture_number: oldSlide.picture_number,
        },
      ],
      questions: material.questions,
    });

    await processor.process(job("part", { videoId: video.id, number: 1 }));

    expect(fakeAi.transcribe).toHaveBeenCalledTimes(1);

    const count = await prisma.transcriptSegment.count({
      where: { videoId: video.id },
    });
    expect(count).toBe(1);

    const slide = await prisma.slide.findFirst({
      where: { videoId: video.id },
    });
    // the board picture was stored
    expect(slide!.imageKey).toMatch(/^videos\/.+\/slides\/1-0\.jpg$/);

    const p = await findPart(video.id, 1);
    expect(p!.status).toBe("ready");
  });
});
