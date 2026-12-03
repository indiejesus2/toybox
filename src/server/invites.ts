import "server-only";
import { randomBytes } from "node:crypto";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { INVITE_TTL_DAYS, cleanEmail, inviteState, maskEmail } from "@/domain/invites";
import type { InviteState, InviteStatus } from "@/domain/invites";
import {
  canInvite,
  canReviewInvites,
  canSetInviteVisibility,
  inviteNeedsApproval,
} from "@/domain/membership";
import type { ChildAccess, Role } from "@/domain/permissions";
import { db } from "@/server/db";
import { sendEmail } from "@/server/email";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { getActor } from "@/server/families";
import { appUrl } from "@/server/app-url";

const DAY_MS = 24 * 60 * 60 * 1000;
const LIST_WINDOW_DAYS = 30;
const CONFLICT_MESSAGE = "This invite was just changed by someone else. Refresh to see the latest.";
const OPEN_STATUSES = ["PENDING_APPROVAL", "ACTIVE"] as const;

export interface InviteVisibility {
  childAccess: ChildAccess;
  /** Ignored when childAccess is ALL. */
  childIds: string[];
}

export interface InviteSummary {
  id: string;
  email: string;
  role: Role;
  status: InviteStatus;
  state: InviteState;
  invitedByName: string;
  createdAt: Date;
  expiresAt: Date | null;
  /** Only set while the invite can be accepted. */
  link: string | null;
}

interface InviteRow {
  id: string;
  email: string;
  role: Role;
  status: InviteStatus;
  token: string;
  invitedByName: string;
  createdAt: Date;
  expiresAt: Date | null;
}

function summarize(invite: InviteRow, now = new Date()): InviteSummary {
  const state = inviteState(invite, now);
  return {
    id: invite.id,
    email: invite.email,
    role: invite.role,
    status: invite.status,
    state,
    invitedByName: invite.invitedByName,
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    link: state === "open" ? appUrl(`/invite/${invite.token}`) : null,
  };
}

function expiryFromNow(): Date {
  return new Date(Date.now() + INVITE_TTL_DAYS * DAY_MS);
}

/** Returns the ids to store: none for ALL, otherwise the de-duplicated children, each checked against the family. */
export async function checkVisibility(familyId: string, visibility: InviteVisibility): Promise<string[]> {
  if (visibility.childAccess === "ALL") return [];
  const ids = [...new Set(visibility.childIds)];
  if (ids.length === 0) return ids;
  const r = await db()
    .orm.public.Child.where((c) => and(c.familyId.eq(familyId), c.id.in(ids)))
    .aggregate((a) => ({ n: a.count() }));
  if (r.n !== ids.length) throw new ValidationError("Choose children from this family.");
  return ids;
}

/** Email goes out after the commit: a delivery failure is logged and never fails the action. */
async function sendSafely(message: Parameters<typeof sendEmail>[0]): Promise<void> {
  try {
    await sendEmail(message);
  } catch (error) {
    console.error("Failed to send invite email", error);
  }
}

async function sendInviteEmail(
  invite: { email: string; token: string; invitedByName: string },
  familyName: string,
): Promise<void> {
  await sendSafely({
    to: invite.email,
    subject: `${invite.invitedByName} invited you to ${familyName} on Toybox`,
    text: `${invite.invitedByName} invited you to see ${familyName} on Toybox.\n\nAccept the invite: ${appUrl(`/invite/${invite.token}`)}\n\nThis link expires in ${INVITE_TTL_DAYS} days.`,
  });
}

async function sendApprovalRequests(
  familyId: string,
  familyName: string,
  inviterName: string,
  email: string,
): Promise<void> {
  const guardians = await db()
    .orm.public.Membership.where({ familyId, role: "GUARDIAN" })
    .include("user", (u) => u.select("email"))
    .all();
  for (const g of guardians) {
    await sendSafely({
      to: g.user!.email,
      subject: `${inviterName} wants to invite ${email} to ${familyName}`,
      text: `Review it in Toybox: ${appUrl(`/families/${familyId}/members`)}`,
    });
  }
}

