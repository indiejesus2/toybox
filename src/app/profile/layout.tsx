import { AppHeader } from "@/components/app-header";

export default function ProfileLayout({ children }: LayoutProps<"/profile">) {
  return (
    <>
      <AppHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-8 px-4 py-6 text-base">{children}</main>
    </>
  );
}
