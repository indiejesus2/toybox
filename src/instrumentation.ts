// Runs once when the server starts: a deployed app with a missing setting fails to boot instead of failing mid-request.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { checkProductionSettings } = await import("@/server/settings");
  checkProductionSettings();
}
