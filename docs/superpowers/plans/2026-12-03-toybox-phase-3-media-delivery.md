# Toybox Phase 3 (Media & Delivery) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Toybox can go online for real families. It sends real emails (invites, approval requests, and "gift waiting for your confirmation"), stores private photos of children and items, installs to a phone's home screen, and is ready to deploy on Vercel with Prisma Postgres, Vercel Blob and Resend.

**Architecture:** Same layering as phases 1–2. External services sit behind small server modules chosen by environment, so development and tests run with no accounts:
- `sendEmail` uses Resend when `RESEND_API_KEY` is set, and the console otherwise.
- Photo storage uses Vercel Blob (private) when `BLOB_READ_WRITE_TOKEN` is set, and a local folder otherwise.
- In production, a missing required setting fails loudly at startup instead of quietly falling back.

Photos are shrunk in the browser before upload, then re-encoded on the server with `sharp`. Re-encoding strips all metadata, including GPS location. Photos are only ever served through an authorized route handler that checks the viewer can see that child.

**Tech Stack:**
- Already in use: Next.js 16 (App Router, Cache Components), React 19, Prisma 7 + Postgres, Better Auth, Vitest.
- New: `resend` (^6), `@vercel/blob` (^2.9, private access: `put(…, { access: "private" })` and `get(pathname, { access: "private" })`), and `sharp` (^0.35).

**Spec:** `docs/superpowers/specs/2026-12-01-toybox-design.md`:
- Technical decisions → Email, Photos, UI / mobile.
- Concepts → Child and Item photo.
- Flows → Invite (emails) and Gift given ("get an email").

## Global Constraints

- Phases 1–2 Global Constraints still apply:
  - Read `node_modules/next/dist/docs/` before Next code, and use `proxy.ts`.
  - Session reads go inside `<Suspense>`.
  - Non-members and hidden children get not found.
  - Every Server Action and Route Handler calls `requireUser()` (or `getCurrentUser()`) and re-authorizes in a service.
  - Mobile-first, ≥44px tap targets. Forms use `method="post"`.
  - Commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Secrets:** never in code or committed files. Environment variables (names exact):
  - `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`.
  - `RESEND_API_KEY`, `EMAIL_FROM` (e.g. `Toybox <hello@yourdomain.com>`).
  - `BLOB_READ_WRITE_TOKEN`.
  - `.env.example` lists them all with placeholders.
- **Production guard** (`NODE_ENV === "production"`): `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM` and `BLOB_READ_WRITE_TOKEN` must be set, otherwise throw `Missing required setting: {NAME}`. This means:
  - no localhost links in emails;
  - no console email (it would log live sign-in tokens);
  - no local-disk photos.
- **Photo rules:**
  - Accepted input: JPEG, PNG, WebP, GIF (first frame), or HEIC if `sharp` can decode it, up to **10 MB** raw. Otherwise `ValidationError("Photos must be JPEG, PNG, WebP or HEIC, up to 10 MB.")`.
  - Browser pre-shrink: longest side **1600px**, JPEG quality **0.85**.
  - Server output: always WebP, longest side ≤ **1600px**, quality **80**, `rotate()` (apply EXIF orientation) and no metadata.
  - Storage pathname: `photos/{familyId}/{photoId}.webp`.
  - Served only via `GET /api/photos/{photoId}` with `Cache-Control: private, max-age=3600`. Never expose a Blob URL to the browser.
- **Email copy (exact):**
  - Gift-given email to each guardian, except the planner if they are a guardian:
    - Subject: `{plannerName} marked a gift for {childName} as given`
    - Text: `{plannerName} says they gave {childName} “{itemName}”.\n\nConfirm it in Toybox: {appUrl}/families/{familyId}`
  - All emails: plain text only. Subject lines must never contain CR/LF; names are already cleaned, but `sendEmail` also replaces any CR/LF in the subject with a space.
- **PWA:**
  - Name `Toybox`, short name `Toybox`, `display: "standalone"`, `start_url: "/families"`.
  - `theme_color` `#78350f` (amber-900), `background_color` `#fffbeb` (amber-50).
  - Icons 192 and 512 PNG, plus a maskable 512 and `apple-touch-icon` 180.
  - No service worker and no offline caching: family data must never be stored on the device.

## Review Focus

