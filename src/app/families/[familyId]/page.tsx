import Link from "next/link";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/auth-ui";
import { PhotoUploadForm } from "@/components/photo-field";
import { PhotoThumbnail, photoUrl } from "@/components/photo-thumbnail";
import { canReviewInvites } from "@/domain/membership";
import { getFamilyView } from "@/server/families";
import { listInvites } from "@/server/invites";
import { listPendingConfirmations } from "@/server/items";
import { requireUser } from "@/server/session";
import { orNotFound } from "@/server/action-errors";
import { addChildAction, removeChildPhotoAction, setChildPhotoAction } from "./actions";
import { confirmGivenAction, rejectGivenAction } from "./children/[childId]/actions";

export default function FamilyPage({ params }: PageProps<"/families/[familyId]">) {
  return (
    <Suspense fallback={<p className="text-stone-600">Loading…</p>}>
      <Family params={params} />
    </Suspense>
  );
}

async function Family({ params }: { params: Promise<{ familyId: string }> }) {
  const { familyId } = await params;
  const user = await requireUser();
  const { family, actor, children, pending, invitesWaiting } = await orNotFound(async () => {
    const view = await getFamilyView(user.id, familyId);
    const pending = await listPendingConfirmations(user.id, familyId);
    const invitesWaiting = canReviewInvites(view.actor)
      ? (await listInvites(user.id, familyId)).filter((i) => i.state === "awaiting_approval").length
      : 0;
    return { ...view, pending, invitesWaiting };
  });
  const isGuardian = actor.role === "GUARDIAN";
  const today = new Date();

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-bold">{family.name}</h1>
        <Link
          href={`/families/${familyId}/members`}
          className="flex min-h-11 w-fit items-center text-amber-800 underline"
        >
          Members ›
        </Link>
        {invitesWaiting > 0 && (
          <Link
            href={`/families/${familyId}/members`}
            className="flex min-h-11 items-center rounded-xl border-2 border-amber-300 bg-amber-50 px-4 font-medium text-amber-950"
          >
            {invitesWaiting === 1 ? "1 invite waiting for you" : `${invitesWaiting} invites waiting for you`}
          </Link>
        )}
      </div>

      {pending.length > 0 && (
        <section aria-labelledby="pending-heading" className="flex flex-col gap-3">
          <h2 id="pending-heading" className="text-xl font-semibold">
            Awaiting your confirmation
          </h2>
          <ul className="flex flex-col gap-3">
            {pending.map((item) => (
              <li key={item.id} className="flex flex-col gap-3 rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
                <p>
                  <span className="text-lg font-semibold">{item.name}</span>
                  <br />
                  <span className="text-stone-700">
                    for {item.childName}
                    {item.fromName && (
                      <> · from {item.fromName}{item.fromFormer && " (former member)"}</>
                    )}
                  </span>
                </p>
                {item.canConfirm && (
                  <div className="flex flex-wrap gap-2">
                    <ActionForm
                      action={confirmGivenAction.bind(null, familyId, item.childId, item.id)}
                      submitLabel="Confirm"
                      ariaLabel={`Confirm ${item.name} was given`}
                      pendingLabel="Confirming…"
                      className="flex flex-col gap-1"
                    />
                    <ActionForm
                      action={rejectGivenAction.bind(null, familyId, item.childId, item.id)}
                      submitLabel="Reject"
                      ariaLabel={`Reject ${item.name} as given`}
                      pendingLabel="Rejecting…"
                      variant="secondary"
                      className="flex flex-col gap-1"
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="children-heading" className="flex flex-col gap-3">
        <h2 id="children-heading" className="text-xl font-semibold">
          Children
        </h2>
        {children.length === 0 ? (
          <p className="text-stone-700">
            {isGuardian ? "No children yet — add one below." : "There are no children for you to see yet."}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {children.map((child) => {
              const age = child.birthday ? describeAge(child.birthday, today) : null;
              return (
                <li key={child.id} className="flex flex-col gap-2">
                  <Link
                    href={`/families/${familyId}/children/${child.id}`}
                    className="flex min-h-16 items-center gap-3 rounded-xl border border-amber-200 bg-white px-4 py-3 shadow-sm"
                  >
                    {child.photoId && <PhotoThumbnail src={photoUrl(child.photoId)} alt={child.name} />}
                    <span className="flex flex-1 flex-col">
                      <span className="text-lg font-semibold">
                        {child.name}
                        {age && <span className="font-normal text-stone-600"> · {age}</span>}
                      </span>
                      <span className="text-stone-700">
                        {child.hasCount} has · {child.plannedCount} planned
                      </span>
                    </span>
                    <span aria-hidden className="text-2xl text-amber-700">
                      ›
                    </span>
                  </Link>
                  {isGuardian && (
                    <div className="flex flex-wrap items-start gap-2">
                      <PhotoUploadForm
                        action={setChildPhotoAction.bind(null, familyId, child.id)}
                        hasPhoto={child.photoId !== null}
                        ariaLabel={`${child.photoId ? "Change" : "Add"} photo of ${child.name}`}
                      />
                      {child.photoId && (
                        <ActionForm
                          action={removeChildPhotoAction.bind(null, familyId, child.id)}
                          submitLabel="Remove photo"
                          ariaLabel={`Remove photo of ${child.name}`}
                          pendingLabel="Removing…"
                          variant="danger"
                          confirmMessage={`Remove the photo of ${child.name}?`}
                          className="flex flex-col gap-1"
                        />
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {isGuardian && (
        <section aria-labelledby="add-child-heading" className="flex flex-col gap-3 border-t border-amber-200 pt-6">
          <h2 id="add-child-heading" className="text-xl font-semibold">
            Add a child
          </h2>
          <ActionForm action={addChildAction.bind(null, familyId)} submitLabel="Add child" pendingLabel="Adding…">
            <Field label="Name" name="name" required maxLength={100} autoComplete="off" />
            <Field label="Birthday (optional)" name="birthday" type="date" />
          </ActionForm>
        </section>
      )}
    </>
  );
}

/** "8 months" for babies, "4 years" after that. Birthdays are stored as UTC midnight. */
function describeAge(birthday: Date, today: Date): string | null {
  let months =
    (today.getFullYear() - birthday.getUTCFullYear()) * 12 + (today.getMonth() - birthday.getUTCMonth());
  if (today.getDate() < birthday.getUTCDate()) months--;
  if (months < 0) return null;
  if (months < 24) return `${months} ${months === 1 ? "month" : "months"}`;
  const years = Math.floor(months / 12);
  return `${years} years`;
}
