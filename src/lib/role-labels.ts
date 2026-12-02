import type { Role } from "@/domain/permissions";

/** Display labels, in the order the role picker shows them. */
export const ROLE_LABELS: Record<Role, string> = {
  MEMBER: "Member",
  INVITER: "Inviter",
  GUARDIAN: "Guardian",
};
