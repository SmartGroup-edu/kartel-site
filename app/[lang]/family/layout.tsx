// bus 176 P1b: the cabinet's stylesheet loads here, not in the root [lang] layout, so the public crest home does not
// wait for it (app/crest-base.css carries the reset every page needs).
import type { Metadata } from "next";
import "../../globals.css";

// bus 181 L5: every page under /family is noindex, so none carries the home's canonical or hreflang (mixed signals).
export const metadata: Metadata = { alternates: null };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
