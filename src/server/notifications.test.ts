import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/server/db";
import { sendEmail } from "@/server/email";
import { addItem, markGiven } from "@/server/items";
import { createTestFamily, createTestUser } from "@/test/factories";
import { resetDb } from "@/test/setup-db";

vi.mock("@/server/email", () => ({ sendEmail: vi.fn(async () => {}) }));

beforeEach(async () => {
  await resetDb();
  vi.mocked(sendEmail).mockReset();
  vi.mocked(sendEmail).mockResolvedValue(undefined);
});

async function setup() {
  const mom = await createTestUser("Mom");
  const dad = await createTestUser("Dad");
  const ben = await createTestUser("Ben");
  const { familyId, childIds } = await createTestFamily({
    guardian: mom,
    childNames: ["Maya"],
    members: [
      { user: dad, role: "GUARDIAN" },
      { user: ben, role: "MEMBER", childAccess: "ALL" },
    ],
  });
  return { mom, dad, ben, familyId, maya: childIds.Maya };
}

async function plan(userId: string, familyId: string, childId: string, name: string) {
  const r = await addItem(userId, familyId, childId, { name, status: "PLANNED" }, { confirmDuplicate: false });
  if (!r.ok) throw new Error("unexpected duplicate");
  return r.id;
}

describe("gift-given notification", () => {
  it("member marks given → each guardian gets the exact email", async () => {
    const s = await setup();
    const id = await plan(s.ben.id, s.familyId, s.maya, "Train");
    await markGiven(s.ben.id, s.familyId, id);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(vi.mocked(sendEmail).mock.calls.map(([m]) => m.to).sort()).toEqual([s.mom.email, s.dad.email].sort());
    for (const [msg] of vi.mocked(sendEmail).mock.calls) {
      expect(msg.subject).toBe("Ben marked a gift for Maya as given");
      expect(msg.text).toContain("Ben says they gave Maya “Train”.");
      expect(msg.text).toContain(`/families/${s.familyId}`);
    }
  });

  it("guardian marking their own gift given doesn't email themselves", async () => {
    const s = await setup();
    const id = await plan(s.mom.id, s.familyId, s.maya, "Blocks");
    await markGiven(s.mom.id, s.familyId, id);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sendEmail).mock.calls[0][0].to).toBe(s.dad.email);
  });

  it("email failure doesn't fail markGiven", async () => {
    const s = await setup();
    const id = await plan(s.ben.id, s.familyId, s.maya, "Train");
    vi.mocked(sendEmail).mockRejectedValue(new Error("smtp down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(markGiven(s.ben.id, s.familyId, id)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
    const item = await prisma.item.findUniqueOrThrow({ where: { id } });
    expect(item.status).toBe("GIVEN_PENDING");
  });
});
