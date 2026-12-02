# Toybox Phase 1 (Core) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A guardian can sign up (email verified), create a family, add children, and keep each child's **Has** list and **Planned** gifts (with optional product link and a duplicate warning), including the "given → guardian confirms → Has" flow. All permission rules for Guardian / Inviter / Member and per-child visibility are enforced server-side and covered by tests.

**Architecture:** Pure domain modules (`src/domain/`) hold the permission rules and duplicate matching with no I/O. Server service modules (`src/server/`) load data with Prisma, build an `Actor` for the signed-in user, ask the domain modules, and throw typed errors. Next.js pages and Server Actions are thin: `requireUser()` → service call → render / map errors.

**Tech Stack:** Next.js 16 (App Router, Cache Components on), React 19, TypeScript, Tailwind 4, Prisma 7 (`prisma@^7`, not the 8.x RC) with Postgres via `@prisma/adapter-pg`, Better Auth (email + password), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-toybox-design.md`

**Phasing:** The spec is delivered in three plans, each shippable on its own:
1. **This plan — Core:** auth, families, children, items, duplicate warning, gift confirmation.
2. **Membership:** invites (guardian direct / inviter pending approval), invite expiry (14 days) and revocation, member list, role changes, child-visibility UI, removal and "(former member)" handling, last-guardian rule.
3. **Media & delivery:** photos (private bucket, resize, authorized serving), PWA manifest/install, real email delivery (Resend) and guardian notification emails, deployment.

## Global Constraints

- Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code (AGENTS.md). Next 16 specifics that matter here: request interception lives in `src/proxy.ts` exporting `proxy` (the `middleware` name is deprecated); page `params`/`searchParams` are `Promise`s; `cacheComponents: true` is set in `next.config.ts`, so anything that reads the session (`headers()`/`cookies()`) must render inside a `<Suspense>` boundary. Do not use `use cache` on any permission-filtered data in this phase.
- Every Server Action and Route Handler re-checks the session (`requireUser()`) and calls a service function; components and actions never call Prisma directly.
- All permission decisions go through `src/domain/permissions.ts`.
- A user who is not a family member, or a member asking for a child they cannot see, gets **not found** (never "forbidden") so existence isn't revealed. A member who can see the thing but lacks the role gets `ForbiddenError`.
- Product links: only `http:` / `https:` URLs are accepted; anything else is a `ValidationError` with message `Links must start with http:// or https://`. Links render with `target="_blank" rel="noopener noreferrer"`.
- Text limits (after trimming; empty after trim is invalid): family name 1–100, child name 1–100, item name 1–200, item note 0–1000, URL 0–2000.
- Items copy the planner's display name into `fromName` at creation (spec: gifts survive the person leaving).
- Duplicate warning copy (exact, curly quotes):
  - planned/pending, same child: `{fromName ?? "Someone"} is already planning “{itemName}”.`
  - planned/pending, sibling: `{fromName ?? "Someone"} is already planning “{itemName}” for {childName}.`
  - has (either child): `{childName} already has “{itemName}”.`
  - match on a child the actor cannot see: `Someone in this family already has something similar.` (at most once per check)
- In development and tests, email is logged to the console by `sendEmail`; no real email provider in this phase.
- Mobile-first UI: single column, content max width `max-w-md`, tap targets ≥ 44px tall.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Guessing a hidden child's URL.** A SELECTED-access member opening `/families/{f}/children/{hiddenChild}` (or posting an action with that id) must get not found. → test in Task 4 (`getChildView` / `addItem` on hidden child throw `NotFoundError`).
2. **Duplicate warning leaking hidden children.** A match on a child the actor can't see must produce only the generic sentence, no names. → tests in Task 2 and Task 5.
3. **Dangerous or junk links** (`javascript:alert(1)`, `ftp://…`, `not a url`). Rejected, never stored. → tests in Task 2 (`normalizeProductUrl` → `null`) and Task 5 (`addItem` throws `ValidationError`).
4. **Double confirm / stale actions.** Two guardians confirm the same gift, or someone marks given an item already confirmed or deleted → second call throws `ConflictError` (or `NotFoundError` if deleted), shown as a friendly message, no crash. → test in Task 5.
5. **Whitespace-only and over-long names.** `"   "` child or item names rejected; 201-char item name rejected. → tests in Task 4 and Task 5.

---

## File Structure

