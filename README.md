# LearnLens

**Learn from lecture videos actively, not passively.** LearnLens is a full-stack EdTech web app: pick a YouTube lecture or upload your own recording, and while you watch, the app writes the transcript, turns what the teacher explains and writes on the board into slides, stops you at every quarter for a short quiz, watches your focus through the webcam (privately, in your browser), and ends with a learning report that shows which topics you understood and which need practice.

```
Pick a lecture ─► it plays in ~3 seconds ─► transcript + slides appear as you watch
       ─► a 5-question quiz at 25 %, 50 %, 75 % and the end ─► learning report
       (and the whole time: a focus monitor that warns you when you drift off)
```

---

## Contents

- [What you can do](#what-you-can-do)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Security and privacy](#security-and-privacy)
- [Getting started](#getting-started)
- [Settings (.env)](#settings-env)
- [Development](#development)
- [Tests](#tests)
- [API](#api)
- [Project structure](#project-structure)
- [Limitations](#limitations)

---

## What you can do

### Find and watch lectures

- **A YouTube-style home page** with subject chips (Mathematics, Physics, Computer Science...), "Continue watching" and rows of recommended lectures. Visitors can browse and search without an account; login is asked only when they open a video, and they land straight back on it.
- **Search** academic lectures inside the app: no copying links from YouTube.
- **Upload your own lecture** (mp4, webm or mov, up to 1 GB, drag and drop) or paste any YouTube link.
- **Only academic content:** searches, the home page and "Up next" show only YouTube's _Education_ and _Science & Technology_ videos, links to other videos are refused, and the AI checks every uploaded part.

### Learn while you watch (one screen, no scrolling)

- **The video** on the left, **your camera** on the right, and under it four tabs:
  - **Slides:** made from what the teacher says and writes on the board (for uploads, board pictures are captured and read by an AI vision model); click a slide to jump to that moment;
  - **Transcript:** follows the video, click any line to jump;
  - **Notes:** saved automatically while you type;
  - **Up next:** related lectures.
- **A quiz at every quarter:** the video pauses at 25 %, 50 %, 75 % and the end for 5 multiple-choice questions on that part, with explanations. Jumping ahead doesn't skip it, and answers are graded on the server.

### Safe sign up

- **Security check (Cloudflare Turnstile):** the sign up and log in pages have a small check that normally finishes by itself, without a puzzle. The server asks Cloudflare if it passed, so a script that sends sign up or log in requests directly is refused (a script also can't use up the wrong-password tries of other people's accounts). On your own computer Cloudflare's public test keys are used (everyone passes and a red "for testing only" line shows); for real use add your own free keys with `bash scripts/setup-captcha.sh`.
- **Email check:** a new account works only after its owner types the **6-digit code emailed to them**, so a script can't create thousands of fake accounts. Temporary email services are refused, one inbox is one account (`asha+1@gmail.com` is `asha@gmail.com`), and there are limits per network address and per account. Accounts that never confirm are deleted after 24 hours.
- **On your own computer** the emails are caught by a small `mailpit` container: open **http://localhost:8025** to read the code.
- **Fast sign up:** the email is sent in the background with up to 3 tries (it waits 2 seconds, then 4 seconds) over a connection that stays open, so sign up answers at once. If all tries fail, the user can ask for a new code straight away. Replies are blocked: `MAIL_REPLY_TO` is a no-reply address that cannot receive mail, and the email says it is automatic.
- **Real emails:** `bash scripts/setup-mail.sh` connects a mail service (Gmail, Brevo, Resend, Amazon SES or another; the password is typed hidden) and sends a test email; `bash scripts/test-email.sh you@example.com` checks the settings later. The code page tells you when emails are only caught on your computer.

### Several accounts on one device

- The account menu lists the accounts logged in on this device (up to 5) with **Add another account**; choosing one switches to it. Logging out switches to the next saved account, and the last one logs out fully.
- After **7 days without using the site** (a playing video counts as use) you are logged out of every account on the device and see a note on the login page.

### Stay focused

- **Webcam focus monitor** (starts by itself when a lecture plays, can be turned off in Settings): it notices closed eyes, yawning, looking away, leaving the desk, stretching and a **phone in your hand**, shows a **red warning**, plays a beep and can **pause the video** until you're back.
- **The space bar plays and pauses the lecture** wherever the focus is on the watch page (not in the search bar or your notes).
- **A lecture opens in about a second:** the player shows at once while the transcript, slides and quizzes are prepared.
- **Taking notes counts as focused:** typing in the notes tab or looking down at a notebook is not a warning.
- The camera runs only while the video plays and no quiz is open.

### See how you did

- **Learning report** for each lecture: every topic marked _Strong_, _Good_, _Needs practice_ or _Weak_ from your quiz answers, your quiz scores, your focus per quarter, and an AI-written summary with study tips. Printable as PDF.

### Your account

- **"About your studies":** after sign-up, a short form asks your level (school, high school, undergraduate, postgraduate, competitive exam, self-learner), field, subjects, goal (like "JEE Main"), topics you find hard and lecture language.
- **Personal recommendations** from three signals: what you watched, your study profile, and the quiz topics you got wrong ("Practise: Rotational motion").
- **Every open page agrees:** log in or out in one tab and the other tabs follow at once, a setting changed in one tab shows in the others, and the Back button never brings back an old page that still looks logged in.
- **Watch history** (pause, remove, clear), **Watch later**, **dark mode**, and YouTube-like **settings** (captions, playback speed, camera, warning sound and sensitivity) saved on your account, with an **About** section.

### For admins

- **Admin dashboard:** learners, new and active learners, quizzes and average score, lectures, AI parts made and failed, sign-ups and quizzes per day (7 / 30 / 90 days), what learners study, topics missed most, focus minutes, most watched lectures and the newest accounts. Admins are made on the server with `scripts/make-admin.sh`, never from the app.

---

## How it works

### Processing "just in time"

Making a transcript, slides and quizzes for a whole lecture takes minutes and many AI tokens. LearnLens never makes you wait for it:

```
add a video ─► prepare (≈3 s): length, YouTube captions, split into 4 quarters ─► the video plays
learner watches part 1   ─► part 2 is already being prepared
learner reaches part 2   ─► part 3 is queued
learner stops in part 2  ─► parts 3 and 4 are never processed (no AI tokens spent)
```

- Each quarter needs **one AI request** that returns its topics, slides and 5 quiz questions together, so the transcript is sent once.
- Slow work (speech-to-text, board pictures, AI) runs in a **background worker** with a job queue, so the website always answers quickly. More workers can be started for more traffic.
- A YouTube video is processed **once for everyone**: the next learner gets the transcript, slides and quizzes for free.

### Where each piece comes from

| What                 | How                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Transcript           | YouTube's captions (in the language actually spoken), or **Groq Whisper** speech-to-text for uploads, one quarter at a time    |
| Board pictures       | **ffmpeg** takes a picture every few seconds and keeps only the ones where the board changed                                   |
| What's on the board  | **Groq vision model**, 3 pictures per request                                                                                  |
| Topics, slides, quiz | **Groq LLM** (gpt-oss-120b) with a strict JSON schema; questions come only from the lecture and are checked before they are saved: 4 options, a valid answer, an AI quality rating of 5/10 or more, a quote that is really in the transcript, and no repeat of another quarter's question (asked again up to 3 times) |
| Report summary       | a smaller, cheaper model (gpt-oss-20b), reused instead of paid for again on refresh                                            |
| Recommendations      | YouTube searches planned from your history, profile and quiz mistakes (at most 7 per page, cached 6 hours in Redis)            |

### The focus monitor

Runs **entirely in your browser** with **MediaPipe**: a face model reads eye openness, gaze, yawning and head angles, and a pose model reads shoulders and wrists. Readings are smoothed and compared with _your_ normal head position (learned in the first seconds), so a laptop camera above the screen doesn't turn every glance into a warning. The result is one of: _focused, notes, sleepy, distracted, away, tired_. Only short summaries ("sleepy for 4 s at 05:12") are sent to the server for the report; **the camera picture never leaves your computer**.

---

## Architecture

```mermaid
flowchart LR
    B["Browser<br/>Next.js + React<br/>MediaPipe focus monitor<br/>YouTube player"]
    N["nginx<br/>one public entry<br/>rate limits, headers"]
    F["Next.js server<br/>pages"]
    A["NestJS API<br/>Fastify, Zod"]
    W["Worker<br/>BullMQ jobs<br/>ffmpeg + Groq AI"]
    P[("PostgreSQL<br/>via Prisma")]
    R[("Redis<br/>queue, cache,<br/>rate-limit counts")]
    S[("S3 storage<br/>SeaweedFS<br/>videos, pictures")]
    G["Groq<br/>Whisper, vision, LLM"]
    Y["YouTube<br/>Data API, captions"]

    B --> N
    N -- "/api/*" --> A
    N -- "everything else" --> F
    A --> P
    A --> R
    A --> S
    A --> Y
    R -- jobs --> W
    W --> P
    W --> S
    W --> G
    B -. "signed links" .-> S
```

All of it runs as Docker containers with one `docker compose up`: **postgres, redis, storage, migrate** (applies database changes, then exits), **backend, worker, frontend, nginx**, and on your own computer **mailpit** (catches the sign up emails). Big files never pass through the API: the browser reads videos and slide pictures from storage through short-lived signed links.

---

## Tech stack

| Part            | Technology                                                                                  | Why                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Frontend        | **Next.js 16** (App Router), **React 19**, **Tailwind CSS 4**, lucide icons | Fast pages, one language (JavaScript) end to end, dark mode by swapping the colour palette                |
| Focus monitor   | **MediaPipe** Face and Pose Landmarker (WebAssembly, in the browser)                        | Real-time, private, no video upload                                                          |
| Backend         | **NestJS 12** on **Fastify**, plain JavaScript built with **SWC**, **Zod** validation, `@nestjs/authentication`                  | Clear modules, dependency injection (easy to test), every input checked                      |
| Database        | **PostgreSQL 17** with **Prisma 7**                                                         | Relational data (users, videos, quizzes) with type-safe queries and migrations               |
| Queue and cache | **Redis** + **BullMQ**                                                                      | Background jobs with retries, YouTube cache, rate-limit counters shared by every server copy |
| Files           | **S3** API (**SeaweedFS**)                                                                  | Videos and pictures stay out of the database; signed links                                   |
| Media           | **ffmpeg** / ffprobe, **sharp**                                                             | Audio for speech-to-text, board pictures, change detection                                   |
| AI              | **Groq**: gpt-oss-120b, gpt-oss-20b, a vision model, Whisper large-v3-turbo                 | Very fast inference with a free tier                                                         |
| Video           | **YouTube Data API v3** + IFrame Player                                                     | Search, details and playback inside the app                                                  |
| Security check  | **Cloudflare Turnstile**                                                                    | Stops scripts on sign up and log in, usually without a puzzle                                |
| Delivery        | **Docker Compose**, **nginx**                                                               | The whole app starts with one command                                                        |
| Tests           | **Vitest** (with an SWC plugin for decorators), Nest testing module, **Playwright**, **k6**                                     | Unit, API, browser and load tests                                                            |

---

## Security and privacy

| Risk                              | Protection                                                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Stolen passwords                  | Only **scrypt** hashes with a salt are stored                                                                   |
| Password guessing                 | 10 logins and 5 sign-ups a minute per address, and an account is locked for 15 minutes after 10 wrong passwords |
| Finding out who has an account    | Same message and same timing for an unknown email and a wrong password                                          |
| Stolen login tokens               | Tokens live in **httpOnly**, SameSite cookies (JavaScript can't read them); the access token lasts 15 minutes, the refresh token 7 days |
| Reading someone else's videos     | Every video route checks the video is in _your_ library, and answers 404 otherwise                              |
| Becoming admin                    | No way from the app: the role is set only on the server and checked on every request                            |
| Bad or extra input                | **Zod** checks every body, parameter and query; unknown fields are refused                                      |
| SQL injection                     | Prisma's parameterised queries only                                                                             |
| Fake uploads                      | Extension check, **magic bytes** check, 1 GB limit, files never executed                                        |
| Floods and AI cost attacks        | nginx and API rate limits, daily limits per account, per network address and for all users together on AI parts and uploads, plus a pause after Groq says "too many requests"                                    |
| Faked IP addresses                | The API trusts only the proxy directly in front of it                                                           |
| Quiz cheating                     | Answers are not sent before you submit, grading is on the server, one attempt per quiz                          |
| Prompt injection from transcripts | Lecture text is treated as data, answers must match a strict schema and are checked                             |
| Camera privacy                    | Processed only in the browser, off when paused, opt-in, only summaries stored                                   |

---

## Getting started

**You need:** Docker Desktop (on Windows, with WSL integration), a free [Groq API key](https://console.groq.com/keys) and a [YouTube Data API v3 key](https://console.cloud.google.com).

```bash
cp .env.example .env          # then fill in passwords and the two API keys
docker compose up -d --build  # the first build takes a few minutes
```

Open **http://localhost**. Signing up sends a 6-digit code by email; on your own computer read it at **http://localhost:8025** (the `mailpit` container catches the emails because `.env.example` has `COMPOSE_PROFILES=mail-catcher`). Stop everything with `docker compose down` (your data is kept in Docker volumes).

**Become an admin:** sign up in the app, then run `bash scripts/make-admin.sh you@example.com` and open **Admin** in the sidebar (`--remove` takes the role away, `--list` shows all admins).

---

## Settings (.env)

| Setting                                                                     | What it is                                                                                   |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`, `STORAGE_USER`, `STORAGE_PASSWORD`                     | Passwords for the database and the file storage                                              |
| `JWT_SECRET`                                                                | Signs the login tokens: at least 32 random characters                                        |
| `GROQ_API_KEY`                                                              | For speech-to-text, board reading, slides, quizzes and report summaries                      |
| `YOUTUBE_API_KEY`                                                           | For search, the home page and video details                                                  |
| `GROQ_MODEL`, `GROQ_LIGHT_MODEL`, `GROQ_VISION_MODEL`, `GROQ_WHISPER_MODEL` | Which Groq models to use (defaults are set)                                                  |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`                                | Your Cloudflare Turnstile keys (empty = public test keys)                                    |
| `MAIL_REPLY_TO`                                                             | Reply address in emails (default: a no-reply address that cannot receive mail)               |
| `AI_PARTS_PER_USER_PER_DAY`                                                 | AI-prepared quarters per account per day (default 12, about 3 lectures)                      |
| `AI_PARTS_PER_IP_PER_DAY`                                                   | AI-prepared quarters per network address per day (default 24)                                |
| `AI_PARTS_PER_DAY_ALL_USERS`                                                | AI-prepared quarters per day for everybody together (default 120, about 30 lectures)         |
| `AI_PAUSE_MINUTES`                                                          | No new AI work for this long after Groq says "too many requests" (default 5)                 |
| `UPLOADS_PER_USER_PER_DAY`, `UPLOADS_PER_DAY_ALL_USERS`                     | Uploads per account per day (default 2) and for everybody together (default 15)              |
| `LOGIN_FAILS_BEFORE_LOCK`                                                   | Wrong passwords before an account is locked for 15 minutes (default 10)                      |

---

## Development

The project is plain JavaScript (no TypeScript). Everything runs in Docker, so you don't need Node.js on your computer. After changing code, rebuild the parts you changed:

```bash
docker compose up -d --build backend worker   # backend code (the API and the worker share one image)
docker compose up -d --build frontend         # frontend code
docker compose logs -f backend                # watch the API's messages
```

The backend is built with SWC: `npm run build` in `backend/` makes the Prisma client (`scripts/generate-prisma.mjs`) and compiles `src` into `dist`. With Node.js installed, `npm run dev` builds and starts the API, and `npm run dev:build` rebuilds on every save. Because plain JavaScript has no type information, classes list what they need with `@Dependencies(...)` and controller methods read their inputs with `@Bind(...)`.

Database changes: edit `backend/prisma/schema.prisma`, add a migration in `backend/prisma/migrations/`, and rebuild the backend. The `migrate` service applies it before the API starts.

### Working on the code in VS Code

The app runs in Docker, but an editor needs the code's packages on disk to understand it. Without them VS Code shows *"Cannot find module ..."* on almost every file. Run this once, and again after the packages change:

```bash
bash scripts/setup-editor.sh
```

It installs the packages into `backend/` and `frontend/` with a throwaway Node container (only when `package-lock.json` changed), makes the Prisma client, then runs the same check as the editor (ESLint for the frontend: it should say 0 problems). Everything it makes is ignored by git, Docker and the GitHub upload.

Then open the project **through WSL**: `cd ~/projects/EdTech && code .` (or F1 > *WSL: Reopen Folder in WSL*); the bottom left corner says *WSL: Ubuntu*. The packages are the Linux versions, so the editor must run on the Linux side. `.vscode/settings.json` turns off the warnings about Tailwind's `@theme` and `@custom-variant` rules and points ESLint at the frontend.

If VS Code says *"The JS/TS language service crashed 5 times"*: it started while packages were being installed. F1 > *Developer: Reload Window*.

---

## Tests

Start the app first (`docker compose up -d`), then:

```bash
bash scripts/test-all.sh            # everything
bash scripts/test-all.sh backend    # or one group: backend | frontend | browser | load
```

The tests are written in JavaScript. Vitest reads decorators through the plugin `backend/vitest.swc.js`. `test-all.sh` runs the backend unit and API tests, the frontend lint, build and tests, the Playwright browser tests (`tests/e2e/`) and the k6 load test.

| Group    | What it checks                                                                                                                                                              |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| backend  | unit tests and API and security tests (`*.spec.js`, `backend/test/*.e2e-spec.js`), on a real PostgreSQL, Redis and storage (Groq and YouTube are faked, so tests are free and repeatable)                         |
| frontend | lint, production build and tests of the focus monitor rules and the idle logout (`frontend/lib/*.test.js`)                                                                                                  |
| browser  | real user flows in a headless browser with a fake camera (Playwright): browsing as a visitor, sign-up, watching, quizzes, focus warnings, admin access, security headers |
| load     | 50 users at once plus a request flood (k6)                                                                                                                                  |

---

## API

All routes start with `/api`. 🔒 needs a login, 👑 admins only. Every input is validated (400 on bad input).

| Area                       | Routes                                                                                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth                       | `GET /auth/session` (who is logged in, never a 401), `GET /auth/mail-mode`, `GET /auth/captcha` (the public Turnstile key), `POST /auth/register` (needs the security check, emails a code), `POST /auth/verify-email`, `POST /auth/resend-code`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/accounts` (accounts on this device), `POST /auth/switch`, `POST /auth/logout-all`, `GET /auth/me` 🔒                                                                                                                    |
| Videos 🔒                  | `GET /videos` (library), `POST /videos/upload`, `POST /videos/youtube`, `GET /videos/:id` (watch details), `PUT /videos/:id/progress`, `PUT /videos/:id/notes`, `POST /videos/:id/parts/:part/retry`, `DELETE /videos/:id` |
| Quizzes and report 🔒      | `GET /videos/:id/quiz/:part`, `POST /videos/:id/quiz/:part`, `POST /videos/:id/attention` (focus summaries), `GET /videos/:id/report`                                                                                      |
| YouTube (open to visitors) | `GET /youtube/subjects`, `GET /youtube/feed?chip=`, `GET /youtube/search?q=&page=`, `GET /youtube/related/:youtubeId`                                                                                                      |
| Account 🔒                 | `GET/PUT /account/settings`, `GET/PUT/DELETE /account/profile` (DELETE = reset), `DELETE /account` (delete the account, asks for the password), `GET/DELETE /account/history`, `DELETE /account/history/:videoId`, `GET/POST /account/saved`, `DELETE /account/saved/:youtubeId`                                  |
| Admin 👑                   | `GET /admin/analytics?days=7\|30\|90`                                                                                                                                                                                      |
| Health                     | `GET /health`                                                                                                                                                                                                              |

---

## Project structure

```
backend/                  NestJS API and background worker (plain JavaScript, built with SWC)
  prisma/                 database schema and migrations
  src/auth/               sign-up, login, cookies, who is logged in
  src/videos/             library, uploads, YouTube links, watch details, progress, notes
  src/processing/         job queue, worker steps, Groq AI, captions, ffmpeg
  src/quiz/  src/reports/ quizzes graded on the server, learning report
  src/attention/          focus monitor summaries
  src/youtube/            search, home feed, recommendations
  src/account/            settings, history, watch later, study profile
  src/admin/              admin analytics
  test/                   API and security tests (*.e2e-spec.js)
frontend/                 Next.js app
  app/                    pages: home, search, watch, report, library, history, settings, admin...
  components/             top bar and sidebar, video cards, upload dialog, player, quiz, camera panel
  lib/                    API calls, account context, focus monitor rules (+ tests), formatting
nginx/                    reverse proxy config (local)
storage/                  starts the local S3 storage
tests/e2e/                browser tests (Playwright)
tests/load/               load test (k6)
docs/                     guides; FILE_WORKFLOW.md explains the workflow of every file
scripts/                  test runner, admin tool, backups, Markdown-to-PDF maker
docker-compose.yml        the whole app on one machine
```

---
