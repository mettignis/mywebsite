import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, verifySessionEdge } from "@/lib/tasks-session";

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // Installation metadata is public; task pages and APIs still require a session.
  if (pathname === "/tasks/manifest.webmanifest" || pathname === "/tasks/apple-icon.png") {
    return NextResponse.next();
  }
  if (pathname === "/tasks/login" || pathname === "/api/tasks/auth") return NextResponse.next();

  if (await verifySessionEdge(req.cookies.get(COOKIE_NAME)?.value)) {
    const response = NextResponse.next();
    if (pathname.startsWith("/research") || pathname.startsWith("/api/research")) {
      response.headers.set("Cache-Control", "private, no-store");
      response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      response.headers.set("Referrer-Policy", "no-referrer");
    }
    return response;
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/tasks/login";
  url.search = "";
  if (pathname.startsWith("/research")) url.searchParams.set("next", pathname);
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/tasks/:path*", "/api/tasks/:path*", "/research/:path*", "/api/research/:path*"] };
