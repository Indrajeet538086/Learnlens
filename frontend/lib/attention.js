// MediaPipe gives face blendshape scores (0 to 1) and a 4x4 head matrix.
// This file turns them into one attention state.

// what the red warning says for each reason
export const ALERT_TEXT = {
  "eyes-closed": {
    title: "Your eyes are closed",
    advice: "Stay with it, the lecture is still playing.",
  },
  yawning: {
    title: "You're yawning",
    advice: "Feeling sleepy? Sit up straight or take a short break.",
  },
  "looking-away": {
    title: "You look distracted",
    advice: "Look back at the lecture.",
  },
  "no-face": {
    title: "We can't see you",
    advice: "Come back in front of the camera.",
  },
  frowning: {
    title: "You look troubled",
    advice: "Stuck? Rewind a little or write down your question.",
  },
  stretching: {
    title: "You seem tired",
    advice: "Stretching helps. Pause for a short break and come back fresh.",
  },
  moving: {
    title: "Lots of movement",
    advice: "Feeling restless or tired? A 2 minute break can help you focus.",
  },
  phone: {
    title: "Phone or tablet in your hand",
    advice: "Put it away and look back at the lecture.",
  },
};

// how long (ms) a sign must last before it counts
const WAIT = {
  low: {
    eyes: 2500,
    yawn: 1200,
    away: 2500,
    noFace: 4000,
    frown: 5000,
    stretch: 1500,
    phone: 2000,
  },
  normal: {
    eyes: 1500,
    yawn: 800,
    away: 1200,
    noFace: 2500,
    frown: 3500,
    stretch: 1000,
    phone: 1200,
  },
  high: {
    eyes: 1000,
    yawn: 500,
    away: 700,
    noFace: 1500,
    frown: 2500,
    stretch: 600,
    phone: 700,
  },
};

// how far the shoulders move up and down (part of picture height) within the window
const MOVE_RANGE = 0.22;
const MOVE_WINDOW_MS = 2500;

const TURN_LIMIT = 20; // degrees left/right from the normal position
const TILT_LIMIT = 15; // degrees up/down from the normal position = writing
const CALIBRATION_FRAMES = 10; // about 2 seconds
const SMOOTH = 0.4; // smoothing for numbers that wobble between frames

// what we remember between frames
export function newMemory() {
  return {
    baseYaw: 0,
    basePitch: 0,
    samples: 0,
    mouthAvg: 0,
    turnAvg: 0,
    sideAvg: 0,
    closedSince: null,
    yawnSince: null,
    awaySince: null,
    noFaceSince: null,
    frownSince: null,
    armsUpSince: null,
    armsUpTime: null,
    phoneSince: null,
    phoneLastSeen: null,
    phoneMisses: 0,
    bodyTrack: [],
  };
}

function average(scores, names) {
  let sum = 0;
  for (let i = 0; i < names.length; i++) {
    const value = scores[names[i]];
    if (value) sum += value;
  }
  return sum / names.length;
}

function asinDegrees(value) {
  const clamped = Math.max(-1, Math.min(1, value));
  return (Math.asin(clamped) * 180) / Math.PI;
}

export function readFace(scores, matrix) {
  // head angles from the face matrix, after removing its scale
  let yaw = 0;
  let pitch = 0;
  if (matrix) {
    let scale = Math.hypot(matrix[0], matrix[1], matrix[2]);
    if (!scale) scale = 1;
    yaw = asinDegrees(-matrix[2] / scale);
    pitch = asinDegrees(matrix[6] / scale);
  }

  let mouthOpen = scores["jawOpen"];
  if (!mouthOpen) mouthOpen = 0;

  return {
    eyesShut: average(scores, ["eyeBlinkLeft", "eyeBlinkRight"]),
    eyesDown: average(scores, ["eyeLookDownLeft", "eyeLookDownRight"]),
    lookSide: Math.max(
      average(scores, ["eyeLookOutLeft", "eyeLookInRight"]),
      average(scores, ["eyeLookInLeft", "eyeLookOutRight"]),
    ),
    mouthOpen: mouthOpen,
    frown: Math.max(
      average(scores, ["browDownLeft", "browDownRight"]),
      average(scores, ["mouthFrownLeft", "mouthFrownRight"]),
    ),
    yaw: yaw,
    pitch: pitch,
  };
}

// body pose: are the arms raised, and how high are the shoulders
// pose points: 0 nose, 11/12 shoulders, 13/14 elbows, 15/16 wrists (y is 0 at the top)
function isSeen(point, min) {
  let visibility = 1;
  if (point.visibility !== undefined && point.visibility !== null) {
    visibility = point.visibility;
  }
  return visibility > min;
}

