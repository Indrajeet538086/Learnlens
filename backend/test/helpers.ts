import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

import { Test } from "@nestjs/testing";

import { vi } from "vitest";

import { AppModule } from "../src/app.module.js";
import { configureApp, createAdapter } from "../src/app.setup.js";
import { CaptchaService } from "../src/auth/captcha.service.js";
import { MailService } from "../src/common/mail.service.js";

import { redis } from "../src/common/redis.js";
import { StorageService } from "../src/common/storage.service.js";
import { AiService } from "../src/processing/ai.service.js";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import type { PrismaService } from "../src/common/prisma.service.js";
import type { Segment } from "../src/processing/captions.js";
import type { Frame } from "../src/processing/media.js";

// fake AI so tests are free and always give the same answer
export const fakeAi = {
  writeFeedback: vi.fn(async () => ({
    summary: "Good work on the basics.",
    recommendations: ["Revise topic B"],
  })),
  makePartMaterial: vi.fn(),
  describeBoard: vi.fn<(frames: Frame[]) => Promise<string[]>>(async () => []),
  transcribe: vi.fn<(audioPath: string, offset: number) => Promise<Segment[]>>(
    async () => [],
  ),
};

// fake mail: keeps the emails here so tests can read the code
export const sentMail: { to: string; name: string; code: string }[] = [];
export const fakeMail = {
  sendVerificationCode: vi.fn(
    async (to: string, name: string, code: string) => {
      sentMail.push({ to, name, code });
    },
  ),
};

// fake captcha: only the token "human" passes
export const HUMAN = "human";
export const fakeCaptcha = {
  verify: vi.fn(async (token: string) => token === HUMAN),
};

// the code from the newest email sent to this address
export function lastCode(email: string) {
  for (let i = sentMail.length - 1; i >= 0; i--) {
    if (sentMail[i].to === email) {
      return sentMail[i].code;
    }
  }
  throw new Error("no email was sent to " + email);
}

// fake YouTube API: "missing" in an id means it does not exist,
// "music" means the Music category, anything else is Education
export const youtubeCalls: string[] = [];

