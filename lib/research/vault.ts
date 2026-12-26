import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import { parseNote, safeVaultPath } from "./model";

export const vaultRoot = () => path.join(process.cwd(), ".research-vault");
export const assetTypes: Record<string, string> = {
  ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif",
};

export async function vaultFiles(directory = ""): Promise<string[]> {
  const entries = await fs.readdir(path.join(vaultRoot(), directory), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const file = directory ? `${directory}/${entry.name}` : entry.name;
    if (!safeVaultPath(file) || entry.isSymbolicLink() || ["templates", "docs"].includes(file)) continue;
    if (entry.isDirectory()) files.push(...await vaultFiles(file));
    else if (entry.isFile() && (file.endsWith(".md") || assetTypes[path.extname(file).toLowerCase()])) files.push(file);
  }
  return files;
}

// Request-scoped React cache: no shared CDN/data cache containing private notes.
export const readVault = cache(async () => {
  try {
    const files = await vaultFiles();
    const notes = await Promise.all(files.filter(file => file.endsWith(".md") && file !== "README.md")
      .map(async file => parseNote(file, await fs.readFile(path.join(vaultRoot(), file), "utf8"))));
    notes.sort((a, b) => a.title.localeCompare(b.title));
    const metadata = JSON.parse(await fs.readFile(path.join(vaultRoot(), ".snapshot.json"), "utf8")) as { revision: string; updatedAt: string };
    return { notes, assets: files.filter(file => !file.endsWith(".md")), ...metadata };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("Research vault is not configured. Prepare the private snapshot before starting the site.");
    throw error;
  }
});

export async function privateFile(file: string) {
  if (!safeVaultPath(file) || !assetTypes[path.extname(file).toLowerCase()]) return null;
  // Resolve every component: neither direct files nor parent symlinks may escape the vault.
  let current = vaultRoot();
  for (const part of file.split("/")) {
    current = path.join(current, part);
    const stat = await fs.lstat(current).catch(() => null);
    if (!stat || stat.isSymbolicLink()) return null;
  }
  const stat = await fs.stat(current);
  return stat.isFile() ? { file: current, size: stat.size, type: assetTypes[path.extname(file).toLowerCase()] } : null;
}
