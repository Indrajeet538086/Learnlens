import { PrismaService } from "../src/common/prisma.service.js";
import {
  Client,
  createTestApp,
  newUser,
  resetData,
  seedReadyVideo,
} from "./helpers.js";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";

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

describe("one user can't reach another user's data", () => {
  it("every video route answers 404 to a stranger and changes nothing", async () => {
    const owner = await newUser(app, "Owner");
    const stranger = await newUser(app, "Stranger");
    const video = await seedReadyVideo(prisma, owner.id);
    await owner.client.put(`/api/videos/${video.id}/notes`, {
      notes: "my private notes",
    });
    const v = `/api/videos/${video.id}`;
    const s = stranger.client;

    const attempts = [
      await s.get(v),
      await s.put(`${v}/notes`, { notes: "overwritten" }),
      await s.put(`${v}/progress`, { position: 10 }),
      await s.get(`${v}/quiz/1`),
      await s.post(`${v}/quiz/1`, { answers: [] }),
      await s.post(`${v}/attention`, {
        events: [{ videoTime: 1, state: "focused", seconds: 1 }],
      }),
      await s.get(`${v}/report`),
      await s.post(`${v}/parts/1/retry`),
      await s.delete(v),
      await s.delete(`/api/account/history/${video.id}`), // only touches the stranger's own history
    ];
    const codes = [];
    for (let i = 0; i < 9; i++) {
      codes.push(attempts[i].statusCode);
    }
    expect(codes).toEqual([404, 404, 404, 404, 404, 404, 404, 404, 404]);

    // the owner's data is untouched
    const res = await owner.client.get(v);
    expect(res.json().notes).toBe("my private notes");

    const quizCount = await prisma.quizAttempt.count({
      where: { videoId: video.id },
    });
    expect(quizCount).toBe(0);

    const logCount = await prisma.attentionLog.count({
      where: { videoId: video.id },
    });
    expect(logCount).toBe(0);

    const videoCount = await prisma.video.count({ where: { id: video.id } });
    expect(videoCount).toBe(1);
  });

  it("the library only lists the user's own videos", async () => {
    const a = await newUser(app);
    const b = await newUser(app);
    await seedReadyVideo(prisma, a.id);

    const listB = await b.client.get("/api/videos");
    expect(listB.json()).toEqual([]);

    const listA = await a.client.get("/api/videos");
    expect(listA.json()).toHaveLength(1);
  });

  it("every personal route needs a login", async () => {
    const guest = new Client(app);
    const id = "00000000-0000-4000-8000-000000000000";
    const routes = [
      ["GET", "/api/auth/me"],
      ["GET", "/api/videos"],
      ["POST", "/api/videos/youtube"],
      ["POST", "/api/videos/upload"],
      ["GET", `/api/videos/${id}`],
      ["PUT", `/api/videos/${id}/notes`],
      ["PUT", `/api/videos/${id}/progress`],
      ["GET", `/api/videos/${id}/quiz/1`],
      ["POST", `/api/videos/${id}/attention`],
      ["GET", `/api/videos/${id}/report`],
      ["GET", "/api/account/settings"],
      ["PUT", "/api/account/settings"],
      ["GET", "/api/account/history"],
      ["GET", "/api/account/saved"],
      ["POST", "/api/account/saved"],
      ["DELETE", "/api/videos/" + id],
    ];
    for (const route of routes) {
      const method = route[0];
      const url = route[1];

      let body: object | undefined = {};
      if (method === "GET" || method === "DELETE") {
        body = undefined;
      }

      const res = await guest.send(method as "GET", url, body);
      expect(`${method} ${url} -> ${res.statusCode}`).toBe(
        `${method} ${url} -> 401`,
      );
    }
  });
});

