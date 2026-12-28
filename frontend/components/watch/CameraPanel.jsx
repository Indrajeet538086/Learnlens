"use client";

import {
  AlertTriangle,
  Camera,
  CameraOff,
  Gauge,
  PauseCircle,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useAccount } from "@/lib/account";
import { api } from "@/lib/api";
import {
  ALERT_TEXT,
  decideState,
  headOffset,
  newMemory,
  readFace,
  readPose,
  seesPhone,
} from "@/lib/attention";

const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
// body model, to notice stretching and big movements
const POSE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
// object model, finds a phone in the picture
const OBJECT_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/float16/1/efficientdet_lite2.tflite";

const LABELS = {
  focused: { text: "Focused", dot: "bg-emerald-400" },
  notes: { text: "Taking notes", dot: "bg-sky-400" },
  sleepy: { text: "Feeling sleepy", dot: "bg-rose-500" },
  tired: { text: "Feeling tired", dot: "bg-violet-400" },
  distracted: { text: "Distracted", dot: "bg-amber-400" },
  disturbed: { text: "Looks disturbed", dot: "bg-orange-400" },
  away: { text: "Not at the screen", dot: "bg-slate-400" },
};

const TICK_MS = 200; // check the face 5 times a second
const HOLD_MS = 2000; // keep a warning on screen a bit after the reason is gone

// ---------- loading the models ----------
// Each model is loaded only once, the first time the camera is turned on.

let faceLoading = null;
let poseLoading = null;
let objectLoading = null;

// make a model, try the graphics card first and then the processor
async function createModel(Model, files, modelUrl, extraOptions, name) {
  const places = ["GPU", "CPU"];

  for (const place of places) {
    const options = Object.assign({ runningMode: "VIDEO" }, extraOptions);
    options.baseOptions = { modelAssetPath: modelUrl, delegate: place };

    try {
      return await Model.createFromOptions(files, options);
    } catch (error) {
      console.warn(`${name} model could not start on the ${place}`, error);
    }
  }

  return null;
}

async function loadFaceNow() {
  const mediapipe = await import("@mediapipe/tasks-vision");
  const files = await mediapipe.FilesetResolver.forVisionTasks(WASM_URL);
  return mediapipe.FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: "GPU" },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });
}

async function loadPoseNow() {
  try {
    const mediapipe = await import("@mediapipe/tasks-vision");
    const files = await mediapipe.FilesetResolver.forVisionTasks(WASM_URL);
    return await createModel(
      mediapipe.PoseLandmarker,
      files,
      POSE_MODEL_URL,
      { numPoses: 1 },
      "body",
    );
  } catch {
    return null;
  }
}

async function loadObjectsNow() {
  try {
    const mediapipe = await import("@mediapipe/tasks-vision");
    const files = await mediapipe.FilesetResolver.forVisionTasks(WASM_URL);
    return await createModel(
      mediapipe.ObjectDetector,
      files,
      OBJECT_MODEL_URL,
      {
        scoreThreshold: 0.35,
        maxResults: 5,
        categoryAllowlist: ["cell phone", "remote"],
      },
      "object",
    );
  } catch {
    return null;
  }
}

function loadFace() {
  if (faceLoading === null) {
    faceLoading = loadFaceNow().catch(function (error) {
      faceLoading = null; // allow a retry after a failed load
      throw error;
    });
  }
  return faceLoading;
}

function loadPose() {
  if (poseLoading === null) poseLoading = loadPoseNow();
  return poseLoading;
}

function loadObjects() {
  if (objectLoading === null) objectLoading = loadObjectsNow();
  return objectLoading;
}

// ---------- small helpers ----------

function stopStream(stream) {
  if (!stream) return;
  const tracks = stream.getTracks();
  for (let i = 0; i < tracks.length; i++) {
    tracks[i].stop();
  }
}

