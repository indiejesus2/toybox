import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/server/session";

async function RedirectIfSignedIn() {
  if (await getCurrentUser()) redirect("/families");
  return null;
}

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-8 px-4 py-10">
      <div className="flex flex-col gap-3">
        <h1 className="text-4xl font-semibold tracking-tight">Toybox</h1>
        <p className="text-lg">See what they have. Plan what to give.</p>
        <p>
          Keep a list of your child&apos;s toys and invite relatives to see it, so birthdays and holidays
          don&apos;t bring a second copy of the same gift.
        </p>
      </div>
      <div className="flex flex-col gap-3">
        <Link
          href="/sign-up"
          className="flex min-h-11 items-center justify-center rounded-lg bg-foreground px-4 font-medium text-background"
        >
          Sign up
        </Link>
        <Link
          href="/sign-in"
          className="flex min-h-11 items-center justify-center rounded-lg border border-current/30 px-4 font-medium"
        >
          Sign in
        </Link>
      </div>
      <Suspense>
        <RedirectIfSignedIn />
      </Suspense>
    </main>
  );
}
