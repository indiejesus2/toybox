import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";

// Built lazily: route modules are imported by `next build` without the runtime environment.
let cached: ReturnType<typeof toNextJsHandler> | undefined;

function handlers() {
  cached ??= toNextJsHandler(auth());
  return cached;
}

export const GET = (...args: Parameters<ReturnType<typeof toNextJsHandler>["GET"]>) => handlers().GET(...args);
export const POST = (...args: Parameters<ReturnType<typeof toNextJsHandler>["POST"]>) => handlers().POST(...args);
