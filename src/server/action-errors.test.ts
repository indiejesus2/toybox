import { describe, expect, it } from "vitest";
import { runAction } from "./action-errors";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "./errors";

describe("runAction", () => {
  it("wraps the result on success", async () => {
    await expect(runAction(async () => 42)).resolves.toEqual({ ok: true, data: 42 });
  });

  it("returns validation and conflict messages", async () => {
    await expect(runAction(() => Promise.reject(new ValidationError("Item name is required")))).resolves.toEqual({
      ok: false,
      error: "Item name is required",
    });
    await expect(runAction(() => Promise.reject(new ConflictError("Already updated")))).resolves.toEqual({
      ok: false,
      error: "Already updated",
    });
  });

  it("returns a friendly message for forbidden", async () => {
    await expect(runAction(() => Promise.reject(new ForbiddenError()))).resolves.toEqual({
      ok: false,
      error: "You don't have permission to do that.",
    });
  });

  it("turns not found into Next's not-found signal", async () => {
    await expect(runAction(() => Promise.reject(new NotFoundError()))).rejects.toMatchObject({
      digest: expect.stringContaining("404"),
    });
  });

  it("rethrows unexpected errors", async () => {
    const boom = new Error("boom");
    await expect(runAction(() => Promise.reject(boom))).rejects.toBe(boom);
  });
});
