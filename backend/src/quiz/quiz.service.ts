import { BadRequestException, Injectable } from "@nestjs/common";

import { PrismaService } from "../common/prisma.service.js";
import { ProcessingService } from "../processing/processing.service.js";
import { VideosService } from "../videos/videos.service.js";
import type { Question, QuizAttempt } from "../generated/prisma/client.js";

type Answer = { questionId: number; choice: number };

@Injectable()
export class QuizService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly videos: VideosService,
    private readonly processing: ProcessingService,
  ) {}

  result(questions: Question[], attempt: QuizAttempt) {
    const answers = attempt.answers as Record<string, number>;
    const results = [];
    for (const q of questions) {
      let chosen: number | null = answers[String(q.id)];
      if (chosen === undefined || chosen === null) chosen = null;
      results.push({
        questionId: q.id,
        text: q.text,
        options: q.options,
        chosen,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
      });
    }
    return {
      state: "done",
      score: attempt.score,
      total: attempt.total,
      results,
    };
  }

  async get(userId: string, videoId: string, part: number, ip: string) {
    await this.videos.getUserVideo(userId, videoId);

    const row = await this.prisma.videoPart.findUnique({
      where: { videoId_number: { videoId, number: part } },
    });
    if (!row || row.status !== "ready") {
      if (row && row.status === "failed") {
        return { state: "failed", error: row.error };
      }
      if (row && row.status === "waiting") {
        const reason = await this.processing.whyNot(userId, ip);
        if (reason === "user") return { state: "limit" };
        if (reason) return { state: "limit", reason: reason };
      }
      return { state: "preparing" };
    }

    const questions = await this.prisma.question.findMany({
      where: { videoId, part },
      orderBy: { id: "asc" },
    });
    if (questions.length === 0) return { state: "empty" }; // a silent part has no quiz

    const attempt = await this.prisma.quizAttempt.findUnique({
      where: { userId_videoId_part: { userId, videoId, part } },
    });
    if (attempt) return this.result(questions, attempt);

    const list = [];
    for (const q of questions) {
      list.push({ id: q.id, text: q.text, options: q.options, topic: q.topic });
    }
    return { state: "ready", questions: list };
  }

  async submit(
    userId: string,
    videoId: string,
    part: number,
    answers: Answer[],
  ) {
    await this.videos.getUserVideo(userId, videoId);
    const questions = await this.prisma.question.findMany({
      where: { videoId, part },
      orderBy: { id: "asc" },
    });
    // no questions yet, an empty attempt would block the real quiz
    if (questions.length === 0)
      throw new BadRequestException("This quiz is not ready yet");

    const existing = await this.prisma.quizAttempt.findUnique({
      where: { userId_videoId_part: { userId, videoId, part } },
    });
    if (existing) return this.result(questions, existing);

    const chosen: Record<number, number> = {};
    for (const a of answers) {
      chosen[a.questionId] = a.choice;
    }
    const saved: Record<string, number> = {};
    let score = 0;
    for (const q of questions) {
      const choice = chosen[q.id];
      if (choice === undefined) continue;
      saved[String(q.id)] = choice;
      if (choice === q.correctIndex) score++;
    }

    try {
      const attempt = await this.prisma.quizAttempt.create({
        data: {
          userId,
          videoId,
          part,
          score,
          total: questions.length,
          answers: saved,
        },
      });
      return this.result(questions, attempt);
    } catch (error) {
      // P2002 means two submits at the same time
      if ((error as { code?: string }).code !== "P2002") throw error;
      const first = await this.prisma.quizAttempt.findUnique({
        where: { userId_videoId_part: { userId, videoId, part } },
      });
      if (!first) throw error;
      return this.result(questions, first);
    }
  }
}
