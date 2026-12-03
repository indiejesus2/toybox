import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { getActor, getFamilyView } from "@/server/families";
import { addItem, deleteItem, getChildView, markGiven } from "@/server/items";
import {
  changeRole,
  leaveFamily,
  listMembers,
  removeMember,
  setChildVisibility,
} from "@/server/members";
import { createTestFamily, createTestUser } from "@/test/factories";
import { resetDb } from "@/test/setup-db";

vi.mock("@/server/email", () => ({ sendEmail: vi.fn(async () => {}) }));

beforeEach(resetDb);
afterEach(() => {
  vi.restoreAllMocks();
});

const GUARDIAN_MESSAGE = "A family needs at least one guardian. Make someone else a guardian first.";

async function setup() {
  const mom = await createTestUser("Mom");
  const grandma = await createTestUser("Grandma");
  const ben = await createTestUser("Ben");
  const friend = await createTestUser("Friend");
  const { familyId, childIds } = await createTestFamily({
    guardian: mom,
    childNames: ["Maya", "Leo"],
    members: [
      { user: grandma, role: "INVITER" },
      { user: ben, role: "MEMBER", childAccess: "ALL" },
      { user: friend, role: "MEMBER", childAccess: "SELECTED", visibleChildNames: ["Maya"] },
    ],
  });
  return { mom, grandma, ben, friend, familyId, maya: childIds.Maya, leo: childIds.Leo };
}

type Setup = Awaited<ReturnType<typeof setup>>;

async function membershipId(s: Setup, userId: string) {
  const m = await prisma.membership.findUniqueOrThrow({
    where: { familyId_userId: { familyId: s.familyId, userId } },
  });
  return m.id;
}

async function plan(userId: string, familyId: string, childId: string, name: string) {
  const r = await addItem(userId, familyId, childId, { name, status: "PLANNED" }, { confirmDuplicate: false });
  if (!r.ok) throw new Error("unexpected duplicate");
  return r.id;
}

async function invite(
  familyId: string,
  by: { id: string; name: string },
  email: string,
  opts: { role?: "MEMBER" | "INVITER" | "GUARDIAN"; status?: "PENDING_APPROVAL" | "ACTIVE" | "ACCEPTED" } = {},
) {
  const status = opts.status ?? "ACTIVE";
  const row = await prisma.invite.create({
    data: {
      familyId,
      email,
      role: opts.role ?? "MEMBER",
      status,
      token: `t-${Math.random().toString(36).slice(2)}`,
      invitedById: by.id,
      invitedByName: by.name,
      expiresAt: status === "PENDING_APPROVAL" ? null : new Date(Date.now() + 86_400_000),
    },
  });
  return row.id;
}

async function statuses(ids: Record<string, string>) {
  const rows = await prisma.invite.findMany({ where: { id: { in: Object.values(ids) } } });
  return Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, rows.find((r) => r.id === id)!.status]));
}

