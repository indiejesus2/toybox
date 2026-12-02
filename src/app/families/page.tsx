import Link from "next/link";
import { Suspense } from "react";
import type { Role } from "@/domain/permissions";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/auth-ui";
import { listFamiliesForUser } from "@/server/families";
import { requireUser } from "@/server/session";
import { createFamilyAction } from "./actions";

const ROLE_LABELS: Record<Role, string> = {
  GUARDIAN: "Guardian",
  INVITER: "Family (can invite)",
  MEMBER: "Family",
};

export default function FamiliesPage() {
  return (
    <Suspense fallback={<p className="text-stone-600">Loading your families…</p>}>
      <Families />
    </Suspense>
  );
}

async function Families() {
  const user = await requireUser();
  const families = await listFamiliesForUser(user.id);

  if (families.length === 0) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="text-3xl font-bold">Start your family</h1>
        <p className="text-lg text-stone-700">
          Give your family a name — for example &ldquo;The Garcias&rdquo;. Next you&apos;ll add your children.
        </p>
        <StartFamilyForm />
      </section>
    );
  }

  return (
    <>
      <section className="flex flex-col gap-4">
        <h1 className="text-3xl font-bold">Your families</h1>
        <ul className="flex flex-col gap-3">
          {families.map((f) => (
            <li key={f.id}>
              <Link
                href={`/families/${f.id}`}
                className="flex min-h-16 flex-col justify-center rounded-xl border border-amber-200 bg-white px-4 py-3 shadow-sm"
              >
                <span className="text-lg font-semibold">{f.name}</span>
                <span className="text-stone-600">{ROLE_LABELS[f.role]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-3 border-t border-amber-200 pt-6">
        <h2 className="text-xl font-semibold">Start a family</h2>
        <StartFamilyForm />
      </section>
    </>
  );
}

function StartFamilyForm() {
  return (
    <ActionForm action={createFamilyAction} submitLabel="Start family" pendingLabel="Starting…">
      <Field label="Family name" name="name" required maxLength={100} autoComplete="off" />
    </ActionForm>
  );
}
