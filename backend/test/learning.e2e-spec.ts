import { PrismaService } from "../src/common/prisma.service.js";
import {
  fakeAi,
  createTestApp,
  newUser,
  resetData,
  seedReadyVideo,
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

// answers the quiz, "right" answers are correct (the right choice is 1)
async function takeQuiz(
  client: Client,
  videoId: string,
  part: number,
  right: number,
) {
  const res = await client.get(`/api/videos/${videoId}/quiz/${part}`);
  const quiz = res.json();
  const answers = [];
  for (let i = 0; i < quiz.questions.length; i++) {
    let choice = 0;
    if (i < right) {
      choice = 1;
    }
    answers.push({ questionId: quiz.questions[i].id, choice: choice });
  }
  return client.post(`/api/videos/${videoId}/quiz/${part}`, {
    answers: answers,
  });
}

describe("quizzes", () => {
  it("hides the answers, grades on the server, and allows one attempt", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);

    const res = await client.get(`/api/videos/${video.id}/quiz/1`);
    const quiz = res.json();
    expect(quiz.state).toBe("ready");
    expect(quiz.questions).toHaveLength(5);
    expect(JSON.stringify(quiz)).not.toMatch(/correctIndex|explanation/);

    const res2 = await takeQuiz(client, video.id, 1, 3);
    const result = res2.json();
    expect(result).toMatchObject({ state: "done", score: 3, total: 5 });
    expect(result.results[0]).toMatchObject({
      correctIndex: 1,
      explanation: "because",
    });

    // trying again with all answers right doesn't change the score
    const allRight = [];
    for (const q of quiz.questions) {
      allRight.push({ questionId: q.id, choice: 1 });
    }
    const res3 = await client.post(`/api/videos/${video.id}/quiz/1`, {
      answers: allRight,
    });
    const again = res3.json();
    expect(again.score).toBe(3);

    const res4 = await client.get(`/api/videos/${video.id}/quiz/1`);
    expect(res4.json().state).toBe("done");

    const count = await prisma.quizAttempt.count({
      where: { videoId: video.id },
    });
    expect(count).toBe(1);
  });

  it("refuses a quiz that has no questions yet, and saves nothing", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    await prisma.question.deleteMany({ where: { videoId: video.id, part: 2 } });

    const res = await client.post(`/api/videos/${video.id}/quiz/2`, {
      answers: [{ questionId: 1, choice: 1 }],
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/not ready/);

    // no empty 0 out of 0 attempt was saved, so the real quiz can still be taken later
    const count = await prisma.quizAttempt.count({
      where: { videoId: video.id },
    });
    expect(count).toBe(0);
  });

  it("gives the first result to a quiz that is submitted twice at the same moment", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    const res = await client.get(`/api/videos/${video.id}/quiz/1`);
    const quiz = res.json();
    const answers = [];
    for (const q of quiz.questions) {
      answers.push({ questionId: q.id, choice: 1 });
    }

    const both = await Promise.all([
      client.post(`/api/videos/${video.id}/quiz/1`, { answers: answers }),
      client.post(`/api/videos/${video.id}/quiz/1`, { answers: answers }),
    ]);
    const first = both[0];
    const second = both[1];
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200); // not a server error
    expect(second.json()).toEqual(first.json());

    const count = await prisma.quizAttempt.count({
      where: { videoId: video.id },
    });
    expect(count).toBe(1);
  });

  it("answers for questions of another part don't count", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    const part2 = await prisma.question.findMany({
      where: { videoId: video.id, part: 2 },
    });
    const answers = [];
    for (const q of part2) {
      answers.push({ questionId: q.id, choice: 1 });
    }

    const res = await client.post(`/api/videos/${video.id}/quiz/1`, {
      answers: answers,
    });
    expect(res.json().score).toBe(0);
  });

  it("tells the state of a part that isn't ready", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    await prisma.videoPart.update({
      where: { videoId_number: { videoId: video.id, number: 2 } },
      data: { status: "working" },
    });
    await prisma.videoPart.update({
      where: { videoId_number: { videoId: video.id, number: 3 } },
      data: { status: "failed", error: "AI was busy" },
    });
    await prisma.question.deleteMany({ where: { videoId: video.id, part: 4 } });

    const res2 = await client.get(`/api/videos/${video.id}/quiz/2`);
    expect(res2.json()).toEqual({ state: "preparing" });

    const res3 = await client.get(`/api/videos/${video.id}/quiz/3`);
    expect(res3.json()).toEqual({ state: "failed", error: "AI was busy" });

    const res4 = await client.get(`/api/videos/${video.id}/quiz/4`);
    expect(res4.json()).toEqual({ state: "empty" });

    // "Try again" puts the failed part back in the queue
    await client.post(`/api/videos/${video.id}/parts/3/retry`);
    const res5 = await client.get(`/api/videos/${video.id}/quiz/3`);
    expect(res5.json()).toEqual({ state: "preparing" });
  });
});

