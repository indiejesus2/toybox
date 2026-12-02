"use client";

import { useState, useTransition } from "react";
import type { ChildAccess } from "@/domain/permissions";
import { ActionError, ActionForm, buttonClass } from "@/components/action-form";
import type { ActionResult } from "@/server/action-errors";
import type { MemberView } from "@/server/members";
import { ROLE_LABELS } from "@/lib/role-labels";
import { changeRoleAction, leaveFamilyAction, removeMemberAction, setVisibilityAction } from "./actions";

export interface ChildOption {
  id: string;
  name: string;
}

export const selectClass = "min-h-11 rounded-lg border border-current/30 bg-white px-3 text-base font-normal";

/**
 * "Sees all children" or "Only these children" with a checkbox per child. The checkboxes show only
 * while "Only these children" is picked; CSS does that, so a form reset puts everything back.
 */
export function VisibilityFields({
  legend,
  childOptions,
  childAccess = "ALL",
  checkedIds = [],
}: {
  legend: string;
  childOptions: ChildOption[];
  childAccess?: ChildAccess;
  checkedIds?: string[];
}) {
  return (
    <fieldset className="group/vis flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <RadioOption value="ALL" defaultChecked={childAccess === "ALL"}>
        Sees all children
      </RadioOption>
      <RadioOption value="SELECTED" defaultChecked={childAccess === "SELECTED"}>
        Only these children
      </RadioOption>
      <div className="hidden flex-col gap-2 pl-6 group-has-[input[value=SELECTED]:checked]/vis:flex">
        {childOptions.length === 0 ? (
          <p className="text-stone-700">There are no children yet.</p>
        ) : (
          childOptions.map((child) => (
            <label key={child.id} className="flex min-h-11 items-center gap-3 text-base">
              <input
                type="checkbox"
                name="childIds"
                value={child.id}
                defaultChecked={checkedIds.includes(child.id)}
                className="size-5"
              />
              {child.name}
            </label>
          ))
        )}
      </div>
    </fieldset>
  );
}

function RadioOption({
  value,
  defaultChecked,
  children,
}: {
  value: ChildAccess;
  defaultChecked: boolean;
  children: string;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 rounded-lg border border-stone-300 bg-white px-3 text-base">
      <input type="radio" name="childAccess" value={value} defaultChecked={defaultChecked} className="size-5" />
      {children}
    </label>
  );
}

export function MemberRow({
  member,
  familyId,
  familyName,
  childOptions,
  canManage,
}: {
  member: MemberView;
  familyId: string;
  familyName: string;
  childOptions: ChildOption[];
  /** The viewer is a guardian: show contact details, visibility and the manage controls. */
  canManage: boolean;
}) {
  const isGuardianRow = member.role === "GUARDIAN";
  const sees =
    isGuardianRow || member.childAccess === "ALL"
      ? "Sees all children"
      : `Sees ${
          childOptions
            .filter((c) => member.visibleChildIds?.includes(c.id))
            .map((c) => c.name)
            .join(", ") || "no children"
        }`;

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
      <p className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold break-words">{member.name}</span>
        {member.isYou && (
          <span className="rounded-full bg-amber-200 px-2 py-0.5 text-sm font-medium text-amber-950">You</span>
        )}
        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-sm text-stone-700">
          {ROLE_LABELS[member.role]}
        </span>
      </p>
      {(member.email || member.phone) && (
        <p className="flex flex-col text-stone-700">
          {member.email && <span className="break-all">{member.email}</span>}
          {member.phone && <span>{member.phone}</span>}
        </p>
      )}
      {canManage && <p className="text-stone-700">{sees}</p>}

      {canManage && (
        <details className="group/manage">
          <summary className="flex min-h-11 w-fit cursor-pointer items-center font-medium text-amber-800 underline">
            Manage<span className="sr-only"> {member.name}</span>
          </summary>
          <div className="mt-3 flex flex-col gap-5 border-t border-amber-100 pt-3">
            <ActionForm
              action={changeRoleAction.bind(null, familyId, member.membershipId)}
              submitLabel="Save role"
              pendingLabel="Saving…"
              ariaLabel={`Save role for ${member.name}`}
              variant="secondary"
              successMessage="Role saved."
              resetOnSuccess={false}
              className="flex flex-col gap-2"
            >
              <label className="flex flex-col gap-1 text-sm font-medium">
                Role
                <select name="role" defaultValue={member.role} className={selectClass}>
                  {Object.entries(ROLE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </ActionForm>

            {isGuardianRow ? (
              <p className="text-stone-700">Guardians always see every child.</p>
            ) : (
              <ActionForm
                action={setVisibilityAction.bind(null, familyId, member.membershipId)}
                submitLabel="Save children"
                pendingLabel="Saving…"
                ariaLabel={`Save which children ${member.name} sees`}
                variant="secondary"
                successMessage="Saved."
                resetOnSuccess={false}
                className="flex flex-col gap-2"
              >
                <VisibilityFields
                  legend="Children they see"
                  childOptions={childOptions}
                  childAccess={member.childAccess ?? "ALL"}
                  checkedIds={member.visibleChildIds ?? []}
                />
              </ActionForm>
            )}

            {!member.isYou && (
              <ActionForm
                action={removeMemberAction.bind(null, familyId, member.membershipId)}
                submitLabel="Remove"
                pendingLabel="Removing…"
                ariaLabel={`Remove ${member.name}`}
                variant="danger"
                confirmMessage={`Remove ${member.name} from ${familyName}? Their planned gifts stay.`}
                className="flex flex-col gap-1"
              />
            )}
          </div>
        </details>
      )}
    </li>
  );
}

/** Leaves with a full page load, so no hidden page of this family stays around in the tab. */
export function LeaveFamily({ familyId, familyName }: { familyId: string; familyName: string }) {
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();

  function onClick() {
    if (!window.confirm(`Leave ${familyName}? Your planned gifts stay for the family.`)) return;
    startTransition(async () => {
      const result = await leaveFamilyAction(familyId);
      // replace: Back shouldn't return to a family you have left.
      if (result.ok) window.location.replace("/families");
      else setState(result);
    });
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button type="button" disabled={pending} onClick={onClick} className={buttonClass("danger")}>
        {pending ? "Leaving…" : "Leave family"}
      </button>
      <ActionError state={state} />
    </div>
  );
}
