import { guard } from "@/lib/tasks-auth";
import { privateHeaders } from "@/lib/research/auth";
import { paperFromCrossref, parsePaperQuery } from "@/lib/research/papers";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const denied = await guard();
  if (denied) return denied;
  const query = parsePaperQuery(new URL(req.url).searchParams.get("q")?.trim() ?? "");
  if (!query) return Response.json({ error: "Enter a title (3–300 characters), DOI or doi.org link." }, { status: 400, headers: privateHeaders });
  const url = new URL(query.doi ? `https://api.crossref.org/works/${encodeURIComponent(query.doi)}` : "https://api.crossref.org/works");
  if (query.query) { url.searchParams.set("query.bibliographic", query.query); url.searchParams.set("rows", "8"); }
  try {
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000), headers: {
      "User-Agent": "AnnaResearchGarden/1.0 (https://www.annamettifogo.com)", Accept: "application/json",
    } });
    if (response.status === 404) return Response.json({ papers: [] }, { headers: privateHeaders });
    if (!response.ok) return Response.json({ error: "Crossref is temporarily unavailable. Try again shortly." }, { status: 502, headers: privateHeaders });
    const data = await response.json();
    const works = query.doi ? [data.message] : data.message?.items;
    if (!Array.isArray(works)) throw new Error("Invalid Crossref response");
    const papers = works.slice(0, 8).map(paperFromCrossref).filter(Boolean);
    return Response.json({ papers }, { headers: privateHeaders });
  } catch {
    return Response.json({ error: "Could not reach Crossref. Retry or add a paper using the Obsidian template." }, { status: 502, headers: privateHeaders });
  }
}
