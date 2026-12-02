import { randomUUID } from "node:crypto";
import type { ChildAccess, Role } from "@/domain/permissions";
import { prisma } from "@/server/db";

/** Inserts a verified user directly (bypasses Better Auth; no password/account row). */
export async function createTestUser(
  name = "Test User",
): Promise<{ id: string; name: string; email: string }> {
  const id = randomUUID();
  return prisma.user.create({
    data: { id, name, email: `user-${id}@example.test`, emailVerified: true },
    select: { id: true, name: true, email: true },
  });
}

/** Creates a family with `guardian` as GUARDIAN, the named children, and extra memberships. */
export async function createTestFamily(opts: {
  guardian: { id: string };
  childNames?: string[];
  members?: Array<{
    user: { id: string };
    role: Role;
    childAccess?: ChildAccess;
    visibleChildNames?: string[];
  }>;
}): Promise<{ familyId: string; childIds: Record<string, string> }> {
  const family = await prisma.family.create({
    data: {
      name: "Test Family",
      memberships: { create: { userId: opts.guardian.id, role: "GUARDIAN" } },
    },
  });

  const childIds: Record<string, string> = {};
  for (const name of opts.childNames ?? []) {
    const child = await prisma.child.create({ data: { familyId: family.id, name } });
    childIds[name] = child.id;
  }

  for (const m of opts.members ?? []) {
    const visibleChildIds = (m.visibleChildNames ?? []).map((name) => {
      const id = childIds[name];
      if (!id) throw new Error(`createTestFamily: unknown child "${name}"`);
      return id;
    });
    await prisma.membership.create({
      data: {
        familyId: family.id,
        userId: m.user.id,
        role: m.role,
        childAccess: m.childAccess ?? "ALL",
        visibleChildren: { create: visibleChildIds.map((childId) => ({ childId })) },
      },
    });
  }

  return { familyId: family.id, childIds };
}
