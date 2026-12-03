# Deploying Toybox

This guide puts Toybox on the internet using four services: **Prisma Postgres** (the database),
**Vercel** (hosts the app), **Vercel Blob** (private photo storage) and **Resend** (sends email).
You create the accounts and paste the keys yourself; nothing here needs to be run on your computer
except one command to make a secret.

Keep every key and token to yourself. Never put them in the code, in GitHub, or in a chat.

## 1. Create the database (Prisma Postgres)

1. Sign in to the Prisma Data Platform and create a new project with a **Prisma Postgres** database.
2. Find the **direct connection string** for the database. It starts with `postgres://`.
3. Copy it and keep it somewhere safe for step 2. It is your `DATABASE_URL`.

Do not use the one that starts with `prisma+postgres://`. Toybox talks to the database directly and
that kind will not work.

## 2. Import the project into Vercel

1. In Vercel, choose **Add New... > Project** and import the GitHub repository `indiejesus2/toybox`.
2. Before deploying, open **Build and Output Settings** and set the **Build Command** to
   `npm run vercel-build` (turn on the override). That command (`scripts/vercel-build.mjs`) builds the
   app, and for **Production** deployments only it first sets up or updates the database tables
   (`prisma migrate deploy`). Preview deployments never touch the database tables. (Vercel also uses a
   script called `vercel-build` automatically when it exists, but setting it yourself removes any
   doubt.)
3. Open **Environment Variables** and add these. The other three come in steps 3 and 4.

   **Every variable in this guide is for the Production environment only.** When you add one, leave
   **Production** ticked and untick **Preview** and **Development**. Vercel makes a Preview deployment
   for every branch and pull request; if those had these settings, a half-finished change could read
   and change your family's real data and photos and send real emails to your relatives. (A Preview
   deployment without settings simply shows errors if you open it. That is fine: only Production is
   for your family.)

   | Name                 | Value                                                              |
   | -------------------- | ------------------------------------------------------------------ |
   | `DATABASE_URL`       | the `postgres://` string from step 1                               |
   | `BETTER_AUTH_SECRET` | a long random secret, made as shown below                          |
   | `BETTER_AUTH_URL`    | fill in at step 5 (the web address of your app)                    |

   To make the secret, run this in PowerShell, Terminal or any command prompt that has Node.js:

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

   On Mac or Linux, `openssl rand -base64 32` does the same. Paste the output as the value.

The first deploy builds successfully, but the app itself shows errors until every setting is in
place. That is expected. Carry on and redeploy at step 5.

## 3. Add photo storage (Vercel Blob)

1. In your Vercel project, open the **Storage** tab and create a **Blob** store.
2. Choose **Private** access.
3. Connect it to this project. When Vercel asks which environments to connect, choose
   **Production** only (untick Preview and Development), for the same reason as in step 2. Vercel
   adds `BLOB_READ_WRITE_TOKEN` to your environment variables for you. Check it is listed under
   Settings > Environment Variables, for Production only.

## 4. Set up email (Resend)

1. Create a Resend account and an **API key**. Add it to Vercel as `RESEND_API_KEY`.
2. In Resend, add a **domain you own** and add the DNS records it shows you at the place where you
   bought the domain. Wait until Resend says the domain is verified.
3. Add `EMAIL_FROM` to Vercel, using an address on that domain, for example
   `Toybox <hello@yourdomain.com>`.

Until a domain is verified, Resend only delivers to your own address, so relatives will not receive
invites. Do this step before inviting anyone.

## 5. Tell the app its own address, then redeploy

1. In Vercel, find your app's address (the `https://...vercel.app` link, or your own domain if you
   attached one).
2. Add `BETTER_AUTH_URL` with that address, for example `https://your-app.vercel.app`. No slash at
   the end.
3. Open the **Deployments** tab, pick the latest one and choose **Redeploy**.

Always open the app at its `BETTER_AUTH_URL` address: signing in from any other address (such as
another `vercel.app` link for the same project) fails. If you add your own domain later, change
`BETTER_AUTH_URL` to it and redeploy.

All five of `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM` and
`BLOB_READ_WRITE_TOKEN` must be set. If one is missing, the app refuses to start and the logs say
which one.

## 6. First run

1. Open your app and sign up.
2. Open the confirmation email and click the link.
3. Create a family, add a child, and invite someone by email.
4. Check that the invite arrives and the link works. Try adding a photo too.

## 7. Never seed production

The demo data command (`npm run db:seed`) is for local development only. It adds accounts with a
well-known password. It refuses to run when `NODE_ENV` is `production`, but do not point it at the
production database either.

## 8. Troubleshooting

- **`Missing required setting: NAME`** in the Vercel logs or on a page: that environment variable is
  not set (or is blank) for the Production environment. Add it under Settings > Environment Variables
  and redeploy. Changes only apply to new deployments.
- **Emails only reach you:** your domain is not verified in Resend yet, or `EMAIL_FROM` is not an
  address on the verified domain. Fix it in Resend, then check `EMAIL_FROM` in Vercel.
- **Photo upload fails:** the Blob store is not connected to this project, or
  `BLOB_READ_WRITE_TOKEN` is missing. Reconnect the store in the Storage tab and redeploy.
- **Build fails at the database step:** check that `DATABASE_URL` is the `postgres://` string, not the
  `prisma+postgres://` one, and that it is set for the Production environment.
