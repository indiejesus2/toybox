// The Vercel build (`npm run vercel-build`): prisma generate, then prisma migrate deploy only when
// VERCEL_ENV is "production", then next build. A Preview build (any branch or pull request) must never
// change the production database, even if it can reach it. Plain Node, so it works on any OS.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** @param {{ VERCEL_ENV?: string }} env */
export function buildSteps(env) {
  return env.VERCEL_ENV === "production"
    ? ["prisma generate", "prisma migrate deploy", "next build"]
    : ["prisma generate", "next build"];
}

function run() {
  for (const step of buildSteps(process.env)) {
    console.log(`> ${step}`);
    // npx finds the project's own prisma/next; --no never downloads anything.
    const { status } = spawnSync(`npx --no -- ${step}`, { stdio: "inherit", shell: true });
    if (status !== 0) process.exit(status ?? 1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
