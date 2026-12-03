import "server-only";
import { Resend } from "resend";
import { emailMode, requiredInProduction } from "@/server/config";

/** Sends plain text email: through Resend when RESEND_API_KEY is set, otherwise logs it (development only). */
export async function sendEmail(msg: { to: string; subject: string; text: string }): Promise<void> {
  const subject = msg.subject.replace(/[\r\n]/g, " ");
  // In production these throw when missing, so live tokens are never logged to the console.
  const apiKey = requiredInProduction("RESEND_API_KEY");
  const from = requiredInProduction("EMAIL_FROM");

  if (emailMode() === "console" || !apiKey) {
    console.info(`[email] to=${msg.to} subject=${subject}\n${msg.text}`);
    return;
  }
  if (!from) throw new Error("Missing required setting: EMAIL_FROM");

  const { error } = await new Resend(apiKey).emails.send({ from, to: msg.to, subject, text: msg.text });
  if (error) throw new Error(`Email failed: ${error.message}`);
}
