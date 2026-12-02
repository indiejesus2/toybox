import { describe, expect, it } from "vitest";
import { INVITE_TTL_DAYS, cleanEmail, inviteState, maskEmail } from "@/domain/invites";
import { ValidationError } from "@/domain/validation";

const MSG = "Enter a valid email address.";

describe("invites", () => {
  it("has a 14 day TTL", () => {
    expect(INVITE_TTL_DAYS).toBe(14);
  });

  it("cleanEmail trims and lowercases", () => {
    expect(cleanEmail("  Grandma@Example.COM ")).toBe("grandma@example.com");
  });

  it("cleanEmail rejects invalid addresses", () => {
    const tooLong = "a".repeat(255 - "@b.co".length) + "@b.co";
    expect(tooLong).toHaveLength(255);
    for (const bad of ["grandma", "a b@c.d", "", tooLong, 5, null]) {
      expect(() => cleanEmail(bad)).toThrow(ValidationError);
      expect(() => cleanEmail(bad)).toThrow(MSG);
    }
  });

  it("maskEmail keeps the first character and the domain", () => {
    expect(maskEmail("grandma@example.com")).toBe("g•••@example.com");
  });

  it("inviteState maps status and expiry", () => {
    const now = new Date("2026-12-10");
    const later = new Date("2026-12-11");
    const earlier = new Date("2026-12-09");
    expect(inviteState({ status: "ACTIVE", expiresAt: later }, now)).toBe("open");
    expect(inviteState({ status: "ACTIVE", expiresAt: earlier }, now)).toBe("expired");
    expect(inviteState({ status: "ACTIVE", expiresAt: new Date(now) }, now)).toBe("expired");
    expect(inviteState({ status: "ACTIVE", expiresAt: null }, now)).toBe("expired");
    expect(inviteState({ status: "PENDING_APPROVAL", expiresAt: null }, now)).toBe("awaiting_approval");
    expect(inviteState({ status: "ACCEPTED", expiresAt: later }, now)).toBe("used");
    expect(inviteState({ status: "DECLINED", expiresAt: null }, now)).toBe("invalid");
    expect(inviteState({ status: "REVOKED", expiresAt: later }, now)).toBe("invalid");
  });
});
