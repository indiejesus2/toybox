import { describe, expect, it } from "vitest";
import {
  canAddHasItem,
  canConfirmGiven,
  canEditItem,
  canManageChildren,
  canMarkGiven,
  canPlanGift,
  canViewChild,
  type Actor,
  type ItemRef,
} from "./permissions";

function actor(overrides: Partial<Actor> = {}): Actor {
  return {
    userId: "u1",
    familyId: "f1",
    role: "MEMBER",
    childAccess: "ALL",
    visibleChildIds: [],
    ...overrides,
  };
}

function item(overrides: Partial<ItemRef> = {}): ItemRef {
  return { childId: "c1", status: "PLANNED", fromUserId: "u1", ...overrides };
}

describe("permissions", () => {
  it("guardian with SELECTED access still sees every child", () => {
    const a = actor({ role: "GUARDIAN", childAccess: "SELECTED", visibleChildIds: [] });
    expect(canViewChild(a, "c9")).toBe(true);
  });

  it("SELECTED member sees only listed children", () => {
    const a = actor({ childAccess: "SELECTED", visibleChildIds: ["c1"] });
    expect(canViewChild(a, "c1")).toBe(true);
    expect(canViewChild(a, "c2")).toBe(false);
  });

  it("only guardians manage children and add Has items", () => {
    for (const fn of [canManageChildren, (a: Actor) => canAddHasItem(a, "c1")]) {
      expect(fn(actor({ role: "MEMBER" }))).toBe(false);
      expect(fn(actor({ role: "INVITER" }))).toBe(false);
      expect(fn(actor({ role: "GUARDIAN" }))).toBe(true);
    }
  });

  it("member plans gifts only for visible children", () => {
    const a = actor({ childAccess: "SELECTED", visibleChildIds: ["c1"] });
    expect(canPlanGift(a, "c1")).toBe(true);
    expect(canPlanGift(a, "c2")).toBe(false);
  });

  it("member edits own planned gift but not others' or Has items", () => {
    const a = actor();
    expect(canEditItem(a, item())).toBe(true);
    expect(canEditItem(a, item({ fromUserId: "u2" }))).toBe(false);
    expect(canEditItem(a, item({ status: "GIVEN_PENDING" }))).toBe(false);
    expect(canEditItem(a, item({ status: "HAS", fromUserId: null }))).toBe(false);
  });

  it("member cannot edit own gift on a child they can no longer see", () => {
    const a = actor({ childAccess: "SELECTED", visibleChildIds: ["c2"] });
    expect(canEditItem(a, item({ childId: "c1" }))).toBe(false);
  });

  it("guardian edits any item on a visible child", () => {
    const a = actor({ role: "GUARDIAN" });
    expect(canEditItem(a, item({ status: "HAS", fromUserId: null }))).toBe(true);
  });

  it("mark given requires PLANNED", () => {
    expect(canMarkGiven(actor(), item({ status: "GIVEN_PENDING" }))).toBe(false);
    expect(canMarkGiven(actor(), item())).toBe(true);
    expect(canMarkGiven(actor(), item({ fromUserId: "u2" }))).toBe(false);
    expect(
      canMarkGiven(actor({ role: "GUARDIAN" }), item({ fromUserId: "u2" })),
    ).toBe(true);
  });

  it("only guardians confirm, and only GIVEN_PENDING", () => {
    const pending = item({ status: "GIVEN_PENDING" });
    expect(canConfirmGiven(actor(), pending)).toBe(false);
    expect(canConfirmGiven(actor({ role: "GUARDIAN" }), item())).toBe(false);
    expect(canConfirmGiven(actor({ role: "GUARDIAN" }), pending)).toBe(true);
  });
});
