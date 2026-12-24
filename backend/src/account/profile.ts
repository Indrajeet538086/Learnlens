import { z } from "zod";

// what the learner tells us about their studies

export const LEVELS = [
  "school",
  "high-school",
  "undergraduate",
  "postgraduate",
  "competitive-exam",
  "self-learner",
] as const;

// languages youtube can rank results by
export const LANGUAGES = [
  "en",
  "hi",
  "es",
  "fr",
  "de",
  "pt",
  "ar",
  "bn",
  "ta",
  "te",
  "mr",
  "ur",
] as const;

const shortText = z.string().trim().min(1).max(60);

export const profileSchema = z.strictObject({
  level: z.enum(LEVELS),
  field: z.string().trim().min(2).max(100),
  subjects: z.array(shortText).min(1).max(8),
  goal: z.string().trim().max(100).default(""),
  weakTopics: z.array(shortText).max(5).default([]),
  language: z.enum(LANGUAGES).default("en"),
});

export type AcademicProfile = z.infer<typeof profileSchema>;

// words added to searches for each level
export const LEVEL_WORDS: Record<AcademicProfile["level"], string> = {
  school: "class 9 10",
  "high-school": "class 11 12",
  undergraduate: "university",
  postgraduate: "advanced",
  "competitive-exam": "exam preparation",
  "self-learner": "for beginners",
};

// the saved profile, or null if missing or broken
export function readProfile(saved: unknown) {
  if (!saved) return null;
  const parsed = profileSchema.safeParse(saved);
  if (parsed.success) return parsed.data;
  return null;
}
