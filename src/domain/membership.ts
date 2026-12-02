import type { Actor, Role } from "@/domain/permissions";
import { ValidationError } from "@/domain/validation";

const isGuardian = (a: Actor) => a.role === "GUARDIAN";

export function canInvite(a: Actor, role: Role): boolean {
  if (a.role === "GUARDIAN") return true;
  if (a.role === "INVITER") return role === "MEMBER";
  return false;
}

export function inviteNeedsApproval(a: Actor): boolean {
  return a.role === "INVITER";
}

export function canSetInviteVisibility(a: Actor): boolean {
  return isGuardian(a);
}

/** Approve, decline and revoke. */
export function canReviewInvites(a: Actor): boolean {
  return isGuardian(a);
}

/** Change role, set visibility, remove. */
export function canManageMembers(a: Actor): boolean {
  return isGuardian(a);
}

export function canSeeContactDetails(a: Actor): boolean {
  return isGuardian(a);
}

export function assertKeepsAGuardian(guardianCount: number, losingGuardian: boolean): void {
  if (guardianCount <= 1 && losingGuardian) {
    throw new ValidationError("A family needs at least one guardian. Make someone else a guardian first.");
  }
}