export function readPose(points) {
  if (!points || points.length < 17) return null;
  const nose = points[0];

  const shoulders = [];
  if (isSeen(points[11], 0.5)) shoulders.push(points[11]);
  if (isSeen(points[12], 0.5)) shoulders.push(points[12]);

  // hands must go above this line: the shoulders, or the nose if no shoulders
  let top = null;
  let bodyY = null;
  if (shoulders.length > 0) {
    top = shoulders[0].y;
    let total = 0;
    for (let i = 0; i < shoulders.length; i++) {
      total += shoulders[i].y;
      if (shoulders[i].y < top) top = shoulders[i].y;
    }
    bodyY = total / shoulders.length;
  } else if (isSeen(nose, 0.5)) {
    top = nose.y;
    bodyY = nose.y;
  }

  // raised hands often leave the picture, so a barely visible wrist above the picture counts too
  let armsUp = false;
  if (top !== null) {
    const arms = [points[13], points[14], points[15], points[16]];
    for (let i = 0; i < arms.length; i++) {
      const arm = arms[i];
      const aboveLine = isSeen(arm, 0.3) && arm.y < top - 0.05;
      const aboveScreen = arm.y < 0 && isSeen(arm, 0.05);
      if (aboveLine || aboveScreen) armsUp = true;
    }
  }

  return { armsUp: armsUp, bodyY: bodyY };
}

// the object model gives a name and a score (0 to 1) for each thing it sees
// a phone held at an angle is sometimes called a "remote", so that counts when the score is higher
const PHONE_SCORE = 0.4;
const REMOTE_SCORE = 0.5;

export function seesPhone(objects) {
  for (let i = 0; i < objects.length; i++) {
    const item = objects[i];
    if (item.name === "cell phone" && item.score >= PHONE_SCORE) return true;
    if (item.name === "remote" && item.score >= REMOTE_SCORE) return true;
  }
  return false;
}

// phone seen for the whole wait. phone is undefined on frames where the object model did not run.
// one missed check is forgiven, two in a row reset the count
function phoneSignal(phone, memory, now, wait) {
  if (phone === true) {
    if (memory.phoneSince === null) memory.phoneSince = now;
    memory.phoneLastSeen = now;
    memory.phoneMisses = 0;
  } else if (phone === false) {
    memory.phoneMisses++;
    if (memory.phoneMisses >= 2) memory.phoneSince = null;
  }
  if (memory.phoneSince === null) return false;
  if (memory.phoneLastSeen === null) return false;
  return memory.phoneLastSeen - memory.phoneSince >= wait;
}

// tiredness from the body: arms up (stretch) or big up-and-down movement
// pose is undefined when the pose model did not run, null when it found no body
function bodySignal(pose, memory, now, wait) {
  if (pose !== undefined) {
    // one missed check doesn't cancel a stretch
    if (pose && pose.armsUp) memory.armsUpTime = now;
    const armsStillUp =
      memory.armsUpTime !== null && now - memory.armsUpTime <= 500;
    memory.armsUpSince = since(armsStillUp, memory.armsUpSince, now);
    if (pose && pose.bodyY !== null && pose.bodyY !== undefined) {
      memory.bodyTrack.push({ time: now, y: pose.bodyY });
    }
    const recent = [];
    for (let i = 0; i < memory.bodyTrack.length; i++) {
      const point = memory.bodyTrack[i];
      if (now - point.time <= MOVE_WINDOW_MS) recent.push(point);
    }
    memory.bodyTrack = recent;
  }
  if (lasted(memory.armsUpSince, now, wait)) return "stretching";

  const track = memory.bodyTrack;
  if (
    track.length >= 4 &&
    track[track.length - 1].time - track[0].time >= 1000
  ) {
    let highest = track[0].y;
    let lowest = track[0].y;
    for (let i = 0; i < track.length; i++) {
      if (track[i].y > highest) highest = track[i].y;
      if (track[i].y < lowest) lowest = track[i].y;
    }
    if (highest - lowest > MOVE_RANGE) {
      return "moving";
    }
  }
  return null;
}

// how far the head is from the learner's normal position, in degrees
export function headOffset(face, memory) {
  // still learning the normal position
  if (memory.samples < CALIBRATION_FRAMES) return { turn: 0, tilt: 0 };
  return {
    turn: Math.abs(face.yaw - memory.baseYaw),
    tilt: Math.abs(face.pitch - memory.basePitch),
  };
}

