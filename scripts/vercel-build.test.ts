import { describe, expect, it } from "vitest";
import { buildSteps } from "./vercel-build.mjs";

describe("vercel-build", () => {
  it("migrates the database only for a Production deployment", () => {
    expect(buildSteps({ VERCEL_ENV: "production" })).toEqual(["prisma generate", "prisma migrate deploy", "next build"]);
  });

  it("never migrates for Preview, Development or a local build", () => {
    for (const VERCEL_ENV of ["preview", "development", "", undefined]) {
      expect(buildSteps({ VERCEL_ENV })).toEqual(["prisma generate", "next build"]);
    }
  });
});
