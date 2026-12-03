"use client";

import { startTransition, useActionState, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { ActionResult } from "@/server/action-errors";
import { ActionError, buttonClass, type FormAction } from "@/components/action-form";
import { Field, FormMessage } from "@/components/auth-ui";
import { PhotoField } from "@/components/photo-field";
import { PhotoThumbnail, photoUrl } from "@/components/photo-thumbnail";
import { CATEGORY_LABELS } from "@/lib/item-categories";

export interface EditableFields {
  name: string;
  url: string | null;
  category: string | null;
  note: string | null;
  photoId: string | null;
}

/** Guardians often add several things of the same kind in a row, so Has/Planned stays selected. */
function clearKeepingStatus(form: HTMLFormElement, status: FormDataEntryValue | null) {
  form.reset();
  for (const radio of form.querySelectorAll<HTMLInputElement>('input[type="radio"][name="status"]')) {
    radio.checked = radio.value === status;
  }
}

const inputClass = "min-h-11 rounded-lg border border-current/30 bg-white px-3 text-base font-normal";

/**
 * Add mode (no `item`): guardians choose "Already has" or "Planning to give"; everyone else plans.
 * Edit mode: every field is submitted, because updateItem replaces them all. A photo is optional in
 * both; in edit mode an existing photo can also be removed straight away.
 */
export function ItemForm({
  action,
  childName,
  isGuardian = false,
  item,
  removePhotoAction,
  onDone,
}: {
  action: FormAction;
  childName: string;
  isGuardian?: boolean;
  item?: EditableFields;
  removePhotoAction?: FormAction;
  onDone?: () => void;
}) {
  const editing = item !== undefined;
  const formRef = useRef<HTMLFormElement>(null);
  const [dismissed, setDismissed] = useState<ActionResult<unknown> | null>(null);
  const [state, formAction, pending] = useActionState<ActionResult<unknown> | null, FormData>(
    async (prev, formData) => {
      const result = await action(prev, formData);
      if (result.ok) {
        if (editing) onDone?.();
        else if (formRef.current) clearKeepingStatus(formRef.current, formData.get("status"));
      }
      return result;
    },
    null,
  );

  const [removeState, removePhoto, removing] = useActionState<ActionResult<unknown> | null, FormData>(
    async (prev, formData) => (removePhotoAction ? removePhotoAction(prev, formData) : null),
    null,
  );

  const photoError =
    state?.ok && state.data && typeof state.data === "object" && "photoError" in state.data
      ? (state.data.photoError as string | undefined)
      : undefined;
  const duplicates = state && !state.ok && "duplicates" in state && state !== dismissed ? state.duplicates : null;

  // Submitting manually keeps the typed values on screen when the server says no.
  function submit(form: HTMLFormElement, confirmDuplicate: boolean) {
    const formData = new FormData(form);
    if (confirmDuplicate) formData.set("confirmDuplicate", "true");
    startTransition(() => formAction(formData));
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    submit(e.currentTarget, false);
  }

  return (
    <form ref={formRef} method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      {duplicates && (
        <div role="alert" className="flex flex-col gap-3 rounded-xl border-2 border-amber-400 bg-amber-100 p-4 text-amber-950">
          <p className="text-lg font-semibold">This might be a duplicate</p>
          <ul className="flex list-disc flex-col gap-1 pl-5">
            {duplicates.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending}
              className={buttonClass("primary")}
              onClick={() => formRef.current && submit(formRef.current, true)}
            >
              {pending ? "Saving…" : "Save anyway"}
            </button>
            <button type="button" className={buttonClass("secondary")} onClick={() => setDismissed(state)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {!editing &&
        (isGuardian ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">This is something {childName}…</legend>
            <StatusOption value="HAS" defaultChecked>
              Already has
            </StatusOption>
            <StatusOption value="PLANNED">Planning to give</StatusOption>
          </fieldset>
        ) : (
          <input type="hidden" name="status" value="PLANNED" />
        ))}

      <Field label="What is it?" name="name" required maxLength={200} autoComplete="off" defaultValue={item?.name} />
      <Field
        label="Link (optional)"
        name="url"
        type="text"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={2000}
        placeholder="https://…"
        defaultValue={item?.url ?? ""}
      />
      <label className="flex flex-col gap-1 text-sm font-medium">
        Category (optional)
        <select name="category" defaultValue={item?.category ?? ""} className={inputClass}>
          <option value="">No category</option>
          {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Note (optional)
        <textarea name="note" rows={3} maxLength={1000} defaultValue={item?.note ?? ""} className={`${inputClass} py-2`} />
      </label>

      <PhotoField
        hasPhoto={Boolean(item?.photoId)}
        current={item?.photoId && <PhotoThumbnail src={photoUrl(item.photoId)} alt={item.name} />}
        pending={pending}
      >
        {item?.photoId && removePhotoAction && (
          <button
            type="button"
            disabled={removing || pending}
            className={buttonClass("danger")}
            onClick={() => {
              if (window.confirm(`Remove the photo of “${item.name}”?`)) startTransition(() => removePhoto(new FormData()));
            }}
          >
            {removing ? "Removing…" : "Remove photo"}
          </button>
        )}
      </PhotoField>
      <ActionError state={removeState} />

      <ActionError state={state} />
      {photoError && <FormMessage>Added without the photo. {photoError}</FormMessage>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={buttonClass("primary")}>
          {pending ? "Saving…" : editing ? "Save changes" : "Add"}
        </button>
        {editing && (
          <button type="button" className={buttonClass("secondary")} onClick={onDone}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

function StatusOption({ value, defaultChecked, children }: { value: string; defaultChecked?: boolean; children: ReactNode }) {
  return (
    <label className="flex min-h-11 items-center gap-3 rounded-lg border border-stone-300 bg-white px-3 text-base">
      <input type="radio" name="status" value={value} defaultChecked={defaultChecked} required className="size-5" />
      {children}
    </label>
  );
}

/** Shows an item's details with an Edit button that swaps them for the form in edit mode. */
export function EditableItem({
  item,
  childName,
  updateAction,
  removePhotoAction,
  actions,
  children,
}: {
  item: EditableFields;
  childName: string;
  updateAction: FormAction;
  removePhotoAction: FormAction;
  actions: ReactNode;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <ItemForm
        action={updateAction}
        childName={childName}
        item={item}
        removePhotoAction={removePhotoAction}
        onDone={() => setEditing(false)}
      />
    );
  }
  return (
    <>
      {children}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-label={`Edit ${item.name}`}
          className={buttonClass("secondary")}
          onClick={() => setEditing(true)}
        >
          Edit
        </button>
        {actions}
      </div>
    </>
  );
}
