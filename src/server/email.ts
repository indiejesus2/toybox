import "server-only";

/** Dev/test sender: logs the message. No real provider in phase 1. */
export async function sendEmail(msg: { to: string; subject: string; text: string }): Promise<void> {
  console.info(`[email] to=${msg.to} subject=${msg.subject}\n${msg.text}`);
}
