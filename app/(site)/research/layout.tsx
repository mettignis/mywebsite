import type { Metadata } from "next";
import Link from "next/link";
import { requireResearchSession } from "@/lib/research/auth";
import styles from "./research.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Research Garden",
  description: "Private research notes",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function ResearchLayout({ children }: { children: React.ReactNode }) {
  await requireResearchSession();
  return <section className={styles.garden}>
    <nav className={styles.privateNav} aria-label="Private sections">
      <Link href="/research">Research Garden</Link>
      <span>Private · <a href="/tasks">Tasks</a></span>
    </nav>
    {children}
  </section>;
}
