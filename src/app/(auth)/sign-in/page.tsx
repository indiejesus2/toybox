import { Suspense } from "react";
import { SignInForm } from "./sign-in-form";

export default function SignInPage() {
  // useSearchParams in the form needs a Suspense boundary under cacheComponents.
  return (
    <Suspense>
      <SignInForm />
    </Suspense>
  );
}
