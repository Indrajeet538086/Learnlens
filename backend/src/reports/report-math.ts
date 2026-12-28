type TopicInfo = { name: string; summary: string };
type QuestionInfo = {
  id: number;
  part: number;
  topic: string;
  correctIndex: number;
};
type AttemptInfo = { part: number; answers: Record<string, number> };
type LogInfo = { videoTime: number; state: string; seconds: number };

// right answers for one topic
type TopicScore = {
  name: string;
  summary: string;
  correct: number;
  total: number;
};

const GOOD_STATES = ["focused", "notes"];

export function percent(part: number, whole: number) {
  if (!whole) return null;
  return Math.round((part * 100) / whole);
}

export function levelFor(value: number | null) {
  if (value === null) return "Not tested";
  if (value >= 80) return "Strong";
  if (value >= 60) return "Good";
  if (value >= 40) return "Needs practice";
  return "Weak";
}

// right answers per topic, over every quiz the learner took
export function topicResults(
  topics: TopicInfo[],
  questions: QuestionInfo[],
  attempts: AttemptInfo[],
) {
  const byName: Record<string, TopicScore> = {};
  for (const topic of topics) {
    const key = topic.name.toLowerCase();
    if (!byName[key]) {
      byName[key] = {
        name: topic.name,
        summary: topic.summary,
        correct: 0,
        total: 0,
      };
    }
  }

  for (const attempt of attempts) {
    for (const q of questions) {
      if (q.part !== attempt.part) continue;
      const key = q.topic.toLowerCase();
      if (!byName[key]) {
        byName[key] = { name: q.topic, summary: "", correct: 0, total: 0 };
      }
      const entry = byName[key];
      entry.total++;
      if (attempt.answers[String(q.id)] === q.correctIndex) entry.correct++;
    }
  }

  const results = [];
  for (const key in byName) {
    const topic = byName[key];
    const value = percent(topic.correct, topic.total);
    results.push({
      name: topic.name,
      summary: topic.summary,
      correct: topic.correct,
      total: topic.total,
      percent: value,
      status: levelFor(value),
    });
  }
  return results;
}

// focus percent for the logs in one part of the video
function focusFor(rows: LogInfo[]) {
  let total = 0;
  let good = 0;
  for (const log of rows) {
    total += log.seconds;
    if (GOOD_STATES.includes(log.state)) good += log.seconds;
  }
  return percent(good, total);
}

export function attentionSummary(logs: LogInfo[], duration: number) {
  const secondsByState: Record<string, number> = {};
  let total = 0;
  let good = 0;
  for (const log of logs) {
    if (secondsByState[log.state] === undefined) secondsByState[log.state] = 0;
    secondsByState[log.state] += log.seconds;
    total += log.seconds;
  }
  for (const state of GOOD_STATES) {
    if (secondsByState[state] !== undefined) good += secondsByState[state];
  }

  // focus in each quarter, to show when attention dropped
  const quarters = [];
  for (let number = 1; number <= 4; number++) {
    const start = (duration * (number - 1)) / 4;
    const end = (duration * number) / 4;
    const rows = [];
    for (const log of logs) {
      if (log.videoTime >= start && log.videoTime < end) rows.push(log);
      else if (number === 4 && log.videoTime >= end) rows.push(log);
    }
    quarters.push({ number, focusPercent: focusFor(rows) });
  }

  const rounded: Record<string, number> = {};
  for (const state in secondsByState) {
    rounded[state] = Math.round(secondsByState[state]);
  }

  return {
    trackedSeconds: Math.round(total),
    secondsByState: rounded,
    focusPercent: percent(good, total),
    quarters,
  };
}
