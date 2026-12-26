"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { FiSearch, FiDownload, FiExternalLink } from "react-icons/fi";
import { noteHref, paperMarkdown, type Note, type Paper } from "@/lib/research/model";
import styles from "@/app/(site)/research/research.module.css";

const statusNames = { "to-read": "To read", reading: "Reading", read: "Read" };
function normalized(value: string) { return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase(); }

export function ResearchLibrary({ notes, revision }: { notes: Note[]; revision: string }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [tag, setTag] = useState("");
  const [status, setStatus] = useState("");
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
      <a href="#find-papers" className={styles.button}>Find papers</a>
    </div>
    <div className={styles.filters}>
      <label><span>Collection</span><select value={kind} onChange={event => setKind(event.target.value)}><option value="all">Everything</option><option value="paper">Papers</option><option value="concept">Concepts</option><option value="idea">Ideas</option><option value="note">Notes</option></select></label>
      <label><span>Tag</span><select value={tag} onChange={event => setTag(event.target.value)}><option value="">All tags</option>{tags.map(tag => <option key={tag}>{tag}</option>)}</select></label>
      <label><span>Reading status</span><select value={status} onChange={event => setStatus(event.target.value)}><option value="">Any status</option>{Object.entries(statusNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    </div>
    <p className={styles.count} role="status">{visible.length} {visible.length === 1 ? "note" : "notes"}</p>
    {visible.length ? <ul className={styles.list}>{visible.map(note => <li key={note.path}>
      <div className={styles.rowHeading}><Link href={noteHref(note.path)}>{note.title}</Link><span className={styles.status}>{note.kind === "paper" ? statusNames[note.status] : note.kind}</span></div>
      {(note.authors.length > 0 || note.year || note.venue) && <p className={styles.meta}>{[note.authors.join(", "), note.year, note.venue].filter(Boolean).join(" · ")}</p>}
      {note.tags.length > 0 && <div className={styles.tags}>{note.tags.map(tag => <button key={tag} onClick={() => setTag(tag)}>#{tag}</button>)}</div>}
    </li>)}</ul> : <p className={styles.empty}>{notes.length ? "No notes match these filters." : "Your garden is ready. Save a paper note in Obsidian and push the vault to add it here."}</p>}
    <PaperFinder />
    <details className={styles.help}>
      <summary>Editing and updating the garden</summary>
      <p>Edit notes in Obsidian, then commit and push the private vault. This page reflects the last successful website build; reload after the build completes.</p>
      <p>Paper downloads are Markdown files: save them in the vault’s <code>papers/</code> folder. Nothing is added until you save and push it.</p>
      <p>Use <code>[[Note title]]</code> to connect notes. Graph and Canvas remain available in Obsidian.</p>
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
