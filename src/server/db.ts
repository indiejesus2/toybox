import "server-only";
import type { PostgresBinding, PostgresContract } from "@prisma/composer-prisma-cloud/orm";
import type { Contract } from "@/prisma/contract";
import service from "../../service.mjs";

/** The app's Prisma-ORM-typed database binding, as the service declaration provides it. */
export type Db = PostgresBinding<PostgresContract<Contract>>;

/** A redacting box: the secret's text is only readable through `.expose()`. */
export interface SecretValue {
  expose(): string;
}

/** The service's input, as `service.mjs`'s schema declares it. */
export interface AppInput {
  authSecret: SecretValue;
  authBaseUrl: string;
  emailFrom: string;
  resendApiKey: SecretValue;
  blobToken: SecretValue;
}

interface Loaded {
  db: Db;
  input: AppInput;
}

let cached: Loaded | undefined;

/**
 * The service's dependencies and input, loaded once per process.
 * Call it from request handlers, server actions and pages — never at module scope:
 * `next build` imports every route module without the runtime environment.
 */
export function loadService(): Loaded {
  cached ??= service.load() as Loaded;
  return cached;
}

/** The Prisma ORM 8 client for the app's database. Same rule as `loadService()`: never at module scope. */
export function db(): Db["client"] {
  return loadService().db.client;
}

/**
 * The old Prisma ORM 7 client surface. The Prisma 8 client replaced it (queries go through
 * `db()`); this stands in its place so imports keep loading, and fails with a clear message.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a stand-in for the removed client's surface
export const prisma: any = new Proxy({}, {
  get() {
    throw new Error(
      "The Prisma ORM 7 client was removed. Use db() (the Prisma 8 client from service.load()) for queries.",
    );
  },
});
