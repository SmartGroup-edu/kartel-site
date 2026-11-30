"use client";

// The description's table of contents (bus 179 A): Roman numerals, sticky; on phones a row of chips. Scroll-spy marks
// the section in the reading band (30 %–40 % from the top, as in the mockup) and, on phones, scrolls the chip row — never
// the page — so the active chip stays in view. The links work without script; only the highlight needs it.
import { useEffect, useRef, useState } from "react";
import { crestStyles as s } from "./CrestChrome";

export default function CrestToc({ label, items }: { label: string; items: { id: string; name: string; roman: string }[] }) {
  // The first item («Вступление» / Introduction) is active from the start, as in the v7 mockup (bus 181 L13).
  const [on, setOn] = useState<string | null>(items[0]?.id ?? null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) setOn((e.target as HTMLElement).dataset.ftsec ?? null); }), { rootMargin: "-30% 0px -60% 0px" });
    document.querySelectorAll<HTMLElement>("[data-ftsec]").forEach((x) => io.observe(x));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const nav = navRef.current;
    if (!on || !nav || nav.scrollWidth <= nav.clientWidth) return;
    const a = nav.querySelector<HTMLElement>(`[data-toc="${on}"]`);
    if (a) nav.scrollTo({ left: a.offsetLeft - 20, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [on]);

  return (
    <nav className={s.toc} aria-label={label} ref={navRef}>
      {items.map((x) => (
        <a key={x.id} href={`#ft-${x.id}`} data-toc={x.id} className={on === x.id ? s.on : undefined} aria-current={on === x.id ? "location" : undefined}>
          <i aria-hidden="true">{x.roman}</i>{x.name}
        </a>
      ))}
    </nav>
  );
}
