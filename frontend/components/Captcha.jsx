"use client";

import { useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";

// the security check on the log in and sign up pages (Cloudflare Turnstile)
// the Cloudflare script is loaded only once
let scriptReady = null;

function loadTurnstile() {
  if (!scriptReady) {
    scriptReady = new Promise((resolve, reject) => {
      window.onTurnstileLoaded = function () {
        resolve(window.turnstile);
      };
      const script = document.createElement("script");
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onTurnstileLoaded&render=explicit";
      script.async = true;
      script.onerror = function () {
        scriptReady = null; // try again next time
        reject(new Error("could not load the check"));
      };
      document.body.appendChild(script);
    });
  }
  return scriptReady;
}

// onChange gets the token when the check is done, and null when it expires or fails
// a token works once, so use a new key to get a fresh check
export default function Captcha(props) {
  const onChange = props.onChange;
  const boxRef = useRef(null);
  const [siteKey, setSiteKey] = useState(null);
  const [failed, setFailed] = useState(false);

  // the site key comes from our server
  useEffect(() => {
    api("/auth/captcha")
      .then(function (answer) {
        setSiteKey(answer.siteKey);
      })
      .catch(function () {
        setFailed(true);
      });
  }, []);

  useEffect(() => {
    const box = boxRef.current;
    if (!siteKey || !box) return;
    let stopped = false;
    let widgetId = null;
    let turnstile = null;

    loadTurnstile()
      .then(function (loaded) {
        if (stopped) return;
        turnstile = loaded;

        let theme = "light";
        if (document.documentElement.classList.contains("dark")) {
          theme = "dark";
        }
        widgetId = turnstile.render(box, {
          sitekey: siteKey,
          theme: theme,
          callback: function (token) {
            onChange(token);
          },
          "expired-callback": function () {
            onChange(null);
          },
          "error-callback": function () {
            onChange(null);
          },
        });
      })
      .catch(function () {
        setFailed(true);
      });

    return () => {
      stopped = true;
      if (turnstile && widgetId !== null) turnstile.remove(widgetId);
      box.innerHTML = "";
    };
    // onChange never changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey]);

  if (failed) {
    return (
      <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
        The security check could not load. Check your internet connection and
        reload the page.
      </p>
    );
  }
  return <div ref={boxRef} className="min-h-[65px]" />;
}
