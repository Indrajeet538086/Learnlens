import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Logger } from "@nestjs/common";

import { PART_COUNT, partRange } from "../common/parts.js";
import { PrismaService } from "../common/prisma.service.js";
import { StorageService } from "../common/storage.service.js";
import { AiService, isRateLimit } from "./ai.service.js";
import { youtubeCaptions } from "./captions.js";
import { boardFrames, extractAudio, getDuration } from "./media.js";
import { ProcessingService } from "./processing.service.js";
import type { Job } from "bullmq";
import type { Video } from "../generated/prisma/client.js";
import type { PartMaterial, SlideDraft, Topic } from "./ai.service.js";
import type { Segment } from "./captions.js";
import type { Frame } from "./media.js";

// "prepare" jobs have only the video, "part" jobs also the part number
export type JobData = { videoId: string; number?: number };

// runs in the worker process, 2 jobs at a time
@Processor("video", { concurrency: 2 })
export class VideoProcessor extends WorkerHost {
  private readonly logger = new Logger(VideoProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly ai: AiService,
    private readonly processing: ProcessingService,
  ) {
    super();
  }

  async process(job: Job<JobData>) {
    if (job.name === "prepare") {
      await this.prepare(job.data.videoId);
    } else if (job.name === "part") {
      let attempts = job.opts.attempts;
      if (!attempts) {
        attempts = 1;
      }
      const lastTry = job.attemptsMade + 1 >= attempts;
      await this.processPart(job.data.videoId, job.data.number!, lastTry);
    }
  }

  // step 1: find the length, get youtube captions, create the 4 parts
  async prepare(videoId: string) {
    const video = await this.prisma.video.findUnique({
      where: { id: videoId },
    });
    if (!video) return;

    try {
      let duration = video.duration;
      if (video.source === "youtube") {
        duration = await this.saveCaptions(video);
      } else {
        const link = await this.storage.internalLink(video.storageKey!);
        duration = await getDuration(link);
      }

      const parts = [];
      for (let i = 1; i <= PART_COUNT; i++) {
        parts.push({ videoId, number: i });
      }
      await this.prisma.videoPart.createMany({
        data: parts,
        skipDuplicates: true,
      });
      await this.prisma.video.update({
        where: { id: videoId },
        data: { duration, status: "ready", error: null },
      });
      this.logger.log(
        `video ${videoId} is ready to watch (${Math.round(duration)} s)`,
      );
    } catch (error) {
      this.logger.error(
        `could not prepare video ${videoId}: ${(error as Error).message}`,
      );
      await this.prisma.video.update({
        where: { id: videoId },
        data: {
          status: "failed",
          error: (error as Error).message.slice(0, 500),
        },
      });
    }
  }

  // saves the youtube captions and returns the video length
  async saveCaptions(video: Video) {
    const captions = await youtubeCaptions(video.youtubeId!);
    if (!captions || captions.length === 0) {
      throw new Error(
        "This YouTube video has no captions, so it can't be used yet",
      );
    }
    await this.prisma.transcriptSegment.deleteMany({
      where: { videoId: video.id },
    });
    await this.prisma.transcriptSegment.createMany({
      data: this.segmentRows(video.id, captions),
    });
    if (video.duration) {
      return video.duration;
    }
    return captions[captions.length - 1].end;
  }

