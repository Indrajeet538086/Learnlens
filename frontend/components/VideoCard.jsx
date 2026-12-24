"use client";

import { Bookmark, BookmarkCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useAccount } from "@/lib/account";
import { formatTime, formatViews, timeAgo } from "@/lib/format";
import { openYoutube } from "@/lib/openYoutube";

// a video card, shown in a grid, a row or a small list
export default function VideoCard(props) {
  const video = props.video;
  let layout = props.layout;
  if (layout === undefined) layout = "grid";
  const router = useRouter();
  const { user, savedIds, toggleSaved, goToLogin } = useAccount();
  const [opening, setOpening] = useState(false);
  const saved = savedIds.has(video.youtubeId);

  async function open() {
    // visitors log in first, then land straight on this video
    if (!user) {
      goToLogin(`/open/${video.youtubeId}`);
      return;
    }
    setOpening(true);
    try {
      const path = await openYoutube(video.youtubeId);
      router.push(path);
    } catch {
      setOpening(false);
    }
  }

  function save(e) {
    e.stopPropagation(); // don't open the video
    toggleSaved(video).catch(function () {});
  }

  // the bookmark is a span inside a button, so handle Enter and Space by hand
  function saveWithKey(e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    toggleSaved(video).catch(function () {});
  }

  const thumbnail = (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-200">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={video.thumbnail}
        alt=""
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
      />
      <span className="absolute right-1.5 bottom-1.5 rounded bg-black/80 px-1.5 py-0.5 text-xs font-medium text-white">
        {formatTime(video.duration)}
      </span>
      <span
        role="button"
        tabIndex={0}
        onClick={save}
        onKeyDown={saveWithKey}
        aria-pressed={saved}
        aria-label={saved ? "Remove from Watch later" : "Watch later"}
        title={saved ? "Remove from Watch later" : "Watch later"}
        className={`absolute top-1.5 right-1.5 rounded-lg bg-black/70 p-1.5 text-white transition-opacity hover:bg-black/90 focus:opacity-100 [@media(hover:none)]:opacity-100 ${saved ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
      >
        {saved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
      </span>
      {opening && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/40 border-t-white" />
        </div>
      )}
    </div>
  );

  if (layout === "grid") {
    return (
      <button onClick={open} className="group text-left">
        {thumbnail}
        <div className="mt-3 flex gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-semibold text-slate-600">
            {video.channel.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <h3 className="line-clamp-2 leading-snug font-medium text-slate-900">
              {video.title}
            </h3>
            <p className="mt-1 text-sm text-slate-500">{video.channel}</p>
            {video.views > 0 && (
              <p className="text-sm text-slate-500">
                {formatViews(video.views)} · {timeAgo(video.publishedAt)}
              </p>
            )}
          </div>
        </div>
      </button>
    );
  }

  return (
    <button
      onClick={open}
      className={`group flex w-full gap-3 text-left ${layout === "row" ? "sm:gap-4" : ""}`}
    >
      <div className={`shrink-0 ${layout === "row" ? "w-64 sm:w-96" : "w-40"}`}>
        {thumbnail}
      </div>
      <div className="min-w-0 py-0.5">
        <h3
          className={`line-clamp-2 leading-snug font-medium text-slate-900 ${layout === "row" ? "text-lg" : "text-sm"}`}
        >
          {video.title}
        </h3>
        {video.views > 0 && (
          <p className="mt-1 text-xs text-slate-500">
            {formatViews(video.views)} · {timeAgo(video.publishedAt)}
          </p>
        )}
        <p className="mt-1 text-xs text-slate-500">{video.channel}</p>
      </div>
    </button>
  );
}

export function VideoCardSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="aspect-video rounded-xl bg-slate-200" />
      <div className="mt-3 flex gap-3">
        <div className="h-9 w-9 rounded-full bg-slate-200" />
        <div className="flex-1 space-y-2">
          <div className="h-4 rounded bg-slate-200" />
          <div className="h-3 w-2/3 rounded bg-slate-200" />
        </div>
      </div>
    </div>
  );
}
