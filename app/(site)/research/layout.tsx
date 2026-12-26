import type { Metadata } from "next";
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
    {children}
  </section>;
}