// a short beep made in the browser, no sound file needed
function beep() {
  const audio = new AudioContext();
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.frequency.value = 880;
  volume.gain.value = 0.12;
  tone.connect(volume).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + 0.25);
  tone.onended = function () {
    audio.close();
  };
}

// turn the face model's answer into the numbers we use (null = no face)
function faceFromResult(result) {
  if (result.faceBlendshapes.length === 0) return null;

  const scores = {};
  const categories = result.faceBlendshapes[0].categories;
  for (let i = 0; i < categories.length; i++) {
    scores[categories[i].categoryName] = categories[i].score;
  }

  let matrix = null;
  const matrixes = result.facialTransformationMatrixes;
  if (matrixes && matrixes[0] && matrixes[0].data) {
    matrix = matrixes[0].data;
  }

  return readFace(scores, matrix);
}

// look for a phone in the picture
function phoneInPicture(objectModel, camera, time) {
  const detections = objectModel.detectForVideo(camera, time).detections;
  const found = [];
  for (let i = 0; i < detections.length; i++) {
    const category = detections[i].categories[0];
    if (category) {
      found.push({ name: category.categoryName, score: category.score });
    } else {
      found.push({ name: "", score: 0 });
    }
  }
  return seesPhone(found);
}

// words for the details box
function bodyText(info) {
  if (info === "off") return "model not loaded";
  if (info === "none") return "not found";
  if (info === "loading") return "starting";
  return info;
}

function phoneText(info) {
  if (info === "off") return "model not loaded";
  if (info === "loading") return "starting";
  return info;
}

// ---------- small components ----------

// what to show in place of the camera picture
function Placeholder(props) {
  if (props.status === "error") {
    return (
      <>
        <CameraOff className="text-rose-300" size={28} />
        <p className="text-sm text-neutral-300">
          Camera not available or permission denied.
        </p>
      </>
    );
  }

  if (!props.enabled) {
    return (
      <>
        <Camera className="text-neutral-400" size={28} />
        <p className="text-sm text-neutral-300">Focus monitor is off</p>
      </>
    );
  }

  if (props.status === "loading") {
    return (
      <>
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-white/30 border-t-white" />
        <p className="text-sm text-neutral-300">Starting camera...</p>
      </>
    );
  }

  return (
    <>
      <PauseCircle className="text-neutral-400" size={28} />
      <p className="text-sm text-neutral-300">
        Paused. The camera only runs while the video plays.
      </p>
    </>
  );
}

// the numbers the camera measures
function DetailsBox(props) {
  const details = props.details;

  return (
    <div className="absolute top-14 right-3 rounded-lg bg-black/70 px-2.5 py-1.5 font-mono text-[10px] leading-4 backdrop-blur">
      <p>eyes closed {Math.round(details.eyesShut * 100)}%</p>
      <p>mouth open {Math.round(details.mouthOpen * 100)}%</p>
      <p>eyes to the side {Math.round(details.lookSide * 100)}%</p>
      <p>head turn {Math.round(details.turn)}° (warns at 20)</p>
      <p>head tilt {Math.round(details.tilt)}°</p>
      <p>body: {bodyText(props.bodyInfo)}</p>
      <p>phone: {phoneText(props.phoneInfo)}</p>
    </div>
  );
}

// ---------- the panel ----------

