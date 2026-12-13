import "dotenv/config";
import { defineConfig } from "prisma/config";

// used by the prisma command line tool
let databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  databaseUrl = "";
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: databaseUrl,
  },
});
