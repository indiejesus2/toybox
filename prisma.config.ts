import { defineConfig as composer } from "@prisma/composer/config";
import { nextjsBuild } from "@prisma/composer/nextjs/control";
import { prismaCloud, prismaState } from "@prisma/composer-prisma-cloud/control";
import { defineConfig as orm, prisma7Schema } from "@prisma/orm-postgres/config";
import { definePrismaConfig } from "prisma/config";

// Prisma no longer loads .env itself. Existing env vars win (loadEnvFile doesn't override).
import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");

export default definePrismaConfig({
  // Data contract: the existing Prisma ORM 7 schema, read as-is; emitted contract and
  // client types land in src/prisma, migrations in migrations/app.
  orm: orm({
    contract: prisma7Schema("prisma/schema.prisma"),
    output: "src/prisma",
    db: { connection: process.env.DATABASE_URL },
  }),
  composer: composer({
    entry: "./module.mjs",
    extensions: [prismaCloud(), nextjsBuild()],
    state: prismaState(),
  }),
});
