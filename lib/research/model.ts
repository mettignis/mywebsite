import { parseDocument, stringify } from "yaml";
import { unified } from "unified";
import remarkParse from "remark-parse";
import { visit } from "unist-util-visit";

export const statuses = ["to-read", "reading", "read"] as const;
export type Status = typeof statuses[number];
export type Note = {
  path: string; title: string; kind: "paper" | "concept" | "idea" | "note";
  authors: string[]; year: string; venue: string; url: string; doi: string;
  tags: string[]; status: Status; body: string; links: string[]; aliases: string[];
  pages: number | null; pdf: string;
};
export type Paper = Pick<Note, "title" | "authors" | "year" | "venue" | "url" | "doi" | "pages" | "pdf">;

export function pageCount(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const range = typeof value === "string" ? /^(\d+)\s*[-–]\s*(\d+)$/.exec(value.trim()) : null;
  const count = range ? Number(range[2]) - Number(range[1]) + 1 : Number(value);
  return Number.isSafeInteger(count) && count > 0 && count <= 10000 ? count : null;
}

const list = (value: unknown): string[] => Array.isArray(value)
  ? value.filter((item): item is string => typeof item === "string")
  : typeof value === "string" ? value.split(",").map(item => item.trim()).filter(Boolean) : [];
const text = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value) : "";
const basename = (file: string) => file.split("/").at(-1)!.replace(/\.md$/i, "");
const relativePath = (from: string, name: string) => {
  const parts: string[] = [];
  for (const part of [...from.split("/").slice(0, -1), ...name.split("/")]) {
    if (part === "..") { if (!parts.length) return ""; parts.pop(); }
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
};

export function parseNote(file: string, source: string): Note {
  let body = source.replace(/^\uFEFF/, "");
  let data: Record<string, unknown> = {};
  const frontmatter = body.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (frontmatter) {
    const doc = parseDocument(frontmatter[1], { uniqueKeys: true });
    if (doc.errors.length) throw new Error(`Invalid YAML in ${file}`);
    const value = doc.toJS({ maxAliasCount: 20 });
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error(`Invalid metadata in ${file}`);
    data = value;
    body = body.slice(frontmatter[0].length);
  }
  const root = unified().use(remarkParse).parse(body);
  const links: string[] = [];
  visit(root, "text", node => {
    for (const match of node.value.matchAll(/\[\[([^\]\n]+)\]\]/g)) links.push(match[1].split("|")[0]);
  });
  visit(root, "link", node => { if (!/^[a-z][a-z\d+.-]*:/i.test(node.url)) links.push(node.url); });
  const folder = file.split("/")[0];
  const kind = data.type ?? ({ papers: "paper", concepts: "concept", ideas: "idea" } as Record<string, string>)[folder];
  return {
    path: file, title: text(data.title) || body.match(/^#\s+(.+)$/m)?.[1] || basename(file),
    kind: kind === "paper" || kind === "concept" || kind === "idea" ? kind : "note",
    authors: list(data.authors), year: text(data.year), venue: text(data.venue ?? data.conference),
    url: safeExternal(text(data.url ?? data.source)) ?? "", doi: text(data.doi),
    tags: list(data.tags).map(tag => tag.replace(/^#/, "")), aliases: list(data.aliases),
    status: statuses.includes(data.status as Status) ? data.status as Status : "to-read",
    pages: pageCount(data.pages ?? data.page_count), pdf: text(data.pdf ?? data.pdf_url),
    body, links,
  };
}

export function safeExternal(href: string): string | null {
  try { const url = new URL(href); return ["http:", "https:"].includes(url.protocol) ? url.href : null; }
  catch { return null; }
}

export function safeVaultPath(file: string): boolean {
  return !!file && file.length < 1024 && !/[\\\u0000-\u001f]/.test(file)
    && !file.startsWith("/") && file.split("/").every(part => !!part && !part.startsWith("."));
}

// Current Next route params preserve URL encoding. Decode each segment once,
// and reject encoded separators rather than interpreting them as new directories.
export function vaultPathFromParams(segments: string[]): string | null {
  try {
    const parts = segments.map(segment => decodeURIComponent(segment));
    if (parts.some(part => part.includes("/"))) return null;
    const file = parts.join("/");
    return safeVaultPath(file) ? file : null;
  } catch { return null; }
}

export function noteHref(file: string): string {
  return `/research/notes/${file.split("/").map(encodeURIComponent).join("/")}`;
}
export function assetHref(file: string): string {
  return `/api/research/assets/${file.split("/").map(encodeURIComponent).join("/")}`;
}
export function paperPdfHref(note: Pick<Note, "pdf" | "path">, assets: string[] = []): string | null {
  return safeExternal(note.pdf) ?? (/\.pdf$/i.test(note.pdf) ? resolveLink(note.pdf, note.path, [], assets) : null);
}
export const headingId = (value: string) => value.toLocaleLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s+/g, "-");

export function resolveLink(target: string, from: string, notes: Note[], assets: string[] = []): string | null {
  const [raw, fragment] = target.split("#", 2);
  let name: string;
  try { name = decodeURIComponent(raw); } catch { return null; }
  if (!name && fragment) return `${noteHref(from)}#${headingId(fragment)}`;
  if (!name || /^[a-z][a-z\d+.-]*:/i.test(name) || name.startsWith("/")) return null;
  const relative = relativePath(from, name);
  const candidates = [relative, name];
  const exact = notes.find(note => candidates.some(candidate => note.path === candidate || note.path === `${candidate}.md`));
  const key = name.replace(/\.md$/i, "").toLocaleLowerCase();
  const matches = notes.filter(note => basename(note.path).toLocaleLowerCase() === key
    || note.aliases.some(alias => alias.toLocaleLowerCase() === key));
  const note = exact ?? (matches.length === 1 ? matches[0] : undefined);
  if (note) return `${noteHref(note.path)}${fragment ? `#${headingId(fragment)}` : ""}`;
  const asset = candidates.find(candidate => safeVaultPath(candidate) && assets.includes(candidate))
    ?? assets.filter(file => file.split("/").at(-1) === name).filter((_, i, arr) => arr.length === 1 && i === 0)[0];
  return asset ? assetHref(asset) : null;
}

export function paperMarkdown(paper: Paper): string {
  return `---\n${stringify({ type: "paper", title: paper.title, authors: paper.authors, year: paper.year,
    venue: paper.venue, doi: paper.doi, url: paper.url, pdf: paper.pdf || "", pages: paper.pages ?? null, status: "to-read", tags: [] })}---\n\n# ${paper.title.replace(/[\r\n]/g, " ")}\n\n## Summary\n\n\n## Notes\n\n\n## Connections\n\n`;
}
