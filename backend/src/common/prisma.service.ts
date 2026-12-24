import { Injectable } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";

import { config } from "../config.js";
import { PrismaClient } from "../generated/prisma/client.js";

@Injectable()
export class PrismaService extends PrismaClient {
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: config.DATABASE_URL, max: 10 }),
    });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
