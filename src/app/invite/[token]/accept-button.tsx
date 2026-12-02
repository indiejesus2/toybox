"use client";

import { useState, useTransition } from "react";
import { buttonClass } from "@/components/action-form";
import { FormMessage } from "@/components/auth-ui";
import { SignOutButton } from "@/components/sign-out-button";
import { acceptInviteAction } from "./actions";

export function AcceptButton({ token, familyName }: { token: string; familyName: string }) {
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  function onClick() {
    setMessage("");
    startTransition(async () => {
      // On success the action redirects, so only a refusal comes back here.
      const result = await acceptInviteAction(token);
      setMessage(result.message);
    });
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <button type="button" disabled={pending} onClick={onClick} className={`${buttonClass()} w-full`}>
        {pending ? "Joining…" : `Join ${familyName}`}
      </button>
      <FormMessage>{message}</FormMessage>
      {message.startsWith("This invite was sent to") && <SignOutButton />}
    </div>
  );
}
