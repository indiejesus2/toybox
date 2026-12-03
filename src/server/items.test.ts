import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import {
  addItem,
  confirmGiven,
  deleteItem,
  getChildView,
  listPendingConfirmations,
  markGiven,
  rejectGiven,
  updateItem,
} from "@/server/items";
import { createTestFamily, createTestUser } from "@/test/factories";
import { resetDb } from "@/test/setup-db";

vi.mock("@/server/email", () => ({ sendEmail: vi.fn(async () => {}) }));

beforeEach(resetDb);

async function setup() {
  const mom = await createTestUser("Mom");
  const ben = await createTestUser("Uncle Ben");
  const friend = await createTestUser("Friend");
  const { familyId, childIds } = await createTestFamily({
    guardian: mom,
    childNames: ["Maya", "Leo"],
    members: [
      { user: ben, role: "MEMBER", childAccess: "ALL" },
      { user: friend, role: "MEMBER", childAccess: "SELECTED", visibleChildNames: ["Maya"] },
    ],
  });
  return { mom, ben, friend, familyId, maya: childIds.Maya, leo: childIds.Leo };
}

const once = { confirmDuplicate: false };

async function plan(userId: string, familyId: string, childId: string, name: string) {
  const r = await addItem(userId, familyId, childId, { name, status: "PLANNED" }, once);
  if (!r.ok) throw new Error("unexpected duplicate");
  return r.id;
}

