"use client";

import { Clock } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import AppShell from "@/components/AppShell";
import VideoCard from "@/components/VideoCard";
import { useAccount } from "@/lib/account";
import { api } from "@/lib/api";

export default function SavedPage() {
  return (
    <AppShell requireLogin>
      <Saved />
    </AppShell>
  );
}

function Saved() {
  const { savedIds } = useAccount();
  const [videos, setVideos] = useState(null);

  useEffect(() => {
    api("/account/saved")
      .then(setVideos)
      .catch(() => setVideos([]));
  }, []);

  // un-saving a card here hides it at once
  const visible = [];
  if (videos !== null) {
    for (const v of videos) {
      if (savedIds.has(v.youtubeId)) visible.push(v);
    }
  }

  return (
    <div className="px-4 py-6 sm:px-6">
      <h1 className="text-2xl font-semibold">Watch later</h1>
      <p className="mt-1 text-sm text-slate-500">
        {visible.length} saved {visible.length === 1 ? "lecture" : "lectures"}
      </p>

      {videos !== null && visible.length === 0 && (
        <div className="mt-10 flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-surface py-16 text-center">
          <Clock className="text-slate-300" size={48} />
          <p className="mt-3 font-medium">Nothing saved yet</p>
          <p className="text-sm text-slate-500">
            Use the bookmark on any lecture to save it for later.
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
        {visible.map((video) => (
          <VideoCard
            key={video.youtubeId}
            video={{
              youtubeId: video.youtubeId,
              title: video.title,
              channel: video.channel,
              thumbnail: video.thumbnail,
              duration: video.duration,
              views: 0,
              publishedAt: video.savedAt,
            }}
          />
        ))}
      </div>
    </div>
  );
}
