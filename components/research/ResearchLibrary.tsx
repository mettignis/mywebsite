"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { FiSearch, FiDownload, FiExternalLink, FiFileText, FiPlus, FiSliders, FiChevronDown } from "react-icons/fi";
import { noteHref, paperMarkdown, paperPdfHref, type Note, type Paper } from "@/lib/research/model";
import styles from "@/app/(site)/research/research.module.css";

const optionalColumns = { authors: "Authors", year: "Year", venue: "Venue", tags: "Tags", pages: "Pages", pdf: "PDF", status: "Status" };
type Column = keyof typeof optionalColumns;
const columnStorageKey = "research-visible-columns";
const defaultColumns: Column[] = ["pages", "pdf", "status"];
function readStoredColumns(): Column[] {
  try {
    const stored = window.localStorage.getItem(columnStorageKey);
    if (!stored) return defaultColumns;
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return defaultColumns;
    return Object.keys(optionalColumns).filter(key => parsed.includes(key)) as Column[];
  } catch { return defaultColumns; }
}
const statusNames = { "to-read": "To read", reading: "Reading", read: "Read" };
function normalized(value: string) { return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase(); }

export function ResearchLibrary({ notes, assets, revision }: { notes: Note[]; assets: string[]; revision: string }) {
  const [columns, setColumns] = useState<Column[]>(defaultColumns);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const columnsRef = useRef<HTMLDivElement>(null);
  const columnsTriggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!columnsOpen) return;
    const close = (event: PointerEvent) => {
      if (columnsRef.current?.contains(event.target as Node)) return;
      setColumnsOpen(false);
      if (columnsRef.current?.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [columnsOpen]);
  useEffect(() => {
    const restore = () => setColumns(readStoredColumns());
    const frame = window.requestAnimationFrame(restore);
    window.addEventListener("storage", restore);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("storage", restore); };
  }, []);
  function updateColumns(next: Column[]) {
    setColumns(next);
    try { window.localStorage.setItem(columnStorageKey, JSON.stringify(next)); } catch { /* The selection still works this session. */ }
  }
  const shown = (column: Column) => columns.includes(column);
  const expanded = columns.some(column => ["authors", "year", "venue", "tags"].includes(column));
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("paper");
  const [tag, setTag] = useState("");
  const [status, setStatus] = useState("");
  const [showFinder, setShowFinder] = useState(false);
  const tags = useMemo(() => [...new Set(notes.flatMap(note => note.tags))].sort(), [notes]);
  const visible = useMemo(() => {
    const terms = normalized(query).split(/\s+/).filter(Boolean);
    return notes.filter(note => (kind === "all" || note.kind === kind) && (!tag || note.tags.includes(tag))
      && (!status || note.kind === "paper" && note.status === status)
      && terms.every(term => normalized([note.title, ...note.authors, note.venue, note.year, ...note.tags, note.body].join(" ")).includes(term)));
  }, [notes, query, kind, tag, status]);

  return <>
    <div className={styles.toolbar}>
      <label className={styles.search}><FiSearch aria-hidden="true" /><span className={styles.srOnly}>Search your notes</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search papers, notes and ideas…" /></label>
      <button className={`${styles.button} ${styles.addButton}`} onClick={() => setShowFinder(value => !value)} aria-label="Add paper" aria-expanded={showFinder} aria-controls="find-papers"><FiPlus aria-hidden="true" /><span className={styles.addLabel}>Add paper</span></button>
    </div>
    {showFinder && <PaperFinder />}
    <div className={styles.libraryControls}><details className={styles.filterPanel}><summary>Filters</summary>
    <div className={styles.filters}>
      <label><span>Collection</span><select value={kind} onChange={event => setKind(event.target.value)}><option value="all">Everything</option><option value="paper">Papers</option><option value="concept">Concepts</option><option value="idea">Ideas</option><option value="note">Notes</option></select></label>
      <label><span>Tag</span><select value={tag} onChange={event => setTag(event.target.value)}><option value="">All tags</option>{tags.map(tag => <option key={tag}>{tag}</option>)}</select></label>
      <label><span>Reading status</span><select value={status} onChange={event => setStatus(event.target.value)}><option value="">Any status</option>{Object.entries(statusNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    </div>
    </details>
    <div ref={columnsRef} className={styles.columns} onKeyDown={event => {
      if (event.key !== "Escape") return;
      setColumnsOpen(false);
      columnsTriggerRef.current?.focus();
    }}>
      <button ref={columnsTriggerRef} type="button" className={styles.columnsTrigger} aria-expanded={columnsOpen} aria-controls="research-columns" onClick={event => {
        if (columnsOpen) event.currentTarget.blur();
        setColumnsOpen(!columnsOpen);
      }}><FiSliders aria-hidden="true" /> Columns <FiChevronDown aria-hidden="true" /></button>
      {columnsOpen && <div id="research-columns" className={styles.columnOptions}>
        <p>Visible columns</p>
        <label><input type="checkbox" checked disabled /> Paper</label>
        {Object.entries(optionalColumns).map(([key, label]) => <label key={key}>
          <input type="checkbox" checked={shown(key as Column)} onChange={event => updateColumns(event.target.checked ? [...columns, key as Column] : columns.filter(column => column !== key))} /><span>{label}</span>
        </label>)}
      </div>}
    </div>
    <p className={styles.count} role="status">{visible.length} {kind === "paper" ? (visible.length === 1 ? "paper" : "papers") : (visible.length === 1 ? "note" : "notes")}</p></div>
    {visible.length ? <div className={styles.tableScroll} role="region" aria-label="Paper table" tabIndex={0}><table className={`${styles.paperTable} ${expanded ? styles.expandedTable : ""}`}>
      <caption className={styles.srOnly}>Research library. PDF opens the paper; the title opens its notes.</caption>
      <colgroup><col />
        {(["authors", "year", "venue", "tags"] as Column[]).filter(shown).map(column => <col key={column} className={column === "year" ? styles.yearColumn : styles.extraColumn} />)}
        {shown("pages") && <col className={styles.pagesColumn} />}{shown("pdf") && <col className={styles.pdfColumn} />}{shown("status") && <col className={styles.statusColumn} />}
      </colgroup>
      <thead><tr><th scope="col">Paper</th>
        {(["authors", "year", "venue", "tags"] as Column[]).filter(shown).map(column => <th scope="col" key={column}>{optionalColumns[column]}</th>)}
        {shown("pages") && <th scope="col" className={styles.pagesCell}>Pages</th>}{shown("pdf") && <th scope="col" className={styles.pdfCell}>PDF</th>}{shown("status") && <th scope="col" className={styles.statusCell}>Status</th>}
      </tr></thead>
      <tbody>{visible.map(note => {
        const pdf = paperPdfHref(note, assets);
        return <tr key={note.path}>
          <th scope="row"><Link href={noteHref(note.path)} title={`View notes: ${note.title}`}>{note.title}</Link></th>
          {shown("authors") && <td className={styles.extraCell}>{note.authors.join(", ") || "—"}</td>}
          {shown("year") && <td className={styles.extraCell}>{note.year || "—"}</td>}
          {shown("venue") && <td className={styles.extraCell}>{note.venue || "—"}</td>}
          {shown("tags") && <td className={styles.extraCell}>{note.tags.length ? <div className={styles.tableTags}>{note.tags.map(tag => <span className={styles.topicTag} key={tag}>{tag}</span>)}</div> : "—"}</td>}
          {shown("pages") && <td className={styles.pagesCell}>{note.pages ?? <span aria-label="Page count unavailable">—</span>}</td>}
          {shown("pdf") && <td className={styles.pdfCell}>{pdf ? <a href={pdf} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={styles.pdfLink} aria-label={`Open PDF: ${note.title}`} title="Open PDF in a new tab"><FiFileText aria-hidden="true" /></a> : <span className={styles.unavailable} title="No PDF linked yet" aria-label="PDF unavailable">—</span>}</td>}
          {shown("status") && <td className={styles.statusCell}><span className={`${styles.statusBadge} ${note.kind === "paper" ? styles[note.status === "to-read" ? "toRead" : note.status] : ""}`}>{note.kind === "paper" ? statusNames[note.status] : note.kind}</span></td>}
        </tr>;
      })}</tbody>
    </table></div> : <p className={styles.empty}>{notes.length ? "No notes match these filters." : "Your garden is ready. Add a paper to get started."}</p>}
    <details className={styles.help}>
      <summary>How do I write notes?</summary>
      <p>This website is a reader. Open the paper’s title to view its notes; write in the matching file inside your Obsidian vault’s <code>papers/</code> folder, under <strong>Appunti personali</strong>.</p>
      <p>Obsidian saves as you write. Once the Git plugin is enabled on your Mac, it publishes changes after two minutes without edits. Reload this page after the website updates.</p>
      <p>Set the note’s <code>status</code> to <code>to-read</code>, <code>reading</code> or <code>read</code>. Use <code>[[Note title]]</code> to connect ideas.</p>
      <p><Link href={noteHref("Start here.md")}>Set up Obsidian on your Mac and iPad</Link></p>
      <a href="https://github.com/mettignis/research-garden" target="_blank" rel="noopener noreferrer">Open private vault <FiExternalLink aria-hidden="true" /></a>
      <p>Vault revision <code>{revision}</code></p>
    </details>
  </>;
}

function PaperFinder() {
  const [query, setQuery] = useState("");
  const [papers, setPapers] = useState<Paper[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);
  async function search(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setSearched(false); setPapers([]);
    try {
      const response = await fetch(`/api/research/papers?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
      if (response.status === 401) { window.location.assign("/tasks/login?next=/research"); return; }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Paper search is unavailable. Try again shortly.");
      setPapers(data.papers); setSearched(true);
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }
  function download(paper: Paper) {
    const url = URL.createObjectURL(new Blob([paperMarkdown(paper)], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${paper.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").slice(0, 120).trim() || "Paper"}.md`;
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section id="find-papers" className={styles.finder} aria-labelledby="finder-title">
    <h2 id="finder-title">Find a paper</h2>
    <p>Search Crossref by title, DOI or doi.org link. Download a note for your Obsidian vault.</p>
    <form onSubmit={search} className={styles.toolbar}>
      <label className={styles.search}><FiSearch aria-hidden="true" /><span className={styles.srOnly}>Paper title or DOI</span><input type="search" required minLength={3} maxLength={300} value={query} onChange={event => setQuery(event.target.value)} placeholder="Paper title or DOI…" /></label>
      <button className={styles.button} disabled={busy || query.trim().length < 3}>{busy ? "Searching…" : "Search"}</button>
    </form>
    <p className={styles.small}>Only this search is sent to Crossref. Your notes stay private. Metadata may need checking; PDFs are not imported.</p>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <div aria-live="polite" aria-busy={busy}>
      {searched && !papers.length && <p>No papers found. Try the title or a Crossref DOI.</p>}
      <ul className={styles.list}>{papers.map(paper => <li key={paper.doi}>
        <h3>{paper.title}</h3>
        <p className={styles.meta}>{[paper.authors.join(", "), paper.year, paper.venue].filter(Boolean).join(" · ")}</p>
        <div className={styles.resultActions}><button onClick={() => download(paper)}><FiDownload aria-hidden="true" /> Download note</button><a href={paper.url} target="_blank" rel="noopener noreferrer">Original <FiExternalLink aria-hidden="true" /></a></div>
      </li>)}</ul>
    </div>
  </section>;
}
