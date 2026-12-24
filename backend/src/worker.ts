import "reflect-metadata";

import { NestFactory } from "@nestjs/core";

import { StorageService } from "./common/storage.service.js";
import { WorkerModule } from "./worker.module.js";

// background worker: takes jobs from the "video" queue
async function start() {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  await app.get(StorageService).makeBucketIfMissing();
}

await start();