1. **A photo URL opened by someone who can't see that child** (a forwarded link, a removed member, another family) → 404, not the image. → Task 4 test.
2. **A phone photo with GPS location in its EXIF** → the stored image has no EXIF/GPS, and the orientation is still correct. → Task 3 test.
3. **A non-image or oversized file renamed `.jpg`** → `ValidationError` with the exact photo message, and nothing stored. → Task 3 test.
4. **Production started without a required setting** → it fails with `Missing required setting: …` instead of emailing localhost links or logging sign-in tokens. → Task 1 test.
5. **Deleting an item, or replacing a photo** → the old stored photo is deleted too (no orphaned images of children left in storage). → Task 4 test.

## Decisions made for this plan (owner may override)

- **Email domain:** Resend can only send to the account owner's own address until a domain you own is verified with it. Relatives can't receive invites until that's done. `docs/deploy.md` walks through it.
- **Re-sending emails:** no resend button. The guardian can copy the invite link, as in phase 2.
- **Gift-given email:** goes to guardians only, never to the person who marked it.
- **Who adds photos:** guardians add or replace a child's photo. Anyone who can edit an item (the planner, or a guardian) can add or replace that item's photo.
- **Offline:** no offline support. The app needs a connection; that's safer for children's data on shared phones.
- **Who deploys:** the code is made deploy-ready and `docs/deploy.md` lists the exact steps. You create the accounts and paste the keys into Vercel yourself. The first deploy happens only when you say so.

---

## File Structure

```
src/server/config.ts (+ .test)            env access + production guard (appUrl moves here)
src/server/email.ts (+ .test)             Resend or console transport
src/server/notifications.ts (+ .test)     gift-given email to guardians
src/server/photo-processing.ts (+ .test)  sharp: validate, rotate, resize, strip metadata → WebP
src/server/photo-storage.ts (+ .test)     Vercel Blob (private) or local folder (.data/photos)
src/server/photos.ts (+ .test)            Photo model service: set/remove child & item photos, authorize reads
src/app/api/photos/[photoId]/route.ts     authorized photo stream
src/lib/shrink-image.ts                   browser-side resize before upload
src/components/photo-field.tsx            file input + preview + pre-shrink (client)
src/app/manifest.ts, src/app/icon*.png, src/app/apple-icon.png   PWA
scripts/make-icons.ts                     generate icon PNGs from an SVG with sharp
docs/deploy.md                            step-by-step Vercel / Prisma Postgres / Blob / Resend setup
prisma/schema.prisma (+ migration add_photos)
```

---

### Task 1: Settings and real email

**Files:**
- Create: `src/server/config.ts`, `src/server/config.test.ts`, `src/server/email.test.ts`
- Modify: `src/server/email.ts`, `src/server/app-url.ts` (re-export `appUrl` from config, or delete it and update imports), `src/server/auth.ts` (use `config` for `baseURL`/`secret`; `trustedOrigins: [config.appUrlBase]`), `.env.example`, `package.json` (`resend`)

**Interfaces:**
- Produces:
  ```ts
  // config.ts
  export function requiredInProduction(name: string): string | undefined   // throws Error(`Missing required setting: ${name}`) when NODE_ENV==="production" and unset/blank
  export function appUrl(path: string): string                              // uses BETTER_AUTH_URL; dev/test fallback http://localhost:3000
  export const emailMode: () => "resend" | "console"                         // resend iff RESEND_API_KEY set
  // email.ts
  export async function sendEmail(msg: { to: string; subject: string; text: string }): Promise<void>   // Resend: from EMAIL_FROM; throws Error(`Email failed: ${error.message}`) on Resend error; console mode unchanged
  ```

- [ ] **Step 1: Write failing tests** (use `vi.stubEnv`; mock `resend` with `vi.mock("resend")`):
  - `production without BETTER_AUTH_URL throws`: the message is exactly `Missing required setting: BETTER_AUTH_URL`.
  - `production without RESEND_API_KEY throws on send`.
  - `dev falls back to localhost and console`.
  - `resend mode sends from EMAIL_FROM`: the `emails.send` mock is called with `{ from: "Toybox <hello@example.com>", to: "a@example.com", subject: "Hi", text: "Body" }`.
  - `subject CR/LF become spaces`: `"Hi\r\nBcc: x"` becomes `"Hi  Bcc: x"`. Assert no `\r`/`\n`.
  - `resend error surfaces`: the mock returns `{ error: { message: "bad" } }`, so the call rejects with `Email failed: bad`.
