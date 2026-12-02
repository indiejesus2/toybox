import { execSync } from "node:child_process";
import { loadEnv } from "vite";

/** Applies migrations to the test database once per `vitest` run. */
export default function setup() {
  const { TEST_DATABASE_URL } = loadEnv("test", process.cwd(), "");
  if (!TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is not set (see .env.example)");
  try {
    execSync("npx prisma migrate deploy", {
      stdio: "pipe",
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    });
  } catch (err) {
    const stderr = (err as { stderr?: Buffer }).stderr?.toString().trim();
    throw new Error(
      `Migrating the test DB failed. Is it running? (npx prisma dev -n toybox-test -d)\n${stderr ?? err}`,
    );
  }
}
