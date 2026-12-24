"use client";

import { BarChart3, FileVideo, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import AppShell from "@/components/AppShell";
import { api } from "@/lib/api";
import { formatTime } from "@/lib/format";

export default function LibraryPage() {
  return (
    <AppShell requireLogin>
      <Library />
    </AppShell>
  );
}

function Library() {
  const [videos, setVideos] = useState(null);

  function loadVideos() {
    api("/videos")
      .then(setVideos)
      .catch(() => setVideos([]));
  }

  useEffect(() => {
    loadVideos();
  }, []);

  // while a video is being prepared, check again every 3 seconds
  let busy = false;
  if (videos !== null) {
    for (const v of videos) {
      if (v.status === "preparing") busy = true;
    }
  }
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(loadVideos, 3000);
    return () => clearInterval(timer);
  }, [busy]);

  async function remove(id) {
    if (!confirm("Remove this video from your library?")) return;
    await api(`/videos/${id}`, "DELETE").catch(() => {});
    loadVideos();
  }

  return (
    <div className="px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-semibold">My library</h1>
      <p className="mt-1 text-sm text-slate-500">
        Lectures you have watched or uploaded. Use Upload in the top bar to add
        more.
      </p>

      {videos !== null && videos.length === 0 && (
        <div className="mt-10 flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-surface py-16 text-center">
          <FileVideo className="text-slate-300" size={48} />
          <p className="mt-3 font-medium">Nothing here yet</p>
          <p className="text-sm text-slate-500">
            Pick a lecture on the home page or upload your own.
          </p>
          <Link
            href="/"
            className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white"
          >
            Browse lectures
          </Link>
        </div>
      )}

      <div className="mt-6 grid gap-x-4 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {videos !== null &&
          videos.map((video) => (
            <div key={video.id} className="group">
              <Link
                href={`/watch/${video.id}`}
                className="relative block aspect-video overflow-hidden rounded-xl bg-gradient-to-br from-indigo-100 to-indigo-50"
              >
                {video.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={video.thumbnail}
                    alt=""
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-indigo-300">
                    <FileVideo size={40} />
                  </div>
                )}
                {video.duration > 0 && (
                  <span className="absolute right-1.5 bottom-2.5 rounded bg-black/80 px-1.5 py-0.5 text-xs text-white">
                    {formatTime(video.duration)}
                  </span>
                )}
                {video.lastPosition > 0 && video.duration > 0 && (
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-slate-400/60">
                    <div
                      className="h-full bg-rose-600"
                      style={{
                        width: `${Math.min(100, (video.lastPosition / video.duration) * 100)}%`,
                      }}
                    />
                  </div>
                )}
                {video.status !== "ready" && (
                  <span
                    className={`absolute top-2 left-2 rounded-md px-2 py-0.5 text-xs font-medium ${video.status === "failed" ? "bg-rose-600 text-white" : "bg-surface/90 text-slate-700"}`}
                  >
                    {video.status === "failed" ? "Failed" : "Getting ready..."}
                  </span>
                )}
              </Link>

              <div className="mt-3 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/watch/${video.id}`}
                    className="line-clamp-2 font-medium hover:text-indigo-700"
                  >
                    {video.title}
                  </Link>
                  <p className="text-sm text-slate-500">
                    {video.source === "upload" ? "Your upload" : video.channel}{" "}
                    · {video.quizzesDone}/4 quizzes
                  </p>
                  {video.status === "failed" && (
                    <p className="mt-1 text-xs text-rose-600">{video.error}</p>
                  )}
                </div>
                {video.status === "ready" && (
                  <Link
                    href={`/report/${video.id}`}
                    title="Report"
                    className="rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-indigo-700"
                  >
                    <BarChart3 size={18} />
                  </Link>
                )}
                <button
                  onClick={() => remove(video.id)}
                  title="Remove"
                  className="rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-rose-600"
                >
                  <Trash2 size={18} />
                </button>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