```
prisma.config.ts                      Prisma 7 config (schema path, DATABASE_URL)
prisma/schema.prisma                  Better Auth models + Family/Child/Membership/MembershipChild/Item
prisma/seed.ts                        Dev seed: one family, guardian/inviter/member users (Task 6)
vitest.config.mts                     Vitest: node env, test DB, server-only alias
.env.example                          DATABASE_URL, TEST_DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL
src/domain/permissions.ts (+ .test)   Pure role/visibility rules
src/domain/duplicates.ts (+ .test)    Pure name/URL matching and warning copy
src/domain/validation.ts (+ .test)    Pure trimming/length/URL validation
src/server/db.ts                      Prisma client singleton
src/server/errors.ts                  NotFoundError, ForbiddenError, ValidationError, ConflictError
src/server/email.ts                   sendEmail (console transport)
src/server/auth.ts                    Better Auth server config
src/server/session.ts                 getCurrentUser / requireUser (DAL)
src/server/families.ts (+ .test)      Family/child services + getActor
src/server/items.ts (+ .test)         Item services
src/server/action-errors.ts           Map service errors to action results / notFound()
src/test/setup-db.ts, factories.ts    Test DB reset + factories; global-setup.ts runs migrations
src/lib/auth-client.ts                Better Auth React client
src/proxy.ts                          Optimistic redirect to /sign-in for /families/*
src/app/api/auth/[...all]/route.ts    Better Auth handler
src/app/(auth)/sign-up|sign-in|verify-email|forgot-password|reset-password/page.tsx
src/app/page.tsx                      Landing (replaces boilerplate)
src/app/families/page.tsx, actions.ts
src/app/families/[familyId]/page.tsx, actions.ts
src/app/families/[familyId]/children/[childId]/page.tsx, actions.ts, item-form.tsx
```

---

### Task 1: Test tooling + permission rules

**Files:**
- Create: `vitest.config.mts`, `src/domain/permissions.ts`, `src/domain/permissions.test.ts`
- Modify: `package.json` (scripts `test`, `test:watch`; devDeps `vitest`, `vite-tsconfig-paths`)

**Interfaces:**
- Produces:
  ```ts
  export type Role = "GUARDIAN" | "INVITER" | "MEMBER";
  export type ChildAccess = "ALL" | "SELECTED";
  export type ItemStatus = "HAS" | "PLANNED" | "GIVEN_PENDING";
  export interface Actor { userId: string; familyId: string; role: Role; childAccess: ChildAccess; visibleChildIds: string[] }
  export interface ItemRef { childId: string; status: ItemStatus; fromUserId: string | null }
  export function canViewChild(a: Actor, childId: string): boolean
  export function canManageChildren(a: Actor): boolean
  export function canAddHasItem(a: Actor, childId: string): boolean
  export function canPlanGift(a: Actor, childId: string): boolean
  export function canEditItem(a: Actor, item: ItemRef): boolean      // also used for delete
  export function canMarkGiven(a: Actor, item: ItemRef): boolean
  export function canConfirmGiven(a: Actor, item: ItemRef): boolean  // also used for reject
  ```

Rules: guardians see every child regardless of `childAccess`; others see all children when `ALL`, only `visibleChildIds` when `SELECTED`. Only guardians manage children and add Has items. Anyone who can see the child plans gifts. Edit/delete: guardian (child visible) any item; otherwise only own `PLANNED` item on a visible child. Mark given: item is `PLANNED` and (guardian, or own item on visible child). Confirm/reject: guardian and item is `GIVEN_PENDING`. Every rule also requires `canViewChild`.

- [ ] **Step 1:** `npm i -D vitest vite-tsconfig-paths`; add scripts `"test": "vitest run"`, `"test:watch": "vitest"`. Create `vitest.config.mts` with `plugins: [tsconfigPaths()]`, `test.environment: "node"`, `test.include: ["src/**/*.test.ts"]`. (DB settings are added in Task 3.)
- [ ] **Step 2: Write failing tests** in `permissions.test.ts`, using a helper `actor(overrides)` defaulting to `{userId:"u1", familyId:"f1", role:"MEMBER", childAccess:"ALL", visibleChildIds:[]}`:
  - `guardian with SELECTED access still sees every child` → `canViewChild({...role:"GUARDIAN", childAccess:"SELECTED", visibleChildIds:[]}, "c9")` is `true`
  - `SELECTED member sees only listed children` → `c1` true, `c2` false for `visibleChildIds:["c1"]`
  - `only guardians manage children and add Has items`: MEMBER and INVITER false, GUARDIAN true
  - `member plans gifts only for visible children`
  - `member edits own planned gift but not others' or Has items`: own PLANNED true; other user's PLANNED false; own GIVEN_PENDING false; HAS false
  - `member cannot edit own gift on a child they can no longer see` → false
  - `mark given requires PLANNED`: own GIVEN_PENDING → false; guardian on others' PLANNED → true
  - `only guardians confirm, and only GIVEN_PENDING`: member false; guardian on PLANNED false; guardian on GIVEN_PENDING true
