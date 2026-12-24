import { z } from "zod";

export const videoIdSchema = z.uuid();

export const youtubeSchema = z.object({
  url: z.string().trim().min(5).max(300),
});

export type YoutubeBody = z.infer<typeof youtubeSchema>;

export const notesSchema = z.object({ notes: z.string().max(50_000) });
export type NotesBody = z.infer<typeof notesSchema>;

export const progressSchema = z.object({ position: z.number().min(0) });
export type ProgressBody = z.infer<typeof progressSchema>;

export const partNumberSchema = z.coerce.number().int().min(1).max(4);
