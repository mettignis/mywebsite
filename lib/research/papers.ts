import type { Paper } from "./model";
import { pageCount, safeExternal } from "./model";

type Work = {
  DOI?: string; title?: string[]; author?: { given?: string; family?: string; name?: string }[];
  "container-title"?: string[]; event?: { name?: string };
  published?: { "date-parts"?: number[][] };
  page?: string;
  link?: { URL?: string; "content-type"?: string }[];
};
const clean = (value: string | undefined) => typeof value === "string" ? value.replace(/<[^>]*>/g, "").replace(/[\r\n]/g, " ").trim().slice(0, 1000) : "";
export function paperFromCrossref(work: Work): Paper | null {
  const doi = clean(work.DOI);
  const title = clean(work.title?.[0]);
  if (!doi || !/^10\.\d{4,9}\/\S+$/i.test(doi) || !title) return null;
  return { doi, title, authors: (work.author ?? []).slice(0, 100).map(author => clean(author.name || [author.given, author.family].filter(Boolean).join(" "))).filter(Boolean),
    year: String(work.published?.["date-parts"]?.[0]?.[0] ?? ""),
    venue: clean(work.event?.name || work["container-title"]?.[0]),
    url: `https://doi.org/${doi}`,
    pages: pageCount(work.page),
    pdf: safeExternal(work.link?.find(link => link["content-type"] === "application/pdf")?.URL ?? "") ?? "",
  };
}
export function parsePaperQuery(query: string): { doi?: string; query?: string } | null {
  if (query.length < 3 || query.length > 300 || /[\u0000-\u001f]/.test(query)) return null;
  const candidate = query.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  if (/^10\.\d{4,9}\/\S+$/i.test(candidate)) return { doi: candidate };
  // Do not fetch arbitrary URLs or pretend publisher URLs are supported importers.
  if (/^https?:\/\//i.test(query)) return null;
  return { query };
}
