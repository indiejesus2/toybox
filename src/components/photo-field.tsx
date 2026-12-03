"use client";

import { startTransition, useActionState, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import type { ActionResult } from "@/server/action-errors";
import { ActionError, buttonClass, type FormAction } from "@/components/action-form";
import { FormMessage } from "@/components/auth-ui";
import { PhotoThumbnail } from "@/components/photo-thumbnail";
import { MAX_PHOTO_BYTES, PHOTO_MESSAGE } from "@/domain/photos";
import { shrinkImage } from "@/lib/shrink-image";

/** Server Actions accept 4 MB (next.config.ts); keep room for the rest of the form. */
const UPLOAD_LIMIT = 4 * 1024 * 1024 - 64 * 1024;

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function jpegName(name: string): string {
  return `${name.replace(/\.[^.]*$/, "") || "photo"}.jpg`;
}

/**
 * A photo picker for a form: opens the camera or gallery on phones, shrinks the chosen photo in the
 * browser and puts the shrunk file back into the input, so the form submits that instead. Shows a
 * preview, and clears it when the form is reset. While the form saves, the button says "Saving photo…"
 * only if a photo was chosen.
 */
export function PhotoField({
  name = "photo",
  hasPhoto,
  current,
  ariaLabel,
  autoSubmit = false,
  pending = false,
  children,
}: {
  name?: string;
  /** Whether there's a saved photo already: the button says "Change photo" rather than "Add photo". */
  hasPhoto: boolean;
  /** The saved photo, shown until a new one is chosen. */
  current?: ReactNode;
  /** Accessible name when the visible label needs context, e.g. whose photo. */
  ariaLabel?: string;
  /** Submit the form as soon as the photo is ready. */
  autoSubmit?: boolean;
  /** The form is saving. */
  pending?: boolean;
  /** Shown beside the button, e.g. a Remove photo button. */
  children?: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pick = useRef(0);
  const [preview, setPreview] = useState<string | null>(null);
  const [unpreviewable, setUnpreviewable] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const input = inputRef.current;
    const form = input?.form;
    if (!input || !form) return;
    const onReset = () => {
      pick.current++;
      input.setCustomValidity("");
      setPreview(null);
      setUnpreviewable(null);
      setPreparing(false);
      setError(null);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);

  async function onChange(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    const thisPick = ++pick.current;
    setPreview(null);
    setUnpreviewable(null);
    setError(null);
    input.setCustomValidity("");
    if (!file) return;

    const refuse = () => {
      input.value = "";
      setError(PHOTO_MESSAGE);
    };
    if (file.size > MAX_PHOTO_BYTES) return refuse();

    setPreparing(true);
    input.setCustomValidity("The photo is still being prepared. Try again in a moment.");
    const shrunk = await shrinkImage(file);
    let previewUrl: string | null = null;
    if (shrunk !== file) previewUrl = await readAsDataUrl(shrunk).catch(() => null);
    if (thisPick !== pick.current) return; // a newer pick, or the form was reset
    setPreparing(false);
    input.setCustomValidity("");

    let upload: Blob = file;
    if (shrunk !== file) {
      try {
        const transfer = new DataTransfer();
        transfer.items.add(new File([shrunk], jpegName(file.name), { type: shrunk.type }));
        input.files = transfer.files;
        upload = shrunk;
      } catch {
        // No DataTransfer: the original goes up and the server shrinks it.
      }
    }
    if (upload.size > UPLOAD_LIMIT) return refuse();

    if (previewUrl && upload === shrunk) setPreview(previewUrl);
    else setUnpreviewable(file.name);
    if (autoSubmit) input.form?.requestSubmit();
  }

  const chosen = preview !== null || unpreviewable !== null;
  const label = preparing
    ? "Preparing photo…"
    : pending && chosen
      ? "Saving photo…"
      : hasPhoto || chosen
        ? "Change photo"
        : "Add photo";

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {preview ? <PhotoThumbnail src={preview} alt="Chosen photo" /> : !unpreviewable && current}
        <label
          className={`${buttonClass("secondary")} inline-flex cursor-pointer items-center has-[:disabled]:cursor-default has-[:disabled]:opacity-60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-amber-600`}
        >
          {label}
          <input
            ref={inputRef}
            type="file"
            name={name}
            accept="image/*"
            aria-label={ariaLabel}
            disabled={pending}
            onChange={onChange}
            className="sr-only"
          />
        </label>
        {children}
      </div>
      {unpreviewable && <p className="text-sm text-stone-700">Chosen: {unpreviewable}</p>}
      <FormMessage>{error}</FormMessage>
    </div>
  );
}

/**
 * A form that is just a photo picker: choosing a photo uploads it straight away. The picker is
 * emptied after every attempt, so the same photo can be picked again to retry after an error.
 */
export function PhotoUploadForm({
  action,
  hasPhoto,
  ariaLabel,
}: {
  action: FormAction;
  hasPhoto: boolean;
  ariaLabel?: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState<ActionResult<unknown> | null, FormData>(
    async (prev, formData) => {
      const result = await action(prev, formData);
      // Success or failure, empty the picker: after a failure, choosing the same photo again must
      // fire a new change (and so a new attempt). The error stays, as it lives in `state`.
      formRef.current?.reset();
      return result;
    },
    null,
  );

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(() => formAction(formData));
  }

  return (
    <form ref={formRef} method="post" onSubmit={onSubmit} className="flex flex-col gap-1">
      <PhotoField hasPhoto={hasPhoto} ariaLabel={ariaLabel} autoSubmit pending={pending} />
      <ActionError state={state} />
    </form>
  );
}
