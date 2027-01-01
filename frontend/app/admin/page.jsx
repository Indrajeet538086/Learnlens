"use client";

import { BarChart3, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";

import AppShell from "@/components/AppShell";
import { useAccount } from "@/lib/account";
import { api } from "@/lib/api";

const RANGES = [7, 30, 90];

const LEVEL_NAMES = {
  school: "School",
  "high-school": "High school",
  undergraduate: "Undergraduate",
  postgraduate: "Postgraduate",
  "competitive-exam": "Competitive exam",
  "self-learner": "Self-learner",
};

export default function AdminPage() {
  return (
    <AppShell requireLogin>
      <Dashboard />
    </AppShell>
  );
}

function Dashboard() {
  const { user } = useAccount();
  const isAdmin = user !== null && user.role === "admin";
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    api(`/admin/analytics?days=${days}`)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [days, isAdmin]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <ShieldAlert size={40} className="mx-auto text-slate-400" />
        <h1 className="mt-4 text-xl font-semibold">
          Only admins can see this page
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Ask the person who runs LearnLens if you need access.
        </p>
      </div>
    );
  }

  let t = null;
  if (data) t = data.totals;

  const levelItems = [];
  const focusItems = [];
  if (data) {
    for (const l of data.levels) {
      levelItems.push({ name: levelName(l.name), count: l.count });
    }
    for (const f of data.focus) {
      const name = f.name.charAt(0).toUpperCase() + f.name.slice(1);
      focusItems.push({ name: name, count: f.minutes });
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <BarChart3 className="text-indigo-600" /> Admin dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            How LearnLens is used. Times are in UTC.
          </p>
        </div>
        <div
          className="flex rounded-lg border border-slate-300 p-0.5"
          role="group"
          aria-label="Time range"
        >
          {RANGES.map((range) => (
            <button
              key={range}
              onClick={() => setDays(range)}
              aria-pressed={days === range}
              className={`rounded-md px-3 py-1 text-sm ${days === range ? "bg-indigo-600 text-white" : "hover:bg-slate-100"}`}
            >
              {range} days
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </p>
      )}
      {!data && !error && (
        <p className="text-sm text-slate-500">Loading the numbers...</p>
      )}

      {data && t && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat
              label="Learners"
              value={t.users}
              note={`${t.newUsers} new in ${data.days} days`}
            />
            <Stat
              label="Active this week"
              value={t.activeThisWeek}
              note="watched something in 7 days"
            />
            <Stat
              label="Quizzes taken"
              value={t.quizzes}
              note={
                t.averageScore === null
                  ? "no quizzes yet"
                  : `average score ${t.averageScore}%`
              }
            />
            <Stat
              label="Lectures"
              value={t.youtubeVideos + t.uploads}
              note={`${t.youtubeVideos} YouTube · ${t.uploads} ${t.uploads === 1 ? "upload" : "uploads"}`}
            />
            <Stat
              label="Profiles filled in"
              value={t.profilesFilled}
              note={`of ${t.users} learners`}
            />
            <Stat
              label="Parts made by AI"
              value={t.partsReady}
              note={`${t.partsFailed} failed`}
            />
            <Stat
              label="Failed lectures"
              value={t.videosFailed}
              note="could not be prepared"
            />
            <Stat
              label="Reports"
              value={t.reports}
              note="learning reports made"
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title={`New learners per day (last ${data.days} days)`}>
              <DayChart values={data.signupsByDay} unit="new learners" />
            </Card>
            <Card title={`Quizzes taken per day (last ${data.days} days)`}>
              <DayChart values={data.quizzesByDay} unit="quizzes" />
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card title="What learners study">
              <BarList items={levelItems} unit="learners" />
            </Card>
            <Card title="Most chosen subjects">
              <BarList items={data.subjects} unit="learners" />
            </Card>
            <Card title="Topics missed most in quizzes">
              <BarList items={data.missedTopics} unit="wrong answers" />
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card title="Goals">
              <BarList items={data.goals} unit="learners" />
            </Card>
            <Card title="Focus monitor (minutes in each state)">
              <BarList items={focusItems} unit="minutes" />
            </Card>
            <Card title="Most watched lectures">
              {data.topVideos.length === 0 ? (
                <Empty />
              ) : (
                <ol className="space-y-2 text-sm">
                  {data.topVideos.map((video) => (
                    <li
                      key={video.id}
                      className="flex items-baseline justify-between gap-3"
                    >
                      <span className="min-w-0 truncate" title={video.title}>
                        {video.title}
                      </span>
                      <span className="shrink-0 text-slate-500 tabular-nums">
                        {video.learners}{" "}
                        {video.learners === 1 ? "learner" : "learners"}
                        {video.averageScore !== null &&
                          ` · ${video.averageScore}%`}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </div>

          <Card title="Newest accounts">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Name</th>
                    <th className="py-2 pr-4 font-medium">Email</th>
                    <th className="py-2 pr-4 font-medium">Joined</th>
                    <th className="py-2 pr-4 font-medium">Studies</th>
                    <th className="py-2 pr-4 text-right font-medium">Videos</th>
                    <th className="py-2 text-right font-medium">Quizzes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2 pr-4">
                        {u.name}
                        {u.role === "admin" && (
                          <span className="ml-2 rounded bg-indigo-100 px-1.5 py-0.5 text-xs text-indigo-700">
                            admin
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-4 text-slate-600">{u.email}</td>
                      <td className="py-2 pr-4 text-slate-600">
                        {new Date(u.joinedAt).toLocaleDateString()}
                      </td>
                      <td className="py-2 pr-4 text-slate-600">
                        {levelName(u.level)}
                      </td>
                      <td className="py-2 pr-4 text-right tabular-nums">
                        {u.videosWatched}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {u.quizzes}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function levelName(level) {
  if (!level) return "Not filled in";
  if (LEVEL_NAMES[level]) return LEVEL_NAMES[level];
  return level;
}

function Stat({ label, value, note }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-surface p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">
        {value.toLocaleString()}
      </p>
      <p className="mt-1 text-xs text-slate-500">{note}</p>
    </div>
  );
}

function Card({ title, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-surface p-5">
      <h2 className="mb-4 font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Empty() {
  return <p className="text-sm text-slate-500">Nothing yet.</p>;
}

function DayChart({ values, unit }) {
  const [active, setActive] = useState(null);
  let max = 1;
  let total = 0;
  for (const v of values) {
    if (v.count > max) max = v.count;
    total += v.count;
  }

  function label(v) {
    const date = new Date(v.day + "T00:00:00Z").toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
    return `${date}: ${v.count} ${unit}`;
  }

  return (
    <div>
      <p className="mb-2 h-5 text-sm text-slate-600">
        {active ? label(active) : `${total} ${unit} in total`}
      </p>
      <div
        className="flex h-40 items-end gap-[2px] border-b border-slate-200"
        onMouseLeave={() => setActive(null)}
      >
        {values.map((v) => (
          <button
            key={v.day}
            onMouseEnter={() => setActive(v)}
            onFocus={() => setActive(v)}
            onBlur={() => setActive(null)}
            aria-label={label(v)}
            className="group flex h-full min-w-0 flex-1 items-end"
          >
            <span
              className={`w-full rounded-t-[4px] ${active !== null && active.day === v.day ? "bg-indigo-700" : "bg-indigo-500"} ${v.count === 0 ? "opacity-0" : ""}`}
              style={{ height: `${(v.count / max) * 100}%` }}
            />
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-slate-500">
        <span>{values.length > 0 && label(values[0]).split(":")[0]}</span>
        <span>today</span>
      </div>
    </div>
  );
}

function BarList({ items, unit }) {
  if (items.length === 0) return <Empty />;
  let max = 1;
  for (const item of items) {
    if (item.count > max) max = item.count;
  }
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item.name} title={`${item.name}: ${item.count} ${unit}`}>
          <div className="flex justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{item.name}</span>
            <span className="text-slate-500 tabular-nums">{item.count}</span>
          </div>
          <div className="mt-1 h-2 rounded-full bg-slate-100">
            <div
              className="h-2 rounded-full bg-indigo-500"
              style={{ width: `${(item.count / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
