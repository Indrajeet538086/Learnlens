"use client";

import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  EyeOff,
  Frown,
  Loader2,
  MoonStar,
  Smartphone,
  UserX,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import AppShell from "@/components/AppShell";
import CameraPanel from "@/components/watch/CameraPanel";
import QuizModal from "@/components/watch/QuizModal";
import StudyTabs from "@/components/watch/StudyTabs";
import VideoPlayer from "@/components/watch/VideoPlayer";
import { useAccount } from "@/lib/account";
import { api } from "@/lib/api";
import { ALERT_TEXT } from "@/lib/attention";
import { formatTime } from "@/lib/format";
import { markActive } from "@/lib/idle";

export default function WatchPage() {
  return (
    <AppShell compact requireLogin>
      <Watch />
    </AppShell>
  );
}

// a part is still being prepared by the server
function isBusy(part) {
  return part.status === "queued" || part.status === "working";
}

// should the space key play/pause? not in text fields, not while a quiz is open
function spaceTogglesVideo(event, quizIsOpen) {
  if (event.code !== "Space") return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (quizIsOpen) return false;

  const target = event.target;
  if (!target) return true;
  if (target.isContentEditable) return false;

  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return false;
  if (tag === "SELECT" || tag === "VIDEO") return false;
  return true;
}

// the first part whose end has been reached and has no quiz yet (null if none)
function findDuePart(parts, skipped, time) {
  for (const part of parts) {
    if (part.quizDone || skipped.includes(part.number)) continue;

    let endsAt = part.end;
    if (part.number === 4) endsAt = part.end - 1;
    if (time >= endsAt) return part;
  }
  return null;
}

