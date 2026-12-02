import { Suspense } from "react";
import { ForgotPasswordForm, ForgotPasswordFromUrl } from "./forgot-password-form";

export default function ForgotPasswordPage() {
  // useSearchParams needs a Suspense boundary under cacheComponents; the fallback keeps the
  // static shell from being blank (disabled, so nothing is submitted before hydration).
  return (
    <Suspense fallback={<ForgotPasswordForm nextParam={null} disabled />}>
      <ForgotPasswordFromUrl />
    </Suspense>
  );
}
