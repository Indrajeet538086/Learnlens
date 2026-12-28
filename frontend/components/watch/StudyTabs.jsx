"use client";

import { ChevronLeft, ChevronRight, Loader2, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import VideoCard from "@/components/VideoCard";
import { api } from "@/lib/api";
import { formatTime } from "@/lib/format";

const TABS = ["Slides", "Transcript", "Notes", "Up next"];

// panel under the camera, tabs stay mounted (only hidden) so notes survive a tab switch
export default function StudyTabs(props) {
  const [tab, setTab] = useState("Slides");
  let tabs = TABS.slice(0, 3);
  if (props.youtubeId) tabs = TABS;

  // find the part being watched, and check if it is still being prepared
  let currentPart = props.parts.find(function (p) {
    return props.currentTime >= p.start && props.currentTime < p.end;
  });
  if (!currentPart) currentPart = props.parts[0];
  let preparing = false;
  if (
    currentPart &&
    currentPart.status !== "ready" &&
    currentPart.status !== "failed"
  ) {
    preparing = true;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-surface">
      <div className="flex shrink-0 gap-1 border-b border-slate-100 px-2 pt-2">
        {tabs.map((name) => (
          <button
            key={name}
            onClick={() => setTab(name)}
            className={`rounded-t-lg px-3 py-2 text-sm font-medium ${tab === name ? "border-b-2 border-indigo-600 text-indigo-700" : "text-slate-500 hover:text-slate-800"}`}
          >
            {name}
          </button>
        ))}
      </div>

      {preparing && tab !== "Notes" && tab !== "Up next" && (
        <p className="flex shrink-0 items-center gap-2 bg-indigo-50 px-4 py-2 text-xs text-indigo-700">
          <Loader2 size={14} className="animate-spin" /> Preparing part{" "}
          {currentPart.number} while you watch...
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className={tab === "Slides" ? "" : "hidden"}>
          <Slides
            slides={props.slides}
            currentTime={props.currentTime}
            onSeek={props.onSeek}
          />
        </div>
        <div className={tab === "Transcript" ? "" : "hidden"}>
          <Transcript
            transcript={props.transcript}
            currentTime={props.currentTime}
            onSeek={props.onSeek}
            active={tab === "Transcript"}
          />
        </div>
        <div className={tab === "Notes" ? "h-full" : "hidden"}>
          <Notes
            videoId={props.videoId}
            initialNotes={props.initialNotes}
            onTyping={props.onTyping}
          />
        </div>
        {props.youtubeId && tab === "Up next" && (
          <UpNext youtubeId={props.youtubeId} />
        )}
      </div>
    </div>
  );
}

function Transcript(props) {
  const activeRef = useRef(null);
  const activeIndex = props.transcript.findIndex(
    (line) => props.currentTime >= line.start && props.currentTime < line.end,
  );

  // keep the line being spoken in view
  useEffect(() => {
    if (props.active && activeRef.current) {
      activeRef.current.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
    }
  }, [activeIndex, props.active]);

  if (props.transcript.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        The transcript appears here as the lecture is processed.
      </p>
    );
  }

  return (
    <div className="space-y-0.5">
      {props.transcript.map((line, i) => (
        <button
          key={i}
          ref={i === activeIndex ? activeRef : null}
          onClick={() => props.onSeek(line.start)}
          className={`flex w-full gap-3 rounded-lg px-2 py-1.5 text-left text-sm ${i === activeIndex ? "bg-indigo-50 text-indigo-900" : "text-slate-700 hover:bg-slate-50"}`}
        >
          <span className="w-10 shrink-0 pt-0.5 text-xs text-slate-400 tabular-nums">
            {formatTime(line.start)}
          </span>
          <span>{line.text}</span>
        </button>
      ))}
    </div>
  );
}

function Slides(props) {
  const slides = props.slides;
  const [picked, setPicked] = useState(null);

  // the current slide is the last one that started before the current time
  let current = 0;
  for (let i = 0; i < slides.length; i++) {
    if (slides[i].startTime <= props.currentTime) current = i;
  }
  let index = current;
  if (picked !== null) index = picked;
  const slide = slides[index];

  if (!slide) {
    return (
      <p className="text-sm text-slate-500">
        Slides appear here as each part of the lecture is prepared.
      </p>
    );
  }

  return (
    <div>
      <div className="rounded-xl border border-slate-200 bg-gradient-to-br from-indigo-50 to-transparent p-5">
        <p className="mb-1 text-xs font-medium text-indigo-600">
          Slide {index + 1} of {slides.length} · {formatTime(slide.startTime)}
        </p>
        <h3 className="mb-3 text-lg leading-snug font-semibold">
          {slide.title}
        </h3>
        {slide.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={slide.imageUrl}
            alt="Board at this point of the lecture"
            className="mb-3 w-full rounded-lg border border-slate-200"
          />
        )}
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
          {slide.bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      </div>

      <div className="mt-3 flex items-center justify-between text-sm">
        <button
          disabled={index === 0}
          onClick={() => setPicked(index - 1)}
          className="rounded-full p-2 hover:bg-slate-100 disabled:opacity-30"
          aria-label="Previous slide"
        >
          <ChevronLeft size={18} />
        </button>
        <button
          onClick={() => {
            setPicked(null);
            props.onSeek(slide.startTime);
          }}
          className="flex items-center gap-1.5 rounded-full px-3 py-1.5 font-medium text-indigo-700 hover:bg-indigo-50"
        >
          <Play size={14} /> Play from here
        </button>
        <button
          disabled={index === slides.length - 1}
          onClick={() => setPicked(index + 1)}
          className="rounded-full p-2 hover:bg-slate-100 disabled:opacity-30"
          aria-label="Next slide"
        >
          <ChevronRight size={18} />
        </button>
      </div>
      {picked !== null && (
        <button
          onClick={() => setPicked(null)}
          className="mt-1 w-full text-xs text-slate-500 hover:text-slate-800"
        >
          Follow the video again
        </button>
      )}
    </div>
  );
}

function Notes(props) {
  const [notes, setNotes] = useState(props.initialNotes);
  const [saved, setSaved] = useState(true);

  // save one second after typing stops
  useEffect(() => {
    if (saved) return;
    const timer = setTimeout(() => {
      api(`/videos/${props.videoId}/notes`, "PUT", { notes: notes })
        .then(function () {
          setSaved(true);
        })
        .catch(function () {});
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [notes, saved, props.videoId]);

  return (
    <div className="flex h-full flex-col">
      <textarea
        value={notes}
        onChange={(e) => {
          setNotes(e.target.value);
          setSaved(false);
          props.onTyping(); // the focus monitor knows the learner is writing
        }}
        placeholder="Write your notes here. They are saved automatically."
        className="min-h-60 flex-1 resize-none rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-indigo-400"
      />
      <p className="mt-1 text-right text-xs text-slate-400">
        {saved ? "Saved" : "Saving..."}
      </p>
    </div>
  );
}

function UpNext(props) {
  const [videos, setVideos] = useState(null);

  useEffect(() => {
    api(`/youtube/related/${props.youtubeId}`)
      .then(function (data) {
        setVideos(data.videos);
      })
      .catch(function () {
        setVideos([]);
      });
  }, [props.youtubeId]);

  if (videos === null) {
    return <p className="text-sm text-slate-500">Loading...</p>;
  }
  if (videos.length === 0) {
    return <p className="text-sm text-slate-500">No suggestions right now.</p>;
  }

  return (
    <div className="space-y-3">
      {videos.map((video) => (
        <VideoCard key={video.youtubeId} video={video} layout="small" />
      ))}
    </div>
  );
}
