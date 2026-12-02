import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { sendEmail } from "@/server/email";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import {
  approveInvite,
  createInvite,
  declineInvite,
  listInvites,
  revokeInvite,
} from "@/server/invites";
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
    spy.mockRestore();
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
    spy.mockRestore();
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

  it("a non-member gets not found from listInvites and approveInvite", async () => {
    const { grandma, familyId } = await setup();
    const pending = await createInvite(grandma.id, familyId, { email: "b@example.com", role: "MEMBER" });
    const stranger = await createTestUser("Stranger");
    await expect(listInvites(stranger.id, familyId)).rejects.toThrow(NotFoundError);
    await expect(approveInvite(stranger.id, familyId, pending.id)).rejects.toThrow(NotFoundError);
  });
});