describe("items", () => {
  it("member plans a gift and it records their name", async () => {
    const s = await setup();
    await plan(s.ben.id, s.familyId, s.maya, "Train");
    const benView = await getChildView(s.ben.id, s.familyId, s.maya);
    expect(benView.planned[0]).toMatchObject({ name: "Train", fromName: "Uncle Ben", isMine: true });
    const momView = await getChildView(s.mom.id, s.familyId, s.maya);
    expect(momView.planned[0].isMine).toBe(false);
  });

  it("member cannot add a Has item", async () => {
    const s = await setup();
    await expect(addItem(s.ben.id, s.familyId, s.maya, { name: "x", status: "HAS" }, once)).rejects.toThrow(
      ForbiddenError,
    );
  });

  it("guardian Has items have no planner", async () => {
    const s = await setup();
    await addItem(s.mom.id, s.familyId, s.maya, { name: "Ball", status: "HAS" }, once);
    const view = await getChildView(s.mom.id, s.familyId, s.maya);
    expect(view.has[0]).toMatchObject({ fromName: null, isMine: false, canEdit: true });
  });

  it("fromFormer is false for current planners and guardian Has items", async () => {
    const s = await setup();
    await plan(s.ben.id, s.familyId, s.maya, "Train");
    await addItem(s.mom.id, s.familyId, s.maya, { name: "Ball", status: "HAS" }, once);
    const view = await getChildView(s.mom.id, s.familyId, s.maya);
    expect(view.planned[0].fromFormer).toBe(false);
    expect(view.has[0].fromFormer).toBe(false);
  });

  it("link is validated", async () => {
    const s = await setup();
    await expect(
      addItem(s.mom.id, s.familyId, s.maya, { name: "x", url: "javascript:alert(1)", status: "HAS" }, once),
    ).rejects.toThrow(ValidationError);
    const r = await addItem(s.mom.id, s.familyId, s.maya, { name: "y", url: "", status: "HAS" }, once);
    expect(r.ok).toBe(true);
    const view = await getChildView(s.mom.id, s.familyId, s.maya);
    expect(view.has[0].url).toBeNull();
  });

  it("category is validated", async () => {
    const s = await setup();
    await expect(
      addItem(s.mom.id, s.familyId, s.maya, { name: "x", category: "NOPE", status: "HAS" }, once),
    ).rejects.toThrow("Category is not valid");
    await addItem(s.mom.id, s.familyId, s.maya, { name: "x", category: "BOOK", status: "HAS" }, once);
    await addItem(s.mom.id, s.familyId, s.maya, { name: "z", category: "", status: "HAS" }, once);
    const view = await getChildView(s.mom.id, s.familyId, s.maya);
    expect(view.has.map((i) => i.category)).toEqual(["BOOK", null]);
  });

  it("item name over 200 chars rejected", async () => {
    const s = await setup();
    await expect(
      addItem(s.mom.id, s.familyId, s.maya, { name: "a".repeat(201), status: "HAS" }, once),
    ).rejects.toThrow(ValidationError);
    await expect(
      addItem(s.mom.id, s.familyId, s.maya, { name: "ok", note: "a".repeat(1001), status: "HAS" }, once),
    ).rejects.toThrow(ValidationError);
  });

  it("duplicate by name warns and does not save", async () => {
    const s = await setup();
    await plan(s.ben.id, s.familyId, s.maya, "Wooden Train Set");
    const r = await addItem(s.mom.id, s.familyId, s.maya, { name: "wooden train set", status: "PLANNED" }, once);
    expect(r).toEqual({ ok: false, duplicates: ["Uncle Ben is already planning “Wooden Train Set”."] });
    expect(await prisma.item.count()).toBe(1);
    const again = await addItem(
      s.mom.id,
      s.familyId,
      s.maya,
      { name: "wooden train set", status: "PLANNED" },
      { confirmDuplicate: true },
    );
    expect(again.ok).toBe(true);
    expect(await prisma.item.count()).toBe(2);
  });

  async function amazonSetup() {
    const s = await setup();
    await addItem(
      s.mom.id,
      s.familyId,
      s.leo,
      { name: "Blocks", url: "https://amazon.com/dp/B07XYZ1234", status: "HAS" },
      once,
    );
    return s;
  }

  it("duplicate by Amazon link across siblings", async () => {
    const s = await amazonSetup();
    const r = await addItem(
      s.ben.id,
      s.familyId,
      s.maya,
      { name: "Building bricks", url: "https://www.amazon.com/x/dp/B07XYZ1234?tag=1", status: "PLANNED" },
      once,
    );
    expect(r).toEqual({ ok: false, duplicates: ["Leo already has “Blocks”."] });
  });

  it("hidden sibling match is anonymous", async () => {
    const s = await amazonSetup();
    const r = await addItem(
      s.friend.id,
      s.familyId,
      s.maya,
      { name: "Building bricks", url: "https://www.amazon.com/x/dp/B07XYZ1234?tag=1", status: "PLANNED" },
      once,
    );
    expect(r).toEqual({ ok: false, duplicates: ["Someone in this family already has something similar."] });
  });

  it("hidden child is not found", async () => {
    const s = await setup();
    await expect(getChildView(s.friend.id, s.familyId, s.leo)).rejects.toThrow(NotFoundError);
    await expect(addItem(s.friend.id, s.familyId, s.leo, { name: "x", status: "PLANNED" }, once)).rejects.toThrow(
      NotFoundError,
    );
  });

  it("child from another family is not found", async () => {
    const s = await setup();
    const other = await createTestUser("Other");
    const b = await createTestFamily({ guardian: other, childNames: ["Zed"] });
    await expect(getChildView(s.mom.id, s.familyId, b.childIds.Zed)).rejects.toThrow(NotFoundError);
  });

  it("give → confirm moves to Has", async () => {
    const s = await setup();
    const id = await plan(s.ben.id, s.familyId, s.maya, "Train");
    await markGiven(s.ben.id, s.familyId, id);
    const pending = await listPendingConfirmations(s.mom.id, s.familyId);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ id, childName: "Maya", canConfirm: true });
    expect(await listPendingConfirmations(s.ben.id, s.familyId)).toEqual([]);
    await confirmGiven(s.mom.id, s.familyId, id);
    const view = await getChildView(s.mom.id, s.familyId, s.maya);
    expect(view.has[0]).toMatchObject({ id, status: "HAS", fromName: "Uncle Ben" });
    expect(view.has[0].givenAt).toBeInstanceOf(Date);
    expect(view.planned).toEqual([]);
  });

  it("reject returns to Planned", async () => {
    const s = await setup();
    const id = await plan(s.ben.id, s.familyId, s.maya, "Train");
    await markGiven(s.ben.id, s.familyId, id);
    await rejectGiven(s.mom.id, s.familyId, id);
    const view = await getChildView(s.mom.id, s.familyId, s.maya);
    expect(view.planned[0]).toMatchObject({ id, status: "PLANNED" });
  });

  it("member cannot confirm", async () => {
    const s = await setup();
    const id = await plan(s.ben.id, s.familyId, s.maya, "Train");
    await markGiven(s.ben.id, s.familyId, id);
    await expect(confirmGiven(s.ben.id, s.familyId, id)).rejects.toThrow(ForbiddenError);
    await expect(rejectGiven(s.ben.id, s.familyId, id)).rejects.toThrow(ForbiddenError);
  });

  it("double confirm conflicts", async () => {
    const s = await setup();
    const id = await plan(s.ben.id, s.familyId, s.maya, "Train");
    await markGiven(s.ben.id, s.familyId, id);
    await confirmGiven(s.mom.id, s.familyId, id);
    await expect(confirmGiven(s.mom.id, s.familyId, id)).rejects.toThrow(ConflictError);
  });

  it("mark given on a deleted item is not found", async () => {
    const s = await setup();
    const id = await plan(s.ben.id, s.familyId, s.maya, "Train");
    await deleteItem(s.mom.id, s.familyId, id);
    await expect(markGiven(s.ben.id, s.familyId, id)).rejects.toThrow(NotFoundError);
  });

  it("member cannot edit another member's gift, can edit own, guardian deletes anyone's", async () => {
    const s = await setup();
    const other = await createTestUser("Aunt Sue");
    await prisma.membership.create({ data: { familyId: s.familyId, userId: other.id, role: "MEMBER", childAccess: "ALL" } });
    const id = await plan(other.id, s.familyId, s.maya, "Puzzle");
    await expect(updateItem(s.ben.id, s.familyId, id, { name: "Hacked" })).rejects.toThrow(ForbiddenError);
    await expect(deleteItem(s.ben.id, s.familyId, id)).rejects.toThrow(ForbiddenError);
    const own = await plan(s.ben.id, s.familyId, s.maya, "Kite");
    await updateItem(s.ben.id, s.familyId, own, { name: "Big Kite", url: "https://example.com/kite/" });
    const row = await prisma.item.findUniqueOrThrow({ where: { id: own } });
    expect(row).toMatchObject({ name: "Big Kite", urlKey: "example.com/kite" });
    await deleteItem(s.mom.id, s.familyId, own);
    expect(await prisma.item.count({ where: { id: own } })).toBe(0);
  });

  it("hidden item is not found for update, delete and mark", async () => {
    const s = await setup();
    const id = await plan(s.mom.id, s.familyId, s.leo, "Secret");
    await expect(updateItem(s.friend.id, s.familyId, id, { name: "x" })).rejects.toThrow(NotFoundError);
    await expect(deleteItem(s.friend.id, s.familyId, id)).rejects.toThrow(NotFoundError);
    await expect(markGiven(s.friend.id, s.familyId, id)).rejects.toThrow(NotFoundError);
  });

  it("a guardian of another family cannot touch this family's items through their own family id", async () => {
    const s = await setup();
    const planned = await plan(s.ben.id, s.familyId, s.maya, "Train");
    const pending = await plan(s.ben.id, s.familyId, s.maya, "Kite");
    await markGiven(s.ben.id, s.familyId, pending);
    const before = await prisma.item.findMany({ orderBy: { id: "asc" } });

    const otherGuardian = await createTestUser("Other Mom");
    const other = await createTestFamily({ guardian: otherGuardian, childNames: ["Zed"] });
    const b = other.familyId;
    const g = otherGuardian.id;

    await expect(updateItem(g, b, planned, { name: "Hacked" })).rejects.toThrow(NotFoundError);
    await expect(deleteItem(g, b, planned)).rejects.toThrow(NotFoundError);
    await expect(markGiven(g, b, planned)).rejects.toThrow(NotFoundError);
    await expect(confirmGiven(g, b, pending)).rejects.toThrow(NotFoundError);
    await expect(rejectGiven(g, b, pending)).rejects.toThrow(NotFoundError);
    await expect(addItem(g, b, s.maya, { name: "Sneaky", status: "HAS" }, once)).rejects.toThrow(NotFoundError);
    await expect(addItem(g, b, s.maya, { name: "Sneaky", status: "PLANNED" }, once)).rejects.toThrow(NotFoundError);

    expect(await prisma.item.findMany({ orderBy: { id: "asc" } })).toEqual(before);
  });

  it("markGiven is forbidden on another member's gift and on a Has item", async () => {
    const s = await setup();
    const sue = await createTestUser("Aunt Sue");
    await prisma.membership.create({ data: { familyId: s.familyId, userId: sue.id, role: "MEMBER", childAccess: "ALL" } });
    const theirs = await plan(sue.id, s.familyId, s.maya, "Puzzle");
    await expect(markGiven(s.ben.id, s.familyId, theirs)).rejects.toThrow(ForbiddenError);
    const r = await addItem(s.mom.id, s.familyId, s.maya, { name: "Ball", status: "HAS" }, once);
    if (!r.ok) throw new Error("unexpected duplicate");
    await expect(markGiven(s.ben.id, s.familyId, r.id)).rejects.toThrow(ForbiddenError);
  });

  it("stale transitions conflict", async () => {
    const s = await setup();
    const id = await plan(s.ben.id, s.familyId, s.maya, "Train");
    await markGiven(s.ben.id, s.familyId, id);
    await expect(markGiven(s.ben.id, s.familyId, id)).rejects.toThrow(ConflictError);
    await expect(markGiven(s.ben.id, s.familyId, id)).rejects.toThrow(
      "This item was just changed by someone else. Refresh to see the latest.",
    );
    await rejectGiven(s.mom.id, s.familyId, id);
    await expect(rejectGiven(s.mom.id, s.familyId, id)).rejects.toThrow(ConflictError);
  });

  it("member cannot delete or edit their gift once it is confirmed", async () => {
    const s = await setup();
    const id = await plan(s.ben.id, s.familyId, s.maya, "Train");
    await markGiven(s.ben.id, s.familyId, id);
    await confirmGiven(s.mom.id, s.familyId, id);
    await expect(deleteItem(s.ben.id, s.familyId, id)).rejects.toThrow(ForbiddenError);
    await expect(updateItem(s.ben.id, s.familyId, id, { name: "x" })).rejects.toThrow(ForbiddenError);
    expect(await prisma.item.count({ where: { id } })).toBe(1);
  });
});
