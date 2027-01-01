import { PrismaService } from "../src/common/prisma.service.js";
import {
  Client,
  createTestApp,
  HUMAN,
  lastCode,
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

// does the same as scripts/make-admin.sh
async function makeAdmin(id: string, role?: string) {
  if (role === undefined) {
    role = "admin";
  }
  await prisma.user.update({ where: { id: id }, data: { role: role } });
}

describe("who can see the admin dashboard", () => {
  it("guests get 401 and normal users get 403", async () => {
    const guest = new Client(app);
    const guestRes = await guest.get("/api/admin/analytics");
    expect(guestRes.statusCode).toBe(401);

    const user = await newUser(app, "Normal Learner");
    const res = await user.client.get("/api/admin/analytics");
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain("totals");
  });

  it("an admin gets the numbers, and losing the role works at once (same login)", async () => {
    const user = await newUser(app, "The Admin");
    await makeAdmin(user.id);

    const me = await user.client.get("/api/auth/me");
    expect(me.json().role).toBe("admin");
    const res1 = await user.client.get("/api/admin/analytics");
    expect(res1.statusCode).toBe(200);

    await makeAdmin(user.id, "user");

    const res2 = await user.client.get("/api/admin/analytics");
    expect(res2.statusCode).toBe(403);
  });

  it("signing up can't make you an admin", async () => {
    const client = new Client(app);
    const email = "sneaky" + Date.now() + "@example.com";
    const res = await client.post("/api/auth/register", {
      name: "Sneaky",
      email: email,
      password: "a-good-password",
      captcha: HUMAN,
      role: "admin",
    });
    expect(res.statusCode).toBe(201);

    await client.post("/api/auth/verify-email", {
      email: email,
      code: lastCode(email),
    });

    const me = await client.get("/api/auth/me");
    expect(me.json().role).toBe("user");
    const res2 = await client.get("/api/admin/analytics");
    expect(res2.statusCode).toBe(403);
  });

  it("only accepts 7, 30 or 90 days", async () => {
    const user = await newUser(app, "Range Admin");
    await makeAdmin(user.id);

    const res7 = await user.client.get("/api/admin/analytics?days=7");
    expect(res7.json().signupsByDay).toHaveLength(7);
    const res30 = await user.client.get("/api/admin/analytics");
    expect(res30.json().signupsByDay).toHaveLength(30);
    const res5 = await user.client.get("/api/admin/analytics?days=5");
    expect(res5.statusCode).toBe(400);
    const resAbc = await user.client.get("/api/admin/analytics?days=abc");
    expect(resAbc.statusCode).toBe(400);
  });
});

describe("the numbers", () => {
  it("counts learners, lectures, quizzes, profiles, missed topics and focus", async () => {
    await resetData(prisma);
    const admin = await newUser(app, "Counting Admin");
    await makeAdmin(admin.id);
    const priya = await newUser(app, "Priya");
    const ravi = await newUser(app, "Ravi");

    // Priya fills in her profile
    await priya.client.put("/api/account/profile", {
      level: "high-school",
      field: "Science stream",
      subjects: ["Physics", "Maths"],
      goal: "JEE Main",
    });

    // both watch the same lecture
    const video = await seedReadyVideo(prisma, priya.id);
    await prisma.watchHistory.createMany({
      data: [
        { userId: priya.id, videoId: video.id },
        { userId: ravi.id, videoId: video.id },
      ],
    });
    const questions = await prisma.question.findMany({
      where: { videoId: video.id },
    });

    // Priya gets quiz 1 all wrong, Ravi gets quiz 2 all right
    function makeAnswers(part: number, choice: number) {
      const answers: Record<string, number> = {};
      for (const q of questions) {
        if (q.part === part) {
          answers[String(q.id)] = choice;
        }
      }
      return answers;
    }

    await prisma.quizAttempt.create({
      data: {
        userId: priya.id,
        videoId: video.id,
        part: 1,
        score: 0,
        total: 5,
        answers: makeAnswers(1, 0),
      },
    });
    await prisma.quizAttempt.create({
      data: {
        userId: ravi.id,
        videoId: video.id,
        part: 2,
        score: 5,
        total: 5,
        answers: makeAnswers(2, 1),
      },
    });
    await prisma.attentionLog.create({
      data: {
        userId: priya.id,
        videoId: video.id,
        videoTime: 30,
        state: "focused",
        seconds: 120,
      },
    });

    const res = await admin.client.get("/api/admin/analytics?days=7");
    const data = res.json();

    expect(data.totals).toMatchObject({
      users: 3,
      newUsers: 3,
      activeThisWeek: 2,
      profilesFilled: 1,
      youtubeVideos: 1,
      uploads: 0,
      partsReady: 4,
      quizzes: 2,
      averageScore: 50,
    });
    expect(data.signupsByDay.at(-1).count).toBe(3); // all signed up today
    expect(data.quizzesByDay.at(-1).count).toBe(2);
    expect(data.levels).toEqual([{ name: "high-school", count: 1 }]);
    expect(data.subjects).toEqual([
      { name: "Maths", count: 1 },
      { name: "Physics", count: 1 },
    ]);
    expect(data.goals).toEqual([{ name: "JEE Main", count: 1 }]);
    expect(data.missedTopics).toEqual([{ name: "Topic 1", count: 5 }]);
    expect(data.focus).toEqual([{ name: "focused", minutes: 2 }]);
    expect(data.topVideos[0]).toMatchObject({
      title: "Seeded lecture: Graphs",
      learners: 2,
      averageScore: 50,
    });

    // newest accounts, with no password data
    expect(data.recentUsers.map((u: { name: string }) => u.name)).toEqual([
      "Ravi",
      "Priya",
      "Counting Admin",
    ]);
    expect(data.recentUsers[2].role).toBe("admin");
    expect(data.recentUsers[1]).toMatchObject({
      level: "high-school",
      videosWatched: 1,
      quizzes: 1,
    });
    expect(JSON.stringify(data)).not.toContain("passwordHash");
    expect(JSON.stringify(data)).not.toContain("scrypt");
  });
});