export async function createInvite(
  userId: string,
  familyId: string,
  input: { email: unknown; role: Role; visibility?: InviteVisibility },
): Promise<InviteSummary> {
  const actor = await getActor(userId, familyId);
  if (!canInvite(actor, input.role)) throw new ForbiddenError();
  if (input.visibility && !canSetInviteVisibility(actor)) throw new ForbiddenError();

  const email = cleanEmail(input.email);
  const client = db();

  const existing = await client.orm.public.User
    .where((u) => and(u.email.ilike(email), u.memberships.some((m) => m.familyId.eq(familyId))))
    .select("name")
    .first();
  if (existing) throw new ValidationError(`${existing.name} is already in this family.`);

  // Guardians always see every child, so a narrowed visibility is ignored for them.
  const visibility = input.role === "GUARDIAN" ? undefined : input.visibility;
  const childIds = visibility ? await checkVisibility(familyId, visibility) : [];
  const needsApproval = inviteNeedsApproval(actor);

  const [inviter, family] = await Promise.all([
    client.orm.public.User.select("name").firstOrThrow({ id: userId }),
    client.orm.public.Family.select("name").firstOrThrow({ id: familyId }),
  ]);

  const invite = await client.transaction(async (tx) => {
    await tx.orm.public.Invite
      .where((i) =>
        and(i.familyId.eq(familyId), i.email.eq(email), i.status.in([...OPEN_STATUSES])),
      )
      .updateAll({ status: "REVOKED" });
    return tx.orm.public.Invite.create({
      familyId,
      email,
      role: input.role,
      childAccess: visibility?.childAccess ?? "ALL",
      status: needsApproval ? "PENDING_APPROVAL" : "ACTIVE",
      token: randomBytes(24).toString("base64url"),
      invitedById: userId,
      invitedByName: inviter.name,
      expiresAt: needsApproval ? null : expiryFromNow(),
      visibleChildren: (v) => v.create(childIds.map((childId) => ({ childId }))),
    });
  });

  if (needsApproval) {
    await sendApprovalRequests(familyId, family.name, inviter.name, email);
  } else {
    await sendInviteEmail(invite, family.name);
  }
  return summarize(invite);
}

export async function listInvites(userId: string, familyId: string): Promise<InviteSummary[]> {
  const actor = await getActor(userId, familyId);
  const windowStart = new Date(Date.now() - LIST_WINDOW_DAYS * DAY_MS);
  const client = db().orm.public.Invite;
  let invites;
  if (canReviewInvites(actor)) {
    // Open invites stay until someone acts on them; closed ones drop off after a while.
    // Accepted ones show up as members instead.
    invites = await client
      .where((i) =>
        and(
          i.familyId.eq(familyId),
          or(
            i.status.in([...OPEN_STATUSES]),
            and(i.status.in(["DECLINED", "REVOKED"]), i.updatedAt.gte(windowStart)),
          ),
        ),
      )
      .orderBy((i) => i.createdAt.desc())
      .all();
  } else if (actor.role === "INVITER") {
    // Inviters follow every invite they sent, including the accepted ones.
    invites = await client
      .where((i) => and(i.familyId.eq(familyId), i.invitedById.eq(userId)))
      .orderBy((i) => i.createdAt.desc())
      .all();
  } else {
    throw new ForbiddenError();
  }
  const now = new Date();
  return invites.map((i) => summarize(i, now));
}

/** Guardian-only access to an invite of this family. */
async function loadForReview(userId: string, familyId: string, inviteId: string) {
  const actor = await getActor(userId, familyId);
  if (!canReviewInvites(actor)) throw new ForbiddenError();
  const invite = await db()
    .orm.public.Invite.where({ id: inviteId, familyId })
    .first();
  if (!invite) throw new NotFoundError();
  return invite;
}

export async function approveInvite(
  userId: string,
  familyId: string,
  inviteId: string,
  visibility?: InviteVisibility,
): Promise<InviteSummary> {
  const invite = await loadForReview(userId, familyId, inviteId);
  if (invite.role === "GUARDIAN") visibility = undefined;
  const childIds = visibility ? await checkVisibility(familyId, visibility) : null;

  const approved = await db().transaction(async (tx) => {
    const count = await tx.orm.public.Invite
      .where((i) => and(i.id.eq(inviteId), i.familyId.eq(familyId), i.status.eq("PENDING_APPROVAL")))
      .updateAndCount({
        status: "ACTIVE",
        expiresAt: expiryFromNow(),
        ...(visibility ? { childAccess: visibility.childAccess } : {}),
      });
    if (count === 0) throw new ConflictError(CONFLICT_MESSAGE);
    if (childIds) {
      await tx.orm.public.InviteChild.where({ inviteId }).deleteAll();
      await tx.orm.public.InviteChild.createAll(childIds.map((childId) => ({ inviteId, childId })));
    }
    return tx.orm.public.Invite.firstOrThrow({ id: inviteId });
  });

  const family = await db()
    .orm.public.Family.select("name")
    .firstOrThrow({ id: familyId });
  await sendInviteEmail({ ...approved, invitedByName: invite.invitedByName }, family.name);
  return summarize(approved);
}

async function closeInvite(
  userId: string,
  familyId: string,
  inviteId: string,
  from: InviteStatus[],
  to: InviteStatus,
): Promise<void> {
  await loadForReview(userId, familyId, inviteId);
  const count = await db()
    .orm.public.Invite.where((i) => and(i.id.eq(inviteId), i.familyId.eq(familyId), i.status.in(from)))
    .updateAndCount({ status: to });
  if (count === 0) throw new ConflictError(CONFLICT_MESSAGE);
}

export async function declineInvite(userId: string, familyId: string, inviteId: string): Promise<void> {
  await closeInvite(userId, familyId, inviteId, ["PENDING_APPROVAL"], "DECLINED");
}

export async function revokeInvite(userId: string, familyId: string, inviteId: string): Promise<void> {
  await closeInvite(userId, familyId, inviteId, ["PENDING_APPROVAL", "ACTIVE"], "REVOKED");
}

