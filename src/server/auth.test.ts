import { beforeEach, describe, expect, it, vi } from "vitest";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { sendEmail } from "@/server/email";
import { createTestFamily, createTestUser } from "@/test/factories";
import { resetDb } from "@/test/setup-db";

vi.mock("@/server/email", () => ({ sendEmail: vi.fn(async () => {}) }));

beforeEach(async () => {
  await resetDb();
  vi.mocked(sendEmail).mockClear();
});

describe("auth", () => {
  it("sign-up stores optional phone and sends a verification email", async () => {
    await auth.api.signUpEmail({
      body: { name: "Grandma", email: "g@example.test", password: "correct-horse-1", phone: "555-0100" },
    });

    const user = await prisma.user.findUniqueOrThrow({ where: { email: "g@example.test" } });
    expect(user.phone).toBe("555-0100");
    expect(user.emailVerified).toBe(false);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "g@example.test", text: expect.stringContaining("http") }),
    );
  });

  it("sign-up without phone works", async () => {
    await auth.api.signUpEmail({
      body: { name: "Grandpa", email: "p@example.test", password: "correct-horse-1" },
    });

    const user = await prisma.user.findUniqueOrThrow({ where: { email: "p@example.test" } });
    expect(user.phone).toBeNull();
  });
});

describe("test factories", () => {
  it("factories create a family with memberships", async () => {
    const guardian = await createTestUser("Mom");
    const m = await createTestUser("Aunt");

    const { familyId, childIds } = await createTestFamily({
      guardian,
      childNames: ["Maya", "Leo"],
      members: [{ user: m, role: "MEMBER", childAccess: "SELECTED", visibleChildNames: ["Maya"] }],
    });

    expect(Object.keys(childIds).sort()).toEqual(["Leo", "Maya"]);
    const memberships = await prisma.membership.findMany({ where: { familyId } });
    expect(memberships.map((x) => x.role).sort()).toEqual(["GUARDIAN", "MEMBER"]);
    const links = await prisma.membershipChild.findMany({ where: { membership: { userId: m.id } } });
    expect(links).toEqual([expect.objectContaining({ childId: childIds.Maya })]);
  });
});
