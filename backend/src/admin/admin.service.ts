import { Injectable } from "@nestjs/common";

import { readProfile } from "../account/profile.js";
import { PrismaService } from "../common/prisma.service.js";
import { countMissedTopics } from "../youtube/recommendations.js";
import { countByDay, percent, startOfRange, topValues } from "./analytics.js";
import type { Prisma } from "../generated/prisma/client.js";

const DAY = 86_400_000;

type CountRow = {
  source?: string;
  status?: string;
  _count: { _all: number };
};

type FocusRow = { state: string; _sum: { seconds: number | null } };

type UserRow = {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: Date;
  academicProfile: Prisma.JsonValue;
  _count: { history: number; attempts: number };
};

// grouped rows to a lookup like { youtube: 12 }
function getCounts(rows: CountRow[], field: "source" | "status") {
  const result: Record<string, number> = {};
  for (const row of rows) {
    result[row[field] as string] = row._count._all;
  }
  return result;
}

function orZero(value: number | null | undefined) {
  if (value === null || value === undefined) return 0;
  return value;
}

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async analytics(days: number) {
    const since = startOfRange(days);
    const weekAgo = new Date(Date.now() - 7 * DAY);

    // only users with a verified email count, unverified ones may be fake
    const verified = { emailVerifiedAt: { not: null } };

    const users = await this.prisma.user.count({ where: verified });
    const newUsers = await this.prisma.user.count({
      where: { createdAt: { gte: since }, emailVerifiedAt: { not: null } },
    });
    // active = watched something in the last 7 days
    const activeThisWeek = await this.prisma.watchHistory.findMany({
      where: { watchedAt: { gte: weekAgo } },
      distinct: ["userId"],
      select: { userId: true },
    });
    const videosBySource = await this.prisma.video.groupBy({
      by: ["source"],
      _count: { _all: true },
    });
    const videosByStatus = await this.prisma.video.groupBy({
      by: ["status"],
      _count: { _all: true },
    });
    const partsByStatus = await this.prisma.videoPart.groupBy({
      by: ["status"],
      _count: { _all: true },
    });
    const quizTotals = await this.prisma.quizAttempt.aggregate({
      _count: { _all: true },
      _sum: { score: true, total: true },
    });
    const focusByState = await this.prisma.attentionLog.groupBy({
      by: ["state"],
      _sum: { seconds: true },
    });
    const reports = await this.prisma.report.count();
    const signups = await this.prisma.user.findMany({
      where: { createdAt: { gte: since }, emailVerifiedAt: { not: null } },
      select: { createdAt: true },
    });
    const quizzes = await this.prisma.quizAttempt.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true },
    });
    const profiles = await this.prisma.user.findMany({
      where: verified,
      select: { academicProfile: true },
    });
    const missedTopics = await this.hardestTopics();
    const topVideos = await this.topVideos();
    const recentUsers = await this.prisma.user.findMany({
      where: verified,
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        academicProfile: true,
        _count: { select: { history: true, attempts: true } },
      },
    });

    // profiles of the learners who filled in the form
    const filled = [];
    for (const row of profiles) {
      const profile = readProfile(row.academicProfile);
      if (profile !== null) filled.push(profile);
    }
    const levels = [];
    const subjects = [];
    const goals = [];
    for (const profile of filled) {
      levels.push(profile.level);
      for (const subject of profile.subjects) subjects.push(subject);
      if (profile.goal) goals.push(profile.goal);
    }

    const sources = getCounts(videosBySource, "source");
    const videoStatuses = getCounts(videosByStatus, "status");
    const partStatuses = getCounts(partsByStatus, "status");

    const signupDates = [];
    for (const row of signups) signupDates.push(row.createdAt);
    const quizDates = [];
    for (const row of quizzes) quizDates.push(row.createdAt);

    return {
      days,
      totals: {
        users,
        newUsers,
        activeThisWeek: activeThisWeek.length,
        profilesFilled: filled.length,
        youtubeVideos: orZero(sources.youtube),
        uploads: orZero(sources.upload),
        videosFailed: orZero(videoStatuses.failed),
        partsReady: orZero(partStatuses.ready),
        partsFailed: orZero(partStatuses.failed),
        quizzes: quizTotals._count._all,
        averageScore: percent(
          orZero(quizTotals._sum.score),
          orZero(quizTotals._sum.total),
        ),
        reports,
      },
      signupsByDay: countByDay(signupDates, days),
      quizzesByDay: countByDay(quizDates, days),
      levels: topValues(levels, 10),
      subjects: topValues(subjects, 8),
      goals: topValues(goals, 5),
      focus: this.focusMinutes(focusByState),
      missedTopics,
      topVideos,
      recentUsers: this.formatUsers(recentUsers),
    };
  }

  // seconds in each focus state, as minutes, biggest first
  focusMinutes(rows: FocusRow[]) {
    const focus = [];
    for (const row of rows) {
      const seconds = orZero(row._sum.seconds);
      focus.push({ name: row.state, minutes: Math.round(seconds / 60) });
    }
    focus.sort(function (a, b) {
      return b.minutes - a.minutes;
    });
    return focus;
  }

  formatUsers(users: UserRow[]) {
    const result = [];
    for (const user of users) {
      const profile = readProfile(user.academicProfile);
      let level = null;
      if (profile) level = profile.level;
      result.push({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        joinedAt: user.createdAt,
        level,
        videosWatched: user._count.history,
        quizzes: user._count.attempts,
      });
    }
    return result;
  }

  // topics answered wrongly most often, from the latest 500 quizzes
  async hardestTopics() {
    const attempts = await this.prisma.quizAttempt.findMany({
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    if (attempts.length === 0) return [];

    const conditions = [];
    const answered = [];
    for (const attempt of attempts) {
      conditions.push({ videoId: attempt.videoId, part: attempt.part });
      answered.push({
        videoId: attempt.videoId,
        part: attempt.part,
        answers: attempt.answers as Record<string, number>,
      });
    }

    const questions = await this.prisma.question.findMany({
      where: { OR: conditions },
      select: {
        id: true,
        videoId: true,
        part: true,
        topic: true,
        correctIndex: true,
      },
    });
    const counted = countMissedTopics(answered, questions);
    return counted.slice(0, 8);
  }

  // lectures watched by the most learners, with the average quiz score
  async topVideos() {
    const watched = await this.prisma.watchHistory.groupBy({
      by: ["videoId"],
      _count: { userId: true },
      orderBy: { _count: { userId: "desc" } },
      take: 10,
    });
    const ids = [];
    for (const row of watched) ids.push(row.videoId);

    const videos = await this.prisma.video.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true, source: true },
    });
    const scores = await this.prisma.quizAttempt.groupBy({
      by: ["videoId"],
      where: { videoId: { in: ids } },
      _sum: { score: true, total: true },
    });

    const result = [];
    for (const row of watched) {
      const video = videos.find((v) => v.id === row.videoId);
      const score = scores.find((s) => s.videoId === row.videoId);

      let title = "Deleted video";
      let source = "youtube";
      if (video) {
        title = video.title;
        source = video.source;
      }
      let scoreSum = 0;
      let scoreTotal = 0;
      if (score) {
        scoreSum = orZero(score._sum.score);
        scoreTotal = orZero(score._sum.total);
      }
      result.push({
        id: row.videoId,
        title,
        source,
        learners: row._count.userId,
        averageScore: percent(scoreSum, scoreTotal),
      });
    }
    return result;
  }
}
