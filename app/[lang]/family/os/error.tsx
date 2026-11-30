"use client";

import { FamilyErrorBody } from "@/app/components/FamilyErrorBody";

// bus 181 F2: an error on a Family OS page renders inside the cabinet shell (os/layout.tsx), not in place of it.
export default function FamilyOsError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="flex flex-col items-center py-16 text-center"><FamilyErrorBody error={error} reset={reset} /></div>;
}
