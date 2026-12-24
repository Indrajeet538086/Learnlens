# step 1: install packages, build the TypeScript code
FROM node:24-slim AS build
# openssl lets Prisma pick the right migration engine for this system
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build

# for the tests only (docker build --target test): all dev tools plus ffmpeg
FROM build AS test
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
CMD ["npx", "vitest", "run"]

# step 2: a small image with only what runs in production
FROM node:24-slim
# ffmpeg reads audio and board pictures from the videos
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json /app/package-lock.json /app/prisma.config.ts ./
COPY --from=build /app/node_modules ./node_modules
# drop the development tools (TypeScript, tests...) from the production image
RUN npm prune --omit=dev && npm cache clean --force
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/dist ./dist

# don't run as root inside the container
USER node
EXPOSE 8000

# the same image runs the API (this command) and the worker ("node dist/worker.js")
CMD ["node", "dist/main.js"]