  // step 2: one quarter of the video, transcript, board pictures, then slides and quiz
  async processPart(videoId: string, number: number, lastTry?: boolean) {
    if (lastTry === undefined) {
      lastTry = true;
    }
    const video = await this.prisma.video.findUnique({
      where: { id: videoId },
    });
    if (!video) return;

    await this.setPartStatus(videoId, number, "working");
    const folder = mkdtempSync(join(tmpdir(), "part-"));
    const range = partRange(video.duration, number);
    const start = range.start;
    const end = range.end;

    try {
      let segments: Segment[] = [];
      let frames: Frame[] = [];
      if (video.source === "upload") {
        const url = await this.storage.internalLink(video.storageKey!);
        const audioPath = join(folder, "audio.mp3");
        await extractAudio(url, start, end - start, audioPath);
        segments = await this.ai.transcribe(audioPath, start);
        await this.prisma.transcriptSegment.deleteMany({
          where: { videoId, start: { gte: start, lt: end } },
        });
        await this.prisma.transcriptSegment.createMany({
          data: this.segmentRows(videoId, segments),
        });
        frames = await boardFrames(url, start, end, folder);
      } else {
        segments = await this.savedSegments(videoId, start, end);
      }

      // silent part: no slides and no quiz
      if (segments.length === 0) {
        await this.setPartStatus(videoId, number, "ready");
        return;
      }

      // if reading the board fails, carry on with the transcript only
      let boardNotes: string[] = [];
      if (frames.length > 0) {
        try {
          boardNotes = await this.ai.describeBoard(frames);
        } catch (error) {
          this.logger.warn(
            `could not read the board for ${videoId} part ${number}: ${(error as Error).message}`,
          );
          frames = [];
        }
      }

      const topics = await this.otherTopics(videoId);
      const earlierQuestions = await this.otherQuestions(videoId, number);
      const material = await this.ai.makePartMaterial(
        segments,
        frames,
        boardNotes,
        topics,
        number,
        earlierQuestions,
      );

      // only academic content is supported
      if (material.is_academic === false) {
        await this.markNotAcademic(video, number);
        return;
      }

      await this.saveMaterial(videoId, number, material, frames);
      this.logger.log(`video ${videoId} part ${number} is ready`);
    } catch (error) {
      if (isRateLimit(error)) {
        // start no new work for a few minutes, so we don't keep hitting the limit
        await this.processing.pauseAi();
      }
      if (isRateLimit(error) && !lastTry) {
        // put the part back in the queue, it runs again later
        this.logger.warn(
          `AI rate limit on ${videoId} part ${number}, trying again later`,
        );
        await this.setPartStatus(videoId, number, "queued");
        throw error;
      }
      this.logger.error(
        `part ${number} of video ${videoId} failed: ${(error as Error).message}`,
      );
      await this.prisma.videoPart.update({
        where: { videoId_number: { videoId, number } },
        data: {
          status: "failed",
          error: (error as Error).message.slice(0, 500),
        },
      });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }

  async setPartStatus(videoId: string, number: number, status: string) {
    await this.prisma.videoPart.update({
      where: { videoId_number: { videoId, number } },
      data: { status },
    });
  }

  // transcript already in the database (youtube videos)
  async savedSegments(videoId: string, start: number, end: number) {
    const rows = await this.prisma.transcriptSegment.findMany({
      where: { videoId, start: { gte: start, lt: end } },
      orderBy: { start: "asc" },
    });
    const list = [];
    for (const row of rows) {
      list.push({ start: row.start, end: row.end, text: row.text });
    }
    return list;
  }

  // topic names of other parts, so a topic keeps its name
  async otherTopics(videoId: string) {
    const parts = await this.prisma.videoPart.findMany({
      where: { videoId, status: "ready" },
    });
    const names = [];
    for (const part of parts) {
      for (const topic of part.topics as Topic[]) {
        names.push(topic.name);
      }
    }
    return names;
  }

  // quiz questions the other parts already have, so this part does not repeat them;
  // parts can run at the same time, so a part still working has none yet
  async otherQuestions(videoId: string, number: number) {
    const rows = await this.prisma.question.findMany({
      where: { videoId, part: { not: number } },
      orderBy: { part: "asc" },
      select: { text: true },
    });
    const texts = [];
    for (const row of rows) {
      texts.push(row.text);
    }
    return texts;
  }

  async markNotAcademic(video: Video, number: number) {
    await this.prisma.videoPart.update({
      where: { videoId_number: { videoId: video.id, number } },
      data: {
        status: "failed",
        error:
          "This doesn't look like academic content, so no slides or quiz were made",
      },
    });
    if (video.source === "upload") {
      await this.prisma.video.update({
        where: { id: video.id },
        data: {
          status: "failed",
          error:
            "LearnLens only supports academic videos, like lectures, lessons and tutorials",
        },
      });
    }
    this.logger.warn(
      `video ${video.id} part ${number} is not academic content`,
    );
  }

  segmentRows(videoId: string, segments: Segment[]) {
    const rows = [];
    for (const item of segments) {
      rows.push({ videoId, start: item.start, end: item.end, text: item.text });
    }
    return rows;
  }

  async saveMaterial(
    videoId: string,
    number: number,
    material: PartMaterial,
    frames: Frame[],
  ) {
    // remove leftovers from an earlier try
    await this.prisma.slide.deleteMany({ where: { videoId, part: number } });
    await this.prisma.question.deleteMany({ where: { videoId, part: number } });

    await this.saveSlides(videoId, number, material.slides, frames);

    const questions = [];
    for (const item of material.questions) {
      questions.push({
        videoId,
        part: number,
        topic: item.topic.slice(0, 200),
        text: item.question,
        options: item.options,
        correctIndex: item.correct_index,
        explanation: item.explanation,
      });
    }
    await this.prisma.question.createMany({ data: questions });

    await this.prisma.videoPart.update({
      where: { videoId_number: { videoId, number } },
      data: { status: "ready", topics: material.topics, error: null },
    });
  }

  async saveSlides(
    videoId: string,
    number: number,
    list: SlideDraft[],
    frames: Frame[],
  ) {
    const slides = list.slice();
    slides.sort((a, b) => a.start_seconds - b.start_seconds);
    for (let position = 0; position < slides.length; position++) {
      const slide = slides[position];

      // upload the matching board picture
      let imageKey = null;
      const picture = frames[slide.picture_number - 1];
      if (picture) {
        imageKey = `videos/${videoId}/slides/${number}-${position}.jpg`;
        await this.storage.uploadFile(picture.path, imageKey, "image/jpeg");
      }

      await this.prisma.slide.create({
        data: {
          videoId,
          part: number,
          position,
          title: slide.title.slice(0, 300),
          bullets: slide.bullets,
          startTime: Math.max(0, slide.start_seconds),
          imageKey,
        },
      });
    }
  }
}
