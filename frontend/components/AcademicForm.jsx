"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";

import { SUBJECTS } from "@/components/AppShell";
import { useAccount } from "@/lib/account";

const LEVELS = [
  { value: "school", label: "School", hint: "Class 6 to 10" },
  { value: "high-school", label: "High school", hint: "Class 11 and 12" },
  { value: "undergraduate", label: "Undergraduate", hint: "Bachelor's degree" },
  { value: "postgraduate", label: "Postgraduate", hint: "Master's or PhD" },
  {
    value: "competitive-exam",
    label: "Exam preparation",
    hint: "JEE, NEET, GATE, UPSC...",
  },
  { value: "self-learner", label: "Self-learner", hint: "Learning on my own" },
];

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi" },
  { value: "bn", label: "Bengali" },
  { value: "ta", label: "Tamil" },
  { value: "te", label: "Telugu" },
  { value: "mr", label: "Marathi" },
  { value: "ur", label: "Urdu" },
  { value: "es", label: "Spanish" },
  { value: "fr", label: "French" },
  { value: "de", label: "German" },
  { value: "pt", label: "Portuguese" },
  { value: "ar", label: "Arabic" },
];

const MAX_SUBJECTS = 8;

// the "about your studies" form, used on the onboarding page
export default function AcademicForm(props) {
  let submitLabel = props.submitLabel;
  if (submitLabel === undefined) submitLabel = "Save";
  const { profile, saveProfile } = useAccount();

  // start from the saved profile if there is one
  let startLevel = null;
  let startField = "";
  let startSubjects = [];
  let startGoal = "";
  let startWeakTopics = "";
  let startLanguage = "en";
  if (profile) {
    if (profile.level) startLevel = profile.level;
    if (profile.field) startField = profile.field;
    if (profile.subjects) startSubjects = profile.subjects;
    if (profile.goal) startGoal = profile.goal;
    if (profile.weakTopics) startWeakTopics = profile.weakTopics.join(", ");
    if (profile.language) startLanguage = profile.language;
  }

  const [level, setLevel] = useState(startLevel);
  const [field, setField] = useState(startField);
  const [subjects, setSubjects] = useState(startSubjects);
  const [newSubject, setNewSubject] = useState("");
  const [goal, setGoal] = useState(startGoal);
  const [weakTopics, setWeakTopics] = useState(startWeakTopics);
  const [language, setLanguage] = useState(startLanguage);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function toggleSubject(subject) {
    if (subjects.includes(subject)) {
      setSubjects(subjects.filter((s) => s !== subject));
    } else if (subjects.length < MAX_SUBJECTS) {
      setSubjects(subjects.concat([subject]));
    }
  }

  function addSubject() {
    const subject = newSubject.trim().slice(0, 60);
    if (
      subject !== "" &&
      !subjects.includes(subject) &&
      subjects.length < MAX_SUBJECTS
    ) {
      setSubjects(subjects.concat([subject]));
    }
    setNewSubject("");
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!level) {
      setError("Please choose what you are studying.");
      return;
    }
    if (subjects.length === 0) {
      setError("Please pick at least one subject.");
      return;
    }

    // "Recursion, Integration" -> ["Recursion", "Integration"]
    const topics = [];
    const parts = weakTopics.split(",");
    for (let i = 0; i < parts.length; i++) {
      const topic = parts[i].trim().slice(0, 60);
      if (topic !== "" && topics.length < 5) {
        topics.push(topic);
      }
    }

    setSaving(true);
    setError("");
    try {
      await saveProfile({
        level: level,
        field: field.trim(),
        subjects: subjects,
        goal: goal.trim(),
        weakTopics: topics,
        language: language,
      });
      props.onSaved();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  const inputClass =
    "w-full rounded-lg border border-slate-300 bg-surface px-3.5 py-2.5 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100";
  // subjects the learner typed themselves are shown as chips too
  const allSubjects = SUBJECTS.slice();
  for (let i = 0; i < subjects.length; i++) {
    if (!SUBJECTS.includes(subjects[i])) allSubjects.push(subjects[i]);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-7">
      {error && (
        <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      <fieldset>
        <legend className="mb-3 font-medium">What are you studying?</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {LEVELS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={level === option.value}
              onClick={() => setLevel(option.value)}
              className={`rounded-xl border p-3 text-left transition-colors ${
                level === option.value
                  ? "border-indigo-500 bg-indigo-50 ring-2 ring-indigo-200"
                  : "border-slate-200 bg-surface hover:bg-slate-100"
              }`}
            >
              <p className="text-sm font-semibold">{option.label}</p>
              <p className="text-xs text-slate-500">{option.hint}</p>
            </button>
          ))}
        </div>
      </fieldset>

      <div>
        <label htmlFor="field" className="mb-1.5 block font-medium">
          Your field or stream
        </label>
        <input
          id="field"
          value={field}
          onChange={(e) => setField(e.target.value)}
          required
          minLength={2}
          maxLength={100}
          placeholder="e.g. Computer Science, Science stream, Commerce"
          className={inputClass}
        />
      </div>

      <fieldset>
        <legend className="mb-1 font-medium">Subjects you want to learn</legend>
        <p className="mb-3 text-xs text-slate-500">
          Pick up to {MAX_SUBJECTS}. Your home page will show lectures for them.
        </p>
        <div className="flex flex-wrap gap-2">
          {allSubjects.map((subject) => {
            const picked = subjects.includes(subject);
            return (
              <button
                key={subject}
                type="button"
                aria-pressed={picked}
                onClick={() => toggleSubject(subject)}
                className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
                  picked
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-200/70 text-slate-800 hover:bg-slate-300/70"
                }`}
              >
                {subject}
                {picked && <X size={14} />}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex gap-2">
          <input
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault(); // don't submit the form
                addSubject();
              }
            }}
            maxLength={60}
            placeholder="Add another subject, e.g. Organic Chemistry"
            aria-label="Add another subject"
            className={inputClass}
          />
          <button
            type="button"
            onClick={addSubject}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 px-3 text-sm font-medium hover:bg-slate-100"
          >
            <Plus size={16} /> Add
          </button>
        </div>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="goal" className="mb-1.5 block font-medium">
            Your goal{" "}
            <span className="text-sm font-normal text-slate-500">
              (optional)
            </span>
          </label>
          <input
            id="goal"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            maxLength={100}
            placeholder="e.g. JEE Main 2027, GATE CS, semester exams"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="weak" className="mb-1.5 block font-medium">
            Topics you find hard{" "}
            <span className="text-sm font-normal text-slate-500">
              (optional)
            </span>
          </label>
          <input
            id="weak"
            value={weakTopics}
            onChange={(e) => setWeakTopics(e.target.value)}
            placeholder="e.g. Recursion, Integration"
            className={inputClass}
          />
        </div>
      </div>

      <div className="sm:w-1/2">
        <label htmlFor="language" className="mb-1.5 block font-medium">
          Lecture language
        </label>
        <select
          id="language"
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          className={inputClass}
        >
          {LANGUAGES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 sm:w-auto sm:px-8"
      >
        {saving ? "Saving..." : submitLabel}
      </button>
    </form>
  );
}
