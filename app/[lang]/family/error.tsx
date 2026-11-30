"use client";

import { FamilyErrorBody } from "@/app/components/FamilyErrorBody";

// The family error boundary (bus 97 item 6); the text, the «Код обращения» and the buttons are FamilyErrorBody.
// bus 181 F2 (audit 180 H2, L10): no site header, menu or footer. Inside Family OS the boundary is os/error.tsx, so the
// page keeps the cabinet shell; this one (heritage, the editor, sign-in) stands on its own.
export default function FamilyError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main id="main" className="flex min-h-dvh flex-1 flex-col items-center justify-center bg-[var(--background)] px-4 py-24 text-center"><FamilyErrorBody error={error} reset={reset} /></main>;
}
