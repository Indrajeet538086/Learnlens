import { z } from "zod";

export const videoIdSchema = z.uuid();

export const youtubeSchema = z.object({
  url: z.string().trim().min(5).max(300),
});

export const notesSchema = z.object({ notes: z.string().max(50_000) });

export const progressSchema = z.object({ position: z.number().min(0) });

export const partNumberSchema = z.coerce.number().int().min(1).max(4);
