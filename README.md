# LearnLens

**Learn from lecture videos actively, not passively.** Pick a YouTube lecture or upload your own. While you watch, LearnLens writes the transcript, makes slides, gives you a short quiz at every quarter, checks your focus through the webcam, and ends with a report of what you understood and what needs practice.

## Features

- **Lectures:** search YouTube inside the app, paste a link, or upload a video (mp4, webm or mov, up to 1 GB). Only academic videos are allowed.
- **Study tabs:** slides, transcript, notes that save themselves, and related lectures, all next to the video.
- **Quizzes:** 5 questions at 25 %, 50 %, 75 % and the end, graded on the server.
- **Focus monitor:** warns you when you are sleepy, looking away or holding a phone. It runs in your browser, and the camera picture never leaves your computer.
- **Learning report:** strong and weak topics, quiz scores, focus and study tips. Can be saved as a PDF.
- **Accounts:** email code at sign up, several accounts on one device, watch history, Watch later, dark mode and personal recommendations.
- **Admin dashboard:** learners, quizzes, lectures and the topics missed most.

## How it works

```mermaid
flowchart LR
    B[Browser] --> N[nginx]
    N -- "pages" --> F[Next.js]
    N -- "/api" --> A[NestJS API]
    A --> P[(PostgreSQL)]
    A --> R[(Redis)]
    A --> S[(S3 storage)]
    A --> Y[YouTube]
    R -- jobs --> W[Worker]
    W --> P
    W --> S
    W --> G[Groq AI]
```

1. A new video is split into 4 parts and can be played within seconds.
2. While you watch one part, the worker prepares the next one. Parts nobody reaches are never processed, which saves AI tokens.
3. The transcript comes from YouTube captions, or from Whisper for uploads. For uploads, the AI also reads pictures of the board.
4. One AI request makes the topics, slides and quiz of a part. A YouTube video is processed once and shared by everyone.

## Tech stack

| Part     | Technology                                                    |
| -------- | ------------------------------------------------------------- |
| Frontend | Next.js 16, React 19, Tailwind CSS 4, MediaPipe (JavaScript)  |
| Backend  | NestJS 12 on Fastify, Zod, Prisma 7, BullMQ (TypeScript)      |
| Data     | PostgreSQL 17, Redis, S3 storage (SeaweedFS)                  |
| AI       | Groq: language model, vision model and Whisper                |
| Delivery | Docker Compose, nginx                                         |
| Tests    | Vitest, Playwright, k6                                        |

## Getting started

You need Docker, a free [Groq API key](https://console.groq.com/keys) and a [YouTube Data API v3 key](https://console.cloud.google.com).

```bash
cp .env.example .env          # fill in the passwords and the two API keys
docker compose up -d --build  # the first build takes a few minutes
```

Open **http://localhost** and sign up. On your own computer the email code arrives at **http://localhost:8025**.

Every setting is explained in [`.env.example`](.env.example). `docker compose down` stops the app and keeps your data.

| Task                           | Command                                      |
| ------------------------------ | -------------------------------------------- |
| Make yourself an admin         | `bash scripts/make-admin.sh you@example.com` |
| Send real emails               | `bash scripts/setup-mail.sh`                 |
| Add your own Turnstile keys    | `bash scripts/setup-captcha.sh`              |
| Prepare the code for VS Code   | `bash scripts/setup-editor.sh`               |

## Development

Rebuild the part you changed:

```bash
docker compose up -d --build backend worker   # backend code
docker compose up -d --build frontend         # frontend code
```

For a database change, edit `backend/prisma/schema.prisma`, add a migration in `backend/prisma/migrations/` and rebuild the backend.

With the app running, start the tests:

```bash
bash scripts/test-all.sh            # everything
bash scripts/test-all.sh backend    # or one group: backend | frontend | browser | load
```

## Security

- Passwords are stored only as scrypt hashes, and login tokens are in httpOnly cookies.
- Sign up needs an email code, and sign up and log in both need a Cloudflare Turnstile check.
- Every input is checked, and learners can open only the videos in their own library.
- Rate limits and daily AI limits protect against floods and high costs.

## Project structure

```
backend/    NestJS API and background worker, with their tests
frontend/   Next.js pages, components and focus monitor
nginx/      the public entry point of the app
storage/    starts the file storage
tests/      browser tests (e2e) and load test
scripts/    setup, admin and test scripts
```
