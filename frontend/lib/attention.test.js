import { describe, expect, it } from "vitest";

import {
  decideState,
  newMemory,
  readFace,
  readPose,
  seesPhone,
} from "./attention";

// A 4x4 face matrix (column by column) for a head tilted and turned by some degrees.
function head(tilt, turn) {
  if (!turn) {
    turn = 0;
  }

  const x = (tilt * Math.PI) / 180;
  const y = (turn * Math.PI) / 180;
  const r = [
    [Math.cos(y), Math.sin(y) * Math.sin(x), Math.sin(y) * Math.cos(x)],
    [0, Math.cos(x), -Math.sin(x)],
    [-Math.sin(y), Math.cos(y) * Math.sin(x), Math.cos(y) * Math.cos(x)],
  ];
  return [
    r[0][0],
    r[1][0],
    r[2][0],
    0,
    r[0][1],
    r[1][1],
    r[2][1],
    0,
    r[0][2],
    r[1][2],
    r[2][2],
    0,
    0,
    0,
    -40,
    1,
  ];
}

const OPEN = { eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05 };

// Look normally for 2 seconds so the app learns the head position,
// then show this face for `ms` milliseconds. Returns the last result.
function watch(scores, ms, matrix, typing, cameraTilt) {
  if (!matrix) {
    matrix = head(0);
  }
  if (!typing) {
    typing = false;
  }
  if (!cameraTilt) {
    cameraTilt = 0;
  }

  const memory = newMemory();
  let t = 0;
  while (t < 2000) {
    decideState(readFace(OPEN, head(cameraTilt)), memory, t, false);
    t += 200;
  }

  const start = t;
  let result = decideState(readFace(scores, matrix), memory, t, typing);
  t += 200;
  while (t <= start + ms) {
    result = decideState(readFace(scores, matrix), memory, t, typing);
    t += 200;
  }
  return result;
}

