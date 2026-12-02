import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { sendEmail } from "@/server/email";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import {
  approveInvite,
  createInvite,
  acceptInvite,
  declineInvite,
  getInviteByToken,
  getInviteViewerStatus,
  listInvites,
  revokeInvite,
} from "@/server/invites";
import { getActor } from "@/server/families";
import { createTestFamily, createTestUser } from "@/test/factories";
import { resetDb } from "@/test/setup-db";

vi.mock("@/server/email", () => ({ sendEmail: vi.fn(async () => {}) }));

const DAY = 24 * 60 * 60 * 1000;

async function setup() {
  const mom = await createTestUser("Mom");
  const grandma = await createTestUser("Grandma");
  const ben = await createTestUser("Ben");
  const { familyId, childIds } = await createTestFamily({
    guardian: mom,
    childNames: ["Maya", "Leo"],
    members: [
      { user: grandma, role: "INVITER" },
      { user: ben, role: "MEMBER" },
    ],
  });
  return { mom, grandma, ben, familyId, childIds };
}

beforeEach(async () => {
  await resetDb();
  vi.mocked(sendEmail).mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createInvite", () => {
  it("guardian invite is active, expires in 14 days, and emails the invitee", async () => {
    const { mom, familyId } = await setup();
    const invite = await createInvite(mom.id, familyId, { email: "aunt@example.com", role: "MEMBER" });

    expect(invite.status).toBe("ACTIVE");
    expect(Math.abs(invite.expiresAt!.getTime() - (Date.now() + 14 * DAY))).toBeLessThan(60_000);
    expect(invite.link).toMatch(/\/invite\/[A-Za-z0-9_-]{32}$/);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "aunt@example.com",
        subject: "Mom invited you to Test Family on Toybox",
        text: expect.stringContaining(invite.link!),
      }),
    );
  });

  it("inviter invite waits for approval and emails guardians", async () => {
    const { mom, grandma, familyId } = await setup();
    const invite = await createInvite(grandma.id, familyId, { email: "aunt@example.com", role: "MEMBER" });

    expect(invite.status).toBe("PENDING_APPROVAL");
    expect(invite.link).toBeNull();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: mom.email,
        subject: "Grandma wants to invite aunt@example.com to Test Family",
        text: `Review it in Toybox: ${process.env.BETTER_AUTH_URL}/families/${familyId}/members`,
      }),
    );
  });

  it("inviter cannot invite a guardian or inviter, or set visibility", async () => {
    const { grandma, familyId, childIds } = await setup();
    await expect(
      createInvite(grandma.id, familyId, { email: "a@example.com", role: "GUARDIAN" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      createInvite(grandma.id, familyId, { email: "a@example.com", role: "INVITER" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      createInvite(grandma.id, familyId, {
        email: "a@example.com",
        role: "MEMBER",
        visibility: { childAccess: "SELECTED", childIds: [childIds.Maya] },
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("member cannot invite", async () => {
    const { ben, familyId } = await setup();
    await expect(
      createInvite(ben.id, familyId, { email: "a@example.com", role: "MEMBER" }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("non-member gets not found", async () => {
    const { familyId } = await setup();
    const stranger = await createTestUser("Stranger");
    await expect(
      createInvite(stranger.id, familyId, { email: "a@example.com", role: "MEMBER" }),
    ).rejects.toThrow(NotFoundError);
  });

  it("email is normalised and existing members are refused", async () => {
    const { mom, ben, familyId } = await setup();
    await expect(
      createInvite(mom.id, familyId, { email: ben.email.toUpperCase(), role: "MEMBER" }),
    ).rejects.toThrow("Ben is already in this family.");
    await expect(createInvite(mom.id, familyId, { email: "nope", role: "MEMBER" })).rejects.toThrow(
      ValidationError,
    );
    const invite = await createInvite(mom.id, familyId, { email: "  Aunt@Example.COM ", role: "MEMBER" });
    expect(invite.email).toBe("aunt@example.com");
  });

  it("a new invite to the same email revokes the old one", async () => {
    const { mom, familyId } = await setup();
    const first = await createInvite(mom.id, familyId, { email: "aunt@example.com", role: "MEMBER" });
    const second = await createInvite(mom.id, familyId, { email: "AUNT@example.com", role: "MEMBER" });

    const old = await prisma.invite.findUniqueOrThrow({ where: { id: first.id } });
    expect(old.status).toBe("REVOKED");
    expect(second.status).toBe("ACTIVE");
  });

  it("visibility must use this family's children", async () => {
    const { mom, familyId } = await setup();
    const other = await createTestUser("Other");
    const { childIds: otherChildren } = await createTestFamily({ guardian: other, childNames: ["Zed"] });
    await expect(
      createInvite(mom.id, familyId, {
        email: "a@example.com",
        role: "MEMBER",
        visibility: { childAccess: "SELECTED", childIds: [otherChildren.Zed] },
      }),
    ).rejects.toThrow(new ValidationError("Choose children from this family."));
  });
});

describe("createInvite follow-ups", () => {
  it("guardian invite with SELECTED [Maya] stores one InviteChild row", async () => {
    const { mom, familyId, childIds } = await setup();
    const invite = await createInvite(mom.id, familyId, {
      email: "aunt@example.com",
      role: "MEMBER",
      visibility: { childAccess: "SELECTED", childIds: [childIds.Maya] },
    });
    const row = await prisma.invite.findUniqueOrThrow({
      where: { id: invite.id },
      include: { visibleChildren: true },
    });
    expect(row.childAccess).toBe("SELECTED");
    expect(row.visibleChildren.map((c) => c.childId)).toEqual([childIds.Maya]);
  });

  it("a GUARDIAN invite is always ALL with no InviteChild rows", async () => {
    const { mom, familyId, childIds } = await setup();
    const invite = await createInvite(mom.id, familyId, {
      email: "co@example.com",
      role: "GUARDIAN",
      visibility: { childAccess: "SELECTED", childIds: [childIds.Maya] },
    });
    const row = await prisma.invite.findUniqueOrThrow({
      where: { id: invite.id },
      include: { visibleChildren: true },
    });
    expect(row.childAccess).toBe("ALL");
    expect(row.visibleChildren).toHaveLength(0);
  });

  it("a failing email does not fail the invite", async () => {
    const { mom, familyId } = await setup();
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error("smtp down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const invite = await createInvite(mom.id, familyId, { email: "aunt@example.com", role: "MEMBER" });
    expect(invite.status).toBe("ACTIVE");
    expect(spy).toHaveBeenCalled();
  });

  it("a failing guardian email does not skip the other guardians", async () => {
    const { grandma, familyId } = await setup();
    const co = await createTestUser("Co");
    await prisma.membership.create({ data: { familyId, userId: co.id, role: "GUARDIAN" } });
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error("smtp down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const invite = await createInvite(grandma.id, familyId, { email: "aunt@example.com", role: "MEMBER" });
    expect(invite.status).toBe("PENDING_APPROVAL");
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenCalled();
  });
});

describe("review", () => {
  it("approving with a child from another family is a validation error", async () => {
    const { mom, grandma, familyId } = await setup();
    const other = await createTestUser("Other");
    const { childIds: otherChildren } = await createTestFamily({ guardian: other, childNames: ["Zed"] });
    const pending = await createInvite(grandma.id, familyId, { email: "aunt@example.com", role: "MEMBER" });
    await expect(
      approveInvite(mom.id, familyId, pending.id, {
        childAccess: "SELECTED",
        childIds: [otherChildren.Zed],
      }),
    ).rejects.toThrow(new ValidationError("Choose children from this family."));
  });

  it("approving a GUARDIAN invite ignores narrowed visibility", async () => {
    const { mom, familyId, childIds } = await setup();
    const pending = await prisma.invite.create({
      data: {
        familyId,
        email: "co@example.com",
        role: "GUARDIAN",
        status: "PENDING_APPROVAL",
        token: "guardian-pending-token",
        invitedByName: "Grandma",
      },
    });
    await approveInvite(mom.id, familyId, pending.id, {
      childAccess: "SELECTED",
      childIds: [childIds.Maya],
    });
    const row = await prisma.invite.findUniqueOrThrow({
      where: { id: pending.id },
      include: { visibleChildren: true },
    });
    expect(row.childAccess).toBe("ALL");
    expect(row.visibleChildren).toHaveLength(0);
  });

  it("guardian approves with narrowed visibility", async () => {
    const { mom, grandma, familyId, childIds } = await setup();
    const pending = await createInvite(grandma.id, familyId, { email: "aunt@example.com", role: "MEMBER" });
    vi.mocked(sendEmail).mockClear();

    const approved = await approveInvite(mom.id, familyId, pending.id, {
      childAccess: "SELECTED",
      childIds: [childIds.Maya],
    });

    expect(approved.status).toBe("ACTIVE");
    expect(approved.link).toMatch(/\/invite\/[A-Za-z0-9_-]{32}$/);
    const row = await prisma.invite.findUniqueOrThrow({
      where: { id: pending.id },
      include: { visibleChildren: true },
    });
    expect(row.childAccess).toBe("SELECTED");
    expect(row.visibleChildren.map((c) => c.childId)).toEqual([childIds.Maya]);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "aunt@example.com",
        subject: "Grandma invited you to Test Family on Toybox",
      }),
    );
  });

  it("inviter cannot approve their own invite", async () => {
    const { grandma, familyId } = await setup();
    const pending = await createInvite(grandma.id, familyId, { email: "aunt@example.com", role: "MEMBER" });
    await expect(approveInvite(grandma.id, familyId, pending.id)).rejects.toThrow(ForbiddenError);
  });

  it("decline and revoke", async () => {
    const { mom, grandma, familyId } = await setup();
    const a = await createInvite(grandma.id, familyId, { email: "a@example.com", role: "MEMBER" });
    const b = await createInvite(mom.id, familyId, { email: "b@example.com", role: "MEMBER" });

    await declineInvite(mom.id, familyId, a.id);
    await revokeInvite(mom.id, familyId, b.id);

    expect((await prisma.invite.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("DECLINED");
    expect((await prisma.invite.findUniqueOrThrow({ where: { id: b.id } })).status).toBe("REVOKED");
    await expect(approveInvite(mom.id, familyId, a.id)).rejects.toThrow(ConflictError);
    await expect(revokeInvite(mom.id, familyId, b.id)).rejects.toThrow(ConflictError);
  });

  it("invite from another family is not found", async () => {
    const { mom, familyId } = await setup();
    const other = await createTestUser("Other");
    const { familyId: otherFamily } = await createTestFamily({ guardian: other });
    const foreign = await createInvite(other.id, otherFamily, { email: "a@example.com", role: "MEMBER" });

    await expect(approveInvite(mom.id, familyId, foreign.id)).rejects.toThrow(NotFoundError);
    await expect(declineInvite(mom.id, familyId, foreign.id)).rejects.toThrow(NotFoundError);
    await expect(revokeInvite(mom.id, familyId, foreign.id)).rejects.toThrow(NotFoundError);
  });
});

describe("listInvites", () => {
  it("guardians see all, inviters their own, members are refused", async () => {
    const { mom, grandma, ben, familyId } = await setup();
    await createInvite(mom.id, familyId, { email: "a@example.com", role: "MEMBER" });
    await createInvite(grandma.id, familyId, { email: "b@example.com", role: "MEMBER" });

    expect((await listInvites(mom.id, familyId)).map((i) => i.email).sort()).toEqual([
      "a@example.com",
      "b@example.com",
    ]);
    expect((await listInvites(grandma.id, familyId)).map((i) => i.email)).toEqual(["b@example.com"]);
    await expect(listInvites(ben.id, familyId)).rejects.toThrow(ForbiddenError);
  });

  it("an inviter sees link null for their pending invite", async () => {
    const { grandma, familyId } = await setup();
    await createInvite(grandma.id, familyId, { email: "b@example.com", role: "MEMBER" });
    const [invite] = await listInvites(grandma.id, familyId);
    expect(invite.status).toBe("PENDING_APPROVAL");
    expect(invite.link).toBeNull();
  });

  it("an inviter sees their own accepted invites as used; guardians don't", async () => {
    const { mom, grandma, familyId } = await setup();
    const pending = await createInvite(grandma.id, familyId, { email: "aunt@example.com", role: "MEMBER" });
    await approveInvite(mom.id, familyId, pending.id);
    const row = await prisma.invite.findUniqueOrThrow({ where: { id: pending.id } });
    const aunt = await userWithEmail("Aunt", "aunt@example.com");
    expect(await acceptInvite(aunt.id, row.token)).toEqual({ ok: true, familyId });

    const asGrandma = await listInvites(grandma.id, familyId);
    expect(asGrandma.map((i) => [i.email, i.state])).toEqual([["aunt@example.com", "used"]]);
    expect(asGrandma[0].link).toBeNull();
    expect(await listInvites(mom.id, familyId)).toEqual([]);
  });

  it("an inviter gets the link of their own invite once it is approved", async () => {
    const { mom, grandma, familyId } = await setup();
    const pending = await createInvite(grandma.id, familyId, { email: "aunt@example.com", role: "MEMBER" });
    await approveInvite(mom.id, familyId, pending.id);
    const [invite] = await listInvites(grandma.id, familyId);
    expect(invite.state).toBe("open");
    expect(invite.link).toMatch(/\/invite\/[A-Za-z0-9_-]{32}$/);
  });

  it("guardians see open invites of any age, and closed ones from the last 30 days", async () => {
    const { mom, grandma, familyId } = await setup();
    const old = new Date(Date.now() - 40 * DAY);
    const oldPending = await createInvite(grandma.id, familyId, { email: "old@example.com", role: "MEMBER" });
    const oldRevoked = await createInvite(mom.id, familyId, { email: "gone@example.com", role: "MEMBER" });
    await revokeInvite(mom.id, familyId, oldRevoked.id);
    const recentRevoked = await createInvite(mom.id, familyId, { email: "recent@example.com", role: "MEMBER" });
    await prisma.invite.updateMany({
      where: { id: { in: [oldPending.id, oldRevoked.id, recentRevoked.id] } },
      data: { createdAt: old, updatedAt: old },
    });
    await revokeInvite(mom.id, familyId, recentRevoked.id);

    const listed = await listInvites(mom.id, familyId);
    expect(listed.map((i) => i.email).sort()).toEqual(["old@example.com", "recent@example.com"]);
    expect(listed.filter((i) => i.state === "awaiting_approval")).toHaveLength(1);
  });

  it("a non-member gets not found from listInvites and approveInvite", async () => {
    const { grandma, familyId } = await setup();
    const pending = await createInvite(grandma.id, familyId, { email: "b@example.com", role: "MEMBER" });
    const stranger = await createTestUser("Stranger");
    await expect(listInvites(stranger.id, familyId)).rejects.toThrow(NotFoundError);
    await expect(approveInvite(stranger.id, familyId, pending.id)).rejects.toThrow(NotFoundError);
  });
});

async function userWithEmail(name: string, email: string, emailVerified = true) {
  return prisma.user.create({
    data: { id: `u-${name}-${Math.random().toString(36).slice(2)}`, name, email, emailVerified },
  });
}

async function activeInvite(
  mom: { id: string },
  familyId: string,
  opts: { role?: "MEMBER" | "GUARDIAN"; childIds?: string[] } = {},
) {
  const invite = await createInvite(mom.id, familyId, {
    email: "aunt@example.com",
    role: opts.role ?? "MEMBER",
    visibility: opts.childIds ? { childAccess: "SELECTED", childIds: opts.childIds } : undefined,
  });
  const token = invite.link!.split("/invite/")[1];
  return { invite, token };
}

const WRONG_EMAIL = "This invite was sent to a•••@example.com. Sign in with that email to accept it.";

describe("getInviteByToken", () => {
  it("returns family, inviter, masked email and state", async () => {
    const { mom, familyId } = await setup();
    const { token } = await activeInvite(mom, familyId);
    expect(await getInviteByToken(token)).toEqual({
      familyName: "Test Family",
      invitedByName: "Mom",
      maskedEmail: "a•••@example.com",
      state: "open",
    });
  });

  it("unknown or empty tokens are not found", async () => {
    await expect(getInviteByToken("nope")).rejects.toThrow(NotFoundError);
    await expect(getInviteByToken("")).rejects.toThrow(NotFoundError);
  });
});

describe("acceptInvite", () => {
  it("creates the membership with the invite's role and visibility", async () => {
    const { mom, familyId, childIds } = await setup();
    const { token } = await activeInvite(mom, familyId, { childIds: [childIds.Maya] });
    const aunt = await userWithEmail("Aunt", "aunt@example.com");

    expect(await acceptInvite(aunt.id, token)).toEqual({ ok: true, familyId });
    const actor = await getActor(aunt.id, familyId);
    expect(actor.role).toBe("MEMBER");
    expect(actor.childAccess).toBe("SELECTED");
    expect(actor.visibleChildIds).toEqual([childIds.Maya]);
    const row = await prisma.invite.findFirstOrThrow({ where: { token } });
    expect(row.status).toBe("ACCEPTED");
    expect(row.acceptedById).toBe(aunt.id);
  });

  it("a GUARDIAN invite gives ALL access with no child rows", async () => {
    const { mom, familyId, childIds } = await setup();
    const { token } = await activeInvite(mom, familyId, { role: "GUARDIAN", childIds: [childIds.Maya] });
    const co = await userWithEmail("Co", "aunt@example.com");
    await acceptInvite(co.id, token);
    const actor = await getActor(co.id, familyId);
    expect(actor.role).toBe("GUARDIAN");
    expect(actor.childAccess).toBe("ALL");
    expect(actor.visibleChildIds).toEqual([]);
  });

  it("email match ignores case", async () => {
    const { mom, familyId } = await setup();
    const { token } = await activeInvite(mom, familyId);
    const aunt = await userWithEmail("Aunt", "Aunt@Example.com");
    expect(await acceptInvite(aunt.id, token)).toEqual({ ok: true, familyId });
  });

  it("wrong email is refused", async () => {
    const { mom, familyId } = await setup();
    const { token } = await activeInvite(mom, familyId);
    const other = await userWithEmail("Other", "other@example.com");
    expect(await acceptInvite(other.id, token)).toEqual({ ok: false, reason: "wrong_email", message: WRONG_EMAIL });
    expect(await prisma.membership.count({ where: { userId: other.id } })).toBe(0);
    expect((await prisma.invite.findFirstOrThrow({ where: { token } })).status).toBe("ACTIVE");
  });

  it("unverified email is refused", async () => {
    const { mom, familyId } = await setup();
    const { token } = await activeInvite(mom, familyId);
    const aunt = await userWithEmail("Aunt", "aunt@example.com", false);
    expect(await acceptInvite(aunt.id, token)).toEqual({ ok: false, reason: "wrong_email", message: WRONG_EMAIL });
    expect(await prisma.membership.count({ where: { userId: aunt.id } })).toBe(0);
  });

  it("unknown token is not found", async () => {
    const aunt = await userWithEmail("Aunt", "aunt@example.com");
    await expect(acceptInvite(aunt.id, "nope")).rejects.toThrow(NotFoundError);
  });

  it("expired invite", async () => {
    const { mom, familyId } = await setup();
    const { token } = await activeInvite(mom, familyId);
    await prisma.invite.update({ where: { token }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const aunt = await userWithEmail("Aunt", "aunt@example.com");
    expect(await acceptInvite(aunt.id, token)).toEqual({
      ok: false,
      reason: "state",
      message: "This invite has expired. Ask Mom for a new one.",
    });
    expect(await prisma.membership.count({ where: { userId: aunt.id } })).toBe(0);
  });

  it("revoked and declined invites", async () => {
    const { mom, grandma, familyId } = await setup();
    const aunt = await userWithEmail("Aunt", "aunt@example.com");
    const { invite, token } = await activeInvite(mom, familyId);
    await revokeInvite(mom.id, familyId, invite.id);
    expect(await acceptInvite(aunt.id, token)).toEqual({
      ok: false,
      reason: "state",
      message: "This invite is no longer valid.",
    });

    const pending = await createInvite(grandma.id, familyId, { email: "aunt@example.com", role: "MEMBER" });
    await declineInvite(mom.id, familyId, pending.id);
    const row = await prisma.invite.findUniqueOrThrow({ where: { id: pending.id } });
    expect(await acceptInvite(aunt.id, row.token)).toEqual({
      ok: false,
      reason: "state",
      message: "This invite is no longer valid.",
    });
  });

  it("pending approval", async () => {
    const { grandma, familyId } = await setup();
    const pending = await createInvite(grandma.id, familyId, { email: "aunt@example.com", role: "MEMBER" });
    const row = await prisma.invite.findUniqueOrThrow({ where: { id: pending.id } });
    const aunt = await userWithEmail("Aunt", "aunt@example.com");
    expect(await acceptInvite(aunt.id, row.token)).toEqual({
      ok: false,
      reason: "state",
      message: "This invite is waiting for a guardian to approve it.",
    });
  });

  it("used by someone else is refused; the same user reopening is ok", async () => {
    const { mom, familyId } = await setup();
    const { token } = await activeInvite(mom, familyId);
    const aunt = await userWithEmail("Aunt", "aunt@example.com");
    await acceptInvite(aunt.id, token);

    expect(await acceptInvite(aunt.id, token)).toEqual({ ok: true, familyId });
    const other = await userWithEmail("Other", "other@example.com");
    expect(await acceptInvite(other.id, token)).toEqual({
      ok: false,
      reason: "state",
      message: "This invite has already been used.",
    });
  });

  it("the same user reopening after being removed from the family is refused", async () => {
    const { mom, familyId } = await setup();
    const { token } = await activeInvite(mom, familyId);
    const aunt = await userWithEmail("Aunt", "aunt@example.com");
    await acceptInvite(aunt.id, token);
    await prisma.membership.delete({ where: { familyId_userId: { familyId, userId: aunt.id } } });

    expect(await acceptInvite(aunt.id, token)).toEqual({
      ok: false,
      reason: "state",
      message: "This invite has already been used.",
    });
  });

  it("an existing member is left unchanged and the invite is marked accepted", async () => {
    const { mom, ben, familyId } = await setup();
    const { token } = await activeInvite(mom, familyId, { role: "GUARDIAN" });
    await prisma.user.update({ where: { id: ben.id }, data: { email: "aunt@example.com" } });

    expect(await acceptInvite(ben.id, token)).toEqual({ ok: true, familyId });
    const row = await prisma.invite.findFirstOrThrow({ where: { token } });
    expect(row.status).toBe("ACCEPTED");
    expect(row.acceptedById).toBe(ben.id);
    expect(await prisma.membership.count({ where: { familyId, userId: ben.id } })).toBe(1);
    expect((await getActor(ben.id, familyId)).role).toBe("MEMBER");
  });

  it("a child deleted after the invite is skipped", async () => {
    const { mom, familyId, childIds } = await setup();
    const { token } = await activeInvite(mom, familyId, { childIds: [childIds.Maya, childIds.Leo] });
    await prisma.child.delete({ where: { id: childIds.Leo } });
    const aunt = await userWithEmail("Aunt", "aunt@example.com");
    expect(await acceptInvite(aunt.id, token)).toEqual({ ok: true, familyId });
    expect((await getActor(aunt.id, familyId)).visibleChildIds).toEqual([childIds.Maya]);
  });
});

describe("getInviteViewerStatus", () => {
  it("says whether the viewer is already a member and whether their verified email matches", async () => {
    const { mom, ben, familyId } = await setup();
    const { token } = await activeInvite(mom, familyId);
    const aunt = await userWithEmail("Aunt", "Aunt@Example.com");
    const unverified = await userWithEmail("Unverified", "aunt@example.com", false);

    expect(await getInviteViewerStatus(aunt.id, token)).toEqual({ familyId, member: false, emailMatches: true });
    expect(await getInviteViewerStatus(ben.id, token)).toEqual({ familyId, member: true, emailMatches: false });
    expect(await getInviteViewerStatus(unverified.id, token)).toEqual({
      familyId,
      member: false,
      emailMatches: false,
    });
    // Read-only: nothing was accepted.
    expect((await prisma.invite.findUniqueOrThrow({ where: { token } })).status).toBe("ACTIVE");
  });

  it("unknown or empty tokens are not found", async () => {
    const aunt = await userWithEmail("Aunt", "aunt@example.com");
    await expect(getInviteViewerStatus(aunt.id, "nope")).rejects.toThrow(NotFoundError);
    await expect(getInviteViewerStatus(aunt.id, "")).rejects.toThrow(NotFoundError);
  });
});