export interface PublicInvite {
  familyName: string;
  invitedByName: string;
  maskedEmail: string;
  state: InviteState;
}

/** What the accept page may show to anyone holding the link. */
export async function getInviteByToken(token: string): Promise<PublicInvite> {
  const invite = token
    ? await db()
        .orm.public.Invite.include("family", (f) => f.select("name"))
        .first({ token })
    : null;
  if (!invite) throw new NotFoundError();
  return {
    familyName: invite.family!.name,
    invitedByName: invite.invitedByName,
    maskedEmail: maskEmail(invite.email),
    state: inviteState(invite, new Date()),
  };
}

export type AcceptResult =
  | { ok: true; familyId: string }
  /** `wrong_email`: signing in as someone else may help; `state`: the invite itself can't be used. */
  | { ok: false; reason: "wrong_email" | "state"; message: string };

/** Accepting needs the user's verified email to be the invite's (stored lowercased). */
function verifiedEmailMatches(
  user: { email: string; emailVerified: boolean } | null,
  inviteEmail: string,
): boolean {
  return Boolean(user && user.emailVerified && user.email.trim().toLowerCase() === inviteEmail);
}

export interface InviteViewerStatus {
  familyId: string;
  /** The viewer already belongs to the invite's family. */
  member: boolean;
  /** The viewer's verified email is the one the invite was sent to. */
  emailMatches: boolean;
}

/** Read-only: what the accept page needs to know about the signed-in viewer before they tap Join. */
export async function getInviteViewerStatus(userId: string, token: string): Promise<InviteViewerStatus> {
  const invite = token
    ? await db()
        .orm.public.Invite.select("familyId", "email")
        .first({ token })
    : null;
  if (!invite) throw new NotFoundError();
  const [membership, user] = await Promise.all([
    db()
      .orm.public.Membership.select("id")
      .where({ familyId: invite.familyId, userId })
      .first(),
    db()
      .orm.public.User.select("email", "emailVerified")
      .first({ id: userId }),
  ]);
  return {
    familyId: invite.familyId,
    member: membership !== null,
    emailMatches: verifiedEmailMatches(user, invite.email),
  };
}

/** The user-facing reason an invite in this state can't be accepted. */
export function inviteRefusal(state: InviteState, invitedByName: string, maskedEmail: string): string {
  switch (state) {
    case "expired":
      return `This invite has expired. Ask ${invitedByName} for a new one.`;
    case "awaiting_approval":
      return "This invite is waiting for a guardian to approve it.";
    case "used":
      return "This invite has already been used.";
    case "invalid":
      return "This invite is no longer valid.";
    case "open":
      return `This invite was sent to ${maskedEmail}. Sign in with that email to accept it.`;
  }
}

export async function acceptInvite(userId: string, token: string): Promise<AcceptResult> {
  return db().transaction(async (tx) => {
    const load = () =>
      token
        ? tx.orm.public.Invite.include("visibleChildren").first({ token })
        : Promise.resolve(null);
    const invite = await load();
    if (!invite) throw new NotFoundError();

    const masked = maskEmail(invite.email);
    const answerByState = async (current: NonNullable<typeof invite>): Promise<AcceptResult> => {
      const state = inviteState(current, new Date());
      if (state === "used" && current.acceptedById === userId) {
        // Only while they are still in the family: someone removed since must not be let back in.
        const stillMember = await tx.orm.public.Membership.select("id")
          .where({ familyId: current.familyId, userId })
          .first();
        if (stillMember) return { ok: true, familyId: current.familyId };
      }
      return { ok: false, reason: "state", message: inviteRefusal(state, current.invitedByName, masked) };
    };

    if (inviteState(invite, new Date()) !== "open") return await answerByState(invite);

    const user = await tx.orm.public.User.select("email", "emailVerified").first({ id: userId });
    if (!verifiedEmailMatches(user, invite.email)) {
      return { ok: false, reason: "wrong_email", message: inviteRefusal("open", invite.invitedByName, masked) };
    }

    // Claim the invite first; if someone else got there, answer by its new state.
    const claimed = await tx.orm.public.Invite
      .where((i) => and(i.id.eq(invite.id), i.status.eq("ACTIVE"), i.expiresAt.gt(new Date())))
      .updateAndCount({ status: "ACCEPTED", acceptedById: userId });
    if (claimed === 0) {
      const current = await load();
      if (!current) throw new NotFoundError();
      return await answerByState(current);
    }

    const existing = await tx.orm.public.Membership.select("id")
      .where({ familyId: invite.familyId, userId })
      .first();
    if (!existing) {
      const guardian = invite.role === "GUARDIAN";
      await tx.orm.public.Membership.create({
        familyId: invite.familyId,
        userId,
        role: invite.role,
        childAccess: guardian ? "ALL" : invite.childAccess,
        visibleChildren: guardian
          ? undefined
          : (v) => v.create(invite.visibleChildren.map((c) => ({ childId: c.childId }))),
      });
    }
    return { ok: true, familyId: invite.familyId };
  });
}
