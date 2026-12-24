"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import AppShell from "@/components/AppShell";
import { openYoutube } from "@/lib/openYoutube";

// adds the video to the library, then goes to the watch page
export default function OpenPage() {
  return (
    <AppShell requireLogin>
      <Open />
    </AppShell>
  );
}

function Open() {
  const { youtubeId } = useParams();
  const router = useRouter();
  const [error, setError] = useState("");

  useEffect(() => {
    openYoutube(youtubeId)
      .then((path) => router.replace(path))
      .catch((e) => setError(e.message));
  }, [youtubeId, router]);

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col items-center justify-center gap-3">
      {error ? (
        <p className="rounded-xl bg-rose-50 p-4 text-rose-700">{error}</p>
      ) : (
        <>
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
          <p className="text-slate-500">Opening the lecture...</p>
        </>
      )}
    </div>
  );
}
