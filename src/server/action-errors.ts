import "server-only";
import { notFound } from "next/navigation";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";

export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string }
  | { ok: false; duplicates: string[] };

/**
 * Runs a service call for a Server Action and turns expected errors into a result the form can show.
 * NotFoundError renders the not-found page; anything unexpected is rethrown.
 */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    if (e instanceof ForbiddenError) return { ok: false, error: "You don't have permission to do that." };
    if (e instanceof ValidationError || e instanceof ConflictError) return { ok: false, error: e.message };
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
