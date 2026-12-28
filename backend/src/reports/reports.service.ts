import { BadRequestException, Injectable, Logger } from "@nestjs/common";

import { PrismaService } from "../common/prisma.service.js";
import { AiService } from "../processing/ai.service.js";
import { VideosService } from "../videos/videos.service.js";
import {
  attentionSummary,
  levelFor,
  percent,
  topicResults,
} from "./report-math.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { Feedback, Topic } from "../processing/ai.service.js";

type Report = {
  video: { id: string; title: string; duration: number };
  quizzesDone: number;
  overall: {
    score: number;
    total: number;
    percent: number | null;
    status: string;
  };
  checkpoints: { number: number; score: number; total: number }[];
  topics: ReturnType<typeof topicResults>;
  attention: ReturnType<typeof attentionSummary>;
  generatedAt: string;
  feedback?: Feedback | null;
};

// the part of a saved report that is used again
type SavedReport = { feedback?: Feedback | null };

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly videos: VideosService,
    private readonly ai: AiService,
  ) {}

  async get(userId: string, videoId: string, refresh: boolean) {
    const item = await this.videos.getUserVideo(userId, videoId);
    const video = item.video;
    if (video.status !== "ready")
      throw new BadRequestException("The video is still being prepared");

    const attempts = await this.prisma.quizAttempt.findMany({
      where: { userId, videoId },
      orderBy: { part: "asc" },
    });

    const saved = await this.prisma.report.findUnique({
      where: { userId_videoId: { userId, videoId } },
    });
    if (saved && saved.quizzesDone === attempts.length && !refresh)
      return saved.data;

    const parts = await this.prisma.videoPart.findMany({ where: { videoId } });
    const questions = await this.prisma.question.findMany({
      where: { videoId },
    });
    const logs = await this.prisma.attentionLog.findMany({
      where: { userId, videoId },
    });

    let score = 0;
    let total = 0;
    for (const a of attempts) {
      score += a.score;
      total += a.total;
    }
    const overallPercent = percent(score, total);

    const topics = [];
    for (const p of parts) {
      for (const topic of p.topics as Topic[]) topics.push(topic);
    }
    const quizResults = [];
    const checkpoints = [];
    for (const a of attempts) {
      quizResults.push({
        part: a.part,
        answers: a.answers as Record<string, number>,
      });
      checkpoints.push({ number: a.part, score: a.score, total: a.total });
    }

    const report: Report = {
      video: { id: video.id, title: video.title, duration: video.duration },
      quizzesDone: attempts.length,
      overall: {
        score,
        total,
        percent: overallPercent,
        status: levelFor(overallPercent),
      },
      checkpoints,
      topics: topicResults(topics, questions, quizResults),
      attention: attentionSummary(logs, video.duration),
      generatedAt: new Date().toISOString(),
    };

    // keep the old feedback when no new quiz was taken
    report.feedback = null;
    const sameQuizzes = saved && saved.quizzesDone === attempts.length;
    if (sameQuizzes && saved.data && (saved.data as SavedReport).feedback) {
      report.feedback = (saved.data as SavedReport).feedback;
    } else if (attempts.length > 0) {
      try {
        report.feedback = await this.ai.writeFeedback(report);
      } catch (error) {
        this.logger.warn(
          `no AI feedback for ${videoId}: ${(error as Error).message}`,
        );
      }
    }

    const data = report as Prisma.InputJsonObject;
    await this.prisma.report.upsert({
      where: { userId_videoId: { userId, videoId } },
      create: { userId, videoId, quizzesDone: attempts.length, data },
      update: { quizzesDone: attempts.length, data },
    });
    return data;
  }
}
