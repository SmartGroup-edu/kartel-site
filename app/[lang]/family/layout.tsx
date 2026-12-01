// bus 176 P1b: the cabinet's stylesheet loads here, not in the root [lang] layout, so the public crest home does not
// wait for it (app/crest-base.css carries the reset every page needs).
import type { Metadata } from "next";
import "../../globals.css";

// bus 181 L5: every page under /family is noindex, so none carries the home's canonical or hreflang (mixed signals).
// bus 183 U3: the cabinet installs as its own app («KARTEL · Семья», opens on «Сегодня» / «Мой день») — its own manifest
// (id /family-os), so installing it never installs the public crest site; iOS needs the home-screen app for notifications.
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  return { alternates: null, manifest: `/family-${lang === "en" ? "en" : "ru"}.webmanifest`, appleWebApp: { capable: true, title: "KARTEL", statusBarStyle: "default" } };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
