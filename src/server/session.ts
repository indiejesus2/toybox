import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  // Read the headers first: during `next build` their dynamic-usage signal is what marks the
  // route dynamic, and it must fire before any runtime-only resource (auth → service input) is touched.
  const h = await headers();
  const session = await auth().api.getSession({ headers: h });
  if (!session) return null;
  const { id, name, email } = session.user;
  return { id, name, email };
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  return user;
}
