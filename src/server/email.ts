import "server-only";
import { Resend } from "resend";
import { emailFrom, emailMode, resendApiKey } from "@/server/settings";

/** Sends plain text email: through Resend when a key is set, otherwise logs it (development only). */
export async function sendEmail(msg: { to: string; subject: string; text: string }): Promise<void> {
  const subject = msg.subject.replace(/[\r\n]/g, " ");
  if (emailMode() === "console") {
    console.info(`[email] to=${msg.to} subject=${subject}\n${msg.text}`);
    return;
  }
  const { error } = await new Resend(resendApiKey()).emails.send({
    from: emailFrom(),
    to: msg.to,
    subject,
    text: msg.text,
  });
  if (error) throw new Error(`Email failed: ${error.message}`);
}
