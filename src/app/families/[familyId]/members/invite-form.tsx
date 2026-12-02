"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import type { Role } from "@/domain/permissions";
import { ActionError, buttonClass } from "@/components/action-form";
import { Field } from "@/components/auth-ui";
import { ROLE_LABELS } from "@/lib/role-labels";
import { createInviteAction } from "./actions";
import { selectClass, VisibilityFields, type ChildOption } from "./member-row";

/** Copies the link, then says "Copied" for a moment. The link is also shown as text elsewhere. */
export function CopyLinkButton({ link, label, ariaLabel }: { link: string; label: string; ariaLabel: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function onClick() {
    try {
      await navigator.clipboard.writeText(link);
      setFailed(false);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  }

  return (
    <span className="flex flex-col gap-1">
      <button type="button" onClick={onClick} aria-label={ariaLabel} className={buttonClass("secondary")}>
        {copied ? "Copied" : label}
      </button>
      <span role="status" className="text-sm text-stone-700">
        {failed ? "Couldn't copy — select the link instead." : copied && <span className="sr-only">Copied</span>}
      </span>
    </span>
  );
}

export function InviteLink({ link }: { link: string }) {
  return <p className="text-sm break-all text-stone-700 select-all">{link}</p>;
}

/** Guardians pick a role and which children; inviters invite members, and a guardian approves. */
export function InviteForm({
  familyId,
  isGuardian,
  childOptions,
}: {
  familyId: string;
  isGuardian: boolean;
  childOptions: ChildOption[];
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [role, setRole] = useState<Role>("MEMBER");
  const [state, formAction, pending] = useActionState(
    async (prev: Awaited<ReturnType<typeof createInviteAction>> | null, formData: FormData) => {
      const result = await createInviteAction(familyId, prev, formData);
      if (result.ok) {
        formRef.current?.reset();
        setRole("MEMBER");
      }
      return result;
    },
    null,
  );

  // Submitting manually keeps the typed email on screen when the server says no.
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(() => formAction(formData));
  }

  const sent = state?.ok ? state.data : null;

  return (
    <div className="flex flex-col gap-4">
      <form ref={formRef} method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field
          label="Email"
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        {isGuardian ? (
          <>
            <label className="flex flex-col gap-1 text-sm font-medium">
              Role
              <select
                name="role"
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
                className={selectClass}
              >
                {Object.entries(ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {role === "GUARDIAN" ? (
              <p className="text-stone-700">Guardians always see every child.</p>
            ) : (
              <VisibilityFields legend="Children they see" childOptions={childOptions} />
            )}
          </>
        ) : (
          <p className="text-stone-700">A guardian will approve this before it&apos;s sent.</p>
        )}
        <button type="submit" disabled={pending} className={buttonClass()}>
          {pending ? "Sending…" : "Send invite"}
        </button>
        <ActionError state={state} />
      </form>

      {sent && (
        <div role="status" className="flex flex-col gap-2 rounded-xl border-2 border-green-300 bg-green-50 p-4">
          {sent.link ? (
            <>
              <p className="text-lg font-semibold">Invite ready</p>
              <p className="break-words text-stone-700">Send this link to {sent.email}.</p>
              <CopyLinkButton
                link={sent.link}
                label="Copy invite link"
                ariaLabel={`Copy invite link for ${sent.email}`}
              />
              <InviteLink link={sent.link} />
            </>
          ) : (
            <p>Invite for {sent.email} is waiting for a guardian to approve it.</p>
          )}
        </div>
      )}
    </div>
  );
}
