"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import AppShell from "@/components/AppShell";
import VideoCard from "@/components/VideoCard";
import { api } from "@/lib/api";

export default function SearchPage() {
  return (
    <AppShell>
      <Suspense>
        <Results />
      </Suspense>
    </AppShell>
  );
}

function Results() {
  const params = useSearchParams();
  let query = params.get("q");
  if (!query) query = "";
  const [videos, setVideos] = useState(null);
  const [nextPage, setNextPage] = useState(null);
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);

  // the server needs at least 2 letters
  const tooShort = query.length < 2;

  useEffect(() => {
    if (query.length < 2) return;
    let cancelled = false;
    api(`/youtube/search?q=${encodeURIComponent(query)}`)
      .then((data) => {
        if (cancelled) return;
        setVideos(data.videos);
        setNextPage(data.nextPage);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  async function loadMore() {
    if (!nextPage) return;
    setLoadingMore(true);
    try {
      const data = await api(
        `/youtube/search?q=${encodeURIComponent(query)}&page=${encodeURIComponent(nextPage)}`,
      );
      setVideos(videos.concat(data.videos));
      setNextPage(data.nextPage);
    } catch (e) {
      setError(e.message);
    }
    setLoadingMore(false);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6">
      {error && (
        <p className="rounded-xl bg-rose-50 p-4 text-rose-700">{error}</p>
      )}
      {tooShort && (
        <p className="text-slate-500">Type at least 2 letters to search.</p>
      )}
      {!tooShort && videos === null && !error && (
        <p className="text-slate-500">Searching...</p>
      )}
      {!tooShort && videos !== null && videos.length === 0 && (
        <p className="text-slate-500">
          No lectures found for &quot;{query}&quot;.
        </p>
      )}
      {videos !== null &&
        videos.map((video) => (
          <VideoCard key={video.youtubeId} video={video} layout="row" />
        ))}
      {nextPage && (
        <button
          onClick={loadMore}
          disabled={loadingMore}
          className="mx-auto block rounded-full border border-slate-300 bg-surface px-6 py-2 text-sm font-medium hover:bg-slate-50"
        >
          {loadingMore ? "Loading..." : "Show more"}
        </button>
      )}
    </div>
  );
}
