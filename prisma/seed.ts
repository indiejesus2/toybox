/**
 * Dev-only seed. Run with `npm run db:seed`.
 *
 * Credentials (password for all: toybox-dev-123)
 *   guardian: parent@toybox.test
 *   inviter:  grandma@toybox.test
 *   member:   friend@toybox.test  (sees Maya only)
 */
import { auth } from "@/server/auth";
import { prisma } from "@/server/db";
import { addChild, createFamily } from "@/server/families";

const PASSWORD = "toybox-dev-123";
const FAMILY_NAME = "Demo Family";

async function ensureUser(name: string, email: string): Promise<string> {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    if (!existing.emailVerified) {
      await prisma.user.update({ where: { id: existing.id }, data: { emailVerified: true } });
    }
    console.log(`skip user ${email} (exists)`);
    return existing.id;
  }
  const { user } = await auth.api.signUpEmail({ body: { name, email, password: PASSWORD } });
  await prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } });
  console.log(`created user ${email}`);
  return user.id;
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed in production.");
  }
  const parentId = await ensureUser("Pat Parent", "parent@toybox.test");
  const grandmaId = await ensureUser("Grandma", "grandma@toybox.test");
  const friendId = await ensureUser("Friend", "friend@toybox.test");

  const existing = await prisma.family.findFirst({
    where: { name: FAMILY_NAME, memberships: { some: { userId: parentId } } },
  });
  if (existing) {
    console.log(`skip family "${FAMILY_NAME}" (exists)`);
    return;
  }
  const family = await createFamily(parentId, { name: FAMILY_NAME });
  const maya = await addChild(parentId, family.id, { name: "Maya" });
  await addChild(parentId, family.id, { name: "Leo" });
  await prisma.membership.create({
    data: { familyId: family.id, userId: grandmaId, role: "INVITER", childAccess: "ALL" },
  });
  await prisma.membership.create({
    data: {
      familyId: family.id,
      userId: friendId,
      role: "MEMBER",
      childAccess: "SELECTED",
      visibleChildren: { create: { childId: maya.id } },
    },
  });
  console.log(`created family "${FAMILY_NAME}" with Maya and Leo`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