// learn the normal head position, then follow slow posture changes
function updateNormal(face, memory) {
  if (face.eyesShut > 0.5) return;
  if (memory.samples < CALIBRATION_FRAMES) {
    memory.samples++;
    memory.baseYaw += (face.yaw - memory.baseYaw) / memory.samples;
    memory.basePitch += (face.pitch - memory.basePitch) / memory.samples;
    return;
  }
  const offset = headOffset(face, memory);
  if (offset.turn < 8 && offset.tilt < 8) {
    memory.baseYaw += (face.yaw - memory.baseYaw) * 0.02;
    memory.basePitch += (face.pitch - memory.basePitch) * 0.02;
  }
}

// keeps the first time a sign was seen, forgets it when the sign stops
function since(active, previous, now) {
  if (!active) return null;
  if (previous === null || previous === undefined) return now;
  return previous;
}

function lasted(start, now, wait) {
  return start !== null && now - start >= wait;
}

// decide the state for this moment, face is null when no face was found
export function decideState(
  face,
  memory,
  now,
  typingNotes,
  sensitivity,
  pose,
  phone,
) {
  if (sensitivity === undefined) sensitivity = "normal";
  const wait = WAIT[sensitivity];

  // phone first, otherwise looking down at it would count as writing notes
  if (phoneSignal(phone, memory, now, wait.phone)) {
    return { state: "distracted", reason: "phone" };
  }

  // stretching or exercising comes next, the face may be out of the picture
  const body = bodySignal(pose, memory, now, wait.stretch);
  if (body) return { state: "tired", reason: body };

  if (!face) {
    memory.noFaceSince = since(true, memory.noFaceSince, now);
    memory.closedSince = null;
    memory.yawnSince = null;
    memory.awaySince = null;
    memory.frownSince = null;
    if (lasted(memory.noFaceSince, now, wait.noFace)) {
      return { state: "away", reason: "no-face" };
    }
    if (typingNotes) return { state: "notes", reason: null };
    return { state: "focused", reason: null };
  }
  memory.noFaceSince = null;

  updateNormal(face, memory);
  const offset = headOffset(face, memory);
  const turn = offset.turn;
  const tilt = offset.tilt;

  // writing in a notebook: head tilted or eyes looking down (but not shut)
  const writing =
    face.eyesShut < 0.8 &&
    (tilt > TILT_LIMIT || (face.eyesDown > 0.55 && face.eyesShut < 0.45));
  const eyesClosed = face.eyesShut > 0.8 || (face.eyesShut > 0.5 && !writing);
  // smooth the wobbly numbers
  memory.mouthAvg += (face.mouthOpen - memory.mouthAvg) * SMOOTH;
  memory.turnAvg += (turn - memory.turnAvg) * SMOOTH;
  memory.sideAvg += (face.lookSide - memory.sideAvg) * SMOOTH;

  // two thresholds (start high, stop lower) so the count doesn't restart
  const alreadyAway = memory.awaySince !== null;
  const wasYawning = memory.yawnSince !== null;

  // turned away from the screen: head or eyes to one side
  const lookingAway = alreadyAway
    ? memory.turnAvg > TURN_LIMIT * 0.7 || memory.sideAvg > 0.35
    : memory.turnAvg > TURN_LIMIT || memory.sideAvg > 0.5;
  // yawn: mouth clearly open, or half open with squinting eyes
  const yawning = wasYawning
    ? memory.mouthAvg > 0.32 || (memory.mouthAvg > 0.25 && face.eyesShut > 0.35)
    : memory.mouthAvg > 0.45 || (memory.mouthAvg > 0.3 && face.eyesShut > 0.35);

  memory.closedSince = since(eyesClosed, memory.closedSince, now);
  memory.yawnSince = since(yawning, memory.yawnSince, now);
  memory.awaySince = since(lookingAway, memory.awaySince, now);
  memory.frownSince = since(face.frown > 0.45, memory.frownSince, now);

  // yawn is checked before eyes closed because yawning squints the eyes
  if (lasted(memory.yawnSince, now, wait.yawn)) {
    return { state: "sleepy", reason: "yawning" };
  }
  if (lasted(memory.closedSince, now, wait.eyes)) {
    return { state: "sleepy", reason: "eyes-closed" };
  }
  if (typingNotes) return { state: "notes", reason: null };
  // looking away is checked before writing
  if (lasted(memory.awaySince, now, wait.away)) {
    return { state: "distracted", reason: "looking-away" };
  }
  if (writing) return { state: "notes", reason: null };

  if (lasted(memory.frownSince, now, wait.frown)) {
    return { state: "disturbed", reason: "frowning" };
  }

  return { state: "focused", reason: null };
}
