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
      <h1>Research Garden</h1>
      <p>Read the PDF. Open a title for notes.</p>
    </header>
    <ResearchLibrary notes={vault.notes} assets={vault.assets} revision={vault.revision.slice(0, 7)} />
  </>;
}