describe("focus rules", () => {
  it("open eyes looking at the screen is focused", () => {
    expect(watch(OPEN, 3000)).toEqual({ state: "focused", reason: null });
  });

  it("a camera above the screen does not make the learner look like they are writing", () => {
    // the camera sees the head tilted 20 degrees all the time, that is normal
    expect(watch(OPEN, 3000, head(20), false, 20)).toEqual({
      state: "focused",
      reason: null,
    });
  });

  it("turning the head away is distracted, even with a camera above the screen (the reported bug)", () => {
    // a quick look is fine
    expect(watch(OPEN, 1000, head(20, 35), false, 20).state).toBe("focused");
    expect(watch(OPEN, 2600, head(20, 35), false, 20)).toEqual({
      state: "distracted",
      reason: "looking-away",
    });
  });

  it("looking to the side with the eyes only is distracted too", () => {
    const side = {
      eyeBlinkLeft: 0.05,
      eyeBlinkRight: 0.05,
      eyeLookOutLeft: 0.7,
      eyeLookInRight: 0.7,
    };

    expect(watch(side, 2600)).toEqual({
      state: "distracted",
      reason: "looking-away",
    });
  });

  it("closed eyes become sleepy, even though closed eyes also look 'down'", () => {
    const closed = {
      eyeBlinkLeft: 0.9,
      eyeBlinkRight: 0.9,
      eyeLookDownLeft: 0.7,
      eyeLookDownRight: 0.7,
    };

    // still just a blink
    expect(watch(closed, 1000).state).toBe("focused");
    expect(watch(closed, 2000)).toEqual({
      state: "sleepy",
      reason: "eyes-closed",
    });
  });

  it("a long wide-open mouth is a yawn, short talking is not", () => {
    const wide = { eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05, jawOpen: 0.75 };
    const talk = { eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05, jawOpen: 0.3 };

    expect(watch(wide, 400).state).toBe("focused");
    expect(watch(wide, 1400)).toEqual({
      state: "sleepy",
      reason: "yawning",
    });
    expect(watch(talk, 3000).state).toBe("focused");
  });

  // Show a different face on every frame: frames[i % frames.length]
  function watchFrames(frames, ms) {
    const memory = newMemory();
    let t = 0;
    while (t < 2000) {
      decideState(readFace(OPEN, head(0)), memory, t, false);
      t += 200;
    }

    const start = t;
    let result = decideState(readFace(frames[0], head(0)), memory, t, false);
    let i = 1;
    while (t + 200 <= start + ms) {
      t += 200;
      const face = frames[i % frames.length];
      result = decideState(readFace(face, head(0)), memory, t, false);
      i++;
    }
    return result;
  }

  it("a yawn that opens in waves still counts (the mouth dips for a moment)", () => {
    const wide = { eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05, jawOpen: 0.65 };
    const dip = { eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05, jawOpen: 0.25 };

    expect(watchFrames([wide, wide, dip], 2000)).toEqual({
      state: "sleepy",
      reason: "yawning",
    });
  });

  it("a half open mouth with squinting eyes is a yawn, not closed eyes", () => {
    const yawnFace = { jawOpen: 0.38, eyeBlinkLeft: 0.6, eyeBlinkRight: 0.6 };

    expect(watchFrames([yawnFace], 2000)).toEqual({
      state: "sleepy",
      reason: "yawning",
    });
  });

  it("fast talking (mouth opening and closing) is not a yawn", () => {
    const open = { eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05, jawOpen: 0.5 };
    const shut = { eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05, jawOpen: 0.05 };

    expect(watchFrames([open, shut], 4000)).toEqual({
      state: "focused",
      reason: null,
    });
  });

  it("one shaky head reading does not restart the distraction count", () => {
    const memory = newMemory();
    let t = 0;
    while (t < 2000) {
      decideState(readFace(OPEN, head(0)), memory, t, false);
      t += 200;
    }

    let result = decideState(readFace(OPEN, head(0, 35)), memory, t, false);
    for (let i = 1; i <= 8; i++) {
      t += 200;

      // every 4th frame the head looks almost straight for a moment
      let turn = 35;
      if (i % 4 === 0) {
        turn = 5;
      }
      result = decideState(readFace(OPEN, head(0, turn)), memory, t, false);
    }

    expect(result).toEqual({ state: "distracted", reason: "looking-away" });
  });

  it("head down over a notebook counts as taking notes", () => {
    const writing = {
      eyeBlinkLeft: 0.6,
      eyeBlinkRight: 0.6,
      eyeLookDownLeft: 0.7,
      eyeLookDownRight: 0.7,
    };

    expect(watch(writing, 3000, head(25))).toEqual({
      state: "notes",
      reason: null,
    });
  });

  it("typing in the notes tab counts as notes, even with the eyes on the side of the screen", () => {
    const side = {
      eyeBlinkLeft: 0.05,
      eyeBlinkRight: 0.05,
      eyeLookOutLeft: 0.7,
      eyeLookInRight: 0.7,
    };

    const result = watch(side, 3000, head(0), true);

    expect(result.state).toBe("notes");
  });

  // 17 pose points: nose on top, shoulders below it, wrists down unless armsUp
  function body(shoulderY, armsUp) {
    const points = [];
    for (let i = 0; i < 17; i++) {
      points.push({ x: 0.5, y: shoulderY + 0.3, visibility: 0.9 });
    }

    // nose
    points[0] = { x: 0.5, y: shoulderY - 0.2, visibility: 0.9 };
    points[11] = { x: 0.4, y: shoulderY, visibility: 0.9 };
    points[12] = { x: 0.6, y: shoulderY, visibility: 0.9 };

    if (armsUp) {
      // wrists above the head
      points[15] = { x: 0.3, y: shoulderY - 0.35, visibility: 0.9 };
      points[16] = { x: 0.7, y: shoulderY - 0.35, visibility: 0.9 };
    }
    return points;
  }

  // The face looks normal and the body changes every frame: bodies[i % bodies.length]
  function watchBody(bodies, ms) {
    const memory = newMemory();
    const pose = readPose(bodies[0]);
    let result = decideState(
      readFace(OPEN, head(0)),
      memory,
      0,
      false,
      "normal",
      pose,
    );

    let i = 1;
    for (let t = 200; t <= ms; t += 200) {
      const nextPose = readPose(bodies[i % bodies.length]);
      result = decideState(
        readFace(OPEN, head(0)),
        memory,
        t,
        false,
        "normal",
        nextPose,
      );
      i++;
    }
    return result;
  }

  it("reads raised arms from the pose points", () => {
    expect(readPose(body(0.6, true)).armsUp).toBe(true);
    expect(readPose(body(0.6, false)).armsUp).toBe(false);
    expect(readPose(undefined)).toBeNull();
  });

  it("arms raised for a second (a stretch) warns that the learner seems tired", () => {
    expect(watchBody([body(0.6, true)], 1400)).toEqual({
      state: "tired",
      reason: "stretching",
    });
  });

  it("hands that left the top of a close laptop camera picture still count as raised", () => {
    const points = body(0.75, false);
    // guessed above the picture, hardly visible
    points[15] = { x: 0.3, y: -0.15, visibility: 0.1 };
    points[16] = { x: 0.7, y: -0.12, visibility: 0.08 };

    expect(readPose(points).armsUp).toBe(true);
  });

  it("partly visible elbows at head height count as raised arms", () => {
    const points = body(0.75, false);
    points[13] = { x: 0.2, y: 0.4, visibility: 0.4 };

    expect(readPose(points).armsUp).toBe(true);
  });

  it("a hardly visible guess inside the picture is not trusted", () => {
    const points = body(0.75, false);
    points[15] = { x: 0.3, y: 0.3, visibility: 0.1 };

    expect(readPose(points).armsUp).toBe(false);
  });

  it("losing the arms for one moment during a stretch doesn't cancel it", () => {
    const up = body(0.6, true);
    const down = body(0.6, false);

    expect(watchBody([up, up, up, down, up, up, up, up], 1600)).toEqual({
      state: "tired",
      reason: "stretching",
    });
  });

  it("a quick hand raise (scratching the head) is not a stretch", () => {
    const up = body(0.6, true);
    const down = body(0.6, false);
    const quick = [up, up, down, down, down, down, down, down];

    expect(watchBody(quick, 3000).reason).toBeNull();
  });

  it("big up-and-down movement (crunches) warns about movement", () => {
    const crunches = [
      body(0.5, false),
      body(0.6, false),
      body(0.75, false),
      body(0.85, false),
      body(0.75, false),
      body(0.6, false),
    ];

    expect(watchBody(crunches, 2400)).toEqual({
      state: "tired",
      reason: "moving",
    });
  });

  it("small natural movement in the chair is fine", () => {
    const sitting = [
      body(0.6, false),
      body(0.62, false),
      body(0.65, false),
      body(0.62, false),
    ];

    expect(watchBody(sitting, 4000)).toEqual({
      state: "focused",
      reason: null,
    });
  });

  describe("phone or tablet in the hand", () => {
    // The object check runs on every third frame (every 600 ms), other frames have no answer.
    // sighting(i) gives the answer for frame i (frames are 200 ms apart).
    function watchPhone(sighting, ms) {
      const memory = newMemory();

      // 2 seconds of normal watching first
      for (let t = 0; t < 2000; t += 200) {
        decideState(readFace(OPEN, head(0)), memory, t, false);
      }

      let result = decideState(readFace(OPEN, head(0)), memory, 2000, false);
      let i = 0;
      for (let t = 2200; t <= 2000 + ms; t += 200) {
        result = decideState(
          readFace(OPEN, head(0)),
          memory,
          t,
          false,
          "normal",
          undefined,
          sighting(i),
        );
        i++;
      }
      return result;
    }

    // Make a sighting function from a list of answers, one for every third frame.
    function checks(answers) {
      return function (i) {
        if (i % 3 === 0) {
          return answers[i / 3];
        }
        return undefined;
      };
    }

    const phoneEverywhere = checks(Array(30).fill(true));

    it("a phone counts, other things do not", () => {
      expect(seesPhone([{ name: "cell phone", score: 0.6 }])).toBe(true);
      expect(seesPhone([{ name: "cell phone", score: 0.2 }])).toBe(false);
      expect(seesPhone([{ name: "cup", score: 0.9 }])).toBe(false);
      expect(seesPhone([])).toBe(false);
    });

    it("a phone held at an angle that the model calls a remote counts when the model is sure", () => {
      expect(seesPhone([{ name: "remote", score: 0.6 }])).toBe(true);
      expect(seesPhone([{ name: "remote", score: 0.3 }])).toBe(false);
    });

    it("a laptop never counts: the learner may be at their own laptop", () => {
      expect(seesPhone([{ name: "laptop", score: 0.95 }])).toBe(false);
    });

    it("a phone in the picture for a while is a red warning", () => {
      expect(watchPhone(phoneEverywhere, 2000)).toEqual({
        state: "distracted",
        reason: "phone",
      });
    });

    it("shows up before 'taking notes' even when the head is down looking at it", () => {
      const memory = newMemory();
      for (let t = 0; t < 2000; t += 200) {
        decideState(readFace(OPEN, head(0)), memory, t, false);
      }

      let result = { state: "focused", reason: null };
      let i = 0;
      for (let t = 2000; t <= 4500; t += 200) {
        let sighting = undefined;
        if (i % 3 === 0) {
          sighting = true;
        }

        // head tilted down at the phone, it would be writing without the phone
        result = decideState(
          readFace(OPEN, head(30)),
          memory,
          t,
          false,
          "normal",
          undefined,
          sighting,
        );
        i++;
      }

      expect(result.reason).toBe("phone");
    });

    it("a phone seen for a moment only (a hand passing by, a model mistake) is not a warning", () => {
      // one sighting, then nothing
      const once = checks([true, false, false, false, false, false, false]);
      expect(watchPhone(once, 4000).reason).toBeNull();

      // two sightings in a row is still too short (0.6 s)
      const twice = checks([true, true, false, false, false, false, false]);
      expect(watchPhone(twice, 4000).reason).toBeNull();
    });

    it("one check that misses the phone does not cancel the warning", () => {
      const turned = checks([true, true, false, true, true, true, true, true]);

      expect(watchPhone(turned, 3000)).toEqual({
        state: "distracted",
        reason: "phone",
      });
    });

    it("two misses in a row start the count again", () => {
      // sightings, 2 misses, then sightings that have not lasted long enough yet
      const restart = checks([true, true, true, false, false, true, true]);

      expect(watchPhone(restart, 3600).reason).toBeNull();
    });

    it("also works on a slow computer where the checks are far apart", () => {
      const memory = newMemory();
      for (let t = 0; t < 2000; t += 200) {
        decideState(readFace(OPEN, head(0)), memory, t, false);
      }

      // one check every 2.5 seconds, each one finds the phone
      let result = decideState(readFace(OPEN, head(0)), memory, 2000, false);
      const times = [2500, 5000, 7500];
      for (const t of times) {
        result = decideState(
          readFace(OPEN, head(0)),
          memory,
          t,
          false,
          "normal",
          undefined,
          true,
        );
      }

      expect(result.reason).toBe("phone");
    });

    it("the warning goes away when the phone is put down", () => {
      const down = checks([
        true,
        true,
        true,
        true,
        true,
        false,
        false,
        false,
        false,
        false,
      ]);

      // still held at 3.6 s
      expect(watchPhone(down, 3600).reason).toBe("phone");
      expect(watchPhone(down, 6000)).toEqual({
        state: "focused",
        reason: null,
      });
    });

    it("high sensitivity warns sooner", () => {
      const memory = newMemory();
      decideState(
        readFace(OPEN, head(0)),
        memory,
        0,
        false,
        "high",
        undefined,
        true,
      );

      const result = decideState(
        readFace(OPEN, head(0)),
        memory,
        800,
        false,
        "high",
        undefined,
        true,
      );

      expect(result.reason).toBe("phone");
    });
  });

  it("no face for a few seconds is away", () => {
    const memory = newMemory();
    decideState(null, memory, 0, false);

    expect(decideState(null, memory, 1000, false).state).toBe("focused");
    expect(decideState(null, memory, 3000, false)).toEqual({
      state: "away",
      reason: "no-face",
    });
  });

  it("high sensitivity warns sooner", () => {
    const closed = { eyeBlinkLeft: 0.9, eyeBlinkRight: 0.9 };
    const memory = newMemory();
    decideState(readFace(closed, head(0)), memory, 0, false, "high");

    const result = decideState(
      readFace(closed, head(0)),
      memory,
      1000,
      false,
      "high",
    );

    expect(result.reason).toBe("eyes-closed");
  });
});
