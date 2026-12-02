# Toybox Phase 2 (Membership) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Guardians and inviters can bring relatives into a family by invite link. Inviter invites wait for guardian approval. Guardians manage members: roles, which children each person sees, and removal. Anyone can leave a family, and gifts from people who leave stay, labelled "(former member)". Everyone can edit their name and phone on a profile page.

**Architecture:** Same layering as phase 1. Pure rules live in `src/domain/`. Services in `src/server/` load data, build the `Actor` with `getActor`, ask the domain rules and throw typed errors. Pages and Server Actions are thin: `requireUser()`, then a service call, then `runAction` / `orNotFound`. Invite emails go through the existing console `sendEmail`, which phase 3 swaps for real delivery. Senders can also copy the invite link to share it by text.

**Tech Stack:** Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind 4, Prisma 7 + Postgres, Better Auth, Vitest. Nothing new to install.

**Spec:** `docs/superpowers/specs/2026-12-01-toybox-design.md` (sections Membership, Child visibility, Invite, Manage members, When someone leaves, and Sign up / sign in → "Phone … editable in profile").

## Global Constraints

- Everything in phase 1's Global Constraints still applies (`docs/superpowers/plans/2026-12-01-toybox-phase-1-core.md`). In particular:
  - Read `node_modules/next/dist/docs/` before Next code.
  - Use `proxy.ts`.
  - Session reads go inside `<Suspense>`.
  - Non-members and hidden children get not found.
  - All permission decisions go through `src/domain/`.
  - Mobile-first, `max-w-md`, tap targets ≥ 44px.
  - Commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Creating a migration: `prisma migrate dev` fails against `prisma dev` because of the shadow DB. Use the workaround in README.md → Troubleshooting.
- Invite rules (spec):
  - Guardians invite with role Member, Inviter or Guardian, and may narrow child visibility. The invite is ACTIVE at once.
  - Inviters invite Members only, with child access ALL. The invite is PENDING_APPROVAL until a guardian approves (optionally narrowing visibility) or declines it.
  - Members cannot invite.
- An ACTIVE invite expires **14 days** after it became active.
- Invite emails are compared case-insensitively. Store them trimmed and lowercased, 3–254 chars, matching `/^[^\s@]+@[^\s@]+\.[^\s@]+$/`. Otherwise `ValidationError("Enter a valid email address.")`.
- Accepting requires a signed-in user whose **verified** email equals the invite email. The token is a random 24-byte base64url string stored as-is (unique). It is not enough on its own, because the email must also match.
- Sending a new invite to an email that already has an open invite (PENDING_APPROVAL or ACTIVE) in that family revokes the older one.
- A family must always keep at least one guardian: `ValidationError("A family needs at least one guardian. Make someone else a guardian first.")`.
- On remove/leave:
  - Delete the membership and its `MembershipChild` rows.
  - Set `fromUserId = null` on that family's items whose `fromUserId` is that user. `fromName` stays.
  - Items show `{fromName} (former member)` when `fromName` is set and `fromUserId` is null.
- Member list privacy: Members/Inviters see display names and roles only. Guardians also see email and phone.
- Copy (exact):
  - Invite email subject: `{inviterName} invited you to {familyName} on Toybox`
  - Invite email text: `{inviterName} invited you to see {familyName} on Toybox.\n\nAccept the invite: {url}\n\nThis link expires in 14 days.`
  - Approval email subject (to each guardian): `{inviterName} wants to invite {email} to {familyName}`
  - Approval email text: `Review it in Toybox: {appUrl}/families/{familyId}/members`
  - Invite URL: `{appUrl}/invite/{token}`, where `appUrl` is `process.env.BETTER_AUTH_URL` without a trailing slash
  - Accept-page errors:
    - expired: `This invite has expired. Ask {inviterName} for a new one.`
    - revoked/declined: `This invite is no longer valid.`
    - already used: `This invite has already been used.`
    - awaiting approval: `This invite is waiting for a guardian to approve it.`
    - wrong email: `This invite was sent to {maskedEmail}. Sign in with that email to accept it.`
  - Already a member: `{name} is already in this family.`
  - Guardian visibility: `Guardians always see every child.`
- `maskedEmail`: first character of the local part, then `•••`, then `@domain`. For example, `grandma@example.com` becomes `g•••@example.com`.

## Review Focus

