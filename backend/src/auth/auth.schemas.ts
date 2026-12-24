import { z } from "zod";

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z
    .email()
    .max(255)
    .transform((email) => email.toLowerCase()),
  password: z.string().min(8).max(128),
  captcha: z.string().max(4000).default(""),
});

export const loginSchema = z.object({
  email: z
    .email()
    .max(255)
    .transform((email) => email.toLowerCase()),
  password: z.string().min(1).max(128),
  captcha: z.string().max(4000).default(""),
});

export type RegisterBody = z.infer<typeof registerSchema>;
export type LoginBody = z.infer<typeof loginSchema>;

// the 6 digits from the email
export const verifyEmailSchema = z.strictObject({
  email: z
    .email()
    .max(255)
    .transform((email) => email.toLowerCase()),
  code: z.string().regex(/^\d{6}$/, "The code has 6 digits"),
});

export const resendCodeSchema = z.strictObject({
  email: z
    .email()
    .max(255)
    .transform((email) => email.toLowerCase()),
});

export type VerifyEmailBody = z.infer<typeof verifyEmailSchema>;
export type ResendCodeBody = z.infer<typeof resendCodeSchema>;

// the id of the account to change to
export const switchSchema = z.strictObject({
  id: z.string().min(1).max(100),
});

export type SwitchBody = z.infer<typeof switchSchema>;
