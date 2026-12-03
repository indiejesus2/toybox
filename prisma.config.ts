import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer loads .env itself. Existing env vars win (loadEnvFile doesn't override).
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx --conditions=react-server --env-file-if-exists=.env prisma/seed.ts",
  },
  // Not `env("DATABASE_URL")`: that throws when unset and would break `prisma generate` on postinstall.
  datasource: { url: process.env.DATABASE_URL },
});