function Watch() {
  const { id } = useParams();
  const router = useRouter();
  const { settings } = useAccount();

  const [video, setVideo] = useState(null);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [quiz, setQuiz] = useState(null);
  const [skipped, setSkipped] = useState([]); // parts without a quiz
  const [pausedFor, setPausedFor] = useState(null); // why the focus monitor paused the video
  const [alert, setAlert] = useState(null); // red warning from the focus monitor

  const player = useRef(null);
  const typedAt = useRef(0);

  function loadVideo() {
    api(`/videos/${id}`)
      .then((fresh) => {
        // keep the first play link, a new one would restart the player
        setVideo((old) => {
          if (old && old.playUrl) fresh.playUrl = old.playUrl;
          return fresh;
        });
      })
      .catch((e) => setError(e.message));
  }

  useEffect(() => {
    loadVideo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // keep asking the server while the video or its parts are being prepared
  const opening = video !== null && video.status === "preparing";
  let working = opening;
  if (video !== null) {
    for (const p of video.parts) {
      if (isBusy(p)) working = true;
    }
  }
  useEffect(() => {
    if (!working) return;
    let delay = 4000;
    if (opening) delay = 1500;
    const timer = setInterval(loadVideo, delay);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [working, opening]);

  // the ref keeps the newest value so the key listener is added only once
  const quizOpen = useRef(false);
  useEffect(() => {
    quizOpen.current = quiz !== null;
  });

  // space plays and pauses the video
  useEffect(() => {
    function handleKeyDown(event) {
      if (!spaceTogglesVideo(event, quizOpen.current)) return;
      event.preventDefault();
      if (event.repeat || !player.current) return;

      if (player.current.isPlaying()) player.current.pause();
      else player.current.play();
    }

    function handleKeyUp(event) {
      if (spaceTogglesVideo(event, quizOpen.current)) event.preventDefault();
    }

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, []);

  // twice a second: update the time and open the quiz at the end of a part
  useEffect(() => {
    if (!video || video.status !== "ready") return;
    const timer = setInterval(() => {
      if (!player.current) return;
      const time = player.current.getTime();
      setCurrentTime(time);
      if (!playing || quiz !== null) return;

      const due = findDuePart(video.parts, skipped, time);
      if (due) {
        player.current.pause();
        setQuiz(due.number);
      }
    }, 500);
    return () => clearInterval(timer);
  }, [video, playing, quiz, skipped]);

  // save the position every 10 seconds (this also starts the next part)
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      let position = 0;
      if (player.current) position = player.current.getTime();
      api(`/videos/${id}/progress`, "PUT", { position: position })
        .then(loadVideo)
        .catch(() => {});
    }, 10000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, id]);

  // a playing video counts as using the site, even if the mouse does not move
  useEffect(() => {
    if (!playing) return;
    markActive();
    const timer = setInterval(markActive, 30000);
    return () => clearInterval(timer);
  }, [playing]);

  function getTime() {
    if (player.current) return player.current.getTime();
    return 0;
  }

  function typedRecently() {
    return Date.now() - typedAt.current < 10000;
  }

  function handleEnd() {
    setPlaying(false);
    let last = null;
    for (const p of video.parts) {
      if (p.number === 4) last = p;
    }
    if (last && !last.quizDone && !skipped.includes(4)) setQuiz(4);
    else router.push(`/report/${id}`);
  }

  function endQuiz(score) {
    if (!video || quiz === null) return;
    const number = quiz;
    if (score === null) {
      setSkipped(skipped.concat([number]));
    } else {
      // mark the part as done without waiting for the server
      const newParts = [];
      for (const p of video.parts) {
        if (p.number === number) {
          newParts.push(Object.assign({}, p, { quizDone: true, score: score }));
        } else {
          newParts.push(p);
        }
      }
      const newVideo = Object.assign({}, video);
      newVideo.parts = newParts;
      setVideo(newVideo);
    }
    setQuiz(null);
    if (number === 4) router.push(`/report/${id}`);
    else if (player.current) player.current.play();
  }

  if (error) {
    return (
      <p className="mx-auto mt-10 max-w-xl rounded-xl bg-rose-50 p-4 text-rose-700">
        {error}
      </p>
    );
  }

  // a video that is still preparing can already play
  if (!video || video.status === "failed") {
    return <NotReady video={video} />;
  }

  return (
    <>
      <div className="grid gap-4 p-4 lg:h-[calc(100dvh-3.5rem)] lg:grid-cols-[minmax(0,1fr)_380px] lg:overflow-hidden xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex min-h-0 flex-col gap-3">
          <div className="relative aspect-video overflow-hidden rounded-2xl bg-black lg:aspect-auto lg:min-h-0 lg:flex-1">
            <VideoPlayer
              source={video.source}
              playUrl={video.playUrl}
              youtubeId={video.youtubeId}
              startAt={video.lastPosition}
              speed={settings.playbackSpeed}
              captions={settings.captions}
              onReady={function (c) {
                player.current = c;
              }}
              onPlay={function () {
                setPlaying(true);
                setPausedFor(null);
              }}
              onPause={() => setPlaying(false)}
              onEnded={handleEnd}
            />
            {alert && !pausedFor && <AlertBanner reason={alert} />}
            {pausedFor && (
              <AutoPauseOverlay
                reason={pausedFor}
                onContinue={function () {
                  player.current.play();
                }}
              />
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="line-clamp-1 text-lg font-semibold">
                {video.title}
              </h1>
              <p className="text-sm text-slate-500">
                {video.source === "upload" ? "Your upload" : video.channel}
              </p>
            </div>
            <Link
              href={`/report/${video.id}`}
              className="flex items-center gap-2 rounded-full border border-slate-300 bg-surface px-4 py-1.5 text-sm font-medium hover:bg-slate-50"
            >
              <BarChart3 size={16} /> Report
            </Link>
          </div>

          {opening ? (
            <p className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
              <Loader2 size={12} className="animate-spin" /> Getting the
              transcript, slides and quizzes ready. You can already watch.
            </p>
          ) : (
            <PartProgress
              parts={video.parts}
              currentTime={currentTime}
              duration={video.duration}
            />
          )}
        </div>

        <div className="flex min-h-0 flex-col gap-3 lg:h-full">
          <CameraPanel
            videoId={video.id}
            active={playing && quiz === null}
            getVideoTime={getTime}
            isTypingNotes={typedRecently}
            onAutoPause={function (reason) {
              if (player.current) player.current.pause();
              setPausedFor(reason);
            }}
            onAlert={setAlert}
          />
          <div className="flex h-[70dvh] min-h-0 lg:h-auto lg:flex-1">
            <StudyTabs
              videoId={video.id}
              youtubeId={video.youtubeId}
              transcript={video.transcript}
              slides={video.slides}
              parts={video.parts}
              initialNotes={video.notes}
              currentTime={currentTime}
              onSeek={function (seconds) {
                if (player.current) player.current.seek(seconds);
              }}
              onTyping={function () {
                typedAt.current = Date.now();
              }}
            />
          </div>
        </div>
      </div>

      {quiz !== null && (
        <QuizModal videoId={video.id} part={quiz} onFinish={endQuiz} />
      )}
    </>
  );
}

// shown while the video loads, or when it could not be used
function NotReady(props) {
  const video = props.video;
  const failed = video && video.status === "failed";

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] flex-col items-center justify-center gap-3 px-4 text-center">
      {failed ? (
        <>
          <p className="text-lg font-semibold">This video can&apos;t be used</p>
          <p className="max-w-md text-slate-500">{video.error}</p>
          <Link
            href="/"
            className="mt-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white"
          >
            Pick another lecture
          </Link>
        </>
      ) : (
        <>
          <Loader2 className="animate-spin text-indigo-600" size={36} />
          <p className="text-lg font-semibold">Opening the lecture</p>
        </>
      )}
    </div>
  );
}

// red warning on top of the video while the focus monitor sees a problem
function AlertBanner(props) {
  const text = ALERT_TEXT[props.reason];

  return (
    <div className="pointer-events-none absolute top-4 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-rose-600 px-4 py-2.5 text-white shadow-lg">
      <AlertTriangle size={20} className="shrink-0 animate-pulse" />
      <div>
        <p className="text-sm font-semibold">{text.title}</p>
        <p className="text-xs text-rose-100">{text.advice}</p>
      </div>
    </div>
  );
}

const PAUSE_ICONS = {
  "eyes-closed": <MoonStar size={36} className="text-amber-300" />,
  yawning: <MoonStar size={36} className="text-amber-300" />,
  "looking-away": <EyeOff size={36} className="text-sky-300" />,
  "no-face": <UserX size={36} className="text-neutral-300" />,
  frowning: <Frown size={36} className="text-orange-300" />,
  stretching: <Activity size={36} className="text-violet-300" />,
  moving: <Activity size={36} className="text-violet-300" />,
  phone: <Smartphone size={36} className="text-rose-300" />,
};

// covers the video after the focus monitor paused it
function AutoPauseOverlay(props) {
  const text = ALERT_TEXT[props.reason];

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/75 p-6 text-center text-white">
      {PAUSE_ICONS[props.reason]}
      <p className="text-lg font-semibold">{text.title}</p>
      <p className="max-w-sm text-sm text-neutral-300">
        {text.advice} We paused the lecture so you don&apos;t miss anything.
      </p>
      <button
        onClick={props.onContinue}
        className="mt-1 rounded-full bg-white px-5 py-2 text-sm font-semibold text-black"
      >
        I&apos;m back, continue
      </button>
    </div>
  );
}