describe("members", () => {
  it("members see names and roles, guardians also see contact details", async () => {
    const s = await setup();
    const asBen = await listMembers(s.ben.id, s.familyId);
    expect(asBen.map((m) => [m.name, m.role])).toEqual([
      ["Mom", "GUARDIAN"],
      ["Grandma", "INVITER"],
      ["Ben", "MEMBER"],
      ["Friend", "MEMBER"],
    ]);
    expect(asBen.every((m) => m.email === null && m.phone === null)).toBe(true);
    expect(asBen.find((m) => m.isYou)?.name).toBe("Ben");

    const asMom = await listMembers(s.mom.id, s.familyId);
    expect(asMom.find((m) => m.name === "Ben")?.email).toBe(s.ben.email);
    const friend = asMom.find((m) => m.name === "Friend")!;
    expect(friend).toMatchObject({ childAccess: "SELECTED", visibleChildIds: [s.maya] });
    // Who sees which child is for guardians only.
    expect(asBen.every((m) => m.childAccess === null && m.visibleChildIds === null)).toBe(true);
    expect(asBen[0]).not.toHaveProperty("userId");
    await expect(listMembers((await createTestUser()).id, s.familyId)).rejects.toThrow(NotFoundError);
  });

  it("guardian changes roles; member cannot", async () => {
    const s = await setup();
    await changeRole(s.mom.id, s.familyId, await membershipId(s, s.ben.id), "INVITER");
    expect((await getActor(s.ben.id, s.familyId)).role).toBe("INVITER");
    await expect(
      changeRole(s.ben.id, s.familyId, await membershipId(s, s.friend.id), "INVITER"),
    ).rejects.toThrow(ForbiddenError);
  });

  it("promoting to guardian grants every child", async () => {
    const s = await setup();
    await changeRole(s.mom.id, s.familyId, await membershipId(s, s.friend.id), "GUARDIAN");
    expect(await getActor(s.friend.id, s.familyId)).toMatchObject({
      role: "GUARDIAN",
      childAccess: "ALL",
      visibleChildIds: [],
    });
  });

  it("last guardian cannot demote themselves or leave", async () => {
    const s = await setup();
    const momId = await membershipId(s, s.mom.id);
    await expect(changeRole(s.mom.id, s.familyId, momId, "MEMBER")).rejects.toThrow(GUARDIAN_MESSAGE);
    await expect(leaveFamily(s.mom.id, s.familyId)).rejects.toThrow(ValidationError);
    expect((await getActor(s.mom.id, s.familyId)).role).toBe("GUARDIAN");

    await changeRole(s.mom.id, s.familyId, await membershipId(s, s.grandma.id), "GUARDIAN");
    await leaveFamily(s.mom.id, s.familyId);
    await expect(getActor(s.mom.id, s.familyId)).rejects.toThrow(NotFoundError);
  });

  it("sole guardian cannot remove themselves", async () => {
    const s = await setup();
    await expect(removeMember(s.mom.id, s.familyId, await membershipId(s, s.mom.id))).rejects.toThrow(
      GUARDIAN_MESSAGE,
    );
  });

  it("non-guardians cannot remove themselves through removeMember", async () => {
    const s = await setup();
    await expect(removeMember(s.ben.id, s.familyId, await membershipId(s, s.ben.id))).rejects.toThrow(
      ForbiddenError,
    );
  });

  it("a guardian can remove another guardian while one remains", async () => {
    const s = await setup();
    const grandmaId = await membershipId(s, s.grandma.id);
    await changeRole(s.mom.id, s.familyId, grandmaId, "GUARDIAN");
    await removeMember(s.mom.id, s.familyId, grandmaId);
    expect((await getActor(s.mom.id, s.familyId)).role).toBe("GUARDIAN");
    await expect(getActor(s.grandma.id, s.familyId)).rejects.toThrow(NotFoundError);
  });

  it("set visibility narrows and widens", async () => {
    const s = await setup();
    const benId = await membershipId(s, s.ben.id);
    await setChildVisibility(s.mom.id, s.familyId, benId, { childAccess: "SELECTED", childIds: [s.leo] });
    expect(await getActor(s.ben.id, s.familyId)).toMatchObject({
      childAccess: "SELECTED",
      visibleChildIds: [s.leo],
    });
    await setChildVisibility(s.mom.id, s.familyId, benId, { childAccess: "ALL", childIds: [s.leo] });
    expect(await getActor(s.ben.id, s.familyId)).toMatchObject({ childAccess: "ALL", visibleChildIds: [] });
    expect(await prisma.membershipChild.count({ where: { membershipId: benId } })).toBe(0);

    await expect(
      setChildVisibility(s.mom.id, s.familyId, await membershipId(s, s.mom.id), {
        childAccess: "SELECTED",
        childIds: [s.leo],
      }),
    ).rejects.toThrow("Guardians always see every child.");
    await expect(
      setChildVisibility(s.ben.id, s.familyId, benId, { childAccess: "ALL", childIds: [] }),
    ).rejects.toThrow(ForbiddenError);
    const other = await createTestFamily({ guardian: await createTestUser(), childNames: ["Zed"] });
    await expect(
      setChildVisibility(s.mom.id, s.familyId, benId, {
        childAccess: "SELECTED",
        childIds: [other.childIds.Zed],
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("narrowed member keeps their gift but loses access to it", async () => {
    const s = await setup();
    const itemId = await plan(s.ben.id, s.familyId, s.maya, "Train");
    await setChildVisibility(s.mom.id, s.familyId, await membershipId(s, s.ben.id), {
      childAccess: "SELECTED",
      childIds: [s.leo],
    });
    await expect(getChildView(s.ben.id, s.familyId, s.maya)).rejects.toThrow(NotFoundError);

    const view = await getChildView(s.mom.id, s.familyId, s.maya);
    expect(view.planned[0]).toMatchObject({ id: itemId, fromName: "Ben", fromFormer: false });

    const dup = await addItem(
      s.friend.id,
      s.familyId,
      s.maya,
      { name: "Train", status: "PLANNED" },
      { confirmDuplicate: false },
    );
    expect(dup).toEqual({ ok: false, duplicates: ["Ben is already planning “Train”."] });

    await markGiven(s.mom.id, s.familyId, itemId);
    expect((await prisma.item.findUniqueOrThrow({ where: { id: itemId } })).status).toBe("GIVEN_PENDING");
    await deleteItem(s.mom.id, s.familyId, itemId);
    expect(await prisma.item.count({ where: { id: itemId } })).toBe(0);
  });

  it("removing a member keeps their gifts as former member", async () => {
    const s = await setup();
    const itemId = await plan(s.ben.id, s.familyId, s.maya, "Train");
    const other = await createTestFamily({ guardian: s.mom, childNames: ["Zed"] });
    const otherItem = await plan(s.mom.id, other.familyId, other.childIds.Zed, "Elsewhere");
    await prisma.item.update({ where: { id: otherItem }, data: { fromUserId: s.ben.id, fromName: "Ben" } });

    await removeMember(s.mom.id, s.familyId, await membershipId(s, s.ben.id));

    const item = await prisma.item.findUniqueOrThrow({ where: { id: itemId } });
    expect(item).toMatchObject({ fromUserId: null, fromName: "Ben" });
    const view = await getChildView(s.mom.id, s.familyId, s.maya);
    expect(view.planned[0]).toMatchObject({ fromName: "Ben", fromFormer: true, isMine: false });
    await expect(getFamilyView(s.ben.id, s.familyId)).rejects.toThrow(NotFoundError);
    // Other families are untouched.
    expect((await prisma.item.findUniqueOrThrow({ where: { id: otherItem } })).fromUserId).toBe(s.ben.id);
  });

  it("leaving works the same", async () => {
    const s = await setup();
    const friendMembership = await membershipId(s, s.friend.id);
    const itemId = await plan(s.friend.id, s.familyId, s.maya, "Puzzle");
    await leaveFamily(s.friend.id, s.familyId);
    expect(await prisma.membership.count({ where: { id: friendMembership } })).toBe(0);
    expect(await prisma.membershipChild.count({ where: { membershipId: friendMembership } })).toBe(0);
    expect(await prisma.item.findUniqueOrThrow({ where: { id: itemId } })).toMatchObject({
      fromUserId: null,
      fromName: "Friend",
    });
  });

  it("membership from another family is not found", async () => {
    const s = await setup();
    const otherMom = await createTestUser("Other Mom");
    const other = await createTestFamily({ guardian: otherMom, childNames: ["Zed"] });
    const foreign = (
      await prisma.membership.findUniqueOrThrow({
        where: { familyId_userId: { familyId: other.familyId, userId: otherMom.id } },
      })
    ).id;
    await expect(changeRole(s.mom.id, s.familyId, foreign, "MEMBER")).rejects.toThrow(NotFoundError);
    await expect(
      setChildVisibility(s.mom.id, s.familyId, foreign, { childAccess: "ALL", childIds: [] }),
    ).rejects.toThrow(NotFoundError);
    await expect(removeMember(s.mom.id, s.familyId, foreign)).rejects.toThrow(NotFoundError);
    expect(await prisma.membership.count({ where: { id: foreign } })).toBe(1);
  });

  it("removing someone revokes their open invites in this family only", async () => {
    const s = await setup();
    const grandmaId = await membershipId(s, s.grandma.id);
    await changeRole(s.mom.id, s.familyId, grandmaId, "GUARDIAN");
    const other = await createTestFamily({ guardian: s.grandma });
    const ids = {
      active: await invite(s.familyId, s.grandma, "a@example.com", { role: "GUARDIAN" }),
      pending: await invite(s.familyId, s.grandma, "b@example.com", { status: "PENDING_APPROVAL" }),
      accepted: await invite(s.familyId, s.grandma, "c@example.com", { status: "ACCEPTED" }),
      momsOwn: await invite(s.familyId, s.mom, "d@example.com"),
      otherFamily: await invite(other.familyId, s.grandma, "e@example.com"),
    };

    await removeMember(s.mom.id, s.familyId, grandmaId);

    expect(await statuses(ids)).toEqual({
      active: "REVOKED",
      pending: "REVOKED",
      accepted: "ACCEPTED",
      momsOwn: "ACTIVE",
      otherFamily: "ACTIVE",
    });
  });

  it("leaving revokes your open invites", async () => {
    const s = await setup();
    const ids = {
      pending: await invite(s.familyId, s.grandma, "b@example.com", { status: "PENDING_APPROVAL" }),
      active: await invite(s.familyId, s.grandma, "c@example.com"),
      momsOwn: await invite(s.familyId, s.mom, "d@example.com"),
    };
    await leaveFamily(s.grandma.id, s.familyId);
    expect(await statuses(ids)).toEqual({ pending: "REVOKED", active: "REVOKED", momsOwn: "ACTIVE" });
  });

  it("a guardian demoted to inviter keeps only their open member invites", async () => {
    const s = await setup();
    const grandmaId = await membershipId(s, s.grandma.id);
    await changeRole(s.mom.id, s.familyId, grandmaId, "GUARDIAN");
    const ids = {
      member: await invite(s.familyId, s.grandma, "a@example.com"),
      inviter: await invite(s.familyId, s.grandma, "b@example.com", { role: "INVITER" }),
      guardian: await invite(s.familyId, s.grandma, "c@example.com", { role: "GUARDIAN" }),
      momsOwn: await invite(s.familyId, s.mom, "d@example.com", { role: "GUARDIAN" }),
    };
    await changeRole(s.mom.id, s.familyId, grandmaId, "INVITER");
    expect(await statuses(ids)).toEqual({
      member: "ACTIVE",
      inviter: "REVOKED",
      guardian: "REVOKED",
      momsOwn: "ACTIVE",
    });
  });

  it("someone demoted to member loses all their open invites", async () => {
    const s = await setup();
    const grandmaId = await membershipId(s, s.grandma.id);
    await changeRole(s.mom.id, s.familyId, grandmaId, "GUARDIAN");
    const ids = {
      member: await invite(s.familyId, s.grandma, "a@example.com"),
      guardian: await invite(s.familyId, s.grandma, "b@example.com", { role: "GUARDIAN" }),
      accepted: await invite(s.familyId, s.grandma, "c@example.com", { status: "ACCEPTED" }),
    };
    await changeRole(s.mom.id, s.familyId, grandmaId, "MEMBER");
    expect(await statuses(ids)).toEqual({ member: "REVOKED", guardian: "REVOKED", accepted: "ACCEPTED" });

    // An inviter made a member can't invite any more either.
    const benId = await membershipId(s, s.ben.id);
    await changeRole(s.mom.id, s.familyId, benId, "INVITER");
    const pending = await invite(s.familyId, s.ben, "e@example.com", { status: "PENDING_APPROVAL" });
    await changeRole(s.mom.id, s.familyId, benId, "MEMBER");
    expect(await statuses({ pending })).toEqual({ pending: "REVOKED" });
  });

  it("two guardians demoting each other at once leaves exactly one guardian", async () => {
    const s = await setup();
    const momId = await membershipId(s, s.mom.id);
    const grandmaId = await membershipId(s, s.grandma.id);
    await changeRole(s.mom.id, s.familyId, grandmaId, "GUARDIAN");

    const results = await Promise.allSettled([
      changeRole(s.mom.id, s.familyId, grandmaId, "MEMBER"),
      changeRole(s.grandma.id, s.familyId, momId, "MEMBER"),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [rejected] = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toBeDefined();
    const reason = rejected.reason as Error;
    expect(reason instanceof ConflictError || reason.message === GUARDIAN_MESSAGE).toBe(true);
    expect(await prisma.membership.count({ where: { familyId: s.familyId, role: "GUARDIAN" } })).toBe(1);
  });

  it("when both demotions read the guardian count before either writes, the loser gets a conflict", async (ctx) => {
    // `prisma dev` (PGlite) serves one connection at a time, so two transactions can't overlap there;
    // run against a real Postgres to exercise this (TEST_DATABASE_URL=postgres://… npm test).
    const [{ version }] = await prisma.$queryRaw<Array<{ version: string }>>`SELECT version()`;
    if (version.includes("PGlite")) ctx.skip();

    const s = await setup();
    const momId = await membershipId(s, s.mom.id);
    const grandmaId = await membershipId(s, s.grandma.id);
    await changeRole(s.mom.id, s.familyId, grandmaId, "GUARDIAN");

    // Hold each transaction's role update until both have counted the guardians.
    let arrived = 0;
    let release!: () => void;
    const bothCounted = new Promise<void>((resolve) => (release = resolve));
    const realTransaction = prisma.$transaction.bind(prisma) as (...args: unknown[]) => Promise<unknown>;
    vi.spyOn(prisma, "$transaction").mockImplementation(((fn: unknown, options: unknown) => {
      if (typeof fn !== "function") return realTransaction(fn, options);
      return realTransaction(
        (tx: typeof prisma) =>
          fn(
            new Proxy(tx, {
              get(target, key) {
                const value = Reflect.get(target, key);
                if (key !== "membership") return value;
                return new Proxy(value, {
                  get(model, method) {
                    const real = Reflect.get(model, method);
                    if (method !== "update") return real;
                    return async (args: unknown) => {
                      if (++arrived === 2) release();
                      await bothCounted;
                      return real.call(model, args);
                    };
                  },
                });
              },
            }),
          ),
        options,
      );
    }) as never);

    const results = await Promise.allSettled([
      changeRole(s.mom.id, s.familyId, grandmaId, "MEMBER"),
      changeRole(s.grandma.id, s.familyId, momId, "MEMBER"),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [rejected] = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected.reason).toBeInstanceOf(ConflictError);
    expect(await prisma.membership.count({ where: { familyId: s.familyId, role: "GUARDIAN" } })).toBe(1);
  });
});
