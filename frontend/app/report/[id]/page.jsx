"use client";

import { ArrowLeft, Download, Eye, Lightbulb, Target } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import AppShell from "@/components/AppShell";
import { api } from "@/lib/api";
import { formatTime, statusColor } from "@/lib/format";

const STATE_INFO = {
  focused: { label: "Focused", color: "bg-emerald-500" },
  notes: { label: "Taking notes", color: "bg-sky-500" },
  disturbed: { label: "Disturbed", color: "bg-orange-400" },
  distracted: { label: "Distracted", color: "bg-amber-400" },
  sleepy: { label: "Sleepy", color: "bg-rose-500" },
  tired: { label: "Tired (stretching, moving)", color: "bg-violet-500" },
  away: { label: "Away", color: "bg-slate-400" },
};

export default function ReportPage() {
  return (
    <AppShell requireLogin>
      <ReportView />
    </AppShell>
  );
}

function ReportView() {
  const { id } = useParams();
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api(`/videos/${id}/report`)
      .then(setReport)
      .catch((e) => setError(e.message));
  }, [id]);

  if (error)
    return (
      <p className="mx-auto mt-10 max-w-xl rounded-xl bg-rose-50 p-4 text-rose-700">
        {error}
      </p>
    );
  if (!report)
    return (
      <p className="mt-16 text-center text-slate-500">
        Preparing your report...
      </p>
    );

  const attention = report.attention;
  const states = [];
  for (const name in attention.secondsByState) {
    states.push([name, attention.secondsByState[name]]);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link
            href={`/watch/${id}`}
            className="mb-2 flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 print:hidden"
          >
            <ArrowLeft size={16} /> Back to the lecture
          </Link>
          <p className="text-sm font-medium text-indigo-600">Learning report</p>
          <h1 className="text-2xl font-semibold">{report.video.title}</h1>
          <p className="text-sm text-slate-500">
            Lecture length {formatTime(report.video.duration)}
          </p>
        </div>
        <button
          onClick={() => window.print()}
          className="flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 print:hidden"
        >
          <Download size={16} /> Download PDF
        </button>
      </div>

      {report.quizzesDone < 4 && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          You have finished {report.quizzesDone} of 4 quizzes. Finish the
          lecture for a complete report.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-surface p-5">
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Target size={16} /> Quiz score
          </p>
          <p className="mt-2 text-3xl font-bold">
            {report.overall.score}
            <span className="text-lg text-slate-400">
              /{report.overall.total}
            </span>
          </p>
          <span
            className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${statusColor(report.overall.status)}`}
          >
            {report.overall.status}
          </span>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-surface p-5">
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Eye size={16} /> Focus while watching
          </p>
          <p className="mt-2 text-3xl font-bold">
            {attention.focusPercent === null
              ? "-"
              : `${attention.focusPercent}%`}
          </p>
          <p className="mt-2 text-xs text-slate-500">
            {attention.trackedSeconds > 0
              ? `${formatTime(attention.trackedSeconds)} tracked`
              : "Focus monitor was off"}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-surface p-5">
          <p className="text-sm text-slate-500">Quizzes</p>
          <div className="mt-3 grid grid-cols-4 gap-2 text-center">
            {[1, 2, 3, 4].map((n) => {
              let c = null;
              for (const x of report.checkpoints) {
                if (x.number === n) c = x;
              }
              return (
                <div
                  key={n}
                  className={`rounded-lg py-2 ${c ? "bg-indigo-50" : "bg-slate-50"}`}
                >
                  <p className="text-xs text-slate-500">Q{n}</p>
                  <p className="font-semibold">
                    {c ? `${c.score}/${c.total}` : "-"}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {report.feedback && (
        <section className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50 to-transparent p-6">
          <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold">
            <Lightbulb size={18} className="text-indigo-600" /> Summary
          </h2>
          <p className="text-slate-700">{report.feedback.summary}</p>
          <h3 className="mt-4 font-semibold">What to do next</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
            {report.feedback.recommendations.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-surface p-6">
        <h2 className="mb-4 text-lg font-semibold">
          Topics taught in this lecture
        </h2>
        <div className="divide-y divide-slate-100">
          {report.topics.map((topic) => (
            <div key={topic.name} className="py-4 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-medium">{topic.name}</h3>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${statusColor(topic.status)}`}
                >
                  {topic.status}
                </span>
              </div>
              {topic.summary && (
                <p className="mt-1 text-sm text-slate-600">{topic.summary}</p>
              )}
              {topic.total > 0 && (
                <div className="mt-2 flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-indigo-600"
                      style={{ width: `${topic.percent}%` }}
                    />
                  </div>
                  <span className="w-24 text-right text-xs text-slate-500">
                    {topic.correct}/{topic.total} correct
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {attention.trackedSeconds > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-surface p-6">
          <h2 className="mb-4 text-lg font-semibold">Your attention</h2>
          <div className="flex h-3 overflow-hidden rounded-full">
            {states.map(([state, secs]) => (
              <div
                key={state}
                className={STATE_INFO[state].color}
                style={{ width: `${(secs / attention.trackedSeconds) * 100}%` }}
                title={`${STATE_INFO[state].label}: ${formatTime(secs)}`}
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-sm">
            {states.map(([state, secs]) => (
              <span key={state} className="flex items-center gap-1.5">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${STATE_INFO[state].color}`}
                />
                {STATE_INFO[state].label} {formatTime(secs)}
              </span>
            ))}
          </div>
          <h3 className="mt-6 mb-2 font-medium">Focus in each quarter</h3>
          <div className="grid grid-cols-4 gap-2 text-center">
            {attention.quarters.map((q) => (
              <div key={q.number} className="rounded-xl bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Part {q.number}</p>
                <p className="text-lg font-semibold">
                  {q.focusPercent === null ? "-" : `${q.focusPercent}%`}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
