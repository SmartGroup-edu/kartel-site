"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { registryTabs, sectionName } from "../lib/family-os-shell.mjs";

/**
 * bus 181 F2 (audit 180 H2): «Реестр и KARTEL Core» is one item of the cabinet menu over seven pages; this row, under
 * the page's eyebrow, moves between them (it replaces the old site header's second row). One line: on a phone it
 * scrolls sideways, and the current tab is scrolled into view (on /core it is the last one). Names from the one naming
 * source (family-os-shell.mjs).
 */
export default function RegistryTabs({ lang }: { lang: "EN" | "RU" }) {
  const pathname = (usePathname() ?? "").replace(/\/+$/, "");
  const tabs = registryTabs(lang);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const ul = list.current, cur = ul?.querySelector<HTMLElement>('[aria-current="page"]');
    if (ul && cur && ul.scrollWidth > ul.clientWidth) ul.scrollLeft = Math.max(0, cur.offsetLeft - ul.offsetLeft - 16);
  }, [pathname]);
  return (
    <nav aria-label={sectionName(lang, "registryTabs")} data-registry-tabs="" className="mb-8 print:hidden">
      <ul ref={list} className="flex flex-nowrap gap-x-5 overflow-x-auto overscroll-x-contain whitespace-nowrap text-[15px] shadow-[inset_0_-1px_0_var(--border)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((x) => {
          const on = pathname === x.href;
          return (
            <li key={x.id} className="shrink-0">
              <Link prefetch={false} href={x.href} aria-current={on ? "page" : undefined}
                className={`inline-flex min-h-11 items-center border-b-2 focus-visible:outline-offset-[-3px] ${on ? "border-[var(--accent)] font-medium text-[var(--foreground)]" : "border-transparent text-[var(--text-secondary)] hover:text-[var(--foreground)]"}`}>
                {x.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
