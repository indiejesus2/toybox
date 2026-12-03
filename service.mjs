// The app's single service: its database dependency and the input it reads at boot.
// Pure declarations — loaded by module.mjs (deploy) and by the app (src/server/db.ts).
import { type } from "arktype";
import nextjsBuild from "@prisma/composer/nextjs";
import { compute } from "@prisma/composer-prisma-cloud";
import { dataContract, postgres } from "@prisma/composer-prisma-cloud/orm";
import { field, secretString } from "@prisma/composer/arktype";
import contractJson from "./src/prisma/contract.json" with { type: "json" };

/** The app's data contract, shared by the service's dependency and the provisioned database. */
export const ormContract = dataContract(contractJson);

export default compute({
  name: "web",
  deps: {
    db: postgres(ormContract),
  },
  input: type({
    // Secret that signs Better Auth sessions.
    authSecret: secretString(),
    // The site's base URL, used in auth and email links.
    authBaseUrl: field(type("string")),
    // The From address for the app's outgoing email.
    emailFrom: field(type("string")),
    // API key that sends the app's email through Resend.
    resendApiKey: secretString(),
    // Token that stores uploaded photos in blob storage.
    blobToken: secretString(),
  }),
  build: nextjsBuild({ module: import.meta.url, appDir: "." }),
});