- [ ] **Step 2:** `npm test -- config email` fails.
- [ ] **Step 3:** Implement. Keep the existing invite code's "email failure is logged, not fatal" behaviour (`sendSafely`) unchanged.
- [ ] **Step 4:** `npm test` passes in full, and `npm run build` passes with no Resend key (dev).
- [ ] **Step 5:** Commit `feat: send real email through Resend with production settings guard`.

---

### Task 2: "Gift waiting for your confirmation" email

**Files:**
- Create: `src/server/notifications.ts`, `src/server/notifications.test.ts`
- Modify: `src/server/items.ts` (`markGiven` calls the notifier after the transition commits)

**Interfaces:**
- Produces: `export async function notifyGiftGiven(itemId: string): Promise<void>`. It loads the item, child, family, planner name and guardians' emails, then emails each guardian except the actor. Failures are logged, never thrown.

- [ ] **Step 1: Write failing tests:**
  - `member marks given → each guardian gets the exact email`: two guardians, so two `sendEmail` calls. The subject is exactly `Ben marked a gift for Maya as given`, and the text contains `Ben says they gave Maya “Train”.` and `/families/{familyId}`.
  - `guardian marking their own gift given doesn't email themselves`.
  - `email failure doesn't fail markGiven`: the mock rejects, `markGiven` still resolves, and the item is `GIVEN_PENDING`.
- [ ] **Step 2:** Tests fail. **Step 3:** Implement. **Step 4:** `npm test` passes.
- [ ] **Step 5:** Commit `feat: email guardians when a gift is marked as given`.

---

### Task 3: Photo processing and storage

**Files:**
- Create: `src/server/photo-processing.ts` (+ `.test.ts`), `src/server/photo-storage.ts` (+ `.test.ts`)
- Modify: `package.json` (`sharp`, `@vercel/blob`), `.gitignore` (`/.data/`)

**Interfaces:**
- Produces:
  ```ts
  // photo-processing.ts
  export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
  export async function processPhoto(input: Buffer): Promise<{ data: Buffer; width: number; height: number }>   // WebP ≤1600px, q80, rotate(), no metadata; ValidationError (exact photo message) on bad type/size/undecodable
  // photo-storage.ts
  export async function storePhoto(pathname: string, data: Buffer): Promise<void>      // Blob: put(pathname, data, { access: "private", contentType: "image/webp", addRandomSuffix: false, allowOverwrite: true }); local: .data/photos/{pathname}
  export async function readPhoto(pathname: string): Promise<ReadableStream<Uint8Array> | null>   // Blob: get(pathname, { access: "private" }).stream; local: file stream; null if missing
  export async function deletePhoto(pathname: string): Promise<void>                  // ignore missing
  ```
  Storage mode: Blob when `BLOB_READ_WRITE_TOKEN` is set (`requiredInProduction`), otherwise local. Verify `put`/`get`/`del` option names against `node_modules/@vercel/blob` types.

- [ ] **Step 1: Write failing tests.** Build fixtures with `sharp` in the test, so no binary fixture files are needed:
  - `strips EXIF/GPS and keeps orientation`: a 3000×2000 JPEG with `withMetadata({ exif: { IFD0: { Orientation: "6" }, GPS: {...} } })`. Output `sharp(data).metadata()` has `format "webp"`, no `exif`, and width 1067 / height 1600 because the orientation was applied.
  - `small image is not upscaled`: 400×300 stays 400×300.
  - `rejects non-images`: a text buffer, and a text buffer named like a jpg, both throw the exact message.
  - `rejects oversized input`: `MAX_PHOTO_BYTES + 1` bytes throws the exact message without decoding.
  - `local storage round-trip and delete`: in a temp dir via an env override (`PHOTO_DIR`), store, read back the same bytes, delete, and read again gives null.
- [ ] **Step 2:** Tests fail. **Step 3:** Implement. **Step 4:** `npm test` passes.
- [ ] **Step 5:** Commit `feat: process and store photos privately`.

---

### Task 4: Photo model, service and authorized route

