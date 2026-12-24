"use client";

import { GraduationCap } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import AppShell, { SUBJECTS } from "@/components/AppShell";
import VideoCard, { VideoCardSkeleton } from "@/components/VideoCard";
import { useAccount } from "@/lib/account";
import { api } from "@/lib/api";
import { formatTime } from "@/lib/format";

export default function HomePage() {
  return (
    <AppShell>
      <Suspense>
        <Feed />
      </Suspense>
    </AppShell>
  );
}

function Feed() {
  const searchParams = useSearchParams();
  let chip = searchParams.get("chip");
  if (!chip) chip = "all";
  const { user, profile } = useAccount();
  const [sections, setSections] = useState(null);
  const [library, setLibrary] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api(`/youtube/feed?chip=${encodeURIComponent(chip)}`)
      .then((data) => {
        if (!cancelled) setSections(data.sections);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [chip]);

  // "continue watching" is only for logged in users
  useEffect(() => {
    if (!user) return;
    api("/videos")
      .then(setLibrary)
      .catch(() => {});
  }, [user]);

  const chips = ["all"].concat(SUBJECTS);
  const continueWatching = [];
  for (const v of library) {
    if (continueWatching.length === 4) break;
    if (v.status === "ready" && v.lastPosition > 30) continueWatching.push(v);
  }

  return (
    <div className="px-4 pb-10 sm:px-6">
      <div className="sticky top-14 z-30 -mx-4 flex gap-3 overflow-x-auto bg-slate-50/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        {chips.map((name) => (
          <Link
            key={name}
            href={name === "all" ? "/" : `/?chip=${encodeURIComponent(name)}`}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
              chip === name
                ? "bg-slate-900 text-slate-50"
                : "bg-slate-200/70 text-slate-800 hover:bg-slate-300/70"
            }`}
          >
            {name === "all" ? "All" : name}
          </Link>
        ))}
      </div>

      {error && (
        <p className="mt-6 rounded-xl bg-rose-50 p-4 text-rose-700">{error}</p>
      )}

      {user && !profile && chip === "all" && (
        <Link
          href="/onboarding"
          className="mt-4 flex items-center gap-4 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 hover:bg-indigo-100"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <GraduationCap size={20} />
          </span>
          <span>
            <span className="block font-semibold text-indigo-900">
              Get recommendations made for you
            </span>
            <span className="block text-sm text-indigo-700">
              Tell us your level, subjects and goal. It takes a minute.
            </span>
          </span>
        </Link>
      )}

      {chip === "all" && continueWatching.length > 0 && (
        <section className="mt-4">
          <h2 className="mb-3 text-xl font-semibold">Continue watching</h2>
          <div className="grid gap-x-4 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {continueWatching.map((video) => (
              <Link
                key={video.id}
                href={`/watch/${video.id}`}
                className="group"
              >
                <div className="relative aspect-video overflow-hidden rounded-xl bg-slate-200">
                  {video.thumbnail && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={video.thumbnail}
                      alt=""
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  )}
                  <span className="absolute right-1.5 bottom-2.5 rounded bg-black/80 px-1.5 py-0.5 text-xs text-white">
                    {formatTime(video.duration)}
                  </span>
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-slate-400/60">
                    <div
                      className="h-full bg-rose-600"
                      style={{
                        width: `${Math.min(100, (video.lastPosition / video.duration) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
                <h3 className="mt-3 line-clamp-2 font-medium">{video.title}</h3>
                <p className="text-sm text-slate-500">
                  {video.quizzesDone} of 4 quizzes done
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {sections === null && !error && (
        <div className="mt-4 grid gap-x-4 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <VideoCardSkeleton key={i} />
          ))}
        </div>
      )}

      {sections !== null &&
        sections.map((section) => (
          <section key={section.title} className="mt-8 first:mt-4">
            <h2 className="mb-3 text-xl font-semibold">{section.title}</h2>
            <div className="grid gap-x-4 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {section.videos.map((video) => (
                <VideoCard key={video.youtubeId} video={video} />
              ))}
            </div>
          </section>
        ))}
    </div>
  );
}
