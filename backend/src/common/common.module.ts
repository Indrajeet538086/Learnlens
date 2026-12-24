import { Global, Module } from "@nestjs/common";

import { MailService } from "./mail.service.js";
import { PrismaService } from "./prisma.service.js";
import { StorageService } from "./storage.service.js";

// global so every feature can use database, storage and mail
@Global()
@Module({
  providers: [PrismaService, StorageService, MailService],
  exports: [PrismaService, StorageService, MailService],
})
export class CommonModule {}
