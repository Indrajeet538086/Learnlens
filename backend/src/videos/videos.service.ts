import { createWriteStream } from "node:fs";
import { open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";

import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from "@nestjs/common";

import { AccountService } from "../account/account.service.js";
import { partRange } from "../common/parts.js";
import { PrismaService } from "../common/prisma.service.js";
import { StorageService } from "../common/storage.service.js";
import { config } from "../config.js";
import { ProcessingService } from "../processing/processing.service.js";
import { findVideoId, isAcademic } from "../youtube/youtube-utils.js";
import { YoutubeService } from "../youtube/youtube.service.js";
import type { MultipartFile } from "@fastify/multipart";

const VIDEO_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
};

// mp4/mov files have "ftyp" at byte 4, webm files start with 1A 45 DF A3
export function looksLikeVideo(firstBytes: Buffer) {
  const isMp4 = firstBytes.subarray(4, 8).toString("latin1") === "ftyp";
  const isWebm = firstBytes.subarray(0, 4).toString("hex") === "1a45dfa3";
  return isMp4 || isWebm;
}

@Injectable()
export class VideosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly processing: ProcessingService,
    private readonly youtube: YoutubeService,
    private readonly account: AccountService,
  ) {}

  // only videos in the user's own library can be opened
  async getUserVideo(userId: string, videoId: string) {
    const item = await this.prisma.libraryItem.findUnique({
      where: { userId_videoId: { userId, videoId } },
      include: { video: true },
    });
    if (!item) throw new NotFoundException("Video not found");
    return item;
  }

  async addToLibrary(userId: string, videoId: string) {
    await this.prisma.libraryItem.upsert({
      where: { userId_videoId: { userId, videoId } },
      create: { userId, videoId },
      update: {},
    });
  }

  async library(userId: string) {
    const items = await this.prisma.libraryItem.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      include: { video: true },
    });
    const attempts = await this.prisma.quizAttempt.groupBy({
      by: ["videoId"],
      where: { userId },
      _count: true,
    });
    const quizCounts: Record<string, number> = {};
    for (const a of attempts) {
      quizCounts[a.videoId] = a._count;
    }

    return items.map((item) => {
      const video = item.video;
      let thumbnail = null;
      if (video.youtubeId) {
        thumbnail = `https://i.ytimg.com/vi/${video.youtubeId}/hqdefault.jpg`;
      }
      let done = quizCounts[video.id];
      if (!done) done = 0;
      return {
        id: video.id,
        title: video.title,
        channel: video.channel,
        source: video.source,
        status: video.status,
        error: video.error,
        duration: video.duration,
        thumbnail,
        lastPosition: item.lastPosition,
        quizzesDone: done,
      };
    });
  }

  async saveUpload(userId: string, file: MultipartFile | undefined) {
    const since = new Date(Date.now() - 86_400_000);
    const count = await this.prisma.video.count({
      where: { ownerId: userId, createdAt: { gte: since } },
    });
    if (count >= config.UPLOADS_PER_USER_PER_DAY) {
      throw new HttpException(
        `You can upload ${config.UPLOADS_PER_USER_PER_DAY} videos a day. Please try again tomorrow.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    // all users together: an upload costs speech-to-text and reading the board
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const uploadsToday = await this.prisma.video.count({
      where: { source: "upload", createdAt: { gte: startOfDay } },
    });
    if (uploadsToday >= config.UPLOADS_PER_DAY_ALL_USERS) {
      throw new HttpException(
        "Uploads are paused for today because the free daily limit is used up. YouTube videos still work. Please try again tomorrow.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (!file) throw new BadRequestException("Please choose a video file");

    let name = file.filename;
    if (!name) name = "";
    const extension = extname(name).toLowerCase();
    const contentType = VIDEO_TYPES[extension];
    if (!contentType)
      throw new BadRequestException(
        "Please upload an .mp4, .webm or .mov file",
      );

    let title = "";
    const field = file.fields.title as { value?: unknown } | undefined;
    if (field && field.value !== undefined && field.value !== null) {
      title = String(field.value).trim().slice(0, 300);
    }
    if (!title) {
      title = file.filename.slice(0, -extension.length);
    }

    const tempPath = join(tmpdir(), `${randomUUID()}${extension}`);
    try {
      await pipeline(file.file, createWriteStream(tempPath));
      if (file.file.truncated) {
        throw new PayloadTooLargeException(
          `Video must be smaller than ${config.MAX_UPLOAD_MB} MB`,
        );
      }

      const handle = await open(tempPath, "r");
      const bytes = Buffer.alloc(16);
      await handle.read(bytes, 0, 16, 0);
      await handle.close();
      if (!looksLikeVideo(bytes))
        throw new BadRequestException("This file is not a valid video");

      const video = await this.prisma.video.create({
        data: { ownerId: userId, source: "upload", title },
      });
      try {
        const key = `videos/${video.id}/source${extension}`;
        await this.storage.uploadFile(tempPath, key, contentType);
        await this.prisma.video.update({
          where: { id: video.id },
          data: { storageKey: key },
        });

        await this.addToLibrary(userId, video.id);
        await this.processing.queuePrepare(video.id);
        return { id: video.id };
      } catch (error) {
        try {
          await this.prisma.video.delete({ where: { id: video.id } });
        } catch {
          // ignore
        }
        throw error;
      }
    } finally {
      await rm(tempPath, { force: true });
    }
  }

  async addYoutube(userId: string, url: string) {
    const youtubeId = findVideoId(url);
    if (!youtubeId)
      throw new BadRequestException("This is not a valid YouTube link");

    let video = await this.prisma.video.findUnique({ where: { youtubeId } });

    if (!video) {
      let info = null;
      if (config.YOUTUBE_API_KEY) {
        info = await this.youtube.videoInfo(youtubeId);
        if (!info) throw new NotFoundException("YouTube video not found");
      }
      if (info && !isAcademic(info.categoryId)) {
        throw new BadRequestException(
          "LearnLens only supports educational videos, like lectures, lessons and tutorials",
        );
      }

      let title = "YouTube video";
      let channel = null;
      let duration = 0;
      if (info) {
        title = info.title.slice(0, 300);
        if (info.channel !== undefined && info.channel !== null) {
          channel = info.channel;
        }
        if (info.duration !== undefined && info.duration !== null) {
          duration = info.duration;
        }
      }

      try {
        video = await this.prisma.video.create({
          data: { source: "youtube", youtubeId, title, channel, duration },
        });
      } catch (error) {
        // P2002 means someone added it at the same time
        if ((error as { code?: string }).code !== "P2002") throw error;
        const other = await this.prisma.video.findUnique({
          where: { youtubeId },
        });
        if (!other) throw error;
        await this.addToLibrary(userId, other.id);
        return { id: other.id };
      }
      await this.processing.queuePrepare(video.id);
    } else if (video.status === "failed") {
      await this.prisma.video.update({
        where: { id: video.id },
        data: { status: "preparing", error: null },
      });
      await this.processing.queuePrepare(video.id);
    }

    await this.addToLibrary(userId, video.id);
    return { id: video.id };
  }

  async details(userId: string, videoId: string, ip: string) {
    const item = await this.getUserVideo(userId, videoId);
    const video = item.video;
    const notes = item.notes;
    const lastPosition = item.lastPosition;

    if (video.status === "ready") {
      await this.processing.ensureParts(
        video.id,
        video.duration,
        lastPosition,
        userId,
        ip,
      );
    }

    const parts = await this.prisma.videoPart.findMany({
      where: { videoId },
      orderBy: { number: "asc" },
    });
    const transcript = await this.prisma.transcriptSegment.findMany({
      where: { videoId },
      orderBy: { start: "asc" },
    });
    const slides = await this.prisma.slide.findMany({
      where: { videoId },
      orderBy: [{ part: "asc" }, { position: "asc" }],
    });
    const attempts = await this.prisma.quizAttempt.findMany({
      where: { userId, videoId },
    });

    let playUrl = null;
    if (video.source === "upload" && video.storageKey) {
      playUrl = await this.storage.publicLink(video.storageKey);
    }

    const slideList = [];
    for (const slide of slides) {
      let imageUrl = null;
      if (slide.imageKey) {
        imageUrl = await this.storage.publicLink(slide.imageKey);
      }
      slideList.push({
        part: slide.part,
        title: slide.title,
        bullets: slide.bullets,
        startTime: slide.startTime,
        imageUrl,
      });
    }

    const partList = [];
    for (const part of parts) {
      const attempt = attempts.find((a) => a.part === part.number);
      const range = partRange(video.duration, part.number);
      let score = null;
      if (attempt) score = attempt.score;
      partList.push({
        number: part.number,
        status: part.status,
        error: part.error,
        start: range.start,
        end: range.end,
        quizDone: Boolean(attempt),
        score,
      });
    }

    return {
      id: video.id,
      title: video.title,
      channel: video.channel,
      source: video.source,
      youtubeId: video.youtubeId,
      status: video.status,
      error: video.error,
      duration: video.duration,
      playUrl,
      transcript: transcript.map((t) => ({
        start: t.start,
        end: t.end,
        text: t.text,
      })),
      slides: slideList,
      parts: partList,
      notes,
      lastPosition,
    };
  }

  async saveProgress(
    userId: string,
    videoId: string,
    position: number,
    ip: string,
  ) {
    const item = await this.getUserVideo(userId, videoId);
    const video = item.video;
    await this.prisma.libraryItem.update({
      where: { userId_videoId: { userId, videoId } },
      data: { lastPosition: position },
    });
    await this.account.recordWatch(userId, videoId);
    if (video.status === "ready") {
      await this.processing.ensureParts(
        video.id,
        video.duration,
        position,
        userId,
        ip,
      );
    }
    return { ok: true };
  }

  async saveNotes(userId: string, videoId: string, notes: string) {
    await this.getUserVideo(userId, videoId);
    await this.prisma.libraryItem.update({
      where: { userId_videoId: { userId, videoId } },
      data: { notes },
    });
    return { ok: true };
  }

  async retryPart(userId: string, videoId: string, number: number, ip: string) {
    await this.getUserVideo(userId, videoId);
    await this.processing.retryPart(videoId, number, userId, ip);
    return { ok: true };
  }

  async remove(userId: string, videoId: string) {
    const item = await this.getUserVideo(userId, videoId);
    const video = item.video;
    if (video.ownerId === userId) {
      await this.storage.deleteFolder(`videos/${video.id}/`);
      await this.prisma.video.delete({ where: { id: video.id } });
    } else {
      await this.prisma.libraryItem.delete({
        where: { userId_videoId: { userId, videoId } },
      });
    }
    return { ok: true };
  }
}
