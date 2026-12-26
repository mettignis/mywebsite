import { requireResearchSession } from "@/lib/research/auth";
import { readVault } from "@/lib/research/vault";
import { ResearchLibrary } from "@/components/research/ResearchLibrary";
import styles from "./research.module.css";

export default async function ResearchPage() {
  await requireResearchSession();
  let vault;
  try { vault = await readVault(); }
  catch { return <div><h1>Research Garden</h1><p role="alert">The vault could not be loaded. Refresh the page, or check the latest private vault build.</p></div>; }
  return <>
    <header className={styles.heading}>
      <h1><svg className={styles.gardenMark} viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M16 28V12m0 9c-6 0-10-4-10-10 6 0 10 4 10 10Zm0-4c0-6 4-10 10-10 0 6-4 10-10 10Z" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/><path d="M9 29h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>Research Garden</h1>
    </header>
    <ResearchLibrary notes={vault.notes} assets={vault.assets} revision={vault.revision.slice(0, 7)} />
  </>;
}
