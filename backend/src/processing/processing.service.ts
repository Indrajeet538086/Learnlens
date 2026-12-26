import { InjectQueue } from "@nestjs/bullmq";
import { Injectable } from "@nestjs/common";

import { partsNeeded } from "../common/parts.js";
import { PrismaService } from "../common/prisma.service.js";
import { redis } from "../common/redis.js";
import { config } from "../config.js";
import type { Queue } from "bullmq";

// finished jobs are removed from Redis, results are in the database
const JOB_OPTIONS = { removeOnComplete: true, removeOnFail: true };

// a part that hits the AI rate limit is retried after 30 s, then 60 s
const PART_OPTIONS = Object.assign({}, JOB_OPTIONS, {
  attempts: 3,
  backoff: { type: "exponential", delay: 30_000 },
});

// while this key exists, no new AI work is started (see pauseAi)
const PAUSE_KEY = "ai:paused";

function makePartOptions(videoId: string, number: number) {
  return Object.assign({}, PART_OPTIONS, {
    jobId: `part-${videoId}-${number}`,
    priority: number,
  });
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

// how many parts a counter in Redis has counted
async function readCount(key: string) {
  const value = await redis.get(key);
  if (!value) return 0;
  return Number(value);
}

// add 1 to a daily counter
async function addOne(key: string) {
  await redis.incr(key);
  await redis.expire(key, 2 * 86400);
}

// puts work on the queue, used by the API and the worker
@Injectable()
export class ProcessingService {
  constructor(
    @InjectQueue("video") private readonly queue: Queue,
    private readonly prisma: PrismaService,
  ) {}

  // first step after a video is added
  async queuePrepare(videoId: string) {
    const options = Object.assign({}, JOB_OPTIONS, {
      jobId: `prepare-${videoId}`,
    });
    await this.queue.add("prepare", { videoId }, options);
  }

  // the daily counters (the free Groq account has a limit, so we count what we use)
  userKey(userId: string) {
    return `quota:parts:${userId}:${today()}`;
  }

  allKey() {
    return `quota:parts:all:${today()}`;
  }

  ipKey(ip: string) {
    return `quota:parts:ip:${ip}:${today()}`;
  }

  // parts this user can still have made today
  async partsLeft(userId: string) {
    const used = await readCount(this.userKey(userId));
    return Math.max(0, config.AI_PARTS_PER_USER_PER_DAY - used);
  }

  // Why no new AI work can start now, or null when it can:
  //   "busy"      the AI service told us to slow down, so we wait a few minutes
  //   "all-users" every user together used the day's budget
  //   "user"      this user used their share
  //   "ip"        too many parts were made from this network address
  async whyNot(userId: string, ip?: string) {
    if (await redis.exists(PAUSE_KEY)) return "busy";

    const all = await readCount(this.allKey());
    if (all >= config.AI_PARTS_PER_DAY_ALL_USERS) return "all-users";

    if ((await this.partsLeft(userId)) <= 0) return "user";

    if (ip) {
      const fromIp = await readCount(this.ipKey(ip));
      if (fromIp >= config.AI_PARTS_PER_IP_PER_DAY) return "ip";
    }
    return null;
  }

  // the AI service said "too many requests": start no new work for a few minutes
  async pauseAi() {
    await redis.set(PAUSE_KEY, "1", "EX", config.AI_PAUSE_MINUTES * 60);
  }

  async countPart(userId: string, ip?: string) {
    await addOne(this.userKey(userId));
    await addOne(this.allKey());
    if (ip) await addOne(this.ipKey(ip));
  }

  // called when someone opens a video and while they watch it:
  // starts the current and the next part if they have not started yet.
  // Each started part counts against the daily limits.
  async ensureParts(
    videoId: string,
    duration: number,
    position: number,
    userId: string,
    ip?: string,
  ) {
    for (const number of partsNeeded(duration, position)) {
      if (await this.whyNot(userId, ip)) return;
      // updateMany with a status check so two requests can't queue the same part
      const claimed = await this.prisma.videoPart.updateMany({
        where: { videoId, number, status: "waiting" },
        data: { status: "queued", error: null },
      });
      if (claimed.count > 0) {
        await this.countPart(userId, ip);
        // earlier parts first
        await this.queue.add(
          "part",
          { videoId, number },
          makePartOptions(videoId, number),
        );
      }
    }
  }

  // try again after a part failed
  async retryPart(
    videoId: string,
    number: number,
    userId: string,
    ip?: string,
  ) {
    if (await this.whyNot(userId, ip)) return;
    const reset = await this.prisma.videoPart.updateMany({
      where: { videoId, number, status: "failed" },
      data: { status: "queued", error: null },
    });
    if (reset.count > 0) {
      await this.countPart(userId, ip);
      await this.queue.add(
        "part",
        { videoId, number },
        makePartOptions(videoId, number),
      );
    }
  }
}
