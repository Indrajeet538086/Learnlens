import { useEffect } from "react";

// a user who does nothing for this many days is logged out
export const IDLE_DAYS = 7;
export const IDLE_MINUTES = IDLE_DAYS * 24 * 60;

// the time of the last activity is kept in localStorage, so every open tab shares it
const KEY = "lastActive";

// how often the time is saved while the user moves the mouse (not on every move)
const SAVE_EVERY_MS = 10_000;

// how often the page checks for idle time
const CHECK_EVERY_MS = 30_000;

// true when the last activity is older than the limit
export function isIdle(lastActive, now, limitMinutes) {
  return now - lastActive > limitMinutes * 60_000;
}

// remember that the user is here now
export function markActive() {
  localStorage.setItem(KEY, String(Date.now()));
}

function readLastActive() {
  const value = Number(localStorage.getItem(KEY));
  if (!value) return 0;
  return value;
}

// calls onIdle once when a logged in user did nothing for IDLE_MINUTES (in all tabs together)
export function useIdleLogout(loggedIn, onIdle) {
  useEffect(() => {
    if (!loggedIn) return;

    // a user who was logged in before this feature has no time saved yet
    if (!readLastActive()) markActive();

    let finished = false;
    let lastSave = 0;

    function idle() {
      if (finished) return;
      finished = true;
      onIdle();
    }

    function check() {
      if (isIdle(readLastActive(), Date.now(), IDLE_MINUTES)) idle();
    }

    // any movement or typing counts. It checks first: a page that slept for hours
    // must log out, not count the first mouse move as activity.
    function onActivity() {
      const now = Date.now();
      if (isIdle(readLastActive(), now, IDLE_MINUTES)) {
        idle();
        return;
      }
      if (now - lastSave < SAVE_EVERY_MS) return;
      lastSave = now;
      markActive();
    }

    const events = [
      "mousemove",
      "mousedown",
      "keydown",
      "touchstart",
      "scroll",
      "wheel",
    ];
    for (const name of events) {
      window.addEventListener(name, onActivity, { passive: true });
    }
    document.addEventListener("visibilitychange", check);
    const timer = setInterval(check, CHECK_EVERY_MS);
    check(); // a browser that was closed for hours is checked at once

    return () => {
      for (const name of events) {
        window.removeEventListener(name, onActivity);
      }
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
    // onIdle never changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loggedIn]);
}
