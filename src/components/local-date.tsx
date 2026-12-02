"use client";

import { useId } from "react";

const OPTIONS: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };

/**
 * "Dec 16" in the viewer's time zone, not the server's. On a full page load an inline script fixes
 * the server-rendered text before hydration (see Next's "preventing flash before hydration" guide);
 * on client navigations the component renders in the browser.
 */
export function LocalDate({ date }: { date: Date }) {
  const id = useId();
  const iso = new Date(date).toISOString();
  const script = `{var n=document.getElementById(${JSON.stringify(id)});if(n)n.textContent=new Date(${JSON.stringify(iso)}).toLocaleDateString("en-US",${JSON.stringify(OPTIONS)})}`;
  return (
    <>
      <time id={id} dateTime={iso} suppressHydrationWarning>
        {new Date(iso).toLocaleDateString("en-US", OPTIONS)}
      </time>
      <script
        type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: script }}
      />
    </>
  );
}