**Files:**
- Modify: `prisma/schema.prisma` (+ migration `add_photos`; use README's shadow-DB workaround), `src/server/items.ts` (`ItemView.photoId`; `deleteItem` deletes the photo), `src/server/families.ts` (`ChildSummary.photoId`), `src/server/items.test.ts`
- Create: `src/server/photos.ts` (+ `.test.ts`), `src/app/api/photos/[photoId]/route.ts`

**Interfaces:**
- Schema:
  ```
  model Photo { id String @id @default(cuid()); familyId → Family (Cascade); childId → Child (Cascade); pathname String @unique; width Int; height Int; createdAt; @@index([childId]) }
  Child: photoId String? @unique → Photo (SetNull, relation "ChildPhoto")
  Item:  photoId String? @unique → Photo (SetNull, relation "ItemPhoto")
  ```
  `Photo.childId` is the child the photo belongs to; for an item photo, that's the item's child. Authorization is always `canViewChild(actor, photo.childId)`.
- Produces:
  ```ts
  export async function setChildPhoto(userId: string, familyId: string, childId: string, file: Buffer): Promise<{ photoId: string }>   // guardian only (canManageChildren)
  export async function setItemPhoto(userId: string, familyId: string, itemId: string, file: Buffer): Promise<{ photoId: string }>    // canEditItem
  export async function removeChildPhoto(userId: string, familyId: string, childId: string): Promise<void>
  export async function removeItemPhoto(userId: string, familyId: string, itemId: string): Promise<void>
  export async function openPhoto(userId: string, photoId: string): Promise<ReadableStream<Uint8Array>>   // NotFoundError unless the user is a member of photo.familyId and canViewChild
  ```
  - Replacing a photo deletes the old Photo row and its stored file.
  - Store the new file first, then swap the DB rows in a transaction, then delete the old file. If the DB step fails, delete the new file.
- Route `GET /api/photos/[photoId]`:
  - `getCurrentUser()`, then `openPhoto`.
  - Respond `200` with `Content-Type: image/webp` and `Cache-Control: private, max-age=3600`.
  - Any NotFoundError, or no session, gives `404` with an empty body.

- [ ] **Step 1: Write failing tests:**
  - `guardian sets a child photo; member cannot` (`ForbiddenError`).
  - `planner sets their gift's photo; another member cannot`.
  - `openPhoto: hidden child, non-member, removed member → NotFoundError`. Friend sees only Maya and asks for Leo's photo.
  - `replacing deletes the old stored file`: spy on `deletePhoto`, or check the local folder.
  - `deleteItem deletes its photo`: the Photo row and the stored file are both gone.
  - `ItemView and ChildSummary expose photoId`.
- [ ] **Step 2:** Tests fail. **Step 3:** Implement the schema, service and route. **Step 4:** `npm test` passes.
- [ ] **Step 5:** Commit `feat: private photos for children and items`.

---

### Task 5: Photo UI

**Files:**
- Create: `src/lib/shrink-image.ts`, `src/components/photo-field.tsx`
- Modify: `next.config.ts` (Server Actions body size limit `4mb`; check the Next 16 option name in the docs), `src/app/families/[familyId]/page.tsx` (child photo on cards; guardian "Add photo"/"Change photo"/"Remove photo"), `src/app/families/[familyId]/children/[childId]/page.tsx` and `item-form.tsx` (item photo field; thumbnails on items), the matching `actions.ts` files

**Interfaces:**
- Consumes: Task 4 services. Images render as `<img src={`/api/photos/${photoId}`} alt=…>`, plain `img` rather than `next/image`, because the route needs the session cookie.
- `shrinkImage(file: File): Promise<Blob>`:
  - Decode with `createImageBitmap`, honouring EXIF orientation.
  - Draw to a canvas with the longest side at most 1600.
  - Export `image/jpeg` at 0.85.
  - If decoding fails (for example HEIC on a browser that can't decode it), return the original file and let the server decide.
- `PhotoField`:
  - `<input type="file" accept="image/*">`, which opens the camera or gallery on phones.
  - Shows a preview.
  - Replaces the input's file with the shrunk blob before submit, using a `DataTransfer` or by putting the blob into the `FormData` in the submit handler.

UI copy:
- Buttons: `Add photo`, `Change photo`, `Remove photo`.
- Alt text: child photos `{childName}`, item photos `{itemName}`.
- Thumbnails are 64px square, `object-cover`, rounded.
- Item photos go in the add/edit item form. Child photos go on the family page, guardians only.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** `npm run lint && npm run build && npm test` all pass.
- [ ] **Step 3: Manual check** (dev server; on 3001 if 3000 is busy, with `BETTER_AUTH_URL` set for that process), at 375px:
  - As parent, add a photo for Maya. It shows on her card.
  - Plan a gift with a photo. The thumbnail shows.
  - As friend (sees only Maya), Maya's photo loads.
  - Leo's photo URL, opened directly while signed in as friend, gives 404.
  - Change, then remove, the photo. No broken images remain.
  - A 12 MB file is refused with the exact message.
- [ ] **Step 4:** Commit `feat: add photos to children and gifts`.

---

### Task 6: Install to home screen

**Files:**
- Create: `scripts/make-icons.ts` and the generated icons:
  - `src/app/icon.png` (512)
  - `src/app/apple-icon.png` (180)
  - `public/icons/icon-192.png`
  - `public/icons/icon-512.png`
  - `public/icons/maskable-512.png`
  
  Also create `src/app/manifest.ts`.
- Modify: `src/app/layout.tsx` (`viewport.themeColor`, `appleWebApp: { capable: true, title: "Toybox", statusBarStyle: "default" }`), and remove `src/app/favicon.ico` if `icon.png` replaces it.

The icon is a simple, friendly toy-box mark drawn as an SVG in the script:
- an amber-900 rounded square;
- a cream (amber-50) box shape with a lid.

Keep it readable at 48px. The maskable version keeps the mark inside the central 80% safe zone. The script runs with `npx tsx scripts/make-icons.ts`, and its output is committed.

- [ ] **Step 1:** Read `node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md` and the `manifest`/`icon`/`apple-icon` file-convention docs. Implement using the PWA values in Global Constraints.
- [ ] **Step 2:** `npm run build` passes. `curl` the dev server's `/manifest.webmanifest`: JSON with the exact names and colours, and icons that resolve (200, `image/png`).
- [ ] **Step 3: Manual check:**
  - In the built-in browser, the page has the manifest link, theme-color meta and apple-touch-icon.
  - Look at the icons at 48px and 192px: is the mark readable?
- [ ] **Step 4:** Commit `feat: installable home-screen app`.

---

### Task 7: Deployment readiness and guide

**Files:**
- Create: `docs/deploy.md`
- Modify:
  - `package.json`: `"vercel-build": "prisma generate && prisma migrate deploy && next build"`.
  - `prisma.config.ts`: seed uses `--env-file-if-exists=.env`.
  - `README.md`: link to the deploy guide, and the new env vars.
  - `src/server/config.ts`: a startup check for the five production settings via `instrumentation.ts`. Read Next's instrumentation docs; if that doesn't fit Next 16, do the check on first request.
  - `.env.example`.

`docs/deploy.md`: short, numbered steps for a non-expert. In order:
1. **Prisma Postgres:** create a database. Copy its **direct TCP** connection string (`postgres://…`). The app uses the `pg` adapter, so not the `prisma+postgres://` one.
2. **Vercel:** import `indiejesus2/toybox` from GitHub. Set the build command to `npm run vercel-build`. Add the env vars, generating `BETTER_AUTH_SECRET` with `openssl rand -base64 32`.
3. **Vercel Blob:** create a store (private) in the project's Storage tab. This adds `BLOB_READ_WRITE_TOKEN` automatically.
4. **Resend:** create an API key and verify a domain you own (the DNS records Resend shows). Set `EMAIL_FROM` to an address on that domain.
5. Set `BETTER_AUTH_URL` to the production URL (the Vercel URL or a custom domain), then redeploy.
6. **First run:** sign up, confirm the email, create a family, and invite someone.
7. **Never** run the seed against production; the seed refuses to anyway.
8. **Troubleshooting:**
   - `Missing required setting`;
   - emails only reaching you (domain not verified);
   - photo upload failing (Blob store not connected).

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Verify:
  - `npm run build` passes locally.
  - `NODE_ENV=production BETTER_AUTH_URL= npm run start` (after the build) fails with `Missing required setting: BETTER_AUTH_URL`, or the first request errors with that message. Record which.
  - `npm test` passes.
- [ ] **Step 3:** Commit `chore: deploy-ready build and Vercel setup guide`.

---

## Self-review notes

- **Spec coverage:**
  - Email for verification, reset, invites and approval notifications: T1. Phase 2 already calls `sendEmail` for all of these.
  - Guardian email on "gift given": T2.
  - Photos, private, resized and compressed, served only to authorized members: T3–T5.
  - Installable home-screen app: T6.
  - Hosting and vendors: T7, per the owner's choice of Vercel, Prisma Postgres, Blob and Resend.
- **Picked up from earlier reviews:**
  - appUrl must not fall back to localhost in production (T1).
  - The seed's `--env-file` failing without `.env` (T7).
  - Console email logging live tokens (T1 production guard).
  - CR/LF in subjects (T1).
- **Still deferred** (public launch, per the spec): open sign-up abuse limits, data export, account deletion, email change, deleting a family.
