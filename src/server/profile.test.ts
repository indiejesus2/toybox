import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/server/db";
import { ValidationError } from "@/server/errors";
import { getProfile, updateProfile } from "@/server/profile";
import { createTestUser } from "@/test/factories";
import { resetDb } from "@/test/setup-db";

beforeEach(resetDb);

describe("profile", () => {
  it("getProfile returns name, email and phone", async () => {
    const user = await createTestUser("Mom");
    await expect(getProfile(user.id)).resolves.toEqual({ name: "Mom", email: user.email, phone: null });
  });

  it("updateProfile trims and saves name and phone", async () => {
    const user = await createTestUser("Mom");
    await updateProfile(user.id, { name: "  Mama Jo ", phone: " 555-0100 " });
    await expect(prisma.user.findUniqueOrThrow({ where: { id: user.id } })).resolves.toMatchObject({
      name: "Mama Jo",
      phone: "555-0100",
    });
  });

  it("blank phone clears it", async () => {
    const user = await createTestUser("Mom");
    await updateProfile(user.id, { name: "Mom", phone: "555-0100" });
    await updateProfile(user.id, { name: "Mom", phone: "  " });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).phone).toBeNull();
  });

  it("whitespace name rejected", async () => {
    const user = await createTestUser("Mom");
    await expect(updateProfile(user.id, { name: "   ", phone: "" })).rejects.toThrow(ValidationError);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).name).toBe("Mom");
  });
});
