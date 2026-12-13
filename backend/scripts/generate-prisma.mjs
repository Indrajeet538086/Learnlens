// Generates the Prisma client and turns the TypeScript files into plain JavaScript.
// Run with "npm run prisma:generate" after changing prisma/schema.prisma.
import { execSync } from "node:child_process";
import {
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "@swc/core";

const dir = fileURLToPath(new URL("../src/generated/prisma", import.meta.url));

function compileFile(path) {
  const result = transformSync(readFileSync(path, "utf8"), {
    filename: path,
    swcrc: false,
    jsc: { parser: { syntax: "typescript" }, target: "es2023" },
    module: { type: "es6" },
  });
  writeFileSync(path.replace(/\.ts$/, ".js"), result.code);
  rmSync(path);
}

function compile(folder) {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) {
      compile(path);
    } else if (name.endsWith(".ts")) {
      compileFile(path);
    }
  }
}

// prisma needs a clean folder
rmSync(dir, { recursive: true, force: true });
execSync("npx prisma generate", { stdio: "inherit" });
compile(dir);
