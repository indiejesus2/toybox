import Link from "next/link";

export default function FamilyNotFound() {
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">Not found</h1>
      <p className="text-lg text-stone-700">
        We couldn&apos;t find that. It may have been removed, or you may not have access.
      </p>
      <Link
        href="/families"
        className="flex min-h-11 items-center justify-center rounded-lg bg-foreground px-4 font-medium text-background"
      >
        Back to your families
      </Link>
    </section>
  );
}
