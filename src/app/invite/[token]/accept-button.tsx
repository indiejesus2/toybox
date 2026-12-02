"use client";

import { useState, useTransition } from "react";
import { buttonClass } from "@/components/action-form";
import { FormMessage } from "@/components/auth-ui";
import { SignOutButton } from "@/components/sign-out-button";
import { acceptInviteAction } from "./actions";

export function AcceptButton({ token, familyName }: { token: string; familyName: string }) {
  const [refusal, setRefusal] = useState<{ message: string; wrongEmail: boolean } | null>(null);
  const [pending, startTransition] = useTransition();

  function onClick() {
    setRefusal(null);
    startTransition(async () => {
      // On success the action redirects, so only a refusal comes back here.
      setRefusal(await acceptInviteAction(token));
    });
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <button type="button" disabled={pending} onClick={onClick} className={`${buttonClass()} w-full`}>
        {pending ? "Joining…" : `Join ${familyName}`}
      </button>
      <FormMessage>{refusal?.message}</FormMessage>
      {refusal?.wrongEmail && <SignOutButton next={`/invite/${token}`} />}
    </div>
  );
}
