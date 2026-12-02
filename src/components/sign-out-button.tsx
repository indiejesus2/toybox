"use client";

import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  return (
    <button
      type="button"
      className="min-h-11 rounded-lg px-3 text-sm font-medium underline"
      onClick={async () => {
        await authClient.signOut();
        window.location.replace("/sign-in");
      }}
    >
      Sign out
    </button>
  );
}
