import fastifyCookie from "@fastify/cookie";
import fastifyHelmet from "@fastify/helmet";
import fastifyMultipart from "@fastify/multipart";
import { StandardSchemaValidationPipe } from "@nestjs/common";
import { FastifyAdapter } from "@nestjs/platform-fastify";

import { config } from "./config.js";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";

function trustFirstHop(address: string, hop: number) {
  return hop === 0;
}

// trust only nginx (hop 0), otherwise a client could fake X-Forwarded-For and dodge rate limits
export function createAdapter() {
  return new FastifyAdapter({
    trustProxy: trustFirstHop,
    bodyLimit: 1024 * 1024,
  });
}

// used by main.ts and by the API tests
export async function configureApp(app: NestFastifyApplication) {
  await app.register(fastifyCookie);
  await app.register(fastifyHelmet, { contentSecurityPolicy: false });
  await app.register(fastifyMultipart, {
    limits: {
      fileSize: config.MAX_UPLOAD_MB * 1024 * 1024,
      files: 1,
      fields: 5,
    },
  });

  app.setGlobalPrefix("api");
  // answers 400 when a body, param or query does not match its schema
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  app.enableCors({ origin: [config.FRONTEND_ORIGIN], credentials: true });
  app.enableShutdownHooks();
}
