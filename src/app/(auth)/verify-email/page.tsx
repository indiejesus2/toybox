import Link from "next/link";
import { Suspense } from "react";
import { AuthCard } from "@/components/auth-ui";

export default function VerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  return (
    <AuthCard title="Verify your email">
      <p>Check your inbox for a link to confirm your email.</p>
      <Suspense fallback={<SignInLink next={null} />}>
        <SignInLinkFromUrl searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function SignInLinkFromUrl({ searchParams }: { searchParams: PageProps<"/verify-email">["searchParams"] }) {
  const { next } = await searchParams;
  return <SignInLink next={typeof next === "string" ? next : null} />;
}

// The sign-in page validates ?next= before using it.
function SignInLink({ next }: { next: string | null }) {
  return (
    <p className="text-sm">
      Already confirmed?{" "}
      <Link className="underline" href={next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in"}>
        Sign in
      </Link>
    </p>
  );
}
