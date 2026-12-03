// The app root: what the "toybox" project on Prisma Cloud runs.
import { appRoot } from "@prisma/composer";
import { variable } from "@prisma/composer-prisma-cloud";
import { postgres } from "@prisma/composer-prisma-cloud/orm";
import web, { ormContract } from "./service.mjs";

export default appRoot("toybox", ({ provision }) => {
  const authSecret = provision(variable.secret({ name: "BETTER_AUTH_SECRET" })); // Secret that signs Better Auth sessions.
  const authBaseUrl = provision(variable({ name: "BETTER_AUTH_URL" })); // The site's base URL, used in auth and email links.
  const emailFrom = provision(variable({ name: "EMAIL_FROM" })); // The From address for the app's outgoing email.
  const resendApiKey = provision(variable.secret({ name: "RESEND_API_KEY" })); // API key that sends the app's email through Resend.
  const blobToken = provision(variable.secret({ name: "BLOB_READ_WRITE_TOKEN" })); // Token that stores uploaded photos in blob storage.

  const db = provision(
    postgres({ name: "db", contract: ormContract, config: "./prisma.config.ts" }),
  );
  provision(web, {
    deps: { db },
    input: {
      authSecret,
      authBaseUrl,
      emailFrom,
      resendApiKey,
      blobToken,
    },
  });
});
