import { readFileSync } from "node:fs";

import { vi } from "vitest";

import { PrismaService } from "../src/common/prisma.service.js";
import { StorageService } from "../src/common/storage.service.js";
import { redis } from "../src/common/redis.js";
import { config } from "../src/config.js";
import { ProcessingService } from "../src/processing/processing.service.js";
import {
  createTestApp,
  multipart,
  newUser,
  resetData,
  seedReadyVideo,
  videoFixture,
} from "./helpers.js";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { Client } from "./helpers.js";

let app: NestFastifyApplication;
let prisma: PrismaService;

beforeAll(async () => {
  app = await createTestApp();
  prisma = app.get(PrismaService);
  await resetData(prisma);
});
afterAll(async () => {
  await app.close();
});

function upload(
  client: Client,
  name: string,
  content: Buffer,
  type: string,
  title: string,
) {
  const form = multipart({ title: title }, { name, content, type });
  return client.send("POST", "/api/videos/upload", form.body, {
    "content-type": form.contentType,
  });
}

describe("adding YouTube videos", () => {
  it("adds a video from any link form, with title and length from YouTube", async () => {
    const user = await newUser(app);
    const res = await user.client.post("/api/videos/youtube", {
      url: "https://youtu.be/abcdefghij1?t=30",
    });
    expect(res.statusCode).toBe(200);

    const video = await prisma.video.findUnique({
      where: { id: res.json().id },
    });
    expect(video).toMatchObject({
      youtubeId: "abcdefghij1",
      source: "youtube",
      duration: 600,
      status: "preparing",
    });
    expect(video!.title).toContain("Binary Search Trees");
  });

  it("prepares a YouTube video once and shares it between users", async () => {
    const a = await newUser(app);
    const b = await newUser(app);
    const first = await a.client.post("/api/videos/youtube", {
      url: "abcdefghij2",
    });
    const second = await b.client.post("/api/videos/youtube", {
      url: "https://www.youtube.com/watch?v=abcdefghij2",
    });
    expect(second.json().id).toBe(first.json().id);

    const count = await prisma.video.count({
      where: { youtubeId: "abcdefghij2" },
    });
    expect(count).toBe(1);

    const list = await b.client.get("/api/videos");
    expect(list.json()).toHaveLength(1);
  });

  it("lets people add the same new video at the same moment, with no error", async () => {
    const users = [await newUser(app), await newUser(app), await newUser(app)];
    const results = await Promise.all([
      users[0].client.post("/api/videos/youtube", { url: "abcdefghij4" }),
      users[1].client.post("/api/videos/youtube", { url: "abcdefghij4" }),
      users[2].client.post("/api/videos/youtube", { url: "abcdefghij4" }),
    ]);
    expect(results[0].statusCode).toBe(200);
    expect(results[1].statusCode).toBe(200);
    expect(results[2].statusCode).toBe(200);

    // one shared video
    expect(results[1].json().id).toBe(results[0].json().id);
    expect(results[2].json().id).toBe(results[0].json().id);

    const count = await prisma.video.count({
      where: { youtubeId: "abcdefghij4" },
    });
    expect(count).toBe(1);

    for (const user of users) {
      const list = await user.client.get("/api/videos");
      expect(list.json()).toHaveLength(1);
    }
  });

  it("refuses a YouTube video that isn't educational", async () => {
    const user = await newUser(app);
    const res = await user.client.post("/api/videos/youtube", {
      url: "musicvideo1",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/only supports educational videos/);

    const count = await prisma.video.count({
      where: { youtubeId: "musicvideo1" },
    });
    expect(count).toBe(0);
  });

  it("answers 404 for a YouTube video that doesn't exist", async () => {
    const user = await newUser(app);
    const res = await user.client.post("/api/videos/youtube", {
      url: "missing0001",
    });
    expect(res.statusCode).toBe(404);
  });

  it("a failed video can be added again and is prepared again", async () => {
    const user = await newUser(app);
    const res = await user.client.post("/api/videos/youtube", {
      url: "abcdefghij3",
    });
    const id = res.json().id;
    await prisma.video.update({
      where: { id: id },
      data: { status: "failed", error: "no captions" },
    });
    await user.client.post("/api/videos/youtube", { url: "abcdefghij3" });

    const video = await prisma.video.findUnique({ where: { id: id } });
    expect(video!.status).toBe("preparing");
  });
});

describe("uploading videos", () => {
  it("accepts a real video, stores it and lists it", async () => {
    const user = await newUser(app);
    const res = await upload(
      user.client,
      "lecture.webm",
      readFileSync(videoFixture()),
      "video/webm",
      "My lecture",
    );
    expect(res.statusCode).toBe(201);

    const video = await prisma.video.findUnique({
      where: { id: res.json().id },
    });
    expect(video!.storageKey).toMatch(/^videos\/.+\/source\.webm$/);

    const res2 = await user.client.get("/api/videos");
    const list = res2.json();
    expect(list[0]).toMatchObject({
      title: "My lecture",
      source: "upload",
      status: "preparing",
    });
  });

  it("takes the title from the file name without its extension, also in capital letters", async () => {
    const user = await newUser(app);
    const res = await upload(
      user.client,
      "Lecture One.MP4",
      readFileSync(videoFixture()),
      "video/mp4",
      "", // no title typed
    );
    expect(res.statusCode).toBe(201);

    const video = await prisma.video.findUnique({
      where: { id: res.json().id },
    });
    expect(video!.title).toBe("Lecture One");
  });

  it("leaves no video behind when saving the file to storage fails", async () => {
    const user = await newUser(app);
    vi.spyOn(app.get(StorageService), "uploadFile").mockRejectedValueOnce(
      new Error("storage is down"),
    );
    const res = await upload(
      user.client,
      "lecture.webm",
      readFileSync(videoFixture()),
      "video/webm",
      "My lecture",
    );
    expect(res.statusCode).toBe(500);

    const count = await prisma.video.count({ where: { ownerId: user.id } });
    expect(count).toBe(0);

    const list = await user.client.get("/api/videos");
    expect(list.json()).toHaveLength(0);
  });

  it("refuses a wrong file type, a fake video and a missing file", async () => {
    const user = await newUser(app);

    const res1 = await upload(
      user.client,
      "virus.exe",
      Buffer.from("MZ..."),
      "application/octet-stream",
      "My lecture",
    );
    expect(res1.statusCode).toBe(400);

    const res2 = await upload(
      user.client,
      "lecture.mp4",
      Buffer.from("just some text pretending to be a video"),
      "video/mp4",
      "My lecture",
    );
    expect(res2.statusCode).toBe(400);

    const empty = multipart({ title: "nothing" });
    const res3 = await user.client.send(
      "POST",
      "/api/videos/upload",
      empty.body,
      { "content-type": empty.contentType },
    );
    expect(res3.statusCode).toBe(400);
  });

  it("refuses a file bigger than the limit", async () => {
    const user = await newUser(app);
    // a valid webm header followed by too many bytes
    const big = Buffer.concat([
      readFileSync(videoFixture()),
      Buffer.alloc(config.MAX_UPLOAD_MB * 1024 * 1024 + 10),
    ]);
    const res = await upload(
      user.client,
      "big.webm",
      big,
      "video/webm",
      "My lecture",
    );
    expect(res.statusCode).toBe(413);

    const count = await prisma.video.count({ where: { title: "big" } });
    expect(count).toBe(0);
  });

  it("stops one account from uploading more than the daily limit", async () => {
    const user = await newUser(app);
    const file = readFileSync(videoFixture());
    const codes = [];
    for (let i = 0; i <= config.UPLOADS_PER_USER_PER_DAY; i++) {
      const res = await upload(
        user.client,
        `v${i}.webm`,
        file,
        "video/webm",
        "My lecture",
      );
      codes.push(res.statusCode);
    }
    expect(codes.slice(0, -1).every((c) => c === 201)).toBe(true);
    expect(codes[codes.length - 1]).toBe(429);
  });
});

describe("watching", () => {
  it("returns the watch details without quiz answers", async () => {
    const user = await newUser(app);
    const video = await seedReadyVideo(prisma, user.id);

    const res = await user.client.get(`/api/videos/${video.id}`);
    const details = res.json();
    expect(details).toMatchObject({
      status: "ready",
      duration: 400,
      notes: "",
      lastPosition: 0,
    });
    expect(details.parts).toHaveLength(4);
    expect(details.parts[0]).toMatchObject({
      number: 1,
      status: "ready",
      start: 0,
      end: 100,
      quizDone: false,
    });
    expect(details.slides).toHaveLength(4);
    expect(JSON.stringify(details)).not.toContain("correctIndex");
  });

  it("saves notes and the position, and records history", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    await client.put(`/api/videos/${video.id}/notes`, {
      notes: "Graph = nodes + edges",
    });
    await client.put(`/api/videos/${video.id}/progress`, { position: 123 });

    const res = await client.get(`/api/videos/${video.id}`);
    const details = res.json();
    expect(details.notes).toBe("Graph = nodes + edges");
    expect(details.lastPosition).toBe(123);

    const history = await client.get("/api/account/history");
    expect(history.json()[0].videoId).toBe(video.id);
  });

  it("prepares only the part being watched and the next one", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    await prisma.videoPart.updateMany({
      where: { videoId: video.id },
      data: { status: "waiting" },
    });

    await client.get(`/api/videos/${video.id}`); // at 0 s: parts 1 and 2
    let parts = await prisma.videoPart.findMany({
      where: { videoId: video.id },
      orderBy: { number: "asc" },
    });
    expect(parts.map((p) => p.status)).toEqual([
      "queued",
      "queued",
      "waiting",
      "waiting",
    ]);

    // in part 3: parts 3 and 4
    await client.put(`/api/videos/${video.id}/progress`, { position: 250 });
    parts = await prisma.videoPart.findMany({
      where: { videoId: video.id },
      orderBy: { number: "asc" },
    });
    expect(parts.map((p) => p.status)).toEqual([
      "queued",
      "queued",
      "queued",
      "queued",
    ]);
  });

  it("stops one account from using more AI than the daily limit", async () => {
    const user = await newUser(app);
    const client = user.client;
    let started = 0;
    for (let i = 0; i < 5; i++) {
      const video = await seedReadyVideo(prisma, user.id);
      await prisma.videoPart.updateMany({
        where: { videoId: video.id },
        data: { status: "waiting" },
      });
      await client.get(`/api/videos/${video.id}`);
      const queued = await prisma.videoPart.count({
        where: { videoId: video.id, status: "queued" },
      });
      started = started + queued;
    }
    expect(started).toBe(config.AI_PARTS_PER_USER_PER_DAY);

    // the quiz of a part that wasn't started says why
    const last = await prisma.libraryItem.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    });
    const res = await client.get(`/api/videos/${last!.videoId}/quiz/1`);
    expect(res.json()).toEqual({ state: "limit" });
  });

  // a lecture whose 4 parts are waiting to be made, opened by this user
  async function openWaitingLecture(user: { id: string; client: Client }) {
    const video = await seedReadyVideo(prisma, user.id);
    await prisma.videoPart.updateMany({
      where: { videoId: video.id },
      data: { status: "waiting" },
    });
    await user.client.get(`/api/videos/${video.id}`);

    const started = await prisma.videoPart.count({
      where: { videoId: video.id, status: "queued" },
    });
    return { video: video, started: started };
  }

  it("stops everybody when all users together used the day's AI budget", async () => {
    const processing = app.get(ProcessingService);
    await redis.set(
      processing.allKey(),
      String(config.AI_PARTS_PER_DAY_ALL_USERS),
    );

    try {
      const user = await newUser(app);
      const lecture = await openWaitingLecture(user);
      expect(lecture.started).toBe(0);

      const res = await user.client.get(
        `/api/videos/${lecture.video.id}/quiz/1`,
      );
      expect(res.json()).toEqual({ state: "limit", reason: "all-users" });
    } finally {
      await redis.del(processing.allKey());
    }

    // the next day's budget is a new counter: work starts again
    const again = await newUser(app);
    const lecture2 = await openWaitingLecture(again);
    expect(lecture2.started).toBeGreaterThan(0);
  });

  it("stops the accounts of one network together, other networks are not affected", async () => {
    const first = await newUser(app);
    const second = await newUser(app);
    const other = await newUser(app);
    // the first two accounts share one network address
    second.client.ip = first.client.ip;

    const processing = app.get(ProcessingService);
    const key = processing.ipKey(first.client.ip);
    await redis.set(key, String(config.AI_PARTS_PER_IP_PER_DAY));

    try {
      const blocked = await openWaitingLecture(second);
      expect(blocked.started).toBe(0);
      const res = await second.client.get(
        `/api/videos/${blocked.video.id}/quiz/1`,
      );
      expect(res.json()).toEqual({ state: "limit", reason: "ip" });

      const fine = await openWaitingLecture(other);
      expect(fine.started).toBeGreaterThan(0);
    } finally {
      await redis.del(key);
    }
  });

  it("starts no new AI work while the AI service is asked to slow down, and goes on afterwards", async () => {
    const processing = app.get(ProcessingService);
    await processing.pauseAi();

    try {
      const user = await newUser(app);
      const lecture = await openWaitingLecture(user);
      expect(lecture.started).toBe(0);

      const res = await user.client.get(
        `/api/videos/${lecture.video.id}/quiz/1`,
      );
      expect(res.json()).toEqual({ state: "limit", reason: "busy" });
    } finally {
      await redis.del("ai:paused");
    }

    const user2 = await newUser(app);
    const lecture2 = await openWaitingLecture(user2);
    expect(lecture2.started).toBeGreaterThan(0);
  });

  it("pauses all uploads for the day when the uploads of all users used the budget", async () => {
    const user = await newUser(app);
    const file = readFileSync(videoFixture());
    const oldLimit = config.UPLOADS_PER_DAY_ALL_USERS;
    config.UPLOADS_PER_DAY_ALL_USERS = 0;

    try {
      const res = await upload(
        user.client,
        "v.webm",
        file,
        "video/webm",
        "My lecture",
      );
      expect(res.statusCode).toBe(429);
      expect(res.json().message).toMatch(/paused for today/);
    } finally {
      config.UPLOADS_PER_DAY_ALL_USERS = oldLimit;
    }
  });

  it("deleting your own upload removes it everywhere; deleting a shared YouTube video only removes it from your library", async () => {
    const owner = await newUser(app);
    const res = await upload(
      owner.client,
      "mine.webm",
      readFileSync(videoFixture()),
      "video/webm",
      "My lecture",
    );
    const up = res.json();
    const del = await owner.client.delete(`/api/videos/${up.id}`);
    expect(del.statusCode).toBe(200);

    const count = await prisma.video.count({ where: { id: up.id } });
    expect(count).toBe(0);

    const a = await newUser(app);
    const b = await newUser(app);
    const res2 = await a.client.post("/api/videos/youtube", {
      url: "abcdefghij4",
    });
    const shared = res2.json();
    await b.client.post("/api/videos/youtube", { url: "abcdefghij4" });
    await a.client.delete(`/api/videos/${shared.id}`);

    const count2 = await prisma.video.count({ where: { id: shared.id } });
    expect(count2).toBe(1);

    const listB = await b.client.get("/api/videos");
    expect(listB.json()).toHaveLength(1);
    const listA = await a.client.get("/api/videos");
    expect(listA.json()).toHaveLength(0);
  });
});
