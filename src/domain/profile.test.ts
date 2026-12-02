import { describe, expect, it } from "vitest";
import { cleanProfile } from "./profile";
import { ValidationError } from "./validation";

describe("cleanProfile", () => {
  it("trims name and phone", () => {
    expect(cleanProfile({ name: "  Jo ", phone: " 555 " })).toEqual({ name: "Jo", phone: "555" });
  });

  it("replaces line breaks and other control characters in the name", () => {
    expect(cleanProfile({ name: "Mom\r\nBcc: x" })).toEqual({ name: "Mom Bcc: x" });
    const lineSeparator = String.fromCharCode(0x2028);
    expect(cleanProfile({ name: `Jo\u0007${lineSeparator}Ann\t` })).toEqual({ name: "Jo Ann" });
    expect(() => cleanProfile({ name: "\r\n" })).toThrow(ValidationError);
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
