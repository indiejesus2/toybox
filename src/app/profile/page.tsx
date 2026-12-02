import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/auth-ui";
import { orNotFound } from "@/server/action-errors";
import { getProfile } from "@/server/profile";
import { requireUser } from "@/server/session";
import { updateProfileAction } from "./actions";

export default function ProfilePage() {
  return (
    <Suspense fallback={<p className="text-stone-600">Loading your profile…</p>}>
      <Profile />
    </Suspense>
  );
}

async function Profile() {
  const user = await requireUser();
  const profile = await orNotFound(() => getProfile(user.id));
  return (
    <>
      <h1 className="text-3xl font-bold">Your profile</h1>
      <ActionForm
        action={updateProfileAction}
        submitLabel="Save"
        pendingLabel="Saving…"
        successMessage="Saved."
        resetOnSuccess={false}
      >
        <Field label="Name" name="name" required maxLength={100} autoComplete="name" defaultValue={profile.name} />
        <Field label="Phone" name="phone" type="tel" maxLength={30} autoComplete="tel" defaultValue={profile.phone ?? ""} />
        <p className="flex flex-col gap-1 text-sm font-medium">
          Email
          <span className="text-base font-normal text-stone-700">{profile.email}</span>
        </p>
      </ActionForm>
    </>
  );
}
