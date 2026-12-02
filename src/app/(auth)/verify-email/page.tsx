import Link from "next/link";
import { AuthCard } from "@/components/auth-ui";

export default function VerifyEmailPage() {
  return (
    <AuthCard title="Verify your email">
      <p>Check your inbox for a link to confirm your email.</p>
      <p className="text-sm">
        Already confirmed? <Link className="underline" href="/sign-in">Sign in</Link>
      </p>
    </AuthCard>
  );
}
