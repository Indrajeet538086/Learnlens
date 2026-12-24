"use client";

import {
  FileVideo,
  History,
  PauseCircle,
  PlayCircle,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import AppShell from "@/components/AppShell";
import { useAccount } from "@/lib/account";
import { api } from "@/lib/api";
import { formatTime } from "@/lib/format";

export default function HistoryPage() {
  return (
    <AppShell requireLogin>
      <WatchHistory />
    </AppShell>
  );
}

// gives 'Today', 'Yesterday' or a date
function dayLabel(date) {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return "Today";
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

function WatchHistory() {
  const { settings, updateSettings } = useAccount();
  const [items, setItems] = useState(null);

  useEffect(() => {
    api("/account/history")
      .then(setItems)
      .catch(() => setItems([]));
  }, []);

  async function remove(videoId) {
    const left = [];
    for (const item of items) {
      if (item.videoId !== videoId) left.push(item);
    }
    setItems(left);
    await api(`/account/history/${videoId}`, "DELETE").catch(() => {});
  }

  async function clearAll() {
    if (
      !confirm(
        "Clear your whole watch history? Your notes and quiz results are kept.",
      )
    )
      return;
    setItems([]);
    await api("/account/history", "DELETE").catch(() => {});
  }

  // group the videos by the day they were watched
  const groups = [];
  const list = items === null ? [] : items;
  for (const item of list) {
    const label = dayLabel(new Date(item.watchedAt));
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col-reverse gap-8 px-4 py-6 lg:flex-row">
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-semibold">Watch history</h1>

        {items !== null && items.length === 0 && (
          <div className="mt-10 flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-surface py-16 text-center">
            <History className="text-slate-300" size={48} />
            <p className="mt-3 font-medium">
              {settings.pauseHistory ? "History is paused" : "No history yet"}
            </p>
            <p className="text-sm text-slate-500">
              Lectures you watch will show up here.
            </p>
          </div>
        )}

        {groups.map((group) => (
          <section key={group.label} className="mt-6">
            <h2 className="mb-3 font-semibold">{group.label}</h2>
            <div className="space-y-4">
              {group.items.map((item) => (
                <div key={item.videoId} className="group flex gap-4">
                  <Link
                    href={`/watch/${item.videoId}`}
                    className="relative aspect-video w-44 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-indigo-100 to-indigo-50 sm:w-60"
                  >
                    {item.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.thumbnail}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-indigo-300">
                        <FileVideo size={32} />
                      </div>
                    )}
                    {item.duration > 0 && (
                      <>
                        <span className="absolute right-1.5 bottom-2.5 rounded bg-black/80 px-1.5 py-0.5 text-xs text-white">
                          {formatTime(item.duration)}
                        </span>
                        <div className="absolute inset-x-0 bottom-0 h-1 bg-slate-400/60">
                          <div
                            className="h-full bg-rose-600"
                            style={{
                              width: `${Math.min(100, (item.lastPosition / item.duration) * 100)}%`,
                            }}
                          />
                        </div>
                      </>
                    )}
                  </Link>
                  <div className="min-w-0 flex-1 py-1">
                    <Link
                      href={`/watch/${item.videoId}`}
                      className="line-clamp-2 font-medium hover:text-indigo-700"
                    >
                      {item.title}
                    </Link>
                    <p className="mt-1 text-sm text-slate-500">
                      {item.source === "upload" ? "Your upload" : item.channel}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Watched at{" "}
                      {new Date(item.watchedAt).toLocaleTimeString(undefined, {
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                  <button
                    onClick={() => remove(item.videoId)}
                    title="Remove from history"
                    aria-label="Remove from history"
                    className="h-fit rounded-full p-2 text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-100 hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X size={18} />
                  </button>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <aside className="space-y-1 lg:w-64 lg:pt-14">
        <button
          onClick={clearAll}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-slate-100"
        >
          <Trash2 size={18} /> Clear all watch history
        </button>
        <button
          onClick={() =>
            updateSettings({ pauseHistory: !settings.pauseHistory })
          }
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-slate-100"
        >
          {settings.pauseHistory ? (
            <PlayCircle size={18} />
          ) : (
            <PauseCircle size={18} />
          )}
          {settings.pauseHistory
            ? "Turn on watch history"
            : "Pause watch history"}
        </button>
        <p className="px-3 pt-2 text-xs text-slate-500">
          Your history is used to recommend lectures on the home page.
        </p>
      </aside>
    </div>
  );
}
