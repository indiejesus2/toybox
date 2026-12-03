import { afterEach, describe, expect, it, vi } from "vitest";
import { appUrl, emailMode, requiredInProduction } from "@/server/config";

afterEach(() => vi.unstubAllEnvs());

describe("config", () => {
  it("production without BETTER_AUTH_URL throws", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETTER_AUTH_URL", "");
    expect(() => appUrl("/x")).toThrow("Missing required setting: BETTER_AUTH_URL");
    expect(() => requiredInProduction("BETTER_AUTH_URL")).toThrow("Missing required setting: BETTER_AUTH_URL");
  });

  it("blank counts as unset in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_FROM", "   ");
    expect(() => requiredInProduction("EMAIL_FROM")).toThrow("Missing required setting: EMAIL_FROM");
  });

  it("never throws during next build, even with NODE_ENV=production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    vi.stubEnv("BETTER_AUTH_URL", "");
    expect(requiredInProduction("BETTER_AUTH_URL")).toBeUndefined();
    expect(emailMode()).toBe("console");
  });

  it("dev falls back to localhost and console", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("BETTER_AUTH_URL", "");
    vi.stubEnv("RESEND_API_KEY", "");
    expect(appUrl("/a")).toBe("http://localhost:3000/a");
    expect(emailMode()).toBe("console");
  });

  it("uses BETTER_AUTH_URL without a trailing slash", () => {
    vi.stubEnv("BETTER_AUTH_URL", "https://toybox.example.com/");
    expect(appUrl("/a")).toBe("https://toybox.example.com/a");
  });

  it("resend mode when RESEND_API_KEY is set", () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    expect(emailMode()).toBe("resend");
  });
});
