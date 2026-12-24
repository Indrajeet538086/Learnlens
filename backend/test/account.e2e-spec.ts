import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PrismaService } from "../src/common/prisma.service.js";
import { StorageService } from "../src/common/storage.service.js";
import {
  Client,
  createTestApp,
  HUMAN,
  newUser,
  resetData,
  seedReadyVideo,
  youtubeCalls,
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

const saveData = {
  youtubeId: "aaaaaaaaaa1",
  title: "Graphs",
  channel: "Test",
  thumbnail: "https://i.ytimg.com/vi/aaaaaaaaaa1/hqdefault.jpg",
  duration: 600,
};

describe("settings", () => {
  it("starts with defaults and saves changes", async () => {
    const { client } = await newUser(app);
    const res1 = await client.get("/api/account/settings");
    expect(res1.json()).toMatchObject({
      theme: "system",
      cameraAutoStart: true,
      pauseWhenDistracted: true,
      pauseHistory: false,
    });

    const res2 = await client.put("/api/account/settings", {
      theme: "dark",
      playbackSpeed: 1.5,
    });
    expect(res2.json()).toMatchObject({
      theme: "dark",
      playbackSpeed: 1.5,
      alertSound: true,
    });

    const res3 = await client.get("/api/account/settings");
    expect(res3.json().theme).toBe("dark");
  });

  it("refuses unknown settings and bad values", async () => {
    const { client } = await newUser(app);
    const res1 = await client.put("/api/account/settings", { isAdmin: true });
    expect(res1.statusCode).toBe(400);

    const res2 = await client.put("/api/account/settings", {
      playbackSpeed: 10,
    });
    expect(res2.statusCode).toBe(400);

    const res3 = await client.put("/api/account/settings", {
      theme: "<script>",
    });
    expect(res3.statusCode).toBe(400);
  });
});

describe("watch history", () => {
  it("lists, removes and clears; nothing is saved while paused", async () => {
    const { client, id } = await newUser(app);
    const one = await seedReadyVideo(prisma, id);
    const two = await seedReadyVideo(prisma, id);
    await client.put("/api/videos/" + one.id + "/progress", { position: 10 });
    await client.put("/api/videos/" + two.id + "/progress", { position: 20 });

    const res1 = await client.get("/api/account/history");
    const ids = [];
    for (const h of res1.json()) {
      ids.push(h.videoId);
    }
    expect(ids).toEqual([two.id, one.id]);

    await client.delete("/api/account/history/" + two.id);
    const res2 = await client.get("/api/account/history");
    expect(res2.json()).toHaveLength(1);

    await client.delete("/api/account/history");
    await client.put("/api/account/settings", { pauseHistory: true });
    await client.put("/api/videos/" + one.id + "/progress", { position: 30 });
    const res3 = await client.get("/api/account/history");
    expect(res3.json()).toEqual([]);

    // clearing history keeps the position
    const res4 = await client.get("/api/videos/" + one.id);
    expect(res4.json().lastPosition).toBe(30);
  });
});

describe("watch later", () => {
  it("saves, lists and removes; a second save doesn't duplicate", async () => {
    const { client } = await newUser(app);
    await client.post("/api/account/saved", saveData);
    await client.post("/api/account/saved", saveData);
    const res1 = await client.get("/api/account/saved");
    expect(res1.json()).toHaveLength(1);

    await client.delete("/api/account/saved/aaaaaaaaaa1");
    const res2 = await client.get("/api/account/saved");
    expect(res2.json()).toHaveLength(0);
  });

  it("only accepts YouTube thumbnails and valid ids", async () => {
    const { client } = await newUser(app);
    const data1 = { ...saveData, thumbnail: "https://evil.example.com/x.jpg" };
    const res1 = await client.post("/api/account/saved", data1);
    expect(res1.statusCode).toBe(400);

    const data2 = { ...saveData, thumbnail: "javascript:alert(1)" };
    const res2 = await client.post("/api/account/saved", data2);
    expect(res2.statusCode).toBe(400);

    const data3 = { ...saveData, youtubeId: "../../etc" };
    const res3 = await client.post("/api/account/saved", data3);
    expect(res3.statusCode).toBe(400);
  });
});

describe("academic profile", () => {
  const profile = {
    level: "high-school",
    field: "Science stream",
    subjects: ["Physics", "Mathematics"],
    goal: "JEE Main",
    weakTopics: ["Rotational motion"],
    language: "en",
  };

  it("is empty until the form is filled in, then saved and read back", async () => {
    const { client } = await newUser(app);
    const res1 = await client.get("/api/account/profile");
    expect(res1.json()).toEqual({ profile: null });

    const saved = await client.put("/api/account/profile", profile);
    expect(saved.statusCode).toBe(200);

    const res2 = await client.get("/api/account/profile");
    expect(res2.json().profile).toEqual(profile);
  });

  it("fills in defaults for the optional fields", async () => {
    const { client } = await newUser(app);
    await client.put("/api/account/profile", {
      level: "undergraduate",
      field: "Computer Science",
      subjects: ["Data Structures"],
    });

    const res = await client.get("/api/account/profile");
    expect(res.json().profile).toMatchObject({
      goal: "",
      weakTopics: [],
      language: "en",
    });
  });

  it("refuses bad or extra values", async () => {
    const { client } = await newUser(app);
    const nineSubjects = [];
    for (let i = 0; i < 9; i++) {
      nineSubjects.push("Subject " + i);
    }

    const bad = [
      { ...profile, level: "kindergarten" },
      { ...profile, subjects: [] },
      { ...profile, subjects: nineSubjects },
      { ...profile, field: "x".repeat(101) },
      { ...profile, language: "xx" },
      { ...profile, isAdmin: true },
    ];
    for (const data of bad) {
      const res = await client.put("/api/account/profile", data);
      expect(res.statusCode).toBe(400);
    }
  });

  it("needs a login", async () => {
    const guest = new Client(app);
    const res1 = await guest.get("/api/account/profile");
    expect(res1.statusCode).toBe(401);

    const res2 = await guest.put("/api/account/profile", profile);
    expect(res2.statusCode).toBe(401);
  });

  it("the home page recommends from the profile: goal and subjects at the learner's level", async () => {
    const { client } = await newUser(app);
    await client.put("/api/account/profile", profile);
    youtubeCalls.length = 0;
    await client.get("/api/youtube/feed?chip=all");

    const queries = [];
    for (const url of youtubeCalls) {
      if (url.includes("/search")) {
        queries.push(new URL(url).searchParams.get("q"));
      }
    }
    expect(queries).toContain("JEE Main preparation lecture");
    expect(queries).toContain("Physics class 11 12 lecture");
    expect(queries).toContain("Rotational motion explained class 11 12");
    expect(queries).toContain("Science stream class 11 12 lecture");
  });

  it("a subject chip is searched at the learner's level too", async () => {
    const { client } = await newUser(app);
    await client.put("/api/account/profile", { ...profile, language: "hi" });
    youtubeCalls.length = 0;
    await client.get("/api/youtube/feed?chip=Chemistry");

    const call = youtubeCalls.find((url) => url.includes("/search"));
    const params = new URL(call!).searchParams;
    expect(params.get("q")).toBe("Chemistry class 11 12 lecture");
    expect(params.get("relevanceLanguage")).toBe("hi");
  });
});

describe("resetting the academic profile", () => {
  it("forgets the answers, so the form can be filled in again", async () => {
    const { client } = await newUser(app);
    await client.put("/api/account/profile", {
      level: "school",
      field: "Science stream",
      subjects: ["Physics"],
    });

    const res = await client.delete("/api/account/profile");
    expect(res.statusCode).toBe(200);
    const res2 = await client.get("/api/account/profile");
    expect(res2.json().profile).toBe(null);

    // a guest can not reset anything
    const guest = new Client(app);
    const res3 = await guest.delete("/api/account/profile");
    expect(res3.statusCode).toBe(401);
  });
});

describe("deleting the account", () => {
  it("needs the right password", async () => {
    const { client } = await newUser(app);
    const wrong = await client.send("DELETE", "/api/account", {
      password: "not-my-password",
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().message).toBe("Wrong password");

    const empty = await client.send("DELETE", "/api/account", {});
    expect(empty.statusCode).toBe(400);

    // still logged in after both tries
    const me = await client.get("/api/auth/me");
    expect(me.statusCode).toBe(200);
  });

  it("removes the user, their data and their uploaded files, and nothing of other users", async () => {
    const { client, email, id } = await newUser(app);
    const other = await newUser(app);
    const storage = app.get(StorageService);

    // a lecture both users have, with notes and progress
    const shared = await seedReadyVideo(prisma, id);
    await prisma.libraryItem.create({
      data: { userId: other.id, videoId: shared.id },
    });
    await client.put("/api/videos/" + shared.id + "/notes", {
      notes: "my notes",
    });
    await client.put("/api/videos/" + shared.id + "/progress", {
      position: 30,
    });
    await client.post("/api/account/saved", saveData);

    // an upload of their own, with a file in storage
    const upload = await prisma.video.create({
      data: {
        ownerId: id,
        source: "upload",
        title: "My upload",
        status: "ready",
      },
    });
    const fileKey = "videos/" + upload.id + "/source.webm";
    const localFile = join(tmpdir(), upload.id + ".webm");
    writeFileSync(localFile, "not really a video");
    await storage.uploadFile(localFile, fileKey, "video/webm");
    const link1 = await storage.internalLink(fileKey);
    expect((await fetch(link1)).status).toBe(200);
    await prisma.libraryItem.create({
      data: { userId: id, videoId: upload.id },
    });

    const oldCookies = new Map(client.cookies);
    const res = await client.send("DELETE", "/api/account", {
      password: "a-good-password",
    });
    expect(res.statusCode).toBe(200);

    // gone from the database
    expect(await prisma.user.findUnique({ where: { id } })).toBe(null);
    expect(await prisma.libraryItem.count({ where: { userId: id } })).toBe(0);
    expect(await prisma.watchHistory.count({ where: { userId: id } })).toBe(0);
    expect(await prisma.savedVideo.count({ where: { userId: id } })).toBe(0);
    expect(await prisma.video.findUnique({ where: { id: upload.id } })).toBe(
      null,
    );
    // the file is deleted from storage
    const link2 = await storage.internalLink(fileKey);
    expect((await fetch(link2)).status).toBe(404);

    // logged out, can not log in again, and the old cookies are useless
    const me = await client.get("/api/auth/me");
    expect(me.statusCode).toBe(401);

    const login = await new Client(app).post("/api/auth/login", {
      captcha: HUMAN,
      email: email,
      password: "a-good-password",
    });
    expect(login.statusCode).toBe(401);

    client.cookies = oldCookies;
    const settings = await client.get("/api/account/settings");
    expect(settings.statusCode).toBe(401);

    // the shared lecture and the other user are untouched
    const sharedVideo = await prisma.video.findUnique({
      where: { id: shared.id },
    });
    expect(sharedVideo).not.toBe(null);
    const otherRes = await other.client.get("/api/videos/" + shared.id);
    expect(otherRes.statusCode).toBe(200);
  });
});

describe("YouTube pages", () => {
  it("work for visitors without an account", async () => {
    const guest = new Client(app);
    const feed = await guest.get("/api/youtube/feed?chip=all");
    expect(feed.statusCode).toBe(200);
    expect(feed.json().sections[0].title).toBe("Recommended lessons");
    expect(feed.json().sections[0].videos[0]).toMatchObject({
      youtubeId: "aaaaaaaaaa1",
      duration: 600,
      views: 12345,
    });

    const search = await guest.get("/api/youtube/search?q=graphs");
    expect(search.statusCode).toBe(200);
    const related = await guest.get("/api/youtube/related/aaaaaaaaaa1");
    expect(related.statusCode).toBe(200);
    const subjects = await guest.get("/api/youtube/subjects");
    expect(subjects.json()).toContain("Physics");
  });

  it("only shows academic videos (Education, Science & Technology)", async () => {
    const guest = new Client(app);
    const res = await guest.get("/api/youtube/search?q=physics");
    const videos = res.json().videos;
    const ids = [];
    for (const v of videos) {
      ids.push(v.youtubeId);
    }
    expect(ids).not.toContain("musicvideo1");
    expect(videos.length).toBe(3);
  });

  it("never shows the same video twice on the home page", async () => {
    const { client, id } = await newUser(app);
    await client.put("/api/account/profile", {
      level: "undergraduate",
      field: "Computer Science",
      subjects: ["Data Structures"],
    });
    const video = await seedReadyVideo(prisma, id);
    await client.put("/api/videos/" + video.id + "/progress", { position: 10 });

    const res = await client.get("/api/youtube/feed?chip=all");
    const ids = [];
    for (const section of res.json().sections) {
      for (const v of section.videos) {
        ids.push(v.youtubeId);
      }
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("recommends from the user's watch history", async () => {
    const { client, id } = await newUser(app);
    const video = await seedReadyVideo(prisma, id);
    await client.put("/api/videos/" + video.id + "/progress", { position: 10 });

    const res = await client.get("/api/youtube/feed?chip=all");
    expect(res.json().sections[0].title).toMatch(/^Because you studied/);
  });

  it("answers the same search from the cache instead of asking YouTube again", async () => {
    const guest = new Client(app);
    await guest.get("/api/youtube/search?q=dynamic%20programming");
    const callsBefore = youtubeCalls.length;

    await guest.get("/api/youtube/search?q=Dynamic%20Programming");
    expect(youtubeCalls.length).toBe(callsBefore);
  });

  it("limits searches per address, protecting the YouTube quota", async () => {
    const bot = new Client(app);
    let status = 0;
    for (let i = 0; i < 62; i++) {
      const res = await bot.get("/api/youtube/search?q=query" + i);
      status = res.statusCode;
    }
    expect(status).toBe(429);
  });
});
