import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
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

beforeEach(resetDb);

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
});