- [ ] **Step 3:** Run `npm test` → FAIL (module not found).
- [ ] **Step 4:** Implement `src/domain/permissions.ts` per the interface and rules above.
- [ ] **Step 5:** Run `npm test` → all pass.
- [ ] **Step 6:** Commit `feat: add vitest and permission rules`.

---

### Task 2: Validation + duplicate matching

**Files:**
- Create: `src/domain/validation.ts`, `src/domain/validation.test.ts`, `src/domain/duplicates.ts`, `src/domain/duplicates.test.ts`

**Interfaces:**
- Consumes: `ItemStatus` from Task 1.
- Produces:
  ```ts
  // validation.ts
  export class ValidationError extends Error {}   // moved/re-exported by src/server/errors.ts in Task 3
  export function cleanText(value: unknown, field: string, opts: { min: number; max: number }): string        // trims; throws ValidationError(`${field} must be between ${min} and ${max} characters`)
  export function cleanOptionalText(value: unknown, field: string, max: number): string | null               // "" / whitespace → null
  export function cleanUrl(value: unknown): { url: string; urlKey: string } | null                            // empty → null; invalid → ValidationError("Links must start with http:// or https://"); >2000 chars → ValidationError
  // duplicates.ts
  export function normalizeProductUrl(raw: string): string | null
  export function namesMatch(a: string, b: string): boolean
  export interface ExistingItem { id: string; childId: string; childName: string; name: string; urlKey: string | null; status: ItemStatus; fromName: string | null }
  export interface Candidate { childId: string; name: string; urlKey: string | null }
  export type DuplicateMatch = { kind: "visible"; item: ExistingItem; sameChild: boolean } | { kind: "hidden" }
  export function findDuplicates(c: Candidate, items: ExistingItem[], canSee: (childId: string) => boolean, excludeItemId?: string): DuplicateMatch[]
  export function describeDuplicate(m: DuplicateMatch): string
  ```

`normalizeProductUrl`: parse with `new URL`; return `null` unless protocol is `http:`/`https:`. Host lowercased with leading `www.` / `smile.` removed. If host is `amazon.<tld>` or `amazon.co.<tld>`, extract the 10-char ASIN from `/dp/{ASIN}`, `/gp/product/{ASIN}` or `/gp/aw/d/{ASIN}` (anywhere in the path) and return `amazon:{ASIN uppercased}`. Otherwise return `{host}{pathname}` with the trailing `/` removed; query and hash dropped.

`namesMatch`: normalize both (lowercase, replace non-alphanumerics with space, collapse whitespace, trim). Match if equal; or token-set Jaccard ≥ 0.6; or the shorter has ≥ 2 tokens and all of them are in the longer.

`findDuplicates`: an item matches if `namesMatch` or both `urlKey`s are non-null and equal. Skip `excludeItemId`. Visible matches (where `canSee(item.childId)`) are all returned in input order; if any non-visible item matches, append exactly one `{kind:"hidden"}`. `describeDuplicate` produces the exact copy in Global Constraints.

- [ ] **Step 1: Write failing tests:**
  - `cleanText trims and rejects whitespace-only` → `cleanText("  Maya ", "Name", {min:1,max:100})` = `"Maya"`; `"   "` throws `ValidationError`
  - `cleanText rejects over-long` → 201 × `"a"` with max 200 throws
  - `cleanUrl rejects non-http links` → `"javascript:alert(1)"`, `"ftp://x.com/a"`, `"not a url"` each throw with message `Links must start with http:// or https://`; `""` → `null`
  - `amazon links reduce to ASIN` → `https://www.amazon.com/Some-Name/dp/B07XYZ1234/ref=sr_1?tag=x` and `https://amazon.com/gp/product/b07xyz1234` both → `"amazon:B07XYZ1234"`
  - `other links drop query, hash and trailing slash` → `https://www.Target.com/p/toy/-/A-123/?ref=abc#top` → `"target.com/p/toy/-/A-123"`
  - `namesMatch`: `("Wooden Train Set", "wooden train-set!")` true; `("LEGO Classic Bricks", "LEGO Classic Creative Bricks")` true; `("Uno", "Uno Flip")` false; `("Train", "Plane")` false
  - `findDuplicates matches by URL even with different names`
  - `findDuplicates excludes the item being edited`
  - `hidden child matches collapse to one generic warning` → two matches on an unseen child yield `[{kind:"hidden"}]`, and `describeDuplicate` of it is `Someone in this family already has something similar.` with no child or item name
  - `describeDuplicate copy` → one assertion per bullet in Global Constraints (planned same child with `fromName:"Uncle Ben"`, planned sibling `for Maya`, has, `fromName:null` → `Someone is already planning …`)
