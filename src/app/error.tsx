"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";
import { buttonClass } from "@/components/action-form";

export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-10">
      <h1 className="text-2xl font-bold">Something went wrong</h1>
      <p className="text-lg text-stone-700">Sorry — that didn&apos;t load. Please try again in a moment.</p>
      <button type="button" className={buttonClass("primary")} onClick={() => retry()}>
        Try again
      </button>
    </main>
  );
}