// the small text under each part's progress bar
function partLabel(part) {
  if (part.quizDone) return `Quiz ${part.score}/5`;
  if (isBusy(part)) return "Preparing...";
  if (part.status === "failed") return "Needs retry";
  return `Quiz at ${formatTime(part.end)}`;
}

// how much of a part has been watched, 0 to 100
function percentWatched(part, currentTime, duration) {
  if (duration <= 0) return 0;

  const percent = ((currentTime - part.start) / (part.end - part.start)) * 100;
  return Math.min(100, Math.max(0, percent));
}

// four segments under the video, one per part
function PartProgress(props) {
  return (
    <div className="grid shrink-0 grid-cols-4 gap-2">
      {props.parts.map((part) => {
        const filled = percentWatched(part, props.currentTime, props.duration);

        return (
          <div key={part.number} className="min-w-0">
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all"
                style={{ width: `${filled}%` }}
              />
            </div>
            <p
              className={`mt-1.5 flex items-center gap-1 truncate text-xs ${part.quizDone ? "text-emerald-700" : "text-slate-500"}`}
            >
              {part.quizDone && <CheckCircle2 size={12} />}
              {isBusy(part) && <Loader2 size={12} className="animate-spin" />}
              Part {part.number} · {partLabel(part)}
            </p>
          </div>
        );
      })}
    </div>
  );
}