describe("focus monitor summaries", () => {
  it("saves the summaries of the logged in user only", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);

    const res = await client.post(`/api/videos/${video.id}/attention`, {
      events: [
        { videoTime: 10, state: "focused", seconds: 8 },
        { videoTime: 20, state: "tired", seconds: 2 },
      ],
    });
    expect(res.json()).toEqual({ saved: 2 });

    const count = await prisma.attentionLog.count({
      where: { userId: user.id },
    });
    expect(count).toBe(2);
  });
});

describe("reports", () => {
  it("builds the report, with AI advice only after a quiz", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);

    const res = await client.get(`/api/videos/${video.id}/report`);
    const empty = res.json();
    expect(empty.quizzesDone).toBe(0);
    expect(empty.feedback).toBeNull();
    expect(fakeAi.writeFeedback).not.toHaveBeenCalled();

    await takeQuiz(client, video.id, 1, 4);
    await client.post(`/api/videos/${video.id}/attention`, {
      events: [
        { videoTime: 10, state: "focused", seconds: 6 },
        { videoTime: 30, state: "notes", seconds: 2 },
        { videoTime: 50, state: "sleepy", seconds: 2 },
      ],
    });

    const res2 = await client.get(`/api/videos/${video.id}/report`);
    const report = res2.json();
    expect(report.overall).toEqual({
      score: 4,
      total: 5,
      percent: 80,
      status: "Strong",
    });

    const topic1 = report.topics.find(
      (t: { name: string }) => t.name === "Topic 1",
    );
    expect(topic1).toMatchObject({
      correct: 4,
      total: 5,
      status: "Strong",
    });
    const topic2 = report.topics.find(
      (t: { name: string }) => t.name === "Topic 2",
    );
    expect(topic2.status).toBe("Not tested");
    expect(report.attention.focusPercent).toBe(80);
    expect(report.feedback.summary).toBe("Good work on the basics.");
    expect(fakeAi.writeFeedback).toHaveBeenCalledTimes(1);
  });

  it("does not spend AI tokens again on a repeat or a refresh without a new quiz", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    await takeQuiz(client, video.id, 1, 2);
    fakeAi.writeFeedback.mockClear();

    await client.get(`/api/videos/${video.id}/report`);
    for (let i = 0; i < 5; i++) {
      await client.get(`/api/videos/${video.id}/report?refresh=true`);
    }
    expect(fakeAi.writeFeedback).toHaveBeenCalledTimes(1); // the refreshes reused it

    await takeQuiz(client, video.id, 2, 5); // a new quiz: new advice
    await client.get(`/api/videos/${video.id}/report`);
    expect(fakeAi.writeFeedback).toHaveBeenCalledTimes(2);
  });

  it("still works when the AI fails", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    await takeQuiz(client, video.id, 1, 5);
    fakeAi.writeFeedback.mockRejectedValueOnce(new Error("AI is down"));

    const res = await client.get(`/api/videos/${video.id}/report`);
    expect(res.statusCode).toBe(200);
    expect(res.json().feedback).toBeNull();
    expect(res.json().overall.score).toBe(5);
  });

  it("is refused while the video is still being prepared", async () => {
    const user = await newUser(app);
    const client = user.client;
    const video = await seedReadyVideo(prisma, user.id);
    await prisma.video.update({
      where: { id: video.id },
      data: { status: "preparing" },
    });

    const res = await client.get(`/api/videos/${video.id}/report`);
    expect(res.statusCode).toBe(400);
  });
});
