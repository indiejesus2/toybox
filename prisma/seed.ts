/**
 * Dev-only seed. Run with `npm run db:seed` (through the Composer runtime, so the
 * service's database and input are available — e.g. from inside `prisma dev`).
 *
 * Credentials (password for all: toybox-dev-123)
 *   guardian: parent@toybox.test
 *   inviter:  grandma@toybox.test
 *   member:   friend@toybox.test  (sees Maya only)
 */
import { and } from "@prisma/orm-postgres/orm-client";
import { auth } from "@/server/auth";
import { db } from "@/server/db";
import { addChild, createFamily } from "@/server/families";

const PASSWORD = "toybox-dev-123";
const FAMILY_NAME = "Demo Family";

async function ensureUser(name: string, email: string): Promise<string> {
  const existing = await db()
    .orm.public.User.where({ email })
    .first();
  if (existing) {
    if (!existing.emailVerified) {
      await db()
        .orm.public.User.where({ id: existing.id })
        .update({ emailVerified: true });
    }
    console.log(`skip user ${email} (exists)`);
    return existing.id;
  }
  const { user } = await auth().api.signUpEmail({ body: { name, email, password: PASSWORD } });
  await db()
    .orm.public.User.where({ id: user.id })
    .update({ emailVerified: true });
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

  const existing = await db()
    .orm.public.Family.where((f) =>
      and(f.name.eq(FAMILY_NAME), f.memberships.some((m) => m.userId.eq(parentId))),
    )
    .first();
  if (existing) {
    console.log(`skip family "${FAMILY_NAME}" (exists)`);
    return;
  }
  const family = await createFamily(parentId, { name: FAMILY_NAME });
  const maya = await addChild(parentId, family.id, { name: "Maya" });
  await addChild(parentId, family.id, { name: "Leo" });
  await db()
    .orm.public.Membership.create({ familyId: family.id, userId: grandmaId, role: "INVITER", childAccess: "ALL" });
  await db()
    .orm.public.Membership.create({
      familyId: family.id,
      userId: friendId,
      role: "MEMBER",
      childAccess: "SELECTED",
      visibleChildren: (v) => v.create([{ childId: maya.id }]),
    });
  console.log(`created family "${FAMILY_NAME}" with Maya and Leo`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    // The service's pool is owned by the runtime; nothing to close explicitly.
  });
