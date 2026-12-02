import { ValidationError } from "@/domain/validation";

export type InviteStatus = "PENDING_APPROVAL" | "ACTIVE" | "ACCEPTED" | "DECLINED" | "REVOKED";
export const INVITE_TTL_DAYS = 14;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanEmail(value: unknown): string {
  const message = "Enter a valid email address.";
  if (typeof value !== "string") throw new ValidationError(message);
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new ValidationError(message);
  }
  return email;
}

export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return `${email.slice(0, 1)}•••${email.slice(at)}`;
}

export type InviteState = "open" | "awaiting_approval" | "expired" | "used" | "invalid";

export function inviteState(inv: { status: InviteStatus; expiresAt: Date | null }, now: Date): InviteState {
  switch (inv.status) {
    case "ACTIVE":
      // An ACTIVE invite always has an expiry; null should never happen and counts as expired.
      return inv.expiresAt !== null && inv.expiresAt.getTime() > now.getTime() ? "open" : "expired";
    case "PENDING_APPROVAL":
      return "awaiting_approval";
    case "ACCEPTED":
      return "used";
    case "DECLINED":
    case "REVOKED":
      return "invalid";
  }
}
