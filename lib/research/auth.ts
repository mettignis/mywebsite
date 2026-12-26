import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_NAME, verifySessionEdge } from "@/lib/tasks-session";

export async function requireResearchSession() {
  if (!await verifySessionEdge((await cookies()).get(COOKIE_NAME)?.value)) redirect("/tasks/login?next=/research");
}
export const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
