"use client";

import { authClient } from "@/lib/auth-client";

/** `next`: where sign-in should return to afterwards, e.g. the invite being opened. */
export function SignOutButton({ next }: { next?: string } = {}) {
  return (
    <button
      type="button"
      className="min-h-11 rounded-lg px-3 text-sm font-medium underline"
      onClick={async () => {
        await authClient.signOut();
        window.location.replace(next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in");
      }}
    >
      Sign out
    </button>
  );
}
