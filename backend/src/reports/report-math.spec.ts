import { attentionSummary, levelFor, topicResults } from "./report-math.js";

describe("report math", () => {
  it("turns a percent into a level", () => {
    expect(levelFor(90)).toBe("Strong");
    expect(levelFor(60)).toBe("Good");
    expect(levelFor(45)).toBe("Needs practice");
    expect(levelFor(10)).toBe("Weak");
    expect(levelFor(null)).toBe("Not tested");
  });

  it("counts right answers per topic, only for quizzes that were taken", () => {
    const topics = [
      { name: "First law", summary: "Inertia" },
      { name: "Second law", summary: "F = ma" },
    ];
    const questions = [
      { id: 1, part: 1, topic: "First law", correctIndex: 1 },
      // same topic, different case
      { id: 2, part: 1, topic: "first law", correctIndex: 2 },
      { id: 3, part: 2, topic: "Second law", correctIndex: 0 },
    ];
    const attempts = [{ part: 1, answers: { 1: 1, 2: 0 } }];

    const result = topicResults(topics, questions, attempts);

    const first = result.find((t) => t.name === "First law");
    const second = result.find((t) => t.name === "Second law");
    expect(first).toMatchObject({
      correct: 1,
      total: 2,
      percent: 50,
      status: "Needs practice",
    });
    expect(second).toMatchObject({ total: 0, status: "Not tested" });
  });

  it("counts note-taking as focus and splits focus by quarter", () => {
    const logs = [
      { videoTime: 10, state: "focused", seconds: 6 },
      { videoTime: 20, state: "notes", seconds: 2 },
      { videoTime: 30, state: "sleepy", seconds: 2 },
      { videoTime: 350, state: "distracted", seconds: 5 },
    ];

    const summary = attentionSummary(logs, 400);

    expect(summary.trackedSeconds).toBe(15);
    // (6 + 2) / 15
    expect(summary.focusPercent).toBe(53);
    expect(summary.quarters[0].focusPercent).toBe(80);
    expect(summary.quarters[3].focusPercent).toBe(0);
    // nothing tracked in the second quarter
    expect(summary.quarters[1].focusPercent).toBeNull();
  });
});
