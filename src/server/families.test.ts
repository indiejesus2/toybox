import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { addChild, createFamily, getActor, getFamilyView, listFamiliesForUser } from "@/server/families";
import { createTestFamily, createTestUser } from "@/test/factories";
import { resetDb } from "@/test/setup-db";

beforeEach(resetDb);

describe("families", () => {
  it("creator becomes guardian", async () => {
    const user = await createTestUser("Mom");
    const { id } = await createFamily(user.id, { name: "The Garcias" });
    expect(await listFamiliesForUser(user.id)).toEqual([{ id, name: "The Garcias", role: "GUARDIAN" }]);
    const actor = await getActor(user.id, id);
    expect(actor.role).toBe("GUARDIAN");
    expect(actor.childAccess).toBe("ALL");
  });

  it("family name is trimmed and required", async () => {
    const user = await createTestUser();
    await expect(createFamily(user.id, { name: "   " })).rejects.toThrow(ValidationError);
    const { id } = await createFamily(user.id, { name: "  Smiths  " });
    expect((await listFamiliesForUser(user.id))[0]).toMatchObject({ id, name: "Smiths" });
  });

  it("family name loses line breaks and other control characters", async () => {
    const user = await createTestUser();
    await createFamily(user.id, { name: "Smiths\r\nBcc: x@example.com\u0000" });
    expect((await listFamiliesForUser(user.id))[0].name).toBe("Smiths Bcc: x@example.com");
    await expect(createFamily(user.id, { name: "\r\n\t" })).rejects.toThrow(ValidationError);
  });

  it("non-member gets not found", async () => {
    const guardian = await createTestUser();
    const stranger = await createTestUser();
    const { familyId } = await createTestFamily({ guardian });
    await expect(getFamilyView(stranger.id, familyId)).rejects.toThrow(NotFoundError);
    await expect(getActor(stranger.id, familyId)).rejects.toThrow(NotFoundError);
  });

  it("member cannot add a child", async () => {
    const guardian = await createTestUser();
    const member = await createTestUser();
    const { familyId } = await createTestFamily({ guardian, members: [{ user: member, role: "MEMBER" }] });
    await expect(addChild(member.id, familyId, { name: "Maya" })).rejects.toThrow(ForbiddenError);
  });

  it("inviter cannot add a child", async () => {
    const guardian = await createTestUser();
    const inviter = await createTestUser();
    const { familyId } = await createTestFamily({ guardian, members: [{ user: inviter, role: "INVITER" }] });
    await expect(addChild(inviter.id, familyId, { name: "Maya" })).rejects.toThrow(ForbiddenError);
  });

  it("whitespace child name rejected", async () => {
    const guardian = await createTestUser();
    const { familyId } = await createTestFamily({ guardian });
    await expect(addChild(guardian.id, familyId, { name: "  " })).rejects.toThrow(ValidationError);
  });

  it("birthday is parsed or rejected", async () => {
    const guardian = await createTestUser();
    const { familyId } = await createTestFamily({ guardian });
    await addChild(guardian.id, familyId, { name: "A", birthday: "2020-02-29" });
    await addChild(guardian.id, familyId, { name: "B", birthday: "" });
    await addChild(guardian.id, familyId, { name: "C" });
    const view = await getFamilyView(guardian.id, familyId);
    expect(view.children[0].birthday?.toISOString().slice(0, 10)).toBe("2020-02-29");
    expect(view.children[1].birthday).toBeNull();
    expect(view.children[2].birthday).toBeNull();
    for (const bad of ["2021-02-29", "02/03/2020", "2020-13-01", 5]) {
      await expect(addChild(guardian.id, familyId, { name: "D", birthday: bad })).rejects.toThrow(
        "Birthday must be a valid date",
      );
    }
  });

  it("SELECTED member only sees allowed children", async () => {
    const guardian = await createTestUser();
    const member = await createTestUser();
    const { familyId } = await createTestFamily({
      guardian,
      childNames: ["Maya", "Leo"],
      members: [{ user: member, role: "MEMBER", childAccess: "SELECTED", visibleChildNames: ["Maya"] }],
    });
    const view = await getFamilyView(member.id, familyId);
    expect(view.children.map((c) => c.name)).toEqual(["Maya"]);
  });

  it("ALL member sees children added later", async () => {
    const guardian = await createTestUser();
    const member = await createTestUser();
    const { familyId } = await createTestFamily({
      guardian,
      childNames: ["Maya", "Leo"],
      members: [{ user: member, role: "MEMBER", childAccess: "ALL" }],
    });
    await addChild(guardian.id, familyId, { name: "Sam" });
    const view = await getFamilyView(member.id, familyId);
    expect(view.children.map((c) => c.name)).toEqual(["Maya", "Leo", "Sam"]);
  });

  it("counts include pending gifts in planned", async () => {
    const guardian = await createTestUser();
    const { familyId, childIds } = await createTestFamily({ guardian, childNames: ["Maya"] });
    const childId = childIds["Maya"];
    await prisma.item.createMany({
      data: [
        { childId, name: "Blocks", status: "HAS" },
        { childId, name: "Train", status: "PLANNED" },
        { childId, name: "Puzzle", status: "GIVEN_PENDING" },
      ],
    });
    const view = await getFamilyView(guardian.id, familyId);
    expect(view.children[0]).toMatchObject({ hasCount: 1, plannedCount: 2 });
  });
});
