import { describe, expect, it } from "vitest";
import type { Actor, Role } from "@/domain/permissions";
import {
  assertKeepsAGuardian,
  canInvite,
  canManageMembers,
  canReviewInvites,
  canSeeContactDetails,
  canSetInviteVisibility,
  inviteNeedsApproval,
} from "@/domain/membership";
import { ValidationError } from "@/domain/validation";

const actor = (role: Role): Actor => ({
  userId: "u1",
  familyId: "f1",
  role,
  childAccess: "ALL",
  visibleChildIds: [],
});
const roles: Role[] = ["GUARDIAN", "INVITER", "MEMBER"];

describe("membership rules", () => {
  it("guardian may invite any role; inviter only MEMBER; member none", () => {
    const expected: Record<Role, Record<Role, boolean>> = {
      GUARDIAN: { GUARDIAN: true, INVITER: true, MEMBER: true },
      INVITER: { GUARDIAN: false, INVITER: false, MEMBER: true },
      MEMBER: { GUARDIAN: false, INVITER: false, MEMBER: false },
    };
    for (const who of roles) {
      for (const target of roles) {
        expect(canInvite(actor(who), target), `${who} -> ${target}`).toBe(expected[who][target]);
      }
    }
  });

  it("only inviter invites need approval", () => {
    expect(inviteNeedsApproval(actor("GUARDIAN"))).toBe(false);
    expect(inviteNeedsApproval(actor("INVITER"))).toBe(true);
    expect(inviteNeedsApproval(actor("MEMBER"))).toBe(false);
  });

  it("only guardians review invites, manage members, set invite visibility, see contact details", () => {
    for (const fn of [canReviewInvites, canManageMembers, canSetInviteVisibility, canSeeContactDetails]) {
      expect(fn(actor("GUARDIAN"))).toBe(true);
      expect(fn(actor("INVITER"))).toBe(false);
      expect(fn(actor("MEMBER"))).toBe(false);
    }
  });

  it("assertKeepsAGuardian", () => {
    expect(() => assertKeepsAGuardian(1, true)).toThrow(ValidationError);
    expect(() => assertKeepsAGuardian(1, true)).toThrow(
      "A family needs at least one guardian. Make someone else a guardian first.",
    );
    expect(() => assertKeepsAGuardian(2, true)).not.toThrow();
    expect(() => assertKeepsAGuardian(1, false)).not.toThrow();
    expect(() => assertKeepsAGuardian(0, false)).not.toThrow();
  });
});
