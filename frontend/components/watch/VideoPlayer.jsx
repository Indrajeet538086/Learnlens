"use client";

import { useEffect, useRef } from "react";

// load the youtube script once
let youtubeReady = null;

function loadYouTube() {
  if (!youtubeReady) {
    youtubeReady = new Promise((resolve) => {
      if (window.YT && window.YT.Player) {
        resolve(window.YT);
        return;
      }
      window.onYouTubeIframeAPIReady = function () {
        resolve(window.YT);
      };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      document.body.appendChild(script);
    });
  }
  return youtubeReady;
}

// both players give the page the same controls through onReady
export default function VideoPlayer(props) {
  if (props.source === "youtube") {
    return (
      <YouTubePlayer
        youtubeId={props.youtubeId}
        startAt={props.startAt}
        speed={props.speed}
        captions={props.captions}
        onReady={props.onReady}
        onPlay={props.onPlay}
        onPause={props.onPause}
        onEnded={props.onEnded}
      />
    );
  }
  return (
    <FilePlayer
      playUrl={props.playUrl}
      startAt={props.startAt}
      speed={props.speed}
      onReady={props.onReady}
      onPlay={props.onPlay}
      onPause={props.onPause}
      onEnded={props.onEnded}
    />
  );
}

// uploaded videos use the normal HTML <video> tag
function FilePlayer(props) {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    props.onReady({
      play: function () {
        return video.play();
      },
      pause: function () {
        video.pause();
      },
      seek: function (seconds) {
        video.currentTime = seconds;
      },
      getTime: function () {
        return video.currentTime;
      },
      isPlaying: function () {
        return !video.paused && !video.ended;
      },
    });
    // only once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  let src = undefined;
  if (props.playUrl) src = props.playUrl;

  return (
    <video
      ref={videoRef}
      src={src}
      controls
      playsInline
      className="h-full w-full bg-black object-contain"
      onLoadedMetadata={function (e) {
        if (props.startAt > 0) e.currentTarget.currentTime = props.startAt;
        e.currentTarget.playbackRate = props.speed;
      }}
      onPlay={props.onPlay}
      onPause={props.onPause}
      onEmptied={props.onPause}
      onEnded={props.onEnded}
    />
  );
}

// YouTube videos play inside YouTube's own embedded player
function YouTubePlayer(props) {
  const boxRef = useRef(null);
  const events = useRef({
    onPlay: props.onPlay,
    onPause: props.onPause,
    onEnded: props.onEnded,
  });

  useEffect(() => {
    events.current = {
      onPlay: props.onPlay,
      onPause: props.onPause,
      onEnded: props.onEnded,
    };
  });

  useEffect(() => {
    let player = null;
    let cancelled = false;
    let captionsOn = 0;
    if (props.captions) captionsOn = 1;

    loadYouTube().then(function (YT) {
      if (cancelled || !boxRef.current) return;

      // youtube replaces this element with an iframe
      const holder = document.createElement("div");
      boxRef.current.appendChild(holder);

      player = new YT.Player(holder, {
        videoId: props.youtubeId,
        width: "100%",
        height: "100%",
        playerVars: {
          rel: 0,
          modestbranding: 1,
          start: Math.floor(props.startAt),
          cc_load_policy: captionsOn, // 1 = captions on from the start
        },
        events: {
          onReady: function () {
            player.setPlaybackRate(props.speed);
            props.onReady({
              play: function () {
                player.playVideo();
              },
              pause: function () {
                player.pauseVideo();
              },
              seek: function (seconds) {
                player.seekTo(seconds, true);
              },
              getTime: function () {
                return player.getCurrentTime();
              },
              // state 1 = playing, 3 = buffering
              isPlaying: function () {
                const state = player.getPlayerState();
                return state === 1 || state === 3;
              },
            });
          },
          // state 0 = ended, 1 = playing, 2 = paused
          onStateChange: function (event) {
            if (event.data === 1) events.current.onPlay();
            if (event.data === 2) events.current.onPause();
            if (event.data === 0) events.current.onEnded();
          },
        },
      });
    });

    return () => {
      cancelled = true;
      if (player) player.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.youtubeId]);

  return (
    <div
      ref={boxRef}
      className="h-full w-full bg-black [&>iframe]:h-full [&>iframe]:w-full"
    />
  );
}
