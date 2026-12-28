"use client";

import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { api } from "@/lib/api";

const PART_NAMES = [
  "",
  "first quarter",
  "second quarter",
  "third quarter",
  "last quarter",
];

export default function QuizModal(props) {
  const videoId = props.videoId;
  const part = props.part;
  const [quiz, setQuiz] = useState(null);
  const [chosen, setChosen] = useState({});
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // if the quiz is still being prepared, ask again every 3 seconds
  useEffect(() => {
    let timer;
    let cancelled = false;

    async function load() {
      try {
        const data = await api(`/videos/${videoId}/quiz/${part}`);
        if (cancelled) return;
        setQuiz(data);
        if (data.state === "preparing") {
          timer = setTimeout(load, 3000);
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    }

    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [videoId, part, attempt]);

  async function retry() {
    setQuiz({ state: "preparing" });
    await api(`/videos/${videoId}/parts/${part}/retry`, "POST").catch(
      function () {},
    );
    setAttempt(attempt + 1); // runs the load effect again
  }

  async function submit(questions) {
    setSending(true);
    setError("");
    try {
      const answers = [];
      for (let i = 0; i < questions.length; i++) {
        answers.push({
          questionId: questions[i].id,
          choice: chosen[questions[i].id],
        });
      }
      const result = await api(`/videos/${videoId}/quiz/${part}`, "POST", {
        answers: answers,
      });
      setQuiz(result);
    } catch (err) {
      setError(err.message);
    }
    setSending(false);
  }

  const continueLabel = part === 4 ? "See my report" : "Continue watching";

  let state = null;
  if (quiz) state = quiz.state;

  // why no quiz can be made right now (the words for the "limit" state)
  let limitTitle = "Today's quiz limit is reached";
  let limitText =
    "Each account can have a limited number of quizzes made per day. You can keep watching; new quizzes are made again tomorrow.";
  if (quiz && quiz.reason === "busy") {
    limitTitle = "The AI is busy right now";
    limitText =
      "Many quizzes are being made at the moment. You can keep watching and try again in a few minutes.";
  } else if (quiz && quiz.reason === "all-users") {
    limitTitle = "Today's free AI limit is used up";
    limitText =
      "LearnLens runs on a free AI account with a daily limit, and it is used up for today. You can keep watching; new quizzes are made again tomorrow.";
  } else if (quiz && quiz.reason === "ip") {
    limitTitle = "Too many quizzes from your network today";
    limitText =
      "The number of quizzes made from one network is limited per day. You can keep watching; new quizzes are made again tomorrow.";
  }

  function choose(questionId, index) {
    const next = {};
    for (const key in chosen) {
      next[key] = chosen[key];
    }
    next[questionId] = index;
    setChosen(next);
  }

  function allAnswered(questions) {
    for (let i = 0; i < questions.length; i++) {
      if (chosen[questions[i].id] === undefined) return false;
    }
    return true;
  }

  let verdict = "Worth a second look. ";
  if (state === "done") {
    if (quiz.score === quiz.total) {
      verdict = "Perfect! ";
    } else if (quiz.score >= 3) {
      verdict = "Nice work. ";
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Quiz ${part} of 4`}
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-surface shadow-2xl"
      >
        <div className="shrink-0 border-b border-slate-100 px-6 py-4">
          <p className="text-xs font-semibold tracking-wide text-indigo-600 uppercase">
            Quiz {part} of 4
          </p>
          <h2 className="text-xl font-semibold">
            Check what you learned in the {PART_NAMES[part]}
          </h2>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          {error && (
            <p className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
              {error}
            </p>
          )}

          {(quiz === null || quiz.state === "preparing") && !error && (
            <div className="flex flex-col items-center py-10 text-center">
              <Loader2 className="animate-spin text-indigo-600" size={32} />
              <p className="mt-3 font-medium">Preparing your quiz...</p>
              <p className="text-sm text-slate-500">
                This part is almost ready, it only takes a few seconds.
              </p>
            </div>
          )}

          {state === "failed" && (
            <div className="py-6 text-center">
              <p className="font-medium">We couldn&apos;t make this quiz.</p>
              <p className="mt-1 text-sm text-slate-500">{quiz.error}</p>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  onClick={retry}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white"
                >
                  Try again
                </button>
                <button
                  onClick={() => props.onFinish(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium"
                >
                  Skip for now
                </button>
              </div>
            </div>
          )}

          {state === "limit" && (
            <div className="py-6 text-center">
              <p className="font-medium">{limitTitle}</p>
              <p className="mt-1 text-sm text-slate-500">{limitText}</p>
            </div>
          )}

          {state === "empty" && (
            <div className="py-6 text-center">
              <p className="font-medium">No quiz for this part</p>
              <p className="mt-1 text-sm text-slate-500">
                Nothing was taught in this part of the video (music or a break).
              </p>
            </div>
          )}

          {state === "ready" &&
            quiz.questions.map((q, n) => (
              <div key={q.id} className="mb-6">
                <p className="mb-2 font-medium">
                  {n + 1}. {q.text}
                </p>
                <div className="grid gap-2">
                  {q.options.map((option, i) => (
                    <label
                      key={i}
                      className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                        chosen[q.id] === i
                          ? "border-indigo-500 bg-indigo-50"
                          : "border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`q${q.id}`}
                        checked={chosen[q.id] === i}
                        onChange={() => choose(q.id, i)}
                        className="accent-indigo-600"
                      />
                      {option}
                    </label>
                  ))}
                </div>
              </div>
            ))}

          {state === "done" && (
            <div>
              <div className="mb-5 flex items-center gap-4 rounded-xl bg-slate-50 p-4">
                <div className="text-3xl font-bold text-indigo-600">
                  {quiz.score}/{quiz.total}
                </div>
                <p className="text-sm text-slate-600">
                  {verdict}
                  The right answers are explained below.
                </p>
              </div>
              {quiz.results.map((r, n) => {
                const right = r.chosen === r.correctIndex;
                return (
                  <div
                    key={r.questionId}
                    className={`mb-3 rounded-xl border p-4 ${right ? "border-emerald-200 bg-emerald-50/50" : "border-rose-200 bg-rose-50/50"}`}
                  >
                    <p className="flex gap-2 font-medium">
                      {right ? (
                        <CheckCircle2
                          className="mt-0.5 shrink-0 text-emerald-600"
                          size={18}
                        />
                      ) : (
                        <XCircle
                          className="mt-0.5 shrink-0 text-rose-600"
                          size={18}
                        />
                      )}
                      {n + 1}. {r.text}
                    </p>
                    {!right && r.chosen !== null && (
                      <p className="mt-1 ml-6 text-sm text-rose-700">
                        Your answer: {r.options[r.chosen]}
                      </p>
                    )}
                    <p className="mt-1 ml-6 text-sm text-emerald-800">
                      Correct: {r.options[r.correctIndex]}
                    </p>
                    <p className="mt-1 ml-6 text-sm text-slate-600">
                      {r.explanation}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-slate-100 px-6 py-4">
          {state === "ready" && (
            <button
              onClick={() => submit(quiz.questions)}
              disabled={sending || !allAnswered(quiz.questions)}
              className="w-full rounded-lg bg-indigo-600 py-2.5 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {sending ? "Checking..." : "Submit answers"}
            </button>
          )}
          {state === "done" && (
            <button
              onClick={() => props.onFinish(quiz.score)}
              className="w-full rounded-lg bg-indigo-600 py-2.5 font-medium text-white hover:bg-indigo-700"
            >
              {continueLabel}
            </button>
          )}
          {(state === "empty" || state === "limit") && (
            <button
              onClick={() => props.onFinish(null)}
              className="w-full rounded-lg bg-indigo-600 py-2.5 font-medium text-white hover:bg-indigo-700"
            >
              {continueLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
