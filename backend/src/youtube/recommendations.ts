import { LEVEL_WORDS } from "../account/profile.js";
import { topicFromTitle } from "./youtube-utils.js";
import type { AcademicProfile } from "../account/profile.js";

type AttemptInfo = {
  videoId: string;
  part: number;
  answers: Record<string, number>;
};
type QuestionInfo = {
  id: number;
  videoId: string;
  part: number;
  topic: string;
  correctIndex: number;
};

type FeedInput = {
  watchedTitles: string[]; // newest first
  profile: AcademicProfile | null;
  missed: string[]; // from missedTopics
  day: number; // days since 1970, for rotate
};

const LEVEL_TITLES: Record<AcademicProfile["level"], string> = {
  school: "school students",
  "high-school": "class 11 and 12",
  undergraduate: "university students",
  postgraduate: "postgraduates",
  "competitive-exam": "exam preparation",
  "self-learner": "beginners",
};

// topics answered wrongly, with how often: [{ name, count }], most missed first
export function countMissedTopics(
  attempts: AttemptInfo[],
  questions: QuestionInfo[],
) {
  const misses: Record<string, { name: string; count: number }> = {};
  for (const attempt of attempts) {
    for (const q of questions) {
      if (q.videoId !== attempt.videoId || q.part !== attempt.part) continue;
      const choice = attempt.answers[String(q.id)];
      if (choice === undefined || choice === q.correctIndex) continue;

      const key = q.topic.toLowerCase();
      if (!misses[key]) misses[key] = { name: q.topic, count: 0 };
      misses[key].count++;
    }
  }
  const list = [];
  for (const key in misses) {
    list.push(misses[key]);
  }
  list.sort((a, b) => b.count - a.count);
  return list;
}

// topic names the learner got wrong, most missed first
export function missedTopics(
  attempts: AttemptInfo[],
  questions: QuestionInfo[],
) {
  const list = countMissedTopics(attempts, questions);
  const names = [];
  for (const item of list) {
    names.push(item.name);
  }
  return names;
}

// takes `count` items, starting at a different item each day
export function rotate<T>(items: T[], count: number, day: number) {
  if (items.length <= count) return items;
  const start = day % items.length;
  const result = [];
  for (let i = 0; i < count; i++) {
    result.push(items[(start + i) % items.length]);
  }
  return result;
}

// the rows of the "All" home page, each one is a YouTube search
export function planFeed(input: FeedInput) {
  const watchedTitles = input.watchedTitles;
  const profile = input.profile;
  const missed = input.missed;
  const day = input.day;

  let level = "";
  if (profile) level = LEVEL_WORDS[profile.level];
  const rows = [];

  const interests: string[] = [];
  for (const title of watchedTitles) {
    const interest = topicFromTitle(title);
    if (!interests.includes(interest)) interests.push(interest);
    if (interests.length === 2) break;
  }
  for (const interest of interests) {
    rows.push({
      title: `Because you studied ${interest}`,
      query: `${interest} lecture`,
    });
  }

  if (profile) {
    if (profile.goal) {
      rows.push({
        title: `For your ${profile.goal} preparation`,
        query: `${profile.goal} preparation lecture`,
      });
    }
    for (const subject of rotate(profile.subjects, 2, day)) {
      rows.push({
        title: `${subject} for ${LEVEL_TITLES[profile.level]}`,
        query: `${subject} ${level} lecture`,
      });
    }
  }

  let practice = missed[0];
  if (practice === undefined || practice === null) {
    let weakTopics: string[] = [];
    if (profile && profile.weakTopics) weakTopics = profile.weakTopics;
    practice = rotate(weakTopics, 1, day)[0];
  }
  if (practice) {
    rows.push({
      title: `Practise: ${practice}`,
      query: `${practice} explained ${level}`,
    });
  }

  if (profile) {
    rows.push({
      title: `Popular in ${profile.field}`,
      query: `${profile.field} ${level} lecture`,
    });
  } else {
    let title = "Recommended lessons";
    if (interests.length > 0) title = "Popular lessons";
    rows.push({ title, query: "lecture for students explained" });
  }

  const result = [];
  for (const row of rows) {
    const query = row.query.replace(/\s+/g, " ").trim();
    result.push({ title: row.title, query });
  }
  return result;
}
