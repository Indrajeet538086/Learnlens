import { z } from "zod";

// settings come from environment variables; start-up fails if one is missing or wrong
const schema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().default(8000),

  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default("redis://localhost:6379"),

  JWT_SECRET: z
    .string()
    .min(32, "JWT_SECRET must be at least 32 characters long"),
  FRONTEND_ORIGIN: z.string().default("http://localhost:3000"),

  S3_ENDPOINT: z.string().default("http://localhost:8333"),
  S3_PUBLIC_ENDPOINT: z.string().default("http://localhost:8333"),
  S3_ACCESS_KEY: z.string().default(""),
  S3_SECRET_KEY: z.string().default(""),
  S3_BUCKET: z.string().default("edtech-videos"),
  S3_REGION: z.string().default("us-east-1"),

  MAX_UPLOAD_MB: z.coerce.number().default(1024),

  // limits per user
  // The free Groq account has a daily limit, so every kind of AI use is capped.
  // One lecture is 4 parts. Keep AI_PARTS_PER_DAY_ALL_USERS below your Groq limit.
  AI_PARTS_PER_USER_PER_DAY: z.coerce.number().default(12), // 3 lectures
  AI_PARTS_PER_IP_PER_DAY: z.coerce.number().default(24), // all accounts of one network together
  AI_PARTS_PER_DAY_ALL_USERS: z.coerce.number().default(120), // 30 lectures a day for everybody
  AI_PAUSE_MINUTES: z.coerce.number().default(5), // wait after Groq says "too many requests"
  UPLOADS_PER_USER_PER_DAY: z.coerce.number().default(2),
  UPLOADS_PER_DAY_ALL_USERS: z.coerce.number().default(15), // uploads use the speech model too
  LOGIN_FAILS_BEFORE_LOCK: z.coerce.number().default(10), // per email, for 15 minutes

  GROQ_API_KEY: z.string().default(""),
  GROQ_MODEL: z.string().default("openai/gpt-oss-120b"),
  // smaller model for short jobs
  GROQ_LIGHT_MODEL: z.string().default("openai/gpt-oss-20b"),
  GROQ_VISION_MODEL: z.string().default("qwen/qwen3.8-27b"),
  GROQ_WHISPER_MODEL: z.string().default("whisper-large-v3-turbo"),

  YOUTUBE_API_KEY: z.string().default(""),

  // mail for the sign up code (mailpit locally, real SMTP in production)
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().default(1025),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  MAIL_FROM: z.string().default("LearnLens <no-reply@learnlens.local>"),
  // where a "Reply" goes. The default address does not exist, so nobody can reply
  // (the ".invalid" ending can never be a real domain). Use your own no-reply address if you have one.
  MAIL_REPLY_TO: z
    .string()
    .default("LearnLens (do not reply) <noreply@learnlens.invalid>"),

  REGISTRATIONS_PER_IP_PER_DAY: z.coerce.number().default(20),
  // "true" or "false", empty means on in production only
  CHECK_EMAIL_DOMAIN: z.string().default(""),

  // Cloudflare Turnstile (the security check at sign up and log in), empty means Cloudflare's test keys
  TURNSTILE_SITE_KEY: z.string().default(""),
  TURNSTILE_SECRET_KEY: z.string().default(""),
});

// Cloudflare's public test keys, everyone passes
export const TEST_CAPTCHA_SITE_KEY = "1x00000000000000000000AA";
export const TEST_CAPTCHA_SECRET_KEY = "1x0000000000000000000000000000000AA";

export const config = schema.parse(process.env);
if (!config.TURNSTILE_SITE_KEY) {
  config.TURNSTILE_SITE_KEY = TEST_CAPTCHA_SITE_KEY;
}
if (!config.TURNSTILE_SECRET_KEY) {
  config.TURNSTILE_SECRET_KEY = TEST_CAPTCHA_SECRET_KEY;
}
export const isProduction = config.NODE_ENV === "production";

function isLocalMail(host) {
  return host === "localhost" || host === "mailpit";
}

// the local mail catcher is not allowed in production
if (
  isProduction &&
  (isLocalMail(config.SMTP_HOST) || config.SMTP_HOST === "")
) {
  throw new Error(
    "SMTP_HOST must be a real mail server in production, or nobody can sign up (see docs/DEPLOYMENT.md)",
  );
}

// neither are the test captcha keys
const usesTestKeys =
  config.TURNSTILE_SITE_KEY === TEST_CAPTCHA_SITE_KEY ||
  config.TURNSTILE_SECRET_KEY === TEST_CAPTCHA_SECRET_KEY;
if (isProduction && usesTestKeys) {
  throw new Error(
    "TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be your own keys in production (free: https://dash.cloudflare.com, Turnstile), or everyone passes the security check",
  );
}

function needDomainCheck() {
  if (config.CHECK_EMAIL_DOMAIN) {
    return config.CHECK_EMAIL_DOMAIN === "true";
  }
  return isProduction;
}

// true locally: emails go to mailpit
export const emailsAreCaught = isLocalMail(config.SMTP_HOST);
export const checkEmailDomain = needDomainCheck();
