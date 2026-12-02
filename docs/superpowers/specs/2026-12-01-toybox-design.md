# Toybox — Design

Date: 2026-12-01
Status: Draft, awaiting approval

## Intent

Parents and guardians keep a catalog of what their children already own (toys, books, games). Relatives and friends — grandparents, aunts, uncles, family friends — can see that catalog, plus the gifts other people are planning to give, so nobody buys a duplicate.

Success: before a birthday or holiday, a relative opens Toybox, sees what the child has and what others are already bringing, and picks something different.

## Audience for v1

A small private rollout: families the owner knows personally, to test the idea before opening it to the public. Public-launch concerns (open sign-up abuse limits, data export, full deletion tooling) are deferred, but nothing should be built in a way that blocks adding them.

## Goals

- A per-family catalog of each child's **Has** items and **Planned** gifts, visible to everyone the family has let in.
- Private, invite-only access with guardians in control of who sees what.
- A light approval workflow so guardians stay in charge of membership and of what lands in Has.
- Email sign-up / sign-in.

## Non-goals (for the first version)

- Wishlists or "what the child wants" lists.
- Purchasing, price tracking, or store integrations (including auto-filling name/photo from a pasted link — a later enhancement; Amazon generally blocks this and its product API requires an affiliate account).
- SMS or phone-based sign-in/notifications (phone is stored only).
- Barcode/ISBN scanning, product lookup.
- Native App Store / Play Store apps (v1 is an installable mobile web app).
- Push notifications (email only in v1).
- Child accounts.

## Anti-goals

- A child's name, photos, or belongings being discoverable by anyone outside the circle. No public profiles, no search across families.
- Someone being admitted to a family without a guardian having said yes (directly or by approving an invite).
- The duplicate check blocking people — it warns; sometimes a second copy is intentional.

## Concepts

**User** — anyone with an account. Email (required, verified), password, display name, phone (optional, stored only).

**Family** — created by a guardian. Contains one or more **Children** and has **Members**.

**Child** — name (first name or nickname), optional birthday, optional photo. Belongs to one family.

**Membership** — a user's link to a family, with a role:

| Role | Can |
|------|-----|
| Guardian | Everything: manage children and items, invite directly, approve invites, approve "given" gifts, grant/revoke Inviter, set child visibility, remove members. A family can have several guardians; any one guardian can approve. |
| Inviter | Everything a Member can, plus send invites (which need guardian approval). |
| Member | View Has and Planned for the children they can see; add/edit/remove their own planned gifts; mark their own planned gift as given. |

**Child visibility** — per membership. Default: **all children**, including children added later. A guardian can switch a member to **selected children**, in which case only those are visible and newly added children are not. Guardians always see all children. Invites created by an inviter for a member see all children unless the guardian narrows them on approval or later.

**Item** — belongs to one child. Name (required), optional photo, optional product link (any http/https URL, e.g. Amazon or Target; shown as a tappable link opening in a new tab), optional note (e.g. "books 1–3 of this series"), optional category (Toy / Book / Game / Other). Status:

- `HAS` — the child owns it. Guardians add these directly.
- `PLANNED` — someone intends to give it. Records the planner (user) and creation time.
- `GIVEN_PENDING` — the planner marked it given; waiting for a guardian to confirm.
- On confirmation it becomes `HAS` (keeping who gave it and when). A guardian can also reject it back to `PLANNED` or delete it.

Everyone who can see the child sees all items in all statuses, along with who is planning each Planned gift. Guardians are included — parents plan gifts too, and kids have no accounts, so there's no surprise to spoil.

## Flows

### Sign up / sign in
Email + password, email verification required before joining or creating a family. Phone optional at sign-up and editable in profile. Password reset by email.

### Create family
A signed-in user creates a family (name, e.g. "The Garcia Family") and becomes its guardian. They add children.