// shows the learner's camera and warns when they look sleepy or distracted (runs in the browser)
export default function CameraPanel(props) {
  const { settings } = useAccount();

  const [enabled, setEnabled] = useState(settings.cameraAutoStart);
  const [status, setStatus] = useState("off");
  const [current, setCurrent] = useState(null);
  const [alert, setAlert] = useState(null);
  const [warnings, setWarnings] = useState(0);
  const [showDetails, setShowDetails] = useState(false);
  const [details, setDetails] = useState(null);

  // what the models see, for the details box ("off" = model could not load)
  const [bodyInfo, setBodyInfo] = useState("loading");
  const [phoneInfo, setPhoneInfo] = useState("loading");

  const cameraRef = useRef(null);

  // latest callbacks and settings, so the camera loop doesn't restart on every render
  const latest = useRef({});
  useEffect(() => {
    latest.current = {
      getVideoTime: props.getVideoTime,
      isTypingNotes: props.isTypingNotes,
      onAutoPause: props.onAutoPause,
      onAlert: props.onAlert,
      settings: settings,
    };
  });

  // tell the watch page whenever the warning changes
  useEffect(() => {
    latest.current.onAlert(alert);
  }, [alert]);

  // the camera loop: runs while the monitor is on and the video is playing
  useEffect(() => {
    if (!enabled || !props.active) return;

    let stopped = false;
    let stream = null;
    let tickTimer;
    let sendTimer;

    const memory = newMemory();
    const seconds = {}; // seconds spent in each state since the last send
    let lastReason = null;
    let lastAlertAt = 0;
    let lastDetailsAt = 0;
    let tickCount = 0;

    // send the collected seconds to the server and start counting again
    function sendSummary() {
      const events = [];
      for (const state in seconds) {
        events.push({
          videoTime: latest.current.getVideoTime(),
          state: state,
          seconds: Math.round(seconds[state] * 10) / 10,
        });
        delete seconds[state];
      }

      if (events.length > 0) {
        api(`/videos/${props.videoId}/attention`, "POST", {
          events: events,
        }).catch(function () {});
      }
    }

    // one look at the camera picture
    function tick(faceModel, poseModel, objectModel) {
      const camera = cameraRef.current;
      if (!camera || camera.readyState < 2) return;

      const now = performance.now();
      const face = faceFromResult(faceModel.detectForVideo(camera, now));
      tickCount++;

      // the body is checked every other frame, it moves slower than the eyes
      let pose = undefined;
      if (poseModel && tickCount % 2 === 0) {
        const poseResult = poseModel.detectForVideo(camera, now + 0.5);
        pose = readPose(poseResult.landmarks[0]);
        if (pose === null) {
          setBodyInfo("none");
        } else if (pose.armsUp) {
          setBodyInfo("arms up");
        } else {
          setBodyInfo("seen");
        }
      }

      // phones are checked every third frame
      let phone = undefined;
      if (objectModel && tickCount % 3 === 0) {
        phone = phoneInPicture(objectModel, camera, now + 1);
        if (phone) {
          setPhoneInfo("phone or tablet");
        } else {
          setPhoneInfo("none");
        }
      }

      // decide how the learner looks right now
      const decision = decideState(
        face,
        memory,
        now,
        latest.current.isTypingNotes(),
        latest.current.settings.alertSensitivity,
        pose,
        phone,
      );
      const state = decision.state;
      const reason = decision.reason;

      if (!seconds[state]) seconds[state] = 0;
      seconds[state] += TICK_MS / 1000;
      setCurrent(state);

      // a new warning: count it, beep and pause the lecture right away
      // (waiting would usually cancel the pause, because the beep makes people look back)
      if (reason && reason !== lastReason) {
        setWarnings((count) => count + 1);
        if (latest.current.settings.alertSound) beep();
        if (latest.current.settings.pauseWhenDistracted) {
          latest.current.onAutoPause(reason);
        }
      }

      // keep the warning on screen for a moment after the reason is gone
      if (reason) {
        lastAlertAt = now;
        setAlert(reason);
      } else if (now - lastAlertAt > HOLD_MS) {
        setAlert(null);
      }
      lastReason = reason;

      // numbers for the details box, twice a second
      if (now - lastDetailsAt > 500) {
        lastDetailsAt = now;
        if (face) {
          const offset = headOffset(face, memory);
          setDetails({
            eyesShut: face.eyesShut,
            mouthOpen: face.mouthOpen,
            lookSide: face.lookSide,
            turn: offset.turn,
            tilt: offset.tilt,
          });
        } else {
          setDetails(null);
        }
      }
    }

    // load the models, open the camera and start the timers
    async function start() {
      setStatus("loading");

      try {
        const [faceModel, poseModel, objectModel] = await Promise.all([
          loadFace(),
          loadPose(),
          loadObjects(),
        ]);
        if (!poseModel) setBodyInfo("off");
        if (!objectModel) setPhoneInfo("off");

        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 360 },
        });
        if (stopped) {
          stopStream(stream);
          return;
        }

        const camera = cameraRef.current;
        camera.srcObject = stream;
        await camera.play();

        // it may have been turned off while the camera was starting
        if (stopped) return;

        setStatus("on");
        tickTimer = setInterval(function () {
          tick(faceModel, poseModel, objectModel);
        }, TICK_MS);
        sendTimer = setInterval(sendSummary, 10000);
      } catch {
        setStatus("error");
        setEnabled(false);
      }
    }

    start();

    // runs when the video pauses, a quiz opens or the page closes
    return () => {
      stopped = true;
      clearInterval(tickTimer);
      clearInterval(sendTimer);
      sendSummary();
      stopStream(stream);

      setCurrent(null);
      setAlert(null);
      setDetails(null);
      setStatus(function (old) {
        if (old === "error") return old;
        return "off";
      });
    };
  }, [enabled, props.active, props.videoId]);

  const showVideo = enabled && props.active && status === "on";

  return (
    <div
      className={`relative aspect-video w-full shrink-0 overflow-hidden rounded-2xl bg-neutral-900 text-white transition-shadow ${
        alert ? "ring-4 ring-rose-500 ring-offset-2 ring-offset-slate-50" : ""
      }`}
    >
      {/* mirrored, like looking in a mirror */}
      <video
        ref={cameraRef}
        muted
        playsInline
        className={`h-full w-full -scale-x-100 object-cover ${showVideo ? "" : "hidden"}`}
      />

      {!showVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
          <Placeholder status={status} enabled={enabled} />
        </div>
      )}

      {/* the red flag */}
      {showVideo && alert && (
        <div className="absolute inset-x-0 top-0 flex items-start gap-2 bg-rose-600/95 px-3 py-2 text-sm">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 animate-pulse" />
          <div>
            <p className="font-semibold">{ALERT_TEXT[alert].title}</p>
            <p className="text-xs text-rose-100">{ALERT_TEXT[alert].advice}</p>
          </div>
        </div>
      )}

      {showVideo && current && !alert && (
        <span className="absolute top-3 left-3 flex items-center gap-2 rounded-full bg-black/60 px-3 py-1 text-sm font-medium backdrop-blur">
          <span className={`h-2 w-2 rounded-full ${LABELS[current].dot}`} />
          {LABELS[current].text}
        </span>
      )}

      {showVideo && showDetails && details && (
        <DetailsBox
          details={details}
          bodyInfo={bodyInfo}
          phoneInfo={phoneInfo}
        />
      )}

      <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-[11px] text-white/70">
          <ShieldCheck size={13} /> Stays on your device
          {warnings > 0 && (
            <span className="ml-2 rounded-full bg-rose-600 px-2 py-0.5 font-medium text-white">
              {warnings} warning{warnings === 1 ? "" : "s"}
            </span>
          )}
        </span>

        <div className="flex items-center gap-1.5">
          {showVideo && (
            <button
              onClick={() => setShowDetails(!showDetails)}
              title="Show what the camera measures"
              className="rounded-full bg-white/15 p-1.5 hover:bg-white/30"
            >
              <Gauge size={14} />
            </button>
          )}
          <button
            onClick={() => {
              setEnabled(!enabled);
              if (status === "error") setStatus("off");
            }}
            className={`rounded-full px-3 py-1 text-xs font-medium ${enabled ? "bg-white/20 hover:bg-white/30" : "bg-indigo-500 hover:bg-indigo-600"}`}
          >
            {enabled ? "Turn off" : "Turn on camera"}
          </button>
        </div>
      </div>
    </div>
  );
}
