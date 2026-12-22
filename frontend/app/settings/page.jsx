"use client";

import {
  Camera,
  GraduationCap,
  History,
  Info,
  Monitor,
  Moon,
  PlayCircle,
  Sun,
  TriangleAlert,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import AppShell from "@/components/AppShell";
import { useAccount } from "@/lib/account";

export default function SettingsPage() {
  return (
    <AppShell requireLogin>
      <SettingsForm />
    </AppShell>
  );
}

function SettingsForm() {
  const { settings, updateSettings, profile, resetProfile } = useAccount();
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetError, setResetError] = useState("");

  function change(changes) {
    updateSettings(changes).catch(() => {});
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold">Settings</h1>
        <p className="mt-1 text-sm text-slate-500">
          Changes are saved right away.
        </p>
      </div>

      <Section icon={<GraduationCap size={18} />} title="Your studies">
        <Row
          label="Academic profile"
          hint={
            profile
              ? `${profile.field} · ${profile.subjects.join(", ")}${profile.goal ? ` · Goal: ${profile.goal}` : ""}`
              : "Not filled in yet. Your recommendations use it."
          }
        >
          <div className="flex items-center gap-2">
            <Link
              href="/onboarding?next=/settings"
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100"
            >
              {profile ? "Edit" : "Fill in"}
            </Link>
            {profile && !confirmReset && (
              <button
                onClick={() => setConfirmReset(true)}
                className="rounded-lg border border-rose-300 px-3 py-1.5 text-sm font-medium text-rose-600 hover:bg-rose-50"
              >
                Reset
              </button>
            )}
          </div>
        </Row>
        {profile && confirmReset && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-rose-50 px-5 py-3 text-sm">
            <p className="text-rose-800">
              {resetError ||
                "Clear your level, subjects and goal? Recommendations go back to the general feed."}
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  setConfirmReset(false);
                  setResetError("");
                }}
                className="rounded-lg border border-slate-300 bg-surface px-3 py-1.5 font-medium hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                onClick={() =>
                  resetProfile()
                    .then(() => setConfirmReset(false))
                    .catch((e) => setResetError(e.message))
                }
                className="rounded-lg bg-rose-600 px-3 py-1.5 font-medium text-white hover:bg-rose-700"
              >
                Yes, reset
              </button>
            </div>
          </div>
        )}
      </Section>

      <Section icon={<Sun size={18} />} title="Appearance">
        <Row
          label="Theme"
          hint="Same as device follows your computer's light or dark setting."
        >
          <Choice
            value={settings.theme}
            onChange={(theme) => change({ theme })}
            options={[
              { value: "light", label: "Light", icon: <Sun size={14} /> },
              { value: "dark", label: "Dark", icon: <Moon size={14} /> },
              {
                value: "system",
                label: "Same as device",
                icon: <Monitor size={14} />,
              },
            ]}
          />
        </Row>
      </Section>

      <Section icon={<PlayCircle size={18} />} title="Playback">
        <Row
          label="Captions"
          hint="Show YouTube captions when a lecture starts."
        >
          <Toggle
            label="Captions"
            checked={settings.captions}
            onChange={(captions) => change({ captions })}
          />
        </Row>
        <Row label="Playback speed" hint="The speed every lecture starts at.">
          <select
            value={settings.playbackSpeed}
            onChange={(e) =>
              change({
                playbackSpeed: Number(e.target.value),
              })
            }
            className="rounded-lg border border-slate-300 bg-surface px-3 py-1.5 text-sm"
          >
            {[0.75, 1, 1.25, 1.5, 1.75, 2].map((speed) => (
              <option key={speed} value={speed}>
                {speed === 1 ? "Normal" : `${speed}x`}
              </option>
            ))}
          </select>
        </Row>
      </Section>

      <Section icon={<Camera size={18} />} title="Focus monitor">
        <Row
          label="Start the camera automatically"
          hint="Turn the focus monitor on whenever a lecture plays."
        >
          <Toggle
            label="Start the camera automatically"
            checked={settings.cameraAutoStart}
            onChange={(cameraAutoStart) => change({ cameraAutoStart })}
          />
        </Row>
        <Row
          label="Warning sound"
          hint="A short beep when you close your eyes, yawn or look away."
        >
          <Toggle
            label="Warning sound"
            checked={settings.alertSound}
            onChange={(alertSound) => change({ alertSound })}
          />
        </Row>
        <Row
          label="Pause on warnings"
          hint="Pause the lecture as soon as a red warning appears (eyes closed, yawning, looking away, leaving, stretching...)."
        >
          <Toggle
            label="Pause on warnings"
            checked={settings.pauseWhenDistracted}
            onChange={(pauseWhenDistracted) => change({ pauseWhenDistracted })}
          />
        </Row>
        <Row
          label="Sensitivity"
          hint="High warns sooner (about 1 second of closed eyes), low waits longer."
        >
          <Choice
            value={settings.alertSensitivity}
            onChange={(alertSensitivity) => change({ alertSensitivity })}
            options={[
              { value: "low", label: "Low" },
              { value: "normal", label: "Normal" },
              { value: "high", label: "High" },
            ]}
          />
        </Row>
      </Section>

      <Section icon={<History size={18} />} title="History">
        <Row
          label="Pause watch history"
          hint="Lectures you watch are not saved and don't change your recommendations."
        >
          <Toggle
            label="Pause watch history"
            checked={settings.pauseHistory}
            onChange={(pauseHistory) => change({ pauseHistory })}
          />
        </Row>
        <Row label="Watch history" hint="See or clear what you watched.">
          <Link
            href="/history"
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-100"
          >
            Manage
          </Link>
        </Row>
      </Section>

      <About />

      <DeleteAccount />
    </div>
  );
}

