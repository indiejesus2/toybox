import { Suspense } from "react";
import { SignUpForm, SignUpFromUrl } from "./sign-up-form";

export default function SignUpPage() {
  // useSearchParams needs a Suspense boundary under cacheComponents; the fallback keeps the
  // static shell from being blank (disabled, so nothing is submitted before hydration).
  return (
    <Suspense fallback={<SignUpForm nextParam={null} disabled />}>
      <SignUpFromUrl />
    </Suspense>
  );
}
