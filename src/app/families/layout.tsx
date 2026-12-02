import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";

export default function FamiliesLayout({ children }: LayoutProps<"/families">) {
  return (
    <>
      <header className="border-b border-amber-200 bg-amber-50">
        <div className="mx-auto flex w-full max-w-md items-center justify-between px-4">
          <Link href="/families" className="flex min-h-11 items-center text-xl font-bold text-amber-900">
            Toybox
          </Link>
          <SignOutButton />
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-8 px-4 py-6 text-base">{children}</main>
    </>
  );
}
