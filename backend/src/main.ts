import "reflect-metadata";

import { NestFactory } from "@nestjs/core";

import { AppModule } from "./app.module.js";
import { configureApp, createAdapter } from "./app.setup.js";
import { StorageService } from "./common/storage.service.js";
import { config } from "./config.js";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";

async function start() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    createAdapter(),
  );
  await configureApp(app);
  await app.get(StorageService).makeBucketIfMissing();
  await app.listen(config.PORT, "0.0.0.0");
}

await start();