- [ ] **Step 2:** Run `npm test` → new tests FAIL.
- [ ] **Step 3:** Implement `validation.ts` and `duplicates.ts`.
- [ ] **Step 4:** Run `npm test` → all pass.
- [ ] **Step 5:** Commit `feat: add input validation and duplicate matching`.

---

### Task 3: Database, auth server config, test DB harness

**Files:**
- Create: `prisma.config.ts`, `prisma/schema.prisma`, `src/server/db.ts`, `src/server/errors.ts`, `src/server/email.ts`, `src/server/auth.ts`, `src/test/global-setup.ts`, `src/test/setup-db.ts`, `src/test/factories.ts`, `src/test/empty.ts`, `src/server/auth.test.ts`, `.env.example`
- Modify: `package.json` (deps: `prisma@^7`, `@prisma/client@^7`, `@prisma/adapter-pg`, `pg`, `better-auth`, `server-only`; scripts `db:dev`, `db:migrate`, `postinstall: "prisma generate"`), `.gitignore` (add `!.env.example`, `/src/generated/`), `vitest.config.mts`

**Interfaces:**
- Produces:
  ```ts
  // db.ts
  export const prisma: PrismaClient   // global singleton in dev; import "server-only"
  // errors.ts
  export class NotFoundError extends Error {}; export class ForbiddenError extends Error {}; export class ConflictError extends Error {}
  export { ValidationError } from "@/domain/validation"
  // email.ts
  export async function sendEmail(msg: { to: string; subject: string; text: string }): Promise<void>   // console.info
  // auth.ts
  export const auth   // betterAuth(...) instance
  // test helpers
  export async function resetDb(): Promise<void>                       // TRUNCATE all app + auth tables CASCADE
  export async function createTestUser(name?: string): Promise<{ id: string; name: string; email: string }>   // inserts User directly, emailVerified true, unique email
  export async function createTestFamily(opts: { guardian: { id: string }; childNames?: string[]; members?: Array<{ user: { id: string }; role: Role; childAccess?: ChildAccess; visibleChildNames?: string[] }> }): Promise<{ familyId: string; childIds: Record<string, string> }>
  ```

