"use client";

import { GraduationCap } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import AcademicForm from "@/components/AcademicForm";
import AppShell from "@/components/AppShell";
import { useAccount } from "@/lib/account";

export default function OnboardingPage() {
  return (
    <AppShell requireLogin>
      <Suspense>
        <Onboarding />
      </Suspense>
    </AppShell>
  );
}

function Onboarding() {
  const router = useRouter();
  const { profile } = useAccount();
  const searchParams = useSearchParams();

  // where to go afterwards, only paths on our own site
  let next = searchParams.get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//")) next = "/";

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-8 flex items-start gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700">
          <GraduationCap size={22} />
        </span>
        <div>
          <h1 className="text-2xl font-semibold">
            {profile ? "Your studies" : "Tell us about your studies"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            We use this to recommend lectures that fit your level, subjects and
            goal. You can change it any time in Settings.
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-surface p-5 sm:p-7">
        <AcademicForm
          onSaved={() => router.replace(next)}
          submitLabel={profile ? "Save" : "Save and continue"}
        />
      </div>

      {!profile && (
        <button
          onClick={() => router.replace(next)}
          className="mt-4 text-sm text-slate-500 underline-offset-4 hover:underline"
        >
          Skip for now
        </button>
      )}
    </div>
  );
}
