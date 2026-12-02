import "server-only";
import { notFound } from "next/navigation";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";

export type ActionResult<T = void> =
  | { ok: true; data: T }
  /** `refresh`: what's on screen is out of date, so the form offers to reload it. */
  | { ok: false; error: string; refresh?: true }
  | { ok: false; duplicates: string[] };

/** Shown when an item action targets an item that is gone, hidden, or not in this family. */
export const STALE_ITEM_MESSAGE = "That item isn't here any more — it may have been removed.";

/**
 * Runs a service call for a Server Action and turns expected errors into a result the form can show.
 * NotFoundError renders the not-found page, unless `notFoundMessage` is given: then it becomes an
 * inline error (for actions on one thing in a list, where a late tap shouldn't replace the page).
 * Anything unexpected is rethrown.
 */
export async function runAction<T>(
  fn: () => Promise<T>,
  opts: { notFoundMessage?: string } = {},
): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof NotFoundError) {
      if (opts.notFoundMessage) return { ok: false, error: opts.notFoundMessage, refresh: true };
      notFound();
    }
    if (e instanceof ForbiddenError) return { ok: false, error: "You don't have permission to do that." };
    if (e instanceof ConflictError) return { ok: false, error: e.message, refresh: true };
    if (e instanceof ValidationError) return { ok: false, error: e.message };
    throw e;
  }
}

/** For page loads: a NotFoundError renders the not-found page; anything else is rethrown. */
export async function orNotFound<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
}