Schema (in addition to Better Auth's `User`, `Session`, `Account`, `Verification`, generated with `npx @better-auth/cli generate` from `auth.ts`):
- enums `Role { GUARDIAN INVITER MEMBER }`, `ChildAccess { ALL SELECTED }`, `ItemStatus { HAS PLANNED GIVEN_PENDING }`, `ItemCategory { TOY BOOK GAME OTHER }`
- `Family { id String @id @default(cuid()); name; createdAt }`
- `Child { id; familyId → Family (onDelete Cascade); name; birthday DateTime? @db.Date; createdAt; @@index([familyId]) }`
- `Membership { id; familyId → Family (Cascade); userId → User (Cascade); role Role; childAccess ChildAccess @default(ALL); createdAt; @@unique([familyId, userId]) }`
- `MembershipChild { membershipId → Membership (Cascade); childId → Child (Cascade); @@id([membershipId, childId]) }`
- `Item { id; childId → Child (Cascade); name; note String?; category ItemCategory?; url String?; urlKey String?; status ItemStatus; fromUserId String? → User (onDelete SetNull); fromName String?; givenAt DateTime?; createdAt; updatedAt @updatedAt; @@index([childId]) }`
- `User.phone String?` (Better Auth additional field)

Generator: `prisma-client` with `output = "../src/generated/prisma"`; import the client from `@/generated/prisma/client`. Construct with `new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) })`. Check the Prisma 7 docs for the exact config shape.

Auth config: `prismaAdapter(prisma, { provider: "postgresql" })`; `emailAndPassword: { enabled: true, requireEmailVerification: true, minPasswordLength: 8, sendResetPassword }`; `emailVerification: { sendOnSignUp: true, autoSignInAfterVerification: true, sendVerificationEmail }` (both senders call `sendEmail` with the URL in `text`); `user.additionalFields.phone: { type: "string", required: false, input: true }`; `plugins: [nextCookies()]`.

Local DB: `npm run db:dev` runs `prisma dev` (local Postgres, no Docker). Run a second instance for tests (named `toybox-test`; see `npx prisma dev --help`). Put each connection string in `.env` as `DATABASE_URL` / `TEST_DATABASE_URL`. `.env.example` lists all four variables with placeholder values.

Vitest DB wiring: in `vitest.config.mts`, `const env = loadEnv("test", process.cwd(), "")` and set `test.env = { ...env, DATABASE_URL: env.TEST_DATABASE_URL }`; `test.globalSetup = "src/test/global-setup.ts"` (runs `prisma migrate deploy` against the test URL via `execSync`); `test.fileParallelism = false`; `resolve.alias["server-only"] = "src/test/empty.ts"` (absolute path).

- [ ] **Step 1:** Install the deps, write `prisma.config.ts`, `auth.ts`, `email.ts`, `db.ts`, `errors.ts`, then generate the Better Auth models into `schema.prisma` and add the app models above.
- [ ] **Step 2:** Start the dev DB, then `npx prisma migrate dev --name init`. Expected: migration created, client generated into `src/generated/prisma`.
- [ ] **Step 3: Write failing test** `auth.test.ts` (`beforeEach(resetDb)`):
  - `sign-up stores optional phone and sends a verification email` → `vi.spyOn(emailModule, "sendEmail")`; `await auth.api.signUpEmail({ body: { name: "Grandma", email: "g@example.test", password: "correct-horse-1", phone: "555-0100" } })`; user row has `phone === "555-0100"`, `emailVerified === false`; `sendEmail` called once with `to: "g@example.test"` and `text` containing `http`
  - `sign-up without phone works` → `phone` is `null`
  - `factories create a family with memberships` → `createTestFamily({guardian, childNames:["Maya","Leo"], members:[{user:m, role:"MEMBER", childAccess:"SELECTED", visibleChildNames:["Maya"]}]})` produces one `MembershipChild` row for Maya
- [ ] **Step 4:** Run `npm test` → FAIL until the helpers exist. Implement the test helpers. Run again → PASS.
- [ ] **Step 5:** Commit `feat: add prisma schema, better-auth config and test db harness`.

---

### Task 4: Family and child services

**Files:**
- Create: `src/server/families.ts`, `src/server/families.test.ts`

**Interfaces:**
- Consumes: `prisma`, errors, `Actor`/`canViewChild`/`canManageChildren`, `cleanText`.
- Produces:
  ```ts
  export async function getActor(userId: string, familyId: string): Promise<Actor>                 // NotFoundError if no membership
  export async function createFamily(userId: string, input: { name: unknown }): Promise<{ id: string }>   // creator → GUARDIAN, childAccess ALL
  export async function listFamiliesForUser(userId: string): Promise<Array<{ id: string; name: string; role: Role }>>
  export async function addChild(userId: string, familyId: string, input: { name: unknown; birthday?: unknown }): Promise<{ id: string }>   // ForbiddenError unless guardian; birthday "" → null, else YYYY-MM-DD
  export interface ChildSummary { id: string; name: string; birthday: Date | null; hasCount: number; plannedCount: number }   // plannedCount includes GIVEN_PENDING
  export async function getFamilyView(userId: string, familyId: string): Promise<{ family: { id: string; name: string }; actor: Actor; children: ChildSummary[] }>   // only children canViewChild, ordered by createdAt
  ```

- [ ] **Step 1: Write failing tests** (`beforeEach(resetDb)`):
  - `creator becomes guardian` → `listFamiliesForUser` returns `[{name:"The Garcias", role:"GUARDIAN"}]`
  - `family name is trimmed and required` → `"   "` throws `ValidationError`
  - `non-member gets not found` → `getFamilyView(stranger.id, familyId)` rejects `NotFoundError`
  - `member cannot add a child` → `ForbiddenError`; `inviter cannot add a child` → `ForbiddenError`
  - `whitespace child name rejected` → guardian `addChild(..., {name:"  "})` throws `ValidationError`
  - `SELECTED member only sees allowed children` → children `[Maya, Leo]`, member sees `["Maya"]`
  - `ALL member sees children added later` → add `Sam` after the member joined; member sees 3
  - `counts include pending gifts in planned` → seed 1 HAS, 1 PLANNED, 1 GIVEN_PENDING item → `hasCount 1, plannedCount 2`
- [ ] **Step 2:** Run `npm test -- families` → FAIL.
- [ ] **Step 3:** Implement `families.ts`. `getActor` loads the membership with its `MembershipChild` ids.
- [ ] **Step 4:** Run `npm test -- families` → PASS.
- [ ] **Step 5:** Commit `feat: add family and child services`.

---

### Task 5: Item services

**Files:**
- Create: `src/server/items.ts`, `src/server/items.test.ts`

**Interfaces:**
- Consumes: `getActor` (Task 4); permissions (Task 1); `cleanText`, `cleanOptionalText`, `cleanUrl`, `findDuplicates`, `describeDuplicate` (Task 2).
- Produces:
  ```ts
  export interface ItemInput { name: unknown; note?: unknown; category?: unknown; url?: unknown }   // category must be one of ItemCategory or empty
  export interface ItemView { id: string; childId: string; name: string; note: string | null; category: ItemCategory | null; url: string | null; status: ItemStatus; fromName: string | null; givenAt: Date | null; isMine: boolean; canEdit: boolean; canMarkGiven: boolean; canConfirm: boolean }
  export async function getChildView(userId: string, familyId: string, childId: string): Promise<{ child: { id: string; name: string }; actor: Actor; has: ItemView[]; planned: ItemView[] }>   // planned = PLANNED + GIVEN_PENDING; NotFoundError if child not in family or not visible
  export async function addItem(userId: string, familyId: string, childId: string, input: ItemInput & { status: "HAS" | "PLANNED" }, opts: { confirmDuplicate: boolean }): Promise<{ ok: true; id: string } | { ok: false; duplicates: string[] }>
  export async function updateItem(userId: string, familyId: string, itemId: string, input: ItemInput): Promise<void>
  export async function deleteItem(userId: string, familyId: string, itemId: string): Promise<void>
  export async function markGiven(userId: string, familyId: string, itemId: string): Promise<void>     // PLANNED → GIVEN_PENDING
  export async function confirmGiven(userId: string, familyId: string, itemId: string): Promise<void>  // GIVEN_PENDING → HAS, givenAt = now
  export async function rejectGiven(userId: string, familyId: string, itemId: string): Promise<void>   // GIVEN_PENDING → PLANNED
  export async function listPendingConfirmations(userId: string, familyId: string): Promise<Array<ItemView & { childName: string }>>   // [] for non-guardians
  ```

Behavior: items are loaded with their child. If `child.familyId !== familyId`, or the actor can't see the child → `NotFoundError`. If the actor can see it but the rule fails → `ForbiddenError`. State transitions use a conditional update (`updateMany where { id, status: expected }`). If the count is 0 and the item still exists → `ConflictError("This gift was already updated by someone else.")`. `addItem` with `status:"HAS"` requires `canAddHasItem`; `PLANNED` requires `canPlanGift` and sets `fromUserId`/`fromName` from the user. Guardian-added HAS items have `fromUserId`/`fromName` null. Duplicate check runs over all items of all children in the family. `canSee` is `canViewChild(actor, …)`. Messages are `describeDuplicate` results. When duplicates exist and `confirmDuplicate` is false, nothing is saved.

- [ ] **Step 1: Write failing tests** (`beforeEach(resetDb)`; family with guardian `Mom`, member `Uncle Ben` (ALL), member `Friend` (SELECTED → Maya); children Maya, Leo):
  - `member plans a gift and it records their name` → `fromName === "Uncle Ben"`, `isMine` true for Ben
  - `member cannot add a Has item` → `ForbiddenError`
  - `link is validated` → `url:"javascript:alert(1)"` throws `ValidationError`; `""` stores `null`
  - `item name over 200 chars rejected` → `ValidationError`
  - `duplicate by name warns and does not save` → Ben plans "Wooden Train Set" for Maya; Mom adds "wooden train set" as PLANNED with `confirmDuplicate:false` → `{ok:false, duplicates:["Uncle Ben is already planning “Wooden Train Set”."]}` and the item count is unchanged; with `confirmDuplicate:true` → `ok:true`
  - `duplicate by Amazon link across siblings` → Mom adds HAS for Leo with `url:"https://amazon.com/dp/B07XYZ1234"` name "Blocks"; Ben plans "Building bricks" for Maya with `https://www.amazon.com/x/dp/B07XYZ1234?tag=1` → duplicates `["Leo already has “Blocks”."]`
  - `hidden sibling match is anonymous` → same setup, Friend (sees only Maya) → duplicates `["Someone in this family already has something similar."]`
  - `hidden child is not found` → Friend `getChildView(…, leoId)` and `addItem(…, leoId, …)` reject `NotFoundError`
  - `child from another family is not found` → `getChildView(u, familyA, childOfFamilyB)` rejects `NotFoundError`
  - `give → confirm moves to Has` → Ben `markGiven`; Mom `listPendingConfirmations` has it; `confirmGiven` → appears in `has` with `fromName "Uncle Ben"` and `givenAt` set
  - `reject returns to Planned`
  - `member cannot confirm` → `ForbiddenError`
  - `double confirm conflicts` → second `confirmGiven` rejects `ConflictError`
  - `mark given on a deleted item is not found`
  - `member cannot edit someone else's gift` → `ForbiddenError`; can edit own; guardian can delete anyone's
- [ ] **Step 2:** Run `npm test -- items` → FAIL.
- [ ] **Step 3:** Implement `items.ts`.
- [ ] **Step 4:** Run `npm test` → all suites PASS.
- [ ] **Step 5:** Commit `feat: add item services with duplicate warnings and gift confirmation`.

---

### Task 6: Auth UI, session DAL, proxy, dev seed

**Files:**
- Create: `src/app/api/auth/[...all]/route.ts`, `src/lib/auth-client.ts`, `src/server/session.ts`, `src/proxy.ts`, `src/app/(auth)/sign-up/page.tsx`, `sign-in/page.tsx`, `verify-email/page.tsx`, `forgot-password/page.tsx`, `reset-password/page.tsx`, `prisma/seed.ts`
- Modify: `src/app/page.tsx` (replace boilerplate), `src/app/layout.tsx` (metadata title `Toybox`, description `See what they have. Plan what to give.`), delete `public/{file,globe,next,vercel,window}.svg`, `package.json` (`"db:seed"` script, Prisma seed config)

**Interfaces:**
- Consumes: `auth` (Task 3).
- Produces:
  ```ts
  // session.ts ("server-only")
  export interface SessionUser { id: string; name: string; email: string }
  export async function getCurrentUser(): Promise<SessionUser | null>   // auth.api.getSession({ headers: await headers() })
  export async function requireUser(): Promise<SessionUser>             // redirect("/sign-in") when null
  // auth-client.ts
  export const authClient   // createAuthClient with inferAdditionalFields<typeof auth>()
  ```

Pages are client forms that call `authClient`:
- **Sign-up:** fields name, email, password (min 8), optional phone. On success, go to `/verify-email`.
- **Verify-email:** says "Check your inbox for a link to confirm your email."
- **Sign-in:** email and password, plus a "Forgot password?" link. If sign-in fails because the email isn't verified, show `Please confirm your email first — we've sent you a new link.` and resend the email. On success, go to the `next` param or `/families`.
- **Forgot/reset password:** standard pair. The reset token comes from the query string.
- **Landing page (`/`):** a short pitch with sign-up and sign-in buttons. If signed in, redirect to `/families`. The session read must sit inside `<Suspense>`.

`proxy.ts`: matcher `["/families/:path*"]`. If `getSessionCookie(request)` (from `better-auth/cookies`) is missing, redirect to `/sign-in?next={pathname}`. This is only an optimistic check: pages still call `requireUser()`.

`prisma/seed.ts` is dev only. It refuses to run if `NODE_ENV === "production"`. It creates three users through `auth.api.signUpEmail`, then sets `emailVerified = true`: guardian `parent@toybox.test`, inviter `grandma@toybox.test`, member `friend@toybox.test`, each with password `toybox-dev-123`. It also creates the family "Demo Family" with children Maya and Leo, and makes Friend SELECTED → Maya. The credentials go in a comment at the top of `seed.ts`.

- [ ] **Step 1:** Implement the files above. Read `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md` and `02-guides/authentication-with-cache-components.md` first.
- [ ] **Step 2:** Run `npm run lint && npm run build` → both succeed with no errors.
- [ ] **Step 3: Manual check** (`npm run dev`):
  - Sign up with a new email. The verification link appears in the dev-server console.
  - Before verifying, sign-in shows the confirm-email message.
  - Open the link. You're signed in and taken to `/families`. A 404 is fine for now; the page arrives in Task 7.
  - Sign out. Visiting `/families` redirects to `/sign-in?next=/families`.
  - Forgot password: the reset link from the console sets a new password that works.
- [ ] **Step 4:** Run `npm run db:seed` → it logs three users created. Run it again → it doesn't crash (skips existing users or resets them).
- [ ] **Step 5:** Commit `feat: add sign-up, sign-in, email verification and session handling`.

---

### Task 7: Family and child screens

**Files:**
- Create: `src/server/action-errors.ts`, `src/app/families/page.tsx`, `src/app/families/actions.ts`, `src/app/families/[familyId]/page.tsx`, `src/app/families/[familyId]/actions.ts`, `src/app/families/[familyId]/children/[childId]/page.tsx`, `.../actions.ts`, `.../item-form.tsx`, `src/app/families/[familyId]/not-found.tsx`

**Interfaces:**
- Consumes: everything in Tasks 4–6.
- Produces:
  ```ts
  // action-errors.ts
  export type ActionResult<T = void> = { ok: true; data: T } | { ok: false; error: string } | { ok: false; duplicates: string[] }
  export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>>   // NotFoundError → notFound(); ValidationError/ForbiddenError/ConflictError → { ok:false, error: e.message } (ForbiddenError message: "You don't have permission to do that.")
  ```

Screens (mobile-first, per Global Constraints):
- **`/families`:** your families, each with your role. Below that, a "Start a family" form (name). Creating a family goes straight to its page. If you have no families, the form is the main thing on the page.
- **`/families/[familyId]`:** the family name, then one card per visible child with name, age if a birthday is set, "N has · M planned", linking to the child page. Guardians also get an "Add a child" form (name, optional birthday) and an "Awaiting your confirmation" section from `listPendingConfirmations`, with Confirm and Reject buttons on each.
- **`/families/[familyId]/children/[childId]`:**
  - Two sections, **Has** and **Planned**. Each item shows its name, category, note, a "View link" link when it has a URL, and "from {fromName}" when set. Pending gifts show an "Awaiting confirmation" badge.
  - Action buttons appear only when the matching `ItemView` flag is true: Edit, Delete, "Mark as given", Confirm/Reject.
  - Add form (`item-form.tsx`, client component using `useActionState`): name, optional link, optional category, optional note. Guardians pick "Already has" or "Planning to give"; everyone else always plans.
  - Duplicate flow: if the action returns `duplicates`, show them in a warning box above the form with **Save anyway** (resubmits with `confirmDuplicate=true`) and **Cancel**. Field values are kept.
  - Edit uses the same form in edit mode.
- Every action calls `requireUser()`, wraps the service call in `runAction`, and calls `revalidatePath` on the family and child pages after success.
- `not-found.tsx` says "We couldn't find that. It may have been removed, or you may not have access."

- [ ] **Step 1:** Implement `action-errors.ts` and the screens. Read `02-guides/forms.md` and `01-getting-started/07-mutating-data.md` first.
- [ ] **Step 2:** Run `npm run lint && npm run build && npm test` → all pass.
- [ ] **Step 3: Manual check** with the seeded users (`npm run dev`):
  - As parent: create a second family, add a child, and add a Has item with an Amazon link.
  - As grandma: plan "Wooden Train Set" for Maya.
  - As parent: plan "wooden train set" for Maya. The warning names Grandma. Save anyway works.
  - As friend: Leo isn't listed. Opening Leo's URL directly shows the not-found page. Planning an item that matches one of Leo's shows the anonymous warning.
  - As grandma: mark the gift given. As parent: it's under "Awaiting your confirmation". Confirm it, and it shows under Has "from Grandma".
  - Check the screens at a 375px-wide viewport: no horizontal scroll.
- [ ] **Step 4:** Commit `feat: add family and child screens`.

---

## Self-review notes

- **Spec coverage (phase 1 scope):** sign-up with required email and optional phone (T3, T6); create family (T4, T7); children (T4, T7); roles and visibility (T1, T4); Has and Planned (T5); product link (T2, T5); duplicate warning including siblings and the anonymous version (T2, T5); given → confirm → Has, and reject (T5, T7); guardians adding Has directly (T5); kept giver name (T5); mobile-first (Global Constraints).
- **Deferred to plans 2–3:** invites and approvals, member management, removal and former members, photos, PWA, real email, notifications, deployment.
