"use client";

import { useEffect, useState } from "react";
import { useParams, usePathname } from "next/navigation";
import { H1, PROSE } from "@/app/lib/typeScale";
import { RefCode } from "@/app/components/NotFoundView";
import { familyRefText } from "@/app/content/notFound";
import { sectionName } from "@/app/lib/family-os-shell.mjs";
import { typographDict } from "@/app/lib/typograph.mjs";
import { newRef, refFromDigest, routeClass } from "@/app/lib/family-ref.mjs";

// Family OS error boundary (bus 97 item 6): «Код обращения» on the page. A server error's code is a prefix of
// Next's digest, which the server already logged with the error. A client error has no digest: we make a
// code and report it (code + route class only) so it also lands in the server log.
const RU = { heading: "Что-то пошло не так", cta: "Повторить" }, EN = { heading: "Something went wrong", cta: "Try again" };
const FAMILY_REF_RU = typographDict(familyRefText.ru); // QA-158 N5

/** The error's text, code and buttons — inside the cabinet shell (app/[lang]/family/os/error.tsx) or on its own
 *  (app/[lang]/family/error.tsx). */
export function FamilyErrorBody({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const params = useParams<{ lang: string }>();
  const lang = params?.lang === "ru" ? "ru" : "en";
  const t = lang === "ru" ? RU : EN, f = lang === "ru" ? FAMILY_REF_RU : familyRefText.en;
  const pathname = usePathname();
  const digest = error instanceof Error ? error.digest : undefined;
  const [code, setCode] = useState<string | null>(() => refFromDigest(digest));

  useEffect(() => {
    if (code) return;
    const ref = newRef();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the code is made once, after mount, to keep SSR and hydration equal
    setCode(ref);
    fetch("/api/family-ref", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ref, route: routeClass(pathname) }), credentials: "same-origin", keepalive: true }).catch(() => {});
  }, [code, pathname]);

  return (
    <>
        <h1 className={H1}>{t.heading}</h1>
        <p className={`mt-4 max-w-md ${PROSE}`}>{f.error}</p>
        {code && <RefCode label={f.code} code={code} />}
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button onClick={reset} className="inline-flex min-h-11 items-center rounded-md bg-[var(--fos-primary)] px-5 text-[15px] font-medium text-[var(--fos-on-primary)] hover:bg-[var(--fos-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">{t.cta}</button>
          <a href={`/${lang}/family/os`} className="inline-flex min-h-11 items-center rounded-md border border-[var(--accent)] px-5 text-[15px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">{sectionName(lang === "ru" ? "RU" : "EN", "today")}</a>
        </div>
    </>
  );
}
