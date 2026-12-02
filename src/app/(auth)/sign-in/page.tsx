import { Suspense } from "react";
import { SignInForm, SignInFromUrl } from "./sign-in-form";

export default function SignInPage() {
  // useSearchParams needs a Suspense boundary under cacheComponents; the fallback keeps the
  // static shell from being blank (disabled, so nothing is submitted before hydration).
  return (
    <Suspense fallback={<SignInForm nextParam={null} disabled />}>
      <SignInFromUrl />
    </Suspense>
  );
}