function fakeYoutubeApi(url: string) {
  youtubeCalls.push(url);

  if (url.includes("/search")) {
    const found = ["aaaaaaaaaa1", "aaaaaaaaaa2", "aaaaaaaaaa3", "musicvideo1"];
    const items = [];
    for (const videoId of found) {
      items.push({ id: { videoId: videoId } });
    }
    return { items: items, nextPageToken: "NEXT" };
  }

  const idParam = new URL(url).searchParams.get("id");
  let ids: string[] = [];
  if (idParam) {
    ids = idParam.split(",");
  }

  const items = [];
  for (const id of ids) {
    if (id.includes("missing")) {
      continue;
    }
    let category = "27";
    if (id.includes("music")) {
      category = "10";
    }
    items.push({
      id: id,
      snippet: {
        title: "Lecture " + id + ": Binary Search Trees | Data Structures",
        channelTitle: "Test Channel",
        publishedAt: "2025-01-01T00:00:00Z",
        categoryId: category,
        thumbnails: {
          high: { url: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" },
        },
      },
      contentDetails: { duration: "PT10M" },
      statistics: { viewCount: "12345" },
    });
  }
  return { items: items };
}

const realFetch = globalThis.fetch;

vi.stubGlobal(
  "fetch",
  async (input: string | URL | Request, init?: RequestInit) => {
    let url = String(input);
    if (input instanceof Request) {
      url = input.url;
    }

    if (url.startsWith("https://www.googleapis.com/youtube/v3")) {
      return new Response(JSON.stringify(fakeYoutubeApi(url)), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return realFetch(input, init);
  },
);

export async function createTestApp() {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AiService)
    .useValue(fakeAi)
    .overrideProvider(MailService)
    .useValue(fakeMail)
    .overrideProvider(CaptchaService)
    .useValue(fakeCaptcha)
    .compile();

  const app =
    moduleRef.createNestApplication<NestFastifyApplication>(createAdapter());
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  await app.get(StorageService).makeBucketIfMissing();
  return app;
}

// empties every table and the test Redis, so each test file starts clean
export async function resetData(prisma: PrismaService) {
  const tables = await prisma.$queryRawUnsafe<{ tablename: string }[]>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'",
  );
  const names = [];
  for (const t of tables) {
    names.push('"' + t.tablename + '"');
  }
  await prisma.$executeRawUnsafe(
    "TRUNCATE " + names.join(", ") + " RESTART IDENTITY CASCADE",
  );
  await redis.flushdb();
  youtubeCalls.length = 0;
  sentMail.length = 0;
  vi.clearAllMocks();
}

// a fake browser: keeps cookies and has its own IP address
let ipCounter = 1;

export class Client {
  cookies = new Map<string, string>();
  ip = "10.0." + Math.floor(ipCounter / 250) + "." + ((ipCounter++ % 250) + 1);

  constructor(private readonly app: NestFastifyApplication) {}

  async send(
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    body?: unknown,
    headers?: Record<string, string>,
  ) {
    const sendHeaders: Record<string, string> = { "x-forwarded-for": this.ip };

    const pairs = [];
    for (const [name, value] of this.cookies) {
      pairs.push(name + "=" + value);
    }
    if (pairs.length > 0) {
      sendHeaders.cookie = pairs.join("; ");
    }

    if (headers) {
      for (const key of Object.keys(headers)) {
        sendHeaders[key] = headers[key];
      }
    }

    const res = await this.app.inject({
      method: method,
      url: url,
      payload: body as never,
      headers: sendHeaders,
    });

    // remember new cookies, forget expired ones
    for (const c of res.cookies) {
      let expired = c.value === "";
      if (c.expires && c.expires.getTime() < Date.now()) {
        expired = true;
      }
      if (expired) {
        this.cookies.delete(c.name);
      } else {
        this.cookies.set(c.name, c.value);
      }
    }
    return res;
  }

  get(url: string, headers?: Record<string, string>) {
    return this.send("GET", url, undefined, headers);
  }

  post(url: string, body?: unknown, headers?: Record<string, string>) {
    return this.send("POST", url, body, headers);
  }

  put(url: string, body?: unknown) {
    return this.send("PUT", url, body);
  }

  delete(url: string) {
    return this.send("DELETE", url);
  }
}

let emailCounter = 1;

// signs up, reads the code from the fake mail and verifies, so the client ends up logged in
export async function signUp(client: Client, email: string, name?: string) {
  if (name === undefined) {
    name = "Test Student";
  }

  const res = await client.post("/api/auth/register", {
    name: name,
    email: email,
    password: "a-good-password",
    captcha: HUMAN,
  });
  if (res.statusCode !== 201) {
    throw new Error("register failed: " + res.statusCode + " " + res.body);
  }

  const verified = await client.post("/api/auth/verify-email", {
    email: email,
    code: lastCode(email),
  });
  if (verified.statusCode !== 200) {
    throw new Error(
      "verify failed: " + verified.statusCode + " " + verified.body,
    );
  }
  return verified.json().id;
}

// a new logged in user
export async function newUser(app: NestFastifyApplication, name?: string) {
  if (name === undefined) {
    name = "Test Student";
  }

  const client = new Client(app);
  const email = "user" + emailCounter++ + "-" + Date.now() + "@example.com";
  const id = await signUp(client, email, name);
  return { client: client, email: email, id: id };
}

// a finished lecture put straight in the database:
// ready, 4 parts, transcript, slides, 5 questions per part (right answer is always index 1)
export async function seedReadyVideo(
  prisma: PrismaService,
  userId: string,
  youtubeId?: string,
) {
  if (youtubeId === undefined) {
    youtubeId = "seed" + Math.random().toString(36).slice(2, 9);
  }

  const video = await prisma.video.create({
    data: {
      source: "youtube",
      youtubeId: youtubeId.slice(0, 11),
      title: "Seeded lecture: Graphs",
      channel: "Test",
      duration: 400,
      status: "ready",
    },
  });
  await prisma.libraryItem.create({
    data: { userId: userId, videoId: video.id },
  });

  for (let part = 1; part <= 4; part++) {
    await prisma.videoPart.create({
      data: {
        videoId: video.id,
        number: part,
        status: "ready",
        topics: [{ name: "Topic " + part, summary: "About topic " + part }],
      },
    });

    await prisma.slide.create({
      data: {
        videoId: video.id,
        part: part,
        position: 0,
        title: "Slide " + part,
        bullets: ["a", "b"],
        startTime: (part - 1) * 100,
      },
    });

    const questions = [];
    for (let i = 0; i < 5; i++) {
      questions.push({
        videoId: video.id,
        part: part,
        topic: "Topic " + part,
        text: "Question " + part + "." + i,
        options: ["w", "right", "x", "y"],
        correctIndex: 1,
        explanation: "because",
      });
    }
    await prisma.question.createMany({ data: questions });
  }

  await prisma.transcriptSegment.create({
    data: { videoId: video.id, start: 1, end: 5, text: "Hello class" },
  });
  return video;
}

// a small real video (8 seconds) made with ffmpeg, for upload tests
export function videoFixture() {
  const path = "/tmp/fixture.webm";
  if (!existsSync(path)) {
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc=duration=8:size=320x180:rate=10",
      "-f",
      "lavfi",
      "-i",
      "sine=duration=8",
      "-shortest",
      "-c:v",
      "libvpx-vp9",
      "-b:v",
      "60k",
      "-c:a",
      "libopus",
      path,
    ]);
  }
  return path;
}

// builds a multipart/form-data body by hand: the text fields first, then the file
export function multipart(
  fields: Record<string, string>,
  file?: { name: string; content: Buffer; type: string },
) {
  const boundary = "----test" + Date.now();
  const parts: Buffer[] = [];

  for (const name of Object.keys(fields)) {
    const text =
      "--" +
      boundary +
      "\r\n" +
      'Content-Disposition: form-data; name="' +
      name +
      '"\r\n\r\n' +
      fields[name] +
      "\r\n";
    parts.push(Buffer.from(text));
  }

  if (file) {
    const head =
      "--" +
      boundary +
      "\r\n" +
      'Content-Disposition: form-data; name="file"; filename="' +
      file.name +
      '"\r\n' +
      "Content-Type: " +
      file.type +
      "\r\n\r\n";
    parts.push(Buffer.from(head));
    parts.push(file.content);
    parts.push(Buffer.from("\r\n"));
  }

  parts.push(Buffer.from("--" + boundary + "--\r\n"));
  return {
    body: Buffer.concat(parts),
    contentType: "multipart/form-data; boundary=" + boundary,
  };
}