describe("bad input is refused, never crashes the server", () => {
  it("checks ids, part numbers and bodies", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    const v = `/api/videos/${video.id}`;

    const eleven = [];
    for (let i = 0; i < 11; i++) {
      eleven.push({ questionId: i, choice: 0 });
    }
    const fiftyOne = [];
    for (let i = 0; i < 51; i++) {
      fiftyOne.push({ videoTime: 1, state: "focused", seconds: 1 });
    }

    const cases = [
      [client.get("/api/videos/not-a-uuid"), "id is not a uuid"],
      [client.get("/api/videos/1%27%20OR%201=1"), "sql in the id"],
      [client.get(`${v}/quiz/5`), "part 5"],
      [client.get(`${v}/quiz/0`), "part 0"],
      [
        client.put(`${v}/notes`, { notes: "x".repeat(50_001) }),
        "notes too long",
      ],
      [client.put(`${v}/notes`, { notes: 42 }), "notes not text"],
      [client.put(`${v}/progress`, { position: -1 }), "negative position"],
      [
        client.post(`${v}/quiz/1`, { answers: [{ questionId: 1, choice: 4 }] }),
        "choice out of range",
      ],
      [client.post(`${v}/quiz/1`, { answers: eleven }), "too many answers"],
      [
        client.post(`${v}/attention`, {
          events: [{ videoTime: 1, state: "hacking", seconds: 1 }],
        }),
        "unknown state",
      ],
      [
        client.post(`${v}/attention`, {
          events: [{ videoTime: 1, state: "focused", seconds: 3600 }],
        }),
        "seconds too big",
      ],
      [client.post(`${v}/attention`, { events: fiftyOne }), "too many events"],
      [client.post("/api/videos/youtube", { url: "x" }), "url too short"],
      [
        client.post("/api/videos/youtube", {
          url: "https://evil.example.com/some/page",
        }),
        "not a youtube link",
      ],
      [client.get("/api/youtube/search?q=a"), "search too short"],
      [client.get("/api/youtube/feed?chip=DROP%20TABLE"), "unknown chip"],
      [client.get("/api/youtube/related/not-an-id"), "bad youtube id"],
    ];
    for (const item of cases) {
      const res = (await item[0]) as { statusCode: number };
      const label = item[1];
      expect(`${label}: ${res.statusCode}`).toBe(`${label}: 400`);
    }
  });

  it("refuses broken JSON with 400 and a too big body with 413", async () => {
    const user = await newUser(app);
    const client = user.client;

    const broken = await client.send(
      "PUT",
      "/api/account/settings",
      '{"theme": "dark"',
      { "content-type": "application/json" },
    );
    expect(broken.statusCode).toBe(400);

    const huge = await client.send(
      "PUT",
      "/api/account/settings",
      JSON.stringify({ theme: "x".repeat(2 * 1024 * 1024) }),
      { "content-type": "application/json" },
    );
    expect(huge.statusCode).toBe(413);
  });

  it("answers unknown routes with 404 and never shows internal details", async () => {
    const res = await new Client(app).get("/api/does-not-exist");
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toMatch(/stack|prisma|at \w+ \(/i);
  });

  it("stores HTML in titles and notes as plain text (React shows it escaped)", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    await client.put(`/api/videos/${video.id}/notes`, {
      notes: "<img src=x onerror=alert(1)>",
    });

    const res = await client.get(`/api/videos/${video.id}`);
    expect(res.json().notes).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("HTTP protection", () => {
  it("sends security headers", async () => {
    const res = await new Client(app).get("/api/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBeDefined();
    expect(res.headers["strict-transport-security"]).toBeDefined();
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows only our own website to call the API with cookies (CORS)", async () => {
    let origin = process.env.FRONTEND_ORIGIN;
    if (origin === undefined || origin === null) {
      origin = "http://localhost";
    }

    const evil = await new Client(app).get("/api/health", {
      origin: "https://evil.example.com",
    });
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();

    const ours = await new Client(app).get("/api/health", { origin: origin });
    expect(ours.headers["access-control-allow-origin"]).toBe(origin);
    expect(ours.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("the health check is public and is not rate limited", async () => {
    const client = new Client(app);
    for (let i = 0; i < 20; i++) {
      const res = await client.get("/api/health");
      expect(res.statusCode).toBe(200);
    }
  });
});