### Invite
1. A guardian or inviter enters an email address (and optionally the role: Member, or — guardians only — Inviter/Guardian).
2. If a guardian sent it: the invite is active and an email goes out immediately.
3. If an inviter sent it: the invite is **pending approval**. Guardians see it in an approvals list and get an email. On approval (optionally narrowing child visibility) the invite becomes active and the email goes out. On rejection it's discarded; the inviter sees it was declined.
4. The invitee follows the link, signs up or signs in (with the invited email), and joins the family.
5. Invites expire after 14 days and can be revoked by a guardian before acceptance. *(Builder's call: expiry length.)*

### Plan a gift
A member picks a child and adds a planned gift. Before saving, the app checks the child's Has and Planned items for a close name match **or the same product link** (compared after normalizing: lowercase host, tracking/query parameters stripped; for Amazon, matched on the product ID) and warns ("Uncle Ben is already planning *Wooden Train Set*") with the option to save anyway.

*(Agreed with owner)*: the check also looks at siblings' items, since games and books are often shared. A match on a sibling the member **can** see names the child ("Maya already has this"). A match on a child the member **cannot** see gives a vague warning ("Someone in this family already has something similar") without revealing the child or item details.

### Gift given
The planner marks the gift as given → `GIVEN_PENDING`. Guardians see it in their approvals list (and get an email). Confirm → moves to Has. Reject → back to Planned.

### Manage members
Guardians can view members, change role (Member ↔ Inviter ↔ Guardian), set child visibility, and remove members. A family must always keep at least one guardian.

**What members see about each other** *(design call)*: Members and Inviters see other members' display names only. Guardians additionally see emails and phone numbers.

### When someone leaves *(design call)*
When a member is removed, leaves, or deletes their account, their gifts stay so the duplicate warning keeps working:
- Items keep a copy of the planner's/giver's display name; the user link becomes empty (nullable) and the name shows as "(former member)".
- Their open Planned gifts remain visible to everyone. Guardians can delete them, or mark them given/confirm them on the person's behalf.
- If a member is narrowed so they can no longer see a child, their Planned gifts on that child stay (and still trigger warnings for others), but that member can no longer view or edit them; guardians manage them.

## Approach

**Chosen: Next.js + Prisma + Postgres + Better Auth.** Permission rules (roles, per-child visibility, approvals) live in TypeScript beside the app code, where they're readable and testable — these rules are the heart of the app and the riskiest thing to get wrong.

Considered:
- **Next.js + Supabase** — fastest start (DB, auth, storage in one), but the permission model would live in SQL row-level-security policies, which get hard to read and test with families, per-child overrides, inviters, and approvals.
- **Next.js + local SQLite** — zero setup, but needs a migration to a hosted DB before real use, and photo storage still unsolved.

## Technical decisions

- **App:** existing Next.js 16 (App Router) + React 19 + TypeScript + Tailwind 4 project. Read `node_modules/next/dist/docs/` before writing code — this Next version has breaking changes (per AGENTS.md).
- **Data:** Postgres via Prisma ORM.
- **Auth:** Better Auth, email + password with email verification; phone as an additional user field.
- **Email:** a transactional email service (Resend proposed) for verification, password reset, invites, and approval notifications. In local development, emails are logged to the console.
- **Photos:** object storage bucket (S3-compatible); images resized/compressed before storage. Photos are served only to authorized members (signed URLs or an authorized route), never via public links.
- **Authorization:** a single server-side module answers "can user U do action A on family/child/item X?" Every server action and route handler goes through it. This module gets thorough unit tests.
- **UI / mobile:** responsive, mobile-first web app — relatives will mostly look on phones. Installable to the home screen (PWA: web app manifest, icons, standalone display). Adding photos uses the phone camera via the file input. Native App Store / Play Store apps are a later step; keep business logic and authorization in the server layer (not in React components) so a native client can reuse it via an API later.

## Left to the builder

- Hosting provider and specific Postgres/storage vendors.
- Fuzzy-match method for the duplicate warning.
- Invite expiry length, image size limits.
- Visual design and page layout.
- Test framework and how auth/email are mocked in tests.
- Order of delivery (suggested: auth → family/children → items → invites/approvals → photos → notifications).
