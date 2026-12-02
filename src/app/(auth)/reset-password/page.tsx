import { Suspense } from "react";
import { ResetPasswordForm, ResetPasswordFromUrl } from "./reset-password-form";

export default function ResetPasswordPage() {
  return (
    // Fallback: the form's static shell (disabled) until the token is read from the URL.
    <Suspense fallback={<ResetPasswordForm token={null} disabled />}>
      <ResetPasswordFromUrl />
    </Suspense>
  );
}
