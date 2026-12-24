import { z } from "zod";

// stored as JSON on the user, every field has a default
const settingsSchema = z.object({
  theme: z.enum(["light", "dark", "system"]).default("system"),
  captions: z.boolean().default(false),
  playbackSpeed: z
    .union([
      z.literal(0.75),
      z.literal(1),
      z.literal(1.25),
      z.literal(1.5),
      z.literal(1.75),
      z.literal(2),
    ])
    .default(1),
  cameraAutoStart: z.boolean().default(true),
  alertSound: z.boolean().default(true),
  alertSensitivity: z.enum(["low", "normal", "high"]).default("normal"),
  pauseWhenDistracted: z.boolean().default(true),
  pauseHistory: z.boolean().default(false),
});

// a PUT may change any of the settings
export const settingsUpdateSchema = z.strictObject({
  theme: z.enum(["light", "dark", "system"]).optional(),
  captions: z.boolean().optional(),
  playbackSpeed: z
    .union([
      z.literal(0.75),
      z.literal(1),
      z.literal(1.25),
      z.literal(1.5),
      z.literal(1.75),
      z.literal(2),
    ])
    .optional(),
  cameraAutoStart: z.boolean().optional(),
  alertSound: z.boolean().optional(),
  alertSensitivity: z.enum(["low", "normal", "high"]).optional(),
  pauseWhenDistracted: z.boolean().optional(),
  pauseHistory: z.boolean().optional(),
});

export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>;

// saved settings plus defaults for anything missing or broken
export function readSettings(saved: unknown) {
  let data = saved;
  if (data === null || data === undefined) data = {};
  const parsed = settingsSchema.safeParse(data);
  if (parsed.success) return parsed.data;
  return settingsSchema.parse({});
}
