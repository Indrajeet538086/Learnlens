"use client";

import { GraduationCap } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import Captcha from "@/components/Captcha";
import { useAccount } from "@/lib/account";
import { api, ApiError } from "@/lib/api";
import { IDLE_DAYS, markActive } from "@/lib/idle";
import { announce } from "@/lib/session";

// log in and sign up form, they differ by the name field
export default function AuthForm(props) {
  const mode = props.mode;
  // where to go after login, only paths on our own site
  const params = useSearchParams();
  let nextParam = params.get("next");
  if (!nextParam) nextParam = "/";

  // "add another account": the user is already logged in and wants a second account here
  const adding = params.get("add") === "1";

  // sent here after being logged out for being idle
  const idle = params.get("idle") === "1";
  let next = "/";
  if (nextParam.startsWith("/") && !nextParam.startsWith("//")) {
    next = nextParam;
  }

  // already logged in: leave this page (unless an account is being added)
  const { user, ready } = useAccount();
  useEffect(() => {
    if (ready && user && !adding) window.location.replace(next);
  }, [ready, user, next, adding]);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // a new key gives a fresh captcha box (an answer works once)
  const [captchaToken, setCaptchaToken] = useState(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  function freshCaptcha() {
    setCaptchaToken(null);
    setCaptchaKey((key) => key + 1);
  }

  // after sign up the user types the 6-digit code we emailed
  const [step, setStep] = useState("form");
  const [code, setCode] = useState("");
  const [info, setInfo] = useState("");
  const [wait, setWait] = useState(0); // seconds until a new code can be asked for

  // count the wait down once a second
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => {
      setWait(wait - 1);
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [wait]);

  // on a local setup emails are caught by mailpit, so tell the user
  const [emailsCaught, setEmailsCaught] = useState(false);
  useEffect(() => {
    if (step !== "code") return;
    api("/auth/mail-mode")
      .then(function (answer) {
        setEmailsCaught(answer.caught);
      })
      .catch(function () {});
  }, [step]);

  function showCodeStep(message) {
    setStep("code");
    setCode("");
    setError("");
    setInfo(message);
    setWait(60);
    freshCaptcha();
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      if (mode === "register") {
        await api("/auth/register", "POST", {
          name: name,
          email: email,
          password: password,
          captcha: captchaToken,
        });
        showCodeStep("");
      } else {
        await api("/auth/login", "POST", {
          email: email,
          password: password,
          captcha: captchaToken,
        });
        markActive();
        announce("session");
        // full page load, so every part of the app sees the new login
        window.location.href = next;
        return;
      }
    } catch (err) {
      // 403 on login = email not confirmed yet, a new code was sent
      if (mode === "login" && err instanceof ApiError && err.status === 403) {
        showCodeStep(err.message);
      } else {
        setError(err.message);
        freshCaptcha();
      }
    }
    setLoading(false);
  }

  async function handleVerify(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await api("/auth/verify-email", "POST", {
        email: email,
        code: code,
      });
      markActive();
      announce("session");
      // a verified account is new, so it goes to onboarding first
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full page load on purpose: every part of the app starts fresh
      window.location.href = `/onboarding?next=${encodeURIComponent(next)}`;
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  async function handleResend() {
    setError("");
    setInfo("");
    try {
      await api("/auth/resend-code", "POST", {
        email: email,
      });
      setInfo(
        "If the last code is more than a minute old, a new one is on its way.",
      );
      setWait(60);
    } catch (err) {
      setError(err.message);
    }
  }

  let buttonText = "Create account";
  if (loading) {
    buttonText = "Please wait...";
  } else if (mode === "login") {
    buttonText = "Log in";
  }

  const inputClass =
    "w-full rounded-lg border border-slate-300 px-3.5 py-2.5 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100";

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-center gap-2 text-lg font-semibold">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <GraduationCap size={20} />
          </span>
          LearnLens
        </div>

        {step === "code" ? (
          <form onSubmit={handleVerify} className="space-y-5">
            <div>
              <h2 className="text-2xl font-bold">Check your email</h2>
              <p className="mt-1 text-sm text-slate-500">
                We sent a 6-digit code to{" "}
                <span className="font-medium text-slate-700">{email}</span>. It
                works for 15 minutes.
              </p>
            </div>

            {error && (
              <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
                {error}
              </p>
            )}
            {info && !error && (
              <p className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-700">
                {info}
              </p>
            )}

            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Verification code</span>
              <input
                className={`${inputClass} text-center text-2xl tracking-[0.5em]`}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                autoFocus
                required
              />
            </label>

            <button
              disabled={loading || code.length !== 6}
              className="w-full rounded-lg bg-indigo-600 py-2.5 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {loading ? "Please wait..." : "Verify and continue"}
            </button>

            <div className="flex items-center justify-between text-sm">
              <button
                type="button"
                onClick={handleResend}
                disabled={wait > 0}
                className="font-medium text-indigo-600 hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                Send the code again{wait > 0 ? ` (${wait}s)` : ""}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep("form");
                  setCode("");
                  setError("");
                  setInfo("");
                }}
                className="text-slate-600 hover:underline"
              >
                Use a different email
              </button>
            </div>

            {emailsCaught && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                <p className="font-medium">
                  This copy of LearnLens runs on your own computer
                </p>
                <p className="mt-1">
                  Emails are not delivered to real inboxes here. They are caught
                  by a small mail catcher: open it to read your code.
                </p>
                <a
                  href="http://localhost:8025"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-block rounded-md bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700"
                >
                  Open the mail catcher
                </a>
              </div>
            )}
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <h2 className="text-2xl font-bold">
                {mode === "login" ? "Welcome back" : "Create your account"}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {mode === "login"
                  ? "Log in to continue learning."
                  : "It takes less than a minute."}
              </p>
            </div>

            {idle && (
              <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                You were logged out because you did not use LearnLens for{" "}
                {IDLE_DAYS} days. Please log in again.
              </p>
            )}

            {adding && user && (
              <p className="rounded-lg bg-indigo-50 p-3 text-sm text-indigo-700">
                You are logged in as {user.email}. This account is added to the
                same device, and you can switch between them.
              </p>
            )}

            {error && (
              <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
                {error}
              </p>
            )}

            {mode === "register" && (
              <label className="block space-y-1.5">
                <span className="text-sm font-medium">Name</span>
                <input
                  className={inputClass}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                />
              </label>
            )}
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Email</span>
              <input
                className={inputClass}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Password</span>
              <input
                className={inputClass}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={mode === "register" ? 8 : undefined}
                placeholder={mode === "register" ? "At least 8 characters" : ""}
              />
            </label>

            <Captcha key={captchaKey} onChange={setCaptchaToken} />

            <button
              disabled={loading || !captchaToken}
              className="w-full rounded-lg bg-indigo-600 py-2.5 font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {buttonText}
            </button>

            <p className="text-center text-sm text-slate-600">
              {mode === "login"
                ? "New to LearnLens? "
                : "Already have an account? "}
              <Link
                href={`${mode === "login" ? "/register" : "/login"}?next=${encodeURIComponent(next)}${adding ? "&add=1" : ""}`}
                className="font-medium text-indigo-600 hover:underline"
              >
                {mode === "login" ? "Create an account" : "Log in"}
              </Link>
            </p>
          </form>
        )}
      </div>
    </main>
  );
}
