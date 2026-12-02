"use server";

import { revalidatePath } from "next/cache";
import type { Role } from "@/domain/permissions";
import { ValidationError } from "@/domain/validation";
import { runAction, type ActionResult } from "@/server/action-errors";
import {
  approveInvite,
  createInvite,
  declineInvite,
  revokeInvite,
  type InviteSummary,
  type InviteVisibility,
} from "@/server/invites";
import { changeRole, leaveFamily, removeMember, setChildVisibility } from "@/server/members";
import { requireUser } from "@/server/session";

type Prev = ActionResult<unknown> | null;

// Actions on one person or invite in a list answer "not found" inline: a late tap shouldn't
// replace the whole page.
const stale = { notFoundMessage: "That person or invite isn't here any more." };

function revalidateMembers(familyId: string) {
  revalidatePath(`/families/${familyId}`);
  revalidatePath(`/families/${familyId}/members`);
}

function parseRole(value: FormDataEntryValue | null): Role {
  if (value === "MEMBER" || value === "INVITER" || value === "GUARDIAN") return value;
  throw new ValidationError("Choose a role.");
}

/** Undefined when the form has no visibility control (inviters' invite form). */
function parseVisibility(formData: FormData): InviteVisibility | undefined {
  const access = formData.get("childAccess");
  if (access === null) return undefined;
  if (access === "ALL") return { childAccess: "ALL", childIds: [] };
  if (access !== "SELECTED") throw new ValidationError("Choose which children they see.");
  const childIds = formData.getAll("childIds").filter((v): v is string => typeof v === "string");
  if (childIds.length === 0) throw new ValidationError("Choose at least one child.");
  return { childAccess: "SELECTED", childIds };
}

export async function createInviteAction(
  familyId: string,
  _prev: Prev,
  formData: FormData,
): Promise<ActionResult<Pick<InviteSummary, "email" | "state" | "link">>> {
  const user = await requireUser();
  const result = await runAction(async () => {
    // Inviters' form has no role picker: they can only invite members.
    const role = formData.has("role") ? parseRole(formData.get("role")) : "MEMBER";
    const invite = await createInvite(user.id, familyId, {
      email: formData.get("email"),
      role,
      visibility: parseVisibility(formData),
    });
    return { email: invite.email, state: invite.state, link: invite.link };
  });
  if (result.ok) revalidateMembers(familyId);
  return result;
}

export async function changeRoleAction(
  familyId: string,
  membershipId: string,
  _prev: Prev,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(
    () => changeRole(user.id, familyId, membershipId, parseRole(formData.get("role"))),
    stale,
  );
  if (result.ok) revalidateMembers(familyId);
  return result;
}

export async function setVisibilityAction(
  familyId: string,
  membershipId: string,
  _prev: Prev,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(async () => {
    const visibility = parseVisibility(formData);
    if (!visibility) throw new ValidationError("Choose which children they see.");
    await setChildVisibility(user.id, familyId, membershipId, visibility);
  }, stale);
  if (result.ok) revalidateMembers(familyId);
  return result;
}

export async function removeMemberAction(familyId: string, membershipId: string): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(() => removeMember(user.id, familyId, membershipId), stale);
  if (result.ok) revalidateMembers(familyId);
  return result;
}

export async function approveInviteAction(
  familyId: string,
  inviteId: string,
  _prev: Prev,
  formData: FormData,
): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(async () => {
    await approveInvite(user.id, familyId, inviteId, parseVisibility(formData));
  }, stale);
  if (result.ok) revalidateMembers(familyId);
  return result;
}

export async function declineInviteAction(familyId: string, inviteId: string): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(() => declineInvite(user.id, familyId, inviteId), stale);
  if (result.ok) revalidateMembers(familyId);
  return result;
}

export async function revokeInviteAction(familyId: string, inviteId: string): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(() => revokeInvite(user.id, familyId, inviteId), stale);
  if (result.ok) revalidateMembers(familyId);
  return result;
}

/** The client goes to /families with a full page load on success. */
export async function leaveFamilyAction(familyId: string): Promise<ActionResult> {
  const user = await requireUser();
  const result = await runAction(() => leaveFamily(user.id, familyId));
  if (result.ok) {
    revalidateMembers(familyId);
    revalidatePath("/families");
  }
  return result;
}
