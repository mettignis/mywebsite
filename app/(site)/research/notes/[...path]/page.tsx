import Link from "next/link";
import { notFound } from "next/navigation";
import { requireResearchSession } from "@/lib/research/auth";
import { readVault } from "@/lib/research/vault";
import { noteHref, resolveLink, vaultPathFromParams } from "@/lib/research/model";
import { Markdown } from "@/components/research/Markdown";
import styles from "../../research.module.css";

const labels = { "to-read": "To read", reading: "Reading", read: "Read" };
export default async function NotePage({ params }: { params: Promise<{ path: string[] }> }) {
  await requireResearchSession();
  const { path } = await params;
  const file = vaultPathFromParams(path);
  if (!file) notFound();
  const vault = await readVault();
  const note = vault.notes.find(note => note.path === file);
  if (!note) notFound();
  const backlinks = vault.notes.filter(other => other.path !== note.path && other.links.some(link => resolveLink(link, other.path, vault.notes, vault.assets)?.split("#")[0] === noteHref(note.path)));
  return <>
    <Link href="/research" className={styles.back}>Back to the garden</Link>
    <header className={styles.noteHeading}>
      <h1>{note.title}</h1>
      {note.authors.length > 0 && <p>{note.authors.join(", ")}</p>}
      <p className={styles.meta}>{[note.year, note.venue, note.kind === "paper" ? labels[note.status] : note.kind].filter(Boolean).join(" · ")}</p>
      {note.tags.length > 0 && <div className={styles.tags}>{note.tags.map(tag => <span key={tag}>#{tag}</span>)}</div>}
      {note.url && <a className={styles.source} href={note.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Original paper ↗</a>}
    </header>
    <article className={styles.prose}><Markdown note={note} notes={vault.notes} assets={vault.assets} /></article>
    <aside className={styles.backlinks} aria-labelledby="backlinks-title">
      <h2 id="backlinks-title">Linked from</h2>
      {backlinks.length ? <ul>{backlinks.map(other => <li key={other.path}><Link href={noteHref(other.path)}>{other.title}</Link></li>)}</ul> : <p>No incoming links yet. Connect this note from Obsidian using a wiki link.</p>}
    </aside>
  </>;
}