1. **Invite link opened while signed in with a different email** → refused with the wrong-email message, no membership created. → Task 3 test.
2. **Reusing an expired, revoked, declined or already-accepted link** (forwarded text, old email) → the matching message, no membership. Opening an accepted invite as the member who accepted it just goes to the family. → Task 3 tests.
3. **The last guardian demotes themselves, leaves, or is removed** → blocked with the guardian message, and the family is unchanged. → Task 4 tests.
4. **An inviter crafting a request** to invite a Guardian, set visibility, or approve their own pending invite → `ForbiddenError`. A member trying to invite → `ForbiddenError`. → Tasks 1 and 2 tests.
5. **A member narrowed away from a child where they have a planned gift.** They can no longer see or edit it. The gift still triggers others' duplicate warnings, and guardians can still mark it given or delete it. → Task 4 test.

## Decisions made for this plan (owner may override)

- **Invite delivery.** Invites reach people by the console email (real email in phase 3) and by a **Copy invite link** button the sender can paste into a text message.
- **Former-member label.** Shown as `Uncle Ben (former member)`, keeping the name rather than replacing it.
- **Account deletion.** Out of scope (public-launch work, per the spec's Audience section). Leaving a family is in scope.
- **Profile.** The profile page edits name and phone. Email is shown read-only; changing email needs re-verification, which is deferred.
- **Who can revoke.** Only guardians revoke invites, as the spec says. Inviters see the status of their own invites (waiting, sent, accepted, declined, expired).

---

## File Structure

```
prisma/schema.prisma (+ migration)      Invite model, InviteChild, InviteStatus enum
src/domain/membership.ts (+ .test)      Pure rules: who may invite/approve/manage, guardian-count check
src/domain/invites.ts (+ .test)         Pure helpers: cleanEmail, maskEmail, inviteState
src/domain/profile.ts (+ .test)         cleanProfile moved out of auth.ts
src/server/app-url.ts                   appUrl(path)
src/server/invites.ts (+ .test)         Create/list/approve/decline/revoke, view-by-token, accept
src/server/members.ts (+ .test)         List members, change role, set visibility, remove, leave
src/server/profile.ts (+ .test)         getProfile, updateProfile
src/server/items.ts                     ItemView gains fromFormer
src/app/invite/[token]/page.tsx (+ accept-button.tsx, actions.ts)
src/app/(auth)/sign-up/page.tsx, sign-in/sign-in-form.tsx   carry ?next= through sign-up/verification
src/app/families/[familyId]/members/page.tsx (+ actions.ts, invite-form.tsx, member-row.tsx)
src/app/families/[familyId]/page.tsx    Members link, pending-invite count for guardians
src/app/profile/page.tsx (+ actions.ts)
src/app/families/layout.tsx             header gets a Profile link
src/proxy.ts                            matcher adds /profile
```

---

### Task 1: Membership rules and invite helpers (pure)

**Files:**
- Create: `src/domain/membership.ts`, `src/domain/membership.test.ts`, `src/domain/invites.ts`, `src/domain/invites.test.ts`

**Interfaces:**
- Consumes: `Actor`, `Role` from `src/domain/permissions.ts`; `ValidationError` from `src/domain/validation.ts`.
- Produces:
  ```ts
  // membership.ts
  export function canInvite(a: Actor, role: Role): boolean          // guardian: any role; inviter: MEMBER only; member: never
  export function inviteNeedsApproval(a: Actor): boolean            // true for INVITER
  export function canSetInviteVisibility(a: Actor): boolean         // guardian only
  export function canReviewInvites(a: Actor): boolean               // approve/decline/revoke: guardian only
  export function canManageMembers(a: Actor): boolean               // change role, set visibility, remove: guardian only
  export function canSeeContactDetails(a: Actor): boolean           // guardian only
  export function assertKeepsAGuardian(guardianCount: number, losingGuardian: boolean): void   // throws the Global Constraints guardian ValidationError when guardianCount <= 1 && losingGuardian
  // invites.ts
  export type InviteStatus = "PENDING_APPROVAL" | "ACTIVE" | "ACCEPTED" | "DECLINED" | "REVOKED";
  export const INVITE_TTL_DAYS = 14;
  export function cleanEmail(value: unknown): string                // trim+lowercase+validate; ValidationError("Enter a valid email address.")
  export function maskEmail(email: string): string
  export type InviteState = "open" | "awaiting_approval" | "expired" | "used" | "invalid";
  export function inviteState(inv: { status: InviteStatus; expiresAt: Date | null }, now: Date): InviteState   // ACTIVE & expiresAt > now → open; ACTIVE & expired → expired; PENDING_APPROVAL → awaiting_approval; ACCEPTED → used; DECLINED/REVOKED → invalid
  ```

- [ ] **Step 1: Write failing tests:**
  - `guardian may invite any role; inviter only MEMBER; member none`: assert all 9 combinations of `canInvite`.
  - `only inviter invites need approval`.
  - `only guardians review invites, manage members, set invite visibility, see contact details`: check GUARDIAN, INVITER and MEMBER for each.
  - `assertKeepsAGuardian`: `(1, true)` throws with the exact guardian message; `(2, true)`, `(1, false)` and `(0, false)` do not throw.
  - `cleanEmail`: `"  Grandma@Example.COM "` gives `"grandma@example.com"`. `"grandma"`, `"a b@c.d"`, `""` and a 255-char address each throw `Enter a valid email address.`.
  - `maskEmail("grandma@example.com")` gives `"g•••@example.com"`.
  - `inviteState`: one assertion per mapping, using `now = new Date("2026-12-10")`. Include `expiresAt` exactly equal to `now`, which counts as expired.
- [ ] **Step 2:** `npm test -- domain` fails (modules missing).
- [ ] **Step 3:** Implement both modules.
- [ ] **Step 4:** `npm test -- domain` passes.
- [ ] **Step 5:** Commit `feat: add membership rules and invite helpers`.

---

### Task 2: Invite model and invite management service

**Files:**
- Modify: `prisma/schema.prisma` (+ new migration `add_invites`), `src/test/setup-db.ts` (only if the truncate list needs it; it reads `pg_tables`, so probably not)
- Create: `src/server/app-url.ts`, `src/server/invites.ts`, `src/server/invites.test.ts`

**Interfaces:**
- Consumes: Task 1; `getActor` (`src/server/families.ts`); `sendEmail`; `prisma`; errors.
- Produces:
  ```ts
  // schema
  enum InviteStatus { PENDING_APPROVAL ACTIVE ACCEPTED DECLINED REVOKED }
  model Invite {
    id; familyId → Family (Cascade); email String; role Role; childAccess ChildAccess @default(ALL);
    status InviteStatus; token String @unique; invitedById String? → User (SetNull); invitedByName String;
    expiresAt DateTime?; acceptedById String? → User (SetNull); createdAt; updatedAt @updatedAt;
    visibleChildren InviteChild[]; @@index([familyId, status]); @@index([email])
  }
  model InviteChild { inviteId → Invite (Cascade); childId → Child (Cascade); @@id([inviteId, childId]) }
  // app-url.ts
  export function appUrl(path: string): string
  // invites.ts
  export interface InviteVisibility { childAccess: ChildAccess; childIds: string[] }   // childIds ignored when ALL; each must be a child of the family else ValidationError("Choose children from this family.")
  export interface InviteSummary { id: string; email: string; role: Role; status: InviteStatus; state: InviteState; invitedByName: string; createdAt: Date; expiresAt: Date | null; link: string | null }   // link only when state === "open"
  export async function createInvite(userId: string, familyId: string, input: { email: unknown; role: Role; visibility?: InviteVisibility }): Promise<InviteSummary>
  export async function listInvites(userId: string, familyId: string): Promise<InviteSummary[]>   // guardians: all non-accepted from the last 30 days; inviters: their own; members: ForbiddenError
  export async function approveInvite(userId: string, familyId: string, inviteId: string, visibility?: InviteVisibility): Promise<InviteSummary>
  export async function declineInvite(userId: string, familyId: string, inviteId: string): Promise<void>
  export async function revokeInvite(userId: string, familyId: string, inviteId: string): Promise<void>
  ```

Behaviour:
- `createInvite` order:
  1. `getActor`.
  2. `canInvite(actor, role)`, else `ForbiddenError`.
  3. If `visibility` is given and `!canSetInviteVisibility`, `ForbiddenError`.
  4. `cleanEmail`.
  5. If the email belongs to a user who is already a member, `ValidationError("{name} is already in this family.")`.
  6. Revoke older open invites for that email in this family.
  7. Create the invite with status `ACTIVE` (with `expiresAt = now + 14d`, then email the invitee) or `PENDING_APPROVAL` (with `expiresAt = null`, then email every guardian). Use the Global Constraints copy.
- `invitedByName` is the inviter's current `User.name`.
- `approveInvite`/`declineInvite`/`revokeInvite`:
  - Guardian only.
  - The invite must belong to `familyId`, else `NotFoundError`.
  - Use status-conditional updates: approve/decline only from `PENDING_APPROVAL`, revoke from `PENDING_APPROVAL` or `ACTIVE`. When nothing is updated, throw `ConflictError("This invite was just changed by someone else. Refresh to see the latest.")`.
  - Approving sets `ACTIVE`, `expiresAt = now + 14d`, and the narrowed visibility if given, then emails the invitee.

- [ ] **Step 1:** Add the schema, create the migration (README workaround), and run `npx prisma generate`.
- [ ] **Step 2: Write failing tests** (`beforeEach(resetDb)`; family with guardian Mom, inviter Grandma, member Ben; children Maya, Leo; mock `@/server/email` as in `auth.test.ts`):
  - `guardian invite is active, expires in 14 days, and emails the invitee`: status `ACTIVE`. `expiresAt` is within ±1 min of now+14d. `link` matches `/\/invite\/[A-Za-z0-9_-]{32}$/`. `sendEmail` is called once with `to: "aunt@example.com"` and the exact subject `Mom invited you to Test Family on Toybox`.
  - `inviter invite waits for approval and emails guardians`: status `PENDING_APPROVAL`, `link` is null. `sendEmail` goes to Mom's email with subject `Grandma wants to invite aunt@example.com to Test Family`.
  - `inviter cannot invite a guardian or inviter, or set visibility`: `ForbiddenError` (×3).
  - `member cannot invite`: `ForbiddenError`.
  - `non-member gets not found`.
  - `email is normalised and existing members are refused`: inviting Ben's email in upper case throws `Ben is already in this family.`.
  - `a new invite to the same email revokes the old one`: the first invite's status becomes `REVOKED`.
  - `guardian approves with narrowed visibility`: status `ACTIVE`, `InviteChild` holds Maya only, and the invitee is emailed.
  - `visibility must use this family's children`: a child from another family throws `ValidationError`.
  - `inviter cannot approve their own invite`: `ForbiddenError`.
  - `decline and revoke`: `DECLINED` / `REVOKED`. A second approve after decline throws `ConflictError`.
  - `invite from another family is not found` for approve, decline and revoke.
  - `listInvites`: Mom sees both invites, Grandma sees only hers, Ben gets `ForbiddenError`.
- [ ] **Step 3:** `npm test -- invites` fails.
- [ ] **Step 4:** Implement `app-url.ts` and the management half of `invites.ts`.
- [ ] **Step 5:** `npm test` passes in full.
- [ ] **Step 6:** Commit `feat: add invites with guardian approval`.

---

### Task 3: Viewing and accepting an invite (service)

**Files:**
- Modify: `src/server/invites.ts`, `src/server/invites.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface PublicInvite { familyName: string; invitedByName: string; maskedEmail: string; state: InviteState }
  export async function getInviteByToken(token: string): Promise<PublicInvite>          // unknown token → NotFoundError
  export type AcceptResult = { ok: true; familyId: string } | { ok: false; message: string }
  export async function acceptInvite(userId: string, token: string): Promise<AcceptResult>
  ```

Behaviour:
- `acceptInvite` runs in one transaction:
  1. Unknown token: `NotFoundError`.
  2. Map a non-`open` state to its exact copy (Global Constraints). Exception: `used` where `acceptedById === userId` returns `{ ok: true, familyId }`.
  3. The user must have `emailVerified` and an email equal to the invite email, ignoring case. Otherwise return the wrong-email message.
  4. If the user is already a member, mark the invite `ACCEPTED` and return ok, leaving the membership unchanged.
  5. Otherwise create a `Membership` with the invite's role and childAccess, plus `MembershipChild` rows for the invite's children that still exist. Then set `ACCEPTED` and `acceptedById`.
- Use a status-conditional update (`ACTIVE` → `ACCEPTED`). If it updates nothing, re-read the invite and answer by state.

- [ ] **Step 1: Write failing tests:**
  - `accepting creates the membership with the invite's role and visibility`: invite aunt as MEMBER with SELECTED Maya, create user `aunt@example.com`, accept. Result `{ok:true, familyId}`. `getActor` gives role `MEMBER`, childAccess `SELECTED`, visible `[maya]`.
  - `email match ignores case`: user `Aunt@Example.com` can accept an invite for `aunt@example.com`.
  - `wrong email is refused`: the message is exactly `This invite was sent to a•••@example.com. Sign in with that email to accept it.` and no membership is created.
  - `unverified email is refused`: wrong-email message, no membership.
  - `expired invite`: set `expiresAt` in the past via prisma. The message is `This invite has expired. Ask Mom for a new one.`.
  - `revoked and declined invites`: `This invite is no longer valid.`.
  - `pending approval`: `This invite is waiting for a guardian to approve it.`.
  - `used by someone else`: `This invite has already been used.`. `re-opening as the same user` gives `{ok:true}`.
  - `already a member`: ok, and the invite is ACCEPTED with no duplicate membership.
  - `getInviteByToken` returns family name, inviter name, masked email and state. An unknown token throws `NotFoundError`.
  - `a child deleted after invite is skipped`.
- [ ] **Step 2:** Tests fail. **Step 3:** Implement. **Step 4:** `npm test` passes.
- [ ] **Step 5:** Commit `feat: accept invites by link`.

---

### Task 4: Members service and former members

**Files:**
- Create: `src/server/members.ts`, `src/server/members.test.ts`
- Modify: `src/server/items.ts` (`ItemView.fromFormer`), `src/server/items.test.ts`

**Interfaces:**
- Consumes: Task 1 rules; `InviteVisibility` from `src/server/invites.ts` (Task 2); `getActor`.
- Produces:
  ```ts
  export interface MemberView { membershipId: string; userId: string; name: string; role: Role; childAccess: ChildAccess; visibleChildIds: string[]; isYou: boolean; email: string | null; phone: string | null }   // email/phone null unless canSeeContactDetails
  export async function listMembers(userId: string, familyId: string): Promise<MemberView[]>   // guardians first, then by name
  export async function changeRole(userId: string, familyId: string, membershipId: string, role: Role): Promise<void>
  export async function setChildVisibility(userId: string, familyId: string, membershipId: string, visibility: InviteVisibility): Promise<void>   // target guardian → ValidationError("Guardians always see every child.")
  export async function removeMember(userId: string, familyId: string, membershipId: string): Promise<void>
  export async function leaveFamily(userId: string, familyId: string): Promise<void>
  // items.ts: ItemView gains
  fromFormer: boolean   // fromName !== null && fromUserId === null
  ```

Behaviour:
- Manage actions need `canManageMembers`, else `ForbiddenError`. A membership not in `familyId` gives `NotFoundError`.
- `changeRole`, `removeMember` and `leaveFamily` count guardians inside the transaction and call `assertKeepsAGuardian`.
- Remove and leave both follow the Global Constraints on-remove rule. A guardian removing themselves goes through the same guardian check.

- [ ] **Step 1: Write failing tests** (family: guardians Mom; inviter Grandma; member Ben (ALL); member Friend (SELECTED Maya); children Maya, Leo):
  - `members see names and roles, guardians also see contact details`: Ben's view has `email === null` for everyone, and Mom's view has emails.
  - `guardian changes roles; member cannot`: Mom makes Ben INVITER. Ben's attempt throws `ForbiddenError`.
  - `last guardian cannot demote themselves or leave`: guardian message, role unchanged. After promoting Grandma to GUARDIAN, Mom can leave.
  - `sole guardian cannot remove themselves`: Mom calling `removeMember` on her own membership gets the guardian message.
  - `a guardian can remove another guardian while one remains`: after promoting Grandma, Mom removes Grandma, and Mom is still guardian.
  - `set visibility narrows and widens`: Ben gets SELECTED Leo, and `getActor` shows `[leo]`. Back to ALL clears the rows. Targeting Mom throws `Guardians always see every child.`.
  - `narrowed member keeps their gift but loses access to it`: Ben plans a gift for Maya, then is narrowed to Leo. Ben's `getChildView` for Maya throws `NotFoundError`. Mom still sees the gift and can `markGiven` and `deleteItem` it. Friend planning the same name for Maya still gets `Ben is already planning “…”.`.
  - `removing a member keeps their gifts as former member`: Ben plans a gift, Mom removes Ben. The item has `fromUserId === null` and `fromName "Ben"`. Mom's `getChildView` shows `fromFormer: true`. Ben's `getFamilyView` throws `NotFoundError`.
  - `leaving works the same`: Friend leaves. Membership and `MembershipChild` rows are gone.
  - `membership from another family is not found` for each manage action.
  - items.test: `fromFormer is false for current planners and guardian Has items`.
- [ ] **Step 2:** Tests fail. **Step 3:** Implement `members.ts` and the `fromFormer` field. **Step 4:** `npm test` passes.
- [ ] **Step 5:** Commit `feat: manage family members and keep former members' gifts`.

---

### Task 5: Profile (name and phone)

**Files:**
- Create: `src/domain/profile.ts` (+ `.test.ts`), `src/server/profile.ts` (+ `.test.ts`), `src/app/profile/page.tsx`, `src/app/profile/actions.ts`
- Modify: `src/server/auth.ts` (import `cleanProfile` from the domain; behaviour unchanged), `src/proxy.ts` (matcher `["/families/:path*", "/profile"]`), `src/app/families/layout.tsx` (header link `Profile` → `/profile`). Move the header into a shared layout if `/profile` needs it; `src/app/profile/layout.tsx` may reuse the same header component.

**Interfaces:**
- Produces:
  ```ts
  // domain/profile.ts — moved from auth.ts, same rules (name 1–100 trimmed, phone 0–30, blank → null), throws ValidationError
  export function cleanProfile<T extends { name?: unknown; phone?: unknown }>(data: T): T
  // server/profile.ts
  export async function getProfile(userId: string): Promise<{ name: string; email: string; phone: string | null }>
  export async function updateProfile(userId: string, input: { name: unknown; phone: unknown }): Promise<void>
  ```

`updateProfile` does not rename existing items' `fromName`. That is a snapshot from when the gift was planned, per the spec.

- [ ] **Step 1: Write failing tests:**
  - `cleanProfile` moved: the existing auth tests still pass unchanged.
  - `updateProfile trims and saves name and phone`.
  - `blank phone clears it`.
  - `whitespace name rejected` with `ValidationError`.
- [ ] **Step 2:** Tests fail. **Step 3:** Implement the services.
- [ ] **Step 4:** Build the page: a form with name, phone (`type="tel"`, `maxLength` 30), read-only email, and Save. Show `Saved.` on success.
- [ ] **Step 5:** `npm run lint && npm run build && npm test` all pass. Manual check: edit the name, and it appears in the header and on newly planned gifts.
- [ ] **Step 6:** Commit `feat: add profile page for name and phone`.

---

### Task 6: Invite acceptance page and sign-up that returns to it

**Files:**
- Create: `src/app/invite/[token]/page.tsx`, `src/app/invite/[token]/actions.ts`, `src/app/invite/[token]/accept-button.tsx`
- Modify: `src/app/(auth)/sign-up/page.tsx` (+ form) and `src/app/(auth)/sign-in/sign-in-form.tsx`

**Interfaces:**
- Consumes: `getInviteByToken`, `acceptInvite` (Task 3); `getCurrentUser`; `safeNextPath`.
- Produces: the `/invite/[token]` route, and sign-up honouring `?next=`.

Page behaviour (no proxy protection, so it works signed out):
- Heading: `{invitedByName} invited you to {familyName}`.
- Unknown token: the not-found page.
- If the state is not `open`, show the exact state message from Global Constraints, with a link home.
- **Signed out:** text `Sign in or create an account with {maskedEmail} to join.` Two buttons: `Create account` → `/sign-up?next=/invite/{token}` and `Sign in` → `/sign-in?next=/invite/{token}`.
- **Signed in:** an **Join {familyName}** button calls the accept action. On ok, redirect to `/families/{familyId}`. Otherwise show the message inline. A wrong-email message also offers a **Sign out** button (`SignOutButton`).

Sign-up and sign-in:
- Sign-up reads `next` through `safeNextPath`, falling back to `/families`, and uses it as `callbackURL`, so the verification link returns to the invite.
- The sign-up and sign-in pages link to each other keeping `next`.
- Sign-in's "email not verified" resend also uses `next`.

- [ ] **Step 1:** Implement. Read `02-guides/authentication-with-cache-components.md` first, since the page reads the session inside `<Suspense>`.
- [ ] **Step 2:** `npm run lint && npm run build && npm test` all pass.
- [ ] **Step 3: Manual check** (dev server, built-in browser):
  - As parent, create an invite for a new email via the service, or via Task 7's UI if it's already built. Copy the link.
  - Signed out, open the link and choose **Create account**. Sign up with that email. The console verification link lands back on the invite.
  - Join. You arrive at the family page and see only what the invite allows.
  - Open the link again: you go straight to the family.
  - Signed in as `friend@toybox.test`, open a different invite: the wrong-email message appears.
- [ ] **Step 4:** Commit `feat: invite acceptance page`.

---

### Task 7: Members screen

**Files:**
- Create: `src/app/families/[familyId]/members/page.tsx`, `.../members/actions.ts`, `.../members/invite-form.tsx`, `.../members/member-row.tsx`
- Modify: `src/app/families/[familyId]/page.tsx` (a `Members` link for everyone; guardians see `N invites waiting for you` when any are PENDING_APPROVAL), `src/app/families/[familyId]/children/[childId]/page.tsx` and `src/app/families/[familyId]/page.tsx` (show `from {fromName} (former member)` when `fromFormer`)

**Interfaces:**
- Consumes: Tasks 2–4.

Screen (`/families/[familyId]/members`), mobile-first:
- **Members list.** Name, a `You` badge, role label, and for guardians email and phone.
  - Guardians get per-member controls in an expandable row: a role `<select>` (Member / Inviter / Guardian); a visibility control (`Sees all children`, or a `Only these children` radio showing checkboxes of the family's children); and **Remove** with `window.confirm("Remove {name} from {familyName}? Their planned gifts stay.")`.
  - Guardians' own rows have no visibility control.
- **Invite someone.** Shown to guardians and inviters.
  - Fields: email, plus for guardians a role select and the same visibility control (default all children). Inviters see `A guardian will approve this before it's sent.`
  - On success for an active invite, show `Invite ready` with a **Copy invite link** button (`navigator.clipboard.writeText`, then `Copied`) and the plain link text, in case clipboard access is blocked.
- **Invites.** Guardians see all invites, inviters their own. Each shows the email, a status label (`Waiting for approval` / `Sent — expires {date}` / `Expired` / `Declined`), and:
  - for guardians on PENDING_APPROVAL: **Approve** (with the visibility control) and **Decline**;
  - for guardians on open invites: **Copy link** and **Revoke**.
- **Leave family**, shown to everyone at the bottom: `window.confirm("Leave {familyName}? Your planned gifts stay for the family.")`. On success go to `/families`. A last guardian sees the guardian message inline.
- Actions use `requireUser()` + `runAction`. Use `notFoundMessage` for per-member and per-invite actions, with the copy `That person or invite isn't here any more.` After success, `revalidatePath` the members page and the family page.
- Accessible names include the person or email: `Remove Ben`, `Approve invite for aunt@example.com`, `Copy invite link for aunt@example.com`.

- [ ] **Step 1:** Implement. Reuse `ActionForm` / `buttonClass` from `src/components/action-form.tsx`.
- [ ] **Step 2:** `npm run lint && npm run build && npm test` all pass.
- [ ] **Step 3: Manual check** at 375px with seeded users:
  - Grandma (inviter) invites `aunt@toybox.test`. It shows waiting.
  - Parent sees `1 invite waiting for you` and approves it narrowed to Maya. Copy link works.
  - The invite is accepted via Task 6's page, and the new member appears.
  - Parent makes Friend an Inviter, then switches the new member back to `Sees all children`.
  - Parent removes a member who has a planned gift. The child page shows `from X (former member)`.
  - Parent tries to leave as the only guardian and sees the guardian message.
  - Friend leaves and lands on `/families`.
  - No horizontal scroll.
- [ ] **Step 4:** Commit `feat: members screen with invites and approvals`.

---

## Self-review notes

- **Spec coverage:**
  - Inviter/guardian invite rules and approval: T1, T2, T7.
  - Email to invitee and guardians: T2.
  - Expiry and revocation: T2, T3.
  - Accept with the invited email: T3, T6.
  - Roles, visibility, remove, at least one guardian: T1, T4, T7.
  - Contact-detail privacy: T4.
  - Former member label and kept gifts: T4, T7.
  - Narrowed members' gifts: T4.
  - Phone editable in profile: T5.
- **Deferred:**
  - Real email delivery and the "gift awaiting confirmation" guardian email: phase 3.
  - Account deletion and email change: public launch.
  - Deleting a family: not in spec.
