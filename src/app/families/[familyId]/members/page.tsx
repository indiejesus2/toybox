import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { canInvite, canManageMembers, canReviewInvites } from "@/domain/membership";
import { ActionForm } from "@/components/action-form";
import { LocalDate } from "@/components/local-date";
import { orNotFound } from "@/server/action-errors";
import { getFamilyView } from "@/server/families";
import { listInvites, type InviteSummary } from "@/server/invites";
import { listMembers } from "@/server/members";
import { requireUser } from "@/server/session";
import { ROLE_LABELS } from "@/lib/role-labels";
import { approveInviteAction, declineInviteAction, revokeInviteAction } from "./actions";
import { CopyLinkButton, InviteForm, InviteLink } from "./invite-form";
import { LeaveFamily, MemberRow, VisibilityFields, type ChildOption } from "./member-row";

export default function MembersPage({ params }: PageProps<"/families/[familyId]/members">) {
  return (
    <Suspense fallback={<p className="text-stone-600">Loading…</p>}>
      <Members params={params} />
    </Suspense>
  );
}

async function Members({ params }: { params: Promise<{ familyId: string }> }) {
  const { familyId } = await params;
  const user = await requireUser();
  const { family, actor, children, members } = await orNotFound(async () => {
    const view = await getFamilyView(user.id, familyId);
    return { ...view, members: await listMembers(user.id, familyId) };
  });
  const canManage = canManageMembers(actor);
  const mayInvite = canInvite(actor, "MEMBER");
  const canReview = canReviewInvites(actor);
  // Guardians' list leaves out accepted invites (they show up as members); inviters see theirs.
  const invites = mayInvite ? await orNotFound(() => listInvites(user.id, familyId)) : [];
  const childOptions: ChildOption[] = children.map((c) => ({ id: c.id, name: c.name }));

  return (
    <>
      <div className="flex flex-col gap-1">
        <Link href={`/families/${familyId}`} className="flex min-h-11 items-center text-amber-800 underline">
          ‹ Back to {family.name}
        </Link>
        <h1 className="text-3xl font-bold">Members</h1>
      </div>

      <section aria-labelledby="members-heading" className="flex flex-col gap-3">
        <h2 id="members-heading" className="sr-only">
          People in {family.name}
        </h2>
        <ul className="flex flex-col gap-3">
          {members.map((member) => (
            <MemberRow
              key={member.membershipId}
              member={member}
              familyId={familyId}
              familyName={family.name}
              childOptions={childOptions}
              canManage={canManage}
            />
          ))}
        </ul>
      </section>

      {mayInvite && (
        <section aria-labelledby="invite-heading" className="flex flex-col gap-3 border-t border-amber-200 pt-6">
          <h2 id="invite-heading" className="text-xl font-semibold">
            Invite someone
          </h2>
          <InviteForm familyId={familyId} isGuardian={canManage} childOptions={childOptions} />
        </section>
      )}

      {mayInvite && invites.length > 0 && (
        <section aria-labelledby="invites-heading" className="flex flex-col gap-3 border-t border-amber-200 pt-6">
          <h2 id="invites-heading" className="text-xl font-semibold">
            Invites
          </h2>
          <ul className="flex flex-col gap-3">
            {invites.map((invite) => (
              <InviteRow
                key={invite.id}
                invite={invite}
                familyId={familyId}
                canReview={canReview}
                childOptions={childOptions}
              />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="leave-heading" className="flex flex-col gap-3 border-t border-amber-200 pt-6">
        <h2 id="leave-heading" className="text-xl font-semibold">
          Leave {family.name}
        </h2>
        <LeaveFamily familyId={familyId} familyName={family.name} />
      </section>
    </>
  );
}

function statusLabel(invite: InviteSummary): ReactNode {
  switch (invite.state) {
    case "awaiting_approval":
      return "Waiting for approval";
    case "open":
      return invite.expiresAt ? (
        <>
          Sent — expires <LocalDate date={invite.expiresAt} />
        </>
      ) : (
        "Sent"
      );
    case "expired":
      return "Expired";
    case "invalid":
      return invite.status === "DECLINED" ? "Declined" : "Revoked";
    case "used":
      return "Accepted";
  }
}

function InviteRow({
  invite,
  familyId,
  canReview,
  childOptions,
}: {
  invite: InviteSummary;
  familyId: string;
  canReview: boolean;
  childOptions: ChildOption[];
}) {
  const label = statusLabel(invite);
  const bound = [familyId, invite.id] as const;
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-1">
        <p className="text-lg font-semibold break-all">{invite.email}</p>
        <p className="text-stone-700">
          {ROLE_LABELS[invite.role]} · {label}
        </p>
        {canReview && <p className="text-sm text-stone-600">Invited by {invite.invitedByName}</p>}
      </div>

      {canReview && invite.state === "awaiting_approval" && (
        <div className="flex flex-col gap-3">
          <ActionForm
            action={approveInviteAction.bind(null, ...bound)}
            submitLabel="Approve"
            pendingLabel="Approving…"
            ariaLabel={`Approve invite for ${invite.email}`}
            resetOnSuccess={false}
            className="flex flex-col gap-2"
          >
            {invite.role !== "GUARDIAN" && (
              <VisibilityFields legend="Children they see" childOptions={childOptions} />
            )}
          </ActionForm>
          <ActionForm
            action={declineInviteAction.bind(null, ...bound)}
            submitLabel="Decline"
            pendingLabel="Declining…"
            ariaLabel={`Decline invite for ${invite.email}`}
            variant="secondary"
            className="flex flex-col gap-1"
          />
        </div>
      )}

      {invite.state === "open" && invite.link && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-start gap-2">
            <CopyLinkButton
              link={invite.link}
              label="Copy link"
              ariaLabel={`Copy invite link for ${invite.email}`}
            />
            {canReview && (
              <ActionForm
                action={revokeInviteAction.bind(null, ...bound)}
                submitLabel="Revoke"
                pendingLabel="Revoking…"
                ariaLabel={`Revoke invite for ${invite.email}`}
                variant="danger"
                confirmMessage={`Revoke the invite for ${invite.email}? The link will stop working.`}
                className="flex flex-col gap-1"
              />
            )}
          </div>
          <InviteLink link={invite.link} />
        </div>
      )}
    </li>
  );
}
