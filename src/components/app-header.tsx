import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";

export function AppHeader() {
  return (
    <header className="border-b border-amber-200 bg-amber-50">
      <div className="mx-auto flex w-full max-w-md items-center justify-between px-4">
        <Link href="/families" className="flex min-h-11 items-center text-xl font-bold text-amber-900">
          Toybox
        </Link>
        <nav className="flex items-center">
          <Link href="/profile" className="flex min-h-11 items-center px-3 text-sm font-medium underline">
            Profile
          </Link>
          <SignOutButton />
        </nav>
      </div>
    </header>
  );
}
