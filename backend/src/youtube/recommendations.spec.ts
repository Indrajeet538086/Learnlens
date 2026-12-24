import { missedTopics, planFeed, rotate } from "./recommendations.js";
import type { AcademicProfile } from "../account/profile.js";

const profile: AcademicProfile = {
  level: "undergraduate",
  field: "Computer Science",
  subjects: ["Data Structures", "Algorithms", "Databases"],
  goal: "GATE CS",
  weakTopics: ["Recursion"],
  language: "en",
};

describe("missedTopics", () => {
  const questions = [
    { id: 1, videoId: "v1", part: 1, topic: "Graphs", correctIndex: 0 },
    { id: 2, videoId: "v1", part: 1, topic: "graphs", correctIndex: 1 },
    { id: 3, videoId: "v1", part: 1, topic: "Trees", correctIndex: 2 },
    { id: 4, videoId: "v1", part: 2, topic: "Heaps", correctIndex: 0 },
  ];

  it("counts wrong answers per topic, most missed first, ignoring letter case", () => {
    const attempts = [
      { videoId: "v1", part: 1, answers: { 1: 3, 2: 3, 3: 0 } },
    ];

    const result = missedTopics(attempts, questions);

    expect(result).toEqual(["Graphs", "Trees"]);
  });

  it("ignores right answers, unanswered questions and parts that weren't taken", () => {
    const attempts = [{ videoId: "v1", part: 1, answers: { 1: 0, 3: 2 } }];

    const result = missedTopics(attempts, questions);

    expect(result).toEqual([]);
  });
});

describe("rotate", () => {
  it("returns everything when there are few items", () => {
    const result = rotate(["a", "b"], 2, 5);

    expect(result).toEqual(["a", "b"]);
  });

  it("starts at a different item each day and wraps around", () => {
    const first = rotate(["a", "b", "c"], 2, 0);
    const second = rotate(["a", "b", "c"], 2, 2);

    expect(first).toEqual(["a", "b"]);
    expect(second).toEqual(["c", "a"]);
  });
});

describe("planFeed", () => {
  it("visitors get popular lessons only", () => {
    const result = planFeed({
      watchedTitles: [],
      profile: null,
      missed: [],
      day: 0,
    });

    expect(result).toEqual([
      { title: "Recommended lessons", query: "lecture for students explained" },
    ]);
  });

  it("history first, then goal, subjects at the learner's level, practice and popular in their field", () => {
    const rows = planFeed({
      watchedTitles: [
        "Lec-1: Binary Search Tree | Hindi",
        "Lec-1: Binary Search Tree | Hindi",
        "Hashing Explained",
      ],
      profile: profile,
      missed: ["Graphs"],
      day: 0,
    });

    expect(rows).toEqual([
      {
        title: "Because you studied Binary Search Tree",
        query: "Binary Search Tree lecture",
      },
      {
        title: "Because you studied Hashing Explained",
        query: "Hashing Explained lecture",
      },
      {
        title: "For your GATE CS preparation",
        query: "GATE CS preparation lecture",
      },
      {
        title: "Data Structures for university students",
        query: "Data Structures university lecture",
      },
      {
        title: "Algorithms for university students",
        query: "Algorithms university lecture",
      },
      { title: "Practise: Graphs", query: "Graphs explained university" },
      {
        title: "Popular in Computer Science",
        query: "Computer Science university lecture",
      },
    ]);
  });

  it("practises a topic the learner said is hard when no quiz was missed", () => {
    const rows = planFeed({
      watchedTitles: [],
      profile: profile,
      missed: [],
      day: 0,
    });

    expect(rows).toContainEqual({
      title: "Practise: Recursion",
      query: "Recursion explained university",
    });
  });

  it("never makes more than 7 searches", () => {
    const bigProfile = {
      level: profile.level,
      field: profile.field,
      subjects: ["1", "2", "3", "4", "5", "6", "7", "8"],
      goal: profile.goal,
      weakTopics: profile.weakTopics,
      language: profile.language,
    };

    const rows = planFeed({
      watchedTitles: ["A", "B", "C", "D"],
      profile: bigProfile,
      missed: ["X", "Y"],
      day: 3,
    });

    expect(rows.length).toBeLessThanOrEqual(7);
  });
});
