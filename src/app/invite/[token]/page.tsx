import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { orNotFound } from "@/server/action-errors";
import { acceptInvite, getInviteByToken, inviteRefusal } from "@/server/invites";
import { getCurrentUser } from "@/server/session";
import { AcceptButton } from "./accept-button";

const LINK_BUTTON = "flex min-h-11 items-center justify-center rounded-lg px-4 text-base font-medium";

// No proxy protection: the page works signed out, so people can sign up from here.
export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-10">
      <Suspense fallback={<p className="text-stone-600">Loading invite…</p>}>
        <Invite params={params} />
      </Suspense>
    </main>
  );
}

async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await orNotFound(() => getInviteByToken(token));
  const heading = (
    <h1 className="text-2xl font-semibold tracking-tight">
      {invite.invitedByName} invited you to {invite.familyName}
    </h1>
  );

  const user = await getCurrentUser();

  // Whoever accepted it and is still a member goes straight to the family (accepting again is a no-op).
  if (invite.state === "used" && user) {
    const result = await acceptInvite(user.id, token);
    if (result.ok) redirect(`/families/${result.familyId}`);
  }

  if (invite.state !== "open") {
    return (
      <>
        {heading}
        <p role="alert">{inviteRefusal(invite.state, invite.invitedByName, invite.maskedEmail)}</p>
        <Link href="/" className="inline-block min-h-11 py-3 underline">
          Go to Toybox
        </Link>
      </>
    );
  }

  if (user) {
    return (
      <>
        {heading}
        <AcceptButton token={token} familyName={invite.familyName} />
      </>
    );
  }

  const next = encodeURIComponent(`/invite/${token}`);
  return (
    <>
      {heading}
      <p>Sign in or create an account with {invite.maskedEmail} to join.</p>
      <div className="flex flex-col gap-3">
        <Link href={`/sign-up?next=${next}`} className={`${LINK_BUTTON} bg-foreground text-background`}>
          Create account
        </Link>
        <Link href={`/sign-in?next=${next}`} className={`${LINK_BUTTON} border border-stone-400 bg-white text-stone-900`}>
          Sign in
        </Link>
      </div>
    </>
  );
}
