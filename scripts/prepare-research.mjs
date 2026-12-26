// Only production builds receive the read-only deploy key. Never run vault code.
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { parseDocument } from "yaml";

const destination = path.join(process.cwd(), ".research-vault");
const local = process.env.RESEARCH_VAULT_PATH;
const production = process.env.VERCEL_ENV === "production";
const allowed = new Set([".md", ".pdf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"]);
const temp = await fs.mkdtemp(path.join(os.tmpdir(), "research-"));
let size = 0;
async function copy(source, target) {
  await fs.mkdir(target, { recursive: true });
  for (const entry of await fs.readdir(source, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || ["templates", "docs"].includes(entry.name)) continue;
    const from = path.join(source, entry.name), to = path.join(target, entry.name);
    if (entry.isSymbolicLink()) throw new Error("Symlinks are not supported in the Research vault.");
    if (entry.isDirectory()) await copy(from, to);
    else if (entry.isFile() && allowed.has(path.extname(entry.name).toLowerCase())) {
      const stat = await fs.stat(from);
      size += stat.size;
      if (size > 100 * 1024 * 1024) throw new Error("Research snapshot exceeds 100 MB. Keep large PDFs outside the vault.");
      if (entry.name.endsWith(".md")) {
        const source = await fs.readFile(from, "utf8");
        const frontmatter = source.replace(/^\uFEFF/, "").match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
        if (frontmatter) {
          const doc = parseDocument(frontmatter[1], { uniqueKeys: true });
          if (doc.errors.length) throw new Error(`Invalid YAML in ${entry.name}. Fix it in Obsidian before publishing.`);
          doc.toJS({ maxAliasCount: 20 });
        }
      }
      await fs.copyFile(from, to);
    }
  }
}
try {
  if (process.env.VERCEL_ENV && !production) {
    await fs.rm(destination, { recursive: true, force: true });
    console.log("Research: private vault excluded from preview builds.");
  } else if (local || production) {
    let source = local;
    if (production) {
      const repo = process.env.RESEARCH_REPOSITORY;
      const key = process.env.RESEARCH_DEPLOY_KEY;
      if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !key) throw new Error("Production Research credentials are missing.");
      const identity = path.join(temp, "identity"), hosts = path.join(temp, "known_hosts");
      await fs.writeFile(identity, `${key.trim()}\n`, { mode: 0o600 });
      // GitHub host keys are obtained over authenticated HTTPS, not blind ssh-keyscan.
      const response = await fetch("https://api.github.com/meta", { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error("Cannot verify GitHub SSH host keys.");
      const meta = await response.json();
      if (!Array.isArray(meta.ssh_keys) || !meta.ssh_keys.length) throw new Error("GitHub SSH host keys missing.");
      await fs.writeFile(hosts, meta.ssh_keys.map(key => `github.com ${key}`).join("\n") + "\n");
      source = path.join(temp, "vault");
      execFileSync("git", ["clone", "--depth", "1", "--branch", "main", `git@github.com:${repo}.git`, source], {
        env: { ...process.env, GIT_SSH_COMMAND: `ssh -i '${identity}' -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile='${hosts}'` },
        stdio: ["ignore", "ignore", "pipe"], timeout: 60000,
      });
    }
    const snapshot = path.join(temp, "snapshot");
    await copy(source, snapshot);
    const revision = execFileSync("git", ["-C", source, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    await fs.writeFile(path.join(snapshot, ".snapshot.json"), JSON.stringify({ revision, updatedAt: new Date().toISOString() }));
    await fs.rm(destination, { recursive: true, force: true });
    // Build /tmp and the project checkout may live on different filesystems.
    await fs.cp(snapshot, destination, { recursive: true });
    console.log("Research: private snapshot prepared.");
  } else {
    console.log("Research: using existing local snapshot, if configured.");
  }
} catch (error) {
  // Do not dump git's environment or credential-bearing command objects into build logs.
  console.error(error instanceof Error && !('stderr' in error) ? error.message : "Unable to prepare the private Research vault.");
  process.exitCode = 1;
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
