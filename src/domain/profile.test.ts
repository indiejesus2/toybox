import { describe, expect, it } from "vitest";
import { cleanProfile } from "./profile";
import { ValidationError } from "./validation";

describe("cleanProfile", () => {
  it("trims name and phone", () => {
    expect(cleanProfile({ name: "  Jo ", phone: " 555 " })).toEqual({ name: "Jo", phone: "555" });
  });

  it("turns a blank phone into null", () => {
    expect(cleanProfile({ name: "Jo", phone: "   " })).toEqual({ name: "Jo", phone: null });
  });

  it("leaves other fields alone and skips name when absent", () => {
    expect(cleanProfile({ email: "a@b.test", phone: "5" })).toEqual({ email: "a@b.test", phone: "5" });
  });

  it("rejects a whitespace-only or too-long name and a too-long phone", () => {
    expect(() => cleanProfile({ name: "   " })).toThrow(ValidationError);
    expect(() => cleanProfile({ name: "x".repeat(101) })).toThrow(ValidationError);
    expect(() => cleanProfile({ phone: "1".repeat(31) })).toThrow(ValidationError);
  });
});
