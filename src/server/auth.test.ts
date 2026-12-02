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

  const signUp = (body: { name: string; phone?: string }) =>
    auth.api.signUpEmail({ body: { email: "n@example.test", password: "correct-horse-1", ...body } });

  it("sign-up trims name and phone", async () => {
    await signUp({ name: "  Grandma Jo  ", phone: "  555-0100 " });
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "n@example.test" } });
    expect(user).toMatchObject({ name: "Grandma Jo", phone: "555-0100" });
  });

  it("sign-up rejects a whitespace-only name", async () => {
    await expect(signUp({ name: "   " })).rejects.toThrow("Name must be between 1 and 100 characters");
    expect(await prisma.user.count()).toBe(0);
  });

  it("sign-up rejects a name over 100 characters and a phone over 30", async () => {
    await expect(signUp({ name: "a".repeat(101) })).rejects.toThrow("Name must be between 1 and 100 characters");
    await expect(signUp({ name: "Jo", phone: "1".repeat(31) })).rejects.toThrow(
      "Phone must be between 1 and 30 characters",
    );
    expect(await prisma.user.count()).toBe(0);
  });

  it("whitespace-only phone is stored as null", async () => {
    await signUp({ name: "Jo", phone: "   " });
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "n@example.test" } });
    expect(user.phone).toBeNull();
  });

  it("profile updates are trimmed and checked too", async () => {
    await signUp({ name: "Jo" });
    const { id } = await prisma.user.findUniqueOrThrow({ where: { email: "n@example.test" } });
    const ctx = await auth.$context;
    await ctx.internalAdapter.updateUser(id, { name: "  Jo Ann " });
    expect(await prisma.user.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: "Jo Ann" });
    await expect(ctx.internalAdapter.updateUser(id, { name: " " })).rejects.toThrow("Name must be between");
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
