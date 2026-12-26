"use client";

import { usePathname } from "next/navigation";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";

export function SiteFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/tasks/login") {
    return <main className="min-h-screen">{children}</main>;
  }

  if (pathname === "/research" || pathname.startsWith("/research/")) {
    return <main className="min-h-screen" style={{ padding: 0 }}>{children}</main>;
  }

  return <>
    <Header />
    <div className="site-shell relative min-h-screen flex flex-col">
      <main className="site-content flex-1 pt-36 pb-40">{children}</main>
      <Footer />
    </div>
  </>;
}