const VERSION = "2.5";

function About() {
  return (
    <Section icon={<Info size={18} />} title="About">
      <div className="space-y-4 px-5 py-4 text-sm">
        <p>
          <span className="font-medium">LearnLens</span> turns any lecture video
          into an interactive lesson. Pick a lecture from YouTube or upload your
          own, and start watching right away.
        </p>
        <ul className="list-disc space-y-1.5 pl-5 text-slate-700">
          <li>Live transcript and slides while the lecture plays</li>
          <li>A short quiz after every quarter of the video</li>
          <li>A focus monitor that notices when you drift off</li>
          <li>A report on which topics you really understood</li>
        </ul>
        <p className="text-xs text-slate-500">
          <span className="font-medium">Your camera:</span> the focus monitor
          runs inside your browser. The camera picture never leaves your device;
          only short summaries like &quot;4 seconds sleepy at 5:12&quot; are
          saved to build your report.
        </p>
        <p className="text-xs text-slate-500">Version {VERSION}</p>
      </div>
    </Section>
  );
}

// asks for the password again before deleting
function DeleteAccount() {
  const { user, deleteAccount } = useAccount();
  let email = "your account";
  if (user && user.email) email = user.email;
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function confirmDelete() {
    setBusy(true);
    setError("");
    try {
      await deleteAccount(password);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-rose-200 bg-surface">
      <h2 className="flex items-center gap-2 border-b border-rose-100 px-5 py-3 font-semibold text-rose-700">
        <TriangleAlert size={18} />
        Delete account
      </h2>
      <div className="px-5 py-4">
        <p className="text-sm font-medium">Delete {email} for good</p>
        <p className="mt-1 text-xs text-slate-500">
          This removes your profile, library, notes, quiz results, reports,
          focus data, watch history and the videos you uploaded. It can&apos;t
          be undone.
        </p>

        {!open ? (
          <button
            onClick={() => setOpen(true)}
            className="mt-4 rounded-lg border border-rose-300 px-4 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50"
          >
            Delete my account
          </button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              confirmDelete();
            }}
            className="mt-4 max-w-sm space-y-3"
          >
            <label className="block text-sm font-medium">
              Type your password to confirm
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                autoFocus
                className="mt-1 w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm"
              />
            </label>
            {error && <p className="text-sm text-rose-600">{error}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setPassword("");
                  setError("");
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!password || busy}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busy ? "Deleting..." : "Delete everything"}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

function Section({ icon, title, children }) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-surface">
      <h2 className="flex items-center gap-2 border-b border-slate-100 px-5 py-3 font-semibold">
        <span className="text-indigo-600">{icon}</span>
        {title}
      </h2>
      <div className="divide-y divide-slate-100">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-slate-500">{hint}</p>
      </div>
      {children}
    </div>
  );
}

// an on/off switch
function Toggle({ label, checked, onChange }) {
  return (
    <button
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-indigo-600" : "bg-slate-300"}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : ""}`}
      />
    </button>
  );
}

// a row of buttons where one is selected
function Choice({ value, onChange, options }) {
  return (
    <div className="flex rounded-lg bg-slate-100 p-1 text-sm">
      {options.map((option) => (
        <button
          key={option.value}
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium ${value === option.value ? "bg-surface text-indigo-700 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  );
}
